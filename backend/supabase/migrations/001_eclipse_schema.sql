-- =====================================================================
--  에클립스 크로니클 (Eclipse Chronicle) — 001_eclipse_schema.sql
--  서버 권위(Server-Authoritative) 스키마 · RLS · 시드 데이터
--  대상: Supabase (PostgreSQL 15+)  /  실행: Supabase SQL Editor 1회
-- ---------------------------------------------------------------------
--  설계 원칙
--   1) 클라이언트는 어떤 테이블에도 INSERT/UPDATE/DELETE 를 직접 못 한다.
--      (권한 REVOKE + RLS 정책 없음 → SELECT 일부만 허용)
--   2) 골드 · 아이템 · 강화 · 거래소 · 광고 보상의 모든 변경은
--      002_eclipse_rpcs.sql 의 SECURITY DEFINER RPC 로만 일어난다.
--   3) stage_config / item_pool / game_constants 는 chaos-v3/js/data.js 의
--      실제 수치(60스테이지 경험치·골드·드롭 가중치·권장 CP·등급·광고 상한)를
--      그대로 옮긴 서버 사본이다. (tools/gen_stage_seed.mjs 로 자동 생성)
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. 공통 상수 (변경 불가 참조 테이블)
-- ---------------------------------------------------------------------
create table if not exists public.game_constants (
  key   text primary key,
  value text not null
);

create table if not exists public.stage_config (
  stage_id   smallint primary key check (stage_id between 0 and 59),
  region     smallint not null check (region between 0 and 5),
  sub        smallint not null check (sub between 1 and 10),
  is_boss    boolean  not null default false,
  lvl        numeric(6,2) not null check (lvl > 0),
  rec_lvl    smallint not null check (rec_lvl >= 1),
  xp         integer  not null check (xp > 0),
  gold       integer  not null check (gold > 0),
  drops      numeric[] not null check (array_length(drops, 1) = 6),
  boss_min   smallint not null check (boss_min between 0 and 5),
  rec_cp     integer  not null check (rec_cp > 0),
  -- 2026-12-28 지옥 전용 드랍 곡선(일반~신화 6등급 가중치, 합 100) — 노멀/하드는 drops + 난이도 시프트 + 절대 게이트
  hell_drops numeric[] not null default array[0,0,0,0,0,0]::numeric[] check (array_length(hell_drops, 1) = 6)
);

-- 2026-12-28 베이스 티어 분리: tier 1 = 노멀 전용 · tier 2 = 하드 전용 · tier 3 = 지옥 전용
--   (구 region 기반 풀은 폐기 — 난이도별 전용 베이스만 드랍한다. TIER_POOLS 와 1:1)
create table if not exists public.item_pool (
  tier      smallint not null check (tier between 1 and 3),
  slot      text not null check (slot in ('weapon','armor','helm','shield','ring','boots')),
  base_keys text[] not null check (array_length(base_keys, 1) >= 1),
  primary key (tier, slot)
);

