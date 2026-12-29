/* =========================================================
   ECLIPSE CHRONICLE v3 — pvp_tower.js  (2026-12-29)
   결투장(PvP) · 무한의 탑(50층 슬라이드) 화면 + UI 핸들러
   · 데이터·상태 로직: data.js (PVP_* / TOWER_* / pvpBuildRivals / towerFloorInfo / pvpLockInfo)
                      state.js (State.ensurePvp / pvpFinish / towerClear / towerMailClaim …)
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

/* 라이벌 100명 + 나 = 101명 사다리 (순위 오름차순) */
function pvpRowsData() {
  const p = State.ensurePvp();
  const list = p.rivals.map((r, idx) => ({ idx, me:false, rank:r.rank, name:r.name, title:r.title, lvl:r.lvl, power:r.power, rating:r.rating }));
  list.push({ idx:-1, me:true, rank:p.rank, name:State.nickname(), title:'주인공', lvl:State.profile.level, power:State.cp(), rating:p.rating });
  list.sort((a, b) => a.rank - b.rank || (a.me ? -1 : 1));
  return list;
}

function pvpRowHtml(r) {
  if (r.me) {
    return `<div class="pv-row me" data-rank="${r.rank}">
      <span class="pv-rk">${r.rank}</span>
      <span class="pv-nm"><b>${escAttr(r.name)}</b><em>${escAttr(r.title)} · Lv.${r.lvl}</em></span>
      <span class="pv-pw">${fmt(r.power)}</span>
      <span class="pv-rt">${fmt(r.rating)}</span>
      <span class="pv-tag">나</span>
    </div>`;
  }
  const chk = State.pvpCanChallenge(r.idx);
  const action = chk.ok
    ? `<button class="btn btn-ember btn-xs pv-go" onclick="UI.pvpChallenge(${r.idx})">도전</button>`
    : `<span class="pv-out">${chk.code === 'limit' ? '횟수 소진' : (chk.code === 'locked' ? '오픈 전' : '범위 밖')}</span>`;
  return `<div class="pv-row${chk.ok ? '' : ' far'}" data-rank="${r.rank}">
      <span class="pv-rk">${r.rank}</span>
      <span class="pv-nm"><b>${escAttr(r.name)}</b><em>${escAttr(r.title)} · Lv.${r.lvl}</em></span>
      <span class="pv-pw">${fmt(r.power)}</span>
      <span class="pv-rt">${fmt(r.rating)}</span>
      ${action}
    </div>`;
}

/* =========================================================
   PvP (결투장) 화면 — 출시 첫 주간 DB 종합중(잠금) · 차주 월요일 00:00 KST 오픈
   ========================================================= */
