/* =====================================================================
   tests/v110_server_authority_test.ts — v1.1.0 009_server_authority.sql 검증
   PGlite(PostgreSQL 19 WASM)에서 001~008 + 009(2회 실행 = 멱등) 후
   권한 · 지갑 · 광고(다이아 10◆×10회) · 4종 던전 7회 · 오프라인 상한 ·
   cheat_flags · 실유저 결투장(스냅샷·순위 교환·주간 정산) · 랭킹 TOP 100 · 장비 스냅샷 등록을 검증한다.

   실행:  /workspace/.local/deno/deno run -A tests/v110_server_authority_test.ts
   ===================================================================== */
const PGLITE_PATH = Deno.env.get('PGLITE_PATH') || '/workspace/.local/pglite/dist/index.js';
const { PGlite } = await import(PGLITE_PATH);

const ROOT = new URL('../', import.meta.url).pathname;
const read = (p: string) => Deno.readTextFile(ROOT + p);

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
const assert = (cond: any, msg: string) => { if (!cond) throw new Error(msg); };
const eq = (a: any, b: any, msg: string) => {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error(`${msg}: expected ${y}, got ${x}`);
};
async function expectErr(p: Promise<any>, code: string, msgPart?: string) {
  try { await p; } catch (e: any) {
    if (e.code !== code) throw new Error(`expected code ${code}, got ${e.code}: ${e.message}`);
    if (msgPart && !String(e.message).includes(msgPart)) throw new Error(`message "${e.message}" does not include "${msgPart}"`);
    return e;
  }
  throw new Error(`expected error ${code} but call succeeded`);
}

/* ---------- boot 001~008, 009 2회(멱등) ---------- */
const db = new PGlite();
await db.exec(await read('tests/supabase_stub.sql'));
for (const f of ['001_eclipse_schema.sql', '002_eclipse_rpcs.sql', '003_pvp_tower.sql', '004_mail.sql',
                 '005_armor_identity.sql', '006_single_session.sql', '007_ip_limit.sql', '008_chat.sql']) {
  await db.exec(await read('supabase/migrations/' + f));
}
await db.exec(await read('supabase/migrations/009_server_authority.sql'));
await db.exec(await read('supabase/migrations/009_server_authority.sql'));   // 멱등 2회 실행

const q = async (sql: string, params: any[] = []) => (await db.query(sql, params)).rows as any[];
const one = async (sql: string, params: any[] = []) => (await q(sql, params))[0];

async function mkUser(email: string): Promise<string> {
  return (await one('insert into auth.users (email) values ($1) returning id', [email])).id;
}
async function asUser<T>(uid: string, fn: () => Promise<T>): Promise<T> {
  await q('select set_config($1, $2, false)', ['request.jwt.claims', JSON.stringify({ sub: uid, role: 'authenticated' })]);
  await db.exec('set role authenticated');
  try { return await fn(); } finally { await db.exec('reset role'); }
}
async function asAnon<T>(fn: () => Promise<T>): Promise<T> {
  await q("select set_config('request.jwt.claims', '', false)");
  await db.exec('set role anon');
  try { return await fn(); } finally { await db.exec('reset role'); }
}
async function asService<T>(fn: () => Promise<T>): Promise<T> {
  await db.exec('set role service_role');
  try { return await fn(); } finally { await db.exec('reset role'); }
}
async function rpc(uid: string, fn: string, args: any[] = []) {
  const ph = args.map((_, i) => '$' + (i + 1)).join(', ');
  return await asUser(uid, async () => (await one(`select public.${fn}(${ph}) as r`, args)).r);
}
async function svcRpc(fn: string, args: any[] = []) {
  const ph = args.map((_, i) => '$' + (i + 1)).join(', ');
  return await asService(async () => (await one(`select public.${fn}(${ph}) as r`, args)).r);
}
const isErr = (r: any, code: string) => r && r.ok === false && r.error && r.error.code === code;
const flagCount = async (uid: string, type: string) =>
  Number((await one('select count(*)::int as n from public.cheat_flags where user_id = $1 and flag_type = $2', [uid, type])).n);
const snapshot = (job = 'assassin', cp = 12000) => ({
  job, cp, level: 20, nickname: '테스터',
  heroes: [
    { cls: job, name: '메인', lvl: 20, power: Math.round(cp * 0.4), stats: { atk: 900, maxHp: 4000, def: 300, spd: 17, crit: 18, critDmg: 165, acc: 104, dodge: 15 } },
    { cls: 'vanguard', name: '수호', lvl: 18, power: Math.round(cp * 0.33), stats: { atk: 600, maxHp: 5200, def: 420, spd: 11, crit: 12, critDmg: 140, acc: 100, dodge: 12 } },
    { cls: 'arcanist', name: '술사', lvl: 17, power: Math.round(cp * 0.27), stats: { atk: 1100, maxHp: 2400, def: 160, spd: 12, crit: 20, critDmg: 170, acc: 108, dodge: 14 } },
  ],
});

/* =====================================================================
   T1. 멱등 · 스키마 · 상수
   ===================================================================== */
console.log('\n[T1] 멱등·스키마·상수');
await test('009 두 번 실행 후에도 신규 테이블·컬럼·상수가 단일 존재', async () => {
  const tbl = await q("select table_name from information_schema.tables where table_schema='public' and table_name in ('wallet_ledger','dungeon_daily','dungeon_progress','offline_rewards') order by 1");
  eq(tbl.map((r: any) => r.table_name), ['dungeon_daily', 'dungeon_progress', 'offline_rewards', 'wallet_ledger'], 'new tables');
  const cols = await q("select column_name from information_schema.columns where table_schema='public' and table_name='profiles' and column_name in ('job','last_seen_at','last_offline_at') order by 1");
  eq(cols.map((r: any) => r.column_name), ['job', 'last_offline_at', 'last_seen_at'], 'profiles new cols');
  const map = Object.fromEntries((await q("select key, value from public.game_constants where key in ('ad_reward_gem_cap','ad_reward_gem_amount','dungeon_daily_limit','dungeon_extra_entry_gold','offline_max_sec','pvp_open_at_kst')")).map((r: any) => [r.key, r.value]));
  eq(map.ad_reward_gem_cap, '10', 'gem cap');
  eq(map.ad_reward_gem_amount, '10', 'gem amount');
  eq(map.dungeon_daily_limit, '7', 'dungeon limit');
  eq(map.dungeon_extra_entry_gold, '1000000', 'dungeon extra gold');
  eq(map.offline_max_sec, '86400', 'offline cap');
  eq(map.pvp_open_at_kst, '2027-01-04T00:00:00+09:00', 'pvp open');
  const cst = await q("select conname from pg_constraint where conname in ('profiles_job_check','pvp_rankings_cp_check','pvp_rankings_level_check','pvp_matches_status_check','dungeon_daily_used_cap','ad_rewards_kind_check') order by 1");
  eq(cst.map((r: any) => r.conname), ['ad_rewards_kind_check', 'dungeon_daily_used_cap', 'profiles_job_check', 'pvp_matches_status_check', 'pvp_rankings_cp_check', 'pvp_rankings_level_check'], 'constraints once');
});

