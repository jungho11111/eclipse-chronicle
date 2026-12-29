# 에클립스 크로니클 실서버 오픈 가이드 (딱 한 번, 5단계)

> 지금 이 폴더(`work_eclipse_backend/`)에는 **구글 로그인 + 치트 방어 4단계** 백엔드가 전부 준비돼 있다.
> 오픈할 때 아래 5단계만 순서대로 하면 된다. (예상 소요 20~30분, 전부 무료 플랜에서 가능)
>
> 준비물 파일
> - `supabase/migrations/001_eclipse_schema.sql` — 테이블·RLS·60스테이지/아이템풀 시드
> - `supabase/migrations/002_eclipse_rpcs.sql` — 서버 권위 RPC 14개 (보상·강화·거래소·광고지급·고용)
> - `supabase/migrations/003_pvp_tower.sql` — 결투장(PvP)·무한의 탑 50층·광폭화 (테이블 3종 + RPC 3종 + 상수, 2026-12-29)
> - `supabase/migrations/006_single_session.sql` — 1계정 1세션(profiles.active_session_id/at + rpc_claim_session·rpc_check_session)
> - `supabase/migrations/007_ip_limit.sql` — 동일 IP 5계정 동시 접속 제한(profiles.active_ip_hash + rpc_claim_session_with_ip·rpc_release_session [service_role 전용] + 상수 5/10)
> - `supabase/functions/admob-ssv/` — AdMob SSV 서명 검증 Edge Function (`index.ts` + `ssv_core.ts`)
> - `supabase/functions/session-guard/` — 동일 IP 세션 가드 Edge Function (`index.ts`) · 시크릿 `IP_HASH_SALT` 필요
> - `supabase/config.toml` — `admob-ssv` · `session-guard` JWT 검증 끄기 설정
> - `client/backend.js`, `client/config.example.js` — 게임에 붙이는 클라이언트 모듈

---

## 1단계. Supabase 무료 프로젝트 만들기

1. https://supabase.com → **Start your project** → GitHub(또는 이메일)로 로그인
2. **New project**
   - Name: `eclipse-chronicle`
   - Database Password: 아무거나 저장해 두기
   - Region: **Northeast Asia (Tokyo)** (한국에서 가장 가까움)
   - Plan: **Free**
3. 프로젝트가 열리면 왼쪽 **Project Settings → API**
   - **Project URL** 복사 → 예: `https://abcdefghijklmnop.supabase.co` (→ 5단계 `supabaseUrl`)
   - **anon / publishable** 키 복사 → `sb_publishable_...` 또는 `eyJ...` 긴 키 (→ 5단계 `supabaseAnonKey`)
   - ⚠️ `service_role` 키는 **절대 앱에 넣지 않는다.** Edge Function 이 자동으로 쓴다.

## 2단계. SQL 2개 실행 + Edge Function 배포

**① SQL 실행** — 왼쪽 **SQL Editor → New query**
1. `supabase/migrations/001_eclipse_schema.sql` 내용 전체를 붙여넣고 **Run** → `Success`
2. 새 query 를 열어 `supabase/migrations/002_eclipse_rpcs.sql` 내용 전체를 붙여넣고 **Run** → `Success`
3. 새 query 를 열어 `supabase/migrations/003_pvp_tower.sql` 내용 전체를 붙여넣고 **Run** → `Success`
4. 새 query 를 열어 `supabase/migrations/004_mail.sql` 내용 전체를 붙여넣고 **Run** → `Success`
5. 새 query 를 열어 `supabase/migrations/005_armor_identity.sql` 내용 전체를 붙여넣고 **Run** → `Success` (방어구·악세 정체성: item_pool 반지 3종 + armor/dmgReduce 상수 동기화)
6. 새 query 를 열어 `supabase/migrations/006_single_session.sql` 내용 전체를 붙여넣고 **Run** → `Success` (1계정 1세션: profiles.active_session_id/active_session_at + rpc_claim_session · rpc_check_session)
7. 새 query 를 열어 `supabase/migrations/007_ip_limit.sql` 내용 전체를 붙여넣고 **Run** → `Success` (동일 IP 5계정 동시 접속 제한: profiles.active_ip_hash + rpc_claim_session_with_ip · rpc_release_session [service_role 전용] + game_constants ip_max_concurrent_accounts=5 · ip_active_window_minutes=10)

