/* =====================================================================
   supabase/functions/admob-ssv/index.ts — Deno Edge Function
   ---------------------------------------------------------------------
   AdMob SSV(Server-Side Verification) 콜백 수신 → 서명 검증 → 보상 지급

   흐름
     1) AdMob 이 GET <functions>/admob-ssv?<params>&signature=..&key_id=.. 호출
     2) parseSsvQuery 로 원본 query / 서명 대상 분리 + 형식 검증
     3) verifier-keys.json 공개키 캐시(TTL 6h, 최대 24h 권장 이내)로 ECDSA(SHA-256) 검증
     4) custom_data 에서 보상 종류(gold|gear|stat) 확인
     5) service_role 로 rpc_grant_ad_reward(p_user_id, p_tx_id, p_kind) 호출
        - transaction_id UNIQUE → 리플레이 차단 (중복이면 duplicate:true)
        - KST 날짜 기준 일일 상한: 골드 5 · 희귀 이상 장비 5 · 스탯 +1 1회
     6) Google 에 200 응답 (실패 시 4xx/5xx → Google 이 최대 5회 재시도)

   배포
     supabase functions deploy admob-ssv --no-verify-jwt
     (supabase/config.toml 의 [functions.admob-ssv] verify_jwt = false 와 동일)
     필요한 시크릿: 없음 — SUPABASE_URL · SUPABASE_SERVICE_ROLE_KEY 는 Edge Runtime 자동 제공.

   테스트
     tests/admob_ssv_test.ts 가 handleSsvRequest(req, deps) 를 주입형 deps 로 검증한다.
   ===================================================================== */
import {
  checkTimestamp,
  normalizeKind,
  parseSsvQuery,
  SsvError,
  SSV_KEY_URL,
  verifySsvSignature,
  type SsvKeys,
  type SsvPublicKey,
} from './ssv_core.ts';

export interface GrantRewardResult {
  ok: boolean;
  duplicate?: boolean;
  kind?: string;
  reward?: unknown;
  reward_date?: string;
  used?: number | null;
  cap?: number | null;
  error?: { code?: string; message?: string };
}

export interface SsvDeps {
  /** AdMob 공개키 목록. force=true 면 캐시를 무시하고 새로 받아온다. */
  fetchKeys(force?: boolean): Promise<SsvKeys>;
  /** rpc_grant_ad_reward 호출 (service_role). 실패 시 code 를 가진 Error 를 던질 수 있다. */
  grantReward(args: { userId: string; txId: string; kind: string }): Promise<GrantRewardResult>;
  now?(): number;
  allowedKinds?: string[];
  maxSkewMs?: number;
  log?(message: string, detail?: Record<string, unknown>): void;
}

const KEYS_TTL_MS = 6 * 60 * 60 * 1000; // 6시간 (Google 권장 캐시 상한 24시간 이내)
const KEYS_FORCE_MIN_INTERVAL_MS = 30 * 1000;

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

