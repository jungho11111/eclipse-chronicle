/* =========================================================
   ECLIPSE CHRONICLE — data.js  (static game data)
   ========================================================= */
'use strict';

/* ---------- Equipment grades (6) ----------
   Random options roll the 5 primary stats (STR/DEX/VIT/INT/LUK) in grade ranges:
   일반 1~10 · 매직 1~20 · 희귀 1~30 · 영웅 1~40 · 전설 1~50 · 신화 1~60
   Equipment skills exist on HEROIC grade and above ONLY. ---------- */
const GRADES = [
  { key:'common',    name:'일반', en:'COMMON',    color:'#ddd5c4', lines:1, max:10, exp:2.30, skillLv:0, prefix:'강철의' },
  { key:'magic',     name:'매직', en:'MAGIC',     color:'#4ade80', lines:2, max:20, exp:1.90, skillLv:0, prefix:'룬빛' },
  { key:'rare',      name:'희귀', en:'RARE',      color:'#58a6ff', lines:3, max:30, exp:1.60, skillLv:0, prefix:'고대의' },
  { key:'heroic',    name:'영웅', en:'HEROIC',    color:'#c084fc', lines:4, max:40, exp:1.35, skillLv:1, prefix:'용맹한' },
  { key:'legendary', name:'전설', en:'LEGENDARY', color:'#fbbf24', lines:5, max:50, exp:1.15, skillLv:2, prefix:'재앙의' },
  { key:'mythic',    name:'신화', en:'MYTHIC',    color:'#f87171', lines:5, max:60, exp:1.00, skillLv:3, prefix:'일식의' },
];

/* ---------- Bag capacity — 기본 30칸, 골드로 확장해 최대 300칸 (2026-12-29) ----------
   +10칸씩 최대 27회(BAG_EXPAND_MAX). 확장 1회 비용 = 10,000 × 2^회차(0-based) — 회차마다 2배(정확한 정수).
   (30→40 10,000 G · 40→50 20,000 G · 50→60 40,000 G · 90→100 640,000 G · 120→130 5,120,000 G
    · 170→180 163,840,000 G · 290→300 671,088,640,000 G · 누적 1,342,177,270,000 G)
   동적 한도는 항상 State.bagMax() 를 쓴다 — BAG_MAX 는 기본값 별칭(구세이브·기존 참조 호환). ---------- */
const BAG_BASE = 30;
const BAG_STEP = 10;
const BAG_CAP = 300;
const BAG_EXPAND_MAX = (BAG_CAP - BAG_BASE) / BAG_STEP;   /* 27회 */
const BAG_EXPAND_BASE = 10000;
const BAG_EXPAND_MULT = 2;
const BAG_MAX = BAG_BASE;                                 /* legacy alias = 기본 30칸 (동적 한도는 State.bagMax()) */

/* ---------- Equipment slots (6) ---------- */
const SLOTS = [
  { key:'weapon', name:'무기', icon:'ic_equip_sword' },
  { key:'armor',  name:'갑옷', icon:'ic_equip_armor' },
  { key:'helm',   name:'투구', icon:'ic_equip_helm'  },
  { key:'shield', name:'방패', icon:'ic_equip_shield'},
  { key:'ring',   name:'반지', icon:'ic_equip_ring'  },
  { key:'boots',  name:'부츠', icon:'ic_equip_boots' },
];
const SLOT = {}; SLOTS.forEach(s => SLOT[s.key] = s);
const SLOT_KEYS = SLOTS.map(s => s.key);

/* ---------- Fixed base stats per SPECIFIC item type (no stage/random multiplication) ----------
   Every item type has a clear fixed base package:
     weapons   → atk (물리) or matk (마법) + crit / critDmg / acc / spd flavor
     armor etc → def + hp / dodge / acc / critDmg / spd flavor
   Enhancement (+1~+15, grade-tiered) scales the main stat (일반 10% … 신화 32% per level; +10~+15 ×1.35)
   AND raises secondary stats smoothly. A weapon at +15 awakens with +10% life drain. ---------- */
/* ---------- 27 base items · DIABLO-2-STYLE 3 BASE TIERS (2026-12-28 대규모 개편) ----------
   노멀 = 1티어 베이스만 드랍 · 하드 = 2티어 베이스만 드랍 · 지옥 = 3티어 베이스만 드랍.
   부위별 3난이도에 최소 1종 이상 배정 (무기 3/2/2 · 나머지 부위 1/1/2 → 1티어 8종 · 2티어 7종 · 3티어 12종).
   기본 스펙은 1티어 < 2티어 < 3티어 순으로 강해진다. ---------- */
const ITEM_BASE = {
  /* weapons — 1티어 3 · 2티어 2 · 3티어 2 */
  '단검':        { slot:'weapon', tier:1, stats:{ atk:10, crit:5, acc:4, spd:1.5 } },
  '장검':        { slot:'weapon', tier:1, stats:{ atk:12, acc:6 } },
  '지팡이':      { slot:'weapon', tier:1, stats:{ matk:15, acc:7 } },
  '대검':        { slot:'weapon', tier:2, stats:{ atk:17, critDmg:12 } },
  '전투도끼':    { slot:'weapon', tier:2, stats:{ atk:20, critDmg:18, acc:-2 } },
  '할버드':      { slot:'weapon', tier:3, stats:{ atk:27, acc:8, critDmg:16 } },
  '룬 블레이드': { slot:'weapon', tier:3, stats:{ matk:24, crit:5, critDmg:12 } },
  /* armor — 1/1/2 · 2026-12-29 부위별 정체성: 피해 감소(dmgReduce) 특화. 일반 1티어 '사슬 흉갑' +0 = 0.1% 시작,
     등급·강화 배율로 상승 + +15강 달성 시 추가 피감 +10% (ARMOR_AWAKEN_DMG_REDUCE · 무기 +15 생명력 흡수와 대칭) */
  '사슬 흉갑':   { slot:'armor', tier:1, stats:{ def:8, dodge:1, dmgReduce:0.1 } },
  '전투 갑옷':   { slot:'armor', tier:2, stats:{ def:12, hp:16, dmgReduce:0.2 } },
  '판금 갑옷':   { slot:'armor', tier:3, stats:{ def:17, hp:28, dmgReduce:0.3 } },
  '흑요석 판금': { slot:'armor', tier:3, stats:{ def:23, hp:45, dmgReduce:0.4 } },
  /* helm — 1/1/2 · 2026-12-29 마법 방어력(mdef, 고정 수치) 추가 — 마법 공격(att.magic) 피해를 줄인다 */
  '전투 투구':   { slot:'helm', tier:1, stats:{ def:5, hp:6, mdef:4 } },
  '철갑 헬름':   { slot:'helm', tier:2, stats:{ def:8, acc:2, mdef:7 } },
  '기사 투구':   { slot:'helm', tier:3, stats:{ def:12, hp:14, mdef:10 } },
  '흑요석 투구': { slot:'helm', tier:3, stats:{ def:16, hp:22, critDmg:4, mdef:14 } },
  /* shield — 1/1/2 · 2026-12-29 생명력(hp)이 같은 티어 다른 방어구 최대 대비 3배 이상 (1티어 6→24 · 2티어 16→48 · 3티어 45→140/150) */
  '원형 방패':   { slot:'shield', tier:1, stats:{ def:8, dodge:2, hp:24 } },
  '강철 방패':   { slot:'shield', tier:2, stats:{ def:12, hp:48 } },
  '타워 실드':   { slot:'shield', tier:3, stats:{ def:17, hp:140 } },
  '흑요석 방패': { slot:'shield', tier:3, stats:{ def:24, hp:150, critDmg:4 } },
  /* ring — 1/1/2 · 2026-12-29 특화 3종 추가(질풍 spd · 생명 hp · 철벽 dmgReduce) + 기존 4종 상향 */
  '은반지':      { slot:'ring', tier:1, stats:{ atk:6, crit:2 } },
  '질풍의 반지': { slot:'ring', tier:1, stats:{ spd:0.5 } },
  '인장 반지':   { slot:'ring', tier:2, stats:{ atk:10, acc:2 } },
  '생명의 반지': { slot:'ring', tier:2, stats:{ hp:30 } },
  '룬 반지':     { slot:'ring', tier:3, stats:{ matk:15, acc:4 } },
  '흑요석 반지': { slot:'ring', tier:3, stats:{ atk:15, matk:15, critDmg:12 } },
  '철벽의 반지': { slot:'ring', tier:3, stats:{ dmgReduce:0.6, def:4 } },
  /* boots — 1/1/2 · 2026-12-29 1~3티어 4종 전부 공속(spd, %) 포함 — 강화 시 함께 상승 */
  '가죽 장화':   { slot:'boots', tier:1, stats:{ def:4, dodge:2, spd:0.2 } },
  '전투화':      { slot:'boots', tier:2, stats:{ def:7, spd:0.4 } },
  '철갑 부츠':   { slot:'boots', tier:3, stats:{ def:11, hp:10, spd:0.6 } },
  '흑요석 장화': { slot:'boots', tier:3, stats:{ def:15, hp:14, spd:0.8 } },
};

/* ---------- 난이도 ↔ 베이스 티어 매핑 (티어 1 = 노멀 · 2 = 하드 · 3 = 지옥) ---------- */
const ITEM_TIERS = [
  null,
  { tier:1, diff:0, key:'normal', name:'노멀', label:'노멀 (1티어)', short:'1티어 · 노멀', color:'#d8cfb8' },
  { tier:2, diff:1, key:'hard',   name:'하드', label:'하드 (2티어)', short:'2티어 · 하드', color:'#e6a04c' },
  { tier:3, diff:2, key:'hell',   name:'지옥', label:'지옥 (3티어)', short:'3티어 · 지옥', color:'#e05252' },
];
/* per-tier slot pools: TIER_POOLS[tier][slot] = [baseKey …] */
const TIER_POOLS = [null, {}, {}, {}];
for (let _t = 1; _t <= 3; _t++) SLOT_KEYS.forEach(_sk => { TIER_POOLS[_t][_sk] = []; });
for (const _bk in ITEM_BASE) { const _B = ITEM_BASE[_bk]; TIER_POOLS[_B.tier][_B.slot].push(_bk); }
function tierInfoOfBase(baseKey) { const B = ITEM_BASE[baseKey]; return B ? ITEM_TIERS[B.tier] : null; }
function tierDiffOfBase(baseKey) { const B = ITEM_BASE[baseKey]; return B ? ITEM_TIERS[B.tier].diff : 0; }
function tierLabelOfBase(baseKey) { const T = tierInfoOfBase(baseKey); return T ? T.label : ''; }
/* 레거시 별칭: 지역 풀(ITEM_POOL)은 더 이상 사냥 드랍에 쓰지 않는다 — 난이도 티어 풀(TIER_POOLS)로 교체 */
const ITEM_POOL = TIER_POOLS.slice(1);

/* fallback base item per slot (for old saves without a baseKey) */
const ITEM_BASE_NAMES = { weapon:'장검', armor:'사슬 흉갑', helm:'전투 투구', shield:'원형 방패', ring:'은반지', boots:'가죽 장화' };

/* Fixed base-stat labels, formatting, power weights, and per-enhance secondary growth
   UNIT RULE: only 치확 · 치피 · 공속 use %. 명중 · 회피 · 공격력 · 방어력 · 생명력 are flat numbers.
   공속 is stored internally as speed points (10.0 = 100% baseline) and shown as %. */
const SPD_PCT_SCALE = 10;
const BASE_STAT_DEFS = {
  atk:    { name:'공격력',      en:'ATK',  pct:false, power:8.0 },
  matk:   { name:'마법공격력',  en:'MATK', pct:false, power:8.0 },
  def:    { name:'방어력',      en:'DEF',  pct:false, power:6.0 },
  hp:     { name:'생명력',      en:'HP',   pct:false, power:0.5 },
  acc:    { name:'명중',        en:'ACC',  pct:false, power:2.5 },
  crit:   { name:'치확',        en:'CRIT', pct:true,  power:4.0 },
  critDmg:{ name:'치피',        en:'CDMG', pct:true,  power:1.6 },
  dodge:  { name:'회피',        en:'DODGE',pct:false, power:3.0 },
  spd:    { name:'공속',        en:'SPD',  pct:true,  scale:SPD_PCT_SCALE, power:5.0 },
  mdef:   { name:'마법 방어력',  en:'MDEF', pct:false, power:6.0 },
  dmgReduce: { name:'피해 감소', en:'DMG RED', pct:true, power:14.0 },
};
const BASE_KEYS = ['atk','matk','def','hp','acc','crit','critDmg','dodge','spd','mdef','dmgReduce'];
/* secondary fixed stats gained per +1 enhance (smooth linear across +1~+15) */
const ENH_SEC = { acc:1.0, crit:0.6, critDmg:2.0, dodge:0.5, spd:0.15, hp:0.12 };
/* main fixed stats scale by the GRADE-TIERED rate per enhance level:
   일반 10% · 매직 13% · 희귀 16% · 영웅 20% · 전설 25% · 신화 32%
   +1~+9 use the grade rate, +10~+15 each count 1.35× so high-end enhancement leaps forward. */
const ENH_SAFE_STEP = 9;
const ENH_HIGH_STEP = 1.35;
/* 2026-12-29 갑옷 +15강 각성: 추가 피해 감소 +10% (무기 +15 생명력 흡수 +10%와 대칭) · 합산 피감 상한 75% */
const ARMOR_AWAKEN_ENH = 15;
const ARMOR_AWAKEN_DMG_REDUCE = 10;
const DMG_REDUCE_CAP = 75;
const ENH_GRADE_RATE = [0.10, 0.13, 0.16, 0.20, 0.25, 0.32];
/* grade multiplier applied to the +0 fixed base main stats (atk/matk/def/hp):
   일반 ×1.0 · 매직 ×1.2 · 희귀 ×1.45 · 영웅 ×1.8 · 전설 ×2.3 · 신화 ×3.0 */
const GRADE_BASE_MULT = [1.0, 1.2, 1.45, 1.8, 2.3, 3.0];
function enhMainMult(grade, enh) {
  const g = Math.min(GRADES.length - 1, Math.max(0, grade | 0));
  const rate = ENH_GRADE_RATE[g] || ENH_GRADE_RATE[0];
  const e = Math.max(0, Math.min(ENH_MAX, enh | 0));
  const lo = Math.min(e, ENH_SAFE_STEP);
  const hi = Math.max(0, e - ENH_SAFE_STEP);
  return 1 + rate * (lo + hi * ENH_HIGH_STEP);
}

function fmtBaseStat(k, v) {
  const D = BASE_STAT_DEFS[k]; if (!D) return '';
  const num = Math.round(v * (D.scale || 1) * 10) / 10;
  return D.name + ' ' + (num > 0 ? '+' : '') + (Number.isInteger(num) ? num : num.toFixed(1)) + (D.pct ? '%' : '');
}

/* fixed base stats of an item at its current enhance level */
function itemBaseStats(item) {
  const B = item && ITEM_BASE[item.baseKey];
  if (!B) return {};
  const enh = Math.max(0, Math.min(ENH_MAX, item.enh | 0));
  const mult = enhMainMult(item.grade, enh);
  const gradeMult = GRADE_BASE_MULT[Math.max(0, Math.min(5, item.grade | 0))] || 1;
  const out = {};
  for (const k in B.stats) {
    const v = B.stats[k];
    if (k === 'atk' || k === 'matk' || k === 'def' || k === 'hp' || k === 'mdef' || k === 'dmgReduce') {
      const nv = v * gradeMult * mult;
      if (k === 'hp') out[k] = Math.round(nv);
      else if (k === 'dmgReduce') out[k] = Math.round(nv * 100) / 100;   /* 0.1% 단위 유지 */
      else out[k] = Math.round(nv * 10) / 10;
    } else {
      /* 2 decimals keeps small steps exact (e.g. 공속 1.5 + 0.15 = 1.65 → 16.5%) */
      out[k] = Math.round((v + enh * (ENH_SEC[k] || 0)) * 100) / 100;
    }
  }
  /* 갑옷 +15강 각성: 피해 감소에 추가 +10% 합산 (다른 부위에는 없음) */
  if (B.slot === 'armor' && enh >= ARMOR_AWAKEN_ENH) out.dmgReduce = Math.round(((out.dmgReduce || 0) + ARMOR_AWAKEN_DMG_REDUCE) * 100) / 100;
  return out;
}

/* ---------- 5 Primary Attributes (the ONLY stats on random options & allocation) ---------- */
const STAT_DEFS = {
  str: { key:'str', name:'힘',   en:'STR', eff:'공격력·치피', fmt:v => '+' + Math.round(v) },
  dex: { key:'dex', name:'민첩', en:'DEX', eff:'공속·치확·명중·회피', fmt:v => '+' + Math.round(v) },
  vit: { key:'vit', name:'체력', en:'VIT', eff:'생명력·방어력',       fmt:v => '+' + Math.round(v) },
  int: { key:'int', name:'지능', en:'INT', eff:'마법공격력·스킬', fmt:v => '+' + Math.round(v) },
  luk: { key:'luk', name:'행운', en:'LUK', eff:'치확·명중·골드·드랍',  fmt:v => '+' + Math.round(v) },
};
const STAT_KEYS = ['str', 'dex', 'vit', 'int', 'luk'];
function bonusValue(k, v) { return STAT_DEFS[k] ? v : 0; }
/* one primary point's worth, for item / hero power numbers */
const STAT_POWER = { str: 3.0, dex: 2.0, vit: 1.9, int: 2.2, luk: 1.6 };

