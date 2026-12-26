/* Reads doctor lists from pasted Excel cells, CSV/TSV text or .xlsx files. */
(function (g) {
  'use strict';
  const OT = g.OT;
  function csv(text, sep) { // quoted fields, doubled quotes, line breaks inside quotes
    const rows = []; let row = [], f = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"' && !f.trim()) { q = true; f = ''; } else if (c === sep) { row.push(f); f = ''; }
      else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; } else if (c !== '\r') f += c;
    }
    if (f || row.length) { row.push(f); rows.push(row); } return rows;
  }
  function sepOf(t) { const l = t.split('\n').slice(0, 20).join('\n'), n = c => l.split(c).length; return n('\t') > 1 ? '\t' : n(';') > n(',') ? ';' : ','; }

  /* rows -> [{name, specialty}] ; understands header rows and serial-number columns */
  OT.rowsToDoctors = function (rows) {
    rows = rows.map(r => r.map(c => OT.cleanName(c))).filter(r => r.some(Boolean)); if (!rows.length) return [];
    let ni = -1, si = -1, ti = -1, start = 0;
    const isSpec = c => /special|speciality|dept|department|branch/i.test(c), isName = c => /name|doctor|consultant|surgeon/i.test(c) && c.length < 40 && !/^dr\.?\s/i.test(c);
    for (let r = 0; r < Math.min(5, rows.length); r++) {
      const s = rows[r].findIndex(isSpec), n = rows[r].findIndex((c, i) => i !== s && isName(c));
      if (n >= 0 && (s >= 0 || rows[r].length === 1 || /name/i.test(rows[r][n]))) { ni = n; si = s; ti = rows[r].findIndex((c, i) => i !== n && i !== s && /^(title|salutation|prefix|mr\.?\s*\/\s*m)/i.test(c)); start = r + 1; break; }
    }
    if (ni < 0) { const num = rows.slice(0, 20).filter(r => /^\d+\.?$/.test(r[0]) && r[1]).length; ni = num > Math.min(20, rows.length) / 2 ? 1 : 0; }
    if (ni < 0 || start === 0) { const f = rows.slice(0, 20), t = f.filter(r => /^(dr|mr|mrs|ms|miss|prof)\.?$/i.test(r[ni]) && r[ni + 1]).length; if (t > f.length / 2) { ti = ni; ni++; } }
    if (si < 0) si = ni + 1;
    return rows.slice(start).map(r => ({ name: (ti >= 0 && /^(dr|mr|mrs|ms|miss|prof)\.?$/i.test(r[ti] || '') && !OT.splitTitle(r[ni], r[si])[0] ? r[ti].replace(/\.?$/, '.') + ' ' : '') + (r[ni] || ''), specialty: r[si] || '' })).filter(d => OT.norm(d.name));
  };
  OT.parseText = t => { t = t.replace(/^\uFEFF/, ''); return OT.rowsToDoctors(csv(t, sepOf(t))); };
  OT.parseXlsx = function (buf) {
    const u = g.fflate.unzipSync(new Uint8Array(buf), { filter: f => /^xl\/(sharedStrings|workbook)\.xml$|^xl\/worksheets\/sheet\d+\.xml$|^xl\/_rels\/workbook\.xml\.rels$/.test(f.name) });
    const xml = n => u[n] ? new DOMParser().parseFromString(new TextDecoder().decode(u[n]), 'application/xml') : null;
    const all = (d, t) => Array.from(d.getElementsByTagNameNS('*', t)), sd = xml('xl/sharedStrings.xml');
    const str = sd ? all(sd, 'si').map(si => all(si, 't').filter(t => t.parentNode.localName !== 'rPh').map(t => t.textContent).join('')) : [];
    // first sheet in workbook order, or one called "Doctors"
    const wb = xml('xl/workbook.xml'), rel = xml('xl/_rels/workbook.xml.rels'); let path = 'xl/worksheets/sheet1.xml';
    if (wb && rel) { const sh = all(wb, 'sheet'), s = sh.find(x => /doctor/i.test(x.getAttribute('name'))) || sh[0]; const id = s && Array.from(s.attributes).find(a => a.localName === 'id' && a.name !== 'sheetId'); const R = id && all(rel, 'Relationship').find(x => x.getAttribute('Id') === id.value); if (R) path = R.getAttribute('Target').replace(/^\/?(xl\/)?/, 'xl/'); }
    const d = xml(path); if (!d) throw new Error('No worksheet found in this file.');
    return OT.rowsToDoctors(all(d, 'row').map(r => {
      const out = []; for (const c of all(r, 'c')) {
        const m = /^[A-Z]+/.exec(c.getAttribute('r') || ''); let i = 0; if (m) { for (const ch of m[0]) i = i * 26 + ch.charCodeAt(0) - 64; i--; } else i = out.length;
        const v = all(c, 'v')[0], t = c.getAttribute('t'); out[i] = t === 's' && v ? str[+v.textContent] : t === 'inlineStr' ? all(c, 't').map(x => x.textContent).join('') : v ? v.textContent : '';
      } return Array.from(out, x => x || '');
    }));
  };
  let ff; const loadZip = () => ff || (ff = new Promise((res, rej) => { if (g.fflate) return res(); const s = document.createElement('script'); s.src = 'vendor/fflate.js'; s.onload = res; s.onerror = rej; document.head.append(s); }));
  OT.readDoctorFile = async function (file) {
    if (/\.xlsx$/i.test(file.name)) { await loadZip(); return OT.parseXlsx(await file.arrayBuffer()); }
    if (/\.xls$/i.test(file.name)) throw new Error('Old .xls files are not supported. In Excel choose Save As, then .xlsx or CSV.');
    const b = await file.arrayBuffer(); let t; try { t = new TextDecoder('utf-8', { fatal: true }).decode(b); } catch (e) { t = new TextDecoder('windows-1252').decode(b); }
    return OT.parseText(t);
  };
  /* compares an import with the current list */
  OT.analyseImport = function (items, current) {
    const have = new Set(current.map(d => d.id)), haveName = new Map(current.map(d => [OT.norm(d.name), d])), seen = new Map(), out = { fresh: [], dupFile: [], dupList: [], similar: [], all: [] };
    for (const d of items) {
      const id = OT.doctorId(d.name, d.specialty), n = OT.norm(d.name); if (out.all.some && seen.has(id)) { out.dupFile.push(d); continue; }
      const other = seen.get('n:' + n) || haveName.get(n); seen.set(id, d); out.all.push(d);
      if (have.has(id)) out.dupList.push(d); else { out.fresh.push(d); if (other) out.similar.push([d, other]); }
      seen.set('n:' + n, d);
    }
    return out;
  };
})(self);