/* =====================================================================
   T2. 권한 — 클라이언트 직접 UPDATE/INSERT 금지 · RPC 권한 경계
   ===================================================================== */
console.log('\n[T2] 권한 경계');
const U_CHEAT = await mkUser('cheat@test.local');

await test('authenticated: profiles.gold/gems 직접 UPDATE 불가 (42501) · profiles SELECT 가능', async () => {
  await expectErr(asUser(U_CHEAT, () => q('update public.profiles set gold = 999999999 where id = $1', [U_CHEAT])), '42501');
  await expectErr(asUser(U_CHEAT, () => q('update public.profiles set gems = 999999 where id = $1', [U_CHEAT])), '42501');
  const r = await asUser(U_CHEAT, () => q('select id, gold, gems from public.profiles'));
  eq(r.length, 1, 'own profile select');
});
await test('authenticated: 신규 테이블 INSERT/UPDATE/DELETE 불가 (42501) · wallet_ledger/offline_rewards SELECT own', async () => {
  await expectErr(asUser(U_CHEAT, () => q("insert into public.dungeon_daily (user_id, dungeon, day) values ($1,'tower',current_date)", [U_CHEAT])), '42501');
  await expectErr(asUser(U_CHEAT, () => q("update public.wallet_ledger set delta = 1")), '42501');
  await expectErr(asUser(U_CHEAT, () => q("delete from public.offline_rewards")), '42501');
  await expectErr(asUser(U_CHEAT, () => q("insert into public.pvp_rankings (user_id, week_key, daily_date) values ($1,'x','2026-12-30')", [U_CHEAT])), '42501');
});
await test('anon: 유저 RPC 실행 불가 (42501) · service_role 전용 rpc_grant_ad_reward 를 authenticated 가 실행 불가', async () => {
  await expectErr(asAnon(() => one("select public.rpc_ranking_top('cp', 100) as r")), '42501');
  await expectErr(asUser(U_CHEAT, () => one("select public.rpc_grant_ad_reward($1,'tx_hack_0001','gem') as r", [U_CHEAT])), '42501');
  await expectErr(asUser(U_CHEAT, () => one('select public._eclipse_wallet_grant($1,$2,$3,$4,$5) as r', [U_CHEAT, 'gold', 1000, 'hack', null])), '42501');
  await expectErr(asUser(U_CHEAT, () => one('select public._eclipse_pvp_rollover($1) as r', [U_CHEAT])), '42501');
});
await test('함수 권한 매트릭스: 유저 RPC 15종 = authenticated ✓ / anon ✗ · 내부 헬퍼 ✗', async () => {
  const userFns = [
    'public.rpc_heartbeat(timestamptz)', 'public.rpc_claim_offline_reward(timestamptz)', 'public.rpc_ad_reward_status()',
    'public.rpc_dungeon_enter(text)', 'public.rpc_dungeon_buy_extra(text)', 'public.rpc_dungeon_ad_extra(text)',
    'public.rpc_dungeon_claim_floor(text, integer, boolean)', 'public.rpc_list_gear_snapshot(jsonb, bigint)',
    'public.rpc_pvp_set_defense(jsonb, bigint, text, integer)', 'public.rpc_pvp_view()', 'public.rpc_pvp_begin_match(uuid)',
    'public.rpc_pvp_finish_match(bigint, boolean)', 'public.rpc_pvp_settle_week()', 'public.rpc_ranking_top(text, integer)',
    'public.rpc_sync_rank_profile(text, bigint)',
  ];
  for (const fn of userFns) {
    const row = await one(`select has_function_privilege('authenticated', $1, 'execute') as a, has_function_privilege('anon', $1, 'execute') as n`, [fn]);
    assert(row.a === true && row.n === false, `${fn} a=${row.a} n=${row.n}`);
  }
  for (const fn of ['public._eclipse_wallet_grant(uuid, text, bigint, text, text)', 'public._eclipse_pvp_rollover(uuid)', 'public._eclipse_ranking_base(text)', 'public._eclipse_apply_xp(uuid, bigint)']) {
    const row = await one(`select has_function_privilege('authenticated', $1, 'execute') as a`, [fn]);
    assert(row.a === false, `${fn} authenticated execute must be false`);
  }
  const ad = await one("select has_function_privilege('authenticated', 'public.rpc_grant_ad_reward(uuid, text, text)', 'execute') as a, has_function_privilege('service_role', 'public.rpc_grant_ad_reward(uuid, text, text)', 'execute') as s");
  eq([ad.a, ad.s], [false, true], 'ad reward service_role only');
});

/* =====================================================================
   T3. 이상 재화 점프 트리거
   ===================================================================== */
console.log('\n[T3] 이상 재화 점프 자동 기록');
await test('gold +2억 G 한 번의 UPDATE → WALLET_JUMP(심각도 1) · risk_score +10 (6회 누적 시 거래 정지)', async () => {
  await q('update public.profiles set gold = gold + 200000000 where id = $1', [U_CHEAT]);
  const f = await one('select flag_type, severity from public.cheat_flags where user_id = $1 order by id desc limit 1', [U_CHEAT]);
  eq([f.flag_type, f.severity], ['WALLET_JUMP', 1], 'jump flag');
  const p = await one('select risk_score, trade_banned from public.profiles where id = $1', [U_CHEAT]);
  eq([p.risk_score, p.trade_banned], [10, false], 'risk 10 once');
  await q('update public.profiles set gold = 0 where id = $1', [U_CHEAT]);
  eq(await flagCount(U_CHEAT, 'WALLET_JUMP'), 1, 'gold decrease not flagged');
});
await test('gems +600 한 번의 UPDATE → WALLET_JUMP · 정상 범위(+50)는 무기록', async () => {
  const U2 = await mkUser('cheat2@test.local');
  await q('update public.profiles set gems = gems + 50 where id = $1', [U2]);
  eq(Number((await one('select count(*)::int as n from public.cheat_flags where user_id = $1', [U2])).n), 0, 'normal gem gain no flag');
  await q('update public.profiles set gems = gems + 600 where id = $1', [U2]);
  eq(await flagCount(U2, 'WALLET_JUMP'), 1, 'gem jump flag');
});

/* =====================================================================
   T4. 광고 보상 — 다이아 10회×10◆ · 중복/도용/상한
   ===================================================================== */
console.log('\n[T4] 광고 보상 (gem 10회×10◆ · 리플레이/도용/상한)');
const A = await mkUser('a@test.local');
const B = await mkUser('b@test.local');
await rpc(A, 'rpc_set_nickname', ['가람']);
await rpc(B, 'rpc_set_nickname', ['나래']);
const today = (await one("select to_char(public._eclipse_kst_date(),'YYYY-MM-DD') as d")).d;

