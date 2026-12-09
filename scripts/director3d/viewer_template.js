/* Director 3D — Offline Three.js r187 Previs & Blocking Renderer
 * Supports both Static Multi-Camera Blocking and Keyframed Animated Previs Timelines.
 * MIT Licensed. Requires THREE (bundled offline) and window.DIRECTOR3D_SPEC.
 */
(function () {
  'use strict';

  const SPEC = window.DIRECTOR3D_SPEC;
  const W = SPEC._width || 768;
  const H = SPEC._height || 1376;
  const FPS = SPEC.fps || 24;
  const IS_ANIMATED = !!SPEC._animated;
  const DURATION = SPEC.duration || (IS_ANIMATED ? Math.max(...SPEC.shots.map(s => (s.t ? s.t[1] : 1))) : SPEC.shots.length);
  const DEG = Math.PI / 180;
  const FULL_FRAME_DIAG = 43.2666;

  function focalToVfov(focal, w, h) {
    const aspect = w / h;
    const sensorH = FULL_FRAME_DIAG / Math.sqrt(1 + aspect * aspect);
    return (2 * Math.atan(sensorH / (2 * Math.max(1, focal)))) * 180 / Math.PI;
  }

  function easeVal(u, mode) {
    u = Math.max(0, Math.min(1, u));
    if (mode === 'linear') return u;
    if (mode === 'hold') return u < 1 ? 0 : 1;
    if (mode === 'in') return u * u * u;
    if (mode === 'out') { const t = 1 - u; return 1 - t * t * t; }
    return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
  }
  function lerp(a, b, u) { return a + (b - a) * u; }
  function lerp3(a, b, u) { return [lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u)]; }
  function pos3(p) {
    if (!Array.isArray(p)) return [0, 0, 0];
    return p.length === 2 ? [p[0], 0, p[1]] : [p[0], p[1], p[2]];
  }

  const POSE_FACTORS = { stand: 1.0, sit: 0.72, crouch: 0.65, kneel: 0.60, lie: 0.20 };
  const ANCHOR_RATIOS = { feet: 0, knee: 0.28, hip: 0.52, waist: 0.58, chest: 0.72, shoulder: 0.80, neck: 0.84, eyes: 0.92, head: 0.93 };

  // ---- WebGL Renderer & Scene ----
  const glCanvas = document.createElement('canvas');
  const renderer = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(W, H, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = (SPEC.scene && SPEC.scene.exposure) || 1.08;

  const scene = new THREE.Scene();
  const baseBgColor = new THREE.Color((SPEC.scene && SPEC.scene.background) || '#1a1c20');
  scene.background = baseBgColor.clone();
  const depthPassMat = new THREE.MeshDepthMaterial();
  const normalPassMat = new THREE.MeshNormalMaterial();

  const lightPreset = (SPEC.scene && SPEC.scene.lighting) || (IS_ANIMATED ? 'studio' : 'noir');
  if (lightPreset === 'studio') {
    scene.add(new THREE.HemisphereLight(0xffffff, 0x3b3f4a, 1.35));
    const sun = new THREE.DirectionalLight(0xffffff, 1.25);
    sun.position.set(4, 9, 6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    scene.add(sun);
  } else {
    scene.add(new THREE.HemisphereLight(0xf6d8ad, 0x1c1410, 0.72));
    const keyDir = new THREE.DirectionalLight(0xffdfb5, 0.55);
    keyDir.position.set(1.2, 3.2, 2.5);
    keyDir.castShadow = true;
    keyDir.shadow.mapSize.set(1024, 1024);
    scene.add(keyDir);
  }

  function stdMat(color, rough, metal, emissive, emInt, opacity) {
    const opts = {
      color: new THREE.Color(color || '#8c929e'),
      roughness: rough !== undefined ? rough : 0.76,
      metalness: metal !== undefined ? metal : 0.08
    };
    if (emissive) {
      opts.emissive = new THREE.Color(emissive);
      opts.emissiveIntensity = emInt !== undefined ? emInt : 0.85;
    }
    const m = new THREE.MeshStandardMaterial(opts);
    if (typeof opacity === 'number' && opacity < 1) { m.transparent = true; m.opacity = opacity; }
    return m;
  }

  // Optional ground plane + parallax grid (helpful for animated motion reference)
  const gConf = SPEC.scene && SPEC.scene.ground;
  if (gConf && gConf.enabled !== false) {
    const gs = Array.isArray(gConf.size) ? gConf.size : [20, 20];
    const gMesh = new THREE.Mesh(new THREE.PlaneGeometry(gs[0], gs[1]), stdMat(gConf.color || '#545862', 0.9, 0.0));
    gMesh.rotation.x = -Math.PI / 2;
    gMesh.receiveShadow = true;
    scene.add(gMesh);
    if (gConf.grid !== false) {
      const grid = new THREE.GridHelper(Math.max(gs[0], gs[1]), Math.round(Math.max(gs[0], gs[1])), 0x262a32, 0x454a54);
      grid.position.y = 0.003;
      scene.add(grid);
    }
  }

  // ---- Procedural Canvas Textures ----
  function makeClockTexture(timeStr) {
    const c = document.createElement('canvas'); c.width = 512; c.height = 512;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#c8b28e'; ctx.beginPath(); ctx.arc(256, 256, 248, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#3b2c1d'; ctx.lineWidth = 14; ctx.beginPath(); ctx.arc(256, 256, 236, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#1d140e'; ctx.font = 'bold 42px Georgia, serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let n = 1; n <= 12; n++) {
      const a = (n * 30 - 90) * DEG;
      ctx.fillText(String(n), 256 + Math.cos(a) * 182, 256 + Math.sin(a) * 182);
    }
    const parts = (timeStr || '2:00').split(':').map(Number);
    const hr = (parts[0] || 2) % 12, mn = parts[1] || 0;
    const ha = ((hr + mn / 60) * 30 - 90) * DEG, ma = (mn * 6 - 90) * DEG;
    ctx.strokeStyle = '#15100c'; ctx.lineCap = 'round';
    ctx.lineWidth = 14; ctx.beginPath(); ctx.moveTo(256, 256); ctx.lineTo(256 + Math.cos(ha) * 115, 256 + Math.sin(ha) * 115); ctx.stroke();
    ctx.lineWidth = 9; ctx.beginPath(); ctx.moveTo(256, 256); ctx.lineTo(256 + Math.cos(ma) * 165, 256 + Math.sin(ma) * 165); ctx.stroke();
    ctx.fillStyle = '#15100c'; ctx.beginPath(); ctx.arc(256, 256, 14, 0, Math.PI * 2); ctx.fill();
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; return tex;
  }

  function makeShipPaintingTexture() {
    const c = document.createElement('canvas'); c.width = 512; c.height = 384;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, 384);
    g.addColorStop(0, '#7c7668'); g.addColorStop(0.65, '#9d9079'); g.addColorStop(0.66, '#3d443c'); g.addColorStop(1, '#262b26');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 384);
    ctx.fillStyle = '#241c15';
    ctx.beginPath(); ctx.moveTo(120, 260); ctx.lineTo(395, 260); ctx.lineTo(360, 295); ctx.lineTo(150, 295); ctx.closePath(); ctx.fill();
    [185, 255, 325].forEach((x, i) => {
      ctx.fillRect(x - 3, 95 + i * 10, 6, 170 - i * 10);
      ctx.fillStyle = '#b9a98e';
      ctx.beginPath(); ctx.moveTo(x - 28, 130 + i * 10); ctx.quadraticCurveTo(x + 15, 165 + i * 8, x - 24, 215); ctx.lineTo(x + 26, 215); ctx.lineTo(x + 22, 130 + i * 10); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#241c15';
    });
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; return tex;
  }

  function makeRainyWindowTexture() {
    const c = document.createElement('canvas'); c.width = 512; c.height = 640;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, 640);
    g.addColorStop(0, '#0f1419'); g.addColorStop(1, '#1a2026');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 640);
    [[110, 400, 32, 0.75], [160, 445, 22, 0.55], [240, 425, 18, 0.45], [345, 390, 36, 0.8], [395, 445, 20, 0.5], [290, 470, 26, 0.4]].forEach(([x, y, r, a]) => {
      const rg = ctx.createRadialGradient(x, y, 2, x, y, r);
      rg.addColorStop(0, `rgba(240,185,100,${a})`); rg.addColorStop(1, 'rgba(240,185,100,0)');
      ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    });
    ctx.strokeStyle = 'rgba(180,195,205,0.22)'; ctx.lineWidth = 2;
    for (let i = 0; i < 85; i++) {
      const x = (i * 73) % 512, y = (i * 137) % 600, len = 18 + (i % 28);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 2, y + len); ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; return tex;
  }

  // ---- Build Scene Geometry & Architectural Props ----
  const namedObjects = {};
  const objectLabels = [];

  (SPEC.scene && SPEC.scene.objects || []).forEach(o => {
    const grp = new THREE.Group();
    const p = pos3(o.position);
    grp.position.set(p[0], p[1], p[2]);
    grp.rotation.y = (o.rotY || 0) * DEG;
    const s = Array.isArray(o.size) ? o.size : [1, 1, 1];
    let topH = s[1] || 1;

    if (o.type === 'box') {
      const m = new THREE.Mesh(new THREE.BoxGeometry(s[0], s[1], s[2] !== undefined ? s[2] : s[0]), stdMat(o.color, o.roughness, o.metalness, null, 0, o.opacity));
      m.position.y = s[1] / 2; m.castShadow = o.castShadow !== false; m.receiveShadow = true; grp.add(m);
    } else if (o.type === 'cylinder') {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(s[0] / 2, s[0] / 2, s[1], 24), stdMat(o.color, o.roughness, o.metalness, null, 0, o.opacity));
      m.position.y = s[1] / 2; m.castShadow = true; m.receiveShadow = true; grp.add(m);
    } else if (o.type === 'sphere') {
      topH = s[0];
      const m = new THREE.Mesh(new THREE.SphereGeometry(s[0] / 2, 24, 16), stdMat(o.color, o.roughness, o.metalness, null, 0, o.opacity));
      m.position.y = s[0] / 2; m.castShadow = true; grp.add(m);
    } else if (o.type === 'plane') {
      topH = 0.05;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(s[0], s[1]), stdMat(o.color, o.roughness, o.metalness, null, 0, o.opacity));
      if (o.rotX !== undefined) m.rotation.x = o.rotX * DEG;
      m.receiveShadow = true; grp.add(m);
    } else if (o.type === 'booth_bench') {
      const depth = s[0], totalH = s[1], length = s[2], seatH = 0.44, backT = 0.16;
      const woodM = stdMat('#2c1c12', 0.72, 0.05), leatherM = stdMat(o.color || '#575e42', 0.65, 0.05);
      const base = new THREE.Mesh(new THREE.BoxGeometry(depth, seatH - 0.08, length), woodM);
      base.position.set(0, (seatH - 0.08) / 2, 0); base.castShadow = true; base.receiveShadow = true; grp.add(base);
      const seat = new THREE.Mesh(new THREE.BoxGeometry(depth + 0.02, 0.11, length), leatherM);
      seat.position.set(0, seatH - 0.03, 0); seat.castShadow = true; seat.receiveShadow = true; grp.add(seat);
      const backH = totalH - seatH, nCh = 5, chLen = (length - 0.06) / nCh;
      for (let i = 0; i < nCh; i++) {
        const ch = new THREE.Mesh(new THREE.BoxGeometry(backT, backH, chLen - 0.015), leatherM);
        ch.position.set(-depth / 2 + backT / 2 + 0.02, seatH + backH / 2, -length / 2 + 0.03 + chLen * (i + 0.5));
        ch.castShadow = true; ch.receiveShadow = true; grp.add(ch);
      }
      const trim = new THREE.Mesh(new THREE.BoxGeometry(backT + 0.06, 0.06, length + 0.04), woodM);
      trim.position.set(-depth / 2 + backT / 2, totalH + 0.02, 0); grp.add(trim);
    } else if (o.type === 'diner_table') {
      const w = s[0], h = s[1], l = s[2];
      const topM = stdMat(o.color || '#4f301d', 0.35, 0.08), legM = stdMat('#1c120c', 0.65, 0.25);
      const top = new THREE.Mesh(new THREE.BoxGeometry(w, 0.055, l), topM);
      top.position.y = h - 0.0275; top.castShadow = true; top.receiveShadow = true; grp.add(top);
      [-l * 0.28, l * 0.28].forEach(zOff => {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, h - 0.06, 16), legM);
        col.position.set(0, (h - 0.06) / 2, zOff); grp.add(col);
        const foot = new THREE.Mesh(new THREE.BoxGeometry(w * 0.52, 0.04, 0.14), legM);
        foot.position.set(0, 0.02, zOff); grp.add(foot);
      });
    } else if (o.type === 'lamp') {
      topH = 0.42;
      const brassM = stdMat('#9c7740', 0.35, 0.65);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.085, 0.04, 20), brassM); base.position.y = 0.02; grp.add(base);
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.026, 0.22, 16), brassM); stem.position.y = 0.14; grp.add(stem);
      const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.155, 0.18, 24), stdMat('#f0b660', 0.6, 0.0, '#eb9f3b', 1.1));
      shade.position.y = 0.31; grp.add(shade);
      const pt = new THREE.PointLight(0xffb55a, 3.2, 5.0, 1.5); pt.position.set(0, 0.33, 0); pt.castShadow = true; grp.add(pt);
    } else if (o.type === 'clock') {
      const r = (s[0] || 0.44) / 2; topH = r;
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.025, r + 0.025, 0.05, 32), stdMat('#6b4f2b', 0.4, 0.5));
      rim.rotation.x = Math.PI / 2; grp.add(rim);
      const face = new THREE.Mesh(new THREE.CircleGeometry(r, 32), new THREE.MeshStandardMaterial({ map: makeClockTexture(o.time || '2:00'), roughness: 0.7 }));
      face.position.z = 0.027; grp.add(face);
    } else if (o.type === 'painting') {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(s[0] + 0.06, s[1] + 0.06, 0.035), stdMat('#2b1b11', 0.65, 0.05)); grp.add(frame);
      const art = new THREE.Mesh(new THREE.PlaneGeometry(s[0], s[1]), new THREE.MeshStandardMaterial({ map: makeShipPaintingTexture(), roughness: 0.8 }));
      art.position.z = 0.02; grp.add(art);
    } else if (o.type === 'sconce') {
      topH = 0.2;
      const brassM = stdMat('#9c7740', 0.35, 0.65);
      const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.025, 16), brassM); plate.rotation.x = Math.PI / 2; grp.add(plate);
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.04, 0.11, 16), stdMat('#f5c97a', 0.5, 0.0, '#f0aa46', 1.1));
      cup.position.set(0, 0.08, 0.08); grp.add(cup);
      const pt = new THREE.PointLight(0xffb85c, 1.3, 3.0, 1.8); pt.position.set(0, 0.10, 0.14); grp.add(pt);
    } else if (o.type === 'window') {
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(s[0], s[1]), new THREE.MeshBasicMaterial({ map: makeRainyWindowTexture() }));
      glass.position.y = s[1] / 2; grp.add(glass);
      const sill = new THREE.Mesh(new THREE.BoxGeometry(s[0] + 0.16, 0.06, 0.10), stdMat('#2a1a10', 0.7, 0.05));
      sill.position.set(0, 0, 0.04); grp.add(sill);
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, s[0] + 0.36, 12), stdMat('#9c7740', 0.35, 0.65));
      rod.rotation.z = Math.PI / 2; rod.position.set(0, s[1] + 0.07, 0.07); grp.add(rod);
      const curtM = stdMat('#5b6444', 0.88, 0.0);
      [-1, 1].forEach(side => {
        const curt = new THREE.Mesh(new THREE.BoxGeometry(0.24, s[1] + 0.06, 0.06), curtM);
        curt.position.set(side * (s[0] / 2 - 0.04), s[1] / 2, 0.06); grp.add(curt);
      });
    } else if (o.type === 'espresso') {
      topH = 0.1;
      const creamM = stdMat('#d4c1a1', 0.35, 0.05);
      const saucer = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.055, 0.014, 20), creamM); saucer.position.y = 0.007; grp.add(saucer);
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.036, 0.065, 20), creamM); cup.position.y = 0.042; grp.add(cup);
      const coffee = new THREE.Mesh(new THREE.CylinderGeometry(0.041, 0.041, 0.006, 16), stdMat('#24140a', 0.2, 0.1)); coffee.position.y = 0.076; grp.add(coffee);
    } else if (o.type === 'folder') {
      topH = 0.04;
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.022, 0.36), stdMat('#7a2220', 0.62, 0.05)); m.position.y = 0.011; m.castShadow = true; grp.add(m);
      const papers = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.014, 0.34), stdMat('#cbb99b', 0.85, 0.0)); papers.position.set(0.012, 0.011, 0); grp.add(papers);
    } else if (o.type === 'phone') {
      topH = 0.03;
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.012, 0.165), stdMat('#222428', 0.35, 0.3)); body.position.y = 0.006; grp.add(body);
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.074, 0.145), stdMat('#c8b698', 0.2, 0.0, '#d8c29e', o.glow ? 0.85 : 0.0));
      scr.rotation.x = -Math.PI / 2; scr.position.y = 0.013; scr.name = 'screen'; grp.add(scr);
    }

    if (o.visible === false) grp.visible = false;
    scene.add(grp);
    if (o.id) namedObjects[o.id] = grp;
    if (o.label) objectLabels.push({ text: o.label, pos: new THREE.Vector3(p[0], p[1] + topH + 0.12, p[2]) });
  });

  // ---- Character Builders (Articulated Rig OR Standing Blocking Mannequin) ----
  const actors = {};
  (SPEC.characters || []).forEach(c => {
    const root = new THREE.Group();
    const rigType = c.rig || (c.pose === 'sit' || c.ears ? 'articulated' : 'mannequin');

    if (rigType === 'articulated') {
      const torsoGrp = new THREE.Group();
      root.add(torsoGrp);
      const coatM = stdMat(c.coatColor || c.color || '#8c7256', 0.8, 0.05);
      const shirtM = stdMat(c.shirtColor || '#cbb797', 0.82, 0.02);
      const headM = stdMat(c.headColor || c.color || '#33363d', 0.72, 0.05);
      const muzzleM = stdMat(c.muzzleColor || '#d2be9e', 0.75, 0.02);
      const pantsM = stdMat(c.pantsColor || '#3a342c', 0.85, 0.02);
      const pawM = stdMat(c.pawColor || '#d2be9e', 0.75, 0.02);

      const seatY = 0.48;
      const hips = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.18, 0.30), pantsM);
      hips.position.set(0, seatY + 0.08, 0.02); hips.castShadow = true; root.add(hips);
      [-0.10, 0.10].forEach(lx => {
        const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.062, 0.34, 14), pantsM);
        thigh.rotation.x = Math.PI / 2; thigh.position.set(lx, seatY + 0.07, 0.22); root.add(thigh);
        const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.050, 0.44, 14), pantsM);
        shin.position.set(lx, seatY - 0.16, 0.36); root.add(shin);
      });

      torsoGrp.position.set(0, seatY + 0.15, 0.0);
      const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.165, 0.42, 20), coatM);
      chest.position.set(0, 0.21, 0); chest.castShadow = true; torsoGrp.add(chest);
      const frontV = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.26, 0.04), shirtM);
      frontV.position.set(0, 0.24, 0.155); torsoGrp.add(frontV);
      if (c.tieColor) {
        const tie = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.22, 0.045), stdMat(c.tieColor, 0.7, 0.05));
        tie.position.set(0, 0.22, 0.168); torsoGrp.add(tie);
      }
      [-0.19, 0.19].forEach(sx => {
        const sh = new THREE.Mesh(new THREE.SphereGeometry(0.095, 16, 12), coatM);
        sh.position.set(sx, 0.36, 0); sh.castShadow = true; torsoGrp.add(sh);
      });

      const headGrp = new THREE.Group(); headGrp.position.set(0, 0.44, 0.01); torsoGrp.add(headGrp);
      const skull = new THREE.Mesh(new THREE.SphereGeometry(0.155, 22, 16), headM); skull.position.y = 0.13; skull.castShadow = true; headGrp.add(skull);
      const snout = new THREE.Mesh(new THREE.SphereGeometry(0.088, 18, 12), muzzleM); snout.scale.set(1.05, 0.78, 1.15); snout.position.set(0, 0.095, 0.125); headGrp.add(snout);
      const nose = new THREE.Mesh(new THREE.SphereGeometry(0.026, 12, 10), stdMat('#2a1c17', 0.4, 0.1)); nose.position.set(0, 0.115, 0.215); headGrp.add(nose);
      const eyeM = stdMat(c.eyeColor || '#d4cf72', 0.3, 0.0);
      [-0.055, 0.055].forEach(ex => {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.022, 12, 10), eyeM); eye.position.set(ex, 0.155, 0.135); headGrp.add(eye);
      });
      if (c.ears === 'cat_pointed') {
        [-0.095, 0.095].forEach(ex => {
          const ear = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.14, 12), headM);
          ear.position.set(ex, 0.285, 0); ear.rotation.z = ex < 0 ? 0.22 : -0.22; headGrp.add(ear);
        });
      } else if (c.ears === 'dog_floppy') {
        [-0.145, 0.145].forEach(ex => {
          const ear = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.18, 0.11), stdMat(c.earColor || '#b88946', 0.78, 0.02));
          ear.position.set(ex, 0.10, -0.01); ear.rotation.z = ex < 0 ? 0.18 : -0.18; headGrp.add(ear);
        });
      }

      function makeArm(sideSign) {
        const pivot = new THREE.Group(); pivot.position.set(sideSign * 0.20, 0.35, 0);
        const sleeveM = c.sleeveColor ? stdMat(c.sleeveColor, 0.8, 0.02) : coatM;
        const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.048, 0.26, 12), sleeveM); upper.position.y = -0.13; pivot.add(upper);
        const foreGrp = new THREE.Group(); foreGrp.position.y = -0.25;
        const fore = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.040, 0.25, 12), sleeveM); fore.position.y = -0.12; foreGrp.add(fore);
        const paw = new THREE.Mesh(new THREE.SphereGeometry(0.048, 12, 10), pawM); paw.position.y = -0.26; foreGrp.add(paw);
        pivot.add(foreGrp); torsoGrp.add(pivot);
        return { pivot, foreGrp, paw };
      }
      const leftArm = makeArm(+1), rightArm = makeArm(-1);

      const heldPhone = new THREE.Group();
      heldPhone.add(new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.14, 0.014), stdMat('#202226', 0.35, 0.3)));
      const hpScr = new THREE.Mesh(new THREE.PlaneGeometry(0.065, 0.125), stdMat('#e0ccaa', 0.2, 0.0, '#ebd3a8', 0.9));
      hpScr.position.z = -0.008; hpScr.rotation.y = Math.PI; heldPhone.add(hpScr);
      heldPhone.position.set(0, 0.22, 0.36); heldPhone.rotation.x = -0.55; heldPhone.visible = false; torsoGrp.add(heldPhone);

      const heldPolaroid = new THREE.Group();
      heldPolaroid.add(new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.10), stdMat('#cabca2', 0.55, 0.1)));
      const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.04, 16), stdMat('#1c1c1e', 0.3, 0.5));
      lens.rotation.x = Math.PI / 2; lens.position.z = 0.06; heldPolaroid.add(lens);
      heldPolaroid.position.set(0, 0.53, 0.26); heldPolaroid.visible = false; torsoGrp.add(heldPolaroid);

      scene.add(root);
      actors[c.id] = { c, rigType, root, torsoGrp, headGrp, leftArm, rightArm, heldPhone, heldPolaroid };
    } else {
      // Standing/Walkable Previs Mannequin (clear silhouette + nose direction cone + chest marker + floor arrow)
      const h = c.height || 1.72, r = 0.20, bodyH = h * 0.84;
      const col = new THREE.Color(c.color || '#6e8cc2');
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.1, bodyH - 2 * r), 6, 16), stdMat(col, 0.7, 0.05));
      body.position.y = bodyH / 2; body.castShadow = true;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.125, 20, 14), stdMat(col.clone().lerp(new THREE.Color('#ffffff'), 0.32), 0.65, 0.05));
      head.position.y = h - 0.125; head.castShadow = true;
      const nose = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.14, 12), stdMat('#f2f2f2', 0.5, 0.0));
      nose.rotation.x = Math.PI / 2; nose.position.set(0, h - 0.13, 0.155);
      const chest = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.04), stdMat('#f2f2f2', 0.5, 0.0));
      chest.position.set(0, h * 0.68, r - 0.01);
      const sh = new THREE.Shape();
      sh.moveTo(-0.16, 0.25); sh.lineTo(0.16, 0.25); sh.lineTo(0, 0.55); sh.lineTo(-0.16, 0.25);
      const arrow = new THREE.Mesh(new THREE.ShapeGeometry(sh), new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide }));
      arrow.rotation.x = Math.PI / 2; arrow.position.y = 0.012;
      root.add(body, head, nose, chest, arrow);
      scene.add(root);
      actors[c.id] = { c, rigType, root, body, head, nose, chest, bodyH, h };
    }
  });

  function applyArmPose(a, poseName) {
    if (a.rigType !== 'articulated') return;
    a.heldPhone.visible = false; a.heldPolaroid.visible = false;
    a.torsoGrp.rotation.set(0, 0, 0); a.headGrp.rotation.set(0, 0, 0);
    a.leftArm.pivot.rotation.set(-0.55, 0, -0.15); a.leftArm.foreGrp.rotation.set(-0.95, 0, -0.35);
    a.rightArm.pivot.rotation.set(-0.55, 0, 0.15); a.rightArm.foreGrp.rotation.set(-0.95, 0, 0.35);
    if (poseName === 'scroll_phone') {
      a.torsoGrp.rotation.x = 0.14; a.headGrp.rotation.x = 0.26;
      a.leftArm.pivot.rotation.set(-0.68, 0, -0.22); a.leftArm.foreGrp.rotation.set(-1.15, 0, -0.30);
      a.rightArm.pivot.rotation.set(-0.68, 0, 0.22); a.rightArm.foreGrp.rotation.set(-1.15, 0, 0.30);
      a.heldPhone.visible = true;
    } else if (poseName === 'shrug_palms_up') {
      a.torsoGrp.rotation.x = -0.05;
      a.leftArm.pivot.rotation.set(-0.52, 0, 0.38); a.leftArm.foreGrp.rotation.set(-1.05, 0, 0.20);
      a.rightArm.pivot.rotation.set(-0.52, 0, -0.38); a.rightArm.foreGrp.rotation.set(-1.05, 0, -0.20);
    } else if (poseName === 'slap_folder') {
      a.torsoGrp.rotation.x = 0.32;
      a.rightArm.pivot.rotation.set(-1.28, 0.08, 0.18); a.rightArm.foreGrp.rotation.set(-0.18, 0, 0.15);
      a.leftArm.pivot.rotation.set(-0.55, 0, -0.15); a.leftArm.foreGrp.rotation.set(-0.95, 0, -0.25);
    } else if (poseName === 'startled_recoil') {
      a.torsoGrp.rotation.x = -0.16; a.headGrp.rotation.x = 0.10;
      a.leftArm.pivot.rotation.set(-0.60, 0, 0.25); a.leftArm.foreGrp.rotation.set(-0.85, 0, 0.10);
      a.rightArm.pivot.rotation.set(-0.60, 0, -0.25); a.rightArm.foreGrp.rotation.set(-0.85, 0, -0.10);
    } else if (poseName === 'hold_polaroid') {
      a.torsoGrp.rotation.x = 0.05;
      a.leftArm.pivot.rotation.set(-1.35, 0, -0.25); a.leftArm.foreGrp.rotation.set(-1.10, 0, -0.35);
      a.rightArm.pivot.rotation.set(-1.35, 0, 0.25); a.rightArm.foreGrp.rotation.set(-1.10, 0, 0.35);
      a.heldPolaroid.visible = true;
    } else if (poseName === 'place_phone_down') {
      a.torsoGrp.rotation.x = 0.16; a.headGrp.rotation.x = 0.22;
      a.rightArm.pivot.rotation.set(-0.92, 0, 0.15); a.rightArm.foreGrp.rotation.set(-0.45, 0, 0.10);
      a.leftArm.pivot.rotation.set(-0.62, 0, -0.12); a.leftArm.foreGrp.rotation.set(-0.85, 0, -0.15);
    } else if (poseName === 'rest_on_folder') {
      a.torsoGrp.rotation.x = 0.15;
      a.leftArm.pivot.rotation.set(-0.88, 0, -0.18); a.leftArm.foreGrp.rotation.set(-0.52, 0, -0.22);
      a.rightArm.pivot.rotation.set(-0.88, 0, 0.18); a.rightArm.foreGrp.rotation.set(-0.52, 0, 0.22);
    } else if (poseName === 'glance_clock') {
      a.headGrp.rotation.y = -0.18; a.headGrp.rotation.x = -0.10;
    }
  }

  // ---- Kinematics Evaluation (mirrors director3d/math_eval.py) ----
  function charStateAt(cid, t, shot) {
    const c = actors[cid].c;
    const height = c.height || 1.65;
    let pose = c.pose || (c.keys ? 'stand' : 'sit');
    let p = pos3(c.pos);
    let yaw = c.yaw || 0;
    let hidden = false;
    if (c.keys && c.keys.length) {
      let k0 = c.keys[0], k1 = c.keys[c.keys.length - 1], u = 0;
      for (let i = 0; i < c.keys.length; i++) {
        if ((c.keys[i].t || 0) <= t) { k0 = c.keys[i]; k1 = c.keys[Math.min(i + 1, c.keys.length - 1)]; }
      }
      const t0 = k0.t || 0, t1 = k1.t || 0;
      if (t1 > t0) u = easeVal((t - t0) / (t1 - t0), k1.ease || 'inOut');
      const p0 = pos3(k0.pos || p), p1 = pos3(k1.pos || p0);
      p = lerp3(p0, p1, u);
      pose = k0.pose || pose;
      if (k0.face) {
        let tp;
        if (typeof k0.face === 'string' && actors[k0.face]) {
          const tc = actors[k0.face].c;
          tp = pos3((tc.keys && tc.keys[0] && tc.keys[0].pos) || tc.pos);
        } else tp = pos3(k0.face);
        yaw = Math.atan2(tp[0] - p[0], tp[2] - p[2]) / DEG;
      } else if (k0.yaw !== undefined) {
        yaw = lerp(k0.yaw, k1.yaw !== undefined ? k1.yaw : k0.yaw, u);
      }
    }
    if (shot && shot.charOverrides && shot.charOverrides[cid]) {
      const ov = shot.charOverrides[cid];
      if (ov.pos) p = pos3(ov.pos);
      if (ov.yaw !== undefined) yaw = ov.yaw;
      if (ov.pose) pose = ov.pose;
      if (ov.hidden) hidden = true;
    }
    return { pos: p, yaw, pose, poseFactor: POSE_FACTORS[pose] || 1.0, height, hidden };
  }

  function resolveAnchor(ref, t, shot) {
    if (Array.isArray(ref)) {
      if (ref.length === 3 && typeof ref[0] === 'number') return ref;
      const pts = ref.map(r => resolveAnchor(r, t, shot));
      return [0, 1, 2].map(i => pts.reduce((a, b) => a + b[i], 0) / Math.max(1, pts.length));
    }
    if (typeof ref === 'string') {
      const [cid, part = 'chest'] = ref.split(':');
      const st = charStateAt(cid, t, shot);
      const yOff = (st.pose === 'sit' && (part === 'head' || part === 'eyes'))
        ? (part === 'head' ? 1.20 : 1.22)
        : st.height * st.poseFactor * (ANCHOR_RATIOS[part] !== undefined ? ANCHOR_RATIOS[part] : 0.72);
      return [st.pos[0], st.pos[1] + yOff, st.pos[2]];
    }
    return [0, 1.0, 0];
  }

  function evalCamKey(k, t, shot) {
    let look = resolveAnchor(k.lookAt || [0, 1, 0], t, shot);
    if (k.lookOffset) { const lo = pos3(k.lookOffset); look = [look[0] + lo[0], look[1] + lo[1], look[2] + lo[2]]; }
    let pos;
    if (k.sph) {
      const dist = k.sph.dist || 2.0, azim = k.sph.azim || 0, elev = k.sph.elev || 0;
      let baseYaw = 0;
      if (k.sph.ref !== 'world' && typeof k.lookAt === 'string') {
        baseYaw = charStateAt(k.lookAt.split(':')[0], t, shot).yaw;
      }
      const ang = (baseYaw + azim) * DEG, el = elev * DEG;
      pos = [look[0] + dist * Math.cos(el) * Math.sin(ang), look[1] + dist * Math.sin(el), look[2] + dist * Math.cos(el) * Math.cos(ang)];
    } else if (typeof k.pos === 'string') {
      pos = resolveAnchor(k.pos, t, shot);
    } else {
      pos = pos3(k.pos || [0, 1.25, 2.5]);
      if (k.follow && actors[k.follow]) {
        const fs = charStateAt(k.follow, t, shot);
        pos = [fs.pos[0] + pos[0], fs.pos[1] + pos[1], fs.pos[2] + pos[2]];
      }
    }
    if (k.posOffset) { const po = pos3(k.posOffset); pos = [pos[0] + po[0], pos[1] + po[1], pos[2] + po[2]]; }
    const vfov = k.vfov || k.fov || focalToVfov(k.focal || 50, W, H);
    const focal = k.focal || (FULL_FRAME_DIAG / Math.sqrt(1 + (W / H) ** 2)) / (2 * Math.tan(vfov * DEG / 2));
    return { pos, lookAt: look, vfov, focal, roll: k.roll || 0 };
  }

  function evalShotCam(shot, t) {
    const cam = shot.camera;
    if (!cam.keys || !cam.keys.length) return evalCamKey(cam, t, shot);
    const keys = cam.keys;
    const t0 = shot.t ? shot.t[0] : 0, t1 = shot.t ? shot.t[1] : 1, span = Math.max(1e-5, t1 - t0);
    const kTime = (i, k) => k.t !== undefined ? k.t : (k.u !== undefined ? t0 + k.u * span : t0 + (i / Math.max(1, keys.length - 1)) * span);
    if (keys.length === 1) return evalCamKey(keys[0], t, shot);
    let i0 = 0;
    for (let i = 0; i < keys.length; i++) if (kTime(i, keys[i]) <= t) i0 = i;
    const i1 = Math.min(i0 + 1, keys.length - 1);
    if (i0 === i1) return evalCamKey(keys[i0], t, shot);
    const k0 = keys[i0], k1 = Object.assign({}, k0, keys[i1]);
    if (k0.sph && keys[i1].sph) k1.sph = Object.assign({}, k0.sph, keys[i1].sph);
    const u = easeVal((t - kTime(i0, k0)) / Math.max(1e-5, kTime(i1, keys[i1]) - kTime(i0, k0)), keys[i1].ease || cam.ease || 'inOut');
    const c0 = evalCamKey(k0, t, shot), c1 = evalCamKey(k1, t, shot);
    if (k0.sph && k1.sph) {
      let baseYaw = 0;
      if (k0.sph.ref !== 'world' && typeof k0.lookAt === 'string') {
        baseYaw = charStateAt(k0.lookAt.split(':')[0], t, shot).yaw;
      }
      return evalCamKey(Object.assign({}, k0, {
        lookAt: lerp3(c0.lookAt, c1.lookAt, u),
        lookOffset: undefined,
        sph: { dist: lerp(k0.sph.dist || 2, k1.sph.dist || 2, u), azim: baseYaw + lerp(k0.sph.azim || 0, k1.sph.azim || 0, u), elev: lerp(k0.sph.elev || 0, k1.sph.elev || 0, u), ref: 'world' },
        focal: lerp(c0.focal, c1.focal, u), roll: lerp(c0.roll, c1.roll, u)
      }), t, shot);
    }
    return { pos: lerp3(c0.pos, c1.pos, u), lookAt: lerp3(c0.lookAt, c1.lookAt, u), vfov: lerp(c0.vfov, c1.vfov, u), focal: lerp(c0.focal, c1.focal, u), roll: lerp(c0.roll, c1.roll, u) };
  }

  function shotAtTime(t) {
    for (const s of SPEC.shots) {
      if (s.t && t >= s.t[0] && t < s.t[1]) return s;
    }
    return SPEC.shots[SPEC.shots.length - 1];
  }

  const camera = new THREE.PerspectiveCamera(45, W / H, 0.05, 100);
  const view = document.createElement('canvas');
  view.width = W; view.height = H;
  const ctx = view.getContext('2d');

  function renderFrame(shot, t, opts) {
    opts = opts || {};
    const hideChars = !!opts.emptyPlate;

    (SPEC.scene.objects || []).forEach(o => { if (o.id && namedObjects[o.id]) namedObjects[o.id].visible = o.visible !== false; });
    const objOv = shot.objectOverrides || {};
    Object.keys(objOv).forEach(oid => {
      const m = namedObjects[oid]; if (!m) return;
      const ov = objOv[oid];
      if (ov.visible !== undefined) m.visible = ov.visible;
      if (ov.position) m.position.set(ov.position[0], ov.position[1], ov.position[2]);
      if (ov.rotY !== undefined) m.rotation.y = ov.rotY * DEG;
      if (ov.faceDown !== undefined) { const scr = m.getObjectByName('screen'); if (scr) scr.visible = !ov.faceDown; }
    });

    Object.keys(actors).forEach(cid => {
      const a = actors[cid];
      const st = charStateAt(cid, t, shot);
      a.root.visible = !hideChars && !st.hidden;
      a.root.position.set(st.pos[0], st.pos[1], st.pos[2]);
      a.root.rotation.y = st.yaw * DEG;
      if (a.rigType === 'articulated') {
        const ov = (shot.charOverrides && shot.charOverrides[cid]) || {};
        applyArmPose(a, ov.armPose || 'folded');
        if (ov.headYaw !== undefined) a.headGrp.rotation.y = ov.headYaw * DEG;
        if (ov.headPitch !== undefined) a.headGrp.rotation.x = ov.headPitch * DEG;
      } else {
        const pf = st.poseFactor;
        a.body.scale.y = pf; a.body.position.y = a.bodyH / 2 * pf;
        a.head.position.y = a.h * pf - 0.125; a.nose.position.y = a.h * pf - 0.13; a.chest.position.y = a.h * 0.68 * pf;
      }
    });

    const cam = evalShotCam(shot, t);
    // 3-harmonic organic handheld shake (position + look + subtle roll)
    const shakeAmp = (shot.camera && shot.camera.shake) || shot.shake || 0;
    let sx = 0, sy = 0, sz = 0, ldx = 0, ldy = 0, rShake = 0;
    if (shakeAmp > 0) {
      const hNoise = (tt, seed) => 0.5 * Math.sin(6.283 * 0.71 * tt + seed) + 0.3 * Math.sin(6.283 * 1.93 * tt + seed * 1.7) + 0.2 * Math.sin(6.283 * 4.37 * tt + seed * 2.3);
      const dist = Math.hypot(cam.lookAt[0] - cam.pos[0], cam.lookAt[1] - cam.pos[1], cam.lookAt[2] - cam.pos[2]) || 1;
      sx = 0.04 * shakeAmp * hNoise(t, 1.1);
      sy = 0.03 * shakeAmp * hNoise(t, 2.9);
      sz = 0.04 * shakeAmp * hNoise(t, 4.3);
      ldx = 0.02 * shakeAmp * dist * hNoise(t, 5.7);
      ldy = 0.015 * shakeAmp * dist * hNoise(t, 7.1);
      rShake = 1.2 * shakeAmp * hNoise(t, 9.3);
    }
    const passMode = (opts && opts.passMode) || 'beauty';
    const prevNear = camera.near, prevFar = camera.far;
    if (passMode === 'depth') {
      camera.near = 0.25; camera.far = 16.0;
      scene.overrideMaterial = depthPassMat;
      scene.background = new THREE.Color('#000000');
    } else if (passMode === 'normal') {
      scene.overrideMaterial = normalPassMat;
      scene.background = new THREE.Color('#8080ff');
    } else {
      scene.overrideMaterial = null;
      scene.background = baseBgColor;
    }
    camera.fov = cam.vfov; camera.aspect = W / H; camera.updateProjectionMatrix();
    camera.position.set(cam.pos[0] + sx, cam.pos[1] + sy, cam.pos[2] + sz);
    camera.up.set(0, 1, 0);
    camera.lookAt(cam.lookAt[0] + ldx, cam.lookAt[1] + ldy, cam.lookAt[2]);
    if (cam.roll || rShake) camera.rotateZ((cam.roll + rShake) * DEG);
    camera.updateMatrixWorld();

    renderer.render(scene, camera);
    scene.overrideMaterial = null;
    scene.background = baseBgColor;
    if (passMode === 'depth') {
      camera.near = prevNear; camera.far = prevFar; camera.updateProjectionMatrix();
    }
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(glCanvas, 0, 0, W, H);

    if (lightPreset === 'noir' && passMode === 'beauty') {
      const vig = ctx.createRadialGradient(W / 2, H / 2, W * 0.25, W / 2, H / 2, H * 0.65);
      vig.addColorStop(0, 'rgba(0,0,0,0)'); vig.addColorStop(1, 'rgba(8,5,3,0.48)');
      ctx.fillStyle = vig; ctx.fillRect(0, 0, W, H);
    }

    if (opts.annotate) {
      const toScreen = v => {
        const p = v.clone().project(camera);
        if (p.z > 1 || p.z < -1) return null;
        return { x: (p.x + 1) / 2 * W, y: (1 - p.y) / 2 * H };
      };
      const drawBadge = (text, x, y, bg, fs) => {
        ctx.font = `600 ${fs}px sans-serif`;
        const tw = ctx.measureText(text).width, p = fs * 0.35;
        const cx = Math.max(tw / 2 + p + 10, Math.min(W - tw / 2 - p - 10, x));
        ctx.fillStyle = bg;
        ctx.fillRect(cx - tw / 2 - p, y - fs - p, tw + p * 2, fs + p * 1.4);
        ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
        ctx.fillText(text, cx, y - p * 0.2);
        ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      };

      // Floating 3D-projected character & labeled prop badges
      const ov = SPEC.overlay || { names: true };
      if (ov.names !== false && !hideChars) {
        const bfs = Math.max(11, Math.round(W * 0.022));
        Object.keys(actors).forEach(cid => {
          const a = actors[cid];
          if (!a.root.visible) return;
          const st = charStateAt(cid, t, shot);
          const headTopY = st.pose === 'sit' ? 1.44 : (st.height * st.poseFactor + 0.16);
          const sp = toScreen(new THREE.Vector3(st.pos[0], st.pos[1] + headTopY, st.pos[2]));
          if (sp && sp.x > 16 && sp.x < W - 16 && sp.y > 90 && sp.y < H - 30) {
            drawBadge(a.c.name || cid, sp.x, sp.y, a.c.color || a.c.coatColor || '#445066', bfs);
          }
        });
        objectLabels.forEach(lb => {
          const sp = toScreen(lb.pos);
          if (sp && sp.x > 16 && sp.x < W - 16 && sp.y > 90 && sp.y < H - 30) {
            drawBadge(lb.text, sp.x, sp.y, 'rgba(35,38,44,0.82)', Math.max(10, bfs - 2));
          }
        });
      }
      ctx.strokeStyle = 'rgba(255,215,120,0.22)'; ctx.lineWidth = 1;
      [W / 3, 2 * W / 3].forEach(x => { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); });
      [H / 3, 2 * H / 3].forEach(y => { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); });
      const fs1 = Math.max(13, Math.round(W * 0.027));
      const fs2 = Math.max(11, Math.round(W * 0.020));
      const pad = Math.round(W * 0.02);
      const boxH = Math.round(fs1 + fs2 + 28);
      ctx.fillStyle = 'rgba(0,0,0,0.72)'; ctx.fillRect(pad, pad, W - pad * 2, boxH);
      ctx.fillStyle = '#ffd57a'; ctx.font = `bold ${fs1}px sans-serif`;
      const title = `${shot.id}${shot.label ? ' — ' + shot.label : ''}`;
      ctx.fillText(title.slice(0, 48), pad + 10, pad + fs1 + 6);
      ctx.fillStyle = '#e5dccb'; ctx.font = `${fs2}px monospace`;
      const timeTag = IS_ANIMATED ? `t=${t.toFixed(1)}s/${DURATION.toFixed(0)}s | ` : '';
      ctx.fillText(`${timeTag}${cam.focal.toFixed(0)}mm (${cam.vfov.toFixed(0)}°) | [${cam.pos.map(v => v.toFixed(2)).join(',')}]`, pad + 10, pad + fs1 + fs2 + 16);
      if (IS_ANIMATED) {
        const barY = H - 22, bx0 = 16, bx1 = W - 16;
        SPEC.shots.forEach((s, i) => {
          const a = bx0 + (bx1 - bx0) * s.t[0] / DURATION, b = bx0 + (bx1 - bx0) * Math.min(s.t[1], DURATION) / DURATION;
          ctx.fillStyle = s === shot ? 'rgba(255,213,122,0.9)' : (i % 2 ? 'rgba(255,255,255,0.4)' : 'rgba(255,255,255,0.25)');
          ctx.fillRect(a + 1, barY, Math.max(2, b - a - 2), 8);
        });
        const px = bx0 + (bx1 - bx0) * (t / DURATION);
        ctx.fillStyle = '#ff4d4d'; ctx.fillRect(px - 2, barY - 4, 4, 16);
      }
    }
  }

  window.director3d = {
    shotCount: SPEC.shots.length,
    duration: DURATION,
    fps: FPS,
    captureShot: (idx, opts) => {
      const s = SPEC.shots[idx];
      renderFrame(s, (s.t ? s.t[0] : 0), opts || {});
      return view.toDataURL((opts && opts.mime) || 'image/png', 0.92);
    },
    captureAtTime: (t, opts) => {
      renderFrame(shotAtTime(t), t, opts || {});
      return view.toDataURL((opts && opts.mime) || 'image/png', 0.92);
    },
    ready: true
  };

  if (window.__DIRECTOR3D_HEADLESS) return;

  // ---- Interactive Desktop Browser Viewer (with WebM Export!) ----
  document.body.style.cssText = 'margin:0;background:#111;color:#e8dfd1;font-family:system-ui,sans-serif;display:flex;flex-direction:column;align-items:center;padding:12px;gap:10px;';
  const bar = document.createElement('div');
  bar.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;justify-content:center;max-width:960px;align-items:center;';
  let curIdx = 0, annotate = true, emptyPlate = false, passMode = 'beauty', playing = IS_ANIMATED, curT = 0, tStart = performance.now(), recorder = null;

  SPEC.shots.forEach((s, i) => {
    const b = document.createElement('button');
    b.textContent = s.id;
    b.style.cssText = 'padding:6px 10px;background:#26201a;color:#f3dec0;border:1px solid #6b533b;border-radius:6px;cursor:pointer;';
    b.onclick = () => { curIdx = i; curT = s.t ? s.t[0] : 0; tStart = performance.now() - curT * 1000; renderFrame(s, curT, { annotate, emptyPlate, passMode }); };
    bar.appendChild(b);
  });

  const passBtn = document.createElement('button');
  passBtn.textContent = 'Pass: Beauty';
  passBtn.style.cssText = 'padding:6px 10px;background:#1f334a;color:#fff;border:1px solid #4e7fb8;border-radius:6px;cursor:pointer;';
  passBtn.onclick = () => {
    passMode = passMode === 'beauty' ? 'depth' : (passMode === 'depth' ? 'normal' : 'beauty');
    passBtn.textContent = 'Pass: ' + passMode[0].toUpperCase() + passMode.slice(1);
    renderFrame(IS_ANIMATED ? shotAtTime(curT) : SPEC.shots[curIdx], curT, { annotate, emptyPlate, passMode });
  };
  bar.appendChild(passBtn);

  const empBtn = document.createElement('button');
  empBtn.textContent = 'Toggle Empty Plate';
  empBtn.style.cssText = 'padding:6px 10px;background:#44321e;color:#fff;border:1px solid #a87e4d;border-radius:6px;cursor:pointer;';
  empBtn.onclick = () => { emptyPlate = !emptyPlate; renderFrame(IS_ANIMATED ? shotAtTime(curT) : SPEC.shots[curIdx], curT, { annotate, emptyPlate, passMode }); };
  bar.appendChild(empBtn);

  const annBtn = document.createElement('button');
  annBtn.textContent = 'Toggle Overlay';
  annBtn.style.cssText = 'padding:6px 10px;background:#2e333c;color:#fff;border:1px solid #667;border-radius:6px;cursor:pointer;';
  annBtn.onclick = () => { annotate = !annotate; renderFrame(IS_ANIMATED ? shotAtTime(curT) : SPEC.shots[curIdx], curT, { annotate, emptyPlate, passMode }); };
  bar.appendChild(annBtn);

  if (IS_ANIMATED) {
    const ppBtn = document.createElement('button');
    ppBtn.textContent = 'Pause';
    ppBtn.style.cssText = 'padding:6px 12px;background:#8c3a28;color:#fff;border:none;border-radius:6px;cursor:pointer;';
    ppBtn.onclick = () => { playing = !playing; ppBtn.textContent = playing ? 'Pause' : 'Play'; tStart = performance.now() - curT * 1000; };
    bar.appendChild(ppBtn);

    const recBtn = document.createElement('button');
    recBtn.textContent = 'Record WebM';
    recBtn.style.cssText = 'padding:6px 12px;background:#2a5c3c;color:#fff;border:none;border-radius:6px;cursor:pointer;';
    recBtn.onclick = () => {
      if (recorder || !view.captureStream || !window.MediaRecorder) return;
      const chunks = [], stream = view.captureStream(FPS);
      recorder = new MediaRecorder(stream, { mimeType: MediaRecorder.isTypeSupported('video/webm;codecs=vp9') ? 'video/webm;codecs=vp9' : 'video/webm' });
      recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      recorder.onstop = () => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob(chunks, { type: 'video/webm' }));
        a.download = (SPEC.id || 'director3d') + '.webm'; a.click();
        recorder = null; recBtn.textContent = 'Record WebM';
      };
      curT = 0; tStart = performance.now(); playing = true; ppBtn.textContent = 'Pause';
      recorder.start(); recBtn.textContent = 'Recording...';
    };
    bar.appendChild(recBtn);
  }

  document.body.appendChild(bar);
  view.style.cssText = 'max-height:84vh;width:auto;border:1px solid #3c2e22;border-radius:6px;';
  document.body.appendChild(view);

  if (IS_ANIMATED) {
    const loop = now => {
      if (playing) {
        curT = (now - tStart) / 1000;
        if (curT >= DURATION) {
          if (recorder) { renderFrame(shotAtTime(DURATION - 1e-3), DURATION - 1e-3, { annotate, emptyPlate, passMode }); recorder.stop(); playing = false; curT = 0; }
          else { curT = 0; tStart = now; }
        }
      }
      renderFrame(shotAtTime(curT), curT, { annotate, emptyPlate, passMode });
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  } else {
    renderFrame(SPEC.shots[0], 0, { annotate, emptyPlate, passMode });
  }
})();
