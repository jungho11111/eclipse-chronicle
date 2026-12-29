/* =====================================================================
   tests/session_guard_test.ts — session-guard Edge Function 단위 테스트 (Deno)
   실행:  deno test -A tests/session_guard_test.ts
   ---------------------------------------------------------------------
   네트워크는 사용하지 않는다 (유저 검증 · service_role RPC 는 주입형 deps).
   IP 추출 우선순위 · SHA-256(`${IP_HASH_SALT}:${ip}`) 해시 · IP 원문 미노출 ·
   429 IP_LIMIT_EXCEEDED · 200 ok · 401/400/500 을 검증한다.
   ===================================================================== */
import {
  createDefaultDeps,
  extractClientIp,
  handleSessionGuard,
  hashClientIp,
  isValidIp,
  type ClaimRpcResult,
  type SessionGuardDeps,
} from '../supabase/functions/session-guard/index.ts';

const USER_ID = '11111111-2222-4333-8444-555555555555';
const SESSION_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const SALT = 'test-salt';
// python3 -c "import hashlib; print(hashlib.sha256(b'test-salt:203.0.113.7').hexdigest())"
const EXPECTED_HASH_TEST_SALT = 'b54adf864884d7fd64b4634cfd3e3ea2af99dccdf473468d9816a1ba5c2b5911';
const EXPECTED_HASH_OTHER = 'e6577cd36511413c7db7bda27c6c770b5a6e153fd6898cb5a26507a8f9d4ddba';
const RAW_IP = '203.0.113.7';
const LIMIT_MESSAGE = '동일 네트워크(IP)에서 최대 5개 계정까지만 동시 접속할 수 있습니다.';

interface Harness {
  deps: SessionGuardDeps;
  claims: Array<{ userId: string; sessionId: string; ipHash: string }>;
  logs: string[];
  getUsers: string[];
}

function makeHarness(over: Partial<SessionGuardDeps> = {}, claimResult?: (args: { userId: string; sessionId: string; ipHash: string }) => Promise<ClaimRpcResult> | ClaimRpcResult): Harness {
  const claims: Harness['claims'] = [];
  const logs: string[] = [];
  const getUsers: string[] = [];
  const deps: SessionGuardDeps = {
    salt: SALT,
    getUser: async (jwt) => {
      getUsers.push(jwt);
      return jwt === 'good-jwt' ? { id: USER_ID } : null;
    },
    claimSession: async (args) => {
      claims.push(args);
      if (claimResult) return await claimResult(args);
      return { ok: true, session_id: args.sessionId, active_ip_hash_set: true, active_count: 1, limit: 5 };
    },
    log: (message, detail) => logs.push(JSON.stringify({ msg: message, ...(detail || {}) })),
    ...over,
  };
  return { deps, claims, logs, getUsers };
}

function req(opts: { method?: string; headers?: Record<string, string>; body?: unknown; rawBody?: string } = {}): Request {
  const headers: Record<string, string> = { ...(opts.headers || {}) };
  if (opts.headers === undefined || !('authorization' in (opts.headers || {}))) headers['authorization'] = 'Bearer good-jwt';
  if (opts.body !== undefined || opts.rawBody !== undefined) headers['content-type'] = 'application/json';
  const body = opts.rawBody !== undefined ? opts.rawBody : (opts.body !== undefined ? JSON.stringify(opts.body) : undefined);
  return new Request('https://proj.supabase.co/functions/v1/session-guard', {
    method: opts.method || 'POST',
    headers,
    body,
  });
}

const GOOD_BODY = { action: 'claim', session_id: SESSION_ID };
const IP_HEADERS = { 'cf-connecting-ip': RAW_IP };

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}
function assertEquals(actual: unknown, expected: unknown, msg = ''): void {
  const a = JSON.stringify(actual), b = JSON.stringify(expected);
  if (a !== b) throw new Error(`${msg} expected ${b}, got ${a}`);
}

/* =====================================================================
   1. IP 검증 · 추출
   ===================================================================== */
Deno.test('ip: isValidIp — IPv4/IPv6 유효 · 형식 오류 거부', () => {
  for (const ok of ['1.2.3.4', '0.0.0.0', '255.255.255.255', '203.0.113.7', '::1', '2001:db8::1', 'fe80::1', '::ffff:203.0.113.7', '2001:0db8:85a3:0000:0000:8a2e:0370:7334']) {
    assert(isValidIp(ok), 'expected valid: ' + ok);
  }
  for (const bad of ['', '256.1.1.1', '1.2.3', '01.2.3.4', 'abc', '1.2.3.4;drop', '2001:db8:::1', 'gggg::1', '203.0.113.7,10.0.0.1', '1.2.3.4%eth0']) {
    assert(!isValidIp(bad), 'expected invalid: ' + bad);
  }
});

