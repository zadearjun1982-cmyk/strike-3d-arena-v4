import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const glbCache = new Map();
const sharedLoader = new GLTFLoader();
sharedLoader.setMeshoptDecoder(MeshoptDecoder);

/**
 * Strips broken/truncated embedded image references from a GLB ArrayBuffer in memory
 * (without modifying files on disk) so GLTFLoader never emits texture decode errors.
 */
function sanitizeTruncatedGlb(buffer) {
  if (buffer.byteLength < 20) return buffer;
  const view = new DataView(buffer);
  const magic = view.getUint32(0, true);
  if (magic !== 0x46546c67) return buffer; // Not 'glTF'

  const jsonLen = view.getUint32(12, true);
  const jsonType = view.getUint32(16, true);
  if (jsonType !== 0x4e4f534a || 20 + jsonLen > buffer.byteLength) return buffer;

  const decoder = new TextDecoder();
  const gltf = JSON.parse(decoder.decode(new Uint8Array(buffer, 20, jsonLen)));
  const binStart = 20 + jsonLen + 8;

  const bvs = gltf.bufferViews || [];
  const hasTruncatedImage = (gltf.images || []).some(img => {
    if (img.bufferView === undefined) return false;
    const bv = bvs[img.bufferView];
    if (!bv) return true;
    const end = binStart + (bv.byteOffset || 0) + bv.byteLength;
    return end > buffer.byteLength;
  });

  if (!hasTruncatedImage) return buffer;

  // Remove truncated image/texture bindings while keeping all geometry and materials intact
  delete gltf.images;
  delete gltf.textures;
  (gltf.materials || []).forEach(mat => {
    if (mat.pbrMetallicRoughness) {
      delete mat.pbrMetallicRoughness.baseColorTexture;
      delete mat.pbrMetallicRoughness.metallicRoughnessTexture;
    }
    delete mat.normalTexture;
    delete mat.occlusionTexture;
    delete mat.emissiveTexture;
  });

  const encoder = new TextEncoder();
  const rawJsonBytes = encoder.encode(JSON.stringify(gltf));
  const paddedJsonLen = Math.ceil(rawJsonBytes.length / 4) * 4;
  const binChunkOffset = 20 + jsonLen;
  const binRestLen = buffer.byteLength - binChunkOffset;

  const out = new ArrayBuffer(20 + paddedJsonLen + binRestLen);
  const outView = new DataView(out);
  const outBytes = new Uint8Array(out);

  outView.setUint32(0, 0x46546c67, true);
  outView.setUint32(4, 2, true);
  outView.setUint32(8, out.byteLength, true);
  outView.setUint32(12, paddedJsonLen, true);
  outView.setUint32(16, 0x4e4f534a, true);
  outBytes.set(rawJsonBytes, 20);
  for (let i = rawJsonBytes.length; i < paddedJsonLen; i++) {
    outBytes[20 + i] = 0x20; // JSON chunk space padding
  }
  outBytes.set(new Uint8Array(buffer, binChunkOffset), 20 + paddedJsonLen);

  return out;
}

const UNUSED_BONE_TRACK_RE = /Thumb|Index|Middle|Ring|Pinky|Toe/i;

function stripUnusedBoneTracks(animations) {
  if (!animations) return;
  for (const clip of animations) {
    if (clip && Array.isArray(clip.tracks)) {
      clip.tracks = clip.tracks.filter(track => !UNUSED_BONE_TRACK_RE.test(track.name));
    }
  }
}

/**
 * Loads and caches a GLB once, returning a cloned scene + animations on each call.
 */
export async function loadGlbClone(path) {
  if (!glbCache.has(path)) {
    const promise = (async () => {
      const resp = await fetch(path);
      if (!resp.ok) throw new Error(`HTTP ${resp.status} loading ${path}`);
      const rawBuffer = await resp.arrayBuffer();
      const safeBuffer = sanitizeTruncatedGlb(rawBuffer);
      const gltf = await new Promise((resolve, reject) => {
        sharedLoader.parse(safeBuffer, '', resolve, reject);
      });
      stripUnusedBoneTracks(gltf.animations);
      return gltf;
    })();
    glbCache.set(path, promise);
  }

  const gltf = await glbCache.get(path);
  return {
    scene: cloneSkinned(gltf.scene),
    animations: gltf.animations || []
  };
}

/**
 * Normalizes a loaded character GLB so it stands upright with feet at y = 0,
 * centered in X/Z, scaled uniformly to `targetHeight`, and rotated by `facingYaw`.
 */
