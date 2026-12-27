// 验证脚本共用的本地云契约夹具。
// 只实现 akso-pass 实际依赖的 API 形状；字段名与返回信封对齐 akso-cloud。
// 不是生产后端，不读写真实账号，不访问外部网络。
import http from 'node:http';

const DEFAULT_BOX = '默认盒子';
const clone = (value) => JSON.parse(JSON.stringify(value));

function send(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body === undefined ? '' : JSON.stringify(body));
}

/**
 * 有状态的测试云：支持邮箱密码登录、账号 CRUD、站点/盒子/项目和 ui/state。
 * `baseUrl` 在 start() 后得到；测试通过 background 的 cloud.account.login 会话登录，
 * 不走真实公网。后续浏览器脚本应优先用它，不再手写假令牌或假的存储结构。
 */
export class MockCloud {
  constructor(options = {}) {
    this.email = options.email ?? 'verify@example.com';
    this.password = options.password ?? 'verify-cloud-password';
    this.admin = options.admin ?? true;
    this.token = options.token ?? 'mock-cloud-token';
    this.fernetKey = 'mock-fernet-key';
    this.createdAt = options.createdAt ?? 1700000000000;
    this.displayName = options.displayName ?? '验证用户';
    this.avatar = options.avatar ?? '';
    this.dingtalkEnabled = options.dingtalkEnabled === true;
    this.hits = [];
    this.nextAccount = 1;
    this.nextSite = 1;
    this.projects = [{ id: 'p1', name: '验证项目', note: '', sortOrder: 0, createdAt: this.createdAt, updatedAt: this.createdAt }];
    this.sites = [];
    this.boxes = [{ name: DEFAULT_BOX, isDefault: true, disabled: false, sortOrder: 0, projectId: '', siteId: '' }];
    this.accounts = [];
    this.server = null;
    this.baseUrl = '';
  }

  get user() {
    return {
      id: 'verify-user', email: this.email, displayName: this.displayName,
      avatar: this.avatar, role: this.admin ? 'admin' : 'user', status: 'active', createdAt: this.createdAt,
    };
  }

  seedAccount(input = {}) {
    const site = (input.siteId && this.siteOf(input.siteId))
      ?? this.ensureSite(input.siteHost ?? 'example.com', input.scheme);
    const now = Date.now();
    const row = {
      id: input.id ?? `acc-${this.nextAccount++}`,
      siteId: site.id,
      username: input.username ?? 'verify-user',
      tabName: input.tabName ?? input.username ?? '验证账号',
      box: input.box ?? '',
      sortOrder: input.sortOrder ?? this.accounts.length,
      scheme: input.scheme ?? '',
      password: input.password ?? 'verify-pass',
      note: '',
      role: '',
      tags: [],
      status: 'idle',
      hasPassword: true,
      createdAt: now,
      updatedAt: now,
    };
    this.accounts.push(row);
    return row;
  }

