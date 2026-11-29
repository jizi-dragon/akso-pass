// 日志强制打码

// 打码占位符
export const REDACTED = '«已打码»';

// 打码规则（顺序有意义）
const RULES: Array<{ name: string; re: RegExp; to: string }> = [
  {
    name: '引号值',
    re: new RegExp(
      String.raw`\b(password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key` +
        String.raw`|private[_-]?key|fernet[_-]?key|client[_-]?secret|encKey|plain|code|otp)` +
        String.raw`\b(["']?\s*[:=]\s*)(["'])(.{1,}?)\3`,
      'gi',
    ),
    to: `$1$2$3${REDACTED}$3`,
  },
  //      **看起来生效了、其实没打干净**，比完全没生效更危险。
  //      日后改 ① 会被 ② 静默接管，而没人知道是哪条在起作用。
  {
    name: '键值对',
    re: new RegExp(
      String.raw`\b(password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key` +
        String.raw`|private[_-]?key|fernet[_-]?key|client[_-]?secret|encKey|plain|code|otp)` +
        String.raw`\b(\s*[:=]\s*)([^\s,;'"]+)`,
      'gi',
    ),
    to: `$1$2${REDACTED}`,
  },
  {
    name: 'Authorization',
    re: /\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi,
    to: `$1 ${REDACTED}`,
  },
  {
    name: 'URL 查询串',
    re: /([?&](?:token|code|password|pwd|key|secret|device_code|user_code)=)[^&\s"']+/gi,
    to: `$1${REDACTED}`,
  },
  { name: 'Fernet 密钥', re: /\b[A-Za-z0-9_-]{43}=/g, to: REDACTED },
  //    ★ 这条**宁可过度**：它也打掉不含凭据的 id。
  //      取舍理由 —— 打掉一个 id 只是"这条日志稍难读"，
  //      漏掉一个令牌是"真实口令泄露"。代价不对称，所以选宽的那边。
  { name: '长十六进制串', re: /\b[0-9a-fA-F]{32,}\b/g, to: REDACTED },
  { name: '裸 JWT', re: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g, to: REDACTED },
];

export function redact(input: string): string {
  if (!input) return input;
  let out = input;
  for (const rule of RULES) {
    rule.re.lastIndex = 0; // 带 g 的正则是有状态的，复用前必须复位
    out = out.replace(rule.re, rule.to);
  }
  return out;
}

export const REDACTION_RULES = RULES.map((r) => r.name);

const SENSITIVE_KEYS = [
  'password', 'passwd', 'pwd', 'secret', 'token', 'credential', 'credentials',
  'apikey', 'api_key', 'accesskey', 'access_key', 'privatekey', 'private_key',
  'fernet', 'encryptionseed', 'cryptoseed', 'plain', 'otp', 'authorization',
];

function isSensitiveKey(key: string): boolean {
  const k = key.toLowerCase();
  return SENSITIVE_KEYS.some((s) => k.includes(s));
}

export function redactDetail(value: unknown, seen = new WeakSet<object>()): unknown {
  try {
    if (typeof value === 'string') return redact(value);
    if (value === null || value === undefined) return value;
    if (typeof value === 'number' || typeof value === 'boolean') return value;
    if (typeof value === 'bigint') return `${value.toString()}n`;
    if (typeof value === 'symbol') return value.toString();
    if (typeof value === 'function') return '[function]';
    if (value instanceof Error) return `${value.name}: ${redact(value.message)}`;

    if (typeof value === 'object') {
      if (seen.has(value)) return '[circular]';
      seen.add(value);
      if (Array.isArray(value)) {
        return value.map((v) => redactDetail(v, seen));
      }
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        out[k] = isSensitiveKey(k) ? REDACTED : redactDetail(v, seen);
      }
      return out;
    }
    return String(value);
  } catch {
    // 最后一道：宁可给个粗描述，也**绝不能**抛
    return '[unredactable]';
  }
}
