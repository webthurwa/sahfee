/**
 * Sahfee Mobile Offline Storage (IndexedDB + LocalStorage fallback)
 * 
 * Satisfies AGENTS.md Directive:
 * "4. No Internet: Never present a blank white screen. Cache previously loaded
 * item passports in IndexedDB/LocalStorage and clearly banner: 'Offline: Showing cached proof'."
 */

const DB_NAME = "sahfee_offline_vault_v1";
const STORE_NAME = "cached_passports";
const DB_VERSION = 1;

function openOfflineDB(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || !window.indexedDB) {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "passportId" });
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export interface CachedPassportRecord {
  passportId?: string;
  id?: string;
  itemTitle?: string;
  imageDataUrl?: string;
  pHashFingerprint?: string;
  pHashHex?: string;
  status?: string;
  timestamp?: string;
  livenessAttestation?: unknown;
  cachedAt?: string;
  [key: string]: unknown;
}

/**
 * Caches an item passport in local device storage
 */
export async function cachePassportLocally(passport: {
  passportId?: string;
  id?: string;
  itemTitle?: string;
  imageDataUrl?: string;
  pHashFingerprint?: string;
  pHashHex?: string;
  status?: string;
  timestamp?: string;
  livenessAttestation?: unknown;
}): Promise<void> {
  if (typeof window === "undefined") return;

  const passportId = passport.passportId || passport.id;
  if (!passportId) return;

  const normalizedRecord = {
    ...passport,
    passportId,
    cachedAt: new Date().toISOString(),
  };

  const db = await openOfflineDB();
  if (db) {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      store.put(normalizedRecord);
      return;
    } catch (err) {
      console.warn("IndexedDB write failed, falling back to LocalStorage:", err);
    }
  }

  // Fallback: LocalStorage
  try {
    const raw = localStorage.getItem("sahfee_offline_passports_cache") || "{}";
    const cache = JSON.parse(raw);
    cache[passportId] = normalizedRecord;
    localStorage.setItem("sahfee_offline_passports_cache", JSON.stringify(cache));
  } catch (err) {
    console.warn("LocalStorage cache failed:", err);
  }
}

/**
 * Retrieves a cached passport when offline
 */
export async function getCachedPassportLocally(passportId: string): Promise<Record<string, unknown> | null> {
  if (typeof window === "undefined") return null;

  const db = await openOfflineDB();
  if (db) {
    try {
      return await new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, "readonly");
        const store = tx.objectStore(STORE_NAME);
        const req = store.get(passportId);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
    } catch {
      // fallback
    }
  }

  // Fallback: LocalStorage
  try {
    const raw = localStorage.getItem("sahfee_offline_passports_cache");
    if (raw) {
      const cache = JSON.parse(raw);
      return cache[passportId] || null;
    }
  } catch {
    return null;
  }

  return null;
}

/**
 * Retrieves all locally cached passports
 */
export async function getAllCachedPassportsLocally(): Promise<Array<Record<string, unknown>>> {
  if (typeof window === "undefined") return [];

  const db = await openOfflineDB();
  if (db) {
    try {
      return await new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, "readonly");
        const store = tx.objectStore(STORE_NAME);
        const req = store.getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve([]);
      });
    } catch {
      // fallback
    }
  }

  try {
    const raw = localStorage.getItem("sahfee_offline_passports_cache");
    if (raw) {
      const cache = JSON.parse(raw);
      return Object.values(cache);
    }
  } catch {
    return [];
  }

  return [];
}

/**
 * Removes a cached passport from local storage
 */
export async function deleteCachedPassportLocally(passportId: string): Promise<boolean> {
  if (typeof window === "undefined") return false;

  const db = await openOfflineDB();
  if (db) {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      store.delete(passportId);
    } catch (err) {
      console.warn("IndexedDB delete failed:", err);
    }
  }

  try {
    const raw = localStorage.getItem("sahfee_offline_passports_cache");
    if (raw) {
      const cache = JSON.parse(raw);
      delete cache[passportId];
      localStorage.setItem("sahfee_offline_passports_cache", JSON.stringify(cache));
    }
    return true;
  } catch (err) {
    console.warn("LocalStorage delete failed:", err);
    return false;
  }
}

/**
 * Permanently clears all locally cached passports from IndexedDB and LocalStorage.
 */
export async function clearAllCachedPassportsLocally(): Promise<void> {
  if (typeof window === "undefined") return;

  const db = await openOfflineDB();
  if (db) {
    try {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch {
      // ignore IndexedDB clear errors
    }
  }

  try {
    localStorage.removeItem("sahfee_offline_passports_cache");
  } catch {
    // ignore
  }
}


