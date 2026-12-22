// مشترک بین service worker (پشتیبان روزانه) و پنل کناری (انتخاب پوشه):
// دسته‌ی پوشه‌ی انتخاب‌شده در IndexedDB نگه داشته می‌شود و فایل با File System Access API مستقیم داخل همان پوشه نوشته می‌شود (بدون دانلود و بدون اعلان).
const XEC_IDB_NAME = 'xec-backup-db', XEC_IDB_STORE = 'kv';
function xecIdb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(XEC_IDB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(XEC_IDB_STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function xecIdbOp(mode, fn) {
  const db = await xecIdb();
  return new Promise((res, rej) => {
    const tx = db.transaction(XEC_IDB_STORE, mode), req = fn(tx.objectStore(XEC_IDB_STORE));
    tx.oncomplete = () => { db.close(); res(req && req.result); };
    tx.onerror = tx.onabort = () => { db.close(); rej(tx.error); };
  });
}
const xecGetDirHandle = () => xecIdbOp('readonly', s => s.get('dir')).catch(() => null);
const xecSetDirHandle = h => xecIdbOp('readwrite', s => s.put(h, 'dir'));
const xecClearDirHandle = () => xecIdbOp('readwrite', s => s.delete('dir'));
// وضعیت دسترسی نوشتن ('granted' | 'prompt' | 'denied'). با request=true (فقط با کلیک کاربر در پنل) از کروم تایید می‌خواهد.
async function xecDirPermission(h, request) {
  const o = { mode: 'readwrite' };
  try {
    let p = await h.queryPermission(o);
    if (p !== 'granted' && request) p = await h.requestPermission(o);
    return p;
  } catch (e) { return 'denied'; }
}
async function xecWriteFile(h, name, text) {
  const fh = await h.getFileHandle(name, { create: true });
  const w = await fh.createWritable();
  await w.write(text);
  await w.close();
}
