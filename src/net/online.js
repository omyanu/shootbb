// Supabase Online Ranked Leaderboard, Ghost Matchmaking & Realtime Live PvP Client
import { createClient } from '@supabase/supabase-js';
import { BLADES, RATCHETS, BITS, byId } from '../data/parts.js';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || '';
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || '';
const CRED_KEY = 'shoot-beyblade.online.v1';

export const supabase = (SUPABASE_URL && SUPABASE_KEY)
  ? createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
      realtime: { params: { eventsPerSecond: 10 } },
    })
  : null;

export function isOnlineConfigured() {
  return Boolean(supabase);
}

function makeDeviceSecret() {
  const bytes = new Uint8Array(20);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function getOnlineCreds() {
  try {
    const raw = localStorage.getItem(CRED_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.secret === 'string' && parsed.secret.length >= 16) {
        return parsed;
      }
    }
  } catch {}
  const fresh = { bladerId: null, secret: makeDeviceSecret(), syncCode: null, hasPin: false, elo: 1000, wins: 0, losses: 0, winStreak: 0, rankPos: null, lastSeenRankPos: null };
  saveOnlineCreds(fresh);
  return fresh;
}

export function saveOnlineCreds(creds) {
  try {
    localStorage.setItem(CRED_KEY, JSON.stringify(creds));
  } catch {}
}

export function clearOnlineCreds() {
  try {
    localStorage.removeItem(CRED_KEY);
  } catch {}
}

export function getEloTier(elo = 1000) {
  if (elo >= 1450) return { name: 'X-LEGEND', color: '#ff4a3d' };
  if (elo >= 1300) return { name: 'MASTER', color: '#ffd21a' };
  if (elo >= 1180) return { name: 'DIAMOND', color: '#38bdf8' };
  if (elo >= 1080) return { name: 'GOLD', color: '#facc15' };
  if (elo >= 980) return { name: 'SILVER', color: '#cbd5e1' };
  return { name: 'BRONZE', color: '#fb923c' };
}

export function hydrateRemoteBuild(rawBuild) {
  const b = rawBuild || {};
  const blade = byId(BLADES, b.blade || 'dran_sword');
  const ratchet = byId(RATCHETS, b.ratchet || '3-60');
  const bit = byId(BITS, b.bit || 'flat');
  return {
    blade: blade.id,
    ratchet: ratchet.id,
    bit: bit.id,
    cxAssist: b.cxAssist || 'slash',
    launcher: b.launcher || 'winder',
    mod: b.mod || 'stock',
    launchPower: Number(b.launchPower) || 94,
    launchTilt: Number(b.launchTilt) || 10,
    launchPos: b.launchPos || 'mid',
    paint: b.paint || {
      metal: blade.defaultPaint.metal,
      accent: blade.defaultPaint.accent,
      core: blade.defaultPaint.core,
      ratchet: ratchet.color,
      bit: bit.color,
      aura: '#38bdf8',
      emblem: 'avatar',
    },
  };
}

