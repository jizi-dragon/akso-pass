// 主 IndexedDB 封装

import { IDB_NAME, IDB_STORE_ACCOUNTS, IDB_VERSION } from '../shared/constants';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = req.result;
      const from = (event as IDBVersionChangeEvent).oldVersion;

      //
      //   而那份副本**一个字节的口令都不含**。
      //
      //     在云端（用户登录后就有了），而留在本地才是风险。
      if (from < 3 && db.objectStoreNames.contains('sessions')) {
        db.deleteObjectStore('sessions');
      }

      if (from < 3 && db.objectStoreNames.contains(IDB_STORE_ACCOUNTS)) {
        db.deleteObjectStore(IDB_STORE_ACCOUNTS);
      }
      if (!db.objectStoreNames.contains(IDB_STORE_ACCOUNTS)) {
        db.createObjectStore(IDB_STORE_ACCOUNTS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx<T>(store: string, mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, mode);
        const req = run(t.objectStore(store));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

export const db = {
  accounts: {
    async list(): Promise<unknown[]> {
      return tx<unknown[]>(IDB_STORE_ACCOUNTS, 'readonly', (s) => s.getAll() as IDBRequest<unknown[]>);
    },

    replaceAll(rows: unknown[]): Promise<void> {
      return openDb().then(
        (db) =>
          new Promise<void>((resolve, reject) => {
            const t = db.transaction(IDB_STORE_ACCOUNTS, 'readwrite');
            const store = t.objectStore(IDB_STORE_ACCOUNTS);
            store.clear();
            for (const row of rows) {
              store.put(row);
            }
            t.oncomplete = () => resolve();
            t.onerror = () => reject(t.error);
            t.onabort = () => reject(t.error);
          }),
      );
    },
  },
};
