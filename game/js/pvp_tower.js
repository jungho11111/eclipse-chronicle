/* =========================================================
   ECLIPSE CHRONICLE v3 — pvp_tower.js  (2026-12-29)
   결투장(PvP) · 무한의 탑(50층 슬라이드) 화면 + UI 핸들러
   · 데이터·상태 로직: data.js (PVP_* / TOWER_* / pvpUnitsFromSnapshot / towerFloorInfo / pvpLockInfo)
                      state.js (State.ensurePvp / pvpApplyServer / pvpDefenseSnapshot / towerClear / towerMailClaim …)
   · v1.1.0: AI 라이벌 100명 제거 — Supabase pvp_rankings 실유저 스냅샷 기반 (서버 미연결 시 가짜 이름 0)
   · 전투: battle.js (Battle.startPvp / startTower / 광폭화)
   ========================================================= */
'use strict';

/* =========================================================
   공통 헬퍼
   ========================================================= */
function pvpFmtReset(ms) {
  if (ms <= 0) return '곧 정산';
  const totalMin = Math.floor(ms / 60000);
  const d = Math.floor(totalMin / 1440), h = Math.floor((totalMin % 1440) / 60), m = totalMin % 60;
  if (d > 0) return `${d}일 ${h}시간`;
  if (h > 0) return `${h}시간 ${m}분`;
  return `${Math.max(1, m)}분`;
}

/* v1.1.0 실유저 결투장 행 — 서버 pvp_view.near / rows 만 사용 (가짜 봇 이름 절대 금지) */
function pvpJobName(cls) { return (CLASSES[cls] && CLASSES[cls].name) || ''; }
/* 020 — 시즌 표시용: KST 날짜 라벨 (YYYY-MM-DD) */
function pvpKstDateLabel(iso) {
  const t = Date.parse(iso || '');
  if (!Number.isFinite(t)) return '';
  const k = new Date(t + 9 * 3600 * 1000);
  return k.getUTCFullYear() + '-' + String(k.getUTCMonth() + 1).padStart(2, '0') + '-' + String(k.getUTCDate()).padStart(2, '0');
}
function pvpSeasonRangeLabel(s) {
  const a = pvpKstDateLabel(s && s.seasonStartAt), b = pvpKstDateLabel(s && s.seasonEndAt);
  return (a && b) ? `${a} ~ ${b}` : '';
}
/* 020 — 시즌 종료(우편 정산)까지 표시: 서버 시즌 정보가 없을 때는 PVP_OPEN_AT_KST + 7일 기준 */
function pvpSettleAtMs() {
  const openAt = (typeof pvpOpenAtMs === 'function') ? pvpOpenAtMs() : 0;
  return openAt ? (openAt + PVP_SEASON_DAYS * 86400 * 1000) : 0;
}

function pvpNearRowHtml(r, idx) {
  const chk = State.pvpCanChallenge(idx);
  const action = chk.ok
    ? `<button class="btn btn-ember btn-xs pv-go" onclick="UI.pvpChallenge(${idx})">도전</button>`
    : `<span class="pv-out">${chk.code === 'limit' ? '횟수 소진' : (chk.code === 'locked' ? '오픈 전' : (chk.code === 'range' ? '범위 밖' : (chk.code === 'defense' ? '방어 등록' : '대기')))}</span>`;
  return `<div class="pv-row${chk.ok ? '' : ' far'}" data-rank="${r.rank}" data-uid="${escAttr(r.user_id || '')}">
      <span class="pv-rk">${r.rank}</span>
      <span class="pv-nm"><b>${escAttr(r.nickname || '')}</b><em>${escAttr(pvpJobName(r.job))} · Lv.${r.level | 0}</em></span>
      <span class="pv-pw">${fmt(r.cp || 0)}</span>
      <span class="pv-rt">${fmt(r.rating || 0)}</span>
      ${action}
    </div>`;
}

function pvpAllRowHtml(r) {
  const me = !!r.is_me;
  const nm = escAttr(r.nickname || '');
  const sub = `${escAttr(pvpJobName(r.job))} · Lv.${r.level | 0}`;
  return `<div class="pv-row${me ? ' me' : ''}" data-rank="${r.rank}">
      <span class="pv-rk">${r.rank}</span>
      <span class="pv-nm"><b>${nm}</b><em>${sub}</em></span>
      <span class="pv-pw">${fmt(r.cp || 0)}</span>
      <span class="pv-rt">${fmt(r.rating || 0)}</span>
      ${me ? '<span class="pv-tag">나</span>' : '<span class="pv-out">-</span>'}
    </div>`;
}

/* =========================================================
   PvP (결투장) 화면 — v1.1.0 실유저 전환
   · 시즌 오픈 전(2027-01-04 00:00 KST 전): `DB 종합중` 잠금 화면만 노출 (미리보기 없음)
   · 오픈 후: 서버 pvp_rankings 실유저 후보(20위 위까지) + 전체 100 + 내 순위 고정
   · 서버 미연결/로딩: "결투장 데이터를 불러오는 중입니다" — 가짜 AI 이름 0
   ========================================================= */
