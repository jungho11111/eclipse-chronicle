/* =========================================================
   ECLIPSE CHRONICLE v3 — pvp_tower.js  (2026-12-29)
   결투장(PvP) · 무한의 탑(50층) 화면 + UI 핸들러
   · 데이터·상태 로직: data.js (PVP_* / TOWER_* / pvpBuildRivals / towerFloorInfo)
                      state.js (State.ensurePvp / pvpFinish / towerClear …)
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
    : `<span class="pv-out">${chk.code === 'limit' ? '횟수 소진' : '범위 밖'}</span>`;
  return `<div class="pv-row${chk.ok ? '' : ' far'}" data-rank="${r.rank}">
      <span class="pv-rk">${r.rank}</span>
      <span class="pv-nm"><b>${escAttr(r.name)}</b><em>${escAttr(r.title)} · Lv.${r.lvl}</em></span>
      <span class="pv-pw">${fmt(r.power)}</span>
      <span class="pv-rt">${fmt(r.rating)}</span>
      ${action}
    </div>`;
}

/* =========================================================
   PvP (결투장) 화면
   ========================================================= */
function renderPvp() {
  const el = document.getElementById('scr-pvp'); if (!el) return;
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

  el.innerHTML = `
    <div class="bg" style="background-image:url('assets/bg_battle_throne.webp')"></div>
    <div class="pv-scrim"></div>
    ${topbar({ back: true, title: '결투장' })}
    <div class="pv-wrap">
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
   무한의 탑 (50층) 화면
   ========================================================= */
function renderTower() {
  const el = document.getElementById('scr-tower'); if (!el) return;
  const maxF = State.towerMaxFloor();
  const claimed = State.towerClaimedCount();
  const nextFloor = Math.min(TOWER_MAX_FLOOR, maxF + 1);
  let sel = clamp(Math.round(UI.sel.towerSel || 0), 1, TOWER_MAX_FLOOR);
  if (!UI.sel.towerSel) sel = nextFloor;
  UI.sel.towerSel = sel;
  const info = towerFloorInfo(sel);
  const myCP = State.cp();
  const rate = cpRating(myCP, info.recCP);
  const locked = !State.towerFloorUnlocked(sel);
  const cleared = State.towerFloorCleared(sel);
  const nextTrait = claimed < TOWER_TRAIT_MAX ? (claimed + 1) * TOWER_TRAIT_STEP : null;

  /* 5열 × 10행 — 열 = 1~10F, 11~20F, … 41~50F · 위에서 아래로 내려오며 10층 보스가 맨 윗줄 */
  let colsHtml = '';
  for (let c = 0; c < 5; c++) {
    let col = '';
    for (let k = 9; k >= 0; k--) {
      const f = c * 10 + k + 1;
      const boss = towerIsBossFloor(f);
      const flr = State.towerFloorCleared(f);
      const lk = !State.towerFloorUnlocked(f);
      const cur = f === nextFloor && !lk;
      const cls = 'tw-fl' + (boss ? ' boss' : '') + (flr ? ' cleared' : '') + (lk ? ' locked' : '') + (f === sel ? ' sel' : '') + (cur ? ' cur' : '');
      col += `<button class="${cls}" data-floor="${f}" onclick="UI.towerSelect(${f})" aria-label="${f}층${boss ? ' 보스' : ''}">`
        + `<span class="tw-top"><b>${f}F</b>${flr ? ICON.check : (lk ? ICON.lock : '')}</span>`
        + `${boss ? `<span class="tw-bot"><i>BOSS</i><em>+1P</em></span>` : ''}</button>`;
    }
    colsHtml += `<div class="tw-col">${col}</div>`;
  }

  const stateTxt = locked ? '잠김' : (cleared ? '클리어' : '도전 가능');
  const noteTxt = locked ? `${maxF + 1}F 클리어 시 해금` : (cleared ? '재도전 · 골드·경험치 25%' : (info.isBoss ? '첫 클리어 · 특성 +1 P' : '첫 클리어 보상'));
  const enemyTxt = info.isBoss ? ((info.bossDef && info.bossDef.name) || info.name)
    : info.enemies.map(e => (ENEMIES[e.key] || {}).name || e.key).join(' · ');
  el.innerHTML = `
    <div class="bg" style="background-image:url('assets/bg_battle_cathedral.webp')"></div>
    <div class="tw-scrim"></div>
    ${topbar({ back: true, title: '무한의 탑' })}
    <div class="tw-wrap">
      <div class="tw-head panel studs">
        <div class="tw-hcell"><span>최고 층수</span><b>${maxF}F</b><em>/ ${TOWER_MAX_FLOOR}F</em></div>
        <div class="tw-hcell"><span>탑 특성</span><b id="tw-trait">${claimed} P</b><em>/ ${TOWER_TRAIT_MAX} P</em></div>
        <div class="tw-hcell"><span>다음 특성</span><b>${nextTrait ? nextTrait + 'F' : '완료'}</b></div>
        <div class="tw-hcell"><span>다음 도전</span><b>${maxF >= TOWER_MAX_FLOOR ? '정복 완료' : nextFloor + 'F'}</b></div>
        <div class="tw-hnote">10층마다 보스 · 특성 +1 P</div>
      </div>
      <div class="tw-main">
        <div class="tw-grid panel studs">${colsHtml}</div>
        <div class="tw-side panel studs">
          <div class="tw-dhead">
            <b class="tw-dcode${info.isBoss ? ' boss' : ''}">${sel}F</b>
            ${info.isBoss ? '<em class="tw-dboss">BOSS</em>' : ''}
            <span class="tw-dname">${escAttr(info.name)}</span>
          </div>
          <div class="tw-dsub">${info.diffName}${info.isBoss ? ' · 지역 보스' : ''} · 적 Lv.${info.lvl}</div>
          <div class="tw-drows">
            <div class="tw-dr"><span>출현</span><b class="tw-en">${escAttr(enemyTxt)}</b></div>
            <div class="tw-dr"><span>권장 CP</span><b>${fmt(info.recCP)}</b></div>
            <div class="tw-dr"><span>내 파티</span><b>${fmt(myCP)}</b></div>
            <div class="tw-dr"><span>판정</span><b class="tw-rate ${rate}">${CP_RATING[rate].label}</b></div>
            <div class="tw-dr"><span>보상</span><b class="gold">${fmt(info.gold)} G · ${fmt(info.xp)} XP</b></div>
            ${info.isBoss ? '<div class="tw-dr"><span>특성 보상</span><b class="tw-p1">+1 P</b></div>' : ''}
            <div class="tw-dr"><span>상태</span><b>${stateTxt}</b></div>
          </div>
          <div class="tw-dnote">${noteTxt}</div>
          <button class="btn btn-ember btn-l tw-go" onclick="UI.towerEnter()" ${locked ? 'disabled' : ''}>${cleared ? '재도전' : '도전'}</button>
        </div>
      </div>
    </div>`;
  HUD.sync();
}

/* =========================================================
   UI 핸들러 (UI 객체에 추가)
   ========================================================= */
Object.assign(UI, {
  /* ---------- 결투장 ---------- */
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
});
