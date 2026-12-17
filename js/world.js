import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function createSkyDome(topHex, midHex, horizonHex, sunHex, isSynthSun = false) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, topHex);
  grad.addColorStop(0.38, midHex);
  grad.addColorStop(0.56, horizonHex);
  grad.addColorStop(1.0, topHex);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  // Subtle stars / sparkles in upper sky
  for (let i = 0; i < 90; i++) {
    const sx = (i * 97 + 31) % 512;
    const sy = (i * 53 + 11) % 110;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(255,255,255,0.65)' : 'rgba(186,230,253,0.45)';
    ctx.fillRect(sx, sy, i % 4 === 0 ? 2 : 1.5, i % 4 === 0 ? 2 : 1.5);
  }

  // Glowing sun / moon / synthwave disc on the horizon
  const sunGrad = ctx.createRadialGradient(256, 126, 6, 256, 126, 48);
  sunGrad.addColorStop(0, sunHex);
  sunGrad.addColorStop(0.45, sunHex);
  sunGrad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sunGrad;
  ctx.beginPath();
  ctx.arc(256, 126, 48, 0, Math.PI * 2);
  ctx.fill();

  if (isSynthSun) {
    ctx.fillStyle = midHex;
    for (let y = 118; y < 145; y += 6) {
      ctx.fillRect(210, y, 92, 2.5);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(135, 24, 16),
    new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false })
  );
  return dome;
}

function createNaturalGroundTexture(baseHex, midHex, darkHex, seamAlpha = 0.28, isSand = false) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);

  // Organic multi-tone soil / sand / stone blotches
  let seed = 1337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  for (let i = 0; i < 65; i++) {
    ctx.fillStyle = i % 2 === 0 ? midHex : darkHex;
    ctx.globalAlpha = 0.14 + rand() * 0.14;
    ctx.beginPath();
    ctx.ellipse(rand() * 256, rand() * 256, 10 + rand() * 26, 6 + rand() * 18, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  if (isSand) {
    // Wind-swept sand ripples
    ctx.strokeStyle = 'rgba(255, 232, 179, 0.16)';
    ctx.lineWidth = 2;
    for (let y = 12; y < 256; y += 26) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(85, y - 6, 170, y + 6, 256, y);
      ctx.stroke();
    }
  } else {
    // Natural stone / concrete paver joints
    ctx.strokeStyle = `rgba(0, 0, 0, ${seamAlpha})`;
    ctx.lineWidth = 3;
    ctx.strokeRect(1.5, 1.5, 253, 253);
    ctx.beginPath();
    ctx.moveTo(128, 0); ctx.lineTo(128, 256);
    ctx.moveTo(0, 128); ctx.lineTo(256, 128);
    ctx.stroke();
  }

  // Fine natural pebbles & grit
  for (let i = 0; i < 520; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.22)';
    ctx.fillRect(x, y, 2 + (i % 3), 2 + (i % 2));
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 16);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createNaturalPathTexture(roadBaseHex, edgeHex, centerLineHex) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = roadBaseHex;
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 360; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.18)';
    ctx.fillRect((i * 53) % 256, (i * 97) % 256, 3, 3);
  }

  // Natural stone / curb borders
  ctx.fillStyle = edgeHex;
  ctx.fillRect(0, 0, 14, 256);
  ctx.fillRect(242, 0, 14, 256);

  if (centerLineHex) {
    ctx.fillStyle = centerLineHex;
    ctx.fillRect(125, 22, 6, 82);
    ctx.fillRect(125, 150, 6, 82);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 8);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createWallTexture(wallHex, accentHex, secondaryHex, tertiaryHex) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  const base = new THREE.Color(wallHex);
  const accent = new THREE.Color(accentHex);
  const sec = new THREE.Color(secondaryHex);
  const tert = new THREE.Color(tertiaryHex);
  ctx.fillStyle = `#${base.getHexString()}`;
  ctx.fillRect(0, 0, 256, 256);

  // Deep masonry / armor panel seams
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.lineWidth = 4;
  for (let y = 0; y < 256; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }
  for (let x = 0; x < 256; x += 128) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 256);
    ctx.stroke();
  }

  // Rich multi-color architectural windows & trims
  const windows = [
    [18, 16, accent],
    [146, 16, sec],
    [18, 80, tert],
    [146, 80, accent],
    [18, 144, sec],
    [146, 144, tert]
  ];
  windows.forEach(([x, y, col]) => {
    ctx.fillStyle = 'rgba(7, 10, 22, 0.78)';
    ctx.fillRect(x, y, 92, 32);
    ctx.fillStyle = `rgba(${Math.round(col.r * 255)}, ${Math.round(col.g * 255)}, ${Math.round(col.b * 255)}, 0.9)`;
    ctx.fillRect(x + 4, y + 6, 84, 20);
  });

  ctx.fillStyle = `rgba(${Math.round(sec.r * 255)}, ${Math.round(sec.g * 255)}, ${Math.round(sec.b * 255)}, 0.75)`;
  ctx.fillRect(0, 222, 256, 12);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function disposeSceneResources(scene) {
  scene.traverse(obj => {
    if (obj.geometry && !obj.geometry.userData?.sharedResource && typeof obj.geometry.dispose === 'function') {
      obj.geometry.dispose();
    }
    const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
    mats.forEach(mat => {
      if (mat.userData?.sharedResource) return;
      if (mat.map && !mat.map.userData?.sharedResource && typeof mat.map.dispose === 'function') mat.map.dispose();
      if (typeof mat.dispose === 'function') mat.dispose();
    });
  });
  while (scene.children.length > 0) {
    scene.remove(scene.children[0]);
  }
}

