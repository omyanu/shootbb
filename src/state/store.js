import { BLADES, RATCHETS, BITS, LAUNCHERS, TUNING_MODS, STARTER_KITS, byId } from '../data/parts.js';

const STORAGE_KEY = 'shoot-beyblade.v1';

export const RANK_TIERS = [
  { id: 'rookie', name: 'ROOKIE', min: 0, color: '#adb6c9' },
  { id: 'blader', name: 'BLADER', min: 100, color: '#9fd8a4' },
  { id: 'ace', name: 'ACE', min: 300, color: '#38bdf8' },
  { id: 'champion', name: 'CHAMPION', min: 800, color: '#ffd21a' },
  { id: 'legend', name: 'LEGEND', min: 1600, color: '#ff4a3d' },
];

export function getRankTier(points) {
  let tier = RANK_TIERS[0];
  for (const t of RANK_TIERS) {
    if (points >= t.min) tier = t;
  }
  return tier;
}

export function createBuildFromKit(kitId) {
  const kit = byId(STARTER_KITS, kitId);
  const blade = byId(BLADES, kit.blade);
  const ratchet = byId(RATCHETS, kit.ratchet);
  const bit = byId(BITS, kit.bit);
  return {
    name: kit.name,
    blade: kit.blade,
    ratchet: kit.ratchet,
    bit: kit.bit,
    launcher: kit.launcher,
    mod: kit.mod,
    launchPower: kit.launchPower,
    launchTilt: kit.launchTilt,
    launchPos: kit.launchPos,
    paint: {
      metal: blade.defaultPaint.metal,
      accent: blade.defaultPaint.accent,
      core: blade.defaultPaint.core,
      ratchet: ratchet.color,
      bit: bit.color,
      aura: kit.type === 'ATTACK' ? '#38bdf8' : kit.type === 'STAMINA' ? '#ffd21a' : kit.type === 'DEFENSE' ? '#34d399' : '#ff4a3d',
      emblem: 'avatar',
    },
  };
}

function defaultState() {
  return {
    onboarded: false,
    profile: {
      name: 'BLADER',
      number: '01',
      city: 'Jakarta',
    },
    settings: {
      lang: 'id',
      sound: true,
      defaultCam: 'action',
      ripcordMode: true,
      graphics: 'auto',
    },
    credits: 150,
    seasonPoints: 0,
    activeSlot: 0,
    slots: [createBuildFromKit('kit_dran'), null, null],
    owned: {
      blade: BLADES.filter((p) => p.price === 0).map((p) => p.id),
      ratchet: RATCHETS.filter((p) => p.price === 0).map((p) => p.id),
      bit: BITS.filter((p) => p.price === 0).map((p) => p.id),
      launcher: LAUNCHERS.filter((p) => p.price === 0).map((p) => p.id),
      mod: TUNING_MODS.filter((p) => p.price === 0).map((p) => p.id),
    },
    mySetups: [],
    cupsWon: [],
    rivalsBeaten: [],
    weeklyCleared: false,
    h2h: {}, // rivalId -> { wins, losses, name?, number? }
    records: {}, // stadiumId -> { bestSoloSec, fastestKoSec }
    stats: { wins: 0, losses: 0, xtreme: 0, burst: 0, over: 0, spin: 0 },
    history: [],
    localUpdatedAt: 0,
  };
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw);
    const base = defaultState();
    return {
      ...base,
      ...parsed,
      profile: { ...base.profile, ...(parsed.profile || {}) },
      settings: { ...base.settings, ...(parsed.settings || {}) },
      owned: {
        blade: Array.from(new Set([...base.owned.blade, ...(parsed.owned?.blade || [])])),
        ratchet: Array.from(new Set([...base.owned.ratchet, ...(parsed.owned?.ratchet || [])])),
        bit: Array.from(new Set([...base.owned.bit, ...(parsed.owned?.bit || [])])),
        launcher: Array.from(new Set([...base.owned.launcher, ...(parsed.owned?.launcher || [])])),
        mod: Array.from(new Set([...base.owned.mod, ...(parsed.owned?.mod || [])])),
      },
      stats: { ...base.stats, ...(parsed.stats || {}) },
      h2h: parsed.h2h && typeof parsed.h2h === 'object' ? parsed.h2h : {},
    };
  } catch {
    return defaultState();
  }
}

let _onSaveHook = null;
export function setOnSaveHook(fn) {
  _onSaveHook = typeof fn === 'function' ? fn : null;
}

export function saveState(state, { silentCloud = false } = {}) {
  try {
    if (!silentCloud) state.localUpdatedAt = Date.now();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors safely
  }
  if (!silentCloud && _onSaveHook) _onSaveHook(state);
}

export function resetState() {
  try {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem('shoot-beyblade.online.v1');
  } catch {
    // ignore
  }
  return defaultState();
}

export function isPartOwned(state, cat, id) {
  return Boolean(state.owned[cat] && state.owned[cat].includes(id));
}

export function buildAutoName(build) {
  const blade = byId(BLADES, build.blade);
  const ratchet = byId(RATCHETS, build.ratchet);
  const bit = byId(BITS, build.bit);
  const bitCode = (bit.name.match(/\(([^)]+)\)/) || ['', bit.name.slice(0, 2)])[1];
  return `${blade.name} ${ratchet.name}${bitCode}`;
}

export function encodeDuelCode(build, profile) {
  const payload = {
    n: (profile?.name || 'BLADER').slice(0, 14),
    u: String(profile?.number || '01').slice(0, 2),
    b: build.blade,
    r: build.ratchet,
    t: build.bit,
    l: build.launcher,
    m: build.mod,
    p: build.launchPower,
    a: build.launchTilt,
    s: build.launchPos,
    c: build.paint,
  };
  return 'SHOOT1-' + btoa(unescape(encodeURIComponent(JSON.stringify(payload))));
}

export function decodeDuelCode(code) {
  if (typeof code !== 'string') return null;
  const trimmed = code.trim();
  if (!trimmed.startsWith('SHOOT1-')) return null;
  try {
    const json = decodeURIComponent(escape(atob(trimmed.slice(7))));
    const d = JSON.parse(json);
    const blade = byId(BLADES, d.b);
    const ratchet = byId(RATCHETS, d.r);
    const bit = byId(BITS, d.t);
    const launcher = byId(LAUNCHERS, d.l);
    const mod = byId(TUNING_MODS, d.m);
    if (!blade || !ratchet || !bit) return null;
    return {
      id: 'friend_code',
      name: String(d.n || 'FRIEND').slice(0, 14),
      number: String(d.u || '99').slice(0, 2),
      rank: 'DUEL',
      reward: 60,
      build: {
        blade: blade.id,
        ratchet: ratchet.id,
        bit: bit.id,
        launcher: launcher.id,
        mod: mod.id,
        launchPower: Math.max(70, Math.min(100, Number(d.p) || 92)),
        launchTilt: Math.max(0, Math.min(25, Number(d.a) || 10)),
        launchPos: ['inner', 'mid', 'outer'].includes(d.s) ? d.s : 'mid',
        paint: d.c && typeof d.c === 'object' ? d.c : {
          metal: blade.defaultPaint.metal,
          accent: blade.defaultPaint.accent,
          core: blade.defaultPaint.core,
          ratchet: ratchet.color,
          bit: bit.color,
          emblem: 'bolt',
        },
      },
    };
  } catch {
    return null;
  }
}
