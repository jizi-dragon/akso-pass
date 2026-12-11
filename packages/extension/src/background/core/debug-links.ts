// 调试跳转地址解析

import { buildDebugTargets } from '../../shared/deeplinks';
import type { DebugLinks, DebugMenuRef, DebugWorkflowRef } from '../../shared/messages';
import { getLogger } from '../../shared/log';

const log = getLogger('debug-links');

interface PageDebugContext {
  object?: { id: string; code?: string; name?: string };
  lifecycle?: { id: string; name?: string } | null;
  menus?: DebugMenuRef[];
  view?: { id: string; name?: string; code?: string; bound?: boolean } | null;
  /** 当前页所在的菜单（菜单设置定位用） */
  menu?: DebugMenuRef | null;
  error?: string;
}

// 页面主世界：解析调试上下文
async function pageResolveDebugContext(): Promise<PageDebugContext> {
  const read = (key: string): string => {
    const q = new URLSearchParams(location.search);
    const direct = q.get(key);
    if (direct) {
      return direct;
    }
    const hash = location.hash.startsWith('#') ? location.hash.slice(1) : location.hash;
    const i = hash.indexOf('?');
    return i >= 0 ? (new URLSearchParams(hash.slice(i + 1)).get(key) ?? '') : '';
  };
  const str = (v: unknown): string => (typeof v === 'string' ? v : '');

  // 平台列表接口的形状不稳定（数组 / {datas} / {rows} / {list} 都见过），统一取一组行
  const rowsOf = (raw: unknown): Array<Record<string, unknown>> => {
    if (Array.isArray(raw)) {
      return raw as Array<Record<string, unknown>>;
    }
    const o = raw as Record<string, unknown> | null;
    if (o && typeof o === 'object') {
      for (const k of ['datas', 'data', 'rows', 'list', 'items']) {
        const v = o[k];
        if (Array.isArray(v)) {
          return v as Array<Record<string, unknown>>;
        }
      }
    }
    return [];
  };

  // 「表格视图」在平台里是 **UserView**，不是 Listlayout（列表布局）—— 2026-12-11 用户口径：
  // **视图不同于列表布局**。拿 listLayoutId 去开视图设置页，得到的是一条查不到的 id（页面一直转圈）。
  // 页面渲染列表时必然按视图 id 取一次视图（`UserView/GetView?id=…`），资源计时里留着这条请求。
  const pageViewId = (): string => {
    try {
      const entries = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
      const key = /[?&](?:id|viewid|view_id)=([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;
      for (let i = entries.length - 1; i >= 0; i -= 1) {
        const name = entries[i].name || '';
        if (!/\/UserView\//i.test(name)) continue;
        const m = key.exec(name);
        if (m) return m[1];
      }
    } catch {
      // 拿不到资源计时就交给菜单反查
    }
    return '';
  };

  let token = '';
  try {
    token = sessionStorage.getItem('__auth_token__') || localStorage.getItem('__auth_token__') || '';
  } catch {
    token = '';
  }
  token = String(token).trim();
  if (token.startsWith('"') && token.endsWith('"')) {
    try {
      token = JSON.parse(token) as string;
    } catch {
      // 保持原值
    }
  }
  if (!token) {
    return { error: '未登录：当前页没有平台令牌' };
  }

  const call = async (path: string, init?: RequestInit): Promise<unknown> => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    try {
      const headers: Record<string, string> = {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      };
      if (init?.body) {
        headers['Content-Type'] = 'application/json';
      }
      const res = await fetch(path, {
        credentials: 'include',
        ...init,
        headers,
        signal: ctrl.signal,
      });
      if (res.status === 401 || res.status === 403) {
        throw new Error('登录已失效，请在平台重新登录');
      }
      if (!res.ok) {
        throw new Error(`平台接口返回 ${res.status}`);
      }
      const json = (await res.json()) as { code?: number; message?: string; data?: unknown };
      if (typeof json?.code === 'number' && json.code !== 0) {
        throw new Error(json.message || '平台接口返回失败');
      }
      return json?.data ?? json;
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') {
        throw new Error('平台接口超时');
      }
      throw e;
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    const pathname = location.pathname;
    const menuId = read('mid') || read('menuId');
    let objectId = read('bid') || read('objectId');
    let lifecycleId = '';
    let instanceId = read('id') || read('instanceId') || '';

    // 匹配生命周期详情页路径
    const lifeMatch = pathname.match(/\/admin\/config\/lifecycle\/([A-Za-z0-9_-]{8,64})/);
    if (lifeMatch) {
      lifecycleId = lifeMatch[1];
      instanceId = '';
    }

    if (!objectId && /\/admin\/config\/workflow\/edit\b/.test(pathname)) {
      const cfgId = read('id');
      if (cfgId) {
        const wf = (await call(
          `/api/platform/Workflow/GetWorkflowBasic?id=${encodeURIComponent(cfgId)}`,
        )) as Record<string, unknown> | null;
        if (wf) {
          objectId = str(wf.objectId);
          lifecycleId = lifecycleId || str(wf.lifecycleId);
        }
      }
      instanceId = '';
    }

    if (
      !objectId &&
      /\/admin\/config\/(basic-objects\/edit\/(base|list-layout|relation)|object-interface\/detail)\b/.test(pathname)
    ) {
      objectId = read('id');
      instanceId = '';
    }
    if (!objectId && /\/admin\/config\/form-layout\/list\b/.test(pathname)) {
      objectId = read('bid') || read('id');
      instanceId = '';
    }

    // 菜单权限表（反查 mid 与菜单）
    let allMenus: Array<Record<string, unknown>> = [];
    try {
      const raw = (await call('/api/platform/Menu/GetUserMenuPermission')) as unknown;
      allMenus = Array.isArray(raw) ? (raw as Array<Record<string, unknown>>) : [];
    } catch {
      allMenus = [];
    }

    if (!objectId && lifecycleId) {
      try {
        const raw = (await call('/api/platform/BasicObject/AllEnableObjects')) as unknown;
        const all = Array.isArray(raw) ? (raw as Array<Record<string, unknown>>) : [];
        const hit = all.find((o) => str(o.lifeCycleId) === lifecycleId);
        if (hit) objectId = str(hit.id);
      } catch {
      }
    }

    // 业务页：只有 mid 时按菜单反查 objectId
    if (!objectId && menuId) {
      const hit = allMenus.find(
        (m) => str(m.menuId) === menuId || str(m.id) === menuId,
      );
      const found = hit
        ? [str(hit.objectId), str(hit.bid), str(hit.businessObjectId)].find((x) => x.length > 0)
        : undefined;
      if (found) {
        objectId = found;
      }
    }

    if (!objectId) {
      return {
        error: '当前页没有业务对象上下文（URL 里没有 bid / id，菜单里也没找到）',
      };
    }

    // 对象详情（名称 / code / 生命周期）。
    let form: Record<string, unknown> | null = null;
    try {
      const raw = (await call('/api/platform/Layout/GetFormInstance', {
        method: 'POST',
        body: JSON.stringify({ objectId, instanceId, isCopy: false }),
      })) as Record<string, unknown> | null;
      form = raw && typeof raw === 'object' ? raw : null;
    } catch {
      form = null;
    }
    let basic = (form?.basicObject && typeof form.basicObject === 'object'
      ? form.basicObject
      : (form ?? { id: objectId })) as Record<string, unknown>;
    if (!form || !str(basic.name)) {
      try {
        const raw = (await call('/api/platform/BasicObject/AllEnableObjects')) as unknown;
        const all = Array.isArray(raw) ? (raw as Array<Record<string, unknown>>) : [];
        const hit = all.find((o) => str(o.id) === objectId);
        if (hit) basic = { ...basic, ...hit };
      } catch {
        // 还是拿不到就接受空名称，不影响 id 与其它入口
      }
    }
    const lifeRaw = (form?.lifecycle && typeof form.lifecycle === 'object'
      ? form.lifecycle
      : null) as Record<string, unknown> | null;

    const id = str(basic.id) || objectId;
    const lifeId = str(basic.lifeCycleId) || str(lifeRaw?.id) || lifecycleId;
    const enabled = basic.enableLifeCycle !== false;

    // 按 objectId 过滤业务菜单
    const menus: DebugMenuRef[] = [];
    const seen = new Set<string>();
    for (const m of allMenus) {
      if (str(m.objectId).toLowerCase() !== id.toLowerCase()) continue;
      const mid = str(m.menuId) || str(m.id);
      const name = str(m.name);
      const link = str(m.linkurl);
      const path = link.startsWith('/') && !link.startsWith('//') && !link.includes('\\')
        ? link
        : `/web/view?mid=${encodeURIComponent(mid)}`;
      if (!mid || !name || !path || seen.has(path)) continue;
      seen.add(path);
      menus.push({ id: mid, name, code: str(m.code) || undefined, path });
      if (menus.length >= 12) break;
    }

    // 表格视图（「视图设置」编辑的是 **UserView**，不是 Listlayout —— 用户口径「视图不同于列表布局」）：
    // ★ 2026-12-11 业务页 `/web/view?mid=..&cid=..` 上想改视图，原来只能手敲
    //   `/admin/config/view-management/edit?id=..`；cid 也不是视图 id。
    // ★★ 当天两次被真机打回：① 用「菜单行的 listLayoutId」当视图 id ⇒ 打不开；
    //   ② 用页面上的 listlayoutId 也一样 ⇒ 那是**列表布局**的 id，另有一张表。
    //   所以只认 UserView：① 页面自己刚请求过的 `UserView/GetView?id=`（最准）
    //   ② 该菜单的 `UserView/GetViewList?menuId=`（有默认标记就取默认那张）③ 都没有就不给 id，
    //   入口落「视图」列表页。`source` 记录来源，界面按它说人话。
    let view: {
      id: string;
      name?: string;
      code?: string;
      bound?: boolean;
      source?: 'page' | 'menu' | 'default';
    } | null = null;
    try {
      let viewId = str(pageViewId());
      let source: 'page' | 'menu' = 'page';
      let rows: Array<Record<string, unknown>> = [];

      if (!viewId && menuId) {
        try {
          rows = rowsOf(
            await call(`/api/platform/UserView/GetViewList?menuId=${encodeURIComponent(menuId)}`),
          );
        } catch {
          rows = [];
        }
        const def =
          rows.find(
            (r) => r.isDefault === true || r.isDefaultView === true || r.default === true,
          ) ?? rows[0];
        viewId = str(def?.id) || str(def?.viewId);
        if (viewId) source = 'menu';
      }

      if (viewId) {
        const known = rows.find((r) => str(r.id).toLowerCase() === viewId.toLowerCase());
        let name = str(known?.name) || '';
        let code = str(known?.code) || '';
        if (!name) {
          // 页面给的那个 id 不在菜单列表里（很常见：默认视图之外的），按 id 问一次视图详情拿名字
          try {
            const one = (await call(
              `/api/platform/UserView/GetView?id=${encodeURIComponent(viewId)}`,
            )) as Record<string, unknown> | null;
            name = str(one?.name) || str(one?.viewName) || '';
            code = str(one?.code) || '';
          } catch {
            // 拿不到名字不影响跳转，副标题退化成「该菜单的视图」
          }
        }
        view = {
          id: viewId,
          name: name || undefined,
          code: code || undefined,
          bound: true,
          source,
        };
      }
    } catch {
      view = null;
    }

    // 当前菜单（「菜单设置」定位用）。
    // ★ 树里只显示名称、名称会重复，唯一的是 code ⇒ 定位必须带「从根到叶的名称路径」，
    //   所以这里按 mid 在 **全量菜单表** 里回溯 parentMenuId 链。
    // ★★ 不能拿 GetUserMenuPermission 顶替：它受权限过滤（看不到别人建的菜单），
    //   而且没有 parentMenuId；`Menu/GetMenuList?menuType=1` 才有 code + parentMenuId。
    let menu: DebugMenuRef | null = null;
    if (menuId) {
      try {
        const rawList = await call('/api/platform/Menu/GetMenuList?menuType=1');
        const list = rowsOf(rawList);
        const byId = new Map<string, Record<string, unknown>>();
        for (const row of list) {
          const rid = str(row.id);
          if (rid) byId.set(rid, row);
        }
        let cur = byId.get(menuId) ?? null;
        // 退路：全量表里没有（接口不可用/被裁）就用已经拿到的权限表那一条，路径退化成单节点
        if (!cur) {
          const hit = allMenus.find((m) => str(m.id) === menuId || str(m.menuId) === menuId);
          if (hit) cur = { ...hit, id: menuId };
        }
        if (cur) {
          const names: string[] = [];
          const guard = new Set<string>();
          let node: Record<string, unknown> | null = cur;
          while (node && names.length < 12) {
            const nid = str(node.id);
            if (!nid || guard.has(nid)) break;
            guard.add(nid);
            names.unshift(str(node.name));
            const pid = str(node.parentMenuId);
            node = pid && byId.has(pid) ? (byId.get(pid) as Record<string, unknown>) : null;
          }
          menu = {
            id: menuId,
            name: str(cur.name) || names[names.length - 1] || '',
            code: str(cur.code) || undefined,
            path: '',
            parentNames: names.filter((n) => n.length > 0),
          };
        }
      } catch {
        menu = null;
      }
    }

    return {
      object: {
        id,
        code: str(basic.code) || undefined,
        name: str(basic.name) || undefined,
      },
      lifecycle: enabled && lifeId
        ? { id: lifeId, name: str(lifeRaw?.name) || undefined }
        : null,
      menus,
      view,
      menu,
    };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

// 页面主世界：列启用的工作流
async function pageLoadObjectWorkflows(objectId: string): Promise<{ workflows?: DebugWorkflowRef[]; error?: string }> {
  const readToken = (): string => {
    const raw = window.sessionStorage.getItem('__auth_token__') ?? window.localStorage.getItem('__auth_token__');
    if (!raw) return '';
    return raw.replace(/^"|"$/g, '');
  };
  const token = readToken();
  if (!token) return { error: '未登录：当前页没有平台令牌' };

  try {
    const r = await fetch('/api/platform/Workflow/GetObjectWorkflowList', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ id: objectId }),
    });
    if (r.status === 401 || r.status === 403) return { error: '登录已失效，请在平台重新登录' };
    const body = (await r.json()) as { code?: number; message?: string; data?: unknown };
    if (body.code !== 0) return { error: body.message || `接口返回 code=${String(body.code)}` };
    const rows = Array.isArray(body.data) ? (body.data as Array<Record<string, unknown>>) : [];
    const workflows: DebugWorkflowRef[] = [];
    for (const row of rows) {
      if (Number(row.status) !== 20) continue;
      const id = typeof row.id === 'string' ? row.id : '';
      const name = typeof row.name === 'string' ? row.name : '';
      if (!id || !name) continue;
      workflows.push({
        id,
        name,
        code: typeof row.code === 'string' ? row.code : undefined,
        configId: typeof row.newVersionWorkflowConfigId === 'string' ? row.newVersionWorkflowConfigId : undefined,
      });
    }
    return { workflows };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

// 列页签当前对象的启用工作流
export async function loadObjectWorkflows(
  tabId: number,
  objectId: string,
): Promise<{ ok: true; data: { workflows: DebugWorkflowRef[] } } | { ok: false; error: string }> {
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(objectId)) {
    return { ok: false, error: '对象 id 形状不合法' };
  }
  try {
    const [res] = await chrome.scripting.executeScript({
      target: { tabId, frameIds: [0] },
      world: 'MAIN',
      func: pageLoadObjectWorkflows,
      args: [objectId],
    });
    const out = res?.result as { workflows?: DebugWorkflowRef[]; error?: string } | undefined;
    if (!out) return { ok: false, error: '页面没有返回工作流' };
    if (out.error) return { ok: false, error: out.error };
    return { ok: true, data: { workflows: out.workflows ?? [] } };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    log.warn('debug.workflows 注入失败：%s', msg);
    return { ok: false, error: `无法访问页面：${msg}` };
  }
}

// 解析页签的调试跳转目标
export async function resolveDebugLinks(
  tabId: number,
): Promise<{ ok: true; data: DebugLinks } | { ok: false; error: string }> {
  let tab: chrome.tabs.Tab;
  try {
    tab = await chrome.tabs.get(tabId);
  } catch {
    return { ok: false, error: '页签已关闭' };
  }
  if (!tab.url || !/^https?:/i.test(tab.url)) {
    return { ok: false, error: '当前页不是平台页面' };
  }
  let origin: string;
  try {
    origin = new URL(tab.url).origin;
  } catch {
    return { ok: false, error: '当前页地址无法解析' };
  }

  try {
    const [res] = await chrome.scripting.executeScript({
      target: { tabId, frameIds: [0] },
      world: 'MAIN',
      func: pageResolveDebugContext,
    });
    const ctx = res?.result as PageDebugContext | undefined;
    if (!ctx) {
      return { ok: false, error: '页面没有返回调试信息' };
    }
    if (ctx.error) {
      return { ok: false, error: ctx.error };
    }
    if (!ctx.object?.id) {
      return { ok: false, error: '当前页没有对象上下文' };
    }
    const lifecycle = ctx.lifecycle ?? null;
    const menus = ctx.menus ?? [];
    const view = ctx.view ?? null;
    const menu = ctx.menu ?? null;
    return {
      ok: true,
      data: {
        object: ctx.object,
        lifecycle,
        targets: buildDebugTargets(origin, ctx.object, lifecycle, [], menus, view, menu),
        menus,
        view,
        menu,
      },
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    log.warn('debug.resolve 注入失败：%s', msg);
    return { ok: false, error: `无法访问页面：${msg}` };
  }
}
