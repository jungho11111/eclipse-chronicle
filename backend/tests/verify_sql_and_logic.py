#!/usr/bin/env python3
# =====================================================================
#  tests/verify_sql_and_logic.py — 전체 검증 오케스트레이터
# ---------------------------------------------------------------------
#   1) SQL 정적 검증  : pglast(실제 PostgreSQL 파서)로 001·002·003·004 문법 파싱 +
#                       RLS/권한/제약/FOR UPDATE/ SECURITY DEFINER 패턴 점검
#   2) SQL 실행 검증  : PGlite(PostgreSQL 19 WASM)에서 001·002·003·004 를 실제 실행하고
#                       tests/pglite_scenarios.ts (54 시나리오) 를 통과하는지 확인
#   3) Edge Function  : deno check + tests/admob_ssv_test.ts (17 테스트) + session-guard (tests/session_guard_test.ts 14 테스트)
#   4) client/backend.js : Playwright Chromium 에서 tests/backend_browser_test.py (16 테스트)
#
#  실행:  python3 tests/verify_sql_and_logic.py
#  (실서버·실 AdMob·실 구글 로그인에는 연결하지 않는다 — 그 부분은 [미검증] 으로 보고)
# =====================================================================
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MIG1 = ROOT / "supabase" / "migrations" / "001_eclipse_schema.sql"
MIG2 = ROOT / "supabase" / "migrations" / "002_eclipse_rpcs.sql"
MIG3 = ROOT / "supabase" / "migrations" / "003_pvp_tower.sql"
MIG4 = ROOT / "supabase" / "migrations" / "004_mail.sql"
MIG5 = ROOT / "supabase" / "migrations" / "005_armor_identity.sql"
MIG6 = ROOT / "supabase" / "migrations" / "006_single_session.sql"
MIG7 = ROOT / "supabase" / "migrations" / "007_ip_limit.sql"
MIG8 = ROOT / "supabase" / "migrations" / "008_chat.sql"

DENO_CANDIDATES = [
    os.environ.get("DENO_BIN"),
    shutil.which("deno"),
    "/workspace/.local/deno/deno",
    str(Path.home() / ".deno" / "bin" / "deno"),
]
PGLITE_DEFAULT = "/workspace/.local/pglite/dist/index.js"
PWLIB_CANDIDATES = [
    "/workspace/tmp/pwlibs/usr/lib/x86_64-linux-gnu",
    "/usr/lib/x86_64-linux-gnu",
]

results = []  # (suite, ok, detail)


def find_deno():
    for c in DENO_CANDIDATES:
        if c and Path(c).exists():
            return c
    return None


def run(cmd, env=None, timeout=600, cwd=None):
    full_env = os.environ.copy()
    if env:
        full_env.update(env)
    p = subprocess.run(cmd, cwd=str(cwd or ROOT), env=full_env, capture_output=True, text=True, timeout=timeout)
    return p.returncode, p.stdout, p.stderr


def tail(text, n=40):
    lines = [l for l in text.strip().splitlines() if l.strip()]
    return "\n".join(lines[-n:])


