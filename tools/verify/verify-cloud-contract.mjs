// 云 API 轻量契约校验：让浏览器验证用的 MockCloud 始终对齐真实的 akso-cloud。
//
// 不复制业务逻辑，也不启动浏览器：在同一进程里启动真实的 akso-cloud（临时 SQLite）
// 与本机 MockCloud，执行同一串登录/读/写请求，比较 HTTP 状态和响应 JSON 的字段形状。
// 只校验字段名与类型（含嵌套对象与数组元素），不比较动态值（id/token/时间戳/计数）。
// 因此它是防 drift 的契约，不是功能等价测试；领域行为的测试仍在两端各自的套件里。
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { MockCloud } from './_lib/cloud-fixture.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const cloudRoot = resolve(process.env.AKSO_CLOUD_ROOT || join(HERE, '..', '..', '..', 'akso-cloud'));
if (!existsSync(join(cloudRoot, 'src', 'http', 'app.ts'))) {
  console.log('SKIP 云 API 契约校验：找不到 akso-cloud 源码（可用 AKSO_CLOUD_ROOT 指定）');
  process.exit(0);
}

const shapeOf = (value) => {
  if (value === null) return 'null';
  if (Array.isArray(value)) {
    if (value.length === 0) return ['array'];
    return ['array', mergeShapes(value.map(shapeOf))];
  }
  if (typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, shapeOf(value[key])]));
  }
  return typeof value;
};

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function mergeShapes(shapes) {
  const first = shapes[0];
  if (shapes.every((shape) => same(shape, first))) return first;
  if (shapes.every((shape) => shape && typeof shape === 'object' && !Array.isArray(shape))) {
    const keys = [...new Set(shapes.flatMap((shape) => Object.keys(shape)))].sort();
    return Object.fromEntries(keys.map((key) => [
      key, mergeShapes(shapes.flatMap((shape) => (key in shape ? [shape[key]] : []))),
    ]));
  }
  if (shapes.every((shape) => Array.isArray(shape))) {
    return ['array', mergeShapes(shapes.flatMap((shape) => (shape.length > 1 ? [shape[1]] : [])))];
  }
  return shapes.map((shape) => (typeof shape === 'string' ? shape : JSON.stringify(shape))).sort().join('|');
}

async function scenario(base, email, password) {
  const out = {};
  const call = async (label, method, path, { token, body, headers = {} } = {}) => {
    const h = { ...headers };
    if (token) h.Authorization = `Bearer ${token}`;
    if (body !== undefined) h['Content-Type'] = 'application/json';
    const res = await fetch(base + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    let json;
    try { json = text ? JSON.parse(text) : null; } catch { json = text; }
    // 输出里不能带真实 token / 口令；这里只保留形状。
    out[label] = { status: res.status, shape: shapeOf(json) };
    return { status: res.status, json };
  };

  await call('login.wrong', 'POST', '/api/auth/login', { body: { email, password: 'wrong-password' } });
  const login = await call('login.ok', 'POST', '/api/auth/login', { body: { email, password } });
  const token = login.json.token;
  await call('me', 'GET', '/api/auth/me', { token });
  await call('key', 'GET', '/api/auth/key', { token });
  await call('profile.get', 'GET', '/api/auth/profile', { token });
  await call('dingtalk.config', 'GET', '/api/auth/dingtalk/config', { token });

  const project = await call('project.create', 'POST', '/api/projects', { token, body: { name: '验证项目', note: '' } });
  const projectId = project.json.project.id;
  const site = await call('site.create', 'POST', '/api/sites', {
    token, body: { name: 'example.com', baseUrl: 'https://example.com', projectId },
  });
  const siteId = site.json.site.id;
  await call('box.create', 'POST', '/api/boxes', { token, body: { name: '验证盒', projectId } });
  const account = await call('account.create', 'POST', '/api/accounts', {
    token, body: { siteId, username: 'alice', password: 'verify-pass', tabName: 'alice', box: '验证盒' },
  });
  const accountId = account.json.account.id;

  await call('accounts.list', 'GET', '/api/accounts', { token });
  await call('sites.list', 'GET', '/api/sites', { token });
  await call('boxes.list', 'GET', '/api/boxes', { token });
  await call('projects.list', 'GET', '/api/projects', { token });
  await call('ui.state', 'GET', '/api/ui/state', { token });
  await call('credential.noHeader', 'POST', `/api/accounts/${accountId}/credential`, { token, body: {} });
  await call('credential.ok', 'POST', `/api/accounts/${accountId}/credential`, {
    token, body: {}, headers: { 'X-Akso-Client': 'akso-pass' },
  });
  await call('account.patch', 'PATCH', `/api/accounts/${accountId}`, { token, body: { tabName: 'alice2' } });
  await call('profile.patch', 'PATCH', '/api/auth/profile', { token, body: { displayName: '契约用户2' } });
  await call('accounts.sort', 'POST', '/api/accounts/sort', { token, body: { box: '验证盒', ids: [accountId] } });
  await call('account.delete', 'DELETE', `/api/accounts/${accountId}`, { token });
  return out;
}

const dataDir = mkdtempSync(join(tmpdir(), 'akso-pass-contract-'));
const realBase = join(cloudRoot, 'src');
const realImport = (rel) => import(pathToFileURL(join(realBase, rel)).href);
const real = await realImport('db/index.ts');
const { startServer } = await realImport('http/app.ts');
const { hashPassword, newFernetKey } = await realImport('security.ts');
const email = 'contract@example.com';
const password = 'Contract-Password-123';
const server = {};
let cloud;
let passed = 0;
try {
  real.openDatabase({ dataDir });
  const now = Date.now();
  real.execute(
    'INSERT INTO user (id,email,password_hash,fernet_key,status,role,display_name,avatar,revision,dingtalk_union_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
    ['contract-user', email, hashPassword(password), newFernetKey(), 'active', 'admin', '契约用户', '', 0, '', now, now],
  );
  server.instance = await startServer(0);
  const realUrl = `http://127.0.0.1:${server.instance.address().port}`;
  cloud = new MockCloud({ email, password, admin: true });
  await cloud.start();

  const [expected, actual] = await Promise.all([
    scenario(realUrl, email, password),
    scenario(cloud.baseUrl, email, password),
  ]);
  console.log('=== MockCloud ↔ akso-cloud 云 API 轻量契约（状态 + JSON 字段形状）===');
  for (const name of Object.keys(expected)) {
    try {
      assert.equal(actual[name]?.status, expected[name].status, `${name} HTTP 状态不一致`);
      assert.deepEqual(actual[name]?.shape, expected[name].shape, `${name} 响应字段形状不一致`);
      console.log(`  ✔ ${name}`);
      passed += 1;
    } catch (error) {
      console.log(`  ✖ ${name}: ${error.message}`);
      console.log(`      真实 akso-cloud: ${JSON.stringify(expected[name])}`);
      console.log(`      MockCloud:       ${JSON.stringify(actual[name])}`);
      process.exitCode = 1;
    }
  }
  console.log(`\n=== 汇总：通过 ${passed}/${Object.keys(expected).length} 条 ===`);
} finally {
  if (cloud) await cloud.close().catch(() => {});
  if (server.instance) await new Promise((resolve) => server.instance.close(resolve));
  try { real.closeDatabase(); } catch {}
  try { rmSync(dataDir, { recursive: true, force: true }); } catch {}
}
