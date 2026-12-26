/* Card design, automatic grid and poster layout. All sizes are millimetres. Runs in page and worker. */
(function (g) {
  'use strict';
  const OT = g.OT, clamp = OT.clamp;

  OT.THEMES = {
    white:    { label: 'Marengo White', bg: ['#FFFFFF', '#EAF2FF'], card: '#FFFFFF', edge: '#BFD5FF', name: '#0B1F66', spec: '#6B6C00', rule: '#C9A24A', title: '#0B1F66', sub: '#0033FF', foot: '#4A5A8A', motif: '#0099FF', motifOp: 0.10, plate: false, shadow: '#0B1F66' },
    royal:    { label: 'Royal Blue', bg: ['#001A80', '#0044FF'], card: '#FFFFFF', edge: '#FFFFFF', name: '#0B1F66', spec: '#6B6C00', rule: '#C9A24A', title: '#FFFFFF', sub: '#FFE3A1', foot: '#DCE7FF', motif: '#FFFFFF', motifOp: 0.09, plate: true, shadow: '#000A3A' },
    midnight: { label: 'Midnight Gold', bg: ['#060C26', '#13225C'], card: '#FFFCF3', edge: '#D9B65C', name: '#0B1F66', spec: '#7A5B12', rule: '#C9A24A', title: '#F4DC9B', sub: '#FFFFFF', foot: '#D9C68F', motif: '#D9B65C', motifOp: 0.12, plate: true, shadow: '#000000' },
    ivory:    { label: 'Warm Ivory', bg: ['#FFFDF7', '#F6EDD6'], card: '#FFFFFF', edge: '#E2CD95', name: '#1C2450', spec: '#7A5B12', rule: '#C9A24A', title: '#1C2450', sub: '#8A6716', foot: '#6F6242', motif: '#C9A24A', motifOp: 0.16, plate: false, shadow: '#5B4300' }
  };
  OT.INKS = { navy: ['Blue-black', '#10204D'], blue: ['Royal blue', '#0A2FD0'], black: ['Black', '#111111'] };
  OT.CARD_ASPECT = 1.5;

  /* cached vector ink per entry: re-used by previews, posters and single-card downloads */
  const cache = new Map();
  OT.entryInk = function (e) {
    const k = e.id + ':' + (e.inkAt || 0) + ':' + (e.ink ? 1 : 0);
    let c = cache.get(k);
    if (!c) {
      const I = e.ink || {};
      c = { comment: OT.inkPaths(I.comment, 4.2), signature: OT.inkPaths(I.signature, 4.6), name: OT.inkPaths(I.nameInk, 3.8), spec: OT.inkPaths(I.specInk, 3.8) };
      if (cache.size > 400) cache.delete(cache.keys().next().value);
      if (e.id !== 'preview') cache.set(k, c);
    }
    return c;
  };

  OT.drawCard = function (sc, e, x, y, w, h, o) {
    const T = OT.THEMES[o.theme] || OT.THEMES.white, ink = OT.INKS[o.inkColor] ? OT.INKS[o.inkColor][1] : OT.INKS.navy[1];
    const u = Math.min(w / OT.CARD_ASPECT, h), r = u * 0.055, I = OT.entryInk(e);
    if (!o.flat) for (let i = 3; i >= 1; i--) sc.rect(x - u * 0.004 * i, y + u * 0.006 * i, w + u * 0.008 * i, h + u * 0.006 * i, { r: r + u * 0.004 * i, fill: T.shadow, op: 0.045 });
    sc.rect(x, y, w, h, { r, fill: T.card, stroke: T.edge, sw: u * 0.006 });

    const pad = u * 0.075, iw = w - pad * 2, cx = x + w / 2;
    const hasSpec = !!(I.spec || e.specialty), nameH = I.name ? u * 0.13 : u * 0.105, specH = hasSpec ? (I.spec ? u * 0.095 : u * 0.07) : 0;
    const footH = nameH + specH + u * 0.03, ruleY = y + h - pad * 0.8 - footH;
    // printed (or handwritten) name and specialty
    if (I.name && !e.nameTyped) sc.ink(I.name, { x: x + pad, y: ruleY + u * 0.02, w: iw, h: nameH - u * 0.01 }, { color: ink, maxScale: u / 260 });
    else sc.fitText('display', OT.displayName(e.name, o.drPrefix, e.specialty), cx, ruleY + u * 0.095, u * 0.09, iw, { anchor: 'middle', fill: T.name, min: 0.3 });
    if (hasSpec) {
      if (I.spec && !e.nameTyped) sc.ink(I.spec, { x: x + pad, y: ruleY + nameH + u * 0.02, w: iw, h: specH - u * 0.01 }, { color: ink, maxScale: u / 300 });
      else sc.fitText('medium', e.specialty, cx, ruleY + nameH + u * 0.062, u * 0.052, iw, { anchor: 'middle', fill: T.spec, min: 0.4 });
    }
    // handwriting area: share the height by what each piece needs
    const top = y + pad * 0.85, avail = ruleY - top - u * 0.02, gap = u * 0.035, A = I.comment, S = I.signature;
    if (A && S) {
      const wantA = Math.min(iw * A.h / A.w, avail), wantS = Math.min(iw * 0.8 * S.h / S.w, avail);
      const share = clamp(wantA / (wantA + wantS), 0.46, 0.68), H = avail - gap, hA = H * share;
      sc.ink(A, { x: x + pad, y: top, w: iw, h: hA }, { color: ink, maxScale: u / 330 });
      sc.ink(S, { x: x + w * 0.12, y: top + hA + gap, w: w * 0.76, h: H - hA }, { color: ink, maxScale: u / 330 });
    } else if (A || S) sc.ink(A || S, { x: x + w * 0.1, y: top + avail * 0.08, w: w * 0.8, h: avail * 0.84 }, { color: ink, maxScale: u / 300 });
    const rw = Math.min(iw, u * 0.95);
    sc.rect(cx - rw / 2, ruleY, rw, u * 0.0055, { fill: T.rule });
  };

  /* Try every column count; keep the one that gives the largest cards. */
  OT.bestGrid = function (n, W, H, gapK) {
    let best = null; const AR = OT.CARD_ASPECT;
    for (let c = 1; c <= n; c++) {
      const r = Math.ceil(n / c);
      // gap is a share of the card height, so solve cell size for this grid first
      const u0 = Math.min((W / c) / AR, H / r), gap = u0 * gapK;
      const cw = (W - gap * (c - 1)) / c, ch = (H - gap * (r - 1)) / r;
      const u = Math.min(cw / AR, ch);
      if (u <= 0) continue;
      const score = u * (1 - 0.012 * (c * r - n) / c);
      if (!best || score > best.score) best = { score, c, r, gap, u, cw, ch };
    }
    // let cards stretch a little to fill the sheet, but never look distorted
    best.w = Math.min(best.cw, best.ch * 1.95); best.h = Math.min(best.ch, best.cw / 1.2);
    return best;
  };

  OT.sortEntries = function (list, how) {
    const nm = e => OT.norm(e.name), a = list.slice();
    if (how === 'time') a.sort((x, y) => x.createdAt - y.createdAt);
    else if (how === 'specialty') a.sort((x, y) => OT.norm(x.specialty).localeCompare(OT.norm(y.specialty)) || nm(x).localeCompare(nm(y)));
    else a.sort((x, y) => nm(x).localeCompare(nm(y)));
    return a;
  };
  OT.splitPosters = function (list, max) {
    const n = list.length, pages = max > 0 ? Math.max(1, Math.ceil(n / max)) : 1, per = Math.ceil(n / pages) || 1, out = [];
    for (let i = 0; i < n; i += per) out.push(list.slice(i, i + per));
    return out.length ? out : [[]];
  };

  /* Geometry only: used for the size read-out as well as for drawing */
  OT.posterLayout = function (n, o) {
    const W = o.w, H = o.h, m = Math.min(W, H) * 0.035, ar = W / H;
    const wide = ar > 1.15, showLogo = o.logo !== false;
    let hh = wide ? Math.min(H * 0.17, W * 0.13) : Math.min(H * 0.17, W * 0.27);
    if (!showLogo) hh *= wide ? 0.85 : 0.62;
    if (ar > 4) hh = Math.min(H * 0.24, W * 0.1);
    const fh = o.footer || o.pages > 1 ? Math.min(H * 0.032, W * 0.035) : 0;
    const gy = m + hh + m * 0.8, gh = H - gy - (fh ? fh + m * 0.9 : m), gw = W - 2 * m;
    const G = OT.bestGrid(Math.max(1, n), gw, gh, 0.09);
    return { W, H, m, hh, fh, gy, gh, gw, wide, showLogo, G };
  };

  OT.buildPoster = function (entries, o, pageNo, pages) {
    o = Object.assign({}, o, { pages });
    const L = OT.posterLayout(entries.length, o), { W, H, m, hh, fh, gy, gh, wide, showLogo, G } = L;
    const T = OT.THEMES[o.theme] || OT.THEMES.white, sc = new OT.Scene(W, H); sc.key = o.theme + pageNo;
    const D = Math.min(W, H);
    sc.rect(0, 0, W, H, { grad: { x1: 0, y1: 0, x2: W * 0.35, y2: H, stops: [[0, T.bg[0]], [1, T.bg[1]]] } });
    // quiet globe lines from the logo, clipped by the page edge
    const R = Math.max(W, H) * 0.42, gx = W - R * 0.12, gY = H - R * 0.05, k = 0.5523;
    const ell = (rx, ry) => 'M' + [gx - rx, gY].join(' ') + 'C' + [gx - rx, gY - ry * k, gx - rx * k, gY - ry, gx, gY - ry].join(' ') + 'C' + [gx + rx * k, gY - ry, gx + rx, gY - ry * k, gx + rx, gY].join(' ') +
      'C' + [gx + rx, gY + ry * k, gx + rx * k, gY + ry, gx, gY + ry].join(' ') + 'C' + [gx - rx * k, gY + ry, gx - rx, gY + ry * k, gx - rx, gY].join(' ') + 'Z';
    for (const [a, b] of [[1, 1], [0.72, 1], [0.4, 1], [1, 0.62], [1, 0.28]]) sc.path(ell(R * a, R * b), { stroke: T.motif, sw: D * 0.0022, op: T.motifOp * 1.4 });

    // header
    const LR = OT.LOGO.w / OT.LOGO.h;
    const logoBox = (x, y, h) => {
      const p = T.plate ? h * 0.08 : 0, lh = h - p * 2, lw = lh * LR;
      if (T.plate) sc.rect(x, y, lw + p * 2.6, h, { r: h * 0.09, fill: '#FFFFFF' });
      sc.logo(x + p * 1.3, y + p, lw); return lw + p * 2.6;
    };
    const logoW = h => T.plate ? (h * 0.84 * LR + h * 0.208) : h * LR;
    const block = (cx, y, h, maxW) => { // title, rule, subtitle, date centred in height h
      const lines = [['display', o.title, 0.40, T.title], ['medium', o.subtitle, 0.17, T.sub], ['medium', o.date, 0.135, T.foot]].filter(l => l[1]);
      const tot = lines.reduce((a, l) => a + l[2] * 1.32, 0) + 0.10; let cy = y + h * Math.max(0, (1 - tot) / 2);
      lines.forEach((l, i) => {
        const size = h * l[2] / Math.max(1, tot);
        sc.fitText(l[0], l[1], cx, cy + size * 0.98, size, maxW, { anchor: 'middle', fill: l[3], min: 0.3 });
        cy += size * 1.32;
        if (i === 0 && lines.length > 1) { sc.rect(cx - h * 0.42, cy + h * 0.01, h * 0.84, h * 0.012, { fill: T.rule }); cy += h * 0.075; }
      });
    };
    if (wide) {
      const lw = showLogo ? logoW(hh) : 0;
      if (showLogo) logoBox(m, m, hh);
      const side = lw ? lw + m : 0, room = W - 2 * m - 2 * side;
      if (room > W * 0.42) block(W / 2, m, hh, room); else block(m + side + (W - 2 * m - side) / 2, m, hh, W - 2 * m - side);
    } else {
      const lh = showLogo ? hh * 0.50 : 0;
      if (showLogo) logoBox(W / 2 - logoW(lh) / 2, m, lh);
      block(W / 2, m + lh + (showLogo ? hh * 0.03 : 0), hh - lh - (showLogo ? hh * 0.03 : 0), W - 2 * m);
    }
    // cards
    const rows = Math.ceil(entries.length / G.c) || 1, sx = rows > 1 ? (gh - G.h * rows) / Math.max(1, rows - 1) : 0;
    const vg = Math.min(sx, G.gap * 1.9), usedH = G.h * rows + vg * (rows - 1), y0 = gy + (gh - usedH) / 2;
    const hgFull = G.c > 1 ? Math.min((L.gw - G.w * G.c) / (G.c - 1), G.gap * 1.9) : 0;
    entries.forEach((e, i) => {
      const r = Math.floor(i / G.c), c = i % G.c, inRow = r === rows - 1 ? entries.length - r * G.c : G.c;
      const rowW = inRow * G.w + (inRow - 1) * hgFull;
      OT.drawCard(sc, e, (W - rowW) / 2 + c * (G.w + hgFull), y0 + r * (G.h + vg), G.w, G.h, o);
    });
    // footer
    if (fh) {
      const by = H - m * 0.75, size = fh * 0.62, pg = pages > 1 ? 'Poster ' + (pageNo + 1) + ' of ' + pages : '';
      const pw = pg ? OT.measure('medium', pg, size) + m : 0;
      sc.fitText('medium', o.footer, W / 2, by, size, W - 2 * m - 2 * pw, { anchor: 'middle', fill: T.foot, min: 0.5 });
      if (pg) sc.text('medium', pg, W - m, by, size, { anchor: 'end', fill: T.foot });
    }
    return sc;
  };

  /* single card on its own page; margin leaves room for the soft shadow */
  OT.buildCard = function (e, o) {
    const w = o.cw || 150, h = o.ch || 100, mg = o.flat ? 0 : 3, sc = new OT.Scene(w + mg * 2, h + mg * 2); sc.key = e.id;
    OT.drawCard(sc, e, mg, mg, w, h, o); return sc;
  };
  OT.buildSignature = function (e, o) {
    const S = OT.entryInk(e).signature; if (!S) return null;
    const w = 100, h = Math.max(8, w * S.h / S.w), sc = new OT.Scene(w, h); sc.key = 's' + e.id;
    sc.ink(S, { x: 0, y: 0, w, h }, { color: (OT.INKS[o.inkColor] || OT.INKS.navy)[1] }); return sc;
  };
  OT.fileName = s => (String(s || 'Unnamed').replace(/[\\/:*?"<>|.]+/g, ' ').trim().replace(/\s+/g, '_') || 'Unnamed').slice(0, 80);
})(self);
