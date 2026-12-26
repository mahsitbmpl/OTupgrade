/* In-memory state backed by IndexedDB. Screens read memory; every change is written to storage first. */
(function (g) {
  'use strict';
  const OT = g.OT, db = OT.db;
  const DEFAULTS = {
    tabletId: 1, pin: '', url: '', key: '', allowFinger: false, lowLatency: true, drPrefix: true, dark: false,
    title: 'Operation Theatre Complex Inauguration', subtitle: 'Renovation & Upgradation', date: 'Sunday, 27 December 2026',
    inkColor: 'navy', penDx: 0, penDy: 0, cfgUrl: '',
    staff: 'Admin, HR, Human Resources, Accounts, Finance, Marketing, IT, Operations, Nursing, Housekeeping, Security',
    poster: { w: 72, h: 48, unit: 'in', theme: 'white', sort: 'alpha', logo: true, maxPer: 0, onePer: true, dpi: 150, format: 'pdf',
      title: 'Operation Theatre Complex Inauguration', subtitle: 'Renovation & Upgradation  ·  Marengo Asia Hospitals, Surat', date: 'Sunday, 27 December 2026',
      footer: 'With gratitude to the surgeons and anaesthetists who bring this theatre to life' }
  };
  const S = OT.store = {
    settings: structuredClone(DEFAULTS), doctors: [], listInfo: { version: '', source: '', updatedAt: 0 }, index: [], entries: new Map(), hasInk: new Set(), signed: new Map(),
    stamp: 0, ls: new Map(),
    on(ev, f) { (S.ls.get(ev) || S.ls.set(ev, new Set()).get(ev)).add(f); return () => S.ls.get(ev).delete(f); },
    emit(ev, d) { (S.ls.get(ev) || []).forEach(f => { try { f(d); } catch (e) { console.error(e); } }); },

    async load() {
      const [set, list, metas, inkIds] = await Promise.all([db.get('settings'), db.get('doctors'), db.metas(), db.inkIds()]);
      if (set) S.settings = Object.assign(structuredClone(DEFAULTS), set, { poster: Object.assign({}, DEFAULTS.poster, set.poster) });
      const cfg = String((g.OT_CONFIG && g.OT_CONFIG.url) || '').trim(); // js/config.js fills the URL; a changed URL there is picked up once
      if (cfg && cfg !== S.settings.cfgUrl) { S.settings.url = S.settings.cfgUrl = cfg; await db.set('settings', S.settings); }
      OT.staffList = S.settings.staff;
      if (list) { S.doctors = list.items.map(d => Object.assign(d, { id: OT.doctorId(d.name, d.specialty) })); S.listInfo = list.info; }
      metas.forEach(m => S.entries.set(m.id, m)); S.hasInk = new Set(inkIds); S.reindex(); S.remap();
    },
    async set(patch) { Object.assign(S.settings, patch); OT.staffList = S.settings.staff; await db.set('settings', S.settings); S.emit('settings', patch); },

    /* ----- doctors ----- */
    async setDoctors(items, info) {
      const seen = new Set(), out = [];
      for (const d of items) {
        const name = OT.cleanName(d.name).slice(0, 120), specialty = OT.cleanName(d.specialty).slice(0, 120); if (!OT.norm(name)) continue;
        const id = OT.doctorId(name, specialty); if (seen.has(id)) continue; seen.add(id);
        out.push(d.demo ? { id, name, specialty, demo: true } : { id, name, specialty });
      }
      S.listInfo = Object.assign({}, S.listInfo, { updatedAt: Date.now() }, info); S.doctors = out;
      await db.set('doctors', { items: out, info: S.listInfo }); S.reindex(); S.remap(); S.emit('doctors');
    },
    reindex() { S.index = OT.buildIndex(S.doctors); S.byId = new Map(S.doctors.map(d => [d.id, d])); },

    /* ----- entries ----- */
    live() { const a = []; for (const e of S.entries.values()) if (!e.deleted) a.push(e); return a; },
    remap() { // who has signed: by doctor id, and by name when the list was edited afterwards
      S.signed = new Map(); const nameMap = S.nameSigned = new Map();
      for (const e of S.entries.values()) {
        if (e.deleted) continue;
        const o = S.signed.get(e.doctorId); if (!o || o.updatedAt < e.updatedAt) S.signed.set(e.doctorId, e);
        if (!S.byId || !S.byId.has(e.doctorId)) nameMap.set(OT.norm(e.name), e);
      }
      S.stamp++;
    },
    signedEntry(d) { return S.signed.get(d.id) || S.nameSigned.get(OT.norm(d.name)) || null; },
    async save(meta, ink) { // resolves only after the entry is safely on disk
      await db.save([meta], ink ? [Object.assign({ id: meta.id }, ink)] : []);
      S.entries.set(meta.id, meta); if (ink) S.hasInk.add(meta.id); S.remap(); S.emit('entries');
      return meta;
    },
    async saveMany(metas, inks) {
      for (let i = 0; i < metas.length; i += 50) { const m = metas.slice(i, i + 50), ids = new Set(m.map(x => x.id)); await db.save(m, inks.filter(k => ids.has(k.id))); }
      metas.forEach(m => S.entries.set(m.id, m)); inks.forEach(k => S.hasInk.add(k.id)); S.remap(); S.emit('entries');
    },
    /* change metadata (rename, delete, allow re-sign) and queue it for sync */
    async edit(id, patch) {
      const m = await db.patch(id, e => Object.assign(e, patch, { updatedAt: Math.max(Date.now(), e.updatedAt + 1), syncStatus: e.demo ? 'demo' : 'pending' }));
      if (m) { S.entries.set(id, m); S.remap(); S.emit('entries'); } return m;
    },
    async remove(ids) { await db.remove(ids); ids.forEach(i => { S.entries.delete(i); S.hasInk.delete(i); }); S.remap(); S.emit('entries'); },
    async requeue() { // offer every local card to the server again; unchanged ones are ignored there
      for (const e of [...S.entries.values()]) if (!e.demo && S.hasInk.has(e.id)) { const m = await db.patch(e.id, x => Object.assign(x, { syncStatus: 'pending' })); if (m) S.entries.set(e.id, m); } S.emit('entries');
    },
    pending() { let n = 0; for (const e of S.entries.values()) if (e.syncStatus === 'pending') n++; return n; },

    /* ----- backup ----- */
    async backup() {
      const ids = [...S.entries.values()].filter(e => !e.demo).map(e => e.id), parts = [];
      parts.push('{"app":"ot-signature-wall","version":1,"exportedAt":' + Date.now() + ',"tabletId":' + S.settings.tabletId + ',"doctors":' + JSON.stringify(S.doctors.filter(d => !d.demo)) + ',"entries":[');
      for (let i = 0; i < ids.length; i += 25) {
        const l = await db.full(ids.slice(i, i + 25)); parts.push((i ? ',' : '') + l.map(e => JSON.stringify(e)).join(','));
      }
      parts.push(']}'); return { blob: new Blob(parts, { type: 'application/json' }), count: ids.length };
    },
    async restore(data) { // merge by id, newest updatedAt wins
      if (!data || data.app !== 'ot-signature-wall' || !Array.isArray(data.entries)) throw new Error('This is not an OT Signature Wall backup file.');
      const metas = [], inks = []; let skipped = 0;
      for (const e of data.entries) {
        if (!e || typeof e.id !== 'string' || !e.updatedAt) { skipped++; continue; }
        const cur = S.entries.get(e.id), ink = e.ink; const m = Object.assign({}, e); delete m.ink;
        const needInk = ink && (!S.hasInk.has(e.id) || !cur || (e.inkAt || 0) > (cur.inkAt || 0));
        if (cur && cur.updatedAt >= e.updatedAt) { if (needInk && (cur.inkAt || 0) === (e.inkAt || 0)) { metas.push(cur); inks.push(ink); } else skipped++; continue; }
        m.syncStatus = 'pending'; metas.push(m); if (needInk) inks.push(ink);
      }
      await S.saveMany(metas, inks);
      let docs = 0; if (!S.doctors.length && Array.isArray(data.doctors) && data.doctors.length) { await S.setDoctors(data.doctors, { source: 'backup file' }); docs = S.doctors.length; }
      return { merged: metas.length, skipped, docs };
    }
  };
  const enc = new TextEncoder();
  OT.pinHash = async p => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode('ot-wall:' + p))), b => b.toString(16).padStart(2, '0')).join('');
  OT.checkPin = async p => S.settings.pin ? (await OT.pinHash(p)) === S.settings.pin : p === '1234';
})(self);
