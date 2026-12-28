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

/* ---------- Bag capacity (every file shares this limit) ---------- */
const BAG_MAX = 30;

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
const ITEM_BASE = {
  /* weapons */
  '단검':        { slot:'weapon', tier:0, stats:{ atk:10, crit:5, acc:4, spd:1.5 } },
  '장검':        { slot:'weapon', tier:0, stats:{ atk:12, acc:6 } },
  '지팡이':      { slot:'weapon', tier:0, stats:{ matk:15, acc:7 } },
  '대검':        { slot:'weapon', tier:1, stats:{ atk:16, critDmg:12 } },
  '전투도끼':    { slot:'weapon', tier:1, stats:{ atk:18, critDmg:18, acc:-2 } },
  '할버드':      { slot:'weapon', tier:2, stats:{ atk:20, acc:8, critDmg:15 } },
  '룬 블레이드': { slot:'weapon', tier:2, stats:{ matk:18, crit:4, critDmg:10 } },
  /* armor */
  '사슬 흉갑':   { slot:'armor', tier:0, stats:{ def:8, dodge:1 } },
  '전투 갑옷':   { slot:'armor', tier:1, stats:{ def:11, hp:15 } },
  '판금 갑옷':   { slot:'armor', tier:1, stats:{ def:14, hp:25 } },
  '흑요석 판금': { slot:'armor', tier:2, stats:{ def:20, hp:40 } },
  /* helm */
  '전투 투구':   { slot:'helm', tier:0, stats:{ def:5, hp:6 } },
  '철갑 헬름':   { slot:'helm', tier:1, stats:{ def:7, acc:2 } },
  '기사 투구':   { slot:'helm', tier:1, stats:{ def:10, hp:12 } },
  '흑요석 투구': { slot:'helm', tier:2, stats:{ def:14, hp:20, critDmg:4 } },
  /* shield */
  '원형 방패':   { slot:'shield', tier:0, stats:{ def:8, dodge:2 } },
  '강철 방패':   { slot:'shield', tier:1, stats:{ def:11, hp:10 } },
  '타워 실드':   { slot:'shield', tier:1, stats:{ def:15, hp:20 } },
  '흑요석 방패': { slot:'shield', tier:2, stats:{ def:22, hp:30, critDmg:4 } },
  /* ring */
  '은반지':      { slot:'ring', tier:0, stats:{ atk:4, crit:2 } },
  '인장 반지':   { slot:'ring', tier:1, stats:{ atk:6, acc:2 } },
  '룬 반지':     { slot:'ring', tier:1, stats:{ matk:7, acc:3 } },
  '흑요석 반지': { slot:'ring', tier:2, stats:{ atk:8, matk:8, critDmg:8 } },
  /* boots */
  '가죽 장화':   { slot:'boots', tier:0, stats:{ def:4, dodge:2 } },
  '전투화':      { slot:'boots', tier:1, stats:{ def:6, spd:0.3 } },
  '철갑 부츠':   { slot:'boots', tier:1, stats:{ def:9, hp:8 } },
  '흑요석 장화': { slot:'boots', tier:2, stats:{ def:13, hp:12, spd:0.5 } },
};

