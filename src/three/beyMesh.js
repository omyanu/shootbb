import * as THREE from 'three';
import { byId, BLADES, RATCHETS, BITS, CX_ASSISTS } from '../data/parts.js';

// Scale: 1 scene unit = 10 cm (Beyblade diameter ~0.46 units, Stadium diameter ~4.3 units)
export const WORLD_SCALE = 10;

// Cached Procedural PBR Texture Pack (Brushed Die-Cast Alloy Roughness + Bump + Normal + Crevice AO)
let cachedMetalMaps = null;
function getMetalPbrMaps() {
  if (cachedMetalMaps) return cachedMetalMaps;
  const size = 256;
  const rCanvas = document.createElement('canvas');
  const bCanvas = document.createElement('canvas');
  const nCanvas = document.createElement('canvas');
  const aCanvas = document.createElement('canvas');
  rCanvas.width = bCanvas.width = nCanvas.width = aCanvas.width = size;
  rCanvas.height = bCanvas.height = nCanvas.height = aCanvas.height = size;

  const rCtx = rCanvas.getContext('2d');
  const bCtx = bCanvas.getContext('2d');
  const nCtx = nCanvas.getContext('2d');
  const aCtx = aCanvas.getContext('2d');

  rCtx.fillStyle = '#3c3c3c';
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  // Fine brushed zinc-alloy micro-grain
  for (let i = 0; i < 420; i++) {
    const y = (i * 19) % size;
    const v = 108 + ((i * 53) % 44);
    bCtx.fillStyle = `rgb(${v},${v},${v})`;
    bCtx.fillRect(0, y, size, 1);
    const rv = 36 + ((i * 37) % 38);
    rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rCtx.fillRect(0, y, size, 2);
  }
  bCtx.strokeStyle = 'rgba(225,225,225,0.14)';
  bCtx.lineWidth = 1.4;
  for (let r = 20; r < 140; r += 14) {
    bCtx.beginPath();
    bCtx.arc(128, 128, r, 0, Math.PI * 2);
    bCtx.stroke();
  }

  const bImg = bCtx.getImageData(0, 0, size, size).data;
  const nImg = nCtx.createImageData(size, size);
  const sample = (x, y) => bImg[(((y + size) % size) * size + ((x + size) % size)) * 4] / 255;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (sample(x + 1, y) - sample(x - 1, y)) * 1.8;
      const dy = (sample(x, y + 1) - sample(x, y - 1)) * 1.8;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);
      const idx = (y * size + x) * 4;
      nImg.data[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      nImg.data[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      nImg.data[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      nImg.data[idx + 3] = 255;
    }
  }
  nCtx.putImageData(nImg, 0, 0);

  const aoGrad = aCtx.createRadialGradient(128, 128, 28, 128, 128, 128);
  aoGrad.addColorStop(0, '#9e9e9e');
  aoGrad.addColorStop(0.55, '#ffffff');
  aoGrad.addColorStop(1, '#d6d6d6');
  aCtx.fillStyle = aoGrad;
  aCtx.fillRect(0, 0, size, size);

  const wrap = (c) => {
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2, 2);
    return tex;
  };

  cachedMetalMaps = {
    roughnessMap: wrap(rCanvas),
    bumpMap: wrap(bCanvas),
    normalMap: wrap(nCanvas),
    aoMap: wrap(aCanvas),
  };
  return cachedMetalMaps;
}

// High-RPM Radial Motion-Blur Disc Texture (swirling alloy + core color streaks!)
function createSpinBlurTexture(metalHex, accentHex, spinDir = 1) {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;

  for (let i = 0; i < 42; i++) {
    const a0 = (i / 42) * Math.PI * 2;
    const sweep = (0.35 + (i % 4) * 0.14) * spinDir;
    const r = 74 + (i % 7) * 8;
    ctx.strokeStyle = i % 3 === 0 ? accentHex : metalHex;
    ctx.globalAlpha = i % 3 === 0 ? 0.34 : 0.28;
    ctx.lineWidth = i % 2 === 0 ? 11 : 6;
    ctx.beginPath();
    ctx.arc(cx, cy, r, a0, a0 + sweep, spinDir < 0);
    ctx.stroke();
  }
  ctx.globalAlpha = 0.42;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cy, 118, 0, Math.PI * 2);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Custom Fresnel Rim Light Aura Shader
