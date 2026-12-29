-- =====================================================================
--  에클립스 크로니클 (Eclipse Chronicle) — 005_armor_identity.sql   (2026-12-29)
--  방어구·악세 부위별 정체성 개편 서버 동기화 (001 · 002 · 003 · 004 실행 후 1회 실행)
-- ---------------------------------------------------------------------
--  chaos-v3/js/data.js 의 ITEM_BASE / TIER_POOLS / 상수와 1:1 동기화:
--    · 반지 특화 3종 추가 — 질풍의 반지(공속) · 생명의 반지(생명력) · 철벽의 반지(피감)
--      → item_pool 의 ring base_keys 를 티어별로 갱신 (1티어 2종 · 2티어 2종 · 3티어 3종)
--    · 갑옷 피해 감소(dmgReduce) · 투구 마법 방어력(mdef) · 방패 HP 3배 · 부츠 공속% 는
--      아이템 '기본 능력치'라서 items 테이블 스키마 변경은 없다 (stats jsonb 는 랜덤 옵션·강화 등만 저장).
--    · 갑옷 +15강 각성 추가 피감 +10% · 합산 피해 감소 상한 75% · 몬스터 표시 레벨 밴드
--      (노멀 1~45 · 하드 46~75 · 지옥 76~120) 는 game_constants 에 기록한다.
--  ※ 몬스터 표시 레벨은 표시 전용이다 — stage_config.lvl / rec_lvl / rec_cp / xp / gold / drops / hell_drops 는
--    일절 바꾸지 않는다 (클라이언트 stageDisplayLvl(stageIdx, diff) 만 읽는다).
--  · 멱등: 반복 실행해도 같은 결과 (update + on conflict do update).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. item_pool — 특화 반지 3종을 티어별 풀에 반영 (TIER_POOLS[tier].ring)
-- ---------------------------------------------------------------------
update public.item_pool
   set base_keys = array['은반지','질풍의 반지']::text[]
 where tier = 1 and slot = 'ring';

update public.item_pool
   set base_keys = array['인장 반지','생명의 반지']::text[]
 where tier = 2 and slot = 'ring';

update public.item_pool
   set base_keys = array['룬 반지','흑요석 반지','철벽의 반지']::text[]
 where tier = 3 and slot = 'ring';

-- ---------------------------------------------------------------------
-- 2. game_constants — 방어구·악세 정체성 상수 (data.js 와 동일 값)
-- ---------------------------------------------------------------------
insert into public.game_constants (key, value) values
  ('armor_awaken_enh', '15'),               -- 갑옷 +15강 각성 기준
  ('armor_awaken_dmg_reduce', '10'),        -- +15강 달성 시 추가 피해 감소 +10%
  ('dmg_reduce_cap', '75'),                 -- 피해 감소 합산 상한 (%)
  ('display_lvl_bands', '[{"from":1,"to":45,"exp":0.9},{"from":46,"to":75,"exp":0.95},{"from":76,"to":120,"exp":0.95}]'),
  ('armor_dmg_reduce_base', '0.1')          -- 일반 1티어 사슬 흉갑 +0 피감 0.1% (표시·검증용)
on conflict (key) do update set value = excluded.value;

-- ---------------------------------------------------------------------
-- 3. 검증 참고 (읽기 전용 확인)
--   select tier, slot, base_keys from public.item_pool where slot = 'ring' order by tier;
--     → 1 | {은반지,질풍의 반지} · 2 | {인장 반지,생명의 반지} · 3 | {룬 반지,흑요석 반지,철벽의 반지}
--   select key, value from public.game_constants where key in
--     ('armor_awaken_enh','armor_awaken_dmg_reduce','dmg_reduce_cap','display_lvl_bands');
--     → 15 · 10 · 75 · [{"from":1,"to":45,"exp":0.9},{"from":46,"to":75,"exp":0.95},{"from":76,"to":120,"exp":0.95}]
-- ---------------------------------------------------------------------
