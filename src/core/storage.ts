/** A tiny key-value store on IndexedDB. Only encrypted or non-secret values go in. */
export interface Storage {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
}

let db: Promise<IDBDatabase> | undefined;
const connect = () => (db ??= new Promise((resolve, reject) => {
  const request = indexedDB.open('my-vault', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('kv');
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => { db = undefined; reject(request.error); };
}));

async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest): Promise<T> {
  const tx = (await connect()).transaction('kv', mode);
  const request = action(tx.objectStore('kv'));
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(request.result as T);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

export const idb: Storage = {
  get: (key) => run('readonly', (s) => s.get(key)),
  set: (key, value) => run('readwrite', (s) => s.put(value, key)),
  del: (key) => run('readwrite', (s) => s.delete(key)),
};