> 확인: Table Editor 에 `profiles · items · market_listings · hero_market_listings · ad_rewards · cheat_flags · battle_sessions · stage_config(60행) · item_pool(36행) · game_constants` 가 보이면 성공.
> 두 파일은 **딱 한 번씩, 이 순서대로** 실행하면 된다 (재실행해도 안전하게 작성돼 있음).
>
> v3 최신 규칙이 반영돼 있다: 장비 거래소는 영웅 등급 이상(`grade >= 3`)만 등록(`HERO_GRADE_REQUIRED`), 가격 `100 ~ 99,999,999 G`, 수수료 5%(최소 50 G). 메인 캐릭터 거래소(`hero_market_listings`)는 고용 NPC 용병을 `MAIN_HERO_ONLY` 로 차단하고, 판매자당 활성 매물 1개 · 등록 수수료 즉시 차감(취소 시 환불 없음).

**② Edge Function 배포** (PC 터미널, Node.js 필요)
```bash
cd work_eclipse_backend
npx supabase login
npx supabase link --project-ref <Project URL 의 앞부분 abcdefghijklmnop>
npx supabase functions deploy admob-ssv --no-verify-jwt
```
- `--no-verify-jwt` 는 **필수**다. Google AdMob 콜백은 Supabase 로그인 토큰을 들고 오지 않기 때문이다.
  (대신 함수가 Google ECDSA 서명을 직접 검증하므로 위조 콜백은 403 으로 막힌다.)
- `supabase/config.toml` 에도 같은 설정이 들어 있다.
- 환경변수(시크릿)는 따로 넣을 게 없다 — `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` 는 자동 제공.
- 배포 주소가 최종 콜백 URL 이 된다:
  `https://<project-ref>.supabase.co/functions/v1/admob-ssv`

**③ 동일 IP 5계정 세션 가드 배포** (`007_ip_limit.sql` 실행 후)
```bash
# IP 해시 소금값(시크릿) — 임의의 긴 무작위 문자열. 바꾸면 기존 해시는 더 이상 매칭되지 않는다.
npx supabase secrets set IP_HASH_SALT=<임의의 긴 무작위 문자열>
npx supabase functions deploy session-guard --no-verify-jwt
```
- `--no-verify-jwt` 로 배포한다 — JWT 는 함수 안에서 `Authorization: Bearer <유저 JWT>` 로 직접 검증한다(미인증 401).
- IP 원문은 저장·로그하지 않고 `SHA-256(`${IP_HASH_SALT}:${ip}`)` 해시만 `profiles.active_ip_hash` 에 남긴다.
- 같은 IP 에서 최근 10분 안 활성 계정이 5개면 6번째 계정은 `429 IP_LIMIT_EXCEEDED` 로 차단된다.
- 배포 전(404)에는 클라이언트가 조용히 허용하고 하트비트를 멈춘다 — 웹 라이브 접속은 깨지지 않는다. **2026-12-29 실서버 적용(004~007) + `session-guard` 배포·검증(OPTIONS 204 · 무토큰 POST 401 · 실제 유저 세션 claim/heartbeat 200) 후 `backend/client/backend.js`(배포본 `game/backend.js`)의 `SESSION_GUARD_FAIL_CLOSED = true` 로 전환 완료.**
- `SUPABASE_URL` · `SUPABASE_SERVICE_ROLE_KEY` 는 Edge Runtime 이 자동 주입한다.

## 3단계. Google Cloud OAuth Client ID 등록 (구글 로그인)

1. https://console.cloud.google.com → 프로젝트 만들기(또는 선택)
2. **APIs & Services → OAuth 동의 화면**
   - User Type: **External** → 만들기
   - 앱 이름 `에클립스 크로니클`, 사용자 지원 이메일, 개발자 이메일 입력 → 저장
   - **범위(Scopes)**: `.../auth/userinfo.email`, `.../auth/userinfo.profile` 추가
   - (앱을 아직 테스트 중이면) **테스트 사용자**에 본인 구글 계정 추가
3. **APIs & Services → 사용자 인증 정보 → 사용자 인증 정보 만들기 → OAuth 클라이언트 ID**
   - 유형: **웹 애플리케이션**
   - 승인된 리디렉션 URI **(정확히 이 주소!)**:
     `https://<project-ref>.supabase.co/auth/v1/callback`
   - 만들고 나면 **클라이언트 ID / 클라이언트 보안 비밀**을 복사
4. Supabase Dashboard → **Authentication → Providers → Google**
   - Enabled 켜기 → Client ID / Client Secret 붙여넣기 → **Save**
5. Supabase Dashboard → **Authentication → URL Configuration**
   - **Site URL**: 게임을 올릴 주소 (예: `https://jungho11111.github.io/eclipse-chronicle/` 또는 내 도메인)
   - **Redirect URLs**: 게임 페이지 주소들 + APK 용 `capacitor://localhost`, `http://localhost` 추가 → Save
