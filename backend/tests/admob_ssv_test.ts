/* =====================================================================
   tests/admob_ssv_test.ts — AdMob SSV Edge Function 단위 테스트 (Deno)
   실행:  deno test -A tests/admob_ssv_test.ts
   ---------------------------------------------------------------------
   실제 WebCrypto P-256 키쌍을 만들어 Google 과 동일한 형식
   (&signature=<base64url(DER)>&key_id=<id>) 으로 서명한 콜백을 검증한다.
   네트워크는 사용하지 않는다 (키 목록·보상 지급은 주입형 deps).
   ===================================================================== */
import {
  encodeBase64Url,
  encodeDerSignature,
  derToRawSignature,
  normalizeKind,
  parseSsvQuery,
  SsvError,
  verifySsvSignature,
  type SsvKeys,
} from '../supabase/functions/admob-ssv/ssv_core.ts';
import { handleSsvRequest, type SsvDeps } from '../supabase/functions/admob-ssv/index.ts';

const KEY_ID = 3335741209;
const USER_A = '11111111-2222-4333-8444-555555555555';
const USER_B = '99999999-8888-4777-8666-555555555555';

/* ---------- 테스트용 P-256 키쌍 & 공개키 JSON (Google verifier-keys.json 형식) ---------- */
const serverKeys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const serverSpki = new Uint8Array(await crypto.subtle.exportKey('spki', serverKeys.publicKey));
const serverPubB64 = btoa(String.fromCharCode(...serverSpki));
const KEYS: SsvKeys = {
  keys: [
    {
      keyId: KEY_ID,
      base64: serverPubB64,
      pem: `-----BEGIN PUBLIC KEY-----\n${serverPubB64}\n-----END PUBLIC KEY-----`,
    },
  ],
};

const otherKeys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);

interface CallbackFields {
  ad_network?: string;
  ad_unit?: string;
  custom_data?: string;
  reward_amount?: string;
  reward_item?: string;
  timestamp?: string;
  transaction_id?: string;
  user_id?: string;
}

function defaultFields(over: Partial<CallbackFields> = {}): CallbackFields {
  return {
    ad_network: '5450213213286189855',
    ad_unit: '2747237135',
    custom_data: 'gold',
    reward_amount: '1',
    reward_item: 'gold',
    timestamp: String(Date.now()),
    transaction_id: '18fa792de1bca816048293fc71035638',
    user_id: USER_A,
    ...over,
  };
}

function toQuery(fields: CallbackFields): string {
  return Object.keys(fields)
    .filter((k) => fields[k as keyof CallbackFields] !== undefined)
    .sort()
    .map((k) => `${k}=${encodeURIComponent(fields[k as keyof CallbackFields] as string)}`)
    .join('&');
}

async function signQuery(signedContent: string, signKey: CryptoKey = serverKeys.privateKey): Promise<{ der: Uint8Array; raw: Uint8Array }> {
  const raw = new Uint8Array(
    await crypto.subtle.sign({ name: 'ECDSA', hash: { name: 'SHA-256' } }, signKey, new TextEncoder().encode(signedContent)),
  );
  return { der: encodeDerSignature(raw), raw };
}

async function buildCallbackUrl(
  fields: CallbackFields = defaultFields(),
  opts: { signKey?: CryptoKey; keyId?: number | string; signedOverride?: string; rawSig?: boolean } = {},
): Promise<string> {
  const signedContent = toQuery(fields);
  const { der, raw } = await signQuery(opts.signedOverride ?? signedContent, opts.signKey);
  const sig = encodeBase64Url(opts.rawSig ? raw : der);
  const keyId = opts.keyId ?? KEY_ID;
  const base = 'https://project.supabase.co/functions/v1/admob-ssv';
  return `${base}?${opts.signedOverride ?? signedContent}&signature=${sig}&key_id=${keyId}`;
}