/* Higher maps drop higher-tier named base items (map 1..6) */
const ITEM_POOL = [
  { weapon:['단검','장검','지팡이'], armor:['사슬 흉갑'], helm:['전투 투구'], shield:['원형 방패'], ring:['은반지'], boots:['가죽 장화'] },
  { weapon:['단검','장검','지팡이'], armor:['사슬 흉갑','전투 갑옷'], helm:['전투 투구','철갑 헬름'], shield:['원형 방패','강철 방패'], ring:['은반지','인장 반지'], boots:['가죽 장화','전투화'] },
  { weapon:['장검','대검','전투도끼','지팡이'], armor:['전투 갑옷','판금 갑옷'], helm:['철갑 헬름','기사 투구'], shield:['강철 방패','타워 실드'], ring:['인장 반지','룬 반지'], boots:['전투화','철갑 부츠'] },
  { weapon:['대검','전투도끼','지팡이'], armor:['판금 갑옷','전투 갑옷'], helm:['기사 투구'], shield:['타워 실드'], ring:['룬 반지','인장 반지'], boots:['철갑 부츠'] },
  { weapon:['대검','전투도끼','할버드','룬 블레이드'], armor:['판금 갑옷','흑요석 판금'], helm:['기사 투구','흑요석 투구'], shield:['타워 실드','흑요석 방패'], ring:['룬 반지','흑요석 반지'], boots:['철갑 부츠','흑요석 장화'] },
  { weapon:['할버드','룬 블레이드','전투도끼'], armor:['흑요석 판금'], helm:['흑요석 투구'], shield:['흑요석 방패'], ring:['흑요석 반지'], boots:['흑요석 장화'] },
];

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
};
const BASE_KEYS = ['atk','matk','def','hp','acc','crit','critDmg','dodge','spd'];
/* secondary fixed stats gained per +1 enhance (smooth linear across +1~+15) */
const ENH_SEC = { acc:1.0, crit:0.6, critDmg:2.0, dodge:0.5, spd:0.15, hp:0.12 };
/* main fixed stats scale by the GRADE-TIERED rate per enhance level:
   일반 10% · 매직 13% · 희귀 16% · 영웅 20% · 전설 25% · 신화 32%
   +1~+9 use the grade rate, +10~+15 each count 1.35× so high-end enhancement leaps forward. */
