/* =====================================================================
   tests/pglite_scenarios.ts — 실제 PostgreSQL(PGlite 0.6.4 / PG 19 WASM)에서
   001·002·003·004·005·006·007·008 마이그레이션을 실행하고 RLS · RPC · 트랜잭션 · 치트 방어 시나리오를 검증한다.

   실행:  deno run -A tests/pglite_scenarios.ts
   (PGlite 경로: 환경변수 PGLITE_PATH 또는 /workspace/.local/pglite/dist/index.js)
   ===================================================================== */
const PGLITE_PATH = Deno.env.get('PGLITE_PATH') || '/workspace/.local/pglite/dist/index.js';
const { PGlite } = await import(PGLITE_PATH);

const ROOT = new URL('../', import.meta.url).pathname;
const read = (p: string) => Deno.readTextFile(p);
const readLocal = (p: string) => Deno.readTextFile(ROOT + p);

/* ---------- tiny test runner ---------- */
let passed = 0;
let failed = 0;
const failures: string[] = [];
async function test(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    passed++;
    console.log('  \u2714 ' + name);
  } catch (e: any) {
    failed++;
    failures.push(name + ' :: ' + (e?.message || String(e)));
    console.log('  \u2718 ' + name + ' \u2014 ' + (e?.message || String(e)));
  }
}
const assert = (cond: any, msg: string) => {
  if (!cond) throw new Error(msg);
};
const eq = (actual: any, expected: any, msg: string) => {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) throw new Error(`${msg}: expected ${b}, got ${a}`);
};
async function expectError(p: Promise<any>, code: string, msgPart?: string) {
  try {
    await p;
  } catch (e: any) {
    if (e.code !== code) throw new Error(`expected code ${code}, got ${e.code}: ${e.message}`);
    if (msgPart && !String(e.message).includes(msgPart)) {
      throw new Error(`message "${e.message}" does not include "${msgPart}"`);
    }
    return e;
  }
  throw new Error(`expected error ${code} but call succeeded`);
}

/* ---------- game formulas from the read-only chaos-v3 sources ---------- */
const dataJs = await read('/workspace/chaos-v3/js/data.js');
const stateJs = await read('/workspace/chaos-v3/js/state.js');
const battleJs = await read('/workspace/chaos-v3/js/battle.js');
const g = new Function(
  dataJs + '\n' + stateJs +
    '\n;return { STAGES, stageRecCP, ITEM_POOL, GRADES, AD_SHOP, BAG_MAX, BAG_BASE, BAG_STEP, BAG_CAP, BAG_EXPAND_MAX, AD_GEAR_MIN_GRADE, State, GRADES_LEN: GRADES.length, EX_LIST_MIN, EX_LIST_MAX, EX_LIST_FEE_RATE, EX_LIST_FEE_MIN, STAT_BUY_BASE, STAT_BUY_MULT, STAT_BUY_MAX, TIER_POOLS, ITEM_TIERS, HELL_DROP_CURVE, CLASSES, MAX_LEVEL, ENH_FAIL_KEEP, ENH_FAIL_DOWN, ENH_FAIL_DESTROY, PVP_DAILY_CHALLENGES, PVP_LADDER_SIZE, PVP_MAX_RANK, PVP_CHALLENGE_RANGE, PVP_BASE_RATING, PVP_WIN_BASE, PVP_WIN_MIN, PVP_WIN_MAX, PVP_LOSE_PENALTY, PVP_WEEKLY_REWARDS, TOWER_MAX_FLOOR, TOWER_BOSS_EVERY, TOWER_TRAIT_STEP, TOWER_TRAIT_MAX, TOWER_FLOOR_CELLS, TOWER_ELITE_FLOORS, TOWER_ELITE_EVERY, TOWER_ELITE_GRADE, TOWER_GOLD_MUL, PVP_LAUNCH_DATE_KST, PVP_OPEN_AT_KST, ENRAGE_2X_SEC, ENRAGE_4X_SEC, ENRAGE_2X_MULT, ENRAGE_4X_MULT, BOSS_MINION_HP_RATIO, BOSS_MINION_ATK_RATIO, TOWER_DAILY_FREE, TOWER_EXTRA_ENTRY_GOLD, TOWER_FLOOR_GEMS, GEM_STAT_COST, GEM_TRAIT_COST, DAILY_BONUS_REWARD, DAILY_MISSIONS, STAGE_FIRST_CLEAR_GEMS, BOSS_FIRST_CLEAR_GEMS };',
)();
/* combat cadence literals in battle.js / data.js (same parse as tools/gen_stage_seed.mjs) */
const clientAtbK = Number(battleJs.match(/u\.gauge \+ u\.spd \* ([0-9.]+) \* sdt/)![1]);
const clientActionGap = Number(battleJs.match(/const ACTION_GAP = ([0-9.]+);/)![1]);
const clientGuardT = Number(battleJs.match(/h\.guardT = ([0-9.]+);/)![1]);
const spdMult = dataJs.match(/spd: base\.spd \* \(rb \? ([0-9.]+) : ([0-9.]+)\)/)!;
const clientBossSpdMult = Number(spdMult[1]);
const clientEliteSpdMult = Number(spdMult[2]);
type Stage = { id: number; region: number; sub: number; isBoss: boolean; lvl: number; recLvl: number; xp: number; gold: number; drops: number[]; bossMin: number; hellDrops: number[] };
const expectedStages: Stage[] = g.STAGES;
const expectedRecCp: number[] = expectedStages.map((s: Stage) => g.stageRecCP(s.id));

/* ---------- boot database ---------- */
const db = new PGlite();
await db.exec(await readLocal('tests/supabase_stub.sql'));
await db.exec(await readLocal('supabase/migrations/001_eclipse_schema.sql'));
await db.exec(await readLocal('supabase/migrations/002_eclipse_rpcs.sql'));
await db.exec(await readLocal('supabase/migrations/003_pvp_tower.sql'));
await db.exec(await readLocal('supabase/migrations/004_mail.sql'));
await db.exec(await readLocal('supabase/migrations/005_armor_identity.sql'));
await db.exec(await readLocal('supabase/migrations/006_single_session.sql'));
await db.exec(await readLocal('supabase/migrations/007_ip_limit.sql'));
await db.exec(await readLocal('supabase/migrations/008_chat.sql'));

const q = async (sql: string, params: any[] = []) => (await db.query(sql, params)).rows as any[];
const one = async (sql: string, params: any[] = []) => (await q(sql, params))[0];

async function mkUser(email: string): Promise<string> {
  const r = await one('insert into auth.users (email) values ($1) returning id', [email]);
  return r.id;
}
async function asUser<T>(uid: string, fn: () => Promise<T>): Promise<T> {
  await q('select set_config($1, $2, false)', ['request.jwt.claims', JSON.stringify({ sub: uid, role: 'authenticated' })]);
  await db.exec('set role authenticated');
  try {
    return await fn();
  } finally {
    await db.exec('reset role');
  }
}
async function asAnon<T>(fn: () => Promise<T>): Promise<T> {
  await q("select set_config('request.jwt.claims', '', false)");
  await db.exec('set role anon');
  try {
    return await fn();
  } finally {
    await db.exec('reset role');
  }
}
async function asService<T>(fn: () => Promise<T>): Promise<T> {
  await db.exec('set role service_role');
  try {
    return await fn();
  } finally {
    await db.exec('reset role');
  }
}
/** call an RPC as role authenticated / service_role, returning the jsonb result */
async function callRpc<T = any>(uid: string | null, fn: string, args: any[] = [], role: 'authenticated' | 'service_role' = 'authenticated'): Promise<T> {
  const placeholders = args.map((_, i) => '$' + (i + 1)).join(', ');
  const run = async () => (await one(`select public.${fn}(${placeholders}) as r`, args)).r;
  if (role === 'service_role') return await asService(run) as T;
  return await asUser(uid as string, run) as T;
}
async function backdate(sessionId: string, seconds: number) {
  await q(`update public.battle_sessions set started_at = now() - make_interval(secs => $2) where id = $1`, [sessionId, seconds]);
}
async function insertItem(owner: string, slot = 'weapon', baseKey = '장검', grade = 0, enhance = 0, stats: any = { bonus: [{ k: 'str', v: 5 }], skill: null, ilvl: 1 }): Promise<string> {
  const r = await one(
    `insert into public.items (owner_id, slot, base_key, grade, enhance, stats) values ($1,$2,$3,$4,$5,$6) returning id`,
    [owner, slot, baseKey, grade, enhance, JSON.stringify(stats)],
  );
  return r.id;
}
async function findSeed(pred: (r: number) => boolean): Promise<number> {
  for (let i = 1; i < 400; i++) {
    const s = -1 + i * 0.005;
    await q('select setseed($1)', [s]);
    const r = Number((await one('select random() as r')).r);
    if (pred(r)) return s;
  }
  throw new Error('no seed found');
}

/* =====================================================================
   T1. 스키마 · 시드 (chaos-v3 data.js 와 정확히 일치하는지)
   ===================================================================== */
console.log('\n[T1] 스키마 · 시드 일치');
await test('stage_config 60개가 data.js STAGES·stageRecCP 와 완전히 일치', async () => {
  const rows = await q('select stage_id, region, sub, is_boss, lvl::float8 as lvl, rec_lvl, xp, gold, array(select unnest(drops)::float8) as drops, boss_min, rec_cp, array(select unnest(hell_drops)::float8) as hell_drops from public.stage_config order by stage_id');
  eq(rows.length, 60, 'stage count');
  for (const s of expectedStages) {
    const r = rows[s.id];
    eq([r.region, r.sub, r.is_boss, Math.round(r.lvl * 100) / 100, r.rec_lvl, r.xp, r.gold, r.boss_min, r.rec_cp],
       [s.region, s.sub, s.isBoss, Math.round(s.lvl * 100) / 100, s.recLvl, s.xp, s.gold, s.bossMin, expectedRecCp[s.id]],
       'stage ' + s.id);
    eq(r.drops.map((x: number) => Math.round(x * 100) / 100), s.drops.map((x: number) => Math.round(x * 100) / 100), 'drops ' + s.id);
    eq(r.hell_drops.map((x: number) => Math.round(x * 100) / 100), s.hellDrops.map((x: number) => Math.round(x * 100) / 100), 'hell_drops ' + s.id);
  }
});
await test('item_pool 18행(3티어×6부위)이 TIER_POOLS 와 일치 — 노멀 1티어 · 하드 2티어 · 지옥 3티어 전용 (+005 특화 반지 3종)', async () => {
  const rows = await q('select tier, slot, base_keys from public.item_pool');
  eq(rows.length, 18, 'pool rows');
  for (let t = 1; t <= 3; t++) for (const slot of ['weapon', 'armor', 'helm', 'shield', 'ring', 'boots']) {
    const row = rows.find((x: any) => x.tier === t && x.slot === slot);
    eq(row?.base_keys, g.TIER_POOLS[t][slot], `pool tier${t}/${slot}`);
  }
  // 부위별 3난이도 최소 1종 배정 (+005: 질풍의 반지 1티어 · 생명의 반지 2티어 · 철벽의 반지 3티어)
  const perTier = [0, 0, 0, 0];
  for (const r of rows) perTier[r.tier] += r.base_keys.length;
  eq(perTier, [0, 9, 8, 13], 'tier base counts (1티어 9 · 2티어 8 · 3티어 13 = 30종)');
  eq(rows.find((x: any) => x.tier === 1 && x.slot === 'ring')?.base_keys, ['은반지', '질풍의 반지'], 'ring tier1 pool');
  eq(rows.find((x: any) => x.tier === 2 && x.slot === 'ring')?.base_keys, ['인장 반지', '생명의 반지'], 'ring tier2 pool');
  eq(rows.find((x: any) => x.tier === 3 && x.slot === 'ring')?.base_keys, ['룬 반지', '흑요석 반지', '철벽의 반지'], 'ring tier3 pool');
});
await test('005 방어구 정체성 상수 — armor_awaken_enh 15 · armor_awaken_dmg_reduce 10 · dmg_reduce_cap 75 · display_lvl_bands', async () => {
  const rows = await q("select key, value from public.game_constants where key in ('armor_awaken_enh','armor_awaken_dmg_reduce','dmg_reduce_cap','display_lvl_bands','armor_dmg_reduce_base')");
  const map = Object.fromEntries(rows.map((r: any) => [r.key, r.value]));
  eq([map.armor_awaken_enh, map.armor_awaken_dmg_reduce, map.dmg_reduce_cap, map.armor_dmg_reduce_base], ['15', '10', '75', '0.1'], 'armor identity constants');
  eq(JSON.parse(map.display_lvl_bands), [{ from: 1, to: 45, exp: 0.9 }, { from: 46, to: 75, exp: 0.95 }, { from: 76, to: 120, exp: 0.95 }], 'display_lvl_bands');
});
await test('game_constants(광고 상한·가방 30칸·등급 상수)가 data.js 와 일치', async () => {
  const rows = await q('select key, value from public.game_constants');
  const map = Object.fromEntries(rows.map((r: any) => [r.key, r.value]));
  eq(map.bag_max, String(g.BAG_MAX), 'bag_max');
  // ---- 2026-12-29 가방 골드 확장: 기본 30칸 · +10칸/회 · 최대 300칸(27회) · profiles.bag_expansions ----
  eq(map.bag_base, String(g.BAG_BASE), 'bag_base');
  eq(map.bag_step, String(g.BAG_STEP), 'bag_step');
  eq(map.bag_cap, String(g.BAG_CAP), 'bag_cap');
  eq([map.bag_base, map.bag_step, map.bag_cap], ['30', '10', '300'], 'bag 30/10/300');
  eq(map.bag_expand_base, '10000', 'bag_expand_base = 10000');
  eq(map.bag_expand_mult, '2', 'bag_expand_mult = 2 (회차마다 2배)');
  const bagCols = await q("select column_default from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'bag_expansions'");
  eq(bagCols.length, 1, 'profiles.bag_expansions column exists');
  eq(String(bagCols[0].column_default), '0', 'profiles.bag_expansions default 0');
  eq(map.stat_buy_base, String(g.STAT_BUY_BASE), 'stat_buy_base');
  eq(map.stat_buy_mult, String(g.STAT_BUY_MULT), 'stat_buy_mult');
  eq(map.stat_buy_max, String(g.STAT_BUY_MAX), 'stat_buy_max');
  eq(Number(map.stat_buy_mult), 1.2, 'STAT_BUY_MULT = 1.2');
  eq(Number(map.stat_buy_max), 100, 'STAT_BUY_MAX = 100');
  eq(map.ad_gear_min_grade, String(g.AD_GEAR_MIN_GRADE), 'ad_gear_min_grade');
  eq(JSON.parse(map.ad_daily_limits), { gold: 5, gear: 5, stat: 1 }, 'ad_daily_limits');
  eq(JSON.parse(map.grade_lines), g.GRADES.map((x: any) => x.lines), 'grade_lines');
  eq(JSON.parse(map.grade_max), g.GRADES.map((x: any) => x.max), 'grade_max');
  eq(JSON.parse(map.grade_skill_lv), g.GRADES.map((x: any) => x.skillLv), 'grade_skill_lv');
  // ---- 2026-12-28 MEGA UPDATE: 방지석 삭제 · 강화 실패 3분기 · 3스킬 · 최대 레벨 100 · 티어/지옥 곡선 ----
  eq(map.max_level, String(g.MAX_LEVEL), 'max_level');
  eq(Number(map.max_level), 100, 'max_level = 100 (레벨 = 특성 포인트)');
  eq(map.enh_fail_keep, '0.70', 'enh_fail_keep = 0.70');
  eq(map.enh_fail_down, '0.20', 'enh_fail_down = 0.20');
  eq(map.enh_fail_destroy, '0.10', 'enh_fail_destroy = 0.10');
  eq([Number(map.enh_fail_keep), Number(map.enh_fail_down), Number(map.enh_fail_destroy)], [g.ENH_FAIL_KEEP, g.ENH_FAIL_DOWN, g.ENH_FAIL_DESTROY], 'enh_fail_* matches state.js');
  const anyCls = Object.values(g.CLASSES)[0] as any;
  eq(JSON.parse(map.skill_unlock_levels), [1, anyCls.skill2.unlock, anyCls.skill3.unlock], 'skill_unlock_levels');
  eq([map.skill2_unlock_lvl, map.skill2_cd_turns, map.skill3_unlock_lvl, map.skill3_cd_turns], ['15', '3', '30', '5'], 'skill2/3 unlock + cd turns (Lv.15 3턴 · Lv.30 5턴)');
  eq(Number(map.skill2_cd_turns), anyCls.skill2.cd, 'skill2_cd_turns matches data.js');
  eq(Number(map.skill3_cd_turns), anyCls.skill3.cd, 'skill3_cd_turns matches data.js');
  eq(map.boss_stone_drop, undefined, 'boss_stone_drop removed (방지석 삭제)');
  const tiers = JSON.parse(map.item_tiers);
  eq([tiers['1'].diff, tiers['2'].diff, tiers['3'].diff], [0, 1, 2], 'item_tiers: 1티어 노멀 · 2티어 하드 · 3티어 지옥');
  eq([tiers['1'].label, tiers['2'].label, tiers['3'].label], ['노멀 (1티어)', '하드 (2티어)', '지옥 (3티어)'], 'item_tiers labels');
  const diffs = JSON.parse(map.difficulties);
  eq([diffs['0'].baseTier, diffs['1'].baseTier, diffs['2'].baseTier], [1, 2, 3], 'difficulties.baseTier = diff + 1');
  eq(JSON.parse(map.hell_drop_curve), g.HELL_DROP_CURVE, 'hell_drop_curve matches data.js');
  const curve = JSON.parse(map.hell_drop_curve);
  eq([curve[0].start[4], curve[0].start[5]], [0.5, 0.1], '지옥 1-1 전설 0.5% · 신화 0.1%');
  eq([curve[2].boss[4], curve[2].boss[5]], [3.5, 0.35], '지옥 3-10 전설 3.5% · 신화 0.35%');
  eq([curve[5].boss[4], curve[5].boss[5]], [10, 1], '지옥 6-10 전설 10% · 신화 1%');
  // profiles.stones 컬럼 제거 확인
  const stoneCols = await q("select count(*)::int as n from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'stones'");
  eq(stoneCols[0].n, 0, 'profiles.stones column removed');
});
await test('game_constants 전투·거래소 상수(ATB_K·ACTION_GAP·GUARD_T·ELITE/BOSS_SPD_MULT·가격/수수료/등급)가 클라이언트와 일치', async () => {
  const rows = await q('select key, value from public.game_constants');
  const map = Object.fromEntries(rows.map((r: any) => [r.key, r.value]));
  eq(Number(map.atb_k), clientAtbK, 'atb_k');
  eq(Number(map.atb_k), 1.55, 'ATB_K = 1.55');
  eq(Number(map.action_gap), clientActionGap, 'action_gap');
  eq(Number(map.action_gap), 2.4, 'ACTION_GAP = 2.4');
  eq(Number(map.guard_t), clientGuardT, 'guard_t');
  eq(Number(map.guard_t), 12, 'GUARD_T = 12');
  eq(Number(map.elite_spd_mult), clientEliteSpdMult, 'elite_spd_mult');
  eq(Number(map.elite_spd_mult), 1.25, 'ELITE_SPD_MULT = 1.25');
  eq(Number(map.boss_spd_mult), clientBossSpdMult, 'boss_spd_mult');
  eq(Number(map.boss_spd_mult), 1.30, 'BOSS_SPD_MULT = 1.30');
  eq(Number(map.market_min_price), g.EX_LIST_MIN, 'market_min_price');
  eq(Number(map.market_max_price), g.EX_LIST_MAX, 'market_max_price');
  eq(Number(map.market_fee_rate), g.EX_LIST_FEE_RATE, 'market_fee_rate');
  eq(Number(map.market_fee_min), g.EX_LIST_FEE_MIN, 'market_fee_min');
  eq(Number(map.market_min_grade), 3, 'market_min_grade (영웅 등급 = grade 3)');
});
await test('_eclipse_list_fee 가 exListFee(max(50, round(price*0.05))) 와 전 구간 일치', async () => {
  for (const price of [100, 101, 999, 1000, 1001, 1010, 5000, 12345, 99999999]) {
    const sqlFee = Number((await one('select public._eclipse_list_fee($1) as c', [price])).c);
    const jsFee = Math.max(g.EX_LIST_FEE_MIN, Math.round(price * g.EX_LIST_FEE_RATE));
    if (sqlFee !== jsFee) throw new Error(`price ${price}: sql ${sqlFee} vs js ${jsFee}`);
  }
});
await test('_eclipse_enhance_cost 가 State.enhanceCost 와 6등급×15단계 전부 일치', async () => {
  for (let grade = 0; grade <= 5; grade++) for (let target = 1; target <= 15; target++) {
    const sqlCost = Number((await one('select public._eclipse_enhance_cost($1,$2) as c', [grade, target])).c);
    const jsCost = g.State.enhanceCost({ grade, enh: target - 1 });
    if (sqlCost !== jsCost) throw new Error(`grade ${grade} +${target}: sql ${sqlCost} vs js ${jsCost}`);
  }
});
await test('_eclipse_xp_need 가 State.xpNeed(1..100) 과 전부 일치', async () => {
  for (let lv = 1; lv <= 100; lv++) {
    const sqlNeed = Number((await one('select public._eclipse_xp_need($1) as c', [lv])).c);
    const jsNeed = g.State.xpNeed(lv);
    if (sqlNeed !== jsNeed) throw new Error(`level ${lv}: sql ${sqlNeed} vs js ${jsNeed}`);
  }
});

/* =====================================================================
   T2. 가입 트리거 · 닉네임
   ===================================================================== */