function makeDeps(over: Partial<SsvDeps> = {}): SsvDeps & { grants: any[]; keyCalls: boolean[] } {
  const grants: any[] = [];
  const keyCalls: boolean[] = [];
  const deps: SsvDeps & { grants: any[]; keyCalls: boolean[] } = {
    fetchKeys: async (force = false) => {
      keyCalls.push(force);
      return KEYS;
    },
    grantReward: async (args) => {
      grants.push(args);
      return { ok: true, duplicate: false, kind: args.kind, reward: { gold: 2000 }, reward_date: '2026-12-27', used: 1, cap: 5 };
    },
    now: () => Date.now(),
    log: () => {},
    grants,
    keyCalls,
    ...over,
  };
  return deps;
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}
function assertEquals(actual: unknown, expected: unknown, msg = ''): void {
  const a = JSON.stringify(actual), b = JSON.stringify(expected);
  if (a !== b) throw new Error(`${msg} expected ${b}, got ${a}`);
}

/* =====================================================================
   1. ssv_core — 파싱 / DER 변환 / 서명 검증
   ===================================================================== */
Deno.test('core: parseSsvQuery — 원본 query 와 서명 대상(직전까지) 분리', async () => {
  const fields = defaultFields({ custom_data: 'gear', transaction_id: 'abcdef0123456789' });
  const url = await buildCallbackUrl(fields);
  const rawQuery = new URL(url).search.slice(1);
  const p = parseSsvQuery(rawQuery);
  assertEquals(p.signedContent, toQuery(fields), 'signedContent');
  assertEquals(p.keyId, String(KEY_ID), 'keyId');
  assertEquals(p.transactionId, 'abcdef0123456789', 'tx');
  assertEquals(p.userId, USER_A, 'user');
  assertEquals(p.customData, 'gear', 'customData');
  assertEquals(p.rewardAmount, 1, 'rewardAmount');
  assertEquals(p.rewardItem, 'gold', 'rewardItem');
  assert(p.rawQuery.startsWith('ad_network='), 'rawQuery intact');
});

Deno.test('core: parseSsvQuery — signature/key_id 가 마지막 두 파라미터가 아니면 거부', () => {
  // signature 자체가 없음
  const q0 = `ad_unit=1&transaction_id=abcdef0123456789&timestamp=${Date.now()}&user_id=${USER_A}&custom_data=gold&key_id=1`;
  let err0: SsvError | null = null;
  try { parseSsvQuery(q0); } catch (e) { err0 = e as SsvError; }
  assert(err0 instanceof SsvError && err0.code === 'MISSING_SIGNATURE', 'expected MISSING_SIGNATURE, got ' + err0?.code);

  // signature 는 있지만 key_id 가 뒤따르지 않음 (순서 위반)
  const q = `ad_unit=1&transaction_id=abcdef0123456789&timestamp=${Date.now()}&user_id=${USER_A}&custom_data=gold&key_id=1&signature=AAAA`;
  let err: SsvError | null = null;
  try { parseSsvQuery(q); } catch (e) { err = e as SsvError; }
  assert(err instanceof SsvError && err.code === 'MISSING_KEY_ID', 'expected MISSING_KEY_ID, got ' + err?.code);

  // signature 뒤에 key_id 외의 추가 파라미터
  let err2: SsvError | null = null;
  try { parseSsvQuery('ad_unit=1&signature=AAAA&key_id=1&extra=1'); } catch (e) { err2 = e as SsvError; }
  assert(err2 instanceof SsvError && err2.code === 'MISSING_KEY_ID', 'expected MISSING_KEY_ID for trailing params');
});