6. (APK 빌드할 때만) 같은 Google Cloud 에서 **Android** 클라이언트 ID 도 하나 만든다:
   - 패키지 이름: Capacitor 앱 ID (예: `com.jjanggyu.eclipse`)
   - SHA-1: signing keystore 지문 → `keytool -list -v -keystore ...`
   - 그 **웹 클라이언트 ID** 를 `config.js` 의 `googleWebClientId` 에 적으면 APK 구글 로그인이 동작한다.

## 4단계. AdMob SSV 콜백 URL 설정 (광고 보상 서버 검증)

1. https://admob.google.com → **앱 → 광고 단위 → 보상형 광고**
2. **서버 측 확인(Server-side verification, SSV)** 켜기
   - 콜백 URL: `https://<project-ref>.supabase.co/functions/v1/admob-ssv`
3. **앱(APK)에서 광고 요청 시 아래 두 옵션을 반드시 심는다** (없으면 보상이 400 으로 거절됨):
   ```kotlin
   rewardedAd.setServerSideVerificationOptions(
     ServerSideVerificationOptions.Builder()
       .setUserId(supabaseUserId)   // Supabase auth uid (uuid)
       .setCustomData(kind)         // "gold" | "gear" | "stat"
       .build()
   )
   ```
   → `client/config.example.js` 의 `adRewardHook` 예시에 그대로 연결돼 있다.
4. 확인 방법
   - AdMob UI 의 **SSV 테스트 도구**로 위 URL 에 테스트 콜백을 보내 `200 {ok:true}` 가 오는지 확인
   - 또는 아무 콜백이나 `curl "https://.../functions/v1/admob-ssv?..."` → 서명이 틀리면 **403** 이면 정상 동작 중

## 5단계. `config.js` 2줄 입력 → 게임에 연결

1. `client/config.example.js` 를 복사해 게임 폴더에 `config.js` 로 저장
2. **딱 2줄만** 채운다:
   ```js
   window.ECLIPSE_CONFIG = {
     supabaseUrl: 'https://abcdefghijklmnop.supabase.co',   // 1단계 Project URL
     supabaseAnonKey: 'sb_publishable_... 또는 eyJ...'       // 1단계 anon(publishable) 키
   };
   ```
3. `index.html` 에 게임 스크립트보다 **먼저** 두 줄 추가 (기존 게임 코드는 그대로 둔다):
   ```html
   <script src="config.js"></script>
   <script src="backend.js"></script>   <!-- work_eclipse_backend/client/backend.js 복사 -->
   <!-- 기존 data.js → state.js → ... → main.js -->
   ```
4. 확인: 브라우저 콘솔에서 `EclipseBackend.mode` → `'server'` 면 연결 완료.
   - 설정이 없거나 잘못됐거나 외부 통신이 막힌 환경(피클 미니앱)이면 자동으로 `'local'` 로 내려가 **기존 로컬 게임이 그대로** 돌아간다.
   - 실제 UI 연결 예시(전투·강화·거래소·광고)는 `client/INTEGRATION.md` 참고.

## 6단계. GitHub Pages 자동 배포 · 7일 무접속 정지 방지 (무료 플랜)

게임 저장소: **https://github.com/jungho11111/eclipse-chronicle** (public)

- **GitHub Pages 자동 배포**: `.github/workflows/deploy-pages.yml` — `main` 푸시 시 `game/` 폴더를 그대로 GitHub Pages 로 올린다.
  - 게임 주소: **https://jungho11111.github.io/eclipse-chronicle/**
  - `game/index.html` 이 아직 없으면 배포를 건너뛰고 성공(notice)으로 끝난다. `chaos-v3` 프론트(`index.html · style.css · js/ · assets/`)를 `game/` 에 동기화해 푸시하면 자동 배포된다.
  - Repository **Settings → Pages → Build and deployment → Source: GitHub Actions** 로 두면 된다.
  - **Repository secrets**(Settings → Secrets and variables → Actions)에 `SUPABASE_URL`, `SUPABASE_ANON_KEY` 를 넣으면 배포 시 `game/config.js` 가 자동 생성되어 게임이 바로 서버 모드로 연결된다. 시크릿이 없으면 로컬 모드로 동작한다. (`service_role` 키는 절대 넣지 않는다.)
