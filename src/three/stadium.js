import * as THREE from 'three';
import { WORLD_SCALE } from './beyMesh.js';
import { byId, STADIUMS } from '../data/parts.js';

// Procedural studio reflection map so die-cast metallic blades gleam authentically
export function createStudioEnvMap(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x0b101d);

  // Warm overhead softbox + motorsport rim strips
  const boxTop = new THREE.Mesh(
    new THREE.PlaneGeometry(10, 10),
    new THREE.MeshBasicMaterial({ color: 0xfff3d6, side: THREE.DoubleSide })
  );
  boxTop.position.set(0, 6, 0);
  boxTop.rotation.x = Math.PI / 2;
  envScene.add(boxTop);

  const rimYellow = new THREE.Mesh(
    new THREE.PlaneGeometry(8, 2.2),
    new THREE.MeshBasicMaterial({ color: 0xffd21a, side: THREE.DoubleSide })
  );
  rimYellow.position.set(-6, 2.5, 4);
  rimYellow.lookAt(0, 0, 0);
  envScene.add(rimYellow);

  const rimBlue = new THREE.Mesh(
    new THREE.PlaneGeometry(8, 2.6),
    new THREE.MeshBasicMaterial({ color: 0x3b82f6, side: THREE.DoubleSide })
  );
  rimBlue.position.set(6, 2.2, -3);
  rimBlue.lookAt(0, 0, 0);
  envScene.add(rimBlue);

  const rimRed = new THREE.Mesh(
    new THREE.PlaneGeometry(6, 1.8),
    new THREE.MeshBasicMaterial({ color: 0xff4a3d, side: THREE.DoubleSide })
  );
  rimRed.position.set(2, 1.5, 6);
  rimRed.lookAt(0, 0, 0);
  envScene.add(rimRed);

  const rt = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  return rt.texture;
}

