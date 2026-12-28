// 扩展入口与消息分流

import type { RuntimeRequest, RuntimeResponse, Result, StatusContext, StatusList } from '../shared/messages';
import type { BridgeUpPayload, ShotEventPayload } from '../shared/types';
import { CONTENT_MESSAGE, DEBUG_HOTKEY_MESSAGE, EXT_VERSION, LOCAL_KEYS, SHOT_MESSAGE, TRANSLATE_COMMAND, TRANSLATE_MESSAGE } from '../shared/constants';
import { drain, getLogLevel, getLogger, peek, restoreToRing, setSink } from '../shared/log';
import { hostPermissionPattern } from '../shared/site-origin';
import { stampLocal } from '../shared/time';
import type { LogRecord } from '../shared/log';
import { browserFamily, browserLabel, browserTag, browserVersion } from '../shared/browser-env';

// 本模块 logger
const log = getLogger('sw');

// 落盘日志条数上限
const LOG_PERSIST_MAX = 120;
let logQueue: LogRecord[] = [];
let logFlushTimer: ReturnType<typeof setTimeout> | null = null;
let logFlushing = false;
let logFlushAgain = false;

async function flushLogPersist(): Promise<void> {
  if (!logQueue.length) return;
  if (logFlushing) {
    logFlushAgain = true;
    return;
  }
  logFlushing = true;
  const batch = logQueue;
  logQueue = [];
  try {
    const stored = await chrome.storage.local.get(LOCAL_KEYS.logPersist);
    const prev = stored[LOCAL_KEYS.logPersist];
    const all = (Array.isArray(prev) ? (prev as LogRecord[]) : []).concat(batch);
    await chrome.storage.local.set({
      [LOCAL_KEYS.logPersist]: all.slice(-LOG_PERSIST_MAX),
    });
  } catch {
    /* 落盘失败不能影响业务；内存环仍然有这份日志 */
  } finally {
    logFlushing = false;
    if (logFlushAgain) {
      logFlushAgain = false;
      if (logQueue.length) void flushLogPersist().catch(() => undefined);
    }
  }
}

// SW 自己的日志经 sink 进入这里；前端转发来的 ql.log 也走同一个落盘队列。
// 但不走 sink（restoreToRing 已经把记录放进内存环），避免回灌/转发形成回路。
function enqueueLogPersist(records: readonly LogRecord[]): void {
  for (const r of records) {
    if (!r || typeof r.t !== 'number' || typeof r.msg !== 'string') continue;
    const level: LogRecord['level'] =
      r.level === 'debug' || r.level === 'info' || r.level === 'warn' || r.level === 'error'
        ? r.level
        : 'info';
    logQueue.push({ t: r.t, level, ns: typeof r.ns === 'string' && r.ns ? r.ns : 'ql', msg: r.msg });
  }
  if (logQueue.length >= 10) {
    if (logFlushTimer) clearTimeout(logFlushTimer);
    logFlushTimer = null;
    void flushLogPersist().catch(() => undefined);
    return;
  }
  if (!logFlushTimer) {
    logFlushTimer = setTimeout(() => {
      logFlushTimer = null;
      void flushLogPersist().catch(() => undefined);
    }, 800);
  }
}

function installLogPersist(): void {
  setSink((r) => {
    enqueueLogPersist([r]);
  });
}

// 把落盘记录回灌内存环
async function replayLogPersist(): Promise<void> {
  try {
    const stored = await chrome.storage.local.get(LOCAL_KEYS.logPersist);
    const prev = stored[LOCAL_KEYS.logPersist];
    if (!Array.isArray(prev) || !prev.length) return;
    // 回灌行本身不再进环：否则每次 SW 唤醒都复制一行，几十次之后真实现场证据全被挤掉
    const n = restoreToRing((prev as LogRecord[]).filter((r) => !r.msg.startsWith('日志落盘回灌')));
    if (n > 0) {
      log.debug('日志落盘回灌：上一个 SW 生命周期的 %d 条已并入内存环（诊断包可见）', n);
    }
  } catch {
    /* 读不到就当没有历史 */
  }
}

//    （实测踩过：把这两行注释掉，判据仍然全绿）。
installLogPersist();
void replayLogPersist();

import { getPendingAutoLogin } from './core/auto-login-cache';
import { isOfflineError } from './core/offline';
import { siteAuth, probeScheme } from './core/site-auth';
import { translate } from '../shared/engines';
import { loadTranslationSettings } from '../shared/translate-settings';
import { loadLlmSettings } from '../shared/llm-settings';
import { translateWithDeepSeek } from '../shared/deepseek';
import { recordUsageQueued } from '../shared/usage-stats';
import { appendTranslationHistory } from '../shared/translate-history';
import { hasCurrentPrivacyConsent } from '../shared/privacy-consent';
import { initContentScriptSync, syncRegisteredContentScripts } from './content-scripts';
import { toSnakeCase, validateTranslation, looksLikeDictionaryEntry } from '../shared/snake-case';
import {
  forensics,
  handleOpenError,
  invalidateEnforcementCache,
  isSchemeFlipError,
  parallelSession,
  registerParallelHandlers,
  warmEnforcementCache,
} from './core/parallel-session';
import { getOfflineStatus, parallelStore } from './core/parallel-store';
import {
  CLOUD_DEFAULT_BASE_URL,
  fetchCloudBoxes,
  getCloudAuth,
  invalidateCloudCache,
} from './core/cloud-store';
import { cloudAdminAccess, cloudAdminFeedbackImage, cloudAdminRequest } from './core/cloud-admin';
import {
  activateDingTalk,
  ackDingTalkBind,
  getDingTalkBindStatus,
  getDingTalkLoginConfig,
  loginCloudAccountByDingTalk,
  registerDingTalkHandlers,
  startDingTalkBind,
  unbindDingTalk,
} from './core/cloud-dingtalk';
import {
  changeCloudAccountPassword,
  getCloudAccountProfile,
  loginCloudAccount,
  logoutCloudAccount,
  registerCloudAccount,
  resetCloudAccountPassword,
  revealCloudAccountPassword,
  saveCloudAccountProfile,
  sendCloudRegisterCode,
  sendCloudPasswordResetCode,
  verifyCloudPasswordResetCode,
} from './core/cloud-account';
import { listFavorites, resetFavorites, resolveFavoriteUrl, saveFavorites } from './core/favorites';
import { loadObjectWorkflows, resolveDebugLinks } from './core/debug-links';
import { checkForUpdate, initUpdateManager, paintUpdateBadge, readUpdateState, resolveUpdateDownload } from './core/update-manager';
import {
  changeInstanceStatus,
  isInstanceContext,
  loadInstanceStatuses,
  parseInstanceContext,
} from './core/instance-status';
import { StatusCache } from './core/status-cache';
import { hostNoPortOf, tabRules } from './core/tab-rules';
import {
  deleteShotSession,
  deleteShotStep,
  getRunningShot,
  handleShotEvent,
  listShotSessions,
  listShotSteps,
  renameShotSession,
  startShot,
  stopShot,
  updateShotStep,
} from './core/shot-capture';

function ok<T>(data: T): Result<T> {
  return { ok: true, data };
}

function fail(error: unknown): Result<never> {
  //
  //
  //     所以在这一处记，就等于给全部 25 个消息类型加了错误日志。
  //
  log.error('请求失败：%s', error instanceof Error ? error.message : String(error));
  return { ok: false, error: error instanceof Error ? error.message : String(error) };
}

async function tryRun<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    return ok(await fn());
  } catch (e) {
    return fail(e);
  }
}

