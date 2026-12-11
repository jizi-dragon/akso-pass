// 日志唯一出口与打码

import { redact } from './redact';

//
export { redact, redactDetail, REDACTED, REDACTION_RULES } from './redact';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LEVEL_ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const CONSOLE_METHOD: Record<LogLevel, 'debug' | 'info' | 'warn' | 'error'> = {
  debug: 'debug',
  info: 'info',
  warn: 'warn',
  error: 'error',
};

/** 一条已经打码过的日志记录。 */
export interface LogRecord {
  /** 毫秒时间戳 */
  t: number;
  level: LogLevel;
  ns: string;
  /** **已经打码**的消息文本 */
  msg: string;
}

// 日志命名空间前缀
export const NS_PREFIX = 'ql';

declare global {
  // eslint-disable-next-line no-var
  var __qlLogLevel: LogLevel | undefined;
}

// 设置日志级别
export function setLogLevel(level: LogLevel): void {
  globalThis.__qlLogLevel = level;
}

export function getLogLevel(): LogLevel {
  return globalThis.__qlLogLevel ?? 'info';
}

// 读当前日志级别
function levelNow(): LogLevel {
  return globalThis.__qlLogLevel ?? 'info';
}

// 判断该级别是否输出
export function shouldLog(level: LogLevel): boolean {
  return LEVEL_ORDER[level] >= LEVEL_ORDER[levelNow()];
}

// 现场证据环容量
const RING_SIZE = 200;
const ring: LogRecord[] = [];
let ringCursor = 0;

export function drain(): LogRecord[] {
  return ring.slice(ringCursor).concat(ring.slice(0, ringCursor));
}

// 只读快照（按时间顺序）。**不清空**证据环 —— 个人中心的「日志信息」用它，
// 不能因为它看过一次就把「导出诊断」的证据吃掉。
export function peek(): LogRecord[] {
  return ring.slice(ringCursor).concat(ring.slice(0, ringCursor));
}

export function clearBuffer(): void {
  ring.length = 0;
  ringCursor = 0;
}

// 把任意值转成可读字符串
function stringify(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value instanceof Error) return `${value.name}: ${value.message}`;
  if (value === undefined) return 'undefined';
  if (value === null) return 'null';
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value);
  }
  if (typeof value === 'function') return '[function]';
  if (typeof value === 'symbol') return value.toString();
  try {
    const seen = new WeakSet<object>();
    return JSON.stringify(value, (_k, v: unknown) => {
      if (typeof v === 'object' && v !== null) {
        if (seen.has(v)) return '[circular]';
        seen.add(v);
      }
      if (typeof v === 'bigint') return `${v.toString()}n`;
      return v;
    }) ?? String(value);
  } catch {
    // 最后一道：宁可给个粗描述，也**绝不能**抛
    return '[unserializable]';
  }
}

// 做 console 风格占位符替换
function interpolate(fmt: string, rest: unknown[]): string {
  let i = 0;
  const substituted = fmt.replace(/%[sdifjoOc%]/g, (token) => {
    if (token === '%%') return '%';
    if (i >= rest.length) return token; // 参数不够，原样保留（console 也是这个行为）
    return stringify(rest[i++]);
  });
  const extra = rest.slice(i).map(stringify);
  return [substituted, ...extra].join(' ');
}

// 把日志参数拼成打码文本
export function formatArgs(args: unknown[]): string {
  if (args.length === 0) return '';
  const [first, ...rest] = args;
  const text = typeof first === 'string' ? interpolate(first, rest) : args.map(stringify).join(' ');
  return redact(text);
}

// 可选外部日志 sink
let sink: ((r: LogRecord) => void) | null = null;

export function setSink(fn: ((r: LogRecord) => void) | null): void {
  sink = fn;
}

function log(level: LogLevel, ns: string, args: unknown[]): void {
  if (!shouldLog(level)) return;

  const msg = formatArgs(args);
  const record: LogRecord = { t: Date.now(), level, ns, msg };

  // 环形缓冲（现场证据）
  const entry: LogRecord = record;
  if (ring.length < RING_SIZE) {
    ring.push(entry);
  } else {
    ring[ringCursor] = entry;
    ringCursor = (ringCursor + 1) % RING_SIZE;
  }

  if (sink) {
    try {
      sink(record);
    } catch {
      /* 刻意吞掉：日志通道的故障不该影响业务 */
    }
  }

  // console（主出口）
  // eslint-disable-next-line no-console -- 本模块是唯一允许直接调 console 的地方
  console[CONSOLE_METHOD[level]](`${record.ns} ${msg}`);
}

/** 一个绑定到某个模块名的 logger。 */
export interface Logger {
  debug(...args: unknown[]): void;
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
}

// 把落盘历史放回内存环
export function restoreToRing(records: readonly LogRecord[]): number {
  const usable = records.filter(
    (r) => r && typeof r.msg === 'string' && typeof r.t === 'number',
  );
  if (!usable.length) return 0;
  const keep = usable.slice(-RING_SIZE);
  for (const r of keep) {
    const entry: LogRecord = { t: r.t, level: r.level, ns: r.ns, msg: r.msg };
    if (ring.length < RING_SIZE) {
      ring.push(entry);
    } else {
      ring[ringCursor] = entry;
      ringCursor = (ringCursor + 1) % RING_SIZE;
    }
  }
  return keep.length;
}

// 取一个 logger
export function getLogger(name: string): Logger {
  const ns = `${NS_PREFIX}:${name}`;
  return {
    debug: (...a: unknown[]) => log('debug', ns, a),
    info: (...a: unknown[]) => log('info', ns, a),
    warn: (...a: unknown[]) => log('warn', ns, a),
    error: (...a: unknown[]) => log('error', ns, a),
  };
}

//
// ★★ 为什么需要它（v3.19）：
//
//   （诊断包由 SW 的 `ql.diag` 产）。
//
//     不是"忘了加"，而是**加了也看不到** ⇒ 于是没人加。
//       机制只接到了 SW 这一端，另外两个环境从来没接上。
//
//
//   （日志是最底层的工具，不该知道业务消息契约）。注入一个

// 日志转发目标
let forwarder: ((rec: LogRecord) => void) | null = null;

// 装上跨环境转发器
export function setForwarder(fn: ((rec: LogRecord) => void) | null): void {
  forwarder = fn;
}

// 取会转发到 SW 的 logger
export function getForwardingLogger(name: string): Logger {
  // 按级别包装日志函数
  const wrap = (level: LogLevel) => (...a: unknown[]) => {
    const ns = `${NS_PREFIX}:${name}`;
    // 先按本环境规则产出（打码 + 级别过滤都在 log() 里）
    log(level, ns, a);
    // 再转发**已打码的文本**
    if (forwarder && shouldLog(level)) {
      try {
        forwarder({ t: Date.now(), level, ns, msg: redact(formatArgs(a)) });
      } catch {
        /* 转发失败不能影响业务，也不能再记一条日志（会放大） */
      }
    }
  };
  return {
    debug: wrap('debug'),
    info: wrap('info'),
    warn: wrap('warn'),
    error: wrap('error'),
  };
}
