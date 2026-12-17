import { initial, importBackup } from './model.mjs';
const KEY = 'company-ledger-preview-v1';
let saved, db;
async function photos(mode, callback) {
  if (!db)
    db = await new Promise((resolve, reject) => {
      const open = indexedDB.open(KEY, 1);
      open.onupgradeneeded = () => open.result.createObjectStore('photos');
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
  return new Promise((resolve, reject) => {
    const tx = db.transaction('photos', mode);
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
    callback(tx.objectStore('photos'));
  });
}
export async function load() {
  saved = localStorage.getItem(KEY);
  if (!saved) return initial();
  const obj = JSON.parse(saved);
  if (obj.photoSet) {
    await photos('readonly', (store) => {
      for (const r of obj.entries)
        if (r.hasPhoto) {
          const get = store.get([obj.photoSet, r.id]);
          get.onsuccess = () => (r.photo = get.result);
        }
    });
    if (obj.entries.some((r) => r.hasPhoto && !r.photo))
      throw Error('附件遺失，已停止寫入。請保留原資料並檢查瀏覽器儲存空間。');
  }
  return importBackup(obj, { legacy: true });
}
export async function save(next) {
  const valid = importBackup(next, { legacy: true });
  let raw = JSON.stringify(valid);
  const previous = JSON.parse(saved)?.photoSet;
  const ensureCurrent = () => {
    if (localStorage.getItem(KEY) !== saved) throw Error('其他分頁已更新帳本，請重新整理後再試。');
  };
  ensureCurrent();
  let batch;
  // Commit the new photo set before switching the v1 pointer. Never delete a live set.
  const discard = (key) =>
    photos('readwrite', (store) => store.delete(IDBKeyRange.bound([key], [key, []]))).catch(() => {});
  try {
    if (raw.length > 2000000 && valid.entries.some((r) => r.photo)) {
      batch = crypto.randomUUID();
      await photos('readwrite', (store) => {
        for (const r of valid.entries) if (r.photo) store.put(r.photo, [batch, r.id]);
      });
      raw = JSON.stringify({
        ...valid,
        photoSet: batch,
        entries: valid.entries.map((r) => ({ ...r, hasPhoto: !!r.photo, photo: '' })),
      });
    }
    ensureCurrent();
    localStorage.setItem(KEY, raw);
    saved = raw;
  } catch (e) {
    if (batch) await discard(batch);
    if (e instanceof DOMException) throw Error('儲存空間不足或不可用，原帳本未變更。請先備份或釋放空間。');
    throw e;
  }
  if (previous) await discard(previous);
  return valid;
}
