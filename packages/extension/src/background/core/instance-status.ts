// 实例生命周期状态读写

export interface InstanceContext {
  href: string;
  origin: string;
  /** URL 的 `bid` */
  objectId: string;
  /** URL 的 `id` */
  instanceId: string;
  menuId: string;
}

function safeDecode(v: string): string {
  try {
    return decodeURIComponent(v);
  } catch {
    return v.replace(/%2F/gi, '/').replace(/%3F/gi, '?').replace(/%3D/gi, '=').replace(/%26/gi, '&');
  }
}

// 取查询参数（防同尾误匹配）
function pickParam(text: string, name: string): string {
  if (!text) {
    return '';
  }
  const m = new RegExp(`[?&#/]${name}=([^&#]*)`).exec(text);
  if (m) {
    return safeDecode(m[1]);
  }
  const m2 = new RegExp(`^${name}=([^&#]*)`).exec(text);
  return m2 ? safeDecode(m2[1]) : '';
}

// 从 __iframe 参数解出真实地址
export function extractIframeInner(rawUrl: string): string {
  const i = rawUrl.indexOf('__iframe=');
  if (i === -1) {
    return '';
  }
  const start = i + '__iframe='.length;
  let end = rawUrl.indexOf('&', start);
  if (end === -1) {
    end = rawUrl.length;
  }
  return safeDecode(rawUrl.slice(start, end));
}

// 解析页签 URL 的实例上下文
export function parseInstanceContext(rawUrl: string): InstanceContext | null {
  let origin = '';
  try {
    const u = new URL(rawUrl);
    if (!/^https?:$/.test(u.protocol)) {
      return null;
    }
    origin = u.origin;
  } catch {
    return null;
  }

  let objectId = pickParam(rawUrl, 'bid');
  let instanceId = pickParam(rawUrl, 'id');
  const menuId = pickParam(rawUrl, 'mid');

  if (!objectId || !instanceId) {
    const inner = extractIframeInner(rawUrl);
    if (inner) {
      if (!objectId) {
        objectId = pickParam(inner, 'bid');
      }
      if (!instanceId) {
        instanceId = pickParam(inner, 'id');
      }
    }
  }

  return { href: rawUrl, origin, objectId, instanceId, menuId };
}

// 判断能否定位具体实例
export function isInstanceContext(ctx: InstanceContext | null): boolean {
  if (!ctx || !ctx.instanceId) {
    return false;
  }
  try {
    if (new URL(ctx.href).pathname.startsWith('/admin/')) {
      return false;
    }
  } catch {
    return false;
  }
  return true;
}

interface PageStatusItem {
  id: string;
  code: string;
  name: string;
}

interface PageStatusResult {
  ok: boolean;
  error?: string;
  /** 服务端返回的非 JSON / 非 2xx 时的可读摘要 */
  lifecycleName: string;
  statuses: PageStatusItem[];
  hiddenCount: number;
  /** 实例当前状态正好落在被过滤掉的停用项上 */
  currentDisabled: boolean;
  /** 从实例响应里读到的当前状态名（读不到为空串） */
  currentFromApi: string;
  /** 从页面 DOM 读到的当前状态文字（读不到为空串） */
  currentFromDom: string;
  /** objectId 是反查得来的 */
  resolvedObjectId: boolean;
}

