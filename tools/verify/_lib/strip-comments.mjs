// 字符串感知的注释剥离器

// 把注释换成空格（保留行号）
export function stripComments(src) {
  let out = '';
  let i = 0;
  const n = src.length;
  // 当前字符串定界符
  let quote = null;

  while (i < n) {
    const c = src[i];
    const d = i + 1 < n ? src[i + 1] : '';

    if (quote) {
      // ── 在字符串/模板串里：只找它的收尾
      if (c === '\\') {
        // 转义：连同下一个字符一起原样保留（`\'` 不该结束字符串）
        out += c + d;
        i += 2;
        continue;
      }
      if (c === quote) {
        quote = null;
      }
      out += c;
      i += 1;
      continue;
    }

    // ── 不在字符串里
    if (c === '/' && d === '/') {
      // 行注释：吃到行尾（保留换行本身）
      while (i < n && src[i] !== '\n') {
        out += ' ';
        i += 1;
      }
      continue;
    }
    if (c === '/' && d === '*') {
      out += '  ';
      i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) {
        out += src[i] === '\n' ? '\n' : ' ';
        i += 1;
      }
      if (i < n) {
        out += '  ';
        i += 2;
      }
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      quote = c;
      out += c;
      i += 1;
      continue;
    }
    out += c;
    i += 1;
  }
  return out;
}