export async function syncMyBladerProfile(profile, activeBuild, bestCombo, saveStateObj = null, pin = null) {
  if (!supabase) return null;
  const creds = getOnlineCreds();
  const payloadBuild = {
    blade: activeBuild.blade,
    ratchet: activeBuild.ratchet,
    bit: activeBuild.bit,
    cxAssist: activeBuild.cxAssist || 'slash',
    launcher: activeBuild.launcher || 'winder',
    mod: activeBuild.mod || 'stock',
    launchPower: activeBuild.launchPower ?? 94,
    launchTilt: activeBuild.launchTilt ?? 10,
    launchPos: activeBuild.launchPos || 'mid',
    paint: activeBuild.paint || {},
  };

  // Compact cloud save snapshot (credits, owned parts, 3 slots, setups, H2H, cups, stats, profile, timestamp)
  const cloudSave = saveStateObj ? {
    profile: saveStateObj.profile,
    credits: saveStateObj.credits,
    seasonPoints: saveStateObj.seasonPoints,
    activeSlot: saveStateObj.activeSlot,
    slots: saveStateObj.slots,
    owned: saveStateObj.owned,
    mySetups: saveStateObj.mySetups || [],
    cupsWon: saveStateObj.cupsWon || [],
    rivalsBeaten: saveStateObj.rivalsBeaten || [],
    h2h: saveStateObj.h2h || {},
    weeklyCleared: Boolean(saveStateObj.weeklyCleared),
    stats: saveStateObj.stats,
    records: saveStateObj.records || {},
    history: (saveStateObj.history || []).slice(0, 20),
    lastSeenRankPos: saveStateObj.lastSeenRankPos ?? null,
    savedAt: saveStateObj.localUpdatedAt || Date.now(),
  } : null;

  const { data, error } = await supabase.rpc('sync_blader_cloud', {
    p_id: creds.bladerId,
    p_secret: creds.secret,
    p_name: profile.name || 'BLADER',
    p_number: profile.number || '01',
    p_city: profile.city || 'Jakarta',
    p_best_combo: bestCombo || 'Dran Sword 3-60F',
    p_active_build: payloadBuild,
    p_save_data: cloudSave,
    p_pin: pin && pin.trim().length >= 4 ? pin.trim() : null,
  });

  if (error || !data) {
    console.warn('[online] cloud sync failed:', error?.message);
    return error?.message?.toLowerCase().includes('unauthorized') ? { unauthorized: true } : null;
  }

  creds.bladerId = data.id;
  creds.elo = data.elo;
  creds.wins = data.wins;
  creds.losses = data.losses;
  creds.winStreak = data.win_streak;
  if (data.sync_code) creds.syncCode = data.sync_code;
  if (typeof data.has_pin === 'boolean') creds.hasPin = data.has_pin;
  saveOnlineCreds(creds);
  return data;
}

export async function pullMyBladerCloud() {
  if (!supabase) return null;
  const creds = getOnlineCreds();
  if (!creds.bladerId) return null;

  const { data, error } = await supabase.rpc('pull_blader_cloud', {
    p_id: creds.bladerId,
    p_secret: creds.secret,
  });
  if (error || !data) {
    const unauthorized = Boolean(error?.message?.toLowerCase().includes('unauthorized'));
    if (!unauthorized) console.warn('[online] cloud pull failed:', error?.message);
    return { error: error?.message || 'Cloud pull failed', unauthorized };
  }

  creds.elo = data.elo;
  creds.wins = data.wins;
  creds.losses = data.losses;
  creds.winStreak = data.win_streak;
  if (data.sync_code) creds.syncCode = data.sync_code;
  if (typeof data.has_pin === 'boolean') creds.hasPin = data.has_pin;
  saveOnlineCreds(creds);
  return { data };
}

export async function loginBladerCloud({ syncCode = null, name = null, pin = null }) {
  if (!supabase) return { error: 'Server cloud belum terkonfigurasi.' };
  const creds = getOnlineCreds();
  const { data, error } = await supabase.rpc('login_blader_cloud', {
    p_new_secret: creds.secret,
    p_sync_code: syncCode && syncCode.trim() ? syncCode.trim().toUpperCase() : null,
    p_name: name && name.trim() ? name.trim() : null,
    p_pin: pin && pin.trim() ? pin.trim() : null,
  });

  if (error || !data) {
    return { error: error?.message || 'Gagal login akun cloud.' };
  }

  creds.bladerId = data.id;
  creds.elo = data.elo;
  creds.wins = data.wins;
  creds.losses = data.losses;
  creds.winStreak = data.win_streak;
  creds.syncCode = data.sync_code || creds.syncCode;
  creds.hasPin = Boolean(pin || creds.hasPin);
  saveOnlineCreds(creds);
  return { data };
}

// Client-side 30s TTL cache + zero-DB-load Broadcast channel so thousands of users stay comfortably on Supabase Free Tier
let _lbCache = { rows: null, ts: 0, limit: 0 };
let _lbChannel = null;

export function invalidateLeaderboardCache() {
  _lbCache = { rows: null, ts: 0, limit: 0 };
}

export function patchLeaderboardRows(rows, incoming) {
  if (!incoming || !incoming.id) return rows || [];
  const next = Array.isArray(rows) ? rows.map((r) => ({ ...r })) : [];
  const idx = next.findIndex((r) => r.id === incoming.id);
  if (idx >= 0) {
    next[idx] = { ...next[idx], ...incoming };
  } else {
    next.push({ ...incoming });
  }
  next.sort((a, b) => (b.elo - a.elo) || (b.wins - a.wins));
  return next.slice(0, 30);
}

