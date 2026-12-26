/* S Pen canvas: pen-only by default (palm rejection) and pressure width. Ink is drawn the moment each pen sample
   arrives and always reaches the newest sample, so the line stays under the nib. */
(function (g) {
  'use strict';
  const OT = g.OT;
  OT.lastPen = 0; // time of the last pen contact, used to ignore palm taps on buttons
  OT.Pad = class {
    constructor(host, o) {
      this.host = host; this.o = Object.assign({ base: 3.2, guides: 'lines' }, o);
      this.strokes = []; this.queue = []; this.id = null; this.rawSeen = false; this.w = this.h = 0;
      this.ro = new ResizeObserver(() => this.fit());
      this.ro.observe(host); this.make();
    }
    make() {
      if (this.cv) this.cv.remove();
      const c = this.cv = document.createElement('canvas'); this.host.prepend(c);
      this.ctx = c.getContext('2d', { alpha: false, desynchronized: !!OT.store.settings.lowLatency });
      this.low = OT.store.settings.lowLatency;
      const on = (n, f) => c.addEventListener(n, f, { passive: false });
      on('pointerdown', e => this.down(e)); on('pointermove', e => this.move(e)); if ('onpointerrawupdate' in c) on('pointerrawupdate', e => this.move(e, true));
      on('pointerup', e => this.up(e)); on('pointercancel', e => this.up(e)); on('lostpointercapture', e => this.up(e));
      on('touchstart', e => e.preventDefault()); this.fit(true);
    }
    allowed(e) { return e.pointerType === 'pen' || OT.store.settings.allowFinger; }
    fit(force) {
      const w = this.host.clientWidth, h = this.host.clientHeight; if (!w || !h) return;
      if (this.low !== OT.store.settings.lowLatency) return this.make();
      if (!force && w === this.cw && h === this.ch) return;
      this.cw = w; this.ch = h; const d = this.dpr = Math.min(devicePixelRatio || 1, 2);
      this.cv.width = Math.round(w * d); this.cv.height = Math.round(h * d);
      if (!this.strokes.length || !this.w) { this.w = w; this.h = h; }     // logical size is fixed once writing starts
      this.k = Math.min(w / this.w, h / this.h); this.redraw();
    }
    paper() {
      const x = this.ctx, d = this.dpr; x.setTransform(d, 0, 0, d, 0, 0); x.fillStyle = '#fff'; x.fillRect(0, 0, this.cw, this.ch);
      x.lineWidth = 1; x.strokeStyle = this.o.guides === 'sign' ? '#C9A24A' : '#DCE7FB'; x.beginPath();
      if (this.o.guides === 'none') { /* blank sheet */ }
      else if (this.o.guides === 'sign') { const y = Math.round(this.ch * 0.74) + 0.5; x.moveTo(this.cw * 0.1, y); x.lineTo(this.cw * 0.9, y); }
      else { const n = this.o.rows || 4; for (let i = 1; i <= n; i++) { const y = Math.round(this.ch * i / (n + 0.35)) + 0.5; x.moveTo(this.cw * 0.04, y); x.lineTo(this.cw * 0.96, y); } }
      x.stroke(); if (this.o.paint) this.o.paint(x, this.cw, this.ch); x.setTransform(d * this.k, 0, 0, d * this.k, 0, 0); x.lineCap = x.lineJoin = 'round'; x.strokeStyle = x.fillStyle = OT.INKS[OT.store.settings.inkColor][1];
    }
    redraw() { if (!this.cw) return; this.paper(); for (const s of this.strokes) { for (let i = 0; i < s.length; i++) this.seg(s, i); this.tail(s); } }
    seg(s, i) { // smooth quadratic between midpoints; each piece is drawn once
      const x = this.ctx, b = s[i], w = OT.penWidth(this.o.base, b.p);
      if (i === 0) { x.beginPath(); x.arc(b.x, b.y, w / 2, 0, 6.3); x.fill(); return; }
      const a = s[i - 1], mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2; x.beginPath();
      if (i === 1) { x.moveTo(a.x, a.y); x.lineTo(mx, my); }
      else { const z = s[i - 2]; x.moveTo((z.x + a.x) / 2, (z.y + a.y) / 2); x.quadraticCurveTo(a.x, a.y, mx, my); }
      x.lineWidth = (w + OT.penWidth(this.o.base, a.p)) / 2; x.stroke();
    }
    tail(s) { const n = s.length; if (n < 2) return; const a = s[n - 2], b = s[n - 1], x = this.ctx; x.beginPath(); x.moveTo((a.x + b.x) / 2, (a.y + b.y) / 2); x.lineTo(b.x, b.y); x.lineWidth = OT.penWidth(this.o.base, b.p); x.stroke(); }
    pt(e) {
      let p = e.pressure; if (e.pointerType !== 'pen' || !p) p = 0.45; // finger and mouse have no real pressure
      const c = this.o.raw ? {} : OT.store.settings;
      return { x: (e.clientX + (c.penDx || 0) - this.r.left) / this.k, y: (e.clientY + (c.penDy || 0) - this.r.top) / this.k, p, t: Math.max(0, e.timeStamp - this.t0) };
    }
    down(e) {
      e.preventDefault();
      if (!this.allowed(e)) { if (e.pointerType !== 'pen' && performance.now() - OT.lastPen > 3000 && this.o.onFinger) this.o.onFinger(); return; }
      if (this.id !== null) { this.cur = null; this.id = null; } // a lost pen-up must never block the next stroke
      OT.lastPen = performance.now(); this.id = e.pointerId; try { this.cv.setPointerCapture(e.pointerId); } catch (_) {}
      this.r = this.cv.getBoundingClientRect(); if (!this.t0) this.t0 = e.timeStamp;
      const p = this.pt(e); this.cur = [p]; this.last = p; this.strokes.push(this.cur); this.drawn = 0; this.queue.length = 0; this.rawSeen = false;
      this.host.classList.add('inked'); this.tick(); if (this.o.onChange) this.o.onChange(this);
    }
    move(e, raw) {
      if (e.pointerId !== this.id) return; e.preventDefault(); OT.lastPen = performance.now();
      if (raw) this.rawSeen = true; else if (this.rawSeen) return; // raw samples arrive earlier; do not add the same ones twice
      const l = e.getCoalescedEvents ? e.getCoalescedEvents() : null; if (l && l.length) for (const q of l) this.queue.push(q); else this.queue.push(e);
      this.tick();
    }
    tick() {
      const c = this.cur; if (!c) return;
      for (const e of this.queue) {
        const q = this.pt(e), l = this.last, d = Math.hypot(q.x - l.x, q.y - l.y); if (d < 0.5) continue;
        const a = Math.min(1, 0.6 + d * 0.16); // steadies tiny jitter only; any real movement is followed exactly
        q.x = l.x + (q.x - l.x) * a; q.y = l.y + (q.y - l.y) * a; q.p = l.p + (q.p - l.p) * 0.4;
        c.push(q); this.last = q;
      }
      this.queue.length = 0; const from = this.drawn; for (; this.drawn < c.length; this.drawn++) this.seg(c, this.drawn);
      if (this.drawn > from) this.tail(c); // bring the ink right up to the nib
    }
    up(e) {
      if (e.pointerId !== this.id) return; OT.lastPen = performance.now(); this.tick();
      if (e.type === 'pointerup' && this.cur.length > 1) { const q = this.pt(e); q.p = this.last.p * 0.7; if (Math.hypot(q.x - this.last.x, q.y - this.last.y) > 0.4) { this.cur.push(q); this.tick(); } }
      this.cur = null; this.id = null; if (this.o.onUp) this.o.onUp(this);
    }
    destroy() { this.ro.disconnect(); this.cv.width = this.cv.height = 1; this.cv.remove(); }
    undo() { if (this.id !== null) return; this.strokes.pop(); this.after(); }
    clear() { this.strokes = []; this.id = null; this.cur = null; this.t0 = 0; this.w = this.cw || 0; this.h = this.ch || 0; this.k = 1; this.after(); }
    after() { this.redraw(); this.host.classList.toggle('inked', this.strokes.length > 0); if (this.o.onChange) this.o.onChange(this); }
    get empty() { return !this.strokes.length; }
    get length() { let L = 0; for (const s of this.strokes) for (let i = 1; i < s.length; i++) L += Math.hypot(s[i].x - s[i - 1].x, s[i].y - s[i - 1].y); return L; }
    data() { return this.empty ? null : OT.packStrokes(this.strokes, this.w, this.h); }
  };
})(self);
