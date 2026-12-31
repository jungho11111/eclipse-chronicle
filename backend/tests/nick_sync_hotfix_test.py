#!/usr/bin/env python3
# =====================================================================
#  tests/nick_sync_hotfix_test.py — 거래소 닉네임 서버 동기화 핫픽스 검증
#  (2026-12-31 · build 2026123101)
#
#  실제 game/index.html 을 Chromium(Playwright)에서 로드한 뒤
#  window.EclipseBackend 만 모킹해 다음을 검증한다:
#    ① 기존 유저 복구: 로컬 닉네임 '샤코' + 서버 profile.nickname = null
#       → 거래소 등록 클릭 시 setNickname('샤코') 가 listMainHero 보다 먼저 호출 → 등록 성공
#    ② 신규 캐릭터 생성(confirmCreate) → setNickname('새캐릭') 호출
#    ③ 등록 버튼 연타(4회) → getProfile/setNickname/listMainHero 각 1회, 성공 토스트 1개
#    ④ 서버 EC409(중복) → 토스트 + 닉네임 재입력 모달 오픈, list RPC 미호출
#       → 모달에서 새 닉네임 저장 시 setNickname(새 닉네임) 성공·nickDup 해제·다시 고정(locked)
#    ⑤ 정상 저장된 닉네임은 기존처럼 고정(openNickModal 잠금)
#    ⑥ 장비 등록(serverListGear)도 setNickname 선행 후 listGearSnapshot
#    ⑦ 로그인/재접속 동기화(AUTH.start → State.syncNicknameOnLogin)
#
#  실행:
#    LD_LIBRARY_PATH=/workspace/.pwlibs/usr/lib/x86_64-linux-gnu \
#    PLAYWRIGHT_BROWSERS_PATH=/workspace/.pw-browsers \
#    python3 backend/tests/nick_sync_hotfix_test.py
# =====================================================================
import json
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent.parent
INDEX = (ROOT / "game" / "index.html").resolve().as_uri()

PASS = 0
FAIL = 0
FAILURES = []


def check(name, cond, detail=""):
    global PASS, FAIL
    if cond:
        PASS += 1
        print(f"  \u2714 {name}")
    else:
        FAIL += 1
        FAILURES.append(f"{name} :: {detail}")
        print(f"  \u2718 {name} — {detail}")