-- ---------------------------------------------------------------------
-- 1. profiles — 유저별 게임 상태 (골드·보석·스탯포인트·레벨·최고전투력·거래정지)
-- ---------------------------------------------------------------------
create table if not exists public.profiles (
  id             uuid primary key references auth.users(id) on delete cascade,
  -- 닉네임: 한글/영문/숫자 2~10자. 가입 직후에는 null 이고 rpc_set_nickname 으로 설정한다.
  nickname       text unique check (nickname is null or nickname ~ '^[가-힣A-Za-z0-9]{2,10}$'),
  gold           bigint not null default 1800 check (gold >= 0 and gold <= 1000000000000000000),
  gems           integer not null default 25 check (gems >= 0),
  stat_points    integer not null default 0 check (stat_points >= 0),
  level          smallint not null default 1 check (level between 1 and 100),   -- 2026-12-28: 레벨 = 특성 포인트 (Lv.100 = 100 P)
  xp             bigint not null default 0 check (xp >= 0),
  -- 2026-12-29 가방 골드 확장: 0 = 기본 30칸(BAG_BASE), 1회(+10칸)마다 +1, 최대 27 = 300칸(BAG_CAP)
  bag_expansions smallint not null default 0 check (bag_expansions between 0 and 27),
  -- 2026-12-28 파괴방지석 완전 삭제: stones 컬럼 제거 (강화 실패 3분기: 유지 70% · 하락 20% · 파괴 10%)
  cp_peak        bigint not null default 0 check (cp_peak >= 0),           -- 역대 최고 파티 전투력
  cleared_stages smallint[] not null default '{}',                         -- 클리어한 스테이지 id 목록
  best_stage     smallint not null default -1 check (best_stage between -1 and 59),
  cleared_count  smallint not null default 0 check (cleared_count between 0 and 60),
  trade_banned   boolean not null default false,                           -- 거래소 이용 정지
  ban_reason     text,
  risk_score     integer not null default 0 check (risk_score >= 0),       -- 이상 행동 누적 점수
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

-- 대소문자만 다른 사칭 닉네임도 금지 (Abc / abc 충돌)
create unique index if not exists profiles_nickname_lower_idx
  on public.profiles (lower(nickname)) where nickname is not null;

-- ---------------------------------------------------------------------
-- 2. items — 서버가 발급하는 장비 (UUID id)
--    stats(jsonb): { "bonus":[{"k":"str","v":12},...], "skill":{"id":"flame","lv":1}|null, "ilvl": n }
-- ---------------------------------------------------------------------
create table if not exists public.items (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null references public.profiles(id) on delete cascade,
  slot       text not null check (slot in ('weapon','armor','helm','shield','ring','boots')),
  base_key   text not null check (char_length(base_key) between 1 and 30),
  grade      smallint not null check (grade between 0 and 5),
  enhance    smallint not null default 0 check (enhance between 0 and 15),
  stats      jsonb not null default '{}'::jsonb check (jsonb_typeof(stats) = 'object'),
  is_listed  boolean not null default false,
  equipped   boolean not null default false,
  source     text not null default 'battle' check (source in ('starter','battle','ad','market')),
  created_at timestamptz not null default now()
);

create index if not exists items_owner_idx on public.items (owner_id, created_at desc);
create index if not exists items_bag_idx   on public.items (owner_id) where equipped = false and is_listed = false;

-- ---------------------------------------------------------------------
-- 3. market_listings — 거래소 매물
--    item_id UNIQUE → 같은 장비의 중복 등록을 DB 제약으로 원천 차단.
--    (취소/판매된 행은 남아 있고, 재등록 시 같은 행을 다시 active 로 되돌린다)
-- ---------------------------------------------------------------------
create table if not exists public.market_listings (
  id              uuid primary key default gen_random_uuid(),
  seller_id       uuid not null references public.profiles(id) on delete cascade,
  seller_nickname text not null check (char_length(seller_nickname) between 1 and 10),
  item_id         uuid not null unique references public.items(id) on delete cascade,
  price           bigint not null check (price >= 100 and price <= 99999999),
  status          text not null default 'active' check (status in ('active','sold','cancelled')),
  created_at      timestamptz not null default now(),
  sold_at         timestamptz,
  sold_to         uuid references public.profiles(id) on delete set null,
  -- 2026-12-28 장비 판매 수수료 10%: 구매자 price 100% 지불 · 판매자 price - sale_fee(실수령 90%) 입금
  sale_fee        bigint not null default 0 check (sale_fee >= 0),
  seller_payout   bigint not null default 0 check (seller_payout >= 0),
  cancelled_at    timestamptz
);

create index if not exists market_listings_active_idx on public.market_listings (status, created_at desc);
create index if not exists market_listings_seller_idx on public.market_listings (seller_id, status);

-- ---------------------------------------------------------------------
-- 3-B. hero_market_listings — 메인 캐릭터(주인공) 거래소 매물 (v3 최신 규칙 · 2026-12-28 대여 개편)
--    · 고용 NPC 용병은 등록 불가 — rpc_list_main_hero 가 MAIN_HERO_ONLY 로 차단
--    · 판매자당 활성 매물은 1개(메인 캐릭터는 1명) — partial unique index 로 원천 차단
--    · [2026-12-28] 등록 기간 3일(72시간) · 등록 기간 내 무제한 고용(1회성 판매 없음) · 고용 1회 사용 기간 24시간
--      - expires_at: 등록 시점 + 3일 (now() + interval '3 days') — 지나면 expired
--      - hire_count: 누적 고용 횟수 · total_earned: 누적 총 고용비(100%) · hire_fee_total: 누적 수령 수수료(10%) · unclaimed_gold: 미수령 실수령액(90%)
--      - 고용 1회마다 rpc_hire_hero_listing 이 hire_count+1 · total_earned += price · hire_fee_total += floor(price*0.10) · unclaimed_gold += price - floor(price*0.10)
--      - 등록자는 rpc_claim_hero_hire_earnings 로 unclaimed_gold(이미 90% 실수령액) 전액을 profiles.gold 로 수령 (추가 수수료 없음)
--    · 등록 수수료 5%(최소 50 G)는 등록 시점에 선납 차감(fee 에 기록) — 취소·만료 시 반환 없음
--    · status: active / expired / cancelled (sold 는 구 로직 호환용 레거시)
-- ---------------------------------------------------------------------
create table if not exists public.hero_market_listings (
  id              uuid primary key default gen_random_uuid(),
  seller_id       uuid not null references public.profiles(id) on delete cascade,
  seller_nickname text not null check (char_length(seller_nickname) between 1 and 10),
  hero_snapshot   jsonb not null check (jsonb_typeof(hero_snapshot) = 'object'),
  price           bigint not null check (price >= 100 and price <= 99999999),
  fee             bigint not null check (fee = greatest(50::bigint, floor(price * 0.05 + 0.5)::bigint)),
  status          text not null default 'active' check (status in ('active','expired','cancelled','sold')),
  created_at      timestamptz not null default now(),
  expires_at      timestamptz not null default (now() + interval '3 days'),
  hire_count      integer not null default 0 check (hire_count >= 0),
  total_earned    bigint not null default 0 check (total_earned >= 0),
  -- 2026-12-28 고용비 수령 수수료 10%: 고용 1회마다 floor(price * 0.10) 누적 소각분(unclaimed_gold 에는 실수령 90%만 적립)
  hire_fee_total  bigint not null default 0 check (hire_fee_total >= 0),
  unclaimed_gold  bigint not null default 0 check (unclaimed_gold >= 0),
  sold_at         timestamptz,
  sold_to         uuid references public.profiles(id) on delete set null,
  cancelled_at    timestamptz
);

create unique index if not exists hero_market_listings_one_active_idx
  on public.hero_market_listings (seller_id) where status = 'active';
create index if not exists hero_market_listings_active_idx
  on public.hero_market_listings (status, created_at desc);

-- ---------------------------------------------------------------------
-- 3-C. hero_hires — 메인 캐릭터 무한 고용 원장 (2026-12-28)
--    · rpc_hire_hero_listing 이 매 고용마다 1행 삽입 (고용자/원본 주인/가격/스냅샷/만료시각)
--    · 고용되어 전투한 경험치는 원본 본캐(owner_id)·스냅샷 어디에도 합산되지 않는다
--    · RLS: 고용자 본인 또는 원본 주인(owner_id)만 조회, 쓰기는 RPC(SECURITY DEFINER)만
-- ---------------------------------------------------------------------
create table if not exists public.hero_hires (
  id            uuid primary key default gen_random_uuid(),
  listing_id    uuid not null references public.hero_market_listings(id) on delete cascade,
  hirer_id      uuid not null references public.profiles(id) on delete cascade,
  owner_id      uuid not null references public.profiles(id) on delete cascade,
  price         bigint not null check (price >= 100 and price <= 99999999),
  -- 2026-12-28 고용비 수령 수수료 10% 내역: hire_fee = floor(price * 0.10) · owner_net = price - hire_fee (실수령 90%)
  hire_fee      bigint not null default 0 check (hire_fee >= 0),
  owner_net     bigint not null default 0 check (owner_net >= 0),
  hero_snapshot jsonb not null check (jsonb_typeof(hero_snapshot) = 'object'),
  hired_at      timestamptz not null default now(),
  -- 2026-12-28 고용 사용 기간 24시간(now() + interval '24 hours') — 매물 등록 만료(3일)와 별개
  expires_at    timestamptz not null
);

create index if not exists hero_hires_listing_idx on public.hero_hires (listing_id, hired_at desc);
create index if not exists hero_hires_hirer_idx   on public.hero_hires (hirer_id, hired_at desc);
create index if not exists hero_hires_owner_idx   on public.hero_hires (owner_id, hired_at desc);

-- ---------------------------------------------------------------------
-- 4. ad_rewards — AdMob SSV 보상 지급 원장 (transaction_id UNIQUE = 리플레이 차단)
-- ---------------------------------------------------------------------
create table if not exists public.ad_rewards (
  id          bigserial primary key,
  tx_id       text not null unique check (char_length(tx_id) between 8 and 200),
  user_id     uuid not null references public.profiles(id) on delete cascade,
  kind        text not null check (kind in ('gold','gear','stat')),
  reward_date date not null,                       -- KST(Asia/Seoul) 날짜
  result      jsonb not null default '{}'::jsonb,  -- 실제 지급 내역
  created_at  timestamptz not null default now()
);

create index if not exists ad_rewards_daily_idx on public.ad_rewards (user_id, reward_date, kind);

-- ---------------------------------------------------------------------
-- 5. cheat_flags — 이상 행동 탐지 기록 (클라이언트 접근 전면 차단)
-- ---------------------------------------------------------------------
create table if not exists public.cheat_flags (
  id         bigserial primary key,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  flag_type  text not null check (char_length(flag_type) between 2 and 40),
  detail     jsonb not null default '{}'::jsonb,
  severity   smallint not null default 1 check (severity between 1 and 5),
  created_at timestamptz not null default now()
);

create index if not exists cheat_flags_user_idx on public.cheat_flags (user_id, created_at desc);

-- ---------------------------------------------------------------------
-- 6. battle_sessions — 서버 발급 전투 nonce (스테이지 보상 1회성 보장)
-- ---------------------------------------------------------------------
create table if not exists public.battle_sessions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  stage_id   smallint not null references public.stage_config(stage_id),
  started_at timestamptz not null default now(),
  claimed    boolean not null default false,
  claimed_at timestamptz,
  abandoned  boolean not null default false,
  win        boolean,
  reward     jsonb,
  created_at timestamptz not null default now()
);