console.log('\n[T2] 가입 트리거 · 닉네임');
const A = await mkUser('a@eclipse.test');     // 정상 유저(판매자)
const B = await mkUser('b@eclipse.test');     // 구매자
const C = await mkUser('c@eclipse.test');     // 스피드핵 → 거래정지
const D = await mkUser('d@eclipse.test');     // 중복 수령
const E = await mkUser('e@eclipse.test');     // 잠긴 스테이지
const F = await mkUser('f@eclipse.test');     // 저CP
const G = await mkUser('g@eclipse.test');     // 가방 30칸
const H = await mkUser('h@eclipse.test');     // 세션 탈취
const EN = await mkUser('en@eclipse.test');   // 강화 담당

await test('auth.users INSERT → profiles 자동 생성 (초기 골드 1800·보석 25·Lv1)', async () => {
  const p = await one('select * from public.profiles where id = $1', [A]);
  assert(!!p, 'profile row missing');
  eq([Number(p.gold), p.gems, p.level, p.xp, p.stat_points, p.trade_banned, p.nickname], [1800, 25, 1, 0, 0, false, null], 'initial profile');
});

await test('닉네임 형식 검증 (2~10자 한글/영문/숫자)', async () => {
  await expectError(callRpc(A, 'rpc_set_nickname', ['a']), 'EC400');
  await expectError(callRpc(A, 'rpc_set_nickname', ['열한글자닉네임입니다요']), 'EC400');
  await expectError(callRpc(A, 'rpc_set_nickname', ['bad name']), 'EC400');
  await expectError(callRpc(A, 'rpc_set_nickname', ['bad!name']), 'EC400');
  await expectError(callRpc(A, 'rpc_set_nickname', ['   ']), 'EC400');
  const r = await callRpc(A, 'rpc_set_nickname', ['  정규  ']);
  eq(r, { ok: true, nickname: '정규', synced_listings: 0 }, 'valid nickname');
});

await test('중복 닉네임(대소문자 포함) → EC409', async () => {
  await expectError(callRpc(B, 'rpc_set_nickname', ['정규']), 'EC409', '이미 사용 중');
  await callRpc(B, 'rpc_set_nickname', ['Abc']);
  await expectError(callRpc(D, 'rpc_set_nickname', ['abc']), 'EC409', '이미 사용 중');
  await callRpc(B, 'rpc_set_nickname', ['구매왕']);
  await callRpc(C, 'rpc_set_nickname', ['치터']);
  await callRpc(EN, 'rpc_set_nickname', ['대장장이']);
  await callRpc(G, 'rpc_set_nickname', ['가방왕']);
});

await test('anon 은 RPC 실행 권한 자체가 없음(42501) · 로그인 클레임 없는 authenticated 는 EC401', async () => {
  await expectError(asAnon(() => one('select public.rpc_set_nickname($1) as r', ['누구'])), '42501');
  await expectError(asAnon(() => one('select public.rpc_start_battle(0) as r')), '42501');
  await q("select set_config('request.jwt.claims', '{}', false)");
  await db.exec('set role authenticated');
  try {
    await expectError(one('select public.rpc_start_battle(0) as r'), 'EC401');
  } finally {
    await db.exec('reset role');
  }
});

/* =====================================================================
   T3. RLS · 권한 — 클라이언트 직접 쓰기 전면 차단
   ===================================================================== */
console.log('\n[T3] RLS · 권한 (클라이언트 직접 수정 전면 차단)');
await test('profiles: 본인 행만 SELECT, UPDATE/INSERT/DELETE 권한 없음', async () => {
  const seen = await asUser(A, () => q('select id, gold from public.profiles'));
  eq(seen.map((r: any) => r.id), [A], 'only own profile visible');
  await expectError(asUser(A, () => q('update public.profiles set gold = 999999 where id = $1', [A])), '42501');
  await expectError(asUser(A, () => q('insert into public.profiles (id) values ($1)', [A])), '42501');
  await expectError(asUser(A, () => q('delete from public.profiles where id = $1', [A])), '42501');
});
await test('items: INSERT/UPDATE/DELETE 권한 없음, 본인+등록 매물만 SELECT', async () => {
  const it = await insertItem(A, 'weapon', '장검', 1, 0);
  await expectError(asUser(A, () => q("insert into public.items (owner_id, slot, base_key, grade) values ($1,'weapon','장검',5)", [A])), '42501');
  await expectError(asUser(A, () => q('update public.items set enhance = 15 where id = $1', [it])), '42501');
  await expectError(asUser(A, () => q('delete from public.items where id = $1', [it])), '42501');
  const bSees = await asUser(B, () => q('select id from public.items'));
  assert(!bSees.some((r: any) => r.id === it), 'B must not see A unlisted item');
});
await test('market_listings / hero_market_listings / battle_sessions / ad_rewards: 직접 쓰기 불가', async () => {
  await expectError(asUser(A, () => q("insert into public.market_listings (seller_id, seller_nickname, item_id, price) values ($1,'x',gen_random_uuid(),10)", [A])), '42501');
  await expectError(asUser(A, () => q("update public.market_listings set status='sold'")), '42501');
  await expectError(asUser(A, () => q("delete from public.market_listings")), '42501');
  await expectError(asUser(A, () => q("insert into public.hero_market_listings (seller_id, seller_nickname, hero_snapshot, price, fee) values ($1,'x','{}'::jsonb,1000,50)", [A])), '42501');
  await expectError(asUser(A, () => q("update public.hero_market_listings set status='sold'")), '42501');
  await expectError(asUser(A, () => q("delete from public.hero_market_listings")), '42501');
  await expectError(asUser(A, () => q("insert into public.hero_hires (listing_id, hirer_id, owner_id, price, hero_snapshot, expires_at) values (gen_random_uuid(), $1, $1, 100, '{}'::jsonb, now())", [A])), '42501');
  await expectError(asUser(A, () => q("update public.hero_hires set price = 1")), '42501');
  await expectError(asUser(A, () => q('delete from public.hero_hires')), '42501');
  await expectError(asUser(A, () => q("update public.battle_sessions set claimed = true")), '42501');
  await expectError(asUser(A, () => q("insert into public.ad_rewards (tx_id, user_id, kind, reward_date) values ('12345678',$1,'gold',current_date)", [A])), '42501');
  await expectError(asUser(A, () => q("insert into public.cheat_flags (user_id, flag_type) values ($1,'TEST')", [A])), '42501');
});
await test('cheat_flags / item_pool / 내부 헬퍼는 클라이언트 접근 불가', async () => {
  await expectError(asUser(A, () => q('select * from public.cheat_flags')), '42501');
  await expectError(asUser(A, () => q('select * from public.item_pool')), '42501');
  await expectError(asUser(A, () => one('select public._eclipse_flag($1,$2,$3,$4) as r', [A, 'X', '{}', 1])), '42501');
  await expectError(asUser(A, () => one('select public._eclipse_roll_item(0::smallint, 3::smallint, null::text) as r')), '42501');
  await expectError(asUser(A, () => one('select public._eclipse_list_fee(1000) as r')), '42501');
  await expectError(asUser(A, () => one('select public.rpc_grant_ad_reward($1,$2,$3) as r', [A, 'tx_12345678', 'gold'])), '42501');
  await expectError(asAnon(() => q('select * from public.profiles')), '42501');
});
await test('stage_config / game_constants 는 로그인 유저에게 읽기 허용', async () => {
  const rows = await asUser(A, () => q('select stage_id from public.stage_config where stage_id < 3 order by stage_id'));
  eq(rows.map((r: any) => r.stage_id), [0, 1, 2], 'stage_config select');
  const cs = await asUser(A, () => q("select value from public.game_constants where key = 'bag_max'"));
  eq(cs[0].value, '30', 'game_constants select');
});

/* =====================================================================
   T4. 전투 세션 · 보상 수령 (서버 권위) · 치트 탐지
   ===================================================================== */
console.log('\n[T4] 전투 세션 · 보상 수령 · 치트 탐지');

function simulateGainXp(p: { level: number; xp: number }, gain: number) {
  let level = p.level, xp = p.xp + gain, ups = 0;
  while (level < g.MAX_LEVEL && xp >= g.State.xpNeed(level)) {
    xp -= g.State.xpNeed(level);
    level++;
    ups++;
  }
  return { level, xp, ups };
}

let aSession1: string;
let aGoldBefore: number;
let aProfileBefore: any;

await test('rpc_start_battle: 잠긴 스테이지 차단 · nonce 발급 · 연속 시작 2초 제한', async () => {
  await expectError(callRpc(A, 'rpc_start_battle', [1]), 'EC422', '잠긴');
  await expectError(callRpc(A, 'rpc_start_battle', [60]), 'EC400');
  await expectError(callRpc(A, 'rpc_start_battle', [-1]), 'EC400');
  const r = await callRpc(A, 'rpc_start_battle', [0]);
  assert(r.ok === true && typeof r.session_id === 'string', 'no session id');
  eq(r.stage_id, 0, 'stage');
  assert(r.expires_in_sec === 1800, 'expires');
  aSession1 = r.session_id;
  await expectError(callRpc(A, 'rpc_start_battle', [0]), 'EC429', '너무 빠릅니다');
});

await test('클레임: 첫 클리어 보상(경험치 ×2·+5보석·레벨업 +1스탯포인트) 이 State.gainXp 와 일치', async () => {
  aProfileBefore = await one('select * from public.profiles where id = $1', [A]);
  aGoldBefore = Number(aProfileBefore.gold);
  await backdate(aSession1, 30);
  const r = await callRpc(A, 'rpc_claim_stage_reward', [aSession1, true, expectedRecCp[0]]);
  assert(r.ok === true && r.win === true, 'claim failed: ' + JSON.stringify(r));
  eq(r.first_clear, true, 'first clear');
  eq(r.xp_gain, expectedStages[0].xp * 2, 'xp gain x2');
  const sim = simulateGainXp({ level: aProfileBefore.level, xp: Number(aProfileBefore.xp) }, r.xp_gain);
  eq([r.level, r.xp, r.level_up], [sim.level, sim.xp, sim.ups], 'level/xp/ups');
  eq(r.gems_gain, sim.ups * 3 + 5, 'gems gain');
  eq(r.gems, aProfileBefore.gems + r.gems_gain, 'gems total');
  eq(r.stat_points, aProfileBefore.stat_points + sim.ups, 'stat points');
  assert(r.gold_gain >= 95 * 0.9 * 2 && r.gold_gain <= 95 * 1.15 * 2, 'gold gain range ' + r.gold_gain);
  eq(Number(r.gold), aGoldBefore + r.gold_gain, 'gold total');
  eq(r.cleared_count, 1, 'cleared count');
  eq(r.best_stage, 0, 'best stage');
  eq(Number(r.cp_peak), expectedRecCp[0], 'cp peak');
  for (const d of r.drops) {
    assert(d.owner_id === A && d.source === 'battle', 'drop owner/source');
    const st = d.stats;
    assert(Array.isArray(st.bonus), 'bonus array');
    const lines = g.GRADES[d.grade].lines;
    eq(st.bonus.length, lines, 'bonus lines for grade ' + d.grade);
    for (const b of st.bonus) {
      assert(['str', 'dex', 'vit', 'int', 'luk'].includes(b.k), 'stat key ' + b.k);
      assert(b.v >= 1 && b.v <= g.GRADES[d.grade].max, 'stat value range ' + b.v);
    }
    if (d.grade >= 3) assert(st.skill && st.skill.lv === g.GRADES[d.grade].skillLv, 'skill for heroic+');
    else assert(st.skill === null, 'no skill below heroic');
    assert(st.ilvl === expectedStages[0].recLvl, 'ilvl = rec_lvl');
    const pool = g.ITEM_POOL[expectedStages[0].region][d.slot];
    assert(pool.includes(d.base_key), 'base_key belongs to region pool');
  }
  const prof = await one('select * from public.profiles where id = $1', [A]);
  eq(prof.cleared_stages, [0], 'cleared_stages array');
  const sess = await one('select * from public.battle_sessions where id = $1', [aSession1]);
  eq([sess.claimed, sess.win], [true, true], 'session claimed');
});

await test('같은 세션 재수령 → DUPLICATE_CLAIM 플래그 + 거절', async () => {
  const r = await callRpc(D, 'rpc_claim_stage_reward', [aSession1, true, null]);
  // D 는 소유자가 아니므로 SESSION_HIJACK 이 먼저 걸린다 (아래에서 별도 검증) — 여기선 A 로 재수령
  const r2 = await callRpc(A, 'rpc_claim_stage_reward', [aSession1, true, null]);
  eq(r2.ok, false, 'duplicate rejected');
  eq(r2.error.code, 'EC409', 'dup code');
  const flags = await q("select flag_type, severity from public.cheat_flags where user_id = $1 order by id", [A]);
  assert(flags.some((f: any) => f.flag_type === 'DUPLICATE_CLAIM' && f.severity === 3), 'DUPLICATE_CLAIM flag');
  assert(r.ok === false && r.error.code === 'EC403', 'hijack from D');
});

await test('스피드핵(최소 클리어 시간 미만) → SPEED_HACK 기록 + 즉시 거래정지 + 세션 폐기', async () => {
  await q('select set_config($1, $2, false)', ['request.jwt.claims', JSON.stringify({ sub: C })]);
  await asUser(C, async () => {
    const s = (await one('select public.rpc_start_battle(0) as r')).r;
    const r = (await one('select public.rpc_claim_stage_reward($1, true, null) as r', [s.session_id])).r;
    eq(r.ok, false, 'speed hack rejected');
    eq(r.error.code, 'EC422', 'speed hack code');
    const sess = await one('select abandoned, claimed from public.battle_sessions where id = $1', [s.session_id]);
    eq([sess.abandoned, sess.claimed], [true, false], 'session abandoned');
  });
  const prof = await one('select trade_banned, ban_reason, risk_score from public.profiles where id = $1', [C]);
  eq([prof.trade_banned, prof.ban_reason, prof.risk_score], [true, 'SPEED_HACK', 40], 'C banned');
  const flag = await one("select flag_type, severity, detail from public.cheat_flags where user_id = $1 and flag_type = 'SPEED_HACK'", [C]);
  assert(flag && flag.severity === 4 && flag.detail.elapsed_ms < flag.detail.min_ms, 'SPEED_HACK detail');
  // 거래정지여도 전투는 계속 가능
  const s2 = await callRpc(C, 'rpc_start_battle', [0]);
  assert(s2.ok === true, 'banned user can still battle');
  await backdate(s2.session_id, 30);
  const c2 = await callRpc(C, 'rpc_claim_stage_reward', [s2.session_id, true, null]);
  eq([c2.ok, c2.win], [true, true], 'banned user battle reward still allowed');
});

await test('잠긴 스테이지 클레임(세션 위조) → STAGE_LOCKED + 거절 + 재시도 불가', async () => {
  const s = await one("insert into public.battle_sessions (user_id, stage_id, started_at) values ($1, 5, now() - interval '30 seconds') returning id", [E]);
  const r = await callRpc(E, 'rpc_claim_stage_reward', [s.id, true, null]);
  eq([r.ok, r.error.code], [false, 'EC422'], 'stage locked rejected');
  const flag = await one("select severity from public.cheat_flags where user_id = $1 and flag_type = 'STAGE_LOCKED'", [E]);
  eq(flag?.severity, 4, 'STAGE_LOCKED severity');
  await expectError(callRpc(E, 'rpc_claim_stage_reward', [s.id, true, null]), 'EC409', '만료되었거나 중단된');
});

await test('세션 탈취(다른 유저 세션 클레임) → SESSION_HIJACK + 피해자 세션은 그대로', async () => {
  const s = await callRpc(A, 'rpc_start_battle', [1]); // 0 클리어 후 1 해금 확인도 겸함
  eq(s.ok, true, 'stage 1 unlocked after stage 0 clear');
  const r = await callRpc(H, 'rpc_claim_stage_reward', [s.session_id, true, null]);
  eq([r.ok, r.error.code], [false, 'EC403'], 'hijack rejected');
  const flag = await one("select severity from public.cheat_flags where user_id = $1 and flag_type = 'SESSION_HIJACK'", [H]);
  eq(flag?.severity, 4, 'SESSION_HIJACK severity');
  await backdate(s.session_id, 30);
  const own = await callRpc(A, 'rpc_claim_stage_reward', [s.session_id, true, null]);
  eq([own.ok, own.win, own.first_clear], [true, true, true], 'victim still claims');
});

await test('스테이지 1-1(0) 재클리어(비 첫 클리어) — 경험치·레벨 서버 계산 검증', async () => {
  const before = await one('select * from public.profiles where id = $1', [A]);
  const s = await callRpc(A, 'rpc_start_battle', [0]);
  await backdate(s.session_id, 30);
  const r = await callRpc(A, 'rpc_claim_stage_reward', [s.session_id, true, expectedRecCp[0]]);
  eq(r.ok, true, 'repeat claim ok');
  eq(r.first_clear, false, 'repeat clear');
  eq(r.xp_gain, expectedStages[0].xp, 'no x2 on repeat');
  const sim = simulateGainXp({ level: before.level, xp: Number(before.xp) }, r.xp_gain);
  eq([r.level, r.xp, r.level_up], [sim.level, sim.xp, sim.ups], 'repeat xp sim');
  eq(r.gems_gain, sim.ups * 3, 'repeat gems');
  assert(r.gold_gain >= Math.round(95 * 0.9) && r.gold_gain <= Math.round(95 * 1.15), 'repeat gold range');
});

await test('저CP 클리어(p_party_cp < 권장CP×0.35) → LOW_CP_CLEAR(심각도 2) 기록, 거래정지는 아님', async () => {
  const s = await callRpc(F, 'rpc_start_battle', [0]);
  await backdate(s.session_id, 30);
  const r = await callRpc(F, 'rpc_claim_stage_reward', [s.session_id, true, 100]);
  eq([r.ok, r.win], [true, true], 'low cp claim still succeeds');
  const flag = await one("select severity from public.cheat_flags where user_id = $1 and flag_type = 'LOW_CP_CLEAR'", [F]);
  eq(flag?.severity, 2, 'LOW_CP_CLEAR severity');
  const prof = await one('select trade_banned, risk_score from public.profiles where id = $1', [F]);
  eq([prof.trade_banned, prof.risk_score], [false, 20], 'F not banned yet');
  // 다음 세션에 비정상 고CP → ABNORMAL_CP(3) → 누적 50 (<60, 아직 미정지)
  const s2 = await callRpc(F, 'rpc_start_battle', [0]);
  await backdate(s2.session_id, 30);
  const r2 = await callRpc(F, 'rpc_claim_stage_reward', [s2.session_id, true, expectedRecCp[0] * 101]);
  eq(r2.ok, true, 'abnormal cp claim ok');
  const prof2 = await one('select trade_banned, risk_score from public.profiles where id = $1', [F]);
  eq([prof2.trade_banned, prof2.risk_score], [false, 50], 'F risk 50');
  // 한 번 더 저CP → 70점 → 누적 60 이상 → 자동 거래정지
  const s3 = await callRpc(F, 'rpc_start_battle', [0]);
  await backdate(s3.session_id, 30);
  await callRpc(F, 'rpc_claim_stage_reward', [s3.session_id, true, 10]);
  const prof3 = await one('select trade_banned, ban_reason, risk_score from public.profiles where id = $1', [F]);
  eq([prof3.trade_banned, prof3.risk_score], [true, 70], 'F auto-banned by accumulation');
  assert(!!prof3.ban_reason, 'ban_reason set');
});

await test('패배 클레임: 보상 없음 · 세션 1회성 소진', async () => {
  const before = await one('select gold, xp, gems from public.profiles where id = $1', [A]);
  const s = await callRpc(A, 'rpc_start_battle', [0]);
  await backdate(s.session_id, 30);
  const r = await callRpc(A, 'rpc_claim_stage_reward', [s.session_id, false, null]);
  eq([r.ok, r.win], [true, false], 'defeat claim');
  const after = await one('select gold, xp, gems from public.profiles where id = $1', [A]);
  eq([Number(after.gold), Number(after.xp), after.gems], [Number(before.gold), Number(before.xp), before.gems], 'no reward on defeat');
  const sess = await one('select claimed, win from public.battle_sessions where id = $1', [s.session_id]);
  eq([sess.claimed, sess.win], [true, false], 'defeat session claimed');
});

await test('30분 지난 세션 → 만료(EC409) · 보상 미지급 · 다음 시작 시 자동 폐기', async () => {
  const before = await one('select gold, xp from public.profiles where id = $1', [A]);
  const s = await callRpc(A, 'rpc_start_battle', [0]);
  await backdate(s.session_id, 31 * 60);
  await expectError(callRpc(A, 'rpc_claim_stage_reward', [s.session_id, true, null]), 'EC409', '30분');
  const after = await one('select gold, xp from public.profiles where id = $1', [A]);
  eq([Number(after.gold), Number(after.xp)], [Number(before.gold), Number(before.xp)], 'no reward for expired session');
  const s2 = await callRpc(A, 'rpc_start_battle', [0]);
  eq(s2.ok, true, 'new battle starts after expired session');
  const old = await one('select abandoned, claimed from public.battle_sessions where id = $1', [s.session_id]);
  eq([old.abandoned, old.claimed], [true, false], 'expired session auto-abandoned on next start');
  await backdate(s2.session_id, 30);
  const c = await callRpc(A, 'rpc_claim_stage_reward', [s2.session_id, true, null]);
  eq(c.ok, true, 'new session claims fine');
});

/* =====================================================================
   T5. 강화 (서버 권위 확률 · FOR UPDATE)
   ===================================================================== */
console.log('\n[T5] 강화 (2026-12-28 서버 확률 · 비용 · 실패 3분기 keep/down/destroy · 방지석 삭제)');
let keepSeed: number;
let downSeed: number;
let destroySeed: number;
let succSeed: number;

