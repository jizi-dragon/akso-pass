// 浏览器侧的一键更新落盘层：只接受用户通过文件选择器指定的解压安装目录。
// 先确认它确实承载当前运行的扩展，再替换文件；不调用任何外部解压/提权程序。

import { sha256Hex } from '../../shared/update-logic';
import { safeZipPath } from '../../shared/zip';

const DB_NAME = 'akso-pass-updater';
const STORE_NAME = 'directory-handles';
const INSTALL_DIR_KEY = 'install-directory';
const UPDATE_DIRECTORY_HINT = '请选择解压后在 Chrome 扩展管理页加载的 Akso Pass 文件夹（根目录里能看到 manifest.json）。';

type PickerWindow = Window & {
  showDirectoryPicker?: (options?: { id?: string; mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
};
type PermissionCapable = FileSystemDirectoryHandle & {
  queryPermission?: (descriptor: { mode: 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (descriptor: { mode: 'readwrite' }) => Promise<PermissionState>;
};

function openHandleDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('无法打开目录记忆库'));
  });
}

async function readStoredHandle(): Promise<FileSystemDirectoryHandle | null> {
  try {
    const db = await openHandleDb();
    try {
      return await new Promise<FileSystemDirectoryHandle | null>((resolve, reject) => {
        const request = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(INSTALL_DIR_KEY);
        request.onsuccess = () => {
          const value = request.result as FileSystemDirectoryHandle | undefined;
          resolve(value && typeof value.getFileHandle === 'function' ? value : null);
        };
        request.onerror = () => reject(request.error ?? new Error('读取目录句柄失败'));
      });
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export async function rememberDirectory(handle: FileSystemDirectoryHandle): Promise<void> {
  const db = await openHandleDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(handle, INSTALL_DIR_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('保存目录句柄失败'));
      tx.onabort = () => reject(tx.error ?? new Error('保存目录句柄被中止'));
    });
  } finally {
    db.close();
  }
}

export async function forgetDirectory(): Promise<void> {
  const db = await openHandleDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(INSTALL_DIR_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('清除目录句柄失败'));
    });
  } finally {
    db.close();
  }
}

export async function loadRememberedDirectory(): Promise<FileSystemDirectoryHandle | null> {
  return readStoredHandle();
}

/** request 只能在 click 等用户手势里调用；页面刷新后浏览器通常会要求重新确认一次。 */
export async function ensureDirectoryPermission(
  handle: FileSystemDirectoryHandle,
  request: boolean,
): Promise<boolean> {
  const capable = handle as PermissionCapable;
  try {
    if (typeof capable.queryPermission !== 'function') return true;
    if ((await capable.queryPermission({ mode: 'readwrite' })) === 'granted') return true;
    if (!request || typeof capable.requestPermission !== 'function') return false;
    return (await capable.requestPermission({ mode: 'readwrite' })) === 'granted';
  } catch {
    return false;
  }
}

/** 必须在用户点击的同步调用链里最先调用（不要等网络请求之后）。AbortError 返回 null。 */
export async function pickInstallDirectory(): Promise<FileSystemDirectoryHandle | null> {
  const picker = (window as PickerWindow).showDirectoryPicker;
  if (typeof picker !== 'function') {
    throw new Error('当前浏览器不支持目录选择（需要 Chrome 110+）；请前往下载页手动更新。');
  }
  try {
    return await picker.call(window, { id: 'akso-pass-install-dir', mode: 'readwrite' });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return null;
    throw new Error(`选择安装目录失败：${e instanceof Error ? e.message : String(e)}。${UPDATE_DIRECTORY_HINT}`);
  }
}

async function readRuntimeBytes(path: string): Promise<Uint8Array> {
  const response = await fetch(chrome.runtime.getURL(path));
  if (!response.ok) throw new Error(`无法读取当前扩展文件 ${path}`);
  return new Uint8Array(await response.arrayBuffer());
}

async function readDirectoryBytes(handle: FileSystemDirectoryHandle, path: string): Promise<Uint8Array> {
  const file = await (await handle.getFileHandle(path)).getFile();
  return new Uint8Array(await file.arrayBuffer());
}

/** 两个核心文件与当前运行包逐字节一致，才认为选中的是“当前这套扩展”的安装目录。 */
export async function assertDirectoryMatchesRuntime(handle: FileSystemDirectoryHandle): Promise<void> {
  try {
    const [pickedManifest, pickedBackground, runningManifest, runningBackground] = await Promise.all([
      readDirectoryBytes(handle, 'manifest.json'),
      readDirectoryBytes(handle, 'background.js'),
      readRuntimeBytes('manifest.json'),
      readRuntimeBytes('background.js'),
    ]);
    const [pickedManifestHash, pickedBackgroundHash, runningManifestHash, runningBackgroundHash] = await Promise.all([
      sha256Hex(pickedManifest),
      sha256Hex(pickedBackground),
      sha256Hex(runningManifest),
      sha256Hex(runningBackground),
    ]);
    if (pickedManifestHash !== runningManifestHash || pickedBackgroundHash !== runningBackgroundHash) {
      throw new Error(
        '所选文件夹不是当前正在运行的 Akso Pass，或与当前版本不一致；目录里没有匹配的 manifest.json / background.js。'
        + UPDATE_DIRECTORY_HINT,
      );
    }
  } catch (e) {
    if (e instanceof Error && e.message.includes('所选文件夹不是')) throw e;
    throw new Error(`无法核对所选文件夹：它不是可读取的 Akso Pass 安装目录。${UPDATE_DIRECTORY_HINT}`);
  }
}