async function dispatch(req: RuntimeRequest, sender: chrome.runtime.MessageSender): Promise<RuntimeResponse> {
  //   "判断这条日志会不会挤掉别的：看它所在的控制流多久走一次"。
  //
  //   ★ 它解决的问题是"消息到底有没有到 SW"。
  //
  //
  //
  log.debug('dispatch kind=%s', String((req as { kind?: unknown }).kind));
  switch (req.kind) {
    case 'par.grantChanged': {
      const r = await tryRun(async () => {
        invalidateEnforcementCache();
        await syncRegisteredContentScripts();
        return true;
      });
      return { kind: 'par.grantChanged', result: r };
    }
    case 'shot.start': {
      return { kind: 'shot.start', result: await tryRun(() => startShot(req.tabId)) };
    }
    case 'shot.stop': {
      return { kind: 'shot.stop', result: await tryRun(() => stopShot(req.sessionId)) };
    }
    case 'shot.running': {
      return { kind: 'shot.running', result: await tryRun(() => getRunningShot()) };
    }
    case 'shot.sessions': {
      return { kind: 'shot.sessions', result: await tryRun(() => listShotSessions()) };
    }
    case 'shot.steps': {
      return { kind: 'shot.steps', result: await tryRun(() => listShotSteps(req.sessionId)) };
    }
    case 'shot.updateStep': {
      return {
        kind: 'shot.updateStep',
        result: await tryRun(() => updateShotStep(req.id, { caption: req.caption, include: req.include })),
      };
    }
    case 'shot.deleteStep': {
      return { kind: 'shot.deleteStep', result: await tryRun(() => deleteShotStep(req.id)) };
    }
    case 'shot.deleteSession': {
      return { kind: 'shot.deleteSession', result: await tryRun(() => deleteShotSession(req.id)) };
    }
    case 'shot.rename': {
      return { kind: 'shot.rename', result: await tryRun(() => renameShotSession(req.id, req.name)) };
    }
    case 'ql.diag': {
      // SW 上下文原地诊断
      const r = await tryRun(async (): Promise<Record<string, unknown>> => {
        const out: Record<string, unknown> = {};
        out.ua = navigator.userAgent;
        out.browser = {
          family: browserFamily(),
          version: browserVersion(),
          label: browserLabel(),
          tag: browserTag(),
        };
        try {
          await chrome.storage.local.set({ __qt: Date.now() });
          const v = await chrome.storage.local.get('__qt');
          out.storageWrite = 'OK';
          out.storageRead = Boolean(v['__qt']);
        } catch (e) {
          out.storageErr = e instanceof Error ? e.message : String(e);
        }
        try {
          out.manifestVersion = chrome.runtime.getManifest().version;
        } catch (e) {
          out.manifestErr = e instanceof Error ? e.message : String(e);
        }
        try {
          const rules = await chrome.declarativeNetRequest.getSessionRules();
          out.sessionRuleCount = rules.length;
        } catch (e) {
          out.rulesErr = e instanceof Error ? e.message : String(e);
        }
        try {
          await chrome.declarativeNetRequest.updateSessionRules({
            addRules: [
              {
                id: 777001,
                priority: 1,
                action: {
                  type: 'modifyHeaders',
                  requestHeaders: [{ header: 'Cookie', operation: 'remove' }],
                },
                condition: {
                  resourceTypes: ['main_frame'],
                  requestDomains: ['tonbridge-config.aksoegmp.com'],
                  tabIds: [999999],
                },
              } as chrome.declarativeNetRequest.Rule,
            ],
          });
          await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [777001] });
          out.dnrInSw = 'OK';
        } catch (e) {
          out.dnrInSwErr = e instanceof Error ? e.message : String(e);
        }
        out.parallel = parallelSession.debugState();
        out.tabRules = tabRules.debugState();
        //
        // 排一个"为什么没生效"的问题时，后者往往才是关键。
        //
        out.logs = drain();
        out.logLevel = getLogLevel();
        return out;
      });
      return { kind: 'ql.diag', result: r };
    }

    case 'ql.logs': {
      // 个人中心「日志信息」：只读快照，**不 drain**（否则看一次就把现场证据吃掉了）
      return { kind: 'ql.logs', result: ok({ records: peek(), level: getLogLevel() }) };
    }

    case 'ql.log': {
      const records = Array.isArray(req.records) ? req.records.slice(0, 50) : [];
      const accepted = restoreToRing(records);
      if (accepted > 0) {
        // 以前这里只入内存环：弹窗/内容脚本的日志在 SW 回收后全丢。
        // 与 SW 自身日志共用落盘队列（记录已由前端 redact，落盘仍是同一份打码后的 msg）。
        enqueueLogPersist(
          records.filter((r) => r && typeof r.t === 'number' && typeof r.msg === 'string').slice(-accepted),
        );
        // 按命名空间汇总记录
        const namespaces = [...new Set(records.map((r) => r.ns))].join(',');
        const levels = [...new Set(records.map((r) => r.level))].join(',');
        forensics('ui.log.forward', { accepted, namespaces, levels });
      }
      return { kind: 'ql.log', result: ok({ accepted }) };
    }

    case 'par.list': {
      const r = await tryRun(async () => {
        const list = await parallelStore.list();
        await warmEnforcementCache(list.map((a) => a.siteHost));
        return list.map((a) => ({
          ...a,
          ...parallelSession.statusOf(a),
          password: a.hasPassword === true,
        }));
      });
      return { kind: 'par.list', result: r };
    }
    case 'par.state': {
      const r = await tryRun(async () => {
        const state = await parallelStore.uiState();
        await warmEnforcementCache(state.accounts.map((a) => a.siteHost));
        return {
          ...state,
          accounts: state.accounts.map((a) => ({
            ...a,
            ...parallelSession.statusOf(a),
            password: a.hasPassword === true,
          })),
        };
      });
      return { kind: 'par.state', result: r };
    }
    case 'par.offline': {
      const r = await tryRun(() => getOfflineStatus());
      return { kind: 'par.offline', result: r };
    }
    case 'par.boxes': {
      const r = await tryRun(() => fetchCloudBoxes(true));
      return { kind: 'par.boxes', result: r };
    }
    case 'par.sites': {
      const r = await tryRun(async () => {
        try {
          return await parallelStore.listSites(true);
        } catch (e) {
          if (isOfflineError(e)) {
            return null;
          }
          throw e;
        }
      });
      return { kind: 'par.sites', result: r };
    }
    case 'par.projects': {
      const r = await tryRun(async () => {
        try {
          return await parallelStore.listProjects();
        } catch (e) {
          // 旧服务端没有 /api/projects ⇒ 当成"没有项目"，不把页面打挂
          if (isOfflineError(e) || /HTTP 40[04]/.test(e instanceof Error ? e.message : '')) {
            return null;
          }
          throw e;
        }
      });
      return { kind: 'par.projects', result: r };
    }
    case 'par.upsertSite': {
      const r = await tryRun(async () => {
        await parallelStore.upsertSite(req.host, req.name, req.createBox === true, req.scheme, {
          ...(req.projectId !== undefined ? { projectId: req.projectId } : {}),
          ...(req.siteKind !== undefined ? { siteKind: req.siteKind } : {}),
        });
        const rows = await parallelStore.listSites(true);
        const hit = rows.find((s) => s.host === req.host.trim().toLowerCase());
        // 标记可能跟着这次 upsert 变了 ⇒ 已打开的页签就地换图标
        void parallelSession.refreshTitlesOfHost(req.host.trim().toLowerCase()).catch(() => undefined);
        return { host: req.host, name: hit?.name ?? req.name, displayName: hit?.displayName ?? req.name };
      });
      return { kind: 'par.upsertSite', result: r };
    }
    case 'par.updateSite': {
      const r = await tryRun(async () => {
        const site = await parallelStore.updateSite(req.siteId, {
          ...(req.name !== undefined ? { name: req.name } : {}),
          ...(req.baseUrl !== undefined ? { baseUrl: req.baseUrl } : {}),
          ...(req.note !== undefined ? { note: req.note } : {}),
          ...(req.projectId !== undefined ? { projectId: req.projectId } : {}),
          ...(req.siteKind !== undefined ? { siteKind: req.siteKind } : {}),
        });
        // 改名/改标记后刷新该站点下已打开的页签（标题 + 图标）
        void parallelSession.refreshTitlesOfHost(site.host).catch(() => undefined);
        return site;
      });
      return { kind: 'par.updateSite', result: r };
    }
    case 'par.deleteSite': {
      const r = await tryRun(() => parallelStore.deleteSite(req.host, req.force === true));
      return { kind: 'par.deleteSite', result: r };
    }
    case 'par.createProject': {
      const r = await tryRun(() => parallelStore.createProject(req.name, req.note ?? ''));
      return { kind: 'par.createProject', result: r };
    }
    case 'par.updateProject': {
      const r = await tryRun(() =>
        parallelStore.updateProject(req.projectId, {
          ...(req.name !== undefined ? { name: req.name } : {}),
          ...(req.note !== undefined ? { note: req.note } : {}),
        }),
      );
      return { kind: 'par.updateProject', result: r };
    }
    case 'par.deleteProject': {
      const r = await tryRun(() => parallelStore.deleteProject(req.projectId, req.password));
      return { kind: 'par.deleteProject', result: r };
    }
    case 'par.reorderProjects': {
      const r = await tryRun(async () => {
        await parallelStore.reorderProjects(req.ids);
        return { ok: true as const };
      });
      return { kind: 'par.reorderProjects', result: r };
    }
    case 'par.reorderBoxes': {
      const r = await tryRun(async () => {
        await parallelStore.reorderBoxes(req.projectId, req.ids);
        return { ok: true as const };
      });
      return { kind: 'par.reorderBoxes', result: r };
    }
    case 'par.reorderAccounts': {
      const r = await tryRun(async () => {
        await parallelStore.reorderAccounts(req.box, req.ids);
        return { ok: true as const };
      });
      return { kind: 'par.reorderAccounts', result: r };
    }
    case 'par.create': {
      const r = await tryRun(async () => {
        const account = await parallelStore.create({
          siteHost: req.siteHost,
          tabName: req.tabName,
          username: req.username,
          password: req.password,
          box: req.box,
          scheme: req.scheme,
        });
        if (req.open) {
          await parallelSession.open(account.id, false);
        }
        return account;
      });
      return { kind: 'par.create', result: r };
    }
    case 'par.probeScheme': {
      const r = await tryRun(() => probeScheme(req.host));
      return { kind: 'par.probeScheme', result: r };
    }
    case 'par.moveBox': {
      const r = await tryRun(() => parallelStore.updateBox(req.id, req.box));
      return { kind: 'par.moveBox', result: r };
    }
    case 'par.renameBox': {
      const r = await tryRun(async () => ({ moved: await parallelStore.renameBox(req.from, req.to) }));
      return { kind: 'par.renameBox', result: r };
    }
    case 'par.deleteBox': {
      const r = await tryRun(async () => ({ moved: await parallelStore.clearBox(req.name) }));
      return { kind: 'par.deleteBox', result: r };
    }
    case 'par.createBox': {
      const r = await tryRun(() => parallelStore.createBox(req.name, req.projectId ?? ''));
      return { kind: 'par.createBox', result: r };
    }
    case 'par.toggleBox': {
      const r = await tryRun(() => parallelStore.toggleBox(req.name));
      return { kind: 'par.toggleBox', result: r };
    }
    case 'par.bindBoxSite': {
      const r = await tryRun(() => parallelStore.bindBoxSite(req.name, req.siteId));
      return { kind: 'par.bindBoxSite', result: r };
    }
    case 'par.update': {
      const r = await tryRun(async () => {
        const account = await parallelStore.updateAccount(req.id, req.patch);
        if (req.patch.tabName !== undefined) {
          await parallelSession.refreshTitle(req.id);
        }
        return account;
      });
      return { kind: 'par.update', result: r };
    }
    case 'par.batchDelete': {
      const r = await tryRun(async () => {
        const ids = [...new Set(req.ids.filter(Boolean))];
        for (const id of ids) {
          await parallelSession.closeAccountTabs(id).catch(() => undefined);
        }
        const deleted = await parallelStore.batchDelete(ids);
        return { deleted };
      });
      return { kind: 'par.batchDelete', result: r };
    }
    case 'par.delete': {
      const r = await tryRun(() => parallelSession.deleteAccount(req.id));
      return { kind: 'par.delete', result: r };
    }
    case 'par.open': {
      const r = await tryRun(() => parallelSession.open(req.id, req.forceNewTab === true));
      // 只统计 Alt+Q 轮盘里选中账号；管理页的“打开”不算快速登录
      if (r.ok && req.source === 'wheel') await recordUsageQueued('quickLogin');
      return { kind: 'par.open', result: r };
    }
    case 'par.openWheel': {
      const r = await tryRun(async () => {
        log.info('Alt+Q：页内浮层转交指定账号 host=%s', req.host?.trim() || '(无)');
        const opened = await openAccountWheelWindow(req.host ?? '', req.accountId ?? '', sender.tab);
        if (!opened) throw new Error('未能打开快捷登录窗口，请重试。');
        return { opened };
      });
      return { kind: 'par.openWheel', result: r };
    }
    case 'data.export': {
      const r = await tryRun(async () => {
        const [accounts, grants, stored] = await Promise.all([
          parallelStore.list(),
          siteAuth.list(),
          chrome.storage.local.get([LOCAL_KEYS.boxList, LOCAL_KEYS.defaultBox, LOCAL_KEYS.disabledBoxes]),
        ]);
        return {
          format: 'quicklogin-backup' as const,
          version: 1 as const,
          exportedAt: stampLocal(),
          sites: grants.map((g) => g.host),
          boxes: {
            default: (stored[LOCAL_KEYS.defaultBox] as string | undefined)?.trim() || undefined,
            remembered: (stored[LOCAL_KEYS.boxList] as string[] | undefined) ?? [],
            disabled: (stored[LOCAL_KEYS.disabledBoxes] as string[] | undefined) ?? [],
          },
          // ★ v3.18：**不再导出任何凭据材料**。
          accounts: accounts.map((a) => ({
            siteHost: a.siteHost,
            tabName: a.tabName,
            box: a.box,
            username: a.username,
          })),
        };
      });
      return { kind: 'data.export', result: r };
    }
    case 'data.import': {
      const r = await tryRun(async () => {
        const data = req.data;
        if (data?.format !== 'quicklogin-backup' || data.version !== 1) {
          throw new Error('不是有效的 Akso Pass 备份文件（format/version 不符）');
        }
        // ★ v3.18：备份**只含元数据，不含任何凭据**。
        //
        //
        //     用户需要用云端账号库里的那份。
        if (!Array.isArray(data.accounts)) {
          throw new Error('备份缺少账号清单');
        }
        let created = 0;
        let skipped = 0;
        for (const item of data.accounts) {
          const username = (item?.username ?? '').trim();
          if (!item?.siteHost || !username) {
            skipped++; // 没有用户名的行无法还原身份，如实跳过
            continue;
          }
          const all = await parallelStore.list();
          if (all.some((x) => x.siteHost === item.siteHost && x.username === username)) {
            skipped++; // 同站同名账号已存在
            continue;
          }
          await parallelStore.create({
            siteHost: item.siteHost,
            tabName: item.tabName || username,
            username,
            // 空口令 = 这个账号在云端也没存口令（不是错误，如实反映）
            password: '',
            box: item.box || undefined,
          });
          created++;
        }
        if (data.boxes) {
          const patch: Record<string, unknown> = {};
          if (Array.isArray(data.boxes.remembered)) {
            patch[LOCAL_KEYS.boxList] = data.boxes.remembered;
          }
          if (data.boxes.default?.trim()) {
            patch[LOCAL_KEYS.defaultBox] = data.boxes.default.trim();
          }
          if (Array.isArray(data.boxes.disabled)) {
            patch[LOCAL_KEYS.disabledBoxes] = data.boxes.disabled;
          }
          if (Object.keys(patch).length) {
            await chrome.storage.local.set(patch);
          }
        }
        return { created, skipped, hosts: Array.isArray(data.sites) ? data.sites : [] };
      });
      return { kind: 'data.import', result: r };
    }
    case 'status.context':
    case 'status.load':
    case 'status.change':
      return { kind: req.kind, result: fail('状态轮盘只在目标页签内可用（缺少页面上下文）') };

    case 'favorites.list': {
      const r = await tryRun(() => listFavorites());
      return { kind: 'favorites.list', result: r };
    }
    case 'favorites.save': {
      const r = await tryRun(() => saveFavorites(req.items));
      return { kind: 'favorites.save', result: r };
    }
    case 'favorites.reset': {
      const r = await tryRun(() => resetFavorites());
      return { kind: 'favorites.reset', result: r };
    }

    case 'debug.resolve': {
      const r = await tryRun(async () => {
        // 按 sender.url 区分内容脚本与扩展页
        const explicit = typeof req.tabId === 'number' ? req.tabId : undefined;
        const fromContent = /^https?:/i.test(sender.url ?? '') ? sender.tab?.id : undefined;
        const tabId = fromContent
          ?? (sender.url?.startsWith('chrome-extension://') ? explicit : undefined);
        if (!tabId) {
          throw new Error('无法确定目标页签');
        }
        const parsed = await resolveDebugLinks(tabId);
        if (!parsed.ok) {
          throw new Error(parsed.error);
        }
        return parsed.data;
      });
      return { kind: 'debug.resolve', result: r };
    }
    case 'debug.workflows': {
      const r = await tryRun(async () => {
        // 只认内容脚本所在页签
        const tabId = /^https?:/i.test(sender.url ?? '') ? sender.tab?.id : undefined;
        if (!tabId) {
          throw new Error('只能从平台页面列出工作流');
        }
        const out = await loadObjectWorkflows(tabId, req.objectId);
        if (!out.ok) {
          throw new Error(out.error);
        }
        return out.data;
      });
      return { kind: 'debug.workflows', result: r };
    }
    case 'debug.open': {
      const r = await tryRun(async () => {
        const base = sender.tab?.url;
        if (!base) {
          throw new Error('只能从平台页面打开');
        }
        const target = new URL(req.url);
        if (target.protocol !== 'http:' && target.protocol !== 'https:') {
          throw new Error('只允许 http(s) 地址');
        }
        if (target.origin !== new URL(base).origin) {
          throw new Error('只允许打开同源地址');
        }
        // 取 sender 的页签 id
        const tabId = sender.tab?.id;
        const accountId = tabId !== undefined ? parallelSession.boundAccountOf(tabId) : undefined;
        const boundHost = tabId !== undefined ? parallelSession.boundHostOf(tabId) : undefined;
        let sameHost = false;
        if (boundHost) {
          try {
            sameHost = hostNoPortOf(target.host) === hostNoPortOf(boundHost);
          } catch {
            sameHost = false;
          }
        }
        if (accountId && sameHost) {
          try {
            await parallelSession.open(accountId, true, { targetUrl: target.href, stageCredentials: false });
            void forensics('debug-open', { accountId, tabId, url: target.href, mode: 'bound-new-tab' });
            return null;
          } catch (e) {
            // 代价是可能要重新登录一次；这比"点了没反应"更可解释。
            log.warn('debug.open 以账号身份打开失败，退回普通新页签：%s', e instanceof Error ? e.message : String(e));
          }
        }
        await chrome.tabs.create({ url: target.href, active: true });
        void forensics('debug-open', { accountId: accountId ?? null, tabId: tabId ?? null, url: target.href, mode: 'plain-new-tab' });
        return null;
      });
      if (r.ok) await recordUsageQueued('quickJump');
      return { kind: 'debug.open', result: r };
    }

    case 'update.state': {
      const r = await tryRun(() => readUpdateState());
      return { kind: 'update.state', result: r };
    }
    case 'update.check': {
      const r = await tryRun(() => checkForUpdate({ force: req.force === true }));
      return { kind: 'update.check', result: r };
    }
    case 'update.resolveDownload': {
      const r = await tryRun(() => resolveUpdateDownload());
      return { kind: 'update.resolveDownload', result: r };
    }

    case 'cloud.state': {
      const r = await tryRun(async () => {
        // 以为还能切 —— 而现在切回去的地方根本不存在了。
        const auth = await getCloudAuth();
        return {
          authorized: Boolean(auth),
          email: auth?.email ?? '',
          displayName: auth?.displayName ?? '',
          avatar: auth?.avatar ?? '',
          baseUrl: auth?.baseUrl ?? CLOUD_DEFAULT_BASE_URL,
        };
      });
      return { kind: 'cloud.state', result: r };
    }
    case 'cloud.sync': {
      const r = await tryRun(async () => {
        invalidateCloudCache();
        // 重新拉账号列表
        const accounts = await parallelStore.list();
        // 取站点条数（失败不算失败）
        const sites = await parallelStore.listSites(true).catch(() => []);
        log.info('cloud.sync 完成：账号 %d / 站点 %d', accounts.length, sites.length);
        return { accounts: accounts.length, sites: sites.length };
      });
      return { kind: 'cloud.sync', result: r };
    }
    case 'cloud.account.login': {
      const r = await tryRun(() => loginCloudAccount(req.email, req.password));
      return { kind: 'cloud.account.login', result: r };
    }
    case 'cloud.account.registerCode': {
      const r = await tryRun(() => sendCloudRegisterCode(req.email));
      return { kind: 'cloud.account.registerCode', result: r };
    }
    case 'cloud.account.resetCode': {
      const r = await tryRun(() => sendCloudPasswordResetCode(req.email));
      return { kind: 'cloud.account.resetCode', result: r };
    }
    case 'cloud.account.verifyResetCode': {
      const r = await tryRun(() => verifyCloudPasswordResetCode(req.email, req.code));
      return { kind: 'cloud.account.verifyResetCode', result: r };
    }
    case 'cloud.account.resetPassword': {
      const r = await tryRun(() => resetCloudAccountPassword(req.email, req.code, req.newPassword));
      return { kind: 'cloud.account.resetPassword', result: r };
    }
    case 'cloud.account.revealPassword': {
      const r = await tryRun(() => revealCloudAccountPassword(req.accountId, req.password));
      return { kind: 'cloud.account.revealPassword', result: r };
    }
    case 'cloud.account.register': {
      const r = await tryRun(() => registerCloudAccount(req.email, req.password, req.code));
      return { kind: 'cloud.account.register', result: r };
    }
    case 'cloud.account.profile': {
      const r = await tryRun(() => getCloudAccountProfile());
      return { kind: 'cloud.account.profile', result: r };
    }
    case 'cloud.account.saveProfile': {
      const r = await tryRun(() => saveCloudAccountProfile({
        displayName: req.displayName,
        ...(req.avatar === undefined ? {} : { avatar: req.avatar }),
      }));
      return { kind: 'cloud.account.saveProfile', result: r };
    }
    case 'cloud.account.password': {
      const r = await tryRun(() => changeCloudAccountPassword(req.oldPassword, req.newPassword));
      return { kind: 'cloud.account.password', result: r };
    }
    case 'cloud.account.logout': {
      const r = await tryRun(() => logoutCloudAccount());
      return { kind: 'cloud.account.logout', result: r };
    }
    case 'cloud.account.dingtalkConfig': {
      const r = await tryRun(() => getDingTalkLoginConfig());
      return { kind: 'cloud.account.dingtalkConfig', result: r };
    }
    case 'cloud.account.dingtalkLogin': {
      const r = await tryRun(() => loginCloudAccountByDingTalk(req.authCode, req.state));
      return { kind: 'cloud.account.dingtalkLogin', result: r };
    }
    case 'cloud.account.dingtalkBindStart': {
      const r = await tryRun(() => startDingTalkBind());
      return { kind: 'cloud.account.dingtalkBindStart', result: r };
    }
    case 'cloud.account.dingtalkBindStatus': {
      const r = await tryRun(() => getDingTalkBindStatus());
      return { kind: 'cloud.account.dingtalkBindStatus', result: r };
    }
    case 'cloud.account.dingtalkBindAck': {
      const r = await tryRun(() => ackDingTalkBind());
      return { kind: 'cloud.account.dingtalkBindAck', result: r };
    }
    case 'cloud.account.dingtalkUnbind': {
      const r = await tryRun(() => unbindDingTalk());
      return { kind: 'cloud.account.dingtalkUnbind', result: r };
    }
    case 'cloud.account.dingtalkActivate': {
      const r = await tryRun(() => activateDingTalk());
      return { kind: 'cloud.account.dingtalkActivate', result: r };
    }
    case 'cloud.admin.access': {
      const r = await tryRun(() => cloudAdminAccess());
      return { kind: 'cloud.admin.access', result: r };
    }
    case 'cloud.admin.request': {
      const r = await tryRun(() => cloudAdminRequest(req.method, req.path, req.body));
      return { kind: 'cloud.admin.request', result: r };
    }
    case 'cloud.admin.feedbackImage': {
      const r = await tryRun(() => cloudAdminFeedbackImage(req.imageId));
      return { kind: 'cloud.admin.feedbackImage', result: r };
    }
    //
    //   一句"点了没反应"背后**没有任何线索**。
    //
    //     要么某个 kind 被删了而调用点没跟着改）。
    //
    //
    //     是两件事，而类型系统只表达前者。
    //   手写消息、以及"kind 被删了但调用点漏改"。
    //
    //   ⇒ 用 `@ts-expect-error` 显式标注这次**刻意的**类型逃逸，
    default: {
      const kind = String((req as { kind?: unknown }).kind);
      log.error(
        '未知的消息 kind=%s（后台 v%s）⇒ 无处理分支（发错、被删、或 UI/SW 版本不匹配；请在 chrome://extensions 重新加载扩展）',
        kind,
        EXT_VERSION,
      );
      // 那时该改成正常的返回而不是保留这个逃逸。
      // @ts-expect-error 未知 kind 在类型上不存在，但运行时能到达 —— 见上面的说明
      return { kind, result: fail(`未知的消息类型：${kind}（后台 v${EXT_VERSION}，可能需要在扩展管理页重新加载）`) };
    }
  }
}

