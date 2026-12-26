/* OT Signature Wall - shared core (runs in the page AND in the export worker; no DOM access here). */
(function (g) {
  'use strict';
  const OT = g.OT = g.OT || {};
  OT.VERSION = '1.1.0';

  /* ---------- small helpers ---------- */
  OT.uid = function () {
    if (g.crypto && crypto.randomUUID) return crypto.randomUUID();
    const b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  };
  OT.hash = function (s) { // cyrb53: short, stable, identical on every tablet
    let a = 0xdeadbeef, b = 0x41c6ce57;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677);
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
  };
  OT.norm = function (s) { // lowercase, no accents, no punctuation, no leading "Dr"
    return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      .replace(/[.,'’`"()\[\]\-_/\\:;&+*]+/g, ' ')
      .replace(/^\s*(ડૉ|ડો|डॉ|डा)\s+/, '').replace(/^\s*(dr|doctor|prof|professor|mr|mrs|ms|miss)\s+/, '').replace(/^\s*(dr|doctor)\s+/, '')
      .replace(/\s+/g, ' ').trim();
  };
  OT.doctorId = (name, spec) => 'd_' + OT.hash(OT.norm(name) + '|' + OT.norm(spec));
  OT.cleanName = s => String(s || '').replace(/\s+/g, ' ').trim();
  /* Titles: Dr. for doctors; Mr./Ms./Mrs. for staff, taken from the list or chosen when signing */
  const TITLE = { dr: 'Dr.', doctor: 'Dr.', prof: 'Prof.', professor: 'Prof.', mr: 'Mr.', mrs: 'Mrs.', ms: 'Ms.', miss: 'Ms.' };
  OT.staffList = '';
  OT.isStaff = function (spec) { // the specialty starts with one of the staff words, e.g. "Admin", "Administration", "HR Dept"
    const s = OT.norm(spec); if (!s) return false;
    return OT.staffList.split(',').some(w => { w = OT.norm(w); return w && (w.length < 4 ? s === w || s.startsWith(w + ' ') : s.startsWith(w)); });
  };
  OT.splitTitle = function (name, spec) { // -> [title or '', name without title]
    const n = OT.cleanName(name), m = /^(dr|doctor|prof|professor|mr|mrs|ms|miss)\b(\.?)\s*(?=\S)/i.exec(n);
    if (!m) return ['', n];
    const rest = n.slice(m[0].length);
    if (/^(MR|MS)$/.test(m[1]) && !m[2] && rest !== rest.toUpperCase() && !OT.isStaff(spec)) return ['', n]; // "MS Patel": initials
    return [TITLE[m[1].toLowerCase()], rest];
  };
  OT.displayName = function (name, drPrefix, spec) {
    const n = OT.cleanName(name), [t, rest] = OT.splitTitle(n, spec);
    if (t) return t + ' ' + rest;
    if (!drPrefix || !n || OT.isStaff(spec) || /^(ડૉ|ડો|डॉ|डा)/.test(n) || /^(sr|sister|shri|smt)\b/i.test(n)) return n;
    return 'Dr. ' + n;
  };
  OT.needsTitle = (name, spec) => OT.isStaff(spec) && !OT.splitTitle(name, spec)[0];
  const r2 = v => Math.round(v * 100) / 100;
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  OT.clamp = clamp;

  /* ---------- handwriting ----------
     A pad result is { w, h, s:[ [x,y,p,t, x,y,p,t, ...], ... ] }
     x,y in 1/10 px, p = pressure 0-100, t = ms since the pad was opened. */
  const PSCALE = 5; // how strongly a pressure change resists simplification (px per full pressure)
  function rdp(pts, eps) {
    const n = pts.length;
    if (n < 3) return pts;
    const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1;
    const st = [[0, n - 1]], e2 = eps * eps;
    while (st.length) {
      const [a, b] = st.pop();
      const A = pts[a], B = pts[b];
      const dx = B.x - A.x, dy = B.y - A.y, dp = (B.p - A.p) * PSCALE;
      const L = dx * dx + dy * dy + dp * dp;
      let mx = -1, mi = -1;
      for (let i = a + 1; i < b; i++) {
        const P = pts[i], ex = P.x - A.x, ey = P.y - A.y, ep = (P.p - A.p) * PSCALE;
        const t = L ? clamp((ex * dx + ey * dy + ep * dp) / L, 0, 1) : 0;
        const qx = ex - t * dx, qy = ey - t * dy, qp = ep - t * dp;
        const d = qx * qx + qy * qy + qp * qp;
        if (d > mx) { mx = d; mi = i; }
      }
      if (mx > e2) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
    }
    return pts.filter((_, i) => keep[i]);
  }
  OT.packStrokes = function (strokes, w, h) {
    return {
      w: Math.round(w), h: Math.round(h),
      s: strokes.map(st => {
        const out = [];
        for (const p of rdp(st, 0.32)) out.push(Math.round(p.x * 10), Math.round(p.y * 10), Math.round(p.p * 100), Math.round(p.t));
        return out;
      })
    };
  };
  OT.hasInk = ink => !!(ink && ink.s && ink.s.length);
  OT.penWidth = (base, p) => base * (0.42 + 1.12 * Math.pow(clamp(p, 0, 1), 0.8));

  /* Turns strokes into at most ~16 stroked paths grouped by pen width.
     Coordinates are px with the bounding box moved to 0,0. Pure vector: stays sharp at any size. */
  OT.inkPaths = function (ink, base) {
    if (!OT.hasInk(ink)) return null;
    base = base || 3.2;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const s of ink.s) for (let i = 0; i < s.length; i += 4) {
      if (s[i] < x0) x0 = s[i]; if (s[i] > x1) x1 = s[i];
      if (s[i + 1] < y0) y0 = s[i + 1]; if (s[i + 1] > y1) y1 = s[i + 1];
    }
    const pad = base; x0 = x0 / 10 - pad; y0 = y0 / 10 - pad; x1 = x1 / 10 + pad; y1 = y1 / 10 + pad;
    const wMin = OT.penWidth(base, 0), wStep = (OT.penWidth(base, 1) - wMin) / 15;
    const buckets = new Map(), last = new Map();
    const add = (w, x, y, seg, ex, ey) => {
      const k = Math.round((w - wMin) / wStep);
      let b = buckets.get(k); if (!b) buckets.set(k, b = []);
      const l = last.get(k);
      if (!l || l[0] !== x || l[1] !== y) b.push('M' + x + ' ' + y);
      b.push(seg); last.set(k, [ex, ey]);
    };
    for (const s of ink.s) {
      const n = s.length / 4, X = i => r2(s[i * 4] / 10 - x0), Y = i => r2(s[i * 4 + 1] / 10 - y0), W = i => OT.penWidth(base, s[i * 4 + 2] / 100);
      if (n === 1) { add(W(0), X(0), Y(0), 'L' + r2(X(0) + 0.05) + ' ' + Y(0), 0, 0); continue; }
      const tan = i => { // unit tangent at an interior point, or null at a corner
        if (i <= 0 || i >= n - 1) return null;
        const ax = X(i) - X(i - 1), ay = Y(i) - Y(i - 1), bx = X(i + 1) - X(i), by = Y(i + 1) - Y(i);
        const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
        if (!la || !lb || (ax * bx + ay * by) / (la * lb) < -0.05) return null;
        const tx = ax / la + bx / lb, ty = ay / la + by / lb, l = Math.hypot(tx, ty);
        return [tx / l, ty / l];
      };
      let t0 = null;
      for (let i = 0; i < n - 1; i++) {
        const ax = X(i), ay = Y(i), bx = X(i + 1), by = Y(i + 1), t1 = tan(i + 1);
        const w = (W(i) + W(i + 1)) / 2, len = Math.hypot(bx - ax, by - ay);
        let seg;
        if (len < 1.2 || (!t0 && !t1)) seg = 'L' + bx + ' ' + by;
        else {
          const k = len / 3;
          const c1 = t0 ? [ax + t0[0] * k, ay + t0[1] * k] : [ax + (bx - ax) / 3, ay + (by - ay) / 3];
          const c2 = t1 ? [bx - t1[0] * k, by - t1[1] * k] : [bx - (bx - ax) / 3, by - (by - ay) / 3];
          seg = 'C' + r2(c1[0]) + ' ' + r2(c1[1]) + ' ' + r2(c2[0]) + ' ' + r2(c2[1]) + ' ' + bx + ' ' + by;
        }
        add(w, ax, ay, seg, bx, by); t0 = t1;
      }
    }
    const paths = [];
    for (const [k, b] of buckets) paths.push({ w: r2(wMin + k * wStep), d: b.join('') });
    return { w: x1 - x0, h: y1 - y0, paths };
  };

  /* ---------- paths and outlined text ---------- */
  const glyphCache = new Map();
  function parseGlyph(d) { // absolute M/L/H/V/Q/Z -> [[cmd, ...nums]]
    const out = []; let cx = 0, cy = 0;
    const re = /([MLHVQZ])([^MLHVQZ]*)/g; let m;
    while ((m = re.exec(d))) {
      const n = (m[2].match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
      const c = m[1];
      if (c === 'Z') { out.push(['Z']); continue; }
      const step = c === 'Q' ? 4 : (c === 'H' || c === 'V') ? 1 : 2;
      for (let i = 0; i < n.length; i += step) {
        if (c === 'H') { cx = n[i]; out.push(['L', cx, cy]); }
        else if (c === 'V') { cy = n[i]; out.push(['L', cx, cy]); }
        else if (c === 'Q') { cx = n[i + 2]; cy = n[i + 3]; out.push(['Q', n[i], n[i + 1], cx, cy]); }
        else { cx = n[i]; cy = n[i + 1]; out.push([i ? 'L' : c, cx, cy]); }
      }
    }
    return out;
  }
  const canOutline = (font, str) => { const G = OT.FONTS[font].g; for (const c of str) if (!G[c]) return false; return true; };
  OT.measure = function (font, str, size, ls) {
    const F = OT.FONTS[font]; let w = 0, prev = '';
    if (!canOutline(font, str)) return [...str].length * size * 0.56; // refined later by the raster fallback
    for (const c of str) { w += F.g[c][0] + (F.k[prev + c] || 0); prev = c; }
    return w * size / F.upm + (ls || 0) * Math.max(0, [...str].length - 1);
  };
  function textPath(font, str, x, y, size, ls) {
    const F = OT.FONTS[font], s = size / F.upm, out = []; let pen = x, prev = '';
    const f = v => Math.round(v * 1000) / 1000;
    for (const c of str) {
      const key = font + c; let gl = glyphCache.get(key);
      if (!gl) glyphCache.set(key, gl = parseGlyph(F.g[c][1]));
      pen += (F.k[prev + c] || 0) * s; prev = c;
      for (const q of gl) {
        if (q[0] === 'Z') { out.push('Z'); continue; }
        let t = q[0];
        for (let i = 1; i < q.length; i += 2) t += (i > 1 ? ' ' : '') + f(pen + q[i] * s) + ' ' + f(y - q[i + 1] * s);
        out.push(t);
      }
      pen += F.g[c][0] * s + (ls || 0);
    }
    return out.join('');
  }

  /* ---------- scene: one drawing model, three outputs (SVG, PDF, canvas) ---------- */
  function Scene(w, h) { this.w = w; this.h = h; this.items = []; }
  OT.Scene = Scene;
  Scene.prototype = {
    rect(x, y, w, h, o) { this.items.push(Object.assign({ t: 'rect', x, y, w, h, r: 0 }, o)); return this; },
    path(d, o) { this.items.push(Object.assign({ t: 'path', d, x: 0, y: 0, s: 1 }, o)); return this; },
    text(font, str, x, y, size, o) {
      o = o || {}; str = String(str || ''); if (!str) return this;
      const w = OT.measure(font, str, size, o.ls);
      const left = o.anchor === 'middle' ? x - w / 2 : o.anchor === 'end' ? x - w : x;
      if (canOutline(font, str)) this.items.push({ t: 'path', d: textPath(font, str, left, y, size, o.ls), x: 0, y: 0, s: 1, fill: o.fill, op: o.op });
      else this.items.push({ t: 'fallback', font, str, x, y, size, anchor: o.anchor, fill: o.fill, op: o.op, maxW: o.maxW });
      return this;
    },
    /* shrink to fit, then ellipsis */
    fitText(font, str, x, y, size, maxW, o) {
      o = Object.assign({ min: 0.6 }, o); str = String(str || '');
      let w = OT.measure(font, str, size, o.ls), sz = size;
      if (w > maxW) { sz = Math.max(size * o.min, size * maxW / w); if (o.ls) o.ls = o.ls * sz / size; }
      if (OT.measure(font, str, sz, o.ls) > maxW * 1.002 && canOutline(font, str)) {
        let c = [...str]; while (c.length > 1 && OT.measure(font, c.join('').trimEnd() + '…', sz, o.ls) > maxW) c.pop();
        str = c.join('').trimEnd() + '…';
      }
      o.maxW = maxW; this.text(font, str, x, y, sz, o); return sz;
    },
    ink(ip, box, o) { // fit ink inside box without distortion
      if (!ip) return this;
      o = o || {}; const s = Math.min(box.w / ip.w, box.h / ip.h, o.maxScale || Infinity);
      const ax = o.align === 'left' ? 0 : 0.5;
      this.items.push({ t: 'ink', ip, s, x: box.x + (box.w - ip.w * s) * ax, y: box.y + (box.h - ip.h * s) * 0.5, color: o.color || '#10204d' });
      return this;
    },
    logo(x, y, w) { const s = w / OT.LOGO.w; for (const l of OT.LOGO.layers) this.path(l.d, { x, y, s, fill: l.c }); return this; }
  };

  /* Names in scripts the bundled fonts don't cover (Gujarati, Hindi...) are drawn with the device font as a sharp image. */
  OT.resolveFallbacks = async function (scene, pxPerUnit) {
    for (const it of scene.items) {
      if (it.t !== 'fallback') continue;
      const fam = '600 100px "Noto Sans","Noto Sans Gujarati","Noto Sans Devanagari",sans-serif';
      let c = new OffscreenCanvas(8, 8), x = c.getContext('2d'); x.font = fam;
      const m = x.measureText(it.str); let size = it.size, w = m.width / 100 * size;
      if (it.maxW && w > it.maxW) { size *= it.maxW / w; w = it.maxW; }
      const k = clamp(size * (pxPerUnit || 12), 24, 260) / size;
      c = new OffscreenCanvas(Math.max(1, Math.ceil(w * k)), Math.ceil(size * 1.6 * k)); x = c.getContext('2d', { willReadFrequently: true });
      x.font = fam.replace('100px', (size * k) + 'px'); x.fillStyle = it.fill || '#000'; x.fillText(it.str, 0, size * 1.15 * k);
      const id = x.getImageData(0, 0, c.width, c.height);
      const buf = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
      let b = ''; for (let i = 0; i < buf.length; i += 8192) b += String.fromCharCode.apply(null, buf.subarray(i, i + 8192));
      Object.assign(it, { t: 'image', px: id, bmp: c, url: 'data:image/png;base64,' + btoa(b), iw: w, ih: size * 1.6,
        ix: it.anchor === 'middle' ? it.x - w / 2 : it.anchor === 'end' ? it.x - w : it.x, iy: it.y - size * 1.15 });
    }
    return scene;
  };

  const n3 = v => String(Math.round(v * 1000) / 1000), n5 = v => String(Math.round(v * 1e5) / 1e5);

  /* ----- SVG ----- */
  OT.sceneToSVG = function (sc, unit, bare) {
    const o = [], defs = []; let gid = 0;
    const u = 'g' + OT.hash(sc.w + 'x' + sc.h + ':' + sc.items.length + ':' + (sc.key || ''));
    for (const it of sc.items) {
      const op = it.op != null && it.op < 1 ? ' opacity="' + it.op + '"' : '';
      if (it.t === 'rect') {
        let fill = it.fill || 'none';
        if (it.grad) {
          const G = it.grad, id = u + (gid++);
          defs.push('<linearGradient id="' + id + '" gradientUnits="userSpaceOnUse" x1="' + n3(G.x1) + '" y1="' + n3(G.y1) + '" x2="' + n3(G.x2) + '" y2="' + n3(G.y2) + '">' +
            G.stops.map(s => '<stop offset="' + s[0] + '" stop-color="' + s[1] + '"/>').join('') + '</linearGradient>');
          fill = 'url(#' + id + ')';
        }
        o.push('<rect x="' + n3(it.x) + '" y="' + n3(it.y) + '" width="' + n3(it.w) + '" height="' + n3(it.h) + '"' + (it.r ? ' rx="' + n3(it.r) + '"' : '') + ' fill="' + fill + '"' +
          (it.stroke ? ' stroke="' + it.stroke + '" stroke-width="' + n3(it.sw) + '"' : '') + op + '/>');
      } else if (it.t === 'path') {
        const tr = it.x || it.y || it.s !== 1 ? ' transform="translate(' + n3(it.x) + ' ' + n3(it.y) + ') scale(' + n5(it.s) + ')"' : '';
        o.push('<path' + tr + ' fill="' + (it.fill || 'none') + '"' + (it.stroke ? ' stroke="' + it.stroke + '" stroke-width="' + n3(it.sw) + '"' : '') + op + ' d="' + it.d + '"/>');
      } else if (it.t === 'ink') {
        o.push('<g transform="translate(' + n3(it.x) + ' ' + n3(it.y) + ') scale(' + n5(it.s) + ')" fill="none" stroke="' + it.color + '" stroke-linecap="round" stroke-linejoin="round">' +
          it.ip.paths.map(p => '<path stroke-width="' + p.w + '" d="' + p.d + '"/>').join('') + '</g>');
      } else if (it.t === 'image') {
        o.push('<image x="' + n3(it.ix) + '" y="' + n3(it.iy) + '" width="' + n3(it.iw) + '" height="' + n3(it.ih) + '" href="' + it.url + '"' + op + '/>');
      }
    }
    return (bare ? '' : '<?xml version="1.0" encoding="UTF-8"?>\n') + '<svg xmlns="http://www.w3.org/2000/svg"' +
      (bare ? '' : ' width="' + n3(sc.w) + unit + '" height="' + n3(sc.h) + unit + '"') +
      ' viewBox="0 0 ' + n3(sc.w) + ' ' + n3(sc.h) + '">' + (defs.length ? '<defs>' + defs.join('') + '</defs>' : '') + o.join('\n') + '</svg>';
  };

  /* ----- canvas (page or worker) ----- */
  OT.sceneToCanvas = function (sc, ctx, k) {
    ctx.save(); ctx.scale(k, k);
    for (const it of sc.items) OT.drawItem(ctx, it);
    ctx.restore();
  };
  OT.drawItem = function (ctx, it) {
    ctx.save();
    if (it.op != null) ctx.globalAlpha = it.op;
    if (it.t === 'rect') {
      ctx.beginPath(); it.r ? ctx.roundRect(it.x, it.y, it.w, it.h, it.r) : ctx.rect(it.x, it.y, it.w, it.h);
      let f = it.fill;
      if (it.grad) { f = ctx.createLinearGradient(it.grad.x1, it.grad.y1, it.grad.x2, it.grad.y2); it.grad.stops.forEach(s => f.addColorStop(s[0], s[1])); }
      if (f) { ctx.fillStyle = f; ctx.fill(); }
      if (it.stroke) { ctx.strokeStyle = it.stroke; ctx.lineWidth = it.sw; ctx.stroke(); }
    } else if (it.t === 'path') {
      ctx.translate(it.x, it.y); ctx.scale(it.s, it.s);
      const p = new Path2D(it.d);
      if (it.fill) { ctx.fillStyle = it.fill; ctx.fill(p); }
      if (it.stroke) { ctx.strokeStyle = it.stroke; ctx.lineWidth = it.sw; ctx.stroke(p); }
    } else if (it.t === 'ink') {
      ctx.translate(it.x, it.y); ctx.scale(it.s, it.s);
      ctx.strokeStyle = it.color; ctx.lineCap = ctx.lineJoin = 'round';
      for (const p of it.ip.paths) { ctx.lineWidth = p.w; ctx.stroke(new Path2D(p.d)); }
    } else if (it.t === 'image') ctx.drawImage(it.bmp, it.ix, it.iy, it.iw, it.ih);
    ctx.restore();
  };

  /* ----- PDF: a small purpose-built vector writer (no DOM, so it can run in a worker) ----- */
  const rgb = c => { const n = parseInt(c.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => n3(v / 255)).join(' '); };
  function pdfPath(d) { // absolute M L Q C Z
    const out = []; let cx = 0, cy = 0; const re = /([MLQCZ])([^MLQCZ]*)/g; let m;
    while ((m = re.exec(d))) {
      const c = m[1]; if (c === 'Z') { out.push('h'); continue; }
      const n = m[2].trim().split(/[\s,]+/).map(Number);
      const st = c === 'C' ? 6 : c === 'Q' ? 4 : 2;
      for (let i = 0; i < n.length; i += st) {
        if (c === 'M') out.push(n[i] + ' ' + n[i + 1] + (i ? ' l' : ' m'));
        else if (c === 'L') out.push(n[i] + ' ' + n[i + 1] + ' l');
        else if (c === 'C') out.push(n.slice(i, i + 6).join(' ') + ' c');
        else out.push([cx + 2 / 3 * (n[i] - cx), cy + 2 / 3 * (n[i + 1] - cy), n[i + 2] + 2 / 3 * (n[i] - n[i + 2]), n[i + 3] + 2 / 3 * (n[i + 1] - n[i + 3]), n[i + 2], n[i + 3]].map(n3).join(' ') + ' c');
        cx = n[i + st - 2]; cy = n[i + st - 1];
      }
    }
    return out.join('\n');
  }
  function pdfRect(it) {
    const { x, y, w, h } = it, r = Math.min(it.r || 0, w / 2, h / 2);
    if (!r) return n3(x) + ' ' + n3(y) + ' ' + n3(w) + ' ' + n3(h) + ' re';
    const k = r * 0.44772, f = (...a) => a.map(n3).join(' ');
    return [f(x + r, y) + ' m', f(x + w - r, y) + ' l', f(x + w - k, y, x + w, y + k, x + w, y + r) + ' c', f(x + w, y + h - r) + ' l', f(x + w, y + h - k, x + w - k, y + h, x + w - r, y + h) + ' c',
      f(x + r, y + h) + ' l', f(x + k, y + h, x, y + h - k, x, y + h - r) + ' c', f(x, y + r) + ' l', f(x, y + k, x + k, y, x + r, y) + ' c', 'h'].join('\n');
  }
  function PDF(title) { this.objs = []; this.pages = []; this.title = title || 'OT Signature Wall'; this.catalog = this.add(''); this.pagesId = this.add(''); }
  OT.PDF = PDF;
  PDF.prototype = {
    add(body, stream) { this.objs.push([body, stream]); return this.objs.length; },
    flate(dict, bytes) { const z = g.fflate.zlibSync(bytes, { level: 6 }); return this.add('<<' + dict + '/Filter/FlateDecode/Length ' + z.length + '>>', z); },
    /* scene units are mm */
    async page(sc, tick) {
      const K = 72 / 25.4; let W = sc.w * K, H = sc.h * K, uu = 1;
      const big = Math.max(W, H); if (big > 14400) uu = Math.ceil(big / 14400 * 10) / 10; // PDF limit is 200 in per unit
      const k = K / uu; W /= uu; H /= uu;
      const gs = new Map(), sh = [], im = [], enc = new g.TextEncoder(), chunks = [];
      let buf = ['q ' + n5(k) + ' 0 0 ' + n5(-k) + ' 0 ' + n3(H) + ' cm'];
      let i = 0;
      for (const it of sc.items) {
        buf.push('q');
        if (it.op != null && it.op < 1) { if (!gs.has(it.op)) gs.set(it.op, 'G' + gs.size); buf.push('/' + gs.get(it.op) + ' gs'); }
        if (it.t === 'rect') {
          if (it.grad) { sh.push(it.grad); buf.push(pdfRect(it), 'W n', '/S' + (sh.length - 1) + ' sh'); }
          else if (it.fill || it.stroke) {
            if (it.fill) buf.push(rgb(it.fill) + ' rg'); if (it.stroke) buf.push(rgb(it.stroke) + ' RG ' + n3(it.sw) + ' w');
            buf.push(pdfRect(it), it.fill && it.stroke ? 'B' : it.fill ? 'f' : 'S');
          }
        } else if (it.t === 'path') {
          if (it.x || it.y || it.s !== 1) buf.push(n5(it.s) + ' 0 0 ' + n5(it.s) + ' ' + n3(it.x) + ' ' + n3(it.y) + ' cm');
          if (it.fill) buf.push(rgb(it.fill) + ' rg'); if (it.stroke) buf.push(rgb(it.stroke) + ' RG ' + n3(it.sw) + ' w');
          buf.push(pdfPath(it.d), it.fill && it.stroke ? 'B' : it.fill ? 'f' : 'S');
        } else if (it.t === 'ink') {
          buf.push(n5(it.s) + ' 0 0 ' + n5(it.s) + ' ' + n3(it.x) + ' ' + n3(it.y) + ' cm 1 J 1 j ' + rgb(it.color) + ' RG');
          for (const p of it.ip.paths) buf.push(p.w + ' w', pdfPath(p.d), 'S');
        } else if (it.t === 'image') {
          const N = it.px.width * it.px.height, C = new Uint8Array(N * 3), A = new Uint8Array(N), D = it.px.data;
          for (let j = 0; j < N; j++) { C[j * 3] = D[j * 4]; C[j * 3 + 1] = D[j * 4 + 1]; C[j * 3 + 2] = D[j * 4 + 2]; A[j] = D[j * 4 + 3]; }
          const base = '/Type/XObject/Subtype/Image/Width ' + it.px.width + '/Height ' + it.px.height + '/BitsPerComponent 8';
          const m = this.flate(base + '/ColorSpace/DeviceGray', A);
          im.push(this.flate(base + '/ColorSpace/DeviceRGB/SMask ' + m + ' 0 R', C));
          buf.push(n3(it.iw) + ' 0 0 ' + n3(-it.ih) + ' ' + n3(it.ix) + ' ' + n3(it.iy + it.ih) + ' cm /I' + (im.length - 1) + ' Do');
        }
        buf.push('Q');
        if (++i % 150 === 0) { chunks.push(enc.encode(buf.join('\n') + '\n')); buf = []; if (tick) await tick(i / sc.items.length); }
      }
      buf.push('Q'); chunks.push(enc.encode(buf.join('\n')));
      let len = 0; chunks.forEach(c => len += c.length); const all = new Uint8Array(len); let o = 0; chunks.forEach(c => { all.set(c, o); o += c.length; });
      const content = this.flate('', all);
      const fn = (a, b) => '<</FunctionType 2/Domain[0 1]/C0[' + rgb(a) + ']/C1[' + rgb(b) + ']/N 1>>';
      const shIds = sh.map(G => {
        const S = G.stops, fs = []; for (let j = 1; j < S.length; j++) fs.push(fn(S[j - 1][1], S[j][1]));
        const F = fs.length === 1 ? fs[0] : '<</FunctionType 3/Domain[0 1]/Functions[' + fs.join('') + ']/Bounds[' + S.slice(1, -1).map(s => s[0]).join(' ') + ']/Encode[' + fs.map(() => '0 1').join(' ') + ']>>';
        return this.add('<</ShadingType 2/ColorSpace/DeviceRGB/Coords[' + [G.x1, G.y1, G.x2, G.y2].map(n3).join(' ') + ']/Function ' + F + '/Extend[true true]>>');
      });
      const res = '<</ProcSet[/PDF/ImageC/ImageB]' +
        (gs.size ? '/ExtGState<<' + [...gs].map(([v, n]) => '/' + n + '<</ca ' + v + '/CA ' + v + '>>').join('') + '>>' : '') +
        (sh.length ? '/Shading<<' + shIds.map((d, j) => '/S' + j + ' ' + d + ' 0 R').join('') + '>>' : '') +
        (im.length ? '/XObject<<' + im.map((d, j) => '/I' + j + ' ' + d + ' 0 R').join('') + '>>' : '') + '>>';
      this.pages.push(this.add('<</Type/Page/Parent ' + this.pagesId + ' 0 R/MediaBox[0 0 ' + n3(W) + ' ' + n3(H) + ']' + (uu > 1 ? '/UserUnit ' + uu : '') + '/Contents ' + content + ' 0 R/Resources ' + res + '>>'));
    },
    bytes() {
      const esc = s => '<FEFF' + Array.from(s, c => c.charCodeAt(0).toString(16).padStart(4, '0')).join('') + '>';
      this.objs[this.catalog - 1][0] = '<</Type/Catalog/Pages ' + this.pagesId + ' 0 R>>';
      this.objs[this.pagesId - 1][0] = '<</Type/Pages/Kids[' + this.pages.map(p => p + ' 0 R').join(' ') + ']/Count ' + this.pages.length + '>>';
      const info = this.add('<</Title ' + esc(this.title) + '/Producer ' + esc('OT Signature Wall ' + OT.VERSION) + '>>');
      const enc = new g.TextEncoder(), parts = []; let pos = 0; const off = [];
      const put = b => { if (typeof b === 'string') b = enc.encode(b); parts.push(b); pos += b.length; };
      put('%PDF-1.7\n'); put(new Uint8Array([37, 226, 227, 207, 211, 10]));
      this.objs.forEach(([b, s], i) => { off.push(pos); put((i + 1) + ' 0 obj\n' + b); if (s) { put('\nstream\n'); put(s); put('\nendstream'); } put('\nendobj\n'); });
      const x = pos; put('xref\n0 ' + (off.length + 1) + '\n0000000000 65535 f \n' + off.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join(''));
      put('trailer\n<</Size ' + (off.length + 1) + '/Root ' + this.catalog + ' 0 R/Info ' + info + ' 0 R>>\nstartxref\n' + x + '\n%%EOF');
      const out = new Uint8Array(pos); let p = 0; for (const b of parts) { out.set(b, p); p += b.length; } return out;
    }
  };

  /* write the true DPI into PNG / JPG so print software opens them at the right physical size */
  OT.setDpi = function (buf, dpi, type) {
    if (type === 'image/jpeg') {
      if (buf[2] === 0xff && buf[3] === 0xe0) { buf[13] = 1; buf[14] = dpi >> 8; buf[15] = dpi & 255; buf[16] = dpi >> 8; buf[17] = dpi & 255; }
      return buf;
    }
    const ppm = Math.round(dpi / 0.0254), c = new Uint8Array(21), v = new DataView(c.buffer);
    v.setUint32(0, 9); c.set([112, 72, 89, 115], 4); v.setUint32(8, ppm); v.setUint32(12, ppm); c[16] = 1;
    let crc = ~0; for (let i = 4; i < 17; i++) { crc ^= c[i]; for (let k = 0; k < 8; k++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1; }
    v.setUint32(17, ~crc >>> 0);
    const out = new Uint8Array(buf.length + 21); out.set(buf.subarray(0, 33)); out.set(c, 33); out.set(buf.subarray(33), 54); return out;
  };
})(self);
