// 更新版本比较判据
import assert from 'node:assert/strict';
import {
  applyUpdateDefaults,
  compareVersions,
  emptyUpdateState,
  isNewerMinorVersion,
  isNewerVersion,
  parseReleasePayload,
  shouldAutoCheck,
  shouldPrompt,
  UPDATE_CHECK_INTERVAL_MS,
  UPDATE_DOWNLOAD_PAGE_URL,
  UPDATE_FEED_URL,
} from '../../packages/extension/src/shared/update-logic.ts';

let passed = 0;
const ok = (label, cond) => {
  assert.ok(cond, label);
  passed += 1;
  console.log(`  OK  ${label}`);
};

console.log('=== 1. 版本比较（数字段，不是字符串） ===');
ok('4.2.55 > 4.2.54', compareVersions('4.2.55', '4.2.54') > 0);
ok('v4.2.54 == 4.2.54', compareVersions('v4.2.54', '4.2.54') === 0);
ok('4.2.10 > 4.2.9（字符串比较会判反）', compareVersions('4.2.10', '4.2.9') > 0);
ok('4.3.0 > 4.2.99', compareVersions('4.3.0', '4.2.99') > 0);
ok('4.2.55-beta < 4.2.55', compareVersions('4.2.55-beta', '4.2.55') < 0);
ok('4.2.55+build == 4.2.55（构建元数据不参与比较）', compareVersions('4.2.55+build', '4.2.55') === 0);

console.log('\n=== 2. 是否"有更新" ===');
ok('4.2.55 比 4.2.54 新（完整版本）', isNewerVersion('4.2.55', '4.2.54') === true);
ok('同版本不算更新', isNewerVersion('4.2.54', '4.2.54') === false);
ok('旧版本不算更新', isNewerVersion('4.2.53', '4.2.54') === false);
ok('null / 空串不算更新', isNewerVersion(null, '4.2.54') === false && isNewerVersion('', '4.2.54') === false);
ok('不合法的 tag 不算更新', isNewerVersion('latest', '4.2.54') === false);

console.log('\n=== 2b. 更新提醒只看到 major.minor ===');
ok('4.2.55 → 4.2.54：补丁位不算更新', isNewerMinorVersion('4.2.55', '4.2.54') === false);
ok('4.2.99 → 4.2.54：补丁位不提醒', isNewerMinorVersion('4.2.99', '4.2.54') === false);
ok('4.3.0 → 4.2.99：跨 minor 提醒', isNewerMinorVersion('4.3.0', '4.2.99') === true);
ok('4.4.0 → 4.5.0：跨 minor 提醒', isNewerMinorVersion('4.5.0', '4.4.0') === true);
ok('5.0.0 → 4.9.9：跨 major 提醒', isNewerMinorVersion('5.0.0', '4.9.9') === true);
ok('4.3.0-beta → 4.3.0：同 minor 不提醒', isNewerMinorVersion('4.3.0-beta', '4.3.0') === false);

console.log('\n=== 3. latest.json 响应解析 ===');
ok('更新源指向 akso-cloud 的 latest.json', UPDATE_FEED_URL === 'https://www.dragonrain.top/downloads/akso-pass/latest.json');
const good = parseReleasePayload({
  format: 'akso-pass-latest',
  version: '4.2.60',
  tag: 'v4.2.60',
  releaseUrl: 'https://github.com/jizi-dragon/akso-pass/releases/tag/v4.2.60',
  name: 'v4.2.60 更新提醒',
  publishedAt: '2026-11-09T00:00:00Z',
});
ok('合法 latest.json → 版本号 4.2.60', good !== null && good.version === '4.2.60');
ok('旧清单里的 GitHub 链接不再往外指 → 落到云端下载页', good !== null && good.url === UPDATE_DOWNLOAD_PAGE_URL);
ok('云端 releaseUrl 原样保留', parseReleasePayload({
  version: '4.2.60',
  releaseUrl: `${UPDATE_DOWNLOAD_PAGE_URL}?from=feed`,
})?.url === `${UPDATE_DOWNLOAD_PAGE_URL}?from=feed`);
ok('没有 releaseUrl → 云端下载页', parseReleasePayload({ version: '4.2.60' })?.url === UPDATE_DOWNLOAD_PAGE_URL);
ok('缺 version/tag → null', parseReleasePayload({ releaseUrl: 'x' }) === null);
ok('version 不是 semver → null', parseReleasePayload({ version: 'nightly' }) === null);
ok('非对象 → null', parseReleasePayload(null) === null);
ok('兼容旧 GitHub 载荷（tag_name/html_url）', parseReleasePayload({
  tag_name: 'v4.2.61',
  html_url: 'https://github.com/jizi-dragon/akso-pass/releases/tag/v4.2.61',
})?.version === '4.2.61');

console.log('\n=== 4. 提醒判定（忽略此版本后不再打扰） ===');
const base = { ...emptyUpdateState('4.2.54'), latestVersion: '4.3.0', releaseUrl: 'https://github.com/jizi-dragon/akso-pass/releases/latest' };
ok('跨 minor 且未忽略 → 提醒', shouldPrompt(base) === true);
ok('忽略当前最新版 → 不提醒', shouldPrompt({ ...base, dismissedVersion: '4.3.0' }) === false);
ok('忽略旧版、又出了新 minor → 仍提醒', shouldPrompt({ ...base, latestVersion: '4.4.0', dismissedVersion: '4.3.0' }) === true);
ok('同 minor 的补丁版 → 不提醒', shouldPrompt({ ...base, latestVersion: '4.2.99' }) === false);
ok('没有新版本 → 不提醒', shouldPrompt({ ...base, latestVersion: '4.2.54' }) === false);

console.log('\n=== 5. 自动检查节流（6 小时） ===');
const now = 1_800_000_000_000;
ok('从未检查 → 检查', shouldAutoCheck(null, now) === true);
ok('5 分钟前检查过 → 跳过', shouldAutoCheck({ ...base, checkedAt: now - 5 * 60_000 }, now) === false);
ok('刚好 6 小时 → 检查', shouldAutoCheck({ ...base, checkedAt: now - UPDATE_CHECK_INTERVAL_MS }, now) === true);

console.log('\n=== 6. 存储归一化（坏数据不崩） ===');
ok('null → 空状态', applyUpdateDefaults(null, '4.2.54').latestVersion === null);
ok('字符串 → 空状态', applyUpdateDefaults('oops', '4.2.54').currentVersion === '4.2.54');
ok('部分字段 → 保留并补全', (() => {
  const state = applyUpdateDefaults({ latestVersion: '4.2.60', checkedAt: 123 }, '4.2.54');
  return state.latestVersion === '4.2.60' && state.checkedAt === 123 && state.dismissedVersion === null;
})());
ok('currentVersion 永远用运行版本覆盖', applyUpdateDefaults({ currentVersion: '0.0.1' }, '4.2.55').currentVersion === '4.2.55');

console.log('\n=== 7. 口径自证：只提醒，不自动更新 ===');
const source = await (await import('node:fs/promises')).readFile(
  new URL('../../packages/extension/src/background/update-check.ts', import.meta.url),
  'utf8',
);
ok('后台模块里没有解压/安装/套件管理调用（不会自己换掉扩展）', !/unzip|installUpdate|chrome\.management|chrome\.downloads/i.test(source));
ok('下载更新包用的是 chrome.tabs.create（把预签名地址交给浏览器下载）', source.includes('chrome.tabs.create'));

console.log(`\n=== 汇总：${passed} 条全部通过 ===`);