function renderPvp() {
  const el = document.getElementById('scr-pvp'); if (!el) return;
  const lk = State.pvpLockState();
  if (lk.locked) {
    const settleMs = pvpSettleAtMs();
    const settleLabel = settleMs ? pvpKstDateLabel(new Date(settleMs).toISOString()) : '';
    const settleShort = settleLabel ? (parseInt(settleLabel.slice(5, 7), 10) + '/' + parseInt(settleLabel.slice(8, 10), 10)) : '';
    el.innerHTML = `
      <div class="bg" style="background-image:url('assets/bg_battle_throne.webp')"></div>
      <div class="pv-scrim"></div>
      ${topbar({ back: true, title: '결투장' })}
      <div class="pv-lock-wrap">
        <div class="pv-lock-panel panel studs">
          <span class="pv-lock-ico"><i class="ci ci-lock"></i></span>
          <div class="pv-lock-k">DB 종합중</div>
          <div class="pv-lock-sub">결투장 시즌 랭킹전을 준비하고 있습니다</div>
          <div class="pv-lock-cd"><span>오픈까지</span><b id="pv-lock-cd">${lk.days}일 ${lk.hours}시간</b></div>
          <div class="pv-lock-when">오픈 예정 · ${lk.openLabel}</div>
          <div class="pv-lock-note">${lk.openLabel || '2027-01-11 00:00 KST'} 오픈 · ${PVP_SEASON_DAYS}일 집계 후${settleShort ? ' ' + settleShort : ''} 정산 지급 · 하루 ${PVP_DAILY_FREE}회+광고 ${PVP_DAILY_AD_EXTRA}회</div>
          <div class="pv-lock-note">시즌 종료 시 우편함 자동 지급 · 1위 1억 G</div>
        </div>
      </div>`;
    HUD.sync();
    return;
  }
  const p = State.ensurePvp();
  const s = p.server || { loaded: false, loading: false, error: '', near: [], rows: [], my: null };
  const serverMode = State.pvpServerMode();
  const rank = State.pvpRank();
  const rating = State.pvpRating();
  const weekly = pvpWeeklyReward(rank);
  const remaining = State.pvpDailyRemaining();
  const dailyMax = State.pvpDailyMax();
  const tab = UI.sel.pvpTab === 'all' ? 'all' : 'near';
  const settled = State.pvpSettledLatest();
  const seasonRange = pvpSeasonRangeLabel(s);
  const settleHtml = settled
    ? `<div class="pv-settle on"><span class="pv-set-lb">지난 시즌 정산</span><b class="pv-set-v">${settled.rank}위 · ${fmt(settled.gold)} G 우편 지급</b><button class="btn btn-ember btn-xs pv-claim" onclick="UI.openMail()">우편함</button></div>`
    : `<div class="pv-settle"><span class="pv-set-lb">시즌 정산</span><b class="pv-set-v">종료 후 우편함 자동 지급</b></div>`;
  const rewardRows = PVP_WEEKLY_REWARDS.map(t => {
    const mine = rank >= t.from && rank <= t.to;
    const exact = t.from === 1 ? `<em>${fmt(t.gold)}</em>` : '';
    return `<div class="pv-rw${mine ? ' mine' : ''}"><span class="pv-rw-l">${t.label}</span><b class="pv-rw-g">${fmtShort(t.gold)} G</b>${exact}</div>`;
  }).join('');

  let rowsHtml = '';
  const loaded = !!(s && s.loaded);
  if (!serverMode) {
    rowsHtml = `<div class="pv-empty pv-loading"><b>결투장 데이터를 불러오는 중입니다</b><em>결투장은 서버 연결 후 실유저와 겨룰 수 있습니다</em></div>`;
  } else if (!loaded) {
    rowsHtml = s.error
      ? `<div class="pv-empty pv-loading bad"><b>결투장 데이터를 불러오는 중입니다</b><em>${escAttr(s.error)}</em></div>`
      : `<div class="pv-empty pv-loading"><b>결투장 데이터를 불러오는 중입니다</b><em>실유저 랭킹을 불러오고 있습니다…</em></div>`;
  } else if (tab === 'near') {
    const near = State.pvpNear();
    rowsHtml = near.length ? near.map((r, i) => pvpNearRowHtml(r, i)).join('')
      : `<div class="pv-empty">도전할 수 있는 실유저가 아직 없습니다</div>`;
  } else {
    const rows = Array.isArray(s.rows) ? s.rows : [];
    rowsHtml = rows.length ? rows.map(pvpAllRowHtml).join('') : `<div class="pv-empty">아직 결투장 기록이 없습니다</div>`;
  }

  el.innerHTML = `
    <div class="bg" style="background-image:url('assets/bg_battle_throne.webp')"></div>
    <div class="pv-scrim"></div>
    ${topbar({ back: true, title: '결투장' })}
    <div class="pv-wrap">
      <div class="pv-head panel studs">
        <div class="pv-me">
          <div class="pv-cell"><span>내 순위</span><b id="pv-rank">${loaded ? rank + '위' : '-'}</b></div>
          <div class="pv-cell"><span>레이팅</span><b>${loaded ? fmt(rating) : '-'}</b></div>
          <div class="pv-cell"><span>남은 도전</span><b id="pv-remain">${remaining} / ${dailyMax}</b></div>
          <div class="pv-cell"><span>시즌 보상</span><b class="gold">${loaded ? fmtShort(weekly) + ' G' : '-'}</b></div>
          <div class="pv-cell"><span>정산까지</span><b>${pvpFmtReset(State.pvpSeasonEndMs())}</b></div>
        </div>
        ${settleHtml}
      </div>
      <div class="pv-main">
        <div class="pv-ladder panel studs">
          <div class="pv-lhead">
            <div class="pv-tabs">
              <button class="pv-tab${tab === 'near' ? ' on' : ''}" onclick="UI.pvpTab('near')">내 순위 주변</button>
              <button class="pv-tab${tab === 'all' ? ' on' : ''}" onclick="UI.pvpTab('all')">전체 100</button>
            </div>
          </div>
          <div class="pv-lcols"><span class="pv-col rk">순위</span><span class="pv-col nm">결투자</span><span class="pv-col pw">전투력</span><span class="pv-col rt">레이팅</span><span class="pv-col ac"></span></div>
          <div class="pv-lrows well" id="pv-rows">${rowsHtml}</div>
        </div>
        <div class="pv-side panel studs">
          <div class="pv-stitle">시즌 랭킹 보상</div>
          <div class="pv-rewards">${rewardRows}</div>
          <div class="pv-note">${seasonRange ? seasonRange + ' KST · ' : ''}종료 시 우편함 자동 지급</div>
          <div class="pv-note2">하루 무료 ${PVP_DAILY_FREE}회 + 광고 ${PVP_DAILY_AD_EXTRA}회(최대 ${PVP_DAILY_MAX}회) · 도전 ${PVP_CHALLENGE_RANGE}위 위까지 · 승리 시 순위 교환</div>
        </div>
      </div>
    </div>`;
  HUD.sync();
  if (serverMode && !loaded && !s.loading) {
    setTimeout(() => { if (UI.cur === 'pvp' && State.pvpSeasonOpen()) UI.pvpServerRefresh(false); }, 0);
  }
  const rowsEl = document.getElementById('pv-rows');
  if (rowsEl && loaded) {
    if (tab === 'all') rowsEl.scrollTop = 0;
    else {
      const meRow = rowsEl.querySelector('.pv-row.me');
      if (meRow) rowsEl.scrollTop = Math.max(0, meRow.offsetTop - rowsEl.clientHeight / 2 + meRow.offsetHeight / 2);
    }
  }
}