await test('setseed 로 random() 결정성 확보 (성공 · 유지 · 하락 · 파괴 씨앗 탐색)', async () => {
  // +4 확률 0.72 → 첫 random() < 0.72 = 성공. 실패(≥0.72)면 두 번째 random() 으로 keep(<0.70)/down(<0.90)/destroy(≥0.90)
  const findEnhSeed = async (want: 'success' | 'keep' | 'down' | 'destroy'): Promise<number> => {
    for (let i = 1; i < 4000; i++) {
      const sd = -1 + i * 0.0005;
      await q('select setseed($1)', [sd]);
      const r = await one('select random() as a, random() as b');
      const a = Number(r.a), bb = Number(r.b);
      let oc: string;
      if (a < 0.72) oc = 'success';
      else oc = bb < 0.70 ? 'keep' : (bb < 0.90 ? 'down' : 'destroy');
      if (oc === want) return sd;
    }
    throw new Error('no enhance seed for ' + want);
  };
  succSeed = await findEnhSeed('success');
  keepSeed = await findEnhSeed('keep');
  downSeed = await findEnhSeed('down');
  destroySeed = await findEnhSeed('destroy');
  assert(new Set([succSeed, keepSeed, downSeed, destroySeed]).size === 4, 'seeds differ');
});

await q('update public.profiles set gold = 200000000 where id = $1', [EN]);

await test('+1~+3 확정 성공 · 비용 공식 일치 · 골드 차감 · 방지석 없음', async () => {
  const it = await insertItem(EN, 'weapon', '장검', 1, 0);
  let gold = Number((await one('select gold from public.profiles where id = $1', [EN])).gold);
  for (let target = 1; target <= 3; target++) {
    const cost = g.State.enhanceCost({ grade: 1, enh: target - 1 });
    const r = await callRpc(EN, 'rpc_enhance_item', [it]);
    eq([r.ok, r.outcome, r.success, r.destroyed], [true, 'success', true, false], '+ ' + target);
    eq(r.target, target, 'target');
    eq(r.enhance, target, 'enhance');
    eq(Number(r.cost), cost, 'cost matches State.enhanceCost');
    eq(Number(r.gold), gold - cost, 'gold deducted');
    eq('stones' in r, false, 'no stones in response');
    gold = Number(r.gold);
  }
});

await test('+4 실패 3분기 — 유지(70%): 단계 그대로 · 장비 보존 · 골드 차감', async () => {
  const it = await insertItem(EN, 'weapon', '대검', 1, 3);
  const gold0 = Number((await one('select gold from public.profiles where id = $1', [EN])).gold);
  await q('select setseed($1)', [keepSeed]);
  const r = await callRpc(EN, 'rpc_enhance_item', [it]);
  eq([r.ok, r.outcome, r.success, r.destroyed, r.kept, r.down], [true, 'keep', false, false, true, false], 'keep outcome');
  eq(r.enhance, 3, 'enhance unchanged');
  eq(Number(r.gold), gold0 - Number(r.cost), 'gold deducted');
  const row = await one('select enhance from public.items where id = $1', [it]);
  eq(row.enhance, 3, 'item kept at +3');
});

await test('+4 실패 3분기 — 하락(20%): 단계 -1 (from 3 → to 2) · 장비 보존', async () => {
  const it = await insertItem(EN, 'weapon', '대검', 1, 3);
  const gold0 = Number((await one('select gold from public.profiles where id = $1', [EN])).gold);
  await q('select setseed($1)', [downSeed]);
  const r = await callRpc(EN, 'rpc_enhance_item', [it]);
  eq([r.ok, r.outcome, r.success, r.destroyed, r.kept, r.down], [true, 'down', false, false, false, true], 'down outcome');
  eq([r.from, r.to, r.enhance], [3, 2, 2], 'dropped one step (3 → 2)');
  eq(Number(r.gold), gold0 - Number(r.cost), 'gold deducted');
  const row = await one('select enhance from public.items where id = $1', [it]);
  eq(row.enhance, 2, 'item kept at +2');
});

await test('+4 실패 3분기 — 파괴(10%): 장비 영구 소멸 · 골드 차감 · item 행 삭제', async () => {
  const it = await insertItem(EN, 'weapon', '대검', 1, 3);
  const gold0 = Number((await one('select gold from public.profiles where id = $1', [EN])).gold);
  await q('select setseed($1)', [destroySeed]);
  const r = await callRpc(EN, 'rpc_enhance_item', [it]);
  eq([r.ok, r.outcome, r.success, r.destroyed, r.kept, r.item], [true, 'destroy', false, true, false, null], 'destroy outcome');
  eq(r.target, 4, 'target 4');
  eq(Number(r.cost), g.State.enhanceCost({ grade: 1, enh: 3 }), 'destroy cost');
  eq(Number(r.gold), gold0 - Number(r.cost), 'gold after destroy');
  const gone = await one('select count(*)::int as n from public.items where id = $1', [it]);
  eq(gone.n, 0, 'item row deleted');
});

await test('+4 성공(성공 씨앗) → enhance 4 · response 에 protected/stones 없음', async () => {
  const it = await insertItem(EN, 'weapon', '대검', 1, 3);
  await q('select setseed($1)', [succSeed]);
  const r = await callRpc(EN, 'rpc_enhance_item', [it]);
  eq([r.ok, r.outcome, r.success, r.enhance], [true, 'success', true, 4], 'success outcome');
  eq('protected' in r, false, 'no protected flag');
  eq('stones' in r, false, 'no stones field');
});

await test('rpc_enhance_item 은 방지석 인자를 받지 않는다 (구 시그니처 (uuid, boolean) 제거)', async () => {
  const cols = await q("select count(*)::int as n from pg_proc where proname = 'rpc_enhance_item'");
  eq(cols[0].n, 1, 'single overload');
  const args = await q("select pg_get_function_identity_arguments(p.oid) as a from pg_proc p where p.proname = 'rpc_enhance_item'");
  eq(args[0].a, 'p_item_id uuid', 'signature (p_item_id uuid)');
});

await test('실패 3분기 분포 (300회 · +7→+8 성공률 36%): 실패 중 유지≈70% · 하락≈20% · 파괴≈10%', async () => {
  await q('update public.profiles set gold = 900000000 where id = $1', [EN]);
  const cnt: Record<string, number> = { success: 0, keep: 0, down: 0, destroy: 0 };
  let i = 0;
  for (let sd = -0.999; sd < -0.4 && i < 300; sd += 0.0021, i++) {
    const it = await insertItem(EN, 'weapon', '장검', 2, 7);
    await q('select setseed($1)', [sd]);
    const r = await callRpc(EN, 'rpc_enhance_item', [it]);
    cnt[r.outcome]++;
    await q('delete from public.items where id = $1', [it]);
  }
  const failN = cnt.keep + cnt.down + cnt.destroy;
  const fk = cnt.keep / failN, fd = cnt.down / failN, fx = cnt.destroy / failN;
  console.log('   dist(300):', cnt, 'fail-split keep/down/destroy =', fk.toFixed(3), fd.toFixed(3), fx.toFixed(3));
  assert(failN >= 120, 'enough failures');
  assert(fk > 0.56 && fk < 0.84, 'keep ~70% got ' + fk.toFixed(3));
  assert(fd > 0.08 && fd < 0.33, 'down ~20% got ' + fd.toFixed(3));
  assert(fx > 0.02 && fx < 0.21, 'destroy ~10% got ' + fx.toFixed(3));
});

await test('+15 최대 · 타인 장비 · 골드 부족 · 등록 중 장비 강화 차단', async () => {
  const max = await insertItem(EN, 'weapon', '대검', 2, 15);
  await expectError(callRpc(EN, 'rpc_enhance_item', [max]), 'EC409', '최대 강화');

  const other = await insertItem(A, 'weapon', '장검', 0, 0);
  await expectError(callRpc(EN, 'rpc_enhance_item', [other]), 'EC404');

  const poor = await insertItem(EN, 'weapon', '장검', 5, 14);
  const savedGold = Number((await one('select gold from public.profiles where id = $1', [EN])).gold);
  await q('update public.profiles set gold = 0 where id = $1', [EN]);
  await expectError(callRpc(EN, 'rpc_enhance_item', [poor]), 'EC402', '골드');
  await q('update public.profiles set gold = $2 where id = $1', [EN, savedGold]);

  const listed = await insertItem(EN, 'weapon', '장검', 3, 0);
  const l = await callRpc(EN, 'rpc_list_item', [listed, 500]);
  eq(l.ok, true, 'list for enhance-block test');
  await expectError(callRpc(EN, 'rpc_enhance_item', [listed]), 'EC409', '등록 중인 장비');
  const c = await callRpc(EN, 'rpc_cancel_listing', [l.listing_id]);
  eq(c.ok, true, 'cancel');
});

await test('_eclipse_roll_grade: 지옥(p_diff=2) 곡선 — 6-10 전설≈10% · 신화≈1% / 노멀·하드 게이트 유지', async () => {
  // 지옥 6-10 (stage 59, diff 2) 2,000회 → 전설 8~12% · 신화 0.2~2%
  const r = await one(`select
      count(*) filter (where g = 4)::float8 / count(*) as leg,
      count(*) filter (where g = 5)::float8 / count(*) as myth,
      count(*) filter (where g <= 3)::float8 / count(*) as low
    from (select public._eclipse_roll_grade(59::smallint, 0, 2::smallint) as g from generate_series(1, 2000)) t`);
  assert(r.leg > 0.08 && r.leg < 0.12, 'hell 6-10 legendary ~10% got ' + r.leg);
  assert(r.myth > 0.004 && r.myth < 0.02, 'hell 6-10 mythic ~1% got ' + r.myth);
  assert(r.low > 0.82, 'hell 6-10 still drops common~heroic');
  // 지옥 1-1 (stage 0, diff 2) 3,000회 → 전설 ~0.5% (0.2~0.9%), 신화 ~0.1% (0~0.35%)
  const r1 = await one(`select
      count(*) filter (where g = 4)::float8 / count(*) as leg,
      count(*) filter (where g = 5)::float8 / count(*) as myth
    from (select public._eclipse_roll_grade(0::smallint, 0, 2::smallint) as g from generate_series(1, 3000)) t`);
  assert(r1.leg > 0.002 && r1.leg < 0.009, 'hell 1-1 legendary ~0.5% got ' + r1.leg);
  assert(r1.myth < 0.004, 'hell 1-1 mythic ~0.1% got ' + r1.myth);
  // 노멀 1-1 (diff 0) → 최대 희귀(2), 영웅 이상 불가
  const n0 = await one(`select max(public._eclipse_roll_grade(0::smallint, 0, 0::smallint)) as mx from generate_series(1, 400)`);
  eq(Number(n0.mx), 2, 'normal 1-1 max grade = rare(2)');
  // 하드 1-1 (diff 1) → 시프트 +1, 최대 영웅(3) (6-10 미만 게이트)
  const h0 = await one(`select max(public._eclipse_roll_grade(0::smallint, 0, 1::smallint)) as mx from generate_series(1, 400)`);
  eq(Number(h0.mx), 3, 'hard 1-1 max grade = heroic(3)');
});

await test('_eclipse_roll_item: 난이도별 베이스 티어 전용 풀 (노멀 1티어 · 하드 2티어 · 지옥 3티어)', async () => {
  for (const [diff, tier] of [[0, 1], [1, 2], [2, 3]] as const) {
    const rows = await q(`select (public._eclipse_roll_item(59::smallint, 3::smallint, 'weapon', $1::smallint))->>'base_key' as bk from generate_series(1, 40)`, [diff]);
    const allowed = g.TIER_POOLS[tier].weapon as string[];
    for (const r of rows) assert(allowed.includes(r.bk), `diff ${diff} weapon base ${r.bk} not in tier ${tier} pool`);
  }
});

/* =====================================================================
   T6. 장비 거래소 (영웅 등급 이상 · 가격 100~99,999,999 · 수수료 5%/최소 50 G)
   ===================================================================== */
console.log('\n[T6] 장비 거래소 (영웅 등급 이상 · 가격 100~99,999,999 · 수수료 5%/최소 50 G)');
let listedItem: string;
let listingId: string;

await test('등록 차단: 일반(0)·매직(1)·희귀(2) 등급 → HERO_GRADE_REQUIRED', async () => {
  for (const grade of [0, 1, 2]) {
    const low = await insertItem(A, 'weapon', '장검', grade, 0);
    const r = await callRpc(A, 'rpc_list_item', [low, 1000]);
    eq([r.ok, r.error?.code], [false, 'HERO_GRADE_REQUIRED'], 'grade ' + grade + ' blocked');
    assert(String(r.error?.message || '').length > 0, 'message present');
    const row = await one('select is_listed from public.items where id = $1', [low]);
    eq(row.is_listed, false, 'low grade stays unlisted');
    const cnt = await one('select count(*)::int as n from public.market_listings where item_id = $1', [low]);
    eq(cnt.n, 0, 'no listing row for low grade');
  }
});

await test('등록 전 검증: 가격 100~99,999,999 범위 · 장착 중 · 타인 장비 · anon 권한 없음', async () => {
  listedItem = await insertItem(A, 'weapon', '장검', 3, 0);
  await expectError(callRpc(A, 'rpc_list_item', [listedItem, 0]), 'EC400');
  await expectError(callRpc(A, 'rpc_list_item', [listedItem, -50]), 'EC400');
  await expectError(callRpc(A, 'rpc_list_item', [listedItem, 99]), 'EC400', '100 ~ 99,999,999');
  await expectError(callRpc(A, 'rpc_list_item', [listedItem, 100000000]), 'EC400', '100 ~ 99,999,999');
  await expectError(callRpc(A, 'rpc_list_item', [listedItem, 1000000000000001]), 'EC400');

  const eqr = await callRpc(A, 'rpc_set_item_equipped', [listedItem, true]);
  eq(eqr.item.equipped, true, 'equipped');
  await expectError(callRpc(A, 'rpc_list_item', [listedItem, 1000]), 'EC409', '장착 중인');
  const uneq = await callRpc(A, 'rpc_set_item_equipped', [listedItem, false]);
  eq(uneq.item.equipped, false, 'unequipped');

  await expectError(callRpc(B, 'rpc_list_item', [listedItem, 1000]), 'EC404');
  await expectError(asAnon(() => one("select public.rpc_list_item($1, 1000) as r", [listedItem])), '42501');
});

await test('정상 등록: is_listed=true + market_listings active 행 + seller_nickname + 예상 수수료 5%', async () => {
  const r = await callRpc(A, 'rpc_list_item', [listedItem, 1000]);
  eq(r.ok, true, 'list ok');
  eq([Number(r.price), Number(r.fee), Number(r.net), r.seller_nickname, r.status], [1000, 50, 950, '정규', 'active'], 'listing fields');
  listingId = r.listing_id;
  const it = await one('select is_listed from public.items where id = $1', [listedItem]);
  eq(it.is_listed, true, 'is_listed true');
  const row = await one('select * from public.market_listings where id = $1', [listingId]);
  eq([row.item_id, row.seller_id, row.status], [listedItem, A, 'active'], 'listing row');
});

await test('중복 등록 원천 차단: RPC 재등록 EC409 + DB UNIQUE(item_id) 위반', async () => {
  await expectError(callRpc(A, 'rpc_list_item', [listedItem, 2000]), 'EC409', '이미 거래소에 등록된');
  await expectError(q("insert into public.market_listings (seller_id, seller_nickname, item_id, price) values ($1,'x',$2,1000)", [A, listedItem]), '23505');
  // DB CHECK: 가격 범위(100~99,999,999)를 벗어나면 직접 INSERT 도 거부
  await expectError(q("insert into public.market_listings (seller_id, seller_nickname, item_id, price) values ($1,'x',gen_random_uuid(),99)", [A]), '23514');
});

await test('구매 차단: 본인 매물 · 골드 부족 · 가방 가득', async () => {
  await expectError(callRpc(A, 'rpc_buy_listing', [listingId]), 'EC409', '본인의 매물');
  const bGold = Number((await one('select gold from public.profiles where id = $1', [B])).gold);
  await q('update public.profiles set gold = 10 where id = $1', [B]);
  await expectError(callRpc(B, 'rpc_buy_listing', [listingId]), 'EC402', '골드');
  await q('update public.profiles set gold = $2 where id = $1', [B, bGold]);

  const bagger = await mkUser('bag@eclipse.test');
  for (let i = 0; i < 30; i++) await insertItem(bagger, 'ring', '은반지', 0, 0);
  await q('update public.profiles set gold = 5000 where id = $1', [bagger]);
  await expectError(callRpc(bagger, 'rpc_buy_listing', [listingId]), 'EC409', '가방이 가득');
  // 실패한 구매는 아무것도 바꾸지 않아야 한다 (원자성)
  const still = await one('select status from public.market_listings where id = $1', [listingId]);
  eq(still.status, 'active', 'listing still active after failed buy');
});

await test('정상 구매: 판매 수수료 10%(실수령 90%) · 소유권 이전 · sold · 단일 트랜잭션', async () => {
  const bBefore = await one('select gold from public.profiles where id = $1', [B]);
  const aBefore = await one('select gold from public.profiles where id = $1', [A]);
  const r = await callRpc(B, 'rpc_buy_listing', [listingId]);
  eq(r.ok, true, 'buy ok');
  eq([Number(r.price), Number(r.sale_fee), Number(r.seller_payout), Number(r.fee), Number(r.net)], [1000, 100, 900, 100, 900], 'sale fee 10% (legacy fee/net mirror sale_fee/seller_payout)');
  eq(Number(r.gold), Number(bBefore.gold) - 1000, 'buyer gold (pays price 100%)');
  const aAfter = await one('select gold from public.profiles where id = $1', [A]);
  eq(Number(aAfter.gold), Number(aBefore.gold) + 900, 'seller gold + payout 90%');
  eq(r.item.owner_id, B, 'item owner transferred');
  eq([r.item.is_listed, r.item.source, r.item.equipped], [false, 'market', false], 'item flags');
  const row = await one('select * from public.market_listings where id = $1', [listingId]);
  eq([row.status, row.sold_to, Number(row.sale_fee), Number(row.seller_payout)], ['sold', B, 100, 900], 'listing sold + sale_fee/seller_payout recorded');
  assert(row.sold_at instanceof Date, 'sold_at set');
  const it = await one('select owner_id from public.items where id = $1', [listedItem]);
  eq(it.owner_id, B, 'db owner');
});

await test('이미 판매된 매물 재구매 / 취소 → EC409', async () => {
  await expectError(callRpc(A, 'rpc_buy_listing', [listingId]), 'EC409', '이미 판매');
  await expectError(callRpc(A, 'rpc_cancel_listing', [listingId]), 'EC409', '이미 판매');
  await expectError(callRpc(B, 'rpc_cancel_listing', [listingId]), 'EC403', '본인의 매물만');
});

await test('등록 취소 → 소유권 유지 · cancelled → 같은 item_id 재등록(행 재사용)', async () => {
  const item2 = await insertItem(A, 'armor', '판금 갑옷', 3, 0);
  const l1 = await callRpc(A, 'rpc_list_item', [item2, 2000]);
  await expectError(callRpc(B, 'rpc_cancel_listing', [l1.listing_id]), 'EC403', '본인의 매물만');
  const c = await callRpc(A, 'rpc_cancel_listing', [l1.listing_id]);
  eq([c.ok, c.status], [true, 'cancelled'], 'cancel ok');
  eq(c.item.is_listed, false, 'item unlisted');
  const l2 = await callRpc(A, 'rpc_list_item', [item2, 2500]);
  eq([l2.ok, l2.listing_id, Number(l2.price), l2.status], [true, l1.listing_id, 2500, 'active'], 're-listed reusing row');
  const cnt = await one('select count(*)::int as n from public.market_listings where item_id = $1', [item2]);
  eq(cnt.n, 1, 'one listing row per item');
  await callRpc(A, 'rpc_cancel_listing', [l2.listing_id]);
});

await test('등록 수수료 최소 50 G 유지 · 판매 수수료 10% (100 G 매물 → 수수료 10 · 실수령 90)', async () => {
  const minItem = await insertItem(A, 'ring', '룬 반지', 3, 0);
  const l = await callRpc(A, 'rpc_list_item', [minItem, 100]);
  eq([l.ok, Number(l.price), Number(l.fee), Number(l.net)], [true, 100, 50, 50], 'list at 100 G → 등록 수수료 5% 최소 50 G');
  const bBefore = Number((await one('select gold from public.profiles where id = $1', [B])).gold);
  const aBefore = Number((await one('select gold from public.profiles where id = $1', [A])).gold);
  const r = await callRpc(B, 'rpc_buy_listing', [l.listing_id]);
  eq([r.ok, Number(r.price), Number(r.sale_fee), Number(r.seller_payout)], [true, 100, 10, 90], 'sale fee 10% on 100 G sale');
  eq(Number(r.gold), bBefore - 100, 'buyer paid 100');
  const aAfter = Number((await one('select gold from public.profiles where id = $1', [A])).gold);
  eq(aAfter, aBefore + 90, 'seller received 90 payout');
});

await test('닉네임 변경 시 활성 매물 seller_nickname 동기화', async () => {
  const item3 = await insertItem(A, 'helm', '전투 투구', 3, 0);
  const l = await callRpc(A, 'rpc_list_item', [item3, 700]);
  eq(l.seller_nickname, '정규', 'before rename');
  await callRpc(A, 'rpc_set_nickname', ['정규님']);
  const row = await one('select seller_nickname from public.market_listings where id = $1', [l.listing_id]);
  eq(row.seller_nickname, '정규님', 'synced after rename');
  await callRpc(A, 'rpc_set_nickname', ['정규']);
  await callRpc(A, 'rpc_cancel_listing', [l.listing_id]);
});

