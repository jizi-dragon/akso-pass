// 自动填表登录

import { CONTENT_MESSAGE } from '../shared/constants';
import { getForwardingLogger } from '../shared/log';
import { installLogForwarding } from '../shared/forward-log';

let credentials: { username: string; password: string } | null = null;

const log = getForwardingLogger('auto-login');
installLogForwarding();

function isTopFrame(): boolean {
  return window === window.top;
}

function report(ev: string, extra: Record<string, unknown> = {}): void {
  try {
    void chrome.runtime
      .sendMessage({ type: CONTENT_MESSAGE.autoLoginEvent, event: { ev, top: isTopFrame(), ...extra } })
      .catch(() => undefined);
  } catch {
    // 取证失败不影响业务
  }
}

function setValue(el: HTMLInputElement, value: string, win: Window, force = false): void {
  const realm = win as unknown as {
    HTMLInputElement: typeof HTMLInputElement;
    Event: typeof Event;
  };
  const setter = Object.getOwnPropertyDescriptor(realm.HTMLInputElement.prototype, 'value')?.set;
  if (force || el.value !== value) {
    if (setter) {
      setter.call(el, value);
    } else {
      el.value = value;
    }
  }
  el.dispatchEvent(new realm.Event('input', { bubbles: true }));
  el.dispatchEvent(new realm.Event('change', { bubbles: true }));
}

function fillUsername(force = false): boolean {
  const field =
    document.querySelector<HTMLInputElement>('input[placeholder="请输入用户名"]') ||
    document.querySelector<HTMLInputElement>('input[type="text"]');
  if (field && credentials && (force || field.value !== credentials.username)) {
    setValue(field, credentials.username, window, force);
    return true;
  }
  return Boolean(field);
}

function fillPasswordInIframes(force = false): boolean {
  const iframes = document.querySelectorAll<HTMLIFrameElement>('iframe');
  for (const iframe of Array.from(iframes)) {
    try {
      const doc = iframe.contentDocument;
      const win = iframe.contentWindow;
      if (!doc || !win) {
        continue;
      }
      const field =
        doc.querySelector<HTMLInputElement>('input[type="password"]') ||
        doc.querySelector<HTMLInputElement>('input[placeholder*="密码"]') ||
        doc.querySelector<HTMLInputElement>('input[placeholder*="password"]');
      if (field && credentials && (force || field.value !== credentials.password)) {
        setValue(field, credentials.password, win, force);
      }
      return Boolean(field);
    } catch {
    }
  }
  return false;
}

function checkAgreement(): void {
  const box =
    (document.getElementById('privacyChecked') as HTMLInputElement | null) ||
    Array.from(document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')).find((el) =>
      /同意|agree/i.test(`${el.name || ''} ${el.ariaLabel || ''} ${el.labels?.[0]?.textContent || ''}`),
    );
  if (box && !box.checked) {
    box.click();
  }
}

function findSubmit(): HTMLButtonElement | null {
  const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('button'));
  return buttons.find((b) => /登录|登\s*录|login|submit/i.test(b.textContent || '')) || null;
}