/* ---------- Gold stat point purchase: 1st 1,000 G, ×1.2 every time, up to 100 purchases ---------- */
const STAT_BUY_BASE = 1000;
const STAT_BUY_MULT = 1.2;
const STAT_BUY_MAX = 100;
function statBuyCost(bought) {
  bought = Math.max(0, bought | 0);
  if (bought >= STAT_BUY_MAX) return Infinity;
  const c = Math.round(STAT_BUY_BASE * Math.pow(STAT_BUY_MULT, bought));
  return Number.isFinite(c) ? c : Infinity;
}
/* legacy(6-stat) → 5-stat item migration map */
const LEGACY_STAT_MAP = { atk:'str', def:'vit', hp:'vit', crit:'luk', spd:'dex', drain:'int' };
/* level-up free stat points per level */
const STAT_PTS_PER_LEVEL = 1;
/* 스탯 초기화: 최초 1회 무료, 2회째부터 1,000,000 G */
const STAT_RESET_COST = 1000000;
const STAT_RESET_FREE_TIMES = 1;

/* ---------- Equipment skill procs (Heroic Lv.1 / Legendary Lv.2 / Mythic Lv.3) ---------- */
const ITEM_SKILLS = [
  { id:'flame', name:'화염 일격', icon:'ic_skill_slash',
    desc:lv => `공격 시 25% 확률로 피해의 ${[35,55,80][lv-1]}% 추가 화염 피해` },
  { id:'drain', name:'생명 갈취', icon:'ic_skill_rage',
    desc:lv => `가한 피해의 ${[6,9,13][lv-1]}%를 생명력으로 회복` },
  { id:'crit',  name:'치명 각성', icon:'ic_skill_shadow',
    desc:lv => `치명타 확률 +${[5,9,14][lv-1]}%` },
  { id:'echo',  name:'연쇄 타격', icon:'ic_skill_frost',
    desc:lv => `공격 시 ${[14,19,26][lv-1]}% 확률로 한 번 더 타격` },
];
const ITEM_SKILL_MAP = {}; ITEM_SKILLS.forEach(s => ITEM_SKILL_MAP[s.id] = s);

/* ---------- 5 Hero classes — primary base stats (STR/DEX/VIT/INT/LUK) + per-level growth ----------
   Identities: 광전사 STR/VIT · 수호기사 VIT/STR · 그림자칼날 DEX/LUK · 심판관 STR/INT/VIT · 흑마도사 INT/LUK ---------- */
const CLASSES = {
  berserker: {
    key:'berserker', name:'광전사', en:'BERSERKER', role:'광폭의 근접 딜러', trait:'피가 끓을수록 강해지는 광폭의 전투광',
    img:'hero_berserker', skillIcon:'ic_skill_rage', stars:'★★★★☆', magic:false,
    base:{ str:16, dex:8,  vit:12, int:4,  luk:6 },
    grow:{ str:2.0, dex:.8, vit:1.5, int:.3, luk:.6 },
    bars:[['힘',10],['민첩',5],['체력',7],['지능',2],['행운',4]],
    skill:{ name:'광폭 베기', icon:'ic_skill_rage', chance:.28, type:'strike', mult:2.2, unlock:1, cd:0,
      desc:'단일 적에게 공격력 220%의 강타 (평타 시 28% 확률)' },
    skill2:{ name:'분쇄의 일격', icon:'ic_skill_judgment', type:'sunder', mult:2.6, ignoreDef:true, unlock:15, cd:3,
      desc:'3턴마다 확정 · 방어력을 무시하는 강타 (260%)' },
    skill3:{ name:'혈광 난무', icon:'ic_skill_rage', type:'bloodfury', mult:1.4, hits:2, selfAtkPct:20, selfHpPct:5, unlock:30, cd:5,
      desc:'5턴마다 확정 · 모든 적 2회 난타(140%×2) + 공격력 +20% · 생명력 5% 소모' },
  },
  vanguard: {
    key:'vanguard', name:'수호기사', en:'VANGUARD', role:'철벽의 방패', trait:'전열을 지키는 강철의 수호자',
    img:'hero_vanguard', skillIcon:'ic_skill_aegis', stars:'★★★★☆', magic:false,
    base:{ str:11, dex:5,  vit:17, int:7,  luk:5 },
    grow:{ str:1.2, dex:.5, vit:2.1, int:.6, luk:.5 },
    bars:[['힘',6],['민첩',3],['체력',10],['지능',4],['행운',3]],
    skill:{ name:'철벽의 맹세', icon:'ic_skill_aegis', chance:.26, type:'guard', mult:1.3, unlock:1, cd:0,
      desc:'적을 강타하고 아군 전체의 방어력을 12초간 높인다 (평타 시 26% 확률)' },
    skill2:{ name:'도발의 함성', icon:'ic_skill_aegis', type:'taunt', mult:1.4, shieldPct:15, guardT:12, unlock:15, cd:3,
      desc:'3턴마다 확정 · 적을 타격하고 아군 전체에 보호막(최대 생명력 15%) + 방어 상승' },
    skill3:{ name:'성벽 전개', icon:'ic_skill_aegis', type:'bulwark', mult:1.5, shieldPct:30, guardT:12, thornsPct:25, unlock:30, cd:5,
      desc:'5턴마다 확정 · 아군 전체 대형 보호막(최대 생명력 30%) + 방어 상승 + 반격(25%)' },
  },
  assassin: {
    key:'assassin', name:'그림자칼날', en:'SHADOWBLADE', role:'연격의 암살자', trait:'그림자처럼 파고들어 치명을 노린다',
    img:'hero_assassin', skillIcon:'ic_skill_shadow', stars:'★★★★★', magic:false,
    /* 2026-12-29 너프: 민첩 기본 17→14 · 성장 2.2→1.15 → 턴 속도(spd)를 다른 근접 딜러와 균형 · 스킬 배율 1/2/3 모두 하향 */
    base:{ str:10, dex:14, vit:7,  int:5,  luk:10 },
    grow:{ str:1.2, dex:1.15, vit:.8, int:.4, luk:1.1 },
    bars:[['힘',5],['민첩',10],['체력',4],['지능',3],['행운',8]],
    skill:{ name:'그림자 연격', icon:'ic_skill_shadow', chance:.30, type:'double', mult:1.0, unlock:1, cd:0,
      desc:'단일 적을 두 번 연속 타격 (공격력 100%×2 · 평타 시 30% 확률)' },
    skill2:{ name:'급소 절개', icon:'ic_skill_shadow', type:'execute', mult:2.4, alwaysCrit:true, unlock:15, cd:3,
      desc:'3턴마다 확정 · 치명타 확정 단일 타격 (240%)' },
    skill3:{ name:'어둠의 난무', icon:'ic_skill_shadow', type:'flurry', mult:0.9, hits:4, unlock:30, cd:5,
      desc:'5턴마다 확정 · 무작위 적 4연타 (90%×4)' },
  },
  paladin: {
    key:'paladin', name:'심판관', en:'INQUISITOR', role:'심판의 성전사', trait:'망치로 심판하고 빛으로 아군을 치유한다',
    img:'hero_paladin', skillIcon:'ic_skill_judgment', stars:'★★★★☆', magic:true,
    base:{ str:13, dex:7,  vit:13, int:11, luk:6 },
    grow:{ str:1.5, dex:.7, vit:1.6, int:1.2, luk:.6 },
    bars:[['힘',7],['민첩',4],['체력',8],['지능',7],['행운',5]],
    skill:{ name:'심판의 망치', icon:'ic_skill_judgment', chance:.27, type:'smite', mult:1.7, heal:.14, unlock:1, cd:0,
      desc:'적을 타격하고 생명력이 가장 낮은 아군을 치유 (평타 시 27% 확률)' },
    skill2:{ name:'성광의 보호', icon:'ic_skill_judgment', type:'radiance', healPct:12, shieldPct:15, unlock:15, cd:3,
      desc:'3턴마다 확정 · 아군 전체 회복(최대 생명력 12%) + 보호막(15%)' },
    skill3:{ name:'천벌의 심판', icon:'ic_skill_judgment', type:'judgment', mult:2.2, healPct:18, unlock:30, cd:5,
      desc:'5턴마다 확정 · 모든 적 광역 타격(220%) + 아군 전체 치유(18%)' },
  },
  arcanist: {
    key:'arcanist', name:'흑마도사', en:'ARCANIST', role:'흑염의 술사', trait:'어둠의 불꽃으로 전장을 불태운다',
    img:'hero_arcanist', skillIcon:'ic_skill_meteor', stars:'★★★★★', magic:true,
    base:{ str:5,  dex:8,  vit:6,  int:18, luk:10 },
    grow:{ str:.5, dex:.8, vit:.7, int:2.3, luk:1.0 },
    bars:[['힘',2],['민첩',5],['체력',3],['지능',10],['행운',8]],
    skill:{ name:'흑염 폭발', icon:'ic_skill_meteor', chance:.28, type:'aoe', mult:1.25, unlock:1, cd:0,
      desc:'모든 적에게 공격력 125%의 흑염 피해 (평타 시 28% 확률)' },
    skill2:{ name:'저주의 불길', icon:'ic_skill_meteor', type:'curseflame', mult:1.5, defDownPct:25, defDownT:12, unlock:15, cd:3,
      desc:'3턴마다 확정 · 적 전체 피해(150%) + 방어력 -25% (12초)' },
    skill3:{ name:'일식의 운석', icon:'ic_skill_meteor', type:'meteor', mult:3.4, unlock:30, cd:5,
      desc:'5턴마다 확정 · 초강력 광역 메테오 (340%)' },
  },
};
const CLASS_KEYS = ['berserker','vanguard','assassin','paladin','arcanist'];
/* 3 skills per class (2026-12-28): 1번 기본기 Lv.1 (평타 시 26~30% 확률) · 2번 핵심기 Lv.15 (3턴 쿨 확정) · 3번 궁극기 Lv.30 (5턴 쿨 확정) */
const SKILL_UNLOCK_LV = [1, 15, 30];
function classSkillList(C) { return C ? [C.skill, C.skill2, C.skill3].filter(Boolean) : []; }
function skillUnlocked(sk, lvl) { return !!sk && (lvl | 0) >= (sk.unlock || 1); }
function skillTypeLabel(i) { return i === 0 ? '기본기' : (i === 1 ? '핵심기' : '궁극기'); }
/* first 1-hero starter weapon matches the chosen class */
function starterWeaponFor(cls) {
  if (cls === 'arcanist') return '지팡이';
  if (cls === 'paladin') return '지팡이';
  if (cls === 'assassin') return '단검';
  return '장검';
}

/* ---------- Enemies ---------- */
const ENEMIES = {
  wolf:     { key:'wolf',     name:'잿빛 늑대', img:'mob_wolf',     hp:62,  atk:11, def:2,  spd:11, crit:5, skillChance:0 },
  skeleton: { key:'skeleton', name:'뼈기사',    img:'mob_skeleton', hp:76,  atk:12, def:5,  spd:9,  crit:4, skillChance:0 },
  cultist:  { key:'cultist',  name:'일식 교도', img:'mob_cultist',  hp:68,  atk:15, def:3,  spd:10, crit:7, skillChance:.18, skillMult:1.5, magic:true },
  golem:    { key:'golem',    name:'몰락 골렘', img:'mob_golem',    hp:128, atk:14, def:9,  spd:5,  crit:2, skillChance:0 },
};

/* =========================================================
   6 REGIONS × 10 STAGES = 60 STAGES
   Stage code: `${region+1}-${sub}` (1-1 … 6-10) · `X-10` = Region Boss
   Clearing stage i unlocks i+1 (so X-10 unlocks (X+1)-1).
   ========================================================= */
const REGION_DEFS = [
  { key:'ashfall', name:'잿빛 숲', en:'ASHFALL WOODS',
    desc:'재가 흩날리는 메마른 숲. 굶주린 짐승 떼가 배회한다.',
    art:'assets/region_ashfall.webp',
    bg:'assets/bg_battle_forest.webp', filter:'', tint:'rgba(40,30,15,.12)',
    lvlStart:1.0, lvlStep:0.42, xpBase:70, xpPow:1.28, goldBase:95, goldPow:1.15,
    dropsStart:[74.0,25.42,0.5,0.08,0,0], dropsBoss:[58.0,40.92,1.0,0.08,0,0], bossMin:2,
    waves:[ ['wolf','wolf','wolf'], ['wolf','skeleton','wolf'], ['~wolf','@boss','~wolf'] ],
    boss:{ key:'wolf', name:'무리의 우두머리', img:'mob_wolf', mult:2.7, atkMult:1.45, size:1.35 } },

  { key:'mine', name:'침식된 광산', en:'CORRUPTED MINE',
    desc:'검은 이끼가 뒤덮인 폐광. 골렘들이 갱도를 지킨다.',
    art:'assets/region_mine.webp',
    bg:'assets/bg_battle_forest.webp', filter:'sepia(.55) hue-rotate(18deg) saturate(1.3) brightness(.8) contrast(1.08)', tint:'rgba(30,80,45,.16)',
    lvlStart:5.0, lvlStep:0.50, xpBase:70, xpPow:1.28, goldBase:95, goldPow:1.15,
    dropsStart:[58.0,35.65,6.2,0.15,0,0], dropsBoss:[30.0,46.0,23.5,0.5,0,0], bossMin:3,
    waves:[ ['skeleton','cultist','skeleton'], ['golem','cultist','skeleton'], ['~skeleton','@boss','~cultist'] ],
    boss:{ key:'golem', name:'광산의 포식자', img:'mob_golem', mult:2.4, atkMult:1.4, size:1.35 } },

  { key:'cathedral', name:'잊혀진 대성당', en:'FORGOTTEN CATHEDRAL',
    desc:'무너진 성당의 잔향. 배교한 사제들이 은밀히 예배한다.',
    art:'assets/region_cathedral.webp',
    bg:'assets/bg_battle_cathedral.webp', filter:'', tint:'rgba(70,60,110,.12)',
    lvlStart:10.0, lvlStep:0.62, xpBase:70, xpPow:1.28, goldBase:95, goldPow:1.15,
    dropsStart:[30.0,46.4,23.2,0.4,0,0], dropsBoss:[8.0,42.0,49.0,1.0,0,0], bossMin:3,
    waves:[ ['cultist','skeleton','cultist'], ['skeleton','golem','cultist'], ['~cultist','@boss','~skeleton'] ],
    boss:{ key:'cultist', name:'배교한 주교', img:'mob_cultist', mult:3.1, atkMult:1.5, size:1.4 } },

  { key:'ravine', name:'붉은 협곡', en:'CRIMSON RAVINE',
    desc:'용암이 흐르는 붉은 대협곡. 파수꾼이 길목을 막아선다.',
    art:'assets/region_ravine.webp',
    bg:'assets/bg_battle_cathedral.webp', filter:'sepia(.85) hue-rotate(-34deg) saturate(2.1) brightness(.82) contrast(1.1)', tint:'rgba(160,40,20,.22)',
    lvlStart:16.0, lvlStep:0.72, xpBase:70, xpPow:1.28, goldBase:95, goldPow:1.15,
    dropsStart:[6.0,32.0,61.4,0.6,0,0], dropsBoss:[0.0,12.0,87.0,1.0,0,0], bossMin:3,
    waves:[ ['cultist','wolf','cultist'], ['golem','cultist','wolf'], ['~wolf','@boss','~cultist'] ],
    boss:{ key:'cultist', name:'장벽의 파수꾼', img:'boss_warden', mult:3.4, atkMult:1.6, size:1.45 } },

  { key:'frost', name:'서리 망루', en:'FROST WATCHTOWER',
    desc:'눈보라가 휘몰아치는 망루. 얼어붙은 형벌자가 기다린다.',
    art:'assets/region_frost.webp',
    bg:'assets/bg_battle_forest.webp', filter:'hue-rotate(155deg) saturate(.75) brightness(1.02) contrast(1.05)', tint:'rgba(70,130,200,.24)',
    lvlStart:23.0, lvlStep:0.82, xpBase:70, xpPow:1.28, goldBase:95, goldPow:1.15,
    dropsStart:[0.0,6.0,93.0,1.0,0,0], dropsBoss:[0.0,0.0,98.4,1.6,0,0], bossMin:3,
    waves:[ ['skeleton','golem','skeleton'], ['cultist','golem','skeleton'], ['~skeleton','@boss','~golem'] ],
    boss:{ key:'skeleton', name:'서리의 형벌자', img:'boss_warden', mult:3.6, atkMult:1.65, size:1.45 } },

  { key:'throne', name:'일식의 왕좌', en:'ECLIPSE THRONE',
    desc:'영원한 일식이 머무는 흑요석 왕좌. 일식의 군주가 군림한다.',
    art:'assets/region_throne.webp',
    bg:'assets/bg_battle_throne.webp', filter:'', tint:'rgba(140,20,30,.16)',
    lvlStart:31.0, lvlStep:1.50, xpBase:70, xpPow:1.28, goldBase:95, goldPow:1.15,
    dropsStart:[0.0,0.0,97.5,2.5,0,0], dropsBoss:[0.0,0.0,95.0,5.0,0,0], bossMin:2,
    waves:[ ['golem','cultist','skeleton'], ['cultist','cultist','golem'], ['~cultist','@boss','~skeleton'] ],
    boss:{ key:'golem', name:'일식의 군주', img:'boss_eclipse', mult:4.2, atkMult:1.85, size:1.5, aoe:true } },
];

