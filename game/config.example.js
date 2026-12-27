/* =====================================================================
 *  game/config.example.js — 빈 기본 예시 (비밀값 없음)
 *
 *  · 실제 game/config.js 는 커밋하지 않는다(.gitignore).
 *    deploy-pages.yml 이 GitHub Pages 배포 직전에 Repository secrets
 *    (SUPABASE_URL · SUPABASE_ANON_KEY, anon/publishable 키만) 로 자동 생성한다.
 *  · config.js 가 없으면 EclipseBackend 는 자동으로 로컬 모드(mode:'local')로
 *    동작한다 — 기존 로컬 게임은 그대로 돌아간다.
 *  · 로컬에서 서버 모드를 시험하려면 이 파일을 game/config.js 로 복사해
 *    두 값을 채운 뒤, index.html 을 ?config=1 로 연다.
 * ===================================================================== */
window.ECLIPSE_CONFIG = {
  supabaseUrl: '',
  supabaseAnonKey: ''
};
