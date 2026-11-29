// 字段名 snake_case 转换

// 字段名长度上限
export const SNAKE_MAX_LEN = 60;
// 字段名长度下限
export const SNAKE_MIN_LEN = 3;

// 不拆分保留的缩写集合
const KEEP_AS_IS = new Set([
  'gmp', 'sop', 'qa', 'qc', 'api', 'ui', 'ux', 'id', 'url', 'uri', 'http', 'https',
  'json', 'xml', 'sql', 'csv', 'pdf', 'html', 'css', 'js', 'ts', 'ip', 'os', 'db',
  'capa', 'dms', 'tms', 'erp', 'mes', 'lims', 'bom', 'sku', 'kpi', 'sla', 'rbac',
]);

// 把翻译文本转成 snake_case
export function toSnakeCase(text: string): string {
  if (!text || typeof text !== 'string') {
    return text;
  }
  const trimmed = text.trim();

  if (trimmed.includes('\n')) {
    return trimmed;
  }

  let result = trimmed
    .toLowerCase()
    // 3. 括号内容 → 独立词
    .replace(/\s*\(([^)]*)\)/g, (_m, inner: string) => `_${inner.trim()}`)
    // 4. 连字符/斜杠/点 → 下划线
    .replace(/[-/.]/g, '_')
    // 5. 空白 → 下划线
    .replace(/\s+/g, '_')
    // 6. 只留字母数字下划线
    .replace(/[^a-z0-9_]/g, '')
    // 7. 合并 / 去首尾
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');

  //   并保证将来若加入分词逻辑时这些词不会被切碎。）
  result = result
    .split('_')
    .map((w) => (KEEP_AS_IS.has(w) ? w.toLowerCase() : w))
    .join('_');

  // 8. 超长按完整单词截断
  if (result.length > SNAKE_MAX_LEN) {
    const parts = result.split('_');
    let capped = '';
    for (const part of parts) {
      const candidate = capped ? `${capped}_${part}` : part;
      if (candidate.length <= SNAKE_MAX_LEN) {
        capped = candidate;
      } else {
        break;
      }
    }
    // 单个词就超长（没有下划线可切）⇒ 只能硬截
    result = capped || result.substring(0, SNAKE_MAX_LEN);
  }

  // 过短或空 ⇒ 返回原文（宁可不转，也不要给用户一个空字段名）
  if (!result || result.length < SNAKE_MIN_LEN) {
    return trimmed;
  }
  return result;
}

// 汉字检测
export function containsChinese(text: string): boolean {
  return /[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/.test(text);
}

// 从站点地址推导显示名
export function deriveSiteNameFromHost(host: string): string {
  const raw = (host ?? '').trim().toLowerCase();
  if (!raw) {
    return '';
  }
  const noPort = raw.replace(/:\d+$/, '');
  const parts = noPort.split('.').filter(Boolean);
  if (parts.length === 0) {
    return raw;
  }
  if (parts.every((p) => /^\d+$/.test(p))) {
    return noPort;
  }
  if (parts[0] === 'www') {
    return parts[1] ?? parts[0];
  }
  return parts[0];
}

// 识别词典释义而非译文
export function looksLikeDictionaryEntry(text: string): boolean {
  if (/ \/ |\/ /.test(text)) {
    return true;
  }
  if (/\b(?:sth|sb)\b/i.test(text)) {
    return true;
  }
  return false;
}

// 校验译文是否有效
export function validateTranslation(translated: string, targetLang: string): string | null {
  if (!translated || !translated.trim()) {
    return '翻译引擎返回空结果，请稍后重试';
  }
  if (targetLang === 'en' || !targetLang) {
    if (containsChinese(translated)) {
      return '翻译失败：结果仍为中文，引擎未能正确识别源语言，请稍后重试或切换翻译引擎';
    }
  }
  return null;
}
