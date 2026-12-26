/* Heavy work (posters, PDF, ZIP, big images, thumbnails) runs here so the screens never freeze. */
'use strict';
importScripts('../vendor/fflate.js', 'logo.js', 'fontdata.js', 'core.js', 'poster.js', 'db.js');
const cancelled = new Set();
const say = (job, p, label) => postMessage({ job, progress: p, label });
const yieldNow = () => new Promise(r => setTimeout(r));
const check = job => { if (cancelled.has(job)) throw new Error('Cancelled'); };
const enc = new TextEncoder();

async function raster(sc, k, type, dpi, transparent) {
  await OT.resolveFallbacks(sc, k);
  const c = new OffscreenCanvas(Math.max(1, Math.round(sc.w * k)), Math.max(1, Math.round(sc.h * k)));
  const x = c.getContext('2d'); if (!x) throw new Error('This image is too large for the device. Choose a lower DPI or use PDF.');
  if (type === 'image/jpeg' && !transparent) { x.fillStyle = '#ffffff'; x.fillRect(0, 0, c.width, c.height); }
  OT.sceneToCanvas(sc, x, k);
  const b = await c.convertToBlob({ type, quality: 0.93 }); c.width = c.height = 1;
  return OT.setDpi(new Uint8Array(await b.arrayBuffer()), Math.round(dpi), type);
}
async function pack(files) { // files: [name, bytes]; already-compressed data is stored, SVG is deflated
  const parts = []; let fail;
  const z = new fflate.Zip((err, d) => { if (err) fail = err; else parts.push(d); });
  for (const [n, b] of files) { const f = /\.svg$/.test(n) ? new fflate.ZipDeflate(n, { level: 6 }) : new fflate.ZipPassThrough(n); z.add(f); f.push(b, true); }
  z.end(); if (fail) throw fail; return new Blob(parts, { type: 'application/zip' });
}
let lastFull = { key: '', list: [] };
async function load(ids, stamp) { // small cache so re-layout while designing does not re-read storage
  const key = stamp + '|' + ids.join();
  if (lastFull.key !== key) lastFull = { key, list: await OT.db.full(ids) };
  return lastFull.list;
}

