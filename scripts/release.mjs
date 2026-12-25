// 一条命令发布：打包 → 传 COS → 更新 akso-cloud 下载清单 → 部署 → 线上校验
// 用法：npm run release [-- --no-pack]
// 站外自更新包必须保留 manifest.key，否则重载后扩展 ID 会变化并丢失 chrome.storage 本地数据。
// 环境变量：AKSO_COS_SECRET_ID / AKSO_COS_SECRET_KEY（必需）；AKSO_CLOUD_DIR、AKSO_SERVER、AKSO_SSH_KEY 可选
import { execFileSync, execSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createCos } from './lib/cos.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const PRODUCT = 'akso-pass'
const COS_DIR = 'akso-pass'
const MANIFEST_DIR = 'akso-pass'
const PUBLIC = 'https://www.dragonrain.top'
const AKSO_CLOUD = process.env.AKSO_CLOUD_DIR ?? join(ROOT, '..', 'akso-cloud')
const SERVER = process.env.AKSO_SERVER ?? 'ubuntu@124.222.234.239'
const SSH_KEY = process.env.AKSO_SSH_KEY ?? join(process.env.USERPROFILE ?? '', '.ssh', 'akso_server_ed25519')
const args = process.argv.slice(2)

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

if (!args.includes('--no-pack')) execSync('npm run pack -- --keep-key', { cwd: ROOT, stdio: 'inherit' })

const version = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version
const zipName = `${PRODUCT}-${version}.zip`
const zipPath = join(ROOT, 'release', zipName)
assert(existsSync(zipPath), `缺少 ${zipPath}（先 npm run pack，且 package.json 版本要与包名一致）`)
const latestPath = join(ROOT, 'release', 'latest.json')
assert(existsSync(latestPath), '缺少 release/latest.json（先 npm run pack）')

const bytes = readFileSync(zipPath)
const latest = JSON.parse(readFileSync(latestPath, 'utf8'))
assert(latest.version === version, `latest.json 版本 ${latest.version} 与 package.json ${version} 不一致`)

const cos = createCos()
await cos.put(`downloads/${COS_DIR}/${zipName}`, bytes, 'application/zip')
await cos.put(`downloads/${COS_DIR}/${zipName}.sha256`, readFileSync(`${zipPath}.sha256`), 'text/plain')
await cos.put(`downloads/${MANIFEST_DIR}/latest.json`, Buffer.from(`${JSON.stringify(latest, null, 2)}\n`), 'application/json')
console.log(`COS 已上传：downloads/${COS_DIR}/${zipName}（${bytes.length} B）`)

// akso-cloud 仓库里的清单（随 akso-cloud 一起部署；这里直接写 + scp）
const downloadsDir = join(AKSO_CLOUD, 'web', 'downloads')
const manifestPath = join(downloadsDir, 'manifest.json')
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
let product = manifest.products.find((item) => item.id === PRODUCT)
if (product === undefined) {
  product = { id: PRODUCT, name: 'Akso Pass', channel: 'stable', kind: 'extension', platform: 'Chrome / Edge 110+' }
  manifest.products.push(product)
}
product.version = version
product.url = `/downloads/${COS_DIR}/${zipName}`
product.size = bytes.length
product.sha256 = latest.zipSha256
manifest.generatedAt = new Date().toISOString()
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
mkdirSync(join(downloadsDir, MANIFEST_DIR), { recursive: true })
writeFileSync(join(downloadsDir, MANIFEST_DIR, 'latest.json'), `${JSON.stringify(latest, null, 2)}\n`, 'utf8')

const remote = '/home/ubuntu/akso-cloud/app/web/downloads'
execFileSync('scp', ['-q', '-i', SSH_KEY, manifestPath, `${SERVER}:${remote}/manifest.json`], { stdio: 'inherit' })
execFileSync('scp', ['-q', '-i', SSH_KEY, join(downloadsDir, MANIFEST_DIR, 'latest.json'), `${SERVER}:${remote}/${MANIFEST_DIR}/latest.json`], { stdio: 'inherit' })
console.log('清单已部署到服务器')

// 线上校验：清单版本对、token 读公开清单可、zip 匿名 401
const feed = await (await fetch(`${PUBLIC}/downloads/${MANIFEST_DIR}/latest.json`)).json()
assert(feed.version === version, `线上清单版本 ${feed.version} != ${version}`)
const anonZip = await fetch(`${PUBLIC}/downloads/${COS_DIR}/${zipName}`, { redirect: 'manual' })
assert(anonZip.status === 401, `匿名下载应为 401，实际 ${anonZip.status}`)
const manifestOnline = await (await fetch(`${PUBLIC}/downloads/manifest.json`)).json()
const online = manifestOnline.products.find((item) => item.id === PRODUCT)
assert(online?.version === version, `线上 manifest 版本 ${online?.version} != ${version}`)
console.log(`✔ 发布完成：${PRODUCT} ${version}（${bytes.length} B）`)
