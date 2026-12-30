/* =========================================================
   ECLIPSE CHRONICLE — audio.js
   SFX: 2026-12-30 전면 리뉴얼 — 단순 사인/트라이앵글 비프음 제거,
        노이즈 스윕 + 서브베이스 피치드롭 + 크런치 + 메탈릭 레이어링
        (펀치감용 soft-clip → 컴프레서 → 마스터 게인 체인)
   · 모든 사운드는 enabled=false 이면 즉시 무음 스킵 (AudioContext 생성 자체를 하지 않음)
   · 첫 접속 기본값 OFF / newGameFlow() 무음 가드 유지
   ========================================================= */
'use strict';

const SFX = {
  ctx: null,
  enabled: false,   /* 2026-12-30 첫 접속 기본값 OFF — 상단 스피커 버튼·설정에서 직접 ON 할 때만 재생 (첨에 띡 노이즈 방지) */
  master: null,
  mix: null,
  comp: null,
  shaper: null,
  noiseBuf: null,
  plays: {},        /* 이름별 재생 횟수 (검증용) */
  totalPlays: 0,
  _lastAt: 0,

  _log(name) {
    this.plays[name] = (this.plays[name] || 0) + 1;
    this.totalPlays++;
    this._lastAt = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
  },

  init() {
    if (!this.enabled || this.ctx) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const c = this.ctx = new AC();
      /* 믹스 버스 → 소프트 클립(펀치) → 컴프레서 → 마스터 게인 → 출력 */
      const mix = c.createGain();
      mix.gain.value = 0.9;
      let node = mix;
      try {
        const ws = c.createWaveShaper();
        const curve = new Float32Array(1024);
        for (let i = 0; i < 1024; i++) {
          const x = (i / 1023) * 2 - 1;
          curve[i] = Math.tanh(x * 1.7) / Math.tanh(1.7) * 0.94;
        }
        ws.curve = curve; ws.oversample = '2x';
        node.connect(ws); node = ws;
        this.shaper = ws;
      } catch (e) {}
      try {
        const cp = c.createDynamicsCompressor();
        cp.threshold.value = -17; cp.knee.value = 16; cp.ratio.value = 5; cp.attack.value = 0.002; cp.release.value = 0.14;
        node.connect(cp); node = cp;
        this.comp = cp;
      } catch (e) {}
      this.master = c.createGain();
      this.master.gain.value = 0.62;
      node.connect(this.master);
      this.master.connect(c.destination);
      this.mix = mix;
      /* 1.2초 화이트노이즈 버퍼 하나를 재사용 (매 소리마다 새 버퍼 생성 방지) */
      const len = Math.floor(c.sampleRate * 1.2);
      const buf = c.createBuffer(1, len, c.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
    } catch (e) { this.ctx = null; }
  },

  ok() {
    if (!this.enabled) return false;
    if (!this.ctx) this.init();
    if (!this.ctx) return false;
    if (this.ctx.state === 'suspended') { try { this.ctx.resume(); } catch (e) {} }
    return true;
  },

  _r(a) { return 1 + (Math.random() * 2 - 1) * (a == null ? 0.06 : a); },

  /* ---- low-level layers (callers must have passed ok()) ---- */
  /* filtered noise burst with attack + exponential decay + frequency sweep */
  _n(dur, vol, when, type, f0, f1, q, attack) {
    try {
      const c = this.ctx, t = c.currentTime + (when || 0);
      const src = c.createBufferSource();
      src.buffer = this.noiseBuf;
      const off = Math.random() * 0.55;
      src.start(t, off, Math.min(1.1, dur + 0.06));
      const f = c.createBiquadFilter();
      f.type = type || 'bandpass';
      f.frequency.setValueAtTime(Math.max(20, f0 || 1000), t);
      if (f1 && f1 !== f0) f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
      f.Q.value = q == null ? 1 : q;
      const g = c.createGain();
      const atk = attack == null ? 0.003 : attack;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0003, vol), t + atk);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f); f.connect(g); g.connect(this.mix);
    } catch (e) {}
  },

  /* oscillator with optional pitch drop/rise and optional lowpass tone shaping */
  _o(type, f0, f1, dur, vol, when, attack, cutoff) {
    try {
      const c = this.ctx, t = c.currentTime + (when || 0);
      const o = c.createOscillator(), g = c.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(Math.max(15, f0), t);
      if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(15, f1), t + dur);
      const atk = attack == null ? 0.004 : attack;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0003, vol), t + atk);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      if (cutoff) {
        const f = c.createBiquadFilter();
        f.type = 'lowpass'; f.frequency.setValueAtTime(cutoff, t); f.Q.value = 0.7;
        o.connect(f); f.connect(g);
      } else {
        o.connect(g);
      }
      g.connect(this.mix);
      o.start(t); o.stop(t + dur + 0.04);
    } catch (e) {}
  },

  /* legacy basic tone (kept for compatibility) */
  tone(freq, dur, type, vol, when, slideTo) {
    if (!this.ok()) return;
    this._o(type || 'sine', freq, slideTo, dur, vol || 0.15, when);
  },

  /* legacy filtered noise burst (kept for compatibility) */
  noise(dur, vol, freq, q, when, type, slideTo) {
    if (!this.ok()) return;
    this._n(dur, vol || 0.2, when, type || 'bandpass', freq || 1200, slideTo, q == null ? 0.8 : q, 0.008);
  },

  /* =========================================================
     game sounds
     ========================================================= */

  /* 촥~~ 버튼 클릭 — 칼집에서 칼이 빠져나가는 금속 스와이프 */
  click() {
    if (!this.ok()) return; this._log('click');
    const r = this._r(0.09);
    this._n(0.03, 0.24, 0, 'bandpass', 2500 * r, 1500, 1.3, 0.001);          /* crisp attack tick */
    this._n(0.085, 0.30, 0, 'bandpass', 5400 * r, 850, 3.6, 0.004);         /* 촤— descending resonant swipe */
    this._n(0.07, 0.15, 0, 'highpass', 6800, 3200, 0.7, 0.002);             /* airy shear */
    this._o('triangle', 3350 * r, 2450, 0.075, 0.05, 0.004, 0.003);         /* metallic ring */
    this._o('sine', 4950 * r, 3850, 0.05, 0.028, 0.006, 0.003);             /* upper partial */
    this._o('sine', 195, 85, 0.055, 0.11, 0, 0.002);                        /* tiny low body */
  },

  /* 뒤로/취소 — 낮고 부드러운 역방향 스와이프 */
  back() {
    if (!this.ok()) return; this._log('back');
    const r = this._r(0.05);
    this._n(0.075, 0.17, 0, 'bandpass', 2600 * r, 480, 2.2, 0.005);
    this._n(0.03, 0.08, 0, 'highpass', 4200, 2000, 0.7, 0.002);
    this._o('sine', 310, 165, 0.065, 0.08, 0, 0.003);
  },

  /* 모달/패널 열기 — 상승 기류 + 작은 벨 */
  open() {
    if (!this.ok()) return; this._log('open');
    this._n(0.2, 0.16, 0, 'bandpass', 480, 2600, 1.3, 0.05);
    this._o('sine', 420, 640, 0.16, 0.06, 0.04, 0.02);
    this._o('triangle', 1240, 1240, 0.15, 0.035, 0.09, 0.003);
  },

  /* 무기 스윙 휘두름 (평타·강타 swing) — 날카로운 칼바람 */
  slash() {
    if (!this.ok()) return; this._log('slash');
    const r = this._r(0.08);
    this._n(0.13, 0.25, 0, 'bandpass', 5200 * r, 820, 1.7, 0.014);
    this._n(0.1, 0.12, 0.004, 'highpass', 5200, 2100, 0.8, 0.008);
    this._o('triangle', 2950 * r, 2200, 0.09, 0.034, 0.012, 0.01);
  },

  /* 스킬 시전 바람 (skill wind-up) */
  cast() {
    if (!this.ok()) return; this._log('cast');
    this._n(0.22, 0.16, 0, 'bandpass', 340, 2900, 1.4, 0.06);
    this._o('sawtooth', 170, 540, 0.2, 0.055, 0, 0.05, 1400);
    this._o('sine', 880, 1760, 0.18, 0.035, 0.04, 0.03);
  },

  /* 평타 착탄 — 묵직한 타격 (썩 + 저음 펀치 + 파편) */
  hit() {
    if (!this.ok()) return; this._log('hit');
    const r = this._r(0.08);
    this._o('sine', 175 * r, 42, 0.16, 0.44, 0, 0.003);                    /* sub thud */
    this._o('triangle', 105 * r, 58, 0.1, 0.16, 0, 0.002);
    this._n(0.1, 0.30, 0, 'lowpass', 1100, 220, 0.9, 0.002);                /* body thump */
    this._n(0.06, 0.19, 0, 'bandpass', 1900 * r, 880, 1.8, 0.001);          /* crunch */
    this._n(0.025, 0.16, 0, 'highpass', 3900, 2400, 0.7, 0.001);            /* snap transient */
  },

  /* 치명타 — 묵직한 폭발 임팩트 + 참격 + 크런치 */
  crit() {
    if (!this.ok()) return; this._log('crit');
    const r = this._r(0.06);
    this._o('sine', 215 * r, 30, 0.42, 0.52, 0, 0.003);                     /* sub boom */
    this._o('triangle', 120 * r, 52, 0.24, 0.24, 0, 0.002);                /* mid punch */
    this._n(0.5, 0.34, 0, 'lowpass', 3600, 140, 0.8, 0.004);                /* explosion burst */
    this._n(0.17, 0.27, 0, 'bandpass', 6800 * r, 700, 1.7, 0.006);          /* slash sweep */
    this._n(0.09, 0.24, 0.012, 'bandpass', 1300, 480, 1.6, 0.002);          /* crunch */
    this._o('triangle', 2350 * r, 1500, 0.18, 0.06, 0.008, 0.004);         /* sharp ping */
    this._n(0.32, 0.10, 0.06, 'highpass', 5400, 2200, 0.6, 0.02);           /* debris tail */
  },

  /* 스킬 착탄 — 폭발 + 참격 + 크런치 + 마력의 울림 */
  skill() {
    if (!this.ok()) return; this._log('skill');
    const r = this._r(0.06);
    this._n(0.12, 0.25, 0, 'bandpass', 6200 * r, 780, 1.7, 0.006);          /* pre slash */
    this._o('sine', 168 * r, 34, 0.46, 0.48, 0.02, 0.004);                 /* boom */
    this._n(0.42, 0.30, 0.02, 'lowpass', 2800, 120, 0.8, 0.006);            /* explosion */
    this._n(0.1, 0.25, 0.03, 'bandpass', 1100, 400, 1.5, 0.002);            /* crunch */
    this._o('triangle', 1450 * r, 2500, 0.24, 0.055, 0.03, 0.012);         /* magic shing */
    this._o('sine', 2200, 3300, 0.2, 0.035, 0.05, 0.012);
    this._n(0.3, 0.09, 0.05, 'highpass', 4600, 1400, 0.7, 0.03);            /* air tail */
  },

  /* 회복 — 따뜻한 상승 차임 */
  heal() {
    if (!this.ok()) return; this._log('heal');
    this._o('sine', 620, 880, 0.22, 0.07, 0, 0.02);
    this._o('sine', 930, 1240, 0.24, 0.05, 0.06, 0.02);
    this._n(0.26, 0.04, 0, 'highpass', 5000, 8000, 0.6, 0.06);
  },

  /* 사망 — 저음 붕괴 */
  death() {
    if (!this.ok()) return; this._log('death');
    this._o('sine', 190, 30, 0.42, 0.36, 0, 0.004);
    this._n(0.4, 0.22, 0, 'lowpass', 900, 90, 0.9, 0.004);
    this._o('sawtooth', 260, 60, 0.3, 0.06, 0, 0.006, 900);
  },

  /* 전리품 획득 — 반짝이는 상승 아르페지오 */
  loot() {
    if (!this.ok()) return; this._log('loot');
    [660, 880, 1320, 1760].forEach((f, i) => {
      this._o('triangle', f, f, 0.18, 0.075, i * 0.055, 0.003);
      this._n(0.04, 0.05, i * 0.055, 'highpass', 7000, 5000, 0.7, 0.002);
    });
  },

  /* 금화 — 금속성 짤랑 */
  coin() {
    if (!this.ok()) return; this._log('coin');
    const r = this._r(0.05);
    this._o('triangle', 2700 * r, 2500, 0.07, 0.07, 0, 0.002);
    this._o('sine', 4100, 3800, 0.09, 0.04, 0.005, 0.002);
    this._o('triangle', 3200 * r, 3000, 0.09, 0.06, 0.055, 0.002);
    this._o('sine', 4700, 4400, 0.1, 0.035, 0.06, 0.002);
    this._n(0.02, 0.08, 0, 'highpass', 6000, 6000, 0.6, 0.001);
  },

  /* 강화 성공 — 모루 타격 + 금속 울림 + 상승 광채 */
  enhance() {
    if (!this.ok()) return; this._log('enhance');
    this._o('sine', 130, 55, 0.14, 0.34, 0, 0.002);
    this._n(0.06, 0.24, 0, 'bandpass', 3200 * this._r(0.08), 1400, 1.8, 0.001);
    this._o('triangle', 1040, 1000, 0.35, 0.08, 0.004, 0.003);
    this._o('sine', 1580, 1500, 0.28, 0.05, 0.008, 0.003);
    this._o('sine', 2420, 2300, 0.22, 0.035, 0.012, 0.003);
    this._n(0.35, 0.08, 0.02, 'highpass', 1500, 6500, 0.8, 0.08);
  },

  /* 강화 실패 — 둔탁한 금속 부딪힘 + 하강 그르렁 */
  enhanceFail() {
    if (!this.ok()) return; this._log('enhanceFail');
    this._n(0.28, 0.24, 0, 'lowpass', 700, 140, 0.9, 0.003);
    this._o('sawtooth', 190, 58, 0.38, 0.14, 0, 0.005, 700);
    this._o('triangle', 420, 250, 0.12, 0.05, 0, 0.003);
    this._o('sine', 110, 45, 0.2, 0.26, 0, 0.003);
  },

  /* 스테이지 클리어/승리 — 웅장한 승리 팡파르 (브라스 + 팀파니 + 심벌) */
  victory() {
    if (!this.ok()) return; this._log('victory');
    const chord = (notes, dur, when, vol) => notes.forEach((f, i) => this._o(i === 0 ? 'sawtooth' : 'triangle', f, f, dur, vol * (i === 0 ? 0.9 : 0.75), when + i * 0.004, 0.012, 2600));
    /* da-da-da-DAA */
    chord([523], 0.11, 0, 0.16); chord([523], 0.11, 0.12, 0.16); chord([523], 0.11, 0.24, 0.16);
    chord([392, 523, 659, 784], 0.42, 0.36, 0.17);
    /* final grand chord */
    chord([392, 523, 659, 784, 1046], 0.95, 0.82, 0.2);
    this._o('sine', 1046, 1046, 0.8, 0.07, 0.84, 0.02);
    /* timpani */
    [0, 0.36, 0.82].forEach((w, i) => {
      this._o('sine', 115, 52, 0.3, 0.4, w, 0.002);
      this._n(0.06, 0.2, w, 'lowpass', 420, 150, 0.7, 0.002);
      if (i === 1) this._o('sine', 150, 75, 0.24, 0.24, w + 0.12, 0.002);
    });
    /* cymbal crash + sparkle tail */
    this._n(1.0, 0.15, 0.82, 'highpass', 5200, 3600, 0.5, 0.02);
    [1568, 2093, 2637].forEach((f, i) => this._o('sine', f, f, 0.35, 0.035, 0.98 + i * 0.06, 0.004));
  },

  /* 패배 — 하강하는 단조 브라스 */
  defeat() {
    if (!this.ok()) return; this._log('defeat');
    [392, 330, 262, 196].forEach((f, i) => {
      this._o('sawtooth', f, f, 0.4, 0.11, i * 0.17, 0.02, 1100);
      this._o('sine', f / 2, f / 2, 0.42, 0.08, i * 0.17, 0.02);
    });
    this._o('sine', 90, 42, 0.5, 0.3, 0, 0.004);
  },

  /* 레벨업 — 밝은 상승 아르페지오 + 반짝임 */
  levelup() {
    if (!this.ok()) return; this._log('levelup');
    [523, 659, 784, 1046, 1318].forEach((f, i) => {
      this._o('triangle', f, f, 0.22, 0.08, i * 0.065, 0.004);
      this._o('sine', f * 2, f * 2, 0.16, 0.03, i * 0.065 + 0.01, 0.004);
    });
    this._o('sine', 120, 55, 0.18, 0.28, 0, 0.003);
    this._n(0.4, 0.06, 0.02, 'highpass', 6000, 9000, 0.6, 0.08);
  },

  /* 웨이브/보스 등장 — 낮은 뿔나팔 + 바람 */
  wave() {
    if (!this.ok()) return; this._log('wave');
    this._o('sawtooth', 196, 220, 0.36, 0.1, 0, 0.04, 900);
    this._o('sine', 98, 88, 0.32, 0.16, 0, 0.03);
    this._n(0.3, 0.1, 0, 'bandpass', 560, 2400, 1.0, 0.08);
  },

  /* 옵션 재설정 — 주사위 굴림 + 쇳소리 */
  reroll() {
    if (!this.ok()) return; this._log('reroll');
    this._n(0.07, 0.18, 0, 'bandpass', 2600, 900, 1.7, 0.003);
    this._n(0.05, 0.13, 0.05, 'bandpass', 3200, 1200, 1.7, 0.003);
    this._o('triangle', 520, 1040, 0.14, 0.07, 0.01, 0.006);
    this._o('sine', 1560, 780, 0.2, 0.05, 0.07, 0.006);
  },
};