Deno.test('core: parseSsvQuery — 잘못된 user_id(비 uuid) · transaction_id · timestamp 거부', () => {
  const cases: Array<[string, string]> = [
    [`ad_unit=1&custom_data=gold&timestamp=${Date.now()}&transaction_id=abcdef0123456789&user_id=not-a-uuid`, 'BAD_USER_ID'],
    [`ad_unit=1&custom_data=gold&timestamp=${Date.now()}&transaction_id=short&user_id=${USER_A}`, 'BAD_TRANSACTION_ID'],
    [`ad_unit=1&custom_data=gold&timestamp=abc&transaction_id=abcdef0123456789&user_id=${USER_A}`, 'BAD_TIMESTAMP'],
  ];
  for (const [q, code] of cases) {
    let err: SsvError | null = null;
    try { parseSsvQuery(q + '&signature=AAAA&key_id=1'); } catch (e) { err = e as SsvError; }
    assert(err instanceof SsvError && err.code === code, `expected ${code}, got ${err?.code}`);
  }
});

Deno.test('core: DER ↔ raw(r||s) 변환 — 선행 0 패딩·상위비트 케이스 포함 왕복 일치', () => {
  const samples: Uint8Array[] = [
    new Uint8Array(64).fill(1),
    new Uint8Array(64).map((_, i) => (i < 32 ? (i === 0 ? 0x80 : 0x11) : i === 32 ? 0xff : 0x22)), // high-bit r/s → DER 에 0x00 패딩
    new Uint8Array(64).map((_, i) => (i < 31 ? 0 : i === 31 ? 0x7f : 0x00)), // r 선행 0 다수
  ];
  for (const raw of samples) {
    const der = encodeDerSignature(raw);
    assert(der[0] === 0x30, 'DER SEQUENCE');
    const back = derToRawSignature(der);
    assertEquals(Array.from(back), Array.from(raw), 'DER→raw round trip');
  }
  let err: SsvError | null = null;
  try { derToRawSignature(new Uint8Array([0x31, 1, 2, 3])); } catch (e) { err = e as SsvError; }
  assert(err?.code === 'BAD_SIGNATURE', 'non-DER rejected');
});

Deno.test('core: 정상 서명(DER·base64url) 검증 성공', async () => {
  const url = await buildCallbackUrl();
  const p = parseSsvQuery(new URL(url).search.slice(1));
  const r = await verifySsvSignature(p, KEYS);
  assertEquals(r.keyId, String(KEY_ID), 'verified keyId');
});

Deno.test('core: raw 64바이트 서명(base64url)도 검증 성공', async () => {
  const url = await buildCallbackUrl(defaultFields(), { rawSig: true });
  const p = parseSsvQuery(new URL(url).search.slice(1));
  const r = await verifySsvSignature(p, KEYS);
  assertEquals(r.keyId, String(KEY_ID));
});

Deno.test('core: 변조된 파라미터 → BAD_SIGNATURE(403)', async () => {
  const fields = defaultFields();
  const signed = toQuery(fields);
  const tampered = signed.replace('reward_amount=1', 'reward_amount=999');
  const url = await buildCallbackUrl(fields, { signedOverride: signed });
  const rawQuery = new URL(url).search.slice(1).replace('reward_amount=1', 'reward_amount=999');
  // 서명 대상이 바뀌었으므로 원본 서명으로는 검증 실패해야 한다
  const p = parseSsvQuery(rawQuery);
  assertEquals(p.signedContent, tampered);
  let err: SsvError | null = null;
  try { await verifySsvSignature(p, KEYS); } catch (e) { err = e as SsvError; }
  assert(err instanceof SsvError && err.code === 'BAD_SIGNATURE' && err.status === 403, 'tamper rejected, got ' + err?.code);
});