await test('거래정지(trade_banned) 계정: 등록·구매 모두 EC403', async () => {
  const ci = await insertItem(C, 'weapon', '장검', 3, 0);
  await expectError(callRpc(C, 'rpc_list_item', [ci, 100]), 'EC403', '거래소 이용이 제한');
  const item = await insertItem(A, 'boots', '전투화', 3, 0);
  const l = await callRpc(A, 'rpc_list_item', [item, 300]);
  await q('update public.profiles set gold = 9999 where id = $1', [C]);
  await expectError(callRpc(C, 'rpc_buy_listing', [l.listing_id]), 'EC403', '거래소 이용이 제한');
  eq((await one('select status from public.market_listings where id = $1', [l.listing_id])).status, 'active', 'listing untouched');
  await callRpc(A, 'rpc_cancel_listing', [l.listing_id]);
});

await test('RLS 가시성: 구매자는 활성 매물과 그 장비만 보고, 남의 미등록 장비는 못 본다', async () => {
  const pubItem = await insertItem(A, 'ring', '룬 반지', 3, 0);
  const privItem = await insertItem(A, 'ring', '은반지', 0, 0);
  const l = await callRpc(A, 'rpc_list_item', [pubItem, 900]);
  const bListings = await asUser(B, () => q('select id, seller_nickname, status from public.market_listings'));
  assert(bListings.some((r: any) => r.id === l.listing_id && r.status === 'active'), 'B sees active listing');
  assert(!bListings.some((r: any) => r.status === 'sold' && r.id === listingId), 'B does not see A sold listing');
  const bItems = await asUser(B, () => q('select id from public.items'));
  assert(bItems.some((r: any) => r.id === pubItem), 'B sees listed item');
  assert(!bItems.some((r: any) => r.id === privItem), 'B must not see unlisted item');
  const bProfiles = await asUser(B, () => q('select id from public.profiles'));
  eq(bProfiles.map((r: any) => r.id), [B], 'B sees only own profile');
  await callRpc(A, 'rpc_cancel_listing', [l.listing_id]);
});

await test('장착 한도: 같은 부위 최대 3개 · 거래소 등록 중 장비는 장착 불가', async () => {
  const w1 = await insertItem(B, 'weapon', '장검', 0, 0);
  const w2 = await insertItem(B, 'weapon', '단검', 0, 0);
  const w3 = await insertItem(B, 'weapon', '지팡이', 0, 0);
  const w4 = await insertItem(B, 'weapon', '대검', 0, 0);
  // B 가 이미 구매한 listedItem(weapon) 을 장착했다고 가정
  await callRpc(B, 'rpc_set_item_equipped', [listedItem, true]);
  for (const w of [w1, w2]) eq((await callRpc(B, 'rpc_set_item_equipped', [w, true])).ok, true, 'equip');
  await expectError(callRpc(B, 'rpc_set_item_equipped', [w3, true]), 'EC409', '최대 3개');
  const shield = await insertItem(A, 'shield', '강철 방패', 3, 0);
  const l = await callRpc(A, 'rpc_list_item', [shield, 100]);
  // 등록 중 장비 장착 차단: A 소유 shield 가 등록 중
  await expectError(callRpc(A, 'rpc_set_item_equipped', [shield, true]), 'EC409', '등록 중인 장비');
  await callRpc(A, 'rpc_cancel_listing', [l.listing_id]);
  eq((await callRpc(B, 'rpc_set_item_equipped', [w4, false])).item.equipped, false, 'unequip noop');
});

/* =====================================================================
   T6B. 메인 캐릭터 거래소 (hero_market_listings · MAIN_HERO_ONLY · 단일 트랜잭션)
   ===================================================================== */
console.log('\n[T6B] 메인 캐릭터 거래소 (hero_market_listings · MAIN_HERO_ONLY · 단일 트랜잭션)');
const HS = await mkUser('hs@eclipse.test');   // 메인 캐릭터 판매자
const HB = await mkUser('hb@eclipse.test');   // 구매자
const HC = await mkUser('hc@eclipse.test');   // 구경꾼/최대가격 경계
await callRpc(HS, 'rpc_set_nickname', ['용사님']);
await callRpc(HB, 'rpc_set_nickname', ['구매자']);
await callRpc(HC, 'rpc_set_nickname', ['구경꾼']);
const mainHero = { cls: 'berserker', name: '광전사', title: '광폭의 근접 딜러', origin: 'main', lvl: 5, mul: null, tier: -1, seller: '위조닉' };
let hsListingId = '';
let hsRelistId = '';

await test('MAIN_HERO_ONLY: 고용 NPC(origin npc/trade/hired)·메인 표식 없는·isMain:false 스냅샷 전부 차단', async () => {
  const npcSnaps = [
    { cls: 'vanguard', name: '린델', title: '풋내기 모험가', origin: 'npc', lvl: 5 },
    { cls: 'assassin', name: '세라', title: '달빛의 칼날', origin: 'trade', lvl: 9 },
    { cls: 'berserker', name: '브록', title: '주말 용병', lvl: 7 },
    { cls: 'paladin', name: '가웨인', title: '철벽의 수호자', origin: 'main', isMain: false, lvl: 14 },
    { cls: 'arcanist', name: '카시안', title: '흑염의 지배자', origin: 'hired', lvl: 12 },
  ];
  for (const s of npcSnaps) {
    const r = await callRpc(HS, 'rpc_list_main_hero', [s, 5000]);
    eq([r.ok, r.error?.code], [false, 'MAIN_HERO_ONLY'], 'blocked ' + JSON.stringify(s));
    assert(String(r.error?.message || '').includes('NPC 용병'), 'message mentions NPC');
  }
  const cnt = await one('select count(*)::int as n from public.hero_market_listings where seller_id = $1', [HS]);
  eq(cnt.n, 0, 'no hero listing row created');
  const prof = await one('select gold from public.profiles where id = $1', [HS]);
  eq(Number(prof.gold), 1800, 'gold untouched after rejections');
});

await test('메인 캐릭터 등록 검증: snapshot 형식·직업·가격 100~99,999,999 · 닉네임 필요', async () => {
  await expectError(callRpc(HS, 'rpc_list_main_hero', [null, 5000]), 'EC400');
  await expectError(callRpc(HS, 'rpc_list_main_hero', [[1, 2, 3], 5000]), 'EC400');
  await expectError(callRpc(HS, 'rpc_list_main_hero', [{ cls: 'dragon', name: '드래곤', origin: 'main' }, 5000]), 'EC400', '직업');
  await expectError(callRpc(HS, 'rpc_list_main_hero', [mainHero, 99]), 'EC400', '100 ~ 99,999,999');
  await expectError(callRpc(HS, 'rpc_list_main_hero', [mainHero, 100000000]), 'EC400', '100 ~ 99,999,999');
  await expectError(callRpc(HS, 'rpc_list_main_hero', [mainHero, null]), 'EC400');
  // 닉네임 없는 새 유저 → EC409
  const NN = await mkUser('nn@eclipse.test');
  await expectError(callRpc(NN, 'rpc_list_main_hero', [mainHero, 5000]), 'EC409', '닉네임');
});

await test('정상 등록: seller 덮어쓰기 · 등록 수수료 5% 즉시 차감 · 판매자당 활성 1개', async () => {
  const before = Number((await one('select gold from public.profiles where id = $1', [HS])).gold);
  const r = await callRpc(HS, 'rpc_list_main_hero', [mainHero, 5000]);
  eq(r.ok, true, 'list main hero ok');
  eq([Number(r.price), Number(r.fee), Number(r.payout), r.seller_nickname, r.status], [5000, 250, 5000, '용사님', 'active'], 'listing fields');
  eq(Number(r.gold), before - 250, 'fee deducted at listing');
  eq([r.hero.seller, r.hero.cls, r.hero.origin, r.hero.lvl], ['용사님', 'berserker', 'main', 5], 'snapshot seller overwritten');
  hsListingId = r.listing_id;
  const row = await one('select * from public.hero_market_listings where id = $1', [hsListingId]);
  eq([row.seller_id, row.status, Number(row.price), Number(row.fee)], [HS, 'active', 5000, 250], 'db row');

  // 같은 판매자의 두 번째 활성 매물은 차단(EC409) + partial unique index
  await expectError(callRpc(HS, 'rpc_list_main_hero', [mainHero, 6000]), 'EC409', '이미 등록된 메인 캐릭터');
  await expectError(q("insert into public.hero_market_listings (seller_id, seller_nickname, hero_snapshot, price, fee) values ($1,'용사님','{}'::jsonb,1000,50)", [HS]), '23505');
  // DB CHECK: 가격 범위 · fee 공식(5% 최소 50) 위반 거부
  await expectError(q("insert into public.hero_market_listings (seller_id, seller_nickname, hero_snapshot, price, fee) values ($1,'x','{}'::jsonb,99,50)", [HC]), '23514');
  await expectError(q("insert into public.hero_market_listings (seller_id, seller_nickname, hero_snapshot, price, fee) values ($1,'x','{}'::jsonb,1000,10)", [HC]), '23514');
});

await test('최소 수수료 50 G(100 G 등록) · 최대 가격 99,999,999 G 경계 · 수수료 부족 EC402', async () => {
  const low = await callRpc(HB, 'rpc_list_main_hero', [mainHero, 100]);
  eq([low.ok, Number(low.price), Number(low.fee), Number(low.gold)], [true, 100, 50, 1750], 'min price 100 → fee 50');
  const c = await callRpc(HB, 'rpc_cancel_hero_listing', [low.listing_id]);
  eq([c.ok, c.status], [true, 'cancelled'], 'cancel low listing');

  // HC 는 수수료(5,000,000)가 부족하므로 EC402
  await q('update public.profiles set gold = 100 where id = $1', [HC]);
  await expectError(callRpc(HC, 'rpc_list_main_hero', [mainHero, 99999999]), 'EC402', '등록 수수료');
  await q('update public.profiles set gold = 6000000 where id = $1', [HC]);
  const hi = await callRpc(HC, 'rpc_list_main_hero', [mainHero, 99999999]);
  eq([hi.ok, Number(hi.price), Number(hi.fee), Number(hi.gold)], [true, 99999999, 5000000, 1000000], 'max price 99,999,999');
  await callRpc(HC, 'rpc_cancel_hero_listing', [hi.listing_id]);
  await q('update public.profiles set gold = 1800 where id = $1', [HC]);
});

await test('취소: 본인만(타인 EC403) · 수수료 환불 없음 · 스냅샷 반환 · 재등록 가능', async () => {
  await expectError(callRpc(HB, 'rpc_cancel_hero_listing', [hsListingId]), 'EC403', '본인의 매물만');
  const goldBefore = Number((await one('select gold from public.profiles where id = $1', [HS])).gold);
  const c = await callRpc(HS, 'rpc_cancel_hero_listing', [hsListingId]);
  eq([c.ok, c.status, c.hero.cls, c.hero.seller], [true, 'cancelled', 'berserker', '용사님'], 'cancel returns snapshot');
  const goldAfter = Number((await one('select gold from public.profiles where id = $1', [HS])).gold);
  eq(goldAfter, goldBefore, 'no fee refund on cancel');
  await expectError(callRpc(HS, 'rpc_cancel_hero_listing', [hsListingId]), 'EC409', '이미 판매되었거나 취소된');

  const re = await callRpc(HS, 'rpc_list_main_hero', [mainHero, 7000]);
  eq([re.ok, Number(re.fee), Number(re.gold)], [true, 350, goldAfter - 350], 're-list after cancel');
  hsRelistId = re.listing_id;
  assert(hsRelistId !== hsListingId, 'new row per listing');
});

await test('RLS: 활성 메인 캐릭터 매물은 로그인 유저 누구나 · 비활성은 판매자만 · anon 차단', async () => {
  const hbSees = await asUser(HB, () => q('select id, seller_nickname, hero_snapshot, status from public.hero_market_listings'));
  assert(hbSees.some((r: any) => r.id === hsRelistId && r.status === 'active' && r.seller_nickname === '용사님'), 'HB sees active hero listing');
  assert(!hbSees.some((r: any) => r.id === hsListingId), 'HB does not see cancelled listing');
  const hsRows = await asUser(HS, () => q('select id, status from public.hero_market_listings'));
  assert(hsRows.some((r: any) => r.id === hsListingId && r.status === 'cancelled'), 'seller sees own cancelled row');
  assert(hsRows.some((r: any) => r.id === hsRelistId && r.status === 'active'), 'seller sees own active row');
  await expectError(asAnon(() => q('select * from public.hero_market_listings')), '42501');
});

await test('구매: 본인 매물 EC409 · 골드 부족 EC402 · 거래정지 EC403 · 성공 시 전액 입금/소유 이전 · 재구매 EC409', async () => {
  await expectError(callRpc(HS, 'rpc_buy_hero_listing', [hsRelistId]), 'EC409', '본인의 매물');
  await q('update public.profiles set gold = 100 where id = $1', [HB]);
  await expectError(callRpc(HB, 'rpc_buy_hero_listing', [hsRelistId]), 'EC402', '골드');
  // 거래정지 계정(C: 스피드핵으로 trade_banned) → EC403
  await q('update public.profiles set gold = 99999 where id = $1', [C]);
  await expectError(callRpc(C, 'rpc_buy_hero_listing', [hsRelistId]), 'EC403', '거래소 이용이 제한');
  eq((await one('select status from public.hero_market_listings where id = $1', [hsRelistId])).status, 'active', 'listing still active after failed buys');

  await q('update public.profiles set gold = 8000 where id = $1', [HB]);
  const sBefore = Number((await one('select gold from public.profiles where id = $1', [HS])).gold);
  const r = await callRpc(HB, 'rpc_buy_hero_listing', [hsRelistId]);
  eq(r.ok, true, 'buy hero ok');
  eq([Number(r.price), Number(r.gold), r.seller_nickname, r.hero.cls], [7000, 1000, '용사님', 'berserker'], 'buy result');
  const sAfter = Number((await one('select gold from public.profiles where id = $1', [HS])).gold);
  eq(sAfter, sBefore + 7000, 'seller receives full price (fee already paid at listing)');
  const row = await one('select * from public.hero_market_listings where id = $1', [hsRelistId]);
  eq([row.status, row.sold_to], ['sold', HB], 'listing sold_to buyer');
  assert(row.sold_at instanceof Date, 'sold_at set');

  await expectError(callRpc(HC, 'rpc_buy_hero_listing', [hsRelistId]), 'EC409', '이미 판매되었거나 취소된');
  const hcSees = await asUser(HC, () => q('select id from public.hero_market_listings'));
  assert(!hcSees.some((r2: any) => r2.id === hsRelistId), 'third user does not see sold listing');
});

await test('닉네임 변경 시 활성 메인 캐릭터 매물 seller_nickname + hero_snapshot.seller 동기화', async () => {
  const l = await callRpc(HS, 'rpc_list_main_hero', [mainHero, 3000]);
  eq([l.ok, Number(l.fee)], [true, 150], 'list for rename sync');
  await callRpc(HS, 'rpc_set_nickname', ['영웅님']);
  const row = await one('select seller_nickname, hero_snapshot from public.hero_market_listings where id = $1', [l.listing_id]);
  eq([row.seller_nickname, row.hero_snapshot.seller], ['영웅님', '영웅님'], 'synced on rename');
  await callRpc(HS, 'rpc_set_nickname', ['용사님']);
  await callRpc(HS, 'rpc_cancel_hero_listing', [l.listing_id]);
});

await test('[2026-12-28] 메인 캐릭터 매물: 3일 등록 · 고용 1회 24시간 · 고용비 수령 수수료 10%(실수령 90%) · 누적 · 수령 · 중복 수령 0', async () => {
  const HR = await mkUser('hr@eclipse.test');   // 새 판매자
  const HP = await mkUser('hp@eclipse.test');   // 고용자
  const HQ = await mkUser('hq@eclipse.test');   // 제2 고용자
  await callRpc(HR, 'rpc_set_nickname', ['대여주인']);
  await callRpc(HP, 'rpc_set_nickname', ['고용자1']);
  await callRpc(HQ, 'rpc_set_nickname', ['고용자2']);
  const heroSnap = { cls: 'assassin', name: '그림자칼날', title: '연격의 암살자', origin: 'main', lvl: 12, mul: null, tier: -1, seller: 'x' };
  const listed = await callRpc(HR, 'rpc_list_main_hero', [heroSnap, 5000]);
  eq([listed.ok, Number(listed.fee), Number(listed.hire_count), Number(listed.total_earned), Number(listed.hire_fee_total), Number(listed.unclaimed_gold)], [true, 250, 0, 0, 0, 0], 'list -> 3일 등록 필드 초기화');
  assert(Number(listed.duration_sec) === 259200 && listed.expires_at, 'duration 259200 + expires_at');
  const row0 = await one('select expires_at, created_at, status, hire_count, total_earned, hire_fee_total, unclaimed_gold from public.hero_market_listings where id = $1', [listed.listing_id]);
  eq([row0.status, row0.hire_count, Number(row0.total_earned), Number(row0.hire_fee_total), Number(row0.unclaimed_gold)], ['active', 0, 0, 0, 0], 'row initial values');
  const expDiff = (new Date(row0.expires_at).getTime() - new Date(row0.created_at).getTime()) / 1000;
  assert(Math.abs(expDiff - 259200) < 2, 'expires_at = created_at + 3일 (sec ' + expDiff + ')');

  // 본인 매물 고용 차단
  await expectError(callRpc(HR, 'rpc_hire_hero_listing', [listed.listing_id]), 'EC409', '본인의 매물은 고용할 수 없습니다');
  // 골드 부족
  await q('update public.profiles set gold = 100 where id = $1', [HP]);
  await expectError(callRpc(HP, 'rpc_hire_hero_listing', [listed.listing_id]), 'EC402', '골드');
  await expectError(callRpc(HQ, 'rpc_hire_hero_listing', [listed.listing_id]), 'EC402', '골드');

  // 반복 고용: 같은 매물을 HP 2회 + HQ 1회 = 3회 고용해도 매물 active 유지 (고용 1회마다 24시간 · 고용비 수령 수수료 10%)
  await q('update public.profiles set gold = 50000 where id = $1', [HP]);
  await q('update public.profiles set gold = 50000 where id = $1', [HQ]);
  const h1 = await callRpc(HP, 'rpc_hire_hero_listing', [listed.listing_id]);
  eq([h1.ok, Number(h1.price), Number(h1.gold), h1.status, Number(h1.hire_count), Number(h1.total_earned), Number(h1.hire_fee_total), Number(h1.unclaimed_gold)], [true, 5000, 45000, 'active', 1, 5000, 500, 4500], 'hire 1 (HP): 5,000 → 수수료 500 · 실수령 4,500');
  eq([Number(h1.hire_fee), Number(h1.owner_net), Number(h1.hire_duration_sec)], [500, 4500, 86400], 'hire 1 returns hire_fee 500 · owner_net 4500 · hire_duration_sec 86400');
  const h1row = await one('select hired_at, expires_at, hire_fee, owner_net from public.hero_hires where id = $1', [h1.hire_id]);
  const hireDiff = (new Date(h1row.expires_at).getTime() - new Date(h1row.hired_at).getTime()) / 1000;
  assert(Math.abs(hireDiff - 86400) < 2, 'hero_hires.expires_at = hired_at + 24시간 (sec ' + hireDiff + ')');
  eq([Number(h1row.hire_fee), Number(h1row.owner_net)], [500, 4500], 'hero_hires ledger records hire_fee/owner_net');
  assert(new Date(h1row.expires_at).getTime() < new Date(row0.expires_at).getTime(), 'hire 24h expiry independent of 3-day listing expiry');
  const h2 = await callRpc(HP, 'rpc_hire_hero_listing', [listed.listing_id]);
  eq([h2.ok, Number(h2.gold), h2.status, Number(h2.hire_count), Number(h2.unclaimed_gold)], [true, 40000, 'active', 2, 9000], 'hire 2 (HP) — still active · unclaimed 9,000');
  const h3 = await callRpc(HQ, 'rpc_hire_hero_listing', [listed.listing_id]);
  eq([h3.ok, Number(h3.gold), h3.status, Number(h3.hire_count), Number(h3.total_earned), Number(h3.hire_fee_total), Number(h3.unclaimed_gold)], [true, 45000, 'active', 3, 15000, 1500, 13500], 'hire 3 (HQ) — 반복 고용 · 총 15,000 · 수수료 1,500 · 실수령 13,500');
  assert(h1.hire_id && h2.hire_id && h3.hire_id && h1.hire_id !== h2.hire_id, 'hero_hires ledger rows');
  const hires = await q('select hirer_id, owner_id, price, hire_fee, owner_net, expires_at from public.hero_hires where listing_id = $1', [listed.listing_id]);
  eq(hires.length, 3, '3 hero_hires rows');
  eq(hires.every((x: any) => x.owner_id === HR && Number(x.price) === 5000 && Number(x.hire_fee) === 500 && Number(x.owner_net) === 4500), true, 'hire rows store owner + price + hire_fee 500 + owner_net 4500');
  const row1 = await one('select status, hire_count, total_earned, hire_fee_total, unclaimed_gold, sold_at from public.hero_market_listings where id = $1', [listed.listing_id]);
  eq([row1.status, row1.hire_count, Number(row1.total_earned), Number(row1.hire_fee_total), Number(row1.unclaimed_gold), row1.sold_at], ['active', 3, 15000, 1500, 13500, null], 'listing remains active, sold_at null, hire_fee_total 1,500');

  // 판매자 수령: unclaimed(실수령 90%) 13500 → gold 입금, unclaimed 0
  const sBefore = Number((await one('select gold from public.profiles where id = $1', [HR])).gold);
  const c1 = await callRpc(HR, 'rpc_claim_hero_hire_earnings', [listed.listing_id]);
  eq([c1.ok, Number(c1.claimed), Number(c1.gold), Number(c1.unclaimed_gold), Number(c1.hire_count), Number(c1.total_earned), Number(c1.hire_fee_total)], [true, 13500, sBefore + 13500, 0, 3, 15000, 1500], 'claim earnings 실수령 90% (수수료 10% 이미 차감)');
  // 중복 수령 0
  await expectError(callRpc(HR, 'rpc_claim_hero_hire_earnings', [listed.listing_id]), 'EC409', '수령할 고용비가 없습니다');
  eq(Number((await one('select gold from public.profiles where id = $1', [HR])).gold), sBefore + 13500, 'no double claim');
  // 다른 사람 수령 차단 (고용자는 수령 불가)
  await expectError(callRpc(HP, 'rpc_claim_hero_hire_earnings', [listed.listing_id]), 'EC403', '본인의 매물만');

  // RLS: hero_hires 는 고용자 본인/원본 주인만 조회
  const hpSees = await asUser(HP, () => q('select id from public.hero_hires where listing_id = $1', [listed.listing_id]));
  eq(hpSees.length, 2, 'hirer HP sees own 2 hire rows');
  const ownerSees = await asUser(HR, () => q('select id from public.hero_hires where listing_id = $1', [listed.listing_id]));
  eq(ownerSees.length, 3, 'owner sees all 3 hire rows');
  const otherSees = await asUser(HQ, () => q('select id from public.hero_hires where listing_id = $1', [listed.listing_id]));
  eq(otherSees.length, 1, 'hirer HQ sees only own 1 row');
  await expectError(asAnon(() => q('select * from public.hero_hires')), '42501');

  // 만료: 1회 더 고용 후 expires_at 을 과거로 → 고용 차단 + expired 전환 + 미수령 수령 가능
  const h4 = await callRpc(HQ, 'rpc_hire_hero_listing', [listed.listing_id]);
  eq([Number(h4.unclaimed_gold), Number(h4.hire_fee_total)], [4500, 2000], 'hire 4 (after claim): unclaimed 4,500 · 수수료 누적 2,000');
  await q("update public.hero_market_listings set expires_at = now() - interval '1 second' where id = $1", [listed.listing_id]);
  const expErr = await expectError(callRpc(HP, 'rpc_hire_hero_listing', [listed.listing_id]), 'EC409', '만료');
  assert(String(expErr.message).includes('등록 기간이 만료된 매물입니다'), 'expired listing hire blocked');
  eq((await one('select status, unclaimed_gold from public.hero_market_listings where id = $1', [listed.listing_id])).status, 'active', 'RAISE rolls back status flip (still active until cleanup/claim)');
  eq(Number((await one('select unclaimed_gold from public.hero_market_listings where id = $1', [listed.listing_id])).unclaimed_gold), 4500, 'failed hire did not add earnings');
  const sMid = Number((await one('select gold from public.profiles where id = $1', [HR])).gold);
  const c2 = await callRpc(HR, 'rpc_claim_hero_hire_earnings', [listed.listing_id]);
  eq([c2.ok, Number(c2.claimed), Number(c2.gold)], [true, 4500, sMid + 4500], 'claim works after expiry (4,500)');

  // 취소 후에도 보존된 미수령 고용비 수령 가능
  await q("update public.hero_market_listings set status = 'active', expires_at = now() + interval '3 days' where id = $1", [listed.listing_id]);
  const h5 = await callRpc(HP, 'rpc_hire_hero_listing', [listed.listing_id]);
  eq(Number(h5.unclaimed_gold), 4500, 'hire 5 accumulates 4,500 (실수령 90%)');
  const cx = await callRpc(HR, 'rpc_cancel_hero_listing', [listed.listing_id]);
  eq([cx.ok, cx.status, Number(cx.unclaimed_gold), Number(cx.hire_fee_total)], [true, 'cancelled', 4500, 2500], 'cancel keeps unclaimed_gold(실수령) 4,500 · hire_fee_total 2,500');
  await expectError(callRpc(HP, 'rpc_hire_hero_listing', [listed.listing_id]), 'EC409', '기간이 만료되었거나 취소된');
  const sFin = Number((await one('select gold from public.profiles where id = $1', [HR])).gold);
  const c3 = await callRpc(HR, 'rpc_claim_hero_hire_earnings', [listed.listing_id]);
  eq([c3.ok, Number(c3.claimed), Number(c3.gold)], [true, 4500, sFin + 4500], 'claim works after cancel (4,500)');

  // 만료된 기존 매물은 새 등록 시 먼저 expired 정리 후 신규 등록 허용
  await q("update public.hero_market_listings set status = 'active', expires_at = now() - interval '1 hour', unclaimed_gold = 0 where id = $1", [listed.listing_id]);
  const re2 = await callRpc(HR, 'rpc_list_main_hero', [heroSnap, 6000]);
  eq([re2.ok, Number(re2.price)], [true, 6000], 're-list allowed after expiry');
  eq((await one('select status from public.hero_market_listings where id = $1', [listed.listing_id])).status, 'expired', 'old active expired listing cleaned');
  const re2row = await one('select count(*)::int as n from public.hero_market_listings where seller_id = $1 and status = $2', [HR, 'active']);
  eq(re2row.n, 1, 'only 1 active listing');
});

