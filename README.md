# ☁️ 에클립스 크로니클 (Eclipse Chronicle) — GitHub Pages · Supabase

짱규 님의 **에클립스 크로니클**을 **GitHub Pages 자동 배포 + Supabase 무료 백엔드**로 실시간 업데이트하는 저장소입니다.

- **저장소**: https://github.com/jungho11111/eclipse-chronicle (public)
- **게임 주소 (GitHub Pages)**: https://jungho11111.github.io/eclipse-chronicle/
- **백엔드 가이드**: [`backend/SETUP_GUIDE_KO.md`](backend/SETUP_GUIDE_KO.md) — Supabase 프로젝트·SQL·Edge Function·구글 로그인·AdMob SSV 5단계
- **클라이언트 연동**: [`backend/client/INTEGRATION.md`](backend/client/INTEGRATION.md)

> ⚠️ 이 저장소에는 **비밀키(`service_role`, JWT secret, DB 비밀번호, AdMob secret)와 개인 세이브(`state_*.json`, `bk_*`, `backup_*`)를 절대 올리지 않습니다.** `.gitignore` 가 차단하며, 공개되어도 되는 것은 **anon(publishable) 키뿐**입니다.

---

## 폴더 구조

```
eclipse-chronicle/
├── .github/workflows/
│   ├── deploy-pages.yml          ← main 푸시 시 game/ 을 GitHub Pages 로 자동 배포
│   └── supabase-keepalive.yml    ← 3일마다 /rest/v1/ 경량 GET 핑 (Free 플랜 7일 정지 방지)
├── game/                         ← 게임 프론트 정적 파일 (chaos-v3 동기화 위치)
│   ├── index.html                ← 현재는 배포 확인용 안내 페이지 (프론트 푸시 시 교체)
│   └── config.js                 ← gitignore · 배포 시 Secrets 로 자동 생성
└── backend/                      ← Supabase 백엔드 패키지 (work_eclipse_backend 최신본)
    ├── README.md · SETUP_GUIDE_KO.md
    ├── supabase/
    │   ├── config.toml
    │   ├── migrations/001_eclipse_schema.sql   (테이블 10종 · RLS · 시드 · 헬퍼)
    │   ├── migrations/002_eclipse_rpcs.sql     (SECURITY DEFINER RPC 14종)
    │   ├── migrations/003_pvp_tower.sql       (결투장·무한의 탑 50층·광폭화: 테이블 3종 + RPC 3종 + 상수)
    │   ├── migrations/004_mail.sql            (전 유저 공지·보상 우편함: mail_inbox·mail_claims·rpc_claim_mail·admin_send_mail_*)
    │   ├── migrations/005_armor_identity.sql  (방어구·악세 정체성: item_pool 반지 3종 동기화 + armor/dmgReduce 상수)
    │   ├── migrations/006_single_session.sql   (1계정 1세션: profiles.active_session_id/at + rpc_claim_session·rpc_check_session)
    │   ├── migrations/007_ip_limit.sql        (동일 IP 5계정 동시 접속 제한: profiles.active_ip_hash + rpc_claim_session_with_ip·rpc_release_session[service_role 전용] + 상수 5/10)
    │   ├── migrations/008_chat.sql            (로비·전투 실시간 전체 채팅: chat_messages 최신 200건 자동 정리 트리거 + RLS 읽기 공개(anon 포함) + rpc_chat_post(80자·5초 쿨타임·연속 문장 차단·+12강/전설·신화 알림)) — 실서버 미적용
    │   ├── functions/admob-ssv/                (AdMob SSV ECDSA 서명 검증 Edge Function)
    │   └── functions/session-guard/            (동일 IP 5계정 세션 가드: JWT 검증 · IP 해시(SHA-256) · 429 IP_LIMIT_EXCEEDED · IP_HASH_SALT)
    ├── client/backend.js · config.example.js · INTEGRATION.md
    ├── tools/gen_stage_seed.mjs                (chaos-v3 data.js·battle.js → 서버 시드)
    └── tests/                                  (pglast · PGlite 93 시나리오 · Deno 17 · Chromium 17)
```

## v3 최신 거래소 규칙 (서버 반영 완료)