await test('gem 광고 1회 = +10◆ · used 1/10 · wallet_ledger 기록 · reward_date=KST 오늘', async () => {
  const r = await svcRpc('rpc_grant_ad_reward', [A, 'ad_tx_gem_0001', 'gem']);
  eq([r.ok, r.duplicate, r.kind, r.used, r.cap, r.reward.gems], [true, false, 'gem', 1, 10, 10], 'gem grant');
  const p = await one('select gems from public.profiles where id = $1', [A]);
  eq(Number(p.gems), 35, 'gems 25 default + 10');
  const led = await one("select currency, delta, reason from public.wallet_ledger where user_id = $1 order by id desc limit 1", [A]);
  eq([led.currency, Number(led.delta), led.reason], ['gems', 10, 'ad_reward_gem'], 'ledger');
  eq(String(r.reward_date).slice(0, 10), String(today).slice(0, 10), 'KST date');
});
await test('같은 tx_id 재전송 → duplicate:true + AD_REWARD_DUPLICATE 기록 (추가 지급 0)', async () => {
  const before = Number((await one('select gems from public.profiles where id = $1', [A])).gems);
  const r = await svcRpc('rpc_grant_ad_reward', [A, 'ad_tx_gem_0001', 'gem']);
  eq([r.ok, r.duplicate], [true, true], 'duplicate response');
  eq(Number((await one('select gems from public.profiles where id = $1', [A])).gems), before, 'no extra gems');
  eq(await flagCount(A, 'AD_REWARD_DUPLICATE'), 1, 'duplicate flag');
});
await test('다른 유저의 tx_id 도용 → EC409 jsonb 오류 + AD_REWARD_HIJACK(4) 기록', async () => {
  const r = await svcRpc('rpc_grant_ad_reward', [B, 'ad_tx_gem_0001', 'gem']);
  assert(isErr(r, 'EC409'), 'hijack error: ' + JSON.stringify(r));
  eq(await flagCount(B, 'AD_REWARD_HIJACK'), 1, 'hijack flag');
  eq(Number((await one('select gems from public.profiles where id = $1', [B])).gems), 25, 'B gems unchanged');
});
await test('gem 하루 10회 소진 → 11회째 EC429 jsonb 오류 + AD_REWARD_OVER_CAP(2) 기록', async () => {
  for (let i = 2; i <= 10; i++) {
    const r = await svcRpc('rpc_grant_ad_reward', [A, 'ad_tx_gem_' + String(1000 + i), 'gem']);
    assert(r.ok === true && r.used === i && r.cap === 10, 'gem #' + i + ' ' + JSON.stringify(r));
  }
  eq(Number((await one('select gems from public.profiles where id = $1', [A])).gems), 25 + 100, '10 × 10 gems');
  const over = await svcRpc('rpc_grant_ad_reward', [A, 'ad_tx_gem_9999', 'gem']);
  assert(isErr(over, 'EC429'), 'over cap error: ' + JSON.stringify(over));
  eq(await flagCount(A, 'AD_REWARD_OVER_CAP'), 1, 'over cap flag');
});
await test('기존 gold/gear/stat 상한 유지 · 잘못된 kind(gems) EC400 · rpc_ad_reward_status', async () => {
  const g = await svcRpc('rpc_grant_ad_reward', [B, 'ad_tx_gold_0001', 'gold']);
  eq([g.ok, g.kind, g.used, g.cap], [true, 'gold', 1, 5], 'gold grant');
  await expectErr(asService(() => one("select public.rpc_grant_ad_reward($1,'ad_tx_bad_kind','gems') as r", [B])), 'EC400');
  const st = await rpc(A, 'rpc_ad_reward_status', []);
  eq([st.ok, st.gem.used, st.gem.cap, st.gem.amount, st.gold.used], [true, 10, 10, 10, 0], 'status A');
  const stB = await rpc(B, 'rpc_ad_reward_status', []);
  eq([stB.gem.used, stB.gold.used], [0, 1], 'status B');
});
await test('ad_rewards kind CHECK 에 gem 허용 · gems 오타는 DB 제약도 거절', async () => {
  await expectErr(q("insert into public.ad_rewards (tx_id, user_id, kind, reward_date) values ('direct_00001', $1, 'gems', current_date)", [A]), '23514');
});

/* =====================================================================
   T5. 4종 던전 — 하루 3+2+2=7회 · 층 보상 서버 상한
   ===================================================================== */
console.log('\n[T5] 4종 던전 입장 7회 제한 · 층 보상');
const D = await mkUser('dungeon@test.local');
await rpc(D, 'rpc_set_nickname', ['던전러']);
await q('update public.profiles set gold = 5000000 where id = $1', [D]);

