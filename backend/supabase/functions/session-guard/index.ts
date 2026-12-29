/* =====================================================================
   supabase/functions/session-guard/index.ts — Deno Edge Function
   ---------------------------------------------------------------------
   동일 IP 5계정 동시 접속 제한 (세션 가드)

   흐름
     1) Authorization: Bearer <유저 JWT> 검증 → 미인증 401
     2) 요청 바디 { action: 'claim' | 'heartbeat', session_id }
     3) 신뢰 헤더에서 클라이언트 IP 추출
          cf-connecting-ip → x-forwarded-for(첫 번째 유효 IP) → x-real-ip
     4) IP 원문은 절대 로그·저장하지 않는다.
        SHA-256(`${IP_HASH_SALT}:${ip}`) 64자 소문자 hex 만 만든다.
     5) service_role 로 rpc_claim_session_with_ip(p_user_id, p_session_id, p_ip_hash) 호출
          · 최근 10분 같은 IP 해시 활성 계정이 5개 이상이면
            → HTTP 429 { ok:false, reason:'IP_LIMIT_EXCEEDED', limit, active_count, message }
          · 통과하면 → HTTP 200 { ok:true, ... }
     6) 404/미배포·네트워크 오류는 클라이언트가 조용히 허용(fail-open)한다.
        서버가 429 IP_LIMIT_EXCEEDED 를 명시할 때만 강력 차단한다.

   배포
     supabase secrets set IP_HASH_SALT=<임의의 긴 무작위 문자열>
     supabase functions deploy session-guard --no-verify-jwt
     (JWT 는 함수 안에서 직접 검증한다. config.toml 의 [functions.session-guard] verify_jwt=false)
     SUPABASE_URL · SUPABASE_SERVICE_ROLE_KEY 는 Edge Runtime 자동 제공.

   테스트
     tests/session_guard_test.ts 가 handleSessionGuard(req, deps) 를 주입형 deps 로 검증한다.
   ===================================================================== */

const IP_LIMIT_MESSAGE = '동일 네트워크(IP)에서 최대 5개 계정까지만 동시 접속할 수 있습니다.';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HASH_RE = /^[0-9a-f]{64}$/;
const ACTIONS = ['claim', 'heartbeat'];

export interface ClaimRpcResult {
  ok?: boolean;
  reason?: string;
  limit?: number;
  active_count?: number;
  session_id?: string;
  active_ip_hash_set?: boolean;
  active_session_at?: string;
}

export interface SessionGuardDeps {
  /** IP 해시 소금값 (환경변수 IP_HASH_SALT). 비어 있으면 500 을 돌려준다. */
  salt: string;
  /** 유저 JWT 검증 → 유저 id 또는 null */
  getUser(jwt: string): Promise<{ id: string } | null>;
  /** service_role 로 rpc_claim_session_with_ip 호출. 실패 시 code 를 가진 Error 를 던질 수 있다. */
  claimSession(args: { userId: string; sessionId: string; ipHash: string }): Promise<ClaimRpcResult>;
  log?(message: string, detail?: Record<string, unknown>): void;
  now?(): number;
}

const CORS_HEADERS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-max-age': '86400',
};

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...CORS_HEADERS,
    },
  });
}

/* ---------- IPv4 / IPv6 형식 검증 ---------- */
export function isValidIp(raw: string): boolean {
  const s = String(raw || '').trim();
  if (!s || s.length > 64) return false;
  // IPv4 (0~255 × 4)
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(s)) {
    return s.split('.').every((o) => {
      const n = Number(o);
      return n >= 0 && n <= 255 && String(n) === o;
    });
  }
  // IPv6 (hex·콜론, 또는 IPv4-mapped ::ffff:a.b.c.d)
  if (s.includes(':')) {
    if (!/^[0-9a-fA-F:.]+$/.test(s)) return false;
    if (s.includes(':::')) return false;
    let main = s;
    let v4Groups = 0;
    if (s.includes('.')) {
      const idx = s.lastIndexOf(':');
      if (idx < 0) return false;
      const v4 = s.slice(idx + 1);
      if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(v4)) return false;
      if (!v4.split('.').every((o) => { const n = Number(o); return n >= 0 && n <= 255 && String(n) === o; })) return false;
      main = s.slice(0, idx);
      if (main.endsWith(':') && !main.endsWith('::')) return false;
      v4Groups = 2;
    }
    const countGroups = (seg: string): number => {
      if (!seg) return 0;
      const arr = seg.split(':');
      for (const g of arr) if (!/^[0-9a-fA-F]{1,4}$/.test(g)) return -1;
      return arr.length;
    };
    const halves = main.split('::');
    if (halves.length > 2) return false;
    if (halves.length === 2) {
      const a = countGroups(halves[0]);
      const b = countGroups(halves[1]);
      if (a < 0 || b < 0) return false;
      return a + b + v4Groups <= 7; // '::' 는 최소 1개 그룹을 압축한다
    }
    const a = countGroups(main);
    if (a < 0) return false;
    return a + v4Groups === 8;
  }
  return false;
}

