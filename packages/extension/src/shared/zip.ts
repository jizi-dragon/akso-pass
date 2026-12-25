// 最小 ZIP 写入器

export interface ZipEntry {
  name: string;
  data: Uint8Array;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i += 1) {
    crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export const ZIP_MAX_ENTRIES = 2000;
export const ZIP_MAX_ENTRY_BYTES = 32 * 1024 * 1024;
export const ZIP_MAX_TOTAL_BYTES = 64 * 1024 * 1024;

/** 校验并规范化包内路径；拒绝绝对路径、盘符、反斜杠与任何 `..`/空段。 */
export function safeZipPath(name: string): string {
  if (!name || name.includes('\0') || name.includes('\\') || name.startsWith('/') || /^[A-Za-z]:/.test(name)) {
    throw new Error(`压缩包包含不安全的路径：${name}`);
  }
  const segments = name.endsWith('/') ? name.slice(0, -1).split('/') : name.split('/');
  if (segments.some((part) => !part || part === '.' || part === '..')) {
    throw new Error(`压缩包包含不安全的路径：${name}`);
  }
  return segments.join('/');
}

async function inflateRaw(data: Uint8Array, expectedBytes: number): Promise<Uint8Array> {
  const stream = new Blob([data as unknown as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const buffer = await new Response(stream).arrayBuffer();
  if (buffer.byteLength !== expectedBytes) {
    throw new Error('压缩包解压后的大小与目录记录不一致');
  }
  return new Uint8Array(buffer);
}

/**
 * 读取云端更新 ZIP（仅支持单卷、store/deflate、非 ZIP64）。
 * 这是会直接落到用户安装目录的入口：先验路径、大小、CRC，再由上层验哈希和包身份。
 */
export async function readZip(input: Uint8Array): Promise<Map<string, Uint8Array>> {
  if (input.byteLength < 22) throw new Error('更新包不是有效的 ZIP 文件');
  const view = new DataView(input.buffer, input.byteOffset, input.byteLength);
  let end = -1;
  const earliest = Math.max(0, input.byteLength - 22 - 0xffff);
  for (let p = input.byteLength - 22; p >= earliest; p -= 1) {
    if (view.getUint32(p, true) === 0x06054b50) {
      end = p;
      break;
    }
  }
  if (end < 0) throw new Error('更新包缺少 ZIP 目录记录');
  const disk = view.getUint16(end + 4, true);
  const centralDisk = view.getUint16(end + 6, true);
  const diskEntries = view.getUint16(end + 8, true);
  const totalEntries = view.getUint16(end + 10, true);
  const centralSize = view.getUint32(end + 12, true);
  const centralOffset = view.getUint32(end + 16, true);
  if (disk !== 0 || centralDisk !== 0 || diskEntries !== totalEntries) {
    throw new Error('更新包为多卷 ZIP，暂不支持');
  }
  if (totalEntries === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff) {
    throw new Error('更新包使用了不支持的 ZIP64 格式');
  }
  if (totalEntries === 0 || totalEntries > ZIP_MAX_ENTRIES) {
    throw new Error('更新包内文件数量异常');
  }
  if (centralOffset + centralSize > end) throw new Error('更新包目录越界');

  const files = new Map<string, Uint8Array>();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let totalBytes = 0;
  let cursor = centralOffset;
  for (let i = 0; i < totalEntries; i += 1) {
    if (cursor + 46 > end || view.getUint32(cursor, true) !== 0x02014b50) {
      throw new Error('更新包目录条目损坏');
    }
    const flags = view.getUint16(cursor + 8, true);
    const method = view.getUint16(cursor + 10, true);
    const crc = view.getUint32(cursor + 16, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    if (flags & 0x1) throw new Error('更新包包含加密条目');
    if (method !== 0 && method !== 8) throw new Error(`更新包使用了不支持的压缩方式 (${method})`);
    if (cursor + 46 + nameLength + extraLength + commentLength > end) throw new Error('更新包目录条目越界');
    const rawName = decoder.decode(input.subarray(cursor + 46, cursor + 46 + nameLength));
    const name = safeZipPath(rawName);
    cursor += 46 + nameLength + extraLength + commentLength;

    const isDirectory = rawName.endsWith('/');
    if (uncompressedSize > ZIP_MAX_ENTRY_BYTES || compressedSize > ZIP_MAX_ENTRY_BYTES) {
      throw new Error(`更新包条目过大：${name}`);
    }
    if (isDirectory) {
      if (uncompressedSize !== 0) throw new Error('更新包目录条目异常');
      continue;
    }
    totalBytes += uncompressedSize;
    if (totalBytes > ZIP_MAX_TOTAL_BYTES) throw new Error('更新包解压后总大小过大');
    if (files.has(name)) throw new Error(`更新包存在重名文件：${name}`);
    if (localOffset + 30 > centralOffset || view.getUint32(localOffset, true) !== 0x04034b50) {
      throw new Error(`更新包本地文件头损坏：${name}`);
    }
    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    if (dataStart + compressedSize > centralOffset) throw new Error(`更新包条目数据越界：${name}`);
    const compressed = input.subarray(dataStart, dataStart + compressedSize);
    let bytes: Uint8Array;
    if (method === 0) {
      if (compressedSize !== uncompressedSize) throw new Error(`更新包条目大小不一致：${name}`);
      bytes = compressed.slice();
    } else {
      try {
        bytes = await inflateRaw(compressed, uncompressedSize);
      } catch (e) {
        throw new Error(`更新包解压失败（${name}）：${e instanceof Error ? e.message : String(e)}`);
      }
    }
    if (bytes.byteLength !== uncompressedSize || crc32(bytes) !== crc) {
      throw new Error(`更新包 CRC 校验失败：${name}`);
    }
    files.set(name, bytes);
  }
  if (cursor !== centralOffset + centralSize) throw new Error('更新包目录长度不一致');
  return files;
}

function dosStamp(d: Date): { time: number; date: number } {
  const year = Math.max(1980, d.getFullYear());
  const date = ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  return { time, date };
}

export function createZip(entries: ZipEntry[]): Blob {
  const encoder = new TextEncoder();
  const { time, date } = dosStamp(new Date());
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const name = encoder.encode(entry.name);
    const crc = crc32(entry.data);

    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true); // 解压所需版本
    lv.setUint16(6, 0x0800, true); // UTF-8 文件名
    lv.setUint16(8, 0, true); // store
    lv.setUint16(10, time, true);
    lv.setUint16(12, date, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, entry.data.length, true);
    lv.setUint32(22, entry.data.length, true);
    lv.setUint16(26, name.length, true);
    lv.setUint16(28, 0, true);
    local.set(name, 30);
    locals.push(local, entry.data);

    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, time, true);
    cv.setUint16(14, date, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, entry.data.length, true);
    cv.setUint32(24, entry.data.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint16(30, 0, true); // extra
    cv.setUint16(32, 0, true); // comment
    cv.setUint16(34, 0, true); // disk
    cv.setUint16(36, 0, true); // internal attrs
    cv.setUint32(38, 0, true); // external attrs
    cv.setUint32(42, offset, true);
    central.set(name, 46);
    centrals.push(central);

    offset += local.length + entry.data.length;
  }

  const centralSize = centrals.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  // ZIP 三段字节拼接
  const parts = [...locals, ...centrals, end] as unknown as BlobPart[];
  return new Blob(parts, { type: 'application/zip' });
}