// Night-stadium bokeh backdrop matching Dango's signature showroom atmosphere
function makeBokehBackdropTexture() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const ctx = c.getContext('2d');

  const bg = ctx.createLinearGradient(0, 0, 0, 512);
  bg.addColorStop(0, '#070a12');
  bg.addColorStop(0.52, '#0e1628');
  bg.addColorStop(1, '#090c15');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1024, 512);

  // Subtle stadium floodlight bokeh orbs
  const orbs = [
    [160, 130, 88, 'rgba(255, 210, 26, 0.16)'],
    [290, 150, 54, 'rgba(255, 240, 200, 0.13)'],
    [510, 105, 110, 'rgba(56, 189, 248, 0.11)'],
    [720, 140, 80, 'rgba(255, 210, 26, 0.15)'],
    [860, 120, 65, 'rgba(255, 74, 61, 0.13)'],
    [410, 195, 42, 'rgba(255, 255, 255, 0.09)'],
    [620, 210, 48, 'rgba(255, 210, 26, 0.10)'],
    [110, 220, 36, 'rgba(59, 130, 246, 0.12)'],
    [930, 200, 44, 'rgba(255, 235, 170, 0.11)'],
  ];
  for (const [x, y, r, col] of orbs) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, col);
    g.addColorStop(1, 'rgba(10,13,22,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Horizon glow band
  const hg = ctx.createLinearGradient(0, 260, 0, 360);
  hg.addColorStop(0, 'rgba(255,210,26,0)');
  hg.addColorStop(0.5, 'rgba(59,130,246,0.08)');
  hg.addColorStop(1, 'rgba(10,13,22,0)');
  ctx.fillStyle = hg;
  ctx.fillRect(0, 260, 1024, 100);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Glossy dark showroom pit mat with crisp yellow/white calibration lines
function makeShowroomFloorTexture() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 1024;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#0c111e';
  ctx.fillRect(0, 0, 1024, 1024);

  // Subtle radial spotlight falloff
  const spot = ctx.createRadialGradient(512, 512, 40, 512, 512, 500);
  spot.addColorStop(0, 'rgba(34, 48, 78, 0.55)');
  spot.addColorStop(0.55, 'rgba(16, 23, 39, 0.25)');
  spot.addColorStop(1, 'rgba(10, 13, 22, 0.95)');
  ctx.fillStyle = spot;
  ctx.fillRect(0, 0, 1024, 1024);

  // Calibration crosshairs & concentric rings
  ctx.strokeStyle = 'rgba(214, 226, 255, 0.14)';
  ctx.lineWidth = 2;
  [120, 210, 310, 420].forEach((r) => {
    ctx.beginPath();
    ctx.arc(512, 512, r, 0, Math.PI * 2);
    ctx.stroke();
  });

  // Signature motorsport yellow & white parallel lane lines
  ctx.fillStyle = '#ffd21a';
  ctx.fillRect(0, 310, 1024, 5);
  ctx.fillRect(0, 710, 1024, 5);
  ctx.fillStyle = 'rgba(245, 242, 234, 0.45)';
  ctx.fillRect(0, 326, 1024, 2);
  ctx.fillRect(0, 696, 1024, 2);

  // Subtle dashed center ring
  ctx.strokeStyle = 'rgba(255, 210, 26, 0.45)';
  ctx.lineWidth = 4;
  ctx.setLineDash([18, 12]);
  ctx.beginPath();
  ctx.arc(512, 512, 165, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makeCheckeredArenaTexture(primary, secondary) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  const step = 64;
  for (let y = 0; y < 512; y += step) {
    for (let x = 0; x < 512; x += step) {
      ctx.fillStyle = ((x / step + y / step) % 2 === 0) ? primary : secondary;
      ctx.fillRect(x, y, step, step);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSponsorBannerTexture(text, bgColor = '#0f1523', accent = '#ffd21a') {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 512, 10);
  ctx.fillRect(0, 118, 512, 10);
  ctx.fillStyle = '#f5f2ea';
  ctx.font = 'italic 800 58px "Barlow Condensed", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 66);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Garage Showroom Group: bokeh backdrop dome + translucent glossy floor (so mirrored reflection shows through!)
 */
export function buildShowroomGroup() {
  const group = new THREE.Group();

  // Bokeh cylindrical arena backdrop
  const bokehTex = makeBokehBackdropTexture();
  const sky = new THREE.Mesh(
    new THREE.CylinderGeometry(16, 16, 10, 48, 1, true),
    new THREE.MeshBasicMaterial({ map: bokehTex, side: THREE.BackSide })
  );
  sky.position.y = 3.2;
  group.add(sky);

  // Glossy semi-transparent pit deck so the mirrored Beyblade underneath creates a real-time reflection
  const floorTex = makeShowroomFloorTexture();
  const floorMat = new THREE.MeshStandardMaterial({
    map: floorTex,
    roughness: 0.16,
    metalness: 0.25,
    transparent: true,
    opacity: 0.84,
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  group.add(floor);

  // Deep void backing beneath reflection
  const deepFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(16, 16),
    new THREE.MeshBasicMaterial({ color: 0x070a12 })
  );
  deepFloor.rotation.x = -Math.PI / 2;
  deepFloor.position.y = -0.9;
  group.add(deepFloor);

  // Soft contact shadow disc directly under Bey tip
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 128;
  shadowCanvas.height = 128;
  const sctx = shadowCanvas.getContext('2d');
  const sg = sctx.createRadialGradient(64, 64, 4, 64, 64, 60);
  sg.addColorStop(0, 'rgba(0,0,0,0.62)');
  sg.addColorStop(0.5, 'rgba(0,0,0,0.22)');
  sg.addColorStop(1, 'rgba(0,0,0,0)');
  sctx.fillStyle = sg;
  sctx.fillRect(0, 0, 128, 128);
  const shadowTex = new THREE.CanvasTexture(shadowCanvas);
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(0.9, 0.9),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false })
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.002;
  group.add(contactShadow);

  return group;
}

/**
 * Full 3D Battle Stadium + Arena Diorama
 */
export function buildStadiumGroup(stadiumId) {
  const st = byId(STADIUMS, stadiumId);
  const group = new THREE.Group();
  const R = st.bowlRadius * WORLD_SCALE; // ~2.15 units
  const railR = st.railRadius * WORLD_SCALE;

  // --- 1. Arena Floor & Surroundings ---
  if (st.env === 'championship') {
    // High-saturation red & blue checkered championship mats (signature motorsport arena feel)
    const floorTex = makeCheckeredArenaTexture('#1e3a8a', '#991b1b');
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(36, 36),
      new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.65, metalness: 0.05 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.55;
    floor.receiveShadow = true;
    group.add(floor);

    // Sponsor barrier walls around the battle table
    const labels = ['SHOOT! XTREME', 'BEY LAB 480HZ', 'NATIONAL CUP', 'GO SHOOT!'];
    labels.forEach((lbl, idx) => {
      const a = (idx * Math.PI) / 2;
      const bTex = makeSponsorBannerTexture(lbl, idx % 2 === 0 ? '#0f1523' : '#182033', idx % 2 === 0 ? '#ffd21a' : '#ff4a3d');
      const board = new THREE.Mesh(
        new THREE.BoxGeometry(6.8, 1.0, 0.16),
        new THREE.MeshStandardMaterial({ map: bTex, roughness: 0.4 })
      );
      board.position.set(Math.cos(a) * 6.5, -0.05, Math.sin(a) * 6.5);
      board.rotation.y = -a + Math.PI / 2;
      group.add(board);
    });

    // Tiered dark grandstands
    for (let side = -1; side <= 1; side += 2) {
      for (let tier = 0; tier < 3; tier++) {
        const stand = new THREE.Mesh(
          new THREE.BoxGeometry(16, 0.65, 1.3),
          new THREE.MeshStandardMaterial({ color: tier % 2 === 0 ? 0x151e32 : 0x1e2942, roughness: 0.8 })
        );
        stand.position.set(0, 0.2 + tier * 0.65, side * (9.2 + tier * 1.25));
        group.add(stand);
      }
    }
  } else if (st.env === 'club') {
    // Home club workbench & epoxy floor
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(28, 28),
      new THREE.MeshStandardMaterial({ color: 0x161b26, roughness: 0.78 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -1.2;
    group.add(floor);

    // Wooden club table under stadium
    const table = new THREE.Mesh(
      new THREE.BoxGeometry(7.2, 0.35, 7.2),
      new THREE.MeshStandardMaterial({ color: 0x3b2a1e, roughness: 0.72 })
    );
    table.position.y = -0.72;
    table.receiveShadow = true;
    group.add(table);

    // Club tool bins on table edges
    const binColors = [0x2563eb, 0xdc2626, 0xeab308];
    binColors.forEach((col, i) => {
      const bin = new THREE.Mesh(
        new THREE.BoxGeometry(0.7, 0.38, 0.5),
        new THREE.MeshStandardMaterial({ color: col, roughness: 0.45 })
      );
      bin.position.set(-2.9 + i * 0.9, -0.36, -2.95);
      group.add(bin);
    });
  } else if (st.env === 'bb10') {
    // Classic BB-10 Attack Type Stadium arena (iconic tournament dark-teal/navy mat + subtle tornado ridge!)
    const floorTex = makeCheckeredArenaTexture('#0d1726', '#122238');
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(34, 34),
      new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.55, metalness: 0.15 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.55;
    floor.receiveShadow = true;
    group.add(floor);

    [-1, 1].forEach((s) => {
      const bTex = makeSponsorBannerTexture('BB-10 CLASSIC · 380MM', '#0f1523', '#38bdf8');
      const board = new THREE.Mesh(
        new THREE.BoxGeometry(5.2, 0.68, 0.14),
        new THREE.MeshStandardMaterial({ map: bTex, roughness: 0.45 })
      );
      board.position.set(0, -0.40, s * 8.0);
      group.add(board);
    });
  } else if (st.env === 'mini_clash') {
    // Intense crimson-and-navy compact cage floor for Mini Clash!
    const floorTex = makeCheckeredArenaTexture('#1b1024', '#2a1220');
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(32, 32),
      new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.55, metalness: 0.2 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.55;
    floor.receiveShadow = true;
    group.add(floor);

    [-1, 1].forEach((s) => {
      const bTex = makeSponsorBannerTexture('MINI CLASH · 33CM', '#180d1e', '#ff4a3d');
      const board = new THREE.Mesh(
        new THREE.BoxGeometry(4.8, 0.64, 0.14),
        new THREE.MeshStandardMaterial({ map: bTex, roughness: 0.45 })
      );
      board.position.set(0, -0.42, s * 8.2);
      group.add(board);
    });
  } else {
    // Clean dark pro arena floor with subtle cyan/yellow grid
    const floorTex = makeCheckeredArenaTexture('#0f1626', '#131d32');
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(34, 34),
      new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.55, metalness: 0.15 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.55;
    floor.receiveShadow = true;
    group.add(floor);

    // Two subtle sponsor banners positioned low & wide so they never clash with the top nav bar
    [-1, 1].forEach((s) => {
      const bTex = makeSponsorBannerTexture(s < 0 ? 'SHOOT! ARENA' : '480HZ PHYSICS', '#0f1523', '#ffd21a');
      const board = new THREE.Mesh(
        new THREE.BoxGeometry(5.6, 0.72, 0.14),
        new THREE.MeshStandardMaterial({ map: bTex, roughness: 0.45 })
      );
      board.position.set(0, -0.22, s * 7.6);
      group.add(board);
    });
  }

  // --- 2. Stadium Pedestal Base ---
  const baseMat = new THREE.MeshStandardMaterial({
    color: st.env === 'championship' ? 0x111827 : 0x162033,
    roughness: 0.38,
    metalness: 0.25,
  });
  const outerBase = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.58, R + 0.72, 0.52, 48), baseMat);
  outerBase.position.y = -0.28;
  outerBase.receiveShadow = true;
  group.add(outerBase);

  // Colored tournament trim ring around base
  const trimRing = new THREE.Mesh(
    new THREE.TorusGeometry(R + 0.62, 0.045, 12, 64),
    new THREE.MeshStandardMaterial({ color: st.env === 'wide' ? 0x38bdf8 : 0xffd21a, roughness: 0.3, metalness: 0.4 })
  );
  trimRing.rotation.x = Math.PI / 2;
  trimRing.position.y = -0.02;
  group.add(trimRing);

  // --- 3. Concave Parabolic Battle Bowl ---
  // Lathe profile matching physics stadiumHeight(r) = 0.028 * (r/R)^2 * WORLD_SCALE
  const profile = [];
  const segs = 28;
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const r = u * R;
    const y = 0.28 * u * u;
    profile.push(new THREE.Vector2(r, y));
  }
  // Vertical lip rim
  profile.push(new THREE.Vector2(R + 0.02, 0.44));
  profile.push(new THREE.Vector2(R + 0.14, 0.44));

  const bowlGeo = new THREE.LatheGeometry(profile, 72);
  // Paint concentric battle rings on bowl texture
  const bCanvas = document.createElement('canvas');
  bCanvas.width = 512;
  bCanvas.height = 512;
  const bctx = bCanvas.getContext('2d');
  bctx.fillStyle = st.env === 'wide' ? '#d8e4f0' : '#e6ebf4';
  bctx.fillRect(0, 0, 512, 512);
  // Subtle surface grain lines along UV
  bctx.fillStyle = 'rgba(15, 21, 35, 0.08)';
  bctx.fillRect(0, 120, 512, 6);
  bctx.fillRect(0, 260, 512, 10);
  bctx.fillStyle = 'rgba(255, 74, 61, 0.22)';
  bctx.fillRect(0, 385, 512, 12);
  const bowlTex = new THREE.CanvasTexture(bCanvas);
  bowlTex.colorSpace = THREE.SRGBColorSpace;

  const bowlMat = new THREE.MeshPhysicalMaterial({
    map: bowlTex,
    bumpMap: bowlTex,
    bumpScale: 0.0025,
    color: st.env === 'championship' ? 0xc8d2e2 : st.env === 'mini_clash' ? 0xd8c8ce : 0xcfd8e6,
    roughness: 0.28,
    metalness: 0.04,
    clearcoat: 0.55,
    clearcoatRoughness: 0.22,
    side: THREE.DoubleSide,
  });
  const bowlMesh = new THREE.Mesh(bowlGeo, bowlMat);
  bowlMesh.receiveShadow = true;
  group.add(bowlMesh);

  // Animated Procedural Caustics Shimmer Shader across the translucent polycarbonate bowl!
  const causticsMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uTint: { value: new THREE.Color(st.env === 'mini_clash' ? 0xff6b6b : st.env === 'wide' ? 0x38bdf8 : 0xffd21a) },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uTint;
      varying vec2 vUv;
      void main() {
        vec2 p = (vUv - 0.5) * 6.5;
        float dist = length(p);
        float w1 = sin(p.x * 2.2 + uTime * 1.1) * cos(p.y * 2.2 - uTime * 0.9);
        float w2 = sin((p.x - p.y) * 1.9 - uTime * 1.3);
        float caustic = smoothstep(0.55, 0.98, abs(w1 + w2) * 0.55);
        float mask = smoothstep(3.2, 0.3, dist);
        gl_FragColor = vec4(uTint * 0.95, caustic * mask * 0.09);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const causticsDisc = new THREE.Mesh(new THREE.CircleGeometry(R * 0.94, 48), causticsMat);
  causticsDisc.rotation.x = -Math.PI / 2;
  causticsDisc.position.y = 0.012;
  group.add(causticsDisc);
  group.userData.causticsDisc = causticsDisc;

  group.userData.updateCaustics = (elapsed) => {
    causticsMat.uniforms.uTime.value = elapsed;
  };

  // Center Tornado Ridge & Battle Target Rings (lying cleanly on bowl surface)
  const centerRing = new THREE.Mesh(
    new THREE.RingGeometry(0.42, 0.47, 48),
    new THREE.MeshBasicMaterial({ color: 0x2563eb, side: THREE.DoubleSide, transparent: true, opacity: 0.45 })
  );
  centerRing.rotation.x = -Math.PI / 2;
  centerRing.position.y = 0.016;
  group.add(centerRing);

  const centerDot = new THREE.Mesh(
    new THREE.CircleGeometry(0.11, 24),
    new THREE.MeshBasicMaterial({ color: 0xff4a3d, transparent: true, opacity: 0.32 })
  );
  centerDot.rotation.x = -Math.PI / 2;
  centerDot.position.y = 0.005;
  group.add(centerDot);

  // Classic BB-10 Tornado Ridge ring (raised subtle speed ring when there is no Xtreme Rail!)
  if (!st.hasRail) {
    const ridgeY = 0.28 * (st.railRadius / st.bowlRadius) ** 2 + 0.012;
    const ridge = new THREE.Mesh(
      new THREE.TorusGeometry(railR, 0.022, 10, 64),
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.28, metalness: 0.25 })
    );
    ridge.rotation.x = Math.PI / 2;
    ridge.position.y = ridgeY;
    group.add(ridge);
  }

  // --- 4. 3D Toothed Xtreme Gear Rail ---
  if (st.hasRail) {
    const railY = 0.28 * (st.railRadius / st.bowlRadius) ** 2 + 0.032;
    const railColor = st.env === 'championship' ? 0xff4a3d : st.env === 'wide' ? 0x06b6d4 : 0xffd21a;
    const railMat = new THREE.MeshStandardMaterial({
      color: railColor,
      roughness: 0.28,
      metalness: 0.35,
      emissive: new THREE.Color(railColor),
      emissiveIntensity: 0.12,
    });

    // Main curved rail arc (leaves gap in front of Xtreme pocket at angle 0)
    const railArc = new THREE.Mesh(
      new THREE.TorusGeometry(railR, 0.032, 8, 72, Math.PI * 1.72),
      railMat
    );
    railArc.rotation.x = Math.PI / 2;
    railArc.rotation.z = 0.44;
    railArc.position.y = railY;
    group.add(railArc);

    // Individual gear teeth along inner edge of Xtreme Rail!
    const toothGeo = new THREE.BoxGeometry(0.032, 0.048, 0.022);
    const toothCount = 52;
    for (let i = 0; i < toothCount; i++) {
      const a = 0.46 + (i / toothCount) * (Math.PI * 1.7);
      const tooth = new THREE.Mesh(toothGeo, railMat);
      tooth.position.set(Math.cos(a) * (railR - 0.03), railY, Math.sin(a) * (railR - 0.03));
      tooth.rotation.y = -a;
      group.add(tooth);
    }
  }

  // --- 5. KO Pockets (2 Over Zones + 1 Xtreme Zone) ---
  function addPocketVisual(angle, halfWidth, colorHex, label) {
    const arcLen = halfWidth * 2;
    const pocket = new THREE.Mesh(
      new THREE.RingGeometry(R - 0.02, R + 0.46, 20, 1, angle - halfWidth, arcLen),
      new THREE.MeshStandardMaterial({
        color: colorHex,
        roughness: 0.35,
        emissive: new THREE.Color(colorHex),
        emissiveIntensity: 0.22,
        side: THREE.DoubleSide,
      })
    );
    pocket.rotation.x = -Math.PI / 2;
    pocket.rotation.z = Math.PI * 2;
    // Note: RingGeometry lies in XY, rotating -PI/2 maps +Y to -Z -> invert angle sign so visual aligns with physics atan2(z,x)
    pocket.rotation.set(-Math.PI / 2, 0, 0);
    // Rebuild aligned angle cleanly using simple box tray positioned at (cos(a), sin(a))
    group.remove(pocket);

    const tray = new THREE.Mesh(
      new THREE.BoxGeometry(0.54, 0.14, R * arcLen * 0.92),
      new THREE.MeshStandardMaterial({
        color: colorHex,
        roughness: 0.35,
        emissive: new THREE.Color(colorHex),
        emissiveIntensity: 0.25,
      })
    );
    tray.position.set(Math.cos(angle) * (R + 0.26), 0.16, Math.sin(angle) * (R + 0.26));
    tray.rotation.y = -angle;
    group.add(tray);

    // Glow strip on pocket threshold
    const strip = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.04, R * arcLen * 0.88),
      new THREE.MeshBasicMaterial({ color: label === 'XTREME' ? 0xffd21a : 0xf5f2ea })
    );
    strip.position.set(Math.cos(angle) * (R + 0.01), 0.31, Math.sin(angle) * (R + 0.01));
    strip.rotation.y = -angle;
    group.add(strip);
  }

  st.overZones.forEach((z) => addPocketVisual(z.angle, z.halfWidth, 0x2563eb, 'OVER'));
  addPocketVisual(st.xtremeZone.angle, st.xtremeZone.halfWidth, 0xff4a3d, 'XTREME');

  // --- 6. Translucent Polycarbonate Stadium Shroud Wall ---
  const shroudMat = new THREE.MeshPhysicalMaterial({
    color: 0xdbeafe,
    roughness: 0.08,
    metalness: 0.0,
    transparent: true,
    opacity: 0.22,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const shroud = new THREE.Mesh(
    new THREE.CylinderGeometry(R + 0.26, R + 0.48, 0.72, 48, 1, true),
    shroudMat
  );
  shroud.position.y = 0.52;
  group.add(shroud);

  // Subtle rim edge highlight on top of shroud
  const topLip = new THREE.Mesh(
    new THREE.TorusGeometry(R + 0.26, 0.018, 8, 64),
    new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.3, metalness: 0.6 })
  );
  topLip.rotation.x = Math.PI / 2;
  topLip.position.y = 0.88;
  group.add(topLip);

  return group;
}