await test('anon 은 메인 캐릭터 거래소 RPC 5종 실행 권한 없음 (42501)', async () => {
  await expectError(asAnon(() => one("select public.rpc_list_main_hero('{}'::jsonb, 1000) as r")), '42501');
  await expectError(asAnon(() => one('select public.rpc_cancel_hero_listing(gen_random_uuid()) as r')), '42501');
  await expectError(asAnon(() => one('select public.rpc_buy_hero_listing(gen_random_uuid()) as r')), '42501');
  await expectError(asAnon(() => one('select public.rpc_hire_hero_listing(gen_random_uuid()) as r')), '42501');
  await expectError(asAnon(() => one('select public.rpc_claim_hero_hire_earnings(gen_random_uuid()) as r')), '42501');
});

/* =====================================================================
   T7. 광고 보상 (service_role 전용 · 일일 상한 · 리플레이 · 희귀 이상 확정)
   ===================================================================== */
console.log('\n[T7] 광고 보상 지급 (rpc_grant_ad_reward)');
const kstToday = (await one("select to_char((now() at time zone 'Asia/Seoul')::date, 'YYYY-MM-DD') as d")).d;

await test('골드 보상 공식(greatest(15000, level*5500 + best_stage*2000)) · reward_date KST', async () => {
  const before = await one('select level, best_stage, gold from public.profiles where id = $1', [B]);
  const expectedGold = Math.max(15000, before.level * 5500 + Math.max(before.best_stage, 0) * 2000);
  const r = await callRpc(null, 'rpc_grant_ad_reward', [B, 'ad_tx_gold_0001', 'gold'], 'service_role');
  eq([r.ok, r.duplicate, r.kind, r.used, r.cap], [true, false, 'gold', 1, 5], 'gold grant');
  eq(Number(r.reward.gold), expectedGold, 'gold formula');
  eq(Number(r.reward.balance), Number(before.gold) + expectedGold, 'balance');
  eq(String(r.reward_date).slice(0, 10), String(kstToday).slice(0, 10), 'reward_date KST');
});

await test('같은 transaction_id 재전송 → duplicate:true · 추가 지급 없음', async () => {
  const before = Number((await one('select gold from public.profiles where id = $1', [B])).gold);
  const r = await callRpc(null, 'rpc_grant_ad_reward', [B, 'ad_tx_gold_0001', 'gold'], 'service_role');
  eq([r.ok, r.duplicate], [true, true], 'duplicate flagged');
  const after = Number((await one('select gold from public.profiles where id = $1', [B])).gold);
  eq(after, before, 'no extra gold on replay');
});

await test('골드 일일 상한 5회 → 6회째 EC429', async () => {
  for (let i = 2; i <= 5; i++) {
    const r = await callRpc(null, 'rpc_grant_ad_reward', [B, 'ad_tx_gold_000' + i, 'gold'], 'service_role');
    eq([r.ok, r.used, r.cap], [true, i, 5], 'gold #' + i);
  }
  await expectError(asService(() => one("select public.rpc_grant_ad_reward($1,'ad_tx_gold_0006','gold') as r", [B])), 'EC429', '모두 사용');
  // 다른 종류는 영향 없음
  const g1 = await callRpc(null, 'rpc_grant_ad_reward', [B, 'ad_tx_gear_0001', 'gear'], 'service_role');
  eq([g1.ok, g1.used, g1.cap], [true, 1, 5], 'gear independent cap');
  const it = g1.reward.item;
  assert(it.grade >= 2 && it.grade <= 5, 'gear grade >= 2, got ' + it.grade);
  eq([it.owner_id, it.source], [B, 'ad'], 'gear owner/source');
  eq(it.stats.bonus.length, g.GRADES[it.grade].lines, 'bonus lines');
});

await test('장비 보상: 희귀(grade>=2) 이상 확정 · source=ad · 스탯 구조 유효', async () => {
  for (let i = 2; i <= 5; i++) {
    const r = await callRpc(null, 'rpc_grant_ad_reward', [B, 'ad_tx_gear_100' + i, 'gear'], 'service_role');
    eq([r.ok, r.used, r.cap], [true, i, 5], 'gear #' + i);
    const it = r.reward.item;
    assert(it.grade >= 2 && it.grade <= 5, 'gear grade >= 2, got ' + it.grade);
    eq([it.owner_id, it.source], [B, 'ad'], 'gear owner/source');
    const st = it.stats;
    eq(st.bonus.length, g.GRADES[it.grade].lines, 'bonus lines');
    for (const b of st.bonus) assert(b.v >= 1 && b.v <= g.GRADES[it.grade].max, 'bonus value range');
    if (it.grade >= 3) assert(st.skill && st.skill.lv === g.GRADES[it.grade].skillLv, 'skill ok');
  }
  await expectError(asService(() => one("select public.rpc_grant_ad_reward($1,'ad_tx_gear_9999','gear') as r", [B])), 'EC429');
});

await test('스탯 보상: 1회/일 → 2회째 EC429 · stat_points +1', async () => {
  const before = await one('select stat_points from public.profiles where id = $1', [B]);
  const r = await callRpc(null, 'rpc_grant_ad_reward', [B, 'ad_tx_stat_0001', 'stat'], 'service_role');
  eq([r.ok, r.reward.stat_points, r.used, r.cap], [true, 1, 1, 1], 'stat grant');
  const after = await one('select stat_points from public.profiles where id = $1', [B]);
  eq(after.stat_points, before.stat_points + 1, 'stat_points incremented');
  await expectError(asService(() => one("select public.rpc_grant_ad_reward($1,'ad_tx_stat_0002','stat') as r", [B])), 'EC429', '모두 사용');
});

await test('가방 30칸 가득 → 장비 광고 보상 EC409 + 원장 미기록(재시도 가능)', async () => {
  const curBag = (await one('select count(*)::int as n from public.items where owner_id = $1 and equipped = false and is_listed = false', [G])).n;
  for (let i = curBag; i < 30; i++) await insertItem(G, 'ring', '은반지', 0, 0);
  const beforeCnt = (await one('select count(*)::int as n from public.ad_rewards where user_id = $1', [G])).n;
  await expectError(asService(() => one("select public.rpc_grant_ad_reward($1,'ad_tx_gear_full1','gear') as r", [G])), 'EC409', '가방이 가득');
  const afterCnt = (await one('select count(*)::int as n from public.ad_rewards where user_id = $1', [G])).n;
  eq(afterCnt, beforeCnt, 'no ledger row when bag full');
  const bagCnt = (await one('select count(*)::int as n from public.items where owner_id = $1', [G])).n;
  eq(bagCnt, 30, 'no item inserted');
});

await test('가방 30칸 가득 상태의 전투 드랍은 버려지고 보상은 정상 지급', async () => {
  const s = await callRpc(G, 'rpc_start_battle', [0]);
  await backdate(s.session_id, 30);
  const r = await callRpc(G, 'rpc_claim_stage_reward', [s.session_id, true, expectedRecCp[0]]);
  eq([r.ok, r.win, r.drops.length], [true, true, 0], 'full bag → drops skipped');
  const bagCnt = (await one('select count(*)::int as n from public.items where owner_id = $1', [G])).n;
  eq(bagCnt, 30, 'bag stayed at 30');
});

await test('존재하지 않는 유저 · 잘못된 kind/tx → EC404/EC400', async () => {
  await expectError(asService(() => one("select public.rpc_grant_ad_reward(gen_random_uuid(),'ad_tx_ghost_01','gold') as r")), 'EC404');
  await expectError(asService(() => one("select public.rpc_grant_ad_reward($1,'ad_tx_bad_kind1','gems') as r", [B])), 'EC400');
  await expectError(asService(() => one("select public.rpc_grant_ad_reward($1,'short','gold') as r", [B])), 'EC400');
});

await test('클라이언트(authenticated)는 광고 지급 RPC 직접 호출 불가 (42501)', async () => {
  await expectError(asUser(B, () => one("select public.rpc_grant_ad_reward($1,'ad_tx_hack_0001','gold') as r", [B])), '42501');
  await expectError(asAnon(() => one("select public.rpc_grant_ad_reward($1,'ad_tx_hack_0002','gold') as r", [B])), '42501');
});

await test('ad_rewards RLS: 본인 원장만 조회', async () => {
  const bRows = await asUser(B, () => q('select user_id from public.ad_rewards'));
  assert(bRows.length >= 10 && bRows.every((r: any) => r.user_id === B), 'B only sees own rows');
  const aRows = await asUser(A, () => q('select id from public.ad_rewards'));
  eq(aRows.length, 0, 'A sees none');
});

/* =====================================================================
   T8. 락 순서 · 데드락 방지 정적 확인 (함수 본문 내 FOR UPDATE 순서)
   ===================================================================== */
console.log('\n[T8] 락 순서 · 원자성 정적 점검');
await test('rpc_buy_listing: listing → item → profiles 순서, profiles 는 id 오름차순 락', async () => {
  const src: string = (await one("select prosrc from pg_proc where proname = 'rpc_buy_listing'")).prosrc;
  const iListing = src.indexOf('from public.market_listings where id = p_listing_id for update');
  const iItem = src.indexOf('from public.items where id = v_listing.item_id for update');
  const iProf1 = src.indexOf('from public.profiles where id = v_uid for update');
  const iProf2 = src.indexOf('from public.profiles where id = v_listing.seller_id for update');
  assert(iListing > 0 && iItem > iListing && iProf1 > iItem && iProf2 > iItem, 'lock order listing → item → profiles');
  assert(src.includes('if v_uid < v_listing.seller_id then'), 'deterministic ascending profile lock');
  assert(src.includes('if v_listing.seller_id = v_uid then'), 'own listing blocked');
});
await test('rpc_claim_stage_reward / rpc_enhance_item / rpc_list_item 모두 FOR UPDATE 사용', async () => {
  const claim: string = (await one("select prosrc from pg_proc where proname = 'rpc_claim_stage_reward'")).prosrc;
  const enh: string = (await one("select prosrc from pg_proc where proname = 'rpc_enhance_item'")).prosrc;
  const list: string = (await one("select prosrc from pg_proc where proname = 'rpc_list_item'")).prosrc;
  assert(/from public\.battle_sessions where id = p_session_id for update/i.test(claim), 'claim session lock');
  assert(/from public\.profiles where id = v_uid for update/i.test(claim), 'claim profile lock');
  assert(/from public\.items where id = p_item_id for update/i.test(enh), 'enhance item lock');
  assert(/from public\.profiles where id = v_uid for update/i.test(enh), 'enhance profile lock');
  assert(/from public\.items where id = p_item_id for update/i.test(list), 'list item lock');
  assert(/from public\.profiles where id = v_uid for update/i.test(list), 'list profile lock');
  assert(claim.includes("'SPEED_HACK'") && claim.includes("'STAGE_LOCKED'") && claim.includes("'DUPLICATE_CLAIM'"), 'cheat hooks');
});
await test('rpc_buy_hero_listing: hero_market_listings → profiles(id 오름차순) 락 순서', async () => {
  const src: string = (await one("select prosrc from pg_proc where proname = 'rpc_buy_hero_listing'")).prosrc;
  const iListing = src.indexOf('from public.hero_market_listings where id = p_listing_id for update');
  const iProf1 = src.indexOf('from public.profiles where id = v_uid for update');
  const iProf2 = src.indexOf('from public.profiles where id = v_listing.seller_id for update');
  assert(iListing > 0 && iProf1 > iListing && iProf2 > iListing, 'lock order hero listing → profiles');
  assert(src.includes('if v_uid < v_listing.seller_id then'), 'deterministic ascending profile lock');
  assert(src.includes('if v_listing.seller_id = v_uid then'), 'own listing blocked');
});
await test('메인 캐릭터 거래소 RPC 3종: SECURITY DEFINER · MAIN_HERO_ONLY · 등록 수수료 min 50', async () => {
  const listHero: string = (await one("select prosrc from pg_proc where proname = 'rpc_list_main_hero'")).prosrc;
  const cancelHero: string = (await one("select prosrc from pg_proc where proname = 'rpc_cancel_hero_listing'")).prosrc;
  const buyHero: string = (await one("select prosrc from pg_proc where proname = 'rpc_buy_hero_listing'")).prosrc;
  const hireHero: string = (await one("select prosrc from pg_proc where proname = 'rpc_hire_hero_listing'")).prosrc;
  const claimHero: string = (await one("select prosrc from pg_proc where proname = 'rpc_claim_hero_hire_earnings'")).prosrc;
  assert(listHero.includes('MAIN_HERO_ONLY') && listHero.includes('_eclipse_list_fee('), 'list main hero rules');
  assert(/from public\.profiles where id = v_uid for update/i.test(listHero), 'hero list profile lock');
  assert(/from public\.hero_market_listings where id = p_listing_id for update/i.test(cancelHero), 'hero cancel lock');
  assert(/from public\.hero_market_listings where id = p_listing_id for update/i.test(buyHero), 'hero buy lock');
  assert(hireHero.includes('unclaimed_gold = unclaimed_gold + v_net') && hireHero.includes('hire_count = hire_count + 1') && hireHero.includes('total_earned = total_earned + v_listing.price') && hireHero.includes('hire_fee_total = hire_fee_total + v_fee'), 'hire accumulates earnings (10% fee / 90% net), stays active');
  assert(hireHero.includes("floor(v_listing.price * 0.10)::bigint") && hireHero.includes("interval '24 hours'") && hireHero.includes("'hire_fee', v_fee, 'owner_net', v_net"), 'hire: 10% fee floor + 24h duration + ledger breakdown');
  assert(!/set status\s*=\s*'sold'/.test(hireHero), 'hire never marks sold');
  const iHireListing = hireHero.indexOf('from public.hero_market_listings where id = p_listing_id for update');
  const iHireProf = hireHero.indexOf('from public.profiles where id = v_uid for update');
  assert(iHireListing > 0 && iHireProf > iHireListing && hireHero.includes('if v_uid < v_listing.seller_id then'), 'hire lock order listing → profiles asc');
  assert(claimHero.includes('unclaimed_gold = 0') && /from public\.hero_market_listings where id = p_listing_id for update/i.test(claimHero) && /from public\.profiles where id = v_uid for update/i.test(claimHero), 'claim zeroes unclaimed with locks');
  const itemList: string = (await one("select prosrc from pg_proc where proname = 'rpc_list_item'")).prosrc;
  assert(itemList.includes('HERO_GRADE_REQUIRED'), 'item list grade gate');
});

/* =====================================================================
   T9. [2026-12-29] 003 — 결투장(PvP) · 무한의 탑(50층) · 쫄따구 · 광폭화
   ===================================================================== */
