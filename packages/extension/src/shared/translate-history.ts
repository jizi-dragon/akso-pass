// 翻译历史（本地）
import { TRANSLATION_HISTORY_KEY, TRANSLATION_HISTORY_MAX } from './constants';

export interface TranslationHistoryEntry {
  id: string;
  /** Unix ms */
  at: number;
  original: string;
  translated: string;
  engine: string;
  target: string;
  /** 结果是否经过 snake_case 转换（历史里要看得出来） */
  naming: boolean;
}

type Area = chrome.storage.StorageArea;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

function normalizeOne(raw: unknown): TranslationHistoryEntry | null {
  if (!isRecord(raw)) return null;
  const original = typeof raw.original === 'string' ? raw.original : '';
  const translated = typeof raw.translated === 'string' ? raw.translated : '';
  if (!original || !translated) return null;
  const at = typeof raw.at === 'number' && Number.isFinite(raw.at) ? raw.at : Date.now();
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : `${at}-${Math.random().toString(36).slice(2, 8)}`,
    at,
    original,
    translated,
    engine: typeof raw.engine === 'string' ? raw.engine : 'unknown',
    target: typeof raw.target === 'string' ? raw.target : '',
    naming: raw.naming === true,
  };
}

export function normalizeTranslationHistory(raw: unknown): TranslationHistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map(normalizeOne)
    .filter((e): e is TranslationHistoryEntry => e !== null)
    .slice(0, TRANSLATION_HISTORY_MAX);
}

export async function loadTranslationHistory(area: Area = chrome.storage.session): Promise<TranslationHistoryEntry[]> {
  try {
    const got = await area.get(TRANSLATION_HISTORY_KEY);
    if (got[TRANSLATION_HISTORY_KEY] === undefined && area === chrome.storage.session) {
      const legacy = await chrome.storage.local.get(TRANSLATION_HISTORY_KEY);
      if (legacy[TRANSLATION_HISTORY_KEY] !== undefined) {
        const migrated = normalizeTranslationHistory(legacy[TRANSLATION_HISTORY_KEY]);
        await area.set({ [TRANSLATION_HISTORY_KEY]: migrated });
        await chrome.storage.local.remove(TRANSLATION_HISTORY_KEY).catch(() => undefined);
        return migrated;
      }
    }
    return normalizeTranslationHistory(got[TRANSLATION_HISTORY_KEY]);
  } catch {
    return [];
  }
}

// 翻译历史写入串行链
let writeChain: Promise<unknown> = Promise.resolve();

export function appendTranslationHistory(
  input: Omit<TranslationHistoryEntry, 'id' | 'at'>,
  area: Area = chrome.storage.session,
): Promise<TranslationHistoryEntry[]> {
  const run = writeChain.then(async () => {
    const list = await loadTranslationHistory(area);
    const entry: TranslationHistoryEntry = {
      ...input,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      at: Date.now(),
    };
    const next = [entry, ...list].slice(0, TRANSLATION_HISTORY_MAX);
    await area.set({ [TRANSLATION_HISTORY_KEY]: next });
    if (area === chrome.storage.session) {
      await chrome.storage.local.remove(TRANSLATION_HISTORY_KEY).catch(() => undefined);
    }
    return next;
  });
  writeChain = run.catch(() => undefined);
  return run;
}

export function clearTranslationHistory(area: Area = chrome.storage.session): Promise<void> {
  const run = writeChain.then(async () => {
    await area.remove(TRANSLATION_HISTORY_KEY);
    if (area === chrome.storage.session) {
      await chrome.storage.local.remove(TRANSLATION_HISTORY_KEY).catch(() => undefined);
    }
  });
  writeChain = run.catch(() => undefined);
  return run;
}
