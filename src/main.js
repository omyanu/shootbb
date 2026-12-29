import {
  BLADES, RATCHETS, BITS, LAUNCHERS, TUNING_MODS, STADIUMS,
  STARTER_KITS, QUICK_BUILDS, RIVALS, CUPS, WEEKLY_CHALLENGE,
  PAINT_SWATCHES, AURA_COLORS, EMBLEMS, CX_ASSISTS, RIVAL_DECKS, byId, getPartCost,
} from './data/parts.js';
import { createTranslator } from './data/i18n.js';
import { iconSvg, hydrateIcons, partSilhouetteSvg } from './data/icons.js';
import {
  loadState, saveState, setOnSaveHook, resetState, createBuildFromKit,
  isPartOwned, buildAutoName, getRankTier, RANK_TIERS,
  encodeDuelCode, decodeDuelCode,
} from './state/store.js';
import {
  simulateBattle, evaluateGarageTelemetry, runSetupAdvisor,
} from './sim/physics.js';
import { SceneManager } from './three/sceneManager.js';
import { WORLD_SCALE } from './three/beyMesh.js';
import { sfx } from './audio/sfx.js';
import {
  isOnlineConfigured, getOnlineCreds, saveOnlineCreds, clearOnlineCreds, getEloTier,
  syncMyBladerProfile, pullMyBladerCloud, loginBladerCloud, fetchGlobalLeaderboard, findRankedGhostOpponent,
  submitRankedMatchResult, generateRoomCode, hydrateRemoteBuild, LivePvpSession,
  subscribeLeaderboardLive, broadcastLeaderboardUpdate, patchLeaderboardRows, buildRemoteRivalFromRow,
} from './net/online.js';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function haptic(pattern) {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {}
}

let cloudSyncTimer = null;
let _cloudDirty = false;
let _cloudSyncInFlight = false;

async function flushCloudSaveNow() {
  if (!isOnlineConfigured() || !state.onboarded || _cloudSyncInFlight) return;
  if (cloudSyncTimer) {
    clearTimeout(cloudSyncTimer);
    cloudSyncTimer = null;
  }
  _cloudDirty = false;
  _cloudSyncInFlight = true;
  try {
    const b = getActiveSlotBuild();
    const res = await syncMyBladerProfile(state.profile, b, buildAutoName(b), state);
    if (res?.unauthorized) {
      ui.cloudAuthExpired = true;
    } else if (res) {
      ui.cloudAuthExpired = false;
    }
  } catch {
    _cloudDirty = true;
  } finally {
    _cloudSyncInFlight = false;
  }
}

function scheduleCloudSave({ immediate = false } = {}) {
  if (!isOnlineConfigured() || !state.onboarded) return;
  _cloudDirty = true;
  if (immediate) {
    flushCloudSaveNow();
    return;
  }
  if (cloudSyncTimer) clearTimeout(cloudSyncTimer);
  cloudSyncTimer = setTimeout(() => {
    flushCloudSaveNow();
  }, 3500);
}

// Auto-sync every progression save to Cloud (debounced so rapid Garage edits only write once!)
setOnSaveHook(() => scheduleCloudSave());

window.addEventListener('pagehide', () => {
  if (_cloudDirty) flushCloudSaveNow();
});

function applyCloudLoginPayload(data) {
  if (!data) return;
  if (data.save_data && typeof data.save_data === 'object') {
    const sd = data.save_data;
    if (sd.profile) state.profile = { ...state.profile, ...sd.profile };
    if (typeof sd.credits === 'number') state.credits = sd.credits;
    if (typeof sd.seasonPoints === 'number') state.seasonPoints = sd.seasonPoints;
    if (typeof sd.activeSlot === 'number') state.activeSlot = sd.activeSlot;
    if (Array.isArray(sd.slots) && sd.slots[0]) state.slots = sd.slots;
    if (sd.owned) state.owned = { ...state.owned, ...sd.owned };
    if (Array.isArray(sd.mySetups)) state.mySetups = sd.mySetups;
    else if (Array.isArray(sd.savedSetups)) state.mySetups = sd.savedSetups;
    if (Array.isArray(sd.cupsWon)) state.cupsWon = sd.cupsWon;
    if (Array.isArray(sd.rivalsBeaten)) state.rivalsBeaten = sd.rivalsBeaten;
    if (sd.h2h) state.h2h = sd.h2h;
    if (typeof sd.weeklyCleared === 'boolean') state.weeklyCleared = sd.weeklyCleared;
    if (sd.stats) state.stats = { ...state.stats, ...sd.stats };
    if (sd.records) state.records = sd.records;
    if (Array.isArray(sd.history)) state.history = sd.history;
    if (typeof sd.lastSeenRankPos === 'number') state.lastSeenRankPos = sd.lastSeenRankPos;
  } else if (data.active_build) {
    state.slots[0] = hydrateRemoteBuild(data.active_build);
    state.activeSlot = 0;
  }
  state.profile.name = data.name || state.profile.name;
  state.profile.number = data.number || state.profile.number;
  state.profile.city = data.city || state.profile.city;
  state.onboarded = true;
  const cloudTs = Number(data.save_data?.savedAt) || (data.updated_at ? Date.parse(data.updated_at) : 0) || Date.now();
  state.localUpdatedAt = cloudTs;
  ui.cloudAuthExpired = false;
  saveState(state, { silentCloud: true });
}

function creditBarHtml() {
  const lbl = state.settings.lang === 'id' ? 'Donasi' : 'Donate';
  return `
    <footer class="credit-bar" aria-label="Credits and disclaimer">
      <div class="credit-text">
        A fan-made Bey Blade simulator game. Not affiliated with or endorsed by any brand. All trademarks belong to their respective owners.
        <a class="credit-link" href="https://www.instagram.com/yanuar_zg/" target="_blank" rel="noopener noreferrer">Vibed code oleh yztheme studio @yanuar_zg</a>
      </div>
      <a class="donate-btn" href="https://www.nihbuatjajan.com/yzg" target="_blank" rel="noopener noreferrer" aria-label="${lbl}">
        ${iconSvg('heart', 14)}<span>${lbl}</span>
      </a>
    </footer>`;
}

function drawerHandleLabel(mode = mobileDrawerState) {
  const idLang = state.settings.lang === 'id';
  if (mode === 'open') return idLang ? '▾ PERKECIL' : '▾ MINIMIZE';
  if (mode === 'min') return idLang ? '▴ BUKA PANEL' : '▴ OPEN PANEL';
  return idLang ? '▴ PERLUAS' : '▴ EXPAND';
}

function drawerHandleHtml() {
  return `<div class="drawer-handle" data-drawer-handle role="button" tabindex="0" aria-label="Swipe panel"><span class="drawer-pill"></span><span class="drawer-hint">${drawerHandleLabel()}</span></div>`;
}

// ============================================================================
// APP STATE
// ============================================================================
let state = loadState();
const t = createTranslator(() => state.settings.lang);
sfx.setEnabled(state.settings.sound);

const ui = {
  screen: 'garage', // 'garage' | 'battle' | 'ranks'
  garageTab: 'blade', // 'blade' | 'ratchet' | 'bit' | 'launch' | 'tune'
  ownedFilter: 'all', // 'all' | 'owned'
  previewBuild: null, // Unowned preview copy in Garage
  exploded: false,
  spinTest: false,

  // Battle config
  battleTab: 'practice', // 'practice' | 'deck3v3' | 'cups' | 'local2p' | 'duel' | 'weekly'
  deckOrder: [0, 1, 2],
  p2QuickIdx: 1,
  p2LaunchPos: 'mid',

  // Online Ranked & Live PvP state
  leaderboard: [],
  lbLoading: false,
  lbLive: false,
  lastLiveRowId: null,
  overtakeChecked: false,
  cloudAuthExpired: false,
  fabOpen: false,
  onlineStatus: '',
  pvpSession: null,
  pvpRoomCode: '',
  pvpIsHost: false,
  pvpPeer: null,
  pvpState: 'idle', // 'idle' | 'waiting' | 'ready' | 'battling'
  selectedStadium: 'xtreme',
  selectedRival: 'kuro',
  selectedFormat: 'first4', // 'first4' | 'single' | 'solo'
  customFriendRival: null,
  activeCupId: null,
  weeklyBuild: null, // temporary build for Weekly Budget mode

  // Active Battle / Replay runtime
  battling: false,
  matchContext: null, // { mode, stadiumId, rival, targetScore, p1Score, p2Score, round, playerBuild, cupId, weekly }
  simResult: null,
  playbackTime: 0,
  playbackSpeed: 1,
  playbackPaused: false,
  replayMode: false,
  lastEventIdx: 0,
  rafId: null,
  recordingMedia: false,
};

const dom = {
  creditsVal: document.getElementById('credits-val'),
  profileNum: document.getElementById('profile-num'),
  profileName: document.getElementById('profile-name'),
  langBtn: document.getElementById('lang-btn'),
  heading: document.getElementById('heading'),
  battleTools: document.getElementById('battle-tools'),
  bottomLeft: document.getElementById('bottom-left'),
  bottomCenter: document.getElementById('bottom-center'),
  viewtools: document.getElementById('viewtools'),
  panel: document.getElementById('panel'),
  modalBackdrop: document.getElementById('modal-backdrop'),
  modalBox: document.getElementById('modal-box'),
  countdown: document.getElementById('countdown-overlay'),
  tauntLayer: document.getElementById('taunt-layer'),
  ripcord: document.getElementById('ripcord-overlay'),
  banner: document.getElementById('banner-overlay'),
  deltaTip: document.getElementById('delta-tip'),
};

const TAUNT_EMOJIS = ['🔥', '😎', '⚡', '💀', '👋', '😂'];
const activeTaunts = [];

function spawnTauntBubble(side, emoji) {
  if (!dom.tauntLayer || !ui.battling) return;
  const el = document.createElement('div');
  el.className = `taunt-bubble ${side === 2 ? 'opp' : 'me'}`;
  el.textContent = emoji;
  dom.tauntLayer.appendChild(el);
  const item = { el, side, createdAt: performance.now(), ttl: 2200 };
  activeTaunts.push(item);
  updateTauntBubbles(performance.now());
}

function updateTauntBubbles(now) {
  for (let i = activeTaunts.length - 1; i >= 0; i--) {
    const it = activeTaunts[i];
    const age = now - it.createdAt;
    if (age >= it.ttl || !ui.battling) {
      it.el.remove();
      activeTaunts.splice(i, 1);
      continue;
    }
    const pt = scene.projectBeyToScreen(it.side);
    if (pt) {
      const floatY = (age / it.ttl) * 26;
      it.el.style.display = '';
      it.el.style.transform = `translate(${pt.x.toFixed(1)}px, ${(pt.y - floatY).toFixed(1)}px) translate(-50%, -100%)`;
      it.el.style.opacity = age > it.ttl - 400 ? String(Math.max(0, (it.ttl - age) / 400)) : '1';
    } else {
      it.el.style.display = 'none';
    }
  }
}

function clearTauntBubbles() {
  while (activeTaunts.length) activeTaunts.pop().el.remove();
}

let mobileDrawerState = 'peek'; // 'open' | 'peek' | 'min'
function setMobileDrawer(next) {
  mobileDrawerState = next;
  dom.panel.dataset.drawer = next;
  document.body.dataset.drawer = next;
  const hint = dom.panel.querySelector('.drawer-hint');
  if (hint) hint.textContent = drawerHandleLabel(next);
}

function bindMobileDrawer() {
  dom.panel.dataset.drawer = mobileDrawerState;
  document.body.dataset.drawer = mobileDrawerState;
  dom.panel.style.height = '';
  const handle = dom.panel.querySelector('[data-drawer-handle]');
  if (!handle) return;

  let startY = 0;
  let startH = 0;
  let moved = false;
  handle.onpointerdown = (e) => {
    startY = e.clientY;
    startH = dom.panel.getBoundingClientRect().height;
    moved = false;
    dom.panel.classList.add('dragging');
    handle.setPointerCapture?.(e.pointerId);
  };
  handle.onpointermove = (e) => {
    if (!dom.panel.classList.contains('dragging')) return;
    const dy = e.clientY - startY;
    if (Math.abs(dy) > 8) moved = true;
    if (moved) {
      const vh = window.innerHeight || 800;
      const nextH = Math.max(48, Math.min(vh * 0.8, startH - dy));
      dom.panel.style.height = `${nextH}px`;
    }
  };
  handle.onpointerup = (e) => {
    if (!dom.panel.classList.contains('dragging')) return;
    dom.panel.classList.remove('dragging');
    dom.panel.style.height = '';
    const dy = e.clientY - startY;
    if (!moved) {
      setMobileDrawer(mobileDrawerState === 'open' ? 'peek' : mobileDrawerState === 'min' ? 'peek' : 'open');
    } else if (dy < -36) {
      setMobileDrawer(mobileDrawerState === 'min' ? 'peek' : 'open');
    } else if (dy > 36) {
      setMobileDrawer(mobileDrawerState === 'open' ? 'peek' : 'min');
    }
  };
  handle.onpointercancel = () => {
    dom.panel.classList.remove('dragging');
    dom.panel.style.height = '';
  };
}

const scene = new SceneManager(document.getElementById('view'));
scene.setGraphicsQuality(state.settings.graphics || 'auto');
window.addEventListener('resize', () => scene.resize());

// Active Beyblade helper
function getActiveSlotBuild() {
  if (!state.slots[state.activeSlot]) state.slots[state.activeSlot] = createBuildFromKit('kit_dran');
  return state.slots[state.activeSlot];
}

function getDisplayedGarageBuild() {
  return ui.previewBuild || getActiveSlotBuild();
}

function getBuildForBattle() {
  if (ui.battleTab === 'weekly' && ui.weeklyBuild) return ui.weeklyBuild;
  return getActiveSlotBuild();
}

// ============================================================================
// HEADER & NAVIGATION
// ============================================================================
function syncHeader() {
  dom.creditsVal.textContent = state.credits;
  dom.profileNum.textContent = `#${state.profile.number}`;
  dom.profileName.textContent = state.profile.name;
  dom.langBtn.textContent = state.settings.lang.toUpperCase();

  document.querySelectorAll('#nav button, #dock button').forEach((btn) => {
    btn.classList.toggle('on', btn.dataset.nav === ui.screen);
  });
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });
}

let _unsubLbLive = null;
let _pendingRankedSubmit = null;

function detachLeaderboardLive() {
  if (_unsubLbLive) {
    _unsubLbLive();
    _unsubLbLive = null;
  }
  ui.lbLive = false;
}

function attachLeaderboardLive() {
  if (!isOnlineConfigured() || _unsubLbLive || document.hidden) return;
  _unsubLbLive = subscribeLeaderboardLive(
    (payload) => {
      ui.leaderboard = patchLeaderboardRows(ui.leaderboard, payload);
      ui.lastLiveRowId = payload.id;
      const creds = getOnlineCreds();
      const idx = ui.leaderboard.findIndex((r) => r.id === creds.bladerId);
      if (idx >= 0) {
        creds.rankPos = idx + 1;
        creds.lastSeenRankPos = idx + 1;
        saveOnlineCreds(creds);
      }
      if (ui.screen === 'ranks') renderRanks();
      setTimeout(() => {
        if (ui.lastLiveRowId === payload.id) {
          ui.lastLiveRowId = null;
          if (ui.screen === 'ranks') renderRanks();
        }
      }, 1800);
    },
    (isSub) => {
      ui.lbLive = isSub;
      if (ui.screen === 'ranks') renderRanks();
    }
  );
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    detachLeaderboardLive();
    if (_cloudDirty) flushCloudSaveNow();
  } else if (ui.screen === 'ranks' && !ui.battling) {
    attachLeaderboardLive();
  }
});

function switchScreen(screen) {
  if (screen === 'profile') {
    openProfileModal();
    return;
  }
  ui.screen = screen;
  ui.previewBuild = null;
  ui.fabOpen = false;
  hideDeltaTip();
  if (ui.spinTest) {
    ui.spinTest = false;
    scene.setGarageSpinTest(false);
    sfx.stopSpinHum();
  }
  if (screen !== 'ranks') detachLeaderboardLive();
  if (window.innerWidth <= 860) {
    setMobileDrawer(screen === 'garage' ? 'peek' : 'open');
  }
  if (screen === 'garage' || screen === 'ranks') {
    scene.enterGarageMode();
    scene.setGarageBey(getDisplayedGarageBuild(), state.profile.number);
    if (screen === 'ranks') {
      attachLeaderboardLive();
      refreshOnlineLeaderboard();
    }
  } else if (screen === 'battle') {
    scene.previewStadium(ui.selectedStadium);
  }
  render();
}

// ============================================================================
// MAIN RENDER DISPATCHER
// ============================================================================
function render() {
  syncHeader();
  if (ui.battling) return;

  dom.battleTools.classList.add('hidden');
  dom.bottomCenter.classList.add('hidden');
  dom.bottomLeft.classList.toggle('hidden', ui.screen !== 'garage');
  dom.viewtools.classList.toggle('hidden', ui.screen !== 'garage');

  if (ui.screen === 'garage') renderGarage();
  else if (ui.screen === 'battle') renderBattleSetup();
  else if (ui.screen === 'ranks') renderRanks();
}

