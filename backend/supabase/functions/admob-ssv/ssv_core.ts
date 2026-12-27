/* =====================================================================
   ssv_core.ts — AdMob SSV(Server-Side Verification) 서명 검증 핵심 로직
   ---------------------------------------------------------------------
   Google 공식 문서 "Validate server-side verification (SSV) callbacks"
   (https://developers.google.com/admob/android/ssv) 의 Manual verification 절차를
   그대로 구현한다.

   1) 콜백 URL 의 query string 에서 마지막 두 파라미터는 항상
        &signature=<base64url(DER ECDSA sig)>&key_id=<숫자>
      순서다.
   2) 서명 대상(signedContent)은 '&signature=' 직전까지의 query string 원본이며,
      파라미터 순서·인코딩을 절대 바꾸지 않고 UTF-8 바이트 그대로 검증한다.
   3) 공개키 목록: https://gstatic.com/admob/reward/verifier-keys.json
      각 키: { keyId, pem, base64(SPKI DER) }  →  P-256 ECDSA, SHA-256, DER 서명.
   4) WebCrypto(subtle.verify)는 ECDSA 서명을 IEEE P1363(raw r||s 64바이트) 형식으로
      받으므로 DER → raw 변환 후 검증한다.
   ===================================================================== */

export const SSV_KEY_URL = 'https://gstatic.com/admob/reward/verifier-keys.json';

/** WebCrypto BufferSource 호환을 위한 바이트 타입 (TS 5.7+ typed-array 제네릭) */
export type Bytes = Uint8Array<ArrayBuffer>;

export interface SsvPublicKey {
  keyId: number | string;
  pem?: string;
  base64?: string;
}

export interface SsvKeys {
  keys: SsvPublicKey[];
}

export class SsvError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, message: string, status = 400) {
    super(message);
    this.name = 'SsvError';
    this.code = code;
    this.status = status;
  }
}

export interface ParsedSsv {
  /** 요청 전체 query string (선행 '?' 제외, 원본 그대로) */
  rawQuery: string;
  /** 서명 대상: '&signature=' 직전까지의 원본 query string */
  signedContent: string;
  /** 서명 값 (URL 인코딩 해제된 base64url DER) */
  signature: string;
  /** 공개키 식별자 (문자열) */
  keyId: string;
  /** signedContent 를 파싱한 콜백 파라미터들 */
  params: Record<string, string>;
  transactionId: string;
  timestampMs: number;
  userId: string;
  customData: string | null;
  rewardAmount: number | null;
  rewardItem: string | null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TX_RE = /^[A-Za-z0-9._-]{8,200}$/;

/* ---------------------------------------------------------------------
   파싱 + 기본 형식 검증
   --------------------------------------------------------------------- */
export function parseSsvQuery(rawQuery: string): ParsedSsv {
  let query = rawQuery || '';
  if (query.startsWith('?')) query = query.slice(1);
  if (!query) throw new SsvError('EMPTY_QUERY', 'missing query string', 400);

  // '&signature=' 위치 — 서명 대상은 그 직전까지의 원본 문자열
  const sigIdx = query.indexOf('&signature=');
  if (sigIdx <= 0) {
    throw new SsvError('MISSING_SIGNATURE', 'signature parameter is missing or not positioned correctly', 400);
  }
  const signedContent = query.slice(0, sigIdx);
  const tail = query.slice(sigIdx + 1); // "signature=...&key_id=..."
  const m = /^signature=([^&]+)&key_id=([^&]+)$/.exec(tail);
  if (!m) {
    throw new SsvError('MISSING_KEY_ID', 'signature must be followed by key_id as the last parameter', 400);
  }

  let signature: string;
  let keyId: string;
  try {
    signature = decodeURIComponent(m[1]);
    keyId = decodeURIComponent(m[2]);
  } catch {
    throw new SsvError('BAD_ENCODING', 'invalid percent-encoding in signature/key_id', 400);
  }
  if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(signature)) {
    throw new SsvError('BAD_SIGNATURE', 'signature is not valid base64url', 400);
  }
  if (!/^[A-Za-z0-9]+$/.test(keyId)) {
    throw new SsvError('BAD_KEY_ID', 'key_id is not valid', 400);
  }

  const usp = new URLSearchParams(signedContent);
  const params: Record<string, string> = {};
  for (const [k, v] of usp.entries()) params[k] = v;

