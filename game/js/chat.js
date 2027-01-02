/* =========================================================
   ECLIPSE CHRONICLE — chat.js  (2026-12-30)
   로비 · 전투 실시간 전체 채팅 + 썰렁함 방지 시스템 알림
   ---------------------------------------------------------
   · 로비(#scr-lobby) · 전투(#scr-battle) 화면에서만 표시 — 접이식 1줄 미니 바 + 펼침 패널
   · 전투 중에도 패널을 열어 구경하며 채팅 가능 (전투는 멈추지 않는다 · 조작/HUD 를 가리지 않는 위치)
   · 게스트(서버 모드 비로그인): 읽기·시스템 알림 보기만 가능 — 전송 시 'Google 로그인 후 채팅할 수 있습니다'
   · 2026-12-30 출시 잠금: 가짜 데모 시드 메시지 5건 전면 삭제 — 실시간 DB 전용
   · 서버 모드: Supabase chat_messages (008_chat.sql) SELECT 200건 + Realtime 채널 chat_room_global 1개 공유
     → 서버 연결 시 실제 chat_messages 만 표시. 연결 중·일시 오프라인이면 빈 목록 + "채팅 서버에 연결 중입니다" 안내
     (가짜 메시지는 절대 표시하지 않는다)
   · 보호: 최대 80자 · 5초 쿨타임 · 연속 동일 문장 차단 · 기본 비속어 마스킹 · 신고/로컬 차단(숨기기)
   · XSS 완전 차단: 모든 메시지/닉네임은 textContent 로만 렌더 (innerHTML 에 사용자 문자열 금지)
   ========================================================= */
'use strict';

const CHAT_KEEP = 200;             /* DB(트리거)·클라이언트 공통 최신 유지 건수 */
const CHAT_MAX_LEN = 80;           /* 최대 글자 수 */
const CHAT_COOLDOWN_MS = 5000;     /* 도배 방지 쿨타임 5초 */
const CHAT_ROOM_CHANNEL = 'chat_room_global';   /* 로비·전투 공유 Realtime 채널 1개 */
const CHAT_LOCAL_KEY = 'ec_chat_local_v1';
const CHAT_BLOCK_KEY = 'ec_chat_blocked_v1';
const CHAT_REPORT_KEY = 'ec_chat_reports_v1';

/* 기본 비속어/금칙어 마스킹 — 일상어와 겹치지 않는 명확한 패턴만 */
const CHAT_PROFANITY = [
  /[시씨씨]\s*[발빨벌]/g,
  /ㅅ\s*ㅂ/g, /ㅆ\s*ㅂ/g, /ㅂ\s*ㅅ/g,
  /개\s*새\s*끼/g, /개\s*새\b/g, /개\s*년/g, /개\s*놈/g, /개\s*자식/g,
  /병\s*신/g, /좆\s*같/g, /좆\s*나/g, /좆/g,
  /지\s*랄/g, /닥\s*쳐/g, /염\s*병/g, /엠\s*창/g, /느\s*금\s*마/g,
  /새\s*끼/g, /애\s*미/g, /애\s*비/g, /창\s*녀/g, /걸\s*레/g,
  /미\s*친\s*놈/g, /미\s*친\s*년/g, /미\s*친\s*새\s*끼/g,
  /\b(fuck|shit|bitch|asshole|cunt|dick)\b/gi,
];