export function buildArena(scene, mapType) {
  disposeSceneResources(scene);

  const colliders = [];
  const wallMeshes = [];
  const themes = {
    docks: {
      skyTop: '#040a24',
      skyMid: '#1d4ed8',
      skyHorizon: '#f97316',
      skySun: '#fde047',
      synthSun: false,
      fog: 0x172554,
      groundBase: '#334155',
      groundMid: '#475569',
      groundDark: '#1e293b',
      isSand: false,
      roadBase: '#27303f',
      roadEdge: '#64748b',
      roadCenter: 'rgba(250, 204, 21, 0.55)',
      wall: 0x1e3a8a,
      neon: 0x00f5ff,
      accent2: 0xff5e00,
      accent3: 0xd946ef
    },
    desert: {
      skyTop: '#17155c',
      skyMid: '#dc2626',
      skyHorizon: '#fbbf24',
      skySun: '#fef08a',
      synthSun: false,
      fog: 0x9a3412,
      groundBase: '#c68440',
      groundMid: '#d99b52',
      groundDark: '#8c5320',
      isSand: true,
      roadBase: '#8c5a2b',
      roadEdge: '#6e4219',
      roadCenter: null,
      wall: 0x9a3412,
      neon: 0x06d6a0,
      accent2: 0xfacc15,
      accent3: 0xf43f5e
    },
    neon: {
      skyTop: '#050112',
      skyMid: '#4c1d95',
      skyHorizon: '#ff007f',
      skySun: '#fde047',
      synthSun: true,
      fog: 0x240747,
      groundBase: '#1f2430',
      groundMid: '#2d3342',
      groundDark: '#13161f',
      isSand: false,
      roadBase: '#171b24',
      roadEdge: '#3f4758',
      roadCenter: 'rgba(226, 232, 240, 0.28)',
      wall: 0x3b0764,
      neon: 0xff007f,
      accent2: 0x00f5ff,
      accent3: 0xa3e635
    }
  };

  const t = themes[mapType] || themes.docks;
  scene.background = new THREE.Color(t.fog);
  scene.fog = new THREE.FogExp2(t.fog, 0.0038);

  scene.add(createSkyDome(t.skyTop, t.skyMid, t.skyHorizon, t.skySun, t.synthSun));

  // Rich warm/vivid lighting
  scene.add(new THREE.HemisphereLight(0xffffff, 0x3b2f2f, 1.4));
  scene.add(new THREE.AmbientLight(0xffffff, 0.55));
  const sun = new THREE.DirectionalLight(mapType === 'desert' ? 0xffe4b5 : 0xffffff, 1.6);
  sun.position.set(30, 50, 25);
  scene.add(sun);

  // Natural Battleground Floor & Paths
  const floorTex = createNaturalGroundTexture(t.groundBase, t.groundMid, t.groundDark, 0.26, t.isSand);
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(110, 110),
    new THREE.MeshLambertMaterial({ map: floorTex })
  );
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);

  const roadTex = createNaturalPathTexture(t.roadBase, t.roadEdge, t.roadCenter);
  const roadMat = new THREE.MeshLambertMaterial({ map: roadTex });
  const road1 = new THREE.Mesh(new THREE.PlaneGeometry(12, 100), roadMat);
  road1.rotation.x = -Math.PI / 2;
  road1.position.y = 0.02;
  const road2 = new THREE.Mesh(new THREE.PlaneGeometry(100, 12), roadMat);
  road2.rotation.x = -Math.PI / 2;
  road2.rotation.z = Math.PI / 2;
  road2.position.y = 0.02;
  scene.add(road1, road2);

  const wallTex = createWallTexture(t.wall, t.neon, t.accent2, t.accent3);
  const wallMat = new THREE.MeshLambertMaterial({ map: wallTex });
  const neonTrimMat = new THREE.MeshBasicMaterial({ color: t.neon });
  const altTrimMat = new THREE.MeshBasicMaterial({ color: t.accent2 });
  const triTrimMat = new THREE.MeshBasicMaterial({ color: t.accent3 });
  const lampPoleMat = new THREE.MeshLambertMaterial({ color: 0x334155 });
  const woodMat = new THREE.MeshLambertMaterial({ color: 0x6b3e1e });
  const rockMat = new THREE.MeshLambertMaterial({ color: mapType === 'desert' ? 0xa1622e : 0x475569 });
  const leafGreenMat = new THREE.MeshLambertMaterial({ color: 0x15803d });
  const leafBrightMat = new THREE.MeshLambertMaterial({ color: mapType === 'neon' ? 0xe11d48 : 0x22c55e });

  const neonTrimGeos = [];
  const altTrimGeos = [];
  const triTrimGeos = [];
  const lampPoleGeos = [];
  const neonBulbGeos = [];
  const altBulbGeos = [];
  const treeTrunkGeos = [];
  const leafGeos = [];
  const leafBrightGeos = [];

  function registerSolid(mesh) {
    scene.add(mesh);
    mesh.updateMatrixWorld(true);
    colliders.push(new THREE.Box3().setFromObject(mesh));
    wallMeshes.push(mesh);
  }

  function addBuilding(x, z, w, h, d, isTower = false, useAltColor = false, matOverride = null) {
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), matOverride || wallMat);
    body.position.set(x, h / 2, z);
    registerSolid(body);

    const trimGeo = new THREE.BoxGeometry(w + 0.16, 0.28, d + 0.16);
    trimGeo.translate(x, isTower ? h - 1 : h, z);
    (useAltColor ? altTrimGeos : neonTrimGeos).push(trimGeo);

    if (isTower) {
      const midGeo = new THREE.BoxGeometry(w + 0.14, 0.22, d + 0.14);
      midGeo.translate(x, h * 0.5, z);
      (useAltColor ? neonTrimGeos : altTrimGeos).push(midGeo);
    }
  }

  function addCrate(x, z, w, h, d, mat, yOffset = 0, trimGeoList = null) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, yOffset + h / 2, z);
    registerSolid(mesh);
    if (trimGeoList) {
      const band = new THREE.BoxGeometry(w + 0.08, 0.16, d + 0.08);
      band.translate(x, yOffset + h * 0.85, z);
      trimGeoList.push(band);
    }
  }

  function addBarrel(x, z, mat) {
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.65, 1.5, 10), mat);
    barrel.position.set(x, 0.75, z);
    registerSolid(barrel);
  }

  function addStreetLamp(x, z, idx) {
    const poleGeo = new THREE.CylinderGeometry(0.1, 0.12, 5, 8);
    poleGeo.translate(x, 2.5, z);
    lampPoleGeos.push(poleGeo);

    const bulbGeo = new THREE.SphereGeometry(0.32, 8, 6);
    bulbGeo.translate(x, 5.15, z);
    (idx % 2 === 0 ? neonBulbGeos : altBulbGeos).push(bulbGeo);
  }

  function addTree(x, z, scale = 1, isPalm = false, useBrightLeaf = false) {
    const h = (isPalm ? 4.8 : 3.4) * scale;
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22 * scale, 0.36 * scale, h, 7),
      woodMat
    );
    trunk.position.set(x, h / 2, z);
    registerSolid(trunk);

    const targetLeaves = useBrightLeaf ? leafBrightGeos : leafGeos;
    if (isPalm) {
      for (let i = 0; i < 5; i++) {
        const ang = (i / 5) * Math.PI * 2;
        const frond = new THREE.ConeGeometry(0.85 * scale, 2.3 * scale, 5);
        frond.rotateZ(Math.PI * 0.42);
        frond.rotateY(ang);
        frond.translate(x + Math.cos(ang) * 0.9 * scale, h + 0.15 * scale, z + Math.sin(ang) * 0.9 * scale);
        targetLeaves.push(frond);
      }
    } else {
      const c1 = new THREE.DodecahedronGeometry(1.45 * scale, 0);
      c1.translate(x, h + 0.6 * scale, z);
      targetLeaves.push(c1);
      const c2 = new THREE.DodecahedronGeometry(1.05 * scale, 0);
      c2.translate(x + 0.65 * scale, h + 0.15 * scale, z - 0.4 * scale);
      (useBrightLeaf ? leafGeos : leafBrightGeos).push(c2);
    }
  }

  function addBoulder(x, z, scale = 1) {
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(1.15 * scale, 0), rockMat);
    rock.scale.set(1.2, 0.85, 1.1);
    rock.position.set(x, 0.72 * scale, z);
    registerSolid(rock);
  }

  // Outer Perimeter Walls (shared arena bounds)
  addBuilding(0, -52, 106, 8, 2, false, false);
  addBuilding(0, 52, 106, 8, 2, false, true);
  addBuilding(-52, 0, 2, 8, 106, false, false);
  addBuilding(52, 0, 2, 8, 106, false, true);

    if (mapType === 'desert') {
    // DESERT OUTPOST: Deep terracotta sandstone, turquoise/gold/crimson fort trims, barrels & crates
    const sandMat = new THREE.MeshLambertMaterial({ color: 0xd97706 });
    const adobeMat = new THREE.MeshLambertMaterial({ color: 0x9a3412 });
    const barrelMat = new THREE.MeshLambertMaterial({ color: 0xe11d48 });
    const crateMat = new THREE.MeshLambertMaterial({ color: 0x0f766e });

    // 4 stepped sandstone corner bastions
    [[-27, -25, false], [27, -25, true], [-27, 20, true], [27, 20, false]].forEach(([x, z, alt]) => {
      addBuilding(x, z, 11, 5.5, 11, false, alt, sandMat);
      addCrate(x, z, 6.2, 5.5, 6.2, adobeMat, 5.5, alt ? triTrimGeos : neonTrimGeos);
    });

    // Side desert watchtowers
    addBuilding(-38, -2, 7, 13, 7, true, false, adobeMat);
    addBuilding(38, -2, 7, 13, 7, true, true, adobeMat);

    // Mid-courtyard low adobe cover walls (wide horizontal tactical cover)
    addCrate(-14, -8, 8, 2.3, 2.4, adobeMat, 0, altTrimGeos);
    addCrate(14, -8, 8, 2.3, 2.4, adobeMat, 0, neonTrimGeos);
    addCrate(-14, 11, 7, 2.2, 2.4, sandMat, 0, triTrimGeos);
    addCrate(14, 11, 7, 2.2, 2.4, sandMat, 0, altTrimGeos);
    addCrate(0, -18, 10, 2.6, 2.5, adobeMat, 0, triTrimGeos);

    // Colorful supply crates & crimson fuel barrels
    addCrate(-7, 2, 2.2, 1.8, 2.2, crateMat, 0, altTrimGeos);
    addCrate(7, 2, 2.2, 1.8, 2.2, crateMat, 0, neonTrimGeos);
    addBarrel(-9.5, 2.2, barrelMat);
    addBarrel(9.5, 2.2, barrelMat);
    addBarrel(-19, -16, barrelMat);
    addBarrel(19, -16, barrelMat);

    [[-8, -24], [8, -24], [-8, 18], [8, 18], [-22, -2], [22, -2]].forEach(([x, z], idx) =>
      addStreetLamp(x, z, idx)
    );

    // Natural Desert Oasis Palms & Sandstone Boulders along flanks
    [[-39, -22, 1.1], [39, -22, 1.15], [-39, 26, 1.05], [39, 26, 1.1], [-16, -38, 1.0], [16, -38, 1.05]].forEach(([x, z, s], i) =>
      addTree(x, z, s, true, i % 2 === 1)
    );
    [[-33, -12, 1.1], [33, 12, 1.2], [-20, 34, 1.0], [20, 34, 1.1]].forEach(([x, z, s]) =>
      addBoulder(x, z, s)
    );
  } else if (mapType === 'neon') {
    // NEON ARENA: Deep obsidian + hot magenta, electric cyan & laser-lime cyber combat stadium
    const coreMat = new THREE.MeshLambertMaterial({ color: 0x1e0948 });
    const bunkerMat = new THREE.MeshLambertMaterial({ color: 0x3b0764 });
    const limeMat = new THREE.MeshLambertMaterial({ color: 0x065f46 });

    // Central Cyber Power Core with glowing ring halo
    addBuilding(0, 0, 5.5, 6.5, 5.5, true, false, coreMat);
    const haloGeo = new THREE.TorusGeometry(4.2, 0.18, 8, 28);
    haloGeo.rotateX(Math.PI / 2);
    haloGeo.translate(0, 7.6, 0);
    triTrimGeos.push(haloGeo);

    // 4 Corner Neon Pylons
    [[-30, -30, false], [30, -30, true], [-30, 28, true], [30, 28, false]].forEach(([x, z, alt]) => {
      addBuilding(x, z, 7.5, 16, 7.5, true, alt);
    });

    // 4 Mid-Ring Cyber Bunkers
    [[-15, -14, true], [15, -14, false], [-15, 14, false], [15, 14, true]].forEach(([x, z, alt]) => {
      addCrate(x, z, 6.5, 3.0, 3.2, bunkerMat, 0, alt ? altTrimGeos : neonTrimGeos);
    });

    // Flank Barrier Shields & North/South Chokepoint Cover
    addCrate(-26, 0, 3.2, 3.4, 10, limeMat, 0, triTrimGeos);
    addCrate(26, 0, 3.2, 3.4, 10, limeMat, 0, triTrimGeos);
    addCrate(0, -21, 9, 2.5, 2.4, coreMat, 0, altTrimGeos);
    addCrate(0, 14, 7.5, 2.2, 2.2, coreMat, 0, neonTrimGeos);

    [[-9, -9], [9, -9], [-9, 9], [9, 9], [-20, 0], [20, 0]].forEach(([x, z], idx) =>
      addStreetLamp(x, z, idx)
    );

    // Natural Twilight Park Trees (cherry blossom + emerald) & Stone Boulders
    [[-40, -18, 1.15], [40, -18, 1.1], [-40, 18, 1.1], [40, 18, 1.15], [-18, -38, 1.0], [18, -38, 1.0]].forEach(([x, z, s], i) =>
      addTree(x, z, s, false, i % 2 === 0)
    );
    [[-34, 8, 1.0], [34, -8, 1.1]].forEach(([x, z, s]) => addBoulder(x, z, s));
  } else {
    // CYBER DOCKS: Vivid multi-color stacked shipping containers, violet/emerald/orange lanes
    const containerTeal = new THREE.MeshLambertMaterial({ color: 0x0891b2 });
    const containerOrange = new THREE.MeshLambertMaterial({ color: 0xea580c });
    const containerViolet = new THREE.MeshLambertMaterial({ color: 0x7c3aed });
    const containerEmerald = new THREE.MeshLambertMaterial({ color: 0x059669 });
    const containerCrimson = new THREE.MeshLambertMaterial({ color: 0xdc2626 });

    // Harbor Towers
    addBuilding(-30, -28, 9, 15, 9, true, false);
    addBuilding(30, -28, 9, 15, 9, true, true);
    addBuilding(-32, 22, 8, 12, 8, true, true);
    addBuilding(32, 22, 8, 12, 8, true, false);

    // Vivid Multi-Color Shipping Container Lanes
    addCrate(-18, -14, 3.4, 3.2, 10, containerTeal, 0, neonTrimGeos);
    addCrate(-18, -14, 3.2, 3.0, 9.2, containerOrange, 3.2, altTrimGeos);
    addCrate(18, -14, 3.4, 3.2, 10, containerViolet, 0, triTrimGeos);
    addCrate(18, -14, 3.2, 3.0, 9.2, containerEmerald, 3.2, neonTrimGeos);

    addCrate(-18, 12, 3.4, 3.2, 9.5, containerCrimson, 0, altTrimGeos);
    addCrate(18, 12, 3.4, 3.2, 9.5, containerViolet, 0, triTrimGeos);
    addCrate(0, -22, 11, 3.2, 3.4, containerEmerald, 0, neonTrimGeos);

    // Mid-deck cargo crates for quick cover
    addCrate(-9, -4, 2.8, 2.2, 2.8, containerOrange, 0, altTrimGeos);
    addCrate(9, -4, 2.8, 2.2, 2.8, containerCrimson, 0, neonTrimGeos);
    addCrate(-10, 12, 2.6, 2.0, 2.6, containerTeal, 0, triTrimGeos);
    addCrate(10, 12, 2.6, 2.0, 2.6, containerViolet, 0, altTrimGeos);

    [[-7, -18], [7, -18], [-7, 18], [7, 18], [-25, 0], [25, 0]].forEach(([x, z], idx) =>
      addStreetLamp(x, z, idx)
    );

    // Natural Coastal Trees & Harbor Boulders along edges
    [[-40, -10, 1.15], [40, -10, 1.15], [-40, 12, 1.05], [40, 12, 1.1], [-16, 36, 1.0], [16, 36, 1.0]].forEach(([x, z, s], i) =>
      addTree(x, z, s, false, i % 2 === 1)
    );
    [[-34, -2, 1.1], [34, 2, 1.1]].forEach(([x, z, s]) => addBoulder(x, z, s));
  }

  // Merge static trims, poles, bulbs, and natural foliage into batched meshes
  const addMerged = (list, mat) => {
    if (!list.length) return;
    const merged = mergeGeometries(list, false);
    list.forEach(g => g.dispose());
    scene.add(new THREE.Mesh(merged, mat));
  };
  addMerged(neonTrimGeos, neonTrimMat);
  addMerged(altTrimGeos, altTrimMat);
  addMerged(triTrimGeos, triTrimMat);
  addMerged(lampPoleGeos, lampPoleMat);
  addMerged(neonBulbGeos, neonTrimMat);
  addMerged(altBulbGeos, altTrimMat);
  addMerged(treeTrunkGeos, woodMat);
  addMerged(leafGeos, leafGreenMat);
  addMerged(leafBrightGeos, leafBrightMat);

  return { colliders, wallMeshes };
}
