/* =========================================================
   ECLIPSE CHRONICLE — audio.js  (v1.1.0 · 2026-12-30)
   SFX: 순수 Web Audio 합성(얇은 탁·탁) 폐기 → 실제 .mp3 고임팩트 샘플 8종을
        fetch → AudioContext.decodeAudioData() → AudioBuffer 로 지연 프리로드해 재생.
        · assets/audio/sfx_hit_slash.mp3  (날카로운 베기 + 저음 바디)
        · assets/audio/sfx_hit_heavy.mp3  (묵직한 둔기/강타)
        · assets/audio/sfx_crit.mp3       (쇳소리 + 폭발 서브베이스 + 잔향)
        · assets/audio/sfx_skill_magic.mp3(흑염/마법 폭발 + 파동)
        · assets/audio/sfx_skill_slash.mp3(스킬 연격/참격)
        · assets/audio/sfx_click.mp3      (쫀득한 촥)
        · assets/audio/sfx_victory.mp3    (승리 팡파르)
        · assets/audio/sfx_enhance_ok.mp3 (강화 성공 금속 공명 + 차임)
   · 첫 접속 기본값 OFF — enabled=false 이면 AudioContext 생성 0 · fetch 0 (음소거 규칙 유지)
   · 스피커/BGM ON 이후에만 프리로드 시작 · 재생마다 playbackRate 0.92~1.08 + 볼륨 랜덤화로 반복감 제거
   · 직업별 차별화: 광전사/수호기사 heavy·slash · 그림자칼날 빠른 slash · 흑마도사/심판관 magic
   ========================================================= */
'use strict';