// 从 sender 取裸 host
function originHostOf(raw: string | undefined): string | undefined {
  if (!raw) {
    return undefined;
  }
  try {
    const host = new URL(raw).hostname;
    return host || undefined;
  } catch {
    return undefined;
  }
}

// autoLoginRejected 降噪表
const rejectSeen = new Map<string, { at: number; suppressed: number }>();
const REJECT_DEDUPE_MS = 10_000;

function noteAutoLoginRejected(detail: {
  tabId: number;
  frameId: number | undefined;
  reason: string;
  boundHost: string | null;
  senderHost: string | null;
}): void {
  const key = `${detail.tabId}:${detail.frameId ?? -1}:${detail.reason}`;
  const now = Date.now();
  const prev = rejectSeen.get(key);
  if (prev && now - prev.at < REJECT_DEDUPE_MS) {
    prev.suppressed += 1;
    return;
  }
  void forensics('autoLoginRejected', { ...detail, suppressed: prev?.suppressed ?? 0 });
  rejectSeen.set(key, { at: now, suppressed: 0 });
  if (rejectSeen.size > 200) {
    for (const [k, v] of rejectSeen) {
      if (now - v.at > REJECT_DEDUPE_MS * 6) {
        rejectSeen.delete(k);
      }
    }
  }
}