export function normalizeCharacterModel(model, targetHeight, facingYaw = 0) {
  model.rotation.set(0, facingYaw, 0);
  model.position.set(0, 0, 0);
  model.scale.set(1, 1, 1);
  model.updateMatrixWorld(true);

  const rawBox = new THREE.Box3().setFromObject(model);
  const rawSize = rawBox.getSize(new THREE.Vector3());
  if (rawSize.y > 0.001) {
    const uniformScale = targetHeight / rawSize.y;
    model.scale.setScalar(uniformScale);
    model.updateMatrixWorld(true);
  }

  const scaledBox = new THREE.Box3().setFromObject(model);
  const center = scaledBox.getCenter(new THREE.Vector3());
  model.position.x -= center.x;
  model.position.z -= center.z;
  model.position.y -= scaledBox.min.y;
  model.updateMatrixWorld(true);

  return scaledBox;
}

/**
 * Normalizes a weapon GLB so its barrel/blade points forward along -Z,
 * scaled to `targetLength` along Z, with grip positioned near origin.
 * `rotation` may be a Y-axis angle (number) or `[rx, ry, rz]` Euler angles.
 * Returns the local Z coordinate of the muzzle/tip (most negative Z).
 */
export function normalizeWeaponModel(model, targetLength, rotation = -Math.PI / 2, gripOffsetRatio = 0.22) {
  if (Array.isArray(rotation)) {
    model.rotation.set(rotation[0] || 0, rotation[1] || 0, rotation[2] || 0);
  } else {
    model.rotation.set(0, rotation, 0);
  }
  model.position.set(0, 0, 0);
  model.scale.set(1, 1, 1);
  model.updateMatrixWorld(true);

  const rawBox = new THREE.Box3().setFromObject(model);
  const rawSize = rawBox.getSize(new THREE.Vector3());
  const lengthAxis = Math.max(rawSize.z, 0.001);
  const uniformScale = targetLength / lengthAxis;
  model.scale.setScalar(uniformScale);
  model.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(model);
  const center = scaledBox.getCenter(new THREE.Vector3());
  model.position.x -= center.x;
  model.position.y -= center.y;
  model.position.z -= scaledBox.max.z - targetLength * gripOffsetRatio;
  model.updateMatrixWorld(true);

  const finalBox = new THREE.Box3().setFromObject(model);
  return { muzzleZ: finalBox.min.z };
}

/**
 * Centers and scales any 3D object uniformly so its bounding sphere/box
 * fits cleanly inside `targetSpan` around (0, 0, 0) for UI previews.
 */
export function fitObjectForPreview(obj, targetSpan = 1.9) {
  obj.position.set(0, 0, 0);
  obj.scale.set(1, 1, 1);
  obj.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(obj);
  const size = box.getSize(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z, 0.001);
  const scale = targetSpan / maxDim;
  obj.scale.setScalar(scale);
  obj.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(obj);
  const center = scaledBox.getCenter(new THREE.Vector3());
  obj.position.sub(center);
  obj.updateMatrixWorld(true);
}

/**
 * Enhances weapon GLB materials so metallic dark guns remain clearly visible
 * against dark armor and night/cyber arenas without an environment map.
 */
export function styleWeaponMaterial(model, tint = 0xe2e8f0) {
  model.traverse(child => {
    if (child.isMesh && child.material) {
      child.material = child.material.clone();
      child.material.metalness = 0.35;
      child.material.roughness = 0.38;
      child.material.color.lerp(new THREE.Color(tint), 0.28);
      child.material.emissive = new THREE.Color(0x334155);
      child.material.emissiveIntensity = 0.36;
    }
  });
}

function tagShared(obj) {
  obj.userData.sharedResource = true;
  return obj;
}

// Reusable scratch math objects to eliminate per-frame GC allocations in IK
const _vRoot = new THREE.Vector3();
const _vMid = new THREE.Vector3();
const _vEnd = new THREE.Vector3();
const _vToTarget = new THREE.Vector3();
const _vForward = new THREE.Vector3();
const _vToHint = new THREE.Vector3();
const _vProj = new THREE.Vector3();
const _vBend = new THREE.Vector3();
const _vElbowWorld = new THREE.Vector3();
const _vBonePos = new THREE.Vector3();
const _vChildPos = new THREE.Vector3();
const _vCurDir = new THREE.Vector3();
const _vDesDir = new THREE.Vector3();
const _vRH = new THREE.Vector3();
const _vLH = new THREE.Vector3();
const _vRE = new THREE.Vector3();
const _vLE = new THREE.Vector3();
const _vAim = new THREE.Vector3();
const _vUp = new THREE.Vector3(0, 1, 0);
const _qDelta = new THREE.Quaternion();
const _qBoneWorld = new THREE.Quaternion();
const _qParentWorld = new THREE.Quaternion();
const _mAim = new THREE.Matrix4();

