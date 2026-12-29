# 🔒 에클립스 크로니클 — 구글 로그인 · 치트 방어 백엔드 패키지

실서버(외부 웹 / Android APK) 출시 때 바로 붙일 수 있는 **Supabase Auth(구글 로그인) + 치트 방어 4단계** 백엔드와 클라이언트 연동 모듈.

> 이 작업에서는 `/workspace/chaos-v3/`, `/workspace/chaos-v3-dev/`, 어떤 미니앱도 수정하지 않았다.
> `chaos-v3/js/data.js`·`state.js` 는 읽기 전용으로 참고해 등급·스탯·강화·광고상점·스테이지 권장 CP 를 그대로 서버에 반영했다.

## 폴더 구조

```
work_eclipse_backend/
├── SETUP_GUIDE_KO.md                    ← 오픈 시 딱 한 번 하는 5단계 가이드 (여기부터!)
├── supabase/
│   ├── config.toml                      ← admob-ssv · session-guard verify_jwt=false 설정
│   ├── migrations/
│   │   ├── 001_eclipse_schema.sql       ← 테이블 10종 · RLS · 시드(60스테이지/아이템풀/상수) · 헬퍼함수
│   │   ├── 002_eclipse_rpcs.sql         ← SECURITY DEFINER RPC 14종 (전투보상·강화·장비/메인캐릭 거래소·광고지급·고용)
│   │   ├── 003_pvp_tower.sql            ← 결투장·무한의 탑 50층·광폭화 (테이블 3종 + RPC 3종 + 상수)
│   │   └── 004_mail.sql                 ← 전 유저 공지·보상 우편함 (mail_inbox · mail_claims · rpc_claim_mail · admin_send_mail_all/user[service_role])
│   │   └── 005_armor_identity.sql       ← 방어구·악세 정체성: item_pool 반지 특화 3종 동기화 + armor_awaken_enh/dmg_reduce/dmg_reduce_cap/display_lvl_bands 상수 (2026-12-29)
│   │   └── 006_single_session.sql       ← 1계정 1세션(다중 접속 금지): profiles.active_session_id/active_session_at + rpc_claim_session · rpc_check_session (2026-12-29)
│   │   └── 007_ip_limit.sql             ← 동일 IP 5계정 동시 접속 제한: profiles.active_ip_hash + idx_profiles_ip_active + ip_max_concurrent_accounts(5)/ip_active_window_minutes(10) + rpc_claim_session_with_ip · rpc_release_session [service_role 전용] (2026-12-29)
│   │   └── 008_chat.sql                 ← 로비·전투 실시간 전체 채팅: chat_messages(최신 200건 트리거 정리) + RLS(anon·authenticated SELECT) + rpc_chat_post(80자·5초 쿨타임·연속 문장 차단·+12강/전설·신화 알림 검증) (2026-12-30 · 실서버 미적용 — SQL Editor 실행 필요)
│   └── functions/
│       ├── admob-ssv/
│       │   ├── ssv_core.ts              ← AdMob SSV ECDSA(SHA-256/P-256) 서명 검증 코어
│       │   └── index.ts                 ← Edge Function 핸들러 + service_role RPC 호출
│       └── session-guard/
│           └── index.ts                 ← 동일 IP 세션 가드: JWT 검증 · IP 추출/해시(SHA-256, IP_HASH_SALT) · 429 IP_LIMIT_EXCEEDED · service_role RPC
├── client/
│   ├── backend.js                       ← 게임 연동 드롭인 모듈 (EclipseBackend)
│   ├── config.example.js                ← config.js 로 복사해 2줄 입력
│   └── INTEGRATION.md                   ← 기존 게임에 붙이는 방법
├── tools/gen_stage_seed.mjs             ← data.js → 서버 시드 SQL 자동 생성기 (재현용)
└── tests/
    ├── verify_sql_and_logic.py          ← 전체 검증 오케스트레이터 (이거 하나 실행)
    ├── supabase_stub.sql                ← PGlite 테스트 전용 Supabase 스텁(auth.users·auth.uid 등)
    ├── pglite_scenarios.ts              ← 실제 PostgreSQL에서 98개 시나리오 실행 (T12 동일 IP 5계정 포함)
    ├── admob_ssv_test.ts                ← AdMob SSV Edge Function 단위 테스트 17개
    ├── session_guard_test.ts            ← session-guard Edge Function 단위 테스트 14개 (IP 추출·해시·원문 미노출·429)
    └── backend_browser_test.py          ← Chromium(Playwright)에서 backend.js 23개 테스트 (claimSession 포함)
```

## 검증 실행

```bash
cd work_eclipse_backend
python3 tests/verify_sql_and_logic.py
```

로컬 검증 도구(이미 설치됨):
- `pglast` (실제 PostgreSQL 파서), `pgserver`(미사용)
- Deno 2.9.10 → `/workspace/.local/deno/deno`
- PGlite 0.6.4 (PostgreSQL 19 WASM) → `/workspace/.local/pglite/dist/index.js`
- Playwright Chromium → `/workspace/.pw-browsers` (+ `LD_LIBRARY_PATH=/workspace/tmp/pwlibs/usr/lib/x86_64-linux-gnu`)