# ---------------------------------------------------------------------
# 1) SQL 정적 검증 (pglast = real PostgreSQL parser)
# ---------------------------------------------------------------------
def check_sql_static():
    print("\n[1/5] SQL 정적 검증 (pglast PostgreSQL 파서)")
    sql1 = MIG1.read_text(encoding="utf-8")
    sql2 = MIG2.read_text(encoding="utf-8")
    sql3 = MIG3.read_text(encoding="utf-8")
    sql4 = MIG4.read_text(encoding="utf-8")
    sql5 = MIG5.read_text(encoding="utf-8")
    sql6 = MIG6.read_text(encoding="utf-8")
    sql7 = MIG7.read_text(encoding="utf-8")
    sql8 = MIG8.read_text(encoding="utf-8")
    ok = True
    details = []

    try:
        import pglast  # type: ignore
    except Exception:  # noqa: BLE001
        print("  ! pglast 미설치 — `pip install --user pglast` 후 다시 실행하면 실제 문법 파싱을 합니다.")
        results.append(("SQL 정적(문법 파싱)", None, "pglast 미설치로 건너뜀"))
        pglast = None

    if pglast is not None:
        for name, sql in (("001_eclipse_schema.sql", sql1), ("002_eclipse_rpcs.sql", sql2), ("003_pvp_tower.sql", sql3), ("004_mail.sql", sql4), ("005_armor_identity.sql", sql5), ("006_single_session.sql", sql6), ("007_ip_limit.sql", sql7), ("008_chat.sql", sql8)):
            try:
                stmts = pglast.parse_sql(sql)
                print(f"  \u2714 {name}: PostgreSQL 파서 통과 ({len(stmts)} statements)")
                details.append(f"{name} {len(stmts)} stmts")
            except Exception as e:  # noqa: BLE001
                ok = False
                print(f"  \u2718 {name}: 파싱 실패 — {e}")
        results.append(("SQL 문법 파싱(pglast)", ok, ", ".join(details)))

    # ---- 패턴/보안 규칙 점검 (텍스트 기반) ----
    rules = []
    tables = ["profiles", "items", "market_listings", "hero_market_listings", "hero_hires", "ad_rewards", "cheat_flags", "battle_sessions", "stage_config", "item_pool", "game_constants"]
    for t in tables:
        rules.append((f"RLS enable: {t}", re.search(rf"alter table public\.{t}\s+enable row level security", sql1) is not None))
    rules.append(("RLS 정책 없음: cheat_flags", re.search(r"create policy[^;]*on public\.cheat_flags", sql1) is None))
    rules.append(("RLS 정책 없음: item_pool", re.search(r"create policy[^;]*on public\.item_pool", sql1) is None))
    rules.append(("authenticated 에 INSERT/UPDATE/DELETE 권한 부여 없음",
                  re.search(r"grant\s+(insert|update|delete|all)[^;]*to\s+(authenticated|anon)", sql1 + sql2 + sql3 + sql4, re.I) is None))
    rules.append(("anon 에게 테이블/함수 GRANT 없음",
                  re.search(r"grant\s+[^;]*to\s+anon\b", sql1 + sql2 + sql3 + sql4, re.I) is None))
    rules.append(("profiles.nickname 정규식 제약(2~10자)",
                  "nickname ~ '^[가-힣A-Za-z0-9]{2,10}$'" in sql1 or "nickname ~ '^[가-힣A-Za-z0-9]{2,10}$'" in sql1))
    rules.append(("profiles.nickname UNIQUE", re.search(r"nickname\s+text unique", sql1) is not None))
    rules.append(("market_listings.item_id UNIQUE", re.search(r"item_id\s+uuid not null unique", sql1) is not None))
    rules.append(("market_listings.price 100~99,999,999 CHECK", re.search(r"price\s+bigint not null check \(price >= 100 and price <= 99999999\)", sql1) is not None))
    rules.append(("market_listings.status IN (active/sold/cancelled)", "status in ('active','sold','cancelled')" in sql1))
    rules.append(("hero_market_listings 테이블 + price 100~99,999,999 CHECK",
                  "create table if not exists public.hero_market_listings" in sql1 and sql1.count("price >= 100 and price <= 99999999") >= 2))
    rules.append(("hero_market_listings.fee = max(50, round(price*5%)) CHECK",
                  "fee = greatest(50::bigint, floor(price * 0.05 + 0.5)::bigint)" in sql1))
    rules.append(("hero_market_listings 판매자당 활성 매물 1개 (partial unique index)",
                  "hero_market_listings_one_active_idx" in sql1 and "where status = 'active'" in sql1))
    rules.append(("hero_market_listings [2026-12-28] expires_at 3일 default + hire_count/total_earned/hire_fee_total/unclaimed_gold",
                  "expires_at      timestamptz not null default (now() + interval '3 days')" in sql1
                  and "hire_count      integer not null default 0" in sql1
                  and "total_earned    bigint not null default 0" in sql1
                  and "hire_fee_total  bigint not null default 0" in sql1
                  and "unclaimed_gold  bigint not null default 0" in sql1))
    rules.append(("[2026-12-28] 수수료·시간 상수: ex_hire_fee_rate 0.10 · ex_gear_sale_fee_rate 0.10 · ex_hero_hire_duration_sec 86400",
                  "('ex_hire_fee_rate', '0.10')" in sql1 and "('ex_gear_sale_fee_rate', '0.10')" in sql1
                  and "('ex_hero_hire_duration_sec', '86400')" in sql1 and "('ex_hero_duration_sec', '259200')" in sql1))
    rules.append(("[2026-12-28] market_listings.sale_fee/seller_payout · hero_hires.hire_fee/owner_net 컬럼",
                  "sale_fee        bigint not null default 0" in sql1 and "seller_payout   bigint not null default 0" in sql1
                  and "hire_fee      bigint not null default 0" in sql1 and "owner_net     bigint not null default 0" in sql1))
    rules.append(("hero_market_listings status 에 expired 추가 (active/expired/cancelled/sold)",
                  "status in ('active','expired','cancelled','sold')" in sql1))
    rules.append(("hero_hires 원장 테이블 + listing/hirer/owner/price/snapshot/hired_at/expires_at",
                  "create table if not exists public.hero_hires" in sql1
                  and "hire_count" not in sql1[sql1.index("create table if not exists public.hero_hires"):sql1.index("hero_hires_listing_idx")]
                  and all(c in sql1[sql1.index("create table if not exists public.hero_hires"):sql1.index("hero_hires_listing_idx")] for c in ("listing_id", "hirer_id", "owner_id", "price", "hero_snapshot", "hired_at", "expires_at"))))
    rules.append(("hero_hires RLS(고용자 본인 또는 원본 주인만) + authenticated SELECT 만",
                  re.search(r"create policy hero_hires_select_own on public\.hero_hires[\s\S]{0,120}hirer_id = auth\.uid\(\) or owner_id = auth\.uid\(\)", sql1) is not None
                  and "grant select on table public.profiles, public.items, public.market_listings,\n                       public.hero_market_listings, public.hero_hires," in sql1))
    rules.append(("game_constants ex_hero_duration_sec = 259200 (3일)",
                  "('ex_hero_duration_sec', '259200')" in sql1))
    rules.append(("hero_market_listings RLS 정책(활성 누구나 · 비활성 판매자만)",
                  re.search(r"create policy hero_market_listings_select_visible on public\.hero_market_listings[\s\S]{0,160}status = 'active' or seller_id = auth\.uid\(\)", sql1) is not None))
    rules.append(("_eclipse_list_fee = greatest(50, floor(price*0.05+0.5))",
                  re.search(r"function public\._eclipse_list_fee\(p_price bigint\)[\s\S]{0,200}greatest\(50::bigint, floor\(p_price \* 0\.05 \+ 0\.5\)::bigint\)", sql1) is not None))
    rules.append(("ad_rewards.tx_id UNIQUE", re.search(r"tx_id\s+text not null unique", sql1) is not None))
    rules.append(("battle_sessions nonce uuid PK", re.search(r"battle_sessions[\s\S]{0,200}id\s+uuid primary key default gen_random_uuid\(\)", sql1) is not None))
    rules.append(("battle_sessions 진행 중 세션 1개 (partial unique index)", "battle_sessions_one_open_idx" in sql1))

    rpc_names = ["rpc_set_nickname", "rpc_start_battle", "rpc_claim_stage_reward", "rpc_enhance_item",
                 "rpc_list_item", "rpc_buy_listing", "rpc_cancel_listing", "rpc_set_item_equipped",
                 "rpc_list_main_hero", "rpc_cancel_hero_listing", "rpc_buy_hero_listing", "rpc_grant_ad_reward",
                 "rpc_hire_hero_listing", "rpc_claim_hero_hire_earnings"]
    for fn in rpc_names:
        m = re.search(rf"create or replace function public\.{fn}\b([\s\S]*?)\bas \$\$", sql2)
        body_head = m.group(1) if m else ""
        rules.append((f"{fn}: SECURITY DEFINER + search_path", ("security definer" in body_head) and ("set search_path = public, pg_temp" in body_head)))
    rules.append(("rpc_grant_ad_reward: authenticated 실행 권한 회수 + service_role 만 허용",
                  re.search(r"revoke all on function public\.rpc_grant_ad_reward\(uuid, text, text\)\s+from public, anon, authenticated", sql2) is not None
                  and re.search(r"grant execute on function public\.rpc_grant_ad_reward\(uuid, text, text\)\s+to service_role", sql2) is not None))
    for fn in rpc_names:
        if fn == "rpc_grant_ad_reward": continue
        rules.append((f"{fn}: authenticated 실행 허용", re.search(rf"grant execute on function public\.{fn}\([^)]*\)\s+to authenticated", sql2) is not None))
    buy_body = sql2[sql2.index("create or replace function public.rpc_buy_listing"):]
    buy_body = buy_body[:buy_body.index("create or replace function public.rpc_cancel_listing")]
    rules.append(("rpc_buy_listing: FOR UPDATE 순서(listing→item→profiles) + id 오름차순 락",
                  buy_body.index("from public.market_listings where id = p_listing_id for update") <
                  buy_body.index("from public.items where id = v_listing.item_id for update") <
                  buy_body.index("from public.profiles where id = v_uid for update")
                  and "if v_uid < v_listing.seller_id then" in buy_body))
    rules.append(("rpc_claim_stage_reward: FOR UPDATE 세션·프로필 + 치트 플래그 4종",
                  sql2.count("for update") >= 6 and all(k in sql2 for k in ("SPEED_HACK", "STAGE_LOCKED", "DUPLICATE_CLAIM", "SESSION_HIJACK", "LOW_CP_CLEAR", "ABNORMAL_CP"))))
    rules.append(("rpc_enhance_item: 서버 확률(random) + FOR UPDATE + 실패 3분기(유지 0.70/하락 0.20/파괴 0.10)",
                  "if random() < v_rate::double precision then" in sql2 and "v_fail < 0.70" in sql2 and "v_fail < 0.90" in sql2
                  and "from public.items where id = p_item_id for update" in sql2 and "outcome', 'down'" in sql2 and "outcome', 'destroy'" in sql2))
    rules.append(("[2026-12-28] 파괴방지석 완전 삭제: p_use_protect·stones 컬럼·boss_stone_drop 제거 · rpc_enhance_item(uuid) 단일 인자",
                  "p_use_protect" not in sql2 and "v_protect" not in sql2
                  and "stones         integer" not in sql1 and "boss_stone_drop" not in sql1
                  and "function public.rpc_enhance_item(\n  p_item_id uuid\n)" in sql2
                  and "grant execute on function public.rpc_enhance_item(uuid)" in sql2))
    rules.append(("[2026-12-28] 강화 실패 3분기 상수: enh_fail_keep 0.70 · enh_fail_down 0.20 · enh_fail_destroy 0.10",
                  "('enh_fail_keep', '0.70')" in sql1 and "('enh_fail_down', '0.20')" in sql1 and "('enh_fail_destroy', '0.10')" in sql1))
    rules.append(("[2026-12-28] 3스킬 상수: skill2_unlock_lvl 15 · skill2_cd_turns 3 · skill3_unlock_lvl 30 · skill3_cd_turns 5",
                  "('skill2_unlock_lvl', '15')" in sql1 and "('skill2_cd_turns', '3')" in sql1
                  and "('skill3_unlock_lvl', '30')" in sql1 and "('skill3_cd_turns', '5')" in sql1))
    rules.append(("[2026-12-28] 베이스 티어 분리 + 지옥 곡선: stage_config.hell_drops · item_pool(tier 1..3) · item_tiers · hell_drop_curve · max_level 100",
                  "hell_drops numeric[]" in sql1 and "create table if not exists public.item_pool (\n  tier" in sql1
                  and "insert into public.item_pool (tier, slot, base_keys)" in sql1
                  and "('item_tiers'," in sql1 and "('hell_drop_curve'," in sql1 and "('max_level', '100')" in sql1
                  and "level between 1 and 100" in sql1
                  and "hell_drops" in sql1[sql1.index("create or replace function public._eclipse_roll_grade"):sql1.index("create or replace function public._eclipse_roll_item")]
                  and "item_pool where tier =" in sql1
                  and "while v_level < 100" in sql2))
    rules.append(("rpc_claim_stage_reward: 1회성 claimed=true + 첫 클리어 ×2 + 가방 30칸",
                  "set claimed = true" in sql2 and "case when v_first then 2 else 1 end" in sql2 and "c_bag_max  constant int    := 30" in sql2))
    rules.append(("[2026-12-29] 가방 골드 확장 상수: bag_base 30 · bag_step 10 · bag_cap 300 · bag_expand_base 10000 · bag_expand_mult 2 (회차마다 2배) + profiles.bag_expansions(0..27)",
                  "('bag_base', '30')" in sql1 and "('bag_step', '10')" in sql1 and "('bag_cap', '300')" in sql1
                  and "('bag_expand_base', '10000')" in sql1 and "('bag_expand_mult', '2')" in sql1
                  and "bag_expansions smallint not null default 0 check (bag_expansions between 0 and 27)" in sql1))
    rules.append(("rpc_grant_ad_reward: KST 날짜 + 일일 상한 5/5/1",
                  "at time zone 'Asia/Seoul'" in sql2 and "when 'gold' then 5 when 'gear' then 5 else 1" in sql2))
    rules.append(("거래 등록 수수료 5% · 최소 50 G (_eclipse_list_fee 사용 · 등록 시 선납)",
                  "v_fee := public._eclipse_list_fee(p_price)" in sql2 and "_eclipse_list_fee" in sql2))
    rules.append(("[2026-12-28] 장비 판매 수수료 10% — floor(price*0.10) · 판매자 실수령 90% · sale_fee/seller_payout 기록",
                  (lambda b: "v_sale_fee := floor(v_listing.price * 0.10)::bigint" in b and "v_payout := v_listing.price - v_sale_fee" in b
                             and "gold + v_payout" in b and "sale_fee = v_sale_fee, seller_payout = v_payout" in b
                             and "'sale_fee', v_sale_fee, 'seller_payout', v_payout" in b)(buy_body)))
    rules.append(("[2026-12-28] rpc_grant_ad_reward 골드 공식: greatest(15000, level*5500 + best_stage*2000)",
                  "greatest(15000::bigint, v_prof.level::bigint * 5500 + greatest(v_prof.best_stage, 0)::bigint * 2000)" in sql2))
    rules.append(("rpc_list_item: 영웅 등급 이상(grade >= 3)만 등록 — HERO_GRADE_REQUIRED",
                  "if v_item.grade < 3 then" in sql2 and "_eclipse_error('HERO_GRADE_REQUIRED'" in sql2))
    rules.append(("rpc_list_item: 가격 100~99,999,999 정수 범위 검증",
                  "p_price < 100 or p_price > 99999999" in sql2))
    rules.append(("rpc_list_main_hero: MAIN_HERO_ONLY 로 고용 NPC 차단 + 메인 캐릭터 표식 검증",
                  "_eclipse_error('MAIN_HERO_ONLY'" in sql2 and "'npc','trade','hired','mercenary'" in sql2 and "v_origin = 'main'" in sql2))
    rules.append(("rpc_list_main_hero: 가격 100~99,999,999 · 등록 수수료 즉시 차감 · 활성 1개 · trade_banned 차단",
                  "p_price < c_min_price or p_price > c_max_price" in sql2 and "set gold = gold - v_fee" in sql2 and "이미 등록된 메인 캐릭터 매물" in sql2 and "v_prof.trade_banned" in sql2))
    rules.append(("rpc_buy_hero_listing: FOR UPDATE 순서(hero_market_listings→profiles) + id 오름차순 락",
                  (lambda h: h.index("from public.hero_market_listings where id = p_listing_id for update") <
                  h.index("from public.profiles where id = v_uid for update") and
                  "if v_uid < v_listing.seller_id then" in h)(
                      sql2[sql2.index("create or replace function public.rpc_buy_hero_listing"):sql2.index("13. 실행 권한")])))
    rules.append(("rpc_cancel_hero_listing: 본인만 취소(EC403) · active 검증(EC409)",
                  re.search(r"rpc_cancel_hero_listing[\s\S]*?v_listing\.seller_id <> v_uid[\s\S]*?status <> 'active'", sql2) is not None))
    rules.append(("rpc_set_nickname: hero_market_listings 활성 매물 닉네임 동기화",
                  "update public.hero_market_listings" in sql2 and "seller_nickname = v_nick" in sql2))
    rules.append(("rpc_list_main_hero: 3일 expires_at 설정 + 만료 기존 매물 expired 정리 먼저",
                  re.search(r"rpc_list_main_hero[\s\S]*?set status = 'expired'[\s\S]*?status = 'active' and expires_at <= now\(\)", sql2[:sql2.index("rpc_cancel_hero_listing")]) is not None
                  and "interval '3 days'" in sql2 and "'duration_sec', 259200" in sql2))
    rules.append(("rpc_cancel_hero_listing: cancelled 전환 시 unclaimed_gold 보존",
                  re.search(r"rpc_cancel_hero_listing[\s\S]*?set status = 'cancelled', cancelled_at = now\(\)[\s\S]*?'unclaimed_gold', v_listing\.unclaimed_gold", sql2[:sql2.index("rpc_buy_hero_listing")]) is not None))
    rules.append(("rpc_hire_hero_listing: active + expires_at > now 검증 · 본인 차단 · 매물 active 유지 · 10% 수수료/실수령 90% 누적 · 24시간 고용 · hero_hires 삽입",
                  (lambda h: "status = 'expired'" in h and "본인의 매물은 고용할 수 없습니다" in h
                             and "set hire_count = hire_count + 1" in h and "unclaimed_gold = unclaimed_gold + v_net" in h
                             and "v_fee := floor(v_listing.price * 0.10)::bigint" in h and "v_net := v_listing.price - v_fee" in h
                             and "hire_fee_total = hire_fee_total + v_fee" in h
                             and "interval '24 hours'" in h and "'hire_fee', v_fee, 'owner_net', v_net" in h and "'hire_duration_sec', 86400" in h
                             and "insert into public.hero_hires" in h and "status <> 'active'" in h
                             and "for update" in h)(
                      sql2[sql2.index("create or replace function public.rpc_hire_hero_listing"):sql2.index("create or replace function public.rpc_claim_hero_hire_earnings")])))
    rules.append(("rpc_claim_hero_hire_earnings: 본인만 · FOR UPDATE · unclaimed_gold=0 · profiles.gold 입금(실수령 90% 적립분) · 중복 수령 차단",
                  (lambda h: "v_listing.seller_id <> v_uid" in h and "set unclaimed_gold = 0" in h
                             and "gold = least(c_max_gold, gold + v_claim)" in h
                             and "from public.hero_market_listings where id = p_listing_id for update" in h
                             and "from public.profiles where id = v_uid for update" in h
                             and "'수령할 고용비가 없습니다'" in h)(
                      sql2[sql2.index("create or replace function public.rpc_claim_hero_hire_earnings"):sql2.index("13. 실행 권한")])))
    rules.append(("피해 방지: 클라이언트 RPC 오류는 RAISE, 치트 기록 후 거절은 jsonb 반환(_eclipse_error)",
                  "_eclipse_error(" in sql2 and "return public._eclipse_error('EC422'" in sql2))

    # ---- [2026-12-29] 003_pvp_tower.sql — 결투장 · 무한의 탑 · 쫄따구 · 광폭화 ----
    for t in ("pvp_rankings", "pvp_matches", "tower_progress"):
        rules.append((f"[003] create table: {t}", re.search(rf"create table if not exists public\.{t}", sql3) is not None))
        rules.append((f"[003] RLS enable: {t}", re.search(rf"alter table public\.{t}\s+enable row level security", sql3) is not None))
        rules.append((f"[003] SELECT 정책(본인만): {t}", re.search(rf"create policy {t}_select_own on public\.{t}[\s\S]{{0,120}}user_id = auth\.uid\(\)", sql3) is not None))
        rules.append((f"[003] authenticated SELECT 만 허용: {t}", f"public.{t}" in sql3[sql3.index("grant select on table"):sql3.index("grant all on table")]))
    rules.append(("[003] authenticated 에 INSERT/UPDATE/DELETE GRANT 없음 (SELECT 만)", 
                  re.search(r"grant\s+(insert|update|delete)[^;]*to\s+(authenticated|anon|public)", sql3, re.I) is None))
    rules.append(("[003] pvp_rankings: rank 1..101 · rating>=0 · daily_used 0..5 · claimed_weeks jsonb",
                  "rank              integer not null default 101 check (rank between 1 and 101)" in sql3
                  and "rating            integer not null default 1000 check (rating >= 0)" in sql3
                  and "daily_used        smallint not null default 0 check (daily_used between 0 and 5)" in sql3
                  and "claimed_weeks     jsonb not null default '{}'::jsonb" in sql3))
    rules.append(("[003] pvp_matches: 유저·주간 원장 + created_at + user_week 인덱스",
                  "create table if not exists public.pvp_matches" in sql3
                  and "pvp_matches_user_week_idx" in sql3 and "user_id        uuid not null references auth.users(id) on delete cascade" in sql3
                  and all(c in sql3[sql3.index("create table if not exists public.pvp_matches"):sql3.index("create index if not exists pvp_matches_user_week_idx")] for c in ("opponent_name", "opponent_rank", "victory", "rating_delta", "rank_before", "rank_after", "week_key"))))
    rules.append(("[003] tower_progress: max_floor 0..50 · trait_claimed 0..5 · trait_cap check (<= 최고층수/10)",
                  "max_floor     smallint not null default 0 check (max_floor between 0 and 50)" in sql3
                  and "trait_claimed smallint not null default 0 check (trait_claimed between 0 and 5)" in sql3
                  and "constraint tower_progress_trait_cap check (trait_claimed <= least(5, max_floor / 10))" in sql3))
    for k, v in (("pvp_daily_challenges", "5"), ("pvp_ladder_size", "100"), ("pvp_max_rank", "101"), ("pvp_challenge_range", "20"),
                 ("pvp_base_rating", "1000"), ("pvp_win_base", "24"), ("pvp_win_min", "12"), ("pvp_win_max", "60"), ("pvp_lose_penalty", "8"),
                 ("tower_max_floor", "50"), ("tower_boss_every", "10"), ("tower_trait_step", "10"), ("tower_trait_max", "5"),
                 ("tower_elite_every", "9"), ("tower_elite_floors", "[9,19,29,39,49]"), ("tower_elite_grade", "3"), ("tower_gold_mul", "5"),
                 ("pvp_launch_date_kst", "2026-12-29"), ("pvp_open_at_kst", "2027-01-04T00:00:00+09:00"),
                 ("enrage_2x_sec", "120"), ("enrage_4x_sec", "240"), ("enrage_2x_mult", "2"), ("enrage_4x_mult", "4"),
                 ("boss_minion_hp_ratio", "0.14"), ("boss_minion_atk_ratio", "0.10"),
                 ("tower_daily_free", "3"), ("tower_extra_entry_gold", "1000000"), ("tower_floor_gems", "[10,15,20,25,30]"),
                 ("gem_stat_cost", "200"), ("gem_trait_cost", "300"), ("daily_mission_gold", "4000"), ("daily_bonus_gold", "20000"),
                 ("daily_bonus_gems", "50"), ("stage_first_clear_gems", "5"), ("boss_first_clear_gems", "50")):
        rules.append((f"[003] game_constants {k} = {v}", f"('{k}', '{v}')" in sql3))
    rewards = [("1,\"to\":1,\"gold\":100000000,\"label\":\"1위\""), ("2,\"to\":2,\"gold\":60000000"), ("3,\"to\":3,\"gold\":40000000"),
               ("4,\"to\":10,\"gold\":20000000"), ("11,\"to\":30,\"gold\":8000000"), ("31,\"to\":100,\"gold\":3000000"), ("101,\"to\":9999,\"gold\":500000")]
    rules.append(("[003] game_constants pvp_weekly_rewards 7단계 (1위 1억 G · 101위+ 50만 G)",
                  all(r in sql3 for r in rewards) and "('pvp_weekly_rewards'," in sql3))
    rules.append(("[003] game_constants tower_floor_cells = 50셀 매핑", "('tower_floor_cells', '[[" in sql3 and sql3.count('[59,2]]') == 1))
    rules.append(("[003] _eclipse_pvp_weekly_gold: 1위 100000000 · 2위 60000000 · 3위 40000000 · 4~10 20000000 · 11~30 8000000 · 31~100 3000000 · else 500000",
                  all(x in sql3 for x in ("then 100000000::bigint", "then 60000000::bigint", "then 40000000::bigint", "then 20000000::bigint",
                                          "then 8000000::bigint", "then 3000000::bigint", "else 500000::bigint"))))
    rules.append(("[003] _eclipse_kst_week_key: KST 월요일 날짜 키 (isodow-1)", "at time zone 'Asia/Seoul'" in sql3 and "extract(isodow from public._eclipse_kst_date())" in sql3))
    rpc3 = ("rpc_pvp_record_match", "rpc_pvp_claim_weekly", "rpc_tower_claim_floor")
    for fn in rpc3:
        m = re.search(rf"create or replace function public\.{fn}\b([\s\S]*?)\bas \$\$", sql3)
        body_head = m.group(1) if m else ""
        rules.append((f"[003] {fn}: SECURITY DEFINER + search_path", ("security definer" in body_head) and ("set search_path = public, pg_temp" in body_head)))
        rules.append((f"[003] {fn}: authenticated 실행 허용 · public/anon 회수", 
                      re.search(rf"grant execute on function public\.{fn}\([^)]*\)\s+to authenticated", sql3) is not None
                      and re.search(rf"revoke all on function public\.{fn}\([^)]*\)\s+from public, anon, authenticated", sql3) is not None))
    rules.append(("[003] rpc_pvp_record_match: 일일 5회 제한(EC429) · 주간 롤오버 정산 대기 · 승리/패배 델타 클램프 · FOR UPDATE",
                  "c_daily     constant int := 5" in sql3 and "EC429" in sql3 and "pending_gold = public._eclipse_pvp_weekly_gold(v_row.rank)" in sql3
                  and "v_delta := greatest(0, least(60, coalesce(p_rating_delta, 0)))" in sql3 and "v_delta := greatest(-8, least(0, coalesce(p_rating_delta, 0)))" in sql3
                  and "from public.pvp_rankings where user_id = v_uid for update" in sql3 and "insert into public.pvp_matches" in sql3))
    rules.append(("[003] rpc_pvp_claim_weekly: pending 검증 · 중복 수령 차단(claimed_weeks/last_settled_week) · profiles 골드 입금 · FOR UPDATE(pvp_rankings→profiles)",
                  "수령할 주간 정산 보상이 없습니다" in sql3 and "이미 수령한 주간 보상입니다" in sql3
                  and "claimed_weeks = claimed_weeks || jsonb_build_object(v_row.pending_week, v_gold)" in sql3
                  and "set gold = least(c_max_gold, gold + v_gold)" in sql3
                  and sql3.index("from public.pvp_rankings where user_id = v_uid for update", sql3.index("function public.rpc_pvp_claim_weekly")) <
                      sql3.index("from public.profiles where id = v_uid for update", sql3.index("function public.rpc_pvp_claim_weekly"))))
    rules.append(("[003] rpc_tower_claim_floor: 1..50 검증 · 순차 해금(EC409) · 10층마다 +1 (최대 5) · 재도전 trait_gain=0 · FOR UPDATE",
                  "c_max_floor constant int := 50" in sql3 and "c_trait_step constant int := 10" in sql3 and "c_trait_max constant int := 5" in sql3
                  and "이전 층을 먼저 클리어해야 합니다" in sql3 and "v_eligible := least(c_trait_max, p_floor / c_trait_step)" in sql3
                  and "v_first := (p_floor = v_row.max_floor + 1)" in sql3 and "from public.tower_progress where user_id = v_uid for update" in sql3))

    # ---- [2026-12-29] 004_mail.sql — 전 유저 공지·보상 우편함 ----
    for t in ("mail_inbox", "mail_claims"):
        rules.append((f"[004] create table: {t}", re.search(rf"create table if not exists public\.{t}", sql4) is not None))
        rules.append((f"[004] RLS enable: {t}", re.search(rf"alter table public\.{t}\s+enable row level security", sql4) is not None))
        rules.append((f"[004] authenticated SELECT 만 허용: {t}", f"public.{t}" in sql4[sql4.index("grant select on table"):sql4.index("grant all on table")]))
    rules.append(("[004] mail_inbox 전체 공지(user_id null) 또는 본인만 SELECT 하는 RLS 정책",
                  re.search(r"create policy mail_inbox_select_visible on public\.mail_inbox[\s\S]{0,160}using \(user_id is null or user_id = auth\.uid\(\)\)", sql4) is not None))
    rules.append(("[004] mail_claims 본인 기록만 SELECT 하는 RLS 정책",
                  re.search(r"create policy mail_claims_select_own on public\.mail_claims[\s\S]{0,120}using \(user_id = auth\.uid\(\)\)", sql4) is not None))
    rules.append(("[004] mail_claims PK(mail_id, user_id) — 중복 수령 DB 제약 차단",
                  "primary key (mail_id, user_id)" in sql4))
    rules.append(("[004] mail_inbox 제약: title 1~80 · body<=400 · gems 0..1000000 · gold>=0 · item_json object · kind notice/gear/reward",
                  "char_length(title) between 1 and 80" in sql4 and "char_length(body) <= 400" in sql4
                  and "gems        integer not null default 0 check (gems between 0 and 1000000)" in sql4
                  and "gold        bigint not null default 0 check (gold between 0 and 1000000000000000000)" in sql4
                  and "item_json   jsonb check (item_json is null or jsonb_typeof(item_json) = 'object')" in sql4
                  and "kind        text not null default 'notice' check (kind in ('notice','gear','reward'))" in sql4))
    rules.append(("[004] mail_inbox.user_id nullable(전체 공지) + auth.users ON DELETE CASCADE",
                  "user_id     uuid references auth.users(id) on delete cascade" in sql4))
    rules.append(("[004] auth 에 INSERT/UPDATE/DELETE GRANT 없음 · anon GRANT 없음 (revoke from public, anon, authenticated)",
                  re.search(r"revoke all on table public\.mail_inbox, public\.mail_claims from public, anon, authenticated", sql4) is not None
                  and re.search(r"grant\s+(insert|update|delete)[^;]*to\s+(authenticated|anon|public)", sql4, re.I) is None))
    claim_head = re.search(r"create or replace function public\.rpc_claim_mail\b([\s\S]*?)\bas \$\$", sql4)
    rules.append(("[004] rpc_claim_mail: SECURITY DEFINER + search_path", bool(claim_head) and "security definer" in claim_head.group(1) and "set search_path = public, pg_temp" in claim_head.group(1)))
    claim_body = sql4[sql4.index("create or replace function public.rpc_claim_mail"):sql4.index("function public.admin_send_mail_all")]
    rules.append(("[004] rpc_claim_mail: 로그인 확인(EC401) · 대상/본인 우편 확인(EC404) · 만료 차단(EC409) · 중복 수령 차단(EC409)",
                  "raise exception using errcode = 'EC401'" in claim_body and "raise exception using errcode = 'EC404'" in claim_body
                  and "v_mail.expires_at <= now()" in claim_body and "만료된 우편입니다" in claim_body
                  and "이미 수령한 우편입니다" in claim_body and "from public.mail_inbox where id = p_mail_id for update" in claim_body))
    rules.append(("[004] rpc_claim_mail: 가방 상한(30 + 10*bag_expansions) 확인 후 가득 차면 EC409 '가방이 가득 찼습니다' · 수령 기록 남기지 않음",
                  "c_bag_base constant integer := 30" in claim_body and "c_bag_step constant integer := 10" in claim_body
                  and "v_bag_max := c_bag_base + c_bag_step * greatest(0, least(27, v_prof.bag_expansions))" in claim_body
                  and "가방이 가득 찼습니다" in claim_body
                  and claim_body.index("가방이 가득 찼습니다") < claim_body.index("insert into public.mail_claims")))
    rules.append(("[004] rpc_claim_mail: 락 순서 mail_inbox → profiles FOR UPDATE → mail_claims(ON CONFLICT DO NOTHING) → items INSERT",
                  claim_body.index("from public.mail_inbox where id = p_mail_id for update")
                  < claim_body.index("from public.profiles where id = v_uid for update")
                  < claim_body.index("insert into public.mail_claims")
                  < claim_body.index("insert into public.items")
                  and "on conflict (mail_id, user_id) do nothing" in claim_body
                  and "if not found then" in claim_body))
    rules.append(("[004] rpc_claim_mail: profiles 골드/다이아 입금(least 상한) + items INSERT(source market) + 반환 jsonb(ok/mail_id/gems/gold/item_id)",
                  "gold = least(c_max_gold, gold + v_mail.gold)" in claim_body
                  and "gems = least(c_max_gems, gems + v_mail.gems)" in claim_body
                  and "insert into public.items (owner_id, slot, base_key, grade, enhance, stats, source)" in claim_body
                  and "'item_id', v_item_id" in claim_body))
    rules.append(("[004] admin_send_mail_all / admin_send_mail_user: SECURITY DEFINER + search_path + service_role 전용 (authenticated·anon 회수)",
                  all(re.search(rf"create or replace function public\.{fn}\b([\s\S]*?)\bas \$\$", sql4) and
                      "security definer" in re.search(rf"create or replace function public\.{fn}\b([\s\S]*?)\bas \$\$", sql4).group(1) and
                      "set search_path = public, pg_temp" in re.search(rf"create or replace function public\.{fn}\b([\s\S]*?)\bas \$\$", sql4).group(1)
                      for fn in ("admin_send_mail_all", "admin_send_mail_user"))
                  and re.search(r"revoke all on function public\.admin_send_mail_all\(text, text, integer, bigint, jsonb, integer\) from public, anon, authenticated", sql4) is not None
                  and re.search(r"grant execute on function public\.admin_send_mail_all\(text, text, integer, bigint, jsonb, integer\) to service_role", sql4) is not None
                  and re.search(r"revoke all on function public\.admin_send_mail_user\(uuid, text, text, integer, bigint, jsonb, integer\) from public, anon, authenticated", sql4) is not None
                  and re.search(r"grant execute on function public\.admin_send_mail_user\(uuid, text, text, integer, bigint, jsonb, integer\) to service_role", sql4) is not None))
    rules.append(("[004] admin_send_mail_all — user_id null 전체 공지 · p_item 있으면 kind='gear' · p_expire_days 1~365 · title/body/gems/gold 검증(EC400)",
                  "insert into public.mail_inbox (user_id, kind, title, body, gems, gold, item_json, expires_at)" in sql4
                  and "case when p_item is not null then 'gear' else 'notice' end" in sql4
                  and "p_expire_days < 1 or p_expire_days > 365" in sql4
                  and "make_interval(days => p_expire_days)" in sql4))
    rules.append(("[004] admin_send_mail_user — profiles 존재 확인(EC404) + p_user_id 필수(EC400)",
                  "select 1 from public.profiles where id = p_user_id" in sql4 and "대상 유저 id 가 필요합니다" in sql4))
    rules.append(("[004] rpc_claim_mail authenticated 실행 허용 · public/anon 회수",
                  re.search(r"revoke all on function public\.rpc_claim_mail\(uuid\) from public, anon, authenticated", sql4) is not None
                  and re.search(r"grant execute on function public\.rpc_claim_mail\(uuid\) to authenticated", sql4) is not None))
    rules.append(("[004] authenticated 는 admin_send_mail_* 실행 권한 없음 (service_role 만)",
                  re.search(r"grant execute on function public\.admin_send_mail_[a-z]+\([^)]*\)\s+to\s+authenticated", sql4) is None))

    # ---- [2026-12-29] 005_armor_identity.sql — 방어구·악세 정체성 서버 동기화 ----
    rules.append(("[005] item_pool ring 풀 갱신: 1티어 은반지+질풍의 반지 · 2티어 인장 반지+생명의 반지 · 3티어 룬 반지·흑요석 반지·철벽의 반지",
                  "array['은반지','질풍의 반지']::text[]" in sql5 and "array['인장 반지','생명의 반지']::text[]" in sql5
                  and "array['룬 반지','흑요석 반지','철벽의 반지']::text[]" in sql5
                  and sql5.count("update public.item_pool") == 3))
    rules.append(("[005] game_constants: armor_awaken_enh 15 · armor_awaken_dmg_reduce 10 · dmg_reduce_cap 75 · display_lvl_bands · armor_dmg_reduce_base 0.1",
                  "('armor_awaken_enh', '15')" in sql5 and "('armor_awaken_dmg_reduce', '10')" in sql5
                  and "('dmg_reduce_cap', '75')" in sql5 and "('armor_dmg_reduce_base', '0.1')" in sql5
                  and "('display_lvl_bands'," in sql5 and "on conflict (key) do update" in sql5))
    rules.append(("[005] 몬스터 표시 레벨은 표시 전용 — stage_config update/insert 없음 (전투 스탯·XP·골드·드랍·recCP 무변경)",
                  "update public.stage_config" not in sql5 and "insert into public.stage_config" not in sql5))

    # ---- [2026-12-29] 006_single_session.sql — 1계정 1세션(다중 접속 금지) ----
    rules.append(("[006] profiles.active_session_id text · active_session_at timestamptz 컬럼 추가 (멱등 IF NOT EXISTS)",
                  "alter table public.profiles add column if not exists active_session_id text;" in sql6
                  and "alter table public.profiles add column if not exists active_session_at timestamptz;" in sql6))
    rules.append(("[006] active_session_id UUID 형식 CHECK 제약 (null 허용 · 멱등 DO 블록)",
                  "profiles_active_session_id_fmt" in sql6
                  and "active_session_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'" in sql6
                  and "check (active_session_id is null or active_session_id ~*" in sql6))
    for fn in ("rpc_claim_session", "rpc_check_session"):
        m = re.search(rf"create or replace function public\.{fn}\b([\s\S]*?)\bas \$\$", sql6)
        head = m.group(1) if m else ""
        rules.append((f"[006] {fn}: SECURITY DEFINER + search_path + authenticated 실행 허용 · public/anon 회수",
                      bool(m) and "security definer" in head and "set search_path = public, pg_temp" in head
                      and re.search(rf"revoke all on function public\.{fn}\(text\) from public, anon, authenticated", sql6) is not None
                      and re.search(rf"grant execute on function public\.{fn}\(text\) to authenticated", sql6) is not None))
    rules.append(("[006] rpc_claim_session: 로그인 확인(EC401) · 세션 UUID 검증(EC400) · 내 프로필만 update(where id = v_uid) · active_session_id 덮어쓰기 + active_session_at=now() · ok:true 반환",
                  "raise exception using errcode = 'EC401', message = '로그인이 필요합니다'" in sql6
                  and "raise exception using errcode = 'EC400', message = '세션 ID가 올바르지 않습니다'" in sql6
                  and re.search(r"update public\.profiles\s+set active_session_id = p_session_id,\s+active_session_at = now\(\),\s+updated_at\s+= now\(\)\s+where id = v_uid", sql6) is not None
                  and "'ok', true" in sql6))
    rules.append(("[006] rpc_check_session: 일치 여부 { ok: boolean } 반환 — active_session_id null 이면 false · 불일치 false · EC401/EC400/EC404",
                  "raise exception using errcode = 'EC401'" in sql6
                  and "raise exception using errcode = 'EC404', message = '프로필을 찾을 수 없습니다'" in sql6
                  and "'ok', (v_cur is not null and v_cur = p_session_id)" in sql6))
    rules.append(("[006] authenticated 에 테이블 쓰기 GRANT 없음 · anon GRANT 없음",
                  re.search(r"grant\s+(insert|update|delete|all)[^;]*to\s+(authenticated|anon|public)", sql6, re.I) is None
                  and re.search(r"grant\s+[^;]*to\s+anon\b", sql6, re.I) is None))

    # ---- [2026-12-29] 007_ip_limit.sql — 동일 IP 5계정 동시 접속 제한 (강력 차단) ----
    rules.append(("[007] profiles.active_ip_hash text 컬럼(멱등 IF NOT EXISTS) + 64자 소문자 hex CHECK(profiles_active_ip_hash_fmt · null 허용)",
                  "alter table public.profiles add column if not exists active_ip_hash text" in sql7
                  and "profiles_active_ip_hash_fmt" in sql7
                  and "check (active_ip_hash is null or active_ip_hash ~ '^[0-9a-f]{64}$')" in sql7))
    rules.append(("[007] idx_profiles_ip_active (active_ip_hash, active_session_at) where active_ip_hash is not null",
                  re.search(r"create index if not exists idx_profiles_ip_active\s+on public\.profiles \(active_ip_hash, active_session_at\)\s+where active_ip_hash is not null", sql7) is not None))
    rules.append(("[007] game_constants 시드 ip_max_concurrent_accounts=5 · ip_active_window_minutes=10 (멱등 upsert)",
                  "('ip_max_concurrent_accounts', '5')" in sql7 and "('ip_active_window_minutes', '10')" in sql7
                  and "on conflict (key) do update set value = excluded.value" in sql7))
    m7 = re.search(r"create or replace function public\.rpc_claim_session_with_ip\b([\s\S]*?)\bas \$\$", sql7)
    head7 = m7.group(1) if m7 else ""
    rules.append(("[007] rpc_claim_session_with_ip: SECURITY DEFINER + search_path + service_role 전용 (public/anon/authenticated 회수)",
                  bool(m7) and "security definer" in head7 and "set search_path = public, pg_temp" in head7
                  and re.search(r"revoke all on function public\.rpc_claim_session_with_ip\(uuid, text, text\) from public, anon, authenticated", sql7) is not None
                  and re.search(r"grant execute on function public\.rpc_claim_session_with_ip\(uuid, text, text\) to service_role", sql7) is not None))
    rules.append(("[007] rpc_claim_session_with_ip 검증/판정: 세션 UUID · IP 해시 64 hex → EC400 · 최근 10분 · 5계정 이상이면 업데이트 없이 IP_LIMIT_EXCEEDED 반환",
                  "IP 해시가 올바르지 않습니다" in sql7 and "p_session_id !~* '^[0-9a-f]{8}-" in sql7
                  and "p_ip_hash !~ '^[0-9a-f]{64}$'" in sql7
                  and "v_active >= v_limit" in sql7 and "'IP_LIMIT_EXCEEDED'" in sql7
                  and "active_session_at > now() - make_interval(mins => v_window_min)" in sql7
                  and re.search(r"set active_session_id = p_session_id,\s+active_ip_hash\s+= p_ip_hash,\s+active_session_at = now\(\),\s+updated_at\s+= now\(\)", sql7) is not None
                  and "'active_ip_hash_set', true" in sql7))
    rules.append(("[007] rpc_release_session: service_role 전용 · 슬롯 비움",
                  re.search(r"revoke all on function public\.rpc_release_session\(uuid\) from public, anon, authenticated", sql7) is not None
                  and re.search(r"grant execute on function public\.rpc_release_session\(uuid\) to service_role", sql7) is not None))
    rules.append(("[007] authenticated/anon 에게 테이블 쓰기·함수 GRANT 없음",
                  re.search(r"grant\s+(insert|update|delete|all)[^;]*to\s+(authenticated|anon|public)", sql7, re.I) is None
                  and re.search(r"grant\s+[^;]*to\s+anon\b", sql7, re.I) is None
                  and re.search(r"grant\s+execute[^;]*to\s+(authenticated|anon|public)", sql7, re.I) is None))

    # ---- [2026-12-30] 008_chat.sql — 로비·전투 실시간 전체 채팅 + 시스템 알림 ----
    rules.append(("[008] chat_messages 테이블(id identity PK · user_id · nickname · kind user/enh/drop · body 1~80 · grade 4/5 · created_at)",
                  "create table if not exists public.chat_messages" in sql8
                  and "bigint generated by default as identity primary key" in sql8
                  and "kind in ('user','enh','drop')" in sql8
                  and "char_length(body) between 1 and 80" in sql8
                  and "grade in (4,5)" in sql8
                  and "chat_messages_kind_grade_chk" in sql8))
    rules.append(("[008] RLS ON + select_all(using true) 정책만 · anon/authenticated SELECT 만 GRANT(쓰기 권한 없음) · service_role ALL",
                  "alter table public.chat_messages enable row level security" in sql8
                  and "create policy chat_messages_select_all on public.chat_messages" in sql8
                  and "grant select on table public.chat_messages to anon, authenticated" in sql8
                  and re.search(r"grant\s+(insert|update|delete|all)[^;]*to\s+(authenticated|anon|public)", sql8, re.I) is None))
    rules.append(("[008] game_constants chat_keep_rows 200 · chat_cooldown_sec 5 · chat_max_len 80 (멱등 upsert)",
                  "('chat_keep_rows', '200')" in sql8 and "('chat_cooldown_sec', '5')" in sql8 and "('chat_max_len', '80')" in sql8
                  and "on conflict (key) do update set value = excluded.value" in sql8))
    rules.append(("[008] 최신 200건 자동 정리 트리거 _chat_trim_messages (AFTER INSERT · SECURITY DEFINER · offset v_keep 삭제) + supabase_realtime publication 등록(멱등)",
                  "create or replace function public._chat_trim_messages()" in sql8
                  and "after insert on public.chat_messages" in sql8
                  and "offset v_keep" in sql8
                  and "revoke all on function public._chat_trim_messages() from public, anon, authenticated" in sql8
                  and "alter publication supabase_realtime add table public.chat_messages" in sql8
                  and "pg_publication" in sql8))
    rules.append(("[008] rpc_chat_post: SECURITY DEFINER + search_path · authenticated 전용(anon 회수) · EC401/EC400/EC429 · 5초 쿨타임 · 연속 동일 문장 차단 · +12강/drop grade 4,5 검증",
                  re.search(r"create or replace function public\.rpc_chat_post\(\s*p_kind\s+text,\s*p_body\s+text,\s*p_grade\s+smallint default null\s*\)", sql8) is not None
                  and "security definer" in sql8 and "set search_path = public, pg_temp" in sql8
                  and "revoke all on function public.rpc_chat_post(text, text, smallint) from public, anon, authenticated" in sql8
                  and "grant execute on function public.rpc_chat_post(text, text, smallint) to authenticated" in sql8
                  and "make_interval(secs => v_cooldown)" in sql8 and "'EC429'" in sql8
                  and "'같은 문장을 연속으로 보낼 수 없습니다'" in sql8
                  and "v_body !~ '\\+1[2-5]강'" in sql8 and "p_grade not in (4, 5)" in sql8
                  and "regexp_replace" in sql8))

    failed = [n for n, passed in rules if not passed]
    for n, passed in rules:
        if passed:
            print(f"  \u2714 {n}")
    for n in failed:
        print(f"  \u2718 {n}")
    print(f"  → 규칙 {len(rules) - len(failed)}/{len(rules)} 통과")
    results.append(("SQL 보안·구조 규칙 점검", len(failed) == 0, f"{len(rules) - len(failed)}/{len(rules)}"))
    return len(failed) == 0


