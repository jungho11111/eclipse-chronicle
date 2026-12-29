/* =====================================================================
 *  native-bridge.js — 에클립스 크로니클 네이티브 Android(com.eclipsechronicle.game) 브리지
 * ---------------------------------------------------------------------
 *  Android MainActivity 가 주입한 window.EclipseNative (@JavascriptInterface) 를 게임에 연결한다.
 *
 *  1) Google 로그인
 *     EclipseBackend.signInWithGoogle() 은 window.EclipseGoogleAuth.signIn() 훅이 있으면
 *     웹 OAuth 리다이렉트(supabase.co) 대신 이 훅을 부른다.
 *     → EclipseNative.signInWithGoogle() (Credential Manager 네이티브 바텀시트)
 *     → 성공: onNativeGoogleSignIn(idToken)  → { idToken } 으로 resolve
 *     → 실패/취소: onNativeGoogleSignInError(code, message) → Error 로 reject (토스트 안내)
 *
 *  2) 보상형 광고
 *     기존 AdBridge.showRewarded(placement, onComplete, onCancel) 를 네이티브 AdMob 보상형으로 교체.
 *     → EclipseNative.showRewardedAd(callbackId)
 *     → 시청 완료: onNativeAdReward(callbackId, true)  → onComplete()
 *     → 취소/실패: onNativeAdReward(callbackId, false) → onCancel()
 *     window.EclipseNative 가 없으면(웹/미니앱) 아무것도 바꾸지 않는다.
 * ===================================================================== */
(function () {
  'use strict';

  var N = window.EclipseNative;
  if (!N) return;

  /* ---------------- 1) Google 로그인 브리지 ---------------- */
  var googleWaiter = null;
  var googleTimer = 0;

  function clearGoogleWaiter() {
    if (googleTimer) { clearTimeout(googleTimer); googleTimer = 0; }
    var w = googleWaiter;
    googleWaiter = null;
    return w;
  }

  window.EclipseGoogleAuth = {
    signIn: function () {
      return new Promise(function (resolve, reject) {
        if (googleWaiter) { reject(new Error('Google 로그인이 이미 진행 중입니다.')); return; }
        googleWaiter = { resolve: resolve, reject: reject };
        googleTimer = setTimeout(function () {
          var w = clearGoogleWaiter();
          if (w) {
            var err = new Error('Google 로그인 응답 시간이 초과되었습니다. 다시 눌러 주세요.');
            err.code = 'TIMEOUT';
            w.reject(err);
          }
        }, 16000);
        try {
          N.signInWithGoogle();
        } catch (e) {
          clearGoogleWaiter();
          reject(new Error('네이티브 Google 로그인을 시작하지 못했습니다.'));
        }
      });
    }
  };

  window.onNativeGoogleSignIn = function (idToken) {
    var w = clearGoogleWaiter();
    if (!w) return;
    if (!idToken) { w.reject(new Error('Google 로그인 토큰을 받지 못했습니다.')); return; }
    w.resolve({ idToken: String(idToken) });
  };

  window.onNativeGoogleSignInError = function (code, message) {
    var w = clearGoogleWaiter();
    if (!w) return;
    var err = new Error(message || 'Google 로그인에 실패했습니다.');
    err.code = code || 'GOOGLE_AUTH_FAILED';
    w.reject(err);
  };

  /* 네이티브 로그인은 웹 OAuth 처럼 페이지를 새로고침(리다이렉트)하지 않으므로,
     AUTH.signIn() 의 .then 은 AUTH.session 을 갱신하지 않는다(웹은 해시 콜백 때 AUTH.start 가 읽음).
     → EclipseBackend.signInWithGoogle() 이 세션을 돌려주면 AUTH.start() 를 다시 돌려
       AUTH.session 반영 · 세션 가드 claim · 5001 관리자 자동 충전까지 AUTH.start 경로 그대로 태운다. */
  if (window.EclipseBackend && typeof window.EclipseBackend.signInWithGoogle === 'function') {
    var origSignInWithGoogle = window.EclipseBackend.signInWithGoogle;
    window.EclipseBackend.signInWithGoogle = function (opts) {
      return origSignInWithGoogle.call(window.EclipseBackend, opts).then(function (r) {
        if (r && r.ok && r.session && typeof AUTH !== 'undefined' && AUTH) {
          setTimeout(function () {
            try { AUTH.start(); } catch (e) {}
          }, 0);
        }
        return r;
      });
    };
  }

  /* ---------------- 2) 보상형 광고 브리지 ---------------- */
  var adSeq = 0;
  var adPending = {};

  function finishAd(callbackId, rewarded) {
    var p = adPending[callbackId];
    if (p) delete adPending[callbackId];
    if (typeof AdBridge !== 'undefined' && AdBridge && AdBridge._nativeId === callbackId) {
      try { if (AdBridge._clear) AdBridge._clear(); } catch (e) {}
      AdBridge.active = false;
      AdBridge.placement = null;
      AdBridge.onComplete = null;
      AdBridge.onCancel = null;
      AdBridge._nativeId = null;
    }
    if (!p) return;
    if (rewarded === true || rewarded === 'true') {
      if (typeof p.onComplete === 'function') p.onComplete();
    } else {
      if (typeof p.onCancel === 'function') p.onCancel();
    }
  }

  window.onNativeAdReward = function (callbackId, rewarded) {
    finishAd(callbackId, rewarded);
  };

  if (typeof AdBridge !== 'undefined' && AdBridge && typeof AdBridge.showRewarded === 'function' && typeof N.showRewardedAd === 'function') {
    var origShow = AdBridge.showRewarded.bind(AdBridge);
    AdBridge.showRewarded = function (placement, onComplete, onCancel) {
      if (this.active) return;
      try { if (this._clear) this._clear(); } catch (e) {}
      var id = 'ad_' + (++adSeq) + '_' + Date.now();
      adPending[id] = { onComplete: onComplete || null, onCancel: onCancel || null };
      this.active = true;
      this.placement = placement || '';
      this.onComplete = onComplete || null;
      this.onCancel = onCancel || null;
      this._nativeId = id;
      try {
        N.showRewardedAd(id);
      } catch (e) {
        finishAd(id, false);
      }
    };
    /* 웹 데모용 취소 버튼은 네이티브 광고 중엔 모달이 없으므로 기존 동작 유지 */
    AdBridge._origShowRewarded = origShow;
    /* 네이티브 전면광고는 JS 로 닫을 수 없다 — cancel() 이 불리면 대기 콜백만 취소 처리(이중 지급 방지) */
    var origCancel = AdBridge.cancel.bind(AdBridge);
    AdBridge.cancel = function () {
      var id = this._nativeId;
      if (id && adPending[id]) {
        delete adPending[id];
        try { if (this._clear) this._clear(); } catch (e) {}
        this.active = false;
        this.placement = null;
        this.onComplete = null;
        this.onCancel = null;
        this._nativeId = null;
        return;
      }
      origCancel();
    };
  }
})();