function renderPvp() {
  const el = document.getElementById('scr-pvp'); if (!el) return;
  const lk = State.pvpLockState();
  /* 2026-12-29 시즌 오픈 스위치: PVP_OPEN_AT_KST 가 미래면 `DB 종합중` 잠금 화면 (테스트 미리보기로만 사다리 열람) */
  if (lk.locked && !State.pvpPreview) {
    el.innerHTML = `
      <div class="bg" style="background-image:url('assets/bg_battle_throne.webp')"></div>
      <div class="pv-scrim"></div>
      ${topbar({ back: true, title: '결투장' })}
      <div class="pv-lock-wrap">
        <div class="pv-lock-panel panel studs">
          <span class="pv-lock-ico"><i class="ci ci-lock"></i></span>
          <div class="pv-lock-k">DB 종합중</div>
          <div class="pv-lock-sub">출시 첫 주간 결투장 랭킹 데이터를 집계하고 있습니다</div>
          <div class="pv-lock-cd"><span>오픈까지</span><b id="pv-lock-cd">${lk.days}일 ${lk.hours}시간</b></div>
          <div class="pv-lock-when">오픈 예정 · ${lk.openLabel}</div>
          <div class="pv-lock-note">차주 월요일 00:00 KST 오픈 · 주간 랭킹 보상 1위 1억 G</div>
          <button class="pv-lock-preview" onclick="UI.pvpTogglePreview()">테스트 미리보기</button>
        </div>
      </div>`;
    HUD.sync();
    return;
  }
  const p = State.ensurePvp();
  const weekly = pvpWeeklyReward(p.rank);
  const remaining = State.pvpDailyRemaining();
  const tab = UI.sel.pvpTab === 'all' ? 'all' : 'near';
  const all = pvpRowsData();
  const lo = Math.max(1, p.rank - PVP_CHALLENGE_RANGE);
  const hi = Math.min(PVP_MAX_RANK, p.rank + 10);
  const rows = tab === 'all' ? all : all.filter(r => r.rank >= lo && r.rank <= hi);
  const pend = State.pvpPending();
  const lastGold = p.pvpLastSettledWeek ? (p.claimedWeeks[p.pvpLastSettledWeek] | 0) : 0;
  const settleHtml = pend
    ? `<div class="pv-settle on"><span class="pv-set-lb">지난 주 정산</span><b class="pv-set-v">${pend.rank}위 · ${fmt(pend.gold)} G</b><button class="btn btn-ember btn-xs pv-claim" onclick="UI.pvpClaimWeekly()">보상 받기</button></div>`
    : `<div class="pv-settle"><span class="pv-set-lb">지난 주 정산</span><b class="pv-set-v">${lastGold > 0 ? fmt(lastGold) + ' G 수령 완료' : '정산 대기 없음'}</b></div>`;
  const rewardRows = PVP_WEEKLY_REWARDS.map(t => {
    const mine = p.rank >= t.from && p.rank <= t.to;
    const exact = t.from === 1 ? `<em>${fmt(t.gold)}</em>` : '';
    return `<div class="pv-rw${mine ? ' mine' : ''}"><span class="pv-rw-l">${t.label}</span><b class="pv-rw-g">${fmtShort(t.gold)} G</b>${exact}</div>`;
  }).join('');
  const rowsHtml = rows.length ? rows.map(pvpRowHtml).join('') : `<div class="pv-empty">표시할 순위가 없습니다</div>`;
  const previewBar = (State.pvpPreview && lk.locked)
    ? `<div class="pv-preview-bar"><span>테스트 미리보기 · 실제 오픈 전 (${lk.openLabel})</span><button onclick="UI.pvpTogglePreview()">끄기</button></div>`
    : '';

  el.innerHTML = `
    <div class="bg" style="background-image:url('assets/bg_battle_throne.webp')"></div>
    <div class="pv-scrim"></div>
    ${topbar({ back: true, title: '결투장' })}
    <div class="pv-wrap">
      ${previewBar}
      <div class="pv-head panel studs">
        <div class="pv-me">
          <div class="pv-cell"><span>내 순위</span><b id="pv-rank">${p.rank}위</b></div>
          <div class="pv-cell"><span>레이팅</span><b>${fmt(p.rating)}</b></div>
          <div class="pv-cell"><span>남은 도전</span><b id="pv-remain">${remaining} / ${PVP_DAILY_CHALLENGES}</b></div>
          <div class="pv-cell"><span>주간 보상</span><b class="gold">${fmtShort(weekly)} G</b></div>
          <div class="pv-cell"><span>정산까지</span><b>${pvpFmtReset(kstWeekResetMs())}</b></div>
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
          <div class="pv-stitle">주간 랭킹 보상</div>
          <div class="pv-rewards">${rewardRows}</div>
          <div class="pv-note">월요일 00:00 KST 정산 · 수령 1회</div>
          <div class="pv-note2">도전 ${PVP_CHALLENGE_RANGE}위 위까지 · 승리 시 순위 교환</div>
        </div>
      </div>
    </div>`;
  HUD.sync();
  /* 내 순위 주변 탭: 내 행이 가운데 오도록 스크롤 / 전체 탭: 맨 위부터 */
  const rowsEl = document.getElementById('pv-rows');
  if (rowsEl) {
    if (tab === 'all') rowsEl.scrollTop = 0;
    else {
      const me = rowsEl.querySelector('.pv-row.me');
      if (me) rowsEl.scrollTop = Math.max(0, me.offsetTop - rowsEl.clientHeight / 2 + me.offsetHeight / 2);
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

function renderTower() {
  const el = document.getElementById('scr-tower'); if (!el) return;
  const maxF = State.towerMaxFloor();
  const claimed = State.towerClaimedCount();
  const nextFloor = Math.min(TOWER_MAX_FLOOR, maxF + 1);
  const autoSel = UI.sel.towerSel == null;
  const prevScroll = autoSel ? null : (() => { const sc = document.getElementById('tw-scroll'); return sc ? sc.scrollTop : null; })();
  let sel = clamp(Math.round(UI.sel.towerSel || 0), 1, TOWER_MAX_FLOOR);
  if (autoSel) sel = nextFloor;
  UI.sel.towerSel = sel;
  const info = towerFloorInfo(sel);
  const myCP = State.cp();
  const rate = cpRating(myCP, info.recCP);
  const locked = !State.towerFloorUnlocked(sel);
  const cleared = State.towerFloorCleared(sel);
  const nextTrait = claimed < TOWER_TRAIT_MAX ? (claimed + 1) * TOWER_TRAIT_STEP : null;
  const mailN = State.towerMailCount();
  /* 2026-12-29 다이아 경제: 무한의 탑 하루 입장 (KST 00:00 리셋)
     2026-12-30 입장 상한: 무료 3회 + 골드 추가 2회(회당 1,000,000 G) + 광고 추가 2회(골드 2회 전부 소진 후에만) = 하루 최대 7회 */
  const td = State.towerDailyInfo();
  const remaining = td.remaining;
  const exhausted = remaining <= 0;
  const goldExtraLeft = td.goldExtraLeft, adExtraLeft = td.adExtraLeft;

  /* 50F(위) → 1F(아래) 세로 슬라이드 노드 */
  let nodes = '';
  for (let f = TOWER_MAX_FLOOR; f >= 1; f--) {
    const boss = towerIsBossFloor(f);
    const elite = towerIsEliteFloor(f);
    const flr = State.towerFloorCleared(f);
    const lk = !State.towerFloorUnlocked(f);
    const cur = f === nextFloor && !lk;
    const cls = 'tw-node' + (boss ? ' boss' : '') + (elite ? ' elite' : '') + (flr ? ' cleared' : '') + (lk ? ' locked' : '') + (f === sel ? ' sel' : '') + (cur ? ' cur' : '');
    const tag = boss ? '<span class="tw-ntag boss">♛ BOSS · 특성 +1P</span>'
      : (elite ? '<span class="tw-ntag elite">◆ ELITE · 영웅 장비</span>' : `<span class="tw-ntag gem">${GEM_ICO}+${towerFloorGems(f)}</span>`);
    nodes += `<button class="${cls}" data-floor="${f}" onclick="UI.towerSelect(${f})" aria-label="${f}층${boss ? ' 보스' : (elite ? ' 엘리트' : '')}">
        <span class="tw-nno"><b>${f}F</b></span>
        <span class="tw-nmid">${tag}${cur ? '<em class="tw-ncur">도전 가능</em>' : ''}</span>
        <span class="tw-nic">${flr ? ICON.check : (lk ? ICON.lock : '')}</span>
      </button>`;
  }

  const stateTxt = locked ? '잠김' : (cleared ? '클리어' : '도전 가능');
  const noteTxt = locked ? `${maxF + 1}F 클리어 시 해금`
    : (cleared ? '재도전 · 골드·경험치 25% (다이아·장비·특성 없음)'
      : (info.isBoss ? '첫 클리어 · 특성 +1 P · 보스 확정 장비 1' : (info.isElite ? '첫 클리어 · 영웅 등급 장비 1개 확정' : `첫 클리어 · 다이아 +${info.gems} · 1회 한정`)));
  const enemyTxt = towerEnemyText(info);
  let rewardHtml;
  if (cleared) {
    /* 이미 클리어한 층 — 재도전은 골드·경험치 25%만 (다이아·장비·특성 없음) */
    rewardHtml = `<div class="tw-rwbig"><span>골드 (재도전 25%)</span><b class="gold">+${fmt(Math.round(info.gold * 0.25))} G</b></div>
      <div class="tw-rwextra"><b>${fmt(Math.round(info.xp * 0.25))} XP</b><b class="tw-nofirst">첫 클리어 보상 수령 완료</b></div>`;
  } else if (info.isBoss) {
    rewardHtml = `<div class="tw-rwbig"><span>특성 포인트</span><b class="tw-p1big">+1 P</b></div>
      <div class="tw-rwextra"><b class="tw-boss-tag">보스 확정 장비 1</b><b>${fmt(info.xp)} XP</b></div>`;
  } else if (info.isElite) {
    rewardHtml = `<div class="tw-rwbig"><span>영웅 등급 장비</span><b class="tw-elitebig">1 확정</b></div>
      <div class="tw-rwextra"><b class="tw-elite-tag">영웅 장비 1 확정</b><b>${fmt(info.xp)} XP</b></div>`;
  } else {
    rewardHtml = `<div class="tw-rwbig tw-rwgem"><span>다이아 (첫 클리어)</span><b class="gemval">${GEM_ICO}+${info.gems}</b></div>
      <div class="tw-rwextra"><b>${fmt(info.xp)} XP</b></div>`;
  }
  const kindCls = info.isBoss ? 'boss' : (info.isElite ? 'elite' : 'gem');

  el.innerHTML = `
    <div class="bg" style="background-image:url('assets/bg_battle_cathedral.webp')"></div>
    <div class="tw-scrim"></div>
    ${topbar({ back: true, title: '무한의 탑' })}
    <div class="tw-wrap">
      <div class="tw-head panel studs">
        <div class="tw-hcell"><span>최고 층수</span><b>${maxF}F</b><em>/ ${TOWER_MAX_FLOOR}F</em></div>
        <div class="tw-hcell"><span>탑 특성</span><b id="tw-trait">${claimed} P</b><em>/ ${TOWER_TRAIT_MAX} P</em></div>
        <div class="tw-hcell tw-hcell-entry${exhausted ? ' out' : ''}"><span>남은 입장</span><b id="tw-entry">${remaining}</b><em>/ ${td.limit}</em></div>
        <div class="tw-hcell"><span>다음 특성</span><b>${nextTrait ? nextTrait + 'F' : '완료'}</b></div>
        <div class="tw-hcell"><span>다음 도전</span><b>${maxF >= TOWER_MAX_FLOOR ? '정복 완료' : nextFloor + 'F'}</b></div>
        <div class="tw-hnote">9층 ◆ ELITE · 영웅 장비 / 10층 ♛ BOSS · 특성 +1P</div>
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
            <div class="tw-dr"><span>내 파티</span><b>${fmt(myCP)}</b></div>
            <div class="tw-dr"><span>판정</span><b class="tw-rate ${rate}">${CP_RATING[rate].label}</b></div>
            <div class="tw-dr"><span>상태</span><b>${stateTxt}</b></div>
          </div>
          <div class="tw-reward ${kindCls}">
            <div class="tw-rw-head">${cleared ? '재도전 보상' : '클리어 보상'}</div>
            ${rewardHtml}
          </div>
          <div class="tw-dnote">${noteTxt}</div>
          <div class="tw-entryline"><span>남은 입장</span><b>${remaining} / ${td.limit}</b><em>${!exhausted ? '도전 시작 시 1회 차감 (재도전 포함)' : (goldExtraLeft > 0 ? `골드 추가 남음 ${goldExtraLeft}/${td.goldExtraMax}` : (adExtraLeft > 0 ? `광고 추가 남음 ${adExtraLeft}/${td.adExtraMax}` : '오늘 한도 소진 · 자정 초기화'))}</em></div>
          <div class="tw-actions">
            ${(!exhausted || locked)
              ? `<button class="btn btn-ember btn-l tw-go" onclick="UI.towerEnter()" ${locked ? 'disabled' : ''}>${cleared ? '재도전' : '도전'}</button>`
              : (goldExtraLeft > 0
                ? `<button class="btn btn-gold btn-l tw-buy tw-buy-gold" onclick="UI.towerBuyAsk()"><i class="ci ci-coin"></i>골드 추가 (남음 ${goldExtraLeft}/${td.goldExtraMax} · ${fmtShort(TOWER_EXTRA_ENTRY_GOLD)} G)</button>`
                : (adExtraLeft > 0
                  ? `<button class="btn btn-ember btn-l tw-ad-entry" id="tw-ad-entry" onclick="UI.towerAdAsk()"><i class="ci ci-play"></i>광고 보고 +1회 (남음 ${adExtraLeft}/${td.adExtraMax})</button>`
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
  /* ---------- 결투장 ---------- */
  pvpTogglePreview() {
    SFX.click();
    State.setPvpPreview(!State.pvpPreview);
    renderPvp();
  },
  pvpTab(v) { SFX.click(); this.sel.pvpTab = v === 'all' ? 'all' : 'near'; renderPvp(); },
  pvpChallenge(idx) {
    SFX.click();
    const chk = State.pvpCanChallenge(idx);
    if (!chk.ok) { this.toast(chk.msg, 'bad'); return; }
    Battle.startPvp(idx);
  },
  pvpClaimWeekly() {
    const res = State.claimPvpWeekly();
    if (!res.ok) { this.toast(res.msg, 'bad'); return; }
    SFX.coin();
    this.toast(`주간 정산 보상 수령 · ${fmt(res.gold)} G`, 'good');
    renderPvp();
  },

  /* ---------- 무한의 탑 ---------- */
  towerSelect(f) { SFX.click(); this.sel.towerSel = clamp(f | 0, 1, TOWER_MAX_FLOOR); renderTower(); },
  towerEnter() {
    SFX.click();
    const f = clamp(Math.round(this.sel.towerSel || 0) || State.towerMaxFloor() + 1, 1, TOWER_MAX_FLOOR);
    const chk = State.towerCanEnter(f);
    if (!chk.ok) { this.toast(chk.msg, 'bad'); return; }
    Battle.startTower(f);
  },
  /* 2026-12-29 무한의 탑 추가 입장 구매 — 소진 시 1,000,000 G로 +1회 (하루 최대 2회 · Cinder 확인 팝업 · 중복 차감 방지) */
  towerBuyAsk() {
    SFX.click();
    const td = State.towerDailyInfo();
    const cost = TOWER_EXTRA_ENTRY_GOLD;
    const gold = Math.floor(Number(State.profile.gold) || 0);
    const lack = gold < cost;
    if (td.remaining > 0) { this.toast('남은 입장을 모두 사용한 뒤 구매할 수 있습니다', 'bad'); renderTower(); return; }
    if (td.goldExtraLeft <= 0) { this.toast(`골드 추가 입장은 하루 ${td.goldExtraMax}회까지 구매할 수 있습니다`, 'bad'); renderTower(); return; }
    this.openModal(`
      <div class="modal-top"><h3>골드 추가 입장</h3><button class="modal-close" onclick="UI.towerBuyCancel()">${ICON.close}</button></div>
      <div class="modal-body srm-body gem-buy">
        <p class="dlg-msg gb-msg"><b class="gold">${fmtUnit(cost)} G</b>를 사용해 무한의 탑 입장 횟수를 <b class="gold">+1회</b> 충전합니다.</p>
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
          <button class="btn btn-ember btn-m srm-ok gb-ok tw-buy-ok" onclick="UI.towerBuyDo()" ${lack ? 'disabled' : ''}>구매</button>
        </div>
      </div>`, false, 'confirm');
  },
  towerBuyCancel() { SFX.back(); this.closeModal(); renderTower(); },
  towerBuyDo() {
    const r = State.towerBuyExtraEntry();
    if (!r.ok) { SFX.back(); this.toast(r.msg || '추가 입장을 구매할 수 없습니다', 'bad'); this.closeModal(); renderTower(); HUD.sync(); return; }
    SFX.coin();
    this.closeModal();
    this.toast(`골드 추가 입장 +1 · -${fmtUnit(r.cost)} G · 남은 입장 ${r.remaining} / ${r.limit}`, 'good');
    renderTower(); HUD.sync();
  },
  /* 2026-12-30 광고 보고 추가 입장 +1회 — 골드 추가 2회를 전부 소진한 뒤에만, 하루 최대 2회
     AdBridge.showRewarded: 정식 앱에선 실제 AdMob 보상형 광고 · 웹/테스트에선 3초 데모 모달 */
  towerAdAsk() {
    SFX.click();
    const pre = State.towerAdPrecheck();
    if (!pre.ok) { this.toast(pre.msg, 'bad'); renderTower(); return; }
    if (AdBridge.active) return;
    AdBridge.showRewarded('tower_entry',
      () => UI.towerAdGrant(),
      () => { SFX.back(); UI.toast('광고 시청을 취소했습니다 · 횟수는 차감되지 않았습니다'); renderTower(); });
  },
  towerAdGrant() {
    const r = State.towerAdExtraEntry();
    if (!r.ok) { SFX.back(); this.toast(r.msg || '광고 추가 입장을 받을 수 없습니다', 'bad'); renderTower(); return; }
    SFX.open();
    this.toast(`광고 보상 · 무한의 탑 추가 입장 +1회 (남은 입장 ${r.remaining} / ${r.limit})`, 'good');
    renderTower(); HUD.sync();
  },
  /* ---------- 탑 우편함 (가방 만석으로 보관된 확정 장비) ---------- */
  openTowerMail() {
    SFX.click();
    const mail = State.towerMailList();
    if (!mail.length) { this.toast('탑 우편함이 비어 있습니다', 'bad'); return; }
    const rows = mail.map(it => `<div class="tmail-row g${it.grade}"><span class="tm-grade g${it.grade}">${GRADES[it.grade].name}</span><b class="tm-name">${it.name}${it.enh > 0 ? ' +' + it.enh : ''}</b><span class="tm-slot">${SLOT[it.slot].name}</span></div>`).join('');
    this.openModal(`
      <div class="modal-top"><h3>탑 우편함</h3><button class="modal-close" onclick="UI.closeModal()">${ICON.close}</button></div>
      <div class="modal-body tmail-body">
        <p class="dlg-msg">가방 만석으로 보관된 확정 장비 <b>${mail.length}</b>개 · 가방 빈 칸만큼 받습니다 (${State.inv.bag.length} / ${State.bagMax()})</p>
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
    this.toast(`탑 우편함에서 장비 ${r.claimed}개 수령${r.remaining ? ` · ${r.remaining}개 남음` : ''}`, 'good');
    renderTower(); HUD.sync();
  },
});