Deno.test('ip: extractClientIp — cf-connecting-ip → x-forwarded-for(첫 번째 유효 IP) → x-real-ip 우선순위', () => {
  assertEquals(extractClientIp(new Headers({ 'cf-connecting-ip': '198.51.100.9', 'x-forwarded-for': '203.0.113.7', 'x-real-ip': '192.0.2.1' })), '198.51.100.9', 'cf 우선');
  assertEquals(extractClientIp(new Headers({ 'cf-connecting-ip': 'garbage', 'x-forwarded-for': 'unknown, 203.0.113.7, 10.0.0.2', 'x-real-ip': '192.0.2.1' })), '203.0.113.7', 'xff 첫 유효 IP');
  assertEquals(extractClientIp(new Headers({ 'x-forwarded-for': 'bad, also-bad', 'x-real-ip': '192.0.2.1' })), '192.0.2.1', 'x-real-ip 폴백');
  assertEquals(extractClientIp(new Headers({ 'x-forwarded-for': '  2001:db8::5  ' })), '2001:db8::5', 'IPv6 xff');
  assertEquals(extractClientIp(new Headers({})), null, 'IP 없음 → null');
  assertEquals(extractClientIp(new Headers({ 'x-forwarded-for': 'nope', 'x-real-ip': 'nope' })), null, '유효 IP 없음 → null');
});

Deno.test('hash: SHA-256(`${IP_HASH_SALT}:${ip}`) 64자 소문자 hex — 외부 계산값과 일치', async () => {
  const h1 = await hashClientIp(RAW_IP, 'test-salt');
  assertEquals(h1, EXPECTED_HASH_TEST_SALT, 'salt=test-salt');
  assert(/^[0-9a-f]{64}$/.test(h1), '64자 소문자 hex');
  const h2 = await hashClientIp('198.51.100.23', 's3cr3t-salt');
  assertEquals(h2, EXPECTED_HASH_OTHER, 'salt=s3cr3t-salt');
  // 소금값이 바뀌면 해시가 달라진다
  const h3 = await hashClientIp(RAW_IP, 'other-salt');
  assert(h3 !== h1, '다른 salt → 다른 해시');
  // 같은 IP 라도 다른 IP 와 해시가 겹치지 않는다
  assert((await hashClientIp('203.0.113.8', 'test-salt')) !== h1, '다른 IP → 다른 해시');
});

/* =====================================================================
   2. CORS · 메서드 · 인증
   ===================================================================== */
Deno.test('http: OPTIONS 204 + CORS 헤더 · GET 405', async () => {
  const h = makeHarness();
  const pre = await handleSessionGuard(req({ method: 'OPTIONS', headers: { authorization: '' } }), h.deps);
  assertEquals(pre.status, 204, 'OPTIONS 204');
  assertEquals(pre.headers.get('access-control-allow-origin'), '*', 'allow-origin');
  assert((pre.headers.get('access-control-allow-methods') || '').includes('POST'), 'allow-methods POST');
  assert((pre.headers.get('access-control-allow-headers') || '').toLowerCase().includes('authorization'), 'allow-headers authorization');
  assertEquals(h.getUsers.length, 0, 'OPTIONS 는 유저 조회 없음');

  const get = await handleSessionGuard(req({ method: 'GET', headers: { authorization: '' } }), h.deps);
  assertEquals(get.status, 405, 'GET 405');
  assertEquals((await get.json()).reason, 'METHOD_NOT_ALLOWED', 'reason');
});

Deno.test('auth: Authorization 없음 → 401 · 잘못된 JWT → 401 · getUser 오류 → 500', async () => {
  const h = makeHarness();
  const r0 = await handleSessionGuard(req({ headers: { authorization: '' }, body: GOOD_BODY }), h.deps);
  assertEquals(r0.status, 401, 'no auth 401');
  assertEquals((await r0.json()).reason, 'UNAUTHORIZED', 'no auth reason');
  assertEquals(h.getUsers.length, 0, '토큰 없으면 getUser 호출 안 함');

  const r1 = await handleSessionGuard(req({ headers: { authorization: 'Bearer bad-jwt' }, body: GOOD_BODY }), h.deps);
  assertEquals(r1.status, 401, 'bad jwt 401');
  const b1 = await r1.json();
  assertEquals(b1.reason, 'UNAUTHORIZED', 'bad jwt reason');
  assert(String(b1.message).includes('만료'), '세션 만료 안내');

  const h2 = makeHarness({ getUser: async () => { throw new Error('auth down'); } });
  const r2 = await handleSessionGuard(req({ body: GOOD_BODY }), h2.deps);
  assertEquals(r2.status, 500, 'auth error 500');
  assertEquals((await r2.json()).reason, 'AUTH_ERROR', 'reason');
});

