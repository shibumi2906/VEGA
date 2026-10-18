export interface BufferedRoom {
  epoch: string;
  state: number[];
  pending: { messageId: string; update: string }[];
  expires: number;
}
function openBuffer() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open('vega-recent-text-v1', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('buffers');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function request<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T>,
) {
  const db = await openBuffer();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction('buffers', mode),
        r = work(tx.objectStore('buffers'));
      let result: T;
      r.onsuccess = () => {
        result = r.result;
      };
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
export async function saveRecent(key: string, value: BufferedRoom) {
  if (value.pending.length > 500) throw new Error('LOCAL_BUFFER_LIMIT');
  const encryptionKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  if (bytes.length > 4000000) throw new Error('LOCAL_BUFFER_LIMIT');
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, encryptionKey, bytes);
  await request('readwrite', (store) =>
    store.put({ encryptionKey, iv, encrypted, expires: value.expires }, key),
  );
}
export async function loadRecent(key: string): Promise<BufferedRoom | null> {
  const row = (await request('readonly', (store) => store.get(key))) as
    | {
        encryptionKey: CryptoKey;
        iv: Uint8Array<ArrayBuffer>;
        encrypted: ArrayBuffer;
        expires: number;
      }
    | undefined;
  if (!row) return null;
  if (row.expires < Date.now()) {
    await request('readwrite', (store) => store.delete(key));
    throw new Error('LOCAL_BUFFER_EXPIRED');
  }
  const bytes = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: row.iv },
    row.encryptionKey,
    row.encrypted,
  );
  return JSON.parse(new TextDecoder().decode(bytes)) as BufferedRoom;
}
export async function clearRecent() {
  await request('readwrite', (store) => store.clear());
}