function createFresnelAuraMaterial(colorHex) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uIntensity: { value: 0.22 },
    },
    vertexShader: `
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uIntensity;
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      void main() {
        float fresnel = pow(1.0 - max(dot(normalize(vNormalW), normalize(vViewDir)), 0.0), 2.8);
        float alpha = fresnel * uIntensity;
        gl_FragColor = vec4(uColor * (1.2 + fresnel * 1.3), alpha);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.FrontSide,
  });
}

// ============================================================================
// HIGH-RES 512x512 ILLUSTRATED BEYBLADE X GEAR CHIP / BIT CHIP AVATAR ART
// ============================================================================
function resolveAvatarFamily(blade) {
  const id = blade.id || '';
  if (id === 'dran_brave') return 'dran_brave';
  if (id.startsWith('dran_')) return 'dran';
  if (id.startsWith('wizard_')) return 'wizard';
  if (id.startsWith('phoenix_')) return 'phoenix';
  if (id.startsWith('shark_')) return 'shark';
  if (id.startsWith('hells_')) return 'hells';
  if (id.startsWith('knight_')) return 'knight';
  if (id.includes('dragoon') || id.includes('drake')) return 'dragoon';
  if (id.includes('wolf')) return 'wolf';
  if (id.includes('unicorn')) return 'unicorn';
  if (id.includes('tyranno')) return 'tyranno';
  if (id.includes('whale')) return 'whale';
  return 'dran';
}

function drawDragonAvatar(ctx, primary, flameColor, eyeColor, fierceFlames = false) {
  // Background flame energy bursts
  if (fierceFlames) {
    for (const s of [-1, 1]) {
      ctx.save();
      ctx.scale(s, 1);
      ctx.fillStyle = flameColor;
      ctx.strokeStyle = '#090d16';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(28, 35);
      ctx.lineTo(148, -32);
      ctx.lineTo(116, 12);
      ctx.lineTo(162, 34);
      ctx.lineTo(94, 62);
      ctx.lineTo(126, 98);
      ctx.lineTo(32, 72);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  // Swept dragon horns & crest spikes
  ctx.fillStyle = primary;
  ctx.strokeStyle = '#090d16';
  ctx.lineWidth = 11;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(0, -148);
  ctx.lineTo(28, -94);
  ctx.lineTo(86, -134);
  ctx.lineTo(74, -66);
  ctx.lineTo(132, -82);
  ctx.lineTo(96, -16);
  ctx.lineTo(114, 34);
  ctx.lineTo(66, 62);
  ctx.lineTo(44, 118);
  ctx.lineTo(0, 134);
  ctx.lineTo(-44, 118);
  ctx.lineTo(-66, 62);
  ctx.lineTo(-114, 34);
  ctx.lineTo(-96, -16);
  ctx.lineTo(-132, -82);
  ctx.lineTo(-74, -66);
  ctx.lineTo(-86, -134);
  ctx.lineTo(-28, -94);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Metallic snout bridge highlight
  ctx.fillStyle = '#e0f2fe';
  ctx.beginPath();
  ctx.moveTo(0, -110);
  ctx.lineTo(24, -46);
  ctx.lineTo(16, 20);
  ctx.lineTo(0, 38);
  ctx.lineTo(-16, 20);
  ctx.lineTo(-24, -46);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Roaring open maw + razor white fangs
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.moveTo(-66, 40);
  ctx.lineTo(0, 26);
  ctx.lineTo(66, 40);
  ctx.lineTo(52, 102);
  ctx.lineTo(0, 118);
  ctx.lineTo(-52, 102);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Upper & lower fangs
  ctx.fillStyle = '#f8fafc';
  ctx.lineWidth = 6;
  const upperFangs = [-52, -26, 0, 26, 52];
  for (const fx of upperFangs) {
    ctx.beginPath();
    ctx.moveTo(fx - 12, 38);
    ctx.lineTo(fx, fx === 0 ? 74 : 68);
    ctx.lineTo(fx + 12, 38);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  const lowerFangs = [-34, 0, 34];
  for (const fx of lowerFangs) {
    ctx.beginPath();
    ctx.moveTo(fx - 10, 102);
    ctx.lineTo(fx, 76);
    ctx.lineTo(fx + 10, 102);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Fierce glowing eyes
  for (const s of [-1, 1]) {
    ctx.save();
    ctx.scale(s, 1);
    ctx.fillStyle = eyeColor;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(18, -16);
    ctx.lineTo(80, -48);
    ctx.lineTo(68, -6);
    ctx.lineTo(24, 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}

function drawWizardAvatar(ctx, accentColor) {
  // Golden-amber starburst aura behind Wizard (like UX-03 Wizard Rod!)
  ctx.fillStyle = '#f97316';
  ctx.beginPath();
  for (let i = 0; i < 16; i++) {
    const r = i % 2 === 0 ? 168 : 112;
    const a = (i * Math.PI) / 8;
    if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fill();

  // Hooded cloak silhouette
  ctx.fillStyle = '#1e1b4b';
  ctx.strokeStyle = '#090d16';
  ctx.lineWidth = 11;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(10, -144);
  ctx.lineTo(108, -72);
  ctx.lineTo(126, 98);
  ctx.lineTo(18, 128);
  ctx.lineTo(-78, 92);
  ctx.lineTo(-56, -54);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Pointed golden wizard hat / hood trim
  ctx.fillStyle = accentColor || '#facc15';
  ctx.beginPath();
  ctx.moveTo(-42, -52);
  ctx.lineTo(16, -152);
  ctx.lineTo(116, -58);
  ctx.lineTo(84, -22);
  ctx.lineTo(18, -68);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Glowing eyes inside shadow hood
  ctx.fillStyle = '#fde047';
  ctx.beginPath();
  ctx.moveTo(12, -20); ctx.lineTo(52, -32); ctx.lineTo(44, -8); ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(64, -26); ctx.lineTo(94, -36); ctx.lineTo(86, -12); ctx.closePath();
  ctx.fill();

  // Outstretched casting white-gloved hand on left (iconic Wizard Rod pose!)
  ctx.fillStyle = '#f8fafc';
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(-126, -12);
  ctx.lineTo(-84, -66);
  ctx.lineTo(-68, -22);
  ctx.lineTo(-44, -84);
  ctx.lineTo(-32, -24);
  ctx.lineTo(-10, -68);
  ctx.lineTo(-12, 8);
  ctx.lineTo(-52, 48);
  ctx.lineTo(-114, 34);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Electric lightning bolts crackling from palm!
  ctx.fillStyle = '#fef08a';
  ctx.strokeStyle = '#090d16';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(-18, -12);
  ctx.lineTo(-96, 22);
  ctx.lineTo(-56, 36);
  ctx.lineTo(-124, 108);
  ctx.lineTo(-22, 54);
  ctx.lineTo(-52, 38);
  ctx.lineTo(38, -2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function drawPhoenixAvatar(ctx) {
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#090d16';
  ctx.lineWidth = 10;

  // Blazing spread wings
  for (const s of [-1, 1]) {
    ctx.save();
    ctx.scale(s, 1);
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.moveTo(10, 42);
    ctx.lineTo(148, -68);
    ctx.lineTo(122, -4);
    ctx.lineTo(160, 14);
    ctx.lineTo(98, 66);
    ctx.lineTo(120, 104);
    ctx.lineTo(18, 92);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.moveTo(18, 22);
    ctx.lineTo(116, -42);
    ctx.lineTo(84, 18);
    ctx.lineTo(114, 36);
    ctx.lineTo(28, 64);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Phoenix crown & hooked golden beak
  ctx.fillStyle = '#ef4444';
  ctx.beginPath();
  ctx.moveTo(0, -148);
  ctx.lineTo(34, -84);
  ctx.lineTo(66, -116);
  ctx.lineTo(54, -22);
  ctx.lineTo(0, 62);
  ctx.lineTo(-54, -22);
  ctx.lineTo(-66, -116);
  ctx.lineTo(-34, -84);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#fde047';
  ctx.beginPath();
  ctx.moveTo(-26, 6);
  ctx.lineTo(0, 96);
  ctx.lineTo(26, 6);
  ctx.lineTo(0, -18);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function drawSharkAvatar(ctx) {
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#090d16';
  ctx.lineWidth = 10;

  // Swept dorsal & side fins
  ctx.fillStyle = '#7c3aed';
  ctx.beginPath();
  ctx.moveTo(-10, -148);
  ctx.lineTo(66, -72);
  ctx.lineTo(138, -28);
  ctx.lineTo(96, 68);
  ctx.lineTo(0, 126);
  ctx.lineTo(-104, 66);
  ctx.lineTo(-136, -34);
  ctx.lineTo(-62, -80);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // White cyber-shark jaw arch
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.arc(0, 34, 78, Math.PI, 0, false);
  ctx.lineTo(64, 92);
  ctx.lineTo(0, 112);
  ctx.lineTo(-64, 92);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.lineWidth = 6;
  for (let i = -3; i <= 3; i++) {
    const fx = i * 20;
    ctx.beginPath();
    ctx.moveTo(fx - 10, 26);
    ctx.lineTo(fx, 64);
    ctx.lineTo(fx + 10, 26);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Glowing crimson-cyan eyes
  for (const s of [-1, 1]) {
    ctx.fillStyle = '#22d3ee';
    ctx.beginPath();
    ctx.moveTo(s * 24, -42);
    ctx.lineTo(s * 76, -64);
    ctx.lineTo(s * 64, -22);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}

function drawHellsAvatar(ctx) {
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#090d16';
  ctx.lineWidth = 10;

  // Crossed crimson scythe blades
  for (const s of [-1, 1]) {
    ctx.save();
    ctx.scale(s, 1);
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.moveTo(-24, 118);
    ctx.lineTo(84, -124);
    ctx.lineTo(146, -42);
    ctx.lineTo(94, -48);
    ctx.lineTo(24, 118);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Reaper hood & glowing skull mask
  ctx.fillStyle = '#18181b';
  ctx.beginPath();
  ctx.moveTo(0, -132);
  ctx.lineTo(82, -52);
  ctx.lineTo(66, 94);
  ctx.lineTo(0, 128);
  ctx.lineTo(-66, 94);
  ctx.lineTo(-82, -52);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.moveTo(0, -76);
  ctx.lineTo(52, -28);
  ctx.lineTo(38, 66);
  ctx.lineTo(0, 88);
  ctx.lineTo(-38, 66);
  ctx.lineTo(-52, -28);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Fiery glowing eyes
  for (const s of [-1, 1]) {
    ctx.fillStyle = '#ff4a3d';
    ctx.beginPath();
    ctx.moveTo(s * 10, -12);
    ctx.lineTo(s * 42, -30);
    ctx.lineTo(s * 34, 6);
    ctx.closePath();
    ctx.fill();
  }
}

function drawKnightAvatar(ctx) {
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#090d16';
  ctx.lineWidth = 10;

  // Armored shield crest
  ctx.fillStyle = '#16a34a';
  ctx.beginPath();
  ctx.moveTo(0, -142);
  ctx.lineTo(116, -78);
  ctx.lineTo(96, 64);
  ctx.lineTo(0, 138);
  ctx.lineTo(-96, 64);
  ctx.lineTo(-116, -78);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Silver knight helm visor
  ctx.fillStyle = '#e2e8f0';
  ctx.beginPath();
  ctx.moveTo(0, -112);
  ctx.lineTo(74, -52);
  ctx.lineTo(58, 72);
  ctx.lineTo(0, 108);
  ctx.lineTo(-58, 72);
  ctx.lineTo(-74, -52);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Glowing emerald visor slit + vertical steel ridge
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(-58, -18, 116, 26);
  ctx.fillStyle = '#4ade80';
  ctx.fillRect(-48, -11, 96, 12);
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(-10, -104, 20, 198);
  ctx.strokeRect(-10, -104, 20, 198);
}

function drawBeastGenericAvatar(ctx, family, accentColor, coreColor) {
  if (family === 'wolf') {
    drawDragonAvatar(ctx, '#cbd5e1', '#38bdf8', '#22d3ee', false);
  } else if (family === 'tyranno') {
    drawDragonAvatar(ctx, '#dc2626', '#facc15', '#fde047', true);
  } else if (family === 'unicorn') {
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#090d16';
    ctx.lineWidth = 10;
    // Dual light/dark split background
    ctx.fillStyle = '#db2777';
    ctx.beginPath(); ctx.arc(0, 0, 152, -Math.PI / 2, Math.PI / 2); ctx.fill();
    ctx.fillStyle = '#06b6d4';
    ctx.beginPath(); ctx.arc(0, 0, 152, Math.PI / 2, Math.PI * 1.5); ctx.fill();
    // Spiraled golden unicorn horn
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.moveTo(0, -156); ctx.lineTo(28, -20); ctx.lineTo(-28, -20); ctx.closePath();
    ctx.fill(); ctx.stroke();
    // Armored equine head
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.moveTo(-68, -28); ctx.lineTo(0, -52); ctx.lineTo(68, -28);
    ctx.lineTo(54, 86); ctx.lineTo(0, 122); ctx.lineTo(-54, 86); ctx.closePath();
    ctx.fill(); ctx.stroke();
  } else if (family === 'whale') {
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#090d16';
    ctx.lineWidth = 10;
    ctx.fillStyle = '#0284c7';
    ctx.beginPath();
    ctx.moveTo(-124, 34); ctx.quadraticCurveTo(-76, -124, 48, -112);
    ctx.quadraticCurveTo(138, -82, 122, 42); ctx.lineTo(68, 98);
    ctx.lineTo(-96, 86); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#e0f2fe';
    ctx.beginPath();
    ctx.moveTo(-88, 62); ctx.quadraticCurveTo(16, 18, 108, 42);
    ctx.lineTo(64, 96); ctx.lineTo(-78, 88); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fde047';
    ctx.beginPath(); ctx.arc(38, -26, 18, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  } else {
    drawDragonAvatar(ctx, accentColor || '#2563eb', coreColor || '#ff4a3d', '#fde047', true);
  }
}

function makeGearChipTexture(blade, emblem, useCustomEmblem, accentColor, coreColor, numberText = '01', spinDir = 1) {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;

  // Radial glossy foil sticker backing
  const bg = ctx.createRadialGradient(cx, cy, 18, cx, cy, 240);
  bg.addColorStop(0, coreColor || '#38bdf8');
  bg.addColorStop(0.55, accentColor || '#1d4ed8');
  bg.addColorStop(1, '#090e1c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // Dynamic anime speed-lines radiating behind character art
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  for (let i = 0; i < 18; i++) {
    const a = (i * Math.PI * 2) / 18;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * 240, Math.sin(a) * 240);
    ctx.lineTo(Math.cos(a + 0.09) * 240, Math.sin(a + 0.09) * 240);
    ctx.closePath();
    ctx.fill();
  }

  if (useCustomEmblem && emblem && emblem !== 'avatar') {
    // User chose a custom geometric stamp in Paint & Stickers
    ctx.fillStyle = accentColor || '#ffd21a';
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 10;
    if (emblem === 'bolt') {
      ctx.beginPath();
      ctx.moveTo(28, -134); ctx.lineTo(-84, 12); ctx.lineTo(-8, 12);
      ctx.lineTo(-36, 134); ctx.lineTo(88, -16); ctx.lineTo(12, -16);
      ctx.closePath(); ctx.fill(); ctx.stroke();
    } else if (emblem === 'wing') {
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(0, 72); ctx.lineTo(s * 140, -80); ctx.lineTo(s * 96, -112);
        ctx.lineTo(s * 28, -20); ctx.lineTo(0, -116);
        ctx.closePath(); ctx.fill(); ctx.stroke();
      }
    } else if (emblem === 'fang') {
      ctx.beginPath();
      ctx.moveTo(-116, -92); ctx.lineTo(-44, 112); ctx.lineTo(0, -8);
      ctx.lineTo(44, 112); ctx.lineTo(116, -92); ctx.lineTo(44, -32);
      ctx.lineTo(0, -96); ctx.lineTo(-44, -32);
      ctx.closePath(); ctx.fill(); ctx.stroke();
    } else if (emblem === 'star') {
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? 128 : 52;
        const a = (i * Math.PI) / 5 - Math.PI / 2;
        if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath(); ctx.fill(); ctx.stroke();
    } else if (emblem === 'shield') {
      ctx.beginPath();
      ctx.moveTo(0, -128); ctx.lineTo(108, -72); ctx.lineTo(88, 48);
      ctx.lineTo(0, 128); ctx.lineTo(-88, 48); ctx.lineTo(-108, -72);
      ctx.closePath(); ctx.fill(); ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, 100, 0, Math.PI * 2);
      ctx.lineWidth = 24;
      ctx.strokeStyle = accentColor || '#ffd21a';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 44, 0, Math.PI * 2);
      ctx.fillStyle = '#f8fafc';
      ctx.fill();
    }
  } else {
    // Authentic Beast Avatar Character Illustration!
    const family = resolveAvatarFamily(blade);
    if (family === 'dran') {
      drawDragonAvatar(ctx, '#38bdf8', '#facc15', '#fef08a', false);
    } else if (family === 'dran_brave') {
      drawDragonAvatar(ctx, '#0ea5e9', '#f97316', '#fef08a', true);
    } else if (family === 'wizard') {
      drawWizardAvatar(ctx, '#facc15');
    } else if (family === 'phoenix') {
      drawPhoenixAvatar(ctx);
    } else if (family === 'shark') {
      drawSharkAvatar(ctx);
    } else if (family === 'hells') {
      drawHellsAvatar(ctx);
    } else if (family === 'knight') {
      drawKnightAvatar(ctx);
    } else if (family === 'dragoon') {
      drawDragonAvatar(ctx, '#1d4ed8', '#ef4444', '#fde047', true);
    } else {
      drawBeastGenericAvatar(ctx, family, accentColor, coreColor);
    }
  }
  ctx.restore();

  // Authentic Beyblade X Gear Chip outer ring frame + spin direction arrows
  const ringColor = blade.subSystem === 'CX' ? '#f8fafc' : blade.subSystem === 'UX' ? '#111827' : '#e2e8f0';
  ctx.strokeStyle = '#090d16';
  ctx.lineWidth = 54;
  ctx.beginPath();
  ctx.arc(cx, cy, 224, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = ringColor;
  ctx.lineWidth = 30;
  ctx.beginPath();
  ctx.arc(cx, cy, 224, 0, Math.PI * 2);
  ctx.stroke();

  // Technical radial ticks & spin arrows on Gear Chip bezel
  ctx.strokeStyle = blade.subSystem === 'UX' ? (accentColor || '#ffd21a') : '#0f172a';
  ctx.lineWidth = 5;
  for (let i = 0; i < 24; i++) {
    const a = (i * Math.PI) / 12;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 212, cy + Math.sin(a) * 212);
    ctx.lineTo(cx + Math.cos(a) * 234, cy + Math.sin(a) * 234);
    ctx.stroke();
  }

  // Compact top/bottom technical badge (spin direction + player number)
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = 'rgba(9, 13, 22, 0.90)';
  ctx.beginPath();
  ctx.roundRect(-62, 146, 124, 38, 8);
  ctx.fill();
  ctx.strokeStyle = spinDir === -1 ? '#38bdf8' : (accentColor || '#ffd21a');
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = spinDir === -1 ? '#38bdf8' : '#f8fafc';
  ctx.font = 'italic 800 24px "Barlow Condensed", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${spinDir === -1 ? 'L-SPIN' : blade.subSystem} #${numberText}`, 0, 166);
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// Piecewise-linear polar profile evaluator
function evalProfile(u, keys) {
  const uu = ((u % 1) + 1) % 1;
  for (let i = 0; i < keys.length - 1; i++) {
    const [a, ra] = keys[i];
    const [b, rb] = keys[i + 1];
    if (uu >= a && uu <= b) {
      const f = (uu - a) / Math.max(1e-5, b - a);
      return ra + (rb - ra) * f;
    }
  }
  return keys[0][1];
}

