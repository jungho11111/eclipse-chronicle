-- =====================================================================
--  에클립스 크로니클 (Eclipse Chronicle) — 004_mail.sql   (2026-12-29)
--  전 유저 공지·보상 우편함 — 스키마 · RLS · RPC · 운영자 발송 함수
--  대상: Supabase (PostgreSQL 15+)  /  001 · 002 · 003 실행 후 SQL Editor 에서 1회 실행
-- ---------------------------------------------------------------------
--  · chaos-v3/js/data.js MAIL_SAMPLES · state.js mailEnsure/mailEntries/mailClaim/mailClaimAll (2026-12-29) 와 1:1:
--      mail_inbox   공지 우편 — user_id 가 null 이면 전체 유저 공지, 특정 uuid 면 그 유저 전용 우편
--                   보상: gems(다이아) · gold(골드) · item_json(장비 1개 — {slot, baseKey|type, grade, enh, ilvl, bonus[], skill})
--                   expires_at 이 지나면 수령 불가 (null = 기한 없음)
--      mail_claims  개별 수령 원장 — PK(mail_id, user_id) 로 중복 수령을 DB 제약으로 원천 차단
--  · 쓰기(INSERT/UPDATE/DELETE)는 어떤 테이블에도 직접 GRANT 하지 않는다 — SECURITY DEFINER RPC 만.
--  · 수령 트랜잭션 락 순서: mail_inbox → profiles(id FOR UPDATE) → mail_claims(INSERT) → items(INSERT).
--    (002·003 의 profiles FOR UPDATE 규약과 같은 순서 — 데드락 방지)
--  · 가방 상한: 001 game_constants bag_base 30 · bag_step 10 · bag_cap 300, profiles.bag_expansions(0..27)
--      → 30 + 10 * bag_expansions 칸. 가방이 가득 차면 장비 우편은 '가방이 가득 찼습니다'(EC409) 로 되돌리고
--        수령 기록을 남기지 않는다 (나중에 빈 칸을 만든 뒤 다시 받으면 정상 수령).
--  · 오류 규약: 클라이언트에 그대로 보여도 되는 실패는 RAISE (err코드 EC4xx).
--      EC401 로그인 필요 · EC404 우편 없음 · EC409 만료/이미 수령/가방 가득 참 · EC400 관리자 발송 인자 오류
--  · 운영자 발송(admin_send_mail_all / admin_send_mail_user)은 service_role 전용 —
--      authenticated · anon 은 EXECUTE 권한 자체가 없어 호출 시 42501 permission denied.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. mail_inbox — 전 유저 공지·보상 우편
-- ---------------------------------------------------------------------
create table if not exists public.mail_inbox (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid references auth.users(id) on delete cascade,          -- null = 전체 유저 공지
  kind        text not null default 'notice' check (kind in ('notice','gear','reward')),
  title       text not null check (char_length(title) between 1 and 80),
  body        text not null default '' check (char_length(body) <= 400),
  gems        integer not null default 0 check (gems between 0 and 1000000),
  gold        bigint not null default 0 check (gold between 0 and 1000000000000000000),
  item_json   jsonb check (item_json is null or jsonb_typeof(item_json) = 'object'),
  expires_at  timestamptz,
  created_at  timestamptz not null default now()
);

create index if not exists mail_inbox_user_idx    on public.mail_inbox (user_id, created_at desc);
create index if not exists mail_inbox_created_idx on public.mail_inbox (created_at desc);