await test('무료 3회 소진 후 4회째 EC429 jsonb 오류 + DUNGEON_OVER_LIMIT(2) 기록', async () => {
  for (let i = 1; i <= 3; i++) {
    const r = await rpc(D, 'rpc_dungeon_enter', ['tower']);
    eq([r.ok, r.used, r.limit, r.remaining], [true, i, 3, 3 - i], 'free #' + i);
  }
  const over = await rpc(D, 'rpc_dungeon_enter', ['tower']);
  assert(isErr(over, 'EC429'), 'over: ' + JSON.stringify(over));
  eq(await flagCount(D, 'DUNGEON_OVER_LIMIT'), 1, 'over flag');
});
await test('골드 추가 2회(1,000,000 G × 2) → 입장 5회 · 3번째 골드 추가는 EC429 + 플래그', async () => {
  const b = await rpc(D, 'rpc_dungeon_buy_extra', ['tower']);
  eq([b.ok, b.cost, b.gold_extra, b.limit, b.remaining], [true, 1000000, 1, 4, 1], 'buy #1');
  const e1 = await rpc(D, 'rpc_dungeon_enter', ['tower']);
  eq([e1.ok, e1.used, e1.limit], [true, 4, 4], 'enter 4');
  const b2 = await rpc(D, 'rpc_dungeon_buy_extra', ['tower']);
  eq([b2.ok, b2.gold_extra, b2.limit, b2.remaining], [true, 2, 5, 1], 'buy #2');
  const e2 = await rpc(D, 'rpc_dungeon_enter', ['tower']);
  eq([e2.ok, e2.used, e2.limit], [true, 5, 5], 'enter 5');
  const b3 = await rpc(D, 'rpc_dungeon_buy_extra', ['tower']);
  assert(isErr(b3, 'EC429'), 'buy #3: ' + JSON.stringify(b3));
  eq(await flagCount(D, 'DUNGEON_OVER_LIMIT'), 2, 'gold extra over flag');
  eq(Number((await one('select gold from public.profiles where id = $1', [D])).gold), 3000000, '5,000,000 - 2,000,000');
});
await test('광고 추가 2회(골드 2회 소진 후) → 최대 7회 · 8회째 EC429 + 플래그', async () => {
  const ad1 = await rpc(D, 'rpc_dungeon_ad_extra', ['tower']);
  eq([ad1.ok, ad1.ad_extra, ad1.limit, ad1.remaining], [true, 1, 6, 1], 'ad extra #1');
  const e6 = await rpc(D, 'rpc_dungeon_enter', ['tower']);
  eq([e6.ok, e6.used, e6.limit, e6.remaining], [true, 6, 6, 0], 'enter 6');
  const ad2 = await rpc(D, 'rpc_dungeon_ad_extra', ['tower']);
  eq([ad2.ok, ad2.ad_extra, ad2.limit, ad2.remaining], [true, 2, 7, 1], 'ad extra #2');
  const e7 = await rpc(D, 'rpc_dungeon_enter', ['tower']);
  eq([e7.ok, e7.used, e7.limit, e7.remaining], [true, 7, 7, 0], 'enter 7');
  const over = await rpc(D, 'rpc_dungeon_enter', ['tower']);
  assert(isErr(over, 'EC429'), '8th enter: ' + JSON.stringify(over));
  const ad3 = await rpc(D, 'rpc_dungeon_ad_extra', ['tower']);
  assert(isErr(ad3, 'EC429'), 'ad #3: ' + JSON.stringify(ad3));
  eq(Number((await one('select used from public.dungeon_daily where user_id = $1 and dungeon = $2 and day = public._eclipse_kst_date()', [D, 'tower'])).used), 7, 'used 7');
});
await test('광고 추가는 골드 추가 소진 전에는 불가(EC409) · 4개 던전 입장권 독립', async () => {
  const U2 = await mkUser('dungeon2@test.local');
  await rpc(U2, 'rpc_set_nickname', ['던전둘']);
  await rpc(U2, 'rpc_dungeon_enter', ['gear']);
  await rpc(U2, 'rpc_dungeon_enter', ['gear']);
  await rpc(U2, 'rpc_dungeon_enter', ['gear']);
  const pre = await rpc(U2, 'rpc_dungeon_ad_extra', ['gear']);
  assert(isErr(pre, 'EC409') && /골드 추가/.test(pre.error.message), 'ad before gold: ' + JSON.stringify(pre));
  const g = await rpc(U2, 'rpc_dungeon_enter', ['gold']);
  eq([g.ok, g.used], [true, 1], 'gold dungeon independent');
});
await test('자정(KST) 리셋: 전날 행은 오늘 입장에 영향 없음', async () => {
  await q("update public.dungeon_daily set day = day - 1 where user_id = $1 and dungeon = 'tower'", [D]);
  const r = await rpc(D, 'rpc_dungeon_enter', ['tower']);
  eq([r.ok, r.used, r.limit, r.gold_extra, r.ad_extra], [true, 1, 3, 0, 0], 'new day reset');
});
await test('골드 부족 시 추가 입장 EC402', async () => {
  const U2 = await mkUser('dungeon3@test.local');
  await q('update public.profiles set gold = 10 where id = $1', [U2]);
  for (let i = 0; i < 3; i++) await rpc(U2, 'rpc_dungeon_enter', ['xp']);
  await expectErr(asUser(U2, () => one("select public.rpc_dungeon_buy_extra('xp') as r")), 'EC402');
});
await test('던전 층 보상: 1F 무한의 탑 최초 다이아 +10 · 순차 해금 위반은 DUNGEON_SKIP 플래그 · 재도전 25%', async () => {
  const U3 = await mkUser('dungeon4@test.local');
  await rpc(U3, 'rpc_set_nickname', ['등반가']);
  const skip = await rpc(U3, 'rpc_dungeon_claim_floor', ['tower', 2, true]);
  assert(isErr(skip, 'EC409'), 'skip: ' + JSON.stringify(skip));
  eq(await flagCount(U3, 'DUNGEON_SKIP'), 1, 'skip flag');
  const gems0 = Number((await one('select gems from public.profiles where id = $1', [U3])).gems);
  const f1 = await rpc(U3, 'rpc_dungeon_claim_floor', ['tower', 1, true]);
  eq([f1.ok, f1.first, f1.gems, f1.max_floor], [true, true, 10, 1], 'tower 1F first: ' + JSON.stringify(f1));
  assert(f1.xp > 0 && f1.gold === 0, 'xp only on tower first');
  const repeat = await rpc(U3, 'rpc_dungeon_claim_floor', ['tower', 1, true]);
  eq([repeat.ok, repeat.first, repeat.gems, repeat.trait_gain], [true, false, 0, 0], 'retry');
  assert(repeat.gold > 0 && repeat.xp > 0, 'retry 25% gold/xp');
  // 레벨업으로 다이아 +3 이 붙을 수 있으므로 층 보상 다이아(10)는 f1/f2 응답으로만 확인
  const afterGems = Number((await one('select gems from public.profiles where id = $1', [U3])).gems);
  eq(afterGems, gems0 + 10 + 3 * (Number(f1.level_up) + Number(repeat.level_up)), 'gems +10 floor + 3/levelup');
  const lose = await rpc(U3, 'rpc_dungeon_claim_floor', ['tower', 2, false]);
  eq([lose.ok, lose.win], [true, false], 'loss no reward');
});
await test('무한의 탑 10F 보스 특성 +1P (최대 5P) · 엘리트 9F 다이아 25', async () => {
  const U3 = await mkUser('dungeon5@test.local');
  await rpc(U3, 'rpc_set_nickname', ['보스헌터']);
  await q("insert into public.dungeon_progress (user_id, dungeon, max_floor) values ($1,'tower',8)", [U3]);
  const f9 = await rpc(U3, 'rpc_dungeon_claim_floor', ['tower', 9, true]);
  eq([f9.ok, f9.gems, f9.trait_gain], [true, 25, 0], '9F elite gems 25');
  await q("update public.dungeon_progress set max_floor = 9 where user_id = $1 and dungeon = 'tower'", [U3]);
  const f10 = await rpc(U3, 'rpc_dungeon_claim_floor', ['tower', 10, true]);
  eq([f10.ok, f10.gems, f10.trait_gain], [true, 0, 1], '10F boss trait +1');
  const tp = await one('select max_floor, trait_claimed from public.tower_progress where user_id = $1', [U3]);
  eq([tp.max_floor, tp.trait_claimed], [10, 1], 'tower_progress synced');
});
await test('골드 던전 50F = 1,800,000 G · 경험치 던전 1F = 210 XP · 장비 던전 아이템 생성 · 50F 최초 신화 확정', async () => {
  const U4 = await mkUser('dungeon6@test.local');
  await rpc(U4, 'rpc_set_nickname', ['보상러']);
  await q("insert into public.dungeon_progress (user_id, dungeon, max_floor) values ($1,'gold',49)", [U4]);
  const g50 = await rpc(U4, 'rpc_dungeon_claim_floor', ['gold', 50, true]);
  eq([g50.ok, Number(g50.gold), g50.max_floor], [true, 1800000, 50], 'gold 50F');
  const xp1 = await rpc(U4, 'rpc_dungeon_claim_floor', ['xp', 1, true]);
  eq([xp1.ok, Number(xp1.xp)], [true, 210], 'xp 1F');
  const gear1 = await rpc(U4, 'rpc_dungeon_claim_floor', ['gear', 1, true]);
  eq([gear1.ok, gear1.items, gear1.first], [true, 1, true], 'gear 1F item');
  const it = await one('select slot, grade, base_key, stats from public.items where id = $1', [gear1.item.id]);
  assert(it && it.grade >= 0 && it.grade <= 5 && it.slot, 'item row created: ' + JSON.stringify(it));
  await q("update public.dungeon_progress set max_floor = 49, claimed50 = false where user_id = $1 and dungeon = 'gear'", [U4]);
  const gear50 = await rpc(U4, 'rpc_dungeon_claim_floor', ['gear', 50, true]);
  eq([gear50.ok, gear50.items, gear50.bonus_mythic, gear50.claimed50], [true, 2, true, true], 'gear 50F mythic bonus');
  const myth = await one('select count(*)::int as n from public.items where owner_id = $1 and grade = 5', [U4]);
  eq(myth.n, 1, 'mythic grade 5 item created');
});
await test('잘못된 던전/층 → EC400', async () => {
  await expectErr(asUser(D, () => one("select public.rpc_dungeon_enter('castle') as r")), 'EC400');
  await expectErr(asUser(D, () => one("select public.rpc_dungeon_claim_floor('tower', 51, true) as r")), 'EC400');
  await expectErr(asUser(D, () => one("select public.rpc_dungeon_claim_floor('tower', 0, true) as r")), 'EC400');
});

