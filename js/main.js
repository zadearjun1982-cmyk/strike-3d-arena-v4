import * as THREE from 'three';
import {
  gameState,
  saveState,
  addCash,
  showRewardedAd,
  showMidgameAd,
  initCrazyGamesSDK,
  cgLoadingStop,
  cgGameplayStart,
  cgGameplayStop,
  cgHappyTime,
  MODE_CONFIG,
  STORE_CATALOG,
  getHeroStats,
  completeLevel,
  getUnlockedLevel
} from './state.js';
import { sfx } from './audio.js';
import { initUI } from './ui.js';
import { buildArena } from './world.js';
import { WeaponSystem } from './weapons.js';
import { EnemyManager } from './enemies.js';
import { PlayerCharacter } from './player.js';
import { resolveColliderXZ } from './models.js';

const canvas = document.getElementById('game-canvas');
canvas.tabIndex = 1;

const isMobileDevice = Boolean(
  (window.matchMedia?.('(pointer: coarse)')?.matches && !window.matchMedia?.('(pointer: fine)')?.matches) ||
  /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '')
);
let touchModeActive = isMobileDevice;
if (touchModeActive) document.body.classList.add('touch-mode');

let touchMoveX = 0;
let touchMoveY = 0;
let moveTouchId = null;
let lookTouchId = null;
let lookLastX = 0;
let lookLastY = 0;
let lastTouchTime = 0;
let rotateDismissed = false;
let pausedByRotate = false;

async function tryLandscapeFullscreen() {
  if (!touchModeActive) return;
  try {
    const el = document.documentElement;
    if (!document.fullscreenElement && el.requestFullscreen) {
      await el.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
    }
    if (screen.orientation && typeof screen.orientation.lock === 'function') {
      await screen.orientation.lock('landscape').catch(() => {});
    }
  } catch {
    // Ignore on browsers/iframes that disallow programmatic orientation lock
  }
}

function updateOrientationUI() {
  const overlay = document.getElementById('rotate-overlay');
  if (!overlay) return;
  const isPortrait = window.innerHeight > window.innerWidth;
  const shouldShow = touchModeActive && isPortrait && !rotateDismissed;
  overlay.classList.toggle('hidden', !shouldShow);

  if (inMatch && !matchEnded && touchModeActive) {
    if (shouldShow && !isPaused) {
      isPaused = true;
      pausedByRotate = true;
      isFiring = false;
      isAiming = false;
      resetTouchInputs();
    } else if (!shouldShow && pausedByRotate) {
      pausedByRotate = false;
      isPaused = false;
      lastTime = performance.now();
    }
  }
}

function enableTouchMode() {
  touchModeActive = true;
  document.body.classList.add('touch-mode');
  document.getElementById('touch-controls')?.classList.toggle('hidden', !inMatch);
  if (inMatch && !isPaused) {
    const hintEl = document.getElementById('click-to-play');
    if (hintEl) hintEl.style.display = 'none';
  }
  updateOrientationUI();
}

function disableTouchMode() {
  if (isMobileDevice) return;
  touchModeActive = false;
  document.body.classList.remove('touch-mode');
  document.getElementById('touch-controls')?.classList.add('hidden');
  document.getElementById('rotate-overlay')?.classList.add('hidden');
  if (pausedByRotate) {
    pausedByRotate = false;
    isPaused = false;
    lastTime = performance.now();
  }
  resetTouchInputs();
}

document.getElementById('btn-go-landscape')?.addEventListener('click', async () => {
  await tryLandscapeFullscreen();
  updateOrientationUI();
});
document.getElementById('btn-ignore-rotate')?.addEventListener('click', () => {
  rotateDismissed = true;
  updateOrientationUI();
});

function resetTouchInputs() {
  touchMoveX = 0;
  touchMoveY = 0;
  moveTouchId = null;
  lookTouchId = null;
  const knob = document.getElementById('joystick-knob');
  if (knob) knob.style.transform = 'translate(0px, 0px)';
  document.getElementById('btn-touch-aim')?.classList.remove('active');
}

function lockPointer() {
  if (touchModeActive) return;
  try {
    canvas.focus();
    const res = canvas.requestPointerLock?.();
    if (res && typeof res.catch === 'function') res.catch(() => {});
  } catch {
    // Ignore pointer lock rejection when not triggered by direct gesture
  }
}

function setPauseOverlay(paused, titleText = '⏸️ MATCH PAUSED — CLICK TO RESUME') {
  isPaused = Boolean(paused);
  if (isPaused) {
    isFiring = false;
    isAiming = false;
    for (const k in keys) keys[k] = false;
  } else {
    lastTime = performance.now();
  }
  const hintEl = document.getElementById('click-to-play');
  if (hintEl) {
    const titleEl = hintEl.querySelector('.ctp-title');
    if (titleEl && paused) titleEl.innerText = titleText;
    hintEl.style.display = (paused && !touchModeActive) ? 'flex' : 'none';
  }
}

function resumeFromOverlay() {
  if (!inMatch || matchEnded) return;
  setPauseOverlay(false);
  if (wasPausedMidMatch) {
    wasPausedMidMatch = false;
    cgGameplayStart();
  }
  lockPointer();
}

canvas.addEventListener('click', () => {
  if (inMatch && !isPaused && document.pointerLockElement !== canvas) {
    lockPointer();
  }
});

const hint = document.getElementById('click-to-play');
if (hint) {
  hint.addEventListener('click', () => {
    resumeFromOverlay();
  });
}

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.18;
let currentPixelRatio = Math.min(window.devicePixelRatio || 1, 1.25);
renderer.setPixelRatio(currentPixelRatio);

let adaptiveFrames = 0;
let adaptiveTimeAccum = 0;

let needsStaticRender = true;
const hudCache = {};
function resetHudCache() {
  for (const k in hudCache) delete hudCache[k];
}

const SHARED_SPARK_GEO = new THREE.BoxGeometry(0.14, 0.14, 0.14);
const SHARED_WALL_SPARK_GEO = new THREE.SphereGeometry(0.11, 6, 6);
const SHARED_WALL_SPARK_MAT = new THREE.MeshBasicMaterial({ color: 0x94a3b8 });
const SHARED_ENEMY_SPARK_GEO = new THREE.SphereGeometry(0.16, 6, 6);
const SHARED_ENEMY_SPARK_MAT = new THREE.MeshBasicMaterial({ color: 0xff3b30 });
const SHARED_PICKUP_GEO = new THREE.BoxGeometry(0.5, 0.4, 0.5);
const SHARED_POWERUP_GEO = new THREE.OctahedronGeometry(0.36, 0);
const SHARED_MEDKIT_MAT = new THREE.MeshStandardMaterial({
  color: 0x10b981,
  emissive: 0x059669,
  emissiveIntensity: 0.45,
  roughness: 0.35
});
const SHARED_BOMB_MAT = new THREE.MeshStandardMaterial({
  color: 0xf59e0b,
  emissive: 0xd97706,
  emissiveIntensity: 0.45,
  roughness: 0.35
});
const SHARED_PWR_DMG_MAT = new THREE.MeshStandardMaterial({
  color: 0xfbbf24,
  emissive: 0xd97706,
  emissiveIntensity: 0.75,
  roughness: 0.25
});
const SHARED_PWR_RAPID_MAT = new THREE.MeshStandardMaterial({
  color: 0xf97316,
  emissive: 0xea580c,
  emissiveIntensity: 0.75,
  roughness: 0.25
});
const SHARED_PWR_SPEED_MAT = new THREE.MeshStandardMaterial({
  color: 0x38bdf8,
  emissive: 0x0284c7,
  emissiveIntensity: 0.75,
  roughness: 0.25
});
SHARED_SPARK_GEO.userData.sharedResource = true;
SHARED_WALL_SPARK_GEO.userData.sharedResource = true;
SHARED_WALL_SPARK_MAT.userData.sharedResource = true;
SHARED_ENEMY_SPARK_GEO.userData.sharedResource = true;
SHARED_ENEMY_SPARK_MAT.userData.sharedResource = true;
SHARED_PICKUP_GEO.userData.sharedResource = true;
SHARED_POWERUP_GEO.userData.sharedResource = true;
SHARED_MEDKIT_MAT.userData.sharedResource = true;
SHARED_BOMB_MAT.userData.sharedResource = true;
SHARED_PWR_DMG_MAT.userData.sharedResource = true;
SHARED_PWR_RAPID_MAT.userData.sharedResource = true;
SHARED_PWR_SPEED_MAT.userData.sharedResource = true;