| 구분 | 규칙 |
|---|---|
| **장비 거래소** (`market_listings`, `rpc_list_item` / `rpc_buy_listing` / `rpc_cancel_listing`) | **영웅 등급 이상(`grade >= 3`)만 등록** — 일반(0)·매직(1)·희귀(2)는 `HERO_GRADE_REQUIRED` 거절 · 가격 `100 ~ 99,999,999 G` 정수 · 수수료 5% **최소 50 G**(판매 시 판매자 수령액에서 공제) |
| **메인 캐릭터 거래소** (`hero_market_listings`, `rpc_list_main_hero` / `rpc_cancel_hero_listing` / `rpc_buy_hero_listing`) | 등록 대상은 **주인공(슬롯 0, `origin:'main'`)뿐** — 고용 NPC 용병은 `MAIN_HERO_ONLY` 거절 · 가격 `100 ~ 99,999,999 G` · 등록 수수료 5%(최소 50 G) **등록 시 즉시 차감**(취소 시 환불 없음, 판매 시 판매자는 가격 전액 수령) · 판매자당 활성 매물 1개 |
| **동시성** | 단일 plpgsql 트랜잭션 + `FOR UPDATE` · 락 순서 `hero_market_listings → profiles(id 오름차순)` / `market_listings → items → profiles(id 오름차순)` |

### 전투·공속 상수 동기화 (`game_constants` · `stage_config`)

`backend/tools/gen_stage_seed.mjs` 가 `chaos-v3/js/data.js` · `battle.js` 에서 직접 생성합니다.

| key | 값 | 의미 |
|---|---|---|
| `atb_k` | `1.55` | ATB 게이지 증가 `spd * 1.55 * sdt` |
| `action_gap` | `2.4` | 행동 간격 `ACTION_GAP` |
| `guard_t` | `12` | 수호 스킬 방어 지속(초) · 피해 ×0.75 |
| `elite_spd_mult` | `1.25` | 정예 공속 계수 |
| `boss_spd_mult` | `1.30` | 지역 보스 공속 계수 |
| `market_min_price` / `market_max_price` | `100` / `99999999` | 거래소 가격 범위 |
| `market_fee_rate` / `market_fee_min` | `0.05` / `50` | 수수료 5% · 최소 50 G |
| `market_min_grade` | `3` | 거래소 등록 최소 등급(영웅) |

`stage_config.rec_cp` 도 같은 `stageRecCP()` 에서 생성되므로 정예·보스 공속 상향이 권장 전투력에 자동 반영됩니다(스테이지 23·26 등 갱신).

---

## 게임 프론트(`chaos-v3`) 동기화 → 첫 배포 순서

프론트엔드 수정 작업이 끝나면 아래처럼 `game/` 에 동기화해 `main` 에 푸시하면 **자동으로 GitHub Pages 에 배포**됩니다.

```bash
# 1) chaos-v3 프론트 정적 파일을 game/ 으로 복사 (수정 중인 chaos-v3 는 읽기만)
rsync -a --delete \
  --exclude 'index.html' \
  /workspace/chaos-v3/ /workspace/eclipse-chronicle/game/
# (index.html 은 아래처럼 backend.js / config.js 스크립트 2줄을 먼저 넣고 복사)

# 2) 클라이언트 모듈 복사
cp /workspace/work_eclipse_backend/client/backend.js /workspace/eclipse-chronicle/game/backend.js

# 3) game/index.html 의 기존 게임 스크립트보다 먼저 두 줄 추가
#    <script src="config.js"></script>
#    <script src="backend.js"></script>

# 4) 커밋 · 푸시 → deploy-pages.yml 이 자동 배포
cd /workspace/eclipse-chronicle
git add game && git commit -m "feat: sync chaos-v3 frontend" && git push origin main
```

- `game/config.js` 는 **커밋하지 않는다**(`.gitignore`). Repository secrets `SUPABASE_URL`·`SUPABASE_ANON_KEY` 가 있으면 `deploy-pages.yml` 이 배포 직전에 자동 생성합니다. 시크릿이 없으면 `EclipseBackend` 는 자동으로 로컬 모드로 동작합니다.
- Repository **Settings → Pages → Build and deployment → Source: GitHub Actions** 로 두면 됩니다(워크플로의 `configure-pages` 가 `enablement: true` 로 자동 활성화도 시도합니다).

## GitHub Secrets 설정 (Settings → Secrets and variables → Actions)

| Secret | 값 | 용도 |
|---|---|---|
| `SUPABASE_URL` | `https://<project-ref>.supabase.co` | Pages 배포 시 `game/config.js` 생성 · keepalive 핑 |
| `SUPABASE_ANON_KEY` | `sb_publishable_...` 또는 `eyJ...` (anon/publishable 키) | 위와 동일 — **`service_role` 키는 절대 넣지 않음** |

## 7일 무접속 정지 방지 (`supabase-keepalive.yml`)

