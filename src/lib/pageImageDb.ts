// Reflection images on the iPad (Safari, 0.1.33): kept in IndexedDB from the content script itself, so no
// message to the background is needed. iPad Safari's extension background can stop answering for minutes,
// and a script left over from before a reinstall cannot reach it at all (2026-11-30: 「拡張の画像保存先が応答しません」).
// The database belongs to the QB page's origin; the images are shown on that page anyway.
const DB_NAME = "qb_support_reflection_images";
const STORE = "questions";

let dbPromise: Promise<IDBDatabase> | null = null;
function openDb(): Promise<IDBDatabase> {
  dbPromise ||= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { dbPromise = null; reject(request.error || new Error("IndexedDB open failed")); };
    request.onblocked = () => { dbPromise = null; reject(new Error("IndexedDB blocked")); };
  });
  return dbPromise;
}

export async function pageImagesGet(key: string): Promise<Record<string, unknown>> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE, "readonly").objectStore(STORE).get(key);
    request.onsuccess = () => resolve((request.result as Record<string, unknown>) ?? {});
    request.onerror = () => reject(request.error);
  });
}

// Read, add and write in one transaction, so two attachments never drop each other.
export async function pageImagesPut(key: string, imageName: string, record: unknown): Promise<Record<string, unknown>> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    let merged: Record<string, unknown> = {};
    const read = store.get(key);
    read.onsuccess = () => {
      merged = { ...((read.result as Record<string, unknown>) ?? {}), [imageName]: record };
      store.put(merged, key);
    };
    tx.oncomplete = () => resolve(merged);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error("IndexedDB write aborted"));
  });
}