  const tx = params['transaction_id'] || '';
  if (!TX_RE.test(tx)) {
    throw new SsvError('BAD_TRANSACTION_ID', 'transaction_id is missing or invalid', 400);
  }
  const tsRaw = params['timestamp'] || '';
  if (!/^\d{10,16}$/.test(tsRaw)) {
    throw new SsvError('BAD_TIMESTAMP', 'timestamp is missing or invalid', 400);
  }
  const timestampMs = Number(tsRaw);
  if (!Number.isFinite(timestampMs)) {
    throw new SsvError('BAD_TIMESTAMP', 'timestamp is not numeric', 400);
  }
  const userId = params['user_id'] || '';
  if (!UUID_RE.test(userId)) {
    throw new SsvError('BAD_USER_ID', 'user_id must be the Supabase auth uid (uuid)', 400);
  }
  const raRaw = params['reward_amount'];
  const rewardAmount = raRaw != null && raRaw !== '' && Number.isFinite(Number(raRaw)) ? Number(raRaw) : null;

  return {
    rawQuery: query,
    signedContent,
    signature,
    keyId,
    params,
    transactionId: tx,
    timestampMs,
    userId,
    customData: params['custom_data'] ?? null,
    rewardAmount,
    rewardItem: params['reward_item'] ?? null,
  };
}

/** 콜백 timestamp 신선도 검사 (기본 ±48시간). Google 재시도는 수 초 내에 끝난다. */
export function checkTimestamp(parsed: ParsedSsv, nowMs: number, maxSkewMs = 48 * 60 * 60 * 1000): void {
  if (Math.abs(nowMs - parsed.timestampMs) > maxSkewMs) {
    throw new SsvError('STALE_TIMESTAMP', 'SSV callback timestamp is too old or too far in the future', 400);
  }
}

/* ---------------------------------------------------------------------
   인코딩 유틸
   --------------------------------------------------------------------- */