function aimBoneDelta(bone, childBone, targetWorldPos) {
  bone.getWorldPosition(_vBonePos);
  childBone.getWorldPosition(_vChildPos);

  _vCurDir.subVectors(_vChildPos, _vBonePos);
  _vDesDir.subVectors(targetWorldPos, _vBonePos);
  if (_vCurDir.lengthSq() < 1e-8 || _vDesDir.lengthSq() < 1e-8) return;

  _vCurDir.normalize();
  _vDesDir.normalize();

  _qDelta.setFromUnitVectors(_vCurDir, _vDesDir);
  bone.getWorldQuaternion(_qBoneWorld);
  if (bone.parent) {
    bone.parent.getWorldQuaternion(_qParentWorld);
  } else {
    _qParentWorld.identity();
  }

  _qDelta.multiply(_qBoneWorld);
  bone.quaternion.copy(_qParentWorld.invert().multiply(_qDelta));
  bone.updateMatrixWorld(true);
}

/**
 * Solves 2-bone analytical IK in world space so `handBone` reaches `handTargetWorld`
 * with elbow bending toward `elbowHintWorld`.
 */
export function solveTwoBoneArmIK(armBone, foreArmBone, handBone, handTargetWorld, elbowHintWorld) {
  if (!armBone || !foreArmBone || !handBone) return;

  armBone.getWorldPosition(_vRoot);
  foreArmBone.getWorldPosition(_vMid);
  handBone.getWorldPosition(_vEnd);

  const upperLen = Math.max(0.05, _vRoot.distanceTo(_vMid));
  const lowerLen = Math.max(0.05, _vMid.distanceTo(_vEnd));

  _vToTarget.subVectors(handTargetWorld, _vRoot);
  const rawDist = _vToTarget.length();
  const maxReach = (upperLen + lowerLen) * 0.995;
  const minReach = Math.abs(upperLen - lowerLen) + 0.02;
  const dist = Math.max(minReach, Math.min(maxReach, rawDist));

  if (rawDist > 1e-5) {
    _vForward.copy(_vToTarget).divideScalar(rawDist);
  } else {
    _vForward.set(0, 0, -1);
  }

  // Build bend plane normal using elbowHintWorld
  _vToHint.subVectors(elbowHintWorld, _vRoot);
  _vProj.copy(_vToHint).addScaledVector(_vForward, -_vToHint.dot(_vForward));
  if (_vProj.lengthSq() > 1e-6) {
    _vBend.copy(_vProj).normalize();
  } else {
    _vBend.set(0, -1, 0);
  }

  // Law of cosines for shoulder angle
  const cosAngle = Math.max(
    -1,
    Math.min(1, (upperLen * upperLen + dist * dist - lowerLen * lowerLen) / (2 * upperLen * dist))
  );
  const sinAngle = Math.sqrt(Math.max(0, 1 - cosAngle * cosAngle));

  _vElbowWorld
    .copy(_vRoot)
    .addScaledVector(_vForward, upperLen * cosAngle)
    .addScaledVector(_vBend, upperLen * sinAngle);

  aimBoneDelta(armBone, foreArmBone, _vElbowWorld);
  aimBoneDelta(foreArmBone, handBone, handTargetWorld);
}

/**
 * Collects sanitized Mixamo bones (`mixamorig:RightArm` -> `RightArm`) from a model tree.
 */
export function findMixamoBones(model) {
  const bones = {};
  model.traverse(child => {
    if (child.isBone || (child.name && child.name.includes('mixamorig'))) {
      const cleanName = child.name.replace(/^mixamorig:?/, '');
      bones[cleanName] = child;
    }
  });
  return bones;
}

const camoTextureCache = new Map();

