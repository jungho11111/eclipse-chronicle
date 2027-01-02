/* =========================================================
   ECLIPSE CHRONICLE — battle.js  (auto-battle engine · 1~3 heroes)
   ========================================================= */
'use strict';

const HERO_VFX_COLOR = { berserker:'#ff5a3c', vanguard:'#7fd0ff', assassin:'#c58bff', paladin:'#ffe08a', arcanist:'#b06bff' };
/* readable battle cadence: gap between consecutive unit actions (in speed-scaled seconds; 1.5× → 1.6s real) */
const ACTION_GAP = 2.4;
const CAST_MS = 760, LUNGE_MS = 680, HIT_MS = 460;
const CAST_PULSE_MS = 800, ATTACK_PULSE_MS = 720, HIT_PULSE_MS = 500;
const RANGED_IMPACT_MS = 400, MELEE_IMPACT_MS = 290;

const Battle = {
  active: false,
  running: false,
  mode: 'stage',            /* 2026-12-29: 'stage' 일반 모험 · 'tower' 무한의 탑 · 'pvp' 결투장 */
  stageIdx: 0,
  diff: 0,
  waveIdx: 0,
  units: [],
  heroes: [],
  enemies: [],
  drops: [],
  kills: 0,
  speed: 1.5,
  paused: false,
  hitstop: 0,
  cd: 0,
  lastT: 0,
  raf: 0,
  clock: 0,
  elapsed: 0,               /* 실경과 시간(초) — 120초 ×2 / 240초 ×4 광폭화 기준 */
  enrageTier: 0,            /* 0 없음 · 2 (×2) · 4 (×4) */
  pvp: null,                /* 결투장 진행 정보 { oppIdx, opp, rankBefore, ratingBefore, used, max } */
  tower: null,              /* 무한의 탑 진행 정보 { floor } */
  lastTowerResult: null,
  lastPvpResult: null,
  resultShown: false,
  ended: false,
  uidc: 0,
  /* repeat battle session — memory only, never written to State/localStorage.
     { target, done, stageIdx, stopOnLose, stopOnFull, totals:{gold,xp,gems,items,lost,wins,loses,byGrade[]}, stoppedReason } */
  repeat: null,
  lastRepeat: null,

  /* --------------------------------------------------- */
  start(stageIdx, keepRepeat) {
    if (!keepRepeat) this.repeat = null;
    this.clearTimers();
    this.mode = 'stage'; this.pvp = null; this.tower = null;
    this.elapsed = 0; this.enrageTier = 0; this._clockShown = -1;
    this.stageIdx = clamp(stageIdx, 0, STAGES.length - 1);
    if (this.repeat && keepRepeat) this.diff = clamp(this.repeat.diff | 0, 0, DIFFICULTIES.length - 1);
    else this.diff = State.diff();
    if (this.repeat) { this.repeat.stageIdx = this.stageIdx; this.repeat.diff = this.diff; }
    /* 016 서버 정본: 스테이지 전투 세션 발급을 미리 시작(비동기) — finish 에서 이 세션으로 서버 보상을 받는다 */
    this._srvSessionId = null;
    this._srvStage = null;
    if (State.exServerMode && State.exServerMode()) {
      const sSi = this.stageIdx, sDf = this.diff;
      this._srvStage = State.serverStageStart(sSi, sDf)
        .then(r => { if (r && r.ok && this.stageIdx === sSi && this.diff === sDf) this._srvSessionId = r.sessionId; return r; })
        .catch(e => ({ ok:false, error:{ code:'NETWORK', message:(e && e.message) || '' } }));
    }
    /* 2026-12-28: 전투 시작 전 24시간 고용 만료 용병 자동 해제 */
    const goneHires = State.expireHiredSnapshots();
    if (goneHires.length && typeof UI !== 'undefined') goneHires.forEach(g => UI.toast(`고용 기간(24시간)이 만료되어 ${g.name} 용병이 떠났습니다`, 'bad'));
    const st = STAGES[this.stageIdx];
    const DM = DIFFICULTIES[clamp(this.diff | 0, 0, DIFFICULTIES.length - 1)] || DIFFICULTIES[0];
    State.world.selectedStage = this.stageIdx;
    this.speed = 1.5; /* fixed: 1.5× base speed (legacy settings.speed 1/2/3 is ignored) */
    this.waveIdx = 0; this.kills = 0; this.drops = [];
    this.resultShown = false; this.ended = false; this.paused = false; this.hitstop = 0;
    this.cd = 0.3; this.lastT = 0; this.clock = 0;
    this.units = []; this.heroes = []; this.enemies = [];

    const el = document.getElementById('scr-battle');
    el.innerHTML = `
      <div class="bg" id="battle-bg" style="background-image:url('${st.bg}');${st.filter ? 'filter:' + st.filter + ';' : ''}"></div>
      <div class="battle-tint" style="background:radial-gradient(ellipse at 50% 55%, transparent 30%, rgba(0,0,0,.5) 100%), ${st.tint || 'transparent'}"></div>
      ${this.repeat ? topbar({ back: true, backFn: 'Battle.repeatExitAsk()' }) : topbar({})}
      <div class="battle-hud">
        <div class="bh-stage">
          <span class="bh-name gold-text hahm"><em class="bh-diff d${DM.id}">${DM.name}</em> ${st.name} <b class="bh-code">${st.code}</b>${st.isBoss ? ' <em class="bh-boss">BOSS</em>' : ''}</span>
          <div class="wave-pills" id="wave-pills"></div>
        </div>
        <div class="bh-spacer"></div>
        ${this.repeat ? `<div class="repeat-hud" id="repeat-hud"><span class="rh-diff d${DM.id}">${DM.name} ${st.code}</span><span class="rh-badge">반복 <b id="repeat-cur">${Math.min(this.repeat.done + 1, this.repeat.target)}</b> / <span id="repeat-target">${this.repeat.target}</span></span><button class="rh-stop" onclick="Battle.stopRepeat()">중지</button></div>` : ''}
        <div class="bh-kills">처치 <b id="b-kills">0</b></div>
        <div class="bh-timer"><span class="bh-clock" id="b-clock">00:00</span><em class="bh-enrage" id="b-enrage">광폭 ×2</em></div>
        <button class="battle-menu-btn" onclick="Battle.toggleMenu(event)" aria-label="전투 메뉴"><i><b></b><b></b><b></b></i></button>
      </div>
      <div class="menu-pop panel studs" id="battle-menu"></div>
      <div class="boss-vig" id="boss-vig"></div>
      <div class="field" id="battle-field">
        <div class="side heroes" id="side-heroes"></div>
        <div class="side enemies" id="side-enemies"></div>
      </div>
      <canvas class="vfx-canvas" id="vfx-canvas" aria-hidden="true"></canvas>
      <div class="dmg-layer" id="dmg-layer"></div>
      <div class="result-overlay" id="result-overlay"></div>`;

    UI.cur = 'battle';
    document.querySelectorAll('.screen').forEach(s => s.classList.toggle('active', s.id === 'scr-battle'));
    if (typeof BGM !== 'undefined') BGM.set(st.isBoss ? 'boss' : 'battle');
    HUD.sync();
    if (typeof Chat !== 'undefined' && Chat && Chat.onScreen) Chat.onScreen('battle');

    this.buildHeroes();
    this.spawnWave(0, true);
    this.renderMenu();
    this.renderWavePills();

    this.active = true; this.running = true;
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(t => this.tick(t));
    if (typeof VFX !== 'undefined') VFX.begin();
  },

  buildHeroes() {
    const wrap = document.getElementById('side-heroes');
    wrap.innerHTML = '';
    const active = State.activeHeroes();
    wrap.className = 'side heroes n' + active.length;
    for (const i of active) {
      const h = State.party[i];
      const C = CLASSES[h.cls];
      if (!C) continue;
      const s = State.heroStats(i);
      const clsKey = h.cls;
      const u2Lv = State.heroLvl(i);
      const cdPct = clamp(s.cdPct || s.treeCdPct || 0, 0, 60);
      const cd2Max = Math.max(1, Math.round(3 * (1 - cdPct / 100)));
      const cd3Max = Math.max(1, Math.round(5 * (1 - cdPct / 100)));
      // equipment skills (heroic grade and above only)
      const eqSkills = [];
      let critBonus = 0, critSkill = false;
      SLOT_KEYS.forEach(k => {
        const it = State.inv.equipped[i] && State.inv.equipped[i][k];
        if (it && it.skill) {
          eqSkills.push({ id: it.skill.id, lv: it.skill.lv });
          if (it.skill.id === 'crit') { critBonus += [5, 9, 14][it.skill.lv - 1]; critSkill = true; }
        }
      });
      const u = {
        id: 'h' + i, side: 'hero', idx: i, clsKey, name: State.heroName(i) || C.name, lv: State.heroLvl(i), img: C.img,
        maxHp: s.hp, hp: s.hp, atk: s.atk, matk: s.matk, def: s.def, mdef: s.mdef || 0, spd: s.spd,
        crit: Math.min(85, s.crit + critBonus), critDmg: s.critDmg, acc: s.acc, dodge: s.dodge, drain: s.drain,
        dmgReduce: Math.min(DMG_REDUCE_CAP, s.dmgReduce || s.treeDmgReduce || 0),
        skillBonus: 1 + s.skillPct / 100, magic: !!C.magic, ranged: !!C.magic, critSkill,
        alive: true, gauge: 18 + i * 9, readyT: 0, acted: 0,
        skill: C.skill, eqSkills, guardT: 0,
        /* 2026-12-28 전 직업 3스킬: Lv.1 기본기(확률) · Lv.15 핵심기(3턴 쿨 확정) · Lv.30 궁극기(5턴 쿨 확정) */
        skills: classSkillList(C), skill2: C.skill2, skill3: C.skill3,
        s2Unlocked: u2Lv >= 15, s3Unlocked: u2Lv >= 30,
        cd2Max: cd2Max, cd3Max: cd3Max,
        cd2: u2Lv >= 15 ? cd2Max : 0, cd3: u2Lv >= 30 ? cd3Max : 0,
        turns: 0, shield: Math.round(s.hp * (s.shieldPct || s.treeShieldPct || 0) / 100), thornsT: 0, thornsPct: 0,
        atkBuffT: 0, atkBuffMul: 1, defDownT: 0, defDownPct: 0, shieldPct: 0,
      };
      wrap.insertAdjacentHTML('beforeend', `
        <div class="unit hero" data-id="${u.id}">
          <div class="u-inner">
            <div class="u-card">
              <div class="sprite"><img src="assets/${u.img}.webp" alt="${u.name}"></div>
            </div>
            <div class="unit-info">
              <div class="uname"><b class="u-lv">Lv.${u.lv}</b> <span class="u-nm">${u.name}</span></div>
              <div class="hpbar"><i style="width:100%"></i><span class="hpnum">${fmt(u.hp)} / ${fmt(u.maxHp)}</span><span class="shnum"></span></div>
              <div class="agauge"><i></i></div>
            </div>
          </div>
        </div>`);
      const el = wrap.lastElementChild;
      u.el = el;
      u.hpEl = el.querySelector('.hpbar i');
      u.hpTxtEl = el.querySelector('.hpnum');
      u.shieldEl = el.querySelector('.shnum');
      u.gaugeEl = el.querySelector('.agauge i');
      u.skillChipEl = el.querySelector('.u-skills');
      this.heroes.push(u);
      this.units.push(u);
      this.updateShield(u);
      this.updateSkillChips(u);
    }
  },

  /* ---------- 2026-12-29 스킬 칩 전면 제거 (사용자 지시: '아무것도 넣지 말고 그냥 알아서 스킬 나가게')
     전투 중 아군 카드 게이지 아래 .u-skills 줄 자체를 그리지 않는다 — 기본기 확률 · Lv.15 3턴 확정 · Lv.30 5턴 확정 발동과 스킬명 배너는 그대로 자동 진행 ---------- */
  skillChipHtml(u) { return ''; },
  updateSkillChips(u) { return; },
  updateShield(u) {
    if (!u || !u.shieldEl) return;
    const sh = Math.max(0, Math.round(u.shield || 0));
    if (sh > 0) { u.shieldEl.textContent = '⛨ ' + fmt(sh); u.shieldEl.classList.add('on'); }
    else { u.shieldEl.textContent = ''; u.shieldEl.classList.remove('on'); }
    if (u.el) u.el.classList.toggle('shielded', sh > 0);
  },
  addShield(u, amount, silent) {
    if (!u || !u.alive || !(amount > 0)) return;
    u.shield = (u.shield || 0) + Math.round(amount);
    this.updateShield(u);
    if (!silent) this.floatText(u, '보호막 +' + fmt(Math.round(amount)), 'skill');
  },
  healAllHeroes(pct, color) {
    this.heroes.forEach(h => { if (h.alive) this.healUnit(h, Math.round(h.maxHp * pct / 100), color); });
  },

  /* ---------- 2026-12-28 전직업 3스킬 시전 (핵심기 3턴 쿨 · 궁극기 5턴 쿨 확정 발동) ---------- */
  castHeroSkill(u, sk, kind) {
    const mult = (sk.mult || 1) * u.skillBonus;
    const atkOpt = (extra) => Object.assign({ mult, skill:true, sfx:'heavy' }, extra || {});
    const tgt = this.pickEnemyTarget();
    const allEnemies = () => this.enemies.filter(e => e.alive);
    this.skillBanner(sk.name, u);
    this.pulseAnim(u.el, u.ranged ? 'cast' : 'castglow', CAST_PULSE_MS);
    switch (sk.type) {
      case 'strike':
        this.attack(u, tgt, atkOpt()); break;
      case 'guard':
        this.attack(u, tgt, atkOpt());
        this.heroes.forEach(h => { if (h.alive) h.guardT = 12; });
        this.later(() => { this.heroes.forEach(h => { if (h.alive) this.floatText(h, '방어 ↑', 'skill'); }); }, 320);
        break;
      case 'double': {
        this.attack(u, tgt, atkOpt({ sfx:'slash' }));
        this.later(() => { if (tgt && tgt.alive) this.attack(u, tgt, atkOpt({ sfx:'slash', noProjectile:true })); }, 430);
        break;
      }
      case 'smite':
        this.attack(u, tgt, atkOpt());
        this.later(() => {
          const alive = this.heroes.filter(h => h.alive);
          if (!alive.length) return;
          const low = alive.reduce((a, b) => (b.hp / b.maxHp < a.hp / a.maxHp ? b : a));
          this.healUnit(low, Math.round(low.maxHp * sk.heal), '#ffe08a');
        }, 440);
        break;
      case 'aoe':
        this.enemies.filter(e => e.alive).forEach((t, i) => this.later(() => this.attack(u, t, atkOpt({ sfx:'slash', noLunge: i > 0 })), i * 110));
        break;
      case 'sunder': /* 광전사 ② 분쇄의 일격 — 3턴 쿨 · 방어 무시 강타 */
        this.attack(u, tgt, atkOpt({ ignoreDef:true })); break;
      case 'bloodfury': { /* 광전사 ③ 혈광 난무 — 5턴 쿨 · 전체 2회 난타 + 자가 버프/피해 */
        const hits = sk.hits || 2;
        for (let h = 0; h < hits; h++) {
          allEnemies().forEach((t, i) => this.later(() => this.attack(u, t, atkOpt({ sfx:'slash', noLunge: i > 0 || h > 0 })), (h * 3 + i) * 110));
        }
        this.later(() => {
          if (!u.alive || this.ended) return;
          u.atkBuffMul = 1 + (sk.selfAtkPct || 20) / 100; u.atkBuffT = 12;
          this.floatText(u, '공격력 ↑', 'skill');
          const self = Math.max(1, Math.round(u.maxHp * (sk.selfHpPct || 5) / 100));
          u.hp = Math.max(1, u.hp - self); this.updateHp(u);
          this.floatText(u, '-' + fmt(self), 'enemy-hit');
        }, hits * 340 + 200);
        break;
      }
      case 'taunt': /* 수호기사 ② 도발의 함성 — 3턴 쿨 · 파티 방어 상승 + 보호막 */
        this.attack(u, tgt, atkOpt());
        this.heroes.forEach(h => { if (h.alive) { h.guardT = sk.guardT || 12; this.addShield(h, h.maxHp * (sk.shieldPct || 15) / 100, true); } });
        this.later(() => { this.heroes.forEach(h => { if (h.alive) this.floatText(h, '방어 ↑', 'skill'); }); }, 320);
        break;
      case 'bulwark': /* 수호기사 ③ 성벽 전개 — 5턴 쿨 · 대형 보호막 + 방어 + 반격 */
        this.attack(u, tgt, atkOpt());
        this.heroes.forEach(h => { if (h.alive) { h.guardT = sk.guardT || 12; h.thornsT = 12; h.thornsPct = sk.thornsPct || 25; this.addShield(h, h.maxHp * (sk.shieldPct || 30) / 100, true); } });
        this.later(() => { this.heroes.forEach(h => { if (h.alive) this.floatText(h, '성벽 전개!', 'skill'); }); }, 320);
        break;
      case 'execute': /* 암살자 ② 급소 절개 — 3턴 쿨 · 치명 확정 고배율 단일 */
        this.attack(u, tgt, atkOpt({ alwaysCrit:true })); break;
      case 'flurry': { /* 암살자 ③ 어둠의 난무 — 5턴 쿨 · 무작위 적 4연타 */
        const hits = sk.hits || 4;
        for (let h = 0; h < hits; h++) {
          this.later(() => { if (this.ended) return; const t = this.pickEnemyTarget(); if (t) this.attack(u, t, atkOpt({ sfx:'slash', noProjectile: h > 0, noLunge: h > 0 })); }, h * 150);
        }
        break;
      }
      case 'radiance': /* 심판관 ② 성광의 보호 — 3턴 쿨 · 아군 전체 회복 + 보호막 */
        this.healAllHeroes(sk.healPct || 12, '#ffe08a');
        this.heroes.forEach(h => { if (h.alive) this.addShield(h, h.maxHp * (sk.shieldPct || 15) / 100, true); });
        break;
      case 'judgment': /* 심판관 ③ 천벌의 심판 — 5턴 쿨 · 전체 적 광역 + 아군 전체 치유 */
        allEnemies().forEach((t, i) => this.later(() => this.attack(u, t, atkOpt({ sfx:'slash', noLunge: i > 0 })), i * 110));
        this.later(() => this.healAllHeroes(sk.healPct || 18, '#ffe08a'), 480);
        break;
      case 'curseflame': /* 흑마도사 ② 저주의 불길 — 3턴 쿨 · 적 전체 피해 + 방어 약화 */
        allEnemies().forEach((t, i) => this.later(() => {
          if (!t.alive || this.ended) return;
          t.defDownPct = sk.defDownPct || 25; t.defDownT = sk.defDownT || 12;
          this.attack(u, t, atkOpt({ sfx:'slash', noLunge: i > 0 }));
        }, i * 110));
        break;
      case 'meteor': /* 흑마도사 ③ 일식의 운석 — 5턴 쿨 · 초강력 광역 메테오 */
        allEnemies().forEach((t, i) => this.later(() => this.attack(u, t, atkOpt({ sfx:'heavy', noLunge: i > 0 })), i * 130));
        break;
      default:
        this.attack(u, tgt, atkOpt());
    }
  },

  makeEnemy(key, opts, slotIdx) {
    const st = STAGES[this.stageIdx];
    const boss = !!(opts && opts.boss);
    const minion = !!(opts && opts.minion);
    /* exact stat block shared with stageRecCP() (data.js) — one source of truth for battle + 권장 CP.
       2026-12-29: 3/3 쫄따구(minion) = 같은 스테이지 엘리트/보스의 최대 생명력 ×0.32 · 공격력 ×0.34 부하 몬스터 */
    const S = boss ? enemyCombatStats(this.stageIdx, st.boss.key, true, this.diff)
      : (minion ? enemyMinionStats(this.stageIdx, key, this.diff) : enemyCombatStats(this.stageIdx, key, false, this.diff));
    let u;
    if (boss) {
      const b = st.boss;
      const base = ENEMIES[b.key];
      const rb = !!st.isBoss;
      u = {
        id: 'e' + (this.uidc++), side: 'enemy', name: rb ? b.name : ('정예 ' + base.name), img: b.img, boss: true, regionBoss: rb,
        size: rb ? (b.size || 1.4) : 1.1,
        maxHp: S.maxHp, atk: S.atk, def: S.def, spd: S.spd, crit: S.crit, critDmg: S.critDmg, acc: S.acc, dodge: S.dodge,
        skillChance: rb ? 0.26 : 0.18, skillMult: rb ? 1.65 : 1.35, aoe: !!b.aoe && rb,
        ranged: !!b.aoe || b.key === 'cultist', magic: !!base.magic,
      };
    } else if (minion) {
      const base = ENEMIES[key] || ENEMIES.wolf;
      u = {
        id: 'e' + (this.uidc++), side: 'enemy', name: base.name, img: base.img, boss: false, minion: true, size: 1,
        maxHp: S.maxHp, atk: S.atk, def: S.def, spd: S.spd, crit: S.crit, critDmg: S.critDmg, acc: S.acc, dodge: S.dodge,
        skillChance: base.skillChance || 0, skillMult: base.skillMult || 1.4, aoe: false,
        ranged: key === 'cultist', magic: !!base.magic,
      };
    } else {
      const base = ENEMIES[key];
      u = {
        id: 'e' + (this.uidc++), side: 'enemy', name: base.name, img: base.img, boss: false, size: 1,
        maxHp: S.maxHp, atk: S.atk, def: S.def, spd: S.spd, crit: S.crit, critDmg: S.critDmg, acc: S.acc, dodge: S.dodge,
        skillChance: base.skillChance || 0, skillMult: base.skillMult || 1.4, aoe: false,
        ranged: key === 'cultist', magic: !!base.magic,
      };
    }
    u.hp = u.maxHp; u.alive = true; u.acted = 0; u.readyT = 0; u.guardT = 0;
    u.defDownT = 0; u.defDownPct = 0; u.atkBuffT = 0; u.atkBuffMul = 1; u.thornsT = 0; u.thornsPct = 0;
    u.gauge = 10 + (slotIdx || 0) * 12 + Math.random() * 14;
    u.baseAtk = u.atk; u.baseSpd = u.spd;
    if (this.enrageTier > 0) this.applyEnrageToUnit(u, this.enrageTier);

    u.lv = stageDisplayLvl(this.stageIdx, this.diff);   /* 2026-12-29 표시 레벨 재정렬 — 실제 전투 스탯·드랍·recCP 무변경 */
    const wrap = document.getElementById('side-enemies');
    const uCls = u.boss ? (u.regionBoss ? 'boss' : 'elite') : (u.minion ? 'minion' : '');
    const badge = u.boss ? `<span class="u-badge">${u.regionBoss ? '♛ BOSS' : 'ELITE'}</span>` : (u.minion ? '<span class="u-badge minion">부하</span>' : '');
    wrap.insertAdjacentHTML('beforeend', `
      <div class="unit enemy ${uCls}" data-id="${u.id}">
        <div class="u-inner">
          <div class="u-card">
            <div class="sprite"><img src="assets/${u.img}.webp" alt="${u.name}"></div>
            ${badge}
          </div>
          <div class="unit-info">
            <div class="uname"><b class="u-lv">Lv.${u.lv}</b> <span class="u-nm">${u.name}</span></div>
            <div class="hpbar"><i style="width:100%"></i><span class="hpnum">${fmt(u.hp)} / ${fmt(u.maxHp)}</span></div>
            <div class="agauge"><i></i></div>
          </div>
        </div>
      </div>`);
    const el = wrap.lastElementChild;
    u.el = el; u.hpEl = el.querySelector('.hpbar i'); u.hpTxtEl = el.querySelector('.hpnum'); u.gaugeEl = el.querySelector('.agauge i');
    State.markSeen(key);
    this.enemies.push(u);
    this.units.push(u);
    return u;
  },

  spawnWave(waveIdx, first) {
    this.waveIdx = waveIdx;
    const st = STAGES[this.stageIdx];
    const wave = st.waves[waveIdx];
    document.getElementById('side-enemies').innerHTML = '';
    this.enemies = this.enemies.filter(u => u.alive);
    this.units = this.units.filter(u => u.alive && u.side === 'hero');
    document.getElementById('side-enemies').className = 'side enemies n' + wave.length;
    wave.forEach((k, i) => {
      if (k === '@boss') this.makeEnemy(st.boss.key, { boss: st.boss }, i);
      else if (isMinionToken(k)) this.makeEnemy(minionKeyOf(k), { minion: true }, i);
      else this.makeEnemy(k, null, i);
    });
    this.renderWavePills();
    this.showWaveBanner(waveIdx, first);
    if (waveIdx === 2 && st.isBoss) this.bossEntrance();
  },

  showWaveBanner(waveIdx, silent) {
    const st = STAGES[this.stageIdx];
    const isBossWave = waveIdx === 2;
    const rb = isBossWave && st.isBoss;
    const field = document.getElementById('battle-field');
    if (!field) return;
    const old = field.querySelector('.wave-banner'); if (old) old.remove();
    const b = document.createElement('div');
    b.className = 'wave-banner' + (rb ? ' boss-wave' : '');
    b.innerHTML = `<div class="wb-main hahm">${rb ? '보스 등장' : (isBossWave ? '정예' : '웨이브 ' + (waveIdx + 1))}</div><div class="wb-sub">${isBossWave ? st.boss.name : st.name}</div>`;
    field.appendChild(b);
    if (!silent) SFX.wave();
    setTimeout(() => b.remove(), rb ? 1900 : 1500);
  },

  bossEntrance() {
    const scr = document.getElementById('scr-battle'); if (!scr) return;
    scr.classList.remove('boss-in'); void scr.offsetWidth; scr.classList.add('boss-in');
    setTimeout(() => scr.classList.remove('boss-in'), 1900);
    const boss = this.enemies.find(e => e.boss);
    if (boss && boss.el) {
      const p = this.unitPoint(boss, 0.42);
      if (typeof VFX !== 'undefined') {
        VFX.flashScreen('#ff2a3a', 0.30);
        VFX.ring(p.x, p.y, '#ff3d58', 190, 0.85, 5);
        VFX.ring(p.x, p.y, '#ffd35e', 120, 0.65, 3.5);
        VFX.bolt(p.x + 12, 0, p.x, p.y - 10, '#ffcf6a', 0.4);
        VFX.burst(p.x, p.y, '#ff6a4a', 34, { speed: 340, size: 2.8 });
        VFX.flash(p.x, p.y, '#ff5a4a', 110, 0.5);
      }
      this.hitstop = 0.05;
    }
    SFX.crit();
  },

  renderWavePills() {
    const el = document.getElementById('wave-pills'); if (!el) return;
    const st = STAGES[this.stageIdx];
    let h = '';
    for (let i = 0; i < 3; i++) {
      const cls = i === this.waveIdx ? 'now' : (i < this.waveIdx ? 'done' : '');
      h += `<span class="wave-pill ${cls}">${i === 2 ? (st.isBoss ? '보스' : '정예') : (i + 1) + '/3'}</span>`;
    }
    el.innerHTML = h;
  },

  renderMenu() {
    const el = document.getElementById('battle-menu'); if (!el) return;
    el.innerHTML = this.repeat
      ? `<button class="mp-retreat" onclick="Battle.repeatExitAsk()">반복 중지 · 귀환</button>`
      : (this.mode === 'pvp'
        ? `<button class="mp-retreat" onclick="Battle.pvpExitAsk()">결투 포기</button>`
        : (this.mode === 'tower'
          ? `<button class="mp-retreat" onclick="Battle.towerExitAsk()">전투 포기 · 귀환</button>`
          : `<button class="mp-retreat" onclick="Battle.retreat()">전투 포기 · 귀환</button>`));
  },

  toggleMenu(e) {
    if (e) e.stopPropagation();
    SFX.click();
    const pop = document.getElementById('battle-menu');
    if (!pop) return;
    pop.classList.toggle('open');
  },

  retreat() {
    const pop = document.getElementById('battle-menu'); if (pop) pop.classList.remove('open');
    if (this.repeat) { this.repeatExitAsk(); return; }
    if (this.mode === 'pvp') { this.pvpExitAsk(); return; }
    if (this.mode === 'tower') { this.towerExitAsk(); return; }
    this.stop();
    SFX.back();
    UI.show('lobby');
    UI.toast('전투에서 후퇴했습니다');
  },

  stop() {
    this.running = false; this.active = false;
    this.repeat = null;
    this.mode = 'stage'; this.pvp = null; this.tower = null;
    cancelAnimationFrame(this.raf);
    this.clearTimers();
    if (typeof VFX !== 'undefined') VFX.stop();
  },

  /* 2026-12-29 다중 접속 차단 (ECSession) — 다른 창/기기가 세션을 이어받으면
     진행 중인 전투·반복 전투·예약 타이머를 즉시 멈춘다 (보상·저장 없이 정지) */
  abortForSession() {
    this.running = false; this.active = false;
    this.repeat = null; this.paused = true;
    cancelAnimationFrame(this.raf);
    this.clearTimers();
    if (typeof VFX !== 'undefined' && VFX.stop) VFX.stop();
  },

  /* =========================================================
     2026-12-29 — 광폭화 (2분 ×2 · 4분 ×4 공격력·공속) · 무한의 탑 · 결투장(PvP)
     ========================================================= */
  applyEnrageToUnit(u, tier) {
    const mul = tier >= ENRAGE_4X_MULT ? ENRAGE_4X_MULT : (tier >= ENRAGE_2X_MULT ? ENRAGE_2X_MULT : 1);
    if (u.baseAtk == null) u.baseAtk = u.atk;
    if (u.baseSpd == null) u.baseSpd = u.spd;
    u.atk = Math.max(1, Math.round(u.baseAtk * mul));
    u.spd = Math.round(u.baseSpd * mul * 10) / 10;
    u.enraged = tier || 0;
  },
  /* 광폭화 단계 전환 (0 → ×2 → ×4): 적 전원 공격력·공속 배수 + 경고 배지·토스트·연출 (진입 순간 1회) */
  setEnrage(tier) {
    tier = tier >= ENRAGE_4X_MULT ? ENRAGE_4X_MULT : (tier >= ENRAGE_2X_MULT ? ENRAGE_2X_MULT : 0);
    const prev = this.enrageTier | 0;
    if (tier === prev) return false;
    this.enrageTier = tier;
    for (const u of this.units) {
      if (u.side !== 'enemy' || !u.alive) continue;
      this.applyEnrageToUnit(u, tier);
      if (u.el) this.pulseAnim(u.el, 'enrage', 600);
    }
    const badge = document.getElementById('b-enrage');
    if (badge) {
      if (tier > 0) {
        badge.textContent = '광폭 ×' + tier;
        badge.classList.add('on');
        badge.classList.remove('pop'); void badge.offsetWidth; badge.classList.add('pop');
      } else {
        badge.classList.remove('on');
      }
    }
    if (tier > prev) {
      if (typeof UI !== 'undefined') UI.toast(`광폭화 ×${tier} · 적 공격력·공속 ${tier}배`, 'bad');
      if (typeof VFX !== 'undefined') VFX.flashScreen('#ff2a3a', 0.32);
      SFX.crit();
      this.banner('광폭화 ×' + tier, `적 공격력·공속 ${tier}배`, 'enrage-wave');
    }
    return true;
  },
  /* 경과 시간(elapsed) 기준 광폭화 단계 갱신 — tick 매 프레임 호출 */
  updateEnrage() {
    const tier = (typeof enrageTierAt === 'function') ? enrageTierAt(this.elapsed)
      : (this.elapsed >= ENRAGE_4X_SEC ? ENRAGE_4X_MULT : (this.elapsed >= ENRAGE_2X_SEC ? ENRAGE_2X_MULT : 0));
    if (tier !== (this.enrageTier | 0)) this.setEnrage(tier);
    return this.enrageTier | 0;
  },
  updateTimer() {
    const el = document.getElementById('b-clock');
    if (!el) return;
    const s = Math.floor(this.elapsed);
    if (this._clockShown !== s) { this._clockShown = s; el.textContent = fmtClock(s); }
  },
  /* 전투 화면 상단 배너 (웨이브 배너와 같은 연출 — 탑·결투장·광폭화 공용) */
  banner(main, sub, cls) {
    const field = document.getElementById('battle-field'); if (!field) return;
    const old = field.querySelector('.wave-banner'); if (old) old.remove();
    const b = document.createElement('div');
    b.className = 'wave-banner' + (cls ? ' ' + cls : '');
    b.innerHTML = `<div class="wb-main hahm">${main}</div><div class="wb-sub">${sub || ''}</div>`;
    field.appendChild(b);
    setTimeout(() => b.remove(), cls === 'boss-wave' ? 1900 : 1500);
  },

  /* ---------- 결투장 (PvP) 3v3 — v1.1.0 실유저 스냅샷 매칭 (구 AI 라이벌 제거) ---------- */
  /* 구 시그니처 호환 — 실제 매칭/전투는 UI.pvpChallenge(서버 begin_match) → startPvpMatch 가 처리 */
  startPvp(oppIdx) { if (typeof UI !== 'undefined' && UI.pvpChallenge) return UI.pvpChallenge(oppIdx); return { ok: false, msg: '결투장 데이터를 불러오는 중입니다' }; },

  /* 서버 rpc_pvp_begin_match 응답 { matchId, opponent:{...snapshot}, my } 로 결투 시작 */
  startPvpMatch(res) {
    if (!res || !res.ok || !res.opponent) { if (typeof UI !== 'undefined') UI.toast('결투 정보를 불러오지 못했습니다', 'bad'); return { ok: false }; }
    const opp = res.opponent;
    const specs = pvpUnitsFromSnapshot(opp.snapshot, opp);
    if (!specs.length) { if (typeof UI !== 'undefined') UI.toast('상대 방어 파티 정보가 없습니다', 'bad'); return { ok: false, msg: '상대 방어 파티 정보가 없습니다' }; }
    const usedAfter = Math.min(PVP_DAILY_CHALLENGES, ((res.my && res.my.daily_used) | 0) + 1);
    const chk = { ok: true, matchId: res.matchId, opp,
      used: usedAfter, max: PVP_DAILY_CHALLENGES, rankBefore: (res.my && res.my.rank) | 0, ratingBefore: (res.my && res.my.rating) | 0 };
    this.clearTimers(); this.repeat = null;
    this.mode = 'pvp'; this.pvp = chk; this.tower = null;
    this.stageIdx = 0; this.diff = 0; this.waveIdx = 0; this.kills = 0; this.drops = [];
    this.resultShown = false; this.ended = false; this.paused = false; this.hitstop = 0;
    this.cd = 0.3; this.lastT = 0; this.clock = 0; this.elapsed = 0; this.enrageTier = 0; this._clockShown = -1;
    this.speed = 1.5;
    this.units = []; this.heroes = []; this.enemies = [];

    const el = document.getElementById('scr-battle');
    const oppName = opp.nickname || '결투자';
    el.innerHTML = `
      <div class="bg" style="background-image:url('assets/bg_battle_cathedral.webp')"></div>
      <div class="battle-tint" style="background:radial-gradient(ellipse at 50% 55%, transparent 30%, rgba(0,0,0,.5) 100%), rgba(96,26,30,.18)"></div>
      ${topbar({ back: true, backFn: 'Battle.pvpExitAsk()' })}
      <div class="battle-hud">
        <div class="bh-stage">
          <span class="bh-name gold-text hahm"><em class="bh-diff bh-pvp">결투장</em> <b class="bh-code">${opp.rank}위</b> ${escAttr(oppName)}</span>
        </div>
        <div class="bh-spacer"></div>
        <div class="bh-kills">도전 <b id="b-pvp-used">${chk.used}</b> / ${chk.max}</div>
        <div class="bh-timer"><span class="bh-clock" id="b-clock">00:00</span><em class="bh-enrage" id="b-enrage">광폭 ×2</em></div>
        <button class="battle-menu-btn" onclick="Battle.toggleMenu(event)" aria-label="전투 메뉴"><i><b></b><b></b><b></b></i></button>
      </div>
      <div class="menu-pop panel studs" id="battle-menu"></div>
      <div class="boss-vig" id="boss-vig"></div>
      <div class="field" id="battle-field">
        <div class="side heroes" id="side-heroes"></div>
        <div class="side enemies" id="side-enemies"></div>
      </div>
      <canvas class="vfx-canvas" id="vfx-canvas" aria-hidden="true"></canvas>
      <div class="dmg-layer" id="dmg-layer"></div>
      <div class="result-overlay" id="result-overlay"></div>`;

    UI.cur = 'battle';
    document.querySelectorAll('.screen').forEach(s => s.classList.toggle('active', s.id === 'scr-battle'));
    if (typeof BGM !== 'undefined') BGM.set('boss');
    HUD.sync();
    if (typeof Chat !== 'undefined' && Chat && Chat.onScreen) Chat.onScreen('battle');

    this.buildHeroes();
    this.spawnPvpEnemies(opp);
    this.renderMenu();
    this.banner('결투 개시', `${opp.rank}위 ${oppName}`, '');

    this.active = true; this.running = true;
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(t => this.tick(t));
    if (typeof VFX !== 'undefined') VFX.begin();
    return chk;
  },

  spawnPvpEnemies(opp) {
    const wrap = document.getElementById('side-enemies');
    wrap.innerHTML = '';
    this.enemies = [];
    this.units = this.units.filter(u => u.alive && u.side === 'hero');
    const specs = pvpUnitsFromSnapshot(opp && opp.snapshot, opp);
    wrap.className = 'side enemies n' + specs.length;
    specs.forEach((sp, i) => this.makePvpEnemy(sp, i));
    this._pvpSpecs = specs;
  },

  makePvpEnemy(sp, i) {
    const wrap = document.getElementById('side-enemies');
    const u = {
      id: 'e' + (this.uidc++), side: 'enemy', name: sp.name, img: sp.img, boss: false, pvpUnit: true, size: 1, clsKey: sp.cls,
      maxHp: sp.maxHp, atk: sp.atk, matk: sp.matk, def: sp.def, spd: sp.spd, crit: sp.crit, critDmg: sp.critDmg, acc: sp.acc, dodge: sp.dodge,
      skillChance: sp.skillChance, skillMult: sp.skillMult, aoe: false, ranged: !!sp.magic, magic: !!sp.magic,
      lv: sp.lvl, alive: true, acted: 0, readyT: 0, guardT: 0, defDownT: 0, defDownPct: 0, atkBuffT: 0, atkBuffMul: 1, thornsT: 0, thornsPct: 0,
      gauge: 10 + i * 12 + Math.random() * 14,
    };
    u.hp = u.maxHp;
    u.baseAtk = u.atk; u.baseSpd = u.spd;
    if (this.enrageTier > 0) this.applyEnrageToUnit(u, this.enrageTier);
    wrap.insertAdjacentHTML('beforeend', `
      <div class="unit enemy pvp" data-id="${u.id}">
        <div class="u-inner">
          <div class="u-card">
            <div class="sprite"><img src="assets/${u.img}.webp" alt="${escAttr(u.name)}"></div>
            <span class="u-badge pvp">결투자</span>
          </div>
          <div class="unit-info">
            <div class="uname"><b class="u-lv">Lv.${u.lv}</b> <span class="u-nm">${escAttr(u.name)}</span></div>
            <div class="hpbar"><i style="width:100%"></i><span class="hpnum">${fmt(u.hp)} / ${fmt(u.maxHp)}</span></div>
            <div class="agauge"><i></i></div>
          </div>
        </div>
      </div>`);
    const el = wrap.lastElementChild;
    u.el = el; u.hpEl = el.querySelector('.hpbar i'); u.hpTxtEl = el.querySelector('.hpnum'); u.gaugeEl = el.querySelector('.agauge i');
    this.enemies.push(u);
    this.units.push(u);
    return u;
  },

  pvpExitAsk() {
    if (this.ended || this.resultShown) return;
    const pop = document.getElementById('battle-menu'); if (pop) pop.classList.remove('open');
    UI.openModal(`
      <div class="modal-top"><h3>결투 포기</h3><button class="modal-close" onclick="UI.closeModal()">${ICON.close}</button></div>
      <div class="modal-body">
        <p class="dlg-msg center">결투를 포기할까요?<br>도전 횟수가 차감되고 <b class="bad">패배</b>로 처리됩니다</p>
        <div class="dlg-act center">
          <button class="btn btn-iron btn-m" onclick="UI.closeModal()">계속 결투</button>
          <button class="btn btn-ember btn-m danger" onclick="Battle.pvpForfeit()">포기</button>
        </div>
      </div>`, false, 'dialog');
  },

  pvpForfeit() {
    UI.closeModal();
    this.finishPvp(false);
  },

  /* ---------- 던전 (무한의 탑 · 장비 · 골드 · 경험치) — 한 층 = 한 웨이브 (일반 3마리 / 10층마다 보스 1마리) ---------- */
  async startDungeon(key, floor) {
    key = dungeonKeyOf(key);
    const def = dungeonDef(key);
    const chk = State.dungeonCanEnter(key, floor);
    if (!chk.ok) { if (typeof UI !== 'undefined') UI.toast(chk.msg, 'bad'); return chk; }
    const f = chk.floor, info = towerFloorInfo(f);
    /* 016 서버 정본: 입장권 차감(하루 3+골드2+광고2) + 도전 기록(run) 발급은 서버 rpc_dungeon_enter 가 한다 */
    let runId = null;
    if (State.exServerMode && State.exServerMode()) {
      const ent = await State.serverDungeonEnter(key, f);
      if (!ent || !ent.ok) {
        if (typeof UI !== 'undefined') { UI.toast((ent && ent.msg) || '오늘 입장 횟수를 모두 사용했습니다', 'bad'); try { UI.show('tower'); } catch (e) {} }
        return ent || { ok:false };
      }
      runId = ent.runId;
    } else {
      /* 2026-12-30 4종 던전: 던전별 하루 입장 (무료 3 + 골드 2 + 광고 2) — 도전 시작 시 1회 차감 (재도전·다음 층 포함 · 패배 시에도 차감) */
      const use = State.dungeonUseEntry(key);
      if (!use.ok) { if (typeof UI !== 'undefined') UI.toast(use.msg || '오늘 입장 횟수를 모두 사용했습니다', 'bad'); return use; }
      State.addDailyProgress('challenge', 1);   /* 일일 미션 ⑤ — 던전 도전 (로컬 모드) */
    }
    this.clearTimers(); this.repeat = null;
    this.mode = 'tower'; this.tower = { key, floor: f }; this.pvp = null;
    this._srvDungeonRun = runId;
    this.stageIdx = info.stageIdx; this.diff = 0; this.waveIdx = 0; this.kills = 0; this.drops = [];
    this.resultShown = false; this.ended = false; this.paused = false; this.hitstop = 0;
    this.cd = 0.3; this.lastT = 0; this.clock = 0; this.elapsed = 0; this.enrageTier = 0; this._clockShown = -1;
    this.speed = 1.5;
    this.units = []; this.heroes = []; this.enemies = [];

    const el = document.getElementById('scr-battle');
    el.innerHTML = `
      <div class="bg" style="background-image:url('${info.bg}');${info.filter ? 'filter:' + info.filter + ';' : ''}"></div>
      <div class="battle-tint" style="background:radial-gradient(ellipse at 50% 55%, transparent 30%, rgba(0,0,0,.5) 100%), ${info.tint || 'transparent'}"></div>
      ${topbar({ back: true, backFn: 'Battle.towerExitAsk()' })}
      <div class="battle-hud">
        <div class="bh-stage">
          <span class="bh-name gold-text hahm"><em class="bh-diff bh-tower">${escAttr(def.name)}</em> <b class="bh-code">${f}F</b> ${info.isBoss ? '<em class="bh-boss">BOSS</em> ' : ''}${escAttr(info.name)}</span>
        </div>
        <div class="bh-spacer"></div>
        <div class="bh-kills">처치 <b id="b-kills">0</b></div>
        <div class="bh-timer"><span class="bh-clock" id="b-clock">00:00</span><em class="bh-enrage" id="b-enrage">광폭 ×2</em></div>
        <button class="battle-menu-btn" onclick="Battle.toggleMenu(event)" aria-label="전투 메뉴"><i><b></b><b></b><b></b></i></button>
      </div>
      <div class="menu-pop panel studs" id="battle-menu"></div>
      <div class="boss-vig" id="boss-vig"></div>
      <div class="field" id="battle-field">
        <div class="side heroes" id="side-heroes"></div>
        <div class="side enemies" id="side-enemies"></div>
      </div>
      <canvas class="vfx-canvas" id="vfx-canvas" aria-hidden="true"></canvas>
      <div class="dmg-layer" id="dmg-layer"></div>
      <div class="result-overlay" id="result-overlay"></div>`;

    UI.cur = 'battle';
    document.querySelectorAll('.screen').forEach(s => s.classList.toggle('active', s.id === 'scr-battle'));
    if (typeof BGM !== 'undefined') BGM.set(info.isBoss ? 'boss' : 'battle');   /* 무한의 탑 10층 보스 = 보스 BGM · 일반 층 = 배틀 BGM */
    HUD.sync();
    if (typeof Chat !== 'undefined' && Chat && Chat.onScreen) Chat.onScreen('battle');

    this.buildHeroes();
    this.spawnTowerEnemies(f);
    this.renderMenu();
    if (info.isBoss) { this.bossEntrance(); this.banner('보스 등장', info.name, 'boss-wave'); }
    else this.banner(key === 'tower' ? `${f}F` : `${def.short} ${f}F`, info.regionName, '');

    this.active = true; this.running = true;
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(t => this.tick(t));
    if (typeof VFX !== 'undefined') VFX.begin();
    return chk;
  },

  /* 구 API 별칭 — 무한의 탑 던전 */
  startTower(floor) { return this.startDungeon('tower', floor); },

  spawnTowerEnemies(floor) {
    const info = towerFloorInfo(floor);
    const wrap = document.getElementById('side-enemies');
    wrap.innerHTML = '';
    this.enemies = [];
    this.units = this.units.filter(u => u.alive && u.side === 'hero');
    wrap.className = 'side enemies n' + info.enemies.length;
    info.enemies.forEach((en, i) => this.makeTowerEnemy(floor, en.key, en.boss, i, en.elite));
  },

  makeTowerEnemy(floor, key, boss, slotIdx, elite) {
    const info = towerFloorInfo(floor);
    const S = towerEnemyStats(floor, key, boss || elite);
    const wrap = document.getElementById('side-enemies');
    let u;
    if (boss) {
      const b = info.bossDef;
      u = {
        id: 'e' + (this.uidc++), side: 'enemy', name: b.name, img: b.img, boss: true, regionBoss: true, size: b.size || 1.4,
        maxHp: S.maxHp, atk: S.atk, def: S.def, spd: S.spd, crit: S.crit, critDmg: S.critDmg, acc: S.acc, dodge: S.dodge,
        skillChance: 0.26, skillMult: 1.65, aoe: !!b.aoe, ranged: !!b.aoe || b.key === 'cultist',
      };
    } else if (elite) {
      /* 2026-12-29 엘리트 층(9·19·29·39·49F) — ◆ ELITE 단일 몬스터 (보스 스케일 ×0.70/×0.82 · 영웅 등급 장비 확정) */
      const b = info.bossDef || { name: (ENEMIES[key] || ENEMIES.wolf).name, img: (ENEMIES[key] || ENEMIES.wolf).img, key, size: 1.32 };
      u = {
        id: 'e' + (this.uidc++), side: 'enemy', name: b.name, img: b.img, boss: false, elite: true, regionBoss: false, size: b.size || 1.32,
        maxHp: S.maxHp, atk: S.atk, def: S.def, spd: S.spd, crit: S.crit, critDmg: S.critDmg, acc: S.acc, dodge: S.dodge,
        skillChance: 0.26, skillMult: 1.55, aoe: !!b.aoe, ranged: !!b.aoe || b.key === 'cultist',
      };
    } else {
      const base = ENEMIES[key] || ENEMIES.wolf;
      u = {
        id: 'e' + (this.uidc++), side: 'enemy', name: base.name, img: base.img, boss: false, size: 1,
        maxHp: S.maxHp, atk: S.atk, def: S.def, spd: S.spd, crit: S.crit, critDmg: S.critDmg, acc: S.acc, dodge: S.dodge,
        skillChance: base.skillChance || 0, skillMult: base.skillMult || 1.4, aoe: false, ranged: key === 'cultist',
      };
    }
    u.hp = u.maxHp; u.alive = true; u.acted = 0; u.readyT = 0; u.guardT = 0;
    u.defDownT = 0; u.defDownPct = 0; u.atkBuffT = 0; u.atkBuffMul = 1; u.thornsT = 0; u.thornsPct = 0;
    u.gauge = 10 + (slotIdx || 0) * 12 + Math.random() * 14;
    u.baseAtk = u.atk; u.baseSpd = u.spd;
    if (this.enrageTier > 0) this.applyEnrageToUnit(u, this.enrageTier);
    u.lv = Math.max(1, Math.round(info.lvl));   /* towerFloorInfo.lvl = stageDisplayLvl(stageIdx, diff) */
    const uCls = u.boss ? 'boss' : (u.elite ? 'elite' : '');
    const badge = u.boss ? '<span class="u-badge">♛ BOSS</span>' : (u.elite ? '<span class="u-badge elite-badge">◆ ELITE</span>' : '');
    wrap.insertAdjacentHTML('beforeend', `
      <div class="unit enemy ${uCls}" data-id="${u.id}">
        <div class="u-inner">
          <div class="u-card">
            <div class="sprite"><img src="assets/${u.img}.webp" alt="${escAttr(u.name)}"></div>
            ${badge}
          </div>
          <div class="unit-info">
            <div class="uname"><b class="u-lv">Lv.${u.lv}</b> <span class="u-nm">${escAttr(u.name)}</span></div>
            <div class="hpbar"><i style="width:100%"></i><span class="hpnum">${fmt(u.hp)} / ${fmt(u.maxHp)}</span></div>
            <div class="agauge"><i></i></div>
          </div>
        </div>
      </div>`);
    const el = wrap.lastElementChild;
    u.el = el; u.hpEl = el.querySelector('.hpbar i'); u.hpTxtEl = el.querySelector('.hpnum'); u.gaugeEl = el.querySelector('.agauge i');
    if (key && ENEMIES[key]) State.markSeen(key);
    this.enemies.push(u);
    this.units.push(u);
    return u;
  },

  towerExitAsk() {
    if (this.ended || this.resultShown) return;
    const pop = document.getElementById('battle-menu'); if (pop) pop.classList.remove('open');
    const f = this.tower ? this.tower.floor : 0;
    const def = dungeonDef(this.tower ? this.tower.key : 'tower');
    UI.openModal(`
      <div class="modal-top"><h3>전투 포기</h3><button class="modal-close" onclick="UI.closeModal()">${ICON.close}</button></div>
      <div class="modal-body">
        <p class="dlg-msg center">${def.name} ${f}F 전투를 포기할까요?<br>클리어 보상 없이 던전으로 돌아갑니다</p>
        <div class="dlg-act center">
          <button class="btn btn-iron btn-m" onclick="UI.closeModal()">계속 전투</button>
          <button class="btn btn-ember btn-m danger" onclick="Battle.towerForfeit()">포기</button>
        </div>
      </div>`, false, 'dialog');
  },

  towerForfeit() {
    UI.closeModal();
    SFX.back();
    const ov = document.getElementById('result-overlay'); if (ov) { ov.classList.remove('show'); ov.innerHTML = ''; }
    const menu = document.getElementById('battle-menu'); if (menu) menu.classList.remove('open');
    this.stop();
    UI.show('tower');
  },


  /* ---------- repeat battle (스테이지 선택형 반복 전투 · 최대 50회) ---------- */
  startRepeat(stageIdx, cfg) {
    cfg = cfg || {};
    const si = clamp(stageIdx | 0, 0, STAGES.length - 1);
    const rep = {
      stageIdx: si,
      diff: State.diff(),
      target: clamp(Math.round(+cfg.count || 1), 1, 50),
      done: 0,
      stopOnLose: cfg.stopOnLose !== false,
      stopOnFull: cfg.stopOnFull !== false,
      totals: { gold: 0, xp: 0, gems: 0, items: 0, lost: 0, wins: 0, loses: 0, byGrade: [0, 0, 0, 0, 0, 0] },
      stoppedReason: null,
    };
    this.repeat = rep;
    if (rep.stopOnFull && State.inv.bag.length >= State.bagMax()) return this.finishRepeat('full');
    this.start(si, true);
  },

  nextRepeatRound() {
    const rep = this.repeat; if (!rep) return;
    if (rep.stopOnFull && State.inv.bag.length >= State.bagMax()) return this.finishRepeat('full');
    this.start(rep.stageIdx, true);
  },

  /* manual stop from the HUD 중지 button (or confirm dialog) */
  stopRepeat() {
    if (!this.repeat) return;
    SFX.back();
    this.finishRepeat('manual');
  },

  /* 뒤로 / 전투 메뉴 from a repeat round → ask before leaving */
  repeatExitAsk() {
    if (!this.repeat) { UI.back(); return; }
    SFX.click();
    const rep = this.repeat;
    UI.openModal(`
      <div class="modal-top"><h3>반복 전투 중지</h3><button class="modal-close" onclick="UI.closeModal()">${ICON.close}</button></div>
      <div class="modal-body">
        <p class="dlg-msg center">반복 전투를 중지할까요?<br>진행 <b class="gold">${rep.done} / ${rep.target}</b>회차</p>
        <div class="dlg-act center">
          <button class="btn btn-iron btn-m" onclick="UI.closeModal()">계속 전투</button>
          <button class="btn btn-ember btn-m danger" onclick="Battle.stopRepeat()">중지</button>
        </div>
      </div>`, false, 'dialog');
  },

  repeatBanner(html, cls) {
    const scr = document.getElementById('scr-battle'); if (!scr) return null;
    const old = scr.querySelector('.repeat-banner'); if (old) old.remove();
    const d = document.createElement('div');
    d.className = 'repeat-banner' + (cls ? ' ' + cls : '');
    d.innerHTML = html;
    scr.appendChild(d);
    return d;
  },

  /* end the session (complete / full / lose / manual) → world map + summary modal */
  finishRepeat(reason) {
    const rep = this.repeat; if (!rep) return;
    rep.stoppedReason = reason || 'manual';
    this.running = false; this.active = false;
    cancelAnimationFrame(this.raf);
    this.clearTimers();
    if (typeof VFX !== 'undefined') VFX.stop();
    const ov = document.getElementById('result-overlay'); if (ov) { ov.classList.remove('show'); ov.innerHTML = ''; }
    const bn = document.querySelector('#scr-battle .repeat-banner'); if (bn) bn.remove();
    const menu = document.getElementById('battle-menu'); if (menu) menu.classList.remove('open');
    this.repeat = null;
    this.lastRepeat = rep;
    UI.sel.mapRegion = Math.floor(rep.stageIdx / 10);
    UI.sel.mapStage = rep.stageIdx;
    State.world.selectedStage = rep.stageIdx;
    State.save();
    UI.show('map');
    UI.openRepeatSummary(rep);
  },

  timers: [],
  later(fn, ms) { const t = setTimeout(() => { if (this.running || this.resultShown) fn(); }, ms); this.timers.push(t); return t; },
  clearTimers() { this.timers.forEach(t => clearTimeout(t)); this.timers = []; },
  /* (re)start a one-shot CSS animation class on an element: drop the class, force a reflow,
     add it back. Tracks the removal timer per element+class so rapid/chained hits never get
     cut short by a previous hit's stale timeout. */
  pulseAnim(el, cls, ms) {
    if (!el) return;
    const t = el._animTimers || (el._animTimers = {});
    if (t[cls]) clearTimeout(t[cls]);
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
    t[cls] = setTimeout(() => { el.classList.remove(cls); delete t[cls]; }, ms);
  },

  /* --------------------------------------------------- */
  tick(ts) {
    if (!this.running) return;
    this.raf = requestAnimationFrame(t => this.tick(t));
    if (this.paused) { this.lastT = ts; return; }
    if (!this.lastT) this.lastT = ts;
    let dt = (ts - this.lastT) / 1000; this.lastT = ts;
    dt = Math.min(0.1, Math.max(0, dt));
    if (this.hitstop > 0) { this.hitstop = Math.max(0, this.hitstop - dt); return; }
    /* 2026-12-29 전투 경과 시간(실제 초) — 120초 이상 ×2 · 240초 이상 ×4 광폭화 (일반 모험 · 무한의 탑 · 결투장 공통) */
    this.elapsed += dt;
    this.updateTimer();
    this.updateEnrage();
    const sdt = dt * this.speed;
    this.clock += sdt;
    this.cd -= sdt;

    for (const u of this.units) {
      if (!u.alive) continue;
      if (u.gauge < 100) {
        u.gauge = Math.min(100, u.gauge + u.spd * 1.55 * sdt);
        /* stamp the moment the gauge fills: whoever became ready earliest acts first, so a queue
           of ready heroes can never starve enemies sitting at 100% (old hero-first tie bug) */
        if (u.gauge >= 100 && !u.readyT) u.readyT = this.clock;
        if (u.gaugeEl) u.gaugeEl.style.width = u.gauge.toFixed(0) + '%';
      }
      if (u.guardT > 0) u.guardT = Math.max(0, u.guardT - sdt);
      if (u.atkBuffT > 0) u.atkBuffT = Math.max(0, u.atkBuffT - sdt);
      if (u.thornsT > 0) u.thornsT = Math.max(0, u.thornsT - sdt);
      if (u.defDownT > 0) u.defDownT = Math.max(0, u.defDownT - sdt);
    }

    if (this.cd > 0) return;
    /* fair turn order: earliest-ready unit wins (heroes and enemies alike) */
    let best = null;
    for (const u of this.units) {
      if (!u.alive || u.gauge < 100) continue;
      if (!u.readyT) u.readyT = this.clock;
      if (!best || u.readyT < best.readyT) best = u;
    }
    if (best) { this.cd = ACTION_GAP; this.act(best); }
  },

  pickEnemyTarget() {
    const alive = this.enemies.filter(e => e.alive);
    if (!alive.length) return null;
    if (Math.random() < 0.45) {
      return alive.reduce((a, b) => (b.hp < a.hp ? b : a));
    }
    return alive[Math.floor(Math.random() * alive.length)];
  },

  pickHeroTarget() {
    const alive = this.heroes.filter(h => h.alive);
    if (!alive.length) return null;
    if (Math.random() < 0.35) return alive.reduce((a, b) => (b.hp / b.maxHp < a.hp / a.maxHp ? b : a));
    return alive[Math.floor(Math.random() * alive.length)];
  },

  healUnit(u, amount, color) {
    if (!u || !u.el) return;
    u.hp = Math.min(u.maxHp, u.hp + amount);
    this.updateHp(u);
    const p = this.unitPoint(u, 0.52);
    if (typeof VFX !== 'undefined') VFX.pillar(p.x, p.y, color || '#8dff9e');
    this.floatText(u, '+' + fmt(amount), 'heal');
    SFX.heal();
  },

  act(u) {
    if (!u.alive || this.ended) return;
    u.gauge = 0; u.readyT = 0; if (u.gaugeEl) u.gaugeEl.style.width = '0%';
    u.acted++;

    if (u.side === 'hero') {
      /* 2026-12-28 3스킬: 자기 턴마다 쿨타임 감소 → 궁극기(5턴 쿨) > 핵심기(3턴 쿨) > 기본기(확률) > 평타 */
      u.turns = (u.turns || 0) + 1;
      if (u.s2Unlocked && u.cd2 > 0) u.cd2--;
      if (u.s3Unlocked && u.cd3 > 0) u.cd3--;
      let sk = null, kind = 0;
      if (u.s3Unlocked && u.skill3 && u.cd3 <= 0) { sk = u.skill3; kind = 3; u.cd3 = u.cd3Max; }
      else if (u.s2Unlocked && u.skill2 && u.cd2 <= 0) { sk = u.skill2; kind = 2; u.cd2 = u.cd2Max; }
      else if (u.skill && Math.random() < u.skill.chance) { sk = u.skill; kind = 1; }
      if (sk) this.castHeroSkill(u, sk, kind);
      else this.attack(u, this.pickEnemyTarget(), { mult:1 });
      this.updateSkillChips(u);
    } else {
      const sk = u.skillChance && Math.random() < u.skillChance;
      if (sk && u.aoe) {
        const targets = this.heroes.filter(h => h.alive);
        this.skillBanner(u.name + '의 심판', u);
        targets.forEach((t, i) => this.later(() => this.attack(u, t, { mult: 0.9, skill:true, noLunge: i > 0 }), i * 110));
      } else if (sk) {
        this.skillBanner(u.name + '의 일격', u);
        this.attack(u, this.pickHeroTarget(), { mult: u.skillMult, skill:true, heavy:true });
      } else {
        this.attack(u, this.pickHeroTarget(), { mult:1 });
      }
    }
  },

  attack(att, tgt, opts) {
    opts = opts || {};
    if (!tgt || !tgt.alive || this.ended) return;
    const ranged = !!att.ranged && !opts.noProjectile;
    const col = att.side === 'hero' ? (HERO_VFX_COLOR[att.clsKey] || '#ffd884') : '#ff6a4a';
    if (!opts.noLunge) {
      if (ranged) {
        this.pulseAnim(att.el, 'cast', CAST_PULSE_MS);
        const p1 = this.unitPoint(att, 0.42), p2 = this.unitPoint(tgt, 0.42);
        if (typeof VFX !== 'undefined') {
          /* orb launches at ~40% of the .76s cast (thrust) and lands exactly when damage applies */
          VFX.orb(p1, p2, opts.fx === 'flame' ? '#ff8a2a' : col, {
            dur: opts.delay != null ? Math.max(120, opts.delay) : 200,
            delay: opts.delay != null ? 0 : (RANGED_IMPACT_MS - 200) / 1000,
            impact: opts.skill ? 16 : 10, impactR: opts.skill ? 62 : 44, size: opts.skill ? 6 : 4.5,
          });
        }
      } else {
        this.pulseAnim(att.el, 'attack', ATTACK_PULSE_MS);
        if ((opts.fx === 'flame' || opts.skill) && typeof VFX !== 'undefined') {
          const p1 = this.unitPoint(att, 0.5);
          VFX.flash(p1.x, p1.y, col, 42, 0.18);
        }
      }
    }
    /* 2026-12-30 사운드 개편: 스윙 = 칼바람(slash) / 스킬 시전 = cast · 착탄음은 applyDamage 에서 hit·skill·crit 으로 재생 */
    if (opts.sfx !== 'none') {
      if (opts.skill) SFX.cast(att.clsKey); else SFX.slash(att.clsKey);
    }
    const delay = opts.delay != null ? opts.delay : ((ranged ? RANGED_IMPACT_MS : MELEE_IMPACT_MS) + (opts.noLunge ? 70 : 0));
    this.later(() => {
      if (!tgt.alive || this.ended) return;
      // acc vs dodge: hit chance = 100 + (acc - 85) - target dodge
      const acc = att.acc == null ? 85 : att.acc;
      const hitChance = clamp(100 + (acc - 85) - (tgt.dodge || 0), 15, 100);
      if (Math.random() * 100 >= hitChance) {
        if (typeof VFX !== 'undefined') VFX.dodge(tgt, tgt.side === 'hero' ? -1 : 1);
        this.floatText(tgt, att.side === 'hero' ? '빗나감' : '회피', 'dodge');
        return;
      }
      const mult = opts.mult || 1;
      const attMagic = att.side === 'hero' && (att.magic || opts.skill);
      const power = attMagic ? Math.max(att.atk, att.matk || 0) : att.atk;
      const atkBuff = (att.atkBuffT > 0) ? (att.atkBuffMul || 1) : 1;
      const raw = power * mult * atkBuff * (0.9 + Math.random() * 0.2);
      /* 방어력: 방어 무시(sunder) → 0 · 저주의 불길 방어 약화(defDownT) → -25% ·
         2026-12-29 투구 마법 방어력(mdef): 마법 공격(att.magic === true)은 방어력에 마법 방어력을 합산해 받는다 */
      let tdef = tgt.def;
      if (att.magic === true) tdef += (tgt.mdef || 0);
      if (opts.ignoreDef) tdef = 0;
      else if (tgt.defDownT > 0) tdef = tdef * (1 - (tgt.defDownPct || 0) / 100);
      let dmg = raw * (120 / (120 + tdef));
      if (tgt.guardT > 0) dmg *= 0.75;
      /* 피해 감소(피감) — 갑옷·반지 기본 피감 + 방어형 스킬트리 캡스톤 합산 (상한 DMG_REDUCE_CAP 75%) */
      if (tgt.side === 'hero' && tgt.dmgReduce > 0) dmg *= (1 - Math.min(DMG_REDUCE_CAP, tgt.dmgReduce) / 100);
      const crit = opts.alwaysCrit ? true : (Math.random() * 100 < att.crit);
      if (crit) dmg *= (att.critDmg || 150) / 100;
      dmg = Math.max(1, Math.round(dmg));
      this.applyDamage(att, tgt, dmg, crit, opts);

      // --- attacker procs (hero side) ---
      if (att.side === 'hero' && att.alive) {
        // lifesteal (+15 각성 무기 · 생명 갈취) → crimson soul orbs arcing back to the attacker
        if (att.drain > 0 && att.hp < att.maxHp) {
          const heal = Math.max(1, Math.round(dmg * att.drain / 100));
          att.hp = Math.min(att.maxHp, att.hp + heal);
          this.updateHp(att);
          this.floatText(att, '+' + heal, 'heal');
          if (typeof VFX !== 'undefined') {
            const pa = this.unitPoint(att, 0.45), pt = this.unitPoint(tgt, 0.45);
            VFX.soulOrbs(pt, pa, '#ff5566', 4);
            VFX.ring(pa.x, pa.y, '#ff8a8a', 40, 0.32, 2.2);
          }
          SFX.heal();
        }
        // equipment skill procs
        att.eqSkills.forEach(es => {
          if (es.id === 'flame' && Math.random() < 0.25) {
            const extra = Math.max(1, Math.round(dmg * [0.35, 0.55, 0.80][es.lv - 1]));
            this.later(() => { if (tgt.alive && !this.ended) this.applyDamage(att, tgt, extra, false, { skill:true, fx:'flame' }); }, 130);
          }
          if (es.id === 'echo' && Math.random() < [0.14, 0.19, 0.26][es.lv - 1]) {
            this.later(() => {
              if (tgt.alive && !this.ended) {
                const d2 = Math.max(1, Math.round(dmg * 0.7));
                if (typeof VFX !== 'undefined') {
                  const pt = this.unitPoint(tgt, 0.45);
                  VFX.ring(pt.x, pt.y, '#5fe6ff', 66, 0.3, 3);
                  VFX.bolt(pt.x - 34, pt.y - 46, pt.x + 26, pt.y + 30, '#7feaff', 0.22);
                  VFX.slash(pt.x, pt.y, { color:'#5fe6ff', angle: 36, r: 46, big: false, dir: -1 });
                }
                this.applyDamage(att, tgt, d2, false, { fx:'echo' });
              }
            }, 180);
          }
        });
      }
    }, delay);
  },

  applyDamage(att, tgt, dmg, crit, opts) {
    if (!tgt.alive) return;
    opts = opts || {};
    const origDmg = dmg;
    /* 보호막(수호기사 · 심판관 스킬 · 방어형 스킬트리) — 체력보다 먼저 피해를 흡수 */
    if (tgt.side === 'hero' && tgt.shield > 0 && dmg > 0) {
      const ab = Math.min(tgt.shield, dmg);
      tgt.shield -= ab; dmg -= ab;
      this.updateShield(tgt);
      this.pulseAnim(tgt.el, 'hit', HIT_PULSE_MS);
      if (ab > 0) this.floatText(tgt, '보호막 ' + fmt(ab), 'dodge');
      if (dmg <= 0) {
        if (tgt.side === 'hero' && (tgt.thornsT || 0) > 0 && att.side === 'enemy' && att.alive) {
          const ref = Math.max(1, Math.round(origDmg * (tgt.thornsPct || 25) / 100));
          this.later(() => { if (att.alive && !this.ended) this.applyDamage(tgt, att, ref, false, { fx:'echo' }); }, 140);
        }
        return;
      }
    }
    tgt.hp = Math.max(0, tgt.hp - dmg);
    this.updateHp(tgt);
    // visuals
    this.pulseAnim(tgt.el, 'hit', HIT_PULSE_MS);

    const p = this.unitPoint(tgt, 0.45);
    const heroAtk = att.side === 'hero';
    const col = heroAtk ? (HERO_VFX_COLOR[att.clsKey] || '#ffd884') : '#ff6a4a';
    if (typeof VFX !== 'undefined') {
      if (opts.fx === 'flame') {
        VFX.burst(p.x, p.y, '#ff8a2a', 28, { speed: 280, g: 420 });
        VFX.ring(p.x, p.y, '#ff7a20', 110, 0.4, 5);
        VFX.flash(p.x, p.y, '#ffb347', 92, 0.26);
      } else if (opts.fx === 'echo') {
        VFX.burst(p.x, p.y, '#5fe6ff', 10, { speed: 220 });
      } else if (heroAtk && att.ranged) {
        VFX.ring(p.x, p.y, crit ? '#ffd35e' : col, crit ? 112 : 68, crit ? 0.44 : 0.32, crit ? 6 : 4);
        VFX.burst(p.x, p.y, crit ? '#ffd35e' : col, crit ? 40 : 18, { speed: 300 });
        if (crit) VFX.flash(p.x, p.y, '#ffd35e', 86, 0.26);
      } else {
        VFX.slash(p.x, p.y, { color: crit ? '#ffe08a' : col, angle: heroAtk ? -38 : 38, big: crit, dir: heroAtk ? 1 : -1 });
        VFX.burst(p.x, p.y, crit ? '#ffd35e' : col, crit ? 38 : 15, { speed: crit ? 340 : 230 });
        if (crit) { VFX.ring(p.x, p.y, '#ffd35e', 118, 0.44, 5.5); VFX.flash(p.x, p.y, '#ffd35e', 92, 0.24); }
      }
      if (opts.skill && heroAtk) { VFX.ring(p.x, p.y, col, crit ? 124 : 98, 0.42, 5); this.hitstop = Math.max(this.hitstop || 0, 0.035); }
      if (crit && att.critSkill) {
        const pa = this.unitPoint(att, 0.42);
        VFX.ring(pa.x, pa.y, '#ffd35e', 52, 0.35, 3);
        VFX.flash(pa.x, pa.y, '#ffe9a8', 46, 0.25);
      }
    }
    this.floatText(tgt, fmt(dmg), crit ? 'crit' : (opts.skill ? (tgt.side === 'hero' ? 'enemy-hit' : 'skill') : (tgt.side === 'hero' ? 'enemy-hit' : '')));
    if (crit) {
      SFX.crit(att.clsKey);
      document.body.classList.add('screen-shake');
      setTimeout(() => document.body.classList.remove('screen-shake'), 320);
      this.hitstop = Math.max(this.hitstop || 0, 0.06);
    } else if (opts.fx === 'flame') {
      SFX.crit(att.clsKey);
    } else if (opts.skill) {
      /* 2026-12-30 사운드 개편: 스킬 비치명타 착탄 — 폭발 + 참격 + 크런치 */
      SFX.skill(att.clsKey);
    } else {
      /* 2026-12-30 사운드 개편: 평타 착탄(아군→적·적→아군 모두) — 묵직한 타격음 (whoosh 는 attack() 의 slash) */
      SFX.hit(att.clsKey);
    }
    if (att.side === 'enemy' && att.boss && opts.skill) {
      document.body.classList.add('screen-shake');
      setTimeout(() => document.body.classList.remove('screen-shake'), 300);
    }
    /* 수호기사 궁극기 '성벽 전개' 반격 — 맞을 때마다 적에게 피해 반사 */
    if (tgt.side === 'hero' && (tgt.thornsT || 0) > 0 && att.side === 'enemy' && att.alive && origDmg > 0) {
      const ref = Math.max(1, Math.round(origDmg * (tgt.thornsPct || 25) / 100));
      this.later(() => { if (att.alive && !this.ended) this.applyDamage(tgt, att, ref, false, { fx:'echo' }); }, 140);
    }
    if (tgt.hp <= 0) {
      if (typeof VFX !== 'undefined') VFX.deathBurst(p.x, p.y, col);
      this.kill(tgt, att);
    }
  },

  updateHp(u) {
    if (u.hpEl) u.hpEl.style.width = clamp((u.hp / u.maxHp) * 100, 0, 100).toFixed(1) + '%';
    if (u.hpTxtEl) u.hpTxtEl.textContent = fmt(Math.max(0, Math.round(u.hp))) + ' / ' + fmt(u.maxHp);
  },

  kill(u, att) {
    if (!u.alive) return;
    u.alive = false;
    u.el.classList.add('dead');
    if (u.side === 'hero' && typeof VFX !== 'undefined') { const p = this.unitPoint(u, 0.45); VFX.deathBurst(p.x, p.y, '#ff8a5a'); }
    SFX.death();
    if (u.side === 'enemy') {
      this.kills++;
      const k = document.getElementById('b-kills'); if (k) k.textContent = this.kills;
      /* 도감 몬스터 처치 카운트는 일반 모험(stage)만 — 탑·결투장 처치는 도감의 스테이지별 처치 수에 넣지 않는다 (세계 누적 킬만 증가) */
      if (this.mode === 'stage') {
        State.world.stats.kills = (State.world.stats.kills || 0) + 1;
        /* 이번 전투에서 실제로 처치한 적 수 기준 — 3/3 쫄따구 포함 3마리도 각각 누적 (반복 전투도 누적, 저장은 finish에서) */
        if (typeof State.codexAddKill === 'function') State.codexAddKill(this.stageIdx);
        State.addDailyProgress('kills', 1);   /* 2026-12-29 일일 미션 ② 몬스터 20마리 처치 */
      } else if (this.mode === 'tower') {
        State.world.stats.kills = (State.world.stats.kills || 0) + 1;
        State.addDailyProgress('kills', 1);   /* 무한의 탑 몬스터도 처치로 집계 (결투장 상대는 제외) */
      }
      const alive = this.enemies.filter(e => e.alive);
      if (alive.length === 0) this.waveCleared();
    } else {
      const alive = this.heroes.filter(h => h.alive);
      if (alive.length === 0) {
        this.ended = true;
        if (this.mode === 'pvp') this.later(() => this.finishPvp(false), 650);
        else if (this.mode === 'tower') this.later(() => this.finishTower(false), 650);
        else this.later(() => this.finish(false), 650);
      }
    }
  },

  waveCleared() {
    if (this.ended) return;
    if (this.mode === 'pvp') { this.ended = true; this.later(() => this.finishPvp(true), 720); return; }
    if (this.mode === 'tower') { this.ended = true; this.later(() => this.finishTower(true), 720); return; }
    if (this.waveIdx >= 2) {
      this.ended = true;
      this.later(() => this.finish(true), 720);
      return;
    }
    this.paused = true;
    const next = this.waveIdx + 1;
    this.later(() => {
      if (this.ended) return;
      this.spawnWave(next, false);
      this.paused = false; this.lastT = 0;
    }, 1050);
  },

  /* ---------- visual helpers ---------- */
  screenRect() {
    const scr = document.getElementById('scr-battle');
    return scr.getBoundingClientRect();
  },
  unitPoint(u, yFrac) {
    const scr = document.getElementById('scr-battle');
    const sp = u.el ? u.el.querySelector('.sprite') : null;
    /* layout coordinates relative to the battle screen — getBoundingClientRect would
       be the rotated box when the page is CSS-rotated 90° in portrait mode */
    const lp = localPoint(sp || scr, scr);
    return { x: lp.x + lp.w / 2, y: lp.y + lp.h * (yFrac == null ? 0.45 : yFrac) };
  },
  floatText(u, text, cls) {
    const layer = document.getElementById('dmg-layer'); if (!layer || !u.el) return;
    const p = this.unitPoint(u, 0.42);
    const d = document.createElement('div');
    d.className = 'dmg ' + (cls || '');
    d.textContent = text;
    d.style.left = (p.x + randInt(-14, 14)) + 'px';
    d.style.top = (p.y + randInt(-12, 6)) + 'px';
    layer.appendChild(d);
    setTimeout(() => d.remove(), cls === 'crit' ? 1200 : 1000);
  },
  sparkAt(u, n, color) {
    const layer = document.getElementById('dmg-layer'); if (!layer || !u.el) return;
    const p = this.unitPoint(u, 0.45);
    for (let i = 0; i < n; i++) {
      const s = document.createElement('div');
      s.className = 'spark';
      const ang = Math.random() * Math.PI * 2, dist = 18 + Math.random() * 46;
      s.style.left = p.x + 'px'; s.style.top = p.y + 'px';
      s.style.setProperty('--dx', Math.cos(ang) * dist + 'px');
      s.style.setProperty('--dy', Math.sin(ang) * dist + 'px');
      if (color) s.style.background = `radial-gradient(circle, #fff 0%, ${color} 36%, rgba(255,110,30,.6) 62%, rgba(255,60,20,0) 74%)`;
      layer.appendChild(s);
      setTimeout(() => s.remove(), 520);
    }
  },
  skillBanner(name, u) {
    const layer = document.getElementById('dmg-layer'); if (!layer) return;
    const d = document.createElement('div');
    d.className = 'skill-name at-unit';
    d.textContent = name;
    layer.appendChild(d);
    /* float the callout over the casting unit's card; nudge it inward so it never covers the side info bars */
    if (u && u.el) {
      const scr = document.getElementById('scr-battle');
      const p = this.unitPoint(u, 0.56);
      const card = localPoint(u.el.querySelector('.u-card'), scr);
      const half = d.offsetWidth / 2;
      const W = scr.clientWidth;
      let x = p.x;
      if (u.side === 'hero') x = Math.max(x, card.x + half); else x = Math.min(x, card.x + card.w - half);
      x = clamp(x, half + 6, W - half - 6);
      d.style.left = Math.round(x) + 'px';
      d.style.top = Math.round(p.y) + 'px';
    }
    setTimeout(() => d.remove(), 1300);
  },

  /* ---------- finish & result ---------- */
  async finish(victory) {
    if (this.resultShown) return;
    this.resultShown = true; this.running = false; this.active = false;
    cancelAnimationFrame(this.raf);
    if (typeof VFX !== 'undefined') VFX.stop();
    const st = STAGES[this.stageIdx];
    const pb = State.partyBonus();
    let xp = 0, gold = 0, lostFull = 0, ups = 0, first = false, firstGems = 0;
    let sold = [];
    /* 2026-12-30 수정: 거래소 고용 캐릭터(스냅샷)가 파티에 있어도 일반 스테이지 경험치는 주인공(본캐)에게 100% 정상 적립.
       고용 스냅샷은 레벨·스탯·장비 고장(읽기 전용) — gainXp 는 profile(본캐)에만 적립된다. */
    this.drops = [];

    const DM = DIFFICULTIES[clamp(this.diff | 0, 0, DIFFICULTIES.length - 1)] || DIFFICULTIES[0];
    let unlock = null;
    const isSrv = !!(State.exServerMode && State.exServerMode());
    if (victory) {
      if (isSrv) {
        /* 016 서버 정본 — 이번 전투의 시작 세션으로 서버가 직접 계산·지급한 보상만 반영한다 (로컬 골드·경험치 지급 0) */
        try { if (this._srvStage) await this._srvStage; } catch (e) {}
        let claim = null;
        for (let attempt = 0; attempt < 3; attempt++) {
          if (!this._srvSessionId) {
            try { const s0 = await State.serverStageStart(this.stageIdx, this.diff); if (s0 && s0.ok) this._srvSessionId = s0.sessionId; } catch (e) {}
          }
          if (!this._srvSessionId) break;
          claim = await State.serverStageClaim(this._srvSessionId, true);
          if (claim && claim.ok) break;
          const code = (claim && claim.error && claim.error.code) || '';
          if (code.indexOf('EC') === 0) break;   /* 서버가 명시적으로 거절(잠김·스피드핵·중복 등) — 재시도 무의미 */
          claim = null;
          await new Promise(r => setTimeout(r, 600));
        }
        if (claim && claim.ok && claim.win !== false) {
          const sr = claim.r;
          first = !!sr.first_clear; xp = Number(sr.xp_gain) || 0; gold = Number(sr.gold_gain) || 0;
          firstGems = Number(sr.gems_gain) || 0; ups = Number(sr.level_up) || 0;
          if (claim.unlock) unlock = claim.unlock;
          /* 드랍(장비)은 1단계 임시 경계 — 아직 로컬 추첨 그대로 (2단계 items 정본에서 서버 확정) */
          const dropMul = (1 + (pb.dropPct || 0) / 100) * (pb.dropMul || 1);
          const rollDrop = (chance) => {
            if (Math.random() < chance * dropMul && this.drops.length < 2) {
              const g = State.rollGrade(this.stageIdx, pb.luck, this.diff, pb.dropMul || 1);
              this.drops.push(State.rollItem(this.stageIdx, g, { isNew: true, diff: this.diff }));
            }
          };
          rollDrop(0.42); rollDrop(0.18);
          if (st.isBoss) {
            const g = State.rollBossGrade(this.stageIdx, pb.luck, this.diff, pb.dropMul || 1);
            this.drops.push(State.rollItem(this.stageIdx, g, { isNew: true, diff: this.diff }));
          }
          this.drops.forEach(it => { const r = State.addItem(it); if (!r.ok) { it._lostFull = true; lostFull++; } });
          sold = [];
          if (ups > 0) SFX.levelup(); else SFX.victory();
          if (ups > 0) UI.toast(`레벨 업!  Lv.${State.profile.level} · 스탯 포인트 +${ups * STAT_PTS_PER_LEVEL} · 특성 +${ups}`, 'good');
          if (lostFull > 0) UI.toast('가방이 가득 차 더 이상 습득할 수 없습니다! (' + lostFull + '개 놓침)', 'bad');
        } else {
          /* 서버가 거절/실패 → 로컬 보상 지급 금지 */
          State.save();
          UI.toast((claim && claim.error && claim.error.message) || '서버 보상 수령에 실패했습니다 — 보상이 지급되지 않았습니다', 'bad');
          SFX.back();
        }
      } else {
      State.addDailyProgress('adventure', 1);   /* 2026-12-29 일일 미션 ① 일반 모험 전투 5판 완료 (반복 전투 회차도 1판씩) */
      first = !State.isStageCleared(this.stageIdx, this.diff);
      /* 2026-12-28 스킬트리: 경험치 +%p · 골드·드랍률 ×1.30 (곱연산) */
      xp = Math.round(st.xp * DM.xpMul * (first ? 2 : 1) * (1 + (pb.xpPct || 0) / 100));
      // LUK (party average) → gold gain % and drop luck; difficulty & first clear & boss stages pay extra
      gold = Math.round(st.gold * DM.goldMul * (1 + pb.goldPct / 100) * (pb.goldMul || 1) * (0.9 + Math.random() * 0.25) * (first ? 2 : 1));
      const dropMul = (1 + pb.dropPct / 100) * (pb.dropMul || 1);
      // drops: up to 2 normal rolls (LUK raises each roll's chance; rollGrade applies difficulty curve/tier + absolute gate; 유틸 캡스톤은 전설·신화 확률 ×1.30)
      const rollDrop = (chance) => {
        if (Math.random() < chance * dropMul && this.drops.length < 2) {
          const g = State.rollGrade(this.stageIdx, pb.luck, this.diff, pb.dropMul || 1);
          const it = State.rollItem(this.stageIdx, g, { isNew:true, diff: this.diff });
          this.drops.push(it);
        }
      };
      rollDrop(0.42); rollDrop(0.18);
      if (st.isBoss) {
        // region boss: guaranteed drop (gated/shifted roll, floored at min(bossMin, gate cap)) — 2026-12-28 방지석 드랍 삭제
        const g = State.rollBossGrade(this.stageIdx, pb.luck, this.diff, pb.dropMul || 1);
        this.drops.push(State.rollItem(this.stageIdx, g, { isNew:true, diff: this.diff }));
      }

      ups = (xp > 0) ? State.gainXp(xp) : 0;
      State.profile.gold += gold;
      const clr = State.clearStage(this.stageIdx, this.diff);
      if (clr && clr.unlock) unlock = clr.unlock;
      firstGems = clr ? (clr.gems || 0) : 0;   /* 2026-12-29 최초 클리어 다이아: 일반·엘리트 ◆5 · 보스 X-10 ◆50 (1회 한정) */
      // add drops to bag — a full bag never auto-salvages: flag each missed drop instead
      this.drops.forEach(it => { const r = State.addItem(it); if (!r.ok) { it._lostFull = true; lostFull++; } });
      sold = State.rollMarketSales();
      State.save();
      if (ups > 0) SFX.levelup(); else SFX.victory();
      if (ups > 0) UI.toast(`레벨 업!  Lv.${State.profile.level} · 스탯 포인트 +${ups * STAT_PTS_PER_LEVEL} · 특성 +${ups}`, 'good');
      if (lostFull > 0) UI.toast('가방이 가득 차 더 이상 습득할 수 없습니다! (' + lostFull + '개 놓침)', 'bad');
      sold.forEach(l => UI.toast(`등록 ${State.listingLabel(l)} 판매 완료 · ${State.listingName(l)} 실수령 +${fmt(l.payout)} G (수수료 10% ${fmt(l.saleFee)} G)`, 'good'));
      }
    } else {
      State.save();
      SFX.defeat();
      if (isSrv) {
        try {
          if (this._srvStage) await this._srvStage;
          if (this._srvSessionId) await State.serverStageClaim(this._srvSessionId, false);
        } catch (e) {}
      }
    }

    /* ---------- repeat battle: accumulate totals, short round banner, auto next round ---------- */
    if (this.repeat) {
      const rep = this.repeat;
      if (victory) {
        rep.done++;
        rep.totals.wins++;
        rep.totals.gold += gold;
        rep.totals.xp += xp;
        rep.totals.gems += firstGems + ups * 3; /* clearStage first-clear gems + level-up gems */
        const got = this.drops.filter(it => !it._lostFull);
        rep.totals.items += got.length;
        got.forEach(it => { const g = clamp(it.grade | 0, 0, 5); rep.totals.byGrade[g] = (rep.totals.byGrade[g] | 0) + 1; });
        rep.totals.lost += lostFull;
        if (rep.done >= rep.target) return this.finishRepeat('complete');
        if (rep.stopOnFull && State.inv.bag.length >= State.bagMax()) return this.finishRepeat('full');
        this.repeatBanner(`<b>${rep.done}회차</b> 클리어 <span class="rb-sep">·</span> <em>+${fmt(gold)} G</em>`);
        this.later(() => this.nextRepeatRound(), 1150);
        return;
      }
      rep.totals.loses++;
      if (rep.stopOnLose) return this.finishRepeat('lose');
      this.repeatBanner(`<b>${rep.done + 1}회차</b> 패배 <span class="rb-sep">·</span> 계속 진행`, 'defeat');
      this.later(() => this.nextRepeatRound(), 1150);
      return;
    }

    // Build result panel
    const overlay = document.getElementById('result-overlay');
    const gradeStyle = (g) => `g${g}`;
    let lootHtml;
    if (victory) {
      if (this.drops.length) {
        lootHtml = this.drops.map(it => `<div class="loot-card ${gradeStyle(it.grade)} ${it._lostFull ? 'lost' : ''}" onclick="Battle.inspect(${it.uid})">
            ${it._lostFull ? '<span class="lc-lost">습득 불가</span>' : (it.isNew ? '<span class="lc-new">NEW</span>' : '')}
            <img src="assets/${SLOT[it.slot].icon}.webp">
            <div class="lc-grade">${GRADES[it.grade].name}</div>
            <div class="lc-name">${it.name}</div>
          </div>`).join('');
      } else {
        lootHtml = `<div class="loot-empty">이번 원정에서는 장비가 나오지 않았습니다</div>`;
      }
    } else {
      lootHtml = '';
    }

    const statsHtml = victory ? `
      <div class="res-stat"><div class="rs-label">처치</div><div class="rs-val kill">×${this.kills}</div></div>
      <div class="res-stat"><div class="rs-label">경험치${first ? ' (첫 클리어 ×2)' : ''}</div><div class="rs-val xp">+${fmt(xp)}</div></div>
      <div class="res-stat"><div class="rs-label">골드${first ? ' (첫 클리어 ×2)' : ''}</div><div class="rs-val">+${fmt(gold)}</div></div>
      ${firstGems > 0 ? `<div class="res-stat res-stat-gem"><div class="rs-label">첫 클리어 다이아</div><div class="rs-val gem res-gemval">${GEM_ICO}+${fmt(firstGems)}</div></div>` : ''}
      ${ups > 0 ? `<div class="res-stat"><div class="rs-label">레벨 업</div><div class="rs-val lv">Lv.${State.profile.level}</div></div>` : `<div class="res-stat"><div class="rs-label">파티 전투력</div><div class="rs-val">${fmt(State.cp())}</div></div>`}`
      : `
      <div class="res-stat"><div class="rs-label">처치</div><div class="rs-val kill">×${this.kills}</div></div>
      <div class="res-stat"><div class="rs-label">도달 웨이브</div><div class="rs-val">${this.waveIdx + 1} / 3</div></div>
      <div class="res-stat"><div class="rs-label">파티 전투력</div><div class="rs-val">${fmt(State.cp())}</div></div>`;

    const soldHtml = sold.length ? `<div class="res-market">${sold.map(l => `등록 ${State.listingLabel(l)} 판매 완료 · <b>${State.listingName(l)}</b> 실수령 <span>+${fmt(l.payout)} G</span> (수수료 10% ${fmt(l.saleFee)} G)`).join('<br>')}</div>` : '';

    // 다음 스테이지: 승리했고 다음 스테이지가 존재하며 열려 있을 때만 (마지막 6-10 클리어·패배에는 없음)
    const nextIdx = this.stageIdx + 1;
    const hasNext = victory && nextIdx < STAGES.length && State.stageUnlocked(nextIdx, this.diff);
    const nextSt = hasNext ? STAGES[nextIdx] : null;
    const subText = victory
      ? (unlock === 1 ? '🎉 하드 난이도 해금!' : unlock === 2 ? '🎉 지옥 난이도 해금!' : (hasNext ? (first ? (st.isBoss ? '지역 보스 격파!' : '첫 클리어!') : '3 / 3 웨이브 격파') : (DM.id === 0 ? '최종 스테이지 격파! 모든 지역 정복' : DM.name + ' 최종 스테이지 격파!')))
      : '원정대가 쓰러졌습니다';
    const actionsHtml = hasNext
      ? `<button class="btn btn-stone" onclick="Battle.exitToTown()">마을로</button>
          <button class="btn btn-stone" onclick="Battle.retry()">다시 도전</button>
          <button class="btn btn-gold btn-next" title="${nextSt.fullName}" onclick="Battle.nextStage()">다음 스테이지</button>`
      : (unlock
        ? `<button class="btn btn-stone" onclick="Battle.exitToTown()">마을로</button>
          <button class="btn btn-stone" onclick="Battle.retry()">다시 도전</button>
          <button class="btn btn-gold btn-nextdiff" onclick="Battle.gotoNewDifficulty()">${unlock === 1 ? '하드 난이도 도전' : '지옥 난이도 도전'}</button>`
        : `<button class="btn btn-stone" onclick="Battle.exitToTown()">마을로</button>
          <button class="btn btn-gold" onclick="Battle.retry()">다시 도전</button>`);

    overlay.innerHTML = `
      <div class="result-panel panel studs ${victory ? '' : 'defeat'}">
        <div class="res-banner">${victory ? '승리' : '패배'}</div>
        <div class="res-sub"><em class="res-diff d${DM.id}">${DM.name}</em> ${st.fullName} · ${subText}</div>
        <div class="res-stats">${statsHtml}</div>
        ${unlock ? `<div class="res-unlock d${unlock}">${unlock === 1 ? '월드맵에서 하드 1-1 도전' : '월드맵에서 지옥 1-1 도전'}</div>` : ''}
        ${soldHtml}
        ${lostFull > 0 ? `<div class="res-fullwarn">⚠ 가방이 가득 차 더 이상 습득할 수 없습니다 (${State.bagMax()}/${State.bagMax()})</div>` : ''}
        <div class="res-loot-head"><i></i><span>${victory ? (lostFull > 0 ? '획득 장비 · 습득 불가 포함' : '획득 장비 · 클릭하여 확인') : '전리품 없음'}</span><i></i></div>
        <div class="loot-row">${lootHtml}</div>
        <div class="res-actions">
          ${actionsHtml}
        </div>
      </div>`;
    overlay.classList.add('show');
    HUD.sync();
  },

  inspect(uid) {
    const owned = State.findItem(uid);
    const item = owned || this.drops.find(d => d.uid === uid);
    if (!item) return;
    const note = owned
      ? '가방에 보관되었습니다'
      : '가방이 가득 차 습득하지 못했습니다';
    UI.openModal(`
      <div class="modal-top"><h3>획득 장비</h3><button class="modal-close" onclick="UI.closeModal()">${ICON.close}</button></div>
      <div class="modal-body"><div class="inspect-card g${item.grade}">${itemDetailCore(item)}
        <div class="rs-info${owned ? '' : ' lost'}" style="text-align:center">${note}</div>
      </div></div>`);
  },

  retry() {
    SFX.click();
    const overlay = document.getElementById('result-overlay'); if (overlay) overlay.classList.remove('show');
    this.start(this.stageIdx);
  },

  nextStage() {
    const nxt = this.stageIdx + 1;
    if (nxt >= STAGES.length || !State.stageUnlocked(nxt, this.diff)) return;
    SFX.click();
    const overlay = document.getElementById('result-overlay');
    if (overlay) { overlay.classList.remove('show'); overlay.innerHTML = ''; }
    this.clearTimers();
    if (typeof VFX !== 'undefined') VFX.stop();
    this.start(nxt);
  },

  /* 6-10 클리어로 새 난이도가 해금됐을 때: 그 난이도 1-1 로 바로 이동 */
  gotoNewDifficulty() {
    const d = State.world.diffMax | 0;
    State.setDifficulty(d);
    SFX.click();
    const overlay = document.getElementById('result-overlay');
    if (overlay) { overlay.classList.remove('show'); overlay.innerHTML = ''; }
    this.clearTimers(); this.repeat = null; this.active = false; this.running = false;
    if (typeof VFX !== 'undefined') VFX.stop();
    State.world.selectedStage = 0;
    UI.sel.mapRegion = 0; UI.sel.mapStage = 0;
    UI.show('map');
  },

  exitToTown() {
    SFX.click();
    const overlay = document.getElementById('result-overlay'); if (overlay) overlay.classList.remove('show');
    this.stop();
    UI.show('lobby');
  },

  /* ---------- 던전 결과 (무한의 탑 · 장비 · 골드 · 경험치 공용) ---------- */
  async finishTower(victory) {
    if (this.resultShown) return;
    this.resultShown = true; this.running = false; this.active = false;
    cancelAnimationFrame(this.raf);
    if (typeof VFX !== 'undefined') VFX.stop();
    const t = this.tower || { key:'tower', floor:1 };
    const key = dungeonKeyOf(t.key);
    const def = dungeonDef(key);
    const floor = t.floor || 1;
    const info = towerFloorInfo(floor);
    let res = null;
    this.drops = [];
    const isSrv = !!(State.exServerMode && State.exServerMode());
    if (victory) {
      if (isSrv) {
        /* 016 서버 정본: 던전 층 보상(골드·다이아·경험치·특성 P·최고층)은 서버 rpc_dungeon_claim_floor 응답만 반영 */
        const claimed50Before = !!(State.dungeonState(key) && State.dungeonState(key).claimed50);
        const cres = await State.serverDungeonClaim(key, floor, true, this._srvDungeonRun || null);
        const dsNow = State.dungeonState(key) || {};
        if (cres && cres.ok && cres.win !== false) {
          const sr = cres.r;
          const first = !!sr.first;
          const gd = (key === 'gear') ? State.srvGearDungeonLocalDrop(floor, first, claimed50Before) : null;
          res = {
            ok:true, key, floor, first, gold: Number(sr.gold) || 0, xp: Number(sr.xp) || 0, gems: Number(sr.gems) || 0,
            ups: Number(sr.level_up) || 0, traitGain: Number(sr.trait_gain) || 0, traitTotal: State.towerTraitPts(),
            items: gd ? gd.items : [], item: gd ? gd.items[0] : null, bagged: gd ? gd.bagged : [],
            lostFull: gd ? gd.lostFull : false, mailed: gd ? gd.mailed : false,
            unlockedFloor: (first && floor < DUNGEON_MAX_FLOOR) ? floor + 1 : null,
            bonusMythic: gd ? gd.bonusMythic : false, grade: gd ? gd.grade : null,
            maxFloor: State.dungeonMaxFloor(key), claimed: State.towerClaimedCount(), claimed50: !!dsNow.claimed50, info
          };
          State.save();
        } else {
          res = { ok:false, key, floor, first:false, gold:0, xp:0, gems:0, ups:0, traitGain:0, traitTotal: State.towerTraitPts(),
            items: [], item:null, bagged: [], lostFull:false, mailed:false, unlockedFloor:null, bonusMythic:false, grade:null,
            maxFloor: State.dungeonMaxFloor(key), claimed: State.towerClaimedCount(), claimed50: !!dsNow.claimed50, info };
          UI.toast((cres && cres.error && cres.error.message) || '서버 보상 수령에 실패했습니다', 'bad');
        }
      } else {
        res = State.dungeonClear(key, floor);
      }
      if (res.bagged && res.bagged.length) this.drops = res.bagged.slice();
      if (res.ups > 0) SFX.levelup(); else if (victory && res.ok !== false) SFX.victory();
      if (res.ups > 0) UI.toast(`레벨 업!  Lv.${State.profile.level} · 스탯 포인트 +${res.ups * STAT_PTS_PER_LEVEL} · 특성 +${res.ups}`, 'good');
      if (res.traitGain > 0) UI.toast(`${floor}F 클리어 · 특성 포인트 +${res.traitGain} P (보유 ${res.traitTotal} P)`, 'good');
      if (res.bonusMythic) UI.toast(`${def.name} 50F 최초 클리어 · 랜덤 신화 장비 1개 확정 획득!`, 'good');
      else if (key === 'gear' && res.grade != null && res.grade >= 4) UI.toast(`${def.name} ${floor}F · ${GRADES[res.grade].name} 등급 장비 획득!`, 'good');
      if (res.mailed) UI.toast(`가방 만석 — 장비 ${res.mailedCount || (res.items.length - res.bagged.length)}개가 던전 우편함으로 보관되었습니다`, 'good');
      else if (res.lostFull) UI.toast('가방이 가득 차 장비를 습득하지 못했습니다', 'bad');
      if (res.ok === false) SFX.back();
    } else {
      SFX.defeat();
      if (isSrv && this._srvDungeonRun) { try { await State.serverDungeonClaim(key, floor, false, this._srvDungeonRun); } catch (e) {} }
    }
    this.lastTowerResult = res;
    const overlay = document.getElementById('result-overlay');
    if (!overlay) return;
    const first = !!(res && res.first);
    const entry = State.dungeonDailyInfo(key);
    const noEntry = entry.remaining <= 0;

    /* 던전별 결과 스탯 타일 */
    const entryTile = `<div class="res-stat"><div class="rs-label">남은 입장</div><div class="rs-val entry-val">${entry.remaining} / ${entry.limit}</div></div>`;
    const maxFloorTile = `<div class="res-stat"><div class="rs-label">최고 층수</div><div class="rs-val">${(res ? res.maxFloor : State.dungeonMaxFloor(key))} / ${DUNGEON_MAX_FLOOR}</div></div>`;
    let statsHtml;
    if (!victory) {
      statsHtml = `
      <div class="res-stat"><div class="rs-label">도전 층</div><div class="rs-val kill">${floor}F</div></div>
      ${maxFloorTile}
      <div class="res-stat"><div class="rs-label">파티 전투력</div><div class="rs-val">${fmt(State.cp())}</div></div>
      ${entryTile}`;
    } else if (key === 'tower') {
      const gemsTile = (first && res.gems > 0)
        ? `<div class="res-stat res-stat-gem"><div class="rs-label">다이아 (${towerIsEliteFloor(floor) ? '엘리트 보너스' : '첫 클리어'})</div><div class="rs-val gem res-gemval">${GEM_ICO}+${fmt(res.gems)}</div></div>` : '';
      const goldTile = first ? '' : `<div class="res-stat"><div class="rs-label">골드 (재도전)</div><div class="rs-val">+${fmt(res.gold)}</div></div>`;
      statsHtml = `
      ${gemsTile}${goldTile}
      <div class="res-stat"><div class="rs-label">경험치</div><div class="rs-val xp">+${fmt(res.xp)}</div></div>
      <div class="res-stat"><div class="rs-label">특성 포인트</div><div class="res-val lv">${res.traitGain > 0 ? '+' + res.traitGain + ' P' : (res.claimed + ' / ' + TOWER_TRAIT_MAX + ' P')}</div></div>
      ${maxFloorTile}
      ${entryTile}`;
    } else if (key === 'gear') {
      const mythicTile = res.bonusMythic
        ? `<div class="res-stat res-stat-gem"><div class="rs-label">신화 확정 (50F 최초)</div><div class="rs-val myth">1개</div></div>` : '';
      const g = res.grade != null ? res.grade : 0;
      statsHtml = `
      ${mythicTile}
      <div class="res-stat"><div class="rs-label">장비 드랍</div><div class="res-val g${g}">${GRADES[g].name}</div></div>
      <div class="res-stat"><div class="rs-label">경험치</div><div class="res-val xp">+${fmt(res.xp)}</div></div>
      ${maxFloorTile}
      ${entryTile}`;
    } else if (key === 'gold') {
      statsHtml = `
      <div class="res-stat"><div class="rs-label">골드 (매 클리어 100%)</div><div class="res-val gold">+${fmt(res.gold)}</div></div>
      ${maxFloorTile}
      ${entryTile}`;
    } else {
      statsHtml = `
      <div class="res-stat"><div class="rs-label">경험치 (매 클리어 100%)</div><div class="res-val xp">+${fmt(res.xp)}</div></div>
      <div class="res-stat"><div class="rs-label">레벨</div><div class="res-val lv">Lv.${State.profile.level}${res.ups > 0 ? ' ▲' : ''}</div></div>
      ${maxFloorTile}
      ${entryTile}`;
    }

    const showLoot = victory && key === 'gear';
    const lootHtml = showLoot
      ? (this.drops.length
        ? this.drops.map(it => `<div class="loot-card g${it.grade}" onclick="Battle.inspect(${it.uid})">
            ${it.isNew ? '<span class="lc-new">NEW</span>' : ''}
            <img src="assets/${SLOT[it.slot].icon}.webp">
            <div class="lc-grade">${GRADES[it.grade].name}</div>
            <div class="lc-name">${it.name}</div>
          </div>`).join('')
        : `<div class="loot-empty">장비 없음</div>`)
      : '';

    const hasNext = victory && res && res.unlockedFloor;
    const backLabel = key === 'tower' ? '탑으로' : '던전으로';
    const actionsHtml = victory
      ? `<button class="btn btn-stone" onclick="Battle.exitTower()">${backLabel}</button>
          <button class="btn btn-stone" onclick="Battle.towerRetry()" ${noEntry ? 'disabled' : ''}>다시 도전</button>
          ${hasNext ? `<button class="btn btn-gold btn-next" onclick="Battle.towerNext()" ${noEntry ? 'disabled' : ''}>다음 층 · ${res.unlockedFloor}F</button>` : ''}`
      : `<button class="btn btn-stone" onclick="Battle.exitTower()">${backLabel}</button>
          <button class="btn btn-gold" onclick="Battle.towerRetry()" ${noEntry ? 'disabled' : ''}>다시 도전</button>`;

    const subTag = key === 'tower'
      ? (info.isBoss ? '· ♛ BOSS' : (info.isElite ? '· ◆ ELITE' : ''))
      : (info.isBoss ? '· ♛ BOSS' : (info.isElite ? '· ◆ ELITE' : ''));
    const firstTag = victory ? (key === 'tower' ? (first ? ' · 첫 클리어' : ' · 재도전') : ' · 클리어') : '';
    const warnTxt = entry.goldExtraLeft > 0
      ? `오늘 입장 횟수를 모두 사용했습니다 · 던전에서 ${fmtShort(DUNGEON_EXTRA_ENTRY_GOLD)} G 골드 추가 입장 (남음 ${entry.goldExtraLeft}/${entry.goldExtraMax})`
      : (entry.adExtraLeft > 0
        ? `오늘 입장 횟수를 모두 사용했습니다 · 던전에서 광고 보고 +1회 가능 (남음 ${entry.adExtraLeft}/${entry.adExtraMax})`
        : `오늘 ${def.name} 입장 횟수를 모두 사용했습니다 · 자정 초기화`);

    overlay.innerHTML = `
      <div class="result-panel panel studs ${victory ? '' : 'defeat'}">
        <div class="res-banner">${victory ? '승리' : '패배'}</div>
        <div class="res-sub"><em class="bh-diff bh-tower">${escAttr(def.name)}</em> ${floor}F ${subTag} ${escAttr(info.name)}${firstTag}</div>
        <div class="res-stats">${statsHtml}</div>
        ${noEntry ? `<div class="res-fullwarn res-entrywarn">${warnTxt}</div>` : ''}
        ${res && res.mailed ? `<div class="res-fullwarn">가방 만석 — 장비 ${res.items.length - res.bagged.length}개가 던전 우편함으로 보관되었습니다</div>` : ''}
        ${showLoot ? `<div class="res-loot-head"><i></i><span>${this.drops.length ? '획득 장비 · 클릭하여 확인' : '전리품 없음'}</span><i></i></div>
        <div class="loot-row">${lootHtml}</div>` : ''}
        <div class="res-actions">${actionsHtml}</div>
      </div>`;
    overlay.classList.add('show');
    HUD.sync();
  },

  towerRetry() {
    SFX.click();
    const key = this.tower ? this.tower.key : 'tower';
    const f = this.tower ? this.tower.floor : 1;
    const overlay = document.getElementById('result-overlay'); if (overlay) { overlay.classList.remove('show'); overlay.innerHTML = ''; }
    const r = this.startDungeon(key, f);
    if (r && r.ok === false) UI.show('tower');
  },

  towerNext() {
    SFX.click();
    const key = this.tower ? this.tower.key : 'tower';
    const f = this.tower ? this.tower.floor : 0;
    const nxt = clamp(f + 1, 1, DUNGEON_MAX_FLOOR);
    const overlay = document.getElementById('result-overlay'); if (overlay) { overlay.classList.remove('show'); overlay.innerHTML = ''; }
    const r = this.startDungeon(key, nxt);
    if (r && r.ok === false) UI.show('tower');
  },

  exitTower() {
    SFX.click();
    const key = dungeonKeyOf(this.tower ? this.tower.key : (typeof UI !== 'undefined' && UI.sel ? UI.sel.dungeonTab : 'tower'));
    const overlay = document.getElementById('result-overlay'); if (overlay) { overlay.classList.remove('show'); overlay.innerHTML = ''; }
    this.stop();
    UI.sel.dungeonTab = key;
    UI.sel.towerSel = null;   /* 다음 도전 층(최고 층수 + 1)을 자동 선택 */
    UI.show('tower');
  },

  /* ---------- 결투장 (PvP) 결과 ---------- */
  finishPvp(victory) {
    if (this.resultShown) return;
    this.resultShown = true; this.running = false; this.active = false;
    cancelAnimationFrame(this.raf);
    if (typeof VFX !== 'undefined') VFX.stop();
    const pv = this.pvp;
    if (victory) SFX.victory(); else SFX.defeat();
    const matchId = pv && pv.matchId;
    const oppName = (pv && pv.opp && (pv.opp.nickname || pv.opp.name)) || '결투자';
    const render = (res) => {
      this.lastPvpResult = res;
      const overlay = document.getElementById('result-overlay');
      if (!overlay || !res) return;
      const rankMove = res.rankBefore === res.rankAfter ? `${res.rankAfter}위 유지` : `${res.rankBefore}위 → ${res.rankAfter}위`;
      const ratingMove = (res.delta > 0 ? '+' : '') + res.delta;
      const actionsHtml = `<button class="btn btn-stone" onclick="Battle.exitPvp()">결투장으로</button>
        <button class="btn btn-gold" onclick="Battle.pvpRetry()" ${res.remaining <= 0 ? 'disabled' : ''}>다시 도전</button>`;
      overlay.innerHTML = `
        <div class="result-panel panel studs ${victory ? '' : 'defeat'}">
          <div class="res-banner">${victory ? '승리' : '패배'}</div>
          <div class="res-sub"><em class="bh-diff bh-pvp">결투장</em> vs ${escAttr(res.oppName || oppName)}</div>
          <div class="res-stats">
            <div class="res-stat"><div class="rs-label">순위</div><div class="rs-val">${rankMove}</div></div>
            <div class="res-stat"><div class="rs-label">레이팅</div><div class="rs-val xp">${fmt(res.ratingAfter)} <em class="pv-delta ${res.delta >= 0 ? 'up' : 'down'}">${ratingMove}</em></div></div>
            <div class="res-stat"><div class="rs-label">남은 도전</div><div class="rs-val">${res.remaining} / ${PVP_DAILY_CHALLENGES}</div></div>
            <div class="res-stat"><div class="rs-label">주간 보상</div><div class="rs-val">${fmtShort(res.weekly)} G</div></div>
          </div>
          <div class="res-actions">${actionsHtml}</div>
        </div>`;
      overlay.classList.add('show');
      HUD.sync();
    };
    const B = (typeof window !== 'undefined') ? window.EclipseBackend : null;
    if (matchId && B && typeof B.pvpFinishMatch === 'function' && State.pvpServerMode()) {
      B.pvpFinishMatch(matchId, !!victory).then(r => {
        if (!r || !r.ok) {
          UI.toast((r && r.error && r.error.message) || '결투 결과를 저장하지 못했습니다', 'bad');
          UI.show('pvp');
          return;
        }
        State.pvpApplyFinish(r);
        render({ victory: !!r.victory, oppName, rankBefore: r.rankBefore, rankAfter: r.rankAfter,
          ratingBefore: r.ratingBefore, ratingAfter: r.ratingAfter, delta: r.delta,
          remaining: r.dailyRemaining, weekly: r.weeklyGold });
      }).catch(() => {
        UI.toast('결투 결과를 저장하지 못했습니다', 'bad');
        UI.show('pvp');
      });
      return;
    }
    UI.toast('결투장 데이터를 불러오는 중입니다', 'bad');
    UI.show('pvp');
  },

  pvpRetry() {
    SFX.click();
    const overlay = document.getElementById('result-overlay'); if (overlay) { overlay.classList.remove('show'); overlay.innerHTML = ''; }
    this.stop();
    UI.show('pvp');
    if (UI.pvpServerRefresh) UI.pvpServerRefresh(true);
  },

  exitPvp() {
    SFX.click();
    const overlay = document.getElementById('result-overlay'); if (overlay) { overlay.classList.remove('show'); overlay.innerHTML = ''; }
    this.stop();
    UI.show('pvp');
  },
};