Supabase Free 플랜은 7일 동안 요청이 없으면 프로젝트가 자동 일시정지됩니다. `supabase-keepalive.yml` 이 **3일마다 09:00 KST**(`0 0 */3 * *` UTC) + 수동 실행(`workflow_dispatch`)으로 `GET <SUPABASE_URL>/rest/v1/` (헤더 `apikey`·`Authorization: Bearer <anon>`) 와 `GET <SUPABASE_URL>/auth/v1/health` 를 호출합니다. 시크릿이 없으면 핑을 건너뛰고 워크플로는 성공으로 끝납니다.

## 백엔드 검증

```bash
cd backend
python3 tests/verify_sql_and_logic.py
```

최근 결과: **SQL 파싱(pglast) PASS · 보안·구조 규칙 191/191 · PGlite 실제 실행 98/98 · Edge Function 17+14/17+14 · backend.js 브라우저 23/23**.

### 1계정 1세션 (2026-12-29 · `006_single_session.sql`) — 다른 기기 중복 로그인 방지 스키마(실서버 적용 별도)

- `profiles.active_session_id text`(계정당 세션 유일 슬롯 · UUID 형식 CHECK) · `profiles.active_session_at timestamptz` — 마지막으로 로그인한 기기의 세션 UUID 하나만 유지된다.
- `rpc_claim_session(p_session_id text)` (authenticated 전용 · SECURITY DEFINER): 내 `profiles.active_session_id` 를 새 UUID 로 덮어쓴다(나중 기기가 이긴다).
- `rpc_check_session(p_session_id text)` (authenticated 전용): `{ ok: boolean }` 반환 — 불일치면 다른 기기에서 새로 로그인한 것(null·불일치 모두 false).
- 같은 브라우저 다중 탭/창 차단은 클라이언트(`ECSession` · `BroadcastChannel('eclipse-chronicle-session')` + `localStorage('ec_active_tab_session')`)가 담당한다.

### 동일 IP 5계정 동시 접속 제한 (2026-12-29 · `007_ip_limit.sql` + `session-guard` Edge Function · 실서버 004~007 적용·배포 완료)

- 정책: **같은 네트워크(IP)에서 최근 10분 안에 활성인 계정이 5개이고, 6번째 계정이 접속을 시도하면 게임 접속 자체를 강력 차단**한다(서버가 `429 IP_LIMIT_EXCEEDED` 를 명시 반환할 때만).
- `profiles.active_ip_hash text`(SHA-256 64자 소문자 hex CHECK · `idx_profiles_ip_active (active_ip_hash, active_session_at) where active_ip_hash is not null`) · `game_constants.ip_max_concurrent_accounts=5` · `ip_active_window_minutes=10`.
- `rpc_claim_session_with_ip(p_user_id uuid, p_session_id text, p_ip_hash text)` — **service_role 전용**(`authenticated`·`anon` 실행 불가 · 클라이언트가 가짜 IP 해시를 보내지 못한다). 다른 활성 계정 4개 이하면 슬롯 갱신 후 `{ ok:true, active_count, limit }`, 5개 이상이면 업데이트 없이 `{ ok:false, reason:'IP_LIMIT_EXCEEDED', limit:5, active_count }`. `rpc_release_session(p_user_id)` 도 service_role 전용.
- `session-guard` Edge Function: `Authorization: Bearer <유저 JWT>` 검증 → `cf-connecting-ip` → `x-forwarded-for`(첫 유효 IP) → `x-real-ip` 에서 IP 추출 → **IP 원문은 로그·DB 저장 금지**, `SHA-256(`${IP_HASH_SALT}:${ip}`)` 만 만든다 → service_role RPC 호출 → 429 `{ ok:false, reason:'IP_LIMIT_EXCEEDED', limit:5, active_count, message:'동일 네트워크(IP)에서 최대 5개 계정까지만 동시 접속할 수 있습니다.' }`.
- 클라이언트: `EclipseBackend.claimSession(sessionId, 'claim'|'heartbeat')` — 로그인 직후 claim + 2분 간격 하트비트. 429 면 `ECSession.blockByIpLimit()` → 전투·반복·BGM·모달·자동 저장 정지 + `#ec-session-block` 오버레이(`동일 IP 접속 한도 초과` / 안내 문구 / `다시 시도`), 401 은 세션 만료 안내. **`SESSION_GUARD_FAIL_CLOSED = true` (2026-12-29 실배포 검증 후 전환)** — 404·네트워크·5xx 실패 시 fail-open(`{ ok:true, skipped:true }`) 대신 `ok:false`(`GUARD_NOT_DEPLOYED` · `GUARD_UNREACHABLE` · `RPC_ERROR`)로 돌려차단한다. 피클 미니앱 로컬 모드(`EclipseBackend` 없음)는 무영향.
- ✅ 실서버 적용 완료 (2026-12-29 · 프로젝트 `ncobtpytffisqqthimlm`): `004_mail` · `005_armor_identity` · `006_single_session` · `007_ip_limit` 실행 · Edge Function secret `IP_HASH_SALT`(64자 hex) 등록 · `session-guard` v1 `ACTIVE` (`verify_jwt:false`) 배포 · 검증 OPTIONS 204 · 무토큰 POST 401 · 실제 유저 세션 claim/heartbeat 200(`active_count:1, limit:5`, `profiles.active_ip_hash` 기록).