function readEntriesBatch(reader: DirectoryReader): Promise<FileSystemEntry[]> {
  return new Promise((resolve, reject) => {
    reader.readEntries((entries) => resolve(entries as FileSystemEntry[]), (error) => reject(error));
  });
}

async function walkDirectory(entry: DirectoryEntry, prefix: string, files: string[]): Promise<void> {
  const reader = entry.createReader();
  for (;;) {
    const batch = await readEntriesBatch(reader);
    if (!batch.length) break;
    for (const child of batch) {
      const path = `${prefix}${child.name}`;
      if (child.isFile) files.push(path);
      else if (child.isDirectory) await walkDirectory(child as DirectoryEntry, `${path}/`, files);
    }
  }
}

/** 当前运行包内的旧文件清单（用于清理新包已不包含的旧文件）。 */
export async function listRuntimeFiles(): Promise<string[]> {
  const runtime = chrome.runtime as unknown as {
    getPackageDirectoryEntry?: (callback: (entry: DirectoryEntry) => void) => void;
  };
  if (typeof runtime.getPackageDirectoryEntry !== 'function') {
    throw new Error('当前浏览器无法读取扩展文件清单，不能安全清理旧文件');
  }
  const root = await new Promise<DirectoryEntry>((resolve, reject) => {
    try {
      runtime.getPackageDirectoryEntry!((entry) => {
        if (chrome.runtime.lastError || !entry) {
          reject(new Error(chrome.runtime.lastError?.message ?? '浏览器返回空文件清单'));
          return;
        }
        resolve(entry as unknown as DirectoryEntry);
      });
    } catch (error) {
      reject(error);
    }
  }).catch((e) => { throw new Error(`读取当前扩展文件清单失败：${e instanceof Error ? e.message : String(e)}`); });
  const files: string[] = [];
  await walkDirectory(root, '', files);
  return files.sort();
}

async function getParentDirectory(
  root: FileSystemDirectoryHandle,
  parts: string[],
  create: boolean,
): Promise<FileSystemDirectoryHandle> {
  let dir = root;
  for (const part of parts) {
    dir = await dir.getDirectoryHandle(part, { create });
  }
  return dir;
}

async function writeDirectoryFile(
  root: FileSystemDirectoryHandle,
  path: string,
  data: Uint8Array,
): Promise<void> {
  const parts = safeZipPath(path).split('/');
  const name = parts.pop()!;
  const dir = await getParentDirectory(root, parts, true);
  const file = await dir.getFileHandle(name, { create: true });
  const writable = await file.createWritable();
  try {
    await writable.write(new Blob([data as unknown as BlobPart]));
    await writable.close();
  } catch (e) {
    try { await writable.abort(); } catch { /* 写入已失败，保留原始错误 */ }
    throw e;
  }
}

async function removeDirectoryFile(root: FileSystemDirectoryHandle, path: string): Promise<void> {
  const parts = safeZipPath(path).split('/');
  const name = parts.pop()!;
  try {
    const dir = await getParentDirectory(root, parts, false);
    await dir.removeEntry(name);
  } catch (e) {
    if (e instanceof DOMException && e.name === 'NotFoundError') return;
    throw e;
  }
}

/**
 * 全量替换文件。先写新内容，再移除不再存在的旧文件，最后写 manifest.json 与 background.js；
 * 这样写到一半失败时，磁盘上的原后台入口仍保持完整，不会留下半个无法启动的扩展。
 */
export async function applyUpdateFiles(
  handle: FileSystemDirectoryHandle,
  files: Map<string, Uint8Array>,
  oldFiles: string[],
  onProgress?: (done: number, total: number) => void,
): Promise<{ written: number; removed: number }> {
  const lastWrites = new Set(['manifest.json', 'background.js']);
  for (const path of files.keys()) safeZipPath(path);
  const ordered = [...files.entries()].filter(([path]) => !lastWrites.has(path)).sort(([a], [b]) => a.localeCompare(b));
  const newPaths = new Set(files.keys());
  const obsolete = [...new Set(oldFiles)].filter((path) => !newPaths.has(path) && !lastWrites.has(path)).sort();
  const total = ordered.length + obsolete.length + 2;
  let done = 0;
  onProgress?.(done, total);
  for (const [path, data] of ordered) {
    await writeDirectoryFile(handle, path, data);
    done += 1;
    onProgress?.(done, total);
  }
  for (const path of obsolete) {
    await removeDirectoryFile(handle, path);
    done += 1;
    onProgress?.(done, total);
  }
  for (const path of ['manifest.json', 'background.js']) {
    const data = files.get(path);
    if (!data) throw new Error(`更新包缺少 ${path}`);
    await writeDirectoryFile(handle, path, data);
    done += 1;
    onProgress?.(done, total);
  }
  return { written: files.size, removed: obsolete.length };
}
