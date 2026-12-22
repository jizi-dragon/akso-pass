// 构建入口（esbuild）

import { build, context as createContext } from 'esbuild';
import { copyFileSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const extDir = path.join(root, 'packages', 'extension');
const watch = process.argv.includes('--watch');

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

// 从 grid-style.ts 生成网格 CSS
async function generateGridCss() {
  const srcFile = path.join(extDir, 'src', 'ui', 'wheel', 'grid-style.ts');
  const outFile = path.join(extDir, 'src', 'ui', 'wheel', 'acct-grid.css');
  const out = await build({
    entryPoints: [srcFile],
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node20',
    write: false,
    logLevel: 'silent',
  });
  const js = out.outputFiles[0].text;
  // 以 data URL 求值取常量
  const modUrl = `data:text/javascript;base64,${Buffer.from(js, 'utf8').toString('base64')}`;
  const mod = await import(modUrl);
  if (typeof mod.ACCT_GRID_CSS !== 'string' || !mod.ACCT_GRID_CSS.includes('.ag-grid')) {
    throw new Error('grid-style.ts 没有导出可用的 ACCT_GRID_CSS —— 生成中止（不要写出半个样式表）');
  }
  writeFileSync(outFile, mod.ACCT_GRID_CSS, 'utf8');
  return outFile;
}

// 复制 UI 静态文件
function copyUiStatics(from, to) {
  mkdirSync(to, { recursive: true });
  for (const entry of readdirSync(from)) {
    const src = path.join(from, entry);
    const out = path.join(to, entry);
    if (statSync(src).isDirectory()) {
      copyUiStatics(src, out);
    } else if (entry.endsWith('.html') || entry.endsWith('.css')) {
      copyFileSync(src, out);
    }
  }
}

// 复制 content 的 CSS
function copyContentStatics() {
  const from = path.join(extDir, 'src', 'content');
  const to = path.join(dist, 'content');
  mkdirSync(to, { recursive: true });
  for (const entry of readdirSync(from)) {
    if (entry.endsWith('.css')) {
      copyFileSync(path.join(from, entry), path.join(to, entry));
    }
  }
}

function copyExtensionStatics() {
  //
  //
  //   所以这里**按文件名白名单**挑，而不是整目录递归。
  mkdirSync(path.join(dist, 'assets'), { recursive: true });
  for (const n of [16, 32, 48, 128]) {
    copyFileSync(path.join(root, 'assets', `Icon${n}.png`),
                 path.join(dist, 'assets', `Icon${n}.png`));
  }
  copyFileSync(path.join(extDir, 'manifest.json'), path.join(dist, 'manifest.json'));
  copyUiStatics(path.join(extDir, 'src', 'ui'), path.join(dist, 'ui'));
  copyContentStatics();
}

const extensionOptions = {
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['chrome110'],
  outbase: path.join(extDir, 'src'),
  outdir: dist,
  logLevel: 'info',
  entryPoints: {
    'background': path.join(extDir, 'src', 'background', 'service-worker.ts'),
    'content/shield-bridge': path.join(extDir, 'src', 'content', 'shield-bridge.ts'),
    'content/shield-main': path.join(extDir, 'src', 'content', 'shield-main.ts'),
    'content/title-hook': path.join(extDir, 'src', 'content', 'title-hook.ts'),
    'content/auto-login': path.join(extDir, 'src', 'content', 'auto-login.ts'),
    'content/wheel-overlay': path.join(extDir, 'src', 'content', 'wheel-overlay.ts'),
    'content/status-overlay': path.join(extDir, 'src', 'content', 'status-overlay.ts'),
    'content/favorites-overlay': path.join(extDir, 'src', 'content', 'favorites-overlay.ts'),
    // v4.2.45：调试跳转（Alt+2）
    'content/debug-overlay': path.join(extDir, 'src', 'content', 'debug-overlay.ts'),
    'content/debug-hotkey': path.join(extDir, 'src', 'content', 'debug-hotkey.ts'),
    // v4.7.7：菜单管理页的「自动定位到该菜单」（只在这个地址注入）
    'content/menu-locator': path.join(extDir, 'src', 'content', 'menu-locator.ts'),
    'content/translate': path.join(extDir, 'src', 'content', 'translate.ts'),
    'content/shot-recorder': path.join(extDir, 'src', 'content', 'shot-recorder.ts'),
    'ui/popup/popup': path.join(extDir, 'src', 'ui', 'popup', 'popup.ts'),
    'ui/parallel/parallel': path.join(extDir, 'src', 'ui', 'parallel', 'parallel.ts'),
    // v4.2.0：翻译面板（侧栏导航的第二个页面）
    'ui/translate/translate': path.join(extDir, 'src', 'ui', 'translate', 'translate.ts'),
    'ui/wheel/wheel': path.join(extDir, 'src', 'ui', 'wheel', 'wheel.ts'),
    // v4.5.1：自动截图控制台（侧栏导航的第三个页面）
    'ui/shot/shot': path.join(extDir, 'src', 'ui', 'shot', 'shot.ts'),
    // 4.7.9：个人中心（侧栏导航的第四个页面）
    'ui/profile/profile': path.join(extDir, 'src', 'ui', 'profile', 'profile.ts'),
    'ui/onboarding/onboarding': path.join(extDir, 'src', 'ui', 'onboarding', 'onboarding.ts'),
  },
};

// 构建时生成的网格 CSS
const generatedCss = await generateGridCss();
copyExtensionStatics();
if (watch) {
  const ctx = await createContext(extensionOptions);
  ctx.watch();
}
await build(extensionOptions);
console.log(`BUILD_OK → dist/（已从 grid-style.ts 生成 ${path.basename(generatedCss)}）`);