// 页面主世界：拉状态列表
export function pageLoadStatuses(arg: {
  objectId: string;
  instanceId: string;
  menuId: string;
}): Promise<PageStatusResult> {
  const fail = (error: string): PageStatusResult => ({
    ok: false,
    error,
    lifecycleName: '',
    statuses: [],
    hiddenCount: 0,
    currentDisabled: false,
    currentFromApi: '',
    currentFromDom: '',
    resolvedObjectId: false,
  });

  async function request(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<{ status: number; data: unknown; text: string }> {
    const res = await fetch(location.origin + path, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    return { status: res.status, data, text };
  }

  // 校验服务端信封，message 非空即失败
  function unwrap(r: { status: number; data: unknown; text: string }): { ok: boolean; data: unknown; msg: string } {
    if (r.status < 200 || r.status >= 300) {
      return { ok: false, data: null, msg: `HTTP ${r.status}` };
    }
    const rec = r.data && typeof r.data === 'object' ? (r.data as Record<string, unknown>) : null;
    if (!rec) {
      return { ok: false, data: null, msg: '响应不是 JSON' };
    }
    const msg = typeof rec.message === 'string' ? rec.message.trim() : '';
    const code = typeof rec.code === 'number' ? rec.code : 0;
    if (msg && code !== 0) {
      return { ok: false, data: null, msg };
    }
    return { ok: true, data: 'data' in rec ? rec.data : rec, msg };
  }

  // 按谓词 BFS 查找（不硬编码路径）
  function bfs(root: unknown, maxDepth: number, hit: (v: unknown) => boolean): unknown {
    const queue: { v: unknown; d: number }[] = [{ v: root, d: 0 }];
    while (queue.length) {
      const { v, d } = queue.shift()!;
      if (hit(v)) {
        return v;
      }
      if (d >= maxDepth || !v || typeof v !== 'object') {
        continue;
      }
      if (Array.isArray(v)) {
        for (const item of v) {
          queue.push({ v: item, d: d + 1 });
        }
      } else {
        for (const item of Object.values(v as Record<string, unknown>)) {
          queue.push({ v: item, d: d + 1 });
        }
      }
    }
    return null;
  }

  function asStr(v: unknown): string {
    return typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '';
  }

  return (async (): Promise<PageStatusResult> => {
    let objectId = arg.objectId;
    let resolvedObjectId = false;

    if (!objectId && arg.menuId) {
      const r = await request('GET', `/api/platform/UserView/GetViewList?menuId=${encodeURIComponent(arg.menuId)}`);
      const u = unwrap(r);
      if (u.ok) {
        const found = bfs(u.data, 4, (v) => {
          const o = v as Record<string, unknown> | null;
          if (!o || typeof o !== 'object' || Array.isArray(o)) {
            return false;
          }
          const bid = asStr(o.objectId) || asStr(o.basicObjectId) || asStr(o.bid);
          return Boolean(bid);
        }) as Record<string, unknown> | null;
        if (found) {
          objectId = asStr(found.objectId) || asStr(found.basicObjectId) || asStr(found.bid);
          resolvedObjectId = Boolean(objectId);
        }
      }
      if (!objectId) {
        return fail('无法从当前页面确定对象（objectId 缺失，且视图反查未命中）');
      }
    }
    if (!objectId) {
      return fail('当前页面地址里没有 objectId（bid），无法查询状态列表');
    }

    // 第一步：取表单实例挖 lifecycle
    const form = await request('POST', '/api/platform/Layout/GetFormInstance', {
      objectId,
      instanceId: arg.instanceId,
      isCopy: false,
    });
    const fu = unwrap(form);
    if (!fu.ok) {
      return fail(`获取实例信息失败：${fu.msg}`);
    }

    const lifecycle = bfs(fu.data, 4, (v) => {
      const o = v as Record<string, unknown> | null;
      return Boolean(o && typeof o === 'object' && !Array.isArray(o) && typeof o.id === 'string' && 'name' in o && 'code' in o);
    }) as Record<string, unknown> | null;
    // 按名字再找一次 lifecycle
    const named = bfs(fu.data, 3, (v) => {
      const o = v as Record<string, unknown> | null;
      if (!o || typeof o !== 'object' || Array.isArray(o)) {
        return false;
      }
      const lc = (o as Record<string, unknown>).lifecycle;
      return Boolean(lc && typeof lc === 'object' && !Array.isArray(lc));
    }) as Record<string, unknown> | null;
    const lcObj = ((named?.lifecycle as Record<string, unknown> | undefined) ?? lifecycle ?? null) as
      | Record<string, unknown>
      | null;

    const lifecycleId = lcObj ? asStr(lcObj.id) : '';
    const lifecycleName = lcObj ? asStr(lcObj.name) : '';
    if (!lifecycleId) {
      return fail('实例响应里没有找到生命周期（lifecycle.id）');
    }

    // 从响应常见字段读当前状态
    let currentFromApi = '';
    const inst = bfs(fu.data, 2, (v) => {
      const o = v as Record<string, unknown> | null;
      return Boolean(
        o &&
          typeof o === 'object' &&
          !Array.isArray(o) &&
          (asStr(o.statusName) || asStr(o.stateName) || asStr(o.statusText)),
      );
    }) as Record<string, unknown> | null;
    if (inst) {
      currentFromApi = asStr(inst.statusName) || asStr(inst.stateName) || asStr(inst.statusText);
    }

    // 第 2 步：读状态列表
    const listRes = await request(
      'GET',
      `/api/config/lifecycle/Status/GetListByBasicId?basicId=${encodeURIComponent(lifecycleId)}`,
    );
    const lu = unwrap(listRes);
    if (!lu.ok) {
      return fail(`获取状态列表失败：${lu.msg}`);
    }
    const arr = bfs(lu.data, 3, (v) => {
      if (!Array.isArray(v) || v.length === 0) {
        return false;
      }
      return v.every((it) => {
        const o = it as Record<string, unknown> | null;
        return Boolean(o && typeof o === 'object' && (asStr(o.code) || asStr(o.name)));
      });
    }) as unknown[] | null;
    if (!arr) {
      return fail('状态列表响应里没有找到状态数组');
    }
    // 字段含义：false/停用词算停用
    const off = (v: unknown): boolean => v === false || v === 0 || v === 'false' || v === '0';
    const on = (v: unknown): boolean => v === true || v === 1 || v === 'true' || v === '1';
    const enabledOf = (o: Record<string, unknown>): boolean => {
      if (off(o.isEnabled) || off(o.enabled) || off(o.enable)) {
        return false;
      }
      if (on(o.isDeleted) || on(o.isDisabled) || on(o.disabled)) {
        return false;
      }
      return true;
    };
    const all = arr.map((it) => {
      const o = it as Record<string, unknown>;
      const code = asStr(o.code);
      return {
        item: { id: asStr(o.id) || code, code, name: asStr(o.name) || code } as PageStatusItem,
        enabled: enabledOf(o),
      };
    });
    const statuses: PageStatusItem[] = all.filter((x) => x.enabled).map((x) => x.item);
    const hiddenCount = all.length - statuses.length;

    // 兜底：从页面文字读当前状态
    let currentFromDom = '';
    const sels = ['.status-text_4fqtL', '[class*="status-text_"]'];
    for (const sel of sels) {
      try {
        const el = document.querySelector(sel);
        if (!el) {
          continue;
        }
        const t = (el.getAttribute('title') || el.textContent || '').trim();
        if (t) {
          currentFromDom = t;
          break;
        }
      } catch {
        // 选择器语法问题不致命，继续
      }
    }

    // 停用项显式报「已停用」
    const currentName = currentFromApi || currentFromDom;
    const currentDisabled = Boolean(
      currentName && all.some((x) => !x.enabled && x.item.name === currentName),
    );

    return {
      ok: true,
      lifecycleName,
      statuses,
      hiddenCount,
      currentDisabled,
      currentFromApi,
      currentFromDom,
      resolvedObjectId,
    };
  })();
}

// 页面主世界：改状态
function pageChangeStatus(arg: {
  instanceId: string;
  code: string;
}): Promise<{ ok: boolean; error?: string; unknown?: boolean }> {
  return (async () => {
    if (!arg.instanceId) {
      return { ok: false, error: '缺少 instanceId，无法修改状态' };
    }
    if (!arg.code) {
      return { ok: false, error: '该状态缺少 code，已中止（不会用名称顶替）' };
    }

    let res: Response;
    try {
      res = await fetch(
        `${location.origin}/api/openapi/v1.0/Object/status/${encodeURIComponent(arg.instanceId)}/${encodeURIComponent(arg.code)}`,
        { method: 'POST', credentials: 'same-origin' },
      );
    } catch (e) {
      return { ok: false, error: `请求失败：${e instanceof Error ? e.message : String(e)}` };
    }

    const text = await res.text().catch(() => '');
    if (res.status < 200 || res.status >= 300) {
      return { ok: false, error: `服务端返回 HTTP ${res.status}${text ? `：${text.slice(0, 160)}` : ''}` };
    }

    let data: unknown = null;
    let parsed = true;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      parsed = false;
    }
    if (!parsed) {
      //   否则被网关/门户拦截的错误页会被当成「切换成功」并刷掉页面。
      return { ok: false, error: `响应不是合法 JSON（可能被网关拦截），未确认是否成功：${text.slice(0, 160)}` };
    }

    const rec = data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
    const msg = rec && typeof rec.message === 'string' ? rec.message.trim() : '';
    const code = rec && typeof rec.code === 'number' ? rec.code : 0;
    if (msg && code !== 0) {
      return { ok: false, error: msg };
    }
    // 但上面已把「非 JSON」这条错误路径摘出来了。
    return { ok: true };
  })();
}

// 页面主世界执行自包含函数
async function runInPage<T>(tabId: number, func: (...args: never[]) => unknown, args: unknown[]): Promise<T> {
  const injection: chrome.scripting.ScriptInjection<any[], unknown> = {
    target: { tabId },
    world: 'MAIN',
    func: func as (...a: any[]) => unknown,
    args,
  };
  const results = await chrome.scripting.executeScript(injection);
  const first = results?.[0];
  if (!first) {
    throw new Error('页面脚本没有返回结果（可能被 CSP 或权限拦截）');
  }
  return first.result as T;
}

export interface LoadedStatuses {
  lifecycleName: string;
  statuses: { id: string; code: string; name: string }[];
  currentName: string;
  /** 被过滤掉的停用/已删除状态数 */
  hiddenCount: number;
  /** 当前状态本身已被停用（被过滤掉） */
  currentDisabled: boolean;
}

/** B3：读实例状态列表（含当前状态推断） */
export async function loadInstanceStatuses(tabId: number, ctx: InstanceContext): Promise<LoadedStatuses> {
  const r = await runInPage<PageStatusResult>(tabId, pageLoadStatuses, [
    { objectId: ctx.objectId, instanceId: ctx.instanceId, menuId: ctx.menuId },
  ]);
  if (!r.ok) {
    throw new Error(r.error || '读取状态列表失败');
  }
  return {
    lifecycleName: r.lifecycleName,
    statuses: r.statuses,
    currentName: r.currentFromApi || r.currentFromDom,
    hiddenCount: r.hiddenCount,
    currentDisabled: r.currentDisabled,
  };
}

/** B4：切状态 */
export async function changeInstanceStatus(
  tabId: number,
  instanceId: string,
  code: string,
): Promise<void> {
  const r = await runInPage<{ ok: boolean; error?: string }>(tabId, pageChangeStatus, [{ instanceId, code }]);
  if (!r.ok) {
    throw new Error(r.error || '修改状态失败');
  }
}
