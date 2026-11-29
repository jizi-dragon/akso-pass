// 临时补丁 dist 的 scheme
import fs from 'node:fs';
const f = 'dist/background.js';
let c = fs.readFileSync(f, 'utf8');
const pat = /https:\/\/\$\{/g;
const n = (c.match(pat) || []).length;
c = c.replace(pat, 'http://${');
fs.writeFileSync(f, c);
const rest = (fs.readFileSync(f, 'utf8').match(pat) || []).length;
console.log(`patched ${n} 处, 剩余 ${rest}`);
