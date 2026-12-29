-- =====================================================================
--  tests/supabase_stub.sql — PGlite(로컬 PostgreSQL WASM) 테스트 전용 스텁
--  Supabase 실제 환경에는 이미 존재하는 것들을 흉내낸다:
--    역할 anon / authenticated / service_role(BYPASSRLS)
--    스키마 auth, 테이블 auth.users, 함수 auth.uid()
--  ※ Supabase 프로젝트에는 절대 실행하지 말 것 (로컬 테스트 하네스 전용)
-- =====================================================================
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;

create schema if not exists auth;
create table if not exists auth.users (
  id    uuid primary key default gen_random_uuid(),
  email text
);

-- Supabase 의 auth.uid() 와 동일한 의미:
--   요청 JWT 클레임(request.jwt.claims)의 sub 를 uuid 로 반환
create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', ''), '')::uuid
$$;

grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;

-- Supabase 실환경에는 Realtime 용 publication 이 존재한다 — 008_chat.sql 의 publication 등록을 검증하기 위해 생성
create publication supabase_realtime;