/* =========================================================
   HELL (지옥 · 3티어) DROP CURVE — 2026-12-28 완만화 개편
   기존에는 노멀 표를 +2등급 시프트해서 지옥 6-10 이 전설 95% · 신화 5%로 뻥튀기됐다.
   이제 지옥은 전용 등급 표(일반~신화 6등급 모두 드랍)를 쓴다 — 행운 0 기준:
     지옥 1-1  전설 0.5% · 신화 0.1%   | 지옥 1-10  전설 1.0% · 신화 0.15%
     지옥 3-10 전설 3.5% · 신화 0.35%  | 지옥 6-10  전설 10.0% · 신화 1.0%
   유틸형 최종 캡스톤(드랍률 ×1.30 곱연산)은 전설 10% → 13% · 신화 1% → 1.3% 로 곱해진다.
   ========================================================= */
const HELL_DROP_CURVE = [
  { start:[44, 31, 18, 6.40, 0.50, 0.10],  boss:[36, 30, 20, 12.85, 1.00, 0.15] },
  { start:[36, 30, 20, 12.85, 1.00, 0.15], boss:[28, 28, 22, 19.78, 2.00, 0.22] },
  { start:[28, 28, 22, 19.78, 2.00, 0.22], boss:[20, 26, 26, 24.15, 3.50, 0.35] },
  { start:[20, 26, 26, 24.15, 3.50, 0.35], boss:[14, 24, 28, 28.00, 5.50, 0.50] },
  { start:[14, 24, 28, 28.00, 5.50, 0.50], boss:[10, 22, 29, 30.48, 7.80, 0.72] },
  { start:[10, 22, 29, 30.48, 7.80, 0.72], boss:[8,  20, 29, 32.00, 10.00, 1.00] },
];

/* flat 60-stage table built from the 6 regions */
const STAGES = [];
REGION_DEFS.forEach((R, r) => {
  for (let s = 1; s <= 10; s++) {
    const isBoss = s === 10;
    const lvl = Math.round((R.lvlStart + R.lvlStep * (s - 1)) * 100) / 100;
    const t = (s - 1) / 9;
    const drops = R.dropsStart.map((a, j) => Math.round((a + (R.dropsBoss[j] - a) * t) * 100) / 100);
    const HC = HELL_DROP_CURVE[r] || HELL_DROP_CURVE[0];
    const hellDrops = HC.start.map((a, j) => Math.round((a + (HC.boss[j] - a) * t) * 1000) / 1000);
    const xp = Math.round(R.xpBase * Math.pow(lvl, R.xpPow) * (isBoss ? 1.7 : 1));
    const gold = Math.round(R.goldBase * Math.pow(lvl, R.goldPow) * (isBoss ? 1.7 : 1));
    STAGES.push({
      id: STAGES.length, region: r, sub: s, isBoss,
      code: `${r + 1}-${s}`,
      name: R.name,
      fullName: `${R.name} ${r + 1}-${s}${isBoss ? ' BOSS' : ''}`,
      en: R.en, desc: R.desc, art: R.art, bg: R.bg, filter: R.filter, tint: R.tint,
      lvl, recLvl: Math.max(1, Math.round(lvl)),
      xp, gold, drops, hellDrops, bossMin: R.bossMin,
      waves: R.waves, boss: R.boss, bossDef: R.boss,
    });
  }
});
function stageIndexForLvl(lvl) {
  let best = 0, bd = 1e9;
  for (let i = 0; i < STAGES.length; i++) { const d = Math.abs(STAGES[i].lvl - lvl); if (d < bd) { bd = d; best = i; } }
  return best;
}
/* ---------- 몬스터 표시 레벨 재정렬 (2026-12-29) — 표시 전용, 전투 스탯·XP·골드·드랍·recCP 절대 무변경 ----------
   노멀 1-1~6-10 Lv.1 → Lv.45 (중간 체감 보정: 3-1 ≈ Lv.18) · 하드 Lv.46 → Lv.75 · 지옥 Lv.76 → Lv.120
   전투씬(makeEnemy/makeTowerEnemy) · 월드맵(wm-lv) · 무한의 탑(towerFloorInfo.lvl) 에서만 사용한다. */
const STAGE_DISPLAY_LVL_BANDS = [
  { from: 1,  to: 45,  exp: 0.90 },   /* 노멀 */
  { from: 46, to: 75,  exp: 0.95 },   /* 하드 */
  { from: 76, to: 120, exp: 0.95 },   /* 지옥 */
];
function stageDisplayLvl(stageIdx, diff) {
  const si = clamp(stageIdx | 0, 0, STAGES.length - 1);
  const d = clamp(diff == null ? 0 : (diff | 0), 0, DIFFICULTIES.length - 1);
  const band = STAGE_DISPLAY_LVL_BANDS[d] || STAGE_DISPLAY_LVL_BANDS[0];
  const t = si / (STAGES.length - 1);
  return Math.round(band.from + (band.to - band.from) * Math.pow(t, band.exp));
}
/* stages of region r cleared */
function countRegionCleared(cleared, r) {
  let n = 0; for (let s = 0; s < 10; s++) if (cleared.includes(r * 10 + s)) n++;
  return n;
}
function regionsCleared(cleared) {
  let n = 0; for (let r = 0; r < 6; r++) if (countRegionCleared(cleared, r) === 10) n++;
  return n;
}

/* =========================================================
   ENEMY STAT BLOCK + RECOMMENDED CP (권장 전투력)
   Single source of truth: battle.js makeEnemy() builds every unit from enemyCombatStats(),
   and stageRecCP() scores those exact stats, so the shown 권장 CP always matches the fight.
   ========================================================= */
/* =========================================================
   NORMAL 1-1 ~ 1-10 첫날 손맛 완화 (2026-12-29) — 노멀 난이도 1지역 몬스터 HP/ATK/DEF 만 완만하게 낮춘다
   · 대상: diff 0(노멀) & stageIdx 0..9 (1-1 ~ 1-10) — 보스·쫄따구 포함(enemyCombatStats 를 공유하므로 자동 적용)
   · 그 외(2지역~6지역 · 하드 · 지옥 · 드랍 절대 게이트 · 보상/XP/골드)는 이 표를 타지 않아 무변경
   · 1-1~1-4 는 신규 솔로가 쾌적하게 통과, 1-10 보스는 첫날 관문 수준으로 남도록 1-1 → 1-10 완만 상승 곡선
   · 완화된 1-1~1-10 의 권장 CP(recCP)는 실측 cp80 재보정표(REC_CP_EARLY_NORMAL)가 덮어쓴다 */
const NORMAL_EARLY_SOFTEN = {
  hp:  [0.34, 0.36, 0.38, 0.42, 0.45, 0.47, 0.49, 0.51, 0.54, 0.50],
  atk: [0.38, 0.40, 0.43, 0.47, 0.50, 0.52, 0.54, 0.56, 0.59, 0.55],
  def: [0.40, 0.42, 0.45, 0.49, 0.52, 0.54, 0.56, 0.58, 0.61, 0.57],
};
const EARLY_SOFT_ONE = { hp: 1, atk: 1, def: 1 };
function earlyNormalScale(stageIdx, diff) {
  const si = stageIdx | 0;
  if ((diff | 0) !== 0 || si < 0 || si >= NORMAL_EARLY_SOFTEN.hp.length) return EARLY_SOFT_ONE;
  return { hp: NORMAL_EARLY_SOFTEN.hp[si], atk: NORMAL_EARLY_SOFTEN.atk[si], def: NORMAL_EARLY_SOFTEN.def[si] };
}

function enemyCombatStats(stageIdx, key, boss, diff, raw) {
  const st = STAGES[clamp(stageIdx | 0, 0, STAGES.length - 1)];
  const dm = DIFFICULTIES[clamp(diff | 0, 0, DIFFICULTIES.length - 1)] || DIFFICULTIES[0];
  /* 2026-12-28 hardcore scaling: 1.65 / 1.35 / 0.85 per stage level (was 0.95 / 0.90 / 0.50) */
  const hpScale = (1 + 1.65 * (st.lvl - 1)) * dm.hpMul;
  const atkScale = (1 + 1.35 * (st.lvl - 1)) * dm.atkMul;
  const defScale = (1 + 0.85 * (st.lvl - 1)) * dm.defMul;
  const soft = raw ? EARLY_SOFT_ONE : earlyNormalScale(stageIdx, diff);
  if (boss) {
    const b = st.boss, base = ENEMIES[b.key], rb = !!st.isBoss;
    return {
      maxHp: Math.round(base.hp * hpScale * b.mult * (rb ? 1.25 : 0.70) * soft.hp),
      atk: Math.round(base.atk * atkScale * b.atkMult * (rb ? 1.12 : 0.82) * soft.atk),
      def: Math.round((base.def * defScale * 1.25 + 2) * soft.def),
      spd: base.spd * (rb ? 1.30 : 1.25), crit: base.crit + 4, critDmg: 160, acc: 85, dodge: 0,
    };
  }
  const base = ENEMIES[key];
  return {
    maxHp: Math.round(base.hp * hpScale * soft.hp),
    atk: Math.round(base.atk * atkScale * 0.95 * soft.atk),
    def: Math.round(base.def * defScale * soft.def),
    spd: base.spd, crit: base.crit, critDmg: 160, acc: 85, dodge: 0,
  };
}

/* ---------- NORMAL · HARD · HELL (2026-12-28) ----------
   Normal 60 stages → clear 6-10 unlocks 하드 (1-1…) → clear 하드 6-10 unlocks 지옥.
   Enemy multipliers, rewards (xp/gold) and a drop-grade tier shift per difficulty. */
const DIFFICULTIES = [
  { id: 0, key: 'normal', name: '노멀', en: 'NORMAL', color: '#d8cfb8', hpMul: 1.0,  atkMul: 1.0, defMul: 1.0,  xpMul: 1.0, goldMul: 1.0,  dropTierShift: 0 },
  { id: 1, key: 'hard',   name: '하드', en: 'HARD',   color: '#e6a04c', hpMul: 3.4,  atkMul: 2.3, defMul: 1.8,  xpMul: 2.4, goldMul: 2.8,  dropTierShift: 1 },
  { id: 2, key: 'hell',   name: '지옥', en: 'HELL',   color: '#e05252', hpMul: 28.0, atkMul: 9.5, defMul: 5.5,  xpMul: 9.0, goldMul: 14.0, dropTierShift: 2 },
];
const DROP_GATES = [
  { grade: 3, name: '영웅', progIdx: 59,  text: '노멀 6-10 이상 (하드·지옥 전 구간)' },
  { grade: 4, name: '전설', progIdx: 119, text: '하드 6-10 이상 (지옥 전 구간)' },
  { grade: 5, name: '신화', progIdx: 120, text: '지옥 1-1 이상' },
];
/* absolute drop gate: progIdx = diff*60 + stageIdx (0..179) → the highest grade that may EVER drop there */
function dropGradeCap(diff, stageIdx) {
  const progIdx = clamp(diff | 0, 0, DIFFICULTIES.length - 1) * 60 + clamp(stageIdx | 0, 0, STAGES.length - 1);
  if (progIdx >= 120) return 5;   /* 지옥 1-1 ~ : 신화 해금 */
  if (progIdx >= 119) return 4;   /* 하드 6-10   : 전설 해금 */
  if (progIdx >= 59) return 3;    /* 노멀 6-10   : 영웅 해금 */
  return 2;
}

/* ---------- OFFLINE REWARD (2026-12-30 사용자 지시: "오프모드 보상은 50% 조정하자") — 50% of online (50% cut), 5min min, 24h cap ---------- */
const OFFLINE_EFFICIENCY = 0.50;
const OFFLINE_MIN_SEC = 300;
const OFFLINE_MAX_SEC = 86400;
const OFFLINE_AVG_CLEAR_SEC = 95;
const OFFLINE_MAX_DROPS = 12;

/* enemy-side power: same weights as heroPower() in state.js, applied to the enemy stat block */
function enemyPower(e) {
  return e.atk * 2.4 + e.def * 2.0 + e.maxHp * 0.18 + e.spd * 1.6 + e.crit * 2.2
    + (e.critDmg || 0) * 0.9 + (e.acc || 0) * 1.2 + (e.dodge || 0) * 2.6;
}

/* summed threat of every unit in all 3 waves of a stage (2026-12-29: 3/3 쫄따구 '~key' 포함) */
function stageEnemyThreat(stageIdx) {
  const si = clamp(stageIdx | 0, 0, STAGES.length - 1);
  const st = STAGES[si];
  let S = 0;
  for (const wave of st.waves) {
    for (const k of wave) {
      const e = waveUnitStats(si, k, 0);
      S += enemyPower(e);
    }
  }
  return S;
}

/* ---------- AUTHORITATIVE CALIBRATION (2026-12-28): measured on the REAL Battle engine ----------
   The 12-28 hardcore update raised enemy scaling (hp 1+1.65(L-1) · atk 1+1.35(L-1) · def 1+0.85(L-1))
   and added 하드/지옥 multipliers, but the old regression (558.9·S^0.0752·lvl^0.5886, diff = S_d/S_0)
   ignored the boss/region jumps and the difficulty multipliers, so the map showed 여유/적정 while the
   party was wiped. This formula is NOT re-based from the old one — every one of the 180 stage×difficulty
   fights was measured with the real engine (headless virtual clock, seeded PRNG, N=30~40 battles/point):

     reference party = the real save composition (그림자칼날 + 수호기사 + 흑마도사). Its combat stats are
     scaled by k (atk·matk·def·hp·critDmg·skillPct·spd·crit·dodge·acc, same caps as State.derive()), the
     k at which the win rate crosses 80% is found by bisection on log k, and the party CP at that k is
     cp80(i, d). The fit below matches all 180 cp80 values: max error 4.4%, RMS 1.2%.

       cp80(i, 0) = REC_CP_K · lvl^REC_CP_LVL_EXP · (boss ? REC_CP_BOSS_MUL : 1) · REGION[r] · (aoeBoss ? REC_CP_AOE_MUL : 1)
       cp80(i, d) = cp80(i, 0) · exp(c0 + c1·ln lvl + c2·F0 + c3·Fd + c4·AD0 + c5·aoeBoss)   (d > 0)
         F0      = ln(120 / (120 + avg enemy DEF))            normal-difficulty damage-mitigation factor
         Fd      = ln(120 / (120 + avg enemy DEF_d))          difficulty-d scaled mitigation factor
         AD0     = ln(avg enemy ATK / avg enemy DEF)          stage enemy profile (cultist ↔ golem waves)
         aoeBoss = 1 for the final boss 6-10 (whole-party '심판' AoE), else 0
     Measured: 1-1 1,107 → 1-10 2,821 → 2-10 4,558 → 3-10 6,150 → 6-10 11,714
               하드 1-1 1,708 → 6-10 23,644 · 지옥 1-1 4,378 → 6-10 96,250 */
const REC_CP_K = 1100.48, REC_CP_LVL_EXP = 0.5706, REC_CP_BOSS_MUL = 1.07702, REC_CP_AOE_MUL = 1.05064;
const REC_CP_REGION_MUL = [1.0, 1.05338, 1.06535, 1.05876, 1.03262, 1.07864];
const REC_CP_DIFF = [
  null,
  { c0: 0.8533,  lvl: 0.183,   f0: -4.5342, fd: 3.6353,  ad: -0.253,  aoe: 0.0713 },  /* 하드 */
  { c0: 0.9043,  lvl: -0.2981, f0: -0.016,  fd: -0.728,  ad: 0.3225,  aoe: 0.0761 },  /* 지옥 */
];
/* 2026-12-29 노멀 1지역(1-1~1-10) 손맛 완화 후 실측 재보정 — 12-28 보정과 같은 기준(같은 레퍼런스 세이브 · SIM.find80 파티 스탯 k 스케일 · N=30).
   완화 전 실측 cp80: 1089 · 1256 · 1463 · 1597 · 1782 · 1891 · 1992 · 2091 · 2208 · 2459
   완화 후 실측 cp80:  722 ·  895 · 1027 · 1177 · 1275 · 1387 · 1483 · 1638 · 1747 · 1881  (10 단위 반올림)
   → 노멀 1-1~1-10 10칸만 이 표로 덮어쓴다. 2지역~6지역·하드·지옥·무한의 탑 11F+ 는 기존 공식 그대로. */