# ---------------------------------------------------------------------
# 2) PGlite 실제 SQL 실행 시나리오
# ---------------------------------------------------------------------
def check_pglite(deno):
    print("\n[2/5] PostgreSQL(PGlite WASM) 실제 실행 시나리오")
    pglite = os.environ.get("PGLITE_PATH") or PGLITE_DEFAULT
    if not deno:
        results.append(("PGlite 시나리오", None, "deno 없음 — 건너뜀"))
        print("  ! deno 미설치 — 건너뜀")
        return False
    if not Path(pglite).exists():
        results.append(("PGlite 시나리오", None, f"PGlite 없음({pglite}) — 건너뜀"))
        print(f"  ! PGlite 미설치({pglite}) — 건너뜀")
        return False
    code, out, err = run([deno, "run", "-A", str(ROOT / "tests" / "pglite_scenarios.ts")], env={"PGLITE_PATH": pglite}, timeout=900)
    print(tail(out, 12))
    if err.strip():
        print(tail(err, 12))
    m = re.search(r"(\d+) 통과, (\d+) 실패", out)
    detail = f"{m.group(1)} 통과 / {m.group(2)} 실패" if m else f"exit {code}"
    results.append(("PGlite SQL 실행 시나리오", code == 0, detail))
    return code == 0


