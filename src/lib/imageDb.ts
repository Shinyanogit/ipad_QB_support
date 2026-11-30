// Reflection images in the extension's own IndexedDB (Safari, 2026-11-30).
// Safari caps storage.local for an extension (the owner hit "Exceeded storage quota" on the iPad), and
// unlimitedStorage is not honoured there, so the iPad build keeps image stores here, in the background's
// origin (never the QB page's). The Chrome build keeps storage.local with unlimitedStorage, which the Anki
// pipeline reads. One record per question, the same shape as the storage.local value.
import { QB_REFLECTION_IMAGE_STORAGE_PREFIX } from "../core/reflection";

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
  });
  return dbPromise;
}

async function idbGet(key: string): Promise<Record<string, unknown> | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE, "readonly").objectStore(STORE).get(key);
    request.onsuccess = () => resolve((request.result as Record<string, unknown>) ?? null);
    request.onerror = () => reject(request.error);
  });
}

async function idbPut(key: string, value: Record<string, unknown>): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error("IndexedDB write aborted"));
  });
}


// One chain: the migration and every write run in order, so a merge never loses another write.
let chain: Promise<unknown> = Promise.resolve();
function serial<T>(task: () => Promise<T>): Promise<T> {
  const next = chain.then(task, task);
  chain = next.catch(() => undefined);
  return next;
}

// No copying of the images storage.local already holds (0.1.32): the page reads both stores and shows them
// together, and the old copies stay until the mini holds them. Copying every image on each request, because
// a full storage.local could not take the "done" flag, made attaching time out (2026-11-30).
export function migrateImagesOnce(): Promise<void> {
  return Promise.resolve();
}

function validKey(key: unknown): key is string {
  return typeof key === "string" && key.startsWith(QB_REFLECTION_IMAGE_STORAGE_PREFIX) && key.length < 400;
}

export async function getImageStore(key: unknown): Promise<Record<string, unknown>> {
  if (!validKey(key)) throw new Error("invalid image key");
  return (await idbGet(key)) || {};
}

export function putImage(key: unknown, imageName: unknown, record: unknown): Promise<Record<string, unknown>> {
  if (!validKey(key) || typeof imageName !== "string" || !imageName || !record || typeof record !== "object") {
    return Promise.reject(new Error("invalid image record"));
  }
  return serial(async () => {
    const store = (await idbGet(key)) || {};
    store[imageName] = record;
    await idbPut(key, store);
    return (await idbGet(key)) || {};
  });
}
