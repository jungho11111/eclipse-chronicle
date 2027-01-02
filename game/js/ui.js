/* =========================================================
   ECLIPSE CHRONICLE v3 — ui.js
   Cinder UI-native screens. Written from scratch for the 700×390
   landscape stage (auto-rotated portrait phones) and 1280×720.
   No styles or helpers are carried over from chaos-v2.
   ========================================================= */
'use strict';

/* ---------- Cinder sprite icons (gold set) ---------- */
const cicon = (name, cls) => `<i class="ci ci-${name}${cls ? ' ' + cls : ''}"></i>`;
const ICON = {
  coin: cicon('coin'), gem: cicon('gem'), blades: cicon('sword'),
  audioOn: cicon('sound'), audioOff: cicon('mute'), back: cicon('arrow', 'ci-back'),
  lock: cicon('lock'), check: cicon('check'), close: cicon('cross'),
  bag: cicon('bag'), plus: cicon('plus'), trait: cicon('flame'), shield: cicon('shield'),
  skull: cicon('skull'),
};
/* 2026-12-29 3D 다이아 아이콘 (assets/gem_icon.png) — 촌스러운 ◆ 텍스트 마름모 대체 */
const GEM_ICO = `<img class="gem-ico" src="assets/gem_icon.png" alt="다이아">`;
/* diamond crest (marker_waypoint) with the ember flame inside */
const CREST = `<span class="crest"><i class="ci ci-flame"></i></span>`;
/* pencil glyph for nickname edit buttons (inline SVG — Cinder has no pencil sprite) */
const PENCIL = `<svg class="ico-pencil" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4.2L19.4 8.8a2.2 2.2 0 0 0 0-3.1l-1.1-1.1a2.2 2.2 0 0 0-3.1 0L4 15.8V20z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M13.8 6.2l4 4" fill="none" stroke="currentColor" stroke-width="2"/></svg>`;
/* 2026-12-29 우편함 봉투 아이콘 (Cinder 스프라이트에 봉투 아이콘이 없어 PENCIL 과 같은 인라인 SVG 톤으로) */
const MAIL_ICO = `<svg class="ico-mail" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5.5" width="18" height="13" rx="2.2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M3.8 7.2 12 13l8.2-5.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>`;
/* 2026-12-29 Google 로그인 버튼용 4색 G 마크 (서버 모드 타이틀·설정) */
const GOOGLE_G = `<svg class="g-mark" viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>`;
/* 우편 만료일 표기 (KST YYYY.MM.DD) */
function fmtMailDate(ms) {
  const k = new Date(Number(ms) + 9 * 3600 * 1000);
  if (!isFinite(k.getTime())) return '';
  return `${k.getUTCFullYear()}.${String(k.getUTCMonth() + 1).padStart(2, '0')}.${String(k.getUTCDate()).padStart(2, '0')}`;
}
function escAttr(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

function sellPriceFor(mv, pct) { return prettyGold(mv * pct / 100); }
function fmtStatNum(k, v) {
  const D = BASE_STAT_DEFS[k];
  const n = Math.round(v * (D && D.scale ? D.scale : 1) * (k === 'dmgReduce' ? 100 : 10)) / (k === 'dmgReduce' ? 100 : 10);
  if (k === 'dmgReduce') return (Number.isInteger(n) ? String(n) : String(n).replace(/0+$/, '').replace(/\.$/, '')) + '%';
  return (Number.isInteger(n) ? n : n.toFixed(1)) + (D && D.pct ? '%' : '');
}
function fmtDmgReducePct(v) { const n = Math.round((v || 0) * 100) / 100; return (Number.isInteger(n) ? String(n) : String(n).replace(/0+$/, '').replace(/\.$/, '')) + '%'; }
function fmtTrim1(v) { const n = Math.round(v * 10) / 10; return Number.isInteger(n) ? String(n) : n.toFixed(1); }
function fmtSpdPct(v) { return fmtTrim1((v || 0) * (BASE_STAT_DEFS.spd.scale || SPD_PCT_SCALE)) + '%'; }
/* 2026-12-29 퀘스트 KST 리셋 남은 시간 표기 (예: 9시간 12분 · 2일 3시간 · 12분) */
function fmtQuestRemain(ms) {
  if (!(ms > 0)) return '곧 리셋';
  const totalMin = Math.floor(ms / 60000);
  const d = Math.floor(totalMin / 1440), h = Math.floor((totalMin % 1440) / 60), m = totalMin % 60;
  if (d > 0) return `${d}일 ${h}시간`;
  if (h > 0) return `${h}시간 ${m}분`;
  return `${Math.max(1, m)}분`;
}

/* =========================================================
   2026-12-29 v1.0.2 초간단 4스텝 스포트라이트 튜토리얼 정의
   목표 버튼 하나만 금빛 테두리로 강조 + 딱 1줄 안내 + 건너뛰기
   ========================================================= */
const TUT_STEPS = [
  { sels: ['[data-tut="start"]'],     text: '모험을 시작해 첫 전투를 클리어하세요', label: '모험 시작' },
  { sels: ['[data-tut="inventory"]'], text: '장비를 눌러 캐릭터에 착용하세요',   label: '인벤토리' },
  { sels: ['[data-tut="forge"]'],     text: '장비를 강화해 전투력을 올려 보세요', label: '대장간' },
  { sels: ['[data-tut="heroes"]', '[data-tut="codex"]'], text: '도감 등록과 스킬로 더 강해지세요', label: '영웅 · 도감' },
];

/* =========================================================
   2026-12-31 런치 공지 팝업 상수
   · AdMob 심사 승인 후에는 LAUNCH_AD_NOTICE_ENABLED = false 한 줄로 끈다.
   · 오늘 하루 보지 않기 저장 키: ec_notice_ad_hide_date = YYYY-MM-DD
   ========================================================= */
const LAUNCH_AD_NOTICE_ID = '20261231_ad_review';
const LAUNCH_AD_NOTICE_ENABLED = true;
const LAUNCH_AD_NOTICE_HIDE_KEY = 'ec_notice_ad_hide_date';

/* =========================================================
   2026-12-31 014 클라우드 세이브 사과 공지 팝업 상수
   · 1회성: [확인] 으로 닫으면 localStorage ec_notice_cloud_save_20261231_seen = '1' → 다시 뜨지 않음
   · 광고 심사 공지(adnotice)보다 먼저 표시 · 두 팝업이 동시에 뜨지 않도록 순차 처리
   ========================================================= */
const CLOUD_NOTICE_ID = 'notice_cloud_save_20261231';
const CLOUD_NOTICE_SEEN_KEY = 'ec_notice_cloud_save_20261231_seen';

/* position of el in the un-transformed layout space of root (CSS rotation safe) */
function localPoint(el, root) {
  let x = 0, y = 0, n = el;
  while (n && n !== root && n.offsetParent) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent; }
  return { x: x, y: y, w: el.offsetWidth, h: el.offsetHeight };
}

/* =========================================================
   UI core
   ========================================================= */
const UI = {
  cur: 'title',
  /* v1.1.0 실유저 랭킹 (TOP 100 · 전투력/레벨/무한의 탑) — 서버 rpc_ranking_top 응답 캐시 */
  rank: { tab: 'cp', loading: false, loaded: false, error: '', rows: [], me: null, total: 0, at: 0, byTab: {} },
  sel: {
    createCls: 'berserker', mapRegion: 0, mapStage: 0,
    invHero: 0, invSel: null,
    forgeSel: null, forgeFilter: 'all',
    traitTree: 'offense', traitSel: null, traitPage: null, traitConfirmReset: false, resetArmed: false, heroTab: 0,
    batchArm: null,
    hireTab: 0, hireSel: 0, hireSlotPick: 1, hireConfirm: null, hireSell: null,
    exKind: 'hero', exSort: 'priceAsc', exClass: 'all', exSlot: 'all', exGrade: 'all', exPage: 1, exPop: null,
    exMode: 'buy', exSearch: '',
    createNick: '', createNickErr: '', nickFrom: 'lobby', nickDraft: '', nickErr: '',
    repeatCount: 10, repeatStopLose: true, repeatStopFull: true, repeatStage: null, lastRepeat: null,
    offlineOpen: false, offlineReward: null,
    codexTab: 'monster', codexRegion: 'all', codexKillStatus: 'all', codexGrade: 'all', codexEnh: 'all', codexGearStatus: 'all', codexPage: 0,
    codexReg: null, codexDrop: null,
    pvpTab: 'near', towerSel: null, dungeonTab: 'tower', dailyTab: 'attend', rankTab: 'cp',
    tutOn: false,
    launchNoticeShownId: null,   /* 2026-12-31 런치 공지 팝업 — 이번 세션에 이미 띄운 공지 ID */
    cloudNoticeShownId: null,    /* 2026-12-31 014 클라우드 세이브 사과 공지 — 이번 세션에 이미 띄운 공지 ID */
    statDraft: { str:0, dex:0, int:0, vit:0, luk:0 }, statDraftHero: -1, statBuyN: 1,
    /* 2026-12-30 부팅 플로우 — 서버 선택 · 3슬롯 캐릭터 선택 */
    serverId: 's1', charSel: -1, createSlot: -1,
  },

  show(name) {
    this.cur = name;
    if (State.hasSave && State.party && State.expireHiredSnapshots) { State.expireHiredSnapshots(); this.drainHireExpiredToasts(); }
    document.querySelectorAll('.screen').forEach(s => s.classList.toggle('active', s.id === 'scr-' + name));
    const R = { boot: renderBoot, server: renderServer, charsel: renderCharSel, title: renderTitle, create: renderCreate, lobby: renderLobby, map: renderMap, inventory: renderInventory, forge: renderForge, shop: renderShop, traits: renderTraits,
                pvp: renderPvp, tower: renderTower, ranking: renderRanking };
    if (name === 'tower') { if (!DUNGEON_DEFS[this.sel.dungeonTab]) this.sel.dungeonTab = 'tower'; this.sel.towerSel = null; }   /* 던전 허브 진입 — 현재 선택된 던전 탭의 도전 가능 층으로 자동 포커스 */
    if (name !== 'battle' && typeof BGM !== 'undefined') BGM.set('lobby');   /* 전투 외 모든 화면 = 로비 BGM */
    if (name !== 'create') document.body.classList.remove('kb-create');   /* v1.0.2: 닉네임 키보드 레이아웃 해제 */
    if (name !== 'lobby') this.tutHide();   /* 로비를 떠나면 스포트라이트 숨김 (스텝은 유지) */
    if (R[name]) R[name]();
    /* 2026-12-31 013 — 랭킹 진입 시 15초 TTL 무시하고 강제 동기화(레벨·탑 최고층 포함) + 3탭 최신화 */
    if (name === 'ranking') { try { this.rankServerRefresh(true); } catch (e) {} }
    HUD.sync();
    /* 2026-12-31 012 (C-01): 로비 진입 시 서버 우편함 자동 조회 (5초 디바운스 캐시) — 새 우편 변화가 있으면 로비 배지 재렌더 */
    if (name === 'lobby' && State.hasSave && typeof State.exServerMode === 'function' && State.exServerMode() && typeof State.refreshMailInbox === 'function') {
      Promise.resolve().then(() => State.refreshMailInbox(false)).then(r => {
        if (r && r.ok && r.changed) {
          if (this.cur === 'lobby') { try { renderLobby(); } catch (e) {} }
          if (this._mailModalOpen()) this.renderMail(true);
        }
      }).catch(() => {});
    }
    /* 2026-12-30 로비·전투 실시간 채팅 — 화면 전환에 맞춰 미니 바/패널 표시·위치 갱신 */
    if (typeof Chat !== 'undefined' && Chat && Chat.onScreen) Chat.onScreen(name);
    if (name === 'lobby' && State.hasSave) { this.maybeShowOfflineReward(); this.maybeShowCloudNotice(); this.maybeShowLaunchNotice(); this.tutOnLobby(); }
    if (name === 'boot') this._bootStart();   /* 2026-12-30 스플래시 로딩 바 0% → 100% 뒤 타이틀로 자동 전환 */
  },

  go(name) {
    SFX.click();
    if (name === 'forge') this.sel.forgeFilter = 'all';
    if (name === 'map' && State.inv && State.party) {
      let s = clamp(State.world.selectedStage || 0, 0, STAGES.length - 1);
      if (!State.regionUnlocked(Math.floor(s / 10))) s = 0;
      this.sel.mapRegion = Math.floor(s / 10);
      this.sel.mapStage = s;
    }
    this.show(name);
  },

  back() {
    SFX.back();
    if (this.cur === 'charsel') { this.charselBack(); return; }
    if (this.cur === 'server') { this.backToTitle(); return; }
    if (!State.hasSave) { this.show('title'); return; }
    this.show('lobby');
  },

  toast(msg, kind) {
    const root = document.getElementById('toast-root');
    const t = document.createElement('div');
    t.className = 'toast ' + (kind || '');
    t.innerHTML = `<i class="toast-mark"></i><span>${msg}</span>`;
    root.appendChild(t);
    setTimeout(() => { t.remove(); }, 2250);
  },

  /* 016 서버 정본: 60초 하트비트 — 서버 last_seen_at 갱신 + 서버 잔고로 로컬 덮어쓰기(F12 변조 방어) */
  startServerHeartbeat() {
    if (this._srvHbTimer) return;
    this._srvHbTimer = setInterval(() => {
      try {
        if (typeof AUTH !== 'undefined' && AUTH && AUTH.session && typeof State !== 'undefined' && State && State.exServerMode && State.exServerMode() && State.srvHeartbeat) State.srvHeartbeat();
      } catch (e) {}
    }, 60000);
  },

  /* ---------- title / create ---------- */
  /* 2026-12-30: 타이틀 [게임 시작] → 바로 로비/생성이 아니라 서버 선택(#scr-server) → 캐릭터 선택(#scr-charsel) */
  continueGame() {
    if (!State.load()) { this.toast('저장된 기록이 없습니다', 'bad'); this.show('title'); return; }
    adminAutoChargeOnLogin();
    this.show('server');
  },
  newGameFlow() { this.sel.createCls = 'berserker'; this.sel.createNick = ''; this.sel.createNickErr = ''; this.show('server'); },
  /* ---------- 부팅 플로우: 스플래시 → 타이틀 → 서버 선택 → 캐릭터 선택(3슬롯) ---------- */
  /* 2026-12-31 013: 스플래시 로딩 클릭 스킵 제거 — 100% 완료 전에는 어떤 경로로도 건너뛸 수 없다(no-op) */
  bootSkip() { return; },
  backToTitle() { if (this.cur !== 'server') return; SFX.back(); this.show('title'); },
  pickServer(id) {
    if (!SERVERS.some(s => s.id === id)) return;
    SFX.click(); this.sel.serverId = id; renderServer();
  },
  /* 서버 선택: 화면 아무 곳이나 터치하거나 [게임 시작] → 캐릭터 선택 */
  serverGo() {
    if (this.cur !== 'server') return;
    SFX.click();
    /* 2026-12-30 서버 선택 저장(ec_settings.serverId) — 다음 접속부터 타이틀에 ● 아르카디아 표시 + 터치 시 캐릭터 선택 직행 */
    const sid = SERVERS.some(s => s.id === this.sel.serverId) ? this.sel.serverId : SERVERS[0].id;
    this.sel.serverId = sid;
    try { State.setServerId(sid); } catch (e) {}
    this.sel.charSel = -1;
    this.show('charsel');
  },
  charselBack() {
    if (this.cur !== 'charsel') return;
    SFX.back();
    this.show('server');   /* 캐릭터 선택 창 뒤로 → 항상 서버 선택(#scr-server)으로 (로비 직행 금지) */
  },
  /* 캐릭터 선택 카드 탭 — 빈 슬롯이면 캐릭터 생성(#scr-create), 생성된 캐릭터면 선택(금빛 테두리) */
  slotTap(i) {
    i = Math.max(0, Math.min(SLOT_COUNT - 1, Math.floor(Number(i) || 0)));
    if (!State.hasSlot(i)) {
      SFX.click();
      this.sel.createSlot = i; this.sel.createCls = 'berserker'; this.sel.createNick = ''; this.sel.createNickErr = '';
      this.show('create');
      return;
    }
    SFX.click();
    this.sel.charSel = i;
    renderCharSel();
  },
  /* 캐릭터 선택 → [게임 시작]: 해당 슬롯을 불러와 로비 진입 */
  async charGo() {
    if (this.cur !== 'charsel') return;
    const i = this.sel.charSel;
    if (!(i >= 0) || !State.hasSlot(i)) { SFX.back(); this.toast('캐릭터를 선택하세요', 'bad'); return; }
    if (!State.enterSlot(i)) { SFX.back(); this.toast('캐릭터를 불러올 수 없습니다', 'bad'); return; }
    SFX.open();
    adminAutoChargeOnLogin();
    this.sel.invHero = 0; this.sel.invSel = null; this.sel.forgeSel = null; this.sel.traitSel = null; this.sel.heroTab = 0;
    if (State.exServerMode && State.exServerMode() && typeof State.srvBootstrap === 'function') {
      /* 016 서버 정본: 이 슬롯의 서버 상태(골드·레벨·클리어·던전·퀘스트)로 덮어쓴 뒤 로비 진입 */
      try { await State.srvBootstrap(); } catch (e) {}
      try { State._offlineOffered = false; HUD.sync(); } catch (e) {}
    }
    this.show('lobby');
  },
  createBack() { if (this.cur !== 'create') return; SFX.back(); this.show('charsel'); },
  /* 설정 모달의 [캐릭터 선택] / [서버 선택] 이동 버튼 */
  toCharSelect() {
    if (!State.hasSave) return;
    /* 2026-12-30: 화면 이동 저장은 preserveActive=true — 슬롯 둘러보기만으로 계정 오프라인 기준(ec_account.lastActiveSlot/lastActiveAt)을
       덮어써 마지막 접속 슬롯의 대기 중 보상이 사라지지 않게 한다 */
    try { State.save(true); } catch (e) {}
    this.closeModal();
    this.sel.charSel = State.activeSlot;
    this.show('charsel');
  },
  toServerSelect() {
    if (!State.hasSave) return;
    try { State.save(true); } catch (e) {}
    this.closeModal();
    this.show('server');
  },
  /* ---------- title / settings account (서버 모드 Google 로그인) ---------- */
  signInGoogle() { AUTH.signIn(); },
  signOut() { AUTH.signOut(); },
  /* 2026-12-30 게스트로 바로 시작 — 서버 미선택이면 #scr-server, 서버가 저장돼 있으면 #scr-charsel 직행 */
  guestStart() {
    if (authTitleLocked()) return;
    const s = savedServer();
    if (s) { this.sel.serverId = s.id; this.sel.charSel = -1; this.show('charsel'); }
    else this.show('server');
  },
  /* 2026-12-30 타이틀 서버 표시란 클릭 → 서버 선택창 (#scr-server). 배경 터치와 분리(stopPropagation) */
  titleServerTap() {
    if (this.cur !== 'title') return;
    if (authTitleLocked()) return;
    SFX.click();
    const s = savedServer();
    if (s) this.sel.serverId = s.id;
    this.show('server');
  },
  /* 2026-12-30 타이틀 아무 곳이나 터치 — 서버 저장됨 → #scr-charsel 직행 / 서버 미선택 → #scr-server */
  titleGo() {
    if (this.cur !== 'title') return;
    if (authTitleLocked()) return;
    SFX.click();
    const s = savedServer();
    if (s) { this.sel.serverId = s.id; this.sel.charSel = -1; this.show('charsel'); }
    else this.show('server');
  },
  /* 타이틀 배경 클릭 판정 — 로그아웃 · Google로 로그인 · 게스트로 시작 · 서버 표시란 · 이메일 배지 제외 */
  titleTap(e) {
    if (this.cur !== 'title') return;
    if (authTitleLocked()) return;   /* 2026-12-31 012 (C-03): 계정 확인 중… 로딩 중 배경 탭 조기 진입 차단 */
    const t = e && e.target;
    if (t && t.closest && t.closest('button, a, input, select, textarea, .title-account, .title-srv-bar')) return;
    this.titleGo();
  },
  refreshAuthUI() {
    const act = document.getElementById('title-act');
    if (act && this.cur === 'title') {
      const v = titleActView();
      act.className = 'title-act' + v.cls;
      act.innerHTML = v.html;
      /* 2026-12-30 계정 확인 중→로그인 완료 전환 때도 하단 터치 안내 문구를 같이 맞춘다 */
      titleSyncHint(v.cls.indexOf('title-act-loading') < 0);
    }
    const setPanel = document.querySelector('#modal-root.open .modal-panel[data-modal="settings"]');
    if (setPanel) this.openModal(this.settingsHTML(), true, 'settings');
    /* 2026-12-29 거래소 게이트 모달이 열려 있으면 Google 로그인 버튼 잠금 상태만 맞춘다 */
    const glPanel = document.querySelector('#modal-root.open .modal-panel[data-modal="guestlock"]');
    if (glPanel) { const gb = glPanel.querySelector('#guest-lock-google'); if (gb) gb.disabled = !!AUTH.busy; }
    /* 2026-12-30 전체 채팅 — 로그인/로그아웃에 따른 게스트 안내·서버 재연결 반영 */
    if (typeof Chat !== 'undefined' && Chat && Chat.refreshAuth) Chat.refreshAuth();
    /* 2026-12-31 012 — 로그인/재접속 세션 확정 시 서버 우편함 신규 우편(고용 수익 등) 재조회 */
    if (AUTH.phase === 'ready' && AUTH.session && typeof State !== 'undefined' && State && State.hasSave && typeof State.refreshMailInbox === 'function') {
      Promise.resolve().then(() => State.refreshMailInbox(true)).then(r => {
        if (r && r.ok && r.changed) {
          if (this.cur === 'lobby') { try { renderLobby(); } catch (e) {} }
          if (this._mailModalOpen()) this.renderMail(true);
        }
      }).catch(() => {});
    }
    /* 로딩 중(AUTH 완료 전) 화면에 진입했던 경우에도 AUTH 확정 후 로비 표시(거래소 잠금 등)를 맞춘다 */
    if (AUTH.phase === 'ready' && this.cur === 'lobby' && State.hasSave) { try { renderLobby(); } catch (e) {} }
  },
  pickClass(cls) { SFX.click(); this.sel.createCls = cls; renderCreate(); },
  /* ---------- nickname field on the create screen ---------- */
  nickFeedback(v, strict) {
    const res = validateNickname(v);
    if (res.ok) return { cls:'ok', msg:'✓ 사용 가능한 닉네임입니다' };
    const raw = String(v == null ? '' : v);
    if (!raw.trim()) return strict ? { cls:'bad', msg:res.msg } : { cls:'', msg:'2~10자 · 한글·영문·숫자' };
    return { cls:'bad', msg:res.msg };
  },
  _applyNickUI(wrapId, msgId, val, strict) {
    const wrap = document.getElementById(wrapId); if (!wrap) return;
    const fb = this.nickFeedback(val, strict);
    wrap.classList.toggle('bad', fb.cls === 'bad');
    wrap.classList.toggle('ok', fb.cls === 'ok');
    const m = document.getElementById(msgId);
    if (m) m.textContent = fb.msg;
    return fb;
  },
  _shakeNick(wrapId) {
    const wrap = document.getElementById(wrapId); if (!wrap) return;
    wrap.classList.remove('shake'); void wrap.offsetWidth; wrap.classList.add('shake');
  },
  updateCreateNickUI(strict) { return this._applyNickUI('create-nick', 'create-nick-msg', this.sel.createNick, strict); },
  onNickInput(v) {
    this.sel.createNick = v; this.sel.createNickErr = '';
    this._applyNickUI('create-nick', 'create-nick-msg', v, false);
  },
  onNickFocus(on) {
    const el = document.getElementById('scr-create');
    if (el) el.classList.toggle('typing', !!on);
    /* 2026-12-29 v1.0.2: 가로 앱에서 소프트 키보드가 올라오면 WebView 높이가 ~190px 로 줄어든다.
       → body.kb-create 로 단일 카드 중앙 정렬([닉네임 입력칸][출정] + 안내 문구) 레이아웃으로 전환 */
    clearTimeout(this._kbT);
    if (on) { document.body.classList.add('kb-create'); }
    else {
      const inp = document.getElementById('create-nick-input');
      if (inp && document.activeElement === inp) inp.blur();
      this._kbT = setTimeout(() => {
        const sc = document.getElementById('scr-create');
        if (sc && sc.classList.contains('typing')) return;   /* 포커스가 아직 남아 있으면 유지 */
        document.body.classList.remove('kb-create');
      }, 80);
    }
  },
  confirmCreate() {
    const v = validateNickname(this.sel.createNick);
    if (!v.ok) {
      this.sel.createNickErr = v.msg;
      SFX.back();
      this._applyNickUI('create-nick', 'create-nick-msg', this.sel.createNick, true);
      this._shakeNick('create-nick');
      const inp = document.getElementById('create-nick-input');
      if (inp) inp.focus();
      return;
    }
    const cls = this.sel.createCls;
    /* 2026-12-30: 생성 완료 → 바로 로비 진입 X, 해당 슬롯에 저장 후 #scr-charsel 로 복귀 (새 캐릭터 선택 하이라이트) */
    const target = Number.isInteger(this.sel.createSlot) ? this.sel.createSlot : -1;
    if (target >= 0 && State.hasSlot(target)) { SFX.back(); this.toast('이미 캐릭터가 있는 슬롯입니다', 'bad'); return; }
    SFX.open();
    const used = State.newGame(cls, v.value, target >= 0 ? target : undefined);
    adminAutoChargeOnLogin();
    this.sel.invHero = 0; this.sel.invSel = null; this.sel.forgeSel = null; this.sel.traitSel = null; this.sel.heroTab = 0;
    this.sel.charSel = (typeof used === 'number') ? used : 0;
    const sc = document.getElementById('scr-create'); if (sc) sc.classList.remove('typing');
    this.show('charsel');
    this.toast(`${v.value} 님, 캐릭터 생성 완료!`, 'good');
    /* 2026-12-31 핫픽스: 신규 캐릭터 생성 즉시 서버 rpc_set_nickname 동기화 — EC409(중복)면 재입력 모달 */
    this.syncCreatedNickname();
    if (State.exServerMode && State.exServerMode() && typeof State.srvBootstrap === 'function') {
      /* 017: 신규 캐릭터 기본 장비는 서버 rpc_new_character 가 지급 → 그 응답 items 로 미러를 먼저 채우고 부트스트랩 */
      Promise.resolve().then(() => (State.serverNewCharacter ? State.serverNewCharacter(v.cls || cls) : null))
        .catch(() => {})
        .then(() => { try { State.srvBootstrap().catch(() => {}); } catch (e) {} });
    }
  },
  /* 캐릭터 생성 직후 1회 — 서버 profile.nickname 이 비어 있으면 지금 저장한다 */
  async syncCreatedNickname() {
    if (!(State.exServerMode && State.exServerMode())) return { ok:true, skipped:true };
    if (State._srvNickCacheClear) State._srvNickCacheClear();
    let ns = null;
    try { ns = await State.ensureServerNickname({ force:true }); } catch (e) { ns = { ok:false, msg:(e && e.message) || '' }; }
    if (ns && ns.ok === false) {
      if (ns.dup) { try { SFX.back(); } catch (e) {} this.onNicknameDuplicate('charsel'); }
      else { try { this.toast(ns.msg || '서버에 닉네임을 저장하지 못했습니다 — 거래소 등록 시 다시 시도합니다', 'bad'); } catch (e) {} }
    }
    return ns;
  },

  /* ---------- nickname change modal (existing saves / rename) ---------- */
  /* 2026-12-30 닉네임 고정 — 캐릭터 생성(#scr-create)에서만 입력·확정, 생성 후에는 변경 불가
     2026-12-31 핫픽스: 서버 닉네임 중복(EC409)으로 동기화가 막힌 profile.nickDup 상태에서만 재입력 허용 */
  openNickModal(from) {
    if (State.nickLocked && State.nickLocked()) { SFX.back(); this.toast('캐릭터 생성 후 닉네임은 변경할 수 없습니다', 'bad'); return; }
    SFX.click();
    this.sel.nickFrom = from || 'lobby';
    this.sel.nickDraft = State.hasNickname() ? State.nickname() : '';
    this.sel.nickErr = '';
    this.openModal(this.nickModalHTML(), false, 'nick');
    setTimeout(() => { const inp = document.getElementById('nickm-input'); if (inp) { try { inp.focus(); inp.select(); } catch (e) {} } }, 80);
  },
  /* 2026-12-31 핫픽스: 서버 닉네임 중복(EC409) — 이 경우에만 닉네임 재입력 모달을 연다 */
  onNicknameDuplicate(from) {
    try { if (typeof State.markNickDup === 'function') State.markNickDup(true); } catch (e) {}
    this.toast('이미 사용 중인 닉네임입니다 — 다른 닉네임을 입력해 주세요', 'bad');
    this.sel.nickFrom = from || 'lobby';
    this.sel.nickDraft = State.hasNickname() ? State.nickname() : '';
    this.sel.nickErr = '';
    const root = document.getElementById('modal-root');
    if (!root) return;
    this.openModal(this.nickModalHTML(), false, 'nick');
    setTimeout(() => { const inp = document.getElementById('nickm-input'); if (inp) { try { inp.focus(); inp.select(); } catch (e) {} } }, 80);
  },
  nickModalHTML() {
    const cur = escAttr(State.nickname());
    const has = State.hasNickname();
    const dup = !!(State.profile && State.profile.nickDup);
    const dupTip = dup && String(this.sel.nickDraft || '').trim() === State.nickname();
    return `
      <div class="modal-top"><h3>${dup ? '닉네임 다시 설정' : '닉네임 변경'}</h3><button class="modal-close" onclick="UI.nickModalClose()">${ICON.close}</button></div>
      <div class="modal-body nickm-body">
        <p class="nickm-cur">${dup ? `<em>서버에 이미 사용 중인 닉네임입니다. 다른 닉네임을 입력해 주세요.</em>` : `현재 판매자 이름 <b>${cur}</b>`}</p>
        <div class="nick-wrap nickm-wrap" id="nickm-wrap">
          <label class="nick-label" for="nickm-input">닉네임</label>
          <input id="nickm-input" class="nick-input" type="text" maxlength="20" placeholder="예: 그림자왕 (2~10자)" value="${escAttr(this.sel.nickDraft || '')}"
                 autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done"
                 oninput="UI.onNickModalInput(this.value)" onkeydown="if(event.key==='Enter'){event.preventDefault();UI.nickModalSave()}">
          <div class="nick-msg" id="nickm-msg">${dupTip ? '2~10자 · 한글·영문·숫자' : this.nickFeedback(this.sel.nickDraft || '', false).msg}</div>
        </div>
        <div class="dlg-act">
          <button class="btn btn-iron btn-m" onclick="UI.nickModalClose()">취소</button>
          <button class="btn btn-ember btn-m" onclick="UI.nickModalSave()">저장</button>
        </div>
      </div>`;
  },
  onNickModalInput(v) {
    this.sel.nickDraft = v; this.sel.nickErr = '';
    this._applyNickUI('nickm-wrap', 'nickm-msg', v, false);
  },
  async nickModalSave() {
    const v = validateNickname(this.sel.nickDraft);
    if (!v.ok) {
      this.sel.nickErr = v.msg; SFX.back();
      this._applyNickUI('nickm-wrap', 'nickm-msg', this.sel.nickDraft, true);
      this._shakeNick('nickm-wrap');
      return;
    }
    if (this._nickModalBusy) return;
    const r = State.setNickname(v.value);
    if (!r.ok) { SFX.back(); this.toast(r.msg || '닉네임을 변경할 수 없습니다', 'bad'); return; }
    /* 2026-12-31 핫픽스: 닉네임 저장 시 서버 rpc_set_nickname 까지 동기화 — EC409(중복)면 모달을 열어 둔 채 다시 입력받는다 */
    if (State.exServerMode && State.exServerMode()) {
      this._nickModalBusy = true;
      const btn = document.querySelector('#modal-root .modal-panel[data-modal="nick"] .dlg-act .btn-ember');
      if (btn) btn.disabled = true;
      let ns = null;
      try { ns = await State.ensureServerNickname({ force:true }); } catch (e) { ns = { ok:false, msg:(e && e.message) || '' }; }
      this._nickModalBusy = false;
      if (btn) btn.disabled = false;
      if (ns && ns.ok === false && ns.dup) {
        SFX.back();
        State.markNickDup(true);
        this.sel.nickErr = ns.msg;
        const wrap = document.getElementById('nickm-wrap'); if (wrap) { wrap.classList.add('bad'); wrap.classList.remove('ok'); }
        const m = document.getElementById('nickm-msg'); if (m) m.textContent = '이미 사용 중인 닉네임입니다 — 다른 닉네임을 입력해 주세요';
        this._shakeNick('nickm-wrap');
        this.toast('이미 사용 중인 닉네임입니다', 'bad');
        return;
      }
      if (ns && ns.ok === false) this.toast(ns.msg || '서버 동기화는 거래소 등록 시 다시 시도합니다', 'bad');
    }
    SFX.enhance();
    this.sel.nickDraft = v.value;
    const from = this.sel.nickFrom;
    this.closeModal();
    this.toast(r.synced ? `닉네임 변경 완료 · ${v.value} · 내 매물 ${r.synced}건 판매자 이름 동기화` : `닉네임 변경 완료 · ${v.value}`, 'good');
    if (from === 'hero') { HUD.sync(); this.renderHeroesModal(false); }
    else if (from === 'hire') { HUD.sync(); this.renderHireModal(false); }
    else if (from === 'charsel') { if (typeof renderCharSel === 'function') renderCharSel(); }
    else if (this.cur === 'lobby') { renderLobby(); }
    else { if (this.cur === 'inventory') renderInventory(); if (this.cur === 'forge') renderForge(); HUD.sync(); }
  },
  nickModalClose() {
    SFX.back();
    const from = this.sel.nickFrom;
    this.closeModal();
    if (from === 'hero') this.renderHeroesModal(true);
    else if (from === 'hire') this.renderHireModal(true);
  },

  /* ---------- lobby ---------- */
  quickBattle() {
    SFX.click();
    let idx = clamp(State.world.selectedStage || 0, 0, STAGES.length - 1);
    if (!State.stageUnlocked(idx) || State.isStageCleared(idx)) {
      idx = State.firstPlayableStage();
      State.world.selectedStage = idx; State.save();
    }
    Battle.start(idx);
  },

  /* ---------- world map ---------- */
  selectRegion(r) {
    r = clamp(r | 0, 0, REGION_DEFS.length - 1);
    if (!State.regionUnlocked(r)) { SFX.back(); this.toast('이전 지역의 보스를 격파하세요', 'bad'); return; }
    SFX.click();
    this.sel.mapRegion = r;
    let pickIdx = r * 10, found = false;
    for (let s = 0; s < 10; s++) { const i = r * 10 + s; if (State.stageUnlocked(i) && !State.isStageCleared(i)) { pickIdx = i; found = true; break; } }
    if (!found) pickIdx = r * 10 + 9;
    this.sel.mapStage = pickIdx;
    State.world.selectedStage = pickIdx; State.save();
    renderMap();
  },
  selectStage(i) {
    i = clamp(i | 0, 0, STAGES.length - 1);
    if (!State.stageUnlocked(i)) { SFX.back(); this.toast('이전 스테이지를 먼저 클리어하세요', 'bad'); return; }
    SFX.click();
    this.sel.mapStage = i; this.sel.mapRegion = Math.floor(i / 10);
    State.world.selectedStage = i; State.save();
    renderMap();
  },
  setDifficulty(d) {
    d = clamp(d | 0, 0, DIFFICULTIES.length - 1);
    const r = State.setDifficulty(d);
    if (!r.ok) { SFX.back(); this.toast(r.msg, 'bad'); return; }
    SFX.click();
    this.sel.mapRegion = 0;
    let pick = 0, found = false;
    for (let s = 0; s < 10; s++) { if (State.stageUnlocked(s, d) && !State.isStageCleared(s, d)) { pick = s; found = true; break; } }
    if (!found) pick = 9;
    this.sel.mapStage = pick; State.world.selectedStage = pick; State.save();
    renderMap();
  },
  enterStage() {
    const i = clamp(this.sel.mapStage | 0, 0, STAGES.length - 1);
    if (!State.stageUnlocked(i)) { this.toast('아직 잠긴 스테이지입니다', 'bad'); return; }
    SFX.open();
    Battle.start(i);
  },

  /* ---------- repeat battle (스테이지 선택형 반복 전투 · 최대 50회) ---------- */
  openRepeatModal(stageIdx, keepOpts) {
    const i = clamp(stageIdx == null ? (this.sel.mapStage | 0) : stageIdx | 0, 0, STAGES.length - 1);
    if (!State.stageUnlocked(i)) { SFX.back(); this.toast('아직 잠긴 스테이지입니다', 'bad'); return; }
    if (!keepOpts) { this.sel.repeatCount = 10; this.sel.repeatStopLose = true; this.sel.repeatStopFull = true; }
    this.sel.repeatStage = i;
    this.sel.repeatCount = clamp(this.sel.repeatCount | 0, 1, 50);
    SFX.open();
    const st = STAGES[i];
    const DM = State.diffInfo(), myCP = State.cp(), recCp = stageRecCP(i, DM.id), rate = cpRating(myCP, recCp);
    const count = this.sel.repeatCount;
    const presets = [5, 10, 20, 30, 50].map(n => `<button class="rp-chip${n === count ? ' on' : ''}" data-n="${n}" onclick="UI.repeatSetCount(${n})">${n}</button>`).join('');
    const optBtn = (key, on, title, desc) => `<button class="rp-opt${on ? ' on' : ''}" id="rp-opt-${key}" role="switch" aria-checked="${on ? 'true' : 'false'}" onclick="UI.repeatToggle('${key}')">
        <span class="rp-opt-txt"><span class="rp-opt-t">${title}</span>${desc ? `<span class="rp-opt-d">${desc}</span>` : ''}</span><i class="rp-sw" aria-hidden="true"></i></button>`;
    this.openModal(`
      <div class="modal-top"><h3>반복 전투</h3><button class="modal-close" onclick="UI.closeModal()">${ICON.close}</button></div>
      <div class="modal-body rp-body">
        <div class="rp-stage well">
          <em class="rp-diff d${DM.id}">${DM.name}</em>
          <span class="wm-code${st.isBoss ? ' boss' : ''}">${st.code}</span>
          <b class="rp-stage-name">${st.name}</b>
          ${st.isBoss ? '<em class="wm-boss">BOSS</em>' : ''}
          <span class="rp-cp">권장 CP <b>${fmt(recCp)}</b></span>
          <span class="rp-cp">내 파티 <b>${fmt(myCP)}</b></span>
          <span class="wm-rate ${rate}">${CP_RATING[rate].label}</span>
        </div>
        <div class="rp-sec"><span class="rp-sec-t">반복 횟수</span><span class="rp-sec-h">최소 1회 · 최대 50회</span></div>
        <div class="rp-count">
          <div class="rp-presets">${presets}</div>
          <div class="rp-stepper">
            <button class="rp-step" id="rp-minus" onclick="UI.repeatStep(-1)" aria-label="횟수 줄이기">−</button>
            <input class="rp-num" id="rp-num" type="text" inputmode="numeric" maxlength="2" autocomplete="off" value="${count}" oninput="UI.repeatSetCount(this.value)" aria-label="반복 횟수">
            <span class="rp-unit">회</span>
            <button class="rp-step" id="rp-plus" onclick="UI.repeatStep(1)" aria-label="횟수 늘리기">+</button>
          </div>
        </div>
        <div class="rp-opts">
          ${optBtn('lose', this.sel.repeatStopLose, '패배 시 중지', '')}
          ${optBtn('full', this.sel.repeatStopFull, `가방 가득 참(${State.bagMax()}/${State.bagMax()}) 시 중지`, `현재 ${State.inv.bag.length}/${State.bagMax()}`)}
        </div>
        <div class="rp-foot">
          <button class="btn btn-iron btn-m" onclick="UI.closeModal()">취소</button>
          <button class="btn btn-gold btn-m rp-start" onclick="UI.repeatStart()">반복 시작</button>
        </div>
      </div>`, false, 'repeat');
    this.repeatSyncCountUI();
  },
  repeatSyncCountUI() {
    const n = clamp(this.sel.repeatCount | 0, 1, 50);
    const inp = document.getElementById('rp-num'); if (inp && inp.value !== String(n)) inp.value = String(n);
    document.querySelectorAll('#modal-root .rp-chip').forEach(c => c.classList.toggle('on', (+c.dataset.n) === n));
    const minus = document.getElementById('rp-minus'), plus = document.getElementById('rp-plus');
    if (minus) minus.disabled = n <= 1;
    if (plus) plus.disabled = n >= 50;
  },
  repeatSetCount(v) {
    const raw = String(v == null ? '' : v).replace(/[^0-9]/g, '');
    let n = raw === '' ? 1 : parseInt(raw, 10);
    if (!isFinite(n)) n = 1;
    n = clamp(n, 1, 50);
    this.sel.repeatCount = n;
    this.repeatSyncCountUI();
  },
  repeatStep(d) {
    const n = clamp((this.sel.repeatCount | 0) + (d | 0), 1, 50);
    if (n !== this.sel.repeatCount) { SFX.click(); this.sel.repeatCount = n; }
    this.repeatSyncCountUI();
  },
  repeatToggle(key) {
    SFX.click();
    if (key === 'lose') this.sel.repeatStopLose = !this.sel.repeatStopLose;
    else if (key === 'full') this.sel.repeatStopFull = !this.sel.repeatStopFull;
    const on = key === 'lose' ? this.sel.repeatStopLose : this.sel.repeatStopFull;
    const el = document.getElementById('rp-opt-' + key);
    if (el) { el.classList.toggle('on', on); el.setAttribute('aria-checked', on ? 'true' : 'false'); }
  },
  repeatStart() {
    const i = this.sel.repeatStage == null ? (this.sel.mapStage | 0) : this.sel.repeatStage;
    if (!State.stageUnlocked(i)) { SFX.back(); this.toast('아직 잠긴 스테이지입니다', 'bad'); return; }
    const count = clamp(this.sel.repeatCount | 0, 1, 50);
    this.closeModal();
    SFX.open();
    Battle.startRepeat(i, { count, stopOnLose: this.sel.repeatStopLose, stopOnFull: this.sel.repeatStopFull });
  },
  repeatAgain() {
    const rep = this.sel.lastRepeat;
    const i = rep ? rep.stageIdx : (this.sel.mapStage | 0);
    this.closeModal();
    this.openRepeatModal(i, true);
  },
  closeRepeatSummary() {
    SFX.click();
    this.closeModal();
  },
  openRepeatSummary(rep) {
    this.sel.lastRepeat = rep;
    const st = STAGES[rep.stageIdx];
    const done = rep.done, target = rep.target;
    const REASON = { complete: '', full: '가방 가득 참', lose: '패배', manual: '수동 중지' };
    const reason = REASON[rep.stoppedReason] || '수동 중지';
    const complete = rep.stoppedReason === 'complete';
    const title = complete ? `반복 전투 완료 (${done}/${target})` : `반복 전투 중지 (${done}/${target} · ${reason})`;
    const t = rep.totals;
    const chips = t.byGrade.map((n, g) => n > 0 ? `<span class="chip g${g}">${GRADES[g].name} ${n}</span>` : '').filter(Boolean).join('');
    const lostNote = t.lost > 0 ? `<span class="rp-sum-lost">가방 가득으로 ${t.lost}개 놓침</span>` : '';
    this.openModal(`
      <div class="modal-top"><h3>${title}</h3><button class="modal-close" onclick="UI.closeRepeatSummary()">${ICON.close}</button></div>
      <div class="modal-body rp-sum-body">
        <div class="rp-sum-sub">
          <span class="wm-code${st.isBoss ? ' boss' : ''}">${st.code}</span>
          <b class="rp-sum-stage">${st.name}</b>
          <span class="rp-sum-rounds">${done}회 클리어${t.loses ? ' · ' + t.loses + '회 패배' : ''}</span>
        </div>
        <div class="rp-sum-stats">
          <div class="rp-sum-stat"><div class="rs-label">총 골드</div><div class="rs-val rp-gold">+${fmt(t.gold)}</div></div>
          <div class="rp-sum-stat"><div class="rs-label">총 경험치</div><div class="rs-val xp">+${fmt(t.xp)}</div></div>
          <div class="rp-sum-stat"><div class="rs-label">총 다이아</div><div class="rs-val rp-gem">${GEM_ICO}+${fmt(t.gems)}</div></div>
          <div class="rp-sum-stat"><div class="rs-label">획득 장비</div><div class="rs-val rp-item">${fmt(t.items)}개</div></div>
        </div>
        <div class="rp-sum-loot">${chips ? `<span class="rp-sum-grade">등급별</span>${chips}` : '<span class="rp-sum-none">획득한 장비가 없습니다</span>'}${lostNote}</div>
        <div class="rp-foot">
          <button class="btn btn-iron btn-m" onclick="UI.closeRepeatSummary()">닫기</button>
          <button class="btn btn-gold btn-m rp-again" onclick="UI.repeatAgain()">다시 반복</button>
        </div>
      </div>`, false, 'repeat');
  },

  /* ---------- inventory ---------- */
  invTab(i) {
    if (!State.party[i]) { this.openHire(0, i); return; }
    SFX.click(); this.sel.invHero = i; this.sel.invSel = null; renderInventory();
  },
  invSelect(uid) { SFX.click(); this.sel.invSel = uid; renderInventory(); },
  invClickBag(i) {
    const it = State.inv.bag[i];
    if (!it) { this.sel.invSel = null; renderInventory(); return; }
    this.sel.invSel = (this.sel.invSel === it.uid) ? null : it.uid;
    SFX.click(); renderInventory();
  },
  async invEquip() {
    const uid = this.sel.invSel; if (!uid) return;
    const loc = State.ownerOf(uid); if (!loc || loc.where !== 'bag') return;
    if (State.isReadOnlyHero(this.sel.invHero)) { SFX.back(); this.toast('고용한 캐릭터는 장비를 변경할 수 없습니다 (읽기 전용 · 고용 고정)', 'bad'); return; }
    const srv = !!(State.exServerMode && State.exServerMode());
    const r = srv ? await State.serverEquip(uid, this.sel.invHero) : State.equipFromBag(loc.index, this.sel.invHero);
    if (r && r.ok) { SFX.enhance(); UI.toast('장비를 장착했습니다', 'good'); }
    else if (r && r.msg) { SFX.back(); UI.toast(r.msg, 'bad'); }
    renderInventory(); HUD.sync();
  },
  async invUnequip() {
    const uid = this.sel.invSel; if (!uid) return;
    const loc = State.ownerOf(uid); if (!loc || loc.where !== 'equipped') return;
    if (State.isReadOnlyHero(loc.hero)) { SFX.back(); this.toast('고용한 캐릭터는 장비를 해제할 수 없습니다 (읽기 전용 · 고용 고정)', 'bad'); return; }
    const srv = !!(State.exServerMode && State.exServerMode());
    const r = srv ? await State.serverUnequip(loc.hero, loc.slot) : State.unequip(loc.hero, loc.slot);
    if (r && r.ok) { SFX.click(); } else { UI.toast((r && r.msg) || '해제할 수 없습니다', 'bad'); }
    renderInventory(); HUD.sync();
  },
  async autoEquip() {
    const hi = clamp(this.sel.invHero | 0, 0, 2);
    if (!State.party || !State.party[hi]) { SFX.back(); this.toast('빈 슬롯에는 장착할 수 없습니다', 'bad'); return; }
    if (State.isReadOnlyHero(hi)) { SFX.back(); this.toast('고용한 캐릭터는 장비를 변경할 수 없습니다 (읽기 전용 · 고용 고정)', 'bad'); return; }
    const srv = !!(State.exServerMode && State.exServerMode());
    const r = srv ? await State.serverAutoEquip(hi) : State.autoEquipBest(hi);
    if (!r.ok) { SFX.back(); this.toast(r.msg || '자동 장착할 수 없습니다', 'bad'); return; }
    if (r.swapped > 0) {
      SFX.enhance();
      this.toast(`자동 장착 완료 (${r.swapped}부위 교체) · CP ${fmt(r.before)} → ${fmt(r.after)} (+${fmt(r.after - r.before)})`, 'good');
    } else { SFX.click(); this.toast('이미 최고 전투력 장비가 장착되어 있습니다'); }
    renderInventory(); HUD.sync();
  },
  /* ---------- 2026-12-29 장비 옵션 재설정(리롤) — 등급별 다이아(일반2·매직3·희귀5·영웅10·전설20·신화30) · 연속 리롤 ----------
     · 재설정을 눌러도 팝업이 닫히지 않고 그 자리에서 새 랜덤 옵션·다이아 잔액·배경 상세/스탯/CP 가 즉시 갱신된다
     · 닫기 / X 를 누를 때만 닫힘 (기본 능력치·강화 +N·스킬 보존) ---------- */
  rerollOptsHTML(item, flash) {
    const opts = (item.bonus || []).map(b => { const D = STAT_DEFS[b.k]; return D ? `<span class="rr-opt${flash ? ' rr-new' : ''}"><i>${D.name}</i><b>${D.fmt(b.v)}</b></span>` : ''; }).join('');
    return opts || '<span class="rr-none">랜덤 옵션 없음</span>';
  },
  rerollModalHTML(item, flash) {
    const G = GRADES[item.grade];
    const cost = State.rerollCostOf(item), gems = Math.max(0, Math.floor(Number(State.profile.gems) || 0)), lack = gems < cost;
    return `
      <div class="modal-top"><h3>옵션 재설정</h3><button class="modal-close" onclick="UI.invCloseReroll()">${ICON.close}</button></div>
      <div class="modal-body srm-body rr-body${flash ? ' rr-flash' : ''}">
        <div class="rr-head"><span class="grade g${item.grade}">${G.name}</span><b class="rr-name">${escAttr(State.displayName(item))}</b></div>
        <div class="rr-cur"><div class="rr-lb">현재 랜덤 옵션 · ${G.name} 1~${G.max}</div><div class="rr-opts">${this.rerollOptsHTML(item, flash)}</div></div>
        <div class="srm-rows">
          <div class="srm-row"><span>재설정 비용</span><b class="srm-cost rr-cost">${GEM_ICO}${fmt(cost)}</b></div>
          <div class="srm-row"><span>보유 다이아</span><b class="srm-gold rr-gems">${GEM_ICO}${fmt(gems)}</b></div>
        </div>
        ${lack
          ? `<p class="dlg-msg danger srm-warn rr-warn">다이아 부족 · ${fmt(cost - gems)}개 더 필요합니다</p>`
          : `<p class="dlg-msg srm-warn rr-note">기본 능력치 · 강화 +${item.enh | 0} 보존 · 랜덤 옵션만 새로 굴립니다</p>`}
        <div class="dlg-act srm-act">
          <button class="btn btn-iron btn-m srm-cancel" onclick="UI.invCloseReroll()">닫기</button>
          <button class="btn btn-ember btn-m srm-ok rr-ok" onclick="UI.invDoReroll()" ${lack ? 'disabled' : ''}>재설정</button>
        </div>
      </div>`;
  },
  invOpenReroll() {
    const item = State.findItem(this.sel.invSel); if (!item) return;
    const iloc = State.ownerOf(item.uid);
    if (iloc && iloc.where === 'equipped' && State.isReadOnlyHero(iloc.hero)) { SFX.back(); this.toast('고용한 캐릭터의 장비는 옵션을 재설정할 수 없습니다 (읽기 전용)', 'bad'); return; }
    SFX.click();
    this.openModal(this.rerollModalHTML(item, false), false, 'confirm');
  },
  invCloseReroll() { SFX.back(); this.closeModal(); if (this.cur === 'inventory') renderInventory(); HUD.sync(); },
  async invDoReroll() {
    const cur = State.findItem(this.sel.invSel); if (!cur) return;
    const srv = !!(State.exServerMode && State.exServerMode());
    let r;
    if (srv) {
      r = await State.serverReroll(cur.uid);
      if (!r || !r.ok) { SFX.back(); this.toast((r && r.msg) || '다이아가 부족합니다', 'bad'); const it2 = State.findItem(cur.uid) || cur; this.openModal(this.rerollModalHTML(it2, false), true, 'confirm'); return; }
    } else {
      r = State.rerollOption(cur, null);
      if (!r.ok) { SFX.back(); this.toast(r.msg || '옵션을 재설정할 수 없습니다', 'bad'); this.openModal(this.rerollModalHTML(cur, false), true, 'confirm'); return; }
    }
    const item = State.findItem(cur.uid) || cur;   /* 서버 응답 반영 후 새로 굴린 옵션의 미러 객체 */
    SFX.reroll();
    const after = (r.after || []).map(b => { const D = STAT_DEFS[b.k]; return D ? `${D.name} ${D.fmt(b.v)}` : ''; }).filter(Boolean).join(' · ');
    /* 1) 팝업은 닫지 않는다 — 같은 팝업을 그 자리에서 새 랜덤 옵션·다이아 잔액으로 다시 그린다 */
    this.openModal(this.rerollModalHTML(item, true), true, 'confirm');
    /* 2) 배경 인벤토리 상세 패널·캐릭터 스탯/CP 도 동시에 즉시 갱신 */
    if (this.cur === 'inventory') renderInventory();
    HUD.sync();
    this.toast(`옵션 재설정 완료 · ${after} · −${fmt(r.cost)} 다이아`, 'good');
  },
  invGoForge() {
    const uid = this.sel.invSel; if (!uid) return;
    const item = State.findItem(uid); if (!item) return;
    const floc = State.ownerOf(uid);
    if (floc && floc.where === 'equipped' && State.isReadOnlyHero(floc.hero)) { SFX.back(); this.toast('고용한 캐릭터의 장비는 강화할 수 없습니다 (읽기 전용)', 'bad'); return; }
    SFX.click();
    this.sel.forgeSel = uid;
    this.show('forge');
  },
  invSalvage() {
    const uid = this.sel.invSel; if (!uid) return;
    const item = State.findItem(uid); if (!item) return;
    if (item.grade >= 3) { this.confirmSalvage(uid); return; }
    this.doSalvage(uid);
  },
  async doSalvage(uid) {
    const item = State.findItem(uid); if (!item) return;
    const sloc = State.ownerOf(uid);
    if (sloc && sloc.where === 'equipped' && State.isReadOnlyHero(sloc.hero)) { SFX.back(); this.toast('고용한 캐릭터의 장비는 분해할 수 없습니다 (읽기 전용)', 'bad'); return; }
    const srv = !!(State.exServerMode && State.exServerMode());
    const r = srv ? await State.serverSalvage(uid) : State.salvage(uid);
    if (r && r.ok) { SFX.coin(); this.toast(`분해 완료 · 골드 +${fmt(r.gold)}`, 'good'); this.sel.invSel = null; if (this.sel.forgeSel === uid) this.sel.forgeSel = null; }
    else if (r && r.msg) { SFX.back(); this.toast(r.msg, 'bad'); }
    this.closeModal();
    if (this.cur === 'inventory') renderInventory();
    if (this.cur === 'forge') renderForge();
    HUD.sync();
  },
  confirmSalvage(uid) {
    const item = State.findItem(uid); if (!item) return;
    const G = GRADES[item.grade];
    this.openModal(`
      <div class="modal-top"><h3>장비 분해</h3><button class="modal-close" onclick="UI.closeModal()">${ICON.close}</button></div>
      <div class="modal-body">
        <p class="dlg-msg"><b class="g${item.grade}">${State.displayName(item)}</b> — <span class="grade g${item.grade}">${G.name}</span> 등급 장비를 분해하면 <b class="gold">${fmt(State.salvageValue(item))} G</b>를 얻고 장비는 사라집니다.</p>
        <div class="dlg-act">
          <button class="btn btn-iron btn-m" onclick="UI.closeModal()">취소</button>
          <button class="btn btn-ember btn-m danger" onclick="UI.doSalvage(${uid})">분해하기</button>
        </div>
      </div>`, false, 'confirm');
  },

  /* ---------- bag expansion (2026-12-29): 골드로 +10칸씩 최대 300칸 ---------- */
  openBagExpand() {
    if (!State.hasSave || !State.profile) return;
    const k = State.bagExpandCount();
    if (k >= BAG_EXPAND_MAX) { SFX.back(); this.toast(`가방은 이미 최대 ${BAG_CAP}칸입니다`, 'bad'); return; }
    SFX.click();
    const from = State.bagMax(), to = Math.min(BAG_CAP, from + BAG_STEP);
    const cost = State.bagExpandCost(k), gold = Number(State.profile.gold) || 0, lack = gold < cost;
    this.openModal(`
      <div class="modal-top"><h3>가방 확장</h3><button class="modal-close" onclick="UI.closeModal()">${ICON.close}</button></div>
      <div class="modal-body srm-body">
        <p class="dlg-msg">가방을 <b class="gold">+${BAG_STEP}칸</b> 확장합니다. (최대 ${BAG_CAP}칸)</p>
        <div class="bagx-flow"><span class="bagx-from">${from}칸</span><i>→</i><b class="bagx-to">${to}칸</b></div>
        <div class="srm-rows">
          <div class="srm-row"><span>필요 골드</span><b class="srm-cost bagx-cost">${fmtUnit(cost)} G</b></div>
          <div class="srm-row"><span>보유 골드</span><b class="srm-gold">${fmtUnit(gold)} G</b></div>
        </div>
        ${lack
          ? `<p class="dlg-msg danger srm-warn bagx-warn">골드 부족 · ${fmtUnit(cost - gold)} G 더 필요합니다</p>`
          : `<p class="dlg-msg srm-warn bagx-note">확장 ${k + 1} / ${BAG_EXPAND_MAX}회차 · 비용은 1회마다 2배씩 오릅니다</p>`}
        <div class="dlg-act srm-act">
          <button class="btn btn-iron btn-m srm-cancel" onclick="UI.closeModal()">취소</button>
          <button class="btn btn-ember btn-m srm-ok bagx-ok" onclick="UI.doBagExpand()" ${lack ? 'disabled' : ''}>확장하기</button>
        </div>
      </div>`, false, 'confirm');
  },
  async doBagExpand() {
    const srv = !!(State.exServerMode && State.exServerMode());
    const r = srv ? await State.serverExpandBag() : State.expandBag();
    if (!r.ok) {
      SFX.back();
      this.toast(r.msg || '가방을 확장할 수 없습니다', 'bad');
      if (r.code === 'gold' && State.bagExpandable()) this.openBagExpand();
      else this.closeModal();
      return;
    }
    SFX.loot();
    this.closeModal();
    this.toast(`가방이 ${r.to}칸으로 확장되었습니다`, 'good');
    if (this.cur === 'inventory') renderInventory();
    HUD.sync();
  },

  /* ---------- batch salvage by grade ---------- */
  openBatchSalvage() { SFX.click(); this.sel.batchArm = null; this.renderBatchSalvage(false); },
  batchSalvageTap(g) {
    g = clamp(g | 0, 0, 5);
    const pv = State.salvageGradePreview(g);
    if (!pv.count) { SFX.back(); this.toast(`${GRADES[g].name} 등급 분해 대상이 없습니다`, 'bad'); return; }
    if (g >= 3) { SFX.click(); this.sel.batchArm = (this.sel.batchArm === g) ? null : g; this.renderBatchSalvage(true); return; }
    this.batchSalvageGo(g);
  },
  batchSalvageCancel() { SFX.back(); this.sel.batchArm = null; this.renderBatchSalvage(true); },
  async batchSalvageGo(g) {
    g = clamp(g | 0, 0, 5);
    const srv = !!(State.exServerMode && State.exServerMode());
    const r = srv ? await State.serverSalvageByGrade(g) : State.salvageByGrade(g);
    if (!r || !r.ok) { SFX.back(); this.toast((r && r.msg) || '분해할 장비가 없습니다', 'bad'); this.sel.batchArm = null; this.renderBatchSalvage(true); return; }
    SFX.coin();
    this.toast(`${GRADES[g].name} ${r.count}개 분해 완료 · 골드 +${fmt(r.gold)} G`, 'good');
    this.sel.batchArm = null;
    if (this.sel.invSel != null && !State.findItem(this.sel.invSel)) this.sel.invSel = null;
    if (this.sel.forgeSel != null && !State.findItem(this.sel.forgeSel)) this.sel.forgeSel = null;
    this.closeModal();
    if (this.cur === 'inventory') renderInventory();
    if (this.cur === 'forge') renderForge();
    HUD.sync();
  },
  renderBatchSalvage(quiet) {
    const rows = [0, 1, 2, 3, 4, 5].map(g => {
      const G = GRADES[g];
      const pv = State.salvageGradePreview(g);
      const has = pv.count > 0;
      const armed = this.sel.batchArm === g;
      return `<div class="bs-tile g${g} ${has ? '' : 'none'} ${armed ? 'armed' : ''}">
        <div class="bs-name grade g${g}">${G.name}</div>
        <div class="bs-count"><b>${pv.count}</b><span>개 미장착</span></div>
        <div class="bs-gold">+${fmt(pv.gold)} G</div>
        <button class="btn ${g >= 3 ? 'btn-ember' : 'btn-iron'} btn-s bs-btn" onclick="UI.batchSalvageTap(${g})" ${has ? '' : 'disabled'}>${has ? (g >= 3 ? '확인 후 분해' : '분해') : '없음'}</button>
      </div>`;
    }).join('');
    let allCount = 0, allGold = 0;
    for (let g = 0; g < 6; g++) { const pv = State.salvageGradePreview(g); allCount += pv.count; allGold += pv.gold; }
    const arm = this.sel.batchArm;
    const armHtml = arm == null ? '' : (() => {
      const G = GRADES[arm]; const pv = State.salvageGradePreview(arm);
      return `<div class="bs-confirm g${arm}">
        <span class="bs-confirm-msg"><b class="grade g${arm}">${G.name}</b> 등급 <b>${pv.count}</b>개 분해 · <b class="gold">+${fmt(pv.gold)} G</b> · 되돌릴 수 없습니다</span>
        <div class="bs-confirm-act">
          <button class="btn btn-iron btn-s" onclick="UI.batchSalvageCancel()">취소</button>
          <button class="btn btn-ember btn-s danger" onclick="UI.batchSalvageGo(${arm})">분해 확인</button>
        </div>
      </div>`;
    })();
    this.openModal(`
      <div class="modal-top"><h3>등급별 일괄 분해</h3><button class="modal-close" onclick="UI.closeModal()">${ICON.close}</button></div>
      <div class="modal-body bs-body">
        <div class="bs-grid">${rows}</div>
        ${armHtml}
        <div class="bs-foot">
          <span class="bs-total">미장착 <b>${allCount}</b>개 · 예상 골드 <b class="gold">+${fmt(allGold)} G</b></span>
          <button class="btn btn-iron btn-s" onclick="UI.closeModal()">닫기</button>
        </div>
      </div>`, !!quiet, 'batch');
  },

  /* ---------- forge ---------- */
  forgeSelect(uid) { SFX.click(); this.sel.forgeSel = uid; renderForge(); },
  forgeFilterSet(k) {
    SFX.click();
    const f = String(k); this.sel.forgeFilter = f;
    const loc = this.sel.forgeSel != null ? State.ownerOf(this.sel.forgeSel) : null;
    const inF = !loc ? false : (f === 'all' ? true : (loc.where === 'equipped' && loc.hero === +f));
    if (loc && !inF) this.sel.forgeSel = null;
    renderForge();
  },
  toggleProtect() { /* 2026-12-28 파괴방지석 삭제 — 보호 토글 없음 */ },
  async doEnhance() {
    /* 2026-12-31 012 (R2-02): 강화 애니메이션(1.05초) 동안 연타로 2회 유료 강화되는 문제 방지 */
    if (this._enhanceBusy) return;
    const item = State.findItem(this.sel.forgeSel); if (!item) { this.toast('강화할 장비를 선택하세요', 'bad'); return; }
    const eloc = State.ownerOf(item.uid);
    if (eloc && eloc.where === 'equipped' && State.isReadOnlyHero(eloc.hero)) { SFX.back(); this.toast('고용한 캐릭터의 장비는 강화할 수 없습니다 (읽기 전용 · 고용 고정)', 'bad'); return; }
    if (item.enh >= ENH_MAX) { this.toast('이미 최대 강화 단계입니다', 'bad'); return; }
    /* 2026-12-28: 파괴방지석 삭제 · +4~+15 실패 3분기(유지 70% · 하락 20% · 파괴 10%) */
    this._enhanceBusy = true;
    const cta = document.querySelector('.forge-cta'); if (cta) cta.disabled = true;
    const srv = !!(State.exServerMode && State.exServerMode());
    /* 017 서버 정본: 비용 차감 + 성공/유지/하락/파괴 판정 + 파괴 삭제를 rpc_enhance_item 이 직접 한다 */
    const res = srv ? await State.serverEnhance(item.uid) : State.enhance(item, null);
    if (!res || !res.ok) { this._enhanceBusy = false; if (cta) cta.disabled = false; SFX.back(); this.toast((res && res.msg) || '강화할 수 없습니다', 'bad'); renderForge(); return; }
    const destroyed = !!res.destroyed, down = !!res.down, kept = !!res.kept;
    const uid = item.uid;
    const itemNameSnap = item.name || '';
    const itemEnhSnap = (res.from != null ? res.from : (item.enh | 0));
    const enhSnap = (res.enhance != null ? res.enhance : itemEnhSnap);
    const stage = document.querySelector('.forge-stage');
    const itemEl = document.querySelector('.fs-item');
    const ham = document.querySelector('.forge-hammer');
    if (ham) { ham.classList.remove('swing'); void ham.offsetWidth; ham.classList.add('swing'); }
    SFX.slash();
    if (itemEl) itemEl.classList.add('ham');
    setTimeout(() => {
      if (itemEl) itemEl.classList.remove('ham');
      if (res.success) {
        if (itemEl) itemEl.classList.add('glow-boom');
        if (stage) {
          spawnForgeSparks(stage, 14);
          const pop = document.createElement('div'); pop.className = 'fs-pop'; pop.textContent = '+' + res.target;
          stage.appendChild(pop); setTimeout(() => pop.remove(), 1200);
          stage.classList.add('flash'); setTimeout(() => stage.classList.remove('flash'), 320);
        }
        document.body.classList.add('screen-shake'); setTimeout(() => document.body.classList.remove('screen-shake'), 260);
        SFX.enhance();
        UI.toast(`강화 성공!  ${itemNameSnap} +${res.target}`, 'good');
        const msgEl = document.querySelector('.forge-msg');
        if (msgEl) { msgEl.className = 'forge-msg ok'; msgEl.textContent = `✦ 강화 성공 — ${itemNameSnap} +${res.target} ✦`; }
        const enhEl = document.querySelector('.fs-enh'); if (enhEl) enhEl.textContent = '+' + res.target;
      } else if (destroyed) {
        if (itemEl) itemEl.classList.add('fail');
        document.body.classList.add('screen-shake'); setTimeout(() => document.body.classList.remove('screen-shake'), 340);
        SFX.enhanceFail();
        UI.toast(`강화 실패… 파괴! (${itemNameSnap} +${res.target} 소멸 · 파괴 10%)`, 'bad');
        const msgEl = document.querySelector('.forge-msg');
        if (msgEl) { msgEl.className = 'forge-msg bad'; msgEl.textContent = `✖ 파괴 — ${itemNameSnap} +${itemEnhSnap} 장비가 소멸했습니다 (파괴 10%)`; }
      } else if (down) {
        if (itemEl) itemEl.classList.add('fail');
        SFX.enhanceFail();
        UI.toast(`강화 하락 — ${itemNameSnap} +${res.from} → +${res.to} (하락 20%)`, 'bad');
        const msgEl = document.querySelector('.forge-msg');
        if (msgEl) { msgEl.className = 'forge-msg bad'; msgEl.textContent = `▼ 하락 — +${res.from} → +${res.to} (하락 20% · 장비 보존)`; }
      } else {
        if (itemEl) itemEl.classList.add('fail');
        SFX.enhanceFail();
        UI.toast(`강화 유지 — 장비가 그대로 보존되었습니다 (+${enhSnap} · 유지 70%)`, 'bad');
        const msgEl = document.querySelector('.forge-msg');
        if (msgEl) { msgEl.className = 'forge-msg bad'; msgEl.textContent = `■ 유지 — +${enhSnap} 단계 그대로 (유지 70% · 장비 보존)`; }
      }
    }, 320);
    setTimeout(() => {
      if (destroyed && this.sel.forgeSel === uid) this.sel.forgeSel = null;
      if (this.cur === 'forge') renderForge();
      HUD.sync();
      this._enhanceBusy = false;   /* 2026-12-31 012 (R2-02): 재렌더 완료 후 강화 재입력 허용 */
    }, destroyed ? 1100 : 1050);
  },

  /* ---------- daily rewarded-ad shop ---------- */
  adShopStart(id) {
    const def = AD_SHOP_MAP[id]; if (!def) return;
    if (AdBridge.active) return;
    const pre = State.adShopPrecheck(id);
    if (!pre.ok) { SFX.back(); this.toast(pre.msg, 'bad'); renderShop(); return; }
    SFX.open();
    AdBridge.showRewarded('adshop_' + id,
      () => UI.adShopGrant(id),
      () => { SFX.back(); UI.toast('광고 시청을 취소했습니다 · 횟수는 차감되지 않았습니다'); renderShop(); });
  },
  adShopGrant(id) {
    if (State.exServerMode && State.exServerMode()) { this._adShopGrantServer(id); return; }
    const r = State.adShopComplete(id);
    if (!r.ok) { SFX.back(); this.toast(r.msg, 'bad'); renderShop(); HUD.sync(); return; }
    if (id === 'gold') {
      SFX.coin(); this.toast(`광고 보상 · 골드 +${fmt(r.gold)} G`, 'good');
      renderShop(); HUD.sync();
    } else if (id === 'gear') {
      const it = r.item;
      SFX.loot(); this.toast(`광고 보상 · ${GRADES[it.grade].name} ${it.name} 획득!`, 'good');
      renderShop(); HUD.sync();
      this.openModal(`
        <div class="modal-top"><h3>광고 보상 장비</h3><button class="modal-close" onclick="UI.closeModal()">${ICON.close}</button></div>
        <div class="modal-body loot-modal">
          <div class="inspect-card g${it.grade}">${itemDetailCore(it)}</div>
          <p class="dlg-msg center">가방에 보관되었습니다 (가방 ${State.inv.bag.length}/${State.bagMax()})</p>
          <div class="dlg-act center"><button class="btn btn-ember btn-m" onclick="UI.closeModal()">확인</button></div>
        </div>`);
    } else if (id === 'stat') {
      SFX.enhance(); this.toast('광고 보상 · 스탯 포인트 +1', 'good');
      renderShop(); HUD.sync();
    } else if (id === 'gem') {
      /* 2026-12-30 다이아 보급 — 수령 토스트: 다이아 +10 획득! (오늘 N/10회) */
      const def = AD_SHOP_MAP.gem || { daily: 10 };
      const used = State.adShopUsed('gem');
      SFX.coin(); this.toast(`${GEM_ICO}다이아 +${r.gems} 획득! (오늘 ${used}/${def.daily}회)`, 'good');
      renderShop(); HUD.sync();
    }
    /* v1.1.0 서버 모드 로그인 유저: 광고 완료 후 AdMob SSV 지급 원장(ad_rewards)을 서버에서 확인·반영 */
    if (id === 'gem' && State.exServerMode && State.exServerMode() && r.ok) {
      const before = State.profile.gems | 0;
      this._adGemServerSync(before);
    }
  },

  /* 016 서버 정본 광고 보상 — SSV(rpc_grant_ad_reward)가 서버에 남긴 지급 원장(ad_rewards)만 반영한다.
     웹 데모 광고처럼 서버 지급이 없으면 로컬 골드·다이아를 만들지 않는다. 장비만 1단계 임시 경계로 로컬 지급. */
  _adShopGrantServer(id) {
    const B = (typeof window !== 'undefined') ? window.EclipseBackend : null;
    if (!B || typeof B.pollAdRewardNow !== 'function') return;
    /* 017: 광고 장비도 서버 SSV(rpc_grant_ad_reward source='ad') 원장에만 의존한다 — 웹 데모 지급 0 */
    if (id === 'gear') {
      Promise.resolve().then(() => B.pollAdRewardNow('gear')).then(async res => {
        if (res && res.ok && res.reward && res.reward.item && res.reward.item.id) {
          const rw = res.reward;
          if (Array.isArray(rw.items)) State.applyServerItems(rw.items);
          else { try { await State.srvRefreshState(); } catch (e) {} }
          const it = State.findItem(State._srvItemUid(rw.item.id));
          const book = State.ensureAdShop(); book.gear = (book.gear | 0) + 1; try { State.save(true); } catch (e) {}
          SFX.loot();
          this.toast(`광고 보상 · ${it ? GRADES[it.grade].name + ' ' + it.name : '장비'} 획득!`, 'good');
          if (it) {
            this.openModal(`
              <div class="modal-top"><h3>광고 보상 장비</h3><button class="modal-close" onclick="UI.closeModal()">${ICON.close}</button></div>
              <div class="modal-body loot-modal">
                <div class="inspect-card g${it.grade}">${itemDetailCore(it)}</div>
                <p class="dlg-msg center">가방에 보관되었습니다 (가방 ${State.inv.bag.length}/${State.bagMax()})</p>
                <div class="dlg-act center"><button class="btn btn-ember btn-m" onclick="UI.closeModal()">확인</button></div>
              </div>`);
          }
        } else {
          this.toast((res && res.message) || '광고 장비는 서버 지급(SSV)으로만 지급됩니다 (미연결 데모 지급 0)', 'bad');
        }
        renderShop(); HUD.sync();
      }).catch(() => { renderShop(); });
      return;
    }
    Promise.resolve().then(() => B.pollAdRewardNow(id)).then(res => {
      if (res && res.ok && res.reward) {
        const rw = res.reward;
        if (rw.balance != null) {
          if (id === 'gem') State.profile.gems = Math.max(0, Math.floor(Number(rw.balance) || 0));
          else State.profile.gold = Math.max(0, Math.floor(Number(rw.balance) || 0));
        }
        if (id === 'stat' && rw.total != null) State.profile.statPts = Math.max(0, Number(rw.total) | 0);
        const book = State.ensureAdShop(); book[id] = (book[id] | 0) + 1;
        State.save(true); HUD.sync(); renderShop();
        if (id === 'gold') this.toast(`광고 보상 · 골드 +${fmt(Number(rw.gold) || 0)} G`, 'good');
        else if (id === 'gem') this.toast(`${GEM_ICO}다이아 +${Number(rw.gems) || 0} 획득!`, 'good');
        else if (id === 'stat') this.toast('광고 보상 · 스탯 포인트 +1', 'good');
        return;
      }
      SFX.back();
      this.toast((res && res.message) || '광고 보상 확인 중입니다 · 서버 검증 후 자동 반영됩니다', 'bad');
      renderShop(); HUD.sync();
    }).catch(() => { renderShop(); });
  },

  /* v1.1.0 광고 다이아 서버 권위 동기화 — rpc_grant_ad_reward('gem') 가 남긴 ad_rewards 원장을 폴링해
     서버 잔액으로 맞춘다. SSV 미도착(대기)이면 서버가 늦게 반영하므로 로컬 추가 지급을 되돌린다. */
  _adGemServerSync(localBefore) {
    const B = (typeof window !== 'undefined') ? window.EclipseBackend : null;
    if (!B || typeof B.pollAdRewardNow !== 'function') return;
    B.pollAdRewardNow('gem').then(res => {
      if (res && res.ok && res.reward && res.reward.balance != null) {
        State.profile.gems = Number(res.reward.balance) | 0;
        State.save(); HUD.sync();
        if (this.cur === 'shop') renderShop();
      } else if (res && res.pending) {
        /* SSV 지급이 아직 도착하지 않음 — 중복 지급을 막기 위해 로컬 +10 되돌림 (서버가 도착 시 자동 반영) */
        State.profile.gems = localBefore;
        State.save(); HUD.sync();
        this.toast(res.message || '광고 보상 확인 중입니다 · 잠시 후 자동 반영됩니다');
      }
    }).catch(() => {});
  },

  /* ---------- traits: skill tree (2026-12-28 대규모 개편) ---------- */
  editPage() {
    const active = State.skillActivePage();
    let p = this.sel.traitPage;
    if (p == null) p = active;
    p = clamp(p | 0, 0, SKILLTREE_PAGES - 1);
    this.sel.traitPage = p;
    return p;
  },
  traitPick(id) { SFX.click(); this.sel.traitSel = id; renderTraits(); },
  traitPageSel(p) {
    p = clamp(p | 0, 0, SKILLTREE_PAGES - 1);
    SFX.click(); this.sel.traitPage = p; renderTraits();
  },
  traitInvest(n) {
    const id = this.sel.traitSel;
    if (!id) { SFX.back(); this.toast('투자할 노드를 선택하세요', 'bad'); return; }
    const page = this.editPage();
    const r = State.skillInvest(id, n, page);
    if (!r.ok) { SFX.back(); this.toast(r.msg || '투자할 수 없습니다', 'bad'); return; }
    SFX.enhance();
    const avail = State.traitAvail(page);
    this.toast(`${r.node.name} +${r.spent} 투자 (${r.rank}/${r.node.max})${avail === 0 ? ' · 포인트 소진' : ''}`, 'good');
    renderTraits(); HUD.sync();
  },
  traitApply() {
    const p = this.editPage();
    State.skillApply(p);
    SFX.enhance();
    const badge = skillTreeBuildBadge(State.skillPage(p));
    this.toast(`페이지 ${p + 1} 적용 완료 · 현재 빌드 ${badge.name}`, 'good');
    renderTraits(); HUD.sync();
  },
  traitResetAsk() {
    const p = this.editPage();
    const spent = State.traitSpent(p);
    if (spent <= 0) { SFX.back(); this.toast('초기화할 투자가 없습니다', 'bad'); return; }
    SFX.click();
    this.confirmBox('스킬트리 초기화', `<b class="gold">페이지 ${p + 1}</b>의 스킬트리 투자 <b class="gold">${spent} P</b>를 모두 되돌립니다.`, '초기화', 'UI.traitResetDo()');
  },
  traitResetDo() {
    const p = this.editPage();
    const r = State.skillReset(p);
    this.closeModal(); SFX.back();
    this.toast(`페이지 ${p + 1} 초기화 완료 · 특성 포인트 ${r.refunded} P 반환`, 'good');
    renderTraits(); HUD.sync();
  },
  /* 2026-12-30 사운드 개편: 상단 스피커 버튼 원터치 = BGM + SFX 함께 ON/OFF (마스터 토글)
     아이콘과 같은 기준(audio || bgmOn)으로 현재 상태를 읽어, 둘 중 하나만 켜져 있어도 한 번 누르면 둘 다 OFF */
  toggleAudio() {
    const curOn = !!(State.settings.audio === true || State.settings.bgmOn === true);
    const on = !curOn;
    State.settings.audio = on;
    State.settings.bgmOn = on;
    SFX.enabled = on;
    if (typeof BGM !== 'undefined') {
      BGM.setMuted(!on);
      BGM.setEnabled(on);
    }
    State.saveSettings(); HUD.sync();
    /* 사용자가 직접 ON — 이 터치(제스처) 안에서 AudioContext 를 열고 바로 재생 */
    if (on) { SFX.init(); SFX.click(); }
  },
  /* 2026-12-30: 설정 모달의 [효과음] 토글 — SFX 전용 (BGM 은 재생 중이면 그대로 둔다) */
  toggleSfxOnly() {
    const on = !(State.settings.audio === true);
    State.settings.audio = on;
    SFX.enabled = on;
    /* 2026-12-31 012 (R2-01): 효과음만 OFF 로 바꿔도 BGM 이 ON 이면 마스터 음소거를 풀어 재생 유지 */
    if (typeof BGM !== 'undefined' && State.settings.bgmOn === true) BGM.setMuted(false);
    State.saveSettings(); HUD.sync();
    if (on) { SFX.init(); SFX.click(); }
  },

  /* ===== 2026-12-29 v1.0.2: 초간단 4스텝 스포트라이트 튜토리얼 =====
     · 신규 세이브(!world.tutorialDone)로 로비 첫 진입 시 자동 시작
     · 기존 세이브(tutorialStep == null && 클리어 > 0)는 자동 완료 처리해 방해하지 않음
     · 목표 버튼만 금빛 테두리 스포트라이트 → 탭하면 다음 스텝, 완료 시 50◆ + 10,000 G
     · 어느 스텝에서든 [건너뛰기] → 즉시 종료 (보상 없음) */
  tutTargets() {
    const step = State.world ? (State.world.tutorialStep | 0) : 0;
    const def = TUT_STEPS[step];
    if (!def) return [];
    const els = [];
    def.sels.forEach(sel => {
      document.querySelectorAll('#scr-lobby ' + sel).forEach(el => { if (el.offsetWidth > 0 && el.offsetHeight > 0) els.push(el); });
    });
    return els;
  },
  tutHide() {
    const root = document.getElementById('tut-root');
    if (root) { root.classList.remove('on'); root.innerHTML = ''; }
    this.sel.tutOn = false;
  },
  tutOnLobby() {
    if (!State.hasSave || !State.world || !State.profile) { this.tutHide(); return false; }
    if (this.cur !== 'lobby') { this.tutHide(); return false; }
    const w = State.world;
    if (w.tutorialDone) { this.tutHide(); return false; }
    if (w.tutorialStep == null) {
      const clears = Math.max((w.stats && w.stats.stagesCleared) || 0, Array.isArray(w.cleared) ? w.cleared.length : 0);
      /* 2026-12-30: 튜토리얼 마이그레이션 저장은 preserveActive=true — 로비 진입 직후의 오프라인 보상 기준(heartbeat)을 밀어 수령을 막지 않게 한다 */
      if (clears > 0) { w.tutorialDone = true; w.tutorialStep = TUT_STEPS.length; State.save(true); this.tutHide(); return false; }
      w.tutorialStep = 0;
    }
    if ((w.tutorialStep | 0) >= TUT_STEPS.length) { w.tutorialDone = true; State.save(true); this.tutHide(); return false; }
    const mroot = document.getElementById('modal-root');
    if (mroot && mroot.classList.contains('open')) return false;   /* 오프라인 보상 등 모달이 닫힌 뒤에 */
    return this.tutRender();
  },
  tutReposition() {
    if (!this.sel.tutOn) return;
    if (this.cur !== 'lobby' || !State.hasSave || !State.world || State.world.tutorialDone) { this.tutHide(); return; }
    const mroot = document.getElementById('modal-root');
    if (mroot && mroot.classList.contains('open')) { this.tutHide(); return; }
    this.tutRender();
  },
  tutRender() {
    const root = document.getElementById('tut-root');
    if (!root) return false;
    const step = State.world.tutorialStep | 0;
    const def = TUT_STEPS[step];
    const els = this.tutTargets();
    if (!def || !els.length) { this.tutHide(); return false; }
    const stage = document.body;
    const sw = stage.clientWidth, sh = stage.clientHeight;
    const PAD = 5;
    let holes = '', hits = '', first = null;
    els.forEach((el, i) => {
      const lp = localPoint(el, stage);
      if (i === 0) first = lp;
      const box = `left:${Math.round(lp.x - PAD)}px;top:${Math.round(lp.y - PAD)}px;width:${Math.round(lp.w + PAD * 2)}px;height:${Math.round(lp.h + PAD * 2)}px`;
      holes += `<div class="tut-hole" style="${box}"></div>`;
      hits += `<button class="tut-hit" aria-label="${escAttr(def.label || '튜토리얼')}" onclick="UI.tutAdvance()" style="${box}"></button>`;
    });
    root.innerHTML = `${holes}${hits}<div class="tut-tip" id="tut-tip"><span class="tut-stepno">${step + 1}/${TUT_STEPS.length}</span><span class="tut-text">${def.text}</span><button class="tut-skip" onclick="UI.tutSkip()">건너뛰기</button></div>`;
    root.classList.add('on');
    this.sel.tutOn = true;
    const tip = document.getElementById('tut-tip');
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    const GAP = 12, EDGE = 8;
    let tx, ty;
    const rightRoom = sw - (first.x + first.w) - GAP - EDGE;
    if (first.x < sw * 0.34 && rightRoom >= tw) {
      /* 왼쪽 레일 버튼: 오른쪽 옆에 붙인다 */
      tx = first.x + first.w + PAD + GAP; ty = first.y + first.h / 2 - th / 2;
    } else {
      tx = first.x + first.w / 2 - tw / 2;
      ty = first.y + first.h + PAD + GAP;
      if (ty + th > sh - EDGE) ty = first.y - PAD - GAP - th;
    }
    tx = Math.max(EDGE, Math.min(sw - tw - EDGE, tx));
    ty = Math.max(EDGE, Math.min(sh - th - EDGE, ty));
    tip.style.left = Math.round(tx) + 'px';
    tip.style.top = Math.round(ty) + 'px';
    return true;
  },
  tutAdvance() {
    const w = State.world; if (!w || w.tutorialDone) return;
    const step = w.tutorialStep | 0;
    if (step < TUT_STEPS.length - 1) {
      w.tutorialStep = step + 1;
      State.save();
      SFX.click();
      this.tutRender();
      return;
    }
    this.tutComplete();
  },
  async tutComplete() {
    const w = State.world;
    w.tutorialDone = true; w.tutorialStep = TUT_STEPS.length;
    let paid = false;
    if (!w.tutorialRewarded) {
      if (State.exServerMode && State.exServerMode() && State.serverClaimTutorial) {
        const sr = await State.serverClaimTutorial();
        paid = !!(sr && sr.ok);
        if (!paid) w.tutorialRewarded = true;
      } else {
        w.tutorialRewarded = true; paid = true;
        State.profile.gems = (State.profile.gems || 0) + 50;
        State.profile.gold = (State.profile.gold || 0) + 10000;
      }
    }
    State.save();
    this.tutHide();
    SFX.victory();
    if (this.cur === 'lobby') renderLobby();
    HUD.sync();
    this.toast(paid ? '첫 모험 완료 보상: 50◆ + 10,000 G' : '튜토리얼 완료', 'good');
  },
  tutSkip() {
    const w = State.world; if (!w) return;
    w.tutorialDone = true; w.tutorialStep = TUT_STEPS.length;
    State.save();
    this.tutHide();
    SFX.back();
    this.toast('튜토리얼을 건너뛰었습니다', '');
  },
  tutRestart() {
    if (!State.hasSave || !State.world) return;
    this.closeModal();
    State.world.tutorialDone = false;
    State.world.tutorialStep = 0;
    State.save();
    SFX.open();
    if (this.cur !== 'lobby') this.show('lobby');
    else { renderLobby(); this.tutOnLobby(); }
    this.toast('튜토리얼을 처음부터 다시 시작합니다', 'good');
  },

  /* ===== 2026-12-29 v1.0.2: 스킬 클릭 → 작은 설명 팝업 (스킬명 · 해금 레벨 · 피해 배율/효과 · 쿨타임) =====
     · 영웅 선택 화면(create)과 영웅 상세/스킬 영역 공통 (classSkillRowsHtml · classSkillChipsHtml · classSkillMiniHtml)
     · create 에서는 event.stopPropagation() 으로 직업 선택을 건드리지 않고, 모달만 띄우므로 선택 직업·입력 닉네임 유지 */
  openSkillInfo(clsKey, idx, el) {
    const C = CLASSES[clsKey]; if (!C) return;
    const sks = classSkillList(C); const k = idx | 0; const sk = sks[k]; if (!sk) return;
    let lvl = 1;
    try {
      const host = (el && el.closest) ? el.closest('[data-hero-lvl]') : null;
      if (host) lvl = parseInt(host.dataset.heroLvl, 10) || 1;
      else if (this.cur && this.cur !== 'create' && State.profile) lvl = State.profile.level;
    } catch (e) { lvl = 1; }
    SFX.click();
    /* 모달과 별도 레이어(#skill-pop, z75)라 영웅 상세 모달 위에 떠도 닫으면 영웅 모달이 그대로 남는다 */
    const root = document.getElementById('skill-pop');
    if (!root) { this.openModal(this.skillInfoHTML(clsKey, k, lvl), false, 'skillinfo'); return; }
    root.innerHTML = `<div class="skill-pop-back" onclick="if(event.target===this)UI.closeSkillPop()"><div class="modal-panel dialog skill-pop-panel" data-modal="skillinfo">${this.skillInfoHTML(clsKey, k, lvl)}</div></div>`;
    root.classList.add('on');
  },
  closeSkillPop() {
    const root = document.getElementById('skill-pop');
    if (root) { root.classList.remove('on'); root.innerHTML = ''; }
  },
  skillPopOpen() { const root = document.getElementById('skill-pop'); return !!(root && root.classList.contains('on')); },
  skillInfoHTML(clsKey, idx, lvl) {
    const C = CLASSES[clsKey]; const sks = classSkillList(C); const sk = sks[idx]; if (!sk) return '';
    const lk = SKILL_UNLOCK_LV[idx] || sk.unlock || 1;
    const un = (lvl | 0) >= lk;
    const multPct = sk.mult ? Math.round(sk.mult * 100) : 0;
    const hits = sk.hits || 1;
    const dmgTxt = multPct ? `${multPct}%${hits > 1 ? ` × ${hits}회` : ''}` : '피해 없음 (지원기)';
    const fx = [];
    if (sk.ignoreDef) fx.push('방어력 무시');
    if (sk.alwaysCrit) fx.push('치명타 확정');
    if (sk.selfAtkPct) fx.push(`공격력 +${sk.selfAtkPct}%`);
    if (sk.selfHpPct) fx.push(`생명력 ${sk.selfHpPct}% 소모`);
    if (sk.shieldPct) fx.push(`아군 보호막 ${sk.shieldPct}%`);
    if (sk.guardT) fx.push(`방어 상승 ${sk.guardT}초`);
    if (sk.thornsPct) fx.push(`반격 ${sk.thornsPct}%`);
    if (sk.heal) fx.push('최저 생명력 아군 치유');
    if (sk.healPct) fx.push(`아군 치유 ${sk.healPct}%`);
    if (sk.defDownPct) fx.push(`적 방어력 -${sk.defDownPct}%`);
    const cd = sk.cd | 0;
    const trigger = cd > 0 ? `${cd}턴마다 확정` : (sk.chance ? `평타 시 ${Math.round(sk.chance * 100)}% 확률` : '확정');
    return `
      <div class="modal-top"><h3>스킬 정보</h3><button class="modal-close" onclick="UI.closeSkillPop()" aria-label="닫기">${ICON.close}</button></div>
      <div class="modal-body skinf-body" id="skill-info" data-cls="${C.key}" data-idx="${idx}" data-skill="${idx + 1}">
        <div class="skinf-head">
          <span class="skinf-ico"><img src="assets/${sk.icon}.webp" alt=""></span>
          <div class="skinf-title"><b class="skinf-name">${sk.name}</b><span>${C.name} · ${skillTypeLabel(idx)}</span></div>
          <em class="skinf-tag ${un ? 'on' : 'locked'}">${un ? (lk === 1 ? 'Lv.1 기본' : 'Lv.' + lk + ' 해금') : 'Lv.' + lk + ' 잠금'}</em>
        </div>
        <div class="skinf-rows">
          <div class="skinf-row"><span>해금 레벨</span><b class="skinf-lv">Lv.${lk}${un ? '' : ' · 미해금'}</b></div>
          <div class="skinf-row"><span>피해 배율</span><b class="skinf-mult">${dmgTxt}</b></div>
          <div class="skinf-row"><span>효과</span><b class="skinf-effect">${fx.length ? fx.join(' · ') : '—'}</b></div>
          <div class="skinf-row"><span>발동</span><b class="skinf-trig">${trigger}</b></div>
          <div class="skinf-row"><span>쿨타임</span><b class="skinf-cd">${cd > 0 ? cd + '턴' : '없음'}</b></div>
        </div>
        <p class="skinf-desc">${sk.desc}</p>
      </div>`;
  },

  /* ---------- modals ---------- */
  openModal(html, quiet, kind) {
    if (this.sel.tutOn) this.tutHide();   /* 모달이 열리면 스포트라이트 숨김 (닫힐 때 로비면 다시 표시) */
    const root = document.getElementById('modal-root');
    const cur = root.querySelector('.modal-panel');
    if (kind && root.classList.contains('open') && cur && cur.dataset.modal === kind) { cur.innerHTML = html; return; }
    const dlg = (kind === 'confirm' || kind === 'dialog' || kind === 'guestlock' || kind === 'skillinfo' || kind === 'adnotice' || kind === 'cloudnotice');
    root.innerHTML = `<div class="modal-back" onclick="if(event.target===this)UI.closeModal()"><div class="modal-panel panel${dlg ? ' dialog' : ''}"${kind ? ` data-modal="${kind}"` : ''}>${html}</div></div>`;
    root.classList.add('open');
    if (!quiet) SFX.open();
  },
  closeModal() { const root = document.getElementById('modal-root'); const cur = root.querySelector('.modal-panel'); /* 2026-12-31 014: 클라우드 세이브 사과 공지는 어떤 방식으로 닫혀도 1회성 완료 처리 */ if (cur && cur.dataset.modal === 'cloudnotice') { try { localStorage.setItem(CLOUD_NOTICE_SEEN_KEY, '1'); } catch (e) {} } /* 2026-12-30: 영웅 모달을 X/배경 탭으로 닫으면 임시 스탯 배분을 버린다 (하위 확인 팝업이 닫힐 때는 유지) */ if (cur && cur.dataset.modal === 'hero') this._statDraftReset(-1); /* 2026-12-30: 오프라인 보상 팝업을 받지 않고 닫음(ESC 등 포기) → 이번 오프라인 구간 소멸(ec_account.lastActiveAt = now)로 재진입·슬롯 왕복 중복 수령 차단 */ if (cur && cur.dataset.modal === 'offline' && this.sel.offlineOpen) { this.sel.offlineOpen = false; this.sel.offlineReward = null; try { if (State.consumeOfflineWindow) State.consumeOfflineWindow(); } catch (e) {} } root.classList.remove('open'); root.innerHTML = ''; syncStatPtsBadges(); if (this.cur === 'lobby' && State.hasSave) { this.maybeShowCloudNotice(); this.maybeShowLaunchNotice(); this.tutOnLobby(); } },
  confirmBox(title, html, okLabel, okCall, danger) {
    this.openModal(`
      <div class="modal-top"><h3>${title}</h3><button class="modal-close" onclick="UI.closeModal()">${ICON.close}</button></div>
      <div class="modal-body">
        <p class="dlg-msg">${html}</p>
        <div class="dlg-act">
          <button class="btn btn-iron btn-m" onclick="UI.closeModal()">취소</button>
          <button class="btn ${danger === false ? 'btn-ember' : 'btn-ember danger'} btn-m" onclick="${okCall}">${okLabel}</button>
        </div>
      </div>`, false, 'confirm');
  },

  /* ===== 거래소 Google 로그인 게이트 (2026-12-29) =====
     · 웹 서버 모드에서 Google 로그인 전(게스트)이면 거래소 진입·조작을 모두 막고 이 모달을 띄운다
     · 피클 미니앱 샌드박스 · 로컬 모드에서는 isGuestBlocked() 가 false 라 영향이 없다 */
  guestGate() {
    if (typeof isGuestBlocked === 'function' && isGuestBlocked()) { this.openGuestLockModal(); return true; }
    return false;
  },
  guestLockModalHTML() {
    return `
      <div class="modal-top"><h3>거래소 이용 안내</h3><button class="modal-close" onclick="UI.closeModal()" aria-label="닫기">${ICON.close}</button></div>
      <div class="modal-body gl-body">
        <span class="gl-lock"><i class="ci ci-lock"></i></span>
        <p class="dlg-msg center gl-msg">거래소는 Google 로그인 후 이용할 수 있습니다</p>
        <p class="gl-sub">Google 계정으로 로그인하면 거래소의 등록·고용·구매를 이용할 수 있습니다.</p>
        <div class="dlg-act center gl-act">
          <button class="btn btn-ember btn-m btn-google gl-google" id="guest-lock-google" onclick="UI.guestLockSignIn()" ${AUTH.busy ? 'disabled' : ''}><span class="g-tile g-tile-s">${GOOGLE_G}</span><span>Google로 로그인</span></button>
          <button class="btn btn-iron btn-m gl-close" onclick="UI.closeModal()">닫기</button>
        </div>
      </div>`;
  },
  openGuestLockModal() {
    this.openModal(this.guestLockModalHTML(), false, 'guestlock');
  },
  guestLockSignIn() {
    /* Google로 로그인 → AUTH.signIn → EclipseBackend.signInWithGoogle() (Supabase authorize 로 이동) */
    AUTH.signIn();
  },

  /* ===== 2026-12-31 런치 공지 팝업 — 광고 시스템 심사 안내 =====
     · 로비 진입 시 다른 열린 모달이 없을 때만 1회 표시 (타이틀·서버·캐릭터 선택/생성은 가리지 않음)
     · [오늘 하루 보지 않기] → localStorage ec_notice_ad_hide_date = YYYY-MM-DD (당일 재노출 없음)
     · [확인] → 이번 세션(launchNoticeShownId) 동안만 다시 안 뜸 */
  _launchNoticeToday() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  },
  launchNoticeHiddenToday() {
    try { return localStorage.getItem(LAUNCH_AD_NOTICE_HIDE_KEY) === this._launchNoticeToday(); } catch (e) { return false; }
  },
  maybeShowLaunchNotice() {
    if (!LAUNCH_AD_NOTICE_ENABLED) return false;
    if (this.cur !== 'lobby' || !State.hasSave) return false;
    if (this.sel.launchNoticeShownId === LAUNCH_AD_NOTICE_ID) return false;
    if (this.launchNoticeHiddenToday()) return false;
    const root = document.getElementById('modal-root');
    if (root && root.classList.contains('open')) return false;
    this.sel.launchNoticeShownId = LAUNCH_AD_NOTICE_ID;
    this.openLaunchNotice();
    return true;
  },
  launchNoticeHTML() {
    return `
      <div class="modal-top an-top"><h3>공지 · 광고 시스템 심사 안내</h3></div>
      <div class="modal-body an-body">
        <div class="an-lead"><span class="an-mark"><i class="ci ci-flame"></i></span><p class="an-p an-hello">안녕하세요, 에클립스 크로니클입니다.</p></div>
        <p class="an-p">양대 마켓 정식 출시 직후 현재 <b class="an-em">광고 시스템 심사(약 2~3일)</b>가 진행 중이라, 잠시 보상형 광고가 열리지 않을 수 있습니다.</p>
        <p class="an-p">승인이 완료되면 별도 업데이트 없이 바로 정상 이용 가능하며, 이용에 불편을 드려 죄송합니다!</p>
        <p class="an-p an-note">※ 거래소·던전·채팅 등 모든 게임 기능은 정상 이용 가능합니다.</p>
        <div class="an-act">
          <button class="btn btn-iron btn-m an-hide" onclick="UI.launchNoticeHideToday()">오늘 하루 보지 않기</button>
          <button class="btn btn-ember btn-m an-ok" onclick="UI.launchNoticeClose()">확인</button>
        </div>
      </div>`;
  },
  openLaunchNotice() {
    this.openModal(this.launchNoticeHTML(), false, 'adnotice');
    const back = document.querySelector('#modal-root .modal-back');
    if (back) back.onclick = null;   /* 배경 탭으로 닫지 않음 — 확인 / 오늘 하루 보지 않기 버튼으로만 */
  },
  launchNoticeClose() { SFX.back(); this.closeModal(); },
  launchNoticeHideToday() {
    try { localStorage.setItem(LAUNCH_AD_NOTICE_HIDE_KEY, this._launchNoticeToday()); } catch (e) {}
    SFX.click(); this.closeModal();
  },

  /* ===== 2026-12-31 014 클라우드 세이브 사과 공지 — 1회성(평생 1번) =====
     · 로비 진입 시 다른 열린 모달이 없을 때만 표시 · [확인] 또는 닫기(ESC) → ec_notice_cloud_save_20261231_seen = '1'
     · 광고 심사 공지(adnotice)보다 우선 — 확인 후에만 기존 공지가 순서대로 뜬다 */
  cloudNoticeSeen() {
    try { return localStorage.getItem(CLOUD_NOTICE_SEEN_KEY) === '1'; } catch (e) { return false; }
  },
  maybeShowCloudNotice() {
    if (this.cur !== 'lobby' || !State.hasSave) return false;
    if (this.sel.cloudNoticeShownId === CLOUD_NOTICE_ID) return false;
    if (this.cloudNoticeSeen()) return false;
    const root = document.getElementById('modal-root');
    if (root && root.classList.contains('open')) return false;
    this.sel.cloudNoticeShownId = CLOUD_NOTICE_ID;
    this.openCloudNotice();
    return true;
  },
  cloudNoticeHTML() {
    return `
      <div class="modal-top cn-top"><h3>데이터 저장 오류 사과 및 클라우드 세이브 안내</h3></div>
      <div class="modal-body cn-body">
        <div class="cn-lead"><span class="an-mark"><i class="ci ci-flame"></i></span><p class="an-p an-hello">안녕하세요, 에클립스 크로니클입니다.</p></div>
        <p class="cn-p">먼저 게임 이용 중 소중한 캐릭터 데이터가 사라지는 큰 불편을 드려 진심으로 사과드립니다.</p>
        <div class="cn-sec">[원인 안내]</div>
        <p class="cn-p">기존 버전에서는 Google 계정 연동 시 닉네임·재화·랭킹 등 계정 정보만 서버에 저장되고, 캐릭터 슬롯·장비·인벤토리·진행도는 기기 내부에만 저장되고 있었습니다. 그로 인해 앱을 삭제 후 재설치하거나 기기를 변경할 경우 캐릭터 정보가 복구되지 않는 문제가 발생했습니다.</p>
        <div class="cn-sec">[개선 내용]</div>
        <p class="cn-p">이번 업데이트를 통해 Google 계정 기반 <b class="an-em">'클라우드 세이브'</b> 기능을 추가했습니다. 이제 로그인 상태에서 플레이하시는 캐릭터·장비·인벤토리·스테이지 진행도가 자동으로 서버에 백업되며, 앱 재설치나 기기 변경 후 같은 Google 계정으로 로그인하시면 자동으로 복구됩니다.</p>
        <div class="cn-sec">[안내 사항]</div>
        <div class="cn-note">
          <p class="cn-li">아직 앱을 삭제하지 않으신 분: 이번 업데이트 후 게임에 한 번 접속해 주시면 기존 데이터가 자동으로 클라우드에 백업됩니다.</p>
          <p class="cn-li">이미 앱을 삭제하셨던 분: 서버에 이전 캐릭터 원본이 저장되어 있지 않아 예전 캐릭터는 복구가 어려운 점 머리 숙여 사과드립니다.</p>
        </div>
        <p class="cn-p cn-end">불편을 겪으신 모든 모험가님께 사과의 마음을 담아 우편함으로 <b class="an-em">100,000 G</b>를 지급해 드렸습니다. 앞으로 기본적인 안정성부터 더욱 꼼꼼히 챙기겠습니다. 감사합니다.</p>
        <div class="an-act"><button class="btn btn-ember btn-m cn-ok" onclick="UI.cloudNoticeClose()">확인</button></div>
      </div>`;
  },
  openCloudNotice() {
    this.openModal(this.cloudNoticeHTML(), false, 'cloudnotice');
    const back = document.querySelector('#modal-root .modal-back');
    if (back) back.onclick = null;   /* 배경 탭으로 닫지 않음 — 확인 버튼으로만 */
  },
  cloudNoticeClose() { SFX.back(); this.closeModal(); },

  /* ===== OFFLINE REWARD popup (2026-12-28) ===== */
  maybeShowOfflineReward() {
    if (this.sel.offlineOpen) return false;
    if (!State.hasSave || !State.profile) return false;
    const root = document.getElementById('modal-root');
    if (root && root.classList.contains('open')) return false;
    if (State._offlineOffered) return false;
    if (State.exServerMode && State.exServerMode() && State.serverOfflinePreview) {
      /* 016 서버 정본: 오프라인 보상은 서버(rpc_offline_preview)가 계산한 값만 사용 */
      const self = this;
      Promise.resolve().then(() => State.serverOfflinePreview()).then(p => {
        if (!p) { if (!State._offlinePending) State._offlineOffered = true; return; }
        if (self.sel.offlineOpen) return;
        State._offlineOffered = true;
        const sid = clamp(Math.floor(Number(p.stage_id) || 0), 0, STAGES.length - 1);
        const st = STAGES[sid] || STAGES[0];
        const cappedSec = Math.max(0, Number(p.capped_sec) || 0);
        const onlineClears = Math.round((cappedSec / OFFLINE_AVG_CLEAR_SEC) * 10) / 10;
        /* 022: 서버가 계산한 예상 장비 드랍 수(drop_count/est_drops) · 난이도(diff) · 가방 여유를 그대로 표시 */
        const di = clamp(Math.floor(Number(p.diff) || 0), 0, DIFFICULTIES.length - 1);
        const DM = DIFFICULTIES[di] || DIFFICULTIES[0];
        const dropN = Math.max(0, Math.floor(Number(p.drop_count != null ? p.drop_count : (p.est_drops || 0)) || 0));
        self.renderOfflineReward({
          srv: true, cappedSec, capped: !!p.capped, diff: di, diffName: DM.name,
          stageCode: st.code, stageName: st.name, stageBoss: !!st.isBoss,
          gold: Number(p.gold) || 0, xp: Number(p.xp) || 0, kills: 0, onlineClears,
          effectiveClears: (p.effective_clears != null ? Math.max(0, Number(p.effective_clears) | 0) : Math.floor(onlineClears * 0.5)),
          dropN, bagCap: (p.bag_cap != null ? Number(p.bag_cap) : null), bagCount: (p.bag_count != null ? Number(p.bag_count) : null),
          items: []
        });
      }).catch(() => {});
      return true;
    }
    const r = State.calcOfflineReward();
    if (!r) return false;
    State._offlineOffered = true;
    this.renderOfflineReward(r);
    return true;
  },
  renderOfflineReward(r) {
    this.sel.offlineOpen = true; this.sel.offlineReward = r;
    const hi = Math.floor(r.cappedSec / 3600), mi = Math.floor((r.cappedSec % 3600) / 60), se = r.cappedSec % 60;
    const timeTxt = (hi > 0 ? hi + '시간 ' : '') + (hi > 0 || mi > 0 ? mi + '분' : se + '초');
    const itemChips = r.items.length
      ? r.items.map((it, k) => `<span class="off-chip g${it.grade}" data-uid="${it.uid}">${GRADES[it.grade].name} ${it.name}${it.enh > 0 ? ' +' + it.enh : ''}</span>`).join('')
      : '<span class="off-none">획득 장비 없음</span>';
    /* 022: 서버 모드 미리보기는 실제 장비 대신 서버가 계산한 예상 드랍 수(dropN)를 보여준다 */
    const dropN = Math.max(0, Math.floor(Number(r.dropN != null ? r.dropN : (r.drop_count != null ? r.drop_count : (r.est_drops || 0))) || 0));
    const bagFree = (r.bagCap != null) ? Math.max(0, Math.floor(Number(r.bagCap) || 0) - Math.floor(Number(r.bagCount) || 0)) : null;
    const dropChips = r.srv
      ? (dropN > 0
          ? `<span class="off-chip off-est">장비 ${dropN}개 예상</span>${bagFree != null ? `<span class="off-chip">가방 여유 ${bagFree}칸</span>` : ''}`
          : '<span class="off-none">획득 장비 없음</span>')
      : itemChips;
    const dropNote = r.srv ? '<div class="off-note">수령 시 서버가 등급·옵션을 결정합니다. 가방이 가득 차면 초과분은 미수령 처리됩니다.</div>' : '';
    const html = `
      <div class="modal-top cdx-di-top"><h3>오프라인 보상</h3></div>
      <div class="modal-body off-body">
        <div class="off-hero">
          <span class="off-moon"><i class="ci ci-moon"></i></span>
          <div class="off-hero-t"><b>자리를 비운 동안 원정대가 계속 싸웠습니다</b></div>
        </div>
        <div class="off-rows">
          <div class="off-row"><span>자리 비운 시간</span><b class="off-time">${timeTxt}${r.capped ? ' <em>(최대 24시간 상한 적용)</em>' : ''}</b></div>
          <div class="off-row"><span>기준 스테이지</span><b><em class="off-diff d${r.diff}">${r.diffName}</em> ${r.stageCode} ${r.stageName}${r.stageBoss ? ' BOSS' : ''}</b></div>
          <div class="off-row"><span>효율</span><b class="off-eff">온라인 대비 50% (−50%)</b></div>
        </div>
        <div class="off-gains">
          <div class="off-gain"><span>골드</span><b class="off-g-gold">+${fmt(r.gold)} G</b></div>
          <div class="off-gain"><span>경험치</span><b class="off-g-xp">+${fmt(r.xp)} XP</b></div>
          ${r.srv ? '' : `<div class="off-gain"><span>몬스터 처치 (도감 누적)</span><b class="off-g-kills">+${fmt(r.kills)}</b></div>`}
          <div class="off-gain"><span>온라인 환산</span><b>${r.onlineClears}판 × 50% = ${r.effectiveClears}판</b></div>
        </div>
        <div class="off-drops"><div class="off-drops-h">획득 장비${r.srv && dropN > 0 ? ` <em>예상 ${dropN}개 · 서버 롤링</em>` : ''}</div><div class="off-chips">${dropChips}</div>${dropNote}</div>
        <div class="dlg-act center"><button class="btn btn-ember btn-m off-claim" onclick="UI.offlineClaim()">보상 받기</button></div>
      </div>`;
    this.openModal(html, false, 'offline');
    const back = document.querySelector('#modal-root .modal-back');
    if (back) back.onclick = null;   /* must claim — no backdrop dismiss */
  },
  async offlineClaim() {
    const r = this.sel.offlineReward || State.calcOfflineReward();
    if (!r) { this.closeModal(); this.sel.offlineOpen = false; this.toast('수령할 오프라인 보상이 없습니다', 'bad'); return; }
    const srv = !!(r.srv || (State.exServerMode && State.exServerMode()));
    const res = srv ? await State.serverClaimOfflineReward() : State.claimOfflineReward(r);
    if (!res.ok) { this.toast(res.msg || '이미 수령한 보상입니다', 'bad'); return; }
    this.sel.offlineOpen = false; this.sel.offlineReward = null;
    HUD.sync();
    const extra = (res.added ? ` · 장비 ${res.added}개` : '') + (res.missed ? ` · 가방 만석으로 ${res.missed}개 미수령` : '');
    this.toast(`오프라인 보상 수령 · +${fmt(res.gold)} G · +${fmt(res.xp)} XP${res.ups ? ' · Lv.' + res.level : ''}${extra}`, 'good');
    /* 022: 실제 지급된 장비·미수령이 있으면 수령 결과 모달로 획득 장비 목록을 보여준다 */
    const gotItems = Array.isArray(res.items) ? res.items : [];
    if (gotItems.length || res.missed) this.renderOfflineResult(r, res);
    else this.closeModal();
    if (this.cur === 'lobby') renderLobby();
    else if (this.cur === 'map') renderMap();
  },
  /* 022: 오프라인 보상 수령 결과 — 실제 지급된 장비 목록(가방 만석 미수령 표시 포함) */
  renderOfflineResult(r, res) {
    const cappedSec = Math.max(0, Number(r.cappedSec) || 0);
    const hi = Math.floor(cappedSec / 3600), mi = Math.floor((cappedSec % 3600) / 60), se = cappedSec % 60;
    const timeTxt = (hi > 0 ? hi + '시간 ' : '') + (hi > 0 || mi > 0 ? mi + '분' : se + '초');
    const items = Array.isArray(res.items) ? res.items : [];
    const chips = items.length
      ? items.map(it => {
          const g = clamp(it.grade | 0, 0, 5), G = GRADES[g] || GRADES[0];
          const lost = !!(it._lostFull || it.lost || (it.id == null && (it.uid == null || it.uid < 0)));
          const nm = it.name || (G.prefix + ' ' + (it.baseKey || ''));
          return `<span class="off-chip g${g}${lost ? ' lost' : ''}">${G.name} ${nm}${(it.enh | 0) > 0 ? ' +' + (it.enh | 0) : ''}${lost ? ' <em>미수령</em>' : ''}</span>`;
        }).join('')
      : '<span class="off-none">획득 장비 없음</span>';
    const added = Math.max(0, Number(res.added) || 0), missed = Math.max(0, Number(res.missed) || 0);
    const html = `
      <div class="modal-top cdx-di-top"><h3>오프라인 보상 수령 완료</h3></div>
      <div class="modal-body off-body">
        <div class="off-rows">
          <div class="off-row"><span>자리 비운 시간</span><b class="off-time">${timeTxt}${r.capped ? ' <em>(최대 24시간 상한 적용)</em>' : ''}</b></div>
          <div class="off-row"><span>기준 스테이지</span><b><em class="off-diff d${r.diff}">${r.diffName}</em> ${r.stageCode} ${r.stageName}${r.stageBoss ? ' BOSS' : ''}</b></div>
          <div class="off-row"><span>효율</span><b class="off-eff">온라인 대비 50% (−50%)</b></div>
        </div>
        <div class="off-gains">
          <div class="off-gain"><span>골드</span><b class="off-g-gold">+${fmt(res.gold)} G</b></div>
          <div class="off-gain"><span>경험치</span><b class="off-g-xp">+${fmt(res.xp)} XP</b></div>
          ${res.ups ? `<div class="off-gain"><span>레벨 업</span><b>Lv.${res.level}</b></div>` : ''}
          <div class="off-gain"><span>온라인 환산</span><b>${r.onlineClears}판 × 50% = ${r.effectiveClears}판</b></div>
        </div>
        <div class="off-drops">
          <div class="off-drops-h">획득 장비 <em>${added}개 지급${missed ? ` · ${missed}개 미수령 (가방 만석)` : ''}</em></div>
          <div class="off-chips">${chips}</div>
        </div>
        <div class="dlg-act center"><button class="btn btn-ember btn-m off-claim" onclick="UI.closeModal()">확인</button></div>
      </div>`;
    this.openModal(html, true, 'offline');
    const back = document.querySelector('#modal-root .modal-back');
    if (back) back.onclick = null;
  },

  /* ===== HERO modal ===== */
  openHeroes(tabIdx) {
    if (State.hasSave && State.party && State.expireHiredSnapshots) { State.expireHiredSnapshots(); this.drainHireExpiredToasts(); }
    if (typeof tabIdx === 'number') {
      if (!State.party[tabIdx]) { this.openHire(0, tabIdx); return; }
      this.sel.heroTab = tabIdx;
    } else {
      SFX.click();
      const occ = State.activeHeroes();
      if (!occ.length || !State.party[this.sel.heroTab]) this.sel.heroTab = occ.length ? occ[0] : 0;
    }
    this._statDraftReset(this.sel.heroTab | 0);   /* 모달을 열 때마다 임시 배분 초기화 */
    this.renderHeroesModal(false);
  },
  heroModalRefresh() { this.renderHeroesModal(true); },
  heroTab(i) {
    if (!State.party[i]) { this.openHire(0, i); return; }
    SFX.click(); this.sel.heroTab = clamp(i | 0, 0, 2); this._statDraftReset(this.sel.heroTab); this.renderHeroesModal(true);
  },
  /* ---------- 2026-12-30 스탯 배분 임시 draft — [-] / [+] 는 UI 초안만 바꾼다.
     실제 profile.alloc·statPts·전투력·localStorage·HUD 는 [확인] 때만 바뀐다 ---------- */
  _statDraftZero() { this.sel.statDraft = { str:0, dex:0, int:0, vit:0, luk:0 }; },
  _statDraftReset(hi) { this._statDraftZero(); this.sel.statDraftHero = (hi == null ? -1 : hi | 0); },
  _statDraftSync(hi) { if (this.sel.statDraftHero !== hi) this._statDraftReset(hi); },
  statDraftTotal() { const d = this.sel.statDraft || {}; let t = 0; for (const k of STAT_KEYS) t += Math.max(0, d[k] | 0); return t; },
  statDraftRemain() { return Math.max(0, State.statPts() - this.statDraftTotal()); },
  draftAdd(key) {
    const hi = this.sel.heroTab | 0;
    if (!State.isMain(hi) || !STAT_DEFS[key]) return;
    this._statDraftSync(hi);
    if (this.statDraftRemain() <= 0) { SFX.back(); return; }
    this.sel.statDraft[key] = (this.sel.statDraft[key] | 0) + 1;
    SFX.click();
    this.renderHeroesModal(true);
  },
  draftSub(key) {
    const hi = this.sel.heroTab | 0;
    if (!State.isMain(hi) || !STAT_DEFS[key]) return;
    this._statDraftSync(hi);
    if ((this.sel.statDraft[key] | 0) <= 0) { SFX.back(); return; }
    this.sel.statDraft[key] = (this.sel.statDraft[key] | 0) - 1;
    SFX.click();
    this.renderHeroesModal(true);
  },
  draftCancel() {
    const hi = this.sel.heroTab | 0;
    SFX.back();
    this._statDraftSync(hi);
    if (this.statDraftTotal() > 0) this._statDraftZero();
    this.renderHeroesModal(true);
  },
  draftConfirm() {
    const hi = this.sel.heroTab | 0;
    const total = this.statDraftTotal();
    if (!State.isMain(hi) || total <= 0) { SFX.back(); return; }
    const r = State.applyStatDraft(hi, this.sel.statDraft);
    if (!r.ok) { SFX.back(); this.toast(r.msg || '스탯을 반영할 수 없습니다', 'bad'); this.renderHeroesModal(true); return; }
    this._statDraftZero();
    SFX.enhance();
    this.toast(`스탯 +${r.spent} 반영 완료!`, 'good');
    HUD.sync(); syncStatPtsBadges(); this.renderHeroesModal(true);
  },
  /* 기존 직접 반영 헬퍼(프로그램 호출·레거시 테스트용) — 버튼은 draftAdd/draftSub/draftConfirm 을 쓴다 */
  addStat(key, n) {
    const r = State.addStat(this.sel.heroTab, key, n);
    if (!r.ok) { SFX.back(); this.toast(r.msg || '스탯 포인트가 부족합니다', 'bad'); return; }
    SFX.click(); HUD.sync(); syncStatPtsBadges(); this.renderHeroesModal(true);
  },
  async buyStatGold() {
    const srv = !!(State.exServerMode && State.exServerMode());
    const r = srv ? await State.serverBuyStatPoints(this.sel.heroTab, 1) : State.buyStatPoint(this.sel.heroTab);
    if (!r.ok) { SFX.back(); this.toast(r.msg || '골드를 확인하세요', 'bad'); return; }
    SFX.coin(); this.toast(`스탯 포인트 +1 구매 · -${fmtUnit(r.cost)} G`, 'good');
    HUD.sync(); syncStatPtsBadges(); this.renderHeroesModal(true);
  },
  /* 2026-12-31 015: 골드 스탯 구매 전 Cinder 중앙 확인 팝업 — 수량(1..최대) 선택 · 누진 합계 비용 실시간 · 취소 무변경 · 구매 1회만 차감(연타 가드) */
  buyStatGoldAsk() {
    if (!State.hasSave || !State.profile) return;
    const hi = this.sel.heroTab | 0;
    if (!State.isMain(hi)) { SFX.back(); this.toast('고용 용병은 스탯 포인트를 구매할 수 없습니다', 'bad'); return; }
    const cost = State.statBuyCost(hi);
    const maxN = State.statBuyMaxN(hi);
    if (!isFinite(cost)) { SFX.back(); this.toast(`최대 ${STAT_BUY_MAX}회 구매 완료`, 'bad'); return; }
    if (maxN < 1) { SFX.back(); this.toast(`골드가 부족합니다 · 필요 ${fmtUnit(cost)} G`, 'bad'); return; }
    SFX.click();
    this.sel.statBuyN = 1;
    this.openModal(this.statBuyConfirmHTML(hi, 1), true, 'confirm');
  },
  statBuyConfirmHTML(hi, n) {
    const maxN = Math.max(1, State.statBuyMaxN(hi));
    n = clamp(n | 0, 1, maxN);
    const cost = State.statBuyCostN(hi, n);
    const gold = Math.max(0, Math.floor(Number(State.profile.gold) || 0));
    const after = gold - cost;
    const bought = State.heroGoldBought(hi);
    const name = State.heroName(hi);
    const unit = State.statBuyCost(hi);
    const canDec = n > 1, canInc = n < maxN;
    return `
      <div class="modal-top"><h3>스탯 구매 확인</h3><button class="modal-close" onclick="UI.buyStatGoldCancel()">${ICON.close}</button></div>
      <div class="modal-body srm-body statbuy-confirm">
        <p class="dlg-msg sb-msg"><b class="gold">스탯 포인트 +${n} P</b>를 골드로 구매합니다.</p>
        <div class="sb-qty">
          <span class="sb-qty-lb">구매 수량</span>
          <div class="sb-qty-ctl">
            <button class="btn btn-iron btn-s sb-dec" onclick="UI.statBuyStep(-1)" ${canDec ? '' : 'disabled'} aria-label="수량 -1">−</button>
            <b class="sb-n">${n}개</b>
            <button class="btn btn-iron btn-s sb-inc" onclick="UI.statBuyStep(1)" ${canInc ? '' : 'disabled'} aria-label="수량 +1">+</button>
            <button class="btn btn-iron btn-s sb-max" onclick="UI.statBuyMax()" ${n >= maxN ? 'disabled' : ''}>최대</button>
          </div>
        </div>
        <div class="srm-rows">
          <div class="srm-row"><span>구매 내용</span><b class="sb-item gold">스탯 포인트 +${n} P</b></div>
          <div class="srm-row"><span>대상</span><b class="sb-target">${escAttr(name)}</b></div>
          <div class="srm-row"><span>총 필요 골드</span><b class="srm-cost sb-cost">${fmt(cost)} G</b></div>
          <div class="srm-row"><span>보유 골드</span><b class="srm-gold sb-have">${fmt(gold)} G</b></div>
          <div class="srm-row"><span>구매 후 잔액</span><b class="srm-after sb-after">${fmt(after)} G</b></div>
        </div>
        <p class="dlg-msg srm-warn sb-note">스탯 포인트 +${n} P 즉시 지급 · 구매 ${bought + n}/${STAT_BUY_MAX}회 · 최대 ${maxN}개 (1개 ${fmt(unit)} G부터 ×${STAT_BUY_MULT})</p>
        <div class="dlg-act srm-act">
          <button class="btn btn-iron btn-m srm-cancel sb-cancel" onclick="UI.buyStatGoldCancel()">취소</button>
          <button class="btn btn-ember btn-m srm-ok sb-ok" id="statbuy-ok" onclick="UI.buyStatGoldDo()">구매</button>
        </div>
      </div>`;
  },
  statBuyStep(d) {
    const hi = this.sel.heroTab | 0;
    const maxN = State.statBuyMaxN(hi);
    const cur = clamp(this.sel.statBuyN | 0, 1, Math.max(1, maxN));
    const n = clamp(cur + (d | 0), 1, Math.max(1, maxN));
    if (n === cur) return;
    SFX.click();
    this.sel.statBuyN = n;
    this.openModal(this.statBuyConfirmHTML(hi, n), true, 'confirm');
  },
  statBuyMax() {
    const hi = this.sel.heroTab | 0;
    const maxN = State.statBuyMaxN(hi);
    if (maxN < 1) return;
    if ((this.sel.statBuyN | 0) === maxN) return;
    SFX.click();
    this.sel.statBuyN = maxN;
    this.openModal(this.statBuyConfirmHTML(hi, maxN), true, 'confirm');
  },
  buyStatGoldCancel() { SFX.back(); this.renderHeroesModal(true); },
  async buyStatGoldDo() {
    /* 연타 방지: 처리 중 중복 클릭 무시 + 버튼 즉시 비활성 · 선택한 N개 전액 검증 후 일괄 적용 */
    if (this._statBuyLock) return;
    const hi = this.sel.heroTab | 0;
    const n = Math.max(1, this.sel.statBuyN | 0);
    this._statBuyLock = true;
    const btn = document.getElementById('statbuy-ok');
    if (btn) btn.disabled = true;
    const srv = !!(State.exServerMode && State.exServerMode());
    const r = srv ? await State.serverBuyStatPoints(hi, n) : State.buyStatPoints(hi, n);
    if (!r.ok) {
      this._statBuyLock = false;
      SFX.back(); this.toast(r.msg || '골드를 확인하세요', 'bad'); this.renderHeroesModal(true); return;
    }
    SFX.coin(); this.toast(`스탯 포인트 +${r.n} 구매 · -${fmtUnit(r.cost)} G`, 'good');
    HUD.sync(); syncStatPtsBadges(); this.renderHeroesModal(true);
    setTimeout(() => { this._statBuyLock = false; }, 350);
  },
  /* ---------- 2026-12-29 다이아 소모처: 스탯 +1P = 200 ◆ · 특성 +1P = 300 ◆ (Cinder 확인 팝업 → 즉시 반영) ---------- */
  gemBuyAsk(kind) {
    if (!State.hasSave || !State.profile) return;
    const isStat = kind === 'stat';
    SFX.click();
    const cost = isStat ? GEM_STAT_COST : GEM_TRAIT_COST;
    const gems = Math.max(0, Math.floor(Number(State.profile.gems) || 0));
    const lack = gems < cost;
    const title = isStat ? '스탯 +1P 구매' : '특성 +1P 구매';
    const what = isStat ? '스탯 포인트 +1 P' : '특성 포인트 +1 P';
    this.openModal(`
      <div class="modal-top"><h3>${title}</h3><button class="modal-close" onclick="UI.closeModal()">${ICON.close}</button></div>
      <div class="modal-body srm-body gem-buy">
        <p class="dlg-msg gb-msg">${GEM_ICO}<b class="gb-cost">${cost}</b>을 사용해 <b class="gold">${what}</b>을 구매합니다.</p>
        <div class="srm-rows">
          <div class="srm-row"><span>필요 다이아</span><b class="srm-cost gb-cost">${GEM_ICO}${cost}</b></div>
          <div class="srm-row"><span>보유 다이아</span><b class="srm-gold gb-have">${GEM_ICO}${fmt(gems)}</b></div>
        </div>
        ${lack
          ? `<p class="dlg-msg danger srm-warn gb-warn">다이아 부족 · ${cost - gems}개 더 필요합니다</p>`
          : `<p class="dlg-msg srm-warn gb-note">${what} 즉시 지급 · 되돌릴 수 없습니다</p>`}
        <div class="dlg-act srm-act">
          <button class="btn btn-iron btn-m srm-cancel" onclick="UI.gemBuyCancel('${isStat ? 'stat' : 'trait'}')">취소</button>
          <button class="btn btn-ember btn-m srm-ok gb-ok" onclick="UI.gemBuyDo('${isStat ? 'stat' : 'trait'}')" ${lack ? 'disabled' : ''}>구매</button>
        </div>
      </div>`, false, 'confirm');
  },
  gemBuyCancel(kind) {
    SFX.back();
    if (kind === 'stat') this.renderHeroesModal(true);
    else { this.closeModal(); renderTraits(); }
  },
  async gemBuyDo(kind) {
    const isStat = kind === 'stat';
    const srv = !!(State.exServerMode && State.exServerMode());
    const r = srv ? (isStat ? await State.serverBuyStatWithGems() : await State.serverBuyTraitWithGems())
                  : (isStat ? State.buyStatPointWithGems() : State.buyTraitPointWithGems());
    if (!r.ok) { SFX.back(); this.toast(r.msg || '다이아가 부족합니다', 'bad'); return; }
    SFX.coin();
    this.closeModal();
    if (isStat) {
      this.toast(`스탯 포인트 +1 구매 · ${GEM_ICO}-${r.cost}`, 'good');
      HUD.sync(); syncStatPtsBadges(); this.renderHeroesModal(true);
    } else {
      this.toast(`특성 포인트 +1 구매 · ${GEM_ICO}-${r.cost} · 보유 ${r.total} P`, 'good');
      HUD.sync(); renderTraits();
    }
  },
  /* 스탯 초기화 — 버튼을 누르면 즉시 실행하지 않고 Cinder 확인 모달을 띄운다 (최초 1회 무료, 이후 1,000,000 G) */
  resetStats() {
    const hi = this.sel.heroTab | 0;
    const h = State.party && State.party[hi];
    if (!h) return;
    if (!State.isMain(hi)) { SFX.back(); this.toast('고용 용병은 스탯을 초기화할 수 없습니다', 'bad'); return; }
    const al = State.profile.alloc[hi] || {};
    let pts = 0; for (const k of STAT_KEYS) pts += (al[k] || 0);
    if (pts <= 0) { SFX.back(); this.toast('초기화할 스탯이 없습니다', 'bad'); return; }
    SFX.click();
    const cost = State.statResetCost();
    const gold = Math.floor(+(State.profile.gold || 0));
    const lack = cost > 0 && gold < cost;
    const C = CLASSES[h.cls];
    const name = State.heroName(hi);
    this.openModal(`
      <div class="modal-top"><h3>스탯 초기화</h3><button class="modal-close" onclick="UI.resetStatsCancel()">${ICON.close}</button></div>
      <div class="modal-body srm-body">
        <div class="srm-target"><span class="srm-port"><img src="assets/${C.img}.webp" alt=""></span><div><b>${escAttr(name)}</b><em>${C.name} · Lv.${State.heroLvl(hi)}</em></div></div>
        <p class="dlg-msg">배분된 스탯 <b class="gold srm-refund">+${fmt(pts)} P</b>를 모두 반환받습니다.</p>
        <div class="srm-rows">
          <div class="srm-row"><span>반환 포인트</span><b class="srm-pts">+${fmt(pts)} P</b></div>
          <div class="srm-row"><span>초기화 비용</span><b class="srm-cost${cost === 0 ? ' free' : ''}">${cost === 0 ? '무료 (최초 1회)' : fmt(cost) + ' G'}</b></div>
          <div class="srm-row"><span>보유 골드</span><b class="srm-gold">${fmt(gold)} G</b></div>
        </div>
        ${lack ? `<p class="dlg-msg danger srm-warn">보유 골드 ${fmt(gold)} G · 부족합니다 (필요 ${fmt(cost)} G)</p>` : ''}
        <div class="dlg-act srm-act">
          <button class="btn btn-iron btn-m srm-cancel" onclick="UI.resetStatsCancel()">취소</button>
          <button class="btn btn-ember btn-m danger srm-ok" onclick="UI.doResetStats()" ${lack ? 'disabled' : ''}>초기화</button>
        </div>
      </div>`, false, 'confirm');
  },
  resetStatsCancel() { SFX.back(); this.renderHeroesModal(true); },
  async doResetStats() {
    const srv = !!(State.exServerMode && State.exServerMode());
    const r = srv ? await State.serverResetStats(this.sel.heroTab) : State.resetStats(this.sel.heroTab);
    if (!r.ok) { SFX.back(); this.toast(r.msg || '초기화할 수 없습니다', 'bad'); this.renderHeroesModal(true); return; }
    SFX.back();
    this.toast(`스탯 초기화 · 포인트 ${r.refunded}개 반환${r.cost ? ` · -${fmt(r.cost)} G` : ' · 무료'}`, 'good');
    this._statDraftReset(this.sel.heroTab | 0);
    HUD.sync(); syncStatPtsBadges(); this.renderHeroesModal(true);
  },
  dismissHero(slot) {
    slot = slot | 0;
    const h = State.party[slot]; if (!h) return;
    if (State.isMain(slot)) { SFX.back(); this.toast('주인공은 계약 해지할 수 없습니다', 'bad'); return; }
    const chk = State.canClearSlot(slot);
    if (!chk.ok) { SFX.back(); this.toast(chk.msg, 'bad'); return; }
    const C = CLASSES[h.cls];
    const ro = State.isReadOnlyHero(slot);
    const gearTxt = ro ? ' 고용 스냅샷의 장비는 주인에게 반환됩니다.' : (chk.gearCount ? ` 장착 장비 ${chk.gearCount}개는 가방으로 돌아갑니다.` : ' 장착 장비는 없습니다.');
    SFX.click();
    this.openModal(`
      <div class="modal-top"><h3>${ro ? '고용 계약 해지' : '용병 계약 해지'}</h3><button class="modal-close" onclick="UI.dismissCancel()">${ICON.close}</button></div>
      <div class="modal-body">
        <p class="dlg-msg"><b class="gold">${h.name}</b> (${C.name} · ${h.title || C.role})의 계약을 해지할까요?${gearTxt}</p>
        <div class="dlg-act">
          <button class="btn btn-iron btn-m" onclick="UI.dismissCancel()">취소</button>
          <button class="btn btn-ember btn-m danger" onclick="UI.doDismiss(${slot})">해지 확인</button>
        </div>
      </div>`, false, 'confirm');
  },
  dismissCancel() { SFX.back(); this.renderHeroesModal(true); },
  doDismiss(slot) {
    const r = State.dismissMerc(slot);
    if (!r.ok) { this.renderHeroesModal(true); SFX.back(); this.toast(r.msg || '계약을 해지할 수 없습니다', 'bad'); return; }
    SFX.enhance();
    this.toast(`${r.name} 용병 계약을 해지했습니다${r.gear ? ` · 장비 ${r.gear}개 가방 이동` : ''}`, 'good');
    const occ = State.activeHeroes();
    this.sel.heroTab = 0;
    if (!State.party[this.sel.invHero]) this.sel.invHero = occ.length ? occ[0] : 0;
    this.sel.invSel = null;
    if (this.sel.forgeSel != null && !State.findItem(this.sel.forgeSel)) this.sel.forgeSel = null;
    if (this.cur === 'lobby') renderLobby();
    if (this.cur === 'inventory') renderInventory();
    if (this.cur === 'forge') renderForge();
    HUD.sync();
    this.closeModal();
    this.renderHeroesModal(true);
  },
  renderHeroesModal(quiet) {
    const hi = (() => {
      let t = clamp(this.sel.heroTab | 0, 0, 2);
      if (!State.party[t]) { const occ = State.activeHeroes(); t = occ.length ? occ[0] : 0; }
      return t;
    })();
    this.sel.heroTab = hi;
    this._statDraftSync(hi);
    const h = State.party[hi]; if (!h) return;
    const c = CLASSES[h.cls];
    const pts = State.statPts();
    const tabs = [0, 1, 2].map(i => {
      const hh = State.party[i];
      if (!hh) return `<button class="hm-tab hm-empty" onclick="UI.openHire(0, ${i})"><i class="ci ci-plus"></i><span class="hm-name">영웅 고용</span><span class="hm-lv">슬롯 ${i + 1}</span></button>`;
      const cc = CLASSES[hh.cls];
      const roTab = State.isReadOnlyHero(i);
      return `<button class="hm-tab${roTab ? ' ro' : ''} ${i === hi ? 'on' : ''}" onclick="UI.heroTab(${i})">
        <img src="assets/${cc.img}.webp" alt=""><span class="hm-name">${State.heroName(i)}</span><span class="hm-lv">Lv.${State.heroLvl(i)}</span>${roTab ? `<span class="hm-tab-lock"><i class="ci ci-lock"></i></span>` : ''}</button>`;
    }).join('');

    const isMain = State.isMain(hi);
    const isRo = State.isReadOnlyHero(hi);
    /* 2026-12-30 임시 배분(draft) — [확인] 전까지 실제 State.heroStats(hi) 는 그대로, 미리보기는 extraAlloc 으로만 계산한다 */
    const draft = isMain ? this.sel.statDraft : { str:0, dex:0, int:0, vit:0, luk:0 };
    const draftTotal = isMain ? this.statDraftTotal() : 0;
    const drafting = draftTotal > 0;
    const remain = Math.max(0, pts - draftTotal);
    const pv = (isMain && drafting) ? State.statDraftPreview(hi, draft) : null;
    const s = pv ? pv.base : State.heroStats(hi);
    const ns = pv ? pv.next : null;
    const cpCur = pv ? pv.cpBase : State.heroPower(s);
    const cpNext = pv ? pv.cpNext : cpCur;
    const al = State.profile.alloc[hi] || {};
    const cost = State.statBuyCost(hi);
    const maxed = !isFinite(cost);
    const canBuy = !maxed && State.profile.gold >= cost;
    const bought = State.heroGoldBought(hi);
    const pillOn = isMain && (drafting ? remain > 0 : pts > 0);
    const pillHtml = (isMain && drafting)
      ? `스탯 포인트 <b class="hp-cur">${pts}</b><i class="hp-arr">→</i><b class="hp-next">${remain}</b>`
      : `스탯 포인트 <b>${pts}</b>`;

    const primRows = STAT_KEYS.map(k => {
      const D = STAT_DEFS[k], add = al[k] || 0;
      if (!isMain) return `<div class="prim-row ro"><div class="pr-id"><b>${D.name}</b><span>${D.eff}</span></div><div class="pr-val">${fmt(s[k])}${add > 0 ? `<small>+${add}</small>` : ''}</div></div>`;
      const dk = draft[k] | 0;
      const valHtml = dk > 0
        ? `<div class="pr-val up"><span class="pr-cur">${fmt(s[k])}</span><span class="pr-arr">→</span><b class="pr-next">${fmt(ns[k])}</b><em class="pr-delta">+${dk}</em></div>`
        : `<div class="pr-val">${fmt(s[k])}${add > 0 ? `<small>+${add}</small>` : ''}</div>`;
      return `<div class="prim-row${dk > 0 ? ' up' : ''}">
        <div class="pr-id"><b>${D.name}</b><span>${D.eff}</span></div>
        ${valHtml}
        <button class="pr-btn minus" onclick="UI.draftSub('${k}')" ${dk > 0 ? '' : 'disabled'} aria-label="${D.name} -1">-</button>
        <button class="pr-btn plus" onclick="UI.draftAdd('${k}')" ${remain > 0 ? '' : 'disabled'} aria-label="${D.name} +1">+</button>
      </div>`;
    }).join('');

    /* 변화가 있는 능력치만 상승 색(#63e696)으로 "현재 → 예상 (+증가분)" 나란히 표시 */
    const drCmp = (label, cv, nv, fmtV, fmtD) => {
      if (!ns || !(nv > cv)) return `<div class="dr-row"><span>${label}</span><b>${fmtV(cv)}</b></div>`;
      return `<div class="dr-row dr-up"><span>${label}</span><b class="dr-vals"><span class="dr-base">${fmtV(cv)}</span><span class="dr-arr">→</span><span class="dr-next">${fmtV(nv)}</span><span class="dr-delta">(${fmtD(nv - cv)})</span></b></div>`;
    };
    const pct1D = d => '+' + d.toFixed(1) + '%';
    const intD = d => '+' + fmt(d);
    const pctTrimD = d => '+' + (Math.round(d * 10) / 10) + '%';
    const derived = [
      drCmp('공격력', s.atk, ns ? ns.atk : s.atk, v => fmt(v), intD),
      drCmp('마법공격력', s.matk || 0, ns ? (ns.matk || 0) : (s.matk || 0), v => fmt(v), intD),
      drCmp('방어력', s.def, ns ? ns.def : s.def, v => fmt(v), intD),
      drCmp('생명력', s.hp, ns ? ns.hp : s.hp, v => fmt(v), intD),
      drCmp('명중', Math.round(s.acc), ns ? Math.round(ns.acc) : Math.round(s.acc), v => fmt(v), intD),
      drCmp('공속', s.spd, ns ? ns.spd : s.spd, v => fmtSpdPct(v), d => '+' + (Math.round(d * SPD_PCT_SCALE * 10) / 10).toFixed(1) + '%'),
      drCmp('치확', s.crit, ns ? ns.crit : s.crit, v => v.toFixed(1) + '%', pct1D),
      drCmp('치피', s.critDmg, ns ? ns.critDmg : s.critDmg, v => v.toFixed(1) + '%', pct1D),
      drCmp('회피', s.dodge, ns ? ns.dodge : s.dodge, v => fmtTrim1(v), d => '+' + d.toFixed(1)),
      drCmp('생명력 흡수', s.drain, ns ? ns.drain : s.drain, v => v.toFixed(1) + '%', pct1D),
      drCmp('스킬 위력', s.skillPct, ns ? ns.skillPct : s.skillPct, v => '+' + v + '%', pctTrimD),
      drCmp('골드 획득', s.goldPct, ns ? ns.goldPct : s.goldPct, v => '+' + v + '%', pctTrimD),
      drCmp('드랍 행운', s.dropPct, ns ? ns.dropPct : s.dropPct, v => '+' + v + '%', pctTrimD),
      drCmp('전투력', cpCur, cpNext, v => fmt(v), intD),
      drCmp('마법 방어력', s.mdef || 0, ns ? (ns.mdef || 0) : (s.mdef || 0), v => fmt(v), intD),
      drCmp('피해 감소', s.dmgReduce || 0, ns ? (ns.dmgReduce || 0) : (s.dmgReduce || 0), v => fmtDmgReducePct(v), d => '+' + fmtDmgReducePct(d)),
    ].join('');
    const teActive = State.traitEffect();
    const activeBadge = skillTreeBuildBadge(State.skillPage(State.skillActivePage()));
    const teAll = [];
    if (teActive.atkPct) teAll.push(`공격 +${teActive.atkPct}%`);
    if (teActive.defPct) teAll.push(`방어 +${teActive.defPct}%`);
    if (teActive.hpPct) teAll.push(`생명 +${teActive.hpPct}%`);
    if (teActive.critAdd) teAll.push(`치확 +${teActive.critAdd}%`);
    if (teActive.critDmgAdd) teAll.push(`치피 +${teActive.critDmgAdd}%`);
    if (teActive.spdPct) teAll.push(`공속 +${teActive.spdPct}%`);
    if (teActive.skillPctAdd) teAll.push(`스킬 +${teActive.skillPctAdd}%`);
    if (teActive.dodgeAdd) teAll.push(`회피 +${teActive.dodgeAdd}`);
    if (teActive.luckPct) teAll.push(`행운 +${teActive.luckPct}%`);
    if (teActive.goldPctAdd) teAll.push(`골드 +${teActive.goldPctAdd}%`);
    if (teActive.dropPctAdd) teAll.push(`드랍 +${teActive.dropPctAdd}%`);
    if (teActive.xpPct) teAll.push(`경험치 +${teActive.xpPct}%`);
    if (teActive.cdPct) teAll.push(`쿨감 ${teActive.cdPct}%`);
    if (teActive.drain) teAll.push(`피흡 +${teActive.drain}%`);
    if (teActive.dmgReduce) teAll.push(`피감 ${teActive.dmgReduce}%`);
    if (teActive.shieldPct) teAll.push(`보호막 ${teActive.shieldPct}%`);
    if ((teActive.goldMul || 1) !== 1) teAll.push(`골드 ×${teActive.goldMul}`);
    if ((teActive.dropMul || 1) !== 1) teAll.push(`드랍 ×${teActive.dropMul}`);
    const teShown = teAll.slice(0, 3).join(' · ') + (teAll.length > 3 ? ` 외 ${teAll.length - 3}` : '');
    const treeLine = (teAll.length || activeBadge.key !== 'free')
      ? `<div class="hm-tree"><span>스킬트리 빌드</span><b class="sk-b-txt sk-b-${activeBadge.key}">${activeBadge.name}</b><em title="${escAttr(teAll.join(' · '))}">${teShown || '투자 없음'}</em></div>` : '';

    const resetCost = State.statResetCost();
    const resetLabel = resetCost === 0 ? '스탯 초기화 (무료)' : `스탯 초기화 (${fmtShort(resetCost)} G)`;
    const roExp = isRo && h.hireExpiresAt && Date.now() >= Number(h.hireExpiresAt);
    const footHtml = isMain
      ? (drafting
        ? `<div class="hm-foot hm-draft-act">
            <button class="btn btn-iron btn-s hm-draft-cancel" onclick="UI.draftCancel()">취소</button>
            <button class="btn btn-ember btn-s hm-draft-ok" onclick="UI.draftConfirm()">확인 <em>+${draftTotal}</em></button>
          </div>
          <div class="hm-footsub hm-draftbar">
            <span class="hm-draft-lb">남은 포인트</span>
            <b class="hm-draft-cur">${pts}</b><i class="hm-draft-arr">→</i><b class="hm-draft-next">${remain}</b>
            <button class="btn btn-iron btn-s hm-gem" onclick="UI.gemBuyAsk('stat')">${GEM_ICO}<b>${GEM_STAT_COST}</b><span>· 스탯 +1P</span></button>
          </div>`
        : `<div class="hm-foot">
          <button class="btn btn-iron btn-s hm-reset" onclick="UI.resetStats()">${resetLabel}</button>
          ${maxed
            ? `<button class="btn btn-ember btn-s hm-buy" disabled><i class="ci ci-coin"></i><span>골드로 +1P</span><em>최대 완료</em></button>`
            : `<button class="btn btn-ember btn-s hm-buy" onclick="UI.buyStatGoldAsk()" ${canBuy ? '' : 'disabled'}><i class="ci ci-coin"></i><span>골드로 +1P</span><em>${fmtUnit(cost)} G</em></button>`}
        </div>
        <div class="hm-footsub">
          <span class="hm-note">골드 구매 ${bought}/${STAT_BUY_MAX}회${maxed ? ' · 최대 완료' : ` · 다음 ×${STAT_BUY_MULT}`}</span>
          <button class="btn btn-iron btn-s hm-gem" onclick="UI.gemBuyAsk('stat')">${GEM_ICO}<b>${GEM_STAT_COST}</b><span>· 스탯 +1P</span></button>
        </div>`)
      : (isRo
        ? `<div class="hm-merc-lock readonly"><i class="ci ci-lock"></i><div><b>고용 캐릭터 · 읽기 전용${roExp ? ' (기간 만료)' : ''}</b><em>변경 불가 · 경험치 0</em><em class="hm-hire-remain">남은 시간 <b data-hire-exp="${h.hireExpiresAt || 0}">${fmtHireRemain(h.hireExpiresAt)}</b></em></div></div>
        <div class="hm-foot">
          <button class="btn btn-iron btn-s hm-merc-end danger-ink" onclick="UI.dismissHero(${hi})">계약 해지</button>
        </div>`
        : `<div class="hm-merc-lock"><i class="ci ci-shield"></i><div><b>고용 용병 · 스탯 조정 불가</b></div></div>
        <div class="hm-foot">
          <button class="btn btn-ember btn-s hm-merc-go" onclick="UI.openHire()">고용소 가기</button>
          <button class="btn btn-iron btn-s hm-merc-end danger-ink" onclick="UI.dismissHero(${hi})">계약 해지</button>
        </div>`);

    const mainHtml = `
      <div class="hm-left">
        <div class="hm-head"><span class="hm-role">${isMain ? `${c.name} · ${c.role}` : `${c.name} · ${h.title || c.role}`}</span>${isRo ? `<span class="hm-ro-badge"><i class="ci ci-lock"></i>읽기 전용</span>` : ''}<span class="hm-cp">전투력 <b>${fmt(cpCur)}</b>${ns && cpNext > cpCur ? `<i class="hm-cp-arr">→</i><b class="hm-cp-up">${fmt(cpNext)}</b>` : ''}</span></div>
        <div class="hm-primary">${primRows}</div>
        ${footHtml}
      </div>
      <div class="hm-right">
        <div class="hm-derived">${derived}</div>
        ${treeLine}
        <div class="hm-skills" data-hero-lvl="${State.heroLvl(hi)}">${classSkillRowsHtml(c, State.heroLvl(hi))}</div>
      </div>`;

    const root = document.getElementById('modal-root');
    const panel = root.querySelector('.modal-panel');
    if (root.classList.contains('open') && panel && panel.dataset.modal === 'hero') {
      const pill = panel.querySelector('.hm-pts-pill');
      if (pill) { pill.style.display = isMain ? '' : 'none'; pill.classList.toggle('on', pillOn); pill.innerHTML = pillHtml; }
      panel.querySelectorAll('.hm-body .hm-tabs .hm-tab').forEach((b, k) => {
        if (b.classList.contains('hm-empty') || !State.party[k]) return;
        b.classList.toggle('on', k === hi);
      });
      const main = panel.querySelector('.hm-body .hm-main');
      if (main) { main.innerHTML = mainHtml; return; }
      const hmBody = panel.querySelector('.hm-body');
      if (hmBody) { hmBody.innerHTML = `<div class="hm-tabs">${tabs}</div><div class="hm-main">${mainHtml}</div>`; return; }
    }
    this.openModal(`
      <div class="modal-top">
        <h3>영웅</h3>
        <button class="hm-hire-link" onclick="UI.openHire(0)"><img src="assets/ic_menu_mercenary.webp" alt=""><span>고용소 · 거래소</span></button>
        <span class="hm-pts-pill ${pillOn ? 'on' : ''}"${isMain ? '' : ' style="display:none"'}>${pillHtml}</span>
        <button class="modal-close" onclick="UI.closeModal()">${ICON.close}</button>
      </div>
      <div class="modal-body hm-body">
        <div class="hm-tabs">${tabs}</div>
        <div class="hm-main">${mainHtml}</div>
      </div>`, !!quiet, 'hero');
  },

  /* ===== MERCENARY HIRE HALL + EXCHANGE ===== */
  /* 2026-12-29 거래소 — 가로 1행 풀 와이드 리스트 (용병 거래 · 장비 거래) + 정렬/필터 + 페이지네이션 + 클릭 시 상세 팝업
     · 기본 정렬 = 등록 시간순(최신 먼저) · 한 페이지 EX_PAGE_SIZE(6)행 · 매물이 늘면 페이지 자동 증가
     · 우측 고정 상세 패널 제거 — 행을 누르면 작은 Cinder UI 상세 팝업(ex-pop-layer)이 뜬다 */
  /* 용병(캐릭터) 거래 행: 유저가 직접 등록한 매물(ex.mine)만 — 2026-12-30 AI 샘플 매물 삭제 */
  exView(ex) {
    ex = ex || State.ensureExchange();
    const out = [];
    (ex.listings || []).forEach(L => { if (L && State.exListingKind(L) === 'hero') out.push({ kind: 'ex', L }); });
    (ex.mine || []).forEach(L => { if (L && State.exListingKind(L) === 'hero') out.push({ kind: 'mine', L }); });
    return out;
  },
  /* 장비 거래 행: 유저가 직접 등록한 매물(ex.mine)만 — 2026-12-30 AI 샘플 매물 삭제 */
  exGearView(ex) {
    ex = ex || State.ensureExchange();
    const out = [];
    (ex.gearListings || []).forEach(L => { if (L && State.exListingKind(L) === 'gear') out.push({ kind: 'ex', L }); });
    (ex.mine || []).forEach(L => { if (L && State.exListingKind(L) === 'gear') out.push({ kind: 'mine', L }); });
    return out;
  },
  exSeller(v) {
    const L = v && v.L; if (!L) return '';
    if (v.kind === 'mine') return L.sellerName || State.nickname();
    return L.sellerName || L.seller || (L.hero && L.hero.seller) || '';
  },
  /* 정렬 옵션 (2027-01-02 ① 리스트형 개편)
     영웅: 최저가순·최신순·전투력순·레벨순 / 장비: 최저가순·최신순·등급순·전투력순
     (레거시 키 priceDesc·statTotal·stat:* 는 exFilterSort 에서 계속 지원) */
  exSortOptions(kind) {
    if (kind === 'gear') return [{ key:'priceAsc', label:'최저가순' }, { key:'recent', label:'최신순' }, { key:'grade', label:'등급순' }, { key:'cp', label:'전투력순' }];
    return [{ key:'priceAsc', label:'최저가순' }, { key:'recent', label:'최신순' }, { key:'cp', label:'전투력순' }, { key:'lvl', label:'레벨순' }];
  },
  exSortLabel(kind) {
    const o = this.exSortOptions(kind).find(x => x.key === (this.sel.exSort || 'priceAsc'));
    return o ? o.label : '최저가순';
  },
  exHeroStatsOf(L) {
    if (!L) return null;
    if (L.stats && STAT_KEYS.every(k => L.stats[k] != null)) return L.stats;
    try { return State.specStats(L.hero, Math.max(1, L.hero.lvl || 1), L.items || null); } catch (e) { return null; }
  },
  exHeroCPOf(L) { if (!L) return 0; const st = this.exHeroStatsOf(L); return (L.cp || (st && st.cp) || 0); },
  exHeroLvlOf(L) {
    if (!L || !L.hero) return 1;
    const lv = L.hero.lvl;
    return (lv != null && lv > 0) ? (lv | 0) : Math.max(1, State.profile ? State.profile.level : 1);
  },
  exGearStatSum(item) { let s = 0; ((item && item.bonus) || []).forEach(b => { if (b) s += b.v | 0; }); return s; },
  exGearStatVal(item, k) { let s = 0; ((item && item.bonus) || []).forEach(b => { if (b && b.k === k) s += b.v | 0; }); return s; },
  exRowCreated(L) { return Number(L && (L.createdAt || L.listedAt) || 0); },
  /* 2026-12-31 012: 1페이지 최상단 고정 대상 — 내 활성 메인 캐릭터 매물(만료 전) */
  exIsPinnedMine(v) {
    if (!v || !v.L || v.kind !== 'mine') return false;
    if (v.L.kind === 'gear' || v.L.item) return false;
    return (v.L.status || 'active') === 'active' && Date.now() < Number(v.L.expiresAt || 0);
  },
  /* ===== 2027-01-02 ① 정석 리스트형 거래소 — 거래 메뉴(구매/판매 등록/내 거래) · 좌측 분류 레일 · 검색 ===== */
  exMode() { return this.sel.hireSell ? 'sell' : (this.sel.exMode === 'mine' ? 'mine' : 'buy'); },
  exSearchNorm() { return String(this.sel.exSearch || '').trim().toLowerCase(); },
  exSearchText(v, kind) {
    const L = v && v.L; if (!L) return '';
    if (kind === 'gear') {
      const it = L.item || {}; const G = GRADES[it.grade] || {}; const sl = SLOT[it.slot] || {};
      return [it.name, G.name, sl.name, 'lv.' + (it.ilvl || ''), it.baseKey || ''].join(' ').toLowerCase();
    }
    const h = L.hero || {}; const C = CLASSES[h.cls] || {};
    return [State.listingName(L), h.name, h.nickname, h.title, C.name, 'lv.' + this.exHeroLvlOf(L)].join(' ').toLowerCase();
  },
  exSearchMatch(v, kind) {
    const q = this.exSearchNorm(); if (!q) return true;
    const t = this.exSearchText(v, kind);
    return q.split(/\s+/).every(w => t.indexOf(w) >= 0);
  },
  /* 모드별 원본 목록 — 구매: 시장 전체(내 매물 포함 · 내 활성 캐릭터 매물 최상단 고정 유지) / 내 거래: 내 매물만 */
  exBaseView(kind, ex) {
    ex = ex || State.ensureExchange();
    const all = kind === 'gear' ? this.exGearView(ex) : this.exView(ex);
    if (this.sel.exMode === 'mine') return all.filter(v => v && v.kind === 'mine');
    return all;
  },
  exRailDefs(kind) {
    const base = [{ key:'all', label:'전체' }];
    if (kind === 'gear') return base.concat(SLOTS.map(s => ({ key:s.key, label:s.name })));
    return base.concat(CLASS_KEYS.map(k => ({ key:k, label:CLASSES[k].name })));
  },
  exRailCounts(kind, ex) {
    const isGear = kind === 'gear'; const sel = this.sel; const counts = {};
    this.exBaseView(kind, ex).forEach(v => {
      const L = v && v.L; if (!L) return;
      if (isGear) {
        const it = L.item || {};
        if (sel.exGrade && String(sel.exGrade) !== 'all' && String(it.grade) !== String(sel.exGrade)) return;
        if (!this.exSearchMatch(v, kind)) return;
        const k = it.slot || ''; counts[k] = (counts[k] || 0) + 1; counts.all = (counts.all || 0) + 1;
      } else {
        if (!this.exSearchMatch(v, kind)) return;
        const c = (L.hero && L.hero.cls) || ''; counts[c] = (counts[c] || 0) + 1; counts.all = (counts.all || 0) + 1;
      }
    });
    return counts;
  },
  exRailInnerHTML(kind, ex) {
    const isGear = kind === 'gear'; const sel = this.sel;
    const counts = this.exRailCounts(kind, ex);
    const cur = isGear ? (sel.exSlot || 'all') : (sel.exClass || 'all');
    const items = this.exRailDefs(kind).map(d => {
      const on = cur === d.key;
      const fn = isGear ? `UI.exSetSlot('${d.key}')` : `UI.exSetClass('${d.key}')`;
      return `<button type="button" class="ex-rail-item${on ? ' on' : ''}" data-cat="${d.key}" onclick="${fn}"><span>${d.label}</span><em>${counts[d.key] || 0}</em></button>`;
    }).join('');
    const foot = isGear
      ? `<b>거래 가능</b><span>장비 6부위 · 영웅 이상</span><em>골드 전용</em>`
      : `<b>거래 가능</b><span>5직업 · 메인 캐릭터</span><em>골드 전용</em>`;
    return `<div class="ex-rail-h">분류</div><div class="ex-rail-items">${items}</div><div class="ex-rail-foot">${foot}</div>`;
  },
  /* 검색 입력 — 입력칸 포커스를 유지하도록 레일·목록만 다시 그린다 */
  exSearchInput(v) {
    const val = String(v == null ? '' : v);
    if ((this.sel.exSearch || '') === val) return;
    this.sel.exSearch = val; this.sel.exPage = 1;
    this.exRefreshListOnly();
  },
  exSearchClear() {
    if (this.guestGate()) return;
    SFX.click();
    this.sel.exSearch = ''; this.sel.exPage = 1;
    const inp = document.getElementById('ex-search-in'); if (inp) inp.value = '';
    this.exRefreshListOnly();
  },
  exRefreshListOnly() {
    const root = document.getElementById('modal-root'); if (!root) return;
    const ex = State.ensureExchange(); const kind = this.sel.exKind === 'gear' ? 'gear' : 'hero';
    const rail = root.querySelector('#ex-rail'); if (rail) rail.innerHTML = this.exRailInnerHTML(kind, ex);
    const list = root.querySelector('#ex-list'); if (list) list.innerHTML = this.exListInnerHTML(kind, ex);
  },
  exSetMode(m) {
    if (this.guestGate()) return;
    if (m === 'sell') { this.hireOpenSell(this.sel.exKind === 'gear' ? 'gear' : 'hero'); return; }
    SFX.click();
    this.sel.hireSell = null; this.sel.hireConfirm = null; this.sel.exPop = null;
    this.sel.exMode = m === 'mine' ? 'mine' : 'buy';
    this.sel.exPage = 1;
    this.renderHireModal(true);
  },
  /* 현재 정렬/필터가 적용된 거래소 행 목록 */
  exFilterSort(kind, ex) {
    ex = ex || State.ensureExchange();
    const sel = this.sel;
    const isGear = kind === 'gear';
    const allView = this.exBaseView(kind, ex);
    /* 2026-12-31 012: 내 활성 캐릭터 매물은 직업 필터·정렬·페이지와 무관하게 항상 1페이지 최상단 고정
       2027-01-02: 검색어가 있을 때는 고정분도 검색어와 일치할 때만 노출 */
    const pinned = (!isGear && sel.exMode !== 'mine') ? allView.filter(v => this.exIsPinnedMine(v) && this.exSearchMatch(v, kind)) : [];
    const pinnedSet = new Set(pinned);
    const view = allView.filter(v => {
      if (pinnedSet.has(v)) return false;   /* 고정분은 정렬·필터를 건너뛰고 맨 앞에 붙인다 */
      const L = v.L; if (!L) return false;
      if (!isGear) {
        const c = (L.hero && L.hero.cls) || '';
        if (!(sel.exClass === 'all' || !sel.exClass || c === sel.exClass)) return false;
      } else {
        const it = L.item || {};
        if (sel.exSlot && sel.exSlot !== 'all' && it.slot !== sel.exSlot) return false;
        if (sel.exGrade && String(sel.exGrade) !== 'all' && String(it.grade) !== String(sel.exGrade)) return false;
      }
      if (!this.exSearchMatch(v, kind)) return false;
      return true;
    });
    const lvlOf = (L) => isGear ? ((L.item && L.item.ilvl) || 1) : this.exHeroLvlOf(L);
    const cpOf = (L) => isGear ? State.itemPower(L.item) : this.exHeroCPOf(L);
    const gradeOf = (L) => (isGear && L.item && (L.item.grade | 0)) || 0;
    const totOf = (L) => { if (isGear) return this.exGearStatSum(L.item); const st = this.exHeroStatsOf(L); return st ? STAT_KEYS.reduce((a, k) => a + (st[k] || 0), 0) : 0; };
    const statOf = (L, k) => { if (isGear) return this.exGearStatVal(L.item, k); const st = this.exHeroStatsOf(L); return (st && st[k]) || 0; };
    const sort = sel.exSort || 'priceAsc';
    let fn = null;
    if (sort === 'cp') fn = (a, b) => cpOf(b.L) - cpOf(a.L);
    else if (sort === 'lvl') fn = (a, b) => lvlOf(b.L) - lvlOf(a.L);
    else if (sort === 'grade') fn = (a, b) => (gradeOf(b.L) - gradeOf(a.L)) || (cpOf(b.L) - cpOf(a.L));
    else if (sort === 'priceAsc') fn = (a, b) => (a.L.price | 0) - (b.L.price | 0);
    else if (sort === 'priceDesc') fn = (a, b) => (b.L.price | 0) - (a.L.price | 0);
    else if (sort === 'statTotal') fn = (a, b) => totOf(b.L) - totOf(a.L);
    else if (sort.indexOf('stat:') === 0) { const k = sort.slice(5); fn = (a, b) => statOf(b.L, k) - statOf(a.L, k); }
    if (!fn) fn = (a, b) => this.exRowCreated(b.L) - this.exRowCreated(a.L);
    const ord = new Map(view.map((v, i) => [v, i]));
    view.sort((a, b) => (fn(a, b) || (this.exRowCreated(b.L) - this.exRowCreated(a.L)) || ((ord.get(a) || 0) - (ord.get(b) || 0))));
    return pinned.concat(view);
  },
  exPageInfo(kind, ex) {
    const all = this.exFilterSort(kind, ex);
    /* 2026-12-31 012: 1페이지 맨 앞의 고정(pinned) 행을 제외한 나머지로 페이지네이션 */
    const isGear = kind === 'gear';
    const pinN = (isGear || this.sel.exMode === 'mine') ? 0 : all.filter(v => this.exIsPinnedMine(v)).length;
    const rest = all.slice(pinN);
    const pages = Math.max(1, Math.ceil((pinN + rest.length) / EX_PAGE_SIZE));
    const page = clamp(this.sel.exPage | 0, 1, pages);
    this.sel.exPage = page;
    let rows;
    if (page === 1) rows = all.slice(0, pinN).concat(rest.slice(0, Math.max(0, EX_PAGE_SIZE - pinN)));
    else { const off = (page - 1) * EX_PAGE_SIZE - pinN; rows = rest.slice(off, off + EX_PAGE_SIZE); }
    return { all, rows, page, pages, total: all.length, pinned: pinN };
  },
  exSetKind(k) {
    if (this.guestGate()) return;
    const kind = k === 'gear' ? 'gear' : 'hero';
    if (this.sel.exKind === kind) return;
    SFX.click();
    this.sel.exKind = kind; this.sel.exSort = 'priceAsc'; this.sel.exPage = 1;
    this.sel.exClass = 'all'; this.sel.exSlot = 'all'; this.sel.exGrade = 'all'; this.sel.exSearch = '';
    this.sel.exPop = null; this.sel.hireConfirm = null;
    /* 판매 등록 화면에서 대분류를 바꾸면 그 종류의 판매 폼으로 전환 */
    if (this.sel.hireSell) {
      if (kind === 'gear') { const list = this.sellGearBag(); this.sel.hireSell = list.length ? (this.sellInitGear(list[0].uid) || this.sellInitGearEmpty()) : this.sellInitGearEmpty(); }
      else this.sel.hireSell = this.sellInitHero();
    }
    this.renderHireModal(true);
  },
  exSetSort(k) {
    if (this.guestGate()) return;
    SFX.click();
    const cur = this.sel.exSort || 'priceAsc';
    /* 활성 단일 스탯 칩을 다시 누르면 최신순으로, 활성 정렬 칩을 다시 누르면 그대로 둔다 */
    if (cur === k) { if (k.indexOf('stat:') === 0) this.sel.exSort = 'recent'; }
    else this.sel.exSort = k;
    this.sel.exPage = 1;
    this.renderHireModal(true);
  },
  exSetClass(c) { if (this.guestGate()) return; SFX.click(); this.sel.exClass = c || 'all'; this.sel.exPage = 1; this.renderHireModal(true); },
  exSetSlot(k) { if (this.guestGate()) return; SFX.click(); this.sel.exSlot = k || 'all'; this.sel.exPage = 1; this.renderHireModal(true); },
  exSetGrade(g) { if (this.guestGate()) return; SFX.click(); this.sel.exGrade = String(g == null ? 'all' : g); this.sel.exPage = 1; this.renderHireModal(true); },
  exPage(delta) {
    if (this.guestGate()) return;
    SFX.click();
    this.sel.exPage = Math.max(1, (this.sel.exPage | 0) + (delta | 0));
    this.renderHireModal(true);
  },
  /* 행 클릭 → 작은 상세 팝업 열기 / 닫기 */
  exOpen(kind, id) {
    if (this.guestGate()) return;
    SFX.click();
    this.sel.exPop = { kind: kind === 'mine' ? 'mine' : 'ex', id };
    this.sel.hireConfirm = null;
    this.renderHireModal(true);
  },
  exPopClose() {
    if (this.guestGate()) return;
    SFX.back();
    this.sel.exPop = null; this.sel.hireConfirm = null;
    this.renderHireModal(true);
  },
  exPopTarget(pop) {
    if (!pop) return null;
    const ex = State.ensureExchange();
    if (pop.kind === 'mine') {
      const L = (ex.mine || []).find(l => l && l.id === pop.id);
      if (!L) return null;
      return { kind: 'mine', L, isGear: State.exListingKind(L) === 'gear' };
    }
    let L = (ex.listings || []).find(l => l && l.id === pop.id);
    if (L) return { kind: 'ex', L, isGear: false };
    L = (ex.gearListings || []).find(l => l && l.id === pop.id);
    if (L) return { kind: 'ex', L, isGear: true };
    return null;
  },
  /* 상세 팝업 레이어 — 거래소 모달(.modal-back) 위에 작은 Cinder UI 창을 띄운다 */
  exPopHTML(target) {
    const L = target.L;
    let title = '상세', inner = '';
    if (target.isGear) {
      if (target.kind === 'mine') { title = '장비 매물 상세'; inner = this.gearListingDetailHTML(L); }
      else { title = '장비 상세'; inner = this.gearMarketDetailHTML(L); }
    } else {
      title = target.kind === 'mine' ? '내 용병 매물' : '용병 상세';
      inner = this.hireDetailHTML(L, target.kind);
    }
    return `<div class="ex-pop-layer" id="ex-pop-layer" onclick="if(event.target===this)UI.exPopClose()">
      <div class="ex-pop" role="dialog" aria-label="${title}">
        <div class="ex-pop-top"><h3>${title}</h3><button class="modal-close ex-pop-x" onclick="UI.exPopClose()" aria-label="상세 닫기">${ICON.close}</button></div>
        <div class="hire-detail ex-pop-body">${inner}</div>
      </div>
    </div>`;
  },
  /* 팝업 레이어를 현재 상태에 맞게 갱신 (거래소 탭이 아니거나 판매 등록 화면이면 제거) */
  syncExPopLayer() {
    const root = document.getElementById('modal-root'); if (!root) return;
    const back = root.querySelector('.modal-back'); if (!back) return;
    const panel = root.querySelector('.modal-panel');
    const cur = back.querySelector('#ex-pop-layer');
    const want = !!(panel && panel.dataset.modal === 'hire' && this.sel.hireTab === 1 && !this.sel.hireSell && this.sel.exPop);
    if (!want) { if (cur) cur.remove(); return; }
    const target = this.exPopTarget(this.sel.exPop);
    if (!target) { this.sel.exPop = null; if (cur) cur.remove(); return; }
    const html = this.exPopHTML(target);
    if (cur) cur.outerHTML = html; else back.insertAdjacentHTML('beforeend', html);
  },
  /* 다른 유저 장비 매물 구매 */
  async exBuyGear(id) {
    if (this.guestGate()) return;
    const r = (State.exServerMode && State.exServerMode()) ? await State.serverBuyGear(id) : State.buyGearListing(id);
    if (!r.ok) { SFX.back(); this.toast(r.msg || '구매할 수 없습니다', 'bad'); this.renderHireModal(true); return; }
    SFX.coin();
    this.sel.exPop = null; this.sel.hireConfirm = null;
    this.toast(`${r.name} 구매 완료 · -${fmt(r.price)} G · 가방으로 이동`, 'good');
    HUD.sync(); this.renderHireModal(true);
  },
  openHire(tab, slotHint) {
    if (tab === 1 && this.guestGate()) return;
    SFX.click();
    State.ensureTavern(); State.ensureExchange();
    this.sel.hireTab = (tab === 1) ? 1 : 0;
    this.sel.hireConfirm = null; this.sel.hireSell = null; this.sel.exPop = null;
    if (this.sel.hireTab === 1) { this.sel.exPage = 1; this.sel.exMode = 'buy'; }
    if (slotHint === 1 || slotHint === 2) this.sel.hireSlotPick = slotHint;
    else this.sel.hireSlotPick = !State.party[1] ? 1 : (!State.party[2] ? 2 : 1);
    this.sel.hireSel = 0;
    this.renderHireModal();
    if (this.sel.hireTab === 1) this.kickExServer(false);
  },
  hireSubTab(tab) {
    if (tab && this.guestGate()) return;
    SFX.click(); this.sel.hireTab = tab ? 1 : 0;
    this.sel.hireConfirm = null; this.sel.hireSell = null; this.sel.exPop = null;
    this.sel.hireSel = 0;
    if (this.sel.hireTab === 1) { this.sel.exPage = 1; this.sel.exMode = 'buy'; this.kickExServer(false); }
    this.renderHireModal(true);
  },
  /* v1.1.0 거래소 실서버 조회 — 서버 모드 로그인 유저만. 응답 후 거래소 모달만 조용히 다시 그린다
     2026-12-31 핫픽스(build 2026123106): loaded 이후 무조건 차단하던 가드 → 5초 쿨타임이 지나면
     거래소 열기·탭 전환·8초 자동 체크·수동 새로고침 때마다 서버 최신 매물을 다시 조회한다.
     (state.js exServerRefresh 의 5초 가드와 동일한 기준) */
  kickExServer(force) {
    if (!State.exServerMode || !State.exServerMode()) return;
    const st = State.exServerState();
    if (st.loading) return;
    if (st.loaded && !force && (Date.now() - (st.at || 0)) < 5000) return;
    State.exServerRefresh(!!force).then(() => {
      const root = document.getElementById('modal-root');
      const panel = root && root.querySelector('.modal-panel');
      if (root && root.classList.contains('open') && panel && panel.dataset.modal === 'hire' && this.sel.hireTab === 1 && !this.sel.hireSell) {
        this.renderHireModal(true);
      }
      HUD.sync();
    });
  },
  /* 2026-12-31 핫픽스: 거래소 수동 새로고침 버튼 — 쿨타임을 무시하고 즉시 최신 매물 재조회 (토스트 없음, 조용히 재렌더) */
  exRefresh() {
    if (this.guestGate()) return;
    SFX.click();
    if (!(State.exServerMode && State.exServerMode())) { this.renderHireModal(true); return; }
    this.kickExServer(true);
    this.renderHireModal(true);   /* 로딩 중 ↻ 회전 표시 — 응답이 오면 kickExServer 콜백이 다시 그린다 */
  },
  /* 고용소 NPC 탭: 후보 선택 (거래소 탭은 행 클릭 시 exOpen 으로 상세 팝업) */
  hirePick(i) {
    SFX.click();
    if (this.sel.hireTab !== 0) return;
    this.sel.hireSel = i; this.sel.hireConfirm = null; this.renderHireModal(true, 'detail');
  },
  /* 2026-12-31 012(정정) — 이 슬롯에 이미 같은 매물이 24시간 고용 기간 중인지.
     · 같은 캐릭을 다른 슬롯(2·3)에 2명 고용하는 것은 허용 — 판정은 슬롯별로 한다
     · 같은 슬롯에 같은 매물이 만료 전이면 재고용/교체/시간 리셋 불가, 다른 캐릭이면 교체 가능 */
  hiredSameListingSlot(listingId, slot) {
    if (!listingId) return false;
    const h = State.party && State.party[slot];
    if (!h || !h.isHiredSnapshot) return false;
    if (!(h.hiredListingId === listingId || h.listingId === listingId)) return false;
    if (h.hireExpiresAt && Date.now() >= Number(h.hireExpiresAt)) return false;   /* 24시간 만료 후에는 재고용 가능 */
    return true;
  },
  hireTry(slot) {
    const tab = this.sel.hireTab;
    if (tab !== 0 && this.guestGate()) return;
    if (tab !== 0) {
      /* 2026-12-31 012(정정): 이 슬롯에 같은 매물이 고용 기간 중이면 재고용 불가 (다른 슬롯·다른 캐릭 교체는 허용) */
      const t = this.exPopTarget(this.sel.exPop);
      if (t && !t.isGear && t.kind !== 'mine' && this.hiredSameListingSlot(t.L.id, slot)) {
        SFX.back(); this.toast(`슬롯 ${slot + 1}에 이미 고용 중인 용병입니다 — 고용 기간(24시간)이 끝나기 전에는 재고용할 수 없습니다`, 'bad'); return;
      }
    }
    if (State.party[slot]) {
      SFX.click(); this.sel.hireSlotPick = slot;
      /* 2026-12-31 012: 인라인 교체 바 대신 화면 중앙 Cinder 확인 팝업 (“교체하시겠습니까?”) */
      this.openHireReplaceConfirm(slot);
      return;
    }
    this.sel.hireSlotPick = slot;
    const p = this.doHire(slot); if (p && p.catch) p.catch(() => {});
  },
  /* 중앙 교체 확인 팝업 — 취소 시 상세 팝업으로 복귀, 교체 고용 시 즉시 실행 */
  openHireReplaceConfirm(slot) {
    const tab = this.sel.hireTab;
    let newName = '용병';
    if (tab === 0) {
      const tv = State.world && State.world.tavern; const cand = tv && tv.list ? tv.list[this.sel.hireSel | 0] : null;
      newName = (cand && cand.name) || '용병';
    } else {
      const t = this.exPopTarget(this.sel.exPop);
      newName = (t && t.L && State.listingName(t.L)) || '용병';
    }
    const occ = State.party && State.party[slot];
    if (!occ) return;
    const C = CLASSES[occ.cls] || { name: '' };
    const chk = State.canClearSlot(slot);
    const pts = STAT_KEYS.reduce((s, k) => s + (((State.profile.alloc || [])[slot] || {})[k] || 0), 0);
    const msg = chk.ok
      ? `슬롯 ${slot + 1}의 <b class="gold">${escAttr(occ.name)}</b>(${escAttr(C.name)})을 <b class="gold">${escAttr(newName)}</b>으로 교체하시겠습니까?<br><span class="hdr-sub">(기존 고용 기간은 사라집니다${chk.gearCount ? ` · 장착 장비 ${chk.gearCount}개는 가방으로 이동` : ''}${pts ? ` · 스탯 포인트 ${pts}개 반환` : ''})</span>`
      : escAttr(chk.msg || '교체할 수 없습니다');
    this.openModal(`
      <div class="modal-top"><h3>용병 교체</h3><button class="modal-close" onclick="UI.hireReplaceCancel()" aria-label="닫기">${ICON.close}</button></div>
      <div class="modal-body">
        <p class="dlg-msg hdr-msg">${msg}</p>
        <div class="dlg-act">
          <button class="btn btn-iron btn-m hdr-cancel" onclick="UI.hireReplaceCancel()">취소</button>
          ${chk.ok ? `<button class="btn btn-ember btn-m danger hdr-ok" id="hdr-ok" onclick="UI.hireReplaceYes(${slot})">교체 고용</button>` : ''}
        </div>
      </div>`, false, 'confirm');
  },
  hireReplaceCancel() { SFX.back(); this.renderHireModal(true, this.sel.hireTab === 0 ? 'detail' : undefined); },
  async hireReplaceYes(slot) {
    if (this._hireReplaceBusy) return;
    this._hireReplaceBusy = true;
    const okBtn = document.getElementById('hdr-ok'); if (okBtn) okBtn.disabled = true;
    let r = null;
    try { r = await this.doHire(slot); } catch (e) { r = { ok:false, msg:(e && e.message) || '' }; }
    finally { this._hireReplaceBusy = false; }
    /* 실패 시 확인 팝업을 다시 띄워 버튼을 살린다 (오류 토스트는 doHire 가 이미 표시) */
    if (!(r && r.ok)) {
      const stillConfirm = document.querySelector('#modal-root .modal-panel[data-modal="confirm"]');
      if (stillConfirm) this.openHireReplaceConfirm(slot);
    }
  },
  _lockHireButtons(on) {
    try {
      document.querySelectorAll('#ex-pop-layer .hd-hire, #ex-pop-layer .hdc-act .btn-ember, #modal-root .hd-hire, #modal-root .hdc-act .btn-ember').forEach(b => { b.disabled = !!on; });
    } catch (e) {}
  },
  async doHire(slot) {
    const tab = this.sel.hireTab; let r = null;
    if (tab !== 0 && this.guestGate()) return { ok:false, msg:'' };
    if (tab === 0) {
      if (this._hireNpcBusy) return { ok:false, busy:true, msg:'' };
      const tv = State.world.tavern; const cand = tv.list[this.sel.hireSel | 0];
      if (!cand) { this.toast('용병 정보를 찾을 수 없습니다', 'bad'); return { ok:false, msg:'용병 정보를 찾을 수 없습니다' }; }
      this._hireNpcBusy = true;
      try { r = (State.exServerMode && State.exServerMode()) ? await State.serverHireMerc(cand.id, slot) : State.hireMerc(cand.id, slot); } finally { this._hireNpcBusy = false; }
      if (!r || !r.ok) { SFX.back(); this.toast((r && r.msg) || '진행할 수 없습니다', 'bad'); return r || { ok:false }; }
      SFX.enhance();
      this.toast(`${r.name} 고용 완료 · ${slot + 1}번 슬롯 · -${fmt(r.price)} G`, 'good');
      this.sel.hireConfirm = null;
      HUD.sync();
      /* 2026-12-31 012: 고용 성공 즉시 로비 슬롯 갱신(뒤로 갔다 와야 생기던 문제) */
      if (this.cur === 'lobby') { try { renderLobby(); } catch (e) {} }
      this.renderHireModal(true);
      return r;
    }
    /* 거래소 고용 — H-06 연타 방지 + 같은 매물 중복 고용 차단 + 성공 즉시 로비 반영 */
    if (this._hireExBusy) return { ok:false, busy:true, msg:'' };
    const pop = this.sel.exPop; const t = this.exPopTarget(pop);
    if (!t || t.isGear) { this.toast('매물 정보를 찾을 수 없습니다', 'bad'); return { ok:false, msg:'매물 정보를 찾을 수 없습니다' }; }
    if (t.kind === 'mine') { SFX.back(); this.toast('내가 등록한 매물은 구매할 수 없습니다', 'bad'); return { ok:false, msg:'내가 등록한 매물은 구매할 수 없습니다' }; }
    if (this.hiredSameListingSlot(t.L.id, slot)) {
      const dm = `슬롯 ${slot + 1}에 이미 고용 중인 용병입니다 — 고용 기간(24시간)이 끝나기 전에는 재고용할 수 없습니다`;
      SFX.back(); this.toast(dm, 'bad'); return { ok:false, code:'EC409', msg:dm };
    }
    this._hireExBusy = true;
    this._lockHireButtons(true);
    try {
      r = (State.exServerMode && State.exServerMode()) ? await State.serverHireHero(t.L.id, slot) : State.hireListing(t.L.id, slot);
    } catch (e) {
      r = { ok:false, msg:(e && e.message) || '진행할 수 없습니다' };
    } finally {
      this._hireExBusy = false;
      this._lockHireButtons(false);
    }
    if (!r || !r.ok) { SFX.back(); this.toast((r && r.msg) || '진행할 수 없습니다', 'bad'); return r || { ok:false }; }
    SFX.enhance();
    this.toast(`${r.name} 고용 완료 · ${slot + 1}번 슬롯 · -${fmt(r.price)} G · 24시간 사용 · 읽기 전용(변경 불가)`, 'good');
    this.sel.hireConfirm = null;
    this.sel.exPop = null;
    /* 2026-12-31 012: 고용 완료 즉시 거래소 모달을 닫고 로비 슬롯(2·3번)·상단 CP/골드를 바로 갱신 */
    try { this.closeModal(); } catch (e) {}
    HUD.sync();
    if (this.cur === 'lobby') { try { renderLobby(); } catch (e) {} }
    return r;
  },
  hireConfirmYes() {
    const cf = this.sel.hireConfirm; if (!cf) return;
    if (cf.kind === 'hire' || cf.kind === 'buy') { const p = this.doHire(cf.slot); if (p && p.catch) p.catch(() => {}); }
  },
  hireConfirmNo() {
    SFX.back(); this.sel.hireConfirm = null;
    if (this.sel.hireTab === 0) this.renderHireModal(true, 'detail'); else this.renderHireModal(true);
  },
  async refreshTavern() {
    const srv = !!(State.exServerMode && State.exServerMode());
    const r = srv ? await State.serverRefreshTavern() : State.refreshTavern();
    if (!r.ok) { SFX.back(); this.toast(r.msg, 'bad'); return; }
    SFX.coin(); this.sel.hireSel = 0; this.sel.hireConfirm = null;
    this.toast(`목록을 갱신했습니다 · -${fmt(r.cost)} G`, 'good');
    HUD.sync(); this.renderHireModal(true);
  },
  /* ----- direct price entry for exchange listings ----- */
  /* recommended price (권장가 · 시세) of the hero in slot i (slot 0 = main character) */
  sellRecommended(slot) { return exClampPrice(sellPriceFor(State.partyHeroValue(slot), 100)); },
  /* eligible gear for exchange listing: HEROIC (영웅 = GRADES index 3) or higher, in the bag */
  sellGearBag() {
    return (State.inv && State.inv.bag ? State.inv.bag : []).filter(it => it && (it.grade | 0) >= EX_GEAR_MIN_GRADE);
  },
  sellGearEquippedCount() {
    let n = 0;
    for (let i = 0; i < 3; i++) {
      const eq = State.inv && State.inv.equipped && State.inv.equipped[i];
      if (!eq) continue;
      SLOT_KEYS.forEach(k => { const it = eq[k]; if (it && (it.grade | 0) >= EX_GEAR_MIN_GRADE) n++; });
    }
    return n;
  },
  sellGearItem(uid) {
    const u = Number(uid);
    return (State.inv.bag || []).find(it => it && Number(it.uid) === u) || null;
  },
  /* open the price-setting view with the recommended price pre-filled */
  sellInitHero() {
    const mv = State.partyHeroValue(0), rec = exClampPrice(sellPriceFor(mv, 100));
    return { tab:'hero', slot:0, uid:null, mv, rec, price:rec, raw:String(rec), lastValid:rec, note:'', pad:false, padRaw:'', padNote:'' };
  },
  sellInitGear(uid) {
    const u = Number(uid);
    const it = this.sellGearBag().find(x => x && Number(x.uid) === u) || null;
    if (!it) return null;
    const mv = State.gearMarketValue(it), rec = exClampPrice(sellPriceFor(mv, 100));
    return { tab:'gear', slot:-1, uid:it.uid, mv, rec, price:rec, raw:String(rec), lastValid:rec, note:'', pad:false, padRaw:'', padNote:'' };
  },
  sellInitGearEmpty() {
    return { tab:'gear', slot:-1, uid:null, mv:0, rec:EX_LIST_MIN, price:EX_LIST_MIN, raw:'', lastValid:0, note:'', pad:false, padRaw:'', padNote:'' };
  },
  /* whether the current target can be registered right now (UI gate mirrors the engine checks) */
  sellGate(s) {
    if (!s) return { ok:false, msg:'등록 대상을 확인하세요' };
    if (s.tab === 'gear') {
      if (!s.uid) return { ok:false, msg:'등록할 장비를 선택하세요' };
      const it = this.sellGearItem(s.uid);
      if (!it) return { ok:false, msg:'가방에 없는 장비입니다' };
      /* 2027-01-02 019: 계정당 활성 장비 매물 최대 20개 (최종 거부는 서버 rpc_list_gear EC409) */
      const nActive = (typeof State.exMyActiveGearCount === 'function') ? State.exMyActiveGearCount() : 0;
      if (nActive >= EX_GEAR_LIST_MAX) {
        return { ok:false, msg:(typeof State.exGearListCapMsg === 'function') ? State.exGearListCapMsg(nActive) : `거래소 장비 등록은 계정당 최대 ${EX_GEAR_LIST_MAX}개까지입니다 (현재 ${nActive}/${EX_GEAR_LIST_MAX})` };
      }
      return { ok:true, msg:'' };
    }
    const h = State.party && State.party[0];
    if (!h) return { ok:false, msg:'등록할 메인 캐릭터가 없습니다' };
    if (State.isMainListed()) return { ok:false, msg:'이미 메인 캐릭터가 거래소에 등록되어 있습니다 — 등록 취소 후 다시 시도하세요' };
    /* 2026-12-31 012: 캐릭터 등록 취소 후 3시간 재등록 쿨타임 (최종 차단은 서버 rpc_list_main_hero EC429) */
    const cd = (typeof State.heroCancelCooldown === 'function') ? State.heroCancelCooldown() : null;
    if (cd) return { ok:false, msg:`캐릭터 등록 취소 후 3시간 동안 다시 등록할 수 없습니다 (재등록 가능: ${cd.remainTxt} 후)` };
    return { ok:true, msg:'' };
  },
  hireOpenSell(tab) {
    if (this.guestGate()) return;
    const mode = tab === 'gear' ? 'gear' : 'hero';
    if (mode === 'hero') {
      const cd = (typeof State.heroCancelCooldown === 'function') ? State.heroCancelCooldown() : null;
      if (cd) { SFX.back(); this.toast(`캐릭터 등록 취소 후 3시간 동안 다시 등록할 수 없습니다 · 재등록 가능: ${cd.remainTxt} 후`, 'bad'); return; }
    }
    SFX.click();
    if (mode === 'gear') {
      const list = this.sellGearBag();
      this.sel.hireSell = list.length ? (this.sellInitGear(list[0].uid) || this.sellInitGearEmpty()) : this.sellInitGearEmpty();
    } else {
      this.sel.hireSell = this.sellInitHero();
    }
    this.sel.exKind = mode; this.sel.exPage = 1; this.sel.exPop = null;   /* 2027-01-02: 판매 등록 탭과 대분류(영웅/장비) 동기화 */
    this.sel.hireConfirm = null;
    this.renderHireModal(true);
  },
  hireSellTab(tab) {
    if (this.guestGate()) return;
    const s = this.sel.hireSell; if (!s) return;
    const mode = tab === 'gear' ? 'gear' : 'hero';
    if (mode === s.tab) return;
    SFX.click();
    this.sel.exKind = mode;   /* 2027-01-02: 판매 폼 탭과 상단 대분류 동기화 */
    if (mode === 'gear') {
      const list = this.sellGearBag();
      this.sel.hireSell = list.length ? (this.sellInitGear(list[0].uid) || this.sellInitGearEmpty()) : this.sellInitGearEmpty();
    } else {
      this.sel.hireSell = this.sellInitHero();
    }
    this.sel.hireConfirm = null;
    this.renderHireModal(true);
  },
  hireSellPickGear(uid) {
    if (this.guestGate()) return;
    const s = this.sel.hireSell; if (!s || s.tab !== 'gear') return;
    const next = this.sellInitGear(uid);
    if (!next) { SFX.back(); this.toast('가방의 영웅 등급 이상 장비만 선택할 수 있습니다', 'bad'); return; }
    SFX.click(); this.sel.hireSell = next; this.sel.hireConfirm = null;
    this.renderHireModal(true);
  },
  hireSellClose() { SFX.back(); this.sel.hireSell = null; this.sel.hireConfirm = null; this.sel.exMode = 'buy'; this.renderHireModal(true); },
  /* quick presets relative to the recommended price (90 / 100 / 110 / 125 %) */
  sellQuickVal(s, pct) { return exClampPrice(sellPriceFor(s.mv, pct)); },
  hireSellQuick(pct) {
    if (this.guestGate()) return;
    const s = this.sel.hireSell; if (!s) return;
    const v = this.sellQuickVal(s, pct);
    SFX.click();
    s.price = v; s.raw = String(v); s.lastValid = v; s.note = '';
    const inp = document.getElementById('sell-price-input'); if (inp) inp.textContent = fmt(v);
    this.sellPriceSync();
  },
  /* ----- in-game numeric keypad (OS keyboard never opens) ----- */
  /* the phone WebView renders the modal narrow (~345px) → single-column compact sell view */
  sellNarrow() { const p = document.querySelector('#modal-root .modal-panel'); return !!p && p.offsetWidth > 0 && p.offsetWidth < 460; },
  sellLayout() {
    const narrow = this.sellNarrow();
    document.querySelectorAll('#modal-root .sp-wrap,#modal-root .sp-pad').forEach(el => el.classList.toggle('sp-narrow', narrow));
    const pnl = document.querySelector('#modal-root .modal-panel');
    if (pnl) pnl.classList.toggle('sp-pad-open', !!(this.sel.hireSell && this.sel.hireSell.pad));
  },
  /* 2026-12-28: the keypad is now a small right-docked calculator window floating over the sell modal
     (the exchange sell form stays rendered underneath — only the pad layer is added/removed here) */
  syncPadLayer() {
    const root = document.getElementById('modal-root');
    const back = root && root.querySelector('.modal-back');
    if (!back) return;
    const panel = root.querySelector('.modal-panel');
    const s = this.sel.hireSell;
    const want = !!(s && s.pad && panel && panel.dataset.modal === 'hire');
    const cur = back.querySelector('#sp-pad-layer');
    if (!want) { if (cur) cur.remove(); return; }
    const narrow = this.sellNarrow();
    if (cur) cur.outerHTML = this.sellPadHTML(narrow);
    else back.insertAdjacentHTML('beforeend', this.sellPadHTML(narrow));
  },
  onResize() {
    if (this.cur === 'lobby' && this.fitMissionTracker) this.fitMissionTracker();
    const s = this.sel.hireSell; if (!s) return;
    const panel = document.querySelector('#modal-root .modal-panel');
    if (!panel || panel.dataset.modal !== 'hire') return;
    const was = !!document.querySelector('#modal-root .sp-narrow');
    if (this.sellNarrow() !== was) this.renderHireModal(true);
    else if (s.pad) this.sellPadSync();
  },
  hireSellOpenPad() {
    if (this.guestGate()) return;
    const s = this.sel.hireSell; if (!s) return;
    SFX.click();
    s.pad = true; s.padNote = ''; s.padFresh = true;
    s.padRaw = String(exClampPrice(s.price || s.rec || EX_LIST_MIN));
    this.renderHireModal(true);
  },
  hireSellPadCancel() {
    const s = this.sel.hireSell; if (!s || !s.pad) return;
    SFX.back();
    s.pad = false; s.padRaw = ''; s.padNote = ''; s.padFresh = false;
    this.renderHireModal(true);
  },
  hireSellPadVal(s) { const raw = s && s.padRaw != null ? String(s.padRaw) : ''; return raw === '' ? 0 : (parseInt(raw, 10) || 0); },
  hireSellPadKey(k) {
    if (this.guestGate()) return;
    const s = this.sel.hireSell; if (!s || !s.pad) return;
    SFX.click();
    let raw = s.padRaw == null ? '' : String(s.padRaw);
    const cur = this.hireSellPadVal(s);
    const fresh = !!s.padFresh;
    if (k === 'back') { raw = raw.slice(0, -1); s.padNote = ''; s.padFresh = false; }
    else if (k === 'clear') { raw = ''; s.padNote = ''; s.padFresh = false; }
    else if (k === '00') {
      if (fresh) { raw = ''; s.padNote = ''; }
      s.padFresh = false;
      if (raw !== '' && raw !== '0') {
        const next = raw + '00';
        if (next.length <= 8) { raw = next; s.padNote = ''; }
        else s.padNote = `최대 ${fmt(EX_LIST_MAX)} G까지 입력할 수 있습니다`;
      }
    } else if (/^[0-9]$/.test(k)) {
      if (fresh) { raw = ''; s.padNote = ''; }
      s.padFresh = false;
      const base = raw === '0' ? '' : raw;
      const next = base + k;
      if (next.length <= 8) { raw = next; s.padNote = ''; }
      else s.padNote = `최대 ${fmt(EX_LIST_MAX)} G까지 입력할 수 있습니다`;
    } else if (k === 'add1k' || k === 'add10k' || k === 'add100k') {
      s.padFresh = false;
      const add = k === 'add1k' ? 1000 : (k === 'add10k' ? 10000 : 100000);
      let v = cur + add;
      if (v > EX_LIST_MAX) { v = EX_LIST_MAX; s.padNote = `최대 ${fmt(EX_LIST_MAX)} G로 조정했습니다`; }
      else s.padNote = '';
      raw = String(v);
    }
    s.padRaw = raw;
    this.sellPadSync();
  },
  hireSellPadApply() {
    if (this.guestGate()) return;
    const s = this.sel.hireSell; if (!s || !s.pad) return;
    const n = this.hireSellPadVal(s);
    let v = n, note = s.padNote || '';
    if (n < EX_LIST_MIN) { v = EX_LIST_MIN; note = `최소 ${fmt(EX_LIST_MIN)} G로 조정했습니다`; }
    else if (n > EX_LIST_MAX) { v = EX_LIST_MAX; note = `최대 ${fmt(EX_LIST_MAX)} G로 조정했습니다`; }
    if (typeof SFX.enhance === 'function') SFX.enhance(); else SFX.click();
    s.price = v; s.raw = String(v); s.lastValid = v; s.note = note;
    s.pad = false; s.padRaw = ''; s.padNote = ''; s.padFresh = false;
    this.renderHireModal(true);
  },
  sellPadSync() {
    const s = this.sel.hireSell; if (!s || !s.pad) return;
    const root = document.getElementById('modal-root'); if (!root) return;
    const pad = root.querySelector('#sp-pad'); if (!pad) return;
    const n = this.hireSellPadVal(s);
    const price = exClampPrice(n);
    const fee = exListFee(price), chance = exSaleChance(s.mv, price);
    const fee10 = s.tab === 'gear' ? exGearSaleFee(price) : exHireFee(price), net10 = price - fee10;
    const setTxt = (id, txt) => { const el = pad.querySelector('#' + id); if (el) el.textContent = txt; };
    setTxt('sp-pad-val', fmt(n));
    setTxt('sp-pad-fee', fmt(fee) + ' G');
    setTxt('sp-pad-net', fmt(net10) + ' G');
    setTxt('sp-pad-chance', Math.round(chance * 100) + '%');
    const msg = pad.querySelector('#sp-pad-msg');
    if (msg) {
      if (s.padNote) { msg.textContent = s.padNote; msg.className = 'sp-pad-msg warn'; }
      else if (n < EX_LIST_MIN) { msg.textContent = `최소 ${fmt(EX_LIST_MIN)} G부터 등록할 수 있습니다 · 적용 시 ${fmt(EX_LIST_MIN)} G로 조정`; msg.className = 'sp-pad-msg warn'; }
      else { msg.textContent = `범위 ${fmt(EX_LIST_MIN)} G ~ ${fmt(EX_LIST_MAX)} G`; msg.className = 'sp-pad-msg'; }
    }
  },
  /* desktop test convenience: 0~9 · Backspace · Delete · Enter · Escape while the keypad is open */
  onPadKey(e) {
    const s = this.sel.hireSell;
    if (!s || !s.pad) return false;
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    const k = e.key;
    if (k === 'Escape') { e.preventDefault(); this.hireSellPadCancel(); return true; }
    if (k === 'Enter') { e.preventDefault(); this.hireSellPadApply(); return true; }
    if (k === 'Backspace') { e.preventDefault(); this.hireSellPadKey('back'); return true; }
    if (k === 'Delete') { e.preventDefault(); this.hireSellPadKey('clear'); return true; }
    if (/^[0-9]$/.test(k)) { e.preventDefault(); this.hireSellPadKey(k); return true; }
    return false;
  },
  /* validate a raw price string → { ok, clamped, why, msg } (100 G ~ 99,999,999 G integer) */
  sellParse(raw) {
    const t = String(raw == null ? '' : raw).trim();
    if (t === '') return { ok:false, clamped:null, why:'empty', msg:'가격을 입력하세요' };
    const n = Number(t);
    if (!isFinite(n)) return { ok:false, clamped:null, why:'nan', msg:'숫자만 입력할 수 있습니다' };
    if (!Number.isInteger(n)) {
      const v = exClampPrice(n);
      return { ok:false, clamped:v, why:'dec', msg:`소수점 없이 정수로 입력하세요 (${fmt(v)} G)` };
    }
    if (n < EX_LIST_MIN) return { ok:false, clamped:EX_LIST_MIN, why:'low', msg:`최소 ${fmt(EX_LIST_MIN)} G부터 등록할 수 있습니다` };
    if (n > EX_LIST_MAX) return { ok:false, clamped:EX_LIST_MAX, why:'high', msg:`최대 ${fmt(EX_LIST_MAX)} G까지 등록할 수 있습니다` };
    return { ok:true, clamped:n, why:'', msg:'' };
  },
  /* preview value shown in the fee/net/chance box even while the raw input is out of range */
  sellPreview(s) {
    const r = this.sellParse(s.raw);
    const price = r.ok ? r.clamped : (r.clamped != null ? r.clamped : (s.lastValid || s.rec));
    return { r, price };
  },
  onSellPriceInput(v) {
    const s = this.sel.hireSell; if (!s) return;
    s.raw = String(v); s.note = '';
    const r = this.sellParse(s.raw);
    if (r.ok) { s.price = r.clamped; s.lastValid = r.clamped; }
    this.sellPriceSync();
  },
  /* on blur: snap out-of-range / decimal / empty input to the clamped (or last valid) value and say so */
  onSellPriceBlur() {
    const s = this.sel.hireSell; if (!s) return;
    const r = this.sellParse(s.raw);
    if (r.ok) { s.note = ''; s.price = r.clamped; s.lastValid = r.clamped; this.sellPriceSync(); return; }
    const v = r.clamped != null ? r.clamped : (s.lastValid || s.rec);
    s.raw = String(v); s.price = v; s.lastValid = v;
    if (r.why === 'low') s.note = `최소 ${fmt(EX_LIST_MIN)} G로 조정했습니다`;
    else if (r.why === 'high') s.note = `최대 ${fmt(EX_LIST_MAX)} G로 조정했습니다`;
    else if (r.why === 'dec') s.note = `정수 ${fmt(v)} G로 조정했습니다`;
    else s.note = `이전 가격 ${fmt(v)} G로 되돌렸습니다`;
    const inp = document.getElementById('sell-price-input'); if (inp) inp.textContent = fmt(v);
    this.sellPriceSync();
  },
  /* update fee / net / chance / inline notice / submit state in place (keeps input focus & keyboard) */
  sellPriceSync() {
    const s = this.sel.hireSell; if (!s) return;
    const panel = document.querySelector('#modal-root .modal-panel'); if (!panel) return;
    const { r, price } = this.sellPreview(s);
    const fee = exListFee(price), chance = exSaleChance(s.mv, price);
    const fee10 = s.tab === 'gear' ? exGearSaleFee(price) : exHireFee(price), net10 = price - fee10;
    const setTxt = (id, txt) => { const el = panel.querySelector('#' + id); if (el) el.textContent = txt; };
    setTxt('sp-fee', fmt(fee) + ' G');
    setTxt('sp-net', fmt(net10) + ' G');
    setTxt('sp-fee10', fmt(fee10) + ' G');
    setTxt('sp-chance', Math.round(chance * 100) + '%');
    const msgEl = panel.querySelector('#sell-price-msg');
    if (msgEl) {
      if (!r.ok) { msgEl.textContent = r.msg; msgEl.className = 'sp-msg bad'; }
      else if (s.note) { msgEl.textContent = s.note; msgEl.className = 'sp-msg warn'; }
      else { msgEl.textContent = `범위 ${fmt(EX_LIST_MIN)} G ~ ${fmt(EX_LIST_MAX)} G · 정수 입력`; msgEl.className = 'sp-msg'; }
    }
    const wrap = panel.querySelector('#sp-input-wrap'); if (wrap) wrap.classList.toggle('bad', !r.ok);
    const disp = panel.querySelector('#sell-price-input'); if (disp) disp.textContent = fmt(price);
    panel.querySelectorAll('.sp-quick .sell-pct').forEach(b => b.classList.toggle('on', r.ok && r.clamped === (+b.dataset.val)));
    const gate = this.sellGate(s), afford = State.profile.gold >= fee;
    const sub = panel.querySelector('#sp-submit');
    if (sub) {
      sub.disabled = !(r.ok && gate.ok && afford);
      const sfee = sub.querySelector('#sp-sub-fee'); if (sfee) sfee.textContent = fmt(fee) + ' G';
    }
    const warn = panel.querySelector('#sp-warn');
    if (warn) warn.textContent = !gate.ok ? gate.msg : (!afford ? `골드가 부족합니다 · 수수료 ${fmt(fee)} G` : '');
  },
  /* 등록하기 — list the exact price in the input (blocked while invalid / NPC / already listed) */
  async hireSellRegister() {
    if (this.guestGate()) return;
    const s = this.sel.hireSell; if (!s) return;
    /* 2026-12-31 핫픽스: 요청 중 등록 버튼 연타 방지 — 겹친 클릭은 무시(토스트 4개 쌓임 방지) */
    if (this._hireSellBusy) return;
    this._hireSellBusy = true;
    const subBtn = document.getElementById('sp-submit');
    if (subBtn) subBtn.disabled = true;
    try {
      const gate = this.sellGate(s);
      if (!gate.ok) { SFX.back(); this.sellPriceSync(); this.toast(gate.msg, 'bad'); return; }
      const r = this.sellParse(s.raw);
      if (!r.ok) {
        SFX.back(); this.sellPriceSync(); this.toast(r.msg || '가격을 확인하세요', 'bad'); return;
      }
      const price = r.clamped;
      const fee = exListFee(price);
      const srv = !!(State.exServerMode && State.exServerMode());
      if (!srv && State.profile.gold < fee) { SFX.back(); this.toast(`등록 수수료 부족 · 필요 ${fmt(fee)} G`, 'bad'); return; }
      const res = srv
        ? (s.tab === 'gear' ? await State.serverListGear(s.uid, price) : await State.serverListMainHero(price))
        : (s.tab === 'gear' ? State.listGearForSale(s.uid, price) : State.listMercForSale(0, price));
      if (!res.ok) {
        SFX.back();
        /* 2026-12-31 핫픽스: 서버 닉네임 중복(EC409)이면 토스트 + 닉네임 재입력 모달 */
        if (res.dup) { this.onNicknameDuplicate('hire'); return; }
        this.toast(res.msg || '등록할 수 없습니다', 'bad');
        return;
      }
      const isGear = s.tab === 'gear';
      SFX.coin();
      const sp = (res.listing && res.listing.price) || res.price || price;
      this.toast(isGear
        ? `${res.name} 판매 등록 완료 · ${fmt(sp)} G · 등록 수수료 ${fmt(res.fee)} G 선납 · 판매 시 10% 수수료 차감 · 실수령 ${fmt(exGearSalePayout(sp))} G`
        : `${res.name} 고용 등록 완료 · 3일간 무제한 고용 · 고용비 ${fmt(sp)} G · 등록 수수료 ${fmt(res.fee)} G 선납 · 고용 1회 24시간 · 고용 시 수수료 10% 제외 실수령액(${fmt(exHirePayout(sp))} G)이 우편함으로 즉시 발송됩니다`, 'good');
      this.sel.hireConfirm = null; this.sel.hireSell = null; this.sel.exPop = null;
      /* 방금 등록한 매물이 보이도록 해당 대분류 · 구매 탭 1페이지(최신순 · 필터 초기화)로 전환 */
      this.sel.exKind = isGear ? 'gear' : 'hero';
      this.sel.exMode = 'buy'; this.sel.exClass = 'all'; this.sel.exSlot = 'all'; this.sel.exGrade = 'all'; this.sel.exSearch = ''; this.sel.exSort = 'recent';
      this.sel.exPage = 1;
      this.sel.hireSel = 0;
      HUD.sync(); this.renderHireModal(true);
    } finally {
      this._hireSellBusy = false;
      /* 실패로 판매 화면이 그대로 남아 있으면 미리보기 기준으로 버튼 상태 복원 */
      try { if (this.sel.hireSell) this.sellPriceSync(); } catch (e) {}
    }
  },
  /* 2026-12-31 012 — 캐릭터(메인) 등록 취소는 3시간 재등록 쿨타임 안내 확인 팝업을 먼저 띄운다.
     장비 매물은 쿨타임 대상이 아니므로 기존처럼 즉시 취소한다. */
  cancelListing(id) {
    if (this.guestGate()) return;
    const ex = State.ensureExchange();
    const L = (ex.mine || []).find(l => l && l.id === id);
    const isHeroMain = L && State.exListingKind(L) !== 'gear';
    if (isHeroMain) { this.openCancelHeroConfirm(id, L); return; }
    const p = this.cancelListingNow(id); if (p && p.catch) p.catch(() => {});
  },
  openCancelHeroConfirm(id, L) {
    SFX.click();
    const name = escAttr(L ? State.listingName(L) : '캐릭터');
    this.openModal(`
      <div class="modal-top"><h3>캐릭터 등록 취소</h3><button class="modal-close" onclick="UI.cancelHeroCancelBack()" aria-label="닫기">${ICON.close}</button></div>
      <div class="modal-body">
        <p class="dlg-msg hd-cancel-warn"><b class="gold">${name}</b> 등록을 취소하면 <b>3시간 동안</b> 캐릭터를 다시 등록할 수 없습니다.<br>그래도 취소할까요?</p>
        <div class="dlg-act">
          <button class="btn btn-iron btn-m hd-cancel-back" onclick="UI.cancelHeroCancelBack()">돌아가기</button>
          <button class="btn btn-ember btn-m danger hd-cancel-ok" onclick="UI.cancelHeroConfirmYes('${id}')">취소하기</button>
        </div>
      </div>`, false, 'confirm');
  },
  cancelHeroCancelBack() { SFX.back(); this.renderHireModal(true); },
  async cancelHeroConfirmYes(id) {
    if (this._cancelBusy) return;
    this._cancelBusy = true;
    const ok = document.querySelector('#modal-root .hd-cancel-ok'); if (ok) ok.disabled = true;
    try { await this.cancelListingNow(id); } finally { this._cancelBusy = false; }
  },
  async cancelListingNow(id) {
    if (this.guestGate()) return;
    const r = (State.exServerMode && State.exServerMode()) ? await State.serverCancelListing(id) : State.cancelListing(id);
    if (!r || !r.ok) { SFX.back(); this.toast((r && r.msg) || '취소할 수 없습니다', 'bad'); this.renderHireModal(true); return; }
    SFX.click();
    if (r.kind === 'gear') this.toast(`${r.name} 등록 취소 · 가방으로 복귀`, 'good');
    else if (r.main) this.toast(r.kept ? `${r.name} 등록 취소 · 3시간 동안 재등록할 수 없습니다 · 미수령 고용비 ${fmt(r.unclaimed)} G는 보존됩니다` : `${r.name} 등록 취소 · 3시간 동안 재등록할 수 없습니다`, 'good');
    else this.toast(`${r.name} 등록 취소 · ${r.slot + 1}번 슬롯 복귀`, 'good');
    HUD.sync(); this.renderHireModal(true);
  },
  /* [내 매물] 고용비 수령하기 — 미수령 실수령액(수수료 10% 차감 후 90%)을 골드로 입금 */
  async claimHireEarnings(id) {
    if (this.guestGate()) return;
    const r = (State.exServerMode && State.exServerMode()) ? await State.serverClaimHireEarnings(id) : State.claimHireEarnings(id);
    if (!r.ok) { SFX.back(); this.toast(r.msg || '수령할 고용비가 없습니다', 'bad'); this.renderHireModal(true); return; }
    SFX.coin();
    this.toast(`고용비 수령 완료 · +${fmt(r.gold)} G (수수료 10% 차감 후 실수령 · 누적 고용 ${fmt(r.hireCount)}회 · 총 ${fmt(r.totalEarned)} G)`, 'good');
    HUD.sync(); this.renderHireModal(true);
  },
  dismissListingRecord(id) {
    if (this.guestGate()) return;
    const r = (State.exServerMode && State.exServerMode()) ? State.serverRemoveRecord(id) : State.removeListingRecord(id);
    if (!r.ok) { SFX.back(); this.toast(r.msg || '기록을 삭제할 수 없습니다', 'bad'); return; }
    SFX.click(); this.toast('매물 기록을 삭제했습니다', 'good');
    this.sel.exPop = null;
    this.sel.hireSel = clamp(this.sel.hireSel | 0, 0, Math.max(0, this.exView(State.world.exchange).length - 1));
    this.renderHireModal(true);
  },
  /* ---- 2026-12-28: 24시간 고용 만료 알림·화면 갱신 헬퍼 ---- */
  drainHireExpiredToasts() {
    const q = State._hireExpiredQueue;
    if (!q || !q.length) return 0;
    State._hireExpiredQueue = [];
    q.forEach(g => this.toast(`고용 기간(24시간)이 만료되어 ${g.name} 용병이 떠났습니다`, 'bad'));
    return q.length;
  },
  refreshAfterHireExpiry() {
    const cur = this.cur;
    if (cur === 'lobby') renderLobby();
    else if (cur === 'inventory') {
      if (!State.party[clamp(this.sel.invHero | 0, 0, 2)]) { const occ = State.activeHeroes(); this.sel.invHero = occ.length ? occ[0] : 0; }
      if (this.sel.invSel != null && !State.findItem(this.sel.invSel)) this.sel.invSel = null;
      renderInventory();
    } else if (cur === 'forge') {
      if (this.sel.forgeSel != null && !State.findItem(this.sel.forgeSel)) this.sel.forgeSel = null;
      renderForge();
    } else if (cur === 'map') renderMap();
    else if (cur === 'shop') renderShop();
    else if (cur === 'traits') renderTraits();
    HUD.sync(); syncStatPtsBadges();
    const root = document.getElementById('modal-root');
    if (root && root.classList.contains('open')) {
      const panel = root.querySelector('.modal-panel');
      const modal = panel && panel.dataset.modal;
      if (modal === 'hero') this.renderHeroesModal(true);
      else if (modal === 'confirm') this.closeModal();
    }
  },
  /* 거래소 모달이 열려 있는 동안 + 전 화면 1초 틱:
     · 24시간 고용 만료 감지 → 자동 해제 + 토스트 + 화면 리프레시 (모든 화면)
     · 남은 고용 시간([data-hire-exp]) 실시간 갱신
     · 거래소 모달 열림 중 매물 등록 남은 기간 갱신 · 만료 순간 자동 전환 */
  onExchangeTick() {
    if (typeof ECSession !== 'undefined' && ECSession && ECSession.blocked) return;   /* 다중 접속 차단: 1초 틱 정지 */
    const gone = State.expireHiredSnapshots ? State.expireHiredSnapshots() : [];
    if (gone.length || (State._hireExpiredQueue && State._hireExpiredQueue.length)) {
      this.drainHireExpiredToasts();
      this.refreshAfterHireExpiry();
    }
    document.querySelectorAll('[data-hire-exp]').forEach(el => {
      const exp = Number(el.dataset.hireExp || 0);
      if (exp > 0) el.textContent = fmtHireRemain(exp);
    });
    const root = document.getElementById('modal-root');
    if (!root || !root.classList.contains('open')) return;
    const panel = root.querySelector('.modal-panel');
    if (!panel || panel.dataset.modal !== 'hire' || this.sel.hireTab !== 1) return;
    const ex = State.world && State.world.exchange; if (!ex) return;
    /* 2026-12-31 핫픽스: 거래소 탭이 열려 있는 동안 8초마다 실서버 최신 매물 자동 재조회 (실패 직후 재시도 폭주는 es.at 8초 간격으로 제한) */
    if (!this.sel.hireSell && State.exServerMode && State.exServerMode()) {
      const es = State.exServerState();
      if (!es.loading && (Date.now() - (es.at || 0)) > 8000) this.kickExServer(false);
    }
    const activeCount = () => (ex.mine || []).filter(l => State.isMainListing(l) && (l.status || 'active') === 'active').length;
    const beforeActive = activeCount();
    const ch = State.refreshExchangeListings();
    if (ch.expired.length || beforeActive !== activeCount()) { this.renderHireModal(true); return; }
    /* 2026-12-29 상세 팝업(#ex-pop-layer)도 .modal-panel 밖 형제라 root 전체에서 갱신 */
    root.querySelectorAll('[data-exp]').forEach(el => {
      const exp = Number(el.dataset.exp || 0);
      if (exp > 0) el.textContent = el.dataset.long === '1' ? fmtExRemain(exp) : fmtExRemainShort(exp);
    });
  },
  renderHireModal(quiet, scope) {
    let tab = this.sel.hireTab;
    if (tab === 1 && typeof isGuestBlocked === 'function' && isGuestBlocked()) { tab = 0; this.sel.hireTab = 0; }   /* 게스트: 거래소 탭 렌더 차단 */
    const tv = State.ensureTavern(), ex = State.ensureExchange();
    /* 2026-12-31 핫픽스: 실패(error) 직후 !loaded 조건으로 즉시 재시도를 반복하던 무한 루프 방지 — 첫 로드는 에러가 없을 때만, 재시도는 8초 경과 후 */
    if (tab === 1 && State.exServerMode && State.exServerMode()) { const es = State.exServerState(); if (!es.loading && ((!es.loaded && !es.error) || (Date.now() - (es.at || 0)) > 8000)) setTimeout(() => this.kickExServer(false), 0); }
    const title = tab === 0 ? '고용소' : '거래소';
    const len = tab === 0 ? tv.list.length : 0;
    const sel = clamp(this.sel.hireSel | 0, 0, Math.max(0, len - 1));
    this.sel.hireSel = sel;
    const detailFor = () => (tv.list[sel] ? this.hireDetailHTML(tv.list[sel], 'npc') : `<div class="hd-empty">${ICON.plus}<span>목록이 비었습니다 — 갱신하세요</span></div>`);
    const root = document.getElementById('modal-root');
    const panel = root.querySelector('.modal-panel');
    if (root.classList.contains('open') && panel && panel.dataset.modal === 'hire') {
      const h3 = panel.querySelector('.hire-h3'); if (h3) h3.textContent = title;
      panel.querySelectorAll('.hire-tab').forEach((b, k) => b.classList.toggle('on', k === tab));
      const gold = panel.querySelector('.hire-gold b'); if (gold) gold.textContent = fmt(State.profile.gold);
      const body = panel.querySelector('.hire-body');
      if (scope === 'detail' && tab === 0 && body && body.querySelector('.hire-detail')) {
        panel.querySelectorAll('.hire-row').forEach((r, k) => r.classList.toggle('on', k === sel));
        body.querySelector('.hire-detail').innerHTML = detailFor();
        return;
      }
      if (body) { body.innerHTML = (tab === 0 ? (this.sel.hireSell ? this.hireSellHTML() : this.hireNpcHTML(tv)) : this.hireExHTML(ex)); this.syncPadLayer(); this.sellLayout(); this.syncExPopLayer(); return; }
    }
    const head = `
      <div class="modal-top hire-top">
        <h3 class="hire-h3">${title}</h3>
        <div class="hire-tabs">
          <button class="hire-tab tab ${tab === 0 ? 'on' : ''}" onclick="UI.hireSubTab(0)"><b>고용소</b></button>
          <button class="hire-tab tab ${tab === 1 ? 'on' : ''}" onclick="UI.hireSubTab(1)"><b>거래소</b></button>
        </div>
        <span class="hire-gold"><i class="ci ci-coin"></i><b>${fmt(State.profile.gold)}</b></span>
        <button class="modal-close" onclick="UI.closeModal()">${ICON.close}</button>
      </div>`;
    const body = (tab === 0 ? (this.sel.hireSell ? this.hireSellHTML() : this.hireNpcHTML(tv)) : this.hireExHTML(ex));
    this.openModal(`${head}<div class="modal-body hire-body">${body}</div>`, !!quiet, 'hire');
    this.syncPadLayer();
    this.sellLayout();
    this.syncExPopLayer();
  },
  hireNpcHTML(tv) {
    const list = tv.list;
    const i = clamp(this.sel.hireSel | 0, 0, Math.max(0, list.length - 1));
    this.sel.hireSel = i;
    const rows = list.map((c, k) => {
      const C = CLASSES[c.cls]; const P = specPrimary(c.cls, c.lvl, c.mul);
      return `<button class="hire-row ${k === i ? 'on' : ''}" onclick="UI.hirePick(${k})">
        <span class="hr-port"><img src="assets/${C.img}.webp" alt=""></span>
        <span class="hr-main"><span class="hr-name">${c.name}</span><span class="hr-sub">${C.name} · Lv.${c.lvl} · 종합 ${sumPrimary(P)}</span></span>
        <span class="hr-price">${fmtShort(c.price)}<i>G</i></span></button>`;
    }).join('');
    const fee = State.tavernRefreshCost();
    const detail = list.length ? this.hireDetailHTML(list[i], 'npc') : `<div class="hd-empty">${ICON.plus}<span>목록이 비었습니다 — 갱신하세요</span></div>`;
    return `<div class="hire-cols">
      <div class="hire-list">
        <div class="hire-list-head"><span>Lv.${tv.lvl} 용병</span><em>${list.length} / 5</em></div>
        <div class="hire-rows">${rows}</div>
        <button class="btn btn-iron btn-s hire-refresh" onclick="UI.refreshTavern()"><span>목록 갱신</span><em><i class="ci ci-coin"></i>${fmt(fee)} G</em></button>
      </div>
      <div class="hire-detail">${detail}</div></div>`;
  },
  /* 2027-01-02 ① 정석 리스트형 거래소 — 좌측 분류 레일 · 상단 대분류(영웅/장비) + 서브 탭(구매/판매 등록/내 거래) + 검색·정렬·등급 드롭다운 */
  hireExHTML(ex) {
    const sel = this.sel;
    const kind = sel.exKind === 'gear' ? 'gear' : 'hero';
    const isGear = kind === 'gear';
    const mode = this.exMode();
    const heroN = this.exView(ex).length, gearN = this.exGearView(ex).length;
    const mineN = (ex.mine || []).filter(l => l && State.exListingKind(l) === kind).length;
    const srv = State.exServerMode && State.exServerMode() ? State.exServerState() : null;

    const top = `<div class="ex-top">
        <div class="ex-kinds" role="tablist" aria-label="거래 종류">
          <button type="button" class="ex-kind ex-kind-hero${kind === 'hero' ? ' on' : ''}" data-kind="hero" role="tab" aria-selected="${kind === 'hero' ? 'true' : 'false'}" onclick="UI.exSetKind('hero')">영웅 거래 <em>${heroN}</em></button>
          <button type="button" class="ex-kind ex-kind-gear${kind === 'gear' ? ' on' : ''}" data-kind="gear" role="tab" aria-selected="${kind === 'gear' ? 'true' : 'false'}" onclick="UI.exSetKind('gear')">장비 거래 <em>${gearN}</em></button>
        </div>
        <span class="ex-top-note">자유 가격 · 등록 5% · 수령 10%</span>
        ${srv ? `<button type="button" class="ex-rebtn${srv.loading ? ' on' : ''}" onclick="UI.exRefresh()" aria-label="거래소 새로고침" title="새로고침"><span class="ex-rebtn-i" aria-hidden="true">↻</span><span class="ex-rebtn-t">새로고침</span></button>` : ''}
      </div>`;

    const modebar = `<div class="ex-modebar">
        <div class="ex-modes" role="tablist" aria-label="거래 메뉴">
          <button type="button" class="ex-mode ex-mode-buy${mode === 'buy' ? ' on' : ''}" data-mode="buy" role="tab" aria-selected="${mode === 'buy' ? 'true' : 'false'}" onclick="UI.exSetMode('buy')">구매</button>
          <button type="button" class="ex-mode ex-mode-sell${mode === 'sell' ? ' on' : ''}" data-mode="sell" role="tab" aria-selected="${mode === 'sell' ? 'true' : 'false'}" onclick="UI.exSetMode('sell')">판매 등록</button>
          <button type="button" class="ex-mode ex-mode-mine${mode === 'mine' ? ' on' : ''}" data-mode="mine" role="tab" aria-selected="${mode === 'mine' ? 'true' : 'false'}" onclick="UI.exSetMode('mine')">내 거래 <em>${mineN}</em></button>
        </div>
        ${mode === 'sell' ? '' : this.exToolsHTML(kind)}
      </div>`;

    if (mode === 'sell') return `<div class="ex-wrap ex-selling">${top}${modebar}${this.hireSellHTML()}</div>`;

    return `<div class="ex-wrap">
      ${top}
      ${modebar}
      <div class="ex-main">
        <aside class="ex-rail" id="ex-rail" aria-label="${isGear ? '부위 분류' : '직업 분류'}">${this.exRailInnerHTML(kind, ex)}</aside>
        <div class="ex-list" id="ex-list">${this.exListInnerHTML(kind, ex)}</div>
      </div>
    </div>`;
  },
  exToolsHTML(kind) {
    const sel = this.sel; const isGear = kind === 'gear';
    const sortCur = sel.exSort || 'priceAsc';
    const sortBtns = this.exSortOptions(kind).map(o =>
      `<button type="button" class="ex-chip ex-sort${sortCur === o.key ? ' on' : ''}" data-sort="${o.key}" onclick="UI.exSetSort('${o.key}')">${o.label}</button>`).join('');
    const gradeSel = isGear ? `<select class="ex-grade-sel" id="ex-grade-sel" aria-label="등급 필터" onchange="UI.exSetGrade(this.value)">
        ${[['all', '전체 등급'], ['3', '영웅'], ['4', '전설'], ['5', '신화']].map(([k, lb]) => `<option value="${k}"${String(sel.exGrade || 'all') === k ? ' selected' : ''}>${lb}</option>`).join('')}
      </select>` : '';
    return `<div class="ex-tools">
        <span class="ex-search"><svg class="ex-search-ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M15.4 15.4 21 21" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg><input id="ex-search-in" class="ex-search-in" type="text" inputmode="search" enterkeyhint="search" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="24" placeholder="${isGear ? '아이템 · 등급 · 부위 검색' : '캐릭터 · 직업 검색'}" value="${escAttr(sel.exSearch || '')}" oninput="UI.exSearchInput(this.value)" onkeydown="if(event.key==='Enter')this.blur()"><button type="button" class="ex-search-clear" onclick="UI.exSearchClear()" aria-label="검색어 지우기">${ICON.close}</button></span>
        <div class="ex-sorts" role="group" aria-label="정렬">${sortBtns}</div>
        ${gradeSel}
      </div>`;
  },
  exListInnerHTML(kind, ex) {
    const sel = this.sel; const isGear = kind === 'gear'; const mode = this.exMode();
    const pi = this.exPageInfo(kind, ex);
    const pop = sel.exPop;
    const isOn = (v) => !!(pop && pop.id === v.L.id && pop.kind === v.kind);
    const srv = State.exServerMode && State.exServerMode() ? State.exServerState() : null;
    let emptyHtml;
    if (srv && !srv.loaded) {
      emptyHtml = srv.error
        ? `<div class="ex-empty ex-connecting bad">${ICON.plus}<span>거래소 서버에 연결할 수 없습니다 · 잠시 후 다시 시도해 주세요</span></div>`
        : `<div class="ex-empty ex-connecting">${ICON.plus}<span>거래소 서버에 연결 중입니다</span></div>`;
    } else {
      const mineMode = mode === 'mine';
      const what = isGear ? '장비 매물' : '용병 매물';
      const txt = pi.total === 0
        ? (mineMode ? '등록한 매물이 없습니다' : '등록된 매물이 없습니다')
        : (mineMode ? '조건에 맞는 내 매물이 없습니다' : `조건에 맞는 ${what}이 없습니다`);
      emptyHtml = `<div class="ex-empty">${ICON.plus}<span>${txt}</span></div>`;
    }
    const rows = pi.rows.map(v => this.exRowHTML(v, kind, isOn(v))).join('') || emptyHtml;
    const lhead = isGear
      ? `<span class="lh-main">아이템 · 등급 · 부위</span><span class="lh-stats">옵션</span><span class="lh-cp">전투력</span><span class="lh-price">가격</span><span class="lh-act"></span>`
      : `<span class="lh-main">캐릭터 · 직업 · Lv</span><span class="lh-stats">주요 스탯</span><span class="lh-cp">CP</span><span class="lh-price">고용가</span><span class="lh-act"></span>`;
    return `<div class="ex-lhead" data-kind="${kind}">${lhead}</div>
      <div class="ex-rows" data-kind="${kind}">${rows}</div>
      <div class="ex-pager">
        <button type="button" class="ex-pg-btn ex-prev" onclick="UI.exPage(-1)" ${pi.page <= 1 ? 'disabled' : ''} aria-label="이전 페이지">‹ 이전</button>
        <span class="ex-pg-info">${pi.page} / ${pi.pages}</span>
        <button type="button" class="ex-pg-btn ex-next" onclick="UI.exPage(1)" ${pi.page >= pi.pages ? 'disabled' : ''} aria-label="다음 페이지">다음 ›</button>
        <span class="ex-count"><b>${fmt(pi.total)}</b>건 · ${this.exSortLabel(kind)}</span>
        <span class="ex-foot-btns">
          <button type="button" class="btn btn-iron btn-s hire-sell-btn" onclick="UI.hireOpenSell('hero')">캐릭터 등록</button>
          <button type="button" class="btn btn-iron btn-s hire-sell-btn" onclick="UI.hireOpenSell('gear')">장비 등록</button>
        </span>
      </div>`;
  },
  /* 거래소 가로 1행 — 아이콘 · 이름/직업/등급 · 스탯 · CP · 가격 · 고용/구매 버튼 (판매자 열 없음) */
  exRowHTML(v, kind, on) {
    const L = v.L, isMine = v.kind === 'mine';
    const op = `UI.exOpen('${v.kind}', '${L.id}')`;
    const act = `<button type="button" class="btn ${isMine ? 'btn-iron' : 'btn-ember'} btn-s ex-act-btn" onclick="event.stopPropagation();${op}">${isMine ? '관리' : (kind === 'hero' ? '고용' : '구매')}</button>`;
    if (kind === 'hero') {
      const h = L.hero || {}; const C = CLASSES[h.cls] || { name: h.cls || '', img: 'hero_vanguard' };
      const lvl = isMine ? this.exHeroLvlOf(L) : (h.lvl || 1);
      const st = this.exHeroStatsOf(L) || {};
      const cp = this.exHeroCPOf(L);
      const stats = `<span class="ex-st" title="공격력"><i>공</i><b>${fmt(st.atk || 0)}</b></span>`
        + `<span class="ex-st" title="방어력"><i>방</i><b>${fmt(st.def || 0)}</b></span>`
        + `<span class="ex-st" title="생명력"><i>생</i><b>${fmt(st.hp || 0)}</b></span>`;
      const priceTxt = isMine ? fmt(L.price) : fmtShort(L.price);
      const status = L.status || 'active';
      const active = !isMine || (status === 'active' && Date.now() < Number(L.expiresAt || 0));
      const stTxt = active ? '고용 중' : (status === 'expired' ? '기간 만료' : '취소');
      const un = Math.max(0, L.unclaimedGold | 0);
      const right = (isMine && !active)
        ? `<em class="ex-remain hr-remain off">${stTxt}${un > 0 ? ` · ${fmt(un)} G` : ''}</em>`
        : `<em class="ex-remain hr-remain">등록 <b class="ex-remain-t" data-exp="${L.expiresAt || 0}">${fmtExRemainShort(L.expiresAt)}</b></em>`;
      const mainTag = isMine && State.isMainListing(L) ? ' · 주인공' : '';
      return `<div class="hire-row ex ex-hero${isMine ? ' mine' : ''}${active ? '' : ' archived'}${on ? ' on' : ''}" data-kind="${v.kind}" data-id="${L.id}" onclick="${op}">
        <span class="hr-port"><img src="assets/${C.img}.webp" alt=""></span>
        <span class="hr-main"><span class="hr-name">${escAttr(State.listingName(L))}${isMine ? '<em class="mine-badge">내 매물</em>' : ''}</span><span class="hr-sub">${escAttr(C.name)} · Lv.${lvl}${mainTag}</span></span>
        <span class="ex-stats">${stats}</span>
        <span class="ex-cp"><i>CP</i><b>${fmt(cp)}</b></span>
        <span class="hr-price"><span class="hr-p">${priceTxt}<i>G</i></span>${right}</span>
        ${act}
      </div>`;
    }
    const it = L.item || {}; const G = GRADES[it.grade] || { name: '' }; const sl = SLOT[it.slot] || { name: '', icon: 'ic_equip_sword' };
    const stats = STAT_KEYS.map(k => { const D = STAT_DEFS[k]; const val = this.exGearStatVal(it, k); return `<span class="ex-st" title="${D.name}"><i>${D.name.slice(0, 1)}</i><b${val ? '' : ' class="z"'}>${val ? fmt(val) : '-'}</b></span>`; }).join('');
    const cp = State.itemPower(it);
    const priceTxt = isMine ? fmt(L.price) : fmtShort(L.price);
    const remainTxt = Number(L.expiresAt) > Date.now() ? fmtExRemainShort(L.expiresAt) : '만료';
    return `<div class="hire-row ex ex-gear${isMine ? ' mine' : ''} gear g${it.grade}${on ? ' on' : ''}" data-kind="${v.kind}" data-id="${L.id}" onclick="${op}">
      <span class="hr-port gear g${it.grade}"><img src="assets/${sl.icon}.webp" alt=""></span>
      <span class="hr-main"><span class="hr-name">${escAttr(it.name || '')}${it.enh > 0 ? ` <em class="hr-enh">+${it.enh}</em>` : ''}${isMine ? '<em class="mine-badge">내 매물</em>' : ''}</span><span class="hr-sub">${G.name} ${sl.name} · Lv.${it.ilvl} · 옵션 합 ${fmt(this.exGearStatSum(it))}</span></span>
      <span class="ex-stats">${stats}</span>
      <span class="ex-cp"><i>CP</i><b>${fmt(cp)}</b></span>
      <span class="hr-price"><span class="hr-p">${priceTxt}<i>G</i></span><em class="ex-remain hr-remain">등록 <b class="ex-remain-t" data-exp="${L.expiresAt || 0}">${remainTxt}</b></em></span>
      ${act}
    </div>`;
  },
  hireDetailHTML(obj, kind) {
    const cf = this.sel.hireConfirm;
    const confirming = cf && (cf.kind === 'hire' || cf.kind === 'buy');
    const slotButtons = (price, opt) => {
      /* 2026-12-31 012(정정): 슬롯별 판정 — 같은 매물이 그 슬롯에 24시간 고용 기간 중이면
         그 슬롯 버튼만 비활성(“고용 중”), 빈 슬롯·다른 캐릭 슬롯은 그대로 사용 가능 */
      const listingId = opt && opt.listingId;
      const can = State.profile.gold >= price;
      const btn = (slot) => {
        const occ = State.party[slot];
        const sameHire = listingId ? this.hiredSameListingSlot(listingId, slot) : false;
        const label = sameHire ? `슬롯 ${slot + 1} · 고용 중` : (occ ? `슬롯 ${slot + 1} 교체` : `슬롯 ${slot + 1}에 고용`);
        const armed = confirming && cf.slot === slot;
        return `<button class="btn btn-ember btn-m hd-hire ${armed ? 'armed' : ''}" onclick="UI.hireTry(${slot})" ${(can && !sameHire) ? '' : 'disabled'}>
          <span>${label}</span><em>${sameHire ? '재고용 불가' : fmtShort(price) + ' G'}</em></button>`;
      };
      const sameSlots = [1, 2].filter(sl => listingId && this.hiredSameListingSlot(listingId, sl)).map(sl => sl + 1);
      return btn(1) + btn(2) + (sameSlots.length ? `<div class="hd-dup-note">슬롯 ${sameSlots.join('·')}에 이미 고용 중인 용병입니다 — 고용 기간(24시간)이 끝나기 전에는 재고용할 수 없습니다</div>` : '');
    };
    const confirmHtml = () => {
      if (!confirming) return '';
      const slot = cf.slot; const occ = State.party[slot];
      if (!occ) return '';
      const chk = State.canClearSlot(slot);
      const cls = CLASSES[occ.cls];
      const pts = STAT_KEYS.reduce((s, k) => s + ((State.profile.alloc[slot] || {})[k] || 0), 0);
      const msg = chk.ok
        ? `슬롯 ${slot + 1}의 <b class="gold">${occ.name}</b>(${cls ? cls.name : ''})를 교체합니다.${chk.gearCount ? ` 장착 장비 ${chk.gearCount}개는 가방으로 이동합니다.` : ''}${pts ? ` 스탯 포인트 ${pts}개는 반환됩니다.` : ''}`
        : chk.msg;
      return `<div class="hd-confirm ${chk.ok ? '' : 'bad'}">
        <div class="hdc-msg">${msg}</div>
        <div class="hdc-act">
          <button class="btn btn-iron btn-s" onclick="UI.hireConfirmNo()">취소</button>
          ${chk.ok ? `<button class="btn btn-ember btn-s danger" onclick="UI.hireConfirmYes()">교체 고용</button>` : ''}
        </div></div>`;
    };
    if (kind === 'npc') {
      const c = obj; const C = CLASSES[c.cls];
      const P = specPrimary(c.cls, c.lvl, c.mul); const tot = sumPrimary(P);
      const baseTot = Math.max(1, sumPrimary(specPrimary(c.cls, c.lvl, null)));
      const s = State.specStats(c, c.lvl, null);
      return `
        <div class="hd-head">
          <div class="hd-port"><img src="assets/${C.img}.webp" alt=""></div>
          <div class="hd-id"><div class="hd-name">${c.name}</div><div class="hd-title">${c.title}</div><div class="hd-sub">${C.name} · Lv.${c.lvl} · ${C.role}</div></div>
          <div class="hd-cp"><span>전투력</span><b>${fmt(s.cp)}</b></div>
        </div>
        <div class="hd-stats">${STAT_KEYS.map(k => `<div class="hds"><span>${STAT_DEFS[k].name}</span><b>${P[k]}</b></div>`).join('')}<div class="hds tot"><span>종합</span><b>${tot}</b></div></div>
        <div class="hd-skills" data-hero-lvl="${c.lvl}">${classSkillChipsHtml(C, c.lvl)}</div>
        <div class="hd-price-row"><span class="hp-label">고용 가격</span><b class="hp-val">${fmt(c.price)} G</b><em class="hp-ratio">기준 대비 ×${(tot / baseTot).toFixed(2)}</em></div>
        <div class="hd-actions">${slotButtons(c.price)}</div>${confirmHtml()}`;
    }
    if (kind === 'mine') {
      const L = obj;
      if (State.exListingKind(L) === 'gear') return this.gearListingDetailHTML(L);
      const h = L.hero; const C = CLASSES[h.cls];
      const lvl = Math.max(1, h.lvl || State.profile.level);
      const st = (L.stats && L.stats.cp) ? L.stats : State.specStats(h, lvl, L.items || null);
      const seller = escAttr(L.sellerName || State.nickname());
      const mainTag = State.isMainListing(L) ? ' · 주인공' : '';
      const status = L.status || 'active';
      const active = status === 'active' && Date.now() < Number(L.expiresAt || 0);
      /* 2026-12-31 012: 취소 3시간 재등록 쿨타임 남은 시간 표시 */
      const cancelCd = (!active && status === 'cancelled' && typeof State.heroCancelCooldown === 'function') ? State.heroCancelCooldown() : null;
      const statusTxt = active ? '고용 중' : (status === 'expired' ? '기간 만료' : (cancelCd ? `등록 취소 · 재등록 ${cancelCd.remainTxt} 후` : '등록 취소'));
      const statusCls = active ? 'on' : (status === 'expired' ? 'exp' : 'can');
      const unclaimed = Math.max(0, Math.floor(+L.unclaimedGold || 0));
      const hireCount = Math.max(0, L.hireCount | 0), totalEarned = Math.max(0, L.totalEarned | 0);
      const hireFeeTotal = Math.max(0, L.hireFeeTotal | 0);
      const mailedNet = Math.max(0, totalEarned - hireFeeTotal);   /* 010 이후 고용 수익은 수수료 10% 공제 후 우편함으로 자동 발송 */
      const unitFee = exHireFee(L.price), unitNet = exHirePayout(L.price);
      const remainTxt = active ? fmtExRemain(L.expiresAt) : (status === 'expired' ? '만료됨' : '취소됨');
      const total = (st.total != null) ? st.total : STAT_KEYS.reduce((a, k) => a + (st[k] || 0), 0);
      return `
        <div class="hd-head">
          <div class="hd-port"><img src="assets/${C.img}.webp" alt=""></div>
          <div class="hd-id"><div class="hd-name">${escAttr(State.listingName(L))} <em class="mine-badge">내 매물</em></div><div class="hd-title">${h.title}</div><div class="hd-sub">판매자 <b class="hd-seller">${seller}</b> · ${C.name} Lv.${lvl}${mainTag}</div></div>
          <div class="hd-cp"><span>전투력</span><b>${fmt(st.cp || 0)}</b></div>
        </div>
        <div class="hd-stats">${STAT_KEYS.map(k => `<div class="hds"><span>${STAT_DEFS[k].name}</span><b>${st[k]}</b></div>`).join('')}<div class="hds tot"><span>종합</span><b>${total}</b></div></div>
        <div class="hd-skills" data-hero-lvl="${lvl}">${classSkillChipsHtml(C, lvl)}</div>
        <div class="hd-earn">
          <div class="hd-earn-grid">
            <div class="he-cell span2"><span>등록 상태</span><b class="ex-status ${statusCls}">${statusTxt}</b></div>
            <div class="he-cell span4"><span>매물 등록 남은 기간</span><b class="ex-remain${active ? '' : ' off'}" data-exp="${active ? (L.expiresAt || 0) : 0}" data-long="1">${remainTxt}</b></div>
            <div class="he-cell span2"><span>누적 고용</span><b><em class="hd-hirecount">${fmt(hireCount)}</em>회</b></div>
            <div class="he-cell span4"><span>총 고용비</span><b class="hd-totalearned">${fmt(totalEarned)} G</b></div>
            <div class="he-cell span4"><span>수령 수수료 (10%)</span><b class="hd-feetotal">${fmt(hireFeeTotal)} G</b></div>
            <div class="he-cell span8 hi"><span>${unclaimed > 0 ? '미수령 실수령액 (90% · 구버전 잔액)' : '우편 자동 지급 실수령 (90%)'}</span><b class="gold hd-unclaimed">${fmt(unclaimed > 0 ? unclaimed : mailedNet)} G</b></div>
          </div>
          <div class="hd-price-row"><span class="hp-label">고용비 (24시간 사용)</span><b class="hp-val">${fmt(L.price)} G</b><em class="hp-ratio">실수령 ${fmt(unitNet)} G (수수료 ${fmt(unitFee)} G)</em></div>
          <div class="hd-myprice"><span>등록 수수료 ${fmt(L.fee || 0)} G (5% 선납 · 취소 시 반환 없음)</span><span>24시간 고용</span><span>등록 기간 3일</span></div>
          <div class="hd-ro-note hd-auto-note"><i class="ci ci-coin"></i><span>고용비(수수료 10% 제외)는 <b>우편함</b>으로 자동 발송됩니다</span></div>
          ${unclaimed > 0 ? `<button class="btn btn-ember btn-m hd-claim" onclick="UI.claimHireEarnings('${L.id}')">수령하기 · ${fmt(unclaimed)} G <em>(구버전 미수령분)</em></button>` : ''}
        </div>
        <div class="hd-actions">${active
          ? `<button class="btn btn-iron btn-m" onclick="UI.cancelListing('${L.id}')">등록 취소</button>`
          : (unclaimed > 0 ? `<button class="btn btn-ember btn-m hd-claim" onclick="UI.claimHireEarnings('${L.id}')">수령하기 · ${fmt(unclaimed)} G <em>(구버전 미수령분)</em></button>` : '')}</div>`;
    }
    const L = obj; const h = L.hero; const C = CLASSES[h.cls];
    /* 2026-12-29 착용 중인 장비 6슬롯 — 등급 테두리 + 강화 수치 + 핵심 옵션 */
    const itemsHtml = SLOT_KEYS.map(k => {
      const it = L.items && L.items[k]; const sl = SLOT[k];
      if (!it) return `<span class="ex-eq empty"><span class="ex-eq-ico"><img src="assets/${sl.icon}.webp" alt=""></span><span class="ex-eq-info"><b class="ex-eq-name">${sl.name}</b><em class="ex-eq-opt">비어 있음</em></span></span>`;
      return `<span class="ex-eq g${it.grade}" title="${escAttr(State.displayName(it))}">
        <span class="ex-eq-ico g${it.grade}"><img src="assets/${sl.icon}.webp" alt="">${it.enh > 0 ? `<i class="ex-eq-enh">+${it.enh}</i>` : ''}</span>
        <span class="ex-eq-info"><b class="ex-eq-name">${escAttr(it.name)}${it.enh > 0 ? ` +${it.enh}` : ''}</b><em class="ex-eq-opt">${escAttr(this.exItemCoreOption(it))}</em></span>
      </span>`;
    }).join('');
    const myAct = (State.world.exchange.mine || []).filter(l => State.isMainListing(l) && (l.status || 'active') === 'active');
    const mine = myAct.map(l => `<span class="hd-mine-chip">${escAttr(State.listingName(l))} · <span class="mch-seller">${escAttr(l.sellerName || State.nickname())}</span> · ${fmt(l.price)} G · 고용 중<button onclick="UI.cancelListing('${l.id}')">취소</button></span>`).join('');
    const seller = escAttr(this.exSeller({ kind: 'ex', L }));
    const exRemain = Number(L.expiresAt) > Date.now() ? fmtExRemain(L.expiresAt) : '만료됨';
    return `
      <div class="hd-head">
        <div class="hd-port"><img src="assets/${C.img}.webp" alt=""></div>
        <div class="hd-id"><div class="hd-name">${escAttr(State.listingName(L))}</div><div class="hd-title">${h.title}</div><div class="hd-sub">판매자 <b class="hd-seller">${seller}</b> · ${C.name} Lv.${h.lvl}</div></div>
        <div class="hd-cp"><span>전투력</span><b>${fmt(L.cp)}</b></div>
      </div>
      <div class="hd-stats">${STAT_KEYS.map(k => `<div class="hds"><span>${STAT_DEFS[k].name}</span><b>${L.stats[k]}</b></div>`).join('')}<div class="hds tot"><span>종합</span><b>${L.stats.total}</b></div></div>
      <div class="hd-skills" data-hero-lvl="${h.lvl}">${classSkillChipsHtml(C, h.lvl)}</div>
      <div class="hd-label">착용 중인 장비 <em>6슬롯</em></div>
      <div class="ex-eqgrid">${itemsHtml}</div>
      <div class="hd-price-row"><span class="hp-label">고용비 (24시간 사용)</span><b class="hp-val">${fmt(L.price)} G</b><em class="hp-ratio">24시간 고용</em></div>
      <div class="hd-myprice"><span>매물 등록 남은 기간 <b class="ex-remain gold" data-exp="${L.expiresAt || 0}" data-long="1">${exRemain}</b></span><span>24시간 고용</span></div>
      <div class="hd-ro-note"><i class="ci ci-lock"></i><span>고용 캐릭터 · <b>읽기 전용</b> · 경험치 <b>0</b></span></div>
      <div class="hd-actions">${slotButtons(L.price, { listingId: L.id })}</div>${confirmHtml()}
      ${mine ? `<div class="hd-mine">${mine}</div>` : ''}`;
  },
  /* 거래소 내 장비 매물 상세 */
  gearListingDetailHTML(L) {
    const it = L.item;
    if (!it) return `<div class="hd-empty">${ICON.plus}<span>장비 정보를 찾을 수 없습니다</span></div>`;
    const G = GRADES[it.grade]; const sl = SLOT[it.slot];
    const seller = escAttr(L.sellerName || State.nickname());
    const base = itemBaseStats(it);
    const bp = itemBaseStatsHtml(it);
    const bonus = (it.bonus || []).map(b => { const D = STAT_DEFS[b.k]; if (!D) return ''; const hi = b.v >= G.max ? ' max' : ''; return `<div class="bl${hi}"><span>${D.name}</span><b>${D.fmt(b.v)}</b></div>`; }).join('');
    const sk = it.skill ? ITEM_SKILL_MAP[it.skill.id] : null;
    return `<div class="dt-body">
      <div class="dt-head">
        <div class="dt-ico g${it.grade}"><img src="assets/${sl.icon}.webp" alt=""></div>
        <div class="dt-id">
          <div class="dt-name g${it.grade}">${escAttr(it.name)}${it.enh > 0 ? ' +' + it.enh : ''}</div>
          <div class="dt-meta"><span class="grade g${it.grade}">${G.name}</span><span class="dt-type">${sl.name} · Lv.${it.ilvl}</span><span class="dt-pw">전투력 <b>${fmt(State.itemPower(it))}</b></span></div>
          <div class="hd-sub">판매자 <b class="hd-seller">${seller}</b> · 내 매물 · 장비</div>
        </div>
      </div>
      ${sk ? `<div class="dt-skill"><img src="assets/${sk.icon}.webp"><div><div class="ds-name">${sk.name} <span>Lv.${it.skill.lv}</span></div><div class="ds-desc">${State.itemSkillDesc(it)}</div></div></div>` : ''}
      <div class="dt-base">${bp}</div>
      <div class="dt-bonus">${bonus}</div>
      <div class="hd-price-row"><span class="hp-label">내 등록가</span><b class="hp-val">${fmt(L.price)} G</b></div>
      <div class="hd-myprice"><span>등록 수수료 ${fmt(L.fee || 0)} G (5% 선납 · 취소 시 반환 없음)</span><span>판매 시 10% 수수료 차감 · 실수령 ${fmt(exGearSalePayout(L.price))} G (수수료 ${fmt(exGearSaleFee(L.price))} G)</span></div>
      <div class="hd-actions"><button class="btn btn-iron btn-m" onclick="UI.cancelListing('${L.id}')">등록 취소</button></div>
    </div>`;
  },
  /* 2026-12-29 다른 유저 장비 매물 상세 (구매 팝업) — 기본·랜덤·특수 옵션 + 보유 골드 확인 + 구매 */
  gearMarketDetailHTML(L) {
    const it = L.item;
    if (!it) return `<div class="hd-empty">${ICON.plus}<span>장비 정보를 찾을 수 없습니다</span></div>`;
    const G = GRADES[it.grade]; const sl = SLOT[it.slot];
    const seller = escAttr(L.sellerName || L.seller || '');
    const base = itemBaseStats(it);
    const bp = itemBaseStatsHtml(it);
    const bonus = (it.bonus || []).map(b => { const D = STAT_DEFS[b.k]; if (!D) return ''; const hi = b.v >= G.max ? ' max' : (b.v / G.max >= 0.8 ? ' hi' : ''); return `<div class="bl${hi}"><span>${D.name}</span><b>${D.fmt(b.v)}</b></div>`; }).join('');
    const sk = it.skill ? ITEM_SKILL_MAP[it.skill.id] : null;
    const gold = Math.max(0, Math.floor(Number(State.profile.gold) || 0));
    const lack = gold < L.price;
    const bagFull = State.inv.bag.length >= State.bagMax();
    const remain = Number(L.expiresAt) > Date.now() ? fmtExRemain(L.expiresAt) : '만료됨';
    return `<div class="dt-body gd-body">
      <div class="dt-head">
        <div class="dt-ico g${it.grade}"><img src="assets/${sl.icon}.webp" alt=""></div>
        <div class="dt-id">
          <div class="dt-name g${it.grade}">${escAttr(it.name)}${it.enh > 0 ? ' +' + it.enh : ''}</div>
          <div class="dt-meta"><span class="grade g${it.grade}">${G.name}</span><span class="dt-type">${sl.name} · Lv.${it.ilvl}</span><span class="dt-pw">전투력 <b>${fmt(State.itemPower(it))}</b></span></div>
          <div class="hd-sub">판매자 <b class="hd-seller">${seller}</b> · 장비 매물</div>
        </div>
      </div>
      ${sk ? `<div class="dt-skill"><img src="assets/${sk.icon}.webp" alt=""><div><div class="ds-name">${sk.name} <span>Lv.${it.skill.lv}</span></div><div class="ds-desc">${State.itemSkillDesc(it)}</div></div></div>` : ''}
      <div class="dt-label">고정 능력치<i></i></div>
      <div class="dt-base">${bp}</div>
      <div class="dt-label">랜덤 옵션 · ${G.name} 1~${G.max}<i></i></div>
      <div class="dt-bonus gd-bonus">${bonus}</div>
      <div class="hd-price-row gd-price"><span class="hp-label">구매가</span><b class="hp-val">${fmt(L.price)} G</b><em class="hp-ratio">보유 골드 <b class="${lack ? 'red' : 'gold'} gd-have">${fmt(gold)} G</b></em></div>
      <div class="hd-myprice"><span>매물 등록 남은 기간 <b class="ex-remain gold" data-exp="${L.expiresAt || 0}" data-long="1">${remain}</b></span><span>구매 즉시 가방으로 · 판매 수수료 10%는 판매자 몫</span></div>
      ${lack ? `<p class="dlg-msg danger gd-warn">골드 부족 · ${fmt(L.price - gold)} G 더 필요합니다</p>` : (bagFull ? `<p class="dlg-msg danger gd-warn">가방이 가득 찼습니다 (${State.inv.bag.length}/${State.bagMax()}) — 빈 칸을 만든 뒤 구매하세요</p>` : `<p class="dlg-msg srm-warn gd-note">구매 즉시 가방으로 이동 · 되돌릴 수 없습니다</p>`)}
      <div class="hd-actions gd-actions">
        <button class="btn btn-iron btn-m gd-close" onclick="UI.exPopClose()">닫기</button>
        <button class="btn btn-ember btn-m gd-buy" onclick="UI.exBuyGear('${L.id}')" ${(lack || bagFull) ? 'disabled' : ''}>구매 · ${fmt(L.price)} G</button>
      </div>
    </div>`;
  },
  /* 장비 핵심 옵션 한 줄 (팝업 착용 장비 6슬롯) — 가장 큰 랜덤 옵션, 없으면 기본 능력치 첫 항목 */
  exItemCoreOption(it) {
    if (!it) return '';
    const top = (it.bonus || []).slice().sort((x, y) => (y.v | 0) - (x.v | 0))[0];
    if (top && STAT_DEFS[top.k]) return `${STAT_DEFS[top.k].name} ${STAT_DEFS[top.k].fmt(top.v)}`;
    const bs = itemBaseStats(it); const k = Object.keys(bs)[0];
    if (k && BASE_STAT_DEFS[k]) return `${BASE_STAT_DEFS[k].name} +${fmtStatNum(k, Math.abs(bs[k]))}`;
    return '';
  },
  /* 메인 캐릭터 등록 대상 카드 (슬롯 0, 주인공 단독) */
  sellHeroTargetHTML(s, narrow) {
    const h = State.party && State.party[0];
    if (!h) return `<div class="sp-empty"><b>메인 캐릭터가 없습니다</b></div>`;
    const C = CLASSES[h.cls];
    const lvl = State.heroLvl(0);
    const st = State.heroStats(0);
    const total = STAT_KEYS.reduce((a, k) => a + (st[k] || 0), 0);
    const listed = State.isMainListed();
    if (narrow) {
      return `<div class="sp-nt">
          <span class="sp-nt-port"><img src="assets/${C.img}.webp" alt=""></span>
          <span class="sp-nt-id"><b class="sp-nt-name">${escAttr(State.heroName(0))}</b><em class="sp-nt-sub">${C.name} · Lv.${lvl} · 주인공 · CP ${fmt(State.heroPower(st))}</em></span>
        </div>
        <div class="sp-nt-stats">${STAT_KEYS.map(k => `<span><em>${STAT_DEFS[k].name}</em><b>${st[k]}</b></span>`).join('')}<span class="tot"><em>종합</em><b>${total}</b></span></div>`;
    }
    const note = listed
      ? '거래소 등록 중'
      : '3일 등록 · 24시간 고용 · 수수료 10%';
    return `<div class="hd-head">
        <div class="hd-port"><img src="assets/${C.img}.webp" alt=""></div>
        <div class="hd-id"><div class="hd-name">${escAttr(State.heroName(0))}</div><div class="hd-title">${escAttr(h.title || C.role || '')}</div><div class="hd-sub">${C.name} · Lv.${lvl} · 주인공</div></div>
        <div class="hd-cp"><span>전투력</span><b>${fmt(State.heroPower(st))}</b></div>
      </div>
      <div class="hd-stats">${STAT_KEYS.map(k => `<div class="hds"><span>${STAT_DEFS[k].name}</span><b>${st[k]}</b></div>`).join('')}<div class="hds tot"><span>종합</span><b>${total}</b></div></div>
      <div class="hd-skills" data-hero-lvl="${lvl}">${classSkillChipsHtml(C, lvl)}</div>
      <div class="sp-note">${note}</div>`;
  },
  /* 장비 등록 대상 (가방의 영웅 이상 장비 타일 선택 + 선택 장비 카드 + 권장가) */
  sellGearTargetHTML(s, it, bagList, narrow) {
    const G = GRADES[it.grade], sl = SLOT[it.slot];
    const tiles = bagList.map(x => `<div class="slot g${x.grade} sp-gear-tile${x.uid === it.uid ? ' sel' : ''}" onclick="UI.hireSellPickGear(${x.uid})" title="${escAttr(State.displayName(x))}" aria-label="${escAttr(State.displayName(x))}">
        <img src="assets/${SLOT[x.slot].icon}.webp" alt="">${x.enh > 0 ? `<span class="sl-enh">+${x.enh}</span>` : ''}</div>`).join('');
    const eq = this.sellGearEquippedCount();
    const base = itemBaseStats(it);
    const bp = itemBaseStatsHtml(it);
    const bonus = (it.bonus || []).map(b => { const D = STAT_DEFS[b.k]; if (!D) return ''; const hi = b.v >= G.max ? ' max' : (b.v / G.max >= 0.8 ? ' hi' : ''); return `<div class="bl${hi}"><span>${D.name}</span><b>${D.fmt(b.v)}</b></div>`; }).join('');
    const sk = it.skill ? ITEM_SKILL_MAP[it.skill.id] : null;
    const card = `<div class="sp-gear-card g${it.grade}">
        <div class="dt-head">
          <div class="dt-ico g${it.grade}"><img src="assets/${sl.icon}.webp" alt=""></div>
          <div class="dt-id">
            <div class="dt-name g${it.grade}">${escAttr(it.name)}${it.enh > 0 ? ' +' + it.enh : ''}</div>
            <div class="dt-meta"><span class="grade g${it.grade}">${G.name}</span><span class="dt-type">${sl.name} · Lv.${it.ilvl}</span><span class="dt-pw">전투력 <b>${fmt(State.itemPower(it))}</b></span></div>
          </div>
        </div>
        <div class="dt-base">${bp}</div>
        ${sk ? `<div class="sp-gskill"><img src="assets/${sk.icon}.webp" alt=""><span><b>${sk.name} Lv.${it.skill.lv}</b>${State.itemSkillDesc(it)}</span></div>` : ''}
        <div class="sp-gbonus">${bonus}</div>
      </div>`;
    return `<div class="sp-gear-head"><b>등록할 장비 선택</b><em>${narrow ? `영웅 등급 이상 · 가방 ${bagList.length}개` : `가방 · 영웅 이상 ${bagList.length}개`}${eq ? ` · 장착 중 ${eq}개는 해제 후` : ''}</em></div>
      <div class="${narrow ? 'sp-gear-strip' : 'sp-gear-grid'}">${tiles}</div>
      ${card}`;
  },
  hireSellHTML() {
    const s = this.sel.hireSell;
    const narrow = this.sellNarrow();
    const tab = s && s.tab === 'gear' ? 'gear' : 'hero';
    const isGear = tab === 'gear';
    const seller = escAttr(State.nickname());
    const tabs = `<div class="sell-tabs">
      <button class="sell-tab ${isGear ? '' : 'on'}" onclick="UI.hireSellTab('hero')">메인 캐릭터</button>
      <button class="sell-tab ${isGear ? 'on' : ''}" onclick="UI.hireSellTab('gear')">장비</button>
    </div>`;
    const head = `<div class="sell-head sp-head"><b>거래소 판매 등록</b>${tabs}<span class="sp-head-note">판매자 <b class="hd-seller">${seller}</b></span></div>`;
    const wrapCls = `sell-wrap sp-wrap${narrow ? ' sp-narrow' : ''}`;
    const bagList = isGear ? this.sellGearBag() : [];
    const selItem = isGear && s.uid ? this.sellGearItem(s.uid) : null;
    if (isGear && (!s.uid || !selItem)) {
      const eq = this.sellGearEquippedCount();
      return `<div class="${wrapCls}">${head}
        <div class="sp-empty">
          <i class="ci ci-bag"></i>
          <b>가방에 영웅 등급 이상 장비가 없습니다</b>${eq ? `
          <span>착용 중인 영웅 이상 장비 ${eq}개</span>` : ''}
          <button class="btn btn-iron btn-s" onclick="UI.hireSellClose()">← 거래소로</button>
        </div>
      </div>`;
    }
    const gate = this.sellGate(s);
    const { r, price } = this.sellPreview(s);
    const fee = exListFee(price);
    const fee10 = isGear ? exGearSaleFee(price) : exHireFee(price), net10 = price - fee10;
    const afford = State.profile.gold >= fee;
    const canSubmit = r.ok && gate.ok && afford;
    const msgCls = !r.ok ? ' bad' : (s.note ? ' warn' : '');
    const msgTxt = !r.ok ? r.msg : (s.note || `범위 ${fmt(EX_LIST_MIN)} G ~ ${fmt(EX_LIST_MAX)} G`);
    const warnTxt = !gate.ok ? gate.msg : (!afford ? `골드가 부족합니다 · 수수료 ${fmt(fee)} G` : '');
    const targetHtml = isGear ? this.sellGearTargetHTML(s, selItem, bagList, narrow) : this.sellHeroTargetHTML(s, narrow);
    const gearActive = (typeof State.exMyActiveGearCount === 'function') ? State.exMyActiveGearCount() : 0;
    const gearCapFull = gearActive >= EX_GEAR_LIST_MAX;
    /* 2027-01-02 019: 장비 판매 등록 화면에 계정 등록 현황 표시(등록 N/20) — 좁은 화면에서도 배지로 보인다 */
    const infoRow = (narrow && !isGear) ? '' : (isGear
      ? `<div class="sp-target-info"><span class="sp-main-badge gear">장비 · 영웅 등급 이상</span><span class="sp-main-badge${gearCapFull ? ' listed' : ''}" id="sp-list-cap">등록 ${gearActive}/${EX_GEAR_LIST_MAX}</span></div>`
      : `<div class="sp-target-info"><span class="sp-main-badge${State.isMainListed() ? ' listed' : ''}">메인 캐릭터 · ${State.isMainListed() ? '등록 중' : '등록 가능'}</span></div>`);
    return `<div class="${wrapCls}">
      ${head}
      <div class="sp-cols">
        <div class="sp-target well">${targetHtml}</div>
        <div class="sp-form">
          ${infoRow}
          <div class="sp-price-row">
            <span class="sp-price-label">내 등록가</span>
            <button type="button" class="sp-input-wrap sp-input-btn${r.ok ? '' : ' bad'}" id="sp-input-wrap" onclick="UI.hireSellOpenPad()" aria-label="내 등록가 입력 — 숫자 키패드 열기">
              <span class="sp-input" id="sell-price-input">${fmt(price)}</span>
              <span class="sp-unit">G</span>
              <span class="sp-display-tap">입력</span>
            </button>
          </div>
          <div class="sp-msg${msgCls}" id="sell-price-msg">${escAttr(msgTxt)}</div>
          <div class="sell-info sp-info">
            <span>등록 수수료 5% 선납 <b id="sp-fee">${fmt(fee)} G</b> <em class="sp-fee-note">${narrow ? '취소 시 반환 없음' : '(취소 시 반환 없음)'}</em></span>
            <span>${narrow
              ? (isGear ? '판매 시 10% 차감 · 실수령' : '고용 시 10% 차감 후 우편 발송 · 실수령')
              : (isGear ? '판매 시 10% 수수료 차감 · 예상 실수령' : '고용 시 10% 수수료 차감 후 우편함 자동 발송 · 1회(24시간) 실수령')} <b class="gold" id="sp-net">${fmt(net10)} G</b> <em class="sp-fee-note">(${narrow ? '90%·수수료' : '90% · 수수료'} <b id="sp-fee10">${fmt(fee10)} G</b>)</em></span>
          </div>
          <div class="sell-act sp-act">
            <button class="btn btn-iron btn-s" onclick="UI.hireSellClose()">← 거래소로</button>
            <button class="btn btn-ember btn-s sp-submit" id="sp-submit" onclick="UI.hireSellRegister()" ${canSubmit ? '' : 'disabled'}><span class="sp-sub-t">등록하기</span><em class="sp-sub-f">· 수수료 <b id="sp-sub-fee">${fmt(fee)} G</b></em></button>
          </div>
          <div class="sell-warn sp-warn" id="sp-warn">${escAttr(warnTxt)}</div>
        </div>
      </div>
    </div>`;
  },
  /* 인게임 숫자 키패드 — OS 키보드 없이 100 ~ 99,999,999 G 입력 */
  sellPadHTML(narrow) {
    const s = this.sel.hireSell;
    const tab = s && s.tab === 'gear' ? 'gear' : 'hero';
    let name = '';
    if (tab === 'gear') { const it = s.uid ? this.sellGearItem(s.uid) : null; name = it ? it.name : '장비'; }
    else name = State.heroName(0);
    const raw = s.padRaw == null ? '' : String(s.padRaw);
    const n = raw === '' ? 0 : (parseInt(raw, 10) || 0);
    const price = exClampPrice(n);
    const fee = exListFee(price);
    const fee10 = tab === 'gear' ? exGearSaleFee(price) : exHireFee(price), net10 = price - fee10;
    const bad = !!s.padNote || n < EX_LIST_MIN;
    const msgTxt = s.padNote ? s.padNote
      : (n < EX_LIST_MIN ? `최소 ${fmt(EX_LIST_MIN)} G부터 등록할 수 있습니다 · 적용 시 ${fmt(EX_LIST_MIN)} G로 조정`
      : `범위 ${fmt(EX_LIST_MIN)} G ~ ${fmt(EX_LIST_MAX)} G`);
    const keys = [['1','1'],['2','2'],['3','3'],['4','4'],['5','5'],['6','6'],['7','7'],['8','8'],['9','9'],['00','00'],['0','0'],['back','←']];
    return `<div class="sp-pad-layer" id="sp-pad-layer" onclick="if(event.target===this)UI.hireSellPadCancel()">
      <div class="sp-pad${narrow ? ' sp-narrow' : ''}" id="sp-pad" role="dialog" aria-label="가격 입력 키패드">
        <div class="sp-pad-top">
          <div class="sp-pad-title"><b>가격 입력</b><em>${tab === 'gear' ? '장비' : '메인 캐릭터'} · ${escAttr(name)}</em></div>
          <div class="sp-pad-amt"><span id="sp-pad-val">${fmt(n)}</span><i>G</i></div>
        </div>
        <div class="sp-pad-meta">
          <div class="sp-pad-info">
            <span class="pi"><em>등록 수수료 5%</em><b id="sp-pad-fee">${fmt(fee)} G</b></span>
            <span class="pi"><em>실수령 (90%)</em><b class="gold" id="sp-pad-net">${fmt(net10)} G</b></span>
          </div>
        </div>
        <div class="sp-pad-msg${bad ? ' warn' : ''}" id="sp-pad-msg">${escAttr(msgTxt)}</div>
        <div class="sp-pad-quick">
          <button type="button" class="sp-qbtn" data-q="add1k" onclick="UI.hireSellPadKey('add1k')">+1천</button>
          <button type="button" class="sp-qbtn" data-q="add10k" onclick="UI.hireSellPadKey('add10k')">+1만</button>
          <button type="button" class="sp-qbtn" data-q="add100k" onclick="UI.hireSellPadKey('add100k')">+10만</button>
          <button type="button" class="sp-qbtn clr" data-q="clear" onclick="UI.hireSellPadKey('clear')">초기화</button>
        </div>
        <div class="sp-pad-keys">${keys.map(([k, label]) => `<button type="button" class="sp-key${k === '00' || k === 'back' ? ' fn' : ''}" data-key="${k}" onclick="UI.hireSellPadKey('${k}')">${label}</button>`).join('')}</div>
        <div class="sp-pad-foot">
          <button type="button" class="btn btn-iron sp-pad-cancel" id="sp-pad-cancel" onclick="UI.hireSellPadCancel()">취소</button>
          <button type="button" class="btn btn-ember sp-pad-apply" id="sp-pad-apply" onclick="UI.hireSellPadApply()">적용</button>
        </div>
      </div>
    </div>`;
  },

  /* ---------- codex v3 (1,254 entries: 120 monster kills + 1,134 gear×grade×enhance) ---------- */
  /* 도감 버튼(인자 없음) → 장비·강화 탭 + 등록 가능 필터로 바로 열림 (2026-12-29)
     탭을 명시해서 부르면(내부/테스트) 탭만 바꾸고 기존 필터는 유지한다. */
  openCodex(tab) {
    SFX.click();
    if (tab) {
      if (tab !== 'monster' && tab !== 'gear' && tab !== 'bonus') tab = 'gear';
      this.sel.codexTab = tab;
    } else {
      this.sel.codexTab = 'gear';
      this.sel.codexGrade = 'all';
      this.sel.codexEnh = 'all';
      this.sel.codexGearStatus = 'ready';
      this.sel.codexPage = 0;
    }
    this.renderCodex(false);
  },
  codexSetTab(tab) {
    SFX.click();
    if (tab !== 'monster' && tab !== 'gear' && tab !== 'bonus') tab = 'monster';
    this.sel.codexTab = tab;
    if (tab === 'gear') this.sel.codexPage = 0;
    this.renderCodex(true);
  },
  codexSetRegion(v) { SFX.click(); this.sel.codexRegion = String(v); this.renderCodex(true); },
  codexSetKillStatus(v) { SFX.click(); this.sel.codexKillStatus = String(v); this.renderCodex(true); },
  codexSetGrade(v) { SFX.click(); this.sel.codexGrade = String(v); this.sel.codexPage = 0; this.renderCodex(true); },
  codexSetEnh(v) { SFX.click(); this.sel.codexEnh = String(v); this.sel.codexPage = 0; this.renderCodex(true); },
  codexSetGearStatus(v) { SFX.click(); this.sel.codexGearStatus = String(v); this.sel.codexPage = 0; this.renderCodex(true); },
  codexPage(d) {
    const prev = this.sel.codexPage | 0;
    const next = Math.max(0, prev + (d | 0));
    if (next === prev) return;
    SFX.click();
    this.sel.codexPage = next;
    this.renderCodex(true);
  },
  codexClaim(key) {
    const r = State.codexClaimMonster(key);
    if (!r.ok) { SFX.back(); this.toast(r.msg || '보상을 받을 수 없습니다', 'bad'); return; }
    SFX.coin();
    this.toast(`도감 보상 수령 · 스탯 포인트 +${r.reward} P`, 'good');
    HUD.sync(); syncStatPtsBadges(); this.renderCodex(true);
  },
  codexClaimAll() {
    const r = State.codexClaimAllMonsters();
    if (!r.ok) { SFX.back(); this.toast('받을 수 있는 도감 보상이 없습니다', 'bad'); return; }
    SFX.coin();
    this.toast(`도감 보상 ${r.count}건 수령 · 스탯 포인트 +${r.pts} P`, 'good');
    HUD.sync(); syncStatPtsBadges(); this.renderCodex(true);
  },
  renderCodex(quiet) {
    const sel = this.sel;
    const tab = sel.codexTab || 'monster';
    const prog = State.codexProgress();
    const claimable = State.codexClaimableCount();
    const tabs = [
      ['monster', '몬스터 처치', prog.monster + ' / ' + prog.monsterTotal],
      ['gear', '장비·강화', fmt(prog.gear) + ' / ' + fmt(prog.gearTotal)],
      ['bonus', '내 보너스', ''],
    ].map(([k, label, cnt]) => `<button class="cdx-tab${tab === k ? ' on' : ''}" data-tab="${k}" onclick="UI.codexSetTab('${k}')">${label}${cnt ? ` <em>${cnt}</em>` : ''}</button>`).join('');
    let pane = '';
    if (tab === 'monster') pane = this.codexMonsterHTML();
    else if (tab === 'gear') pane = this.codexGearHTML();
    else pane = this.codexBonusHTML();
    const html = `
      <div class="modal-top cdx-top">
        <h3>도감</h3>
        <button class="modal-close" onclick="UI.closeModal()">${ICON.close}</button>
      </div>
      <div class="modal-body cdx-body">
        <div class="cdx-tabs">${tabs}</div>
        <div class="cdx-sum">
          <span class="cdx-prog">도감 진행률 <b>${fmt(prog.done)}</b> / ${fmt(prog.total)} <em>(${prog.pct.toFixed(1)}%)</em></span>
          <span class="cdx-sum-sub">몬스터 ${prog.monster}/${prog.monsterTotal} · 장비 ${fmt(prog.gear)}/${fmt(prog.gearTotal)}</span>
          <button class="cdx-chip-btn${tab === 'bonus' ? ' on' : ''}" onclick="UI.codexSetTab('bonus')">내 도감 능력치</button>
          <button class="btn btn-ember btn-xs cdx-claimall" onclick="UI.codexClaimAll()" ${claimable ? '' : 'disabled'}>보상 일괄 받기${claimable ? ` (${claimable})` : ''}</button>
        </div>
        <div class="cdx-pane cdx-pane-${tab}">${pane}</div>
      </div>`;
    this.openModal(html, !!quiet, 'codex');
  },
  codexMonsterHTML() {
    const sel = this.sel;
    const region = sel.codexRegion == null ? 'all' : String(sel.codexRegion);
    const st = sel.codexKillStatus || 'all';
    const regions = [['all', '전체'], ['0', '1지역'], ['1', '2지역'], ['2', '3지역'], ['3', '4지역'], ['4', '5지역'], ['5', '6지역']];
    const stats = [['all', '전체'], ['claimable', '수령 가능'], ['done', '달성'], ['undone', '미달성']];
    const regBtns = regions.map(([v, l]) => `<button class="cdx-f${region === v ? ' on' : ''}" data-region="${v}" onclick="UI.codexSetRegion('${v}')">${l}</button>`).join('');
    const stBtns = stats.map(([v, l]) => `<button class="cdx-f${st === v ? ' on' : ''}" data-ks="${v}" onclick="UI.codexSetKillStatus('${v}')">${l}</button>`).join('');
    const rows = [];
    for (const e of MONSTER_CODEX) {
      if (region !== 'all' && String(e.regionIdx) !== region) continue;
      const kills = State.codexKills(e.stageIdx);
      const done = kills >= e.need;
      const claimed = State.codexMonsterClaimed(e);
      const claimable = done && !claimed;
      if (st === 'claimable' && !claimable) continue;
      if (st === 'done' && !done) continue;
      if (st === 'undone' && done) continue;
      const pct = clamp(Math.round(Math.min(kills, e.need) / e.need * 100), 0, 100);
      const badge = claimed ? '<span class="cdx-k-badge done">수령 완료</span>'
        : claimable ? ''   /* 2026-12-30 '수령 가능' 금색 배지 제거 — 하단 [받기] 버튼 강조만으로 구분 */
        : done ? '<span class="cdx-k-badge done">달성</span>'
        : `<span class="cdx-k-badge wait">${pct}%</span>`;
      const act = claimed ? '<span class="cdx-k-donetxt">완료</span>'
        : claimable ? `<button class="btn btn-xs cdx-claim" data-key="${e.key}" onclick="UI.codexClaim('${e.key}')">받기</button>`
        : `<span class="cdx-k-left">${fmt(Math.max(0, e.need - kills))}회 남음</span>`;
      rows.push(`<div class="cdx-krow${done ? ' done' : ''}${claimable ? ' claimable' : ''}" data-key="${e.key}" data-stage="${e.stageIdx}" data-need="${e.need}">
        <div class="cdx-k-head"><b class="cdx-k-code">${e.code}</b><span class="cdx-k-region">${e.region}</span><span class="cdx-k-enemy">${e.enemy}</span>${badge}</div>
        <div class="cdx-k-mid"><span class="cdx-k-goal">${fmt(e.need)}회 처치</span><div class="cdx-k-bar"><i style="width:${pct}%"></i></div><span class="cdx-k-num">${fmt(Math.min(kills, e.need))} / ${fmt(e.need)}</span></div>
        <div class="cdx-k-foot"><span class="cdx-k-rw">보상 · 스탯 포인트 <b>+${e.reward} P</b></span>${act}</div>
      </div>`);
    }
    const listHtml = rows.length ? rows.join('') : '<div class="cdx-empty">조건에 맞는 도감 항목이 없습니다</div>';
    return `<div class="cdx-filters">
        <div class="cdx-fgroup">${regBtns}</div>
        <div class="cdx-fgroup">${stBtns}</div>
      </div>
      <div class="cdx-list cdx-klist">${listHtml}</div>`;
  },
  codexGearHTML() {
    const sel = this.sel;
    const gF = sel.codexGrade == null ? 'all' : String(sel.codexGrade);
    const eF = sel.codexEnh == null ? 'all' : String(sel.codexEnh);
    const sF = sel.codexGearStatus || 'all';
    const gradeOpts = [['all', '전체'], ['0', '일반'], ['1', '매직'], ['2', '희귀'], ['3', '영웅'], ['4', '전설'], ['5', '신화']];
    const gradeBtns = gradeOpts.map(([v, l]) => `<button class="cdx-f${gF === v ? ' on' : ''}${v === 'all' ? '' : ' g' + v}" data-grade="${v}" onclick="UI.codexSetGrade('${v}')">${l}</button>`).join('');
    const enhOpts = [['all', '전체']].concat(GEAR_CODEX_TIERS.map(t => [String(t), '+' + t]));
    const enhBtns = enhOpts.map(([v, l]) => `<button class="cdx-f${eF === v ? ' on' : ''}" data-enh="${v}" onclick="UI.codexSetEnh('${v}')">${l}</button>`).join('');
    const stOpts = [['all', '전체'], ['ready', '등록 가능'], ['done', '달성'], ['undone', '미달성']];
    const stBtns = stOpts.map(([v, l]) => `<button class="cdx-f${sF === v ? ' on' : ''}" data-gs="${v}" onclick="UI.codexSetGearStatus('${v}')">${l}</button>`).join('');
    const c = State.ensureCodex();
    const stateOf = (e) => {
      if (c.gear[e.key]) return 'done';
      return State.codexCandidates(e.key).length ? 'ready' : 'none';
    };
    const list = GEAR_CODEX.filter(e => {
      if (gF !== 'all' && String(e.grade) !== gF) return false;
      if (eF !== 'all' && String(e.enh) !== eF) return false;
      if (sF !== 'all') {
        const st = stateOf(e);
        if (sF === 'done' && st !== 'done') return false;
        if (sF === 'ready' && st !== 'ready') return false;
        if (sF === 'undone' && st !== 'none') return false;
      }
      return true;
    });
    const PER = 24;
    const pages = Math.max(1, Math.ceil(list.length / PER));
    const page = clamp(this.sel.codexPage | 0, 0, pages - 1);
    this.sel.codexPage = page;
    const slice = list.slice(page * PER, page * PER + PER);
    const items = slice.map(e => {
      const owned = !!c.gear[e.key];
      const cands = owned ? [] : State.codexCandidates(e.key);
      const ready = !owned && cands.length > 0;
      const cls = owned ? 'done' : (ready ? 'ready' : 'undone');
      const g15 = isPlus15RewardEntry(e);
      /* 2026-12-30 '등록 가능' 금색 배지 제거 — 카드 하단의 진한 금색 [등록] 버튼 강조만으로 구분한다 */
      const badge = owned ? '<span class="cdx-gmark done">등록 완료</span>'
        : ready ? ''
        : '<span class="cdx-gmark">미등록</span>';
      return `<div class="cdx-gitem g${e.grade} ${cls}${g15 ? ' g15' : ''}" data-key="${e.key}" data-grade="${e.grade}" data-enh="${e.enh}" data-owned="${owned ? 1 : 0}" data-ready="${ready ? 1 : 0}" data-cands="${cands.length}" data-g15="${g15 ? 1 : 0}">
        <span class="cdx-gico"><img src="assets/${e.icon}.webp" alt=""></span>
        <div class="cdx-gmain">
          <div class="cdx-gname"><span class="cdx-gpre">${e.name}</span>${e.enh > 0 ? ` <b>+${e.enh}</b>` : ''}</div>
          <div class="cdx-grw">${e.text}</div>
          ${g15 ? `<div class="cdx-g15r"><b>+1 스탯</b> · <b>+1 특성</b>${owned ? ' <em>획득 완료</em>' : ''}</div>` : ''}
        </div>
        <div class="cdx-gact">
          ${badge}
          <div class="cdx-gbtnrow">
            <button type="button" class="cdx-gbtn drop" data-act="drop" data-key="${e.key}" onclick="UI.codexDropInfo('${e.key}')">드랍</button>
            ${ready ? `<button type="button" class="cdx-gbtn reg" data-act="reg" data-key="${e.key}" onclick="UI.codexRegisterAsk('${e.key}')">등록</button>` : ''}
          </div>
        </div>
      </div>`;
    }).join('');
    const g15done = State.codexPlus15Count();
    return `<div class="cdx-g15sum"><span class="cg15-t">전설·신화 +15강 보상</span><b class="cg15-n">${g15done} / ${CODEX_PLUS15_TOTAL}</b><em class="cg15-r">누적 · 스탯 +${g15done} P · 특성 +${g15done} P</em></div>
      <div class="cdx-filters">
        <div class="cdx-fgroup cdx-fgrades"><span class="cdx-flabel">등급</span>${gradeBtns}</div>
        <div class="cdx-fgroup"><span class="cdx-flabel">강화</span>${enhBtns}<span class="cdx-fdiv"></span><span class="cdx-flabel">상태</span>${stBtns}</div>
      </div>
      <div class="cdx-list cdx-glist">${items || `<div class="cdx-empty">${sF === 'ready'
        ? `등록 가능한 장비가 없습니다.<div class="cdx-empty-sub">가방에 조건에 맞는 장비가 생기면 여기에 표시됩니다.</div><button type="button" class="btn btn-iron btn-xs cdx-empty-all" onclick="UI.codexSetGearStatus('all')">전체 장비 보기</button>`
        : '조건에 맞는 장비 도감이 없습니다'}</div>`}</div>
      <div class="cdx-pager">
        <button class="btn btn-iron btn-xs cdx-prev" onclick="UI.codexPage(-1)" ${page <= 0 ? 'disabled' : ''}>이전</button>
        <span class="cdx-pginfo">페이지 <b>${page + 1}</b> / ${pages} <em>· ${fmt(list.length)}개</em></span>
        <button class="btn btn-iron btn-xs cdx-next" onclick="UI.codexPage(1)" ${page >= pages - 1 ? 'disabled' : ''}>다음</button>
      </div>`;
  },
  /* ---- gear codex manual register confirm (Cinder dialog) ---- */
  codexRegisterAsk(key) {
    const e = GEAR_CODEX_MAP[key];
    if (!e) return;
    if (State.ensureCodex().gear[e.key]) { SFX.back(); this.toast('이미 등록한 도감 항목입니다', 'bad'); return; }
    const cands = State.codexCandidates(e.key);
    if (!cands.length) { SFX.back(); this.toast('등록 조건에 맞는 가방 장비가 없습니다', 'bad'); return; }
    SFX.click();
    this.sel.codexReg = { key: e.key, uid: cands[0].uid };
    this.renderCodexReg(false);
  },
  codexRegPick(uid) {
    const r = this.sel.codexReg; if (!r) return;
    uid = uid | 0;
    if (r.uid === uid) return;
    if (!State.codexCandidates(r.key).some(it => it.uid === uid)) return;
    SFX.click(); r.uid = uid; this.renderCodexReg(true);
  },
  codexRegCancel() {
    SFX.back(); this.sel.codexReg = null; this.renderCodex(true);
  },
  codexRegConfirm() {
    const r = this.sel.codexReg; if (!r) return;
    const res = State.codexRegister(r.key, r.uid);
    if (!res.ok) { SFX.back(); this.toast(res.msg || '등록할 수 없습니다', 'bad'); return; }
    if (typeof SFX.enhance === 'function') SFX.enhance(); else SFX.click();
    this.toast(`도감 등록 완료 · ${res.entry.name}${res.entry.enh > 0 ? ' +' + res.entry.enh : ''} · ${res.entry.text}${res.reward ? ` · 스탯 +${res.reward.statPts} P · 특성 +${res.reward.traitPts} P` : ''}`, 'good');
    this.sel.codexReg = null; this.sel.codexTab = 'gear';
    HUD.sync(); syncStatPtsBadges(); this.renderCodex(false);
  },
  renderCodexReg(quiet) {
    const r = this.sel.codexReg; if (!r) return;
    const e = GEAR_CODEX_MAP[r.key];
    if (!e) { this.sel.codexReg = null; this.renderCodex(false); return; }
    const cands = State.codexCandidates(e.key);
    if (!cands.length) { this.sel.codexReg = null; this.renderCodex(true); return; }
    if (!cands.some(it => it.uid === r.uid)) r.uid = cands[0].uid;
    const G = GRADES[e.grade];
    const rows = cands.map(it => {
      const on = it.uid === r.uid;
      const enh = (it.enh | 0) > 0 ? ` +${it.enh}` : '';
      const ig = clamp(it.grade | 0, 0, 5);
      const pow = `전투력 ${fmt(State.itemPower(it))}`;
      return `<button type="button" class="cdx-reg-item g${ig}${on ? ' on' : ''}" data-uid="${it.uid}" data-enh="${it.enh | 0}" onclick="UI.codexRegPick(${it.uid})">
        <span class="cdx-reg-radio"></span>
        <span class="cdx-reg-iname">${escAttr(it.name)}${enh}</span>
        <span class="grade g${ig}">${GRADES[ig].name}</span>
        <span class="cdx-reg-ipow">${pow}</span>
      </button>`;
    }).join('');
    const html = `
      <div class="modal-top cdx-reg-top"><h3>도감 등록</h3><button class="modal-close" onclick="UI.codexRegCancel()">${ICON.close}</button></div>
      <div class="modal-body cdx-reg-body">
        <div class="cdx-reg-target g${e.grade}">
          <span class="cdx-gico"><img src="assets/${e.icon}.webp" alt=""></span>
          <div class="cdx-reg-tmain">
            <div class="cdx-reg-tname"><span>${e.name}</span>${e.enh > 0 ? ` <b>+${e.enh}</b>` : ''}</div>
            <div class="cdx-reg-tsub"><span class="grade g${e.grade}">${G.name}</span> ${e.slot ? SLOT[e.slot].name : ''} 도감 · 조건: 가방의 ${G.name} ${e.baseKey}${e.enh > 0 ? ' +' + e.enh + ' 이상' : ' (강화 +0 이상)'}</div>
          </div>
        </div>
        <div class="cdx-reg-label">등록할 가방 장비 선택 <em>${cands.length}개 보유</em></div>
        <div class="cdx-reg-list">${rows}</div>
        <div class="cdx-reg-warn">※ 등록 시 선택한 장비가 가방에서 소모(삭제)됩니다</div>
        <div class="cdx-reg-gain">획득 영구 능력치 · <b>${e.text}</b> <em>(파티 전체 적용)</em>${isPlus15RewardEntry(e) ? ` <b class="cdx-reg-g15">· 스탯 +1 P · 특성 +1 P</b>` : ''}</div>
        <div class="dlg-act center cdx-reg-act">
          <button class="btn btn-iron btn-m cdx-reg-cancel" onclick="UI.codexRegCancel()">취소</button>
          <button class="btn btn-ember btn-m cdx-reg-ok" onclick="UI.codexRegConfirm()">등록하기</button>
        </div>
      </div>`;
    this.openModal(html, !!quiet, 'dialog');
  },
  /* ---- drop info popup (real drop logic: State.itemDropInfo) ---- */
  codexDropInfo(key) {
    const e = GEAR_CODEX_MAP[key];
    if (!e) return;
    SFX.click();
    this.sel.codexDrop = e.key;
    this.renderCodexDropInfo(false);
  },
  codexDropClose() {
    SFX.back(); this.sel.codexDrop = null; this.renderCodex(true);
  },
  renderCodexDropInfo(quiet) {
    const e = GEAR_CODEX_MAP[this.sel.codexDrop];
    if (!e) return;
    const curD = State.diff(), CDM = State.diffInfo(curD);
    const info = State.itemDropInfo(e.baseKey, e.grade, curD);
    if (!info) return;
    const G = GRADES[e.grade];
    const gate = (typeof DROP_GATES !== 'undefined') ? DROP_GATES.find(gt => gt.grade === e.grade) : null;
    const gateTxt = gate ? `${gate.name} = ${gate.text}` : '일반·매직·희귀 = 노멀 1-1부터 드랍';
    const tierTxt = `베이스 티어 · <b class="cdx-di-tier t${info.tier}">${info.tierLabel}</b> 전용`;
    const pct = (rg) => rg.stages.length ? `${rg.probMin}%${rg.probMax !== rg.probMin ? '~' + rg.probMax + '%' : ''}` : '';
    const regRows = info.regions.map(rg => {
      const code = `${rg.regionIdx + 1}-`;
      if (rg.stages.length) {
        return `<div class="cdx-di-row on" data-region="${rg.regionIdx}">
          <div class="cdx-di-reg"><b>${rg.regionIdx + 1}지역 ${rg.name}</b><span>스테이지 ${code}${rg.rangeText}</span></div>
          <div class="cdx-di-sub"><span class="cdx-di-prob">등급 확률 <b>${pct(rg)}</b></span>${rg.bossGuaranteed ? `<span class="cdx-di-boss">${rg.bossCode} 보스 확정 · 최소 ${rg.bossMinName} (${rg.bossProb}%)</span>` : `<span class="cdx-di-noboss">${rg.bossCode} 보스 확정 최소 ${rg.bossMinName} 미달</span>`}</div>
        </div>`;
      }
      const why = !info.matchesTier
        ? `${CDM.name} 드랍 없음 · ${info.tierLabel} 전용 베이스`
        : `${CDM.name} 해당 등급 드랍 없음`;
      return `<div class="cdx-di-row off" data-region="${rg.regionIdx}">
        <div class="cdx-di-reg"><b>${rg.regionIdx + 1}지역 ${rg.name}</b><span>${why}</span></div>
        <div class="cdx-di-sub"><span class="cdx-di-noboss">${rg.bossCode} 보스 확정 최소 ${rg.bossMinName}${rg.bossGuaranteed ? ' · 확정 가능' : ' 미달'}</span></div>
      </div>`;
    }).join('') || '<div class="cdx-di-empty">이 장비 종류는 어느 지역 사냥 풀에도 없습니다</div>';
    const bossAny = info.regions.some(rg => rg.bossGuaranteed);
    const bossList = info.regions.filter(rg => rg.bossGuaranteed).map(rg => rg.bossCode).join(', ');
    const exTxt = info.exchange.length ? info.exchange.map(x => `${x.seller} +${x.enh}`).join(', ') : '해당 매물 없음';
    const hitTxt = info.huntPossible ? `${info.huntStages}개 스테이지 · 등급 ${info.huntProbMin}%${info.huntProbMax !== info.huntProbMin ? '~' + info.huntProbMax + '%' : ''}` : '사냥 드랍 없음';
    const diffChips = DIFFICULTIES.map(D => {
      const di = State.itemDropInfo(e.baseKey, e.grade, D.id);
      const t = di && di.huntPossible ? `${di.huntStages}개 스테이지 · ${di.huntProbMin}%${di.huntProbMax !== di.huntProbMin ? '~' + di.huntProbMax + '%' : ''}` : (D.diff === info.tierDiff ? '사냥 드랍 없음' : `${di ? di.tierLabel : ''} 전용 아님 · 드랍 없음`);
      return `<div class="cdx-di-dchip d${D.id}${D.id === curD ? ' on' : ''}${di && di.huntPossible ? '' : ' off'}" data-diff="${D.id}"><b>${D.name}</b><span>${t}</span></div>`;
    }).join('');
    const html = `
      <div class="modal-top cdx-di-top"><h3>드랍 정보</h3><button class="modal-close" onclick="UI.codexDropClose()">${ICON.close}</button></div>
      <div class="modal-body cdx-di-body">
        <div class="cdx-di-item g${e.grade}">
          <span class="cdx-gico"><img src="assets/${e.icon}.webp" alt=""></span>
          <div class="cdx-di-imain">
            <div class="cdx-di-iname"><span>${e.name}</span>${e.enh > 0 ? ` <b>+${e.enh}</b>` : ''}</div>
            <div class="cdx-di-isub"><span class="grade g${e.grade}">${G.name}</span><span class="cdx-di-slot">${info.slotName}</span><span class="cdx-di-tier t${info.tier}">${info.tierLabel}</span><span class="cdx-di-enh">${e.enh > 0 ? '강화 +' + e.enh : '강화 없음 (+0)'}</span></div>
          </div>
        </div>
        <div class="cdx-di-gate">${tierTxt} · <b>${gateTxt}</b></div>
        <div class="cdx-di-diffs">${diffChips}</div>
        <div class="cdx-di-sec">
          <div class="cdx-di-h">사냥 드랍 지역 · 스테이지 <em>${CDM.name} · 클리어 시 42% · 18% 두 번 굴림</em></div>
          <div class="cdx-di-regs">${regRows}</div>
        </div>
        <div class="cdx-di-sec">
          <div class="cdx-di-h">획득 방법 요약</div>
          <div class="cdx-di-ways">
            <div class="cdx-di-way ${info.huntPossible ? 'on' : 'off'}"><span>사냥 드랍</span><b>${hitTxt}</b></div>
            <div class="cdx-di-way ${bossAny ? 'on' : 'off'}"><span>보스 확정</span><b>${bossAny ? bossList + ' 클리어 시 1개 확정' : '확정 드랍 없음'}</b></div>
            <div class="cdx-di-way ${info.adShop ? 'on' : 'off'}"><span>광고 상점</span><b>${info.adShop ? '가능 · 희귀 이상 확정' : '불가'}</b></div>
            <div class="cdx-di-way ${info.exchange.length ? 'on' : 'off'}"><span>거래소</span><b>${exTxt}</b></div>
            <div class="cdx-di-way on"><span>대장간 강화</span><b>${e.enh > 0 ? `보유 장비를 +${e.enh}까지 강화 후 등록` : '강화 없이(+0) 획득'}</b></div>
          </div>
        </div>
        <div class="dlg-act center"><button class="btn btn-iron btn-s cdx-di-close" onclick="UI.codexDropClose()">닫기</button></div>
      </div>`;
    this.openModal(html, !!quiet, 'dropinfo');
  },
  codexBonusHTML() {
    const prog = State.codexProgress();
    const cb = State.codexBonus();
    const claimed = State.codexMonsterClaimedCount();
    const claimable = State.codexClaimableCount();
    const cells = CODEX_BONUS_ORDER.map(k => {
      const v = cb[k] || 0;
      return `<div class="cdx-bcell${v ? ' on' : ''}" data-stat="${k}"><span>${CODEX_STAT_LABEL[k]}</span><b>${v ? fmtCodexValue(k, v) : '+0'}</b></div>`;
    }).join('');
    const costSamples = [['일반 +1', 0, 0], ['영웅 +5', 3, 4], ['영웅 +10', 3, 9], ['신화 +15', 5, 14]]
      .map(([label, g, enh]) => `<div class="cdx-costcell"><span>${label}</span><b>${fmt(State.enhanceCost({ grade:g, enh }))} G</b></div>`).join('');
    const achs = ACHIEVEMENTS.map(a => {
      const done = a.check(State);
      return `<div class="ach-row ${done ? 'done' : ''}"><span class="ach-mark">${done ? ICON.check : ''}</span><div><div class="ach-name">${a.name}</div><div class="ach-desc">${a.desc}</div></div><span class="ach-pts">${done ? '+' + a.pts + 'P' : ''}</span></div>`;
    }).join('');
    const doneCount = ACHIEVEMENTS.filter(a => a.check(State)).length;
    return `<div class="cdx-bonus">
      <div class="cdx-bcard cdx-bpts">
        <div class="cdx-bhead">몬스터 처치 도감 스탯 포인트 <em>${claimed} / ${prog.monsterTotal} 수령 · 전설·신화 +15강 보상 ${State.codexPlus15Count()}/${CODEX_PLUS15_TOTAL}</em></div>
        <div class="cdx-bpts-row">
          <div class="cdx-bbig"><span>도감으로 받은 스탯 포인트</span><b>+${fmt(claimed)} P</b></div>
          <div class="cdx-bmini"><span>보유 스탯 포인트</span><b>${fmt(State.statPts())} P</b></div>
          <div class="cdx-bmini"><span>+15강 보상 특성</span><b>+${State.codexTraitPts()} P</b></div>
          <div class="cdx-bmini"><span>수령 가능</span><b>${claimable}건</b></div>
        </div>
      </div>
      <div class="cdx-bcard">
        <div class="cdx-bhead">장비·강화 도감 영구 능력치 <em>파티 전체 적용 · ${fmt(prog.gear)} / ${fmt(prog.gearTotal)} 달성</em></div>
        <div class="cdx-bgrid">${cells}</div>
      </div>
      <div class="cdx-bcard">
        <div class="cdx-bhead">강화 비용 기준 <em>1회 강화 골드</em></div>
        <div class="cdx-costrow">${costSamples}</div>
      </div>
      <div class="cdx-bcard">
        <div class="cdx-bhead">업적 <em>${doneCount} / ${ACHIEVEMENTS.length}</em></div>
        <div class="ach-list">${achs}</div>
      </div>
    </div>`;
  },
  /* ---------- 2026-12-29 퀘스트 창 — 4탭(출석 · 일일 · 주간 · 월간) + KST 리셋 (openDaily/dailyTab 이름은 기존 호출 호환용)
     [2026-12-31 build 2026123104] 로비 버튼 라벨 `임무` · 모달은 기존 4탭으로 되돌림(메인 탭 제거)
     메인 퀘스트 12단계는 로비 우상단 미니 트래커가 단독으로 표시한다 ---------- */
  openDaily(tab) {
    SFX.click();
    if (tab) this.sel.dailyTab = (tab === 'mission' || tab === 'daily') ? 'daily' : (tab === 'weekly' ? 'weekly' : (tab === 'monthly' ? 'monthly' : 'attend'));
    this.renderDaily(false);
  },
  dailySetTab(t) {
    SFX.click();
    this.sel.dailyTab = (t === 'mission' || t === 'daily') ? 'daily' : (t === 'weekly' ? 'weekly' : (t === 'monthly' ? 'monthly' : 'attend'));
    this.renderDaily(true);
  },
  closeDaily() {
    SFX.back();
    this.closeModal();
    if (this.cur === 'lobby') renderLobby();
  },
  renderDaily(quiet) {
    const raw = this.sel.dailyTab;
    const tab = (raw === 'mission' || raw === 'daily') ? 'daily' : (raw === 'weekly' ? 'weekly' : (raw === 'monthly' ? 'monthly' : 'attend'));
    const a = State.attendanceInfo();
    const qd = State.dailyInfo(), qw = State.weeklyInfo(), qm = State.monthlyInfo();
    const cnt = { attend: a.claimable ? 1 : 0, daily: State.questClaimableCount('daily'), weekly: State.questClaimableCount('weekly'), monthly: State.questClaimableCount('monthly') };
    let body = '';
    if (tab === 'attend') {
      const cells = a.rewards.map((rw, i) => {
        const done = a.claimedToday ? (a.cycle === 0 ? true : i < a.cycle) : i < a.cycle;
        const today = !a.claimedToday && i === a.cycle;
        return `<div class="dl-day${done ? ' done' : ''}${today ? ' now' : ''}${i === 6 ? ' grand' : ''}" data-day="${i + 1}">
          <span class="dl-dn">${i + 1}일차${i === 6 ? ' <em>BONUS</em>' : ''}</span>
          <div class="dl-rw">${rw.gold ? `<b class="gold">${fmtUnit(rw.gold)} G</b>` : ''}${rw.gems ? `<b class="gem">${GEM_ICO}${rw.gems}</b>` : ''}</div>
          <span class="dl-st">${done ? '수령 완료' : (today ? '오늘 수령' : '예정')}</span>
        </div>`;
      }).join('');
      const nextLabel = a.cycle === 0 ? 1 : a.cycle + 1;
      const act = a.claimable
        ? `<button class="btn btn-ember btn-m dl-claim" onclick="UI.claimAttendance()">${a.day}일차 출석 보상 받기</button>`
        : `<span class="dl-done-msg">오늘 출석 완료 · 내일 ${nextLabel}일차${a.cycle === 0 ? ' (새 주기)' : ''}</span>`;
      body = `<div class="dl-pane dl-attend">
        <div class="dl-days">${cells}</div>
        <div class="dl-attend-foot"><span class="dl-total">누적 출석 <b>${a.total}</b>일</span>${act}</div>
      </div>`;
    } else {
      const q = tab === 'weekly' ? qw : (tab === 'monthly' ? qm : qd);
      const label = tab === 'weekly' ? '주간' : (tab === 'monthly' ? '월간' : '일일');
      const resetTxt = fmtQuestRemain(q.resetMs);
      const rows = q.missions.map(m => {
        const pct = Math.max(0, Math.min(100, Math.round(m.progress / m.target * 100)));
        const btn = m.claimed ? `<span class="dl-mdone q-done">완료</span>`
          : (m.claimable ? `<button class="btn btn-ember btn-s dl-mbtn q-claim" onclick="UI.claimQuestMission('${tab}','${m.id}')">받기</button>`
            : `<span class="dl-mwait">진행 중</span>`);
        return `<div class="dl-mrow q-row${m.claimed ? ' claimed' : (m.claimable ? ' ready' : '')}" data-mission="${m.id}">
          <span class="dl-ms">${m.name}</span>
          <span class="q-prog"><span class="q-bar"><i style="width:${pct}%"></i></span><b class="q-num">${m.progress} / ${m.target}</b></span>
          <span class="dl-mrw">${m.gold ? `<b class="gold">${fmtUnit(m.gold)} G</b>` : ''}${m.gems ? `<b class="gem">${GEM_ICO}${m.gems}</b>` : ''}</span>
          ${btn}
        </div>`;
      }).join('');
      const b = q.bonus;
      const bbtn = b.claimed ? `<span class="dl-mdone q-done">완료</span>`
        : (b.claimable ? `<button class="btn btn-ember btn-s dl-mbtn dl-bbtn q-claim" onclick="UI.claimQuestBonus('${tab}')">상자 열기</button>`
          : `<span class="dl-mwait">${b.progress} / 5</span>`);
      body = `<div class="dl-pane dl-quest q-${tab}" data-quest="${tab}">
        <div class="q-meta"><b>${label} 퀘스트</b><span>리셋까지 <b class="q-reset">${resetTxt}</b></span><em>완료 ${q.claimedCount} / ${q.total}</em></div>
        <div class="dl-mlist q-list">${rows}</div>
        <div class="dl-bonus q-bonus${b.claimed ? ' claimed' : (b.claimable ? ' ready' : '')}">
          <span class="dl-bd-ico"><i class="ci ci-coin"></i></span>
          <span class="dl-bd-name">5/5 ${label} 완료 보너스</span>
          <span class="dl-bdmrw"><b class="gem dl-bd-gem">${GEM_ICO}${b.gems}</b><b class="gold">${fmtUnit(b.gold)} G</b></span>
          ${bbtn}
        </div>
      </div>`;
    }
    const tabsHtml = [['attend','출석'],['daily','일일'],['weekly','주간'],['monthly','월간']].map(([k, label]) =>
      `<button class="dl-tab q-tab${tab === k ? ' on' : ''}" data-tab="${k}" onclick="UI.dailySetTab('${k}')">${label}${cnt[k] > 0 ? `<em class="dl-tb">${cnt[k]}</em>` : ''}</button>`).join('');
    /* 2026-12-30 퀘스트 상단 보상 일괄 받기 — 출석 + 일일·주간·월간의 수령 가능한 미션·5/5 보너스 상자를 한 번에 수령 (0건이면 비활성) */
    const claimAllN = State.questTotalClaimableCount();
    const html = `
      <div class="modal-top q-top"><h3>임무</h3><button class="btn btn-ember btn-xs cdx-claimall q-claimall" onclick="UI.claimAllQuests()" ${claimAllN ? '' : 'disabled'}>보상 일괄 받기${claimAllN ? ` (${claimAllN})` : ''}</button><button class="modal-close" onclick="UI.closeDaily()">${ICON.close}</button></div>
      <div class="dl-tabs q-tabs">${tabsHtml}</div>
      <div class="modal-body dl-body">${body}</div>`;
    this.openModal(html, !!quiet, 'daily');
  },
  async claimAttendance() {
    const srv = !!(State.exServerMode && State.exServerMode());
    const r = srv ? await State.serverClaimAttendance() : State.claimAttendance();
    if (!r.ok) { SFX.back(); this.toast(r.msg, 'bad'); return; }
    SFX.loot();
    const parts = []; if (r.gold) parts.push(`+${fmt(r.gold)} G`); if (r.gems) parts.push(`${GEM_ICO}+${r.gems}`);
    this.toast(`${r.day}일차 출석 보상 · ${parts.join(' · ')}`, 'good');
    this.renderDaily(true); HUD.sync();
  },
  async claimQuestMission(kind, id) {
    const srv = !!(State.exServerMode && State.exServerMode());
    const r = srv ? await State.serverClaimQuestMission(kind, id) : State.claimQuestMission(kind, id);
    if (!r.ok) { SFX.back(); this.toast(r.msg, 'bad'); return; }
    SFX.coin();
    const parts = []; if (r.gold) parts.push(`+${fmt(r.gold)} G`); if (r.gems) parts.push(`${GEM_ICO}+${r.gems}`);
    this.toast(`퀘스트 보상 수령 · ${parts.join(' · ')}`, 'good');
    this.renderDaily(true); HUD.sync();
  },
  async claimQuestBonus(kind) {
    const srv = !!(State.exServerMode && State.exServerMode());
    const r = srv ? await State.serverClaimQuestBonus(kind) : State.claimQuestBonus(kind);
    if (!r.ok) { SFX.back(); this.toast(r.msg, 'bad'); return; }
    SFX.enhance();
    this.toast(`5/5 완료 보너스 · +${fmt(r.gold)} G · ${GEM_ICO}+${r.gems}`, 'good');
    this.renderDaily(true); HUD.sync();
  },
  /* 2026-12-31 메인 퀘스트 단계 보상 수령 — 골드·다이아 즉시 지급 + 토스트 + 로컬 저장
     build 2026123104: 로비 미니 트래커에서도 호출하므로, 임무 모달이 닫혀 있을 때는 renderDaily 를 부르지 않는다(모달이 새로 열리는 것 방지). */
  async claimMainQuest(id) {
    const srv = !!(State.exServerMode && State.exServerMode());
    const r = srv ? await State.serverClaimMainQuest(id) : State.claimMainQuest(id);
    if (!r.ok) { SFX.back(); this.toast(r.msg, 'bad'); return r; }
    SFX.loot();
    const parts = []; if (r.gold) parts.push(`+${fmt(r.gold)} G`); if (r.gems) parts.push(`${GEM_ICO}+${r.gems}`);
    this.toast(`메인 퀘스트 보상 수령 · ${parts.join(' · ')}`, 'good');
    HUD.sync();
    const root = document.getElementById('modal-root');
    const cur = root ? root.querySelector('.modal-panel') : null;
    if (root && root.classList.contains('open') && cur && cur.dataset.modal === 'daily') this.renderDaily(true);
    if (this.cur === 'lobby') { try { renderLobby(); } catch (e) {} }
    return r;
  },
  /* ---------- 2026-12-31 (build 2026123104) 로비 메인 퀘스트 미니 트래커 ----------
     · 첫 미수령 단계 1건: 완료(수령 대기)면 클릭 즉시 받기, 진행 중이면 해당 노멀 스테이지로 이동
     · 이동 대상이 아직 잠겼으면(노멀 이전 스테이지 미클리어) 절대 이동하지 않고 차단 토스트만 띄운다 */
  missionTrackerGo() {
    const q = State.mainQuestInfo ? State.mainQuestInfo() : null;
    if (!q) return;
    const s = q.steps.find(x => !x.claimed);
    if (!s) return;
    if (s.done) { this.claimMainQuest(s.id); return; }
    if (!State.stageUnlocked(s.stageIdx, 0)) { SFX.back(); this.toast('이전 스테이지를 먼저 클리어해 주세요', 'bad'); return; }
    SFX.click();
    if (State.diff() !== 0) State.setDifficulty(0);
    const rg = Math.floor(s.stageIdx / 10), sb = clamp(s.stageIdx | 0, 0, STAGES.length - 1);
    this.sel.mapRegion = rg; this.sel.mapStage = sb;
    State.world.selectedStage = sb; State.save();
    this.show('map');
  },
  /* 미니 트래커 정렬·폭 — 로비 우상단 `우편`~`임무` 두 버튼 줄과 같은 폭·같은 좌우 끝에 픽셀 단위로 맞춘다.
     · 왼쪽 끝 = 우편 버튼 왼쪽 끝 · 오른쪽 끝 = 임무 버튼 오른쪽 끝 (build 2026123105)
     · 회전(portrait) WebView 에서는 getBoundingClientRect 좌표가 90° 돌아가므로 offsetLeft/offsetWidth(레이아웃 좌표)로 계산한다
     · 영웅 카드 3장은 좌측 레일 바로 옆으로 당겨졌으므로(justify-content:flex-start) 남은 폭은 항상 충분하고,
       아주 좁은 화면에서만 3번 카드와 겹침이 생기므로 그때만 .mt-tight 로 내용을 살짝 압축한다 */
  fitMissionTracker() {
    const el = document.getElementById('scr-lobby');
    if (!el) return;
    const mt = el.querySelector('.lb-mission');
    if (!mt) return;
    const btns = el.querySelectorAll('.lb-daily .daily-btn');
    const mail = btns[0], quest = btns[btns.length - 1];
    if (!mail || !quest) return;
    const rot = (window.matchMedia && window.matchMedia('(orientation:portrait) and (max-width:700px)').matches);
    const lx = n => { let x = 0, cur = n; while (cur && cur !== el) { x += cur.offsetLeft; cur = cur.offsetParent; } return x; };
    let left, right;
    if (!rot) {
      const sr = el.getBoundingClientRect();
      left = mail.getBoundingClientRect().left - sr.left;
      right = quest.getBoundingClientRect().right - sr.left;
    } else {
      left = lx(mail); right = lx(quest) + quest.offsetWidth;
    }
    const w = Math.max(0, right - left);
    mt.style.left = left.toFixed(2) + 'px';
    mt.style.right = 'auto';
    mt.style.width = w.toFixed(2) + 'px';
    /* 3번 영웅 카드 오른쪽 끝과의 여유 — 모자라면 내용 압축(정렬 기준은 그대로 유지) */
    const party = el.querySelector('.lb-party');
    const cards = el.querySelectorAll('.lb-party .pcard');
    const last = cards[cards.length - 1];
    const rootPx = parseFloat(getComputedStyle(document.documentElement).fontSize) || 11;
    let room = Infinity;
    if (party && last) {
      const cardRight = rot ? lx(last) + last.offsetWidth : (last.getBoundingClientRect().right - el.getBoundingClientRect().left);
      room = left - cardRight;
    }
    mt.classList.toggle('mt-tight', room < 0.4 * rootPx);
    /* 웹폰트(woff)가 늦게 로드돼 우편·임무 버튼 폭이 바뀌면 한 번 더 맞춘다 */
    const api = (typeof UI !== 'undefined') ? UI : this;
    if (api && !api._mtFontHook && document.fonts) {
      api._mtFontHook = true;
      const refit = () => { if (api.cur === 'lobby' && api.fitMissionTracker) api.fitMissionTracker(); };
      if (document.fonts.ready && document.fonts.ready.then) document.fonts.ready.then(refit);
      if (document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', refit);
    }
  },
  claimDailyMission(id) { this.claimQuestMission('daily', id); },
  claimDailyBonus() { this.claimQuestBonus('daily'); },
  /* 2026-12-30 퀘스트 보상 일괄 받기 — 기존 개별 수령 로직(State.claimAllQuests)을 그대로 사용해 차감·중복 차단 유지 */
  async claimAllQuests() {
    const srv = !!(State.exServerMode && State.exServerMode());
    if (srv) {
      if (this._claimAllBusy) return;
      this._claimAllBusy = true;
      const out = { ok:false, count:0, gold:0, gems:0, attendance:0, missions:0, bonuses:0 };
      try {
        const a = State.attendanceInfo();
        if (a.claimable) { const ar = await State.serverClaimAttendance(); if (ar && ar.ok) { out.count++; out.attendance++; out.gold += ar.gold || 0; out.gems += ar.gems || 0; } }
        for (const kind of ['daily', 'weekly', 'monthly']) {
          let q = State.questInfo(kind);
          if (!q) continue;
          for (const m of q.missions) {
            if (!m.claimable) continue;
            const mr = await State.serverClaimQuestMission(kind, m.id);
            if (mr && mr.ok) { out.count++; out.missions++; out.gold += mr.gold || 0; out.gems += mr.gems || 0; }
            q = State.questInfo(kind);
          }
          if (q && q.bonus.claimable) {
            const br = await State.serverClaimQuestBonus(kind);
            if (br && br.ok) { out.count++; out.bonuses++; out.gold += br.gold || 0; out.gems += br.gems || 0; }
          }
        }
      } finally { this._claimAllBusy = false; }
      out.ok = out.count > 0;
      if (!out.ok) { SFX.back(); this.toast('받을 수 있는 퀘스트 보상이 없습니다', 'bad'); return; }
      SFX.loot();
      const parts = []; if (out.gold) parts.push(`+${fmt(out.gold)} G`); if (out.gems) parts.push(`${GEM_ICO}+${out.gems}`);
      this.toast(`퀘스트 보상 ${out.count}건 일괄 수령 · ${parts.join(' · ')}`, 'good');
      this.renderDaily(true); HUD.sync();
      if (this.cur === 'lobby') { try { renderLobby(); } catch (e) {} }
      return out;
    }
    const r = State.claimAllQuests();
    if (!r.ok) { SFX.back(); this.toast('받을 수 있는 퀘스트 보상이 없습니다', 'bad'); return; }
    SFX.loot();
    const parts = []; if (r.gold) parts.push(`+${fmt(r.gold)} G`); if (r.gems) parts.push(`${GEM_ICO}+${r.gems}`);
    this.toast(`퀘스트 보상 ${r.count}건 일괄 수령 · ${parts.join(' · ')}`, 'good');
    this.renderDaily(true); HUD.sync();
    if (this.cur === 'lobby') { try { renderLobby(); } catch (e) {} }
  },

  /* ---------- 2026-12-29 전 유저 공지·보상 우편함 — 로컬 샘플 공지 + 탑 우편함(towerMail) 통합 ----------
     · 개별 받기 / 모두 받기 / 중복 수령 차단(claimed) / 가방 만석 시 장비 우편은 안전 유지 ---------- */
  _mailModalOpen() { try { return !!document.querySelector('#modal-root .modal-panel[data-modal="mail"]'); } catch (e) { return false; } },
  openMail() {
    SFX.click();
    this.renderMail(false);
    /* 2026-12-31 012 (C-01): 우편함 열기 시 서버 mail_inbox 즉시 재조회 → 도착한 고용 수익 우편 반영 */
    if (typeof State.exServerMode === 'function' && State.exServerMode() && typeof State.refreshMailInbox === 'function') {
      Promise.resolve().then(() => State.refreshMailInbox(true)).then(r => {
        if (r && r.ok && r.changed) {
          if (this._mailModalOpen()) this.renderMail(true);
          if (this.cur === 'lobby') { try { renderLobby(); } catch (e) {} }
        }
      }).catch(() => {});
    }
  },
  closeMail() { SFX.back(); this.closeModal(); if (this.cur === 'lobby') renderLobby(); },
  mailRowHTML(e) {
    const rewards = [];
    if (e.gems) rewards.push(`<span class="ml-rw ml-gem">${GEM_ICO}<b>${fmt(e.gems)}</b></span>`);
    if (e.gold) rewards.push(`<span class="ml-rw ml-gold"><i class="ci ci-coin"></i><b>${fmt(e.gold)}</b></span>`);
    if (e.item) {
      const it = e.item;
      const sl = SLOT[it.slot] || SLOT.weapon;
      rewards.push(`<span class="ml-rw ml-item g${it.grade}"><span class="ml-it-ico g${it.grade}"><img src="assets/${sl.icon}.webp" alt=""></span><b class="ml-it-name">${escAttr(State.displayName(it))}</b><em class="grade g${it.grade}">${GRADES[it.grade].name}</em></span>`);
    }
    const expTxt = e.expiresAt ? `${fmtMailDate(e.expiresAt)}까지` : '기한 없음';
    const state = e.claimed ? `<span class="ml-done q-done">수령 완료</span>`
      : (e.expired ? `<span class="ml-exp">기간 만료</span>`
        : `<button class="btn btn-ember btn-s ml-claim" data-claim="${escAttr(e.id)}" onclick="UI.mailClaim('${e.id}')">받기</button>`);
    /* 2026-12-31 012: 서버 우편 kind='reward'(010 고용 수익) → '보상' 라벨 */
    const kindTxt = e.source === 'tower' ? '던전' : (e.kind === 'gear' ? '장비' : (e.kind === 'reward' ? '보상' : '공지'));
    const kindCls = e.source === 'tower' ? 'tower' : (e.kind === 'gear' ? 'gear' : (e.kind === 'reward' ? 'reward' : 'notice'));
    return `<div class="ml-row${e.claimed ? ' claimed' : ''}${e.expired ? ' expired' : ''}" data-mail="${escAttr(e.id)}" data-source="${e.source}">
      <span class="ml-badge ${kindCls}">${kindTxt}</span>
      <span class="ml-main"><span class="ml-title">${escAttr(e.title)}</span><span class="ml-desc">${escAttr(e.body || '')}</span></span>
      <span class="ml-rws">${rewards.join('')}</span>
      <span class="ml-side"><em class="ml-exp-t">${expTxt}</em>${state}</span>
    </div>`;
  },
  renderMail(quiet) {
    const list = State.mailEntries();
    const n = list.filter(e => !e.claimed && !e.expired).length;
    const rows = list.length ? list.map(e => this.mailRowHTML(e)).join('') : `<div class="ml-empty">${ICON.plus}<span>우편함이 비어 있습니다</span></div>`;
    const html = `
      <div class="modal-top"><h3>우편함</h3><span class="ml-count">미수령 <b>${n}</b>통</span><button class="modal-close" onclick="UI.closeMail()">${ICON.close}</button></div>
      <div class="modal-body ml-body">
        <div class="ml-list">${rows}</div>
        <div class="dlg-act ml-act">
          <button class="btn btn-iron btn-m ml-close" onclick="UI.closeMail()">닫기</button>
          <button class="btn btn-ember btn-m ml-all" onclick="UI.mailClaimAll()" ${n > 0 ? '' : 'disabled'}>모두 받기${n > 0 ? ` (${n})` : ''}</button>
        </div>
      </div>`;
    this.openModal(html, !!quiet, 'mail');
  },
  /* 2026-12-31 012 (C-01): 서버 우편(source='server')은 rpc_claim_mail 로 수령 — 연타 방지(busy) + 로컬 gold/gems 즉시 반영 */
  async mailClaim(id) {
    const e = State.mailEntries().find(x => x.id === id);
    if (!e) { SFX.back(); this.toast('우편을 찾을 수 없습니다', 'bad'); return; }
    if (e.source === 'server') {
      if (this._mailBusy) return;
      this._mailBusy = true;
      try {
        document.querySelectorAll('#modal-root .ml-claim, #modal-root .ml-all').forEach(b => { b.disabled = true; });
        const r = await State.serverClaimMail(id);
        if (!r || !r.ok) {
          SFX.back(); this.toast((r && r.msg) || '우편을 받을 수 없습니다', 'bad');
          if (this._mailModalOpen()) this.renderMail(true);
          return;
        }
        SFX.loot();
        const parts = []; if (r.gems) parts.push(`${GEM_ICO}+${fmt(r.gems)}`); if (r.gold) parts.push(`+${fmt(r.gold)} G`); if (r.item) parts.push(State.displayName(r.item));
        this.toast(`우편 수령 · ${parts.join(' · ')}`, 'good');
        HUD.sync();
        if (this._mailModalOpen()) this.renderMail(true);
        if (this.cur === 'lobby') renderLobby();
      } finally { this._mailBusy = false; }
      return;
    }
    if (this._mailBusy) return;
    const r = State.mailClaim(id);
    if (!r.ok) { SFX.back(); this.toast(r.msg || '우편을 받을 수 없습니다', 'bad'); return; }
    SFX.loot();
    const parts = []; if (r.gems) parts.push(`${GEM_ICO}+${fmt(r.gems)}`); if (r.gold) parts.push(`+${fmt(r.gold)} G`); if (r.item) parts.push(State.displayName(r.item));
    this.toast(`우편 수령 · ${parts.join(' · ')}`, 'good');
    HUD.sync(); this.renderMail(true); if (this.cur === 'lobby') renderLobby();
  },
  /* 일괄 수령 — 로컬 우편(State.mailClaimAll) + 서버 우편(State.serverClaimMail 순차) 모두 처리 */
  async mailClaimAll() {
    if (this._mailBusy) return;
    this._mailBusy = true;
    try {
      document.querySelectorAll('#modal-root .ml-claim, #modal-root .ml-all').forEach(b => { b.disabled = true; });
      const localR = State.mailClaimAll();
      const srvList = State.mailEntries().filter(e => e.source === 'server' && !e.claimed && !e.expired);
      let claimed = localR.ok ? localR.claimed : 0, gems = localR.gems || 0, gold = localR.gold || 0, items = localR.items || 0, srvFull = 0;
      for (const e of srvList) {
        const r = await State.serverClaimMail(e.id);
        if (r && r.ok) { claimed++; gems += r.gems || 0; gold += r.gold || 0; if (r.item) items++; }
        else if (r && r.full) srvFull++;
      }
      if (!claimed) {
        SFX.back(); this.toast((localR.full || srvFull) ? '가방이 가득 찼습니다 — 빈 칸을 만든 뒤 다시 받으세요' : '받을 우편이 없습니다', 'bad');
        if (this._mailModalOpen()) this.renderMail(true);
        return;
      }
      SFX.loot();
      const parts = [`${claimed}통`]; if (gems) parts.push(`${GEM_ICO}+${fmt(gems)}`); if (gold) parts.push(`+${fmt(gold)} G`); if (items) parts.push(`장비 ${items}개`);
      const remain = State.mailUnclaimedCount();
      this.toast(`우편 모두 받기 · ${parts.join(' · ')}${remain ? ` · ${remain}통 남음` : ''}`, 'good');
      HUD.sync();
      if (this._mailModalOpen()) this.renderMail(true);
      if (this.cur === 'lobby') renderLobby();
    } finally { this._mailBusy = false; }
  },

  openSettings() { SFX.click(); this.sel.resetArmed = false; this.openModal(this.settingsHTML(), false, 'settings'); },
  /* 2026-12-30 스플래시 로딩 — 0% → 100% (rAF · 약 1.25초) · 완료되면 타이틀로 자동 전환 · 2026-12-31 013 클릭 스킵 불가 */
  _bootRaf: 0, _bootTimer: 0, _bootFinish: null,
  _bootStart() {
    this._bootStop();
    const DUR = 1250;
    const t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    const fill = document.getElementById('boot-fill'), pct = document.getElementById('boot-pct');
    const self = this;
    let done = false;
    const finish = () => {
      if (done) return; done = true;
      self._bootStop(); self._bootFinish = null;
      if (self.cur !== 'boot') return;   /* 그 사이 다른 화면으로 이동했으면(자동 테스트 등) 건드리지 않는다 */
      if (fill) fill.style.width = '100%';
      if (pct) pct.textContent = '100%';
      self.show('title');
    };
    this._bootFinish = finish;
    const tick = (now) => {
      if (done) return;
      if (self.cur !== 'boot') { done = true; self._bootStop(); return; }
      const t = Math.max(0, Math.min(1, (((now == null ? Date.now() : now)) - t0) / DUR));
      const p = Math.round(t * 100);
      if (fill) fill.style.width = p + '%';
      if (pct) pct.textContent = p + '%';
      if (t >= 1) { finish(); return; }
      self._bootRaf = requestAnimationFrame(tick);
    };
    this._bootRaf = requestAnimationFrame(tick);
    this._bootTimer = setTimeout(finish, DUR + 350);   /* rAF 가 멈춘 환경 폴백 */
  },
  _bootStop() {
    if (this._bootRaf) { try { cancelAnimationFrame(this._bootRaf); } catch (e) {} this._bootRaf = 0; }
    if (this._bootTimer) { try { clearTimeout(this._bootTimer); } catch (e) {} this._bootTimer = 0; }
  },
  settingsAccountHTML() {
    if (!AUTH.server || AUTH.phase !== 'ready') return '';
    if (AUTH.session) {
      return `
        <div class="sec-title">계정<i class="rule"></i></div>
        <div class="set-acct">
          <span class="set-acct-id"><span class="g-tile g-tile-s">${GOOGLE_G}</span><span class="set-acct-email">${escAttr(AUTH.label())}</span></span>
          <button class="btn btn-iron btn-s" onclick="UI.signOut()" ${AUTH.busy ? 'disabled' : ''}>로그아웃</button>
        </div>${this.settingsAdminHTML()}`;
    }
    return `
      <div class="sec-title">계정<i class="rule"></i></div>
      <div class="set-acct">
        <span class="set-acct-state">로그인하지 않음</span>
        <button class="btn btn-ember btn-s btn-google-s" onclick="UI.signInGoogle()" ${AUTH.busy ? 'disabled' : ''}><span class="g-tile g-tile-s">${GOOGLE_G}</span><span>Google로 로그인</span></button>
      </div>`;
  },
  /* 2027-01-02 021 — 설정 모달의 쿠폰 입력 섹션 (서버 검증 rpc_redeem_coupon 전용)
     · 서버 로그인 상태에서만 입력 가능 · 판정·지급은 전부 서버가 한다(활성 쿠폰 0개면 모든 코드가 EC404 안내). */
  settingsCouponHTML() {
    const enabled = !!(AUTH.server && AUTH.session);
    const onServer = (typeof AUTH.isServerNow === 'function') ? AUTH.isServerNow() : !!AUTH.server;
    const sub = enabled ? '' : (onServer ? 'Google 로그인 후 등록할 수 있습니다.' : '서버에 연결되면 사용할 수 있습니다.');
    return `
        <div class="sec-title">쿠폰 입력<i class="rule"></i></div>
        <div class="set-coupon" id="set-coupon">
          <div class="coupon-row">
            <input class="coupon-input" id="coupon-code" type="text" maxlength="40" placeholder="쿠폰 코드" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="쿠폰 코드" ${enabled ? '' : 'disabled'} onkeydown="if(event.key==='Enter'){event.preventDefault();UI.couponRedeem();}">
            <button class="btn btn-ember btn-s" id="coupon-redeem" onclick="UI.couponRedeem()" ${enabled ? '' : 'disabled'}>등록</button>
          </div>
          <p class="coupon-note">계정당 1회 · 이벤트 쿠폰은 공지로 안내됩니다</p>${sub ? `\n          <p class="coupon-note coupon-sub">${sub}</p>` : ''}
          <p class="coupon-msg" id="coupon-msg" role="status" aria-live="polite"></p>
        </div>`;
  },
  /* 쿠폰 등록 버튼 / Enter — State.redeemCoupon → 서버 응답 메시지를 섹션 안과 토스트로 표시 */
  async couponRedeem() {
    if (this._couponBusy) return;
    const inp = document.getElementById('coupon-code');
    const btn = document.getElementById('coupon-redeem');
    const setMsg = (text, cls) => { if (!msgEl) return; msgEl.textContent = text || ''; msgEl.className = 'coupon-msg' + (cls ? ' ' + cls : ''); };
    const msgEl = document.getElementById('coupon-msg');
    const raw = inp ? String(inp.value || '').trim() : '';
    if (!raw) {
      SFX.back(); setMsg('쿠폰 코드를 입력해 주세요', 'bad');
      if (inp) { try { inp.focus(); } catch (e) {} }
      return;
    }
    this._couponBusy = true;
    if (btn) btn.disabled = true;
    if (inp) inp.readOnly = true;
    setMsg('쿠폰 확인 중…', 'wait');
    let r;
    try { r = await State.redeemCoupon(raw); } catch (e) { r = { ok:false, msg:(e && e.message) || '쿠폰을 등록하지 못했습니다' }; }
    this._couponBusy = false;
    /* 요청 중 모달이 닫혔거나 다시 그려졌을 수 있으니 현재 DOM 기준으로만 표시한다 */
    const curInp = document.getElementById('coupon-code');
    const curBtn = document.getElementById('coupon-redeem');
    const curMsg = document.getElementById('coupon-msg');
    const paint = (text, cls) => { if (!curMsg) return; curMsg.textContent = text || ''; curMsg.className = 'coupon-msg' + (cls ? ' ' + cls : ''); };
    if (curBtn) curBtn.disabled = false;
    if (curInp) curInp.readOnly = false;
    if (!r || !r.ok) {
      SFX.back();
      const m = (r && r.msg) || '쿠폰을 등록하지 못했습니다';
      paint(m, 'bad');
      this.toast(escAttr(m), 'bad');
      if (curInp) { try { curInp.focus(); } catch (e) {} }
      return;
    }
    SFX.coin();
    const parts = [];
    if (r.gold > 0) parts.push(`+${fmt(r.gold)} G`);
    if (r.gems > 0) parts.push(`+${fmt(r.gems)} 다이아`);
    const line = `쿠폰 등록 완료${r.title ? ' · ' + r.title : ''}${parts.length ? ' · ' + parts.join(' · ') : ''}`;
    paint(line, 'good');
    if (curInp) curInp.value = '';
    try { HUD.sync(); } catch (e) {}
    this.toast(escAttr(line), 'good');
  },
  /* 2026-12-29 관리자 테스트(5001) 전용 — isAdminTester() 일 때만 계정 섹션 아래 버튼 노출 */
  settingsAdminHTML() {
    if (!isAdminTester()) return '';
    return `
        <div class="sec-title">관리자 테스트<i class="rule"></i></div>
        <div class="set-admin">
          <button class="btn btn-ember btn-s set-admin-charge" id="admin-test-charge" onclick="UI.adminCharge()">[TEST] 골드·다이아 무제한 충전</button>
        </div>`;
  },
  /* 설정 모달의 [TEST] 버튼 — 누를 때마다 즉시 999,999,999 G · 999,999 ◆ 로 리필 */
  adminCharge() {
    const r = adminRefillResources({ forceToast: true });
    if (!r || !r.ok) { SFX.back(); return r; }
    SFX.coin();
    return r;
  },
  settingsHTML() {
    const st = State.world.stats;
    const bgmOn = State.settings.bgmOn === true;
    const audioOn = State.settings.audio === true;
    const bgmVol = Math.max(0, Math.min(100, Math.round(Number.isFinite(Number(State.settings.bgmVol)) ? Number(State.settings.bgmVol) : 35)));
    /* 2026-12-30 설정 모달에서 언제든 캐릭터 선택 · 서버 선택으로 이동 */
    const nav = State.hasSave ? `<div class="set-headnav"><button class="btn btn-iron btn-s set-nav-btn" id="set-go-charsel" onclick="UI.toCharSelect()">캐릭터 선택</button><button class="btn btn-iron btn-s set-nav-btn" id="set-go-server" onclick="UI.toServerSelect()">서버 선택</button></div>` : '';
    return `
      <div class="modal-top"><h3>설정</h3>${nav}<button class="modal-close" onclick="UI.closeModal()">${ICON.close}</button></div>
      <div class="modal-body set-body">
        <div class="set-row"><span>효과음</span>
          <button class="toggle-btn ${audioOn ? 'on' : ''}" onclick="UI.modalToggleAudio()" aria-label="효과음"></button></div>
        <div class="set-row set-bgm-row"><span>배경음악 <em class="set-sub">BGM</em></span>
          <span class="set-bgm-ctl">
            <input class="set-range" id="bgm-vol" type="range" min="0" max="100" step="1" value="${bgmVol}" style="--p:${bgmVol}%" oninput="UI.modalBgmVol(this.value)" aria-label="BGM 음량">
            <em class="set-vol-val" id="bgm-vol-val">${bgmVol}%</em>
            <button class="toggle-btn bgm-toggle ${bgmOn ? 'on' : ''}" id="bgm-toggle" onclick="UI.modalToggleBgm()" aria-label="배경음악"></button>
          </span></div>
        <div class="set-row"><span>화면 방향 반전 <em class="set-sub">왼손 · 반대 방향</em></span>
          <button class="toggle-btn rot-toggle ${State.settings.rotCcw ? 'on' : ''}" onclick="UI.modalToggleRot()" aria-label="화면 방향 전환"></button></div>
        <p class="dlg-msg">파티 Lv.${State.profile.level} · 전투력 ${fmt(State.cp())} · 처치 ${st.kills} · 클리어 ${State.world.cleared.length}/60 · 보유 장비 ${State.inv.bag.length}/${State.bagMax()}</p>
        ${this.settingsAccountHTML()}
        ${this.settingsCouponHTML()}
        <div class="sec-title">데이터<i class="rule"></i></div>
        ${this.sel.resetArmed
          ? `<p class="dlg-msg danger">정말 모든 저장 데이터(파티·장비·특성)를 지웁니다. 되돌릴 수 없습니다.</p>
             <div class="dlg-act"><button class="btn btn-iron btn-m" onclick="UI.resetCancel()">취소</button><button class="btn btn-ember btn-m danger" onclick="UI.resetConfirm()">정말 초기화</button></div>`
          : `<div class="dlg-act"><button class="btn btn-iron btn-s" id="tut-restart" onclick="UI.tutRestart()">튜토리얼 다시 보기</button><button class="btn btn-iron btn-s danger-ink" onclick="UI.resetArm()">저장 데이터 초기화</button></div>`}
      </div>`;
  },
  modalToggleAudio() { this.toggleSfxOnly(); this.openModal(this.settingsHTML(), false, 'settings'); },
  /* 2026-12-29 v1.0.2: BGM 전용 ON/OFF (ec_settings.bgmOn) — 효과음 토글과 별개
     2026-12-30 수정: BGM 을 ON 하면 효과음(SFX)도 함께 켜고 마스터 음소거(BGM.muted)를 해제해 타격음이 바로 나오게 연동 · OFF 는 BGM 만 끈다 */
  modalToggleBgm() {
    const on = !(State.settings.bgmOn === true);
    State.settings.bgmOn = on;
    if (on) {
      State.settings.audio = true;
      SFX.enabled = true;
    }
    if (typeof BGM !== 'undefined') {
      if (on) { BGM.setMuted(false); BGM.setEnabled(true); }
      else BGM.setEnabled(false);
    }
    State.saveSettings();
    if (on) SFX.init();
    SFX.click();
    HUD.sync();
    this.openModal(this.settingsHTML(), false, 'settings');
  },
  /* BGM 음량 슬라이더 (ec_settings.bgmVol 0~100) — 드래그 중 모달 재렌더 없이 라벨만 갱신 */
  modalBgmVol(v) {
    const n = Math.max(0, Math.min(100, Math.round(Number(v) || 0)));
    State.settings.bgmVol = n;
    if (typeof BGM !== 'undefined') BGM.setVolume(n / 100);
    State.saveSettings();
    const lab = document.getElementById('bgm-vol-val'); if (lab) lab.textContent = n + '%';
    const rng = document.getElementById('bgm-vol'); if (rng) rng.style.setProperty('--p', n + '%');
  },
  /* 2026-12-29 화면 방향 전환 — 자동 devicemotion 뒤집기 제거 후 유일한 방향 스위치 (기본 +90° · 켜면 -90°) */
  modalToggleRot() {
    const ccw = State.setRotCcw(!(State.settings && State.settings.rotCcw));
    if (typeof window.applyScreenDir === 'function') window.applyScreenDir();
    SFX.click();
    this.openModal(this.settingsHTML(), false, 'settings');
    this.toast(ccw ? '화면 방향을 반대로 바꿨습니다 (왼손)' : '화면 방향을 기본으로 되돌렸습니다');
  },
  resetArm() { SFX.click(); this.sel.resetArmed = true; this.openModal(this.settingsHTML(), false, 'settings'); },
  resetCancel() { SFX.back(); this.sel.resetArmed = false; this.closeModal(); },
  resetConfirm() {
    State.reset(); State.hasSave = false; this.closeModal(); SFX.back();
    this.toast('모든 데이터가 초기화되었습니다', 'bad'); this.show('title');
  },
};

/* =========================================================
   HUD & shared chrome
   ========================================================= */
const HUD = {
  sync() {
    if (!State.profile) return;
    document.querySelectorAll('.js-gold').forEach(e => e.textContent = fmt(State.profile.gold));
    document.querySelectorAll('.js-gems').forEach(e => e.textContent = fmt(State.profile.gems));
    document.querySelectorAll('.js-lv').forEach(e => e.textContent = 'Lv.' + State.profile.level);
    document.querySelectorAll('.js-cp').forEach(e => e.textContent = fmt(State.cp()));
    document.querySelectorAll('.js-audio').forEach(e => { const on = !!(State.settings && (State.settings.audio === true || State.settings.bgmOn === true)); e.classList.toggle('off', !on); e.innerHTML = on ? ICON.audioOn : ICON.audioOff; });
  },
};

/* unspent stat-point badges (lobby main hero card · dock 영웅 button · inventory 찍기 button) —
   update them in place whenever statPts changes or a modal closes, so they never stay stale. */
function syncStatPtsBadges() {
  if (!State.profile) return;
  const pts = State.statPts();
  document.querySelectorAll('#scr-lobby .pcard.main').forEach(card => {
    let b = card.querySelector('.pc-pts');
    if (pts > 0) {
      if (!b) { b = document.createElement('span'); b.className = 'pc-pts'; card.insertBefore(b, card.firstChild); }
      b.textContent = '+' + pts;
    } else if (b) b.remove();
  });
  document.querySelectorAll('#scr-lobby .lb-dock .dock-btn').forEach(btn => {
    if (btn.getAttribute('onclick') !== 'UI.openHeroes()') return;
    let b = btn.querySelector('.db-badge');
    if (pts > 0) {
      if (!b) { b = document.createElement('em'); b.className = 'db-badge'; btn.appendChild(b); }
      b.textContent = '+' + pts;
    } else if (b) b.remove();
  });
  /* 도감 동 버튼: 받을 수 있는 몬스터 도감 보상 수 (수령 가능할 때만 표시) */
  const claimable = typeof State.codexClaimableCount === 'function' ? State.codexClaimableCount() : 0;
  document.querySelectorAll('#scr-lobby .lb-dock .dock-btn').forEach(btn => {
    if (btn.getAttribute('onclick') !== 'UI.openCodex()') return;
    let b = btn.querySelector('.db-reward');
    if (claimable > 0) {
      if (!b) { b = document.createElement('em'); b.className = 'db-reward'; btn.appendChild(b); }
      b.textContent = String(claimable);
    } else if (b) b.remove();
  });
  document.querySelectorAll('#scr-inventory .stat-panel').forEach(panel => {
    const b = panel.querySelector('.stat-pts');
    /* 2026-12-28: 읽기 전용(고용 캐릭터) 탭에서는 스탯 포인트 배지를 만들지 않는다 (숨김) */
    if (panel.classList.contains('ro')) { if (b) b.remove(); return; }
    if (pts > 0) {
      if (b) { const nb = b.querySelector('b'); if (nb) nb.textContent = '+' + pts; }
      else {
        const grid = panel.querySelector('.stat-grid');
        if (grid) grid.insertAdjacentHTML('beforebegin', `<button class="stat-pts" onclick="UI.openHeroes(0)"><span>스탯 포인트</span><b>+${pts}</b><em>찍기</em></button>`);
      }
    } else if (b) b.remove();
  });
}

function topbar(opts) {
  opts = opts || {};
  return `<header class="topbar">
    ${opts.back ? `<button class="tb-back" onclick="${opts.backFn || 'UI.back()'}">${ICON.back}<span>뒤로</span></button>` : ''}
    ${opts.brand ? `<div class="brand">${CREST}<span class="brand-name">에클립스 크로니클</span></div>` : ''}
    ${opts.title ? `<div class="tb-title"><i class="tb-orn"></i><span>${opts.title}</span><i class="tb-orn r"></i></div>` : ''}
    ${(!opts.back && !opts.brand && !opts.title) ? `<div class="brand">${CREST}<span class="brand-name">에클립스 크로니클</span></div>` : ''}
    ${opts.nick ? ((State.profile && (!State.hasNickname() || State.profile.nickDup))
      ? `<button class="tb-nick" onclick="UI.openNickModal('lobby')" aria-label="${State.hasNickname() ? '닉네임 다시 설정' : '닉네임 설정'}" title="${State.hasNickname() ? '서버에 이미 사용 중인 닉네임입니다 — 눌러서 다시 설정' : '눌러서 닉네임 설정'}"><span class="tb-nick-name">${escAttr(State.nickname())}</span>${PENCIL}</button>`
      : `<span class="tb-nick-ro" aria-label="닉네임"><span class="tb-nick-name">${escAttr(State.nickname())}</span></span>`) : ''}
    <div class="tb-spacer"></div>
    <div class="res-plate res-gold">${ICON.coin}<b class="js-gold">0</b></div>
    <div class="res-plate res-gem">${GEM_ICO}<b class="js-gems">0</b></div>
    <div class="res-plate res-cp"><span class="rp-lv js-lv">Lv.1</span><i class="rp-sep"></i><span class="rp-k">CP</span><b class="js-cp">0</b></div>
    <button class="tb-audio js-audio${(State.settings && (State.settings.audio === true || State.settings.bgmOn === true)) ? '' : ' off'}" onclick="UI.toggleAudio()" aria-label="사운드">${(State.settings && (State.settings.audio === true || State.settings.bgmOn === true)) ? ICON.audioOn : ICON.audioOff}</button>
    ${opts.settings ? `<button class="tb-settings" onclick="UI.openSettings()" title="설정" aria-label="설정"><img src="assets/ic_menu_gear.webp" alt=""></button>` : ''}
  </header>`;
}

/* ---------- item detail (Cinder tooltip body) ---------- */
/* +15 무기 각성 = 생명력 흡수 +10% (능력치 목록에 담백한 1줄로 표시) */
function drainStatSpan(item) {
  return (item && item.slot === 'weapon' && (item.enh | 0) >= ENH_MAX)
    ? `<span class="dt-st dt-drain">생명력 흡수 <b>+${WEAPON_AWAKEN_DRAIN}%</b></span>` : '';
}
/* 2026-12-29 +15강 갑옷 각성 = 추가 피해 감소 +10% — 고정 능력치 줄의 피해 감소 값에 담백하게 "(+10% 포함)" */
function armorAwakenNote(item, k) {
  return (k === 'dmgReduce' && item && item.slot === 'armor' && (item.enh | 0) >= ENH_MAX)
    ? ` <em class="dt-inc">(+${ARMOR_AWAKEN_DMG_REDUCE}% 포함)</em>` : '';
}
function itemBaseStatsHtml(item) {
  const base = itemBaseStats(item);
  return Object.keys(base).map(k => {
    const v = base[k];
    return `<span class="dt-st">${BASE_STAT_DEFS[k].name} <b>${v < 0 ? '-' : '+'}${fmtStatNum(k, Math.abs(v))}</b>${armorAwakenNote(item, k)}</span>`;
  }).join('') + drainStatSpan(item);
}
function itemDetailCore(item) {
  const G = GRADES[item.grade];
  const base = itemBaseStats(item);
  const bonusHtml = (item.bonus || []).map(b => {
    const D = STAT_DEFS[b.k], v = b.v;
    if (!D) return '';
    const r = v / G.max;
    const hi = (v >= G.max || r >= 0.95) ? 'max' : (r >= 0.80 ? 'hi' : '');
    return `<div class="bl ${hi}"><span>${D.name}${v >= G.max ? '<i class="bl-star">★</i>' : ''}</span><b>${D.fmt(v)}</b></div>`;
  }).join('');
  const bp = itemBaseStatsHtml(item);
  const sk = item.skill ? ITEM_SKILL_MAP[item.skill.id] : null;
  const skillHtml = sk ? `<div class="dt-skill"><img src="assets/${sk.icon}.webp"><div><div class="ds-name">${sk.name} <span>Lv.${item.skill.lv}</span></div><div class="ds-desc">${State.itemSkillDesc(item)}</div></div></div>` : '';
  const TI = tierInfoOfBase(item.baseKey);
  const tierHtml = TI ? `<span class="dt-tier t${TI.tier}">${TI.label}</span>` : '';
  const g15Reward = isPlus15RewardEntry({ kind:'gear', grade:item.grade, enh:item.enh }) ? `<div class="dt-codex15">도감 등록 보상 · 스탯 <b>+1 P</b> · 특성 <b>+1 P</b></div>` : '';
  return `
    <div class="dt-head">
      <div class="dt-ico g${item.grade}"><img src="assets/${SLOT[item.slot].icon}.webp"></div>
      <div class="dt-id">
        <div class="dt-name g${item.grade}">${item.name}${item.enh > 0 ? ' +' + item.enh : ''}</div>
        <div class="dt-meta"><span class="grade g${item.grade}">${G.name}</span>${tierHtml}<span class="dt-type">${SLOT[item.slot].name} · Lv.${item.ilvl}</span><span class="dt-pw">전투력 <b>${fmt(State.itemPower(item))}</b></span></div>
      </div>
    </div>
    ${skillHtml}${g15Reward}
    <div class="dt-label">고정 능력치${item.enh > 0 ? ` <em>(+${item.enh} 강화)</em>` : ''}<i></i></div>
    <div class="dt-base">${bp}</div>
    <div class="dt-label">랜덤 옵션 · ${G.name} 1~${G.max}<i></i></div>
    <div class="dt-bonus">${bonusHtml}</div>`;
}

/* =========================================================
   ADMIN TEST (2026-12-29) — 관리자 테스트 계정 전용 무제한 골드·다이아
   · 출시 전 정리: ADMIN_TEST_EMAILS 를 빈 배열 [] 로 바꾸면 자동 충전·설정 버튼·직접 호출이
     모두 완전히 사라진다(화이트리스트 한 줄 제거).
   · 서버 모드(EclipseBackend.isServer()) + Google 로그인 세션 이메일이 화이트리스트와
     완전 일치(대소문자 무시)할 때만 true. 게스트 · 비로그인 · 다른 구글 계정 ·
     피클 미니앱(로컬 모드)에서는 항상 false (UI 노출 0 · 함수 호출 차단).
   ========================================================= */
/* 2026-12-30 출시 잠금: ADMIN_TEST_EMAILS = [] — 5001 무제한 골드·다이아 치트 해제.
   자동 충전·설정 버튼·직접 호출 모두 비활성(빈 화이트리스트). */
const ADMIN_TEST_EMAILS = [];
const ADMIN_TEST_GOLD = 999999999;
const ADMIN_TEST_GEMS = 999999;

function isAdminTester() {
  try {
    const B = (typeof window !== 'undefined') ? window.EclipseBackend : null;
    if (!B || typeof B.isServer !== 'function' || !B.isServer()) return false;
    if (typeof AUTH === 'undefined' || !AUTH || !AUTH.session) return false;
    const s = AUTH.session;
    /* publicSession(): { userId, email, ... } · 원본 세션 호환: s.user.email · JWT 폴백: AUTH.emailOf */
    const raw = s.email || (s.user && s.user.email) || (typeof AUTH.emailOf === 'function' ? AUTH.emailOf(s) : '') || '';
    const email = String(raw).trim().toLowerCase();
    if (!email) return false;
    return ADMIN_TEST_EMAILS.some(e => String(e == null ? '' : e).trim().toLowerCase() === email);
  } catch (e) { return false; }
}

/* 관리자 테스트 전용 골드·다이아 최대 리필 — 비관리자 호출은 항상 차단({ ok:false, reason:'ADMIN_ONLY' }) */
function adminRefillResources(opts) {
  if (!isAdminTester()) return { ok: false, reason: 'ADMIN_ONLY' };
  if (typeof State === 'undefined' || !State.profile) return { ok: false, reason: 'NO_PROFILE' };
  const p = State.profile;
  const curGold = Math.max(0, Math.floor(Number(p.gold) || 0));
  const curGems = Math.max(0, Math.floor(Number(p.gems) || 0));
  const gold = Math.max(curGold, ADMIN_TEST_GOLD);
  const gems = Math.max(curGems, ADMIN_TEST_GEMS);
  const changed = gold !== curGold || gems !== curGems;
  if (changed) {
    p.gold = gold; p.gems = gems;
    try { State.save(); } catch (e) {}
  }
  try { HUD.sync(); } catch (e) {}
  const wantToast = (opts && opts.forceToast) ? true : (changed && !(opts && opts.silent));
  if (wantToast) { try { UI.toast('관리자 테스트: 골드·다이아 최대 충전', 'good'); } catch (e) {} }
  return { ok: true, changed, gold: p.gold, gems: p.gems };
}

/* 로그인 직후(AUTH.start 세션 확정) · 게임 시작/이어하기 직후 1회 자동 충전 */
function adminAutoChargeOnLogin() {
  if (!isAdminTester()) return null;
  return adminRefillResources();
}

/* =========================================================
   2026-12-31 014 — CloudSync: 클라우드 세이브 자동 복구 · 자동 백업
   · 로그인 직후 loadCloud → 로컬에 캐릭터가 없고(재설치·새 기기) 서버에 있으면 자동 복원
   · 로컬에도 있으면 기기 저장분 유지 — 서버가 '확실히 더 최신(60초+) + 더 진행됨(최고 레벨 이상)'일 때만 서버 채택
   · State.save() → 20초 디바운스 업로드 · visibilitychange(hidden) / pagehide · 로그아웃 직전 플러시
   · 핵심 안전 가드: 로컬 캐릭터가 0개면 saveCloud() 를 절대 호출하지 않는다(서버 세이브 덮어쓰기 사고 방지)
   · 설정 모달의 수동 저장/불러오기 버튼 없음 — 완전 자동 (2026-12-31 사용자 지시)
   ========================================================= */
const CloudSync = {
  KEY_UPDATED_AT: 'ec_cloud_updated_at',
  DEBOUNCE_MS: 20000,
  INITIAL_MS: 4000,
  _timer: 0, _dirty: false, _busy: false, _again: false, _syncing: false, _ready: false, _restoring: false,
  _lastSavedAt: 0, _lastError: '',

  backend() { return (typeof window !== 'undefined' && window.EclipseBackend) ? window.EclipseBackend : null; },
  enabled() {
    const B = this.backend();
    if (!B || typeof B.saveCloud !== 'function' || typeof B.loadCloud !== 'function') return false;
    if (typeof B.isServer !== 'function' || !B.isServer()) return false;
    return !!(typeof AUTH !== 'undefined' && AUTH && AUTH.session);
  },
  updatedAtLocal() { try { return Number(localStorage.getItem(this.KEY_UPDATED_AT)) || 0; } catch (e) { return 0; } },
  setUpdatedAtLocal(ts) { try { if (ts > 0) localStorage.setItem(this.KEY_UPDATED_AT, String(Math.floor(ts))); } catch (e) {} },
  /* 로그아웃 완료 후 — 대기 중인 예약·상태 초기화 (로컬 세이브는 그대로) */
  reset() { clearTimeout(this._timer); this._timer = 0; this._dirty = false; this._again = false; this._ready = false; this._syncing = false; this._busy = false; },

  schedule(ms) {
    if (!this.enabled()) return;
    if (State.cloudLocalSlotCount() <= 0) return;   /* 빈 로컬 자동 업로드 금지 */
    clearTimeout(this._timer);
    this._timer = setTimeout(() => { this._timer = 0; this.flush('debounce'); }, Math.max(500, Number(ms) || this.DEBOUNCE_MS));
  },
  /* State.save() 끝에서 호출 — 로그인 상태·로컬 캐릭터 있음·로드 중 아님일 때만 20초 디바운스 예약 */
  onLocalSave() {
    if (!this.enabled()) return;
    if (State._loading || this._restoring) return;
    if (State.cloudLocalSlotCount() <= 0) return;
    this._dirty = true;
    if (!this._ready) return;   /* 로그인 직후 첫 동기화가 끝나면 그때 예약된다 */
    this.schedule(this.DEBOUNCE_MS);
  },
  async flush(reason) {
    clearTimeout(this._timer); this._timer = 0;
    if (!this.enabled()) return { ok: false, skipped: true, reason: 'DISABLED' };
    if (!this._ready && reason !== 'logout') return { ok: false, skipped: true, reason: 'NOT_READY' };
    if (this._busy) { this._again = true; return { ok: false, busy: true }; }
    const localSlots = State.cloudLocalSlotCount();
    if (localSlots <= 0) { this._dirty = false; return { ok: false, skipped: true, reason: 'EMPTY_LOCAL' }; }   /* 핵심 가드 */
    let payload = null;
    try { payload = State.exportCloudSnapshot(); } catch (e) { payload = null; }
    if (!payload || !payload.chars || Object.keys(payload.chars).length === 0) {
      this._dirty = false;
      return { ok: false, skipped: true, reason: 'EMPTY_LOCAL' };
    }
    const summary = State.cloudSummary(payload);
    this._busy = true;
    let r = null;
    try { r = await this.backend().saveCloud(payload, summary); }
    catch (e) { r = { ok: false, error: { message: (e && e.message) || 'saveCloud failed' } }; }
    finally { this._busy = false; }
    if (r && r.ok) {
      const ts = Date.parse(r.updatedAt) || Date.now();
      this.setUpdatedAtLocal(ts);
      this._lastSavedAt = ts; this._dirty = false; this._lastError = '';
      if (this._again) { this._again = false; this.schedule(1500); }
      return { ok: true, updatedAt: r.updatedAt, saveVersion: r.saveVersion, slots: r.slots, reason: reason || 'manual' };
    }
    const code = r && r.error && r.error.code;
    this._lastError = (r && r.error && r.error.message) || '클라우드 저장에 실패했습니다';
    this._again = false;
    if (code === 'EC409') { this._dirty = false; return { ok: false, skipped: true, reason: 'EMPTY_OVERWRITE_BLOCKED', error: this._lastError }; }
    return { ok: false, error: this._lastError, code: code || null };
  },
  /* 로그인 세션 확정 직후(AUTH.start) 1회 — 불러오기 → 필요 시 자동 복원 */
  async onLogin() {
    if (!this.enabled()) { this._ready = true; return { ok: false, skipped: true, reason: 'DISABLED' }; }
    if (this._syncing) return { ok: false, busy: true };
    this._syncing = true;
    try {
      let r = null;
      try { r = await this.backend().loadCloud(); }
      catch (e) { r = { ok: false, error: { message: (e && e.message) || 'loadCloud failed' } }; }
      if (!r || !r.ok) {
        this._lastError = (r && r.error && r.error.message) || '클라우드 세이브를 확인하지 못했습니다';
        this._ready = true;
        if (State.cloudLocalSlotCount() > 0) this.schedule(this.INITIAL_MS);
        return { ok: false, error: this._lastError };
      }
      const localSlots = State.cloudLocalSlotCount();
      if (r.exists && r.payload) {
        const serverTs = Date.parse(r.updatedAt) || 0;
        const localTs = this.updatedAtLocal();
        if (localSlots <= 0) {
          /* 재설치·새 기기 — 로컬에 캐릭터가 없으면 서버 세이브를 자동 복원 */
          const imp = State.importCloudSnapshot(r.payload);
          if (imp.ok) {
            this.setUpdatedAtLocal(serverTs || Date.now());
            this._restoring = true;
            try { State.load(); } catch (e) {}
            finally { this._restoring = false; }
            this._lastSavedAt = serverTs; this._dirty = false; this._ready = true;
            try { if (typeof UI !== 'undefined' && UI.toast) UI.toast('클라우드 세이브를 불러왔습니다!', 'good'); } catch (e) {}
            return { ok: true, restored: true, slots: imp.slots, active: imp.active, source: 'empty-local' };
          }
        } else {
          /* 로컬에도 캐릭터 있음 — 빈 덮어쓰기 없음. 서버가 '확실히 더 최신'이고 더 진행됐을 때만 서버 채택 */
          const sum = (r.summary && typeof r.summary === 'object') ? r.summary : {};
          const srvMax = Math.floor(Number(sum.maxLevel) || 0);
          const srvSlots = Math.floor(Number(sum.slots) || 0);
          const localMax = State.cloudMaxLevel();
          const clearlyNewer = serverTs > localTs + 60000;
          if (clearlyNewer && srvSlots > 0 && srvMax >= localMax) {
            const imp = State.importCloudSnapshot(r.payload, { force: true });
            if (imp.ok) {
              this.setUpdatedAtLocal(serverTs);
              this._restoring = true;
              try { State.load(); } catch (e) {}
              finally { this._restoring = false; }
              this._lastSavedAt = serverTs; this._dirty = false; this._ready = true;
              try { if (typeof UI !== 'undefined' && UI.toast) UI.toast('최신 클라우드 세이브를 불러왔습니다!', 'good'); } catch (e) {}
              return { ok: true, restored: true, slots: imp.slots, active: imp.active, source: 'server-newer' };
            }
          } else if (clearlyNewer && srvMax > localMax) {
            try { if (typeof UI !== 'undefined' && UI.toast) UI.toast('다른 기기의 클라우드 세이브가 더 최신입니다', 'bad'); } catch (e) {}
          }
        }
      }
      this._ready = true;
      if (State.cloudLocalSlotCount() > 0) this.schedule(this.INITIAL_MS);   /* 기존 유저 접속 → 자동 백업 */
      return { ok: true, restored: false };
    } finally { this._syncing = false; }
  },
};

/* =========================================================
   AUTH — Google 로그인 UI 상태 (서버 모드 전용)
   · 피클 미니앱 샌드박스(.config 없음 · backend.js 없음): AUTH.backend() 가 null → 기존 타이틀 그대로(로그인 버튼 0개)
   · GitHub Pages(서버 모드): ready 해석 전에는 로딩 자리만 보여 주고, 끝나면 한 번에 최종 UI로 그린다(깜빡임 방지)
   ========================================================= */
const AUTH = {
  phase: 'idle',        // 'idle' | 'loading' | 'ready'
  server: false,
  session: null,        // { userId, email, expiresAt, accessToken } | null
  busy: false,
  cloudSyncing: false,   /* 2026-12-31 014: 로그인 직후 클라우드 세이브 확인·자동 복원 중 — 타이틀 터치 잠금 */
  lastError: '',
  _promise: null,
  _watch: 0,

  backend() { return (typeof window !== 'undefined' && window.EclipseBackend) ? window.EclipseBackend : null; },
  /* config 가 정상이라 init() 이 서버 모드로 올라간 상태 (health probe 결과 전 포함) */
  isServerNow() {
    const B = this.backend();
    return !!(B && typeof B.isServer === 'function' && B.isServer());
  },
  /* accessToken JWT payload — 해시 콜백 직후에는 session.email 이 비어 있어 JWT 의 email 클레임을 읽는다 */
  jwtPayload(token) {
    try {
      const p = String(token || '').split('.')[1];
      if (!p) return null;
      const b = atob(p.replace(/-/g, '+').replace(/_/g, '/'));
      return JSON.parse(decodeURIComponent(escape(b)));
    } catch (e) { return null; }
  },
  emailOf(s) {
    if (!s) return '';
    if (s.email) return String(s.email);
    const p = this.jwtPayload(s.accessToken);
    return (p && (p.email || (p.user_metadata && (p.user_metadata.email || p.user_metadata.full_name || p.user_metadata.name)))) || '';
  },
  label() { return this.emailOf(this.session) || 'Google 계정'; },
  /* OAuth 콜백 해시(#error=...)로 돌아온 실패 */
  hashError() {
    try {
      const h = String(location.hash || '').replace(/^#/, '');
      if (!h) return '';
      const p = {};
      h.split('&').forEach(kv => { const i = kv.indexOf('='); if (i > 0) p[decodeURIComponent(kv.slice(0, i))] = decodeURIComponent(kv.slice(i + 1).replace(/\+/g, ' ')); });
      if (!p.error && !p.error_description) return '';
      if (p.error === 'access_denied' || /access_denied|cancel/i.test(String(p.error_description || ''))) return 'Google 로그인을 취소했습니다.';
      return 'Google 로그인에 실패했습니다. 다시 시도해 주세요.';
    } catch (e) { return ''; }
  },
  needsStart() { return this.phase === 'idle' && this.isServerNow(); },
  start() {
    const B = this.backend();
    if (!B) { this.phase = 'ready'; this.server = false; return Promise.resolve('local'); }
    if (!this.isServerNow()) { this.phase = 'ready'; this.server = false; return Promise.resolve('local'); }
    if (this._promise) return this._promise;
    this.phase = 'loading';
    UI.refreshAuthUI();
    this._promise = Promise.resolve(B.ready)
      .then(() => this.isServerNow())
      .then(isSrv => {
        this.server = !!isSrv;
        if (!isSrv) return null;                 // health 실패 → 로컬 모드로 강등된 경우
        return Promise.resolve(B.getSession()).catch(() => null);
      })
      .then(r => {
        this.server = this.isServerNow();
        this.session = (this.server && r && r.ok && r.session) ? r.session : null;
        if (this.session) { this.lastError = ''; }
        else {
          const he = this.hashError();
          if (he) { this.lastError = he; try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {} }
        }
        this.phase = 'ready';
        this._promise = null;
        if (this.session) this.cloudSyncing = true;   /* 2026-12-31 014: 클라우드 세이브 확인 전 타이틀 터치 잠금 */
        UI.refreshAuthUI();
        /* 2026-12-31 014 — 로그인 완료 직후 클라우드 세이브 확인(재설치·새 기기면 자동 복원) → 끝나면 잠금 해제 */
        if (this.session && typeof CloudSync !== 'undefined' && CloudSync && typeof CloudSync.onLogin === 'function') {
          /* 016: 클라우드 복구 뒤 서버 정본 상태(골드·진행도)로 덮어쓰기 — 끝나기 전까지 타이틀 잠금 유지 */
          Promise.resolve().then(() => CloudSync.onLogin()).catch(() => {})
            .then(() => ((typeof State !== 'undefined' && State && typeof State.srvBootstrap === 'function') ? State.srvBootstrap().catch(() => null) : null))
            .catch(() => {})
            .then(() => {
              this.cloudSyncing = false;
              try { UI.refreshAuthUI(); } catch (e) {}
              try { if (typeof UI !== 'undefined' && typeof UI.startServerHeartbeat === 'function') UI.startServerHeartbeat(); } catch (e) {}
              try { if (typeof State !== 'undefined' && State.hasSave) { HUD.sync(); } } catch (e) {}
            });
        } else {
          this.cloudSyncing = false;
        }
        /* 2026-12-31 핫픽스: 로그인/재접속 시 로컬 닉네임을 서버 profile.nickname 으로 자동 동기화 (기존 유저 즉시 복구) */
        if (this.session && typeof State !== 'undefined' && State && typeof State.syncNicknameOnLogin === 'function') {
          Promise.resolve().then(() => State.syncNicknameOnLogin()).then(r => {
            if (r && r.ok === false && r.dup) { try { UI.onNicknameDuplicate('title'); } catch (e) {} }
          }).catch(() => {});
        }
        /* 2026-12-29 동일 IP 5계정 세션 가드 — 서버 모드 로그인 상태면 claim + 2분 하트비트 시작 */
        if (this.session && typeof ECSession !== 'undefined' && ECSession && typeof ECSession.serverClaim === 'function') {
          try { ECSession.serverClaim(); } catch (e) {}
        }
        /* 2026-12-29 관리자 테스트(5001) — 로그인 세션 확정 직후 1회 자동 충전 */
        if (this.session && typeof adminAutoChargeOnLogin === 'function') {
          try { adminAutoChargeOnLogin(); } catch (e) {}
        }
      })
      .catch(() => {
        this.server = this.isServerNow();
        this.phase = 'ready';
        this._promise = null;
        this.cloudSyncing = false;
        UI.refreshAuthUI();
      });
    return this._promise;
  },
  signIn() {
    const B = this.backend();
    if (!B || this.busy) return;
    if (!this.server && this.isServerNow()) this.server = true;   /* 2026-12-29: 게이트 모달에서 서버 모드 게스트가 바로 로그인 가능하도록 */
    if (!this.server) return;
    SFX.click();
    this.busy = true; this.lastError = '';
    UI.refreshAuthUI();
    Promise.resolve()
      .then(() => B.signInWithGoogle())
      .catch(e => ({ ok: false, error: { message: (e && e.message) || 'Google 로그인을 시작하지 못했습니다.' } }))
      .then(r => {
        if (r && r.ok && r.redirected) {
          /* 브라우저가 Supabase authorize 로 이동 중 — 돌아오기 전까지 버튼 잠금 유지, 실패 시 8초 후 풀림 */
          clearTimeout(this._watch);
          this._watch = setTimeout(() => { if (this.busy) { this.busy = false; UI.refreshAuthUI(); } }, 8000);
          return;
        }
        this.busy = false;
        if (!r || r.ok === false || r.redirected === false) {
          this.lastError = (r && r.error && r.error.message) || (r && r.message) || 'Google 로그인을 시작하지 못했습니다.';
          SFX.back();
          UI.toast(escAttr(this.lastError), 'bad');
        }
        UI.refreshAuthUI();
      });
  },
  signOut() {
    const B = this.backend();
    if (!B || !this.server || this.busy) return;
    SFX.click();
    this.busy = true;
    UI.refreshAuthUI();
    Promise.resolve()
      .then(() => (typeof CloudSync !== 'undefined' && CloudSync && typeof CloudSync.flush === 'function' ? CloudSync.flush('logout') : null))
      .catch(() => null)
      .then(() => B.signOut())
      .catch(() => null)
      .then(() => Promise.resolve(B.getSession()).catch(() => null))
      .then(r => {
        this.session = (r && r.ok && r.session) ? r.session : null;
        this.server = this.isServerNow();
        this.busy = false;
        if (!this.session && typeof CloudSync !== 'undefined' && CloudSync && typeof CloudSync.reset === 'function') CloudSync.reset();
        UI.refreshAuthUI();
        if (!this.session) {
          try { if (typeof ECSession !== 'undefined' && ECSession && ECSession.stopHeartbeat) ECSession.stopHeartbeat(); } catch (e) {}
          SFX.back(); UI.toast('로그아웃되었습니다');
        }
      });
  },
};

/* =========================================================
   GUEST GATE (2026-12-29) — 서버 모드 + Google 로그인 전(게스트) 판정
   · window.EclipseBackend && EclipseBackend.isServer() && !AUTH.session → true
   · 피클 미니앱 샌드박스(EclipseBackend 없음) · 로컬 모드(game/ config 없음) → false (거래소 그대로 이용 가능)
   ========================================================= */
function isGuestBlocked() {
  try {
    const B = (typeof window !== 'undefined') ? window.EclipseBackend : null;
    if (!B || typeof B.isServer !== 'function' || !B.isServer()) return false;
    return !(typeof AUTH !== 'undefined' && AUTH && AUTH.session);
  } catch (e) { return false; }
}

/* 2026-12-30 타이틀 서버 표시란 — 기존 [게임 시작] 버튼 자리.
   · 최초 접속(ec_settings.serverId 없음): 작게 '서버를 선택해 주세요'
   · 서버 선택 완료(serverId 저장): 초록 상태 점 + 서버 이름(아르카디아) + 작은 화살표(변경 힌트) */
/* 2026-12-31 012 (C-03): 타이틀 "계정 확인 중…" 로딩 중에는 배경 탭으로 게임에 조기 진입하지 않는다.
   · 서버 모드에서 AUTH.phase 가 'ready' 가 아니면(loading/idle) 잠금 · title-act-loading 클래스도 확인
   · 로컬 모드(AUTH 미사용 · phase 'idle' 유지)에서는 isServerNow() 가 false 라 잠금 없음 (#scr-boot 는 2026-12-31 013 에서 클릭 스킵 자체를 제거) */
function authTitleLocked() {
  try {
    if (typeof AUTH === 'undefined' || !AUTH) return false;
    if (AUTH.phase === 'loading') return true;
    if (AUTH.phase === 'ready' && AUTH.cloudSyncing) return true;   /* 2026-12-31 014: 클라우드 세이브 확인·자동 복원 중 */
    if (AUTH.phase !== 'ready' && typeof AUTH.isServerNow === 'function' && AUTH.isServerNow()) return true;
    const act = document.getElementById('title-act');
    if (act && act.classList && act.classList.contains('title-act-loading')) return true;
  } catch (e) {}
  return false;
}
function titleServerBarHTML() {
  const s = savedServer();
  if (s) {
    return `<button type="button" class="title-srv-bar on" data-server="${escAttr(s.id)}" onclick="event.stopPropagation();UI.titleServerTap()" aria-label="서버 변경 · ${escAttr(s.name)}"><i class="srv-dot" aria-hidden="true"></i><b class="title-srv-name">${escAttr(s.name)}</b><i class="ci ci-arrow ci-back title-srv-arrow" aria-hidden="true"></i></button>`;
  }
  return `<button type="button" class="title-srv-bar" onclick="event.stopPropagation();UI.titleServerTap()" aria-label="서버 선택"><span class="title-srv-pick">서버를 선택해 주세요</span><i class="ci ci-arrow ci-back title-srv-arrow" aria-hidden="true"></i></button>`;
}
function titleActView() {
  const bar = titleServerBarHTML();
  if (!AUTH.backend()) return { cls: ' title-act-srv', html: `<div class="title-auth-main">${bar}</div>` };
  if (AUTH.phase !== 'ready') {
    if (AUTH.isServerNow()) return { cls: ' title-act-auth title-act-loading', html: `<div class="title-wait" role="status"><i class="title-wait-ring" aria-hidden="true"></i><span>계정 확인 중…</span></div>` };
    return { cls: ' title-act-srv', html: `<div class="title-auth-main">${bar}</div>` };
  }
  if (!AUTH.server) return { cls: ' title-act-srv', html: `<div class="title-auth-main">${bar}</div>` };
  if (AUTH.session) {
    return {
      cls: ' title-act-auth title-act-srv',
      html: `<div class="title-account" onclick="event.stopPropagation()"><span class="g-tile g-tile-s">${GOOGLE_G}</span><span class="title-account-email">${escAttr(AUTH.label())}</span></div>
        <div class="title-auth-main">${bar}</div>
        <div class="title-auth-sub"><button class="btn btn-ghost btn-s title-signout" onclick="event.stopPropagation();UI.signOut()" ${AUTH.busy ? 'disabled' : ''}>로그아웃</button></div>`,
    };
  }
  const guest = `<button class="btn btn-ghost btn-s title-guest" onclick="event.stopPropagation();UI.guestStart()">게스트로 바로 시작</button>`;
  return {
    cls: ' title-act-auth title-act-srv',
    html: `<div class="title-auth-main"><button class="btn btn-ember btn-l btn-google" onclick="event.stopPropagation();UI.signInGoogle()" ${AUTH.busy ? 'disabled' : ''}><span class="g-tile">${GOOGLE_G}</span><span>Google로 로그인</span></button></div>
      <div class="title-auth-main">${bar}</div>
      <div class="title-auth-sub">${guest}</div>
      ${AUTH.lastError ? `<p class="title-auth-err">${escAttr(AUTH.lastError)}</p>` : ''}`,
  };
}

/* =========================================================
   BOOT / SERVER SELECT / CHARACTER SELECT (2026-12-30)
   · #scr-boot   : 스플래시 크레스트 + 일식 링 + 슬림 로딩 바(0→100%, 약 1.25초) → 타이틀
   · #scr-server : 서버 목록 배열(SERVERS) — 화면 아무 곳 터치 또는 [게임 시작] → 캐릭터 선택
   · #scr-charsel: 가로 3슬롯 — 빈 슬롯 → 캐릭터 생성(#scr-create) → 복귀 / 생성 카드 선택 → [게임 시작] → 로비
   ========================================================= */
const SERVERS = [
  { id:'s1', name:'아르카디아', status:'쾌적', tag:'NEW' },
];
/* 2026-12-30 저장된 서버(ec_settings.serverId) — 서버 목록(SERVERS)에 있는 id 일 때만 인정 */
function savedServerId() {
  const id = (typeof State !== 'undefined' && State && State.serverId) ? State.serverId() : '';
  return SERVERS.some(s => s.id === id) ? id : '';
}
function savedServer() {
  const id = savedServerId();
  return id ? (SERVERS.find(s => s.id === id) || null) : null;
}
function serverNameOf(id) {
  const s = SERVERS.find(x => x.id === (id || (UI.sel && UI.sel.serverId))) || SERVERS[0];
  return s ? s.name : '';
}

function renderBoot() {
  const el = document.getElementById('scr-boot');
  el.innerHTML = `
    <div class="boot-bg" aria-hidden="true"></div>
    <div class="boot-wrap">
      <div class="boot-emblem">
        <i class="boot-eclipse" aria-hidden="true"></i>
        <div class="boot-crest">${CREST}</div>
      </div>
      <h1 class="boot-name">에클립스 크로니클</h1>
      <p class="boot-sub">ECLIPSE CHRONICLE</p>
      <div class="boot-load">
        <div class="boot-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-label="로딩"><i id="boot-fill"></i></div>
        <span class="boot-pct" id="boot-pct">0%</span>
      </div>
    </div>
    <p class="boot-hint">게임 데이터를 불러오는 중입니다…</p>`;
  /* 2026-12-31 013: 로딩 클릭 스킵 제거 — 100% 완료될 때까지 대기 */
  el.onclick = null;
}

function renderServer() {
  const el = document.getElementById('scr-server');
  const sel = SERVERS.some(s => s.id === UI.sel.serverId) ? UI.sel.serverId : SERVERS[0].id;
  UI.sel.serverId = sel;
  const cards = SERVERS.map(s => {
    const on = s.id === sel;
    return `<button class="srv-card${on ? ' on' : ''}" data-server="${escAttr(s.id)}" onclick="event.stopPropagation();UI.pickServer('${escAttr(s.id)}')">
        <span class="srv-crest">${CREST}</span>
        <span class="srv-info">
          <span class="srv-name-row"><b class="srv-name">${escAttr(s.name)}</b>${s.tag ? `<em class="srv-tag">${escAttr(s.tag)}</em>` : ''}</span>
          <span class="srv-meta"><i class="srv-dot"></i>${escAttr(s.status)} · 접속 가능</span>
        </span>
        <span class="srv-pick">${on ? ICON.check : ''}</span>
      </button>`;
  }).join('');
  el.innerHTML = `
    <div class="bg blur" style="background-image:url('assets/bg_worldmap.webp')"></div>
    <div class="srv-scrim"></div>
    <header class="srv-head">
      <button class="tb-back srv-back" onclick="event.stopPropagation();UI.backToTitle()">${ICON.back}<span>뒤로</span></button>
      <h1>서버 선택</h1>
      <span class="srv-head-r"></span>
    </header>
    <div class="srv-list">${cards}</div>
    <p class="srv-hint">화면 아무 곳이나 터치하거나 [게임 시작]을 누르세요</p>
    <div class="srv-foot">
      <button class="btn btn-ember btn-l srv-go" onclick="event.stopPropagation();UI.serverGo()">게임 시작</button>
    </div>`;
  el.onclick = () => UI.serverGo();
}

function renderCharSel() {
  const el = document.getElementById('scr-charsel');
  const idx = State.slotsIndex();
  const acct = State.accountData() || State.account;
  let sel = UI.sel.charSel;
  if (!(sel >= 0) || !idx.list[sel]) sel = -1;
  const srvName = serverNameOf(UI.sel.serverId);
  const cards = [0, 1, 2].map(i => {
    const s = idx.list[i];
    if (!s) {
      return `<button class="cs-card empty" data-slot="${i}" onclick="UI.slotTap(${i})">
          <span class="cs-idx">${i + 1}번 슬롯</span>
          <span class="cs-plus"><i class="ci ci-plus"></i></span>
          <span class="cs-empty-t">캐릭터 생성</span>
          <span class="cs-empty-sub">빈 슬롯 · 새 모험가 만들기</span>
        </button>`;
    }
    const c = CLASSES[s.cls] || CLASSES.berserker;
    const on = i === sel;
    return `<button class="cs-card${on ? ' on' : ''}" data-slot="${i}" onclick="UI.slotTap(${i})">
        <span class="cs-idx">${i + 1}번 슬롯</span>
        ${on ? `<span class="cs-selbadge">${ICON.check}선택됨</span>` : ''}
        <span class="cs-art"><img src="assets/${c.img}.webp" alt="${escAttr(c.name)}"></span>
        <span class="cs-plate">
          <span class="cs-name">${escAttr(s.nickname || DEFAULT_NICKNAME)}</span>
          <span class="cs-sub"><b class="cs-cls">${escAttr(c.name)}</b><em class="cs-lv">Lv.${s.level | 0}</em></span>
          <span class="cs-cp">전투력 <b>${fmt(s.cp | 0)}</b></span>
        </span>
      </button>`;
  }).join('');
  const acctHtml = acct
    ? `<div class="cs-acct"><span class="cs-acct-i">${ICON.coin}<b class="js-gold">${fmt(acct.gold | 0)}</b></span><span class="cs-acct-i">${GEM_ICO}<b class="js-gems">${fmt(acct.gems | 0)}</b></span></div>`
    : `<span class="cs-head-r"></span>`;
  const hint = sel >= 0 ? '선택한 캐릭터로 모험을 시작합니다' : '캐릭터를 선택하거나 빈 슬롯에서 새로 만드세요';
  el.innerHTML = `
    <div class="bg blur" style="background-image:url('assets/bg_title.webp')"></div>
    <div class="cs-scrim"></div>
    <header class="cs-head">
      <button class="tb-back cs-back" onclick="UI.charselBack()">${ICON.back}<span>뒤로</span></button>
      <div class="cs-title"><h1>캐릭터 선택</h1><span class="cs-server"><i class="srv-dot"></i>${escAttr(srvName)}</span></div>
      ${acctHtml}
    </header>
    <div class="cs-grid">${cards}</div>
    <div class="cs-foot">
      <p class="cs-hint">${hint}</p>
      <button class="btn btn-ember btn-l cs-go${sel < 0 ? ' disabled' : ''}"${sel < 0 ? ' disabled' : ''} onclick="UI.charGo()">게임 시작</button>
    </div>`;
  HUD.sync();
}

/* =========================================================
   TITLE / CREATE
   ========================================================= */
function renderTitle() {
  const el = document.getElementById('scr-title');
  const v = titleActView();
  const loading = v.cls.indexOf('title-act-loading') >= 0;
  el.innerHTML = `
    <div class="bg" style="background-image:url('assets/bg_title.webp')"></div>
    <div class="title-scrim"></div>
    <div class="title-wrap">
      <div class="title-crest">${CREST}</div>
      <h1 class="title-name">에클립스 크로니클</h1>
      <div class="title-ribbon"><span>일식이 삼킨 대륙, 한 영웅의 서막</span></div>
      <div class="title-act${v.cls}" id="title-act">${v.html}</div>
    </div>`;
  titleSyncHint(!loading);
  /* 2026-12-30 타이틀 아무 곳이나 터치 → 서버 저장됨 #scr-charsel 직행 / 미선택 #scr-server
     (로그아웃 · Google로 로그인 · 게스트로 시작 · 서버 표시란 · 이메일 배지는 titleTap 에서 제외) */
  el.onclick = (e) => UI.titleTap(e);
  HUD.sync();
  if (AUTH.needsStart()) AUTH.start();
}
/* 타이틀 하단 터치 안내(존재 보장·중복 방지) — 계정 확인 중에는 숨김 */
function titleSyncHint(show) {
  const scr = document.getElementById('scr-title');
  if (!scr) return;
  let h = scr.querySelector('.title-touch-hint');
  if (show) {
    if (!h) {
      h = document.createElement('p');
      h.className = 'title-touch-hint';
      h.textContent = '화면을 터치하면 시작합니다';
      scr.appendChild(h);
    }
  } else if (h) {
    h.remove();
  }
}

function classCard(clsKey, sel) {
  const c = CLASSES[clsKey];
  const bars = c.bars.map(([n, v]) => `<div class="cc-bar"><span>${n}</span><i><b style="width:${v * 10}%"></b></i></div>`).join('');
  return `<div class="c-card ${sel === clsKey ? 'on' : ''}" onclick="UI.pickClass('${clsKey}')">
    <div class="cc-tag">주인공</div>
    <div class="cc-art"><img src="assets/${c.img}.webp" alt="${c.name}"></div>
    <div class="cc-info">
      <div class="cc-name">${c.name}</div>
      <div class="cc-role">${c.role}</div>
      <div class="cc-bars">${bars}</div>
      <div class="cc-skills">${classSkillMiniHtml(c, 1)}</div>
    </div>
  </div>`;
}

/* ---------- 전 직업 3스킬 표시 헬퍼 (2026-12-28): Lv.1 기본기 · Lv.15 핵심기 · Lv.30 궁극기 ---------- */
function classSkillRowsHtml(C, lvl) {
  const sks = classSkillList(C);
  return sks.map((sk, i) => {
    const lk = SKILL_UNLOCK_LV[i] || (sk.unlock || 1);
    const un = (lvl | 0) >= lk;
    const tag = un ? (i === 0 ? 'Lv.1' : 'Lv.' + lk + ' 해금') : 'Lv.' + lk + ' 잠금';
    return `<div class="skl-row${un ? ' on' : ' locked'}" data-skill="${i + 1}" onclick="event.stopPropagation();UI.openSkillInfo('${C.key}', ${i}, this)">
      <span class="skl-n">${i + 1}</span>
      <span class="skl-ico"><img src="assets/${sk.icon}.webp" alt=""></span>
      <div class="skl-tx"><b>${sk.name}</b><span>${sk.desc}</span></div>
      <em class="skl-tag">${tag}</em>
    </div>`;
  }).join('');
}
function classSkillChipsHtml(C, lvl) {
  const sks = classSkillList(C);
  return sks.map((sk, i) => {
    const lk = SKILL_UNLOCK_LV[i] || (sk.unlock || 1);
    const un = (lvl | 0) >= lk;
    return `<span class="hsk${un ? ' on' : ' locked'}" data-skill="${i + 1}" onclick="event.stopPropagation();UI.openSkillInfo('${C.key}', ${i}, this)"><i>${i + 1}</i><b>${sk.name}</b><em>${un ? 'Lv.' + lk + ' 해금' : 'Lv.' + lk + ' 잠금'}</em></span>`;
  }).join('');
}
function classSkillMiniHtml(C, lvl) {
  const sks = classSkillList(C);
  return sks.map((sk, i) => {
    const lk = SKILL_UNLOCK_LV[i] || (sk.unlock || 1);
    const un = (lvl | 0) >= lk;
    return `<div class="cc-sl${un ? ' on' : ' locked'}" data-skill="${i + 1}" onclick="event.stopPropagation();UI.openSkillInfo('${C.key}', ${i}, this)"><i>${i + 1}</i><b>${sk.name}</b><em>${un ? 'Lv.' + lk : 'Lv.' + lk + ' 잠금'}</em></div>`;
  }).join('');
}

function renderCreate() {
  const el = document.getElementById('scr-create');
  const sel = UI.sel.createCls; const c = CLASSES[sel];
  const nick = UI.sel.createNick || '';
  el.innerHTML = `
    <div class="bg blur" style="background-image:url('assets/bg_title.webp')"></div>
    <button class="tb-back create-back" onclick="UI.createBack()">${ICON.back}<span>캐릭터 선택</span></button>
    <div class="create-head"><h1>영웅 선택</h1></div>
    <div class="create-grid">${CLASS_KEYS.map(k => classCard(k, sel)).join('')}</div>
    <div class="create-veil" aria-hidden="true" onclick="UI.onNickFocus(false)"></div>
    <div class="create-bottom">
      <div class="kb-hero" id="create-kb-hero" aria-hidden="true">
        <span class="kb-hero-art"><img src="assets/${c.img}.webp" alt="${c.name}"></span>
        <span class="kb-hero-name">${c.name}</span>
      </div>
      <div class="nick-wrap" id="create-nick">
        <label class="nick-label" for="create-nick-input">닉네임</label>
        <input id="create-nick-input" class="nick-input" type="text" maxlength="20" placeholder="예: 그림자왕 (2~10자)" value="${escAttr(nick)}"
               autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done"
               oninput="UI.onNickInput(this.value)" onfocus="UI.onNickFocus(true)"
               onkeydown="if(event.key==='Enter'){event.preventDefault();UI.confirmCreate()}">
        <div class="nick-msg" id="create-nick-msg">2~10자 · 한글·영문·숫자</div>
      </div>
      <button class="btn btn-ember btn-l create-go" onclick="UI.confirmCreate()">모험 시작</button>
    </div>`;
  UI.updateCreateNickUI(false);
  HUD.sync();
}

/* =========================================================
   LOBBY
   ========================================================= */
/* 2026-12-31 (build 2026123104) 로비 우상단 메인 퀘스트 미니 트래커 HTML — 첫 미수령 단계 1건만 표시 */
function missionTrackerHTML() {
  if (!State.mainQuestInfo) return '';
  const q = State.mainQuestInfo();
  const s = q && q.steps.find(x => !x.claimed);
  if (!s) return `<div class="lb-mission mt-all" id="lb-mission" role="status"><i class="ci ci-check"></i><span>메인 퀘스트 모두 완료</span></div>`;
  const st = STAGES[s.stageIdx] || {};
  const rname = st.name || '';
  const pct = Math.max(0, Math.min(100, Math.round(s.progress / Math.max(1, s.target) * 100)));
  const ready = s.claimable;
  return `<button class="lb-mission${ready ? ' ready' : ''}${s.boss ? ' boss' : ''}" id="lb-mission" data-mt="${s.id}" onclick="UI.missionTrackerGo()" aria-label="메인 퀘스트 ${s.code} ${escAttr(rname)}${ready ? ' · 받기' : ''}">
    <span class="mt-head"><em class="mt-tag">메인</em><b class="mt-code">${s.code}</b><span class="mt-name">${escAttr(rname)}</span></span>
    <span class="mt-prog"><span class="mt-bar"><i style="width:${pct}%"></i></span><b class="mt-num">${s.progress}/${s.target}</b></span>
    <span class="mt-foot"><span class="mt-rw">${s.gold ? `<b class="gold">${fmtUnit(s.gold)} G</b>` : ''}${s.gems ? `<b class="gem">${GEM_ICO}${s.gems}</b>` : ''}</span>${ready ? `<em class="mt-claim">받기</em>` : ''}</span>
  </button>`;
}

function renderLobby() {
  const el = document.getElementById('scr-lobby');
  const guestBlocked = (typeof isGuestBlocked === 'function') ? isGuestBlocked() : false;   /* 2026-12-29 서버 모드 게스트: 거래소 잠금 표시 */
  const pts = State.statPts();
  const codexClaimable = State.codexClaimableCount();
  const pvpPending = State.pvpPending();
  const dailyN = State.questTotalClaimableCount ? State.questTotalClaimableCount() : State.dailyClaimableCount();
  const mailN = (State.hasSave && State.mailUnclaimedCount) ? State.mailUnclaimedCount() : 0;
  const cards = [0, 1, 2].map(i => {
    const h = State.party[i];
    if (!h) return `<div class="pcard empty" onclick="UI.openHire(0, ${i})"><div class="pc-empty"><i class="ci ci-plus"></i></div><div class="pc-name">영웅 고용</div></div>`;
    const c = CLASSES[h.cls], isMain = State.isMain(i);
    const ro = State.isReadOnlyHero(i);
    const roExp = ro && h.hireExpiresAt && Date.now() >= Number(h.hireExpiresAt);
    const origin = isMain ? '주인공' : (ro ? '고용 캐릭터' : '용병');
    const role = isMain ? `${c.name} · ${c.role}` : `${c.name} · ${h.title || c.role}`;
    return `<div class="pcard ${isMain ? 'main' : 'hired'}${ro ? ' readonly' : ''}" onclick="UI.openHeroes(${i})">
      ${pts > 0 && isMain ? `<span class="pc-pts">+${pts}</span>` : ''}
      <div class="pc-art"><img src="assets/${c.img}.webp" alt="${State.heroName(i)}">${isMain && h.listed ? '<span class="pc-listed">거래소 등록 중</span>' : ''}${ro ? `<span class="pc-readonly"><i class="ci ci-lock"></i>${roExp ? '고용 만료 · 변경 불가' : '고용 · 변경 불가'}</span><span class="pc-hire-remain" data-hire-exp="${h.hireExpiresAt || 0}">${fmtHireRemain(h.hireExpiresAt)}</span>` : ''}</div>
      <div class="pc-plate">
        <div class="pc-row"><b class="pc-name">${State.heroName(i)}</b><span class="pc-lv">Lv.${State.heroLvl(i)}</span></div>
        <div class="hpbar pc-hp"><i style="width:100%"></i></div>
        <div class="pc-row2"><span class="pc-tag ${isMain ? 'main' : (ro ? 'hired-ro' : 'npc')}">${origin}</span><span class="pc-role">${role}</span></div>
      </div>
    </div>`;
  }).join('');
  el.innerHTML = `
    <div class="bg" style="background-image:url('assets/bg_town.webp')"></div>
    <div class="lb-scrim"></div>
    ${topbar({ brand: true, settings: true })}
    <div class="lb-loc"><i class="ci ci-flame"></i><span>에클립스 성채 · 여명의 광장</span></div>
    <div class="lb-daily">
      <button class="daily-btn mail-btn" onclick="UI.openMail()" aria-label="우편함"><i class="mail-ico">${MAIL_ICO}</i><span>우편</span>${mailN > 0 ? `<em class="daily-badge mail-badge">${mailN}</em>` : ''}</button>
      <button class="daily-btn" onclick="UI.openDaily()" aria-label="임무 (출석·일일·주간·월간)"><i class="ci ci-flame"></i><span>임무</span>${dailyN > 0 ? `<em class="daily-badge">${dailyN}</em>` : ''}</button>
    </div>
    ${missionTrackerHTML()}
    <aside class="lb-rail">
      <button class="rail-btn${guestBlocked ? ' rail-locked' : ''}" onclick="UI.openHire(1)"${guestBlocked ? ' aria-label="거래소 (Google 로그인 필요)"' : ''}><span class="rail-ico"><img src="assets/ic_menu_mercenary.webp">${guestBlocked ? '<span class="rail-lock"><i class="ci ci-lock"></i></span>' : ''}</span><span class="rail-lb">거래소</span></button>
      <button class="rail-btn" data-tut="inventory" onclick="UI.go('inventory')"><span class="rail-ico"><img src="assets/ic_menu_bag.webp"></span><span class="rail-lb">인벤토리</span></button>
      <button class="rail-btn" data-tut="forge" onclick="UI.go('forge')"><span class="rail-ico"><img src="assets/ic_menu_anvil.webp"></span><span class="rail-lb">대장간</span></button>
      <button class="rail-btn" onclick="UI.go('shop')"><span class="rail-ico"><img src="assets/ic_menu_gold.webp"></span><span class="rail-lb">상점</span></button>
      <button class="rail-btn" onclick="UI.go('pvp')"><span class="rail-ico"><img src="assets/ic_skill_shadow.webp"></span><span class="rail-lb">결투장</span>${pvpPending ? '<em class="rail-dot">보상</em>' : ''}</button>
    </aside>
    <div class="lb-party">${cards}</div>
    <nav class="lb-dock">
      <button class="btn btn-iron btn-m dock-btn" onclick="UI.go('tower')"><img src="assets/ic_menu_blade.webp"><span>던전</span></button>
      <button class="btn btn-iron btn-m dock-btn" onclick="UI.openHire(0)"><img src="assets/ic_menu_mercenary.webp"><span>고용소</span></button>
      <button class="btn btn-iron btn-m dock-btn" onclick="UI.go('traits')"><img src="assets/ic_menu_trait.webp"><span>특성</span></button>
      <button class="btn btn-iron btn-m dock-btn" data-tut="heroes" onclick="UI.openHeroes()"><img src="assets/ic_menu_hero.webp"><span>영웅</span>${pts > 0 ? `<em class="db-badge">+${pts}</em>` : ''}</button>
      <button class="btn btn-iron btn-m dock-btn" data-tut="codex" onclick="UI.openCodex()"><img src="assets/ic_menu_book.webp"><span>도감</span>${codexClaimable > 0 ? `<em class="db-reward">${codexClaimable}</em>` : ''}</button>
      <button class="btn btn-iron btn-m dock-btn" data-tut="ranking" onclick="UI.go('ranking')"><img src="assets/ic_menu_rank.webp"><span>랭킹</span></button>
      <button class="btn btn-ember btn-l dock-main" data-tut="start" onclick="UI.go('map')"><img src="assets/ic_menu_map.webp"><span>모험 시작</span></button>
    </nav>`;
  HUD.sync();
  if (typeof UI !== 'undefined' && UI.fitMissionTracker) UI.fitMissionTracker();
  /* v1.0.2: 튜토리얼 스포트라이트가 떠 있으면 로비 재렌더 뒤 위치를 다시 잡는다 */
  if (typeof UI !== 'undefined' && UI.sel && UI.sel.tutOn && UI.tutReposition) UI.tutReposition();
}

/* =========================================================
   WORLD MAP — 6 regions × 10 stages on a curved waypoint path
   ========================================================= */
/* 드랍 등급 칩 — 실제 드랍 확률(State.gradeWeights와 동일한 가중치) 기준.
   2026-12-28:
   · 노멀 1-1 ~ 6-9 → 희귀 등급까지 · 노멀 6-10 / 하드 1-1 ~ 6-9 → 영웅 등급까지
   · 하드 6-10 → 전설 등급까지 · 지옥 전 구간 → 전용 완만 곡선(1-1 전설 0.5%/신화 0.1% → 3-10 3.5%/0.35% → 6-10 전설 10%/신화 1%)
   · 1% 처럼 낮은 실제 확률도 숨기지 않고 칩으로 보여준다(임계 0.5%). */
function stageDropChips(st, diff, maxChips, withPct) {
  const d = clamp(diff | 0, 0, DIFFICULTIES.length - 1);
  const cap = (d === 2) ? 5 : dropGradeCap(d, st.id);
  const ew = State.gradeWeights(st.id, d, 0, 1);
  const sum = ew.reduce((a, b) => a + b, 0) || 1;
  let list = [];
  for (let g = 0; g <= cap; g++) if (ew[g] / sum >= 0.005) list.push({ g, pct: ew[g] / sum * 100 });
  if (maxChips && list.length > maxChips) list = list.slice(list.length - maxChips);
  return list.map(x => `<span class="chip g${x.g}">${GRADES[x.g].name}${withPct ? ' ' + Math.round(x.pct) + '%' : ''}</span>`).join('');
}

let wmArtPreloaded = false, wmArtLastRegion = -1;

/* 10 waypoints per region — even 10% x-steps keep every marker clear of its neighbour */
const WM_NODES = [
  [[4, 78], [14, 62], [24, 74], [34, 52], [44, 64], [54, 42], [64, 54], [74, 32], [84, 46], [93, 20]],
  [[4, 26], [14, 46], [24, 32], [34, 54], [44, 40], [54, 62], [64, 46], [74, 68], [84, 54], [93, 22]],
  [[4, 34], [14, 20], [24, 42], [34, 28], [44, 52], [54, 38], [64, 60], [74, 72], [84, 50], [93, 20]],
  [[4, 76], [14, 58], [24, 72], [34, 50], [44, 62], [54, 40], [64, 54], [74, 30], [84, 44], [93, 18]],
  [[4, 24], [14, 44], [24, 30], [34, 50], [44, 38], [54, 62], [64, 48], [74, 70], [84, 74], [93, 26]],
  [[4, 80], [14, 66], [24, 76], [34, 54], [44, 64], [54, 42], [64, 52], [74, 30], [84, 40], [93, 16]],
];
function wmCurvePath(pts) {
  if (!pts || pts.length < 2) return '';
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    const c1x = p1[0] + (p2[0] - p0[0]) / 6, c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6, c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${p2[0]},${p2[1]}`;
  }
  return d;
}

function renderMap() {
  const el = document.getElementById('scr-map');
  const DI = State.diff(), DM = State.diffInfo(DI);
  let r = clamp(UI.sel.mapRegion | 0, 0, REGION_DEFS.length - 1);
  if (!State.regionUnlocked(r)) r = 0;
  UI.sel.mapRegion = r;
  const si = clamp(UI.sel.mapStage | 0, r * 10, r * 10 + 9);
  UI.sel.mapStage = si;
  const st = STAGES[si], R = REGION_DEFS[r];
  const curIdx = State.firstPlayableStage();
  if (!wmArtPreloaded) { wmArtPreloaded = true; REGION_DEFS.forEach(X => { const im = new Image(); im.src = X.art; }); }
  const artChg = wmArtLastRegion !== r; wmArtLastRegion = r;
  const myCP = State.cp(), rCleared = State.regionClearedCount(r);

  const rail = REGION_DEFS.map((RG, k) => {
    const unlocked = State.regionUnlocked(k, DI), bossCleared = State.isStageCleared(k * 10 + 9, DI);
    const cls = 'wm-reg' + (k === r ? ' on' : '') + (unlocked ? '' : ' locked') + (bossCleared ? ' done' : '');
    return `<button class="${cls}" onclick="UI.selectRegion(${k})" title="${RG.name}" aria-label="${RG.name}">
      <span class="wm-reg-pic"><i style="background-image:url('${RG.art}')"></i></span>
      <span class="wm-reg-num">${k + 1}</span>
      ${!unlocked ? `<span class="wm-reg-st">${ICON.lock}</span>` : (bossCleared ? `<span class="wm-reg-st ok">${ICON.check}</span>` : '')}
    </button>`;
  }).join('');

  const pts = WM_NODES[r] || WM_NODES[0];
  const donePrefix = pts.slice(0, Math.max(0, Math.min(10, rCleared)));
  const basePath = wmCurvePath(pts);
  const donePath = rCleared >= 2 ? wmCurvePath(donePrefix) : '';
  let nodes = '';
  for (let s = 0; s < 10; s++) {
    const i = r * 10 + s, T = STAGES[i];
    const unlocked = State.stageUnlocked(i, DI), done = State.isStageCleared(i, DI);
    let cls = 'wm-node';
    if (!unlocked) cls += ' locked'; else if (done) cls += ' done'; else if (i === curIdx) cls += ' current';
    if (i === si) cls += ' on';
    if (T.isBoss) cls += ' boss';
    const core = !unlocked ? '' : (done ? cicon('check') : (T.isBoss ? cicon('skull') : `<b>${T.sub}</b>`));
    const tag = (unlocked && !done && i === curIdx && i !== si) ? '<span class="wm-tag">도전</span>' : '';
    nodes += `<button class="${cls}" style="left:${pts[s][0]}%;top:${pts[s][1]}%" onclick="UI.selectStage(${i})" aria-label="${T.code} ${R.name}"><span class="wm-core">${core}</span>${tag}</button>`;
  }

  const locked = !State.stageUnlocked(si, DI);
  const selDone = State.isStageCleared(si, DI);
  /* 2026-12-29 다이아 경제: 최초 클리어 1회 한정 다이아 보상 — 일반·엘리트 X-1~X-9 ◆5 · 보스 X-10 ◆50 */
  const firstGems = selDone ? 0 : (st.isBoss ? BOSS_FIRST_CLEAR_GEMS : STAGE_FIRST_CLEAR_GEMS);
  const selRecCp = stageRecCP(si, DI), selRate = cpRating(myCP, selRecCp);
  const rChips = stageDropChips(st, DI, 4, true);
  const diffTabs = DIFFICULTIES.map(D => {
    const lk = D.id > (State.world.diffMax | 0);
    return `<button class="wm-diff-tab d${D.id}${D.id === DI ? ' on' : ''}${lk ? ' locked' : ''}" data-diff="${D.id}" onclick="UI.setDifficulty(${D.id})" aria-label="${D.name} 난이도"><b>${D.name}</b><span>${D.en}</span>${lk ? `<i class="wm-diff-lock">${ICON.lock}</i>` : ''}</button>`;
  }).join('');
  const diffNote = ITEM_TIERS[DI + 1].label;

  el.innerHTML = `
    <div class="bg" style="background-image:url('assets/bg_worldmap.webp')"></div>
    <div class="wm-art${artChg ? ' chg' : ''}" aria-hidden="true"><i style="background-image:url('${R.art}')"></i></div>
    <div class="wm-scrim"></div>
    ${topbar({ back: true, title: '월드맵' })}
    <div class="wm-diffs d${DI}" role="tablist" aria-label="난이도">${diffTabs}</div>
    <div class="wm-diff-note d${DI}">${diffNote}</div>
    <div class="wm-rail">${rail}</div>
    <div class="wm-field">
      <svg class="wm-path" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <path class="wm-path-base" d="${basePath}" pathLength="100" vector-effect="non-scaling-stroke"/>
        ${donePath ? `<path class="wm-path-done" d="${donePath}" pathLength="100" vector-effect="non-scaling-stroke"/>` : ''}
      </svg>
      ${nodes}
    </div>
    <div class="wm-bar">
      <div class="wm-info">
        <div class="wm-r1">
          <span class="wm-code${st.isBoss ? ' boss' : ''}">${st.code}</span>
          <b class="wm-name">${st.name}</b>
          ${st.isBoss ? '<em class="wm-boss">BOSS</em>' : ''}
          <span class="wm-lv">Lv.${stageDisplayLvl(si, DI)}</span>
          <span class="wm-rec">권장 CP <b>${fmt(selRecCp)}</b></span>
          <span class="wm-my">내 파티 <b>${fmt(myCP)}</b></span>
          <span class="wm-rate ${selRate}">${CP_RATING[selRate].label}</span>
          ${firstGems ? `<span class="wm-firstgem"><span>첫 클리어</span>${GEM_ICO}<b>+${firstGems}</b></span>` : ''}
          <span class="wm-clear">클리어 <b>${rCleared}/10</b></span>
        </div>
        <div class="wm-r2">
          <span class="wm-reward">보상 <b>${fmt(Math.round(st.xp * DM.xpMul))} XP · ${fmt(Math.round(st.gold * DM.goldMul))} G</b></span>
          <span class="wm-drops">드랍 ${rChips}</span>
          <button class="btn btn-ember btn-s wm-repeat" onclick="UI.openRepeatModal()" ${locked ? 'disabled' : ''}>반복 전투</button>
        </div>
      </div>
      <button class="btn btn-ember btn-l wm-go" onclick="UI.enterStage()" ${locked ? 'disabled' : ''}>모험 시작</button>
    </div>`;
  HUD.sync();
}

/* =========================================================
   INVENTORY
   ========================================================= */
function renderInventory() {
  const el = document.getElementById('scr-inventory');
  /* 가방이 스크롤되는 경우(확장) 선택·분해 후 재렌더에도 보던 위치를 유지한다 */
  const prevWell = el.querySelector('.bag-well');
  const prevScroll = prevWell ? prevWell.scrollTop : 0;
  let hi = clamp(UI.sel.invHero | 0, 0, 2);
  if (!State.party[hi]) { const occ = State.activeHeroes(); hi = occ.length ? occ[0] : 0; UI.sel.invHero = hi; }
  const hh = State.party[hi], cls = CLASSES[hh.cls];
  const roHero = State.isReadOnlyHero(hi);
  const s = State.heroStats(hi), eq = State.inv.equipped[hi];

  const tabs = [0, 1, 2].map(i => {
    const h = State.party[i];
    if (!h) return `<button class="htab tab empty" onclick="UI.openHire(0, ${i})"><i class="ci ci-plus"></i><span class="ht-name">고용</span></button>`;
    const c = CLASSES[h.cls];
    const roTab = State.isReadOnlyHero(i);
    return `<button class="htab tab${roTab ? ' ro' : ''} ${i === hi ? 'on' : ''}" onclick="UI.invTab(${i})"><span class="ht-name">${State.heroName(i)}</span>${roTab ? `<i class="ci ci-lock ht-lock"></i>` : ''}</button>`;
  }).join('');

  const slots = SLOTS.map(sl => {
    const it = eq[sl.key];
    if (!it) return `<div class="eq-slot empty" onclick="UI.toast('${sl.name} 슬롯이 비어 있습니다')"><span class="eq-mark">✧</span><span class="eq-lb">${sl.name}</span></div>`;
    return `<div class="eq-slot g${it.grade} ${UI.sel.invSel === it.uid ? 'sel' : ''}" onclick="UI.invSelect(${it.uid})">
      <img src="assets/${sl.icon}.webp" alt="">
      ${it.enh > 0 ? `<span class="eq-enh">+${it.enh}</span>` : ''}<span class="eq-lb">${sl.name}</span></div>`;
  }).join('');

  const pts = State.statPts();
  const statCells = [
    ...STAT_KEYS.map(k => [STAT_DEFS[k].name, fmt(s[k]), 'prim']),
    ['전투력', fmt(State.heroPower(s)), 'cp'],
    ['공격력', fmt(s.atk)], ['방어력', fmt(s.def)], ['생명력', fmt(s.hp)], ['명중', fmt(Math.round(s.acc))],
    ['공속', fmtSpdPct(s.spd)], ['치확', s.crit.toFixed(1) + '%'], ['치피', s.critDmg.toFixed(1) + '%'], ['회피', fmtTrim1(s.dodge)],
    ['마법 방어력', fmt(s.mdef || 0)], ['피해 감소', fmtDmgReducePct(s.dmgReduce || 0)],
  ].map(([k, v, c]) => `<div class="stat-cell ${c || ''}"><span>${k}</span><b>${v}</b></div>`).join('');

  const bagMax = State.bagMax();
  const bagExpMaxed = !State.bagExpandable();
  const bagExpandBtn = bagExpMaxed
    ? `<button class="btn btn-iron bag-expand maxed" id="bag-expand-btn" disabled title="가방 최대 ${BAG_CAP}칸">최대</button>`
    : `<button class="btn btn-ember bag-expand" id="bag-expand-btn" onclick="UI.openBagExpand()" title="+${BAG_STEP}칸 확장 · ${fmtUnit(State.bagExpandNextCost())} G">+${BAG_STEP} 확장</button>`;
  let bagCells = '';
  for (let i = 0; i < bagMax; i++) {
    const it = State.inv.bag[i];
    if (!it) { bagCells += `<div class="slot empty"></div>`; continue; }
    bagCells += `<div class="slot filled g${it.grade} ${UI.sel.invSel === it.uid ? 'sel' : ''}" onclick="UI.invClickBag(${i})">
      <img src="assets/${SLOT[it.slot].icon}.webp" alt="">
      ${it.isNew ? '<span class="sl-new"></span>' : ''}
      ${it.enh > 0 ? `<span class="sl-enh">+${it.enh}</span>` : ''}</div>`;
  }

  const selItem = UI.sel.invSel ? State.findItem(UI.sel.invSel) : null;
  const loc = selItem ? State.ownerOf(selItem.uid) : null;
  let detailHtml;
  if (!selItem || !loc) {
    detailHtml = `<div class="dt-empty">${ICON.bag}<span>장비를 선택하세요</span></div>`;
  } else {
    let actions = '';
    const lockedItem = loc.where === 'equipped' && State.isReadOnlyHero(loc.hero);
    const bagOnRo = loc.where === 'bag' && roHero;
    if (lockedItem) {
      actions = `<div class="dt-ro"><i class="ci ci-lock"></i><span>고용 캐릭터 · 읽기 전용</span></div>`;
    } else {
      if (selItem.enh < ENH_MAX) actions += `<button class="btn btn-iron btn-m" onclick="UI.invGoForge()">강화</button>`;
      if (loc.where === 'bag') {
        if (bagOnRo) actions += `<button class="btn btn-iron btn-m" disabled title="고용 캐릭터는 변경 불가">장착 불가</button>`;
        else actions += `<button class="btn btn-ember btn-m" onclick="UI.invEquip()">장착</button>`;
        actions += `<button class="btn btn-iron btn-m" onclick="UI.invSalvage()">분해</button>`;
      } else {
        actions += `<button class="btn btn-iron btn-m" onclick="UI.invUnequip()">해제</button>`;
        actions += `<button class="btn btn-iron btn-m danger-ink" onclick="UI.invSalvage()">분해</button>`;
      }
      actions += `<button class="btn btn-iron btn-m" onclick="UI.invOpenReroll()">옵션 재설정</button>`;
    }
    detailHtml = `<div class="dt-body">${itemDetailCore(selItem)}
      <div class="dt-actions">${actions}</div></div>`;
  }

  el.innerHTML = `
    <div class="bg blur" style="background-image:url('assets/bg_town.webp')"></div>
    ${topbar({ back: true, title: '인벤토리' })}
    <div class="inv">
      <div class="inv-l">
        <div class="hero-tabs">${tabs}</div>
        <div class="panel equip-panel">
          <div class="doll">
            <div class="doll-port"><img src="assets/${cls.img}.webp" alt=""><span class="doll-lv">Lv.${State.heroLvl(hi)}</span><span class="doll-name">${State.heroName(hi)}</span>${roHero ? `<span class="doll-ro-badge"><i class="ci ci-lock"></i>고용 · 변경 불가</span><span class="doll-hire-remain" data-hire-exp="${hh.hireExpiresAt || 0}">${fmtHireRemain(hh.hireExpiresAt)}</span>` : ''}</div>
            <div class="doll-slots">${slots}</div>
          </div>
        </div>
        <div class="well stat-panel${roHero ? ' ro' : ''}">
          ${pts > 0 && !roHero ? `<button class="stat-pts" onclick="UI.openHeroes(0)"><span>스탯 포인트</span><b>+${pts}</b><em>찍기</em></button>` : ''}
          <div class="stat-grid">${statCells}</div>
        </div>
        ${roHero
          ? `<button class="btn btn-iron btn-m auto-eq" disabled><i class="ci ci-lock"></i><span>고용 캐릭터 · 변경 불가</span><em>읽기 전용</em></button>`
          : `<button class="btn btn-ember btn-m auto-eq" onclick="UI.autoEquip()">${ICON.blades}<span>자동 장착</span><em>최고 전투력</em></button>`}
      </div>
      <div class="inv-c panel">
        <div class="bag-head">
          <span class="bag-t">가방</span><span class="bag-c">${State.inv.bag.length} / ${bagMax}</span>${bagExpandBtn}
          <button class="btn btn-iron btn-s bag-batch" onclick="UI.openBatchSalvage()">일괄 분해</button>
        </div>
        <div class="well bag-well"><div class="bag-grid">${bagCells}</div></div>
      </div>
      <div class="inv-r panel detail ${selItem ? 'g' + selItem.grade : ''}">${detailHtml}</div>
    </div>`;
  const wellAfter = el.querySelector('.bag-well');
  if (wellAfter && prevScroll > 0) wellAfter.scrollTop = prevScroll;
  HUD.sync();
}

/* =========================================================
   FORGE (blacksmith)
   ========================================================= */
function collectForgeItems() {
  const list = [], seen = {};
  for (let i = 0; i < 3; i++) for (const k of SLOT_KEYS) { const it = State.inv.equipped[i] && State.inv.equipped[i][k]; if (it && !seen[it.uid]) { seen[it.uid] = 1; list.push({ item: it, where: 'equipped', hero: i }); } }
  State.inv.bag.forEach(it => { if (!seen[it.uid]) { seen[it.uid] = 1; list.push({ item: it, where: 'bag' }); } });
  return list;
}
function heroIni(i) { return (State.heroName(i) || '?').slice(0, 1); }

const RUNE_CIRCLE = (() => {
  let ticks = '', gems = '';
  for (let i = 0; i < 48; i++) {
    const a = (i * 7.5) * Math.PI / 180, long = i % 4 === 0, r1 = 102, r2 = long ? 116 : 111;
    ticks += `<line x1="${(120 + Math.cos(a) * r1).toFixed(1)}" y1="${(120 + Math.sin(a) * r1).toFixed(1)}" x2="${(120 + Math.cos(a) * r2).toFixed(1)}" y2="${(120 + Math.sin(a) * r2).toFixed(1)}"/>`;
  }
  for (let i = 0; i < 8; i++) {
    const a = (i * 45 - 90) * Math.PI / 180, x = 120 + Math.cos(a) * 86, y = 120 + Math.sin(a) * 86;
    gems += `<rect x="${(x - 3).toFixed(1)}" y="${(y - 3).toFixed(1)}" width="6" height="6" transform="rotate(45 ${x.toFixed(1)} ${y.toFixed(1)})" fill="#ffd884" opacity=".8"/>`;
  }
  return `<svg class="fs-runes" viewBox="0 0 240 240" aria-hidden="true">
    <defs><radialGradient id="rng" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#ffb347" stop-opacity=".16"/><stop offset=".6" stop-color="#ff9a3a" stop-opacity=".06"/><stop offset="1" stop-color="#ff7a20" stop-opacity="0"/></radialGradient></defs>
    <g class="rune-spin"><circle cx="120" cy="120" r="118" fill="url(#rng)"/>
    <circle cx="120" cy="120" r="117" fill="none" stroke="#e2b25e" stroke-width="1.5" opacity=".5"/>
    <circle cx="120" cy="120" r="100" fill="none" stroke="#e2b25e" stroke-width="1" stroke-dasharray="3 7" opacity=".55"/>
    <circle cx="120" cy="120" r="72" fill="none" stroke="#ffcf6a" stroke-width="1" opacity=".3"/>
    <g stroke="#f0c66c" stroke-width="1.5" opacity=".72" stroke-linecap="round">${ticks}</g>${gems}</g></svg>`;
})();

function enhancePreviewRows(cur) {
  const now = itemBaseStats(cur), isMax = cur.enh >= ENH_MAX, keys = Object.keys(now);
  /* +15 무기 각성 생명력 흡수 — 일반 스탯 행과 같은 .fs-pv 1줄 (+15 완료 · +14→+15 직전) */
  const drainRow = cur.slot !== 'weapon' ? '' : (isMax
    ? `<div class="fs-pv"><span>생명력 흡수</span><strong>${WEAPON_AWAKEN_DRAIN}%</strong></div>`
    : (cur.enh + 1 === ENH_MAX
      ? `<div class="fs-pv"><span>생명력 흡수</span><b>0%</b><i>→</i><strong>${WEAPON_AWAKEN_DRAIN}%</strong><em>+${WEAPON_AWAKEN_DRAIN}%</em></div>`
      : ''));
  /* 2026-12-29 +15강 갑옷 각성 = 추가 피해 감소 +10% — 피해 감소 줄에 "+10% 포함"으로 담백하게 표시 (별도 각성 배지 없음) */
  if (isMax) return keys.map(k => {
    const inc = (cur.slot === 'armor' && k === 'dmgReduce') ? `<em class="fs-inc">(+${ARMOR_AWAKEN_DMG_REDUCE}% 포함)</em>` : '';
    return `<div class="fs-pv"><span>${BASE_STAT_DEFS[k].name}</span><strong>${fmtStatNum(k, now[k])}</strong>${inc}</div>`;
  }).join('') + drainRow;
  const nxt = itemBaseStats(Object.assign({}, cur, { enh: cur.enh + 1 }));
  return keys.map(k => {
    const D = BASE_STAT_DEFS[k], a = now[k] || 0, b = nxt[k] || 0;
    if (Math.abs(b - a) < 0.001) return `<div class="fs-pv"><span>${D.name}</span><strong>${fmtStatNum(k, a)}</strong></div>`;
    const diff = Math.round((b - a) * (D.scale || 1) * 10) / 10;
    const isAwakeJump = (cur.slot === 'armor' && k === 'dmgReduce' && cur.enh + 1 === ENH_MAX);
    const em = isAwakeJump ? `+${ARMOR_AWAKEN_DMG_REDUCE}% 포함` : `+${fmtTrim1(diff)}${D.pct ? '%' : ''}`;
    return `<div class="fs-pv"><span>${D.name}</span><b>${fmtStatNum(k, a)}</b><i>→</i><strong>${fmtStatNum(k, b)}</strong><em>${em}</em></div>`;
  }).join('') + drainRow;
}

function renderForge() {
  const el = document.getElementById('scr-forge');
  const all = collectForgeItems();
  const occ = [0, 1, 2].filter(i => !!State.party[i]);
  let filter = String(UI.sel.forgeFilter == null ? 'all' : UI.sel.forgeFilter);
  /* filter tabs: 전체 + owned heroes only (가방 tab removed — 전체 shows everything, bag items included) */
  if (!(filter === 'all' || occ.indexOf(+filter) >= 0)) filter = 'all';
  const inF = (x, f) => f === 'all' ? true : (x.where === 'equipped' && x.hero === +f);
  const selEntry = UI.sel.forgeSel != null ? all.find(x => x.item.uid === UI.sel.forgeSel) : null;
  if (selEntry && !inF(selEntry, filter)) filter = 'all';
  UI.sel.forgeFilter = filter;

  const list = all.filter(x => inF(x, filter));
  if (!list.some(x => x.item.uid === UI.sel.forgeSel)) UI.sel.forgeSel = list.length ? list[0].item.uid : null;
  const cur = UI.sel.forgeSel != null ? State.findItem(UI.sel.forgeSel) : null;

  const tabName = i => { const nm = State.heroName(i); return nm.length > 2 ? nm.slice(0, 2) : nm; };
  /* 2026-12-28: 캐릭터 탭 = 미니 초상화 원형 이미지 + 장비 개수 배지 (글자 이름 제거) */
  const tabFace = i => {
    const h = State.party[i], C = h ? CLASSES[h.cls] : null;
    const nm = State.heroName(i);
    return `<span class="fg-tab-face${State.isReadOnlyHero(i) ? ' ro' : ''}" title="${escAttr(nm)}"><img src="assets/${C ? C.img : 'hero_berserker'}.webp" alt="${escAttr(nm)}">${State.isReadOnlyHero(i) ? '<i class="ci ci-lock fg-tab-lock"></i>' : ''}</span>`;
  };
  const tabDefs = [{ k: 'all', label: '전체', n: all.length }]
    .concat(occ.map(i => ({ k: String(i), label: tabName(i), face: tabFace(i), n: all.filter(x => x.where === 'equipped' && x.hero === i).length })));
  const tabsHtml = tabDefs.map(t => `<button class="fg-tab tab ${filter === t.k ? 'on' : ''}${t.n ? '' : ' zero'}${t.face ? ' hero-tab' : ''}" onclick="UI.forgeFilterSet('${t.k}')" aria-label="${escAttr(t.label)}">${t.face ? t.face : `<b>${t.label}</b>`}<i>${t.n}</i></button>`).join('');

  const tiles = list.map(({ item, where, hero }) => {
    const on = item.uid === UI.sel.forgeSel;
    const roTile = where === 'equipped' && State.isReadOnlyHero(hero);
    const hp = where === 'equipped' ? State.party[hero] : null;
    const hc = hp ? CLASSES[hp.cls] : null;
    /* 2026-12-28: 타일 소유자 배지 = 글자 대신 실제 캐릭터 초상화 원형 미니 배지 (약 22px · 금색 테두리) */
    const ownerBadge = where === 'equipped' && hc
      ? `<span class="ft-ow ft-face${roTile ? ' locked' : ''}" title="${escAttr(State.heroName(hero))} 장착 중${roTile ? ' · 고용 캐릭터(변경 불가)' : ''}"><img src="assets/${hc.img}.webp" alt="${escAttr(State.heroName(hero))}">${roTile ? '<i class="ci ci-lock ft-lock"></i>' : ''}</span>`
      : '';
    return `<div class="fg-tile slot g${item.grade} ${on ? 'sel' : ''}${roTile ? ' ro-item' : ''}" onclick="UI.forgeSelect(${item.uid})">
      <img src="assets/${SLOT[item.slot].icon}.webp" alt="">
      ${item.enh > 0 ? `<span class="sl-enh">+${item.enh}</span>` : ''}
      ${ownerBadge}
    </div>`;
  }).join('');
  const gridHtml = list.length ? `<div class="fg-grid">${tiles}</div>` : `<div class="fg-empty">${filter === 'all' ? '강화할 장비가 없습니다' : '이 영웅에게 장착된 장비가 없습니다'}</div>`;

  let centerHtml, rightHtml;
  if (!cur) {
    centerHtml = `<div class="fs-ringwrap">${RUNE_CIRCLE}<div class="fs-aura"></div><div class="fs-ped"><div class="fs-empty-item"></div></div></div><div class="fs-name dim">장비를 선택하세요</div>`;
    rightHtml = `<div class="forge-msg">장비를 선택하면 강화 정보가 표시됩니다</div>`;
  } else {
    const target = Math.min(ENH_MAX, cur.enh + 1), rate = ENH_RATE[target], cost = State.enhanceCost(cur);
    const isMax = cur.enh >= ENH_MAX, risk = target >= 4, canAfford = State.profile.gold >= cost;
    const stars = Array.from({ length: ENH_MAX }, (_, i) => `<span class="fs-seg${i < cur.enh ? ' on' : ''}${i >= ENH_SAFE_STEP ? ' high' : ''}"></span>`).join('');
    const pv = enhancePreviewRows(cur);
    const loc = State.ownerOf(cur.uid);
    const ow = loc && loc.where === 'equipped' ? loc.hero : -1;
    const owRo = ow >= 0 && State.isReadOnlyHero(ow);
    centerHtml = `
      <div class="fs-step">${isMax ? `<span class="fs-next">+${cur.enh} · MAX</span>` : `<span class="fs-cur">+${cur.enh}</span><i class="fs-arrow">→</i><span class="fs-next">+${target}</span>`}</div>
      <div class="fs-ringwrap">${RUNE_CIRCLE}<div class="fs-aura"></div>
        <div class="fs-ped"><div class="fs-item g${cur.grade}"><img src="assets/${SLOT[cur.slot].icon}.webp" alt=""></div></div>
      </div>
      <div class="fs-name g${cur.grade}">${cur.name}<span class="fs-enh">${cur.enh > 0 ? ' +' + cur.enh : ''}</span></div>
      ${ow >= 0 ? `<div class="fs-owner${owRo ? ' ro' : ''}"><i></i><span><b>${State.heroName(ow)}</b> 장착 중${owRo ? ` · <em class="fs-owner-ro"><i class="ci ci-lock"></i>읽기 전용</em>` : ''}</span></div>` : ''}
      <div class="fs-stars">${stars}</div>
      <div class="fs-preview">${pv}</div>
      <svg class="forge-hammer" viewBox="0 0 64 64"><g transform="rotate(-38 32 32)"><rect x="18" y="6" width="28" height="16" rx="3" fill="#d9a94e" stroke="#5a3c10" stroke-width="2"/><rect x="28" y="22" width="8" height="34" rx="2" fill="#7a5a2e" stroke="#3a2810" stroke-width="2"/></g></svg>`;
    const failKeep = Math.round((1 - rate) * ENH_FAIL_KEEP * 1000) / 10;
    const failDown = Math.round((1 - rate) * ENH_FAIL_DOWN * 1000) / 10;
    const failDestroy = Math.round((1 - rate) * ENH_FAIL_DESTROY * 1000) / 10;
    /* 2026-12-28 파괴방지석 완전 삭제 — 실패 3분기(유지 70% · 하락 20% · 파괴 10%) 상시 표시
       2026-12-29 사용자 지시: 유지 줄 아래 세부 % 행(성공/유지/하락/파괴 XX.X%) 삭제 — 확률 계산 로직은 그대로 */
    const tierBoxHtml = `
      <div class="enh-tier">
        <div class="tier-box ${!risk ? 'on' : ''}"><div class="tb-name">+1 ~ +3</div><div class="tb-val">100%</div></div>
        <div class="tier-box risk ${risk ? 'on' : ''}"><div class="tb-name">+4 ~ +15</div><div class="tb-val">실패 3분기</div></div>
      </div>`;
    const oddsHtml = (isMax || !risk) ? '' : `
      <div class="enh-odds">
        <div class="eo-line eo-split"><span class="eo-keep">유지 <b>70%</b></span><span class="eo-down">하락 <b>20%</b></span><span class="eo-destroy">파괴 <b>10%</b></span></div>
      </div>`;
    rightHtml = owRo
      ? `
      <div class="fs-lock-box"><i class="ci ci-lock"></i><div><b>고용 캐릭터 · 읽기 전용</b><em class="fs-hire-remain">남은 시간 <b data-hire-exp="${ow >= 0 && State.party[ow] ? (State.party[ow].hireExpiresAt || 0) : 0}">${ow >= 0 && State.party[ow] ? fmtHireRemain(State.party[ow].hireExpiresAt) : ''}</b></em></div></div>
      ${tierBoxHtml}
      <div class="forge-stats">
        <div class="fstat"><span>성공 확률</span><b>—</b></div>
        <div class="fstat"><span>소모 골드</span><b>—</b></div>
      </div>
      <div class="forge-actions">
        <button class="btn btn-ember btn-l forge-cta" onclick="UI.doEnhance()" disabled><span>강화 불가</span><em>읽기 전용</em></button>
      </div>`
      : `
      ${tierBoxHtml}
      <div class="forge-stats">
        <div class="fstat"><span>성공 확률</span><b class="${risk ? 'red' : 'green'}">${isMax ? '—' : Math.round(rate * 100) + '%'}</b></div>
        <div class="fstat"><span>소모 골드</span><b class="${canAfford ? 'gold' : 'red'}">${isMax ? '—' : fmt(cost) + ' G'}</b></div>
      </div>
      ${oddsHtml}
      <div class="forge-msg">${isMax ? '최대 강화 단계(+15)에 도달했습니다' : ''}</div>
      <div class="forge-actions">
        <button class="btn btn-ember btn-l forge-cta" onclick="UI.doEnhance()" ${isMax ? 'disabled' : ''}><span>${isMax ? '최대 강화' : '강화하기'}</span>${!isMax ? `<em>${fmt(cost)} G</em>` : ''}</button>
      </div>`;
  }

  el.innerHTML = `
    <div class="bg blur" style="background-image:url('assets/bg_town.webp')"></div>
    ${topbar({ back: true, title: '대장간' })}
    <div class="fg">
      <div class="fg-l panel"><div class="fg-tabs">${tabsHtml}</div><div class="well fg-well">${gridHtml}</div></div>
      <div class="fg-c panel"><div class="forge-stage">${centerHtml}</div></div>
      <div class="fg-r panel ${cur ? 'g' + cur.grade : ''}"><div class="fg-r-body">${rightHtml}</div></div>
    </div>`;
  HUD.sync();
}

function spawnForgeSparks(stageEl, n) {
  const lp = localPoint(stageEl, document.body);
  const cx = lp.x + lp.w / 2, cy = lp.y + lp.h * 0.39;
  for (let i = 0; i < n; i++) {
    const sp = document.createElement('div'); sp.className = 'spark';
    const ang = Math.random() * Math.PI * 2, dist = 20 + Math.random() * 52;
    sp.style.left = cx + 'px'; sp.style.top = cy + 'px';
    sp.style.setProperty('--dx', Math.cos(ang) * dist + 'px');
    sp.style.setProperty('--dy', (Math.sin(ang) * dist - 16) + 'px');
    sp.style.animationDuration = (0.32 + Math.random() * 0.28) + 's';
    document.body.appendChild(sp);
    setTimeout(() => sp.remove(), 700);
  }
}

/* =========================================================
   SHOP — daily rewarded-ad shop
   ========================================================= */
function renderShop() {
  const el = document.getElementById('scr-shop'); if (!el) return;
  State.ensureAdShop();
  const goldAmt = State.adGoldReward(), bagN = State.inv.bag.length, bagMaxN = State.bagMax(), bagFull = bagN >= bagMaxN;
  const cards = AD_SHOP.map(def => {
    const rem = State.adShopRemaining(def.id), blocked = rem <= 0;
    const many = def.daily > 5;   /* 2026-12-30 다이아 보급(하루 10회) — 핍을 5×2 두 줄로 압축 */
    const pips = Array.from({ length: def.daily }, (_, i) => `<i class="pip ${i < rem ? 'on' : ''}"></i>`).join('');
    let rewardHtml, noteHtml;
    if (def.id === 'gold') {
      rewardHtml = `<div class="sh-reward"><span>획득 골드</span><b class="c-gold">+${fmt(goldAmt)} G</b></div>`;
      noteHtml = `<div class="sh-note">현재 보유 골드 <b>${fmt(State.profile.gold)} G</b></div>`;
    } else if (def.id === 'gear') {
      rewardHtml = `<div class="sh-reward"><span>보장 등급</span><b class="c-rare">${GRADES[AD_GEAR_MIN_GRADE].name} 이상</b></div>`;
      noteHtml = `<div class="sh-note ${bagFull ? 'bad' : ''}">가방 <b>${bagN} / ${bagMaxN}</b>${bagFull ? ' · 가득 참' : ''}</div>`;
    } else if (def.id === 'gem') {
      rewardHtml = `<div class="sh-reward"><span>획득 다이아</span><b class="c-gem">${GEM_ICO}+${fmt(def.gem || 10)}</b></div>`;
      noteHtml = `<div class="sh-note sh-gem-note">보유 다이아 <b>${GEM_ICO}${fmt(State.profile.gems | 0)}</b></div>`;
    } else {
      rewardHtml = `<div class="sh-reward"><span>획득 스탯</span><b class="c-epic">+1 P</b></div>`;
      noteHtml = `<div class="sh-note">보유 스탯 포인트 <b>${State.profile.statPts | 0} P</b></div>`;
    }
    return `<div class="sh-card gpanel ${blocked ? 'spent' : ''}" data-ad="${def.id}">
      <div class="sh-top">
        <div class="sh-ico"><img src="${def.icon}" alt=""></div>
        <div class="sh-name">${def.name}</div>
      </div>
      ${rewardHtml}
      <div class="sh-remain${many ? ' many' : ''}"><div class="sh-pips${many ? ' many' : ''}">${pips}</div><span>남은 횟수 <b>${rem}</b> / ${def.daily}</span></div>
      ${noteHtml}
      <button class="btn btn-ember btn-m btn-block ad-btn" onclick="UI.adShopStart('${def.id}')" ${blocked ? 'disabled' : ''}>${blocked ? '오늘 횟수 소진' : `<i class="ci ci-play"></i><span>${def.cta}</span>`}</button>
    </div>`;
  }).join('');

  el.innerHTML = `
    <div class="bg blur" style="background-image:url('assets/bg_town.webp')"></div>
    ${topbar({ back: true, title: '상점' })}
    <div class="sh">
      <div class="sh-head plaque">
        <div class="sh-title"><b>일일 광고 상점</b><em>자정 초기화</em></div>
        <div class="sh-stats">
          <div><span>골드</span><b>${fmt(State.profile.gold)} G</b></div>
          <div><span>스탯 포인트</span><b>${State.profile.statPts | 0} P</b></div>
          <div><span>가방</span><b>${bagN} / ${bagMaxN}</b></div>
        </div>
      </div>
      <div class="sh-cards">${cards}</div>
    </div>`;
  HUD.sync();
}

/* ---------- AD BRIDGE (rewarded-ad hook) ----------
   2026-12-30 출시 잠금: 보상형 광고는 네이티브 앱 AdMob 전용.
   · 네이티브 앱(window.EclipseNative.showRewardedAd) → native-bridge.js 가 showRewarded 를 AdMob 보상형 호출로 교체
   · 일반 웹(네이티브 브리지 없음) → 3초 가짜 광고·보상 지급 차단, "앱에서만 광고 보상을 받을 수 있습니다" 안내만 표시 */
const AdBridge = {
  active: false, placement: null, onComplete: null, onCancel: null, _finishT: 0, _tickT: 0, _nativeId: null, _seq: 0,
  nativeAvailable() {
    try { return !!(typeof window !== 'undefined' && window.EclipseNative && typeof window.EclipseNative.showRewardedAd === 'function'); } catch (e) { return false; }
  },
  showRewarded(placement, onComplete, onCancel) {
    this._clear();
    /* 일반 웹: 네이티브 광고 브리지가 없으면 가짜 광고로 보상을 주지 않는다 */
    if (!this.nativeAvailable()) {
      this.active = false; this.placement = null; this.onComplete = null; this.onCancel = null; this._nativeId = null;
      try { if (typeof UI !== 'undefined' && UI.toast) UI.toast('앱에서만 광고 보상을 받을 수 있습니다', 'bad'); } catch (e) {}
      return false;
    }
    /* 네이티브 브리지가 감싸기 전에 호출된 경우에도 같은 계약(callbackId → window.onNativeAdReward)으로 위임한다 */
    const id = 'ad_' + (++this._seq) + '_' + Date.now();
    this._pendingNative = this._pendingNative || {};
    this._pendingNative[id] = { onComplete: onComplete || null, onCancel: onCancel || null };
    this.active = true; this.placement = placement || ''; this.onComplete = onComplete || null; this.onCancel = onCancel || null;
    this._nativeId = id;
    if (typeof window.onNativeAdReward !== 'function') {
      window.onNativeAdReward = (cid, rewarded) => { try { this._nativeResult(cid, rewarded); } catch (e) {} };
    }
    try { window.EclipseNative.showRewardedAd(id); }
    catch (e) {
      delete this._pendingNative[id];
      this.active = false; this.placement = null; this.onComplete = null; this.onCancel = null; this._nativeId = null;
      if (typeof onCancel === 'function') { try { onCancel(); } catch (e2) {} }
    }
    return true;
  },
  /* direct-path native callback (native-bridge.js 미경유 시) */
  _nativeResult(callbackId, rewarded) {
    const p = this._pendingNative && this._pendingNative[callbackId];
    if (!p) return;
    delete this._pendingNative[callbackId];
    if (this._nativeId === callbackId) { this.active = false; this.placement = null; this.onComplete = null; this.onCancel = null; this._nativeId = null; }
    if (rewarded === true || rewarded === 'true') { if (typeof p.onComplete === 'function') p.onComplete(); }
    else if (typeof p.onCancel === 'function') p.onCancel();
  },
  cancel() {
    if (!this.active) { UI.closeModal(); return; }
    const cb = this.onCancel;
    if (this._pendingNative && this._nativeId) delete this._pendingNative[this._nativeId];
    this._clear(); this.active = false; this.placement = null; this.onComplete = null; this.onCancel = null; this._nativeId = null;
    UI.closeModal();
    if (cb) cb();
  },
  _clear() { clearTimeout(this._finishT); clearInterval(this._tickT); this._finishT = 0; this._tickT = 0; },
};

/* =========================================================
   TRAITS → SKILL TREE (2026-12-28 대규모 개편)
   3대 트리(공격형 · 방어형 · 유틸형) × 5티어(캡스톤 포함) · 3페이지 프리셋 · 빌드 배지
   ========================================================= */
function skNodeHtml(n, ts, page, avail, selId) {
  const map = State.skillPage(page);
  const rank = Math.max(0, Math.min(n.max, map[n.id] | 0));
  const unlocked = skillTreeNodeUnlocked(n.tier, ts);
  const maxed = rank >= n.max;
  const can = unlocked && !maxed && avail > 0;
  const cls = 'sk-node' + (rank > 0 ? ' has' : '') + (maxed ? ' max' : '') + (unlocked ? (can ? ' avail' : ' open') : ' locked')
    + (selId === n.id ? ' sel' : '') + (n.capstone ? ' capnode' : '');
  const lockIco = !unlocked ? `<span class="sk-lock">${ICON.lock}</span>` : '';
  const capFt = n.capstone ? `<span class="sk-capft">${n.capText || ''}</span>` : '';
  return `<div class="${cls}" data-id="${n.id}" data-tier="${n.tier}" data-rank="${rank}" data-max="${n.max}" onclick="UI.traitPick('${n.id}')" title="${escAttr(n.name + ' · ' + n.desc)}">
      <span class="sk-medal"><img src="assets/${n.icon}.webp" alt="">${lockIco}<b class="sk-rank">${rank}/${n.max}</b></span>
      <span class="sk-nname">${n.name}</span>${capFt}
    </div>`;
}

function renderTraits() {
  const el = document.getElementById('scr-traits'); if (!el) return;
  const sk = State.ensureSkill();
  const active = sk.page;
  const page = UI.editPage();
  const map = State.skillPage(page);
  const spent = skillTreeSpent(map);
  const totalPts = State.traitTotalPts();
  const spentTotal = spent.offense + spent.defense + spent.utility;
  const avail = Math.max(0, totalPts - spentTotal);
  const badge = skillTreeBuildBadge(map);
  const activeBadge = skillTreeBuildBadge(State.skillPage(active));
  const isApplied = page === active;
  const plus15 = State.codexPlus15Count();
  const lvl = State.profile.level;

  if (!UI.sel.traitSel || !SKILL_TREE_NODE[UI.sel.traitSel]) UI.sel.traitSel = 'o_t1a';
  const sel = SKILL_TREE_NODE[UI.sel.traitSel];
  const ss = State.skillNodeState(sel.id, page);
  const selTreeSpent = spent[sel.tree] || 0;

  const pagesHtml = Array.from({ length: SKILLTREE_PAGES }, (_, i) => {
    const sp = skillTreeSpent(State.skillPage(i));
    const tot = sp.offense + sp.defense + sp.utility;
    const bd = skillTreeBuildBadge(State.skillPage(i));
    const act = i === active;
    return `<button class="sk-pagebtn${i === page ? ' on' : ''}${act ? ' applied' : ''}" data-page="${i}" onclick="UI.traitPageSel(${i})">
      <b>페이지 ${i + 1}${act ? ' <em>적용 중</em>' : ''}</b><span>${tot} P · ${bd.name}</span>
    </button>`;
  }).join('');

  const treesHtml = SKILL_TREES.map(T => {
    const ts = spent[T.key] || 0;
    const capDone = ts >= SKILLTREE_CAP;
    const rows = [];
    for (let tier = 1; tier <= 4; tier++) {
      const nodes = T.nodes.filter(n => n.tier === tier);
      const unlocked = skillTreeNodeUnlocked(tier, ts);
      const req = skillTreeTierRequirement(tier);
      rows.push(`<div class="sk-tier${unlocked ? '' : ' locked'}" data-tier="${tier}">
        <div class="sk-tierbar"><span class="sk-tr">T${tier}</span>${tier > 1 && !unlocked ? `<span class="sk-req">${req} P</span>` : ''}</div>
        <div class="sk-row"><span class="sk-hline${unlocked ? ' on' : ''}"></span>${nodes.map(n => skNodeHtml(n, ts, page, avail, sel.id)).join('')}</div>
      </div>`);
      if (tier < 4) {
        const nextUnlocked = skillTreeNodeUnlocked(tier + 1, ts);
        rows.push(`<div class="sk-link${nextUnlocked ? ' on' : ''}"></div>`);
      }
    }
    const cap = T.nodes.find(n => n.tier === 5);
    const capUnlocked = skillTreeNodeUnlocked(5, ts);
    rows.push(`<div class="sk-tier cap${capUnlocked ? '' : ' locked'}${capDone ? ' done' : ''}" data-tier="5">
        <div class="sk-tierbar"><span class="sk-tr">T5</span><span class="sk-req">${capDone ? '완성!' : (capUnlocked ? '투자 가능' : '99 P')}</span></div>
        <div class="sk-row caprow">${skNodeHtml(cap, ts, page, avail, sel.id)}</div>
      </div>`);
    return `<div class="sk-tree sk-${T.key}${capDone ? ' complete' : ''}" data-tree="${T.key}">
      <div class="sk-thead"><span class="sk-tname">${T.name}</span><span class="sk-tpts"><b>${ts}</b> / ${SKILLTREE_CAP}</span></div>
      <div class="sk-rows">${rows.join('')}</div>
    </div>`;
  }).join('');

  const stateCls = !ss.unlocked ? 'locked' : ss.maxed ? 'done' : (ss.avail > 0 ? 'avail' : 'locked');
  const capStatus = sel.capstone
    ? (ss.rank >= 1 ? '캡스톤 완성!' : (ss.unlocked ? '지금 투자 가능!' : `${selTreeSpent} / 99 P — ${selTreeSpent >= 99 ? '' : (99 - selTreeSpent) + ' P 더 필요'}`))
    : '';

  el.innerHTML = `
    <div class="bg blur" style="background-image:url('assets/bg_title.webp')"></div>
    ${topbar({ back: true, title: '특성' })}
    <div class="tr sk-screen">
      <div class="tr-tree panel sk-main">
        <div class="sk-top">
          <div class="sk-pages">${pagesHtml}</div>
          <div class="sk-badge sk-b-${badge.key}" data-badge="${badge.key}" title="현재 페이지 투자 비율 자동 판정"><span>빌드</span><b>${badge.name}</b></div>
          <div class="sk-pool"><span>특성 포인트</span><b>${avail}</b><em>/ ${totalPts} P</em></div>
          <button class="btn btn-iron btn-s sk-gem" onclick="UI.gemBuyAsk('trait')">${GEM_ICO}<b>${GEM_TRAIT_COST}</b><span>· 특성 +1P</span></button>
          <button class="btn ${isApplied ? 'btn-iron' : 'btn-ember'} btn-s sk-apply${isApplied ? ' is' : ''}" onclick="UI.traitApply()">${isApplied ? '적용 중' : '적용'}</button>
          <button class="btn btn-iron btn-s sk-reset" onclick="UI.traitResetAsk()">초기화</button>
        </div>
        <div class="sk-trees">${treesHtml}</div>
      </div>
      <div class="tr-side panel sk-side"><div class="ts-body">
        <div class="ts-nodehead">
          <span class="ts-node-ico"><img src="assets/${sel.icon}.webp" alt=""></span>
          <div class="ts-id"><div class="ts-name">${sel.name}</div><div class="ts-branch">${sel.treeName} · Tier ${sel.tier} ${sel.capstone ? '최종 캡스톤' : ''}</div></div>
        </div>
        <div class="ts-desc">${sel.desc}</div>
        <div class="ts-rankrow"><span>투자</span><b>${ss.rank} / ${sel.max}</b>${capStatus ? `<em class="ts-capst">${capStatus}</em>` : ''}</div>
        <div class="ts-state ${stateCls}">${ss.reason}</div>
        <div class="ts-act">
          <button class="btn btn-ember btn-s ts-add" onclick="UI.traitInvest(1)" ${ss.canInvest ? '' : 'disabled'}>+1 투자</button>
          <button class="btn btn-iron btn-s ts-addmax" onclick="UI.traitInvest(999)" ${ss.canInvest ? '' : 'disabled'}>최대 투자</button>
        </div>
        <div class="ts-sum">
          <div class="ts-sum-row"><span>총 특성 포인트</span><b>${totalPts} P</b></div>
          <div class="ts-sum-row"><span>레벨 ${lvl} · 도감 +15강 ${plus15}/${CODEX_PLUS15_TOTAL}</span><b>+${State.codexTraitPts()} P</b></div>
          <div class="ts-sum-row"><span>페이지 ${page + 1} 사용</span><b>${spentTotal} P</b></div>
          <div class="ts-sum-row"><span>적용 중 빌드</span><b class="sk-b-txt sk-b-${activeBadge.key}">${activeBadge.name}</b></div>
        </div>
      </div></div>
    </div>`;
  HUD.sync();
}

/* 2026-12-28 거래소 남은 시간 실시간 갱신 — 모달이 열려 있는 동안만(내부에서 가드) 1초 간격으로 동작 */
if (typeof setInterval === 'function') {
  setInterval(function () {
    try { if (typeof UI !== 'undefined' && UI.onExchangeTick) UI.onExchangeTick(); } catch (e) {}
  }, 1000);
}

/* =========================================================
   ECSession — 1계정 1세션 · 동일 브라우저 다중 탭/창 즉시 차단 (2026-12-29)
   · BroadcastChannel('eclipse-chronicle-session') 로 새 탭이 SESSION_TAKEOVER 전송
   · localStorage('ec_active_tab_session') 의 storage 이벤트도 폴백 감시 (모든 브라우저 호환)
   · 차단된 탭은 전투·반복·자동 저장을 즉시 멈추고 전체 차단 오버레이를 띄운다
   · 단일 탭(자동 테스트 포함)에서는 아무 것도 바뀌지 않는다
   ========================================================= */
/* =========================================================
   v1.1.0 실유저 랭킹 TOP 100 (3종 탭: 전투력 / 레벨 / 무한의 탑)
   · 서버 rpc_ranking_top — 실유저만 집계 (가짜 봇 이름 절대 금지)
   · 서버 미연결/로딩: "랭킹 데이터를 불러오는 중입니다" + 본인 기록만 정직 표시
   · 하단 내 순위 고정 바 (.rk-me)
   ========================================================= */
const RANK_TAB_DEFS = [
  { key: 'cp', label: '전투력', col: '전투력' },
  { key: 'level', label: '레벨', col: '레벨' },
  { key: 'tower', label: '무한의 탑', col: '최고층' },
];
function rankTabLabel(tab) { const d = RANK_TAB_DEFS.find(x => x.key === tab) || RANK_TAB_DEFS[0]; return d.label; }
function rankColLabel(tab) { const d = RANK_TAB_DEFS.find(x => x.key === tab) || RANK_TAB_DEFS[0]; return d.col; }
function rankJobName(cls) { return (CLASSES[cls] && CLASSES[cls].name) || '모험가'; }
function rankValueText(tab, v) {
  const n = Number(v) || 0;
  if (tab === 'level') return 'Lv.' + n;
  if (tab === 'tower') return n + 'F';
  return fmt(n);
}
function rankLocalOwn(tab) {
  const p = State.profile || {};
  let val = 0;
  if (tab === 'level') val = p.level | 0;
  else if (tab === 'tower') val = Math.max(0, (State.towerMaxFloor && State.towerMaxFloor()) | 0);
  else val = Math.max(0, Math.round((State.cp && State.cp()) || 0));
  const main = State.party && State.party[0];
  return { nickname: (State.nickname ? State.nickname() : '') || '모험가', job: main ? main.cls : null, level: p.level | 0, value: val };
}

function rankRowHtml(tab, r) {
  const me = !!r.is_me;
  const rk = r.rank | 0;
  const medal = rk === 1 ? ' top1' : (rk === 2 ? ' top2' : (rk === 3 ? ' top3' : ''));
  return `<div class="rk-row${me ? ' me' : ''}${medal}" data-rank="${rk}" data-tab="${tab}">
      <span class="rk-col rk-rk">${rk}</span>
      <span class="rk-col rk-nm"><b>${escAttr(r.nickname || '')}</b>${me ? '<em class="rk-tag">나</em>' : ''}</span>
      <span class="rk-col rk-jb">${escAttr(rankJobName(r.job))}</span>
      <span class="rk-col rk-vl">${rankValueText(tab, r.value)}</span>
    </div>`;
}

function renderRanking() {
  const el = document.getElementById('scr-ranking'); if (!el) return;
  const R = UI.rank;
  const tab = RANK_TAB_DEFS.some(d => d.key === UI.sel.rankTab) ? UI.sel.rankTab : 'cp';
  R.tab = tab;
  const serverMode = State.exServerMode ? State.exServerMode() : false;
  const cache = R.byTab[tab] || null;
  const loaded = !!(cache && cache.loaded);
  const loading = !!(cache && cache.loading) || (R.loading && R.tab === tab);
  const err = cache && cache.error;
  const rows = loaded && Array.isArray(cache.rows) ? cache.rows : [];
  const me = loaded ? cache.me : null;

  const tabsHtml = RANK_TAB_DEFS.map(d =>
    `<button class="rk-tab${d.key === tab ? ' on' : ''}" data-tab="${d.key}" role="tab" aria-selected="${d.key === tab ? 'true' : 'false'}" onclick="UI.rankTab('${d.key}')">${d.label}</button>`).join('');

  let listHtml;
  if (!serverMode) {
    listHtml = `<div class="rk-empty rk-loading"><b>랭킹 데이터를 불러오는 중입니다</b><em>실유저 랭킹은 서버 연결 후 집계됩니다</em></div>`;
  } else if (!loaded) {
    listHtml = err
      ? `<div class="rk-empty rk-loading bad"><b>랭킹 데이터를 불러오는 중입니다</b><em>${escAttr(err)}</em></div>`
      : `<div class="rk-empty rk-loading"><b>랭킹 데이터를 불러오는 중입니다</b><em>TOP 100 실유저 랭킹을 불러오고 있습니다…</em></div>`;
  } else if (!rows.length) {
    listHtml = `<div class="rk-empty"><b>아직 랭킹 기록이 없습니다</b><em>첫 번째 기록의 주인공이 되어 보세요</em></div>`;
  } else {
    listHtml = rows.map(r => rankRowHtml(tab, r)).join('');
  }

  /* 하단 내 순위 고정 바 — 서버 me 또는 로컬 본인 기록만 정직 표시 */
  let meHtml;
  if (serverMode && loaded && me) {
    const rankTxt = me.in_top ? `${me.rank}위` : `${me.rank}위`;
    const valTxt = Number(me.value) > 0 ? rankValueText(tab, me.value) : '기록 없음';
    meHtml = `<span class="rk-me-lb">내 순위</span>
      <b class="rk-me-rk">${rankTxt}</b>
      <span class="rk-me-nm">${escAttr(me.nickname || '')}</span>
      <span class="rk-me-jb">${escAttr(rankJobName(me.job))} · Lv.${me.level | 0}</span>
      <span class="rk-me-vl">${valTxt}</span>`;
  } else if (serverMode && loaded && !me) {
    meHtml = `<span class="rk-me-lb">내 순위</span><b class="rk-me-rk">–</b><span class="rk-me-nm">닉네임을 먼저 설정해 주세요</span><span class="rk-me-vl">기록 없음</span>`;
  } else {
    const own = rankLocalOwn(tab);
    meHtml = `<span class="rk-me-lb">내 기록</span><b class="rk-me-rk">–</b>
      <span class="rk-me-nm">${escAttr(own.nickname)}</span>
      <span class="rk-me-jb">${escAttr(rankJobName(own.job))} · Lv.${own.level}</span>
      <span class="rk-me-vl">${rankValueText(tab, own.value)}</span>`;
  }

  el.innerHTML = `
    <div class="bg" style="background-image:url('assets/bg_town.webp')"></div>
    <div class="rk-scrim"></div>
    ${topbar({ back: true, title: '랭킹' })}
    <div class="rk-wrap">
      <div class="rk-tabs" role="tablist">${tabsHtml}</div>
      <div class="rk-panel panel studs">
        <div class="rk-head">
          <span class="rk-col rk-rk">순위</span>
          <span class="rk-col rk-nm">닉네임</span>
          <span class="rk-col rk-jb">직업</span>
          <span class="rk-col rk-vl">${rankColLabel(tab)}</span>
        </div>
        <div class="rk-rows well" id="rk-rows">${listHtml}</div>
      </div>
      <div class="rk-me panel studs" id="rk-me">${meHtml}</div>
    </div>`;
  HUD.sync();
  if (serverMode && (!loaded || (Date.now() - (cache.at || 0)) > 15000) && !loading) {
    setTimeout(() => { if (UI.cur === 'ranking' && UI.sel.rankTab === tab) UI.rankServerRefresh(false); }, 0);
  }
  const box = document.getElementById('rk-rows');
  if (box && loaded) {
    const meRow = box.querySelector('.rk-row.me');
    if (meRow) box.scrollTop = Math.max(0, meRow.offsetTop - box.clientHeight / 2 + meRow.offsetHeight / 2);
  }
}

Object.assign(UI, {
  rankTab(tab) {
    SFX.click();
    UI.sel.rankTab = RANK_TAB_DEFS.some(d => d.key === tab) ? tab : 'cp';
    UI.rank.tab = UI.sel.rankTab;
    renderRanking();
  },
  /* 실서버 랭킹 조회 — 프로필(직업·전투력·레벨·탑 최고층) 동기화 후 rpc_ranking_top(tab, 100) */
  rankServerRefresh(force) {
    const tab = UI.sel.rankTab || 'cp';
    const R = UI.rank;
    if (!(State.exServerMode && State.exServerMode())) { renderRanking(); return Promise.resolve(); }
    const B = (typeof window !== 'undefined') ? window.EclipseBackend : null;
    const cur = R.byTab[tab] || (R.byTab[tab] = { loaded: false, loading: false, error: '', rows: [], me: null, total: 0, at: 0 });
    /* 2026-12-31 013 — 강제 새로고침(랭킹 진입): 다른 탭 캐시 TTL 도 무효화해
       탭 전환 시 15초 안이어도 레벨업·탑 갱신 후 값이 최신 DB 로 다시 반영되게 한다 */
    if (force) { Object.keys(R.byTab).forEach(k => { if (k !== tab && R.byTab[k]) R.byTab[k].at = 0; }); }
    if (cur.loading) return Promise.resolve();
    if (!force && cur.loaded && (Date.now() - (cur.at || 0)) < 15000) { renderRanking(); return Promise.resolve(); }
    cur.loading = true; cur.error = '';
    renderRanking();
    if (!B) { cur.loading = false; cur.error = '랭킹 서버에 연결할 수 없습니다'; renderRanking(); return Promise.resolve(); }
    const main = State.party && State.party[0];
    const levelNow = Math.max(1, Math.round(Number(State.profile && State.profile.level) || 1));
    const towerBest = Math.max(0, Math.round(Number((State.towerMaxFloor ? State.towerMaxFloor() : 0)) || 0));
    const sync = (typeof B.syncRankProfile === 'function')
      ? Promise.resolve().then(() => B.syncRankProfile(main ? main.cls : null, (State.cp && State.cp()) || 0, levelNow, towerBest)).catch(() => null)
      : Promise.resolve(null);
    return sync.then(() => B.rankingTop(tab, 100)).then(res => {
      cur.loading = false;
      if (res && res.ok) {
        cur.loaded = true; cur.at = Date.now(); cur.error = '';
        cur.rows = Array.isArray(res.rows) ? res.rows : [];
        cur.me = res.me || null; cur.total = res.total | 0;
      } else {
        cur.loaded = false;
        cur.error = (res && res.error && res.error.message) || '랭킹 서버에 연결할 수 없습니다';
      }
      if (UI.cur === 'ranking' && UI.sel.rankTab === tab) renderRanking();
      HUD.sync();
    }).catch(e => {
      cur.loading = false; cur.loaded = false;
      cur.error = (e && e.message) || '랭킹 서버에 연결할 수 없습니다';
      if (UI.cur === 'ranking' && UI.sel.rankTab === tab) renderRanking();
    });
  },
});

const ECSession = {
  KEY: 'ec_active_tab_session',
  CHANNEL: 'eclipse-chronicle-session',
  HEARTBEAT_MS: 120000,          /* 2026-12-29 서버 세션 가드(session-guard) 2분 간격 하트비트 */
  IP_BLOCK_TITLE: '동일 IP 접속 한도 초과',
  IP_BLOCK_MSG: '동일 네트워크(IP)에서 최대 5개 계정까지만 동시 접속할 수 있습니다.',
  id: '',
  blocked: false,
  ipBlocked: false,              /* true = 동일 IP 5계정 한도 초과 차단 (서버 429 IP_LIMIT_EXCEEDED) */
  _started: false,
  _bc: null,
  _onStorage: null,
  _onUnload: null,
  _heartbeat: null,
  _claiming: false,
  _guardOff: false,              /* session-guard 미배포(404) → 하트비트 중단 · 재요청 안 함 */

  newId() {
    try {
      if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    } catch (e) {}
    /* UUID v4 형식 폴백 (session-guard 의 session_id UUID 검증 통과용) */
    const hex = (n) => {
      let out = '';
      try {
        const a = new Uint8Array(n);
        crypto.getRandomValues(a);
        for (let i = 0; i < n; i++) out += (a[i] & 15).toString(16);
      } catch (e) {
        for (let i = 0; i < n; i++) out += Math.floor(Math.random() * 16).toString(16);
      }
      return out;
    };
    return `${hex(8)}-${hex(4)}-4${hex(3)}-8${hex(3)}-${hex(12)}`;
  },

  start() {
    if (this._started) return;
    this._started = true;
    this.id = this.newId();
    try {
      if (typeof BroadcastChannel === 'function') {
        this._bc = new BroadcastChannel(this.CHANNEL);
        this._bc.onmessage = (ev) => this.onMessage(ev && ev.data);
      }
    } catch (e) { this._bc = null; }
    this._onStorage = (ev) => { if (ev && ev.key === this.KEY) this.check(ev.newValue); };
    window.addEventListener('storage', this._onStorage);
    this._onUnload = () => this.release();
    window.addEventListener('pagehide', this._onUnload);
    window.addEventListener('beforeunload', this._onUnload);
    /* 이 탭이 활성 세션을 차지한다 — 기존 탭들은 storage 이벤트/브로드캐스트로 즉시 차단된다 */
    try { localStorage.setItem(this.KEY, this.id); } catch (e) {}
    this.post({ type: 'SESSION_TAKEOVER', sessionId: this.id, at: Date.now() });
  },

  post(msg) {
    try { if (this._bc && typeof this._bc.postMessage === 'function') this._bc.postMessage(msg); } catch (e) {}
  },

  onMessage(msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'SESSION_TAKEOVER' && msg.sessionId && msg.sessionId !== this.id) this.block();
  },

  check(activeId) {
    if (!activeId || activeId === this.id) return;
    this.block();
  },

  /* 탭을 닫거나 새로고침할 때 이 탭이 활성 세션이었다면 키를 비운다 (차단된 탭은 건드리지 않는다) */
  release() {
    if (this.blocked) return;
    try { if (localStorage.getItem(this.KEY) === this.id) localStorage.removeItem(this.KEY); } catch (e) {}
  },

  /* 전투·반복·효과음·BGM·모달 정지 (block · blockByIpLimit 공용) */
  _halt() {
    try {
      if (typeof Battle !== 'undefined' && Battle) {
        if (typeof Battle.abortForSession === 'function') Battle.abortForSession();
        else {
          Battle.running = false; Battle.active = false; Battle.repeat = null;
          try { cancelAnimationFrame(Battle.raf); } catch (e) {}
          if (typeof Battle.clearTimers === 'function') Battle.clearTimers();
        }
      }
    } catch (e) {}
    try { if (typeof VFX !== 'undefined' && VFX && typeof VFX.stop === 'function') VFX.stop(); } catch (e) {}
    try { if (typeof BGM !== 'undefined' && BGM && typeof BGM.pause === 'function') BGM.pause(); } catch (e) {}
    try { const r = document.getElementById('modal-root'); if (r) { r.classList.remove('open'); r.innerHTML = ''; } } catch (e) {}
  },

  /* 다른 탭이 세션을 이어받았다 — 전투·반복·자동 저장 정지 + 차단 오버레이 */
  block() {
    if (this.blocked) return;
    this.blocked = true;
    this.ipBlocked = false;
    this._halt();
    this.showOverlay();
    try { window.dispatchEvent(new CustomEvent('ec:session-blocked', { detail: { at: Date.now() } })); } catch (e) {}
  },

  showOverlay() {
    let el = document.getElementById('ec-session-block');
    if (!el) {
      el = document.createElement('div');
      el.id = 'ec-session-block';
      el.setAttribute('role', 'alertdialog');
      el.setAttribute('aria-modal', 'true');
      document.body.appendChild(el);
    }
    el.className = 'ec-session-block';
    el.setAttribute('aria-label', '중복 접속 차단');
    el.innerHTML = `
      <div class="ec-session-card panel">
        <span class="ec-session-lock"><i class="ci ci-lock"></i></span>
        <h2 class="ec-session-title">중복 접속 차단</h2>
        <p class="ec-session-msg">다른 창/기기에서 접속되어 현재 세션이 종료되었습니다.</p>
        <button class="btn btn-ember btn-l ec-session-reconnect" onclick="ECSession.reconnectHere()">다시 여기서 접속하기</button>
      </div>`;
    el.classList.add('show');
  },

  /* 2026-12-29 동일 IP 5계정 한도 초과 — 서버가 429 IP_LIMIT_EXCEEDED 를 명시적으로 반환할 때만 호출.
     전투·반복·효과음·모달·자동 저장(State.save 는 blocked 검사)을 즉시 멈추고 전체 차단 오버레이를 띄운다. */
  blockByIpLimit(msg, info) {
    this.ipBlocked = true;
    this.blocked = true;
    this.stopHeartbeat();
    this._halt();
    this.showIpOverlay(msg, info);
    try {
      window.dispatchEvent(new CustomEvent('ec:ip-limit-blocked', {
        detail: { at: Date.now(), reason: 'IP_LIMIT_EXCEEDED', limit: (info && info.limit) || 5, activeCount: (info && info.active_count) != null ? info.active_count : null }
      }));
    } catch (e) {}
    return true;
  },

  _esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  },

  showIpOverlay(msg, info) {
    let el = document.getElementById('ec-session-block');
    if (!el) {
      el = document.createElement('div');
      el.id = 'ec-session-block';
      el.setAttribute('role', 'alertdialog');
      el.setAttribute('aria-modal', 'true');
      document.body.appendChild(el);
    }
    el.className = 'ec-session-block ec-session-ip';
    el.setAttribute('aria-label', this.IP_BLOCK_TITLE);
    const text = (typeof msg === 'string' && msg.trim()) ? msg.trim() : this.IP_BLOCK_MSG;
    el.innerHTML = `
      <div class="ec-session-card panel">
        <span class="ec-session-lock"><i class="ci ci-lock"></i></span>
        <h2 class="ec-session-title">${this.IP_BLOCK_TITLE}</h2>
        <p class="ec-session-msg">${this._esc(text)}</p>
        <button class="btn btn-ember btn-l ec-session-reconnect ec-session-retry" onclick="ECSession.retryClaim()">다시 시도</button>
      </div>`;
    el.classList.add('show');
  },

  /* ---------- 서버 IP 세션 가드 (session-guard Edge Function) — 서버 모드 로그인 상태에서만 ---------- */
  _guardBackend() {
    try {
      const B = (typeof window !== 'undefined') ? window.EclipseBackend : null;
      if (!B || typeof B.isServer !== 'function' || !B.isServer() || typeof B.claimSession !== 'function') return null;
      if (typeof AUTH === 'undefined' || !AUTH || !AUTH.session) return null;
      return B;
    } catch (e) { return null; }
  },

  /* AUTH.start() 로 로그인 세션이 확정된 직후 호출 — claim 1회 + 2분 간격 하트비트 시작 */
  serverClaim() {
    if (this.blocked || this._guardOff) return Promise.resolve(null);
    const B = this._guardBackend();
    if (!B) return Promise.resolve(null);
    return this.claim('claim');
  },

  claim(action) {
    if (this._guardOff) return Promise.resolve(null);
    const B = this._guardBackend();
    if (!B) return Promise.resolve(null);
    if (this._claiming) return Promise.resolve(null);
    this._claiming = true;
    return Promise.resolve(B.claimSession(this.id, action || 'claim')).then((r) => {
      this._claiming = false;
      if (!r) return r;
      if (r.ok === false && r.reason === 'IP_LIMIT_EXCEEDED') {
        this.stopHeartbeat();
        this.blockByIpLimit(r.message, r);
        return r;
      }
      if (r.ok === false && r.reason === 'UNAUTHORIZED') {
        this.stopHeartbeat();
        this.onSessionExpired(r.message);
        return r;
      }
      if (r.skipped) {
        /* 404 미배포 · 네트워크 실패 → 하트비트 중단 (불필요한 404 스팸 방지) — 게임은 그대로 진행 */
        this.stopHeartbeat();
        if (r.reason === 'NOT_DEPLOYED' || r.reason === 'GUARD_NOT_DEPLOYED') this._guardOff = true;
        return r;
      }
      if (r.ok === true) {
        if (!this.blocked) this.startHeartbeat();
      }
      return r;
    }).catch(() => { this._claiming = false; this.stopHeartbeat(); return null; });
  },

  startHeartbeat() {
    if (this._heartbeat || this.blocked || this._guardOff) return;
    this._heartbeat = setInterval(() => {
      if (this.blocked || this._guardOff) { this.stopHeartbeat(); return; }
      this.claim('heartbeat');
    }, this.HEARTBEAT_MS);
  },

  stopHeartbeat() {
    if (this._heartbeat) { try { clearInterval(this._heartbeat); } catch (e) {} }
    this._heartbeat = null;
  },

  /* 401 — 로그인 세션 만료: 세션을 비우고 다시 로그인을 안내한다 */
  onSessionExpired(msg) {
    try {
      if (typeof AUTH !== 'undefined' && AUTH && AUTH.session) {
        AUTH.session = null;
        try { UI.refreshAuthUI(); } catch (e) {}
        try { UI.toast(msg || '로그인 세션이 만료되었습니다. 다시 로그인해 주세요.', 'bad'); } catch (e) {}
      }
    } catch (e) {}
  },

  /* 차단 오버레이의 '다시 시도' — 서버에 다시 claim. 통과하면 잠금 해제 후 새로고침 */
  retryClaim() {
    const btn = document.querySelector('#ec-session-block .ec-session-retry');
    const busy = (on) => { if (btn) { btn.disabled = !!on; btn.textContent = on ? '확인 중…' : '다시 시도'; } };
    const B = this._guardBackend();
    if (!B) { try { location.reload(); } catch (e) {} return Promise.resolve(null); }
    busy(true);
    return Promise.resolve(B.claimSession(this.id, 'claim')).then((r) => {
      busy(false);
      if (r && r.ok === true) {
        this._unblockForRetry();
        this.startHeartbeat();
        try { location.reload(); } catch (e) {}
        return r;
      }
      if (r && r.ok === false && r.reason === 'IP_LIMIT_EXCEEDED') {
        this.blockByIpLimit(r.message, r);
        return r;
      }
      if (r && r.ok === false && r.reason === 'UNAUTHORIZED') {
        this.onSessionExpired(r.message);
        return r;
      }
      /* 미배포/네트워크 → 잠금 해제 후 새로고침 (세션 가드 없음) */
      this._unblockForRetry();
      try { location.reload(); } catch (e) {}
      return r;
    }).catch(() => { busy(false); return null; });
  },

  _unblockForRetry() {
    this.ipBlocked = false;
    this.blocked = false;
    this.stopHeartbeat();
    const el = document.getElementById('ec-session-block');
    if (el) { el.classList.remove('show', 'ec-session-ip'); el.innerHTML = ''; }
  },

  /* 현재 탭이 다시 세션을 차지하고 새로고침 — 다른 창은 그 순간 차단된다 */
  reconnectHere() {
    const id = this.newId();
    this.blocked = false;
    this.ipBlocked = false;
    this.id = id;
    try { localStorage.setItem(this.KEY, id); } catch (e) {}
    this.post({ type: 'SESSION_TAKEOVER', sessionId: id, at: Date.now() });
    try { location.reload(); } catch (e) {}
  },
};
