/* PIN-protected admin panel. */
(function (g) {
  'use strict';
  const OT = g.OT, S = OT.store, db = OT.db, $ = OT.$, $$ = OT.$$, esc = OT.esc, root = $('#admin');
  const A = OT.admin = { tab: 'dash' }; let urls = [], off = [];
  const TABS = { dash: 'Dashboard', doctors: 'Doctor list', entries: 'Signatures', poster: 'Poster', backup: 'Backup', settings: 'Settings', test: 'Test tools' };
  const nm = e => e.written && !e.nameTyped ? 'Handwritten name' : OT.displayName(e.name, S.settings.drPrefix, e.specialty);
  const freeUrls = () => { urls.forEach(u => URL.revokeObjectURL(u)); urls = []; };

  A.open = function () {
    root.hidden = false; $('#kiosk').hidden = true;
    root.innerHTML = '<nav class="rail"><div class="logo-plate"><img src="' + OT.LOGO_PNG + '" alt="Marengo Asia Hospitals"></div>' + Object.entries(TABS).map(([k, v]) => '<button data-tab="' + k + '">' + v + '</button>').join('') + '<button class="exit" data-exit>Back to signing</button></nav><main id="pane"></main>';
    root.onclick = e => { const b = e.target.closest('[data-tab],[data-exit]'); if (!b) return; if ('exit' in b.dataset) A.close(); else A.show(b.dataset.tab); };
    off = [S.on('entries', () => live()), S.on('sync', () => live()), S.on('doctors', () => A.tab === 'doctors' && docRows()), S.on('update', () => A.tab === 'settings' && A.show('settings'))]; A.show('dash');
  };
  A.close = function () { off.forEach(f => f()); off = []; freeUrls(); root.hidden = true; root.innerHTML = ''; $('#kiosk').hidden = false; OT.kiosk.reset(); };
  A.show = function (t) { A.tab = t; freeUrls(); $$('[data-tab]', root).forEach(b => b.classList.toggle('on', b.dataset.tab === t)); const p = $('#pane'); p.className = 'pane-' + t; p.scrollTop = 0; p.innerHTML = '<h2>' + TABS[t] + '</h2>'; views[t](p); };
  let lt = 0; const live = () => { clearTimeout(lt); lt = setTimeout(() => { if (root.hidden) return; if (A.tab === 'dash') dash(); else if (A.tab === 'entries') entRows(); else if (A.tab === 'poster') pv(); }, 250); };
  const add = (p, h) => { const d = document.createElement('div'); d.innerHTML = h; while (d.firstChild) p.append(d.firstChild); };
  const pager = (id, page, pages) => pages < 2 ? '' : '<div class="pager" id="' + id + '"><button class="btn sm" data-p="' + (page - 1) + '"' + (page ? '' : ' disabled') + '>Previous</button><span>Page ' + (page + 1) + ' of ' + pages + '</span><button class="btn sm" data-p="' + (page + 1) + '"' + (page < pages - 1 ? '' : ' disabled') + '>Next</button></div>';
  const views = {};
  const syncText = () => { const y = OT.sync, p = S.pending(); return !S.settings.url ? ['Not connected', 'Signatures are safe on this tablet. Add the Apps Script URL in Settings to sync.', 'warn'] : y.state === 'error' ? ['Sync problem', y.error + (p ? ' ' + p + ' waiting; retrying automatically.' : ''), 'bad'] : y.state === 'offline' ? ['Offline', p + ' waiting. They will sync when the internet returns.', 'warn'] : y.state === 'syncing' ? ['Syncing', p + ' waiting', ''] : [p ? p + ' waiting' : 'All synced', y.lastOk ? 'Last sync ' + OT.fmtTime(y.lastOk) : 'Not synced yet', p ? 'warn' : 'ok']; };
  async function syncNow(b) { b.disabled = true; try { await OT.sync.now(true); OT.toast('Sync complete', { kind: 'good' }); } catch (e) { OT.toast(e.message, { kind: 'bad', ms: 8000 }); } b.disabled = false; }

  /* ---------- dashboard ---------- */
  let dq = '';
  views.dash = p => {
    add(p, '<div class="tiles" id="tiles"></div><div class="card"><div class="row"><h3 class="grow">Who has signed</h3><input id="dq" class="inp" type="search" placeholder="Search name or specialty" value="' + esc(dq) + '"></div><div id="dlist"></div></div>');
    $('#dq').oninput = e => { dq = e.target.value; dlist(); }; dash();
  };
  function dash() {
    const l = S.live(), t = {}; l.forEach(e => { t[e.tabletId] = (t[e.tabletId] || 0) + 1; }); const listed = S.doctors.filter(d => S.signedEntry(d)).length, y = syncText();
    $('#tiles').innerHTML = '<div class="tile"><small>Signed</small><b>' + l.length + '</b><span>' + (S.doctors.length ? listed + ' of ' + S.doctors.length + ' on the list' + (l.length - listed > 0 ? ', plus ' + (l.length - listed) + ' not on the list' : '') : 'No doctor list loaded') + '</span></div>' +
      '<div class="tile"><small>By tablet</small><div class="tabs3">' + ([...new Set([1, 2, 3, ...Object.keys(t).map(Number)])].map(k => '<span><b>' + (t[k] || 0) + '</b>Tablet ' + k + '</span>').join('')) + '</div></div>' +
      '<div class="tile ' + y[2] + '"><small>Sync</small><b class="txt">' + esc(y[0]) + '</b><span>' + esc(y[1]) + '</span><button class="btn sm primary" id="syncnow">Sync now</button></div>';
    $('#syncnow').onclick = e => syncNow(e.target); dlist();
  }
  const match = (e, q) => !q || (OT.norm(nm(e)) + ' ' + OT.norm(e.specialty)).includes(q);
  function dlist() {
    const q = OT.norm(dq), l = S.live().filter(e => match(e, q)).sort((a, b) => b.updatedAt - a.updatedAt);
    $('#dlist').innerHTML = l.length ? '<table><thead><tr><th>Name</th><th>Specialty</th><th>Time</th><th>Tablet</th><th>Status</th></tr></thead><tbody>' + l.slice(0, 60).map(e => '<tr><td>' + esc(nm(e)) + '</td><td>' + esc(e.specialty) + '</td><td>' + OT.fmtTime(e.updatedAt) + '</td><td>' + esc(e.tabletId) + '</td><td>' + ({ synced: 'Synced', pending: 'Waiting', demo: 'Demo' }[e.syncStatus] || '') + '</td></tr>').join('') + '</tbody></table>' + (l.length > 60 ? '<p class="muted">Showing the latest 60. Search to find others.</p>' : '') : '<p class="muted">' + (dq ? 'No match.' : 'No signatures yet.') + '</p>';
  }

  /* ---------- doctors ---------- */
  let docq = '', dpage = 0;
  views.doctors = p => {
    add(p, '<div class="row wrap"><button class="btn primary" id="d-paste">Paste from Excel</button><button class="btn" id="d-file">Upload CSV or Excel</button><button class="btn" id="d-sheet">Load from Google Sheet</button><button class="btn" id="d-pub">Send this list to all tablets</button><button class="btn" id="d-add">Add one doctor</button><input type="file" id="d-in" accept=".csv,.tsv,.txt,.xlsx" hidden></div>' +
      '<p class="muted" id="d-info"></p><div class="card"><div class="row"><input id="docq" class="inp grow" type="search" placeholder="Search the list" value="' + esc(docq) + '"><button class="btn sm ghost" id="d-exp">Download CSV</button><button class="btn sm ghost danger-t" id="d-clr">Clear list</button></div><div id="doclist"></div></div>');
    $('#d-paste').onclick = () => {
      const m = OT.modal('<h3>Paste from Excel</h3><p>Copy the Name and Specialty columns in Excel, then paste here. A header row is fine.</p><textarea id="ptxt" rows="9" placeholder="Name [tab] Specialty"></textarea><div class="row end"><button class="btn ghost" data-r="">Cancel</button><button class="btn primary" id="pgo">Check list</button></div>', { cls: 'wide', sticky: true });
      $('#ptxt').focus(); $('#pgo').onclick = () => { const l = OT.parseText($('#ptxt').value); if (!l.length) return OT.toast('No names found in the pasted text.'); m.close(1); importPreview(l, 'Pasted list'); };
    };
    $('#d-file').onclick = () => $('#d-in').click();
    $('#d-in').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { const l = await OT.readDoctorFile(f); if (!l.length) throw new Error('No names found in this file.'); importPreview(l, f.name); } catch (x) { OT.toast(x.message || 'Could not read this file.', { kind: 'bad', ms: 7000 }); } };
    $('#d-sheet').onclick = async e => { e.target.disabled = true; try { const r = await OT.sync.call({ action: 'doctors' }); if (!r.doctors.length) throw new Error('The “Doctors” tab in the Google Sheet is empty.'); importPreview(r.doctors.map(d => ({ name: d[0], specialty: d[1] })), 'Google Sheet', r.version); } catch (x) { OT.toast(x.message, { kind: 'bad', ms: 7000 }); } e.target.disabled = false; };
    $('#d-pub').onclick = async e => { const n = S.doctors.filter(d => !d.demo).length; if (!n) return OT.toast('Import a list first.'); if (!await OT.confirm('Send ' + n + ' doctors to all tablets?', 'This replaces the “Doctors” tab in the Google Sheet. The other tablets pick it up at their next sync.', 'Send')) return; e.target.disabled = true; try { await OT.sync.publishDoctors(); OT.toast('List sent. Other tablets will update within a minute.', { kind: 'good' }); } catch (x) { OT.toast(x.message, { kind: 'bad', ms: 7000 }); } e.target.disabled = false; docRows(); };
    $('#d-add').onclick = () => editDoc(null);
    $('#d-exp').onclick = () => { const q = s => '"' + String(s).replace(/"/g, '""') + '"'; OT.download(new Blob(['\uFEFFName,Specialty\r\n' + S.doctors.map(d => q(d.name) + ',' + q(d.specialty)).join('\r\n')], { type: 'text/csv' }), 'Doctor_List.csv'); };
    $('#d-clr').onclick = async () => { if (S.doctors.length && await OT.confirm('Clear the doctor list on this tablet?', 'Signatures already collected are not affected.', 'Clear list', true)) { const old = S.doctors; await S.setDoctors([], { source: '' }); OT.toast('List cleared', { action: 'Undo', run: () => S.setDoctors(old, {}), ms: 8000 }); } };
    $('#docq').oninput = e => { docq = e.target.value; dpage = 0; docRows(); };
    $('#doclist').onclick = e => { const pg = e.target.closest('[data-p]'), b = e.target.closest('[data-ed],[data-del]'); if (pg) { dpage = +pg.dataset.p; docRows(); return; } if (!b) return; const d = S.byId.get(b.dataset.ed || b.dataset.del); if (!d) return; if (b.dataset.ed) editDoc(d); else { const old = S.doctors; S.setDoctors(S.doctors.filter(x => x !== d), {}).then(() => OT.toast(d.name + ' removed from the list', { action: 'Undo', run: () => S.setDoctors(old, {}), ms: 8000 })); } };
    docRows();
  };
  function docRows() {
    if (!$('#doclist')) return; const i = S.listInfo;
    $('#d-info').textContent = S.doctors.length ? S.doctors.length + ' doctors on this tablet' + (i.source ? ', from ' + i.source : '') + ', updated ' + OT.fmtTime(i.updatedAt) + '.' : 'No list yet. Paste or upload it once, then send it to all tablets.';
    const r = OT.search(S.index, { q: docq, limit: 50, offset: dpage * 50 });
    $('#doclist').innerHTML = r.total ? '<table><thead><tr><th>Name</th><th>Specialty</th><th></th></tr></thead><tbody>' + r.items.map(d => '<tr><td>' + esc(OT.displayName(d.name, S.settings.drPrefix, d.specialty)) + (OT.needsTitle(d.name, d.specialty) && !S.signedEntry(d) ? ' <em class="warn-t">Mr./Ms. asked when signing</em>' : '') + (S.signedEntry(d) ? ' <em class="ok-t">signed</em>' : '') + '</td><td>' + esc(d.specialty) + '</td><td class="r"><button class="btn sm ghost" data-ed="' + d.id + '">Edit</button><button class="btn sm ghost danger-t" data-del="' + d.id + '">Delete</button></td></tr>').join('') + '</tbody></table>' + pager('dp', dpage, Math.ceil(r.total / 50)) : '<p class="muted">' + (docq ? 'No match.' : 'The list is empty.') + '</p>';
  }
  function editDoc(d) {
    const m = OT.modal('<h3>' + (d ? 'Edit doctor' : 'Add doctor') + '</h3><label>Title<select class="inp" id="et">' + ['', 'Dr.', 'Mr.', 'Ms.', 'Mrs.', 'Prof.'].map(t => '<option value="' + t + '"' + (d && OT.splitTitle(d.name, d.specialty)[0] === t ? ' selected' : '') + '>' + (t || 'Automatic') + '</option>').join('') + '</select></label><label>Full name<input class="inp" id="en" value="' + esc(d ? OT.splitTitle(d.name, d.specialty)[1] : '') + '"></label><label>Specialty<input class="inp" id="es" list="spec-list" value="' + esc(d ? d.specialty : '') + '"></label><div class="row end"><button class="btn ghost" data-r="">Cancel</button><button class="btn primary" id="eok">Save</button></div>');
    $('#en').focus(); $('#eok').onclick = async () => {
      const n = { name: OT.cleanName(($('#et').value && !OT.splitTitle($('#en').value)[0] ? $('#et').value + ' ' : '') + $('#en').value), specialty: OT.cleanName($('#es').value) }; if (!OT.norm(n.name)) return OT.toast('Enter a name.');
      const id = OT.doctorId(n.name, n.specialty); if (S.byId.has(id) && (!d || d.id !== id)) return OT.toast('This doctor is already on the list.');
      const e = d && S.signed.get(d.id); m.close(1); await S.setDoctors(d ? S.doctors.map(x => x === d ? n : x) : S.doctors.concat(n), {}); if (e) await S.edit(e.id, { doctorId: id, name: n.name, specialty: n.specialty }); OT.toast('Saved', { kind: 'good' });
    };
  }
  function importPreview(items, src, version) {
    const a = OT.analyseImport(items, S.doctors), li = (l, f) => l.slice(0, 40).map(f).join('');
    const m = OT.modal('<h3>Check before importing</h3><p>' + esc(src) + '</p><div class="stats"><div><b>' + a.all.length + '</b>doctors found</div><div><b>' + a.fresh.length + '</b>new</div><div><b>' + a.dupList.length + '</b>already on the list</div><div><b>' + a.dupFile.length + '</b>repeated rows skipped</div></div>' +
      (a.similar.length ? '<details open><summary>' + a.similar.length + (a.similar.length > 1 ? ' names appear' : ' name appears') + ' twice with a different specialty (both will be kept)</summary><ul>' + li(a.similar, ([x, y]) => '<li>' + esc(x.name) + ': ' + esc(x.specialty || 'none') + ' / ' + esc(y.specialty || 'none') + '</li>') + '</ul></details>' : '') +
      '<div class="scroll"><table><thead><tr><th>Name</th><th>Specialty</th></tr></thead><tbody>' + li(a.all, d => '<tr><td>' + esc(OT.displayName(d.name, S.settings.drPrefix, d.specialty)) + '</td><td>' + esc(d.specialty) + '</td></tr>') + '</tbody></table></div>' + (a.all.length > 40 ? '<p class="muted">First 40 of ' + a.all.length + ' shown.</p>' : '') +
      '<div class="row end"><button class="btn ghost" data-r="">Cancel</button>' + (S.doctors.length ? '<button class="btn" data-r="replace">Replace current list</button><button class="btn primary" data-r="add">Add ' + a.fresh.length + ' new</button>' : '<button class="btn primary" data-r="replace">Import ' + a.all.length + ' doctors</button>') + '</div>', { cls: 'wide', sticky: true });
    m.done.then(async v => { if (!v) return; const info = { source: src }; if (version && v === 'replace') info.version = version; await S.setDoctors(v === 'add' ? S.doctors.concat(a.fresh) : a.all, info); OT.toast(S.doctors.length + ' doctors ready to search', { kind: 'good' }); });
  }

  /* ---------- signatures ---------- */
  let eq = '', epage = 0, esort = 'time';
  const KINDS = { pdf: 'Card PDF', a4: 'A4 PDF with event header', svg: 'Card SVG', png: 'Card PNG', sigpng: 'Signature only PNG', sigsvg: 'Signature only SVG' };
  views.entries = p => {
    add(p, '<div class="row wrap"><input id="eq" class="inp grow" type="search" placeholder="Search name or specialty" value="' + esc(eq) + '"><select id="es-sort" class="inp"><option value="time">Latest first</option><option value="alpha">Name</option><option value="specialty">Specialty</option></select><select id="zk" class="inp">' + Object.entries(KINDS).map(([k, v]) => '<option value="' + k + '">' + v + '</option>').join('') + '</select><button class="btn primary" id="zip">Download all (ZIP)</button></div><div id="elist"></div>');
    $('#es-sort').value = esort; $('#eq').oninput = e => { eq = e.target.value; epage = 0; entRows(); }; $('#es-sort').onchange = e => { esort = e.target.value; epage = 0; entRows(); };
    $('#zip').onclick = () => { const l = OT.sortEntries(S.live(), 'alpha'), k = $('#zk').value; if (!l.length) return OT.toast('No signatures yet.'); OT.exporting('Preparing ' + l.length + ' files', l.map(e => e.id), 'cards', { kind: k, zip: true, name: 'OT_Signature_Cards_' + k }); };
    $('#elist').onclick = e => { const pg = e.target.closest('[data-p]'), b = e.target.closest('[data-e]'); if (pg) { epage = +pg.dataset.p; entRows(); $('#pane').scrollTop = 0; } else if (b) openEntry(b.dataset.e); }; entRows();
  };
  async function entRows() {
    const box = $('#elist'); if (!box) return; const q = OT.norm(eq); let l = S.live().filter(e => match(e, q));
    l = esort === 'time' ? l.sort((a, b) => b.updatedAt - a.updatedAt) : OT.sortEntries(l, esort); const pages = Math.ceil(l.length / 24); epage = Math.min(epage, Math.max(0, pages - 1));
    const show = l.slice(epage * 24, epage * 24 + 24), dup = new Map(); S.live().forEach(e => dup.set(e.doctorId, (dup.get(e.doctorId) || 0) + 1));
    freeUrls(); box.innerHTML = show.length ? '<div class="cards">' + show.map(e => '<button class="ecard" data-e="' + e.id + '"><span class="th" data-th="' + e.id + '">' + (S.hasInk.has(e.id) ? '' : 'On tablet ' + esc(e.tabletId)) + '</span><b>' + esc(nm(e)) + '</b><small>' + esc(e.specialty || ' ') + '</small><small>' + OT.fmtTime(e.updatedAt) + (e.allowResign ? ' · may sign again' : '') + (dup.get(e.doctorId) > 1 ? ' · <em class="warn-t">signed twice</em>' : '') + '</small></button>').join('') + '</div>' + pager('ep', epage, pages) : '<p class="muted">' + (eq ? 'No match.' : 'No signatures yet.') + '</p>';
    const miss = []; const put = async id => { const b = await db.thumb(id), t = $('[data-th="' + id + '"]'); if (!b) return false; if (t) { const u = URL.createObjectURL(b); urls.push(u); t.innerHTML = '<img src="' + u + '" alt="">'; } return true; };
    for (const e of show) if (S.hasInk.has(e.id) && !await put(e.id)) miss.push(e.id);
    if (miss.length) { await OT.makeThumbs(miss); for (const id of miss) await put(id); }
  }
  async function openEntry(id) {
    let e = S.entries.get(id); if (!e) return;
    const m = OT.modal('<div class="row"><h3 class="grow">' + esc(nm(e)) + '</h3><button class="ib" data-r="" aria-label="Close">&times;</button></div><div class="cardview" id="ev"><p class="muted">Loading handwriting</p></div>' +
      '<div class="row wrap"><label class="grow">Printed name<input class="inp" id="ren" value="' + esc(e.written && !e.nameTyped ? '' : e.name) + '" placeholder="' + (e.written ? 'Type to replace the handwritten name' : '') + '"></label><label class="grow">Specialty<input class="inp" id="res" value="' + esc(e.specialty) + '"></label><button class="btn" id="rsave">Save name</button></div>' +
      '<div class="row wrap">' + Object.entries(KINDS).map(([k, v]) => '<button class="btn sm" data-k="' + k + '">' + v + '</button>').join('') + '</div><div class="row end"><button class="btn ghost danger-t" id="edel">Delete</button><button class="btn" id="eres">' + (e.allowResign ? 'Cancel re-sign' : 'Allow re-sign') + '</button></div>', { cls: 'wide' });
    const draw = async () => { const f = (await db.full([id]))[0]; if ($('#ev')) $('#ev').innerHTML = f && f.ink ? await OT.cardSVG(f) : '<p class="muted">The handwriting is still on tablet ' + esc(e.tabletId) + '. Sync that tablet or import its backup.</p>'; };
    m.el.addEventListener('click', ev => { const b = ev.target.closest('[data-k]'); if (b) OT.exporting('Preparing file', [id], 'cards', { kind: b.dataset.k }); });
    $('#rsave').onclick = async () => { const n = OT.cleanName($('#ren').value); if (!OT.norm(n)) return OT.toast('Enter a name.'); e = await S.edit(id, { name: n, specialty: OT.cleanName($('#res').value), nameTyped: true }); OT.toast('Name updated', { kind: 'good' }); draw(); OT.makeThumbs([id]).then(live); OT.sync.soon(); };
    $('#eres').onclick = async () => { const a = !e.allowResign; await S.edit(id, { allowResign: a }); m.close(1); OT.toast(a ? nm(e) + ' can sign again. The new card replaces this one.' : 'Re-sign cancelled', { kind: 'good' }); OT.sync.soon(); };
    $('#edel').onclick = async () => { await S.edit(id, { deleted: true }); m.close(1); OT.toast(nm(e) + ' deleted', { action: 'Undo', run: async () => { await S.edit(id, { deleted: false }); OT.sync.soon(); }, ms: 10000 }); setTimeout(() => OT.sync.soon(), 8000); };
    if (!S.hasInk.has(id) && S.settings.url) { try { await OT.sync.fetchInk([id]); } catch (x) {} } draw();
  }

  /* ---------- poster ---------- */
  const U = { in: 25.4, ft: 304.8, cm: 10, mm: 1 }, UN = { in: 'inches', ft: 'feet', cm: 'cm', mm: 'mm' };
  const PRE = [['A4', 210, 297, 'mm'], ['A3', 297, 420, 'mm'], ['A2', 420, 594, 'mm'], ['A1', 594, 841, 'mm'], ['A0', 841, 1189, 'mm'], ['4 × 3 ft', 4, 3, 'ft'], ['6 × 4 ft', 6, 4, 'ft']];
  let ppage = 0, ptimer = 0;
  const cap = () => /Android|Mobi/i.test(navigator.userAgent) ? 45e6 : 110e6;
  const mm = () => { const P = S.settings.poster; return [P.w * U[P.unit], P.h * U[P.unit]]; };
  const safeDpi = () => { const [w, h] = mm(), a = w * h / 645.16; return Math.max(10, Math.floor(Math.min(Math.sqrt(cap() / a), 16000 / (Math.max(w, h) / 25.4)))); };
  A.posterIds = () => { let l = S.live(); if (S.settings.poster.onePer) { const m = new Map(); l.forEach(e => { const o = m.get(e.doctorId); if (!o || o.updatedAt < e.updatedAt) m.set(e.doctorId, e); }); l = [...m.values()]; } return l.map(e => e.id); };
  A.posterOpts = () => { const P = S.settings.poster, [w, h] = mm(); return Object.assign(OT.cardOpts(), { w, h, sort: P.sort, maxPer: P.maxPer }); };
  const num = v => String(Math.round(v * 100) / 100);
  views.poster = p => {
    const P = S.settings.poster, seg = (id, o, v) => '<div class="seg" id="' + id + '">' + Object.entries(o).map(([k, l]) => '<button data-v="' + k + '"' + (String(v) === k ? ' class="on"' : '') + '>' + l + '</button>').join('') + '</div>';
    add(p, '<div class="designer"><div class="controls card">' +
      '<h4>Size</h4><div class="pre">' + PRE.map((x, i) => '<button class="btn sm" data-pre="' + i + '">' + x[0] + '</button>').join('') + '<button class="btn sm" data-pre="c">Custom</button></div>' +
      '<div class="row"><label>Width<input class="inp" id="pw" type="number" inputmode="decimal" min="0" step="any" value="' + num(P.w) + '"></label><button class="ib" id="swap" aria-label="Swap width and height">⇄</button><label>Height<input class="inp" id="ph" type="number" inputmode="decimal" min="0" step="any" value="' + num(P.h) + '"></label></div>' + seg('punit', UN, P.unit) +
      '<h4>Look</h4><div class="themes" id="pth">' + Object.entries(OT.THEMES).map(([k, t]) => '<button data-v="' + k + '" class="' + (P.theme === k ? 'on' : '') + '" style="background:linear-gradient(135deg,' + t.bg.join(',') + ')"><i style="background:' + t.card + ';border-color:' + t.edge + '"></i><span>' + t.label + '</span></button>').join('') + '</div>' +
      '<h4>Ink</h4>' + seg('pink', Object.fromEntries(Object.entries(OT.INKS).map(([k, v]) => [k, v[0]])), S.settings.inkColor) +
      '<h4>Order of cards</h4>' + seg('psort', { alpha: 'Name', specialty: 'Specialty', time: 'Signing order' }, P.sort) +
      '<label>Most cards on one poster <small>(blank for no limit)</small><input class="inp" id="pmax" type="number" min="1" step="1" inputmode="numeric" value="' + (P.maxPer || '') + '"></label>' +
      tog('plogo', 'Show hospital logo', P.logo) + tog('pone', 'One card per doctor (latest)', P.onePer) +
      '<h4>Text</h4><label>Title<input class="inp" data-t="title" value="' + esc(P.title) + '"></label><label>Subtitle<input class="inp" data-t="subtitle" value="' + esc(P.subtitle) + '"></label><label>Date<input class="inp" data-t="date" value="' + esc(P.date) + '"></label><label>Footer line<input class="inp" data-t="footer" value="' + esc(P.footer) + '"></label></div>' +
      '<div class="stage"><div class="card pvbox"><canvas id="pv" aria-label="Poster preview"></canvas></div><div id="pvinfo" class="pvinfo"></div>' +
      '<div class="card exp"><div class="row wrap">' + seg('pfmt', { pdf: 'PDF', svg: 'SVG', png: 'PNG', jpg: 'JPG' }, P.format) + '<select id="pdpi" class="inp">' + [72, 100, 150, 200, 300].map(d => '<option' + (d === P.dpi ? ' selected' : '') + ' value="' + d + '">' + d + ' DPI</option>').join('') + '</select><button class="btn primary grow" id="pexp">Export poster</button></div><p id="pwarn" class="muted"></p></div></div></div>');
    const save = o => { Object.assign(S.settings.poster, o); S.set({ poster: S.settings.poster }); pv(); };
    const segs = (id, f) => { $('#' + id).onclick = e => { const b = e.target.closest('button'); if (!b) return; $$('button', $('#' + id)).forEach(x => x.classList.toggle('on', x === b)); f(b.dataset.v); }; };
    const size = () => { const w = parseFloat($('#pw').value), h = parseFloat($('#ph').value), k = U[P.unit]; const ok = v => v * k >= 80 && v * k <= 15000; $('#pw').classList.toggle('err', !ok(w)); $('#ph').classList.toggle('err', !ok(h)); if (ok(w) && ok(h)) save({ w, h }); };
    $('#pw').oninput = $('#ph').oninput = size;
    $('#swap').onclick = () => { const a = $('#pw').value; $('#pw').value = $('#ph').value; $('#ph').value = a; size(); };
    segs('punit', u => { const k = U[P.unit] / U[u]; const w = P.w * k, h = P.h * k; P.unit = u; $('#pw').value = num(w); $('#ph').value = num(h); save({ w, h, unit: u }); });
    $('.pre').onclick = e => { const b = e.target.closest('[data-pre]'); if (!b) return; if (b.dataset.pre === 'c') { $('#pw').focus(); $('#pw').select(); return; } const x = PRE[b.dataset.pre]; P.unit = x[3]; $$('#punit button').forEach(y => y.classList.toggle('on', y.dataset.v === x[3])); $('#pw').value = x[1]; $('#ph').value = x[2]; size(); };
    segs('pth', v => { save({ theme: v }); }); segs('psort', v => save({ sort: v })); segs('pink', v => { S.set({ inkColor: v }); pv(); }); segs('pfmt', v => { save({ format: v }); });
    $('#pmax').oninput = e => save({ maxPer: Math.max(0, parseInt(e.target.value, 10) || 0) }); $('#plogo').onchange = e => save({ logo: e.target.checked }); $('#pone').onchange = e => save({ onePer: e.target.checked });
    $$('[data-t]').forEach(i => { i.oninput = () => save({ [i.dataset.t]: i.value }); }); $('#pdpi').onchange = e => save({ dpi: +e.target.value });
    $('.stage').addEventListener('click', e => { const b = e.target.closest('[data-p]'); if (b) { ppage = +b.dataset.p; pv(1); } });
    $('#pexp').onclick = () => { const ids = A.posterIds(); if (!ids.length) return OT.toast('No signatures yet. Use Test tools to try with demo data.'); const f = P.format, dpi = Math.min(P.dpi, safeDpi()); OT.exporting('Exporting poster as ' + f.toUpperCase(), ids, 'poster', { opts: A.posterOpts(), format: f, dpi, name: 'OT_Signature_Wall_' + num(P.w) + 'x' + num(P.h) + P.unit }); };
    pv(1);
  };
  const tog = (id, l, v) => '<label class="tog"><span>' + l + '</span><input type="checkbox" id="' + id + '"' + (v ? ' checked' : '') + '><i></i></label>';
  function pv(now) { clearTimeout(ptimer); ptimer = setTimeout(drawPv, now ? 0 : 220); }
  async function drawPv() {
    const c = $('#pv'); if (!c) return; const P = S.settings.poster, o = A.posterOpts(), ids = A.posterIds(), box = $('.pvbox'), d = Math.min(devicePixelRatio || 1, 2);
    const raster = P.format === 'png' || P.format === 'jpg', sd = safeDpi(), dpi = Math.min(P.dpi, sd); $('#pdpi').hidden = !raster;
    $$('.pre [data-pre]').forEach(b => { const x = PRE[b.dataset.pre]; b.classList.toggle('on', x ? Math.abs(x[1] * U[x[3]] - o.w) < 0.5 && Math.abs(x[2] * U[x[3]] - o.h) < 0.5 : !PRE.some(y => Math.abs(y[1] * U[y[3]] - o.w) < 0.5 && Math.abs(y[2] * U[y[3]] - o.h) < 0.5)); });
    $('#pwarn').className = raster && P.dpi > sd ? 'warn-t' : 'muted';
    $('#pwarn').textContent = raster ? (P.dpi > sd ? P.dpi + ' DPI at this size is too large for this device, so it will export at ' + sd + ' DPI. For large prints use PDF: it is sharp at any size.' : Math.round(o.w / 25.4 * dpi) + ' × ' + Math.round(o.h / 25.4 * dpi) + ' pixels.') : (P.format === 'pdf' ? 'Best for the print shop: exact size, sharp at any scale, all text already converted to outlines.' : 'Vector file for editing in Illustrator, CorelDRAW or Inkscape. Text is converted to outlines.');
    const pages = OT.splitPosters(ids, o.maxPer), n = pages[0].length; ppage = Math.min(ppage, pages.length - 1);
    const L = OT.posterLayout(n, Object.assign({ pages: pages.length }, o)), cw = L.G.w / 10, ch = L.G.h / 10; $('#pvinfo').innerHTML = ids.length ? '<span>' + ids.length + ' cards, ' + L.G.c + ' × ' + Math.ceil(n / L.G.c) + ' grid, each card ' + cw.toFixed(1) + ' × ' + ch.toFixed(1) + ' cm' + (cw < 5 ? '. <em class="warn-t">Handwriting will be hard to read at this card size: use a larger poster or limit the cards per poster.</em>' : '') + '</span>' + pager('pp', ppage, pages.length) : '<span>No signatures yet. Demo data is available in Test tools.</span>';
    const miss = ids.filter(i => !S.hasInk.has(i)).length; if (miss) $('#pvinfo').insertAdjacentHTML('beforeend', '<button class="btn sm" id="getink">Download handwriting for ' + miss + ' cards</button>');
    if ($('#getink')) $('#getink').onclick = async e => { e.target.disabled = true; try { if (!S.settings.url) throw new Error('Connect sync in Settings, or import the backup files from the other tablets.'); await OT.sync.fetchInk(ids); } catch (x) { OT.toast(x.message, { kind: 'bad', ms: 7000 }); } pv(1); };
    const mw = Math.max(100, box.clientWidth - 32), mh = Math.max(200, Math.min(innerHeight * 0.62, box.clientWidth));
    try { const r = await OT.job('preview', { ids, stamp: S.stamp, opts: o, page: ppage, maxW: mw * d, maxH: mh * d }); if (!r || !$('#pv')) return; c.width = r.bmp.width; c.height = r.bmp.height; c.style.width = r.bmp.width / d + 'px'; c.getContext('2d').drawImage(r.bmp, 0, 0); r.bmp.close(); } catch (e) { console.error(e); OT.toast('Preview failed: ' + e.message, { kind: 'bad' }); }
  }

  /* ---------- backup ---------- */
  views.backup = p => {
    add(p, '<div class="card"><h3>Export all</h3><p>Saves every signature on this tablet, with its handwriting, into one file. Do this on each tablet at the end of the event, even when sync is working.</p><button class="btn primary" id="bx">Export all</button></div><div class="card"><h3>Import from another tablet</h3><p>Choose one or more backup files. Signatures are merged by ID and the newest version is kept, so importing twice is safe.</p><button class="btn" id="bi">Choose files</button><input type="file" id="bf" accept=".json,application/json" multiple hidden></div>');
    $('#bx').onclick = async () => { try { const r = await S.backup(), d = new Date(), z = n => String(n).padStart(2, '0'); OT.download(r.blob, 'OT_Signatures_Tablet' + S.settings.tabletId + '_' + d.getFullYear() + z(d.getMonth() + 1) + z(d.getDate()) + '_' + z(d.getHours()) + z(d.getMinutes()) + '.json'); OT.toast(r.count + ' signatures exported to Downloads', { kind: 'good' }); } catch (e) { OT.toast('Export failed: ' + e.message, { kind: 'bad' }); } };
    $('#bi').onclick = () => $('#bf').click();
    $('#bf').onchange = async e => { for (const f of e.target.files) { try { let j; try { j = JSON.parse(await f.text()); } catch (x) { throw new Error('This file is not a valid backup.'); } const r = await S.restore(j); OT.toast(f.name + ': ' + r.merged + ' merged, ' + r.skipped + ' already up to date' + (r.docs ? ', ' + r.docs + ' doctors loaded' : ''), { kind: 'good', ms: 8000 }); } catch (x) { OT.toast(f.name + ': ' + x.message, { kind: 'bad', ms: 8000 }); } } e.target.value = ''; OT.sync.soon(); };
  };

  /* ---------- settings ---------- */
  views.settings = async p => {
    const s = S.settings;
    add(p, (OT.updateReady ? '<div class="card notice"><div class="row"><b class="grow">A new version of the app is ready</b><button class="btn primary" id="upd">Update now</button></div></div>' : '') +
      '<div class="card"><h3>This tablet</h3><div class="row"><span class="grow">Tablet number</span><div class="seg" id="s-tab">' + [1, 2, 3].map(n => '<button data-v="' + n + '"' + (s.tabletId === n ? ' class="on"' : '') + '>' + n + '</button>').join('') + '</div></div>' + tog('s-finger', 'Allow finger or mouse (testing only)', s.allowFinger) + tog('s-low', 'Low-latency pen (turn off if ink flickers)', s.lowLatency) + tog('s-dr', 'Add “Dr.” before doctors’ names', s.drPrefix) + '<label>Staff departments <small>(no “Dr.”; Mr./Ms. comes from the list or is chosen when signing)</small><input class="inp" id="s-staff" value="' + esc(s.staff) + '"></label><button class="btn" id="s-pen">Check pen position</button></div>' +
      '<div class="card"><h3>Google sync</h3><label>Apps Script Web App URL<input class="inp" id="s-url" type="url" autocomplete="off" spellcheck="false" placeholder="https://script.google.com/macros/s/…/exec" value="' + esc(s.url) + '"></label><label>Access key <small>(must match ACCESS_KEY in Code.gs; blank if you did not set one)</small><input class="inp" id="s-key" autocomplete="off" spellcheck="false" value="' + esc(s.key) + '"></label><div class="row wrap"><button class="btn primary" id="s-save">Save and test</button><button class="btn" id="s-all">Send and check everything again</button></div><p class="muted" id="s-msg"></p></div>' +
      '<div class="card"><h3>Welcome screen</h3><label>Event title<input class="inp" data-s="title" value="' + esc(s.title) + '"></label><label>Subtitle<input class="inp" data-s="subtitle" value="' + esc(s.subtitle) + '"></label><label>Date<input class="inp" data-s="date" value="' + esc(s.date) + '"></label></div>' +
      '<div class="card"><h3>Change PIN</h3><div class="row wrap"><label class="grow">New PIN (4 to 8 digits)<input class="inp" id="p1" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password"></label><label class="grow">Repeat<input class="inp" id="p2" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password"></label><button class="btn" id="psave">Change PIN</button></div>' + (s.pin ? '' : '<p class="warn-t">The PIN is still the default 1234.</p>') + '</div>' +
      '<p class="muted" id="s-info">Version ' + OT.VERSION + '</p>');
    $('#s-tab').onclick = e => { const b = e.target.closest('button'); if (b) { $$('#s-tab button').forEach(x => x.classList.toggle('on', x === b)); S.set({ tabletId: +b.dataset.v }); } };
    $('#s-finger').onchange = e => S.set({ allowFinger: e.target.checked }); $('#s-low').onchange = e => S.set({ lowLatency: e.target.checked }); $('#s-dr').onchange = e => S.set({ drPrefix: e.target.checked });
    $('#s-staff').onchange = e => S.set({ staff: e.target.value }); $('#s-pen').onclick = penCheck;
    $$('[data-s]').forEach(i => { i.onchange = () => S.set({ [i.dataset.s]: i.value.trim() }); });
    $('#s-save').onclick = async e => {
      const url = $('#s-url').value.trim(), msg = $('#s-msg'); if (url && !/^https:\/\//.test(url) && !/^http:\/\/localhost/.test(url)) { msg.textContent = 'The URL must start with https://'; return; }
      await S.set({ url, key: $('#s-key').value.trim() }); if (!url) { msg.textContent = 'Sync is off.'; return; }
      e.target.disabled = true; msg.textContent = 'Testing the connection'; try { const r = await OT.sync.call({ action: 'ping' }); msg.textContent = 'Connected. The Sheet holds ' + r.entries + ' signatures and ' + r.doctors + ' doctors.'; OT.sync.nextTry = 0; OT.sync.now(); } catch (x) { msg.textContent = x.message; } e.target.disabled = false;
    };
    $('#s-all').onclick = async e => { if (!s.url) return OT.toast('Add the URL first.'); await db.set('cursor', { url: '', seq: 0 }); await S.requeue(); syncNow(e.target); };
    $('#psave').onclick = async () => { const a = $('#p1').value; if (!/^\d{4,8}$/.test(a)) return OT.toast('Use 4 to 8 digits.'); if (a !== $('#p2').value) return OT.toast('The two PINs do not match.'); await S.set({ pin: await OT.pinHash(a) }); OT.toast('PIN changed on this tablet', { kind: 'good' }); A.show('settings'); };
    if ($('#upd')) $('#upd').onclick = () => { navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true }); const w = OT.sw && OT.sw.waiting; if (w) w.postMessage('skipWaiting'); else location.reload(); };
    const per = navigator.storage && navigator.storage.persisted ? await navigator.storage.persisted() : false, est = navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate() : {}; if ($('#s-info')) $('#s-info').textContent = 'Version ' + OT.VERSION + '. Storage protected from automatic clean-up: ' + (per ? 'yes' : 'no (install the app to the home screen)') + '. Used ' + ((est.usage || 0) / 1e6).toFixed(1) + ' MB. Works offline: ' + (navigator.serviceWorker && navigator.serviceWorker.controller ? 'ready' : 'after the next reload') + '.';
  };

  /* Five crosses are drawn on the same kind of canvas as the signing screen, so the measured gap is the one the writer sees. */
  function penCheck() {
    const m = OT.modal('<div class="row"><h3 class="grow">Check pen position</h3><button class="ib" data-r="" aria-label="Close">&times;</button></div><p id="pcm">Hold the S Pen as you normally write and touch the centre of each cross.</p><div class="pad pcheck" id="pcp"></div><div class="row end" id="pcb"></div>', { cls: 'wide', sticky: true });
    const T = [[0.2, 0.25], [0.8, 0.25], [0.5, 0.5], [0.2, 0.78], [0.8, 0.78]], hits = []; let i = 0;
    const paint = (x, w, h) => { if (i >= T.length) return; const X = T[i][0] * w, Y = T[i][1] * h; x.strokeStyle = '#0033FF'; x.lineWidth = 2; x.beginPath(); x.moveTo(X - 26, Y); x.lineTo(X + 26, Y); x.moveTo(X, Y - 26); x.lineTo(X, Y + 26); x.stroke(); };
    const onUp = p => { if (i >= T.length) return; const q = p.strokes[0][0]; hits.push([T[i][0] * p.cw - q.x, T[i][1] * p.ch - q.y]); i++; setTimeout(() => { if ($('#pcp')) { p.clear(); if (i >= T.length) finish(); } }, 180); };
    const pad = new OT.Pad($('#pcp'), { raw: true, guides: 'none', paint, onUp, onFinger: () => OT.toast('Please use the S Pen.') });
    const med = a => a.slice().sort((x, y) => x - y)[a.length >> 1]; let dx = 0, dy = 0;
    const finish = () => {
      dx = med(hits.map(h => h[0])); dy = med(hits.map(h => h[1])); const off = Math.hypot(dx, dy), spread = Math.max(...hits.map(h => Math.hypot(h[0] - dx, h[1] - dy)));
      const bad = spread > 14 || off > 40, fine = off < 2;
      $('#pcm').textContent = bad ? 'The touches were too far apart to measure. Please try again, slowly.' : fine ? 'The pen position is accurate (within ' + off.toFixed(1) + ' pixels). No correction is needed.' : 'The ink lands about ' + off.toFixed(0) + ' pixels from the nib. Tap Correct it to fix this on this tablet.';
      $('#pcb').innerHTML = '<button class="btn ghost" data-r="again">Try again</button>' + (bad ? '' : fine ? '<button class="btn primary" data-r="zero">Done</button>' : '<button class="btn primary" data-r="fix">Correct it</button>');
    };
    m.done.then(async v => {
      pad.destroy();
      if (v === 'again') penCheck(); else if (v === 'zero') await S.set({ penDx: 0, penDy: 0 });
      else if (v === 'fix') { await S.set({ penDx: Math.round(dx * 10) / 10, penDy: Math.round(dy * 10) / 10 }); OT.toast('Pen position corrected on this tablet', { kind: 'good' }); }
    });
  }

  /* ---------- test tools ---------- */
  views.test = p => {
    const has = S.doctors.some(d => d.demo) || [...S.entries.values()].some(e => e.demo);
    add(p, '<div class="card"><h3>Demo data</h3><p>Six sample surgeons with handwriting, to try the poster and downloads. Demo data never syncs and is left out of backups.</p><button class="btn primary" id="t-demo">Load demo data</button></div><div class="card"><h3>Stress test</h3><p>Loads 500 doctors and 150 signatures, then measures the speed on this device.</p><button class="btn primary" id="t-stress">Load stress-test data</button><div id="t-out"></div></div><div class="card"><h3>Remove</h3><p>' + (has ? 'Demo data is loaded. Remove it before the event starts.' : 'No demo data is loaded.') + '</p><button class="btn danger" id="t-clear"' + (has ? '' : ' disabled') + '>Remove all demo and test data</button></div>');
    const run = (b, f) => async () => { b.disabled = true; try { await f(); } catch (e) { console.error(e); OT.toast(e.message, { kind: 'bad' }); } b.disabled = false; };
    $('#t-demo').onclick = run($('#t-demo'), async () => { await OT.test.demo(); OT.toast('6 sample surgeons loaded', { kind: 'good', action: 'Open poster', run: () => A.show('poster') }); A.show('test'); });
    $('#t-stress').onclick = run($('#t-stress'), async () => { const out = $('#t-out'); const r = await OT.test.stress(t => { out.innerHTML = '<p class="muted">' + esc(t) + '</p>'; }); out.innerHTML = '<table><thead><tr><th>Test</th><th>Result</th><th>Target</th></tr></thead><tbody>' + r.map(x => '<tr><td>' + esc(x[0]) + '</td><td><b class="' + (x[3] === false ? 'warn-t' : 'ok-t') + '">' + esc(x[1]) + '</b></td><td>' + esc(x[2]) + '</td></tr>').join('') + '</tbody></table>'; $('#t-clear').disabled = false; });
    $('#t-clear').onclick = run($('#t-clear'), async () => { await OT.test.clear(); OT.toast('Demo and test data removed', { kind: 'good' }); A.show('test'); });
  };
})(self);