// ============================================================================
// TRUE 3D SCULPTED PARAMETRIC LOFTED DIE-CAST BLADE GEOMETRY
// Real upper-attack slopes, beveled sword spines, undercuts & inner windows!
// ============================================================================
const SCULPT_PROFILES = {
  // BX-01 Dran Sword: 3 wide swept forward dragon swords rising into razor upper-attack crests!
  sword3: {
    n: 3,
    rivets: 3,
    rivetPhase: 0.56,
    rivetR: 0.77,
    rOut: [[0, 0.74], [0.06, 0.90], [0.22, 0.98], [0.54, 1.05], [0.76, 1.08], [0.84, 0.85], [0.92, 0.75], [1, 0.74]],
    rIn:  [[0, 0.52], [0.16, 0.62], [0.46, 0.66], [0.74, 0.58], [0.88, 0.51], [1, 0.52]],
    slope:[[0, -0.004], [0.10, 0.006], [0.36, 0.018], [0.68, 0.032], [0.78, 0.030], [0.86, 0.002], [1, -0.004]],
  },
  // CX-01 Dran Brave: 3 upturned heavy dragon horns with deep trailing notches!
  brave3: {
    n: 3,
    rivets: 3,
    rivetPhase: 0.52,
    rivetR: 0.79,
    rOut: [[0, 0.71], [0.07, 0.88], [0.26, 0.98], [0.50, 0.94], [0.68, 1.07], [0.78, 1.11], [0.85, 0.83], [0.93, 0.72], [1, 0.71]],
    rIn:  [[0, 0.56], [0.18, 0.68], [0.48, 0.72], [0.74, 0.64], [0.88, 0.55], [1, 0.56]],
    slope:[[0, -0.004], [0.12, 0.010], [0.46, 0.020], [0.74, 0.042], [0.80, 0.036], [0.87, 0.000], [1, -0.004]],
  },
  // UX-03 Wizard Rod: iconic wide 5-scallop circular outer-heavy ring with HUGE yellow core + 5 counterbore rivets!
  rod5: {
    n: 5,
    rivets: 5,
    rivetPhase: 0.50,
    rivetR: 0.85,
    rOut: [[0, 0.94], [0.16, 1.01], [0.50, 1.03], [0.84, 1.01], [1, 0.94]],
    rIn:  [[0, 0.66], [0.22, 0.70], [0.50, 0.72], [0.78, 0.70], [1, 0.66]],
    slope:[[0, 0.004], [0.24, 0.012], [0.50, 0.015], [0.76, 0.012], [1, 0.004]],
  },
  // BX-02 Hells Scythe: 4 curved grim-reaper scythe arcs with hooked notches
  scythe4: {
    n: 4,
    rivets: 4,
    rivetPhase: 0.45,
    rivetR: 0.78,
    rOut: [[0, 0.78], [0.10, 0.96], [0.38, 1.02], [0.68, 0.99], [0.82, 0.92], [0.90, 0.79], [1, 0.78]],
    rIn:  [[0, 0.54], [0.24, 0.64], [0.64, 0.64], [0.88, 0.54], [1, 0.54]],
    slope:[[0, 0.000], [0.18, 0.014], [0.56, 0.022], [0.80, 0.016], [0.92, 0.000], [1, 0.000]],
  },
  // BX-03 Wizard Arrow: 2 sweeping wide aerodynamic bow arcs
  arrow2: {
    n: 2,
    rivets: 4,
    rivetPhase: 0.25,
    rivetR: 0.80,
    rOut: [[0, 0.81], [0.08, 0.94], [0.24, 1.02], [0.50, 1.03], [0.76, 1.00], [0.88, 0.88], [0.94, 0.82], [1, 0.81]],
    rIn:  [[0, 0.56], [0.22, 0.68], [0.50, 0.70], [0.78, 0.66], [1, 0.56]],
    slope:[[0, 0.002], [0.25, 0.014], [0.52, 0.016], [0.80, 0.010], [1, 0.002]],
  },
  // BX-04 Knight Shield: 6 flat-faced octagonal armored fortress shield blocks
  shield6: {
    n: 6,
    rivets: 6,
    rivetPhase: 0.50,
    rivetR: 0.79,
    rOut: [[0, 0.84], [0.12, 0.98], [0.46, 1.00], [0.80, 0.98], [0.90, 0.85], [1, 0.84]],
    rIn:  [[0, 0.56], [0.30, 0.62], [0.70, 0.62], [1, 0.56]],
    slope:[[0, 0.006], [0.22, 0.018], [0.50, 0.020], [0.78, 0.018], [1, 0.006]],
  },
  // BX-14 Shark Edge: 2 brutal steeply-raked triangular uppercut shark fins!
  shark2: {
    n: 2,
    rivets: 2,
    rivetPhase: 0.60,
    rivetR: 0.76,
    rOut: [[0, 0.68], [0.10, 0.74], [0.28, 0.86], [0.52, 1.00], [0.68, 1.11], [0.75, 1.05], [0.82, 0.76], [0.92, 0.69], [1, 0.68]],
    rIn:  [[0, 0.50], [0.30, 0.58], [0.66, 0.62], [0.84, 0.50], [1, 0.50]],
    slope:[[0, -0.010], [0.18, -0.002], [0.44, 0.018], [0.68, 0.040], [0.75, 0.036], [0.84, -0.004], [1, -0.010]],
  },
  // BX-20 Dran Dagger: 6 sharp angled sawtooth barrage daggers
  dagger6: {
    n: 6,
    rivets: 6,
    rivetPhase: 0.34,
    rivetR: 0.77,
    rOut: [[0, 0.77], [0.10, 0.96], [0.32, 1.05], [0.64, 0.93], [0.84, 0.80], [1, 0.77]],
    rIn:  [[0, 0.54], [0.35, 0.61], [0.75, 0.58], [1, 0.54]],
    slope:[[0, 0.000], [0.18, 0.022], [0.34, 0.028], [0.72, 0.010], [1, 0.000]],
  },
  // BX-23 Phoenix Wing: 3 layered heavy double-stepped feathered crimson wings!
  wing3: {
    n: 3,
    rivets: 3,
    rivetPhase: 0.58,
    rivetR: 0.78,
    rOut: [[0, 0.74], [0.08, 0.95], [0.26, 1.03], [0.42, 0.94], [0.55, 1.04], [0.78, 1.08], [0.86, 0.85], [0.93, 0.75], [1, 0.74]],
    rIn:  [[0, 0.52], [0.22, 0.62], [0.60, 0.64], [0.88, 0.52], [1, 0.52]],
    slope:[[0, 0.000], [0.14, 0.022], [0.32, 0.028], [0.44, 0.016], [0.74, 0.036], [0.86, 0.006], [1, 0.000]],
  },
  // BX-33 Tyranno Beat: 3 chunky stepped serrated T-Rex jaws
  tyranno3: {
    n: 3,
    rivets: 3,
    rivetPhase: 0.54,
    rivetR: 0.78,
    rOut: [[0, 0.75], [0.08, 0.99], [0.28, 1.05], [0.38, 0.94], [0.52, 1.06], [0.74, 1.01], [0.84, 0.84], [0.94, 0.76], [1, 0.75]],
    rIn:  [[0, 0.53], [0.26, 0.61], [0.68, 0.62], [1, 0.53]],
    slope:[[0, 0.002], [0.16, 0.026], [0.38, 0.014], [0.60, 0.034], [0.84, 0.008], [1, 0.002]],
  },
  // BX-34 Cobalt Dragoon (LEFT SPIN!): 4 reverse-swept dragon claws!
  dragoon4: {
    n: 4,
    rev: true,
    rivets: 4,
    rivetPhase: 0.45,
    rivetR: 0.79,
    rOut: [[0, 0.74], [0.07, 0.93], [0.26, 1.02], [0.60, 1.06], [0.78, 1.08], [0.86, 0.85], [0.93, 0.75], [1, 0.74]],
    rIn:  [[0, 0.54], [0.24, 0.64], [0.66, 0.64], [1, 0.54]],
    slope:[[0, -0.004], [0.14, 0.010], [0.56, 0.028], [0.78, 0.034], [0.88, 0.002], [1, -0.004]],
  },
  // BX-36 Whale Wave: 5 thick heavy angled smash wedge flukes
  whale5: {
    n: 5,
    rivets: 5,
    rivetPhase: 0.50,
    rivetR: 0.80,
    rOut: [[0, 0.79], [0.10, 0.97], [0.38, 1.03], [0.70, 1.05], [0.84, 0.87], [0.92, 0.80], [1, 0.79]],
    rIn:  [[0, 0.56], [0.32, 0.63], [0.74, 0.63], [1, 0.56]],
    slope:[[0, 0.004], [0.20, 0.028], [0.62, 0.018], [0.82, 0.008], [1, 0.004]],
  },
  // BX-00 Cobalt Drake: 4 blocky interlocking thick dragon plates
  drake4: {
    n: 4,
    rivets: 4,
    rivetPhase: 0.48,
    rivetR: 0.79,
    rOut: [[0, 0.79], [0.08, 0.98], [0.48, 1.03], [0.72, 1.02], [0.82, 0.86], [0.92, 0.80], [1, 0.79]],
    rIn:  [[0, 0.55], [0.28, 0.63], [0.70, 0.63], [1, 0.55]],
    slope:[[0, 0.004], [0.18, 0.024], [0.64, 0.026], [0.86, 0.008], [1, 0.004]],
  },
  // BX-49 Dran Strike: 6 ultra-heavy reinforced outer battle blades
  strike6: {
    n: 6,
    rivets: 6,
    rivetPhase: 0.48,
    rivetR: 0.81,
    rOut: [[0, 0.82], [0.10, 0.99], [0.42, 1.05], [0.74, 1.03], [0.86, 0.86], [1, 0.82]],
    rIn:  [[0, 0.56], [0.35, 0.64], [0.75, 0.64], [1, 0.56]],
    slope:[[0, 0.004], [0.22, 0.022], [0.62, 0.030], [0.84, 0.010], [1, 0.004]],
  },
  // UX-08 Silver Wolf: 6 crisp silver wolf-fang metal blades inside free-spinning ring
  wolf6: {
    n: 6,
    rivets: 6,
    rivetPhase: 0.48,
    rivetR: 0.79,
    rOut: [[0, 0.81], [0.14, 0.95], [0.46, 0.98], [0.76, 0.94], [0.88, 0.82], [1, 0.81]],
    rIn:  [[0, 0.58], [0.32, 0.65], [0.72, 0.65], [1, 0.58]],
    slope:[[0, 0.006], [0.28, 0.018], [0.58, 0.020], [0.86, 0.008], [1, 0.006]],
  },
  // UX-11 Impact Drake: 4 heavy dragon claws with stepped rubber-insert recesses
  impact4: {
    n: 4,
    rivets: 4,
    rivetPhase: 0.50,
    rivetR: 0.80,
    rOut: [[0, 0.77], [0.08, 0.99], [0.34, 1.05], [0.58, 0.96], [0.76, 1.03], [0.86, 0.82], [1, 0.77]],
    rIn:  [[0, 0.58], [0.30, 0.66], [0.70, 0.66], [1, 0.58]],
    slope:[[0, 0.004], [0.20, 0.026], [0.54, 0.020], [0.74, 0.032], [0.88, 0.006], [1, 0.004]],
  },
  // UX-17 Meteor Dragoon (LEFT SPIN!): 3 massive heavy reverse-swept meteor blades
  meteor3: {
    n: 3,
    rev: true,
    rivets: 3,
    rivetPhase: 0.54,
    rivetR: 0.80,
    rOut: [[0, 0.75], [0.08, 0.96], [0.30, 1.04], [0.64, 1.08], [0.80, 1.05], [0.88, 0.82], [1, 0.75]],
    rIn:  [[0, 0.57], [0.25, 0.67], [0.68, 0.66], [1, 0.57]],
    slope:[[0, -0.002], [0.16, 0.016], [0.54, 0.032], [0.78, 0.036], [0.88, 0.004], [1, -0.002]],
  },
};

