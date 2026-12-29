-- =====================================================================
--  에클립스 크로니클 (Eclipse Chronicle) — 003_pvp_tower.sql   (2026-12-29)
--  결투장(PvP) · 무한의 탑(50층) · 쫄따구 · 전투 광폭화 — 스키마 · RLS · 상수 · RPC
--  대상: Supabase (PostgreSQL 15+)  /  001 · 002 실행 후 SQL Editor 에서 1회 실행
-- ---------------------------------------------------------------------
--  · chaos-v3/js/data.js · state.js (2026-12-29) 와 1:1 동기화:
--      결투장  일일 도전 5회(KST 자정 리셋) · 라이벌 100명(내 순위 최하 101위) · 도전 범위 20위 위까지
--              · 레이팅 기본 1000 · 승리 +12~60 (기본 +24) · 패배 -8 · 주간 랭킹 보상 7단계(1위 100,000,000 G)
--      무한의 탑 50층 · 10층마다 보스 · 10층마다 특성 포인트 +1 P (최대 +5 P) · 순차 해금
--      광폭화  120초 이상 공격력·공속 ×2 · 240초 이상 ×4
--      3/3 쫄따구  생명력 = 보스/정예의 14% · 공격력 = 10% (실측 시뮬: 32%/34% 는 승률 78%→28% 급락 → 14%/10% 로 조정)
--  · 쓰기(INSERT/UPDATE/DELETE)는 어떤 테이블에도 직접 GRANT 하지 않는다 — SECURITY DEFINER RPC 만.
--  · 공통 락 순서: pvp_rankings / tower_progress → profiles(id) (데드락 방지)
--  · 오류 규약: 클라이언트에 그대로 보여도 되는 실패는 RAISE (err코드 EC4xx).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. KST 날짜 · 주간 키 · 주간 보상 헬퍼 (읽기 전용)
--    · 주간 키 = 그 주 월요일의 KST 날짜 (예: 화요일 2026-12-29 → '2026-12-28')
-- ---------------------------------------------------------------------
create or replace function public._eclipse_kst_date()
returns date
language sql
stable
set search_path = public, pg_temp
as $$
  select (now() at time zone 'Asia/Seoul')::date;
$$;

create or replace function public._eclipse_kst_week_key()
returns text
language sql
stable
set search_path = public, pg_temp
as $$
  select to_char(public._eclipse_kst_date() - (extract(isodow from public._eclipse_kst_date())::int - 1), 'YYYY-MM-DD');
$$;

-- 주간 랭킹 보상 (PVP_WEEKLY_REWARDS 와 동일: 1위 1억 · 2위 6천만 · 3위 4천만 · 4~10위 2천만 · 11~30위 8백만 · 31~100위 3백만 · 101위+ 50만)
create or replace function public._eclipse_pvp_weekly_gold(p_rank integer)
returns bigint
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
    when coalesce(p_rank, 101) <= 1   then 100000000::bigint
    when p_rank = 2                    then 60000000::bigint
    when p_rank = 3                    then 40000000::bigint
    when p_rank <= 10                  then 20000000::bigint
    when p_rank <= 30                  then 8000000::bigint
    when p_rank <= 100                 then 3000000::bigint
    else 500000::bigint
  end;
$$;

