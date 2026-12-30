-- =====================================================================
--  에클립스 크로니클 (Eclipse Chronicle) — 009_server_authority.sql   (2026-12-30 · v1.1.0)
--  서버 권위(Server-Authoritative) 전면 이관 — 재화 지갑 · 광고 보상(다이아 10◆×10회) ·
--  4종 던전 일일 7회(3+골드2+광고2) · 오프라인 보상 시간 상한 · 이상 행동 자동 기록 ·
--  실유저 결투장(3인 파티 스냅샷 매칭·순위 교환·레이팅·주간 정산) · 실유저 랭킹 TOP 100(3종 탭)
--  대상: Supabase (PostgreSQL 15+)  /  001~008 실행 후 SQL Editor 에서 1회 실행
-- ---------------------------------------------------------------------
--  · 001~008 스키마·RPC·정책과 100% 호환되고 여러 번 실행해도 안전(멱등)하다.
--  · 클라이언트(anon/authenticated)는 어떤 테이블에도 직접 INSERT/UPDATE/DELETE 할 수 없다.
--    모든 재화 증감은 SECURITY DEFINER RPC 로만 일어난다.
--  · 오류 규약: 클라이언트에 그대로 보여도 되는 실패는 RAISE (EC4xx).
--    cheat_flags 를 남기면서 거절해 '기록을 커밋'해야 하는 경우는 jsonb 오류를 반환한다.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. 공통 상수 (game_constants) — 009 신규 키 (멱등 upsert)
-- ---------------------------------------------------------------------
insert into public.game_constants (key, value) values
  ('ad_reward_gem_cap', '10'),
  ('ad_reward_gem_amount', '10'),
  ('dungeon_daily_free', '3'),
  ('dungeon_gold_extra_max', '2'),
  ('dungeon_ad_extra_max', '2'),
  ('dungeon_daily_limit', '7'),
  ('dungeon_extra_entry_gold', '1000000'),
  ('offline_min_sec', '300'),
  ('offline_max_sec', '86400'),
  ('offline_efficiency', '0.50'),
  ('offline_avg_clear_sec', '95'),
  ('offline_max_drops', '12'),
  ('wallet_jump_gold_max', '150000000'),
  ('wallet_jump_gems_max', '500'),
  ('pvp_open_at_kst', '2027-01-04T00:00:00+09:00'),
  ('pvp_real_snapshot_max_bytes', '16384'),
  ('pvp_ranking_top_limit', '100')
on conflict (key) do update set value = excluded.value;

-- ---------------------------------------------------------------------
-- 1. 스키마 확장 — profiles · pvp_rankings · pvp_matches · ad_rewards
-- ---------------------------------------------------------------------
alter table public.profiles add column if not exists job           text;
alter table public.profiles add column if not exists last_seen_at  timestamptz not null default now();
alter table public.profiles add column if not exists last_offline_at timestamptz;

alter table public.pvp_rankings add column if not exists snapshot    jsonb;
alter table public.pvp_rankings add column if not exists cp          bigint not null default 0;
alter table public.pvp_rankings add column if not exists nickname    text;
alter table public.pvp_rankings add column if not exists job         text;
alter table public.pvp_rankings add column if not exists level       smallint not null default 1;
alter table public.pvp_rankings add column if not exists snapshot_at timestamptz;

alter table public.pvp_matches add column if not exists opponent_id       uuid;
alter table public.pvp_matches add column if not exists opponent_snapshot  jsonb;
alter table public.pvp_matches add column if not exists status             text not null default 'done';
alter table public.pvp_matches add column if not exists rating_after       integer;
alter table public.pvp_matches add column if not exists daily_date         text;
alter table public.pvp_matches add column if not exists finished_at        timestamptz;

-- ad_rewards.kind 에 'gem' 추가 (기존 'gems' 오타는 계속 거절)
alter table public.ad_rewards drop constraint if exists ad_rewards_kind_check;
alter table public.ad_rewards add constraint ad_rewards_kind_check
  check (kind in ('gold','gear','stat','gem'));

-- 새 컬럼 제약 (이름으로 멱등 보장)
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_job_check') then
    alter table public.profiles add constraint profiles_job_check
      check (job is null or job in ('berserker','vanguard','assassin','paladin','arcanist'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'pvp_rankings_cp_check') then
    alter table public.pvp_rankings add constraint pvp_rankings_cp_check check (cp >= 0 and cp <= 100000000);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'pvp_rankings_level_check') then
    alter table public.pvp_rankings add constraint pvp_rankings_level_check check (level between 1 and 100);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'pvp_matches_status_check') then
    alter table public.pvp_matches add constraint pvp_matches_status_check
      check (status in ('pending','done','expired'));
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 2. 신규 테이블 — 지갑 원장 · 던전 일일/진행 · 오프라인 보상 원장
-- ---------------------------------------------------------------------
create table if not exists public.wallet_ledger (
  id            bigserial primary key,
  user_id       uuid not null references public.profiles(id) on delete cascade,
  currency      text not null check (currency in ('gold','gems')),
  delta         bigint not null check (delta <> 0),
  reason        text not null check (char_length(reason) between 2 and 64),
  ref           text,
  balance_after bigint not null check (balance_after >= 0),
  created_at    timestamptz not null default now()
);
create index if not exists wallet_ledger_user_idx on public.wallet_ledger (user_id, created_at desc);

create table if not exists public.dungeon_daily (
  user_id    uuid not null references auth.users(id) on delete cascade,
  dungeon    text not null check (dungeon in ('tower','gear','gold','xp')),
  day        date not null,
  used       smallint not null default 0 check (used between 0 and 7),
  gold_extra smallint not null default 0 check (gold_extra between 0 and 2),
  ad_extra   smallint not null default 0 check (ad_extra between 0 and 2),
  updated_at timestamptz not null default now(),
  primary key (user_id, dungeon, day),
  -- 하루 최대 7회 = 무료 3 + 골드 2 + 광고 2 (열린 입장 수를 넘어설 수 없다)
  constraint dungeon_daily_used_cap check (used <= 3 + gold_extra + ad_extra)
);
create index if not exists dungeon_daily_user_day_idx on public.dungeon_daily (user_id, day);

create table if not exists public.dungeon_progress (
  user_id    uuid not null references auth.users(id) on delete cascade,
  dungeon    text not null check (dungeon in ('tower','gear','gold','xp')),
  max_floor  smallint not null default 0 check (max_floor between 0 and 50),
  claimed50  boolean not null default false,
  clears     integer not null default 0 check (clears >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, dungeon)
);

create table if not exists public.offline_rewards (
  id          bigserial primary key,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  elapsed_sec integer not null check (elapsed_sec >= 0),
  capped_sec  integer not null check (capped_sec between 300 and 86400),
  gold        bigint not null default 0 check (gold >= 0),
  xp          bigint not null default 0 check (xp >= 0),
  level_up    integer not null default 0 check (level_up >= 0),
  created_at  timestamptz not null default now()
);
create index if not exists offline_rewards_user_idx on public.offline_rewards (user_id, created_at desc);

-- ---------------------------------------------------------------------
-- 3. RLS · 권한 — 새 테이블도 읽기 최소 허용, 쓰기는 SECURITY DEFINER RPC 만
-- ---------------------------------------------------------------------
alter table public.wallet_ledger   enable row level security;
alter table public.dungeon_daily   enable row level security;
alter table public.dungeon_progress enable row level security;
alter table public.offline_rewards enable row level security;

drop policy if exists wallet_ledger_select_own on public.wallet_ledger;
create policy wallet_ledger_select_own on public.wallet_ledger
  for select to authenticated using (user_id = auth.uid());

drop policy if exists dungeon_daily_select_own on public.dungeon_daily;
create policy dungeon_daily_select_own on public.dungeon_daily
  for select to authenticated using (user_id = auth.uid());

drop policy if exists dungeon_progress_select_own on public.dungeon_progress;
create policy dungeon_progress_select_own on public.dungeon_progress
  for select to authenticated using (user_id = auth.uid());

drop policy if exists offline_rewards_select_own on public.offline_rewards;
create policy offline_rewards_select_own on public.offline_rewards
  for select to authenticated using (user_id = auth.uid());

revoke all on table public.wallet_ledger, public.dungeon_daily, public.dungeon_progress, public.offline_rewards
  from public, anon, authenticated;
revoke all on sequence public.wallet_ledger_id_seq, public.offline_rewards_id_seq
  from public, anon, authenticated;

grant select on table public.wallet_ledger, public.dungeon_daily, public.dungeon_progress, public.offline_rewards
  to authenticated;
grant all on table public.wallet_ledger, public.dungeon_daily, public.dungeon_progress, public.offline_rewards
  to service_role;
grant usage, select on sequence public.wallet_ledger_id_seq, public.offline_rewards_id_seq
  to service_role;

-- profiles(gold/gems 포함) 직접 UPDATE/INSERT/DELETE 절대 금지 — SELECT 만
revoke insert, update, delete, truncate on table public.profiles from public, anon, authenticated;
revoke all on table public.profiles from anon;
grant select on table public.profiles to authenticated;

-- pvp_rankings / pvp_matches / ad_rewards / cheat_flags 도 직접 쓰기 금지 재확인
revoke insert, update, delete, truncate on table
  public.pvp_rankings, public.pvp_matches, public.ad_rewards, public.cheat_flags,
  public.tower_progress, public.items, public.market_listings, public.hero_market_listings, public.hero_hires
  from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 4. KST 시간 · 시즌 오픈 · 주간 시작 헬퍼
-- ---------------------------------------------------------------------
create or replace function public._eclipse_pvp_open_at()
returns timestamptz
language sql
stable
set search_path = public, pg_temp
as $$
  select coalesce(
    (select value::timestamptz from public.game_constants where key = 'pvp_open_at_kst'),
    '2027-01-04T00:00:00+09:00'::timestamptz
  );
$$;

create or replace function public._eclipse_pvp_is_open()
returns boolean
language sql
stable
set search_path = public, pg_temp
as $$
  select now() >= public._eclipse_pvp_open_at();
$$;

-- 시즌 첫 주 키 (오픈일이 속한 주의 월요일 KST 날짜)
create or replace function public._eclipse_pvp_season_start_week()
returns text
language sql
stable
set search_path = public, pg_temp
as $$
  select to_char(
    (public._eclipse_pvp_open_at() at time zone 'Asia/Seoul')::date
      - (extract(isodow from (public._eclipse_pvp_open_at() at time zone 'Asia/Seoul')::date)::int - 1),
    'YYYY-MM-DD');
$$;

