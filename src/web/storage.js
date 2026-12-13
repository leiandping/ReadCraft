import {summarize} from './article.js';

let db;
export async function initLibrary() {
  db = await new Promise((resolve,reject)=>{
    const request = indexedDB.open('ReadCraft',1);
    request.onupgradeneeded = () => {
      const store = request.result;
      store.createObjectStore('catalog',{keyPath:'id'});
      store.createObjectStore('bodies');
      // Older builds also check this flag before populating a new library.
      store.createObjectStore('settings').put(true,'initialized');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function read(name,key) {
  return new Promise((resolve,reject)=>{
    const object = db.transaction(name).objectStore(name);
    const request = key === undefined ? object.getAll() : object.get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function write(stores,fn) {
  return new Promise((resolve,reject)=>{
    const tx = db.transaction(stores,'readwrite');
    tx.oncomplete = resolve;
    tx.onabort = () => reject(new Error('本地保存失败，请检查可用磁盘空间。'));
    try { fn(tx); } catch (error) { tx.abort(); reject(error); }
  });
}

export const catalog = () => read('catalog');
export const getSettings = () => read('settings','preferences');
export const setSettings = value => write(['settings'],tx=>tx.objectStore('settings').put(value,'preferences'));
export async function articleFor(summary) {
  const blocks = await read('bodies',summary.id);
  if (!blocks) throw new Error('文章不存在，请重新打开文章库。');
  // Older records stored all figures together and had no role field.
  blocks.forEach((b,i)=>{
    if (b.kind==='image' && !b.role) b.role = i===0 ? 'hero' : 'inline';
  });
  return {...summary,blocks};
}
export function save(article) {
  return write(['catalog','bodies'],tx=>{
    tx.objectStore('catalog').put(summarize(article));
    tx.objectStore('bodies').put(article.blocks,article.id);
  });
}
export function updateSummary(summary) {
  return write(['catalog'],tx=>tx.objectStore('catalog').put(summary));
}
export function remove(id) {
  return write(['catalog','bodies'],tx=>{
    tx.objectStore('catalog').delete(id);
    tx.objectStore('bodies').delete(id);
  });
}