// ============================================================================
// GARAGE SCREEN
// ============================================================================
function renderGarage() {
  const build = getDisplayedGarageBuild();
  const isPreviewUnowned = Boolean(ui.previewBuild);
  const tel = evaluateGarageTelemetry(build, ui.selectedStadium);
  const fullName = buildAutoName(build);
  const lang = state.settings.lang;

  // 1. Top-Left Hero Title + 4-Card Live Telemetry + 6-Spec Strip + Advisory
  dom.heading.innerHTML = `
    <div class="stage-title-row">
      <h1 class="hero-title ${fullName.length > 18 ? 'long' : ''}">${fullName}</h1>
      <span class="type-badge ${tel.specs.type}">${tel.specs.type}</span>
      ${tel.specs.spinDir === -1 ? `<span class="type-badge LEFT">${t('left_spin')}</span>` : ''}
      ${isPreviewUnowned ? `<span class="status-chip" style="background:var(--red);color:var(--text)">${t('not_owned')}</span>` : ''}
    </div>
    <p class="stage-subtitle">${tel.specs.blade.desc[lang]}</p>
    <ul class="can">
      <li>
        <span class="lbl">${t('stat_attack')}</span>
        <b>${tel.impactSpeed}<small>${t('unit_attack')}</small></b>
        <span class="meter"><i style="width:${Math.round(tel.bars.impact * 100)}%"></i></span>
      </li>
      <li>
        <span class="lbl">${t('stat_stamina')}</span>
        <b>${tel.soloSpinSec}<small>${t('unit_stamina')}</small></b>
        <span class="meter"><i style="width:${Math.round(tel.bars.stamina * 100)}%"></i></span>
      </li>
      <li>
        <span class="lbl">${t('stat_defense')}</span>
        <b>${tel.koDefense}<small>${t('unit_defense')}</small></b>
        <span class="meter"><i style="width:${Math.round(tel.bars.defense * 100)}%"></i></span>
      </li>
      <li>
        <span class="lbl">${t('stat_burst')}</span>
        <b>${tel.burstLock}<small>${t('unit_burst')}</small></b>
        <span class="meter"><i style="width:${Math.round(tel.bars.burst * 100)}%"></i></span>
      </li>
    </ul>
    <div class="spec-strip">
      <div><span>${t('spec_weight')}</span><strong>${tel.specs.mass} g</strong></div>
      <div><span>${t('spec_height')}</span><strong>${tel.specs.height} mm</strong></div>
      <div><span>${t('spec_rpm')}</span><strong>${tel.specs.launchRpm.toLocaleString()}</strong></div>
      <div><span>${t('spec_tilt')}</span><strong>${tel.specs.launchTilt}°</strong></div>
      <div><span>${t('spec_xdash')}</span><strong>${tel.specs.xDashRate}%</strong></div>
      <div><span>${t('spec_type')}</span><strong>${tel.specs.type}</strong></div>
    </div>
    <div class="advisory ${tel.adviceSeverity === 'warn' ? 'warn' : ''}">
      ${iconSvg(tel.adviceSeverity === 'warn' ? 'alert' : 'check', 16)}
      <span>${t(tel.adviceKey)}</span>
    </div>
  `;

  // 2. Bottom-Left 3-Slot Deck Selector
  dom.bottomLeft.innerHTML = `<div class="slots">${state.slots.map((sl, idx) => {
    if (!sl) {
      return `
        <button class="slot-card locked" type="button" data-unlock-slot="${idx}">
          <div class="slot-top"><span>SLOT ${idx + 1}</span>${iconSvg('lock', 14)}</div>
          <div class="slot-name">${t('slot_unlock')}</div>
          <div class="slot-meta">400 CR</div>
        </button>`;
    }
    const sp = evaluateGarageTelemetry(sl, ui.selectedStadium);
    return `
      <button class="slot-card ${idx === state.activeSlot ? 'on' : ''}" type="button" data-slot="${idx}">
        <div class="slot-top"><span>SLOT ${idx + 1}</span><span class="type-badge ${sp.specs.type}" style="font-size:11px;padding:1px 5px">${sp.specs.type}</span></div>
        <div class="slot-name">${buildAutoName(sl)}</div>
        <div class="slot-meta">${sp.specs.mass} g · ${sp.soloSpinSec}${t('unit_stamina')} · ${sp.impactSpeed} ${t('unit_attack')}</div>
      </button>`;
  }).join('')}</div>`;

  const selectSlot = (idx) => {
    sfx.playClick();
    state.activeSlot = idx;
    ui.previewBuild = null;
    saveState(state);
    scene.setGarageBey(getActiveSlotBuild(), state.profile.number);
    renderGarage();
  };
  const unlockSlot = (idx) => {
    if (state.credits < 400) return;
    sfx.playClick();
    state.credits -= 400;
    state.slots[idx] = createBuildFromKit(idx === 1 ? 'kit_wizard' : 'kit_hells');
    state.activeSlot = idx;
    ui.previewBuild = null;
    saveState(state);
    scene.setGarageBey(getActiveSlotBuild(), state.profile.number);
    render();
  };

  dom.bottomLeft.querySelectorAll('[data-slot]').forEach((btn) => {
    btn.addEventListener('click', () => selectSlot(Number(btn.dataset.slot)));
  });
  dom.bottomLeft.querySelectorAll('[data-unlock-slot]').forEach((btn) => {
    btn.addEventListener('click', () => unlockSlot(Number(btn.dataset.unlockSlot)));
  });

  // 3. Bottom-Right Garage View Tools (Desktop bar / Mobile Speed-Dial FAB)
  dom.viewtools.classList.toggle('fab-open', ui.fabOpen);
  dom.viewtools.innerHTML = `
    <div class="viewtools-items">
      <button class="outline-btn ${ui.exploded ? 'on' : ''}" type="button" id="btn-explode" aria-label="${ui.exploded ? t('close_view') : t('explode_view')}">
        ${iconSvg('layers', 17)}<span>${ui.exploded ? t('close_view') : t('explode_view')}</span>
      </button>
      <button class="outline-btn" type="button" id="btn-paint" aria-label="${t('paint_stickers')}">
        ${iconSvg('palette', 17)}<span>${t('paint_stickers')}</span>
      </button>
      <button class="outline-btn ${ui.spinTest ? 'on' : ''}" type="button" id="btn-spintest" aria-label="${ui.spinTest ? t('stop_spin') : t('spin_test')}">
        ${iconSvg('spin', 17)}<span>${ui.spinTest ? t('stop_spin') : t('spin_test')}</span>
      </button>
      <button class="outline-btn" type="button" id="btn-card" aria-label="${t('share_card')}">
        ${iconSvg('camera', 17)}<span>${t('share_card')}</span>
      </button>
      <div class="cam-group">
        <button type="button" id="cam-out" aria-label="Zoom out">${iconSvg('minus', 16)}</button>
        <button type="button" id="cam-in" aria-label="Zoom in">${iconSvg('plus', 16)}</button>
        <button type="button" id="cam-reset" aria-label="Reset camera">${iconSvg('reset', 16)}</button>
      </div>
    </div>
    <button type="button" class="fab-toggle ${ui.fabOpen ? 'open' : ''}" id="btn-fab-tools" aria-label="${state.settings.lang === 'id' ? 'Alat 3D' : '3D Tools'}" aria-expanded="${ui.fabOpen}">
      ${iconSvg(ui.fabOpen ? 'close' : 'wrench', 20)}
    </button>
  `;
  const fabBtn = document.getElementById('btn-fab-tools');
  if (fabBtn) {
    fabBtn.onclick = () => {
      sfx.playClick();
      ui.fabOpen = !ui.fabOpen;
      dom.viewtools.classList.toggle('fab-open', ui.fabOpen);
      fabBtn.classList.toggle('open', ui.fabOpen);
      fabBtn.setAttribute('aria-expanded', String(ui.fabOpen));
      fabBtn.innerHTML = iconSvg(ui.fabOpen ? 'close' : 'wrench', 20);
    };
  }
  document.getElementById('btn-explode').onclick = () => {
    sfx.playClick();
    ui.exploded = !ui.exploded;
    ui.fabOpen = false;
    scene.setExplode(ui.exploded);
    renderGarage();
  };
  document.getElementById('btn-paint').onclick = () => {
    sfx.playClick();
    ui.fabOpen = false;
    openPaintModal();
  };
  document.getElementById('btn-spintest').onclick = () => {
    ui.spinTest = !ui.spinTest;
    ui.fabOpen = false;
    scene.setGarageSpinTest(ui.spinTest);
    if (ui.spinTest) {
      sfx.playRipcord();
      sfx.updateSpinHum(tel.specs.launchRpm);
    } else {
      sfx.stopSpinHum();
    }
    renderGarage();
  };
  document.getElementById('btn-card').onclick = () => {
    sfx.playClick();
    ui.fabOpen = false;
    openBuildCardModal();
  };
  document.getElementById('cam-out').onclick = () => scene.zoom(0.18);
  document.getElementById('cam-in').onclick = () => scene.zoom(-0.18);
  document.getElementById('cam-reset').onclick = () => { ui.fabOpen = false; scene.resetCamera(false); };

  // 4. Right Panel (#panel)
  const tabs = [
    ['blade', t('tab_blade')],
    ['ratchet', t('tab_ratchet')],
    ['bit', t('tab_bit')],
    ['launch', t('tab_launch')],
    ['tune', t('tab_tune')],
  ];

  let listHtml = '';
  if (ui.garageTab === 'launch') {
    listHtml = renderLaunchTabHtml(build, lang);
  } else {
    const catMap = { blade: BLADES, ratchet: RATCHETS, bit: BITS, tune: TUNING_MODS };
    const fieldMap = { blade: 'blade', ratchet: 'ratchet', bit: 'bit', tune: 'mod' };
    const ownCatMap = { blade: 'blade', ratchet: 'ratchet', bit: 'bit', tune: 'mod' };
    const items = catMap[ui.garageTab];
    const field = fieldMap[ui.garageTab];
    const ownCat = ownCatMap[ui.garageTab];

    listHtml = items
      .filter((item) => ui.ownedFilter === 'all' || isPartOwned(state, ownCat, item.id))
      .map((item) => {
        const owned = isPartOwned(state, ownCat, item.id);
        const isActive = build[field] === item.id;
        const canAfford = state.credits >= item.price;
        const metaRight = isActive && owned
          ? `<span class="status-chip fitted">${t('fitted')}</span>`
          : owned
            ? `<span class="status-chip">${t('owned')}</span>`
            : `<span class="price-tag">${item.price} CR</span>
               <button class="buy-inline-btn" type="button" data-buy="${ownCat}:${field}:${item.id}" ${canAfford ? '' : 'disabled'}>${t('buy_and_fit')}</button>`;
        const extraTag = (item.code ? `<span class="status-chip" style="font-size:10px;padding:1px 5px">${item.code}</span> ` : '') +
          (item.type ? `<span class="type-badge ${item.type}" style="font-size:11px;padding:1px 5px">${item.type}</span>` : '') +
          (item.spinDir === -1 ? ` <span class="type-badge LEFT" style="font-size:10px;padding:1px 5px">L-SPIN</span>` : '');
        const specHint = ui.garageTab === 'blade'
          ? `${item.mass}g`
          : ui.garageTab === 'ratchet'
            ? `${item.height}mm · ${item.mass}g`
            : ui.garageTab === 'bit'
              ? `${item.gearTeeth}T · ${item.mass}g`
              : `${item.massDelta >= 0 ? '+' : ''}${item.massDelta}g`;
        const thumbHtml = (ownCat === 'blade' || ownCat === 'ratchet' || ownCat === 'bit')
          ? partSilhouetteSvg(ownCat, item)
          : '';
        return `
          <div class="part-row ${isActive ? 'on' : ''}" role="button" tabindex="0"
               data-select-part="${ownCat}:${field}:${item.id}">
            ${thumbHtml}
            <div class="part-main">
              <div class="part-title">${item.name} ${extraTag} <span style="font-size:12px;color:var(--soft);font-weight:600">${specHint}</span></div>
              <div class="part-desc">${item.desc[lang]}</div>
            </div>
            <div class="part-right">${metaRight}</div>
          </div>`;
      })
      .join('');
  }

  const mobileSlotsHtml = `
    <div class="mobile-slots" aria-label="Garage Slots">
      ${state.slots.map((sl, idx) => sl
        ? `<button type="button" class="m-slot-pill ${idx === state.activeSlot ? 'on' : ''}" data-mslot="${idx}"><strong>S${idx + 1}</strong><span>${byId(BLADES, sl.blade).name.split(' ')[0]}</span></button>`
        : `<button type="button" class="m-slot-pill locked" data-munlock="${idx}" ${state.credits < 400 ? 'disabled' : ''}>${iconSvg('lock', 12)}<span>S${idx + 1} · 400</span></button>`
      ).join('')}
    </div>`;

  dom.panel.innerHTML = `
    ${drawerHandleHtml()}
    <div class="panel-head">
      <h2>${t('nav_garage')}</h2>
      <div class="panel-head-actions">
        <div class="seg-toggle">
          <button type="button" data-filter="all" class="${ui.ownedFilter === 'all' ? 'on' : ''}">ALL</button>
          <button type="button" data-filter="owned" class="${ui.ownedFilter === 'owned' ? 'on' : ''}">${t('owned').toUpperCase()}</button>
        </div>
        <button type="button" class="mobile-quick-cta" id="btn-go-battle-top">${iconSvg('swords', 14)}<span>${lang === 'id' ? 'TANDING' : 'BATTLE'}</span></button>
      </div>
    </div>
    ${mobileSlotsHtml}
    <div class="cat-tabs">
      ${tabs.map(([id, lbl]) => `<button type="button" data-gtab="${id}" class="${ui.garageTab === id ? 'on' : ''}">${lbl}</button>`).join('')}
    </div>
    <div class="panel-scroll">${listHtml}</div>
    <div class="panel-foot">
      <div class="foot-secondary tri">
        <button class="sub-btn" type="button" id="btn-quickbuild">${iconSvg('bolt', 15)}<span>${t('quick_build')}</span></button>
        <button class="sub-btn" type="button" id="btn-random">${iconSvg('shuffle', 15)}<span>${t('random_combo')}</span></button>
        <button class="sub-btn" type="button" id="btn-setups">${iconSvg('save', 15)}<span>${t('my_setups')}</span></button>
      </div>
      <button class="cta" type="button" id="btn-go-battle">
        <span>${t('go_battle')}</span>
        ${iconSvg('chevronRight', 24)}
      </button>
    </div>
    ${creditBarHtml()}
  `;

  dom.panel.querySelectorAll('[data-mslot]').forEach((b) => {
    b.onclick = () => selectSlot(Number(b.dataset.mslot));
  });
  dom.panel.querySelectorAll('[data-munlock]').forEach((b) => {
    b.onclick = () => unlockSlot(Number(b.dataset.munlock));
  });
  const topBattleBtn = document.getElementById('btn-go-battle-top');
  if (topBattleBtn) topBattleBtn.onclick = () => { sfx.playClick(); switchScreen('battle'); };
  bindGaragePanelEvents();
  bindMobileDrawer();
}

function renderLaunchTabHtml(build, lang) {
  const launchersHtml = LAUNCHERS.map((ln) => {
    const owned = isPartOwned(state, 'launcher', ln.id);
    const active = build.launcher === ln.id;
    const canAfford = state.credits >= ln.price;
    return `
      <div class="part-row ${active ? 'on' : ''}" role="button" tabindex="0" data-select-part="launcher:launcher:${ln.id}">
        <div class="part-main">
          <div class="part-title">${ln.name} <span style="font-size:12px;color:var(--soft)">${ln.baseRpm} RPM</span></div>
          <div class="part-desc">${ln.desc[lang]}</div>
        </div>
        <div class="part-right">
          ${active && owned ? `<span class="status-chip fitted">${t('fitted')}</span>` : owned ? `<span class="status-chip">${t('owned')}</span>` : `<span class="price-tag">${ln.price} CR</span><button class="buy-inline-btn" type="button" data-buy="launcher:launcher:${ln.id}" ${canAfford ? '' : 'disabled'}>${t('buy_and_fit')}</button>`}
        </div>
      </div>`;
  }).join('');

  return `
    ${launchersHtml}
    <div class="panel-section">
      <div class="section-label"><span>LAUNCH POWER</span><span>70% — 100%</span></div>
      <div class="range-row">
        <input type="range" id="inp-power" min="70" max="100" step="1" value="${build.launchPower}" />
        <span class="range-val" id="val-power">${build.launchPower}%</span>
      </div>
    </div>
    <div class="panel-section">
      <div class="section-label"><span>BANKING TILT ANGLE</span><span>0° Flat — 25° Steep</span></div>
      <div class="range-row">
        <input type="range" id="inp-tilt" min="0" max="25" step="1" value="${build.launchTilt}" />
        <span class="range-val" id="val-tilt">${build.launchTilt}°</span>
      </div>
    </div>
    <div class="panel-section">
      <div class="section-label"><span>${t('aim_pad_title')}</span><span>${build.launchPos.toUpperCase()}</span></div>
      ${renderAimPadHtml(build)}
    </div>
    <div class="panel-section">
      <div class="section-label"><span>DROP POSITION</span><span>Arena Entry</span></div>
      <div class="choice-grid">
        ${['inner', 'mid', 'outer'].map((pos) => `<button type="button" class="choice-btn ${build.launchPos === pos ? 'on' : ''}" data-launchpos="${pos}">${pos.toUpperCase()}</button>`).join('')}
      </div>
    </div>
  `;
}

function renderAimPadHtml(build) {
  const ang = Number.isFinite(build.launchAngle) ? build.launchAngle : Math.PI * 0.85;
  const normR = build.launchPos === 'inner' ? 0.28 : build.launchPos === 'outer' ? 0.78 : 0.52;
  const cx = 64 + Math.cos(ang) * normR * 48;
  const cy = 64 + Math.sin(ang) * normR * 48;
  const deg = Math.round((((ang * 180) / Math.PI) + 360) % 360);
  return `
    <div class="aim-pad-wrap">
      <svg class="aim-pad-svg" id="stadium-aim-pad" viewBox="0 0 128 128" role="application" aria-label="Stadium drop target">
        <circle cx="64" cy="64" r="56" fill="#0f1523" stroke="#2c3954" stroke-width="2"/>
        <circle cx="64" cy="64" r="46" fill="none" stroke="#1e2a42" stroke-dasharray="3 3"/>
        <circle cx="64" cy="64" r="24" fill="none" stroke="#1e2a42"/>
        <path d="M 18 42 A 50 50 0 0 1 110 42" fill="none" stroke="#ffd21a" stroke-width="3.5" stroke-dasharray="4 3" opacity="0.88"/>
        <circle cx="22" cy="96" r="7" fill="#ff4a3d" fill-opacity="0.35" stroke="#ff4a3d" stroke-width="1.2"/>
        <circle cx="106" cy="96" r="7" fill="#ff4a3d" fill-opacity="0.35" stroke="#ff4a3d" stroke-width="1.2"/>
        <circle cx="64" cy="116" r="8" fill="#ff4a3d" fill-opacity="0.55" stroke="#ff4a3d" stroke-width="1.5"/>
        <line x1="64" y1="64" x2="${cx.toFixed(1)}" y2="${cy.toFixed(1)}" stroke="#38bdf8" stroke-width="1.2" stroke-dasharray="2 2"/>
        <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="7" fill="#38bdf8" fill-opacity="0.28" stroke="#38bdf8" stroke-width="2"/>
        <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="2.6" fill="#ffd21a"/>
      </svg>
      <div class="aim-pad-meta">
        <strong>${build.launchPos.toUpperCase()} · ${deg}°</strong>
        <span>${state.settings.lang === 'id' ? 'Klik/geser titik jatuh di mangkuk. Garis kuning = Xtreme Rail, titik merah = Zona KO.' : 'Click/drag drop point in bowl. Yellow arc = Xtreme Rail, red circles = KO pockets.'}</span>
      </div>
    </div>`;
}

function bindAimPad(build, onUpdate) {
  const svg = document.getElementById('stadium-aim-pad');
  if (!svg) return;
  let dragging = false;
  const applyPt = (ev) => {
    const rect = svg.getBoundingClientRect();
    const dx = ((ev.clientX - rect.left) / rect.width) * 128 - 64;
    const dy = ((ev.clientY - rect.top) / rect.height) * 128 - 64;
    const r = Math.min(48, Math.hypot(dx, dy)) / 48;
    build.launchAngle = Math.atan2(dy, dx);
    build.launchPos = r < 0.38 ? 'inner' : r > 0.66 ? 'outer' : 'mid';
    onUpdate();
  };
  svg.onpointerdown = (ev) => {
    dragging = true;
    svg.setPointerCapture?.(ev.pointerId);
    applyPt(ev);
  };
  svg.onpointermove = (ev) => {
    if (dragging) applyPt(ev);
  };
  svg.onpointerup = () => { dragging = false; };
  svg.onpointercancel = () => { dragging = false; };
}

function bindGaragePanelEvents() {
  dom.panel.querySelectorAll('[data-filter]').forEach((b) => {
    b.onclick = () => {
      ui.ownedFilter = b.dataset.filter;
      renderGarage();
    };
  });

  dom.panel.querySelectorAll('[data-gtab]').forEach((b) => {
    b.onclick = () => {
      sfx.playClick();
      ui.garageTab = b.dataset.gtab;
      ui.previewBuild = null;
      scene.setGarageBey(getActiveSlotBuild(), state.profile.number);
      // Tilt camera slightly lower when inspecting Bits!
      if (ui.garageTab === 'bit') scene.resetCamera(true);
      else scene.resetCamera(false);
      renderGarage();
    };
  });

  // Part select & hover comparison
  dom.panel.querySelectorAll('[data-select-part]').forEach((row) => {
    const [ownCat, field, id] = row.dataset.selectPart.split(':');

    const selectAction = () => {
      sfx.playClick();
      const slotBuild = getActiveSlotBuild();
      if (isPartOwned(state, ownCat, id)) {
        slotBuild[field] = id;
        // Update default blade/ratchet/bit colors nicely if user hasn't heavily customized or on blade change
        if (field === 'blade') {
          const bl = byId(BLADES, id);
          slotBuild.paint = { ...slotBuild.paint, metal: bl.defaultPaint.metal, accent: bl.defaultPaint.accent, core: bl.defaultPaint.core };
        } else if (field === 'ratchet') {
          slotBuild.paint = { ...slotBuild.paint, ratchet: byId(RATCHETS, id).color };
        } else if (field === 'bit') {
          slotBuild.paint = { ...slotBuild.paint, bit: byId(BITS, id).color };
        }
        slotBuild.name = buildAutoName(slotBuild);
        ui.previewBuild = null;
        saveState(state);
      } else {
        // Preview unowned part directly on the 3D Beyblade with its authentic default colorway!
        const nextPaint = { ...slotBuild.paint };
        if (field === 'blade') {
          const bl = byId(BLADES, id);
          nextPaint.metal = bl.defaultPaint.metal;
          nextPaint.accent = bl.defaultPaint.accent;
          nextPaint.core = bl.defaultPaint.core;
        } else if (field === 'ratchet') {
          nextPaint.ratchet = byId(RATCHETS, id).color;
        } else if (field === 'bit') {
          nextPaint.bit = byId(BITS, id).color;
        }
        ui.previewBuild = { ...slotBuild, [field]: id, paint: nextPaint };
      }
      scene.setGarageBey(getDisplayedGarageBuild(), state.profile.number);
      hideDeltaTip();
      renderGarage();
    };

    row.addEventListener('click', (e) => {
      if (e.target.closest('[data-buy]')) return;
      selectAction();
    });
    row.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        selectAction();
      }
    });
    row.addEventListener('mouseenter', (e) => showDeltaTip(e, field, id));
    row.addEventListener('mousemove', (e) => moveDeltaTip(e));
    row.addEventListener('mouseleave', () => hideDeltaTip());
  });

  // Buy & Fit inline button
  dom.panel.querySelectorAll('[data-buy]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const [ownCat, field, id] = btn.dataset.buy.split(':');
      const catalog = { blade: BLADES, ratchet: RATCHETS, bit: BITS, launcher: LAUNCHERS, mod: TUNING_MODS }[ownCat];
      const item = byId(catalog, id);
      if (!item || state.credits < item.price) return;
      sfx.playKO(false);
      state.credits -= item.price;
      if (!state.owned[ownCat].includes(id)) state.owned[ownCat].push(id);
      const slotBuild = getActiveSlotBuild();
      slotBuild[field] = id;
      if (field === 'blade') {
        slotBuild.paint = { ...slotBuild.paint, metal: item.defaultPaint.metal, accent: item.defaultPaint.accent, core: item.defaultPaint.core };
      }
      slotBuild.name = buildAutoName(slotBuild);
      ui.previewBuild = null;
      saveState(state);
      scene.setGarageBey(slotBuild, state.profile.number);
      hideDeltaTip();
      render();
    });
  });

  // Launch sliders
  const inpPower = document.getElementById('inp-power');
  if (inpPower) {
    inpPower.oninput = () => {
      const b = getActiveSlotBuild();
      b.launchPower = Number(inpPower.value);
      document.getElementById('val-power').textContent = `${b.launchPower}%`;
      saveState(state);
      renderGarageTelemetryOnly();
    };
  }
  const inpTilt = document.getElementById('inp-tilt');
  if (inpTilt) {
    inpTilt.oninput = () => {
      const b = getActiveSlotBuild();
      b.launchTilt = Number(inpTilt.value);
      document.getElementById('val-tilt').textContent = `${b.launchTilt}°`;
      saveState(state);
      renderGarageTelemetryOnly();
    };
  }
  dom.panel.querySelectorAll('[data-launchpos]').forEach((btn) => {
    btn.onclick = () => {
      sfx.playClick();
      getActiveSlotBuild().launchPos = btn.dataset.launchpos;
      saveState(state);
      renderGarage();
    };
  });
  bindAimPad(getActiveSlotBuild(), () => {
    saveState(state);
    renderGarage();
  });

  document.getElementById('btn-quickbuild').onclick = () => openQuickBuildModal();
  document.getElementById('btn-random').onclick = () => randomizeOwnedCombo();
  document.getElementById('btn-setups').onclick = () => openMySetupsModal();
  document.getElementById('btn-go-battle').onclick = () => {
    sfx.playClick();
    switchScreen('battle');
  };
}

function renderGarageTelemetryOnly() {
  // Fast update of top-left cards without rebuilding sliders during drag
  const build = getDisplayedGarageBuild();
  const tel = evaluateGarageTelemetry(build, ui.selectedStadium);
  const items = dom.heading.querySelectorAll('.can b');
  if (items.length === 4) {
    items[0].innerHTML = `${tel.impactSpeed}<small>${t('unit_attack')}</small>`;
    items[1].innerHTML = `${tel.soloSpinSec}<small>${t('unit_stamina')}</small>`;
    items[2].innerHTML = `${tel.koDefense}<small>${t('unit_defense')}</small>`;
    items[3].innerHTML = `${tel.burstLock}<small>${t('unit_burst')}</small>`;
  }
  const strongs = dom.heading.querySelectorAll('.spec-strip strong');
  if (strongs.length >= 4) {
    strongs[2].textContent = tel.specs.launchRpm.toLocaleString();
    strongs[3].textContent = `${tel.specs.launchTilt}°`;
  }
}