/**
 * 신뢰 헤더에서 클라이언트 IP 를 고른다.
 *   cf-connecting-ip → x-forwarded-for(첫 번째 유효 IP) → x-real-ip
 * 유효한 IP 가 없으면 null.
 */
export function extractClientIp(headers: Headers): string | null {
  const cf = headers.get('cf-connecting-ip');
  if (cf && isValidIp(cf)) return cf.trim();

  const xff = headers.get('x-forwarded-for');
  if (xff) {
    for (const part of xff.split(',')) {
      const cand = part.trim();
      if (cand && isValidIp(cand)) return cand;
    }
  }

  const real = headers.get('x-real-ip');
  if (real && isValidIp(real)) return real.trim();

  return null;
}

/** SHA-256(`${salt}:${ip}`) → 64자 소문자 hex. 원문 IP 는 어디에도 남기지 않는다. */
export async function hashClientIp(ip: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${ip}`);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  let hex = '';
  for (let i = 0; i < digest.length; i++) hex += digest[i].toString(16).padStart(2, '0');
  return hex;
}

export async function handleSessionGuard(req: Request, deps: SessionGuardDeps): Promise<Response> {
  const log = deps.log || (() => {});

  // CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (req.method !== 'POST') {
    return json(405, { ok: false, reason: 'METHOD_NOT_ALLOWED', message: 'POST only' });
  }

  // 1) Authorization: Bearer <jwt>
  const authz = req.headers.get('authorization') || '';
  const m = /^Bearer\s+(\S+)$/i.exec(authz.trim());
  const jwt = m ? m[1] : '';
  if (!jwt) {
    return json(401, { ok: false, reason: 'UNAUTHORIZED', message: '로그인이 필요합니다.' });
  }

  let user: { id: string } | null = null;
  try {
    user = await deps.getUser(jwt);
  } catch (e) {
    log('session_guard.auth_error', { message: String((e as Error)?.message || e) });
    return json(500, { ok: false, reason: 'AUTH_ERROR', message: '사용자 확인에 실패했습니다.' });
  }
  if (!user || !user.id) {
    return json(401, { ok: false, reason: 'UNAUTHORIZED', message: '로그인 세션이 만료되었습니다. 다시 로그인해 주세요.' });
  }

  // 2) 바디 { action, session_id }
  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    return json(400, { ok: false, reason: 'BAD_REQUEST', message: '요청 본문이 올바르지 않습니다.' });
  }
  const action = typeof body?.action === 'string' ? body.action : '';
  const sessionId = typeof body?.session_id === 'string' ? body.session_id : '';
  if (!ACTIONS.includes(action)) {
    return json(400, { ok: false, reason: 'BAD_ACTION', message: 'action 은 claim 또는 heartbeat 여야 합니다.' });
  }
  if (!UUID_RE.test(sessionId)) {
    return json(400, { ok: false, reason: 'BAD_SESSION_ID', message: '세션 ID가 올바르지 않습니다.' });
  }

  // 3) IP 추출 + 해시 (원문 IP 는 로그·응답에 절대 넣지 않는다)
  const ip = extractClientIp(req.headers);
  if (!ip) {
    log('session_guard.no_ip', { user_id: user.id, action });
    return json(200, { ok: true, skipped: true, reason: 'NO_CLIENT_IP' });
  }
  const salt = typeof deps.salt === 'string' ? deps.salt : '';
  if (!salt) {
    log('session_guard.salt_missing', { user_id: user.id, action });
    return json(500, { ok: false, reason: 'SALT_MISSING', message: 'IP_HASH_SALT 시크릿이 설정되지 않았습니다.' });
  }
  const ipHash = await hashClientIp(ip, salt);
  if (!HASH_RE.test(ipHash)) {
    return json(500, { ok: false, reason: 'HASH_FAILED', message: 'IP 해시를 만들지 못했습니다.' });
  }
  const ipHashed = ipHash.slice(0, 8); // 로그에는 해시 앞 8자만 (원문 IP 없음)

  // 4) service_role RPC
  try {
    const res = await deps.claimSession({ userId: user.id, sessionId, ipHash });
    if (res && res.ok === false && res.reason === 'IP_LIMIT_EXCEEDED') {
      log('session_guard.ip_limit_exceeded', {
        user_id: user.id, action, ip_hash8: ipHashed,
        active_count: res.active_count ?? null, limit: res.limit ?? 5,
      });
      return json(429, {
        ok: false,
        reason: 'IP_LIMIT_EXCEEDED',
        limit: typeof res.limit === 'number' ? res.limit : 5,
        active_count: typeof res.active_count === 'number' ? res.active_count : null,
        message: IP_LIMIT_MESSAGE,
      });
    }
    if (res && res.ok === true) {
      log('session_guard.ok', {
        user_id: user.id, action, ip_hash8: ipHashed,
        active_count: res.active_count ?? null, limit: res.limit ?? 5,
      });
      return json(200, {
        ok: true,
        action,
        session_id: res.session_id || sessionId,
        active_ip_hash_set: res.active_ip_hash_set !== false,
        active_count: typeof res.active_count === 'number' ? res.active_count : null,
        limit: typeof res.limit === 'number' ? res.limit : 5,
      });
    }
    log('session_guard.rpc_rejected', { user_id: user.id, action, reason: res?.reason ?? null });
    return json(200, { ok: false, reason: res?.reason || 'REJECTED', message: '세션을 갱신하지 못했습니다.' });
  } catch (e) {
    const err = e as { code?: string; message?: string };
    const code = err?.code || '';
    if (code === 'EC404') {
      log('session_guard.no_profile', { user_id: user.id, action });
      return json(200, { ok: false, reason: 'NO_PROFILE', message: '프로필을 찾을 수 없습니다.' });
    }
    if (code === 'EC400') {
      log('session_guard.bad_request', { user_id: user.id, action, message: err?.message });
      return json(400, { ok: false, reason: 'BAD_REQUEST', message: err?.message || '잘못된 요청입니다.' });
    }
    log('session_guard.rpc_error', { user_id: user.id, action, message: err?.message || String(e) });
    return json(500, { ok: false, reason: 'RPC_ERROR', message: '세션 확인 중 오류가 발생했습니다.' });
  }
}

/* ---------------------------------------------------------------------
   기본 의존성 (실제 Supabase Edge Runtime)
   --------------------------------------------------------------------- */
class GuardRpcError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export function createDefaultDeps(env: Record<string, string | undefined> = Deno.env.toObject()): SessionGuardDeps {
  const base = env['SUPABASE_URL'] || '';
  const serviceKey = env['SUPABASE_SERVICE_ROLE_KEY'] || '';
  const anonKey = env['SUPABASE_ANON_KEY'] || serviceKey;

  const getUser = async (jwt: string): Promise<{ id: string } | null> => {
    if (!base) throw new Error('SUPABASE_URL not configured');
    const resp = await fetch(`${base}/auth/v1/user`, {
      method: 'GET',
      headers: { apikey: anonKey, authorization: `Bearer ${jwt}` },
      signal: AbortSignal.timeout(6000),
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as { id?: string };
    return data && typeof data.id === 'string' ? { id: data.id } : null;
  };

  const claimSession = async (args: { userId: string; sessionId: string; ipHash: string }): Promise<ClaimRpcResult> => {
    if (!base || !serviceKey) throw new GuardRpcError('EC500', 'SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not configured');
    const resp = await fetch(`${base}/rest/v1/rpc/rpc_claim_session_with_ip`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        apikey: serviceKey,
        authorization: `Bearer ${serviceKey}`,
      },
      body: JSON.stringify({ p_user_id: args.userId, p_session_id: args.sessionId, p_ip_hash: args.ipHash }),
      signal: AbortSignal.timeout(8000),
    });
    const text = await resp.text();
    let body: Record<string, unknown> = {};
    try {
      body = text ? JSON.parse(text) : {};
    } catch {
      body = {};
    }
    if (!resp.ok) {
      const code = typeof body.code === 'string' ? body.code : `HTTP_${resp.status}`;
      const message = typeof body.message === 'string' ? body.message : text.slice(0, 300);
      throw new GuardRpcError(code, message);
    }
    return body as ClaimRpcResult;
  };

  return {
    salt: env['IP_HASH_SALT'] || '',
    getUser,
    claimSession,
    log: (message, detail) => console.log(JSON.stringify({ msg: message, ...detail })),
  };
}

if (import.meta.main) {
  const deps = createDefaultDeps();
  Deno.serve((req) => handleSessionGuard(req, deps));
}
