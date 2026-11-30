// Reflections on the iPad (Safari): kept in IndexedDB from the content script itself, so no message to the
// background is needed. iPad Safari's extension background can stop answering for minutes, a script left over from
// before a reinstall cannot reach it at all, and its storage.local ran out of room (2026-11-30).
// The database belongs to the QB page's origin; the reflections are shown on that page anyway.
// Stores: "questions" images per question (0.1.33), "records" the reflection text records (0.1.35), "relay" what
// the mini has confirmed (0.1.35).
const DB_NAME = "qb_support_reflection_images";
const IMAGES = "questions";
const RECORDS = "records";
const RELAY = "relay";

let dbPromise: Promise<IDBDatabase> | null = null;
function openDb(): Promise<IDBDatabase> {
  dbPromise ||= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 2);
    request.onupgradeneeded = () => {
      for (const name of [IMAGES, RECORDS, RELAY]) {
        if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { dbPromise = null; reject(request.error || new Error("IndexedDB open failed")); };
    request.onblocked = () => { dbPromise = null; reject(new Error("IndexedDB blocked")); };
  });
  return dbPromise;
}

async function get<T>(storeName: string, key: string): Promise<T | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction(storeName, "readonly").objectStore(storeName).get(key);
    request.onsuccess = () => resolve(request.result as T | undefined);
    request.onerror = () => reject(request.error);
  });
}

async function put(storeName: string, key: string, value: unknown): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    tx.objectStore(storeName).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error("IndexedDB write aborted"));
  });
}

async function all<T>(storeName: string): Promise<Array<[string, T]>> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const out: Array<[string, T]> = [];
    const request = db.transaction(storeName, "readonly").objectStore(storeName).openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) { resolve(out); return; }
      out.push([String(cursor.key), cursor.value as T]);
      cursor.continue();
    };
    request.onerror = () => reject(request.error);
  });
}

export async function pageImagesGet(key: string): Promise<Record<string, unknown>> {
  return (await get<Record<string, unknown>>(IMAGES, key)) ?? {};
}

// Read, add and write in one transaction, so two attachments never drop each other.
export async function pageImagesPut(key: string, imageName: string, record: unknown): Promise<Record<string, unknown>> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IMAGES, "readwrite");
    const store = tx.objectStore(IMAGES);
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

export function pageRecordGet<T>(questionId: string): Promise<T | undefined> {
  return get<T>(RECORDS, questionId);
}
export function pageRecordPut(questionId: string, record: unknown): Promise<void> {
  return put(RECORDS, questionId, record);
}
export function pageRecordsAll<T>(): Promise<Array<[string, T]>> {
  return all<T>(RECORDS);
}
export function pageImageStoresAll(): Promise<Array<[string, Record<string, unknown>]>> {
  return all<Record<string, unknown>>(IMAGES);
}
// What the mini confirmed: "r:<questionId>" -> the record's updatedAt, "i:<questionId>|<imageName>" -> sha256.
export function relayMarkGet(key: string): Promise<string | undefined> {
  return get<string>(RELAY, key);
}
export function relayMarkPut(key: string, value: string): Promise<void> {
  return put(RELAY, key, value);
}