// Hover stat delta tooltip
function showDeltaTip(e, field, id) {
  if (window.matchMedia?.('(hover: none)').matches) return;
  const cur = getActiveSlotBuild();
  if (cur[field] === id) return;
  const curTel = evaluateGarageTelemetry(cur, ui.selectedStadium);
  const nextTel = evaluateGarageTelemetry({ ...cur, [field]: id }, ui.selectedStadium);

  const fmt = (diff, unit) => {
    const rounded = Math.round(diff * 10) / 10;
    if (rounded === 0) return `<span class="delta-flat">0 ${unit}</span>`;
    const cls = rounded > 0 ? 'delta-pos' : 'delta-neg';
    return `<span class="${cls}">${rounded > 0 ? '+' : ''}${rounded} ${unit}</span>`;
  };

  dom.deltaTip.innerHTML = `
    <h4>${t('compared_now')}</h4>
    <div class="delta-line"><span>${t('stat_attack')}</span>${fmt(nextTel.impactSpeed - curTel.impactSpeed, t('unit_attack'))}</div>
    <div class="delta-line"><span>${t('stat_stamina')}</span>${fmt(nextTel.soloSpinSec - curTel.soloSpinSec, t('unit_stamina'))}</div>
    <div class="delta-line"><span>${t('stat_defense')}</span>${fmt(nextTel.koDefense - curTel.koDefense, t('unit_defense'))}</div>
    <div class="delta-line"><span>${t('stat_burst')}</span>${fmt(nextTel.burstLock - curTel.burstLock, t('unit_burst'))}</div>
    <div class="delta-line"><span>${t('spec_weight')}</span>${fmt(nextTel.specs.mass - curTel.specs.mass, 'g')}</div>
  `;
  dom.deltaTip.classList.remove('hidden');
  moveDeltaTip(e);
}

function moveDeltaTip(e) {
  const panelRect = dom.panel.getBoundingClientRect();
  const x = Math.max(16, panelRect.left - 262);
  const y = Math.min(window.innerHeight - 175, Math.max(84, e.clientY - 40));
  dom.deltaTip.style.left = `${x}px`;
  dom.deltaTip.style.top = `${y}px`;
}

function hideDeltaTip() {
  dom.deltaTip.classList.add('hidden');
}