function sampleBladeContour(blade, uFull) {
  const u = ((uFull % 1) + 1) % 1;
  if (blade.shape === 'buster1') {
    const rOut = evalProfile(u, [
      [0.00, 1.25], [0.04, 1.16], [0.10, 1.03], [0.18, 0.91], [0.28, 0.77],
      [0.42, 0.85], [0.54, 0.93], [0.66, 0.89], [0.76, 0.76], [0.85, 0.89],
      [0.93, 1.07], [0.97, 1.19], [1.00, 1.25],
    ]);
    const rIn = evalProfile(u, [
      [0.00, 0.60], [0.15, 0.64], [0.35, 0.58], [0.55, 0.62], [0.80, 0.58], [1.00, 0.60],
    ]);
    const slope = evalProfile(u, [
      [0.00, 0.034], [0.08, 0.026], [0.24, 0.004], [0.50, 0.016], [0.78, 0.004], [0.92, 0.026], [1.00, 0.034],
    ]);
    return { rOut, rIn, slope };
  }

  if (blade.shape === 'unicorn2') {
    if (u <= 0.5) {
      const sub = u * 2;
      return {
        rOut: 0.96 + 0.05 * Math.sin(sub * Math.PI),
        rIn: 0.62,
        slope: 0.012 + 0.006 * Math.sin(sub * Math.PI),
      };
    }
    const sub = (u - 0.5) * 2;
    return {
      rOut: evalProfile(sub, [
        [0.00, 0.92], [0.08, 0.80], [0.20, 1.04], [0.32, 0.84],
        [0.48, 1.07], [0.62, 0.84], [0.78, 1.05], [0.90, 0.82], [1.00, 0.92],
      ]),
      rIn: 0.58,
      slope: evalProfile(sub, [
        [0.00, 0.008], [0.20, 0.028], [0.32, 0.006], [0.48, 0.032], [0.62, 0.006], [0.78, 0.028], [1.00, 0.008],
      ]),
    };
  }

  const prof = SCULPT_PROFILES[blade.shape] || SCULPT_PROFILES.sword3;
  const rawU = (u * prof.n) % 1;
  const segU = prof.rev ? (1 - rawU) : rawU;
  return {
    rOut: evalProfile(segU, prof.rOut),
    rIn: evalProfile(segU, prof.rIn),
    slope: evalProfile(segU, prof.slope),
  };
}