// 在新页签打开常用页面
async function openFavoriteFromTab(
  sender: chrome.runtime.MessageSender,
  req: { path?: unknown; baseOrigin?: unknown },
): Promise<{ url: string }> {
  const url = await resolveFavoriteUrl(
    typeof req.path === 'string' ? req.path : '',
    typeof req.baseOrigin === 'string' ? req.baseOrigin : undefined,
  );
  if (!url) {
    throw new Error('无法确定要打开的地址：相对路径需要一个「基准域名」，请先打开一个平台页面，或在书签里填完整网址');
  }
  const tabId = sender.tab?.id;
  const accountId = tabId !== undefined ? parallelSession.boundAccountOf(tabId) : undefined;
  // 判断书签是否同站点
  let sameHost = false;
  const boundHost = tabId !== undefined ? parallelSession.boundHostOf(tabId) : undefined;
  if (boundHost) {
    try {
      sameHost = hostNoPortOf(new URL(url).host) === hostNoPortOf(boundHost);
    } catch {
      sameHost = false;
    }
  }

  if (accountId && sameHost) {
    await parallelSession.open(accountId, true, { targetUrl: url, stageCredentials: false });
    void forensics('favorite-open', { accountId, tabId, url, mode: 'bound-new-tab' });
    return { url };
  }
  await chrome.tabs.create({ url, active: true });
  void forensics('favorite-open', { accountId: accountId ?? null, tabId: tabId ?? null, url, mode: 'plain-new-tab' });
  return { url };
}

