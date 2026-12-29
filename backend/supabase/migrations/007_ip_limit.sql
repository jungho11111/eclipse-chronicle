-- =====================================================================
--  에클립스 크로니클 (Eclipse Chronicle) — 007_ip_limit.sql   (2026-12-29)
--  동일 IP(네트워크) 5계정 동시 접속 제한 — 강력 차단용 IP 슬롯 + 전용 RPC 2종
--  대상: Supabase (PostgreSQL 15+)  /  001 ~ 006 실행 후 SQL Editor 에서 1회 실행
-- ---------------------------------------------------------------------
--  · 클라이언트(게임)는 로그인 상태에서 Edge Function `session-guard` 를 호출한다.
--  · `session-guard` 가 요청 헤더의 IP 를 SHA-256(`${IP_HASH_SALT}:${ip}`) 로 해시해
--    이 파일의 rpc_claim_session_with_ip(p_user_id, p_session_id, p_ip_hash) 를 service_role 로 호출한다.
--    → IP 원문은 DB·로그 어디에도 남지 않는다(64자 소문자 hex 해시만 저장).
--  · 최근 10분(ip_active_window_minutes) 안에 active_session_at 이 갱신된 같은 IP 해시의
--    다른 활성 계정이 5개(ip_max_concurrent_accounts) 이상이면 업데이트 없이
--    { ok:false, reason:'IP_LIMIT_EXCEEDED', limit:5, active_count } 를 돌려준다.
--  · 클라이언트가 가짜 IP 해시를 보내지 못하도록 이 RPC 는 절대 authenticated/anon 에 열지 않는다
--    (service_role 전용 — revoke all from public, anon, authenticated; grant execute to service_role).
--  · 멱등: alter table ... add column if not exists · create index if not exists · create or replace function.
--  · ※ 실서버 적용은 별도 — 이 마이그레이션은 아직 운영 Supabase 에 실행하지 않았다.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. profiles — 마지막 접속 IP 해시(sha256 64자 소문자 hex) 컬럼
-- ---------------------------------------------------------------------
alter table public.profiles add column if not exists active_ip_hash text;

comment on column public.profiles.active_ip_hash is
  '동일 IP 5계정 제한 — 마지막 rpc_claim_session_with_ip 호출 시의 SHA-256(IP_HASH_SALT:ip) 소문자 hex (IP 원문 저장 금지)';

-- 형식 검증: 64자 소문자 hex 만 (null 허용 — 아직 claim 하지 않은 계정). 멱등하게 제약 추가.
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'profiles_active_ip_hash_fmt'
  ) then
    alter table public.profiles
      add constraint profiles_active_ip_hash_fmt
      check (active_ip_hash is null or active_ip_hash ~ '^[0-9a-f]{64}$');
  end if;
end;
$$;

-- 같은 IP 해시의 활성 계정을 빠르게 센다 (active_session_at 범위 · 부분 인덱스)
create index if not exists idx_profiles_ip_active
  on public.profiles (active_ip_hash, active_session_at)
  where active_ip_hash is not null;

-- ---------------------------------------------------------------------
-- 2. game_constants — 동일 IP 제한 상수 시드
--    ip_max_concurrent_accounts = 5  ·  ip_active_window_minutes = 10
-- ---------------------------------------------------------------------
insert into public.game_constants (key, value) values
  ('ip_max_concurrent_accounts', '5'),
  ('ip_active_window_minutes', '10')
on conflict (key) do update set value = excluded.value;