function createSculptedBladeGeometry(blade, rBase) {
  const N = 220;
  // Precompute 8-point closed sculpted cross-section at every angle i = 0..N
  // Ordered along (r, y) loop so (pB - pA) x T_theta points strictly OUTWARD!
  const rings = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const th = u * Math.PI * 2;
    const { rOut: rOutM, rIn: rInM, slope } = sampleBladeContour(blade, u);

    const rOut = rBase * rOutM;
    const rIn = Math.min(rBase * rInM, rOut - rBase * 0.16);
    const w = Math.max(0.032, rOut - rIn);

    const cosT = Math.cos(th);
    const sinT = Math.sin(th);

    // 8 cross-section control points: inner lip -> inner bevel -> sculpted spine crest ->
    // outer upper chamfer -> razor outer strike wall -> lower undercut -> cavity ceiling!
    const section = [
      { r: rIn,           y: 0.044 + slope * 0.22 }, // 0: inner core edge
      { r: rIn + w * 0.20, y: 0.060 + slope * 0.58 }, // 1: inner crown bevel
      { r: rIn + w * 0.58, y: 0.070 + slope * 1.00 }, // 2: high sculpted blade spine ridge!
      { r: rOut - w * 0.13, y: 0.056 + slope * 0.72 }, // 3: outer upper chamfer shoulder
      { r: rOut,          y: 0.042 + slope * 0.34 }, // 4: outer strike edge top
      { r: rOut * 0.992,  y: 0.018 + Math.max(0, slope * 0.16) }, // 5: outer strike edge bottom
      { r: rOut - w * 0.24, y: 0.004 },              // 6: lower tapered undercut bevel
      { r: rIn + w * 0.08, y: 0.022 },               // 7: hollow underside Ratchet cavity ceiling
    ].map((pt) => ({
      x: pt.r * cosT,
      y: pt.y,
      z: -pt.r * sinT,
      u: (pt.r / rBase) * 0.48 * cosT + 0.5,
      v: (pt.r / rBase) * 0.48 * sinT + 0.5,
    }));
    rings.push(section);
  }

  const BANDS = 8;
  const positions = [];
  const uvs = [];
  const indices = [];
  let vCursor = 0;

  // Separate vertex stream per longitudinal bevel band -> smooth curved wings + crisp machined creases!
  for (let b = 0; b < BANDS; b++) {
    const bNext = (b + 1) % BANDS;
    const bandStart = vCursor;

    for (let i = 0; i <= N; i++) {
      const pA = rings[i][b];
      const pB = rings[i][bNext];
      positions.push(pA.x, pA.y, pA.z, pB.x, pB.y, pB.z);
      uvs.push(pA.u, pA.v, pB.u, pB.v);
      vCursor += 2;
    }

    for (let i = 0; i < N; i++) {
      const v00 = bandStart + i * 2;
      const v01 = v00 + 1;
      const v10 = v00 + 2;
      const v11 = v00 + 3;
      // Verified outward CCW winding: (v01 - v00) x (v11 - v00) = T_p x T_theta (outward!)
      indices.push(v00, v01, v11, v00, v11, v10);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// Translucent polycarbonate chassis shape matching each blade's lobes so colored plastic peeks out underneath!
function createChassisPlateGeometry(blade, rBase, height = 0.038, radiusScale = 0.78) {
  const shape = new THREE.Shape();
  const pts = 96;
  for (let i = 0; i <= pts; i++) {
    const u = i / pts;
    const th = u * Math.PI * 2;
    const { rOut } = sampleBladeContour(blade, u);
    const r = Math.min(rBase * radiusScale, rBase * rOut * 0.86);
    const x = Math.cos(th) * r;
    const y = Math.sin(th) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.006,
    bevelSegments: 2,
  });
  geo.rotateX(-Math.PI / 2);
  return geo;
}

// ============================================================================
// AUTHENTIC REAL-LIFE 2-PIECE BEVELED RATCHET GEOMETRY (1/3/4/5/6/9 LOBES!)
// ============================================================================
function createRatchetOuterShape(ratchet) {
  const shape = new THREE.Shape();
  const baseR = 0.142;
  const pts = 144;

  const lobeProfiles = {
    1: {
      fn: (u) => evalProfile(u, [
        [0.00, 1.48], [0.045, 1.46], [0.095, 1.24], [0.14, 1.03],
        [0.50, 1.00],
        [0.86, 1.03], [0.905, 1.24], [0.955, 1.46], [1.00, 1.48],
      ]),
    },
    3: {
      fn: (u) => evalProfile((u * 3) % 1, [
        [0.00, 1.34], [0.15, 1.32], [0.27, 1.06], [0.50, 0.99],
        [0.73, 1.06], [0.85, 1.32], [1.00, 1.34],
      ]),
    },
    4: {
      fn: (u) => evalProfile((u * 4) % 1, [
        [0.00, 1.31], [0.16, 1.29], [0.25, 1.04], [0.50, 1.00],
        [0.75, 1.04], [0.84, 1.29], [1.00, 1.31],
      ]),
    },
    5: {
      fn: (u) => evalProfile((u * 5) % 1, [
        [0.00, 1.29], [0.18, 1.27], [0.30, 1.05], [0.50, 1.00],
        [0.70, 1.05], [0.82, 1.27], [1.00, 1.29],
      ]),
    },
    6: {
      fn: (u) => evalProfile((u * 6) % 1, [
        [0.00, 1.27], [0.18, 1.25], [0.30, 1.04], [0.50, 1.00],
        [0.70, 1.04], [0.82, 1.25], [1.00, 1.27],
      ]),
    },
    9: {
      fn: (u) => evalProfile((u * 9) % 1, [
        [0.00, 1.21], [0.16, 1.19], [0.34, 1.06], [0.50, 1.03],
        [0.66, 1.06], [0.84, 1.19], [1.00, 1.21],
      ]),
    },
  };

  const prof = lobeProfiles[ratchet.lobes] || lobeProfiles[3];
  for (let i = 0; i <= pts; i++) {
    const u = i / pts;
    const t = u * Math.PI * 2;
    const r = baseR * prof.fn(u);
    const x = Math.cos(t) * r;
    const y = Math.sin(t) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();

  const hole = new THREE.Path();
  hole.absarc(0, 0, 0.104, 0, Math.PI * 2, true);
  shape.holes.push(hole);
  return shape;
}

function createPinionGearGeometry(teeth, radius, height) {
  const shape = new THREE.Shape();
  const steps = teeth * 4;
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI * 2;
    const phase = i % 4;
    const r = phase === 1 || phase === 2 ? radius * 1.19 : radius * 0.87;
    const x = Math.cos(t) * r;
    const y = Math.sin(t) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  return geo;
}

// Adds authentic recessed counterbore die-cast rivet bosses (iconic on Wizard Rod, Dran Sword, etc.)
function addCounterboreRivet(parent, x, y, z, chromeMat, darkCoreMat, scale = 1.0) {
  const boss = new THREE.Group();
  boss.position.set(x, y, z);

  // Outer chamfered silver collar ring
  const collar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.024 * scale, 0.029 * scale, 0.012 * scale, 18),
    chromeMat
  );
  collar.position.y = 0.004 * scale;
  boss.add(collar);

  // Deep dark counterbore well
  const well = new THREE.Mesh(
    new THREE.CylinderGeometry(0.015 * scale, 0.015 * scale, 0.014 * scale, 16),
    darkCoreMat
  );
  well.position.y = 0.0045 * scale;
  boss.add(well);

  // Inner metallic fastener pin head
  const pin = new THREE.Mesh(
    new THREE.CylinderGeometry(0.008 * scale, 0.008 * scale, 0.016 * scale, 12),
    chromeMat
  );
  pin.position.y = 0.005 * scale;
  boss.add(pin);

  parent.add(boss);
}

/**
 * Builds a high-fidelity sculpted 3D Beyblade X assembly
 * (Illustrated Gear Chip + 3D Sloped Die-Cast Blade + Translucent Polycarbonate Chassis +
 *  Counterbore Rivets + Gimmicks + Nested 2-Piece Ratchet + Bit).
 */