-- ---------------------------------------------------------------------
-- 5. 지갑 증감 내부 헬퍼 — 모든 재화 증감은 이 SECURITY DEFINER 함수로만
-- ---------------------------------------------------------------------
create or replace function public._eclipse_wallet_grant(
  p_user     uuid,
  p_currency text,
  p_delta    bigint,
  p_reason   text,
  p_ref      text default null
)
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  c_max_gold constant bigint := 1000000000000000000;
  v_prof public.profiles%rowtype;
  v_new  bigint;
begin
  if p_user is null then
    raise exception using errcode = 'EC400', message = 'user_id 가 필요합니다';
  end if;
  if p_currency is null or p_currency not in ('gold', 'gems') then
    raise exception using errcode = 'EC400', message = '재화 종류가 올바르지 않습니다';
  end if;
  if p_delta is null or p_delta = 0 then
    raise exception using errcode = 'EC400', message = '재화 증감량이 올바르지 않습니다';
  end if;

  select * into v_prof from public.profiles where id = p_user for update;
  if not found then
    raise exception using errcode = 'EC404', message = '프로필을 찾을 수 없습니다';
  end if;

  if p_currency = 'gold' then
    if p_delta < 0 and v_prof.gold + p_delta < 0 then
      raise exception using errcode = 'EC402', message = '골드가 부족합니다';
    end if;
    update public.profiles
       set gold = least(c_max_gold, greatest(0::bigint, v_prof.gold + p_delta)),
           updated_at = now()
     where id = p_user
     returning gold into v_new;
  else
    if p_delta < 0 and v_prof.gems + p_delta < 0 then
      raise exception using errcode = 'EC402', message = '다이아가 부족합니다';
    end if;
    update public.profiles
       set gems = greatest(0, v_prof.gems + p_delta::integer),
           updated_at = now()
     where id = p_user
     returning gems into v_new;
  end if;

  insert into public.wallet_ledger (user_id, currency, delta, reason, ref, balance_after)
  values (p_user, p_currency, p_delta, left(coalesce(p_reason, 'rpc'), 64), p_ref, v_new);

  return v_new;
end;
$$;

-- 이상 재화 점프 자동 감지 트리거 — 한 번의 UPDATE 로 허용 상한을 넘는 골드/다이아 '증가' 시 cheat_flags 기록
--   (정상 지출·차감은 기록하지 않는다 · 심각도 1 → 6회 누적 시 risk 60 으로 거래 정지)
create or replace function public._eclipse_wallet_jump_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  c_gold_jump constant bigint := 150000000;   -- 주간 결투장 1위 1억 G 는 정상 허용
  c_gems_jump constant bigint := 500;
begin
  if (new.gold - old.gold) > c_gold_jump or (new.gems - old.gems) > c_gems_jump then
    perform public._eclipse_flag(
      new.id,
      'WALLET_JUMP',
      jsonb_build_object('gold_before', old.gold, 'gold_after', new.gold,
                         'gems_before', old.gems, 'gems_after', new.gems),
      1::smallint
    );
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_wallet_jump_guard on public.profiles;
create trigger profiles_wallet_jump_guard
  after update of gold, gems on public.profiles
  for each row execute function public._eclipse_wallet_jump_guard();

-- 레벨업 경험치 반영 헬퍼 (레벨업당 스탯 +1P · 다이아 +3 — State.gainXp 와 동일)
create or replace function public._eclipse_apply_xp(p_uid uuid, p_xp bigint)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_prof public.profiles%rowtype;
  v_xp   bigint;
  v_lvl  integer;
  v_ups  integer := 0;
begin
  select * into v_prof from public.profiles where id = p_uid for update;
  if not found then return 0; end if;
  v_xp := v_prof.xp + greatest(0, coalesce(p_xp, 0));
  v_lvl := v_prof.level;
  while v_lvl < 100 and v_xp >= public._eclipse_xp_need(v_lvl) loop
    v_xp := v_xp - public._eclipse_xp_need(v_lvl);
    v_lvl := v_lvl + 1;
    v_ups := v_ups + 1;
  end loop;
  update public.profiles
     set xp = v_xp,
         level = v_lvl::smallint,
         stat_points = stat_points + v_ups,
         gems = gems + (v_ups * 3),
         updated_at = now()
   where id = p_uid;
  return v_ups;
end;
$$;