const shootRay = new THREE.Raycaster();
const camRay = new THREE.Raycaster();
const _rayCenter = new THREE.Vector2(0, 0);
const _shootDir = new THREE.Vector3();
const _moveFwd = new THREE.Vector3();
const _moveRight = new THREE.Vector3();
const _moveVec = new THREE.Vector3();
const _camOffset = new THREE.Vector3();
const _camOrigin = new THREE.Vector3();
const _camDir = new THREE.Vector3();
const _projVec = new THREE.Vector3();
const _yAxis = new THREE.Vector3(0, 1, 0);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 200);
scene.add(camera);

const enemyMgr = new EnemyManager(scene);
let playerChar = null;
let weapons = null;
let colliders = [];
let wallMeshes = [];
let playerPos = new THREE.Vector3(0, 1.7, 25);
let inMatch = false;
let isPaused = false;
let wasPointerLocked = false;
let wasPausedMidMatch = false;
let currentMode = 'alone';
let currentMap = 'docks';
let currentLevel = 1;
let matchEnded = false;
let playerHp = 100;
let playerMaxHp = 100;
let playerArmor = 0;
let kills = 0;
let targetKills = 10;
let lastEarnedCash = 0;

// Player Controls & Recoil State
const keys = {};
let yaw = 0;
let pitch = -0.18;
let recoilPitch = 0;
let recoilYaw = 0;
let hitMarkerTimer = null;
let isAiming = false;
let isFiring = false;
let aimHoldTimer = 0;
let comboCount = 0;
let comboTimer = 0;
let lastHealTime = 0;
let camShake = 0;
let aimCamBlend = 0;
let walkBobPhase = 0;
let hitDirTimer = null;
let powerupSpawnTimer = 14;
const activePowerups = { dmg: 0, rapid: 0, speed: 0 };
const pickups = [];
const killSparks = [];
const radarCanvas = document.getElementById('mini-radar');
const radarCtx = radarCanvas ? radarCanvas.getContext('2d') : null;

function spawnKillBurst(pos, isBoss = false) {
  const count = isBoss ? 20 : 10;
  for (let i = 0; i < count; i++) {
    const spark = new THREE.Mesh(
      SHARED_SPARK_GEO,
      new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0xf97316 : 0xfbbf24,
        transparent: true,
        opacity: 0.95
      })
    );
    spark.position.set(pos.x, 1.0 + Math.random() * 0.6, pos.z);
    scene.add(spark);
    killSparks.push({
      mesh: spark,
      vel: new THREE.Vector3(
        (Math.random() - 0.5) * 8,
        2.5 + Math.random() * 4.5,
        (Math.random() - 0.5) * 8
      ),
      life: 0.45,
      maxLife: 0.45
    });
  }
}

function clearKillSparks() {
  killSparks.forEach(s => {
    scene.remove(s.mesh);
    s.mesh.material.dispose();
  });
  killSparks.length = 0;
}

function showGameBanner(text) {
  const el = document.getElementById('toast-banner');
  if (!el) return;
  el.innerText = text;
  el.classList.remove('hidden');
  setTimeout(() => {
    if (el.innerText === text) el.classList.add('hidden');
  }, 1800);
}

function spawnPickup(pos, forceType = null) {
  let type = forceType;
  if (!type) {
    const r = Math.random();
    if (r < 0.55) type = 'medkit';
    else if (r < 0.75) type = 'bomb';
    else if (r < 0.84) type = 'dmg2x';
    else if (r < 0.92) type = 'rapid';
    else type = 'speed';
  }
  const group = new THREE.Group();
  const isPowerup = type === 'dmg2x' || type === 'rapid' || type === 'speed';
  const mat = type === 'medkit'
    ? SHARED_MEDKIT_MAT
    : type === 'bomb'
      ? SHARED_BOMB_MAT
      : type === 'dmg2x'
        ? SHARED_PWR_DMG_MAT
        : type === 'rapid'
          ? SHARED_PWR_RAPID_MAT
          : SHARED_PWR_SPEED_MAT;
  const box = new THREE.Mesh(
    isPowerup ? SHARED_POWERUP_GEO : SHARED_PICKUP_GEO,
    mat
  );
  group.add(box);
  group.position.set(pos.x, isPowerup ? 0.72 : 0.45, pos.z);
  scene.add(group);
  pickups.push({ mesh: group, type, isPowerup, life: 20 });
}

function spawnDamagePopup(worldPos, dmg, kind = 'normal') {
  const container = document.getElementById('damage-popups');
  if (!container || dmg <= 0) return;
  _projVec.copy(worldPos);
  _projVec.y += kind === 'crit' ? 1.85 : 1.45;
  _projVec.project(camera);
  if (_projVec.z > 1) return;

  const x = (_projVec.x * 0.5 + 0.5) * window.innerWidth;
  const y = (-_projVec.y * 0.5 + 0.5) * window.innerHeight;
  const el = document.createElement('div');
  el.className = `dmg-popup${kind === 'crit' ? ' crit' : kind === 'blast' ? ' blast' : ''}`;
  el.style.left = `${Math.round(x + (Math.random() - 0.5) * 18)}px`;
  el.style.top = `${Math.round(y)}px`;
  el.innerText = kind === 'crit' ? `🎯 -${Math.round(dmg)}!` : kind === 'blast' ? `💥 -${Math.round(dmg)}` : `-${Math.round(dmg)}`;
  container.appendChild(el);
  setTimeout(() => el.remove(), 650);
}

function showHitDirection(attackerPos) {
  const el = document.getElementById('hit-dir-indicator');
  if (!el || !attackerPos) return;
  const dx = attackerPos.x - playerPos.x;
  const dz = attackerPos.z - playerPos.z;
  const dotFwd = dx * -Math.sin(yaw) + dz * -Math.cos(yaw);
  const dotRight = dx * Math.cos(yaw) + dz * -Math.sin(yaw);
  const deg = Math.round((Math.atan2(dotRight, dotFwd) * 180) / Math.PI);
  el.style.transform = `rotate(${deg}deg)`;
  el.classList.remove('hidden');
  if (hitDirTimer) clearTimeout(hitDirTimer);
  hitDirTimer = setTimeout(() => el.classList.add('hidden'), 360);
}

function drawMiniRadar() {
  if (!radarCtx || !radarCanvas) return;
  const w = radarCanvas.width;
  const h = radarCanvas.height;
  const cx = w / 2;
  const cy = h / 2;
  const r = cx - 4;
  const maxDist = 42;

  radarCtx.clearRect(0, 0, w, h);
  radarCtx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
  radarCtx.lineWidth = 1;
  radarCtx.beginPath();
  radarCtx.arc(cx, cy, r * 0.5, 0, Math.PI * 2);
  radarCtx.stroke();
  radarCtx.beginPath();
  radarCtx.moveTo(cx, 6);
  radarCtx.lineTo(cx, h - 6);
  radarCtx.moveTo(6, cy);
  radarCtx.lineTo(w - 6, cy);
  radarCtx.stroke();

  const sinY = Math.sin(yaw);
  const cosY = Math.cos(yaw);

  for (let i = 0; i < enemyMgr.entities.length; i++) {
    const e = enemyMgr.entities[i];
    const dx = e.mesh.position.x - playerPos.x;
    const dz = e.mesh.position.z - playerPos.z;
    const fwd = dx * -sinY + dz * -cosY;
    const right = dx * cosY + dz * -sinY;
    let rx = (right / maxDist) * r;
    let ry = (-fwd / maxDist) * r;
    const len = Math.hypot(rx, ry);
    if (len > r - 3) {
      rx = (rx / len) * (r - 3);
      ry = (ry / len) * (r - 3);
    }
    radarCtx.fillStyle = e.isAlly
      ? '#38bdf8'
      : e.isBoss
        ? '#f97316'
        : e.role === 'sniper'
          ? '#c084fc'
          : e.role === 'rusher'
            ? '#fb7185'
            : '#ef4444';
    radarCtx.beginPath();
    radarCtx.arc(cx + rx, cy + ry, e.isBoss ? 4.8 : 2.8, 0, Math.PI * 2);
    radarCtx.fill();
  }

  // Player center arrow pointing up
  radarCtx.fillStyle = '#f8fafc';
  radarCtx.beginPath();
  radarCtx.moveTo(cx, cy - 5);
  radarCtx.lineTo(cx - 4, cy + 4);
  radarCtx.lineTo(cx + 4, cy + 4);
  radarCtx.closePath();
  radarCtx.fill();
}

