/* =========================================================
   ECLIPSE CHRONICLE — vfx.js  (HTML5 overlay canvas battle VFX)
   Canvas lives inside #scr-battle and draws in the battle screen's
   own layout space (localPoint coordinates), so it stays perfectly
   aligned in the auto-rotated portait WebView as well.
   ========================================================= */
'use strict';

const VFX = {
  cv:null, ctx:null, W:0, H:0, dpr:1, active:false, raf:0, last:0,
  parts:[], rings:[], arcs:[], orbs:[], pillars:[], bolts:[], flashes:[],
  MAX: 420,

  begin() {
    const scr = document.getElementById('scr-battle');
    this.cv = document.getElementById('vfx-canvas');
    if (!scr || !this.cv) return;
    this.syncSize(scr);
    this.clearAll();
    this.active = true; this.last = 0;
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(t => this.loop(t));
  },

  syncSize(scr) {
    scr = scr || document.getElementById('scr-battle');
    if (!scr || !this.cv) return;
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.W = scr.clientWidth || 700; this.H = scr.clientHeight || 390;
    this.cv.width = Math.max(1, Math.round(this.W * this.dpr));
    this.cv.height = Math.max(1, Math.round(this.H * this.dpr));
    this.ctx = this.cv.getContext('2d');
    if (this.ctx) this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  },

  stop() {
    this.active = false;
    cancelAnimationFrame(this.raf);
    this.clearAll();
  },

  clearAll() {
    this.parts = []; this.rings = []; this.arcs = []; this.orbs = []; this.pillars = []; this.bolts = []; this.flashes = [];
    if (this.ctx) this.ctx.clearRect(0, 0, this.W, this.H);
  },

  loop(ts) {
    if (!this.active) return;
    this.raf = requestAnimationFrame(t => this.loop(t));
    if (!this.last) this.last = ts;
    const dt = Math.min(0.05, Math.max(0, (ts - this.last) / 1000));
    this.last = ts;
    this.update(dt);
    this.draw();
  },

  update(dt) {
    const step = (arr) => { for (let i = arr.length - 1; i >= 0; i--) { arr[i].life += dt; if (arr[i].life >= arr[i].max) arr.splice(i, 1); } };
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i];
      p.life += dt;
      if (p.life >= p.max) { this.parts.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.vy += p.g * dt; p.vx *= (1 - 1.6 * dt);
    }
    for (let i = this.orbs.length - 1; i >= 0; i--) {
      const o = this.orbs[i];
      if (o.delay > 0) { o.delay -= dt; continue; }
      o.t += dt;
      const k = Math.min(1, o.t / o.dur);
      const px = this.bez(o.x1, o.mx, o.x2, k), py = this.bez(o.y1, o.my, o.y2, k);
      o.x = px; o.y = py;
      o.trail.push({ x: px, y: py });
      if (o.trail.length > 18) o.trail.shift();
      if (k >= 1) {
        if (o.onArrive) o.onArrive();
        this.burst(o.x2, o.y2, o.color, o.impact || 10, { speed: 190 });
        this.ring(o.x2, o.y2, o.color, o.impactR || 44, 0.3);
        this.orbs.splice(i, 1);
      }
    }
    step(this.rings); step(this.arcs); step(this.pillars); step(this.bolts); step(this.flashes);
  },

  bez(a, b, c, t) { const u = 1 - t; return u * u * a + 2 * u * t * b + t * t * c; },

  /* ---------------- emitters ---------------- */
  burst(x, y, color, n, o) {
    o = o || {};
    const speed = o.speed || 260, g = o.g == null ? 340 : o.g;
    for (let i = 0; i < n; i++) {
      if (this.parts.length >= this.MAX) break;
      const a = Math.random() * Math.PI * 2, s = speed * (0.25 + Math.random() * 0.85);
      this.parts.push({
        x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - (o.up || 40), g,
        life: 0, max: 0.32 + Math.random() * 0.42,
        size: (o.size || 3.0) * (0.5 + Math.random()), color: Math.random() < 0.3 ? '#fff6d8' : color,
      });
    }
  },

  ring(x, y, color, r1, dur, lw) {
    this.rings.push({ x, y, r0: 8, r1: r1 || 70, life: 0, max: dur || 0.36, color, lw: lw || 4.5 });
  },

  flesh(x, y, color, r, dur) { this.flash(x, y, color, r, dur); },

  flash(x, y, color, r, dur) {
    this.flashes.push({ x, y, r: r || 60, life: 0, max: dur || 0.22, color });
  },

  slash(x, y, o) {
    o = o || {};
    this.arcs.push({
      x, y, base: (o.angle || -35) * Math.PI / 180,
      span: o.span || (o.big ? 2.5 : 2.1), r: o.r || (o.big ? 60 : 46),
      life: 0, max: o.dur || 0.30, color: o.color || '#ffe6b0',
      lw: o.lw || (o.big ? 10 : 6.5), dir: o.dir || 1,
    });
  },

  bolt(x1, y1, x2, y2, color, dur) {
    const pts = [];
    const seg = 7;
    let nx = -(y2 - y1), ny = (x2 - x1);
    const len = Math.hypot(nx, ny) || 1; nx /= len; ny /= len;
    for (let i = 0; i <= seg; i++) {
      const t = i / seg;
      const j = (i === 0 || i === seg) ? 0 : (Math.random() * 2 - 1) * 16;
      pts.push({ x: x1 + (x2 - x1) * t + nx * j, y: y1 + (y2 - y1) * t + ny * j });
    }
    this.bolts.push({ pts, life: 0, max: dur || 0.3, color: color || '#ffcf6a' });
  },

  orb(from, to, color, o) {
    o = o || {};
    const mx = (from.x + to.x) / 2 + (o.arc != null ? o.arc : -26) * (o.dir || 1);
    const my = (from.y + to.y) / 2 - 34;
    this.orbs.push({
      x1: from.x, y1: from.y, x2: to.x, y2: to.y, mx, my,
      x: from.x, y: from.y, t: 0, dur: (o.dur || 240) / 1000, delay: o.delay || 0,
      color: color || '#ffd884', trail: [], impact: o.impact || 10, impactR: o.impactR || 44,
      onArrive: o.onArrive || null, size: o.size || 5,
    });
  },

  soulOrbs(from, to, color, n) {
    for (let i = 0; i < (n || 4); i++) {
      const mx = (from.x + to.x) / 2 + (Math.random() * 2 - 1) * 50;
      const my = (from.y + to.y) / 2 - 46 - Math.random() * 30;
      this.orbs.push({
        x1: from.x + (Math.random() * 2 - 1) * 14, y1: from.y + (Math.random() * 2 - 1) * 14,
        x2: to.x, y2: to.y, mx, my, x: from.x, y: from.y, t: 0,
        dur: 0.42 + i * 0.05, delay: i * 0.05, color: color || '#ff4a5a', trail: [],
        impact: 4, impactR: 26, size: 3.4, onArrive: null,
      });
    }
  },

  pillar(x, y, color) {
    this.pillars.push({ x, y, life: 0, max: 0.8, color: color || '#8dff9e' });
    this.ring(x, y + 6, color || '#8dff9e', 62, 0.5, 3);
    for (let i = 0; i < 12; i++) {
      if (this.parts.length >= this.MAX) break;
      const a = Math.random() * Math.PI * 2, r = 6 + Math.random() * 24;
      this.parts.push({
        x: x + Math.cos(a) * r, y: y + Math.sin(a) * r * 0.35 + 4,
        vx: (Math.random() - 0.5) * 24, vy: -(60 + Math.random() * 110), g: -30,
        life: 0, max: 0.5 + Math.random() * 0.45, size: 2 + Math.random() * 1.6,
        color: Math.random() < 0.45 ? '#fff2b0' : (color || '#8dff9e'),
      });
    }
  },

  /* dodge / miss: quick side-dash + translucent afterimage ghost (DOM, inside dmg-layer) */
  dodge(unit, dir) {
    if (!unit || !unit.el) return;
    const el = unit.el;
    el.classList.remove('dodge'); void el.offsetWidth; el.classList.add('dodge');
    setTimeout(() => { if (el) el.classList.remove('dodge'); }, 380);
    const sp = el.querySelector('.sprite'); const layer = document.getElementById('dmg-layer');
    if (!sp || !layer) return;
    const lp = localPoint(sp, document.getElementById('scr-battle'));
    const img = el.querySelector('.sprite img');
    const g = document.createElement('div');
    g.className = 'dodge-ghost';
    g.style.left = lp.x + 'px'; g.style.top = lp.y + 'px';
    g.style.width = lp.w + 'px'; g.style.height = lp.h + 'px';
    g.style.setProperty('--gdx', ((dir || 1) * -18) + 'px');
    /* hero cards are full-bleed portraits (cover); enemy cards hold transparent sprites (contain) */
    if (unit.side === 'enemy') { g.style.backgroundSize = 'contain'; g.style.backgroundPosition = '50% 50%'; g.style.backgroundRepeat = 'no-repeat'; }
    if (img) g.style.backgroundImage = `url('${img.getAttribute('src')}')`;
    layer.appendChild(g);
    setTimeout(() => g.remove(), 420);
  },

  deathBurst(x, y, color) {
    this.ring(x, y, '#ffe6b0', 76, 0.36, 3);
    this.flash(x, y, '#fff0cc', 70, 0.2);
    this.burst(x, y, color || '#ff8a5a', 26, { speed: 280, g: 180, size: 2.8 });
    this.burst(x, y, '#9a8f80', 16, { speed: 160, g: -60, size: 2.4 });
  },

  flashScreen(color, alpha) {
    this.flashes.push({ screen: true, color: color || '#ff3d58', life: 0, max: 0.5, alpha: alpha || 0.3 });
  },

  /* ---------------- render ---------------- */
  draw() {
    const c = this.ctx; if (!c) return;
    c.clearRect(0, 0, this.W, this.H);
    c.save();
    c.globalCompositeOperation = 'lighter';

    // pillars (heal columns)
    for (const p of this.pillars) {
      const t = p.life / p.max, a = Math.sin(Math.PI * Math.min(1, t)) * 0.9;
      const w = 42 + 20 * t, h = 150;
      const g = c.createLinearGradient(0, p.y - h, 0, p.y + 10);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(0.55, this.hexA(p.color, 0.34 * a));
      g.addColorStop(1, this.hexA(p.color, 0.0));
      c.globalAlpha = 1; c.fillStyle = g;
      c.beginPath(); c.moveTo(p.x - w * 0.5, p.y + 8); c.lineTo(p.x - w * 0.18, p.y - h); c.lineTo(p.x + w * 0.18, p.y - h); c.lineTo(p.x + w * 0.5, p.y + 8); c.closePath(); c.fill();
      c.globalAlpha = a; c.strokeStyle = p.color; c.lineWidth = 2;
      c.beginPath(); c.ellipse(p.x, p.y + 8, w * 0.62 * (0.7 + 0.5 * t), 9, 0, 0, 6.2832); c.stroke();
    }

    // rings (shockwaves)
    for (const r of this.rings) {
      const t = r.life / r.max, k = 1 - Math.pow(1 - t, 3);
      const rad = r.r0 + (r.r1 - r.r0) * k;
      c.globalAlpha = (1 - t) * 0.85;
      c.strokeStyle = r.color; c.lineWidth = Math.max(1, r.lw * (1 - t * 0.7));
      c.beginPath(); c.arc(r.x, r.y, rad, 0, 6.2832); c.stroke();
    }

    // slash arcs
    for (const a of this.arcs) {
      const t = a.life / a.max, fade = Math.pow(1 - t, 1.4);
      const sweep = a.dir * 0.55 * t;
      const a0 = a.base - a.span / 2 + sweep, a1 = a0 + a.span * (1 - t * 0.45);
      c.globalAlpha = fade * 0.32; c.strokeStyle = a.color; c.lineWidth = a.lw * 2.6 * (1 - t * 0.4); c.lineCap = 'round';
      c.beginPath(); c.arc(a.x, a.y, a.r, a0, a1); c.stroke();
      c.globalAlpha = fade; c.strokeStyle = a.color; c.lineWidth = a.lw * (1 - t * 0.5); c.lineCap = 'round';
      c.beginPath(); c.arc(a.x, a.y, a.r, a0, a1); c.stroke();
      c.globalAlpha = fade * 0.95; c.strokeStyle = '#ffffff'; c.lineWidth = Math.max(1, a.lw * 0.33 * (1 - t * 0.5));
      c.beginPath(); c.arc(a.x, a.y, a.r - 3, a0 + 0.14, a1 - 0.06); c.stroke();
      c.globalAlpha = fade * 0.35; c.lineWidth = a.lw * 0.5;
      c.beginPath(); c.arc(a.x, a.y, a.r + 5, a0, a1); c.stroke();
    }

    // lightning bolts
    for (const b of this.bolts) {
      const t = b.life / b.max, a = Math.pow(1 - t, 1.2);
      c.globalAlpha = a; c.strokeStyle = b.color; c.lineWidth = 3.2; c.lineJoin = 'round';
      c.beginPath(); b.pts.forEach((p, i) => i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)); c.stroke();
      c.globalAlpha = a * 0.9; c.strokeStyle = '#ffffff'; c.lineWidth = 1.3;
      c.beginPath(); b.pts.forEach((p, i) => i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)); c.stroke();
    }

    // orbiting projectiles (comet trails)
    for (const o of this.orbs) {
      if (o.delay > 0) continue;
      for (let i = 0; i < o.trail.length; i++) {
        const p = o.trail[i], f = (i + 1) / o.trail.length;
        c.globalAlpha = f * 0.7;
        c.fillStyle = i > o.trail.length - 3 ? '#fff7dc' : o.color;
        c.beginPath(); c.arc(p.x, p.y, (o.size || 5) * f * 0.95, 0, 6.2832); c.fill();
      }
      c.globalAlpha = 1;
      const g = c.createRadialGradient(o.x, o.y, 0, o.x, o.y, 26);
      g.addColorStop(0, '#ffffff'); g.addColorStop(0.35, o.color); g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g; c.beginPath(); c.arc(o.x, o.y, 26, 0, 6.2832); c.fill();
    }

    // sparks
    for (const p of this.parts) {
      const t = p.life / p.max, a = Math.pow(1 - t, 1.1);
      c.globalAlpha = a; c.fillStyle = p.color;
      c.beginPath(); c.arc(p.x, p.y, Math.max(0.6, p.size * (0.45 + a * 0.75)), 0, 6.2832); c.fill();
    }

    // impact glows / screen flashes
    for (const f of this.flashes) {
      const t = f.life / f.max, a = Math.pow(1 - t, 2);
      if (f.screen) {
        c.globalAlpha = a * (f.alpha || 0.3); c.fillStyle = f.color;
        c.fillRect(0, 0, this.W, this.H);
      } else {
        const r = f.r * (0.55 + t * 0.75);
        const g = c.createRadialGradient(f.x, f.y, 0, f.x, f.y, r);
        g.addColorStop(0, this.hexA(f.color, 0.9 * a)); g.addColorStop(0.5, this.hexA(f.color, 0.42 * a)); g.addColorStop(1, this.hexA(f.color, 0));
        c.globalAlpha = 1; c.fillStyle = g;
        c.beginPath(); c.arc(f.x, f.y, r, 0, 6.2832); c.fill();
      }
    }

    c.restore();
    c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
  },

  hexA(hex, a) {
    if (!hex || hex[0] !== '#') return hex;
    const h = hex.length === 4 ? '#' + hex[1] + hex[1] + hex[2] + hex[2] + hex[3] + hex[3] : hex;
    const r = parseInt(h.slice(1, 3), 16), g = parseInt(h.slice(3, 5), 16), b = parseInt(h.slice(5, 7), 16);
    return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
  },
};
