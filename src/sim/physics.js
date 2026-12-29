// Deterministic 480 Hz Beyblade Physics Engine
// Models concave parabolic bowl gravity, tip friction & flower orbits, Xtreme Rail acceleration,
// blade-to-blade elastic/recoil collision, height-advantage ratchet sniping, burst lock, and KO pockets.

import { byId, STADIUMS, resolveBuildSpecs } from '../data/parts.js';

export const DT = 1 / 480;
const GRAVITY = 9.81;
const MIN_SPIN_RAD = 18; // ~172 RPM -> spin out

// Deterministic Mulberry32 PRNG
function makeRng(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normalizeAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function angleInArc(angle, center, halfWidth) {
  return Math.abs(normalizeAngle(angle - center)) <= halfWidth;
}

function createBeyBody(build, side, stadium, rng, launchBonus = 1.0) {
  const specs = resolveBuildSpecs(build);
  const spinDir = specs.spinDir; // +1 Right-Spin (CW), -1 Left-Spin (CCW)
  // Subtle ±2.5% human launch variance so mirror matches resolve decisively instead of tying
  const rpm = specs.launchRpm * launchBonus * (0.975 + rng() * 0.05);
  const omega = (rpm * Math.PI * 2) / 60; // rad/s magnitude

  // Starting position based on side (-1 player left, +1 rival right) & launchPos
  const posRadius =
    specs.launchPos === 'inner' ? stadium.bowlRadius * 0.24 :
    specs.launchPos === 'outer' ? stadium.bowlRadius * 0.68 :
    stadium.bowlRadius * 0.44;

  const customAim = side === -1 && Number.isFinite(build.launchAngle);
  const baseAngle = customAim ? build.launchAngle : (side === -1 ? Math.PI * 0.85 : -Math.PI * 0.15);
  const jitterA = (rng() - 0.5) * (customAim ? 0.06 : 0.14);
  const ang = baseAngle + jitterA;

  const x = Math.cos(ang) * posRadius;
  const z = Math.sin(ang) * posRadius;

  // Initial velocity: blend tangential spin orbit (reversed for Left-Spin!) with slight inward chord
  const tiltRad = (specs.launchTilt * Math.PI) / 180;
  const initSpeed = (0.34 + Math.sin(tiltRad) * 0.56) * (0.72 + 0.28 * specs.bit.orbitThrust) * (specs.launchPower / 100);
  const tx = -Math.sin(ang) * spinDir;
  const tz = Math.cos(ang) * spinDir;
  const rx = Math.cos(ang);
  const rz = Math.sin(ang);
  const inwardDive = (0.14 + rng() * 0.14) * (specs.bit.orbitThrust > 0.7 ? 1.15 : 0.85);

  return {
    side,
    spinDir,
    specs,
    massKg: specs.mass / 1000,
    radiusM: specs.blade.radius / 1000,
    heightMm: specs.height,
    x,
    z,
    vx: tx * initSpeed - rx * inwardDive + (rng() - 0.5) * 0.05,
    vz: tz * initSpeed - rz * inwardDive + (rng() - 0.5) * 0.05,
    omega,
    spinAngle: rng() * Math.PI * 2,
    tiltX: Math.sin(tiltRad) * 0.75 * -side,
    tiltZ: Math.cos(tiltRad) * 0.25 * side,
    flowerPhaseOffset: side === -1 ? 0 : 2.1 + rng() * 0.9,
    burstDamage: 0, // 0..100
    burstThreshold: 55 + specs.burstLockPct * 0.85, // ~90..138
    scrapeCooldown: 0,
    onRail: false,
    railCooldown: 0,
    railTimer: 0,
    dashBoostTimer: 0,
    xDashes: 0,
    spinStolenRpm: 0,
    peakSpeed: 0,
    peakHit: 0,
    hits: 0,
    alive: true,
    finishState: null, // 'burst' | 'over' | 'xtreme' | 'spin'
    // Burst explosion shards state (for 3D animation after burst)
    burstTime: -1,
    burstAngle: 0,
  };
}

export function stadiumHeight(r, stadium) {
  // Smooth parabolic concave bowl
  const norm = Math.min(1.15, r / stadium.bowlRadius);
  return 0.028 * norm * norm;
}

/**
 * Run a full deterministic 480 Hz battle or solo spin test.
 * @param {Object} opts
 * @param {Object} opts.playerBuild
 * @param {Object|null} opts.rivalBuild - null for solo spin test
 * @param {string} opts.stadiumId
 * @param {number} [opts.seed=42]
 * @param {number} [opts.maxTime=45]
 * @param {boolean} [opts.recordFrames=true]
 */
export function simulateBattle({
  playerBuild,
  rivalBuild = null,
  stadiumId = 'xtreme',
  seed = 1337,
  maxTime = 50,
  recordFrames = true,
  playerLaunchBonus = 1.0,
  rivalLaunchBonus = 1.0,
}) {
  const stadium = byId(STADIUMS, stadiumId);
  const rng = makeRng(seed);
  const solo = !rivalBuild;

  const p1 = createBeyBody(playerBuild, -1, stadium, rng, playerLaunchBonus);
  const p2 = rivalBuild ? createBeyBody(rivalBuild, +1, stadium, rng, rivalLaunchBonus) : null;
  const beys = p2 ? [p1, p2] : [p1];

  const frames = [];
  const events = []; // { t, type: 'hit'|'xdash'|'burst'|'over'|'xtreme'|'spin', x, z, intensity, side }
  const sampleEvery = 8; // 480 / 8 = 60 FPS replay frames
  let step = 0;
  let winner = 0; // 1 = player, 2 = rival, 0 = draw/solo
  let finishType = solo ? 'solo' : 'draw';
  let points = 0;
  let endTime = 0;
  let extraAfterEnd = 0;
  let ended = false;
  let collisionCooldown = 0;
  let timeSinceHit = 0;

  const totalSteps = Math.floor(maxTime / DT);

  while (step < totalSteps) {
    const t = step * DT;
    if (collisionCooldown > 0) collisionCooldown -= DT;
    if (!solo && p1.alive && p2.alive) timeSinceHit += DT;

    // 1. Update each active Beyblade
    for (const b of beys) {
      if (!b.alive) {
        // Coast out slowly after KO/burst; freeze spinAngle on Burst so flying pieces never orbit in circles!
        b.x += b.vx * DT;
        b.z += b.vz * DT;
        const drag = b.finishState === 'burst' ? 6.5 : 3.5;
        b.vx *= Math.max(0, 1 - drag * DT);
        b.vz *= Math.max(0, 1 - drag * DT);
        b.omega = Math.max(0, b.omega - (b.finishState === 'burst' ? 1400 : 120) * DT);
        if (b.finishState !== 'burst') {
          b.spinAngle += b.spinDir * b.omega * DT;
        }
        continue;
      }

      const r = Math.hypot(b.x, b.z);
      const speed = Math.hypot(b.vx, b.vz);
      if (speed > b.peakSpeed) b.peakSpeed = speed;

      const rx = r > 1e-5 ? b.x / r : 1;
      const rz = r > 1e-5 ? b.z / r : 0;
      const tx = -rz * b.spinDir;
      const tz = rx * b.spinDir;
      const rNorm = Math.min(1.2, r / stadium.bowlRadius);

      // Bowl gravity pulling toward center — balanced so Attack tips can climb to the Xtreme Rail
      // after clashes while still diving back into the center clash zone!
      const bowlPull = stadium.slopeK * r * (1.02 + 1.65 * rNorm * rNorm);
      let ax = -rx * bowlPull;
      let az = -rz * bowlPull;

      // Tip friction & authentic Flower-Pattern dynamics (petals dive across center instead of circling forever!)
      const tip = b.specs.bit;
      const spinNorm = Math.min(1.2, b.omega / 850);
      const tiltMag = Math.hypot(b.tiltX, b.tiltZ);
      const tangVel = b.vx * tx + b.vz * tz;

      // Tangential drive sustains energetic flower orbits at high spin and decays as spin drops
      const energyFactor = Math.max(0.14, spinNorm * spinNorm);
      const orbitDrive = tip.orbitThrust * energyFactor * (0.34 + 0.95 * tiltMag) * (0.42 + 0.58 * rNorm) * 0.78;

      // True flower-petal cycle: alternates between outer Xtreme Rail climb and sharp inward center-cutting dive!
      const petalFreq = 3.4 + tip.orbitThrust * 2.1 + (b.side > 0 ? 0.55 : 0);
      const petalWave = Math.sin(t * petalFreq + b.flowerPhaseOffset);
      ax += tx * orbitDrive * (0.58 + 0.42 * petalWave);
      az += tz * orbitDrive * (0.58 + 0.42 * petalWave);

      // Radial petal plunge & ridge climb: Attack/Balance bits swing out toward the rail, then dive straight across center
      if (!solo && tip.orbitThrust > 0.45) {
        if (petalWave < -0.15) {
          const diveStrength = (-petalWave - 0.15) * tip.orbitThrust * spinNorm * 1.55;
          ax -= rx * diveStrength;
          az -= rz * diveStrength;
        } else if (petalWave > 0.45 && spinNorm > 0.55 && r < stadium.railRadius) {
          // Outward climb kick onto Xtreme Rail on high-energy attack petals
          const climbStrength = (petalWave - 0.45) * tip.orbitThrust * spinNorm * 1.45;
          ax += rx * climbStrength;
          az += rz * climbStrength;
        }
      }

      // Break symmetric opposite-orbit lock: when two Beys orbit without clashing for >0.42s,
      // dish precession & tangential scrub pulls both inward into the center clash zone
      const other = !solo ? (b === p1 ? p2 : p1) : null;
      if (other && other.alive && timeSinceHit > 0.42) {
        const drought = Math.min(2.6, timeSinceHit - 0.42);
        ax -= tx * tangVel * (0.68 * drought);
        az -= tz * tangVel * (0.68 * drought);
        const dxO = other.x - b.x;
        const dzO = other.z - b.z;
        const dO = Math.hypot(dxO, dzO);
        if (dO > 1e-4) {
          const seek = (0.42 + 0.56 * tip.orbitThrust) * drought;
          ax += (dxO / dO) * seek;
          az += (dzO / dO) * seek;
        }
      }

      // Linear viscous & surface tip drag
      const dragCoeff = (0.46 + tip.tipFriction * 1.95) * stadium.frictionMul;
      ax -= b.vx * dragCoeff;
      az -= b.vz * dragCoeff;

      // Xtreme Rail engagement!
      if (b.railCooldown > 0) b.railCooldown -= DT;
      if (
        stadium.hasRail &&
        !b.onRail &&
        b.railCooldown <= 0 &&
        r >= stadium.railRadius - 0.030 &&
        r <= stadium.railRadius + 0.024 &&
        b.omega > 260 &&
        speed > 0.28
      ) {
        // Gear catches rail when moving clockwise along outer edge
        const catchProb = tip.xDashPower * 0.72 * (tangVel > 0.08 ? 1 : 0.35);
        if (tangVel > 0.08 && rng() < catchProb * DT * 22) {
          b.onRail = true;
          b.railTimer = 0.22 + 0.08 * tip.xDashPower;
          b.xDashes += 1;
          events.push({ t, type: 'xdash', x: b.x, z: b.z, intensity: tip.xDashPower, side: b.side });
        }
      }

      if (b.onRail) {
        b.railTimer -= DT;
        // Pin to rail radius and blast tangentially into an Xtreme Dash
        const dashSpeed = 1.24 + tip.xDashPower * 0.58 * spinNorm;
        b.vx = tx * dashSpeed - rx * 0.16;
        b.vz = tz * dashSpeed - rz * 0.16;
        // X-Dash costs spin stamina (Rush 10-tooth drains less!)
        const dashDrain = tip.gearTeeth === 10 ? 95 : 145;
        b.omega = Math.max(0, b.omega - dashDrain * DT);

        if (b.railTimer <= 0 || b.omega < 220) {
          b.onRail = false;
          b.railCooldown = 1.85;
          // Slingshot explosively inward across center aimed toward opponent!
          const launchSpeed = 1.28 + tip.xDashPower * 0.56 * spinNorm;
          if (other && other.alive) {
            const aimX = other.x * 0.82 - b.x;
            const aimZ = other.z * 0.82 - b.z;
            const aimLen = Math.hypot(aimX, aimZ) || 1;
            b.vx = (aimX / aimLen) * launchSpeed;
            b.vz = (aimZ / aimLen) * launchSpeed;
          } else {
            b.vx = -rx * launchSpeed * 0.88 + tx * launchSpeed * 0.44;
            b.vz = -rz * launchSpeed * 0.88 + tz * launchSpeed * 0.44;
          }
          // Brief post-dash impact boost window so slingshot strikes hit with full Xtreme Dash force
          b.dashBoostTimer = 0.45;
        }
      } else {
        // Integrate linear velocity
        b.vx += ax * DT;
        b.vz += az * DT;
      }
      if (b.dashBoostTimer > 0) b.dashBoostTimer -= DT;

      // Integrate position
      b.x += b.vx * DT;
      b.z += b.vz * DT;

      // Spin decay (realistic Beyblade stamina: ~55s Attack Flat, ~145s Wizard Rod Ball; battles resolve in 4–22s)
      const soloScale = solo ? 0.56 : 1.35;
      const cxStam = b.specs.cxAssist ? b.specs.cxAssist.staminaMul : 1;
      const baseDecay = ((7.8 + tip.staminaDrag * 7.2) * soloScale) / Math.max(0.55, b.specs.blade.stamina * b.specs.ratchet.stamina * b.specs.mod.staminaMul * cxStam);
      const speedLoss = speed * tip.tipFriction * (solo ? 5.2 : 11.5);
      if (b.scrapeCooldown > 0) b.scrapeCooldown -= DT;
      const tiltScrape = tiltMag > 0.24 ? ((tiltMag - 0.24) * 28) / Math.max(0.6, tip.lad) : 0;
      if (!ended && tiltMag > 0.24 && b.omega > MIN_SPIN_RAD && b.omega < 340 && b.scrapeCooldown <= 0) {
        b.scrapeCooldown = 0.22;
        events.push({ t: +t.toFixed(3), type: 'scrape', x: b.x, z: b.z, side: b.side });
      }
      const rpmDrop = (baseDecay + speedLoss + tiltScrape) * stadium.frictionMul;
      b.omega = Math.max(0, b.omega - rpmDrop * DT);
      b.spinAngle += b.spinDir * b.omega * DT;

      // Gyroscopic righting + low-RPM death wobble
      const righting = 2.4 * spinNorm;
      b.tiltX += (-b.tiltX * righting - b.vx * 0.14) * DT;
      b.tiltZ += (-b.tiltZ * righting - b.vz * 0.14) * DT;
      if (b.omega < 180) {
        const wobbleAmp = (1 - b.omega / 180) * 0.34;
        b.tiltX = Math.cos(t * 22) * wobbleAmp;
        b.tiltZ = Math.sin(t * 22) * wobbleAmp;
      }

      // Boundary wall & KO pockets check
      const newR = Math.hypot(b.x, b.z);
      const rim = stadium.bowlRadius;
      if (newR > rim) {
        const ang = Math.atan2(b.z, b.x);
        const radVel = (b.vx * b.x + b.vz * b.z) / newR;
        const inXtreme = angleInArc(ang, stadium.xtremeZone.angle, stadium.xtremeZone.halfWidth);
        const inOver = stadium.overZones.some((zObj) => angleInArc(ang, zObj.angle, zObj.halfWidth));

        // Can only fly into a pocket if radial velocity is strong enough to clear the stadium lip
        // Tight mini bowls get a slightly taller wall lip so intense close-quarters clashes play out
        const tightBonus = stadium.bowlRadius < 0.19 ? 0.26 : 0;
        const lipThreshold = (inXtreme ? 1.50 : 1.32) + tightBonus;
        if (!solo && (inXtreme || inOver) && radVel > lipThreshold) {
          b.alive = false;
          b.finishState = inXtreme ? 'xtreme' : 'over';
          // Push out into the pocket visually
          b.x = Math.cos(ang) * (rim + 0.055);
          b.z = Math.sin(ang) * (rim + 0.055);
          b.vx = Math.cos(ang) * 0.4;
          b.vz = Math.sin(ang) * 0.4;
          events.push({ t, type: b.finishState, x: b.x, z: b.z, intensity: radVel, side: b.side });
        } else {
          // Deflect off polycarbonate stadium wall
          const nx = b.x / newR;
          const nz = b.z / newR;
          b.x = nx * (rim - 0.002);
          b.z = nz * (rim - 0.002);
          const vn = b.vx * nx + b.vz * nz;
          if (vn > 0) {
            const wallBounce = 0.56;
            b.vx -= (1 + wallBounce) * vn * nx;
            b.vz -= (1 + wallBounce) * vn * nz;
            b.omega = Math.max(0, b.omega - vn * 26);
          }
        }
      }

      // Spin-out check
      if (b.alive && b.omega <= MIN_SPIN_RAD) {
        b.alive = false;
        b.finishState = 'spin';
        events.push({ t, type: 'spin', x: b.x, z: b.z, intensity: 0.4, side: b.side });
      }
    }

    // 2. Blade-to-Blade Collision (when both alive)
    if (p2 && p1.alive && p2.alive) {
      const dx = p2.x - p1.x;
      const dz = p2.z - p1.z;
      const dist = Math.hypot(dx, dz);
      const minDist = p1.radiusM + p2.radiusM;

      if (dist < minDist && dist > 1e-6) {
        const nx = dx / dist;
        const nz = dz / dist;
        // Separate penetration
        const overlap = minDist - dist;
        const totalM = p1.massKg + p2.massKg;
        p1.x -= nx * overlap * (p2.massKg / totalM);
        p1.z -= nz * overlap * (p2.massKg / totalM);
        p2.x += nx * overlap * (p1.massKg / totalM);
        p2.z += nz * overlap * (p1.massKg / totalM);

        const rvx = p2.vx - p1.vx;
        const rvz = p2.vz - p1.vz;
        const velAlongNormal = rvx * nx + rvz * nz;

        if (velAlongNormal < 0 || collisionCooldown <= 0) {
          const closingSpeed = Math.max(0.25, -velAlongNormal);
          const contactX = (p1.x + p2.x) * 0.5;
          const contactZ = (p1.z + p2.z) * 0.5;

          // Combine linear closing speed + rotational blade-tip recoil smash
          const avgRecoil = (p1.specs.blade.recoil + p2.specs.blade.recoil) * 0.5;
          const restitution = Math.min(1.08, 0.62 + avgRecoil * 0.24);
          const baseJ = (-(1 + restitution) * Math.min(velAlongNormal, -0.35)) / (1 / p1.massKg + 1 / p2.massKg);

          // Asymmetric knockback: regular clashes bounce Beys crisply across the bowl,
          // while Xtreme Dash slingshots & rubber contact blades deliver explosive hits;
          // Silver Wolf's free-spinning outer plastic ring noticeably damps incoming recoil!
          const p1Rubber = p1.specs.blade.gimmick === 'rubber_contact' ? 1.14 : 1.0;
          const p2Rubber = p2.specs.blade.gimmick === 'rubber_contact' ? 1.14 : 1.0;
          const p1FreeSpinDamp = p1.specs.blade.gimmick === 'free_spin_ring' ? 0.80 : 1.0;
          const p2FreeSpinDamp = p2.specs.blade.gimmick === 'free_spin_ring' ? 0.80 : 1.0;

          const p1Boost = (p1.onRail || p1.dashBoostTimer > 0) ? 1.55 : 1.0;
          const p2Boost = (p2.onRail || p2.dashBoostTimer > 0) ? 1.55 : 1.0;
          const p1Strike = p1.specs.attackScore * p1Boost * p1Rubber * (p1.omega / 840);
          const p2Strike = p2.specs.attackScore * p2Boost * p2Rubber * (p2.omega / 840);

          const rawKnock2 = (baseJ / p2.massKg) * (0.62 + 0.34 * (p1Strike / Math.max(0.65, p2.specs.defenseScore))) * p2FreeSpinDamp;
          const rawKnock1 = (baseJ / p1.massKg) * (0.62 + 0.34 * (p2Strike / Math.max(0.65, p1.specs.defenseScore))) * p1FreeSpinDamp;
          const p2Knock = Math.min(p1Boost > 1 ? 2.15 : 1.58, rawKnock2);
          const p1Knock = Math.min(p2Boost > 1 ? 2.15 : 1.58, rawKnock1);

          // Tangential spin-clash kick: same-spin shears hard, opposite-spin meshes smoothly (Spin-Steal!)
          const oppositeSpin = p1.spinDir !== p2.spinDir;
          const tx = -nz;
          const tz = nx;
          const shearKick = (0.14 + closingSpeed * 0.22) * avgRecoil * (oppositeSpin ? 0.42 : 1.0);

          p1.vx -= nx * p1Knock - tx * shearKick;
          p1.vz -= nz * p1Knock - tz * shearKick;
          p2.vx += nx * p2Knock + tx * shearKick;
          p2.vz += nz * p2Knock + tz * shearKick;

          // Disengage rail after hard contact
          p1.onRail = false;
          p2.onRail = false;

          // Tilt shock
          p1.tiltX += -nx * Math.min(0.28, p1Knock * 0.14);
          p1.tiltZ += -nz * Math.min(0.28, p1Knock * 0.14);
          p2.tiltX += nx * Math.min(0.28, p2Knock * 0.14);
          p2.tiltZ += nz * Math.min(0.28, p2Knock * 0.14);

          // Spin loss & Opposite-Spin Equalization (Spin Steal!)
          const impactEnergy = closingSpeed + 0.35 * (p1Strike + p2Strike);
          if (oppositeSpin) {
            // Meshing gear-like contact: much softer mutual spin loss + genuine RPM transfer from faster to slower Bey!
            p1.omega = Math.max(0, p1.omega - (8 + impactEnergy * 10) / p1.specs.defenseScore);
            p2.omega = Math.max(0, p2.omega - (8 + impactEnergy * 10) / p2.specs.defenseScore);

            const omegaDiff = p1.omega - p2.omega; // >0 means p1 faster -> p2 steals; <0 means p2 faster -> p1 steals
            if (Math.abs(omegaDiff) > 25) {
              const receiver = omegaDiff > 0 ? p2 : p1;
              const donor = omegaDiff > 0 ? p1 : p2;
              const stealRatio = Math.min(0.32, 0.12 * receiver.specs.bit.lad);
              const transfer = Math.abs(omegaDiff) * stealRatio;
              donor.omega = Math.max(0, donor.omega - transfer * 0.85);
              receiver.omega += transfer * 0.72;
              const stolenRpm = Math.round((transfer * 0.72 * 60) / (Math.PI * 2));
              receiver.spinStolenRpm += stolenRpm;
              if (stolenRpm >= 140) {
                events.push({ t, type: 'steal', x: contactX, z: contactZ, intensity: 1.1, side: receiver.side });
              }
            }
          } else {
            p1.omega = Math.max(0, p1.omega - (18 + impactEnergy * 24) / p1.specs.defenseScore);
            p2.omega = Math.max(0, p2.omega - (18 + impactEnergy * 24) / p2.specs.defenseScore);
          }

          // Height-advantage Ratchet Sniping Burst Damage!
          // Shorter Bey strikes taller Bey's Ratchet directly -> strong burst multiplier
          const p1UnderBonus = p1.heightMm < p2.heightMm ? 1 + (p2.heightMm - p1.heightMm) * 0.22 * p1.specs.blade.uppercut : 1.0;
          const p2UnderBonus = p2.heightMm < p1.heightMm ? 1 + (p1.heightMm - p2.heightMm) * 0.22 * p2.specs.blade.uppercut : 1.0;

          const dmgToP2 = (3.1 + Math.min(2.4, closingSpeed) * 5.0) * p1Strike * p1UnderBonus;
          const dmgToP1 = (3.1 + Math.min(2.4, closingSpeed) * 5.0) * p2Strike * p2UnderBonus;

          p2.burstDamage += dmgToP2;
          p1.burstDamage += dmgToP1;

          p1.hits += 1;
          p2.hits += 1;
          timeSinceHit = 0;
          if (closingSpeed > p1.peakHit) p1.peakHit = closingSpeed;
          if (closingSpeed > p2.peakHit) p2.peakHit = closingSpeed;

          collisionCooldown = 0.065;
          events.push({ t, type: 'hit', x: contactX, z: contactZ, intensity: Math.min(2.5, closingSpeed + 0.4), side: 0 });

          // Check Burst!
          if (p2.burstDamage >= p2.burstThreshold && p2.burstDamage >= p1.burstDamage) {
            p2.alive = false;
            p2.finishState = 'burst';
            p2.burstTime = t;
            p2.burstAngle = Math.atan2(p2.vz, p2.vx);
            events.push({ t, type: 'burst', x: p2.x, z: p2.z, intensity: 2.4, side: p2.side });
          } else if (p1.burstDamage >= p1.burstThreshold) {
            p1.alive = false;
            p1.finishState = 'burst';
            p1.burstTime = t;
            p1.burstAngle = Math.atan2(p1.vz, p1.vx);
            events.push({ t, type: 'burst', x: p1.x, z: p1.z, intensity: 2.4, side: p1.side });
          }
        }
      }
    }

    // 3. Determine match end
    if (!ended) {
      if (solo) {
        if (!p1.alive) {
          ended = true;
          endTime = t;
          finishType = 'solo';
        }
      } else if (!p1.alive || !p2.alive) {
        ended = true;
        endTime = t;
        if (!p1.alive && !p2.alive) {
          winner = 0;
          finishType = 'draw';
          points = 0;
        } else if (!p2.alive) {
          winner = 1;
          finishType = p2.finishState;
          points = finishType === 'xtreme' ? 3 : finishType === 'spin' ? 1 : 2;
        } else {
          winner = 2;
          finishType = p1.finishState;
          points = finishType === 'xtreme' ? 3 : finishType === 'spin' ? 1 : 2;
        }
      }
    } else {
      extraAfterEnd += DT;
      // Record 1.15 s aftermath on burst (0.85 s otherwise) so ballistic bounce & settle play out cleanly
      if (extraAfterEnd >= (finishType === 'burst' ? 1.15 : 0.85)) break;
    }

    // 4. Record 60 FPS keyframe for deterministic playback & replay scrubbing
    if (recordFrames && step % sampleEvery === 0) {
      frames.push({
        t,
        p1: {
          x: p1.x, z: p1.z, spin: p1.spinAngle, rpm: Math.round((p1.omega * 60) / (Math.PI * 2)),
          tx: p1.tiltX, tz: p1.tiltZ, onRail: p1.onRail,
          burstPct: Math.min(100, Math.round((p1.burstDamage / p1.burstThreshold) * 100)),
          alive: p1.alive, state: p1.finishState, burstTime: p1.burstTime, burstAngle: p1.burstAngle,
        },
        p2: p2 ? {
          x: p2.x, z: p2.z, spin: p2.spinAngle, rpm: Math.round((p2.omega * 60) / (Math.PI * 2)),
          tx: p2.tiltX, tz: p2.tiltZ, onRail: p2.onRail,
          burstPct: Math.min(100, Math.round((p2.burstDamage / p2.burstThreshold) * 100)),
          alive: p2.alive, state: p2.finishState, burstTime: p2.burstTime, burstAngle: p2.burstAngle,
        } : null,
      });
    }

    step += 1;
  }

  if (!ended) {
    endTime = step * DT;
    if (!solo && p2) {
      winner = p1.omega >= p2.omega ? 1 : 2;
      finishType = 'spin';
      points = 1;
    }
  }

  return {
    seed,
    stadiumId,
    solo,
    winner, // 1 player, 2 rival, 0 draw/solo
    finishType, // 'xtreme' | 'burst' | 'over' | 'spin' | 'draw' | 'solo'
    points,
    duration: +endTime.toFixed(2),
    totalReplayDuration: frames.length ? frames[frames.length - 1].t : endTime,
    stats: {
      p1PeakSpeed: +p1.peakSpeed.toFixed(2),
      p1PeakHit: +p1.peakHit.toFixed(2),
      p1XDashes: p1.xDashes,
      p1SpinStolen: p1.spinStolenRpm,
      p1BurstTaken: Math.min(100, Math.round((p1.burstDamage / p1.burstThreshold) * 100)),
      p2BurstTaken: p2 ? Math.min(100, Math.round((p2.burstDamage / p2.burstThreshold) * 100)) : 0,
      hits: p1.hits,
    },
    events,
    frames,
  };
}

/**
 * Compute live Garage telemetry cards directly from physics + bench metrics.
 */
export function evaluateGarageTelemetry(build, stadiumId = 'xtreme') {
  const specs = resolveBuildSpecs(build);
  // Run a fast deterministic solo bench spin (no frame recording) for authentic Solo Spin seconds
  const soloSim = simulateBattle({
    playerBuild: build,
    rivalBuild: null,
    stadiumId,
    seed: 101,
    maxTime: 180,
    recordFrames: false,
  });

  // Scale realistic peak impact speed (m/s)
  const impactSpeed = +(1.6 + specs.attackScore * 2.15 * (specs.launchRpm / 9000)).toFixed(1);
  const soloSpinSec = Math.round(soloSim.duration); // Real stadium 45–165s bench duration
  const koDefense = Math.min(99, Math.round(42 + specs.defenseScore * 34 + (specs.mass - 40) * 1.4));
  const burstLock = specs.burstLockPct;

  // Engineering advisory key
  let adviceKey = 'warn_balanced_ok';
  let adviceSeverity = 'good';
  if (specs.ratchet.height >= 8.0 && specs.bit.type === 'ATTACK') {
    adviceKey = 'warn_tall_attack';
    adviceSeverity = 'warn';
  } else if (specs.bit.xDashPower >= 1.24 && specs.launchTilt < 8) {
    adviceKey = 'warn_self_ko';
    adviceSeverity = 'warn';
  } else if (burstLock < 56) {
    adviceKey = 'warn_low_burst';
    adviceSeverity = 'warn';
  }

  return {
    impactSpeed, // ~2.4 - 6.2 m/s
    soloSpinSec, // ~40 - 165 s
    koDefense,   // 0 - 99 pts
    burstLock,   // 0 - 99 %
    // Normalized 0..1 bars for the Dango-style telemetry meter
    bars: {
      impact: Math.min(1, Math.max(0.12, (impactSpeed - 1.8) / 4.2)),
      stamina: Math.min(1, Math.max(0.12, (soloSpinSec - 25) / 135)),
      defense: Math.min(1, Math.max(0.12, koDefense / 100)),
      burst: Math.min(1, Math.max(0.12, burstLock / 100)),
    },
    specs,
    adviceKey,
    adviceSeverity,
  };
}

/**
 * Counterfactual Setup Advisor: after a loss, test candidate single-part / tilt tweaks
 * against the exact same opponent & seed and return up to 3 winning / improved fixes.
 */
export function runSetupAdvisor(playerBuild, rivalBuild, stadiumId, seed, ownedParts) {
  const candidates = [
    { label: 'Ratchet → 9-60', patch: { ratchet: '9-60' }, partType: 'ratchet', partId: '9-60', cost: 130 },
    { label: 'Ratchet → 5-60', patch: { ratchet: '5-60' }, partType: 'ratchet', partId: '5-60', cost: 80 },
    { label: 'Bit → Rush (R)', patch: { bit: 'rush' }, partType: 'bit', partId: 'rush', cost: 140 },
    { label: 'Bit → Hexa (H)', patch: { bit: 'hexa' }, partType: 'bit', partId: 'hexa', cost: 160 },
    { label: 'Bit → Ball (B)', patch: { bit: 'ball' }, partType: 'bit', partId: 'ball', cost: 0 },
    { label: 'Bit → Low Flat (LF)', patch: { bit: 'low_flat' }, partType: 'bit', partId: 'low_flat', cost: 110 },
    { label: 'Launch Tilt → 15°', patch: { launchTilt: 15 }, partType: 'launch', partId: null, cost: 0 },
    { label: 'Launch Pos → Inner', patch: { launchPos: 'inner' }, partType: 'launch', partId: null, cost: 0 },
    { label: 'Blade → Phoenix Wing', patch: { blade: 'phoenix_wing' }, partType: 'blade', partId: 'phoenix_wing', cost: 220 },
  ];

  const wins = [];
  for (const c of candidates) {
    // Skip no-op suggestions
    const keys = Object.keys(c.patch);
    if (keys.every((k) => playerBuild[k] === c.patch[k])) continue;

    const testBuild = { ...playerBuild, ...c.patch };
    const sim = simulateBattle({
      playerBuild: testBuild,
      rivalBuild,
      stadiumId,
      seed,
      maxTime: 45,
      recordFrames: false,
    });
    if (sim.winner === 1) {
      const isOwned = !c.partId || (ownedParts[c.partType] && ownedParts[c.partType].includes(c.partId));
      wins.push({
        label: c.label,
        patch: c.patch,
        partType: c.partType,
        partId: c.partId,
        cost: isOwned ? 0 : c.cost,
        finishType: sim.finishType,
        points: sim.points,
        duration: sim.duration,
      });
    }
    if (wins.length >= 3) break;
  }
  return wins;
}