const REC_CP_EARLY_NORMAL = [720, 900, 1030, 1180, 1280, 1390, 1480, 1640, 1750, 1880];
const _stageRecCPCache = {};
const _stageEnemyAggCache = {};
function stageEnemyThreatDiff(stageIdx, diff) {
  const si = clamp(stageIdx | 0, 0, STAGES.length - 1);
  const st = STAGES[si];
  let S = 0;
  for (const wave of st.waves) {
    for (const k of wave) {
      const e = waveUnitStats(si, k, diff);
      S += enemyPower(e);
    }
  }
  return S;
}
/* summed hp/atk/def of every unit in all 3 waves at difficulty d (+ per-unit averages) */
function stageEnemyAgg(stageIdx, diff, raw) {
  const si = clamp(stageIdx | 0, 0, STAGES.length - 1);
  const dd = clamp(diff | 0, 0, DIFFICULTIES.length - 1);
  const ck = si * 3 + dd;
  if (!raw && _stageEnemyAggCache[ck]) return _stageEnemyAggCache[ck];
  const st = STAGES[si];
  let hp = 0, atk = 0, def = 0, n = 0;
  for (const wave of st.waves) {
    for (const k of wave) {
      /* 2026-12-29: 권장 CP 실측 보정식(12-28)은 쫄따구 추가 전 구성(3+3+1) 기준 — 쫄따구는 이 집계에서 제외해 권장 CP 를 그대로 유지 */
      if (isMinionToken(k)) continue;
      const e = waveUnitStats(si, k, dd, raw);
      hp += e.maxHp; atk += e.atk; def += e.def; n++;
    }
  }
  n = n || 1;
  const out = { hp, atk, def, n, mhp: hp / n, matk: atk / n, mdef: def / n };
  if (!raw) _stageEnemyAggCache[ck] = out;
  return out;
}
function stageRecCP(stageIdx, diff) {
  const si = clamp(stageIdx | 0, 0, STAGES.length - 1);
  const d = clamp(diff | 0, 0, DIFFICULTIES.length - 1);
  const ck = si * 3 + d;
  if (_stageRecCPCache[ck] != null) return _stageRecCPCache[ck];
  /* 2026-12-29: 노멀 1-1~1-10 손맛 완화 → 실측 cp80 재보정표가 공식을 덮어쓴다 (다른 칸 무변경) */
  if (d === 0 && REC_CP_EARLY_NORMAL[si] != null) {
    _stageRecCPCache[ck] = REC_CP_EARLY_NORMAL[si];
    return REC_CP_EARLY_NORMAL[si];
  }
  const st = STAGES[si];
  const lvl = Math.max(1, st.lvl);
  const aoeBoss = (st.isBoss && st.boss && st.boss.aoe) ? 1 : 0;
  let raw = REC_CP_K * Math.pow(lvl, REC_CP_LVL_EXP) * (st.isBoss ? REC_CP_BOSS_MUL : 1)
    * (REC_CP_REGION_MUL[st.region] || 1) * (aoeBoss ? REC_CP_AOE_MUL : 1);
  if (d > 0) {
    const c = REC_CP_DIFF[d];
    /* 2026-12-29: d>0 공식의 F0/AD0 는 1지역 손맛 완화 전(원래) 노멀 적 집계를 쓴다 — 하드·지옥 1-1~1-10 권장 CP 를 완화 전과 똑같이 보존 */
    const g0 = stageEnemyAgg(si, 0, true), gd = stageEnemyAgg(si, d);
    const F0 = Math.log(120 / (120 + g0.mdef));
    const Fd = Math.log(120 / (120 + gd.mdef));
    const AD0 = Math.log(g0.matk / g0.mdef);
    raw *= Math.exp(c.c0 + c.lvl * Math.log(lvl) + c.f0 * F0 + c.fd * Fd + c.ad * AD0 + c.aoe * aoeBoss);
  }
  const v = Math.max(10, Math.round(raw / 10) * 10);
  _stageRecCPCache[ck] = v;
  return v;
}

/* CP rating colors: myCP vs 권장 CP (= CP that wins ~80% on the real engine) */
const CP_RATING = {
  hi:  { label:'여유', color:'#6ee7b7' },
  ok:  { label:'여유', color:'#f5c872' },
  mid: { label:'적정', color:'#fbbf24' },
  low: { label:'위험', color:'#f87171' },
};
/* 2026-12-28 실측 재조정: 승률 곡선이 매우 가파르다(권장 CP에서 80% → 0.95배면 ~45% → 1.08배면 ~97%).
   실측 표본(180 스테이지·난이도, 1,199 측정점): 여유(hi ≥1.15) 100% · 여유(ok 1.08~1.15) 평균 99.7%·최소 95%
   · 적정(0.95~1.08) 평균 78.4% (중앙 80%) · 위험(<0.95) 평균 13.5% — 95% 표본이 승률 50% 이하. */
function cpRating(myCP, recCP) {
  if (!recCP || recCP <= 0) return 'ok';
  const r = myCP / recCP;
  if (r >= 1.15) return 'hi';
  if (r >= 1.08) return 'ok';
  if (r >= 0.95) return 'mid';
  return 'low';
}

/* =========================================================
   SKILL TREE TRAITS (2026-12-28 대규모 개편 — 기존 3줄 특성 완전 삭제)
   · 페이지 3개(1/2/3): 각 페이지가 독립된 투자 배분을 저장하고 같은 총 포인트 풀을 쓴다.
   · 포인트 총량 = 레벨(= P) + 전설·신화 +15강 도감 보상(+1 P × 최대 54개)
   · 트리 3종(공격형 · 방어형 · 유틸형) — 각 트리 최대 100 P (Tier 1~4 = 99 P + Tier 5 최종 캡스톤 1 P)
       공격형 100 P → 피흡 10%   |   방어형 100 P → 피감 10%   |   유틸형 100 P → 골드·드랍률 ×1.30 (곱연산)
   · 노드 선행 조건: 각 티어는 앞 티어(해당 트리 누적 투자) 일정 포인트 이상일 때 해금 (SKILLTREE_TIER_REQ)
   · 빌드 배지 자동 판정: 한 트리 80%+ → 공격/방어/유틸형 · 두 트리 균형 → 혼합형 · 세 트리 분산 → 자유형
   ========================================================= */
const SKILLTREE_PAGES = 3;
const SKILLTREE_CAP = 100;                          /* 한 트리 최대 투자 = 100 P */
const SKILLTREE_TIER_REQ = [0, 5, 15, 30, 99];      /* tier 1→2 = 5 P · 2→3 = 15 P · 3→4 = 30 P · 4→5(캡스톤) = 99 P */
const SKILLTREE_EFFECT_KEYS = ['atkPct','matkPct','defPct','hpPct','critAdd','critDmgAdd','spdPct','dodgeAdd','accAdd','skillPctAdd','goldPctAdd','dropPctAdd','xpPct','luckPct','cdPct','shieldPct','drain','dmgReduce','goldMul','dropMul'];
const SKILL_TREES = [
  { key:'offense', name:'공격형', en:'OFFENSE', color:'#ff5a3c', icon:'ic_skill_slash',
    desc:'공격 · 치확 · 치피 · 공속 · 스킬 위력 → 100 P 최종 캡스톤 피흡 10%',
    nodes:[
      { id:'o_t1a', tier:1, name:'검날 연마',   icon:'ic_skill_slash',    max:5,  eff:{ atkPct:1.5 },                desc:'파티 공격력 +1.5% / P' },
      { id:'o_t1b', tier:1, name:'치명 감각',   icon:'ic_skill_shadow',   max:6,  eff:{ critAdd:0.5 },               desc:'파티 치확 +0.5%p / P' },
      { id:'o_t2a', tier:2, name:'분노의 잔향', icon:'ic_skill_rage',     max:8,  eff:{ atkPct:1.5 },                desc:'파티 공격력 +1.5% / P' },
      { id:'o_t2b', tier:2, name:'파열의 직감', icon:'ic_skill_judgment', max:8,  eff:{ critDmgAdd:2.0 },            desc:'파티 치피 +2% / P' },
      { id:'o_t3a', tier:3, name:'광속 연격',   icon:'ic_skill_frost',    max:12, eff:{ spdPct:0.7 },                desc:'파티 공속 +0.7% / P' },
      { id:'o_t3b', tier:3, name:'전투 본능',   icon:'ic_skill_meteor',   max:12, eff:{ skillPctAdd:1.5 },           desc:'파티 스킬 위력 +1.5% / P' },
      { id:'o_t4a', tier:4, name:'학살의 미학', icon:'ic_skill_judgment', max:24, eff:{ atkPct:0.8, critDmgAdd:0.5 }, desc:'공격력 +0.8% · 치피 +0.5% / P' },
      { id:'o_t4b', tier:4, name:'피의 갈망',   icon:'ic_skill_rage',     max:24, eff:{ critAdd:0.15, spdPct:0.2 },  desc:'치확 +0.15%p · 공속 +0.2% / P' },
      { id:'o_cap', tier:5, name:'혈광',        icon:'ic_skill_rage',     max:1,  eff:{ drain:10 },                   desc:'최종 캡스톤 · 생명력 흡수(피흡) +10% — 공격형 100 P 완성!', capstone:true, capText:'피흡 10%' },
    ] },
  { key:'defense', name:'방어형', en:'DEFENSE', color:'#7fd0ff', icon:'ic_skill_aegis',
    desc:'생명력 · 방어 · 회피 · 보호막 → 100 P 최종 캡스톤 피감 10%',
    nodes:[
      { id:'d_t1a', tier:1, name:'철벽 갑옷',   icon:'ic_skill_aegis',    max:5,  eff:{ defPct:1.5 },                 desc:'파티 방어력 +1.5% / P' },
      { id:'d_t1b', tier:1, name:'생명의 샘',   icon:'ic_skill_plague',   max:6,  eff:{ hpPct:1.5 },                  desc:'파티 생명력 +1.5% / P' },
      { id:'d_t2a', tier:2, name:'가시 갑주',   icon:'ic_skill_aegis',    max:8,  eff:{ defPct:1.2 },                 desc:'파티 방어력 +1.2% / P' },
      { id:'d_t2b', tier:2, name:'불굴',        icon:'ic_skill_judgment', max:8,  eff:{ hpPct:1.5 },                  desc:'파티 생명력 +1.5% / P' },
      { id:'d_t3a', tier:3, name:'민첩한 발놀림', icon:'ic_skill_frost',  max:12, eff:{ dodgeAdd:0.2 },               desc:'파티 회피 +0.2 / P' },
      { id:'d_t3b', tier:3, name:'성벽',        icon:'ic_skill_aegis',    max:12, eff:{ shieldPct:0.5 },              desc:'전투 시작 보호막 +0.5% (최대 생명력 대비) / P' },
      { id:'d_t4a', tier:4, name:'강철의 의지', icon:'ic_skill_judgment', max:24, eff:{ defPct:1.0, hpPct:0.8 },      desc:'방어력 +1.0% · 생명력 +0.8% / P' },
      { id:'d_t4b', tier:4, name:'회피 본능',   icon:'ic_skill_shadow',   max:24, eff:{ dodgeAdd:0.15, shieldPct:0.25 }, desc:'회피 +0.15 · 보호막 +0.25% / P' },
      { id:'d_cap', tier:5, name:'불굴의 맹세', icon:'ic_skill_aegis',    max:1,  eff:{ dmgReduce:10 },               desc:'최종 캡스톤 · 받는 피해 감소(피감) 10% — 방어형 100 P 완성!', capstone:true, capText:'피감 10%' },
    ] },
  { key:'utility', name:'유틸형', en:'UTILITY', color:'#f5c872', icon:'ic_menu_gold',
    desc:'경험치 · 행운 · 골드 · 드랍률 · 쿨감 → 100 P 최종 캡스톤 골드·드랍률 ×1.30',
    nodes:[
      { id:'u_t1a', tier:1, name:'탐험의 지혜', icon:'ic_skill_frost',    max:5,  eff:{ xpPct:1.5 },                  desc:'경험치 획득 +1.5% / P' },
      { id:'u_t1b', tier:1, name:'행운의 여신', icon:'ic_menu_gold',      max:6,  eff:{ luckPct:1.5 },                desc:'행운 +1.5% / P' },
      { id:'u_t2a', tier:2, name:'황금 손',     icon:'ic_menu_gold',      max:8,  eff:{ goldPctAdd:1.2 },             desc:'골드 획득 +1.2% / P' },
      { id:'u_t2b', tier:2, name:'사냥꾼의 눈', icon:'ic_skill_shadow',   max:8,  eff:{ dropPctAdd:0.8 },             desc:'드랍 확률 +0.8% / P' },
      { id:'u_t3a', tier:3, name:'신속한 숨결', icon:'ic_skill_frost',    max:12, eff:{ cdPct:1.0 },                  desc:'스킬 쿨타임 -1% / P' },
      { id:'u_t3b', tier:3, name:'풍요의 감각', icon:'ic_menu_gold',      max:12, eff:{ goldPctAdd:0.6, dropPctAdd:0.5 }, desc:'골드 +0.6% · 드랍 +0.5% / P' },
      { id:'u_t4a', tier:4, name:'황금의 축복', icon:'ic_menu_gold',      max:24, eff:{ goldPctAdd:0.8 },             desc:'골드 획득 +0.8% / P' },
      { id:'u_t4b', tier:4, name:'풍요의 은총', icon:'ic_skill_meteor',   max:24, eff:{ dropPctAdd:0.8, xpPct:0.5 }, desc:'드랍 확률 +0.8% · 경험치 +0.5% / P' },
      { id:'u_cap', tier:5, name:'황금비',      icon:'ic_menu_gold',      max:1,  eff:{ goldMul:1.30, dropMul:1.30 }, desc:'최종 캡스톤 · 골드·드랍률 ×1.30 (곱연산) — 유틸형 100 P 완성!', capstone:true, capText:'골드·드랍 ×1.30' },
    ] },
];
const SKILL_TREE_NODE = {};
const SKILL_TREE_MAP = {};
SKILL_TREES.forEach((T, ti) => {
  SKILL_TREE_MAP[T.key] = T;
  T.nodes.forEach((n, i) => { SKILL_TREE_NODE[n.id] = Object.assign({}, n, { tree:T.key, treeName:T.name, treeIdx:ti, idx:i }); });
});
const SKILL_BUILD_BADGE = {
  offense: { key:'offense', name:'공격형', color:'#ff5a3c' },
  defense: { key:'defense', name:'방어형', color:'#7fd0ff' },
  utility: { key:'utility', name:'유틸형', color:'#f5c872' },
  mixed:   { key:'mixed',   name:'혼합형', color:'#c58bff' },
  free:    { key:'free',    name:'자유형', color:'#d8cfb8' },
};
const SKILL_EMPTY_PAGE = () => ({});
function skillTreeSpent(pageMap) {
  const out = { offense:0, defense:0, utility:0 };
  if (!pageMap || typeof pageMap !== 'object') return out;
  for (const id in pageMap) {
    const n = SKILL_TREE_NODE[id]; if (!n) continue;
    out[n.tree] += Math.max(0, Math.min(n.max, pageMap[id] | 0));
  }
  return out;
}
function skillTreeSpentTotal(pageMap) {
  const s = skillTreeSpent(pageMap);
  return s.offense + s.defense + s.utility;
}
/* rank map → aggregated effect (per-point effects are linear, goldMul/dropMul are multiplied) */
function skillTreeEffect(pageMap) {
  const eff = { atkPct:0, matkPct:0, defPct:0, hpPct:0, critAdd:0, critDmgAdd:0, spdPct:0, dodgeAdd:0, accAdd:0, skillPctAdd:0, goldPctAdd:0, dropPctAdd:0, xpPct:0, luckPct:0, cdPct:0, shieldPct:0, drain:0, dmgReduce:0, goldMul:1, dropMul:1 };
  if (!pageMap || typeof pageMap !== 'object') return eff;
  for (const id in pageMap) {
    const n = SKILL_TREE_NODE[id]; if (!n) continue;
    const r = Math.max(0, Math.min(n.max, pageMap[id] | 0)); if (!r) continue;
    const e = n.eff || {};
    for (const k in e) {
      if (k === 'goldMul' || k === 'dropMul') eff[k] = Math.round(eff[k] * Math.pow(e[k], r) * 1000) / 1000;
      else eff[k] = Math.round(((eff[k] || 0) + e[k] * r) * 100) / 100;
    }
  }
  return eff;
}
function skillTreeBuildBadge(pageMap) {
  const s = skillTreeSpent(pageMap);
  const total = s.offense + s.defense + s.utility;
  if (total <= 0) return SKILL_BUILD_BADGE.free;
  const arr = [['offense', s.offense], ['defense', s.defense], ['utility', s.utility]].sort((a, b) => b[1] - a[1]);
  if (arr[0][1] / total >= 0.8) return SKILL_BUILD_BADGE[arr[0][0]];
  if (arr[1][1] / total >= 0.2 && arr[2][1] / total < 0.2) return SKILL_BUILD_BADGE.mixed;
  return SKILL_BUILD_BADGE.free;
}
function skillTreeNodeUnlocked(tier, spentInTree) {
  return (spentInTree | 0) >= (SKILLTREE_TIER_REQ[Math.max(0, (tier | 0) - 1)] || 0);
}
function skillTreeTierRequirement(tier) { return SKILLTREE_TIER_REQ[Math.max(0, (tier | 0) - 1)] || 0; }