### 관리자 테스트 모드 — `chang14565001@gmail.com` 전용 무제한 골드·다이아 (2026-12-29 · 출시 전 제거)

- `game/js/ui.js` 의 `ADMIN_TEST_EMAILS = ['chang14565001@gmail.com']` 화이트리스트 한 줄. **출시 전 빈 배열 `[]` 로 바꾸면 자동 충전·설정 버튼·직접 호출(`adminRefillResources()` → `{ ok:false, reason:'ADMIN_ONLY' }`)이 모두 사라진다.**
- `isAdminTester()`: 서버 모드(`EclipseBackend.isServer()`) + Google 로그인 세션 이메일이 화이트리스트와 완전 일치(대소문자·공백 무시)할 때만 `true`. 게스트 · 비로그인 · 다른 계정 · 피클 미니앱 로컬 모드에서는 항상 `false` (UI 노출 0).
- 자동 충전 1회: 로그인 세션 확정 직후(`AUTH.start`) 와 새 게임/이어하기 직후 — 골드 `< 999,999,999` 이면 `999,999,999` 로, 다이아 `< 999,999` 이면 `999,999` 로 상향(`State.save()` + 헤더 갱신 + 토스트 `관리자 테스트: 골드·다이아 최대 충전`).
- 설정 모달 계정 섹션 아래 **관리자 테스트** 전용 Cinder 버튼 `[TEST] 골드·다이아 무제한 충전` → 클릭 즉시 `999,999,999 G` · `999,999 ◆` 리필.
- 검증: `chaos-v3-dev/admin_5001_test.py` (PASS 83 / FAIL 0 · 390/412/1280 audit) · 스크린샷 `downloads/eclipse_5001_admin_panel.png`.
- 테스트 APK(Chrome Custom Tabs/TWA 런처 `com.eclipsechronicle.test` · Google 로그인 통과용)는 `downloads/eclipse-chronicle-test.apk`.

### 방어구·악세 정체성 (2026-12-29 · `005_armor_identity.sql`)

- 갑옷 기본 피해 감소(`dmgReduce`): 일반 1티어 사슬 흉갑 +0 = 0.1% · 강화·등급 배율 상승 · **+15강 추가 피감 +10%** · 합산 상한 75%.
- 투구 마법 방어력(`mdef`, 고정 수치) · 방패 생명력 같은 티어 대비 3배+ · 부츠 4종 공속%.
- 반지 특화 3종 추가(질풍의 반지 · 생명의 반지 · 철벽의 반지) + 기존 4종 상향 → `item_pool` ring 풀을 005 에서 갱신(30종 · 도감 1,260/1,380).
- 몬스터 표시 레벨(`stageDisplayLvl`): 노멀 1→45(3-1≈18) · 하드 46→75 · 지옥 76→120 — **표시 전용**, `stage_config`·전투 스탯·XP·골드·드랍·권장 CP 무변경.

## 보안 요약

- 클라이언트는 어떤 테이블에도 직접 쓰기 불가(권한 회수 + RLS). 골드·경험치·드랍·강화 확률·거래 수수료는 전부 SECURITY DEFINER RPC 가 서버에서 재계산.
- AdMob 보상은 Google ECDSA 서명 검증 + `transaction_id UNIQUE`(리플레이 차단) + KST 일일 상한(골드 5 · 장비 5 · 스탯 1).
- 거래소: 장비 `item_id UNIQUE` · 메인 캐릭터 판매자당 활성 매물 1개(partial unique) · `trade_banned` 차단 · 고용 NPC 등록 차단.
- 공개 저장소에 비밀키·개인 세이브·백업 파일 없음(`.gitignore` 로 차단, `game/config.js` 는 배포 시 주입).
