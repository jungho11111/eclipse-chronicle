/* =========================================================
   ECLIPSE CHRONICLE — state.js  (save data, items, stats)
   ========================================================= */
'use strict';

/* 2026-12-30 3슬롯 캐릭터 저장 구조
   · ec_account  : 계정 전체 공유 재화 { v:1, gold, gems }
   · ec_slots    : 슬롯 목차 { v:1, active, list:[ {nickname,cls,level,cp,updatedAt}|null × 3 ] }
   · ec_slot_{0|1|2}_{profile|party|inv|world} : 캐릭터별 독립 세이브
   · ec_settings : 공용 설정 (기존 키 그대로)
   · ec_profile / ec_party / ec_inv / ec_world : 레거시 단일 세이브 — 최초 load() 때 0번 슬롯으로 자동 이관 후 삭제 */
const SAVE = { profile:'ec_profile', party:'ec_party', inv:'ec_inv', world:'ec_world', settings:'ec_settings', account:'ec_account', slots:'ec_slots' };
const SLOT_COUNT = 3;
const SLOT_KINDS = ['profile', 'party', 'inv', 'world'];
function slotKey(i, kind) { return 'ec_slot_' + (i | 0) + '_' + kind; }

const ENH_MAX = 15;
/* +1~+3 safe (100%) · +4~+9 curve · +10~+15 high-end curve (파괴방지석 삭제 · 2026-12-28) */
const ENH_RATE = { 1:1, 2:1, 3:1, 4:.72, 5:.60, 6:.50, 7:.42, 8:.36, 9:.30, 10:.24, 11:.19, 12:.15, 13:.11, 14:.08, 15:.05 };
/* +4~+15 강화 실패 시 3분기 (2026-12-28 확정): 유지 70% · 하락(-1) 20% · 파괴 10% */
const ENH_FAIL_KEEP = 0.70;
const ENH_FAIL_DOWN = 0.20;
const ENH_FAIL_DESTROY = 0.10;
/* weapon +15 awakening: +10% life drain */
const WEAPON_AWAKEN_ENH = 15;
const WEAPON_AWAKEN_DRAIN = 10;
const SAVE_VER = 5;      /* 5-stat unified system */
const MAX_LEVEL = 100;   /* 2026-12-28: 스킬트리 개편 — 레벨 = 특성 포인트 (Lv.100 = 100 P) */
const ITEM_VER = 2;      /* fixed ITEM_BASE + grade range 1~10..1~60 */
const STAGE_VER = 2;     /* 6 regions × 10 stages = 60 */

/* ---------- nickname: trimmed 2~10 chars, Korean / English / digits only ---------- */
const DEFAULT_NICKNAME = '모험가';
const NICK_MIN = 2, NICK_MAX = 10;
const NICK_RE = /^[A-Za-z0-9가-힣]+$/;
function validateNickname(raw) {
  const s = String(raw == null ? '' : raw).trim();
  if (!s) return { ok:false, code:'empty', value:s, msg:'닉네임을 입력해주세요' };
  if (!NICK_RE.test(s)) return { ok:false, code:'char', value:s, msg:'한글·영문·숫자만 가능합니다' };
  const len = Array.from(s).length;
  if (len < NICK_MIN) return { ok:false, code:'short', value:s, msg:`${NICK_MIN}자 이상 입력해주세요` };
  if (len > NICK_MAX) return { ok:false, code:'long', value:s, msg:`${NICK_MAX}자 이하로 입력해주세요` };
  return { ok:true, code:'ok', value:s, msg:'사용 가능한 닉네임입니다' };
}

function zeroAlloc() { return { str:0, dex:0, vit:0, int:0, luk:0 }; }
function emptyEquip() { const e = {}; SLOT_KEYS.forEach(k => e[k] = null); return e; }
function r1(v) { return Math.round(v * 10) / 10; }

const State = {
  profile:null, party:null, inv:null, world:null, settings:null, hasSave:false,
  account:null, activeSlot:0,   /* 2026-12-30: 계정 공유 재화(ec_account) · 현재 캐릭터 슬롯(0..2) */

  blank() {
    return {
      profile:{ level:1, xp:0, gold:1800, gems:25, nickname:'',
                statPts:0, statResets:0, alloc:[ zeroAlloc(), zeroAlloc(), zeroAlloc() ], goldStatBought:[ 0, 0, 0 ],
                bagExpansions:0, towerMaxFloor:0, towerClaimed:0, adShop:null, lastActiveAt:0,
                attendance:{ lastDate:'', cycle:0, total:0 }, daily:null, weekly:null, monthly:null,
                mainQuestCounts:{}, mainQuestClaimed:{},   /* 2026-12-31 메인 퀘스트 12단계 — 스테이지별 노멀 클리어 횟수 · 단계별 수령 여부 */
                gemStatBought:0, gemTraitBought:0 },   /* 2026-12-29 다이아 소모처 구매 누적 기록 */
      party:[],
      inv:{ equipped:[ emptyEquip(), emptyEquip(), emptyEquip() ], bag:[], uid:1 },
      world:{ cleared:[], diff:0, diffMax:0, diffCleared:[-1,-1,-1], traits:{}, traitPts:1,
              skill:{ page:0, pages:[ {}, {}, {} ] }, selectedStage:0, seen:{}, statVer:SAVE_VER,
              stageVer:STAGE_VER, itemVer:ITEM_VER, tavern:null, exchange:null, tavernSeq:1, exchangeSeq:1,
              pvp:null, towerMail:[], towerDaily:null, dungeons:null,
              codex:{ kills:{}, gear:{}, claimed:{} },
              stats:{ kills:0, itemsFound:0, enhanced:0, bestEnh:0, mythicFound:0, stagesCleared:0 },
              /* 2026-12-29 v1.0.2: 초간단 4스텝 스포트라이트 튜토리얼 (tutorialStep null = 아직 시작 안 함 → 기존 세이브 판별용) */
              tutorialDone:false, tutorialStep:null, tutorialRewarded:false },
      settings:{ audio:false, bgmOn:false, bgmVol:35 },   /* 2026-12-30 첫 접속 기본값: 효과음(SFX)·BGM 모두 OFF (띡 노이즈 방지) — 상단 스피커/설정에서 직접 ON */
    };
  },

  /* normalize a party slot entry: old string class keys → hero objects */
  normHero(raw, i) {
    if (!raw) return null;
    if (typeof raw === 'string') {
      const c = CLASSES[raw]; if (!c) return null;
      return { cls: raw, name: c.name, title: c.role, origin: i === 0 ? 'main' : 'legacy', lvl: 1, mul: null, tier: -1 };
    }
    if (typeof raw === 'object' && CLASSES[raw.cls]) {
      const c = CLASSES[raw.cls];
      /* 2026-12-28 거래소 고용 스냅샷(다른 유저의 등록 캐릭터) — 읽기 전용 · 경험치 고정
         고용 사용 기간은 24시간(EX_HERO_HIRE_DURATION_MS): 구세이브가 매물 만료(3일)를 담고 있거나
         hireExpiresAt 이 없으면 hiredAt + 24시간으로 안전하게 보정한다. */
      const hired = !!(raw.isHiredSnapshot || raw.origin === 'hired_player');
      let hiredAt = Math.max(0, Math.floor(+raw.hiredAt || 0));
      let hireExpiresAt = Math.max(0, Math.floor(+raw.hireExpiresAt || 0));
      if (hired) {
        if (!(hiredAt > 0)) hiredAt = hireExpiresAt > 0 ? Math.max(0, hireExpiresAt - EX_HERO_HIRE_DURATION_MS) : Date.now();
        const hireCap = hiredAt + EX_HERO_HIRE_DURATION_MS;
        if (!(hireExpiresAt > 0) || hireExpiresAt > hireCap) hireExpiresAt = hireCap;
      }
      return {
        cls: raw.cls,
        name: raw.name || c.name,
        nickname: (typeof raw.nickname === 'string' && raw.nickname.trim()) ? raw.nickname.trim() : '',
        title: raw.title || c.role,
        lvl: Math.max(1, Math.round(+raw.lvl || 1)),
        mul: raw.mul && typeof raw.mul === 'object' ? raw.mul : null,
        tier: raw.tier == null ? -1 : (raw.tier | 0),
        seller: raw.seller || null,
        /* 메인 캐릭터 거래소 등록 중 표시 (파티에는 그대로 남는다) */
        listed: !!raw.listed,
        isHiredSnapshot: !!raw.isHiredSnapshot,
        origin: hired ? 'hired_player' : (raw.origin || (i === 0 ? 'main' : 'legacy')),
        hiredListingId: raw.hiredListingId || null,
        hiredAt: hired ? hiredAt : (raw.hiredAt || 0),
        hireExpiresAt: hired ? hireExpiresAt : (raw.hireExpiresAt || 0),
        snapAlloc: raw.snapAlloc && typeof raw.snapAlloc === 'object' ? raw.snapAlloc : null,
      };
    }
    return null;
  },

  /* =========================================================
     2026-12-30 3슬롯 캐릭터 저장 구조
       · ec_account : 계정 전체 공유 재화(gold · gems)
       · ec_slots   : 슬롯 목차(active · list[3] 요약)
       · ec_slot_{i}_{profile|party|inv|world} : 캐릭터별 독립 세이브
       · 레거시 단일 세이브(ec_profile·ec_party·ec_inv·ec_world)는 최초 load() 때 0번 슬롯 + ec_account 로 이관
     ========================================================= */
  _slotCount() { return SLOT_COUNT; },
  slotsIndex() {
    const fallback = { v:1, active:0, list:[ null, null, null ] };
    try {
      const raw = JSON.parse(localStorage.getItem(SAVE.slots) || 'null');
      if (!raw || typeof raw !== 'object') return fallback;
      const n = this._slotCount();
      const idx = { v:1, active: Math.max(0, Math.min(n - 1, Math.floor(Number(raw.active) || 0))), list: new Array(n).fill(null) };
      if (Array.isArray(raw.list)) for (let i = 0; i < n; i++) {
        const s = raw.list[i];
        if (s && typeof s === 'object') idx.list[i] = {
          nickname: String(s.nickname == null ? '' : s.nickname) || DEFAULT_NICKNAME,
          cls: CLASSES[s.cls] ? s.cls : 'berserker',
          level: Math.max(1, Math.floor(Number(s.level) || 1)),
          cp: Math.max(0, Math.floor(Number(s.cp) || 0)),
          updatedAt: Math.max(0, Math.floor(Number(s.updatedAt) || 0)),
        };
      }
      return idx;
    } catch (e) { return fallback; }
  },
  _writeSlotsIndex(idx) { try { localStorage.setItem(SAVE.slots, JSON.stringify(idx)); } catch (e) {} },
  /* 계정 공유 데이터 정규화 — gold·gems + 2026-12-30 계정 단위 오프라인 보상 기준(lastActiveSlot · lastActiveAt).
     lastActiveSlot = 마지막으로 실제 플레이/저장한 슬롯(0..2) · lastActiveAt = 계정 공통 온라인 heartbeat(ms) */
  _normAccount(a) {
    if (!a || typeof a !== 'object') return null;
    const out = { gold: Math.max(0, Math.floor(Number(a.gold) || 0)), gems: Math.max(0, Math.floor(Number(a.gems) || 0)) };
    if (a.lastActiveSlot != null && a.lastActiveSlot !== '' && Number.isFinite(Number(a.lastActiveSlot))) out.lastActiveSlot = Math.max(0, Math.min(SLOT_COUNT - 1, Math.floor(Number(a.lastActiveSlot))));
    if (Number(a.lastActiveAt) > 0) out.lastActiveAt = Math.floor(Number(a.lastActiveAt));
    return out;
  },
  accountData() {
    try {
      const a = JSON.parse(localStorage.getItem(SAVE.account) || 'null');
      if (!a || typeof a !== 'object') return null;
      return this._normAccount(a);
    } catch (e) { return null; }
  },
  _writeAccount() {
    if (!this.account) return;
    try {
      localStorage.setItem(SAVE.account, JSON.stringify(Object.assign({ v:1 }, this._normAccount(this.account) || { gold:0, gems:0 })));
    } catch (e) {}
  },
  /* profile.gold · profile.gems 를 계정 공유 재화(ec_account)에 직접 연결 — 어느 슬롯에서 쓰든 얻든 즉시 ec_account 갱신 */
  _bindAccount() {
    if (!this.profile || !this.account) return;
    const acc = this.account, self = this;
    ['gold', 'gems'].forEach(k => {
      try {
        Object.defineProperty(this.profile, k, {
          configurable: true, enumerable: true,
          get() { return acc[k]; },
          set(v) { acc[k] = Math.max(0, Math.floor(Number(v) || 0)); self._writeAccount(); },
        });
      } catch (e) {}
    });
  },
  _slotSummary() {
    const h = this.party && this.party[0];
    let cp = 0;
    try { cp = Math.max(0, Math.floor(Number(this.cp()) || 0)); } catch (e) { cp = 0; }
    return { nickname: this.nickname(), cls: (h && CLASSES[h.cls]) ? h.cls : 'berserker', level: Math.max(1, Math.floor(Number(this.profile && this.profile.level) || 1)), cp, updatedAt: Date.now() };
  },
  _syncSlotIndex(slot) {
    if (!this.profile || !this.party || !this.party[0]) return;
    try {
      const idx = this.slotsIndex();
      idx.active = slot;
      idx.list[slot] = this._slotSummary();
      this._writeSlotsIndex(idx);
    } catch (e) {}
  },

  /* =========================================================
     2026-12-31 014 — 클라우드 세이브 스냅샷 (localStorage ↔ 서버 player_saves.payload)
       · exportCloudSnapshot()  : ec_slots · ec_account · ec_settings · ec_slot_{0..2}_{profile,party,inv,world} 만 추출
       · importCloudSnapshot(p, opts) : 구조 검증 후 localStorage 에 안전하게 복원
            (손상 데이터 거부 · 비어 있지 않은 로컬은 force 없이 보호 · 쓰기 실패 시 원상복구)
       · cloudLocalSlotCount()  : 이 기기의 유효 캐릭터 슬롯 수 — 0 이면 CloudSync 가 자동 업로드를 절대 하지 않는다
     ========================================================= */
  cloudLocalSlotCount() {
    let n = 0;
    try {
      for (let i = 0; i < SLOT_COUNT; i++) {
        let p = null, party = null;
        try { p = JSON.parse(localStorage.getItem(slotKey(i, 'profile')) || 'null'); } catch (e) { p = null; }
        if (!p || typeof p !== 'object' || Array.isArray(p)) continue;
        try { party = JSON.parse(localStorage.getItem(slotKey(i, 'party')) || 'null'); } catch (e) { party = null; }
        if (Array.isArray(party) && party.length > 0 && party[0]) n++;
      }
      if (!n) {
        /* 아직 슬롯 이관 전인 레거시 단일 세이브(ec_profile) */
        try {
          const lp = JSON.parse(localStorage.getItem(SAVE.profile) || 'null');
          if (lp && typeof lp === 'object' && !Array.isArray(lp)) n = 1;
        } catch (e) {}
      }
    } catch (e) {}
    return n;
  },
  cloudMaxLevel() {
    let mx = 0;
    for (let i = 0; i < SLOT_COUNT; i++) {
      try {
        const p = JSON.parse(localStorage.getItem(slotKey(i, 'profile')) || 'null');
        if (p && typeof p === 'object') mx = Math.max(mx, Math.floor(Number(p.level) || 0));
      } catch (e) {}
    }
    return mx;
  },
  exportCloudSnapshot() {
    const parse = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } };
    const isObj = (o) => !!(o && typeof o === 'object' && !Array.isArray(o));
    const snap = { v: 1, savedAt: Date.now(), slots: null, account: null, settings: null, chars: {} };
    const slots = parse(SAVE.slots);
    snap.slots = isObj(slots) ? slots : null;
    const acc = parse(SAVE.account);
    snap.account = isObj(acc) ? acc : null;
    const st = parse(SAVE.settings);
    snap.settings = isObj(st) ? st : null;
    for (let i = 0; i < SLOT_COUNT; i++) {
      const profile = parse(slotKey(i, 'profile'));
      if (!isObj(profile)) continue;
      const party = parse(slotKey(i, 'party'));
      const inv = parse(slotKey(i, 'inv'));
      const world = parse(slotKey(i, 'world'));
      snap.chars[String(i)] = {
        profile: profile,
        party: Array.isArray(party) ? party : [],
        inv: isObj(inv) ? inv : {},
        world: isObj(world) ? world : {},
      };
    }
    return snap;
  },
  /* 스냅샷 구조 검증 → { ok, chars, slots(목차), account, settings, slotCount, active } 또는 { ok:false, reason } */
  cloudValidateSnapshot(payload) {
    const isObj = (o) => !!(o && typeof o === 'object' && !Array.isArray(o));
    if (!isObj(payload)) return { ok: false, reason: 'INVALID' };
    let bytes = 0;
    try {
      const s = JSON.stringify(payload);
      bytes = (typeof TextEncoder !== 'undefined') ? new TextEncoder().encode(s).length : s.length * 3;
    } catch (e) { return { ok: false, reason: 'INVALID' }; }
    if (bytes > 2097152) return { ok: false, reason: 'TOO_BIG' };
    if (Number(payload.v) !== 1) return { ok: false, reason: 'INVALID' };
    const charsIn = payload.chars;
    if (!isObj(charsIn)) return { ok: false, reason: 'INVALID' };
    const chars = {};
    for (let i = 0; i < SLOT_COUNT; i++) {
      const c = charsIn[String(i)];
      if (c === undefined || c === null) continue;
      if (!isObj(c)) return { ok: false, reason: 'INVALID' };
      const pr = c.profile;
      if (!isObj(pr)) return { ok: false, reason: 'INVALID' };
      const lv = Number(pr.level);
      if (!isFinite(lv) || lv < 1 || lv > 1000) return { ok: false, reason: 'INVALID' };
      if (!Array.isArray(c.party) || !c.party.length || !c.party[0]) return { ok: false, reason: 'INVALID' };
      const h0 = c.party[0];
      if (typeof h0 === 'string') { if (!CLASSES[h0]) return { ok: false, reason: 'INVALID' }; }
      else if (isObj(h0)) { if (!CLASSES[h0.cls]) return { ok: false, reason: 'INVALID' }; }
      else return { ok: false, reason: 'INVALID' };
      if (!isObj(c.inv)) return { ok: false, reason: 'INVALID' };
      if (c.inv.bag != null && !Array.isArray(c.inv.bag)) return { ok: false, reason: 'INVALID' };
      if (!isObj(c.world)) return { ok: false, reason: 'INVALID' };
      chars[i] = { profile: pr, party: c.party, inv: c.inv, world: c.world };
    }
    const idxKeys = Object.keys(chars);
    if (!idxKeys.length) return { ok: false, reason: 'EMPTY' };

    /* 슬롯 목차(ec_slots) — 검증해 사용, 없거나 어긋나면 chars 에서 재구성 */
    const list = new Array(SLOT_COUNT).fill(null);
    const sIn = isObj(payload.slots) ? payload.slots : null;
    const sList = (sIn && Array.isArray(sIn.list)) ? sIn.list : null;
    for (const k of idxKeys) {
      const i = Number(k);
      const c = chars[i];
      const src = (sList && isObj(sList[i])) ? sList[i] : null;
      const h0 = c.party[0];
      const cls = (typeof h0 === 'string') ? h0 : h0.cls;
      list[i] = {
        nickname: String((src && src.nickname) || c.profile.nickname || DEFAULT_NICKNAME).slice(0, 24) || DEFAULT_NICKNAME,
        cls: (src && CLASSES[src.cls]) ? src.cls : cls,
        level: Math.max(1, Math.floor(Number(c.profile.level) || 1)),
        cp: Math.max(0, Math.floor(Number(src && src.cp) || 0)),
        updatedAt: Math.max(0, Math.floor(Number(src && src.updatedAt) || Number(payload.savedAt) || 0)),
      };
    }
    let active = sIn ? Math.floor(Number(sIn.active) || 0) : 0;
    if (!(active >= 0 && active < SLOT_COUNT) || !list[active]) active = Number(idxKeys[0]);
    const slots = { v: 1, active: active, list: list };

    /* 계정 공유 재화(ec_account) — 없으면 대표 캐릭터 profile 값으로 복구 */
    let account = null;
    if (isObj(payload.account)) account = this._normAccount(payload.account);
    if (!account) {
      const p0 = chars[Number(idxKeys[0])].profile;
      account = { gold: Math.max(0, Math.floor(Number(p0.gold) || 0)), gems: Math.max(0, Math.floor(Number(p0.gems) || 0)) };
    }
    /* 설정(ec_settings) — 객체일 때만 복원, 아니면 기존 설정 유지 */
    let settings = null;
    if (isObj(payload.settings)) {
      try { settings = JSON.parse(JSON.stringify(payload.settings)); } catch (e) { settings = null; }
    }
    return { ok: true, chars: chars, slots: slots, account: account, settings: settings, slotCount: idxKeys.length, active: active };
  },
  /* 클라우드 스냅샷 → localStorage 복원. 기본은 로컬에 캐릭터가 없을 때만(force:true 로만 덮어쓰기) */
  importCloudSnapshot(payload, opts) {
    const o = opts || {};
    const v = this.cloudValidateSnapshot(payload);
    if (!v.ok) return { ok: false, reason: v.reason };
    if (!o.force && this.cloudLocalSlotCount() > 0) return { ok: false, reason: 'LOCAL_NOT_EMPTY' };
    const keys = [SAVE.slots, SAVE.account, SAVE.settings, SAVE.profile, SAVE.party, SAVE.inv, SAVE.world];
    for (let i = 0; i < SLOT_COUNT; i++) for (const k of SLOT_KINDS) keys.push(slotKey(i, k));
    const prev = {};
    keys.forEach(k => { try { prev[k] = localStorage.getItem(k); } catch (e) { prev[k] = null; } });
    const restorePrev = () => { keys.forEach(k => { try { if (prev[k] == null) localStorage.removeItem(k); else localStorage.setItem(k, prev[k]); } catch (e) {} }); };
    try {
      for (let i = 0; i < SLOT_COUNT; i++) for (const k of SLOT_KINDS) localStorage.removeItem(slotKey(i, k));
      for (const sk of Object.keys(v.chars)) {
        const i = Number(sk); const c = v.chars[i];
        localStorage.setItem(slotKey(i, 'profile'), JSON.stringify(c.profile));
        localStorage.setItem(slotKey(i, 'party'), JSON.stringify(c.party));
        localStorage.setItem(slotKey(i, 'inv'), JSON.stringify(c.inv));
        localStorage.setItem(slotKey(i, 'world'), JSON.stringify(c.world));
      }
      localStorage.setItem(SAVE.slots, JSON.stringify(v.slots));
      localStorage.setItem(SAVE.account, JSON.stringify(Object.assign({ v: 1 }, v.account)));
      if (v.settings) localStorage.setItem(SAVE.settings, JSON.stringify(v.settings));
      /* 구 단일 세이브 키가 남아 있으면 제거 — 복원 상태를 슬롯 구조로 통일 */
      localStorage.removeItem(SAVE.profile); localStorage.removeItem(SAVE.party); localStorage.removeItem(SAVE.inv); localStorage.removeItem(SAVE.world);
      /* 되읽어 검증 — 실패하면 복원 전 상태로 되돌린다 */
      const chk = JSON.parse(localStorage.getItem(SAVE.slots) || 'null');
      if (!chk || !Array.isArray(chk.list) || !chk.list[v.active]) throw new Error('verify slots');
      for (const sk of Object.keys(v.chars)) {
        const back = JSON.parse(localStorage.getItem(slotKey(Number(sk), 'profile')) || 'null');
        if (!back || typeof back !== 'object') throw new Error('verify profile');
      }
      return { ok: true, slots: v.slotCount, active: v.active };
    } catch (e) {
      restorePrev();
      return { ok: false, reason: 'WRITE_FAILED' };
    }
  },
  /* 서버 summary 용 가벼운 메타 (슬롯 수 · 최고 레벨 · 닉네임) */
  cloudSummary(payload) {
    const snap = (payload && typeof payload === 'object') ? payload : this.exportCloudSnapshot();
    const chars = (snap && snap.chars) || {};
    const keys = Object.keys(chars);
    let maxLevel = 0, nick = '';
    keys.forEach(k => {
      const pr = chars[k] && chars[k].profile;
      if (!pr) return;
      maxLevel = Math.max(maxLevel, Math.floor(Number(pr.level) || 0));
      if (!nick && pr.nickname) nick = String(pr.nickname).trim();
    });
    if (!nick) { try { nick = this.nickname ? this.nickname() : DEFAULT_NICKNAME; } catch (e) { nick = DEFAULT_NICKNAME; } }
    return { nickname: nick, maxLevel: maxLevel, slots: keys.length, active: Number(snap && snap.slots && snap.slots.active) || 0, savedAt: Number(snap && snap.savedAt) || 0, build: 2027010205 };
  },
  hasSlot(i) {
    i = Math.floor(Number(i) || 0);
    if (i < 0 || i >= this._slotCount()) return false;
    return !!this.slotsIndex().list[i];
  },
  /* 슬롯 전환: 현재 슬롯을 먼저 저장한 뒤 대상 슬롯을 불러온다.
     2026-12-30: 전환 저장은 preserveActive=true — 슬롯을 둘러보기만 해서 계정 오프라인 기준(ec_account.lastActiveSlot/lastActiveAt)을
     덮어써 마지막 접속 슬롯의 대기 중 보상이 사라지지 않게 한다. 기준 갱신은 실제 플레이 save() · touchActive() 에서만. */
  enterSlot(i) {
    i = Math.max(0, Math.min(this._slotCount() - 1, Math.floor(Number(i) || 0)));
    if (this.hasSave && this.profile && this.activeSlot === i) return true;
    if (this.hasSave && this.profile) { try { this.save(true); } catch (e) {} }
    return this._loadSlot(i);
  },
  /* 레거시 단일 세이브 → 0번 슬롯 + ec_account 자동 이관(손실 0%). 새 슬롯·계정을 되읽어 검증한 뒤에만 구키 삭제 */
  _migrateLegacySave() {
    try {
      const legacyRaw = localStorage.getItem(SAVE.profile);
      if (!legacyRaw) return false;
      /* 이미 슬롯 세이브가 있으면 건드리지 않는다 */
      if (localStorage.getItem(SAVE.slots) && localStorage.getItem(slotKey(0, 'profile'))) return false;
      let p = null;
      try { p = JSON.parse(legacyRaw); } catch (e) { p = null; }
      if (!p || typeof p !== 'object') return false;
      const rawParty = localStorage.getItem(SAVE.party);
      const rawInv = localStorage.getItem(SAVE.inv);
      const rawWorld = localStorage.getItem(SAVE.world);
      const acc = { v:1, gold: Math.max(0, Math.floor(Number(p.gold) || 0)), gems: Math.max(0, Math.floor(Number(p.gems) || 0)) };
      const copy = { profile: legacyRaw, party: rawParty || '[]', inv: rawInv, world: rawWorld };
      try {
        localStorage.setItem(SAVE.account, JSON.stringify(acc));
        localStorage.setItem(slotKey(0, 'profile'), copy.profile);
        localStorage.setItem(slotKey(0, 'party'), copy.party);
        if (copy.inv) localStorage.setItem(slotKey(0, 'inv'), copy.inv);
        if (copy.world) localStorage.setItem(slotKey(0, 'world'), copy.world);
      } catch (e) { return false; }
      /* 되읽어 검증 — 실패하면 레거시 키를 그대로 남긴다 */
      const chkP = localStorage.getItem(slotKey(0, 'profile'));
      let chkA = null;
      try { chkA = JSON.parse(localStorage.getItem(SAVE.account) || 'null'); } catch (e) { chkA = null; }
      if (chkP !== copy.profile || !chkA || chkA.gold !== acc.gold || chkA.gems !== acc.gems) return false;
      let party = [];
      try { party = JSON.parse(copy.party) || []; } catch (e) { party = []; }
      const h0 = Array.isArray(party) && party[0] ? party[0] : null;
      const cls0 = h0 ? (typeof h0 === 'string' ? h0 : h0.cls) : 'berserker';
      const list = new Array(this._slotCount()).fill(null);
      list[0] = {
        nickname: (typeof p.nickname === 'string' && p.nickname.trim()) ? p.nickname.trim() : DEFAULT_NICKNAME,
        cls: CLASSES[cls0] ? cls0 : 'berserker',
        level: Math.max(1, Math.floor(Number(p.level) || 1)),
        cp: 0, updatedAt: Date.now(),
      };
      localStorage.setItem(SAVE.slots, JSON.stringify({ v:1, active:0, list }));
      /* 이관 + 검증 완료 — 기존 단일 세이브 키 삭제 */
      localStorage.removeItem(SAVE.profile);
      localStorage.removeItem(SAVE.party);
      localStorage.removeItem(SAVE.inv);
      localStorage.removeItem(SAVE.world);
      return true;
    } catch (e) { return false; }
  },

  load() {
    try {
      this._migrateLegacySave();
      const idx = this.slotsIndex();
      const slot = idx.list[idx.active] ? idx.active : idx.list.findIndex(Boolean);
      if (slot < 0) { this.hasSave = false; this.activeSlot = 0; return false; }
      return this._loadSlot(slot);
    } catch (e) { this.hasSave = false; return false; }
  },

  _loadSlot(slot) {
    /* 2026-12-30: 로드 중 내부 마이그레이션 save() 들(퀘스트 일일 리셋·던전 일일 리셋·거래소 보충 등)이
       계정 heartbeat 를 now 로 밀어 오프라인 보상을 지우지 않도록 _loading 중에는 save() 가 기준 시각을 건드리지 않는다 */
    this._loading = true;
    try {
      const p = JSON.parse(localStorage.getItem(slotKey(slot, 'profile')) || 'null');
      if (!p) { this.hasSave = false; return false; }
      /* 계정 공유 재화 — 있으면 그대로, 없으면 슬롯 프로필 값으로 복구 */
      const accRaw = this.accountData();
      this.account = accRaw || { gold: Math.max(0, Math.floor(Number(p.gold) || 0)), gems: Math.max(0, Math.floor(Number(p.gems) || 0)) };
      if (!accRaw) this._writeAccount();
      this.activeSlot = slot;
      const rawInv = JSON.parse(localStorage.getItem(slotKey(slot, 'inv')) || 'null') || {};
      const rawWorld = JSON.parse(localStorage.getItem(slotKey(slot, 'world')) || 'null') || {};
      const rawParty = JSON.parse(localStorage.getItem(slotKey(slot, 'party')) || 'null') || [];
      const base = this.blank();
      this.profile = Object.assign(base.profile, p);
      /* legacy saves have no nickname — keep '' here; State.nickname() supplies the '모험가' fallback */
      if (typeof this.profile.nickname !== 'string') this.profile.nickname = '';
      this.profile.nickname = this.profile.nickname.trim();
      /* 2026-12-31 핫픽스: 서버 닉네임 중복(EC409)으로 동기화가 막힌 상태에서만 닉네임 재설정 허용 */
      if (this.profile.nickDup === true) this.profile.nickDup = true; else delete this.profile.nickDup;
      this._bindAccount();   /* gold · gems → ec_account 공유 재화 연결 */
      /* 스탯 초기화 횟수 (없던 세이브는 0 = 첫 초기화 무료) */
      this.profile.statResets = Math.max(0, Math.floor(+this.profile.statResets || 0));
      this.party = [0, 1, 2].map(i => this.normHero(Array.isArray(rawParty) ? rawParty[i] : null, i));
      /* 2026-12-30 메인 캐릭터 이름 = 닉네임 — 구세이브(party[0].name 이 직업명)도 닉네임이 있으면 이름을 닉네임으로 동기화 */
      const mainH0 = this.party[0];
      const mainNameFixed = !!(mainH0 && this.isMain(0) && this.hasNickname() && mainH0.name !== this.profile.nickname);
      if (mainNameFixed) mainH0.name = this.profile.nickname;
      this.inv = Object.assign(base.inv, rawInv);
      if (!Array.isArray(this.inv.equipped)) this.inv.equipped = base.inv.equipped;
      for (let i = 0; i < 3; i++) {
        let e = this.inv.equipped[i];
        if (!e || typeof e !== 'object') e = emptyEquip();
        SLOT_KEYS.forEach(k => { if (!(k in e)) e[k] = null; });
        this.inv.equipped[i] = e;
      }
      if (!Array.isArray(this.inv.bag)) this.inv.bag = [];
      /* 2026-12-29 가방 골드 확장: 저장값 profile.bagExpansions (0..27 정수, 1회 = +10칸). 구세이브는 0 = 기본 30칸.
         확장 기록 없이 30칸을 넘는 장비가 저장돼 있으면(구버전·수동 편집) 숨겨지지 않게 필요한 만큼 확장을 보정한다 */
      this.profile.bagExpansions = clamp(Math.floor(Number(this.profile.bagExpansions) || 0), 0, BAG_EXPAND_MAX);
      const bagNeedExp = Math.ceil(Math.max(0, this.inv.bag.length - BAG_BASE) / BAG_STEP);
      if (bagNeedExp > this.profile.bagExpansions) this.profile.bagExpansions = clamp(bagNeedExp, 0, BAG_EXPAND_MAX);
      /* 2026-12-29 무한의 탑: 최고 클리어 층(0..50) · 지급된 특성 P 수(0..5) — 지급 기록은 최고 층의 10층 단위를 넘지 못하게 보정(중복 지급 차단) */
      this.profile.towerMaxFloor = clamp(Math.floor(Number(this.profile.towerMaxFloor) || 0), 0, TOWER_MAX_FLOOR);
      this.profile.towerClaimed = clamp(Math.floor(Number(this.profile.towerClaimed) || 0), 0, TOWER_TRAIT_MAX);
      const towerEligible = Math.min(TOWER_TRAIT_MAX, Math.floor(this.profile.towerMaxFloor / TOWER_TRAIT_STEP));
      if (this.profile.towerClaimed > towerEligible) this.profile.towerClaimed = towerEligible;
      /* 2026-12-29 다이아 소모처 구매 기록 (구세이브는 0) */
      this.profile.gemStatBought = Math.max(0, Math.floor(Number(this.profile.gemStatBought) || 0));
      this.profile.gemTraitBought = Math.max(0, Math.floor(Number(this.profile.gemTraitBought) || 0));
      this.world = Object.assign(base.world, rawWorld);
      this.world.stats = Object.assign(base.world.stats, this.world.stats || {});
      this.world.traits = this.world.traits || {};
      this.settings = Object.assign(base.settings, JSON.parse(localStorage.getItem(SAVE.settings) || 'null') || {});
      /* 배속 선택 UI 삭제(고정 1.5×) — 예전 저장값 1/2/3은 버린다 */
      delete this.settings.speed;
      /* 물약 시스템 제거 — 예전 저장에 남은 potions / autoPotion은 조용히 버린다 */
      delete this.profile.potions;
      delete this.settings.autoPotion;
      /* 파괴방지석 완전 삭제(2026-12-28) — 구세이브의 profile.stones 필드는 조용히 버린다 */
      delete this.profile.stones;
      /* 감정서 기능 전면 삭제(2026-12-30) — 구세이브의 profile.scrolls 필드는 조용히 버린다 */
      delete this.profile.scrolls;
      this.migrateTo5Stats(p, rawWorld);
      this.migrateWorld(rawWorld);
      this.ensureDifficulty(rawWorld);
      this.hasSave = !!this.party[0];
      /* offline reward baseline (2026-12-28): a legacy save without lastActiveAt starts the clock NOW (no fake reward burst) */
      if (!(Number(this.profile.lastActiveAt) > 0)) this.profile.lastActiveAt = Date.now();
      /* 2026-12-30 계정 단위 오프라인 기준 시딩 — 구세이브(ec_account 에 lastActiveAt 이 없음)는 현재 슬롯·프로필 기준선을 1회 기록(구세이브 호환).
         이후 기준 갱신은 실제 플레이 save() / touchActive() 에서만 일어난다. */
      if (this.account) {
        if (!(Number(this.account.lastActiveAt) > 0)) {
          this.account.lastActiveAt = Number(this.profile.lastActiveAt) > 0 ? Number(this.profile.lastActiveAt) : Date.now();
          this.account.lastActiveSlot = slot;
          this._writeAccount();
        } else if (this.account.lastActiveSlot == null) {
          this.account.lastActiveSlot = slot;
          this._writeAccount();
        }
      }
      /* ---- codex (2026-12-28 v2): keep whatever is already registered in world.codex.
         NO auto-scan / auto-registration on load — the gear codex is manual (State.codexRegister). ---- */
      const hadCodex = !!(rawWorld && rawWorld.codex && typeof rawWorld.codex === 'object');
      this.ensureCodex();
      this._codexBonusCache = null;
      /* 스킬트리 특성 마이그레이션(2026-12-28): 기존 world.traits 환불 초기화 + 3페이지 스킬트리 정규화 */
      this.migrateSkillTree();
      if (!hadCodex || p.statResets === undefined) {
        /* persist the new optional fields once (5 keys still keep every old value intact) */
        try { this.save(); } catch (e) {}
      }
      this.ensureAdShop();
      this.ensureAttendance();
      this.ensureDaily();
      this.ensureWeekly();
      this.ensureMonthly();
      this.ensureTowerDaily();
      if (this.hasSave) { this.ensureTavern(); this.ensureExchange(); this.ensurePvp(); this.mailEnsure(); }
      /* 2026-12-30 감정서 기능 전면 삭제 — 구세이브의 identified:false 장비(장착·가방·거래소 매물·우편)를 전부 즉시 감정 상태로 전환 (heartbeat 미변경) */
      this.migrateIdentified();
      /* 2026-12-29 v1.0.2: 로드된 설정(ec_settings.bgmOn · bgmVol)을 BGM 에 반영 */
      try { if (typeof BGM !== 'undefined' && BGM && BGM.syncSettings) BGM.syncSettings(false); } catch (e) {}
      /* 2026-12-30 메인 이름 마이그레이션은 heartbeat(lastActiveAt) 를 건드리지 않고 저장 */
      if (mainNameFixed) { try { this.save(true); } catch (e) {} }
      /* 슬롯 목차 요약(nickname·cls·level·cp) 최신화 */
      this._syncSlotIndex(slot);
      return this.hasSave;
    } catch (e) { this.hasSave = false; return false; }
    finally { this._loading = false; }
  },

  /* ---------- graceful save migration: legacy 6-stat saves → 5 primary stats ---------- */
  migrateTo5Stats(rawProfile, rawWorld) {
    const pr = this.profile;
    const raw = rawProfile || {};
    pr.level = clamp(pr.level | 0, 1, MAX_LEVEL);
    if (!Array.isArray(raw.alloc)) pr.alloc = [];
    else pr.alloc = raw.alloc;
    pr.alloc = [0, 1, 2].map(i => Object.assign(zeroAlloc(), pr.alloc[i] || {}));
    pr.alloc.forEach(a => STAT_KEYS.forEach(k => { a[k] = Math.max(0, Math.floor(+a[k] || 0)); }));
    if (!Array.isArray(raw.goldStatBought)) pr.goldStatBought = [0, 0, 0];
    pr.goldStatBought = [0, 1, 2].map(i => Math.max(0, Math.floor(+raw.goldStatBought?.[i] || 0)));
    if (typeof raw.statPts !== 'number' || !isFinite(raw.statPts) || raw.statPts < 0) {
      const spent = pr.alloc.reduce((s, a) => s + STAT_KEYS.reduce((t, k) => t + (a[k] || 0), 0), 0);
      pr.statPts = Math.max(0, (pr.level - 1) * STAT_PTS_PER_LEVEL - spent);
    }
    /* hired mercenaries (slots 1·2) can no longer hold stat points — refund any legacy allocations to the main pool */
    for (const i of [1, 2]) {
      const a = pr.alloc[i]; if (!a) continue;
      let refund = 0;
      for (const k of STAT_KEYS) { refund += a[k] || 0; a[k] = 0; }
      if (refund > 0) pr.statPts = Math.max(0, pr.statPts | 0) + refund;
    }
    // items: convert old bonus keys (atk/def/hp/crit/spd/drain) into STR/DEX/VIT/INT/LUK lines
    if (((rawWorld && rawWorld.statVer) || 0) < SAVE_VER) {
      const seen = {};
      const conv = (it) => {
        if (!it || seen[it.uid]) return;
        seen[it.uid] = 1;
        const out = [], pos = {};
        (it.bonus || []).forEach(b => {
          if (!b) return;
          const k = STAT_DEFS[b.k] ? b.k : LEGACY_STAT_MAP[b.k];
          if (!k) return;
          const v = clamp(Math.round(+b.v || 1), 1, 100);
          if (pos[k] != null) out[pos[k]].v = Math.max(out[pos[k]].v, v);
          else { pos[k] = out.length; out.push({ k, v }); }
        });
        it.bonus = out;
      };
      const eq = this.inv.equipped || [];
      for (let i = 0; i < 3; i++) SLOT_KEYS.forEach(k => conv(eq[i] && eq[i][k]));
      (this.inv.bag || []).forEach(conv);
      this.world.statVer = SAVE_VER;
    }
  },

  /* ---------- world migration: 6-stage map → 60-stage (6 regions × 10), old items → ITEM_BASE ---------- */
  migrateWorld(rawWorld) {
    const w = this.world;
    let dirty = false;
    if (rawWorld && rawWorld.stageVer === STAGE_VER) {
      w.cleared = (Array.isArray(w.cleared) ? w.cleared : []).map(Number).filter(i => i >= 0 && i < STAGES.length).sort((a, b) => a - b);
    } else {
      const oldCleared = Array.isArray(rawWorld && rawWorld.cleared) ? rawWorld.cleared.map(Number).filter(i => i >= 0 && i < 6) : [];
      let unlockedRegions = 1;
      for (const i of oldCleared) unlockedRegions = Math.max(unlockedRegions, Math.min(6, i + 2));
      const nw = [];
      for (let r = 0; r < 6; r++) if (r < unlockedRegions - 1) for (let s = 0; s < 10; s++) nw.push(r * 10 + s);
      w.cleared = nw;
      w.stageVer = STAGE_VER;
      w.stats.stagesCleared = nw.length;
      w.selectedStage = this.firstPlayableStage();
      dirty = true;
    }
    w.selectedStage = clamp(Math.round(w.selectedStage || 0), 0, STAGES.length - 1);
    if (!w.tavern || typeof w.tavern !== 'object') w.tavern = null;
    if (!w.exchange || typeof w.exchange !== 'object') w.exchange = null;
    if (!Array.isArray(w.towerMail)) w.towerMail = [];   /* 2026-12-29 탑 우편함(가방 만석 시 확정 장비 안전 보관) */
    if (!w.towerDaily || typeof w.towerDaily !== 'object' || Array.isArray(w.towerDaily)) w.towerDaily = null;   /* 2026-12-29 탑 하루 입장 기록 */
    if (w.exchange) {
      if (!Array.isArray(w.exchange.listings)) w.exchange.listings = [];
      if (!Array.isArray(w.exchange.mine)) w.exchange.mine = [];
    }
    if (!(w.tavernSeq >= 1)) w.tavernSeq = 1;
    if (!(w.exchangeSeq >= 1)) w.exchangeSeq = 1;

    // old items: attach fixed base item type & clamp random option values to the new grade range
    if ((rawWorld && rawWorld.itemVer) !== ITEM_VER) {
      const names = Object.keys(ITEM_BASE);
      const fix = (it) => {
        if (!it || typeof it !== 'object') return;
        if (!it.baseKey || !ITEM_BASE[it.baseKey]) {
          const found = names.find(n => typeof it.name === 'string' && it.name.endsWith(n));
          it.baseKey = found || (ITEM_BASE_NAMES[it.slot] || '장검');
        }
        const G = GRADES[clamp(it.grade | 0, 0, 5)];
        it.grade = clamp(it.grade | 0, 0, 5);
        it.name = G.prefix + ' ' + it.baseKey;
        if (!Array.isArray(it.bonus)) it.bonus = [];
        it.bonus = it.bonus.filter(b => b && STAT_DEFS[b.k]).map(b => ({ k: b.k, v: clamp(Math.round(+b.v || 1), 1, G.max) }));
        if (typeof it.enh !== 'number') it.enh = 0;
        if (it.ilvl == null) it.ilvl = 1;
      };
      for (let i = 0; i < 3; i++) SLOT_KEYS.forEach(k => fix(this.inv.equipped[i] && this.inv.equipped[i][k]));
      (this.inv.bag || []).forEach(fix);
      w.itemVer = ITEM_VER;
      dirty = true;
    }
    if (dirty) { try { this.save(); } catch (e) {} }
  },

  /* ---------- 2026-12-30 감정서 기능 전면 삭제: 모든 장비 즉시 감정(identified:true) 마이그레이션 ----------
     구세이브에 남은 identified:false 장비(장착 3명·가방·거래소 매물·우편 첨부·던전 우편함)를 로드 시 자동 전환.
     heartbeat 를 건드리지 않도록 save(true) 로만 저장한다. */
  migrateIdentified() {
    let changed = 0;
    const fix = (it) => {
      if (!it || typeof it !== 'object') return;
      if (it.identified !== true) { it.identified = true; changed++; }
    };
    const inv = this.inv || {};
    const eq = Array.isArray(inv.equipped) ? inv.equipped : [];
    for (let i = 0; i < eq.length; i++) { const e = eq[i]; if (e && typeof e === 'object') SLOT_KEYS.forEach(k => fix(e[k])); }
    if (Array.isArray(inv.bag)) inv.bag.forEach(fix);
    const w = this.world || {};
    if (Array.isArray(w.towerMail)) w.towerMail.forEach(fix);
    if (w.mail && w.mail.items && typeof w.mail.items === 'object') Object.keys(w.mail.items).forEach(k => fix(w.mail.items[k]));
    const ex = w.exchange;
    if (ex && typeof ex === 'object') {
      if (Array.isArray(ex.listings)) ex.listings.forEach(l => { if (l && l.items && typeof l.items === 'object') Object.keys(l.items).forEach(k => fix(l.items[k])); });
      if (Array.isArray(ex.gearListings)) ex.gearListings.forEach(l => { if (l) fix(l.item); });
      if (Array.isArray(ex.mine)) ex.mine.forEach(l => {
        if (!l) return;
        fix(l.item);
        if (l.items && typeof l.items === 'object') Object.keys(l.items).forEach(k => fix(l.items[k]));
      });
    }
    if (changed > 0) { try { this.save(true); } catch (e) {} }
    return changed;
  },

  save(preserveActive) {
    /* 2026-12-29 다중 접속 차단: 다른 창/기기로 세션이 넘어간 탭은 저장(자동 저장 포함)을 멈춘다 */
    if (typeof ECSession !== 'undefined' && ECSession && ECSession.blocked) return;
    try {
      const slot = Math.max(0, Math.min(this._slotCount() - 1, Math.floor(Number(this.activeSlot) || 0)));
      /* preserveActive=true · 로드 중(_loading): 오프라인 heartbeat 를 건드리지 않는다 (백그라운드 정리 · 슬롯 전환 저장 · 로드 내부 마이그레이션용).
         그 외의 실제 플레이/저장에서만 — 프로필 heartbeat 와 함께 계정 기준(ec_account.lastActiveSlot · lastActiveAt)을 now 로 갱신한다.
         → 1계정당 마지막으로 실제 플레이한 1캐릭만 다음 오프라인 보상을 받는다. */
      if (this.profile && !preserveActive && !this._loading) {
        const now = Date.now();
        this.profile.lastActiveAt = now;   /* online heartbeat — offline reward is measured from here */
        if (this.account) { this.account.lastActiveSlot = slot; this.account.lastActiveAt = now; }
      }
      localStorage.setItem(slotKey(slot, 'profile'), JSON.stringify(this.profile));
      localStorage.setItem(slotKey(slot, 'party'), JSON.stringify(this.party));
      localStorage.setItem(slotKey(slot, 'inv'), JSON.stringify(this.inv));
      localStorage.setItem(slotKey(slot, 'world'), JSON.stringify(this.world));
      localStorage.setItem(SAVE.settings, JSON.stringify(this.settings));
      /* 계정 공유 재화(골드·다이아) + 오프라인 기준은 ec_account 에 따로 저장 */
      if (this.account && this.profile) {
        this.account.gold = Math.max(0, Math.floor(Number(this.profile.gold) || 0));
        this.account.gems = Math.max(0, Math.floor(Number(this.profile.gems) || 0));
        this._writeAccount();
      }
      /* 슬롯 목차(요약) 갱신 */
      if (this.party && this.party[0]) this._syncSlotIndex(slot);
      /* 2026-12-31 014 — 클라우드 세이브 자동 백업 예약(20초 디바운스). 로드 중 마이그레이션·빈 로컬은 CloudSync 가 걸러낸다 */
      if (typeof CloudSync !== 'undefined' && CloudSync && typeof CloudSync.onLocalSave === 'function') { try { CloudSync.onLocalSave(); } catch (e) {} }
      /* 020 — 스탯 배분·스킬 특성 변경분을 서버에 동기화(2.5초 디바운스) */
      if (typeof this._syncBuildSoon === 'function') { try { this._syncBuildSoon(false); } catch (e) {} }
    } catch (e) {}
  },

  saveSettings() {
    if (typeof ECSession !== 'undefined' && ECSession && ECSession.blocked) return;
    try { localStorage.setItem(SAVE.settings, JSON.stringify(this.settings)); } catch (e) {}
  },
  /* 2026-12-30 타이틀 서버 표시란 — 선택한 서버(ec_settings.serverId) 저장/조회.
     캐릭터 세이브가 아직 없어도(최초 접속 · 서버 선택 → 캐릭터 선택 전) 동작해야 하므로 settings 를 직접 보장한다. */
  serverId() {
    let s = this.settings;
    if (!s) { try { s = JSON.parse(localStorage.getItem(SAVE.settings) || 'null'); } catch (e) { s = null; } }
    return (s && typeof s === 'object' && typeof s.serverId === 'string') ? s.serverId : '';
  },
  setServerId(id) {
    const v = String(id == null ? '' : id).trim();
    if (!v) return '';
    if (!this.settings) {
      let raw = null;
      try { raw = JSON.parse(localStorage.getItem(SAVE.settings) || 'null'); } catch (e) { raw = null; }
      this.settings = Object.assign(this.blank().settings, (raw && typeof raw === 'object') ? raw : {});
    }
    this.settings.serverId = v;
    this.saveSettings();
    return v;
  },
  /* 2026-12-29 화면 방향 전환(좌우 반전) — 자동 devicemotion 뒤집기를 없애고 유저가 직접 고른다 (기본 +90°) */
  setRotCcw(v) {
    if (!this.settings) this.settings = { audio:false, bgmOn:false, bgmVol:35 };
    this.settings.rotCcw = !!v;
    this.saveSettings();
    return this.settings.rotCcw;
  },

  reset() {
    Object.values(SAVE).forEach(k => { try { localStorage.removeItem(k); } catch (e) {} });
    /* 2026-12-30 슬롯별 세이브 키도 전부 삭제 */
    for (let i = 0; i < SLOT_COUNT; i++) for (const k of SLOT_KINDS) { try { localStorage.removeItem(slotKey(i, k)); } catch (e) {} }
    this.hasSave = false;
    this.account = null; this.activeSlot = 0; this.settings = null;
    this._codexBonusCache = null;
    this._traitEffCache = null;
  },

  /* ---------- nickname (seller name shown on exchange listings) ---------- */
  nickname() {
    const n = this.profile && typeof this.profile.nickname === 'string' ? this.profile.nickname.trim() : '';
    return n || DEFAULT_NICKNAME;
  },
  hasNickname() {
    return !!(this.profile && typeof this.profile.nickname === 'string' && this.profile.nickname.trim());
  },
  /* push the current nickname onto every listing this user already has on the exchange */
  syncMineSellerNames() {
    const ex = this.world && this.world.exchange;
    if (!ex || !Array.isArray(ex.mine)) return 0;
    const name = this.nickname();
    ex.mine.forEach(l => { l.sellerName = name; if (l.hero) { l.hero.seller = name; if (this.isMainListing(l)) l.hero.nickname = name; } });
    return ex.mine.length;
  },
  /* 2026-12-30 닉네임 고정: 캐릭터 생성(#scr-create)에서만 입력·확정. 이미 설정된 캐릭터는 변경 불가
     2026-12-31 핫픽스: 서버 rpc_set_nickname 이 EC409(이미 사용 중인 닉네임)를 돌려준 경우(profile.nickDup)만 예외적으로 재입력 허용 */
  nickLocked() { return this.hasNickname() && !(this.profile && this.profile.nickDup); },
  markNickDup(on) {
    if (!this.profile) return false;
    const next = !!on;
    const cur = !!this.profile.nickDup;
    if (next) this.profile.nickDup = true; else delete this.profile.nickDup;
    if (cur !== next) { try { this.save(true); } catch (e) {} }
    return next;
  },
  setNickname(raw) {
    if (this.nickLocked()) return { ok:false, code:'locked', msg:'캐릭터 생성 후 닉네임은 변경할 수 없습니다' };
    const v = validateNickname(raw);
    if (!v.ok) return v;
    const hadDup = !!(this.profile && this.profile.nickDup);
    this.profile.nickname = v.value;
    delete this.profile.nickDup;
    /* 메인 캐릭터 이름도 새 닉네임으로 맞춘다(heroName 은 닉네임을 따르지만 파티 저장 이름도 동기화) */
    const h0 = this.party && this.party[0];
    if (h0 && this.isMain(0)) h0.name = v.value;
    const synced = this.syncMineSellerNames();
    this._srvNickCacheClear();
    this.save();
    return { ok:true, value:v.value, msg:v.msg, synced, renamed:hadDup };
  },

  /* =========================================================
     2026-12-31 긴급 핫픽스 — 서버 profile.nickname 자동 동기화
     · 로컬(기기)엔 닉네임이 있는데 서버 public.profiles.nickname 이 NULL 이면
       거래소 등록 RPC(rpc_list_main_hero · rpc_list_gear_snapshot)가
       EC409 '거래소 등록 전에 닉네임을 설정해 주세요' 로 거절한다(출시 직후 실기기 재현).
     · 로그인/재접속 시(syncNicknameOnLogin) · 거래소 등록 직전(serverListMainHero/serverListGear) ·
       캐릭터 생성/닉네임 저장 직후에 서버 프로필을 확인해 비어 있으면 rpc_set_nickname 으로 먼저 저장한다.
     · 서버가 EC409(이미 사용 중인 닉네임)를 돌려주면 profile.nickDup = true 로 표시해
       그 경우에만 닉네임 재입력(openNickModal → setNickname)을 허용한다. 정상 저장된 닉네임은 기존처럼 고정.
     ========================================================= */
  _srvNickState() { if (!this._srvNick || typeof this._srvNick !== 'object') this._srvNick = { key:'', at:0, pending:null }; return this._srvNick; },
  _srvNickKey() {
    const s = (typeof AUTH !== 'undefined' && AUTH && AUTH.session) ? AUTH.session : null;
    const uid = s ? (s.userId || (s.user && s.user.id) || '') : '';
    return String(uid) + '|' + String((this.profile && this.profile.nickname) || '');
  },
  _srvNickCacheClear() { const st = this._srvNickState(); st.key = ''; st.at = 0; st.pending = null; },
  ensureServerNickname(opts) {
    opts = opts || {};
    if (!this.exServerMode()) return Promise.resolve({ ok:true, skipped:true, mode:'local' });
    const local = (this.profile && typeof this.profile.nickname === 'string') ? this.profile.nickname.trim() : '';
    if (!local) return Promise.resolve({ ok:false, code:'NONICK', msg:'거래소 등록 전에 닉네임을 설정해 주세요' });
    const B = (typeof window !== 'undefined') ? window.EclipseBackend : null;
    if (!B || typeof B.getProfile !== 'function' || typeof B.setNickname !== 'function') return Promise.resolve({ ok:true, skipped:true });
    const self = this;
    const st = this._srvNickState();
    const key = this._srvNickKey();
    /* 이 계정·이 닉네임으로 서버 저장이 이미 확인됨 → 재요청 없음 */
    if (!opts.force && st.key === key && st.at > 0) return Promise.resolve({ ok:true, cached:true, nickname: local });
    /* 같은 확인이 진행 중이면 그 Promise 를 공유(연타 시 RPC 1회) */
    if (st.pending && st.pending.key === key) return st.pending.promise;
    let p = null;
    p = Promise.resolve()
      .then(function () { return B.getProfile(); })
      .catch(function (e) { return { ok:false, error:{ message:(e && e.message) || '' } }; })
      .then(function (pr) {
        /* 프로필 조회 실패(네트워크·일시 오류) → 서버 닉네임 여부를 모르므로 등록 RPC 를 그대로 시도하게 둔다(캐시 안 함) */
        if (!pr || !pr.ok || !pr.profile) return { ok:true, unknown:true, nickname: local };
        const srvNick = String(pr.profile.nickname == null ? '' : pr.profile.nickname).trim();
        if (srvNick) {
          if (srvNick === local) {
            self.markNickDup(false); st.key = key; st.at = Date.now();
            return { ok:true, already:true, nickname: srvNick };
          }
          /* 서버에 다른 닉네임이 이미 저장돼 있음(다른 슬롯·다른 기기) — 서버 닉네임이 판매자 이름이 되므로 그대로 진행 */
          return { ok:true, already:true, mismatch:true, nickname: srvNick };
        }
        /* 서버 profile.nickname 이 NULL → 로컬 닉네임을 지금 서버에 저장 */
        return Promise.resolve()
          .then(function () { return B.setNickname(local); })
          .catch(function (e) { return { ok:false, error:{ message:(e && e.message) || '' } }; })
          .then(function (sr) {
            if (sr && sr.ok) {
              self.markNickDup(false); st.key = key; st.at = Date.now();
              const nick = String(sr.nickname || local);
              return { ok:true, synced:true, nickname: nick, syncedListings: Number(sr.syncedListings || sr.synced_listings || 0) || 0 };
            }
            const er = (sr && sr.error) || {};
            const code = String(er.code || '');
            const msg = String(er.message || '');
            if (code === 'EC409' || /이미 사용 중인 닉네임/.test(msg)) {
              self.markNickDup(true);
              return { ok:false, code:'EC409', dup:true, nickname: local, msg:'이미 사용 중인 닉네임입니다 — 다른 닉네임을 입력해 주세요' };
            }
            return { ok:false, code: code || 'FAILED', nickname: local, msg: msg || '서버에 닉네임을 저장하지 못했습니다' };
          });
      })
      .then(function (res) { if (st.pending && st.pending.promise === p) st.pending = null; return res; });
    st.pending = { key: key, promise: p };
    return p;
  },
  /* 로그인/재접속 직후(AUTH.start 세션 확정) 1회 — 기존 유저의 서버 닉네임을 자동 복구한다 */
  syncNicknameOnLogin() {
    if (!this.exServerMode()) return Promise.resolve({ ok:true, skipped:true });
    if (!this.profile || !this.hasNickname()) return Promise.resolve({ ok:true, skipped:true, reason:'nonick' });
    return this.ensureServerNickname({ force:true });
  },

  /* ---------- 1-hero start: main hero in slot 0, slots 1 & 2 are empty hire slots ---------- */
  /* 2026-12-30 3슬롯: slotIdx 를 주면 그 슬롯에 생성, 없으면 첫 빈 슬롯 → 없으면 현재 슬롯. 생성된 슬롯 번호를 반환한다.
     gold·gems 는 ec_account(계정 공유) — 2번째 캐릭터를 만들어도 공유 재화는 그대로 유지된다. */
  newGame(mainCls, nickname, slotIdx) {
    const s = this.blank();
    this.profile = s.profile; this.inv = s.inv; this.world = s.world;
    if (!this.settings) this.settings = s.settings;   /* 추가 캐릭터 생성 시 공용 설정 유지 */
    const nv = validateNickname(nickname);
    this.profile.nickname = nv.ok ? nv.value : '';
    const C = CLASSES[mainCls] || CLASSES.berserker;
    /* 2026-12-30 메인 캐릭터 이름 = 닉네임 (닉네임이 없으면 직업명 폴백) — 파티·거래소 스냅샷·고용 용병·전투 표시가 모두 이 이름을 따른다 */
    this.party = [ { cls: mainCls, name: nv.ok ? nv.value : C.name, title: C.role, origin:'main', lvl: 1, mul: null, tier: -1 }, null, null ];

    /* ---- 2026-12-30 대상 슬롯 + 계정 공유 재화 연결 ----
       ※ ensure* 들이 내부에서 save() 를 호출하므로 반드시 그 전에 슬롯·계정을 확정한다.
       (안 그러면 임시 프로필의 gold 1800 이 ec_account 를 덮어쓰거나 빈 슬롯 목차가 오염된다) */
    let slot = Number.isInteger(slotIdx) ? Math.max(0, Math.min(this._slotCount() - 1, slotIdx)) : -1;
    if (slot < 0) {
      const idx = this.slotsIndex();
      slot = idx.list.findIndex(x => !x);
      if (slot < 0) slot = Math.max(0, Math.min(this._slotCount() - 1, Math.floor(Number(this.activeSlot) || 0)));
    }
    const accPrev = this.accountData() || this.account;
    this.account = accPrev
      ? Object.assign({ gold: Math.max(0, Math.floor(Number(accPrev.gold) || 0)), gems: Math.max(0, Math.floor(Number(accPrev.gems) || 0)) },
          (Number(accPrev.lastActiveAt) > 0 ? { lastActiveAt: Math.floor(Number(accPrev.lastActiveAt)) } : {}),
          (accPrev.lastActiveSlot != null && accPrev.lastActiveSlot !== '' && Number.isFinite(Number(accPrev.lastActiveSlot)) ? { lastActiveSlot: Math.max(0, Math.min(this._slotCount() - 1, Math.floor(Number(accPrev.lastActiveSlot)))) } : {}))
      : { gold: Math.max(0, Math.floor(Number(s.profile.gold) || 0)), gems: Math.max(0, Math.floor(Number(s.profile.gems) || 0)) };
    this.activeSlot = slot;
    this._bindAccount();

    if (this.exServerMode && this.exServerMode()) {
      /* 017: 신규 캐릭터 장비는 서버 rpc_new_character 가 지급 (로컬 기본 장비 생성 0) */
      this.inv.equipped[0] = emptyEquip();
    } else {
      const mk = (stage, grade, slot, type) => this.rollItem(stage, grade, { slot, type });
      const a0 = mk(0, 1, 'weapon', starterWeaponFor(mainCls));
      const a1 = mk(0, 0, 'armor');
      const a2 = mk(0, 0, 'ring');
      this.inv.equipped[0] = { weapon:a0, armor:a1, helm:null, shield:null, ring:a2, boots:null };
    }
    this.inv.equipped[1] = emptyEquip();
    this.inv.equipped[2] = emptyEquip();
    /* 2026-12-30 클린 스타트 — "첫시작시 가방템다삭제": 신규 캐릭터의 가방은 완전히 비어 있다 (기본/테스트 지급 장비 없음 · 장착용 기본 장비만) */
    this.inv.bag = [];
    this.hasSave = true;
    this.ensureCodex();
    this._codexBonusCache = null;
    this.ensureSkill();
    this.world.traitPts = this.traitAvail();
    this._traitEffCache = null;
    this.ensureAdShop();
    this.ensureAttendance();
    this.ensureDaily();
    this.ensureTavern(true);
    this.ensureExchange();
    this.ensureDungeons();   /* 2026-12-30 4종 던전 상태(world.dungeons) 초기화 */
    this.save();
    return slot;
  },

  /* ---------------- party helpers ---------------- */
  activeHeroes() { const out = []; for (let i = 0; i < 3; i++) if (this.party && this.party[i]) out.push(i); return out; },
  heroCls(i) { const h = this.party && this.party[i]; return h ? h.cls : null; },
  /* 2026-12-30 메인 캐릭터(주인공) 이름 = 플레이어가 정한 닉네임 (예: 닉네임 '수수' + 흑마도사 → 이름 '수수') — 로비·영웅·전투·거래소 모두 이 이름을 쓴다. 닉네임이 없는 예외/구 데이터만 직업명 폴백 */
  heroName(i) {
    const h = this.party && this.party[i]; if (!h) return '';
    const c = CLASSES[h.cls];
    if (this.isMain(i) && this.hasNickname()) return this.nickname();
    return h.name || (c ? c.name : '');
  },
  heroLvl(i) {
    const h = this.party && this.party[i]; if (!h) return 1;
    if (h.origin === 'main') return this.profile.level;
    /* 고용 스냅샷은 등록 당시 레벨로 고정 — 전투·레벨업 경험치로 변하지 않는다 */
    if (this.isHiredSnapshotHero(i)) return Math.max(1, Math.round(+h.lvl || 1));
    return Math.max(this.profile.level, h.lvl || 1);
  },
  isMain(i) { const h = this.party && this.party[i]; return !!(h && (h.origin === 'main' || i === 0)); },
  /* 거래소에서 고용된 스냅샷 용병(읽기 전용) 여부 — 장비·스탯·강화 등 어떤 변경도 불가 */
  isHiredSnapshotHero(i) {
    const h = this.party && this.party[i];
    return !!(h && (h.isHiredSnapshot || h.origin === 'hired_player'));
  },
  isReadOnlyHero(i) { return this.isHiredSnapshotHero(i); },
  hasHiredSnapshot() {
    for (let i = 1; i < 3; i++) if (this.isHiredSnapshotHero(i)) return true;
    return false;
  },
  /* manual stat point allocation belongs to the starter hero (slot 0) ONLY — hired mercenaries (slots 1·2) are fixed */
  canAllocStat(i) { return (i | 0) === 0 && !!(this.party && this.party[0]) && !this.isReadOnlyHero(i); },

  /* ---------------- items ---------------- */
  /* ---------- grade weights per stage & difficulty (2026-12-28) ----------
     노멀/하드: STAGES[].drops 표를 난이도 시프트(하드 +1) 후 절대 드랍 게이트(dropGradeCap)로 마스킹.
     지옥: 전용 완만 곡선(STAGES[].hellDrops · 일반~신화 6등급 모두) — 시프트 없음 (6-10 전설 10% · 신화 1%).
     luck (LUK) nudges drop grade odds towards higher grades.
     dropMul(유틸 캡스톤 1.30)은 곱연산: 전설·신화(4·5) 가중치를 ×dropMul 한 뒤 나머지 등급을 비례 축소해 합 1 유지
       → 지옥 6-10 전설 10% → 13%, 신화 1% → 1.3% (합연산 아님). */
  gradeWeights(stageIdx, diff, luck, dropMul) {
    const si = clamp(stageIdx | 0, 0, STAGES.length - 1);
    const st = STAGES[si] || STAGES[0];
    const d = clamp(diff | 0, 0, DIFFICULTIES.length - 1);
    const lf = clamp(luck || 0, 0, 400) * 0.0022;
    const ew = new Array(6).fill(0);
    if (d === 2) {
      const w = st.hellDrops || st.drops || [];
      for (let g = 0; g <= 5; g++) ew[g] = Math.max(0, w[g] || 0) * (1 + lf * g);
    } else {
      const shift = DIFFICULTIES[d].dropTierShift | 0;
      const cap = dropGradeCap(d, si);
      const w = st.drops || [];
      for (let g = 0; g <= cap; g++) { const j = g - shift; if (j < 0 || j > 5) continue; ew[g] = (w[j] || 0) * (1 + lf * j); }
    }
    const mul = Math.max(0.1, +dropMul || 1);
    if (mul !== 1) {
      const total = ew.reduce((a, b) => a + b, 0);
      if (total > 0) {
        const hi0 = ew[4] + ew[5];
        const boosted = Math.min(total, hi0 * mul);
        const rest = total - hi0;
        ew[4] *= mul; ew[5] *= mul;
        if (rest > 0) { const sc = (total - boosted) / rest; for (let g = 0; g <= 3; g++) ew[g] *= sc; }
      }
    }
    return ew;
  },
  _rollWeights(ew) {
    const sum = ew.reduce((a, b) => a + b, 0);
    if (sum <= 0) return 0;
    let r = Math.random() * sum;
    for (let g = 0; g < ew.length; g++) { r -= ew[g]; if (r <= 0) return g; }
    return ew.length - 1;
  },
  rollGrade(stageIdx, luck, diff, dropMul) {
    const si = clamp(stageIdx | 0, 0, STAGES.length - 1);
    const d = clamp(diff | 0, 0, DIFFICULTIES.length - 1);
    const g = this._rollWeights(this.gradeWeights(si, d, luck, dropMul));
    const cap = (d === 2) ? 5 : dropGradeCap(d, si);
    return clamp(g, 0, cap);
  },

  /* guaranteed boss-stage drop: same roll, floored at min(bossMin, gate cap) — 지옥은 6등급 곡선 그대로 */
  rollBossGrade(stageIdx, luck, diff, dropMul) {
    const si = clamp(stageIdx | 0, 0, STAGES.length - 1);
    const st = STAGES[si] || STAGES[0];
    const d = clamp(diff | 0, 0, DIFFICULTIES.length - 1);
    const cap = (d === 2) ? 5 : dropGradeCap(d, si);
    const g = this.rollGrade(si, luck, d, dropMul);
    const floor = Math.min(st.bossMin | 0, cap);
    return clamp(Math.max(floor, g), 0, cap);
  },

  /* random option value in the grade's range: 일반 1~10 · 매직 1~20 · 희귀 1~30 · 영웅 1~40 · 전설 1~50 · 신화 1~60 */
  rollValue(g) {
    const G = GRADES[clamp(g | 0, 0, 5)] || GRADES[0];
    const u = Math.min(0.99999, Math.max(0.00001, Math.random()));
    return clamp(Math.round(G.max * Math.pow(u, G.exp)), 1, G.max);
  },

  rollItem(stageIdx, gradeIdx, opts) {
    /* 017: 서버 정본 모드에서는 로컬 장비 생성 금지 — 장비는 서버 RPC 드림으로만 생긴다 */
    if (this.exServerMode && this.exServerMode()) return null;
    opts = opts || {};
    const si = clamp(stageIdx | 0, 0, STAGES.length - 1);
    const stage = STAGES[si] || STAGES[0];
    const g = (gradeIdx == null) ? this.rollGrade(si, 0) : clamp(gradeIdx, 0, 5);
    const G = GRADES[g];
    const slot = opts.slot || pick(SLOT_KEYS);
    /* 2026-12-28 베이스 티어 분리: 노멀 1티어 · 하드 2티어 · 지옥 3티어 전용 베이스만 드랍 */
    const d = clamp(opts.diff == null ? this.diff() : (opts.diff | 0), 0, DIFFICULTIES.length - 1);
    const pool = (TIER_POOLS[d + 1] && TIER_POOLS[d + 1][slot]) || [];
    const explicit = (opts.type && ITEM_BASE[opts.type] && ITEM_BASE[opts.type].slot === slot) ? opts.type : null;
    const baseKey = explicit || (pool.length ? pick(pool) : (ITEM_BASE_NAMES[slot] || '장검'));
    const keys = STAT_KEYS.slice();
    for (let i = keys.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [keys[i], keys[j]] = [keys[j], keys[i]]; }
    const bonus = keys.slice(0, G.lines).map(k => ({ k, v: this.rollValue(g) }));
    const skill = G.skillLv ? { id: pick(ITEM_SKILLS).id, lv: G.skillLv } : null;
    return {
      uid: this.inv ? this.inv.uid++ : 1,
      slot, baseKey, grade:g, ilvl: stage.recLvl || 1, enh:0,
      identified: true,   /* 2026-12-30 감정서 기능 삭제 — 모든 장비는 생성 즉시 감정(옵션 공개) 상태 */
      bonus, skill, name: G.prefix + ' ' + baseKey, isNew: opts.isNew !== false,
    };
  },

  rerollBonus(item) {
    const G = GRADES[item.grade];
    const keys = STAT_KEYS.slice();
    for (let i = keys.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [keys[i], keys[j]] = [keys[j], keys[i]]; }
    item.bonus = keys.slice(0, G.lines).map(k => ({ k, v: this.rollValue(item.grade) }));
  },

  /* fixed base stats of an item at its current enhance level (atk/matk/def/hp/acc/crit/critDmg/dodge/spd) */
  itemBase(item) { return itemBaseStats(item); },

  /* random option sum → 5 primary stats only */
  itemBonusSum(item) {
    const out = zeroAlloc();
    if (!item) return out;
    (item.bonus || []).forEach(b => { if (STAT_DEFS[b.k]) out[b.k] += bonusValue(b.k, b.v); });
    return out;
  },

  itemTotal(item) { return itemBaseStats(item); },

  itemPower(item) {
    if (!item) return 0;
    let p = 0;
    const base = itemBaseStats(item);
    for (const k in base) { const D = BASE_STAT_DEFS[k]; if (D) p += base[k] * D.power; }
    const bon = this.itemBonusSum(item);
    for (const k of STAT_KEYS) p += bon[k] * STAT_POWER[k];
    return Math.round(p);
  },

  itemSkillDesc(item) {
    if (!item.skill) return '';
    return ITEM_SKILL_MAP[item.skill.id].desc(item.skill.lv);
  },

  displayName(item) {
    return item.name + (item.enh > 0 ? ' +' + item.enh : '');
  },

  ownerOf(itemUid) {
    for (let i = 0; i < 3; i++) for (const k of SLOT_KEYS) { const it = this.inv.equipped[i][k]; if (it && it.uid === itemUid) return { hero:i, slot:k, where:'equipped' }; }
    const bi = this.inv.bag.findIndex(it => it.uid === itemUid);
    if (bi >= 0) return { hero:-1, slot:this.inv.bag[bi].slot, where:'bag', index:bi };
    return null;
  },

  findItem(uid) {
    const loc = this.ownerOf(uid);
    if (!loc) return null;
    return loc.where === 'equipped' ? this.inv.equipped[loc.hero][loc.slot] : this.inv.bag[loc.index];
  },

  /* ---------- bag expansion (2026-12-29): 기본 30칸 → +10칸씩 골드 확장 · 최대 300칸(27회) ---------- */
  bagExpandCount() {
    const n = Math.floor(Number(this.profile && this.profile.bagExpansions) || 0);
    return clamp(n, 0, BAG_EXPAND_MAX);
  },
  bagMax() {
    return Math.min(BAG_CAP, BAG_BASE + this.bagExpandCount() * BAG_STEP);
  },
  /* stepIdx = 확장 회차(0-based): 0회차 30→40 = 10,000 G · 1회차 40→50 = 20,000 G · 26회차 290→300 = 671,088,640,000 G
     비용 = BAG_EXPAND_BASE × BAG_EXPAND_MULT^stepIdx (회차마다 2배 · 정확한 정수) */
  bagExpandCost(stepIdx) {
    const i = clamp(Math.floor(Number(stepIdx) || 0), 0, BAG_EXPAND_MAX - 1);
    return BAG_EXPAND_BASE * Math.pow(BAG_EXPAND_MULT, i);
  },
  bagExpandNextCost() {
    const k = this.bagExpandCount();
    return k >= BAG_EXPAND_MAX ? null : this.bagExpandCost(k);
  },
  bagExpandable() { return this.bagExpandCount() < BAG_EXPAND_MAX; },
  expandBag() {
    if (!this.profile) return { ok:false, msg:'저장된 데이터가 없습니다' };
    const k = this.bagExpandCount();
    if (k >= BAG_EXPAND_MAX) return { ok:false, code:'max', msg:`가방은 이미 최대 ${BAG_CAP}칸입니다` };
    const cost = this.bagExpandCost(k);
    const gold = Number(this.profile.gold) || 0;
    if (gold < cost) return { ok:false, code:'gold', cost, gold, msg:`골드가 부족합니다 · 필요 ${fmtUnit(cost)} G` };
    this.profile.gold = gold - cost;
    this.profile.bagExpansions = k + 1;
    this.save();
    return { ok:true, step: k + 1, cost, from: BAG_BASE + k * BAG_STEP, to: BAG_BASE + (k + 1) * BAG_STEP, bagMax: this.bagMax(), gold: this.profile.gold };
  },

  addItem(item, silent) {
    /* 017: 서버 정본 모드에서는 로컬 addItem 금지 — 서버 items 스냅샷(applyServerItems)으로만 들어온다 */
    if (this.exServerMode && this.exServerMode()) return { ok:false, full:false, code:'SERVER_ONLY', msg:'서버 정본 모드에서는 서버 RPC 응답으로만 장비가 지급됩니다' };
    if (this.inv.bag.length < this.bagMax()) {
      this.inv.bag.push(item);
      /* 2026-12-30 전체 채팅 시스템 알림: 전설(4)·신화(5) 이상 장비 획득 — 모든 획득 경로(사냥·장비 던전·우편 등) 공통 */
      if (item && (item.grade | 0) >= 4 && typeof Chat !== 'undefined' && Chat && Chat.announceDrop) {
        try { Chat.announceDrop(this.nickname(), item.name || '장비', item.grade | 0); } catch (e) {}
      }
      return { ok:true };
    }
    /* bag full → NEVER auto-salvage silently: callers flag the drop as missed */
    return { ok:false, full:true };
  },

  salvageValue(item) {
    const base = 26 + 24 * Math.pow(item.grade + 1, 1.7) + (item.enh || 0) * 22;
    const ilvl = item.ilvl || 1;
    const pb = this.partyBonus ? this.partyBonus() : { goldPct: 0 };
    return Math.round(base * (1 + (ilvl - 1) * 0.16) * (1 + (pb.goldPct || 0) / 100));
  },

  equipFromBag(bagIndex, heroIdx) {
    const gd = this.srvItemGuard && this.srvItemGuard(); if (gd) return gd;
    const item = this.inv.bag[bagIndex]; if (!item) return false;
    if (!this.party[heroIdx]) return { ok:false, msg:'빈 슬롯에는 장착할 수 없습니다' };
    if (this.isReadOnlyHero(heroIdx)) return { ok:false, msg:'고용한 캐릭터는 장비를 변경할 수 없습니다 (읽기 전용 · 고용 고정)' };
    const old = this.inv.equipped[heroIdx][item.slot];
    this.inv.equipped[heroIdx][item.slot] = item;
    this.inv.bag.splice(bagIndex, 1);
    item.isNew = false;
    if (old) this.inv.bag.push(old);
    this.save();
    return { ok:true };
  },

  unequip(heroIdx, slot) {
    const gd = this.srvItemGuard && this.srvItemGuard(); if (gd) return gd;
    const item = this.inv.equipped[heroIdx][slot]; if (!item) return { ok:false };
    if (this.isReadOnlyHero(heroIdx)) return { ok:false, msg:'고용한 캐릭터는 장비를 해제할 수 없습니다 (읽기 전용 · 고용 고정)' };
    if (this.inv.bag.length >= this.bagMax()) return { ok:false, msg:'가방이 가득 찼습니다' };
    this.inv.equipped[heroIdx][slot] = null;
    this.inv.bag.push(item); item.isNew = false;
    this.save();
    return { ok:true };
  },

  /* ---------- 자동 장착 · 최고 전투력(CP) 세팅 ----------
     Only the selected hero's own slots + items in inv.bag are considered — gear equipped by
     other heroes is never touched. For every slot each candidate is tried in place and the exact
     heroPower(heroStats(heroIdx)) (same CP shown in the inventory / topbar) is measured, so random
     5-stat rolls, class weights, trait %, enhancement and lifesteal are all priced in. Passes repeat
     until no slot can improve (cross-slot stat/cap interactions). Items are only swapped — bag size
     never grows, so it can never overflow State.bagMax() and nothing is ever lost. */
  autoEquipBest(heroIdx) {
    const gd = this.srvItemGuard && this.srvItemGuard(); if (gd) return gd;
    heroIdx = heroIdx | 0;
    const hero = this.party && this.party[heroIdx];
    if (!hero) return { ok:false, msg:'빈 슬롯에는 장착할 수 없습니다' };
    if (this.isReadOnlyHero(heroIdx)) return { ok:false, msg:'고용한 캐릭터는 장비를 변경할 수 없습니다 (읽기 전용 · 고용 고정)' };
    const eq0 = this.inv.equipped[heroIdx] || emptyEquip();
    const workEq = Object.assign({}, eq0);
    let workBag = (this.inv.bag || []).slice();
    const cpOf = () => this.heroPower(this.heroStats(heroIdx));
    const before = cpOf();
    const cpWith = (slot, item) => {
      const prev = workEq[slot];
      workEq[slot] = item;
      this.inv.equipped[heroIdx] = workEq;
      const cp = cpOf();
      workEq[slot] = prev;
      return cp;
    };
    for (let pass = 0; pass < 6; pass++) {
      let moved = false;
      for (const slot of SLOT_KEYS) {
        let bestItem = workEq[slot];
        let bestCP = cpWith(slot, bestItem);
        for (const it of workBag) {
          if (!it || it.slot !== slot) continue;
          const cp = cpWith(slot, it);
          if (cp > bestCP) { bestCP = cp; bestItem = it; }
        }
        if (bestItem !== workEq[slot]) {
          const old = workEq[slot];
          const bi = workBag.indexOf(bestItem);
          if (bi >= 0) workBag.splice(bi, 1);
          if (old) { old.isNew = false; workBag.push(old); }
          bestItem.isNew = false;
          workEq[slot] = bestItem;
          moved = true;
        }
      }
      if (!moved) break;
    }
    this.inv.equipped[heroIdx] = workEq;
    this.inv.bag = workBag;
    const after = cpOf();
    const swapped = SLOT_KEYS.filter(k => (workEq[k] || null) !== (eq0[k] || null)).length;
    if (swapped > 0) this.save();
    return { ok:true, swapped, before, after, delta: after - before, slots: SLOT_KEYS.filter(k => (workEq[k] || null) !== (eq0[k] || null)) };
  },

  salvage(uid) {
    /* 017 서버 정본: 분해는 서버 rpc_salvage_items 로만 (로컬 골드 생성 경로 제거) */
    const gd = this.srvItemGuard && this.srvItemGuard(); if (gd) return gd;
    const loc = this.ownerOf(uid); if (!loc) return { ok:false };
    if (loc.where === 'equipped' && this.isReadOnlyHero(loc.hero)) return { ok:false, msg:'고용한 캐릭터의 장비는 분해할 수 없습니다 (읽기 전용 · 고용 고정)' };
    const item = this.findItem(uid); if (!item) return { ok:false };
    const gold = this.salvageValue(item);
    if (loc.where === 'equipped') this.inv.equipped[loc.hero][loc.slot] = null;
    else this.inv.bag.splice(loc.index, 1);
    this.profile.gold += gold;
    this.addDailyProgress('salvage', 1);   /* 2026-12-29 일일 미션 ④ 장비 분해 3회 */
    this.save();
    return { ok:true, gold };
  },

  /* ---------- batch salvage by grade (unequipped bag items only) ----------
     Reward per item is the exact same salvageValue() the single-item salvage uses (gold only). */
  salvageGradePreview(gradeIdx) {
    const g = clamp(gradeIdx | 0, 0, 5);
    let count = 0, gold = 0;
    (this.inv && this.inv.bag || []).forEach(it => { if (it && (it.grade | 0) === g) { count++; gold += this.salvageValue(it); } });
    return { grade: g, count, gold, mat: 0 };
  },

  salvageByGrade(gradeIdx) {
    const gd = this.srvItemGuard && this.srvItemGuard(); if (gd) return gd;
    const g = clamp(gradeIdx | 0, 0, 5);
    const bag = (this.inv && this.inv.bag) || [];
    const keep = [], gone = [];
    for (const it of bag) { if (it && (it.grade | 0) === g) gone.push(it); else keep.push(it); }
    if (!gone.length) return { ok:false, count:0, gold:0, mat:0, msg:`${GRADES[g].name} 등급 장비가 가방에 없습니다` };
    let gold = 0;
    for (const it of gone) gold += this.salvageValue(it);
    const mat = 0;   /* single-item salvage also grants gold only — no separate material currency */
    this.inv.bag = keep;
    this.profile.gold += gold;
    this.addDailyProgress('salvage', gone.length);   /* 2026-12-29 일일 미션 ④ — 분해한 개수만큼 */
    this.save();
    return { ok:true, count: gone.length, gold, mat };
  },

  /* ---------------- enhancement ---------------- */
  /* 강화 비용 — 2026-12-28 하드코어 상향: 기본 계수 46 → 920 (×20), +10강 이상 기울기 0.35 → 0.65
     일반 +1 = 920 G · 영웅 +5 = 10,396 G · 영웅 +10 = 34,307 G · 신화 +15 = 209,622 G */
  enhanceCost(item) {
    const lv = (item.enh | 0) + 1;                          /* target level 1..15 */
    const g = clamp(item.grade | 0, 0, 5);
    const gradeMul = 1 + g * 0.42;                         /* 1.00 .. 3.10 */
    const highMul = lv > ENH_SAFE_STEP ? 1 + (lv - ENH_SAFE_STEP) * 0.65 : 1;   /* +10..+15 steeper */
    return Math.max(10, Math.round(920 * lv * gradeMul * highMul));
  },

  /* 2026-12-28 파괴방지석 삭제 · 강화 실패 3분기:
     +1~+3 = 100% 성공 · +4~+15 실패 시 유지 70% · 하락(-1) 20% · 파괴 10% (target >= 4)
     결과: { ok, success, outcome:'success'|'keep'|'down'|'destroy', kept, down, destroyed, cost, target, from? } */
  enhance(item, opts) {
    const gd = this.srvItemGuard && this.srvItemGuard(); if (gd) return gd;
    if (!item) return { ok:false, msg:'강화할 장비가 없습니다' };
    const eloc = this.ownerOf(item.uid);
    if (eloc && eloc.where === 'equipped' && this.isReadOnlyHero(eloc.hero)) return { ok:false, msg:'고용한 캐릭터의 장비는 강화할 수 없습니다 (읽기 전용 · 고용 고정)' };
    if (item.enh >= ENH_MAX) return { ok:false, msg:'최대 강화 단계입니다' };
    const target = item.enh + 1;
    const cost = this.enhanceCost(item);
    const paid = !!(opts && opts.paid);   /* 016 서버 모드: 골드 차감은 서버 rpc_spend_enhance 가 먼저 완료 */
    if (!paid) {
      if (this.profile.gold < cost) return { ok:false, msg:'골드가 부족합니다' };
      this.profile.gold -= cost;
    }
    this.addDailyProgress('enhance', 1);   /* 2026-12-29 일일 미션 ③ 장비 강화 1회 시도 */
    const rate = ENH_RATE[target];
    const success = Math.random() < rate;
    if (success) {
      item.enh = target;
      this.world.stats.enhanced++;
      if (target > (this.world.stats.bestEnh || 0)) this.world.stats.bestEnh = target;
      /* 2026-12-30 전체 채팅 시스템 알림: +12강 이상 강화 성공 */
      if (target >= 12 && typeof Chat !== 'undefined' && Chat && Chat.announceEnhance) {
        try { Chat.announceEnhance(this.nickname(), item.name || '장비', target); } catch (e) {}
      }
      this.save();
      return { ok:true, success:true, outcome:'success', cost, target };
    }
    if (target >= 4) {
      const r = Math.random();
      if (r < ENH_FAIL_KEEP) {
        this.save();
        return { ok:true, success:false, kept:true, outcome:'keep', cost, target };
      }
      if (r < ENH_FAIL_KEEP + ENH_FAIL_DOWN) {
        const from = item.enh | 0;
        item.enh = Math.max(0, from - 1);
        this.save();
        return { ok:true, success:false, down:true, outcome:'down', from, to:item.enh, cost, target };
      }
      const loc = this.ownerOf(item.uid);
      if (loc) {
        if (loc.where === 'equipped') this.inv.equipped[loc.hero][loc.slot] = null;
        else this.inv.bag.splice(loc.index, 1);
      }
      this.save();
      return { ok:true, success:false, destroyed:true, outcome:'destroy', cost, target };
    }
    this.save();
    return { ok:true, success:false, kept:true, outcome:'keep', cost, target };
  },

  /* ---------------- skill tree traits (2026-12-28 대규모 개편) ----------------
     world.skill = { page: 0..2, pages: [ {nodeId: rank}, {}, {} ] }
     · 페이지 3개는 각자 독립된 투자 배분을 저장하고 「적용」된 페이지(page)가 실제 능력치에 반영된다.
     · 총 포인트 = 레벨(= P) + 전설·신화 +15강 도감 보상(+1 P) */
  ensureSkill() {
    const w = this.world; if (!w) return { page:0, pages:[ {}, {}, {} ] };
    let s = w.skill;
    if (!s || typeof s !== 'object' || Array.isArray(s)) s = w.skill = {};
    s.page = clamp(Math.round(Number(s.page) || 0), 0, SKILLTREE_PAGES - 1);
    if (!Array.isArray(s.pages)) s.pages = [];
    for (let i = 0; i < SKILLTREE_PAGES; i++) {
      const src = (s.pages[i] && typeof s.pages[i] === 'object' && !Array.isArray(s.pages[i])) ? s.pages[i] : {};
      const clean = {};
      for (const id in src) {
        const n = SKILL_TREE_NODE[id]; if (!n) continue;
        const r = Math.floor(+src[id] || 0);
        if (r > 0) clean[id] = Math.min(n.max, r);
      }
      s.pages[i] = clean;
    }
    s.pages.length = SKILLTREE_PAGES;
    return s;
  },
  skillActivePage() { return this.ensureSkill().page; },
  skillPage(pageIdx) {
    const s = this.ensureSkill();
    const pi = clamp(pageIdx == null ? s.page : pageIdx | 0, 0, SKILLTREE_PAGES - 1);
    return s.pages[pi];
  },
  /* 구세이브 호환: 기존 특성(world.traits) 투자 포인트는 전부 환불 초기화,
     world.traitPts 가 레벨+도감 보상 총량에 못 미치면 totalTraitPts() - spentInPage 로 정상 보정 */
  migrateSkillTree() {
    const w = this.world; if (!w) return;
    w.traits = {};                       /* 기존 TRAITS 완전 삭제 — 환불 초기화 */
    this.ensureSkill();
    const avail = this.traitAvail();
    if (!(w.traitPts >= avail)) w.traitPts = avail;
    w.traitPts = avail;
    this._traitEffCache = null;
  },
  /* 전설·신화 +15강 도감 보상으로 얻은 영구 특성 포인트 (최대 54 P) */
  codexTraitPts() {
    const c = this.ensureCodex();
    let n = 0;
    for (const k in c.gear) {
      if (!c.gear[k]) continue;
      if (isPlus15RewardEntry(GEAR_CODEX_MAP[k])) n += CODEX_PLUS15_REWARD.traitPts;
    }
    return n;
  },
  codexPlus15Count() {
    const c = this.ensureCodex();
    let n = 0;
    for (const k in c.gear) { if (c.gear[k] && isPlus15RewardEntry(GEAR_CODEX_MAP[k])) n++; }
    return n;
  },
  /* 2026-12-29 다이아 소모처로 구매한 특성 포인트 (300 다이아 = +1 P) */
  gemTraitPts() { return Math.max(0, Math.floor(Number(this.profile && this.profile.gemTraitBought) || 0)); },
  traitTotalPts() {
    const lvl = Math.max(1, Math.round(Number(this.profile && this.profile.level) || 1));
    return lvl + this.codexTraitPts() + this.towerTraitPts() + this.gemTraitPts();
  },
  /* 통합 스킬트리 포인트 (= 특성 포인트): 레벨 + 도감(+15강) + 무한의 탑(10층마다 +1 P) + 다이아 구매(+1 P) */
  skillPoints() { return this.traitTotalPts(); },
  traitSpent(pageIdx) { return skillTreeSpentTotal(this.skillPage(pageIdx)); },
  traitAvail(pageIdx) { return Math.max(0, this.traitTotalPts() - this.traitSpent(pageIdx)); },
  /* 적용된 페이지의 스킬트리 효과(캐시) — heroStats / partyBonus / Battle 에서 사용 */
  traitEffect() {
    if (this._traitEffCache) return this._traitEffCache;
    const eff = skillTreeEffect(this.skillPage(this.skillActivePage()));
    this._traitEffCache = eff;
    return eff;
  },
  skillNodeRank(nodeId, pageIdx) { const p = this.skillPage(pageIdx); return Math.max(0, (p && p[nodeId]) | 0); },
  skillNodeState(nodeId, pageIdx) {
    const n = SKILL_TREE_NODE[nodeId];
    if (!n) return { ok:false, msg:'노드를 찾을 수 없습니다' };
    const map = this.skillPage(pageIdx);
    const spent = skillTreeSpent(map);
    const rank = Math.max(0, Math.min(n.max, map[nodeId] | 0));
    const treeSpent = spent[n.tree];
    const unlocked = skillTreeNodeUnlocked(n.tier, treeSpent);
    const req = skillTreeTierRequirement(n.tier);
    const avail = this.traitAvail(pageIdx);
    const maxed = rank >= n.max;
    const canInvest = unlocked && !maxed && avail > 0;
    const reason = !unlocked ? `${n.treeName} 트리 ${req} P 이상 필요` : (maxed ? '최대 투자 완료' : (avail <= 0 ? '특성 포인트가 부족합니다' : `투자 가능 (+${n.max - rank})`));
    return { node:n, rank, max: n.max, maxed, unlocked, req, treeSpent, avail, spentTotal: skillTreeSpentTotal(map), canInvest, reason };
  },
  skillInvest(nodeId, n, pageIdx) {
    const node = SKILL_TREE_NODE[nodeId];
    if (!node) return { ok:false, msg:'노드를 찾을 수 없습니다' };
    const s = this.ensureSkill();
    const pi = clamp(pageIdx == null ? s.page : pageIdx | 0, 0, SKILLTREE_PAGES - 1);
    const map = s.pages[pi];
    const add = Math.max(1, Math.round(+n || 1));
    const spent = skillTreeSpent(map);
    if (!skillTreeNodeUnlocked(node.tier, spent[node.tree])) return { ok:false, msg:`${node.treeName} 트리 ${skillTreeTierRequirement(node.tier)} P 이상 투자해야 해금됩니다` };
    const cur = map[nodeId] | 0;
    if (cur >= node.max) return { ok:false, msg:'이미 최대 투자한 노드입니다' };
    const avail = this.traitTotalPts() - skillTreeSpentTotal(map);
    if (avail <= 0) return { ok:false, msg:'특성 포인트가 부족합니다' };
    const put = Math.min(add, node.max - cur, avail);
    map[nodeId] = cur + put;
    this._traitEffCache = null;
    if (pi === s.page) this.world.traitPts = this.traitAvail();
    this.save();
    return { ok:true, spent:put, rank:map[nodeId], node, page:pi, msg:`${node.name} +${put} (${map[nodeId]}/${node.max})` };
  },
  skillReset(pageIdx) {
    const s = this.ensureSkill();
    const pi = clamp(pageIdx == null ? s.page : pageIdx | 0, 0, SKILLTREE_PAGES - 1);
    const before = skillTreeSpentTotal(s.pages[pi]);
    s.pages[pi] = {};
    this._traitEffCache = null;
    if (pi === s.page) this.world.traitPts = this.traitAvail();
    this.save();
    return { ok:true, page:pi, refunded:before };
  },
  skillApply(pageIdx) {
    const s = this.ensureSkill();
    const pi = clamp(pageIdx == null ? s.page : pageIdx | 0, 0, SKILLTREE_PAGES - 1);
    s.page = pi;
    this._traitEffCache = null;
    this.world.traitPts = this.traitAvail();
    this.save();
    return { ok:true, page:pi };
  },

  /* primary attributes of hero i = class base/growth + allocated points + equipment random option lines
     2026-12-30: extraAlloc = 스탯 배분 미리보기(draft) 전용 가산치 — profile.alloc 은 절대 바꾸지 않는다 (주인공 slot 0 전용) */
  heroPrimary(i, extraAlloc) {
    const h = this.party && this.party[i];
    if (!h) return zeroAlloc();
    const c = CLASSES[h.cls];
    if (!c) return zeroAlloc();
    const lv = this.heroLvl(i);
    const P = zeroAlloc();
    const mul = h.mul || null;
    for (const k of STAT_KEYS) P[k] = (c.base[k] + c.grow[k] * (lv - 1)) * (mul && mul[k] != null ? mul[k] : 1);
    /* allocatable stat points are applied to the starter hero (slot 0) only */
    /* 고용 스냅샷은 등록 당시 배분 스탯(snapAlloc)으로 고정된다 */
    const al = this.isHiredSnapshotHero(i)
      ? (h.snapAlloc || {})
      : ((i === 0 && this.profile.alloc && this.profile.alloc[0]) || {});
    const extra = (extraAlloc && i === 0 && !this.isHiredSnapshotHero(i)) ? extraAlloc : null;
    for (const k of STAT_KEYS) P[k] += (al[k] || 0) + (extra ? Math.max(0, Math.floor(Number(extra[k]) || 0)) : 0);
    SLOT_KEYS.forEach(sk => {
      const it = this.inv.equipped[i] && this.inv.equipped[i][sk];
      if (it) {
        const b = this.itemBonusSum(it);
        for (const k of STAT_KEYS) P[k] += b[k];
      }
    });
    /* 장비 도감 영구 보너스 — 5대 스탯 */
    const cb = this.codexBonus();
    for (const k of STAT_KEYS) P[k] += cb[k] || 0;
    for (const k of STAT_KEYS) P[k] = Math.max(0, Math.round(P[k]));
    return P;
  },

  /* sum of equipped items' fixed base stats */
  heroGear(i) {
    const out = {}; BASE_KEYS.forEach(k => out[k] = 0);
    SLOT_KEYS.forEach(sk => {
      const it = this.inv.equipped[i] && this.inv.equipped[i][sk];
      if (it) {
        const b = itemBaseStats(it);
        for (const k in b) if (k in out) out[k] += b[k];
      }
    });
    /* 장비 도감 영구 보너스 — 고정 능력치(공/마/방/생/명중/치확/치피/회피/공속) */
    const cb = this.codexBonus();
    for (const k of BASE_KEYS) if (cb[k]) out[k] += cb[k];
    return out;
  },

  /* derived combat stats from the 5 primaries + fixed gear base stats */
  derive(P, G) {
    G = G || {};
    const g = k => G[k] || 0;
    const atk = 4 + P.str * 1.05 + P.dex * 0.25 + P.int * 0.35 + g('atk');
    const matk = 6 + P.int * 1.10 + P.str * 0.10 + P.luk * 0.05 + g('matk');
    const def = 1 + P.vit * 0.42 + P.str * 0.14 + g('def');
    const hp = 100 + P.vit * 6.0 + P.str * 1.2 + g('hp');
    const spd = Math.min(90, 8 + P.dex * 0.085 + g('spd'));
    const crit = Math.min(85, 3 + P.dex * 0.06 + P.luk * 0.12 + g('crit'));
    const critDmg = Math.min(400, 150 + P.str * 0.08 + P.luk * 0.12 + g('critDmg'));
    const acc = Math.min(150, 85 + P.dex * 0.15 + P.luk * 0.05 + g('acc'));
    const dodge = Math.min(40, P.dex * 0.12 + P.luk * 0.03 + g('dodge'));
    const skillPct = Math.min(150, P.int * 0.45);
    const drain = 0; /* 기본 지능 흡혈 제거 — 생명력 흡수는 +15 무기 각성(+10%)과 장비 스킬 '생명 갈취'(6/9/13%)로만 */
    const goldPct = Math.min(80, P.luk * 0.15);
    const dropPct = Math.min(60, P.luk * 0.12);
    /* 2026-12-29 부위별 정체성 — 투구 마법 방어력(mdef, 고정 수치) · 갑옷/반지 피해 감소(dmgReduce %)
       mdef 는 마법 공격(att.magic === true) 방어에 def 와 합산, dmgReduce 는 스킬트리 피감과 합산(v3 상한 DMG_REDUCE_CAP 75%) */
    const mdef = Math.round(g('mdef'));
    const dmgReduce = Math.round(Math.min(DMG_REDUCE_CAP, g('dmgReduce')) * 100) / 100;
    return {
      atk: Math.round(atk), matk: Math.round(matk), def: Math.round(def), hp: Math.round(hp),
      spd: r1(spd), crit: r1(crit), critDmg: r1(critDmg), acc: r1(acc), dodge: r1(dodge),
      mdef: mdef, dmgReduce: dmgReduce,
      skillPct: Math.round(skillPct), drain: r1(drain), goldPct: Math.round(goldPct), dropPct: Math.round(dropPct),
    };
  },

  emptyStats() {
    return Object.assign(zeroAlloc(), { atk:0, matk:0, def:0, hp:0, spd:0, crit:0, critDmg:0, acc:0, dodge:0, skillPct:0, drain:0, goldPct:0, dropPct:0, mdef:0, dmgReduce:0 });
  },

  heroStats(i, extraAlloc) {
    if (!this.party || !this.party[i]) return this.emptyStats();
    const P = this.heroPrimary(i, extraAlloc);
    const s = Object.assign(P, this.derive(P, this.heroGear(i)));
    /* 장비 도감 영구 보너스 — % 계열(스킬 위력 · 골드 획득 · 드랍 행운) */
    const cb = this.codexBonus();
    if (cb.skillPct) s.skillPct = Math.round((s.skillPct + cb.skillPct) * 10) / 10;
    if (cb.goldPct) s.goldPct = Math.round((s.goldPct + cb.goldPct) * 10) / 10;
    if (cb.dropPct) s.dropPct = Math.round((s.dropPct + cb.dropPct) * 10) / 10;
    /* 스킬트리 특성(적용된 페이지) — 공격/방어/치확/치피/공속/XP/행운/피흡/피감/골드·드랍 ×1.30 */
    const te = this.traitEffect();
    if (te.atkPct) s.atk = Math.round(s.atk * (1 + te.atkPct / 100));
    if (te.matkPct) s.matk = Math.round(s.matk * (1 + te.matkPct / 100));
    if (te.defPct) s.def = Math.round(s.def * (1 + te.defPct / 100));
    if (te.hpPct) s.hp = Math.round(s.hp * (1 + te.hpPct / 100));
    if (te.spdPct) s.spd = r1(Math.min(90, s.spd * (1 + te.spdPct / 100)));
    if (te.critAdd) s.crit = r1(Math.min(85, s.crit + te.critAdd));
    if (te.critDmgAdd) s.critDmg = r1(Math.min(400, s.critDmg + te.critDmgAdd));
    if (te.dodgeAdd) s.dodge = r1(Math.min(40, s.dodge + te.dodgeAdd));
    if (te.accAdd) s.acc = r1(Math.min(150, s.acc + te.accAdd));
    if (te.skillPctAdd) s.skillPct = Math.round((s.skillPct + te.skillPctAdd) * 10) / 10;
    if (te.goldPctAdd) s.goldPct = Math.round((s.goldPct + te.goldPctAdd) * 10) / 10;
    if (te.dropPctAdd) s.dropPct = Math.round((s.dropPct + te.dropPctAdd) * 10) / 10;
    if (te.luckPct) s.luk = Math.round((P.luk || 0) * (1 + te.luckPct / 100));
    /* 전투·드랍 계산용 트리 필드 */
    if (te.drain) s.treeDrain = te.drain;
    /* 피해 감소 = 장비(갑옷·반지) 기본 피감 + 스킬트리 피감 합산 (v3 상한 75%) — 예전에는 트리 값이 장비 값을 덮어썼다 */
    if (te.dmgReduce) s.treeDmgReduce = te.dmgReduce;
    s.dmgReduce = Math.round(Math.min(DMG_REDUCE_CAP, (s.dmgReduce || 0) + (te.dmgReduce || 0)) * 100) / 100;
    if (te.shieldPct) { s.shieldPct = te.shieldPct; s.treeShieldPct = te.shieldPct; }
    if (te.cdPct) { s.cdPct = te.cdPct; s.treeCdPct = te.cdPct; }
    if (te.xpPct) { s.xpPct = te.xpPct; s.treeXpPct = te.xpPct; }
    if (te.goldMul && te.goldMul !== 1) { s.goldMul = te.goldMul; s.treeGoldMul = te.goldMul; }
    if (te.dropMul && te.dropMul !== 1) { s.dropMul = te.dropMul; s.treeDropMul = te.dropMul; }
    const aw = this.weaponAwakenDrain(i);
    if (aw) { s.drain = r1(s.drain + aw); s.awakenDrain = aw; }
    const gd = this.gearSkillDrain(i);
    if (gd) { s.drain = r1(s.drain + gd); s.skillDrain = gd; }
    /* 공격형 최종 캡스톤(피흡 10%) — 무기 +15 각성(피흡 10%) · 장비 스킬 '생명 갈취'와 합산 중첩 */
    if (te.drain) s.drain = r1(s.drain + te.drain);
    return s;
  },

  /* weapon +15 각성 → +10% 생명력 흡수 (weapon slot only) */
  weaponAwakenDrain(i) {
    const it = this.inv && this.inv.equipped && this.inv.equipped[i] && this.inv.equipped[i].weapon;
    return (it && (it.enh | 0) >= WEAPON_AWAKEN_ENH) ? WEAPON_AWAKEN_DRAIN : 0;
  },

  /* 장비 스킬 '생명 갈취' (영웅 Lv.1 / 전설 Lv.2 / 신화 Lv.3 → 6 / 9 / 13%) 합계 */
  gearSkillDrain(i) {
    let d = 0;
    const eq = this.inv && this.inv.equipped && this.inv.equipped[i];
    if (!eq) return 0;
    SLOT_KEYS.forEach(k => {
      const it = eq[k];
      if (it && it.skill && it.skill.id === 'drain') d += [6, 9, 13][(it.skill.lv || 1) - 1];
    });
    return d;
  },

  heroPower(s) {
    return Math.round(s.atk * 2.4 + (s.matk || 0) * 2.0 + s.def * 2.0 + s.hp * 0.18 + s.spd * 1.6 + s.crit * 2.2
      + (s.critDmg || 0) * 0.9 + (s.acc || 0) * 1.2 + s.dodge * 2.6 + s.drain * 3.0 + s.skillPct * 1.4
      + s.goldPct * 0.5 + s.dropPct * 0.5
      /* 2026-12-29 신규 스탯 일관성 — 마법 방어력은 방어력과 같은 가중치(×2.0), 피해 감소는 1%당 14 (itemPower의 BASE_STAT_DEFS.dmgReduce.power와 같은 값) */
      + (s.mdef || 0) * 2.0 + (s.dmgReduce || 0) * 14);
  },

  cp() { let p = 0; for (let i = 0; i < 3; i++) if (this.party && this.party[i]) p += this.heroPower(this.heroStats(i)); return p; },

  /* party-wide bonuses from the average of the active heroes' derived stats */
  partyBonus() {
    let goldPct = 0, dropPct = 0, luck = 0, xpPct = 0, n = 0;
    for (let i = 0; i < 3; i++) {
      if (!this.party || !this.party[i]) continue;
      const h = this.heroStats(i); goldPct += h.goldPct; dropPct += h.dropPct; luck += h.luk; xpPct += (h.xpPct || 0); n++;
    }
    const te = this.traitEffect();
    const goldMul = te.goldMul || 1, dropMul = te.dropMul || 1;
    if (!n) return { goldPct:0, dropPct:0, luck:0, xpPct: te.xpPct || 0, goldMul, dropMul };
    return { goldPct: goldPct / n, dropPct: dropPct / n, luck: luck / n, xpPct: xpPct / n, goldMul, dropMul };
  },

  /* preview stats for a hero spec (class + level + mul) with optional items — no allocation / traits */
  specStats(spec, lvl, items) {
    const c = CLASSES[spec && spec.cls]; if (!c) return null;
    const lv = lvl || spec.lvl || 1;
    const P = zeroAlloc();
    const mul = spec.mul || null;
    for (const k of STAT_KEYS) P[k] = (c.base[k] + c.grow[k] * (lv - 1)) * (mul && mul[k] != null ? mul[k] : 1);
    const G = {}; BASE_KEYS.forEach(k => G[k] = 0);
    if (items) SLOT_KEYS.forEach(sk => {
      const it = items[sk]; if (!it) return;
      const bo = this.itemBonusSum(it); for (const k of STAT_KEYS) P[k] += bo[k];
      const bs = itemBaseStats(it); for (const k in bs) if (k in G) G[k] += bs[k];
    });
    for (const k of STAT_KEYS) P[k] = Math.max(0, Math.round(P[k]));
    const s = Object.assign(P, this.derive(P, G));
    const w = items && items.weapon;
    if (w && (w.enh | 0) >= WEAPON_AWAKEN_ENH) { s.drain = r1(s.drain + WEAPON_AWAKEN_DRAIN); s.awakenDrain = WEAPON_AWAKEN_DRAIN; }
    if (items) {
      let gd = 0;
      SLOT_KEYS.forEach(sk => {
        const it = items[sk];
        if (it && it.skill && it.skill.id === 'drain') gd += [6, 9, 13][(it.skill.lv || 1) - 1];
      });
      if (gd) { s.drain = r1(s.drain + gd); s.skillDrain = gd; }
    }
    s.cp = this.heroPower(s);
    s.total = sumPrimary(P);
    return s;
  },

  /* ---------------- manual stat point allocation ---------------- */
  statPts() { return Math.max(0, this.profile.statPts | 0); },
  heroGoldBought(i) { return (this.profile.goldStatBought && this.profile.goldStatBought[i]) || 0; },
  /* next gold-purchase price for hero i: 1st 1,000 G, then ×1.2 every purchase (max 100 purchases) */
  statBuyCost(heroIdx) { return statBuyCost(this.heroGoldBought(heroIdx)); },

  addStat(heroIdx, key, n) {
    if (this.isReadOnlyHero(heroIdx)) return { ok:false, msg:'고용한 캐릭터는 스탯을 변경할 수 없습니다 (읽기 전용 · 고용 고정)' };
    if ((heroIdx | 0) !== 0) return { ok:false, msg:'고용 용병은 스탯 포인트를 배분할 수 없습니다' };
    if (!STAT_DEFS[key] || !this.profile.alloc[heroIdx]) return { ok:false, msg:'알 수 없는 스탯입니다' };
    if (!this.party || !this.party[heroIdx]) return { ok:false, msg:'빈 슬롯입니다' };
    const pts = this.statPts();
    const spend = Math.min(Math.max(1, n | 0), pts);
    if (spend <= 0) return { ok:false, msg:'남은 스탯 포인트가 없습니다' };
    this.profile.alloc[heroIdx][key] = (this.profile.alloc[heroIdx][key] || 0) + spend;
    this.profile.statPts = pts - spend;
    this.save();
    return { ok:true, spent: spend };
  },

  /* ---------- 2026-12-30 스탯 배분 draft: 미리보기 계산 + 일괄 반영(확인) ---------- */
  /* 실제 profile/alloc·statPts·저장은 건드리지 않고 draft(스탯별 임시 증가량)를 임시 적용한 능력치를 계산한다 */
  statDraftPreview(heroIdx, draft) {
    if (!this.party || !this.party[heroIdx]) return null;
    const clean = {}; let total = 0;
    for (const k of STAT_KEYS) { const v = Math.max(0, Math.floor(Number(draft && draft[k]) || 0)); clean[k] = v; total += v; }
    const base = this.heroStats(heroIdx);
    const next = total > 0 ? this.heroStats(heroIdx, clean) : base;
    return { total, draft: clean, base, next, cpBase: this.heroPower(base), cpNext: this.heroPower(next) };
  },
  /* [확인] 버튼 전용 — draft 전체를 한 번에 alloc 에 반영하고 한 번만 저장한다 */
  applyStatDraft(heroIdx, draft) {
    if (this.isReadOnlyHero(heroIdx)) return { ok:false, msg:'고용한 캐릭터는 스탯을 변경할 수 없습니다 (읽기 전용 · 고용 고정)' };
    if ((heroIdx | 0) !== 0) return { ok:false, msg:'고용 용병은 스탯 포인트를 배분할 수 없습니다' };
    if (!this.profile || !this.profile.alloc || !this.profile.alloc[heroIdx]) return { ok:false, msg:'영웅 정보를 찾을 수 없습니다' };
    if (!this.party || !this.party[heroIdx]) return { ok:false, msg:'빈 슬롯입니다' };
    const pts = this.statPts();
    const take = {}; let total = 0;
    for (const k of STAT_KEYS) { const n = Math.max(0, Math.floor(Number(draft && draft[k]) || 0)); take[k] = n; total += n; }
    if (total <= 0) return { ok:false, msg:'배분할 스탯이 없습니다' };
    if (total > pts) return { ok:false, msg:'남은 스탯 포인트가 부족합니다' };
    for (const k of STAT_KEYS) if (take[k] > 0) this.profile.alloc[heroIdx][k] = (this.profile.alloc[heroIdx][k] || 0) + take[k];
    this.profile.statPts = pts - total;
    this.save();
    return { ok:true, spent: total, statPts: this.statPts(), alloc: Object.assign({}, this.profile.alloc[heroIdx]) };
  },

  /* reset refunds every point allocated to this hero (level-up AND gold-bought points stay in the pool).
     goldStatBought is NOT reset — prices keep escalating per hero.
     2026-12-28: 최초 1회 무료, 이후 회당 1,000,000 G. */
  statResetCost() {
    if (!this.profile) return 0;
    const used = Math.max(0, this.profile.statResets | 0);
    return used < STAT_RESET_FREE_TIMES ? 0 : STAT_RESET_COST;
  },
  resetStats(heroIdx) {
    if (this.isReadOnlyHero(heroIdx)) return { ok:false, msg:'고용한 캐릭터는 스탯을 초기화할 수 없습니다 (읽기 전용 · 고용 고정)' };
    if ((heroIdx | 0) !== 0) return { ok:false, msg:'고용 용병은 스탯을 초기화할 수 없습니다' };
    const al = this.profile.alloc[heroIdx];
    if (!al) return { ok:false, msg:'초기화할 스탯이 없습니다' };
    let sum = 0;
    for (const k of STAT_KEYS) sum += al[k] || 0;
    if (sum <= 0) return { ok:false, msg:'초기화할 스탯이 없습니다' };
    const cost = this.statResetCost();
    const gold = Math.floor(+(this.profile.gold || 0));
    if (cost > 0 && gold < cost) return { ok:false, code:'gold', cost, msg:`골드가 부족합니다 (필요: ${fmtUnit(cost)} G)` };
    if (cost > 0) this.profile.gold = gold - cost;
    for (const k of STAT_KEYS) al[k] = 0;
    this.profile.statPts = this.statPts() + sum;
    this.profile.statResets = Math.max(0, this.profile.statResets | 0) + 1;
    this.save();
    return { ok:true, refunded: sum, cost };
  },

  /* 2026-12-31 015: n개 합계 비용 — bought번째부터 n개분 누진 가격(×1.2) 합. 상한 초과 시 Infinity */
  statBuyCostN(heroIdx, n) {
    n = Math.floor(Number(n) || 0);
    if (n <= 0) return 0;
    const bought = this.heroGoldBought(heroIdx);
    if (bought + n > STAT_BUY_MAX) return Infinity;
    let sum = 0;
    for (let k = 0; k < n; k++) {
      const c = statBuyCost(bought + k);
      if (!isFinite(c)) return Infinity;
      sum += c;
    }
    return sum;
  },
  /* 보유 골드와 남은 구매 한도(100회) 안에서 최대로 구매 가능한 개수 (0이면 불가) */
  statBuyMaxN(heroIdx) {
    const bought = this.heroGoldBought(heroIdx);
    const cap = Math.max(0, STAT_BUY_MAX - bought);
    if (!this.profile) return 0;
    const gold = Number(this.profile.gold) || 0;
    let sum = 0, n = 0;
    while (n < cap) {
      const c = statBuyCost(bought + n);
      if (!isFinite(c) || sum + c > gold) break;
      sum += c; n++;
    }
    return n;
  },
  /* buy n stat points with gold for hero i: 1,000 G → 1,200 G → 1,440 G → 1,728 G … up to 100 purchases (누진 합계 · 전액 검증 후 일괄 적용) */
  buyStatPoints(heroIdx, n) {
    if (this.isReadOnlyHero(heroIdx)) return { ok:false, msg:'고용한 캐릭터는 스탯 포인트를 구매할 수 없습니다 (읽기 전용 · 고용 고정)' };
    if ((heroIdx | 0) !== 0) return { ok:false, msg:'고용 용병은 스탯 포인트를 구매할 수 없습니다' };
    if (!this.profile.alloc[heroIdx]) return { ok:false, msg:'영웅 정보를 찾을 수 없습니다' };
    if (!this.party || !this.party[heroIdx]) return { ok:false, msg:'빈 슬롯입니다' };
    n = Math.floor(Number(n) || 0);
    if (n < 1) return { ok:false, msg:'구매 수량이 올바르지 않습니다' };
    const bought = this.heroGoldBought(heroIdx);
    if (bought >= STAT_BUY_MAX) return { ok:false, msg:`최대 ${STAT_BUY_MAX}회 구매 완료` };
    if (bought + n > STAT_BUY_MAX) return { ok:false, msg:`최대 ${STAT_BUY_MAX}회까지 구매할 수 있습니다 (남은 ${STAT_BUY_MAX - bought}회)` };
    const cost = this.statBuyCostN(heroIdx, n);
    if (!isFinite(cost) || cost <= 0) return { ok:false, msg:`최대 ${STAT_BUY_MAX}회 구매 완료` };
    const gold = Number(this.profile.gold) || 0;
    if (gold < cost) return { ok:false, msg:`골드가 부족합니다 · 필요 ${fmtUnit(cost)} G` };
    this.profile.gold = gold - cost;
    if (!Array.isArray(this.profile.goldStatBought)) this.profile.goldStatBought = [0, 0, 0];
    this.profile.goldStatBought[heroIdx] = bought + n;
    this.profile.statPts = this.statPts() + n;
    this.save();
    return { ok:true, cost, n, bought: bought + n, costNext: statBuyCost(bought + n) };
  },
  /* buy +1 stat point with gold for hero i (기존 1개 구매 경로 유지) */
  buyStatPoint(heroIdx) { return this.buyStatPoints(heroIdx, 1); }, 

  /* ---------- 2026-12-29 다이아 소모처: 스탯 +1P = 200 다이아 (주인공 전용 · profile.gemStatBought 기록) ---------- */
  gemStatBoughtCount() { return Math.max(0, Math.floor(Number(this.profile && this.profile.gemStatBought) || 0)); },
  gemTraitBoughtCount() { return Math.max(0, Math.floor(Number(this.profile && this.profile.gemTraitBought) || 0)); },
  buyStatPointWithGems() {
    if (!this.profile) return { ok:false, msg:'저장된 데이터가 없습니다' };
    if (!this.party || !this.party[0]) return { ok:false, msg:'영웅 정보를 찾을 수 없습니다' };
    if (this.isReadOnlyHero && this.isReadOnlyHero(0)) return { ok:false, msg:'고용한 캐릭터는 스탯 포인트를 구매할 수 없습니다 (읽기 전용)' };
    const cost = GEM_STAT_COST;
    const gems = Math.max(0, Math.floor(Number(this.profile.gems) || 0));
    if (gems < cost) return { ok:false, code:'gem', cost, gems, msg:`다이아가 부족합니다 · 필요 ${cost} 다이아` };
    this.profile.gems = gems - cost;
    this.profile.gemStatBought = this.gemStatBoughtCount() + 1;
    this.profile.statPts = this.statPts() + 1;
    this.save();
    return { ok:true, cost, gems:this.profile.gems, statPts:this.statPts(), bought:this.profile.gemStatBought };
  },
  /* 특성 +1P = 300 다이아 (profile.gemTraitBought 기록 · traitTotalPts()/skillPoints() 에 즉시 합산) */
  buyTraitPointWithGems() {
    if (!this.profile) return { ok:false, msg:'저장된 데이터가 없습니다' };
    const cost = GEM_TRAIT_COST;
    const gems = Math.max(0, Math.floor(Number(this.profile.gems) || 0));
    if (gems < cost) return { ok:false, code:'gem', cost, gems, msg:`다이아가 부족합니다 · 필요 ${cost} 다이아` };
    this.profile.gems = gems - cost;
    this.profile.gemTraitBought = this.gemTraitBoughtCount() + 1;
    this._traitEffCache = null;
    if (this.world) this.world.traitPts = this.traitAvail();
    this.save();
    return { ok:true, cost, gems:this.profile.gems, total:this.traitTotalPts(), avail:this.traitAvail(), bought:this.profile.gemTraitBought };
  },

  /* 2026-12-28 hardcore curve: 55·level^3.4 — 60 first clears → Lv.11, Lv.45 ≈ 14.6k clears (~16 days @ 24h auto 900 runs/day) */
  xpNeed(level) { return Math.round(55 * Math.pow(level, 3.4)); },

  gainXp(n, target) {
    /* 2026-12-30 수정(사용자 지적: "메인캐릭터는 경험치가 올라야지 ... 고용된 캐릭터들이 렙업하면 안된다는거야"):
       · 거래소 고용 스냅샷(다른 유저 캐릭터)이 파티에 있어도 주인공(본캐 profile) 경험치는 100% 정상 적립·레벨업한다.
       · 고용 스냅샷은 레벨·스탯·장비가 고정(읽기 전용)이라 대상 지정 시에도 어떤 경험치도 적립되지 않는다(즉시 return). */
    if (target && (target.isHiredSnapshot || target.origin === 'hired_player')) return 0;
    n = Math.max(0, Math.round(+n || 0));
    if (n <= 0) return 0;
    this.profile.xp += n;
    let ups = 0;
    while (this.profile.xp >= this.xpNeed(this.profile.level) && this.profile.level < MAX_LEVEL) {
      this.profile.xp -= this.xpNeed(this.profile.level);
      this.profile.level++;
      ups++;
      this.profile.gems += 3;
      this.profile.statPts = (this.profile.statPts || 0) + STAT_PTS_PER_LEVEL;   // +1 stat point per level
    }
    /* 특성 포인트 = 레벨(2026-12-28) — 레벨업으로 늘어난 총량을 사용 가능 포인트에 반영 */
    if (ups > 0) this.world.traitPts = this.traitAvail();
    return ups;
  },

  /* ---------------- (legacy) traits — 스킬트리로 대체 (2026-12-28) ---------------- */

  /* ---------------- daily rewarded-ad shop (2026-12-25: 골드 구매 상품 전면 삭제) ---------------- */
  /* local-date daily book { date:'YYYY-MM-DD', gold:0, gear:0, stat:0, gem:0 } — 날짜가 바뀌면 자동 0으로 초기화 */
  ensureAdShop() {
    if (!this.profile) return { date: localDateKey(), gold: 0, gear: 0, stat: 0, gem: 0 };
    const today = localDateKey();
    let cur = this.profile.adShop;
    if (!cur || typeof cur !== 'object' || cur.date !== today) {
      cur = { date: today, gold: 0, gear: 0, stat: 0, gem: 0 };
      this.profile.adShop = cur;
      return cur;
    }
    AD_SHOP.forEach(s => { cur[s.id] = clamp(Math.floor(+cur[s.id] || 0), 0, s.daily); });
    return cur;
  },
  adShopUsed(id) { const s = this.ensureAdShop(); return s[id] | 0; },
  adShopRemaining(id) {
    const def = AD_SHOP_MAP[id]; if (!def) return 0;
    return Math.max(0, def.daily - this.adShopUsed(id));
  },
  /* 진행도 기준 스테이지: 최고 클리어 스테이지 → 클리어 기록이 없으면 선택 스테이지 */
  progressStage() {
    const d = this.diff();
    const hc = this.highestClearedStage(d);
    if (hc >= 0) return clamp(hc, 0, STAGES.length - 1);
    return clamp((this.world && this.world.selectedStage) || 0, 0, STAGES.length - 1);
  },
  /* 광고 골드 보상: 레벨·진행도·난이도 배율에 따라 증가 (최소 15,000 G)
     2026-12-28 상향: Lv.15 · 노멀 1-10 = 100,500 G (하루 5회 502,500 G)
     · Lv.1 1-1 15,000 G · Lv.30 하드 3-1 574,000 G · Lv.45 지옥 1-1 3,465,000 G */
  adGoldReward() {
    const lvl = Math.max(1, this.profile.level | 0);
    const dm = DIFFICULTIES[this.diff()] || DIFFICULTIES[0];
    return Math.max(15000, Math.round((lvl * 5500 + this.progressStage() * 2000) * (dm.goldMul || 1)));
  },
  /* 광고 시작 전 검사 — 실패하면 광고를 보여주지 않고 횟수도 차감하지 않는다 */
  adShopPrecheck(id) {
    const def = AD_SHOP_MAP[id];
    if (!def) return { ok:false, msg:'상품이 없습니다' };
    if (this.adShopRemaining(id) <= 0) return { ok:false, msg:`오늘 ${def.name} 횟수를 모두 사용했습니다` };
    if (id === 'gear' && this.inv.bag.length >= this.bagMax()) {
      return { ok:false, msg:`가방이 가득 찼습니다 (${this.inv.bag.length}/${this.bagMax()}) — 가방을 비운 뒤 시도하세요` };
    }
    return { ok:true };
  },
  /* 광고 시청 완료 → 보상 지급 + 일일 횟수 1 차감 + 저장 */
  adShopComplete(id) {
    const pre = this.adShopPrecheck(id);
    if (!pre.ok) return pre;
    const def = AD_SHOP_MAP[id] || {};
    const book = this.ensureAdShop();
    const out = { ok:true, id };
    if (id === 'gold') {
      out.gold = this.adGoldReward();
      this.profile.gold += out.gold;
    } else if (id === 'gear') {
      /* 017: 웹 데모 광고 장비 지급 = 0 — 광고 장비는 서버 SSV(rpc_grant_ad_reward source='ad')로만 지급된다 */
      return { ok:false, code:'SERVER_ONLY', msg:'광고 장비는 서버 지급(SSV)으로만 지급됩니다 (미연결 데모에서는 지급 0)' };
    } else if (id === 'stat') {
      this.profile.statPts = (this.profile.statPts || 0) + 1;
      out.statPts = 1;
    } else if (id === 'gem') {
      /* 2026-12-30 다이아 보급 — 1회 10 다이아 · 하루 10회(최대 100 다이아) */
      const gain = Math.max(1, Math.floor(Number(def.gem) || 10));
      this.profile.gems = Math.max(0, Math.floor(Number(this.profile.gems) || 0)) + gain;
      out.gems = gain;
    }
    book[id] = (book[id] | 0) + 1;
    this.save();
    return out;
  },

  /* =========================================================
     MERCENARY HIRE HALL (고용소)
     ========================================================= */
  ensureTavern(force) {
    const w = this.world; if (!w) return null;
    const lvl = this.profile.level;
    if (force || !w.tavern || w.tavern.lvl !== lvl || !Array.isArray(w.tavern.list) || w.tavern.list.length === 0) {
      w.tavern = { lvl, list: this.rollTavern(lvl) };
      this.save();
    }
    return w.tavern;
  },

  rollTavern(lvl) {
    const classes = shuffle(CLASS_KEYS.slice());
    const names = shuffle(NPC_NAMES.slice());
    const weights = MERC_TIERS.map(t => t.weight);
    const list = [];
    for (let i = 0; i < 5; i++) {
      const cls = classes[i % classes.length];
      /* guarantee at least one modest (일반) mercenary in every list so the first hire is always possible */
      const tier = i === 0 ? 0 : weightedPickWeights(weights);
      const T = MERC_TIERS[tier];
      const mul = {};
      for (const k of STAT_KEYS) mul[k] = Math.round(T.base * (1 + (Math.random() * T.jitter * 2 - T.jitter)) * 1000) / 1000;
      const name = names[i % names.length];
      const title = pick(T.titles);
      list.push({ id: 'npc' + (++this.world.tavernSeq), cls, name, title, tier, lvl, mul, price: mercPrice(cls, lvl, mul) });
    }
    list.sort((a, b) => a.price - b.price);
    return list;
  },

  tavernRefreshCost() { return 50 + 45 * this.profile.level; },

  refreshTavern() {
    const cost = this.tavernRefreshCost();
    if (this.profile.gold < cost) return { ok:false, msg:`골드가 부족합니다 · 필요 ${fmt(cost)} G` };
    this.profile.gold -= cost;
    this.world.tavern = { lvl: this.profile.level, list: this.rollTavern(this.profile.level) };
    this.save();
    return { ok:true, cost };
  },

  /* can this slot be vacated? (gear must fit in the bag — nothing is ever lost) */
  canClearSlot(slotIdx) {
    const h = this.party && this.party[slotIdx];
    if (!h) return { ok:true, gearCount:0 };
    /* 고용 스냅샷: 스냅샷 장비는 주인에게 반환(가방으로 가지 않는다) → 가방 공간 불필요 */
    if (this.isReadOnlyHero(slotIdx)) return { ok:true, gearCount:0, snapshot:true };
    const eq = this.inv.equipped[slotIdx] || {};
    const n = SLOT_KEYS.filter(k => eq[k]).length;
    const free = this.bagMax() - this.inv.bag.length;
    if (n > free) return { ok:false, msg:`가방 공간 부족 — 장비 ${n}개를 옮길 칸이 없습니다 (빈 칸 ${free}개)` };
    return { ok:true, gearCount:n };
  },

  /* vacate slot: refund allocated points, move gear to bag, clear slot (caller checks canClearSlot first) */
  vacateSlot(slotIdx) {
    const h = this.party[slotIdx]; if (!h) return;
    const ro = this.isReadOnlyHero(slotIdx);
    const al = this.profile.alloc[slotIdx] || zeroAlloc();
    let sum = 0; for (const k of STAT_KEYS) { sum += al[k] || 0; al[k] = 0; }
    if (sum > 0) this.profile.statPts = (this.profile.statPts || 0) + sum;
    this.profile.alloc[slotIdx] = al;
    const eq = this.inv.equipped[slotIdx] || {};
    /* 고용 스냅샷의 장비는 읽기 전용 스냅샷이므로 가방에 넣지 않고 그대로 회수한다 */
    if (!ro) SLOT_KEYS.forEach(k => { const it = eq[k]; if (it) { it.isNew = false; this.inv.bag.push(it); eq[k] = null; } });
    this.inv.equipped[slotIdx] = emptyEquip();
    this.party[slotIdx] = null;
  },

  hireMerc(candId, slotIdx) {
    slotIdx = slotIdx | 0;
    if (slotIdx !== 1 && slotIdx !== 2) return { ok:false, msg:'주인공 슬롯은 교체할 수 없습니다' };
    const tv = this.ensureTavern();
    const ci = tv.list.findIndex(c => c.id === candId);
    if (ci < 0) return { ok:false, msg:'이미 고용되었거나 없는 용병입니다' };
    const cand = tv.list[ci];
    if (this.profile.gold < cand.price) return { ok:false, msg:`골드가 부족합니다 · 필요 ${fmt(cand.price)} G` };
    const chk = this.canClearSlot(slotIdx);
    if (!chk.ok) return chk;
    this.profile.gold -= cand.price;
    this.vacateSlot(slotIdx);
    this.party[slotIdx] = { cls:cand.cls, name:cand.name, title:cand.title, origin:'npc', lvl:cand.lvl, mul:cand.mul, tier:cand.tier };
    tv.list.splice(ci, 1);
    this.save();
    return { ok:true, price:cand.price, name:cand.name, slot:slotIdx, cls:cand.cls };
  },

  /* 용병 계약 해지 — starter hero (slot 0) is never dismissible; equipped gear returns to the bag (blocked with a clear message if the bag cannot hold it) */
  dismissMerc(idx) {
    idx = idx | 0;
    if (idx !== 1 && idx !== 2) return { ok:false, msg:'주인공은 계약 해지할 수 없습니다' };
    const h = this.party && this.party[idx]; if (!h) return { ok:false, msg:'해지할 용병이 없습니다' };
    const chk = this.canClearSlot(idx);
    if (!chk.ok) return chk;
    const name = h.name;
    const gear = chk.gearCount || 0;
    this.vacateSlot(idx);
    this.save();
    return { ok:true, name, gear };
  },

  dismissHero(slotIdx) { return this.dismissMerc(slotIdx); },

  /* ---- 2026-12-28: 거래소 고용 용병 24시간 사용 제한 · 자동 해제 ----
     슬롯 1·2 의 고용 스냅샷 중 hireExpiresAt(고용 시각 + 24시간)이 지난 용병을 자동으로 내보낸다.
     · 스냅샷 장비는 원주인에게 반환(가방 유입 없이 회수) — vacateSlot 의 읽기 전용 처리 그대로
     · 만료된 용병은 _hireExpiredQueue 에 쌓아 UI 가 토스트로 알리고 화면을 갱신한다 */
  expireHiredSnapshots(now) {
    if (!this.party) return [];
    const t = now == null ? Date.now() : now;
    const removed = [];
    for (let i = 1; i < 3; i++) {
      const h = this.party[i];
      if (!h || !this.isHiredSnapshotHero(i)) continue;
      const exp = Number(h.hireExpiresAt || 0);
      if (!(exp > 0) || t < exp) continue;
      const nm = h.name || '용병';
      this.vacateSlot(i);
      removed.push({ slot: i, name: nm, listingId: h.hiredListingId || null });
    }
    if (removed.length) {
      this._hireExpiredQueue = (this._hireExpiredQueue || []).concat(removed);
      try { this.save(true); } catch (e) {}   /* preserveActive: 오프라인 하트비트를 건드리지 않는다 */
    }
    return removed;
  },

  /* =========================================================
     PLAYER EXCHANGE (거래소 · mock other-player listings)
     ========================================================= */
  exchangePrice(hero, lvl, total, items) {
    const c = CLASSES[hero.cls]; if (!c) return 0;
    let baseTotal = 0;
    for (const k of STAT_KEYS) baseTotal += c.base[k] + c.grow[k] * (lvl - 1);
    let gw = 0, enh = 0;
    SLOT_KEYS.forEach(k => {
      const it = items && items[k];
      if (it) { gw += (EX_GEAR_WEIGHT[clamp(it.grade | 0, 0, 5)] || 0); enh += it.enh || 0; }
    });
    const gearF = 1 + gw * EX_PRICE.gearW + enh * EX_PRICE.gearE;
    const raw = EX_PRICE.C * Math.pow(lvl, EX_PRICE.lvlExp) * Math.pow(Math.max(1, total) / EX_PRICE.statNorm, EX_PRICE.statExp) * gearF;
    return prettyGold(Math.max(500, raw));
  },

  /* ---- 2026-12-30 거래소 AI 샘플 매물 정리 ----------------
     유저가 직접 등록한 매물(mine: 메인 캐릭터 매물 main:true · 가방 장비 매물 item)만 남긴다.
     · listings / gearListings = 템플릿 기반 AI 샘플 매물(용병 7 · 장비 12) → 전부 제거
     · mine 안의 템플릿(tpl) 기반 · 비유저(NPC/trade·!main) 캐릭터 매물 → 제거
     반환값 = 제거한 건수 */
  cleanExchangeAiListings() {
    const w = this.world; const ex = w && w.exchange;
    if (!ex || typeof ex !== 'object' || Array.isArray(ex)) return 0;
    /* v1.1.0 서버 모드: listings/gearListings/mine 은 실서버 실유저 매물 캐시 — server:true 만 유지하고
       구세이브의 AI 샘플/템플릿 잔재만 제거한다 (refresh 가 서버 응답으로 곧 덮어쓴다) */
    if (this.exServerMode && this.exServerMode()) {
      const keepSrv = (l) => !!(l && l.server);
      const before = (Array.isArray(ex.listings) ? ex.listings.length : 0) + (Array.isArray(ex.gearListings) ? ex.gearListings.length : 0) + (Array.isArray(ex.mine) ? ex.mine.length : 0);
      if (Array.isArray(ex.listings)) ex.listings = ex.listings.filter(keepSrv);
      if (Array.isArray(ex.gearListings)) ex.gearListings = ex.gearListings.filter(keepSrv);
      if (Array.isArray(ex.mine)) ex.mine = ex.mine.filter(keepSrv);
      return Math.max(0, before - ((ex.listings ? ex.listings.length : 0) + (ex.gearListings ? ex.gearListings.length : 0) + (ex.mine ? ex.mine.length : 0)));
    }
    let removed = 0;
    if (Array.isArray(ex.listings) && ex.listings.length) { removed += ex.listings.length; ex.listings = []; }
    if (Array.isArray(ex.gearListings) && ex.gearListings.length) { removed += ex.gearListings.length; ex.gearListings = []; }
    if (Array.isArray(ex.mine) && ex.mine.length) {
      const keep = ex.mine.filter(l => {
        if (!l || typeof l !== 'object') { removed++; return false; }
        if (l.tpl != null) { removed++; return false; }                 /* 템플릿 기반 AI 매물 */
        if (this.exListingKind(l) === 'hero') {
          if (this.isMainListing(l)) return true;                      /* 유저 메인 캐릭터 매물 */
          const h = l.hero || {};
          if (h.origin === 'trade' || h.origin === 'npc') { removed++; return false; }
          removed++; return false;                                     /* !l.main — 유저가 등록한 매물이 아님 */
        }
        if (!l.item) { removed++; return false; }
        return true;                                                   /* 유저 등록 장비 매물 */
      });
      if (keep.length !== ex.mine.length) ex.mine = keep;
    }
    return removed;
  },

  /* ---- 2026-12-28 등록 3일 만료 정리 ----------------
     · AI 샘플 매물(용병·장비 시뮬레이션)은 2026-12-30 전면 삭제 — 만료돼도 다시 채우지 않는다
     · 내 메인 캐릭터 매물: now >= expiresAt → status 'expired' 자동 전환 · hero.listed 해제
     · 이미 누적된 미수령 고용비(unclaimedGold)는 만료·취소 후에도 보존된다 */
  refreshExchangeListings(now) {
    const w = this.world; if (!w || !w.exchange || typeof w.exchange !== 'object') return { expired: [], refreshed: [], changed: false, hiresExpired: [] };
    const ex = w.exchange; const t = now == null ? Date.now() : now;
    /* 24시간 고용 만료 자동 해제 */
    const hiresExpired = this.expireHiredSnapshots(t);
    const expired = [], refreshed = []; let changed = false;
    /* 2026-12-30 구세이브에 남은 AI 샘플 매물 자동 정리 (heartbeat 미변경 — 호출부가 save(true)) */
    if (this.cleanExchangeAiListings() > 0) changed = true;
    if (!Array.isArray(ex.listings)) { ex.listings = []; changed = true; }
    if (!Array.isArray(ex.mine)) { ex.mine = []; changed = true; }
    if (!Array.isArray(ex.gearListings)) { ex.gearListings = []; changed = true; }
    ex.mine.forEach(l => {
      if (!l) return;
      if (!l.kind) { l.kind = l.item ? 'gear' : 'hero'; changed = true; }
      if (!l.sellerName) { l.sellerName = this.nickname(); changed = true; }
      if (l.hero && !l.hero.seller) { l.hero.seller = l.sellerName; changed = true; }
      if (this.exListingKind(l) === 'hero' && this.isMainListing(l)) {
        if (!(l.hireCount >= 0)) { l.hireCount = 0; changed = true; }
        if (!(l.totalEarned >= 0)) { l.totalEarned = 0; changed = true; }
        if (!(l.hireFeeTotal >= 0)) { l.hireFeeTotal = 0; changed = true; }   /* 2026-12-28: 누적 수령 수수료 10% (구세이브 0) */
        if (!(l.unclaimedGold >= 0)) { l.unclaimedGold = 0; changed = true; }
        if (!(Number(l.createdAt) > 0)) { l.createdAt = Number(l.listedAt) > 0 ? Number(l.listedAt) : t; changed = true; }
        if (!(Number(l.expiresAt) > 0)) { l.expiresAt = Number(l.createdAt) + EX_HERO_DURATION_MS; changed = true; }
        if (!l.status) { l.status = 'active'; changed = true; }
        /* 2026-12-30 메인 캐릭터 매물 이름 = 등록 당시 닉네임 — 구세이브 스냅샷에 직업명이 저장돼 있으면 닉네임으로 보정한다 */
        if (this.hasNickname()) {
          const nick = this.nickname();
          if (l.sellerName !== nick) { l.sellerName = nick; changed = true; }
          if (l.hero && l.hero.seller !== nick) { l.hero.seller = nick; changed = true; }
          if (l.hero && l.hero.nickname !== nick) { l.hero.nickname = nick; changed = true; }
          if (l.hero && l.hero.name !== nick) { l.hero.name = nick; changed = true; }
        }
        if (l.status === 'active' && t >= Number(l.expiresAt)) {
          l.status = 'expired'; l.expiredAt = t; expired.push(l); changed = true;
        }
      }
    });
    /* 파티[0].listed 플래그는 활성 매물과 항상 일치시킨다 */
    if (this.party && this.party[0]) {
      const ml = ex.mine.find(l => this.isMainListing(l) && (l.status || 'active') === 'active') || null;
      const wantListed = !!ml, wantId = ml ? ml.id : undefined;
      if (!!this.party[0].listed !== wantListed || (this.party[0].listingId || undefined) !== wantId) {
        if (ml) { this.party[0].listed = true; this.party[0].listingId = ml.id; }
        else { this.party[0].listed = false; delete this.party[0].listingId; }
        changed = true;
      }
    }
    return { expired, refreshed, changed, hiresExpired };
  },

  ensureExchange() {
    const w = this.world; if (!w) return { listings: [], mine: [], gearListings: [] };
    this.expireHiredSnapshots();
    if (!w.exchange || typeof w.exchange !== 'object' || Array.isArray(w.exchange)) {
      /* 2026-12-30: AI 샘플 매물 템플릿 자동 채움 삭제 — 빈 거래소로 시작 (유저 등록 매물만 거래) */
      w.exchange = { listings: [], gearListings: [], mine: [] };
      try { this.save(true); } catch (e) {}
    }
    const ex = w.exchange;
    if (!Array.isArray(ex.listings)) ex.listings = [];
    if (!Array.isArray(ex.gearListings)) ex.gearListings = [];
    if (!Array.isArray(ex.mine)) ex.mine = [];
    if (!(ex.gearSeq >= 1)) ex.gearSeq = 1;
    /* 2026-12-30 AI 샘플 매물(용병 7·장비 12) 전면 삭제 — 구세이브에 남은 AI/템플릿 매물 자동 정리 (save(true) → heartbeat 미변경) */
    const cleaned = this.cleanExchangeAiListings();
    /* 만료(3일) 정리 + 구세이브 호환 필드 보충 */
    const ch = this.refreshExchangeListings();
    if (cleaned > 0 || ch.changed) { try { this.save(true); } catch (e) {} }
    return ex;
  },

  /* 거래소 내 매물 종류: 'hero'(캐릭터) | 'gear'(장비) — 필드가 없던 예전 매물도 안전하게 판별 */
  exListingKind(l) { return (l && (l.kind || (l.item ? 'gear' : 'hero'))) || 'hero'; },
  /* 2027-01-02 019: 내 활성 장비 매물 수 — 계정당 최대 EX_GEAR_LIST_MAX(20)개 (최종 판정은 서버 rpc_list_gear) */
  exMyActiveGearCount() {
    const ex = (this.world && this.world.exchange) || {};
    return (ex.mine || []).filter(l => l && this.exListingKind(l) === 'gear' && (l.status || 'active') === 'active').length;
  },
  exGearListCapMsg(n) {
    return `거래소 장비 등록은 계정당 최대 ${EX_GEAR_LIST_MAX}개까지입니다 (현재 ${n}/${EX_GEAR_LIST_MAX}) — 내 거래에서 기존 매물을 취소한 뒤 다시 등록해 주세요`;
  },
  /* 메인 캐릭터 매물 여부 (예전 NPC 용병 매물은 hero.origin 이 npc/trade 이므로 false) */
  isMainListing(l) {
    if (!l || this.exListingKind(l) !== 'hero') return false;
    return !!(l.main || (l.hero && l.hero.origin === 'main'));
  },
  mainListing() {
    const ex = this.world && this.world.exchange;
    if (!ex || !Array.isArray(ex.mine)) return null;
    /* 활성 매물만 — 만료(expired)·취소(cancelled) 매물은 고용 대상이 아니다 */
    return ex.mine.find(l => this.isMainListing(l) && (l.status || 'active') === 'active') || null;
  },
  isMainListed() { return !!this.mainListing(); },
  /* 매물 표시용 이름 */
  listingName(l) {
    if (!l) return '';
    if (this.exListingKind(l) === 'gear') return l.item ? this.displayName(l.item) : '장비';
    const h = l.hero || {};
    /* 2026-12-30 메인 캐릭터 매물 이름 = 등록 당시 닉네임 (없는 구 데이터만 sellerName → hero.name 순 폴백) */
    if (this.isMainListing(l)) return h.nickname || l.sellerName || l.seller || h.name || '캐릭터';
    return h.name || h.nickname || '캐릭터';
  },
  listingLabel(l) {
    if (!l) return '매물';
    if (this.exListingKind(l) === 'gear') return '장비';
    return this.isMainListing(l) ? '메인 캐릭터' : '용병';
  },
  /* 직접 입력 가격 검증: 100 ~ 99,999,999 G 정수만 허용 (엔진에서도 엄격히 막는다) */
  exPriceCheck(price) {
    const n = Number(price);
    if (!isFinite(n) || !Number.isInteger(n)) return { ok:false, msg:`가격은 ${fmt(EX_LIST_MIN)} ~ ${fmt(EX_LIST_MAX)} G 정수로 입력하세요` };
    if (n < EX_LIST_MIN) return { ok:false, msg:`최소 ${fmt(EX_LIST_MIN)} G부터 등록할 수 있습니다` };
    if (n > EX_LIST_MAX) return { ok:false, msg:`최대 ${fmt(EX_LIST_MAX)} G까지 등록할 수 있습니다` };
    return { ok:true, price:n };
  },
  /* 장비 시세(권장가 기준): 기존 거래소 가격식(EX_PRICE)을 아이템 전투력에 적용 */
  gearMarketValue(item) {
    if (!item) return 0;
    const pw = Math.max(1, this.itemPower(item));
    const raw = EX_PRICE.C * 0.5 * Math.pow(pw / EX_PRICE.statNorm, EX_PRICE.statExp);
    return prettyGold(Math.max(1000, raw));
  },

  /* ---- 2026-12-28 무한 고용 (hire) — 매물은 active 그대로 유지, 기간 내 무제한 고용 ----
     · 고용자는 등록가(고용비)를 지불하고 스냅샷 용병을 슬롯 1·2에 편성한다
     · 스냅샷 용병은 origin='hired_player' · isHiredSnapshot=true → 읽기 전용(장비·스탯·강화 불가)
     · 스냅샷 레벨·장비는 고용 시점 고정이며 경험치는 어디에도 적립되지 않는다
     · 본인 매물은 고용 불가, 같은 매물을 이미 고용 중이면 중복 차단, 만료 매물 차단 */
  /* 2026-12-29 거래소 Google 로그인 게이트 이중 방어 — 서버 모드 게스트는 상태 변경 불가 */
  exGuestLocked() { return (typeof isGuestBlocked === 'function') && isGuestBlocked(); },
  exGuestLockedResult() { return { ok:false, reason:'LOGIN_REQUIRED', msg:'거래소는 Google 로그인 후 이용할 수 있습니다' }; },

  /* =========================================================
     2026-12-31 012 — C-02: 서버 응답 res.gold 로 로컬 골드를 무턱대고 덮어쓰지 않는다
     · 정상(직전 sync 성공)에는 서버 잔액 == 로컬 + 예상 변동 → 서버 값 그대로 채택 (정확히 차감/반영)
     · 서버가 예상보다 크면(서버 수익·우편 등) 서버 값 채택
     · 서버가 예상보다 작으면(sync 실패·캡 상태) 로컬은 예상 변동만 반영 — 수만 G 증발 방지
     ========================================================= */
  adoptServerGold(resGold, expectedDelta) {
    /* 2027-01-02 016 서버 정본: 응답의 서버 잔고를 그대로 채택한다 (클라이언트 로컬 값이 더 크다고 유지하지 않는다) */
    const g = Math.floor(Number(resGold));
    if (!isFinite(g) || g < 0) return false;
    this.profile.gold = g;
    this._srvBalSeq = (this._srvBalSeq || 0) + 1;
    this._srvGoldAt = Date.now();
    return true;
  },
  /* 016: 응답에 gold_after/gems_after 가 있으면 그 값을, 없으면 gold/gems(잔고) 를 서버 정본으로 채택 */
  applyServerWallet(r) {
    if (!r || typeof r !== 'object' || !this.profile) return;
    const hasAfter = (r.gold_after != null || r.gems_after != null);
    if (hasAfter) {
      if (r.gold_after != null) this.adoptServerGold(r.gold_after);
      if (r.gems_after != null) this.profile.gems = Math.max(0, Math.floor(Number(r.gems_after) || 0));
    } else {
      if (r.gold != null) this.adoptServerGold(r.gold);
      if (r.gems != null) this.profile.gems = Math.max(0, Math.floor(Number(r.gems) || 0));
    }
  },

  /* =========================================================
     2026-12-31 012 — 캐릭터 등록 취소 3시간 재등록 쿨타임 (클라이언트 표시용)
     · 기준: exServerRefresh 가 ex.hidden 필터 전 서버 원본 myHeroRows 에서 계산한 ex.heroCancelCooldownUntil
     · 시계: 서버 Date 헤더 오프셋(ex.serverClockOffsetMs) 보정 → 폰 시계를 바꿔도 표시 시간이 맞다
     · 최종 차단은 서버 rpc_list_main_hero (EC429) — 클라 상태를 지워도 서버가 거절
     ========================================================= */
  heroServerNow(now) {
    const ex = this.ensureExchange();
    return (now == null ? Date.now() : Number(now)) + (Number(ex.serverClockOffsetMs) || 0);
  },
  fmtCancelCooldown(remainMs) {
    /* 2026-12-31 012: 남은 시간은 분 단위 내림 — 취소 직후 "2시간 59분 후" 처럼 표시 */
    const ms = Math.max(0, Number(remainMs) || 0);
    if (ms < 60000) return '1분 미만';
    const min = Math.floor(ms / 60000), h = Math.floor(min / 60), m = min % 60;
    return h > 0 ? (h + '시간' + (m > 0 ? ' ' + m + '분' : '')) : (m + '분');
  },
  heroCancelCooldown(now) {
    const ex = this.ensureExchange();
    const until = Math.max(0, Math.floor(Number(ex.heroCancelCooldownUntil) || 0));
    if (!(until > 0)) return null;
    const remainMs = until - this.heroServerNow(now);
    if (remainMs <= 0) return null;
    return { until, remainMs, remainSec: Math.ceil(remainMs / 1000), remainTxt: this.fmtCancelCooldown(remainMs) };
  },
  /* 서버 EC429 응답 → 남은 시간(remaining_sec detail)으로 쿨타임 상태 갱신 */
  _setCancelCooldownFromError(err) {
    try {
      if (!err) return 0;
      let sec = 0;
      if (err.details) {
        let d = err.details;
        if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { d = null; } }
        if (d && d.remaining_sec != null) sec = Number(d.remaining_sec) || 0;
      }
      if (!(sec > 0)) {
        const msg = String(err.message || '');
        const mh = msg.match(/(\d+)\s*시간/); const mm = msg.match(/(\d+)\s*분/);
        if (mh) sec += (Number(mh[1]) || 0) * 3600;
        else if (mm) sec += (Number(mm[1]) || 0) * 60;
        if (!mh && !mm) sec = 60;
      }
      if (sec > 0) {
        const ex = this.ensureExchange();
        /* +1.5초 여유: 서버 메시지 "2시간 30분" 이 클라이언트 분 내림 표시에서도 그대로 유지 (서버가 최종 차단자) */
        ex.heroCancelCooldownUntil = this.heroServerNow() + sec * 1000 + 1500;
        try { this.save(); } catch (e) {}
        return sec;
      }
    } catch (e) {}
    return 0;
  },

  /* =========================================================
     2027-01-02 016 — 골드 · 전투 · 던전 · 탑 · 퀘스트 · 오프라인 보상 서버 정본(Server-Authoritative)
     · rpc_sync_earned_gold(로컬 골드를 서버에 신고하던 문)는 완전히 제거했다 — 클라이언트가 p_target_gold 를
       서버로 보내는 코드는 0건이다.
     · 서버 모드에서 골드·다이아·경험치·레벨·클리어·던전·퀘스트·출석은 전부 서버 RPC 응답(profiles.gold 등)만
       로컬에 반영한다. localStorage/F12 로 숫자를 고쳐도 서버 잔고는 바뀌지 않고, 다음 응답·하트비트·재접속
       (srvBootstrap)에서 서버 실잔고로 즉시 덮어써진다.
     · 로컬 모드(config 없음 · 피클 미니앱 · 오프라인)는 기존 로컬 게임 로직을 그대로 쓴다.
     ========================================================= */
  _srvBackend() {
    const B = (typeof window !== 'undefined') ? window.EclipseBackend : null;
    return (B && typeof B.call === 'function') ? B : null;
  },
  _slotArg(extra) { return Object.assign({ p_slot: Math.max(0, Math.min(SLOT_COUNT - 1, this.activeSlot | 0)) }, extra || {}); },
  async srvCall(name, args) {
    const B = this._srvBackend();
    if (!B) return { ok:false, error:{ code:'NOCLIENT', message:'서버 연결을 찾을 수 없습니다' } };
    try {
      const r = await B.call(name, args || {});
      return (r && typeof r === 'object') ? r : { ok:false, error:{ code:'BADRESP', message:'서버 응답이 올바르지 않습니다' } };
    } catch (e) {
      return { ok:false, error:{ code:'NETWORK', message:(e && e.message) || '서버 연결 오류' } };
    }
  },
  _srvErr(r, fallback) {
    const e = (r && r.error) || {};
    return { ok:false, code: e.code || (r && r.code) || 'FAILED', msg: e.message || (r && r.msg) || fallback || '처리하지 못했습니다' };
  },

  /* ---------- 016 서버 상태 반영 ---------- */
  _applyAuthQuests(q) {
    if (!q || typeof q !== 'object' || !this.profile) return;
    ['daily','weekly','monthly'].forEach(kind => {
      const src = q[kind]; if (!src || typeof src !== 'object') return;
      const keyField = kind === 'daily' ? 'date' : (kind === 'weekly' ? 'week' : 'month');
      const progress = {}; const claimed = {}; let bonusClaimed = false;
      const srcP = (src.progress && typeof src.progress === 'object') ? src.progress : {};
      for (const k in srcP) progress[k] = Math.max(0, Math.floor(Number(srcP[k]) || 0));
      const srcC = (src.claimed && typeof src.claimed === 'object') ? src.claimed : {};
      for (const k in srcC) { if (k === 'bonus') bonusClaimed = !!srcC[k]; else if (srcC[k]) claimed[k] = true; }
      this.profile[kind] = { [keyField]: String(src.key || ''), progress, claimed, bonusClaimed };
    });
  },
  _applyMainQuest(mq) {
    if (!mq || typeof mq !== 'object' || !this.profile) return;
    const counts = {}, claimed = {};
    if (mq.counts && typeof mq.counts === 'object') for (const k in mq.counts) counts[k] = Math.max(0, Math.floor(Number(mq.counts[k]) || 0));
    if (mq.claimed && typeof mq.claimed === 'object') for (const k in mq.claimed) if (mq.claimed[k]) claimed[k] = true;
    this.profile.mainQuestCounts = counts; this.profile.mainQuestClaimed = claimed;
  },
  _applyAuthDungeons(d) {
    if (!d || typeof d !== 'object' || !this.world) return;
    if (this.profile && d.tower && d.tower.max_floor != null) this.profile.towerMaxFloor = clamp(Math.floor(Number(d.tower.max_floor) || 0), 0, DUNGEON_MAX_FLOOR);
    const ds = this.ensureDungeons(); if (!ds) return;
    DUNGEON_KEYS.forEach(key => {
      const src = d[key]; if (!src) return;
      ds[key].maxFloor = clamp(Math.floor(Number(src.max_floor) || 0), 0, DUNGEON_MAX_FLOOR);
      ds[key].claimed50 = !!src.claimed50;
    });
    if (this.profile && ds.tower) this.profile.towerMaxFloor = ds.tower.maxFloor;
  },
  _applyAuthDungeonDaily(daily) {
    if (!daily || typeof daily !== 'object' || !this.world) return;
    DUNGEON_KEYS.forEach(key => {
      const src = daily[key]; if (!src) return;
      const td = this.ensureDungeonDaily(key); if (!td) return;
      td.date = String(src.day || td.date);
      td.used = clamp(Math.floor(Number(src.used) || 0), 0, 7);
      td.extraBought = clamp(Math.floor(Number(src.extra_bought != null ? src.extra_bought : src.gold_extra) || 0), 0, DUNGEON_GOLD_EXTRA_MAX);
      td.adBought = clamp(Math.floor(Number(src.ad_extra) || 0), 0, DUNGEON_AD_EXTRA_MAX);
    });
  },
  applyAuthState(st) {
    if (!st || typeof st !== 'object' || !this.profile) return false;
    const p = this.profile, w = this.world || (this.world = this.blank().world);
    this._srvBalSeq = (this._srvBalSeq || 0) + 1; this._srvGoldAt = Date.now();
    if (st.gold != null) p.gold = Math.max(0, Math.floor(Number(st.gold) || 0));
    if (st.gems != null) p.gems = Math.max(0, Math.floor(Number(st.gems) || 0));
    if (st.level != null) p.level = clamp(Math.floor(Number(st.level) || 1), 1, MAX_LEVEL);
    if (st.xp != null) p.xp = Math.max(0, Math.floor(Number(st.xp) || 0));
    if (st.stat_points != null) p.statPts = Math.max(0, Math.floor(Number(st.stat_points) || 0));
    if (st.bag_expansions != null) p.bagExpansions = clamp(Math.floor(Number(st.bag_expansions) || 0), 0, BAG_EXPAND_MAX);
    if (st.gold_stat_bought != null) p.goldStatBought = [Math.max(0, Math.floor(Number(st.gold_stat_bought) || 0)), 0, 0];
    if (st.stat_resets != null) p.statResets = Math.max(0, Math.floor(Number(st.stat_resets) || 0));
    if (st.tower_claimed != null) p.towerClaimed = clamp(Math.floor(Number(st.tower_claimed) || 0), 0, TOWER_TRAIT_MAX);
    if (st.gem_stat_bought != null) p.gemStatBought = Math.max(0, Math.floor(Number(st.gem_stat_bought) || 0));
    if (st.gem_trait_bought != null) p.gemTraitBought = Math.max(0, Math.floor(Number(st.gem_trait_bought) || 0));
    if (Array.isArray(st.cleared_stages)) {
      w.cleared = st.cleared_stages.map(v => clamp(Math.floor(Number(v) || 0), 0, STAGES.length - 1)).filter((v, i, a) => a.indexOf(v) === i).sort((a, b) => a - b);
      w.stats = w.stats || {}; w.stats.stagesCleared = w.cleared.length;
    }
    if (Array.isArray(st.diff_cleared) && st.diff_cleared.length === 3) {
      w.diffCleared = st.diff_cleared.map(v => clamp(Math.floor(Number(v) || 0), -1, STAGES.length - 1));
      const maxN = (w.cleared && w.cleared.length) ? Math.max.apply(null, w.cleared) : -1;
      if (maxN > w.diffCleared[0]) w.diffCleared[0] = maxN;
    }
    if (st.diff_max != null) {
      let dm = clamp(Math.floor(Number(st.diff_max) || 0), 0, DIFFICULTIES.length - 1);
      if (w.diffCleared && w.diffCleared[0] >= 59) dm = Math.max(dm, 1);
      if (w.diffCleared && w.diffCleared[1] >= 59) dm = Math.max(dm, 2);
      w.diffMax = dm; w.diff = clamp(Math.round(Number(w.diff) || 0), 0, dm);
    }
    if (st.attendance && typeof st.attendance === 'object') {
      p.attendance = { lastDate: String(st.attendance.last_day || ''), cycle: clamp(Math.floor(Number(st.attendance.cycle) || 0), 0, 6), total: Math.max(0, Math.floor(Number(st.attendance.total) || 0)) };
    }
    this._applyAuthQuests(st.quests);
    this._applyMainQuest(st.main_quest);
    if (st.dungeons && typeof st.dungeons === 'object') this._applyAuthDungeons(st.dungeons);
    if (st.dungeon_daily && typeof st.dungeon_daily === 'object') this._applyAuthDungeonDaily(st.dungeon_daily);
    if (st.tutorial_claimed != null) w.tutorialRewarded = !!st.tutorial_claimed;
    if (Array.isArray(st.items)) this.applyServerItems(st.items);
    this._srvAuthAt = Date.now();
    try { this._traitEffCache = null; } catch (e) {}
    return true;
  },
  _localQuestPayload() {
    const out = {};
    try { this.ensureDaily(); this.ensureWeekly(); this.ensureMonthly(); } catch (e) {}
    const grab = (kind, keyField) => {
      const d = this.profile[kind]; if (!d) return null;
      return { key: d[keyField] || '', progress: d.progress || {}, claimed: Object.assign({}, d.claimed || {}, d.bonusClaimed ? { bonus: true } : {}) };
    };
    out.daily = grab('daily', 'date'); out.weekly = grab('weekly', 'week'); out.monthly = grab('monthly', 'month');
    return out;
  },
  srvAuthPayload() {
    const p = this.profile, w = this.world || {};
    const payload = {
      level: p.level | 0, xp: Math.max(0, Math.floor(Number(p.xp) || 0)), stat_points: Math.max(0, p.statPts | 0),
      gems: Math.max(0, Math.floor(Number(p.gems) || 0)), bag_expansions: this.bagExpandCount(),
      gold_stat_bought: this.heroGoldBought(0), stat_resets: Math.max(0, p.statResets | 0),
      tower_claimed: this.towerClaimedCount(), tutorial_claimed: !!(w.tutorialRewarded),
      gem_stat_bought: this.gemStatBoughtCount(), gem_trait_bought: this.gemTraitBoughtCount(),
      cleared: Array.isArray(w.cleared) ? w.cleared.slice(0, 60) : [],
      diff_cleared: Array.isArray(w.diffCleared) ? w.diffCleared.slice(0, 3) : [-1, -1, -1],
      diff_max: w.diffMax | 0,
      attendance: p.attendance ? { last_day: p.attendance.lastDate || '', cycle: p.attendance.cycle | 0, total: p.attendance.total | 0 } : null,
      main_counts: p.mainQuestCounts || {}, main_claimed: p.mainQuestClaimed || {},
      quests: this._localQuestPayload(), dungeons: {}
    };
    DUNGEON_KEYS.forEach(key => {
      const d = this.dungeonState(key);
      payload.dungeons[key] = { max_floor: this.dungeonMaxFloor(key), claimed50: !!(d && d.claimed50), clears: 0 };
    });
    return payload;
  },
  /* 로그인·슬롯 진입 직후 1회 — (기존 유저 1회성 이관) → 서버 상태로 로컬 덮어쓰기 */
  async srvBootstrap() {
    if (typeof this.exServerMode !== 'function' || !this.exServerMode() || !this.hasSave || !this.profile) return { ok:false, skipped:true };
    const out = { ok:true, migrated:false, already:false, newUser:false };
    const mig = await this.srvCall('rpc_auth_v1_migrate', this._slotArg({ p_state: this.srvAuthPayload() }));
    if (mig && mig.ok) { out.migrated = !!mig.migrated; out.already = !!mig.already; out.newUser = !!mig.new_user; }
    let st = await this.srvCall('rpc_auth_v1_state', this._slotArg());
    if (st && st.ok) {
      /* 017: 기존 유저 1회성 장비 이관 — 서버 items 스냅샷을 덮어쓰기 전에 로컬 가방을 보낸다 */
      if (st.items_migrated === false) {
        const im = await this.srvCall('rpc_items_migrate', this._slotArg({ p_items: this.srvItemsPayload() }));
        if (im && im.ok && Array.isArray(im.items)) { st.items = im.items; out.itemsMigrated = !!im.migrated; out.itemsAlready = !!im.already; out.itemsNewUser = !!im.new_user; }
        else { delete st.items; out.itemMigrateError = (im && im.error) || null; }
      }
      this.applyAuthState(st); out.state = st; try { this.save(true); } catch (e) {}
    }
    else { out.ok = false; out.error = (st && st.error) || null; }
    /* 020 — 서버 파생 스탯·보너스 검증용 빌드(alloc·특성) 동기화 + 시즌 정산 확인(오픈+7일 후 우편 자동 지급) */
    try { this.serverSyncBuild(true); } catch (e) {}
    try { this.serverPvpSettle(); } catch (e) {}
    return out;
  },
  async srvRefreshState() {
    if (typeof this.exServerMode !== 'function' || !this.exServerMode() || !this.profile) return { ok:false, skipped:true };
    const st = await this.srvCall('rpc_auth_v1_state', this._slotArg());
    if (st && st.ok) { this.applyAuthState(st); try { this.save(true); } catch (e) {} return { ok:true, state: st }; }
    return { ok:false, error: st && st.error };
  },
  /* 60초 하트비트 — 서버 last_seen_at 갱신 + 서버 잔고로 로컬 덮어쓰기(F12 변조 방어) */
  async srvHeartbeat() {
    if (typeof this.exServerMode !== 'function' || !this.exServerMode() || !this.profile) return { ok:false, skipped:true };
    if (this._offlinePending) return { ok:false, skipped:true, reason:'OFFLINE_PENDING' };
    const seq = this._srvBalSeq || 0;
    const r = await this.srvCall('rpc_heartbeat', {});
    if (r && r.ok && (this._srvBalSeq || 0) === seq && !this._offlinePending) {
      if (r.gold != null) this.profile.gold = Math.max(0, Math.floor(Number(r.gold) || 0));
      if (r.gems != null) this.profile.gems = Math.max(0, Math.floor(Number(r.gems) || 0));
      this._srvGoldAt = Date.now();
      /* 017: 60초 하트비트마다 서버 items 스냅샷으로 가방·장착 미러를 덮어쓴다 (F12 장비 변조 복원) */
      try {
        const st = await this.srvCall('rpc_auth_v1_state', this._slotArg());
        if (st && st.ok && (this._srvBalSeq || 0) === seq && !this._offlinePending) this.applyAuthState(st);
      } catch (e) {}
      try { if (typeof HUD !== 'undefined' && HUD && typeof HUD.sync === 'function') HUD.sync(); } catch (e) {}
      try { this.save(true); } catch (e) {}
    }
    return r || { ok:false };
  },

  /* ---------- 016 서버 정본 행동 RPC ---------- */
  async serverClaimAttendance() {
    const r = await this.srvCall('rpc_claim_attendance', this._slotArg());
    if (!r || !r.ok) return this._srvErr(r, '출석 보상을 받을 수 없습니다');
    this.applyServerWallet(r);
    const a = this.ensureAttendance();
    a.lastDate = String(r.today || kstDateKey()); a.cycle = clamp(Number(r.cycle_after) || 0, 0, 6); a.total = Math.max(0, Number(r.total) || 0);
    try { this.save(true); } catch (e) {}
    return { ok:true, day: Number(r.day) || 1, gold: Number(r.gold) || 0, gems: Number(r.gems) || 0, cycleAfter: a.cycle, total: a.total };
  },
  async serverClaimQuestMission(kind, id) {
    const r = await this.srvCall('rpc_claim_quest', this._slotArg({ p_kind: String(kind), p_mission: String(id) }));
    if (!r || !r.ok) return this._srvErr(r, '퀘스트 보상을 받을 수 없습니다');
    this.applyServerWallet(r);
    if (r.quests) this._applyAuthQuests(r.quests);
    try { this.save(true); } catch (e) {}
    return { ok:true, kind, id, mission: String(id), gold: Number(r.gold) || 0, gems: Number(r.gems) || 0 };
  },
  async serverClaimQuestBonus(kind) {
    const r = await this.srvCall('rpc_claim_quest', this._slotArg({ p_kind: String(kind), p_mission: 'bonus' }));
    if (!r || !r.ok) return this._srvErr(r, '보너스 상자를 열 수 없습니다');
    this.applyServerWallet(r);
    if (r.quests) this._applyAuthQuests(r.quests);
    try { this.save(true); } catch (e) {}
    return { ok:true, kind, gold: Number(r.gold) || 0, gems: Number(r.gems) || 0 };
  },
  async serverClaimMainQuest(id) {
    const r = await this.srvCall('rpc_claim_main_quest', this._slotArg({ p_code: String(id) }));
    if (!r || !r.ok) return this._srvErr(r, '메인 퀘스트 보상을 받을 수 없습니다');
    this.applyServerWallet(r);
    if (r.main_quest) this._applyMainQuest(r.main_quest);
    try { this.save(true); } catch (e) {}
    return { ok:true, kind:'main', id:String(id), gold: Number(r.gold) || 0, gems: Number(r.gems) || 0 };
  },
  async serverClaimTutorial() {
    const r = await this.srvCall('rpc_claim_tutorial', this._slotArg());
    if (!r || !r.ok) {
      if (r && r.error && r.error.code === 'EC409' && this.world) { this.world.tutorialRewarded = true; try { this.save(true); } catch (e) {} }
      return this._srvErr(r, '튜토리얼 보상을 받을 수 없습니다');
    }
    this.applyServerWallet(r);
    if (this.world) this.world.tutorialRewarded = true;
    try { this.save(true); } catch (e) {}
    return { ok:true, gold: Number(r.gold) || 0, gems: Number(r.gems) || 0 };
  },
  async serverBuyStatPoints(heroIdx, n) {
    if ((heroIdx | 0) !== 0) return { ok:false, msg:'고용 용병은 스탯 포인트를 구매할 수 없습니다' };
    const r = await this.srvCall('rpc_buy_stat_points', this._slotArg({ p_n: Math.floor(Number(n) || 0) }));
    if (!r || !r.ok) return this._srvErr(r, '골드를 확인하세요');
    this.applyServerWallet(r);
    if (!Array.isArray(this.profile.goldStatBought)) this.profile.goldStatBought = [0, 0, 0];
    this.profile.goldStatBought[0] = Number(r.bought) || 0;
    this.profile.statPts = Math.max(0, Number(r.stat_points) || 0);
    try { this.save(true); } catch (e) {}
    return { ok:true, cost: Number(r.cost) || 0, n: Number(r.n) || 0, bought: Number(r.bought) || 0, costNext: statBuyCost(Number(r.bought) || 0) };
  },
  async serverExpandBag() {
    const r = await this.srvCall('rpc_expand_bag', this._slotArg());
    if (!r || !r.ok) return this._srvErr(r, '가방을 확장할 수 없습니다');
    this.applyServerWallet(r);
    const step = Number(r.step) || 0;
    this.profile.bagExpansions = clamp(step, 0, BAG_EXPAND_MAX);
    try { this.save(true); } catch (e) {}
    return { ok:true, step, cost: Number(r.cost) || 0, from: BAG_BASE + (step - 1) * BAG_STEP, to: BAG_BASE + step * BAG_STEP, bagMax: Number(r.bag_max) || this.bagMax(), gold: this.profile.gold };
  },
  async serverResetStats(heroIdx) {
    if ((heroIdx | 0) !== 0) return { ok:false, msg:'고용 용병은 스탯을 초기화할 수 없습니다' };
    const al = this.profile.alloc && this.profile.alloc[0];
    if (!al) return { ok:false, msg:'초기화할 스탯이 없습니다' };
    let sum = 0; for (const k of STAT_KEYS) sum += al[k] || 0;
    if (sum <= 0) return { ok:false, msg:'초기화할 스탯이 없습니다' };
    const r = await this.srvCall('rpc_reset_stats', this._slotArg());
    if (!r || !r.ok) return this._srvErr(r, '초기화할 수 없습니다');
    this.applyServerWallet(r);
    for (const k of STAT_KEYS) al[k] = 0;
    this.profile.statPts = this.statPts() + sum;
    this.profile.statResets = Math.max(0, Number(r.stat_resets) || 0);
    try { this.save(true); } catch (e) {}
    return { ok:true, refunded: sum, cost: Number(r.cost) || 0 };
  },
  async serverRefreshTavern() {
    const r = await this.srvCall('rpc_refresh_tavern', this._slotArg());
    if (!r || !r.ok) return this._srvErr(r, '목록을 갱신할 수 없습니다');
    this.applyServerWallet(r);
    this.world.tavern = { lvl: this.profile.level, list: this.rollTavern(this.profile.level) };
    try { this.save(); } catch (e) {}
    return { ok:true, cost: Number(r.cost) || 0 };
  },
  async serverHireMerc(candId, slotIdx) {
    slotIdx = slotIdx | 0;
    if (slotIdx !== 1 && slotIdx !== 2) return { ok:false, msg:'주인공 슬롯은 교체할 수 없습니다' };
    const tv = this.ensureTavern();
    const ci = tv.list.findIndex(c => c.id === candId);
    if (ci < 0) return { ok:false, msg:'이미 고용되었거나 없는 용병입니다' };
    const cand = tv.list[ci];
    const chk = this.canClearSlot(slotIdx);
    if (!chk.ok) return chk;
    const r = await this.srvCall('rpc_hire_mercenary', this._slotArg({ p_price: Math.round(Number(cand.price) || 0) }));
    if (!r || !r.ok) return this._srvErr(r, '골드가 부족합니다 · 필요 ' + fmt(cand.price) + ' G');
    this.applyServerWallet(r);
    this.vacateSlot(slotIdx);
    this.party[slotIdx] = { cls:cand.cls, name:cand.name, title:cand.title, origin:'npc', lvl:cand.lvl, mul:cand.mul, tier:cand.tier };
    tv.list.splice(ci, 1);
    try { this.save(); } catch (e) {}
    return { ok:true, price: cand.price, name: cand.name, slot: slotIdx, cls: cand.cls };
  },
  /* =========================================================
     2027-01-02 017 — 아이템 서버 정본 (items 미러)
     · 장비는 서버 public.items 행이 유일한 정본이다. 클라의 inv.bag / inv.equipped 는 서버 스냅샷(json)의 미러.
     · 생성·이동·분해·강화·리롤·거래소 전부 RPC 응답의 items 스냅샷으로만 반영한다.
     · 로컬 아이템 객체: uid(숫자·UI용) + sid(서버 uuid·RPC 식별자).
     ========================================================= */
  _srvItemUid(sid) {
    if (!this._uidBySid || typeof this._uidBySid !== 'object') this._uidBySid = {};
    let u = this._uidBySid[sid];
    if (!u) { u = (this.inv && this.inv.uid) ? this.inv.uid++ : (Object.keys(this._uidBySid).length + 1); this._uidBySid[sid] = u; }
    return u;
  },
  mapServerItem(raw) {
    if (!raw || !raw.id) return null;
    const g = clamp(raw.grade | 0, 0, 5), G = GRADES[g] || GRADES[0];
    const baseKey = String(raw.baseKey || '');
    return {
      uid: this._srvItemUid(raw.id), sid: raw.id, serverId: raw.id,
      slot: raw.slot, baseKey, grade: g, ilvl: Math.max(1, raw.ilvl | 0), enh: Math.max(0, raw.enh | 0),
      identified: true,
      bonus: Array.isArray(raw.bonus) ? raw.bonus.map(b => ({ k: b.k, v: Number(b.v) || 0 })) : [],
      skill: (raw.skill && raw.skill.id) ? { id: raw.skill.id, lv: raw.skill.lv | 0 } : null,
      name: G.prefix + ' ' + baseKey, isNew: false,
      equipSlot: (raw.equipSlot == null) ? null : (raw.equipSlot | 0), equipKey: raw.equipKey || null,
      listed: !!raw.listed, source: raw.source || null
    };
  },
  /* 서버 items 스냅샷 → inv.bag / inv.equipped 미러 (고용 스냅샷 영웅의 복사 장비는 보존) */
  applyServerItems(list) {
    if (!Array.isArray(list) || !this.inv) return false;
    const prevNew = {};
    const markNew = (it) => { if (it && it.sid && it.isNew) prevNew[it.sid] = 1; };
    (this.inv.bag || []).forEach(markNew);
    for (let i = 0; i < 3; i++) SLOT_KEYS.forEach(k => markNew(this.inv.equipped && this.inv.equipped[i] && this.inv.equipped[i][k]));
    const eq = [emptyEquip(), emptyEquip(), emptyEquip()];
    for (let i = 0; i < 3; i++) if (this.isHiredSnapshotHero(i)) eq[i] = this.inv.equipped[i] || emptyEquip();
    const bag = [];
    list.forEach(raw => {
      const it = this.mapServerItem(raw); if (!it) return;
      if (prevNew[it.sid]) it.isNew = true;
      if (it.listed) return;   /* 거래소 등록 중 장비는 가방이 아니라 매물 목록에만 보인다 */
      if (it.equipSlot != null && it.equipKey && SLOT_KEYS.indexOf(it.equipKey) >= 0) eq[it.equipSlot][it.equipKey] = it;
      else bag.push(it);
    });
    this.inv.equipped = eq;
    this.inv.bag = bag;
    try { this._traitEffCache = null; } catch (e) {}
    return true;
  },
  /* 로컬(미이관) 아이템 → rpc_items_migrate 화이트리스트 payload (서버 장비 sid 가 있는 것 · 고용 복사본은 제외) */
  srvItemsPayload() {
    const out = [];
    const push = (it, es, ek) => {
      if (!it || it.sid || String(it.uid).indexOf('srvmail:') === 0) return;
      out.push({ slot: it.slot, baseKey: it.baseKey, grade: it.grade | 0, enh: it.enh | 0, ilvl: it.ilvl | 0,
        bonus: (it.bonus || []).map(b => ({ k: b.k, v: b.v })), skill: it.skill || null,
        equipSlot: es, equipKey: ek });
    };
    (this.inv.bag || []).forEach(it => push(it, null, null));
    for (let i = 0; i < 3; i++) {
      if (this.isHiredSnapshotHero(i)) continue;
      SLOT_KEYS.forEach(k => { const it = this.inv.equipped[i] && this.inv.equipped[i][k]; if (it) push(it, i, k); });
    }
    return out;
  },
  /* 서버 드랍 배열 → 화면 표시용 로컬 아이템 (id 있는 것 = 실제 지급 · id null = 가방 만석으로 놓침) */
  applyServerDrops(drops) {
    const items = []; let lost = 0;
    (Array.isArray(drops) ? drops : []).forEach((d, idx) => {
      if (!d || !d.slot) return;
      const g = clamp(d.grade | 0, 0, 5), G = GRADES[g] || GRADES[0];
      const sid = d.id || null;
      let uid;
      if (sid) { uid = this._srvItemUid(sid); const owned = this.findItem(uid); if (owned) { owned.isNew = true; items.push(owned); return; } }
      else { uid = -(idx + 1); lost++; }   /* 음수 uid = 놓친 드랍 표시용 (서버 행 없음) */
      items.push({ uid, sid, slot: d.slot, baseKey: String(d.baseKey || ''), grade: g, ilvl: Math.max(1, d.ilvl | 0), enh: Math.max(0, d.enh | 0),
        identified: true, bonus: Array.isArray(d.bonus) ? d.bonus : [], skill: d.skill || null, name: G.prefix + ' ' + String(d.baseKey || ''),
        isNew: true, _lostFull: !sid });
    });
    return { items, lost };
  },
  /* 017: 서버 모드에서 로컬 아이템 변조/생성 경로를 막는다 */
  srvItemGuard() {
    return (this.exServerMode && this.exServerMode()) ? { ok:false, code:'SERVER_ONLY', msg:'서버 정본 모드에서는 서버 RPC 응답으로만 장비가 변경됩니다' } : null;
  },
  /* 017 서버 정본 행동 RPC — 전부 items 스냅샷으로 미러를 갱신한다 */
  async serverEnhance(uid) {
    const it = this.findItem(uid);
    if (!it || !it.sid) return { ok:false, msg:'서버 장비가 아닙니다' };
    const r = await this.srvCall('rpc_enhance_item', { p_item_id: it.sid });
    if (!r || !r.ok) return this._srvErr(r, '강화할 수 없습니다');
    this.applyServerWallet(r);
    if (r.quests) this._applyAuthQuests(r.quests);
    if (Array.isArray(r.items)) this.applyServerItems(r.items);
    try { this.save(true); } catch (e) {}
    return { ok:true, success:!!r.success, outcome:r.outcome, destroyed:!!r.destroyed, kept:!!r.kept, down:!!r.down,
      cost: Number(r.cost) || 0, target: Number(r.target) || 0, from: r.from, to: r.to, enhance: r.enhance,
      uid: (r.item && r.item.id) ? this._srvItemUid(r.item.id) : null, item: r.item || null };
  },
  async serverSalvage(uid) {
    const it = this.findItem(uid);
    if (!it || !it.sid) return { ok:false, msg:'서버 장비가 아닙니다' };
    const pb = (this.partyBonus ? this.partyBonus() : {}) || {};
    const r = await this.srvCall('rpc_salvage_items', this._slotArg({ p_item_ids: [it.sid], p_gold_bonus_pct: clamp(Math.round(Number(pb.goldPct) || 0), 0, 150) }));
    if (!r || !r.ok) return this._srvErr(r, '분해할 수 없습니다');
    this.applyServerWallet(r);
    if (r.quests) this._applyAuthQuests(r.quests);
    if (Array.isArray(r.items)) this.applyServerItems(r.items);
    try { this.save(true); } catch (e) {}
    return { ok:true, gold: Number(r.gold_gain) || 0, count: Number(r.count) || 0 };
  },
  async serverSalvageByGrade(grade) {
    const pb = (this.partyBonus ? this.partyBonus() : {}) || {};
    const r = await this.srvCall('rpc_salvage_by_grade', this._slotArg({ p_grade: grade | 0, p_gold_bonus_pct: clamp(Math.round(Number(pb.goldPct) || 0), 0, 150) }));
    if (!r || !r.ok) return this._srvErr(r, '분해할 수 없습니다');
    this.applyServerWallet(r);
    if (r.quests) this._applyAuthQuests(r.quests);
    if (Array.isArray(r.items)) this.applyServerItems(r.items);
    try { this.save(true); } catch (e) {}
    return { ok:true, gold: Number(r.gold_gain) || 0, count: Number(r.count) || 0 };
  },
  async serverReroll(uid) {
    const it = this.findItem(uid);
    if (!it || !it.sid) return { ok:false, msg:'서버 장비가 아닙니다' };
    const r = await this.srvCall('rpc_reroll_item_option', { p_item_id: it.sid });
    if (!r || !r.ok) return this._srvErr(r, '다이아가 부족합니다');
    this.applyServerWallet(r);
    if (Array.isArray(r.items)) this.applyServerItems(r.items);
    try { this.save(true); } catch (e) {}
    return { ok:true, cost: Number(r.cost) || 0, after: Array.isArray(r.after) ? r.after : [], gems: this.profile.gems,
      uid: (r.item && r.item.id) ? this._srvItemUid(r.item.id) : null };
  },
  async serverEquip(uid, heroSlot) {
    const it = this.findItem(uid);
    if (!it || !it.sid) return { ok:false, msg:'서버 장비가 아닙니다' };
    const r = await this.srvCall('rpc_equip_item', { p_item_id: it.sid, p_hero_slot: heroSlot | 0, p_key: it.slot });
    if (!r || !r.ok) return this._srvErr(r, '장착할 수 없습니다');
    if (Array.isArray(r.items)) this.applyServerItems(r.items);
    try { this.save(true); } catch (e) {}
    return { ok:true, already: !!r.already, uid: (r.item && r.item.id) ? this._srvItemUid(r.item.id) : null };
  },
  async serverUnequip(heroSlot, key) {
    const r = await this.srvCall('rpc_unequip_item', this._slotArg({ p_hero_slot: heroSlot | 0, p_key: key }));
    if (!r || !r.ok) return this._srvErr(r, '해제할 수 없습니다');
    if (Array.isArray(r.items)) this.applyServerItems(r.items);
    try { this.save(true); } catch (e) {}
    return { ok:true };
  },
  /* 자동 장착(서버) — 최고 CP 조합을 클라에서 계산하고 실제 교체는 rpc_equip_item 으로 하나씩 */
  async serverAutoEquip(heroIdx) {
    heroIdx = heroIdx | 0;
    const hero = this.party && this.party[heroIdx];
    if (!hero) return { ok:false, msg:'빈 슬롯에는 장착할 수 없습니다' };
    if (this.isReadOnlyHero(heroIdx)) return { ok:false, msg:'고용한 캐릭터는 장비를 변경할 수 없습니다 (읽기 전용 · 고용 고정)' };
    const cpOf = () => this.heroPower(this.heroStats(heroIdx));
    const before = cpOf();
    let swapped = 0;
    for (let pass = 0; pass < 6; pass++) {
      let moved = false;
      for (const slot of SLOT_KEYS) {
        const cur = this.inv.equipped[heroIdx] && this.inv.equipped[heroIdx][slot];
        let best = cur, bestCP = cpOf();
        for (const it of (this.inv.bag || [])) {
          if (!it || it.slot !== slot || !it.sid) continue;
          const prev = this.inv.equipped[heroIdx][slot];
          this.inv.equipped[heroIdx][slot] = it;
          const cp = cpOf();
          this.inv.equipped[heroIdx][slot] = prev;
          if (cp > bestCP) { bestCP = cp; best = it; }
        }
        if (best && best !== cur && best.sid) {
          const r = await this.serverEquip(best.uid, heroIdx);
          if (r && r.ok) { swapped++; moved = true; }
        }
      }
      if (!moved) break;
    }
    const after = cpOf();
    return { ok:true, swapped, before, after, delta: after - before };
  },
  async serverNewCharacter(cls) {
    const r = await this.srvCall('rpc_new_character', this._slotArg({ p_cls: String(cls || 'berserker') }));
    if (!r || !r.ok) return this._srvErr(r, '신규 캐릭터 장비를 지급할 수 없습니다');
    if (Array.isArray(r.items)) this.applyServerItems(r.items);
    try { this.save(true); } catch (e) {}
    return { ok:true, created: Number(r.created) || 0 }
  },
  async serverBuyStatWithGems() {
    const r = await this.srvCall('rpc_buy_stat_with_gems', this._slotArg());
    if (!r || !r.ok) return this._srvErr(r, '다이아가 부족합니다');
    this.applyServerWallet(r);
    this.profile.gemStatBought = Number(r.bought) || 0;
    this.profile.statPts = Math.max(0, Number(r.stat_points) || 0);
    try { this.save(true); } catch (e) {}
    return { ok:true, cost: Number(r.cost) || 0, gems: this.profile.gems, statPts: this.statPts() };
  },
  async serverBuyTraitWithGems() {
    const r = await this.srvCall('rpc_buy_trait_with_gems', this._slotArg());
    if (!r || !r.ok) return this._srvErr(r, '다이아가 부족합니다');
    this.applyServerWallet(r);
    this.profile.gemTraitBought = Number(r.bought) || 0;
    this._traitEffCache = null;
    if (this.world) this.world.traitPts = this.traitAvail();
    try { this.save(true); } catch (e) {}
    return { ok:true, cost: Number(r.cost) || 0, gems: this.profile.gems, total: this.traitTotalPts(), avail: this.traitAvail() };
  },
  async srvQuestEvent(mission, n) {
    if (typeof this.exServerMode !== 'function' || !this.exServerMode()) return { ok:false, skipped:true };
    const r = await this.srvCall('rpc_quest_event', this._slotArg({ p_mission:String(mission), p_n: Math.max(1, Math.floor(Number(n) || 1)) }));
    if (r && r.ok && r.quests) { this._applyAuthQuests(r.quests); try { this.save(true); } catch (e) {} }
    return r || { ok:false };
  },

  /* ---------- 016 스테이지 전투 ---------- */
  _srvBonusPct() {
    const pb = (this.partyBonus ? this.partyBonus() : { goldPct:0, xpPct:0, goldMul:1 }) || {};
    const g = Math.round(((1 + (Number(pb.goldPct) || 0) / 100) * (Number(pb.goldMul) || 1) - 1) * 100);
    const x = Math.round(Number(pb.xpPct) || 0);
    return { g: clamp(g, 0, 150), x: clamp(x, 0, 200) };
  },
  async serverStageStart(stageIdx, diff) {
    const r = await this.srvCall('rpc_start_battle', this._slotArg({ p_stage_id: (stageIdx | 0), p_diff: (diff | 0) }));
    if (!r || !r.ok) return { ok:false, error:(r && r.error) || { code:'FAILED', message:'전투를 시작할 수 없습니다' } };
    return { ok:true, sessionId: r.session_id };
  },
  applyStageClaimResult(r) {
    const p = this.profile, w = this.world;
    this.applyServerWallet(r);
    if (r.level != null) p.level = clamp(Number(r.level) | 0, 1, MAX_LEVEL);
    if (r.xp != null) p.xp = Math.max(0, Number(r.xp) | 0);
    if (r.stat_points != null) p.statPts = Math.max(0, Number(r.stat_points) | 0);
    if (Array.isArray(r.cleared_stages)) {
      w.cleared = r.cleared_stages.map(v => clamp(Number(v) | 0, 0, STAGES.length - 1)).filter((v, i, a) => a.indexOf(v) === i).sort((a, b) => a - b);
      w.stats = w.stats || {}; w.stats.stagesCleared = w.cleared.length;
    }
    if (Array.isArray(r.diff_cleared)) w.diffCleared = r.diff_cleared.map(v => clamp(Number(v) | 0, -1, STAGES.length - 1));
    if (r.diff_max != null) { w.diffMax = clamp(Number(r.diff_max) | 0, 0, 2); if ((w.diff | 0) > w.diffMax) w.diff = w.diffMax; }
    if (r.main_quest) this._applyMainQuest(r.main_quest);
    if (r.quests) this._applyAuthQuests(r.quests);
    if (Array.isArray(r.items)) this.applyServerItems(r.items);
    if ((r.level_up | 0) > 0) { this._traitEffCache = null; w.traitPts = this.traitAvail(); }
    try { this.save(); } catch (e) {}
  },
  _srvDropArgs() {
    const pb = (this.partyBonus ? this.partyBonus() : {}) || {};
    return { p_luck: clamp(Math.round(Number(pb.luck) || 0), 0, 400),
             p_drop_pct: clamp(Math.round(Number(pb.dropPct) || 0), 0, 100),
             p_drop_mul: clamp(Number(pb.dropMul) || 1, 1, 1.3) };
  },
  async serverStageClaim(sessionId, win) {
    const b = this._srvBonusPct();
    const r = await this.srvCall('rpc_claim_stage_reward', Object.assign({ p_session_id: sessionId, p_win: !!win, p_gold_bonus_pct: b.g, p_xp_bonus_pct: b.x }, this._srvDropArgs()));
    if (!r || !r.ok) return { ok:false, error:(r && r.error) || { code:'FAILED', message:'보상을 받을 수 없습니다' } };
    if (r.win === false) return { ok:true, win:false };
    const prevDiffMax = (this.world && (this.world.diffMax | 0)) || 0;
    this.applyStageClaimResult(r);
    const dmNow = (this.world && (this.world.diffMax | 0)) || 0;
    let unlock = null;
    if (prevDiffMax < 1 && dmNow >= 1) unlock = 1;
    if (prevDiffMax < 2 && dmNow >= 2) unlock = 2;
    return { ok:true, win:true, r, unlock };
  },

  /* ---------- 016 던전 ---------- */
  _applyDungeonDailyRes(key, r) {
    const td = this.ensureDungeonDaily(key); if (!td || !r) return;
    if (r.day) td.date = String(r.day);
    if (r.used != null) td.used = clamp(Math.floor(Number(r.used) || 0), 0, 7);
    if (r.gold_extra != null) td.extraBought = clamp(Math.floor(Number(r.gold_extra) || 0), 0, DUNGEON_GOLD_EXTRA_MAX);
    if (r.ad_extra != null) td.adBought = clamp(Math.floor(Number(r.ad_extra) || 0), 0, DUNGEON_AD_EXTRA_MAX);
  },
  async serverDungeonEnter(key, floor) {
    const r = await this.srvCall('rpc_dungeon_enter', this._slotArg({ p_dungeon: String(key), p_floor: floor | 0 }));
    if (!r || !r.ok) return this._srvErr(r, '입장할 수 없습니다');
    this._applyDungeonDailyRes(key, r);
    if (r.quests) this._applyAuthQuests(r.quests);
    try { this.save(true); } catch (e) {}
    return { ok:true, runId: r.run_id, remaining: Number(r.remaining) || 0, limit: Number(r.limit) || 0 };
  },
  async serverDungeonBuyExtra(key) {
    const r = await this.srvCall('rpc_dungeon_buy_extra', this._slotArg({ p_dungeon: String(key) }));
    if (!r || !r.ok) return this._srvErr(r, '추가 입장을 구매할 수 없습니다');
    this.applyServerWallet(r);
    this._applyDungeonDailyRes(key, r);
    try { this.save(true); } catch (e) {}
    return { ok:true, key, cost: Number(r.cost) || 0, gold: this.profile.gold, extraBought: Number(r.gold_extra) || 0,
      goldExtraLeft: Number(r.gold_extra_left) || 0, limit: Number(r.limit) || 0, remaining: Number(r.remaining) || 0 };
  },
  async serverDungeonAdExtra(key) {
    const r = await this.srvCall('rpc_dungeon_ad_extra', this._slotArg({ p_dungeon: String(key) }));
    if (!r || !r.ok) return this._srvErr(r, '광고 추가 입장을 받을 수 없습니다');
    this._applyDungeonDailyRes(key, r);
    try { this.save(true); } catch (e) {}
    return { ok:true, key, adBought: Number(r.ad_extra) || 0, adExtraLeft: Number(r.ad_extra_left) || 0, limit: Number(r.limit) || 0, remaining: Number(r.remaining) || 0 };
  },
  async serverDungeonClaim(key, floor, win, runId) {
    const b = this._srvBonusPct();
    const args = { p_dungeon: String(key), p_floor: floor | 0, p_win: !!win, p_gold_bonus_pct: b.g, p_xp_bonus_pct: b.x };
    if (runId) args.p_run_id = runId;
    const r = await this.srvCall('rpc_dungeon_claim_floor', args);
    if (!r || !r.ok) return { ok:false, error:(r && r.error) || { code:'FAILED', message:'던전 보상을 받을 수 없습니다' } };
    if (r.win === false) return { ok:true, win:false };
    this.applyServerWallet(r);
    if (r.level != null) this.profile.level = clamp(Number(r.level) | 0, 1, MAX_LEVEL);
    if (r.xp_after != null) this.profile.xp = Math.max(0, Number(r.xp_after) | 0);
    if (r.stat_points != null) this.profile.statPts = Math.max(0, Number(r.stat_points) | 0);
    const ds = this.ensureDungeons();
    if (ds && r.max_floor != null) {
      ds[key].maxFloor = clamp(Number(r.max_floor) | 0, 0, DUNGEON_MAX_FLOOR);
      if (key === 'tower' && this.profile) this.profile.towerMaxFloor = ds[key].maxFloor;
    }
    if (ds && r.claimed50 != null) ds[key].claimed50 = !!r.claimed50;
    if (r.tower_claimed != null) this.profile.towerClaimed = clamp(Number(r.tower_claimed) | 0, 0, TOWER_TRAIT_MAX);
    if (Array.isArray(r.items)) this.applyServerItems(r.items);
    if ((r.trait_gain | 0) > 0 || (r.level_up | 0) > 0) { this._traitEffCache = null; this.world.traitPts = this.traitAvail(); }
    try { this.save(true); } catch (e) {}
    return { ok:true, win:true, r };
  },

  /* ---------- 016 오프라인 보상 ---------- */
  async serverOfflinePreview() {
    if (typeof this.exServerMode !== 'function' || !this.exServerMode()) return null;
    const r = await this.srvCall('rpc_offline_preview', this._slotArg());
    if (!r || !r.ok || !r.eligible) return null;
    this._offlinePending = true;
    /* 022: 예상 장비 드랍 수(drop_count / est_drops) 정규화 — 미리보기 팝업 표시용 */
    r.drop_count = Math.max(0, Math.floor(Number(r.drop_count != null ? r.drop_count : (r.est_drops || 0)) || 0));
    r.est_drops = r.drop_count;
    r.diff = clamp(Number(r.diff) | 0, 0, 2);
    r.effective_clears = Math.max(0, Number(r.effective_clears) | 0);
    return r;
  },
  async serverClaimOfflineReward() {
    const r = await this.srvCall('rpc_claim_offline_reward', this._slotArg());
    if (!r || !r.ok) {
      if (r && r.error && r.error.code === 'EC409') this._offlinePending = false;
      return this._srvErr(r, '수령할 오프라인 보상이 없습니다');
    }
    this._offlinePending = false;
    this.applyServerWallet(r);
    /* 022: 서버가 실제 지급한 장비 — rpc_auth_v1_state 동기화 뒤 applyServerDrops 로 화면용 목록 생성 */
    const st = await this.srvCall('rpc_auth_v1_state', this._slotArg());
    if (st && st.ok) this.applyAuthState(st);
    else {
      if (r.level != null) this.profile.level = clamp(Number(r.level) | 0, 1, MAX_LEVEL);
      if (Array.isArray(r.items_snapshot)) this.applyServerItems(r.items_snapshot);
    }
    if ((Number(r.level_up) | 0) > 0) { try { this._traitEffCache = null; if (this.world) this.world.traitPts = this.traitAvail(); } catch (e) {} }
    /* 응답 items: 지급된 장비(id 있음 · lost=false) + 가방 만석으로 놓친 장비(id null · lost=true) */
    const sd = this.applyServerDrops(Array.isArray(r.items) ? r.items : []);
    const added = (r.added != null) ? Math.max(0, Number(r.added) | 0) : sd.items.filter(it => !it._lostFull).length;
    const missed = (r.missed != null) ? Math.max(0, Number(r.missed) | 0) : sd.lost;
    try { this.save(); } catch (e) {}
    return { ok:true, gold: Number(r.gold) || 0, xp: Number(r.xp) || 0, ups: Number(r.level_up) || 0, level: this.profile.level,
      added, mailed: Number(r.mailed) || 0, missed, items: sd.items,
      dropCount: Number(r.drop_count != null ? r.drop_count : (r.est_drops || 0)) || 0,
      diff: clamp(Number(r.diff) | 0, 0, 2),
      cappedSec: Number(r.capped_sec) || 0, capped: !!r.capped };
  },

  /* =========================================================
     2026-12-30 v1.1.0 거래소 실서버 연동 (hero_market_listings / market_listings)
     · 서버 모드 + Google 로그인(AUTH.session)이면 실서버 매물 조회·등록·고용·구매·취소·수령을 RPC 로 처리.
     · 서버 미연결/실패 시 안전한 빈 목록 + "거래소 서버에 연결 중입니다" 안내 (가짜 매물 0).
     · 로컬 모드(config 없음 · 오프라인 미니앱)는 기존 로컬 거래소 그대로.
     ========================================================= */
  exServerMode() {
    try {
      if (typeof window === 'undefined' || !window.EclipseBackend) return false;
      const B = window.EclipseBackend;
      if (typeof B.isServer !== 'function' || !B.isServer()) return false;
      return typeof AUTH !== 'undefined' && !!AUTH && !!AUTH.session;
    } catch (e) { return false; }
  },
  exServerState() {
    const ex = this.ensureExchange();
    if (!ex.server || typeof ex.server !== 'object' || Array.isArray(ex.server)) ex.server = { loading: false, loaded: false, error: '', at: 0 };
    if (!ex.hidden || typeof ex.hidden !== 'object') ex.hidden = {};
    return ex.server;
  },
  _exServerLocalItem(it) {
    if (!it) return null;
    const c = JSON.parse(JSON.stringify(it));
    const sid = c.serverId || c.id || c.uid;
    c.serverId = sid; if (sid != null) c.id = sid;
    c.uid = (this.inv && this.inv.uid) ? this.inv.uid++ : (Number(c.uid) || 1);
    c.isNew = false;
    delete c.isListed;
    return c;
  },
  mapServerHeroRow(row, mine) {
    const snap = (row && row.hero && typeof row.hero === 'object') ? row.hero : {};
    const lvl = Math.max(1, Math.round(Number(snap.lvl || snap.level) || 1));
    const items = (snap.items && typeof snap.items === 'object') ? snap.items : ((row && row.items) || {});
    const stats = (snap.stats && typeof snap.stats === 'object') ? snap.stats : ((row && row.stats) || (this.specStats ? this.specStats(snap, lvl, items) : null));
    const cp = Math.max(0, Math.round(Number(snap.cp || (stats && stats.cp) || (row && row.cp)) || 0));
    const created = Date.parse(row && row.createdAt) || Date.now();
    const exp = Date.parse(row && row.expiresAt) || (created + EX_HERO_DURATION_MS);
    const sellerName = (row && (row.sellerNickname || row.sellerName)) || snap.seller || snap.nickname || '';
    return {
      id: row.id, kind: 'hero', main: true, server: true, status: (row && row.status) || 'active',
      sellerId: (row && row.sellerId) || '', sellerName, seller: sellerName,
      hero: Object.assign({}, snap, { nickname: snap.nickname || sellerName, seller: snap.seller || sellerName, lvl: snap.lvl || lvl, origin: 'main', title: snap.title || (CLASSES[snap.cls] && CLASSES[snap.cls].role) || '' }),
      items, stats, cp,
      price: Math.max(0, Math.floor(Number(row && row.price) || 0)), fee: Number(row && row.fee) || 0,
      createdAt: created, expiresAt: exp, cancelledAt: Date.parse(row && row.cancelledAt) || 0,
      hireCount: (row && row.hireCount) | 0, totalEarned: Number(row && row.totalEarned) || 0,
      hireFeeTotal: Number(row && row.hireFeeTotal) || 0, unclaimedGold: Number(row && row.unclaimedGold) || 0,
    };
  },
  mapServerGearRow(row, mine) {
    const created = Date.parse(row && row.createdAt) || Date.now();
    const it = this._exServerLocalItem(row && row.item);
    const sellerName = (row && (row.sellerNickname || row.sellerName)) || '';
    return {
      id: row.id, kind: 'gear', server: true, status: (row && row.status) || 'active',
      sellerId: (row && row.sellerId) || '', sellerName, seller: sellerName,
      item: it, price: Math.max(0, Math.floor(Number(row && row.price) || 0)), fee: Number(row && row.fee) || 0,
      createdAt: created, expiresAt: created + 3 * 86400000,
      hireCount: 0, totalEarned: 0, hireFeeTotal: 0, unclaimedGold: 0, mine: !!mine,
    };
  },
  async exServerRefresh(force) {
    if (!this.exServerMode()) return { ok: false, code: 'noserver' };
    const ex = this.ensureExchange(); const s = this.exServerState();
    if (s.loading) return { ok: false, code: 'loading' };
    if (s.loaded && !force && (Date.now() - s.at) < 5000) return { ok: true };
    s.loading = true; s.error = '';
    const B = window.EclipseBackend;
    try {
      const calls = [
        B.fetchHeroMarketListings({ limit: 100 }),
        B.fetchMarketListings({ limit: 100 }),
        (typeof B.fetchMyHeroListings === 'function') ? B.fetchMyHeroListings({ limit: 100 }) : Promise.resolve({ ok: true, listings: [] }),
        (typeof B.fetchMyGearListings === 'function') ? B.fetchMyGearListings({ limit: 100 }) : Promise.resolve({ ok: true, listings: [] }),
      ];
      const rs = await Promise.all(calls);
      const heroRes = rs[0] || {}, gearRes = rs[1] || {}, myHeroRes = rs[2] || {}, myGearRes = rs[3] || {};
      const myId = String((typeof AUTH !== 'undefined' && AUTH && AUTH.session && (AUTH.session.userId || (AUTH.session.user && AUTH.session.user.id))) || '');
      /* 2026-12-31 핫픽스: 시장 목록(heroRes·gearRes)만 필수 — 보조 호출(내 매물 myHeroRes·myGearRes)이 실패해도
         거래소 목록을 통째로 비우지 않는다(성공한 시장 목록은 그대로 표시, 내 매물만 직전 상태 유지) */
      const failRes = [heroRes, gearRes].find(r => r && r.ok === false);
      if (failRes) {
        ex.listings = []; ex.gearListings = [];
        s.loading = false; s.loaded = false; s.at = Date.now();
        s.error = (failRes.error && failRes.error.message) || '거래소 서버에 연결할 수 없습니다';
        return { ok: false, error: s.error };
      }
      const hidden = ex.hidden || (ex.hidden = {});
      const heroRows = Array.isArray(heroRes.listings) ? heroRes.listings : [];
      const gearRows = Array.isArray(gearRes.listings) ? gearRes.listings : [];
      ex.listings = heroRows.filter(r => r && String(r.sellerId || '') !== myId).map(r => this.mapServerHeroRow(r, false));
      ex.gearListings = gearRows.filter(r => r && String(r.sellerId || '') !== myId).map(r => this.mapServerGearRow(r, false));
      /* 2026-12-31 012: 서버 응답 시각(Date 헤더) 오프셋 — 폰 시계를 바꿔도 쿨타임 표시가 서버 기준으로 맞도록 */
      if (myHeroRes && myHeroRes.ok && myHeroRes.serverTime && isFinite(Number(myHeroRes.serverTime))) {
        ex.serverClockOffsetMs = Number(myHeroRes.serverTime) - Date.now();
      }
      const myFail = [myHeroRes, myGearRes].some(r => r && r.ok === false);
      if (!myFail) {
        const myHeroRows = Array.isArray(myHeroRes.listings) ? myHeroRes.listings : [];
        const myGearRows = Array.isArray(myGearRes.listings) ? myGearRes.listings : [];
        /* 2026-12-31 012: 캐릭터 취소 3시간 쿨타임 — ex.hidden 으로 숨기기 전 서버 원본(myHeroRows)의
           가장 최근 status='cancelled' cancelled_at 기준(서버 시각)으로 계산. 기록을 숨기거나 삭제해도 유지된다. */
        const cdTimes = myHeroRows
          .filter(r => r && r.status === 'cancelled' && r.cancelledAt)
          .map(r => Date.parse(r.cancelledAt) || 0)
          .filter(v => v > 0);
        ex.heroCancelCooldownUntil = cdTimes.length ? (Math.max.apply(null, cdTimes) + HERO_CANCEL_COOLDOWN_MS) : 0;
        /* 2026-12-31 012: 취소·만료·판매 완료 기록은 목록에서 자동 제거 — 표시는 활성 매물 또는 구버전 미수령 고용비(unclaimedGold>0)만.
           (쿨타임은 위에서 hidden/필터 전 서버 원본 myHeroRows 로 이미 계산됨) */
        const visRows = myHeroRows.concat(myGearRows).filter(r => {
          if (!r || hidden[String(r.id)]) return false;
          const stt = r.status || 'active';
          if (stt === 'active') return true;
          return (Number(r.unclaimedGold) || 0) > 0;
        });
        ex.mine = visRows.map(r => (r.itemId != null || r.item) ? this.mapServerGearRow(r, true) : this.mapServerHeroRow(r, true));
      }
      s.loading = false; s.loaded = true; s.at = Date.now(); s.error = '';
      return { ok: true };
    } catch (e) {
      s.loading = false; s.loaded = false; s.at = Date.now();
      s.error = (e && e.message) || '거래소 서버에 연결할 수 없습니다';
      return { ok: false, error: s.error };
    }
  },

  /* 메인 캐릭터 거래소 등록 (서버 rpc_list_main_hero) — 스냅샷에 3인 파티 표시용 stats/items 포함 */
  async serverListMainHero(price) {
    if (!this.exServerMode()) return { ok: false, msg: '서버 연결 후 이용할 수 있습니다' };
    const h = this.party && this.party[0];
    if (!h || h.origin === 'npc' || h.origin === 'trade' || h.isHiredSnapshot) return { ok: false, msg: '등록할 메인 캐릭터가 없습니다' };
    this.refreshExchangeListings();
    const ex = this.ensureExchange();
    if (ex.mine.some(l => this.isMainListing(l) && (l.status || 'active') === 'active')) return { ok: false, msg: '이미 메인 캐릭터가 거래소에 등록되어 있습니다' };
    /* 2026-12-31 012: 캐릭터 등록 취소 3시간 재등록 쿨타임 — 최종 판정은 서버 rpc_list_main_hero(EC429) */
    const cd = this.heroCancelCooldown();
    if (cd) return { ok: false, code: 'EC429', msg: `캐릭터 등록 취소 후 3시간 동안 다시 등록할 수 없습니다 (남은 시간: ${cd.remainTxt})` };
    const pc = this.exPriceCheck(price);
    if (!pc.ok) return pc;
    price = pc.price;
    const sellerName = this.nickname();
    const name = this.heroName(0);
    const snapAlloc = {}; STAT_KEYS.forEach(k => { snapAlloc[k] = (this.profile.alloc && this.profile.alloc[0] && this.profile.alloc[0][k]) || 0; });
    const itemsSnap = {}; const eq0 = this.inv.equipped[0] || {};
    SLOT_KEYS.forEach(k => { itemsSnap[k] = eq0[k] ? JSON.parse(JSON.stringify(eq0[k])) : null; });
    const st = this.heroStats(0);
    const total = STAT_KEYS.reduce((a, k) => a + (st[k] || 0), 0);
    const statsSnap = Object.assign({}, st, { total, cp: this.heroPower(st) });
    const heroSnap = Object.assign({}, h, { name, nickname: sellerName, seller: sellerName, lvl: this.profile.level, snapAlloc, origin: 'main', items: itemsSnap, stats: statsSnap, cp: statsSnap.cp });
    delete heroSnap.listed; delete heroSnap.listingId;
    /* 2026-12-31 핫픽스: 서버 profiles.nickname 이 비어 있으면 rpc_list_main_hero 가 EC409 로 거절 → 등록 직전 로컬 닉네임을 서버에 먼저 동기화 */
    const ns = await this.ensureServerNickname();
    if (!ns || !ns.ok) return { ok: false, msg: (ns && ns.msg) || '거래소 등록 전에 닉네임을 설정해 주세요', code: (ns && ns.code) || 'EC409', dup: !!(ns && ns.dup) };
    const res = await window.EclipseBackend.listMainHero(heroSnap, price);
    if (!res || !res.ok) {
      const e = res && res.error;
      if (e && e.code === 'EC429') this._setCancelCooldownFromError(e);
      return { ok: false, msg: (e && e.message) || '등록할 수 없습니다', code: e && e.code };
    }
    this.adoptServerGold(res.gold, -(Number(res.fee) || 0));
    h.listed = true; h.listingId = res.listingId;
    this.save();
    await this.exServerRefresh(true);
    return { ok: true, fee: Number(res.fee) || 0, name, sellerName, main: true, listingId: res.listingId, price: Number(res.price) || price,
      expiresAt: Date.parse(res.expiresAt) || (Date.now() + EX_HERO_DURATION_MS),
      listing: (ex.mine || []).find(l => l && l.id === res.listingId) || null };
  },

  /* 가방 장비 거래소 등록 — 017 서버 아이템 정본 rpc_list_gear (소유·미장착·영웅이상 검증 · 수수료 5% 선납) */
  async serverListGear(uid, price) {
    if (!this.exServerMode()) return { ok: false, msg: '서버 연결 후 이용할 수 있습니다' };
    const u = Number(uid);
    const bag = (this.inv && this.inv.bag) || [];
    const bi = bag.findIndex(it => it && Number(it.uid) === u);
    if (bi < 0) return { ok: false, msg: '가방에 없는 장비입니다' };
    const item = bag[bi];
    if (!item.sid) return { ok: false, msg: '서버 장비가 아닙니다' };
    if ((item.grade | 0) < EX_GEAR_MIN_GRADE) return { ok: false, msg: '영웅 등급 이상 장비만 거래소에 등록할 수 있습니다' };
    const pc = this.exPriceCheck(price);
    if (!pc.ok) return pc;
    price = pc.price;
    /* 2027-01-02 019: 계정당 활성 장비 매물 20개 한도 — 서버 rpc_list_gear 도 같은 기준으로 최종 거부 */
    const activeGear = this.exMyActiveGearCount();
    if (activeGear >= EX_GEAR_LIST_MAX) return { ok: false, code: 'EC409', msg: this.exGearListCapMsg(activeGear) };
    const ns = await this.ensureServerNickname();
    if (!ns || !ns.ok) return { ok: false, msg: (ns && ns.msg) || '거래소 등록 전에 닉네임을 설정해 주세요', code: (ns && ns.code) || 'EC409', dup: !!(ns && ns.dup) };
    const res = await this.srvCall('rpc_list_gear', { p_item_id: item.sid, p_price: price });
    if (!res || !res.ok) return { ok: false, msg: (res && res.error && res.error.message) || '등록할 수 없습니다', code: res && res.error && res.error.code };
    this.applyServerWallet(res);
    const name = this.displayName(item);
    if (Array.isArray(res.items)) this.applyServerItems(res.items);
    try { this.save(true); } catch (e) {}
    await this.exServerRefresh(true);
    return { ok: true, fee: Number(res.fee) || 0, name, sellerName: this.nickname(), kind: 'gear', listingId: res.listing_id,
      listing: (this.ensureExchange().mine || []).find(l => l && l.id === res.listing_id) || null };
  },

  /* 다른 유저 메인 캐릭터 고용 (서버 rpc_hire_hero_listing) */
  async serverHireHero(listingId, slotIdx) {
    if (!this.exServerMode()) return { ok: false, msg: '서버 연결 후 이용할 수 있습니다' };
    slotIdx = slotIdx | 0;
    if (slotIdx !== 1 && slotIdx !== 2) return { ok: false, msg: '주인공 슬롯은 교체할 수 없습니다' };
    const ex = this.ensureExchange();
    const L = (ex.listings || []).find(l => l && l.id === listingId);
    if (!L) return { ok: false, msg: '이미 판매된 매물입니다' };
    /* 2026-12-31 012(정정): 같은 캐릭을 다른 슬롯(2·3)에 2명 고용하는 것은 허용.
       단, 이 슬롯(slotIdx)에 이미 같은 매물이 24시간 고용 기간 중이면 재고용·시간 리셋 불가 (다른 캐릭은 교체 가능) */
    const curHire = this.party && this.party[slotIdx];
    if (curHire && curHire.isHiredSnapshot
        && (curHire.hiredListingId === listingId || curHire.listingId === listingId)
        && !(curHire.hireExpiresAt && Date.now() >= Number(curHire.hireExpiresAt))) {
      return { ok: false, code: 'EC409', msg: `슬롯 ${slotIdx + 1}에 이미 고용 중인 용병입니다 — 고용 기간(24시간)이 끝나기 전에는 재고용할 수 없습니다` };
    }
    if (this.profile.gold < L.price) return { ok: false, msg: `골드가 부족합니다 · 필요 ${fmt(L.price)} G` };
    const chk = this.canClearSlot(slotIdx);
    if (!chk.ok) return chk;
    const res = await window.EclipseBackend.hireHeroListing(listingId);
    if (!res || !res.ok) return { ok: false, msg: (res && res.error && res.error.message) || '고용할 수 없습니다', code: res && res.error && res.error.code };
    const H = res.hero || L.hero || {};
    const isMainEx = true;
    const sellerNick = (H && typeof H.nickname === 'string' && H.nickname.trim()) ? H.nickname.trim() : (L.sellerName || '');
    const heroDispName = sellerNick || H.name || '';
    this.adoptServerGold(res.gold, -(Number(res.price) || L.price || 0));
    this.vacateSlot(slotIdx);
    const now = Date.now();
    const snap = {
      cls: H.cls, name: heroDispName, nickname: sellerNick || '', title: H.title || (CLASSES[H.cls] && CLASSES[H.cls].role) || '',
      origin: 'hired_player', isHiredSnapshot: true,
      lvl: Math.max(1, Math.round(+H.lvl || 1)),
      mul: H.mul ? JSON.parse(JSON.stringify(H.mul)) : null,
      tier: H.tier == null ? -1 : (H.tier | 0),
      seller: L.sellerName || H.seller || null,
      hiredListingId: listingId, hiredAt: now,
      hireExpiresAt: res.hireExpiresAt ? Date.parse(res.hireExpiresAt) : (now + EX_HERO_HIRE_DURATION_MS),
      hirePrice: L.price,
      snapAlloc: (H.snapAlloc || L.alloc) ? Object.assign(zeroAlloc(), H.snapAlloc || L.alloc) : null,
      listed: false,
    };
    this.party[slotIdx] = this.normHero(snap, slotIdx);
    const eqSrc = L.items || H.items || {};
    const eq = emptyEquip();
    SLOT_KEYS.forEach(k => { const it = eqSrc[k]; if (it) { const c = JSON.parse(JSON.stringify(it)); c.uid = this.inv.uid++; c.isNew = false; eq[k] = c; } });
    this.inv.equipped[slotIdx] = eq;
    /* 내 목록에 같은 매물이 있으면 누적 카운트 갱신 */
    const mineL = (ex.mine || []).find(l => l && l.id === listingId);
    if (mineL) { mineL.hireCount = res.hireCount | 0; mineL.totalEarned = Number(res.totalEarned) || 0; mineL.unclaimedGold = Number(res.unclaimedGold) || 0; mineL.hireFeeTotal = Number(res.hireFeeTotal) || 0; }
    this.save();
    await this.exServerRefresh(true);
    return { ok: true, price: L.price, name: heroDispName, slot: slotIdx, cls: H.cls, hired: true, listingId, expiresAt: L.expiresAt,
      hireExpiresAt: snap.hireExpiresAt, hireFee: Number(res.hireFee) || 0, ownerNet: Number(res.ownerNet) || 0,
      hireCount: res.hireCount | 0, totalEarned: Number(res.totalEarned) || 0, unclaimedGold: Number(res.unclaimedGold) || 0 };
  },

  /* 다른 유저 장비 구매 — 017 서버 정본 rpc_buy_listing (원자적 소유권 이전 · 수수료 10%) */
  async serverBuyGear(listingId) {
    if (!this.exServerMode()) return { ok: false, msg: '서버 연결 후 이용할 수 있습니다' };
    const ex = this.ensureExchange();
    const L = (ex.gearListings || []).find(l => l && l.id === listingId);
    if (!L) return { ok: false, msg: '이미 판매된 매물입니다' };
    if (this.inv.bag.length >= this.bagMax()) return { ok: false, msg: `가방이 가득 찼습니다 (${this.inv.bag.length}/${this.bagMax()}) — 빈 칸을 만든 뒤 구매하세요` };
    if (this.profile.gold < L.price) return { ok: false, msg: `골드가 부족합니다 · 필요 ${fmt(L.price)} G` };
    const res = await this.srvCall('rpc_buy_listing', { p_listing_id: listingId, p_slot: Math.max(0, this.activeSlot | 0) });
    if (!res || !res.ok) return { ok: false, msg: (res && res.error && res.error.message) || '구매할 수 없습니다', code: res && res.error && res.error.code };
    this.applyServerWallet(res);
    if (Array.isArray(res.items)) this.applyServerItems(res.items);
    let copy = null;
    if (res.item && res.item.id) { const cu = this._srvItemUid(res.item.id); copy = this.findItem(cu) || null; if (copy) copy.isNew = true; }
    try { this.save(true); } catch (e) {}
    await this.exServerRefresh(true);
    return { ok: true, name: copy ? this.displayName(copy) : '장비', price: Number(res.price) || L.price, item: copy, gold: this.profile.gold };
  },

  /* 내 매물 등록 취소 (서버 rpc_cancel_hero_listing / rpc_cancel_listing) */
  async serverCancelListing(id) {
    if (!this.exServerMode()) return { ok: false, msg: '서버 연결 후 이용할 수 있습니다' };
    const ex = this.ensureExchange();
    const L = (ex.mine || []).find(l => l && l.id === id);
    if (!L) return { ok: false, msg: '등록 내역을 찾을 수 없습니다' };
    if (this.exListingKind(L) === 'gear') {
      if (this.inv.bag.length >= this.bagMax()) return { ok: false, msg: `가방이 가득 찼습니다 (${this.inv.bag.length}/${this.bagMax()}) — 빈 칸을 만든 뒤 취소하세요` };
      const res = await this.srvCall('rpc_cancel_gear_listing', { p_listing_id: id });
      if (!res || !res.ok) return { ok: false, msg: (res && res.error && res.error.message) || '취소할 수 없습니다', code: res && res.error && res.error.code };
      if (Array.isArray(res.items)) this.applyServerItems(res.items);
      let back = null;
      if (res.item && res.item.id) back = this.findItem(this._srvItemUid(res.item.id)) || null;
      try { this.save(true); } catch (e) {}
      await this.exServerRefresh(true);
      return { ok: true, kind: 'gear', name: back ? this.displayName(back) : '장비', uid: back && back.uid };
    }
    if ((L.status || 'active') !== 'active') return { ok: false, msg: L.status === 'expired' ? '이미 만료된 매물입니다' : '이미 취소된 매물입니다' };
    const res = await window.EclipseBackend.cancelHeroListing(id);
    if (!res || !res.ok) return { ok: false, msg: (res && res.error && res.error.message) || '취소할 수 없습니다', code: res && res.error && res.error.code };
    if (this.party && this.party[0]) { this.party[0].listed = false; delete this.party[0].listingId; }
    /* 2026-12-31 012: 취소 성공 즉시 3시간 재등록 쿨타임을 서버 cancelled_at 기준으로 설정 */
    const cUntil = Date.parse(res.cancelledAt) || 0;
    if (cUntil > 0) ex.heroCancelCooldownUntil = cUntil + HERO_CANCEL_COOLDOWN_MS;
    this.save();
    await this.exServerRefresh(true);
    const unclaimed = Number(res.unclaimedGold) || 0;
    return { ok: true, kind: 'hero', main: true, slot: 0, name: this.listingName(L), status: 'cancelled', unclaimed, kept: unclaimed > 0, cancelledAt: cUntil || 0, cooldownUntil: ex.heroCancelCooldownUntil || 0 };
  },

  /* 내 매물 고용비 수령 (서버 rpc_claim_hero_hire_earnings) */
  async serverClaimHireEarnings(id) {
    if (!this.exServerMode()) return { ok: false, msg: '서버 연결 후 이용할 수 있습니다' };
    const ex = this.ensureExchange();
    const L = (ex.mine || []).find(l => l && l.id === id);
    if (!L) return { ok: false, msg: '내 매물을 찾을 수 없습니다' };
    const res = await window.EclipseBackend.claimHeroHireEarnings(id);
    if (!res || !res.ok) return { ok: false, msg: (res && res.error && res.error.message) || '수령할 고용비가 없습니다', code: res && res.error && res.error.code };
    this.adoptServerGold(res.gold, Number(res.claimed) || 0);
    this.save();
    await this.exServerRefresh(true);
    return { ok: true, gold: Number(res.claimed) || 0, hireFeeTotal: Number(res.hireFeeTotal) || 0, hireCount: Number(res.hireCount) || 0, totalEarned: Number(res.totalEarned) || 0, listingId: id, name: this.listingName(L) };
  },

  /* 만료/취소 기록 숨김 (서버 레코드는 유지 · 로컬 목록에서만 제외) */
  serverRemoveRecord(id) {
    if (!this.exServerMode()) return { ok: false, msg: '서버 연결 후 이용할 수 있습니다' };
    const ex = this.ensureExchange();
    const i = (ex.mine || []).findIndex(l => l && l.id === id);
    if (i < 0) return { ok: false, msg: '기록을 찾을 수 없습니다' };
    const L = ex.mine[i];
    if ((L.status || 'active') === 'active') return { ok: false, msg: '고용 중인 매물은 기록을 삭제할 수 없습니다' };
    if ((L.unclaimedGold | 0) > 0) return { ok: false, msg: '미수령 고용비를 먼저 수령해야 기록을 삭제할 수 있습니다' };
    ex.hidden = ex.hidden || {}; ex.hidden[String(id)] = 1;
    ex.mine.splice(i, 1);
    this.save();
    return { ok: true };
  },

  hireListing(id, slotIdx) { return this.buyListing(id, slotIdx); },
  buyListing(id, slotIdx) {
    if (this.exGuestLocked()) return this.exGuestLockedResult();
    slotIdx = slotIdx | 0;
    if (slotIdx !== 1 && slotIdx !== 2) return { ok:false, msg:'주인공 슬롯은 교체할 수 없습니다' };
    const ex = this.ensureExchange();
    if (ex.mine.some(l => l && l.id === id)) return { ok:false, msg:'본인의 매물은 고용할 수 없습니다' };
    const L = ex.listings.find(l => l && l.id === id);
    if (!L) return { ok:false, msg:'이미 판매된 매물입니다' };
    const now = Date.now();
    if (!(Number(L.expiresAt) > now)) return { ok:false, msg:'등록 기간이 만료된 매물입니다' };
    /* 2026-12-31 012(정정): 이 슬롯에 이미 같은 매물이 24시간 고용 기간 중이면 재고용 불가 (다른 슬롯·다른 캐릭 교체는 가능) */
    {
      const curHire = this.party && this.party[slotIdx];
      if (curHire && curHire.isHiredSnapshot && (curHire.hiredListingId === L.id || curHire.listingId === L.id)
          && !(curHire.hireExpiresAt && now >= Number(curHire.hireExpiresAt))) {
        return { ok:false, msg:`슬롯 ${slotIdx + 1}에 이미 고용 중인 용병입니다 — 고용 기간(24시간)이 끝나기 전에는 재고용할 수 없습니다` };
      }
    }
    if (this.profile.gold < L.price) return { ok:false, msg:`골드가 부족합니다 · 필요 ${fmt(L.price)} G` };
    const chk = this.canClearSlot(slotIdx);
    if (!chk.ok) return chk;
    const H = L.hero;
    const isMainEx = this.isMainListing(L);
    /* 2026-12-30 고용 스냅샷 이름 = 등록 당시 닉네임 (메인 캐릭터 매물) — 닉네임 없는 구 데이터·AI 샘플만 원래 이름(직업명 등) 유지 */
    const sellerNick = (H && typeof H.nickname === 'string' && H.nickname.trim()) ? H.nickname.trim() : (isMainEx ? (L.sellerName || L.seller || (H && H.seller) || '') : '');
    const heroDispName = isMainEx ? (sellerNick || (H && H.name) || '') : ((H && H.name) || sellerNick || '');
    this.profile.gold -= L.price;
    this.vacateSlot(slotIdx);
    const snap = {
      cls: H.cls, name: heroDispName, nickname: sellerNick || '', title: H.title || (CLASSES[H.cls] && CLASSES[H.cls].role) || '',
      origin: 'hired_player', isHiredSnapshot: true,
      lvl: Math.max(1, Math.round(+H.lvl || 1)),
      mul: H.mul ? JSON.parse(JSON.stringify(H.mul)) : null,
      tier: H.tier == null ? -1 : (H.tier | 0),
      seller: L.sellerName || L.seller || H.seller || null,
      hiredListingId: L.id, hiredAt: now, hireExpiresAt: now + EX_HERO_HIRE_DURATION_MS,
      hirePrice: L.price,
      snapAlloc: (H.snapAlloc || L.alloc) ? Object.assign(zeroAlloc(), H.snapAlloc || L.alloc) : null,
      listed: false,
    };
    this.party[slotIdx] = this.normHero(snap, slotIdx);
    /* 스냅샷 장비: 매물의 장비를 깊은 복사 + 새 uid 로 슬롯에 고정 (읽기 전용) */
    const eqSrc = L.items || {};
    const eq = emptyEquip();
    SLOT_KEYS.forEach(k => {
      const it = eqSrc[k];
      if (it) { const c = JSON.parse(JSON.stringify(it)); c.uid = this.inv.uid++; c.isNew = false; eq[k] = c; }
    });
    this.inv.equipped[slotIdx] = eq;
    /* 매물은 active 유지 — 무한 고용이므로 목록에서 빼거나 sold 로 내리지 않는다
       2026-12-28: 고용비 수령 수수료 10% — totalEarned(총 고용비)는 전액, hireFeeTotal 은 누적 수수료,
       unclaimedGold 에는 수수료를 뺀 실수령 90%만 적립된다 */
    const price = Math.max(0, Math.floor(+L.price || 0));
    const hireFee = exHireFee(price), ownerNet = price - hireFee;
    L.hireCount = (L.hireCount | 0) + 1;
    L.totalEarned = (L.totalEarned | 0) + price;
    L.hireFeeTotal = (L.hireFeeTotal | 0) + hireFee;
    L.unclaimedGold = (L.unclaimedGold | 0) + ownerNet;
    this.save();
    return { ok:true, price:L.price, name:heroDispName, slot:slotIdx, cls:H.cls, hired:true, listingId:L.id, expiresAt:L.expiresAt,
             hireExpiresAt: snap.hireExpiresAt, hireFee, ownerNet, hireCount: L.hireCount, totalEarned: L.totalEarned, unclaimedGold: L.unclaimedGold };
  },

  /* 2026-12-29 장비 거래소 구매 — 다른 유저 장비 매물을 골드로 구매해 가방으로 (가방 만석·골드 부족 시 차단) */
  buyGearListing(id) {
    const gd = this.srvItemGuard && this.srvItemGuard(); if (gd) return gd;
    if (this.exGuestLocked()) return this.exGuestLockedResult();
    const ex = this.ensureExchange();
    const list = ex.gearListings || [];
    const idx = list.findIndex(l => l && l.id === id);
    if (idx < 0) return { ok:false, msg:'이미 판매된 매물입니다' };
    const L = list[idx];
    if (!L.item) return { ok:false, msg:'장비 정보를 찾을 수 없습니다' };
    const now = Date.now();
    if (!(Number(L.expiresAt) > now)) return { ok:false, msg:'등록 기간이 만료된 매물입니다' };
    if (this.inv.bag.length >= this.bagMax()) return { ok:false, msg:`가방이 가득 찼습니다 (${this.inv.bag.length}/${this.bagMax()}) — 빈 칸을 만든 뒤 구매하세요` };
    const price = Math.max(0, Math.floor(+L.price || 0));
    if (this.profile.gold < price) return { ok:false, msg:`골드가 부족합니다 · 필요 ${fmt(price)} G` };
    this.profile.gold -= price;
    const copy = JSON.parse(JSON.stringify(L.item));
    copy.uid = this.inv.uid++;
    copy.isNew = true;
    delete copy.isListed;
    this.inv.bag.push(copy);
    list.splice(idx, 1);
    this.save();
    return { ok:true, name: this.displayName(copy), price, item: copy, gold: this.profile.gold };
  },

  partyHeroValue(i) {
    const h = this.party && this.party[i]; if (!h) return 0;
    const lv = this.heroLvl(i);
    /* 메인 캐릭터(슬롯 0)는 배분 스탯·특성·장착 장비가 모두 반영된 실제 능력치로 시세를 매긴다 */
    if ((i | 0) === 0) {
      const st = this.heroStats(0);
      const total = STAT_KEYS.reduce((a, k) => a + (st[k] || 0), 0);
      return this.exchangePrice(h, lv, total, this.inv.equipped[0]);
    }
    const s = this.specStats(h, lv, this.inv.equipped[i]);
    return this.exchangePrice(h, lv, s.total, this.inv.equipped[i]);
  },

  /* ---------------------------------------------------------
     거래소 등록 규칙 (2026-12-27)
     · 캐릭터: 메인 캐릭터(슬롯 0, 주인공)만 등록 가능. 고용한 NPC 용병(슬롯 1·2)은 절대 등록 불가.
       메인 캐릭터는 파티[0]에 그대로 남은 채 `listed`(거래소 등록 중) 상태가 되고, 거래소에는
       판매용 스냅샷(복제본) 매물이 올라간다 → 취소하면 플래그만 해제(그대로 복귀), 판매되면 등록가 입금.
       (파티를 비우지 않으므로 세이브·전투·로비·영웅·인벤토리가 절대 깨지지 않는다.)
     · 장비: 가방에 있는 영웅 등급(EX_GEAR_MIN_GRADE = 3) 이상 장비만 등록 가능.
       등록 시 가방에서 빼서 매물로 보관하고, 취소하면 원래 uid·강화·옵션 그대로 가방으로 복귀(만석이면 취소 차단).
     --------------------------------------------------------- */
  listMercForSale(slotIdx, price) {
    if (this.exGuestLocked()) return this.exGuestLockedResult();
    slotIdx = slotIdx | 0;
    if (slotIdx !== 0) return { ok:false, msg:'고용한 NPC 용병은 거래소에 등록할 수 없습니다' };
    const h = this.party && this.party[0];
    if (!h || h.origin === 'npc' || h.origin === 'trade' || h.isHiredSnapshot) return { ok:false, msg:'등록할 메인 캐릭터가 없습니다' };
    this.refreshExchangeListings();   /* 만료된 기존 매물 먼저 expired 정리 후 신규 등록 허용 */
    if (this.isMainListed()) return { ok:false, msg:'이미 메인 캐릭터가 거래소에 등록되어 있습니다' };
    const pc = this.exPriceCheck(price);
    if (!pc.ok) return pc;
    price = pc.price;
    const fee = exListFee(price);
    if (this.profile.gold < fee) return { ok:false, msg:`등록 수수료가 부족합니다 · 필요 ${fmt(fee)} G` };
    const mv = this.partyHeroValue(0);
    this.profile.gold -= fee;
    const sellerName = this.nickname();
    const name = this.heroName(0);   /* 2026-12-30 메인 캐릭터 이름 = 닉네임 */
    /* 2026-12-28: 3일 무한 고용 스냅샷 — 등록 시점의 레벨·배분 스탯·장착 장비를 그대로 복사해 둔다 */
    const snapAlloc = {}; STAT_KEYS.forEach(k => { snapAlloc[k] = (this.profile.alloc && this.profile.alloc[0] && this.profile.alloc[0][k]) || 0; });
    const itemsSnap = {}; const eq0 = this.inv.equipped[0] || {};
    SLOT_KEYS.forEach(k => { itemsSnap[k] = eq0[k] ? JSON.parse(JSON.stringify(eq0[k])) : null; });
    const st = this.heroStats(0);
    const total = STAT_KEYS.reduce((a, k) => a + (st[k] || 0), 0);
    const statsSnap = Object.assign({}, st, { total, cp: this.heroPower(st) });
    const heroSnap = Object.assign({}, h, { name, nickname: sellerName, seller: sellerName, lvl: this.profile.level, snapAlloc, origin: 'main' });
    delete heroSnap.listed; delete heroSnap.listingId;
    const ex = this.ensureExchange();
    /* 재등록 시: 미수령 고용비가 없는 만료/취소 메인 매물 기록은 정리 */
    ex.mine = ex.mine.filter(l => !(this.isMainListing(l) && (l.status || 'active') !== 'active' && !(Number(l.unclaimedGold) > 0)));
    const chance = exSaleChance(mv, price);
    const now = Date.now();
    const listing = { id: 'mine' + (++this.world.exchangeSeq), kind: 'hero', main: true, status: 'active',
      hero: heroSnap, items: itemsSnap, stats: statsSnap, cp: statsSnap.cp, sellerName, price, fee, marketValue: mv, chance,
      listedAt: now, createdAt: now, expiresAt: now + EX_HERO_DURATION_MS,
      hireCount: 0, totalEarned: 0, hireFeeTotal: 0, unclaimedGold: 0 };
    ex.mine.push(listing);
    h.listed = true; h.listingId = listing.id;
    this.save();
    return { ok:true, fee, listing, name, sellerName, main: true, expiresAt: listing.expiresAt };
  },

  /* 가방의 영웅 등급 이상 장비를 거래소에 등록 */
  listGearForSale(uid, price) {
    const gd = this.srvItemGuard && this.srvItemGuard(); if (gd) return gd;
    if (this.exGuestLocked()) return this.exGuestLockedResult();
    const u = Number(uid);
    const bag = (this.inv && this.inv.bag) || [];
    const bi = bag.findIndex(it => it && Number(it.uid) === u);
    if (bi < 0) {
      const loc = this.ownerOf(u);
      if (loc && loc.where === 'equipped') return { ok:false, msg:'장착 중인 장비는 거래소에 등록할 수 없습니다 — 가방으로 해제 후 등록하세요' };
      return { ok:false, msg:'가방에 없는 장비입니다' };
    }
    const item = bag[bi];
    if ((item.grade | 0) < EX_GEAR_MIN_GRADE) return { ok:false, msg:'영웅 등급 이상 장비만 거래소에 등록할 수 있습니다' };
    const ex0 = this.ensureExchange();
    if (ex0.mine.some(l => this.exListingKind(l) === 'gear' && l.item && Number(l.item.uid) === u)) return { ok:false, msg:'이미 거래소에 등록된 장비입니다' };
    const activeGear0 = this.exMyActiveGearCount();
    if (activeGear0 >= EX_GEAR_LIST_MAX) return { ok:false, code:'EC409', msg:this.exGearListCapMsg(activeGear0) };
    const pc = this.exPriceCheck(price);
    if (!pc.ok) return pc;
    price = pc.price;
    const fee = exListFee(price);
    if (this.profile.gold < fee) return { ok:false, msg:`등록 수수료가 부족합니다 · 필요 ${fmt(fee)} G` };
    const mv = this.gearMarketValue(item);
    this.profile.gold -= fee;
    const sellerName = this.nickname();
    const name = this.displayName(item);
    const snap = JSON.parse(JSON.stringify(item));
    snap.isNew = false;
    bag.splice(bi, 1);
    const chance = exSaleChance(mv, price);
    const listing = { id: 'mine' + (++this.world.exchangeSeq), kind: 'gear', item: snap, sellerName, price, fee, marketValue: mv, chance, listedAt: Date.now() };
    ex0.mine.push(listing);
    this.save();
    return { ok:true, fee, listing, name, sellerName, kind: 'gear' };
  },

  /* called on every stage victory:
     · 장비 매물: 기존처럼 클리어당 확률(chance)로 1회성 판매 → 대금 즉시 입금
       고용 1회마다 hireCount +1 · totalEarned += price · unclaimedGold += price (등록자가 [내 매물]에서 수령) */
  /* called on every stage victory:
     · 장비 매물: 클리어당 확률(chance)로 1회성 판매 → 대금 즉시 입금
     · 메인 캐릭터 매물: 2026-12-30 자동 고용 시뮬레이션 전면 삭제 — 자동 고용·고용비 적립 없음 */
  rollMarketSales() {
    const ex = this.world && this.world.exchange;
    const sold = []; sold.hires = [];
    if (this.exServerMode && this.exServerMode()) { this.lastHires = []; return sold; }   /* 016: 서버 모드 거래소는 실매물 RPC 로만 */
    if (!ex || !Array.isArray(ex.mine) || !ex.mine.length) { this.lastHires = []; return sold; }
    this.refreshExchangeListings();
    ex.mine = ex.mine.filter(l => {
      if (!l) return false;
      if (this.exListingKind(l) === 'gear') {
        if (Math.random() < l.chance) {
          /* 2026-12-28: 장비 판매 수수료 10% — 구매자 지불 price 100%, 판매자 실수령 90% */
          const salePrice = Math.max(0, Math.floor(+l.price || 0));
          const saleFee = exGearSaleFee(salePrice), payout = salePrice - saleFee;
          sold.push(Object.assign({}, l, { saleFee, payout }));
          return false;
        }
        return true;
      }
      return true;
    });
    if (sold.length) {
      sold.forEach(l => { this.profile.gold += l.payout; });
      this.save();
    }
    this.lastHires = [];
    return sold;
  },

  /* [내 매물] 고용비 수령 — 미수령 실수령액(unclaimedGold, 수수료 10% 차감 후 90%)을 원자적으로 골드에 입금
     만료(expired)·취소(cancelled) 후에도 unclaimedGold > 0 이면 수령 가능. 추가 수수료 없음 */
  claimHireEarnings(listingId) {
    if (this.exGuestLocked()) return this.exGuestLockedResult();
    this.refreshExchangeListings();
    const ex = this.ensureExchange();
    const l = ex.mine.find(x => x && x.id === listingId);
    if (!l) return { ok:false, msg:'내 매물을 찾을 수 없습니다' };
    if (this.exListingKind(l) !== 'hero' || !this.isMainListing(l)) return { ok:false, msg:'고용비를 수령할 수 있는 매물이 아닙니다' };
    const amt = Math.max(0, Math.floor(+l.unclaimedGold || 0));
    if (amt <= 0) return { ok:false, msg:'수령할 고용비가 없습니다' };
    l.unclaimedGold = 0;
    l.lastClaimedAt = Date.now();
    this.profile.gold += amt;
    this.save();
    return { ok:true, gold: amt, hireFeeTotal: l.hireFeeTotal | 0, hireCount: l.hireCount | 0, totalEarned: l.totalEarned | 0, listingId: l.id, name: this.listingName(l) };
  },
  claimHeroHireEarnings(listingId) { return this.claimHireEarnings(listingId); },

  /* 만료·취소된 내 메인 매물 기록 정리 (미수령 고용비가 남아 있으면 삭제 차단) */
  removeListingRecord(id) {
    if (this.exGuestLocked()) return this.exGuestLockedResult();
    this.refreshExchangeListings();
    const ex = this.ensureExchange();
    const idx = ex.mine.findIndex(l => l && l.id === id);
    if (idx < 0) return { ok:false, msg:'기록을 찾을 수 없습니다' };
    const l = ex.mine[idx];
    if (this.exListingKind(l) !== 'hero' || !this.isMainListing(l)) return { ok:false, msg:'삭제할 수 없는 매물입니다' };
    if ((l.status || 'active') === 'active') return { ok:false, msg:'고용 중인 매물은 기록을 삭제할 수 없습니다 — 등록 취소 후 삭제하세요' };
    if ((l.unclaimedGold | 0) > 0) return { ok:false, msg:'미수령 고용비를 먼저 수령해야 기록을 삭제할 수 있습니다' };
    ex.mine.splice(idx, 1);
    this.save();
    return { ok:true };
  },

  cancelListing(id) {
    const gd = this.srvItemGuard && this.srvItemGuard(); if (gd) return gd;
    if (this.exGuestLocked()) return this.exGuestLockedResult();
    this.refreshExchangeListings();
    const ex = this.ensureExchange();
    const idx = ex.mine.findIndex(l => l && l.id === id);
    if (idx < 0) return { ok:false, msg:'등록 내역을 찾을 수 없습니다' };
    const l = ex.mine[idx];
    /* 장비 매물: 원래 uid·강화·옵션 그대로 가방으로 복귀 (가방 만석이면 아이템 증발 방지를 위해 취소 차단) */
    if (this.exListingKind(l) === 'gear') {
      if (!l.item) return { ok:false, msg:'등록된 장비 정보를 찾을 수 없습니다' };
      if (this.inv.bag.length >= this.bagMax()) return { ok:false, msg:`가방이 가득 찼습니다 (${this.inv.bag.length}/${this.bagMax()}) — 빈 칸을 만든 뒤 취소하세요` };
      const back = JSON.parse(JSON.stringify(l.item));
      back.isNew = false;
      this.inv.bag.push(back);
      ex.mine.splice(idx, 1);
      this.save();
      return { ok:true, kind: 'gear', name: this.displayName(back), uid: back.uid };
    }
    /* 메인 캐릭터 매물: 남은 기간 즉시 종료(수수료 환불 없음). 누적된 미수령 고용비는 보존 */
    if (this.isMainListing(l)) {
      if ((l.status || 'active') !== 'active') return { ok:false, msg: l.status === 'expired' ? '이미 만료된 매물입니다' : '이미 취소된 매물입니다' };
      l.status = 'cancelled'; l.cancelledAt = Date.now();
      if (this.party && this.party[0]) { this.party[0].listed = false; delete this.party[0].listingId; }
      const unclaimed = Math.max(0, Math.floor(+l.unclaimedGold || 0));
      /* 미수령 고용비가 없으면 기록 삭제, 있으면 수령 가능하도록 목록에 보존 */
      const kept = unclaimed > 0;
      if (!kept) ex.mine.splice(idx, 1);
      this.save();
      return { ok:true, kind: 'hero', main: true, slot: 0, name: this.listingName(l), status: 'cancelled', unclaimed, kept };
    }
    /* 하위 호환: 예전 규칙에서 등록된 NPC 용병 매물은 빈 고용 슬롯(1·2)으로만 복귀 — 절대 슬롯 0에 넣지 않는다 */
    const slot = !this.party[1] ? 1 : (!this.party[2] ? 2 : 0);
    if (!slot) return { ok:false, msg:'파티에 빈 슬롯이 없습니다' };
    const nh = this.normHero(l.hero, slot);
    if (nh && nh.origin === 'main') nh.origin = 'npc';
    this.party[slot] = nh;
    this.inv.equipped[slot] = emptyEquip();
    this.profile.alloc[slot] = zeroAlloc();
    ex.mine.splice(idx, 1);
    this.save();
    return { ok:true, kind: 'hero', slot, name: this.listingName(l) };
  },

  /* ---------------- world ---------------- */
  markSeen(key) {
    if (!key) return;
    if (!this.world.seen[key]) { this.world.seen[key] = 1; }
  },

  /* =========================================================
     CODEX v3 (2026-12-28)
     world.codex = { kills:{ [stageIdx]: count }, gear:{ [baseKey|grade|enh]: 1 }, claimed:{ [monsterKey]: 1 } }
     ========================================================= */
  ensureCodex() {
    if (!this.world) return { kills:{}, gear:{}, claimed:{} };
    let c = this.world.codex;
    if (!c || typeof c !== 'object') c = this.world.codex = {};
    if (!c.kills || typeof c.kills !== 'object' || Array.isArray(c.kills)) c.kills = {};
    if (!c.gear || typeof c.gear !== 'object' || Array.isArray(c.gear)) c.gear = {};
    if (!c.claimed || typeof c.claimed !== 'object' || Array.isArray(c.claimed)) c.claimed = {};
    return c;
  },

  codexGearKey(baseKey, grade, enh) { return baseKey + '|' + (grade | 0) + '|' + (enh | 0); },

  /* ---- manual gear-codex registration (2026-12-28 v2) ----
     Nothing is auto-collected any more: the player registers ONE entry by consuming ONE unequipped
     bag item whose baseKey + grade match the entry and whose enh >= the entry's enhancement checkpoint. */
  codexCandidates(entryId) {
    const e = GEAR_CODEX_MAP[entryId];
    if (!e) return [];
    const bag = (this.inv && Array.isArray(this.inv.bag)) ? this.inv.bag : [];
    return bag.filter(it => it && it.baseKey === e.baseKey && (it.grade | 0) === e.grade && (it.enh | 0) >= e.enh);
  },
  codexGearState(entryId) {
    const e = GEAR_CODEX_MAP[entryId]; if (!e) return 'none';
    const c = this.ensureCodex();
    if (c.gear[e.key]) return 'done';
    return this.codexCandidates(e.key).length ? 'ready' : 'none';
  },
  codexRegister(entryId, itemUid) {
    const e = GEAR_CODEX_MAP[entryId];
    if (!e) return { ok:false, msg:'도감 항목을 찾을 수 없습니다' };
    const c = this.ensureCodex();
    if (c.gear[e.key]) return { ok:false, msg:'이미 등록한 도감 항목입니다' };
    const bag = (this.inv && Array.isArray(this.inv.bag)) ? this.inv.bag : [];
    const cands = this.codexCandidates(e.key);
    if (!cands.length) return { ok:false, msg:'등록 조건에 맞는 가방 장비가 없습니다' };
    let uid = itemUid;
    if (uid != null) { if (!cands.some(it => it.uid === uid)) return { ok:false, msg:'등록할 수 없는 장비입니다' }; }
    else uid = cands[0].uid;
    const idx = bag.findIndex(it => it && it.uid === uid);
    if (idx < 0) return { ok:false, msg:'등록할 수 없는 장비입니다' };
    const item = bag.splice(idx, 1)[0];
    c.gear[e.key] = 1;
    /* 전설·신화 +15강(54개) 등록 보상 — 스탯 포인트 +1 P · 특성 포인트 +1 P 영구 획득 */
    const reward = isPlus15RewardEntry(e) ? Object.assign({}, CODEX_PLUS15_REWARD) : null;
    if (reward) {
      this.profile.statPts = (this.profile.statPts | 0) + reward.statPts;
      this.world.traitPts = this.traitAvail();
    }
    this._codexBonusCache = null;
    this.save();
    return { ok:true, entry:e, item, stat:e.stat, val:e.val, reward };
  },

  /* ---- drop info (실제 드롭 로직 기반 · 2026-12-28 티어 분리 + 지옥 곡선 동기화) ----
     · 베이스 티어 = 난이도 전용: 1티어(노멀) → 노멀에서만 · 2티어(하드) → 하드에서만 · 3티어(지옥) → 지옥에서만
     · hunt: stage clear rolls 2 drops (42% · 18% × party drop luck)
     · boss(X-10): +1 guaranteed drop, floored at min(bossMin, cap)
     · 노멀/하드: STAGES[].drops + 난이도 시프트(하드 +1) + 절대 게이트 dropGradeCap
     · 지옥: STAGES[].hellDrops 전용 곡선 (일반~신화 6등급 · 6-10 전설 10% · 신화 1%)
     · ad shop gear: 희귀(2) 이상 확정, rollGrade(progressStage) + 현재 난이도 티어 풀
     · exchange: 2026-12-30 AI 샘플 매물 삭제 — 거래소 획득 경로 없음 (유저 등록 매물만 거래) */
  itemDropInfo(baseKey, grade, diffIdx) {
    const B = ITEM_BASE[baseKey];
    if (!B) return null;
    const slot = B.slot, g = clamp(grade | 0, 0, 5), G = GRADES[g];
    const TI = ITEM_TIERS[B.tier];
    const d = clamp(diffIdx == null ? 0 : diffIdx | 0, 0, DIFFICULTIES.length - 1);
    const DM = DIFFICULTIES[d], shift = d === 2 ? 0 : (DM.dropTierShift | 0);
    const slotIdx = SLOT_KEYS.indexOf(slot);
    const slotName = (typeof SLOT !== 'undefined' && SLOT[slot]) ? SLOT[slot].name : slot;
    const matchesTier = (d === TI.diff);
    const weightsNoLuck = (st, dd) => {
      const ew = new Array(6).fill(0);
      if (dd === 2) {
        const hw = st.hellDrops || st.drops || [];
        for (let k = 0; k <= 5; k++) ew[k] = hw[k] || 0;
      } else {
        const cap = dropGradeCap(dd, st.id), sh = DIFFICULTIES[dd].dropTierShift | 0;
        for (let k = 0; k <= cap; k++) { const j = k - sh; if (j >= 0 && j <= 5) ew[k] = st.drops[j] || 0; }
      }
      return ew;
    };
    const gradeProb = (st, gg) => {
      if (!matchesTier) return 0;
      const cap = (d === 2) ? 5 : dropGradeCap(d, st.id);
      if (gg > cap) return 0;
      const ew = weightsNoLuck(st, d);
      const total = ew.reduce((a, b) => a + b, 0) || 1;
      return (ew[gg] || 0) / total;
    };
    const bossProbOf = (st, gg) => {
      if (!matchesTier) return 0;
      const cap = (d === 2) ? 5 : dropGradeCap(d, st.id);
      const ew = weightsNoLuck(st, d);
      const total = ew.reduce((a, b) => a + b, 0) || 1;
      const floor = Math.min(st.bossMin | 0, cap);
      let p = 0;
      for (let k = 0; k <= cap; k++) if (clamp(Math.max(floor, k), 0, 5) === gg) p += ew[k] / total;
      return p;
    };
    const compress = (subs) => {
      const out = []; let a = null, p = null;
      for (const v of subs) { if (a == null) { a = p = v; continue; } if (v === p + 1) { p = v; continue; } out.push(a === p ? String(a) : a + '~' + p); a = p = v; }
      if (a != null) out.push(a === p ? String(a) : a + '~' + p);
      return out.join(', ');
    };
    const regions = [];
    let huntStages = 0, huntMin = null, huntMax = null;
    for (let r = 0; r < REGION_DEFS.length; r++) {
      const stages = [];
      if (matchesTier) {
        for (let sub = 1; sub <= 10; sub++) {
          const si = r * 10 + (sub - 1), st = STAGES[si];
          const p = gradeProb(st, g);
          if (p > 0) stages.push({ code: st.code, sub, p: Math.round(p * 10000) / 100 });
        }
      }
      const bossSt = STAGES[r * 10 + 9];
      const bossProb = bossProbOf(bossSt, g);
      const bossMin = bossSt.bossMin | 0;
      if (stages.length) {
        huntStages += stages.length;
        const ps = stages.map(x => x.p);
        const mn = Math.min.apply(null, ps), mx = Math.max.apply(null, ps);
        huntMin = huntMin == null ? mn : Math.min(huntMin, mn);
        huntMax = huntMax == null ? mx : Math.max(huntMax, mx);
      }
      regions.push({
        regionIdx: r, name: REGION_DEFS[r].name,
        stages, rangeText: compress(stages.map(x => x.sub)),
        probMin: stages.length ? Math.min.apply(null, stages.map(x => x.p)) : 0,
        probMax: stages.length ? Math.max.apply(null, stages.map(x => x.p)) : 0,
        bossCode: bossSt.code, bossMin, bossMinName: GRADES[Math.min(5, bossMin)].name,
        bossProb: Math.round(bossProb * 10000) / 100, bossGuaranteed: bossProb > 0,
        bossName: bossSt.boss ? bossSt.boss.name : '',
      });
    }
    const adCap = d === 2 ? 5 : dropGradeCap(d, 59);
    const adShop = matchesTier && g >= AD_GEAR_MIN_GRADE && g <= adCap;
    /* 2026-12-30 AI 샘플 매물 삭제 — 거래소 드랍 경로 없음 (유저 등록 매물만 거래) */
    const exchange = [];
    return {
      baseKey, slot, slotName, grade: g, gradeName: G.name,
      tier: B.tier, tierLabel: TI.label, tierDiff: TI.diff,
      diff: d, diffKey: DM.key, diffName: DM.name, shift,
      matchesTier,
      regions, huntPossible: huntStages > 0, huntStages, huntProbMin: huntMin, huntProbMax: huntMax,
      adShop, adMinGrade: AD_GEAR_MIN_GRADE, exchange,
      anyPath: huntStages > 0 || adShop || exchange.length > 0,
    };
  },

  codexAddKill(stageIdx, count) {
    const c = this.ensureCodex();
    const k = String(clamp(stageIdx | 0, 0, STAGES.length - 1));
    const add = Math.max(1, Math.round(Number(count) || 1));
    c.kills[k] = Math.min(999999999, (c.kills[k] | 0) + add);
    return c.kills[k];
  },
  codexKills(stageIdx) { const c = this.ensureCodex(); return c.kills[String(stageIdx | 0)] | 0; },
  codexMonsterClaimed(e) { const c = this.ensureCodex(); return !!c.claimed[e.key]; },
  codexMonsterClaimable(e) { return !this.codexMonsterClaimed(e) && this.codexKills(e.stageIdx) >= e.need; },

  codexClaimMonster(key) {
    const e = MONSTER_CODEX_MAP[key];
    if (!e) return { ok:false, msg:'도감 항목을 찾을 수 없습니다' };
    const c = this.ensureCodex();
    if (c.claimed[e.key]) return { ok:false, msg:'이미 받은 보상입니다' };
    if (this.codexKills(e.stageIdx) < e.need) return { ok:false, msg:'아직 달성하지 못했습니다' };
    c.claimed[e.key] = 1;
    this.profile.statPts = (this.profile.statPts | 0) + (e.reward | 0);
    this.save();
    return { ok:true, reward: e.reward | 0, statPts: this.statPts() };
  },

  codexClaimAllMonsters() {
    const c = this.ensureCodex();
    let count = 0, pts = 0;
    for (const e of MONSTER_CODEX) {
      if (!c.claimed[e.key] && this.codexKills(e.stageIdx) >= e.need) {
        c.claimed[e.key] = 1; count++; pts += e.reward | 0;
      }
    }
    if (count > 0) {
      this.profile.statPts = (this.profile.statPts | 0) + pts;
      this.save();
    }
    return { ok: count > 0, count, pts };
  },

  codexClaimableCount() {
    let n = 0; for (const e of MONSTER_CODEX) if (this.codexMonsterClaimable(e)) n++;
    return n;
  },
  codexMonsterAchievedCount() {
    let n = 0; for (const e of MONSTER_CODEX) if (this.codexMonsterClaimed(e) || this.codexKills(e.stageIdx) >= e.need) n++;
    return n;
  },
  codexMonsterClaimedCount() {
    let n = 0; const c = this.ensureCodex(); for (const e of MONSTER_CODEX) if (c.claimed[e.key]) n++;
    return n;
  },
  codexGearOwnedCount() {
    let n = 0; const c = this.ensureCodex(); for (const e of GEAR_CODEX) if (c.gear[e.key]) n++;
    return n;
  },
  codexProgress() {
    const m = this.codexMonsterAchievedCount(), g = this.codexGearOwnedCount();
    const done = m + g, total = CODEX_TOTAL;
    return { done, total, monster: m, gear: g, monsterTotal: MONSTER_CODEX.length, gearTotal: GEAR_CODEX.length,
             pct: total ? Math.round(done / total * 1000) / 10 : 0 };
  },

  /* permanent party-wide stat bonus from every collected gear-codex entry (cached until a new entry is collected) */
  codexBonus() {
    if (this._codexBonusCache) return this._codexBonusCache;
    const c = this.ensureCodex();
    const out = { atk:0, matk:0, def:0, hp:0, acc:0, crit:0, critDmg:0, dodge:0, spd:0,
                  skillPct:0, goldPct:0, dropPct:0, str:0, dex:0, vit:0, int:0, luk:0 };
    for (const k in c.gear) {
      if (!c.gear[k]) continue;
      const e = GEAR_CODEX_MAP[k];
      if (!e) continue;
      out[e.stat] = (out[e.stat] || 0) + e.val;
    }
    for (const k in out) out[k] = Math.round(out[k] * 100) / 100;
    this._codexBonusCache = out;
    return out;
  },

  /* =========================================================
     DIFFICULTY  (2026-12-28)  world.diff · diffMax · diffCleared[3]
     normal = world.cleared (full stage list, legacy field) · hard/hell = linear max index
     ========================================================= */
  ensureDifficulty(rawWorld) {
    const w = this.world; if (!w) return;
    let dirty = false;
    if (!Array.isArray(w.diffCleared) || w.diffCleared.length !== 3) {
      /* legacy save: map world.cleared → diffCleared[0] */
      const maxN = (Array.isArray(w.cleared) && w.cleared.length) ? Math.max.apply(null, w.cleared) : -1;
      w.diffCleared = [maxN, -1, -1];
      dirty = true;
    }
    w.diffCleared = [0, 1, 2].map(i => clamp(Math.round(Number(w.diffCleared[i]) || 0), -1, STAGES.length - 1));
    const maxN = (Array.isArray(w.cleared) && w.cleared.length) ? Math.max.apply(null, w.cleared) : -1;
    if (maxN > w.diffCleared[0]) w.diffCleared[0] = maxN;
    let dm = clamp(Math.round(Number(w.diffMax) || 0), 0, DIFFICULTIES.length - 1);
    if (w.diffCleared[0] >= 59) dm = Math.max(dm, 1);   /* 노멀 6-10 클리어 → 하드 해금 */
    if (w.diffCleared[1] >= 59) dm = Math.max(dm, 2);   /* 하드 6-10 클리어 → 지옥 해금 */
    if (dm !== w.diffMax) { w.diffMax = dm; dirty = true; }
    const df = clamp(Math.round(Number(w.diff) || 0), 0, w.diffMax);
    if (df !== w.diff) { w.diff = df; dirty = true; }
    if (rawWorld && rawWorld.diff === undefined) dirty = true;
    return dirty;
  },
  diff() { return clamp((this.world && this.world.diff) | 0, 0, (this.world && this.world.diffMax) | 0); },
  diffInfo(d) { return DIFFICULTIES[clamp(d == null ? this.diff() : d | 0, 0, DIFFICULTIES.length - 1)]; },
  setDifficulty(d) {
    d = clamp(d | 0, 0, DIFFICULTIES.length - 1);
    const w = this.world;
    if (d > (w.diffMax | 0)) {
      const need = d === 1 ? '노멀 6-10 클리어 시 해금' : '하드 6-10 클리어 시 해금';
      return { ok:false, msg: need };
    }
    w.diff = d; this.save();
    return { ok:true, diff: d };
  },
  isStageCleared(stageIdx, d) {
    const di = clamp(d == null ? this.diff() : d | 0, 0, DIFFICULTIES.length - 1);
    if (di === 0) return this.world.cleared.includes(stageIdx);
    return (this.world.diffCleared[di] | 0) >= stageIdx;
  },
  highestClearedStage(d) {
    const di = clamp(d == null ? this.diff() : d | 0, 0, DIFFICULTIES.length - 1);
    if (di === 0) { const cl = this.world.cleared || []; return cl.length ? Math.max.apply(null, cl) : -1; }
    return (this.world.diffCleared[di] | 0);
  },
  /* clearStage(stageIdx, diff) → { first, unlock, gems }  (unlock: null | 1(하드) | 2(지옥))
     2026-12-29 다이아 경제: 최초 클리어 1회 한정 — 일반·엘리트(X-1~X-9) +5 다이아 · 보스(X-10) +50 다이아 (재도전 0) */
  clearStage(stageIdx, d) {
    const di = clamp(d == null ? this.diff() : d | 0, 0, DIFFICULTIES.length - 1);
    const w = this.world;
    let first = false, gems = 0;
    const st = STAGES[clamp(stageIdx | 0, 0, STAGES.length - 1)];
    const reward = (st && st.isBoss) ? BOSS_FIRST_CLEAR_GEMS : STAGE_FIRST_CLEAR_GEMS;
    if (di === 0) {
      this.addMainQuestClear(stageIdx);   /* 2026-12-31 메인 퀘스트 — 노멀 스테이지 클리어 횟수 누적 (반복 클리어 포함) */
      if (!w.cleared.includes(stageIdx)) {
        w.cleared.push(stageIdx);
        w.cleared.sort((a, b) => a - b);
        gems = reward;
        this.profile.gems = (Number(this.profile.gems) || 0) + gems;
        w.stats.stagesCleared = w.cleared.length;
        first = true;
      }
      const mx = w.cleared.length ? Math.max.apply(null, w.cleared) : -1;
      if (mx > w.diffCleared[0]) w.diffCleared[0] = mx;
    } else {
      if (stageIdx > (w.diffCleared[di] | 0)) {
        w.diffCleared[di] = stageIdx;
        gems = reward;
        this.profile.gems = (Number(this.profile.gems) || 0) + gems;
        first = true;
      }
    }
    let unlock = null;
    if (di === 0 && stageIdx >= 59 && (w.diffMax | 0) < 1) { w.diffMax = 1; unlock = 1; }
    if (di === 1 && stageIdx >= 59 && (w.diffMax | 0) < 2) { w.diffMax = 2; unlock = 2; }
    return { first, unlock, gems };
  },

  stageUnlocked(i, d) {
    const di = clamp(d == null ? this.diff() : d | 0, 0, DIFFICULTIES.length - 1);
    if (di > (this.world.diffMax | 0)) return false;
    if (i === 0) return true;
    return this.isStageCleared(i - 1, di);
  },

  unlockedCount(d) {
    const di = clamp(d == null ? this.diff() : d | 0, 0, DIFFICULTIES.length - 1);
    let n = 1;
    while (n < STAGES.length && this.isStageCleared(n - 1, di)) n++;
    return n;
  },

  regionUnlocked(r, d) {
    const di = clamp(d == null ? this.diff() : d | 0, 0, DIFFICULTIES.length - 1);
    if (di > (this.world.diffMax | 0)) return false;
    return r === 0 || this.isStageCleared(r * 10 - 1, di);
  },

  regionClearedCount(r) {
    const di = this.diff();
    if (di === 0) return countRegionCleared(this.world.cleared, r);
    let n = 0; const mx = this.world.diffCleared[di] | 0;
    for (let s = 0; s < 10; s++) if (r * 10 + s <= mx) n++;
    return n;
  },

  firstPlayableStage() {
    const di = this.diff();
    for (let i = 0; i < STAGES.length; i++) if (this.stageUnlocked(i, di) && !this.isStageCleared(i, di)) return i;
    return Math.max(0, Math.min(STAGES.length - 1, this.unlockedCount(di) - 1));
  },

  /* =========================================================
     2026-12-29 리텐션 — 7일 출석체크 & 일일 미션 5종 (KST 00:00 기준)
     · profile.attendance = { lastDate:'YYYY-MM-DD', cycle:0..6, total }  (cycle = 오늘 받을 1~7일차 인덱스)
     · profile.daily = { date:'YYYY-MM-DD', progress:{id:n}, claimed:{id:true}, bonusClaimed:false }
     ========================================================= */
  ensureAttendance() {
    if (!this.profile) return { lastDate:'', cycle:0, total:0 };
    let a = this.profile.attendance;
    if (!a || typeof a !== 'object' || Array.isArray(a)) a = this.profile.attendance = {};
    if (typeof a.lastDate !== 'string') a.lastDate = '';
    a.cycle = clamp(Math.floor(Number(a.cycle) || 0), 0, ATTENDANCE_REWARDS.length - 1);
    a.total = Math.max(0, Math.floor(Number(a.total) || 0));
    return a;
  },
  attendanceInfo(now) {
    const a = this.ensureAttendance();
    const today = kstDateKey(now);
    const claimedToday = a.lastDate === today;
    return { cycle: a.cycle, day: a.cycle + 1, claimedToday, claimable: !claimedToday, today, total: a.total, rewards: ATTENDANCE_REWARDS };
  },
  claimAttendance(now) {
    if (!this.profile) return { ok:false, msg:'저장된 데이터가 없습니다' };
    const a = this.ensureAttendance();
    const today = kstDateKey(now);
    if (a.lastDate === today) return { ok:false, code:'dup', msg:'오늘 출석 보상은 이미 받았습니다' };
    const idx = a.cycle;
    const rw = ATTENDANCE_REWARDS[idx];
    if (!rw) return { ok:false, msg:'출석 보상을 찾을 수 없습니다' };
    this.profile.gold = (Number(this.profile.gold) || 0) + (rw.gold || 0);
    this.profile.gems = (Number(this.profile.gems) || 0) + (rw.gems || 0);
    a.lastDate = today;
    a.total = (a.total | 0) + 1;
    a.cycle = (idx + 1) % ATTENDANCE_REWARDS.length;   /* 7일차 다음 날 → 1일차 순환 */
    this.save();
    return { ok:true, day: rw.day, gold: rw.gold || 0, gems: rw.gems || 0, cycleAfter: a.cycle, total: a.total };
  },
  /* ---------- 2026-12-29 퀴스트: 일일(KST 00:00) · 주간(KST 월요일 00:00) · 월간(KST 매월 1일 00:00) ----------
     profile.daily   = { date:'YYYY-MM-DD', progress, claimed, bonusClaimed }
     profile.weekly  = { week:'YYYY-MM-DD'(월요일), progress, claimed, bonusClaimed }
     profile.monthly = { month:'YYYY-MM', progress, claimed, bonusClaimed }   (구세이브 자동 생성) */
  _ensureQuestPeriod(kind, keyField, keyVal, missions, now, checkReset) {
    if (!this.profile) return null;
    const storeName = kind === 'daily' ? 'daily' : (kind === 'weekly' ? 'weekly' : 'monthly');
    let d = this.profile[storeName];
    let dirty = false;
    if (!d || typeof d !== 'object' || Array.isArray(d)) { d = this.profile[storeName] = {}; dirty = true; }
    if (checkReset && d[keyField] !== keyVal) {
      d[keyField] = keyVal; d.progress = {}; d.claimed = {}; d.bonusClaimed = false; dirty = true;
    }
    if (d[keyField] == null) { d[keyField] = keyVal; dirty = true; }
    if (!d.progress || typeof d.progress !== 'object' || Array.isArray(d.progress)) { d.progress = {}; dirty = true; }
    if (!d.claimed || typeof d.claimed !== 'object' || Array.isArray(d.claimed)) { d.claimed = {}; dirty = true; }
    d.bonusClaimed = !!d.bonusClaimed;
    for (const m of missions) {
      const pv = clamp(Math.floor(Number(d.progress[m.id]) || 0), 0, m.target);
      if (d.progress[m.id] !== pv) { d.progress[m.id] = pv; dirty = true; }
      d.claimed[m.id] = !!d.claimed[m.id];
    }
    if (dirty) { try { this.save(); } catch (e) {} }
    return d;
  },
  ensureDaily(now) {
    return this._ensureQuestPeriod('daily', 'date', kstDateKey(now), DAILY_MISSIONS, now, true);
  },
  ensureWeekly(now) {
    return this._ensureQuestPeriod('weekly', 'week', kstWeekKey(now), WEEKLY_MISSIONS, now, true);
  },
  ensureMonthly(now) {
    return this._ensureQuestPeriod('monthly', 'month', kstMonthKey(now), MONTHLY_MISSIONS, now, true);
  },
  _questDef(kind) {
    if (kind === 'weekly') return { kind:'weekly', missions: WEEKLY_MISSIONS, bonus: WEEKLY_BONUS_REWARD };
    if (kind === 'monthly') return { kind:'monthly', missions: MONTHLY_MISSIONS, bonus: MONTHLY_BONUS_REWARD };
    return { kind:'daily', missions: DAILY_MISSIONS, bonus: DAILY_BONUS_REWARD };
  },
  questInfo(kind, now) {
    if (kind !== 'weekly' && kind !== 'monthly') kind = 'daily';
    const def = this._questDef(kind);
    const d = kind === 'weekly' ? this.ensureWeekly(now) : (kind === 'monthly' ? this.ensureMonthly(now) : this.ensureDaily(now));
    if (!d) return null;
    const missions = def.missions.map(m => {
      const progress = clamp(d.progress[m.id] | 0, 0, m.target);
      const claimed = !!d.claimed[m.id];
      const done = progress >= m.target;
      return { id:m.id, name:m.name, short:m.short, target:m.target, progress, claimed, done, claimable: done && !claimed, gold:m.gold || 0, gems:m.gems || 0 };
    });
    const doneCount = missions.filter(m => m.done).length;
    const claimedCount = missions.filter(m => m.claimed).length;
    const resetMs = kind === 'weekly' ? kstWeekResetMs(now) : (kind === 'monthly' ? kstMonthResetMs(now) : kstDayResetMs(now));
    return { kind, date: kind === 'daily' ? d.date : undefined, week: kind === 'weekly' ? d.week : undefined, month: kind === 'monthly' ? d.month : undefined,
             resetMs, missions, doneCount, claimedCount, total: missions.length,
             bonus: { claimable: claimedCount === missions.length && !d.bonusClaimed, claimed: !!d.bonusClaimed, gold: def.bonus.gold, gems: def.bonus.gems, progress: claimedCount } };
  },
  dailyInfo(now) { return this.questInfo('daily', now); },
  weeklyInfo(now) { return this.questInfo('weekly', now); },
  monthlyInfo(now) { return this.questInfo('monthly', now); },
  /* 미션 진행 누적 — id: adventure|kills|enhance|salvage|challenge · 일일·주간·월간 3곳에 동시 누적 (각 target 까지만) */
  addDailyProgress(id, n) {
    if (!this.profile) return 0;
    if (this.exServerMode && this.exServerMode()) return 0;   /* 016: 서버 모드 미션 진행은 서버가 기록한다 */
    const addN = Math.max(0, Math.floor(Number(n) || 1));
    const bump = (d, missions) => {
      if (!d) return;
      const m = missions.find(x => x.id === id); if (!m) return;
      const cur = clamp(d.progress[id] | 0, 0, m.target);
      if (cur >= m.target) return;
      d.progress[id] = clamp(cur + addN, 0, m.target);
    };
    const d = this.ensureDaily(), w = this.ensureWeekly(), mo = this.ensureMonthly();
    bump(d, DAILY_MISSIONS); bump(w, WEEKLY_MISSIONS); bump(mo, MONTHLY_MISSIONS);
    try { this.save(); } catch (e) {}
    return d ? clamp(d.progress[id] | 0, 0, (DAILY_MISSIONS.find(x => x.id === id) || { target:0 }).target) : 0;
  },
  claimQuestMission(kind, id, now) {
    if (kind !== 'weekly' && kind !== 'monthly') kind = 'daily';
    const def = this._questDef(kind);
    const d = kind === 'weekly' ? this.ensureWeekly(now) : (kind === 'monthly' ? this.ensureMonthly(now) : this.ensureDaily(now));
    const m = def.missions.find(x => x.id === id);
    if (!d || !m) return { ok:false, msg:'미션을 찾을 수 없습니다' };
    if (d.claimed[id]) return { ok:false, code:'dup', msg:'이미 수령한 미션입니다' };
    if ((d.progress[id] | 0) < m.target) return { ok:false, code:'todo', msg:'아직 완료하지 않은 미션입니다' };
    d.claimed[id] = true;
    this.profile.gold = (Number(this.profile.gold) || 0) + (m.gold || 0);
    this.profile.gems = (Number(this.profile.gems) || 0) + (m.gems || 0);
    this.save();
    return { ok:true, kind, id, gold:m.gold || 0, gems:m.gems || 0 };
  },
  claimQuestBonus(kind, now) {
    if (kind !== 'weekly' && kind !== 'monthly') kind = 'daily';
    const def = this._questDef(kind);
    const d = kind === 'weekly' ? this.ensureWeekly(now) : (kind === 'monthly' ? this.ensureMonthly(now) : this.ensureDaily(now));
    if (!d) return { ok:false, msg:'저장된 데이터가 없습니다' };
    if (d.bonusClaimed) return { ok:false, code:'dup', msg:'이미 수령한 보너스 상자입니다' };
    if (!def.missions.every(m => d.claimed[m.id])) return { ok:false, code:'todo', msg:'5/5 미션 보상을 모두 받은 뒤 열립니다' };
    d.bonusClaimed = true;
    this.profile.gold = (Number(this.profile.gold) || 0) + def.bonus.gold;
    this.profile.gems = (Number(this.profile.gems) || 0) + def.bonus.gems;
    this.save();
    return { ok:true, kind, gold: def.bonus.gold, gems: def.bonus.gems };
  },
  claimDailyMission(id) { return this.claimQuestMission('daily', id); },
  claimDailyBonus() { return this.claimQuestBonus('daily'); },
  claimWeeklyMission(id) { return this.claimQuestMission('weekly', id); },
  claimWeeklyBonus() { return this.claimQuestBonus('weekly'); },
  claimMonthlyMission(id) { return this.claimQuestMission('monthly', id); },
  claimMonthlyBonus() { return this.claimQuestBonus('monthly'); },
  /* 로비 `일일` 버튼 배지 — 오늘 수령 가능한 건수(출석 1 + 완료 미션 + 5/5 보너스) */
  dailyClaimableCount(now) {
    if (!this.profile) return 0;
    const a = this.attendanceInfo(now), d = this.dailyInfo(now);
    let n = a.claimable ? 1 : 0;
    if (d) n += d.missions.filter(m => m.claimable).length + (d.bonus.claimable ? 1 : 0);
    return n;
  },
  /* 일일·주간·월간 퀴스트 탭별 수령 가능 건수 (build 2026123104: 임무 모달은 출석·일일·주간·월간 4탭만 집계 — 메인은 로비 미니 트래커가 단독 표시) */
  questClaimableCount(kind, now) {
    if (!this.profile) return 0;
    if (kind) { const q = this.questInfo(kind, now); return q ? q.missions.filter(m => m.claimable).length + (q.bonus.claimable ? 1 : 0) : 0; }
    let n = 0;
    for (const k of ['daily','weekly','monthly']) { const q = this.questInfo(k, now); if (q) n += q.missions.filter(m => m.claimable).length + (q.bonus.claimable ? 1 : 0); }
    return n;
  },
  /* 로비 `임무` 버튼 배지 — 출석 + 일일 + 주간 + 월간 수령 가능 건수 합 */
  questTotalClaimableCount(now) {
    if (!this.profile) return 0;
    const a = this.attendanceInfo(now);
    return (a.claimable ? 1 : 0) + this.questClaimableCount(null, now);
  },
  /* 2026-12-30 퀘스트 보상 일괄 수령 — 출석 + 일일/주간/월간의 수령 가능한 미션과 5/5 완료 보너스 상자를
     기존 개별 수령 로직(claimAttendance · claimQuestMission · claimQuestBonus)으로 순서대로 수령한다.
     → 중복 수령·미완료 미션 차단은 각 메서드가 그대로 검증. 골드·다이아 합산을 반환. */
  claimAllQuests(now) {
    const out = { ok:false, count:0, gold:0, gems:0, attendance:0, missions:0, bonuses:0 };
    if (!this.profile) return out;
    const a = this.claimAttendance(now);
    if (a.ok) { out.count++; out.attendance++; out.gold += a.gold || 0; out.gems += a.gems || 0; }
    for (const kind of ['daily', 'weekly', 'monthly']) {
      const q = this.questInfo(kind, now);
      if (!q) continue;
      for (const m of q.missions) {
        if (!m.claimable) continue;
        const r = this.claimQuestMission(kind, m.id, now);
        if (r.ok) { out.count++; out.missions++; out.gold += r.gold || 0; out.gems += r.gems || 0; }
      }
      const q2 = this.questInfo(kind, now);
      if (q2 && q2.bonus.claimable) {
        const b = this.claimQuestBonus(kind, now);
        if (b.ok) { out.count++; out.bonuses++; out.gold += b.gold || 0; out.gems += b.gems || 0; }
      }
    }
    out.ok = out.count > 0;
    return out;
  },

  /* =========================================================
     2026-12-31 (build 2026123103 · 로비 미니 트래커 2026123104) 메인 퀘스트 12단계 — 노멀 1-5 ~ 6-10 · 리셋 없음
     · profile.mainQuestCounts = { '1-5': n, ... }  (노멀 스테이지 클리어 횟수)
     · profile.mainQuestClaimed = { '1-5': true, ... }
     · 임무 모달 4탭과 별개로 로비 우상단 미니 트래커가 첫 미수령 단계 1건을 표시·클릭 처리한다
     · 기존 유저 호환: world.cleared에 이미 있는 스테이지는 1회 클리어로 인정 (N-10 보스 즉시 수령)
     ========================================================= */
  ensureMainQuest() {
    const p = this.profile;
    if (!p) return { counts:{}, claimed:{} };
    if (!p.mainQuestCounts || typeof p.mainQuestCounts !== 'object' || Array.isArray(p.mainQuestCounts)) p.mainQuestCounts = {};
    if (!p.mainQuestClaimed || typeof p.mainQuestClaimed !== 'object' || Array.isArray(p.mainQuestClaimed)) p.mainQuestClaimed = {};
    return { counts:p.mainQuestCounts, claimed:p.mainQuestClaimed };
  },
  addMainQuestClear(stageIdx) {
    if (!this.profile) return;
    const st = STAGES[clamp(stageIdx | 0, 0, STAGES.length - 1)];
    if (!st) return;
    const m = this.ensureMainQuest();
    const cleared = (this.world && Array.isArray(this.world.cleared)) ? this.world.cleared : [];
    /* 기존 유저 호환: world.cleared에만 있던 스테이지는 1회 클리어로 시드한 뒤 +1 (1/5 → 5/5 횟수가 어긋나지 않게) */
    const cur = Math.max(0, Math.floor(Number(m.counts[st.code]) || 0), cleared.includes(st.id) ? 1 : 0);
    m.counts[st.code] = Math.min(cur + 1, 99999);
  },
  mainQuestInfo() {
    if (!this.profile) return null;
    const m = this.ensureMainQuest();
    const cleared = (this.world && Array.isArray(this.world.cleared)) ? this.world.cleared : [];
    const steps = MAIN_QUEST_STEPS.map(s => {
      let stored = Math.max(0, Math.floor(Number(m.counts[s.code]) || 0));
      const clearedOnce = cleared.includes(s.stageIdx) ? 1 : 0;   /* 구세이브 호환 — 이미 클리어한 기록도 1회로 인정 */
      if (clearedOnce && stored === 0) { stored = 1; m.counts[s.code] = 1; }
      const progress = clamp(Math.max(stored, clearedOnce), 0, s.target);
      const claimed = !!m.claimed[s.id];
      const done = progress >= s.target;
      return { id:s.id, code:s.code, name:s.name, stepName:s.name, stageIdx:s.stageIdx, boss:!!s.isBoss, target:s.target,
               progress, claimed, done, claimable: done && !claimed, gold:s.gold || 0, gems:s.gems || 0 };
    });
    const claimedCount = steps.filter(s => s.claimed).length;
    const claimableCount = steps.filter(s => s.claimable).length;
    return { kind:'main', steps, total:steps.length, claimedCount, claimableCount,
             doneCount: steps.filter(s => s.done).length, resetMs: 0 };
  },
  claimMainQuest(id) {
    if (!this.profile) return { ok:false, msg:'저장된 데이터가 없습니다' };
    const q = this.mainQuestInfo();
    const s = q && q.steps.find(x => x.id === id);
    if (!s) return { ok:false, msg:'메인 퀘스트를 찾을 수 없습니다' };
    if (s.claimed) return { ok:false, code:'dup', msg:'이미 수령한 메인 퀘스트입니다' };
    if (!s.done) return { ok:false, code:'todo', msg:'아직 완료하지 않은 메인 퀘스트입니다' };
    const m = this.ensureMainQuest();
    m.claimed[id] = true;
    this.profile.gold = (Number(this.profile.gold) || 0) + (s.gold || 0);
    this.profile.gems = (Number(this.profile.gems) || 0) + (s.gems || 0);
    this.save();
    return { ok:true, kind:'main', id, gold:s.gold || 0, gems:s.gems || 0 };
  },

  /* =========================================================
     2026-12-29 장비 옵션 재설정(리롤) — 등급별 다이아(gem_icon.png) · 기본 능력치·강화 +N·스킬 보존, 랜덤 옵션만 재굴림
     비용: 일반 2 · 매직 3 · 희귀 5 · 영웅 10 · 전설 20 · 신화 30 다이아
     ========================================================= */
  rerollCostOf(item) { return REROLL_GEM_COST[clamp((item && item.grade) | 0, 0, 5)]; },
  rerollOption(item, opts) {
    const gd = this.srvItemGuard && this.srvItemGuard(); if (gd) return gd;
    if (!item) return { ok:false, msg:'재설정할 장비가 없습니다' };
    const loc = this.ownerOf(item.uid);
    if (loc && loc.where === 'equipped' && this.isReadOnlyHero(loc.hero)) return { ok:false, msg:'고용한 캐릭터의 장비는 옵션을 재설정할 수 없습니다 (읽기 전용 · 고용 고정)' };
    const cost = this.rerollCostOf(item);
    const paid = !!(opts && opts.paid);   /* 016 서버 모드: 다이아 차감은 서버 rpc_reroll_option 이 먼저 완료 */
    if (!paid) {
      const gems = Math.max(0, Math.floor(Number(this.profile.gems) || 0));
      if (gems < cost) return { ok:false, code:'gem', cost, gems, msg:`다이아가 부족합니다 · 필요 ${cost} 다이아` };
      this.profile.gems = gems - cost;
    }
    const before = (item.bonus || []).map(b => ({ k:b.k, v:b.v }));
    this.rerollBonus(item);
    this.save();
    return { ok:true, cost, gems: this.profile.gems, before, after: (item.bonus || []).map(b => ({ k:b.k, v:b.v })), item };
  },

  /* =========================================================
     2026-12-30 v1.1.0 PVP (결투장) — 실유저 3인 파티 스냅샷 기반 비동기 매칭
     · AI 라이벌 100명 사다리 완전 제거 — 상대는 Supabase pvp_rankings 실유저 스냅샷만.
     · world.pvp = { rating, rank, weekKey, pvpLastSettledWeek, pending:{week,rank,gold}|null, claimedWeeks:{},
                     daily:{date, used}, record:{wins,losses,best},
                     server:{ loaded, loading, error, open, openAt, weekKey, my, near[], rows[], pending } }
     · 시즌 오픈(2027-01-04 00:00 KST) 전에는 `DB 종합중` 잠금 — 미리보기 버튼 없음.
     · 서버 미연결: 가짜 봇 이름 0 — "불러오는 중" 또는 본인 행만 정직 표시.
     ========================================================= */
  /* 2026-12-29 결투장 시즌 오픈 스위치 — PVP_OPEN_AT_KST(출시일 기준 차주 월요일 00:00 KST) 전에는 `DB 종합중`으로 잠금. */
  pvpSeasonOpen(now) {
    const lk = pvpLockInfo(now);
    return !lk.locked;
  },
  pvpLockState(now) { return pvpLockInfo(now); },
  /* 시즌 첫 주 키 — PVP_OPEN_AT_KST 가 속한 주(월요일 00:00 KST). 이 주 이전의 주간은 정산하지 않는다. */
  pvpSeasonStartWeek() {
    const openAt = (typeof pvpOpenAtMs === 'function') ? pvpOpenAtMs() : 0;
    return openAt ? kstWeekKey(openAt) : '';
  },
  pvpServerMode() { return this.exServerMode(); },
  ensurePvp() {
    const w = this.world; if (!w) return null;
    let p = w.pvp;
    if (!p || typeof p !== 'object' || Array.isArray(p)) p = w.pvp = {};
    /* v1.1.0: 구세이브의 AI 라이벌 100명 제거 (가짜 이름 절대 표시 금지) */
    if ('rivals' in p) delete p.rivals;
    const wk = kstWeekKey();
    const today = kstDateKey();
    if (!(Number(p.rating) >= 0)) p.rating = PVP_BASE_RATING;
    p.rating = Math.max(0, Math.round(Number(p.rating) || 0));
    if (!(Number(p.rank) >= 1)) p.rank = PVP_MAX_RANK;
    p.rank = clamp(Math.round(Number(p.rank) || PVP_MAX_RANK), 1, PVP_MAX_RANK);
    if (!p.claimedWeeks || typeof p.claimedWeeks !== 'object' || Array.isArray(p.claimedWeeks)) p.claimedWeeks = {};
    if (!p.daily || typeof p.daily !== 'object' || Array.isArray(p.daily)) p.daily = { date: today, used: 0 };
    if (p.daily.date !== today) p.daily = { date: today, used: 0 };
    p.daily.used = clamp(Math.floor(Number(p.daily.used) || 0), 0, PVP_DAILY_MAX);
    if (!p.record || typeof p.record !== 'object' || Array.isArray(p.record)) p.record = { wins: 0, losses: 0, best: p.rank };
    if (!(Number(p.record.best) >= 1)) p.record.best = p.rank;
    const seasonWk = this.pvpSeasonStartWeek();
    /* 시즌 오픈 전 주의 pending 잔재는 제거 — 500,000 G 정산 대기 생성·수령 차단 */
    if (p.pending && seasonWk && String(p.pending.week || '') < seasonWk) p.pending = null;
    if (!p.weekKey) {
      p.weekKey = wk;
      p.pvpLastSettledWeek = null;
      if (p.pending === undefined) p.pending = null;
      p.seasonStart = wk;
    } else if (p.weekKey !== wk) {
      /* 로컬 모드에서만 구세이브 주간 정산 — 서버 모드에서는 서버(pvp_view / settle_week)가 정산한다 */
      if (!this.pvpServerMode()) {
        const ended = p.weekKey;
        if ((!seasonWk || ended >= seasonWk) && ended > String(p.pvpLastSettledWeek || '')) {
          const gold = pvpWeeklyReward(p.rank);
          if (p.pending && p.pending.gold > 0) { p.pending.gold += gold; p.pending.week = ended; p.pending.rank = p.rank; }
          else p.pending = { week: ended, rank: p.rank, gold };
          p.pvpLastSettledWeek = ended;
        }
      }
      p.weekKey = wk;
    }
    if (!p.server || typeof p.server !== 'object' || Array.isArray(p.server)) {
      p.server = { loaded: false, loading: false, error: '', open: null, openAt: '', weekKey: '', my: null, near: [], rows: [], pending: null,
        seasonKey: '', seasonStartAt: '', seasonEndAt: '', seasonDays: PVP_SEASON_DAYS, settledSeasons: {}, lastSettledWeek: null };
    }
    if (!Array.isArray(p.server.near)) p.server.near = [];
    if (!Array.isArray(p.server.rows)) p.server.rows = [];
    return p;
  },
  pvpRank() { const p = this.ensurePvp(); return (p && p.server && p.server.my && p.server.loaded) ? (p.server.my.rank | 0) : (p ? p.rank : PVP_MAX_RANK); },
  pvpRating() { const p = this.ensurePvp(); return (p && p.server && p.server.my && p.server.loaded) ? (p.server.my.rating | 0) : (p ? p.rating : PVP_BASE_RATING); },
  pvpDailyUsed() { const p = this.ensurePvp(); if (p && p.server && p.server.my && p.server.loaded) return Math.max(0, p.server.my.daily_used | 0); return p ? p.daily.used : 0; },
  pvpDailyRemaining() {
    const p = this.ensurePvp();
    if (p && p.server && p.server.my && p.server.loaded && p.server.my.daily_remaining != null) {
      return Math.max(0, p.server.my.daily_remaining | 0);
    }
    return Math.max(0, PVP_DAILY_FREE - this.pvpDailyUsed());
  },
  pvpDailyMax() {
    const p = this.ensurePvp();
    if (p && p.server && p.server.my && p.server.loaded) {
      return clamp(Math.floor(Number(p.server.my.daily_max) || PVP_DAILY_FREE + (Number(p.server.my.daily_ad_extra) || 0)), PVP_DAILY_FREE, PVP_DAILY_MAX);
    }
    return PVP_DAILY_FREE;
  },
  pvpAdExtraLeft() {
    const p = this.ensurePvp();
    if (p && p.server && p.server.my && p.server.loaded && p.server.my.ad_extra_left != null) return Math.max(0, p.server.my.ad_extra_left | 0);
    return PVP_DAILY_AD_EXTRA;
  },
  pvpNear() { const p = this.ensurePvp(); return (p && p.server && Array.isArray(p.server.near)) ? p.server.near : []; },
  pvpCanChallenge(idx) {
    if (!this.pvpSeasonOpen()) return { ok:false, code:'locked', msg:'DB 종합중 — 결투장 오픈 전입니다' };
    if (!this.pvpServerMode()) return { ok:false, code:'noserver', msg:'결투장 데이터를 불러오는 중입니다' };
    const p = this.ensurePvp();
    if (!p.server.loaded) return { ok:false, code:'loading', msg:'결투장 데이터를 불러오는 중입니다' };
    if (p.server.my && p.server.my.has_snapshot === false) return { ok:false, code:'defense', msg:'먼저 방어 파티를 등록해 주세요' };
    const opp = p.server.near[idx];
    if (!opp) return { ok:false, code:'none', msg:'상대를 찾을 수 없습니다' };
    if (this.pvpDailyRemaining() <= 0) return { ok:false, code:'limit', msg:'오늘 도전 횟수를 모두 사용했습니다' };
    if (opp.rank < p.rank - PVP_CHALLENGE_RANGE) return { ok:false, code:'range', msg:`${PVP_CHALLENGE_RANGE}위 위까지만 도전할 수 있습니다` };
    return { ok:true, opp };
  },
  /* 구 동기 API 호환 — 실제 결투는 UI.pvpChallenge(서버 begin_match) 가 처리한다 */
  pvpStartChallenge(idx) {
    const chk = this.pvpCanChallenge(idx);
    if (!chk.ok) return chk;
    return { ok:false, code:'server', msg:'서버에서 결투를 준비합니다', opp: chk.opp };
  },
  /* 실유저 방어 파티 스냅샷 (3인 파티 — 서버 pvp_rankings.snapshot 으로 전송) */
  pvpDefenseSnapshot() {
    if (!this.party || !this.profile) return null;
    const heroes = [];
    for (let i = 0; i < 3; i++) {
      const h = this.party[i]; if (!h) continue;
      const st = this.heroStats(i) || {};
      const lvl = this.heroLvl(i);
      const stat = {};
      ['atk','matk','maxHp','hp','def','mdef','spd','crit','critDmg','acc','dodge','drain','str','dex','vit','int','luk'].forEach(k => {
        if (st[k] != null) stat[k] = Math.round(Number(st[k]) * 10) / 10;
      });
      heroes.push({ cls: h.cls, name: this.heroName(i), lvl, job: h.cls,
        power: Math.max(1, Math.round(this.heroPower(st) || 0)), stats: stat });
    }
    const main = this.party[0];
    return { nickname: this.nickname(), job: main ? main.cls : null, level: this.profile.level | 0,
      cp: Math.max(0, Math.round(this.cp() || 0)), heroes };
  },
  pvpApplyServer(v) {
    const p = this.ensurePvp(); if (!p || !v) return p;
    const s = p.server;
    s.loaded = true; s.loading = false; s.error = '';
    s.open = !!v.open; s.openAt = v.openAt || ''; s.weekKey = v.weekKey || '';
    s.my = v.my || null; s.near = Array.isArray(v.near) ? v.near : []; s.rows = Array.isArray(v.rows) ? v.rows : [];
    s.pending = v.pending || null;
    if (v.my) {
      p.rank = clamp(Math.round(Number(v.my.rank) || PVP_MAX_RANK), 1, PVP_MAX_RANK);
      p.rating = Math.max(0, Math.round(Number(v.my.rating) || 0));
      p.daily = { date: kstDateKey(), used: clamp(Math.floor(Number(v.my.daily_used) || 0), 0, PVP_DAILY_MAX) };
      p.record = { wins: v.my.wins | 0, losses: v.my.losses | 0, best: Math.min(p.record.best | 0 || p.rank, p.rank) };
    }
    if (v.pending) p.pending = { week: v.pending.week, rank: v.pending.rank | 0, gold: Number(v.pending.gold) || 0 };
    else if (s.open) p.pending = null;
    if (v.claimedWeeks && typeof v.claimedWeeks === 'object') p.claimedWeeks = v.claimedWeeks;
    if (v.weekKey) p.weekKey = v.weekKey;
    if (v.seasonKey) s.seasonKey = v.seasonKey;
    if (v.seasonStartAt) s.seasonStartAt = v.seasonStartAt;
    if (v.seasonEndAt) s.seasonEndAt = v.seasonEndAt;
    if (v.seasonDays) s.seasonDays = v.seasonDays | 0;
    if (v.settledSeasons && typeof v.settledSeasons === 'object') s.settledSeasons = v.settledSeasons;
    s.lastSettledWeek = v.lastSettledWeek || null;
    try { this.save(true); } catch (e) {}
    return p;
  },
  pvpApplyFinish(r) {
    const p = this.ensurePvp(); if (!p || !r) return p;
    const dmax = clamp(Math.floor(Number(r.dailyMax) || PVP_DAILY_MAX), PVP_DAILY_FREE, PVP_DAILY_MAX);
    p.rank = clamp(Math.round(Number(r.rankAfter) || p.rank), 1, PVP_MAX_RANK);
    p.rating = Math.max(0, Math.round(Number(r.ratingAfter) || p.rating));
    p.daily = { date: kstDateKey(), used: clamp(Math.floor(Number(r.dailyUsed) || 0), 0, PVP_DAILY_MAX) };
    p.record = { wins: r.wins | 0, losses: r.losses | 0, best: Math.min(p.record.best | 0 || p.rank, p.rank) };
    if (p.server && p.server.my) {
      p.server.my.rank = p.rank; p.server.my.rating = p.rating;
      p.server.my.daily_used = p.daily.used; p.server.my.daily_remaining = Math.max(0, dmax - p.daily.used);
      p.server.my.daily_max = dmax;
      if (r.dailyRemaining != null) p.server.my.daily_remaining = Math.max(0, Number(r.dailyRemaining) | 0);
      p.server.my.weekly_gold = Number(r.weeklyGold) || p.server.my.weekly_gold || 0;
      p.server.my.wins = p.record.wins; p.server.my.losses = p.record.losses;
    }
    try { this.save(true); } catch (e) {}
    return p;
  },
  /* 시즌 종료까지 남은 ms — 서버 seasonEndAt 우선, 없으면 다음 월요일 00:00 KST */
  pvpSeasonEndMs(now) {
    const p = this.ensurePvp();
    const iso = p && p.server && p.server.seasonEndAt;
    if (iso) { const t = Date.parse(iso); if (Number.isFinite(t)) return Math.max(0, t - (now == null ? Date.now() : +now)); }
    return kstWeekResetMs(now);
  },
  /* 지난 시즌 우편 정산 최신 1건 (settledSeasons 원장) */
  pvpSettledLatest() {
    const p = this.ensurePvp();
    const m = (p && p.server && p.server.settledSeasons) || {};
    const keys = Object.keys(m).sort();
    if (!keys.length) return null;
    const k = keys[keys.length - 1];
    const e = m[k] || {};
    return { seasonKey: k, rank: e.rank | 0, gold: Number(e.gold) || 0, mailId: e.mail_id || null, settledAt: e.settled_at || '' };
  },
  /* 020 — 서버에 스탯 배분(alloc)·스킬 특성(활성 페이지)을 동기화 (서버 파생 CP·보너스 검증용) */
  async serverSyncBuild(force) {
    try {
      if (typeof this.exServerMode !== 'function' || !this.exServerMode() || !this.profile) return { ok:false, skipped:true };
      const alloc = {};
      const src = (this.profile.alloc && this.profile.alloc[0]) || {};
      for (const k of STAT_KEYS) alloc[k] = Math.max(0, Math.floor(Number(src[k]) || 0));
      const traits = {};
      try {
        const pg = this.skillPage(this.skillActivePage());
        for (const id in (pg || {})) { const n = SKILL_TREE_NODE[id]; if (!n) continue; const r = Math.floor(+pg[id] || 0); if (r > 0) traits[id] = Math.min(n.max, r); }
      } catch (e) {}
      const fp = JSON.stringify({ s: this.activeSlot | 0, a: alloc, t: traits });
      const now = Date.now();
      if (!force && fp === this._srvBuildSent && (now - (this._srvBuildAt || 0)) < 30000) return { ok:true, skipped:true, cached:true };
      this._srvBuildPending = null;
      const r = await this.srvCall('rpc_sync_slot_build', this._slotArg({ p_alloc: alloc, p_traits: traits }));
      if (r && r.ok) { this._srvBuildSent = fp; this._srvBuildAt = Date.now(); }
      return r || { ok:false };
    } catch (e) { return { ok:false, error:{ code:'NETWORK', message:(e && e.message) || '' } }; }
  },
  _syncBuildSoon(immediate) {
    try {
      if (typeof this.exServerMode !== 'function' || !this.exServerMode() || !this.profile || this._loading) return;
      if (this._srvBuildTimer) clearTimeout(this._srvBuildTimer);
      this._srvBuildTimer = setTimeout(() => { this._srvBuildTimer = null; try { this.serverSyncBuild(false); } catch (e) {} }, immediate ? 60 : 2500);
    } catch (e) {}
  },
  /* 020 — 시즌 정산 확인/수신 (오픈+7일 이후 서버가 지난 시즌 보상을 우편함으로 지급) */
  async serverPvpSettle() {
    try {
      if (typeof this.exServerMode !== 'function' || !this.exServerMode() || !this.profile) return { ok:false, skipped:true };
      /* 020 — 오픈 전에는 서버도 EC423 으로 거절하므로 호출하지 않는다(불필요한 400 콘솔 오류 방지). 오픈 후 시즌 종료 시점부터 정산 확인 */
      if (typeof this.pvpSeasonOpen === 'function' && !this.pvpSeasonOpen()) return { ok:false, skipped:true, reason:'preopen' };
      const r = await this.srvCall('rpc_pvp_settle_season', {});
      if (r && r.ok) {
        const p = this.ensurePvp();
        if (p && p.server) {
          if (r.seasonKey) p.server.seasonKey = r.seasonKey;
          if (r.seasonStartAt) p.server.seasonStartAt = r.seasonStartAt;
          if (r.seasonEndAt) p.server.seasonEndAt = r.seasonEndAt;
          p.server.settledSeasons = r.settledSeasons || {};
          p.server.lastSettledWeek = r.lastSettledWeek || null;
        }
        if (r.settled_now && typeof this.refreshMailInbox === 'function') { try { this.refreshMailInbox(true); } catch (e) {} }
      }
      return r || { ok:false };
    } catch (e) { return { ok:false }; }
  },
  pvpWeeklyPreview() {
    const r = this.pvpRank();
    return { rank: r, gold: pvpWeeklyReward(r), label: pvpRewardLabel(r) };
  },
  pvpPending() {
    if (!this.pvpSeasonOpen()) return null;   /* DB 종합중(오픈 전)에는 지난 주 정산 표시·수령 없음 */
    const p = this.ensurePvp();
    const pd = (this.pvpServerMode() && p.server && p.server.loaded) ? p.server.pending : p.pending;
    if (!pd || !(pd.gold > 0)) return null;
    if (p.claimedWeeks[pd.week]) return null;   /* 이미 수령한 주간 키 → 재수령 불가 */
    return pd;
  },
  claimPvpWeekly() {   /* 로컬 모드 호환 — 서버 모드는 UI.pvpClaimWeekly → rpc_pvp_claim_weekly */
    if (!this.pvpSeasonOpen()) return { ok:false, code:'locked', msg:'DB 종합중 — 결투장 오픈 후 정산할 수 있습니다' };
    const p = this.ensurePvp();
    const pd = p.pending;
    if (!pd || !(pd.gold > 0)) return { ok:false, code:'none', msg:'수령할 주간 정산 보상이 없습니다' };
    if (p.claimedWeeks[pd.week]) return { ok:false, code:'dup', msg:'이미 수령한 주간 정산 보상입니다' };
    this.profile.gold = (Number(this.profile.gold) || 0) + pd.gold;
    p.claimedWeeks[pd.week] = pd.gold;
    p.pvpLastSettledWeek = pd.week;
    p.pending = null;
    this.save();
    return { ok:true, week: pd.week, rank: pd.rank, gold: pd.gold };
  },

  /* =========================================================
     2026-12-30 4종 던전 (무한의 탑 · 장비 던전 · 골드 던전 · 경험치 던전) — 각 1~50층
       world.dungeons[key] = { maxFloor:0..50, daily:{ date, used, extraBought, adBought }, claimed50:false }
       · 4개 던전 입장권은 각각 독립 (KST 00:00 리셋): 무료 3 + 골드 추가 2(1,000,000 G) + 광고 추가 2 = 하루 최대 7회
       · tower 는 구세이브 profile.towerMaxFloor · world.towerDaily 와 손실 0% 양방향 미러 — 구 tower* API 그대로 동작
       · ① 무한의 탑: 최초 클리어 1회만 다이아(일반 10~30 · 엘리트 보너스 25~50) · 보스 특성 +1P(최대 +5P) · 장비 보상 전부 제거
                       재도전은 소량 골드·XP 25% (중복 없음)
       · ② 장비 던전: 재도전 포함 매 클리어 100% — 등급 추첨 장비 1개 + XP · 50F 최초 클리어만 랜덤 신화(5) 1개 확정(1회)
       · ③ 골드 던전: 재도전 포함 매 클리어 100% — 층별 골드 (1F 15,000 → 40F 1,000,000 → 50F 1,800,000 G)
       · ④ 경험치 던전: 재도전 포함 매 클리어 100% — 층별 XP (1F 210 → 50F 2,414,003) · 고용 캐릭터가 있어도 본캐 XP 정상 지급
     ========================================================= */
  ensureDungeons() {
    if (!this.world) return null;
    const w = this.world;
    if (!w.dungeons || typeof w.dungeons !== 'object' || Array.isArray(w.dungeons)) w.dungeons = {};
    let dirty = false;
    DUNGEON_KEYS.forEach(key => {
      let d = w.dungeons[key];
      if (!d || typeof d !== 'object' || Array.isArray(d)) { d = w.dungeons[key] = {}; dirty = true; }
      const maxF = clamp(Math.floor(Number(d.maxFloor) || 0), 0, DUNGEON_MAX_FLOOR);
      if (d.maxFloor !== maxF) { d.maxFloor = maxF; dirty = true; }
      if (typeof d.claimed50 !== 'boolean') { d.claimed50 = !!d.claimed50; dirty = true; }
      if (!d.daily || typeof d.daily !== 'object' || Array.isArray(d.daily)) { d.daily = {}; dirty = true; }
    });
    /* legacy → 무한의 탑 던전 미러 (손실 0%): profile.towerMaxFloor · world.towerDaily */
    const tw = w.dungeons.tower;
    const legMax = clamp(Math.floor(Number(this.profile && this.profile.towerMaxFloor) || 0), 0, DUNGEON_MAX_FLOOR);
    if (legMax > tw.maxFloor) { tw.maxFloor = legMax; dirty = true; }
    else if (tw.maxFloor > legMax && this.profile) { this.profile.towerMaxFloor = tw.maxFloor; }
    if (w.towerDaily && typeof w.towerDaily === 'object' && !Array.isArray(w.towerDaily)) {
      if (tw.daily !== w.towerDaily) { tw.daily = w.towerDaily; dirty = true; }
    } else if (tw.daily && typeof tw.daily === 'object' && !Array.isArray(tw.daily) && Object.keys(tw.daily).length) {
      w.towerDaily = tw.daily;
    } else {
      w.towerDaily = tw.daily = {};
    }
    if (dirty) { try { this.save(); } catch (e) {} }
    return w.dungeons;
  },
  dungeonMaxFloor(key) {
    key = dungeonKeyOf(key);
    if (key === 'tower') return clamp(Math.floor(Number(this.profile && this.profile.towerMaxFloor) || 0), 0, DUNGEON_MAX_FLOOR);
    const w = this.world; const d = w && w.dungeons && w.dungeons[key];
    return clamp(Math.floor(Number(d && d.maxFloor) || 0), 0, DUNGEON_MAX_FLOOR);
  },
  dungeonSetMaxFloor(key, v) {
    key = dungeonKeyOf(key);
    const f = clamp(Math.floor(Number(v) || 0), 0, DUNGEON_MAX_FLOOR);
    const ds = this.ensureDungeons();
    if (!ds) return f;
    if (key === 'tower') { if (this.profile) this.profile.towerMaxFloor = f; ds.tower.maxFloor = f; return f; }
    ds[key].maxFloor = f;
    return f;
  },
  dungeonFloorUnlocked(key, floor) { const f = floor | 0; return f >= 1 && f <= Math.min(DUNGEON_MAX_FLOOR, this.dungeonMaxFloor(key) + 1); },
  dungeonFloorCleared(key, floor) { const f = floor | 0; return f >= 1 && f <= this.dungeonMaxFloor(key); },
  dungeonState(key) {
    key = dungeonKeyOf(key);
    const ds = this.ensureDungeons();
    if (!ds) return { maxFloor:0, daily:{}, claimed50:false };
    if (key === 'tower') { ds.tower.maxFloor = this.dungeonMaxFloor('tower'); ds.tower.daily = this.world.towerDaily; }
    return ds[key];
  },
  /* 구 API 별칭 — 무한의 탑 */
  towerMaxFloor() { return this.dungeonMaxFloor('tower'); },
  towerClaimedCount() {
    return clamp(Math.floor(Number(this.profile && this.profile.towerClaimed) || 0), 0, TOWER_TRAIT_MAX);
  },
  /* 탑에서 얻은 영구 특성 포인트 (10층 클리어마다 +1 P · 최대 +5 P) — traitTotalPts()/skillPoints() 에 즉시 합산 */
  towerTraitPts() { return this.towerClaimedCount(); },
  towerFloorUnlocked(floor) { return this.dungeonFloorUnlocked('tower', floor); },
  towerFloorCleared(floor) { return this.dungeonFloorCleared('tower', floor); },

  /* ---------- 던전 하루 입장 (4개 던전 각각 독립 · KST 00:00 리셋) ---------- */
  ensureDungeonDaily(key, now) {
    key = dungeonKeyOf(key);
    if (!this.world) return null;
    const ds = this.ensureDungeons();
    const today = kstDateKey(now);
    let td;
    if (key === 'tower') {
      td = this.world.towerDaily;
      if (!td || typeof td !== 'object' || Array.isArray(td)) td = this.world.towerDaily = {};
    } else {
      td = ds[key].daily;
    }
    let dirty = false;
    if (td.date !== today) { td.date = today; td.used = 0; td.extraBought = 0; td.adBought = 0; dirty = true; }
    const used = Math.max(0, Math.floor(Number(td.used) || 0));
    const extraBought = Math.max(0, Math.min(DUNGEON_GOLD_EXTRA_MAX, Math.floor(Number(td.extraBought) || 0)));
    const adBought = Math.max(0, Math.min(DUNGEON_AD_EXTRA_MAX, Math.floor(Number(td.adBought) || 0)));
    if (td.used !== used) { td.used = used; dirty = true; }
    if (td.extraBought !== extraBought) { td.extraBought = extraBought; dirty = true; }
    if (td.adBought !== adBought) { td.adBought = adBought; dirty = true; }
    if (key === 'tower') ds.tower.daily = td;
    if (dirty) { try { this.save(); } catch (e) {} }
    return td;
  },
  ensureTowerDaily(now) { return this.ensureDungeonDaily('tower', now); },
  dungeonDailyInfo(key, now) {
    key = dungeonKeyOf(key);
    const td = this.ensureDungeonDaily(key, now);
    if (!td) {
      return { key, date:'', used:0, extraBought:0, adBought:0, limit:DUNGEON_DAILY_FREE, remaining:0,
               goldExtraMax:DUNGEON_GOLD_EXTRA_MAX, goldExtraUsed:0, goldExtraLeft:DUNGEON_GOLD_EXTRA_MAX,
               adExtraMax:DUNGEON_AD_EXTRA_MAX, adExtraUsed:0, adExtraLeft:DUNGEON_AD_EXTRA_MAX,
               goldExtraAvailable:false, adExtraAvailable:false, allDone:true };
    }
    const limit = DUNGEON_DAILY_FREE + td.extraBought + td.adBought;
    const remaining = Math.max(0, limit - td.used);
    const goldExtraLeft = Math.max(0, DUNGEON_GOLD_EXTRA_MAX - td.extraBought);
    const adExtraLeft = Math.max(0, DUNGEON_AD_EXTRA_MAX - td.adBought);
    return { key, date: td.date, used: td.used, extraBought: td.extraBought, adBought: td.adBought, limit, remaining,
             goldExtraMax:DUNGEON_GOLD_EXTRA_MAX, goldExtraUsed: td.extraBought, goldExtraLeft,
             adExtraMax:DUNGEON_AD_EXTRA_MAX, adExtraUsed: td.adBought, adExtraLeft,
             goldExtraAvailable: remaining <= 0 && goldExtraLeft > 0,
             adExtraAvailable: remaining <= 0 && goldExtraLeft <= 0 && adExtraLeft > 0,
             allDone: remaining <= 0 && goldExtraLeft <= 0 && adExtraLeft <= 0 };
  },
  towerDailyInfo(now) { return this.dungeonDailyInfo('tower', now); },
  towerEntryRemaining(now) { return this.towerDailyInfo(now).remaining; },
  dungeonCanEnter(key, floor, now) {
    key = dungeonKeyOf(key);
    const def = dungeonDef(key);
    const f = floor | 0;
    if (f < 1 || f > DUNGEON_MAX_FLOOR) return { ok:false, code:'none', key, msg:'층을 찾을 수 없습니다' };
    if (!this.dungeonFloorUnlocked(key, f)) return { ok:false, code:'locked', key, msg:`${this.dungeonMaxFloor(key) + 1}F 부터 도전할 수 있습니다` };
    const td = this.dungeonDailyInfo(key, now);
    if (td.remaining <= 0) {
      let msg;
      if (td.goldExtraLeft > 0) msg = `오늘 입장 횟수를 모두 사용했습니다 · 골드 추가 입장 가능 (남음 ${td.goldExtraLeft}/${td.goldExtraMax} · ${fmtUnit(DUNGEON_EXTRA_ENTRY_GOLD)} G)`;
      else if (td.adExtraLeft > 0) msg = `오늘 입장 횟수를 모두 사용했습니다 · 광고 보고 +1회 가능 (남음 ${td.adExtraLeft}/${td.adExtraMax})`;
      else msg = `오늘 ${def.name} 입장 횟수를 모두 사용했습니다 · 자정 초기화`;
      return { ok:false, code:'limit', remaining:0, limit:td.limit, key, msg };
    }
    return { ok:true, floor:f, key, remaining:td.remaining, limit:td.limit };
  },
  towerCanEnter(floor, now) { return this.dungeonCanEnter('tower', floor, now); },
  /* 도전 시작 시 1회 차감 (재도전·다음 층 포함) — startDungeon 에서만 호출 */
  dungeonUseEntry(key, now) {
    key = dungeonKeyOf(key);
    const td = this.ensureDungeonDaily(key, now);
    if (!td) return { ok:false, msg:'저장된 데이터가 없습니다' };
    const limit = DUNGEON_DAILY_FREE + td.extraBought + td.adBought;
    if (td.used >= limit) return { ok:false, code:'limit', msg:`오늘 ${dungeonDef(key).name} 입장 횟수를 모두 사용했습니다 · 자정 초기화` };
    td.used++;
    this.save();
    return { ok:true, key, used:td.used, limit, remaining: Math.max(0, limit - td.used) };
  },
  towerUseEntry(now) { return this.dungeonUseEntry('tower', now); },
  /* 골드 추가 입장 +1회 구매: 1,000,000 G · 하루 최대 2회 · 남은 입장을 모두 사용했을 때만 (공유 재화 ec_account 즉시 반영) */
  dungeonBuyExtraEntry(key, now) {
    key = dungeonKeyOf(key);
    if (!this.profile || !this.world) return { ok:false, msg:'저장된 데이터가 없습니다' };
    const td = this.ensureDungeonDaily(key, now);
    const limit = DUNGEON_DAILY_FREE + td.extraBought + td.adBought;
    if (td.used < limit) return { ok:false, code:'not_exhausted', msg:'남은 입장을 모두 사용한 뒤 구매할 수 있습니다' };
    if (td.extraBought >= DUNGEON_GOLD_EXTRA_MAX) return { ok:false, code:'gold_max', msg:`골드 추가 입장은 하루 ${DUNGEON_GOLD_EXTRA_MAX}회까지 구매할 수 있습니다` };
    const cost = DUNGEON_EXTRA_ENTRY_GOLD;
    const gold = Number(this.profile.gold) || 0;
    if (gold < cost) return { ok:false, code:'gold', cost, gold, msg:`골드가 부족합니다 · 필요 ${fmtUnit(cost)} G` };
    this.profile.gold = gold - cost;
    td.extraBought++;
    this.save();
    const after = this.dungeonDailyInfo(key, now);
    return { ok:true, key, cost, gold:this.profile.gold, extraBought: td.extraBought, goldExtraLeft: after.goldExtraLeft, limit: after.limit, remaining: after.remaining };
  },
  towerBuyExtraEntry(now) { return this.dungeonBuyExtraEntry('tower', now); },
  /* 광고 추가 입장 사전 확인 — 남은 입장 0 · 골드 추가 2회 전부 소진 · 광고 2회 미만일 때만 가능 */
  dungeonAdPrecheck(key, now) {
    key = dungeonKeyOf(key);
    const info = this.dungeonDailyInfo(key, now);
    if (info.remaining > 0) return { ok:false, code:'not_exhausted', key, msg:'남은 입장을 모두 사용한 뒤 광고로 추가할 수 있습니다' };
    if (info.goldExtraLeft > 0) return { ok:false, code:'need_gold_first', key, msg:`골드 추가 입장 ${DUNGEON_GOLD_EXTRA_MAX}회를 전부 소진한 뒤 광고로 추가할 수 있습니다` };
    if (info.adExtraLeft <= 0) return { ok:false, code:'ad_max', key, msg:`오늘 ${dungeonDef(key).name} 입장 횟수를 모두 사용했습니다 · 자정 초기화` };
    return { ok:true, key, adExtraLeft: info.adExtraLeft, adExtraMax: info.adExtraMax, limit: info.limit, remaining: info.remaining };
  },
  towerAdPrecheck(now) { return this.dungeonAdPrecheck('tower', now); },
  /* 광고 시청 완료 콜백에서만 호출 — 광고 추가 입장 +1회 (하루 최대 2회 · 골드 추가 2회 소진 후) */
  dungeonAdExtraEntry(key, now) {
    key = dungeonKeyOf(key);
    if (!this.profile || !this.world) return { ok:false, msg:'저장된 데이터가 없습니다' };
    const pre = this.dungeonAdPrecheck(key, now);
    if (!pre.ok) return pre;
    const td = this.ensureDungeonDaily(key, now);
    td.adBought = Math.max(0, Math.floor(Number(td.adBought) || 0)) + 1;
    this.save();
    const after = this.dungeonDailyInfo(key, now);
    return { ok:true, key, adBought: td.adBought, adExtraLeft: after.adExtraLeft, limit: after.limit, remaining: after.remaining };
  },
  towerAdExtraEntry(now) { return this.dungeonAdExtraEntry('tower', now); },
  /* 장비 던전 등급 추첨 — gearDungeonWeights(floor) 확률표 */
  rollGearDungeonGrade(floor) {
    const w = gearDungeonWeights(floor);
    let r = Math.random();
    for (let g = 0; g < w.length; g++) { r -= w[g]; if (r <= 0) return g; }
    return w.length - 1;
  },
  /* ---------- 던전 클리어 보상 처리 (전투 승리 시 Battle.finishTower → 호출) ---------- */
  dungeonClear(key, floor) {
    key = dungeonKeyOf(key);
    const f = clamp(floor | 0, 1, DUNGEON_MAX_FLOOR);
    const info = towerFloorInfo(f);
    const prevMax = this.dungeonMaxFloor(key);
    const first = f > prevMax;
    const pb = this.partyBonus ? this.partyBonus() : { goldPct:0, dropPct:0, xpPct:0, goldMul:1 };
    /* 2026-12-30: 거래소 고용 캐릭터(스냅샷)가 있어도 주인공 XP 는 100% 정상 지급 (스냅샷만 레벨 고정) */
    const xpMul = 1 + (pb.xpPct || 0) / 100;
    const goldMul = (1 + (pb.goldPct || 0) / 100) * (pb.goldMul || 1);
    let gold = 0, xp = 0, ups = 0, traitGain = 0, gems = 0, unlockedFloor = null, bonusMythic = false, grade = null;
    const items = [], bagged = [];
    let lostFull = false, mailed = false;

    const unlockNext = () => { if (first) { this.dungeonSetMaxFloor(key, Math.max(prevMax, f)); if (f < DUNGEON_MAX_FLOOR) unlockedFloor = f + 1; } };

    if (key === 'tower') {
      if (first) {
        /* ① 무한의 탑 최초 클리어: 다이아(일반 10~30 · 엘리트 25~50) + 보스 특성 +1P + XP — 장비 보상 전부 제거 */
        xp = Math.round(info.xp * xpMul);
        const claimedBefore = this.towerClaimedCount();
        this.dungeonSetMaxFloor('tower', Math.max(prevMax, f));
        const eligible = Math.min(TOWER_TRAIT_MAX, Math.floor(this.towerMaxFloor() / TOWER_TRAIT_STEP));
        traitGain = Math.max(0, eligible - claimedBefore);
        if (traitGain > 0) {
          this.profile.towerClaimed = Math.min(TOWER_TRAIT_MAX, claimedBefore + traitGain);
          this._traitEffCache = null;
          this.world.traitPts = this.traitAvail();
        }
        gems = towerFirstClearGems(f);
        if (gems > 0) this.profile.gems = (Number(this.profile.gems) || 0) + gems;
        if (xp > 0) ups = this.gainXp(xp);
        if (f < DUNGEON_MAX_FLOOR) unlockedFloor = f + 1;
      } else {
        /* 재도전: 소량 골드·경험치 25%만 (다이아·특성 P 중복 지급 없음) */
        gold = Math.round(info.gold * 0.25 * goldMul);
        xp = Math.round(info.xp * 0.25 * xpMul);
        this.profile.gold = (Number(this.profile.gold) || 0) + gold;
        if (xp > 0) ups = this.gainXp(xp);
      }
    } else if (key === 'gear') {
      /* ② 장비 던전: 재도전 포함 매 클리어 100% — 등급 추첨 장비 1개 + XP · 50F 최초 클리어만 랜덤 신화(5) 1개 확정 */
      const cellDiff = towerCell(f)[1] | 0;
      grade = this.rollGearDungeonGrade(f);
      items.push(this.rollItem(info.stageIdx, grade, { isNew:true, diff: cellDiff }));
      const ds = this.world.dungeons.gear;
      if (f === DUNGEON_MAX_FLOOR && first && !ds.claimed50) {
        ds.claimed50 = true;
        bonusMythic = true;
        items.push(this.rollItem(info.stageIdx, 5, { isNew:true, diff: cellDiff }));
      }
      items.forEach(it => {
        const r = this.addItem(it);
        if (r.ok) bagged.push(it);
        else { lostFull = true; if (this.towerMailAdd(it)) mailed = true; }
      });
      xp = Math.round(info.xp * xpMul);
      if (xp > 0) ups = this.gainXp(xp);
      unlockNext();
    } else if (key === 'gold') {
      /* ③ 골드 던전: 재도전 포함 매 클리어 100% — 층별 골드 */
      gold = Math.round(goldDungeonGold(f) * goldMul);
      this.profile.gold = (Number(this.profile.gold) || 0) + gold;
      unlockNext();
    } else if (key === 'xp') {
      /* ④ 경험치 던전: 재도전 포함 매 클리어 100% — 층별 XP (고용 캐릭터가 있어도 본캐 XP 정상 지급) */
      xp = Math.round(xpDungeonXp(f) * xpMul);
      if (xp > 0) ups = this.gainXp(xp);
      unlockNext();
    }
    this.save();
    const dstate = this.dungeonState(key);
    return { ok:true, key, floor:f, first, gold, xp, gems, ups, traitGain, traitTotal: this.towerTraitPts(),
             items, item: items[0] || null, bagged, lostFull, mailed, unlockedFloor, bonusMythic, grade,
             maxFloor: this.dungeonMaxFloor(key), claimed: this.towerClaimedCount(),
             claimed50: !!(dstate && dstate.claimed50), info };
  },
  towerClear(floor) { return this.dungeonClear('tower', floor); },
  /* 던전 우편함(towerMail) — 가방 만석으로 못 받은 장비(장비 던전 50F 신화 포함) 안전 보관 (절대 증발 금지) */
  towerMailList() { const w = this.world; if (!w) return []; if (!Array.isArray(w.towerMail)) w.towerMail = []; return w.towerMail; },
  towerMailCount() { return this.towerMailList().length; },
  towerMailAdd(item) { if (!item) return false; this.towerMailList().push(item); return true; },
  towerMailClaim() {
    const mail = this.towerMailList();
    if (!mail.length) return { ok:false, msg:'탑 우편함이 비어 있습니다' };
    const claimed = [];
    while (mail.length) {
      const it = mail[0];
      const r = this.addItem(it);
      if (!r.ok) break;
      claimed.push(mail.shift());
    }
    if (claimed.length) this.save();
    return { ok: claimed.length > 0, claimed: claimed.length, remaining: mail.length, items: claimed, msg: claimed.length ? '' : `가방이 가득 찼습니다 (${this.inv.bag.length}/${this.bagMax()})` };
  },

  /* =========================================================
     2026-12-29 전 유저 공지·보상 우편함 — 로컬/테스트 샘플(MAIL_SAMPLES) + 탑 우편함(towerMail) 통합
     world.mail = { claims:{ [mailId]: timestamp }, items:{ [mailId]: item } }
     ========================================================= */
  mailEnsure() {
    const w = this.world; if (!w) return { claims:{}, items:{} };
    if (!w.mail || typeof w.mail !== 'object' || Array.isArray(w.mail)) w.mail = { claims:{}, items:{} };
    if (!w.mail.claims || typeof w.mail.claims !== 'object' || Array.isArray(w.mail.claims)) w.mail.claims = {};
    if (!w.mail.items || typeof w.mail.items !== 'object' || Array.isArray(w.mail.items)) w.mail.items = {};
    let created = false;
    MAIL_SAMPLES.forEach(s => {
      if (!s.itemSpec || w.mail.items[s.id]) return;
      const sp = s.itemSpec, B = ITEM_BASE[sp.type];
      const diff = B ? Math.max(0, (B.tier | 0) - 1) : 0;
      const it = this.rollItem(0, sp.grade, { slot: sp.slot, type: sp.type, isNew: true, diff });
      it.enh = sp.enh | 0; it.ilvl = sp.ilvl | 0; it.isNew = true;
      w.mail.items[s.id] = it; created = true;
    });
    if (created) { try { this.save(true); } catch (e) {} }
    return w.mail;
  },

  /* =========================================================
     2026-12-31 012 — C-01: 서버 우편함(mail_inbox · mail_claims · rpc_claim_mail) 실연동
     · world.mail.server = { rows:[], claims:{}, loading:false, at:0 } (5초 디바운스 캐시)
     · mailEntries() 가 로컬 공지·탑 우편에 서버 우편을 합산 → 로비 우편 배지·우편함에 표시
     · 010 고용 수익 우편(kind='reward', title='용병 고용 수익 도착', gold=v_net)을 여기서 수령
     ========================================================= */
  mailServerState() {
    const m = this.mailEnsure();
    if (!m.server || typeof m.server !== 'object' || Array.isArray(m.server)) m.server = { rows: [], claims: {}, loading: false, at: 0 };
    if (!Array.isArray(m.server.rows)) m.server.rows = [];
    if (!m.server.claims || typeof m.server.claims !== 'object' || Array.isArray(m.server.claims)) m.server.claims = {};
    return m.server;
  },
  mailItemFromJson(j, mailId) {
    if (!j || typeof j !== 'object') return null;
    const grade = Math.max(0, Math.min(5, Math.floor(Number(j.grade) || 0)));
    const G = GRADES[grade] || GRADES[0];
    const slot = (j.slot && SLOT[j.slot]) ? String(j.slot) : 'weapon';
    const baseKey = String(j.baseKey || j.base_key || j.type || '').trim() || '장비';
    const enh = Math.max(0, Math.floor(Number(j.enh) || 0));
    const ilvl = Math.max(1, Math.floor(Number(j.ilvl) || 1));
    const bonus = Array.isArray(j.bonus) ? j.bonus.filter(b => b && STAT_DEFS[b.k]).map(b => ({ k: b.k, v: Number(b.v) || 0 })) : [];
    const skill = (j.skill && j.skill.id && ITEM_SKILL_MAP[j.skill.id]) ? { id: j.skill.id, lv: Math.max(1, Math.min(3, Number(j.skill.lv) || 1)) } : null;
    return { uid: 'srvmail:' + String(mailId || ''), slot, baseKey, grade, ilvl, enh, identified: true, bonus, skill, name: G.prefix + ' ' + baseKey, isNew: true };
  },
  serverMailEntries(now) {
    const t = now == null ? Date.now() : now;
    const s = this.mailServerState();
    return (s.rows || []).map(r => {
      const exp = Number(r.expiresAt) || 0;
      const claimed = !!(s.claims && s.claims[r.id]) || !!r.claimed;
      return { id: r.id, source: 'server', kind: r.kind || 'notice', title: r.title || '', body: r.body || '',
        gems: r.gems | 0, gold: Number(r.gold) || 0,
        item: r.itemJson ? this.mailItemFromJson(r.itemJson, r.id) : null,
        expiresAt: exp, createdAt: Number(r.createdAt) || 0,
        claimed, expired: exp > 0 && t > exp };
    });
  },
  /* 서버 우편함 재조회 — 5초 디바운스 캐시 (force=true 즉시). changed:true 이면 화면 재렌더 */
  async refreshMailInbox(force) {
    try {
      if (typeof this.exServerMode !== 'function' || !this.exServerMode()) return { ok:false, skipped:true, changed:false };
      const B = (typeof window !== 'undefined') ? window.EclipseBackend : null;
      if (!B || typeof B.fetchMailInbox !== 'function') return { ok:false, skipped:true, changed:false };
      const s = this.mailServerState();
      const now = Date.now();
      if (s.loading) return { ok:true, loading:true, changed:false };
      if (!force && s.at && (now - s.at) < 5000) return { ok:true, cached:true, changed:false };
      s.loading = true;
      const sigOf = () => JSON.stringify({ r: s.rows.map(r => [r.id, r.claimed, r.gold, r.gems]), c: Object.keys(s.claims || {}).sort() });
      const prevSig = sigOf();
      let res = null;
      try { res = await B.fetchMailInbox({ limit: 50 }); } catch (e) { res = { ok:false, error:{ message:(e && e.message) || '' } }; }
      s.loading = false; s.at = Date.now();
      if (!res || !res.ok) return { ok:false, error:(res && res.error && res.error.message) || '', changed:false };
      const rows = (res.mails || []).map(m => ({
        id: String(m.id), userId: m.userId || null, kind: m.kind || 'notice', title: m.title || '', body: m.body || '',
        gems: Math.max(0, Math.floor(Number(m.gems) || 0)), gold: Math.max(0, Math.floor(Number(m.gold) || 0)),
        itemJson: (m.item && typeof m.item === 'object') ? m.item : null,
        expiresAt: m.expiresAt ? (Date.parse(m.expiresAt) || 0) : 0,
        createdAt: m.createdAt ? (Date.parse(m.createdAt) || 0) : 0,
        claimed: !!m.claimed,
      }));
      s.rows = rows;
      s.claims = res.claims || {};
      rows.forEach(r => { r.claimed = !!(s.claims[r.id] || r.claimed); });
      return { ok:true, changed: sigOf() !== prevSig, count: rows.length };
    } catch (e) { return { ok:false, changed:false }; }
  },
  /* 서버 우편 1통 수령 — rpc_claim_mail → 로컬 gold/gems 즉시 반영 + 저장 (UI 가 HUD.sync·토스트·재렌더) */
  async serverClaimMail(id) {
    try {
      if (typeof this.exServerMode !== 'function' || !this.exServerMode()) return { ok:false, msg:'서버 연결 후 이용할 수 있습니다' };
      const B = (typeof window !== 'undefined') ? window.EclipseBackend : null;
      if (!B || typeof B.claimMail !== 'function') return { ok:false, msg:'서버 우편을 연결할 수 없습니다' };
      const s = this.mailServerState();
      const row = (s.rows || []).find(r => String(r.id) === String(id));
      if (!row) return { ok:false, msg:'우편을 찾을 수 없습니다' };
      if (s.claims && s.claims[row.id]) return { ok:false, msg:'이미 수령한 우편입니다' };
      const exp = Number(row.expiresAt) || 0;
      if (exp > 0 && Date.now() > exp) return { ok:false, msg:'만료된 우편입니다' };
      if (row.itemJson && this.inv && this.inv.bag.length >= this.bagMax()) {
        return { ok:false, full:true, msg:`가방이 가득 찼습니다 (${this.inv.bag.length}/${this.bagMax()}) — 빈 칸을 만든 뒤 받으세요` };
      }
      const res = await B.claimMail(row.id);
      if (!res || !res.ok) return { ok:false, msg:(res && res.error && res.error.message) || '우편을 받을 수 없습니다', code: res && res.error && res.error.code };
      s.claims[row.id] = new Date().toISOString();
      row.claimed = true;
      const g = Math.max(0, Math.floor(Number(res.gold) || 0));
      const gm = Math.max(0, Math.floor(Number(res.gems) || 0));
      /* 017: 우편 장비·골드·다이아는 서버가 이미 items/profiles 에 반영 — 응답의 items 스냅샷으로 미러를 맞춘다 */
      let gotItem = null;
      if (Array.isArray(res.items)) this.applyServerItems(res.items);
      else if (g || gm || res.itemId) { try { await this.srvRefreshState(); } catch (e) {} }
      if (res.itemId) { gotItem = this.findItem(this._srvItemUid(res.itemId)) || null; if (gotItem) gotItem.isNew = true; }
      this.save(true);
      return { ok:true, id: row.id, title: row.title, gold: g, gems: gm, item: gotItem, claimed: 1 };
    } catch (e) { return { ok:false, msg:(e && e.message) || '우편을 받을 수 없습니다' }; }
  },
  mailEntries(now) {
    const t = now == null ? Date.now() : now;
    const m = this.mailEnsure();
    const out = [];
    MAIL_SAMPLES.forEach(s => {
      const exp = s.expiresAt ? Date.parse(s.expiresAt) : 0;
      out.push({ id: s.id, source: 'notice', kind: s.kind || 'notice', title: s.title, body: s.body,
                 gems: s.gems | 0, gold: s.gold | 0, item: s.itemSpec ? (m.items[s.id] || null) : null,
                 expiresAt: exp || 0, createdAt: s.createdAt ? Date.parse(s.createdAt) : 0,
                 claimed: !!m.claims[s.id], expired: exp > 0 && t > exp });
    });
    this.towerMailList().forEach(it => {
      out.push({ id: 'tower:' + it.uid, source: 'tower', kind: 'gear', title: '던전 보상', body: '가방 만석으로 보관된 장비',
                 gems: 0, gold: 0, item: it, expiresAt: 0, createdAt: 0, claimed: false, expired: false });
    });
    this.serverMailEntries(t).forEach(e => out.push(e));
    out.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    return out;
  },
  mailUnclaimedCount(now) { return this.mailEntries(now).filter(e => !e.claimed && !e.expired).length; },
  mailClaim(id, now) {
    const t = now == null ? Date.now() : now;
    const e = this.mailEntries(t).find(x => x.id === id);
    if (!e) return { ok:false, msg:'우편을 찾을 수 없습니다' };
    if (e.source === 'server') return { ok:false, code:'SERVER_MAIL', msg:'서버 우편은 서버에서 수령해 주세요' };
    if (e.claimed) return { ok:false, msg:'이미 수령한 우편입니다' };
    if (e.expired) return { ok:false, msg:'만료된 우편입니다' };
    if (e.item) {
      const r = this.addItem(e.item);
      if (!r.ok) return { ok:false, full:true, msg:`가방이 가득 찼습니다 (${this.inv.bag.length}/${this.bagMax()}) — 빈 칸을 만든 뒤 받으세요` };
    }
    if (e.gems) this.profile.gems = Math.max(0, Math.floor(Number(this.profile.gems) || 0)) + e.gems;
    if (e.gold) this.profile.gold = Math.max(0, Math.floor(Number(this.profile.gold) || 0)) + e.gold;
    const m = this.mailEnsure();
    if (e.source === 'tower') {
      const tm = this.towerMailList();
      const i = tm.findIndex(it => it && ('tower:' + it.uid) === e.id);
      if (i >= 0) tm.splice(i, 1);
    } else {
      m.claims[e.id] = t;
    }
    this.save();
    return { ok:true, id: e.id, title: e.title, gems: e.gems, gold: e.gold, item: e.item || null, claimed: 1 };
  },
  mailClaimAll(now) {
    const t = now == null ? Date.now() : now;
    /* 2026-12-31 012: 서버 우편(source='server')은 rpc_claim_mail 이 필요하므로 여기서는 로컬 우편만 처리 —
       서버 우편 일괄 수령은 UI.mailClaimAll 이 State.serverClaimMail 로 순차 처리한다 */
    const list = this.mailEntries(t).filter(e => e.source !== 'server' && !e.claimed && !e.expired);
    let claimed = 0, gems = 0, gold = 0, items = 0, full = 0;
    list.forEach(e => {
      const r = this.mailClaim(e.id, t);
      if (r.ok) { claimed++; gems += r.gems || 0; gold += r.gold || 0; if (r.item) items++; }
      else if (r.full) full++;
    });
    const remaining = this.mailEntries(t).filter(e => e.source !== 'server' && !e.claimed && !e.expired).length;
    return { ok: claimed > 0, claimed, gems, gold, items, full, remaining };
  },

  /* =========================================================
     OFFLINE REWARD (2026-12-30) — 50% of online (50% cut), 5 min min, 24h cap
     · 2026-12-30 1계정 1캐릭 제한 — 계정당 마지막으로 실제 플레이한 슬롯(ec_account.lastActiveSlot)만 수령 가능.
       기준 시각도 계정 공통 heartbeat(ec_account.lastActiveAt)로 측정해 슬롯을 돌려가며 골드·다이아·경험치·장비를 중복 수령하는 것을 막는다.
       (ec_account 에 기준이 없는 구세이브만 profile.lastActiveAt 로 폴백) */
  touchActive() {
    if (!this.profile) return;
    const now = Date.now();
    const slot = Math.max(0, Math.min(this._slotCount() - 1, Math.floor(Number(this.activeSlot) || 0)));
    this.profile.lastActiveAt = now;
    if (this.account) { this.account.lastActiveSlot = slot; this.account.lastActiveAt = now; this._writeAccount(); }
    try { localStorage.setItem(slotKey(slot, 'profile'), JSON.stringify(this.profile)); } catch (e) {}
  },
  /* 계정 단위 오프라인 기준 시각(ms) — ec_account.lastActiveAt 우선, 없을 때만 구세이브 호환으로 profile.lastActiveAt */
  offlineBaseline() {
    const a = this.account;
    if (a && Number(a.lastActiveAt) > 0) return Math.floor(Number(a.lastActiveAt));
    return this.profile ? Number(this.profile.lastActiveAt) || 0 : 0;
  },
  /* 마지막으로 실제 플레이/저장한 슬롯 번호 — 없으면 -1 (구세이브 호환: 슬롯 제한 없음) */
  offlineOwnerSlot() {
    const a = this.account;
    if (!a || a.lastActiveSlot == null || a.lastActiveSlot === '') return -1;
    const n = Number(a.lastActiveSlot);
    if (!Number.isFinite(n)) return -1;
    return Math.max(0, Math.min(this._slotCount() - 1, Math.floor(n)));
  },
  /* 오프라인 보상 팝업을 받지 않고 닫음(ESC 등 포기) → 이번 오프라인 구간을 계정 기준으로 즉시 소멸시켜 재진입·슬롯 왕복 중복 지급 차단 */
  consumeOfflineWindow() {
    if (!this.profile) return;
    this._offlinePending = false;
    const now = Date.now();
    const slot = Math.max(0, Math.min(this._slotCount() - 1, Math.floor(Number(this.activeSlot) || 0)));
    this.profile.lastActiveAt = now;
    if (this.account) { this.account.lastActiveSlot = slot; this.account.lastActiveAt = now; }
    try { this.save(true); } catch (e) {}
  },
  /* test helper: pretend the player was away for `sec` seconds (계정 기준 · 프로필 기준 동시에) */
  _debugSimulateOffline(sec) {
    if (!this.profile) return null;
    const t = Date.now() - Math.max(0, Number(sec) || 0) * 1000;
    const slot = Math.max(0, Math.min(this._slotCount() - 1, Math.floor(Number(this.activeSlot) || 0)));
    this.profile.lastActiveAt = t;
    if (this.account) { this.account.lastActiveSlot = slot; this.account.lastActiveAt = t; this._writeAccount(); }
    return this.calcOfflineReward();
  },
  calcOfflineReward(now) {
    if (!this.profile || !this.world) return null;
    const t = now == null ? Date.now() : now;
    /* 2026-12-30 1계정 1캐릭 제한: 마지막으로 플레이한 슬롯이 아니면 오프라인 보상 없음 (골드·다이아·경험치·장비 전부) */
    const owner = this.offlineOwnerSlot();
    if (owner >= 0 && this.activeSlot !== owner) return null;
    /* 24시간 고용 만료 용병은 오프라인 보상 계산 전에 자동 해제 (경험치 고정 해소) */
    this.expireHiredSnapshots(t);
    const last = this.offlineBaseline();
    if (!Number.isFinite(last) || last <= 0) return null;       /* legacy save without heartbeat → no reward */
    const rawSec = Math.floor((t - last) / 1000);
    if (rawSec < OFFLINE_MIN_SEC) return null;
    const cappedSec = Math.min(rawSec, OFFLINE_MAX_SEC);
    const di = this.diff();
    let si = this.highestClearedStage(di);
    if (si < 0) si = clamp((this.world && this.world.selectedStage) || 0, 0, STAGES.length - 1);
    const st = STAGES[si];
    const DM = DIFFICULTIES[di];
    const onlineClears = cappedSec / OFFLINE_AVG_CLEAR_SEC;
    const effectiveClears = Math.max(1, Math.floor(onlineClears * OFFLINE_EFFICIENCY));
    const pb = this.partyBonus ? this.partyBonus() : { dropPct: 0, luck: 0, goldMul: 1, dropMul: 1, xpPct: 0 };
    const gold = Math.round(st.gold * DM.goldMul * onlineClears * OFFLINE_EFFICIENCY * (pb.goldMul || 1));
    /* 2026-12-30 수정: 거래소 고용 캐릭터(스냅샷)가 파티에 있어도 오프라인 보상 XP 는 주인공에게 정상 지급 (스냅샷만 레벨 고정) */
    const xp = Math.round(st.xp * DM.xpMul * onlineClears * OFFLINE_EFFICIENCY * (1 + (pb.xpPct || 0) / 100));
    const mobsPerClear = st.waves.reduce((a, w) => a + w.length, 0);
    const kills = Math.floor(effectiveClears * mobsPerClear);
    const dropMul = (1 + (pb.dropPct || 0) / 100) * (pb.dropMul || 1);
    const dropChance = (0.42 + 0.18) * dropMul + (st.isBoss ? 1 : 0);
    const dropN = Math.min(OFFLINE_MAX_DROPS, Math.floor(effectiveClears * dropChance));
    const items = [];
    for (let i = 0; i < dropN; i++) {
      const g = (st.isBoss && i === 0) ? this.rollBossGrade(si, pb.luck || 0, di, pb.dropMul || 1) : this.rollGrade(si, pb.luck || 0, di, pb.dropMul || 1);
      items.push(this.rollItem(si, g, { isNew: true, diff: di }));
    }
    return {
      rawSec, cappedSec, capped: rawSec > OFFLINE_MAX_SEC, efficiency: OFFLINE_EFFICIENCY,
      diff: di, diffName: DM.name, diffColor: DM.color,
      stageIdx: si, stageCode: st.code, stageName: st.name, stageBoss: !!st.isBoss,
      onlineClears: Math.round(onlineClears * 10) / 10, effectiveClears,
      gold, xp, kills, mobsPerClear, dropN, items,
    };
  },
  claimOfflineReward(reward) {
    const r = reward || this.calcOfflineReward();
    if (!r) return { ok:false, msg:'수령할 오프라인 보상이 없습니다' };
    /* 1계정 1캐릭 재검증 — 마지막으로 플레이한 슬롯만 수령 가능 */
    const owner = this.offlineOwnerSlot();
    if (owner >= 0 && this.activeSlot !== owner) return { ok:false, msg:'수령할 오프라인 보상이 없습니다' };
    const last = this.offlineBaseline();
    if (!(last > 0)) return { ok:false, msg:'수령할 오프라인 보상이 없습니다' };
    /* double-claim guard: the pending window must still exist (계정 공통 기준 시각) */
    const rawNow = Math.floor((Date.now() - last) / 1000);
    if (rawNow < OFFLINE_MIN_SEC) return { ok:false, msg:'이미 수령한 보상입니다' };
    this.profile.gold += r.gold;
    const ups = (r.xp > 0) ? this.gainXp(r.xp) : 0;
    if (r.kills > 0) this.codexAddKill(r.stageIdx, r.kills);
    let added = 0, missed = 0;
    for (const it of r.items) {
      const res = this.addItem(it);     /* bag slots only — NEVER auto-registers gear codex */
      if (res.ok) added++; else missed++;
    }
    /* 수령 즉시 계정 기준 시각을 now 로 갱신 — 같은 슬롯 재진입·다른 슬롯 왕복으로 중복 수령 불가 */
    const now = Date.now();
    const slot = Math.max(0, Math.min(this._slotCount() - 1, Math.floor(Number(this.activeSlot) || 0)));
    this.profile.lastActiveAt = now;
    if (this.account) { this.account.lastActiveSlot = slot; this.account.lastActiveAt = now; }
    this.save();
    return { ok:true, gold:r.gold, xp:r.xp, kills:r.kills, ups, level:this.profile.level, added, missed, items:r.items.slice(0, added) };
  },

  /* =========================================================
     2027-01-02 021 — 쿠폰 등록 (서버 검증 전용: rpc_redeem_coupon)
     · 코드는 trim + 대문자 정규화만 하고 판정·지급은 전부 서버가 한다(로컬 모드 지급 없음).
     · 실패 시 서버가 돌려준 한국어 메시지(EC404/EC409/EC429/EC400/EC401…)를 그대로 전달한다.
     · 성공 시 서버 응답의 gold_after·gems_after 로 로컬 잔고를 즉시 맞춘다.
     ========================================================= */
  async redeemCoupon(code) {
    const raw = String(code == null ? '' : code).trim();
    if (!raw) return { ok:false, code:'EC400', msg:'쿠폰 코드를 입력해 주세요' };
    if (raw.length > 40) return { ok:false, code:'EC404', msg:'유효하지 않거나 만료된 쿠폰입니다.' };
    if (typeof this.exServerMode !== 'function' || !this.exServerMode()) {
      return { ok:false, code:'EC401', msg:'Google 로그인 후 쿠폰을 등록할 수 있습니다' };
    }
    const B = (typeof window !== 'undefined') ? window.EclipseBackend : null;
    if (!B || typeof B.redeemCoupon !== 'function') return { ok:false, code:'NOCLIENT', msg:'서버 연결을 찾을 수 없습니다' };
    let res;
    try { res = await B.redeemCoupon(raw); } catch (e) { res = { ok:false, error:{ code:'NETWORK', message:(e && e.message) || '서버 연결 오류' } }; }
    if (!res || !res.ok) {
      const e = (res && res.error) || {};
      const ec = e.code || (res && res.code) || 'FAILED';
      let msg = e.message || (res && res.message) || '쿠폰을 등록하지 못했습니다';
      /* 021 배포 전(서버 RPC 미존재) — 스키마 캐시에 함수가 없을 때 */
      if (ec === 'PGRST202' || /rpc_redeem_coupon/i.test(String(msg))) msg = '쿠폰 시스템을 준비 중입니다. 잠시 후 다시 시도해 주세요';
      else if (ec === 'EC401' || (res && res.mode === 'local')) msg = 'Google 로그인 후 쿠폰을 등록할 수 있습니다';
      return { ok:false, code:ec, msg };
    }
    if (this.profile) {
      this.applyServerWallet({ gold_after: res.goldAfter, gems_after: res.gemsAfter });
      try { this.save(true); } catch (e) {}
    }
    return { ok:true, code:res.code || raw.toUpperCase(), title:res.title || '', gold:Math.max(0, Number(res.rewardGold) || 0), gems:Math.max(0, Number(res.rewardGems) || 0), usedCount:res.usedCount, maxUses:res.maxUses };
  },
};
