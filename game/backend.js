/* =====================================================================
 *  EclipseBackend v1.0.0 — 에클립스 크로니클 서버 연동 드롭인 모듈
 *  (기존 게임 코드를 고치지 않고 <script src="backend.js"></script> 한 줄로 붙인다)
 * ---------------------------------------------------------------------
 *  · 서버 모드(mode:'server')  : Supabase Auth(구글 로그인) + PostgREST RPC + Edge Function
 *  · 로컬 모드(mode:'local')   : window.ECLIPSE_CONFIG 가 없거나, 설정이 잘못됐거나,
 *                                 외부 통신이 차단된 환경(피클 미니앱 샌드박스)에서 자동 폴백.
 *                                 모든 메서드는 예외를 던지지 않고 { ok:false, mode:'local',
 *                                 skipped:true, reason:'LOCAL_MODE'|'OFFLINE', ... } 를 돌려주며,
 *                                 기존 로컬 게임은 그대로 돌아간다.
 *  · 런타임에 네트워크가 끊기면 즉시 로컬 모드로 내려가며(자동 degrade) 이후 호출도 안전하다.
 *
 *  설정 (index.html 에서 backend.js 보다 먼저):
 *    <script src="config.js"></script>   // window.ECLIPSE_CONFIG = {...}
 *    <script src="backend.js"></script>
 *
 *  사용 예:
 *    if (EclipseBackend.isServer()) {
 *      const r = await EclipseBackend.startBattle(stageIdx);      // 서버 nonce 발급
 *      const c = await EclipseBackend.claimStageReward(r.sessionId, true); // 서버가 보상 지급
 *    }
 * ===================================================================== */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.EclipseBackend = api;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (root) {
  'use strict';

  var VERSION = '1.1.0';
  var DEFAULT_STORAGE_KEY = 'eclipse_session_v1';
  var GRADE_PREFIX = ['강철의', '룬빛', '고대의', '용맹한', '재앙의', '일식의'];
  var AD_KINDS = ['gold', 'gear', 'stat', 'gem'];
  var DEFAULT_CONFIG = {
    supabaseUrl: '',
    supabaseAnonKey: '',
    functionsUrl: '',
    redirectUrl: '',
    googleWebClientId: '',
    autoRedirect: true,
    autoDetect: true,
    healthTimeoutMs: 2500,
    requestTimeoutMs: 12000,
    adPollIntervalMs: 1000,
    adPollTimeoutMs: 20000,
    storageKey: DEFAULT_STORAGE_KEY
  };

  /* 2026-12-29 동일 IP 5계정 세션 가드(session-guard Edge Function) — 실패 처리 정책
     false(fail-open): 404(미배포) · 네트워크 · 5xx 실패 시 조용히 허용({ ok:true, skipped:true })
     true(fail-closed): 2026-12-29 운영 Supabase 004~007 적용 + session-guard 실배포 검증 후 전환
                  (OPTIONS 204 · 무토큰 POST 401 · 실제 유저 세션 claim/heartbeat 200 · DB active_ip_hash 기록 확인)
                  → 서버 장애·미배포 시에도 차단한다.
     서버가 명시적으로 429 IP_LIMIT_EXCEEDED 를 반환할 때는 이 값과 무관하게 항상 강력 차단. */
  var SESSION_GUARD_FAIL_CLOSED = true;

  var state = {
    mode: 'local',
    config: null,
    configError: null,
    offline: false,
    lastError: null,
    session: null,
    readyPromise: null
  };

  /* =================================================================
     설정 정규화 · 초기화 · 모드 판별
     ================================================================= */
  function normalizeConfig(raw) {
    if (!raw || typeof raw !== 'object') return { ok: false, error: 'NO_CONFIG' };
    var url = typeof raw.supabaseUrl === 'string' ? raw.supabaseUrl.trim() : '';
    if (!url) return { ok: false, error: 'MISSING_SUPABASE_URL' };
    var parsed;
    try {
      parsed = new URL(url);
    } catch (e) {
      return { ok: false, error: 'INVALID_SUPABASE_URL' };
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { ok: false, error: 'INVALID_SUPABASE_URL' };
    }
    if (parsed.protocol === 'http:' && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(parsed.hostname)) {
      return { ok: false, error: 'INSECURE_SUPABASE_URL' };
    }
    var key = typeof raw.supabaseAnonKey === 'string' ? raw.supabaseAnonKey.trim() : '';
    if (!key) return { ok: false, error: 'MISSING_ANON_KEY' };
    if (key.length < 20 || /\s/.test(key)) return { ok: false, error: 'INVALID_ANON_KEY' };

    var cfg = {};
    for (var k in DEFAULT_CONFIG) cfg[k] = DEFAULT_CONFIG[k];
    for (var k2 in raw) {
      if (raw[k2] !== undefined && raw[k2] !== null) cfg[k2] = raw[k2];
    }
    cfg.supabaseUrl = url.replace(/\/+$/, '');
    cfg.supabaseAnonKey = key;
    cfg.functionsUrl = String(cfg.functionsUrl || (cfg.supabaseUrl + '/functions/v1')).replace(/\/+$/, '');
    cfg.healthTimeoutMs = Math.max(200, Number(cfg.healthTimeoutMs) || 2500);
    cfg.requestTimeoutMs = Math.max(500, Number(cfg.requestTimeoutMs) || 12000);
    cfg.adPollIntervalMs = Math.max(50, Number(cfg.adPollIntervalMs) || 1000);
    cfg.adPollTimeoutMs = Math.max(200, Number(cfg.adPollTimeoutMs) || 20000);
    return { ok: true, config: cfg };
  }

  function localReason() {
    return state.offline ? 'OFFLINE' : 'LOCAL_MODE';
  }

  function localResult(feature) {
    return {
      ok: false,
      mode: 'local',
      skipped: true,
      reason: localReason(),
      feature: feature || null,
      message: state.offline
        ? '서버에 연결할 수 없어 로컬 모드로 전환했습니다.'
        : (state.configError ? '서버 설정이 없거나 올바르지 않아 로컬 모드로 동작합니다 (' + state.configError + ').' : '로컬 모드입니다 — 서버 기능을 건너뜁니다.')
    };
  }

  function degrade(code, message) {
    state.offline = true;
    state.mode = 'local';
    state.lastError = { code: code || 'OFFLINE', message: message || '서버에 연결할 수 없습니다.' };
    return localResult('degrade');
  }

  function withTimeout(timeoutMs) {
    var ctrl = null;
    var timer = null;
    if (typeof AbortController === 'function') {
      ctrl = new AbortController();
      timer = setTimeout(function () {
        try { ctrl.abort(); } catch (e) { /* noop */ }
      }, timeoutMs);
    }
    return {
      signal: ctrl ? ctrl.signal : undefined,
      done: function () { if (timer) clearTimeout(timer); }
    };
  }

  function probeConnectivity() {
    var cfg = state.config;
    var t = withTimeout(cfg.healthTimeoutMs);
    var headers = { apikey: cfg.supabaseAnonKey };
    return Promise.resolve()
      .then(function () {
        if (typeof root.fetch !== 'function') throw new Error('fetch unavailable');
        return root.fetch(cfg.supabaseUrl + '/auth/v1/health', { method: 'GET', headers: headers, signal: t.signal });
      })
      .then(function (res) {
        t.done();
        if (res && res.ok) return true;
        state.configError = 'HEALTH_' + (res ? res.status : 'ERR');
        return false;
      })
      .catch(function () {
        t.done();
        state.offline = true;
        return false;
      });
  }

  function init(rawConfig) {
    state.configError = null;
    state.offline = false;
    state.lastError = null;
    state.session = null;
    var source = rawConfig !== undefined ? rawConfig : root.ECLIPSE_CONFIG;
    var res = normalizeConfig(source);
    if (!res.ok) {
      state.mode = 'local';
      state.config = null;
      state.configError = res.error;
      state.readyPromise = Promise.resolve('local');
      return state.readyPromise;
    }
    state.config = res.config;
    state.mode = 'server';
    state.session = loadSession();
    if (res.config.autoDetect === false) {
      state.readyPromise = Promise.resolve('server');
      return state.readyPromise;
    }
    state.readyPromise = probeConnectivity().then(function (ok) {
      if (!ok) {
        state.mode = 'local';
        if (!state.offline) state.offline = false; // health 실패(키 오류 등)는 configError 로만 표시
      }
      return state.mode;
    });
    return state.readyPromise;
  }

  function whenReady() {
    if (!state.readyPromise) init();
    return state.readyPromise.then(function () { return state.mode; });
  }

  /* =================================================================
     세션 (Supabase Auth) — localStorage 보관 + refresh
     ================================================================= */
  function storageKey() {
    return (state.config && state.config.storageKey) || DEFAULT_STORAGE_KEY;
  }

  function loadSession() {
    try {
      if (!root.localStorage) return null;
      var raw = root.localStorage.getItem(storageKey());
      if (!raw) return null;
      var s = JSON.parse(raw);
      if (s && typeof s.accessToken === 'string' && s.accessToken.length > 10) return s;
    } catch (e) { /* noop */ }
    return null;
  }

  function saveSession(s) {
    state.session = s;
    try {
      if (root.localStorage) {
        if (s) root.localStorage.setItem(storageKey(), JSON.stringify(s));
        else root.localStorage.removeItem(storageKey());
      }
    } catch (e) { /* noop */ }
  }

  function clearSession() {
    saveSession(null);
  }

  function parseHashTokens(hash) {
    if (!hash) return null;
    var h = String(hash).replace(/^#/, '');
    if (!h) return null;
    var params = {};
    h.split('&').forEach(function (kv) {
      var i = kv.indexOf('=');
      if (i > 0) {
        var k = decodeURIComponent(kv.slice(0, i).replace(/\+/g, ' '));
        var v = decodeURIComponent(kv.slice(i + 1).replace(/\+/g, ' '));
        params[k] = v;
      }
    });
    if (params.error || params.error_description) {
      return { error: params.error_description || params.error || 'oauth_error' };
    }
    if (!params.access_token) return null;
    return {
      accessToken: params.access_token,
      refreshToken: params.refresh_token || null,
      expiresAt: params.expires_at
        ? Number(params.expires_at)
        : (params.expires_in ? Math.floor(Date.now() / 1000) + Number(params.expires_in) : null),
      user: params.user ? params.user : null
    };
  }

  function sessionFromAuthResponse(data) {
    if (!data || !data.access_token) return null;
    var u = data.user || {};
    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token || null,
      expiresAt: data.expires_at ? Number(data.expires_at)
        : (data.expires_in ? Math.floor(Date.now() / 1000) + Number(data.expires_in) : null),
      user: { id: u.id || null, email: u.email || null }
    };
  }

  function captureHashSession() {
    try {
      if (!root.location || !root.location.hash) return null;
      var parsed = parseHashTokens(root.location.hash);
      if (parsed && parsed.accessToken) {
        // JWT payload 에서 user id(sub) 추출
        var uid = null;
        try {
          var payload = JSON.parse(atob(parsed.accessToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
          uid = payload.sub || null;
          if (!parsed.expiresAt && payload.exp) parsed.expiresAt = payload.exp;
        } catch (e) { /* noop */ }
        var s = {
          accessToken: parsed.accessToken,
          refreshToken: parsed.refreshToken,
          expiresAt: parsed.expiresAt || null,
          user: { id: uid, email: (parsed.user && parsed.user.email) || null }
        };
        saveSession(s);
        try {
          if (root.history && root.history.replaceState) {
            root.history.replaceState(null, '', root.location.pathname + root.location.search);
          }
        } catch (e2) { /* noop */ }
        return s;
      }
    } catch (e) { /* noop */ }
    return null;
  }

  function refreshSession(s) {
    if (!s || !s.refreshToken) return Promise.resolve(null);
    return apiFetch('/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      noAuth: true,
      body: JSON.stringify({ refresh_token: s.refreshToken })
    }).then(function (r) {
      if (r.networkError) { degrade('OFFLINE', r.message); return null; }
      if (!r.ok || !r.data || !r.data.access_token) {
        clearSession();
        return null;
      }
      var ns = sessionFromAuthResponse(r.data);
      if (ns && s.user && !ns.user.id) ns.user.id = s.user.id;
      saveSession(ns);
      return ns;
    });
  }

  function resolveSession() {
    var s = state.session || loadSession();
    if (!s) s = captureHashSession();
    if (!s) return Promise.resolve(null);
    var nowSec = Math.floor(Date.now() / 1000);
    if (s.expiresAt && s.expiresAt - 60 <= nowSec) {
      if (s.refreshToken) return refreshSession(s);
      clearSession();
      return Promise.resolve(null);
    }
    state.session = s;
    return Promise.resolve(s);
  }

  function publicSession(s) {
    return {
      userId: (s.user && s.user.id) || null,
      email: (s.user && s.user.email) || null,
      expiresAt: s.expiresAt || null,
      accessToken: s.accessToken
    };
  }

  /* =================================================================
     HTTP / RPC 공통
     ================================================================= */
  function apiFetch(path, options) {
    options = options || {};
    var cfg = state.config;
    if (!cfg) return Promise.resolve({ networkError: true, message: 'no config' });
    var url = /^https?:\/\//.test(path) ? path : cfg.supabaseUrl + path;
    var headers = { apikey: cfg.supabaseAnonKey };
    for (var hk in (options.headers || {})) headers[hk] = options.headers[hk];
    if (options.body !== undefined && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
    if (!options.noAuth) {
      var token = options.token !== undefined ? options.token : (state.session && state.session.accessToken);
      headers.Authorization = 'Bearer ' + (token || cfg.supabaseAnonKey);
    }
    if (typeof root.fetch !== 'function') {
      return Promise.resolve({ networkError: true, message: 'fetch unavailable' });
    }
    var t = withTimeout(options.timeoutMs || cfg.requestTimeoutMs);
    return Promise.resolve()
      .then(function () {
        return root.fetch(url, {
          method: options.method || 'GET',
          headers: headers,
          body: options.body,
          signal: t.signal
        });
      })
      .then(function (res) {
        t.done();
        /* 2026-12-31 012 — 서버 시계(Date 헤더) 캡처: 폰 시계를 바꿔도 거래소 쿨타임 표시가 맞도록 오프셋 보정에 사용 */
        var serverDate = null;
        try {
          var dh = (res.headers && typeof res.headers.get === 'function') ? res.headers.get('date') : null;
          var parsed = dh ? Date.parse(dh) : NaN;
          if (isFinite(parsed)) serverDate = parsed;
        } catch (e) { serverDate = null; }
        return res.text().then(function (text) {
          var data = null;
          try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
          return { httpStatus: res.status, ok: !!res.ok, data: data, serverDate: serverDate };
        });
      })
      .catch(function (err) {
        t.done();
        return { networkError: true, message: (err && err.message) || 'network error' };
      });
  }

  function makeError(code, message, extra) {
    var e = { code: code || 'ERROR', message: message || '요청을 처리하지 못했습니다.' };
    if (extra) for (var k in extra) if (extra[k] !== undefined) e[k] = extra[k];
    return e;
  }

  function normalizeRpcFailure(r, feature) {
    if (!r) return { ok: false, error: makeError('UNEXPECTED', '서버 응답이 비어 있습니다.') };
    if (r.mode === 'local') return r; // 이미 degrade 됨
    if (r.error) return { ok: false, error: r.error, feature: feature || null };
    return { ok: false, error: makeError('UNEXPECTED', '알 수 없는 서버 응답입니다.') };
  }

  function rpc(name, args) {
    return apiFetch('/rest/v1/rpc/' + name, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(args || {})
    }).then(function (res) {
      if (res.networkError) return degrade('OFFLINE', res.message);
      if (!res.ok) {
        var d = (res.data && typeof res.data === 'object') ? res.data : {};
        return {
          ok: false,
          error: makeError(d.code || ('HTTP_' + res.httpStatus), d.message || '요청이 실패했습니다.', {
            details: d.details || null,
            hint: d.hint || null
          })
        };
      }
      if (res.data && typeof res.data === 'object') return res.data;
      return { ok: true };
    });
  }

  /** 로그인 세션이 있어야 하는 서버 호출 공통 진입점 */
  function withSession(fn) {
    return whenReady().then(function (mode) {
      if (mode !== 'server') return localResult(fn.name || 'api');
      return resolveSession().then(function (s) {
        if (state.mode !== 'server') return localResult(fn.name || 'api');
        if (!s || !s.accessToken) {
          return { ok: false, error: makeError('EC401', '로그인이 필요합니다.') };
        }
        return fn(s);
      });
    });
  }

  /* =================================================================
     게임 아이템 변환 (서버 items 행 → chaos-v3 게임 item 객체)
     ================================================================= */
  function toLocalItem(row) {
    if (!row) return null;
    var st = (row.stats && typeof row.stats === 'object') ? row.stats : {};
    var grade = Number(row.grade) || 0;
    var enhance = Number(row.enhance != null ? row.enhance : (row.enh || 0));
    var baseKey = row.base_key || row.baseKey || '';
    return {
      uid: row.id,
      id: row.id,
      ownerId: row.owner_id || row.ownerId || null,
      slot: row.slot,
      baseKey: baseKey,
      grade: grade,
      ilvl: st.ilvl || 1,
      enh: enhance,
      identify: true,
      identified: true,
      bonus: Array.isArray(st.bonus) ? st.bonus.map(function (b) { return { k: b.k, v: b.v }; }) : [],
      skill: st.skill || null,
      name: (GRADE_PREFIX[grade] || '') + ' ' + baseKey,
      isNew: false,
      isListed: !!row.is_listed,
      equipped: !!row.equipped,
      source: row.source || null,
      serverId: row.id
    };
  }

  function mapProfile(row) {
    if (!row) return null;
    return {
      id: row.id,
      nickname: row.nickname,
      gold: Number(row.gold),
      gems: row.gems,
      statPoints: row.stat_points,
      level: row.level,
      xp: Number(row.xp),
      /* 2026-12-28 파괴방지석 삭제 — 서버 profiles 에 stones 컬럼 없음 */
      cpPeak: Number(row.cp_peak),
      clearedStages: Array.isArray(row.cleared_stages) ? row.cleared_stages : [],
      bestStage: row.best_stage,
      clearedCount: row.cleared_count,
      tradeBanned: !!row.trade_banned,
      banReason: row.ban_reason || null,
      riskScore: row.risk_score,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  function mapAdReward(row) {
    var res = (row && row.result && typeof row.result === 'object') ? row.result : {};
    var out = {};
    if (res.gold != null) { out.gold = Number(res.gold); if (res.balance != null) out.balance = Number(res.balance); }
    if (res.item) out.item = toLocalItem(res.item);
    if (res.stat_points != null) { out.statPoints = Number(res.stat_points); if (res.total != null) out.total = Number(res.total); }
    if (res.gems != null) { out.gems = Number(res.gems); if (res.balance != null) out.balance = Number(res.balance); }
    return out;
  }

  function readLocalCp() {
    try {
      if (root.State && typeof root.State.cp === 'function') {
        var v = Number(root.State.cp());
        if (isFinite(v) && v > 0) return v;
      }
    } catch (e) { /* noop */ }
    return null;
  }

  /* =================================================================
     광고 보상 (AdBridge → SSV 완료 폴링)
     ================================================================= */
  function showRewarded(kind, userId) {
    var cfg = state.config;
    var placement = 'adshop_' + kind;
    // 1) APK(Capacitor) AdMob 훅: custom_data=kind, user_id=uid 를 SSV 옵션으로 넘겨야 한다.
    if (typeof cfg.adRewardHook === 'function') {
      return Promise.resolve()
        .then(function () { return cfg.adRewardHook({ kind: kind, userId: userId, customData: kind, placement: placement }); })
        .then(function (r) { return { completed: r === true || !!(r && r.completed), cancelled: !!(r && r.cancelled), raw: r }; })
        .catch(function (e) { return { completed: false, error: (e && e.message) || String(e) }; });
    }
    var ads = root.EclipseAds || root.EclipseAdMob;
    if (ads && typeof ads.showRewarded === 'function') {
      return Promise.resolve()
        .then(function () { return ads.showRewarded({ kind: kind, userId: userId, customData: kind, placement: placement }); })
        .then(function (r) { return { completed: r === true || !!(r && r.completed), cancelled: !!(r && r.cancelled), raw: r }; })
        .catch(function (e) { return { completed: false, error: (e && e.message) || String(e) }; });
    }
    // 2) 게임에 이미 있는 AdBridge.showRewarded(placement, onComplete, onCancel)
    if (root.AdBridge && typeof root.AdBridge.showRewarded === 'function') {
      return new Promise(function (resolve) {
        var settled = false;
        function finish(v) { if (!settled) { settled = true; resolve(v); } }
        try {
          root.AdBridge.showRewarded(
            placement,
            function () { finish({ completed: true }); },
            function () { finish({ completed: false, cancelled: true }); }
          );
        } catch (e) {
          finish({ completed: false, error: (e && e.message) || String(e) });
        }
      });
    }
    return Promise.resolve({ completed: false, unavailable: true });
  }

  function pollAdReward(userId, kind, sinceIso) {
    var cfg = state.config;
    var deadline = Date.now() + cfg.adPollTimeoutMs;
    var query = '/rest/v1/ad_rewards?select=id,tx_id,kind,reward_date,result,created_at'
      + '&user_id=eq.' + encodeURIComponent(userId)
      + '&kind=eq.' + encodeURIComponent(kind)
      + '&created_at=gte.' + encodeURIComponent(sinceIso)
      + '&order=created_at.desc&limit=1';

    function attempt() {
      if (state.mode !== 'server') return Promise.resolve(localResult('requestAdReward'));
      return apiFetch(query, { headers: { Accept: 'application/json' } }).then(function (res) {
        if (res.networkError) return degrade('OFFLINE', res.message);
        if (res.ok && Array.isArray(res.data) && res.data.length > 0) {
          var row = res.data[0];
          return {
            ok: true,
            mode: 'server',
            kind: kind,
            txId: row.tx_id,
            rewardDate: row.reward_date,
            reward: mapAdReward(row),
            duplicate: false
          };
        }
        if (Date.now() >= deadline) {
          return {
            ok: false,
            pending: true,
            reason: 'AD_SSV_PENDING',
            message: '광고 보상 확인 대기 시간이 초과되었습니다. 광고 검증이 조금 늦게 도착하면 계정에 자동 반영됩니다.'
          };
        }
        return new Promise(function (res2) { setTimeout(res2, cfg.adPollIntervalMs); }).then(attempt);
      });
    }
    return attempt();
  }

  /* =================================================================
     공개 API
     ================================================================= */
  var Backend = {
    version: VERSION,

    get mode() { return state.mode; },
    get configError() { return state.configError; },
    get offline() { return state.offline; },
    get lastError() { return state.lastError; },
    get config() { return state.config ? JSON.parse(JSON.stringify({ supabaseUrl: state.config.supabaseUrl, functionsUrl: state.config.functionsUrl, redirectUrl: state.config.redirectUrl, autoRedirect: state.config.autoRedirect, autoDetect: state.config.autoDetect })) : null; },
    get ready() { if (!state.readyPromise) init(); return state.readyPromise; },

    isServer: function () { return state.mode === 'server'; },
    isLocal: function () { return state.mode === 'local'; },

    /** 설정을 다시 읽고 초기화한다 (테스트/설정 변경용). 반환: Promise<'server'|'local'> */
    reload: function (rawConfig) { return init(rawConfig); },

    toLocalItem: toLocalItem,

    /* ---------- 인증 ---------- */
    signInWithGoogle: function (opts) {
      opts = opts || {};
      return whenReady().then(function (mode) {
        if (mode !== 'server') return localResult('signInWithGoogle');
        var cfg = state.config;
        var hook = opts.googleAuthHook || cfg.googleAuthHook || root.EclipseGoogleAuth
          || (root.Capacitor && root.Capacitor.Plugins && (root.Capacitor.Plugins.GoogleAuth || root.Capacitor.Plugins.CapacitorGoogleAuth));

        // APK(Capacitor) 분기: 네이티브 구글 로그인 → id_token → Supabase id_token grant
        if (hook && typeof hook.signIn === 'function') {
          return Promise.resolve()
            .then(function () {
              return hook.signIn({ serverClientId: cfg.googleWebClientId, scopes: 'email profile' });
            })
            .then(function (res) {
              var idToken = res && ((res.authentication && res.authentication.idToken) || res.idToken || res.credential);
              if (!idToken) return { ok: false, error: makeError('GOOGLE_AUTH_FAILED', '구글 id_token 을 받지 못했습니다.') };
              return apiFetch('/auth/v1/token?grant_type=id_token', {
                method: 'POST',
                noAuth: true,
                body: JSON.stringify({ provider: 'google', id_token: idToken, nonce: opts.nonce })
              }).then(function (r) {
                if (r.networkError) return degrade('OFFLINE', r.message);
                if (!r.ok || !r.data || !r.data.access_token) {
                  var d = (r.data && typeof r.data === 'object') ? r.data : {};
                  return { ok: false, error: makeError('AUTH_FAILED', d.error_description || d.msg || d.error || '로그인에 실패했습니다.') };
                }
                var s = sessionFromAuthResponse(r.data);
                saveSession(s);
                return { ok: true, mode: 'server', session: publicSession(s) };
              });
            })
            .catch(function (e) {
              return { ok: false, error: makeError('GOOGLE_AUTH_FAILED', (e && e.message) || '구글 로그인이 취소되었습니다.') };
            });
        }

        // 웹 분기: Supabase OAuth(authorize) 로 이동 → 돌아올 때 URL 해시 토큰을 getSession 이 흡수
        var redirectTo = opts.redirectUrl || cfg.redirectUrl || (root.location ? (root.location.origin + root.location.pathname) : '');
        var authUrl = cfg.supabaseUrl + '/auth/v1/authorize?provider=google&scopes=email+profile'
          + (redirectTo ? '&redirect_to=' + encodeURIComponent(redirectTo) : '');
        var autoRedirect = opts.redirect !== undefined ? !!opts.redirect : cfg.autoRedirect !== false;
        if (autoRedirect && root.location && typeof root.location.assign === 'function') {
          try { root.location.assign(authUrl); } catch (e) { /* noop */ }
        }
        return { ok: true, mode: 'server', redirected: autoRedirect, redirectUrl: authUrl };
      });
    },

    signOut: function () {
      return whenReady().then(function (mode) {
        if (mode !== 'server') return localResult('signOut');
        var s = state.session;
        clearSession();
        if (!s || !s.accessToken) return { ok: true, mode: 'server' };
        return apiFetch('/auth/v1/logout', { method: 'POST', token: s.accessToken }).then(function (r) {
          if (r.networkError) return localResult('signOut');
          return { ok: true, mode: 'server' };
        });
      });
    },

    getSession: function () {
      return whenReady().then(function (mode) {
        if (mode !== 'server') {
          return { ok: false, mode: 'local', skipped: true, reason: localReason(), session: null };
        }
        return resolveSession().then(function (s) {
          if (state.mode !== 'server') {
            return { ok: false, mode: 'local', skipped: true, reason: localReason(), session: null };
          }
          return { ok: true, mode: 'server', session: s ? publicSession(s) : null };
        });
      });
    },

    /* 020 (2027-01-02) — 동기 토큰 접근자: chat.js 가 anon 키 대신 실제 로그인 세션 JWT 를 쓰도록.
       resolveSession 이 토큰을 갱신하면 state.session 이 최신값이라 항상 최신 JWT 를 돌려준다. 로그아웃/무세션이면 ''. */
    sessionToken: function () {
      try {
        if (state.mode !== 'server') return '';
        var s = state.session || loadSession();
        return (s && s.accessToken) ? String(s.accessToken) : '';
      } catch (e) { return ''; }
    },

    /* ---------- 프로필 / 닉네임 ---------- */
    getProfile: function () {
      return withSession(function () {
        var uid = state.session.user && state.session.user.id;
        if (!uid) return { ok: false, error: makeError('EC401', '로그인 세션에 사용자 정보가 없습니다.') };
        return apiFetch('/rest/v1/profiles?id=eq.' + encodeURIComponent(uid) + '&select=*', { headers: { Accept: 'application/json' } })
          .then(function (res) {
            if (res.networkError) return degrade('OFFLINE', res.message);
            if (!res.ok) {
              var d = (res.data && typeof res.data === 'object') ? res.data : {};
              return { ok: false, error: makeError(d.code || ('HTTP_' + res.httpStatus), d.message || '프로필을 불러오지 못했습니다.') };
            }
            var row = Array.isArray(res.data) ? res.data[0] : res.data;
            if (!row) return { ok: false, error: makeError('EC404', '프로필을 찾을 수 없습니다.') };
            return { ok: true, mode: 'server', profile: mapProfile(row) };
          });
      });
    },

    setNickname: function (nick) {
      return withSession(function () {
        return rpc('rpc_set_nickname', { p_nick: nick }).then(function (r) {
          if (r && r.ok) return { ok: true, mode: 'server', nickname: r.nickname, syncedListings: r.synced_listings };
          return normalizeRpcFailure(r, 'setNickname');
        });
      });
    },

    /**
     * 동일 IP 5계정 동시 접속 제한 — session-guard Edge Function 호출
     *   POST ${functionsUrl}/session-guard  { action:'claim'|'heartbeat', session_id }
     * 반환:
     *   · 200          → { ok:true, action, session_id, active_count, limit, active_ip_hash_set:true }
     *   · 429 / IP_LIMIT_EXCEEDED → { ok:false, reason:'IP_LIMIT_EXCEEDED', limit:5, active_count, message }  ← 유일한 강력 차단
     *   · 401          → { ok:false, reason:'UNAUTHORIZED', message }  (세션 만료 안내)
     *   · 404(미배포) · 네트워크 · 5xx → { ok:true, skipped:true, reason:'NOT_DEPLOYED'|'NETWORK'|'HTTP_xxx' }
     *                  (SESSION_GUARD_FAIL_CLOSED=false 일 때만. 로컬 모드도 차단 없음)
     */
    claimSession: function (sessionId, action) {
      var act = (action === 'heartbeat') ? 'heartbeat' : 'claim';
      return whenReady().then(function (mode) {
        if (mode !== 'server') {
          var lr = localResult('claimSession');
          lr.ok = true; // 로컬 모드(로컬 폴백·피클 미니앱 샌드박스)는 세션 가드가 없다 — 차단하지 않는다
          lr.action = act;
          return lr;
        }
        return resolveSession().then(function (s) {
          if (state.mode !== 'server') {
            var lr2 = localResult('claimSession');
            lr2.ok = true;
            lr2.action = act;
            return lr2;
          }
          if (!s || !s.accessToken) {
            return { ok: false, reason: 'UNAUTHORIZED', action: act, error: makeError('EC401', '로그인이 필요합니다.'), message: '로그인이 필요합니다.' };
          }
          if (!sessionId || typeof sessionId !== 'string') {
            return { ok: false, reason: 'BAD_SESSION_ID', action: act, error: makeError('EC400', '세션 ID가 없습니다.'), message: '세션 ID가 없습니다.' };
          }
          var cfg = state.config;
          return apiFetch(cfg.functionsUrl + '/session-guard', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', apikey: cfg.supabaseAnonKey },
            token: s.accessToken,
            body: JSON.stringify({ action: act, session_id: sessionId })
          }).then(function (res) {
            if (res.networkError) {
              if (SESSION_GUARD_FAIL_CLOSED) {
                return { ok: false, reason: 'GUARD_UNREACHABLE', action: act, message: '접속 확인 서버에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.' };
              }
              return { ok: true, skipped: true, reason: 'NETWORK', action: act, message: res.message || 'network error' };
            }
            var d = (res.data && typeof res.data === 'object') ? res.data : {};
            if (res.httpStatus === 429 || d.reason === 'IP_LIMIT_EXCEEDED') {
              return {
                ok: false,
                reason: 'IP_LIMIT_EXCEEDED',
                action: act,
                limit: Number(d.limit) || 5,
                active_count: (d.active_count !== undefined && d.active_count !== null) ? Number(d.active_count) : null,
                message: d.message || '동일 네트워크(IP)에서 최대 5개 계정까지만 동시 접속할 수 있습니다.',
                httpStatus: res.httpStatus || 429
              };
            }
            if (res.httpStatus === 401) {
              return {
                ok: false,
                reason: 'UNAUTHORIZED',
                action: act,
                httpStatus: 401,
                message: d.message || '로그인 세션이 만료되었습니다. 다시 로그인해 주세요.',
                error: makeError('EC401', d.message || '로그인 세션이 만료되었습니다.')
              };
            }
            if (res.httpStatus === 404) {
              if (SESSION_GUARD_FAIL_CLOSED) {
                return { ok: false, reason: 'GUARD_NOT_DEPLOYED', action: act, httpStatus: 404, message: '접속 확인 기능이 아직 준비되지 않았습니다.' };
              }
              return { ok: true, skipped: true, reason: 'NOT_DEPLOYED', action: act, httpStatus: 404 };
            }
            if (res.httpStatus >= 200 && res.httpStatus < 300 && d.ok === true) {
              return {
                ok: true,
                action: act,
                session_id: d.session_id || sessionId,
                active_count: (d.active_count !== undefined && d.active_count !== null) ? Number(d.active_count) : null,
                limit: (d.limit !== undefined && d.limit !== null) ? Number(d.limit) : 5,
                active_ip_hash_set: d.active_ip_hash_set !== false,
                httpStatus: res.httpStatus
              };
            }
            if (SESSION_GUARD_FAIL_CLOSED) {
              return { ok: false, reason: d.reason || ('HTTP_' + res.httpStatus), action: act, httpStatus: res.httpStatus, message: d.message || '접속 확인에 실패했습니다.' };
            }
            return { ok: true, skipped: true, reason: d.reason || ('HTTP_' + res.httpStatus), action: act, httpStatus: res.httpStatus };
          });
        });
      }).catch(function (err) {
        if (SESSION_GUARD_FAIL_CLOSED) return { ok: false, reason: 'GUARD_ERROR', action: act, message: (err && err.message) || String(err) };
        return { ok: true, skipped: true, reason: 'ERROR', action: act, message: (err && err.message) || String(err) };
      });
    },

    /* ---------- 전투 ---------- */
    /* 016 서버 정본 — 스테이지 전투 시작(세션 발급) · 보상 수령 (State.srvCall 이 직접 쓰는 것은 call()) */
    startBattle: function (stageId, diff, slot) {
      return withSession(function () {
        return rpc('rpc_start_battle', { p_stage_id: Math.round(Number(stageId)), p_diff: Math.round(Number(diff) || 0), p_slot: Math.round(Number(slot) || 0) }).then(function (r) {
          if (r && r.ok) {
            return {
              ok: true,
              mode: 'server',
              sessionId: r.session_id,
              stageId: r.stage_id,
              diff: Number(r.diff) || 0,
              startedAt: r.started_at,
              serverTime: r.server_time,
              expiresInSec: r.expires_in_sec
            };
          }
          return normalizeRpcFailure(r, 'startBattle');
        });
      });
    },

    claimStageReward: function (sessionId, win, opts) {
      opts = opts || {};
      return withSession(function () {
        var args = { p_session_id: sessionId, p_win: !!win };
        if (opts.goldBonusPct != null && isFinite(Number(opts.goldBonusPct))) args.p_gold_bonus_pct = Math.round(Number(opts.goldBonusPct));
        if (opts.xpBonusPct != null && isFinite(Number(opts.xpBonusPct))) args.p_xp_bonus_pct = Math.round(Number(opts.xpBonusPct));
        return rpc('rpc_claim_stage_reward', args).then(function (r) {
          if (r && r.ok && r.win === false) {
            return { ok: true, mode: 'server', win: false, sessionId: r.session_id, stageId: r.stage_id };
          }
          if (r && r.ok) {
            return {
              ok: true,
              mode: 'server',
              win: true,
              sessionId: r.session_id,
              stageId: r.stage_id,
              firstClear: !!r.first_clear,
              xpGain: Number(r.xp_gain),
              goldGain: Number(r.gold_gain),
              gemsGain: Number(r.gems_gain),
              levelUp: Number(r.level_up),
              level: r.level,
              xp: Number(r.xp),
              statPoints: r.stat_points,
              gold: Number(r.gold),
              gems: r.gems,
              clearedCount: r.cleared_count,
              bestStage: r.best_stage,
              elapsedMs: Number(r.elapsed_ms),
              drops: []
            };
          }
          return normalizeRpcFailure(r, 'claimStageReward');
        });
      });
    },

    /* ---------- 강화 (2026-12-28: 방지석 삭제 · 실패 3분기 keep/down/destroy) ---------- */
    enhanceItem: function (itemId) {
      return withSession(function () {
        return rpc('rpc_enhance_item', { p_item_id: itemId }).then(function (r) {
          if (r && r.ok) {
            return {
              ok: true,
              mode: 'server',
              outcome: r.outcome,
              success: !!r.success,
              destroyed: !!r.destroyed,
              kept: !!r.kept,
              down: !!r.down,
              cost: Number(r.cost),
              target: r.target,
              from: r.from != null ? r.from : null,
              to: r.to != null ? r.to : null,
              enhance: r.enhance != null ? r.enhance : null,
              gold: Number(r.gold),
              item: toLocalItem(r.item)
            };
          }
          return normalizeRpcFailure(r, 'enhanceItem');
        });
      });
    },

    /* ---------- 거래소 ---------- */
    listItem: function (itemId, price) {
      return withSession(function () {
        return rpc('rpc_list_gear', { p_item_id: itemId, p_price: Math.round(Number(price)) }).then(function (r) {
          if (r && r.ok) {
            return {
              ok: true, mode: 'server',
              listingId: r.listing_id, itemId: r.item_id, price: Number(r.price),
              sellerNickname: r.seller_nickname, status: r.status, createdAt: r.created_at,
              item: toLocalItem(r.item)
            };
          }
          return normalizeRpcFailure(r, 'listItem');
        });
      });
    },

    buyListing: function (listingId, slot) {
      return withSession(function () {
        var args = { p_listing_id: listingId };
        if (slot != null) args.p_slot = Math.round(Number(slot) || 0);
        return rpc('rpc_buy_listing', args).then(function (r) {
          if (r && r.ok) {
            return {
              ok: true, mode: 'server',
              listingId: r.listing_id, price: Number(r.price), fee: Number(r.fee), net: Number(r.net),
              /* 2026-12-28 장비 판매 수수료 10% — fee/net 은 레거시 호환(sale_fee/seller_payout 과 동일값) */
              saleFee: Number(r.sale_fee != null ? r.sale_fee : r.fee),
              sellerPayout: Number(r.seller_payout != null ? r.seller_payout : r.net),
              gold: Number(r.gold_after != null ? r.gold_after : r.gold), sellerNickname: r.seller_nickname, item: toLocalItem(r.item), items: r.items || null
            };
          }
          return normalizeRpcFailure(r, 'buyListing');
        });
      });
    },

    cancelListing: function (listingId) {
      return withSession(function () {
        return rpc('rpc_cancel_gear_listing', { p_listing_id: listingId }).then(function (r) {
          if (r && r.ok) {
            return {
              ok: true, mode: 'server',
              listingId: r.listing_id, itemId: r.item_id, status: r.status,
              cancelledAt: r.cancelled_at, item: toLocalItem(r.item)
            };
          }
          return normalizeRpcFailure(r, 'cancelListing');
        });
      });
    },

    /* 017: 구 rpc_set_item_equipped 폐기 — 서버 정본 rpc_equip_item / rpc_unequip_item */
    equipItem: function (itemId, heroSlot, key) {
      return withSession(function () {
        return rpc('rpc_equip_item', { p_item_id: itemId, p_hero_slot: Math.round(Number(heroSlot) || 0), p_key: key || null }).then(function (r) {
          if (r && r.ok) return { ok: true, mode: 'server', item: toLocalItem(r.item), items: r.items || null };
          return normalizeRpcFailure(r, 'equipItem');
        });
      });
    },

    unequipItem: function (heroSlot, key, slot) {
      return withSession(function () {
        var args = { p_hero_slot: Math.round(Number(heroSlot) || 0), p_key: key };
        if (slot != null) args.p_slot = Math.round(Number(slot) || 0);
        return rpc('rpc_unequip_item', args).then(function (r) {
          if (r && r.ok) return { ok: true, mode: 'server', item: toLocalItem(r.item), items: r.items || null };
          return normalizeRpcFailure(r, 'unequipItem');
        });
      });
    },

    fetchMarketListings: function (opts) {
      opts = opts || {};
      return withSession(function () {
        var limit = Math.max(1, Math.min(100, Math.round(Number(opts.limit) || 50)));
        var q = '/rest/v1/market_listings?select=id,seller_id,seller_nickname,item_id,price,status,created_at,'
          + 'items(id,owner_id,slot,base_key,grade,enhance,stats,is_listed,equipped,source)'
          + '&status=eq.active&order=created_at.desc&limit=' + limit;
        return apiFetch(q, { headers: { Accept: 'application/json' } }).then(function (res) {
          if (res.networkError) return degrade('OFFLINE', res.message);
          if (!res.ok) {
            var d = (res.data && typeof res.data === 'object') ? res.data : {};
            return { ok: false, error: makeError(d.code || ('HTTP_' + res.httpStatus), d.message || '거래소를 불러오지 못했습니다.') };
          }
          var rows = Array.isArray(res.data) ? res.data : [];
          return {
            ok: true, mode: 'server',
            listings: rows.map(function (row) {
              return {
                id: row.id,
                sellerId: row.seller_id,
                sellerNickname: row.seller_nickname,
                itemId: row.item_id,
                price: Number(row.price),
                status: row.status,
                createdAt: row.created_at,
                item: toLocalItem(row.items)
              };
            })
          };
        });
      });
    },

    /* ---------- 메인 캐릭터 거래소 (v3 최신 규칙: 주인공만 등록 가능) ---------- */
    listMainHero: function (heroSnapshot, price) {
      return withSession(function () {
        return rpc('rpc_list_main_hero', { p_hero_snapshot: heroSnapshot, p_price: Math.round(Number(price)) }).then(function (r) {
          if (r && r.ok) {
            return {
              ok: true, mode: 'server',
              listingId: r.listing_id, price: Number(r.price), fee: Number(r.fee), payout: Number(r.payout),
              sellerNickname: r.seller_nickname, status: r.status, createdAt: r.created_at,
              expiresAt: r.expires_at || null, durationSec: Number(r.duration_sec || 259200),
              hireCount: Number(r.hire_count || 0), totalEarned: Number(r.total_earned || 0), unclaimedGold: Number(r.unclaimed_gold || 0),
              hireFeeTotal: Number(r.hire_fee_total || 0),
              gold: Number(r.gold), hero: r.hero
            };
          }
          return normalizeRpcFailure(r, 'listMainHero');
        });
      });
    },

    cancelHeroListing: function (listingId) {
      return withSession(function () {
        return rpc('rpc_cancel_hero_listing', { p_listing_id: listingId }).then(function (r) {
          if (r && r.ok) {
            return {
              ok: true, mode: 'server',
              listingId: r.listing_id, status: r.status, cancelledAt: r.cancelled_at,
              unclaimedGold: Number(r.unclaimed_gold || 0), hireCount: Number(r.hire_count || 0), totalEarned: Number(r.total_earned || 0), hireFeeTotal: Number(r.hire_fee_total || 0), hero: r.hero
            };
          }
          return normalizeRpcFailure(r, 'cancelHeroListing');
        });
      });
    },

    buyHeroListing: function (listingId) {
      return withSession(function () {
        return rpc('rpc_buy_hero_listing', { p_listing_id: listingId }).then(function (r) {
          if (r && r.ok) {
            return {
              ok: true, mode: 'server',
              listingId: r.listing_id, price: Number(r.price), gold: Number(r.gold),
              sellerNickname: r.seller_nickname, soldAt: r.sold_at, hero: r.hero
            };
          }
          return normalizeRpcFailure(r, 'buyHeroListing');
        });
      });
    },

    /* ---------- 2026-12-28 고용 1회 24시간 · 고용비 수령 수수료 10% · 고용비 수령 ---------- */
    hireHeroListing: function (listingId) {
      return withSession(function () {
        return rpc('rpc_hire_hero_listing', { p_listing_id: listingId }).then(function (r) {
          if (r && r.ok) {
            return {
              ok: true, mode: 'server',
              listingId: r.listing_id, hireId: r.hire_id, price: Number(r.price), gold: Number(r.gold),
              sellerNickname: r.seller_nickname, status: r.status, expiresAt: r.expires_at,
              hireFee: Number(r.hire_fee || 0), ownerNet: Number(r.owner_net || 0),
              hireDurationSec: Number(r.hire_duration_sec || 86400), hireExpiresAt: r.hire_expires_at || null,
              hireCount: Number(r.hire_count || 0), totalEarned: Number(r.total_earned || 0), unclaimedGold: Number(r.unclaimed_gold || 0),
              hireFeeTotal: Number(r.hire_fee_total || 0),
              hiredAt: r.hired_at, hero: r.hero
            };
          }
          return normalizeRpcFailure(r, 'hireHeroListing');
        });
      });
    },

    claimHeroHireEarnings: function (listingId) {
      return withSession(function () {
        return rpc('rpc_claim_hero_hire_earnings', { p_listing_id: listingId }).then(function (r) {
          if (r && r.ok) {
            return {
              ok: true, mode: 'server',
              listingId: r.listing_id, claimed: Number(r.claimed), gold: Number(r.gold),
              hireCount: Number(r.hire_count || 0), totalEarned: Number(r.total_earned || 0),
              hireFeeTotal: Number(r.hire_fee_total || 0),
              unclaimedGold: Number(r.unclaimed_gold || 0), status: r.status
            };
          }
          return normalizeRpcFailure(r, 'claimHeroHireEarnings');
        });
      });
    },

    fetchHeroMarketListings: function (opts) {
      opts = opts || {};
      return withSession(function () {
        var limit = Math.max(1, Math.min(100, Math.round(Number(opts.limit) || 50)));
        var q = '/rest/v1/hero_market_listings?select=id,seller_id,seller_nickname,hero_snapshot,price,fee,status,created_at,expires_at,hire_count,total_earned,hire_fee_total,unclaimed_gold'
          + '&status=eq.active&order=created_at.desc&limit=' + limit;
        return apiFetch(q, { headers: { Accept: 'application/json' } }).then(function (res) {
          if (res.networkError) return degrade('OFFLINE', res.message);
          if (!res.ok) {
            var d = (res.data && typeof res.data === 'object') ? res.data : {};
            return { ok: false, error: makeError(d.code || ('HTTP_' + res.httpStatus), d.message || '메인 캐릭터 거래소를 불러오지 못했습니다.') };
          }
          var rows = Array.isArray(res.data) ? res.data : [];
          return {
            ok: true, mode: 'server',
            listings: rows.map(function (row) {
              return {
                id: row.id,
                sellerId: row.seller_id,
                sellerNickname: row.seller_nickname,
                hero: row.hero_snapshot,
                price: Number(row.price),
                fee: Number(row.fee),
                status: row.status,
                createdAt: row.created_at,
                expiresAt: row.expires_at || null,
                hireCount: Number(row.hire_count || 0),
                totalEarned: Number(row.total_earned || 0),
                hireFeeTotal: Number(row.hire_fee_total || 0),
                unclaimedGold: Number(row.unclaimed_gold || 0)
              };
            })
          };
        });
      });
    },


    /* =================================================================
       v1.1.0 (009_server_authority.sql) — 서버 권위 RPC 래퍼
       ================================================================= */
    /* 2027-01-02 016 — 서버 정본 RPC 범용 호출: 016_server_auth_gold.sql 의 rpc_* 를 이름/인자 그대로 부른다.
       반환은 RPC 가 돌려준 jsonb 객체({ok:true,...} 또는 {ok:false,error:{...}}) 그대로다. */
    call: function (name, args) {
      return withSession(function () {
        return rpc(String(name), (args && typeof args === 'object') ? args : {});
      });
    },

    heartbeat: function (clientNow) {
      return withSession(function () {
        var args = {};
        if (clientNow) args.p_client_now = clientNow;
        return rpc('rpc_heartbeat', args).then(function (r) {
          if (r && r.ok) return { ok: true, mode: 'server', userId: r.user_id, serverNow: r.server_now, nickname: r.nickname, job: r.job, level: Number(r.level), gold: Number(r.gold), gems: Number(r.gems), cpPeak: Number(r.cp_peak) };
          return normalizeRpcFailure(r, 'heartbeat');
        });
      });
    },

    /* 2027-01-02 022 — 서버 장비 드랍 포함 매핑 (기존 state.js srvCall 경로와 호환: 같은 필드명 유지 + items/added/mailed/missed 추가) */
    claimOfflineReward: function (clientLastSeen, slot) {
      return withSession(function () {
        var args = {};
        if (clientLastSeen) args.p_client_last_seen = clientLastSeen;
        if (slot != null && isFinite(Number(slot))) args.p_slot = Math.max(0, Math.min(2, Math.round(Number(slot))));
        return rpc('rpc_claim_offline_reward', args).then(function (r) {
          if (r && r.ok) {
            var items = Array.isArray(r.items) ? r.items : [];
            return { ok: true, mode: 'server', claimId: r.claim_id, slot: r.slot, elapsedSec: Number(r.elapsed_sec), cappedSec: Number(r.capped_sec), capped: !!r.capped, gold: Number(r.gold), xp: Number(r.xp), levelUp: Number(r.level_up), level: Number(r.level), goldAfter: Number(r.gold_after), gemsAfter: Number(r.gems_after),
              diff: Number(r.diff || 0), dropCount: Number(r.drop_count != null ? r.drop_count : (r.est_drops || 0)),
              items: items, added: Number(r.added || 0), mailed: Number(r.mailed || 0), missed: Number(r.missed || 0),
              bagCap: r.bag_cap != null ? Number(r.bag_cap) : null, bagCount: r.bag_count != null ? Number(r.bag_count) : null,
              itemsSnapshot: Array.isArray(r.items_snapshot) ? r.items_snapshot : null };
          }
          return normalizeRpcFailure(r, 'claimOfflineReward');
        });
      });
    },

    adRewardStatus: function () {
      return withSession(function () {
        return rpc('rpc_ad_reward_status', {}).then(function (r) {
          if (r && r.ok) return { ok: true, mode: 'server', date: r.date, gold: r.gold, gear: r.gear, stat: r.stat, gem: r.gem };
          return normalizeRpcFailure(r, 'adRewardStatus');
        });
      });
    },

    /* 광고 시청 직후(AdBridge 완료) SSV 지급 원장을 폴링 — 광고를 다시 틀지 않는다 */
    pollAdRewardNow: function (kind) {
      var k = String(kind || '').toLowerCase();
      if (AD_KINDS.indexOf(k) < 0) return Promise.resolve({ ok: false, error: makeError('EC400', '광고 보상 종류가 올바르지 않습니다 (gold/gear/stat/gem).') });
      return withSession(function (s) {
        var uid = s.user && s.user.id;
        if (!uid) return { ok: false, error: makeError('EC401', '로그인 세션에 사용자 정보가 없습니다.') };
        var sinceIso = new Date(Date.now() - 60000).toISOString();
        return pollAdReward(uid, k, sinceIso);
      });
    },

    dungeonEnter: function (key) {
      return withSession(function () {
        return rpc('rpc_dungeon_enter', { p_dungeon: String(key) }).then(function (r) {
          if (r && r.ok) return { ok: true, mode: 'server', dungeon: r.dungeon, day: r.day, used: Number(r.used), limit: Number(r.limit), remaining: Number(r.remaining), goldExtra: Number(r.gold_extra), adExtra: Number(r.ad_extra), goldExtraLeft: Number(r.gold_extra_left), adExtraLeft: Number(r.ad_extra_left) };
          return normalizeRpcFailure(r, 'dungeonEnter');
        });
      });
    },
    dungeonBuyExtra: function (key) {
      return withSession(function () {
        return rpc('rpc_dungeon_buy_extra', { p_dungeon: String(key) }).then(function (r) {
          if (r && r.ok) return { ok: true, mode: 'server', dungeon: r.dungeon, cost: Number(r.cost), gold: Number(r.gold), used: Number(r.used), limit: Number(r.limit), remaining: Number(r.remaining), goldExtra: Number(r.gold_extra), adExtra: Number(r.ad_extra) };
          return normalizeRpcFailure(r, 'dungeonBuyExtra');
        });
      });
    },
    dungeonAdExtra: function (key) {
      return withSession(function () {
        return rpc('rpc_dungeon_ad_extra', { p_dungeon: String(key) }).then(function (r) {
          if (r && r.ok) return { ok: true, mode: 'server', dungeon: r.dungeon, used: Number(r.used), limit: Number(r.limit), remaining: Number(r.remaining), goldExtra: Number(r.gold_extra), adExtra: Number(r.ad_extra) };
          return normalizeRpcFailure(r, 'dungeonAdExtra');
        });
      });
    },
    dungeonClaimFloor: function (key, floor, win) {
      return withSession(function () {
        return rpc('rpc_dungeon_claim_floor', { p_dungeon: String(key), p_floor: Math.round(Number(floor)), p_win: !!win }).then(function (r) {
          if (r && r.ok) return { ok: true, mode: 'server', win: r.win !== false, dungeon: r.dungeon, floor: Number(r.floor), first: !!r.first, gold: Number(r.gold || 0), xp: Number(r.xp || 0), gems: Number(r.gems || 0), traitGain: Number(r.trait_gain || 0), levelUp: Number(r.level_up || 0), goldAfter: Number(r.gold_after || 0), gemsAfter: Number(r.gems_after || 0), items: Number(r.items || 0), item: r.item ? toLocalItem(r.item) : null, bonusMythic: !!r.bonus_mythic, maxFloor: Number(r.max_floor || 0), claimed50: !!r.claimed50 };
          return normalizeRpcFailure(r, 'dungeonClaimFloor');
        });
      });
    },

    /* 017: 구 rpc_list_gear_snapshot(jsonb) 폐기 — 서버 items 행을 직접 등록하는 rpc_list_gear(uuid, bigint) */
    listGear: function (itemId, price) {
      return withSession(function () {
        return rpc('rpc_list_gear', { p_item_id: itemId, p_price: Math.round(Number(price)) }).then(function (r) {
          if (r && r.ok) return { ok: true, mode: 'server', listingId: r.listing_id, itemId: r.item_id, price: Number(r.price), fee: Number(r.fee), net: Number(r.net), gold: Number(r.gold_after != null ? r.gold_after : r.gold), sellerNickname: r.seller_nickname, status: r.status, createdAt: r.created_at, item: toLocalItem(r.item), items: r.items || null };
          return normalizeRpcFailure(r, 'listGear');
        });
      });
    },

    /* ---------- v1.1.0 실유저 결투장 (020: 서버가 방어덱·승패를 서버 DB 파생으로 직접 판정) ---------- */
    pvpSetDefense: function (snapshot, cp, job, level) {
      return withSession(function () {
        return rpc('rpc_pvp_set_defense', { p_snapshot: snapshot || {}, p_cp: Math.round(Number(cp) || 0), p_job: job || null, p_level: level != null ? Math.round(Number(level)) : null }).then(function (r) {
          if (r && r.ok) return { ok: true, mode: 'server', isNew: !!r.new, rank: Number(r.rank), rating: Number(r.rating), cp: Number(r.cp), nickname: r.nickname, job: r.job, level: Number(r.level), heroCount: Number(r.hero_count) || 0, snapshotAt: r.snapshot_at, weekKey: r.week_key, open: !!r.open, openAt: r.open_at, seasonEndAt: r.season_end_at || '', dailyUsed: Number(r.daily_used) || 0, dailyMax: Number(r.daily_max) || 0, dailyRemaining: Number(r.daily_remaining) || 0, dailyFree: Number(r.daily_free) || 0, dailyAdExtra: Number(r.daily_ad_extra) || 0, adExtraLeft: Number(r.ad_extra_left) || 0 };
          return normalizeRpcFailure(r, 'pvpSetDefense');
        });
      });
    },
    pvpView: function () {
      return withSession(function () {
        return rpc('rpc_pvp_view', {}).then(function (r) {
          if (r && r.ok) return { ok: true, mode: 'server', open: !!r.open, openAt: r.open_at, weekKey: r.week_key, seasonKey: r.season_key || '', seasonStartAt: r.season_start_at || '', seasonEndAt: r.season_end_at || '', seasonDays: Number(r.season_days) || 7, my: r.my, near: Array.isArray(r.near) ? r.near : [], rows: Array.isArray(r.rows) ? r.rows : [], pending: r.pending || null, lastSettledWeek: r.last_settled_week, settledSeasons: r.settled_seasons || {}, claimedWeeks: r.claimed_weeks || {} };
          return normalizeRpcFailure(r, 'pvpView');
        });
      });
    },
    pvpSettleSeason: function () {
      return withSession(function () {
        return rpc('rpc_pvp_settle_season', {}).then(function (r) {
          if (r && r.ok) return { ok: true, mode: 'server', seasonKey: r.season_key, seasonStartAt: r.season_start_at, seasonEndAt: r.season_end_at, seasonDays: Number(r.season_days) || 7, weekKey: r.week_key, settledNow: !!r.settled_now, settled: !!r.settled, settledInfo: r.settled_info || null, lastSettledWeek: r.last_settled_week, settledSeasons: r.settled_seasons || {} };
          return normalizeRpcFailure(r, 'pvpSettleSeason');
        });
      });
    },
    pvpBeginMatch: function (opponentId) {
      return withSession(function () {
        return rpc('rpc_pvp_begin_match', { p_opponent_id: opponentId }).then(function (r) {
          if (r && r.ok) return { ok: true, mode: 'server', matchId: r.match_id, weekKey: r.week_key, dailyDate: r.daily_date, my: r.my, opponent: r.opponent };
          return normalizeRpcFailure(r, 'pvpBeginMatch');
        });
      });
    },
    pvpFinishMatch: function (matchId, victory) {
      return withSession(function () {
        return rpc('rpc_pvp_finish_match', { p_match_id: matchId, p_victory: !!victory }).then(function (r) {
          if (r && r.ok) return { ok: true, mode: 'server', matchId: r.match_id, victory: !!r.victory, rankBefore: Number(r.rank_before), rankAfter: Number(r.rank_after), ratingBefore: Number(r.rating_before), ratingAfter: Number(r.rating_after), delta: Number(r.delta), dailyUsed: Number(r.daily_used), dailyRemaining: Number(r.daily_remaining), dailyMax: Number(r.daily_max) || Number(r.daily_used) + Number(r.daily_remaining), wins: Number(r.wins), losses: Number(r.losses), weekKey: r.week_key, weeklyGold: Number(r.weekly_gold), sim: r.sim || null, opponent: r.opponent };
          return normalizeRpcFailure(r, 'pvpFinishMatch');
        });
      });
    },
    pvpSettleWeek: function () {
      return withSession(function () {
        return rpc('rpc_pvp_settle_week', {}).then(function (r) {
          if (r && r.ok) return { ok: true, mode: 'server', settled: !!r.settled, weekKey: r.week_key, pending: r.pending || null, lastSettledWeek: r.last_settled_week, claimedWeeks: r.claimed_weeks || {} };
          return normalizeRpcFailure(r, 'pvpSettleWeek');
        });
      });
    },
    pvpClaimWeekly: function () {
      return withSession(function () {
        return rpc('rpc_pvp_claim_weekly', {}).then(function (r) {
          if (r && r.ok) return { ok: true, mode: 'server', week: r.week, rank: Number(r.rank), gold: Number(r.gold), goldAfter: Number(r.gold_after) };
          return normalizeRpcFailure(r, 'pvpClaimWeekly');
        });
      });
    },

    /* ---------- v1.1.0 실유저 랭킹 TOP 100 (3종 탭) ---------- */
    rankingTop: function (tab, limit) {
      return withSession(function () {
        return rpc('rpc_ranking_top', { p_tab: String(tab || 'cp'), p_limit: Math.max(1, Math.min(100, Math.round(Number(limit) || 100))) }).then(function (r) {
          if (r && r.ok) return { ok: true, mode: 'server', tab: r.tab, limit: Number(r.limit), total: Number(r.total), rows: Array.isArray(r.rows) ? r.rows : [], me: r.me || null, serverTime: r.server_time };
          return normalizeRpcFailure(r, 'rankingTop');
        });
      });
    },
    /* 2026-12-31 013 — 랭킹 3종(전투력·레벨·무한의 탑) 동기화: 직업·전투력 + 레벨 + 탑 최고층 4인자 */
    syncRankProfile: function (job, cp, level, towerBest) {
      return withSession(function () {
        var args = {};
        if (job) args.p_job = String(job);
        /* 020 — p_cp 는 서버가 무시한다(서버 파생 CP 사용). 위조 차단 위해 클라 값을 보내지 않는다 */
        if (level != null && isFinite(Number(level))) args.p_level = Math.round(Number(level));
        if (towerBest != null && isFinite(Number(towerBest))) args.p_tower_best = Math.round(Number(towerBest));
        return rpc('rpc_sync_rank_profile', args).then(function (r) {
          if (r && r.ok) return { ok: true, mode: 'server', nickname: r.nickname, job: r.job, level: Number(r.level), cpPeak: Number(r.cp_peak), towerFloor: Number(r.tower_floor) };
          return normalizeRpcFailure(r, 'syncRankProfile');
        });
      });
    },

    /* 2026-12-31 014 — 클라우드 세이브: localStorage 스냅샷을 서버 player_saves 에 백업(자동) / 불러오기(자동 복구) */
    saveCloud: function (payload, summary) {
      return withSession(function () {
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
          return { ok: false, error: makeError('EC400', '저장 데이터가 올바르지 않습니다.') };
        }
        var args = { p_payload: payload };
        if (summary && typeof summary === 'object' && !Array.isArray(summary)) args.p_summary = summary;
        return rpc('rpc_save_cloud', args).then(function (r) {
          if (r && r.ok) return { ok: true, mode: 'server', updatedAt: r.updated_at || null, saveVersion: Number(r.save_version) || 0, slots: Number(r.slots) || 0 };
          return normalizeRpcFailure(r, 'saveCloud');
        });
      });
    },
    loadCloud: function () {
      return withSession(function () {
        return rpc('rpc_load_cloud', {}).then(function (r) {
          if (r && r.ok) {
            return {
              ok: true, mode: 'server', exists: !!r.exists,
              payload: (r.payload && typeof r.payload === 'object') ? r.payload : null,
              summary: (r.summary && typeof r.summary === 'object') ? r.summary : null,
              updatedAt: r.updated_at || null,
              saveVersion: r.save_version != null ? Number(r.save_version) : null
            };
          }
          return normalizeRpcFailure(r, 'loadCloud');
        });
      });
    },

    /* ---------- 내 매물(비활성 포함) 조회 — RLS: seller_id = auth.uid() ---------- */
    fetchMyHeroListings: function (opts) {
      opts = opts || {};
      return withSession(function () {
        var uid = state.session.user && state.session.user.id;
        if (!uid) return { ok: false, error: makeError('EC401', '로그인 세션에 사용자 정보가 없습니다.') };
        var limit = Math.max(1, Math.min(100, Math.round(Number(opts.limit) || 50)));
        var q = '/rest/v1/hero_market_listings?select=id,seller_id,seller_nickname,hero_snapshot,price,fee,status,created_at,expires_at,hire_count,total_earned,hire_fee_total,unclaimed_gold,sold_at,cancelled_at'
          + '&seller_id=eq.' + encodeURIComponent(uid) + '&order=created_at.desc&limit=' + limit;
        return apiFetch(q, { headers: { Accept: 'application/json' } }).then(function (res) {
          if (res.networkError) return degrade('OFFLINE', res.message);
          if (!res.ok) {
            var d = (res.data && typeof res.data === 'object') ? res.data : {};
            return { ok: false, error: makeError(d.code || ('HTTP_' + res.httpStatus), d.message || '내 매물을 불러오지 못했습니다.') };
          }
          var rows = Array.isArray(res.data) ? res.data : [];
          return { ok: true, mode: 'server', serverTime: res.serverDate || null, listings: rows.map(function (row) {
            return { id: row.id, sellerId: row.seller_id, sellerNickname: row.seller_nickname, hero: row.hero_snapshot, price: Number(row.price), fee: Number(row.fee), status: row.status, createdAt: row.created_at, expiresAt: row.expires_at || null, hireCount: Number(row.hire_count || 0), totalEarned: Number(row.total_earned || 0), hireFeeTotal: Number(row.hire_fee_total || 0), unclaimedGold: Number(row.unclaimed_gold || 0), soldAt: row.sold_at || null, cancelledAt: row.cancelled_at || null };
          }) };
        });
      });
    },

    /* ---------- 2026-12-31 012 — C-01 우편함 서버 연동 (mail_inbox · mail_claims · rpc_claim_mail) ---------- */
    fetchMailInbox: function (opts) {
      opts = opts || {};
      return withSession(function () {
        var limit = Math.max(1, Math.min(100, Math.round(Number(opts.limit) || 50)));
        var q = '/rest/v1/mail_inbox?select=id,user_id,kind,title,body,gems,gold,item_json,expires_at,created_at'
          + '&order=created_at.desc&limit=' + limit;
        var qc = '/rest/v1/mail_claims?select=mail_id,claimed_at&order=claimed_at.desc&limit=200';
        return Promise.all([
          apiFetch(q, { headers: { Accept: 'application/json' } }),
          apiFetch(qc, { headers: { Accept: 'application/json' } })
        ]).then(function (rs) {
          var res = rs[0], resc = rs[1];
          if (res.networkError || resc.networkError) return degrade('OFFLINE', (res.networkError && res.message) || (resc && resc.message) || 'network error');
          if (!res.ok) {
            var d = (res.data && typeof res.data === 'object') ? res.data : {};
            return { ok: false, error: makeError(d.code || ('HTTP_' + res.httpStatus), d.message || '우편함을 불러오지 못했습니다.') };
          }
          if (!resc.ok) {
            var dc = (resc.data && typeof resc.data === 'object') ? resc.data : {};
            return { ok: false, error: makeError(dc.code || ('HTTP_' + resc.httpStatus), dc.message || '우편 수령 기록을 불러오지 못했습니다.') };
          }
          var rows = Array.isArray(res.data) ? res.data : [];
          var claims = {};
          (Array.isArray(resc.data) ? resc.data : []).forEach(function (c) { if (c && c.mail_id) claims[c.mail_id] = c.claimed_at || true; });
          return {
            ok: true, mode: 'server',
            serverTime: res.serverDate || null,
            mails: rows.map(function (row) {
              return {
                id: row.id, userId: row.user_id || null, kind: row.kind || 'notice',
                title: row.title || '', body: row.body || '',
                gems: Number(row.gems) || 0, gold: Number(row.gold) || 0,
                item: (row.item_json && typeof row.item_json === 'object') ? row.item_json : null,
                expiresAt: row.expires_at || null, createdAt: row.created_at || null,
                claimed: !!claims[row.id]
              };
            }),
            claims: claims
          };
        });
      });
    },

    claimMail: function (mailId) {
      return withSession(function () {
        if (!mailId) return { ok: false, error: makeError('EC400', '우편 정보가 올바르지 않습니다.') };
        return rpc('rpc_claim_mail', { p_mail_id: mailId }).then(function (r) {
          if (r && r.ok) {
            return { ok: true, mode: 'server', mailId: r.mail_id, gems: Number(r.gems) || 0, gold: Number(r.gold) || 0, itemId: r.item_id || null,
              item: r.item || null, items: Array.isArray(r.items) ? r.items : null, goldAfter: r.gold_after != null ? Number(r.gold_after) : null, gemsAfter: r.gems_after != null ? Number(r.gems_after) : null };
          }
          return normalizeRpcFailure(r, 'claimMail');
        });
      });
    },

    /* ---------- 2027-01-02 021 — 쿠폰 등록 (rpc_redeem_coupon · 서버 검증 전용) ----------
       코드 trim + 대문자 정규화. 판정·지급은 서버가 하고, 실패 메시지(한국어)는 normalizeRpcFailure 그대로. */
    redeemCoupon: function (code) {
      return withSession(function () {
        var c = String(code == null ? '' : code).trim().toUpperCase();
        if (!c) return { ok: false, error: makeError('EC400', '쿠폰 코드를 입력해 주세요.') };
        if (c.length > 40) return { ok: false, error: makeError('EC404', '유효하지 않거나 만료된 쿠폰입니다.') };
        return rpc('rpc_redeem_coupon', { p_code: c }).then(function (r) {
          if (r && r.ok) {
            return {
              ok: true, mode: 'server', code: r.code || c, title: r.title || '',
              rewardGold: Math.max(0, Number(r.reward_gold) || 0),
              rewardGems: Math.max(0, Number(r.reward_gems) || 0),
              goldAfter: (r.gold_after != null && isFinite(Number(r.gold_after))) ? Number(r.gold_after) : null,
              gemsAfter: (r.gems_after != null && isFinite(Number(r.gems_after))) ? Number(r.gems_after) : null,
              usedCount: (r.used_count != null && isFinite(Number(r.used_count))) ? Number(r.used_count) : null,
              maxUses: (r.max_uses != null && isFinite(Number(r.max_uses))) ? Number(r.max_uses) : null,
              redeemedAt: r.redeemed_at || null
            };
          }
          return normalizeRpcFailure(r, 'redeemCoupon');
        });
      });
    },

    fetchItemById: function (itemId) {
      return withSession(function () {
        if (!itemId) return Promise.resolve({ ok: false, error: makeError('EC400', '장비 정보가 올바르지 않습니다.') });
        var q = '/rest/v1/items?select=id,owner_id,slot,base_key,grade,enhance,stats,is_listed,equipped,source&id=eq.' + encodeURIComponent(itemId) + '&limit=1';
        return apiFetch(q, { headers: { Accept: 'application/json' } }).then(function (res) {
          if (res.networkError) return degrade('OFFLINE', res.message);
          if (!res.ok) {
            var d = (res.data && typeof res.data === 'object') ? res.data : {};
            return { ok: false, error: makeError(d.code || ('HTTP_' + res.httpStatus), d.message || '장비를 불러오지 못했습니다.') };
          }
          var rows = Array.isArray(res.data) ? res.data : [];
          if (!rows.length) return { ok: false, error: makeError('EC404', '장비를 찾을 수 없습니다.') };
          return { ok: true, mode: 'server', item: toLocalItem(rows[0]) };
        });
      });
    },
    fetchMyGearListings: function (opts) {
      opts = opts || {};
      return withSession(function () {
        var uid = state.session.user && state.session.user.id;
        if (!uid) return { ok: false, error: makeError('EC401', '로그인 세션에 사용자 정보가 없습니다.') };
        var limit = Math.max(1, Math.min(100, Math.round(Number(opts.limit) || 50)));
        var q = '/rest/v1/market_listings?select=id,seller_id,seller_nickname,item_id,price,status,created_at,sold_at,cancelled_at,sale_fee,seller_payout,'
          + 'items(id,owner_id,slot,base_key,grade,enhance,stats,is_listed,equipped,source)'
          + '&seller_id=eq.' + encodeURIComponent(uid) + '&order=created_at.desc&limit=' + limit;
        return apiFetch(q, { headers: { Accept: 'application/json' } }).then(function (res) {
          if (res.networkError) return degrade('OFFLINE', res.message);
          if (!res.ok) {
            var d = (res.data && typeof res.data === 'object') ? res.data : {};
            return { ok: false, error: makeError(d.code || ('HTTP_' + res.httpStatus), d.message || '내 장비 매물을 불러오지 못했습니다.') };
          }
          var rows = Array.isArray(res.data) ? res.data : [];
          return { ok: true, mode: 'server', listings: rows.map(function (row) {
            return { id: row.id, sellerId: row.seller_id, sellerNickname: row.seller_nickname, itemId: row.item_id, price: Number(row.price), status: row.status, createdAt: row.created_at, soldAt: row.sold_at || null, cancelledAt: row.cancelled_at || null, saleFee: Number(row.sale_fee || 0), sellerPayout: Number(row.seller_payout || 0), item: toLocalItem(row.items) };
          }) };
        });
      });
    },

    /* ---------- 광고 보상 (AdBridge → SSV 완료 폴링) ---------- */
    requestAdReward: function (kind) {
      var k = String(kind || '').toLowerCase();
      if (AD_KINDS.indexOf(k) < 0) {
        return Promise.resolve({ ok: false, error: makeError('EC400', '광고 보상 종류가 올바르지 않습니다 (gold/gear/stat).') });
      }
      return withSession(function (s) {
        var uid = s.user && s.user.id;
        if (!uid) return { ok: false, error: makeError('EC401', '로그인 세션에 사용자 정보가 없습니다.') };
        var sinceIso = new Date(Date.now() - 5000).toISOString(); // 클록 오차 5초 허용
        return showRewarded(k, uid).then(function (shown) {
          if (!shown || !shown.completed) {
            if (shown && shown.unavailable) {
              return { ok: false, error: makeError('AD_UNAVAILABLE', '광고 모듈을 찾을 수 없습니다 (AdBridge/EclipseAds/adRewardHook).') };
            }
            return { ok: false, cancelled: true, reason: 'AD_CANCELLED', message: '광고 시청을 취소했습니다. 횟수는 차감되지 않았습니다.' };
          }
          // 광고 시청 완료 → AdMob SSV 콜백이 서버에 지급 원장을 남길 때까지 폴링
          return pollAdReward(uid, k, sinceIso);
        });
      });
    },

    _internals: {
      SESSION_GUARD_FAIL_CLOSED: SESSION_GUARD_FAIL_CLOSED,
      normalizeConfig: normalizeConfig,
      parseHashTokens: parseHashTokens,
      toLocalItem: toLocalItem,
      mapProfile: mapProfile,
      state: state
    }
  };

  // 로드 시점에 자동 초기화 (설정이 없으면 즉시 로컬 모드)
  init();

  return Backend;
});
