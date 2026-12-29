#!/usr/bin/env python3
# =====================================================================
#  tests/backend_browser_test.py — client/backend.js 실제 실행 테스트
#  Playwright(Chromium) 안에서 backend.js 를 로드하고,
#    · local 폴백(설정 없음 / 잘못된 설정 / 통신 차단)
#    · server 모드(모킹한 fetch 로 Auth · RPC · REST · 광고 SSV 폴링)
#  을 실제로 실행해 검증한다. 실제 Supabase 서버에는 연결하지 않는다.
#
#  실행:  LD_LIBRARY_PATH=<pwlibs> PLAYWRIGHT_BROWSERS_PATH=/workspace/.pw-browsers \
#         python3 tests/backend_browser_test.py
# =====================================================================
import json
import os
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
BACKEND_JS = str(ROOT / "client" / "backend.js")

PASS = 0
FAIL = 0
FAILURES = []


def run(page, name, js):
    global PASS, FAIL
    try:
        page.evaluate("async () => { " + js + " }")
        PASS += 1
        print(f"  \u2714 {name}")
    except Exception as e:  # noqa: BLE001
        FAIL += 1
        msg = str(e).split("\n")[0]
        FAILURES.append(f"{name} :: {msg}")
        print(f"  \u2718 {name} \u2014 {msg}")


PRELUDE = r"""
window.__t = {
  calls: [], responder: null,
  installFetch() {
    window.fetch = (url, opts) => {
      const rec = { url: String(url), method: (opts && opts.method) || 'GET', headers: (opts && opts.headers) || {}, body: opts && opts.body };
      window.__t.calls.push(rec);
      const out = window.__t.responder ? window.__t.responder(rec) : { status: 200, body: {} };
      if (out && out.networkError) return Promise.reject(new TypeError('Failed to fetch'));
      return Promise.resolve({
        ok: out.status >= 200 && out.status < 300,
        status: out.status,
        text: () => Promise.resolve(out.body === undefined ? '' : (typeof out.body === 'string' ? out.body : JSON.stringify(out.body)))
      });
    };
  },
  reset() { window.__t.calls = []; window.__t.responder = null; },
  lastCall(match) { for (let i = window.__t.calls.length - 1; i >= 0; i--) { if (window.__t.calls[i].url.includes(match)) return window.__t.calls[i]; } return null; },
  cfg(over) { return Object.assign({ supabaseUrl: 'https://proj.supabase.co', supabaseAnonKey: 'anon-key-1234567890abcdefghij', autoRedirect: false, autoDetect: false }, over || {}); },
  session(over) { return Object.assign({ accessToken: 'tok-abcdefghijklmnop', refreshToken: 'refresh-abcdefghijklmnop', expiresAt: Math.floor(Date.now() / 1000) + 3600, user: { id: '11111111-2222-4333-8444-555555555555', email: 'a@eclipse.test' } }, over || {}); },
  setSession(over) { localStorage.setItem('eclipse_session_v1', JSON.stringify(window.__t.session(over))); },
  clearSession() { try { localStorage.removeItem('eclipse_session_v1'); } catch (e) {} },
  uid: '11111111-2222-4333-8444-555555555555'
};
function assert(c, m) { if (!c) throw new Error(m || 'assertion failed'); }
function eqj(a, b, m) { const x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error((m || 'eq') + ': expected ' + y + ', got ' + x); }
window.__t.installFetch();
"""

ITEM_ROW = {
    "id": "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
    "owner_id": "11111111-2222-4333-8444-555555555555",
    "slot": "weapon",
    "base_key": "장검",
    "grade": 3,
    "enhance": 4,
    "stats": {"bonus": [{"k": "str", "v": 12}, {"k": "dex", "v": 7}, {"k": "vit", "v": 3}, {"k": "luk", "v": 20}], "skill": {"id": "flame", "lv": 1}, "ilvl": 5},
    "is_listed": False,
    "equipped": False,
    "source": "battle",
    "created_at": "2026-12-27T01:00:00.000Z",
}