## 치트 방어 4단계 요약

1. **서버 권위** — 클라이언트는 테이블 직접 쓰기 불가(권한 회수 + RLS). 골드·경험치·레벨·드랍(등급·옵션·스킬)을 서버가 60스테이지 표(`stage_config`, data.js 에서 생성)로 직접 굴려 지급.
2. **원자적 트랜잭션** — 강화(비용·확률·파괴/보호), 거래소 등록/구매/취소가 단일 plpgsql 트랜잭션 + `FOR UPDATE`(락 순서 `battle_sessions → market_listings → items → profiles id 오름차순`, 메인 캐릭터 거래소는 `hero_market_listings → profiles id 오름차순`).
   - **장비 거래소(v3 규칙)**: 영웅 등급 이상(`grade >= 3`)만 등록 — 일반(0)·매직(1)·희귀(2)는 `HERO_GRADE_REQUIRED` 거절. 가격 `100 ~ 99,999,999 G` 정수, 수수료 5%(최소 50 G, 판매 시 판매자 수령액에서 공제). `market_listings.item_id UNIQUE` 로 중복 등록 원천 차단.
   - **메인 캐릭터 거래소(v3 규칙)**: `hero_market_listings` 테이블(RLS 읽기 전용) + `rpc_list_main_hero` · `rpc_cancel_hero_listing` · `rpc_buy_hero_listing`. 고용 NPC 용병은 `MAIN_HERO_ONLY` 로 차단, 가격 `100 ~ 99,999,999 G`, 등록 수수료 5%(최소 50 G)는 등록 시점에 차감(취소 시 환불 없음, 판매 시 판매자는 가격 전액 수령). 판매자당 활성 매물 1개(partial unique index).
3. **AdMob SSV 검증** — Edge Function 이 Google 공개키(`verifier-keys.json`, 6h 캐시·회전 대응)로 ECDSA 서명을 원본 query 그대로 검증, `transaction_id UNIQUE` 리플레이 차단, KST 일일 상한(골드 5·희귀 이상 장비 5·스탯 +1 1회).
4. **이상 행동 탐지** — `SPEED_HACK`, `DUPLICATE_CLAIM`, `SESSION_HIJACK`, `STAGE_LOCKED`(심각도 4 → 즉시 `trade_banned`), `LOW_CP_CLEAR`·`ABNORMAL_CP`(위험 점수 누적, 60점 도달 시 자동 거래정지). 기록은 `cheat_flags`(클라이언트 접근 불가).

## 동일 IP 5계정 동시 접속 제한 (2026-12-29 · `007_ip_limit.sql` + `session-guard`)

같은 네트워크(IP)에서 활성 계정이 **5개**일 때 6번째 계정의 게임 접속을 `429 IP_LIMIT_EXCEEDED` 로 강력 차단한다(최근 **10분** 안에 갱신된 슬롯만 활성으로 센다).

- **흐름**: 로그인 직후 클라이언트 `EclipseBackend.claimSession(sessionId,'claim')` → `POST <functionsUrl>/session-guard` (Authorization: Bearer 유저 JWT) → IP 추출 → `SHA-256(`${IP_HASH_SALT}:${ip}`)` → `service_role` 로 `rpc_claim_session_with_ip(p_user_id, p_session_id, p_ip_hash)` → 200 이면 2분 간격 하트비트(`action:'heartbeat'`), 429 면 차단 오버레이.
- **IP 원문 금지**: 함수는 IP 원문을 로그·응답·DB 어디에도 남기지 않는다(해시 64자 소문자 hex 만 저장 · 로그에는 해시 앞 8자만).
- **service_role 전용 RPC**: `rpc_claim_session_with_ip(uuid, text, text)` · `rpc_release_session(uuid)` — `public/anon/authenticated` 권한 회수. 클라이언트가 가짜 IP 해시로 직접 호출할 수 없다.
- **웹 라이브 안전(fail-open → fail-closed 전환됨)**: `session-guard` 미배포(404) · 네트워크 실패 · 5xx 는 원래 조용히 허용(`{ ok:true, skipped:true }`)했으나, **2026-12-29 실서버 004~007 적용 + `session-guard` 배포·검증 후 `SESSION_GUARD_FAIL_CLOSED = true` 로 전환**했다 — 실패 시 `ok:false`(`GUARD_NOT_DEPLOYED` · `GUARD_UNREACHABLE` · `RPC_ERROR`)를 돌려준다. **서버가 429 `IP_LIMIT_EXCEEDED` 를 명시 반환할 때만** `ECSession.blockByIpLimit()` 이 전투·BGM·모달·저장을 멈추고 `#ec-session-block` 오버레이(`동일 IP 접속 한도 초과` / `동일 네트워크(IP)에서 최대 5개 계정까지만 동시 접속할 수 있습니다.` / `다시 시도`)를 띄운다.
- **fail-closed 상수**: `client/backend.js` · `game/backend.js` 의 `SESSION_GUARD_FAIL_CLOSED = true` (2026-12-29 전환). 다시 fail-open 으로 돌리려면 이 값만 `false` 로.
- **배포(2026-12-29 완료 · 프로젝트 `ncobtpytffisqqthimlm`)**:
  ```bash
  supabase secrets set IP_HASH_SALT=<임의의 긴 무작위 문자열>
  supabase functions deploy session-guard --no-verify-jwt   # JWT 는 함수 안에서 직접 검증
  ```
  그리고 SQL Editor 에서 `migrations/007_ip_limit.sql` 실행. `config.toml` 에 `[functions.session-guard] verify_jwt = false` 포함.