/* =========================================================
   무한의 탑 (50층 · 세로 슬라이드) 화면 — 2026-12-29 전면 개편
   · 왼쪽/메인: 다크판타지 석탑 일러스트 위 1F(아래) → 50F(위) 세로 슬라이드
   · 기본 스크롤 = 현재 도전 가능한 층 자동 포커스
   · 오른쪽: 선택 층 보상 정보창 ( 엘리트 9F~ · 영웅 장비 확정 / 보스 10F~ · 특성 +1P / 그 외 골드 확정 )
   ========================================================= */
function towerEnemyText(info) {
  if (info.isBoss || info.isElite) return (info.bossDef && info.bossDef.name) || info.name;
  return (info.enemies || []).map(e => (ENEMIES[e.key] || {}).name || e.key).join(' · ');
}

/* =========================================================
   2026-12-29 회전 웹뷰 터치 드래그 스크롤 (무한의 탑 1F↔50F)
   실기기 Pickle WebView 는 세로 고정이라 body 가 CSS rotate(±90deg) 된다.
   그러면 네이티브 overflow-y 스크롤이 물리 손가락 축과 어긋나 scrollTop 이 안 먹는다.
   → body 의 실제 회전 행렬에서 '논리 +Y' 가 화면의 어느 방향인지 읽어내고,
     포인터 이동을 scrollTop 에 직접 매핑한다 (관성 · 탭/드래그 8px 구분 · 드래그 뒤 클릭 억제).
     · rotate(90deg) : matrix(a,b,c,d) = (0,1,-1,0) → 논리 +Y = 뷰포트 -X
     · rotate(-90deg): (0,-1,1,0)                 → 논리 +Y = 뷰포트 +X
     · 비회전(identity): (1,0,0,1)               → 논리 +Y = 뷰포트 +Y
   ========================================================= */