# ---------------------------------------------------------------------
# 3) Edge Function (Deno) 타입체크 + 테스트
# ---------------------------------------------------------------------
def check_edge(deno):
    print("\n[3/5] AdMob SSV Edge Function (Deno 타입체크 + 17 단위 테스트)")
    if not deno:
        results.append(("Edge Function(Deno)", None, "deno 없음 — 건너뜀"))
        print("  ! deno 미설치 — 건너뜀")
        return False
    code1, out1, err1 = run([deno, "check", str(ROOT / "supabase" / "functions" / "admob-ssv" / "index.ts")], timeout=180)
    ok1 = code1 == 0
    print(("  \u2714 " if ok1 else "  \u2718 ") + "deno check: supabase/functions/admob-ssv/index.ts")
    if not ok1:
        print(tail(out1 + err1, 15))
    code2, out2, err2 = run([deno, "test", "-A", str(ROOT / "tests" / "admob_ssv_test.ts")], timeout=300)
    m = re.search(r"(\d+) passed \| (\d+) failed", out2)
    detail = f"check {'ok' if ok1 else 'FAIL'}, test {m.group(1)} passed / {m.group(2)} failed" if m else f"exit {code2}"
    print(("  \u2714 " if code2 == 0 else "  \u2718 ") + f"deno test: admob_ssv_test.ts ({detail})")
    if code2 != 0:
        print(tail(out2 + err2, 25))
    # ---- session-guard Edge Function (동일 IP 5계정 동시 접속 제한, 2026-12-29) ----
    code3, out3, err3 = run([deno, "check", str(ROOT / "supabase" / "functions" / "session-guard" / "index.ts")], timeout=180)
    ok3 = code3 == 0
    print(("  \u2714 " if ok3 else "  \u2718 ") + "deno check: supabase/functions/session-guard/index.ts")
    if not ok3:
        print(tail(out3 + err3, 15))
    code4, out4, err4 = run([deno, "test", "-A", str(ROOT / "tests" / "session_guard_test.ts")], timeout=300)
    m2 = re.search(r"(\d+) passed \| (\d+) failed", out4)
    detail2 = f"check {'ok' if ok3 else 'FAIL'}, test {m2.group(1)} passed / {m2.group(2)} failed" if m2 else f"exit {code4}"
    print(("  \u2714 " if code4 == 0 else "  \u2718 ") + f"deno test: session_guard_test.ts ({detail2})")
    if code4 != 0:
        print(tail(out4 + err4, 25))
    results.append(("Edge Function(Deno check+test)", ok1 and code2 == 0 and ok3 and code4 == 0, detail + " \u00b7 session-guard " + detail2))
    return ok1 and code2 == 0 and ok3 and code4 == 0