/* =====================================================================
   T6. 오프라인 보상 — 시간 상한 · 시간 조작/중복 차단
   ===================================================================== */
console.log('\n[T6] 오프라인 보상 상한 · 시간 조작 차단');
const O = await mkUser('offline@test.local');
await rpc(O, 'rpc_set_nickname', ['오프라인']);
await q("update public.profiles set best_stage = 5, last_seen_at = now() - interval '2 hours', last_offline_at = null where id = $1", [O]);

await test('2시간 오프라인 → capped_sec 7200 · gold/xp 50% 계산 지급 · 지갑/원장 기록', async () => {
  const before = await one('select gold, xp from public.profiles where id = $1', [O]);
  const r = await rpc(O, 'rpc_claim_offline_reward', [null]);
  eq([r.ok, r.capped, r.capped_sec], [true, false, 7200], 'offline 2h: ' + JSON.stringify(r));
  assert(r.gold > 0 && r.xp > 0 && r.elapsed_sec >= 7190 && r.elapsed_sec <= 7210, 'rewards derived from 7200s');
  const after = await one('select gold, xp, level, last_offline_at from public.profiles where id = $1', [O]);
  assert(Number(after.gold) > Number(before.gold), 'gold increased');
  assert(after.last_offline_at !== null, 'last_offline_at set');
  const led = await one("select delta, reason from public.wallet_ledger where user_id = $1 order by id desc limit 1", [O]);
  eq([Number(led.delta), led.reason], [Number(r.gold), 'offline_reward'], 'ledger offline');
  const orow = await one('select capped_sec, gold, xp from public.offline_rewards where user_id = $1 order by id desc limit 1', [O]);
  eq([orow.capped_sec, Number(orow.gold), Number(orow.xp)], [7200, Number(r.gold), Number(r.xp)], 'offline_rewards row');
});
await test('즉시 재수령(5분 미만) → EC409 jsonb 오류 + OFFLINE_DUPLICATE(2) 기록', async () => {
  const r = await rpc(O, 'rpc_claim_offline_reward', [null]);
  assert(isErr(r, 'EC409'), 'duplicate: ' + JSON.stringify(r));
  eq(await flagCount(O, 'OFFLINE_DUPLICATE'), 1, 'duplicate flag');
});
await test('24시간 초과 오프라인 → capped_sec 86400 상한', async () => {
  await q("update public.profiles set last_seen_at = now() - interval '72 hours', last_offline_at = null where id = $1", [O]);
  const r = await rpc(O, 'rpc_claim_offline_reward', [null]);
  eq([r.ok, r.capped, r.capped_sec], [true, true, 86400], '72h capped');
  assert(r.elapsed_sec > 259000, 'raw elapsed ~72h');
});
await test('미래 시각 클라이언트 → EC422 jsonb 오류 + TIME_MANIPULATION(4) · 롤백 시각도 차단', async () => {
  await q("update public.profiles set last_seen_at = now() - interval '3 hours', last_offline_at = null where id = $1", [O]);
  const future = await rpc(O, 'rpc_claim_offline_reward', [new Date(Date.now() + 3600 * 1000).toISOString()]);
  assert(isErr(future, 'EC422'), 'future: ' + JSON.stringify(future));
  const rollback = await rpc(O, 'rpc_claim_offline_reward', [new Date(Date.now() - 6 * 3600 * 1000).toISOString()]);
  assert(isErr(rollback, 'EC422'), 'rollback: ' + JSON.stringify(rollback));
  eq(await flagCount(O, 'TIME_MANIPULATION'), 2, 'time flags');
  // 정상 서버 기준 경과는 여전히 청구 가능 (플래그 기록과 별개)
  const ok = await rpc(O, 'rpc_claim_offline_reward', [null]);
  eq(ok.ok, true, 'server elapsed still claimable');
});
await test('rpc_heartbeat — 서버 시각 반환 · 5분 이상 어긋난 client_now 는 TIME_MANIPULATION(3) 기록', async () => {
  const hb = await rpc(B, 'rpc_heartbeat', [null]);
  eq([hb.ok, hb.nickname], [true, '나래'], 'heartbeat');
  assert(!!hb.server_now, 'server_now');
  const bad = await rpc(B, 'rpc_heartbeat', [new Date(Date.now() + 10 * 60 * 1000).toISOString()]);
  eq(bad.ok, true, 'heartbeat still ok');
  eq(await flagCount(B, 'TIME_MANIPULATION'), 1, 'heartbeat time flag');
});

/* =====================================================================
   T7. 실유저 결투장 — 스냅샷 · 매칭 · 순위 교환 · 레이팅 · 주간 정산
   ===================================================================== */
console.log('\n[T7] 실유저 결투장 (스냅샷 매칭 · 순위 교환 · 주간 정산)');
const P1 = await mkUser('p1@test.local');
const P2 = await mkUser('p2@test.local');
const P3 = await mkUser('p3@test.local');
await rpc(P1, 'rpc_set_nickname', ['검투사일']);
await rpc(P2, 'rpc_set_nickname', ['검투사이']);
await rpc(P3, 'rpc_set_nickname', ['검투사삼']);

await test('시즌 오픈 전(before 2027-01-04 KST): begin_match EC423 잠금 · view.open=false', async () => {
  const v = await rpc(P1, 'rpc_pvp_view', []);
  eq(v.open, false, 'locked before open');
  await rpc(P1, 'rpc_pvp_set_defense', [snapshot('assassin', 10000), 10000, 'assassin', 20]);
  await expectErr(asUser(P1, () => one('select public.rpc_pvp_begin_match($1) as r', [P2])), 'EC423', 'DB 종합중');
});
await test('스냅샷 검증 — 빈 파티/잘못된 직업/과대 크기/잘못된 cp → EC400', async () => {
  await expectErr(asUser(P1, () => one("select public.rpc_pvp_set_defense('{\"heroes\":[]}'::jsonb, 1000, 'assassin', 10) as r")), 'EC400');
  await expectErr(asUser(P1, () => one("select public.rpc_pvp_set_defense('{\"heroes\":[{\"cls\":\"mage\"}]}'::jsonb, 1000, 'assassin', 10) as r")), 'EC400');
  await expectErr(asUser(P1, () => one("select public.rpc_pvp_set_defense('{\"heroes\":[{\"cls\":\"assassin\"}]}'::jsonb, -1, 'assassin', 10) as r")), 'EC400');
  const big = { job: 'assassin', heroes: [{ cls: 'assassin' }], pad: 'x'.repeat(17000) };
  await expectErr(asUser(P1, () => one('select public.rpc_pvp_set_defense($1::jsonb, 1000, $2, 10) as r', [JSON.stringify(big), 'assassin'])), 'EC400');
});
await test('닉네임 없는 유저는 방어 파티 등록 불가(EC409)', async () => {
  const NN = await mkUser('nonick@test.local');
  await expectErr(asUser(NN, () => one('select public.rpc_pvp_set_defense($1::jsonb, 1000, $2, 10) as r', [JSON.stringify(snapshot()), 'assassin'])), 'EC409');
});