-- ---------------------------------------------------------------------
-- 2. mail_claims — 수령 원장 (중복 수령 차단의 핵심: PK(mail_id, user_id))
-- ---------------------------------------------------------------------
create table if not exists public.mail_claims (
  mail_id     uuid not null references public.mail_inbox(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  claimed_at  timestamptz not null default now(),
  primary key (mail_id, user_id)
);

create index if not exists mail_claims_user_idx on public.mail_claims (user_id, claimed_at desc);

-- ---------------------------------------------------------------------
-- 3. Row Level Security
--    · mail_inbox  : 전체 공지(user_id null) 또는 본인 전용 우편만 SELECT
--    · mail_claims : 본인 수령 기록만 SELECT
--    · 쓰기는 어떤 테이블에도 직접 GRANT 하지 않는다 (RPC 는 SECURITY DEFINER)
-- ---------------------------------------------------------------------
alter table public.mail_inbox  enable row level security;
alter table public.mail_claims enable row level security;

drop policy if exists mail_inbox_select_visible on public.mail_inbox;
create policy mail_inbox_select_visible on public.mail_inbox
  for select
  using (user_id is null or user_id = auth.uid());

drop policy if exists mail_claims_select_own on public.mail_claims;
create policy mail_claims_select_own on public.mail_claims
  for select
  using (user_id = auth.uid());

revoke all on table public.mail_inbox, public.mail_claims from public, anon, authenticated;
grant select on table public.mail_inbox, public.mail_claims to authenticated;
grant all on table public.mail_inbox, public.mail_claims to service_role;

-- ---------------------------------------------------------------------
-- 4. rpc_claim_mail(p_mail_id uuid) — 우편 1통 수령 (authenticated)
--    · 로그인 확인(EC401) · 대상 우편 확인(EC404) · 만료 확인(EC409) · 중복 수령 확인(EC409)
--    · 장비 우편이면 가방 상한 확인(EC409 '가방이 가득 찼습니다') — 가득 차면 수령 기록도 남기지 않는다
--    · profiles FOR UPDATE → 골드/다이아 입금 + items INSERT + mail_claims INSERT (한 트랜잭션)
--    · 반환: { ok:true, mail_id, gems, gold, item_id }
-- ---------------------------------------------------------------------
create or replace function public.rpc_claim_mail(p_mail_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  c_max_gold constant bigint := 1000000000000000000;
  c_max_gems constant integer := 2000000000;
  c_bag_base constant integer := 30;   -- 001 game_constants bag_base
  c_bag_step constant integer := 10;   -- 001 game_constants bag_step
  v_uid      uuid := auth.uid();
  v_mail     public.mail_inbox%rowtype;
  v_prof     public.profiles%rowtype;
  v_item     jsonb;
  v_item_id  uuid;
  v_bag      integer;
  v_bag_max  integer;
  v_stats    jsonb;
  v_slot     text;
  v_base_key text;
  v_grade    smallint;
  v_enh      smallint;
begin
  if v_uid is null then
    raise exception using errcode = 'EC401', message = '로그인이 필요합니다';
  end if;
  if p_mail_id is null then
    raise exception using errcode = 'EC400', message = '우편 id 가 필요합니다';
  end if;

  -- 우편 확인 (전체 공지 또는 본인 전용만)
  select * into v_mail from public.mail_inbox where id = p_mail_id for update;
  if not found or (v_mail.user_id is not null and v_mail.user_id <> v_uid) then
    raise exception using errcode = 'EC404', message = '우편을 찾을 수 없습니다';
  end if;

  if v_mail.expires_at is not null and v_mail.expires_at <= now() then
    raise exception using errcode = 'EC409', message = '만료된 우편입니다';
  end if;

  if exists (select 1 from public.mail_claims where mail_id = p_mail_id and user_id = v_uid) then
    raise exception using errcode = 'EC409', message = '이미 수령한 우편입니다';
  end if;

  -- 프로필 잠금 (골드/다이아 입금 · 가방 확장 수 확인)
  select * into v_prof from public.profiles where id = v_uid for update;
  if not found then
    raise exception using errcode = 'EC404', message = '프로필을 찾을 수 없습니다';
  end if;

  -- 장비 우편: 가방 상한 확인 (가방 = 미장착 · 미등록 items 수)
  v_item := v_mail.item_json;
  if v_item is not null then
    select count(*)::integer into v_bag
      from public.items
     where owner_id = v_uid and equipped = false and is_listed = false;
    v_bag_max := c_bag_base + c_bag_step * greatest(0, least(27, v_prof.bag_expansions));
    if v_bag >= v_bag_max then
      raise exception using errcode = 'EC409', message = '가방이 가득 찼습니다';
    end if;
  end if;

  -- 수령 원장 — PK(mail_id, user_id) 로 동시 요청도 1회만 통과
  insert into public.mail_claims (mail_id, user_id)
  values (p_mail_id, v_uid)
  on conflict (mail_id, user_id) do nothing;
  if not found then
    raise exception using errcode = 'EC409', message = '이미 수령한 우편입니다';
  end if;

  -- 보상 입금
  if v_mail.gold > 0 or v_mail.gems > 0 then
    update public.profiles
       set gold = least(c_max_gold, gold + v_mail.gold),
           gems = least(c_max_gems, gems + v_mail.gems),
           updated_at = now()
     where id = v_uid;
  end if;

  -- 장비 지급
  if v_item is not null then
    v_slot     := coalesce(nullif(v_item->>'slot', ''), 'weapon');
    v_base_key := coalesce(nullif(v_item->>'baseKey', ''), nullif(v_item->>'type', ''), '장검');
    v_grade    := greatest(0, least(5, coalesce((v_item->>'grade')::smallint, 0)));
    v_enh      := greatest(0, least(15, coalesce((v_item->>'enh')::smallint, 0)));
    v_stats    := coalesce(
                    v_item->'stats',
                    jsonb_build_object(
                      'bonus', coalesce(v_item->'bonus', '[]'::jsonb),
                      'skill', coalesce(v_item->'skill', 'null'::jsonb),
                      'ilvl',  coalesce((v_item->>'ilvl')::integer, 1)
                    ));
    if jsonb_typeof(v_stats) <> 'object' then
      v_stats := jsonb_build_object('bonus', '[]'::jsonb, 'skill', null, 'ilvl', 1);
    end if;
    insert into public.items (owner_id, slot, base_key, grade, enhance, stats, source)
    values (v_uid, v_slot, v_base_key, v_grade, v_enh, v_stats, 'market')
    returning id into v_item_id;
  end if;

  return jsonb_build_object(
    'ok', true,
    'mail_id', p_mail_id,
    'gems', v_mail.gems,
    'gold', v_mail.gold,
    'item_id', v_item_id
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 5. 운영자 발송 — service_role 전용 (anon · authenticated 실행 불가)
--    admin_send_mail_all  : 전체 유저 공지·보상 우편 1통
--    admin_send_mail_user : 특정 유저 전용 우편 1통
--    · p_expire_days null = 기한 없음, 1~365 일 뒤 만료
--    · p_item 은 null 또는 {slot, baseKey|type, grade, enh, ilvl, bonus[], skill} 오브젝트
--    · 반환: { ok:true, mail_id }
-- ---------------------------------------------------------------------
create or replace function public.admin_send_mail_all(
  p_title       text,
  p_body        text default '',
  p_gems        integer default 0,
  p_gold        bigint default 0,
  p_item        jsonb default null,
  p_expire_days integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
begin
  if p_title is null or char_length(btrim(p_title)) < 1 or char_length(btrim(p_title)) > 80 then
    raise exception using errcode = 'EC400', message = '제목은 1~80자여야 합니다';
  end if;
  if char_length(coalesce(p_body, '')) > 400 then
    raise exception using errcode = 'EC400', message = '본문은 400자 이하여야 합니다';
  end if;
  if coalesce(p_gems, 0) < 0 or coalesce(p_gems, 0) > 1000000 then
    raise exception using errcode = 'EC400', message = '다이아는 0~1,000,000 사이여야 합니다';
  end if;
  if coalesce(p_gold, 0) < 0 or coalesce(p_gold, 0) > 1000000000000000000 then
    raise exception using errcode = 'EC400', message = '골드 범위가 올바르지 않습니다';
  end if;
  if p_item is not null and jsonb_typeof(p_item) <> 'object' then
    raise exception using errcode = 'EC400', message = '장비 보상은 오브젝트여야 합니다';
  end if;
  if p_expire_days is not null and (p_expire_days < 1 or p_expire_days > 365) then
    raise exception using errcode = 'EC400', message = '만료 일수는 1~365 사이여야 합니다';
  end if;

  insert into public.mail_inbox (user_id, kind, title, body, gems, gold, item_json, expires_at)
  values (null,
          case when p_item is not null then 'gear' else 'notice' end,
          btrim(p_title), coalesce(p_body, ''), coalesce(p_gems, 0), coalesce(p_gold, 0), p_item,
          case when p_expire_days is null then null else now() + make_interval(days => p_expire_days) end)
  returning id into v_id;

  return jsonb_build_object('ok', true, 'mail_id', v_id);
end;
$$;

create or replace function public.admin_send_mail_user(
  p_user_id     uuid,
  p_title       text,
  p_body        text default '',
  p_gems        integer default 0,
  p_gold        bigint default 0,
  p_item        jsonb default null,
  p_expire_days integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
begin
  if p_user_id is null then
    raise exception using errcode = 'EC400', message = '대상 유저 id 가 필요합니다';
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception using errcode = 'EC404', message = '프로필을 찾을 수 없습니다';
  end if;
  if p_title is null or char_length(btrim(p_title)) < 1 or char_length(btrim(p_title)) > 80 then
    raise exception using errcode = 'EC400', message = '제목은 1~80자여야 합니다';
  end if;
  if char_length(coalesce(p_body, '')) > 400 then
    raise exception using errcode = 'EC400', message = '본문은 400자 이하여야 합니다';
  end if;
  if coalesce(p_gems, 0) < 0 or coalesce(p_gems, 0) > 1000000 then
    raise exception using errcode = 'EC400', message = '다이아는 0~1,000,000 사이여야 합니다';
  end if;
  if coalesce(p_gold, 0) < 0 or coalesce(p_gold, 0) > 1000000000000000000 then
    raise exception using errcode = 'EC400', message = '골드 범위가 올바르지 않습니다';
  end if;
  if p_item is not null and jsonb_typeof(p_item) <> 'object' then
    raise exception using errcode = 'EC400', message = '장비 보상은 오브젝트여야 합니다';
  end if;
  if p_expire_days is not null and (p_expire_days < 1 or p_expire_days > 365) then
    raise exception using errcode = 'EC400', message = '만료 일수는 1~365 사이여야 합니다';
  end if;

  insert into public.mail_inbox (user_id, kind, title, body, gems, gold, item_json, expires_at)
  values (p_user_id,
          case when p_item is not null then 'gear' else 'notice' end,
          btrim(p_title), coalesce(p_body, ''), coalesce(p_gems, 0), coalesce(p_gold, 0), p_item,
          case when p_expire_days is null then null else now() + make_interval(days => p_expire_days) end)
  returning id into v_id;

  return jsonb_build_object('ok', true, 'mail_id', v_id);
end;
$$;

-- ---------------------------------------------------------------------
-- 6. 실행 권한 — 우편 수령은 로그인 유저(authenticated), 운영자 발송은 service_role 만
-- ---------------------------------------------------------------------
revoke all on function public.rpc_claim_mail(uuid) from public, anon, authenticated;
grant execute on function public.rpc_claim_mail(uuid) to authenticated;

revoke all on function public.admin_send_mail_all(text, text, integer, bigint, jsonb, integer) from public, anon, authenticated;
grant execute on function public.admin_send_mail_all(text, text, integer, bigint, jsonb, integer) to service_role;

revoke all on function public.admin_send_mail_user(uuid, text, text, integer, bigint, jsonb, integer) from public, anon, authenticated;
grant execute on function public.admin_send_mail_user(uuid, text, text, integer, bigint, jsonb, integer) to service_role;
