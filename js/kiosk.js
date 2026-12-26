/* The signing flow. Everything here works from memory and local storage only. */
(function (g) {
  'use strict';
  const OT = g.OT, S = OT.store, $ = OT.$, $$ = OT.$$, esc = OT.esc;
  const K = OT.kiosk = { screen: 'welcome', cur: null }; const pads = {};
  const PAGE = 12; let view = { q: '', spec: '', letter: '', limit: PAGE }, thanksT = 0, saving = false;

  /* ----- navigation ----- */
  function go(name) {
    if (K.screen === name) return; $('#s-' + K.screen).classList.remove('on'); K.screen = name; $('#s-' + name).classList.add('on');
    $('#bar').classList.toggle('on', name === 'find' || name === 'walk');
    for (const p of Object.values(pads)) p.fit(); $('#toasts').innerHTML = ''; if (document.activeElement && name !== 'find' && name !== 'walk') document.activeElement.blur(); touch();
  }
  function reset() {
    clearTimeout(thanksT); K.cur = null; view = { q: '', spec: '', letter: '', limit: PAGE }; $('#q').value = ''; $('#wn').value = $('#ws').value = '';
    Object.values(pads).forEach(p => p.clear()); $('#results').innerHTML = ''; walkMode('type'); walkTitle('Dr.'); go('welcome');
  }
  K.reset = reset;

  /* ----- welcome ----- */
  function texts() {
    const s = S.settings; $('#w-title').textContent = s.title; $('#w-sub').textContent = s.subtitle; $('#w-date').textContent = s.date;
    document.documentElement.dataset.theme = s.dark ? 'dark' : 'light'; $('meta[name=theme-color]').content = s.dark ? '#070E26' : '#F4F8FF'; chips();
  }
  function chips() {
    const on = navigator.onLine, p = S.pending(), y = OT.sync.state, demo = S.doctors.some(d => d.demo) || [...S.entries.values()].some(e => e.demo);
    const h = '<span class="chip ' + (on ? 'ok' : 'warn') + '"><i></i>' + (on ? 'Online' : 'Offline') + '</span>' +
      '<span class="chip' + (p ? ' warn' : '') + (y === 'syncing' ? ' spin' : '') + '">' + (p ? p + ' waiting to sync' : S.settings.url ? 'All synced' : 'Saved on tablet') + '</span>' +
      '<span class="chip">Tablet ' + esc(S.settings.tabletId) + '</span>' + (demo ? '<span class="chip warn">Demo data loaded</span>' : '');
    $$('[data-chips]').forEach(c => { if (c._h !== h) c.innerHTML = c._h = h; });
  }

  /* ----- find name ----- */
  function start() { go('find'); $('#q').focus(); render(); }
  function specChips() {
    const c = new Map(); S.doctors.forEach(d => { if (d.specialty) c.set(d.specialty, (c.get(d.specialty) || 0) + 1); });
    const top = [...c].sort((a, b) => b[1] - a[1]).slice(0, 14); $('#spec').hidden = top.length < 2;
    $('#spec').innerHTML = '<button data-s="" class="on">All</button>' + top.map(([s]) => '<button data-s="' + esc(OT.norm(s)) + '">' + esc(s) + '</button>').join('');
    $('#spec-list').innerHTML = [...c.keys()].slice(0, 200).map(s => '<option value="' + esc(s) + '">').join('');
  }
  function render() {
    const box = $('#results'), v = view, idle = !v.q && !v.spec && !v.letter;
    $('#q-x').hidden = !v.q; $$('#az button').forEach(b => b.classList.toggle('on', b.textContent === v.letter)); $$('#spec button').forEach(b => b.classList.toggle('on', b.dataset.s === v.spec));
    if (!S.doctors.length) { box.innerHTML = '<div class="none"><h3>The doctor list has not been loaded on this tablet</h3><p>Tap “My name isn’t here” to add your name, or ask the event desk.</p></div>'; return; }
    if (idle) { box.innerHTML = '<div class="none"><h3>Start typing your first or last name</h3><p>You can also use your initials, or pick a letter below.</p></div>'; return; }
    const t = performance.now(), r = OT.search(S.index, v);
    if (!r.total) { box.innerHTML = '<div class="none"><h3>No match for “' + esc(v.q || v.letter) + '”</h3><p>Try fewer letters, or tap “My name isn’t here”.</p></div>'; K.ms = performance.now() - t; return; }
    box.innerHTML = r.items.map(d => { const e = S.signedEntry(d); return '<button class="res' + (e ? ' signed' : '') + '" data-id="' + d.id + '"><span><b>' + esc(full(e && !OT.splitTitle(d.name, d.specialty)[0] ? e : d)) + '</b><small>' + esc(d.specialty) + '</small></span>' + (e ? '<em>' + (e.allowResign ? 'Sign again' : 'Signed') + '</em>' : '') + '</button>'; }).join('') +
      (r.total > r.items.length ? '<button class="res more" id="more">Show more (' + (r.total - r.items.length) + ' left)</button>' : '');
    K.ms = performance.now() - t;
  }
  function pick(d) {
    const e = S.signedEntry(d);
    if (e && !e.allowResign) { OT.toast(full(d) + ' has already signed. To sign again, please ask the event desk.', { ms: 5000 }); return; }
    K.cur = { id: e ? e.id : OT.uid(), prev: e || null, doctorId: d.id, name: d.name, specialty: d.specialty, walkIn: false }; toSign();
  }
  const full = c => OT.displayName(c.name, S.settings.drPrefix, c.specialty);
  function toSign() {
    const c = K.cur, ask = !c.written && OT.needsTitle(c.name, c.specialty); c.title = '';
    if (ask && c.prev) c.title = OT.splitTitle(c.prev.name, c.specialty)[0];
    $('#title-pick').hidden = !ask; showTitle(); go('sign'); buttons();
  }
  function showTitle() {
    const c = K.cur; $$('#title-pick button').forEach(b => b.classList.toggle('on', b.dataset.v === c.title)); $('#title-pick').classList.remove('ask');
    $('#who-name').textContent = c.written ? 'Your message and signature' : (c.title ? c.title + ' ' : '') + full(c); $('#who-spec').textContent = c.specialty || '';
  }

  /* ----- walk-in ----- */
  let wmode = 'type', wtitle = 'Dr.'; const walkTitle = v => { wtitle = v; $$('#walk-title button').forEach(b => b.classList.toggle('on', b.dataset.v === v)); };
  function walkMode(m) { wmode = m; $$('#walk-mode button').forEach(b => b.classList.toggle('on', b.dataset.v === m)); $('#walk-type').hidden = m !== 'type'; $('#walk-write').hidden = m === 'type'; pads.name && pads.name.fit(); pads.spec && pads.spec.fit(); }
  function walkNext() {
    if (wmode === 'type') {
      const typed = OT.cleanName($('#wn').value), name = OT.splitTitle(typed)[0] ? typed : wtitle + ' ' + typed, specialty = OT.cleanName($('#ws').value);
      if (OT.norm(typed).length < 2) { OT.toast('Please enter your name.'); $('#wn').focus(); return; }
      const same = S.doctors.filter(d => OT.norm(d.name) === OT.norm(name)); // typed name is on the list after all
      if (same.length === 1 && (!specialty || OT.norm(specialty) === OT.norm(same[0].specialty))) return pick(same[0]);
      const id = OT.doctorId(name, specialty), e = S.signed.get(id);
      if (e && !e.allowResign) { OT.toast('This name has already signed. To sign again, please ask the event desk.', { ms: 5000 }); return; }
      K.cur = { id: e ? e.id : OT.uid(), prev: e || null, doctorId: id, name, specialty, walkIn: true };
    } else {
      if (pads.name.empty) { OT.toast('Please write your name in the first box.'); return; }
      const id = OT.uid(); K.cur = { id, prev: null, doctorId: 'w_' + id, name: 'Handwritten name', specialty: '', walkIn: true, written: true };
    }
    toSign();
  }

  /* ----- pads ----- */
  function buttons() { const c = pads.comment, s = pads.signature; $('#c-undo').disabled = $('#c-clear').disabled = c.empty; $('#g-undo').disabled = $('#g-clear').disabled = s.empty; }
  async function submit() {
    const c = K.cur; if (saving || !c) return;
    if (!$('#title-pick').hidden && !c.title) { $('#title-pick').classList.add('ask'); OT.toast('Please choose Mr. or Ms. first.'); return; }
    if (pads.signature.length < 40) { OT.toast('Please sign in the lower box.'); return; }
    if (pads.comment.empty && !await OT.confirm('Submit without a message?', 'The upper box is empty.', 'Submit')) return;
    if (saving || K.cur !== c) return; saving = true; $('#g-ok').disabled = true;
    const w = c.written, ink = { comment: pads.comment.data(), signature: pads.signature.data(), nameInk: w ? pads.name.data() : null, specInk: w ? pads.spec.data() : null };
    const t = performance.now(), now = Math.max(Date.now(), c.prev ? c.prev.updatedAt + 1 : 0), name = (c.title ? c.title + ' ' : '') + c.name;
    const meta = { id: c.id, doctorId: c.doctorId, name, specialty: c.specialty, createdAt: c.prev ? c.prev.createdAt : now, updatedAt: now, inkAt: now, tabletId: S.settings.tabletId, walkIn: c.walkIn, written: !!w, nameTyped: false, allowResign: false, deleted: false, syncStatus: 'pending' };
    try { await S.save(meta, ink); }
    catch (e) { console.error(e); OT.toast('Could not save. Your writing is still here, please tap Submit again. (' + (e && e.message) + ')', { kind: 'bad', ms: 9000 }); return; }
    finally { saving = false; $('#g-ok').disabled = false; }
    K.saveMs = performance.now() - t; $('#t-name').textContent = (w ? 'Your' : full(meta) + ', your') + ' message is now part of our inauguration wall.';
    go('thanks'); confetti(); thanksT = setTimeout(reset, 4000); OT.makeThumbs([meta.id]); OT.sync.soon();
  }
  function confetti() {
    const cv = $('#confetti'); if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const w = cv.width = innerWidth, h = cv.height = innerHeight, x = cv.getContext('2d'), col = ['#0033FF', '#0099FF', '#FF4001', '#6B6C00', '#C9A24A'];
    const P = Array.from({ length: 90 }, (_, i) => { const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2, v = 7 + Math.random() * 11; return { x: w / 2, y: h * 0.45, vx: Math.cos(a) * v * 1.5, vy: Math.sin(a) * v, r: Math.random() * 6, s: 5 + Math.random() * 7, c: col[i % 5] }; });
    let n = 0; (function f() { x.clearRect(0, 0, w, h); if (n++ > 150 || K.screen !== 'thanks') { cv.width = cv.height = 1; return; } for (const p of P) { p.x += p.vx; p.y += p.vy; p.vy += 0.3; p.vx *= 0.985; p.r += 0.12; x.save(); x.globalAlpha = Math.max(0, 1 - n / 150); x.translate(p.x, p.y); x.rotate(p.r); x.fillStyle = p.c; x.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); x.restore(); } requestAnimationFrame(f); })();
  }

  /* ----- unattended tablet: return to welcome so the next doctor starts fresh ----- */
  let lastTouch = Date.now(), idleOpen = false; const touch = () => { lastTouch = Date.now(); };
  setInterval(() => {
    if (K.screen === 'welcome' || K.screen === 'thanks' || !$('#admin').hidden || idleOpen || Date.now() - lastTouch < 180000) return;
    idleOpen = true; let left = 25; const m = OT.modal('<h3>Still signing?</h3><p>This screen will reset in <b id="idle-n">25</b> seconds.</p><div class="row end"><button class="btn primary" data-r="1">I’m still here</button></div>', { sticky: true });
    const t = setInterval(() => { left--; const n = $('#idle-n'); if (n) n.textContent = left; if (left <= 0) m.close('reset'); }, 1000);
    m.done.then(v => { clearInterval(t); idleOpen = false; touch(); if (v === 'reset') reset(); });
  }, 5000);

  /* ----- kiosk hardening ----- */
  function harden() {
    addEventListener('contextmenu', e => { if (!e.target.closest('input,textarea')) e.preventDefault(); });
    addEventListener('pointerdown', touch, true); addEventListener('keydown', touch, true); addEventListener('dragstart', e => e.preventDefault());
    addEventListener('gesturestart', e => e.preventDefault()); addEventListener('wheel', e => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
    // a palm resting on a button right after writing must not press it
    let downType = ''; addEventListener('pointerdown', e => { downType = e.pointerType; }, true);
    addEventListener('click', e => { if (downType === 'touch' && !S.settings.allowFinger && $('#s-' + K.screen).classList.contains('ink') && performance.now() - OT.lastPen < 450) { e.stopPropagation(); e.preventDefault(); } }, true);
    history.pushState(null, ''); addEventListener('popstate', () => history.pushState(null, '')); // Android back button
    let lock = null; const wake = async () => { try { if (!document.hidden && 'wakeLock' in navigator && (!lock || lock.released)) lock = await navigator.wakeLock.request('screen'); } catch (e) {} };
    wake(); document.addEventListener('visibilitychange', wake); addEventListener('pointerup', wake);
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    addEventListener('unhandledrejection', e => console.error(e.reason));
  }

  function bind() {
    const on = (id, f) => { $(id).addEventListener('click', f); };
    on('#b-start', start); const cancel = async () => { if (K.cur && (!pads.comment.empty || !pads.signature.empty) && !await OT.confirm('Discard this card?', 'The message and signature on this tablet will be cleared.', 'Discard', true)) return; reset(); }; on('#b-cancel', cancel);
    on('#b-dark', () => S.set({ dark: !S.settings.dark })); on('#b-admin', async () => { if (await OT.askPin()) OT.admin.open(); });
    $('#q').addEventListener('input', e => { view.q = e.target.value; view.letter = ''; view.limit = PAGE; $('#results').scrollTop = 0; render(); });
    $('#q').addEventListener('keydown', e => { if (e.key === 'Enter') e.target.blur(); });
    on('#q-x', () => { $('#q').value = view.q = ''; view.limit = PAGE; render(); $('#q').focus(); });
    $('#az').innerHTML = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map(c => '<button>' + c + '</button>').join('');
    on('#az', e => { const b = e.target.closest('button'); if (!b) return; view.letter = view.letter === b.textContent ? '' : b.textContent; view.q = $('#q').value = ''; view.limit = PAGE; $('#q').blur(); $('#results').scrollTop = 0; render(); });
    on('#spec', e => { const b = e.target.closest('button'); if (!b) return; view.spec = b.dataset.s; view.limit = PAGE; $('#results').scrollTop = 0; render(); });
    on('#results', e => { const b = e.target.closest('button'); if (!b) return; if (b.id === 'more') { view.limit += 24; render(); return; } const d = S.byId.get(b.dataset.id); if (d) pick(d); });
    on('#b-notlisted', () => { if (view.q && !$('#wn').value) $('#wn').value = view.q; go('walk'); walkMode(wmode); if (wmode === 'type') $('#wn').focus(); });
    on('#walk-mode', e => { const b = e.target.closest('button'); if (b) walkMode(b.dataset.v); }); on('#walk-back', () => { go('find'); render(); }); on('#walk-next', walkNext);
    $('#wn').addEventListener('keydown', e => { if (e.key === 'Enter') $('#ws').focus(); }); $('#ws').addEventListener('keydown', e => { if (e.key === 'Enter') walkNext(); });
    const finger = () => OT.toast('Please write with the S Pen.');
    pads.comment = new OT.Pad($('#pad-comment'), { onChange: buttons, onFinger: finger, rows: 3 }); pads.signature = new OT.Pad($('#pad-signature'), { onChange: buttons, onFinger: finger, guides: 'sign', base: 3.8 });
    pads.name = new OT.Pad($('#pad-name'), { onFinger: finger, rows: 1 }); pads.spec = new OT.Pad($('#pad-spec'), { onFinger: finger, rows: 1 }); K.pads = pads;
    $$('[data-clear]').forEach(b => b.addEventListener('click', () => pads[b.dataset.clear].clear()));
    on('#c-undo', () => pads.comment.undo()); on('#c-clear', () => pads.comment.clear()); on('#g-undo', () => pads.signature.undo()); on('#g-clear', () => pads.signature.clear());
    on('#g-back', () => { if (K.cur.walkIn) go('walk'); else { go('find'); render(); } }); on('#g-ok', submit); on('#g-cancel', cancel); on('#t-done', reset);
    on('#title-pick', e => { const b = e.target.closest('button'); if (b) { K.cur.title = b.dataset.v; showTitle(); } }); on('#walk-title', e => { const b = e.target.closest('button'); if (b) walkTitle(b.dataset.v); });
    S.on('settings', p => { texts(); Object.values(pads).forEach(x => { x.fit(); x.redraw(); }); }); S.on('entries', chips); S.on('sync', chips); S.on('doctors', () => { specChips(); chips(); if (K.screen === 'find') render(); });
    addEventListener('online', chips); addEventListener('offline', chips);
  }

  async function boot() {
    $$('[data-logo]').forEach(i => { i.src = OT.LOGO_PNG; });
    try { await S.load(); }
    catch (e) { console.error(e); OT.modal('<h3>Storage is not available</h3><p>This browser cannot save signatures (' + esc(e.message || e) + '). Open the app in Chrome, not in a private window, and check free space.</p><div class="row end"><button class="btn primary" data-r="1">Try again</button></div>', { sticky: true }).done.then(() => location.reload()); }
    bind(); texts(); specChips(); harden(); OT.sync.start(); K.ready = performance.now(); document.body.classList.add('ready');
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('service-worker.js').then(r => { OT.sw = r; const chk = w => { if (w) w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) { OT.updateReady = true; S.emit('update'); } }); }; if (r.waiting && navigator.serviceWorker.controller) OT.updateReady = true; r.addEventListener('updatefound', () => chk(r.installing)); }).catch(e => console.warn('Offline cache unavailable', e));
  }
  boot();
})(self);
