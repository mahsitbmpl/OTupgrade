/* Background sync with Google Apps Script. Nothing here is awaited by the signing screens. */
(function (g) {
  'use strict';
  const OT = g.OT, S = OT.store, db = OT.db;
  const Y = OT.sync = { state: 'idle', error: '', lastOk: 0, busy: false, fails: 0, nextTry: 0 };
  const status = (s, e) => { Y.state = s; Y.error = e || ''; S.emit('sync'); };

  async function call(params, body, ms) {
    const url = S.settings.url.trim(); if (!url) throw new Error('Apps Script URL is not set');
    const c = new AbortController(), t = setTimeout(() => c.abort(), ms || 45000);
    try {
      let r;
      if (body) r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(Object.assign({ key: S.settings.key }, body)), signal: c.signal, redirect: 'follow' });
      else r = await fetch(url + (url.includes('?') ? '&' : '?') + new URLSearchParams(Object.assign({ key: S.settings.key, t: Date.now() }, params)), { signal: c.signal, redirect: 'follow', cache: 'no-store' });
      const tx = await r.text(); let j; try { j = JSON.parse(tx); } catch (e) { throw new Error('The URL did not answer correctly. Check that the Web App is deployed with access "Anyone".'); }
      if (!j.ok) throw new Error(j.error || 'Server error'); return j;
    } catch (e) { throw e.name === 'AbortError' ? new Error('The server took too long to answer') : e instanceof TypeError ? new Error('Could not reach Google. Check the internet connection and the URL.') : e; }
    finally { clearTimeout(t); }
  }
  Y.call = call;

  async function push() {
    const todo = [...S.entries.values()].filter(e => e.syncStatus === 'pending').sort((a, b) => a.updatedAt - b.updatedAt);
    let firstErr = null;
    for (let i = 0; i < todo.length; i += 4) {
      const full = await db.full(todo.slice(i, i + 4).map(e => e.id));
      const out = full.map(e => { const o = Object.assign({}, e); delete o.syncStatus; delete o.seq; if (!o.ink) delete o.ink; return o; });
      const r = await call(null, { action: 'save', entries: out }, 90000);
      for (const x of r.results) {
        const sent = full.find(e => e.id === x.id); if (!sent) continue;
        if (!x.ok) { firstErr = firstErr || new Error(x.error || 'An entry was rejected'); continue; }
        // only mark as synced if it was not changed again while the upload was running
        const m = await db.patch(x.id, e => e.updatedAt === sent.updatedAt ? Object.assign(e, { syncStatus: 'synced' }) : null);
        if (m) S.entries.set(x.id, m);
      }
      S.emit('entries');
    }
    if (firstErr) throw firstErr;
  }
  async function pull() {
    let more = true;
    while (more) {
      const cur = (await db.get('cursor')) || { url: '', seq: 0 }, since = cur.url === S.settings.url ? cur.seq : 0;
      const r = await call({ action: 'index', since }), metas = [], stale = [];
      for (const e of r.entries) {
        const c = S.entries.get(e.id); if (c && c.updatedAt >= e.updatedAt) continue;
        metas.push(Object.assign({}, c, e, { syncStatus: 'synced' }));
        if (c && S.hasInk.has(e.id) && (e.inkAt || 0) > (c.inkAt || 0)) stale.push(e.id); // re-signed elsewhere
      }
      if (stale.length) { await db.dropInk(stale); stale.forEach(i => S.hasInk.delete(i)); }
      if (metas.length) await S.saveMany(metas, []);
      await db.set('cursor', { url: S.settings.url, seq: r.cursor }); more = !!r.more;
      if (r.listCount > 0 && r.listVersion !== S.listInfo.version) await Y.pullDoctors();
    }
  }
  Y.pullDoctors = async function () {
    const r = await call({ action: 'doctors' }); if (!r.doctors.length) return 0;
    await S.setDoctors(r.doctors.map(d => ({ name: d[0], specialty: d[1] })).concat(S.doctors.filter(d => d.demo)), { version: r.version, source: 'Google Sheet', updatedAt: Date.now() });
    return r.doctors.length;
  };
  Y.publishDoctors = async function () {
    const l = S.doctors.filter(d => !d.demo), r = await call(null, { action: 'doctors', doctors: l.map(d => [d.name, d.specialty]) }, 90000);
    S.listInfo.version = r.version; S.listInfo.source = 'published'; await db.set('doctors', { items: S.doctors, info: S.listInfo }); S.emit('doctors'); return l.length;
  };
  Y.now = async function (manual) {
    if (!S.settings.url) { status('off'); if (manual) throw new Error('Add the Apps Script URL in Settings first.'); return; }
    if (!navigator.onLine && !manual) { status('offline'); return; }
    if (Y.busy) { if (manual) { while (Y.busy) await new Promise(r => setTimeout(r, 150)); } else return; }
    if (!manual && Date.now() < Y.nextTry) return;
    Y.busy = true; status('syncing');
    try { await push(); await pull(); Y.fails = 0; Y.nextTry = 0; Y.lastOk = Date.now(); status('ok'); }
    catch (e) {
      Y.fails++; Y.nextTry = Date.now() + Math.min(300000, 15000 * Math.pow(2, Y.fails)) * (0.8 + Math.random() * 0.4);
      status(navigator.onLine ? 'error' : 'offline', e.message); if (manual) throw e;
    } finally { Y.busy = false; }
  };
  /* handwriting from other tablets is fetched only when a poster or card needs it */
  Y.fetchInk = async function (ids, progress) {
    const need = ids.filter(i => !S.hasInk.has(i)); if (!need.length) return 0;
    let done = 0; const q = []; for (let i = 0; i < need.length; i += 8) q.push(need.slice(i, i + 8));
    const run = async () => {
      let b; while ((b = q.shift())) {
        const r = await call({ action: 'entries', ids: b.join(',') }, null, 90000), metas = [], inks = [];
        for (const e of r.entries) {
          if (!e.ink) continue; const c = S.entries.get(e.id); if (!c) continue;
          inks.push(Object.assign({}, e.ink, { id: e.id })); metas.push(c);
        }
        if (metas.length) await S.saveMany(metas, inks);
        done += b.length; if (progress) progress(done / need.length);
      }
    };
    await Promise.all([run(), run()]); return ids.filter(i => !S.hasInk.has(i)).length;
  };
  Y.start = function () {
    setInterval(() => Y.now(), 30000);
    addEventListener('online', () => { Y.nextTry = 0; Y.now(); }); addEventListener('offline', () => status('offline'));
    document.addEventListener('visibilitychange', () => { if (!document.hidden) Y.now(); });
    setTimeout(() => Y.now(), 1500);
  };
  Y.soon = () => { clearTimeout(Y._t); Y._t = setTimeout(() => Y.now(), 2500); };
})(self);