console.log('\n[T9] 003 — 결투장 · 무한의 탑 · 광폭화');
await test('003: pvp_rankings / pvp_matches / tower_progress 테이블 · RLS · authenticated SELECT 만', async () => {
  const rel = await q(`select relname, relrowsecurity from pg_class where relnamespace = 'public'::regnamespace and relname in ('pvp_rankings','pvp_matches','tower_progress') order by relname`);
  eq(rel.map((r: any) => [r.relname, r.relrowsecurity]), [['pvp_matches', true], ['pvp_rankings', true], ['tower_progress', true]], 'tables + RLS enabled');
  const pols = await q(`select tablename, policyname from pg_policies where tablename in ('pvp_rankings','pvp_matches','tower_progress') order by tablename`);
  eq(pols.map((r: any) => r.policyname), ['pvp_matches_select_own', 'pvp_rankings_select_own', 'tower_progress_select_own'], 'own-row SELECT policies only');
  for (const t of ['pvp_rankings', 'pvp_matches', 'tower_progress']) {
    const p = await one(`select has_table_privilege('authenticated', 'public.${t}', 'SELECT') as sel,
                                has_table_privilege('authenticated', 'public.${t}', 'INSERT') as ins,
                                has_table_privilege('authenticated', 'public.${t}', 'UPDATE') as upd,
                                has_table_privilege('authenticated', 'public.${t}', 'DELETE') as del,
                                has_table_privilege('anon', 'public.${t}', 'SELECT') as anon`);
    eq([p.sel, p.ins, p.upd, p.del, p.anon], [true, false, false, false, false], t + ' privileges (SELECT only for authenticated)');
  }
});
await test('003: 상수 동기화 — data.js PVP · 무한의 탑 · 광폭화 · 쫄따구 값과 1:1', async () => {
  const c: Record<string, string> = {};
  for (const r of await q(`select key, value from public.game_constants where key like 'pvp_%' or key like 'tower_%' or key like 'enrage_%' or key like 'boss_minion_%' or key like 'gem_%' or key like 'daily_%' or key in ('stage_first_clear_gems','boss_first_clear_gems')`)) c[r.key] = r.value;
  eq(Number(c['pvp_daily_challenges']), g.PVP_DAILY_CHALLENGES, 'pvp_daily_challenges');
  eq(Number(c['pvp_ladder_size']), g.PVP_LADDER_SIZE, 'pvp_ladder_size');
  eq(Number(c['pvp_max_rank']), g.PVP_MAX_RANK, 'pvp_max_rank');
  eq(Number(c['pvp_challenge_range']), g.PVP_CHALLENGE_RANGE, 'pvp_challenge_range');
  eq(Number(c['pvp_base_rating']), g.PVP_BASE_RATING, 'pvp_base_rating');
  eq(Number(c['pvp_win_base']), g.PVP_WIN_BASE, 'pvp_win_base');
  eq(Number(c['pvp_win_min']), g.PVP_WIN_MIN, 'pvp_win_min');
  eq(Number(c['pvp_win_max']), g.PVP_WIN_MAX, 'pvp_win_max');
  eq(Number(c['pvp_lose_penalty']), g.PVP_LOSE_PENALTY, 'pvp_lose_penalty');
  eq(JSON.parse(c['pvp_weekly_rewards']), g.PVP_WEEKLY_REWARDS, 'pvp_weekly_rewards 7 tiers');
  eq(JSON.parse(c['pvp_weekly_rewards'])[0].gold, 100000000, '1위 1억 G');
  eq(Number(c['tower_max_floor']), g.TOWER_MAX_FLOOR, 'tower_max_floor');
  eq(Number(c['tower_boss_every']), g.TOWER_BOSS_EVERY, 'tower_boss_every');
  eq(Number(c['tower_trait_step']), g.TOWER_TRAIT_STEP, 'tower_trait_step');
  eq(Number(c['tower_trait_max']), g.TOWER_TRAIT_MAX, 'tower_trait_max');
  eq(JSON.parse(c['tower_elite_floors']), g.TOWER_ELITE_FLOORS, 'tower_elite_floors [9,19,29,39,49]');
  eq(Number(c['tower_elite_every']), g.TOWER_ELITE_EVERY, 'tower_elite_every 9');
  eq(Number(c['tower_elite_grade']), g.TOWER_ELITE_GRADE, 'tower_elite_grade 3 (영웅 확정)');
  eq(Number(c['tower_gold_mul']), g.TOWER_GOLD_MUL, 'tower_gold_mul 5');
  eq(c['pvp_launch_date_kst'], g.PVP_LAUNCH_DATE_KST, 'pvp_launch_date_kst');
  eq(c['pvp_open_at_kst'], g.PVP_OPEN_AT_KST, 'pvp_open_at_kst 2027-01-04T00:00:00+09:00');
  eq(JSON.parse(c['tower_floor_cells']), g.TOWER_FLOOR_CELLS, 'tower_floor_cells 50');
  eq(Number(c['enrage_2x_sec']), g.ENRAGE_2X_SEC, 'enrage_2x_sec');
  eq(Number(c['enrage_4x_sec']), g.ENRAGE_4X_SEC, 'enrage_4x_sec');
  eq(Number(c['enrage_2x_mult']), g.ENRAGE_2X_MULT, 'enrage_2x_mult');
  eq(Number(c['enrage_4x_mult']), g.ENRAGE_4X_MULT, 'enrage_4x_mult');
  eq(Number(c['boss_minion_hp_ratio']), g.BOSS_MINION_HP_RATIO, 'boss_minion_hp_ratio');
  eq(Number(c['boss_minion_atk_ratio']), g.BOSS_MINION_ATK_RATIO, 'boss_minion_atk_ratio');
  // 2026-12-29 다이아 경제 빌드 상수 1:1 동기화
  eq(Number(c['tower_daily_free']), g.TOWER_DAILY_FREE, 'tower_daily_free 3');
  eq(Number(c['tower_extra_entry_gold']), g.TOWER_EXTRA_ENTRY_GOLD, 'tower_extra_entry_gold 1000000');
  eq(JSON.parse(c['tower_floor_gems']), g.TOWER_FLOOR_GEMS, 'tower_floor_gems [10,15,20,25,30]');
  eq(Number(c['gem_stat_cost']), g.GEM_STAT_COST, 'gem_stat_cost 200');
  eq(Number(c['gem_trait_cost']), g.GEM_TRAIT_COST, 'gem_trait_cost 300');
  eq(Number(c['daily_mission_gold']), g.DAILY_MISSIONS[0].gold, 'daily_mission_gold 4000');
  eq(g.DAILY_MISSIONS.every((m: any) => m.gold === 4000 && m.gems === 0), true, 'daily missions gold only 4,000 each');
  eq(Number(c['daily_bonus_gold']), g.DAILY_BONUS_REWARD.gold, 'daily_bonus_gold 20000');
  eq(Number(c['daily_bonus_gems']), g.DAILY_BONUS_REWARD.gems, 'daily_bonus_gems 50');
  eq(Number(c['stage_first_clear_gems']), g.STAGE_FIRST_CLEAR_GEMS, 'stage_first_clear_gems 5');
  eq(Number(c['boss_first_clear_gems']), g.BOSS_FIRST_CLEAR_GEMS, 'boss_first_clear_gems 50');
  // 주간 보상 헬퍼가 7단계 경계값과 일치
  const wk = (await one('select public._eclipse_kst_week_key() as w')).w;
  eq(wk, (() => { const d = new Date(Date.now() + 9 * 3600 * 1000); const dow = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - dow); return d.toISOString().slice(0, 10); })(), 'KST 월요일 주간 키');
  const golds = await q(`select r, public._eclipse_pvp_weekly_gold(r) as g from unnest(array[1,2,3,4,10,11,30,31,100,101,250]) as r`);
  eq(golds.map((x: any) => Number(x.g)), [100000000, 60000000, 40000000, 20000000, 20000000, 8000000, 8000000, 3000000, 3000000, 500000, 500000], '보상 경계값 헬퍼');
});
await test('003: rpc_pvp_record_match — 도전 5회 제한(EC429) · 승리 순위 교환 · 패배 -8·순위 유지 · 델타 클램프 · 일일 리셋 · 주간 롤오버', async () => {
  const P = await mkUser('pvp1@test.dev');
  const r1 = await callRpc(P, 'rpc_pvp_record_match', ['붉은마도사', 81, true, 36, 81]);
  eq([r1.ok, r1.rank, r1.rating, r1.rating_delta, r1.daily_used, r1.daily_remaining, r1.weekly_gold, r1.wins], [true, 81, 1036, 36, 1, 4, 3000000, 1], 'win: 101→81 · +36 · 남은 4회 · 81위 보상 300만');
  const r2 = await callRpc(P, 'rpc_pvp_record_match', ['서리지휘관', 90, false, -8, 1]);
  eq([r2.rank, r2.rating, r2.rating_delta, r2.losses, r2.daily_used], [81, 1028, -8, 1, 2], 'loss: 순위 유지(요청 1 무시) · 레이팅 -8');
  await callRpc(P, 'rpc_pvp_record_match', ['x', 81, true, 24, 81]);
  await callRpc(P, 'rpc_pvp_record_match', ['x', 81, true, 24, 81]);
  const r5 = await callRpc(P, 'rpc_pvp_record_match', ['x', 81, true, 24, 75]);
  eq([r5.daily_used, r5.daily_remaining, r5.rank], [5, 0, 75], '5회째 · 남은 0회');
  await expectError(callRpc(P, 'rpc_pvp_record_match', ['x', 81, true, 24, 75]), 'EC429', '오늘의 도전 횟수');
  const rows = await q('select victory, rating_delta, rank_before, rank_after from public.pvp_matches where user_id = $1 order by id', [P]);
  eq(rows.length, 5, 'pvp_matches 원장 5행');
  eq(rows[0], { victory: true, rating_delta: 36, rank_before: 101, rank_after: 81 }, '원장 1행 내용');
  eq(rows[1], { victory: false, rating_delta: -8, rank_before: 81, rank_after: 81 }, '원장 2행(패배) 내용');
  // 델타 클램프: 승리 +999 → +60, 패배 -999 → -8
  await q("update public.pvp_rankings set daily_used = 0 where user_id = $1", [P]);
  const r6 = await callRpc(P, 'rpc_pvp_record_match', ['y', 50, true, 999, 50]);
  eq([r6.rating_delta, r6.rank], [60, 50], '승리 델타 60 클램프');
  const r7 = await callRpc(P, 'rpc_pvp_record_match', ['y', 50, false, -999, 1]);
  eq([r7.rating_delta, r7.rank], [-8, 50], '패배 델타 -8 클램프 · 순위 유지');
  // 일일 리셋 (KST 날짜 변경)
  await q("update public.pvp_rankings set daily_date = '2000-01-01', daily_used = 5 where user_id = $1", [P]);
  const r8 = await callRpc(P, 'rpc_pvp_record_match', ['z', 50, true, 24, 50]);
  eq([r8.daily_used, r8.daily_remaining], [1, 4], '날짜가 바뀌면 도전 횟수 리셋');
  // 주간 롤오버 → 지난 주 순위로 정산 대기
  await q("update public.pvp_rankings set week_key = '2026-12-07', rank = 37, last_settled_week = '2026-11-30' where user_id = $1", [P]);
  const wk = (await one('select public._eclipse_kst_week_key() as w')).w;
  const r9 = await callRpc(P, 'rpc_pvp_record_match', ['z', 40, true, 24, 40]);
  eq(r9.week_key, wk, '새 주간 키');
  const row = await one('select week_key, pending_week, pending_rank, pending_gold, rank from public.pvp_rankings where user_id = $1', [P]);
  eq([row.week_key, row.pending_week, row.pending_rank, Number(row.pending_gold), row.rank], [wk, '2026-12-07', 37, 3000000, 40], '지난 주 37위 → 3,000,000 G 정산 대기 · 새 주 시작');
});
await test('003: rpc_pvp_claim_weekly — 1등 1억 G 입금 · 중복 수령 차단(EC409)', async () => {
  const P = await mkUser('pvp2@test.dev');
  await expectError(callRpc(P, 'rpc_pvp_claim_weekly', []), 'EC409', '수령할 주간 정산 보상이 없습니다');
  await q("insert into public.pvp_rankings (user_id, week_key, daily_date, rank, pending_week, pending_rank, pending_gold) values ($1, '2026-12-28', '2026-12-29', 1, '2026-12-21', 1, 100000000)", [P]);
  const g0 = Number((await one('select gold from public.profiles where id = $1', [P])).gold);
  const r = await callRpc(P, 'rpc_pvp_claim_weekly', []);
  eq([r.ok, Number(r.gold), r.rank, r.week, Number(r.gold_after)], [true, 100000000, 1, '2026-12-21', g0 + 100000000], '1등 1억 G 수령');
  const g1 = Number((await one('select gold from public.profiles where id = $1', [P])).gold);
  eq(g1, g0 + 100000000, 'profiles.gold +100,000,000');
  const row = await one('select pending_week, pending_rank, pending_gold, last_settled_week, claimed_weeks from public.pvp_rankings where user_id = $1', [P]);
  eq([row.pending_week, row.pending_rank, Number(row.pending_gold), row.last_settled_week, row.claimed_weeks['2026-12-21']], [null, null, 0, '2026-12-21', 100000000], 'pending 해제 · claimedWeeks 기록');
  await expectError(callRpc(P, 'rpc_pvp_claim_weekly', []), 'EC409');
  // 같은 주간 키를 다시 pending 으로 되돌려도 claimed_weeks 로 차단
  await q("update public.pvp_rankings set pending_week = '2026-12-21', pending_rank = 1, pending_gold = 100000000 where user_id = $1", [P]);
  await expectError(callRpc(P, 'rpc_pvp_claim_weekly', []), 'EC409', '이미 수령한');
  const g2 = Number((await one('select gold from public.profiles where id = $1', [P])).gold);
  eq(g2, g1, '중복 수령 시 골드 불변');
});
await test('003: rpc_tower_claim_floor — 순차 해금 · 10층마다 특성 +1 P (최대 5) · 재도전 trait_gain 0 · 1..50 검증 · trait cap CHECK', async () => {
  const T = await mkUser('tower1@test.dev');
  await expectError(callRpc(T, 'rpc_tower_claim_floor', [0]), 'EC400');
  await expectError(callRpc(T, 'rpc_tower_claim_floor', [51]), 'EC400');
  await expectError(callRpc(T, 'rpc_tower_claim_floor', [2]), 'EC409', '이전 층을 먼저');
  const a1 = await callRpc(T, 'rpc_tower_claim_floor', [1]);
  eq([a1.first, a1.trait_gain, a1.trait_claimed, a1.max_floor], [true, 0, 0, 1], '1F 최초 클리어 · 특성 0');
  for (let f = 2; f <= 9; f++) await callRpc(T, 'rpc_tower_claim_floor', [f]);
  const a10 = await callRpc(T, 'rpc_tower_claim_floor', [10]);
  eq([a10.first, a10.trait_gain, a10.trait_claimed, a10.max_floor], [true, 1, 1, 10], '10F 보스 → 특성 +1 P');
  const a1b = await callRpc(T, 'rpc_tower_claim_floor', [1]);
  eq([a1b.first, a1b.trait_gain, a1b.trait_claimed, a1b.max_floor], [false, 0, 1, 10], '1F 재도전 → 지급 없음');
  const a10b = await callRpc(T, 'rpc_tower_claim_floor', [10]);
  eq([a10b.first, a10b.trait_gain, a10b.trait_claimed], [false, 0, 1], '10F 재클리어 → 중복 지급 없음');
  const a11 = await callRpc(T, 'rpc_tower_claim_floor', [11]);
  eq([a11.first, a11.trait_gain, a11.trait_claimed], [true, 0, 1], '11F 는 10층 단위 아님 → +0 P');
  for (let f = 12; f <= 50; f++) await callRpc(T, 'rpc_tower_claim_floor', [f]);
  const row = await one('select max_floor, trait_claimed, clears, first_clears from public.tower_progress where user_id = $1', [T]);
  eq([Number(row.max_floor), Number(row.trait_claimed), row.first_clears.length, Number(row.clears)], [50, 5, 50, 52], '50F 완등 · 특성 5 P 상한 · 최초 클리어 50개 · 도전 52회 (1F·10F 재도전 포함)');
  const a50b = await callRpc(T, 'rpc_tower_claim_floor', [50]);
  eq([a50b.first, a50b.trait_gain, a50b.trait_claimed], [false, 0, 5], '50F 반복 → 추가 없음 · 5 P 유지');
  await expectError(q('update public.tower_progress set trait_claimed = 5, max_floor = 10 where user_id = $1', [T]), '23514');
});
await test('003: RLS — 결투장·탑 기록은 본인만 조회 · 직접 쓰기 42501 · anon 실행 불가', async () => {
  const p1 = await mkUser('pvp3@test.dev');
  const p2 = await mkUser('pvp3b@test.dev');
  await callRpc(p1, 'rpc_pvp_record_match', ['상대', 81, true, 24, 81]);
  await callRpc(p1, 'rpc_tower_claim_floor', [1]);
  const seen2 = await asUser(p2, () => q('select user_id from public.pvp_rankings where user_id = $1', [p1]));
  eq(seen2.length, 0, '타인의 pvp_rankings 조회 불가');
  const t2 = await asUser(p2, () => q('select user_id from public.tower_progress where user_id = $1', [p1]));
  eq(t2.length, 0, '타인의 tower_progress 조회 불가');
  const m2 = await asUser(p2, () => q('select id from public.pvp_matches where user_id = $1', [p1]));
  eq(m2.length, 0, '타인의 pvp_matches 조회 불가');
  const seen1 = await asUser(p1, () => q('select user_id from public.pvp_rankings'));
  eq(seen1.map((r: any) => r.user_id), [p1], '본인 행만 보임');
  await expectError(asUser(p1, () => q("insert into public.pvp_matches (user_id, week_key, opponent_name, opponent_rank, victory, rank_before, rank_after) values ($1,'2026-12-28','x',1,true,101,1)", [p1])), '42501');
  await expectError(asUser(p1, () => q('update public.pvp_rankings set rank = 1 where user_id = $1', [p1])), '42501');
  await expectError(asUser(p1, () => q('delete from public.tower_progress where user_id = $1', [p1])), '42501');
  await expectError(asAnon(() => one('select public.rpc_pvp_claim_weekly() as r')), '42501');
  await expectError(asAnon(() => one('select public.rpc_tower_claim_floor(1) as r')), '42501');
  await expectError(asAnon(() => one("select public.rpc_pvp_record_match('x', 1, true, 10, 1) as r")), '42501');
  await q("select set_config('request.jwt.claims', '{}', false)");
  await db.exec('set role authenticated');
  try {
    await expectError(one('select public.rpc_pvp_claim_weekly() as r'), 'EC401');
    await expectError(one('select public.rpc_tower_claim_floor(1) as r'), 'EC401');
  } finally {
    await db.exec('reset role');
  }
});

/* =====================================================================
   T10. 004 우편함 — mail_inbox · mail_claims · rpc_claim_mail · admin_send_mail_*
   ===================================================================== */
console.log('\n[T10] 004 우편함 — 전 유저 공지·보상 · 중복/만료/가방 만석 차단 · service_role 전용 발송');
await test('004: admin_send_mail_all / admin_send_mail_user → mail_inbox 저장 · 인자 검증 EC400 · 대상 확인 EC404', async () => {
  const u1 = await mkUser('mail1@test.dev');
  const rFull = await callRpc(null, 'admin_send_mail_all', ['점검 보상', '전 유저 다이아 30', 30, 0, null, null], 'service_role');
  eq(rFull.ok, true, 'send all ok');
  const gearItem = { slot: 'weapon', type: '장검', grade: 3, enh: 3, ilvl: 8 };
  const rGear = await callRpc(null, 'admin_send_mail_all', ['장비 지원', '영웅 무기 1개', 0, 0, gearItem, 7], 'service_role');
  eq(rGear.ok, true, 'send all gear ok');
  const rOne = await callRpc(null, 'admin_send_mail_user', [u1, '개인 보상', '골드 20,000', 5, 20000, null, 30], 'service_role');
  eq(rOne.ok, true, 'send user ok');
  const rows = await q("select id, user_id, kind, title, body, gems, gold, item_json, expires_at, created_at from public.mail_inbox where title in ('점검 보상','장비 지원','개인 보상')");
  eq(rows.length, 3, '3 mails inserted');
  const mFull = rows.find((r: any) => r.title === '점검 보상');
  const mGear = rows.find((r: any) => r.title === '장비 지원');
  const mOne = rows.find((r: any) => r.title === '개인 보상');
  eq([mFull.user_id, mFull.kind, mFull.gems, Number(mFull.gold), mFull.item_json, mFull.expires_at], [null, 'notice', 30, 0, null, null], '전체 공지: user_id null · kind notice · gems 30 · 기한 없음');
  eq([mGear.user_id, mGear.kind, !!mGear.item_json, mGear.item_json.slot, mGear.item_json.grade], [null, 'gear', true, 'weapon', 3], '장비 전체 공지: kind gear · item_json 저장');
  const days = (new Date(mGear.expires_at).getTime() - Date.now()) / 86400000;
  assert(days > 6.8 && days < 7.2, 'expires_at = now() + 7일 (got ' + days.toFixed(2) + '일)');
  eq([mOne.user_id, mOne.kind, mOne.gems, Number(mOne.gold)], [u1, 'notice', 5, 20000], '개인 우편: user_id = 대상 · gems 5 · gold 20,000');
  const days30 = (new Date(mOne.expires_at).getTime() - Date.now()) / 86400000;
  assert(days30 > 29.8 && days30 < 30.2, 'expires_at = now() + 30일');

  await expectError(callRpc(null, 'admin_send_mail_all', ['   ', '', 0, 0, null, null], 'service_role'), 'EC400', '제목');
  await expectError(callRpc(null, 'admin_send_mail_all', ['음수', '', -1, 0, null, null], 'service_role'), 'EC400', '다이아');
  await expectError(callRpc(null, 'admin_send_mail_all', ['기간', '', 0, 0, null, 0], 'service_role'), 'EC400', '만료');
  await expectError(callRpc(null, 'admin_send_mail_all', ['기간2', '', 0, 0, null, 366], 'service_role'), 'EC400', '만료');
  await expectError(callRpc(null, 'admin_send_mail_all', ['장비형식', '', 0, 0, '[]' as any, null], 'service_role'), 'EC400', '오브젝트');
  await expectError(callRpc(null, 'admin_send_mail_user', ['00000000-0000-0000-0000-000000000000', '없는 유저', '', 0, 0, null, null], 'service_role'), 'EC404', '프로필');
});

await test('004: service_role 전용 발송 — authenticated · anon 은 admin_send_mail_* 실행 불가(42501)', async () => {
  const u = await mkUser('mail2@test.dev');
  await expectError(callRpc(u, 'admin_send_mail_all', ['권한 탈취', '', 100, 0, null, null], 'authenticated'), '42501');
  await expectError(callRpc(u, 'admin_send_mail_user', [u, '권한 탈취', '', 100, 0, null, null], 'authenticated'), '42501');
  await expectError(asAnon(() => one("select public.admin_send_mail_all('익명', '', 10, 0, null, null) as r")), '42501');
  await expectError(asAnon(() => one("select public.admin_send_mail_all('익명', '', 10, 0, null, null) as r")), '42501');
  const cnt = await one("select count(*)::int as n from public.mail_inbox where title = '권한 탈취'");
  eq(Number(cnt.n), 0, 'authenticated 발송 시도는 아무 행도 만들지 못한다');
});