function clearPickups() {
  pickups.forEach(p => scene.remove(p.mesh));
  pickups.length = 0;
}

function triggerHitMarker(isKill = false) {
  const hm = document.getElementById('hit-marker');
  if (!hm) return;
  hm.classList.remove('hidden', 'kill');
  if (isKill) hm.classList.add('kill');
  if (hitMarkerTimer) clearTimeout(hitMarkerTimer);
  hitMarkerTimer = setTimeout(() => {
    hm.classList.add('hidden');
    hm.classList.remove('kill');
  }, isKill ? 180 : 110);
}

const ui = initUI((mode, map, level) => {
  startMatch(mode, map, level);
});
initCrazyGamesSDK().then(() => {
  cgLoadingStop();
});

function startMatch(mode, map, level = 1) {
  currentMode = mode;
  currentMap = map || 'docks';
  currentLevel = Math.max(1, Math.min(level || 1, getUnlockedLevel(mode)));
  inMatch = true;
  matchEnded = false;
  const hStats = getHeroStats(gameState.equippedHero);
  playerMaxHp = hStats.maxHp;
  playerArmor = hStats.armor;
  playerHp = playerMaxHp;
  kills = 0;
  recoilPitch = 0;
  recoilYaw = 0;
  isAiming = false;
  isFiring = false;
  aimHoldTimer = 0;
  comboCount = 0;
  comboTimer = 0;
  lastHealTime = 0;
  camShake = 0;
  aimCamBlend = 0;
  walkBobPhase = 0;
  powerupSpawnTimer = 14;
  activePowerups.dmg = 0;
  activePowerups.rapid = 0;
  activePowerups.speed = 0;
  const popupsEl = document.getElementById('damage-popups');
  if (popupsEl) popupsEl.innerHTML = '';
  document.getElementById('hit-dir-indicator')?.classList.add('hidden');
  setDomHtml('powerup-bar', '');
  clearPickups();
  clearKillSparks();
  resetHudCache();
  needsStaticRender = true;
  camera.fov = 75;
  camera.updateProjectionMatrix();
  document.getElementById('hud-keys-card')?.classList.add('hidden');
  document.getElementById('smart-prompt')?.classList.add('hidden');
  targetKills = mode === 'boss' ? 1 : 7 + Math.min(25, Math.floor((currentLevel - 1) * 1.35));
  const flashEl = document.getElementById('damage-flash');
  if (flashEl) flashEl.classList.remove('low-hp');

  if (weapons) weapons.cleanup();

  const built = buildArena(scene, map);
  colliders = built.colliders;
  wallMeshes = built.wallMeshes || [];
  scene.add(camera);
  playerPos.set(0, 1.7, 25);
  resolveColliderXZ(playerPos, 0.55, colliders);
  yaw = 0;
  pitch = -0.10;

  weapons = new WeaponSystem(camera, scene);
  weapons.switchWeapon(mode === 'knife' ? 'knife' : 'gun', mode === 'knife');
  weapons.holder.visible = false; // Full 3D Hero holds weapon in third-person

  playerChar = new PlayerCharacter(scene);
  playerChar.syncEquippedWeapon(mode === 'knife' ? 'knife' : 'gun');

  enemyMgr.spawnWave(mode, currentLevel, colliders);

  document.getElementById('hud-mode').innerText = `${mode.toUpperCase()} • LEVEL ${currentLevel}`;
  document.getElementById('hud-target').innerText = mode === 'boss' ? '👹 BOSS' : targetKills;
  const slotBtn = document.getElementById('btn-hud-slot');
  if (slotBtn) slotBtn.classList.toggle('hidden', mode === 'knife');
  document.getElementById('boss-bar-wrap').classList.toggle('hidden', mode !== 'boss');
  if (mode === 'boss') {
    const bossName = (MODE_CONFIG.boss.names || [])[currentLevel - 1] || 'TITAN BOSS';
    const bossLabel = document.getElementById('boss-name-label') || document.querySelector('.boss-label');
    if (bossLabel) bossLabel.innerText = `👹 ${bossName}`;
  }

  const touchControlsEl = document.getElementById('touch-controls');
  if (touchControlsEl) touchControlsEl.classList.toggle('hidden', !touchModeActive);
  document.getElementById('btn-touch-reload')?.classList.toggle('hidden', mode === 'knife');
  resetTouchInputs();

  wasPointerLocked = false;
  pausedByRotate = false;
  if (touchModeActive) {
    wasPausedMidMatch = false;
    setPauseOverlay(false);
    tryLandscapeFullscreen();
    updateOrientationUI();
    cgGameplayStart();
  } else {
    wasPausedMidMatch = true;
    setPauseOverlay(true, '🎮 CLICK ANYWHERE TO FIGHT');
    lockPointer();
  }
}

document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement === canvas) {
    canvas.focus();
    wasPointerLocked = true;
    const wasMid = wasPausedMidMatch;
    wasPausedMidMatch = false;
    setPauseOverlay(false);
    if (inMatch && !matchEnded && wasMid) {
      cgGameplayStart();
    } else if (inMatch && !matchEnded) {
      cgGameplayStart();
    }
  } else if (inMatch && !matchEnded && !touchModeActive && wasPointerLocked) {
    wasPointerLocked = false;
    wasPausedMidMatch = true;
    cgGameplayStop();
    setPauseOverlay(true, '⏸️ MATCH PAUSED — CLICK TO RESUME');
  }
});