Deno.test('body: 잘못된 JSON 400 · action 오류 400 · session_id 비 UUID 400', async () => {
  const h = makeHarness();
  const r0 = await handleSessionGuard(req({ rawBody: '{not json' }), h.deps);
  assertEquals(r0.status, 400, 'bad json');
  assertEquals((await r0.json()).reason, 'BAD_REQUEST', 'bad json reason');

  const r1 = await handleSessionGuard(req({ body: { action: 'login', session_id: SESSION_ID } }), h.deps);
  assertEquals(r1.status, 400, 'bad action');
  assertEquals((await r1.json()).reason, 'BAD_ACTION', 'bad action reason');

  const r2 = await handleSessionGuard(req({ body: { action: 'claim', session_id: 'not-a-uuid' } }), h.deps);
  assertEquals(r2.status, 400, 'bad session id');
  assertEquals((await r2.json()).reason, 'BAD_SESSION_ID', 'bad session reason');

  assertEquals(h.claims.length, 0, 'RPC 는 호출되지 않음');
});

/* =====================================================================
   3. 정상 claim / heartbeat · 해시 전달 · 원문 IP 미노출
   ===================================================================== */
Deno.test('claim: 200 ok:true · 해시된 IP 만 RPC 로 전달 · 응답·로그에 원문 IP 없음', async () => {
  const h = makeHarness();
  const res = await handleSessionGuard(req({ headers: IP_HEADERS, body: GOOD_BODY }), h.deps);
  assertEquals(res.status, 200, 'status 200');
  assertEquals(res.headers.get('access-control-allow-origin'), '*', 'CORS on response');
  const body = await res.json();
  assertEquals(body.ok, true, 'ok true');
  assertEquals(body.action, 'claim', 'action');
  assertEquals(body.session_id, SESSION_ID, 'session_id');
  assertEquals(body.active_ip_hash_set, true, 'active_ip_hash_set');
  assertEquals(body.active_count, 1, 'active_count');
  assertEquals(body.limit, 5, 'limit');
  assertEquals(h.claims.length, 1, 'RPC once');
  assertEquals(h.claims[0], { userId: USER_ID, sessionId: SESSION_ID, ipHash: EXPECTED_HASH_TEST_SALT }, 'RPC 인자 = sha256(salt:ip)');
  // 원문 IP 는 응답·로그 어디에도 없음
  assert(!JSON.stringify(body).includes(RAW_IP), 'response has no raw IP');
  const logsText = h.logs.join('\n');
  assert(logsText.length > 0, 'logged something');
  assert(!logsText.includes(RAW_IP), 'logs have no raw IP');
  assert(logsText.includes(EXPECTED_HASH_TEST_SALT.slice(0, 8)), 'logs carry only hash prefix');
});

Deno.test('heartbeat: action=heartbeat 도 같은 RPC 로 전달되고 200 ok:true', async () => {
  const h = makeHarness({ salt: 's3cr3t-salt' });
  const res = await handleSessionGuard(req({ headers: { 'x-forwarded-for': 'unknown, 198.51.100.23' }, body: { action: 'heartbeat', session_id: SESSION_ID } }), h.deps);
  assertEquals(res.status, 200, 'status');
  const body = await res.json();
  assertEquals(body.ok, true, 'ok');
  assertEquals(body.action, 'heartbeat', 'action heartbeat');
  assertEquals(h.claims[0].ipHash, EXPECTED_HASH_OTHER, 'xff 첫 유효 IP 해시');
  assert(!h.logs.join('\n').includes('198.51.100.23'), 'no raw IP in logs');
});

/* =====================================================================
   4. 429 IP_LIMIT_EXCEEDED · 누락 IP · salt · RPC 오류
   ===================================================================== */
Deno.test('limit: IP_LIMIT_EXCEEDED → 429 + reason/limit/active_count/message 정확', async () => {
  const h = makeHarness({}, () => ({ ok: false, reason: 'IP_LIMIT_EXCEEDED', limit: 5, active_count: 5 }));
  const res = await handleSessionGuard(req({ headers: IP_HEADERS, body: GOOD_BODY }), h.deps);
  assertEquals(res.status, 429, '429');
  const body = await res.json();
  assertEquals(body, {
    ok: false,
    reason: 'IP_LIMIT_EXCEEDED',
    limit: 5,
    active_count: 5,
    message: LIMIT_MESSAGE,
  }, '429 body');
  assertEquals(res.headers.get('access-control-allow-origin'), '*', 'CORS on 429');
  assert(!JSON.stringify(body).includes(RAW_IP), 'no raw IP in 429 body');
  const logsText = h.logs.join('\n');
  assert(logsText.includes('session_guard.ip_limit_exceeded'), 'log event');
  assert(!logsText.includes(RAW_IP), 'no raw IP in logs');
});