-- ---------------------------------------------------------------------
-- 1. pvp_rankings — 유저별 결투장 현황 (주간 순위·레이팅·일일 도전·주간 정산 대기)
-- ---------------------------------------------------------------------
create table if not exists public.pvp_rankings (
  user_id           uuid primary key references auth.users(id) on delete cascade,
  week_key          text not null,                                   -- 현재 주간 키 (KST 월요일 날짜)
  rank              integer not null default 101 check (rank between 1 and 101),
  rating            integer not null default 1000 check (rating >= 0),
  wins              integer not null default 0 check (wins >= 0),
  losses            integer not null default 0 check (losses >= 0),
  daily_date        text not null,                                   -- 일일 도전 기준 KST 날짜
  daily_used        smallint not null default 0 check (daily_used between 0 and 5),
  pending_week      text,                                            -- 지난 주 정산 대기 주간 키
  pending_rank      integer check (pending_rank between 1 and 101),
  pending_gold      bigint not null default 0 check (pending_gold >= 0),
  last_settled_week text,                                            -- 마지막으로 정산(수령)한 주간 키
  claimed_weeks     jsonb not null default '{}'::jsonb,              -- {주간키: 지급 골드} — 중복 수령 차단
  updated_at        timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 2. pvp_matches — 결투 1회 원장 (도전·결과, 유저·주간별)
-- ---------------------------------------------------------------------
create table if not exists public.pvp_matches (
  id             bigint generated always as identity primary key,
  user_id        uuid not null references auth.users(id) on delete cascade,
  week_key       text not null,
  opponent_name  text not null,
  opponent_rank  integer not null check (opponent_rank between 1 and 101),
  victory        boolean not null,
  rating_delta   integer not null default 0,
  rank_before    integer not null check (rank_before between 1 and 101),
  rank_after     integer not null check (rank_after between 1 and 101),
  created_at     timestamptz not null default now()
);
create index if not exists pvp_matches_user_week_idx on public.pvp_matches (user_id, week_key, created_at desc);

-- ---------------------------------------------------------------------
-- 3. tower_progress — 유저별 무한의 탑 진행 (최고 층수 · 특성 포인트 · 최초 클리어 기록)
-- ---------------------------------------------------------------------
create table if not exists public.tower_progress (
  user_id       uuid primary key references auth.users(id) on delete cascade,
  max_floor     smallint not null default 0 check (max_floor between 0 and 50),
  trait_claimed smallint not null default 0 check (trait_claimed between 0 and 5),
  clears        integer not null default 0 check (clears >= 0),
  first_clears  integer[] not null default '{}'::integer[],
  updated_at    timestamptz not null default now(),
  -- 특성 P 는 10층 단위 (최고 층수 / 10, 최대 5) 를 넘을 수 없다 — 중복 지급 원천 차단
  constraint tower_progress_trait_cap check (trait_claimed <= least(5, max_floor / 10))
);

-- ---------------------------------------------------------------------
-- 4. 상수 동기화 (game_constants) — chaos-v3 data.js 2026-12-29 값
--    + 2026-12-29 리텐션·폴리싱 빌드: 탑 엘리트 층(9F~ 매 9층 · 영웅 등급 3 확정) · 재도전 골드 기준(×5) · 결투장 시즌 오픈 스위치
--    + 2026-12-29 다이아 경제 빌드: 무한의 탑 하루 3회 입장 · 추가 입장 1,000,000 G · 일반 층 최초 클리어 다이아 [10,15,20,25,30]
--      · 일일 미션 5/5 보너스 50 다이아 + 20,000 G · 스테이지 최초 클리어 ◆5 · 보스 X-10 최초 클리어 ◆50 · 스탯 ◆200 / 특성 ◆300
-- ---------------------------------------------------------------------
insert into public.game_constants (key, value) values
  ('pvp_daily_challenges', '5'),
  ('pvp_ladder_size', '100'),
  ('pvp_max_rank', '101'),
  ('pvp_challenge_range', '20'),
  ('pvp_base_rating', '1000'),
  ('pvp_win_base', '24'),
  ('pvp_win_min', '12'),
  ('pvp_win_max', '60'),
  ('pvp_lose_penalty', '8'),
  ('pvp_weekly_rewards', '[{"from":1,"to":1,"gold":100000000,"label":"1위"},{"from":2,"to":2,"gold":60000000,"label":"2위"},{"from":3,"to":3,"gold":40000000,"label":"3위"},{"from":4,"to":10,"gold":20000000,"label":"4~10위"},{"from":11,"to":30,"gold":8000000,"label":"11~30위"},{"from":31,"to":100,"gold":3000000,"label":"31~100위"},{"from":101,"to":9999,"gold":500000,"label":"101위+"}]'),
  ('pvp_weekly_reset_dow', '1'),
  ('tower_max_floor', '50'),
  ('tower_boss_every', '10'),
  ('tower_elite_every', '9'),
  ('tower_elite_floors', '[9,19,29,39,49]'),
  ('tower_elite_grade', '3'),
  ('tower_gold_mul', '5'),
  ('tower_trait_step', '10'),
  ('tower_trait_max', '5'),
  ('tower_floor_cells', '[[0,0],[1,0],[2,0],[3,0],[4,0],[5,0],[6,0],[7,0],[8,0],[9,0],[10,0],[11,0],[12,0],[13,0],[14,0],[15,0],[16,0],[17,0],[18,0],[19,0],[20,1],[21,1],[22,1],[23,1],[24,1],[25,1],[26,1],[27,1],[28,1],[29,1],[33,1],[34,1],[35,1],[36,1],[37,1],[38,1],[30,2],[31,2],[32,2],[39,2],[50,2],[51,2],[52,2],[53,2],[54,2],[55,2],[56,2],[57,2],[58,2],[59,2]]'),
  ('enrage_2x_sec', '120'),
  ('enrage_4x_sec', '240'),
  ('enrage_2x_mult', '2'),
  ('enrage_4x_mult', '4'),
  ('boss_minion_hp_ratio', '0.14'),
  ('boss_minion_atk_ratio', '0.10'),
  ('pvp_launch_date_kst', '2026-12-29'),
  ('pvp_open_at_kst', '2027-01-04T00:00:00+09:00'),
  ('tower_daily_free', '3'),
  ('tower_extra_entry_gold', '1000000'),
  ('tower_floor_gems', '[10,15,20,25,30]'),
  ('gem_stat_cost', '200'),
  ('gem_trait_cost', '300'),
  ('daily_mission_gold', '4000'),
  ('daily_bonus_gold', '20000'),
  ('daily_bonus_gems', '50'),
  ('stage_first_clear_gems', '5'),
  ('boss_first_clear_gems', '50')
on conflict (key) do update set value = excluded.value;

-- ---------------------------------------------------------------------
-- 5. RLS · 권한 — 본인 행만 SELECT, 쓰기 정책·권한 없음
-- ---------------------------------------------------------------------
alter table public.pvp_rankings   enable row level security;
alter table public.pvp_matches    enable row level security;
alter table public.tower_progress enable row level security;

drop policy if exists pvp_rankings_select_own on public.pvp_rankings;
create policy pvp_rankings_select_own on public.pvp_rankings
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists pvp_matches_select_own on public.pvp_matches;
create policy pvp_matches_select_own on public.pvp_matches
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists tower_progress_select_own on public.tower_progress;
create policy tower_progress_select_own on public.tower_progress
  for select to authenticated
  using (user_id = auth.uid());

revoke all on table public.pvp_rankings, public.pvp_matches, public.tower_progress
  from public, anon, authenticated;
revoke all on sequence public.pvp_matches_id_seq
  from public, anon, authenticated;

grant select on table public.pvp_rankings, public.pvp_matches, public.tower_progress
  to authenticated;

grant all on table public.pvp_rankings, public.pvp_matches, public.tower_progress
  to service_role;
grant usage, select on sequence public.pvp_matches_id_seq
  to service_role;

-- ---------------------------------------------------------------------
-- 6. rpc_pvp_record_match — 결투 1회 기록 (도전 횟수 차감 · 레이팅/순위 갱신 · 주간 롤오버)
--    p_victory=true: p_rating_delta 0..60 (pvpWinDelta) · p_rank_after 1..101 (승리 시 상대 순위로 교환)
--    p_victory=false: p_rating_delta -8..0 · 순위는 유지(서버가 기존 순위로 덮어쓴다)
-- ---------------------------------------------------------------------
create or replace function public.rpc_pvp_record_match(
  p_opponent_name text,
  p_opponent_rank integer,
  p_victory       boolean,
  p_rating_delta  integer,
  p_rank_after    integer
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  c_daily     constant int := 5;
  c_base_rank constant int := 101;
  v_uid       uuid := auth.uid();
  v_week      text := public._eclipse_kst_week_key();
  v_date      text := to_char(public._eclipse_kst_date(), 'YYYY-MM-DD');
  v_row       public.pvp_rankings%rowtype;
  v_delta     integer;
  v_rank      integer;
  v_rating    integer;
begin
  if v_uid is null then
    raise exception using errcode = 'EC401', message = '로그인이 필요합니다';
  end if;
  if p_victory is null then
    raise exception using errcode = 'EC400', message = '결투 결과가 필요합니다';
  end if;
  if coalesce(p_opponent_rank, 0) < 1 or p_opponent_rank > c_base_rank then
    raise exception using errcode = 'EC400', message = '상대 순위가 올바르지 않습니다';
  end if;

  insert into public.pvp_rankings (user_id, week_key, daily_date)
  values (v_uid, v_week, v_date)
  on conflict (user_id) do nothing;

  select * into v_row from public.pvp_rankings where user_id = v_uid for update;

  -- 주간 롤오버: 지난 주 마감 순위로 정산 대기를 만들고 새 주 시작 (순위·레이팅은 유지)
  if v_row.week_key <> v_week then
    if v_row.last_settled_week is distinct from v_row.week_key
       and not (v_row.claimed_weeks ? v_row.week_key) then
      update public.pvp_rankings
         set pending_week = v_row.week_key,
             pending_rank = v_row.rank,
             pending_gold = public._eclipse_pvp_weekly_gold(v_row.rank),
             week_key     = v_week,
             daily_date   = v_date,
             daily_used   = 0,
             updated_at   = now()
       where user_id = v_uid
       returning * into v_row;
    else
      update public.pvp_rankings
         set week_key   = v_week,
             daily_date = v_date,
             daily_used = 0,
             updated_at = now()
       where user_id = v_uid
       returning * into v_row;
    end if;
  elsif v_row.daily_date <> v_date then
    -- 일일 도전 자정 KST 리셋
    update public.pvp_rankings
       set daily_date = v_date, daily_used = 0, updated_at = now()
     where user_id = v_uid
     returning * into v_row;
  end if;

  if v_row.daily_used >= c_daily then
    raise exception using errcode = 'EC429', message = '오늘의 도전 횟수를 모두 사용했습니다';
  end if;

  -- 델타 검증: 승리 0..60 · 패배 -8..0 (범위 밖은 잘라낸다)
  if p_victory then
    v_delta := greatest(0, least(60, coalesce(p_rating_delta, 0)));
    v_rank  := greatest(1, least(c_base_rank, coalesce(p_rank_after, v_row.rank)));
  else
    v_delta := greatest(-8, least(0, coalesce(p_rating_delta, 0)));
    v_rank  := v_row.rank;                       -- 패배 시 순위 유지
  end if;
  v_rating := greatest(0, v_row.rating + v_delta);

  update public.pvp_rankings
     set rank       = v_rank,
         rating     = v_rating,
         wins       = wins + case when p_victory then 1 else 0 end,
         losses     = losses + case when p_victory then 0 else 1 end,
         daily_used = v_row.daily_used + 1,
         updated_at = now()
   where user_id = v_uid;

  insert into public.pvp_matches (user_id, week_key, opponent_name, opponent_rank, victory, rating_delta, rank_before, rank_after)
  values (v_uid, v_week, left(coalesce(p_opponent_name, '?'), 24), p_opponent_rank, p_victory, v_delta, v_row.rank, v_rank);

  return jsonb_build_object(
    'ok', true,
    'week_key', v_week,
    'daily_date', v_date,
    'victory', p_victory,
    'rank', v_rank,
    'rating', v_rating,
    'rating_delta', v_delta,
    'daily_used', v_row.daily_used + 1,
    'daily_remaining', c_daily - (v_row.daily_used + 1),
    'wins', v_row.wins + case when p_victory then 1 else 0 end,
    'losses', v_row.losses + case when p_victory then 0 else 1 end,
    'weekly_gold', public._eclipse_pvp_weekly_gold(v_rank)
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 7. rpc_pvp_claim_weekly — 지난 주 정산 보상 수령 (1회만 · 중복 수령 차단)
-- ---------------------------------------------------------------------
create or replace function public.rpc_pvp_claim_weekly()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  c_max_gold constant bigint := 1000000000000000000;
  v_uid      uuid := auth.uid();
  v_row      public.pvp_rankings%rowtype;
  v_gold     bigint;
  v_prof_gold bigint;
begin
  if v_uid is null then
    raise exception using errcode = 'EC401', message = '로그인이 필요합니다';
  end if;

  select * into v_row from public.pvp_rankings where user_id = v_uid for update;
  if not found or v_row.pending_week is null or v_row.pending_gold <= 0 then
    raise exception using errcode = 'EC409', message = '수령할 주간 정산 보상이 없습니다';
  end if;
  if v_row.last_settled_week = v_row.pending_week or (v_row.claimed_weeks ? v_row.pending_week) then
    raise exception using errcode = 'EC409', message = '이미 수령한 주간 보상입니다';
  end if;

  v_gold := v_row.pending_gold;

  select gold into v_prof_gold from public.profiles where id = v_uid for update;
  if not found then
    raise exception using errcode = 'EC404', message = '프로필을 찾을 수 없습니다';
  end if;
  update public.profiles
     set gold = least(c_max_gold, gold + v_gold), updated_at = now()
   where id = v_uid;

  update public.pvp_rankings
     set claimed_weeks = claimed_weeks || jsonb_build_object(v_row.pending_week, v_gold),
         last_settled_week = v_row.pending_week,
         pending_week = null,
         pending_rank = null,
         pending_gold = 0,
         updated_at = now()
   where user_id = v_uid;

  return jsonb_build_object(
    'ok', true,
    'week', v_row.pending_week,
    'rank', v_row.pending_rank,
    'gold', v_gold,
    'gold_after', least(c_max_gold, v_prof_gold + v_gold)
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 8. rpc_tower_claim_floor — 무한의 탑 층 클리어 기록 (순차 해금 · 10층마다 특성 +1 P · 최대 5 P)
--    · 최초 클리어(다음 층)만 보상: first=true · trait_gain = 10층 단위 도달 수 − 이미 받은 수
--    · 이미 클리어한 층 재도전: first=false · trait_gain=0
-- ---------------------------------------------------------------------
create or replace function public.rpc_tower_claim_floor(p_floor integer)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  c_max_floor constant int := 50;
  c_trait_step constant int := 10;
  c_trait_max constant int := 5;
  v_uid      uuid := auth.uid();
  v_row      public.tower_progress%rowtype;
  v_first    boolean;
  v_eligible int;
  v_gain     int;
begin
  if v_uid is null then
    raise exception using errcode = 'EC401', message = '로그인이 필요합니다';
  end if;
  if coalesce(p_floor, 0) < 1 or p_floor > c_max_floor then
    raise exception using errcode = 'EC400', message = '층은 1~50 사이여야 합니다';
  end if;

  insert into public.tower_progress (user_id) values (v_uid)
  on conflict (user_id) do nothing;

  select * into v_row from public.tower_progress where user_id = v_uid for update;

  if p_floor > v_row.max_floor + 1 then
    raise exception using errcode = 'EC409', message = '이전 층을 먼저 클리어해야 합니다';
  end if;

  v_first := (p_floor = v_row.max_floor + 1);
  if v_first then
    v_eligible := least(c_trait_max, p_floor / c_trait_step);
    v_gain := greatest(0, v_eligible - v_row.trait_claimed);
    update public.tower_progress
       set max_floor     = p_floor,
           trait_claimed = v_row.trait_claimed + v_gain,
           clears        = clears + 1,
           first_clears  = case when p_floor = any(first_clears) then first_clears else array_append(first_clears, p_floor) end,
           updated_at    = now()
     where user_id = v_uid
     returning * into v_row;
  else
    v_gain := 0;
    update public.tower_progress
       set clears     = clears + 1,
           updated_at = now()
     where user_id = v_uid
     returning * into v_row;
  end if;

  return jsonb_build_object(
    'ok', true,
    'floor', p_floor,
    'first', v_first,
    'trait_gain', v_gain,
    'trait_claimed', v_row.trait_claimed,
    'max_floor', v_row.max_floor,
    'clears', v_row.clears,
    'trait_max', c_trait_max
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 9. 실행 권한 — 유저 RPC 3종만 authenticated · 내부 헬퍼는 전면 회수
-- ---------------------------------------------------------------------
revoke all on function public._eclipse_kst_date()                          from public, anon, authenticated;
revoke all on function public._eclipse_kst_week_key()                      from public, anon, authenticated;
revoke all on function public._eclipse_pvp_weekly_gold(integer)            from public, anon, authenticated;
revoke all on function public.rpc_pvp_record_match(text, integer, boolean, integer, integer) from public, anon, authenticated;
revoke all on function public.rpc_pvp_claim_weekly()                       from public, anon, authenticated;
revoke all on function public.rpc_tower_claim_floor(integer)              from public, anon, authenticated;

grant execute on function public.rpc_pvp_record_match(text, integer, boolean, integer, integer) to authenticated;
grant execute on function public.rpc_pvp_claim_weekly()                    to authenticated;
grant execute on function public.rpc_tower_claim_floor(integer)           to authenticated;

grant execute on function public._eclipse_kst_date()                       to service_role;
grant execute on function public._eclipse_kst_week_key()                   to service_role;
grant execute on function public._eclipse_pvp_weekly_gold(integer)         to service_role;