export function buildRemoteRivalFromRow(pick) {
  if (!pick) return null;
  return {
    id: `online_${pick.id}`,
    onlineId: pick.id,
    name: pick.name,
    number: pick.number || '07',
    city: pick.city || 'Global',
    elo: pick.elo,
    wins: pick.wins,
    losses: pick.losses,
    rank: `${pick.elo} ELO · ${getEloTier(pick.elo).name}`,
    reward: 50,
    build: hydrateRemoteBuild(pick.active_build),
  };
}

export async function fetchGlobalLeaderboard(limit = 30, { force = false } = {}) {
  if (!supabase) return [];
  if (!force && _lbCache.rows && _lbCache.limit >= limit && Date.now() - _lbCache.ts < 30000) {
    return _lbCache.rows.slice(0, limit);
  }
  const { data, error } = await supabase
    .from('bladers')
    .select('id, name, number, city, elo, wins, losses, win_streak, best_combo, active_build, updated_at')
    .order('elo', { ascending: false })
    .order('wins', { ascending: false })
    .limit(limit);
  if (error) {
    console.warn('[online] leaderboard fetch failed:', error.message);
    return _lbCache.rows ? _lbCache.rows.slice(0, limit) : [];
  }
  const rows = data || [];
  _lbCache = { rows, ts: Date.now(), limit };
  return rows;
}

export function subscribeLeaderboardLive(onRowUpdate, onStatusChange) {
  if (!supabase) return () => {};
  if (_lbChannel) {
    supabase.removeChannel(_lbChannel);
    _lbChannel = null;
  }
  const ch = supabase.channel('leaderboard:global', {
    config: { broadcast: { self: false } },
  });
  ch.on('broadcast', { event: 'lb_update' }, ({ payload }) => {
    if (!payload || !payload.id) return;
    if (_lbCache.rows) _lbCache.rows = patchLeaderboardRows(_lbCache.rows, payload);
    onRowUpdate?.(payload);
  });
  ch.subscribe((status) => {
    onStatusChange?.(status === 'SUBSCRIBED');
  });
  _lbChannel = ch;
  return () => {
    if (_lbChannel === ch) _lbChannel = null;
    onStatusChange?.(false);
    supabase.removeChannel(ch);
  };
}

export function broadcastLeaderboardUpdate(row) {
  if (!supabase || !row || !row.id) return;
  const payload = {
    id: row.id,
    name: row.name,
    number: row.number,
    city: row.city,
    elo: row.elo,
    wins: row.wins,
    losses: row.losses,
    best_combo: row.best_combo,
  };
  if (_lbCache.rows) _lbCache.rows = patchLeaderboardRows(_lbCache.rows, payload);
  if (_lbChannel) {
    _lbChannel.send({ type: 'broadcast', event: 'lb_update', payload });
    return;
  }
  // Ephemeral single-shot broadcast so players outside RANKS hold 0 idle Realtime sockets
  const temp = supabase.channel('leaderboard:global', { config: { broadcast: { self: false } } });
  temp.subscribe((status) => {
    if (status === 'SUBSCRIBED') {
      temp.send({ type: 'broadcast', event: 'lb_update', payload });
      setTimeout(() => supabase.removeChannel(temp), 500);
    }
  });
}

export async function findRankedGhostOpponent(myElo = 1000) {
  if (!supabase) return null;
  const creds = getOnlineCreds();
  const rows = await fetchGlobalLeaderboard(40);
  const candidates = rows.filter((r) => r.id !== creds.bladerId);
  if (!candidates.length) return null;

  // Sort by closest ELO distance, then pick randomly among the top 4 closest opponents for variety
  candidates.sort((a, b) => Math.abs(a.elo - myElo) - Math.abs(b.elo - myElo));
  const pool = candidates.slice(0, Math.min(4, candidates.length));
  return buildRemoteRivalFromRow(pool[Math.floor(Math.random() * pool.length)]);
}

