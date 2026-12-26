/* Instant doctor search. The index is built once in memory; a query never touches storage or the network. */
(function (g) {
  'use strict';
  const OT = g.OT;
  /* folds common spelling variants: Choudhary/Chaudhari, Bhat/Bhatt, Vyas/Wyas, Sah/Shah ... */
  const phon = OT.phon = s => s.replace(/ph/g, 'f').replace(/w/g, 'v').replace(/([bcdgjkpst])h/g, '$1').replace(/ck/g, 'k').replace(/[qc](?=[aou])/g, 'k').replace(/x/g, 'ks').replace(/z/g, 'j')
    .replace(/ee|ea|ie/g, 'i').replace(/oo|ou/g, 'u').replace(/au|ow|ov(?=d)/g, 'o').replace(/y/g, 'i').replace(/(.)\1+/g, '$1');
  /* edit distance between q and the best prefix of w; stops early above max */
  let prev2 = new Uint8Array(40), prev = new Uint8Array(40), cur = new Uint8Array(40);
  function prefixDist(q, w, max) {
    const n = q.length, m = Math.min(w.length, n + max); if (n > 38 || m > 38 || m < n - max) return 99;
    for (let j = 0; j <= m; j++) prev[j] = j;
    for (let i = 1; i <= n; i++) {
      cur[0] = i; let low = i;
      for (let j = 1; j <= m; j++) {
        const c = q.charCodeAt(i - 1) === w.charCodeAt(j - 1) ? 0 : 1;
        let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + c);
        if (i > 1 && j > 1 && q.charCodeAt(i - 1) === w.charCodeAt(j - 2) && q.charCodeAt(i - 2) === w.charCodeAt(j - 1)) v = Math.min(v, prev2[j - 2] + 1);
        cur[j] = v; if (v < low) low = v;
      }
      if (low > max) return 99;
      const t = prev2; prev2 = prev; prev = cur; cur = t;
    }
    let best = 99; for (let j = Math.max(0, n - max); j <= m; j++) if (prev[j] < best) best = prev[j];
    return best;
  }
  OT.buildIndex = function (docs) {
    return docs.map((d, i) => {
      const norm = OT.norm(d.name), tok = norm.split(' ').filter(Boolean), sn = OT.norm(d.specialty);
      const joins = tok.map((_, k) => tok.slice(k).join(''));
      return { d, i, norm, tok, ph: tok.map(phon), joins, ini: tok.map(t => t[0]).join(''), spec: sn, stok: sn.split(' '), sort: norm };
    }).sort((a, b) => a.sort < b.sort ? -1 : a.sort > b.sort ? 1 : 0);
  };
  function score(it, q, qt, qp, joined, fuzzy) {
    if (!it.tok.length) return 0;
    if (it.norm === q) return 2000;
    if (it.norm.startsWith(q)) return 1000 - it.norm.length * 0.1;
    let total = 0; const used = new Set();
    for (let k = 0; k < qt.length; k++) {
      const a = qt[k]; let best = 0, bi = -1;
      for (let j = 0; j < it.tok.length; j++) {
        if (used.has(j)) continue; const w = it.tok[j]; let s = 0;
        if (w === a) s = 130; else if (w.startsWith(a)) s = 100;
        else if (a.length > 2 && qp[k].length > 1 && it.ph[j].startsWith(qp[k])) s = 62;
        else if (fuzzy && a.length > 2) {
          const mx = a.length >= 7 ? 2 : a.length >= 4 ? 1 : (a[0] === w[0] ? 1 : 0);
          if (mx) { const dist = prefixDist(a, w, mx); if (dist <= mx) s = 46 - dist * 10 + (a[0] === w[0] ? 6 : 0); }
        }
        if (s) { s += j === 0 ? 8 : 0; if (s > best) { best = s; bi = j; } }
      }
      if (!best) { total = 0; break; }
      used.add(bi); total += best;
    }
    if (total) return total / qt.length + 100;
    if (joined.length > 1) {
      if (it.ini === joined) return 175; if (it.ini.startsWith(joined)) return 165;
      if (joined.length > 2) for (let j = 0; j < it.joins.length; j++) if (it.joins[j].startsWith(joined)) return j ? 170 : 190;
      if (joined.length < 4 && it.ini.includes(joined)) return 105;
    }
    if (q.length > 2 && (it.spec.startsWith(q) || it.stok.some(s => s.startsWith(q)))) return 60;
    return 0;
  }
  /* opts: { q, spec, letter, limit, offset } -> { items, total } */
  OT.search = function (index, o) {
    const lim = o.limit || 12, off = o.offset || 0; let pool = o.spec ? index.filter(it => it.spec === o.spec) : index;
    const q = OT.norm(o.q);
    if (!q) {
      if (o.letter) { const L = o.letter.toLowerCase(), a = pool.filter(it => it.norm[0] === L), b = pool.filter(it => it.norm[0] !== L && it.tok.some(t => t[0] === L && t.length > 1)); pool = a.concat(b); }
      return { items: pool.slice(off, off + lim).map(i => i.d), total: pool.length };
    }
    const qt = q.split(' '), qp = qt.map(phon), joined = qt.join('');
    const run = f => { const r = []; for (const it of pool) { const s = score(it, q, qt, qp, joined, f); if (s) r.push([s, it]); } return r; };
    let r = run(false); if (r.length < 4 && q.length > 2) r = run(true);
    r.sort((a, b) => b[0] - a[0] || (a[1].sort < b[1].sort ? -1 : 1));
    return { items: r.slice(off, off + lim).map(x => x[1].d), total: r.length };
  };
})(self);
