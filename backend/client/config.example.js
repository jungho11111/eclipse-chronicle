/* =====================================================================
 *  client/config.example.js
 *  → 이 파일을 복사해 같은 폴더의 config.js 로 저장하고, 아래 2줄만 채운다.
 *
 *    <script src="config.js"></script>
 *    <script src="backend.js"></script>
 *    <script src="js/main.js"></script>   (기존 게임 스크립트보다 먼저)
 *
 *  이 파일이 없거나 supabaseUrl / supabaseAnonKey 가 비어 있으면
 *  EclipseBackend 는 자동으로 mode:'local' 로 동작한다 (기존 로컬 게임 그대로).
 * ===================================================================== */
window.ECLIPSE_CONFIG = {
  /* ① Supabase 프로젝트 URL (Project Settings → API) */
  supabaseUrl: 'https://YOUR-PROJECT-REF.supabase.co',

  /* ② Supabase anon(publishable) 키 — service_role 키를 넣으면 절대 안 된다! */
  supabaseAnonKey: 'sb_publishable_xxxxxxxxxxxxxxxxxxxx',

  /* ---------- 아래는 선택 사항 (비워 두면 기본값 사용) ---------- */

  /* 웹 구글 로그인 후 돌아올 주소 (기본: 현재 페이지) */
  redirectUrl: '',

  /* APK(Capacitor) 구글 로그인용 Web Client ID (웹 로그인만 쓸 땐 비워도 됨) */
  googleWebClientId: '',

  /* Edge Function 주소 (기본: https://<project>.supabase.co/functions/v1) */
  functionsUrl: '',

  /* signInWithGoogle() 호출 시 즉시 구글 로그인 페이지로 이동할지 (기본 true) */
  autoRedirect: true,

  /* 광고 SSV 보상이 서버에 도착할 때까지 기다리는 시간(ms) */
  adPollTimeoutMs: 20000,
  adPollIntervalMs: 1000,

  /* ---------- APK(AdMob) 연동 훅 — APK 빌드 때만 사용 ----------
     AdMob 광고를 띄우기 전에 SSV 옵션 두 개를 반드시 심어야 한다:
       ServerSideVerificationOptions
         .setUserId(uid)                → 콜백 user_id 로 전달
         .setCustomData(kind)           → 콜백 custom_data 로 전달 ("gold"|"gear"|"stat")
     아래 훅이 있으면 EclipseBackend.requestAdReward 가 AdBridge 대신 이 훅을 부른다.
     훅은 광고를 끝까지 시청했을 때 { completed:true }, 취소 시 { completed:false, cancelled:true } 를 돌려준다.

     adRewardHook: async function ({ kind, userId, customData, placement }) {
       return await window.EclipseAds.showRewarded({ customData, userId, placement });
     },
  */
};
