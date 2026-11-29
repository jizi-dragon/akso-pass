// 诊断环形缓冲的合并写

interface Queue {
  /** 待写条目（按调用顺序） */
  items: unknown[];
  /** 该 key 的环容量（以最后一次调用传入的为准） */
  cap: number;
}

/** key → 待写队列 */
const queues = new Map<string, Queue>();

// 串行链：上一次落盘写完再下一次
let chain: Promise<void> = Promise.resolve();

/** 本轮是否已经排过 flush（同一 tick 内只排一次） */
let scheduled = false;

// 追加一条到环形缓冲（同步不抛）
export function appendRing(key: string, cap: number, item: unknown): void {
  let q = queues.get(key);
  if (q === undefined) {
    q = { items: [], cap };
    queues.set(key, q);
  }
  q.cap = cap;
  q.items.push(item);
  // ★ 这里是**丢最老的**，与环本身的淘汰方向一致。
  if (q.items.length > q.cap * 3) {
    q.items.splice(0, q.items.length - q.cap * 2);
  }
  schedule();
}

function schedule(): void {
  if (scheduled) return;
  scheduled = true;
  chain = chain.then(flush).catch(() => {
  });
}

async function flush(): Promise<void> {
  //   否则它们要等到下一次外部触发才落盘。
  scheduled = false;
  if (queues.size === 0) {
    return;
  }
  const batch = [...queues.entries()];
  queues.clear();
  for (const [key, q] of batch) {
    if (q.items.length === 0) {
      continue;
    }
    const cap = Math.max(1, q.cap);
    try {
      const stored = await chrome.storage.local.get(key);
      const cur: unknown = stored[key];
      const prev = Array.isArray(cur) ? (cur as unknown[]) : [];
      await chrome.storage.local.set({ [key]: [...prev, ...q.items].slice(-cap) });
    } catch {
      /* 这一批丢了就丢了 —— 埋点失败绝不能反过来影响业务 */
    }
  }
}

// 等落盘队列彻底写完
export async function ringIdle(): Promise<void> {
  do {
    await chain;
  } while (scheduled || queues.size > 0);
}