const Chat = {
  _inited: false,
  mode: 'local',            /* 'local' (로컬 폴백) | 'server' (Supabase) */
  serverOk: false,
  serverLoading: false,
  screen: null,
  open: false,
  actId: null,              /* 신고/차단 메뉴가 열린 메시지 id */
  messages: [],
  blocked: [],              /* 로컬 차단 목록 (userId 또는 nick:닉네임) */
  reports: {},              /* 로컬 신고 기록 { messageId: timestamp } */
  unread: 0,
  fresh: false,
  lastSentAt: 0,
  sending: false,
  stickBottom: true,
  seq: 0,
  noWs: false,              /* 테스트 훅: window.__EC_CHAT_NO_WS = true 면 Realtime 소켓 연결 생략 */
  ws: null,
  wsOpen: false,
  _reconnectTimer: 0,
  _pollTimer: 0,
  _kbTimer: 0,
  _vvBound: false,
  editing: false,          /* 2026-12-30 입력 바 편집 모드 (샘플형 상단 고정 입력 바) */
  nativeEditing: false,    /* NativeBridge.openChatInput 훅으로 네이티브 입력 바에 위임 중 */
  _fullH: 0,
  _lastToken: null,
  el: {},

  /* -------------------------------------------------------
     초기화 & 화면 결선
     ------------------------------------------------------- */
  init() {
    if (this._inited) return;
    const root = document.getElementById('chat-root');
    if (!root) return;
    this._inited = true;
    try { this.noWs = !!(typeof window !== 'undefined' && window.__EC_CHAT_NO_WS === true); } catch (e) { this.noWs = false; }
    this.loadBlockedReports();

    root.innerHTML = `
      <button class="chat-mini" id="chat-mini" type="button" onclick="Chat.toggle()" aria-label="전체 채팅 열기" aria-expanded="false">
        <span class="cm-tag">전체</span>
        <span class="cm-last" id="chat-mini-last"></span>
        <span class="cm-unread" id="chat-mini-unread">0</span>
      </button>
      <section class="chat-panel" id="chat-panel" role="dialog" aria-label="전체 채팅" aria-hidden="true">
        <div class="chat-head">
          <span class="chat-title">전체 채팅</span>
          <span class="chat-live" id="chat-live"><i></i><span id="chat-live-txt">전체 채널</span></span>
          <button type="button" class="chat-close" id="chat-close" onclick="Chat.close()" aria-label="채팅 닫기">${ICON.close}</button>
        </div>
        <div class="chat-msgs" id="chat-msgs" role="log" aria-live="off"></div>
        <div class="chat-guest" id="chat-guest">
          <span>Google 로그인 후 채팅할 수 있습니다</span>
          <button type="button" class="chat-google" onclick="Chat.signIn()">로그인</button>
        </div>
        <form class="chat-form" id="chat-form" onsubmit="Chat.submit(event)">
          <input class="chat-input" id="chat-input" type="text" maxlength="${CHAT_MAX_LEN}" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="send" aria-label="채팅 메시지" placeholder="메시지를 입력해 주세요.">
          <span class="chat-count" id="chat-count">0/${CHAT_MAX_LEN}</span>
          <button type="submit" class="chat-send" id="chat-send">확인</button>
        </form>
        <div class="chat-note" id="chat-note"></div>
      </section>`;

    this.el = {
      root,
      mini: root.querySelector('#chat-mini'),
      miniLast: root.querySelector('#chat-mini-last'),
      unread: root.querySelector('#chat-mini-unread'),
      panel: root.querySelector('#chat-panel'),
      live: root.querySelector('#chat-live'),
      liveTxt: root.querySelector('#chat-live-txt'),
      msgs: root.querySelector('#chat-msgs'),
      guest: root.querySelector('#chat-guest'),
      form: root.querySelector('#chat-form'),
      input: root.querySelector('#chat-input'),
      count: root.querySelector('#chat-count'),
      note: root.querySelector('#chat-note'),
    };

    const input = this.el.input;
    input.addEventListener('input', () => this.onInput());
    /* 2026-12-30 입력칸 포커스 → 화면을 밀지 않고 키보드 바로 위 고정 입력 바(#chat-root.editing)로 승격 */
    input.addEventListener('focus', () => {
      clearTimeout(this._kbTimer);
      if (this.isGuest()) { this.guestNotice(); try { input.blur(); } catch (e) {} return; }
      this.enterEdit();
      this.scrollBottom();
    });
    /* 편집 모드(.editing) 해제는 살짝 늦게 — 확인 버튼을 누르는 순간 input blur 로 바가 먼저 사라져 클릭이 빗나가는 것을 막는다 */
    input.addEventListener('blur', () => {
      clearTimeout(this._kbTimer);
      this._kbTimer = setTimeout(() => {
        try { if (document.activeElement !== input && this.editing) this.exitEdit(); } catch (e) { this.exitEdit(); }
      }, 240);
    });
    input.addEventListener('click', () => { if (this.isGuest()) this.guestNotice(); else this._guardScroll(); });
    /* Android WebView adjustResize 로 줄어드는 뷰포트·스크롤 점프 감시 (visualViewport) */
    this._bindViewport();

    /* 길게 누르기(520ms) → 신고/차단 메뉴 */
    const msgs = this.el.msgs;
    let lpTimer = null;
    const cancelLp = () => { if (lpTimer) { clearTimeout(lpTimer); lpTimer = null; } };
    msgs.addEventListener('pointerdown', (ev) => {
      const item = ev.target && ev.target.closest ? ev.target.closest('.chm-item') : null;
      if (!item) return;
      if (ev.target.closest('.chm-more, .chm-act')) return;
      const m = this.byId(item.dataset.id);
      if (!m || m.kind !== 'user' || this.isSelf(m) || !this.visible(m)) return;
      cancelLp();
      lpTimer = setTimeout(() => { lpTimer = null; this.showActions(m.id); }, 520);
    });
    msgs.addEventListener('pointerup', cancelLp);
    msgs.addEventListener('pointercancel', cancelLp);
    msgs.addEventListener('pointerleave', cancelLp);
    msgs.addEventListener('scroll', () => {
      const el = this.el.msgs;
      this.stickBottom = (el.scrollHeight - el.scrollTop - el.clientHeight) < 28;
    });
    msgs.addEventListener('click', (ev) => {
      if (this.actId && !(ev.target.closest && ev.target.closest('.chm-act'))) this.showActions(null);
    });

    /* 모드 결정 — 서버 모드(config + EclipseBackend.isServer)면 Supabase, 아니면 오프라인(연결 중 안내)
       020 (2027-01-02): 018 P0 에서 chat_messages anon SELECT 가 회수돼, 로그인 세션(JWT)이 없는
       부팅 직후에 anon 으로 REST 를 쏘면 401 → fallbackLocal 로 빠져 계속 오프라인으로 남았다.
       → 토큰이 없으면 401 을 쏘지 않고 로그인 대기 상태로 조용히 머문다. 로그인/세션 복구 시 refreshAuth() 가 loadServer(true) 로 복구. */
    if (this.isServerMode()) {
      this.mode = 'server';
      this._lastToken = this.hasJwt() ? this.sessionToken() : '';
      if (this.hasJwt()) {
        this.loadServer(true);
      } else {
        this.serverOk = false; this.serverLoading = false; this.awaitingAuth = true;
      }
    } else {
      this.mode = 'local';
      this.loadLocal();
    }
    this.renderAll();
  },

  loadBlockedReports() {
    try {
      const b = JSON.parse(localStorage.getItem(CHAT_BLOCK_KEY) || '[]');
      if (Array.isArray(b)) this.blocked = b.map(String).slice(0, 100);
    } catch (e) { this.blocked = []; }
    try {
      const r = JSON.parse(localStorage.getItem(CHAT_REPORT_KEY) || '{}');
      if (r && typeof r === 'object' && !Array.isArray(r)) this.reports = r;
    } catch (e) { this.reports = {}; }
  },
  saveBlocked() { try { localStorage.setItem(CHAT_BLOCK_KEY, JSON.stringify(this.blocked.slice(-100))); } catch (e) {} },
  saveReports() { try { localStorage.setItem(CHAT_REPORT_KEY, JSON.stringify(this.reports)); } catch (e) {} },

  /* -------------------------------------------------------
     모드·신원
     ------------------------------------------------------- */
  isServerMode() {
    try {
      const B = (typeof window !== 'undefined') ? window.EclipseBackend : null;
      const cfg = (typeof window !== 'undefined') ? window.ECLIPSE_CONFIG : null;
      return !!(B && typeof B.isServer === 'function' && B.isServer() && cfg && cfg.supabaseUrl);
    } catch (e) { return false; }
  },
  isGuest() {
    try { return (typeof isGuestBlocked === 'function') && isGuestBlocked(); } catch (e) { return false; }
  },
  accessToken() {
    try {
      if (typeof AUTH !== 'undefined' && AUTH && AUTH.session && AUTH.session.accessToken) return AUTH.session.accessToken;
    } catch (e) {}
    const cfg = (typeof window !== 'undefined') ? window.ECLIPSE_CONFIG : null;
    return (cfg && cfg.supabaseAnonKey) || '';
  },
  /* 020 — 실제 로그인 세션 JWT 만 (anon/publishable 키 제외). 백엔드가 토큰을 갱신하면 그 최신값을 먼저 쓴다 */
  sessionToken() {
    try {
      const B = (typeof window !== 'undefined') ? window.EclipseBackend : null;
      if (B && typeof B.sessionToken === 'function') {
        const t = String(B.sessionToken() || '');
        if (t.split('.').length === 3) return t;
      }
    } catch (e) {}
    try {
      if (typeof AUTH !== 'undefined' && AUTH && AUTH.session && AUTH.session.accessToken) {
        const t = String(AUTH.session.accessToken);
        if (t.split('.').length === 3) return t;
      }
    } catch (e) {}
    return '';
  },
  hasJwt() { return !!this.sessionToken(); },
  myId() {
    try {
      if (this.mode === 'server' && typeof AUTH !== 'undefined' && AUTH && AUTH.session) {
        const s = AUTH.session;
        const id = String(s.userId || (s.user && s.user.id) || '');
        if (id) return id;
      }
    } catch (e) {}
    return 'local:me';
  },
  myName() {
    try {
      if (typeof State !== 'undefined' && State && State.profile && typeof State.nickname === 'function') return State.nickname() || '모험가';
    } catch (e) {}
    return '모험가';
  },
  isSelf(m) { return !!(m && m.kind === 'user' && m.userId && m.userId === this.myId()); },

  /* -------------------------------------------------------
     화면 전환 (UI.show · Battle.start 에서 호출)
     ------------------------------------------------------- */
  onScreen(name) {
    if (this.editing && this.screen && this.screen !== name) this.exitEdit();
    this.screen = name;
    if (!this._inited) return;
    const root = this.el.root;
    const show = (name === 'lobby' || name === 'battle');
    root.classList.toggle('on', show);
    if (show) root.dataset.screen = name; else root.removeAttribute('data-screen');
    if (!show && this.open) this.close(true);
    if (show) {
      this.renderBar();
      if (this.open) this.renderMsgs();
    }
    if (name === 'lobby') this.refreshAuth();
  },

  /* AUTH 상태 변화(로그인/로그아웃) 반영 — UI.refreshAuthUI · Chat.onAuthChange 에서 호출 */
  refreshAuth() {
    if (!this._inited) return;
    if (this.isServerMode()) {
      /* 020: fallbackLocal 로 local 이 됐어도 서버 모드면 다시 server 로 복귀 */
      this.mode = 'server';
      const tok = this.sessionToken();
      const needLoad = (tok !== this._lastToken) || (!!tok && !this.serverOk && !this.serverLoading);
      if (needLoad) {
        this._lastToken = tok;
        this._closeWs();
        clearTimeout(this._retryTimer); this._retryTimer = 0;
        if (tok) {
          this.serverOk = false; this.awaitingAuth = false;
          this.loadServer(true);
        } else {
          this.serverLoading = false; this.serverOk = false; this.awaitingAuth = true; this.messages = [];
          this.renderAll();
        }
      }
    }
    this.renderGuest();
    this.renderBar();
    if (this.open) this.renderMsgs();
  },
  /* 020 — backend.js / AUTH 확정 직후 바로 부를 수 있는 진입점 */
  onAuthChange() { this.refreshAuth(); },
  reconnect() { this._lastToken = null; this.refreshAuth(); },
  _closeWs() {
    clearTimeout(this._reconnectTimer); this._reconnectTimer = 0;
    try { if (this.ws) { this.ws.onclose = null; this.ws.close(); } } catch (e) {}
    this.ws = null; this.wsOpen = false;
  },

  /* -------------------------------------------------------
     로컬 저장분 (EclipseBackend 없음 · 서버 폴백) — 2026-12-30 가짜 데모 시드 삭제, 실시간 DB 전용
     ------------------------------------------------------- */
  loadLocal() {
    let list = [];
    try {
      const raw = localStorage.getItem(CHAT_LOCAL_KEY);
      if (raw) {
        const j = JSON.parse(raw);
        if (Array.isArray(j)) list = j;
      }
    } catch (e) { list = []; }
    /* 구버전 가짜 데모 메시지(demo:true · bot:* · D1~D5)는 로드 시 제거 — 다시는 표시하지 않는다 */
    this.messages = list
      .filter(m => m && m.id != null && typeof m.body === 'string' && !m.demo && !/^D[1-5]$/.test(String(m.id)) && !/^bot:/.test(String(m.userId || '')))
      .slice(-CHAT_KEEP)
      .map(m => ({
        id: String(m.id),
        userId: String(m.userId || (m.kind === 'user' ? 'bot:unknown' : 'sys')),
        nickname: String(m.nickname || '모험가').slice(0, 20),
        kind: (m.kind === 'enh' || m.kind === 'drop') ? m.kind : 'user',
        body: String(m.body).slice(0, CHAT_MAX_LEN),
        grade: (m.grade === 4 || m.grade === 5) ? m.grade : null,
        createdAt: Number(m.createdAt) || Date.now(),
        demo: !!m.demo,
      }));
    this.sortMessages();
    this.saveLocal();
  },
  saveLocal() {
    if (this.mode !== 'local') return;
    try { localStorage.setItem(CHAT_LOCAL_KEY, JSON.stringify(this.messages.slice(-CHAT_KEEP))); } catch (e) {}
  },
  fallbackLocal() {
    if (this.mode === 'local' && this.messages.length) return;
    this.mode = 'local';
    this.loadLocal();
    this.renderAll();
  },

  /* -------------------------------------------------------
     서버 (Supabase REST + Realtime 1채널)
     ------------------------------------------------------- */
  chatHeaders() {
    const cfg = window.ECLIPSE_CONFIG || {};
    const tok = this.sessionToken() || this.accessToken();
    return { apikey: cfg.supabaseAnonKey || '', Authorization: 'Bearer ' + tok, Accept: 'application/json' };
  },
  loadServer(initial) {
    const cfg = (typeof window !== 'undefined') ? window.ECLIPSE_CONFIG : null;
    if (!cfg || !cfg.supabaseUrl) { this.fallbackLocal(); return; }
    if (this.mode !== 'server') return;
    /* 020 — 로그인 전(토큰 없음)에는 anon REST(401) 를 쏘지 않고 로그인 대기 */
    if (!this.hasJwt()) {
      this.serverLoading = false; this.serverOk = false; this.awaitingAuth = true;
      this.renderAll();
      return;
    }
    this.serverLoading = true;
    this.awaitingAuth = false;
    if (initial) this.renderAll();
    const url = cfg.supabaseUrl + '/rest/v1/chat_messages?select=id,user_id,nickname,kind,body,grade,created_at&order=created_at.desc,id.desc&limit=' + CHAT_KEEP;
    fetch(url, { headers: this.chatHeaders() })
      .then(res => (res && res.ok) ? res.json() : Promise.reject(new Error('HTTP ' + (res ? res.status : 0))))
      .then(rows => {
        if (!Array.isArray(rows)) throw new Error('bad payload');
        this.serverLoading = false;
        this.serverOk = true;
        this.awaitingAuth = false;
        clearTimeout(this._retryTimer); this._retryTimer = 0;
        this.messages = rows.map(r => this.normalizeRow(r)).filter(m => m && m.body);
        this.sortMessages();
        if (this.messages.length > CHAT_KEEP) this.messages = this.messages.slice(-CHAT_KEEP);
        this.unread = 0;
        this.renderAll();
        this.scrollBottom();
        this.connectRealtime();
      })
      .catch(() => {
        this.serverLoading = false;
        this.serverOk = false;
        /* 020: 서버 모드에서 401/오프라인이라고 local 모드로 강등하지 않는다(복구 불능의 원인) — 같은 server 모드로 재시도 */
        this.renderLive(); this.renderBar(); if (this.open) this.renderMsgs();
        if (this.hasJwt() && !this._retryTimer) {
          this._retryTimer = setTimeout(() => {
            this._retryTimer = 0;
            if (this.mode === 'server' && this.hasJwt() && !this.serverOk && !this.serverLoading) this.loadServer(false);
          }, 6000);
        }
      });
  },
  pollNew() {
    const cfg = (typeof window !== 'undefined') ? window.ECLIPSE_CONFIG : null;
    if (!cfg || !cfg.supabaseUrl || this.mode !== 'server' || !this.hasJwt()) return;
    const url = cfg.supabaseUrl + '/rest/v1/chat_messages?select=id,user_id,nickname,kind,body,grade,created_at&order=created_at.desc,id.desc&limit=30';
    fetch(url, { headers: this.chatHeaders() })
      .then(res => (res && res.ok) ? res.json() : Promise.reject(new Error('HTTP ' + (res ? res.status : 0))))
      .then(rows => {
        if (!Array.isArray(rows)) return;
        rows.map(r => this.normalizeRow(r)).reverse().forEach(m => {
          if (m && m.body && !this.messages.some(x => x.id === m.id)) this.pushMessage(m);
        });
      })
      .catch(() => {});
  },
  startPoll() {
    if (this.noWs || this._pollTimer) return;
    this._pollTimer = setInterval(() => { this.pollNew(); }, 20000);
  },
  scheduleReconnect() {
    if (this.noWs) return;
    if (this._reconnectTimer) return;
    this._reconnectTimer = setTimeout(() => { this._reconnectTimer = 0; this.connectRealtime(); }, 15000);
  },
  connectRealtime() {
    if (this.noWs || this.mode !== 'server' || !this.serverOk || !this.hasJwt()) return;
    if (typeof WebSocket !== 'function') { this.startPoll(); return; }
    /* 020 — 토큰이 바뀌었으면 기존 WS(옛 JWT)를 닫고 새 JWT 로 재연결 */
    const jwt = this.sessionToken();
    if (this.ws && this._wsToken && this._wsToken !== jwt) { this._closeWs(); }
    if (this.ws && (this.ws.readyState === 0 || this.ws.readyState === 1)) return;
    const cfg = window.ECLIPSE_CONFIG || {};
    if (!cfg.supabaseUrl) return;
    let wsUrl = String(cfg.supabaseUrl).replace(/^http/i, 'ws') + '/realtime/v1/websocket?apikey=' + encodeURIComponent(cfg.supabaseAnonKey || '') + '&vsn=1.0.0';
    /* access_token 은 JWT(세션)일 때만 — 새 publishable 키(anon)를 JWT 자리에 넣으면 Realtime 핸드셰이크가 거절된다. */
    if (jwt && jwt.split('.').length === 3) wsUrl += '&access_token=' + encodeURIComponent(jwt);
    let ws = null;
    try { ws = new WebSocket(wsUrl); } catch (e) { this.ws = null; this.startPoll(); this.scheduleReconnect(); return; }
    this.ws = ws;
    this._wsToken = jwt;
    let hb = null, ref = 1;
    const send = (obj) => { try { ws.send(JSON.stringify(obj)); } catch (e) {} };
    ws.onopen = () => {
      this.wsOpen = true;
      if (this._pollTimer) { try { clearInterval(this._pollTimer); } catch (e) {} this._pollTimer = 0; }
      this.renderLive();
      /* 020 — phx_join payload 에도 access_token 을 실어 보낸다(RLS 채팅 SELECT 검증) */
      const joinPayload = { config: { broadcast: { ack: false }, presence: { key: '' }, postgres_changes: [{ event: 'INSERT', schema: 'public', table: 'chat_messages' }] } };
      const curTok = this.sessionToken();
      if (curTok && curTok.split('.').length === 3) joinPayload.access_token = curTok;
      send({
        topic: 'realtime:' + CHAT_ROOM_CHANNEL, event: 'phx_join', ref: String(ref++), join_ref: '1',
        payload: joinPayload,
      });
      try {
        if (hb) clearInterval(hb);
        hb = setInterval(() => send({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: String(ref++) }), 25000);
      } catch (e) {}
    };
    ws.onmessage = (ev) => {
      let msg = null;
      try { msg = JSON.parse(ev.data); } catch (e) { return; }
      if (!msg) return;
      if (msg.event === 'postgres_changes' || msg.event === 'INSERT') {
        const rec = msg.payload && msg.payload.data && msg.payload.data.record;
        if (rec) this.onRemote(rec);
      }
    };
    ws.onerror = () => {};
    ws.onclose = () => {
      try { if (hb) clearInterval(hb); } catch (e) {}
      this.wsOpen = false;
      if (this.ws === ws) this.ws = null;
      this.renderLive();
      if (this.mode === 'server') { this.startPoll(); this.scheduleReconnect(); }
    };
  },
  onRemote(record) {
    const m = this.normalizeRow(record);
    if (m && m.body) this.pushMessage(m);
  },
  /* DB 행 / RPC 반환 message → 클라이언트 메시지 */
  normalizeRow(r) {
    if (!r || r.body == null) return null;
    const rawId = r.id != null ? String(r.id) : '';
    const id = rawId.startsWith('S') ? rawId : 'S' + rawId;
    const ts = r.created_at ? Date.parse(r.created_at) : (r.createdAt || 0);
    const kind = (r.kind === 'enh' || r.kind === 'drop') ? r.kind : 'user';
    const g = (r.grade === 4 || r.grade === 5) ? r.grade : null;
    return {
      id,
      userId: r.user_id != null ? String(r.user_id) : (r.userId != null ? String(r.userId) : (kind === 'user' ? 'unknown' : 'sys')),
      nickname: String(r.nickname || '모험가').slice(0, 20),
      kind, body: String(r.body).slice(0, CHAT_MAX_LEN), grade: kind === 'drop' ? g : null,
      createdAt: Number.isFinite(ts) && ts > 0 ? ts : Date.now(),
    };
  },

  /* -------------------------------------------------------
     메시지 저장 · 정렬 · 렌더
     ------------------------------------------------------- */
  cmpMsg(a, b) {
    const d = (a.createdAt || 0) - (b.createdAt || 0);
    if (d) return d;
    const an = Number(String(a.id).replace(/^[A-Za-z]/, '')), bn = Number(String(b.id).replace(/^[A-Za-z]/, ''));
    if (Number.isFinite(an) && Number.isFinite(bn) && an !== bn) return an - bn;
    return String(a.id).localeCompare(String(b.id));
  },
  sortMessages() { this.messages.sort((a, b) => this.cmpMsg(a, b)); },
  byId(id) { return this.messages.find(m => m.id === id) || null; },
  pushMessage(m, opts) {
    if (!m || !m.body) return false;
    if (this.messages.some(x => x.id === m.id)) return false;
    this.messages.push(m);
    this.sortMessages();
    if (this.messages.length > CHAT_KEEP) this.messages = this.messages.slice(-CHAT_KEEP);
    const quiet = !!(opts && opts.silent);
    if (!quiet) {
      const fromOther = !this.isSelf(m);
      if (fromOther) {
        if (!this.open) this.unread = Math.min(99, this.unread + 1);
        this.fresh = true;
      }
    }
    if (this.mode === 'local') this.saveLocal();
    this.renderAll();
    if (this.stickBottom) this.scrollBottom();
    return true;
  },

  blockKeyOf(m) {
    if (!m || m.kind === 'system') return '';
    return (m.userId && String(m.userId)) || ('nick:' + (m.nickname || ''));
  },
  visible(m) {
    if (!m) return false;
    if (m.kind === 'user' && m.userId) {
      const k = this.blockKeyOf(m);
      if (this.blocked.indexOf(k) >= 0 || this.blocked.indexOf('nick:' + (m.nickname || '')) >= 0) return false;
    }
    return true;
  },
  visibleMessages() { return this.messages.filter(m => this.visible(m)); },
  isReported(m) { return !!(m && this.reports && this.reports[m.id]); },

  renderAll() {
    if (!this._inited) return;
    this.renderBar();
    this.renderMsgs();
    this.renderGuest();
    this.renderLive();
    this.onInput();
  },
  /* 빈 목록 안내 — 서버 연결 전·일시 오프라인에는 "채팅 서버에 연결 중입니다" (가짜 메시지 금지) */
  emptyNote() {
    if (this.serverLoading) return '전체 채팅을 불러오는 중…';
    if (this.mode === 'server' && !this.hasJwt()) return '로그인 후 채팅을 이용할 수 있습니다';
    if (this.mode !== 'server' || !this.serverOk) return '채팅 서버에 연결 중입니다';
    return '아직 대화가 없습니다. 첫 메시지를 남겨 보세요!';
  },
  renderBar() {
    if (!this._inited) return;
    const mini = this.el.mini, last = this.el.miniLast, un = this.el.unread;
    const vis = this.visibleMessages();
    const m = vis.length ? vis[vis.length - 1] : null;
    mini.className = 'chat-mini' + (m ? (' k-' + m.kind + (m.grade ? ' g' + m.grade : '')) : '');
    if (m) last.textContent = m.body;
    else last.textContent = this.serverLoading ? '전체 채팅을 불러오는 중…' : (this.mode === 'server' && !this.hasJwt() ? '로그인 후 채팅을 이용할 수 있습니다' : (this.mode !== 'server' || !this.serverOk ? '채팅 서버에 연결 중입니다' : '아직 대화가 없습니다 — 첫 메시지를 남겨 보세요'));
    if (this.fresh && !this.open) {
      mini.classList.remove('fresh'); void mini.offsetWidth; mini.classList.add('fresh');
      this.fresh = false;
    }
    if (this.unread > 0 && !this.open) { un.textContent = this.unread > 9 ? '9+' : String(this.unread); un.classList.add('on'); }
    else un.classList.remove('on');
    mini.setAttribute('aria-label', '전체 채팅 열기' + (m ? ' — 최신: ' + m.body : ''));
  },
  renderLive() {
    if (!this._inited) return;
    const live = this.el.live, txt = this.el.liveTxt;
    let t = '전체 채널';
    let off = (this.mode !== 'server');
    if (this.mode === 'server') {
      if (this.serverLoading) t = '전체 채널 · 연결 중…';
      else if (!this.hasJwt()) { t = '전체 채널 · 로그인 필요'; off = true; }
      else if (!this.serverOk) { t = '전체 채널 · 연결 중…'; off = true; }
      else if (this.wsOpen || this.noWs) t = '전체 채널 · 실시간';
      else t = '전체 채널 · 연결 중…';
    } else {
      t = '전체 채널 · 연결 중…';
    }
    if (txt) txt.textContent = t;
    if (live) live.classList.toggle('off', off);
    if (this.el.panel) this.el.panel.classList.toggle('offline', off);
  },
  renderGuest() {
    if (!this._inited) return;
    const guest = this.isGuest();
    this.el.guest.classList.toggle('on', guest);
    this.el.input.readOnly = guest;
    this.el.input.placeholder = guest ? 'Google 로그인 후 채팅할 수 있습니다' : '메시지를 입력해 주세요.';
  },
  renderMsgs() {
    if (!this._inited) return;
    const box = this.el.msgs;
    if (!this.el.panel.classList.contains('on')) return;
    const vis = this.visibleMessages();
    box.textContent = '';
    if (!vis.length) {
      const empty = document.createElement('div');
      empty.className = 'chm-empty';
      empty.textContent = this.emptyNote();
      box.appendChild(empty);
      return;
    }
    const frag = document.createDocumentFragment();
    vis.forEach(m => frag.appendChild(this.buildMsgNode(m)));
    box.appendChild(frag);
  },
  buildMsgNode(m) {
    const item = document.createElement('div');
    item.className = 'chm-item';
    item.dataset.id = m.id;
    const row = document.createElement('div');
    row.className = 'chm k-' + m.kind + (m.grade ? ' g' + m.grade : '') + (this.isSelf(m) ? ' self' : '') + (this.isReported(m) ? ' reported' : '');

    if (m.kind === 'user') {
      const nick = document.createElement('span');
      nick.className = 'chm-nick';
      nick.textContent = m.nickname || '모험가';
      const body = document.createElement('span');
      body.className = 'chm-body';
      body.textContent = m.body;
      row.appendChild(nick);
      row.appendChild(body);
      if (this.isReported(m)) {
        const rep = document.createElement('span'); rep.className = 'chm-rep'; rep.textContent = '신고됨';
        row.appendChild(rep);
      } else if (!this.isSelf(m)) {
        const more = document.createElement('button');
        more.type = 'button'; more.className = 'chm-more'; more.setAttribute('aria-label', '메시지 메뉴'); more.textContent = '⋯';
        more.addEventListener('click', (ev) => { ev.stopPropagation(); this.showActions(this.actId === m.id ? null : m.id); });
        row.appendChild(more);
      }
    } else {
      if (m.kind === 'drop') {
        const tag = document.createElement('span');
        tag.className = 'chm-tag';
        tag.textContent = m.grade === 5 ? '신화' : '전설';
        row.appendChild(tag);
      }
      const body = document.createElement('span');
      body.className = 'chm-body';
      body.textContent = m.body;
      row.appendChild(body);
    }
    item.appendChild(row);

    if (this.actId === m.id && m.kind === 'user' && !this.isSelf(m)) {
      const act = document.createElement('div');
      act.className = 'chm-act';
      const bRep = document.createElement('button');
      bRep.type = 'button'; bRep.className = 'rep chm-act-rep'; bRep.textContent = '신고';
      bRep.addEventListener('click', (ev) => { ev.stopPropagation(); this.report(m.id); });
      const bBlk = document.createElement('button');
      bBlk.type = 'button'; bBlk.className = 'blk chm-act-blk'; bBlk.textContent = '차단';
      bBlk.addEventListener('click', (ev) => { ev.stopPropagation(); this.blockUser(m.id); });
      const bCls = document.createElement('button');
      bCls.type = 'button'; bCls.className = 'cls chm-act-cls'; bCls.textContent = '닫기';
      bCls.addEventListener('click', (ev) => { ev.stopPropagation(); this.showActions(null); });
      act.appendChild(bRep); act.appendChild(bBlk); act.appendChild(bCls);
      item.appendChild(act);
    }
    return item;
  },
  scrollBottom() {
    if (!this._inited) return;
    const box = this.el.msgs;
    box.scrollTop = box.scrollHeight;
    this.stickBottom = true;
  },
  scrollBottomSoon() { try { requestAnimationFrame(() => this.scrollBottom()); } catch (e) { this.scrollBottom(); } },

  /* -------------------------------------------------------
     열기 / 닫기
     ------------------------------------------------------- */
  toggle() { if (this.open) this.close(); else this.openPanel(); },
  openPanel() {
    if (!this._inited) return;
    if (this.screen !== 'lobby' && this.screen !== 'battle') return;
    if (typeof SFX !== 'undefined' && SFX.click) { try { SFX.click(); } catch (e) {} }
    this.open = true;
    this.actId = null;
    this.unread = 0;
    this.el.root.classList.add('open');
    this.el.panel.classList.add('on');
    this.el.panel.setAttribute('aria-hidden', 'false');
    this.el.mini.setAttribute('aria-expanded', 'true');
    this.renderBar();
    this.renderMsgs();
    this.scrollBottomSoon();
  },
  close(silent) {
    if (!this._inited) return;
    if (!silent && typeof SFX !== 'undefined' && SFX.back) { try { SFX.back(); } catch (e) {} }
    this.exitEdit();
    this.open = false;
    this.actId = null;
    clearTimeout(this._kbTimer);
    this.el.root.classList.remove('open', 'kb', 'editing');
    this.el.panel.classList.remove('on');
    this.el.panel.setAttribute('aria-hidden', 'true');
    this.el.mini.setAttribute('aria-expanded', 'false');
    try { this.el.input.blur(); } catch (e) {}
    this.renderBar();
    this.renderMsgs();
  },
  onKey(e) {
    if (!e) return false;
    if (e.key === 'Escape') {
      if (this.editing) { e.preventDefault(); this.exitEdit(); return true; }
      if (this.open) { e.preventDefault(); this.close(); return true; }
    }
    return false;
  },

  /* -------------------------------------------------------
     2026-12-30 샘플형 입력 바 — 게임 화면을 밀지 않고 키보드 바로 위에만 입력줄([메시지를 입력해 주세요.] [확인])을 띄운다
       · 포커스 시 #chat-root.editing → 패널 안 .chat-form 이 position:fixed 로 승격(JS visualViewport 위치 계산)
       · html.kb-lock 으로 입력 전 레이아웃 크기를 고정 → adjustResize 로 화면이 위로 밀리지 않는다
       · window.NativeBridge.openChatInput 훅이 있으면(v1.0.4 예정: adjustNothing + 네이티브 입력 바) 그대로 위임
     ------------------------------------------------------- */
  _isRot() {
    try { return window.matchMedia('(orientation:portrait) and (max-width:700px)').matches; } catch (e) { return false; }
  },
  _guardScroll() {
    try {
      window.scrollTo(0, 0);
      if (document.documentElement) document.documentElement.scrollTop = 0;
      if (document.body) document.body.scrollTop = 0;
    } catch (e) {}
  },
  _bindViewport() {
    if (this._vvBound) return;
    this._vvBound = true;
    const h = () => this._onViewport();
    try {
      if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', h);
        window.visualViewport.addEventListener('scroll', h);
      }
      window.addEventListener('resize', h);
      window.addEventListener('orientationchange', () => setTimeout(h, 60));
    } catch (e) {}
  },
  enterEdit() {
    if (!this._inited || this.editing) return;
    if (this.isGuest()) { this.guestNotice(); try { this.el.input.blur(); } catch (e) {} return; }
    /* 네이티브 훅 — 추후 Android v1.0.4(adjustNothing + 네이티브 '메시지를 입력해 주세요.  [확인]' 바): 자동 승격 */
    if (typeof window !== 'undefined' && window.NativeBridge && typeof window.NativeBridge.openChatInput === 'function') {
      this.editing = true; this.nativeEditing = true;
      this._guardScroll();
      try { window.NativeBridge.openChatInput(JSON.stringify({ placeholder: '메시지를 입력해 주세요.', confirm: '확인', maxLength: CHAT_MAX_LEN })); } catch (e) {}
      return;
    }
    this.editing = true;
    this._fullH = Math.max(window.innerHeight || 0, (window.visualViewport && window.visualViewport.height) || 0);
    this.el.root.classList.add('editing', 'kb');
    this._bindViewport();
    this._layoutBar();
    this._guardScroll();
    try { requestAnimationFrame(() => { if (this.editing) { this._layoutBar(); this._guardScroll(); } }); } catch (e) {}
  },
  exitEdit() {
    if (!this._inited) return;
    const was = this.editing, wasNative = this.nativeEditing;
    if (!was) return;
    this.editing = false; this.nativeEditing = false;
    clearTimeout(this._kbTimer);
    this.el.root.classList.remove('editing', 'kb');
    try {
      document.documentElement.classList.remove('kb-lock');
      document.documentElement.style.removeProperty('--ec-kb-h');
    } catch (e) {}
    if (wasNative && typeof window !== 'undefined' && window.NativeBridge && typeof window.NativeBridge.closeChatInput === 'function') {
      try { window.NativeBridge.closeChatInput(); } catch (e) {}
    }
    try { if (document.activeElement === this.el.input) this.el.input.blur(); } catch (e) {}
    this._guardScroll();
    if (this.open) this.scrollBottomSoon();
  },
  _onViewport() {
    if (!this.editing) return;
    const ih = window.innerHeight || 0;
    const full = this._fullH || ih;
    /* 키보드 열림 감지: innerHeight 가 입력 전보다 60px 이상 줄면 → 레이아웃 크기를 입력 전 크기로 고정(kb-lock) */
    try {
      if (ih > 0 && ih < full - 60) {
        document.documentElement.classList.add('kb-lock');
        document.documentElement.style.setProperty('--ec-kb-h', Math.round(full) + 'px');
      } else {
        document.documentElement.classList.remove('kb-lock');
        document.documentElement.style.removeProperty('--ec-kb-h');
      }
    } catch (e) {}
    this._layoutBar();
    this._guardScroll();
  },
  _layoutBar() {
    if (!this._inited || !this.editing || this.nativeEditing) return;
    const form = this.el.form;
    if (!form) return;
    try {
      if (this._isRot()) {
        /* CSS 회전 세로 폰: fixed 는 회전된 body(logical) 기준 — 키보드가 덮는 논리 오른쪽을 피해 왼쪽 절반 상단에 고정 */
        form.style.left = '0'; form.style.right = 'auto'; form.style.width = '50%'; form.style.top = '0'; form.style.bottom = 'auto';
        return;
      }
      const vv = window.visualViewport;
      const vh = vv ? vv.height : (window.innerHeight || 0);
      const off = vv ? (vv.offsetTop || 0) : 0;
      const bh = form.offsetHeight || 54;
      const top = Math.max(0, Math.round(off + vh - bh));
      form.style.left = '0'; form.style.right = '0'; form.style.width = 'auto'; form.style.top = top + 'px'; form.style.bottom = 'auto';
    } catch (e) {}
  },
  /* 전송 실패(빈 문장 · 쿨타임 · 연속 문장 등) — 입력 바 유지 + 입력칸 포커스 복원 */
  _keepEditing() {
    if (!this._inited || !this.editing) return;
    try { this.el.input.focus({ preventScroll: true }); } catch (e) { try { this.el.input.focus(); } catch (e2) {} }
    this._guardScroll();
  },
  /* 네이티브 입력 바 훅(v1.0.4) — 네이티브 [확인] 이 text 를 넘기면 즉시 전송 · 바 닫힘 */
  submitExternal(text) {
    if (!this._inited) return false;
    this.el.input.value = String(text == null ? '' : text);
    this.onInput();
    this.submit(null);
    return true;
  },
  cancelExternal() { this.exitEdit(); },

  /* -------------------------------------------------------
     입력 · 전송
     ------------------------------------------------------- */
  onInput() {
    if (!this._inited) return;
    const v = this.el.input.value || '';
    const n = Array.from(v).length;
    this.el.count.textContent = n + '/' + CHAT_MAX_LEN;
    this.el.count.classList.toggle('over', n > CHAT_MAX_LEN);
  },
  note(text, kind) {
    if (!this._inited) return;
    const el = this.el.note;
    el.textContent = text || '';
    el.className = 'chat-note' + (kind ? ' ' + kind : '');
  },
  guestNotice() {
    const msg = 'Google 로그인 후 채팅할 수 있습니다';
    this.note(msg, 'warn');
    if (this._inited) {
      const g = this.el.guest;
      g.classList.remove('flash'); void g.offsetWidth; g.classList.add('flash');
    }
    if (typeof UI !== 'undefined' && UI.toast) UI.toast(msg, 'bad');
  },
  signIn() {
    if (typeof AUTH !== 'undefined' && AUTH && typeof AUTH.signIn === 'function') AUTH.signIn();
  },
  /* 기본 비속어 마스킹 — 매치 길이만큼 * 로 치환 (최소 2 · 최대 4) */
  maskProfanity(text) {
    let out = String(text == null ? '' : text);
    for (const re of CHAT_PROFANITY) {
      re.lastIndex = 0;
      out = out.replace(re, (m) => {
        const len = Array.from(String(m).replace(/\s+/g, '')).length;
        return '*'.repeat(Math.max(2, Math.min(4, len)));
      });
    }
    return out;
  },
  lastOwnUserBody() {
    for (let i = this.messages.length - 1; i >= 0; i--) {
      const m = this.messages[i];
      if (m.kind === 'user' && this.isSelf(m)) return m.body;
    }
    return '';
  },
  submit(e) {
    if (e && e.preventDefault) e.preventDefault();
    if (!this._inited || this.sending) return;
    if (this.isGuest()) { this.guestNotice(); return; }

    const input = this.el.input;
    let body = String(input.value || '');
    /* 제어문자 제거 · 공백 정리 */
    body = body.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!body) { this.note('메시지를 입력해 주세요', 'warn'); this._keepEditing(); return; }
    let chars = Array.from(body);
    let truncated = false;
    if (chars.length > CHAT_MAX_LEN) {
      body = chars.slice(0, CHAT_MAX_LEN).join('');
      truncated = true;
    }
    const masked = this.maskProfanity(body);
    if (masked !== body) body = masked;

    /* 연속 동일 문장 차단 */
    if (body === this.lastOwnUserBody()) {
      this.note('같은 문장을 연속으로 보낼 수 없습니다', 'warn');
      this._keepEditing();
      return;
    }
    /* 도배 방지 5초 쿨타임 */
    const now = Date.now();
    const wait = CHAT_COOLDOWN_MS - (now - this.lastSentAt);
    if (this.lastSentAt > 0 && wait > 0) {
      this.note('도배 방지 쿨타임 — ' + Math.ceil(wait / 1000) + '초 후에 다시 보낼 수 있습니다', 'warn');
      this._keepEditing();
      return;
    }

    if (this.mode === 'server' && this.serverOk) this.postServer(body, input, truncated);
    else this.postLocal(body, input, truncated);
  },
  postLocal(body, input, truncated) {
    const now = Date.now();
    const m = {
      id: 'L' + now + '-' + (++this.seq), userId: this.myId(), nickname: this.myName(),
      kind: 'user', body, grade: null, createdAt: now,
    };
    this.lastSentAt = now;
    input.value = '';
    this.onInput();
    if (truncated) this.note('메시지는 최대 ' + CHAT_MAX_LEN + '자까지만 전송됩니다', 'warn');
    else this.note('');
    this.pushMessage(m, { silent: true });
    if (this.mode === 'local') this.saveLocal();
    /* 2026-12-30 전송 완료 → 입력 바 자동 닫힘 + 채팅 로그 맨 아래로 스크롤 */
    if (this.editing) this.exitEdit();
    this.scrollBottomSoon();
  },
  postServer(body, input, truncated) {
    const cfg = window.ECLIPSE_CONFIG || {};
    this.sending = true;
    this.note('전송 중…');
    fetch(cfg.supabaseUrl + '/rest/v1/rpc/rpc_chat_post', {
      method: 'POST',
      headers: Object.assign({ 'Content-Type': 'application/json' }, this.chatHeaders()),
      body: JSON.stringify({ p_kind: 'user', p_body: body, p_grade: null }),
    })
      .then(res => res.text().then(txt => {
        let data = null; try { data = txt ? JSON.parse(txt) : null; } catch (e) { data = null; }
        return { ok: res.ok, status: res.status, data };
      }))
      .then(({ ok, status, data }) => {
        this.sending = false;
        if (ok && data && data.ok && data.message) {
          this.lastSentAt = Date.now();
          input.value = '';
          this.onInput();
          if (truncated) this.note('메시지는 최대 ' + CHAT_MAX_LEN + '자까지만 전송됩니다', 'warn');
          else this.note('');
          this.pushMessage(this.normalizeRow(data.message), { silent: true });
          if (this.editing) this.exitEdit();
          this.scrollBottomSoon();
        } else {
          const msg = (data && (data.message || (data.error && data.error.message))) || ('메시지를 보내지 못했습니다 (' + status + ')');
          this.note(msg, 'warn');
          this._keepEditing();
        }
      })
      .catch(() => {
        this.sending = false;
        this.note('연결이 불안정해 메시지를 보내지 못했습니다', 'warn');
        this._keepEditing();
      });
  },

  /* -------------------------------------------------------
     신고 · 차단 (로컬 저장)
     ------------------------------------------------------- */
  showActions(id) {
    this.actId = id || null;
    this.renderMsgs();
    if (this.actId && this._inited) {
      const el = Array.from(this.el.msgs.children).find(x => x.dataset && x.dataset.id === this.actId);
      if (el && el.scrollIntoView) { try { el.scrollIntoView({ block: 'nearest' }); } catch (e) {} }
    }
  },
  report(id) {
    const m = this.byId(id);
    if (!m) return;
    this.reports[m.id] = Date.now();
    this.saveReports();
    this.actId = null;
    this.renderMsgs();
    this.note('신고가 접수되었습니다', 'ok');
    if (typeof UI !== 'undefined' && UI.toast) UI.toast('신고가 접수되었습니다', 'good');
  },
  blockUser(id) {
    const m = this.byId(id);
    if (!m) return;
    const key = this.blockKeyOf(m);
    if (key && this.blocked.indexOf(key) < 0) this.blocked.push(key);
    this.saveBlocked();
    this.actId = null;
    this.renderAll();
    this.note('차단했습니다 — 차단한 유저의 메시지는 숨겨집니다', 'ok');
    if (typeof UI !== 'undefined' && UI.toast) UI.toast((m.nickname || '유저') + ' 님을 차단했습니다', 'good');
  },
  clearBlocked() {
    this.blocked = [];
    this.saveBlocked();
    this.actId = null;
    this.renderAll();
    this.note('차단 목록을 비웠습니다', 'ok');
  },

  /* -------------------------------------------------------
     시스템 알림 — +12강 이상 강화 성공 / 전설(4)·신화(5) 장비 획득
     ------------------------------------------------------- */
  announceEnhance(nickname, itemName, enhLevel) {
    const lv = enhLevel | 0;
    if (lv < 12) return null;
    const nick = String(nickname || '모험가').trim() || '모험가';
    const item = String(itemName || '장비').trim() || '장비';
    return this.systemPost('enh', '[강화] ' + nick + '님이 [' + item + '] +' + lv + '강에 성공했습니다!', null);
  },
  announceDrop(nickname, itemName, grade) {
    const g = grade | 0;
    if (g < 4) return null;
    const nick = String(nickname || '모험가').trim() || '모험가';
    const item = String(itemName || '장비').trim() || '장비';
    return this.systemPost('drop', '[획득] ' + nick + '님이 [' + item + ']을(를) 획득했습니다!', g >= 5 ? 5 : 4);
  },
  announceDrops(nickname, items) {
    if (!Array.isArray(items)) return 0;
    let n = 0;
    items.forEach(it => { if (it && (it.grade | 0) >= 4) { this.announceDrop(nickname, it.name || '장비', it.grade | 0); n++; } });
    return n;
  },
  systemPost(kind, body, grade) {
    let b = String(body || '');
    const chars = Array.from(b);
    if (chars.length > CHAT_MAX_LEN) b = chars.slice(0, CHAT_MAX_LEN).join('');
    const now = Date.now();
    const localOnly = (this.mode !== 'server') || !this.serverOk || this.isGuest();
    const tempId = (localOnly ? 'L' : 'T') + now + '-' + (++this.seq);
    const m = {
      id: tempId, userId: 'sys', nickname: '시스템', kind: (kind === 'drop' ? 'drop' : 'enh'),
      body: b, grade: kind === 'drop' ? grade : null, createdAt: now,
    };
    this.pushMessage(m);
    if (localOnly) {
      if (this.mode === 'local') this.saveLocal();
      return m;
    }
    /* 서버 모드: 모두에게 보이도록 rpc_chat_post(kind, body, grade) 전송 — 실패해도 내 화면에는 남는다 */
    const cfg = window.ECLIPSE_CONFIG || {};
    fetch(cfg.supabaseUrl + '/rest/v1/rpc/rpc_chat_post', {
      method: 'POST',
      headers: Object.assign({ 'Content-Type': 'application/json' }, this.chatHeaders()),
      body: JSON.stringify({ p_kind: m.kind, p_body: b, p_grade: m.grade }),
    })
      .then(res => res.text().then(txt => {
        let data = null; try { data = txt ? JSON.parse(txt) : null; } catch (e) { data = null; }
        return { ok: res.ok, data };
      }))
      .then(({ ok, data }) => {
        if (ok && data && data.ok && data.message) {
          const idx = this.messages.findIndex(x => x.id === tempId);
          if (idx >= 0) this.messages.splice(idx, 1);
          this.pushMessage(this.normalizeRow(data.message), { silent: true });
        }
      })
      .catch(() => {});
    return m;
  },
};

/* 스크립트 로드 시점에 #chat-root 가 이미 DOM 에 있으면 즉시 초기화 */
if (document.getElementById('chat-root')) Chat.init();
else document.addEventListener('DOMContentLoaded', () => Chat.init());