// ============================================================================
// BATTLE SETUP SCREEN
// ============================================================================
function renderBattleSetup() {
  const lang = state.settings.lang;
  const st = byId(STADIUMS, ui.selectedStadium);
  const playerBuild = getBuildForBattle();

  // Stage Top-Left Stadium Overview
  dom.heading.innerHTML = `
    <div class="stage-title-row">
      <h1 class="hero-title long">${st.name}</h1>
      <span class="type-badge STAMINA">${Math.round(st.bowlRadius * 200)} CM</span>
    </div>
    <p class="stage-subtitle">${st.desc[lang]}</p>
    <div class="spec-strip">
      <div><span>YOUR BEY</span><strong>${buildAutoName(playerBuild)}</strong></div>
      <div><span>OVER ZONE</span><strong>+2 PTS</strong></div>
      <div><span>BURST</span><strong>+2 PTS</strong></div>
      <div><span>XTREME ZONE</span><strong>+3 PTS</strong></div>
    </div>
  `;

  const bTabs = [
    ['practice', t('bt_practice')],
    ['duel', t('bt_duel')],
    ['deck3v3', t('bt_deck3v3')],
    ['cups', t('bt_cups')],
    ['local2p', t('bt_local2p')],
    ['weekly', t('bt_weekly')],
  ];

  let bodyHtml = '';
  let ctaLabel = t('start_battle');
  let ctaDisabled = false;

  if (ui.battleTab === 'practice') {
    if (ui.selectedFormat === 'solo') ctaLabel = t('start_solo');
    bodyHtml = `
      <div class="panel-section">
        <div class="section-label"><span>${t('match_format')}</span></div>
        <div class="choice-grid">
          <button type="button" class="choice-btn ${ui.selectedFormat === 'first4' ? 'on' : ''}" data-fmt="first4">${t('fmt_first4')}</button>
          <button type="button" class="choice-btn ${ui.selectedFormat === 'single' ? 'on' : ''}" data-fmt="single">${t('fmt_single')}</button>
          <button type="button" class="choice-btn ${ui.selectedFormat === 'solo' ? 'on' : ''}" data-fmt="solo">${t('fmt_solo')}</button>
        </div>
      </div>
      <div class="panel-section">
        <div class="section-label"><span>LAUNCH MECHANIC</span></div>
        <div class="foot-secondary">
          <button type="button" class="choice-btn ${state.settings.ripcordMode ? 'on' : ''}" data-rip="1">${t('ripcord_mode')}</button>
          <button type="button" class="choice-btn ${!state.settings.ripcordMode ? 'on' : ''}" data-rip="0">${t('quick_launch')}</button>
        </div>
      </div>
      <div class="panel-section">
        <div class="section-label"><span>${t('aim_pad_title')}</span><span>${playerBuild.launchPos.toUpperCase()}</span></div>
        ${renderAimPadHtml(playerBuild)}
      </div>
      <div class="panel-section">
        <div class="section-label"><span>${t('stadium')}</span></div>
        <div class="card-list" style="padding:0">
          ${STADIUMS.map((s) => `
            <button type="button" class="info-card clickable ${s.id === ui.selectedStadium ? 'on' : ''}" data-stad="${s.id}">
              <div class="info-card-head"><strong>${s.name}</strong><span class="status-chip">${Math.round(s.bowlRadius * 200)} cm</span></div>
              <p>${s.desc[lang]}</p>
            </button>`).join('')}
        </div>
      </div>
      ${ui.selectedFormat !== 'solo' ? `
        <div class="panel-section">
          <div class="section-label"><span>${t('opponent')}</span></div>
          <div class="card-list" style="padding:0">
            ${RIVALS.slice(0, 4).map((r) => {
              const h = state.h2h[r.id] || { wins: 0, losses: 0 };
              return `
              <button type="button" class="info-card clickable ${r.id === ui.selectedRival ? 'on' : ''}" data-rival="${r.id}">
                <div class="info-card-head"><strong>#${r.number} ${r.name}</strong><span class="status-chip">${t('h2h_label')} ${h.wins}–${h.losses}</span></div>
                <p>${buildAutoName(r.build)} — ${r.bio[lang]}</p>
              </button>`;
            }).join('')}
          </div>
        </div>` : ''}
    `;
  } else if (ui.battleTab === 'deck3v3') {
    ctaLabel = t('start_deck');
    const deckBeys = getPlayerDeckBuilds();
    const ordered = ui.deckOrder.map((i) => deckBeys[i]);
    const hasDup = hasDuplicatePartsInDeck(ordered);
    bodyHtml = `
      <div class="panel-section">
        <div class="section-label"><span>3-ON-3 OFFICIAL DECK</span><span>FIRST TO 4 PTS</span></div>
        <div class="advisory ${hasDup ? 'warn' : ''}" style="margin-top:0;margin-bottom:10px">
          ${iconSvg(hasDup ? 'alert' : 'check', 15)}
          <span>${hasDup ? t('deck_rule_dup') : t('deck_rule_ok')}</span>
        </div>
        <div style="display:flex;flex-direction:column;gap:8px">
          ${ordered.map((bey, pos) => `
            <div class="deck-card ${pos === 0 ? 'active' : ''}">
              <span class="deck-idx">#${pos + 1}</span>
              ${partSilhouetteSvg('blade', byId(BLADES, bey.blade))}
              <div style="flex:1;min-width:0">
                <div style="font-weight:700;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${buildAutoName(bey)}</div>
                <div style="font-size:11px;color:var(--soft)">${bey._rental ? (lang === 'id' ? 'Slot Rental Starter (Buka Slot di Garage untuk custom)' : 'Starter Rental Slot (Unlock Garage slot to customize)') : `${byId(BLADES, bey.blade).type} · ${bey.launchPos.toUpperCase()}`}</div>
              </div>
              <div style="display:flex;gap:4px">
                <button type="button" class="deck-order-btn" data-dswap="${pos}:${Math.max(0, pos - 1)}" ${pos === 0 ? 'disabled' : ''} aria-label="Move up">↑</button>
                <button type="button" class="deck-order-btn" data-dswap="${pos}:${Math.min(2, pos + 1)}" ${pos === 2 ? 'disabled' : ''} aria-label="Move down">↓</button>
              </div>
            </div>`).join('')}
        </div>
      </div>
      <div class="panel-section">
        <div class="section-label"><span>${t('opponent')} (3-BEY DECK)</span></div>
        <div class="card-list" style="padding:0">
          ${RIVALS.map((r) => {
            const rDeck = RIVAL_DECKS[r.id] || [r.build, r.build, r.build];
            const h = state.h2h[r.id] || { wins: 0, losses: 0 };
            return `
              <button type="button" class="info-card clickable ${r.id === ui.selectedRival ? 'on' : ''}" data-rival="${r.id}">
                <div class="info-card-head"><strong>#${r.number} ${r.name}</strong><span class="status-chip">${t('h2h_label')} ${h.wins}–${h.losses}</span></div>
                <p style="color:var(--yellow);font-weight:600">${rDeck.map((db) => buildAutoName(db)).join(' · ')}</p>
              </button>`;
          }).join('')}
        </div>
      </div>
    `;
  } else if (ui.battleTab === 'cups') {
    ctaLabel = t('start_cup');
    const chosenCup = byId(CUPS, ui.activeCupId || CUPS[0].id);
    ui.activeCupId = chosenCup.id;
    const bracketStages = ['QF', 'SF', 'FINAL'];
    const bracketRivals = (chosenCup.bracket || [chosenCup.rival]).map((rid) => byId(RIVALS, rid));
    bodyHtml = `
      <div class="panel-section">
        <div class="section-label"><span>${chosenCup.name} · BRACKET 3 BABAK</span><span>+${chosenCup.reward} CR</span></div>
        <div class="bracket-strip">
          ${bracketRivals.map((rv, i) => `
            <div class="bracket-node ${i === 2 ? 'boss' : ''}">
              <small>${bracketStages[i] || `S${i + 1}`}</small>
              <strong>#${rv.number} ${rv.name}</strong>
              <span>${buildAutoName(rv.build)}</span>
            </div>`).join('')}
        </div>
      </div>
      <div class="card-list">
        ${CUPS.map((cup, idx) => {
          const won = state.cupsWon.includes(cup.id);
          const unlocked = idx === 0 || state.cupsWon.includes(CUPS[idx - 1].id);
          const rv = byId(RIVALS, cup.rival);
          const stObj = byId(STADIUMS, cup.stadium);
          return `
            <button type="button" class="info-card clickable ${cup.id === ui.activeCupId ? 'on' : ''}" data-cup="${cup.id}" ${unlocked ? '' : 'disabled style="opacity:0.5;cursor:not-allowed"'}>
              <div class="info-card-head">
                <strong>${cup.name}</strong>
                ${won ? `<span class="status-chip good">CLEARED</span>` : `<span class="price-tag">+${cup.reward} CR</span>`}
              </div>
              <p>${cup.subtitle[lang]}</p>
              <p style="color:var(--text);font-weight:600">${stObj.name} · Final: #${rv.number} ${rv.name} (${buildAutoName(rv.build)})</p>
            </button>`;
        }).join('')}
      </div>
    `;
  } else if (ui.battleTab === 'local2p') {
    ctaLabel = t('start_2p');
    const p2Kit = QUICK_BUILDS[ui.p2QuickIdx] || QUICK_BUILDS[0];
    bodyHtml = `
      <div class="panel-section">
        <div class="section-label"><span>2P LOCAL HOTSEAT</span><span>SPACE vs ENTER</span></div>
        <div class="advisory" style="margin-top:0">
          ${iconSvg('swords', 15)}
          <span>${lang === 'id' ? 'Pemain 1 tekan <strong>SPACE</strong>, Pemain 2 tekan <strong>ENTER</strong> saat jarum Ripcord di zona emas!' : 'Player 1 presses <strong>SPACE</strong>, Player 2 presses <strong>ENTER</strong> in the gold Ripcord zone!'}</span>
        </div>
      </div>
      <div class="panel-section">
        <div class="section-label"><span>PLAYER 1 (#${state.profile.number} · SPACE)</span></div>
        <div class="info-card" style="border-color:var(--yellow)">
          <div class="info-card-head"><strong>${buildAutoName(playerBuild)}</strong><span class="status-chip fitted">${playerBuild.launchPos.toUpperCase()}</span></div>
        </div>
      </div>
      <div class="panel-section">
        <div class="section-label"><span>PLAYER 2 (#02 · ENTER)</span></div>
        <select class="input-field" id="p2-quick-sel">
          ${QUICK_BUILDS.map((q, idx) => `<option value="${idx}" ${idx === ui.p2QuickIdx ? 'selected' : ''}>${q.name} (${buildAutoName(q.build)})</option>`).join('')}
        </select>
        <div class="choice-grid" style="margin-top:8px">
          ${['inner', 'mid', 'outer'].map((pos) => `<button type="button" class="choice-btn ${ui.p2LaunchPos === pos ? 'on' : ''}" data-p2pos="${pos}">P2 ${pos.toUpperCase()}</button>`).join('')}
        </div>
        <p style="margin:6px 0 0;font-size:12px;color:var(--soft)">${byId(BLADES, p2Kit.build.blade).desc[lang]}</p>
      </div>
      <div class="panel-section">
        <div class="section-label"><span>${t('stadium')}</span></div>
        <div class="card-list" style="padding:0">
          ${STADIUMS.slice(0, 4).map((s) => `
            <button type="button" class="info-card clickable ${s.id === ui.selectedStadium ? 'on' : ''}" data-stad="${s.id}">
              <div class="info-card-head"><strong>${s.name}</strong><span class="status-chip">${Math.round(s.bowlRadius * 200)} cm</span></div>
            </button>`).join('')}
        </div>
      </div>
    `;
  } else if (ui.battleTab === 'duel') {
    const creds = getOnlineCreds();
    const eloTier = getEloTier(creds.elo);
    const pvpConnected = Boolean(ui.pvpSession && ui.pvpRoomCode);
    const pvpHasPeer = Boolean(ui.pvpPeer);
    bodyHtml = `
      <div class="panel-section">
        <div class="section-label">
          <span>RANKED ONLINE (GLOBAL ELO)</span>
          <span style="color:${eloTier.color}">${creds.elo} ELO · ${eloTier.name}</span>
        </div>
        <div class="pvp-room-box">
          <div style="font-size:12px;color:var(--soft)">
            ${lang === 'id'
              ? 'Tanding melawan build pemain sungguhan dari server global. Menang/kalah langsung mengupdate ELO & peringkat di tab RANKS.'
              : 'Battle real players\' uploaded builds from the global server. Wins and losses update your live ELO on RANKS.'}
          </div>
          <button type="button" class="cta" style="min-height:46px;font-size:19px" id="btn-find-ranked" ${isOnlineConfigured() ? '' : 'disabled'}>
            <span>${ui.onlineStatus === 'matching' ? 'MENCARI LAWAN...' : (lang === 'id' ? 'CARI LAWAN RANKED (ELO)' : 'FIND RANKED MATCH (ELO)')}</span>
            ${iconSvg('trophy', 19)}
          </button>
        </div>
      </div>

      <div class="panel-section">
        <div class="section-label"><span>LIVE PvP ROOM (REALTIME ONLINE)</span><span>SUPABASE</span></div>
        <div class="pvp-room-box">
          ${!pvpConnected ? `
            <div style="display:flex;gap:6px">
              <button type="button" class="sub-btn" style="flex:1;height:40px" id="btn-pvp-host">${iconSvg('plus', 15)}<span>${lang === 'id' ? 'BUAT ROOM' : 'CREATE ROOM'}</span></button>
              <input class="input-field" id="inp-pvp-code" placeholder="KODE 6 HURUF" style="width:130px;text-transform:uppercase;padding:0 10px;height:40px" maxlength="8" />
              <button type="button" class="buy-inline-btn" style="height:40px;padding:0 12px" id="btn-pvp-join">${lang === 'id' ? 'GABUNG' : 'JOIN'}</button>
            </div>
          ` : `
            <div style="display:flex;justify-content:space-between;align-items:center">
              <div>
                <div style="font-size:11px;color:var(--soft)">ROOM CODE (${ui.pvpIsHost ? 'HOST' : 'GUEST'})</div>
                <div class="pvp-code-badge">${ui.pvpRoomCode}</div>
              </div>
              <div style="display:flex;gap:6px">
                <button type="button" class="sub-btn" style="height:34px;padding:0 10px" id="btn-pvp-copy">${iconSvg('share', 14)}<span>LINK</span></button>
                <button type="button" class="sub-btn" style="height:34px;padding:0 10px;color:var(--red)" id="btn-pvp-leave">${lang === 'id' ? 'KELUAR' : 'LEAVE'}</button>
              </div>
            </div>
            <div class="advisory ${pvpHasPeer ? '' : 'warn'}" style="margin:0">
              ${iconSvg(pvpHasPeer ? 'check' : 'spin', 15)}
              <span>${pvpHasPeer
                ? `TERHUBUNG: <strong>#${esc(ui.pvpPeer.number)} ${esc(ui.pvpPeer.name)}</strong> (${ui.pvpPeer.elo} ELO · ${esc(ui.pvpPeer.combo)})`
                : (lang === 'id' ? 'Menunggu lawan bergabung dengan kode room atau link...' : 'Waiting for opponent to join with room code or link...')}</span>
            </div>
            ${pvpHasPeer ? `
              <button type="button" class="cta" style="min-height:44px;font-size:18px" id="btn-pvp-start">
                <span>${ui.pvpIsHost ? (lang === 'id' ? 'MULAI LIVE PvP ONLINE' : 'START LIVE ONLINE PvP') : (lang === 'id' ? 'SIAP — TUNGGU HOST MULAI' : 'READY — WAITING FOR HOST')}</span>
                ${iconSvg('swords', 19)}
              </button>` : ''}
          `}
          ${ui.onlineStatus && ui.onlineStatus !== 'matching' ? `<div style="font-size:12px;color:var(--yellow)">${ui.onlineStatus}</div>` : ''}
        </div>
      </div>

      <div class="panel-section">
        <div class="section-label"><span>${t('duel_code')}</span><span>ASYNC SHARE</span></div>
        <div class="foot-secondary">
          <button type="button" class="sub-btn" id="btn-copy-code">${iconSvg('share', 15)}<span>${t('copy_code')}</span></button>
          <button type="button" class="sub-btn" id="btn-import-code">${iconSvg('swords', 15)}<span>${t('import_code')}</span></button>
        </div>
        ${ui.customFriendRival ? `<div class="advisory" style="margin-top:10px">${iconSvg('check', 15)}<span>Friend Rival Active: <strong>#${esc(ui.customFriendRival.number)} ${esc(ui.customFriendRival.name)}</strong> (${esc(buildAutoName(ui.customFriendRival.build))})</span></div>` : ''}
      </div>
      <div class="card-list">
        ${RIVALS.map((r) => {
          const beaten = state.rivalsBeaten.includes(r.id);
          const h = state.h2h[r.id] || { wins: 0, losses: 0 };
          return `
            <button type="button" class="info-card clickable ${!ui.customFriendRival && r.id === ui.selectedRival ? 'on' : ''}" data-rival="${r.id}">
              <div class="info-card-head">
                <strong>#${r.number} ${r.name}</strong>
                <div style="display:flex;gap:6px;align-items:center">
                  <span class="status-chip">${t('h2h_label')} ${h.wins}–${h.losses}</span>
                  <span class="status-chip ${beaten ? 'good' : ''}">${beaten ? 'BEATEN' : `+${r.reward} CR`}</span>
                </div>
              </div>
              <p style="color:var(--yellow);font-weight:600">${buildAutoName(r.build)} · ${r.rank}</p>
              <p>${r.bio[lang]}</p>
            </button>`;
        }).join('')}
      </div>
    `;
  } else if (ui.battleTab === 'weekly') {
    if (!ui.weeklyBuild) ui.weeklyBuild = { ...getActiveSlotBuild() };
    const cost = getPartCost(ui.weeklyBuild);
    const overBudget = cost > WEEKLY_CHALLENGE.budget;
    ctaLabel = t('start_weekly');
    ctaDisabled = overBudget;
    const wkRival = byId(RIVALS, WEEKLY_CHALLENGE.rival);
    bodyHtml = `
      <div class="panel-section">
        <div class="info-card" style="border-color:var(--yellow)">
          <div class="info-card-head">
            <strong>${WEEKLY_CHALLENGE.title[lang]}</strong>
            <span class="status-chip ${state.weeklyCleared ? 'good' : 'fitted'}">${state.weeklyCleared ? 'CLEARED' : `+${WEEKLY_CHALLENGE.reward} CR`}</span>
          </div>
          <p>${WEEKLY_CHALLENGE.desc[lang]}</p>
          <p style="color:var(--text);font-weight:700">vs #${wkRival.number} ${wkRival.name} (${buildAutoName(wkRival.build)})</p>
        </div>
        <div style="margin-top:12px;display:flex;justify-content:space-between;align-items:center">
          <span class="section-label" style="margin:0">WEEKLY BUDGET USED</span>
          <strong class="tabular" style="font-size:20px;color:${overBudget ? 'var(--red)' : 'var(--good)'}">${cost} / ${WEEKLY_CHALLENGE.budget} CR</strong>
        </div>
      </div>
      <div class="panel-section">
        <div class="section-label"><span>BLADE (FREE SWAP IN WEEKLY)</span></div>
        <select class="input-field" id="wk-blade">${BLADES.map((b) => `<option value="${b.id}" ${ui.weeklyBuild.blade === b.id ? 'selected' : ''}>${b.name} (${b.price} CR)</option>`).join('')}</select>
      </div>
      <div class="panel-section">
        <div class="section-label"><span>RATCHET</span></div>
        <select class="input-field" id="wk-ratchet">${RATCHETS.map((r) => `<option value="${r.id}" ${ui.weeklyBuild.ratchet === r.id ? 'selected' : ''}>${r.name} (${r.price} CR)</option>`).join('')}</select>
      </div>
      <div class="panel-section">
        <div class="section-label"><span>BIT</span></div>
        <select class="input-field" id="wk-bit">${BITS.map((b) => `<option value="${b.id}" ${ui.weeklyBuild.bit === b.id ? 'selected' : ''}>${b.name} (${b.price} CR)</option>`).join('')}</select>
      </div>
    `;
  }

  dom.panel.innerHTML = `
    ${drawerHandleHtml()}
    <div class="panel-head">
      <h2>${t('nav_battle')}</h2>
      <button type="button" class="mobile-quick-cta" id="btn-launch-battle-top" ${ctaDisabled ? 'disabled' : ''}>${iconSvg('bolt', 14)}<span>${lang === 'id' ? 'MULAI' : 'START'}</span></button>
    </div>
    <div class="cat-tabs battle-mode-tabs">
      ${bTabs.map(([id, lbl]) => `<button type="button" data-btab="${id}" class="${ui.battleTab === id ? 'on' : ''}">${lbl}</button>`).join('')}
    </div>
    <div class="panel-scroll">${bodyHtml}</div>
    <div class="panel-foot">
      <button class="cta" type="button" id="btn-launch-battle" ${ctaDisabled ? 'disabled' : ''}>
        <span>${ctaLabel}</span>
        ${iconSvg('bolt', 24)}
      </button>
    </div>
    ${creditBarHtml()}
  `;

  const topLaunchBtn = document.getElementById('btn-launch-battle-top');
  if (topLaunchBtn) topLaunchBtn.onclick = () => document.getElementById('btn-launch-battle')?.click();

  dom.panel.querySelectorAll('[data-btab]').forEach((b) => {
    b.onclick = () => {
      sfx.playClick();
      ui.battleTab = b.dataset.btab;
      if (ui.battleTab === 'weekly') {
        ui.selectedStadium = WEEKLY_CHALLENGE.stadium;
        scene.previewStadium(ui.selectedStadium);
      }
      renderBattleSetup();
    };
  });
  dom.panel.querySelectorAll('[data-fmt]').forEach((b) => {
    b.onclick = () => {
      sfx.playClick();
      ui.selectedFormat = b.dataset.fmt;
      renderBattleSetup();
    };
  });
  dom.panel.querySelectorAll('[data-rip]').forEach((b) => {
    b.onclick = () => {
      sfx.playClick();
      state.settings.ripcordMode = b.dataset.rip === '1';
      saveState(state);
      renderBattleSetup();
    };
  });
  dom.panel.querySelectorAll('[data-stad]').forEach((b) => {
    b.onclick = () => {
      sfx.playClick();
      ui.selectedStadium = b.dataset.stad;
      scene.previewStadium(ui.selectedStadium);
      renderBattleSetup();
    };
  });
  dom.panel.querySelectorAll('[data-rival]').forEach((b) => {
    b.onclick = () => {
      sfx.playClick();
      ui.customFriendRival = null;
      ui.selectedRival = b.dataset.rival;
      renderBattleSetup();
    };
  });
  dom.panel.querySelectorAll('[data-cup]').forEach((b) => {
    b.onclick = () => {
      sfx.playClick();
      ui.activeCupId = b.dataset.cup;
      const cup = byId(CUPS, ui.activeCupId);
      ui.selectedStadium = cup.stadium;
      scene.previewStadium(cup.stadium);
      renderBattleSetup();
    };
  });

  const wkBlade = document.getElementById('wk-blade');
  if (wkBlade) {
    wkBlade.onchange = () => { ui.weeklyBuild.blade = wkBlade.value; renderBattleSetup(); };
    document.getElementById('wk-ratchet').onchange = (e) => { ui.weeklyBuild.ratchet = e.target.value; renderBattleSetup(); };
    document.getElementById('wk-bit').onchange = (e) => { ui.weeklyBuild.bit = e.target.value; renderBattleSetup(); };
  }

  const findRankedBtn = document.getElementById('btn-find-ranked');
  if (findRankedBtn) {
    findRankedBtn.onclick = () => startRankedOnlineMatch();
  }
  const hostPvpBtn = document.getElementById('btn-pvp-host');
  if (hostPvpBtn) {
    hostPvpBtn.onclick = () => openLivePvpRoom(generateRoomCode(), true);
  }
  const joinPvpBtn = document.getElementById('btn-pvp-join');
  if (joinPvpBtn) {
    joinPvpBtn.onclick = () => {
      const code = (document.getElementById('inp-pvp-code')?.value || '').trim().toUpperCase();
      if (code.length < 4) {
        ui.onlineStatus = 'Masukkan kode room 6 huruf.';
        renderBattleSetup();
        return;
      }
      openLivePvpRoom(code, false);
    };
  }
  const copyPvpBtn = document.getElementById('btn-pvp-copy');
  if (copyPvpBtn) {
    copyPvpBtn.onclick = () => {
      const url = `${window.location.origin}${window.location.pathname}?room=${ui.pvpRoomCode}`;
      navigator.clipboard?.writeText(url).catch(() => {});
      ui.onlineStatus = `Link disalin! Kirim ke teman: ?room=${ui.pvpRoomCode}`;
      renderBattleSetup();
    };
  }
  const leavePvpBtn = document.getElementById('btn-pvp-leave');
  if (leavePvpBtn) {
    leavePvpBtn.onclick = () => {
      leaveLivePvpRoom();
      renderBattleSetup();
    };
  }
  const startPvpBtn = document.getElementById('btn-pvp-start');
  if (startPvpBtn) {
    startPvpBtn.onclick = () => {
      if (ui.pvpIsHost && ui.pvpPeer) startLivePvpMatch();
    };
  }

  const copyBtn = document.getElementById('btn-copy-code');
  if (copyBtn) {
    copyBtn.onclick = () => {
      const code = encodeDuelCode(getActiveSlotBuild(), state.profile);
      navigator.clipboard?.writeText(code).catch(() => {});
      openModal(t('duel_code'), `
        <p style="margin:0;color:var(--soft)">${state.settings.lang === 'id' ? 'Salin kode ini dan kirim ke teman untuk bertanding melawan build Beyblade-mu:' : 'Share this code with a friend so they can battle your exact build:'}</p>
        <input class="input-field" readonly value="${code}" onclick="this.select()" />
      `);
    };
  }
  const importBtn = document.getElementById('btn-import-code');
  if (importBtn) {
    importBtn.onclick = () => {
      openModal(t('import_code'), `
        <input class="input-field" id="inp-friend-code" placeholder="SHOOT1-..." />
        <p id="code-err" style="margin:0;color:var(--red);font-size:13px"></p>
        <button class="cta" type="button" id="btn-apply-code"><span>LOAD RIVAL</span>${iconSvg('check', 22)}</button>
      `);
      document.getElementById('btn-apply-code').onclick = () => {
        const parsed = decodeDuelCode(document.getElementById('inp-friend-code').value);
        if (!parsed) {
          document.getElementById('code-err').textContent = 'Invalid SHOOT1 duel code.';
          return;
        }
        ui.customFriendRival = parsed;
        closeModal();
        renderBattleSetup();
      };
    };
  }

  const p2Sel = document.getElementById('p2-quick-sel');
  if (p2Sel) {
    p2Sel.onchange = () => {
      ui.p2QuickIdx = Number(p2Sel.value);
      renderBattleSetup();
    };
  }
  dom.panel.querySelectorAll('[data-p2pos]').forEach((b) => {
    b.onclick = () => {
      sfx.playClick();
      ui.p2LaunchPos = b.dataset.p2pos;
      renderBattleSetup();
    };
  });
  dom.panel.querySelectorAll('[data-dswap]').forEach((b) => {
    b.onclick = () => {
      sfx.playClick();
      const [a, c] = b.dataset.dswap.split(':').map(Number);
      if (a !== c) {
        const tmp = ui.deckOrder[a];
        ui.deckOrder[a] = ui.deckOrder[c];
        ui.deckOrder[c] = tmp;
        renderBattleSetup();
      }
    };
  });
  bindAimPad(playerBuild, () => {
    saveState(state);
    renderBattleSetup();
  });
  document.getElementById('btn-launch-battle').onclick = () => startMatchFromSetup();
  bindMobileDrawer();
}

// ============================================================================
// RANKS SCREEN
// ============================================================================
function checkOfflineRankOvertake(rows, { allowModal = true } = {}) {
  if (!Array.isArray(rows) || !rows.length) return;
  const creds = getOnlineCreds();
  if (!creds.bladerId) return;
  const idx = rows.findIndex((r) => r.id === creds.bladerId);
  if (idx < 0) return;

  const curRank = idx + 1;
  const prevRank = Number.isFinite(creds.lastSeenRankPos)
    ? creds.lastSeenRankPos
    : (Number.isFinite(state.lastSeenRankPos) ? state.lastSeenRankPos : null);

  creds.rankPos = curRank;
  creds.elo = rows[idx].elo;
  creds.wins = rows[idx].wins;
  creds.losses = rows[idx].losses;
  creds.lastSeenRankPos = curRank;
  saveOnlineCreds(creds);
  if (state.lastSeenRankPos !== curRank) {
    state.lastSeenRankPos = curRank;
    saveState(state);
  }

  if (allowModal && !ui.overtakeChecked && prevRank && curRank > prevRank && !ui.battling && dom.modalBackdrop.classList.contains('hidden')) {
    ui.overtakeChecked = true;
    const sliceStart = Math.max(0, prevRank - 1);
    let overtakers = rows.slice(sliceStart, curRank - 1).filter((r) => r.id !== creds.bladerId).slice(0, 3);
    if (!overtakers.length && rows[curRank - 2]) overtakers = [rows[curRank - 2]];
    if (overtakers.length) openRankOvertakenModal(prevRank, curRank, overtakers);
  }
}

function openRankOvertakenModal(prevRank, curRank, overtakers) {
  const idLang = state.settings.lang === 'id';
  const topTarget = overtakers[0];
  const namesHtml = overtakers.map((o) => `
    <div class="lb-row" style="border-color:rgba(255,74,61,0.45)">
      <div class="lb-rank top">#${ui.leaderboard.findIndex((r) => r.id === o.id) + 1 || prevRank}</div>
      <div style="flex:1;min-width:0">
        <div style="font-weight:700;font-size:13px">#${esc(o.number || '07')} ${esc(o.name)} <span style="font-size:11px;color:var(--soft)">· ${esc(o.city || 'Global')}</span></div>
        <div style="font-size:11px;color:var(--soft)">${esc(o.best_combo || 'Beyblade X')} · ${o.wins}W–${o.losses}L</div>
      </div>
      <div class="lb-elo">${o.elo}<small style="display:block;font-size:10px;color:var(--soft);font-style:normal">ELO</small></div>
    </div>
  `).join('');

  openModal(idLang ? `RANK KAMU TERSALIP! (#${prevRank} → #${curRank})` : `YOU WERE OVERTAKEN! (#${prevRank} → #${curRank})`, `
    <p style="margin:0;font-size:13px;color:var(--soft);line-height:1.45">
      <strong style="color:var(--text)">${idLang ? 'Rank kamu tersalip oleh:' : 'Your rank was overtaken by:'}</strong>
    </p>
    <div style="display:flex;flex-direction:column;gap:6px">${namesHtml}</div>
    <div style="display:flex;flex-direction:column;gap:8px;margin-top:4px">
      ${topTarget ? `<button type="button" class="cta" id="btn-revenge-match"><span>${idLang ? `TANTANG BALIK #${esc(topTarget.number || '07')} ${esc(topTarget.name)}` : `REVENGE MATCH VS ${esc(topTarget.name)}`}</span>${iconSvg('swords', 20)}</button>` : ''}
      <button type="button" class="sub-btn" id="btn-overtake-close">${idLang ? 'Tutup' : 'Dismiss'}</button>
    </div>
  `);
  const revBtn = document.getElementById('btn-revenge-match');
  if (revBtn && topTarget) {
    revBtn.onclick = () => {
      sfx.playClick();
      closeModal();
      startRankedMatchAgainst(topTarget);
    };
  }
  const clBtn = document.getElementById('btn-overtake-close');
  if (clBtn) clBtn.onclick = () => closeModal();
}

function startRankedMatchAgainst(rivalOrRow) {
  const opp = rivalOrRow?.build ? rivalOrRow : buildRemoteRivalFromRow(rivalOrRow);
  if (!opp) return;
  const build = getActiveSlotBuild();
  ui.matchContext = {
    mode: 'ranked_online',
    stadiumId: ui.selectedStadium,
    rival: opp,
    targetScore: 4,
    p1Score: 0,
    p2Score: 0,
    round: 1,
    playerBuild: JSON.parse(JSON.stringify(build)),
    cupId: null,
    bracket: null,
    bracketStage: 0,
    weekly: false,
    isDeck3v3: false,
    isLocal2P: false,
    isOnlineRanked: true,
    onlineMode: 'ranked_ghost',
  };
  launchRound();
}

async function refreshOnlineLeaderboard({ force = false, checkOvertake = false } = {}) {
  if (!isOnlineConfigured()) return;
  if (_pendingRankedSubmit) {
    try { await _pendingRankedSubmit; } catch {}
  }
  ui.lbLoading = !ui.leaderboard.length;
  if (ui.screen === 'ranks') renderRanks();
  ui.leaderboard = await fetchGlobalLeaderboard(30, { force });
  checkOfflineRankOvertake(ui.leaderboard, { allowModal: checkOvertake });
  ui.lbLoading = false;
  if (ui.screen === 'ranks') renderRanks();
}

async function startRankedOnlineMatch() {
  if (!isOnlineConfigured()) return;
  ui.onlineStatus = 'matching';
  renderBattleSetup();
  const build = getActiveSlotBuild();
  await syncMyBladerProfile(state.profile, build, buildAutoName(build));
  const creds = getOnlineCreds();
  const opp = await findRankedGhostOpponent(creds.elo);
  ui.onlineStatus = '';
  if (!opp) {
    ui.onlineStatus = 'Gagal terhubung ke server Ranked. Coba lagi.';
    renderBattleSetup();
    return;
  }
  startRankedMatchAgainst(opp);
}

function leaveLivePvpRoom() {
  if (ui.pvpSession) {
    ui.pvpSession.disconnect();
    ui.pvpSession = null;
  }
  ui.pvpRoomCode = '';
  ui.pvpIsHost = false;
  ui.pvpPeer = null;
  ui.pvpState = 'idle';
  ui.onlineStatus = '';
}

async function openLivePvpRoom(roomCode, isHost) {
  leaveLivePvpRoom();
  const build = getActiveSlotBuild();
  await syncMyBladerProfile(state.profile, build, buildAutoName(build));
  const creds = getOnlineCreds();
  ui.pvpRoomCode = roomCode;
  ui.pvpIsHost = isHost;
  ui.pvpState = 'waiting';
  ui.onlineStatus = 'Menghubungkan ke Realtime Room...';

  const myInfo = {
    clientId: creds.bladerId || `guest_${Math.random().toString(36).slice(2, 8)}`,
    onlineId: creds.bladerId,
    name: state.profile.name,
    number: state.profile.number,
    city: state.profile.city,
    elo: creds.elo,
    combo: buildAutoName(build),
    build: JSON.parse(JSON.stringify(build)),
    isHost,
    stadiumId: ui.selectedStadium,
  };

  ui.pvpSession = new LivePvpSession(roomCode, isHost, myInfo, {
    onConnected: () => {
      ui.onlineStatus = isHost ? 'Room aktif! Bagikan kode atau link ke teman.' : 'Masuk room! Menunggu Host...';
      if (ui.screen === 'battle') renderBattleSetup();
    },
    onPeerUpdate: (peer) => {
      ui.pvpPeer = peer;
      ui.pvpState = 'ready';
      ui.onlineStatus = '';
      if (!isHost && peer.stadiumId) ui.selectedStadium = peer.stadiumId;
      if (ui.screen === 'battle') renderBattleSetup();
    },
    onPeerLeft: () => {
      ui.pvpPeer = null;
      ui.pvpState = 'waiting';
      ui.onlineStatus = 'Lawan meninggalkan room.';
      if (ui.screen === 'battle') renderBattleSetup();
    },
    onPeerRipcord: (payload) => {
      const ctx = ui.matchContext;
      if (!ctx || !ctx.isLivePvp) return;
      ctx._peerBonus = payload.bonus;
      ctx._peerLabel = payload.label;
      tryCommitLivePvpRound();
    },
    onRoundStart: (payload) => {
      const ctx = ui.matchContext;
      if (!ctx || !ctx.isLivePvp) {
        // Guest auto-enters battle when Host kicks off Round 1!
        if (!isHost && ui.pvpPeer) {
          startLivePvpMatch(payload);
        }
        return;
      }
      runSynchronizedLivePvpSim(payload);
    },
    onNextRound: (payload) => {
      const ctx = ui.matchContext;
      if (!ctx || !ctx.isLivePvp) return;
      if (payload.round === 1) {
        ctx.p1Score = 0;
        ctx.p2Score = 0;
        ctx.lastEloResult = null;
      }
      ctx.round = payload.round;
      closeModal();
      launchRound();
    },
    onPeerTaunt: (payload) => {
      if (payload?.emoji && ui.battling) {
        const oppSide = ui.matchContext?.isHost ? 2 : 1;
        spawnTauntBubble(oppSide, payload.emoji);
        sfx.playClick();
      }
    },
    onError: (msg) => {
      ui.onlineStatus = msg;
      if (ui.screen === 'battle') renderBattleSetup();
    },
  });

  ui.pvpSession.connect();
  if (ui.screen === 'battle') renderBattleSetup();
}

function startLivePvpMatch(initialPayload = null) {
  if (!ui.pvpSession || !ui.pvpPeer) return;
  const myBuild = JSON.parse(JSON.stringify(getActiveSlotBuild()));
  const peerBuild = hydrateRemoteBuild(ui.pvpPeer.build);
  const hostBuild = ui.pvpIsHost ? myBuild : peerBuild;
  const guestBuild = ui.pvpIsHost ? peerBuild : myBuild;

  ui.matchContext = {
    mode: 'live_pvp',
    stadiumId: initialPayload?.stadiumId || ui.selectedStadium,
    rival: {
      id: `pvp_${ui.pvpPeer.clientId}`,
      onlineId: ui.pvpPeer.onlineId || null,
      name: ui.pvpPeer.name,
      number: ui.pvpPeer.number || '02',
      elo: ui.pvpPeer.elo || 1000,
      reward: 60,
      build: peerBuild,
    },
    targetScore: 4,
    p1Score: 0,
    p2Score: 0,
    round: initialPayload?.round || 1,
    playerBuild: myBuild,
    hostBuild,
    guestBuild,
    isLivePvp: true,
    isHost: ui.pvpIsHost,
    isOnlineRanked: true,
    onlineMode: 'live_pvp',
    _pendingPayload: initialPayload,
  };
  launchRound();
}

function tryCommitLivePvpRound() {
  const ctx = ui.matchContext;
  if (!ctx || !ctx.isLivePvp || !ctx.isHost) return;
  if (ctx._myBonus == null || ctx._peerBonus == null) return;
  const seed = ((Date.now() & 0xfffffff) ^ (ctx.round * 9973)) >>> 0;
  const payload = {
    seed,
    hostBonus: ctx._myBonus,
    guestBonus: ctx._peerBonus,
    round: ctx.round,
    stadiumId: ctx.stadiumId,
  };
  ui.pvpSession?.broadcastRoundStart(payload);
  runSynchronizedLivePvpSim(payload);
}

function runSynchronizedLivePvpSim(payload) {
  const ctx = ui.matchContext;
  if (!ctx || !ui.battling) return;
  dom.ripcord.classList.add('hidden');
  dom.countdown.textContent = 'LIVE GO SHOOT!';
  dom.countdown.style.fontSize = '62px';
  dom.countdown.classList.remove('hidden');
  sfx.playCountdown(0);

  setTimeout(() => {
    if (!ui.battling) return;
    dom.countdown.classList.add('hidden');
    dom.countdown.style.fontSize = '';
    const sim = simulateBattle({
      playerBuild: ctx.hostBuild,
      rivalBuild: ctx.guestBuild,
      stadiumId: payload.stadiumId || ctx.stadiumId,
      seed: payload.seed,
      maxTime: 42,
      recordFrames: true,
      playerLaunchBonus: payload.hostBonus,
      rivalLaunchBonus: payload.guestBonus,
    });
    // Mirror winner perspective for Guest so p1Score is ALWAYS "My Score" on both screens!
    if (!ctx.isHost && sim.winner > 0) {
      sim.winner = sim.winner === 1 ? 2 : 1;
    }
    ui.simResult = sim;
    if (sim.frames.length) scene.applyBattleFrame(sim.frames[0], ctx.stadiumId);
    ui.playbackTime = 0;
    ui.lastEventIdx = 0;
    startPlaybackLoop();
  }, 320);
}

function renderRanks() {
  const tier = getRankTier(state.seasonPoints);
  const nextTier = RANK_TIERS.find((r) => r.min > state.seasonPoints);
  const pct = nextTier ? Math.min(100, Math.round(((state.seasonPoints - tier.min) / (nextTier.min - tier.min)) * 100)) : 100;
  const creds = getOnlineCreds();
  const eloTier = getEloTier(creds.elo);

  dom.heading.innerHTML = `
    <div class="stage-title-row">
      <h1 class="hero-title">${eloTier.name}</h1>
      <span class="type-badge STAMINA" style="color:${eloTier.color};border-color:${eloTier.color}">${creds.elo} ELO</span>
      ${creds.rankPos ? `<span class="type-badge ATTACK">#${creds.rankPos} GLOBAL</span>` : ''}
    </div>
    <p class="stage-subtitle">#${esc(state.profile.number)} ${esc(state.profile.name)} · ${esc(state.profile.city)} · Online ${creds.wins}W–${creds.losses}L · Career ${state.stats.wins}W–${state.stats.losses}L</p>
    <div style="max-width:460px;background:#0f1523e6;border:1px solid var(--line);border-radius:3px;padding:12px 16px">
      <div style="display:flex;justify-content:space-between;font-size:12px;color:var(--soft);margin-bottom:6px">
        <span>${t('season_rank')} · ${tier.name} (${state.seasonPoints} PTS)</span>
        <span>${nextTier ? `${nextTier.min - state.seasonPoints} pts → ${nextTier.name}` : 'MAX TIER'}</span>
      </div>
      <div class="meter" style="height:6px"><i style="width:${pct}%"></i></div>
    </div>
  `;

  const lbHtml = ui.lbLoading
    ? `<div style="font-size:13px;color:var(--soft);padding:8px 0">Memuat Global Leaderboard...</div>`
    : ui.leaderboard.length
      ? `<div style="display:flex;flex-direction:column;gap:6px">
          ${ui.leaderboard.slice(0, 15).map((row, idx) => {
            const isMe = row.id === creds.bladerId;
            const isFlash = row.id === ui.lastLiveRowId;
            return `
              <div class="lb-row ${isMe ? 'me' : ''} ${isFlash ? 'flash-live' : ''}">
                <div class="lb-rank ${idx < 3 ? 'top' : ''}">#${idx + 1}</div>
                <div style="flex:1;min-width:0">
                  <div style="font-weight:700;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">#${esc(row.number)} ${esc(row.name)} <span style="font-size:11px;color:var(--soft);font-weight:500">· ${esc(row.city)}</span></div>
                  <div style="font-size:11px;color:var(--soft)">${esc(row.best_combo)} · ${row.wins}W–${row.losses}L</div>
                </div>
                <div class="lb-elo">${row.elo}<small style="display:block;font-size:10px;color:var(--soft);font-style:normal">ELO</small></div>
              </div>`;
          }).join('')}
        </div>`
      : `<div style="font-size:13px;color:var(--soft)">Belum terhubung ke server Global Ranked.</div>`;

  const recHtml = STADIUMS.map((st) => {
    const rec = state.records[st.id] || {};
    return `
      <div class="info-card">
        <div class="info-card-head"><strong>${st.name}</strong></div>
        <div style="display:flex;justify-content:space-between;font-size:13px;color:var(--soft)">
          <span>Best Solo Spin: <strong style="color:var(--yellow)">${rec.bestSoloSec ? `${rec.bestSoloSec} s` : '—'}</strong></span>
          <span>Fastest KO: <strong style="color:var(--good)">${rec.fastestKoSec ? `${rec.fastestKoSec} s` : '—'}</strong></span>
        </div>
      </div>`;
  }).join('');

  const histHtml = state.history.length
    ? state.history.slice(0, 12).map((h) => `
        <div class="part-row" style="min-height:48px;cursor:default">
          <div class="part-main">
            <div class="part-title">${h.win ? `<span style="color:var(--good)">WIN</span>` : `<span style="color:var(--red)">LOSS</span>`} · vs ${esc(h.rival)}</div>
            <div class="part-desc">${h.stadium} · ${h.finish} · ${h.duration}s</div>
          </div>
          <div class="part-right"><span class="price-tag">${h.score}</span></div>
        </div>`).join('')
    : `<div class="panel-section" style="color:var(--soft)">Belum ada riwayat pertandingan.</div>`;

  dom.panel.innerHTML = `
    ${drawerHandleHtml()}
    <div class="panel-head">
      <h2>${t('nav_ranks')}</h2>
      <button type="button" class="sub-btn" style="height:32px;padding:0 10px" id="btn-lb-refresh">${iconSvg('reset', 14)}<span>SYNC</span></button>
    </div>
    <div class="panel-scroll">
      <div class="panel-section">
        <div class="section-label"><span>GLOBAL RANKED LEADERBOARD</span><span class="live-pill ${ui.lbLive ? 'on' : ''}"><i></i>${ui.lbLive ? 'LIVE' : 'ELO'}</span></div>
        ${lbHtml}
      </div>
      <div class="panel-section">
        <div class="section-label"><span>${t('finish_breakdown')}</span></div>
        <div class="result-grid four">
          <div class="result-stat"><span>XTREME</span><strong style="color:var(--red)">${state.stats.xtreme}</strong></div>
          <div class="result-stat"><span>BURST</span><strong style="color:var(--yellow)">${state.stats.burst}</strong></div>
          <div class="result-stat"><span>OVER</span><strong style="color:var(--cyan)">${state.stats.over}</strong></div>
          <div class="result-stat"><span>SPIN</span><strong style="color:var(--good)">${state.stats.spin}</strong></div>
        </div>
      </div>
      <div class="panel-section">
        <div class="section-label"><span>CUPS (${state.cupsWon.length} / ${CUPS.length})</span></div>
        <div style="display:flex;flex-wrap:wrap;gap:6px">
          ${CUPS.map((c) => `<span class="status-chip ${state.cupsWon.includes(c.id) ? 'fitted' : ''}">${c.name}</span>`).join('')}
        </div>
      </div>
      <div class="panel-section">
        <div class="section-label"><span>HEAD-TO-HEAD (H2H)</span></div>
        <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:8px">
          ${RIVALS.map((r) => {
            const h = state.h2h[r.id] || { wins: 0, losses: 0 };
            return `<div class="result-stat" style="display:flex;justify-content:space-between;align-items:center">
              <span>#${r.number} ${r.name}</span>
              <strong style="font-size:20px;color:${h.wins >= h.losses && h.wins > 0 ? 'var(--good)' : 'var(--text)'}">${h.wins}–${h.losses}</strong>
            </div>`;
          }).join('')}
          ${Object.entries(state.h2h)
            .filter(([k]) => k.startsWith('online_'))
            .slice(-6)
            .reverse()
            .map(([k, h]) => {
              const uid = k.slice(7);
              const lbMatch = ui.leaderboard.find((r) => r.id === uid);
              const dispNum = h.number || lbMatch?.number || '07';
              const dispName = h.name || lbMatch?.name || 'ONLINE';
              return `<div class="result-stat" style="display:flex;justify-content:space-between;align-items:center;border-color:rgba(56,189,248,0.35)">
                <span style="color:var(--cyan)">#${esc(dispNum)} ${esc(dispName)}</span>
                <strong style="font-size:20px;color:${h.wins >= h.losses && h.wins > 0 ? 'var(--good)' : 'var(--text)'}">${h.wins}–${h.losses}</strong>
              </div>`;
            }).join('')}
        </div>
      </div>
      <div class="panel-section">
        <div class="section-label"><span>${t('best_records')}</span></div>
        <div class="card-list" style="padding:0">${recHtml}</div>
      </div>
      <div class="panel-section" style="padding-bottom:6px"><div class="section-label" style="margin:0"><span>${t('battle_history')}</span></div></div>
      ${histHtml}
    </div>
    ${creditBarHtml()}
  `;
  const refBtn = document.getElementById('btn-lb-refresh');
  if (refBtn) refBtn.onclick = () => refreshOnlineLeaderboard({ force: true });
  bindMobileDrawer();
}

// ============================================================================
// LIVE BATTLE ENGINE, COUNTDOWN, PLAYBACK & REPLAY
// ============================================================================
function getPlayerDeckBuilds() {
  const defaults = [
    createBuildFromKit('kit_dran'),
    createBuildFromKit('kit_hells'),
    createBuildFromKit('kit_wizard'),
  ];
  return [0, 1, 2].map((i) => {
    if (state.slots[i]) return JSON.parse(JSON.stringify(state.slots[i]));
    const fallback = defaults[i];
    fallback._rental = true;
    return fallback;
  });
}

function hasDuplicatePartsInDeck(deck) {
  const seenB = new Set();
  const seenR = new Set();
  const seenT = new Set();
  for (const b of deck) {
    if (seenB.has(b.blade) || seenR.has(b.ratchet) || seenT.has(b.bit)) return true;
    seenB.add(b.blade);
    seenR.add(b.ratchet);
    seenT.add(b.bit);
  }
  return false;
}

function startMatchFromSetup() {
  let stadiumId = ui.selectedStadium;
  let rival = null;
  let targetScore = 4;
  let cupId = null;
  let weekly = false;
  let isDeck3v3 = false;
  let isLocal2P = false;
  let bracket = null;
  let playerDeck = null;
  let rivalDeck = null;
  let playerBuild = getActiveSlotBuild();

  if (ui.battleTab === 'practice') {
    if (ui.selectedFormat === 'solo') {
      targetScore = 1;
      rival = null;
    } else {
      targetScore = ui.selectedFormat === 'first4' ? 4 : 1;
      rival = byId(RIVALS, ui.selectedRival);
    }
  } else if (ui.battleTab === 'deck3v3') {
    isDeck3v3 = true;
    targetScore = 4;
    rival = byId(RIVALS, ui.selectedRival);
    const rawDeck = getPlayerDeckBuilds();
    playerDeck = ui.deckOrder.map((i) => rawDeck[i]);
    rivalDeck = (RIVAL_DECKS[rival.id] || [rival.build, rival.build, rival.build]).map((b) => {
      const bl = byId(BLADES, b.blade);
      return {
        ...b,
        paint: {
          metal: bl.defaultPaint.metal,
          accent: bl.defaultPaint.accent,
          core: bl.defaultPaint.core,
          ratchet: byId(RATCHETS, b.ratchet).color,
          bit: byId(BITS, b.bit).color,
          aura: '#38bdf8',
          emblem: 'avatar',
        },
      };
    });
    playerBuild = playerDeck[0];
  } else if (ui.battleTab === 'cups') {
    const cup = byId(CUPS, ui.activeCupId || CUPS[0].id);
    stadiumId = cup.stadium;
    bracket = (cup.bracket || [cup.rival]).map((rid) => byId(RIVALS, rid));
    rival = bracket[0];
    targetScore = 4;
    cupId = cup.id;
  } else if (ui.battleTab === 'local2p') {
    isLocal2P = true;
    targetScore = 4;
    const p2Kit = QUICK_BUILDS[ui.p2QuickIdx] || QUICK_BUILDS[0];
    const bl = byId(BLADES, p2Kit.build.blade);
    rival = {
      id: 'local_p2',
      name: 'PLAYER 2',
      number: '02',
      reward: 0,
      build: {
        ...p2Kit.build,
        launchPos: ui.p2LaunchPos || 'mid',
        paint: {
          metal: bl.defaultPaint.metal,
          accent: bl.defaultPaint.accent,
          core: bl.defaultPaint.core,
          ratchet: byId(RATCHETS, p2Kit.build.ratchet).color,
          bit: byId(BITS, p2Kit.build.bit).color,
          aura: '#38bdf8',
          emblem: 'avatar',
        },
      },
    };
  } else if (ui.battleTab === 'duel') {
    rival = ui.customFriendRival || byId(RIVALS, ui.selectedRival);
    targetScore = 4;
  } else if (ui.battleTab === 'weekly') {
    stadiumId = WEEKLY_CHALLENGE.stadium;
    rival = byId(RIVALS, WEEKLY_CHALLENGE.rival);
    playerBuild = ui.weeklyBuild || getActiveSlotBuild();
    targetScore = 4;
    weekly = true;
  }

  ui.matchContext = {
    mode: ui.battleTab,
    stadiumId,
    rival,
    targetScore,
    p1Score: 0,
    p2Score: 0,
    round: 1,
    playerBuild: JSON.parse(JSON.stringify(playerBuild)),
    cupId,
    bracket,
    bracketStage: 0,
    weekly,
    isDeck3v3,
    isLocal2P,
    playerDeck,
    rivalDeck,
  };

  launchRound();
}

function launchRound() {
  detachLeaderboardLive();
  ui.fabOpen = false;
  const ctx = ui.matchContext;
  // Cycle 3-on-3 Official Deck Beys each round!
  if (ctx.isDeck3v3 && ctx.playerDeck && ctx.rivalDeck) {
    const idx = (ctx.round - 1) % 3;
    ctx.playerBuild = ctx.playerDeck[idx];
    ctx.activeRivalBuild = ctx.rivalDeck[idx];
    ctx.deckSlotIdx = idx;
  } else {
    ctx.activeRivalBuild = ctx.rival ? ctx.rival.build : null;
  }
  ui.battling = true;
  ui.replayMode = false;
  ui.playbackSpeed = 1;
  ui.playbackPaused = false;
  document.body.classList.add('battling');
  closeModal();

  clearTauntBubbles();
  const isPvpGuest = Boolean(ctx.isLivePvp && !ctx.isHost);
  scene.enterBattleMode(
    ctx.stadiumId,
    ctx.isLivePvp ? ctx.hostBuild : ctx.playerBuild,
    ctx.isLivePvp ? (ctx.isHost ? state.profile.number : ctx.rival.number) : state.profile.number,
    ctx.isLivePvp ? ctx.guestBuild : ctx.activeRivalBuild,
    ctx.isLivePvp ? (ctx.isHost ? ctx.rival.number : state.profile.number) : (ctx.rival ? ctx.rival.number : null),
    isPvpGuest ? 0xffd21a : (ctx.isLocal2P ? 0x38bdf8 : 0xff4a3d),
    isPvpGuest ? 0xff4a3d : 0xffd21a
  );
  scene.setBattleCamera(state.settings.defaultCam || 'action');
  scene.resize();

  const beginSimulatedRun = (launchBonus = 1.0, launchLabel = '', rivalBonus = 1.0, launchTier = 'good') => {
    if (!ui.battling) return;
    const seed = ((Date.now() & 0xfffffff) ^ (ctx.round * 7919)) >>> 0;
    ctx.lastLaunchLabel = launchLabel;
    ctx.lastLaunchTier = launchTier;
    ui.simResult = simulateBattle({
      playerBuild: ctx.playerBuild,
      rivalBuild: ctx.activeRivalBuild,
      stadiumId: ctx.stadiumId,
      seed,
      maxTime: ctx.rival ? 42 : 90,
      recordFrames: true,
      playerLaunchBonus: launchBonus,
      rivalLaunchBonus: rivalBonus,
    });

    if (ui.simResult.frames.length) {
      scene.applyBattleFrame(ui.simResult.frames[0], ctx.stadiumId);
      scene.emitLaunchBurst(1, launchTier);
    }
    ui.playbackTime = 0;
    ui.lastEventIdx = 0;
    startPlaybackLoop();
  };

  renderBattleHud();

  if (ctx.isLivePvp) {
    ctx._myBonus = null;
    ctx._peerBonus = null;
    if (ctx._pendingPayload) {
      const p = ctx._pendingPayload;
      ctx._pendingPayload = null;
      runSynchronizedLivePvpSim(p);
    } else {
      runRipcordTiming((bonus, label) => {
        ctx._myBonus = bonus;
        ctx._myLabel = label;
        ui.pvpSession?.sendRipcordLock(bonus, label);
        if (ctx.isHost) {
          if (ctx._peerBonus == null) {
            dom.countdown.textContent = 'MENUNGGU LAWAN...';
            dom.countdown.style.fontSize = '40px';
            dom.countdown.classList.remove('hidden');
          }
          tryCommitLivePvpRound();
        } else {
          dom.countdown.textContent = 'TERKUNCI! MENUNGGU HOST...';
          dom.countdown.style.fontSize = '38px';
          dom.countdown.classList.remove('hidden');
        }
      });
    }
  } else if (ctx.isLocal2P) {
    runDualRipcordTiming((b1, b2) => {
      dom.countdown.textContent = 'GO SHOOT!';
      dom.countdown.style.fontSize = '72px';
      dom.countdown.classList.remove('hidden');
      sfx.playCountdown(0);
      setTimeout(() => {
        dom.countdown.classList.add('hidden');
        dom.countdown.style.fontSize = '';
        beginSimulatedRun(b1, '2P SHOOT', b2);
      }, 360);
    });
  } else if (state.settings.ripcordMode) {
    runRipcordTiming((bonus, label, tier = 'good') => {
      dom.countdown.className = `countdown tier-${tier}`;
      dom.countdown.textContent = label || 'GO SHOOT!';
      dom.countdown.style.fontSize = '';
      sfx.playLaunchTier(tier);
      setTimeout(() => {
        dom.countdown.className = 'countdown hidden';
        beginSimulatedRun(bonus, label, 1.0, tier);
      }, tier === 'perfect' ? 520 : tier === 'great' ? 440 : 360);
    });
  } else {
    // Classic 3, 2, 1, GO SHOOT! Quick Launch
    runCountdown(() => beginSimulatedRun(1.0, 'QUICK LAUNCH'));
  }
}

function runDualRipcordTiming(onBothLocked) {
  dom.ripcord.classList.remove('hidden');
  dom.ripcord.innerHTML = `
    <div class="ripcord-head">
      <span>2P DUEL · RIPCORD!</span>
      <span style="font-size:12px;color:var(--soft)">P1: SPACE · P2: ENTER</span>
    </div>
    <div class="dual-rip-row" id="dr-p1">
      <div class="dual-rip-head">
        <span style="color:var(--yellow)">P1 #${state.profile.number} (SPACE)</span>
        <span id="dr-p1-res" style="color:var(--soft)">READY</span>
      </div>
      <div class="ripcord-track" id="dr-p1-track" role="button" tabindex="0">
        <div class="ripcord-great"></div>
        <div class="ripcord-perfect"></div>
        <div class="ripcord-needle" id="dr-p1-needle"></div>
      </div>
    </div>
    <div class="dual-rip-row" id="dr-p2">
      <div class="dual-rip-head">
        <span style="color:var(--cyan)">P2 #02 (ENTER)</span>
        <span id="dr-p2-res" style="color:var(--soft)">READY</span>
      </div>
      <div class="ripcord-track" id="dr-p2-track" role="button" tabindex="0">
        <div class="ripcord-great"></div>
        <div class="ripcord-perfect"></div>
        <div class="ripcord-needle" id="dr-p2-needle" style="background:var(--cyan)"></div>
      </div>
    </div>
    <div class="ripcord-actions">
      <button type="button" class="sub-btn" style="flex:1;height:40px" id="dr-quick">${t('quick_launch')}</button>
    </div>
  `;

  let active = true;
  let p1Phase = 0;
  let p2Phase = 1.7;
  let p1Bonus = null;
  let p2Bonus = null;
  let last = performance.now();
  let animId = null;

  const cleanup = () => {
    active = false;
    if (animId) cancelAnimationFrame(animId);
    window.removeEventListener('keydown', onKey);
    dom.ripcord.classList.add('hidden');
  };

  const scorePos = (phase) => {
    const pos = 0.5 + 0.48 * Math.sin(phase);
    const dist = Math.abs(pos - 0.5);
    if (dist <= 0.085) return { bonus: 1.08, label: 'PERFECT +8%' };
    if (dist <= 0.21) return { bonus: 1.04, label: 'GREAT +4%' };
    return { bonus: 0.98, label: 'GOOD' };
  };

  const tryFinish = () => {
    if (p1Bonus !== null && p2Bonus !== null) {
      cleanup();
      onBothLocked(p1Bonus, p2Bonus);
    }
  };

  const lockP1 = () => {
    if (!active || p1Bonus !== null) return;
    const r = scorePos(p1Phase);
    p1Bonus = r.bonus;
    sfx.playClick();
    document.getElementById('dr-p1')?.classList.add('locked');
    const el = document.getElementById('dr-p1-res');
    if (el) { el.textContent = r.label; el.style.color = 'var(--good)'; }
    tryFinish();
  };

  const lockP2 = () => {
    if (!active || p2Bonus !== null) return;
    const r = scorePos(p2Phase);
    p2Bonus = r.bonus;
    sfx.playClick();
    document.getElementById('dr-p2')?.classList.add('locked');
    const el = document.getElementById('dr-p2-res');
    if (el) { el.textContent = r.label; el.style.color = 'var(--good)'; }
    tryFinish();
  };

  const onKey = (e) => {
    if (e.code === 'Space') { e.preventDefault(); lockP1(); }
    else if (e.code === 'Enter') { e.preventDefault(); lockP2(); }
    else if (e.key === 'Escape') { cleanup(); }
  };
  window.addEventListener('keydown', onKey);
  document.getElementById('dr-p1-track').onclick = () => lockP1();
  document.getElementById('dr-p2-track').onclick = () => lockP2();
  document.getElementById('dr-quick').onclick = () => {
    cleanup();
    onBothLocked(1.0, 1.0);
  };

  const n1 = document.getElementById('dr-p1-needle');
  const n2 = document.getElementById('dr-p2-needle');
  const tick = (now) => {
    if (!active || !ui.battling) { cleanup(); return; }
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (p1Bonus === null) {
      p1Phase += dt * 4.4;
      n1.style.left = `${(0.5 + 0.48 * Math.sin(p1Phase)) * 100}%`;
    }
    if (p2Bonus === null) {
      p2Phase += dt * 4.6;
      n2.style.left = `${(0.5 + 0.48 * Math.sin(p2Phase)) * 100}%`;
    }
    animId = requestAnimationFrame(tick);
  };
  animId = requestAnimationFrame(tick);
}

function runRipcordTiming(onLaunch) {
  dom.ripcord.classList.remove('hidden');
  dom.ripcord.innerHTML = `
    <div class="ripcord-head">
      <span>3 · 2 · 1 · RIPCORD!</span>
      <span style="font-size:13px;color:var(--soft)">${t('ripcord_prompt')}</span>
    </div>
    <div class="ripcord-track" id="rip-track" role="button" tabindex="0" aria-label="Pull ripcord">
      <div class="ripcord-great"></div>
      <div class="ripcord-perfect"></div>
      <div class="ripcord-needle" id="rip-needle"></div>
    </div>
    <div class="ripcord-actions">
      <button type="button" class="cta" style="min-height:46px;font-size:21px" id="rip-pull"><span>GO SHOOT! (SPACE)</span>${iconSvg('bolt', 20)}</button>
      <button type="button" class="sub-btn" style="height:46px;padding:0 14px;white-space:nowrap" id="rip-quick">${t('quick_launch')}</button>
    </div>
  `;

  const needle = document.getElementById('rip-needle');
  let active = true;
  let phase = 0;
  let last = performance.now();
  let animId = null;

  const cleanup = () => {
    active = false;
    if (animId) cancelAnimationFrame(animId);
    window.removeEventListener('keydown', onKey);
    dom.ripcord.classList.add('hidden');
  };

  const commit = (forceQuick = false) => {
    if (!active) return;
    const pos = 0.5 + 0.48 * Math.sin(phase);
    cleanup();
    if (forceQuick) {
      onLaunch(1.0, 'QUICK LAUNCH');
      return;
    }
    const dist = Math.abs(pos - 0.5);
    if (dist <= 0.085) onLaunch(1.08, t('perfect_shoot'), 'perfect');
    else if (dist <= 0.21) onLaunch(1.04, t('great_shoot'), 'great');
    else onLaunch(0.98, t('good_shoot'), 'good');
  };

  const onKey = (e) => {
    if (e.code === 'Space' || e.code === 'Enter') {
      e.preventDefault();
      commit(false);
    } else if (e.key === 'Escape') {
      cleanup();
    }
  };
  window.addEventListener('keydown', onKey);
  document.getElementById('rip-track').onclick = () => commit(false);
  document.getElementById('rip-pull').onclick = () => commit(false);
  document.getElementById('rip-quick').onclick = () => commit(true);

  const tick = (now) => {
    if (!active || !ui.battling) {
      cleanup();
      return;
    }
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    phase += dt * 4.4;
    const pct = (0.5 + 0.48 * Math.sin(phase)) * 100;
    needle.style.left = `${pct}%`;
    animId = requestAnimationFrame(tick);
  };
  animId = requestAnimationFrame(tick);
}

function runCountdown(onDone) {
  const steps = ['3', '2', '1', 'GO SHOOT!'];
  let idx = 0;
  dom.countdown.classList.remove('hidden');

  const tick = () => {
    if (!ui.battling) {
      dom.countdown.classList.add('hidden');
      return;
    }
    dom.countdown.textContent = steps[idx];
    // Restart animation
    dom.countdown.style.animation = 'none';
    dom.countdown.offsetHeight;
    dom.countdown.style.animation = '';
    sfx.playCountdown(idx === 3 ? 0 : 3 - idx);

    idx++;
    if (idx < steps.length) {
      setTimeout(tick, 480);
    } else {
      setTimeout(() => {
        dom.countdown.classList.add('hidden');
        onDone();
      }, 360);
    }
  };
  tick();
}

function renderBattleHud() {
  const ctx = ui.matchContext;
  dom.battleTools.classList.remove('hidden');
  dom.bottomCenter.classList.remove('hidden');
  dom.bottomLeft.classList.add('hidden');
  dom.viewtools.classList.add('hidden');

  // Top-Left Score & Live Burst Lock Gauges
  dom.heading.innerHTML = `
    <div class="score-card">
      <div class="score-top">
        <span class="score-round">${ctx.rival ? `${ctx.bracket ? `${['QF', 'SF', 'FINAL'][ctx.bracketStage] || 'CUP'} · ` : ''}${t('round_label')} ${ctx.round}${ctx.isDeck3v3 ? ` · DECK ${(ctx.deckSlotIdx ?? 0) + 1}/3` : ''}${ctx.isLocal2P ? ' · 2P' : ''}` : t('fmt_solo')}</span>
        ${ctx.rival ? `<div class="score-nums">${ctx.p1Score}<span>–</span>${ctx.p2Score}</div>` : ''}
      </div>
      <div class="burst-rows">
        <div class="burst-row">
          <div class="burst-row-head">
            <span><i class="owner-dot" style="background:#ffd21a"></i>#${esc(state.profile.number)} ${esc(ctx.isDeck3v3 ? buildAutoName(ctx.playerBuild) : state.profile.name)}</span>
            <span id="hud-p1-lock" class="tabular">LOCK 100%</span>
          </div>
          <div class="burst-bar"><i id="hud-p1-bar" style="width:100%"></i></div>
        </div>
        ${ctx.rival ? `
          <div class="burst-row">
            <div class="burst-row-head">
              <span style="color:var(--soft)"><i class="owner-dot" style="background:${ctx.isLocal2P ? '#38bdf8' : '#ff4a3d'}"></i>#${esc(ctx.rival.number)} ${esc(ctx.isDeck3v3 && ctx.activeRivalBuild ? buildAutoName(ctx.activeRivalBuild) : ctx.rival.name)}</span>
              <span id="hud-p2-lock" class="tabular">LOCK 100%</span>
            </div>
            <div class="burst-bar"><i id="hud-p2-bar" style="width:100%"></i></div>
          </div>` : ''}
      </div>
    </div>
  `;

  // Top-Right Camera, Mute & Exit (4 buttons on desktop; 1 compact cycle button on mobile!)
  const cams = [['action', t('cam_action')], ['follow', t('cam_follow')], ['top', t('cam_top')], ['arena', t('cam_arena')]];
  const activeCamObj = cams.find(([id]) => id === scene.battleCamMode) || cams[0];
  dom.battleTools.innerHTML = `
    ${cams.map(([id, lbl]) => `<button type="button" class="race-tool-btn cam-desktop-only ${scene.battleCamMode === id ? 'on' : ''}" data-bcam="${id}">${lbl}</button>`).join('')}
    <button type="button" class="race-tool-btn cam-mobile-only on" id="bt-cam-cycle" aria-label="Switch camera">${iconSvg('camera', 15)}<span>${activeCamObj[1]}</span></button>
    <button type="button" class="race-tool-btn" id="bt-mute" aria-label="Mute audio">${iconSvg(state.settings.sound ? 'volumeOn' : 'volumeOff', 18)}</button>
    <button type="button" class="race-tool-btn" id="bt-exit" aria-label="Exit battle">${iconSvg('close', 18)}</button>
  `;
  dom.battleTools.querySelectorAll('[data-bcam]').forEach((b) => {
    b.onclick = () => {
      state.settings.defaultCam = b.dataset.bcam;
      saveState(state);
      scene.setBattleCamera(b.dataset.bcam);
      renderBattleHud();
    };
  });
  const camCycle = document.getElementById('bt-cam-cycle');
  if (camCycle) {
    camCycle.onclick = () => {
      const idx = cams.findIndex(([id]) => id === scene.battleCamMode);
      const next = cams[(idx + 1) % cams.length][0];
      state.settings.defaultCam = next;
      saveState(state);
      scene.setBattleCamera(next);
      renderBattleHud();
    };
  }
  document.getElementById('bt-mute').onclick = () => {
    state.settings.sound = !state.settings.sound;
    sfx.setEnabled(state.settings.sound);
    saveState(state);
    renderBattleHud();
  };
  document.getElementById('bt-exit').onclick = () => exitBattle();

  // Bottom-Center Taunt Bar, Telemetry & Replay Controls
  dom.bottomCenter.innerHTML = `
    ${ctx.rival && !ui.replayMode ? `
      <div class="taunt-bar" aria-label="Send battle emoji">
        ${TAUNT_EMOJIS.map((em) => `<button type="button" class="taunt-btn" data-taunt="${em}" aria-label="Send ${em}">${em}</button>`).join('')}
      </div>` : ''}
    <div class="telemetry-bar">
      <div class="telemetry-cell">
        <div class="t-lbl">YOUR RPM</div>
        <div class="t-val" id="hud-rpm">0<small>RPM</small></div>
      </div>
      <div class="telemetry-cell">
        <div class="t-lbl">TIME</div>
        <div class="t-val" id="hud-time">0.00<small>s</small></div>
      </div>
    </div>
    <div class="replay-bar ${ui.replayMode ? '' : 'hidden'}" id="replay-bar">
      <button type="button" class="icon-btn" id="rep-play" aria-label="Play or pause">${iconSvg(ui.playbackPaused ? 'play' : 'pause', 16)}</button>
      <input type="range" id="rep-scrub" min="0" max="${ui.simResult ? ui.simResult.totalReplayDuration : 1}" step="0.01" value="0" />
      <div class="speed-group">
        ${[0.25, 0.5, 1].map((sp) => `<button type="button" data-rspd="${sp}" class="${ui.playbackSpeed === sp ? 'on' : ''}">${sp}×</button>`).join('')}
      </div>
      <button type="button" class="sub-btn" style="padding:0 12px" id="rep-done">RESULT</button>
    </div>
  `;

  dom.bottomCenter.querySelectorAll('[data-taunt]').forEach((btn) => {
    btn.onclick = () => {
      const em = btn.dataset.taunt;
      sfx.playClick();
      const mySide = ctx.isLivePvp && !ctx.isHost ? 2 : 1;
      spawnTauntBubble(mySide, em);
      if (ctx.isLivePvp) {
        ui.pvpSession?.sendTaunt(em);
      } else if (ctx.rival && Math.random() < 0.65) {
        // AI playful reaction back!
        const replies = ['😈', '😤', '⚡', '👏', '🔥', '😎'];
        setTimeout(() => spawnTauntBubble(2, replies[Math.floor(Math.random() * replies.length)]), 550);
      }
    };
  });

  if (ui.replayMode) {
    document.getElementById('rep-play').onclick = () => {
      ui.playbackPaused = !ui.playbackPaused;
      document.getElementById('rep-play').innerHTML = iconSvg(ui.playbackPaused ? 'play' : 'pause', 16);
    };
    const scrub = document.getElementById('rep-scrub');
    scrub.oninput = () => {
      ui.playbackTime = Number(scrub.value);
      ui.lastEventIdx = 999999; // silence burst/hit spam when scrubbing manually
      applyPlaybackFrameAt(ui.playbackTime);
      updateTauntBubbles(performance.now());
    };
    dom.bottomCenter.querySelectorAll('[data-rspd]').forEach((b) => {
      b.onclick = () => {
        ui.playbackSpeed = Number(b.dataset.rspd);
        dom.bottomCenter.querySelectorAll('[data-rspd]').forEach((x) => x.classList.toggle('on', Number(x.dataset.rspd) === ui.playbackSpeed));
      };
    });
    document.getElementById('rep-done').onclick = () => {
      stopPlaybackLoop();
      showRoundResultModal();
    };
  }
}

function startPlaybackLoop() {
  stopPlaybackLoop();
  let last = performance.now();
  let bannerShown = false;
  let hitStopTimer = 0;
  let slowMoTimer = 0;
  let landedPlayed = false;

  const step = (now) => {
    if (!ui.battling) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const sim = ui.simResult;
    if (!sim) return;

    if (!ui.playbackPaused) {
      // Crisp hit-stop impact freeze frame on violent collisions & bursts!
      if (!ui.replayMode && hitStopTimer > 0) {
        hitStopTimer -= dt;
        ui.rafId = requestAnimationFrame(step);
        return;
      }

      // Automatic cinematic slow-motion on heavy clash, X-Dash hit, or finish moment!
      let speedMul = ui.playbackSpeed;
      if (!ui.replayMode && slowMoTimer > 0) {
        slowMoTimer -= dt;
        speedMul = Math.min(speedMul, 0.34);
      }
      if (!ui.replayMode && sim.finishType !== 'solo' && ui.playbackTime >= sim.duration - 0.04 && ui.playbackTime <= sim.duration + 0.55) {
        speedMul = 0.25;
      }
      ui.playbackTime += dt * speedMul;

      // Landing thud & dust shockwave right as aerial 3-2-1 drop hits the stadium bowl!
      if (!landedPlayed && ui.playbackTime >= 0.19) {
        landedPlayed = true;
        sfx.playLanding();
        const f0 = sim.frames[Math.min(sim.frames.length - 1, Math.floor(0.19 * 60))];
        if (f0?.p1) scene.emitShockwave(f0.p1.x * WORLD_SCALE, 0.05, f0.p1.z * WORLD_SCALE, 0x38bdf8, 2.2);
        if (f0?.p2) scene.emitShockwave(f0.p2.x * WORLD_SCALE, 0.05, f0.p2.z * WORLD_SCALE, 0xffd21a, 2.2);
      }

      // Fire physics events (sparks + 3D shockwave rings + hit-stop + audio!)
      while (ui.lastEventIdx < sim.events.length && sim.events[ui.lastEventIdx].t <= ui.playbackTime) {
        const ev = sim.events[ui.lastEventIdx];
        ui.lastEventIdx++;
        if (ev.type === 'hit') {
          scene.emitSparks(ev.x * WORLD_SCALE, 0.14, ev.z * WORLD_SCALE, ev.intensity);
          sfx.playClash(ev.intensity);
          if (ev.intensity >= 1.35) {
            scene.emitShockwave(ev.x * WORLD_SCALE, 0.14, ev.z * WORLD_SCALE, 0xffd21a, 4.4);
            if (!ui.replayMode) {
              haptic(20);
              hitStopTimer = 0.055;
              slowMoTimer = 0.34;
            }
          }
        } else if (ev.type === 'xdash') {
          sfx.playXDash();
          if (!ui.replayMode) haptic([12, 20, 18]);
          scene.emitShockwave(ev.x * WORLD_SCALE, 0.12, ev.z * WORLD_SCALE, 0x38bdf8, 3.2);
        } else if (ev.type === 'steal') {
          scene.emitSparks(ev.x * WORLD_SCALE, 0.16, ev.z * WORLD_SCALE, 1.3, 0x38bdf8);
          scene.emitShockwave(ev.x * WORLD_SCALE, 0.14, ev.z * WORLD_SCALE, 0x38bdf8, 3.6);
          sfx.playSpinSteal();
        } else if (ev.type === 'burst') {
          scene.emitSparks(ev.x * WORLD_SCALE, 0.22, ev.z * WORLD_SCALE, 2.6);
          scene.emitShockwave(ev.x * WORLD_SCALE, 0.18, ev.z * WORLD_SCALE, 0xff4a3d, 6.2);
          sfx.playBurst();
          if (!ui.replayMode) {
            haptic([45, 30, 65]);
            hitStopTimer = 0.085;
            slowMoTimer = 0.52;
          }
        } else if (ev.type === 'over' || ev.type === 'xtreme') {
          scene.emitShockwave(ev.x * WORLD_SCALE, 0.16, ev.z * WORLD_SCALE, 0xff4a3d, 5.4);
          if (!ui.replayMode) haptic([35, 25, 45]);
          sfx.playKO(ev.type === 'xtreme');
        } else if (ev.type === 'scrape') {
          scene.emitSparks(ev.x * WORLD_SCALE, 0.04, ev.z * WORLD_SCALE, 0.42, 0xfbbf24);
          sfx.playScrape();
        }
      }

      // Show Finish Banner cleanly at exact finish time
      if (!bannerShown && ui.playbackTime >= sim.duration) {
        bannerShown = true;
        showFinishBanner(sim);
      }

      applyPlaybackFrameAt(ui.playbackTime);
      updateTauntBubbles(now);

      if (ui.playbackTime >= sim.totalReplayDuration) {
        if (ui.replayMode) {
          ui.playbackTime = 0;
          ui.lastEventIdx = 0;
          bannerShown = false;
          dom.banner.classList.add('hidden');
          applyPlaybackFrameAt(0);
        } else {
          stopPlaybackLoop();
          sfx.stopSpinHum();
          setTimeout(() => {
            dom.banner.classList.add('hidden');
            finalizeRoundAndShowModal();
          }, 550);
          return;
        }
      }
    }

    ui.rafId = requestAnimationFrame(step);
  };

  ui.rafId = requestAnimationFrame(step);
}

function stopPlaybackLoop() {
  if (ui.rafId) {
    cancelAnimationFrame(ui.rafId);
    ui.rafId = null;
  }
  sfx.stopSpinHum();
}

function applyPlaybackFrameAt(timeSec) {
  const sim = ui.simResult;
  if (!sim || !sim.frames.length) return;
  const idx = Math.min(sim.frames.length - 1, Math.max(0, Math.floor(timeSec * 60)));
  const frame = sim.frames[idx];
  scene.applyBattleFrame(frame, ui.matchContext.stadiumId);

  // Update HUD Telemetry (mirror p1/p2 on Live PvP Guest screen so YOUR RPM & Lock always track YOUR Bey!)
  const ctx = ui.matchContext;
  const isPvpGuest = Boolean(ctx?.isLivePvp && !ctx?.isHost);
  const myFrame = isPvpGuest && frame.p2 ? frame.p2 : frame.p1;
  const oppFrame = isPvpGuest ? frame.p1 : frame.p2;
  const rpmEl = document.getElementById('hud-rpm');
  const timeEl = document.getElementById('hud-time');
  if (rpmEl) rpmEl.innerHTML = `${myFrame.rpm.toLocaleString()}<small>RPM</small>`;
  if (timeEl) timeEl.innerHTML = `${Math.min(timeSec, sim.duration).toFixed(2)}<small>s</small>`;

  const updateLock = (barId, txtId, pctDmg) => {
    const rem = Math.max(0, 100 - pctDmg);
    const bar = document.getElementById(barId);
    const txt = document.getElementById(txtId);
    if (bar) {
      bar.style.width = `${rem}%`;
      bar.className = rem <= 30 ? 'danger' : rem <= 60 ? 'mid' : '';
    }
    if (txt) txt.textContent = `LOCK ${rem}%`;
  };
  updateLock('hud-p1-bar', 'hud-p1-lock', myFrame.burstPct);
  if (oppFrame) updateLock('hud-p2-bar', 'hud-p2-lock', oppFrame.burstPct);

  const scrub = document.getElementById('rep-scrub');
  if (scrub) scrub.value = Math.min(timeSec, sim.totalReplayDuration).toFixed(2);

  if (!ui.playbackPaused) {
    sfx.updateSpinHum(Math.max(frame.p1.rpm, frame.p2 ? frame.p2.rpm : 0));
  }
}

function showFinishBanner(sim) {
  const keyMap = {
    xtreme: 'fin_xtreme',
    burst: 'fin_burst',
    over: 'fin_over',
    spin: 'fin_spin',
    draw: 'fin_draw',
    solo: 'fin_solo',
  };
  const label = t(keyMap[sim.finishType] || 'fin_spin');
  const ptsTxt = sim.points > 0 ? ` +${sim.points}` : '';
  dom.banner.textContent = `${label}${ptsTxt}`;
  dom.banner.classList.toggle('win', sim.winner === 1 || sim.solo);
  dom.banner.classList.remove('hidden');
}

function finalizeRoundAndShowModal() {
  const ctx = ui.matchContext;
  const sim = ui.simResult;
  let earnedCredits = 0;
  let earnedPoints = 0;

  // Record stadium benchmarks
  if (!state.records[ctx.stadiumId]) state.records[ctx.stadiumId] = {};
  if (sim.solo) {
    const soloScaled = +sim.duration.toFixed(1);
    if (!state.records[ctx.stadiumId].bestSoloSec || soloScaled > state.records[ctx.stadiumId].bestSoloSec) {
      state.records[ctx.stadiumId].bestSoloSec = soloScaled;
      earnedCredits += 15;
    }
    earnedCredits += 10;
  } else {
    if (sim.winner === 1) {
      ctx.p1Score += sim.points;
      if (sim.finishType === 'xtreme') state.stats.xtreme++;
      if (sim.finishType === 'burst') state.stats.burst++;
      if (sim.finishType === 'over') state.stats.over++;
      if (sim.finishType === 'spin') state.stats.spin++;
      if ((sim.finishType === 'xtreme' || sim.finishType === 'over' || sim.finishType === 'burst') &&
          (!state.records[ctx.stadiumId].fastestKoSec || sim.duration < state.records[ctx.stadiumId].fastestKoSec)) {
        state.records[ctx.stadiumId].fastestKoSec = sim.duration;
      }
    } else if (sim.winner === 2) {
      ctx.p2Score += sim.points;
    }

    const matchOver = ctx.p1Score >= ctx.targetScore || ctx.p2Score >= ctx.targetScore;
    if (matchOver) {
      const playerWon = ctx.p1Score >= ctx.targetScore;
      if (ctx.rival && ctx.rival.id !== 'friend_code' && ctx.rival.id !== 'local_p2') {
        if (!state.h2h[ctx.rival.id]) state.h2h[ctx.rival.id] = { wins: 0, losses: 0 };
        state.h2h[ctx.rival.id].name = ctx.rival.name;
        state.h2h[ctx.rival.id].number = ctx.rival.number;
        if (playerWon) state.h2h[ctx.rival.id].wins++;
        else state.h2h[ctx.rival.id].losses++;
      }
      const isFinalCupStage = !ctx.bracket || ctx.bracketStage >= ctx.bracket.length - 1;
      if (playerWon) {
        state.stats.wins++;
        earnedCredits += ctx.isLocal2P ? 15 : 35;
        earnedPoints += ctx.isLocal2P ? 0 : 25;
        if (ctx.rival && !state.rivalsBeaten.includes(ctx.rival.id) && ctx.rival.id !== 'friend_code' && ctx.rival.id !== 'local_p2') {
          state.rivalsBeaten.push(ctx.rival.id);
          earnedCredits += ctx.rival.reward;
        }
        if (ctx.cupId && isFinalCupStage && !state.cupsWon.includes(ctx.cupId)) {
          const cup = byId(CUPS, ctx.cupId);
          state.cupsWon.push(ctx.cupId);
          earnedCredits += cup.reward;
          earnedPoints += cup.points;
        }
        if (ctx.isDeck3v3) {
          earnedCredits += 40;
          earnedPoints += 20;
        }
        if (ctx.weekly && !state.weeklyCleared) {
          state.weeklyCleared = true;
          earnedCredits += WEEKLY_CHALLENGE.reward;
          earnedPoints += WEEKLY_CHALLENGE.points;
        }
      } else {
        state.stats.losses++;
        earnedCredits += 10; // Never lose credits — always reward match effort
        earnedPoints += 5;
      }

      state.history.unshift({
        win: playerWon,
        rival: ctx.rival ? ctx.rival.name : 'Solo',
        stadium: byId(STADIUMS, ctx.stadiumId).name,
        finish: sim.finishType.toUpperCase(),
        duration: sim.duration,
        score: `${ctx.p1Score}–${ctx.p2Score}`,
      });
      state.history = state.history.slice(0, 20);

      // Submit Online Ranked Match ELO cleanly to Supabase + zero-DB-load Realtime Broadcast!
      if (ctx.isOnlineRanked && isOnlineConfigured()) {
        ctx.lastEloResult = null;
        const activeCombo = buildAutoName(ctx.playerBuild);
        _pendingRankedSubmit = submitRankedMatchResult({
          opponentId: ctx.rival?.onlineId || null,
          opponentName: ctx.rival?.name || 'RIVAL',
          opponentElo: ctx.rival?.elo || 1000,
          mode: ctx.onlineMode || 'ranked_ghost',
          stadiumId: ctx.stadiumId,
          p1Score: ctx.p1Score,
          p2Score: ctx.p2Score,
          winner: playerWon ? 1 : 2,
          finishType: sim.finishType,
        }).then((res) => {
          _pendingRankedSubmit = null;
          if (res) {
            ctx.lastEloResult = res;
            const creds = getOnlineCreds();
            const liveRow = {
              id: creds.bladerId,
              name: state.profile.name,
              number: state.profile.number,
              city: state.profile.city,
              elo: res.elo,
              wins: res.wins,
              losses: res.losses,
              best_combo: activeCombo,
            };
            ui.leaderboard = patchLeaderboardRows(ui.leaderboard, liveRow);
            ui.lastLiveRowId = creds.bladerId;
            state.lastSeenRankPos = res.rank_pos;
            saveState(state);
            broadcastLeaderboardUpdate(liveRow);
            if (ui.screen === 'ranks') renderRanks();
            const badge = document.getElementById('res-elo-badge');
            if (badge) {
              const sign = res.elo_delta >= 0 ? '+' : '';
              badge.textContent = `${sign}${res.elo_delta} ELO → ${res.elo} (#${res.rank_pos} GLOBAL)`;
              badge.style.color = res.elo_delta >= 0 ? 'var(--good)' : 'var(--red)';
            }
          }
        });
      }
    }
  }

  state.credits += earnedCredits;
  state.seasonPoints += earnedPoints;
  ctx.lastEarnedCredits = earnedCredits;
  ctx.lastEarnedPoints = earnedPoints;
  saveState(state);
  scheduleCloudSave({ immediate: true });
  syncHeader();
  renderBattleHud();
  showRoundResultModal();
}