await test('004: RLS — 전체 공지(user_id null) + 본인 전용만 SELECT · 타인 전용 우편/수령 기록 비노출 · 직접 쓰기 42501', async () => {
  const a = await mkUser('mail3a@test.dev');
  const b = await mkUser('mail3b@test.dev');
  const pa = await callRpc(null, 'admin_send_mail_user', [a, 'A 전용', '', 1, 0, null, null], 'service_role');
  const pb = await callRpc(null, 'admin_send_mail_user', [b, 'B 전용', '', 2, 0, null, null], 'service_role');
  const seenA = await asUser(a, () => q('select id, user_id, title from public.mail_inbox'));
  const seenB = await asUser(b, () => q('select id, user_id, title from public.mail_inbox'));
  assert(seenA.some((r: any) => r.id === pa.mail_id), 'A 는 본인 전용 우편을 본다');
  assert(!seenA.some((r: any) => r.id === pb.mail_id), 'A 는 B 전용 우편을 보지 못한다');
  assert(seenB.some((r: any) => r.id === pb.mail_id), 'B 는 본인 전용 우편을 본다');
  assert(!seenB.some((r: any) => r.id === pa.mail_id), 'B 는 A 전용 우편을 보지 못한다');
  assert([...seenA, ...seenB].every((r: any) => r.user_id === null || r.user_id === a || r.user_id === b), '전체 공지(user_id null)는 누구나 보인다');
  assert(seenB.every((r: any) => r.user_id === null || r.user_id === b), 'B 가 보는 우편은 전체 공지 또는 본인 전용뿐');
  // 타인 전용 우편은 RPC 로도 수령 불가 (EC404)
  await expectError(callRpc(a, 'rpc_claim_mail', [pb.mail_id]), 'EC404', '우편을 찾을 수 없습니다');
  // 수령 기록 RLS
  await callRpc(a, 'rpc_claim_mail', [pa.mail_id]);
  const cA = await asUser(a, () => q('select mail_id, user_id from public.mail_claims'));
  const cB = await asUser(b, () => q('select mail_id, user_id from public.mail_claims'));
  eq(cA.length, 1, 'A 는 본인 수령 기록 1건');
  eq(cB.length, 0, 'B 는 A 의 수령 기록을 보지 못한다');
  // 직접 쓰기 차단
  await expectError(asUser(a, () => q("insert into public.mail_inbox (title, gems) values ('직접쓰기', 999)")), '42501');
  await expectError(asUser(a, () => q('update public.mail_inbox set gems = 999 where id = $1', [pa.mail_id])), '42501');
  await expectError(asUser(a, () => q('delete from public.mail_claims where user_id = $1', [a])), '42501');
  await expectError(asUser(a, () => q("insert into public.mail_claims (mail_id, user_id) values ($1, $2)", [pb.mail_id, a])), '42501');
  await expectError(asAnon(() => q('select id from public.mail_inbox')), '42501');
  await expectError(asAnon(() => one('select public.rpc_claim_mail($1) as r', [pa.mail_id])), '42501');
  // 로그인 정보 없음 → EC401
  await q("select set_config('request.jwt.claims', '{}', false)");
  await db.exec('set role authenticated');
  try {
    await expectError(one('select public.rpc_claim_mail($1) as r', [pa.mail_id]), 'EC401', '로그인이 필요합니다');
  } finally {
    await db.exec('reset role');
  }
});

await test('004: rpc_claim_mail — 다이아·골드 입금 · 중복 수령 차단(EC409) · 원장 1행 · 프로필 없음 EC404', async () => {
  const u = await mkUser('mail4@test.dev');
  await callRpc(u, 'rpc_set_nickname', ['우편테스터']);
  const before = await one('select gold, gems from public.profiles where id = $1', [u]);
  const m = await callRpc(null, 'admin_send_mail_all', ['보상', '', 25, 10000, null, null], 'service_role');
  const r1 = await callRpc(u, 'rpc_claim_mail', [m.mail_id]);
  eq([r1.ok, r1.mail_id, r1.gems, Number(r1.gold), r1.item_id], [true, m.mail_id, 25, 10000, null], 'claim 반환값');
  const after = await one('select gold, gems from public.profiles where id = $1', [u]);
  eq([Number(after.gold) - Number(before.gold), Number(after.gems) - Number(before.gems)], [10000, 25], '골드/다이아 입금');
  const claims = await q('select mail_id, user_id from public.mail_claims where mail_id = $1', [m.mail_id]);
  eq(claims.length, 1, 'mail_claims 1행');
  // 중복 수령 차단 — 금액 변화 없음
  await expectError(callRpc(u, 'rpc_claim_mail', [m.mail_id]), 'EC409', '이미 수령한 우편입니다');
  const after2 = await one('select gold, gems from public.profiles where id = $1', [u]);
  eq([Number(after2.gold), Number(after2.gems)], [Number(after.gold), Number(after.gems)], '중복 수령 시 골드/다이아 변화 없음');
  // 없는 우편
  await expectError(callRpc(u, 'rpc_claim_mail', ['11111111-1111-1111-1111-111111111111']), 'EC404', '우편을 찾을 수 없습니다');
});

await test('004: 만료된 우편은 수령 불가(EC409 만료된 우편입니다) — 수령 기록/보상 없음', async () => {
  const u = await mkUser('mail5@test.dev');
  const m = await callRpc(null, 'admin_send_mail_all', ['만료 테스트', '', 50, 0, null, 1], 'service_role');
  await q("update public.mail_inbox set expires_at = now() - interval '1 second' where id = $1", [m.mail_id]);
  const g0 = await one('select gems from public.profiles where id = $1', [u]);
  await expectError(callRpc(u, 'rpc_claim_mail', [m.mail_id]), 'EC409', '만료된 우편입니다');
  const g1 = await one('select gems from public.profiles where id = $1', [u]);
  eq(Number(g1.gems), Number(g0.gems), '만료 우편은 다이아를 지급하지 않는다');
  const cl = await q('select 1 from public.mail_claims where mail_id = $1 and user_id = $2', [m.mail_id, u]);
  eq(cl.length, 0, '만료 우편은 수령 기록을 남기지 않는다');
});

await test('004: 장비 우편 — items INSERT(슬롯·베이스·등급·강화·stats·source market) · 가방 가득 참이면 EC409 후 원장 미기록 · 가방 확장 후 수령', async () => {
  const u = await mkUser('mail6@test.dev');
  const gear = { slot: 'boots', baseKey: '가죽 장화', grade: 3, enh: 4, ilvl: 9, bonus: [{ k: 'str', v: 12 }, { k: 'luk', v: 7 }], skill: { id: 'flame', lv: 1 } };
  const m = await callRpc(null, 'admin_send_mail_all', ['장비 지급', '', 0, 0, gear, null], 'service_role');
  const r = await callRpc(u, 'rpc_claim_mail', [m.mail_id]);
  assert(!!r.item_id, 'item_id 반환');
  const it = await one('select owner_id, slot, base_key, grade, enhance, stats, source, equipped, is_listed from public.items where id = $1', [r.item_id]);
  eq([it.owner_id, it.slot, it.base_key, Number(it.grade), Number(it.enhance), it.stats.bonus.length, it.stats.bonus[0].k, it.stats.skill.id, Number(it.stats.ilvl), it.source, it.equipped, it.is_listed],
     [u, 'boots', '가죽 장화', 3, 4, 2, 'str', 'flame', 9, 'market', false, false], '장비 INSERT 필드 일치');
  // 가방 가득 참: 새 유저 30칸을 꽉 채운 뒤 장비 우편 수령 → EC409 + 원장 미기록
  const full = await mkUser('mail6b@test.dev');
  for (let i = 0; i < 30; i++) await insertItem(full, 'weapon', '장검', 0, 0, { bonus: [{ k: 'str', v: 1 }], skill: null, ilvl: 1 });
  const m2 = await callRpc(null, 'admin_send_mail_all', ['가방 가득 테스트', '', 100, 0, { slot: 'helm', baseKey: '철 투구', grade: 2, enh: 0, ilvl: 5 }, null], 'service_role');
  await expectError(callRpc(full, 'rpc_claim_mail', [m2.mail_id]), 'EC409', '가방이 가득 찼습니다');
  const cl0 = await q('select 1 from public.mail_claims where mail_id = $1 and user_id = $2', [m2.mail_id, full]);
  eq(cl0.length, 0, '가방 가득 참이면 수령 기록을 남기지 않는다 (나중에 다시 받을 수 있다)');
  const g0 = await one('select gems from public.profiles where id = $1', [full]);
  // 가방 확장(+10칸) 후 재시도 → 성공
  await q('update public.profiles set bag_expansions = 1 where id = $1', [full]);
  const r2 = await callRpc(full, 'rpc_claim_mail', [m2.mail_id]);
  eq([r2.ok, r2.gems], [true, 100], '가방 확장 후 같은 우편 수령 성공');
  const g1 = await one('select gems from public.profiles where id = $1', [full]);
  eq([Number(g1.gems) - Number(g0.gems)], [100], '다시 받을 때 보상이 정확히 1회만 지급된다');
  // item_json 이 null 인 장비 아닌 우편은 가방이 가득 차도 정상 수령
  const m3 = await callRpc(null, 'admin_send_mail_all', ['가방과 무관', '', 5, 0, null, null], 'service_role');
  const r3 = await callRpc(full, 'rpc_claim_mail', [m3.mail_id]);
  eq(r3.ok, true, '장비 없는 우편은 가방 가득 참과 무관하게 수령');
});

/* =====================================================================
   T11. 006 1계정 1세션 — profiles.active_session_id/active_session_at · rpc_claim_session · rpc_check_session
   ===================================================================== */
console.log('\n[T11] 006 1계정 1세션 — 세션 슬롯(active_session_id/at) · claim 덮어쓰기 · check 일치/불일치 · 권한');

await test('006: profiles.active_session_id text · active_session_at timestamptz 컬럼 + UUID CHECK 제약', async () => {
  const cols = await q(`select column_name, data_type from information_schema.columns where table_name = 'profiles' and column_name in ('active_session_id','active_session_at') order by column_name`);
  eq(cols.map((c: any) => [c.column_name, c.data_type]),
     [['active_session_at', 'timestamp with time zone'], ['active_session_id', 'text']], 'profiles session columns');
  const con = await one(`select conname from pg_constraint where conname = 'profiles_active_session_id_fmt'`);
  assert(!!con, 'profiles_active_session_id_fmt constraint exists');
  const u = await mkUser('sess0@test.dev');
  const r0 = await one('select active_session_id, active_session_at from public.profiles where id = $1', [u]);
  eq([r0.active_session_id, r0.active_session_at], [null, null], '신경 계정은 세션 슬롯이 비어 있다 (null)');
  // UUID 가 아닌 값은 DB CHECK 제약이 막는다
  await expectError(q(`update public.profiles set active_session_id = 'not-a-uuid' where id = $1`, [u]), '23514');
  await q(`update public.profiles set active_session_id = NULL where id = $1`, [u]);
});

await test('006: rpc_claim_session — 활성 세션 UUID 덮어쓰기 · 새 기기 claim 이 이전 세션을 밀어낸다 (1계정 1슬롯)', async () => {
  const u = await mkUser('sess1@test.dev');
  const s1 = '11111111-1111-4111-8111-111111111111';
  const s2 = '22222222-2222-4222-8222-222222222222';
  const c1 = await callRpc(u, 'rpc_claim_session', [s1]);
  eq([c1.ok, c1.session_id, c1.user_id], [true, s1, u], '첫 claim → active_session_id = s1');
  const row1 = await one('select active_session_id, active_session_at from public.profiles where id = $1', [u]);
  eq(row1.active_session_id, s1, 'profiles 에 저장');
  assert(row1.active_session_at !== null, 'active_session_at 기록');
  eq((await callRpc(u, 'rpc_check_session', [s1])).ok, true, '같은 세션 check → ok:true');
  const c2 = await callRpc(u, 'rpc_claim_session', [s2]);
  eq([c2.ok, c2.session_id], [true, s2], '두 번째 기기 claim → 슬롯 덮어쓰기');
  const k1b = await callRpc(u, 'rpc_check_session', [s1]);
  eq(k1b.ok, false, '이전 세션 s1 check → ok:false (다른 기기에서 로그인)');
  eq((await callRpc(u, 'rpc_check_session', [s2])).ok, true, '새 세션 s2 check → ok:true');
  // 계정마다 독립된 슬롯
  const v = await mkUser('sess1b@test.dev');
  eq((await callRpc(v, 'rpc_check_session', [s2])).ok, false, '다른 계정은 내 세션 슬롯을 공유하지 않는다 (claim 전 → false)');
  await callRpc(v, 'rpc_claim_session', [s1]);
  eq((await callRpc(u, 'rpc_check_session', [s2])).ok, true, '다른 계정의 claim 은 내 활성 세션에 영향 없다');
  eq((await callRpc(v, 'rpc_check_session', [s1])).ok, true, 'v 의 활성 세션은 s1');
});

await test('006: rpc_check_session — claim 전 계정은 null → ok:false · 불일치 false', async () => {
  const u = await mkUser('sess2@test.dev');
  const sid = '33333333-3333-4333-8333-333333333333';
  const k0 = await callRpc(u, 'rpc_check_session', [sid]);
  eq(k0.ok, false, '한 번도 claim 하지 않은 계정 → ok:false');
  await callRpc(u, 'rpc_claim_session', [sid]);
  const k1 = await callRpc(u, 'rpc_check_session', [sid]);
  eq(k1.ok, true, 'claim 직후 같은 세션 → ok:true');
  assert(k1.active_session_at !== null, 'active_session_at 반환');
  const k2 = await callRpc(u, 'rpc_check_session', ['99999999-9999-4999-8999-999999999999']);
  eq(k2.ok, false, '다른 세션 UUID → ok:false');
  eq(Object.keys(k2).sort().join(','), 'active_session_at,ok', 'check 응답에 session_id 등 비밀 정보를 싣지 않는다');
});

await test('006: 입력·권한 검증 — anon 실행 불가(42501) · 로그인 클레임 없음 EC401 · UUID 아님 EC400 · 프로필 없음 EC404', async () => {
  const sid = '44444444-4444-4444-8444-444444444444';
  await expectError(asAnon(() => one('select public.rpc_claim_session($1) as r', [sid])), '42501');
  await expectError(asAnon(() => one('select public.rpc_check_session($1) as r', [sid])), '42501');
  await q("select set_config('request.jwt.claims', '{}', false)");
  await db.exec('set role authenticated');
  try {
    await expectError(one('select public.rpc_claim_session($1) as r', [sid]), 'EC401');
    await expectError(one('select public.rpc_check_session($1) as r', [sid]), 'EC401');
  } finally {
    await db.exec('reset role');
  }
  const u = await mkUser('sess3@test.dev');
  await expectError(callRpc(u, 'rpc_claim_session', ['not-a-uuid']), 'EC400', '세션 ID가 올바르지 않습니다');
  await expectError(callRpc(u, 'rpc_claim_session', [null]), 'EC400', '세션 ID가 올바르지 않습니다');
  await expectError(callRpc(u, 'rpc_check_session', ['']), 'EC400', '세션 ID가 올바르지 않습니다');
  await expectError(callRpc(u, 'rpc_check_session', [null]), 'EC400', '세션 ID가 올바르지 않습니다');
  // 프로필 없는 auth 유저 → EC404
  const ghost = await mkUser('sess3b@test.dev');
  await q('delete from public.profiles where id = $1', [ghost]);
  await expectError(callRpc(ghost, 'rpc_claim_session', [sid]), 'EC404', '프로필을 찾을 수 없습니다');
  await expectError(callRpc(ghost, 'rpc_check_session', [sid]), 'EC404', '프로필을 찾을 수 없습니다');
});

await test('006: RLS — 타인의 active_session_id 조회 불가 · 프로필 직접 UPDATE 42501 (RPC 만)', async () => {
  const u = await mkUser('sess4@test.dev');
  const v = await mkUser('sess4b@test.dev');
  const sid = '55555555-5555-4555-8555-555555555555';
  await callRpc(u, 'rpc_claim_session', [sid]);
  const mine = await asUser(u, () => q('select active_session_id from public.profiles where id = $1', [u]));
  eq(mine.map((r: any) => r.active_session_id), [sid], '본인 세션 슬롯 조회 가능');
  const other = await asUser(v, () => q('select active_session_id from public.profiles where id = $1', [u]));
  eq(other.length, 0, '타인 세션 슬롯은 RLS 로 비노출');
  await expectError(asUser(v, () => q("update public.profiles set active_session_id = '66666666-6666-4666-8666-666666666666' where id = $1", [u])), '42501');
  await expectError(asUser(u, () => q("update public.profiles set active_session_id = '66666666-6666-4666-8666-666666666666' where id = $1", [u])), '42501');
  eq((await callRpc(v, 'rpc_check_session', [sid])).ok, false, '남의 세션 id 로 check 해도 내 슬롯 기준으로 false');
  eq((await callRpc(u, 'rpc_check_session', [sid])).ok, true, 'u 의 활성 세션은 그대로 s1');
});

await test('모든 public RPC 는 SECURITY DEFINER + search_path 고정', async () => {
  const rows = await q(`select proname, prosecdef, proconfig from pg_proc where pronamespace = 'public'::regnamespace and proname like 'rpc_%'`);
  eq(rows.length, 23, '23 rpc functions (14 + 003 결투장·탑 3종 + 004 우편 rpc_claim_mail 1종 + 006 세션 rpc_claim_session·rpc_check_session 2종 + 007 IP 제한 rpc_claim_session_with_ip·rpc_release_session 2종 + 008 채팅 rpc_chat_post 1종)');
  for (const r of rows) {
    assert(r.prosecdef === true, r.proname + ' not security definer');
    assert(Array.isArray(r.proconfig) && r.proconfig.some((c: string) => c.startsWith('search_path=')), r.proname + ' lacks search_path');
  }
});

/* =====================================================================
   T12. 007 동일 IP 5계정 동시 접속 제한 — profiles.active_ip_hash · rpc_claim_session_with_ip · IP_LIMIT_EXCEEDED
   ===================================================================== */
console.log('\n[T12] 007 동일 IP 5계정 동시 접속 제한 — IP 해시 슬롯 · 5계정 허용/6번째 차단 · 갱신 허용 · 10분 만료 · 다른 IP · service_role 전용');

const IP_HASH_A = 'a'.repeat(64);
const IP_HASH_B = 'b'.repeat(64);
const ipSid = (n: number) => `77777777-7777-4777-8777-${String(n).padStart(12, '0')}`;
const claimIp = (uid: string, n: number, hash: string) =>
  callRpc(uid, 'rpc_claim_session_with_ip', [uid, ipSid(n), hash], 'service_role');

await test('007: profiles.active_ip_hash text · 64자 소문자 hex CHECK · idx_profiles_ip_active · game_constants 5/10', async () => {
  const cols = await q(`select column_name, data_type from information_schema.columns where table_name = 'profiles' and column_name = 'active_ip_hash'`);
  eq(cols.map((c: any) => [c.column_name, c.data_type]), [['active_ip_hash', 'text']], 'profiles.active_ip_hash text');
  const con = await one(`select conname from pg_constraint where conname = 'profiles_active_ip_hash_fmt'`);
  assert(!!con, 'profiles_active_ip_hash_fmt constraint exists');
  const idx = await one(`select indexname, indexdef from pg_indexes where schemaname = 'public' and indexname = 'idx_profiles_ip_active'`);
  assert(!!idx, 'idx_profiles_ip_active exists');
  assert(/\(active_ip_hash, active_session_at\)/i.test(idx.indexdef), 'index columns (active_ip_hash, active_session_at): ' + idx.indexdef);
  assert(/where \(?active_ip_hash is not null\)?/i.test(idx.indexdef), 'partial index where active_ip_hash is not null: ' + idx.indexdef);
  const cs = await q(`select key, value from public.game_constants where key in ('ip_max_concurrent_accounts','ip_active_window_minutes') order by key`);
  eq(cs.map((r: any) => [r.key, r.value]), [['ip_active_window_minutes', '10'], ['ip_max_concurrent_accounts', '5']], 'game_constants ip_*');
  // CHECK 제약 — 대문자 hex · 짧은 hex · 형식 오류는 23514
  const u = await mkUser('ipchk@test.dev');
  for (const bad of ['A'.repeat(64), 'a'.repeat(63), 'g'.repeat(64), 'a'.repeat(65), '']) {
    await expectError(q(`update public.profiles set active_ip_hash = $2 where id = $1`, [u, bad]), '23514');
  }
  await q(`update public.profiles set active_ip_hash = $2 where id = $1`, [u, IP_HASH_A]);
  await q(`update public.profiles set active_ip_hash = null where id = $1`, [u]);
  // 함수 속성 — SECURITY DEFINER + search_path + service_role 전용
  for (const fn of ['rpc_claim_session_with_ip', 'rpc_release_session']) {
    const pr = await one(`select proname, prosecdef, proconfig, has_function_privilege('service_role', oid, 'execute') as svc, has_function_privilege('authenticated', oid, 'execute') as auth, has_function_privilege('anon', oid, 'execute') as anon from pg_proc where pronamespace = 'public'::regnamespace and proname = $1`, [fn]);
    assert(!!pr && pr.prosecdef === true, fn + ' security definer');
    assert(Array.isArray(pr.proconfig) && pr.proconfig.some((c: string) => c.startsWith('search_path=')), fn + ' search_path');
    eq([pr.svc, pr.auth, pr.anon], [true, false, false], fn + ' execute 권한: service_role 만 true');
  }
});

