# EclipseBackend 연동 가이드 (기존 chaos-v3 게임 → 실서버)

> 이 작업에서는 `chaos-v3/` 를 수정하지 않았다. 실제 오픈 때 아래처럼 **스크립트 2개만 앞에 붙이면** 된다.
> `EclipseBackend.mode === 'local'` 이면(설정 없음·미니앱 샌드박스·통신 차단) 아래 코드는 전부 건너뛰고
> 기존 로컬 게임 로직이 그대로 돈다. 모든 서버 메서드는 **예외를 던지지 않고** `{ok, ...}` 로 결과를 돌려준다.

## 1. 스크립트 로드 (index.html)

```html
<script src="config.js"></script>      <!-- client/config.example.js 복사 → 2줄 입력 -->
<script src="backend.js"></script>     <!-- client/backend.js -->
<!-- 기존 게임 스크립트 (data.js → state.js → ... → main.js) 그대로 -->
```

## 2. 구글 로그인

```js
// 로그인 버튼
const r = await EclipseBackend.signInWithGoogle();
// 웹: Supabase OAuth 페이지로 이동 → 돌아오면 URL 해시의 토큰을 getSession() 이 자동 흡수
// APK(Capacitor): window.Capacitor.Plugins.GoogleAuth(또는 window.EclipseGoogleAuth) 가 있으면
//                 네이티브 구글 로그인 → id_token → Supabase 세션 교환까지 자동

const s = await EclipseBackend.getSession();      // { ok, session:{ userId, email, expiresAt, accessToken } | null }
if (s.session) {
  const p = await EclipseBackend.getProfile();     // { ok, profile:{ nickname, gold, gems, level, ... } }
  if (!p.profile.nickname) await EclipseBackend.setNickname('정규');
}
await EclipseBackend.signOut();
```

## 3. 전투 (서버 권위: 세션 nonce → 보상 수령)

```js
async function startStageServer(stageIdx) {
  if (!EclipseBackend.isServer()) return null;          // 로컬 게임 그대로
  const r = await EclipseBackend.startBattle(stageIdx); // 서버 battle_sessions nonce 발급
  if (!r.ok) { UI.toast(r.error.message, 'bad'); return null; }
  return r.sessionId;                                    // 전투 시작 시 보관
}

// Battle.finish(victory) 에서 — 보상은 서버가 다시 굴린다(클라이언트 계산값을 신뢰하지 않음)
async function claimStageServer(sessionId, victory) {
  if (!EclipseBackend.isServer() || !sessionId) return null;
  const c = await EclipseBackend.claimStageReward(sessionId, victory);
  // c = { ok, firstClear, xpGain, goldGain, gemsGain, levelUp, level, statPoints, gold, gems,
  //       drops:[toLocalItem...], elapsedMs }  또는 { ok:false, error:{code,message} }
  // State.profile.gold = c.gold; State.profile.xp = c.xp; State.profile.level = c.level; ...
  // 클라이언트 파티 CP(State.cp())는 자동으로 p_party_cp 로 함께 전송된다.
  return c;
}
```

- 서버가 검증하는 것: 세션 소유자 · 1회성(`claimed`) · 30분 만료 · 최소 클리어 시간(스피드핵) ·
  잠긴 스테이지 · 비정상 전투력(권장 CP 대비).
- 치트가 의심되면 `cheat_flags` 에 기록되고 `{ ok:false, error:{ code:'EC422' | 'EC403' | 'EC409', message } }` 가 돌아온다.
  심각도 4 이상이면 `trade_banned = true` (거래소 이용 정지).

## 4. 강화 · 거래소