Deno.test('core: 다른 키로 서명 / 모르는 key_id → 실패', async () => {
  const url1 = await buildCallbackUrl(defaultFields(), { signKey: otherKeys.privateKey });
  let err: SsvError | null = null;
  try { await verifySsvSignature(parseSsvQuery(new URL(url1).search.slice(1)), KEYS); } catch (e) { err = e as SsvError; }
  assert(err?.code === 'BAD_SIGNATURE', 'wrong key rejected');

  const url2 = await buildCallbackUrl(defaultFields(), { keyId: 123456 });
  let err2: SsvError | null = null;
  try { await verifySsvSignature(parseSsvQuery(new URL(url2).search.slice(1)), KEYS); } catch (e) { err2 = e as SsvError; }
  assert(err2?.code === 'UNKNOWN_KEY_ID', 'unknown key id');
});

Deno.test('core: normalizeKind — "gold" / "kind=gear&x=1" / 잘못된 값', () => {
  assertEquals(normalizeKind('gold'), 'gold');
  assertEquals(normalizeKind(' kind=GEAR '), 'gear');
  assertEquals(normalizeKind('kind=stat&v=1'), 'stat');
  assertEquals(normalizeKind('gems'), null);
  assertEquals(normalizeKind(null), null);
  assertEquals(normalizeKind(''), null);
});

/* =====================================================================
   2. handleSsvRequest — HTTP 흐름
   ===================================================================== */
Deno.test('http: 정상 콜백 → 200 {ok:true, kind:gold} + grantReward 1회 호출', async () => {
  const url = await buildCallbackUrl(defaultFields({ custom_data: 'gold', transaction_id: 'a1b2c3d4e5f60718' }));
  const deps = makeDeps();
  const res = await handleSsvRequest(new Request(url, { method: 'GET' }), deps);
  assertEquals(res.status, 200, 'status');
  const body = await res.json();
  assertEquals([body.ok, body.duplicate, body.kind, body.tx], [true, false, 'gold', 'a1b2c3d4e5f60718'], 'body');
  assertEquals(deps.grants.length, 1, 'grant called once');
  assertEquals(deps.grants[0], { userId: USER_A, txId: 'a1b2c3d4e5f60718', kind: 'gold' }, 'grant args');
});

Deno.test('http: 리플레이(같은 transaction_id) → grantReward 가 duplicate:true → 200 duplicate:true', async () => {
  const url = await buildCallbackUrl(defaultFields({ custom_data: 'gear', transaction_id: 'ffffffff00001111' }));
  const deps = makeDeps({
    grantReward: async (args) => ({ ok: true, duplicate: true, kind: args.kind, reward: { gold: 2000 }, reward_date: '2026-12-27', used: null, cap: null }),
  });
  const res = await handleSsvRequest(new Request(url), deps);
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals([body.ok, body.duplicate, body.kind], [true, true, 'gear'], 'duplicate replay');
});

Deno.test('http: 일일 상한 초과(EC429) → 200 {ok:false, reason:DAILY_LIMIT} (재시도 종료)', async () => {
  const url = await buildCallbackUrl(defaultFields({ custom_data: 'stat', transaction_id: 'd1e2f3a4b5c60718' }));
  const deps = makeDeps({
    grantReward: async () => { const e: any = new Error('오늘의 광고 보상 횟수를 모두 사용했습니다'); e.code = 'EC429'; throw e; },
  });
  const res = await handleSsvRequest(new Request(url), deps);
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals([body.ok, body.reason, body.kind], [false, 'DAILY_LIMIT', 'stat'], 'daily limit');
});

Deno.test('http: 지급 거절 EC409(가방 가득) → 200 REWARD_REJECTED / DB 장애 → 500 (Google 재시도)', async () => {
  const url = await buildCallbackUrl(defaultFields({ custom_data: 'gear', transaction_id: '1122334455667788' }));
  const deps1 = makeDeps({
    grantReward: async () => { const e: any = new Error('가방이 가득 찼습니다'); e.code = 'EC409'; throw e; },
  });
  const res1 = await handleSsvRequest(new Request(url), deps1);
  assertEquals(res1.status, 200);
  assertEquals((await res1.json()).reason, 'REWARD_REJECTED', 'rejected');

  const deps2 = makeDeps({ grantReward: async () => { throw new Error('connection reset'); } });
  const res2 = await handleSsvRequest(new Request(url), deps2);
  assertEquals(res2.status, 500, 'transient error → 500');
});