export async function submitRankedMatchResult({
  opponentId = null,
  opponentName = 'RIVAL',
  opponentElo = 1000,
  mode = 'ranked_ghost',
  stadiumId = 'xtreme',
  p1Score = 0,
  p2Score = 0,
  winner = 1,
  finishType = 'spin',
}) {
  if (!supabase) return null;
  const creds = getOnlineCreds();
  if (!creds.bladerId) return null;

  const { data, error } = await supabase.rpc('submit_ranked_match', {
    p_blader_id: creds.bladerId,
    p_secret: creds.secret,
    p_opponent_id: opponentId,
    p_opponent_name: opponentName,
    p_opponent_elo: opponentElo,
    p_mode: mode,
    p_stadium_id: stadiumId,
    p_p1_score: p1Score,
    p_p2_score: p2Score,
    p_winner: winner,
    p_finish_type: finishType,
  });

  if (error || !data) {
    console.warn('[online] submit match failed:', error?.message);
    return null;
  }

  creds.elo = data.elo;
  creds.wins = data.wins;
  creds.losses = data.losses;
  creds.winStreak = data.win_streak;
  creds.rankPos = data.rank_pos;
  creds.lastSeenRankPos = data.rank_pos;
  saveOnlineCreds(creds);
  invalidateLeaderboardCache();
  return data;
}

export function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

/**
 * Lightweight Supabase Realtime PvP Room session (Broadcast + Presence).
 * Synchronizes both players' builds, live Ripcord timing bonuses, and deterministic 480 Hz battle seeds!
 */
export class LivePvpSession {
  constructor(roomCode, isHost, myInfo, handlers = {}) {
    this.roomCode = roomCode.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    this.isHost = isHost;
    this.myInfo = myInfo;
    this.handlers = handlers;
    this.channel = null;
    this.peer = null;
    this.connected = false;
  }

  connect() {
    if (!supabase) {
      this.handlers.onError?.('Supabase tidak terkonfigurasi.');
      return;
    }
    this.channel = supabase.channel(`pvp-room:${this.roomCode}`, {
      config: { broadcast: { self: false }, presence: { key: this.myInfo.clientId } },
    });

    this.channel
      .on('presence', { event: 'sync' }, () => {
        const state = this.channel.presenceState();
        const others = Object.entries(state)
          .filter(([k]) => k !== this.myInfo.clientId)
          .map(([, metas]) => metas[0])
          .filter(Boolean);
        if (others.length > 0) {
          this.peer = others[0];
          this.handlers.onPeerUpdate?.(this.peer);
        } else if (this.peer) {
          this.peer = null;
          this.handlers.onPeerLeft?.();
        }
      })
      .on('broadcast', { event: 'ripcord_lock' }, ({ payload }) => {
        this.handlers.onPeerRipcord?.(payload);
      })
      .on('broadcast', { event: 'round_start' }, ({ payload }) => {
        this.handlers.onRoundStart?.(payload);
      })
      .on('broadcast', { event: 'next_round' }, ({ payload }) => {
        this.handlers.onNextRound?.(payload);
      })
      .on('broadcast', { event: 'taunt' }, ({ payload }) => {
        this.handlers.onPeerTaunt?.(payload);
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          this.connected = true;
          await this.channel.track(this.myInfo);
          this.handlers.onConnected?.(this.roomCode);
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          this.handlers.onError?.('Gagal terhubung ke room realtime.');
        }
      });
  }

  sendRipcordLock(bonus, label) {
    if (!this.channel) return;
    this.channel.send({ type: 'broadcast', event: 'ripcord_lock', payload: { bonus, label } });
  }

  broadcastRoundStart({ seed, hostBonus, guestBonus, round, stadiumId }) {
    if (!this.channel) return;
    this.channel.send({
      type: 'broadcast',
      event: 'round_start',
      payload: { seed, hostBonus, guestBonus, round, stadiumId },
    });
  }

  broadcastNextRound(round) {
    if (!this.channel) return;
    this.channel.send({ type: 'broadcast', event: 'next_round', payload: { round } });
  }

  sendTaunt(emoji) {
    if (!this.channel) return;
    this.channel.send({ type: 'broadcast', event: 'taunt', payload: { emoji } });
  }

  disconnect() {
    if (this.channel && supabase) {
      supabase.removeChannel(this.channel);
    }
    this.channel = null;
    this.peer = null;
    this.connected = false;
  }
}