/* =========================================================
   ECLIPSE CHRONICLE — BGM (2026-12-30 로비 BGM 교체)
   · 서로 완전히 다른 3곡 (music 생성 인스트루멘탈 → ffmpeg 크로스페이드 루프 · 112kbps · 44.1kHz 스테레오)
       lobby  : 2026-12-30 교체 — 빠른 템포의 긴장감 있는 다크 판타지 로비 테마
                스타카토 저음 현악 오스티나토·전쟁 드럼·파이프 오르간·하프시코드·브라스 · 125 BPM · 72초
       battle : 긴박한 일반 전투 테마 · 현악 오스티나토·피치카토·브라스·타악 · 136 BPM · 64초 (변경 없음)
       boss   : 압도적인 보스/결투장 테마 · 전쟁 드럼·금관·합창 패드·일렉+스트링 빌드업 · 148 BPM · 62초 (변경 없음)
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
  /* 첫 유저 터치/클릭 — 자동재생 정책 플래그 해제.
     2026-12-30: 이미 BGM ON 상태로 재접속한 경우, 첫 터치에서 현재 트랙이 멈춰 있으면 이어서 재생 (재접속 후 BGM 무음 버그 수정) */
  unlock() {
    this.unlocked = true;
    if (!this.cur || !this._audible()) return;
    const a = this.tracks[this.cur];
    if (!a || a.paused) { this._tryPlay(this.cur); this._fade(this.cur, this.vol, 400, false); }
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
    if (this.bgmOn) this.userStarted = true;   /* 저장된 BGM ON → 첫 터치(unlock)에서 바로 이어 재생 */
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
