// Reflection images in the extension's own IndexedDB (Safari, 2026-11-30).
// Safari caps storage.local for an extension (the owner hit "Exceeded storage quota" on the iPad), and
// unlimitedStorage is not honoured there, so the iPad build keeps image stores here, in the background's
// origin (never the QB page's). The Chrome build keeps storage.local with unlimitedStorage, which the Anki
// pipeline reads. One record per question, the same shape as the storage.local value.
import { webext, storageGet } from "./webext";
import { QB_REFLECTION_IMAGE_STORAGE_PREFIX } from "../core/reflection";

const DB_NAME = "qb_support_reflection_images";
const STORE = "questions";
const MIGRATED_FLAG = "qb_support_images_idb_migrated_v1";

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

function storageRemove(keys: string[]): Promise<void> {
  const area = webext.storage?.local;
  if (!area) return Promise.resolve();
  return new Promise((resolve, reject) => {
    try {
      const result = (area as any).remove(keys, () => resolve());
      if (result && typeof result.then === "function") result.then(resolve, reject);
    } catch (error) { reject(error); }
  });
}

function storageSetFlag(): Promise<void> {
  const area = webext.storage?.local;
  if (!area) return Promise.resolve();
  return new Promise((resolve, reject) => {
    try {
      const result = (area as any).set({ [MIGRATED_FLAG]: true }, () => resolve());
      if (result && typeof result.then === "function") result.then(resolve, reject);
    } catch (error) { reject(error); }
  });
}

// One chain: the migration and every write run in order, so a merge never loses another write.
let chain: Promise<unknown> = Promise.resolve();
function serial<T>(task: () => Promise<T>): Promise<T> {
  const next = chain.then(task, task);
  chain = next.catch(() => undefined);
  return next;
}

// Images saved to storage.local before this change move here once: copied, read back, then removed from
// storage.local (which frees its quota for the reflection text). A copy that does not read back stays put.
let migrated: Promise<void> | null = null;
export function migrateImagesOnce(): Promise<void> {
  migrated ||= serial(async () => {
    const area = webext.storage?.local;
    if (!area) return;
    const flag = await storageGet(area as any, MIGRATED_FLAG);
    if (flag?.[MIGRATED_FLAG] === true) return;
    const all = await storageGet(area as any, null as any);
    const moved: string[] = [];
    for (const [key, value] of Object.entries(all || {})) {
      if (!key.startsWith(QB_REFLECTION_IMAGE_STORAGE_PREFIX) || !value || typeof value !== "object") continue;
      const existing = (await idbGet(key)) || {};
      await idbPut(key, { ...(value as Record<string, unknown>), ...existing });
      const check = await idbGet(key);
      if (check && Object.keys(value as object).every((name) => name in check)) moved.push(key);
    }
    if (moved.length) await storageRemove(moved);
    if (moved.length === Object.keys(all || {}).filter((key) => key.startsWith(QB_REFLECTION_IMAGE_STORAGE_PREFIX)).length) {
      await storageSetFlag();
    }
    console.log("[QB_SUPPORT][images] moved to IndexedDB", { count: moved.length });
  }).catch((error) => {
    migrated = null;
    console.warn("[QB_SUPPORT][images] migration failed", error?.name || error);
  });
  return migrated;
}

function validKey(key: unknown): key is string {
  return typeof key === "string" && key.startsWith(QB_REFLECTION_IMAGE_STORAGE_PREFIX) && key.length < 400;
}

export async function getImageStore(key: unknown): Promise<Record<string, unknown>> {
  if (!validKey(key)) throw new Error("invalid image key");
  await migrateImagesOnce();
  return (await idbGet(key)) || {};
}

export function putImage(key: unknown, imageName: unknown, record: unknown): Promise<Record<string, unknown>> {
  if (!validKey(key) || typeof imageName !== "string" || !imageName || !record || typeof record !== "object") {
    return Promise.reject(new Error("invalid image record"));
  }
  return migrateImagesOnce().then(() => serial(async () => {
    const store = (await idbGet(key)) || {};
    store[imageName] = record;
    await idbPut(key, store);
    return (await idbGet(key)) || {};
  }));
}
