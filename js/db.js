/**
 * IndexedDB 持久化存储层：
 * - custom_books：用户导入的大规模自定义词库
 * - enriched_words：在线词典补全缓存
 * - state_snapshots：学习档案镜像双写防丢层（当 localStorage 异常时自动恢复）
 */
const DB_NAME = 'DailyLexiconDB';
const DB_VERSION = 2;
const STORE_BOOKS = 'custom_books';
const STORE_ENRICHED = 'enriched_words';
const STORE_SNAPSHOTS = 'state_snapshots';

let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_BOOKS)) {
        db.createObjectStore(STORE_BOOKS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_ENRICHED)) {
        db.createObjectStore(STORE_ENRICHED, { keyPath: 'word' });
      }
      if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
        db.createObjectStore(STORE_SNAPSHOTS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

export async function saveCustomBook(bookRecord) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_BOOKS, 'readwrite');
    tx.objectStore(STORE_BOOKS).put(bookRecord);
    tx.oncomplete = () => resolve(bookRecord);
    tx.onerror = () => reject(tx.error);
  });
}

export async function listCustomBooksMeta() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_BOOKS, 'readonly');
    const req = tx.objectStore(STORE_BOOKS).getAll();
    req.onsuccess = () => {
      const metas = (req.result || []).map(({ words, ...meta }) => meta);
      metas.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      resolve(metas);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function getCustomBookWords(bookId) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_BOOKS, 'readonly');
    const req = tx.objectStore(STORE_BOOKS).get(bookId);
    req.onsuccess = () => resolve(req.result ? req.result.words || [] : []);
    req.onerror = () => reject(req.error);
  });
}

export async function deleteCustomBook(bookId) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_BOOKS, 'readwrite');
    tx.objectStore(STORE_BOOKS).delete(bookId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getEnrichedWord(word) {
  const key = String(word || '').trim().toLowerCase();
  if (!key) return null;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_ENRICHED, 'readonly');
    const req = tx.objectStore(STORE_ENRICHED).get(key);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

export async function saveEnrichedWord(word, patch) {
  const key = String(word || '').trim().toLowerCase();
  if (!key) return;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_ENRICHED, 'readwrite');
    tx.objectStore(STORE_ENRICHED).put({ word: key, updatedAt: Date.now(), ...patch });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function saveStateSnapshot(state) {
  try {
    const db = await openDB();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_SNAPSHOTS, 'readwrite');
      tx.objectStore(STORE_SNAPSHOTS).put({ id: 'primary', savedAt: Date.now(), data: state });
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  } catch (_) {
    return false;
  }
}

export async function loadStateSnapshot() {
  try {
    const db = await openDB();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_SNAPSHOTS, 'readonly');
      const req = tx.objectStore(STORE_SNAPSHOTS).get('primary');
      req.onsuccess = () => resolve(req.result?.data || null);
      req.onerror = () => resolve(null);
    });
  } catch (_) {
    return null;
  }
}