function getCamoTexture(palette) {
  const key = palette.join(',');
  if (camoTextureCache.has(key)) return camoTextureCache.get(key);

  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = palette[0];
  ctx.fillRect(0, 0, 128, 128);

  // Deterministic tactical camo blotches
  let seed = 42;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  for (let i = 0; i < 42; i++) {
    ctx.fillStyle = palette[1 + (i % (palette.length - 1))];
    ctx.beginPath();
    const x = rand() * 128;
    const y = rand() * 128;
    const rx = 10 + rand() * 22;
    const ry = 8 + rand() * 16;
    ctx.ellipse(x, y, rx, ry, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = tagShared(new THREE.CanvasTexture(c));
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  camoTextureCache.set(key, tex);
  return tex;
}

const SOLDIER_GEOS = {
  pelvis: tagShared(new THREE.CylinderGeometry(0.142, 0.132, 0.14, 12)),
  belt: tagShared(new THREE.CylinderGeometry(0.15, 0.15, 0.045, 14)),
  buckle: tagShared(new THREE.BoxGeometry(0.06, 0.045, 0.03)),
  waist: tagShared(new THREE.CylinderGeometry(0.128, 0.136, 0.17, 12)),
  midTorso: tagShared(new THREE.CylinderGeometry(0.145, 0.13, 0.15, 12)),
  chest: tagShared(new THREE.BoxGeometry(0.28, 0.24, 0.18)),
  vest: tagShared(new THREE.BoxGeometry(0.27, 0.22, 0.205)),
  mag: tagShared(new THREE.BoxGeometry(0.058, 0.085, 0.04)),
  chestPatch: tagShared(new THREE.BoxGeometry(0.075, 0.032, 0.012)),
  pack: tagShared(new THREE.BoxGeometry(0.20, 0.24, 0.10)),
  antenna: tagShared(new THREE.CylinderGeometry(0.006, 0.008, 0.26, 6)),
  neck: tagShared(new THREE.CylinderGeometry(0.048, 0.056, 0.11, 10)),
  collar: tagShared(new THREE.CylinderGeometry(0.075, 0.085, 0.04, 12)),
  skull: tagShared(new THREE.SphereGeometry(0.098, 14, 12)),
  nose: tagShared(new THREE.BoxGeometry(0.022, 0.032, 0.028)),
  hair: tagShared(new THREE.SphereGeometry(0.097, 12, 10)),
  goggles: tagShared(new THREE.BoxGeometry(0.135, 0.036, 0.035)),
  bandana: tagShared(new THREE.CylinderGeometry(0.088, 0.078, 0.075, 12)),
  helmet: tagShared(new THREE.SphereGeometry(0.115, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56)),
  brim: tagShared(new THREE.CylinderGeometry(0.116, 0.118, 0.022, 14)),
  band: tagShared(new THREE.CylinderGeometry(0.119, 0.119, 0.016, 14, 1, true)),
  ear: tagShared(new THREE.CylinderGeometry(0.026, 0.026, 0.025, 10)),
  sleeveL: tagShared(new THREE.CylinderGeometry(0.048, 0.06, 0.225, 10)),
  sleeveR: tagShared(new THREE.CylinderGeometry(0.048, 0.06, 0.219, 10)),
  armPatch: tagShared(new THREE.BoxGeometry(0.018, 0.045, 0.04)),
  cuff: tagShared(new THREE.CylinderGeometry(0.05, 0.052, 0.045, 10)),
  forearm: tagShared(new THREE.CylinderGeometry(0.035, 0.045, 0.231, 10)),
  watch: tagShared(new THREE.CylinderGeometry(0.04, 0.04, 0.025, 10)),
  glove: tagShared(new THREE.BoxGeometry(0.055, 0.095, 0.072)),
  thigh: tagShared(new THREE.CylinderGeometry(0.062, 0.082, 0.346, 10)),
  pocket: tagShared(new THREE.BoxGeometry(0.04, 0.11, 0.085)),
  shin: tagShared(new THREE.CylinderGeometry(0.046, 0.062, 0.400, 10)),
  kneepad: tagShared(new THREE.BoxGeometry(0.075, 0.085, 0.045)),
  ankle: tagShared(new THREE.CylinderGeometry(0.05, 0.052, 0.07, 10)),
  boot: tagShared(new THREE.BoxGeometry(0.088, 0.165, 0.085))
};

const SHARED_SOLDIER_BASE_MATS = {
  glove: tagShared(new THREE.MeshStandardMaterial({ color: 0x1c2026, roughness: 0.8, metalness: 0.1 })),
  hair: tagShared(new THREE.MeshStandardMaterial({ color: 0x231b16, roughness: 0.9, metalness: 0.02 })),
  visor: tagShared(new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.2, metalness: 0.65 }))
};