# ---------------------------------------------------------------------
# 4) client/backend.js (Playwright Chromium)
# ---------------------------------------------------------------------
def check_backend():
    print("\n[4/5] client/backend.js 브라우저 실행 테스트 (Playwright Chromium)")
    env = {}
    pw_lib = next((p for p in PWLIB_CANDIDATES if Path(p, "libnspr4.so").exists() or Path(p, "libnss3.so").exists()), None)
    if pw_lib:
        env["LD_LIBRARY_PATH"] = pw_lib + (":" + os.environ["LD_LIBRARY_PATH"] if os.environ.get("LD_LIBRARY_PATH") else "")
    env["PLAYWRIGHT_BROWSERS_PATH"] = os.environ.get("PLAYWRIGHT_BROWSERS_PATH", "/workspace/.pw-browsers")
    try:
        code, out, err = run([sys.executable, str(ROOT / "tests" / "backend_browser_test.py")], env=env, timeout=300)
    except Exception as e:  # noqa: BLE001
        results.append(("backend.js 브라우저 테스트", None, f"실행 불가: {e}"))
        print(f"  ! 실행 불가 — {e}")
        return False
    m = re.search(r"(\d+) 통과, (\d+) 실패", out)
    print(tail(out, 8))
    if code != 0 and err.strip():
        print(tail(err, 12))
    detail = f"{m.group(1)} 통과 / {m.group(2)} 실패" if m else f"exit {code}"
    results.append(("backend.js 브라우저 테스트(Chromium)", code == 0, detail))
    return code == 0