// 在来源页签读平台菜单补全路径
async function resolveMenuUrlInPage(path: string): Promise<string> {
  try {
    const token =
      sessionStorage.getItem('__auth_token__')
      || localStorage.getItem('__auth_token__')
      || '';
    if (!token) {
      return '';
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3500);
    try {
      const res = await fetch('/api/platform/Menu/GetUserMenuPermission', {
        method: 'GET',
        credentials: 'include',
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        signal: ctrl.signal,
      });
      if (!res.ok) {
        return '';
      }
      const json: unknown = await res.json();
      const want = new URL(path, location.origin).pathname.replace(/\/+$/, '');
      const strings: string[] = [];
      const objects: Record<string, unknown>[] = [];
      const walk = (v: unknown, depth = 0): void => {
        if (depth > 8) {
          return;
        }
        if (typeof v === 'string') {
          strings.push(v);
          return;
        }
        if (Array.isArray(v)) {
          v.forEach((x) => walk(x, depth + 1));
          return;
        }
        if (v && typeof v === 'object') {
          objects.push(v as Record<string, unknown>);
          for (const x of Object.values(v as Record<string, unknown>)) {
            walk(x, depth + 1);
          }
        }
      };
      walk(json);
      let fallback = '';
      const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      for (const o of objects) {
        const rawLink = [o.linkurl, o.url, o.menuUrl, o.path, o.href]
          .find((x): x is string => typeof x === 'string' && x.trim().length > 0);
        if (!rawLink) {
          continue;
        }
        try {
          const u = new URL(rawLink, location.origin);
          if (u.origin !== location.origin || u.pathname.replace(/\/+$/, '') !== want) {
            continue;
          }
          if (u.search) {
            return u.href;
          }
          const id = [o.objectId, o.bid, o.businessObjectId, o.object_id]
            .find((x): x is string => typeof x === 'string' && GUID.test(x));
          if (id) {
            return `${u.origin}${u.pathname}?bid=${encodeURIComponent(id)}`;
          }
          fallback = fallback || u.href;
        } catch {
          // 不是 URL，继续
        }
      }
      for (const s of strings) {
        try {
          const u = new URL(s, location.origin);
          if (u.origin !== location.origin) {
            continue;
          }
          if (u.pathname.replace(/\/+$/, '') !== want) {
            continue;
          }
          if (u.search) {
            return u.href;
          }
          fallback = fallback || u.href;
        } catch {
          // 不是 URL 字符串，继续
        }
      }
      return fallback;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return '';
  }
}

// 解析常用页面的实际地址
async function resolveFavoriteTarget(
  tab: chrome.tabs.Tab | undefined,
  path: string,
): Promise<{ url: string }> {
  if (!tab?.id) {
    return { url: '' };
  }
  try {
    const [r] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world: 'MAIN',
      func: resolveMenuUrlInPage,
      args: [path],
    });
    return { url: typeof r?.result === 'string' ? r.result : '' };
  } catch {
    return { url: '' };
  }
}