-- ---------------------------------------------------------------------
-- 6. rpc_heartbeat — 접속 확인 + 클라이언트 시계 조작 감지
-- ---------------------------------------------------------------------
create or replace function public.rpc_heartbeat(p_client_now timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid  uuid := auth.uid();
  v_prof public.profiles%rowtype;
  v_diff bigint;
begin
  if v_uid is null then
    raise exception using errcode = 'EC401', message = '로그인이 필요합니다';
  end if;
  select * into v_prof from public.profiles where id = v_uid for update;
  if not found then
    raise exception using errcode = 'EC404', message = '프로필을 찾을 수 없습니다';
  end if;
  if p_client_now is not null then
    v_diff := abs(extract(epoch from (p_client_now - now())))::bigint;
    if v_diff > 300 then
      perform public._eclipse_flag(
        v_uid, 'TIME_MANIPULATION',
        jsonb_build_object('source', 'heartbeat', 'client_now', p_client_now,
                           'server_now', now(), 'diff_sec', v_diff),
        3::smallint
      );
    end if;
  end if;
  update public.profiles set last_seen_at = now() where id = v_uid;
  return jsonb_build_object(
    'ok', true, 'user_id', v_uid, 'server_now', now(), 'last_seen_at', now(),
    'nickname', v_prof.nickname, 'job', v_prof.job, 'level', v_prof.level,
    'gold', v_prof.gold, 'gems', v_prof.gems, 'cp_peak', v_prof.cp_peak,
    'last_offline_at', v_prof.last_offline_at
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 7. rpc_claim_offline_reward — 오프라인 보상 서버 상한 검증 (5분~24시간 · 50%)
--    · 서버가 가진 last_seen_at 기준 경과 시간만 인정 (클라이언트 시각 조작 차단)
--    · 미래 시각 · 과거 롤백 · 중복(5분 미만) 수령 시도는 cheat_flags 기록 후 거절
-- ---------------------------------------------------------------------
create or replace function public.rpc_claim_offline_reward(p_client_last_seen timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  c_min_sec   constant integer := 300;
  c_max_sec   constant integer := 86400;
  c_eff       constant double precision := 0.50;
  c_avg_clear constant double precision := 95;
  c_max_gold  constant bigint := 1000000000000000000;
  v_uid       uuid := auth.uid();
  v_prof      public.profiles%rowtype;
  v_base      timestamptz;
  v_raw       bigint;
  v_cap_sec   integer;
  v_stage     public.stage_config%rowtype;
  v_online    double precision;
  v_gold      bigint;
  v_xp        bigint;
  v_ups       integer := 0;
  v_claim_id  bigint;
begin
  if v_uid is null then
    raise exception using errcode = 'EC401', message = '로그인이 필요합니다';
  end if;

  select * into v_prof from public.profiles where id = v_uid for update;
  if not found then
    raise exception using errcode = 'EC404', message = '프로필을 찾을 수 없습니다';
  end if;

  -- 치트 탐지 1 — 클라이언트가 미래 시각을 보냄
  if p_client_last_seen is not null and p_client_last_seen > now() + interval '60 seconds' then
    perform public._eclipse_flag(
      v_uid, 'TIME_MANIPULATION',
      jsonb_build_object('source', 'offline_future', 'client_last_seen', p_client_last_seen, 'server_now', now()),
      4::smallint
    );
    return public._eclipse_error('EC422', '비정상적인 시간 값이 감지되어 보상이 거절되었습니다');
  end if;

  -- 치트 탐지 2 — 클라이언트가 서버의 마지막 접속 시각보다 2분 넘게 과거로 되돌림
  if p_client_last_seen is not null and v_prof.last_seen_at is not null
     and p_client_last_seen < v_prof.last_seen_at - interval '120 seconds' then
    perform public._eclipse_flag(
      v_uid, 'TIME_MANIPULATION',
      jsonb_build_object('source', 'offline_rollback', 'client_last_seen', p_client_last_seen,
                         'server_last_seen', v_prof.last_seen_at),
      4::smallint
    );
    return public._eclipse_error('EC422', '비정상적인 시간 값이 감지되어 보상이 거절되었습니다');
  end if;

  -- 서버 기준 오프라인 경과 시간: 마지막 오프라인 수령(또는 마지막 접속) 이후
  v_base := greatest(coalesce(v_prof.last_offline_at, v_prof.last_seen_at, now()), coalesce(v_prof.last_seen_at, now()));
  v_raw := floor(extract(epoch from (now() - v_base)))::bigint;
  if v_raw < c_min_sec then
    perform public._eclipse_flag(
      v_uid, 'OFFLINE_DUPLICATE',
      jsonb_build_object('elapsed_sec', v_raw, 'base', v_base),
      2::smallint
    );
    return public._eclipse_error('EC409', '수령할 오프라인 보상이 없습니다');
  end if;

  v_cap_sec := least(v_raw, c_max_sec)::integer;

  select * into v_stage
    from public.stage_config
   where stage_id = greatest(0, least(59, v_prof.best_stage));
  if not found then
    select * into v_stage from public.stage_config where stage_id = 0;
  end if;

  v_online := v_cap_sec::double precision / c_avg_clear;
  v_gold := greatest(0::bigint, floor(v_stage.gold::double precision * v_online * c_eff + 0.5)::bigint);
  v_xp := greatest(0::bigint, floor(v_stage.xp::double precision * v_online * c_eff + 0.5)::bigint);
  -- 하루 상한(24시간)을 넘는 지급은 구조적으로 불가 (capped_sec 기준으로만 계산)
  if v_gold > c_max_gold then v_gold := c_max_gold; end if;

  update public.profiles
     set gold = least(c_max_gold, gold + v_gold),
         last_seen_at = now(),
         last_offline_at = now(),
         updated_at = now()
   where id = v_uid;

  if v_gold > 0 then
    insert into public.wallet_ledger (user_id, currency, delta, reason, ref, balance_after)
    select id, 'gold', v_gold, 'offline_reward', 'offline', gold from public.profiles where id = v_uid;
  end if;
  if v_xp > 0 then
    v_ups := public._eclipse_apply_xp(v_uid, v_xp);
  end if;

  insert into public.offline_rewards (user_id, elapsed_sec, capped_sec, gold, xp, level_up)
  values (v_uid, least(v_raw, 2147483647)::integer, v_cap_sec, v_gold, v_xp, v_ups)
  returning id into v_claim_id;

  select * into v_prof from public.profiles where id = v_uid;
  return jsonb_build_object(
    'ok', true, 'claim_id', v_claim_id,
    'elapsed_sec', v_raw, 'capped_sec', v_cap_sec, 'capped', v_raw > c_max_sec,
    'efficiency', c_eff, 'gold', v_gold, 'xp', v_xp, 'level_up', v_ups,
    'level', v_prof.level, 'xp_after', v_prof.xp,
    'gold_after', v_prof.gold, 'gems_after', v_prof.gems
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 8. rpc_grant_ad_reward — AdMob SSV 보상 지급 (service_role 전용 · 002 함수 갱신)
--    · 기존 gold 5/gear 5/stat 1 유지 + 신규 gem 10회/일 × 10◆
--    · transaction_id(tx_id) UNIQUE → 리플레이 차단. 같은 tx 재전송은 중복 수령 시도로
--      cheat_flags(AD_REWARD_DUPLICATE) 기록 후 기존 duplicate 응답 반환.
--    · 다른 유저의 tx_id 도용 시도는 AD_REWARD_HIJACK(심각도 4) 기록 후 EC409 오류 반환.
-- ---------------------------------------------------------------------
create or replace function public.rpc_grant_ad_reward(
  p_user_id uuid,
  p_tx_id   text,
  p_kind    text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  c_max_gold constant bigint := 1000000000000000000;
  c_bag_max  constant int    := 30;
  v_prof    public.profiles%rowtype;
  v_existing public.ad_rewards%rowtype;
  v_today   date;
  v_cap     integer;
  v_used    integer;
  v_amount  bigint;
  v_prog    smallint;
  v_g       smallint;
  v_payload jsonb;
  v_item    public.items%rowtype;
  v_result  jsonb;
  v_row     public.ad_rewards%rowtype;
  v_bag     integer;
begin
  if p_user_id is null then
    raise exception using errcode = 'EC400', message = 'user_id 가 필요합니다';
  end if;
  if p_tx_id is null or char_length(p_tx_id) < 8 or char_length(p_tx_id) > 200 then
    raise exception using errcode = 'EC400', message = 'transaction_id 가 올바르지 않습니다';
  end if;
  if p_kind is null or p_kind not in ('gold', 'gear', 'stat', 'gem') then
    raise exception using errcode = 'EC400', message = '광고 보상 종류가 올바르지 않습니다';
  end if;

  select * into v_prof from public.profiles where id = p_user_id for update;
  if not found then
    raise exception using errcode = 'EC404', message = '프로필을 찾을 수 없습니다';
  end if;

  -- 리플레이 차단 1: 이미 지급된 transaction_id → 중복 수령 시도 자동 기록
  select * into v_existing from public.ad_rewards where tx_id = p_tx_id;
  if found then
    if v_existing.user_id <> p_user_id then
      perform public._eclipse_flag(
        p_user_id, 'AD_REWARD_HIJACK',
        jsonb_build_object('tx_id', p_tx_id, 'owner_id', v_existing.user_id, 'kind', p_kind),
        4::smallint
      );
      return public._eclipse_error('EC409', '다른 사용자의 광고 보상입니다');
    end if;
    perform public._eclipse_flag(
      p_user_id, 'AD_REWARD_DUPLICATE',
      jsonb_build_object('tx_id', p_tx_id, 'kind', v_existing.kind, 'reward_date', v_existing.reward_date),
      3::smallint
    );
    return jsonb_build_object(
      'ok', true, 'duplicate', true, 'kind', v_existing.kind,
      'reward', v_existing.result, 'reward_date', v_existing.reward_date,
      'used', null, 'cap', null
    );
  end if;

  -- KST 날짜 기준 일일 상한: gold 5 · gear 5 · stat 1 · gem 10
  v_today := public._eclipse_kst_date();
  v_cap := case p_kind when 'gold' then 5 when 'gear' then 5 when 'gem' then 10 else 1 end;
  select count(*) into v_used
    from public.ad_rewards
   where user_id = p_user_id and kind = p_kind and reward_date = v_today;
  if v_used >= v_cap then
    -- gem 은 치트 플래그를 남기고 jsonb 오류로 거절 (기존 gold/gear/stat 은 002 호환 RAISE 유지)
    if p_kind = 'gem' then
      perform public._eclipse_flag(
        p_user_id, 'AD_REWARD_OVER_CAP',
        jsonb_build_object('kind', p_kind, 'used', v_used, 'cap', v_cap, 'tx_id', p_tx_id),
        2::smallint
      );
      return public._eclipse_error('EC429', '오늘의 광고 보상 횟수를 모두 사용했습니다');
    end if;
    raise exception using errcode = 'EC429', message = '오늘의 광고 보상 횟수를 모두 사용했습니다';
  end if;

  if p_kind = 'gold' then
    v_amount := greatest(15000::bigint, v_prof.level::bigint * 5500 + greatest(v_prof.best_stage, 0)::bigint * 2000);
    update public.profiles
       set gold = least(c_max_gold, gold + v_amount), updated_at = now()
     where id = p_user_id returning * into v_prof;
    v_result := jsonb_build_object('gold', v_amount, 'balance', v_prof.gold);

  elsif p_kind = 'gear' then
    select count(*) into v_bag
      from public.items where owner_id = p_user_id and equipped = false and is_listed = false;
    if v_bag >= c_bag_max then
      raise exception using errcode = 'EC409', message = '가방이 가득 찼습니다 (30/30) — 가방을 비운 뒤 광고를 시청하세요';
    end if;
    v_prog := greatest(v_prof.best_stage, 0)::smallint;
    v_g := greatest(2::smallint, public._eclipse_roll_grade(v_prog, 0));
    v_payload := public._eclipse_roll_item(v_prog, v_g, null);
    insert into public.items (owner_id, slot, base_key, grade, stats, source)
    values (p_user_id, v_payload->>'slot', v_payload->>'base_key',
            (v_payload->>'grade')::smallint, v_payload, 'ad')
    returning * into v_item;
    v_result := jsonb_build_object('item', public._eclipse_item_json(v_item));

  elsif p_kind = 'gem' then
    v_amount := 10;
    update public.profiles
       set gems = gems + v_amount::integer, updated_at = now()
     where id = p_user_id returning * into v_prof;
    insert into public.wallet_ledger (user_id, currency, delta, reason, ref, balance_after)
    values (p_user_id, 'gems', v_amount, 'ad_reward_gem', p_tx_id, v_prof.gems);
    v_result := jsonb_build_object('gems', v_amount, 'balance', v_prof.gems);

  else  -- stat
    update public.profiles
       set stat_points = stat_points + 1, updated_at = now()
     where id = p_user_id returning * into v_prof;
    v_result := jsonb_build_object('stat_points', 1, 'total', v_prof.stat_points);
  end if;

  begin
    insert into public.ad_rewards (tx_id, user_id, kind, reward_date, result)
    values (p_tx_id, p_user_id, p_kind, v_today, v_result)
    returning * into v_row;
  exception when unique_violation then
    raise exception using errcode = 'EC409', message = '이미 처리 중인 광고 보상입니다';
  end;

  return jsonb_build_object(
    'ok', true, 'duplicate', false, 'kind', p_kind, 'reward', v_result,
    'reward_date', v_today, 'used', v_used + 1, 'cap', v_cap,
    'tx_id', v_row.tx_id, 'reward_id', v_row.id
  );
end;
$$;

-- 오늘의 광고 보상 사용 현황 (클라이언트 표시용 · 본인 것만)
create or replace function public.rpc_ad_reward_status()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_today date;
  v_gold int; v_gear int; v_stat int; v_gem int;
begin
  if v_uid is null then
    raise exception using errcode = 'EC401', message = '로그인이 필요합니다';
  end if;
  v_today := public._eclipse_kst_date();
  select count(*) filter (where kind = 'gold')::int,
         count(*) filter (where kind = 'gear')::int,
         count(*) filter (where kind = 'stat')::int,
         count(*) filter (where kind = 'gem')::int
    into v_gold, v_gear, v_stat, v_gem
    from public.ad_rewards
   where user_id = v_uid and reward_date = v_today;
  return jsonb_build_object('ok', true, 'date', v_today,
    'gold', jsonb_build_object('used', v_gold, 'cap', 5),
    'gear', jsonb_build_object('used', v_gear, 'cap', 5),
    'stat', jsonb_build_object('used', v_stat, 'cap', 1),
    'gem',  jsonb_build_object('used', v_gem, 'cap', 10, 'amount', 10));
end;
$$;

-- ---------------------------------------------------------------------
-- 9. 4종 던전 — 하루 3 + 골드 2 + 광고 2 = 7회 제한 · 층별 보상 서버 상한
-- ---------------------------------------------------------------------
create or replace function public._eclipse_gold_dungeon_gold(p_floor integer)
returns bigint
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  v_f int := greatest(1, least(50, coalesce(p_floor, 1)));
  a numeric[][] := '{{1,15000},{10,70000},{25,280000},{35,650000},{40,1000000},{50,1800000}}'::numeric[][];
  i int := 2;
  f0 numeric; v0 numeric; f1 numeric; v1 numeric; t numeric; v numeric;
begin
  while i < array_length(a, 1) and v_f > a[i][1] loop i := i + 1; end loop;
  f0 := a[i - 1][1]; v0 := a[i - 1][2]; f1 := a[i][1]; v1 := a[i][2];
  if v_f >= f1 then return v1::bigint; end if;
  t := (v_f - f0) / (f1 - f0);
  v := exp(ln(v0) + (ln(v1) - ln(v0)) * t);
  return (round(v / 100) * 100)::bigint;
end;
$$;

create or replace function public._eclipse_xp_dungeon_xp(p_floor integer)
returns bigint
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
    when greatest(1, least(50, coalesce(p_floor, 1))) <= 1 then 210::bigint
    when greatest(1, least(50, coalesce(p_floor, 1))) >= 50 then 2414003::bigint
    else round(exp(ln(210::numeric) + (ln(2414003::numeric) - ln(210::numeric))
         * (greatest(1, least(50, coalesce(p_floor, 1))) - 1) / 49.0))::bigint
  end;
$$;

create or replace function public._eclipse_tower_first_gems(p_floor integer)
returns integer
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
    when p_floor % 10 = 0 then 0
    when p_floor in (9, 19, 29, 39, 49)
      then (array[25, 30, 35, 42, 50])[array_position(array[9, 19, 29, 39, 49], p_floor)]
    else (array[10, 15, 20, 25, 30])[least(5, greatest(1, ((p_floor - 1) / 10) + 1))]
  end;
$$;

create or replace function public.rpc_dungeon_enter(p_dungeon text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  c_free constant int := 3;
  c_gold_max constant int := 2;
  c_ad_max constant int := 2;
  v_uid uuid := auth.uid();
  v_key text := lower(coalesce(p_dungeon, ''));
  v_day date := public._eclipse_kst_date();
  v_row public.dungeon_daily%rowtype;
  v_limit int;
begin
  if v_uid is null then
    raise exception using errcode = 'EC401', message = '로그인이 필요합니다';
  end if;
  if v_key not in ('tower', 'gear', 'gold', 'xp') then
    raise exception using errcode = 'EC400', message = '던전 종류가 올바르지 않습니다';
  end if;

  insert into public.dungeon_daily (user_id, dungeon, day) values (v_uid, v_key, v_day)
  on conflict (user_id, dungeon, day) do nothing;

  select * into v_row from public.dungeon_daily
   where user_id = v_uid and dungeon = v_key and day = v_day

  for update;

  v_limit := c_free + v_row.gold_extra + v_row.ad_extra;
  if v_row.used >= v_limit then
    perform public._eclipse_flag(
      v_uid, 'DUNGEON_OVER_LIMIT',
      jsonb_build_object('dungeon', v_key, 'used', v_row.used, 'limit', v_limit, 'day', v_day),
      2::smallint
    );
    return public._eclipse_error('EC429', '오늘 입장 횟수를 모두 사용했습니다');
  end if;

  update public.dungeon_daily
     set used = used + 1, updated_at = now()
   where user_id = v_uid and dungeon = v_key and day = v_day
   returning * into v_row;

  v_limit := c_free + v_row.gold_extra + v_row.ad_extra;
  return jsonb_build_object(
    'ok', true, 'dungeon', v_key, 'day', v_day,
    'used', v_row.used, 'limit', v_limit, 'remaining', v_limit - v_row.used,
    'gold_extra', v_row.gold_extra, 'ad_extra', v_row.ad_extra,
    'gold_extra_left', c_gold_max - v_row.gold_extra, 'ad_extra_left', c_ad_max - v_row.ad_extra,
    'exhausted', v_row.used >= v_limit
  );
end;
$$;

create or replace function public.rpc_dungeon_buy_extra(p_dungeon text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  c_free constant int := 3;
  c_gold_max constant int := 2;
  c_ad_max constant int := 2;
  c_cost constant bigint := 1000000;
  v_uid uuid := auth.uid();
  v_key text := lower(coalesce(p_dungeon, ''));
  v_day date := public._eclipse_kst_date();
  v_row public.dungeon_daily%rowtype;
  v_limit int;
  v_gold bigint;
begin
  if v_uid is null then
    raise exception using errcode = 'EC401', message = '로그인이 필요합니다';
  end if;
  if v_key not in ('tower', 'gear', 'gold', 'xp') then
    raise exception using errcode = 'EC400', message = '던전 종류가 올바르지 않습니다';
  end if;

  insert into public.dungeon_daily (user_id, dungeon, day) values (v_uid, v_key, v_day)
  on conflict (user_id, dungeon, day) do nothing;
  select * into v_row from public.dungeon_daily
   where user_id = v_uid and dungeon = v_key and day = v_day
   for update;

  v_limit := c_free + v_row.gold_extra + v_row.ad_extra;
  if v_row.used < v_limit then
    return public._eclipse_error('EC409', '남은 입장을 모두 사용한 뒤 구매할 수 있습니다');
  end if;
  if v_row.gold_extra >= c_gold_max then
    perform public._eclipse_flag(
      v_uid, 'DUNGEON_OVER_LIMIT',
      jsonb_build_object('dungeon', v_key, 'kind', 'gold_extra', 'gold_extra', v_row.gold_extra, 'day', v_day),
      2::smallint
    );
    return public._eclipse_error('EC429', '골드 추가 입장은 하루 2회까지 구매할 수 있습니다');
  end if;

  -- _eclipse_wallet_grant 가 profiles FOR UPDATE · 잔액 검증(EC402) · 원장 기록까지 처리
  v_gold := public._eclipse_wallet_grant(v_uid, 'gold', -c_cost, 'dungeon_extra_entry', v_key);

  update public.dungeon_daily
     set gold_extra = gold_extra + 1, updated_at = now()
   where user_id = v_uid and dungeon = v_key and day = v_day
   returning * into v_row;

  v_limit := c_free + v_row.gold_extra + v_row.ad_extra;
  return jsonb_build_object(
    'ok', true, 'dungeon', v_key, 'day', v_day, 'cost', c_cost, 'gold', v_gold,
    'used', v_row.used, 'limit', v_limit, 'remaining', v_limit - v_row.used,
    'gold_extra', v_row.gold_extra, 'ad_extra', v_row.ad_extra,
    'gold_extra_left', c_gold_max - v_row.gold_extra, 'ad_extra_left', c_ad_max - v_row.ad_extra
  );
end;
$$;

create or replace function public.rpc_dungeon_ad_extra(p_dungeon text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  c_free constant int := 3;
  c_gold_max constant int := 2;
  c_ad_max constant int := 2;
  v_uid uuid := auth.uid();
  v_key text := lower(coalesce(p_dungeon, ''));
  v_day date := public._eclipse_kst_date();
  v_row public.dungeon_daily%rowtype;
  v_limit int;
begin
  if v_uid is null then
    raise exception using errcode = 'EC401', message = '로그인이 필요합니다';
  end if;
  if v_key not in ('tower', 'gear', 'gold', 'xp') then
    raise exception using errcode = 'EC400', message = '던전 종류가 올바르지 않습니다';
  end if;

  insert into public.dungeon_daily (user_id, dungeon, day) values (v_uid, v_key, v_day)
  on conflict (user_id, dungeon, day) do nothing;
  select * into v_row from public.dungeon_daily
   where user_id = v_uid and dungeon = v_key and day = v_day
   for update;

  v_limit := c_free + v_row.gold_extra + v_row.ad_extra;
  if v_row.used < v_limit then
    return public._eclipse_error('EC409', '남은 입장을 모두 사용한 뒤 광고로 추가할 수 있습니다');
  end if;
  if v_row.gold_extra < c_gold_max then
    return public._eclipse_error('EC409', '골드 추가 입장 2회를 전부 소진한 뒤 광고로 추가할 수 있습니다');
  end if;
  if v_row.ad_extra >= c_ad_max then
    perform public._eclipse_flag(
      v_uid, 'DUNGEON_OVER_LIMIT',
      jsonb_build_object('dungeon', v_key, 'kind', 'ad_extra', 'ad_extra', v_row.ad_extra, 'day', v_day),
      2::smallint
    );
    return public._eclipse_error('EC429', '오늘 입장 횟수를 모두 사용했습니다');
  end if;

  update public.dungeon_daily
     set ad_extra = ad_extra + 1, updated_at = now()
   where user_id = v_uid and dungeon = v_key and day = v_day
   returning * into v_row;

  v_limit := c_free + v_row.gold_extra + v_row.ad_extra;
  return jsonb_build_object(
    'ok', true, 'dungeon', v_key, 'day', v_day,
    'used', v_row.used, 'limit', v_limit, 'remaining', v_limit - v_row.used,
    'gold_extra', v_row.gold_extra, 'ad_extra', v_row.ad_extra,
    'gold_extra_left', c_gold_max - v_row.gold_extra, 'ad_extra_left', c_ad_max - v_row.ad_extra
  );
end;
$$;

-- 던전 층 클리어 보상 — 서버가 상한·순차 해금을 검증하고 보상을 직접 지급
create or replace function public.rpc_dungeon_claim_floor(
  p_dungeon text,
  p_floor   integer,
  p_win     boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  c_max_gold constant bigint := 1000000000000000000;
  c_bag_cap  constant integer := 300;
  v_uid   uuid := auth.uid();
  v_key   text := lower(coalesce(p_dungeon, ''));
  v_prog  public.dungeon_progress%rowtype;
  v_prof  public.profiles%rowtype;
  v_tp    public.tower_progress%rowtype;
  v_stage public.stage_config%rowtype;
  v_cell  jsonb;
  v_si    int;
  v_diff  int;
  v_xp_mul   numeric;
  v_gold_mul numeric;
  v_first boolean;
  v_gold bigint := 0;
  v_xp   bigint := 0;
  v_gems int := 0;
  v_trait_gain int := 0;
  v_ups  int := 0;
  v_items int := 0;
  v_grade smallint;
  v_payload jsonb;
  v_item public.items%rowtype;
  v_bag_count int;
  v_bonus_mythic boolean := false;
  v_item_json jsonb := null;
begin
  if v_uid is null then
    raise exception using errcode = 'EC401', message = '로그인이 필요합니다';
  end if;
  if v_key not in ('tower', 'gear', 'gold', 'xp') then
    raise exception using errcode = 'EC400', message = '던전 종류가 올바르지 않습니다';
  end if;
  if p_floor is null or p_floor < 1 or p_floor > 50 then
    raise exception using errcode = 'EC400', message = '층은 1~50 사이여야 합니다';
  end if;
  if p_win is null then
    raise exception using errcode = 'EC400', message = '승패 결과가 필요합니다';
  end if;

  insert into public.dungeon_progress (user_id, dungeon) values (v_uid, v_key)
  on conflict (user_id, dungeon) do nothing;
  select * into v_prog from public.dungeon_progress where user_id = v_uid and dungeon = v_key for update;

  if p_floor > v_prog.max_floor + 1 then
    perform public._eclipse_flag(
      v_uid, 'DUNGEON_SKIP',
      jsonb_build_object('dungeon', v_key, 'floor', p_floor, 'max_floor', v_prog.max_floor),
      3::smallint
    );
    return public._eclipse_error('EC409', '이전 층을 먼저 클리어해야 합니다');
  end if;

  if p_win is not true then
    update public.dungeon_progress set clears = clears + 1, updated_at = now()
     where user_id = v_uid and dungeon = v_key;
    return jsonb_build_object('ok', true, 'win', false, 'dungeon', v_key, 'floor', p_floor);
  end if;

  v_first := (p_floor = v_prog.max_floor + 1);

  select * into v_prof from public.profiles where id = v_uid for update;
  if not found then
    raise exception using errcode = 'EC404', message = '프로필을 찾을 수 없습니다';
  end if;

  -- 층별 스테이지 셀 (game_constants.tower_floor_cells: [[si,diff],...]) 과 난이도 배율
  v_cell := (select value::jsonb from public.game_constants where key = 'tower_floor_cells');
  v_cell := coalesce(v_cell -> (p_floor - 1), '[0,0]'::jsonb);
  v_si := greatest(0, least(59, coalesce((v_cell ->> 0)::int, 0)));
  v_diff := greatest(0, least(2, coalesce((v_cell ->> 1)::int, 0)));
  v_xp_mul := (array[1.0, 2.4, 9.0]::numeric[])[v_diff + 1];
  v_gold_mul := (array[1.0, 2.8, 14.0]::numeric[])[v_diff + 1];

  select * into v_stage from public.stage_config where stage_id = v_si;
  if not found then
    select * into v_stage from public.stage_config where stage_id = 0;
  end if;

  if v_key = 'tower' then
    insert into public.tower_progress (user_id) values (v_uid) on conflict (user_id) do nothing;
    select * into v_tp from public.tower_progress where user_id = v_uid for update;
    if v_first then
      v_gems := public._eclipse_tower_first_gems(p_floor);
      v_xp := round(v_stage.xp::numeric * v_xp_mul)::bigint;
      if p_floor % 10 = 0 then
        v_trait_gain := greatest(0, least(5, p_floor / 10) - v_tp.trait_claimed);
      end if;
      update public.tower_progress
         set max_floor = greatest(max_floor, p_floor::smallint),
             trait_claimed = (trait_claimed + v_trait_gain)::smallint,
             clears = clears + 1,
             first_clears = case when p_floor = any(first_clears) then first_clears else array_append(first_clears, p_floor) end,
             updated_at = now()
       where user_id = v_uid;
    else
      v_gold := round(v_stage.gold::numeric * v_gold_mul * 5 * 0.25)::bigint;
      v_xp := round(v_stage.xp::numeric * v_xp_mul * 0.25)::bigint;
      update public.tower_progress set clears = clears + 1, updated_at = now() where user_id = v_uid;
    end if;

  elsif v_key = 'gear' then
    v_xp := round(v_stage.xp::numeric * v_xp_mul)::bigint;
    select count(*) into v_bag_count from public.items
     where owner_id = v_uid and equipped = false and is_listed = false;
    if v_bag_count < c_bag_cap then
      v_grade := public._eclipse_roll_grade(v_si::smallint, 0, v_diff::smallint);
      v_payload := public._eclipse_roll_item(v_si::smallint, v_grade, null, v_diff::smallint);
      insert into public.items (owner_id, slot, base_key, grade, stats, source)
      values (v_uid, v_payload->>'slot', v_payload->>'base_key', (v_payload->>'grade')::smallint, v_payload, 'battle')
      returning * into v_item;
      v_items := v_items + 1;
      v_item_json := public._eclipse_item_json(v_item);
      v_bag_count := v_bag_count + 1;
    end if;
    if p_floor = 50 and v_first and not v_prog.claimed50 and v_bag_count < c_bag_cap then
      v_payload := public._eclipse_roll_item(v_si::smallint, 5::smallint, null, v_diff::smallint);
      insert into public.items (owner_id, slot, base_key, grade, stats, source)
      values (v_uid, v_payload->>'slot', v_payload->>'base_key', 5::smallint, v_payload, 'battle')
      returning * into v_item;
      v_items := v_items + 1;
      v_bonus_mythic := true;
    end if;

  elsif v_key = 'gold' then
    v_gold := public._eclipse_gold_dungeon_gold(p_floor);

  else -- xp
    v_xp := public._eclipse_xp_dungeon_xp(p_floor);
  end if;

  -- 보상 지급 (서버 상한 내)
  if v_gold > 0 then
    perform public._eclipse_wallet_grant(v_uid, 'gold', v_gold, 'dungeon_claim', v_key || ':' || p_floor);
  end if;
  if v_gems > 0 then
    perform public._eclipse_wallet_grant(v_uid, 'gems', v_gems::bigint, 'dungeon_claim_gem', v_key || ':' || p_floor);
  end if;
  if v_xp > 0 then
    v_ups := public._eclipse_apply_xp(v_uid, v_xp);
  end if;

  update public.dungeon_progress
     set max_floor = case when v_first then p_floor::smallint else max_floor end,
         claimed50 = case when v_key = 'gear' and p_floor = 50 and v_first then true else claimed50 end,
         clears = clears + 1,
         updated_at = now()
   where user_id = v_uid and dungeon = v_key
   returning * into v_prog;

  select * into v_prof from public.profiles where id = v_uid;
  return jsonb_build_object(
    'ok', true, 'win', true, 'dungeon', v_key, 'floor', p_floor, 'first', v_first,
    'gold', v_gold, 'xp', v_xp, 'gems', v_gems, 'trait_gain', v_trait_gain,
    'level_up', v_ups, 'level', v_prof.level, 'gold_after', v_prof.gold, 'gems_after', v_prof.gems,
    'items', v_items, 'item', v_item_json, 'bonus_mythic', v_bonus_mythic,
    'max_floor', v_prog.max_floor, 'claimed50', v_prog.claimed50
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 10. 거래소 장비 스냅샷 등록 — 서버 items 원장에 없는 로컬 장비(uid 숫자)를
--     서버 거래소(market_listings)에 올리기 위한 v1.1.0 RPC (영웅 이상 · 수수료 5% 선납)
-- ---------------------------------------------------------------------
create or replace function public.rpc_list_gear_snapshot(
  p_item_snapshot jsonb,
  p_price         bigint
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  c_min_price constant bigint := 100;
  c_max_price constant bigint := 99999999;
  v_uid uuid := auth.uid();
  v_prof public.profiles%rowtype;
  v_slot text;
  v_base text;
  v_grade int;
  v_enh int;
  v_stats jsonb;
  v_item public.items%rowtype;
  v_listing public.market_listings%rowtype;
  v_fee bigint;
  v_gold_after bigint;
begin
  if v_uid is null then
    raise exception using errcode = 'EC401', message = '로그인이 필요합니다';
  end if;
  if p_item_snapshot is null or jsonb_typeof(p_item_snapshot) <> 'object' then
    raise exception using errcode = 'EC400', message = '장비 정보가 올바르지 않습니다';
  end if;
  if octet_length(p_item_snapshot::text) > 16384 then
    raise exception using errcode = 'EC400', message = '장비 정보가 너무 큽니다';
  end if;
  if p_price is null or p_price < c_min_price or p_price > c_max_price then
    raise exception using errcode = 'EC400', message = '가격은 100 ~ 99,999,999 G 사이의 정수여야 합니다';
  end if;

  v_slot := coalesce(p_item_snapshot ->> 'slot', '');
  if v_slot not in ('weapon', 'armor', 'helm', 'shield', 'ring', 'boots') then
    raise exception using errcode = 'EC400', message = '장비 부위가 올바르지 않습니다';
  end if;
  v_base := btrim(coalesce(p_item_snapshot ->> 'baseKey', p_item_snapshot ->> 'base_key', ''));
  if char_length(v_base) < 1 or char_length(v_base) > 30 then
    raise exception using errcode = 'EC400', message = '장비 이름이 올바르지 않습니다';
  end if;
  v_grade := coalesce((p_item_snapshot ->> 'grade')::int, -1);
  if v_grade < 3 or v_grade > 5 then
    return public._eclipse_error('HERO_GRADE_REQUIRED', '영웅 등급 이상 장비만 거래소에 등록할 수 있습니다');
  end if;
  v_enh := coalesce((p_item_snapshot ->> 'enh')::int, 0);
  if v_enh < 0 or v_enh > 15 then
    raise exception using errcode = 'EC400', message = '강화 수치가 올바르지 않습니다';
  end if;

  v_stats := jsonb_build_object(
    'bonus', coalesce(p_item_snapshot -> 'bonus', '[]'::jsonb),
    'skill', p_item_snapshot -> 'skill',
    'ilvl', greatest(1, least(120, coalesce((p_item_snapshot ->> 'ilvl')::int, 1))),
    'name', coalesce(p_item_snapshot ->> 'name', v_base),
    'baseKey', v_base
  );

  select * into v_prof from public.profiles where id = v_uid for update;
  if not found then raise exception using errcode = 'EC404', message = '프로필을 찾을 수 없습니다'; end if;
  if v_prof.trade_banned then
    raise exception using errcode = 'EC403',
      message = '거래소 이용이 제한된 계정입니다' || coalesce(' (' || v_prof.ban_reason || ')', '');
  end if;
  if v_prof.nickname is null then
    raise exception using errcode = 'EC409', message = '거래소 등록 전에 닉네임을 설정해 주세요';
  end if;

  v_fee := public._eclipse_list_fee(p_price);
  if v_prof.gold < v_fee then
    raise exception using errcode = 'EC402', message = '등록 수수료가 부족합니다 · 필요 ' || v_fee || ' G';
  end if;

  insert into public.items (owner_id, slot, base_key, grade, enhance, stats, is_listed, source)
  values (v_uid, v_slot, v_base, v_grade::smallint, v_enh::smallint, v_stats, true, 'battle')
  returning * into v_item;

  insert into public.market_listings (seller_id, seller_nickname, item_id, price)
  values (v_uid, v_prof.nickname, v_item.id, p_price)
  returning * into v_listing;

  if v_fee > 0 then
    v_gold_after := public._eclipse_wallet_grant(v_uid, 'gold', -v_fee, 'exchange_list_fee', v_listing.id::text);
  else
    v_gold_after := v_prof.gold;
  end if;

  return jsonb_build_object(
    'ok', true, 'listing_id', v_listing.id, 'item_id', v_item.id, 'price', v_listing.price,
    'fee', v_fee, 'net', p_price - v_fee, 'gold', v_gold_after,
    'seller_nickname', v_listing.seller_nickname, 'status', v_listing.status,
    'created_at', v_listing.created_at, 'item', public._eclipse_item_json(v_item)
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 11. 실유저 결투장 — 3인 파티 스냅샷 기반 매칭 · 순위 교환 · 레이팅 · 주간 정산
-- ---------------------------------------------------------------------
-- 주간 롤오버 + 일일 리셋 (호출자가 이미 잠근 행을 다시 잠그고 롤오버 결과를 돌려준다)
create or replace function public._eclipse_pvp_rollover(p_uid uuid)
returns public.pvp_rankings
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_week text := public._eclipse_kst_week_key();
  v_date text := to_char(public._eclipse_kst_date(), 'YYYY-MM-DD');
  v_open_week text := public._eclipse_pvp_season_start_week();
  v_row public.pvp_rankings%rowtype;
begin
  select * into v_row from public.pvp_rankings where user_id = p_uid for update;
  if not found then return null; end if;

  if v_row.week_key <> v_week then
    -- 시즌 첫 주 이전(잠금 기간)의 주는 정산하지 않는다 (500,000 G 유령 정산 방지)
    if v_row.week_key >= v_open_week
       and v_row.last_settled_week is distinct from v_row.week_key
       and not (v_row.claimed_weeks ? v_row.week_key) then
      update public.pvp_rankings
         set pending_week = v_row.week_key,
             pending_rank = v_row.rank,
             pending_gold = public._eclipse_pvp_weekly_gold(v_row.rank),
             week_key     = v_week,
             daily_date   = v_date,
             daily_used   = 0,
             updated_at   = now()
       where user_id = p_uid
       returning * into v_row;
    else
      update public.pvp_rankings
         set week_key = v_week, daily_date = v_date, daily_used = 0, updated_at = now()
       where user_id = p_uid
       returning * into v_row;
    end if;
  elsif v_row.daily_date <> v_date then
    update public.pvp_rankings
       set daily_date = v_date, daily_used = 0, updated_at = now()
     where user_id = p_uid
     returning * into v_row;
  end if;

  return v_row;
end;
$$;

-- 방어 파티(3인 스냅샷) 등록 — 실유저 래더 진입
create or replace function public.rpc_pvp_set_defense(
  p_snapshot jsonb,
  p_cp       bigint,
  p_job      text default null,
  p_level    integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_prof public.profiles%rowtype;
  v_week text := public._eclipse_kst_week_key();
  v_date text := to_char(public._eclipse_kst_date(), 'YYYY-MM-DD');
  v_row public.pvp_rankings%rowtype;
  v_job text;
  v_level int;
  v_cp bigint;
  v_rank int;
  v_is_new boolean := false;
  v_heroes jsonb;
begin
  if v_uid is null then
    raise exception using errcode = 'EC401', message = '로그인이 필요합니다';
  end if;
  if p_snapshot is null or jsonb_typeof(p_snapshot) <> 'object' then
    raise exception using errcode = 'EC400', message = '방어 파티 스냅샷이 올바르지 않습니다';
  end if;
  if octet_length(p_snapshot::text) > 16384 then
    raise exception using errcode = 'EC400', message = '방어 파티 스냅샷이 너무 큽니다';
  end if;
  v_heroes := p_snapshot -> 'heroes';
  if v_heroes is null or jsonb_typeof(v_heroes) <> 'array'
     or jsonb_array_length(v_heroes) < 1 or jsonb_array_length(v_heroes) > 3 then
    raise exception using errcode = 'EC400', message = '방어 파티는 1~3명이어야 합니다';
  end if;
  if exists (
    select 1 from jsonb_array_elements(v_heroes) e
     where coalesce(e ->> 'cls', '') not in ('berserker','vanguard','assassin','paladin','arcanist')
  ) then
    raise exception using errcode = 'EC400', message = '방어 파티 직업이 올바르지 않습니다';
  end if;

  if p_cp is null or p_cp < 0 or p_cp > 100000000 then
    raise exception using errcode = 'EC400', message = '전투력 값이 올바르지 않습니다';
  end if;
  v_cp := p_cp;

  v_job := nullif(lower(coalesce(p_job, '')), '');
  if v_job is not null and v_job not in ('berserker','vanguard','assassin','paladin','arcanist') then
    raise exception using errcode = 'EC400', message = '직업이 올바르지 않습니다';
  end if;

  select * into v_prof from public.profiles where id = v_uid for update;
  if not found then
    raise exception using errcode = 'EC404', message = '프로필을 찾을 수 없습니다';
  end if;
  if v_prof.nickname is null then
    raise exception using errcode = 'EC409', message = '닉네임을 먼저 설정해 주세요';
  end if;
  if v_job is null then
    v_job := v_prof.job;
    if v_job is null then
      v_job := nullif(lower(coalesce(p_snapshot ->> 'job', '')), '');
      if v_job is not null and v_job not in ('berserker','vanguard','assassin','paladin','arcanist') then
        v_job := null;
      end if;
    end if;
  end if;
  v_level := greatest(1, least(100, coalesce(p_level, v_prof.level, 1)));

  select * into v_row from public.pvp_rankings where user_id = v_uid;
  if found then
    v_row := public._eclipse_pvp_rollover(v_uid);
    if v_row.snapshot is null then
      -- 003 구세이버(스냅샷 없음): 실유저 래더 맨 아래 순위로 배정
      select least(101, 1 + count(*)) into v_rank
        from public.pvp_rankings where user_id <> v_uid and snapshot is not null;
    else
      v_rank := v_row.rank;
      if v_row.cp > 0 and v_cp > v_row.cp * 10 and v_cp > 100000 then
        perform public._eclipse_flag(
          v_uid, 'PVP_CP_ANOMALY',
          jsonb_build_object('prev_cp', v_row.cp, 'new_cp', v_cp), 3::smallint
        );
      end if;
    end if;
    update public.pvp_rankings
       set snapshot = p_snapshot, cp = v_cp, nickname = v_prof.nickname,
           job = v_job, level = v_level::smallint, rank = v_rank,
           snapshot_at = now(), updated_at = now()
     where user_id = v_uid
     returning * into v_row;
  else
    select least(101, 1 + count(*)) into v_rank
      from public.pvp_rankings where user_id <> v_uid and snapshot is not null;
    insert into public.pvp_rankings
      (user_id, week_key, rank, rating, wins, losses, daily_date, daily_used,
       snapshot, cp, nickname, job, level, snapshot_at)
    values
      (v_uid, v_week, v_rank, 1000, 0, 0, v_date, 0,
       p_snapshot, v_cp, v_prof.nickname, v_job, v_level::smallint, now())
    returning * into v_row;
    v_is_new := true;
  end if;

  update public.profiles
     set job = coalesce(v_job, job),
         cp_peak = greatest(cp_peak, v_cp),
         updated_at = now()
   where id = v_uid;

  return jsonb_build_object(
    'ok', true, 'new', v_is_new, 'rank', v_row.rank, 'rating', v_row.rating,
    'cp', v_row.cp, 'nickname', v_row.nickname, 'job', v_row.job, 'level', v_row.level,
    'snapshot_at', v_row.snapshot_at, 'week_key', v_row.week_key,
    'open', public._eclipse_pvp_is_open(), 'open_at', public._eclipse_pvp_open_at()
  );
end;
$$;

-- 결투장 화면 조회 — 내 상태 + 실유저 후보(20위 위까지 최대 10명) + 전체 순위 100
create or replace function public.rpc_pvp_view()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_week text := public._eclipse_kst_week_key();
  v_date text := to_char(public._eclipse_kst_date(), 'YYYY-MM-DD');
  v_row public.pvp_rankings%rowtype;
  v_near jsonb := '[]'::jsonb;
  v_rows jsonb := '[]'::jsonb;
  v_pending jsonb := null;
begin
  if v_uid is null then
    raise exception using errcode = 'EC401', message = '로그인이 필요합니다';
  end if;

  insert into public.pvp_rankings (user_id, week_key, rank, rating, wins, losses, daily_date, daily_used)
  values (v_uid, v_week, 101, 1000, 0, 0, v_date, 0)
  on conflict (user_id) do nothing;

  v_row := public._eclipse_pvp_rollover(v_uid);
  if v_row is null then
    raise exception using errcode = 'EC404', message = '결투장 정보를 찾을 수 없습니다';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'user_id', t.user_id, 'nickname', t.nickname, 'job', t.job, 'level', t.level,
           'cp', t.cp, 'rank', t.rank, 'rating', t.rating, 'snapshot_at', t.snapshot_at
         ) order by t.dist, t.rank), '[]'::jsonb)
    into v_near
    from (
      select pr.user_id, pr.nickname, pr.job, pr.level, pr.cp, pr.rank, pr.rating, pr.snapshot_at,
             abs(pr.rank - v_row.rank) as dist
        from public.pvp_rankings pr
       where pr.user_id <> v_uid
         and pr.snapshot is not null
         and pr.rank >= greatest(1, v_row.rank - 20)
       order by abs(pr.rank - v_row.rank), pr.rank asc
       limit 10
    ) t;

  select coalesce(jsonb_agg(jsonb_build_object(
           'rank', q.rn, 'user_id', q.user_id, 'nickname', q.nickname, 'job', q.job,
           'level', q.level, 'cp', q.cp, 'rating', q.rating, 'is_me', q.user_id = v_uid
         ) order by q.rn), '[]'::jsonb)
    into v_rows
    from (
      select pr.*, row_number() over (order by pr.rank asc, pr.rating desc, pr.updated_at asc) as rn
        from public.pvp_rankings pr
       where pr.snapshot is not null
    ) q
   where q.rn <= 100;

  if v_row.pending_week is not null and v_row.pending_gold > 0
     and v_row.last_settled_week is distinct from v_row.pending_week
     and not (v_row.claimed_weeks ? v_row.pending_week) then
    v_pending := jsonb_build_object('week', v_row.pending_week, 'rank', v_row.pending_rank, 'gold', v_row.pending_gold);
  end if;

  return jsonb_build_object(
    'ok', true,
    'open', public._eclipse_pvp_is_open(),
    'open_at', public._eclipse_pvp_open_at(),
    'week_key', v_row.week_key,
    'my', jsonb_build_object(
      'user_id', v_uid, 'rank', v_row.rank, 'rating', v_row.rating,
      'wins', v_row.wins, 'losses', v_row.losses,
      'daily_used', v_row.daily_used, 'daily_remaining', greatest(0, 5 - v_row.daily_used),
      'daily_max', 5, 'cp', v_row.cp, 'job', v_row.job, 'level', v_row.level,
      'nickname', v_row.nickname, 'snapshot_at', v_row.snapshot_at,
      'has_snapshot', v_row.snapshot is not null,
      'weekly_gold', public._eclipse_pvp_weekly_gold(v_row.rank)
    ),
    'near', v_near,
    'rows', v_rows,
    'pending', v_pending,
    'last_settled_week', v_row.last_settled_week,
    'claimed_weeks', v_row.claimed_weeks
  );
end;
$$;

-- 비동기 결투 시작 — 상대 스냅샷과 match_id 발급 (도전 횟수는 종료 시 차감)
create or replace function public.rpc_pvp_begin_match(p_opponent_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.pvp_rankings%rowtype;
  v_opp public.pvp_rankings%rowtype;
  v_match public.pvp_matches%rowtype;
  v_week text := public._eclipse_kst_week_key();
  v_date text := to_char(public._eclipse_kst_date(), 'YYYY-MM-DD');
begin
  if v_uid is null then
    raise exception using errcode = 'EC401', message = '로그인이 필요합니다';
  end if;
  if not public._eclipse_pvp_is_open() then
    raise exception using errcode = 'EC423', message = 'DB 종합중 — 2027-01-04 00:00 KST 오픈 전입니다';
  end if;
  if p_opponent_id is null then
    raise exception using errcode = 'EC400', message = '상대를 선택해 주세요';
  end if;
  if p_opponent_id = v_uid then
    raise exception using errcode = 'EC400', message = '본인과는 결투할 수 없습니다';
  end if;

  v_row := public._eclipse_pvp_rollover(v_uid);
  if v_row is null or v_row.snapshot is null then
    raise exception using errcode = 'EC409', message = '먼저 방어 파티를 등록해 주세요';
  end if;
  if v_row.daily_used >= 5 then
    raise exception using errcode = 'EC429', message = '오늘의 도전 횟수를 모두 사용했습니다';
  end if;

  select * into v_opp from public.pvp_rankings where user_id = p_opponent_id and snapshot is not null;
  if not found then
    raise exception using errcode = 'EC404', message = '상대를 찾을 수 없습니다';
  end if;
  if v_opp.rank < greatest(1, v_row.rank - 20) then
    raise exception using errcode = 'EC422', message = '20위 위까지만 도전할 수 있습니다';
  end if;

  -- 진행 중이던 이전 매칭은 만료 처리 (한 유저당 대기 매칭 1개)
  update public.pvp_matches set status = 'expired', finished_at = now()
   where user_id = v_uid and status = 'pending';

  insert into public.pvp_matches
    (user_id, week_key, opponent_id, opponent_name, opponent_rank, victory, rating_delta,
     rank_before, rank_after, opponent_snapshot, status, daily_date)
  values
    (v_uid, v_week, v_opp.user_id, coalesce(v_opp.nickname, '?'), v_opp.rank, false, 0,
     v_row.rank, v_row.rank, v_opp.snapshot, 'pending', v_date)
  returning * into v_match;

  return jsonb_build_object(
    'ok', true, 'match_id', v_match.id, 'week_key', v_week, 'daily_date', v_date,
    'my', jsonb_build_object('rank', v_row.rank, 'rating', v_row.rating,
      'daily_used', v_row.daily_used, 'daily_remaining', 5 - v_row.daily_used),
    'opponent', jsonb_build_object(
      'user_id', v_opp.user_id, 'nickname', v_opp.nickname, 'job', v_opp.job,
      'level', v_opp.level, 'cp', v_opp.cp, 'rank', v_opp.rank, 'rating', v_opp.rating,
      'snapshot', v_opp.snapshot, 'snapshot_at', v_opp.snapshot_at
    )
  );
end;
$$;

-- 결투 결과 기록 — 서버가 레이팅 델타를 계산, 승리 시 실유저 순위 교환, 5회 제한
create or replace function public.rpc_pvp_finish_match(
  p_match_id bigint,
  p_victory  boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_match public.pvp_matches%rowtype;
  v_row public.pvp_rankings%rowtype;
  v_opp public.pvp_rankings%rowtype;
  v_opp_found boolean := false;
  v_delta int;
  v_rank_before int;
  v_rank_after int;
  v_rating_before int;
  v_rating_after int;
  v_old_my_rank int;
begin
  if v_uid is null then
    raise exception using errcode = 'EC401', message = '로그인이 필요합니다';
  end if;
  if p_match_id is null then
    raise exception using errcode = 'EC400', message = '결투 정보가 필요합니다';
  end if;
  if p_victory is null then
    raise exception using errcode = 'EC400', message = '결투 결과가 필요합니다';
  end if;
  if not public._eclipse_pvp_is_open() then
    raise exception using errcode = 'EC423', message = 'DB 종합중 — 2027-01-04 00:00 KST 오픈 전입니다';
  end if;

  select * into v_match from public.pvp_matches where id = p_match_id for update;
  if not found then
    raise exception using errcode = 'EC404', message = '결투 기록을 찾을 수 없습니다';
  end if;
  if v_match.user_id <> v_uid then
    perform public._eclipse_flag(
      v_uid, 'PVP_MATCH_HIJACK',
      jsonb_build_object('match_id', p_match_id, 'owner_id', v_match.user_id), 4::smallint
    );
    return public._eclipse_error('EC403', '본인의 결투만 기록할 수 있습니다');
  end if;
  if v_match.status <> 'pending' then
    perform public._eclipse_flag(
      v_uid, 'PVP_MATCH_REPLAY',
      jsonb_build_object('match_id', p_match_id, 'status', v_match.status), 3::smallint
    );
    return public._eclipse_error('EC409', '이미 종료된 결투입니다');
  end if;

  -- 락 순서: pvp_rankings user_id 오름차순
  if v_match.opponent_id is not null then
    if v_uid < v_match.opponent_id then
      perform 1 from public.pvp_rankings where user_id = v_uid for update;
      perform 1 from public.pvp_rankings where user_id = v_match.opponent_id for update;
    else
      perform 1 from public.pvp_rankings where user_id = v_match.opponent_id for update;
      perform 1 from public.pvp_rankings where user_id = v_uid for update;
    end if;
  else
    perform 1 from public.pvp_rankings where user_id = v_uid for update;
  end if;

  v_row := public._eclipse_pvp_rollover(v_uid);
  if v_row.daily_used >= 5 then
    raise exception using errcode = 'EC429', message = '오늘의 도전 횟수를 모두 사용했습니다';
  end if;

  if v_match.opponent_id is not null then
    select * into v_opp from public.pvp_rankings where user_id = v_match.opponent_id;
    v_opp_found := found and v_opp.snapshot is not null;
  end if;

  v_rank_before := v_row.rank;
  v_rating_before := v_row.rating;
  v_rank_after := v_row.rank;

  if p_victory then
    if v_opp_found then
      v_delta := greatest(12, least(60, 24 + round((v_opp.rating - v_row.rating)::numeric / 20.0)::int));
    else
      v_delta := 24;
    end if;
    v_rating_after := v_rating_before + v_delta;
    v_old_my_rank := v_row.rank;
    if v_opp_found and v_opp.rank < v_row.rank then
      v_rank_after := v_opp.rank;                 -- 승리 시 상대와 순위 교환
      update public.pvp_rankings
         set rank = v_old_my_rank, losses = losses + 1, updated_at = now()
       where user_id = v_opp.user_id;
    end if;
    update public.pvp_rankings
       set rank = v_rank_after, rating = v_rating_after,
           wins = wins + 1, daily_used = daily_used + 1, updated_at = now()
     where user_id = v_uid
     returning * into v_row;
  else
    v_delta := -8;
    v_rating_after := greatest(0, v_rating_before + v_delta);
    update public.pvp_rankings
       set rating = v_rating_after, losses = losses + 1, daily_used = daily_used + 1, updated_at = now()
     where user_id = v_uid
     returning * into v_row;
  end if;

  update public.pvp_matches
     set victory = p_victory, rating_delta = v_delta, rank_after = v_rank_after,
         rating_after = v_rating_after, status = 'done', finished_at = now()
   where id = p_match_id
   returning * into v_match;

  return jsonb_build_object(
    'ok', true, 'match_id', p_match_id, 'victory', p_victory,
    'rank_before', v_rank_before, 'rank_after', v_rank_after,
    'rating_before', v_rating_before, 'rating_after', v_rating_after, 'delta', v_delta,
    'daily_used', v_row.daily_used, 'daily_remaining', greatest(0, 5 - v_row.daily_used),
    'wins', v_row.wins, 'losses', v_row.losses, 'week_key', v_row.week_key,
    'weekly_gold', public._eclipse_pvp_weekly_gold(v_rank_after),
    'opponent', jsonb_build_object(
      'user_id', v_match.opponent_id, 'nickname', v_match.opponent_name,
      'rank', case when v_opp_found then v_opp.rank else v_match.opponent_rank end
    )
  );
end;
$$;

-- 주간 정산 — 지난 주 순위 기준 pending 생성 (1회 · 중복 정산 금지)
create or replace function public.rpc_pvp_settle_week()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.pvp_rankings%rowtype;
  v_pending jsonb := null;
begin
  if v_uid is null then
    raise exception using errcode = 'EC401', message = '로그인이 필요합니다';
  end if;
  select * into v_row from public.pvp_rankings where user_id = v_uid;
  if not found then
    return jsonb_build_object('ok', true, 'settled', false, 'week_key', public._eclipse_kst_week_key(), 'pending', null);
  end if;
  v_row := public._eclipse_pvp_rollover(v_uid);
  if v_row.pending_week is not null and v_row.pending_gold > 0
     and v_row.last_settled_week is distinct from v_row.pending_week
     and not (v_row.claimed_weeks ? v_row.pending_week) then
    v_pending := jsonb_build_object('week', v_row.pending_week, 'rank', v_row.pending_rank, 'gold', v_row.pending_gold);
  end if;
  return jsonb_build_object(
    'ok', true, 'settled', v_pending is not null, 'week_key', v_row.week_key,
    'pending', v_pending, 'last_settled_week', v_row.last_settled_week,
    'claimed_weeks', v_row.claimed_weeks
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 12. 실유저 랭킹 TOP 100 — 3종 탭 (cp 전투력 / level 레벨 / tower 무한의 탑 최고층)
-- ---------------------------------------------------------------------
create or replace function public._eclipse_ranking_base(p_tab text)
returns table (user_id uuid, nickname text, job text, value bigint, level integer, sort_at timestamptz)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  -- ① 전투력: profiles.cp_peak 와 pvp_rankings.cp 중 큰 값
  select p.id, p.nickname, coalesce(p.job, pr.job, '')::text,
         greatest(coalesce(p.cp_peak, 0), coalesce(pr.cp, 0))::bigint,
         p.level::integer,
         greatest(p.updated_at, coalesce(pr.updated_at, p.updated_at))
    from public.profiles p
    left join public.pvp_rankings pr on pr.user_id = p.id
   where p_tab = 'cp' and p.nickname is not null
     and greatest(coalesce(p.cp_peak, 0), coalesce(pr.cp, 0)) > 0
  union all
  -- ② 레벨: profiles.level
  select p.id, p.nickname, coalesce(p.job, pr.job, '')::text,
         p.level::bigint, p.level::integer, p.updated_at
    from public.profiles p
    left join public.pvp_rankings pr on pr.user_id = p.id
   where p_tab = 'level' and p.nickname is not null
  union all
  -- ③ 무한의 탑 최고층: dungeon_progress('tower') 와 구 tower_progress 중 큰 값
  select p.id, p.nickname, coalesce(p.job, pr.job, '')::text,
         greatest(coalesce(dp.max_floor, 0), coalesce(tp.max_floor, 0))::bigint,
         p.level::integer,
         greatest(coalesce(dp.updated_at, p.updated_at), coalesce(tp.updated_at, p.updated_at))
    from public.profiles p
    left join public.pvp_rankings pr on pr.user_id = p.id
    left join public.dungeon_progress dp on dp.user_id = p.id and dp.dungeon = 'tower'
    left join public.tower_progress tp on tp.user_id = p.id
   where p_tab = 'tower' and p.nickname is not null
     and greatest(coalesce(dp.max_floor, 0), coalesce(tp.max_floor, 0)) > 0;
$$;

create or replace function public.rpc_ranking_top(
  p_tab   text default 'cp',
  p_limit integer default 100
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_tab text := lower(coalesce(p_tab, 'cp'));
  v_limit int := greatest(1, least(100, coalesce(p_limit, 100)));
  v_rows jsonb := '[]'::jsonb;
  v_me jsonb := null;
  v_total int := 0;
  v_my_rank int := null;
  v_my_val bigint := 0;
  v_ranked boolean := false;
  v_prof public.profiles%rowtype;
begin
  if v_uid is null then
    raise exception using errcode = 'EC401', message = '로그인이 필요합니다';
  end if;
  if v_tab not in ('cp', 'level', 'tower') then
    raise exception using errcode = 'EC400', message = '랭킹 탭이 올바르지 않습니다 (cp/level/tower)';
  end if;

  select count(*)::int into v_total from public._eclipse_ranking_base(v_tab);

  with ranked as (
    select b.*, row_number() over (order by b.value desc, b.level desc, b.sort_at asc, b.user_id asc) as rn
      from public._eclipse_ranking_base(v_tab) b
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'rank', rn, 'user_id', user_id, 'nickname', nickname, 'job', job,
           'value', value, 'level', level, 'is_me', user_id = v_uid
         ) order by rn), '[]'::jsonb)
    into v_rows
    from ranked
   where rn <= v_limit;

  select * into v_prof from public.profiles where id = v_uid;
  if found and v_prof.nickname is not null then
    with ranked as (
      select b.*, row_number() over (order by b.value desc, b.level desc, b.sort_at asc, b.user_id asc) as rn
        from public._eclipse_ranking_base(v_tab) b
    )
    select max(rn)::int, coalesce(max(value), 0)::bigint into v_my_rank, v_my_val
      from ranked where user_id = v_uid;
    v_ranked := v_my_rank is not null;

    if v_my_rank is null then
      -- 아직 기록이 없어 랭킹 목록에 없더라도 본인 행은 정직하게 표시
      v_my_val := case v_tab
        when 'cp' then greatest(coalesce(v_prof.cp_peak, 0), coalesce((select cp from public.pvp_rankings where user_id = v_uid), 0))
        when 'level' then v_prof.level::bigint
        else greatest(coalesce((select max_floor from public.dungeon_progress where user_id = v_uid and dungeon = 'tower'), 0),
                      coalesce((select max_floor from public.tower_progress where user_id = v_uid), 0))::bigint
      end;
      v_my_rank := v_total + 1;
    end if;

    v_me := jsonb_build_object(
      'rank', v_my_rank, 'user_id', v_uid, 'nickname', v_prof.nickname,
      'job', coalesce(v_prof.job, (select job from public.pvp_rankings where user_id = v_uid), ''),
      'value', v_my_val, 'level', v_prof.level, 'is_me', true,
      'in_top', v_ranked and v_my_rank <= v_limit
    );
  end if;

  return jsonb_build_object(
    'ok', true, 'tab', v_tab, 'limit', v_limit, 'total', v_total,
    'rows', v_rows, 'me', v_me, 'server_time', now()
  );
end;
$$;

-- 프로필 랭킹 동기화 — 직업 · 전투력(최고값) 갱신 + 이상 점프 감지
create or replace function public.rpc_sync_rank_profile(
  p_job text default null,
  p_cp  bigint default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_prof public.profiles%rowtype;
  v_job text;
  v_cp bigint;
  v_floor int := 0;
begin
  if v_uid is null then
    raise exception using errcode = 'EC401', message = '로그인이 필요합니다';
  end if;
  select * into v_prof from public.profiles where id = v_uid for update;
  if not found then
    raise exception using errcode = 'EC404', message = '프로필을 찾을 수 없습니다';
  end if;

  v_job := nullif(lower(coalesce(p_job, '')), '');
  if v_job is not null and v_job not in ('berserker','vanguard','assassin','paladin','arcanist') then
    raise exception using errcode = 'EC400', message = '직업이 올바르지 않습니다';
  end if;
  if p_cp is not null then
    if p_cp < 0 or p_cp > 100000000 then
      raise exception using errcode = 'EC400', message = '전투력 값이 올바르지 않습니다';
    end if;
    if p_cp > v_prof.cp_peak * 10 and p_cp > 100000 then
      perform public._eclipse_flag(
        v_uid, 'CP_JUMP',
        jsonb_build_object('prev_cp_peak', v_prof.cp_peak, 'new_cp', p_cp), 3::smallint
      );
    end if;
    v_cp := greatest(v_prof.cp_peak, p_cp);
  else
    v_cp := v_prof.cp_peak;
  end if;

  update public.profiles
     set job = coalesce(v_job, job), cp_peak = v_cp, updated_at = now()
   where id = v_uid
   returning * into v_prof;

  update public.pvp_rankings
     set cp = greatest(cp, v_cp), job = coalesce(v_job, job),
         nickname = coalesce(v_prof.nickname, nickname), level = v_prof.level, updated_at = now()
   where user_id = v_uid;

  select greatest(
    coalesce((select max_floor from public.dungeon_progress where user_id = v_uid and dungeon = 'tower'), 0),
    coalesce((select max_floor from public.tower_progress where user_id = v_uid), 0)
  ) into v_floor;

  return jsonb_build_object(
    'ok', true, 'nickname', v_prof.nickname, 'job', v_prof.job, 'level', v_prof.level,
    'cp_peak', v_prof.cp_peak, 'tower_floor', v_floor
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 13. 실행 권한 — 유저 RPC → authenticated / SSV 지급 → service_role / 내부 헬퍼 전면 회수
-- ---------------------------------------------------------------------
revoke all on function public._eclipse_pvp_open_at()                 from public, anon, authenticated;
revoke all on function public._eclipse_pvp_is_open()                 from public, anon, authenticated;
revoke all on function public._eclipse_pvp_season_start_week()       from public, anon, authenticated;
revoke all on function public._eclipse_wallet_grant(uuid, text, bigint, text, text) from public, anon, authenticated;
revoke all on function public._eclipse_apply_xp(uuid, bigint)        from public, anon, authenticated;
revoke all on function public._eclipse_gold_dungeon_gold(integer)    from public, anon, authenticated;
revoke all on function public._eclipse_xp_dungeon_xp(integer)        from public, anon, authenticated;
revoke all on function public._eclipse_tower_first_gems(integer)     from public, anon, authenticated;
revoke all on function public._eclipse_pvp_rollover(uuid)            from public, anon, authenticated;
revoke all on function public._eclipse_ranking_base(text)            from public, anon, authenticated;

revoke all on function public.rpc_heartbeat(timestamptz)              from public, anon, authenticated;
revoke all on function public.rpc_claim_offline_reward(timestamptz)   from public, anon, authenticated;
revoke all on function public.rpc_grant_ad_reward(uuid, text, text)   from public, anon, authenticated;
revoke all on function public.rpc_ad_reward_status()                  from public, anon, authenticated;
revoke all on function public.rpc_dungeon_enter(text)                 from public, anon, authenticated;
revoke all on function public.rpc_dungeon_buy_extra(text)             from public, anon, authenticated;
revoke all on function public.rpc_dungeon_ad_extra(text)              from public, anon, authenticated;
revoke all on function public.rpc_dungeon_claim_floor(text, integer, boolean) from public, anon, authenticated;
revoke all on function public.rpc_list_gear_snapshot(jsonb, bigint)   from public, anon, authenticated;
revoke all on function public.rpc_pvp_set_defense(jsonb, bigint, text, integer) from public, anon, authenticated;
revoke all on function public.rpc_pvp_view()                          from public, anon, authenticated;
revoke all on function public.rpc_pvp_begin_match(uuid)               from public, anon, authenticated;
revoke all on function public.rpc_pvp_finish_match(bigint, boolean)   from public, anon, authenticated;
revoke all on function public.rpc_pvp_settle_week()                   from public, anon, authenticated;
revoke all on function public.rpc_ranking_top(text, integer)          from public, anon, authenticated;
revoke all on function public.rpc_sync_rank_profile(text, bigint)     from public, anon, authenticated;

grant execute on function public.rpc_heartbeat(timestamptz)              to authenticated;
grant execute on function public.rpc_claim_offline_reward(timestamptz)   to authenticated;
grant execute on function public.rpc_ad_reward_status()                  to authenticated;
grant execute on function public.rpc_dungeon_enter(text)                 to authenticated;
grant execute on function public.rpc_dungeon_buy_extra(text)             to authenticated;
grant execute on function public.rpc_dungeon_ad_extra(text)              to authenticated;
grant execute on function public.rpc_dungeon_claim_floor(text, integer, boolean) to authenticated;
grant execute on function public.rpc_list_gear_snapshot(jsonb, bigint)   to authenticated;
grant execute on function public.rpc_pvp_set_defense(jsonb, bigint, text, integer) to authenticated;
grant execute on function public.rpc_pvp_view()                          to authenticated;
grant execute on function public.rpc_pvp_begin_match(uuid)               to authenticated;
grant execute on function public.rpc_pvp_finish_match(bigint, boolean)   to authenticated;
grant execute on function public.rpc_pvp_settle_week()                   to authenticated;
grant execute on function public.rpc_ranking_top(text, integer)          to authenticated;
grant execute on function public.rpc_sync_rank_profile(text, bigint)     to authenticated;

-- 광고 SSV 지급은 service_role 전용
grant execute on function public.rpc_grant_ad_reward(uuid, text, text)   to service_role;

-- 내부 헬퍼는 service_role 만 (직접 호출 불가)
grant execute on function public._eclipse_wallet_grant(uuid, text, bigint, text, text) to service_role;
grant execute on function public._eclipse_apply_xp(uuid, bigint)         to service_role;
grant execute on function public._eclipse_pvp_rollover(uuid)             to service_role;
grant execute on function public._eclipse_ranking_base(text)             to service_role;
grant execute on function public._eclipse_pvp_open_at()                  to service_role;
grant execute on function public._eclipse_pvp_is_open()                  to service_role;
grant execute on function public._eclipse_pvp_season_start_week()        to service_role;
grant execute on function public._eclipse_gold_dungeon_gold(integer)     to service_role;
grant execute on function public._eclipse_xp_dungeon_xp(integer)         to service_role;
grant execute on function public._eclipse_tower_first_gems(integer)      to service_role;