const jobs = {
  async preview(m) {
    const list = OT.sortEntries(await load(m.ids, m.stamp), m.opts.sort), pages = OT.splitPosters(list, m.opts.maxPer);
    const p = OT.clamp(m.page || 0, 0, pages.length - 1), sc = OT.buildPoster(pages[p], m.opts, p, pages.length);
    const k = Math.min(m.maxW / sc.w, m.maxH / sc.h); await OT.resolveFallbacks(sc, k);
    const c = new OffscreenCanvas(Math.max(1, Math.round(sc.w * k)), Math.max(1, Math.round(sc.h * k)));
    OT.sceneToCanvas(sc, c.getContext('2d'), k);
    const bmp = c.transferToImageBitmap(); return [{ bmp, page: p, pages: pages.length }, [bmp]];
  },
  async poster(m) {
    const list = OT.sortEntries(await load(m.ids, m.stamp), m.opts.sort), pages = OT.splitPosters(list, m.opts.maxPer), N = pages.length;
    const ext = m.format, base = m.name, files = [], pdf = ext === 'pdf' ? new OT.PDF(m.opts.title) : null;
    for (let p = 0; p < N; p++) {
      check(m.job); say(m.job, p / N, 'Drawing poster ' + (p + 1) + ' of ' + N); await yieldNow();
      const sc = OT.buildPoster(pages[p], m.opts, p, N), nm = base + (N > 1 ? '_' + (p + 1) + 'of' + N : '') + '.' + ext;
      if (pdf) { await OT.resolveFallbacks(sc); await pdf.page(sc, async f => { say(m.job, (p + f * 0.95) / N, 'Writing vector PDF'); await yieldNow(); check(m.job); }); }
      else if (ext === 'svg') { await OT.resolveFallbacks(sc); files.push([nm, enc.encode(OT.sceneToSVG(sc, 'mm'))]); }
      else { say(m.job, (p + 0.3) / N, 'Rendering image at ' + m.dpi + ' DPI'); files.push([nm, await raster(sc, m.dpi / 25.4, ext === 'png' ? 'image/png' : 'image/jpeg', m.dpi)]); }
    }
    if (pdf) return [{ blob: new Blob([pdf.bytes()], { type: 'application/pdf' }), name: base + '.pdf' }];
    if (files.length === 1) return [{ blob: new Blob([files[0][1]], { type: { svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg' }[ext] }), name: files[0][0] }];
    say(m.job, 0.98, 'Packing ZIP'); return [{ blob: await pack(files), name: base + '_' + ext + '.zip' }];
  },
  async cards(m) { // one or many doctors; kind: pdf | a4 | svg | png | sigpng | sigsvg
    const files = [], used = new Map(), N = m.ids.length;
    for (let i = 0; i < N; i++) {
      check(m.job); say(m.job, i / N, 'Doctor ' + (i + 1) + ' of ' + N); if (i % 4 === 0) await yieldNow();
      const e = (await OT.db.full([m.ids[i]]))[0]; if (!e) continue;
      let nm = OT.fileName(OT.displayName(e.name, m.opts.drPrefix, e.specialty)); const c = (used.get(nm) || 0) + 1; used.set(nm, c); if (c > 1) nm += '_' + c;
      const K = m.kind, title = OT.displayName(e.name, m.opts.drPrefix, e.specialty);
      if (K === 'pdf' || K === 'a4') {
        const sc = K === 'a4' ? OT.buildPoster([e], Object.assign({}, m.opts, { w: 297, h: 210 }), 0, 1) : OT.buildCard(e, m.opts);
        await OT.resolveFallbacks(sc); const p = new OT.PDF(title); await p.page(sc); files.push([nm + '.pdf', p.bytes(), 'application/pdf']);
      } else if (K === 'svg' || K === 'png') {
        const sc = OT.buildCard(e, m.opts);
        if (K === 'svg') { await OT.resolveFallbacks(sc); files.push([nm + '.svg', enc.encode(OT.sceneToSVG(sc, 'mm')), 'image/svg+xml']); }
        else files.push([nm + '.png', await raster(sc, 300 / 25.4, 'image/png', 300, true), 'image/png']);
      } else {
        const sc = OT.buildSignature(e, m.opts); if (!sc) continue;
        if (K === 'sigsvg') files.push([nm + '_signature.svg', enc.encode(OT.sceneToSVG(sc, 'mm')), 'image/svg+xml']);
        else files.push([nm + '_signature.png', await raster(sc, 400 / 25.4, 'image/png', 400, true), 'image/png']);
      }
    }
    if (!files.length) throw new Error('Nothing to download yet');
    if (files.length === 1 && !m.zip) return [{ blob: new Blob([files[0][1]], { type: files[0][2] }), name: files[0][0] }];
    say(m.job, 0.98, 'Packing ZIP'); return [{ blob: await pack(files), name: m.name + '.zip' }];
  },
  async thumbs(m) {
    for (const id of m.ids) {
      const e = (await OT.db.full([id]))[0]; if (!e || !e.ink) continue;
      const sc = OT.buildCard(e, Object.assign({}, m.opts, { flat: true })), k = 264 / sc.w; await OT.resolveFallbacks(sc, k);
      const c = new OffscreenCanvas(264, Math.round(sc.h * k)); OT.sceneToCanvas(sc, c.getContext('2d'), k);
      await OT.db.setThumb(id, await c.convertToBlob({ type: 'image/png' })); await yieldNow();
    }
    return [{ done: m.ids.length }];
  }
};
let chain = Promise.resolve(); // one job at a time keeps memory low
let newestPreview = 0;
onmessage = ev => {
  const m = ev.data;
  if (m.cancel) { cancelled.add(m.cancel); return; }
  if (m.cmd === 'preview') newestPreview = m.job;
  chain = chain.then(async () => {
    if (m.cmd === 'preview' && m.job !== newestPreview) { postMessage({ job: m.job, result: null }); return; }
    try { OT.staffList = m.opts.staff || ''; check(m.job); const [r, t] = await jobs[m.cmd](m); postMessage({ job: m.job, result: r }, t || []); }
    catch (e) { postMessage({ job: m.job, error: e && e.message || String(e) }); }
    cancelled.delete(m.job);
  });
};