function showRoundResultModal() {
  const ctx = ui.matchContext;
  const sim = ui.simResult;
  const matchOver = sim.solo || ctx.p1Score >= ctx.targetScore || ctx.p2Score >= ctx.targetScore;
  const playerWon = sim.solo ? true : ctx.p1Score >= ctx.targetScore;
  const canAdvanceBracket = Boolean(matchOver && playerWon && ctx.bracket && ctx.bracketStage < ctx.bracket.length - 1);
  const nextStageLabel = ctx.bracketStage === 0 ? 'SEMIFINAL' : 'FINAL';

  const finTitle = t(`fin_${sim.finishType}`);
  const headerText = sim.solo
    ? t('fin_solo')
    : matchOver
      ? `${playerWon ? t('you_win') : t('you_lose')} · ${ctx.p1Score}–${ctx.p2Score}`
      : `${finTitle} (${ctx.p1Score}–${ctx.p2Score})`;

  // Run Counterfactual Setup Advisor whenever player loses a round (disabled in Live PvP to keep Host/Guest deterministic!)
  let advisorHtml = '';
  const advisorRivalBuild = ctx.activeRivalBuild || ctx.rival?.build;
  if (!sim.solo && !ctx.isLivePvp && sim.winner === 2 && advisorRivalBuild) {
    const fixes = runSetupAdvisor(ctx.playerBuild, advisorRivalBuild, ctx.stadiumId, sim.seed, state.owned);
    if (fixes.length) {
      advisorHtml = `
        <div class="advisor-box">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <strong style="color:var(--yellow);text-transform:uppercase;font-size:13px;letter-spacing:0.05em">${t('advisor_title')}</strong>
            <span style="font-size:12px;color:var(--soft)">${t('advisor_sub')}</span>
          </div>
          ${fixes.map((f, idx) => `
            <div class="advisor-row">
              <div>
                <div style="font-weight:700;font-size:14px">${f.label}</div>
                <div style="font-size:12px;color:var(--good)">→ ${f.finishType.toUpperCase()} (+${f.points}) in ${f.duration}s ${f.cost > 0 ? `· ${f.cost} CR` : '· Free'}</div>
              </div>
              <button type="button" class="buy-inline-btn" data-fix="${idx}" ${state.credits >= f.cost ? '' : 'disabled'}>${t('apply_fix')}</button>
            </div>`).join('')}
        </div>`;
      ctx._advisorFixes = fixes;
    }
  }

  const eloRes = ctx.lastEloResult;
  const eloBadgeHtml = ctx.isOnlineRanked && matchOver
    ? (eloRes
        ? `<span class="status-chip" id="res-elo-badge" style="font-weight:800;color:${eloRes.elo_delta >= 0 ? 'var(--good)' : 'var(--red)'}">${eloRes.elo_delta >= 0 ? '+' : ''}${eloRes.elo_delta} ELO → ${eloRes.elo} (#${eloRes.rank_pos} GLOBAL)</span>`
        : `<span class="status-chip" id="res-elo-badge" style="font-weight:800;color:var(--cyan)">SYNCING ELO...</span>`)
    : '';

  openModal(headerText, `
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px">
      <span class="status-chip ${sim.winner === 1 ? 'fitted' : ''}">${finTitle} ${sim.points > 0 ? `+${sim.points} PTS` : ''}</span>
      ${eloBadgeHtml}
      ${ctx.lastEarnedCredits ? `<span class="price-tag">+${ctx.lastEarnedCredits} CR ${ctx.lastEarnedPoints ? `· +${ctx.lastEarnedPoints} SEASON PTS` : ''}</span>` : ''}
    </div>
    <div class="result-grid${sim.stats.p1SpinStolen > 0 ? ' four' : ''}">
      <div class="result-stat"><span>DURATION</span><strong>${sim.duration}s</strong></div>
      <div class="result-stat"><span>PEAK HIT</span><strong>${sim.stats.p1PeakHit} m/s</strong></div>
      <div class="result-stat"><span>X-DASHES</span><strong>${sim.stats.p1XDashes}</strong></div>
      ${sim.stats.p1SpinStolen > 0 ? `<div class="result-stat"><span>SPIN STEAL</span><strong style="color:var(--cyan)">+${sim.stats.p1SpinStolen}</strong></div>` : ''}
    </div>
    ${advisorHtml}
    <div class="foot-secondary">
      <button type="button" class="sub-btn" id="res-replay">${iconSvg('play', 16)}<span>${t('watch_replay')}</span></button>
      <button type="button" class="sub-btn" id="res-video">${iconSvg('video', 16)}<span>${t('make_video')}</span></button>
    </div>
    <div style="display:flex;flex-direction:column;gap:8px">
      ${!matchOver
        ? `<button type="button" class="cta" id="res-next"><span>${t('next_round')}</span>${iconSvg('chevronRight', 24)}</button>`
        : canAdvanceBracket
          ? `<button type="button" class="cta" id="res-bracket-next"><span>${t('next_bracket')} (${nextStageLabel})</span>${iconSvg('chevronRight', 24)}</button>`
          : (ctx.isOnlineRanked && !ctx.isLivePvp)
            ? `<button type="button" class="cta" id="res-next-ranked"><span>${state.settings.lang === 'id' ? 'CARI LAWAN RANKED BARU' : 'FIND NEXT RANKED OPPONENT'}</span>${iconSvg('swords', 22)}</button>
               <button type="button" class="sub-btn" id="res-rematch" style="height:40px">${iconSvg('reset', 16)}<span>${t('rematch')}</span></button>`
            : `<button type="button" class="cta" id="res-rematch"><span>${t('rematch')}</span>${iconSvg('reset', 22)}</button>`}
      <button type="button" class="sub-btn" id="res-garage" style="height:44px">${t('back_garage')}</button>
    </div>
  `, false);

  dom.modalBox.querySelectorAll('[data-fix]').forEach((btn) => {
    btn.onclick = () => {
      const fix = ctx._advisorFixes[Number(btn.dataset.fix)];
      if (!fix || state.credits < fix.cost) return;
      if (fix.cost > 0 && fix.partId) {
        state.credits -= fix.cost;
        if (!state.owned[fix.partType].includes(fix.partId)) state.owned[fix.partType].push(fix.partId);
      }
      const slot = getActiveSlotBuild();
      Object.assign(slot, fix.patch);
      slot.name = buildAutoName(slot);
      Object.assign(ctx.playerBuild, fix.patch);
      saveState(state);
      scheduleCloudSave();
      syncHeader();
      // Keep current match score when mid-match; only reset 0-0 if match already ended!
      if (matchOver) {
        ctx.p1Score = 0;
        ctx.p2Score = 0;
        ctx.round = 1;
      } else {
        ctx.round += 1;
      }
      launchRound();
    };
  });

  document.getElementById('res-replay').onclick = () => {
    closeModal();
    ui.replayMode = true;
    ui.playbackTime = 0;
    ui.playbackSpeed = 0.5;
    ui.playbackPaused = false;
    ui.lastEventIdx = 0;
    renderBattleHud();
    startPlaybackLoop();
  };

  document.getElementById('res-video').onclick = () => recordReplayVideo();

  const nextBtn = document.getElementById('res-next');
  if (nextBtn) {
    nextBtn.onclick = () => {
      ctx.round += 1;
      if (ctx.isLivePvp && ctx.isHost) ui.pvpSession?.broadcastNextRound(ctx.round);
      launchRound();
    };
  }
  const brNextBtn = document.getElementById('res-bracket-next');
  if (brNextBtn) {
    brNextBtn.onclick = () => {
      ctx.bracketStage += 1;
      ctx.rival = ctx.bracket[ctx.bracketStage];
      ctx.p1Score = 0;
      ctx.p2Score = 0;
      ctx.round = 1;
      launchRound();
    };
  }
  const nextRankedBtn = document.getElementById('res-next-ranked');
  if (nextRankedBtn) {
    nextRankedBtn.onclick = async () => {
      sfx.playClick();
      nextRankedBtn.disabled = true;
      closeModal();
      await startRankedOnlineMatch();
    };
  }
  const remBtn = document.getElementById('res-rematch');
  if (remBtn) {
    remBtn.onclick = () => {
      if (ctx.bracket) {
        ctx.bracketStage = 0;
        ctx.rival = ctx.bracket[0];
      }
      ctx.p1Score = 0;
      ctx.p2Score = 0;
      ctx.round = 1;
      ctx.lastEloResult = null;
      if (ctx.isLivePvp && ctx.isHost) ui.pvpSession?.broadcastNextRound(1);
      launchRound();
    };
  }
  document.getElementById('res-garage').onclick = () => exitBattle();
}

