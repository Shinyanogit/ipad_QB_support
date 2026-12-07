// Reflections on the iPad (Safari): kept in IndexedDB from the content script itself, so no message to the
// background is needed. iPad Safari's extension background can stop answering for minutes, a script left over from
// before a reinstall cannot reach it at all, and its storage.local ran out of room (2026-11-30).
// The database belongs to the QB page's origin; the reflections are shown on that page anyway.
//
// Two databases (0.1.36):
// - "qb_support_reflections" (version 1): every write since 0.1.36. Stores "questions" images per question,
//   "records" the reflection text records, "relay" what the mini has confirmed.
// - "qb_support_reflection_images": 0.1.33 and 0.1.34 opened it at version 1 (images only) and never let go;
//   0.1.35 asked for version 2 to add the other stores. A QB tab still running 0.1.33 or 0.1.34 keeps version 1
//   open, so the upgrade waits for that tab to close, and every later open queues behind it and never answers:
//   the image write timed out at 20 seconds and the text write at 5 (reproduced in WebKit, 2026-11-30). Writes no
//   longer go there. It is only read, opened without a version so it is never upgraded, and each read is bounded,
//   because an open can still queue behind a 0.1.35 tab's pending upgrade.
const DB_NAME = "qb_support_reflections";
const DB_VERSION = 1;
const LEGACY_DB_NAME = "qb_support_reflection_images";
const IMAGES = "questions";
const RECORDS = "records";
const RELAY = "relay";
const LEGACY_WAIT_MS = 1200;
const LEGACY_RETRY_MS = 30000;

// Shown when a tab still running an older QB Support holds this database at an older version. Version 1 is never
// blocked; this guards a later upgrade against a tab from before 0.1.36.
export const DB_BLOCKED_MESSAGE = "QB の古いタブが保存先を使っています。QB のタブをすべて閉じて開き直してください";
export const IMAGE_NAME_TAKEN = "image name taken";

// One open request at a time. If a later upgrade is blocked, the request stays pending until the old tab closes;
// opening again would queue behind it and never answer. So the pending request is kept, and every caller fails at
// once with the message until it succeeds.
let current: { db: Promise<IDBDatabase>; ready: boolean; blocked: Promise<never> } | null = null;
function openDb(): Promise<IDBDatabase> {
  if (!current) {
    let block: (error: Error) => void = () => undefined;
    const blocked = new Promise<never>((_, reject) => { block = reject; });
    blocked.catch(() => undefined);
    const entry = { db: Promise.resolve() as unknown as Promise<IDBDatabase>, ready: false, blocked };
    entry.db = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        for (const name of [IMAGES, RECORDS, RELAY]) {
          if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name);
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        entry.ready = true;
        // A newer QB Support in another tab asks for the database: let go, so this tab never blocks it.
        db.onversionchange = () => { db.close(); if (current === entry) current = null; };
        resolve(db);
      };
      request.onerror = () => {
        if (current === entry) current = null;
        reject(request.error || new Error("IndexedDB open failed"));
      };
      request.onblocked = () => block(new Error(DB_BLOCKED_MESSAGE));
    });
    entry.db.catch(() => undefined);
    current = entry;
  }
  return current.ready ? current.db : Promise.race([current.db, current.blocked]);
}

// An absent old DB has no occupied names. An unreadable DB may contain images we still need to display.
type LegacyOpen = IDBDatabase | null | undefined; // null: absent, undefined: unreadable
let legacy: Promise<LegacyOpen> | null = null;
let legacyFallback: null | undefined;
let legacyRetryAt = 0;
function openLegacy(): Promise<LegacyOpen> {
  if (legacy) return legacy;
  if (Date.now() < legacyRetryAt) return Promise.resolve(legacyFallback);
  const attempt = new Promise<LegacyOpen>((resolve) => {
    let settled = false;
    let absent = false;
    const finish = (db: LegacyOpen) => { if (!settled) { settled = true; resolve(db); } };
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(LEGACY_DB_NAME);
    } catch {
      finish(undefined);
      return;
    }
    // No version: an existing database opens as it is. An upgrade here means it did not exist; abort, so this
    // never creates an empty one that a 0.1.33 or 0.1.34 tab would then open without its store.
    request.onupgradeneeded = () => {
      absent = true;
      try { request.transaction?.abort(); } catch { /* reported by onerror */ }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); if (legacy === attempt) legacy = null; };
      if (settled) { db.close(); return; } // Answered after the wait: do not keep a connection nobody uses.
      finish(db);
    };
    request.onerror = () => finish(absent ? null : undefined);
    request.onblocked = () => finish(undefined);
    window.setTimeout(() => finish(undefined), LEGACY_WAIT_MS);
  });
  legacy = attempt;
  attempt.then((db) => {
    if (!db && legacy === attempt) {
      legacy = null;
      legacyFallback = db;
      legacyRetryAt = Date.now() + LEGACY_RETRY_MS;
    }
  });
  return attempt;
}

function readRequest<T>(db: IDBDatabase, storeName: string, make: (store: IDBObjectStore) => IDBRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    const request = make(db.transaction(storeName, "readonly").objectStore(storeName));
    request.onsuccess = () => resolve(request.result as T);
    request.onerror = () => reject(request.error);
  });
}