const ENH_SAFE_STEP = 9;
const ENH_HIGH_STEP = 1.35;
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
    if (k === 'atk' || k === 'matk' || k === 'def' || k === 'hp') {
      const nv = v * gradeMult * mult;
      out[k] = k === 'hp' ? Math.round(nv) : Math.round(nv * 10) / 10;
    } else {
      /* 2 decimals keeps small steps exact (e.g. 공속 1.5 + 0.15 = 1.65 → 16.5%) */
      out[k] = Math.round((v + enh * (ENH_SEC[k] || 0)) * 100) / 100;
    }
  }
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
    skill:{ name:'광폭 베기', icon:'ic_skill_rage', chance:.28, type:'strike', mult:2.2,
      desc:'단일 적에게 공격력 220%의 강타' },
  },
  vanguard: {
    key:'vanguard', name:'수호기사', en:'VANGUARD', role:'철벽의 방패', trait:'전열을 지키는 강철의 수호자',
    img:'hero_vanguard', skillIcon:'ic_skill_aegis', stars:'★★★★☆', magic:false,
    base:{ str:11, dex:5,  vit:17, int:7,  luk:5 },
    grow:{ str:1.2, dex:.5, vit:2.1, int:.6, luk:.5 },
    bars:[['힘',6],['민첩',3],['체력',10],['지능',4],['행운',3]],
    skill:{ name:'철벽의 맹세', icon:'ic_skill_aegis', chance:.26, type:'guard', mult:1.3,
      desc:'적을 강타하고 아군 전체의 방어력을 6초간 높인다' },
  },
  assassin: {
    key:'assassin', name:'그림자칼날', en:'SHADOWBLADE', role:'연격의 암살자', trait:'그림자처럼 파고들어 치명을 노린다',
    img:'hero_assassin', skillIcon:'ic_skill_shadow', stars:'★★★★★', magic:false,
    base:{ str:10, dex:17, vit:7,  int:5,  luk:10 },
    grow:{ str:1.2, dex:2.2, vit:.8, int:.4, luk:1.1 },
    bars:[['힘',5],['민첩',10],['체력',4],['지능',3],['행운',8]],
    skill:{ name:'그림자 연격', icon:'ic_skill_shadow', chance:.30, type:'double', mult:1.05,
      desc:'단일 적을 두 번 연속 타격' },
  },
  paladin: {
    key:'paladin', name:'심판관', en:'INQUISITOR', role:'심판의 성전사', trait:'망치로 심판하고 빛으로 아군을 치유한다',
    img:'hero_paladin', skillIcon:'ic_skill_judgment', stars:'★★★★☆', magic:true,
    base:{ str:13, dex:7,  vit:13, int:11, luk:6 },
    grow:{ str:1.5, dex:.7, vit:1.6, int:1.2, luk:.6 },
    bars:[['힘',7],['민첩',4],['체력',8],['지능',7],['행운',5]],
    skill:{ name:'심판의 망치', icon:'ic_skill_judgment', chance:.27, type:'smite', mult:1.7, heal:.14,
      desc:'적을 타격하고 생명력이 가장 낮은 아군을 치유' },
  },
  arcanist: {
    key:'arcanist', name:'흑마도사', en:'ARCANIST', role:'흑염의 술사', trait:'어둠의 불꽃으로 전장을 불태운다',
    img:'hero_arcanist', skillIcon:'ic_skill_meteor', stars:'★★★★★', magic:true,
    base:{ str:5,  dex:8,  vit:6,  int:18, luk:10 },
    grow:{ str:.5, dex:.8, vit:.7, int:2.3, luk:1.0 },
    bars:[['힘',2],['민첩',5],['체력',3],['지능',10],['행운',8]],
    skill:{ name:'흑염 폭발', icon:'ic_skill_meteor', chance:.28, type:'aoe', mult:1.25,
      desc:'모든 적에게 공격력 125%의 흑염 피해' },
  },
};
const CLASS_KEYS = ['berserker','vanguard','assassin','paladin','arcanist'];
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
  cultist:  { key:'cultist',  name:'일식 교도', img:'mob_cultist',  hp:68,  atk:15, def:3,  spd:10, crit:7, skillChance:.18, skillMult:1.5 },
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
    waves:[ ['wolf','wolf','wolf'], ['wolf','skeleton','wolf'], ['@boss'] ],
    boss:{ key:'wolf', name:'무리의 우두머리', img:'mob_wolf', mult:2.7, atkMult:1.45, size:1.35 } },

  { key:'mine', name:'침식된 광산', en:'CORRUPTED MINE',
    desc:'검은 이끼가 뒤덮인 폐광. 골렘들이 갱도를 지킨다.',
    art:'assets/region_mine.webp',
    bg:'assets/bg_battle_forest.webp', filter:'sepia(.55) hue-rotate(18deg) saturate(1.3) brightness(.8) contrast(1.08)', tint:'rgba(30,80,45,.16)',
    lvlStart:5.0, lvlStep:0.50, xpBase:70, xpPow:1.28, goldBase:95, goldPow:1.15,
    dropsStart:[58.0,35.65,6.2,0.15,0,0], dropsBoss:[30.0,46.0,23.5,0.5,0,0], bossMin:3,
    waves:[ ['skeleton','cultist','skeleton'], ['golem','cultist','skeleton'], ['@boss'] ],
    boss:{ key:'golem', name:'광산의 포식자', img:'mob_golem', mult:2.4, atkMult:1.4, size:1.35 } },

  { key:'cathedral', name:'잊혀진 대성당', en:'FORGOTTEN CATHEDRAL',
    desc:'무너진 성당의 잔향. 배교한 사제들이 은밀히 예배한다.',
    art:'assets/region_cathedral.webp',
    bg:'assets/bg_battle_cathedral.webp', filter:'', tint:'rgba(70,60,110,.12)',
    lvlStart:10.0, lvlStep:0.62, xpBase:70, xpPow:1.28, goldBase:95, goldPow:1.15,
    dropsStart:[30.0,46.4,23.2,0.4,0,0], dropsBoss:[8.0,42.0,49.0,1.0,0,0], bossMin:3,
    waves:[ ['cultist','skeleton','cultist'], ['skeleton','golem','cultist'], ['@boss'] ],
    boss:{ key:'cultist', name:'배교한 주교', img:'mob_cultist', mult:3.1, atkMult:1.5, size:1.4 } },

  { key:'ravine', name:'붉은 협곡', en:'CRIMSON RAVINE',
    desc:'용암이 흐르는 붉은 대협곡. 파수꾼이 길목을 막아선다.',
    art:'assets/region_ravine.webp',
    bg:'assets/bg_battle_cathedral.webp', filter:'sepia(.85) hue-rotate(-34deg) saturate(2.1) brightness(.82) contrast(1.1)', tint:'rgba(160,40,20,.22)',
    lvlStart:16.0, lvlStep:0.72, xpBase:70, xpPow:1.28, goldBase:95, goldPow:1.15,
    dropsStart:[6.0,32.0,61.4,0.6,0,0], dropsBoss:[0.0,12.0,87.0,1.0,0,0], bossMin:3,
    waves:[ ['cultist','wolf','cultist'], ['golem','cultist','wolf'], ['@boss'] ],
    boss:{ key:'cultist', name:'장벽의 파수꾼', img:'boss_warden', mult:3.4, atkMult:1.6, size:1.45 } },

  { key:'frost', name:'서리 망루', en:'FROST WATCHTOWER',
    desc:'눈보라가 휘몰아치는 망루. 얼어붙은 형벌자가 기다린다.',
    art:'assets/region_frost.webp',
    bg:'assets/bg_battle_forest.webp', filter:'hue-rotate(155deg) saturate(.75) brightness(1.02) contrast(1.05)', tint:'rgba(70,130,200,.24)',
    lvlStart:23.0, lvlStep:0.82, xpBase:70, xpPow:1.28, goldBase:95, goldPow:1.15,
    dropsStart:[0.0,6.0,93.0,1.0,0,0], dropsBoss:[0.0,0.0,98.4,1.6,0,0], bossMin:3,
    waves:[ ['skeleton','golem','skeleton'], ['cultist','golem','skeleton'], ['@boss'] ],
    boss:{ key:'skeleton', name:'서리의 형벌자', img:'boss_warden', mult:3.6, atkMult:1.65, size:1.45 } },

  { key:'throne', name:'일식의 왕좌', en:'ECLIPSE THRONE',
    desc:'영원한 일식이 머무는 흑요석 왕좌. 일식의 군주가 군림한다.',
    art:'assets/region_throne.webp',
    bg:'assets/bg_battle_throne.webp', filter:'', tint:'rgba(140,20,30,.16)',
    lvlStart:31.0, lvlStep:1.50, xpBase:70, xpPow:1.28, goldBase:95, goldPow:1.15,
    dropsStart:[0.0,0.0,97.5,2.5,0,0], dropsBoss:[0.0,0.0,95.0,5.0,0,0], bossMin:2,
    waves:[ ['golem','cultist','skeleton'], ['cultist','cultist','golem'], ['@boss'] ],
    boss:{ key:'golem', name:'일식의 군주', img:'boss_eclipse', mult:4.2, atkMult:1.85, size:1.5, aoe:true } },
];