export async function handleSsvRequest(req: Request, deps: SsvDeps): Promise<Response> {
  const now = deps.now ? deps.now() : Date.now();
  const log = deps.log || (() => {});
  /* 018: rpc_grant_ad_reward 가 gem(다이아 +10) 보상을 지원하는데 allowedKinds 기본값에 빠져 있었다 */
  const allowedKinds = deps.allowedKinds || ['gold', 'gear', 'stat', 'gem'];

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return json(405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'GET only' } });
  }

  const url = new URL(req.url);
  const rawQuery = url.search.startsWith('?') ? url.search.slice(1) : url.search;

  // 1) 파싱 + 형식 검증
  let parsed;
  try {
    parsed = parseSsvQuery(rawQuery);
    checkTimestamp(parsed, now, deps.maxSkewMs);
  } catch (e) {
    if (e instanceof SsvError) {
      log('ssv.bad_request', { code: e.code, message: e.message });
      return json(e.status, { ok: false, error: { code: e.code, message: e.message } });
    }
    log('ssv.parse_error', { message: String(e) });
    return json(400, { ok: false, error: { code: 'BAD_REQUEST', message: 'invalid SSV callback' } });
  }

  // 2) 공개키 조회 (실패 시 503 → Google 재시도)
  let keys: SsvKeys;
  try {
    keys = await deps.fetchKeys(false);
  } catch (e) {
    log('ssv.keys_unavailable', { message: String(e) });
    return json(503, { ok: false, error: { code: 'KEYS_UNAVAILABLE', message: 'verifier keys unavailable' } });
  }
  if (!keys || !Array.isArray(keys.keys) || keys.keys.length === 0) {
    log('ssv.keys_empty');
    return json(503, { ok: false, error: { code: 'KEYS_UNAVAILABLE', message: 'no verifier keys' } });
  }

  // 3) ECDSA 서명 검증 (모르는 key_id 면 강제 재조회 후 1회 재시도 — 키 회전 대응)
  try {
    try {
      await verifySsvSignature(parsed, keys);
    } catch (e) {
      if (e instanceof SsvError && e.code === 'UNKNOWN_KEY_ID') {
        keys = await deps.fetchKeys(true);
        await verifySsvSignature(parsed, keys);
      } else {
        throw e;
      }
    }
  } catch (e) {
    if (e instanceof SsvError) {
      log('ssv.verify_failed', { code: e.code, key_id: parsed.keyId, tx: parsed.transactionId });
      return json(e.status, { ok: false, error: { code: e.code, message: e.message } });
    }
    log('ssv.verify_error', { message: String(e) });
    return json(403, { ok: false, error: { code: 'BAD_SIGNATURE', message: 'verification error' } });
  }

  // 4) 보상 종류 (custom_data = "gold" | "gear" | "stat" | "kind=gold")
  const kind = normalizeKind(parsed.customData, allowedKinds);
  if (!kind) {
    log('ssv.invalid_kind', { custom_data: parsed.customData, tx: parsed.transactionId });
    return json(400, {
      ok: false,
      error: { code: 'INVALID_KIND', message: 'custom_data must be one of ' + allowedKinds.join('/') },
    });
  }

  // 5) 서버 보상 지급 (service_role)
  try {
    const res = await deps.grantReward({
      userId: parsed.userId,
      txId: parsed.transactionId,
      kind,
    });
    if (res && res.ok === false) {
      const code = res.error?.code || 'GRANT_FAILED';
      log('ssv.grant_rejected', { code, tx: parsed.transactionId, user: parsed.userId, kind });
      return json(200, {
        ok: false,
        reason: code === 'DAILY_LIMIT' ? 'DAILY_LIMIT' : code === 'BAG_FULL' ? 'BAG_FULL' : 'REWARD_REJECTED',
        kind,
        tx: parsed.transactionId,
        error: res.error,
      });
    }
    const duplicate = res?.duplicate === true;
    log('ssv.granted', { tx: parsed.transactionId, user: parsed.userId, kind, duplicate });
    return json(200, {
      ok: true,
      duplicate,
      kind,
      tx: parsed.transactionId,
      reward: res?.reward ?? null,
      reward_date: res?.reward_date ?? null,
      used: res?.used ?? null,
      cap: res?.cap ?? null,
    });
  } catch (e) {
    const err = e as { code?: string; message?: string };
    const code = err?.code || '';
    // 일일 상한 초과 / 지급 거절 / 잘못된 요청 → Google 이 재시도해도 소용없으므로 200 으로 종료
    if (code === 'EC429') {
      log('ssv.daily_limit', { tx: parsed.transactionId, user: parsed.userId, kind });
      return json(200, { ok: false, reason: 'DAILY_LIMIT', kind, tx: parsed.transactionId });
    }
    if (code === 'EC409') {
      log('ssv.grant_rejected', { code, message: err?.message, tx: parsed.transactionId });
      return json(200, {
        ok: false,
        reason: 'REWARD_REJECTED',
        kind,
        tx: parsed.transactionId,
        error: { code, message: err?.message || '' },
      });
    }
    if (code === 'EC404') {
      // 프로필이 아직 없음(가입 직후) → 잠시 후 재시도하면 될 수 있으므로 404
      log('ssv.no_profile', { tx: parsed.transactionId, user: parsed.userId });
      return json(404, { ok: false, error: { code: 'NO_PROFILE', message: 'profile not found' } });
    }
    if (code === 'EC400') {
      log('ssv.bad_grant_args', { message: err?.message, tx: parsed.transactionId });
      return json(200, { ok: false, reason: 'BAD_REQUEST', kind, tx: parsed.transactionId });
    }
    // DB 장애/네트워크 오류 → 500 (Google 재시도)
    log('ssv.grant_error', { message: err?.message, code, tx: parsed.transactionId });
    return json(500, { ok: false, error: { code: 'GRANT_ERROR', message: 'reward grant failed' } });
  }
}

/* ---------------------------------------------------------------------
   기본 의존성 (실제 Supabase Edge Runtime)
   --------------------------------------------------------------------- */
class GrantError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export function createDefaultDeps(env: Record<string, string | undefined> = Deno.env.toObject()): SsvDeps {
  let cache: { keys: SsvKeys; fetchedAt: number } | null = null;
  const keyUrl = env['ADMOB_KEYS_URL'] || SSV_KEY_URL;

  const fetchKeys = async (force = false): Promise<SsvKeys> => {
    const t = Date.now();
    if (cache && !force && t - cache.fetchedAt < KEYS_TTL_MS) return cache.keys;
    if (cache && force && t - cache.fetchedAt < KEYS_FORCE_MIN_INTERVAL_MS) return cache.keys;
    const resp = await fetch(keyUrl, { signal: AbortSignal.timeout(5000) });
    if (!resp.ok) throw new Error(`verifier keys HTTP ${resp.status}`);
    const data = (await resp.json()) as SsvKeys;
    if (!data || !Array.isArray(data.keys) || data.keys.length === 0) {
      throw new Error('verifier keys payload is empty');
    }
    cache = { keys: data, fetchedAt: t };
    return data;
  };

  const grantReward = async (args: { userId: string; txId: string; kind: string }): Promise<GrantRewardResult> => {
    const base = env['SUPABASE_URL'];
    const key = env['SUPABASE_SERVICE_ROLE_KEY'];
    if (!base || !key) throw new GrantError('EC500', 'SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not configured');
    const resp = await fetch(`${base}/rest/v1/rpc/rpc_grant_ad_reward`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        apikey: key,
        authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({ p_user_id: args.userId, p_tx_id: args.txId, p_kind: args.kind }),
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
      throw new GrantError(code, message);
    }
    return body as unknown as GrantRewardResult;
  };

  return {
    fetchKeys,
    grantReward,
    log: (message, detail) => console.log(JSON.stringify({ msg: message, ...detail })),
  };
}

if (import.meta.main) {
  const deps = createDefaultDeps();
  Deno.serve((req) => handleSsvRequest(req, deps));
}

export type { SsvKeys, SsvPublicKey };
