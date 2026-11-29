// 页面侧存储隔离补丁

import { browserTag } from '../shared/browser-env';

(() => {
  const win = window as typeof window & { __QL_SHIELD_INSTALLED__?: boolean };
  if (win.__QL_SHIELD_INSTALLED__) {
    return;
  }
  win.__QL_SHIELD_INSTALLED__ = true;

  const WATCH_KEYS = ['__auth_token__', '__auth_user__', '__device_fp__'];
  const TOKEN_KEY = '__auth_token__';
  const NS_TAG = '__ql_ns_';
  const COOKIE_BAG_KEY = '__ql_cookies__';
  const BOOT_GUARD_KEY = '__ql_boot_guard';
  const SRC_PAGE_TO_BRIDGE = 'QL_PAGE_TO_BRIDGE';
  const SRC_BRIDGE_TO_PAGE = 'QL_BRIDGE_TO_PAGE';

  type Mode = 'passthrough' | 'active';
  let mode: Mode = 'passthrough';
  let ns = '';
  let settled = false;
  // 平面补丁安装结果账本
  const patchLedger: string[] = [];

  // 缓存分区平面开关
  const CACHE_PARTITION_ENABLED = true;
  // 当前页签 id（缓存分区键）
  let tabIdForCache: number | null = null;

  /* ---- 原生方法引用（必须在任何补丁之前捕获） ---- */
  const proto = Storage.prototype;
  const origGetItem = proto.getItem;
  const origSetItem = proto.setItem;
  const origRemoveItem = proto.removeItem;
  const origKey = proto.key;
  const origLengthDesc = Object.getOwnPropertyDescriptor(proto, 'length');
  const cookieDesc = Object.getOwnPropertyDescriptor(Document.prototype, 'cookie')
    ?? Object.getOwnPropertyDescriptor(document, 'cookie');

  // 补丁前捕获的原生 IDB 方法
  const rawIdbFactory = (typeof IDBFactory !== 'undefined'
    ? IDBFactory.prototype
    : undefined) as unknown as {
    databases?: () => Promise<IDBDatabaseInfo[]>;
    deleteDatabase?: (name: string) => IDBOpenDBRequest;
  } | undefined;
  const rawIdbDatabases = typeof rawIdbFactory?.databases === 'function'
    ? rawIdbFactory.databases
    : undefined;
  // 补丁前捕获的原生 deleteDatabase
  const rawIdbDelete = (typeof rawIdbFactory?.deleteDatabase === 'function'
    ? rawIdbFactory.deleteDatabase
    : undefined) as ((name: string) => IDBOpenDBRequest) | undefined;
  const rawCaches = (typeof caches !== 'undefined' ? caches : undefined) as
    | { keys?: () => Promise<string[]>; delete?: (name: string) => Promise<boolean> }
    | undefined;
  const rawCachesKeys = typeof rawCaches?.keys === 'function' ? rawCaches.keys : undefined;
  const rawCachesDelete = typeof rawCaches?.delete === 'function' ? rawCaches.delete : undefined;

  let bag: Record<string, string> | null = null;

  function loadBag(): Record<string, string> {
    if (bag) {
      return bag;
    }
    try {
      bag = JSON.parse(origGetItem.call(window.localStorage, ns + COOKIE_BAG_KEY) ?? '{}') as Record<string, string>;
    } catch {
      bag = {};
    }
    if (typeof bag !== 'object' || bag === null) {
      bag = {};
    }
    return bag!;
  }

  function saveBag(): void {
    try {
      journalWrite(window.localStorage, ns + COOKIE_BAG_KEY);
      origSetItem.call(window.localStorage, ns + COOKIE_BAG_KEY, JSON.stringify(loadBag()));
    } catch {
      // 存储满等极端场景忽略；袋与 LS 短暂不一致优于崩溃
    }
    scheduleBagReport();
  }

  // Cookie 袋回流节拍计时器
  let bagReportTimer = 0;
  function scheduleBagReport(): void {
    if (journalFrozen || bagReportTimer) {
      return;
    }
    bagReportTimer = window.setTimeout(() => {
      bagReportTimer = 0;
      if (journalFrozen) {
        return;
      }
      window.postMessage(
        { src: SRC_PAGE_TO_BRIDGE, payload: { op: 'bagChanged', bag: { ...loadBag() } } },
        '*',
      );
    }, 120);
  }

  function bagSet(key: string, value: string): void {
    loadBag();
    if (value === '') {
      delete bag![key];
    } else {
      bag![key] = value;
    }
    saveBag();
  }

  function installCookieVirtualization(): void {
    if (!cookieDesc?.configurable) {
      return;
    }
    Object.defineProperty(document, 'cookie', {
      configurable: true,
      get(this: Document): string {
        const b = loadBag();
        return Object.entries(b)
          .map(([k, v]) => `${k}=${v}`)
          .join('; ');
      },
      set(this: Document, text: string): void {
        // 取 Cookie 串首个 k=v 对
        const firstChunk = String(text).split(';')[0] ?? '';
        const eq = firstChunk.indexOf('=');
        if (eq <= 0) {
          return;
        }
        const key = firstChunk.slice(0, eq).trim();
        const value = firstChunk.slice(eq + 1).trim();
        if (!key) {
          return;
        }
        bagSet(key, decodeURIComponentSafe(value));
      },
    });
  }

  function decodeURIComponentSafe(v: string): string {
    try {
      return decodeURIComponent(v);
    } catch {
      return v;
    }
  }

  function reportStorageWrite(key: string, value: string | null): void {
    if (!WATCH_KEYS.includes(key)) {
      return;
    }
    window.postMessage(
      { src: SRC_PAGE_TO_BRIDGE, payload: { op: 'storageWrite', key, value } },
      '*',
    );
  }

  const journal = new Map<string, string | null>(); // rawKey → 写入前的原始值（null = 原不存在）
  let journalFrozen = false; // 回滚后冻结（页签即将重载）

  function journalWrite(storage: Storage, rawKey: string): void {
    if (journalFrozen || journal.has(rawKey)) {
      return; // 只记首次：保留「页签打开前」的原始状态
    }
    try {
      journal.set(rawKey, origGetItem.call(storage, rawKey));
    } catch {
      // 读失败不阻断写入
    }
  }

  function journalRollback(): void {
    if (journalFrozen) {
      return;
    }
    journalFrozen = true;
    try {
      for (const [rawKey, prev] of journal) {
        try {
          if (prev === null) {
            origRemoveItem.call(window.localStorage, rawKey);
          } else {
            origSetItem.call(window.localStorage, rawKey, prev);
          }
        } catch {
          // 单键失败不阻断其余回滚
        }
      }
    } finally {
      journal.clear();
      bag = null; // 袋内存缓存作废，下次读取从已恢复的存储重载
      window.postMessage(
        { src: SRC_PAGE_TO_BRIDGE, payload: { op: 'journalRollbackDone' } },
        '*',
      );
    }
  }

  // 清扫本账号命名空间的 IDB/缓存
  async function nsWipeShared(): Promise<void> {
    let dbsDropped = 0;
    let cachesDropped = 0;
    try {
      if (rawIdbDatabases && rawIdbDelete) {
        const dbs = (await rawIdbDatabases.call(rawIdbFactory)) ?? [];
        for (const info of dbs) {
          if (typeof info.name === 'string' && info.name.startsWith(ns)) {
            try {
              await new Promise<void>((resolve) => {
                const req = rawIdbDelete(info.name!);
                req.onsuccess = () => resolve();
                req.onerror = () => resolve();
                req.onblocked = () => resolve();
              });
              dbsDropped++;
            } catch {
              // 单库失败不阻断
            }
          }
        }
      }
      if (rawCachesKeys && rawCachesDelete) {
        const names = (await rawCachesKeys.call(rawCaches)) ?? [];
        for (const name of names) {
          if (typeof name === 'string' && name.startsWith(ns)) {
            try {
              await rawCachesDelete.call(rawCaches, name);
              cachesDropped++;
            } catch {
              // 单缓存失败不阻断
            }
          }
        }
      }
    } catch (e) {
      //   在用户与取证里长得一模一样（规则 29）。
      reportNsWipe({ dbsDropped, cachesDropped, error: e instanceof Error ? e.message : String(e) });
      return;
    }
    reportNsWipe({ dbsDropped, cachesDropped });
  }

  // 上报清扫结果到取证环
  function reportNsWipe(detail: { dbsDropped: number; cachesDropped: number; error?: string }): void {
    try {
      window.postMessage({ src: SRC_PAGE_TO_BRIDGE, payload: { op: 'nsWipeSharedDone', ...detail } }, '*');
    } catch {
      // 上报失败不影响业务
    }
  }

  function reportAuthHeader(value: string): void {
    window.postMessage(
      { src: SRC_PAGE_TO_BRIDGE, payload: { op: 'authHeader', value } },
      '*',
    );
  }

  // 二级后缀集合（缓存分区用）
  const PUBLIC_SUFFIX_2 = new Set([
    'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'com.cn', 'net.cn', 'org.cn', 'gov.cn', 'edu.cn',
    'com.au', 'net.au', 'org.au', 'com.br', 'com.kr', 'co.kr', 'com.tw', 'com.hk', 'com.sg',
    'com.my', 'co.in', 'com.mx', 'com.tr', 'com.vn', 'co.id', 'com.ar', 'com.co', 'com.pe',
    'com.sa', 'com.eg', 'co.il', 'com.ua', 'com.pl', 'com.ru', 'co.jp', 'ne.jp', 'or.jp',
  ]);

  // 取页面 host 的注册域
  function siteFamilyOf(hostname: string): string {
    const parts = hostname.split('.');
    if (parts.length < 3) {
      return hostname;
    }
    const last2 = parts.slice(-2).join('.').toLowerCase();
    if (PUBLIC_SUFFIX_2.has(last2)) {
      return parts.slice(-3).join('.');
    }
    return last2;
  }

  function isSiteFamily(hostname: string): boolean {
    const h = hostname.toLowerCase();
    const family = siteFamilyOf(location.hostname.toLowerCase());
    return h === family || h.endsWith(`.${family}`);
  }

  function cachePartitionUrl(rawUrl: string): string {
    if (!CACHE_PARTITION_ENABLED || tabIdForCache === null) {
      return rawUrl;
    }
    try {
      const u = new URL(rawUrl, location.href);
      if (!isSiteFamily(u.hostname)) {
        return rawUrl; // 第三方/静态 CDN 不动
      }
      if (u.searchParams.has('_qlck')) {
        return rawUrl;
      }
      u.searchParams.set('_qlck', `t${tabIdForCache}`);
      return u.href;
    } catch {
      return rawUrl;
    }
  }

  function patchNetworkSniffers(): void {
    const nativeFetch = win.fetch;
    const sniffFetch = function (
      this: unknown,
      input: RequestInfo | URL,
      init?: RequestInit,
    ): Promise<Response> {
      try {
        let method = 'GET';
        let urlStr: string;
        if (input instanceof Request) {
          method = input.method;
          urlStr = input.url;
        } else if (typeof input === 'string') {
          urlStr = input;
        } else if (input instanceof URL) {
          urlStr = input.href;
        } else {
          urlStr = String(input);
        }
        if (typeof init?.method === 'string') {
          method = init.method;
        }
        if (method.toUpperCase() === 'GET') {
          const partitioned = cachePartitionUrl(urlStr);
          if (partitioned !== urlStr) {
            if (input instanceof Request) {
              input = new Request(partitioned, input);
            } else {
              input = partitioned;
            }
          }
        }
        // 嗅探（只观察不修改）
        let headers: Headers | undefined;
        if (init && init.headers) {
          headers = new Headers(init.headers as HeadersInit);
        } else if (input instanceof Request) {
          headers = input.headers;
        }
        const auth = headers?.get('authorization');
        if (auth) {
          reportAuthHeader(auth);
        }
      } catch {
        // 探测失败不影响请求本身
      }
      return nativeFetch.call(this, input, init);
    };
    win.fetch = sniffFetch as typeof win.fetch;

    const xhrProto = XMLHttpRequest.prototype as unknown as Record<string, unknown>;
    const nativeOpen = xhrProto.open as (m: string, u: string | URL, ...rest: unknown[]) => void;
    const nativeSetHeader = xhrProto.setRequestHeader as (n: string, v: string) => void;
    const nativeSend = xhrProto.send as (...args: unknown[]) => void;
    const AUTH_SLOT = Symbol('__ql_auth__');
    xhrProto.open = function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]): void {
      let u = String(url);
      if (String(method).toUpperCase() === 'GET') {
        const partitioned = cachePartitionUrl(u);
        if (partitioned !== u) {
          u = partitioned;
        }
      }
      nativeOpen.call(this, method, u, ...rest);
    } as typeof XMLHttpRequest.prototype.open;
    xhrProto.setRequestHeader = function (this: XMLHttpRequest, name: string, value: string): void {
      if (name.toLowerCase() === 'authorization') {
        (this as unknown as Record<symbol, string>)[AUTH_SLOT] = value;
      }
      nativeSetHeader.call(this, name, value);
    } as typeof XMLHttpRequest.prototype.setRequestHeader;
    xhrProto.send = function (this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null): void {
      const auth = (this as unknown as Record<symbol, string | undefined>)[AUTH_SLOT];
      if (auth) {
        reportAuthHeader(auth);
      }
      return nativeSend.apply(this, [body] as unknown[]);
    } as typeof XMLHttpRequest.prototype.send;
  }

  function realLength(storage: Storage): number {
    if (origLengthDesc && origLengthDesc.get) {
      return origLengthDesc.get.call(storage);
    }
    return 0;
  }

  function namespaceKeys(storage: Storage): string[] {
    const out: string[] = [];
    const len = realLength(storage);
    for (let i = 0; i < len; i++) {
      const k = origKey.call(storage, i);
      if (k !== null && k.startsWith(ns)) {
        out.push(k);
      }
    }
    return out;
  }

  /** 命名空间内的写入：保持 Cookie 袋同步（单一事实源） */
  function onNamespaceWrite(storage: Storage, bareKey: string, rawKey: string, value: string | null): void {
    if (bareKey === TOKEN_KEY) {
      if (value === null) {
        bagSet(TOKEN_KEY, '');
        origRemoveItem.call(storage, rawKey);
      } else {
        bagSet(TOKEN_KEY, value);
      }
    }
    reportStorageWrite(bareKey, value);
  }

  function installStoragePatch(): void {
    Object.defineProperty(proto, 'getItem', {
      configurable: true,
      writable: true,
      value: function (this: Storage, key: string): string | null {
        return origGetItem.call(this, ns + String(key));
      },
    });
    Object.defineProperty(proto, 'setItem', {
      configurable: true,
      writable: true,
      value: function (this: Storage, key: string, value: string): void {
        const bare = String(key);
        const raw = ns + bare;
        const val = String(value);
        journalWrite(this, raw);
        origSetItem.call(this, raw, val);
        onNamespaceWrite(this, bare, raw, val);
      },
    });
    Object.defineProperty(proto, 'removeItem', {
      configurable: true,
      writable: true,
      value: function (this: Storage, key: string): void {
        const bare = String(key);
        const raw = ns + bare;
        journalWrite(this, raw);
        origRemoveItem.call(this, raw);
        onNamespaceWrite(this, bare, raw, null);
      },
    });
    Object.defineProperty(proto, 'clear', {
      configurable: true,
      writable: true,
      value: function (this: Storage): void {
        for (const raw of namespaceKeys(this)) {
          origRemoveItem.call(this, raw);
        }
        bag = {};
        saveBag();
      },
    });
    Object.defineProperty(proto, 'key', {
      configurable: true,
      writable: true,
      value: function (this: Storage, index: number): string | null {
        const keys = namespaceKeys(this).filter((k) => k !== ns + COOKIE_BAG_KEY);
        if (!Number.isInteger(index) || index < 0 || index >= keys.length) {
          return null;
        }
        return keys[index].slice(ns.length);
      },
    });
    Object.defineProperty(proto, 'length', {
      configurable: true,
      get: function (this: Storage): number {
        return namespaceKeys(this).filter((k) => k !== ns + COOKIE_BAG_KEY).length;
      },
    });

    installCookieVirtualization();
    patchNetworkSniffers();
  }

  // SW/缓存封控开关
  const SW_SHIELD_ENABLED = true;

  // 封控站点自有 SW 与 Cache
  function installSwAndCacheShield(): void {
    try {
      const swProto = window.ServiceWorkerContainer?.prototype as
        | (ServiceWorkerContainer & { register?: unknown })
        | undefined;
      const swCtl = navigator.serviceWorker;
      if (SW_SHIELD_ENABLED && swProto && swCtl && typeof swProto.register === 'function') {
        const desc = Object.getOwnPropertyDescriptor(swProto, 'register');
        if (!desc || desc.configurable) {
          Object.defineProperty(swProto, 'register', {
            configurable: true,
            writable: true,
            // 阻断注册：站点回调 .catch 分支即可，不中断业务代码
            value: () => Promise.reject(new Error('Akso Pass: site Service Worker disabled for bound tab')),
          });
        }
        if (typeof swCtl.getRegistrations === 'function') {
          void Promise.resolve(swCtl.getRegistrations())
            .then((regs) => {
              for (const r of regs ?? []) {
                try {
                  void r.unregister();
                } catch {
                  // 单个注销失败不影响其余
                }
              }
            })
            .catch(() => undefined);
        }
      }

      const CacheStorageProto = window.CacheStorage?.prototype as
        | (CacheStorage & { open?: unknown })
        | undefined;
      if (SW_SHIELD_ENABLED && CacheStorageProto && typeof CacheStorageProto.open === 'function') {
        const oOpen = CacheStorageProto.open as typeof CacheStorageProto.open;
        const oKeys = CacheStorageProto.keys as typeof CacheStorageProto.keys;
        const oHas = CacheStorageProto.has as typeof CacheStorageProto.has;
        const oDelete = CacheStorageProto.delete as typeof CacheStorageProto.delete;
        const patch = (
          proto: object,
          key: string,
          value: (...args: any[]) => any,
        ): void => {
          const d = Object.getOwnPropertyDescriptor(proto, key);
          if (!d || d.configurable) {
            Object.defineProperty(proto, key, { configurable: true, writable: true, value });
            patchLedger.push(`+cs.${key}`);       // ★ 记账（见 patchLedger 的说明）
          } else {
            patchLedger.push(`-cs.${key}`);       // ★ 跳过也要留痕，否则失败是静的
          }
        };
        patch(CacheStorageProto, 'open', function (this: CacheStorage, name: string) {
          return oOpen.call(this, ns + String(name));
        });
        patch(CacheStorageProto, 'keys', function (this: CacheStorage) {
          return Promise.resolve(oKeys.call(this)).then((arr) =>
            (arr as string[]).filter((k) => k.startsWith(ns)).map((k) => k.slice(ns.length)),
          );
        });
        patch(CacheStorageProto, 'has', function (this: CacheStorage, name: string) {
          return oHas.call(this, ns + String(name));
        });
        patch(CacheStorageProto, 'delete', function (this: CacheStorage, name: string) {
          return oDelete.call(this, ns + String(name));
        });
        patch(CacheStorageProto, 'match', function () {
          return Promise.resolve(undefined);
        });
      }
    } catch {
      // 封控失败不阻断其余隔离平面
    }
  }

  // 广播平面：命名空间隔离
  function installBroadcastShield(): void {
    try {
      const BCtor = window.BroadcastChannel as unknown as
        | (new (name: string) => BroadcastChannel)
        | undefined;
      if (!BCtor) {
        return;
      }
      class NSBroadcastChannel extends BCtor {
        constructor(name: string) {
          super(ns + String(name));
        }
      }
      Object.defineProperty(window, 'BroadcastChannel', {
        configurable: true,
        writable: true,
        value: NSBroadcastChannel,
      });
    } catch {
      // 封控失败不阻断其余隔离平面
    }
  }

  // IDB 隔离平面开关
  const IDB_SHIELD_ENABLED = true;

  function installIdbShield(): void {
    try {
      if (!IDB_SHIELD_ENABLED || typeof IDBFactory === 'undefined') {
        return;
      }
      const idbProto = IDBFactory.prototype as unknown as Record<string, unknown>;
      const oOpen = idbProto.open as (name: string, version?: number) => IDBOpenDBRequest;
      const oDelete = idbProto.deleteDatabase as (name: string) => IDBOpenDBRequest;
      const oDatabases = idbProto.databases as () => Promise<IDBDatabaseInfo[]>;
      const patch = (proto: object, key: string, value: (...args: any[]) => any): void => {
        const d = Object.getOwnPropertyDescriptor(proto, key);
        if (!d || d.configurable) {
          Object.defineProperty(proto, key, { configurable: true, writable: true, value });
          patchLedger.push(`+idb.${key}`);
        } else {
          // ★★ 不可配置 ⇒ **什么都做不了**，而且失败是静的。
          //
          //   日志里什么都没有 ⇒ 表现是"大多数时候正常、偶尔串号"。
          //
          patchLedger.push(`-idb.${key}`);
        }
      };
      patch(idbProto, 'open', function (this: IDBFactory, name: string, version?: number) {
        return version === undefined
          ? oOpen.call(this, ns + String(name))
          : oOpen.call(this, ns + String(name), version);
      });
      patch(idbProto, 'deleteDatabase', function (this: IDBFactory, name: string) {
        return oDelete.call(this, ns + String(name));
      });
      if (typeof oDatabases === 'function') {
        patch(idbProto, 'databases', function (this: IDBFactory) {
          return Promise.resolve(oDatabases.call(this)).then((infos) =>
            (infos ?? [])
              .filter((i) => typeof i.name === 'string' && i.name.startsWith(ns))
              .map((i) => ({ ...i, name: i.name!.slice(ns.length) })),
          );
        });
      }
      // 隔离后旧库已成孤儿（补丁页一律读写带前缀库），保留无害。
    } catch {
      // 第六平面失败不阻断其余隔离平面
    }
  }

  // 把 Cookie 袋重置为账号快照
  function resetBagTo(view: Record<string, string>): void {
    const token = loadBag()[TOKEN_KEY] ?? null;
    bag = { ...view };
    if (token) {
      bag[TOKEN_KEY] = token;
    }
    saveBag();
  }

  function activate(accountId: string, seed?: Record<string, string>, bagView?: Record<string, string>): void {
    if (mode === 'active') {
      return;
    }
    mode = 'active';
    ns = `${NS_TAG}${accountId}__`;
    installStoragePatch();
    installSwAndCacheShield();
    installBroadcastShield();
    installIdbShield();
    if (bagView) {
      resetBagTo(bagView);
    }
    applySeed(seed);
    reportPatchLedger();
  }

  // 上报补丁账本到后台
  function reportPatchLedger(): void {
    try {
      const failed = patchLedger.filter((x) => x.startsWith('-'));
      window.postMessage(
        {
          src: SRC_PAGE_TO_BRIDGE,
          payload: {
            op: 'patchReport',
            // 全量账本（含成功项）+ 单独给出失败项，便于一眼扫
            all: patchLedger.join(' '),
            failed: failed.join(' ') || '(none)',
            failedCount: failed.length,
            ua: navigator.userAgent,
            browser: browserTag(),
          },
        },
        '*',
      );
    } catch {
      /* 上报失败不影响隔离 */
    }
  }

  // 把刷新交给后台处置
  function requestReload(reason: string): void {
    try {
      window.postMessage(
        { src: SRC_PAGE_TO_BRIDGE, payload: { op: 'needsReload', reason } },
        '*',
      );
    } catch {
      // 桥都发不出去（极端情况）：退回自己刷新，总比一直停在直通态好
      window.location.reload();
    }
  }

  // 种子直灌命名空间与 Cookie 袋
  function applySeed(seed?: Record<string, string>): void {
    if (!seed) {
      return;
    }
    for (const [key, value] of Object.entries(seed)) {
      if (typeof value !== 'string') {
        continue;
      }
      try {
        if (value === '') {
          journalWrite(window.localStorage, ns + key);
          origRemoveItem.call(window.localStorage, ns + key);
          if (key === TOKEN_KEY) {
            bagSet(TOKEN_KEY, '');
          }
          continue;
        }
        if (!value) {
          continue;
        }
        journalWrite(window.localStorage, ns + key);
        origSetItem.call(window.localStorage, ns + key, value);
        if (key === TOKEN_KEY) {
          bagSet(TOKEN_KEY, value);
        }
      } catch {
        // 单键失败不阻断其余种子
      }
    }
  }

  /** 归属判定的裸主机名（去端口、去 IPv6 方括号、小写）。 */
  function bareHostOf(host: string): string {
    const h = host.trim().toLowerCase();
    if (h.startsWith('[')) {
      const end = h.indexOf(']');
      return end >= 0 ? h.slice(1, end) : h;
    }
    const idx = h.indexOf(':');
    return idx >= 0 ? h.slice(0, idx) : h;
  }

  /** host 的显式端口；无端口返回 null。 */
  function portOfHost(host: string): string | null {
    const idx = host.lastIndexOf(':');
    if (idx < 0) {
      return null;
    }
    const tail = host.slice(idx + 1);
    return /^\d+$/.test(tail) ? tail : null;
  }

  // 当前 frame 是否绑定站点
  function locationMatchesHost(host: string): boolean {
    if (!host || bareHostOf(location.hostname) !== bareHostOf(host)) {
      return false;
    }
    const wantPort = portOfHost(host);
    if (wantPort === null) {
      return true;
    }
    const actual = location.port || (location.protocol === 'https:' ? '443' : '80');
    return actual === wantPort;
  }

  function handleBind(
    accountId: string,
    seed?: Record<string, string>,
    tabId?: number,
    bagView?: Record<string, string>,
    siteHost?: string,
  ): void {
    // ★★ v4.2.32：帧内再校验一次归属（纵深防御）。
    if (!locationMatchesHost(siteHost ?? '')) {
      return;
    }
    if (typeof tabId === 'number') {
      tabIdForCache = tabId;
    }
    if (settled) {
      if (mode === 'active') {
        // 已激活：幂等重灌种子（覆盖命名空间键，防御性）+ 袋权威同步
        applySeed(seed);
        if (bagView) {
          resetBagTo(bagView);
        }
        return;
      }
      //
      //   认定这个页签归某个账号，丢掉它没有任何好处。
      if (window.sessionStorage.getItem(BOOT_GUARD_KEY) === '1') {
        window.sessionStorage.removeItem(BOOT_GUARD_KEY);
        // 不会再落到本分支（否则每条 bind 都会再刷新一次）。
        activate(accountId, seed, bagView);
        return;
      }
      window.sessionStorage.setItem(BOOT_GUARD_KEY, '1');
      requestReload('late-bind-settled');
      return;
    }
    settled = true;

    if (document.readyState === 'loading') {
      activate(accountId, seed, bagView);
      return;
    }

    if (window.sessionStorage.getItem(BOOT_GUARD_KEY) === '1') {
      window.sessionStorage.removeItem(BOOT_GUARD_KEY);
      activate(accountId, seed, bagView);
      return;
    }
    window.sessionStorage.setItem(BOOT_GUARD_KEY, '1');
    requestReload('late-bind-unsettled');
  }

  /* ---- 下行监听 + 握手重试 ---- */
  window.addEventListener('message', (event: MessageEvent) => {
    if (event.source !== window) {
      return;
    }
    const data = event.data as {
      src?: string;
      payload?: { op?: string; accountId?: string; tabId?: number; host?: string; seed?: Record<string, string>; bag?: Record<string, string> };
    } | null;
    if (!data || data.src !== SRC_BRIDGE_TO_PAGE) {
      return;
    }
    const payload = data.payload;
    if (payload && payload.op === 'bind' && typeof payload.accountId === 'string') {
      handleBind(
        payload.accountId,
        payload.seed,
        typeof payload.tabId === 'number' ? payload.tabId : undefined,
        payload.bag,
        payload.host,
      );
    } else if (payload && payload.op === 'unbound') {
      settled = true; // 显式未绑定：保持直通，不再等待
    } else if (payload && payload.op === 'journalRollback') {
      journalRollback(); // 身份叛逃处置：恢复命名空间到页签打开前
    } else if (payload && payload.op === 'nsWipeShared') {
      void nsWipeShared();
    }
  });

  function hello(attempt: number): void {
    if (attempt <= 0) {
      return;
    }
    window.setTimeout(() => {
      if (!settled) {
        window.postMessage(
          { src: SRC_PAGE_TO_BRIDGE, payload: { op: 'hello', url: location.href } },
          '*',
        );
        hello(attempt - 1);
      }
    }, 120);
  }

  window.postMessage({ src: SRC_PAGE_TO_BRIDGE, payload: { op: 'hello', url: location.href } }, '*');
  hello(6);
})();