/* ---------- Daily rewarded-ad shop (2026-12-25 개편: 기존 골드 구매 상품 전면 삭제 → 광고 보상 3종 · 2026-12-30 다이아 보급 추가 → 4종) ----------
   골드 구매 버튼 없음 · 하루 횟수는 자정(로컬 날짜)에 초기화된다. ---------- */
const AD_SHOP = [
  { id:'gold', name:'광고 보고 골드 획득', en:'GOLD', icon:'assets/ic_menu_gold.webp', daily:5, cta:'광고 보고 받기',
    desc:'광고를 끝까지 시청하면 현재 진행도에 맞는 골드를 즉시 받습니다.' },
  { id:'gear', name:'광고 보고 장비 획득', en:'EQUIPMENT', icon:'assets/ic_menu_bag.webp', daily:5, cta:'광고 보고 받기',
    desc:'무기·방어구·투구·방패·반지·부츠 중 1개를 획득합니다. 희귀 등급 이상 확정.' },
  { id:'stat', name:'광고 보고 스탯 획득', en:'STAT POINT', icon:'assets/ic_menu_trait.webp', daily:1, cta:'광고 보고 받기',
    desc:'주인공의 스탯 포인트 +1을 받습니다. 인벤토리에서 원하는 능력치에 투자하세요.' },
  { id:'gem', name:'광고 보고 다이아 획득', en:'DIAMOND', icon:'assets/gem_icon.png', daily:10, gem:10, cta:'광고 보고 받기',
    desc:'광고 1회 시청 · 다이아 +10 (하루 10회)' },
];
const AD_SHOP_MAP = {}; AD_SHOP.forEach(s => AD_SHOP_MAP[s.id] = s);
const AD_DEMO_SECONDS = 3;      /* Pickle 샌드박스 데모 광고 길이(초) — APK AdMob 연동 시 실제 광고로 대체 */
const AD_GEAR_MIN_GRADE = 2;    /* 2 = 희귀 등급 이상 확정 */
/* local calendar date key — daily reset boundary for the ad shop */
function localDateKey(d) {
  d = d || new Date();
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), dd = String(d.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + dd;
}

/* ---------- Codex creatures (legacy 6-tile list — kept for old references) ---------- */
const CODEX = [
  { key:'wolf',     name:'잿빛 늑대',   img:'assets/mob_wolf.webp' },
  { key:'skeleton', name:'뼈기사',      img:'assets/mob_skeleton.webp' },
  { key:'cultist',  name:'일식 교도',   img:'assets/mob_cultist.webp' },
  { key:'golem',    name:'몰락 골렘',   img:'assets/mob_golem.webp' },
  { key:'warden',   name:'장벽의 파수꾼', img:'assets/boss_warden.webp' },
  { key:'eclipse',  name:'일식의 군주', img:'assets/boss_eclipse.webp' },
];

/* =========================================================
   CODEX v3 (2026-12-28) — 120 monster-kill entries + 1,134 gear×grade×enhance entries = 1,254
   · Monster: every one of the 60 stages × { 100 kills, 1,000 kills } → each reward = 스탯 포인트 +1
   · Gear: every ITEM_BASE (27) × 6 grades × 7 enhancement checkpoints (0/3/5/7/9/12/15)
            → permanent party-wide stat bonus, auto-collected once owned/reached
   ========================================================= */
const CODEX_KILL_TIERS = [
  { key:'100',  need:100,  reward:1 },
  { key:'1000', need:1000, reward:1 },
];
const MONSTER_CODEX = [];
STAGES.forEach((st, si) => {
  const region = REGION_DEFS[st.region];
  const enemy = st.isBoss ? st.boss.name : (ENEMIES[st.waves[0][0]] || {}).name || region.name;
  CODEX_KILL_TIERS.forEach((tier, ti) => {
    MONSTER_CODEX.push({
      key: 'k:' + si + ':' + ti, kind:'kill', stageIdx: si, tierIdx: ti, tierKey: tier.key,
      need: tier.need, reward: tier.reward,
      code: st.code, region: region.name, regionIdx: st.region,
      enemy, isBoss: st.isBoss,
      title: st.code + ' ' + region.name,
    });
  });
});
const MONSTER_CODEX_MAP = {}; MONSTER_CODEX.forEach(e => { MONSTER_CODEX_MAP[e.key] = e; });

/* gear codex enhancement checkpoints (7 tiers) */
const GEAR_CODEX_TIERS = [0, 3, 5, 7, 9, 12, 15];
/* which single permanent stat each gear-codex entry grants — rotated by base × grade × tier */
const CODEX_POOLS = {
  weapon_atk:  ['atk','crit','critDmg','atk','spd','atk','str','goldPct','atk','skillPct','dropPct','dex'],
  weapon_matk: ['matk','skillPct','matk','crit','int','matk','spd','goldPct','matk','critDmg','dropPct','luk'],
  ring_atk:    ['atk','crit','critDmg','atk','luk','atk','str','goldPct','atk','spd','dropPct','dex'],
  ring_matk:   ['matk','skillPct','matk','int','crit','matk','spd','goldPct','dropPct','luk','matk','critDmg'],
  armor:       ['hp','def','hp','vit','def','hp','str','hp','goldPct','def','dropPct','hp'],
  helm:        ['def','hp','acc','def','hp','int','def','dodge','dropPct','hp','goldPct','def'],
  shield:      ['def','hp','dodge','def','vit','def','hp','acc','def','dropPct','goldPct','hp'],
  boots:       ['dodge','def','acc','hp','dodge','def','dex','hp','dropPct','dodge','goldPct','def'],
};
function codexPoolKey(baseKey, B) {
  if (B.slot === 'weapon') return (B.stats.matk != null && B.stats.atk == null) ? 'weapon_matk' : 'weapon_atk';
  if (B.slot === 'ring') return (B.stats.matk != null && B.stats.atk == null) ? 'ring_matk' : 'ring_atk';
  return B.slot;   /* armor · helm · shield · boots */
}
/* bonus magnitude grows gently with grade (0..5) and enhancement checkpoint index (0..6) */
function codexBonusValue(stat, grade, ti) {
  const g = clamp(grade | 0, 0, 5), t = clamp(ti | 0, 0, 6);
  const r1d = v => Math.round(v * 10) / 10;
  switch (stat) {
    case 'atk': case 'matk': return 1 + g + Math.round(t * (1 + g * 0.4));
    case 'def':  return 1 + g + Math.round(t * (0.8 + g * 0.32));
    case 'hp':   return 6 + g * 5 + Math.round(t * (4 + g * 2));
    case 'acc':  return Math.round(1 + g * 0.6 + t * 0.8);
    case 'crit': return r1d(0.1 + 0.1 * g + 0.1 * t);
    case 'critDmg': return r1d(0.5 + 0.4 * g + 0.4 * t);
    case 'spd':  return Math.round((0.03 + 0.02 * g + 0.03 * t) * 100) / 100;   /* speed points → ×10 % */
    case 'dodge': return r1d(0.2 + 0.15 * g + 0.15 * t);
    case 'skillPct': return r1d(0.5 + 0.35 * g + 0.35 * t);
    case 'goldPct':  return r1d(0.2 + 0.15 * g + 0.15 * t);
    case 'dropPct':  return r1d(0.15 + 0.1 * g + 0.1 * t);
    case 'str': case 'dex': case 'vit': case 'int': case 'luk': return 1 + Math.round(g * 0.5 + t * 0.6);
  }
  return 0;
}
const CODEX_STAT_LABEL = {
  atk:'공격력', matk:'마법공격력', def:'방어력', hp:'생명력', acc:'명중', dodge:'회피',
  crit:'치확', critDmg:'치피', spd:'공속', skillPct:'스킬 위력', goldPct:'골드 획득', dropPct:'드랍 행운',
  str:'힘', dex:'민첩', vit:'체력', int:'지능', luk:'행운', drain:'생명력 흡수',
};
const CODEX_BONUS_ORDER = ['atk','matk','def','hp','acc','dodge','crit','critDmg','spd','skillPct','goldPct','dropPct','str','dex','vit','int','luk'];
function fmtCodexValue(stat, val, withSign) {
  const sign = withSign === false ? '' : '+';
  let num, pct = '';
  if (stat === 'spd') { num = Math.round(val * (BASE_STAT_DEFS.spd.scale || SPD_PCT_SCALE) * 10) / 10; pct = '%'; }
  else if (stat === 'crit' || stat === 'critDmg' || stat === 'skillPct' || stat === 'goldPct' || stat === 'dropPct' || stat === 'drain') { num = Math.round(val * 10) / 10; pct = '%'; }
  else num = Math.round(val * 10) / 10;
  return sign + (Number.isInteger(num) ? num : num.toFixed(1)) + pct;
}
function fmtCodexBonus(stat, val, withSign) {
  return (CODEX_STAT_LABEL[stat] || stat) + ' ' + fmtCodexValue(stat, val, withSign);
}
const GEAR_CODEX = [];
const GEAR_CODEX_MAP = {};
if (typeof ITEM_BASE !== 'undefined' && typeof SLOT !== 'undefined') {
  const baseNames = Object.keys(ITEM_BASE);
  baseNames.forEach((baseKey, bi) => {
    const B = ITEM_BASE[baseKey];
    const pool = CODEX_POOLS[codexPoolKey(baseKey, B)] || CODEX_POOLS.armor;
    const slotDef = SLOT[B.slot] || { icon:'ic_equip_sword' };
    /* display order: highest grade first (신화 → 일반) within each base so page 1 shows the rarest entries */
    for (let g = GRADES.length - 1; g >= 0; g--) {
      for (let ti = 0; ti < GEAR_CODEX_TIERS.length; ti++) {
        const enh = GEAR_CODEX_TIERS[ti];
        const stat = pool[(bi * 7 + g * 3 + ti * 5) % pool.length];
        const val = codexBonusValue(stat, g, ti);
        const key = baseKey + '|' + g + '|' + enh;
        const entry = {
          key, kind:'gear', baseKey, slot:B.slot, grade:g, enh, tierIdx:ti, stat, val,
          name: GRADES[g].prefix + ' ' + baseKey,
          text: fmtCodexBonus(stat, val),
          icon: slotDef.icon,
        };
        GEAR_CODEX.push(entry); GEAR_CODEX_MAP[key] = entry;
      }
    }
  });
}
const CODEX_TOTAL = MONSTER_CODEX.length + GEAR_CODEX.length;   /* 120 + 1,134 = 1,254 */
/* ---------- 전설·신화 +15강 도감 보상 (2026-12-28) ----------
   27종(전 부위) × 전설(4)·신화(5) × +15강 = 54개 — 수동 등록 시 기존 도감 능력치에 더해
   스탯 포인트 +1 P · 특성 포인트 +1 P 를 영구 획득 (중복 등록 불가). ---------- */
const CODEX_PLUS15_REWARD = { statPts:1, traitPts:1 };
function isPlus15RewardEntry(e) {
  return !!e && e.kind === 'gear' && (e.grade | 0) >= 4 && (e.enh | 0) >= 15;
}
const CODEX_PLUS15_ENTRIES = GEAR_CODEX.filter(isPlus15RewardEntry);
const CODEX_PLUS15_TOTAL = CODEX_PLUS15_ENTRIES.length;   /* 54 */

/* ---------- Achievements ---------- */
const ACHIEVEMENTS = [
  { id:'first',   name:'첫 발걸음',     desc:'잿빛 숲 1-1 클리어',              check:s => s.world.cleared.includes(0), pts:1 },
  { id:'map_mid', name:'대륙의 절반',   desc:'3개 지역 정복 (지역 보스 격파)',  check:s => regionsCleared(s.world.cleared) >= 3, pts:2 },
  { id:'conquer', name:'일식 정복자',   desc:'60개 스테이지 모두 클리어',        check:s => s.world.cleared.length >= 60, pts:3 },
  { id:'lv10',    name:'성장하는 영웅', desc:'파티 레벨 10 달성',               check:s => s.profile.level >= 10, pts:2 },
  { id:'mythic',  name:'신화의 주인',   desc:'신화 등급 장비 획득',             check:s => (s.world.stats.mythicFound || 0) > 0, pts:3 },
  { id:'enh7',    name:'대장장인의 혼', desc:'장비를 +7 이상 강화',             check:s => (s.world.stats.bestEnh || 0) >= 7, pts:2 },
  { id:'slayer',  name:'학살자',        desc:'누적 200마리 처치',               check:s => (s.world.stats.kills || 0) >= 200, pts:1 },
  { id:'rich',    name:'황금의 손',     desc:'골드 10,000 보유',                check:s => s.profile.gold >= 10000, pts:1 },
];

/* =========================================================
   MERCENARY HIRING HALL DATA (고용소 · NPC)
   ========================================================= */
/* 2026-12-30 고용소 NPC 밸런스 개편 — 배율 현실화(0.90 / 1.05 / 1.22 / 1.40×) + 후반 가격 상향
   · 일반 50% · 우수 30% · 희귀 15% · 특급 5% */
const MERC_TIERS = [
  { key:'common',  name:'일반', color:'#ddd5c4', base:0.90, jitter:0.02, weight:50,
    titles:['풋내기 용병','마을 경비병','떠돌이 검객','신입 모험가','용병단 견습'] },
  { key:'veteran', name:'우수', color:'#58a6ff', base:1.05, jitter:0.05, weight:30,
    titles:['노련한 용병','백전의 검객','성채 경비대장','숙련된 추적자','명성 높은 모험가'] },
  { key:'rare',    name:'희귀', color:'#ffd84a', base:1.22, jitter:0.05, weight:15,
    titles:['전장의 맹수','황금용병단 간부','지명수배 검객','왕국 특별수사관','붉은 맹세의 기사'] },
  { key:'elite',   name:'특급', color:'#ff3d58', base:1.40, jitter:0.05, weight:5,
    titles:['전설의 용병왕','대륙 최강의 창','일식의 사냥꾼','불패의 수호자','전쟁의 화신'] },
];
const NPC_NAMES = ['카엘','로웬','드레이크','미렌','가웨인','실비아','발렌','이리스','그레이','타이런','누아','베아트','할렌','세라','카시안','유리안','데인','린델','오스카','비온','아셀','노아','루크','에반','카이라','셀린','모건','하빈','웨스','리안','테오','하루','시온','엘린','아린','케런','두린','무엔'];

/* mercenary candidate base primary (no gear) */
function specPrimary(clsKey, lvl, mul) {
  const c = CLASSES[clsKey]; const P = zeroAlloc();
  if (!c) return P;
  for (const k of STAT_KEYS) P[k] = Math.round((c.base[k] + c.grow[k] * (lvl - 1)) * (mul && mul[k] != null ? mul[k] : 1));
  return P;
}
function sumPrimary(P) { let t = 0; for (const k of STAT_KEYS) t += P[k] || 0; return t; }
/* steep stat-scaled NPC mercenary price (2026-12-30 개편): C × lvl^1.455 × (total / class baseline)^5 × topF
   · ratio 1.40(특급) → pow(1.40,5)=5.378 · pow(50,1.455)=296.5 → Lv.50 특급 ≈ 2,700,000 G (250~300만 G)
   · ratio 0.90(일반) · Lv.1 → 1,693 × 1 × 0.5905 ≈ 1,000 G (초반 시작 골드 1,800 G 내) */
const MERC_PRICE_C = 1693;
const MERC_PRICE_LVL_EXP = 1.455;
function mercPrice(clsKey, lvl, mul) {
  const baseP = specPrimary(clsKey, lvl, null), P = specPrimary(clsKey, lvl, mul);
  const bTot = Math.max(1, sumPrimary(baseP)), tot = sumPrimary(P);
  const bMx = Math.max(...STAT_KEYS.map(k => baseP[k])), mx = Math.max(...STAT_KEYS.map(k => P[k]));
  const ratio = tot / bTot;
  const topF = 1 + clamp((mx / Math.max(1, bMx)) / Math.max(0.01, ratio) - 1, 0, 0.5) * 0.6;
  const raw = MERC_PRICE_C * Math.pow(lvl, MERC_PRICE_LVL_EXP) * Math.pow(ratio, 5) * topF;
  return prettyGold(raw);
}

/* =========================================================
   PLAYER EXCHANGE DATA (거래소 · mock other-player listings)
   Curated archetypes → level + stat^2.2 + gear grade/enh scaling
   ========================================================= */
