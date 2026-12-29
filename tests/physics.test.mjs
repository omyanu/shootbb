import assert from 'node:assert/strict';
import { simulateBattle, evaluateGarageTelemetry, runSetupAdvisor } from '../src/sim/physics.js';
import { RIVALS, RIVAL_DECKS, CUPS } from '../src/data/parts.js';
import { createBuildFromKit, encodeDuelCode, decodeDuelCode } from '../src/state/store.js';

// 1. Determinism check
const dran = createBuildFromKit('kit_dran');
const wizard = createBuildFromKit('kit_wizard');
const runA = simulateBattle({ playerBuild: dran, rivalBuild: wizard, stadiumId: 'xtreme', seed: 2026, recordFrames: true });
const runB = simulateBattle({ playerBuild: dran, rivalBuild: wizard, stadiumId: 'xtreme', seed: 2026, recordFrames: true });
assert.equal(runA.duration, runB.duration, 'Physics must be deterministic across identical seeds');
assert.equal(runA.winner, runB.winner, 'Winner must be deterministic');
assert.equal(runA.finishType, runB.finishType, 'Finish type must be deterministic');
assert.equal(runA.frames.length, runB.frames.length, 'Recorded frame count must match');
assert.ok(runA.stats.hits >= 1, 'Head-to-head battle should produce collisions');

// 2. Stamina ordering (Ball stamina build must significantly outspin Flat attack build)
const telAttack = evaluateGarageTelemetry(dran, 'xtreme');
const telStamina = evaluateGarageTelemetry({ ...wizard, blade: 'wizard_rod', ratchet: '9-60', bit: 'ball' }, 'xtreme');
assert.ok(telStamina.soloSpinSec > telAttack.soloSpinSec * 1.4, `Expected stamina build (${telStamina.soloSpinSec}s) >> attack build (${telAttack.soloSpinSec}s)`);
assert.ok(telAttack.impactSpeed > telStamina.impactSpeed, 'Attack build should have higher peak impact speed');

// 3. Duel code round-trip & malformed input safety
const code = encodeDuelCode(dran, { name: 'TESTER', number: '42' });
const decoded = decodeDuelCode(code);
assert.equal(decoded.name, 'TESTER');
assert.equal(decoded.build.blade, dran.blade);
assert.equal(decodeDuelCode('garbage-input'), null, 'Malformed duel code must return null');

// 4. Setup Advisor executes cleanly
const fixes = runSetupAdvisor(dran, { ...wizard, blade: 'phoenix_wing', ratchet: '1-60', bit: 'rush', launchPower: 100 }, 'xtreme', 999, { blade: ['dran_sword'], ratchet: ['3-60'], bit: ['flat'], launcher: ['winder'], mod: ['stock'] });
assert.ok(Array.isArray(fixes), 'Setup advisor must return an array');

// 5. Collision engagement check across 4 distinct matchup archetypes (no endless circling!)
const hells = createBuildFromKit('kit_hells');
const knight = createBuildFromKit('kit_knight');
const matchups = [
  ['Attack vs Attack Mirror', dran, dran],
  ['Attack vs Stamina', dran, wizard],
  ['Balance vs Defense', hells, knight],
  ['Stamina vs Defense', wizard, knight],
];
const matchupReport = matchups.map(([name, a, b]) => {
  let totalHits = 0;
  let totalDur = 0;
  const finishes = {};
  for (let s = 100; s < 105; s++) {
    const res = simulateBattle({ playerBuild: a, rivalBuild: b, stadiumId: 'xtreme', seed: s, recordFrames: false });
    totalHits += res.stats.hits;
    totalDur += res.duration;
    finishes[res.finishType] = (finishes[res.finishType] || 0) + 1;
  }
  const avgHits = +(totalHits / 5).toFixed(1);
  const avgDur = +(totalDur / 5).toFixed(1);
  assert.ok(avgHits >= 4, `${name} had too few clashes (${avgHits})`);
  return { name, avgHits, avgDur, finishes };
});

// 6. Left-Spin (Cobalt Dragoon Elevate) Spin-Steal vs Right-Spin (Wizard Rod Ball)
const dragoonSoft = { ...dran, blade: 'cobalt_dragoon', ratchet: '5-60', bit: 'elevate', launchPower: 72, launchTilt: 10, launchPos: 'mid' };
const rodFull = { ...wizard, blade: 'wizard_rod', ratchet: '9-60', bit: 'ball', launchPower: 100, launchTilt: 10, launchPos: 'inner' };
const stealRun = simulateBattle({ playerBuild: dragoonSoft, rivalBuild: rodFull, stadiumId: 'xtreme', seed: 77, recordFrames: true });
assert.ok(stealRun.stats.p1SpinStolen > 200, `Expected Left-Spin Cobalt Dragoon to steal >200 RPM, got ${stealRun.stats.p1SpinStolen}`);

// 7. Mini Clash stadium intense collisions + Ripcord launch bonus check
const miniNormal = simulateBattle({ playerBuild: dran, rivalBuild: hells, stadiumId: 'mini_clash', seed: 55, recordFrames: true, playerLaunchBonus: 1.0 });
const miniPerfect = simulateBattle({ playerBuild: dran, rivalBuild: hells, stadiumId: 'mini_clash', seed: 55, recordFrames: true, playerLaunchBonus: 1.08 });
assert.ok(miniNormal.stats.hits >= 3, `Mini Clash should trigger rapid collisions (got ${miniNormal.stats.hits})`);
assert.ok(miniPerfect.frames[0].p1.rpm > miniNormal.frames[0].p1.rpm, 'PERFECT SHOOT bonus must boost starting RPM');

