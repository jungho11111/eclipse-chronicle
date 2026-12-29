/* =========================================================
   ECLIPSE CHRONICLE — audio.js  (Web Audio synthesized SFX)
   All sounds are guarded: no AudioContext -> silently skipped.
   ========================================================= */
'use strict';

const SFX = {
  ctx: null,
  enabled: true,
  master: null,

  init() {
    if (this.ctx) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
    } catch (e) { this.ctx = null; }
  },

  ok() {
    if (!this.enabled) return false;
    if (!this.ctx) this.init();
    if (!this.ctx) return false;
    if (this.ctx.state === 'suspended') { try { this.ctx.resume(); } catch (e) {} }
    return true;
  },

  /* basic tone */
  tone(freq, dur, type, vol, when, slideTo) {
    if (!this.ok()) return;
    try {
      const c = this.ctx, t = c.currentTime + (when || 0);
      const o = c.createOscillator(), g = c.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(freq, t);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol || 0.15, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(this.master);
      o.start(t); o.stop(t + dur + 0.02);
    } catch (e) {}
  },

  /* filtered noise burst */
  noise(dur, vol, freq, q, when, type, slideTo) {
    if (!this.ok()) return;
    try {
      const c = this.ctx, t = c.currentTime + (when || 0);
      const len = Math.max(1, Math.floor(c.sampleRate * dur));
      const buf = c.createBuffer(1, len, c.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = c.createBufferSource(); src.buffer = buf;
      const f = c.createBiquadFilter(); f.type = type || 'bandpass';
      f.frequency.setValueAtTime(freq || 1200, t);
      if (slideTo) f.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t + dur);
      f.Q.value = q || 0.8;
      const g = c.createGain();
      g.gain.setValueAtTime(vol || 0.2, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f); f.connect(g); g.connect(this.master);
      src.start(t); src.stop(t + dur + 0.02);
    } catch (e) {}
  },

  /* ---- game sounds ---- */
  click() { this.tone(620, 0.05, 'square', 0.045); this.tone(1240, 0.07, 'triangle', 0.05, 0.01); this.noise(0.05, 0.05, 3200, 1.5, 0, 'highpass'); },
  back()  { this.tone(480, 0.07, 'triangle', 0.05, 0, 320); },
  open()  { this.tone(300, 0.1, 'sine', 0.07, 0, 620); this.noise(0.12, 0.04, 2600, 1, 0.02, 'highpass'); },
  slash() { this.noise(0.16, 0.16, 2600, 1.2, 0, 'bandpass', 600); this.tone(900, 0.09, 'sawtooth', 0.04, 0, 300); },
  hit()   { this.noise(0.1, 0.14, 500, 0.9, 0, 'lowpass'); this.tone(140, 0.12, 'sine', 0.12, 0, 60); },
  crit()  { this.noise(0.26, 0.24, 2400, 0.7, 0, 'bandpass', 240); this.tone(180, 0.32, 'sine', 0.22, 0, 42); this.tone(1040, 0.14, 'square', 0.06, 0.01, 420); },
  heal()  { this.tone(520, 0.16, 'sine', 0.06, 0, 880); this.tone(780, 0.2, 'sine', 0.05, 0.07, 1180); },
  death() { this.tone(240, 0.34, 'sawtooth', 0.07, 0, 60); this.noise(0.3, 0.1, 400, 0.8, 0, 'lowpass', 120); },
  loot()  { [660, 880, 1320].forEach((f, i) => this.tone(f, 0.16, 'triangle', 0.07, i * 0.06)); },
  coin()  { this.tone(1320, 0.05, 'square', 0.035); this.tone(1760, 0.1, 'square', 0.04, 0.04); },
  enhance() { this.noise(0.1, 0.22, 3000, 2, 0, 'bandpass'); this.tone(340, 0.42, 'triangle', 0.12, 0, 280); this.tone(1320, 0.32, 'sine', 0.08, 0.01); this.tone(1980, 0.22, 'sine', 0.05, 0.02); },
  enhanceFail() { this.noise(0.3, 0.2, 300, 0.8, 0, 'lowpass'); this.tone(160, 0.36, 'sawtooth', 0.1, 0, 70); },
  victory() { [523, 659, 784, 1046].forEach((f, i) => { this.tone(f, 0.32, 'triangle', 0.09, i * 0.11); this.tone(f / 2, 0.34, 'sine', 0.06, i * 0.11); }); },
  defeat()  { [392, 330, 262, 196].forEach((f, i) => this.tone(f, 0.4, 'sine', 0.09, i * 0.16)); },
  levelup() { [523, 659, 784, 1046, 1318].forEach((f, i) => this.tone(f, 0.24, 'square', 0.045, i * 0.07)); },
  wave()  { this.tone(220, 0.25, 'sine', 0.1, 0, 440); this.noise(0.25, 0.06, 800, 1, 0, 'bandpass', 2400); },
  reroll() { this.noise(0.08, 0.16, 2400, 1.6, 0, 'bandpass', 900); this.tone(520, 0.12, 'triangle', 0.07, 0.01, 1040); this.tone(1560, 0.18, 'sine', 0.05, 0.06, 780); },
};