chrome.runtime.onMessage.addListener((req: unknown, sender, sendResponse) => {
  if (
    req &&
    typeof req === 'object' &&
    (req as { type?: string }).type === CONTENT_MESSAGE.bridgeUp
  ) {
    const payload = (req as { payload?: BridgeUpPayload }).payload;
    void parallelSession
      .handleBridge(payload as BridgeUpPayload, {
        tabId: sender.tab?.id,
        frameId: sender.frameId,
        url: sender.url,
        origin: sender.origin,
      })
      .then(sendResponse);
    return true;
  }

  if (
    req &&
    typeof req === 'object' &&
    (req as { type?: string }).type === DEBUG_HOTKEY_MESSAGE
  ) {
    if (sender.tab?.id) {
      void toggleDebugOverlay();
    }
    return false;
  }

  if (
    req &&
    typeof req === 'object' &&
    (req as { type?: string }).type === CONTENT_MESSAGE.autoLoginRequest
  ) {
    const tabId = sender.tab?.id;
    if (tabId === undefined) {
      sendResponse(null);
      return true;
    }
    //
    //   该账号的明文用户名与口令。
    //
    //     · 顶层 frame：origin 就是站点 ⇒ 通过
    const boundHost = parallelSession.boundHostOf(tabId);
    const boundHostBare = boundHost ? hostNoPortOf(boundHost) : undefined;
    const senderHost = originHostOf(sender.origin ?? sender.url);
    if (!boundHostBare || senderHost !== boundHostBare) {
      noteAutoLoginRejected({
        tabId,
        frameId: sender.frameId,
        reason: !boundHostBare ? 'unbound' : 'origin-mismatch',
        boundHost: boundHostBare ?? null,
        senderHost: senderHost ?? null,
      });
      //
      //
      sendResponse({ retry: false, reason: !boundHostBare ? 'unbound' : 'origin-mismatch' });
      return true;
    }
    void getPendingAutoLogin(tabId).then((creds) =>
      sendResponse(creds ?? { retry: false, reason: 'no-pending-creds' }),
    );
    return true;
  }

  if (
    req &&
    typeof req === 'object' &&
    (req as { type?: string }).type === CONTENT_MESSAGE.autoLoginEvent
  ) {
    const p = (req as { event?: Record<string, unknown> }).event ?? {};
    void forensics('autoLogin', { tabId: sender.tab?.id, ...p });
    sendResponse({ ok: true });
    return true;
  }

  if (req && typeof req === 'object' && (req as { kind?: string }).kind === 'status.context') {
    void statusContextFor(sender.tab).then((result) => sendResponse({ kind: 'status.context', result }));
    return true;
  }
  if (req && typeof req === 'object' && (req as { kind?: string }).kind === 'status.load') {
    void statusLoadFor(sender.tab).then((result) => sendResponse({ kind: 'status.load', result }));
    return true;
  }
  if (req && typeof req === 'object' && (req as { kind?: string }).kind === 'status.change') {
    const r = req as { code?: string; name?: string };
    void statusChangeFor(sender.tab, r.code ?? '', r.name ?? '').then(async (result) => {
      // 计数放在 SW 的成功点：切换后页面会刷新，内容脚本可能来不及发消息就被销毁
      if (result.ok) await recordUsageQueued('quickStatus');
      sendResponse({ kind: 'status.change', result });
    });
    return true;
  }

  if (req && typeof req === 'object' && (req as { kind?: string }).kind === 'favorites.open') {
    const r = req as { path?: unknown; baseOrigin?: unknown };
    void tryRun(() => openFavoriteFromTab(sender, r)).then((result) =>
      sendResponse({ kind: 'favorites.open', result }),
    );
    return true;
  }

  if (req && typeof req === 'object' && (req as { kind?: string }).kind === 'favorites.resolve') {
    const r = req as { path?: unknown };
    void tryRun(() => resolveFavoriteTarget(
      sender.tab,
      typeof r.path === 'string' ? r.path : '',
    )).then((result) => sendResponse({ kind: 'favorites.resolve', result }));
    return true;
  }

  if (req && typeof req === 'object' && (req as { kind?: string }).kind === 'par.wheelContext') {
    const r = req as { host?: unknown };
    void tryRun(() => wheelContextFor(
      typeof r.host === 'string' ? r.host : '',
      sender.tab,
    )).then((result) => sendResponse({ kind: 'par.wheelContext', result }));
    return true;
  }

  if (
    req &&
    typeof req === 'object' &&
    (req as { type?: string }).type === TRANSLATE_MESSAGE.testDeepseek
  ) {
    void handleDeepseekTest().then(sendResponse);
    return true;
  }

  if (
    req &&
    typeof req === 'object' &&
    (req as { type?: string }).type === TRANSLATE_MESSAGE.request
  ) {
    const text = (req as { text?: unknown }).text;
    void handleTranslateRequest(typeof text === 'string' ? text : '').then(sendResponse);
    return true;
  }

  if (req && typeof req === 'object' && (req as { type?: string }).type === SHOT_MESSAGE.event) {
    const payload = (req as { payload?: ShotEventPayload }).payload;
    if (!payload || typeof payload.sessionId !== 'string') {
      sendResponse({ ok: false, error: '事件载荷不完整' });
      return true;
    }
    void handleShotEvent(payload, sender).then(sendResponse);
    return true;
  }

  // 3. 普通扩展内部请求
  void dispatch(req as RuntimeRequest, sender).then(sendResponse);
  return true;
});