- **검증**: `tests/pglite_scenarios.ts` T12(5계정 허용 → 6번째 차단 → 재로그인/하트비트 허용 → 10분 만료 → 다른 IP → authenticated/anon 42501) · `tests/session_guard_test.ts` 14개 · `tests/backend_browser_test.py` [F] claimSession 6개.

## 서버·클라이언트 동기화 상수 (`game_constants`)

`tools/gen_stage_seed.mjs` 가 `chaos-v3/js/data.js`·`battle.js` 에서 직접 뽑아 생성한다.

| key | 값 | 출처 |
|---|---|---|
| `atb_k` | `1.55` | `battle.js` 게이지 증가 `spd * 1.55 * sdt` |
| `action_gap` | `2.4` | `battle.js` `ACTION_GAP` |
| `guard_t` | `12` | `battle.js` 수호 스킬 `guardT = 12` (피해 ×0.75) |
| `elite_spd_mult` | `1.25` | `data.js` `enemyCombatStats` 정예 공속 계수 |
| `boss_spd_mult` | `1.30` | `data.js` `enemyCombatStats` 지역 보스 공속 계수 |
| `market_min_price` / `market_max_price` | `100` / `99999999` | `data.js` `EX_LIST_MIN/MAX` |
| `market_fee_rate` / `market_fee_min` | `0.05` / `50` | `data.js` `EX_LIST_FEE_RATE/MIN` |
| `market_min_grade` | `3` | 영웅 등급(0-based) 이상만 거래소 등록 |
| `tower_elite_every` / `tower_elite_floors` | `9` / `[9,19,29,39,49]` | 2026-12-29 탑 엘리트 층 (`data.js TOWER_ELITE_EVERY/FLOORS`) |
| `tower_elite_grade` / `tower_gold_mul` | `3` / `5` | 엘리트 첫 클리어 영웅(3) 등급 확정 · 재도전 골드 기준 배율(×5 × 25%) |
| `pvp_launch_date_kst` / `pvp_open_at_kst` | `2026-12-29` / `2027-01-04T00:00:00+09:00` | 결투장 시즌 오픈 스위치 (`data.js PVP_LAUNCH_DATE_KST / PVP_OPEN_AT_KST`) |
| `tower_daily_free` / `tower_extra_entry_gold` | `3` / `1000000` | 2026-12-29 다이아 경제: 무한의 탑 하루 무료 입장 3회 · 소진 후 1,000,000 G +1회 (`data.js TOWER_DAILY_FREE / TOWER_EXTRA_ENTRY_GOLD`) |
| `tower_floor_gems` | `[10,15,20,25,30]` | 일반 층 최초 클리어 다이아 10층 단위 계단식 (40층 합계 800) (`data.js TOWER_FLOOR_GEMS`) |
| `gem_stat_cost` / `gem_trait_cost` | `200` / `300` | 다이아 소모처: 스탯 +1P ◆200 · 특성 +1P ◆300 (`data.js GEM_STAT_COST / GEM_TRAIT_COST`) |
| `daily_mission_gold` / `daily_bonus_gold` / `daily_bonus_gems` | `4000` / `20000` / `50` | 일일 미션 각 4,000 G · 5/5 보너스 20,000 G + ◆50 (`data.js DAILY_MISSIONS / DAILY_BONUS_REWARD`) |
| `stage_first_clear_gems` / `boss_first_clear_gems` | `5` / `50` | 일반·엘리트(X-1~X-9) 최초 클리어 ◆5 · 보스(X-10) 최초 클리어 ◆50 (`data.js STAGE_FIRST_CLEAR_GEMS / BOSS_FIRST_CLEAR_GEMS`) |

> 결투장 `DB 종합중` 잠금은 `chaos-v3/js/data.js` 의 `PVP_OPEN_AT_KST` 한 줄만 다음 월요일 `00:00+09:00` ISO 문자열로 바꾸면 그 시각부터 자동 해제된다(같은 값이 `003_pvp_tower.sql` 의 `game_constants.pvp_open_at_kst` 에도 들어 있다).

`stage_config.rec_cp` 도 같은 `stageRecCP()` 에서 생성되므로 정예·보스 공속 변경이 권장 CP에 자동 반영된다.

자세한 내용은 `SETUP_GUIDE_KO.md`와 `client/INTEGRATION.md` 참고.