-- 유저당 '진행 중인' 전투 세션은 항상 1개 (동시 다중 클라이언트 파밍 차단)
create unique index if not exists battle_sessions_one_open_idx
  on public.battle_sessions (user_id) where claimed = false and abandoned = false;
create index if not exists battle_sessions_user_idx
  on public.battle_sessions (user_id, started_at desc);

-- ---------------------------------------------------------------------
-- 7. 트리거 — updated_at 자동 갱신 / 신규 가입 시 profiles 자동 생성
-- ---------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles (id) values (new.id)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------
-- 8. 내부 헬퍼 함수 (immutable — chaos-v3 state.js 공식과 1:1 일치)
-- ---------------------------------------------------------------------
-- 강화 비용: State.enhanceCost(item) = max(10, round(920 * lv * (1 + grade*0.42) * highMul))
-- 2026-12-28 하드코어 상향: 기본 계수 46 → 920 (×20), +10강 이상 기울기 0.35 → 0.65
--   일반 +1 = 920 · 영웅 +5 = 10,396 · 영웅 +10 = 34,307 · 신화 +15 = 209,622 G
create or replace function public._eclipse_enhance_cost(p_grade smallint, p_target smallint)
returns bigint
language sql
immutable
as $$
  select greatest(10::numeric,
    round(920::numeric * p_target
      * (1::numeric + p_grade * 0.42)
      * (case when p_target > 9 then 1::numeric + (p_target - 9) * 0.65 else 1::numeric end)))::bigint
$$;

-- 강화 성공 확률: ENH_RATE[1..15]  (+1~+3 확정 성공, +4부터 하락, 실패 시 파괴 규칙은 RPC 참고)
create or replace function public._eclipse_enhance_rate(p_target smallint)
returns numeric
language sql
immutable
as $$
  select (array[1, 1, 1, 0.72, 0.60, 0.50, 0.42, 0.36, 0.30, 0.24, 0.19, 0.15, 0.11, 0.08, 0.05]::numeric[])[p_target]
$$;

-- 레벨업 필요 경험치: State.xpNeed(level) = Math.round(55 * level^3.4)  (2026-12-28 하드코어 곡선)
create or replace function public._eclipse_xp_need(p_level int)
returns bigint
language sql
immutable
as $$
  select floor(55::double precision * power(p_level::double precision, 3.4) + 0.5)::bigint
$$;

-- 스테이지 최소 클리어 시간(ms) — 스피드핵 1차 컷.
-- 정상 전투(3웨이브, 공격 간격 0.8s 실측)보다 넉넉히 짧게 잡아 오탐을 피한다.
create or replace function public._eclipse_min_clear_ms(p_stage smallint)
returns integer
language sql
stable
as $$
  select least(15000, 4000 + round(coalesce((select lvl from public.stage_config where stage_id = p_stage), 1) * 120))::integer
$$;

-- 드롭 등급 추첨: State.rollGrade(stageIdx, luck, diff)  (2026-12-28 티어 분리 + 지옥 곡선)
--   p_diff 0(노멀)·1(하드): drops + 난이도 시프트(하드 +1) + 절대 드랍 게이트(dropGradeCap)
--   p_diff 2(지옥): stage_config.hell_drops 6등급 가중치 그대로 (1-1 전설 0.5%/신화 0.1% → 6-10 10%/1%)
create or replace function public._eclipse_roll_grade(p_stage smallint, p_luck integer default 0, p_diff smallint default 0)
returns smallint
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_stage stage_config%rowtype;
  v_lf    numeric;
  v_w     numeric[] := array[0,0,0,0,0,0]::numeric[];
  v_total numeric := 0;
  v_r     numeric;
  v_diff  smallint := least(2, greatest(0, coalesce(p_diff, 0)))::smallint;
  v_prog  int := least(2, greatest(0, coalesce(p_diff, 0))) * 60 + least(59, greatest(0, p_stage::int));
  v_cap   smallint;
  v_shift smallint;
  v_j     int;
  i       int;
begin
  select * into v_stage from public.stage_config where stage_id = p_stage;
  if not found then
    raise exception using errcode = 'EC404', message = '존재하지 않는 스테이지입니다';
  end if;
  v_lf := least(400, greatest(0, coalesce(p_luck, 0))) * 0.0022;
  if v_diff = 2 then
    for i in 0..5 loop
      v_w[i + 1] := greatest(0, v_stage.hell_drops[i + 1]) * (1 + v_lf * i);
    end loop;
  else
    v_cap := case when v_prog >= 119 then 4 when v_prog >= 59 then 3 else 2 end;
    v_shift := case when v_diff = 1 then 1 else 0 end;
    for i in 0..v_cap loop
      v_j := i - v_shift;
      if v_j >= 0 and v_j <= 5 then
        v_w[i + 1] := greatest(0, v_stage.drops[v_j + 1]) * (1 + v_lf * v_j);
      end if;
    end loop;
  end if;
  for i in 1..6 loop
    v_total := v_total + v_w[i];
  end loop;
  if v_total <= 0 then
    return 0::smallint;
  end if;
  v_r := random() * v_total;
  for i in 1..6 loop
    v_r := v_r - v_w[i];
    if v_r <= 0 then
      return (i - 1)::smallint;
    end if;
  end loop;
  return 0::smallint;