// 翻译请求的后台全流程
async function handleTranslateRequest(rawText: string): Promise<{
  success: boolean;
  text?: string;
  engine?: string;
  error?: string;
}> {
  const text = rawText.trim();
  if (!text) {
    return { success: false, error: '输入框内容为空' };
  }
  try {
    if (!(await hasCurrentPrivacyConsent())) {
      return { success: false, error: '请先在 Akso Pass 的隐私引导页阅读并同意隐私政策，再开启翻译' };
    }
    const settings = await loadTranslationSettings();
    if (!settings.translate_enabled) {
      return { success: false, error: '翻译功能已关闭，请在「翻译面板」中开启' };
    }

    const result = await translate(
      text,
      settings.target_language,
      settings.source_language,
      settings.translation_provider,
    );

    // 校验译文有效性
    const invalid = validateTranslation(result.text, settings.target_language);
    if (invalid) {
      return { success: false, error: invalid };
    }
    if (looksLikeDictionaryEntry(result.text)) {
      return {
        success: false,
        error: '该引擎返回的是词典释义（如「take action /measures /steps」），不是可用译文。请改用「自动模式」或「MyMemory」。',
      };
    }

    // 把译文转成 snake_case
    const finalText = toSnakeCase(result.text);

    void appendTranslationHistory({
      original: text,
      translated: finalText,
      engine: result.engine,
      target: settings.target_language,
      naming: true,
    }).catch((e: unknown) => {
      log.warn('写翻译历史失败（不影响本次翻译）：%s', e instanceof Error ? e.message : String(e));
    });

    await recordUsageQueued('translate');
    log.info('翻译成功 engine=%s snake=always len=%d', result.engine, finalText.length);
    return {
      success: true,
      text: finalText,
      engine: result.engine,
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    log.warn('翻译失败：%s', msg);
    return { success: false, error: msg };
  }
}

// 设置页「测试连接」
async function handleDeepseekTest(): Promise<{
  success: boolean;
  text?: string;
  engine?: 'deepseek';
  model?: string;
  error?: string;
}> {
  const started = Date.now();
  try {
    if (!(await hasCurrentPrivacyConsent())) {
      return { success: false, error: '请先在 Akso Pass 的隐私引导页阅读并同意隐私政策，再使用 DeepSeek 翻译' };
    }
    const settings = await loadLlmSettings();
    if (!settings.api_key) {
      return { success: false, error: '未配置 DeepSeek API Key' };
    }
    const text = await translateWithDeepSeek('行动措施', 'en', 'zh-CN', settings);
    log.info('DeepSeek 连接测试成功 model=%s ms=%d', settings.model, Date.now() - started);
    return { success: true, text, engine: 'deepseek', model: settings.model };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    log.warn('DeepSeek 连接测试失败：%s', msg);
    return { success: false, error: msg };
  }
}

// 切换成功后等刷新的宽限
const STATUS_RELOAD_GRACE_MS = 300;

// 实例状态缓存 30 秒
const STATUS_CACHE_TTL_MS = 30_000;
const statusCache = new StatusCache<StatusList>(STATUS_CACHE_TTL_MS, 30);

function statusCacheKey(tab: chrome.tabs.Tab, ctx: ReturnType<typeof parseInstanceContext>): string {
  return `${tab.id}|${ctx?.origin ?? ''}|${ctx?.objectId ?? ''}|${ctx?.instanceId ?? ''}|${ctx?.menuId ?? ''}`;
}

function statusContextFor(tab: chrome.tabs.Tab | undefined): Promise<Result<StatusContext>> {
  if (!tab?.id || !tab.url) {
    return Promise.resolve(fail('拿不到当前页签（请在普通网页上使用）'));
  }
  const ctx = parseInstanceContext(tab.url);
  if (!ctx) {
    return Promise.resolve(fail('当前页签不是普通网页'));
  }
  const operable = isInstanceContext(ctx);
  return Promise.resolve(
    ok({
      href: ctx.href,
      origin: ctx.origin,
      objectId: ctx.objectId,
      instanceId: ctx.instanceId,
      menuId: ctx.menuId,
      operable,
      reason: operable ? '' : '当前页面不是对象实例页（列表页/菜单页没有具体数据的 id）',
    }),
  );
}

async function statusLoadFor(tab: chrome.tabs.Tab | undefined): Promise<Result<StatusList>> {
  if (!tab?.id || !tab.url) {
    return fail('拿不到当前页签');
  }
  const ctx = parseInstanceContext(tab.url);
  if (!ctx) {
    return fail('当前页签不是普通网页');
  }
  if (!isInstanceContext(ctx)) {
    return fail('当前页面不是对象实例页');
  }
  const started = Date.now();
  const key = statusCacheKey(tab, ctx);
  const cached = statusCache.get(key);
  if (cached) {
    log.debug('状态列表缓存命中 tab=%d age<=%dms', tab.id, STATUS_CACHE_TTL_MS);
    return ok(cached);
  }
  try {
    const r = await loadInstanceStatuses(tab.id, ctx);
    const data = {
      lifecycleName: r.lifecycleName,
      currentName: r.currentName,
      statuses: r.statuses,
      hiddenCount: r.hiddenCount,
      currentDisabled: r.currentDisabled,
    };
    statusCache.set(key, data);
    log.debug('状态列表已加载并缓存 tab=%d elapsed=%dms statuses=%d',
      tab.id, Date.now() - started, data.statuses.length);
    return ok(data);
  } catch (e) {
    log.debug('状态列表加载失败 tab=%d elapsed=%dms', tab.id, Date.now() - started);
    return fail(e);
  }
}

async function statusChangeFor(
  tab: chrome.tabs.Tab | undefined,
  code: string,
  name: string,
): Promise<Result<{ name: string }>> {
  if (!tab?.id || !tab.url) {
    return fail('拿不到当前页签');
  }
  const ctx = parseInstanceContext(tab.url);
  if (!ctx) {
    return fail('当前页签不是普通网页');
  }
  if (!ctx.instanceId) {
    return fail('当前页面地址里没有 instanceId（id），无法修改状态');
  }
  const tabId = tab.id;
  const started = Date.now();
  try {
    await changeInstanceStatus(tabId, ctx.instanceId, code);
  } catch (e) {
    void forensics('status-change', { tabId, instanceId: ctx.instanceId, code, name, ok: false });
    return fail(e);
  }
  void forensics('status-change', { tabId, instanceId: ctx.instanceId, code, name, ok: true });
  statusCache.invalidateTab(tabId);
  log.info('状态切换成功 tab=%d postMs=%d reloadDelayMs=%d',
    tabId, Date.now() - started, STATUS_RELOAD_GRACE_MS);
  setTimeout(() => {
    void chrome.tabs.reload(tabId).catch(() => undefined);
  }, STATUS_RELOAD_GRACE_MS);
  return ok({ name });
}

const WHEEL_PAGE = 'ui/wheel/wheel.html';
const WHEEL_W = 720;
const WHEEL_H = 760;
// 兜底浮层脚本路径
const WHEEL_OVERLAY_FILE = 'content/wheel-overlay.js';

// 会话内记忆轮盘窗口 id
let wheelWinId: number | null = null;
/** 触发去抖：命令重放/系统连击不会开后又立刻关 */
let lastToggleAt = 0;

// 小窗/标签页模式的轮盘 URL
function wheelPageUrl(host: string, pendingAccountId = ''): string {
  const url = new URL(chrome.runtime.getURL(WHEEL_PAGE));
  if (host) {
    url.searchParams.set('host', host);
  }
  if (pendingAccountId) {
    url.searchParams.set('account', pendingAccountId);
  }
  return url.toString();
}

chrome.windows.onRemoved.addListener((winId) => {
  if (winId === wheelWinId) {
    wheelWinId = null;
  }
});

// 浏览器授权变化时同步缓存
function onBrowserPermissionsChanged(what: string): void {
  log.info('浏览器层授权变化（%s）⇒ 清授权健康缓存并重新门控', what);
  invalidateEnforcementCache();
  void parallelSession.restore().catch((e: unknown) => {
    // 失败要留痕：否则"授权变了但规则没重装"是静默的
    log.warn('授权变化后 restore() 失败：%s', e instanceof Error ? e.message : String(e));
  });
}

chrome.permissions.onAdded.addListener((perms) => {
  onBrowserPermissionsChanged(`added ${(perms.origins ?? []).join(',') || '(无 origins)'}`);
});
chrome.permissions.onRemoved.addListener((perms) => {
  onBrowserPermissionsChanged(`removed ${(perms.origins ?? []).join(',') || '(无 origins)'}`);
});

// 建独立小窗；建不起来（例如窗口 API 受限）再退回普通标签页。
async function createWheelWindow(
  host: string,
  pendingAccountId = '',
  tab?: chrome.tabs.Tab,
): Promise<boolean> {
  const url = wheelPageUrl(host, pendingAccountId);
  log.info('Alt+Q：创建扩展快捷登录窗口 host=%s%s', host || '(无)', pendingAccountId ? '（指定账号）' : '');
  const current = tab ? await chrome.windows.get(tab.windowId).catch(() => undefined) : undefined;
  const left =
    current && typeof current.left === 'number'
      ? Math.max(0, current.left + Math.max(0, ((current.width ?? 900) - WHEEL_W) >> 1))
      : undefined;
  const top =
    current && typeof current.top === 'number'
      ? Math.max(0, current.top + Math.max(0, ((current.height ?? 700) - WHEEL_H) >> 1))
      : undefined;

  try {
    const win = await chrome.windows.create({
      url,
      type: 'popup',
      width: WHEEL_W,
      height: WHEEL_H,
      left,
      top,
    });
    wheelWinId = win.id ?? null;
    log.info('Alt+Q：扩展快捷登录窗口已打开 id=%s', win.id ?? '(未知)');
    return true;
  } catch (e) {
    log.warn('Alt+Q：扩展快捷登录窗口创建失败，改用普通标签页：%s', e instanceof Error ? e.message : String(e));
  }

  try {
    await chrome.tabs.create({ url });
    log.info('Alt+Q：扩展快捷登录窗口已降级为普通标签页');
    return true;
  } catch (e) {
    log.error('Alt+Q：快捷登录窗口/标签页都无法打开：%s', e instanceof Error ? e.message : String(e));
    return false;
  }
}

// 页内浮层没有权限 API，也不能把原生授权框挂在自己的点击上；由 SW 打开扩展窗口，
// 再由扩展页面里的第二次点击直接申请权限（保留 user gesture）。
async function openAccountWheelWindow(host: string, pendingAccountId: string, tab?: chrome.tabs.Tab): Promise<boolean> {
  if (wheelWinId !== null) {
    try {
      await chrome.windows.get(wheelWinId);
      await chrome.windows.remove(wheelWinId);
    } catch {
      /* 窗口已经关掉也继续新建 */
    }
    wheelWinId = null;
  }
  return createWheelWindow(host, pendingAccountId, tab);
}

// 取起始盒子：当前页站点所属项目的第一个可用盒（顺序即全局项目/盒子顺序）
async function wheelContextFor(
  hostHint: string,
  tab?: chrome.tabs.Tab,
): Promise<{ host: string; preferredBox: string; matched: boolean }> {
  let host = hostHint.trim();
  if (!host && tab?.url) {
    try {
      host = new URL(tab.url).host;
    } catch {
      host = '';
    }
  }
  if (!host) {
    return { host: '', preferredBox: '', matched: false };
  }
  const bare = hostNoPortOf(host);

  let state;
  try {
    state = await parallelStore.uiState();
  } catch (e) {
    log.warn(
      '轮盘读取云端状态失败 ⇒ 从全局首个可用盒子开始: %s',
      e instanceof Error ? e.message : String(e),
    );
    return { host, preferredBox: '', matched: false };
  }

  const site = state.sites.find((s) => hostNoPortOf(s.host) === bare);
  if (!site || !site.projectId) {
    return { host, preferredBox: '', matched: false };
  }
  const first = state.boxes.find(
    (b) => !b.disabled && (b.projectId ?? '') === site.projectId && b.count > 0,
  );
  if (!first) {
    return { host, preferredBox: '', matched: false };
  }
  return { host, preferredBox: first.name, matched: true };
}

async function toggleAccountWheel(): Promise<void> {
  const now = Date.now();
  if (now - lastToggleAt < 300) {
    return;
  }
  lastToggleAt = now;

  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  // 轮盘小窗/标签页模式的"当前站点"——必须在切走焦点之前取好
  let wheelHost = '';
  try {
    wheelHost = tab?.url ? new URL(tab.url).host : '';
  } catch {
    wheelHost = '';
  }

  if (tab?.id && tab.url && /^https?:/i.test(tab.url)) {
    // Alt+Q 命令本身会临时授予 activeTab，所以不能靠 executeScript 成败判断站点是否已授权。
    // 未授权却把浮层注进去，content script 里的 permissions.request 不保留用户手势且原生框会让浮层失效。
    // 先查当前页的持久站点授权：已授权才展示页内浮层；未授权直接开扩展窗口，由窗口内点击申请。
    let currentPageGranted = false;
    try {
      currentPageGranted = await chrome.permissions.contains({ origins: [hostPermissionPattern(wheelHost)] });
    } catch (e) {
      log.warn('Alt+Q：检查当前页站点授权失败 host=%s：%s', wheelHost, e instanceof Error ? e.message : String(e));
    }
    if (currentPageGranted) {
      try {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          files: [WHEEL_OVERLAY_FILE],
          world: 'ISOLATED',
        });
        log.info('Alt+Q：当前页已授权，显示页内浮层 host=%s', wheelHost);
        return;
      } catch (e) {
        log.warn(
          'Alt+Q：当前页已授权但页内浮层注入失败，改用扩展窗口 host=%s：%s',
          wheelHost,
          e instanceof Error ? e.message : String(e),
        );
      }
    } else {
      log.info('Alt+Q：当前页未授权 host=%s ⇒ 直接打开扩展授权窗口', wheelHost || '(无)');
    }
  }

  if (wheelWinId !== null) {
    try {
      await chrome.windows.get(wheelWinId);
    } catch {
      wheelWinId = null;
    }
    if (wheelWinId !== null) {
      await chrome.windows.remove(wheelWinId).catch(() => undefined);
      wheelWinId = null;
      return;
    }
  }

  await createWheelWindow(wheelHost, '', tab);
}

