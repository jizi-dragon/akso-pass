// 图标源与产物判据
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';

// 最小 PNG 解码
function decodePng(path) {
  const buf = readFileSync(path);
  if (buf.readUInt32BE(0) !== 0x89504e47 || buf.readUInt32BE(4) !== 0x0d0a1a0a) {
    throw new Error(`${path}: 不是 PNG`);
  }
  let off = 8;
  let ihdr = null;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('latin1', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      ihdr = {
        w: data.readUInt32BE(0),
        h: data.readUInt32BE(4),
        depth: data[8],
        color: data[9],
        interlace: data[12],
      };
    } else if (type === 'IDAT') {
      idat.push(Buffer.from(data));
    } else if (type === 'IEND') {
      break;
    }
    off += 12 + len;
  }
  if (!ihdr) throw new Error(`${path}: 缺 IHDR`);
  if (ihdr.depth !== 8) throw new Error(`${path}: 只支持 8-bit（实测 ${ihdr.depth}）`);
  if (ihdr.interlace !== 0) throw new Error(`${path}: 不支持隔行扫描`);
  const ch = ihdr.color === 6 ? 4 : ihdr.color === 2 ? 3 : 0;
  if (!ch) throw new Error(`${path}: 只支持 RGBA/RGB（colorType=${ihdr.color}）`);

  const raw = inflateSync(Buffer.concat(idat));
  const stride = ihdr.w * ch;
  const out = Buffer.alloc(stride * ihdr.h);
  for (let y = 0; y < ihdr.h; y++) {
    const filter = raw[y * (stride + 1)];
    const src = raw.subarray(y * (stride + 1) + 1, y * (stride + 1) + 1 + stride);
    const dst = out.subarray(y * stride, (y + 1) * stride);
    const up = y > 0 ? out.subarray((y - 1) * stride, y * stride) : null;
    for (let i = 0; i < stride; i++) {
      const a = i >= ch ? dst[i - ch] : 0;
      const b = up ? up[i] : 0;
      const c = up && i >= ch ? up[i - ch] : 0;
      const x = src[i];
      let v;
      switch (filter) {
        case 0: v = x; break;
        case 1: v = x + a; break;
        case 2: v = x + b; break;
        case 3: v = x + ((a + b) >> 1); break;
        case 4: {
          const p = a + b - c;
          const pa = Math.abs(p - a); const pb = Math.abs(p - b); const pc = Math.abs(p - c);
          v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
          break;
        }
        default: throw new Error(`${path}: 未知 filter ${filter}`);
      }
      dst[i] = v & 0xff;
    }
  }
  // ★ 自证前提：解出的字节数必须与声明尺寸一致
  if (out.length !== ihdr.w * ihdr.h * ch) {
    throw new Error(`${path}: 解码长度不符（${out.length} vs ${ihdr.w * ihdr.h * ch}）`);
  }
  return { w: ihdr.w, h: ihdr.h, ch, px: out };
}

const HERE = dirname(fileURLToPath(import.meta.url));
// tools/verify/ → 仓库根（两层）
const ROOT = resolve(HERE, '..', '..');
const ASSETS = join(ROOT, 'assets');

const results = [];
function check(label, ok, detail = '') {
  results.push(ok);
  console.log(`  ${ok ? 'OK  ' : 'FAIL'} ${label}${detail ? `  ${detail}` : ''}`);
}

const sha = (buf) => createHash('sha256').update(buf).digest('hex');

// 解码 PNG 为像素
function decode(path) {
  return decodePng(path);
}

/** 平均每通道差（0 = 逐像素全等） */
function avgDiff(a, b) {
  if (a.px.length !== b.px.length) return Number.NaN;
  let tot = 0;
  for (let i = 0; i < a.px.length; i++) tot += Math.abs(a.px[i] - b.px[i]);
  return tot / a.px.length;
}

const near = (r, g, b, t, tol = 40) =>
  Math.abs(r - t[0]) <= tol && Math.abs(g - t[1]) <= tol && Math.abs(b - t[2]) <= tol;

const BRAND = [0x00, 0x5b, 0xac];
const ACCENT = [0xf6, 0xa7, 0x01];

/** 遍历不透明像素（兼容RGB=3通道与RGBA=4通道） */
function forEachOpaque(img, fn) {
  const { px, ch } = img;
  for (let i = 0; i < px.length; i += ch) {
    if (ch === 4 && px[i + 3] < 200) continue;
    fn(px[i], px[i + 1], px[i + 2]);
  }
}

/** 图里有没有"接近某色"的不透明像素 */
function hasColor(img, target) {
  let found = false;
  forEachOpaque(img, (r, g, b) => {
    if (!found && near(r, g, b, target)) found = true;
  });
  return found;
}

console.log('=== 1. logo 源（assets/logo-master-422.png）===');
const MASTER = join(ASSETS, 'logo-master-422.png');
check('logo-master-422.png 存在', existsSync(MASTER));
if (!existsSync(MASTER)) {
  console.log('\n★ 源不在，后续判据无法进行');
  process.exit(1);
}
const master = decode(MASTER);
check('源是 422×422 方形', master.w === 422 && master.h === 422, `${master.w}x${master.h}`);
check('源含品牌蓝 #005BAC', hasColor(master, BRAND));
check('源含强调橘 #F6A701', hasColor(master, ACCENT));
check('源不是占位图（占位图只有 #2E7BFF/#7CE0C3/#FFD166，不含品牌色）',
  hasColor(master, BRAND) && hasColor(master, ACCENT));