```js
const e = await EclipseBackend.enhanceItem(itemId, { useProtect: false });
// e.outcome: 'success' | 'kept' | 'destroyed' (+13 보호 없이 실패하면 destroyed)
// e.item 은 chaos-v3 item 객체와 같은 모양 (bonus/skill/baseKey/enh/grade...) → 그대로 State.inv 에 넣을 수 있다.

// ---- 장비 거래소 (v3 규칙: 영웅 등급 grade >= 3 만 등록) ----
await EclipseBackend.setItemEquipped(itemId, true);           // 거래소 등록 전 장착 해제 필요
const l  = await EclipseBackend.listItem(itemId, 5000);       // 100 ~ 99,999,999 G 정수 · { listingId, price, fee, net, ... }
// 일반(0)·매직(1)·희귀(2) 장비 → { ok:false, error:{ code:'HERO_GRADE_REQUIRED', message } }
const m  = await EclipseBackend.fetchMarketListings({ limit: 50 }); // [{ id, sellerNickname, price, item }]
const b  = await EclipseBackend.buyListing(l.listingId);      // 수수료 5%(최소 50 G) 공제 후 판매자 지급
await EclipseBackend.cancelListing(l.listingId);

// ---- 메인 캐릭터 거래소 (v3 최신 규칙: 주인공만 등록) ----
const heroSnap = { cls:'berserker', name:'광전사', title:'광폭의 근접 딜러', origin:'main', lvl:5, mul:null, tier:-1 };
const hl = await EclipseBackend.listMainHero(heroSnap, 5000); // 등록 수수료 5%(최소 50 G) 즉시 차감
// 고용 NPC 용병(origin 'npc'/'trade'/'hired' 등) → { ok:false, error:{ code:'MAIN_HERO_ONLY', message } }
const hml = await EclipseBackend.fetchHeroMarketListings({ limit: 50 }); // [{ id, sellerNickname, hero, price, fee, ... }]
const hb  = await EclipseBackend.buyHeroListing(hl.listingId); // 판매자는 가격 전액 수령(수수료는 등록 시 납부)
await EclipseBackend.cancelHeroListing(hl.listingId);          // 수수료 환불 없음 · hero 스냅샷 반환
```

- 거래소 오류: `HERO_GRADE_REQUIRED`(장비 등급 미달), `MAIN_HERO_ONLY`(NPC 용병), `EC400`(가격 범위/형식), `EC402`(골드·수수료 부족), `EC403`(거래정지),
  `EC409`(중복·장착 중·이미 판매/취소), `EC422`(비정상 전투). 모두 `{ ok:false, error:{ code, message } }` 로 돌아온다.
- 락 순서(데드락 방지): 장비 구매 `market_listings → items → profiles(id 오름차순)`, 메인 캐릭터 구매 `hero_market_listings → profiles(id 오름차순)`.

## 5. 광고 보상 (AdMob SSV)

```js
const ad = await EclipseBackend.requestAdReward('gold'); // 'gold' | 'gear' | 'stat'
// ① AdBridge.showRewarded (또는 config.adRewardHook / window.EclipseAds) 로 광고 표시
// ② 시청 완료 → AdMob SSV 콜백이 Edge Function(admob-ssv)으로 도착 → rpc_grant_ad_reward 지급
// ③ ad_rewards 테이블을 폴링해 지급 확인 → { ok:true, reward:{ gold } | { item } | { statPoints } }
//
// APK 에서는 광고 요청 객체에 SSV 옵션 두 개를 반드시 심는다 (config.js 의 adRewardHook 예시 참고):
//   ServerSideVerificationOptions.setUserId(session.userId)
//   ServerSideVerificationOptions.setCustomData(kind)   // "gold" | "gear" | "stat"
```

## 6. 로컬 폴백 규칙

| 상황 | `EclipseBackend.mode` | 메서드 반환 |
|---|---|---|
| `ECLIPSE_CONFIG` 없음 / URL·키 누락·오타 | `'local'` (`configError` 에 사유) | `{ ok:false, mode:'local', skipped:true, reason:'LOCAL_MODE' }` |
| 서버 헬스체크 실패 (피클 미니앱 등 외부 통신 차단) | `'local'` (`offline:true`) | `{ ok:false, mode:'local', skipped:true, reason:'OFFLINE' }` |
| 사용 중 네트워크 끊김 | 즉시 `'local'` 로 강등 | 같은 모양 (`offline:true`) |
| 정상 | `'server'` | 서버 결과 |

어떤 경우에도 `throw` 하지 않으므로, 게임 쪽은 `EclipseBackend.isServer()` 일 때만 서버 경로를 타면
기존 로컬 저장 게임과 100% 호환된다.
