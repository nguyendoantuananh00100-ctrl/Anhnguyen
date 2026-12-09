/* Hai game đọc cùng kho 3D khi mở dưới cùng một địa chỉ web. */
(() => {
  'use strict';
  const MAX_BYTES = 12 * 1024 * 1024;
  let opening;

  function open() {
    if (!opening) {
      opening = new Promise((resolve, reject) => {
        const request = indexedDB.open('tranhsong-mo-hinh', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('sinh-vat');
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          db.onversionchange = () => { db.close(); opening = null; };
          resolve(db);
        };
      }).catch(error => { opening = null; throw error; });
    }
    return opening;
  }

  async function run(mode, action) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('sinh-vat', mode);
      const request = action(tx.objectStore('sinh-vat'));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error || request.error);
    });
  }

  window.KhoMoHinh = {
    MAX_BYTES,
    ids: () => run('readonly', store => store.getAllKeys()),
    read: id => run('readonly', store => store.get(id)),
    save: (id, record) => run('readwrite', store => store.put(record, id)),
    remove: id => run('readwrite', store => store.delete(id))
  };
})();