function endMatch(victory) {
  if (matchEnded) return;
  matchEnded = true;
  inMatch = false;
  isPaused = false;
  wasPointerLocked = false;
  wasPausedMidMatch = false;
  pausedByRotate = false;
  isFiring = false;
  isAiming = false;
  camera.fov = 75;
  camera.updateProjectionMatrix();
  if (document.pointerLockElement === canvas) {
    document.exitPointerLock?.();
  }
  if (weapons) weapons.cleanup();
  if (playerChar?.mixer) playerChar.mixer.stopAllAction();
  enemyMgr.clear();
  clearPickups();
  clearKillSparks();
  resetHudCache();
  needsStaticRender = true;
  document.getElementById('hud-keys-card')?.classList.add('hidden');
  document.getElementById('smart-prompt')?.classList.add('hidden');
  document.getElementById('hit-dir-indicator')?.classList.add('hidden');
  document.getElementById('touch-controls')?.classList.add('hidden');
  resetTouchInputs();
  const popupsEl = document.getElementById('damage-popups');
  if (popupsEl) popupsEl.innerHTML = '';
  setDomHtml('powerup-bar', '');
  const hintEl = document.getElementById('click-to-play');
  if (hintEl) hintEl.style.display = 'none';
  const flashEl = document.getElementById('damage-flash');
  if (flashEl) flashEl.classList.remove('low-hp');

  const maxLevels = (MODE_CONFIG[currentMode] || {}).maxLevels || 1;
  let unlockedLevel = getUnlockedLevel(currentMode);
  if (victory) {
    unlockedLevel = completeLevel(currentMode, currentLevel);
    gameState.matchesWon += 1;
    cgHappyTime();
  }
  cgGameplayStop();

  lastEarnedCash = victory
    ? (currentMode === 'boss' ? 450 + currentLevel * 90 : 180 + currentLevel * 18)
    : kills * 15;
  addCash(lastEarnedCash);
  if (victory) saveState();

  document.getElementById('gameover-title').innerText = victory ? '🏆 VICTORY!' : '💀 DEFEATED';
  document.getElementById('end-kills').innerText = kills;
  document.getElementById('end-cash').innerText = lastEarnedCash;
  document.getElementById('btn-2x-ad').style.display = lastEarnedCash > 0 ? 'inline-block' : 'none';

  const infoEl = document.getElementById('end-level-info');
  const nextBtn = document.getElementById('btn-next-level');
  const retryBtn = document.getElementById('btn-retry-level');
  if (victory && currentLevel < maxLevels) {
    const newlyUnlockedItems = STORE_CATALOG.filter(
      g => (g.category === 'gun' || g.category === 'knife' || g.category === 'hero')
        && g.reqLevel === currentLevel
        && !gameState.unlockedItems.includes(g.id)
    ).map(g => g.name);
    const gunUnlockMsg = newlyUnlockedItems.length
      ? ` • 🛒 Store Unlocked: ${newlyUnlockedItems.join(', ')} (Buy in Store!)`
      : '';
    if (infoEl) infoEl.innerText = `✅ Level ${currentLevel} Completed! Level ${unlockedLevel} Unlocked 🔓${gunUnlockMsg}`;
    if (nextBtn) {
      nextBtn.style.display = 'inline-block';
      nextBtn.innerText = `▶ NEXT LEVEL ${unlockedLevel}`;
    }
    if (retryBtn) retryBtn.style.display = 'none';
  } else if (victory) {
    if (infoEl) infoEl.innerText = '🏆 All levels completed! You are the Arena Champion!';
    if (nextBtn) nextBtn.style.display = 'none';
    if (retryBtn) retryBtn.style.display = 'inline-block';
  } else {
    if (infoEl) infoEl.innerText = `💀 Level ${currentLevel} failed. Try again!`;
    if (nextBtn) nextBtn.style.display = 'none';
    if (retryBtn) retryBtn.style.display = 'inline-block';
  }

  ui.showScreen('screen-gameover');
}

document.getElementById('btn-quit-match').onclick = () => endMatch(false);
document.getElementById('btn-home').onclick = () => {
  showMidgameAd(() => ui.showScreen('screen-menu'));
};
document.getElementById('btn-retry-level').onclick = () => {
  const retry = () => {
    if (currentMode === 'boss') {
      if (gameState.vipTickets <= 0) { ui.openVipModal(); return; }
      gameState.vipTickets -= 1;
      saveState();
    }
    ui.showScreen('screen-hud');
    startMatch(currentMode, currentMap, currentLevel);
  };
  showMidgameAd(retry);
};
document.getElementById('btn-next-level').onclick = () => {
  const goNext = () => {
    if (currentMode === 'boss') {
      if (gameState.vipTickets <= 0) { ui.openVipModal(); return; }
      gameState.vipTickets -= 1;
      saveState();
    }
    ui.showScreen('screen-hud');
    startMatch(currentMode, currentMap, currentLevel + 1);
  };
  showMidgameAd(goNext);
};
document.getElementById('btn-2x-ad').onclick = () => {
  showRewardedAd(() => {
    addCash(lastEarnedCash);
    document.getElementById('end-cash').innerText = lastEarnedCash * 2;
    document.getElementById('btn-2x-ad').style.display = 'none';
    sfx.reward();
  });
};

// Attack / Shoot Handler
function performAttack() {
  if (!inMatch || isPaused || !weapons) return;
  const now = performance.now();

  if (weapons.activeSlot === 'knife') {
    const rate = (weapons.knifeStats.rate || 400) * (activePowerups.rapid > 0 ? 0.58 : 1);
    const range = weapons.knifeStats.range || 3.6;
    if (now - weapons.lastShot < rate) return;
    weapons.lastShot = now;
    sfx.knife();
    camShake = Math.max(camShake, 0.04);
    if (playerChar) playerChar.triggerSlash();
    weapons.fireSlashArc(playerPos, yaw);

    const dmgMult = activePowerups.dmg > 0 ? 2 : 1;
    enemyMgr.entities.forEach(e => {
      if (!e.isAlly && e.mesh.position.distanceTo(playerPos) < range) {
        damageEnemy(e, weapons.knifeStats.damage * dmgMult);
      }
    });
    return;
  }

  // Gun Shooting
  const fireRate = weapons.gunStats.rate * (activePowerups.rapid > 0 ? 0.55 : 1);
  if (weapons.reloading || now - weapons.lastShot < fireRate) return;
  if (weapons.ammo <= 0) {
    sfx.emptyClick();
    return weapons.reload();
  }

  weapons.lastShot = now;
  weapons.ammo -= 1;
  aimHoldTimer = 1.8;
  if (playerChar) playerChar.triggerRecoil();
  sfx.shoot(weapons.gunStats.id);

  // Subtle camera recoil & shake kick
  const recoilStrength =
    weapons.gunStats.id === 'sniper' ? 0.055 :
    weapons.gunStats.id === 'pistol' ? 0.032 :
    weapons.gunStats.id === 'smg' ? 0.016 : 0.024;
  recoilPitch = Math.min(0.14, recoilPitch + recoilStrength);
  recoilYaw += (Math.random() - 0.5) * recoilStrength * 0.6;
  camShake = Math.max(camShake, weapons.gunStats.id === 'sniper' ? 0.11 : 0.035);

  shootRay.setFromCamera(_rayCenter, camera);

  const enemyHits = shootRay.intersectObjects(enemyMgr.getRaycastTargets(), false);
  const wallHits = shootRay.intersectObjects(wallMeshes, false);

  const nearestEnemyHit = enemyHits.length > 0 ? enemyHits[0] : null;
  const nearestWallHit = wallHits.length > 0 ? wallHits[0] : null;
  const hitWallFirst = nearestWallHit && (!nearestEnemyHit || nearestWallHit.distance < nearestEnemyHit.distance);

  camera.getWorldDirection(_shootDir);
  const endPoint = hitWallFirst
    ? nearestWallHit.point
    : nearestEnemyHit
      ? nearestEnemyHit.point
      : _shootDir.multiplyScalar(65).add(camera.position);

  const muzzlePos = playerChar ? playerChar.getMuzzleWorldPosition() : camera.position;
  weapons.fireVisuals(endPoint, muzzlePos);

  if (hitWallFirst) {
    const wallSpark = new THREE.Mesh(SHARED_WALL_SPARK_GEO, SHARED_WALL_SPARK_MAT);
    wallSpark.position.copy(nearestWallHit.point);
    scene.add(wallSpark);
    setTimeout(() => {
      scene.remove(wallSpark);
    }, 90);
    return;
  }

  if (nearestEnemyHit) {
    const spark = new THREE.Mesh(SHARED_ENEMY_SPARK_GEO, SHARED_ENEMY_SPARK_MAT);
    spark.position.copy(nearestEnemyHit.point);
    scene.add(spark);
    setTimeout(() => {
      scene.remove(spark);
    }, 90);

    const hitData = nearestEnemyHit.object.userData || {};
    const enemy = hitData.enemyRef;
    if (enemy) {
      const isHeadshot = !enemy.isBoss && Boolean(hitData.isHead);
      const dmgMult = activePowerups.dmg > 0 ? 2 : 1;
      const baseDmg = isHeadshot ? weapons.gunStats.damage * 2 : weapons.gunStats.damage;
      const dmg = baseDmg * dmgMult;
      if (isHeadshot) {
        gameState.headshots = (gameState.headshots || 0) + 1;
        saveState();
        sfx.headshot();
        showGameBanner('🎯 HEADSHOT! 2X DMG');
      }
      damageEnemy(enemy, dmg, isHeadshot ? 'crit' : 'normal');
    }
  }
}