// 시즌 오픈 (테스트 상수만 과거로 변경)
await q("update public.game_constants set value = '2026-12-01T00:00:00+09:00' where key = 'pvp_open_at_kst'");

await test('실유저 3명 방어 파티 등록 → 순위 1·2·3 배정 (하한은 맨 아래부터) · view 후보/전체 목록', async () => {
  const r2 = await rpc(P2, 'rpc_pvp_set_defense', [snapshot('vanguard', 9000), 9000, 'vanguard', 19]);
  const r3 = await rpc(P3, 'rpc_pvp_set_defense', [snapshot('arcanist', 8000), 8000, 'arcanist', 18]);
  eq([r2.ok, r2.rank], [true, 2], 'P2 rank 2');
  eq([r3.ok, r3.rank], [true, 3], 'P3 rank 3');
  const v3 = await rpc(P3, 'rpc_pvp_view', []);
  eq(v3.open, true, 'open');
  eq(v3.my.rank, 3, 'my rank 3');
  eq(v3.near.map((x: any) => x.user_id).includes(P1), true, 'near includes P1');
  eq(v3.near.map((x: any) => x.user_id).includes(P2), true, 'near includes P2');
  eq(v3.near.length, 2, 'near count 2 (no self)');
  assert(v3.rows.length === 3 && v3.rows[0].rank === 1 && v3.rows[0].nickname === '검투사일', 'rows top3: ' + JSON.stringify(v3.rows));
  eq(v3.rows.find((x: any) => x.is_me).user_id, P3, 'is_me row');
  // 후보 행에는 스냅샷 본문을 싣지 않는다 (begin_match 응답에만)
  assert(!('snapshot' in v3.near[0]), 'near has no snapshot body');
});
await test('본인 도전/미등록 유저 도전 → EC400/EC404', async () => {
  await expectErr(asUser(P3, () => one('select public.rpc_pvp_begin_match($1) as r', [P3])), 'EC400');
  const U = await mkUser('nopvp@test.local');
  await expectErr(asUser(P3, () => one('select public.rpc_pvp_begin_match($1) as r', [U])), 'EC404');
});
await test('begin_match → 상대 3인 스냅샷·match_id 발급(도전 횟수 미차감) · finish 승리 → 순위 교환 + 레이팅 +24', async () => {
  const b = await rpc(P3, 'rpc_pvp_begin_match', [P1]);
  eq([b.ok, b.my.daily_used, b.my.daily_remaining], [true, 0, 5], 'begin no daily consume');
  eq(b.opponent.rank, 1, 'opponent rank 1');
  eq(b.opponent.snapshot.heroes.length, 3, 'snapshot 3 heroes');
  eq(b.opponent.nickname, '검투사일', 'opponent nickname');
  eq(Number((await one('select daily_used from public.pvp_rankings where user_id = $1', [P3])).daily_used), 0, 'still 0 before finish');
  const fin = await rpc(P3, 'rpc_pvp_finish_match', [b.match_id, true]);
  eq([fin.ok, fin.victory, fin.rank_before, fin.rank_after, fin.delta, fin.rating_after, fin.daily_used, fin.daily_remaining],
     [true, true, 3, 1, 24, 1024, 1, 4], 'finish win: ' + JSON.stringify(fin));
  eq(Number(fin.weekly_gold), 100000000, 'rank1 weekly gold 1억');
  const r1 = await one('select rank, rating, losses from public.pvp_rankings where user_id = $1', [P1]);
  eq([r1.rank, r1.rating, r1.losses], [3, 1000, 1], 'P1 dropped to rank 3');
  const m = await one('select status, victory, rating_delta, rank_before, rank_after, rating_after, opponent_id from public.pvp_matches where id = $1', [b.match_id]);
  eq([m.status, m.victory, m.rating_delta, m.rank_before, m.rank_after, m.rating_after, m.opponent_id], ['done', true, 24, 3, 1, 1024, P1], 'match row');
});
await test('같은 match 재기록(리플레이) → EC409 jsonb 오류 + PVP_MATCH_REPLAY(3) · 남의 match 조작 → EC403 + PVP_MATCH_HIJACK(4)', async () => {
  const b = await rpc(P2, 'rpc_pvp_begin_match', [P1]);
  const replayBefore = await one('select status from public.pvp_matches where id = $1', [b.match_id]);
  eq(replayBefore.status, 'pending', 'pending match');
  // P3 이 P2의 match 를 기록하려 시도
  const hij = await rpc(P3, 'rpc_pvp_finish_match', [b.match_id, true]);
  assert(isErr(hij, 'EC403'), 'hijack: ' + JSON.stringify(hij));
  eq(await flagCount(P3, 'PVP_MATCH_HIJACK'), 1, 'hijack flag');
  // P2 정상 기록 후 재기록
  const ok = await rpc(P2, 'rpc_pvp_finish_match', [b.match_id, false]);
  eq([ok.ok, ok.victory, ok.delta, ok.rating_after, ok.rank_after], [true, false, -8, 992, 2], 'defeat -8 rank stays: ' + JSON.stringify(ok));
  const rep = await rpc(P2, 'rpc_pvp_finish_match', [b.match_id, true]);
  assert(isErr(rep, 'EC409'), 'replay: ' + JSON.stringify(rep));
  eq(await flagCount(P2, 'PVP_MATCH_REPLAY'), 1, 'replay flag');
});
await test('하루 도전 5회 제한 → 6회째 begin_match EC429', async () => {
  // P3 는 이미 1회 사용 · 4회 더 승리/패배 기록해 5회 소진
  for (let i = 0; i < 4; i++) {
    const b = await rpc(P3, 'rpc_pvp_begin_match', [P2]);
    const f = await rpc(P3, 'rpc_pvp_finish_match', [b.match_id, false]);
    eq(f.ok, true, 'challenge ' + (i + 2));
  }
  eq(Number((await one('select daily_used from public.pvp_rankings where user_id = $1', [P3])).daily_used), 5, 'daily used 5');
  await expectErr(asUser(P3, () => one('select public.rpc_pvp_begin_match($1) as r', [P2])), 'EC429', '오늘의 도전');
});
await test('주간 정산: 지난 주 종료 → rpc_pvp_settle_week 가 pending 생성 → rpc_pvp_claim_weekly 골드 입금 · 중복 수령 차단', async () => {
  // 이번 주 → 지난 주(시즌 오픈 주 이후)로 되돌려 롤오버 정산 simulate
  const cur = await one('select week_key, rank from public.pvp_rankings where user_id = $1', [P3]);
  const prevWeek = '2026-12-21';   // 오픈 주(2026-11-30) 이후 · 현재 주(2026-12-28) 이전
  await q("update public.pvp_rankings set week_key = $2, last_settled_week = null, pending_week = null, pending_gold = 0, claimed_weeks = '{}'::jsonb where user_id = $1", [P3, prevWeek]);
  const st = await rpc(P3, 'rpc_pvp_settle_week', []);
  eq([st.ok, st.settled], [true, true], 'settle');
  assert(st.pending && st.pending.week === prevWeek && Number(st.pending.gold) > 0, 'pending: ' + JSON.stringify(st.pending));
  eq(st.week_key, cur.week_key, 'rolled to current week');
  const goldBefore = Number((await one('select gold from public.profiles where id = $1', [P3])).gold);
  const claim = await rpc(P3, 'rpc_pvp_claim_weekly', []);
  eq([claim.ok, Number(claim.gold), claim.week], [true, Number(st.pending.gold), prevWeek], 'claim response');
  const goldAfter = Number((await one('select gold from public.profiles where id = $1', [P3])).gold);
  eq(goldAfter, goldBefore + Number(st.pending.gold), 'gold credited');
  await expectErr(asUser(P3, () => one('select public.rpc_pvp_claim_weekly() as r')), 'EC409');
  const st2 = await rpc(P3, 'rpc_pvp_settle_week', []);
  eq([st2.settled, st2.pending], [false, null], 'no double settlement');
});
await test('시즌 오픈 전 주의 주간은 정산하지 않는다 (유령 500,000 G 방지)', async () => {
  await q("update public.game_constants set value = '2027-01-04T00:00:00+09:00' where key = 'pvp_open_at_kst'");
  await q("update public.pvp_rankings set week_key = '2026-12-21', last_settled_week = null, pending_week = null, pending_gold = 0, claimed_weeks = '{}'::jsonb where user_id = $1", [P1]);
  const st = await rpc(P1, 'rpc_pvp_settle_week', []);
  eq([st.ok, st.settled, st.pending], [true, false, null], 'pre-season week not settled');
  // 원복
  await q("update public.game_constants set value = '2026-12-01T00:00:00+09:00' where key = 'pvp_open_at_kst'");
});
await test('주간 보상 계단: 1위 1억 · 2위 6천만 · 3위 4천만 · 4~10위 2천만 · 11~30위 800만 · 31~100위 300만 · 101위+ 50만', async () => {
  const g = await one("select public._eclipse_pvp_weekly_gold(1) a, public._eclipse_pvp_weekly_gold(2) b, public._eclipse_pvp_weekly_gold(3) c, public._eclipse_pvp_weekly_gold(10) d, public._eclipse_pvp_weekly_gold(11) e, public._eclipse_pvp_weekly_gold(30) f, public._eclipse_pvp_weekly_gold(31) g, public._eclipse_pvp_weekly_gold(100) h, public._eclipse_pvp_weekly_gold(101) i");
  eq([g.a, g.b, g.c, g.d, g.e, g.f, g.g, g.h, g.i].map(Number), [100000000, 60000000, 40000000, 20000000, 8000000, 8000000, 3000000, 3000000, 500000], 'weekly tiers');
});