# ---------------------------------------------------------------------
# 5) 요약
# ---------------------------------------------------------------------
def summary():
    print("\n" + "=" * 68)
    print(" 최종 검증 요약")
    print("=" * 68)
    worst = 0
    for suite, ok, detail in results:
        tag = "PASS" if ok is True else ("SKIP" if ok is None else "FAIL")
        if ok is False:
            worst = 1
        print(f"  [{tag}] {suite}: {detail}")
    print("""
 [미검증 — 실서버 연결이 필요한 항목]
   · 실제 Supabase 프로젝트에서의 배포·GoTrue Google OAuth 리다이렉트·PostgREST RPC 호출
   · session-guard Edge Function 실배포(IP_HASH_SALT 시크릿 · 007_ip_limit.sql 실서버 적용) 와 실제 IP 헤더 전달
   · 실제 Google Cloud OAuth 클라이언트로의 구글 로그인 (테스트는 URL 생성·id_token 교환만 모킹 검증)
   · 실제 AdMob 광고 시청 → Google SSV 콜백 도달 → Edge Function 실배포 실행
     (서명 검증은 실제 WebCrypto P-256 키로 생성한 Google 동일 형식 콜백으로 단위 검증,
      Google 실제 공개키(verifier-keys.json)는 별도로 import 성공 확인)
   · 실제 PostgreSQL 동시 트랜잭션 데드락 (PGlite 는 단일 연결 → 락 순서를 정적/코드로 검증)
   · Capacitor APK 실기기에서의 GoogleAuth·AdMob 플러그인 연동
""")
    return worst


def main():
    print("=" * 68)
    print(" 에클립스 크로니클 백엔드 검증 — SQL · Edge Function · client/backend.js")
    print("=" * 68)
    deno = find_deno()
    print(f" deno: {deno}")
    ok1 = check_sql_static()
    ok2 = check_pglite(deno)
    ok3 = check_edge(deno)
    ok4 = check_backend()
    print(f"\n[5/5] 요약")
    rc = summary()
    return rc


if __name__ == "__main__":
    sys.exit(main())