HARNESS = r"""
window.__t = {
  calls: [], serverNick: null, dup: false, delayMs: 0, failList: false, gold: 10000000,
  reset() { this.calls = []; this.delayMs = 0; this.failList = false; this.dup = false; },
  sleep(ms) { return new Promise(r => setTimeout(r, ms)); },
  rec(name, arg) { this.calls.push({ name, arg, t: Date.now() }); },
  names() { return this.calls.map(c => c.name); },
  install() {
    const T = this, B = window.EclipseBackend;
    B.isServer = function () { return true; };
    B.ready = Promise.resolve('server');
    B.getSession = async function () { return { ok: true, mode: 'server', session: T.session }; };
    B.getProfile = async function () {
      T.rec('getProfile');
      if (T.delayMs) await T.sleep(T.delayMs);
      return { ok: true, mode: 'server', profile: { nickname: T.serverNick, gold: 0, gems: 0 } };
    };
    B.setNickname = async function (n) {
      T.rec('setNickname', n);
      if (T.delayMs) await T.sleep(T.delayMs);
      if (T.dup) return { ok: false, error: { code: 'EC409', message: '이미 사용 중인 닉네임입니다' } };
      T.serverNick = n;
      return { ok: true, mode: 'server', nickname: n, syncedListings: 0 };
    };
    B.listMainHero = async function (snap, price) {
      T.rec('listMainHero', price);
      if (T.delayMs) await T.sleep(T.delayMs);
      if (T.failList) return { ok: false, error: { code: 'EC500', message: '일시 오류' } };
      if (!T.serverNick) return { ok: false, error: { code: 'EC409', message: '거래소 등록 전에 닉네임을 설정해 주세요' } };
      const fee = Math.round(price * 0.05);
      return { ok: true, listingId: 'L-hero-1', fee, price, expiresAt: new Date(Date.now() + 3 * 86400000).toISOString(), gold: T.gold - fee };
    };
    B.listGearSnapshot = async function (snap, price) {
      T.rec('listGearSnapshot', price);
      if (T.delayMs) await T.sleep(T.delayMs);
      if (!T.serverNick) return { ok: false, error: { code: 'EC409', message: '거래소 등록 전에 닉네임을 설정해 주세요' } };
      const fee = Math.round(price * 0.05);
      return { ok: true, listingId: 'L-gear-1', fee, price, gold: T.gold - fee };
    };
    ['fetchHeroMarketListings', 'fetchMarketListings', 'fetchMyHeroListings', 'fetchMyGearListings'].forEach(function (fn) {
      B[fn] = async function () { T.rec(fn); return { ok: true, listings: [] }; };
    });
  },
  toasts() {
    return Array.from(document.querySelectorAll('#toast-root .toast')).map(t => t.textContent);
  },
  freshSave(nick) {
    const T = this;
    try { UI.closeModal(); } catch (e) {}
    try { if (State.party) State.sel.hireSell = null; } catch (e) {}
    document.getElementById('toast-root').innerHTML = '';
    localStorage.clear();
    State.reset();
    State.hasSave = false;
    State.newGame('berserker', nick, 0);
    State.profile.level = 10;
    State.profile.gold = T.gold;
    State.party[0].name = nick;
    State.party[0].lvl = 10;
    State.save();
    if (State._srvNickCacheClear) State._srvNickCacheClear();
    T.serverNick = null; T.dup = false; T.reset();
  },
  login() {
    AUTH.server = true; AUTH.phase = 'ready';
    AUTH.session = { userId: 'u-1', email: 'tester@eclipse.test', accessToken: 'tok', expiresAt: Date.now() + 3600000 };
  },
  openHeroSell() {
    UI.sel.hireTab = 1;
    UI.hireOpenSell('hero');
    const btn = document.getElementById('sp-submit');
    return !!btn && !btn.disabled;
  },
};

window.__tests = {
  /* ① 기존 유저: 로컬 '샤코' + 서버 nickname null → 등록 클릭 시 setNickname 선행 → 등록 성공 */
  async t1_existingUserRecovery() {
    const T = window.__t;
    T.freshSave('샤코'); T.login(); T.serverNick = null; T.install();
    const ready = T.openHeroSell();
    if (!ready) return { ok: false, why: 'sp-submit not ready' };
    document.getElementById('sp-submit').click();
    for (let i = 0; i < 60 && !T.names().includes('listMainHero'); i++) await T.sleep(25);
    await T.sleep(120);
    const names = T.names();
    const iSet = names.indexOf('setNickname'), iList = names.indexOf('listMainHero');
    const ok = names[iSet + 1 - 1] === 'setNickname' && T.calls[iSet].arg === '샤코' && iList > iSet && T.serverNick === '샤코';
    const toasts = T.toasts().join(' | ');
    return { ok, names, arg0: T.calls[iSet] && T.calls[iSet].arg, serverNick: T.serverNick, toasts, nickDup: !!State.profile.nickDup };
  },

  /* ② 신규 캐릭터 생성 → setNickname 호출 */
  async t2_newCharacterSync() {
    const T = window.__t;
    T.freshSave('샤코'); T.login(); T.serverNick = null; T.install();
    UI.sel.createCls = 'berserker'; UI.sel.createNick = '새캐릭'; UI.sel.createSlot = -1;
    UI.confirmCreate();
    for (let i = 0; i < 60 && !T.names().includes('setNickname'); i++) await T.sleep(25);
    await T.sleep(80);
    const names = T.names();
    const call = T.calls.find(c => c.name === 'setNickname');
    const ok = !!call && call.arg === '새캐릭' && T.serverNick === '새캐릭' && State.profile.nickname === '새캐릭';
    return { ok, names, arg: call && call.arg, serverNick: T.serverNick, localNick: State.profile.nickname, toasts: T.toasts().join(' | ') };
  },

  /* ③ 연타(4회) — 요청 중 중복 클릭 무시: RPC 각 1회, 토스트 1개 */
  async t3_rapidClicks() {
    const T = window.__t;
    T.freshSave('샤코'); T.login(); T.serverNick = null; T.install();
    const ready = T.openHeroSell();
    if (!ready) return { ok: false, why: 'sp-submit not ready' };
    T.delayMs = 40;
    const btn = document.getElementById('sp-submit');
    btn.click(); btn.click(); btn.click(); btn.click();
    /* DOM disabled 확인 */
    const disabledDuring = btn.disabled;
    for (let i = 0; i < 80 && !T.names().includes('listMainHero'); i++) await T.sleep(25);
    await T.sleep(200);
    const count = n => T.names().filter(x => x === n).length;
    const ok = count('getProfile') === 1 && count('setNickname') === 1 && count('listMainHero') === 1 && disabledDuring && T.toasts().length === 1;
    return { ok, getProfile: count('getProfile'), setNickname: count('setNickname'), listMainHero: count('listMainHero'), disabledDuring, toasts: T.toasts().length };
  },

  /* ④ 서버 EC409(중복) → 토스트 + 재입력 모달, list RPC 없음 → 새 닉네임 저장 → 정상 */
  async t4_duplicateEc409() {
    const T = window.__t;
    T.freshSave('샤코'); T.login(); T.serverNick = null; T.dup = true; T.install();
    const ready = T.openHeroSell();
    if (!ready) return { ok: false, why: 'sp-submit not ready' };
    document.getElementById('sp-submit').click();
    for (let i = 0; i < 60 && !State.profile.nickDup; i++) await T.sleep(25);
    await T.sleep(120);
    const afterDup = {
      nickDup: !!State.profile.nickDup,
      modal: document.querySelector('#modal-root.open .modal-panel') && document.querySelector('#modal-root.open .modal-panel').dataset.modal,
      heading: (document.querySelector('#modal-root .modal-top h3') || {}).textContent,
      listCalled: T.names().includes('listMainHero'),
      toasts: T.toasts().join(' | '),
    };
    /* 모달에서 새 닉네임 입력 → 저장 */
    T.dup = false; T.reset();
    const inp = document.getElementById('nickm-input');
    if (!inp) return { ok: false, why: 'nick modal input missing', afterDup };
    inp.value = '샤코2';
    UI.onNickModalInput('샤코2');
    await UI.nickModalSave();
    await T.sleep(80);
    const afterSave = {
      nick: State.profile.nickname,
      nickDup: !!State.profile.nickDup,
      serverNick: T.serverNick,
      names: T.names(),
      modalOpen: !!document.querySelector('#modal-root.open .modal-panel'),
      lockedAgain: State.setNickname('또다른이름').code,
      partyName: State.party[0].name,
    };
    /* 새 닉네임으로 다시 거래소 등록 → 서버 캐시 히트로 setNickname 없이 listMainHero 성공 */
    T.reset();
    const retry = await State.serverListMainHero(1000);
    const retryNames = T.names();
    const topbarHtml = topbar({ nick: true });
    const ok = afterDup.nickDup && afterDup.modal === 'nick' && !afterDup.listCalled
      && afterDup.toasts.indexOf('이미 사용 중인 닉네임입니다') >= 0
      && afterSave.nick === '샤코2' && !afterSave.nickDup && afterSave.serverNick === '샤코2'
      && afterSave.names.includes('setNickname') && afterSave.lockedAgain === 'locked'
      && retry.ok === true && retryNames.indexOf('setNickname') < 0 && retryNames.indexOf('listMainHero') >= 0
      && topbarHtml.indexOf('tb-nick-ro') >= 0 && topbarHtml.indexOf('UI.openNickModal') < 0;
    return { ok, afterDup, afterSave, retryOk: retry.ok, retryNames, topbarRo: topbarHtml.indexOf('tb-nick-ro') >= 0 };
  },

  /* ④-b 중복 상태에서 상단 바 닉네임은 다시 설정 버튼(tb-nick)으로 바뀐다 */
  async t4b_dupTopbarButton() {
    const T = window.__t;
    T.freshSave('샤코'); T.login(); T.serverNick = null; T.dup = true; T.install();
    const r = await State.syncNicknameOnLogin();
    const html = topbar({ nick: true });
    const ok = r.ok === false && r.dup === true && !!State.profile.nickDup
      && html.indexOf('class="tb-nick"') >= 0 && html.indexOf("UI.openNickModal('lobby')") >= 0;
    return { ok, r, nickDup: !!State.profile.nickDup, hasBtn: html.indexOf('class="tb-nick"') >= 0 };
  },

  /* ⑤ 정상 저장된 닉네임은 고정 유지 — openNickModal 차단, setNickname locked */
  async t5_lockedAfterSync() {
    const T = window.__t;
    T.freshSave('고정닉'); T.login(); T.serverNick = '고정닉'; T.install();
    const r = State.setNickname('변경시도');
    UI.openNickModal('lobby');
    await T.sleep(40);
    const modal = document.querySelector('#modal-root.open .modal-panel[data-modal="nick"]');
    const ok = r.ok === false && r.code === 'locked' && !modal && State.profile.nickname === '고정닉';
    return { ok, setCode: r.code, modalOpen: !!modal, nick: State.profile.nickname, toasts: T.toasts().join(' | ') };
  },

  /* ⑥ 장비 등록도 setNickname 선행 → listGearSnapshot */
  async t6_gearListingPrelude() {
    const T = window.__t;
    T.freshSave('샤코'); T.login(); T.serverNick = null; T.install();
    State.inv.bag.push({ uid: 4242, slot: 'weapon', baseKey: '장검', grade: 3, enh: 0, ilvl: 5, bonus: [], skill: null, name: '영웅 등급 장검' });
    const res = await State.serverListGear(4242, 5000);
    const names = T.names();
    const iSet = names.indexOf('setNickname'), iList = names.indexOf('listGearSnapshot');
    const ok = res.ok === true && iSet >= 0 && iList > iSet && T.calls[iSet].arg === '샤코' && T.serverNick === '샤코';
    return { ok, names, res: res.ok, msg: res.msg || '', serverNick: T.serverNick };
  },

  /* ⑦ 로그인/재접속(AUTH.start) → syncNicknameOnLogin 으로 즉시 복구 */
  async t7_loginSync() {
    const T = window.__t;
    T.freshSave('샤코'); T.serverNick = null; T.dup = false; T.install();
    AUTH.phase = 'idle'; AUTH._promise = null; AUTH.session = null; AUTH.server = false; AUTH.busy = false;
    T.session = { userId: 'u-1', email: 'tester@eclipse.test', accessToken: 'tok', expiresAt: Date.now() + 3600000 };
    AUTH.start();
    for (let i = 0; i < 80 && !T.names().includes('setNickname'); i++) await T.sleep(25);
    await T.sleep(80);
    const names = T.names();
    const call = T.calls.find(c => c.name === 'setNickname');
    const ok = !!call && call.arg === '샤코' && T.serverNick === '샤코' && !!AUTH.session;
    return { ok, names, arg: call && call.arg, serverNick: T.serverNick, hasSession: !!AUTH.session };
  },
};
"""


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--no-sandbox"])
        ctx = browser.new_context(viewport={"width": 1280, "height": 720})
        page = ctx.new_page()
        page_errors = []
        console_errors = []
        page.on("pageerror", lambda e: page_errors.append(str(e)))
        page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" else None)

        page.goto(INDEX)
        page.wait_for_function("() => typeof UI !== 'undefined' && UI.cur === 'title'", timeout=15000)
        page.wait_for_timeout(300)
        page.evaluate(HARNESS)
        page.evaluate("window.__t.install()")

        tests = [
            ("t1_existingUserRecovery", "① 기존 유저 복구 — setNickname('샤코') 선행 → 거래소 등록 성공"),
            ("t2_newCharacterSync", "② 신규 캐릭터 생성 → setNickname 호출"),
            ("t3_rapidClicks", "③ 등록 연타 4회 → RPC 1회씩 · 토스트 1개"),
            ("t4_duplicateEc409", "④ 서버 EC409 중복 → 재입력 모달 → 새 닉네임 저장 → 다시 고정"),
            ("t4b_dupTopbarButton", "④-b 중복(EC409) 상태 상단 바 → 닉네임 다시 설정 버튼"),
            ("t5_lockedAfterSync", "⑤ 정상 동기화된 닉네임은 기존처럼 고정"),
            ("t6_gearListingPrelude", "⑥ 장비 등록도 setNickname 선행 → listGearSnapshot"),
            ("t7_loginSync", "⑦ 로그인/재접속(AUTH.start) 시 자동 동기화"),
        ]
        for fn, label in tests:
            try:
                res = page.evaluate(f"() => window.__tests.{fn}()")
            except Exception as e:  # noqa: BLE001
                res = {"ok": False, "why": str(e).split("\n")[0]}
            check(label, bool(res.get("ok")), json.dumps(res, ensure_ascii=False)[:900])
            if not res.get("ok"):
                print("      detail:", json.dumps(res, ensure_ascii=False)[:900])

        page.wait_for_timeout(300)
        check("콘솔 에러 0", len(console_errors) == 0, str(console_errors[:5]))
        check("페이지 에러 0", len(page_errors) == 0, str(page_errors[:5]))

        # ⑧ 로컬 모드(서버 미연결) 거래소 등록 회귀 확인 — 별도 컨텍스트
        ctx2 = browser.new_context(viewport={"width": 1280, "height": 720})
        page2 = ctx2.new_page()
        errs2 = []
        page2.on("pageerror", lambda e: errs2.append(str(e)))
        page2.goto(INDEX)
        page2.wait_for_function("() => typeof UI !== 'undefined' && UI.cur === 'title'", timeout=15000)
        lr = page2.evaluate("""async () => {
          localStorage.clear(); State.reset(); State.newGame('berserker', '로컬닉', 0);
          State.profile.level = 10; State.profile.gold = 1000000; State.save();
          UI.sel.hireTab = 1; UI.hireOpenSell('hero');
          const btn = document.getElementById('sp-submit');
          const wasDisabled = btn.disabled;
          btn.click(); await new Promise(r => setTimeout(r, 300));
          return { wasDisabled, toasts: Array.from(document.querySelectorAll('#toast-root .toast')).map(t => t.textContent) };
        }""")
        lr_ok = (not lr["wasDisabled"]) and any("고용 등록 완료" in t for t in lr["toasts"]) and len(errs2) == 0
        check("⑧ 로컬 모드 거래소 등록 회귀 없음", lr_ok, json.dumps(lr, ensure_ascii=False)[:500])
        ctx2.close()

        browser.close()

    print(f"\n결과: 통과 {PASS} · 실패 {FAIL}")
    if FAILURES:
        print("실패 목록:")
        for f in FAILURES:
            print("  -", f)
    sys.exit(0 if FAIL == 0 else 1)


if __name__ == "__main__":
    main()
