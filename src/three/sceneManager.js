import * as THREE from 'three';
import { buildBeybladeMesh, WORLD_SCALE } from './beyMesh.js';
import { buildShowroomGroup, buildStadiumGroup, createStudioEnvMap } from './stadium.js';
import { stadiumHeight } from '../sim/physics.js';
import { byId, STADIUMS } from '../data/parts.js';

function createSparkGlowTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.28, 'rgba(255,235,160,0.9)');
  g.addColorStop(0.65, 'rgba(255,140,40,0.35)');
  g.addColorStop(1, 'rgba(255,80,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class SceneManager {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0a0d16);
    this.scene.fog = new THREE.FogExp2(0x0a0d16, 0.032);

    this.envMap = createStudioEnvMap(this.renderer);
    this.scene.environment = this.envMap;

    this.camera = new THREE.PerspectiveCamera(38, 1, 0.05, 80);

    // Studio Lighting Setup
    const hemi = new THREE.HemisphereLight(0xdce8ff, 0x161f33, 0.85);
    this.scene.add(hemi);

    this.keyLight = new THREE.DirectionalLight(0xfff6e5, 2.2);
    this.keyLight.position.set(3.2, 6.2, 4.0);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.camera.near = 0.5;
    this.keyLight.shadow.camera.far = 20;
    const d = 4.2;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.bias = -0.0005;
    this.scene.add(this.keyLight);

    this.rimWarm = new THREE.PointLight(0xffd21a, 2.4, 14);
    this.rimWarm.position.set(-3.5, 2.4, -2.5);
    this.scene.add(this.rimWarm);

    this.rimCool = new THREE.PointLight(0x38bdf8, 2.0, 14);
    this.rimCool.position.set(3.5, 1.8, -3.2);
    this.scene.add(this.rimCool);

    // Front-left studio fill so camera-facing metallic blades pop cleanly against night bokeh
    const frontFill = new THREE.DirectionalLight(0xf8fafc, 1.55);
    frontFill.position.set(-2.6, 3.0, 4.8);
    this.scene.add(frontFill);

    this.graphicsPreset = 'auto';
    this.resolvedQuality = 'high';
    this.maxSparksPerHit = 18;
    this.p1Arrow = null;
    this.p2Arrow = null;
    this._projVec = new THREE.Vector3();

    // Mode containers
    this.mode = 'garage'; // 'garage' | 'battle'
    this.showroomGroup = buildShowroomGroup();
    this.scene.add(this.showroomGroup);

    this.stadiumGroup = null;
    this.currentStadiumId = null;

    // Garage Beyblade + Mirrored Reflection
    this.garageBey = null;
    this.garageMirror = null;
    this.explodeTarget = 0;
    this.explodeCurrent = 0;
    this.garageSpinTest = false;
    this.garageSpinSpeed = 0;
    this.garageSpinAngle = 0;

    // Orbit camera state (Garage) — framed cleanly below top-left telemetry HUD
    this.orbitYaw = 0.56;
    this.orbitPitch = 0.34;
    this.orbitDist = 1.66;
    this.targetOrbitYaw = 0.56;
    this.targetOrbitPitch = 0.34;
    this.targetOrbitDist = 1.66;
    this.dragging = false;
    this.lastPtr = { x: 0, y: 0 };

    // Battle Beys + VFX
    this.p1Mesh = null;
    this.p2Mesh = null;
    this.battleCamMode = 'action';
    this.battleCamDist = 5.4;
    this.shakeAmp = 0;

    // Collision Sparks Particle Pool + 3D Shockwave Rings
    this.sparks = [];
    this._initSparks();
    this.shockwaves = [];
    this._initShockwaves();

    // Xtreme Dash Trail ribbons (for p1 & p2)
    this.trails = [this._createTrail(0xffd21a), this._createTrail(0x38bdf8)];

    this._bindControls();
    this.resize();
    this._startLoop();
  }

  _initSparks() {
    // Soft radial additive glow sprites — authentic bloom-like metallic sparks at zero multi-pass FBO cost!
    const tex = createSparkGlowTexture();
    for (let i = 0; i < 64; i++) {
      const mat = new THREE.SpriteMaterial({
        map: tex,
        color: i % 2 === 0 ? 0xffd21a : 0xff7b39,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Sprite(mat);
      mesh.scale.set(0.11, 0.11, 1);
      mesh.visible = false;
      this.scene.add(mesh);
      this.sparks.push({ mesh, mat, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.35 });
    }
  }

  _initShockwaves() {
    const geo = new THREE.RingGeometry(0.18, 0.28, 36);
    geo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffd21a,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.shockwaves.push({ mesh, mat, life: 0, maxLife: 0.34, maxScale: 4.5 });
    }
  }

  emitShockwave(wx, wy, wz, colorHex = 0xffd21a, maxScale = 4.6) {
    const sw = this.shockwaves.find((s) => s.life <= 0) || this.shockwaves[0];
    sw.life = 0.34;
    sw.maxLife = 0.34;
    sw.maxScale = maxScale;
    sw.mat.color.setHex(colorHex);
    sw.mat.opacity = 0.88;
    sw.mesh.position.set(wx, wy + 0.04, wz);
    sw.mesh.scale.setScalar(0.5);
    sw.mesh.visible = true;
  }

  _createTrail(colorHex) {
    const count = 26;
    const positions = new Float32Array(count * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.LineBasicMaterial({
      color: new THREE.Color(colorHex).multiplyScalar(1.6),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const line = new THREE.Line(geo, mat);
    line.frustumCulled = false;
    this.scene.add(line);
    return { line, geo, mat, pts: [], maxPts: count };
  }

  _detectAutoQuality() {
    const cores = navigator.hardwareConcurrency || 4;
    const mem = navigator.deviceMemory || 4;
    const isSmall = Math.min(window.innerWidth, window.innerHeight) <= 860;
    let weakGpu = false;
    try {
      const gl = this.renderer.getContext();
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      const rName = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
      weakGpu = /mali-4|mali-t|adreno \(tm\) [2345]|powervr|swiftshader|llvmpipe|intel\(r\) hd graphics [2345]/i.test(rName);
    } catch {}
    if (weakGpu || (isSmall && (cores <= 4 || mem <= 3))) return 'low';
    if (isSmall || cores <= 4 || mem <= 4) return 'medium';
    return 'high';
  }

  setGraphicsQuality(preset = 'auto') {
    this.graphicsPreset = preset;
    const q = preset === 'auto' ? this._detectAutoQuality() : preset;
    this.resolvedQuality = q;

    const dpr = window.devicePixelRatio || 1;
    if (q === 'low') {
      this.renderer.setPixelRatio(Math.min(dpr, 0.85));
      this.renderer.shadowMap.enabled = false;
      this.keyLight.castShadow = false;
      this.rimWarm.visible = false;
      this.rimCool.visible = false;
      this.scene.fog = null;
      this.maxSparksPerHit = 7;
    } else if (q === 'medium') {
      this.renderer.setPixelRatio(Math.min(dpr, 1.25));
      this.renderer.shadowMap.enabled = true;
      this.keyLight.castShadow = true;
      this.keyLight.shadow.mapSize.set(512, 512);
      if (this.keyLight.shadow.map) { this.keyLight.shadow.map.dispose(); this.keyLight.shadow.map = null; }
      this.rimWarm.visible = true;
      this.rimCool.visible = false;
      this.scene.fog = new THREE.FogExp2(0x0a0d16, this.mode === 'garage' ? 0.032 : 0.016);
      this.maxSparksPerHit = 14;
    } else {
      this.renderer.setPixelRatio(Math.min(dpr, 1.65));
      this.renderer.shadowMap.enabled = true;
      this.keyLight.castShadow = true;
      this.keyLight.shadow.mapSize.set(1024, 1024);
      if (this.keyLight.shadow.map) { this.keyLight.shadow.map.dispose(); this.keyLight.shadow.map = null; }
      this.rimWarm.visible = true;
      this.rimCool.visible = true;
      this.scene.fog = new THREE.FogExp2(0x0a0d16, this.mode === 'garage' ? 0.032 : 0.016);
      this.maxSparksPerHit = 22;
    }

    if (this.garageMirror) {
      this.garageMirror.visible = this.mode === 'garage' && q !== 'low';
    }
    if (this.stadiumGroup?.userData?.causticsDisc) {
      this.stadiumGroup.userData.causticsDisc.visible = q === 'high';
    }
    this.resize();
    return q;
  }

  _createOwnerArrow(colorHex) {
    const grp = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: colorHex, depthTest: false, transparent: true, opacity: 0.94 });
    const outlineMat = new THREE.MeshBasicMaterial({ color: 0x0a0d16, depthTest: false, transparent: true, opacity: 0.88 });
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.10, 0.16, 4), mat);
    cone.rotation.x = Math.PI;
    cone.renderOrder = 20;
    const stem = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.09, 0.055), mat);
    stem.position.y = 0.11;
    stem.renderOrder = 20;
    const back = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.19, 4), outlineMat);
    back.rotation.x = Math.PI;
    back.position.y = 0.005;
    back.renderOrder = 19;
    grp.add(back, cone, stem);
    grp.position.y = 0.56;
    return grp;
  }

  emitLaunchBurst(side = 1, tier = 'good') {
    const mesh = side === 1 ? this.p1Mesh : this.p2Mesh;
    if (!mesh) return;
    const { x, y, z } = mesh.position;
    if (tier === 'perfect') {
      this.emitShockwave(x, y + 0.08, z, 0xffd21a, 5.6);
      this.emitShockwave(x, y + 0.12, z, 0xff4a3d, 3.8);
      this.emitSparks(x, y + 0.16, z, 2.2, 0xffd21a);
      this.shakeAmp = Math.min(0.18, this.shakeAmp + 0.12);
    } else if (tier === 'great') {
      this.emitShockwave(x, y + 0.08, z, 0x38bdf8, 3.8);
      this.emitSparks(x, y + 0.14, z, 1.35, 0x38bdf8);
    } else {
      this.emitShockwave(x, y + 0.06, z, 0xe2e8f0, 2.2);
    }
  }

  projectBeyToScreen(side = 1) {
    const mesh = side === 1 ? this.p1Mesh : this.p2Mesh;
    if (!mesh || !this.canvas) return null;
    this._projVec.set(mesh.position.x, mesh.position.y + 0.68, mesh.position.z);
    this._projVec.project(this.camera);
    if (this._projVec.z > 1) return null;
    const w = this.canvas.clientWidth || 1;
    const h = this.canvas.clientHeight || 1;
    return {
      x: (this._projVec.x * 0.5 + 0.5) * w,
      y: (-this._projVec.y * 0.5 + 0.5) * h,
    };
  }

  emitSparks(wx, wy, wz, intensity = 1.2, customColor = null) {
    const count = Math.min(this.maxSparksPerHit || 18, Math.round(8 + intensity * 8));
    let spawned = 0;
    for (const s of this.sparks) {
      if (s.life <= 0) {
        const a = Math.random() * Math.PI * 2;
        const spd = (1.6 + Math.random() * 2.8) * Math.min(1.6, intensity);
        s.mesh.position.set(wx, wy + 0.14, wz);
        s.vx = Math.cos(a) * spd;
        s.vy = 1.4 + Math.random() * 2.4;
        s.vz = Math.sin(a) * spd;
        s.maxLife = 0.22 + Math.random() * 0.22;
        s.life = s.maxLife;
        s.mat.color.setHex(customColor || (spawned % 2 === 0 ? 0xffd21a : 0xff7b39));
        const sc = 0.08 + Math.min(0.10, intensity * 0.045);
        s.mesh.scale.set(sc, sc, 1);
        s.mesh.visible = true;
        s.mat.opacity = 1;
        spawned++;
        if (spawned >= count) break;
      }
    }
    this.shakeAmp = Math.min(0.18, this.shakeAmp + intensity * 0.065);
  }

  pushTrailPoint(index, x, y, z, active) {
    const tr = this.trails[index];
    if (!tr) return;
    if (active) {
      tr.pts.push(x, y + 0.12, z);
      if (tr.pts.length > tr.maxPts * 3) tr.pts.splice(0, 3);
      const arr = tr.geo.attributes.position.array;
      const n = tr.pts.length / 3;
      for (let i = 0; i < tr.maxPts; i++) {
        const idx = Math.min(i, Math.max(0, n - 1)) * 3;
        arr[i * 3] = tr.pts[idx] ?? x;
        arr[i * 3 + 1] = tr.pts[idx + 1] ?? y;
        arr[i * 3 + 2] = tr.pts[idx + 2] ?? z;
      }
      tr.geo.attributes.position.needsUpdate = true;
      tr.mat.opacity = 0.9;
    } else if (tr.mat.opacity > 0.01) {
      tr.mat.opacity *= 0.86;
      if (tr.mat.opacity < 0.03) {
        tr.mat.opacity = 0;
        tr.pts.length = 0;
      }
    }
  }

  clearTrails() {
    this.trails.forEach((tr) => {
      tr.pts.length = 0;
      tr.mat.opacity = 0;
    });
  }

  _bindControls() {
    const el = this.canvas;
    el.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.lastPtr = { x: e.clientX, y: e.clientY };
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastPtr.x;
      const dy = e.clientY - this.lastPtr.y;
      this.lastPtr = { x: e.clientX, y: e.clientY };
      this.targetOrbitYaw -= dx * 0.0075;
      this.targetOrbitPitch = Math.max(-0.52, Math.min(1.25, this.targetOrbitPitch + dy * 0.0065));
    });
    const stop = () => { this.dragging = false; };
    el.addEventListener('pointerup', stop);
    el.addEventListener('pointercancel', stop);
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (this.mode === 'garage') {
        this.targetOrbitDist = Math.max(0.75, Math.min(2.2, this.targetOrbitDist + e.deltaY * 0.001));
      } else {
        this.battleCamDist = Math.max(3.2, Math.min(8.2, this.battleCamDist + e.deltaY * 0.002));
      }
    }, { passive: false });
  }

  zoom(delta) {
    if (this.mode === 'garage') {
      this.targetOrbitDist = Math.max(0.75, Math.min(2.2, this.targetOrbitDist + delta));
    } else {
      this.battleCamDist = Math.max(3.2, Math.min(8.2, this.battleCamDist + delta * 2.5));
    }
  }

  resetCamera(underside = false) {
    this.targetOrbitYaw = 0.56;
    this.targetOrbitPitch = underside ? -0.34 : 0.34;
    this.targetOrbitDist = this.explodeTarget ? 1.92 : 1.66;
  }

  setExplode(flag) {
    this.explodeTarget = flag ? 1 : 0;
    this.targetOrbitDist = flag ? Math.max(this.targetOrbitDist, 1.95) : 1.66;
  }

  setGarageSpinTest(flag) {
    this.garageSpinTest = Boolean(flag);
  }

  setGarageBey(build, playerNumber) {
    if (this.garageBey) {
      this.scene.remove(this.garageBey);
      this.garageBey.userData.dispose();
    }
    if (this.garageMirror) {
      this.scene.remove(this.garageMirror);
      this.garageMirror.userData.dispose();
    }
    this.garageBey = buildBeybladeMesh(build, playerNumber);
    this.garageBey.visible = this.mode === 'garage';
    this.scene.add(this.garageBey);

    // Real-time mirrored reflection beneath translucent glossy pit floor
    this.garageMirror = buildBeybladeMesh(build, playerNumber);
    this.garageMirror.scale.y = -1;
    this.garageMirror.position.y = -0.004;
    this.garageMirror.visible = this.mode === 'garage' && this.resolvedQuality !== 'low';
    this.scene.add(this.garageMirror);
  }

  enterGarageMode() {
    this.mode = 'garage';
    this.showroomGroup.visible = true;
    if (this.stadiumGroup) this.stadiumGroup.visible = false;
    if (this.garageBey) this.garageBey.visible = true;
    if (this.garageMirror) this.garageMirror.visible = this.resolvedQuality !== 'low';
    this._clearBattleBeys();
    this.clearTrails();
    if (this.scene.fog) this.scene.fog.density = 0.032;
  }

  _disposeObject3D(root) {
    if (!root) return;
    root.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m) => {
          ['map', 'normalMap', 'roughnessMap', 'bumpMap', 'aoMap', 'emissiveMap'].forEach((k) => {
            if (m[k] && typeof m[k].dispose === 'function') m[k].dispose();
          });
          m.dispose?.();
        });
      }
    });
  }

  _mountStadium(stadiumId, fogDensity) {
    if (this.currentStadiumId !== stadiumId || !this.stadiumGroup) {
      if (this.stadiumGroup) {
        this.scene.remove(this.stadiumGroup);
        this._disposeObject3D(this.stadiumGroup);
      }
      this.stadiumGroup = buildStadiumGroup(stadiumId);
      this.scene.add(this.stadiumGroup);
      this.currentStadiumId = stadiumId;
    }
    this.stadiumGroup.visible = true;
    if (this.stadiumGroup.userData?.causticsDisc) {
      this.stadiumGroup.userData.causticsDisc.visible = this.resolvedQuality === 'high';
    }
    if (this.scene.fog) this.scene.fog.density = fogDensity;
  }

  enterBattleMode(stadiumId, playerBuild, playerNum, rivalBuild, rivalNum, p2ArrowColor = 0xff4a3d, p1ArrowColor = 0xffd21a) {
    this.mode = 'battle';
    this.showroomGroup.visible = false;
    if (this.garageBey) this.garageBey.visible = false;
    if (this.garageMirror) this.garageMirror.visible = false;

    this._mountStadium(stadiumId, 0.016);

    this._clearBattleBeys();
    this.clearTrails();

    const st = byId(STADIUMS, stadiumId);
    const placeReady = (mesh, build, side) => {
      if (!rivalBuild) {
        mesh.position.set(0, stadiumHeight(0, st) * WORLD_SCALE + 0.12, 0);
        return;
      }
      const posFrac = build?.launchPos === 'inner' ? 0.34 : build?.launchPos === 'outer' ? 0.66 : 0.48;
      const r = st.bowlRadius * posFrac;
      const ang = side === -1
        ? (Number.isFinite(build?.launchAngle) ? build.launchAngle : Math.PI * 0.85)
        : -Math.PI * 0.15;
      mesh.position.set(
        Math.cos(ang) * r * WORLD_SCALE,
        stadiumHeight(r, st) * WORLD_SCALE + 0.12,
        Math.sin(ang) * r * WORLD_SCALE
      );
    };

    this.p1Mesh = buildBeybladeMesh(playerBuild, playerNum);
    this.p1Arrow = this._createOwnerArrow(p1ArrowColor);
    this.p1Mesh.add(this.p1Arrow);
    placeReady(this.p1Mesh, playerBuild, -1);
    this.scene.add(this.p1Mesh);
    this.trails[0].mat.color.set(this.p1Mesh.userData.auraColor || '#ffd21a').multiplyScalar(1.6);

    if (rivalBuild) {
      this.p2Mesh = buildBeybladeMesh(rivalBuild, rivalNum || '07');
      this.p2Arrow = this._createOwnerArrow(p2ArrowColor);
      this.p2Mesh.add(this.p2Arrow);
      placeReady(this.p2Mesh, rivalBuild, +1);
      // Guard against overlap if player aimed directly onto rival's spawn zone
      if (this.p1Mesh.position.distanceTo(this.p2Mesh.position) < 0.9) {
        const r = st.bowlRadius * 0.48;
        this.p2Mesh.position.set(-this.p1Mesh.position.x, stadiumHeight(r, st) * WORLD_SCALE + 0.12, -this.p1Mesh.position.z);
      }
      this.scene.add(this.p2Mesh);
      this.trails[1].mat.color.set(this.p2Mesh.userData.auraColor || '#38bdf8').multiplyScalar(1.6);
    }
  }

  previewStadium(stadiumId) {
    // Show stadium cleanly behind Battle selection screen
    this.mode = 'battle';
    this.showroomGroup.visible = false;
    if (this.garageBey) this.garageBey.visible = false;
    if (this.garageMirror) this.garageMirror.visible = false;
    this._clearBattleBeys();
    this.clearTrails();
    this._mountStadium(stadiumId, 0.015);
  }

  _clearBattleBeys() {
    this.p1Arrow = null;
    this.p2Arrow = null;
    if (this.p1Mesh) {
      this.scene.remove(this.p1Mesh);
      this.p1Mesh.userData.dispose();
      this.p1Mesh = null;
    }
    if (this.p2Mesh) {
      this.scene.remove(this.p2Mesh);
      this.p2Mesh.userData.dispose();
      this.p2Mesh = null;
    }
  }

  applyBattleFrame(frame, stadiumId) {
    const st = byId(STADIUMS, stadiumId);
    const applyOne = (mesh, stData, trailIdx) => {
      if (!mesh || !stData) return;
      const r = Math.hypot(stData.x, stData.z);
      const wx = stData.x * WORLD_SCALE;
      const wz = stData.z * WORLD_SCALE;
      let wy = stadiumHeight(r, st) * WORLD_SCALE;
      if (stData.state === 'over' || stData.state === 'xtreme') {
        wy = 0.16; // resting inside KO pocket
      }
      // Authentic 3-2-1 GO SHOOT! aerial drop-in + micro bounce during first 0.28s
      if (frame.t < 0.28 && stData.burstTime < 0 && stData.state !== 'over' && stData.state !== 'xtreme') {
        const u = frame.t / 0.28;
        if (u < 0.68) {
          const f = u / 0.68;
          wy += (1 - f * f) * 0.92;
        } else {
          const b = (u - 0.68) / 0.32;
          wy += Math.sin(b * Math.PI) * 0.11;
        }
      }
      mesh.position.set(wx, wy, wz);
      mesh.rotation.set(stData.tx, 0, stData.tz);
      mesh.userData.spinGroup.rotation.y = stData.spin;
      mesh.userData.setSpinGlow(stData.rpm);

      if (stData.burstTime >= 0) {
        mesh.rotation.set(0, 0, 0);
        mesh.userData.setBurstVisual(Math.max(0, frame.t - stData.burstTime), stData.burstAngle || 0, stData.spin || 0);
        if (trailIdx === 0 && this.p1Arrow) this.p1Arrow.visible = false;
        if (trailIdx === 1 && this.p2Arrow) this.p2Arrow.visible = false;
      } else {
        mesh.userData.setBurstVisual(-1);
        mesh.userData.setBurstStress?.(stData.burstPct || 0);
        if (trailIdx === 0 && this.p1Arrow) this.p1Arrow.visible = true;
        if (trailIdx === 1 && this.p2Arrow) this.p2Arrow.visible = true;
      }

      this.pushTrailPoint(trailIdx, wx, wy, wz, stData.onRail);
    };

    applyOne(this.p1Mesh, frame.p1, 0);
    applyOne(this.p2Mesh, frame.p2, 1);
  }

  setBattleCamera(mode) {
    this.battleCamMode = mode;
  }

  captureSnapshot() {
    this.renderer.render(this.scene, this.camera);
    return this.canvas;
  }

  resize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const w = Math.max(1, parent.clientWidth);
    const h = Math.max(1, parent.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  _startLoop() {
    let last = performance.now();
    const tick = (now) => {
      requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      this._update(dt, now * 0.001);
      this.renderer.render(this.scene, this.camera);
    };
    requestAnimationFrame(tick);
  }

  _update(dt, elapsed) {
    // Update Sparks
    for (const s of this.sparks) {
      if (s.life > 0) {
        s.life -= dt;
        s.vy -= 9.5 * dt;
        s.mesh.position.x += s.vx * dt;
        s.mesh.position.y += s.vy * dt;
        s.mesh.position.z += s.vz * dt;
        s.mat.opacity = Math.max(0, s.life / s.maxLife);
        if (s.life <= 0) s.mesh.visible = false;
      }
    }

    // Update Shockwave Rings
    for (const sw of this.shockwaves) {
      if (sw.life > 0) {
        sw.life -= dt;
        const p = 1 - Math.max(0, sw.life / sw.maxLife);
        sw.mesh.scale.setScalar(0.5 + p * sw.maxScale);
        sw.mat.opacity = Math.max(0, (1 - p) * (1 - p) * 0.86);
        if (sw.life <= 0) sw.mesh.visible = false;
      }
    }

    if (this.shakeAmp > 0.001) {
      this.shakeAmp *= Math.pow(0.04, dt);
    } else {
      this.shakeAmp = 0;
    }

    if (this.mode === 'garage') {
      // Smooth orbit interpolation
      if (!this.dragging) {
        this.targetOrbitYaw += dt * 0.14;
      }
      this.orbitYaw += (this.targetOrbitYaw - this.orbitYaw) * Math.min(1, dt * 8);
      this.orbitPitch += (this.targetOrbitPitch - this.orbitPitch) * Math.min(1, dt * 8);
      this.orbitDist += (this.targetOrbitDist - this.orbitDist) * Math.min(1, dt * 8);

      // Explode layers interpolation
      this.explodeCurrent += (this.explodeTarget - this.explodeCurrent) * Math.min(1, dt * 8);

      // Garage spin test animation (honors Left-Spin direction for Cobalt Dragoon!)
      const targetSpd = this.garageSpinTest ? 36 : 0;
      this.garageSpinSpeed += (targetSpd - this.garageSpinSpeed) * Math.min(1, dt * 3.5);
      const spinSign = this.garageBey ? (this.garageBey.userData.spinDir || 1) : 1;
      this.garageSpinAngle += spinSign * this.garageSpinSpeed * dt;

      if (this.garageBey) {
        this.garageBey.userData.setExplode(this.explodeCurrent);
        this.garageBey.userData.spinGroup.rotation.y = this.garageSpinAngle;
        this.garageBey.userData.setSpinGlow(this.garageSpinSpeed * 220);
        // Subtle gyroscopic wobble during spin test
        const wob = this.garageSpinTest ? 0.045 : 0;
        this.garageBey.rotation.x = Math.sin(elapsed * 7) * wob;
        this.garageBey.rotation.z = Math.cos(elapsed * 7) * wob;
      }
      if (this.garageMirror) {
        this.garageMirror.userData.setExplode(this.explodeCurrent);
        this.garageMirror.userData.spinGroup.rotation.y = this.garageSpinAngle;
        this.garageMirror.userData.setSpinGlow(0);
      }

      // Offset look target slightly upward so Bey sits cleanly in lower-center clear area below HUD
      const lookY = 0.28 + this.explodeCurrent * 0.22;
      const cx = Math.cos(this.orbitPitch) * Math.sin(this.orbitYaw) * this.orbitDist;
      const cy = Math.max(0.10, lookY + Math.sin(this.orbitPitch) * this.orbitDist);
      const cz = Math.cos(this.orbitPitch) * Math.cos(this.orbitYaw) * this.orbitDist;
      this.camera.position.set(cx, cy, cz);
      this.camera.lookAt(0, lookY, 0);
    } else {
      if (this.stadiumGroup && this.stadiumGroup.userData.updateCaustics && this.resolvedQuality === 'high') {
        this.stadiumGroup.userData.updateCaustics(elapsed);
      }
      const bob = Math.sin(elapsed * 6.5) * 0.055;
      if (this.p1Arrow && this.p1Arrow.visible) {
        this.p1Arrow.position.y = 0.56 + bob;
        this.p1Arrow.rotation.y = elapsed * 2.2;
      }
      if (this.p2Arrow && this.p2Arrow.visible) {
        this.p2Arrow.position.y = 0.56 - bob;
        this.p2Arrow.rotation.y = -elapsed * 2.2;
      }
      // Battle / Stadium Camera
      const target = new THREE.Vector3(0, 0.22, 0);
      let desiredPos = new THREE.Vector3(0, 3.8, 4.4);

      if (this.p1Mesh && this.battleCamMode === 'follow') {
        target.copy(this.p1Mesh.position);
        target.y = 0.25;
        desiredPos.set(target.x * 1.15 + 1.8, 2.35, target.z * 1.15 + 2.4);
      } else if (this.battleCamMode === 'top') {
        desiredPos.set(0, this.battleCamDist * 1.05, 0.65);
      } else if (this.battleCamMode === 'arena') {
        const a = elapsed * 0.16;
        desiredPos.set(Math.sin(a) * 6.4, 3.8, Math.cos(a) * 6.4);
      } else {
        // 'action' — dynamic motorsport broadcast camera tracking midpoint of both beys
        if (this.p1Mesh && this.p2Mesh) {
          target.lerpVectors(this.p1Mesh.position, this.p2Mesh.position, 0.5);
          target.y = 0.22;
        } else if (this.p1Mesh) {
          target.copy(this.p1Mesh.position).multiplyScalar(0.5);
          target.y = 0.22;
        }
        const yaw = this.dragging ? this.targetOrbitYaw : Math.sin(elapsed * 0.25) * 0.28;
        desiredPos.set(
          Math.sin(yaw) * this.battleCamDist * 0.85,
          this.battleCamDist * 0.66,
          Math.cos(yaw) * this.battleCamDist * 0.85
        );
      }

      if (this.shakeAmp > 0) {
        desiredPos.x += (Math.random() - 0.5) * this.shakeAmp;
        desiredPos.y += (Math.random() - 0.5) * this.shakeAmp;
      }

      this.camera.position.lerp(desiredPos, Math.min(1, dt * 6));
      this.camera.lookAt(target);
    }
  }
}