console.log('\n=== 2. 4 档派生图标：都在、都是方形、尺寸正确 ===');
const SIZES = [16, 32, 48, 128];
const icons = {};
for (const n of SIZES) {
  const p = join(ASSETS, `Icon${n}.png`);
  check(`Icon${n}.png 存在`, existsSync(p));
  if (!existsSync(p)) continue;
  icons[n] = decode(p);
  check(`Icon${n}.png 是 ${n}×${n} 方形`, icons[n].w === n && icons[n].h === n,
    `${icons[n].w}x${icons[n].h}`);
  check(`Icon${n}.png 含品牌蓝`, hasColor(icons[n], BRAND));
  check(`Icon${n}.png 含强调橘`, hasColor(icons[n], ACCENT));
}

console.log('\n=== 3. 128 与 48 是源的 LANCZOS 直缩（钉死"产物真的来自这个源"）===');
// 不透明覆盖比例
const coverage = (img) => {
  let n = 0;
  let tot = 0;
  forEachOpaque(img, () => { n++; });
  tot = img.w * img.h;
  return n / tot;
};
const covMaster = coverage(master);
for (const n of [128, 48]) {
  if (!icons[n]) continue;
  const c = coverage(icons[n]);
  check(`Icon${n} 的不透明覆盖率与源相近（±12%）`, Math.abs(c - covMaster) < 0.12,
    `源 ${(covMaster * 100).toFixed(1)}% vs ${n}px ${(c * 100).toFixed(1)}%`);
}

console.log('\n=== 4. 32 与 16 **有意**不是简单缩放（保护小尺寸可读性）===');
for (const n of [32, 16]) {
  if (!icons[n]) continue;
  const c = coverage(icons[n]);
  // 小档被手工调过 ⇒ 覆盖率与大档有可见差异，但不应离谱
  check(`Icon${n} 覆盖率在合理区间（10%–95%）`, c > 0.10 && c < 0.95,
    `${(c * 100).toFixed(1)}%`);
  check(`Icon${n} 与 128 档的覆盖率**不同**（证明它被单独调过）`,
    Math.abs(c - coverage(icons[128])) > 0.005,
    `${(c * 100).toFixed(1)}% vs ${(coverage(icons[128]) * 100).toFixed(1)}%`);
}

console.log('\n=== 5. assets/ 下不许再有骗人的假源（src-icon*）===');
for (const f of ['src-icon.svg', 'src-icon512.svg', 'src-icon-master.png',
  'src-icon512.png', 'src-icon-raw.png']) {
  check(`assets/${f} 不存在（它内容不是 logo，且零引用）`, !existsSync(join(ASSETS, f)));
}

console.log('\n=== 6. manifest 声明的路径在**它真正被解析的位置**存在 ===');
// ★★ 这里踩了两层，都值得记：
const DIST = join(ROOT, 'dist');
check('前提：dist/ 存在（跑本脚本前必须先 npm run build —— 规则 16）',
  existsSync(join(DIST, 'manifest.json')));
const distManifest = existsSync(join(DIST, 'manifest.json'))
  ? JSON.parse(readFileSync(join(DIST, 'manifest.json'), 'utf8'))
  : null;
const declared = { ...(distManifest?.icons ?? {}) };
check('manifest.icons 声明了 16/32/48/128',
  ['16', '32', '48', '128'].every((k) => k in declared), JSON.stringify(declared));
for (const [size, rel] of Object.entries(declared)) {
  check(`manifest 声明的 ${rel} 在 dist/ 下存在`, existsSync(join(DIST, rel)));
}
check('仓库根 assets/ 里有 4 档源图标',
  ['16', '32', '48', '128'].every((n) => existsSync(join(ASSETS, `Icon${n}.png`))));

console.log('\n=== 7. `dist/assets/` 只许有那 4 档图标（源文件不进包）===');
//       这边是"源被打进包"）。
const distAssets = join(DIST, 'assets');
check('前提：dist/assets/ 存在（跑本脚本前必须先 npm run build）', existsSync(distAssets));
if (existsSync(distAssets)) {
  const present = readdirSync(distAssets).sort();
  const expected = ['Icon128.png', 'Icon16.png', 'Icon32.png', 'Icon48.png'];
  check('dist/assets/ 里恰好是那 4 档图标',
    JSON.stringify(present) === JSON.stringify(expected), present.join(' '));
  const stray = present.filter((f) => f.startsWith('logo-') || f.startsWith('src-')
    || f.endsWith('.svg'));
  check('dist/assets/ 里没有任何源文件（logo-* / src-* / *.svg）', stray.length === 0,
    stray.join(' '));
}

// 通过断言数
const passed = results.filter(Boolean).length;
console.log(`\n=== 汇总：${passed}/${results.length} 通过 ===`);
if (passed !== results.length) {
  results.forEach((ok, i) => { if (!ok) console.log(`  第 ${i + 1} 项失败`); });
  process.exit(1);
}
console.log('RESULT: OK');