const ARMY_STYLES = {
  hero_blue: {
    camo: ['#4b5336', '#2f3822', '#6b6e49', '#25261c'],
    vest: 0x262b24,
    helmet: 0x363d2d,
    trim: 0x38bdf8,
    boots: 0x3e2f23,
    skin: 0xd49e72,
    mask: false
  },
  hero_red: {
    camo: ['#a68a64', '#7f6241', '#c2a87e', '#4f3f2c'],
    vest: 0x3b3026,
    helmet: 0x8b7355,
    trim: 0xd97706,
    boots: 0x3a2a1d,
    skin: 0xcf9668,
    mask: false
  },
  hero_green: {
    camo: ['#2d4227', '#1c2b18', '#465e39', '#141c12'],
    vest: 0x1e261f,
    helmet: 0x253621,
    trim: 0x84cc16,
    boots: 0x1e1b18,
    skin: 0xd49e72,
    mask: false
  },
  ally: {
    camo: ['#364559', '#222d3b', '#4d5f75', '#171f29'],
    vest: 0x1e293b,
    helmet: 0x273549,
    trim: 0x38bdf8,
    boots: 0x1e242b,
    skin: 0xd49e72,
    mask: false
  },
  enemy: {
    camo: ['#3b2424', '#241414', '#593333', '#181111'],
    vest: 0x1f191a,
    helmet: 0x2d1a1a,
    trim: 0xdc2626,
    boots: 0x191718,
    skin: 0xc98f64,
    mask: true
  },
  elite: {
    camo: ['#2b231c', '#1a1510', '#4a3723', '#6b1d1d'],
    vest: 0x1c1917,
    helmet: 0x292524,
    trim: 0xf59e0b,
    boots: 0x1c1917,
    skin: 0xc98f64,
    mask: true
  }
};

const SOLDIER_BONE_GEO_CACHE = new Map();