/* =====================================================================
   T8. 실유저 랭킹 TOP 100 — cp / level / tower + 본인 순위
   ===================================================================== */
console.log('\n[T8] 실유저 랭킹 TOP 100 (3종 탭)');
const R1 = await mkUser('r1@test.local');
const R2 = await mkUser('r2@test.local');
const R3 = await mkUser('r3@test.local');
await rpc(R1, 'rpc_set_nickname', ['랭크일']);
await rpc(R2, 'rpc_set_nickname', ['랭크이']);
await rpc(R3, 'rpc_set_nickname', ['랭크삼']);

await test('rpc_sync_rank_profile — 직업·전투력 동기화 · 잘못된 직업 EC400 · CP_JUMP(3) 플래그', async () => {
  const r1 = await rpc(R1, 'rpc_sync_rank_profile', ['berserker', 45000]);
  eq([r1.ok, r1.job, Number(r1.cp_peak), r1.level], [true, 'berserker', 45000, 1], 'sync R1');
  const r2 = await rpc(R2, 'rpc_sync_rank_profile', ['arcanist', 30000]);
  eq([r2.ok, r2.job, Number(r2.cp_peak)], [true, 'arcanist', 30000], 'sync R2');
  const r3 = await rpc(R3, 'rpc_sync_rank_profile', ['vanguard', 120000]);
  eq([r3.ok, r3.job], [true, 'vanguard'], 'sync R3');
  eq(await flagCount(R3, 'CP_JUMP'), 1, 'CP_JUMP flagged (> prev*10 & > 100k)');
  await expectErr(asUser(R1, () => one("select public.rpc_sync_rank_profile('mage', 1000) as r")), 'EC400');
});
await test('탭 cp — 실유저 전투력 내림차순 TOP 100 · 본인 행(is_me) + me.rank', async () => {
  const top = await rpc(R1, 'rpc_ranking_top', ['cp', 100]);
  eq([top.ok, top.tab], [true, 'cp'], 'cp top');
  const mine = top.rows.filter((x: any) => ['랭크일', '랭크이', '랭크삼'].includes(x.nickname));
  eq(mine.map((x: any) => x.nickname), ['랭크삼', '랭크일', '랭크이'], 'cp order');
  assert(Number(top.rows[0].value) >= Number(top.rows[top.rows.length - 1].value), 'sorted desc');
  assert(top.rows.every((x: any) => Number.isInteger(x.rank) && x.rank >= 1 && typeof x.nickname === 'string' && typeof x.job === 'string'), 'row shape');
  eq(top.rows.find((x: any) => x.user_id === R1).is_me, true, 'is_me');
  eq([top.me.user_id, top.me.nickname, top.me.job, Number(top.me.value), top.me.in_top], [R1, '랭크일', 'berserker', 45000, true], 'me');
});
await test('탭 level — 레벨 내림차순 · 탭 tower — 최고층(0층 제외) 내림차순', async () => {
  await q('update public.profiles set level = 40, xp = 0 where id = $1', [R2]);
  await q('update public.profiles set level = 25, xp = 0 where id = $1', [R3]);
  const lv = await rpc(R2, 'rpc_ranking_top', ['level', 100]);
  eq(lv.tab, 'level', 'level tab');
  const lvMine = lv.rows.filter((x: any) => x.user_id === R2 || x.user_id === R3);
  eq(lvMine.map((x: any) => [x.nickname, Number(x.value)]), [['랭크이', 40], ['랭크삼', 25]], 'level order');
  eq([lv.me.user_id, Number(lv.me.value)], [R2, 40], 'level me');
  // 탑: dungeon_progress('tower') max_floor R1=12, R2=7 · R3 없음(0 → 목록 제외)
  await q("insert into public.dungeon_progress (user_id, dungeon, max_floor) values ($1,'tower',12) on conflict (user_id, dungeon) do update set max_floor = 12", [R1]);
  await q("insert into public.dungeon_progress (user_id, dungeon, max_floor) values ($1,'tower',7) on conflict (user_id, dungeon) do update set max_floor = 7", [R2]);
  const tw = await rpc(R3, 'rpc_ranking_top', ['tower', 100]);
  eq(tw.tab, 'tower', 'tower tab');
  const twMine = tw.rows.filter((x: any) => x.user_id === R1 || x.user_id === R2 || x.user_id === R3);
  eq(twMine.map((x: any) => [x.nickname, Number(x.value)]), [['랭크일', 12], ['랭크이', 7]], 'tower order (0층 제외)');
  eq([tw.me.user_id, Number(tw.me.value), tw.me.in_top], [R3, 0, false], 'tower me honest 0');
  assert(tw.me.rank > tw.total, 'unranked me rank = total + 1');
});
await test('TOP 100 제한(limit) · 탭 값 상한 · 잘못된 탭 EC400 · anon EC401/42501', async () => {
  const t1 = await rpc(R1, 'rpc_ranking_top', ['cp', 1]);
  eq(t1.rows.length, 1, 'limit 1 row');
  eq(t1.me.user_id, R1, 'me still returned outside top limit');
  const tBig = await rpc(R1, 'rpc_ranking_top', ['cp', 9999]);
  eq(tBig.limit, 100, 'limit clamped 100');
  await expectErr(asUser(R1, () => one("select public.rpc_ranking_top('gold', 100) as r")), 'EC400');
  await expectErr(asAnon(() => one("select public.rpc_ranking_top('cp', 100) as r")), '42501');
});
await test('닉네임 없는 유저는 랭킹 me=null · 아직 기록 없는 유저도 me 정직 표시', async () => {
  const NN = await mkUser('ranknonick@test.local');
  const top = await rpc(NN, 'rpc_ranking_top', ['level', 100]);
  eq(top.me, null, 'no nickname → me null');
  assert(!top.rows.some((x: any) => x.user_id === NN), 'no nickname row excluded');
  const NEW = await mkUser('ranknew@test.local');
  await rpc(NEW, 'rpc_set_nickname', ['신규유저']);
  const top2 = await rpc(NEW, 'rpc_ranking_top', ['cp', 100]);
  eq([top2.me.nickname, Number(top2.me.value), top2.me.in_top], ['신규유저', 0, false], 'new user me');
});