Deno.test('http: 모르는 key_id → fetchKeys(true) 강제 재조회 후 1회 재시도', async () => {
  const url = await buildCallbackUrl(defaultFields({ transaction_id: 'aaaabbbbcccc1111' }), { keyId: 777777 });
  const rotated: SsvKeys = {
    keys: [...KEYS.keys, { keyId: 777777, base64: serverPubB64 }],
  };
  const calls: boolean[] = [];
  const deps = makeDeps({
    fetchKeys: async (force = false) => {
      calls.push(force);
      return force ? rotated : KEYS;
    },
  });
  const res = await handleSsvRequest(new Request(url), deps);
  assertEquals(res.status, 200, 'status after key refresh');
  assertEquals(calls, [false, true], 'force refetch attempted');
  assertEquals((await res.json()).ok, true);
});

Deno.test('http: 위조 서명 → 403, grantReward 미호출', async () => {
  const url = (await buildCallbackUrl(defaultFields())).replace('reward_amount=1', 'reward_amount=2');
  const deps = makeDeps();
  const res = await handleSsvRequest(new Request(url), deps);
  assertEquals(res.status, 403, 'status');
  assertEquals(deps.grants.length, 0, 'no grant on forged callback');
  assertEquals((await res.json()).error.code, 'BAD_SIGNATURE');
});

Deno.test('http: 잘못된 custom_data · 오래된 timestamp · POST · 키 조회 실패 → 각각 400/400/405/503', async () => {
  const urlKind = await buildCallbackUrl(defaultFields({ custom_data: 'gems', transaction_id: '0f0f0f0f0f0f0f0f' }));
  const r1 = await handleSsvRequest(new Request(urlKind), makeDeps());
  assertEquals(r1.status, 400, 'bad kind');
  assertEquals((await r1.json()).error.code, 'INVALID_KIND');

  const old = String(Date.now() - 49 * 3600 * 1000);
  const urlOld = await buildCallbackUrl(defaultFields({ timestamp: old, transaction_id: '1f1f1f1f1f1f1f1f' }));
  const r2 = await handleSsvRequest(new Request(urlOld), makeDeps());
  assertEquals(r2.status, 400, 'stale timestamp');
  assertEquals((await r2.json()).error.code, 'STALE_TIMESTAMP');

  const urlOk = await buildCallbackUrl(defaultFields({ transaction_id: '2f2f2f2f2f2f2f2f' }));
  const r3 = await handleSsvRequest(new Request(urlOk, { method: 'POST', body: 'x' }), makeDeps());
  assertEquals(r3.status, 405, 'POST rejected');

  const depsFail = makeDeps({ fetchKeys: async () => { throw new Error('network down'); } });
  const r4 = await handleSsvRequest(new Request(urlOk), depsFail);
  assertEquals(r4.status, 503, 'keys unavailable → 503');

  const depsEmpty = makeDeps({ fetchKeys: async () => ({ keys: [] }) });
  const r5 = await handleSsvRequest(new Request(urlOk), depsEmpty);
  assertEquals(r5.status, 503, 'empty keys → 503');
});

Deno.test('http: user_id 가 uuid 가 아니면 400 (grantReward 미호출)', async () => {
  // 서명은 정상이지만 user_id 형식이 잘못된 경우
  const url = await buildCallbackUrl(defaultFields({ user_id: 'user-123', transaction_id: '3f3f3f3f3f3f3f3f' }));
  const deps = makeDeps();
  const res = await handleSsvRequest(new Request(url), deps);
  assertEquals(res.status, 400, 'bad user id');
  assertEquals(deps.grants.length, 0);
  assertEquals((await res.json()).error.code, 'BAD_USER_ID');
});