function buildTransformedPart(baseGeo, pos = [0, 0, 0], scale = null, rot = null, colorHex = null) {
  const g = baseGeo.clone();
  if (scale) g.scale(scale[0], scale[1], scale[2]);
  if (rot) {
    if (rot[0]) g.rotateX(rot[0]);
    if (rot[1]) g.rotateY(rot[1]);
    if (rot[2]) g.rotateZ(rot[2]);
  }
  if (pos[0] || pos[1] || pos[2]) g.translate(pos[0], pos[1], pos[2]);

  if (colorHex !== null) {
    const c = new THREE.Color(colorHex);
    const count = g.attributes.position.count;
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      arr[i * 3] = c.r;
      arr[i * 3 + 1] = c.g;
      arr[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  }
  return g;
}

function getSoldierBoneGeometryPlan(styleKey) {
  if (SOLDIER_BONE_GEO_CACHE.has(styleKey)) return SOLDIER_BONE_GEO_CACHE.get(styleKey);

  const cfg = ARMY_STYLES[styleKey] || ARMY_STYLES.hero_blue;
  const gloveHex = 0x1c2026;
  const hairHex = 0x231b16;
  const boneBuckets = {};
  const addPart = (boneName, bucket, geo) => {
    if (!boneBuckets[boneName]) boneBuckets[boneName] = {};
    if (!boneBuckets[boneName][bucket]) boneBuckets[boneName][bucket] = [];
    boneBuckets[boneName][bucket].push(geo);
  };

  // Hips
  addPart('Hips', 'bdu', buildTransformedPart(SOLDIER_GEOS.pelvis, [0, -0.02, 0]));
  addPart('Hips', 'solid', buildTransformedPart(SOLDIER_GEOS.belt, [0, 0.03, 0], null, null, cfg.vest));
  addPart('Hips', 'solid', buildTransformedPart(SOLDIER_GEOS.buckle, [0, 0.03, 0.145], null, null, cfg.trim));

  // Spine & Spine1
  addPart('Spine', 'bdu', buildTransformedPart(SOLDIER_GEOS.waist, [0, 0.07, 0]));
  addPart('Spine1', 'bdu', buildTransformedPart(SOLDIER_GEOS.midTorso, [0, 0.06, 0]));

  // Spine2 (Chest + Vest + 3 Mags + Patch + Pack + Antenna -> 1 bdu + 1 solid draw call!)
  addPart('Spine2', 'bdu', buildTransformedPart(SOLDIER_GEOS.chest, [0, 0.07, 0]));
  addPart('Spine2', 'solid', buildTransformedPart(SOLDIER_GEOS.vest, [0, 0.06, 0.005], null, null, cfg.vest));
  for (let i = -1; i <= 1; i++) {
    addPart('Spine2', 'solid', buildTransformedPart(SOLDIER_GEOS.mag, [i * 0.072, 0.01, 0.115], null, null, cfg.vest));
  }
  addPart('Spine2', 'solid', buildTransformedPart(SOLDIER_GEOS.chestPatch, [0.065, 0.11, 0.108], null, null, cfg.trim));
  addPart('Spine2', 'solid', buildTransformedPart(SOLDIER_GEOS.pack, [0, 0.06, -0.14], null, null, cfg.vest));
  addPart('Spine2', 'solid', buildTransformedPart(SOLDIER_GEOS.antenna, [-0.08, 0.25, -0.15], null, null, gloveHex));

  // Neck
  addPart('Neck', 'solid', buildTransformedPart(SOLDIER_GEOS.neck, [0, 0.045, 0], null, null, cfg.skin));
  addPart('Neck', 'bdu', buildTransformedPart(SOLDIER_GEOS.collar, [0, 0.01, 0]));

  // Head (helmet + visor + 1 merged solid mesh for skull/nose/hair/mask/band/ears!)
  addPart('Head', 'solid', buildTransformedPart(SOLDIER_GEOS.skull, [0, 0.085, 0.005], [0.92, 1.08, 0.98], null, cfg.skin));
  addPart('Head', 'solid', buildTransformedPart(SOLDIER_GEOS.nose, [0, 0.076, 0.098], null, null, cfg.skin));
  addPart('Head', 'solid', buildTransformedPart(SOLDIER_GEOS.hair, [0, 0.092, -0.012], [0.93, 0.96, 0.95], null, hairHex));
  addPart('Head', 'visor', buildTransformedPart(SOLDIER_GEOS.goggles, [0, 0.104, 0.088]));
  if (cfg.mask) {
    addPart('Head', 'solid', buildTransformedPart(SOLDIER_GEOS.bandana, [0, 0.042, 0.015], null, null, cfg.trim));
  }
  addPart('Head', 'helmet', buildTransformedPart(SOLDIER_GEOS.helmet, [0, 0.092, 0]));
  addPart('Head', 'helmet', buildTransformedPart(SOLDIER_GEOS.brim, [0, 0.092, 0.008]));
  addPart('Head', 'solid', buildTransformedPart(SOLDIER_GEOS.band, [0, 0.098, 0], null, null, cfg.trim));
  addPart('Head', 'solid', buildTransformedPart(SOLDIER_GEOS.ear, [0.095, 0.075, 0], null, [0, 0, Math.PI / 2], gloveHex));
  addPart('Head', 'solid', buildTransformedPart(SOLDIER_GEOS.ear, [-0.095, 0.075, 0], null, [0, 0, Math.PI / 2], gloveHex));

  // Arms
  const addArmParts = (armName, foreName, handName, upperLen, foreLen, isLeft) => {
    addPart(armName, 'bdu', buildTransformedPart(isLeft ? SOLDIER_GEOS.sleeveL : SOLDIER_GEOS.sleeveR, [0, upperLen * 0.5, 0]));
    addPart(armName, 'solid', buildTransformedPart(SOLDIER_GEOS.armPatch, [isLeft ? 0.052 : -0.052, upperLen * 0.35, 0], null, null, cfg.trim));

    addPart(foreName, 'bdu', buildTransformedPart(SOLDIER_GEOS.cuff, [0, 0.022, 0]));
    addPart(foreName, 'solid', buildTransformedPart(SOLDIER_GEOS.forearm, [0, foreLen * 0.5, 0], null, null, cfg.skin));
    if (isLeft) {
      addPart(foreName, 'solid', buildTransformedPart(SOLDIER_GEOS.watch, [0, foreLen * 0.82, 0], null, null, gloveHex));
    }

    addPart(handName, 'solid', buildTransformedPart(SOLDIER_GEOS.glove, [0, 0.045, 0], null, null, gloveHex));
  };
  addArmParts('LeftArm', 'LeftForeArm', 'LeftHand', 0.225, 0.231, true);
  addArmParts('RightArm', 'RightForeArm', 'RightHand', 0.219, 0.231, false);

  // Legs
  const addLegParts = (upName, legName, footName, thighLen, shinLen, isLeft) => {
    addPart(upName, 'bdu', buildTransformedPart(SOLDIER_GEOS.thigh, [0, thighLen * 0.5, 0]));
    addPart(upName, 'solid', buildTransformedPart(SOLDIER_GEOS.pocket, [isLeft ? 0.062 : -0.062, thighLen * 0.55, 0], null, null, cfg.vest));

    addPart(legName, 'bdu', buildTransformedPart(SOLDIER_GEOS.shin, [0, shinLen * 0.5, 0]));
    addPart(legName, 'solid', buildTransformedPart(SOLDIER_GEOS.kneepad, [0, 0.025, -0.052], null, null, cfg.vest));

    addPart(footName, 'solid', buildTransformedPart(SOLDIER_GEOS.ankle, [0, 0.015, 0], null, null, cfg.boots));
    addPart(footName, 'solid', buildTransformedPart(SOLDIER_GEOS.boot, [0, 0.075, 0.01], null, null, cfg.boots));
  };
  addLegParts('LeftUpLeg', 'LeftLeg', 'LeftFoot', 0.346, 0.400, true);
  addLegParts('RightUpLeg', 'RightLeg', 'RightFoot', 0.346, 0.401, false);

  const plan = {};
  for (const [boneName, buckets] of Object.entries(boneBuckets)) {
    plan[boneName] = {};
    for (const [bucket, list] of Object.entries(buckets)) {
      const merged = list.length === 1 ? list[0] : mergeGeometries(list, false);
      if (list.length > 1) list.forEach(g => g.dispose());
      plan[boneName][bucket] = tagShared(merged);
    }
  }

  SOLDIER_BONE_GEO_CACHE.set(styleKey, plan);
  return plan;
}

/**
 * Replaces the robot GLB mesh with a sculpted Human Army Soldier ("Insaani Army")
 * mounted directly onto the animated Mixamo skeleton bones using batched geometries.
 */
export function buildHumanArmySoldier(model, bones, styleKey = 'hero_blue') {
  // Hide original sci-fi robot mesh while preserving Mixamo bones & Running animation
  model.traverse(child => {
    if (child.isMesh) {
      child.visible = false;
    }
  });

  const cfg = ARMY_STYLES[styleKey] || ARMY_STYLES.hero_blue;
  const camoTex = getCamoTexture(cfg.camo);
  const plan = getSoldierBoneGeometryPlan(styleKey);

  const mats = {
    bdu: new THREE.MeshLambertMaterial({ map: camoTex }),
    helmet: new THREE.MeshLambertMaterial({ map: camoTex, color: cfg.helmet }),
    solid: new THREE.MeshLambertMaterial({ vertexColors: true }),
    visor: SHARED_SOLDIER_BASE_MATS.visor
  };

  for (const [boneName, bucketGeos] of Object.entries(plan)) {
    const bone = bones[boneName];
    if (!bone) continue;
    for (const [bucket, geo] of Object.entries(bucketGeos)) {
      bone.add(new THREE.Mesh(geo, mats[bucket]));
    }
  }
}

/**
 * Shared two-handed army rifle & melee stance IK solver.
 * - `aimBlend = 0`: Army Low-Ready Patrol Carry (gun held across chest, barrel angled down-left).
 * - `aimBlend = 1`: Combat Aim & Fire Stance (gun raised to shoulder, barrel aimed straight forward -Z).
 */
export function applyArmyWeaponPose({
  root,
  bones,
  weaponMount,
  slot = 'gun',
  isMoving = false,
  aimBlend = 0,
  recoilKick = 0,
  slashBlend = 0,
  nowMs = performance.now()
}) {
  if (!root || !weaponMount) return;
  root.updateMatrixWorld(true);

  const bob = isMoving
    ? Math.sin(nowMs * 0.014) * 0.016
    : Math.sin(nowMs * 0.003) * 0.007;

  if (slot === 'knife') {
    const swing = Math.sin(Math.max(0, Math.min(1, slashBlend)) * Math.PI);
    // Hold melee blade clearly out to the right side, angled up & forward so the full blade gleams in 3rd-person view
    _vRH.set(0.46 - swing * 0.42, 1.28 + bob + swing * 0.14, -0.22 - swing * 0.34);
    _vRE.set(0.52 - swing * 0.16, 1.00 + swing * 0.08, 0.05 - swing * 0.14);
    _vLH.set(-0.22, 1.18 + bob, -0.26);
    _vLE.set(-0.36, 0.96, -0.04);

    if (bones.RightArm && bones.RightForeArm && bones.RightHand) {
      root.localToWorld(_vRH);
      root.localToWorld(_vRE);
      solveTwoBoneArmIK(bones.RightArm, bones.RightForeArm, bones.RightHand, _vRH, _vRE);
    }
    if (bones.LeftArm && bones.LeftForeArm && bones.LeftHand) {
      root.localToWorld(_vLH);
      root.localToWorld(_vLE);
      solveTwoBoneArmIK(bones.LeftArm, bones.LeftForeArm, bones.LeftHand, _vLH, _vLE);
    }
    if (bones.RightHand) {
      bones.RightHand.getWorldPosition(_vRH);
      weaponMount.position.copy(root.worldToLocal(_vRH));
    } else {
      weaponMount.position.copy(_vRH);
    }
    weaponMount.rotation.order = 'YXZ';
    weaponMount.rotation.set(
      0.72 - swing * 1.15,
      -0.42 + swing * 1.45,
      -0.18 + swing * 0.75
    );
    return;
  }

  // Army Tactical Stance: Right-shoulder carry so gun is ALWAYS clearly visible on the right side
  const t = Math.max(0, Math.min(1, aimBlend));
  _vRH.set(
    0.30 + (0.28 - 0.30) * t,
    1.18 + bob + (1.34 - 1.18) * t,
    -0.24 + (-0.26 + recoilKick * 0.07 + 0.24) * t
  );
  _vLH.set(
    0.14 + (0.18 - 0.14) * t,
    1.16 + bob + (1.35 - 1.16) * t,
    -0.52 + (-0.62 + recoilKick * 0.07 + 0.52) * t
  );
  _vRE.set(0.45 + 0.01 * t, 0.98 + 0.12 * t, -0.02 - 0.03 * t);
  _vLE.set(-0.08 + 0.04 * t, 0.98 + 0.10 * t, -0.24 - 0.08 * t);

  if (bones.RightArm && bones.RightForeArm && bones.RightHand) {
    root.localToWorld(_vRH);
    root.localToWorld(_vRE);
    solveTwoBoneArmIK(bones.RightArm, bones.RightForeArm, bones.RightHand, _vRH, _vRE);
  }
  if (bones.LeftArm && bones.LeftForeArm && bones.LeftHand) {
    root.localToWorld(_vLH);
    root.localToWorld(_vLE);
    solveTwoBoneArmIK(bones.LeftArm, bones.LeftForeArm, bones.LeftHand, _vLH, _vLE);
  }

  if (bones.RightHand) {
    bones.RightHand.getWorldPosition(_vRH);
    weaponMount.position.copy(root.worldToLocal(_vRH));
  } else {
    weaponMount.position.copy(_vRH);
  }

  // Barrel points forward-right in ready carry, snaps straight forward along shoulder line when shooting/aiming
  _vAim.set(
    0.38 + (0.22 - 0.38) * t,
    0.96 + bob + (1.35 + recoilKick * 0.16 - 0.96) * t,
    -1.85 + (-3.20 + 1.85) * t
  );

  _mAim.lookAt(weaponMount.position, _vAim, _vUp);
  weaponMount.quaternion.setFromRotationMatrix(_mAim);
}

export function disposeObjectTree(root) {
  if (!root) return;
  root.traverse(obj => {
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
}

/**
 * Resolves horizontal (XZ) circle collision against arena boundary and Box3 wall colliders.
 * Mutates `pos.x` and `pos.z` in place so characters slide smoothly along walls.
 */
export function resolveColliderXZ(pos, radius, colliders, arenaBound = 49) {
  pos.x = Math.max(-arenaBound, Math.min(arenaBound, pos.x));
  pos.z = Math.max(-arenaBound, Math.min(arenaBound, pos.z));

  if (!colliders || colliders.length === 0) return;

  for (let i = 0; i < colliders.length; i++) {
    const box = colliders[i];
    const closestX = Math.max(box.min.x, Math.min(pos.x, box.max.x));
    const closestZ = Math.max(box.min.z, Math.min(pos.z, box.max.z));

    const dx = pos.x - closestX;
    const dz = pos.z - closestZ;
    const distSq = dx * dx + dz * dz;

    if (distSq < radius * radius) {
      if (distSq > 1e-6) {
        const dist = Math.sqrt(distSq);
        const push = radius - dist;
        pos.x += (dx / dist) * push;
        pos.z += (dz / dist) * push;
      } else {
        const penLeft = Math.abs(pos.x - box.min.x);
        const penRight = Math.abs(box.max.x - pos.x);
        const penBack = Math.abs(pos.z - box.min.z);
        const penFront = Math.abs(box.max.z - pos.z);
        const minPen = Math.min(penLeft, penRight, penBack, penFront);

        if (minPen === penLeft) pos.x = box.min.x - radius;
        else if (minPen === penRight) pos.x = box.max.x + radius;
        else if (minPen === penBack) pos.z = box.min.z - radius;
        else pos.z = box.max.z + radius;
      }
    }
  }
}