/* =====================================================================
   T9. 거래소 장비 스냅샷 등록 (rpc_list_gear_snapshot) + 기존 구매/취소 호환
   ===================================================================== */
console.log('\n[T9] 장비 스냅샷 등록 · 구매 · 취소');
const S1 = await mkUser('seller@test.local');
const S2 = await mkUser('buyer@test.local');
await rpc(S1, 'rpc_set_nickname', ['판매자']);
await rpc(S2, 'rpc_set_nickname', ['구매자']);
await q('update public.profiles set gold = 5000000 where id = $1', [S1]);
await q('update public.profiles set gold = 5000000 where id = $1', [S2]);
const gearSnap = { slot: 'weapon', baseKey: '심연의 대검', grade: 3, enh: 2, ilvl: 20, bonus: [{ k: 'str', v: 12 }, { k: 'dex', v: 8 }], skill: { id: 'flame', lv: 1 }, name: '용맹한 심연의 대검' };

await test('영웅 미만(grade 2) 스냅샷 → HERO_GRADE_REQUIRED jsonb · 잘못된 부위/가격 EC400', async () => {
  const low = await rpc(S1, 'rpc_list_gear_snapshot', [{ ...gearSnap, grade: 2 }, 10000]);
  assert(low.ok === false && low.error.code === 'HERO_GRADE_REQUIRED', 'low grade: ' + JSON.stringify(low));
  await expectErr(asUser(S1, () => one('select public.rpc_list_gear_snapshot($1::jsonb, 10000) as r', [JSON.stringify({ ...gearSnap, slot: 'hat' })])), 'EC400');
  await expectErr(asUser(S1, () => one('select public.rpc_list_gear_snapshot($1::jsonb, 50) as r', [JSON.stringify(gearSnap)])), 'EC400');
});
let gearListingId = '';
await test('등록 → items/market_listings active 생성 · 수수료 5%(500 G) 선납 차감 · 원장 기록', async () => {
  const r = await rpc(S1, 'rpc_list_gear_snapshot', [gearSnap, 10000]);
  eq([r.ok, Number(r.price), Number(r.fee), Number(r.net), Number(r.gold)], [true, 10000, 500, 9500, 4999500], 'list gear: ' + JSON.stringify(r));
  gearListingId = r.listing_id;
  const l = await one('select status, price, seller_id, seller_nickname, item_id from public.market_listings where id = $1', [gearListingId]);
  eq([l.status, Number(l.price), l.seller_id, l.seller_nickname], ['active', 10000, S1, '판매자'], 'market_listings row');
  const it = await one('select slot, base_key, grade, enhance, is_listed, stats from public.items where id = $1', [l.item_id]);
  eq([it.slot, it.base_key, it.grade, it.enhance, it.is_listed, it.stats.bonus.length, it.stats.ilvl], ['weapon', '심연의 대검', 3, 2, true, 2, 20], 'items row');
  const led = await one("select delta, reason from public.wallet_ledger where user_id = $1 order by id desc limit 1", [S1]);
  eq([Number(led.delta), led.reason], [-500, 'exchange_list_fee'], 'fee ledger');
});
await test('다른 유저 구매 → 10% 판매 수수료 · 아이템 이전 · 다시 등록 불가(이미 판매)', async () => {
  const r = await rpc(S2, 'rpc_buy_listing', [gearListingId]);
  eq([r.ok, Number(r.price), Number(r.sale_fee), Number(r.seller_payout), Number(r.gold)], [true, 10000, 1000, 9000, 4990000], 'buy: ' + JSON.stringify(r));
  eq(r.item.base_key, '심연의 대검', 'item returned');
  const it = await one('select owner_id, is_listed, source from public.items where id = $1', [r.item.id]);
  eq([it.owner_id, it.is_listed, it.source], [S2, false, 'market'], 'item transferred');
  eq(Number((await one('select gold from public.profiles where id = $1', [S1])).gold), 4999500 + 9000, 'seller payout 90%');
  await expectErr(asUser(S2, () => one('select public.rpc_buy_listing($1) as r', [gearListingId])), 'EC409', '이미 판매');
});
await test('등록 취소 → items.is_listed 해제 · market_listings cancelled', async () => {
  const r = await rpc(S1, 'rpc_list_gear_snapshot', [gearSnap, 20000]);
  eq(r.ok, true, 'list #2');
  const c = await rpc(S1, 'rpc_cancel_listing', [r.listing_id]);
  eq([c.ok, c.status], [true, 'cancelled'], 'cancel');
  const it = await one('select is_listed from public.items where id = $1', [r.item_id]);
  eq(it.is_listed, false, 'is_listed cleared');
});

/* =====================================================================
   결과
   ===================================================================== */
console.log('\n=== v110_server_authority_test: PASS ' + passed + ' / FAIL ' + failed + ' ===');
for (const f of failures) console.log('  FAILED: ' + f);
if (failed > 0) Deno.exit(1);