-- ---------------------------------------------------------------------
-- 3. rpc_claim_session_with_ip — service_role 전용
--    · p_user_id    : 세션을 차지할 계정 (Edge Function 이 검증한 auth 유저 id)
--    · p_session_id : 이 기기의 세션 UUID
--    · p_ip_hash    : SHA-256(`${IP_HASH_SALT}:${ip}`) 64자 소문자 hex
--    · 최근 10분 안의 같은 IP 해시 활성 계정(나 제외)이 5개 이상이면 차단(IP_LIMIT_EXCEEDED)
--    · 통과하면 active_session_id · active_ip_hash · active_session_at = now() 갱신
-- ---------------------------------------------------------------------
create or replace function public.rpc_claim_session_with_ip(
  p_user_id    uuid,
  p_session_id text,
  p_ip_hash    text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_limit      int;
  v_window_min int;
  v_active     int;
  v_prof       public.profiles%rowtype;
begin
  if p_user_id is null then
    raise exception using errcode = 'EC400', message = '사용자 ID가 올바르지 않습니다';
  end if;
  if p_session_id is null
     or p_session_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception using errcode = 'EC400', message = '세션 ID가 올바르지 않습니다';
  end if;
  if p_ip_hash is null or p_ip_hash !~ '^[0-9a-f]{64}$' then
    raise exception using errcode = 'EC400', message = 'IP 해시가 올바르지 않습니다';
  end if;

  -- 프로필이 없으면 차단 판정 전에 먼저 알려 준다
  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception using errcode = 'EC404', message = '프로필을 찾을 수 없습니다';
  end if;

  -- 같은 IP 해시의 동시 claim 을 직렬화한다 (경계에서 두 계정이 함께 통과하는 경쟁 차단)
  perform pg_advisory_xact_lock(hashtextextended(p_ip_hash, 0));

  -- 상수 (game_constants 우선, 없거나 이상하면 기본 5 / 10)
  select coalesce(max(case when value ~ '^[0-9]+$' then value::int end), 5)
    into v_limit
    from public.game_constants
   where key = 'ip_max_concurrent_accounts';
  select coalesce(max(case when value ~ '^[0-9]+$' then value::int end), 10)
    into v_window_min
    from public.game_constants
   where key = 'ip_active_window_minutes';

  -- 최근 10분 안 같은 IP 해시로 활성 상태인 다른 계정 수
  select count(*)::int
    into v_active
    from public.profiles
   where active_ip_hash = p_ip_hash
     and id <> p_user_id
     and active_session_at is not null
     and active_session_at > now() - make_interval(mins => v_window_min);

  if v_active >= v_limit then
    return jsonb_build_object(
      'ok', false,
      'reason', 'IP_LIMIT_EXCEEDED',
      'limit', v_limit,
      'active_count', v_active
    );
  end if;

  update public.profiles
     set active_session_id = p_session_id,
         active_ip_hash    = p_ip_hash,
         active_session_at = now(),
         updated_at        = now()
   where id = p_user_id
  returning * into v_prof;

  if not found then
    raise exception using errcode = 'EC404', message = '프로필을 찾을 수 없습니다';
  end if;

  return jsonb_build_object(
    'ok', true,
    'session_id', v_prof.active_session_id,
    'active_ip_hash_set', true,
    'active_count', v_active + 1,
    'limit', v_limit,
    'active_session_at', v_prof.active_session_at
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 4. rpc_release_session — service_role 전용 (로그아웃 등으로 슬롯 반납 · 선택 사용)
--    · 해당 계정의 active_session_id · active_ip_hash · active_session_at 을 비운다
-- ---------------------------------------------------------------------
create or replace function public.rpc_release_session(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_found boolean;
begin
  if p_user_id is null then
    raise exception using errcode = 'EC400', message = '사용자 ID가 올바르지 않습니다';
  end if;

  update public.profiles
     set active_session_id = null,
         active_ip_hash    = null,
         active_session_at = null,
         updated_at        = now()
   where id = p_user_id;

  v_found := found;

  return jsonb_build_object(
    'ok', true,
    'released', v_found,
    'user_id', p_user_id
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 5. 실행 권한 — service_role 전용 (public · anon · authenticated 회수)
--    클라이언트가 가짜 IP 해시로 직접 호출하지 못하게 절대 열지 않는다.
-- ---------------------------------------------------------------------
revoke all on function public.rpc_claim_session_with_ip(uuid, text, text) from public, anon, authenticated;
revoke all on function public.rpc_release_session(uuid) from public, anon, authenticated;

grant execute on function public.rpc_claim_session_with_ip(uuid, text, text) to service_role;
grant execute on function public.rpc_release_session(uuid) to service_role;

-- ---------------------------------------------------------------------
-- 6. 검증 참고 (읽기 전용 확인)
--   select column_name, data_type from information_schema.columns
--    where table_name = 'profiles' and column_name = 'active_ip_hash';            → text
--   select indexname from pg_indexes where indexname = 'idx_profiles_ip_active';  → 1행
--   select key, value from public.game_constants
--    where key in ('ip_max_concurrent_accounts','ip_active_window_minutes');      → 5 · 10
--   select proname, prosecdef,
--          has_function_privilege('authenticated', oid, 'execute') as auth_exec,
--          has_function_privilege('service_role',  oid, 'execute') as svc_exec
--     from pg_proc
--    where pronamespace = 'public'::regnamespace
--      and proname in ('rpc_claim_session_with_ip','rpc_release_session');
--     → prosecdef=true · auth_exec=false · svc_exec=true
-- ---------------------------------------------------------------------