function damageEnemy(enemy, dmg, popupKind = 'normal') {
  if (!inMatch || matchEnded || !enemy) return;
  if (dmg > 0) {
    enemy.hp -= dmg;
    const isKill = enemy.hp <= 0;
    triggerHitMarker(isKill);
    sfx.hit(isKill);
    spawnDamagePopup(enemy.mesh.position, dmg, popupKind);
    if (!isKill) {
      enemyMgr.triggerHitFlash(enemy, playerPos);
    }
  }
  if (enemy.hp <= 0) {
    const dropPos = enemy.mesh.position.clone();
    spawnKillBurst(dropPos, enemy.isBoss);
    enemyMgr.removeEntity(enemy);
    if (!enemy.isAlly && Math.random() < 0.55) {
      spawnPickup(dropPos);
    }
    kills += 1;
    gameState.totalKills += 1;
    if (weapons && weapons.activeSlot === 'knife') {
      gameState.knifeKills = (gameState.knifeKills || 0) + 1;
    }
    if (enemy.isBoss) gameState.bossKills += 1;

    comboCount = comboTimer > 0 ? comboCount + 1 : 1;
    comboTimer = 4.0;
    if (comboCount === 2) { addCash(15); sfx.combo(2); showGameBanner('🔥 DOUBLE KILL! +15 Cash'); }
    else if (comboCount === 3) { addCash(30); sfx.combo(3); showGameBanner('⚡ TRIPLE KILL! +30 Cash'); }
    else if (comboCount >= 4) { addCash(50); sfx.combo(4); showGameBanner('💥 UNSTOPPABLE! +50 Cash'); }

    saveState();

    if (currentMode === 'boss') {
      if (enemy.isBoss) return endMatch(true);
    } else if (kills >= targetKills) {
      return endMatch(true);
    }
    if (enemyMgr.entities.filter(e => !e.isAlly).length === 0) {
      enemyMgr.spawnWave(currentMode, currentLevel, colliders, true);
    }
  }
}

// Player Physics State
let velocityY = 0;
let isGrounded = true;

// In-Game Heal & Dynamic Weapon Switching
function healPlayer() {
  if (!inMatch || matchEnded || !weapons) return;
  if (playerHp >= playerMaxHp) {
    showGameBanner('❤️ HP already full!');
    return;
  }
  const now = performance.now();
  if (now - lastHealTime < 900) return;

  const healAmt = Math.max(40, Math.round(playerMaxHp * 0.35));
  if ((gameState.medkits || 0) > 0) {
    gameState.medkits -= 1;
    saveState();
    playerHp = Math.min(playerMaxHp, playerHp + healAmt);
    showGameBanner(`❤️ +${healAmt} HP Restored! (Medkit)`);
  } else if (gameState.cash >= 120) {
    gameState.cash -= 120;
    saveState();
    playerHp = Math.min(playerMaxHp, playerHp + healAmt);
    showGameBanner(`❤️ +${healAmt} HP Emergency Heal (-💵 120)`);
  } else {
    showGameBanner('❌ No Medkits! Buy 3x in Store (💵 300)');
    return;
  }

  lastHealTime = now;
  const flashEl = document.getElementById('damage-flash');
  if (flashEl) flashEl.classList.toggle('low-hp', playerHp > 0 && playerHp / playerMaxHp <= 0.35);
  sfx.reward();
}

function cycleUnlockedWeapon() {
  if (!inMatch || matchEnded || !weapons) return;
  const isKnifeSlot = weapons.activeSlot === 'knife' || currentMode === 'knife';
  const cat = isKnifeSlot ? 'knife' : 'gun';
  const unlocked = STORE_CATALOG.filter(
    item => item.category === cat && gameState.unlockedItems.includes(item.id)
  );

  if (unlocked.length <= 1) {
    showGameBanner(`🛒 Unlock more ${cat === 'knife' ? 'blades' : 'guns'} in Store to switch!`);
    return;
  }

  const currentId = isKnifeSlot ? gameState.equippedKnife : gameState.equippedGun;
  const idx = unlocked.findIndex(item => item.id === currentId);
  const nextItem = unlocked[(idx + 1) % unlocked.length];

  if (isKnifeSlot) {
    weapons.setEquippedKnife(nextItem.id);
    weapons.switchWeapon('knife', currentMode === 'knife');
    if (playerChar) playerChar.syncEquippedWeapon('knife');
    showGameBanner(`🗡️ Blade: ${nextItem.name}`);
  } else {
    weapons.setEquippedGun(nextItem.id);
    weapons.switchWeapon('gun');
    if (playerChar) playerChar.syncEquippedWeapon('gun');
    showGameBanner(`🔫 Gun: ${nextItem.name}`);
  }
}

function toggleWeaponSlot() {
  if (!inMatch || matchEnded || !weapons || currentMode === 'knife') return;
  const nextSlot = weapons.activeSlot === 'knife' ? 'gun' : 'knife';
  weapons.switchWeapon(nextSlot);
  if (playerChar) playerChar.syncEquippedWeapon(nextSlot);
  document.getElementById('btn-touch-reload')?.classList.toggle('hidden', nextSlot === 'knife');
}

document.getElementById('btn-hud-heal')?.addEventListener('click', healPlayer);
document.getElementById('btn-hud-next-gun')?.addEventListener('click', cycleUnlockedWeapon);
document.getElementById('btn-hud-slot')?.addEventListener('click', toggleWeaponSlot);
document.getElementById('btn-hud-shield')?.addEventListener('click', () => {
  if (inMatch && weapons) {
    const ok = weapons.toggleShield();
    if (!ok && !weapons.shieldActive && weapons.shieldEnergy <= 15 && (gameState.shields || 0) <= 0) {
      showGameBanner('❌ No Shields! Buy 3x in Store (💵 500)');
    }
  }
});
document.getElementById('btn-hud-bomb')?.addEventListener('click', () => {
  if (inMatch && weapons) {
    weapons.throwBomb(playerPos);
    saveState();
  }
});
document.getElementById('btn-hud-keys')?.addEventListener('click', () => {
  document.getElementById('hud-keys-card')?.classList.toggle('hidden');
});

// Input Listeners
window.addEventListener('keydown', e => {
  if (touchModeActive && !isMobileDevice) disableTouchMode();
  if (inMatch && !matchEnded && !touchModeActive && (e.code === 'KeyP' || e.code === 'Escape')) {
    if (e.code === 'KeyP') {
      if (isPaused) {
        resumeFromOverlay();
      } else {
        if (document.pointerLockElement === canvas) document.exitPointerLock?.();
        wasPointerLocked = false;
        wasPausedMidMatch = true;
        cgGameplayStop();
        setPauseOverlay(true, '⏸️ MATCH PAUSED — CLICK TO RESUME');
      }
      return;
    }
    if (e.code === 'Escape' && document.pointerLockElement !== canvas) {
      if (!isPaused) {
        wasPausedMidMatch = true;
        cgGameplayStop();
        setPauseOverlay(true, '⏸️ MATCH PAUSED — CLICK TO RESUME');
      }
      return;
    }
  }
  keys[e.code] = true;
  if (!inMatch || isPaused) return;
  if (e.code === 'Space' && isGrounded) {
    velocityY = 7.5;
    isGrounded = false;
  }
  if (e.code === 'KeyR') weapons.reload();
  if (e.code === 'KeyH') healPlayer();
  if (e.code === 'KeyQ') cycleUnlockedWeapon();
  if (e.code === 'KeyC') document.getElementById('hud-keys-card')?.classList.toggle('hidden');
  if (e.code === 'KeyG') { weapons.throwBomb(playerPos); saveState(); }
  if (e.code === 'KeyE') {
    const ok = weapons.toggleShield();
    if (!ok && !weapons.shieldActive && weapons.shieldEnergy <= 15 && (gameState.shields || 0) <= 0) {
      showGameBanner('❌ No Shields! Buy 3x in Store (💵 500)');
    }
  }
  if (e.code === 'Digit1' && currentMode !== 'knife') {
    weapons.switchWeapon('gun');
    if (playerChar) playerChar.syncEquippedWeapon('gun');
    document.getElementById('btn-touch-reload')?.classList.remove('hidden');
  }
  if (e.code === 'Digit2') {
    weapons.switchWeapon('knife');
    if (playerChar) playerChar.syncEquippedWeapon('knife');
    document.getElementById('btn-touch-reload')?.classList.add('hidden');
  }
});
window.addEventListener('keyup', e => (keys[e.code] = false));
window.addEventListener('blur', () => {
  isFiring = false;
  isAiming = false;
  resetTouchInputs();
  for (const k in keys) keys[k] = false;
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    isFiring = false;
    isAiming = false;
    resetTouchInputs();
    for (const k in keys) keys[k] = false;
  }
});