end;
$$;

-- 장비 1개 굴림: State.rollItem(stageIdx, gradeIdx) 와 동일한 확률 구조
--   등급별 옵션 줄 수 1/2/3/4/5/5 · 값 범위 1~10/20/30/40/50/60 · 분포 지수 2.30…1.00
--   영웅(3) 이상만 장비 스킬(flame/drain/crit/echo, lv 1/2/3)
--   p_diff: 0 노멀(1티어 베이스) · 1 하드(2티어) · 2 지옥(3티어) — item_pool.tier = p_diff + 1
create or replace function public._eclipse_roll_item(p_stage smallint, p_grade smallint, p_slot text default null, p_diff smallint default 0)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_stage   stage_config%rowtype;
  v_slot    text;
  v_pool    text[];
  v_base    text;
  v_lines   int;
  v_max     int;
  v_exp     numeric;
  v_skill_lv int;
  v_skill   jsonb;
  v_keys    text[];
  v_bonus   jsonb := '[]'::jsonb;
  v_val     int;
  i         int;
begin
  select * into v_stage from public.stage_config where stage_id = p_stage;
  if not found then
    raise exception using errcode = 'EC404', message = '존재하지 않는 스테이지입니다';
  end if;
  if p_grade is null or p_grade < 0 or p_grade > 5 then
    raise exception using errcode = 'EC400', message = '등급이 올바르지 않습니다';
  end if;

  if p_slot is null then
    v_slot := (array['weapon','armor','helm','shield','ring','boots'])[1 + floor(random() * 6)::int];
  else
    v_slot := p_slot;
    if v_slot not in ('weapon','armor','helm','shield','ring','boots') then
      raise exception using errcode = 'EC400', message = '장비 부위가 올바르지 않습니다';
    end if;
  end if;

  select base_keys into v_pool from public.item_pool where tier = least(3, greatest(1, coalesce(p_diff, 0) + 1)) and slot = v_slot;
  if v_pool is null or coalesce(array_length(v_pool, 1), 0) = 0 then
    raise exception using errcode = 'EC500', message = '아이템 풀 데이터가 없습니다';
  end if;
  v_base := v_pool[1 + floor(random() * array_length(v_pool, 1))::int];

  v_lines    := (array[1,2,3,4,5,5])[p_grade + 1];
  v_max      := (array[10,20,30,40,50,60])[p_grade + 1];
  v_exp      := (array[2.30,1.90,1.60,1.35,1.15,1.00]::numeric[])[p_grade + 1];
  v_skill_lv := (array[0,0,0,1,2,3])[p_grade + 1];

  v_keys := array(
    select k from unnest(array['str','dex','vit','int','luk']) as k
    order by random()
    limit v_lines
  );
  for i in 1..coalesce(array_length(v_keys, 1), 0) loop
    -- State.rollValue: clamp(round(max * u^exp), 1, max), u ∈ (0,1)
    v_val := greatest(1, least(v_max,
      floor(v_max * power(least(0.99999, greatest(0.00001, random())), v_exp) + 0.5)::int));
    v_bonus := v_bonus || jsonb_build_array(jsonb_build_object('k', v_keys[i], 'v', v_val));
  end loop;

  if v_skill_lv > 0 then
    v_skill := jsonb_build_object(
      'id', (array['flame','drain','crit','echo'])[1 + floor(random() * 4)::int],
      'lv', v_skill_lv
    );
  else
    v_skill := null;
  end if;

  return jsonb_build_object(
    'slot', v_slot,
    'base_key', v_base,
    'grade', p_grade::int,
    'ilvl', v_stage.rec_lvl,
    'bonus', v_bonus,
    'skill', v_skill
  );
end;
$$;

-- items 행 → 클라이언트 전달용 jsonb
create or replace function public._eclipse_item_json(p public.items)
returns jsonb
language sql
immutable
as $$
  select jsonb_build_object(
    'id', p.id, 'owner_id', p.owner_id, 'slot', p.slot, 'base_key', p.base_key,
    'grade', p.grade, 'enhance', p.enhance, 'stats', p.stats,
    'is_listed', p.is_listed, 'equipped', p.equipped, 'source', p.source, 'created_at', p.created_at
  )
$$;