- **7일 무접속 정지 방지**: Supabase Free 플랜은 7일 동안 요청이 없으면 프로젝트가 자동 일시정지된다.
  - `.github/workflows/supabase-keepalive.yml` 이 **3일마다 09:00 KST** (`0 0 */3 * *` UTC) + 수동 `workflow_dispatch` 로 `GET <SUPABASE_URL>/rest/v1/` 에 `apikey`·`Authorization: Bearer <SUPABASE_ANON_KEY>` 헤더로 경량 핑을 보낸다.
  - `SUPABASE_URL`·`SUPABASE_ANON_KEY` 시크릿이 없으면 핑 단계를 조용히 건너뛴다(워크플로 자체는 성공).
  - 시크릿을 넣은 뒤 Actions 탭에서 `supabase-keepalive` → **Run workflow** 로 한 번 수동 실행해 `HTTP 200` 을 확인하면 된다.
- 저장소에는 비밀키·개인 세이브가 절대 커밋되지 않는다(`.gitignore` 가 `.env*` · `*.key` · `backup*` · `state*.json` · `bk_*` · `config.js` · `node_modules/` 를 제외).

---

## 자주 막히는 곳 (체크리스트)

| 증상 | 원인 / 해결 |
|---|---|
| Google 콜백이 401 | `--no-verify-jwt` 없이 배포함 → 다시 `npx supabase functions deploy admob-ssv --no-verify-jwt` |
| 6번째 계정이 안 막힘 (`IP_LIMIT_EXCEEDED` 미발생) | ① `007_ip_limit.sql` 실행 여부 ② `session-guard` 배포 여부(`--no-verify-jwt`) ③ `IP_HASH_SALT` 시크릿 설정 여부 ④ 함수 로그에서 `session_guard.salt_missing`/`no_ip` 확인 |
| `session_guard.salt_missing` 로그 | `npx supabase secrets set IP_HASH_SALT=<긴 무작위 문자열>` 후 함수 재배포 |
| 구글 로그인 후 `redirect_uri_mismatch` | Google Cloud 에 `https://<project-ref>.supabase.co/auth/v1/callback` 가 정확히 등록됐는지, Supabase Redirect URLs 에 게임 주소가 있는지 확인 |
| 콘솔에 `EclipseBackend.configError: MISSING_ANON_KEY` | `config.js` 의 키가 비었거나 `service_role` 키를 넣음 → anon(publishable) 키로 |
| 광고 보상이 안 들어옴 | ① AdMob SSV 활성화·콜백 URL 확인 ② APK `setUserId`/`setCustomData` 누락(→ 400) ③ 하루 상한(골드 5·장비 5·스탯 1, KST 자정 리셋) ④ 가방 30칸 가득 |
| 거래소 등록이 `EC403` | 치트 탐지로 `trade_banned` 가 켜진 계정 (스피드핵·잠긴 스테이지 등) — `cheat_flags` 표에서 확인 |
| 장비 등록이 `HERO_GRADE_REQUIRED` | 일반(0)·매직(1)·희귀(2) 장비 — 영웅 등급(보라, grade 3) 이상만 거래소 등록 가능 |
| 메인 캐릭터 등록이 `MAIN_HERO_ONLY` | 고용한 NPC 용병 스냅샷 — 거래소에는 주인공(슬롯 0, `origin:'main'`)만 등록 가능 |
| 가격 오류 `EC400` | 가격은 `100 ~ 99,999,999 G` 정수만 허용 |
| 7일 뒤 Supabase 가 일시정지 | `supabase-keepalive.yml` 의 `SUPABASE_URL`·`SUPABASE_ANON_KEY` 시크릿 설정 + 수동 Run workflow 로 `HTTP 200` 확인 |
| 비용이 걱정되면 | Supabase Free: DB 500MB, Edge Function 50만 호출/월 — 광고 SSV 는 광고 1회당 1호출이라 넉넉하다 |

## 서버 보안 한 줄 요약

- 클라이언트는 `profiles`·`items`·`market_listings`·`ad_rewards` 등 **어떤 테이블에도 직접 쓰기를 못 한다** (권한 회수 + RLS 정책 없음).
- 골드·경험치·드랍·강화 확률·거래 수수료는 **전부 서버(SECURITY DEFINER RPC)가 다시 계산**한다.
- 스피드핵·중복 수령·잠긴 스테이지 클리어·비정상 CP·세션 탈취는 `cheat_flags` 에 기록되고, 심각하면 `trade_banned` 로 거래소 이용이 막힌다.
- 광고 보상은 **Google ECDSA 서명 검증 + `transaction_id` UNIQUE(리플레이 차단) + KST 일일 상한** 3중 잠금이다.
