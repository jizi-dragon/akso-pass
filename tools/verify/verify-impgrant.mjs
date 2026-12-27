// 导入授权失败路径：真实登录夹具 + 导出/导入备份（授权失败必须如实告警，不能静默）
import fs from 'node:fs';
import path from 'node:path';
import { prepareSignedInPass } from './_lib/browser-fixture.mjs';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const backupPath = path.join(ROOT, 'tmp', 'imp-grant-backup.json');
const results = [];
const check = (name, ok, extra = '') => {
  results.push(ok);
  console.log(`${ok ? '✔' : '✖'} ${name}${extra ? '  ' + extra : ''}`);
};

// 源扩展上下文：真实邮箱登录 → 建一个账号 → 导出备份。
const src = await prepareSignedInPass({ name: 'impgrant-src', profileName: 'impgrant-src' });
const { page: pa, cloud: cloudA, context: ctxA } = src;
try {
  await pa.evaluate(() => chrome.runtime.sendMessage({ kind: 'par.create', siteHost: 'example.com', tabName: 'Src1', username: 's1', password: 'p', open: false }));
  await pa.waitForTimeout(500);
  const [download] = await Promise.all([
    pa.waitForEvent('download', { timeout: 8000 }),
    pa.evaluate(() => document.getElementById('data-export').click()),
  ]);
  await download.saveAs(backupPath);
  const backup = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
  // 合法但尚未授权的站点；账号也属于它。下面在导入前模拟用户拒绝浏览器授权弹窗。
  backup.sites = ['ungranted.example'];
  backup.accounts = backup.accounts.map((a) => ({ ...a, siteHost: 'ungranted.example' }));
  fs.writeFileSync(backupPath, JSON.stringify(backup));
  console.log(`源导出: sites=${JSON.stringify(backup.sites)} 账号=${backup.accounts.length}`);
} finally {
  await ctxA.close();
  await cloudA.close();
}

// 目标扩展上下文：另一个干净的真实登录会话，导入含非法站点的备份。
const dst = await prepareSignedInPass({ name: 'impgrant-dst', profileName: 'impgrant-dst' });
const { page: pb, cloud: cloudB, context: ctxB } = dst;
try {
  const dialogs = [];
  pb.on('dialog', (d) => { dialogs.push(`${d.type()}:${d.message().slice(0, 300)}`); void d.accept(); });
  await pb.evaluate(() => { chrome.permissions.request = async () => false; });
  await pb.setInputFiles('#data-import-file', backupPath);
  await pb.waitForTimeout(2500);
  console.log(`对话框流: ${JSON.stringify(dialogs)}`);
  const list = (await pb.evaluate(() => chrome.runtime.sendMessage({ kind: 'par.list' })))?.result?.data ?? [];
  const off = list.map((a) => a.enforcementOff);
  console.log(`目标账号=${list.length} enforcementOff=${JSON.stringify(off)}`);
  const alerted = dialogs.some((t) => t.includes('浏览器权限还没就位') && t.includes('需要重新打开'));
  const imported = dialogs.some((t) => t.startsWith('alert:导入完成：新建 1 个账号') && !t.includes('导入失败'));
  check('V1 导入仍成功(账号=1，且无失败提示)', list.length === 1 && imported);
  check('V2 授权失败明确告警(不再静默)', alerted);
  check('V3 未授权状态如实显示(enforcementOff=true)', off.length === 1 && off.every((o) => o === true));
} finally {
  await ctxB.close();
  await cloudB.close();
}

console.log(`=== ${results.filter(Boolean).length}/${results.length} 通过 ===`);
process.exitCode = results.every(Boolean) ? 0 : 1;