function recordReplayVideo() {
  if (ui.recordingMedia || !scene.canvas.captureStream || typeof MediaRecorder === 'undefined') return;
  const mime = ['video/webm;codecs=vp9', 'video/webm', 'video/mp4']
    .find((m) => typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(m)) || '';
  let recorder;
  try {
    const stream = scene.canvas.captureStream(30);
    recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
  } catch {
    return;
  }
  closeModal();
  ui.recordingMedia = true;
  ui.replayMode = true;
  ui.playbackTime = 0;
  ui.playbackSpeed = 1;
  ui.playbackPaused = false;
  ui.lastEventIdx = 0;
  renderBattleHud();

  const outType = mime.includes('mp4') ? 'video/mp4' : 'video/webm';
  const ext = outType === 'video/mp4' ? 'mp4' : 'webm';
  const chunks = [];
  recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  recorder.onstop = () => {
    ui.recordingMedia = false;
    const blob = new Blob(chunks, { type: outType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `shoot-beyblade-${Date.now()}.${ext}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    showRoundResultModal();
  };

  try {
    recorder.start();
  } catch {
    ui.recordingMedia = false;
    showRoundResultModal();
    return;
  }
  startPlaybackLoop();
  const ms = Math.min(12000, Math.max(1500, Math.round(ui.simResult.totalReplayDuration * 1000)));
  setTimeout(() => {
    stopPlaybackLoop();
    if (recorder.state !== 'inactive') recorder.stop();
  }, ms);
}

function exitBattle() {
  stopPlaybackLoop();
  clearTauntBubbles();
  ui.battling = false;
  ui.replayMode = false;
  dom.countdown.classList.add('hidden');
  dom.ripcord.classList.add('hidden');
  dom.banner.classList.add('hidden');
  document.body.classList.remove('battling');
  closeModal();
  scene.resize();
  switchScreen('garage');
}

// ============================================================================
// MODALS (Starter Onboarding, Paint Studio, Quick Build, Setups, Profile, Settings)
// ============================================================================
function openModal(title, bodyHtml, closable = true) {
  dom.modalBox.innerHTML = `
    <div class="modal-head">
      <h2>${title}</h2>
      ${closable ? `<button class="icon-btn" type="button" id="modal-close" aria-label="Close">${iconSvg('close', 18)}</button>` : ''}
    </div>
    <div class="modal-body">${bodyHtml}</div>
  `;
  dom.modalBackdrop.classList.remove('hidden');
  const cl = document.getElementById('modal-close');
  if (cl) cl.onclick = () => closeModal();
  dom.modalBackdrop.onclick = (e) => {
    if (closable && e.target === dom.modalBackdrop) closeModal();
  };
}

function closeModal() {
  dom.modalBackdrop.classList.add('hidden');
  if (!state.onboarded && !ui.battling) {
    setTimeout(() => {
      if (!state.onboarded && dom.modalBackdrop.classList.contains('hidden')) openStarterOnboardingModal();
    }, 60);
  }
}

function openStarterOnboardingModal() {
  const lang = state.settings.lang;
  let chosen = STARTER_KITS[0].id;

  const draw = () => {
    openModal(lang === 'id' ? 'PILIH BEYBLADE AWAL' : 'CHOOSE YOUR STARTER BEY', `
      <div style="display:grid;grid-template-columns:1fr 110px;gap:10px">
        <div>
          <div class="section-label"><span>BLADER NAME</span></div>
          <input class="input-field" id="ob-name" value="${esc(state.profile.name)}" maxlength="14" />
        </div>
        <div>
          <div class="section-label"><span>NUMBER</span></div>
          <input class="input-field" id="ob-num" value="${esc(state.profile.number)}" maxlength="2" />
        </div>
      </div>
      <div class="kit-grid">
        ${STARTER_KITS.map((k) => `
          <button type="button" class="info-card clickable ${chosen === k.id ? 'on' : ''}" data-pick-kit="${k.id}">
            <div class="info-card-head">
              <strong>${k.name}</strong>
              <span class="type-badge ${k.type}" style="font-size:11px;padding:1px 5px">${k.type}</span>
            </div>
            <p>${k.summary[lang]}</p>
          </button>`).join('')}
      </div>
      <button type="button" class="cta" id="ob-start"><span>${lang === 'id' ? 'MULAI DI GARAGE' : 'ENTER GARAGE'}</span>${iconSvg('chevronRight', 24)}</button>
      ${isOnlineConfigured() ? `<button type="button" class="sub-btn" style="height:40px" id="ob-login">${iconSvg('user', 16)}<span>${lang === 'id' ? 'Sudah punya akun? Lanjut Login Cloud (Kode Sync / PIN)' : 'Returning player? Restore Cloud Account'}</span></button>` : ''}
    `, false);

    dom.modalBox.querySelectorAll('[data-pick-kit]').forEach((b) => {
      b.onclick = () => {
        sfx.playClick();
        chosen = b.dataset.pickKit;
        scene.setGarageBey(createBuildFromKit(chosen), document.getElementById('ob-num').value || '01');
        draw();
      };
    });

    const obLogin = document.getElementById('ob-login');
    if (obLogin) {
      obLogin.onclick = () => openProfileModal(true);
    }

    document.getElementById('ob-start').onclick = () => {
      sfx.playRipcord();
      state.profile.name = (document.getElementById('ob-name').value.trim() || 'BLADER').toUpperCase();
      state.profile.number = (document.getElementById('ob-num').value.replace(/\D/g, '') || '01').padStart(2, '0');
      state.slots[0] = createBuildFromKit(chosen);
      state.activeSlot = 0;
      state.onboarded = true;
      saveState(state);
      const b0 = getActiveSlotBuild();
      syncMyBladerProfile(state.profile, b0, buildAutoName(b0), state).catch(() => {});
      closeModal();
      scene.setGarageBey(b0, state.profile.number);
      render();
    };
  };
  draw();
}

function randomizeOwnedCombo() {
  sfx.playRipcord();
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const slot = getActiveSlotBuild();
  slot.blade = pick(state.owned.blade);
  slot.ratchet = pick(state.owned.ratchet);
  slot.bit = pick(state.owned.bit);
  slot.launcher = pick(state.owned.launcher);
  slot.mod = pick(state.owned.mod);
  slot.launchPower = 84 + Math.floor(Math.random() * 17);
  slot.launchTilt = 4 + Math.floor(Math.random() * 18);
  slot.launchPos = pick(['inner', 'mid', 'outer']);
  const bl = byId(BLADES, slot.blade);
  const aura = pick(AURA_COLORS).hex;
  slot.paint = {
    ...slot.paint,
    metal: bl.defaultPaint.metal,
    accent: bl.defaultPaint.accent,
    core: bl.defaultPaint.core,
    ratchet: byId(RATCHETS, slot.ratchet).color,
    bit: byId(BITS, slot.bit).color,
    aura,
  };
  slot.name = buildAutoName(slot);
  ui.previewBuild = null;
  saveState(state);
  scene.setGarageBey(slot, state.profile.number);
  render();
}

function openBuildCardModal() {
  const build = getDisplayedGarageBuild();
  const tel = evaluateGarageTelemetry(build, ui.selectedStadium);
  const fullName = buildAutoName(build);
  const code = encodeDuelCode(build, state.profile);
  const bl = byId(BLADES, build.blade);
  const rt = byId(RATCHETS, build.ratchet);
  const bt = byId(BITS, build.bit);

  // Render crisp 960x540 Motorsport Collector Card PNG
  const W = 960;
  const H = 540;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');

  // Deep navy carbon backdrop
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#0a0d16');
  bg.addColorStop(0.55, '#0f172a');
  bg.addColorStop(1, '#080b12');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle racing diagonal accent bar
  ctx.fillStyle = '#ffd21a';
  ctx.fillRect(0, 0, 12, H);

  // Live 3D WebGL Beyblade snapshot cropped into left showcase frame
  const snap = scene.captureSnapshot();
  const frameX = 34;
  const frameY = 74;
  const frameW = 430;
  const frameH = 392;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(frameX, frameY, frameW, frameH, 8);
  ctx.clip();
  ctx.fillStyle = '#070a12';
  ctx.fillRect(frameX, frameY, frameW, frameH);
  if (snap && snap.width > 0 && snap.height > 0) {
    const side = Math.min(snap.width, snap.height) * 0.78;
    const sx = Math.max(0, (snap.width - side) * 0.5);
    const sy = Math.max(0, (snap.height - side) * 0.62);
    ctx.drawImage(snap, sx, sy, side, side, frameX, frameY, frameW, frameH);
  }
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,210,26,0.45)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(frameX, frameY, frameW, frameH, 8);
  ctx.stroke();

  // Top Header Brand & Blader Tag
  ctx.fillStyle = '#ffd21a';
  ctx.font = 'italic 800 30px "Barlow Condensed", Arial, sans-serif';
  ctx.fillText('SHOOT!', 34, 48);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '700 13px "Barlow", Arial, sans-serif';
  ctx.fillText('BEYBLADE X REAL SIMULATOR · OFFICIAL BUILD CARD', 124, 46);

  ctx.fillStyle = '#182033';
  ctx.beginPath();
  ctx.roundRect(W - 224, 20, 190, 34, 4);
  ctx.fill();
  ctx.fillStyle = '#ffd21a';
  ctx.font = 'italic 800 18px "Barlow Condensed", Arial, sans-serif';
  ctx.fillText(`#${state.profile.number}`, W - 210, 43);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 16px "Barlow", Arial, sans-serif';
  ctx.fillText(state.profile.name.slice(0, 12), W - 168, 43);

  // Right Side: Combo Hero Title + Type Pill + Part Breakdown
  const rx = 492;
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'italic 800 44px "Barlow Condensed", Arial, sans-serif';
  ctx.fillText(fullName.toUpperCase().slice(0, 22), rx, 118);

  const typeColors = { ATTACK: '#38bdf8', STAMINA: '#ffd21a', DEFENSE: '#34d399', BALANCE: '#ff4a3d' };
  const tCol = typeColors[tel.specs.type] || '#ffd21a';
  ctx.fillStyle = `${tCol}22`;
  ctx.strokeStyle = tCol;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(rx, 132, 120, 26, 3);
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = tCol;
  ctx.font = '700 13px "Barlow", Arial, sans-serif';
  ctx.fillText(`${tel.specs.type} · ${bl.subSystem}`, rx + 12, 150);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '600 14px "Barlow", Arial, sans-serif';
  ctx.fillText(`${bl.code} ${bl.name}  ·  ${rt.name}  ·  ${bt.name}`, rx, 184);

  // 4 Telemetry Stat Bars
  const stats = [
    [t('stat_attack').toUpperCase(), `${tel.impactSpeed} ${t('unit_attack')}`, tel.bars.impact, '#ffd21a'],
    [t('stat_stamina').toUpperCase(), `${tel.soloSpinSec} ${t('unit_stamina')}`, tel.bars.stamina, '#38bdf8'],
    [t('stat_defense').toUpperCase(), `${tel.koDefense} ${t('unit_defense')}`, tel.bars.defense, '#34d399'],
    [t('stat_burst').toUpperCase(), `${tel.burstLock}${t('unit_burst')}`, tel.bars.burst, '#ff4a3d'],
  ];
  stats.forEach(([lbl, val, pct, col], i) => {
    const sy = 212 + i * 52;
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 12px "Barlow", Arial, sans-serif';
    ctx.fillText(lbl, rx, sy);
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'italic 800 22px "Barlow Condensed", Arial, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(val, W - 36, sy + 2);
    ctx.textAlign = 'left';

    ctx.fillStyle = '#182033';
    ctx.fillRect(rx, sy + 10, W - 36 - rx, 10);
    ctx.fillStyle = col;
    ctx.fillRect(rx, sy + 10, Math.max(12, (W - 36 - rx) * Math.min(1, pct)), 10);
  });

  // Spec footer row
  ctx.fillStyle = '#141c2f';
  ctx.beginPath();
  ctx.roundRect(rx, 424, W - 36 - rx, 42, 4);
  ctx.fill();
  ctx.fillStyle = '#cbd5e1';
  ctx.font = '700 13px "Barlow", Arial, sans-serif';
  ctx.fillText(`MASS ${tel.specs.mass}g   ·   HEIGHT ${tel.specs.height}mm   ·   RPM ${tel.specs.launchRpm.toLocaleString()}   ·   X-DASH ${tel.specs.xDashRate}%`, rx + 14, 450);

  // Playable Duel Code footer strip
  ctx.fillStyle = '#090d16';
  ctx.fillRect(34, 484, W - 68, 36);
  ctx.strokeStyle = '#243049';
  ctx.strokeRect(34, 484, W - 68, 36);
  ctx.fillStyle = '#ffd21a';
  ctx.font = '700 13px monospace';
  ctx.fillText(`DUEL CODE: ${code.slice(0, 66)}`, 48, 507);

  const dataUrl = c.toDataURL('image/png');
  const safeFile = `${fullName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-card.png`;

  openModal(t('share_card'), `
    <img src="${dataUrl}" alt="${fullName} Build Card" style="width:100%;border-radius:4px;border:1px solid var(--edge);display:block" />
    <div class="foot-secondary">
      <a class="cta" style="min-height:46px;font-size:19px;text-decoration:none" href="${dataUrl}" download="${safeFile}">
        <span>${t('download_png')}</span>
        ${iconSvg('save', 20)}
      </a>
      <button type="button" class="sub-btn" style="height:46px" id="btn-card-copy">${iconSvg('share', 16)}<span>${t('copy_code')}</span></button>
    </div>
  `);
  document.getElementById('btn-card-copy').onclick = () => {
    navigator.clipboard?.writeText(code).catch(() => {});
    const b = document.getElementById('btn-card-copy');
    if (b) b.innerHTML = `${iconSvg('check', 16)}<span>COPIED!</span>`;
  };
}

function openPaintModal() {
  const b = getActiveSlotBuild();
  const activeBlade = byId(BLADES, b.blade);
  const draw = () => {
    const swatchRow = (key, label) => `
      <div>
        <div class="section-label"><span>${label}</span></div>
        <div class="swatch-row">
          ${PAINT_SWATCHES.map((col) => `<button type="button" class="swatch ${b.paint[key] === col ? 'on' : ''}" style="background:${col}" data-p="${key}:${col}" aria-label="${label} ${col}"></button>`).join('')}
        </div>
      </div>`;
    const cxHtml = activeBlade.subSystem === 'CX' ? `
      <div>
        <div class="section-label"><span>${t('cx_assist_label')}</span><span>CUSTOM LINE</span></div>
        <div class="choice-grid">
          ${CX_ASSISTS.map((ax) => `<button type="button" class="choice-btn ${(b.cxAssist || 'slash') === ax.id ? 'on' : ''}" data-cx="${ax.id}">${ax.name}</button>`).join('')}
        </div>
      </div>` : '';
    openModal(t('paint_stickers'), `
      ${cxHtml}
      <div>
        <div class="section-label"><span>${t('aura_color')}</span></div>
        <div class="choice-grid">
          ${AURA_COLORS.map((a) => `
            <button type="button" class="aura-chip ${(b.paint.aura || '#ffd21a').toLowerCase() === a.hex.toLowerCase() ? 'on' : ''}" data-aura="${a.hex}">
              <span class="aura-dot" style="background:${a.hex};color:${a.hex}"></span><span>${a.name}</span>
            </button>`).join('')}
        </div>
      </div>
      ${swatchRow('metal', 'BLADE METAL / COAT')}
      ${swatchRow('accent', 'BLADE ACCENT & FIN')}
      ${swatchRow('ratchet', 'RATCHET COLOR')}
      ${swatchRow('bit', 'BIT COLOR')}
      <div>
        <div class="section-label"><span>GEAR CHIP EMBLEM</span></div>
        <div class="choice-grid">
          ${EMBLEMS.map((em) => `<button type="button" class="choice-btn ${((b.paint.customEmblem ? b.paint.emblem : 'avatar') === em) ? 'on' : ''}" data-em="${em}">${em.toUpperCase()}</button>`).join('')}
        </div>
      </div>
    `);
    dom.modalBox.querySelectorAll('[data-cx]').forEach((btn) => {
      btn.onclick = () => {
        b.cxAssist = btn.dataset.cx;
        saveState(state);
        scene.setGarageBey(b, state.profile.number);
        renderGarage();
        draw();
      };
    });
    dom.modalBox.querySelectorAll('[data-aura]').forEach((btn) => {
      btn.onclick = () => {
        b.paint.aura = btn.dataset.aura;
        saveState(state);
        scene.setGarageBey(b, state.profile.number);
        draw();
      };
    });
    dom.modalBox.querySelectorAll('[data-p]').forEach((btn) => {
      btn.onclick = () => {
        const [k, c] = btn.dataset.p.split(':');
        b.paint[k] = c;
        saveState(state);
        scene.setGarageBey(b, state.profile.number);
        draw();
      };
    });
    dom.modalBox.querySelectorAll('[data-em]').forEach((btn) => {
      btn.onclick = () => {
        b.paint.emblem = btn.dataset.em;
        b.paint.customEmblem = btn.dataset.em !== 'avatar';
        saveState(state);
        scene.setGarageBey(b, state.profile.number);
        draw();
      };
    });
  };
  draw();
}

function openQuickBuildModal() {
  openModal(t('quick_build'), `
    <div class="card-list" style="padding:0">
      ${QUICK_BUILDS.map((q, idx) => {
        const missingCost = ['blade', 'ratchet', 'bit', 'launcher', 'mod'].reduce((sum, cat) => {
          const catalog = { blade: BLADES, ratchet: RATCHETS, bit: BITS, launcher: LAUNCHERS, mod: TUNING_MODS }[cat];
          const field = cat === 'mod' ? 'mod' : cat;
          const id = q.build[field];
          return sum + (isPartOwned(state, cat, id) ? 0 : byId(catalog, id).price);
        }, 0);
        return `
          <button type="button" class="info-card clickable" data-qb="${idx}" ${state.credits >= missingCost ? '' : 'disabled style="opacity:0.55"'}>
            <div class="info-card-head">
              <strong>${q.name}</strong>
              <span class="price-tag">${missingCost > 0 ? `${missingCost} CR` : t('owned')}</span>
            </div>
            <p>Launch ${q.build.launchPower}% · Tilt ${q.build.launchTilt}° · ${q.build.launchPos.toUpperCase()}</p>
          </button>`;
      }).join('')}
    </div>
  `);
  dom.modalBox.querySelectorAll('[data-qb]').forEach((btn) => {
    btn.onclick = () => {
      const q = QUICK_BUILDS[Number(btn.dataset.qb)];
      const cats = [['blade', BLADES], ['ratchet', RATCHETS], ['bit', BITS], ['launcher', LAUNCHERS], ['mod', TUNING_MODS]];
      let cost = 0;
      cats.forEach(([c, list]) => { if (!isPartOwned(state, c, q.build[c])) cost += byId(list, q.build[c]).price; });
      if (state.credits < cost) return;
      state.credits -= cost;
      cats.forEach(([c]) => { if (!state.owned[c].includes(q.build[c])) state.owned[c].push(q.build[c]); });
      const slot = getActiveSlotBuild();
      Object.assign(slot, q.build);
      const bl = byId(BLADES, slot.blade);
      slot.paint = { ...slot.paint, metal: bl.defaultPaint.metal, accent: bl.defaultPaint.accent, core: bl.defaultPaint.core, ratchet: byId(RATCHETS, slot.ratchet).color, bit: byId(BITS, slot.bit).color };
      slot.name = buildAutoName(slot);
      saveState(state);
      closeModal();
      scene.setGarageBey(slot, state.profile.number);
      render();
    };
  });
}

function openMySetupsModal() {
  const cur = getActiveSlotBuild();
  const draw = () => {
    openModal(t('my_setups'), `
      <div style="display:flex;gap:8px">
        <input class="input-field" id="setup-name" value="${buildAutoName(cur)}" maxlength="28" />
        <button type="button" class="buy-inline-btn" style="padding:0 16px" id="btn-save-setup">SAVE</button>
      </div>
      <div class="card-list" style="padding:0">
        ${state.mySetups.length ? state.mySetups.map((s, i) => `
          <div class="advisor-row">
            <div>
              <strong>${esc(s.label)}</strong>
              <div style="font-size:12px;color:var(--soft)">${buildAutoName(s.build)} · Tilt ${s.build.launchTilt}°</div>
            </div>
            <div style="display:flex;gap:6px">
              <button type="button" class="buy-inline-btn" data-load-setup="${i}">LOAD</button>
              <button type="button" class="icon-btn" style="width:32px;height:32px" data-del-setup="${i}" aria-label="Delete">${iconSvg('close', 14)}</button>
            </div>
          </div>`).join('') : `<p style="margin:0;color:var(--soft)">No saved setups yet.</p>`}
      </div>
    `);
    document.getElementById('btn-save-setup').onclick = () => {
      const label = document.getElementById('setup-name').value.trim() || buildAutoName(cur);
      state.mySetups.unshift({ label, build: JSON.parse(JSON.stringify(cur)) });
      saveState(state);
      draw();
    };
    dom.modalBox.querySelectorAll('[data-load-setup]').forEach((b) => {
      b.onclick = () => {
        const s = state.mySetups[Number(b.dataset.loadSetup)];
        state.slots[state.activeSlot] = JSON.parse(JSON.stringify(s.build));
        saveState(state);
        closeModal();
        scene.setGarageBey(getActiveSlotBuild(), state.profile.number);
        render();
      };
    });
    dom.modalBox.querySelectorAll('[data-del-setup]').forEach((b) => {
      b.onclick = () => {
        state.mySetups.splice(Number(b.dataset.delSetup), 1);
        saveState(state);
        draw();
      };
    });
  };
  draw();
}

function openCreditsModal() {
  const idLang = state.settings.lang === 'id';
  openModal(t('credits_guide'), `
    <div class="info-card">
      <p style="color:var(--text);font-weight:700">${idLang ? 'Kalah tidak pernah mengurangi kredit.' : 'Losing a battle never deducts credits.'}</p>
      <p>• ${idLang ? 'Selesai Battle / Tes Spin' : 'Clean Finish / Spin Test'}: <strong style="color:var(--yellow)">+10 CR</strong></p>
      <p>• ${idLang ? 'Menang Pertandingan' : 'Match Victory'}: <strong style="color:var(--yellow)">+35 CR</strong></p>
      <p>• ${idLang ? 'Kalahkan Rival Klub Pertama Kali' : 'First Win vs Club Rival'}: <strong style="color:var(--yellow)">+50 – 180 CR</strong></p>
      <p>• ${idLang ? 'Juara Cup' : 'Cup Trophy Clear'}: <strong style="color:var(--yellow)">+150 – 450 CR</strong></p>
      <p>• ${idLang ? 'Weekly Budget Challenge' : 'Weekly Budget Challenge'}: <strong style="color:var(--yellow)">+200 CR</strong></p>
    </div>
  `);
}

function openProfileModal(focusRestore = false) {
  const tier = getRankTier(state.seasonPoints);
  const creds = getOnlineCreds();
  const idLang = state.settings.lang === 'id';

  const drawProfile = (statusMsg = '', statusErr = false) => {
    const curCreds = getOnlineCreds();
    openModal('BLADER PROFILE & CLOUD SYNC', `
      <div style="display:grid;grid-template-columns:1fr 90px;gap:10px">
        <div><div class="section-label"><span>NAME</span></div><input class="input-field" id="pr-name" value="${esc(state.profile.name)}" maxlength="14" /></div>
        <div><div class="section-label"><span>NUMBER</span></div><input class="input-field" id="pr-num" value="${esc(state.profile.number)}" maxlength="2" /></div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
        <div><div class="section-label"><span>CITY</span></div><input class="input-field" id="pr-city" value="${esc(state.profile.city)}" maxlength="24" /></div>
        <div><div class="section-label"><span>PIN CLOUD (4–8)</span></div><input class="input-field" id="pr-pin" type="password" placeholder="${curCreds.hasPin ? '•••• (Tersimpan)' : 'Opsional (4+ digit)'}" maxlength="12" /></div>
      </div>
      ${curCreds.syncCode ? `
        <div class="pvp-room-box" style="flex-direction:row;align-items:center;justify-content:space-between">
          <div>
            <div style="font-size:10px;color:var(--soft);font-weight:700">${idLang ? 'KODE SYNC AKUN (UNTUK LOGIN DI DEVICE LAIN)' : 'ACCOUNT SYNC CODE (FOR OTHER DEVICES)'}</div>
            <div class="pvp-code-badge" style="font-size:16px">${curCreds.syncCode}</div>
          </div>
          <button type="button" class="sub-btn" style="height:34px;padding:0 10px" id="pr-copy-sync">${iconSvg('share', 14)}<span>${idLang ? 'SALIN' : 'COPY'}</span></button>
        </div>` : ''}
      <div class="result-grid">
        <div class="result-stat"><span>ELO</span><strong style="color:var(--cyan)">${curCreds.elo}</strong></div>
        <div class="result-stat"><span>WINS</span><strong>${state.stats.wins}</strong></div>
        <div class="result-stat"><span>CUPS</span><strong>${state.cupsWon.length}/${CUPS.length}</strong></div>
      </div>
      ${ui.cloudAuthExpired ? `<p style="margin:0;font-size:12px;font-weight:700;color:var(--red)">${idLang ? 'Sesi cloud perangkat ini kedaluwarsa. Muat ulang akun via Kode Sync atau Nama + PIN di bawah.' : 'Device cloud session expired. Restore your account below via Sync Code or Name + PIN.'}</p>` : ''}
      ${statusMsg ? `<p style="margin:0;font-size:12px;font-weight:700;color:${statusErr ? 'var(--red)' : 'var(--good)'}">${statusMsg}</p>` : ''}
      <button type="button" class="cta" id="pr-save"><span>${idLang ? 'SIMPAN & SYNC CLOUD' : 'SAVE & SYNC CLOUD'}</span>${iconSvg('check', 22)}</button>

      ${isOnlineConfigured() ? `
        <div class="pvp-room-box" style="margin-top:4px;border-color:${focusRestore ? 'var(--yellow)' : 'var(--line)'}">
          <div class="section-label" style="margin:0"><span>${idLang ? 'LANJUT LOGIN DARI DEVICE LAIN' : 'CONTINUE LOGIN FROM ANOTHER DEVICE'}</span></div>
          <div style="font-size:11px;color:var(--soft)">${idLang ? 'Masukkan Kode Sync (BB-XXXX-XXXX) ATAU Nama Blader + PIN Anda:' : 'Enter Sync Code (BB-XXXX-XXXX) OR your Blader Name + PIN:'}</div>
          <input class="input-field" id="lg-code" placeholder="Kode Sync: BB-XXXX-XXXX" style="text-transform:uppercase" maxlength="16" />
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
            <input class="input-field" id="lg-name" placeholder="${idLang ? 'Atau Nama Blader' : 'Or Blader Name'}" maxlength="20" />
            <input class="input-field" id="lg-pin" type="password" placeholder="PIN (4+)" maxlength="12" />
          </div>
          <button type="button" class="sub-btn" style="height:40px;border-color:var(--cyan);color:var(--cyan)" id="pr-login">${iconSvg('user', 15)}<span>${idLang ? 'MUAT AKUN CLOUD' : 'RESTORE CLOUD ACCOUNT'}</span></button>
        </div>` : ''}
    `);

    const cpBtn = document.getElementById('pr-copy-sync');
    if (cpBtn && curCreds.syncCode) {
      cpBtn.onclick = () => {
        navigator.clipboard?.writeText(curCreds.syncCode).catch(() => {});
        cpBtn.innerHTML = `${iconSvg('check', 14)}<span>OK</span>`;
      };
    }

    document.getElementById('pr-save').onclick = async () => {
      state.profile.name = (document.getElementById('pr-name').value.trim() || 'BLADER').toUpperCase();
      state.profile.number = (document.getElementById('pr-num').value.replace(/\D/g, '') || '01').padStart(2, '0');
      state.profile.city = document.getElementById('pr-city').value.trim() || 'Jakarta';
      const pinVal = (document.getElementById('pr-pin')?.value || '').trim();
      saveState(state);
      scene.setGarageBey(getDisplayedGarageBuild(), state.profile.number);
      render();
      if (isOnlineConfigured()) {
        const btn = document.getElementById('pr-save');
        if (btn) btn.disabled = true;
        const activeB = getActiveSlotBuild();
        const synced = await syncMyBladerProfile(state.profile, activeB, buildAutoName(activeB), state, pinVal);
        if (synced?.unauthorized) {
          ui.cloudAuthExpired = true;
          drawProfile(idLang ? 'Sesi perangkat kedaluwarsa. Muat ulang akun via Kode Sync atau Nama + PIN.' : 'Device session expired. Restore account via Sync Code or Name + PIN.', true);
        } else if (synced) {
          ui.cloudAuthExpired = false;
          drawProfile(idLang ? `Profil & progres tersimpan ke Cloud! Kode Sync: ${synced.sync_code}` : `Profile & progress synced! Sync Code: ${synced.sync_code}`, false);
        } else {
          drawProfile(idLang ? 'Tersimpan lokal (Cloud sedang offline).' : 'Saved locally (Cloud offline).', true);
        }
      } else {
        closeModal();
      }
    };

    const loginBtn = document.getElementById('pr-login');
    if (loginBtn) {
      loginBtn.onclick = async () => {
        const syncCode = document.getElementById('lg-code')?.value || '';
        const name = document.getElementById('lg-name')?.value || '';
        const pin = document.getElementById('lg-pin')?.value || '';
        loginBtn.disabled = true;
        const res = await loginBladerCloud({ syncCode, name, pin });
        if (res.error) {
          drawProfile(res.error, true);
          return;
        }
        applyCloudLoginPayload(res.data);
        closeModal();
        ui.overtakeChecked = false;
        scene.setGarageBey(getActiveSlotBuild(), state.profile.number);
        render();
        refreshOnlineLeaderboard({ force: true, checkOvertake: true });
      };
    }
  };
  drawProfile();
}

function openSettingsModal() {
  const idLang = state.settings.lang === 'id';
  openModal(t('settings_title'), `
    <div class="advisor-row">
      <span>${t('language')}</span>
      <div class="seg-toggle">
        <button type="button" data-slang="id" class="${idLang ? 'on' : ''}">INDONESIA</button>
        <button type="button" data-slang="en" class="${!idLang ? 'on' : ''}">ENGLISH</button>
      </div>
    </div>
    <div class="advisor-row">
      <span>${t('sound_sfx')}</span>
      <div class="seg-toggle">
        <button type="button" data-ssfx="1" class="${state.settings.sound ? 'on' : ''}">ON</button>
        <button type="button" data-ssfx="0" class="${!state.settings.sound ? 'on' : ''}">OFF</button>
      </div>
    </div>
    <div class="advisor-row">
      <span>${idLang ? 'Kualitas Grafis' : 'Graphics Quality'} <small style="color:var(--soft)">(${scene.resolvedQuality.toUpperCase()})</small></span>
      <div class="seg-toggle">
        ${[['auto', 'AUTO'], ['low', idLang ? 'RENDAH' : 'LOW'], ['medium', idLang ? 'SEDANG' : 'MED'], ['high', idLang ? 'TINGGI' : 'HIGH']].map(([val, lbl]) => `
          <button type="button" data-sgfx="${val}" class="${(state.settings.graphics || 'auto') === val ? 'on' : ''}">${lbl}</button>
        `).join('')}
      </div>
    </div>
    <div class="info-card">
      <strong>${t('how_to_play')}</strong>
      <p>${idLang
        ? '1) Rakit Blade, Ratchet, Bit, Launcher & Sudut Launch di Garage. 2) Perhatikan tinggi Ratchet (60 vs 80): Bey rendah bisa melakukan uppercut Burst ke Bey tinggi. 3) Gunakan Bit datar (Flat/Rush/Gear Flat) untuk Xtreme Dash di rel bergigi, atau Ball/Orb untuk adu Spin Stamina. 4) Poin resmi: Spin +1, Over +2, Burst +2, Xtreme +3 (First to 4).'
        : '1) Assemble Blade, Ratchet, Bit, Launcher & Launch Tilt in Garage. 2) Watch Ratchet height (60 vs 80): shorter builds uppercut taller opponents for Burst Finishes. 3) Flat/Rush/GF bits trigger explosive Xtreme Dashes on the geared rail; Ball/Orb dominate spin endurance. 4) Official scoring: Spin +1, Over +2, Burst +2, Xtreme +3 (First to 4).'}</p>
    </div>
    <div class="info-card" style="display:flex;flex-direction:column;gap:8px">
      <p style="margin:0;font-size:12px;line-height:1.45">A fan-made Bey Blade simulator game. Not affiliated with or endorsed by any brand. All trademarks belong to their respective owners. <a class="credit-link" href="https://www.instagram.com/yanuar_zg/" target="_blank" rel="noopener noreferrer">Vibed code oleh yztheme studio @yanuar_zg</a></p>
      <a class="donate-btn" style="align-self:flex-start;height:34px;padding:0 14px" href="https://www.nihbuatjajan.com/yzg" target="_blank" rel="noopener noreferrer">${iconSvg('heart', 15)}<span>${idLang ? 'Donasi via NihBuatJajan' : 'Donate via NihBuatJajan'}</span></a>
    </div>
    <button type="button" class="sub-btn" style="color:var(--red);border-color:#ff4a3d44" id="btn-reset-all">${t('reset_save')}</button>
  `);
  dom.modalBox.querySelectorAll('[data-slang]').forEach((b) => {
    b.onclick = () => {
      state.settings.lang = b.dataset.slang;
      saveState(state);
      openSettingsModal();
      render();
    };
  });
  dom.modalBox.querySelectorAll('[data-ssfx]').forEach((b) => {
    b.onclick = () => {
      state.settings.sound = b.dataset.ssfx === '1';
      sfx.setEnabled(state.settings.sound);
      saveState(state);
      openSettingsModal();
    };
  });
  dom.modalBox.querySelectorAll('[data-sgfx]').forEach((b) => {
    b.onclick = () => {
      sfx.playClick();
      state.settings.graphics = b.dataset.sgfx;
      scene.setGraphicsQuality(state.settings.graphics);
      saveState(state);
      openSettingsModal();
    };
  });
  document.getElementById('btn-reset-all').onclick = () => {
    clearOnlineCreds();
    state = resetState();
    ui.cloudAuthExpired = false;
    closeModal();
    scene.setGarageBey(getActiveSlotBuild(), state.profile.number);
    render();
    openStarterOnboardingModal();
  };
}

// ============================================================================
// BOOTSTRAP & GLOBAL EVENTS
// ============================================================================
hydrateIcons();

document.querySelectorAll('#nav button, #dock button').forEach((btn) => {
  btn.addEventListener('click', () => {
    sfx.playClick();
    switchScreen(btn.dataset.nav);
  });
});

document.getElementById('brand-btn').onclick = () => switchScreen('garage');
document.getElementById('credits-btn').onclick = () => openCreditsModal();
document.getElementById('profile-btn').onclick = () => openProfileModal();
document.getElementById('settings-btn').onclick = () => openSettingsModal();
dom.langBtn.onclick = () => {
  state.settings.lang = state.settings.lang === 'id' ? 'en' : 'id';
  saveState(state);
  render();
};

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!dom.modalBackdrop.classList.contains('hidden')) closeModal();
    else if (ui.battling) exitBattle();
  }
});