chrome.commands.onCommand.addListener((command) => {
  if (command === 'quick-wheel') {
    // 角标闪标：证明命令确实到达了当前版本的后台（现场诊断手段）
    void flashBadge('→');
    void toggleAccountWheel();
  }
  if (command === 'quick-status') {
    void flashBadge('⇄');
    void toggleStatusOverlay();
  }
  if (command === 'quick-favorites') {
    // v3.16：Alt+1 常用页面书签轮盘
    void flashBadge('★');
    void toggleFavoritesOverlay();
  }
  if (command === 'quick-debug') {
    void flashBadge('⇲');
    void toggleDebugOverlay();
  }
  if (command === TRANSLATE_COMMAND) {
    void runTranslateHotkey();
  }
});

// 把翻译命令转给当前页签
async function runTranslateHotkey(): Promise<void> {
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tab?.id || !tab.url || !/^https?:/i.test(tab.url)) {
      return;
    }
    await chrome.tabs.sendMessage(tab.id, {
      type: TRANSLATE_MESSAGE.hotkey,
      shortcut: await currentTranslateShortcut(),
    });
  } catch {
  }
}

// 取翻译命令当前键位
async function currentTranslateShortcut(): Promise<string> {
  try {
    const commands = await chrome.commands.getAll();
    return commands.find((c) => c.name === TRANSLATE_COMMAND)?.shortcut ?? '';
  } catch {
    return '';
  }
}

// 常用页面书签轮盘的状态戳
let lastFavToggleAt = 0;
async function toggleFavoritesOverlay(): Promise<void> {
  const now = Date.now();
  if (now - lastFavToggleAt < 300) {
    return;
  }
  lastFavToggleAt = now;
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tab?.id || !tab.url || !/^https?:/i.test(tab.url)) {
      void flashBadge('—');
      return;
    }
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['content/favorites-overlay.js'],
      world: 'ISOLATED',
    });
  } catch {
    // 注入失败：角标给信号，不静默（同状态轮盘）
    void flashBadge('⊘');
  }
}

// 调试跳转轮盘的状态戳
let lastDebugToggleAt = 0;
async function toggleDebugOverlay(): Promise<void> {
  const now = Date.now();
  if (now - lastDebugToggleAt < 300) {
    return;
  }
  lastDebugToggleAt = now;
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tab?.id || !tab.url || !/^https?:/i.test(tab.url)) {
      void flashBadge('—');
      return;
    }
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['content/debug-overlay.js'],
      world: 'ISOLATED',
    });
  } catch {
    void flashBadge('⊘');
  }
}

// 实例状态轮盘的状态戳
let lastStatusToggleAt = 0;
async function toggleStatusOverlay(): Promise<void> {
  const now = Date.now();
  if (now - lastStatusToggleAt < 300) {
    return; // 命令重放 / 系统连击：不重复注入
  }
  lastStatusToggleAt = now;
  try {
    // 取当前活动页签
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tab?.id || !tab.url || !/^https?:/i.test(tab.url)) {
      void flashBadge('—');
      return;
    }
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['content/status-overlay.js'],
      world: 'ISOLATED',
    });
  } catch {
    void flashBadge('⊘');
  }
}

/** 角标临时显示文本后恢复 */
async function flashBadge(text: string): Promise<void> {
  try {
    await chrome.action.setBadgeBackgroundColor({ color: '#1E6FFF' });
    await chrome.action.setBadgeText({ text });
    setTimeout(() => {
      // 临时角标结束后不能盖掉常驻的新版本提醒。
      void readUpdateState().then(paintUpdateBadge).catch(() => chrome.action.setBadgeText({ text: '' }));
    }, 1200);
  } catch {
    // 角标不可用忽略
  }
}

// 启动时记录实际生效的快捷键
async function logCommandBindings(): Promise<void> {
  try {
    const cmds = await chrome.commands.getAll();
    const bindings = cmds.map((c) => `${c.name}=${c.shortcut || '(未绑定)'}`);
    void forensics('commands', { bindings: bindings.join(' | ') });
  } catch {
    // 取不到不影响业务
  }
}

void initUpdateManager();
registerParallelHandlers();
registerDingTalkHandlers();
initContentScriptSync();
void logCommandBindings();

chrome.runtime.onInstalled.addListener(() => {
  void (async () => {
    await syncRegisteredContentScripts();
    if (!(await hasCurrentPrivacyConsent())) {
      try {
        await chrome.tabs.create({ url: chrome.runtime.getURL('ui/onboarding/onboarding.html') });
      } catch (e) {
        log.warn('打开隐私引导页失败：%s', e instanceof Error ? e.message : String(e));
      }
    }
  })();
});
chrome.runtime.onStartup.addListener(() => void syncRegisteredContentScripts());

chrome.webNavigation.onErrorOccurred.addListener((details) => {
  if (details.frameId !== 0 || !isSchemeFlipError(details.error)) {
    return; // 仅主 frame 的 scheme 类导航失败才触发协议翻转
  }
  void (async () => {
    //   比原来只写本地 IndexedDB 更正确。
    await handleOpenError(details.tabId, details.error);
  })();
});

void flashBadge(`v${EXT_VERSION.split('.').slice(0, 2).join('.')}`).finally(() => {
});