function cursorAll<T>(db: IDBDatabase, storeName: string): Promise<Array<[string, T]>> {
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

// A read of the old database never fails the caller and never waits past LEGACY_WAIT_MS for the open.
async function legacyRead<T>(storeName: string, read: (db: IDBDatabase) => Promise<T>, fallback: T, onUnavailable?: () => void): Promise<T> {
  try {
    const db = await openLegacy();
    if (db === undefined) onUnavailable?.();
    if (!db || !db.objectStoreNames.contains(storeName)) return fallback;
    return await read(db);
  } catch {
    onUnavailable?.();
    return fallback;
  }
}

async function get<T>(storeName: string, key: string): Promise<T | undefined> {
  return readRequest<T | undefined>(await openDb(), storeName, (store) => store.get(key));
}
function legacyGet<T>(storeName: string, key: string, onUnavailable?: () => void): Promise<T | undefined> {
  return legacyRead<T | undefined>(storeName, (db) => readRequest<T | undefined>(db, storeName, (store) => store.get(key)), undefined, onUnavailable);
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
  return cursorAll<T>(await openDb(), storeName);
}
function legacyAll<T>(storeName: string): Promise<Array<[string, T]>> {
  return legacyRead<Array<[string, T]>>(storeName, (db) => cursorAll<T>(db, storeName), []);
}

type Images = Record<string, unknown>;
type Stamped = { updatedAt?: unknown } | undefined;
const newer = <T>(a: T | undefined, b: T | undefined): T | undefined => {
  if (a === undefined) return b;
  if (b === undefined) return a;
  return String((b as Stamped)?.updatedAt ?? "") >= String((a as Stamped)?.updatedAt ?? "") ? b : a;
};

export function pageCurrentImagesGet(key: string): Promise<Images | undefined> {
  return get<Images>(IMAGES, key);
}

// Both databases for one question; an image written since 0.1.36 wins over the same name in the old database.
export async function pageImagesGet(key: string, onCurrent?: (images: Images) => void, onUnavailable?: () => void): Promise<Images> {
  const currentRead = pageCurrentImagesGet(key).then(images => {
    if (images) onCurrent?.(images);
    return images;
  });
  const [current, old] = await Promise.all([currentRead, legacyGet<Images>(IMAGES, key, onUnavailable)]);
  return { ...(old ?? {}), ...(current ?? {}) };
}

// Read, add and write in one transaction, so two attachments never drop each other. A different image already
// under the same name, in either database, is never replaced: the caller picks the next name.
export async function pageImagesPut(key: string, imageName: string, record: unknown): Promise<Images> {
  const incoming = (record as { sha256?: unknown } | null)?.sha256;
  const old = ((await legacyGet<Record<string, { sha256?: unknown }>>(IMAGES, key)) ?? {})[imageName];
  if (old?.sha256 && incoming && old.sha256 !== incoming) throw new Error(IMAGE_NAME_TAKEN);
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IMAGES, "readwrite");
    const store = tx.objectStore(IMAGES);
    let merged: Images = {};
    let taken = false;
    const read = store.get(key);
    read.onsuccess = () => {
      const held = ((read.result as Record<string, { sha256?: unknown }> | undefined) ?? {})[imageName];
      if (held?.sha256 && incoming && held.sha256 !== incoming) {
        taken = true;
        tx.abort();
        return;
      }
      merged = { ...((read.result as Images) ?? {}), [imageName]: record };
      store.put(merged, key);
    };
    tx.oncomplete = () => resolve(merged);
    tx.onerror = () => reject(taken ? new Error(IMAGE_NAME_TAKEN) : tx.error);
    tx.onabort = () => reject(taken ? new Error(IMAGE_NAME_TAKEN) : tx.error || new Error("IndexedDB write aborted"));
  });
}

export function pageCurrentRecordGet<T>(questionId: string): Promise<T | undefined> {
  return get<T>(RECORDS, questionId);
}
export async function pageRecordGet<T>(questionId: string, onCurrent?: (record: T) => void): Promise<T | undefined> {
  const currentRead = pageCurrentRecordGet<T>(questionId).then(record => {
    if (record !== undefined) onCurrent?.(record);
    return record;
  });
  const [current, old] = await Promise.all([currentRead, legacyGet<T>(RECORDS, questionId)]);
  return newer(old, current);
}
export function pageRecordPut(questionId: string, record: unknown): Promise<void> {
  return put(RECORDS, questionId, record);
}
export async function pageRecordsAll<T>(): Promise<Array<[string, T]>> {
  const [current, old] = await Promise.all([all<T>(RECORDS), legacyAll<T>(RECORDS)]);
  const out = new Map<string, T>(old);
  for (const [key, value] of current) out.set(key, newer(out.get(key), value) as T);
  return [...out];
}
export async function pageImageStoreKeys(): Promise<string[]> {
  const keys = (db: IDBDatabase) => readRequest<IDBValidKey[]>(db, IMAGES, store => store.getAllKeys());
  const [current, old] = await Promise.all([openDb().then(keys), legacyRead(IMAGES, keys, [])]);
  return [...new Set([...current, ...old].map(String))];
}
// What the mini confirmed: "r:<questionId>" -> the record's updatedAt, "i:<questionId>|<imageName>" -> sha256.
export async function relayMarkGet(key: string): Promise<string | undefined> {
  return (await get<string>(RELAY, key)) ?? (await legacyGet<string>(RELAY, key));
}
export function relayMarkPut(key: string, value: string): Promise<void> {
  return put(RELAY, key, value);
}
