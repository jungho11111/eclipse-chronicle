/* =========================================================
   ECLIPSE CHRONICLE — main.js  (boot + ember particles)
   ========================================================= */
'use strict';

(function () {
  /* ---------- ambient ember particle canvas ---------- */
  const canvas = document.getElementById('embers');
  const ctx = canvas.getContext('2d');
  let W = 0, H = 0;
  let particles = [];
  const COUNT = 34;

  /* ---------- portrait auto-rotate (mirrors the CSS media query in style.css) ---------- */
  const ROT_MQ = window.matchMedia('(orientation:portrait) and (max-width:700px)');
  function isRotated() { return ROT_MQ.matches; }

  function resize() {
    const vw = window.innerWidth, vh = window.innerHeight;
    if (isRotated()) {
      /* the body is rotated 90°, so the canvas' own box is vh wide and vw tall */
      W = canvas.width = vh; H = canvas.height = vw;
    } else {
      W = canvas.width = vw; H = canvas.height = vh;
    }
    for (const p of particles) { if (p.x > W || p.y > H) Object.assign(p, makeP(true)); }
    /* battle VFX overlay canvas follows the battle screen's layout box */
    if (typeof VFX !== 'undefined' && VFX.active) VFX.syncSize();
  }
  window.addEventListener('resize', resize);
  window.addEventListener('resize', () => { if (typeof UI !== 'undefined' && UI.onResize) UI.onResize(); if (typeof UI !== 'undefined' && UI.tutReposition) UI.tutReposition(); });   /* v1.0.2: 리사이즈 시 튜토리얼 스포트라이트 재정렬 */
  window.addEventListener('orientationchange', () => setTimeout(resize, 60));
  if (ROT_MQ.addEventListener) ROT_MQ.addEventListener('change', resize);
  else if (ROT_MQ.addListener) ROT_MQ.addListener(resize);
  resize();

  function makeP(initial) {
    return {
      x: Math.random() * W,
      y: initial ? Math.random() * H : H + Math.random() * H * 0.25,
      r: 0.6 + Math.random() * 1.8,
      vy: -(8 + Math.random() * 24),
      vx: (Math.random() - 0.5) * 12,
      life: initial ? Math.random() * 6 : 0,
      max: 6 + Math.random() * 8,
      hue: 16 + Math.random() * 22,
      a: 0.22 + Math.random() * 0.45,
      ph: Math.random() * 6.28,
    };
  }
  for (let i = 0; i < COUNT; i++) particles.push(makeP(true));

  let last = 0;
  function loop(ts) {
    requestAnimationFrame(loop);
    const dt = Math.min(0.05, ((ts - last) / 1000) || 0);
    last = ts;
    ctx.clearRect(0, 0, W, H);
    for (const p of particles) {
      p.life += dt;
      p.y += p.vy * dt;
      p.x += (p.vx + Math.sin(ts / 900 + p.ph) * 12) * dt;
      if (p.life > p.max || p.y < -24) Object.assign(p, makeP(false));
      const t = p.life / p.max;
      const alpha = Math.sin(Math.PI * clamp(t, 0, 1)) * p.a;
      if (alpha <= 0.01) continue;
      const rad = p.r * 4;
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, rad);
      g.addColorStop(0, `hsla(${p.hue},100%,74%,${alpha})`);
      g.addColorStop(0.42, `hsla(${p.hue},100%,56%,${alpha * 0.5})`);
      g.addColorStop(1, 'hsla(20,100%,42%,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, p.y, rad, 0, 6.2832);
      ctx.fill();
    }
  }
  requestAnimationFrame(loop);

  /* ---------- which way the phone is held ----------
     2026-12-29 사용자 제보: "이거 계속 거꾸로 돌아가;;;"
     · 기존 devicemotion(accelerationIncludingGravity.x) 자동 rot-ccw 토글은 W3C/안드로이드 부호가 반대이거나
       손이 흔들리면 180° 반대 방향으로 계속 뒤집혔다 (디바운스/히스테리시스 없음).
     · 완전 제거: 기본 +90° 한 방향으로 고정(피클 미니앱 실기기와 동일).
     · 왼손/반대 방향을 원하는 유저는 설정 모달의 `화면 방향 전환` 토글(ec_settings.rotCcw, 기본 false)로만 바꿨다. */
  function applyScreenDir() {
    const ccw = !!(typeof State !== 'undefined' && State.settings && State.settings.rotCcw);
    document.documentElement.classList.toggle('rot-ccw', ccw);
    return ccw;
  }
  window.applyScreenDir = applyScreenDir;

  /* ---------- boot ---------- */
  let oriTried = false;
  function boot() {
    /* 2026-12-29 1계정 1세션 — 새 탭이 열리면 기존 탭은 즉시 차단된다 (단일 탭 · 자동 테스트에는 영향 없음) */
    if (typeof ECSession !== 'undefined' && ECSession && typeof ECSession.start === 'function') ECSession.start();
    State.load();
    /* 2026-12-30 첫 접속 기본값: 효과음 OFF — 저장된 ec_settings.audio === true 일 때만 SFX.enabled = true (새 세이브·미저장은 false) */
    SFX.enabled = !!(State.settings && State.settings.audio === true);
    /* 2026-12-31 012 (R2-01): 재접속 시 '효과음 OFF + BGM ON' 조합에서 BGM 이 영구 무음이 되던 버그 —
       마스터 음소거 기준을 상단 스피커 아이콘과 동일하게 "효과음 또는 BGM 중 하나라도 켜져 있으면 소리 ON" 으로 맞춘다 */
    if (typeof BGM !== 'undefined') {
      const sndOn = !!(State.settings && (State.settings.audio === true || State.settings.bgmOn === true));
      BGM.syncSettings(false);
      BGM.setMuted(!sndOn);
    }
    /* 2026-12-29 화면 방향은 유저 설정(ec_settings.rotCcw)으로만 결정 — 자동 뒤집기 없음 */
    applyScreenDir();
    /* 2026-12-30: 앱 실행 직후 스플래시/로딩(#scr-boot) → 완료 시 타이틀(#scr-title)로 자동 전환 */
    UI.show('boot');

    document.addEventListener('pointerdown', () => {
      /* 첫 유저 터치/클릭 — AudioContext 는 실제 효과음 재생 시점에만 생성(삼성 DAC 팝 노이즈 방지) */
      if (typeof BGM !== 'undefined') BGM.unlock();
      /* optional: let the OS rotate to real landscape when the WebView allows it;
         the CSS auto-rotation is the guaranteed fallback */
      if (!oriTried) {
        oriTried = true;
        try {
          if (screen.orientation && typeof screen.orientation.lock === 'function') {
            const pr = screen.orientation.lock('landscape');
            if (pr && pr.catch) pr.catch(() => {});
          }
        } catch (err) { /* keep the CSS rotation */ }
      }
    }, { passive: true });

    /* 2026-12-30 사운드 개편: 버튼을 누를 때마다 '촥' 클릭음 — onclick 핸들러가 이미 소리를 낸 경우(40ms 내)는 건너뛰고,
       소리를 내지 않은 버튼·[onclick] 요소만 SFX.click() 을 재생한다. SFX OFF 면 SFX.ok() 가 무음 스킵(AudioContext 생성 0) */
    document.addEventListener('click', (e) => {
      if (typeof SFX === 'undefined' || !SFX.enabled) return;
      const el = e.target && e.target.closest ? e.target.closest('button, [onclick]') : null;
      if (!el || el.disabled) return;
      const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      if (now - (SFX._lastAt || 0) < 40) return;
      try { SFX.click(); } catch (err) {}
    });

    /* offline heartbeat (2026-12-28): a hidden tab / leaving the page stamps lastActiveAt */
    document.addEventListener('visibilitychange', () => {
      if (!State.hasSave || !State.profile) return;
      if (document.visibilityState === 'hidden') {
        State.touchActive();
        /* 2026-12-31 014 — 화면이 가려지는 순간 대기 중인 클라우드 세이브를 즉시 플러시 */
        if (typeof CloudSync !== 'undefined' && CloudSync && typeof CloudSync.flush === 'function') { try { CloudSync.flush('hidden'); } catch (e) {} }
        return;
      }
      if (typeof UI !== 'undefined' && ['lobby', 'map', 'inventory', 'forge', 'shop', 'traits', 'pvp', 'tower'].includes(UI.cur)) UI.maybeShowOfflineReward();
    });
    window.addEventListener('pagehide', () => {
      if (State.hasSave && State.profile) State.touchActive();
      if (typeof CloudSync !== 'undefined' && CloudSync && typeof CloudSync.flush === 'function') { try { CloudSync.flush('pagehide'); } catch (e) {} }
    });
    window.addEventListener('beforeunload', () => { if (State.hasSave && State.profile) State.touchActive(); });

    document.addEventListener('keydown', (e) => {
      /* in-game price keypad: 0~9 · Backspace · Delete · Enter · Escape while open */
      if (typeof UI !== 'undefined' && UI.onPadKey && UI.onPadKey(e)) return;
      if (e.key !== 'Escape') return;
      if (typeof AdBridge !== 'undefined' && AdBridge.active) { AdBridge.cancel(); return; }
      if (typeof UI !== 'undefined' && UI.skillPopOpen && UI.skillPopOpen()) { UI.closeSkillPop(); return; }   /* v1.0.2 스킬 설명 팝업 먼저 닫기 */
      const m = document.getElementById('modal-root');
      if (m && m.classList.contains('open')) { UI.closeModal(); return; }
      /* 2026-12-30 전체 채팅 패널이 열려 있으면 Escape 로 먼저 닫는다 */
      if (typeof Chat !== 'undefined' && Chat && Chat.onKey && Chat.onKey(e)) return;
      if (UI.cur !== 'lobby' && UI.cur !== 'title' && UI.cur !== 'create' && UI.cur !== 'battle' && UI.cur !== 'server' && UI.cur !== 'charsel') UI.back();
    });

    // close battle menu on outside tap
    document.addEventListener('pointerdown', (e) => {
      const pop = document.getElementById('battle-menu');
      if (pop && pop.classList.contains('open')) {
        if (!e.target.closest('#battle-menu') && !e.target.closest('.battle-menu-btn')) pop.classList.remove('open');
      }
    }, true);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