function runTopFrameFlow(): void {
  const deadline = Date.now() + 30_000;
  const startedAt = Date.now();
  const MIN_SETTLE_MS = 1500;
  let validationRetries = 0;
  let posts = 0;
  let lastClickAt = 0;
  /** 用户改写了凭据字段（trusted 键入/清空）—— 硬让位 */
  let userTouched = false;
  /** 用户点了按钮 —— 让位但不抢；仍观察服务端反馈 */
  let userClicked = false;
  let clickPending = false;
  let absentStreak = 0;
  let errorSeen = 0; // 提交后观察期内的服务端拒绝次数（错误提示出现）
  let errorFlagged = false; // 本次点击观察期是否已标记过错误（防重复计数）
  let errorsAtLastClick = 0;
  let lastFillOk: boolean | null = null;
  let stopped = false;
  let timer: number | undefined;
  const stop = (reason: string): void => {
    if (stopped) {
      return;
    }
    stopped = true;
    if (timer !== undefined) {
      window.clearInterval(timer);
    }
    report('stand-down', { reason, posts, userClicked, errorSeen });
  };

  const takenOver = (): boolean => userTouched;

  const detectUserEdit = (el: HTMLInputElement | null, expected: string): void => {
    if (el && expected && el.value && el.value !== expected) {
      userTouched = true;
    }
  };

  window.addEventListener(
    'input',
    (e) => {
      const t = e.target as HTMLInputElement | null;
      if (e.isTrusted && t instanceof HTMLInputElement && (t.type === 'text' || t.type === 'password' || t.type === '')) {
        userTouched = true;
        log.debug('user edits credentials field, stand down');
      }
    },
    { capture: true },
  );

  window.addEventListener(
    'click',
    (e) => {
      const t = e.target as HTMLElement | null;
      if (e.isTrusted && t?.closest?.('button')) {
        userClicked = true;
        log.debug('user clicks a button, extend stands down from clicking');
      }
    },
    { capture: true },
  );

  const countErrors = (): number =>
    document.querySelectorAll(
      '.ant-message-error, .ant-message-notice-error, .ant-alert-error, .ant-form-item-explain-error',
    ).length;

  const readErrorTexts = (): string[] => {
    const out: string[] = [];
    document
      .querySelectorAll<HTMLElement>(
        '.ant-message-error, .ant-message-notice-error, .ant-alert-error, .ant-form-item-explain-error',
      )
      .forEach((n) => {
        const t = (n.textContent || '').trim();
        if (t) {
          out.push(t);
        }
      });
    return out;
  };

  const looksLikeMissingInput = (texts: string[]): boolean =>
    texts.some((t) => /请输入密码|密码不能为空|请输入用户名|用户名不能为空|不能为空|is required|required/i.test(t));

  /** 读回 iframe 内密码框当前值（提交前回读用） */
  const readPasswordValue = (): string | null => {
    for (const iframe of document.querySelectorAll<HTMLIFrameElement>('iframe')) {
      try {
        const p = iframe.contentDocument?.querySelector<HTMLInputElement>('input[type="password"]');
        if (p) {
          return p.value;
        }
      } catch {
        // 跨域 iframe 读不到
      }
    }
    return null;
  };

  const fillAll = (force = false): boolean => {
    const uOk = fillUsername(force);
    const pOk = fillPasswordInIframes(force);
    checkAgreement();
    return uOk && pOk;
  };

  timer = window.setInterval(attempt, 800);

  function attempt(): void {
    if (takenOver()) {
      stop('user-takeover');
      return;
    }
    if (!credentials) {
      stop('no-credentials');
      return;
    }
    if (Date.now() > deadline) {
      stop('deadline');
      return;
    }
    if (posts >= 4) {
      stop('max-posts');
      return;
    }
    if (errorSeen >= 2) {
      stop('server-rejected-twice');
      return;
    }
    if (clickPending) {
      return;
    }
    const submit = findSubmit();
    if (!submit) {
      if ((posts > 0 || userClicked) && ++absentStreak >= 2) {
        report('submit-gone', { posts, userClicked });
        stop('submit-gone');
      }
      return;
    }
    absentStreak = 0;
    if (posts === 0 && Date.now() - startedAt < MIN_SETTLE_MS) {
      return;
    }
    detectUserEdit(
      document.querySelector<HTMLInputElement>('input[placeholder="请输入用户名"]') ||
        document.querySelector<HTMLInputElement>('input[type="text"]'),
      credentials.username,
    );
    if (takenOver()) {
      stop('user-takeover');
      return;
    }
    const now = Date.now();
    if (lastClickAt) {
      // 观察期：检测服务端拒绝反馈（错误提示出现）
      if (now - lastClickAt < 3500) {
        if (!errorFlagged && countErrors() > errorsAtLastClick) {
          errorFlagged = true;
          //   所以第二条判据才是真机那种形态的判据。
          const stillFilled = readPasswordValue() === credentials.password;
          const missingInput = looksLikeMissingInput(readErrorTexts());
          if (stillFilled || missingInput) {
            validationRetries++;
            report('validation-error', { validationRetries, posts, stillFilled, missingInput });
            log.debug('client-side validation says value missing', { validationRetries, stillFilled, missingInput });
            fillAll(true);
            if (validationRetries >= 3) {
              stop('validation-retries');
              return;
            }
          } else {
            errorSeen++;
            report('rejected', { errorSeen, posts, userClicked });
            log.debug('submit rejected by server', { errorSeen });
            if (errorSeen >= 2) {
              stop('server-rejected-twice');
              return;
            }
          }
        }
        return; // 点击观察期：给登录请求时间，避免连点
      }
      errorFlagged = false; // 观察期结束
    }
    if ((submit as HTMLButtonElement).disabled) {
      return; // 表单校验未过（按钮禁用），等待
    }
    const fillOk = fillAll();
    if (lastFillOk !== fillOk) {
      lastFillOk = fillOk;
      report('fill-state', { ok: fillOk });
    }
    if (!fillOk) {
      return; // ★ 未消耗试次：本轮什么都没交付出去
    }
    clickPending = true;
    window.setTimeout(() => {
      clickPending = false;
      if (takenOver()) {
        return; // 点击落地前用户已接管（改写了凭据）
      }
      if (!fillAll(true)) {
        report('click-aborted', { posts, reason: 'fields-reset' });
        return;
      }
      const btn = findSubmit();
      const u =
        document.querySelector<HTMLInputElement>('input[placeholder="请输入用户名"]') ||
        document.querySelector<HTMLInputElement>('input[type="text"]');
      if (!btn || !u || u.value !== credentials!.username || readPasswordValue() !== credentials!.password) {
        report('click-aborted', { posts, reason: 'readback-mismatch' });
        return;
      }
      if (userClicked) {
        stop('user-takeover'); // 用户在挂起窗口内点了按钮 → 让位
        return;
      }
      if ((btn as HTMLButtonElement).disabled) {
        report('click-aborted', { posts, reason: 'button-disabled' });
        return; // 按钮此刻不可用（校验未过）→ 放弃本轮，**不消耗试次**
      }
      // ★ 记账点：只有走到这里才是"一次真正送达的提交"
      posts++;
      lastClickAt = Date.now();
      errorFlagged = false;
      errorsAtLastClick = countErrors();
      report('click', { posts, btnText: (btn.textContent || '').trim().slice(0, 12) });
      btn.click();
    }, 500);
  }

  attempt();

  // 不等 800ms 轮询——压缩「表单可见但未填完」的窗口
  let pending = 0;
  const scheduleAttempt = (): void => {
    if (pending) {
      return;
    }
    pending = window.setTimeout(() => {
      pending = 0;
      attempt();
    }, 100);
  };
  const observer = new MutationObserver(scheduleAttempt);
  observer.observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener('load', scheduleAttempt, true); // iframe srcdoc 文档加载完成
}