export function buildBeybladeMesh(build, playerNumber = '01') {
  const blade = byId(BLADES, build.blade);
  const ratchet = byId(RATCHETS, build.ratchet);
  const bit = byId(BITS, build.bit);
  const paint = build.paint || {};

  const metalColor = paint.metal || blade.defaultPaint.metal;
  const accentColor = paint.accent || blade.defaultPaint.accent;
  const coreColor = paint.core || blade.defaultPaint.core;
  const ratchetColor = paint.ratchet || ratchet.color;
  const ratchetCoreColor = ratchet.coreColor || '#e2e8f0';
  const bitColor = paint.bit || bit.color;
  const auraColor = paint.aura || accentColor || '#ffd21a';
  const emblem = paint.emblem || 'avatar';
  const useCustomEmblem = Boolean(paint.customEmblem);
  const spinDir = blade.spinDir === -1 ? -1 : 1;

  const root = new THREE.Group();
  const spinGroup = new THREE.Group();
  root.add(spinGroup);

  // Authentic compact Takara Tomy Beyblade X vertical proportions (Ratchet nests snugly under Blade!)
  const bitH = 0.088 + (bit.heightOffset * 0.007);
  const ratchetH = ratchet.height * 0.0094; // 0.052 .. 0.075
  const bladeBaseY = bitH + ratchetH * 0.36;
  const rBase = (blade.radius / 1000) * WORLD_SCALE;

  // --- Materials ---
  const pbrMaps = getMetalPbrMaps();
  const rawSilver = ['#d7e2f2', '#e2e8f0', '#dce4ef', '#d6dde8', '#cfd9e6', '#d2dae8', '#cbd5e1'];
  const isPaintedMetal = !rawSilver.includes(metalColor.toLowerCase());

  const metalMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(metalColor),
    metalness: isPaintedMetal ? 0.76 : 0.92,
    roughness: isPaintedMetal ? 0.28 : 0.20,
    roughnessMap: pbrMaps.roughnessMap,
    bumpMap: pbrMaps.bumpMap,
    bumpScale: 0.003,
    normalMap: pbrMaps.normalMap,
    normalScale: new THREE.Vector2(0.28, 0.28),
    aoMap: pbrMaps.aoMap,
    aoMapIntensity: 0.42,
    clearcoat: isPaintedMetal ? 0.92 : 0.48,
    clearcoatRoughness: 0.12,
  });

  // Luminous translucent polycarbonate chassis material (fast single-pass, gem-like clarity!)
  const polyGlassMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(accentColor),
    metalness: 0.06,
    roughness: 0.14,
    transparent: true,
    opacity: 0.80,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    sheen: 0.35,
    sheenColor: new THREE.Color(coreColor),
  });

  // Opaque bright core accent for internal molded ribs shining through the polycarbonate!
  const innerRibMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(coreColor),
    metalness: 0.20,
    roughness: 0.30,
  });

  const darkCoreMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    metalness: 0.36,
    roughness: 0.42,
  });

  const whiteLockMat = new THREE.MeshPhysicalMaterial({
    color: 0xf8fafc,
    metalness: 0.04,
    roughness: 0.18,
    clearcoat: 0.85,
  });

  const ratchetOuterMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(ratchetColor),
    metalness: 0.08,
    roughness: 0.18,
    transparent: true,
    opacity: 0.84,
    clearcoat: 0.85,
    clearcoatRoughness: 0.10,
  });

  const ratchetCoreMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(ratchetCoreColor),
    metalness: 0.08,
    roughness: 0.30,
  });

  const bitMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(bitColor),
    metalness: 0.10,
    roughness: 0.22,
    clearcoat: 0.62,
  });

  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe6eef8,
    metalness: 0.96,
    roughness: 0.12,
  });

  // ========================================================
  // LAYER 1: BIT (Performance Tip + Xtreme Gear Pinion + Disc)
  // ========================================================
  const bitGroup = new THREE.Group();
  bitGroup.userData.baseY = 0;

  let tipMesh;
  if (bit.tipShape === 'flat' || bit.tipShape === 'low_flat' || bit.tipShape === 'rush' || bit.tipShape === 'accel') {
    const tipR = bit.tipShape === 'rush' ? 0.032 : bit.tipShape === 'accel' ? 0.046 : 0.041;
    const tipGeo = new THREE.CylinderGeometry(tipR * 0.88, tipR, 0.044, 24);
    tipMesh = new THREE.Mesh(tipGeo, bitMat);
    tipMesh.position.y = 0.022;
  } else if (bit.tipShape === 'gear_flat' || bit.tipShape === 'gear_unite') {
    const extGear = new THREE.Mesh(createPinionGearGeometry(bit.gearTeeth, 0.045, 0.052), bitMat);
    extGear.position.y = 0.006;
    tipMesh = new THREE.Group();
    tipMesh.add(extGear);
    if (bit.tipShape === 'gear_unite') {
      const nub = new THREE.Mesh(new THREE.SphereGeometry(0.015, 16, 12), bitMat);
      nub.position.y = 0.012;
      tipMesh.add(nub);
    }
  } else if (bit.tipShape === 'ball' || bit.tipShape === 'orb' || bit.tipShape === 'narrow' || bit.tipShape === 'disc_ball') {
    const rBall = bit.tipShape === 'narrow' ? 0.021 : bit.tipShape === 'orb' ? 0.025 : 0.034;
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(rBall, 20, 16), bitMat);
    sphere.position.y = rBall;
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.029, rBall * 0.85, 0.036, 20), bitMat);
    neck.position.y = rBall + 0.022;
    tipMesh = new THREE.Group();
    tipMesh.add(sphere, neck);
    if (bit.tipShape === 'disc_ball') {
      // UX-03 Disc Ball: iconic wide free-style centrifugal disc!
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.114, 0.106, 0.016, 36), bitMat);
      disc.position.y = 0.068;
      tipMesh.add(disc);
    }
  } else if (bit.tipShape === 'needle' || bit.tipShape === 'high_needle' || bit.tipShape === 'wedge') {
    const coneH = bit.tipShape === 'high_needle' ? 0.054 : 0.046;
    const coneR = bit.tipShape === 'wedge' ? 0.026 : 0.035;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(coneR, coneH, 24), bitMat);
    cone.rotation.x = Math.PI;
    cone.position.y = coneH / 2;
    tipMesh = cone;
  } else if (bit.tipShape === 'hexa') {
    const hexCone = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.017, 0.048, 6), bitMat);
    hexCone.position.y = 0.024;
    tipMesh = hexCone;
  } else if (bit.tipShape === 'point') {
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.037, 0.037, 0.038, 24), bitMat);
    ring.position.y = 0.026;
    const nub = new THREE.Mesh(new THREE.SphereGeometry(0.015, 16, 12), bitMat);
    nub.position.y = 0.013;
    tipMesh = new THREE.Group();
    tipMesh.add(ring, nub);
  } else if (bit.tipShape === 'elevate') {
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.038, 0.042, 24), bitMat);
    skirt.position.y = 0.032;
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.031, 0.027, 0.022, 24), bitMat);
    foot.position.y = 0.011;
    tipMesh = new THREE.Group();
    tipMesh.add(skirt, foot);
  } else {
    const taper = new THREE.Mesh(new THREE.CylinderGeometry(0.037, 0.021, 0.046, 24), bitMat);
    taper.position.y = 0.023;
    tipMesh = taper;
  }
  bitGroup.add(tipMesh);

  // Xtreme Gear Pinion teeth (10 / 12 / 16 teeth)
  const gearR = bit.gearTeeth >= 16 ? 0.053 : bit.gearTeeth === 10 ? 0.043 : 0.047;
  const gearMesh = new THREE.Mesh(createPinionGearGeometry(bit.gearTeeth, gearR, 0.028), bitMat);
  gearMesh.position.y = 0.036;
  bitGroup.add(gearMesh);

  const shaftR = bit.burstLock >= 1.1 ? 0.035 : 0.025;
  const shaftH = Math.max(0.026, bitH - 0.052);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(shaftR, shaftR, shaftH, 20), bitMat);
  shaft.position.y = 0.054 + shaftH / 2;
  bitGroup.add(shaft);

  const flange = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.056, 0.012, 24), darkCoreMat);
  flange.position.y = bitH - 0.006;
  bitGroup.add(flange);

  spinGroup.add(bitGroup);

  // ========================================================
  // LAYER 2: AUTHENTIC 2-PIECE BEVELED RATCHET (Nested Under Blade!)
  // ========================================================
  const ratchetGroup = new THREE.Group();
  ratchetGroup.position.y = bitH;
  ratchetGroup.userData.baseY = bitH;

  const rOuterShape = createRatchetOuterShape(ratchet);
  const rOuterGeo = new THREE.ExtrudeGeometry(rOuterShape, {
    depth: ratchetH * 0.74,
    bevelEnabled: true,
    bevelThickness: 0.009,
    bevelSize: 0.008,
    bevelSegments: 2,
  });
  rOuterGeo.rotateX(-Math.PI / 2);
  const ratchetOuterMesh = new THREE.Mesh(rOuterGeo, ratchetOuterMat);
  ratchetOuterMesh.position.y = ratchetH * 0.12;
  ratchetOuterMesh.castShadow = true;
  ratchetGroup.add(ratchetOuterMesh);

  // Contrasting 2-tone Inner Core Cylinder
  const coreCyl = new THREE.Mesh(
    new THREE.CylinderGeometry(0.104, 0.100, ratchetH * 0.96, 28),
    ratchetCoreMat
  );
  coreCyl.position.y = ratchetH * 0.48;
  ratchetGroup.add(coreCyl);

  // Authentic Height-Indicator Step Ribs on inner core (55=0, 60=1, 70=2, 80=3 ribs)
  const ribCount = ratchet.height >= 7.8 ? 3 : ratchet.height >= 6.8 ? 2 : ratchet.height >= 5.8 ? 1 : 0;
  for (let ri = 0; ri < ribCount; ri++) {
    const rib = new THREE.Mesh(
      new THREE.TorusGeometry(0.105, 0.0042, 6, 32),
      darkCoreMat
    );
    rib.rotation.x = Math.PI / 2;
    rib.position.y = 0.013 + ri * 0.016;
    ratchetGroup.add(rib);
  }

  // 2 opposing lock tabs on top of Ratchet core (visible in Explode View!)
  for (let li = 0; li < 2; li++) {
    const a = li * Math.PI;
    const tab = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.015, 0.022), ratchetCoreMat);
    tab.position.set(Math.cos(a) * 0.088, ratchetH + 0.004, Math.sin(a) * 0.088);
    ratchetGroup.add(tab);
  }

  spinGroup.add(ratchetGroup);

  // ========================================================
  // LAYER 3: TRUE SCULPTED 3D DIE-CAST BLADE + POLYCARBONATE CHASSIS
  // ========================================================
  const bladeGroup = new THREE.Group();
  bladeGroup.position.y = bladeBaseY;
  bladeGroup.userData.baseY = bladeBaseY;

  // 3A. Parametric 3D Lofted Sloped Die-Cast Metal Ring
  const sculptedBladeGeo = createSculptedBladeGeometry(blade, rBase);
  const metalBlade = new THREE.Mesh(sculptedBladeGeo, metalMat);
  metalBlade.position.y = 0.014;
  metalBlade.castShadow = true;
  metalBlade.receiveShadow = true;
  bladeGroup.add(metalBlade);

  // 3B. Sculpted Translucent Polycarbonate Inner Deck + Molded Internal Ribs
  const polyPlateGeo = createChassisPlateGeometry(blade, rBase, 0.036, blade.subSystem === 'UX' ? 0.78 : 0.75);
  const polyDeck = new THREE.Mesh(polyPlateGeo, polyGlassMat);
  polyDeck.position.y = 0.024;
  bladeGroup.add(polyDeck);

  // Tapered translucent polycarbonate lower shroud wrapping smoothly toward the Ratchet (like real Dran Sword / Wizard Rod!)
  const lowerShroud = new THREE.Mesh(
    new THREE.CylinderGeometry(rBase * 0.75, rBase * 0.56, 0.036, 36),
    polyGlassMat
  );
  lowerShroud.position.y = 0.008;
  bladeGroup.add(lowerShroud);

  // Internal molded structural spokes & concentric gear ring shining through the translucent polycarbonate!
  const internalRing = new THREE.Mesh(
    new THREE.TorusGeometry(rBase * 0.54, 0.008, 8, 36),
    innerRibMat
  );
  internalRing.rotation.x = Math.PI / 2;
  internalRing.position.y = 0.056;
  bladeGroup.add(internalRing);

  const spokeCount = blade.shape === 'rod5' ? 5 : blade.shape === 'buster1' ? 4 : Math.max(3, Math.min(6, blade.bladeCount));
  for (let s = 0; s < spokeCount; s++) {
    const sa = (s * Math.PI * 2) / spokeCount + 0.25;
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(rBase * 0.34, 0.010, 0.016), innerRibMat);
    spoke.position.set(Math.cos(sa) * (rBase * 0.54), 0.058, -Math.sin(sa) * (rBase * 0.54));
    spoke.rotation.y = sa;
    bladeGroup.add(spoke);
  }

  // Dark underside mechanical mounting collar
  const mountCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.118, 0.114, 0.022, 24),
    darkCoreMat
  );
  mountCollar.position.y = -0.006;
  bladeGroup.add(mountCollar);

  // 3C. Authentic BX (Chrome) / UX (Colored Resin) / CX (White Lock Chip) Launcher Hook Collar Ring!
  const collarMat = blade.subSystem === 'CX' ? whiteLockMat : blade.subSystem === 'UX' ? polyGlassMat : chromeMat;
  const collarR = blade.subSystem === 'UX' ? 0.118 : 0.112;
  const hookCollar = new THREE.Mesh(
    new THREE.TorusGeometry(collarR, 0.014, 10, 36),
    collarMat
  );
  hookCollar.rotation.x = Math.PI / 2;
  hookCollar.position.y = 0.072;
  bladeGroup.add(hookCollar);

  // 3 authentic launcher hook arches + recessed dark prong slots around the Gear Chip!
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3 + Math.PI / 6;
    const slot = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.016, 0.018), darkCoreMat);
    slot.position.set(Math.cos(a) * (collarR + 0.008), 0.074, -Math.sin(a) * (collarR + 0.008));
    slot.rotation.y = a + Math.PI / 2;
    bladeGroup.add(slot);

    const arch = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.012, 0.014), collarMat);
    arch.position.set(Math.cos(a) * (collarR + 0.018), 0.079, -Math.sin(a) * (collarR + 0.018));
    arch.rotation.y = a + Math.PI / 2;
    bladeGroup.add(arch);
  }

  // 3D. Authentic Counterbore Die-Cast Rivet Bosses (signature 5-rivet ring on Wizard Rod, 3 on Dran Sword/Brave, etc.!)
  const prof = SCULPT_PROFILES[blade.shape];
  if (blade.shape === 'buster1') {
    // Dran Buster: 3 asymmetric rivets + bold raised central broadsword spine!
    addCounterboreRivet(bladeGroup, rBase * 0.78, 0.098, 0, chromeMat, darkCoreMat, 1.0);
    addCounterboreRivet(bladeGroup, -rBase * 0.68, 0.088, rBase * 0.34, chromeMat, darkCoreMat, 0.95);
    addCounterboreRivet(bladeGroup, -rBase * 0.68, 0.088, -rBase * 0.34, chromeMat, darkCoreMat, 0.95);

    const spine = new THREE.Mesh(new THREE.BoxGeometry(rBase * 0.66, 0.020, 0.042), polyGlassMat);
    spine.position.set(rBase * 0.68, 0.098, 0);
    bladeGroup.add(spine);
  } else if (prof) {
    const count = prof.rivets || prof.n;
    const rivetScale = blade.shape === 'rod5' ? 1.25 : 0.96;
    for (let k = 0; k < count; k++) {
      const uRivet = (k + prof.rivetPhase) / count;
      const th = uRivet * Math.PI * 2;
      const sample = sampleBladeContour(blade, uRivet);
      const rPos = rBase * Math.min(prof.rivetR || 0.79, sample.rOut * 0.85);
      const yPos = 0.076 + sample.slope * 0.82;
      addCounterboreRivet(
        bladeGroup,
        Math.cos(th) * rPos,
        yPos,
        -Math.sin(th) * rPos,
        chromeMat,
        darkCoreMat,
        rivetScale
      );
    }
  } else {
    // Unicorn Sting: 4 rivets around outer ring
    for (let k = 0; k < 4; k++) {
      const th = (k * Math.PI) / 2 + 0.4;
      addCounterboreRivet(
        bladeGroup,
        Math.cos(th) * rBase * 0.78,
        0.084,
        -Math.sin(th) * rBase * 0.78,
        chromeMat,
        darkCoreMat,
        0.95
      );
    }
  }

  // --- BLADE-SPECIFIC 3D HARDWARE GIMMICKS ---
  let freeSpinRingMesh = null;

  if (blade.gimmick === 'cx_assist') {
    // CX-01 Dran Brave: customizable CX Assist Blade (Slash / Round / Bumper) + white CX Lock Chip collar!
    const assistSpec = byId(CX_ASSISTS, build.cxAssist || 'slash');
    const assistMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(assistSpec.color),
      metalness: 0.08,
      roughness: 0.14,
      transparent: true,
      opacity: 0.82,
      clearcoat: 1.0,
    });
    let assistGeo;
    if (assistSpec.id === 'round') {
      assistGeo = new THREE.CylinderGeometry(rBase * 0.90, rBase * 0.86, 0.024, 40);
    } else if (assistSpec.id === 'bumper') {
      const sh = new THREE.Shape();
      for (let i = 0; i <= 72; i++) {
        const th = (i / 72) * Math.PI * 2;
        const r = rBase * (0.82 + 0.12 * Math.max(0, Math.cos(th * 6)));
        if (i === 0) sh.moveTo(Math.cos(th) * r, Math.sin(th) * r);
        else sh.lineTo(Math.cos(th) * r, Math.sin(th) * r);
      }
      assistGeo = new THREE.ExtrudeGeometry(sh, { depth: 0.022, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1 });
      assistGeo.rotateX(-Math.PI / 2);
    } else {
      assistGeo = createChassisPlateGeometry(blade, rBase, 0.022, 0.93);
    }
    const assistMesh = new THREE.Mesh(assistGeo, assistMat);
    assistMesh.position.y = assistSpec.id === 'round' ? 0.058 : 0.048;
    bladeGroup.add(assistMesh);

    const cxRing = new THREE.Mesh(new THREE.TorusGeometry(0.124, 0.012, 10, 36), whiteLockMat);
    cxRing.rotation.x = Math.PI / 2;
    cxRing.position.y = 0.080;
    bladeGroup.add(cxRing);
  }

  if (blade.gimmick === 'free_spin_ring') {
    // UX-08 Silver Wolf: real 3D translucent free-spinning outer plastic bumper ring!
    const ringMat = new THREE.MeshPhysicalMaterial({
      color: 0xdbeafe,
      roughness: 0.14,
      metalness: 0.05,
      transparent: true,
      opacity: 0.64,
      clearcoat: 1.0,
    });
    const ringGroup = new THREE.Group();
    const ringTorus = new THREE.Mesh(new THREE.TorusGeometry(rBase * 0.99, 0.020, 10, 48), ringMat);
    ringTorus.rotation.x = Math.PI / 2;
    ringGroup.add(ringTorus);
    for (let k = 0; k < 6; k++) {
      const ka = (k * Math.PI * 2) / 6;
      const notch = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.030, 0.018), ringMat);
      notch.position.set(Math.cos(ka) * (rBase * 1.01), 0, -Math.sin(ka) * (rBase * 1.01));
      notch.rotation.y = ka;
      ringGroup.add(notch);
    }
    ringGroup.position.y = 0.034;
    bladeGroup.add(ringGroup);
    freeSpinRingMesh = ringGroup;
  }

  if (blade.gimmick === 'rubber_contact') {
    // UX-11 Impact Drake: 4 visibly molded matte-crimson RUBBER contact inserts along the claw strike faces!
    const rubberMat = new THREE.MeshStandardMaterial({
      color: 0xe11d48,
      roughness: 0.88,
      metalness: 0.02,
    });
    for (let k = 0; k < 4; k++) {
      const ka = (k * Math.PI * 2) / 4 + 0.42;
      const pad = new THREE.Mesh(new THREE.BoxGeometry(0.040, 0.064, 0.056), rubberMat);
      pad.position.set(Math.cos(ka) * (rBase * 0.96), 0.052, -Math.sin(ka) * (rBase * 0.96));
      pad.rotation.y = ka + 0.35;
      bladeGroup.add(pad);
    }
  }

  spinGroup.add(bladeGroup);

  // ========================================================
  // LAYER 4: GEAR CHIP (512px Illustrated Beast Avatar + Glossy Acrylic Dome)
  // ========================================================
  const chipGroup = new THREE.Group();
  const chipY = bladeBaseY + 0.076;
  chipGroup.position.y = chipY;
  chipGroup.userData.baseY = chipY;

  const chipTex = makeGearChipTexture(blade, emblem, useCustomEmblem, accentColor, coreColor, playerNumber, spinDir);
  const chipR = blade.subSystem === 'UX' ? 0.104 : 0.098;
  const chipDisc = new THREE.Mesh(
    new THREE.CylinderGeometry(chipR, chipR + 0.004, 0.014, 36),
    [
      blade.subSystem === 'CX' ? whiteLockMat : chromeMat,
      new THREE.MeshStandardMaterial({ map: chipTex, roughness: 0.22, metalness: 0.16 }),
      darkCoreMat,
    ]
  );
  chipDisc.position.y = 0.007;
  chipGroup.add(chipDisc);

  // Subtle glossy curved acrylic dome over Gear Chip (crystal-clear character art without glare washout!)
  const domeMat = new THREE.MeshPhysicalMaterial({
    color: 0xdbeafe,
    roughness: 0.06,
    metalness: 0.02,
    transparent: true,
    opacity: 0.13,
    clearcoat: 0.55,
    clearcoatRoughness: 0.08,
    depthWrite: false,
  });
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(chipR + 0.002, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.34),
    domeMat
  );
  dome.position.y = -0.028;
  chipGroup.add(dome);

  spinGroup.add(chipGroup);

  // High-RPM realistic spin motion-blur disc + aura ring + Fresnel Rim shell
  const spinBlurTex = createSpinBlurTexture(metalColor, accentColor, spinDir);
  const spinBlurMat = new THREE.MeshBasicMaterial({
    map: spinBlurTex,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const spinBlurDisc = new THREE.Mesh(new THREE.CircleGeometry(rBase * 1.12, 48), spinBlurMat);
  spinBlurDisc.rotation.x = -Math.PI / 2;
  spinBlurDisc.position.y = bladeBaseY + 0.072;
  root.add(spinBlurDisc);

  const haloMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(auraColor).multiplyScalar(1.35),
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const halo = new THREE.Mesh(new THREE.RingGeometry(rBase * 0.80, rBase * 1.16, 48), haloMat);
  halo.rotation.x = -Math.PI / 2;
  halo.position.y = bladeBaseY + 0.044;
  root.add(halo);

  const fresnelMat = createFresnelAuraMaterial(auraColor);
  const fresnelShell = new THREE.Mesh(
    new THREE.TorusGeometry(rBase * 0.98, 0.040, 14, 48),
    fresnelMat
  );
  fresnelShell.rotation.x = Math.PI / 2;
  fresnelShell.position.y = bladeBaseY + 0.048;
  root.add(fresnelShell);

  root.userData = {
    spinGroup,
    spinDir,
    auraColor,
    bitGroup,
    ratchetGroup,
    bladeGroup,
    chipGroup,
    freeSpinRingMesh,
    haloMat,
    fresnelMat,
    chipTex,
    setExplode(amount) {
      bitGroup.position.y = bitGroup.userData.baseY;
      ratchetGroup.position.y = ratchetGroup.userData.baseY + amount * 0.11;
      bladeGroup.position.y = bladeGroup.userData.baseY + amount * 0.24;
      chipGroup.position.y = chipGroup.userData.baseY + amount * 0.35;
      fresnelShell.visible = amount < 0.1;
    },
    setSpinGlow(rpm) {
      const alpha = rpm > 1200 ? Math.min(0.52, ((rpm - 1200) / 8000) * 0.52) : 0;
      haloMat.opacity = alpha;
      const blurAlpha = rpm > 3600 ? Math.min(0.62, ((rpm - 3600) / 5600) * 0.62) : 0;
      spinBlurMat.opacity = blurAlpha;
      spinBlurDisc.rotation.z -= spinDir * 0.35;
      fresnelMat.uniforms.uIntensity.value = rpm > 800 ? Math.min(0.85, 0.22 + (rpm / 9000) * 0.6) : 0.16;
      if (freeSpinRingMesh) {
        freeSpinRingMesh.rotation.y -= 0.025 * (rpm > 500 ? 1 : 0.25);
      }
    },
    setBurstStress(burstPct) {
      // Visual pre-burst warning: once Lock <= 45% (burstPct >= 55), Ratchet visibly twists out of lock & Blade rattles!
      const stress = burstPct >= 55 ? Math.min(1, (burstPct - 55) / 45) : 0;
      if (stress <= 0) {
        ratchetGroup.rotation.y = 0;
        return;
      }
      ratchetGroup.rotation.y = stress * 0.42 * spinDir;
      bladeGroup.position.y = bladeGroup.userData.baseY + stress * 0.014;
      chipGroup.position.y = chipGroup.userData.baseY + stress * 0.014;
    },
    setBurstVisual(elapsedSinceBurst, impactAngle = 0, lockedSpinY = 0) {
      if (elapsedSinceBurst < 0) {
        bitGroup.position.set(0, bitGroup.userData.baseY, 0);
        bitGroup.rotation.set(0, 0, 0);
        ratchetGroup.position.set(0, ratchetGroup.userData.baseY, 0);
        ratchetGroup.rotation.set(0, 0, 0);
        bladeGroup.position.set(0, bladeGroup.userData.baseY, 0);
        bladeGroup.rotation.set(0, 0, 0);
        chipGroup.position.set(0, chipGroup.userData.baseY, 0);
        chipGroup.rotation.set(0, 0, 0);
        return;
      }
      // Realistic ballistic shatter: straight world-space ejection vectors + gravity + 1 floor bounce + settle!
      const t = Math.min(1.6, elapsedSinceBurst);
      const ballistic = (y0, vy0, floorY, rest = 0.34) => {
        const g = 9.8;
        const yFree = y0 + vy0 * t - 0.5 * g * t * t;
        if (yFree >= floorY) return { y: yFree, spinFrac: 1.0 };
        const disc = vy0 * vy0 + 2 * g * Math.max(0, y0 - floorY);
        const t1 = (vy0 + Math.sqrt(disc)) / g;
        const vy1 = Math.sqrt(disc) * rest;
        const dt1 = Math.max(0, t - t1);
        const yB = floorY + vy1 * dt1 - 0.5 * g * dt1 * dt1;
        if (yB >= floorY) return { y: yB, spinFrac: 0.48 };
        return { y: floorY, spinFrac: 0.0 };
      };
      // Exponential floor-friction slide so pieces burst out fast then settle naturally inside the bowl
      const slide = (speed, drag = 2.6) => (speed * (1 - Math.exp(-drag * t))) / drag;
      // Convert world impact angle into spinGroup's local XZ frame (spinGroup is frozen at burst!)
      const localBase = -impactAngle - lockedSpinY;

      // 1. Heavy Die-Cast Blade + Gear Chip: pops upward along knockback vector, flips once, settles flat!
      const bDir = localBase + 0.14;
      const bDist = slide(1.65, 2.3);
      const bArc = ballistic(bladeGroup.userData.baseY, 2.15, 0.032, 0.32);
      const bTilt = bArc.spinFrac > 0 ? Math.sin(t * 7.2) * 0.65 * bArc.spinFrac : 0;
      const bx = Math.cos(bDir) * bDist;
      const bz = Math.sin(bDir) * bDist;
      bladeGroup.position.set(bx, bArc.y, bz);
      bladeGroup.rotation.set(bTilt, t * 4.5 * bArc.spinFrac, bTilt * 0.7);
      chipGroup.position.set(bx, bArc.y + 0.076, bz);
      chipGroup.rotation.set(bTilt, t * 4.5 * bArc.spinFrac, bTilt * 0.7);

      // 2. 2-Piece Ratchet: ejects ~118° tangentially from centrifugal force, tumbles & settles!
      const rDir = localBase + 2.06;
      const rDist = slide(1.45, 2.5);
      const rArc = ballistic(ratchetGroup.userData.baseY, 1.55, 0.024, 0.36);
      const rTilt = rArc.spinFrac > 0 ? Math.cos(t * 9.5) * 0.9 * rArc.spinFrac : 0;
      ratchetGroup.position.set(Math.cos(rDir) * rDist, rArc.y, Math.sin(rDir) * rDist);
      ratchetGroup.rotation.set(rTilt, -t * 7.0 * rArc.spinFrac, rTilt * 0.8);

      // 3. Performance Bit: kicks out opposite tangential axis (-122°), skips low, and tips sideways onto the bowl floor!
      const bitDir = localBase - 2.13;
      const bitDist = slide(1.85, 2.1);
      const bitArc = ballistic(bitGroup.userData.baseY, 1.05, 0.036, 0.40);
      const tipSide = Math.min(Math.PI / 2, t * 4.8);
      bitGroup.position.set(Math.cos(bitDir) * bitDist, bitArc.y, Math.sin(bitDir) * bitDist);
      bitGroup.rotation.set(0, bitDir, tipSide);
    },
    dispose() {
      chipTex.dispose();
      spinBlurTex.dispose();
      root.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
    },
  };

  return root;
}
