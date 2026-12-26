/* Shared interface helpers: toasts, modals, PIN pad, downloads, export worker client. */
(function (g) {
  'use strict';
  const OT = g.OT, S = OT.store;
  const $ = OT.$ = (q, r) => (r || document).querySelector(q);
  OT.$$ = (q, r) => Array.from((r || document).querySelectorAll(q));
  const esc = OT.esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  OT.fmtTime = t => new Date(t).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  OT.cardOpts = () => { const s = S.settings; return { theme: s.poster.theme, inkColor: s.inkColor, drPrefix: s.drPrefix, staff: s.staff, logo: s.poster.logo, title: s.poster.title, subtitle: s.poster.subtitle, date: s.poster.date, footer: s.poster.footer }; };

  OT.toast = function (msg, o) {
    o = o || {}; const t = document.createElement('div'); t.className = 'toast ' + (o.kind || ''); t.innerHTML = '<span>' + esc(msg) + '</span>';
    const kill = () => { t.classList.add('out'); setTimeout(() => t.remove(), 250); };
    if (o.action) { const b = document.createElement('button'); b.textContent = o.action; b.onclick = () => { kill(); o.run(); }; t.append(b); }
    OT.$$('.toast').forEach(x => { if (!x.querySelector('button') || o.action) x.remove(); }); $('#toasts').append(t);
    setTimeout(kill, o.ms || 3800); return kill;
  };
  /* modal(html) -> { el, close, done } ; buttons with data-r resolve the promise with that value */
  let closeCurrent = null;
  OT.modal = function (html, o) {
    o = o || {}; if (closeCurrent) closeCurrent(null);
    const m = $('#modal'); m.innerHTML = '<div class="sheet ' + (o.cls || '') + '" role="dialog" aria-modal="true">' + html + '</div>'; m.hidden = false;
    let res; const done = new Promise(r => res = r);
    const close = closeCurrent = v => { if (closeCurrent !== close) return; closeCurrent = null; m.hidden = true; m.innerHTML = ''; m.onclick = null; res(v); };
    m.onclick = e => { const b = e.target.closest('[data-r]'); if (b) close(b.dataset.r); else if (e.target === m && !o.sticky) close(null); };
    return { el: m.firstChild, close, done };
  };
  OT.confirm = (title, text, ok, danger) => OT.modal('<h3>' + esc(title) + '</h3><p>' + esc(text) + '</p><div class="row end"><button class="btn ghost" data-r="">Cancel</button><button class="btn ' + (danger ? 'danger' : 'primary') + '" data-r="1">' + esc(ok) + '</button></div>').done.then(Boolean);

  /* PIN pad */
  let wrong = 0, lockUntil = 0;
  OT.askPin = function () {
    if (Date.now() < lockUntil) { OT.toast('Too many wrong PINs. Try again in ' + Math.ceil((lockUntil - Date.now()) / 1000) + ' seconds.', { kind: 'bad' }); return Promise.resolve(false); }
    let pin = ''; const m = OT.modal('<h3>Admin PIN</h3><div class="dots" id="dots"></div><div class="keys">' + [1, 2, 3, 4, 5, 6, 7, 8, 9, '⌫', 0, 'OK'].map(k => '<button class="key' + (k === 'OK' ? ' ok' : '') + '" data-k="' + k + '">' + k + '</button>').join('') + '</div>', { cls: 'pin' });
    const dots = () => { $('#dots', m.el).innerHTML = Array.from({ length: Math.max(4, pin.length) }, (_, i) => '<i class="' + (i < pin.length ? 'f' : '') + '"></i>').join(''); }; dots();
    const hit = async k => {
      if (k === '⌫') pin = pin.slice(0, -1); else if (k === 'OK') {
        if (await OT.checkPin(pin)) { wrong = 0; m.close('ok'); return; }
        pin = ''; m.el.classList.remove('shake'); void m.el.offsetWidth; m.el.classList.add('shake');
        if (++wrong >= 5) { wrong = 0; lockUntil = Date.now() + 30000; m.close(null); OT.toast('Too many wrong PINs. Wait 30 seconds.', { kind: 'bad' }); return; }
      } else if (pin.length < 8) pin += k;
      dots();
    };
    m.el.addEventListener('click', e => { const b = e.target.closest('.key'); if (b) hit(b.dataset.k); });
    const kd = e => { if (/^\d$/.test(e.key)) hit(e.key); else if (e.key === 'Backspace') hit('⌫'); else if (e.key === 'Enter') { e.preventDefault(); hit('OK'); } else if (e.key === 'Escape') m.close(null); };
    addEventListener('keydown', kd); return m.done.then(v => { removeEventListener('keydown', kd); return v === 'ok'; });
  };

  OT.download = function (blob, name) {
    const a = document.createElement('a'), u = URL.createObjectURL(blob); a.href = u; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000);
  };

  /* worker client. A crashed worker (for example out of memory) is replaced automatically. */
  let W = null, n = 0; const wait = new Map();
  function worker() {
    if (W) return W; W = new Worker('js/worker.js');
    W.onmessage = e => { const d = e.data, j = wait.get(d.job); if (!j) return; if ('progress' in d) { if (j.onp) j.onp(d.progress, d.label); return; } wait.delete(d.job); d.error ? j.rej(new Error(d.error)) : j.res(d.result); };
    W.onerror = e => { e.preventDefault(); const err = new Error('The export stopped, probably because the device ran out of memory. Try PDF or a lower DPI.'); wait.forEach(j => j.rej(err)); wait.clear(); W.terminate(); W = null; };
    return W;
  }
  OT.job = function (cmd, m, onp) { const job = ++n; const p = new Promise((res, rej) => wait.set(job, { res, rej, onp })); worker().postMessage(Object.assign({ job, cmd }, m)); p.job = job; return p; };
  OT.cancelJob = id => { if (W) W.postMessage({ cancel: id }); };

  /* progress dialog for any export; makes sure handwriting from other tablets is present first */
  OT.exporting = async function (title, ids, cmd, msg) {
    const m = OT.modal('<h3>' + esc(title) + '</h3><div class="prog"><i></i></div><p class="muted" id="plabel">Starting</p><div class="row end"><button class="btn ghost" id="pcancel">Cancel</button></div>', { sticky: true });
    let stop = false, jid = 0; const set = (p, l) => { const b = $('.prog i', m.el); if (b) { b.style.width = Math.round(p * 100) + '%'; $('#plabel', m.el).textContent = l; } };
    $('#pcancel', m.el).onclick = () => { stop = true; if (jid) OT.cancelJob(jid); m.close(null); };
    try {
      const missing = ids.filter(i => !S.hasInk.has(i));
      if (missing.length) {
        if (!S.settings.url) throw new Error(missing.length + ' cards were signed on another tablet. Import that tablet’s backup file, or connect sync, then try again.');
        const left = await OT.sync.fetchInk(ids, p => set(p * 0.3, 'Downloading handwriting from the other tablets'));
        if (left) OT.toast(left + ' cards have no handwriting on the server yet. Sync the other tablets and export again.', { kind: 'bad', ms: 9000 });
      }
      if (stop) return null;
      const p = OT.job(cmd, Object.assign({ ids, stamp: S.stamp, opts: OT.cardOpts() }, msg), (v, l) => set(v, l)); jid = p.job;
      const r = await p; if (stop) return null; m.close(1); OT.download(r.blob, r.name);
      OT.toast(r.name + ' saved to Downloads (' + (r.blob.size > 1e6 ? (r.blob.size / 1e6).toFixed(1) + ' MB' : Math.ceil(r.blob.size / 1000) + ' KB') + ')', { kind: 'good', ms: 6000 }); return r;
    } catch (e) { if (!stop) { m.close(null); OT.toast(e.message, { kind: 'bad', ms: 9000 }); } return null; }
  };
  OT.makeThumbs = ids => { const l = ids.filter(i => S.hasInk.has(i)); return l.length ? OT.job('thumbs', { ids: l, opts: OT.cardOpts() }).catch(() => {}) : Promise.resolve(); };

  /* card preview as inline vector, cached until something about it changes */
  const svgs = new Map();
  OT.cardSVG = async function (e) {
    const o = OT.cardOpts(), k = [e.id, e.updatedAt, e.inkAt, !!e.ink, o.theme, o.inkColor, o.drPrefix, o.staff].join('|');
    if (e.id !== 'preview' && svgs.has(k)) return svgs.get(k);
    const sc = OT.buildCard(e, o); await OT.resolveFallbacks(sc, 8); const s = OT.sceneToSVG(sc, 'mm', true);
    if (e.id !== 'preview') { if (svgs.size > 60) svgs.delete(svgs.keys().next().value); svgs.set(k, s); } return s;
  };
})(self);