export function decodeBase64UrlToBytes(input: string): Bytes {
  let s = input.trim().replace(/-/g, '+').replace(/_/g, '/');
  const mod = s.length % 4;
  if (mod === 1) throw new SsvError('BAD_SIGNATURE', 'invalid base64 length', 400);
  if (mod) s += '='.repeat(4 - mod);
  let bin: string;
  try {
    bin = atob(s);
  } catch {
    throw new SsvError('BAD_SIGNATURE', 'invalid base64 signature', 400);
  }
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function encodeBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeStandardBase64(input: string): Bytes {
  const clean = input.replace(/\s+/g, '');
  let bin: string;
  try {
    bin = atob(clean);
  } catch {
    throw new SsvError('BAD_PUBLIC_KEY', 'public key is not valid base64', 400);
  }
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function readDerLength(der: Uint8Array<ArrayBufferLike>, pos: { i: number }): number {
  let len = der[pos.i++];
  if (len & 0x80) {
    const n = len & 0x7f;
    if (n === 0 || n > 2 || pos.i + n > der.length) {
      throw new SsvError('BAD_SIGNATURE', 'invalid DER length encoding', 403);
    }
    len = 0;
    for (let k = 0; k < n; k++) len = (len << 8) | der[pos.i++];
  }
  return len;
}

/** DER(SEQUENCE{INTEGER r, INTEGER s}) → WebCrypto ECDSA 용 raw r||s (64바이트) */
export function derToRawSignature(der: Uint8Array<ArrayBufferLike>): Bytes {
  if (der.length < 8 || der[0] !== 0x30) {
    throw new SsvError('BAD_SIGNATURE', 'invalid DER signature (no SEQUENCE header)', 403);
  }
  const pos = { i: 1 };
  const seqLen = readDerLength(der, pos);
  if (pos.i + seqLen !== der.length) {
    throw new SsvError('BAD_SIGNATURE', 'invalid DER signature (length mismatch)', 403);
  }
  const readInt32 = (): Bytes => {
    if (der[pos.i++] !== 0x02) {
      throw new SsvError('BAD_SIGNATURE', 'invalid DER signature (expected INTEGER)', 403);
    }
    const len = readDerLength(der, pos);
    const start = pos.i;
    pos.i += len;
    if (pos.i > der.length || len === 0) {
      throw new SsvError('BAD_SIGNATURE', 'invalid DER signature (truncated INTEGER)', 403);
    }
    let s = start;
    let l = len;
    while (l > 1 && der[s] === 0) {
      s++;
      l--;
    }
    if (l > 32) {
      throw new SsvError('BAD_SIGNATURE', 'invalid DER signature (integer too large for P-256)', 403);
    }
    const out = new Uint8Array(32);
    out.set(der.subarray(s, s + l), 32 - l);
    return out;
  };
  const r = readInt32();
  const s = readInt32();
  if (pos.i !== der.length) {
    throw new SsvError('BAD_SIGNATURE', 'invalid DER signature (trailing bytes)', 403);
  }
  const raw = new Uint8Array(64);
  raw.set(r, 0);
  raw.set(s, 32);
  return raw;
}

/** raw r||s (64바이트) → DER. (테스트/문서용 — 서버 검증은 derToRawSignature 사용) */
export function encodeDerSignature(raw: Uint8Array<ArrayBufferLike>): Bytes {
  if (raw.length !== 64) throw new SsvError('BAD_SIGNATURE', 'raw signature must be 64 bytes', 400);
  const encInt = (b: Uint8Array<ArrayBufferLike>): Bytes => {
    let start = 0;
    while (start < b.length - 1 && b[start] === 0) start++;
    const body = Uint8Array.from(b.subarray(start));
    const pad = (body[0] & 0x80) !== 0 ? 1 : 0;
    const out = new Uint8Array(2 + pad + body.length);
    out[0] = 0x02;
    out[1] = pad + body.length;
    if (pad) out[2] = 0x00;
    out.set(body, 2 + pad);
    return out;
  };
  const r = encInt(raw.subarray(0, 32));
  const s = encInt(raw.subarray(32, 64));
  const out = new Uint8Array(2 + r.length + s.length);
  out[0] = 0x30;
  out[1] = r.length + s.length;
  out.set(r, 2);
  out.set(s, 2 + r.length);
  return out;
}

/* ---------------------------------------------------------------------
   공개키 검증
   --------------------------------------------------------------------- */
export function findKey(keys: SsvKeys, keyId: string): SsvPublicKey | undefined {
  if (!keys || !Array.isArray(keys.keys)) return undefined;
  return keys.keys.find((k) => String(k.keyId) === keyId);
}

export function publicKeyToSpkiBytes(key: SsvPublicKey): Bytes {
  if (typeof key.base64 === 'string' && key.base64.length > 0) {
    return decodeStandardBase64(key.base64);
  }
  if (typeof key.pem === 'string' && key.pem.length > 0) {
    const body = key.pem
      .replace(/-----BEGIN PUBLIC KEY-----/g, '')
      .replace(/-----END PUBLIC KEY-----/g, '')
      .replace(/\s+/g, '');
    return decodeStandardBase64(body);
  }
  throw new SsvError('BAD_PUBLIC_KEY', 'AdMob verifier key has no base64/pem field', 500);
}

export async function importAdsPublicKey(key: SsvPublicKey, subtle: SubtleCrypto = crypto.subtle): Promise<CryptoKey> {
  const spki = publicKeyToSpkiBytes(key);
  try {
    return await subtle.importKey('spki', spki, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  } catch {
    throw new SsvError('BAD_PUBLIC_KEY', 'failed to import AdMob verifier public key', 500);
  }
}

export async function verifySsvSignature(
  parsed: ParsedSsv,
  keys: SsvKeys,
  subtle: SubtleCrypto = crypto.subtle,
): Promise<{ keyId: string }> {
  const key = findKey(keys, parsed.keyId);
  if (!key) {
    throw new SsvError('UNKNOWN_KEY_ID', `no AdMob verifier key for key_id ${parsed.keyId}`, 400);
  }
  const cryptoKey = await importAdsPublicKey(key, subtle);

  const sigBytes = decodeBase64UrlToBytes(parsed.signature);
  // AdMob 은 DER(Distinguished Encoding) 서명을 보낸다. (이미 raw 64바이트인 경우도 허용)
  let rawSig: Bytes;
  if (sigBytes.length === 64 && sigBytes[0] !== 0x30) rawSig = sigBytes;
  else rawSig = derToRawSignature(sigBytes);

  const data = new TextEncoder().encode(parsed.signedContent);
  let ok = false;
  try {
    ok = await subtle.verify({ name: 'ECDSA', hash: { name: 'SHA-256' } }, cryptoKey, rawSig, data);
  } catch {
    ok = false;
  }
  if (!ok) {
    throw new SsvError('BAD_SIGNATURE', 'SSV signature verification failed', 403);
  }
  return { keyId: parsed.keyId };
}

/** custom_data 에서 보상 종류 추출 ("gold" 또는 "kind=gold&..." 형태 모두 허용) */
export function normalizeKind(customData: string | null, allowed: string[] = ['gold', 'gear', 'stat']): string | null {
  if (!customData) return null;
  let raw = customData.trim();
  if (!raw) return null;
  if (raw.includes('=')) {
    try {
      raw = new URLSearchParams(raw).get('kind') || '';
    } catch {
      return null;
    }
  }
  const kind = raw.trim().toLowerCase();
  return allowed.includes(kind) ? kind : null;
}
