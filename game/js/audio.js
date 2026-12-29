/* =========================================================
   ECLIPSE CHRONICLE — audio.js  (Web Audio synthesized SFX)
   All sounds are guarded: no AudioContext -> silently skipped.
   ========================================================= */
'use strict';

const SFX = {
  ctx: null,
  enabled: false,   /* 2026-12-30 첫 접속 기본값 OFF — 상단 스피커 버튼·설정에서 직접 ON 할 때만 재생 (첨에 띡 노이즈 방지) */
  master: null,

  init() {
    if (!this.enabled || this.ctx) return;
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
   ECLIPSE CHRONICLE — BGM (v1.0.2 · 2026-12-29 전면 리뉴얼)
   · 서로 완전히 다른 3곡 (music 생성 인스트루멘탈 → ffmpeg 크로스페이드 루프 · 112kbps · 44.1kHz 스테레오)
       lobby  : 장엄하고 신비로운 성채 테마 · 오르간·하프·저음 현악 · 82 BPM · 66초
       battle : 긴박한 일반 전투 테마 · 현악 오스티나토·피치카토·브라스·타악 · 136 BPM · 64초
       boss   : 압도적인 보스/결투장 테마 · 전쟁 드럼·금관·합창 패드·일렉+스트링 빌드업 · 148 BPM · 62초
   · 곡 전환 시 부드러운 크로스페이드 (BGM.set('lobby'|'battle'|'boss'))
   · 설정: BGM ON/OFF(ec_settings.bgmOn) · 음량 슬라이더(ec_settings.bgmVol 0~100) → BGM.syncSettings()
   · 상단 사운드 토글(마스터 음소거) 연동 (BGM.setMuted)
   · 브라우저 자동재생 정책: 첫 유저 클릭/터치 전에는 대기 → BGM.unlock()
   ========================================================= */
const BGM = {
  srcs: { lobby:'assets/audio/bgm_lobby.mp3', battle:'assets/audio/bgm_battle.mp3', boss:'assets/audio/bgm_boss.mp3' },
  vol: 0.35,          /* 목표 음량 0~1 (ec_settings.bgmVol / 100) */
  bgmOn: false,       /* 2026-12-30 기본값 OFF — 설정 모달 BGM 전용 ON/OFF (ec_settings.bgmOn) */
  cur: null,
  muted: false,       /* 상단 사운드 토글(마스터) — SFX 와 함께 음소거 */
  unlocked: false,
  userStarted: false, /* 2026-12-29: 첫 접속 자동재생 끔 — 설정에서 켤 때만 true */
  tracks: {},
  fades: {},
  _audible() { return this.userStarted && this.unlocked && !this.muted && this.bgmOn !== false && this.vol > 0; },
  _get(name) {
    if (!this.srcs[name]) return null;
    if (!this.userStarted || this.muted || this.bgmOn === false || this.vol <= 0) return null;
    let a = this.tracks[name];
    if (!a) {
      try {
        a = this.tracks[name] = new Audio(this.srcs[name]);
        a.loop = true; a.preload = 'none'; a.volume = 0;
      } catch (e) { return null; }
    }
    return a;
  },
  _tryPlay(name) {
    const a = this._get(name); if (!a) return;
    if (!this._audible()) return;
    try {
      if (a.paused) {
        a.muted = true;
        const p = a.play();
        if (p && p.catch) p.catch(() => {});
        setTimeout(() => { try { if (this._audible() && this.cur === name) a.muted = false; } catch (e) {} }, 120);
      } else {
        a.muted = false;
      }
    } catch (e) {}
  },
  _fade(name, target, ms, pauseAtEnd) {
    /* 2026-12-30 수정: 페이드아웃(음소거·BGM OFF·트랙 전환)은 이미 만들어진 트랙이 있으면 _get 의 음소거 가드와 무관하게 줄여야 한다 */
    const a = this.tracks[name] || this._get(name); if (!a) return;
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
  /* 화면·전투 전환에서 호출 — 같은 트랙이면 유지, 다르면 부드럽게 교차 페이드 */
  set(name) {
    if (!this.srcs[name]) name = null;
    if (name === this.cur) return;
    const old = this.cur;
    this.cur = name;
    if (old) this._fade(old, 0, 450, true);
    if (name && this._audible()) {
      const a = this._get(name); if (a) { try { a.currentTime = 0; } catch (e) {} }
      this._fade(name, this.vol, 700, false);
    }
  },
  /* 첫 유저 터치/클릭 — 자동재생 정책 플래그만 해제 (오디오 칩 웨이크업 팝 노이즈 방지를 위해 자동 재생은 하지 않음) */
  unlock() {
    this.unlocked = true;
  },
  /* 상단 사운드 토글(마스터 음소거) — muted=true 면 페이드아웃 후 정지 */
  setMuted(m) {
    this.muted = !!m;
    if (!this.cur) return;
    if (!this._audible()) this._fade(this.cur, 0, 250, true);
    else this._fade(this.cur, this.vol, 600, false);
  },
  /* ec_settings.bgmOn · ec_settings.bgmVol 반영 (부팅/로드 시 1회 · apply=true 면 재생 중인 곡에도 즉시) */
  syncSettings(apply) {
    const st = (typeof State !== 'undefined' && State && State.settings) ? State.settings : null;
    this.bgmOn = !!(st && st.bgmOn === true);   /* 2026-12-30 기본 OFF — 저장된 bgmOn === true 일 때만 ON */
    const raw = st ? Number(st.bgmVol) : NaN;
    const pct = isFinite(raw) ? Math.max(0, Math.min(100, raw)) : 35;
    this.vol = pct / 100;
    if (apply && this.cur) {
      if (this._audible()) { this._tryPlay(this.cur); this._fade(this.cur, this.vol, 160, false); }
      else this._fade(this.cur, 0, 200, true);
    }
    return { on: this.bgmOn, vol: pct };
  },
  /* 설정 모달 BGM 전용 토글 */
  setEnabled(on) {
    this.bgmOn = !!on;
    this.unlocked = true;
    if (this.bgmOn) this.userStarted = true;
    if (!this.cur) return;
    if (this._audible()) { this._tryPlay(this.cur); this._fade(this.cur, this.vol, 300, false); }
    else this._fade(this.cur, 0, 250, true);
  },
  /* 설정 모달 음량 슬라이더 (0~1) */
  setVolume(v01) {
    this.vol = Math.max(0, Math.min(1, Number(v01) || 0));
    this.unlocked = true;
    if (this.vol > 0 && this.bgmOn !== false) this.userStarted = true;
    if (!this.cur) return;
    if (this._audible()) { this._tryPlay(this.cur); this._fade(this.cur, this.vol, 120, false); }
    else this._fade(this.cur, 0, 120, true);
  },
  stop() { for (const k in this.tracks) { try { this.tracks[k].pause(); this.tracks[k].volume = 0; } catch (e) {} } this.cur = null; },
};