  ensureSite(host, scheme = 'https', autoBox = false, projectId = '') {
    const hostOnly = String(host).replace(/^[a-z]+:\/\//i, '').replace(/\/.*$/, '').toLowerCase();
    const existing = this.sites.find((s) => s.host === hostOnly);
    if (existing) return existing;
    const now = Date.now();
    const site = {
      id: `site-${this.nextSite++}`, name: hostOnly,
      baseUrl: `${scheme || 'https'}://${hostOnly}`, host: hostOnly,
      note: '', kind: '', projectId: '', projectName: '', accountCount: 0,
      createdAt: now, updatedAt: now,
    };
    this.sites.push(site);
    if (autoBox) {
      site.projectId = projectId;
      this.boxes.push({
        name: hostOnly, isDefault: false, disabled: false,
        sortOrder: this.boxes.filter((b) => b.projectId === projectId && !b.isDefault).length,
        projectId, siteId: site.id,
      });
    }
    return site;
  }

  siteOf(siteId) {
    return this.sites.find((s) => s.id === siteId);
  }

  accountView(row) {
    const site = this.siteOf(row.siteId);
    return {
      id: row.id, siteId: row.siteId, username: row.username, tabName: row.tabName,
      sortOrder: row.sortOrder, scheme: row.scheme,
      siteName: site?.name ?? '', siteHost: site?.host ?? '', baseUrl: site?.baseUrl ?? '',
      role: row.role ?? '', tags: row.tags ?? [], note: row.note, status: row.status ?? 'idle',
      box: row.box || DEFAULT_BOX, hasPassword: row.hasPassword !== false,
      createdAt: row.createdAt, updatedAt: row.updatedAt,
    };
  }

  siteView(site) {
    const view = {
      id: site.id, name: site.name, baseUrl: site.baseUrl, note: site.note,
      createdAt: site.createdAt, updatedAt: site.updatedAt,
      accountCount: this.accounts.filter((a) => a.siteId === site.id).length,
    };
    if (site.kind) view.kind = site.kind;
    if (site.projectId) {
      view.projectId = site.projectId;
      view.projectName = this.projects.find((p) => p.id === site.projectId)?.name ?? site.projectName ?? '';
    }
    return view;
  }

  projectView(project) {
    return {
      ...project,
      siteCount: this.sites.filter((s) => s.projectId === project.id).length,
      accountCount: this.accounts.filter((a) => this.boxes.find((b) => b.name === (a.box || DEFAULT_BOX))?.projectId === project.id).length,
    };
  }

  boxView(box) {
    const count = this.accounts.filter((a) => (a.box || DEFAULT_BOX) === box.name).length;
    const isDefault = box.isDefault === true;
    const autoDisabled = isDefault && count === 0;
    return {
      name: box.name, isDefault, disabled: Boolean(box.disabled) || autoDisabled, autoDisabled, count,
      deletable: !isDefault, renameable: !isDefault, bindable: !isDefault,
      siteId: box.siteId ?? '', siteName: this.siteOf(box.siteId)?.name ?? '',
      sortOrder: Number(box.sortOrder ?? 0), projectId: box.projectId ?? '',
      projectName: this.projects.find((p) => p.id === box.projectId)?.name ?? '',
    };
  }

  uiState() {
    const sites = this.sites.map((s) => this.siteView(s));
    const boxes = this.boxes.map((b) => this.boxView(b));
    const projects = this.projects.map((p) => this.projectView(p));
    return {
      format: 'akso-cloud-ui-state', version: 1, revision: this.hits.length, defaultBox: DEFAULT_BOX,
      projects, sites, boxes, accounts: this.accounts.map((a) => this.accountView(a)),
      counts: { accounts: this.accounts.length, sites: sites.length, boxes: boxes.length, projects: projects.length },
    };
  }

  async handle(req, res) {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    let body = {};
    if (chunks.length) {
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { body = {}; }
    }
    const u = new URL(req.url, 'http://mock.local');
    const p = u.pathname;
    const method = req.method ?? 'GET';
    this.hits.push({ method, path: p, body, auth: req.headers.authorization ?? '' });

    if (p === '/api/auth/login' && method === 'POST') {
      if (String(body.email).toLowerCase() !== this.email.toLowerCase() || body.password !== this.password) {
        return send(res, 401, { detail: '邮箱或密码不正确' });
      }
      return send(res, 200, { token: this.token, user: this.user });
    }
    if (p === '/api/auth/register-code' || p === '/api/auth/password-reset-code') {
      return send(res, 200, { ok: true, sentTo: this.email.replace(/^(.).*(@.*)$/, '$1***$2'), expiresInSeconds: 600, resendAfterSeconds: 60 });
    }
    if (p === '/api/auth/password-reset/verify') return send(res, 200, { ok: true });
    if (p === '/api/auth/password-reset') return send(res, 200, { ok: true });
    if (p === '/api/auth/key' && method === 'GET') return send(res, 200, { fernetKey: this.fernetKey, algorithm: 'fernet' });
    if (req.headers.authorization !== `Bearer ${this.token}`) return send(res, 401, { detail: '未登录' });
    if (p === '/api/auth/me') return send(res, 200, { user: this.user });
    if (p === '/api/auth/profile' && method === 'GET') return send(res, 200, {
      profile: this.user,
      maxAvatarBytes: 5 * 1024 * 1024,
      clients: [
        { client: 'workbench', label: 'Akso Workbench', loggedIn: false, online: false, lastSeenAt: 0, version: '' },
        { client: 'pass', label: 'Akso Pass', loggedIn: false, online: false, lastSeenAt: 0, version: '' },
      ],
      dingtalk: { enabled: this.dingtalkEnabled, bound: false, unionId: '', activated: false },
    });
    if (p === '/api/auth/profile' && method === 'PATCH') {
      if (body.displayName !== undefined) this.displayName = String(body.displayName).trim();
      if (body.avatar !== undefined) this.avatar = String(body.avatar);
      return send(res, 200, { profile: this.user });
    }
    if (p === '/api/auth/dingtalk/config') return send(res, 200, {
      enabled: this.dingtalkEnabled,
      missing: this.dingtalkEnabled ? [] : [
        { key: 'AKSO_CLOUD_DINGTALK_APP_KEY', hint: '钉钉企业内部应用 Client ID' },
        { key: 'AKSO_CLOUD_DINGTALK_APP_SECRET', hint: '钉钉企业内部应用 Client Secret' },
      ],
    });
    if (p === '/api/accounts' && method === 'GET') {
      return send(res, 200, { accounts: this.accounts.map((a) => this.accountView(a)), defaultBox: DEFAULT_BOX });
    }
    if (p === '/api/accounts' && method === 'POST') {
      if (!this.siteOf(body.siteId)) return send(res, 400, { detail: '站点不存在' });
      const boxName = String(body.box ?? '');
      if (boxName && !this.boxes.some((b) => b.name === boxName)) {
        this.boxes.push({ name: boxName, isDefault: false, disabled: false, sortOrder: this.boxes.length, projectId: '', siteId: '' });
      }
      const row = this.seedAccount({
        id: `acc-${this.nextAccount++}`, siteId: body.siteId, username: String(body.username ?? ''),
        tabName: String(body.tabName ?? ''), box: String(body.box ?? ''), scheme: body.scheme,
        password: String(body.password ?? ''),
      });
      return send(res, 200, { account: this.accountView(row) });
    }
    const cred = p.match(/^\/api\/accounts\/([^/]+)\/credential$/);
    if (cred && method === 'POST') {
      if (req.headers['x-akso-client'] !== 'akso-pass') return send(res, 403, { detail: '口令只对浏览器扩展 akso-pass 下发' });
      const row = this.accounts.find((a) => a.id === cred[1]);
      return row ? send(res, 200, { username: row.username, password: row.password })
        : send(res, 404, { detail: '账号不存在' });
    }
    const one = p.match(/^\/api\/accounts\/([^/]+)$/);
    if (one && method === 'PATCH') {
      const row = this.accounts.find((a) => a.id === one[1]);
      if (!row) return send(res, 404, { detail: '账号不存在' });
      for (const k of ['username', 'tabName', 'siteId', 'box', 'scheme', 'note', 'sortOrder', 'role', 'tags', 'status']) {
        if (body[k] !== undefined) row[k] = body[k];
      }
      if (body.password) row.password = body.password;
      row.updatedAt = Date.now();
      return send(res, 200, { changed: true, account: this.accountView(row) });
    }
    if (one && method === 'DELETE') {
      this.accounts = this.accounts.filter((a) => a.id !== one[1]);
      return send(res, 200, { ok: true });
    }
    if (p === '/api/accounts/sort' && method === 'POST') {
      for (const [i, id] of (body.ids ?? []).entries()) {
        const row = this.accounts.find((a) => a.id === id);
        if (row) row.sortOrder = i;
      }
      return send(res, 200, { ok: true, box: body.box || DEFAULT_BOX, accounts: this.accounts.map((a) => this.accountView(a)) });
    }
    if (p === '/api/sites' && method === 'GET') return send(res, 200, { sites: this.sites.map((s) => this.siteView(s)) });
    if (p === '/api/sites' && method === 'POST') {
      const raw = String(body.baseUrl ?? `https://${body.name ?? ''}`);
      const match = raw.match(/^(https?):\/\/([^/]+)/i);
      const site = this.ensureSite(match?.[2] ?? String(body.name ?? 'site'), match?.[1] ?? 'https', true, String(body.projectId ?? ''));
      if (body.note !== undefined) site.note = String(body.note);
      return send(res, 200, { site: this.siteView(site), box: site.name });
    }
    if (p === '/api/sites/sort' && method === 'POST') {
      for (const [i, id] of (body.ids ?? []).entries()) {
        const site = this.siteOf(id);
        if (site) site.sortOrder = i;
      }
      return send(res, 200, { ok: true });
    }
    if (p === '/api/boxes' && method === 'GET') {
      return send(res, 200, { default: DEFAULT_BOX, boxes: this.boxes.map((b) => this.boxView(b)), total: this.accounts.length });
    }
    if (p === '/api/boxes' && method === 'POST') {
      const name = String(body.name ?? '').trim();
      const projectId = String(body.projectId ?? '');
      let box = this.boxes.find((b) => b.name === name);
      if (name && !box) {
        box = { name, isDefault: false, disabled: false, sortOrder: this.boxes.filter((b) => b.projectId === projectId && !b.isDefault).length, projectId, siteId: '' };
        this.boxes.push(box);
      }
      if (!box) return send(res, 400, { detail: '盒子名不能为空' });
      const view = this.boxView(box);
      return send(res, 200, { ok: true, name, projectId, sortOrder: view.sortOrder, box: view });
    }
    if (p === '/api/projects' && method === 'GET') return send(res, 200, { projects: this.projects.map((p) => this.projectView(p)) });
    if (p === '/api/projects' && method === 'POST') {
      const now = Date.now();
      const row = { id: `p${this.projects.length + 1}`, name: String(body.name ?? ''), note: String(body.note ?? ''), sortOrder: this.projects.length, createdAt: now, updatedAt: now };
      this.projects.push(row);
      return send(res, 200, { project: this.projectView(row) });
    }
    if (p === '/api/ui/state') return send(res, 200, this.uiState());
    return send(res, 404, { detail: `mock-cloud: 未实现 ${method} ${p}` });
  }

  async start() {
    if (this.server) return this;
    this.server = http.createServer((req, res) => {
      void this.handle(req, res).catch((error) => send(res, 500, { detail: String(error) }));
    });
    await new Promise((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    this.baseUrl = `http://127.0.0.1:${this.server.address().port}`;
    return this;
  }

  async close() {
    if (!this.server) return;
    await new Promise((resolve) => this.server.close(resolve));
    this.server = null;
  }
}

export const MOCK_CLOUD_ORIGIN = 'https://www.dragonrain.top';

/**
 * 将 SW 发往生产云的请求仅重定向到本机夹具；产品代码仍走 cloud.account.login
 * → finishSignIn → cloudRequest 的真实链路，auth.baseUrl 仍是生产默认值。
 * 这避免在产品运行时加入测试后门，也无需伪造 chrome.storage 里的会话。
 */
export async function connectMockCloud(context, cloud) {
  await cloud.start();
  let worker = context.serviceWorkers()[0];
  if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 15000 });
  await worker.evaluate(({ origin, target }) => {
    const previous = globalThis.__aksoVerifyFetch;
    const base = previous?.base ?? globalThis.fetch.bind(globalThis);
    globalThis.__aksoVerifyFetch = { base, origin, target };
    globalThis.fetch = (input, init) => {
      const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (raw === origin || raw.startsWith(`${origin}/`)) {
        const RequestCtor = globalThis.Request;
        const rewritten = raw.replace(origin, target);
        if (input instanceof RequestCtor) return base(new RequestCtor(rewritten, input), init);
        return base(rewritten, init);
      }
      return base(input, init);
    };
  }, { origin: MOCK_CLOUD_ORIGIN, target: cloud.baseUrl });
  return cloud;
}

/** 经产品自己的 cloud.account.login 消息完成一次真实登录。 */
export async function loginFixture(page, cloud, password = cloud.password) {
  const reply = await page.evaluate(({ email, password }) => chrome.runtime.sendMessage({
    kind: 'cloud.account.login', email, password,
  }), { email: cloud.email, password });
  if (!reply?.result?.ok) throw new Error(`夹具登录失败: ${JSON.stringify(reply)}`);
  return reply.result.data;
}