window.addEventListener('touchstart', () => {
  lastTouchTime = performance.now();
  if (!touchModeActive) enableTouchMode();
}, { passive: true });

// Mobile Touch Joystick (Left Thumb)
const touchMoveZone = document.getElementById('touch-move-zone');
const joystickKnob = document.getElementById('joystick-knob');
if (touchMoveZone) {
  const updateJoystick = touch => {
    const rect = touchMoveZone.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = 38;
    let dx = touch.clientX - cx;
    let dy = touch.clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    touchMoveX = dx / maxR;
    touchMoveY = -dy / maxR;
    if (joystickKnob) joystickKnob.style.transform = `translate(${dx}px, ${dy}px)`;
  };

  touchMoveZone.addEventListener('touchstart', e => {
    if (!inMatch) return;
    e.preventDefault();
    if (moveTouchId === null && e.changedTouches.length > 0) {
      const t = e.changedTouches[0];
      moveTouchId = t.identifier;
      updateJoystick(t);
    }
  }, { passive: false });

  touchMoveZone.addEventListener('touchmove', e => {
    if (!inMatch || moveTouchId === null) return;
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (t.identifier === moveTouchId) {
        updateJoystick(t);
        break;
      }
    }
  }, { passive: false });

  const endMoveTouch = e => {
    for (const t of e.changedTouches) {
      if (t.identifier === moveTouchId) {
        moveTouchId = null;
        touchMoveX = 0;
        touchMoveY = 0;
        if (joystickKnob) joystickKnob.style.transform = 'translate(0px, 0px)';
        break;
      }
    }
  };
  touchMoveZone.addEventListener('touchend', endMoveTouch, { passive: true });
  touchMoveZone.addEventListener('touchcancel', endMoveTouch, { passive: true });
}

// Mobile Touch Aim Drag (Right Zone)
const touchLookZone = document.getElementById('touch-look-zone');
if (touchLookZone) {
  touchLookZone.addEventListener('touchstart', e => {
    if (!inMatch) return;
    e.preventDefault();
    if (lookTouchId === null && e.changedTouches.length > 0) {
      const t = e.changedTouches[0];
      lookTouchId = t.identifier;
      lookLastX = t.clientX;
      lookLastY = t.clientY;
    }
  }, { passive: false });

  touchLookZone.addEventListener('touchmove', e => {
    if (!inMatch || lookTouchId === null) return;
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (t.identifier === lookTouchId) {
        const dx = t.clientX - lookLastX;
        const dy = t.clientY - lookLastY;
        lookLastX = t.clientX;
        lookLastY = t.clientY;
        yaw -= dx * 0.0048;
        pitch = Math.max(-1.1, Math.min(1.1, pitch - dy * 0.0042));
        break;
      }
    }
  }, { passive: false });

  const endLookTouch = e => {
    for (const t of e.changedTouches) {
      if (t.identifier === lookTouchId) {
        lookTouchId = null;
        break;
      }
    }
  };
  touchLookZone.addEventListener('touchend', endLookTouch, { passive: true });
  touchLookZone.addEventListener('touchcancel', endLookTouch, { passive: true });
}

// Mobile Touch Action Buttons
const btnTouchFire = document.getElementById('btn-touch-fire');
if (btnTouchFire) {
  btnTouchFire.addEventListener('touchstart', e => {
    if (!inMatch) return;
    e.preventDefault();
    isFiring = true;
    performAttack();
  }, { passive: false });
  const endFire = () => { isFiring = false; };
  btnTouchFire.addEventListener('touchend', endFire, { passive: true });
  btnTouchFire.addEventListener('touchcancel', endFire, { passive: true });
}

const btnTouchAim = document.getElementById('btn-touch-aim');
if (btnTouchAim) {
  btnTouchAim.addEventListener('touchstart', e => {
    if (!inMatch) return;
    e.preventDefault();
    isAiming = !isAiming;
    btnTouchAim.classList.toggle('active', isAiming);
  }, { passive: false });
}

const btnTouchReload = document.getElementById('btn-touch-reload');
if (btnTouchReload) {
  btnTouchReload.addEventListener('touchstart', e => {
    if (!inMatch || !weapons) return;
    e.preventDefault();
    weapons.reload();
  }, { passive: false });
}

const btnTouchJump = document.getElementById('btn-touch-jump');
if (btnTouchJump) {
  btnTouchJump.addEventListener('touchstart', e => {
    if (!inMatch) return;
    e.preventDefault();
    if (isGrounded) {
      velocityY = 7.5;
      isGrounded = false;
    }
  }, { passive: false });
}

window.addEventListener('mousedown', e => {
  // Ignore synthetic mouse events fired right after touch on touchscreens
  if (performance.now() - lastTouchTime < 650) return;
  if (touchModeActive && !isMobileDevice) disableTouchMode();
  if (!inMatch || touchModeActive) return;
  const target = e.target;
  if (target && target.closest && target.closest('button, .hud-actions, .hud-keys-card, .touch-controls')) return;

  const hintEl = document.getElementById('click-to-play');
  if (hintEl && hintEl.style.display !== 'none') {
    resumeFromOverlay();
    return;
  }

  if (e.button === 2) {
    isAiming = true;
    return;
  }
  if (e.button === 0) {
    if (document.pointerLockElement !== canvas) lockPointer();
    isFiring = true;
    performAttack();
  }
});

window.addEventListener('mouseup', e => {
  if (e.button === 2) isAiming = false;
  if (e.button === 0) isFiring = false;
});

window.addEventListener('contextmenu', e => {
  if (inMatch) e.preventDefault();
});

window.addEventListener('mousemove', e => {
  if (inMatch && document.pointerLockElement === canvas) {
    yaw -= e.movementX * 0.0022;
    pitch = Math.max(-1.1, Math.min(1.1, pitch - e.movementY * 0.0022));
  }
});

function handleViewportResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  needsStaticRender = true;
  updateOrientationUI();
}
window.addEventListener('resize', handleViewportResize);
window.addEventListener('orientationchange', () => setTimeout(handleViewportResize, 120));

function setDomText(id, val) {
  if (hudCache[id] === val) return;
  hudCache[id] = val;
  const el = document.getElementById(id);
  if (el) el.innerText = val;
}

function setDomWidth(id, val) {
  if (hudCache[id] === val) return;
  hudCache[id] = val;
  const el = document.getElementById(id);
  if (el) el.style.width = val;
}

function setDomHtml(id, val) {
  if (hudCache[id] === val) return;
  hudCache[id] = val;
  const el = document.getElementById(id);
  if (el) el.innerHTML = val;
}

// Optional ?perf=1 diagnostic overlay (zero overhead during normal play)
const showPerfOverlay = window.location.search.includes('perf=1');
let perfEl = null;
let perfFrames = 0;
let perfLastReport = performance.now();
let perfLastFrameStart = performance.now();
let perfCpuAccum = 0;
if (showPerfOverlay) {
  perfEl = document.createElement('div');
  perfEl.id = 'perf-overlay';
  perfEl.style.cssText = 'position:fixed;top:62px;left:10px;z-index:99;background:rgba(0,0,0,0.78);color:#22c55e;font:700 12px/1.4 monospace;padding:6px 10px;border-radius:8px;border:1px solid #22c55e;pointer-events:none;';
  perfEl.textContent = 'PERF: measuring...';
  document.body.appendChild(perfEl);
}

