/* IndexedDB layer. Metadata, handwriting and thumbnails live in separate stores so lists never load stroke data. */
(function (g) {
  'use strict';
  const OT = g.OT, NAME = 'ot-signature-wall', VER = 1;
  let dbp = null;
  function open() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open(NAME, VER);
      r.onupgradeneeded = () => {
        const d = r.result;
        d.createObjectStore('kv');                        // settings, doctor list, sync cursor
        d.createObjectStore('entries', { keyPath: 'id' }); // metadata only
        d.createObjectStore('ink', { keyPath: 'id' });     // vector strokes
        d.createObjectStore('thumbs', { keyPath: 'id' });  // small PNG
      };
      r.onsuccess = () => { const d = r.result; d.onclose = () => { dbp = null; }; d.onversionchange = () => { d.close(); dbp = null; }; res(d); };
      r.onerror = () => { dbp = null; rej(r.error); };
      r.onblocked = () => rej(new Error('Database is blocked by another tab'));
    });
    return dbp;
  }
  async function tx(stores, mode, fn) {
    const d = await open();
    return new Promise((res, rej) => {
      const t = mode === 'readwrite' ? d.transaction(stores, mode, { durability: 'strict' }) : d.transaction(stores, mode);
      let out; const S = {}; for (const s of [].concat(stores)) S[s] = t.objectStore(s);
      t.oncomplete = () => res(out instanceof IDBRequest ? out.result : out);
      t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('Storage write was aborted'));
      try { const r = fn(S, v => { out = v; }); if (r !== undefined) out = r; } catch (e) { t.abort(); rej(e); }
    });
  }
  OT.db = {
    open,
    get: k => tx('kv', 'readonly', S => S.kv.get(k)),
    set: (k, v) => tx('kv', 'readwrite', S => { S.kv.put(v, k); }),
    metas: () => tx('entries', 'readonly', S => S.entries.getAll()),
    ink: id => tx('ink', 'readonly', S => S.ink.get(id)),
    thumb: id => tx('thumbs', 'readonly', S => S.thumbs.get(id)).then(t => t && t.blob),
    setThumb: (id, blob) => tx('thumbs', 'readwrite', S => { S.thumbs.put({ id, blob }); }),
    inkIds: () => tx('ink', 'readonly', S => S.ink.getAllKeys()),
    /* metadata + ink written together or not at all */
    save: (metas, inks) => tx(['entries', 'ink', 'thumbs'], 'readwrite', S => {
      for (const m of metas) S.entries.put(m);
      for (const i of inks || []) { S.ink.put(i); S.thumbs.delete(i.id); }
    }),
    /* read-modify-write in one transaction so sync and signing can never overwrite each other */
    patch: (id, fn) => tx('entries', 'readwrite', (S, out) => {
      const r = S.entries.get(id); r.onsuccess = () => { const v = r.result && fn(r.result); if (v) { S.entries.put(v); out(v); } else out(null); };
    }),
    dropInk: ids => tx(['ink', 'thumbs'], 'readwrite', S => { ids.forEach(i => { S.ink.delete(i); S.thumbs.delete(i); }); }),
    remove: ids => tx(['entries', 'ink', 'thumbs'], 'readwrite', S => { ids.forEach(i => { S.entries.delete(i); S.ink.delete(i); S.thumbs.delete(i); }); }),
    full: ids => tx(['entries', 'ink'], 'readonly', (S, out) => {
      const list = []; out(list);
      ids.forEach((id, i) => { S.entries.get(id).onsuccess = ev => { const m = ev.target.result; if (!m) return; list[i] = m; S.ink.get(id).onsuccess = e2 => { m.ink = e2.target.result || null; }; }; });
    }).then(l => l.filter(Boolean))
  };
})(self);