/* flat 60-stage table built from the 6 regions */
const STAGES = [];
REGION_DEFS.forEach((R, r) => {
  for (let s = 1; s <= 10; s++) {
    const isBoss = s === 10;
    const lvl = Math.round((R.lvlStart + R.lvlStep * (s - 1)) * 100) / 100;
    const t = (s - 1) / 9;
    const drops = R.dropsStart.map((a, j) => Math.round((a + (R.dropsBoss[j] - a) * t) * 100) / 100);
    const xp = Math.round(R.xpBase * Math.pow(lvl, R.xpPow) * (isBoss ? 1.7 : 1));
    const gold = Math.round(R.goldBase * Math.pow(lvl, R.goldPow) * (isBoss ? 1.7 : 1));
    STAGES.push({
      id: STAGES.length, region: r, sub: s, isBoss,
      code: `${r + 1}-${s}`,
      name: R.name,
      fullName: `${R.name} ${r + 1}-${s}${isBoss ? ' BOSS' : ''}`,
      en: R.en, desc: R.desc, art: R.art, bg: R.bg, filter: R.filter, tint: R.tint,
      lvl, recLvl: Math.max(1, Math.round(lvl)),
      xp, gold, drops, bossMin: R.bossMin,
      waves: R.waves, boss: R.boss, bossDef: R.boss,
    });
  }
});
function stageIndexForLvl(lvl) {
  let best = 0, bd = 1e9;
  for (let i = 0; i < STAGES.length; i++) { const d = Math.abs(STAGES[i].lvl - lvl); if (d < bd) { bd = d; best = i; } }
  return best;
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
function enemyCombatStats(stageIdx, key, boss, diff) {
  const st = STAGES[clamp(stageIdx | 0, 0, STAGES.length - 1)];
  const dm = DIFFICULTIES[clamp(diff | 0, 0, DIFFICULTIES.length - 1)] || DIFFICULTIES[0];
  /* 2026-12-28 hardcore scaling: 1.65 / 1.35 / 0.85 per stage level (was 0.95 / 0.90 / 0.50) */
  const hpScale = (1 + 1.65 * (st.lvl - 1)) * dm.hpMul;
  const atkScale = (1 + 1.35 * (st.lvl - 1)) * dm.atkMul;
  const defScale = (1 + 0.85 * (st.lvl - 1)) * dm.defMul;
  if (boss) {
    const b = st.boss, base = ENEMIES[b.key], rb = !!st.isBoss;
    return {
      maxHp: Math.round(base.hp * hpScale * b.mult * (rb ? 1.25 : 0.70)),
      atk: Math.round(base.atk * atkScale * b.atkMult * (rb ? 1.12 : 0.82)),
      def: Math.round(base.def * defScale * 1.25 + 2),
      spd: base.spd * (rb ? 1.30 : 1.25), crit: base.crit + 4, critDmg: 160, acc: 85, dodge: 0,
    };
  }
  const base = ENEMIES[key];
  return {
    maxHp: Math.round(base.hp * hpScale),
    atk: Math.round(base.atk * atkScale * 0.95),
    def: Math.round(base.def * defScale),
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

/* ---------- OFFLINE REWARD (2026-12-28) — 70% of online (30% cut), 5min min, 24h cap ---------- */
const OFFLINE_EFFICIENCY = 0.70;
const OFFLINE_MIN_SEC = 300;
const OFFLINE_MAX_SEC = 86400;
const OFFLINE_AVG_CLEAR_SEC = 95;
const OFFLINE_MAX_DROPS = 12;

/* enemy-side power: same weights as heroPower() in state.js, applied to the enemy stat block */
function enemyPower(e) {
  return e.atk * 2.4 + e.def * 2.0 + e.maxHp * 0.18 + e.spd * 1.6 + e.crit * 2.2
    + (e.critDmg || 0) * 0.9 + (e.acc || 0) * 1.2 + (e.dodge || 0) * 2.6;
}

/* summed threat of every unit in all 3 waves of a stage */
function stageEnemyThreat(stageIdx) {
  const si = clamp(stageIdx | 0, 0, STAGES.length - 1);
  const st = STAGES[si];
  let S = 0;
  for (const wave of st.waves) {
    for (const k of wave) {
      const e = (k === '@boss') ? enemyCombatStats(si, st.boss.key, true) : enemyCombatStats(si, k, false);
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
const _stageRecCPCache = {};
const _stageEnemyAggCache = {};
function stageEnemyThreatDiff(stageIdx, diff) {
  const si = clamp(stageIdx | 0, 0, STAGES.length - 1);
  const st = STAGES[si];
  let S = 0;
  for (const wave of st.waves) {
    for (const k of wave) {
      const e = (k === '@boss') ? enemyCombatStats(si, st.boss.key, true, diff) : enemyCombatStats(si, k, false, diff);
      S += enemyPower(e);
    }
  }
  return S;
}
/* summed hp/atk/def of every unit in all 3 waves at difficulty d (+ per-unit averages) */
function stageEnemyAgg(stageIdx, diff) {
  const si = clamp(stageIdx | 0, 0, STAGES.length - 1);
  const dd = clamp(diff | 0, 0, DIFFICULTIES.length - 1);
  const ck = si * 3 + dd;
  if (_stageEnemyAggCache[ck]) return _stageEnemyAggCache[ck];
  const st = STAGES[si];
  let hp = 0, atk = 0, def = 0, n = 0;
  for (const wave of st.waves) {
    for (const k of wave) {
      const e = (k === '@boss') ? enemyCombatStats(si, st.boss.key, true, dd) : enemyCombatStats(si, k, false, dd);
      hp += e.maxHp; atk += e.atk; def += e.def; n++;
    }
  }
  n = n || 1;
  const out = { hp, atk, def, n, mhp: hp / n, matk: atk / n, mdef: def / n };
  _stageEnemyAggCache[ck] = out;
  return out;
}
function stageRecCP(stageIdx, diff) {
  const si = clamp(stageIdx | 0, 0, STAGES.length - 1);
  const d = clamp(diff | 0, 0, DIFFICULTIES.length - 1);
  const ck = si * 3 + d;
  if (_stageRecCPCache[ck] != null) return _stageRecCPCache[ck];
  const st = STAGES[si];
  const lvl = Math.max(1, st.lvl);
  const aoeBoss = (st.isBoss && st.boss && st.boss.aoe) ? 1 : 0;
  let raw = REC_CP_K * Math.pow(lvl, REC_CP_LVL_EXP) * (st.isBoss ? REC_CP_BOSS_MUL : 1)
    * (REC_CP_REGION_MUL[st.region] || 1) * (aoeBoss ? REC_CP_AOE_MUL : 1);
  if (d > 0) {
    const c = REC_CP_DIFF[d];
    const g0 = stageEnemyAgg(si, 0), gd = stageEnemyAgg(si, d);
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

/* ---------- Traits (constellation, 3 branches × 4 nodes) ---------- */
const TRAITS = [
  { key:'war', name:'전투', en:'WAR', icon:'ic_skill_slash', nodes:[
    { id:'w1', name:'검날 연마',   icon:'ic_skill_slash',     desc:'파티 힘 +10%',                  eff:{ strMul:.10 } },
    { id:'w2', name:'치명 감각',   icon:'ic_skill_shadow',    desc:'파티 민첩 +10%',                eff:{ dexMul:.10 } },
    { id:'w3', name:'분노의 잔향', icon:'ic_skill_rage',      desc:'파티 힘 +16%',                  eff:{ strMul:.16 } },
    { id:'w4', name:'학살의 미학', icon:'ic_skill_judgment',  desc:'파티 힘 +18%, 행운 +12%',        eff:{ strMul:.18, lukMul:.12 } },
  ]},
  { key:'guard', name:'수호', en:'GUARD', icon:'ic_skill_aegis', nodes:[
    { id:'g1', name:'철벽 갑옷',   icon:'ic_skill_aegis',     desc:'파티 체력 +12%',                eff:{ vitMul:.12 } },
    { id:'g2', name:'생명의 샘',   icon:'ic_skill_plague',    desc:'파티 체력 +18%',                eff:{ vitMul:.18 } },
    { id:'g3', name:'재생의 가호', icon:'ic_skill_frost',     desc:'파티 지능 +15%',                eff:{ intMul:.15 } },
    { id:'g4', name:'불굴의 맹세', icon:'ic_skill_judgment',  desc:'파티 체력 +20%, 힘 +10%',        eff:{ vitMul:.20, strMul:.10 } },
  ]},
  { key:'arcane', name:'비전', en:'ARCANE', icon:'ic_skill_meteor', nodes:[
    { id:'a1', name:'신속의 가호', icon:'ic_skill_frost',     desc:'파티 민첩 +12%',                eff:{ dexMul:.12 } },
    { id:'a2', name:'엠버 촉매',   icon:'ic_skill_meteor',    desc:'파티 지능 +15%',                eff:{ intMul:.15 } },
    { id:'a3', name:'영혼 수확',   icon:'ic_menu_gold',       desc:'파티 행운 +20% (골드·드랍)',     eff:{ lukMul:.20 } },
    { id:'a4', name:'일식의 축복', icon:'ic_skill_rage',      desc:'파티 모든 주 능력치 +8%',        eff:{ allMul:.08 } },
  ]},
];
const TRAIT_NODE = {};
TRAITS.forEach(b => b.nodes.forEach((n, i) => { TRAIT_NODE[n.id] = { ...n, branch:b.key, branchName:b.name, idx:i }; }));

/* ---------- Daily rewarded-ad shop (2026-12-25 개편: 기존 골드 구매 상품 전면 삭제 → 광고 보상 3종) ----------
   골드 구매 버튼 없음 · 하루 횟수는 자정(로컬 날짜)에 초기화된다. ---------- */
const AD_SHOP = [
  { id:'gold', name:'광고 보고 골드 획득', en:'GOLD', icon:'assets/ic_menu_gold.webp', daily:5, cta:'광고 보고 받기',
    desc:'광고를 끝까지 시청하면 현재 진행도에 맞는 골드를 즉시 받습니다.' },
  { id:'gear', name:'광고 보고 장비 획득', en:'EQUIPMENT', icon:'assets/ic_menu_bag.webp', daily:5, cta:'광고 보고 받기',
    desc:'무기·방어구·투구·방패·반지·부츠 중 1개를 획득합니다. 희귀 등급 이상 확정.' },
  { id:'stat', name:'광고 보고 스탯 획득', en:'STAT POINT', icon:'assets/ic_menu_trait.webp', daily:1, cta:'광고 보고 받기',
    desc:'주인공의 스탯 포인트 +1을 받습니다. 인벤토리에서 원하는 능력치에 투자하세요.' },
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
const MERC_TIERS = [
  { key:'common',  name:'일반', color:'#ddd5c4', base:1.00, jitter:0.03, weight:46,
    titles:['풋내기 용병','마을 경비병','떠돌이 검객','신입 모험가','용병단 견습'] },
  { key:'veteran', name:'우수', color:'#58a6ff', base:1.25, jitter:0.05, weight:27,
    titles:['노련한 용병','백전의 검객','성채 경비대장','숙련된 추적자','명성 높은 모험가'] },
  { key:'rare',    name:'희귀', color:'#ffd84a', base:1.58, jitter:0.05, weight:18,
    titles:['전장의 맹수','황금용병단 간부','지명수배 검객','왕국 특별수사관','붉은 맹세의 기사'] },
  { key:'elite',   name:'특급', color:'#ff3d58', base:2.05, jitter:0.05, weight:9,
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
/* steep stat-scaled NPC mercenary price: base(level) × (total / class baseline)^5 */
function mercPrice(clsKey, lvl, mul) {
  const baseP = specPrimary(clsKey, lvl, null), P = specPrimary(clsKey, lvl, mul);
  const bTot = Math.max(1, sumPrimary(baseP)), tot = sumPrimary(P);
  const bMx = Math.max(...STAT_KEYS.map(k => baseP[k])), mx = Math.max(...STAT_KEYS.map(k => P[k]));
  const ratio = tot / bTot;
  const topF = 1 + clamp((mx / Math.max(1, bMx)) / Math.max(0.01, ratio) - 1, 0, 0.5) * 0.6;
  const raw = 1000 * Math.pow(lvl, 0.72) * Math.pow(ratio, 5) * topF;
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