await test('007 ①②③: 같은 IP 5계정 모두 ok:true → 6번째 IP_LIMIT_EXCEEDED(업데이트 없음) → 기존 계정 재로그인/갱신은 허용', async () => {
  const users: string[] = [];
  for (let i = 1; i <= 6; i++) users.push(await mkUser(`ip5_${i}@test.dev`));
  for (let i = 1; i <= 5; i++) {
    const r = await claimIp(users[i - 1], i, IP_HASH_A);
    eq([r.ok, r.active_ip_hash_set, r.active_count, r.limit, r.session_id], [true, true, i, 5, ipSid(i)], `account ${i} claim`);
    const row = await one('select active_ip_hash, active_session_id, active_session_at from public.profiles where id = $1', [users[i - 1]]);
    eq([row.active_ip_hash, row.active_session_id], [IP_HASH_A, ipSid(i)], `profile ${i} updated`);
    assert(row.active_session_at !== null, `profile ${i} active_session_at set`);
  }
  // ② 6번째 계정 — 차단 + 흔적 없음
  const r6 = await claimIp(users[5], 6, IP_HASH_A);
  eq([r6.ok, r6.reason, r6.limit, r6.active_count], [false, 'IP_LIMIT_EXCEEDED', 5, 5], '6번째 계정 차단');
  const row6 = await one('select active_ip_hash, active_session_id, active_session_at from public.profiles where id = $1', [users[5]]);
  eq([row6.active_ip_hash, row6.active_session_id, row6.active_session_at], [null, null, null], '차단된 계정은 업데이트되지 않는다');
  // ③ 1~5번 중 하나가 재로그인(새 세션 UUID) → 허용 (본인 슬롯은 세지 않는다)
  const re2 = await claimIp(users[1], 102, IP_HASH_A);
  eq([re2.ok, re2.active_count, re2.limit, re2.session_id], [true, 5, 5, ipSid(102)], '기존 계정 재로그인 허용');
  const row2 = await one('select active_session_id, active_ip_hash from public.profiles where id = $1', [users[1]]);
  eq([row2.active_session_id, row2.active_ip_hash], [ipSid(102), IP_HASH_A], '재로그인 → 새 세션으로 덮어쓰기');
  // 같은 세션으로 하트비트(재호출) → 허용 + active_session_at 갱신
  const before3 = (await one('select active_session_at from public.profiles where id = $1', [users[2]])).active_session_at;
  await q(`update public.profiles set active_session_at = now() - interval '3 minutes' where id = $1`, [users[2]]);
  const hb3 = await claimIp(users[2], 3, IP_HASH_A);
  eq([hb3.ok, hb3.active_count], [true, 5], '하트비트 허용');
  const after3 = (await one('select active_session_at from public.profiles where id = $1', [users[2]])).active_session_at;
  assert(new Date(after3).getTime() > new Date(before3).getTime() - 1000, '하트비트로 active_session_at 갱신');
  // 여전히 6번째 계정은 차단
  const r6b = await claimIp(users[5], 106, IP_HASH_A);
  eq([r6b.ok, r6b.reason, r6b.active_count], [false, 'IP_LIMIT_EXCEEDED', 5], '갱신 후에도 6번째 계정 차단');
});

await test('007 ④: 10분 만료된 슬롯은 비워져 새 계정 허용 (9분은 아직 차단 · 10분 초과는 만료)', async () => {
  // T12 ①~③ 에서 5계정(1~5, users[1] 는 세션 102)이 IP_HASH_A 활성
  const u1Row = await one('select active_session_id from public.profiles where id = (select id from public.profiles where active_ip_hash = $1 order by active_session_at asc limit 1)', [IP_HASH_A]);
  assert(!!u1Row, 'IP_HASH_A 활성 계정 존재');
  const oldest = await one('select id from public.profiles where active_ip_hash = $1 order by active_session_at asc limit 1', [IP_HASH_A]);
  const fresh = await mkUser('ip5_expire@test.dev');
  // 9분 전 → 아직 활성 → 차단
  await q(`update public.profiles set active_session_at = now() - interval '9 minutes' where id = $1`, [oldest.id]);
  const r9 = await claimIp(fresh, 201, IP_HASH_A);
  eq([r9.ok, r9.reason, r9.active_count], [false, 'IP_LIMIT_EXCEEDED', 5], '9분 경과 슬롯은 아직 활성');
  // 10분 1초 전 → 만료 → 빈 자리 생김 → 허용 (남은 활성 4 + 나 = 5)
  await q(`update public.profiles set active_session_at = now() - interval '10 minutes 1 second' where id = $1`, [oldest.id]);
  const r10 = await claimIp(fresh, 202, IP_HASH_A);
  eq([r10.ok, r10.active_ip_hash_set, r10.active_count, r10.limit], [true, true, 5, 5], '10분 만료 슬롯은 비워져 새 계정 허용');
  const rowFresh = await one('select active_ip_hash, active_session_id from public.profiles where id = $1', [fresh]);
  eq([rowFresh.active_ip_hash, rowFresh.active_session_id], [IP_HASH_A, ipSid(202)], '만료 슬롯 대신 새 계정이 슬롯 차지');
  // 다시 5계정 활성 → 다음 새 계정은 차단
  const fresh2 = await mkUser('ip5_expire2@test.dev');
  const rNext = await claimIp(fresh2, 203, IP_HASH_A);
  eq([rNext.ok, rNext.reason, rNext.active_count], [false, 'IP_LIMIT_EXCEEDED', 5], '만료 자리 채운 뒤 다시 차단');
});

await test('007 ⑤: 다른 IP 해시 계정은 허용 · release 후 자리 반납', async () => {
  const uB1 = await mkUser('ipb_1@test.dev');
  const uB2 = await mkUser('ipb_2@test.dev');
  const rb1 = await claimIp(uB1, 301, IP_HASH_B);
  eq([rb1.ok, rb1.active_count, rb1.limit], [true, 1, 5], '다른 IP 해시 active_count 1');
  const rb2 = await claimIp(uB2, 302, IP_HASH_B);
  eq([rb2.ok, rb2.active_count], [true, 2], '다른 IP 해시 두 번째 계정도 허용');
  // IP_HASH_A 는 여전히 가득 참 (다른 IP 가 영향 없음)
  const uAnew = await mkUser('ip5_still_full@test.dev');
  const ra = await claimIp(uAnew, 303, IP_HASH_A);
  eq([ra.ok, ra.reason], [false, 'IP_LIMIT_EXCEEDED'], '다른 IP 계정이 늘어도 IP_HASH_A 한도는 그대로');
  // release → 슬롯 반납 → 새 계정 허용
  const rel = await callRpc(null, 'rpc_release_session', [uB1], 'service_role');
  eq([rel.ok, rel.released, rel.user_id], [true, true, uB1], 'release ok');
  const rowB1 = await one('select active_session_id, active_ip_hash, active_session_at from public.profiles where id = $1', [uB1]);
  eq([rowB1.active_session_id, rowB1.active_ip_hash, rowB1.active_session_at], [null, null, null], 'release → 슬롯 비움');
  const uB3 = await mkUser('ipb_3@test.dev');
  const rb3 = await claimIp(uB3, 304, IP_HASH_B);
  eq([rb3.ok, rb3.active_count], [true, 2], '반납 후 새 계정 = active_count 2');
  // release 없는 사용자 → released false
  const ghost = await mkUser('ipb_ghost@test.dev');
  await q('delete from public.profiles where id = $1', [ghost]);
  const relGhost = await callRpc(null, 'rpc_release_session', [ghost], 'service_role');
  eq([relGhost.ok, relGhost.released], [true, false], '프로필 없는 release → released false');
});

await test('007 ⑥: authenticated · anon 직접 호출 거부(42501) · 입력 검증 EC400/EC404', async () => {
  const u = await mkUser('ip_auth_denied@test.dev');
  // anon
  await expectError(asAnon(() => one('select public.rpc_claim_session_with_ip($1,$2,$3) as r', [u, ipSid(401), IP_HASH_A])), '42501');
  await expectError(asAnon(() => one('select public.rpc_release_session($1) as r', [u])), '42501');
  // authenticated (로그인 유저도 직접 호출 불가 — 가짜 IP 해시 차단)
  await expectError(asUser(u, () => one('select public.rpc_claim_session_with_ip($1,$2,$3) as r', [u, ipSid(402), IP_HASH_A])), '42501');
  await expectError(asUser(u, () => one('select public.rpc_release_session($1) as r', [u])), '42501');
  // RLS 로도 active_ip_hash 를 스스로 바꿀 수 없다
  await expectError(asUser(u, () => q(`update public.profiles set active_ip_hash = $2 where id = $1`, [u, IP_HASH_B])), '42501');
  // 입력 검증 — service_role 로 호출했을 때
  const rBadHash1 = async (h: any) => callRpc(null, 'rpc_claim_session_with_ip', [u, ipSid(403), h], 'service_role');
  await expectError(rBadHash1('A'.repeat(64)), 'EC400', 'IP 해시가 올바르지 않습니다');
  await expectError(rBadHash1('a'.repeat(63)), 'EC400', 'IP 해시가 올바르지 않습니다');
  await expectError(rBadHash1(null), 'EC400', 'IP 해시가 올바르지 않습니다');
  await expectError(callRpc(null, 'rpc_claim_session_with_ip', [u, 'not-a-uuid', IP_HASH_A], 'service_role'), 'EC400', '세션 ID가 올바르지 않습니다');
  await expectError(callRpc(null, 'rpc_claim_session_with_ip', [u, null, IP_HASH_A], 'service_role'), 'EC400', '세션 ID가 올바르지 않습니다');
  await expectError(callRpc(null, 'rpc_claim_session_with_ip', [null, ipSid(404), IP_HASH_A], 'service_role'), 'EC400');
  await expectError(callRpc(null, 'rpc_release_session', [null], 'service_role'), 'EC400');
  // 프로필 없는 사용자 → EC404
  const ghost = await mkUser('ip_noprof@test.dev');
  await q('delete from public.profiles where id = $1', [ghost]);
  await expectError(callRpc(null, 'rpc_claim_session_with_ip', [ghost, ipSid(405), IP_HASH_A], 'service_role'), 'EC404', '프로필을 찾을 수 없습니다');
});

/* =====================================================================
   T13. 008 로비·전투 실시간 전체 채팅 + 시스템 알림 — chat_messages · RLS · rpc_chat_post · 200건 트림
   ===================================================================== */
console.log('\n[T13] 008 전체 채팅 — 스키마/RLS/권한 · rpc_chat_post(검증·쿨타임·연속 문장·닉네임) · 200건 자동 정리');

const chatU1 = await mkUser('chat_u1@test.dev');
const chatU2 = await mkUser('chat_u2@test.dev');
await q("update public.profiles set nickname = '달빛기사' where id = $1", [chatU1]);
await q("update public.profiles set nickname = '그림자상인' where id = $1", [chatU2]);

await test('008 ①: chat_messages 스키마 · game_constants(200/5/80) · RLS ON · SELECT 정책 1개 · anon/authenticated SELECT 만 · 트림 트리거 · Realtime publication · 함수 권한', async () => {
  const cols = await q("select column_name from information_schema.columns where table_schema='public' and table_name='chat_messages' order by ordinal_position");
  eq(cols.map((c: any) => c.column_name), ['id', 'user_id', 'nickname', 'kind', 'body', 'grade', 'created_at'], 'chat_messages 컬럼');
  const rls = await one("select relrowsecurity from pg_class where oid = 'public.chat_messages'::regclass");
  eq(rls.relrowsecurity, true, 'RLS enabled');
  const pol = await q("select policyname, cmd from pg_policies where schemaname='public' and tablename='chat_messages'");
  eq(pol.map((p: any) => [p.policyname, p.cmd]), [['chat_messages_select_all', 'SELECT']], 'SELECT 정책 1개 (쓰기 정책 없음)');
  const gc = await q("select key, value from public.game_constants where key in ('chat_keep_rows','chat_cooldown_sec','chat_max_len') order by key");
  eq(gc.map((r: any) => [r.key, r.value]), [['chat_cooldown_sec', '5'], ['chat_keep_rows', '200'], ['chat_max_len', '80']], 'game_constants 200/5/80');
  const priv = await one(`select has_table_privilege('anon','public.chat_messages','select') as anon_s,
                                 has_table_privilege('anon','public.chat_messages','insert') as anon_i,
                                 has_table_privilege('authenticated','public.chat_messages','select') as auth_s,
                                 has_table_privilege('authenticated','public.chat_messages','insert') as auth_i,
                                 has_table_privilege('authenticated','public.chat_messages','update') as auth_u,
                                 has_table_privilege('authenticated','public.chat_messages','delete') as auth_d`);
  eq([priv.anon_s, priv.anon_i, priv.auth_s, priv.auth_i, priv.auth_u, priv.auth_d], [true, false, true, false, false, false], 'SELECT 만 anon/authenticated 허용');
  const trg = await one("select tgname from pg_trigger where tgrelid='public.chat_messages'::regclass and not tgisinternal");
  eq(trg.tgname, 'trg_chat_trim_messages', '최신 200건 정리 트리거');
  const pub = await one("select count(*)::int as n from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'chat_messages'");
  eq(pub.n, 1, 'supabase_realtime publication 에 chat_messages 등록 (Realtime INSERT 수신)');
  for (const fn of ['rpc_chat_post', '_chat_trim_messages']) {
    const pr = await one(`select proname, prosecdef, proconfig, has_function_privilege('authenticated', oid, 'execute') as auth, has_function_privilege('anon', oid, 'execute') as anon from pg_proc where pronamespace = 'public'::regnamespace and proname = $1`, [fn]);
    assert(!!pr && pr.prosecdef === true, fn + ' security definer');
    assert(Array.isArray(pr.proconfig) && pr.proconfig.some((c: string) => c.startsWith('search_path=')), fn + ' search_path');
    eq([pr.auth, pr.anon], [fn === 'rpc_chat_post', false], fn + ' execute 권한');
  }
});

await test('008 ②: rpc_chat_post — 닉네임은 profiles 에서 · 일반 채팅/시스템 알림 저장 · 제어문자 제거 · 반환 형식', async () => {
  const r1 = await callRpc<any>(chatU1, 'rpc_chat_post', ['user', '  첫   인사\u0001입니다  ', null]);
  eq([r1.ok, r1.message.nickname, r1.message.kind, r1.message.body, r1.message.grade, r1.message.user_id],
     [true, '달빛기사', 'user', '첫 인사 입니다', null, chatU1], '일반 채팅 저장 (제어문자/공백 정리)');
  assert(r1.message.id != null && r1.message.created_at != null, 'id/created_at 반환');
  // 시스템 알림: +12강 성공 · 전설 장비 획득
  const re = await callRpc<any>(chatU1, 'rpc_chat_post', ['enh', '[강화] 달빛기사님이 [심연의 대검] +12강에 성공했습니다!', null]);
  eq([re.ok, re.message.kind, re.message.grade, re.message.body], [true, 'enh', null, '[강화] 달빛기사님이 [심연의 대검] +12강에 성공했습니다!'], 'enh 알림 저장');
  const rd = await callRpc<any>(chatU2, 'rpc_chat_post', ['drop', '[획득] 그림자상인이 [황혼의 투구]을(를) 획득했습니다!', 4]);
  eq([rd.ok, rd.message.kind, rd.message.grade, rd.message.nickname], [true, 'drop', 4, '그림자상인'], 'drop 알림 저장 (전설 4)');
  const rd5 = await callRpc<any>(chatU2, 'rpc_chat_post', ['drop', '[획득] 그림자상인이 [태초의 왕관]을(를) 획득했습니다!', 5]);
  eq([rd5.ok, rd5.message.grade], [true, 5], 'drop 알림 저장 (신화 5)');
  // 프로필이 없는 로그인 유저 → 닉네임 모험가
  const chatGhost = await mkUser('chat_ghost@test.dev');
  await q('delete from public.profiles where id = $1', [chatGhost]);
  const rg = await callRpc<any>(chatGhost, 'rpc_chat_post', ['user', '유령 인사', null]);
  eq([rg.ok, rg.message.nickname], [true, '모험가'], '프로필 없음 → 모험가');
});

await test('008 ③: 입력 검증 — 빈 문장/80자 초과/잘못된 kind/+11강/drop grade 오류 · EC401 · anon·직접 INSERT 42501', async () => {
  await q("update public.chat_messages set created_at = now() - interval '10 seconds' where user_id = $1", [chatU1]);
  await expectError(callRpc(chatU1, 'rpc_chat_post', ['user', '   ', null]), 'EC400', '메시지를 입력해 주세요');
  await expectError(callRpc(chatU1, 'rpc_chat_post', ['user', '가'.repeat(81), null]), 'EC400', '최대 80자');
  eq((await callRpc<any>(chatU1, 'rpc_chat_post', ['user', '가'.repeat(80), null])).ok, true, '정확히 80자 허용');
  await q("update public.chat_messages set created_at = now() - interval '10 seconds' where user_id = $1", [chatU1]);
  await expectError(callRpc(chatU1, 'rpc_chat_post', ['notice', '종류 오류', null]), 'EC400', '메시지 종류');
  await expectError(callRpc(chatU1, 'rpc_chat_post', ['enh', '[강화] 달빛기사님이 [심연의 대검] +11강에 성공했습니다!', null]), 'EC400', '+12강 이상');
  await expectError(callRpc(chatU1, 'rpc_chat_post', ['drop', '[획득] 그림자상인이 [황혼의 투구]을(를) 획득했습니다!', null]), 'EC400', '전설·신화');
  await expectError(callRpc(chatU1, 'rpc_chat_post', ['drop', '[획득] 그림자상인이 [황혼의 투구]을(를) 획득했습니다!', 3]), 'EC400', '전설·신화');
  await expectError(callRpc(chatU1, 'rpc_chat_post', ['user', '등급 오류', 4]), 'EC400', '전설·신화');
  // 로그인 클레임 없음 → EC401
  await asUser(chatU1, async () => {
    await q("select set_config('request.jwt.claims', '', false)");
    await expectError(one('select public.rpc_chat_post($1,$2,$3) as r', ['user', '로그인 없음', null]), 'EC401', '로그인이 필요합니다');
  });
  // anon 은 함수 실행 권한 자체가 없다(42501) · authenticated 도 테이블 직접 INSERT/UPDATE/DELETE 42501
  await expectError(asAnon(() => one('select public.rpc_chat_post($1,$2,$3) as r', ['user', '게스트 전송', null])), '42501');
  await expectError(asUser(chatU1, () => q("insert into public.chat_messages (user_id, nickname, kind, body, grade) values ($1,'달빛기사','user','직접 삽입',null)", [chatU1])), '42501');
  await expectError(asUser(chatU1, () => q("update public.chat_messages set body = '수정' where user_id = $1", [chatU1])), '42501');
  await expectError(asUser(chatU1, () => q('delete from public.chat_messages where user_id = $1', [chatU1])), '42501');
  // anon 도 SELECT 는 가능
  const rows = await asAnon(() => q('select id, body from public.chat_messages order by id asc limit 3'));
  assert(rows.length >= 3, 'anon SELECT 가능 (게스트 읽기 전용)');
});

await test('008 ④: 도배 방지 — user 5초 쿨타임(EC429) · 연속 동일 문장 차단(EC400) · 시간 경과 후 허용 · 시스템 알림은 쿨타임 예외', async () => {
  const cu1 = await mkUser('chat_cool1@test.dev');
  await q("update public.profiles set nickname = '도배왕' where id = $1", [cu1]);
  const a = await callRpc<any>(cu1, 'rpc_chat_post', ['user', '첫 발언', null]);
  eq(a.ok, true, '첫 발언 성공');
  await expectError(callRpc(cu1, 'rpc_chat_post', ['user', '두 번째 발언', null]), 'EC429', '도배 방지');
  // 5초 경과로 조정 → 같은 문장은 연속 동일 문장 차단
  await q("update public.chat_messages set created_at = now() - interval '6 seconds' where user_id = $1 and kind = 'user'", [cu1]);
  await expectError(callRpc(cu1, 'rpc_chat_post', ['user', '첫 발언', null]), 'EC400', '같은 문장');
  // 다른 문장은 성공
  eq((await callRpc<any>(cu1, 'rpc_chat_post', ['user', '두 번째 발언', null])).ok, true, '시간 경과 + 다른 문장 성공');
  await expectError(callRpc(cu1, 'rpc_chat_post', ['user', '세 번째 발언', null]), 'EC429', '도배 방지');
  // 시스템 알림(enh/drop)은 user 쿨타임과 독립
  eq((await callRpc<any>(cu1, 'rpc_chat_post', ['enh', '[강화] 도배왕님이 [심연의 대검] +13강에 성공했습니다!', null])).ok, true, 'enh 알림은 쿨타임 예외');
  eq((await callRpc<any>(cu1, 'rpc_chat_post', ['drop', '[획득] 도배왕님이 [황혼의 투구]을(를) 획득했습니다!', 4])).ok, true, 'drop 알림은 쿨타임 예외');
  // 다른 사용자에게는 영향 없음
  const cu2 = await mkUser('chat_cool2@test.dev');
  await q("update public.profiles set nickname = '조용한손' where id = $1", [cu2]);
  eq((await callRpc<any>(cu2, 'rpc_chat_post', ['user', '다른 사람은 바로 전송', null])).ok, true, '사용자별 독립 쿨타임');
});

await test('008 ⑤: 최신 200건 트림 트리거 — 230건 삽입 후 정확히 200건 · 오래된 30건 삭제 · 최신 200건 보존', async () => {
  await asService(async () => { await q('delete from public.chat_messages'); });
  await asService(async () => {
    await q(`insert into public.chat_messages (user_id, nickname, kind, body, created_at)
             select null, '봇' || g, 'user', '메시지 ' || g, now() - make_interval(secs => 300 - g)
               from generate_series(1, 230) g`);
  });
  const cnt = await one('select count(*)::int as n from public.chat_messages');
  eq(cnt.n, 200, '정확히 200건 유지');
  const range = await one('select min(body) as a, max(body) as b from public.chat_messages');
  const bodies = await q('select body from public.chat_messages');
  assert(!bodies.some((r: any) => r.body === '메시지 1'), '가장 오래된 메시지 1 삭제');
  const oldest = await one("select body from public.chat_messages order by created_at asc, id asc limit 1");
  const newest = await one("select body from public.chat_messages order by created_at desc, id desc limit 1");
  eq([oldest.body, newest.body], ['메시지 31', '메시지 230'], '최신 200건(31~230) 보존 · 1~30 삭제');
  // 트리거 이후에도 rpc_chat_post 정상 동작
  const after = await callRpc<any>(chatU2, 'rpc_chat_post', ['user', '트림 후 새 메시지', null]);
  eq(after.ok, true, '트림 후 rpc_chat_post 성공');
  const cnt2 = await one('select count(*)::int as n from public.chat_messages');
  eq(cnt2.n, 200, '새 메시지 삽입 후에도 200건 유지');
});

/* ---------- summary ---------- */
console.log(`\n=== PGlite 시나리오 결과: ${passed} 통과, ${failed} 실패 ===`);
if (failed) {
  for (const f of failures) console.log('  FAILED: ' + f);
}
await db.close();
if (failed) Deno.exit(1);