const EXCHANGE_TEMPLATES = [
  { seller:'린델의주인', name:'린델',   title:'풋내기 모험가',   cls:'vanguard',  lvl:5,  mulTier:1.04, spread:[0.05,-0.04,0.07,-0.06,0.02], tier:0, grades:[1,2,2,1,2,1], enh:[1,1,0,0,0,0] },
  { seller:'주말전사',   name:'브록',   title:'주말 용병',       cls:'berserker', lvl:7,  mulTier:1.12, spread:[0.06,-0.05,0.04,-0.03,0.05], tier:0, grades:[2,2,1,2,1,2], enh:[2,2,1,0,1,0] },
  { seller:'달빛검객',   name:'세라',   title:'달빛의 칼날',     cls:'assassin',  lvl:9,  mulTier:1.22, spread:[0.04,0.08,-0.05,-0.02,0.09], tier:1, grades:[3,2,2,2,1,2], enh:[3,2,1,1,0,1] },
  { seller:'흑염술사',   name:'카시안', title:'흑염의 지배자',   cls:'arcanist',  lvl:12, mulTier:1.30, spread:[-0.03,0.02,-0.04,0.10,0.06], tier:1, grades:[3,3,3,2,3,3], enh:[4,3,2,2,3,2] },
  { seller:'강철의맹세', name:'가웨인', title:'철벽의 수호자',   cls:'paladin',   lvl:14, mulTier:1.28, spread:[0.06,0.01,0.08,-0.03,0.02], tier:2, grades:[4,3,3,3,3,3], enh:[5,4,3,3,2,2] },
  { seller:'서버최강',   name:'드레이크', title:'전장의 재앙',   cls:'berserker', lvl:18, mulTier:1.42, spread:[0.10,-0.02,0.08,-0.04,0.05], tier:2, grades:[4,4,4,4,5,4], enh:[6,5,5,4,3,3] },
  { seller:'일식헌터',   name:'아셀',   title:'일식의 화신',     cls:'assassin',  lvl:20, mulTier:1.60, spread:[0.08,0.12,0.04,-0.03,0.10], tier:3, grades:[5,5,5,5,5,5], enh:[9,8,8,7,6,6], god:true },
];
/* grade weights for exchange pricing (equipped item grade premium) */
const EX_GEAR_WEIGHT = [1, 2.5, 5, 11, 22, 45];
/* tunable exchange price constants: C × lvl^lvlExp × (total/STAT_NORM)^2.2 × gearF × enhF */
const EX_PRICE = { C: 6400, lvlExp: 0.22, statExp: 2.2, statNorm: 150, gearW: 0.005, gearE: 0.003 };
/* player-listed mercenary price bounds, listing fee (5% · min 50 G) and sale chance (shared by engine + price modal) */
const EX_LIST_MIN = 100;
const EX_LIST_MAX = 99999999;
const EX_LIST_FEE_RATE = 0.05;
const EX_LIST_FEE_MIN = 50;
/* only HEROIC (영웅 = GRADES index 3) or higher equipment in the bag may be listed on the exchange */
const EX_GEAR_MIN_GRADE = 3;
function exClampPrice(price) {
  const n = Math.round(+price);
  if (!isFinite(n)) return EX_LIST_MIN;
  return clamp(n, EX_LIST_MIN, EX_LIST_MAX);
}
function exListFee(price) { return Math.max(EX_LIST_FEE_MIN, Math.round(price * EX_LIST_FEE_RATE)); }
function exSaleChance(mv, price) { return clamp(0.30 * Math.pow(mv / Math.max(1, price), 1.5), 0.05, 0.85); }
/* =========================================================
   2026-12-28 메인 캐릭터 거래소 — 3일 등록 · 무한 고용 · 고용비 지속 수령
   · 등록 기간 72시간(3일) · 만료 시 자동 비활성(expired) · 기간 중 무제한 고용
   · 등록 수수료 5%(최소 50 G) 선납 · 취소·만료 시 반환 없음
   · [2026-12-28] 고용비 수령 수수료 10% · 장비 판매 수수료 10% (실수령 90%) — 공통 판매·수령 수수료
   · 고용 1회마다 고용비가 등록자에게 누적(totalEarned · hireFeeTotal · unclaimedGold=실수령 90%)
   · 고용한 용병은 24시간만 사용 가능(hireExpiresAt = hiredAt + 24h) — 지나면 자동 해제
   · 고용된 스냅샷 용병은 읽기 전용이며 전투 경험치가 본캐·스냅샷 어디에도 반영되지 않는다
   ========================================================= */
const EX_HERO_DURATION_MS = 3 * 24 * 60 * 60 * 1000;   /* 매물 등록 기간 3일(72h) */
const EX_HERO_DURATION_SEC = 259200;
const EX_HERO_HIRE_DURATION_MS = 24 * 60 * 60 * 1000;  /* 고용 사용 기간 24시간 */
const EX_HERO_HIRE_DURATION_SEC = 86400;
const EX_SALE_FEE_RATE = 0.10;          /* 공통 판매·수령 수수료 10% (용병 고용비 수령 · 장비 판매) */
const EX_HIRE_FEE_RATE = EX_SALE_FEE_RATE;
const EX_GEAR_SALE_FEE_RATE = EX_SALE_FEE_RATE;
const EX_VIRTUAL_HIRE_ROLLS = 2;      /* 클리어당 가상 유저 고용 시도 횟수 (성공 확률 = exSaleChance) */
/* 2026-12-29 거래소 가로 리스트 — 한 페이지 6행 (360×800 회전 실기기 6~8행 · 매물 증가 시 페이지 자동 증가) */
const EX_PAGE_SIZE = 6;
const EX_GEAR_LISTING_COUNT = 12;     /* 다른 유저 장비 매물(시뮬레이션) 수 — 거래소 활성 장비 매물 유지 */
/* 2026-12-29 다른 유저 장비 매물 템플릿 12종 — 부위·등급(영웅 3/전설 4/신화 5)·강화·가격 배율 */
const EXCHANGE_GEAR_TEMPLATES = [
  { seller:'달빛검객',     slot:'weapon', type:'대검',        grade:4, enh:7, ilvl:26, priceMul:1.05 },
  { seller:'린델의주인',   slot:'boots',  type:'철갑 부츠',    grade:3, enh:4, ilvl:18, priceMul:0.95 },
  { seller:'흑염술사',     slot:'helm',   type:'기사 투구',    grade:4, enh:5, ilvl:24, priceMul:1.15 },
  { seller:'주말전사',     slot:'armor',  type:'전투 갑옷',    grade:3, enh:6, ilvl:20, priceMul:1.00 },
  { seller:'강철의맹세',   slot:'shield', type:'타워 실드',    grade:3, enh:5, ilvl:22, priceMul:1.10 },
  { seller:'서버최강',     slot:'weapon', type:'할버드',       grade:5, enh:8, ilvl:35, priceMul:1.20 },
  { seller:'일식헌터',     slot:'ring',   type:'흑요석 반지',  grade:5, enh:6, ilvl:38, priceMul:1.00 },
  { seller:'달빛검객',     slot:'armor',  type:'판금 갑옷',    grade:4, enh:4, ilvl:30, priceMul:0.90 },
  { seller:'흑염술사',     slot:'weapon', type:'룬 블레이드',  grade:4, enh:3, ilvl:28, priceMul:0.92 },
  { seller:'린델의주인',   slot:'helm',   type:'전투 투구',    grade:3, enh:2, ilvl:10, priceMul:0.90 },
  { seller:'주말전사',     slot:'boots',  type:'전투화',       grade:3, enh:3, ilvl:14, priceMul:1.00 },
  { seller:'강철의맹세',   slot:'shield', type:'흑요석 방패',  grade:5, enh:9, ilvl:40, priceMul:1.10 },
];
/* =========================================================
   2026-12-29 전 유저 공지·보상 우편함 — 로컬/테스트 모드 샘플 우편
   (Supabase 004_mail.sql mail_inbox 와 같은 필드: title · body · gems · gold · item_json · expires_at)
   · itemSpec 은 State.mailEnsure() 가 장비로 한 번만 생성해 world.mail.items 에 보관한다
   · 2026-12-30 "우편함 보급금지" — 샘플 보급 우편 발송 제거: 신규/일반 유저 우편함은 0통으로 시작
     (탑 우편함 towerMail · 서버 mail_inbox 기능은 그대로 유지) */
const MAIL_SAMPLES = [];
/* 고용비 수령 수수료: floor(price × 10%) · 실수령 = price − 수수료 (90%) */
function exHireFee(price) { const p = Math.max(0, Math.floor(+price || 0)); return Math.floor(p * EX_HIRE_FEE_RATE); }
function exHirePayout(price) { const p = Math.max(0, Math.floor(+price || 0)); return p - exHireFee(p); }
/* 장비 판매 수수료: floor(price × 10%) · 판매자 실수령 = price − 수수료 (90%) */
function exGearSaleFee(price) { const p = Math.max(0, Math.floor(+price || 0)); return Math.floor(p * EX_GEAR_SALE_FEE_RATE); }
function exGearSalePayout(price) { const p = Math.max(0, Math.floor(+price || 0)); return p - exGearSaleFee(p); }
/* 남은 등록 기간을 "2일 23시간 58분 남음" 형식으로 */
function exRemainMs(expiresAt, now) {
  const t = now == null ? Date.now() : now;
  return Math.max(0, Math.ceil(((+expiresAt || 0) - t) / 1000)) * 1000;
}
function fmtExRemain(expiresAt, now) {
  const ms = exRemainMs(expiresAt, now);
  if (ms <= 0) return '만료됨';
  const totalMin = Math.floor(ms / 60000);
  const d = Math.floor(totalMin / 1440), h = Math.floor((totalMin % 1440) / 60), m = totalMin % 60;
  if (d > 0) return `${d}일 ${h}시간 ${m}분 남음`;
  if (h > 0) return `${h}시간 ${m}분 남음`;
  if (totalMin > 0) return `${m}분 남음`;
  const s = Math.max(1, Math.ceil(ms / 1000));
  return `${s}초 남음`;
}
/* 2026-12-28 고용 사용 기간(24시간) 남은 시간 — "23시간 58분 남음" (하루 단위 대신 시간 단위로 표기)
   1분 미만이면 "N초 남음" */
function fmtHireRemain(expiresAt, now) {
  const ms = exRemainMs(expiresAt, now);
  if (ms <= 0) return '만료됨';
  const totalMin = Math.floor(ms / 60000);
  const h = Math.floor(totalMin / 60), m = totalMin % 60;
  if (h > 0) return `${h}시간 ${m}분 남음`;
  if (totalMin > 0) return `${m}분 남음`;
  const s = Math.max(1, Math.ceil(ms / 1000));
  return `${s}초 남음`;
}
function fmtExRemainShort(expiresAt, now) {
  const ms = exRemainMs(expiresAt, now);
  if (ms <= 0) return '만료';
  const totalMin = Math.floor(ms / 60000);
  const d = Math.floor(totalMin / 1440), h = Math.floor((totalMin % 1440) / 60), m = totalMin % 60;
  if (d > 0) return `${d}일 ${h}시간 남음`;
  if (h > 0) return `${h}시간 ${m}분 남음`;
  return `${Math.max(1, totalMin)}분 남음`;
}

/* ---------- Util ---------- */
function randInt(a, b) { return Math.floor(Math.random() * (b - a + 1)) + a; }
function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
function fmt(n) { return Math.round(n).toLocaleString('ko-KR'); }
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function shuffle(arr) { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = arr[i]; arr[i] = arr[j]; arr[j] = t; } return arr; }
function weightedPickWeights(weights) {
  const sum = weights.reduce((a, b) => a + b, 0);
  let r = Math.random() * sum;
  for (let i = 0; i < weights.length; i++) { r -= weights[i]; if (r <= 0) return i; }
  return weights.length - 1;
}
function prettyGold(n) {
  if (!isFinite(n)) return Infinity;
  if (n < 10000) return Math.max(10, Math.round(n / 10) * 10);
  if (n < 100000) return Math.round(n / 100) * 100;
  if (n < 1000000) return Math.round(n / 1000) * 1000;
  return Math.round(n / 10000) * 10000;
}
/* gold amounts can explode (1,000 G ×1.2 every purchase, up to 100) — comma format, Korean units past 조 */
function fmtUnit(n) {
  if (!isFinite(n)) return '∞';
  if (n >= 1e20) { const v = n / 1e20; return (v >= 100 ? fmt(v) : (Math.round(v * 10) / 10).toLocaleString('ko-KR')) + '해'; }
  if (n >= 1e16) { const v = n / 1e16; return (v >= 100 ? fmt(v) : (Math.round(v * 10) / 10).toLocaleString('ko-KR')) + '경'; }
  if (n >= 1e12) { const v = n / 1e12; return (v >= 100 ? fmt(v) : (Math.round(v * 10) / 10).toLocaleString('ko-KR')) + '조'; }
  return fmt(n);
}
/* compact Korean unit format for big prices: 14,700 / 14.7만 / 125만 / 1.25억 */
function trimNum(v) { return (Math.round(v * 100) / 100).toLocaleString('ko-KR'); }
function fmtShort(n) {
  if (!isFinite(n)) return '∞';
  if (n >= 1e12) return trimNum(n / 1e12) + '조';
  if (n >= 1e8) return trimNum(n / 1e8) + '억';
  if (n >= 1e5) return trimNum(n / 1e4) + '만';
  return fmt(n);
}

/* =========================================================
   2026-12-29 — 4대 추가: 결투장(PvP) · 무한의 탑(50층) · 3/3 쫄따구 · 전투 광폭화
   ========================================================= */

/* ---------- 4) 전투 광폭화 (타임 어택) — 2분 ×2 / 4분 ×4 (적 공격력·공속) ---------- */
const ENRAGE_2X_SEC = 120;
const ENRAGE_4X_SEC = 240;
const ENRAGE_2X_MULT = 2;
const ENRAGE_4X_MULT = 4;
function enrageTierAt(elapsedSec) {
  const t = Number(elapsedSec) || 0;
  if (t >= ENRAGE_4X_SEC) return ENRAGE_4X_MULT;
  if (t >= ENRAGE_2X_SEC) return ENRAGE_2X_MULT;
  return 0;
}
function fmtClock(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
}

/* ---------- 3) 일반 모험 3/3 엘리트·보스전 쫄따구 2기 ----------
   wave 토큰 '~key' = 쫄따구. 3/3 웨이브는 [상단 쫄따구, @boss(가운데), 하단 쫄따구] 3슬롯.
   스펙 = 같은 스테이지·난이도의 엘리트/보스 최대 생명력 ×0.32 · 공격력 ×0.34 (방어·공속·치명은 일반 몹 기준). ---------- */
/* 2026-12-29 실측 시뮬(실세이브 파티 2-10 @권장 CP, 60표본) — 32%/34% 는 승률 78%→28% 로 급락해 밸런스 붕괴,
   14%/10% 로 낮춰 '쫄따구(부하)' 로서 78%→약 65% (한 단계 이내 하락) · 10층 보스 1마리 등 다른 구성은 그대로 */
const BOSS_MINION_HP_RATIO = 0.14;
const BOSS_MINION_ATK_RATIO = 0.10;
function isMinionToken(k) { return typeof k === 'string' && k.charAt(0) === '~'; }
function minionKeyOf(k) { return String(k || '').slice(1); }
function enemyMinionStats(stageIdx, key, diff) {
  const si = clamp(stageIdx | 0, 0, STAGES.length - 1);
  const st = STAGES[si];
  const bossS = enemyCombatStats(si, st.boss.key, true, diff);
  const base = ENEMIES[key] || ENEMIES.wolf;
  const norm = enemyCombatStats(si, key, false, diff);
  return {
    maxHp: Math.max(1, Math.round(bossS.maxHp * BOSS_MINION_HP_RATIO)),
    atk: Math.max(1, Math.round(bossS.atk * BOSS_MINION_ATK_RATIO)),
    def: norm.def, spd: base.spd, crit: base.crit, critDmg: 160, acc: 85, dodge: 0,
  };
}
/* 웨이브 토큰('@boss' / '~minion' / 일반 key) → 그 유닛의 전투 스탯 블록 */
function waveUnitStats(si, token, diff, raw) {
  const st = STAGES[si];
  if (token === '@boss') return enemyCombatStats(si, st.boss.key, true, diff, raw);
  if (isMinionToken(token)) return enemyMinionStats(si, minionKeyOf(token), diff);
  return enemyCombatStats(si, token, false, diff, raw);
}

/* ---------- 2) 무한의 탑 (1층 ~ 50층) ----------
   · 층마다 [스테이지, 난이도] 셀 하나를 그대로 사용한다 — 12-28 실측 보정표(stageRecCP 180셀)에서 뽑은 단조 증가 경로라
     표시 권장 CP 와 실제 난이도가 같은 기준을 쓴다. 1~10F 잿빛 숲 · 11~20F 침식된 광산 · 21~30F 잊혀진 대성당 · 31~40F 붉은 협곡 · 41~50F 일식의 왕좌.
   · 10층마다(10·20·30·40·50F) 그 구역 보스전 + 특성 포인트 +1 P (최대 +5 P).
   · 한 층 = 한 웨이브 (일반 3마리 / 보스 층 1마리) — 스테이지 3웨이브보다 짧아 표시 권장 CP 는 보수적(여유) 기준. ---------- */
const TOWER_MAX_FLOOR = 50;
const TOWER_BOSS_EVERY = 10;
const TOWER_TRAIT_STEP = 10;
const TOWER_TRAIT_MAX = Math.floor(TOWER_MAX_FLOOR / TOWER_TRAIT_STEP);   /* 5 */
/* 2026-12-29 층별 보상 체계 개편:
   · 엘리트 층(9·19·29·39·49F) = ◆ ELITE 단일 몬스터 · 최초 클리어 영웅(3) 등급 장비 1 확정 + 골드 + XP
   · 보스 층(10·20·30·40·50F) = ♛ BOSS · 특성 +1 P + 골드 + XP + 보스 확정 장비 1
   · 그 외 일반 층 = 골드 확정 + XP (기존 35% 확률 드랍 삭제 — 담백한 골드 보상) */
