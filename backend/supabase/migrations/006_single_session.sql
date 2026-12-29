-- =====================================================================
--  에클립스 크로니클 (Eclipse Chronicle) — 006_single_session.sql   (2026-12-29)
--  1계정 1세션(다중 접속 금지) — 다른 기기 중복 로그인 차단용 세션 슬롯 + RPC 2종
--  대상: Supabase (PostgreSQL 15+)  /  001 · 002 · 003 · 004 · 005 실행 후 SQL Editor 에서 1회 실행
-- ---------------------------------------------------------------------
--  · 클라이언트(게임)는 로그인 세션을 얻으면 rpc_claim_session(새 세션 UUID) 로
--    내 profiles.active_session_id 를 덮어쓰고, rpc_check_session(내 세션 UUID) 로
--    일치 여부({ ok: boolean })를 확인한다. 불일치 = 다른 기기에서 새로 로그인한 것.
--  · 1계정 1세션: active_session_id 는 계정당 하나뿐인 슬롯 — 나중에 claim 한 기기가 이긴다.
--  · 쓰기(profiles update)는 어떤 테이블에도 직접 GRANT 하지 않는다 — SECURITY DEFINER RPC 만 (001~005 와 동일 원칙).
--  · 멱등: alter table ... add column if not exists · create or replace function.
--  · ※ 실서버 적용은 별도 — 이 마이그레이션은 아직 운영 Supabase 에 실행하지 않았다.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. profiles — 활성 세션 슬롯 (계정당 1개) + claim 시각
-- ---------------------------------------------------------------------
alter table public.profiles add column if not exists active_session_id text;
alter table public.profiles add column if not exists active_session_at timestamptz;

comment on column public.profiles.active_session_id is '1계정 1세션 — 마지막으로 rpc_claim_session 을 호출한 기기의 세션 UUID (다른 기기 로그인 시 덮어씀)';
comment on column public.profiles.active_session_at is '1계정 1세션 — 마지막 세션 claim 시각';

-- 형식 검증: UUID 문자열만 (null 허용 — 아직 claim 하지 않은 계정). 멱등하게 제약 추가.
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'profiles_active_session_id_fmt'
  ) then
    alter table public.profiles
      add constraint profiles_active_session_id_fmt
      check (active_session_id is null or active_session_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$');
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 2. rpc_claim_session — 내 계정의 활성 세션을 새 세션 UUID 로 덮어쓴다
--    · authenticated 전용 · auth.uid() 필수(EC401)
--    · p_session_id 는 UUID 형식이어야 한다 (EC400)
--    · 기존 세션(다른 기기)은 이후 rpc_check_session 이 ok:false 를 받게 된다
-- ---------------------------------------------------------------------
create or replace function public.rpc_claim_session(p_session_id text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid  uuid := auth.uid();
  v_prof public.profiles%rowtype;
begin
  if v_uid is null then
    raise exception using errcode = 'EC401', message = '로그인이 필요합니다';
  end if;
  if p_session_id is null
     or p_session_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception using errcode = 'EC400', message = '세션 ID가 올바르지 않습니다';
  end if;

  update public.profiles
     set active_session_id = p_session_id,
         active_session_at = now(),
         updated_at        = now()
   where id = v_uid
  returning * into v_prof;

  if not found then
    raise exception using errcode = 'EC404', message = '프로필을 찾을 수 없습니다';
  end if;

  return jsonb_build_object(
    'ok', true,
    'session_id', v_prof.active_session_id,
    'active_session_at', v_prof.active_session_at,
    'user_id', v_uid
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 3. rpc_check_session — 내 요청 세션이 지금 계정의 활성 세션인지 확인
--    · 반환 { ok: boolean } — false 면 다른 기기에서 새로 로그인한 것
--    · 한 번도 claim 한 적 없으면(active_session_id null) false
--    · authenticated 전용 · auth.uid() 필수(EC401) · p_session_id UUID 형식(EC400)
-- ---------------------------------------------------------------------
create or replace function public.rpc_check_session(p_session_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_cur text;
  v_at  timestamptz;
begin
  if v_uid is null then
    raise exception using errcode = 'EC401', message = '로그인이 필요합니다';
  end if;
  if p_session_id is null
     or p_session_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception using errcode = 'EC400', message = '세션 ID가 올바르지 않습니다';
  end if;

  select active_session_id, active_session_at
    into v_cur, v_at
    from public.profiles
   where id = v_uid;

  if not found then
    raise exception using errcode = 'EC404', message = '프로필을 찾을 수 없습니다';
  end if;

  return jsonb_build_object(
    'ok', (v_cur is not null and v_cur = p_session_id),
    'active_session_at', v_at
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 4. 실행 권한 — authenticated 전용 (public · anon 회수)
-- ---------------------------------------------------------------------
revoke all on function public.rpc_claim_session(text) from public, anon, authenticated;
revoke all on function public.rpc_check_session(text) from public, anon, authenticated;

grant execute on function public.rpc_claim_session(text) to authenticated;
grant execute on function public.rpc_check_session(text) to authenticated;

-- ---------------------------------------------------------------------
-- 5. 검증 참고 (읽기 전용 확인)
--   select column_name, data_type from information_schema.columns
--    where table_name = 'profiles' and column_name in ('active_session_id','active_session_at');
--     → active_session_id | text · active_session_at | timestamp with time zone
--   select proname, prosecdef from pg_proc
--    where pronamespace = 'public'::regnamespace and proname in ('rpc_claim_session','rpc_check_session');
--     → 둘 다 prosecdef = true
-- ---------------------------------------------------------------------