-- 이상 행동 기록 + 위험 점수 누적 + 심각도 4 이상(또는 누적 60점) 시 거래 정지
create or replace function public._eclipse_flag(
  p_user uuid, p_type text, p_detail jsonb, p_severity smallint
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.cheat_flags (user_id, flag_type, detail, severity)
  values (p_user, p_type, coalesce(p_detail, '{}'::jsonb), p_severity);

  update public.profiles
     set risk_score = risk_score + p_severity * 10,
         trade_banned = case
           when p_severity >= 4 or risk_score + p_severity * 10 >= 60 then true
           else trade_banned end,
         ban_reason = case
           when p_severity >= 4 or risk_score + p_severity * 10 >= 60 then coalesce(ban_reason, p_type)
           else ban_reason end,
         updated_at = now()
   where id = p_user;
end;
$$;

-- 표준 오류 jsonb (치트 플래그처럼 '기록을 남기고 거절'해야 하는 경우, 또는 명명된 규칙 오류 반환)
create or replace function public._eclipse_error(p_code text, p_message text)
returns jsonb
language sql
immutable
as $$
  select jsonb_build_object('ok', false, 'error', jsonb_build_object('code', p_code, 'message', p_message))
$$;

-- 거래소 등록 수수료: chaos-v3 exListFee(price) = max(50, round(price * 0.05))
create or replace function public._eclipse_list_fee(p_price bigint)
returns bigint
language sql
immutable
as $$
  select greatest(50::bigint, floor(p_price * 0.05 + 0.5)::bigint)
$$;

-- ---------------------------------------------------------------------
-- 9. Row Level Security — 읽기도 최소 범위만, 쓰기는 전면 차단
-- ---------------------------------------------------------------------
alter table public.profiles        enable row level security;
alter table public.items           enable row level security;
alter table public.market_listings enable row level security;
alter table public.hero_market_listings enable row level security;
alter table public.hero_hires enable row level security;
alter table public.ad_rewards      enable row level security;
alter table public.cheat_flags     enable row level security;
alter table public.battle_sessions enable row level security;
alter table public.stage_config    enable row level security;
alter table public.item_pool       enable row level security;
alter table public.game_constants  enable row level security;

-- profiles: 본인 행만 SELECT. INSERT/UPDATE/DELETE 정책 없음.
drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles
  for select to authenticated
  using (id = auth.uid());

-- items: 본인 소유 전체 + 거래소에 등록된 매물(구매자 조회용). 쓰기 정책 없음.
drop policy if exists items_select_own_or_listed on public.items;
create policy items_select_own_or_listed on public.items
  for select to authenticated
  using (owner_id = auth.uid() or is_listed = true);

-- market_listings: 활성 매물은 로그인 유저 누구나, 비활성 행은 판매자 본인만.
drop policy if exists market_listings_select_visible on public.market_listings;
create policy market_listings_select_visible on public.market_listings
  for select to authenticated
  using (status = 'active' or seller_id = auth.uid());

-- hero_market_listings: 활성 매물은 로그인 유저 누구나, 비활성 행은 판매자 본인만.
drop policy if exists hero_market_listings_select_visible on public.hero_market_listings;
create policy hero_market_listings_select_visible on public.hero_market_listings
  for select to authenticated
  using (status = 'active' or seller_id = auth.uid());

-- hero_hires: 고용자 본인 또는 원본 주인만 조회 (쓰기 정책 없음 — RPC 전용)
drop policy if exists hero_hires_select_own on public.hero_hires;
create policy hero_hires_select_own on public.hero_hires
  for select to authenticated
  using (hirer_id = auth.uid() or owner_id = auth.uid());

-- ad_rewards: 본인 보상만 (클라이언트가 SSV 지급 완료를 폴링).
drop policy if exists ad_rewards_select_own on public.ad_rewards;
create policy ad_rewards_select_own on public.ad_rewards
  for select to authenticated
  using (user_id = auth.uid());

-- battle_sessions: 본인 세션만 조회.
drop policy if exists battle_sessions_select_own on public.battle_sessions;
create policy battle_sessions_select_own on public.battle_sessions
  for select to authenticated
  using (user_id = auth.uid());

-- stage_config / game_constants: 읽기 전용 참조 데이터.
drop policy if exists stage_config_select_all on public.stage_config;
create policy stage_config_select_all on public.stage_config
  for select to authenticated using (true);

drop policy if exists game_constants_select_all on public.game_constants;
create policy game_constants_select_all on public.game_constants
  for select to authenticated using (true);

-- item_pool / cheat_flags: 정책 없음 → 클라이언트는 아무것도 못 본다.

-- ---------------------------------------------------------------------
-- 10. 권한(GRANT) — 기본 권한 전부 회수 후 SELECT 최소 부여
-- ---------------------------------------------------------------------
revoke all on table public.profiles, public.items, public.market_listings,
                     public.hero_market_listings, public.hero_hires,
                     public.ad_rewards, public.cheat_flags, public.battle_sessions,
                     public.stage_config, public.item_pool, public.game_constants
  from public, anon, authenticated;
revoke all on sequence public.ad_rewards_id_seq, public.cheat_flags_id_seq
  from public, anon, authenticated;

grant select on table public.profiles, public.items, public.market_listings,
                       public.hero_market_listings, public.hero_hires,
                       public.ad_rewards, public.battle_sessions,
                       public.stage_config, public.game_constants
  to authenticated;

grant all on table public.profiles, public.items, public.market_listings,
                     public.hero_market_listings, public.hero_hires,
                     public.ad_rewards, public.cheat_flags, public.battle_sessions,
                     public.stage_config, public.item_pool, public.game_constants
  to service_role;
grant usage, select on sequence public.ad_rewards_id_seq, public.cheat_flags_id_seq
  to service_role;

-- 내부 헬퍼는 클라이언트가 직접 호출할 수 없어야 한다 (RPC 파일에서도 재회수).
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public._eclipse_flag(uuid, text, jsonb, smallint) from public, anon, authenticated;
revoke all on function public._eclipse_roll_grade(smallint, integer, smallint) from public, anon, authenticated;
revoke all on function public._eclipse_roll_item(smallint, smallint, text, smallint) from public, anon, authenticated;
revoke all on function public._eclipse_list_fee(bigint) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 11. 시드 데이터 — chaos-v3/js/data.js 에서 자동 생성 (60 스테이지 · 아이템 풀 · 상수)
-- ---------------------------------------------------------------------
-- ============================================================
-- AUTO-GENERATED by tools/gen_stage_seed.mjs from chaos-v3/js/data.js
-- Do not edit by hand. 60 stages (6 regions x 10) + item pools + constants.
-- 2026-12-28 mega update: 하드코어 밸런스(xpNeed 55·L^3.4 · enemy 1.65/1.35/0.85 · drops gate) · 노멀/하드/지옥 · 오프라인 보상
-- 2026-12-28 rec_cp 재보정: 전투 엔진 실측 승률 80% CP (180 스테이지×난이도, 최대오차 4.4%) + cp_rating 임계값
-- 2026-12-28 골드 스탯 구매: 1,000 G ×1.2^bought · 최대 100회 (stat_buy_base/stat_buy_mult/stat_buy_max)
-- 2026-12-28 수수료 개편: 고용비 수령 10%(실수령 90%) · 장비 판매 10%(실수령 90%) · 고용 사용 시간 24시간(86400s)
-- 2026-12-28 MEGA UPDATE: 방지석 삭제 · 강화 실패 3분기(유지 0.70/하락 0.20/파괴 0.10) · 지옥 hell_drops 곡선(6-10 전설 10%/신화 1%) · 베이스 1/2/3티어 item_pool · 최대 레벨 100 · 3스킬(Lv.15 3턴/Lv.30 5턴)
-- ============================================================

insert into public.stage_config
  (stage_id, region, sub, is_boss, lvl, rec_lvl, xp, gold, drops, boss_min, rec_cp, hell_drops)
values
  (0, 0, 1, false, 1, 1, 70, 95, array[74,25.42,0.5,0.08,0,0]::numeric[], 2, 1100, array[44,31,18,6.4,0.5,0.1]::numeric[]),
  (1, 0, 2, false, 1.42, 1, 110, 142, array[72.22,27.14,0.56,0.08,0,0]::numeric[], 2, 1340, array[43.11,30.89,18.22,7.12,0.56,0.11]::numeric[]),
  (2, 0, 3, false, 1.84, 2, 153, 192, array[70.44,28.86,0.61,0.08,0,0]::numeric[], 2, 1560, array[42.22,30.78,18.44,7.83,0.61,0.11]::numeric[]),
  (3, 0, 4, false, 2.26, 2, 199, 243, array[68.67,30.59,0.67,0.08,0,0]::numeric[], 2, 1750, array[41.33,30.67,18.67,8.55,0.67,0.12]::numeric[]),
  (4, 0, 5, false, 2.68, 3, 247, 295, array[66.89,32.31,0.72,0.08,0,0]::numeric[], 2, 1930, array[40.44,30.56,18.89,9.27,0.72,0.12]::numeric[]),
  (5, 0, 6, false, 3.1, 3, 298, 349, array[65.11,34.03,0.78,0.08,0,0]::numeric[], 2, 2100, array[39.56,30.44,19.11,9.98,0.78,0.13]::numeric[]),
  (6, 0, 7, false, 3.52, 4, 350, 404, array[63.33,35.75,0.83,0.08,0,0]::numeric[], 2, 2260, array[38.67,30.33,19.33,10.7,0.83,0.13]::numeric[]),
  (7, 0, 8, false, 3.94, 4, 405, 460, array[61.56,37.48,0.89,0.08,0,0]::numeric[], 2, 2410, array[37.78,30.22,19.56,11.42,0.89,0.14]::numeric[]),
  (8, 0, 9, false, 4.36, 4, 461, 517, array[59.78,39.2,0.94,0.08,0,0]::numeric[], 2, 2550, array[36.89,30.11,19.78,12.13,0.94,0.14]::numeric[]),
  (9, 0, 10, true, 4.78, 5, 881, 976, array[58,40.92,1,0.08,0,0]::numeric[], 2, 2890, array[36,30,20,12.85,1,0.15]::numeric[]),
  (10, 1, 1, false, 5, 5, 549, 605, array[58,35.65,6.2,0.15,0,0]::numeric[], 3, 2900, array[36,30,20,12.85,1,0.15]::numeric[]),
  (11, 1, 2, false, 5.5, 6, 621, 675, array[54.89,36.8,8.12,0.19,0,0]::numeric[], 3, 3070, array[35.11,29.78,20.22,13.62,1.11,0.16]::numeric[]),
  (12, 1, 3, false, 6, 6, 694, 746, array[51.78,37.95,10.04,0.23,0,0]::numeric[], 3, 3220, array[34.22,29.56,20.44,14.39,1.22,0.17]::numeric[]),
  (13, 1, 4, false, 6.5, 7, 768, 818, array[48.67,39.1,11.97,0.27,0,0]::numeric[], 3, 3370, array[33.33,29.33,20.67,15.16,1.33,0.17]::numeric[]),
  (14, 1, 5, false, 7, 7, 845, 890, array[45.56,40.25,13.89,0.31,0,0]::numeric[], 3, 3520, array[32.44,29.11,20.89,15.93,1.44,0.18]::numeric[]),
  (15, 1, 6, false, 7.5, 8, 923, 964, array[42.44,41.4,15.81,0.34,0,0]::numeric[], 3, 3660, array[31.56,28.89,21.11,16.7,1.56,0.19]::numeric[]),
  (16, 1, 7, false, 8, 8, 1002, 1038, array[39.33,42.55,17.73,0.38,0,0]::numeric[], 3, 3800, array[30.67,28.67,21.33,17.47,1.67,0.2]::numeric[]),
  (17, 1, 8, false, 8.5, 9, 1083, 1113, array[36.22,43.7,19.66,0.42,0,0]::numeric[], 3, 3930, array[29.78,28.44,21.56,18.24,1.78,0.2]::numeric[]),
  (18, 1, 9, false, 9, 9, 1166, 1189, array[33.11,44.85,21.58,0.46,0,0]::numeric[], 3, 4060, array[28.89,28.22,21.78,19.01,1.89,0.21]::numeric[]),
  (19, 1, 10, true, 9.5, 10, 2123, 2151, array[30,46,23.5,0.5,0,0]::numeric[], 3, 4510, array[28,28,22,19.78,2,0.22]::numeric[]),
  (20, 2, 1, false, 10, 10, 1334, 1342, array[30,46.4,23.2,0.4,0,0]::numeric[], 3, 4360, array[28,28,22,19.78,2,0.22]::numeric[]),
  (21, 2, 2, false, 10.62, 11, 1441, 1438, array[27.56,45.91,26.07,0.47,0,0]::numeric[], 3, 4510, array[27.11,27.78,22.44,20.27,2.17,0.23]::numeric[]),
  (22, 2, 3, false, 11.24, 11, 1549, 1535, array[25.11,45.42,28.93,0.53,0,0]::numeric[], 3, 4660, array[26.22,27.56,22.89,20.75,2.33,0.25]::numeric[]),
  (23, 2, 4, false, 11.86, 12, 1659, 1633, array[22.67,44.93,31.8,0.6,0,0]::numeric[], 3, 4810, array[25.33,27.33,23.33,21.24,2.5,0.26]::numeric[]),
  (24, 2, 5, false, 12.48, 12, 1771, 1731, array[20.22,44.44,34.67,0.67,0,0]::numeric[], 3, 4950, array[24.44,27.11,23.78,21.72,2.67,0.28]::numeric[]),
  (25, 2, 6, false, 13.1, 13, 1885, 1831, array[17.78,43.96,37.53,0.73,0,0]::numeric[], 3, 5090, array[23.56,26.89,24.22,22.21,2.83,0.29]::numeric[]),
  (26, 2, 7, false, 13.72, 14, 1999, 1931, array[15.33,43.47,40.4,0.8,0,0]::numeric[], 3, 5220, array[22.67,26.67,24.67,22.69,3,0.31]::numeric[]),
  (27, 2, 8, false, 14.34, 14, 2116, 2031, array[12.89,42.98,43.27,0.87,0,0]::numeric[], 3, 5360, array[21.78,26.44,25.11,23.18,3.17,0.32]::numeric[]),
  (28, 2, 9, false, 14.96, 15, 2234, 2133, array[10.44,42.49,46.13,0.93,0,0]::numeric[], 3, 5490, array[20.89,26.22,25.56,23.66,3.33,0.34]::numeric[]),
  (29, 2, 10, true, 15.58, 16, 4000, 3799, array[8,42,49,1,0,0]::numeric[], 3, 6050, array[20,26,26,24.15,3.5,0.35]::numeric[]),
  (30, 3, 1, false, 16, 16, 2434, 2304, array[6,32,61.4,0.6,0,0]::numeric[], 3, 5670, array[20,26,26,24.15,3.5,0.35]::numeric[]),
  (31, 3, 2, false, 16.72, 17, 2575, 2424, array[5.33,29.78,64.24,0.64,0,0]::numeric[], 3, 5810, array[19.33,25.78,26.22,24.58,3.72,0.37]::numeric[]),
  (32, 3, 3, false, 17.44, 17, 2718, 2544, array[4.67,27.56,67.09,0.69,0,0]::numeric[], 3, 5950, array[18.67,25.56,26.44,25.01,3.94,0.38]::numeric[]),
  (33, 3, 4, false, 18.16, 18, 2863, 2665, array[4,25.33,69.93,0.73,0,0]::numeric[], 3, 6090, array[18,25.33,26.67,25.43,4.17,0.4]::numeric[]),
  (34, 3, 5, false, 18.88, 19, 3009, 2787, array[3.33,23.11,72.78,0.78,0,0]::numeric[], 3, 6230, array[17.33,25.11,26.89,25.86,4.39,0.42]::numeric[]),
  (35, 3, 6, false, 19.6, 20, 3156, 2909, array[2.67,20.89,75.62,0.82,0,0]::numeric[], 3, 6360, array[16.67,24.89,27.11,26.29,4.61,0.43]::numeric[]),
  (36, 3, 7, false, 20.32, 20, 3306, 3033, array[2,18.67,78.47,0.87,0,0]::numeric[], 3, 6500, array[16,24.67,27.33,26.72,4.83,0.45]::numeric[]),
  (37, 3, 8, false, 21.04, 21, 3456, 3157, array[1.33,16.44,81.31,0.91,0,0]::numeric[], 3, 6630, array[15.33,24.44,27.56,27.14,5.06,0.47]::numeric[]),
  (38, 3, 9, false, 21.76, 22, 3608, 3281, array[0.67,14.22,84.16,0.96,0,0]::numeric[], 3, 6760, array[14.67,24.22,27.78,27.57,5.28,0.48]::numeric[]),
  (39, 3, 10, true, 22.48, 22, 6395, 5791, array[0,12,87,1,0,0]::numeric[], 3, 7410, array[14,24,28,28,5.5,0.5]::numeric[]),
  (40, 4, 1, false, 23, 23, 3874, 3497, array[0,6,93,1,0,0]::numeric[], 3, 6800, array[14,24,28,28,5.5,0.5]::numeric[]),
  (41, 4, 2, false, 23.82, 24, 4051, 3641, array[0,5.33,93.6,1.07,0,0]::numeric[], 3, 6940, array[13.56,23.78,28.11,28.28,5.76,0.52]::numeric[]),
  (42, 4, 3, false, 24.64, 25, 4231, 3785, array[0,4.67,94.2,1.13,0,0]::numeric[], 3, 7070, array[13.11,23.56,28.22,28.55,6.01,0.55]::numeric[]),
  (43, 4, 4, false, 25.46, 25, 4412, 3931, array[0,4,94.8,1.2,0,0]::numeric[], 3, 7210, array[12.67,23.33,28.33,28.83,6.27,0.57]::numeric[]),
  (44, 4, 5, false, 26.28, 26, 4594, 4077, array[0,3.33,95.4,1.27,0,0]::numeric[], 3, 7340, array[12.22,23.11,28.44,29.1,6.52,0.6]::numeric[]),
  (45, 4, 6, false, 27.1, 27, 4779, 4223, array[0,2.67,96,1.33,0,0]::numeric[], 3, 7470, array[11.78,22.89,28.56,29.38,6.78,0.62]::numeric[]),
  (46, 4, 7, false, 27.92, 28, 4964, 4370, array[0,2,96.6,1.4,0,0]::numeric[], 3, 7600, array[11.33,22.67,28.67,29.65,7.03,0.65]::numeric[]),
  (47, 4, 8, false, 28.74, 29, 5152, 4518, array[0,1.33,97.2,1.47,0,0]::numeric[], 3, 7720, array[10.89,22.44,28.78,29.93,7.29,0.67]::numeric[]),
  (48, 4, 9, false, 29.56, 30, 5341, 4667, array[0,0.67,97.8,1.53,0,0]::numeric[], 3, 7850, array[10.44,22.22,28.89,30.2,7.54,0.7]::numeric[]),
  (49, 4, 10, true, 30.38, 30, 9403, 8187, array[0,0,98.4,1.6,0,0]::numeric[], 3, 8580, array[10,22,29,30.48,7.8,0.72]::numeric[]),
  (50, 5, 1, false, 31, 31, 5676, 4929, array[0,0,97.5,2.5,0,0]::numeric[], 2, 8420, array[10,22,29,30.48,7.8,0.72]::numeric[]),
  (51, 5, 2, false, 32.5, 33, 6030, 5205, array[0,0,97.22,2.78,0,0]::numeric[], 2, 8650, array[9.78,21.78,29,30.65,8.04,0.75]::numeric[]),
  (52, 5, 3, false, 34, 34, 6388, 5482, array[0,0,96.94,3.06,0,0]::numeric[], 2, 8880, array[9.56,21.56,29,30.82,8.29,0.78]::numeric[]),
  (53, 5, 4, false, 35.5, 36, 6751, 5761, array[0,0,96.67,3.33,0,0]::numeric[], 2, 9100, array[9.33,21.33,29,30.99,8.53,0.81]::numeric[]),
  (54, 5, 5, false, 37, 37, 7119, 6042, array[0,0,96.39,3.61,0,0]::numeric[], 2, 9320, array[9.11,21.11,29,31.16,8.78,0.84]::numeric[]),
  (55, 5, 6, false, 38.5, 39, 7490, 6324, array[0,0,96.11,3.89,0,0]::numeric[], 2, 9530, array[8.89,20.89,29,31.32,9.02,0.88]::numeric[]),
  (56, 5, 7, false, 40, 40, 7866, 6608, array[0,0,95.83,4.17,0,0]::numeric[], 2, 9740, array[8.67,20.67,29,31.49,9.27,0.91]::numeric[]),
  (57, 5, 8, false, 41.5, 42, 8245, 6894, array[0,0,95.56,4.44,0,0]::numeric[], 2, 9950, array[8.44,20.44,29,31.66,9.51,0.94]::numeric[]),
  (58, 5, 9, false, 43, 43, 8629, 7181, array[0,0,95.28,4.72,0,0]::numeric[], 2, 10150, array[8.22,20.22,29,31.83,9.76,0.97]::numeric[]),
  (59, 5, 10, true, 44.5, 45, 15327, 12699, array[0,0,95,5,0,0]::numeric[], 2, 11710, array[8,20,29,32,10,1]::numeric[]);

-- 2026-12-28 베이스 티어 분리: tier 1 = 노멀 전용 · tier 2 = 하드 전용 · tier 3 = 지옥 전용 (TIER_POOLS)
insert into public.item_pool (tier, slot, base_keys) values
  (1, 'weapon', array['단검','장검','지팡이']::text[]),
  (1, 'armor', array['사슬 흉갑']::text[]),
  (1, 'helm', array['전투 투구']::text[]),
  (1, 'shield', array['원형 방패']::text[]),
  (1, 'ring', array['은반지']::text[]),
  (1, 'boots', array['가죽 장화']::text[]),
  (2, 'weapon', array['대검','전투도끼']::text[]),
  (2, 'armor', array['전투 갑옷']::text[]),
  (2, 'helm', array['철갑 헬름']::text[]),
  (2, 'shield', array['강철 방패']::text[]),
  (2, 'ring', array['인장 반지']::text[]),
  (2, 'boots', array['전투화']::text[]),
  (3, 'weapon', array['할버드','룬 블레이드']::text[]),
  (3, 'armor', array['판금 갑옷','흑요석 판금']::text[]),
  (3, 'helm', array['기사 투구','흑요석 투구']::text[]),
  (3, 'shield', array['타워 실드','흑요석 방패']::text[]),
  (3, 'ring', array['룬 반지','흑요석 반지']::text[]),
  (3, 'boots', array['철갑 부츠','흑요석 장화']::text[]);

insert into public.game_constants (key, value) values
  ('bag_max', '30'),
  -- 2026-12-29 가방 골드 확장: 기본 30칸 · +10칸/회 · 최대 300칸(27회) · 1회차 10,000 G × 2^회차 (회차마다 2배)
  ('bag_base', '30'),
  ('bag_step', '10'),
  ('bag_cap', '300'),
  ('bag_expand_base', '10000'),
  ('bag_expand_mult', '2'),
  ('ad_gear_min_grade', '2'),
  ('ad_daily_limits', '{"gold":5,"gear":5,"stat":1}'),
  ('grade_prefixes', '["강철의","룬빛","고대의","용맹한","재앙의","일식의"]'),
  ('grade_lines', '[1,2,3,4,5,5]'),
  ('grade_max', '[10,20,30,40,50,60]'),
  ('grade_exp', '[2.3,1.9,1.6,1.35,1.15,1]'),
  ('grade_skill_lv', '[0,0,0,1,2,3]'),
  ('stat_pts_per_level', '1'),
  ('stat_buy_base', '1000'),
  ('stat_buy_mult', '1.2'),
  ('stat_buy_max', '100'),
  ('start_gold', '1800'),
  ('start_gems', '25'),
  ('max_enhance', '15'),
  ('max_level', '100'),
  ('enhance_rates', '{"1":1,"2":1,"3":1,"4":0.72,"5":0.6,"6":0.5,"7":0.42,"8":0.36,"9":0.3,"10":0.24,"11":0.19,"12":0.15,"13":0.11,"14":0.08,"15":0.05}'),
  ('enhance_grade_rate', '[0.1,0.13,0.16,0.2,0.25,0.32]'),
  ('enh_fail_keep', '0.70'),
  ('enh_fail_down', '0.20'),
  ('enh_fail_destroy', '0.10'),
  ('skill_unlock_levels', '[1,15,30]'),
  ('skill2_unlock_lvl', '15'),
  ('skill2_cd_turns', '3'),
  ('skill3_unlock_lvl', '30'),
  ('skill3_cd_turns', '5'),
  ('atb_k', '1.55'),
  ('action_gap', '2.4'),
  ('guard_t', '12'),
  ('elite_spd_mult', '1.25'),
  ('boss_spd_mult', '1.30'),
  ('market_min_price', '100'),
  ('market_max_price', '99999999'),
  ('market_fee_rate', '0.05'),
  ('market_fee_min', '50'),
  ('market_min_grade', '3'),
  ('ex_hero_duration_sec', '259200'),
  ('ex_virtual_hire_rolls', '2'),
  ('ex_hero_hire_duration_sec', '86400'),
  ('ex_hire_fee_rate', '0.10'),
  ('ex_gear_sale_fee_rate', '0.10'),
  ('xp_need_base', '55'),
  ('xp_need_exp', '3.4'),
  ('difficulties', '{"0":{"key":"normal","name":"노멀","hpMul":1,"atkMul":1,"defMul":1,"xpMul":1,"goldMul":1,"dropTierShift":0,"baseTier":1},"1":{"key":"hard","name":"하드","hpMul":3.4,"atkMul":2.3,"defMul":1.8,"xpMul":2.4,"goldMul":2.8,"dropTierShift":1,"baseTier":2},"2":{"key":"hell","name":"지옥","hpMul":28,"atkMul":9.5,"defMul":5.5,"xpMul":9,"goldMul":14,"dropTierShift":2,"baseTier":3}}'),
  ('item_tiers', '{"1":{"diff":0,"key":"normal","name":"노멀","label":"노멀 (1티어)"},"2":{"diff":1,"key":"hard","name":"하드","label":"하드 (2티어)"},"3":{"diff":2,"key":"hell","name":"지옥","label":"지옥 (3티어)"}}'),
  ('hell_drop_curve', '[{"start":[44,31,18,6.4,0.5,0.1],"boss":[36,30,20,12.85,1,0.15]},{"start":[36,30,20,12.85,1,0.15],"boss":[28,28,22,19.78,2,0.22]},{"start":[28,28,22,19.78,2,0.22],"boss":[20,26,26,24.15,3.5,0.35]},{"start":[20,26,26,24.15,3.5,0.35],"boss":[14,24,28,28,5.5,0.5]},{"start":[14,24,28,28,5.5,0.5],"boss":[10,22,29,30.48,7.8,0.72]},{"start":[10,22,29,30.48,7.8,0.72],"boss":[8,20,29,32,10,1]}]'),
  ('drop_gates', '{"3":59,"4":119,"5":120}'),
  ('drop_gate_texts', '{"3":"노멀 6-10 이상 (하드·지옥 전 구간)","4":"하드 6-10 이상 (지옥 전 구간)","5":"지옥 1-1 이상"}'),
  ('offline_efficiency', '0.7'),
  ('offline_min_sec', '300'),
  ('offline_max_sec', '86400'),
  ('offline_avg_clear_sec', '95'),
  ('offline_max_drops', '12'),
  ('rec_cp_k', '1100.48'),
  ('rec_cp_lvl_exp', '0.5706'),
  ('rec_cp_boss_mul', '1.07702'),
  ('rec_cp_aoe_mul', '1.05064'),
  ('rec_cp_region_mul', '[1,1.05338,1.06535,1.05876,1.03262,1.07864]'),
  ('rec_cp_diff', '[null,{"c0":0.8533,"lvl":0.183,"f0":-4.5342,"fd":3.6353,"ad":-0.253,"aoe":0.0713},{"c0":0.9043,"lvl":-0.2981,"f0":-0.016,"fd":-0.728,"ad":0.3225,"aoe":0.0761}]'),
  ('cp_rating', '{"hi":1.15,"ok":1.08,"mid":0.95}');