/* =========================================================
   ECLIPSE CHRONICLE — BGM (2026-12-29)
   내장 루프 3곱 (assets/audio/bgm_lobby.mp3 · bgm_battle.mp3 · bgm_boss.mp3 · 96kbps 40초)
   · 화면·전투 전환 시 부드러운 크로스페이드/스위치 (BGM.set('lobby'|'battle'|'boss'))
   · 상단 사운드 토글(음소거 ON/OFF) 연동 (BGM.setMuted)
   · 브라우저 자동재생 정책: 첫 유저 클릭/터치 전에는 대기 → BGM.unlock()
   ========================================================= */
const BGM = {
  srcs: { lobby:'assets/audio/bgm_lobby.mp3', battle:'assets/audio/bgm_battle.mp3', boss:'assets/audio/bgm_boss.mp3' },
  vol: 0.32,
  cur: null,
  muted: false,
  unlocked: false,
  tracks: {},
  fades: {},
  _get(name) {
    if (!this.srcs[name]) return null;
    let a = this.tracks[name];
    if (!a) {
      try {
        a = this.tracks[name] = new Audio(this.srcs[name]);
        a.loop = true; a.preload = 'auto'; a.volume = 0;
      } catch (e) { return null; }
    }
    return a;
  },
  _tryPlay(name) {
    const a = this._get(name); if (!a) return;
    if (!this.unlocked) return;
    try { const p = a.play(); if (p && p.catch) p.catch(() => {}); } catch (e) {}
  },
  _fade(name, target, ms, pauseAtEnd) {
    const a = this._get(name); if (!a) return;
    if (this.fades[name]) { clearInterval(this.fades[name]); delete this.fades[name]; }
    const from = Number(a.volume) || 0;
    if (target > 0) this._tryPlay(name);
    const steps = Math.max(1, Math.round(ms / 50));
    let i = 0;
    this.fades[name] = setInterval(() => {
      i++;
      const k = Math.min(1, i / steps);
      try { a.volume = Math.max(0, Math.min(1, from + (target - from) * k)); } catch (e) {}
      if (i >= steps) {
        clearInterval(this.fades[name]); delete this.fades[name];
        if (target === 0 && pauseAtEnd) { try { a.pause(); } catch (e) {} }
      }
    }, 50);
  },
  /* 화면·전투 전환에서 호출 — 같은 트랙이면 유지, 다르면 부드럽게 교체 */
  set(name) {
    if (!this.srcs[name]) name = null;
    if (name === this.cur) return;
    const old = this.cur;
    this.cur = name;
    if (old) this._fade(old, 0, 450, true);
    if (name && !this.muted && this.unlocked) {
      const a = this._get(name); if (a) { try { a.currentTime = 0; } catch (e) {} }
      this._fade(name, this.vol, 700, false);
    }
  },
  /* 첫 유저 터치/클릭 — 자동재생 정책 해제 후 현재 트랙 시작 */
  unlock() {
    if (this.unlocked) return;
    this.unlocked = true;
    if (this.cur && !this.muted) {
      const a = this._get(this.cur); if (a) { try { if (a.paused) a.currentTime = 0; } catch (e) {} }
      this._fade(this.cur, this.vol, 800, false);
    }
  },
  /* 상단 사운드 토글(음소거 ON/OFF) 연동 — muted=true 면 페이드아웃 후 정지 */
  setMuted(m) {
    this.muted = !!m;
    if (!this.cur) return;
    if (this.muted) this._fade(this.cur, 0, 250, true);
    else if (this.unlocked) this._fade(this.cur, this.vol, 600, false);
  },
  stop() { for (const k in this.tracks) { try { this.tracks[k].pause(); this.tracks[k].volume = 0; } catch (e) {} } this.cur = null; },
};