const TOWER_ELITE_FLOORS = [9, 19, 29, 39, 49];
const TOWER_ELITE_EVERY = 9;                 /* 9층마다(= X9F) 엘리트 층 — 백엔드 game_constants tower_elite_every 와 동일 */
const TOWER_ELITE_GRADE = 3;                 /* 영웅 등급 */
const TOWER_GOLD_MUL = 5;                    /* 재도전 골드 기준 배율 (1-1 95G → 475G × 25% 재도전) */
/* 2026-12-29 다이아 경제: 무한의 탑 입장 제한 · 층별 최초 클리어 다이아 · 일일 50다이아 · 스테이지 첫 클리어 다이아 · 다이아 소모처
   · 백엔드 game_constants (tower_daily_free · tower_extra_entry_gold · gem_stat_cost · gem_trait_cost · daily_bonus_gems ·
     stage_first_clear_gems · boss_first_clear_gems · tower_floor_gems) 와 동일 값 */
const TOWER_DAILY_FREE = 3;                  /* 무료 입장 3회/일 (KST 00:00 리셋) */
const TOWER_EXTRA_ENTRY_GOLD = 1000000;      /* 소진 시 1,000,000 G로 +1회 추가 입장 */
/* 2026-12-30 무한의 탑 하루 입장 상한 (총 최대 7회 = 무료 3 + 골드 2 + 광고 2)
   · 골드 추가 입장: 하루 최대 2회 (회당 1,000,000 G)
   · 광고 추가 입장: 골드 추가 2회를 전부 소진한 뒤에만 가능, 하루 최대 2회 (AdBridge.showRewarded) */
const TOWER_GOLD_EXTRA_MAX = 2;              /* 골드 추가 입장 최대 2회/일 */
const TOWER_AD_EXTRA_MAX = 2;                /* 광고 추가 입장 최대 2회/일 */
const GEM_STAT_COST = 200;                   /* 스탯 +1P = 200 다이아 */
const GEM_TRAIT_COST = 300;                  /* 특성 +1P = 300 다이아 */
const STAGE_FIRST_CLEAR_GEMS = 5;            /* 일반·엘리트 스테이지(X-1~X-9) 최초 클리어 +5 다이아 */
const BOSS_FIRST_CLEAR_GEMS = 50;            /* 보스 스테이지(X-10) 최초 클리어 +50 다이아 */
/* 일반 층(엘리트·보스 제외 40층) 최초 클리어 다이아 — 10층 단위 계단식 [10,15,20,25,30] (↔ 1~8F 10 · 11~18F 15 · 21~28F 20 · 31~38F 25 · 41~48F 30 = 합계 800) */
const TOWER_FLOOR_GEMS = [10, 15, 20, 25, 30];
/* [stageIdx, diffIdx] × 50 — stageRecCP(si,d) 오름차순 단조 증가 (보스 층 = 보스 스테이지) */
const TOWER_FLOOR_CELLS = [
  [0,0],[1,0],[2,0],[3,0],[4,0],[5,0],[6,0],[7,0],[8,0],[9,0],                 /* 1-10F  잿빛 숲 · 노멀 */
  [10,0],[11,0],[12,0],[13,0],[14,0],[15,0],[16,0],[17,0],[18,0],[19,0],      /* 11-20F 침식된 광산 · 노멀 */
  [20,1],[21,1],[22,1],[23,1],[24,1],[25,1],[26,1],[27,1],[28,1],[29,1],      /* 21-30F 잊혀진 대성당 · 하드 */
  [33,1],[34,1],[35,1],[36,1],[37,1],[38,1],[30,2],[31,2],[32,2],[39,2],      /* 31-40F 붉은 협곡 · 하드→지옥 */
  [50,2],[51,2],[52,2],[53,2],[54,2],[55,2],[56,2],[57,2],[58,2],[59,2],      /* 41-50F 일식의 왕좌 · 지옥 */
];
function towerCell(floor) {
  const f = clamp(floor | 0, 1, TOWER_MAX_FLOOR);
  return TOWER_FLOOR_CELLS[f - 1] || [0, 0];
}
function towerIsBossFloor(floor) {
  const f = clamp(floor | 0, 1, TOWER_MAX_FLOOR);
  return f % TOWER_BOSS_EVERY === 0;
}
/* 9·19·29·39·49F = 엘리트 층 (영웅 등급 장비 확정) — 보스 층(10의 배수)과 겹치지 않는다 */
function towerIsEliteFloor(floor) {
  const f = clamp(floor | 0, 1, TOWER_MAX_FLOOR);
  return TOWER_ELITE_FLOORS.indexOf(f) >= 0;
}
/* 일반 층 최초 클리어 다이아: 1~8F 10 · 11~18F 15 · 21~28F 20 · 31~38F 25 · 41~48F 30 (엘리트·보스 층은 0) */
function towerFloorGems(floor) {
  const f = clamp(floor | 0, 1, TOWER_MAX_FLOOR);
  if (towerIsBossFloor(f) || towerIsEliteFloor(f)) return 0;
  return TOWER_FLOOR_GEMS[Math.min(TOWER_FLOOR_GEMS.length - 1, Math.floor((f - 1) / 10))] || 0;
}
/* 10·20·30·40·50층 = 특성 포인트 +1 P 지급 층 */
function towerTraitMilestone(floor) { return towerIsBossFloor(floor); }
function towerEnemyStats(floor, key, boss) {
  const c = towerCell(floor), si = c[0], d = c[1];
  return boss ? enemyCombatStats(si, STAGES[si].boss.key, true, d) : enemyCombatStats(si, key, false, d);
}
const _towerFloorInfoCache = {};
function towerFloorInfo(floor) {
  const f = clamp(floor | 0, 1, TOWER_MAX_FLOOR);
  if (_towerFloorInfoCache[f]) return _towerFloorInfoCache[f];
  const c = towerCell(f), si = c[0], d = c[1];
  const st = STAGES[si], DM = DIFFICULTIES[d], R = REGION_DEFS[st.region];
  const boss = towerIsBossFloor(f), elite = towerIsEliteFloor(f);
  const mobs = (st.waves[1] || st.waves[0] || []).filter(k => !isMinionToken(k)).slice();   /* 3마리 구성 */
  const enemies = boss ? [{ key: st.boss.key, boss: true }]
    : (elite ? [{ key: st.boss.key, boss: false, elite: true }] : mobs.map(k => ({ key: k, boss: false })));
  const info = {
    floor: f, stageIdx: si, diff: d, diffName: DM.name, band: st.region, isBoss: boss, isElite: elite, code: f + 'F',
    name: (boss || elite) ? st.boss.name : st.name, regionName: R.name, en: R.en,
    lvl: stageDisplayLvl(si, d), recCP: stageRecCP(si, d),
    xp: Math.round(st.xp * DM.xpMul), gold: Math.round(st.gold * DM.goldMul * TOWER_GOLD_MUL),
    gems: towerFloorGems(f),
    enemies, traitReward: boss ? 1 : 0, bossDef: (boss || elite) ? st.boss : null,
    eliteReward: elite ? TOWER_ELITE_GRADE : null, bossReward: boss,
    bg: st.bg, filter: st.filter || '', tint: st.tint || '',
  };
  _towerFloorInfoCache[f] = info;
  return info;
}

/* =========================================================
   2026-12-30 4종 던전 허브 (무한의 탑 · 장비 던전 · 골드 던전 · 경험치 던전) — 각 1~50층
   · 4개 던전 모두 같은 50층 경로(TOWER_FLOOR_CELLS) 를 쓴다 — 층별 적 구성·권장 CP 동일, 보상만 다름.
   · 입장 규칙은 4개 던전 각각 독립 (KST 00:00 리셋): 무료 3 + 골드 추가 2(1,000,000 G) + 광고 추가 2 = 최대 7회/일
   · 재도전: 무한의 탑만 최초 클리어 1회 한정(재도전 = 골드·XP 25%) · 장비/골드/경험치 던전은 재도전도 100% 지급
   ========================================================= */
const DUNGEON_KEYS = ['tower', 'gear', 'gold', 'xp'];
const DUNGEON_MAX_FLOOR = TOWER_MAX_FLOOR;
const DUNGEON_DAILY_FREE = TOWER_DAILY_FREE;
const DUNGEON_EXTRA_ENTRY_GOLD = TOWER_EXTRA_ENTRY_GOLD;
const DUNGEON_GOLD_EXTRA_MAX = TOWER_GOLD_EXTRA_MAX;
const DUNGEON_AD_EXTRA_MAX = TOWER_AD_EXTRA_MAX;
const DUNGEON_DEFS = {
  tower: { key:'tower', name:'무한의 탑', short:'무한의 탑', icon:'assets/ic_menu_blade.webp',
    sub:'최초 클리어 다이아 · 보스 특성 +1P',
    note:'9·19·29·39·49F ◆ ELITE · 다이아 보너스 / 10·20·30·40·50F ♛ BOSS · 특성 +1P' },
  gear: { key:'gear', name:'장비 던전', short:'장비', icon:'assets/ic_menu_bag.webp',
    sub:'매 클리어 장비 드랍 100% · 50F 최초 클리어 신화 확정',
    note:'1F부터 전 등급 드랍 · 50F 최초 클리어 랜덤 신화 1개 확정 (1회)' },
  gold: { key:'gold', name:'골드 던전', short:'골드', icon:'assets/ic_menu_gold.webp',
    sub:'매 클리어 골드 100% · 40F 1,000,000 G 손익분기',
    note:'1F 15,000 G → 40F 1,000,000 G → 50F 1,800,000 G · 재도전도 100%' },
  xp: { key:'xp', name:'경험치 던전', short:'경험치', icon:'assets/ic_menu_trait.webp',
    sub:'매 클리어 경험치 100% · 1F 1-1 × 3배',
    note:'1F 210 XP → 50F 지옥 6-10 × 17.5판 · 재도전도 100%' },
};
function dungeonDef(key) { return DUNGEON_DEFS[key] || DUNGEON_DEFS.tower; }
function dungeonKeyOf(key) { return DUNGEON_DEFS[key] ? key : 'tower'; }

/* ---------- ① 무한의 탑: 엘리트층 다이아 보너스 (영웅 장비 확정 보상 대체) 25~50◆ ----------
   · 일반 층 최초 클리어 = towerFloorGems (10~30) · 엘리트 9·19·29·39·49F = 25/30/35/42/50 ◆ · 보스 층 = 0 (특성 +1P + XP) */
const TOWER_ELITE_GEMS = [25, 30, 35, 42, 50];
function towerEliteGems(floor) {
  const i = TOWER_ELITE_FLOORS.indexOf(clamp(floor | 0, 1, TOWER_MAX_FLOOR));
  return i >= 0 ? TOWER_ELITE_GEMS[i] : 0;
}
function towerFirstClearGems(floor) {
  const f = clamp(floor | 0, 1, TOWER_MAX_FLOOR);
  if (towerIsBossFloor(f)) return 0;
  if (towerIsEliteFloor(f)) return towerEliteGems(f);
  return towerFloorGems(f);
}

/* ---------- ② 장비 던전: 층별 등급 확률 (1F → 50F 부드러운 상승, 합 100%) ----------
   1F: 일반 60.0 · 매직 29.0 · 희귀 10.9939 · 영웅 0.005 · 전설 0.001 · 신화 0.0001 (%)
   50F: 일반 0 · 매직 0 · 희귀 12 · 영웅 48 · 전설 30 · 신화 10 (%) — data.js 지옥 6-10 hellDrops [8,20,29,32,10,1] 보다
        영웅(32→48) · 전설(10→30) · 신화(1→10) 전부 확실히 높다.
   t = (floor-1)/49 · ease = t^1.6 로 각 등급 가중치를 선형 보간한 뒤 합이 정확히 1 이 되게 정규화. ---------- */
const GEAR_DUNGEON_F1  = [60.0, 29.0, 10.9939, 0.005, 0.001, 0.0001];
const GEAR_DUNGEON_F50 = [0, 0, 12, 48, 30, 10];
const GEAR_DUNGEON_CURVE = 1.6;
function gearDungeonWeights(floor) {
  const f = clamp(floor | 0, 1, DUNGEON_MAX_FLOOR);
  const t = (f - 1) / (DUNGEON_MAX_FLOOR - 1);
  const e = Math.pow(t, GEAR_DUNGEON_CURVE);
  const raw = GEAR_DUNGEON_F1.map((a, i) => Math.max(0, a + (GEAR_DUNGEON_F50[i] - a) * e));
  const sum = raw.reduce((s, v) => s + v, 0) || 1;
  return raw.map(v => v / sum);
}
function gearDungeonDropPct(floor) { return gearDungeonWeights(floor).map(p => p * 100); }
function fmtDropPct(v) {
  if (!(v > 0)) return '0%';
  if (v >= 1) {
    let s = (Math.round(v * 10000) / 10000).toFixed(4).replace(/0+$/, '');
    if (s.endsWith('.')) s += '0';
    return s + '%';
  }
  if (v >= 0.001) return v.toFixed(5).replace(/0+$/, '') + '%';
  return v.toFixed(6).replace(/0+$/, '') + '%';
}
/* 던전 층 노드용 짧은 확률 표기 (예: 0.0001% · 0.55% · 1.99% · 10%) */
function fmtDropPctShort(v) {
  if (!(v > 0)) return '0%';
  if (v >= 10) return Math.round(v) + '%';
  if (v >= 1) return (Math.round(v * 100) / 100) + '%';
  if (v >= 0.01) return String(Math.round(v * 1000) / 1000) + '%';
  return String(Math.round(v * 10000) / 10000) + '%';
}

/* ---------- ③ 골드 던전: 층별 골드 보상 ----------
   앵커(로그 선형 보간): 1F 15,000 · 10F 70,000 · 25F 280,000 · 35F 650,000 · 40F 1,000,000 · 50F 1,800,000 G
   → 40F 이상 클리어해야 1,000,000 G 추가 입장이 본전 이상. ---------- */
const GOLD_DUNGEON_ANCHORS = [[1, 15000], [10, 70000], [25, 280000], [35, 650000], [40, 1000000], [50, 1800000]];
function goldDungeonGold(floor) {
  const f = clamp(floor | 0, 1, DUNGEON_MAX_FLOOR);
  const A = GOLD_DUNGEON_ANCHORS;
  let i = 1;
  while (i < A.length - 1 && f > A[i][0]) i++;
  const f0 = A[i - 1][0], v0 = A[i - 1][1], f1 = A[i][0], v1 = A[i][1];
  if (f >= f1) return v1;
  const t = (f - f0) / (f1 - f0);
  const v = Math.exp(Math.log(v0) + (Math.log(v1) - Math.log(v0)) * t);
  return Math.round(v / 100) * 100;
}

/* ---------- ④ 경험치 던전: 층별 경험치 보상 ----------
   1F = 일반 1-1 XP × 3배 = 210 · 50F = 지옥 6-10 클리어 XP × 17.5판 ≈ 2,414,003 (15~20판 범위)
   층 상승에 따라 지수 곡선(log-linear)으로 증가. ---------- */
const XP_DUNGEON_F1_MULT = 3;
const XP_DUNGEON_F50_RUNS = 17.5;
function xpDungeonBaseXp() { return Math.max(1, Math.round(STAGES[0].xp * XP_DUNGEON_F1_MULT)); }
function xpHell610Xp() { return Math.round(STAGES[STAGES.length - 1].xp * DIFFICULTIES[2].xpMul); }
function xpDungeonXp(floor) {
  const f = clamp(floor | 0, 1, DUNGEON_MAX_FLOOR);
  const x1 = xpDungeonBaseXp();
  const x50 = Math.round(xpHell610Xp() * XP_DUNGEON_F50_RUNS);
  if (f <= 1) return x1;
  if (f >= DUNGEON_MAX_FLOOR) return x50;
  const t = (f - 1) / (DUNGEON_MAX_FLOOR - 1);
  return Math.round(Math.exp(Math.log(x1) + (Math.log(x50) - Math.log(x1)) * t));
}

/* ---------- 1) 결투장 (PvP) — 주간 랭킹 보상 + AI 라이벌 100명 사다리 ----------
   · 주간 정산: 매주 월요일 00:00 KST · 지난 주 최종 순위 기준 계단식 골드 보상
   · 1위 100,000,000 G (1억) · 2위 6,000만 · 3위 4,000만 · 4~10위 2,000만 · 11~30위 800만 · 31~100위 300만 · 101위+ 50만
   · 라이벌 100명(1~100위) + 내 순위(최초 101위). 도전 승리 시 상대와 순위 교환, 패배 시 레이팅 소폭 하락. ---------- */