Deno.test('limit: 응답 배치 — 5번째 계정까지 200 · 6번째 계정 429 (RPC active_count 그대로 반영)', async () => {
  let active = 0;
  const h = makeHarness({}, () => {
    if (active >= 5) return { ok: false, reason: 'IP_LIMIT_EXCEEDED', limit: 5, active_count: active };
    active += 1;
    return { ok: true, session_id: SESSION_ID, active_ip_hash_set: true, active_count: active, limit: 5 };
  });
  for (let i = 1; i <= 5; i++) {
    const okRes = await handleSessionGuard(req({ headers: IP_HEADERS, body: GOOD_BODY }), h.deps);
    assertEquals(okRes.status, 200, `account ${i} allowed`);
    assertEquals((await okRes.json()).active_count, i, `active_count ${i}`);
  }
  const sixth = await handleSessionGuard(req({ headers: IP_HEADERS, body: GOOD_BODY }), h.deps);
  assertEquals(sixth.status, 429, '6th account blocked');
  const sb = await sixth.json();
  assertEquals(sb.reason, 'IP_LIMIT_EXCEEDED', 'reason');
  assertEquals(sb.active_count, 5, 'active_count 5');
});

Deno.test('ip 없음: 유효 IP 헤더가 없으면 200 skipped NO_CLIENT_IP (차단하지 않음)', async () => {
  const h = makeHarness();
  const res = await handleSessionGuard(req({ headers: { authorization: 'Bearer good-jwt' }, body: GOOD_BODY }), h.deps);
  assertEquals(res.status, 200, 'status');
  const body = await res.json();
  assertEquals(body.ok, true, 'ok');
  assertEquals(body.skipped, true, 'skipped');
  assertEquals(body.reason, 'NO_CLIENT_IP', 'reason');
  assertEquals(h.claims.length, 0, 'RPC 미호출');
});

Deno.test('salt 없음: 500 SALT_MISSING · RPC 미호출', async () => {
  const h = makeHarness({ salt: '' });
  const res = await handleSessionGuard(req({ headers: IP_HEADERS, body: GOOD_BODY }), h.deps);
  assertEquals(res.status, 500, '500');
  assertEquals((await res.json()).reason, 'SALT_MISSING', 'reason');
  assertEquals(h.claims.length, 0, 'RPC 미호출');
});

Deno.test('RPC 오류: EC404 → 200 NO_PROFILE · EC400 → 400 · 그 밖 오류 → 500 RPC_ERROR', async () => {
  const errWith = (code: string, message = 'x') => { const e: any = new Error(message); e.code = code; return e; };

  const h404 = makeHarness({}, () => { throw errWith('EC404', '프로필을 찾을 수 없습니다'); });
  const r404 = await handleSessionGuard(req({ headers: IP_HEADERS, body: GOOD_BODY }), h404.deps);
  assertEquals(r404.status, 200, 'EC404 status');
  const b404 = await r404.json();
  assertEquals([b404.ok, b404.reason], [false, 'NO_PROFILE'], 'EC404 body');

  const h400 = makeHarness({}, () => { throw errWith('EC400', '세션 ID가 올바르지 않습니다'); });
  const r400 = await handleSessionGuard(req({ headers: IP_HEADERS, body: GOOD_BODY }), h400.deps);
  assertEquals(r400.status, 400, 'EC400 status');
  assertEquals((await r400.json()).reason, 'BAD_REQUEST', 'EC400 reason');

  const h500 = makeHarness({}, () => { throw errWith('HTTP_500', 'boom'); });
  const r500 = await handleSessionGuard(req({ headers: IP_HEADERS, body: GOOD_BODY }), h500.deps);
  assertEquals(r500.status, 500, 'other error status');
  assertEquals((await r500.json()).reason, 'RPC_ERROR', 'other error reason');
});

Deno.test('default deps: 환경변수에서 salt·URL·키를 읽는다 (IP_HASH_SALT 미설정이면 빈 salt)', () => {
  const d1 = createDefaultDeps({ SUPABASE_URL: 'https://p.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'srv', IP_HASH_SALT: 'abc' });
  assertEquals(d1.salt, 'abc', 'salt from env');
  const d2 = createDefaultDeps({ SUPABASE_URL: 'https://p.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'srv' });
  assertEquals(d2.salt, '', 'missing salt → empty string');
});