function runIframeFlow(): void {
  if (!credentials) {
    return;
  }
  const field =
    document.querySelector<HTMLInputElement>('input[type="password"]') ||
    document.querySelector<HTMLInputElement>('input[placeholder*="密码"]') ||
    document.querySelector<HTMLInputElement>('input[placeholder*="password"]');
  if (field) {
    setValue(field, credentials.password, window);
  }
}

function start(): void {
  if (!credentials) {
    return;
  }
  if (isTopFrame()) {
    runTopFrameFlow();
  } else {
    runIframeFlow();
  }
}

function originMatters(): boolean {
  try {
    return window.location.origin === window.top!.location.origin;
  } catch {
    return false;
  }
}

async function requestCredentials(attempt = 0): Promise<void> {
  if (credentials) {
    return;
  }
  const BACKOFF_MS = [120, 250, 400, 700, 1200, 1800, 2600, 3000];
  try {
    const res = await chrome.runtime.sendMessage({ type: CONTENT_MESSAGE.autoLoginRequest });
    if (res && typeof res === 'object' && typeof res.username === 'string' && typeof res.password === 'string') {
      credentials = { username: res.username, password: res.password };
      log.debug('background 交付待登录凭证，开始自动填表');
      start();
      return;
    }
    //
    //   而且 9 条消息会持续唤醒 MV3 的 SW，让它不肯休眠。
    if (res && typeof res === 'object' && (res as { retry?: unknown }).retry === false) {
      log.debug(
        'background 判定本页签不会有待登录凭据（%s），停止索取',
        String((res as { reason?: unknown }).reason ?? 'unknown'),
      );
      return;
    }
  } catch {
    // 是同一件事：现在还没有凭据，过一会儿可能就有了。
  }
  if (attempt < BACKOFF_MS.length) {
    window.setTimeout(() => void requestCredentials(attempt + 1), BACKOFF_MS[attempt]);
  }
}

chrome.runtime.onMessage.addListener((msg: unknown) => {
  if (
    msg &&
    typeof msg === 'object' &&
    (msg as { type?: string }).type === CONTENT_MESSAGE.autoLogin &&
    typeof (msg as { username?: string }).username === 'string' &&
    typeof (msg as { password?: string }).password === 'string'
  ) {
    credentials = {
      username: (msg as { username: string }).username,
      password: (msg as { password: string }).password,
    };
    start();
  }
});

if (originMatters()) {
  void requestCredentials();
}