const PVP_DAILY_CHALLENGES = 5;
const PVP_LADDER_SIZE = 100;
const PVP_MAX_RANK = PVP_LADDER_SIZE + 1;     /* 101 = 라이벌 없음(최하위) */
const PVP_CHALLENGE_RANGE = 20;               /* 나보다 최대 20위 위까지 도전 가능 (아래는 전원) */
const PVP_BASE_RATING = 1000;
const PVP_WIN_BASE = 24;
const PVP_WIN_MIN = 12;
const PVP_WIN_MAX = 60;
const PVP_LOSE_PENALTY = 8;
const PVP_TOP_MULT = 2.6;                     /* 1위 라이벌 전투력 = 내 CP × 2.6 */
const PVP_BOTTOM_MULT = 0.72;                 /* 100위 라이벌 전투력 = 내 CP × 0.72 */
const PVP_LADDER_EXP = 1.55;
const PVP_RIVAL_SPD_MUL = 0.62;               /* 라이벌 행동 속도 보정 (공속 게이지) */
const PVP_RIVAL_SKILL_CHANCE = 0.24;
const PVP_RIVAL_SKILL_MULT = 1.45;
const PVP_RIVAL_UNIT_SCALE = 1.34;   /* 라이벌 유닛 스탯 보정 — 실측 시뮬(2026-12-29): 상대 전투력 == 내 CP 일 때 승률 ≈ 50% (보정 2.5) */
const PVP_WEEKLY_REWARDS = [
  { from:1,   to:1,    gold:100000000, label:'1위' },
  { from:2,   to:2,    gold:60000000,  label:'2위' },
  { from:3,   to:3,    gold:40000000,  label:'3위' },
  { from:4,   to:10,   gold:20000000,  label:'4~10위' },
  { from:11,  to:30,   gold:8000000,   label:'11~30위' },
  { from:31,  to:100,  gold:3000000,   label:'31~100위' },
  { from:101, to:9999, gold:500000,    label:'101위+' },
];
function pvpWeeklyReward(rank) {
  const r = clamp(Math.round(Number(rank) || PVP_MAX_RANK), 1, 9999);
  for (const t of PVP_WEEKLY_REWARDS) if (r >= t.from && r <= t.to) return t.gold;
  return PVP_WEEKLY_REWARDS[PVP_WEEKLY_REWARDS.length - 1].gold;
}
function pvpRewardLabel(rank) {
  const r = clamp(Math.round(Number(rank) || PVP_MAX_RANK), 1, 9999);
  for (const t of PVP_WEEKLY_REWARDS) if (r >= t.from && r <= t.to) return t.label;
  return PVP_WEEKLY_REWARDS[PVP_WEEKLY_REWARDS.length - 1].label;
}
function pvpWinDelta(myRating, oppRating) {
  const d = (Number(oppRating) || 0) - (Number(myRating) || 0);
  return clamp(PVP_WIN_BASE + Math.round(d / 20), PVP_WIN_MIN, PVP_WIN_MAX);
}
function pvpLadderMul(rank) {
  const r = clamp(Math.round(rank), 1, PVP_LADDER_SIZE);
  const t = (PVP_LADDER_SIZE - r) / (PVP_LADDER_SIZE - 1);
  return PVP_BOTTOM_MULT + (PVP_TOP_MULT - PVP_BOTTOM_MULT) * Math.pow(t, PVP_LADDER_EXP);
}
function pvpLadderPower(cp, rank) {
  return Math.max(200, Math.round(cp * pvpLadderMul(rank) / 10) * 10);
}

/* =========================================================
   2026-12-29 결투장 시즌 오픈 스위치 — 출시 후 첫 주간은 `DB 종합중`(잠금), 차주 월요일 00:00 KST 에 오픈
   · PVP_OPEN_AT_KST 가 미래면 자동으로 `DB 종합중 · 오픈까지 D일 H시간` 화면 + 도전·정산 잠금
   · 실제 출시 시: PVP_LAUNCH_DATE_KST 에 출시일(YYYY-MM-DD)을 넣고, PVP_OPEN_AT_KST 를 그 주의 차주 월요일 00:00:00+09:00 로 바꾸면 끝 (null/빈값 = 즉시 오픈)
   · 테스트 빌드 기본값: 2026-12-29 출시 가정 → 차주 월요일 2027-01-04 00:00 KST 오픈 예정 (결투장 화면의 `테스트 미리보기`로 사다리·도전·정산을 미리 눌러볼 수 있음)
   ========================================================= */
const PVP_LAUNCH_DATE_KST = '2026-12-29';
const PVP_OPEN_AT_KST = '2027-01-04T00:00:00+09:00';
function pvpOpenAtMs() {
  if (PVP_OPEN_AT_KST == null || PVP_OPEN_AT_KST === '') return 0;
  const t = Date.parse(PVP_OPEN_AT_KST);
  return Number.isFinite(t) ? t : 0;
}
/* 결투장 오픈 전(DB 종합중) 잠금 상태 — locked · 오픈까지 남은 ms/일/시간/분 · 표시용 오픈 시각(KST) */
function pvpLockInfo(now) {
  const t = now == null ? Date.now() : +now;
  const openAt = pvpOpenAtMs();
  if (!openAt || t >= openAt) return { locked:false, openAt, msLeft:0, days:0, hours:0, mins:0, openLabel:'', openIso: PVP_OPEN_AT_KST || '' };
  const msLeft = openAt - t;
  const totalMin = Math.floor(msLeft / 60000);
  const days = Math.floor(totalMin / 1440), hours = Math.floor((totalMin % 1440) / 60), mins = totalMin % 60;
  const k = new Date(openAt + 9 * 3600 * 1000);
  const dow = ['일','월','화','수','목','금','토'][k.getUTCDay()];
  const ymd = k.getUTCFullYear() + '-' + String(k.getUTCMonth() + 1).padStart(2, '0') + '-' + String(k.getUTCDate()).padStart(2, '0');
  const hm = String(k.getUTCHours()).padStart(2, '0') + ':' + String(k.getUTCMinutes()).padStart(2, '0');
  return { locked:true, openAt, msLeft, days, hours, mins, openLabel: ymd + ' (' + dow + ') ' + hm + ' KST', openIso: PVP_OPEN_AT_KST };
}

/* KST(Asia/Seoul, UTC+9) 기준 날짜/주간 키 — 일일 도전 리셋 = 자정 KST · 주간 정산 = 월요일 00:00 KST */
function kstDateKey(d) {
  const t = new Date((d == null ? Date.now() : +d) + 9 * 3600 * 1000);
  return t.getUTCFullYear() + '-' + String(t.getUTCMonth() + 1).padStart(2, '0') + '-' + String(t.getUTCDate()).padStart(2, '0');
}
function kstWeekKey(d) {
  const t = new Date((d == null ? Date.now() : +d) + 9 * 3600 * 1000);
  const dow = t.getUTCDay();                 /* 0 일 … 6 토 */
  const sinceMon = (dow + 6) % 7;
  const mon = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate() - sinceMon));
  return mon.getUTCFullYear() + '-' + String(mon.getUTCMonth() + 1).padStart(2, '0') + '-' + String(mon.getUTCDate()).padStart(2, '0');
}
/* 다음 주간 정산(월요일 00:00 KST)까지 남은 ms */
function kstWeekResetMs(now) {
  const t = (now == null ? Date.now() : +now) + 9 * 3600 * 1000;
  const d = new Date(t);
  const sinceMon = (d.getUTCDay() + 6) % 7;
  const nextMon = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - sinceMon + 7);
  return Math.max(0, nextMon - t);
}
/* 2026-12-29 퀴스트 창: 월간 키(YYYY-MM KST) · 일일/월간 리셋까지 남은 ms (일일=다음 자정 · 주간=다음 월요일 · 월간=다음 달 1일 00:00 KST) */
function kstMonthKey(d) {
  const t = new Date((d == null ? Date.now() : +d) + 9 * 3600 * 1000);
  return t.getUTCFullYear() + '-' + String(t.getUTCMonth() + 1).padStart(2, '0');
}
function kstDayResetMs(now) {
  const t = (now == null ? Date.now() : +now) + 9 * 3600 * 1000;
  const d = new Date(t);
  const next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
  return Math.max(0, next - t);
}
function kstMonthResetMs(now) {
  const t = (now == null ? Date.now() : +now) + 9 * 3600 * 1000;
  const d = new Date(t);
  const next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
  return Math.max(0, next - t);
}

/* 결정적 난수 (mulberry32) — 라이벌 100명 이름·구성 고정 */
function pvpRng(seed) {
  let a = (seed | 0) || 1;
  return function () {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const PVP_NAME_ADJ = ['검은','은빛','붉은','푸른','잿빛','달빛','새벽','황혼','심연','폭풍','서리','화염','강철','혈월','유성','고요한','광기의','전설의','무명의','일식의','불굴의','맹렬한','냉혹한','고독한'];
const PVP_NAME_NOUN = ['검객','기사','추적자','방랑자','마도사','수호자','암살자','투사','사냥꾼','용병','성기사','술사','창병','유랑자','지휘관'];
const PVP_TITLES = ['결투 광','전장의 늑대','대륙의 검','붉은 맹세','월하의 칼날','폭풍의 아이','탑의 등반자','무패의 창','황혼 기사','일식의 사도','고원의 맹수','심연의 지배자'];
/* 라이벌 100명 생성 — 전투력은 내 CP 기준(하위 0.72배 ~ 1위 2.6배) 곡선으로 골고루 분포 */
function pvpBuildRivals(cp, seed) {
  const rnd = pvpRng(seed || 20261229);
  const combos = [];
  for (const a of PVP_NAME_ADJ) for (const n of PVP_NAME_NOUN) combos.push(a + n);
  for (let i = combos.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = combos[i]; combos[i] = combos[j]; combos[j] = t; }
  const rivals = [];
  for (let r = 1; r <= PVP_LADDER_SIZE; r++) {
    const name = combos[(r - 1) % combos.length];
    const title = PVP_TITLES[Math.floor(rnd() * PVP_TITLES.length)];
    const lvl = clamp(Math.round(1 + (PVP_LADDER_SIZE - r) * 0.85), 1, 100);
    const c0 = CLASS_KEYS[Math.floor(rnd() * CLASS_KEYS.length)];
    let c1 = CLASS_KEYS[Math.floor(rnd() * CLASS_KEYS.length)];
    let c2 = CLASS_KEYS[Math.floor(rnd() * CLASS_KEYS.length)];
    const cls = [c0, c1, c2];
    const mul = pvpLadderMul(r);
    const power = Math.max(200, Math.round(cp * mul / 10) * 10);
    const rating = PVP_BASE_RATING + Math.round((PVP_LADDER_SIZE - r) * 12 + rnd() * 20);
    rivals.push({ id: 'r' + (r < 10 ? '0' + r : r), rank: r, name, title, lvl, cls, mul, power, rating });
  }
  return rivals;
}

/* 라이벌 3인 유닛 스탯 — 라이벌 전투력(power)을 3명(36% · 33% · 31%)에게 분배.
   실제 파티 영웅(2026-12-29 실세이브 측정: 그림자칼날 Lv.15 · 수호기사 · 흑마도사)의 전투력 대비 능력치 비율을 그대로 쓴다:
     공격력 = pwr×0.34/2.4 · 생명력 = pwr×0.085/0.18 · 방어력 = pwr×0.124/2.0 · 치확 18% · 치피 165 · 명중 104 · 회피 15 · 공속은 직업별 고정. */
const PVP_RIVAL_PROFILE = {
  atk: 0.34, hp: 0.085 / 0.18, def: 0.124 / 2.0,
  crit: 18, critDmg: 165, acc: 104, dodge: 15,
  spd: { berserker: 13, vanguard: 11, assassin: 17, paladin: 12, arcanist: 12 },
};
function pvpCombatPower(s) {
  const a = Math.max(s.atk || 0, s.matk || 0);
  return a * 2.4 + (s.def || 0) * 2.0 + (s.hp || s.maxHp || 0) * 0.18 + (s.spd || 0) * 1.6 + (s.crit || 0) * 2.2
    + (s.critDmg || 0) * 0.9 + (s.acc || 0) * 1.2 + (s.dodge || 0) * 2.6 + (s.drain || 0) * 3.0;
}
function pvpRivalUnits(opp) {
  if (!opp) return [];
  const classes = Array.isArray(opp.cls) && opp.cls.length ? opp.cls : ['vanguard', 'assassin', 'arcanist'];
  const lvl = clamp(opp.lvl | 0, 1, MAX_LEVEL);
  const total = Math.max(100, Number(opp.power) || 1000);
  const share = [0.36, 0.33, 0.31];
  const G = PVP_RIVAL_PROFILE;
  const out = [];
  for (let i = 0; i < 3; i++) {
    const cls = CLASSES[classes[i % classes.length]] ? classes[i % classes.length] : 'vanguard';
    const C = CLASSES[cls];
    const pwr = total * share[i] * PVP_RIVAL_UNIT_SCALE;
    const atk = Math.max(1, Math.round(pwr * G.atk / 2.4));
    out.push({
      cls, name: C.name, lvl, magic: !!C.magic, img: C.img,
      maxHp: Math.max(1, Math.round(pwr * G.hp)),
      atk, matk: atk,
      def: Math.max(0, Math.round(pwr * G.def)),
      spd: G.spd[cls] || 12,
      crit: G.crit, critDmg: G.critDmg, acc: G.acc, dodge: G.dodge,
      drain: 0, skillChance: PVP_RIVAL_SKILL_CHANCE, skillMult: PVP_RIVAL_SKILL_MULT,
      power: Math.round(total * share[i]),
    });
  }
  return out;
}

/* =========================================================
   2026-12-29 리텐션 — 7일 출석체크 · 일일 미션 5종 · 장비 옵션 재설정(리롤)
   ========================================================= */
/* 7일 출석체크 — KST 날짜 1일 1회 · 1~6일 골드/다이아 · 7일차 큼직한 보너스 · 7일 완료 후 다음 날 1일차 순환 */
const ATTENDANCE_REWARDS = [
  { day:1, gold:5000,  gems:0 },
  { day:2, gold:0,     gems:10 },
  { day:3, gold:8000,  gems:0 },
  { day:4, gold:0,     gems:15 },
  { day:5, gold:15000, gems:0 },
  { day:6, gold:0,     gems:20 },
  { day:7, gold:50000, gems:50 },
];
/* 일일 미션 5종 — 매일 KST 00:00 초기화 · 각 미션 수령 시 보상 + 5/5 완료 보너스 상자 */
const DAILY_MISSIONS = [
  { id:'adventure', name:'일반 모험 전투 5판 완료',      short:'모험 5판',     target:5,  gold:4000, gems:0 },
  { id:'kills',     name:'몬스터 20마리 처치',            short:'몬스터 20마리',  target:20, gold:4000, gems:0 },
  { id:'enhance',   name:'장비 강화 1회 시도',          short:'강화 1회',     target:1,  gold:4000, gems:0 },
  { id:'salvage',   name:'장비 분해 3회',               short:'분해 3회',     target:3,  gold:4000, gems:0 },
  { id:'challenge', name:'무한의 탑 또는 결투장 1회 도전', short:'탑·결투장 1회', target:1,  gold:4000, gems:0 },
];
/* 2026-12-29 일일 미션 다이아 개편: 1~5번 개별 미션은 골드만(각 4,000 G) · 5/5 전부 완료 보너스 = 50 다이아 + 20,000 G */
const DAILY_BONUS_REWARD = { gold:20000, gems:50 };
/* 2026-12-29 퀴스트 창: 주간(KST 매주 월요일 00:00 리셋) · 월간(KST 매월 1일 00:00 리셋) 퀴스트 5종 + 5/5 보너스 */
const WEEKLY_MISSIONS = [
  { id:'adventure', name:'일반 모험 35판 완료',            short:'모험 35판',      target:35,  gold:40000, gems:0 },
  { id:'kills',     name:'몬스터 150마리 처치',            short:'몬스터 150마리',   target:150, gold:40000, gems:0 },
  { id:'enhance',   name:'장비 강화 10회 시도',          short:'강화 10회',      target:10,  gold:40000, gems:0 },
  { id:'salvage',   name:'장비 분해 20회',               short:'분해 20회',      target:20,  gold:40000, gems:0 },
  { id:'challenge', name:'무한의 탑 또는 결투장 7회 도전', short:'탑·결투장 7회', target:7,   gold:40000, gems:0 },
];
const WEEKLY_BONUS_REWARD = { gold:100000, gems:150 };
const MONTHLY_MISSIONS = [
  { id:'adventure', name:'일반 모험 150판 완료',            short:'모험 150판',       target:150,  gold:150000, gems:0 },
  { id:'kills',     name:'몬스터 1,000마리 처치',            short:'몬스터 1,000마리',   target:1000, gold:150000, gems:0 },
  { id:'enhance',   name:'장비 강화 50회 시도',            short:'강화 50회',        target:50,   gold:150000, gems:0 },
  { id:'salvage',   name:'장비 분해 100회',                short:'분해 100회',       target:100,  gold:150000, gems:0 },
  { id:'challenge', name:'무한의 탑 또는 결투장 30회 도전', short:'탑·결투장 30회',  target:30,   gold:150000, gems:0 },
];
const MONTHLY_BONUS_REWARD = { gold:500000, gems:500 };
/* 2026-12-29 장비 옵션 재설정(리롤) 비용 → 다이아(gem_icon.png)로 전환
   등급별: 일반 2 · 매직 3 · 희귀 5 · 영웅 10 · 전설 20 · 신화 30 다이아
   기본 능력치·강화 +N 은 보존하고 랜덤 옵션(보너스)만 다시 굴린다 */
const REROLL_GEM_COST = [2, 3, 5, 10, 20, 30];
const REROLL_COST = REROLL_GEM_COST;   /* 호환 별칭 */