// 8. UX Blades + BB-10 (no X-Rail -> 0 Xtreme Dashes!)
const buster = { ...dran, blade: 'dran_buster', ratchet: '1-60', bit: 'accel' };
const wolf = { ...wizard, blade: 'silver_wolf', ratchet: '9-60', bit: 'narrow' };
const bb10Run = simulateBattle({ playerBuild: buster, rivalBuild: wolf, stadiumId: 'bb10', seed: 88, recordFrames: false });
assert.equal(bb10Run.stats.p1XDashes, 0, 'BB-10 has no X-Rail so Xtreme Dashes must be 0');
assert.ok(bb10Run.stats.hits >= 2, 'BB-10 match must produce real clashes');

// 9. CX Assist Blade tuning + Tactical Stadium Aim Angle check
const cxSlash = evaluateGarageTelemetry({ ...dran, blade: 'dran_brave', cxAssist: 'slash' }, 'xtreme');
const cxRound = evaluateGarageTelemetry({ ...dran, blade: 'dran_brave', cxAssist: 'round' }, 'xtreme');
assert.ok(cxRound.soloSpinSec > cxSlash.soloSpinSec, 'CX Round assist should increase solo spin over Slash');
assert.ok(cxSlash.impactSpeed >= cxRound.impactSpeed, 'CX Slash assist should match or beat Round impact speed');
const aimA = simulateBattle({ playerBuild: { ...dran, launchPos: 'outer', launchAngle: 0.2 }, rivalBuild: wizard, stadiumId: 'xtreme', seed: 91, recordFrames: true });
const aimB = simulateBattle({ playerBuild: { ...dran, launchPos: 'outer', launchAngle: 2.8 }, rivalBuild: wizard, stadiumId: 'xtreme', seed: 91, recordFrames: true });
assert.notEqual(Math.round(aimA.frames[0].p1.x * 100), Math.round(aimB.frames[0].p1.x * 100), 'Custom launchAngle must shift drop coordinates');

// 10. Official 3-on-3 Rival Decks: every rival must have 3 unique Blades/Ratchets/Bits
for (const r of RIVALS) {
  const deck = RIVAL_DECKS[r.id];
  assert.ok(Array.isArray(deck) && deck.length === 3, `Rival ${r.id} must have a 3-Bey deck`);
  assert.equal(new Set(deck.map((d) => d.blade)).size, 3, `Rival ${r.id} deck blades must be unique`);
  assert.equal(new Set(deck.map((d) => d.ratchet)).size, 3, `Rival ${r.id} deck ratchets must be unique`);
  assert.equal(new Set(deck.map((d) => d.bit)).size, 3, `Rival ${r.id} deck bits must be unique`);
}

// 11. 2P Local dual launch bonus, late-game stadium scrape events, and 3-stage Cup brackets
const p2Norm = simulateBattle({ playerBuild: dran, rivalBuild: wizard, stadiumId: 'xtreme', seed: 102, recordFrames: true, playerLaunchBonus: 1.0, rivalLaunchBonus: 1.0 });
const p2Boost = simulateBattle({ playerBuild: dran, rivalBuild: wizard, stadiumId: 'xtreme', seed: 102, recordFrames: true, playerLaunchBonus: 1.0, rivalLaunchBonus: 1.08 });
assert.ok(p2Boost.frames[0].p2.rpm > p2Norm.frames[0].p2.rpm, '2P rivalLaunchBonus must boost P2 starting RPM');
const soloScrape = simulateBattle({ playerBuild: dran, rivalBuild: null, stadiumId: 'xtreme', seed: 12, maxTime: 90, recordFrames: false });
assert.ok(soloScrape.events.some((e) => e.type === 'scrape'), 'Low-RPM wobbling Beyblade should emit stadium scrape events');
for (const c of CUPS) {
  assert.ok(Array.isArray(c.bracket) && c.bracket.length === 3, `Cup ${c.id} must have a 3-stage bracket`);
  assert.equal(c.bracket[2], c.rival, `Cup ${c.id} final bracket stage must match cup boss rival`);
}

console.log('ALL PHYSICS & STATE CHECKS PASSED:', {
  attackSpinSec: telAttack.soloSpinSec,
  staminaSpinSec: telStamina.soloSpinSec,
  sampleMatch: { winner: runA.winner, finish: runA.finishType, duration: runA.duration, hits: runA.stats.hits, xDashes: runA.stats.p1XDashes },
  leftSpinSteal: { stolenRpm: stealRun.stats.p1SpinStolen, hits: stealRun.stats.hits, winner: stealRun.winner, finish: stealRun.finishType },
  miniClash: { hits: miniNormal.stats.hits, normalRpm: miniNormal.frames[0].p1.rpm, perfectRpm: miniPerfect.frames[0].p1.rpm },
  bb10UxMatch: { winner: bb10Run.winner, finish: bb10Run.finishType, hits: bb10Run.stats.hits, xDashes: bb10Run.stats.p1XDashes },
  matchupReport,
});