const TW_DRAG_SLOP = 8;   /* 탭 vs 드래그 구분 (px) */
function twRotated() {
  return !!(window.matchMedia && window.matchMedia('(orientation:portrait) and (max-width:700px)').matches);
}
function twLogicalYAxis() {
  try {
    const t = getComputedStyle(document.body).transform;
    if (!t || t === 'none') return { c: 0, d: 1 };
    const m = new DOMMatrix(t);
    const len = Math.hypot(m.c, m.d) || 1;
    return { c: m.c / len, d: m.d / len };
  } catch (e) { return { c: 0, d: 1 }; }
}
function bindTowerScroll(stage) {
  if (!stage || stage._twBound) return;
  const sc = stage.querySelector('#tw-scroll');
  if (!sc) return;
  stage._twBound = true;
  let active = null, raf = 0;
  const maxTop = () => Math.max(0, sc.scrollHeight - sc.clientHeight);
  const stopInertia = () => { if (raf) { cancelAnimationFrame(raf); raf = 0; } };
  const startInertia = (v) => {           /* v: scrollTop px / ms */
    stopInertia();
    if (!v || Math.abs(v) < 0.04) return;
    let last = performance.now();
    const step = (now) => {
      const dt = Math.min(34, now - last); last = now;
      const next = clamp(sc.scrollTop + v * dt, 0, maxTop());
      const moved = next - sc.scrollTop;
      sc.scrollTop = next;
      if (Math.abs(v) < 0.012 || Math.abs(moved) < 0.05) { raf = 0; return; }
      v *= Math.pow(0.93, dt / 16.7);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  };
  const onDown = (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    /* 회전 화면 = 터치·펜·마우스 모두 커스텀 드래그 · 비회전 = 마우스 드래그만 (터치는 네이티브 스크롤 유지) */
    if (!twRotated() && e.pointerType !== 'mouse') return;
    if (active) return;
    stopInertia();
    active = { id: e.pointerId, sx: e.clientX, sy: e.clientY, startTop: sc.scrollTop, dragging: false,
               lastT: performance.now(), lastTop: sc.scrollTop, vel: 0, ax: twLogicalYAxis() };  /* 회전 방향(±90°)은 제스처마다 다시 읽는다 */
  };
  const onMove = (e) => {
    if (!active || e.pointerId !== active.id) return;
    const dx = e.clientX - active.sx, dy = e.clientY - active.sy;
    if (!active.dragging) {
      if (Math.hypot(dx, dy) < TW_DRAG_SLOP) return;
      active.dragging = true;
      stage.classList.add('tw-dragging');
      try { stage.setPointerCapture(e.pointerId); } catch (err) {}
    }
    if (e.cancelable) e.preventDefault();
    const logicalDy = dx * active.ax.c + dy * active.ax.d;   /* 손가락 논리 Y 이동 */
    const top = clamp(active.startTop - logicalDy, 0, maxTop());
    const now = performance.now();
    const dt = Math.max(1, now - active.lastT);
    active.vel = (top - active.lastTop) / dt;
    active.lastTop = top; active.lastT = now;
    sc.scrollTop = top;
  };
  const finish = (e, cancelled) => {
    if (!active || e.pointerId !== active.id) return;
    const wasDrag = active.dragging, v = active.vel;
    active = null;
    stage.classList.remove('tw-dragging');
    try { stage.releasePointerCapture(e.pointerId); } catch (err) {}
    if (wasDrag) {
      stage._twSuppressClick = true;                /* 드래그 뒤 click 은 층 선택으로 처리하지 않음 */
      setTimeout(() => { stage._twSuppressClick = false; }, 80);
      if (!cancelled) startInertia(v * 0.92);
    }
  };
  stage.addEventListener('pointerdown', onDown);
  stage.addEventListener('pointermove', onMove, { passive: false });
  stage.addEventListener('pointerup', (e) => finish(e, false));
  stage.addEventListener('pointercancel', (e) => finish(e, true));
  stage.addEventListener('click', (e) => {
    if (stage._twSuppressClick) { e.preventDefault(); e.stopPropagation(); stage._twSuppressClick = false; }
  }, true);
  /* 회전 화면에서도 마우스 휠이 논리 Y 방향으로 자연스럽게 (비회전 브라우저는 네이티브 스크롤 그대로) */
  sc.addEventListener('wheel', (e) => {
    if (!twRotated()) return;
    const d = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    e.preventDefault();
    stopInertia();
    sc.scrollTop = clamp(sc.scrollTop + d, 0, maxTop());
  }, { passive: false });
}

function dgDropTableHtml(floor) {
  const p = gearDungeonDropPct(floor);
  const cell = g => `<b class="g${g}">${GRADES[g].name} ${fmtDropPct(p[g])}</b>`;
  return `<div class="dg-drops">
      <div class="dg-drow">${cell(0)}<em>·</em>${cell(1)}<em>·</em>${cell(2)}</div>
      <div class="dg-drow">${cell(3)}<em>·</em>${cell(4)}<em>·</em>${cell(5)}</div>
    </div>`;
}
function dgNodeTag(key, f) {
  if (key === 'tower') {
    if (towerIsBossFloor(f)) return `<span class="tw-ntag boss">♛ BOSS · 특성 +1P</span>`;
    if (towerIsEliteFloor(f)) return `<span class="tw-ntag elite">◆ ELITE · 다이아 +${towerEliteGems(f)}</span>`;
    return `<span class="tw-ntag gem">${GEM_ICO}+${towerFloorGems(f)}</span>`;
  }
  const info = towerFloorInfo(f);
  const bcls = info.isBoss ? ' boss' : (info.isElite ? ' elite' : '');
  const btxt = info.isBoss ? '♛ BOSS · ' : (info.isElite ? '◆ ELITE · ' : '');
  if (key === 'gear') {
    const p = gearDungeonDropPct(f);
    const claimed50 = !!(State.dungeonState('gear') && State.dungeonState('gear').claimed50);
    if (f === DUNGEON_MAX_FLOOR && !claimed50) return `<span class="tw-ntag boss">♛ 신화 확정 1회</span>`;
    return `<span class="tw-ntag gear${bcls}">${info.isBoss ? '♛ ' : (info.isElite ? '◆ ' : '')}신화 ${fmtDropPctShort(p[5])}</span>`;
  }
  if (key === 'gold') return `<span class="tw-ntag gold${bcls}">${btxt}+${fmt(goldDungeonGold(f))} G</span>`;
  return `<span class="tw-ntag xp${bcls}">${btxt}+${fmt(xpDungeonXp(f))} XP</span>`;
}
function dgXpEq(f) {
  const x = xpDungeonXp(f);
  if (f <= 2) return `1-1 × ${(x / STAGES[0].xp).toFixed(1)}배`;
  if (f >= 40) return `지옥 6-10 × ${(x / xpHell610Xp()).toFixed(1)}판`;
  return `1-1 × ${Math.round(x / STAGES[0].xp).toLocaleString('ko-KR')}배`;
}

function renderTower() {
  const el = document.getElementById('scr-tower'); if (!el) return;
  const key = dungeonKeyOf(UI.sel.dungeonTab);
  UI.sel.dungeonTab = key;
  const def = dungeonDef(key);
  const maxF = State.dungeonMaxFloor(key);
  const claimed = State.towerClaimedCount();
  const nextFloor = Math.min(DUNGEON_MAX_FLOOR, maxF + 1);
  const autoSel = UI.sel.towerSel == null;
  const prevScroll = autoSel ? null : (() => { const sc = document.getElementById('tw-scroll'); return sc ? sc.scrollTop : null; })();
  let sel = clamp(Math.round(UI.sel.towerSel || 0), 1, DUNGEON_MAX_FLOOR);
  if (autoSel) sel = nextFloor;
  UI.sel.towerSel = sel;
  const info = towerFloorInfo(sel);
  const myCP = State.cp();
  const rate = cpRating(myCP, info.recCP);
  const locked = !State.dungeonFloorUnlocked(key, sel);
  const cleared = State.dungeonFloorCleared(key, sel);
  const nextTrait = claimed < TOWER_TRAIT_MAX ? (claimed + 1) * TOWER_TRAIT_STEP : null;
  const mailN = State.towerMailCount();
  /* 2026-12-30 4종 던전 입장 (던전별 독립 · KST 00:00 리셋)
     무료 3회 + 골드 추가 2회(회당 1,000,000 G) + 광고 추가 2회(골드 2회 전부 소진 후에만) = 던전당 하루 최대 7회 */
  const td = State.dungeonDailyInfo(key);
  const remaining = td.remaining;
  const exhausted = remaining <= 0;
  const goldExtraLeft = td.goldExtraLeft, adExtraLeft = td.adExtraLeft;
  const dstate = State.dungeonState(key) || {};

  /* 4입구 탭 (① 무한의 탑 ② 장비 던전 ③ 골드 던전 ④ 경험치 던전) */
  const tabsHtml = DUNGEON_KEYS.map(k => {
    const d = dungeonDef(k);
    const di = State.dungeonDailyInfo(k);
    const on = k === key;
    const out = di.remaining <= 0;
    return `<button class="dg-tab dg-t-${k}${on ? ' on' : ''}${out ? ' out' : ''}" data-dungeon="${k}" onclick="UI.dungeonTab('${k}')" aria-label="${escAttr(d.name)} 던전">
        <img class="dg-tab-ico" src="${d.icon}" alt="">
        <b class="dg-tab-name">${escAttr(d.name)}</b>
        <em class="dg-tab-entry">${out ? '소진' : di.remaining + '/' + di.limit}</em>
      </button>`;
  }).join('');

  /* 50F(위) → 1F(아래) 세로 슬라이드 노드 */
  let nodes = '';
  for (let f = DUNGEON_MAX_FLOOR; f >= 1; f--) {
    const boss = towerIsBossFloor(f);
    const elite = towerIsEliteFloor(f);
    const flr = State.dungeonFloorCleared(key, f);
    const lk = !State.dungeonFloorUnlocked(key, f);
    const cur = f === nextFloor && !lk;
    const cls = 'tw-node' + (boss ? ' boss' : '') + (elite ? ' elite' : '') + (flr ? ' cleared' : '') + (lk ? ' locked' : '') + (f === sel ? ' sel' : '') + (cur ? ' cur' : '');
    const tag = dgNodeTag(key, f);
    nodes += `<button class="${cls}" data-floor="${f}" onclick="UI.dungeonSelect(${f})" aria-label="${f}층${boss ? ' 보스' : (elite ? ' 엘리트' : '')}">
        <span class="tw-nno"><b>${f}F</b></span>
        <span class="tw-nmid">${tag}${cur ? '<em class="tw-ncur">도전 가능</em>' : ''}</span>
        <span class="tw-nic">${flr ? ICON.check : (lk ? ICON.lock : '')}</span>
      </button>`;
  }

  /* 헤더 통계 셀 — 던전별 */
  let headCells;
  if (key === 'tower') {
    headCells = `
        <div class="tw-hcell"><span>최고 층수</span><b>${maxF}F</b><em>/ ${DUNGEON_MAX_FLOOR}F</em></div>
        <div class="tw-hcell"><span>탑 특성</span><b id="tw-trait">${claimed} P</b><em>/ ${TOWER_TRAIT_MAX} P</em></div>
        <div class="tw-hcell tw-hcell-entry${exhausted ? ' out' : ''}"><span>남은 입장</span><b id="tw-entry">${remaining}</b><em>/ ${td.limit}</em></div>
        <div class="tw-hcell"><span>다음 특성</span><b>${nextTrait ? nextTrait + 'F' : '완료'}</b></div>
        <div class="tw-hcell"><span>다음 도전</span><b>${maxF >= DUNGEON_MAX_FLOOR ? '정복 완료' : nextFloor + 'F'}</b></div>`;
  } else if (key === 'gear') {
    headCells = `
        <div class="tw-hcell"><span>최고 층수</span><b>${maxF}F</b><em>/ ${DUNGEON_MAX_FLOOR}F</em></div>
        <div class="tw-hcell tw-hcell-entry${exhausted ? ' out' : ''}"><span>남은 입장</span><b id="tw-entry">${remaining}</b><em>/ ${td.limit}</em></div>
        <div class="tw-hcell"><span>다음 도전</span><b>${maxF >= DUNGEON_MAX_FLOOR ? '정복 완료' : nextFloor + 'F'}</b></div>
        <div class="tw-hcell"><span>신화 확정</span><b>${dstate.claimed50 ? '수령 완료' : '50F 1회'}</b></div>`;
  } else if (key === 'gold') {
    headCells = `
        <div class="tw-hcell"><span>최고 층수</span><b>${maxF}F</b><em>/ ${DUNGEON_MAX_FLOOR}F</em></div>
        <div class="tw-hcell tw-hcell-entry${exhausted ? ' out' : ''}"><span>남은 입장</span><b id="tw-entry">${remaining}</b><em>/ ${td.limit}</em></div>
        <div class="tw-hcell"><span>다음 도전</span><b>${maxF >= DUNGEON_MAX_FLOOR ? '정복 완료' : nextFloor + 'F'}</b></div>
        <div class="tw-hcell"><span>다음 보상</span><b>${fmtShort(goldDungeonGold(maxF >= DUNGEON_MAX_FLOOR ? 50 : nextFloor))} G</b></div>`;
  } else {
    headCells = `
        <div class="tw-hcell"><span>최고 층수</span><b>${maxF}F</b><em>/ ${DUNGEON_MAX_FLOOR}F</em></div>
        <div class="tw-hcell tw-hcell-entry${exhausted ? ' out' : ''}"><span>남은 입장</span><b id="tw-entry">${remaining}</b><em>/ ${td.limit}</em></div>
        <div class="tw-hcell"><span>다음 도전</span><b>${maxF >= DUNGEON_MAX_FLOOR ? '정복 완료' : nextFloor + 'F'}</b></div>
        <div class="tw-hcell"><span>다음 보상</span><b>${fmtShort(xpDungeonXp(maxF >= DUNGEON_MAX_FLOOR ? 50 : nextFloor))} XP</b></div>`;
  }

  /* 보상 박스 + 안내 문구 — 던전별 */
  let rewardHead, rewardHtml, kindCls, noteTxt;
  if (key === 'tower') {
    if (cleared) {
      /* 이미 클리어한 층 — 재도전은 골드·경험치 25%만 (다이아·특성 없음) */
      rewardHead = '재도전 보상';
      kindCls = info.isBoss ? 'boss' : (info.isElite ? 'elite' : 'gem');
      rewardHtml = `<div class="tw-rwbig"><span>골드 (재도전 25%)</span><b class="gold">+${fmt(Math.round(info.gold * 0.25))} G</b></div>
        <div class="tw-rwextra"><b>${fmt(Math.round(info.xp * 0.25))} XP</b><b class="tw-nofirst">첫 클리어 보상 수령 완료</b></div>`;
    } else if (info.isBoss) {
      rewardHead = '클리어 보상'; kindCls = 'boss';
      rewardHtml = `<div class="tw-rwbig"><span>특성 포인트</span><b class="tw-p1big">+1 P</b></div>
        <div class="tw-rwextra"><b>${fmt(info.xp)} XP</b><b class="tw-boss-tag">첫 클리어 1회 한정</b></div>`;
    } else if (info.isElite) {
      rewardHead = '클리어 보상'; kindCls = 'elite';
      rewardHtml = `<div class="tw-rwbig tw-rwgem"><span>다이아 (엘리트 보너스)</span><b class="gemval">${GEM_ICO}+${towerEliteGems(sel)}</b></div>
        <div class="tw-rwextra"><b>${fmt(info.xp)} XP</b><b class="tw-elite-tag">첫 클리어 1회 한정</b></div>`;
    } else {
      rewardHead = '클리어 보상'; kindCls = 'gem';
      rewardHtml = `<div class="tw-rwbig tw-rwgem"><span>다이아 (첫 클리어)</span><b class="gemval">${GEM_ICO}+${info.gems}</b></div>
        <div class="tw-rwextra"><b>${fmt(info.xp)} XP</b><b class="tw-nofirst">1회 한정</b></div>`;
    }
    noteTxt = locked ? `${maxF + 1}F 클리어 시 해금`
      : (cleared ? '재도전 · 골드·경험치 25% (다이아·특성 없음)'
        : (info.isBoss ? '첫 클리어 · 특성 +1 P · 장비 보상 없음' : (info.isElite ? '첫 클리어 · 다이아 보너스 +' + towerEliteGems(sel) + ' · 1회 한정' : `첫 클리어 · 다이아 +${info.gems} · 1회 한정`)));
  } else if (key === 'gear') {
    rewardHead = '클리어 보상 (재도전 포함 100%)'; kindCls = 'gear';
    const extra = [];
    if (sel === DUNGEON_MAX_FLOOR) extra.push(`<b class="tw-boss-tag">${dstate.claimed50 ? '신화 확정 완료' : '신화 확정 1개 (최초)'}</b>`);
    extra.push(`<b>${fmt(info.xp)} XP</b>`);
    rewardHtml = `<div class="tw-rwbig"><span>장비 드랍</span><b class="dg-big gear">1개 100%</b></div>
      <div class="tw-rwextra">${extra.join('')}</div>
      ${dgDropTableHtml(sel)}`;
    noteTxt = (sel === DUNGEON_MAX_FLOOR && !dstate.claimed50) ? '50F 최초 클리어 · 랜덤 신화 1개 확정 (1회)'
      : (sel === DUNGEON_MAX_FLOOR ? '신화 확정 수령 완료 · 재도전은 확률 드랍만' : '재도전도 100% 지급 · 가방 만석 시 던전 우편함');
  } else if (key === 'gold') {
    rewardHead = '클리어 보상 (매 클리어 100%)'; kindCls = 'gold';
    rewardHtml = `<div class="tw-rwbig"><span>골드</span><b class="gold">+${fmt(goldDungeonGold(sel))} G</b></div>
      <div class="tw-rwextra"><b>재도전도 100% 지급</b><b>입장 1회 소모</b></div>`;
    noteTxt = '40F 100만 G 손익분기 · 50F 180만 G';
  } else {
    rewardHead = '클리어 보상 (매 클리어 100%)'; kindCls = 'xp';
    rewardHtml = `<div class="tw-rwbig"><span>경험치</span><b class="xp">+${fmt(xpDungeonXp(sel))} XP</b></div>
      <div class="tw-rwextra"><b>${dgXpEq(sel)}</b><b>재도전도 100% 지급</b></div>`;
    noteTxt = '고용 용병 합류 중에는 경험치 동결';
  }

  const stateTxt = locked ? '잠김' : (cleared ? '클리어' : '도전 가능');
  const enemyTxt = towerEnemyText(info);

  el.innerHTML = `
    <div class="bg" style="background-image:url('assets/bg_battle_cathedral.webp')"></div>
    <div class="tw-scrim"></div>
    ${topbar({ back: true, title: '던전' })}
    <div class="tw-wrap dg-wrap dg-k-${key}">
      <div class="dg-tabs" role="tablist" aria-label="던전 선택">${tabsHtml}</div>
      <div class="tw-head panel studs">
        ${headCells}
        ${mailN > 0 ? `<button class="btn btn-iron btn-s tw-mailbtn" onclick="UI.openTowerMail()"><i class="ci ci-bag"></i>우편함 ${mailN}</button>` : ''}
      </div>
      <div class="tw-main">
        <div class="tw-stage panel studs">
          <img class="tw-art" src="assets/tower_art.webp" alt="">
          <div class="tw-art-shade"></div>
          <div class="tw-scroll" id="tw-scroll"><div class="tw-track">${nodes}</div></div>
        </div>
        <div class="tw-side panel studs">
          <div class="tw-dhead">
            <b class="tw-dcode${info.isBoss ? ' boss' : (info.isElite ? ' elite' : '')}">${sel}F</b>
            ${info.isBoss ? '<em class="tw-dboss">♛ BOSS</em>' : (info.isElite ? '<em class="tw-delite">◆ ELITE</em>' : '')}
            <span class="tw-dname">${escAttr(info.name)}</span>
          </div>
          <div class="tw-dsub">${escAttr(info.regionName)} · ${info.diffName} · 적 Lv.${info.lvl}</div>
          <div class="tw-drows">
            <div class="tw-dr"><span>출현</span><b class="tw-en">${escAttr(enemyTxt)}</b></div>
            <div class="tw-dr"><span>권장 CP</span><b>${fmt(info.recCP)}</b></div>
            <div class="tw-dr"><span>내 파티</span><b>${fmt(myCP)}<i class="tw-rate ${rate}">${CP_RATING[rate].label}</i></b></div>
          </div>
          <div class="tw-reward ${kindCls}">
            <div class="tw-rw-head">${rewardHead}</div>
            ${rewardHtml}
          </div>
          <div class="tw-dnote">${locked ? stateTxt + ' · ' + noteTxt : noteTxt}</div>
          <div class="tw-entryline"><span>남은 입장</span><b>${remaining} / ${td.limit}</b><em>${!exhausted ? '도전 시작 시 1회 차감 (재도전 포함)' : (goldExtraLeft > 0 ? `골드 추가 남음 ${goldExtraLeft}/${td.goldExtraMax}` : (adExtraLeft > 0 ? `광고 추가 남음 ${adExtraLeft}/${td.adExtraMax}` : '오늘 한도 소진 · 자정 초기화'))}</em></div>
          <div class="tw-actions">
            ${(!exhausted || locked)
              ? `<button class="btn btn-ember btn-l tw-go" onclick="UI.dungeonEnter()" ${locked ? 'disabled' : ''}>${cleared ? (key === 'tower' ? '재도전' : '다시 도전') : '도전'}</button>`
              : (goldExtraLeft > 0
                ? `<button class="btn btn-gold btn-l tw-buy tw-buy-gold" onclick="UI.dungeonBuyAsk()"><i class="ci ci-coin"></i>골드 추가 (남음 ${goldExtraLeft}/${td.goldExtraMax} · ${fmtShort(DUNGEON_EXTRA_ENTRY_GOLD)} G)</button>`
                : (adExtraLeft > 0
                  ? `<button class="btn btn-ember btn-l tw-ad-entry" id="tw-ad-entry" onclick="UI.dungeonAdAsk()"><i class="ci ci-play"></i>광고 보고 +1회 (남음 ${adExtraLeft}/${td.adExtraMax})</button>`
                  : `<button class="btn btn-iron btn-l tw-ad-entry" id="tw-ad-entry" disabled>오늘 한도 소진</button>`))}
          </div>
        </div>
      </div>
    </div>`;
  HUD.sync();
  /* 기본 스크롤 = 현재 도전 가능한 층(또는 선택 층) 중앙 자동 포커스 · 층 선택 재렌더 시에는 보던 위치 유지 */
  const sc = document.getElementById('tw-scroll');
  if (sc) {
    if (prevScroll != null) {
      sc.scrollTop = prevScroll;
    } else {
      const node = sc.querySelector(`.tw-node[data-floor="${sel}"]`);
      if (node) sc.scrollTop = clamp(Math.round(node.offsetTop - sc.clientHeight / 2 + node.offsetHeight / 2), 0, Math.max(0, sc.scrollHeight - sc.clientHeight));
    }
  }
  bindTowerScroll(el.querySelector('.tw-stage'));
}

/* =========================================================
   UI 핸들러 (UI 객체에 추가)
   ========================================================= */
Object.assign(UI, {
  /* ---------- 결투장 (v1.1.0 실유저 서버 연동) ---------- */
  pvpTab(v) { SFX.click(); this.sel.pvpTab = v === 'all' ? 'all' : 'near'; renderPvp(); },
  /* 서버 pvp_view 조회 + 서버 파생 방어덱 갱신 (020: 클라 스냅샷 전송 없음 — 서버가 slot_state+items 에서 직접 파생) */
  pvpServerRefresh(force) {
    const p = State.ensurePvp();
    if (!State.pvpServerMode()) {
      p.server.loading = false; p.server.loaded = false;
      if (UI.cur === 'pvp') renderPvp();
      return Promise.resolve();
    }
    if (p.server.loading) return Promise.resolve();
    if (!force && p.server.loaded && (Date.now() - (p.server.at || 0)) < 4000) return Promise.resolve();
    p.server.loading = true; p.server.error = '';
    renderPvp();
    const B = (typeof window !== 'undefined') ? window.EclipseBackend : null;
    if (!B) { p.server.loading = false; if (UI.cur === 'pvp') renderPvp(); return Promise.resolve(); }
    /* 020: 스탯 배분·특성을 먼저 서버에 동기화한 뒤 방어덱 등록(서버 재계산) → 조회 */
    const sync = (typeof State.serverSyncBuild === 'function')
      ? Promise.resolve().then(() => State.serverSyncBuild(true)).catch(() => null)
      : Promise.resolve(null);
    const def = sync.then(() => ((typeof B.pvpSetDefense === 'function')
      ? Promise.resolve().then(() => B.pvpSetDefense({}, 0, null, null)).catch(() => null)
      : null));
    return def.then(() => B.pvpView()).then(r => {
      p.server.loading = false;
      if (r && r.ok) {
        State.pvpApplyServer(r);
        p.server.at = Date.now();
      } else {
        p.server.loaded = false;
        p.server.error = (r && r.error && r.error.message) || '결투장 서버에 연결할 수 없습니다';
      }
      if (UI.cur === 'pvp') renderPvp();
      HUD.sync();
    }).catch(e => {
      p.server.loading = false; p.server.loaded = false;
      p.server.error = (e && e.message) || '결투장 서버에 연결할 수 없습니다';
      if (UI.cur === 'pvp') renderPvp();
    });
  },
  pvpChallenge(idx) {
    SFX.click();
    const chk = State.pvpCanChallenge(idx);
    if (!chk.ok) { this.toast(chk.msg, 'bad'); return; }
    const opp = chk.opp;
    if (!State.pvpServerMode()) { this.toast('결투장 데이터를 불러오는 중입니다', 'bad'); return; }
    const B = (typeof window !== 'undefined') ? window.EclipseBackend : null;
    if (!B) { this.toast('결투장 서버에 연결할 수 없습니다', 'bad'); return; }
    B.pvpBeginMatch(opp.user_id).then(res => {
      if (!res || !res.ok) {
        SFX.back();
        this.toast((res && res.error && res.error.message) || '결투를 시작할 수 없습니다', 'bad');
        this.pvpServerRefresh(true);
        return;
      }
      if (typeof State.srvQuestEvent === 'function') { try { State.srvQuestEvent('challenge', 1); } catch (e) {} }
      else { try { State.addDailyProgress('challenge', 1); } catch (e) {} }
      Battle.startPvpMatch(res);
    }).catch(() => this.toast('결투장 서버에 연결할 수 없습니다', 'bad'));
  },
  pvpClaimWeekly() {
    if (State.pvpServerMode()) {
      const B = (typeof window !== 'undefined') ? window.EclipseBackend : null;
      if (!B) { this.toast('결투장 서버에 연결할 수 없습니다', 'bad'); return; }
      B.pvpClaimWeekly().then(res => {
        if (!res || !res.ok) {
          SFX.back();
          this.toast((res && res.error && res.error.message) || '수령할 주간 정산 보상이 없습니다', 'bad');
          return;
        }
        const p = State.ensurePvp();
        /* 2026-12-31 012 (C-02): 주간 보상은 로컬 +보상액 기준 — 서버 응답 goldAfter 가 그보다 낮으면 덮어쓰지 않는다 */
        if (typeof State.adoptServerGold === 'function') State.adoptServerGold(res.goldAfter, Number(res.gold) || 0);
        else State.profile.gold = (Number(State.profile.gold) || 0) + (Number(res.gold) || 0);
        if (res.week) { p.claimedWeeks[res.week] = Number(res.gold) || 0; p.pvpLastSettledWeek = res.week; }
        p.pending = null; if (p.server) p.server.pending = null;
        State.save(true);
        SFX.coin();
        this.toast(`주간 정산 보상 수령 · ${fmt(res.gold)} G`, 'good');
        renderPvp(); HUD.sync();
      }).catch(() => this.toast('결투장 서버에 연결할 수 없습니다', 'bad'));
      return;
    }
    const res = State.claimPvpWeekly();
    if (!res.ok) { this.toast(res.msg, 'bad'); return; }
    SFX.coin();
    this.toast(`주간 정산 보상 수령 · ${fmt(res.gold)} G`, 'good');
    renderPvp();
  },

  /* ---------- 던전 허브 (4종 던전: 무한의 탑 · 장비 · 골드 · 경험치) ---------- */
  dungeonTab(key) {
    SFX.click();
    this.sel.dungeonTab = dungeonKeyOf(key);
    this.sel.towerSel = null;
    renderTower();
  },
  dungeonSelect(f) { SFX.click(); this.sel.towerSel = clamp(f | 0, 1, DUNGEON_MAX_FLOOR); renderTower(); },
  dungeonEnter() {
    SFX.click();
    const key = dungeonKeyOf(this.sel.dungeonTab);
    const f = clamp(Math.round(this.sel.towerSel || 0) || State.dungeonMaxFloor(key) + 1, 1, DUNGEON_MAX_FLOOR);
    const chk = State.dungeonCanEnter(key, f);
    if (!chk.ok) { this.toast(chk.msg, 'bad'); return; }
    Battle.startDungeon(key, f);
  },
  /* 골드 추가 입장 구매 — 소진 시 1,000,000 G로 +1회 (던전별 하루 최대 2회 · Cinder 확인 팝업 · 중복 차감 방지) */
  dungeonBuyAsk() {
    SFX.click();
    const key = dungeonKeyOf(this.sel.dungeonTab);
    const def = dungeonDef(key);
    const td = State.dungeonDailyInfo(key);
    const cost = DUNGEON_EXTRA_ENTRY_GOLD;
    const gold = Math.floor(Number(State.profile.gold) || 0);
    const lack = gold < cost;
    if (td.remaining > 0) { this.toast('남은 입장을 모두 사용한 뒤 구매할 수 있습니다', 'bad'); renderTower(); return; }
    if (td.goldExtraLeft <= 0) { this.toast(`골드 추가 입장은 하루 ${td.goldExtraMax}회까지 구매할 수 있습니다`, 'bad'); renderTower(); return; }
    this.openModal(`
      <div class="modal-top"><h3>골드 추가 입장</h3><button class="modal-close" onclick="UI.towerBuyCancel()">${ICON.close}</button></div>
      <div class="modal-body srm-body gem-buy">
        <p class="dlg-msg gb-msg"><b class="gold">${fmtUnit(cost)} G</b>를 사용해 ${escAttr(def.name)} 입장 횟수를 <b class="gold">+1회</b> 충전합니다.</p>
        <div class="srm-rows">
          <div class="srm-row"><span>필요 골드</span><b class="srm-cost gb-cost">${fmtUnit(cost)} G</b></div>
          <div class="srm-row"><span>보유 골드</span><b class="srm-gold gb-have">${fmtUnit(gold)} G</b></div>
          <div class="srm-row"><span>오늘 입장</span><b class="">${td.limit - td.remaining} / ${td.limit} 사용 · 골드 추가 남음 ${td.goldExtraLeft}/${td.goldExtraMax}</b></div>
        </div>
        ${lack
          ? `<p class="dlg-msg danger srm-warn gb-warn">골드 부족 · ${fmtUnit(cost - gold)} G 더 필요합니다</p>`
          : `<p class="dlg-msg srm-warn gb-note">구매 즉시 입장 1회 충전 · 오늘 남은 입장 ${td.limit - td.remaining + 1} / ${td.limit + 1}</p>`}
        <div class="dlg-act srm-act">
          <button class="btn btn-iron btn-m srm-cancel" onclick="UI.towerBuyCancel()">취소</button>
          <button class="btn btn-ember btn-m srm-ok gb-ok tw-buy-ok" onclick="UI.dungeonBuyDo()" ${lack ? 'disabled' : ''}>구매</button>
        </div>
      </div>`, false, 'confirm');
  },
  dungeonBuyCancel() { SFX.back(); this.closeModal(); renderTower(); },
  async dungeonBuyDo() {
    const key = dungeonKeyOf(this.sel.dungeonTab);
    const srv = (State.exServerMode && State.exServerMode());
    const r = srv ? await State.serverDungeonBuyExtra(key) : State.dungeonBuyExtraEntry(key);
    if (!r.ok) { SFX.back(); this.toast(r.msg || '추가 입장을 구매할 수 없습니다', 'bad'); this.closeModal(); renderTower(); HUD.sync(); return; }
    SFX.coin();
    this.closeModal();
    this.toast(`골드 추가 입장 +1 · -${fmtUnit(r.cost)} G · 남은 입장 ${r.remaining} / ${r.limit}`, 'good');
    renderTower(); HUD.sync();
  },
  /* 광고 보고 추가 입장 +1회 — 골드 추가 2회를 전부 소진한 뒤에만, 던전별 하루 최대 2회
     AdBridge.showRewarded: 정식 앱에선 실제 AdMob 보상형 광고 · 웹/테스트에선 3초 데모 모달 */
  dungeonAdAsk() {
    SFX.click();
    const key = dungeonKeyOf(this.sel.dungeonTab);
    const pre = State.dungeonAdPrecheck(key);
    if (!pre.ok) { this.toast(pre.msg, 'bad'); renderTower(); return; }
    if (AdBridge.active) return;
    AdBridge.showRewarded(key + '_entry',
      () => UI.dungeonAdGrant(),
      () => { SFX.back(); UI.toast('광고 시청을 취소했습니다 · 횟수는 차감되지 않았습니다'); renderTower(); });
  },
  async dungeonAdGrant() {
    const key = dungeonKeyOf(this.sel.dungeonTab);
    const def = dungeonDef(key);
    const srv = (State.exServerMode && State.exServerMode());
    const r = srv ? await State.serverDungeonAdExtra(key) : State.dungeonAdExtraEntry(key);
    if (!r.ok) { SFX.back(); this.toast(r.msg || '광고 추가 입장을 받을 수 없습니다', 'bad'); renderTower(); return; }
    SFX.open();
    this.toast(`광고 보상 · ${def.name} 추가 입장 +1회 (남은 입장 ${r.remaining} / ${r.limit})`, 'good');
    renderTower(); HUD.sync();
  },
  /* 구 핸들러 별칭 — 현재 선택된 던전 탭에 그대로 동작 (기존 테스트·호출 호환) */
  towerSelect(f) { this.dungeonSelect(f); },
  towerEnter() { this.dungeonEnter(); },
  towerBuyAsk() { this.dungeonBuyAsk(); },
  towerBuyCancel() { this.dungeonBuyCancel(); },
  towerBuyDo() { this.dungeonBuyDo(); },
  towerAdAsk() { this.dungeonAdAsk(); },
  towerAdGrant() { this.dungeonAdGrant(); },
  /* ---------- 던전 우편함 (가방 만석으로 보관된 장비 — towerMail) ---------- */
  openTowerMail() {
    SFX.click();
    const mail = State.towerMailList();
    if (!mail.length) { this.toast('던전 우편함이 비어 있습니다', 'bad'); return; }
    const rows = mail.map(it => `<div class="tmail-row g${it.grade}"><span class="tm-grade g${it.grade}">${GRADES[it.grade].name}</span><b class="tm-name">${it.name}${it.enh > 0 ? ' +' + it.enh : ''}</b><span class="tm-slot">${SLOT[it.slot].name}</span></div>`).join('');
    this.openModal(`
      <div class="modal-top"><h3>던전 우편함</h3><button class="modal-close" onclick="UI.closeModal()">${ICON.close}</button></div>
      <div class="modal-body tmail-body">
        <p class="dlg-msg">가방 만석으로 보관된 장비 <b>${mail.length}</b>개 · 가방 빈 칸만큼 받습니다 (${State.inv.bag.length} / ${State.bagMax()})</p>
        <div class="tmail-list">${rows}</div>
        <div class="dlg-act">
          <button class="btn btn-iron btn-m" onclick="UI.closeModal()">닫기</button>
          <button class="btn btn-ember btn-m" onclick="UI.towerMailClaim()">받기</button>
        </div>
      </div>`, false, 'confirm');
  },
  towerMailClaim() {
    const r = State.towerMailClaim();
    if (!r.ok) { SFX.back(); this.toast(r.msg || '가방이 가득 찼습니다', 'bad'); return; }
    SFX.loot();
    this.closeModal();
    this.toast(`던전 우편함에서 장비 ${r.claimed}개 수령${r.remaining ? ` · ${r.remaining}개 남음` : ''}`, 'good');
    renderTower(); HUD.sync();
  },
});