// Main Game Loop
let lastTime = performance.now();
updateOrientationUI();
function animate(now) {
  requestAnimationFrame(animate);
  const frameStart = showPerfOverlay ? performance.now() : 0;
  const dt = Math.min((now - lastTime) / 1000, 0.05);
  lastTime = now;

  if (inMatch && !isPaused) {
    // Smoothly recover camera recoil & apply tactical RMB aim zoom
    recoilPitch = Math.max(0, recoilPitch - dt * 0.22);
    recoilYaw *= Math.max(0, 1 - dt * 10);

    const targetFov = isAiming && weapons.activeSlot === 'gun'
      ? (weapons.gunStats.id === 'sniper' ? 42 : 56)
      : 75;
    if (Math.abs(camera.fov - targetFov) > 0.1) {
      camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 12);
      camera.updateProjectionMatrix();
    }
    const aimActive = isAiming && weapons.activeSlot === 'gun';
    if (hudCache.aimClass !== aimActive) {
      hudCache.aimClass = aimActive;
      document.getElementById('crosshair')?.classList.toggle('aiming', aimActive);
    }

    // Continuous full-auto firing while holding LMB (semi-auto guns fire once per click)
    if (isFiring && weapons.activeSlot === 'gun' && !weapons.gunStats.semiAuto) {
      performAttack();
    }

    camera.rotation.order = 'YXZ';
    camera.rotation.y = yaw + recoilYaw;
    camera.rotation.x = Math.max(-1.15, Math.min(1.15, pitch + recoilPitch));

    _moveFwd.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    _moveRight.set(Math.cos(yaw), 0, -Math.sin(yaw));
    _moveVec.set(0, 0, 0);

    if (keys['KeyW'] || keys['ArrowUp']) _moveVec.add(_moveFwd);
    if (keys['KeyS'] || keys['ArrowDown']) _moveVec.sub(_moveFwd);
    if (keys['KeyD'] || keys['ArrowRight']) _moveVec.add(_moveRight);
    if (keys['KeyA'] || keys['ArrowLeft']) _moveVec.sub(_moveRight);
    if (Math.abs(touchMoveY) > 0.08) _moveVec.addScaledVector(_moveFwd, touchMoveY);
    if (Math.abs(touchMoveX) > 0.08) _moveVec.addScaledVector(_moveRight, touchMoveX);

    const rawMag = _moveVec.length();
    const isMoving = rawMag > 0.05;
    const isSprinting = Boolean(keys['ShiftLeft'] || keys['ShiftRight']) || Math.hypot(touchMoveX, touchMoveY) > 0.85;
    const speedMult = activePowerups.speed > 0 ? 1.35 : 1;
    const speed = (isSprinting ? 13.5 : 8.5) * speedMult;

    if (isMoving) {
      const moveScale = Math.min(1, rawMag);
      _moveVec.normalize().multiplyScalar(speed * moveScale * dt);
      playerPos.x += _moveVec.x;
      playerPos.z += _moveVec.z;
      if (isGrounded) {
        if (walkBobPhase === 0) walkBobPhase = Math.PI * 0.72;
        const prevStep = Math.floor(walkBobPhase / Math.PI);
        walkBobPhase += dt * (isSprinting ? 13 : 9) * (activePowerups.speed > 0 ? 1.2 : 1);
        const nextStep = Math.floor(walkBobPhase / Math.PI);
        if (nextStep > prevStep) {
          sfx.footstep(isSprinting);
        }
      }
    } else {
      walkBobPhase = 0;
    }
    resolveColliderXZ(playerPos, 0.55, colliders);

    // Jump & Gravity Physics
    if (!isGrounded || playerPos.y > 1.7) {
      velocityY -= 20 * dt;
      playerPos.y += velocityY * dt;
      if (playerPos.y <= 1.7) {
        playerPos.y = 1.7;
        velocityY = 0;
        isGrounded = true;
        sfx.footstep(true);
      }
    }

    // Third-Person Camera: Smooth shoulder aim glide + walk bob + camera shake + wall-collision safety
    const targetAimCam = (isAiming && weapons.activeSlot === 'gun') ? 1 : 0;
    aimCamBlend += (targetAimCam - aimCamBlend) * Math.min(1, dt * 12);
    camShake = Math.max(0, camShake - dt * 0.45);
    const bobY = (isMoving && isGrounded) ? Math.sin(walkBobPhase) * (isSprinting ? 0.042 : 0.022) : 0;
    const shakeX = camShake > 0 ? (Math.random() - 0.5) * camShake * 1.4 : 0;
    const shakeY = camShake > 0 ? (Math.random() - 0.5) * camShake * 1.4 : 0;

    _camOffset.set(
      0.78 - aimCamBlend * 0.30,
      0.58 - aimCamBlend * 0.18 + bobY,
      2.75 - aimCamBlend * 1.10
    ).applyAxisAngle(_yAxis, yaw);

    _camOrigin.set(playerPos.x, playerPos.y + 0.15, playerPos.z);
    _camDir.copy(_camOffset);
    const desiredCamDist = _camDir.length();
    if (desiredCamDist > 0.01 && wallMeshes.length > 0) {
      _camDir.divideScalar(desiredCamDist);
      camRay.set(_camOrigin, _camDir);
      camRay.far = desiredCamDist;
      const camHits = camRay.intersectObjects(wallMeshes, false);
      if (camHits.length > 0) {
        const safeDist = Math.max(0.55, camHits[0].distance - 0.25);
        _camOffset.copy(_camDir).multiplyScalar(safeDist);
      }
    }

    camera.position.set(
      playerPos.x + _camOffset.x + shakeX,
      playerPos.y + _camOffset.y + shakeY,
      playerPos.z + _camOffset.z
    );

    // Update 3D Player Character
    aimHoldTimer = Math.max(0, aimHoldTimer - dt);
    comboTimer = Math.max(0, comboTimer - dt);
    if (comboTimer <= 0) comboCount = 0;
    activePowerups.dmg = Math.max(0, activePowerups.dmg - dt);
    activePowerups.rapid = Math.max(0, activePowerups.rapid - dt);
    activePowerups.speed = Math.max(0, activePowerups.speed - dt);
    powerupSpawnTimer -= dt;
    if (powerupSpawnTimer <= 0) {
      powerupSpawnTimer = 18;
      if (pickups.length < 5) {
        const pTypes = ['dmg2x', 'rapid', 'speed'];
        const chosen = pTypes[Math.floor(Math.random() * pTypes.length)];
        const pSpot = new THREE.Vector3((Math.random() - 0.5) * 26, 0, (Math.random() - 0.5) * 26);
        resolveColliderXZ(pSpot, 0.8, colliders, 40);
        spawnPickup(pSpot, chosen);
      }
    }
    if (playerChar) {
      playerChar.update(dt, playerPos, yaw, isMoving, isAiming || isFiring || aimHoldTimer > 0, now);
    }

    weapons.update(
      dt,
      enemyMgr.entities,
      (e, d) => {
        camShake = Math.max(camShake, 0.16);
        damageEnemy(e, d * (activePowerups.dmg > 0 ? 2 : 1), 'blast');
      },
      colliders
    );
    enemyMgr.update(
      dt,
      playerPos,
      currentMode,
      colliders,
      wallMeshes,
      (dmg, attackerPos = null) => {
        const afterArmor = dmg * (1 - playerArmor);
        const finalDmg = weapons.shieldActive ? afterArmor * 0.15 : afterArmor;
        playerHp -= finalDmg;
        camShake = Math.max(camShake, weapons.shieldActive ? 0.025 : 0.075);
        if (attackerPos) showHitDirection(attackerPos);
        const flash = document.getElementById('damage-flash');
        flash.style.background = 'rgba(230, 57, 70, 0.35)';
        setTimeout(() => (flash.style.background = 'rgba(230, 57, 70, 0)'), 150);
        flash.classList.toggle('low-hp', playerHp > 0 && playerHp / playerMaxHp <= 0.35);
        if (playerHp <= 0) endMatch(false);
      },
      deadEnemy => {
        damageEnemy(deadEnemy, 0);
      },
      (muzzlePos, targetPt, isBossShot, color = null) => {
        const tracerColor = color !== null ? color : (isBossShot ? 0xf97316 : 0xef4444);
        weapons.fireVisuals(targetPt, muzzlePos, tracerColor, isBossShot ? 0.038 : 0.022);
      },
      now
    );

    // Update battlefield pickups (medkit / bomb / power-ups)
    for (let i = pickups.length - 1; i >= 0; i--) {
      const p = pickups[i];
      p.life -= dt;
      p.mesh.rotation.y += dt * (p.isPowerup ? 3.2 : 2.2);
      p.mesh.position.y = (p.isPowerup ? 0.72 : 0.45) + Math.sin(now * 0.005 + i) * 0.1;

      const dx = playerPos.x - p.mesh.position.x;
      const dz = playerPos.z - p.mesh.position.z;
      if (dx * dx + dz * dz < 2.2) {
        if (p.type === 'medkit') {
          if (playerHp >= playerMaxHp * 0.9) {
            gameState.medkits += 1;
            saveState();
            showGameBanner('💚 +1 Medkit Stored!');
          } else {
            const pickHeal = Math.max(30, Math.round(playerMaxHp * 0.3));
            playerHp = Math.min(playerMaxHp, playerHp + pickHeal);
            showGameBanner(`💚 +${pickHeal} HP Medkit!`);
          }
          const flash = document.getElementById('damage-flash');
          if (flash) flash.classList.toggle('low-hp', playerHp > 0 && playerHp / playerMaxHp <= 0.35);
          sfx.reward();
        } else if (p.type === 'bomb') {
          gameState.bombs += 1;
          showGameBanner('💣 +1 Frag Bomb!');
          saveState();
          sfx.reward();
        } else if (p.type === 'dmg2x') {
          activePowerups.dmg = 10;
          showGameBanner('⚡ 2X DAMAGE (10s)!');
          sfx.powerup();
        } else if (p.type === 'rapid') {
          activePowerups.rapid = 8;
          showGameBanner('🔥 RAPID FIRE (8s)!');
          sfx.powerup();
        } else if (p.type === 'speed') {
          activePowerups.speed = 10;
          showGameBanner('💨 SPEED BOOST (10s)!');
          sfx.powerup();
        }
        scene.remove(p.mesh);
        pickups.splice(i, 1);
      } else if (p.life <= 0) {
        scene.remove(p.mesh);
        pickups.splice(i, 1);
      }
    }

    // Update kill burst sparks
    for (let i = killSparks.length - 1; i >= 0; i--) {
      const s = killSparks[i];
      s.life -= dt;
      s.vel.y -= 14 * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      s.mesh.rotation.x += dt * 8;
      s.mesh.rotation.y += dt * 8;
      if (s.life <= 0) {
        scene.remove(s.mesh);
        s.mesh.material.dispose();
        killSparks.splice(i, 1);
      } else {
        s.mesh.material.opacity = s.life / s.maxLife;
      }
    }

    // Dirty-checked HUD updates (only write DOM when values change)
    const hpPct = Math.max(0, Math.min(100, (playerHp / Math.max(1, playerMaxHp)) * 100));
    setDomText('hud-kills', String(kills));
    setDomWidth('hp-fill', `${Math.round(hpPct * 10) / 10}%`);
    setDomText('hud-hp-text', `${Math.max(0, Math.ceil(playerHp))}/${playerMaxHp}`);
    setDomWidth('shield-fill', `${Math.round(weapons.shieldEnergy * 10) / 10}%`);
    setDomText('hud-weapon-name', weapons.activeSlot === 'knife' ? weapons.knifeStats.name : weapons.gunStats.name);
    setDomText(
      'hud-ammo',
      weapons.activeSlot === 'knife' ? 'MELEE' : weapons.reloading ? 'RELOADING...' : `${weapons.ammo} / ∞`
    );
    setDomText('hud-medkits', gameState.medkits > 0 ? String(gameState.medkits) : '💵 120');
    setDomText('hud-shields', String(gameState.shields || 0));
    setDomText('hud-bombs', String(gameState.bombs));

    setDomHtml(
      'btn-hud-next-gun',
      weapons.activeSlot === 'knife' ? '🔄 Next Blade <kbd>Q</kbd>' : '🔄 Next Gun <kbd>Q</kbd>'
    );
    if (currentMode !== 'knife') {
      setDomHtml(
        'btn-hud-slot',
        weapons.activeSlot === 'knife' ? '🔫 Gun <kbd>1</kbd>' : '🗡️ Blade <kbd>2</kbd>'
      );
    }

    // Smart context action prompt so player always knows what to press
    let promptHtml = '';
    let promptClass = 'smart-prompt hidden';
    const hpRatio = playerHp / Math.max(1, playerMaxHp);
    if (playerHp > 0 && hpRatio <= 0.45) {
      const healAmt = Math.max(40, Math.round(playerMaxHp * 0.35));
      promptHtml = `⚠️ LOW HP! Press <kbd>H</kbd> to Heal (+${healAmt} HP)`;
      promptClass = 'smart-prompt danger';
    } else if (weapons.activeSlot === 'gun' && weapons.ammo === 0 && !weapons.reloading) {
      promptHtml = '⚠️ Empty Mag! Press <kbd>R</kbd> to Reload';
      promptClass = 'smart-prompt';
    } else if (hpRatio <= 0.70 && !weapons.shieldActive && (weapons.shieldEnergy > 35 || (gameState.shields || 0) > 0)) {
      promptHtml = '🛡️ Taking Fire! Press <kbd>E</kbd> for Shield';
      promptClass = 'smart-prompt';
    }
    if (hudCache.promptClass !== promptClass || hudCache.promptHtml !== promptHtml) {
      hudCache.promptClass = promptClass;
      hudCache.promptHtml = promptHtml;
      const promptEl = document.getElementById('smart-prompt');
      if (promptEl) {
        if (promptHtml) promptEl.innerHTML = promptHtml;
        promptEl.className = promptClass;
      }
    }

    if (currentMode === 'boss') {
      const boss = enemyMgr.entities.find(e => e.isBoss);
      if (boss) {
        setDomWidth('boss-hp-fill', `${(boss.hp / boss.maxHp) * 100}%`);
      }
    }

    // Active Power-Up HUD Badges
    const pwrParts = [];
    if (activePowerups.dmg > 0) pwrParts.push(`<div class="powerup-pill dmg">⚡ 2X DMG ${Math.ceil(activePowerups.dmg)}s</div>`);
    if (activePowerups.rapid > 0) pwrParts.push(`<div class="powerup-pill rapid">🔥 RAPID ${Math.ceil(activePowerups.rapid)}s</div>`);
    if (activePowerups.speed > 0) pwrParts.push(`<div class="powerup-pill speed">💨 SPEED ${Math.ceil(activePowerups.speed)}s</div>`);
    setDomHtml('powerup-bar', pwrParts.join(''));

    drawMiniRadar();
    renderer.render(scene, camera);

    // Auto-adapt pixel ratio if sustained FPS dips on slower devices
    adaptiveFrames += 1;
    adaptiveTimeAccum += dt;
    if (adaptiveFrames >= 45) {
      const avgFps = adaptiveFrames / Math.max(0.001, adaptiveTimeAccum);
      if (avgFps < 28 && currentPixelRatio > 0.85) {
        currentPixelRatio = 0.85;
        renderer.setPixelRatio(currentPixelRatio);
      } else if (avgFps < 44 && currentPixelRatio > 1.0) {
        currentPixelRatio = 1.0;
        renderer.setPixelRatio(currentPixelRatio);
      }
      adaptiveFrames = 0;
      adaptiveTimeAccum = 0;
    }
  } else if (inMatch && isPaused) {
    renderer.render(scene, camera);
  } else if (needsStaticRender) {
    needsStaticRender = false;
    renderer.render(scene, camera);
  }

  if (showPerfOverlay && perfEl) {
    perfFrames += 1;
    perfCpuAccum += performance.now() - frameStart;
    if (now - perfLastReport >= 500) {
      const fps = Math.round((perfFrames * 1000) / (now - perfLastReport));
      const avgCpu = (perfCpuAccum / perfFrames).toFixed(1);
      const info = renderer.info.render;
      perfEl.textContent = `FPS:${fps} | CPU:${avgCpu}ms | Calls:${info.calls} | Tris:${info.triangles} | DPR:${renderer.getPixelRatio().toFixed(2)} | Ents:${enemyMgr.entities.length}`;
      perfFrames = 0;
      perfCpuAccum = 0;
      perfLastReport = now;
    }
  }
}
animate(performance.now());
