-- =====================================================================
--  에클립스 크로니클 (Eclipse Chronicle) — 002_eclipse_rpcs.sql
--  원자적 트랜잭션 RPC · 치트 방어 (서버 권위 계산)
--  대상: Supabase (PostgreSQL 15+)  /  001 실행 후 SQL Editor 에서 1회 실행
-- ---------------------------------------------------------------------
--  * 모든 함수는 SECURITY DEFINER + search_path 고정.
--  * 클라이언트 실행 권한: 유저 RPC → authenticated, 광고 지급 RPC → service_role 전용.
--  * 공통 락 순서(데드락 방지): battle_sessions → market_listings → items → profiles(id 오름차순)
--    - 어떤 함수도 profiles 락을 잡은 채 session/listing/item 락을 기다리지 않는다.
--  * 오류 규약: RAISE (롤백) 는 일반 실패, cheat_flags 기록 후 거절해야 하는
--    치트 탐지 실패는 { ok:false, error:{code,message} } jsonb 를 반환해 기록을 커밋한다.
-- =====================================================================

-- =====================================================================
-- 1. rpc_set_nickname — 닉네임 설정 (2~10자 한글/영문/숫자, 중복 금지)
--    + 본인 활성 매물의 seller_nickname 동기화
-- =====================================================================
create or replace function public.rpc_set_nickname(p_nick text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid      uuid := auth.uid();
  v_nick     text;
  v_synced   int := 0;
  v_hero_synced int := 0;
begin
  if v_uid is null then
    raise exception using errcode = 'EC401', message = '로그인이 필요합니다';
  end if;

  v_nick := btrim(coalesce(p_nick, ''));
  if char_length(v_nick) < 2 or char_length(v_nick) > 10 then
    raise exception using errcode = 'EC400', message = '닉네임은 2~10자로 입력해 주세요';
  end if;
  if v_nick !~ '^[가-힣A-Za-z0-9]{2,10}$' then
    raise exception using errcode = 'EC400', message = '닉네임은 한글, 영문, 숫자만 사용할 수 있습니다';
  end if;

  begin
    update public.profiles
       set nickname = v_nick,
           updated_at = now()
     where id = v_uid;
    if not found then
      raise exception using errcode = 'EC404', message = '프로필을 찾을 수 없습니다';
    end if;
  exception when unique_violation then
    raise exception using errcode = 'EC409', message = '이미 사용 중인 닉네임입니다';
  end;

  update public.market_listings
     set seller_nickname = v_nick
   where seller_id = v_uid and status = 'active';
  get diagnostics v_synced = row_count;

  -- 메인 캐릭터 거래소의 활성 매물 이름도 함께 동기화 (스냅샷에 seller 키가 있으면 그것도)
  update public.hero_market_listings
     set seller_nickname = v_nick,
         hero_snapshot = case when hero_snapshot ? 'seller'
                              then jsonb_set(hero_snapshot, '{seller}', to_jsonb(v_nick))
                              else hero_snapshot end
   where seller_id = v_uid and status = 'active';
  get diagnostics v_hero_synced = row_count;
  v_synced := v_synced + v_hero_synced;

  return jsonb_build_object('ok', true, 'nickname', v_nick, 'synced_listings', v_synced);
end;
$$;

-- =====================================================================
-- 2. rpc_start_battle — 서버 nonce(battle_sessions) 발급
--    잠긴 스테이지 차단 · 유저당 진행 중 세션 1개 · 2초 내 연속 요청 차단
-- =====================================================================
create or replace function public.rpc_start_battle(p_stage_id integer)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid   uuid := auth.uid();
  v_prof  profiles%rowtype;
  v_open  battle_sessions%rowtype;
  v_new   battle_sessions%rowtype;
begin
  if v_uid is null then
    raise exception using errcode = 'EC401', message = '로그인이 필요합니다';
  end if;
  if p_stage_id is null or p_stage_id < 0 or p_stage_id > 59 then
    raise exception using errcode = 'EC400', message = '스테이지 번호가 올바르지 않습니다';
  end if;

  -- 프로필 잠금 없이 읽기 (락 순서: profiles → sessions 를 만들지 않기 위해)
  select * into v_prof from public.profiles where id = v_uid;
  if not found then
    raise exception using errcode = 'EC404', message = '프로필을 찾을 수 없습니다';
  end if;

  if p_stage_id > 0 and not ((p_stage_id - 1)::smallint = any(v_prof.cleared_stages)) then
    raise exception using errcode = 'EC422', message = '아직 잠긴 스테이지입니다';
  end if;

  -- 진행 중인 세션 정리 (연속 시작 도배 차단)
  select * into v_open
    from public.battle_sessions
   where user_id = v_uid and claimed = false and abandoned = false
   order by started_at desc
   limit 1
   for update;

  if found then
    if now() - v_open.started_at < interval '2 seconds' then
      raise exception using errcode = 'EC429', message = '전투 요청이 너무 빠릅니다. 잠시 후 다시 시도해 주세요';
    end if;
    update public.battle_sessions set abandoned = true where id = v_open.id;
  end if;

  insert into public.battle_sessions (user_id, stage_id)
  values (v_uid, p_stage_id::smallint)
  returning * into v_new;

  return jsonb_build_object(
    'ok', true,
    'session_id', v_new.id,
    'stage_id', v_new.stage_id,
    'started_at', v_new.started_at,
    'server_time', now(),
    'expires_in_sec', 1800
  );
end;
$$;

-- =====================================================================
-- 3. rpc_claim_stage_reward — 스테이지 보상 수령 (서버 권위)
--    · 세션 소유/1회성/만료(30분) 검증
--    · 스피드핵(최소 클리어 시간), 잠긴 스테이지, 비정상 CP → cheat_flags + 거절
--    · 경험치·레벨·골드·드랍(등급·옵션·스킬)을 서버가 직접 굴려 지급
--    · 첫 클리어 ×2 경험치/골드, +5 보석 (State.clearStage 와 동일)
--    · 레벨업당 +1 스탯포인트, +3 보석 (State.gainXp 와 동일)
-- =====================================================================
create or replace function public.rpc_claim_stage_reward(
  p_session_id uuid,
  p_win        boolean,
  p_party_cp   bigint default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  c_max_gold constant bigint := 1000000000000000000;
  c_bag_max  constant int    := 30;
  v_uid        uuid := auth.uid();
  v_sess       battle_sessions%rowtype;
  v_prof       profiles%rowtype;
  v_stage      stage_config%rowtype;
  v_elapsed_ms bigint;
  v_min_ms     integer;
  v_first      boolean;
  v_xp_gain    bigint;
  v_gold_gain  bigint;
  v_xp         bigint;
  v_level      integer;
  v_ups        integer := 0;
  v_gems_gain  integer := 0;
  v_drops      jsonb := '[]'::jsonb;
  v_payload    jsonb;
  v_item       items%rowtype;
  v_bag        integer;
  v_g          smallint;
  v_chance     double precision;
  v_speed      integer;
  v_prev_cp    bigint;
begin
  if v_uid is null then
    raise exception using errcode = 'EC401', message = '로그인이 필요합니다';
  end if;
  if p_session_id is null then
    raise exception using errcode = 'EC400', message = '전투 세션이 필요합니다';
  end if;
  if p_win is null then
    raise exception using errcode = 'EC400', message = '승패 결과가 필요합니다';
  end if;

  -- (1) 세션 행 잠금 (락 순서 1: battle_sessions)
  select * into v_sess from public.battle_sessions where id = p_session_id for update;
  if not found then
    raise exception using errcode = 'EC404', message = '전투 세션을 찾을 수 없습니다';
  end if;

  if v_sess.user_id <> v_uid then
    perform public._eclipse_flag(v_uid, 'SESSION_HIJACK',
      jsonb_build_object('session_id', p_session_id, 'stage_id', v_sess.stage_id), 4::smallint);
    return public._eclipse_error('EC403', '다른 사용자의 전투 세션입니다');
  end if;

  if v_sess.claimed then
    perform public._eclipse_flag(v_uid, 'DUPLICATE_CLAIM',
      jsonb_build_object('session_id', p_session_id, 'stage_id', v_sess.stage_id), 3::smallint);
    return public._eclipse_error('EC409', '이미 보상을 수령한 전투입니다');
  end if;

  if v_sess.abandoned then
    raise exception using errcode = 'EC409', message = '만료되었거나 중단된 전투 세션입니다';
  end if;

  select * into v_stage from public.stage_config where stage_id = v_sess.stage_id;
  if not found then
    raise exception using errcode = 'EC404', message = '존재하지 않는 스테이지입니다';
  end if;

  v_elapsed_ms := floor(extract(epoch from (now() - v_sess.started_at)) * 1000)::bigint;
  if v_elapsed_ms > 30 * 60 * 1000 then
    -- 만료 세션은 보상 불가. RAISE 로 롤백되므로 여기서 abandoned 를 고치지 않는다.
    -- 다음 rpc_start_battle 이 오래된 진행 중 세션을 자동으로 abandoned 처리한다.
    raise exception using errcode = 'EC409', message = '전투 세션이 만료되었습니다 (30분 초과)';
  end if;

  -- (2) 프로필 행 잠금 (락 순서 4: profiles)
  select * into v_prof from public.profiles where id = v_uid for update;
  if not found then
    raise exception using errcode = 'EC404', message = '프로필을 찾을 수 없습니다';
  end if;

  -- (3) 치트 탐지 A — 스피드핵: 승리했는데 최소 클리어 시간 미만
  v_min_ms := public._eclipse_min_clear_ms(v_sess.stage_id);
  if p_win is true and v_elapsed_ms < v_min_ms then
    perform public._eclipse_flag(v_uid, 'SPEED_HACK',
      jsonb_build_object('session_id', v_sess.id, 'stage_id', v_sess.stage_id,
                         'elapsed_ms', v_elapsed_ms, 'min_ms', v_min_ms), 4::smallint);
    update public.battle_sessions
       set abandoned = true, win = false,
           reward = jsonb_build_object('rejected', 'SPEED_HACK', 'elapsed_ms', v_elapsed_ms)
     where id = v_sess.id;
    return public._eclipse_error('EC422', '비정상적으로 빠른 전투 기록이 감지되어 보상이 거절되었습니다');
  end if;

  -- (4) 패배: 보상 없음, 세션만 1회성 소진
  if p_win is not true then
    update public.battle_sessions
       set claimed = true, claimed_at = now(), win = false,
           reward = jsonb_build_object('win', false)
     where id = v_sess.id;
    return jsonb_build_object('ok', true, 'win', false, 'mode', 'server',
                              'session_id', v_sess.id, 'stage_id', v_sess.stage_id);
  end if;

  -- (5) 치트 탐지 B — 잠긴 스테이지 클리어 (이전 스테이지 미클리어)
  if v_sess.stage_id > 0 and not ((v_sess.stage_id - 1) = any(v_prof.cleared_stages)) then
    perform public._eclipse_flag(v_uid, 'STAGE_LOCKED',
      jsonb_build_object('session_id', v_sess.id, 'stage_id', v_sess.stage_id,
                         'cleared_count', v_prof.cleared_count), 4::smallint);
    update public.battle_sessions
       set abandoned = true, win = false,
           reward = jsonb_build_object('rejected', 'STAGE_LOCKED')
     where id = v_sess.id;
    return public._eclipse_error('EC422', '잠긴 스테이지의 보상은 수령할 수 없습니다');
  end if;

  -- (6) 치트 탐지 C — 전투력 이상 (참고 기록: 즉시 거절하지 않음)
  if p_party_cp is not null then
    if p_party_cp < 0 then
      raise exception using errcode = 'EC400', message = '전투력 값이 올바르지 않습니다';
    end if;
    if p_party_cp > 0 and p_party_cp < round(v_stage.rec_cp * 0.35) then
      -- 권장 CP 의 35% 미만 파티로 클리어 → 이상 행동 점수 누적 (심각도 2)
      perform public._eclipse_flag(v_uid, 'LOW_CP_CLEAR',
        jsonb_build_object('stage_id', v_sess.stage_id, 'party_cp', p_party_cp, 'rec_cp', v_stage.rec_cp),
        2::smallint);
    elsif p_party_cp > v_stage.rec_cp::bigint * 100 then
      perform public._eclipse_flag(v_uid, 'ABNORMAL_CP',
        jsonb_build_object('stage_id', v_sess.stage_id, 'party_cp', p_party_cp, 'rec_cp', v_stage.rec_cp),
        3::smallint);
    end if;
  end if;

  -- (7) 보상 계산 — 서버가 직접 굴린다
  v_first := not (v_sess.stage_id = any(v_prof.cleared_stages));

  -- 경험치 & 레벨업 (State.gainXp 와 동일 커브)
  v_xp_gain := v_stage.xp::bigint * case when v_first then 2 else 1 end;
  v_xp := v_prof.xp + v_xp_gain;
  v_level := v_prof.level;
  while v_level < 100 and v_xp >= public._eclipse_xp_need(v_level) loop   -- 2026-12-28: 최대 레벨 100 (레벨 = 특성 포인트)
    v_xp := v_xp - public._eclipse_xp_need(v_level);
    v_level := v_level + 1;
    v_ups := v_ups + 1;
  end loop;
  -- 레벨업: +1 스탯포인트 · +3 보석 / 첫 클리어: +5 보석 (State.gainXp · State.clearStage)
  v_gems_gain := v_ups * 3 + case when v_first then 5 else 0 end;

  -- 골드 (Battle.finish 의 기본 공식. LUK 보정은 클라이언트 값을 신뢰하지 않고 생략)
  v_gold_gain := floor(
    v_stage.gold::double precision
    * (0.9 + random() * 0.25)
    * case when v_first then 2 else 1 end
    + 0.5)::bigint;

  -- 드랍: 일반 2회(42% · 18%) + 보스 확정 드랍. 가방 30칸 초과분은 습득 불가(버림).
  select count(*) into v_bag
    from public.items
   where owner_id = v_uid and equipped = false and is_listed = false;

  for v_speed in 1..2 loop
    v_chance := case v_speed when 1 then 0.42 else 0.18 end;
    if random() < v_chance and v_bag < c_bag_max then
      v_g := public._eclipse_roll_grade(v_sess.stage_id, 0);
      v_payload := public._eclipse_roll_item(v_sess.stage_id, v_g, null);
      insert into public.items (owner_id, slot, base_key, grade, stats, source)
      values (v_uid, v_payload->>'slot', v_payload->>'base_key',
              (v_payload->>'grade')::smallint, v_payload, 'battle')
      returning * into v_item;
      v_drops := v_drops || jsonb_build_array(public._eclipse_item_json(v_item));
      v_bag := v_bag + 1;
    end if;
  end loop;

  if v_stage.is_boss and v_bag < c_bag_max then
    v_g := greatest(v_stage.boss_min, public._eclipse_roll_grade(v_sess.stage_id, 0));
    v_payload := public._eclipse_roll_item(v_sess.stage_id, v_g::smallint, null);
    insert into public.items (owner_id, slot, base_key, grade, stats, source)
    values (v_uid, v_payload->>'slot', v_payload->>'base_key',
            (v_payload->>'grade')::smallint, v_payload, 'battle')
    returning * into v_item;
    v_drops := v_drops || jsonb_build_array(public._eclipse_item_json(v_item));
    v_bag := v_bag + 1;
  end if;

  -- (8) 프로필 반영 (단일 UPDATE)
  v_prev_cp := coalesce(p_party_cp, 0);
  update public.profiles
     set xp             = v_xp,
         level          = v_level::smallint,
         gold           = least(c_max_gold, gold + v_gold_gain),
         gems           = gems + v_gems_gain,
         stat_points    = stat_points + v_ups,
         cp_peak        = greatest(cp_peak, v_prev_cp),
         cleared_stages = case when v_first
                               then array_append(cleared_stages, v_sess.stage_id)
                               else cleared_stages end,
         cleared_count  = cleared_count + case when v_first then 1 else 0 end,
         best_stage     = greatest(best_stage, v_sess.stage_id),
         updated_at     = now()
   where id = v_uid
   returning * into v_prof;

  -- (9) 세션 1회성 소진
  update public.battle_sessions
     set claimed = true, claimed_at = now(), win = true,
         reward = jsonb_build_object(
           'first_clear', v_first, 'xp', v_xp_gain, 'gold', v_gold_gain,
           'gems', v_gems_gain, 'level_up', v_ups, 'drops', v_drops)
   where id = v_sess.id;

  return jsonb_build_object(
    'ok', true, 'win', true, 'mode', 'server',
    'session_id', v_sess.id, 'stage_id', v_sess.stage_id,
    'first_clear', v_first, 'xp_gain', v_xp_gain, 'gold_gain', v_gold_gain,
    'gems_gain', v_gems_gain, 'level_up', v_ups, 'level', v_level, 'xp', v_xp,
    'stat_points', v_prof.stat_points, 'gold', v_prof.gold, 'gems', v_prof.gems,
    'cleared_count', v_prof.cleared_count, 'best_stage', v_prof.best_stage,
    'cp_peak', v_prof.cp_peak, 'elapsed_ms', v_elapsed_ms,
    'drops', v_drops
  );
end;
$$;

-- =====================================================================
-- 4. rpc_enhance_item — 대장간 강화 (서버 권위 확률)
--    2026-12-28: 파괴방지석 완전 삭제 · +4~+15 실패 3분기(유지 70% · 하락 20% · 파괴 10%)
--      +1~+3 성공 확정 (100%)
--      +4~+15: 성공 _eclipse_enhance_rate(v_target) → 실패 시 random() < 0.70 유지(단계 그대로)
--              · < 0.90 하락(단계 -1, 장비 보존) · 그 외 파괴(장비 영구 소멸)
--      비용 공식 _eclipse_enhance_cost
-- =====================================================================
create or replace function public.rpc_enhance_item(
  p_item_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid     uuid := auth.uid();
  v_item    items%rowtype;
  v_prof    profiles%rowtype;
  v_target  smallint;
  v_cost    bigint;
  v_rate    numeric;
  v_fail    numeric;
  v_outcome text;
begin
  if v_uid is null then
    raise exception using errcode = 'EC401', message = '로그인이 필요합니다';
  end if;
  if p_item_id is null then
    raise exception using errcode = 'EC400', message = '강화할 장비를 선택해 주세요';
  end if;

  -- 락 순서 3: items
  select * into v_item from public.items where id = p_item_id for update;
  if not found or v_item.owner_id <> v_uid then
    raise exception using errcode = 'EC404', message = '장비를 찾을 수 없습니다';
  end if;
  if v_item.is_listed then
    raise exception using errcode = 'EC409', message = '거래소에 등록 중인 장비는 강화할 수 없습니다';
  end if;
  if v_item.enhance >= 15 then
    raise exception using errcode = 'EC409', message = '이미 최대 강화(+15) 단계입니다';
  end if;

  -- 락 순서 4: profiles
  select * into v_prof from public.profiles where id = v_uid for update;
  if not found then
    raise exception using errcode = 'EC404', message = '프로필을 찾을 수 없습니다';
  end if;

  v_target  := v_item.enhance + 1;
  v_cost    := public._eclipse_enhance_cost(v_item.grade, v_target);

  if v_prof.gold < v_cost then
    raise exception using errcode = 'EC402', message = '골드가 부족합니다';
  end if;

  v_rate := public._eclipse_enhance_rate(v_target);
  if random() < v_rate::double precision then
    v_outcome := 'success';
  elsif v_target >= 4 then
    v_fail := random();
    if v_fail < 0.70 then
      v_outcome := 'keep';
    elsif v_fail < 0.90 then
      v_outcome := 'down';
    else
      v_outcome := 'destroy';
    end if;
  else
    -- +1~+3 은 확률 1 이라 도달 불가
    v_outcome := 'keep';
  end if;

  if v_outcome = 'success' then
    update public.items set enhance = v_target where id = v_item.id returning * into v_item;
    update public.profiles
       set gold = gold - v_cost, updated_at = now()
     where id = v_uid returning * into v_prof;
    return jsonb_build_object(
      'ok', true, 'outcome', 'success', 'success', true, 'destroyed', false, 'kept', false, 'down', false,
      'cost', v_cost, 'target', v_target, 'enhance', v_item.enhance,
      'gold', v_prof.gold, 'item', public._eclipse_item_json(v_item)
    );

  elsif v_outcome = 'down' then
    -- 실패 3분기 · 하락 (20%) — 단계 -1, 장비 보존
    update public.items set enhance = v_target - 2 where id = v_item.id returning * into v_item;
    update public.profiles
       set gold = gold - v_cost, updated_at = now()
     where id = v_uid returning * into v_prof;
    return jsonb_build_object(
      'ok', true, 'outcome', 'down', 'success', false, 'destroyed', false, 'kept', false, 'down', true,
      'cost', v_cost, 'target', v_target, 'from', v_target - 1, 'to', v_target - 2, 'enhance', v_item.enhance,
      'gold', v_prof.gold, 'item', public._eclipse_item_json(v_item)
    );

  elsif v_outcome = 'destroy' then
    -- 실패 3분기 · 파괴 (10%) — 장비 영구 소멸 (방지석 없음)
    delete from public.items where id = v_item.id;
    update public.profiles
       set gold = gold - v_cost, updated_at = now()
     where id = v_uid returning * into v_prof;
    return jsonb_build_object(
      'ok', true, 'outcome', 'destroy', 'success', false, 'destroyed', true, 'kept', false, 'down', false,
      'cost', v_cost, 'target', v_target, 'from', v_target - 1,
      'gold', v_prof.gold, 'item', null
    );

  else
    -- 실패 3분기 · 유지 (70%) — 단계 그대로, 장비 보존
    update public.profiles
       set gold = gold - v_cost, updated_at = now()
     where id = v_uid returning * into v_prof;
    return jsonb_build_object(
      'ok', true, 'outcome', 'keep', 'success', false, 'destroyed', false, 'kept', true, 'down', false,
      'cost', v_cost, 'target', v_target, 'enhance', v_item.enhance,
      'gold', v_prof.gold, 'item', public._eclipse_item_json(v_item)
    );
  end if;
end;
$$;

-- =====================================================================
-- 5. rpc_list_item — 장비 거래소 등록 (단일 트랜잭션)
--    trade_banned 차단 · 본인 소유 · 미장착 · 미등록 확인(FOR UPDATE)
--    v3 규칙: 영웅 등급 이상(grade >= 3)만 등록 — 일반(0)·매직(1)·희귀(2)는 HERO_GRADE_REQUIRED
--    가격 100 ~ 99,999,999 G 정수 · 수수료 5%(최소 50 G)는 판매 시 판매자 수령액에서 공제
--    items.is_listed = true + market_listings active 행 (item_id UNIQUE 로 중복 원천 차단)
-- =====================================================================
create or replace function public.rpc_list_item(p_item_id uuid, p_price bigint)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid     uuid := auth.uid();
  v_item    items%rowtype;
  v_prof    profiles%rowtype;
  v_listing market_listings%rowtype;
  v_existing market_listings%rowtype;
  v_fee     bigint;
begin
  if v_uid is null then
    raise exception using errcode = 'EC401', message = '로그인이 필요합니다';
  end if;
  if p_item_id is null then
    raise exception using errcode = 'EC400', message = '등록할 장비를 선택해 주세요';
  end if;
  if p_price is null or p_price < 100 or p_price > 99999999 then
    raise exception using errcode = 'EC400', message = '가격은 100 ~ 99,999,999 G 사이의 정수여야 합니다';
  end if;

  -- 락 순서 3: items
  select * into v_item from public.items where id = p_item_id for update;
  if not found or v_item.owner_id <> v_uid then
    raise exception using errcode = 'EC404', message = '장비를 찾을 수 없습니다';
  end if;
  -- 영웅 등급(grade 3) 이상만 등록 허용 — 명명된 규칙 오류(jsonb)로 거절
  if v_item.grade < 3 then
    return public._eclipse_error('HERO_GRADE_REQUIRED', '영웅 등급 이상 장비만 거래소에 등록할 수 있습니다');
  end if;
  if v_item.is_listed then
    raise exception using errcode = 'EC409', message = '이미 거래소에 등록된 장비입니다';
  end if;
  if v_item.equipped then
    raise exception using errcode = 'EC409', message = '장착 중인 장비는 등록할 수 없습니다. 먼저 해제해 주세요';
  end if;

  -- 락 순서 4: profiles
  select * into v_prof from public.profiles where id = v_uid for update;
  if not found then
    raise exception using errcode = 'EC404', message = '프로필을 찾을 수 없습니다';
  end if;
  if v_prof.trade_banned then
    raise exception using errcode = 'EC403',
      message = '거래소 이용이 제한된 계정입니다' || coalesce(' (' || v_prof.ban_reason || ')', '');
  end if;
  if v_prof.nickname is null then
    raise exception using errcode = 'EC409', message = '거래소 등록 전에 닉네임을 설정해 주세요';
  end if;

  -- 같은 장비의 기존 행이 있으면(취소/판매 완료) 그 행을 다시 active 로 되돌린다.
  select * into v_existing from public.market_listings where item_id = p_item_id for update;
  if found then
    if v_existing.status = 'active' then
      raise exception using errcode = 'EC409', message = '이미 거래소에 등록된 장비입니다';
    end if;
    update public.market_listings
       set seller_id = v_uid, seller_nickname = v_prof.nickname, price = p_price,
           status = 'active', created_at = now(),
           sold_at = null, sold_to = null, cancelled_at = null
     where id = v_existing.id
     returning * into v_listing;
  else
    insert into public.market_listings (seller_id, seller_nickname, item_id, price)
    values (v_uid, v_prof.nickname, p_item_id, p_price)
    returning * into v_listing;
  end if;

  update public.items set is_listed = true where id = p_item_id returning * into v_item;

  v_fee := public._eclipse_list_fee(v_listing.price);

  return jsonb_build_object(
    'ok', true, 'listing_id', v_listing.id, 'item_id', p_item_id,
    'price', v_listing.price, 'fee', v_fee, 'net', v_listing.price - v_fee,
    'seller_nickname', v_listing.seller_nickname,
    'status', v_listing.status, 'created_at', v_listing.created_at,
    'item', public._eclipse_item_json(v_item)
  );
end;
$$;

-- =====================================================================
-- 6. rpc_buy_listing — 거래소 구매 (원자적 트랜잭션 · 데드락 방지 락 순서)
--    listing FOR UPDATE → item FOR UPDATE → profiles(buyer, seller id 오름차순) FOR UPDATE
--    본인 매물 구매 불가 · active 검증 · 골드 차감 · 수수료 5% 공제 후 판매자 지급
--    items.owner_id 이전 · is_listed=false · status='sold'
-- =====================================================================
create or replace function public.rpc_buy_listing(p_listing_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  c_max_gold constant bigint := 1000000000000000000;
  c_bag_max  constant int    := 30;
  v_uid     uuid := auth.uid();
  v_listing market_listings%rowtype;
  v_item    items%rowtype;
  v_buyer   profiles%rowtype;
  v_seller  profiles%rowtype;
  v_fee     bigint;
  v_net     bigint;
  v_sale_fee bigint;
  v_payout  bigint;
  v_bag     integer;
begin
  if v_uid is null then
    raise exception using errcode = 'EC401', message = '로그인이 필요합니다';
  end if;
  if p_listing_id is null then
    raise exception using errcode = 'EC400', message = '구매할 매물을 선택해 주세요';
  end if;

  -- 락 순서 2: market_listings
  select * into v_listing from public.market_listings where id = p_listing_id for update;
  if not found then
    raise exception using errcode = 'EC404', message = '매물을 찾을 수 없습니다';
  end if;
  if v_listing.status <> 'active' then
    raise exception using errcode = 'EC409', message = '이미 판매되었거나 취소된 매물입니다';
  end if;
  if v_listing.seller_id = v_uid then
    raise exception using errcode = 'EC409', message = '본인의 매물은 구매할 수 없습니다';
  end if;

  -- 락 순서 3: items
  select * into v_item from public.items where id = v_listing.item_id for update;
  if not found then
    raise exception using errcode = 'EC404', message = '매물 장비를 찾을 수 없습니다';
  end if;
  if v_item.owner_id <> v_listing.seller_id or v_item.is_listed = false then
    raise exception using errcode = 'EC409', message = '매물 정보가 일치하지 않습니다. 잠시 후 다시 시도해 주세요';
  end if;

  -- 락 순서 4: profiles — 항상 id 오름차순으로 잠가 교차 구매 데드락을 막는다
  if v_uid < v_listing.seller_id then
    select * into v_buyer  from public.profiles where id = v_uid for update;
    select * into v_seller from public.profiles where id = v_listing.seller_id for update;
  else
    select * into v_seller from public.profiles where id = v_listing.seller_id for update;
    select * into v_buyer  from public.profiles where id = v_uid for update;
  end if;
  if v_buyer.id is null then
    raise exception using errcode = 'EC404', message = '구매자 프로필을 찾을 수 없습니다';
  end if;
  if v_seller.id is null then
    raise exception using errcode = 'EC404', message = '판매자 프로필을 찾을 수 없습니다';
  end if;

  if v_buyer.trade_banned then
    raise exception using errcode = 'EC403',
      message = '거래소 이용이 제한된 계정입니다' || coalesce(' (' || v_buyer.ban_reason || ')', '');
  end if;
  if v_buyer.gold < v_listing.price then
    raise exception using errcode = 'EC402', message = '골드가 부족합니다';
  end if;

  select count(*) into v_bag
    from public.items
   where owner_id = v_uid and equipped = false and is_listed = false;
  if v_bag >= c_bag_max then
    raise exception using errcode = 'EC409', message = '가방이 가득 찼습니다 (30/30) — 가방을 비운 뒤 구매하세요';
  end if;

  -- 2026-12-28 장비 판매 수수료 10%: 구매자는 price 100% 지불, 판매자는 수수료 10% 차감 후 90% 입금
  -- (기존 5% 등록 수수료는 등록 시점에 선납 · 취소·만료 시 반환 없음)
  v_sale_fee := floor(v_listing.price * 0.10)::bigint;
  v_payout := v_listing.price - v_sale_fee;
  v_fee := v_sale_fee;
  v_net := v_payout;

  update public.profiles
     set gold = gold - v_listing.price, updated_at = now()
   where id = v_uid returning * into v_buyer;

  update public.profiles
     set gold = least(c_max_gold, gold + v_payout), updated_at = now()
   where id = v_listing.seller_id returning * into v_seller;

  update public.items
     set owner_id = v_uid, is_listed = false, equipped = false, source = 'market'
   where id = v_item.id returning * into v_item;

  update public.market_listings
     set status = 'sold', sold_at = now(), sold_to = v_uid,
         sale_fee = v_sale_fee, seller_payout = v_payout
   where id = v_listing.id returning * into v_listing;

  return jsonb_build_object(
    'ok', true, 'listing_id', v_listing.id, 'price', v_listing.price,
    'sale_fee', v_sale_fee, 'seller_payout', v_payout,
    'fee', v_sale_fee, 'net', v_payout, 'gold', v_buyer.gold,
    'seller_nickname', v_listing.seller_nickname,
    'item', public._eclipse_item_json(v_item)
  );
end;
$$;

-- =====================================================================
-- 7. rpc_cancel_listing — 본인 활성 매물 취소 및 소유권 복구
-- =====================================================================
create or replace function public.rpc_cancel_listing(p_listing_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid     uuid := auth.uid();
  v_listing market_listings%rowtype;
  v_item    items%rowtype;
begin
  if v_uid is null then
    raise exception using errcode = 'EC401', message = '로그인이 필요합니다';
  end if;
  if p_listing_id is null then
    raise exception using errcode = 'EC400', message = '취소할 매물을 선택해 주세요';
  end if;

  -- 락 순서 2: market_listings
  select * into v_listing from public.market_listings where id = p_listing_id for update;
  if not found then
    raise exception using errcode = 'EC404', message = '매물을 찾을 수 없습니다';
  end if;
  if v_listing.seller_id <> v_uid then
    raise exception using errcode = 'EC403', message = '본인의 매물만 취소할 수 있습니다';
  end if;
  if v_listing.status <> 'active' then
    raise exception using errcode = 'EC409', message = '이미 판매되었거나 취소된 매물입니다';
  end if;

  -- 락 순서 3: items
  select * into v_item from public.items where id = v_listing.item_id for update;
  if found then
    update public.items set is_listed = false where id = v_item.id returning * into v_item;
  end if;

  update public.market_listings
     set status = 'cancelled', cancelled_at = now()
   where id = v_listing.id returning * into v_listing;

  return jsonb_build_object(
    'ok', true, 'listing_id', v_listing.id, 'item_id', v_listing.item_id,
    'status', 'cancelled', 'cancelled_at', v_listing.cancelled_at,
    'item', case when v_item.id is null then null else public._eclipse_item_json(v_item) end
  );
end;
$$;

-- =====================================================================
-- 8. rpc_set_item_equipped — 장비 장착/해제 상태 (보조 RPC)
--    거래소 등록 중 장비는 장착 불가 · 3영웅×6부위 = 최대 18개 · 부위당 3개
-- =====================================================================
create or replace function public.rpc_set_item_equipped(p_item_id uuid, p_equipped boolean)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid  uuid := auth.uid();
  v_item items%rowtype;
  v_slot_cnt integer;
  v_all_cnt  integer;
begin
  if v_uid is null then
    raise exception using errcode = 'EC401', message = '로그인이 필요합니다';
  end if;
  if p_item_id is null or p_equipped is null then
    raise exception using errcode = 'EC400', message = '장비와 장착 상태가 필요합니다';
  end if;

  select * into v_item from public.items where id = p_item_id for update;
  if not found or v_item.owner_id <> v_uid then
    raise exception using errcode = 'EC404', message = '장비를 찾을 수 없습니다';
  end if;

  if p_equipped then
    if v_item.is_listed then
      raise exception using errcode = 'EC409', message = '거래소에 등록 중인 장비는 장착할 수 없습니다';
    end if;
    if not v_item.equipped then
      select count(*) into v_slot_cnt from public.items
       where owner_id = v_uid and equipped = true and slot = v_item.slot;
      select count(*) into v_all_cnt from public.items
       where owner_id = v_uid and equipped = true;
      if v_slot_cnt >= 3 then
        raise exception using errcode = 'EC409', message = '같은 부위는 최대 3개(영웅 3명)까지 장착할 수 있습니다';
      end if;
      if v_all_cnt >= 18 then
        raise exception using errcode = 'EC409', message = '장착 슬롯이 가득 찼습니다 (최대 18개)';
      end if;
    end if;
  end if;

  update public.items set equipped = p_equipped where id = v_item.id returning * into v_item;

  return jsonb_build_object('ok', true, 'item', public._eclipse_item_json(v_item));
end;
$$;

-- =====================================================================
-- 9. rpc_grant_ad_reward — AdMob SSV 검증 완료 후 서버 보상 지급
--    ★ service_role 전용 (Edge Function admob-ssv 가 호출). 클라이언트 직접 호출 불가.
--    · transaction_id(tx_id) UNIQUE → 리플레이 원천 차단 (중복이면 duplicate:true)
--    · KST 날짜 기준 일일 상한: gold 5 · gear 5 (희귀 grade>=2 확정) · stat 1
--    · 골드 공식: greatest(15000, level*5500 + 진행 스테이지*2000)  (chaos-v3 State.adGoldReward · 노멀 기준)
--      · 2026-12-28 상향: Lv.15 · 노멀 1-10 = 100,500 G (하루 5회 502,500 G)
--      · 클라이언트의 난이도 골드 배율(goldMul · 하드 2.8 · 지옥 14)은 서버 profiles 에 난이도 상태가 없어 노멀 기준으로 동기화
--    · 장비: 진행 스테이지 기준 등급 추첨, 최소 희귀(grade 2)
--    · 스탯: stat_points +1
-- =====================================================================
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
  v_prof    profiles%rowtype;
  v_existing ad_rewards%rowtype;
  v_today   date;
  v_cap     integer;
  v_used    integer;
  v_amount  bigint;
  v_prog    smallint;
  v_g       smallint;
  v_payload jsonb;
  v_item    items%rowtype;
  v_result  jsonb;
  v_row     ad_rewards%rowtype;
  v_bag     integer;
begin
  if p_user_id is null then
    raise exception using errcode = 'EC400', message = 'user_id 가 필요합니다';
  end if;
  if p_tx_id is null or char_length(p_tx_id) < 8 or char_length(p_tx_id) > 200 then
    raise exception using errcode = 'EC400', message = 'transaction_id 가 올바르지 않습니다';
  end if;
  if p_kind is null or p_kind not in ('gold', 'gear', 'stat') then
    raise exception using errcode = 'EC400', message = '광고 보상 종류가 올바르지 않습니다';
  end if;

  -- 유저 단위 직렬화 (같은 유저의 동시 요청을 순서대로 처리)
  select * into v_prof from public.profiles where id = p_user_id for update;
  if not found then
    raise exception using errcode = 'EC404', message = '프로필을 찾을 수 없습니다';
  end if;

  -- 리플레이 차단 1: 이미 지급된 transaction_id
  select * into v_existing from public.ad_rewards where tx_id = p_tx_id;
  if found then
    return jsonb_build_object(
      'ok', true, 'duplicate', true, 'kind', v_existing.kind,
      'reward', v_existing.result, 'reward_date', v_existing.reward_date,
      'used', null, 'cap', null
    );
  end if;

  -- KST 날짜 기준 일일 상한
  v_today := (now() at time zone 'Asia/Seoul')::date;
  v_cap := case p_kind when 'gold' then 5 when 'gear' then 5 else 1 end;
  select count(*) into v_used
    from public.ad_rewards
   where user_id = p_user_id and kind = p_kind and reward_date = v_today;
  if v_used >= v_cap then
    raise exception using errcode = 'EC429', message = '오늘의 광고 보상 횟수를 모두 사용했습니다';
  end if;

  -- 보상 굴림/지급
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
    -- 희귀(2) 이상 확정: greatest(AD_GEAR_MIN_GRADE, rollGrade)
    v_g := greatest(2::smallint, public._eclipse_roll_grade(v_prog, 0));
    v_payload := public._eclipse_roll_item(v_prog, v_g, null);
    insert into public.items (owner_id, slot, base_key, grade, stats, source)
    values (p_user_id, v_payload->>'slot', v_payload->>'base_key',
            (v_payload->>'grade')::smallint, v_payload, 'ad')
    returning * into v_item;
    v_result := jsonb_build_object('item', public._eclipse_item_json(v_item));

  else  -- stat
    update public.profiles
       set stat_points = stat_points + 1, updated_at = now()
     where id = p_user_id returning * into v_prof;
    v_result := jsonb_build_object('stat_points', 1, 'total', v_prof.stat_points);
  end if;

  -- 리플레이 차단 2: UNIQUE(tx_id) 삽입. 경합이면 duplicate 로 흡수.
  begin
    insert into public.ad_rewards (tx_id, user_id, kind, reward_date, result)
    values (p_tx_id, p_user_id, p_kind, v_today, v_result)
    returning * into v_row;
  exception when unique_violation then
    -- 다른 요청이 같은 tx 를 먼저 기록함 → 이 트랜잭션의 지급분은 통째로 롤백된다.
    raise exception using errcode = 'EC409', message = '이미 처리 중인 광고 보상입니다';
  end;

  return jsonb_build_object(
    'ok', true, 'duplicate', false, 'kind', p_kind, 'reward', v_result,
    'reward_date', v_today, 'used', v_used + 1, 'cap', v_cap,
    'tx_id', v_row.tx_id, 'reward_id', v_row.id
  );
end;
$$;

-- =====================================================================
-- 10. rpc_list_main_hero — 메인 캐릭터(주인공) 거래소 등록 (v3 최신 규칙 · 2026-12-28 3일 대여)
--    · 등록 대상은 메인 캐릭터(슬롯 0 · origin='main') 뿐 — 고용 NPC 용병은 MAIN_HERO_ONLY
--    · 가격 100 ~ 99,999,999 G 정수 · 등록 수수료 5%(최소 50 G)를 등록 시점에 즉시 차감
--    · 판매자당 활성 매물 1개(partial unique index) · trade_banned 차단 · 닉네임 필수
--    · [2026-12-28] 등록 기간 3일(expires_at = now() + interval '3 days') · 무한 고용
--      - 등록 전 먼저 자기 활성 매물 중 expires_at <= now() 인 것을 expired 로 정리
-- =====================================================================
create or replace function public.rpc_list_main_hero(
  p_hero_snapshot jsonb,
  p_price         bigint
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  c_min_price        constant bigint  := 100;
  c_max_price        constant bigint  := 99999999;
  c_max_snapshot_len constant integer := 16384;
  c_duration         constant interval := interval '3 days';
  v_uid       uuid := auth.uid();
  v_prof      profiles%rowtype;
  v_origin    text;
  v_is_main   boolean;
  v_snapshot  jsonb;
  v_fee       bigint;
  v_balance   bigint;
  v_listing   hero_market_listings%rowtype;
begin
  if v_uid is null then
    raise exception using errcode = 'EC401', message = '로그인이 필요합니다';
  end if;
  if p_hero_snapshot is null or jsonb_typeof(p_hero_snapshot) <> 'object' then
    raise exception using errcode = 'EC400', message = '메인 캐릭터 정보가 올바르지 않습니다';
  end if;
  if octet_length(p_hero_snapshot::text) > c_max_snapshot_len then
    raise exception using errcode = 'EC400', message = '캐릭터 정보가 너무 큽니다';
  end if;
  if p_price is null or p_price < c_min_price or p_price > c_max_price then
    raise exception using errcode = 'EC400', message = '가격은 100 ~ 99,999,999 G 사이의 정수여야 합니다';
  end if;
  if not (p_hero_snapshot ? 'cls')
     or coalesce(p_hero_snapshot->>'cls', '') not in ('berserker','vanguard','assassin','paladin','arcanist') then
    raise exception using errcode = 'EC400', message = '메인 캐릭터 직업이 올바르지 않습니다';
  end if;

  -- 고용 NPC 용병(origin=npc/trade/hired/mercenary)은 무조건 거절.
  -- 메인 표식: origin='main' | isMain=true | main=true | slot=0
  v_origin := lower(coalesce(p_hero_snapshot->>'origin', ''));
  if v_origin in ('npc','trade','hired','mercenary') then
    return public._eclipse_error('MAIN_HERO_ONLY', '고용한 NPC 용병은 거래소에 등록할 수 없습니다. 메인 캐릭터만 등록할 수 있습니다');
  end if;
  v_is_main := (v_origin = 'main')
    or lower(coalesce(p_hero_snapshot->>'isMain', p_hero_snapshot->>'main', '')) in ('true', '1')
    or (p_hero_snapshot ? 'slot' and p_hero_snapshot->>'slot' = '0');
  if lower(coalesce(p_hero_snapshot->>'isMain', p_hero_snapshot->>'main', '')) in ('false', '0') then
    v_is_main := false;   -- 명시적 비-메인 표식이 있으면 메인으로 보지 않는다
  end if;
  if not v_is_main then
    return public._eclipse_error('MAIN_HERO_ONLY', '고용한 NPC 용병은 거래소에 등록할 수 없습니다. 메인 캐릭터만 등록할 수 있습니다');
  end if;

  -- 락: profiles (판매자) — 활성 매물 중복은 사전 조회 + partial unique index 로 차단
  select * into v_prof from public.profiles where id = v_uid for update;
  if not found then
    raise exception using errcode = 'EC404', message = '프로필을 찾을 수 없습니다';
  end if;
  if v_prof.trade_banned then
    raise exception using errcode = 'EC403',
      message = '거래소 이용이 제한된 계정입니다' || coalesce(' (' || v_prof.ban_reason || ')', '');
  end if;
  if v_prof.nickname is null then
    raise exception using errcode = 'EC409', message = '거래소 등록 전에 닉네임을 설정해 주세요';
  end if;

  -- [2026-12-28] 등록 기간(3일)이 지난 내 활성 매물은 먼저 expired 로 정리한다 (미수령 고용비는 보존)
  update public.hero_market_listings
     set status = 'expired'
   where seller_id = v_uid and status = 'active' and expires_at <= now();

  select * into v_listing from public.hero_market_listings
   where seller_id = v_uid and status = 'active'
   for update;
  if found then
    raise exception using errcode = 'EC409', message = '이미 등록된 메인 캐릭터 매물이 있습니다. 먼저 취소해 주세요';
  end if;

  v_fee := public._eclipse_list_fee(p_price);
  if v_prof.gold < v_fee then
    raise exception using errcode = 'EC402', message = '등록 수수료가 부족합니다 · 필요 ' || v_fee || ' G';
  end if;

  -- 스냅샷의 판매자 표기는 서버가 닉네임으로 덮어쓴다
  v_snapshot := jsonb_set(p_hero_snapshot, '{seller}', to_jsonb(v_prof.nickname), true);

  update public.profiles
     set gold = gold - v_fee, updated_at = now()
   where id = v_uid returning gold into v_balance;

  insert into public.hero_market_listings (seller_id, seller_nickname, hero_snapshot, price, fee, expires_at, hire_count, total_earned, unclaimed_gold)
  values (v_uid, v_prof.nickname, v_snapshot, p_price, v_fee, now() + c_duration, 0, 0, 0)
  returning * into v_listing;

  return jsonb_build_object(
    'ok', true, 'listing_id', v_listing.id, 'price', v_listing.price, 'fee', v_listing.fee,
    'payout', v_listing.price, 'seller_nickname', v_listing.seller_nickname,
    'status', v_listing.status, 'created_at', v_listing.created_at,
    'expires_at', v_listing.expires_at, 'duration_sec', 259200,
    'hire_count', v_listing.hire_count, 'total_earned', v_listing.total_earned,
    'hire_fee_total', v_listing.hire_fee_total, 'unclaimed_gold', v_listing.unclaimed_gold,
    'gold', v_balance, 'hero', v_listing.hero_snapshot
  );
end;
$$;

-- =====================================================================
-- 11. rpc_cancel_hero_listing — 본인 메인 캐릭터 매물 취소 (남은 기간 즉시 종료 · 수수료 환불 없음)
--    · [2026-12-28] active → cancelled 전환. 이미 누적된 unclaimed_gold 는 보존되며
--      rpc_claim_hero_hire_earnings 로 취소 후에도 수령할 수 있다.
-- =====================================================================
create or replace function public.rpc_cancel_hero_listing(p_listing_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid     uuid := auth.uid();
  v_listing hero_market_listings%rowtype;
begin
  if v_uid is null then
    raise exception using errcode = 'EC401', message = '로그인이 필요합니다';
  end if;
  if p_listing_id is null then
    raise exception using errcode = 'EC400', message = '취소할 매물을 선택해 주세요';
  end if;

  select * into v_listing from public.hero_market_listings where id = p_listing_id for update;
  if not found then
    raise exception using errcode = 'EC404', message = '매물을 찾을 수 없습니다';
  end if;
  if v_listing.seller_id <> v_uid then
    raise exception using errcode = 'EC403', message = '본인의 매물만 취소할 수 있습니다';
  end if;
  if v_listing.status <> 'active' then
    raise exception using errcode = 'EC409', message = '이미 판매되었거나 취소된 매물입니다';
  end if;

  -- 등록 수수료는 환불하지 않는다 (chaos-v3 cancelListing 과 동일). 남은 기간은 즉시 종료,
  -- 이미 누적된 미수령 고용비(unclaimed_gold)는 보존한다.
  update public.hero_market_listings
     set status = 'cancelled', cancelled_at = now()
   where id = v_listing.id returning * into v_listing;

  return jsonb_build_object(
    'ok', true, 'listing_id', v_listing.id, 'status', 'cancelled',
    'cancelled_at', v_listing.cancelled_at, 'unclaimed_gold', v_listing.unclaimed_gold,
    'hire_count', v_listing.hire_count, 'total_earned', v_listing.total_earned, 'hire_fee_total', v_listing.hire_fee_total,
    'hero', v_listing.hero_snapshot
  );
end;
$$;

-- =====================================================================
-- 12. rpc_buy_hero_listing — 메인 캐릭터 매물 구매 (단일 트랜잭션 · 데드락 방지 락 순서)
--    hero_market_listings FOR UPDATE → profiles(buyer, seller id 오름차순) FOR UPDATE
--    본인 매물 불가 · active 검증 · 골드 차감(구매자) · 가격 전액 입금(판매자, 수수료는 등록 시 납부)
-- =====================================================================
create or replace function public.rpc_buy_hero_listing(p_listing_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  c_max_gold constant bigint := 1000000000000000000;
  v_uid     uuid := auth.uid();
  v_listing hero_market_listings%rowtype;
  v_buyer   profiles%rowtype;
  v_seller  profiles%rowtype;
begin
  if v_uid is null then
    raise exception using errcode = 'EC401', message = '로그인이 필요합니다';
  end if;
  if p_listing_id is null then
    raise exception using errcode = 'EC400', message = '구매할 매물을 선택해 주세요';
  end if;

  -- 락 순서 1: hero_market_listings
  select * into v_listing from public.hero_market_listings where id = p_listing_id for update;
  if not found then
    raise exception using errcode = 'EC404', message = '매물을 찾을 수 없습니다';
  end if;
  if v_listing.status <> 'active' then
    raise exception using errcode = 'EC409', message = '이미 판매되었거나 취소된 매물입니다';
  end if;
  if v_listing.seller_id = v_uid then
    raise exception using errcode = 'EC409', message = '본인의 매물은 구매할 수 없습니다';
  end if;

  -- 락 순서 2: profiles — 항상 id 오름차순으로 잠가 교차 구매 데드락을 막는다
  if v_uid < v_listing.seller_id then
    select * into v_buyer  from public.profiles where id = v_uid for update;
    select * into v_seller from public.profiles where id = v_listing.seller_id for update;
  else
    select * into v_seller from public.profiles where id = v_listing.seller_id for update;
    select * into v_buyer  from public.profiles where id = v_uid for update;
  end if;
  if v_buyer.id is null then
    raise exception using errcode = 'EC404', message = '구매자 프로필을 찾을 수 없습니다';
  end if;
  if v_seller.id is null then
    raise exception using errcode = 'EC404', message = '판매자 프로필을 찾을 수 없습니다';
  end if;

  if v_buyer.trade_banned then
    raise exception using errcode = 'EC403',
      message = '거래소 이용이 제한된 계정입니다' || coalesce(' (' || v_buyer.ban_reason || ')', '');
  end if;
  if v_buyer.gold < v_listing.price then
    raise exception using errcode = 'EC402', message = '골드가 부족합니다';
  end if;

  update public.profiles
     set gold = gold - v_listing.price, updated_at = now()
   where id = v_uid returning * into v_buyer;

  update public.profiles
     set gold = least(c_max_gold, gold + v_listing.price), updated_at = now()
   where id = v_listing.seller_id returning * into v_seller;

  update public.hero_market_listings
     set status = 'sold', sold_at = now(), sold_to = v_uid
   where id = v_listing.id returning * into v_listing;

  return jsonb_build_object(
    'ok', true, 'listing_id', v_listing.id, 'price', v_listing.price,
    'gold', v_buyer.gold, 'seller_nickname', v_listing.seller_nickname,
    'sold_at', v_listing.sold_at, 'hero', v_listing.hero_snapshot
  );
end;
$$;

-- =====================================================================
-- 12-B. rpc_hire_hero_listing — 메인 캐릭터 고용 (v3 2026-12-28 개편 · 고용 1회 24시간 · 고용비 수령 수수료 10%)
--    · 활성(status='active') & expires_at > now() 검증 · 기간 지났으면 expired 처리 후 EC409
--    · 본인 매물 차단 · 1회당 등록가(price) 만큼 고용자 골드 차감 (100%)
--    · 매물은 active 그대로 유지(1회성 판매 없음) — 등록 기간(3일) 내 반복 고용
--    · 고용비 수령 수수료 10%: v_fee = floor(price * 0.10) (소각) · v_net = price - v_fee (실수령 90%)
--      - hire_count += 1 · total_earned += price (총 고용비) · hire_fee_total += v_fee · unclaimed_gold += v_net
--    · 고용 사용 기간: 24시간 — hero_hires.expires_at = now() + interval '24 hours' (매물 등록 만료와 별개)
--    · hero_hires 원장 1행 삽입 (고용자/원본 주인/가격/수수료 hire_fee/실수령 owner_net/스냅샷/만료시각)
--    · 락 순서: hero_market_listings FOR UPDATE → profiles(hirer, owner id 오름차순) FOR UPDATE
-- =====================================================================
create or replace function public.rpc_hire_hero_listing(p_listing_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid     uuid := auth.uid();
  v_listing hero_market_listings%rowtype;
  v_hirer   profiles%rowtype;
  v_owner   profiles%rowtype;
  v_hire    hero_hires%rowtype;
  v_fee     bigint;
  v_net     bigint;
  v_now     timestamptz := now();
begin
  if v_uid is null then
    raise exception using errcode = 'EC401', message = '로그인이 필요합니다';
  end if;
  if p_listing_id is null then
    raise exception using errcode = 'EC400', message = '고용할 매물을 선택해 주세요';
  end if;

  -- 락 순서 1: hero_market_listings
  select * into v_listing from public.hero_market_listings where id = p_listing_id for update;
  if not found then
    raise exception using errcode = 'EC404', message = '매물을 찾을 수 없습니다';
  end if;
  if v_listing.status = 'active' and v_listing.expires_at <= now() then
    update public.hero_market_listings set status = 'expired' where id = v_listing.id;
    raise exception using errcode = 'EC409', message = '등록 기간이 만료된 매물입니다';
  end if;
  if v_listing.status <> 'active' then
    raise exception using errcode = 'EC409', message = '기간이 만료되었거나 취소된 매물입니다';
  end if;
  if v_listing.expires_at <= now() then
    raise exception using errcode = 'EC409', message = '등록 기간이 만료된 매물입니다';
  end if;
  if v_listing.seller_id = v_uid then
    raise exception using errcode = 'EC409', message = '본인의 매물은 고용할 수 없습니다';
  end if;

  -- 락 순서 2: profiles — 항상 id 오름차순으로 잠근다
  if v_uid < v_listing.seller_id then
    select * into v_hirer from public.profiles where id = v_uid for update;
    select * into v_owner from public.profiles where id = v_listing.seller_id for update;
  else
    select * into v_owner from public.profiles where id = v_listing.seller_id for update;
    select * into v_hirer from public.profiles where id = v_uid for update;
  end if;
  if v_hirer.id is null then
    raise exception using errcode = 'EC404', message = '고용자 프로필을 찾을 수 없습니다';
  end if;
  if v_owner.id is null then
    raise exception using errcode = 'EC404', message = '판매자 프로필을 찾을 수 없습니다';
  end if;
  if v_hirer.trade_banned then
    raise exception using errcode = 'EC403',
      message = '거래소 이용이 제한된 계정입니다' || coalesce(' (' || v_hirer.ban_reason || ')', '');
  end if;
  if v_hirer.gold < v_listing.price then
    raise exception using errcode = 'EC402', message = '골드가 부족합니다';
  end if;

  update public.profiles
     set gold = gold - v_listing.price, updated_at = now()
   where id = v_uid returning * into v_hirer;

  -- 고용비 수령 수수료 10%: floor(price * 0.10) 소각 · 실수령 90%만 unclaimed_gold 에 적립
  v_fee := floor(v_listing.price * 0.10)::bigint;
  v_net := v_listing.price - v_fee;

  -- 매물은 active 유지 — 고용 횟수/총 고용비/누적 수수료/미수령 실수령액만 증가한다
  update public.hero_market_listings
     set hire_count = hire_count + 1,
         total_earned = total_earned + v_listing.price,
         hire_fee_total = hire_fee_total + v_fee,
         unclaimed_gold = unclaimed_gold + v_net
   where id = v_listing.id returning * into v_listing;

  -- 고용 사용 기간 24시간 (매물 등록 기간 3일과 별개)
  insert into public.hero_hires (listing_id, hirer_id, owner_id, price, hire_fee, owner_net, hero_snapshot, hired_at, expires_at)
  values (v_listing.id, v_uid, v_listing.seller_id, v_listing.price, v_fee, v_net, v_listing.hero_snapshot, v_now, v_now + interval '24 hours')
  returning * into v_hire;

  return jsonb_build_object(
    'ok', true, 'listing_id', v_listing.id, 'hire_id', v_hire.id, 'price', v_listing.price,
    'hire_fee', v_fee, 'owner_net', v_net, 'hire_duration_sec', 86400,
    'gold', v_hirer.gold, 'seller_nickname', v_listing.seller_nickname,
    'status', v_listing.status, 'expires_at', v_listing.expires_at,
    'hire_expires_at', v_hire.expires_at,
    'hire_count', v_listing.hire_count, 'total_earned', v_listing.total_earned,
    'hire_fee_total', v_listing.hire_fee_total, 'unclaimed_gold', v_listing.unclaimed_gold,
    'hired_at', v_hire.hired_at, 'hero', v_listing.hero_snapshot
  );
end;
$$;

-- =====================================================================
-- 12-C. rpc_claim_hero_hire_earnings — [내 매물] 고용비 수령 (2026-12-28 · 수수료 10% 반영)
--    · 본인 매물의 unclaimed_gold(이미 수수료 10% 차감된 실수령 90%) 전액을 원자적으로 profiles.gold 로 입금 (FOR UPDATE 락)
--    · 만료(expired)·취소(cancelled) 후에도 unclaimed_gold > 0 이면 수령 가능
--    · unclaimed_gold = 0 으로 되돌리므로 중복 수령·리플레이 0
--    · 고용 시점에 10% 수수료를 이미 차감해 적립했므로 수령 시 추가 수수료 없음 (등록 수수료 5% 는 등록 시 선납)
-- =====================================================================
create or replace function public.rpc_claim_hero_hire_earnings(p_listing_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  c_max_gold constant bigint := 1000000000000000000;
  v_uid     uuid := auth.uid();
  v_listing hero_market_listings%rowtype;
  v_claim   bigint;
  v_balance bigint;
begin
  if v_uid is null then
    raise exception using errcode = 'EC401', message = '로그인이 필요합니다';
  end if;
  if p_listing_id is null then
    raise exception using errcode = 'EC400', message = '수령할 매물을 선택해 주세요';
  end if;

  select * into v_listing from public.hero_market_listings where id = p_listing_id for update;
  if not found then
    raise exception using errcode = 'EC404', message = '매물을 찾을 수 없습니다';
  end if;
  if v_listing.seller_id <> v_uid then
    raise exception using errcode = 'EC403', message = '본인의 매물만 고용비를 수령할 수 있습니다';
  end if;
  if v_listing.unclaimed_gold <= 0 then
    raise exception using errcode = 'EC409', message = '수령할 고용비가 없습니다';
  end if;

  v_claim := v_listing.unclaimed_gold;

  update public.hero_market_listings
     set unclaimed_gold = 0
   where id = p_listing_id
  returning * into v_listing;

  select gold into v_balance from public.profiles where id = v_uid for update;
  update public.profiles
     set gold = least(c_max_gold, gold + v_claim), updated_at = now()
   where id = v_uid returning gold into v_balance;

  return jsonb_build_object(
    'ok', true, 'listing_id', v_listing.id, 'claimed', v_claim, 'gold', v_balance,
    'hire_count', v_listing.hire_count, 'total_earned', v_listing.total_earned,
    'hire_fee_total', v_listing.hire_fee_total,
    'unclaimed_gold', v_listing.unclaimed_gold, 'status', v_listing.status
  );
end;
$$;

-- =====================================================================
-- 13. 실행 권한 — 기본(PUBLIC) 회수 후 최소 부여
-- =====================================================================
revoke all on function public.rpc_set_nickname(text)                       from public, anon, authenticated;
revoke all on function public.rpc_start_battle(integer)                    from public, anon, authenticated;
revoke all on function public.rpc_claim_stage_reward(uuid, boolean, bigint) from public, anon, authenticated;
revoke all on function public.rpc_enhance_item(uuid)                        from public, anon, authenticated;
revoke all on function public.rpc_list_item(uuid, bigint)                  from public, anon, authenticated;
revoke all on function public.rpc_buy_listing(uuid)                        from public, anon, authenticated;
revoke all on function public.rpc_cancel_listing(uuid)                     from public, anon, authenticated;
revoke all on function public.rpc_set_item_equipped(uuid, boolean)         from public, anon, authenticated;
revoke all on function public.rpc_grant_ad_reward(uuid, text, text)        from public, anon, authenticated;
revoke all on function public.rpc_list_main_hero(jsonb, bigint)            from public, anon, authenticated;
revoke all on function public.rpc_cancel_hero_listing(uuid)                from public, anon, authenticated;
revoke all on function public.rpc_buy_hero_listing(uuid)                   from public, anon, authenticated;
revoke all on function public.rpc_hire_hero_listing(uuid)                  from public, anon, authenticated;
revoke all on function public.rpc_claim_hero_hire_earnings(uuid)           from public, anon, authenticated;

grant execute on function public.rpc_set_nickname(text)                       to authenticated;
grant execute on function public.rpc_start_battle(integer)                    to authenticated;
grant execute on function public.rpc_claim_stage_reward(uuid, boolean, bigint) to authenticated;
grant execute on function public.rpc_enhance_item(uuid)                        to authenticated;
grant execute on function public.rpc_list_item(uuid, bigint)                  to authenticated;
grant execute on function public.rpc_buy_listing(uuid)                        to authenticated;
grant execute on function public.rpc_cancel_listing(uuid)                     to authenticated;
grant execute on function public.rpc_set_item_equipped(uuid, boolean)         to authenticated;
grant execute on function public.rpc_list_main_hero(jsonb, bigint)            to authenticated;
grant execute on function public.rpc_cancel_hero_listing(uuid)                to authenticated;
grant execute on function public.rpc_buy_hero_listing(uuid)                   to authenticated;
grant execute on function public.rpc_hire_hero_listing(uuid)                  to authenticated;
grant execute on function public.rpc_claim_hero_hire_earnings(uuid)           to authenticated;

-- 광고 보상 지급은 Edge Function(service_role) 전용
grant execute on function public.rpc_grant_ad_reward(uuid, text, text)        to service_role;