// Initial 3D Garage mount
scene.enterGarageMode();
scene.setGarageBey(getActiveSlotBuild(), state.profile.number);
render();

if (!state.onboarded) {
  openStarterOnboardingModal();
}

// Smart Pull-Before-Push Cloud Sync + Offline Rank Overtake Check + ?room=XXXXXX deep-links!
if (isOnlineConfigured()) {
  if (state.onboarded) {
    (async () => {
      const creds = getOnlineCreds();
      if (creds.bladerId) {
        const pulled = await pullMyBladerCloud();
        if (pulled?.data) {
          const cd = pulled.data;
          const cloudSavedAt = Number(cd.save_data?.savedAt) || (cd.updated_at ? Date.parse(cd.updated_at) : 0);
          const localSavedAt = Number(state.localUpdatedAt) || 0;
          const cloudMatches = (cd.save_data?.stats?.wins || 0) + (cd.save_data?.stats?.losses || 0);
          const localMatches = (state.stats?.wins || 0) + (state.stats?.losses || 0);
          // Pull cloud if cloud is newer, OR if local has no timestamp yet and cloud has equal/more progress
          if (cd.save_data && (cloudSavedAt > localSavedAt + 1500 || (localSavedAt === 0 && cloudMatches >= localMatches))) {
            applyCloudLoginPayload(cd);
            scene.setGarageBey(getActiveSlotBuild(), state.profile.number);
            render();
          } else if (localSavedAt > cloudSavedAt + 1500) {
            await flushCloudSaveNow();
          }
        } else if (pulled?.unauthorized) {
          ui.cloudAuthExpired = true;
        }
      } else {
        await flushCloudSaveNow();
      }
      const rows = await fetchGlobalLeaderboard(30);
      ui.leaderboard = rows;
      checkOfflineRankOvertake(rows, { allowModal: true });
      if (ui.screen === 'ranks') renderRanks();
    })();
  } else {
    fetchGlobalLeaderboard(30).then((rows) => { ui.leaderboard = rows; });
  }
  const roomParam = new URLSearchParams(window.location.search).get('room');
  if (roomParam && roomParam.trim().length >= 4) {
    state.onboarded = true;
    closeModal();
    ui.battleTab = 'duel';
    switchScreen('battle');
    openLivePvpRoom(roomParam.trim().toUpperCase(), false);
  }
}

// Register offline PWA Service Worker cleanly in production builds (never interferes with Vite dev HMR)
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