const SFX = {
  ctx: null,
  enabled: false,   /* 2026-12-30 첫 접속 기본값 OFF — 스피커/설정에서 직접 ON 할 때만 로드·재생 */
  master: null,
  comp: null,
  buffers: {},      /* name → AudioBuffer (decodeAudioData 결과) */
  loading: {},      /* name → Promise */
  failed: {},
  pending: {},      /* 첫 재생이 디코딩보다 먼저 들어온 경우 대기 큐 */
  plays: {},        /* 이름별 재생 횟수 (검증용) */
  totalPlays: 0,
  _lastAt: 0,
  _seq: 0,
  _vol: 0.92,
  srcs: {
    hit_slash:   'assets/audio/sfx_hit_slash.mp3',
    hit_heavy:   'assets/audio/sfx_hit_heavy.mp3',
    crit:        'assets/audio/sfx_crit.mp3',
    skill_magic: 'assets/audio/sfx_skill_magic.mp3',
    skill_slash: 'assets/audio/sfx_skill_slash.mp3',
    click:       'assets/audio/sfx_click.mp3',
    victory:     'assets/audio/sfx_victory.mp3',
    enhance_ok:  'assets/audio/sfx_enhance_ok.mp3',
  },
  /* 직업 → 타격 계열 (광전사·수호기사 heavy/slash · 그림자칼날 빠른 slash · 흑마도사·심판관 magic) */
  classStyle(cls) {
    if (cls === 'berserker') return { family: 'heavy', rate: 1.0,  layer: 'hit_slash', layerVol: 0.35 };
    if (cls === 'vanguard')  return { family: 'heavy', rate: 0.94, layer: 'hit_slash', layerVol: 0.28 };
    if (cls === 'assassin')  return { family: 'slash', rate: 1.08, layer: null,        layerVol: 0 };
    if (cls === 'arcanist')  return { family: 'magic', rate: 1.04, layer: 'skill_magic', layerVol: 0.55 };
    if (cls === 'paladin')   return { family: 'magic', rate: 0.98, layer: 'skill_magic', layerVol: 0.5 };
    return { family: 'slash', rate: 1.0, layer: null, layerVol: 0 };
  },

  _log(name) {
    this.plays[name] = (this.plays[name] || 0) + 1;
    this.totalPlays++;
    this._lastAt = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
  },

  init() {
    if (!this.enabled) return;
    if (this.ctx) { this._preload(); return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const c = this.ctx = new AC();
      this.master = c.createGain();
      this.master.gain.value = this._vol;
      let node = this.master;
      try {
        const cp = c.createDynamicsCompressor();
        cp.threshold.value = -14; cp.knee.value = 18; cp.ratio.value = 4; cp.attack.value = 0.002; cp.release.value = 0.16;
        this.master.connect(cp);
        node = cp;
        this.comp = cp;
      } catch (e) {}
      node.connect(c.destination);
      this._preload();
    } catch (e) { this.ctx = null; }
  },

  /* 스피커 ON 이후에만 mp3 8종을 fetch → decodeAudioData 로 AudioBuffer 프리로드 */
  _preload() {
    if (!this.ctx || !this.enabled) return;
    Object.keys(this.srcs).forEach(k => { this._load(k); });
  },

  _load(name) {
    if (!this.ctx || !this.enabled) return null;
    if (this.buffers[name]) return Promise.resolve(this.buffers[name]);
    if (this.loading[name]) return this.loading[name];
    const url = this.srcs[name];
    if (!url || typeof fetch !== 'function') return null;
    const ctx = this.ctx;
    const p = fetch(url)
      .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); })
      .then(ab => new Promise((resolve, reject) => {
        /* callback 형식(Safari/구 WebView 호환) 우선, Promise 반환형도 지원 */
        let done = false;
        const okB = b => { if (!done) { done = true; resolve(b); } };
        const bad = e => { if (!done) { done = true; reject(e || new Error('decodeAudioData failed')); } };
        try {
          const ret = ctx.decodeAudioData(ab, okB, bad);
          if (ret && typeof ret.then === 'function') ret.then(okB, bad);
        } catch (e) { bad(e); }
      }))
      .then(buf => {
        this.buffers[name] = buf;
        this.loading[name] = null;
        this._flush(name);
        return buf;
      })
      .catch(err => {
        this.failed[name] = String((err && err.message) || err);
        this.loading[name] = null;
        return null;
      });
    this.loading[name] = p;
    return p;
  },

  /* 프리로드 완료 대기 (테스트/검증용) */
  preloadAll() {
    if (!this.enabled) return Promise.resolve(false);
    this.init();
    if (!this.ctx) return Promise.resolve(false);
    return Promise.all(Object.keys(this.srcs).map(k => this._load(k))).then(list => list.every(Boolean));
  },

  ok() {
    if (!this.enabled) return false;
    if (!this.ctx) this.init();
    if (!this.ctx) return false;
    if (this.ctx.state === 'suspended') { try { this.ctx.resume(); } catch (e) {} }
    return true;
  },

  _r(amp) { return 1 + (Math.random() * 2 - 1) * (amp == null ? 0.06 : amp); },

  _flush(name) {
    const q = this.pending[name];
    if (!q || !q.length || !this.ctx || !this.buffers[name]) return;
    this.pending[name] = [];
    q.forEach(o => this._fire(name, o));
  },

  /* 핵심 재생 — AudioBufferSourceNode + playbackRate(0.92~1.08) + 볼륨 미세 랜덤 */
  _fire(name, opts) {
    try {
      const c = this.ctx; const buf = this.buffers[name];
      if (!c || !buf) return;
      const o = opts || {};
      const src = c.createBufferSource();
      src.buffer = buf;
      const baseRate = Number(o.rate) > 0 ? Number(o.rate) : 1;
      const jitter = o.noJitter ? 0 : (Math.random() * 2 - 1) * 0.04;
      src.playbackRate.value = Math.max(0.92, Math.min(1.08, baseRate + jitter));
      const g = c.createGain();
      const vol = (o.vol == null ? 0.9 : Number(o.vol)) * (o.noJitter ? 1 : (0.93 + Math.random() * 0.12));
      g.gain.value = Math.max(0, Math.min(1.4, vol));
      src.connect(g);
      g.connect(this.master || c.destination);
      src.start(c.currentTime + (Number(o.when) || 0));
    } catch (e) {}
  },

  /* 재생 진입점 — 버퍼 미준비 시(첫 ON 직후) 로그만 남기고 디코딩 완료 후 즉시 재생 */
  _play(name, opts) {
    if (!this.ok()) return false;
    if (!this.srcs[name]) return false;
    if (this.buffers[name]) { this._fire(name, opts); return true; }
    if (!this.failed[name]) {
      this.pending[name] = this.pending[name] || [];
      if (this.pending[name].length < 3) this.pending[name].push(opts || {});
      this._load(name);
    }
    return true;
  },

  /* 두 샘플을 아주 살짝 겹쳐 레이어링 (예: 강타 = heavy + slash) */
  _layer(names) {
    names.forEach((n, i) => {
      if (!n) return;
      this._play(n.name, Object.assign({}, n.opts, { when: n.opts && n.opts.when != null ? n.opts.when : i * 0.008 }));
    });
  },

  /* 레거시 호환 (게임 코드에서 직접 호출하지 않음) */
  tone(freq, dur, type, vol, when) { if (!this.ok()) return; this._play('click', { rate: 1, vol: 0.2, when: when || 0 }); },
  noise(dur, vol, freq, q, when) { if (!this.ok()) return; this._play('hit_slash', { rate: 1, vol: 0.2, when: when || 0 }); },

  /* =========================================================
     game sounds — 실제 mp3 샘플 매핑 + 직업별 차별화
     ========================================================= */

  /* 촥 — 쫀득한 금속/가죽 터치 */
  click() {
    if (!this.ok()) return; this._log('click');
    const r = this._r(0.05);
    this._play('click', { rate: 0.98 * r, vol: 0.78 });
  },

  /* 뒤로/취소 — 낮은 톤의 촥 */
  back() {
    if (!this.ok()) return; this._log('back');
    this._play('click', { rate: 0.86 * this._r(0.04), vol: 0.55 });
  },

  /* 모달/패널 열기 — 밝은 톤의 촥 */
  open() {
    if (!this.ok()) return; this._log('open');
    this._play('click', { rate: 1.08 * this._r(0.04), vol: 0.6 });
  },

  /* 무기 스윙 — 날카로운 베기 (그림자칼날은 더 빠르게) */
  slash(cls) {
    if (!this.ok()) return; this._log('slash');
    const S = this.classStyle(cls);
    const rate = (S.family === 'slash' ? 1.07 : (S.family === 'heavy' ? 0.95 : 1.0)) * this._r(0.045);
    this._play('hit_slash', { rate, vol: 0.62 });
  },

  /* 스킬 시전 준비 — 흑마도사/심판관은 마법 파동, 그 외 빠른 칼바람 */
  cast(cls) {
    if (!this.ok()) return; this._log('cast');
    const S = this.classStyle(cls);
    if (S.family === 'magic') this._play('skill_magic', { rate: 1.09 * this._r(0.04), vol: 0.5 });
    else this._play('hit_slash', { rate: 1.16 * this._r(0.04), vol: 0.42 });
  },

  /* 평타 착탄 — 직업별 계열 (heavy / slash / magic) + playbackRate·볼륨 랜덤화 */
  hit(cls) {
    if (!this.ok()) return; this._log('hit');
    const S = this.classStyle(cls);
    if (S.family === 'magic') {
      this._play('skill_magic', { rate: 1.1 * this._r(0.04), vol: 0.56 });
      return;
    }
    if (S.family === 'heavy') {
      this._play('hit_heavy', { rate: S.rate * this._r(0.045), vol: 0.92 });
      if (S.layer) this._play('hit_slash', { rate: 1.0 * this._r(0.05), vol: S.layerVol, when: 0.008 });
    } else {
      this._play('hit_slash', { rate: S.rate * this._r(0.045), vol: 0.86 });
    }
  },

  /* 치명타 — 쇳소리 + 폭발 서브베이스 + 잔향 (+ 직업 계열 레이어) */
  crit(cls) {
    if (!this.ok()) return; this._log('crit');
    const S = this.classStyle(cls);
    this._play('crit', { rate: 0.98 * this._r(0.04), vol: 0.98 });
    if (S.family === 'magic') this._play('skill_magic', { rate: 1.02, vol: 0.42, when: 0.01 });
    else if (S.family === 'heavy') this._play('hit_heavy', { rate: 0.9 * this._r(0.03), vol: 0.5, when: 0.006 });
    else this._play('hit_slash', { rate: 1.1 * this._r(0.04), vol: 0.45, when: 0.006 });
  },

  /* 스킬 착탄 — 직업 계열 (참격 / 마법 폭발) */
  skill(cls) {
    if (!this.ok()) return; this._log('skill');
    const S = this.classStyle(cls);
    if (S.family === 'magic') {
      this._play('skill_magic', { rate: S.rate * this._r(0.04), vol: 0.98 });
      this._play('crit', { rate: 1.12 * this._r(0.03), vol: 0.34, when: 0.02 });
    } else {
      this._play('skill_slash', { rate: (S.family === 'slash' ? 1.05 : 0.98) * this._r(0.04), vol: 0.95 });
      if (S.family === 'heavy') this._play('hit_heavy', { rate: 0.92, vol: 0.45, when: 0.14 });
    }
  },

  /* 회복 — 밝은 차임 */
  heal() {
    if (!this.ok()) return; this._log('heal');
    this._play('enhance_ok', { rate: 1.14 * this._r(0.03), vol: 0.5 });
  },

  /* 사망 — 낮게 꺼지는 강타 */
  death() {
    if (!this.ok()) return; this._log('death');
    this._play('hit_heavy', { rate: 0.78 * this._r(0.03), vol: 0.72 });
  },

  /* 전리품 — 반짝이는 강화 차임 */
  loot() {
    if (!this.ok()) return; this._log('loot');
    this._play('enhance_ok', { rate: 1.1 * this._r(0.03), vol: 0.6 });
  },

  /* 금화 — 높은 금속 짤랑 */
  coin() {
    if (!this.ok()) return; this._log('coin');
    this._play('enhance_ok', { rate: 1.26 * this._r(0.03), vol: 0.48 });
  },

  /* 강화 성공 — 금속 공명 + 차임 */
  enhance() {
    if (!this.ok()) return; this._log('enhance');
    this._play('enhance_ok', { rate: 1.0 * this._r(0.03), vol: 0.95 });
  },

  /* 강화 실패 — 낮은 둔탁 */
  enhanceFail() {
    if (!this.ok()) return; this._log('enhanceFail');
    this._play('hit_heavy', { rate: 0.8 * this._r(0.03), vol: 0.88 });
  },

  /* 승리 — 웅장한 팡파르 */
  victory() {
    if (!this.ok()) return; this._log('victory');
    this._play('victory', { rate: 1.0 * this._r(0.02), vol: 1.0 });
  },

  /* 패배 — 낮은 강타 + 하강 */
  defeat() {
    if (!this.ok()) return; this._log('defeat');
    this._play('hit_heavy', { rate: 0.72 * this._r(0.02), vol: 0.85 });
    this._play('hit_heavy', { rate: 0.62, vol: 0.6, when: 0.18 });
  },

  /* 레벨업 — 강화 차임 상승 + 승리 샘플 낮게 */
  levelup() {
    if (!this.ok()) return; this._log('levelup');
    this._play('enhance_ok', { rate: 1.12 * this._r(0.03), vol: 0.75 });
    this._play('victory', { rate: 1.08, vol: 0.32, when: 0.05 });
  },

  /* 웨이브/보스 등장 — 낮은 강타 */
  wave() {
    if (!this.ok()) return; this._log('wave');
    this._play('hit_heavy', { rate: 0.84 * this._r(0.03), vol: 0.78 });
  },

  /* 옵션 재설정 — 빠른 촥 두 번 */
  reroll() {
    if (!this.ok()) return; this._log('reroll');
    this._play('click', { rate: 1.1 * this._r(0.04), vol: 0.62 });
    this._play('click', { rate: 0.96 * this._r(0.04), vol: 0.5, when: 0.06 });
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