def main():
    os.environ.setdefault("PLAYWRIGHT_BROWSERS_PATH", "/workspace/.pw-browsers")
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page()
        page.route("https://eclipse.test/**", lambda route: route.fulfill(status=200, content_type="text/html", body="<!doctype html><html><body><div id='app'></div></body></html>"))
        page.goto("https://eclipse.test/index.html")
        page.add_script_tag(path=BACKEND_JS)
        page.evaluate(PRELUDE)
        page.evaluate("(row) => { window.ITEM_ROW = row; }", ITEM_ROW)

        # ------------------------------------------------------------------
        print("\n[A] offline / local 자동 폴백")
        # ------------------------------------------------------------------
        run(page, "설정 없음 → mode local, NO_CONFIG, 모든 메서드가 예외 없이 local 결과", r"""
            delete window.ECLIPSE_CONFIG;
            const mode = await EclipseBackend.reload(undefined);
            assert(mode === 'local' && EclipseBackend.mode === 'local', 'mode local');
            assert(EclipseBackend.configError === 'NO_CONFIG', 'configError ' + EclipseBackend.configError);
            const calls = [
              EclipseBackend.signInWithGoogle(), EclipseBackend.signOut(), EclipseBackend.getSession(),
              EclipseBackend.getProfile(), EclipseBackend.setNickname('정규'),
              EclipseBackend.startBattle(0), EclipseBackend.claimStageReward('sess', true),
              EclipseBackend.enhanceItem('item'), EclipseBackend.listItem('item', 100),
              EclipseBackend.buyListing('listing'), EclipseBackend.cancelListing('listing'),
              EclipseBackend.setItemEquipped('item', true), EclipseBackend.fetchMarketListings(),
              EclipseBackend.listMainHero({ cls: 'berserker', origin: 'main' }, 1000),
              EclipseBackend.cancelHeroListing('listing'), EclipseBackend.buyHeroListing('listing'),
              EclipseBackend.hireHeroListing('listing'), EclipseBackend.claimHeroHireEarnings('listing'),
              EclipseBackend.fetchHeroMarketListings(),
              EclipseBackend.requestAdReward('gold')
            ];
            const results = await Promise.all(calls);
            for (const r of results) {
              assert(r && r.ok === false, 'ok false');
              assert(r.mode === 'local' && r.skipped === true, 'skipped local');
              assert(r.reason === 'LOCAL_MODE', 'reason ' + r.reason);
            }
            assert(EclipseBackend.isLocal() && !EclipseBackend.isServer(), 'isLocal');
            eqj(window.__t.calls.length, 0, 'no network call in local mode');
        """)

        run(page, "잘못된 설정 5종 → 전부 안전 실패(local), 예외 없음, 사유별 configError", r"""
            const cases = [
              [{ supabaseUrl: 'not a url', supabaseAnonKey: 'k'.repeat(40) }, 'INVALID_SUPABASE_URL'],
              [{ supabaseUrl: 'javascript:alert(1)', supabaseAnonKey: 'k'.repeat(40) }, 'INVALID_SUPABASE_URL'],
              [{ supabaseUrl: 'http://evil.example.com', supabaseAnonKey: 'k'.repeat(40) }, 'INSECURE_SUPABASE_URL'],
              [{ supabaseUrl: 'https://proj.supabase.co' }, 'MISSING_ANON_KEY'],
              [{ supabaseUrl: 'https://proj.supabase.co', supabaseAnonKey: 'short' }, 'INVALID_ANON_KEY'],
              [{ supabaseUrl: 'https://proj.supabase.co', supabaseAnonKey: 'has space in key 1234567890' }, 'INVALID_ANON_KEY'],
            ];
            for (const [cfg, code] of cases) {
              const mode = await EclipseBackend.reload(cfg);
              assert(mode === 'local' && EclipseBackend.mode === 'local', code + ' mode');
              assert(EclipseBackend.configError === code, 'expected ' + code + ', got ' + EclipseBackend.configError);
              const r = await EclipseBackend.startBattle(1);
              assert(r.ok === false && r.skipped === true && r.reason === 'LOCAL_MODE', code + ' stub');
              assert(/^\(/.test('(' + r.message + ')') && r.message.length > 0, 'message present');
            }
            eqj(window.__t.calls.length, 0, 'no network call');
        """)

        run(page, "서버 헬스체크 실패(통신 차단) → mode local · offline true · reason OFFLINE", r"""
            window.__t.reset();
            window.__t.responder = () => ({ networkError: true });
            const mode = await EclipseBackend.reload(window.__t.cfg({ autoDetect: true, healthTimeoutMs: 300 }));
            assert(mode === 'local' && EclipseBackend.offline === true, 'offline local');
            assert(window.__t.calls[0].url.endsWith('/auth/v1/health'), 'health probe called');
            assert(window.__t.calls[0].headers.apikey === 'anon-key-1234567890abcdefghij', 'apikey header');
            const r = await EclipseBackend.startBattle(0);
            assert(r.ok === false && r.skipped === true && r.reason === 'OFFLINE', 'OFFLINE stub');
        """)

        run(page, "autoDetect:false → 서버 모드 직행 / autoDetect:true + health 200 → server", r"""
            window.__t.reset();
            await EclipseBackend.reload(window.__t.cfg());
            assert(EclipseBackend.mode === 'server' && EclipseBackend.isServer(), 'autoDetect false → server');
            eqj(window.__t.calls.length, 0, 'no probe when autoDetect false');
            window.__t.responder = (rec) => rec.url.endsWith('/auth/v1/health') ? { status: 200, body: { name: 'GoTrue' } } : { status: 200, body: {} };
            const m2 = await EclipseBackend.reload(window.__t.cfg({ autoDetect: true }));
            assert(m2 === 'server' && EclipseBackend.mode === 'server' && EclipseBackend.offline === false, 'health ok → server');
        """)

        # ------------------------------------------------------------------
        print("\n[B] Auth (구글 로그인 · 세션 · 해시 토큰 · APK 분기)")
        # ------------------------------------------------------------------
        run(page, "OAuth 해시 토큰 파싱(정상/오류) + getSession 이 해시를 흡수하고 주소창을 정리", r"""
            const p = EclipseBackend._internals.parseHashTokens('#access_token=AAA&refresh_token=BBB&expires_in=3600&token_type=bearer');
            eqj([p.accessToken, p.refreshToken, typeof p.expiresAt], ['AAA', 'BBB', 'number'], 'parse ok');
            const err = EclipseBackend._internals.parseHashTokens('#error=access_denied&error_description=User+denied');
            eqj(err, { error: 'User denied' }, 'parse error');
            assert(EclipseBackend._internals.parseHashTokens('') === null, 'empty');

            window.__t.clearSession();
            const payload = btoa(JSON.stringify({ sub: window.__t.uid, exp: Math.floor(Date.now() / 1000) + 3600 })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
            const jwt = 'aGVhZGVy.' + payload + '.c2ln';
            location.hash = '#access_token=' + jwt + '&refresh_token=ref-xyz123456789&expires_in=3600&token_type=bearer';
            await EclipseBackend.reload(window.__t.cfg());
            const s = await EclipseBackend.getSession();
            eqj([s.ok, s.mode, s.session.userId, s.session.accessToken], [true, 'server', window.__t.uid, jwt], 'session from hash');
            eqj(location.hash, '', 'hash cleaned');
            assert(JSON.parse(localStorage.getItem('eclipse_session_v1')).accessToken === jwt, 'stored');
        """)

        run(page, "APK 분기: Capacitor GoogleAuth.signIn → id_token → Supabase 세션 교환 → signOut", r"""
            window.__t.reset();
            window.__t.setSession();
            let signInArgs = null;
            window.Capacitor = { Plugins: { GoogleAuth: { signIn: async (o) => { signInArgs = o; return { authentication: { idToken: 'google-id-token-123' } }; } } } };
            window.__t.responder = (rec) => {
              if (rec.url.includes('/auth/v1/token?grant_type=id_token')) return { status: 200, body: { access_token: 'apk-access-token-abc', refresh_token: 'apk-refresh', expires_in: 3600, user: { id: '99999999-8888-4777-8666-555555555555', email: 'g@gmail.com' } } };
              if (rec.url.includes('/auth/v1/logout')) return { status: 204, body: '' };
              return { status: 200, body: {} };
            };
            await EclipseBackend.reload(window.__t.cfg({ googleWebClientId: 'web-client.apps.googleusercontent.com' }));
            const r = await EclipseBackend.signInWithGoogle();
            assert(r.ok === true && r.mode === 'server', 'apk sign in ok');
            eqj(r.session.userId, '99999999-8888-4777-8666-555555555555', 'session user');
            eqj(signInArgs.serverClientId, 'web-client.apps.googleusercontent.com', 'serverClientId passed');
            const tokCall = window.__t.lastCall('/auth/v1/token?grant_type=id_token');
            assert(tokCall && tokCall.method === 'POST', 'token grant POST');
            const body = JSON.parse(tokCall.body);
            eqj([body.provider, body.id_token], ['google', 'google-id-token-123'], 'id_token grant body');
            assert(JSON.parse(localStorage.getItem('eclipse_session_v1')).user.id === '99999999-8888-4777-8666-555555555555', 'stored');
            const out = await EclipseBackend.signOut();
            assert(out.ok === true, 'signOut ok');
            assert(localStorage.getItem('eclipse_session_v1') === null, 'session cleared');
            const logoutCall = window.__t.lastCall('/auth/v1/logout');
            assert(logoutCall && logoutCall.headers.Authorization === 'Bearer apk-access-token-abc', 'logout bearer');
            delete window.Capacitor;
        """)

        run(page, "웹 분기: signInWithGoogle → Supabase authorize URL 반환 (autoRedirect:false → 이동 안 함)", r"""
            window.__t.reset();
            await EclipseBackend.reload(window.__t.cfg({ redirectUrl: 'https://game.eclipse.test/play.html' }));
            const before = location.href;
            const r = await EclipseBackend.signInWithGoogle();
            assert(r.ok === true && r.redirected === false, 'no redirect');
            assert(r.redirectUrl.indexOf('https://proj.supabase.co/auth/v1/authorize?provider=google') === 0, 'authorize url ' + r.redirectUrl);
            assert(r.redirectUrl.includes('redirect_to=' + encodeURIComponent('https://game.eclipse.test/play.html')), 'redirect_to encoded');
            eqj(location.href, before, 'page not navigated');
        """)

        run(page, "만료 세션 → refresh_token 으로 자동 갱신 후 API 호출에 새 토큰 사용", r"""
            window.__t.reset();
            window.__t.setSession({ accessToken: 'old-token-123456789', expiresAt: Math.floor(Date.now() / 1000) - 10 });
            window.__t.responder = (rec) => {
              if (rec.url.includes('grant_type=refresh_token')) {
                const b = JSON.parse(rec.body);
                assert(b.refresh_token === 'refresh-abcdefghijklmnop', 'refresh token sent');
                return { status: 200, body: { access_token: 'new-token-987654321', refresh_token: 'new-refresh-xyz', expires_in: 3600, user: { id: window.__t.uid, email: 'a@eclipse.test' } } };
              }
              if (rec.url.includes('/rest/v1/profiles')) return { status: 200, body: [{ id: window.__t.uid, nickname: '정규', gold: 3800, gems: 33, stat_points: 2, level: 4, xp: 12, stones: 1, cp_peak: 2400, cleared_stages: [0, 1], best_stage: 1, cleared_count: 2, trade_banned: false, ban_reason: null, risk_score: 0, created_at: 'x', updated_at: 'y' }] };
              return { status: 200, body: {} };
            };
            await EclipseBackend.reload(window.__t.cfg());
            const s = await EclipseBackend.getSession();
            eqj(s.session.accessToken, 'new-token-987654321', 'refreshed token');
            assert(JSON.parse(localStorage.getItem('eclipse_session_v1')).accessToken === 'new-token-987654321', 'storage refreshed');
            const p = await EclipseBackend.getProfile();
            assert(p.ok === true, 'profile ok');
            const profCall = window.__t.lastCall('/rest/v1/profiles');
            assert(profCall.headers.Authorization === 'Bearer new-token-987654321', 'new token used');
        """)

        # ------------------------------------------------------------------
        print("\n[C] 프로필 · 전투 · 강화 · 거래소 (서버 모드)")
        # ------------------------------------------------------------------
        run(page, "getProfile 매핑 · getSession 미로그인 → EC401 · setNickname 성공/중복오류 매핑", r"""
            window.__t.reset();
            window.__t.clearSession();
            await EclipseBackend.reload(window.__t.cfg());
            const noSess = await EclipseBackend.getSession();
            eqj([noSess.ok, noSess.session], [true, null], 'no session');
            const p0 = await EclipseBackend.getProfile();
            assert(p0.ok === false && p0.error.code === 'EC401', 'profile needs login');

            window.__t.setSession();
            await EclipseBackend.reload(window.__t.cfg());
            window.__t.responder = (rec) => {
              if (rec.url.includes('/rest/v1/profiles')) return { status: 200, body: [{ id: window.__t.uid, nickname: '정규', gold: 3800, gems: 33, stat_points: 2, level: 4, xp: 12, stones: 1, cp_peak: 2400, cleared_stages: [0, 1], best_stage: 1, cleared_count: 2, trade_banned: false, ban_reason: null, risk_score: 0, created_at: 'c', updated_at: 'u' }] };
              if (rec.url.endsWith('/rpc/rpc_set_nickname')) {
                const b = JSON.parse(rec.body);
                if (b.p_nick === '중복닉') return { status: 409, body: { code: 'EC409', message: '이미 사용 중인 닉네임입니다' } };
                return { status: 200, body: { ok: true, nickname: b.p_nick, synced_listings: 2 } };
              }
              return { status: 200, body: {} };
            };
            const p = await EclipseBackend.getProfile();
            eqj([p.ok, p.profile.nickname, p.profile.gold, p.profile.statPoints, p.profile.cpPeak, p.profile.clearedStages, p.profile.tradeBanned], [true, '정규', 3800, 2, 2400, [0, 1], false], 'profile mapping');
            assert(window.__t.lastCall('/rest/v1/profiles').headers.Authorization === 'Bearer tok-abcdefghijklmnop', 'bearer token');

            const n1 = await EclipseBackend.setNickname('정규');
            eqj([n1.ok, n1.nickname, n1.syncedListings], [true, '정규', 2], 'nickname ok');
            const n2 = await EclipseBackend.setNickname('중복닉');
            assert(n2.ok === false && n2.error.code === 'EC409' && n2.error.message.includes('이미 사용 중'), 'nickname taken error');
        """)

        run(page, "startBattle → claimStageReward: RPC 인자(p_party_cp=State.cp()) · 드랍 toLocalItem 매핑 · 치트 거절 passthrough", r"""
            window.__t.reset();
            window.__t.setSession();
            await EclipseBackend.reload(window.__t.cfg());
            window.State = { cp: () => 2468.4 };
            const dropRow = Object.assign({}, ITEM_ROW);
            window.__t.responder = (rec) => {
              if (rec.url.endsWith('/rpc/rpc_start_battle')) return { status: 200, body: { ok: true, session_id: 'sess-uuid-1', stage_id: 3, started_at: 't0', server_time: 't0', expires_in_sec: 1800 } };
              if (rec.url.endsWith('/rpc/rpc_claim_stage_reward')) {
                const b = JSON.parse(rec.body);
                if (b.p_session_id === 'cheat-sess') return { status: 200, body: { ok: false, error: { code: 'EC422', message: '비정상적으로 빠른 전투 기록이 감지되어 보상이 거절되었습니다' } } };
                if (b.p_win === false) return { status: 200, body: { ok: true, win: false, mode: 'server', session_id: b.p_session_id, stage_id: 3 } };
                return { status: 200, body: { ok: true, win: true, mode: 'server', session_id: b.p_session_id, stage_id: 3, first_clear: true, xp_gain: 300, gold_gain: 512, gems_gain: 8, level_up: 1, level: 5, xp: 10, stat_points: 3, gold: 4312, gems: 41, cleared_count: 3, best_stage: 3, cp_peak: 2468, elapsed_ms: 41000, drops: [dropRow] } };
              }
              return { status: 200, body: {} };
            };
            const sb = await EclipseBackend.startBattle(3);
            eqj([sb.ok, sb.sessionId, sb.stageId, sb.expiresInSec], [true, 'sess-uuid-1', 3, 1800], 'startBattle map');
            assert(window.__t.lastCall('/rpc/rpc_start_battle').method === 'POST', 'rpc POST');
            eqj(JSON.parse(window.__t.lastCall('/rpc/rpc_start_battle').body), { p_stage_id: 3 }, 'start body');

            const cr = await EclipseBackend.claimStageReward('sess-uuid-1', true);
            const claimBody = JSON.parse(window.__t.lastCall('/rpc/rpc_claim_stage_reward').body);
            eqj(claimBody, { p_session_id: 'sess-uuid-1', p_win: true, p_party_cp: 2468 }, 'claim body with cp');
            eqj([cr.ok, cr.win, cr.firstClear, cr.xpGain, cr.goldGain, cr.gemsGain, cr.levelUp, cr.level, cr.gold, cr.drops.length], [true, true, true, 300, 512, 8, 1, 5, 4312, 1], 'claim map');
            const d = cr.drops[0];
            eqj([d.uid, d.slot, d.baseKey, d.grade, d.enh, d.identified, d.name, d.skill.lv, d.bonus.length, d.ilvl], [ITEM_ROW.id, 'weapon', '장검', 3, 4, true, '용맹한 장검', 1, 4, 5], 'drop toLocalItem');

            const cheat = await EclipseBackend.claimStageReward('cheat-sess', true);
            assert(cheat.ok === false && cheat.error.code === 'EC422' && cheat.error.message.includes('빠른 전투'), 'cheat rejection passthrough');

            const lose = await EclipseBackend.claimStageReward('sess-uuid-2', false, { partyCp: 100 });
            eqj([lose.ok, lose.win], [true, false], 'defeat map');
            eqj(JSON.parse(window.__t.lastCall('/rpc/rpc_claim_stage_reward').body), { p_session_id: 'sess-uuid-2', p_win: false, p_party_cp: 100 }, 'defeat body (explicit cp)');
            delete window.State;
        """)

        run(page, "enhanceItem · listItem · buyListing · cancelListing · setItemEquipped · fetchMarketListings 매핑", r"""
            window.__t.reset();
            window.__t.setSession();
            await EclipseBackend.reload(window.__t.cfg());
            window.__t.responder = (rec) => {
              if (rec.url.endsWith('/rpc/rpc_enhance_item')) {
                const b = JSON.parse(rec.body);
                if (b.p_item_id === 'boom') return { status: 200, body: { ok: true, outcome: 'destroy', success: false, destroyed: true, kept: false, down: false, cost: 261, target: 4, from: 3, gold: 100, item: null } };
                if (b.p_item_id === 'drop') return { status: 200, body: { ok: true, outcome: 'down', success: false, destroyed: false, kept: false, down: true, cost: 44, target: 4, from: 3, to: 2, enhance: 2, gold: 150, item: Object.assign({}, ITEM_ROW, { enhance: 2 }) } };
                if (b.p_item_id === 'stay') return { status: 200, body: { ok: true, outcome: 'keep', success: false, destroyed: false, kept: true, down: false, cost: 44, target: 4, enhance: 3, gold: 150, item: Object.assign({}, ITEM_ROW, { enhance: 3 }) } };
                return { status: 200, body: { ok: true, outcome: 'success', success: true, destroyed: false, kept: false, down: false, cost: 65, target: 2, enhance: 2, gold: 200, item: Object.assign({}, ITEM_ROW, { enhance: 2 }) } };
              }
              if (rec.url.endsWith('/rpc/rpc_list_item')) return { status: 200, body: { ok: true, listing_id: 'L1', item_id: ITEM_ROW.id, price: 5000, seller_nickname: '정규', status: 'active', created_at: 'c', item: Object.assign({}, ITEM_ROW, { is_listed: true }) } };
              if (rec.url.endsWith('/rpc/rpc_buy_listing')) return { status: 200, body: { ok: true, listing_id: 'L1', price: 5000, sale_fee: 500, seller_payout: 4500, fee: 500, net: 4500, gold: 800, seller_nickname: '정규', item: Object.assign({}, ITEM_ROW, { owner_id: window.__t.uid, source: 'market' }) } };
              if (rec.url.endsWith('/rpc/rpc_cancel_listing')) return { status: 200, body: { ok: true, listing_id: 'L1', item_id: ITEM_ROW.id, status: 'cancelled', cancelled_at: 'c', item: ITEM_ROW } };
              if (rec.url.endsWith('/rpc/rpc_set_item_equipped')) return { status: 200, body: { ok: true, item: Object.assign({}, ITEM_ROW, { equipped: true }) } };
              if (rec.url.includes('/rest/v1/market_listings')) return { status: 200, body: [{ id: 'L1', seller_id: 'seller-1', seller_nickname: '정규', item_id: ITEM_ROW.id, price: 5000, status: 'active', created_at: 'c', items: ITEM_ROW }] };
              return { status: 200, body: {} };
            };
            // 2026-12-28: 방지석 삭제 — p_item_id 단일 인자 · 실패 3분기 success/keep/down/destroy
            const e1 = await EclipseBackend.enhanceItem('item-1');
            eqj(JSON.parse(window.__t.lastCall('/rpc/rpc_enhance_item').body), { p_item_id: 'item-1' }, 'enhance body (no p_use_protect)');
            eqj([e1.ok, e1.outcome, e1.success, e1.cost, e1.enhance, e1.gold, e1.item.enh], [true, 'success', true, 65, 2, 200, 2], 'enhance success map');
            const e2 = await EclipseBackend.enhanceItem('boom');
            eqj([e2.ok, e2.outcome, e2.destroyed, e2.item, e2.cost], [true, 'destroy', true, null, 261], 'enhance destroy map');
            const e3 = await EclipseBackend.enhanceItem('drop');
            eqj([e3.ok, e3.outcome, e3.down, e3.destroyed, e3.kept, e3.from, e3.to, e3.enhance], [true, 'down', true, false, false, 3, 2, 2], 'enhance down map (-1 step)');
            const e4 = await EclipseBackend.enhanceItem('stay');
            eqj([e4.ok, e4.outcome, e4.kept, e4.down, e4.enhance], [true, 'keep', true, false, 3], 'enhance keep map (unchanged)');

            const l = await EclipseBackend.listItem(ITEM_ROW.id, '5000.4');
            eqj(JSON.parse(window.__t.lastCall('/rpc/rpc_list_item').body), { p_item_id: ITEM_ROW.id, p_price: 5000 }, 'list body (price rounded)');
            eqj([l.ok, l.listingId, l.price, l.sellerNickname, l.item.isListed], [true, 'L1', 5000, '정규', true], 'list map');

            const b = await EclipseBackend.buyListing('L1');
            eqj([b.ok, b.price, b.fee, b.net, b.saleFee, b.sellerPayout, b.gold, b.item.source], [true, 5000, 500, 4500, 500, 4500, 800, 'market'], 'buy map (판매 수수료 10% · 실수령 4500)');
            eqj(JSON.parse(window.__t.lastCall('/rpc/rpc_buy_listing').body), { p_listing_id: 'L1' }, 'buy body');

            const c = await EclipseBackend.cancelListing('L1');
            eqj([c.ok, c.status, c.item.isListed], [true, 'cancelled', false], 'cancel map');

            const eq1 = await EclipseBackend.setItemEquipped(ITEM_ROW.id, true);
            eqj([eq1.ok, eq1.item.equipped], [true, true], 'equip map');
            eqj(JSON.parse(window.__t.lastCall('/rpc/rpc_set_item_equipped').body), { p_item_id: ITEM_ROW.id, p_equipped: true }, 'equip body');

            const mk = await EclipseBackend.fetchMarketListings({ limit: 20 });
            const mkUrl = window.__t.lastCall('/rest/v1/market_listings').url;
            assert(mkUrl.includes('status=eq.active') && mkUrl.includes('limit=20') && mkUrl.includes('items('), 'market query ' + mkUrl);
            eqj([mk.ok, mk.listings.length, mk.listings[0].id, mk.listings[0].price, mk.listings[0].sellerNickname, mk.listings[0].item.baseKey], [true, 1, 'L1', 5000, '정규', '장검'], 'market map');
        """)

        run(page, "메인 캐릭터 거래소: listMainHero(MAIN_HERO_ONLY passthrough) · cancelHeroListing · buyHeroListing · fetchHeroMarketListings 매핑 · HERO_GRADE_REQUIRED passthrough", r"""
            window.__t.reset();
            window.__t.setSession();
            await EclipseBackend.reload(window.__t.cfg());
            const HERO = { cls: 'berserker', name: '광전사', title: '광폭의 근접 딜러', origin: 'main', lvl: 5, mul: null, tier: -1 };
            window.__t.responder = (rec) => {
              if (rec.url.endsWith('/rpc/rpc_list_main_hero')) {
                const b = JSON.parse(rec.body);
                if (b.p_hero_snapshot && b.p_hero_snapshot.origin === 'npc') return { status: 200, body: { ok: false, error: { code: 'MAIN_HERO_ONLY', message: '고용한 NPC 용병은 거래소에 등록할 수 없습니다' } } };
                return { status: 200, body: { ok: true, listing_id: 'HL1', price: 5000, fee: 250, payout: 5000, seller_nickname: '정규', status: 'active', created_at: 'c', gold: 1550, hero: Object.assign({}, HERO, { seller: '정규' }) } };
              }
              if (rec.url.endsWith('/rpc/rpc_cancel_hero_listing')) return { status: 200, body: { ok: true, listing_id: 'HL1', status: 'cancelled', cancelled_at: 'c2', hero: Object.assign({}, HERO, { seller: '정규' }) } };
              if (rec.url.endsWith('/rpc/rpc_buy_hero_listing')) return { status: 200, body: { ok: true, listing_id: 'HL1', price: 5000, gold: 3000, seller_nickname: '정규', sold_at: 'c3', hero: HERO } };
              if (rec.url.endsWith('/rpc/rpc_hire_hero_listing')) return { status: 200, body: { ok: true, listing_id: 'HL1', hire_id: 'HH1', price: 5000, gold: 3000, seller_nickname: '정규', status: 'active', expires_at: 'e1', hire_fee: 500, owner_net: 4500, hire_duration_sec: 86400, hire_expires_at: 'h1+24h', hire_count: 3, total_earned: 15000, hire_fee_total: 1500, unclaimed_gold: 13500, hired_at: 'h1', hero: HERO } };
              if (rec.url.endsWith('/rpc/rpc_claim_hero_hire_earnings')) return { status: 200, body: { ok: true, listing_id: 'HL1', claimed: 13500, gold: 21550, hire_count: 3, total_earned: 15000, hire_fee_total: 1500, unclaimed_gold: 0, status: 'active' } };
              if (rec.url.endsWith('/rpc/rpc_list_item')) return { status: 200, body: { ok: false, error: { code: 'HERO_GRADE_REQUIRED', message: '영웅 등급 이상 장비만 거래소에 등록할 수 있습니다' } } };
              if (rec.url.includes('/rest/v1/hero_market_listings')) return { status: 200, body: [{ id: 'HL1', seller_id: 'seller-1', seller_nickname: '정규', hero_snapshot: HERO, price: 5000, fee: 250, status: 'active', created_at: 'c', expires_at: 'e1', hire_count: 3, total_earned: 15000, hire_fee_total: 1500 }] };
              return { status: 200, body: {} };
            };
            const h1 = await EclipseBackend.listMainHero(HERO, '5000.4');
            eqj(JSON.parse(window.__t.lastCall('/rpc/rpc_list_main_hero').body), { p_hero_snapshot: HERO, p_price: 5000 }, 'hero list body');
            eqj([h1.ok, h1.listingId, h1.price, h1.fee, h1.payout, h1.sellerNickname, h1.gold, h1.hero.cls, h1.hero.seller], [true, 'HL1', 5000, 250, 5000, '정규', 1550, 'berserker', '정규'], 'hero list map');
            const npc = await EclipseBackend.listMainHero({ cls: 'vanguard', origin: 'npc' }, 5000);
            assert(npc.ok === false && npc.error.code === 'MAIN_HERO_ONLY' && npc.error.message.includes('NPC 용병'), 'MAIN_HERO_ONLY passthrough');
            const hc = await EclipseBackend.cancelHeroListing('HL1');
            eqj([hc.ok, hc.status, hc.hero.origin], [true, 'cancelled', 'main'], 'hero cancel map');
            eqj(JSON.parse(window.__t.lastCall('/rpc/rpc_cancel_hero_listing').body), { p_listing_id: 'HL1' }, 'hero cancel body');
            const hb = await EclipseBackend.buyHeroListing('HL1');
            eqj([hb.ok, hb.price, hb.gold, hb.sellerNickname, hb.hero.cls], [true, 5000, 3000, '정규', 'berserker'], 'hero buy map');
            eqj(JSON.parse(window.__t.lastCall('/rpc/rpc_buy_hero_listing').body), { p_listing_id: 'HL1' }, 'hero buy body');
            const hm = await EclipseBackend.fetchHeroMarketListings({ limit: 20 });
            const hmUrl = window.__t.lastCall('/rest/v1/hero_market_listings').url;
            assert(hmUrl.includes('hire_fee_total') && hmUrl.includes('status=eq.active') && hmUrl.includes('limit=20') && hmUrl.includes('hero_snapshot'), 'hero market query ' + hmUrl);
            eqj([hm.ok, hm.listings.length, hm.listings[0].id, hm.listings[0].price, hm.listings[0].fee, hm.listings[0].hero.cls, hm.listings[0].expiresAt, hm.listings[0].hireCount, hm.listings[0].totalEarned, hm.listings[0].hireFeeTotal], [true, 1, 'HL1', 5000, 250, 'berserker', 'e1', 3, 15000, 1500], 'hero market map');
            const hh = await EclipseBackend.hireHeroListing('HL1');
            eqj(JSON.parse(window.__t.lastCall('/rpc/rpc_hire_hero_listing').body), { p_listing_id: 'HL1' }, 'hero hire body');
            eqj([hh.ok, hh.listingId, hh.hireId, hh.price, hh.gold, hh.status, hh.hireCount, hh.totalEarned, hh.unclaimedGold, hh.hireFeeTotal, hh.expiresAt, hh.hireFee, hh.ownerNet, hh.hireDurationSec, hh.hireExpiresAt], [true, 'HL1', 'HH1', 5000, 3000, 'active', 3, 15000, 13500, 1500, 'e1', 500, 4500, 86400, 'h1+24h'], 'hero hire map (hire_fee 500 · owner_net 4500 · 86400s)');
            const hcl = await EclipseBackend.claimHeroHireEarnings('HL1');
            eqj(JSON.parse(window.__t.lastCall('/rpc/rpc_claim_hero_hire_earnings').body), { p_listing_id: 'HL1' }, 'hero claim body');
            eqj([hcl.ok, hcl.listingId, hcl.claimed, hcl.gold, hcl.hireCount, hcl.unclaimedGold, hcl.hireFeeTotal], [true, 'HL1', 13500, 21550, 3, 0, 1500], 'hero claim map (실수령 13500)');
            const li = await EclipseBackend.listItem(ITEM_ROW.id, 1000);
            assert(li.ok === false && li.error.code === 'HERO_GRADE_REQUIRED', 'HERO_GRADE_REQUIRED passthrough');
        """)

        # ------------------------------------------------------------------
        print("\n[D] 광고 보상 (AdBridge → SSV 폴링)")
        # ------------------------------------------------------------------
        run(page, "AdBridge.showRewarded 완료 → ad_rewards 폴링으로 지급 확인 (골드)", r"""
            window.__t.reset();
            window.__t.setSession();
            await EclipseBackend.reload(window.__t.cfg({ adPollIntervalMs: 10, adPollTimeoutMs: 400 }));
            let placement = null, polls = 0;
            window.AdBridge = { showRewarded: (pl, onComplete) => { placement = pl; setTimeout(onComplete, 5); } };
            window.__t.responder = (rec) => {
              if (rec.url.includes('/rest/v1/ad_rewards')) {
                polls++;
                if (polls < 3) return { status: 200, body: [] };
                return { status: 200, body: [{ id: 1, tx_id: 'tx-abc', kind: 'gold', reward_date: '2026-12-27', result: { gold: 100500, balance: 105800 }, created_at: 'c' }] };
              }
              return { status: 200, body: {} };
            };
            const r = await EclipseBackend.requestAdReward('gold');
            eqj(placement, 'adshop_gold', 'placement');
            assert(r.ok === true && r.kind === 'gold' && r.txId === 'tx-abc', 'ad reward ok');
            eqj([r.reward.gold, r.reward.balance, r.rewardDate], [100500, 105800, '2026-12-27'], 'reward map');
            const q = window.__t.lastCall('/rest/v1/ad_rewards').url;
            assert(q.includes('kind=eq.gold') && q.includes('user_id=eq.' + window.__t.uid) && q.includes('created_at=gte.'), 'poll query ' + q);
            assert(polls >= 3, 'polled until row arrived');
        """)

        run(page, "광고 취소 → cancelled(횟수 미차감) / 미응답 타임아웃 → pending AD_SSV_PENDING / 광고모듈 없음 → AD_UNAVAILABLE", r"""
            window.__t.reset();
            window.__t.setSession();
            await EclipseBackend.reload(window.__t.cfg({ adPollIntervalMs: 10, adPollTimeoutMs: 80 }));
            window.AdBridge = { showRewarded: (pl, onComplete, onCancel) => { setTimeout(onCancel, 5); } };
            const c = await EclipseBackend.requestAdReward('gold');
            assert(c.ok === false && c.cancelled === true && c.reason === 'AD_CANCELLED', 'cancelled');
            eqj(window.__t.calls.filter(x => x.url.includes('/rest/v1/ad_rewards')).length, 0, 'no poll on cancel');

            window.__t.responder = () => ({ status: 200, body: [] });
            window.AdBridge = { showRewarded: (pl, onComplete) => { setTimeout(onComplete, 5); } };
            const p = await EclipseBackend.requestAdReward('gear');
            assert(p.ok === false && p.pending === true && p.reason === 'AD_SSV_PENDING', 'pending after timeout');

            delete window.AdBridge; delete window.EclipseAds; delete window.EclipseAdMob;
            const u = await EclipseBackend.requestAdReward('stat');
            assert(u.ok === false && u.error.code === 'AD_UNAVAILABLE', 'ad unavailable');

            const bad = await EclipseBackend.requestAdReward('gems');
            assert(bad.ok === false && bad.error.code === 'EC400', 'invalid kind rejected');
        """)

        run(page, "adRewardHook(APK AdMob SSV 옵션 주입) 사용 + 장비/스탯 보상 매핑", r"""
            window.__t.reset();
            window.__t.setSession();
            let hookArgs = null;
            await EclipseBackend.reload(window.__t.cfg({
              adPollIntervalMs: 10, adPollTimeoutMs: 300,
              adRewardHook: async (a) => { hookArgs = a; return { completed: true }; }
            }));
            window.__t.responder = (rec) => {
              if (rec.url.includes('kind=eq.gear')) return { status: 200, body: [{ id: 2, tx_id: 'tx-gear', kind: 'gear', reward_date: '2026-12-27', result: { item: ITEM_ROW }, created_at: 'c' }] };
              if (rec.url.includes('kind=eq.stat')) return { status: 200, body: [{ id: 3, tx_id: 'tx-stat', kind: 'stat', reward_date: '2026-12-27', result: { stat_points: 1, total: 4 }, created_at: 'c' }] };
              return { status: 200, body: [] };
            };
            const g = await EclipseBackend.requestAdReward('gear');
            eqj([hookArgs.kind, hookArgs.userId, hookArgs.customData, hookArgs.placement], ['gear', window.__t.uid, 'gear', 'adshop_gear'], 'hook args (SSV custom_data/user_id)');
            assert(g.ok === true && g.reward.item && g.reward.item.name === '용맹한 장검' && g.reward.item.enh === 4, 'gear reward item mapped');
            const st = await EclipseBackend.requestAdReward('stat');
            eqj([st.ok, st.reward.statPoints, st.reward.total], [true, 1, 4], 'stat reward map');
        """)

        # ------------------------------------------------------------------
        print("\n[E] 런타임 장애 · degrade")
        # ------------------------------------------------------------------
        run(page, "호출 중 네트워크 끊김 → 즉시 local 로 강등(OFFLINE), 이후 호출은 통신 없이 local 스텁", r"""
            window.__t.reset();
            window.__t.setSession();
            await EclipseBackend.reload(window.__t.cfg());
            window.__t.responder = () => ({ networkError: true });
            const r = await EclipseBackend.startBattle(0);
            assert(r.ok === false && r.mode === 'local' && r.skipped === true && r.reason === 'OFFLINE', 'degraded result');
            assert(EclipseBackend.mode === 'local' && EclipseBackend.offline === true, 'mode degraded to local');
            const callsAfterFail = window.__t.calls.length;
            const r2 = await EclipseBackend.startBattle(0);
            assert(r2.ok === false && r2.skipped === true && r2.reason === 'OFFLINE', 'second call local stub');
            eqj(window.__t.calls.length, callsAfterFail, 'no more network calls after degrade');
            const r3 = await EclipseBackend.getProfile();
            assert(r3.ok === false && r3.skipped === true && r3.mode === 'local', 'getProfile local stub');
        """)

        run(page, "toLocalItem: 서버 행 → chaos-v3 item 객체 (등급 접두사·bonus·skill·식별)", r"""
            const it = EclipseBackend.toLocalItem(ITEM_ROW);
            eqj([it.uid, it.id, it.slot, it.baseKey, it.grade, it.enh, it.identified, it.ilvl, it.name, it.isListed, it.source], [ITEM_ROW.id, ITEM_ROW.id, 'weapon', '장검', 3, 4, true, 5, '용맹한 장검', false, 'battle'], 'mapped item');
            eqj(it.bonus[0], { k: 'str', v: 12 }, 'bonus[0]');
            eqj(it.skill, { id: 'flame', lv: 1 }, 'skill');
            const g0 = EclipseBackend.toLocalItem(Object.assign({}, ITEM_ROW, { grade: 0, base_key: '단검', enhance: 0, stats: { bonus: [{ k: 'str', v: 3 }], skill: null, ilvl: 1 } }));
            eqj([g0.name, g0.enh, g0.skill, g0.bonus.length], ['강철의 단검', 0, null, 1], 'common item');
            assert(EclipseBackend.toLocalItem(null) === null, 'null safe');
        """)

        # ------------------------------------------------------------------
        print("\n[F] 동일 IP 5계정 세션 가드 — claimSession (2026-12-29)")
        # ------------------------------------------------------------------
        run(page, "로컬 모드 claimSession → ok:true skipped (차단 없음 · 네트워크 호출 0) · fail-closed 상수 true (실배포 후 전환)", r"""
            window.__t.reset();
            window.__t.clearSession();
            await EclipseBackend.reload(undefined);
            const r = await EclipseBackend.claimSession('aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', 'claim');
            assert(r.ok === true && r.skipped === true && r.mode === 'local', 'local skipped ok: ' + JSON.stringify(r));
            eqj(window.__t.calls.length, 0, 'no network call in local mode');
            assert(EclipseBackend._internals.SESSION_GUARD_FAIL_CLOSED === true, 'fail-closed constant (2026-12-29 실배포 검증 후 전환)');
        """)

        run(page, "200 ok → POST /functions/v1/session-guard · Bearer 유저 JWT · apikey anon · {action, session_id} · active_count/limit 반환", r"""
            window.__t.reset();
            window.__t.setSession();
            await EclipseBackend.reload(window.__t.cfg());
            const SID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
            window.__t.responder = (rec) => {
              if (rec.url.endsWith('/functions/v1/session-guard')) {
                return { status: 200, body: { ok: true, action: 'claim', session_id: SID, active_count: 2, limit: 5, active_ip_hash_set: true } };
              }
              return { status: 200, body: {} };
            };
            const r = await EclipseBackend.claimSession(SID, 'claim');
            assert(r.ok === true && r.skipped === undefined && r.reason === undefined, 'ok result ' + JSON.stringify(r));
            eqj([r.action, r.session_id, r.active_count, r.limit, r.active_ip_hash_set, r.httpStatus], ['claim', SID, 2, 5, true, 200], 'result');
            const call = window.__t.lastCall('/functions/v1/session-guard');
            assert(call !== null, 'session-guard called');
            assert(call.url === 'https://proj.supabase.co/functions/v1/session-guard', 'url ' + call.url);
            assert(call.method === 'POST', 'POST');
            assert(call.headers.Authorization === 'Bearer tok-abcdefghijklmnop', 'Bearer user jwt ' + call.headers.Authorization);
            assert(call.headers.apikey === 'anon-key-1234567890abcdefghij', 'apikey anon');
            assert(String(call.headers['Content-Type']).includes('application/json'), 'content-type json');
            eqj(JSON.parse(call.body), { action: 'claim', session_id: SID }, 'body');
            eqj(window.__t.calls.filter(x => x.url.includes('/rest/v1/rpc/rpc_claim_session_with_ip')).length, 0, '직접 RPC 호출 없음 (service_role 전용 · Edge Function 만)');
        """)

        run(page, "heartbeat action 전달 · 기본 action 은 claim", r"""
            window.__t.reset();
            window.__t.setSession();
            await EclipseBackend.reload(window.__t.cfg());
            const SID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
            window.__t.responder = () => ({ status: 200, body: { ok: true, active_count: 3, limit: 5 } });
            const hb = await EclipseBackend.claimSession(SID, 'heartbeat');
            assert(hb.ok === true && hb.action === 'heartbeat', 'heartbeat ok');
            eqj(JSON.parse(window.__t.lastCall('/session-guard').body), { action: 'heartbeat', session_id: SID }, 'heartbeat body');
            window.__t.responder = () => ({ status: 200, body: { ok: true, active_count: 3, limit: 5 } });
            const df = await EclipseBackend.claimSession(SID);
            assert(df.ok === true && df.action === 'claim', 'default claim');
            eqj(JSON.parse(window.__t.lastCall('/session-guard').body), { action: 'claim', session_id: SID }, 'default body action=claim');
        """)

        run(page, "429 IP_LIMIT_EXCEEDED → ok:false · reason/limit/active_count/message 그대로 (강력 차단 신호)", r"""
            window.__t.reset();
            window.__t.setSession();
            await EclipseBackend.reload(window.__t.cfg());
            const SID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
            const MSG = '동일 네트워크(IP)에서 최대 5개 계정까지만 동시 접속할 수 있습니다.';
            window.__t.responder = (rec) => {
              if (rec.url.endsWith('/functions/v1/session-guard')) {
                return { status: 429, body: { ok: false, reason: 'IP_LIMIT_EXCEEDED', limit: 5, active_count: 5, message: MSG } };
              }
              return { status: 200, body: {} };
            };
            const r = await EclipseBackend.claimSession(SID, 'claim');
            assert(r.ok === false && r.reason === 'IP_LIMIT_EXCEEDED', 'blocked reason ' + JSON.stringify(r));
            eqj([r.limit, r.active_count, r.httpStatus, r.message], [5, 5, 429, MSG], '429 passthrough');
            // reason 만 IP_LIMIT_EXCEEDED 이고 상태가 200 이어도 차단으로 처리
            window.__t.responder = () => ({ status: 200, body: { ok: false, reason: 'IP_LIMIT_EXCEEDED', limit: 5, active_count: 5 } });
            const r2 = await EclipseBackend.claimSession(SID, 'heartbeat');
            assert(r2.ok === false && r2.reason === 'IP_LIMIT_EXCEEDED' && r2.httpStatus === 200, 'reason based block');
            assert(r2.message === MSG, 'default message');
        """)

        run(page, "404 미배포 · 네트워크 실패 · 5xx → fail-closed: ok:false (GUARD_NOT_DEPLOYED · GUARD_UNREACHABLE · RPC_ERROR)", r"""
            window.__t.reset();
            window.__t.setSession();
            await EclipseBackend.reload(window.__t.cfg());
            const SID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
            window.__t.responder = (rec) => (rec.url.endsWith('/functions/v1/session-guard') ? { status: 404, body: { message: 'Function not found' } } : { status: 200, body: {} });
            const r404 = await EclipseBackend.claimSession(SID, 'claim');
            assert(r404.ok === false && r404.reason === 'GUARD_NOT_DEPLOYED' && r404.httpStatus === 404, '404 fail-closed ' + JSON.stringify(r404));
            assert(typeof r404.message === 'string' && r404.message.length > 0, '404 message');

            window.__t.reset();
            window.__t.setSession();
            await EclipseBackend.reload(window.__t.cfg());
            window.__t.responder = (rec) => (rec.url.endsWith('/functions/v1/session-guard') ? { networkError: true } : { status: 200, body: {} });
            const rNet = await EclipseBackend.claimSession(SID, 'claim');
            assert(rNet.ok === false && rNet.reason === 'GUARD_UNREACHABLE', 'network fail-closed ' + JSON.stringify(rNet));
            assert(EclipseBackend.isServer() === true, 'network 실패로 로컬 강등되지 않는다');

            window.__t.reset();
            window.__t.setSession();
            await EclipseBackend.reload(window.__t.cfg());
            window.__t.responder = (rec) => (rec.url.endsWith('/functions/v1/session-guard') ? { status: 500, body: { ok: false, reason: 'RPC_ERROR' } } : { status: 200, body: {} });
            const r500 = await EclipseBackend.claimSession(SID, 'claim');
            assert(r500.ok === false && r500.reason === 'RPC_ERROR' && r500.httpStatus === 500, '500 fail-closed ' + JSON.stringify(r500));
        """)

        run(page, "401 → ok:false UNAUTHORIZED (세션 만료 안내) · 로그인 없음 → 네트워크 호출 없이 UNAUTHORIZED · session_id 없음 → BAD_SESSION_ID", r"""
            window.__t.reset();
            window.__t.setSession();
            await EclipseBackend.reload(window.__t.cfg());
            window.__t.responder = (rec) => (rec.url.endsWith('/functions/v1/session-guard') ? { status: 401, body: { ok: false, reason: 'UNAUTHORIZED', message: '로그인 세션이 만료되었습니다. 다시 로그인해 주세요.' } } : { status: 200, body: {} });
            const r401 = await EclipseBackend.claimSession('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'claim');
            assert(r401.ok === false && r401.reason === 'UNAUTHORIZED' && r401.httpStatus === 401, '401 ' + JSON.stringify(r401));
            assert(String(r401.message).includes('만료'), '만료 안내 message: ' + r401.message);

            window.__t.reset();
            window.__t.clearSession();
            await EclipseBackend.reload(window.__t.cfg());
            window.__t.responder = () => ({ status: 200, body: {} });
            const rNo = await EclipseBackend.claimSession('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'claim');
            assert(rNo.ok === false && rNo.reason === 'UNAUTHORIZED', 'no session → UNAUTHORIZED ' + JSON.stringify(rNo));
            eqj(window.__t.calls.filter(x => x.url.includes('/session-guard')).length, 0, 'no session → no guard call');

            window.__t.reset();
            window.__t.setSession();
            await EclipseBackend.reload(window.__t.cfg());
            window.__t.responder = () => ({ status: 200, body: {} });
            const rBad = await EclipseBackend.claimSession('', 'claim');
            assert(rBad.ok === false && rBad.reason === 'BAD_SESSION_ID', 'bad session ' + JSON.stringify(rBad));
            eqj(window.__t.calls.filter(x => x.url.includes('/session-guard')).length, 0, 'bad id → no guard call');
        """)

        browser.close()

    print(f"\n=== backend.js 브라우저 실행 테스트: {PASS} 통과, {FAIL} 실패 ===")
    for f in FAILURES:
        print("  FAILED: " + f)
    return 1 if FAIL else 0


if __name__ == "__main__":
    sys.exit(main())
