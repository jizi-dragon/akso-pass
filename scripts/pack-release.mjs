// 打扩展发布包：dist 全量 + 安装说明
// 开关：--no-build 跳过构建，--check 校验包
// 发布包始终保留 manifest.key 与默认快捷键：用户更新后扩展 ID 不变，Chrome 才会沿用/重绑默认键位。
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, cpSync } from 'node:fs'
import { basename, dirname, join, relative, sep } from 'node:path'
import { execSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import { writeZip } from './lib/zip.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const DIST = join(ROOT, 'dist')
const RELEASE_DIR = join(ROOT, 'release')
// 更新指引只指向云端（COS）；v4.8.1 起清单里不再写 GitHub 链接
const PUBLIC = 'https://www.dragonrain.top'
const REQUIRED_DEFAULT_COMMANDS = ['quick-wheel', 'quick-status', 'quick-favorites', 'translate-input']

function assertUpdateIdentity(manifest) {
  if (typeof manifest.key !== 'string' || manifest.key.length === 0) {
    throw new Error('发布包缺少 manifest.key：更新会更换扩展 ID 并丢失快捷键/登录态')
  }
  const missing = REQUIRED_DEFAULT_COMMANDS.filter(
    (name) => !manifest.commands?.[name]?.suggested_key?.default,
  )
  if (missing.length > 0) {
    throw new Error(`发布包缺少默认快捷键：${missing.join(', ')}`)
  }
}

function readVersion() {
  const root = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version
  const manifest = JSON.parse(readFileSync(join(DIST, 'manifest.json'), 'utf8')).version
  const text = readFileSync(join(ROOT, 'packages/extension/src/shared/constants.ts'), 'utf8')
  const constant = /EXT_VERSION\s*=\s*'([^']+)'/.exec(text)?.[1]
  if (root !== manifest || root !== constant) {
    throw new Error(`版本不一致：package.json ${root} / manifest ${manifest} / EXT_VERSION ${constant}`)
  }
  return root
}

function walk(dir) {
  const out = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...walk(full))
    else out.push(full)
  }
  return out
}

function sha256(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}

function build() {
  execSync('npm run build', { cwd: ROOT, stdio: 'inherit' })
}

function manifestFiles(manifest) {
  const files = new Set(['manifest.json'])
  if (manifest.background?.service_worker) files.add(manifest.background.service_worker)
  for (const script of manifest.content_scripts ?? []) {
    for (const file of [...(script.js ?? []), ...(script.css ?? [])]) files.add(file)
  }
  for (const file of Object.values(manifest.icons ?? {})) files.add(file)
  for (const file of Object.values(manifest.action?.default_icon ?? {})) files.add(file)
  if (manifest.action?.default_popup) files.add(manifest.action.default_popup)
  if (manifest.options_page) files.add(manifest.options_page)
  if (manifest.options_ui?.page) files.add(manifest.options_ui.page)
  for (const item of manifest.web_accessible_resources ?? []) {
    for (const file of item.resources ?? []) {
      if (file.includes('*')) continue
      files.add(file)
    }
  }
  return [...files]
}

function stage(target) {
  const root = join(target)
  rmSync(root, { recursive: true, force: true })
  mkdirSync(root, { recursive: true })
  cpSync(DIST, root, { recursive: true })
  cpSync(join(ROOT, 'docs/INSTALL.md'), join(root, 'INSTALL.md'))
  const manifestPath = join(root, 'manifest.json')
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  assertUpdateIdentity(manifest)
  const missing = manifestFiles(manifest).filter((file) => !existsSync(join(root, file)))
  if (missing.length > 0) throw new Error(`manifest 引用了包里没有的文件：${missing.join(', ')}`)
  return root
}

function assertClean(root) {
  const bad = []
  for (const file of walk(root)) {
    const rel = relative(root, file).split(sep).join('/')
    if (rel.endsWith('.ts') || rel.endsWith('.tsx') || rel.endsWith('.map')) bad.push(rel)
    if (/^package(-lock)?\.json$/.test(rel)) bad.push(rel)
    if (rel.split('/').includes('node_modules') || rel.split('/').includes('src')) bad.push(rel)
  }
  if (bad.length > 0) throw new Error(`包里混进了不该有的文件：\n  ${bad.join('\n  ')}`)
  if (!existsSync(join(root, 'manifest.json'))) throw new Error('manifest.json 必须在包根层')
  if (!existsSync(join(root, 'INSTALL.md'))) throw new Error('缺 INSTALL.md')
}

function pack(version) {
  if (!existsSync(join(DIST, 'manifest.json'))) throw new Error('缺少 dist/manifest.json，先跑 npm run build')
  const stageDir = join(RELEASE_DIR, '.stage')
  rmSync(stageDir, { recursive: true, force: true })
  const root = stage(stageDir)
  assertClean(root)
  const files = walk(root)
  const pkg = `akso-pass-${version}`
  const zip = join(RELEASE_DIR, `${pkg}.zip`)
  const zipUrl = `${PUBLIC}/downloads/akso-pass/${pkg}.zip`
  writeZip(zip, files.map((file) => ({ name: relative(root, file).split(sep).join('/'), path: file })))
  const bytes = statSync(zip).size
  const digest = sha256(zip)
  writeFileSync(`${zip}.sha256`, `${digest}  ${basename(zip)}\n`, 'utf8')
  const manifest = {
    format: 'akso-pass-latest',
    version,
    tag: `v${version}`,
    name: `Akso Pass ${version}（Chrome 扩展）`,
    releaseUrl: zipUrl,
    zipUrl,
    zipSha256: digest,
    zipBytes: bytes,
    publishedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    notes: '解压后在 chrome://extensions 加载已解压的扩展程序；详见包内 INSTALL.md。',
  }
  writeFileSync(join(RELEASE_DIR, 'latest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
  rmSync(stageDir, { recursive: true, force: true })
  console.log(`\n包：release/${pkg}.zip`)
  console.log(`大小：${bytes} B   文件：${files.length} 个`)
  console.log(`sha256：${digest}`)
  console.log(`清单：release/latest.json（version ${version} / tag v${version}）`)
}

function checkZip(file) {
  if (!existsSync(file)) throw new Error(`找不到 ${file}`)
  const list = execSync(
    `powershell -NoProfile -Command "Add-Type -A System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::OpenRead('${file.replaceAll("'", "''")}').Entries | ForEach-Object { $_.FullName }"`,
    { encoding: 'utf8' },
  )
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  const bad = list.filter((name) => name.endsWith('.ts') || name.endsWith('.map') || /(^|\/)package(-lock)?\.json$/.test(name))
  const rootManifest = list.includes('manifest.json')
  const hasInstall = list.includes('INSTALL.md')
  console.log(`条目 ${list.length} 个；不该有的 ${bad.length} 个；manifest 在根层：${rootManifest}；安装说明：${hasInstall}`)
  if (!rootManifest) console.log('  缺：根层 manifest.json')
  if (bad.length > 0) console.log(`  多余：${bad.slice(0, 5).join(', ')}`)
  if (!rootManifest || bad.length > 0) process.exitCode = 1
}

const args = process.argv.slice(2)
const checkIndex = args.indexOf('--check')
if (checkIndex >= 0) {
  checkZip(args[checkIndex + 1] ?? '')
} else {
  if (!args.includes('--no-build')) build()
  const version = readVersion()
  mkdirSync(RELEASE_DIR, { recursive: true })
  pack(version)
}
