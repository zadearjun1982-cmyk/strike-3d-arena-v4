import * as THREE from 'three';
import {
  loadGlbClone,
  normalizeCharacterModel,
  normalizeWeaponModel,
  styleWeaponMaterial,
  resolveColliderXZ,
  findMixamoBones,
  buildHumanArmySoldier,
  applyArmyWeaponPose,
  disposeObjectTree
} from './models.js';

function markShared(res) {
  res.userData.sharedResource = true;
  return res;
}

const SHARED_TEMP_CAPSULE_GEO = markShared(new THREE.CapsuleGeometry(0.38, 1.0, 4, 8));
const SHARED_BLADE_GEO = markShared(new THREE.BoxGeometry(0.035, 0.07, 0.48));
const SHARED_RECEIVER_GEO = markShared(new THREE.BoxGeometry(0.07, 0.11, 0.65));
const SHARED_BARREL_GEO = markShared(new THREE.CylinderGeometry(0.022, 0.022, 0.45, 8));
const SHARED_HP_BG_GEO = markShared(new THREE.PlaneGeometry(0.91, 0.14));
const SHARED_HP_FILL_GEO = markShared(new THREE.PlaneGeometry(0.85, 0.09));
const SHARED_BOSS_HP_BG_GEO = markShared(new THREE.PlaneGeometry(1.91, 0.14));
const SHARED_BOSS_HP_FILL_GEO = markShared(new THREE.PlaneGeometry(1.85, 0.09));
const SHARED_HP_BG_MAT = markShared(new THREE.MeshBasicMaterial({ color: 0x0f172a, side: THREE.DoubleSide }));

// Lightweight invisible raycast hitboxes so shots test 1-2 primitives per enemy instead of high-poly GLB meshes
const HITBOX_MAT = markShared(new THREE.MeshBasicMaterial({ visible: false }));
const BODY_HITBOX_GEO = markShared(new THREE.CylinderGeometry(0.42, 0.42, 1.38, 8));
const HEAD_HITBOX_GEO = markShared(new THREE.SphereGeometry(0.26, 8, 6));
const BOSS_HITBOX_GEO = markShared(new THREE.CylinderGeometry(1.15, 1.15, 3.8, 8));

const _vOrigin = new THREE.Vector3();
const _vTarget = new THREE.Vector3();
const _vDir = new THREE.Vector3();
const _vSep = new THREE.Vector3();
const _vSide = new THREE.Vector3();
const _vPush = new THREE.Vector3();
const _vMuzzleTmp = new THREE.Vector3();
const _vAimTmp = new THREE.Vector3();

export class EnemyManager {
  constructor(scene) {
    this.scene = scene;
    this.entities = [];
    this.waveId = 0;
    this.losRay = new THREE.Raycaster();
  }

  removeEntity(entity) {
    if (!entity) return;
    if (entity.mixer) entity.mixer.stopAllAction();
    if (entity.laserLine) {
      this.scene.remove(entity.laserLine);
      entity.laserLine.geometry.dispose();
      entity.laserLine.material.dispose();
      entity.laserLine = null;
    }
    this.scene.remove(entity.mesh);
    disposeObjectTree(entity.mesh);
    const idx = this.entities.indexOf(entity);
    if (idx !== -1) this.entities.splice(idx, 1);
  }

  getRaycastTargets() {
    const targets = [];
    for (let i = 0; i < this.entities.length; i++) {
      const e = this.entities[i];
      if (e.isAlly) continue;
      if (e.bodyHitbox) targets.push(e.bodyHitbox);
      if (e.headHitbox) targets.push(e.headHitbox);
    }
    return targets;
  }

  clear() {
    this.waveId += 1;
    while (this.entities.length > 0) {
      this.removeEntity(this.entities[this.entities.length - 1]);
    }
  }

  pickSpreadSpawn(usedPositions, minDistFromPlayer, minDistBetween, colliders, zone = 'any') {
    const playerSpawn = new THREE.Vector3(0, 0, 25);
    let best = new THREE.Vector3(0, 0, -25);

    for (let attempt = 0; attempt < 40; attempt++) {
      let x = (Math.random() - 0.5) * 76;
      let z = (Math.random() - 0.5) * 76;

      if (zone === 'ally') {
        x = (Math.random() - 0.5) * 32;
        z = 12 + Math.random() * 20;
      } else if (zone === 'enemy_north') {
        x = (Math.random() - 0.5) * 72;
        z = -38 + Math.random() * 28;
      }

      const candidate = new THREE.Vector3(x, 0, z);
      resolveColliderXZ(candidate, 0.9, colliders, 45);

      if (candidate.distanceTo(playerSpawn) < minDistFromPlayer) continue;

      const tooClose = usedPositions.some(p => p.distanceTo(candidate) < minDistBetween);
      if (!tooClose) {
        usedPositions.push(candidate);
        return candidate;
      }
      best = candidate;
    }

    usedPositions.push(best);
    return best;
  }

  spawnWave(mode, level = 1, colliders = [], preserveAllies = false) {
    let keptAllies = [];
    if (preserveAllies) {
      keptAllies = this.entities.filter(e => e.isAlly);
      this.entities.filter(e => !e.isAlly).forEach(e => {
        if (e.mixer) e.mixer.stopAllAction();
        this.scene.remove(e.mesh);
        disposeObjectTree(e.mesh);
      });
      this.entities = [...keptAllies];
    } else {
      this.clear();
    }

    const activeWave = this.waveId;
    const weaponSlot = mode === 'knife' ? 'knife' : 'gun';
    const usedPositions = keptAllies.map(a => a.mesh.position.clone());

    if (mode === 'boss') {
      const hp = 850 + (level - 1) * 650;
      const minionCount = 2 + Math.min(4, level);
      const bossPos = new THREE.Vector3(5.5, 0, -11);
      resolveColliderXZ(bossPos, 1.2, colliders);
      usedPositions.push(bossPos);
      this.createSoldier({
        isBoss: true,
        isAlly: false,
        level,
        hp,
        speed: 3.5 + level * 0.14,
        pos: [bossPos.x, 0, bossPos.z],
        activeWave,
        weaponSlot
      });

      for (let i = 0; i < minionCount; i++) {
        const p = this.pickSpreadSpawn(usedPositions, 18, 9, colliders, 'enemy_north');
        this.createSoldier({
          isBoss: false,
          isAlly: false,
          level,
          hp: 80 + level * 12,
          speed: 4.5 + level * 0.1,
          pos: [p.x, 0, p.z],
          activeWave,
          weaponSlot
        });
      }
      return;
    }

    if (mode === 'team') {
      const targetAllies = Math.min(4, 2 + Math.floor(level / 4));
      const missingAllies = Math.max(0, targetAllies - keptAllies.length);
      const enemyCount = targetAllies + 2;

      for (let i = 0; i < missingAllies; i++) {
        const p = this.pickSpreadSpawn(usedPositions, 4, 6, colliders, 'ally');
        this.createSoldier({
          isBoss: false,
          isAlly: true,
          level,
          hp: 125 + level * 6,
          speed: 4.8,
          pos: [p.x, 0, p.z],
          activeWave,
          weaponSlot
        });
      }

      for (let i = 0; i < enemyCount; i++) {
        const isElite = i === 0;
        const role = (!isElite && mode !== 'knife' && level >= 2 && i === enemyCount - 1)
          ? 'sniper'
          : (!isElite && i % 2 === 1) ? 'rusher' : 'rifleman';
        const p = this.pickSpreadSpawn(usedPositions, 22, 10, colliders, 'enemy_north');
        const baseHp = (isElite ? 120 : role === 'rusher' ? 62 : role === 'sniper' ? 68 : 75) + level * 8;
        const baseSpd = (isElite ? 5.1 : role === 'rusher' ? 5.7 : role === 'sniper' ? 3.8 : 4.4) + level * 0.08;
        this.createSoldier({
          isBoss: false,
          isElite,
          role,
          isAlly: false,
          level,
          hp: baseHp,
          speed: baseSpd,
          pos: [p.x, 0, p.z],
          activeWave,
          weaponSlot
        });
      }
      return;
    }

    // Alone & Knife modes: spread enemies across arena with Elite, Rusher & Sniper roles
    const total = 5 + Math.min(7, Math.floor(level / 3));
    for (let i = 0; i < total; i++) {
      const isMiniBoss = mode === 'alone' && (level % 5 === 0) && i === 0;
      const isElite = !isMiniBoss && i === 1;
      const role = (isMiniBoss || isElite)
        ? 'rifleman'
        : (mode !== 'knife' && level >= 2 && i === 2)
          ? 'sniper'
          : (i % 3 === 0) ? 'rusher' : 'rifleman';
      const p = this.pickSpreadSpawn(usedPositions, 20, 11, colliders, 'any');
      const baseHp = isMiniBoss
        ? 380 + level * 22
        : (isElite ? 120 : role === 'rusher' ? 60 : role === 'sniper' ? 65 : 75) + level * 7;
      const baseSpd = (mode === 'knife' ? 5.6 : role === 'rusher' ? 5.6 : role === 'sniper' ? 3.7 : 4.4)
        + (isElite ? 0.6 : 0)
        + Math.min(1.6, level * 0.05);

      this.createSoldier({
        isBoss: isMiniBoss,
        isElite,
        role,
        isAlly: false,
        level,
        hp: baseHp,
        speed: baseSpd,
        pos: [p.x, 0, p.z],
        activeWave,
        weaponSlot
      });
    }
  }

  createSoldier({ isBoss, isElite = false, role = 'rifleman', isAlly, level = 1, hp, speed, pos, activeWave, weaponSlot = 'gun' }) {
    const root = new THREE.Group();
    const s = isBoss ? 2.1 : isElite ? 1.2 : 1.1;

    const tempMesh = new THREE.Mesh(
      SHARED_TEMP_CAPSULE_GEO,
      new THREE.MeshStandardMaterial({ color: isBoss ? 0x9a3412 : isAlly ? 0x1d4ed8 : 0x7f1d1d, roughness: 0.8 })
    );
    tempMesh.scale.setScalar(s);
    tempMesh.position.y = 0.9 * s;
    root.add(tempMesh);

    const weaponMount = new THREE.Group();
    weaponMount.position.set(0.21, 1.12, -0.24);
    root.add(weaponMount);

    const fallbackGun = new THREE.Group();
    if (weaponSlot === 'knife') {
      const blade = new THREE.Mesh(
        SHARED_BLADE_GEO,
        new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.5, roughness: 0.35 })
      );
      blade.position.z = -0.2;
      fallbackGun.add(blade);
    } else {
      const receiver = new THREE.Mesh(
        SHARED_RECEIVER_GEO,
        new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.4, roughness: 0.45 })
      );
      receiver.position.z = -0.22;
      const barrel = new THREE.Mesh(
        SHARED_BARREL_GEO,
        new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.5, roughness: 0.35 })
      );
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 0.02, -0.58);
      fallbackGun.add(receiver, barrel);
    }
    weaponMount.add(fallbackGun);

    root.position.set(pos[0], 0, pos[2]);
    this.scene.add(root);

    let bodyHitbox = null;
    let headHitbox = null;
    if (!isAlly) {
      if (isBoss) {
        bodyHitbox = new THREE.Mesh(BOSS_HITBOX_GEO, HITBOX_MAT);
        bodyHitbox.position.set(0, 1.9, 0);
        root.add(bodyHitbox);
      } else {
        const hitScale = isElite ? 1.09 : 1;
        bodyHitbox = new THREE.Mesh(BODY_HITBOX_GEO, HITBOX_MAT);
        bodyHitbox.scale.setScalar(hitScale);
        bodyHitbox.position.set(0, 0.70 * hitScale, 0);
        headHitbox = new THREE.Mesh(HEAD_HITBOX_GEO, HITBOX_MAT);
        headHitbox.scale.setScalar(hitScale);
        headHitbox.position.set(0, 1.58 * hitScale, 0);
        root.add(bodyHitbox, headHitbox);
      }
    }

    let hpBar = null;
    let hpFill = null;
    if (!isAlly) {
      hpBar = new THREE.Group();
      hpBar.userData.noRaycast = true;
      const bg = new THREE.Mesh(
        isBoss ? SHARED_BOSS_HP_BG_GEO : SHARED_HP_BG_GEO,
        SHARED_HP_BG_MAT
      );
      bg.userData.noRaycast = true;
      hpFill = new THREE.Mesh(
        isBoss ? SHARED_BOSS_HP_FILL_GEO : SHARED_HP_FILL_GEO,
        new THREE.MeshBasicMaterial({
          color: isBoss ? 0xf97316 : isElite ? 0xfbbf24 : role === 'sniper' ? 0xc084fc : role === 'rusher' ? 0xfb7185 : 0xef4444,
          side: THREE.DoubleSide
        })
      );
      hpFill.userData.noRaycast = true;
      hpFill.position.z = 0.01;
      hpBar.add(bg, hpFill);
      hpBar.position.set(0, isBoss ? 4.2 : isElite ? 2.38 : 2.15, 0);
      hpBar.visible = isBoss;
      root.add(hpBar);
    }

    let laserLine = null;
    if (!isBoss && !isAlly && role === 'sniper' && weaponSlot !== 'knife') {
      const laserGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(),
        new THREE.Vector3(0, 0, -1)
      ]);
      const laserMat = new THREE.LineBasicMaterial({ color: 0xff1e56, transparent: true, opacity: 0.78 });
      laserLine = new THREE.Line(laserGeo, laserMat);
      laserLine.visible = false;
      laserLine.frustumCulled = false;
      this.scene.add(laserLine);
    }

    const entity = {
      mesh: root,
      weaponMount,
      bodyHitbox,
      headHitbox,
      hpBar,
      hpFill,
      laserLine,
      hitFlashTimer: 0,
      staggerTimer: 0,
      bones: {},
      mixer: null,
      runAction: null,
      animBlend: 0,
      aimBlend: 0,
      losTimer: Math.random() * 0.14,
      losCached: true,
      weaponSlot,
      role,
      isBoss,
      isElite,
      isAlly,
      level,
      hp,
      maxHp: hp,
      speed,
      radius: isBoss ? 0.95 : 0.55,
      strafeDir: Math.random() < 0.5 ? -1 : 1,
      strafeTimer: 1.2 + Math.random() * 1.5,
      attackCooldown: 1.5 + Math.random() * 1.5,
      burstCooldown: 5.5
    };
    if (bodyHitbox) bodyHitbox.userData = { enemyRef: entity, isHead: false };
    if (headHitbox) headHitbox.userData = { enemyRef: entity, isHead: true };
    this.entities.push(entity);

    const modelPath = (isBoss && !isAlly)
      ? './Assets/images/boss.glb'
      : './Assets/images/hero.glb';

    const targetHeight = isBoss ? 3.8 : isElite ? 2.02 : 1.85;

    loadGlbClone(modelPath)
      .then(gltf => {
        if (this.waveId !== activeWave || !this.entities.includes(entity)) return;
        root.remove(tempMesh);
        tempMesh.material.dispose();
        const model = gltf.scene;
        normalizeCharacterModel(model, targetHeight, Math.PI);

        if (isBoss && !isAlly) {
          model.traverse(child => {
            if (child.isMesh) {
              child.material = new THREE.MeshStandardMaterial({
                color: 0xd97706,
                emissive: 0xea580c,
                emissiveIntensity: 0.45,
                metalness: 0.4,
                roughness: 0.42
              });
            }
          });
        } else {
          entity.bones = findMixamoBones(model);
          const styleKey = isAlly ? 'ally' : isElite ? 'elite' : 'enemy';
          buildHumanArmySoldier(model, entity.bones, styleKey);
        }

        root.add(model);

        if (gltf.animations.length > 0) {
          entity.mixer = new THREE.AnimationMixer(model);
          entity.runAction = entity.mixer.clipAction(gltf.animations[0]);
          entity.runAction.play();
          entity.runAction.setEffectiveWeight(0);
          entity.mixer.update(0);
        }

        if (!isBoss) {
          const wPath = weaponSlot === 'knife'
            ? './Assets/images/Weapons/Knief/m9_knife 1.glb'
            : role === 'sniper'
              ? './Assets/images/Weapons/Guns/gun1.glb'
              : role === 'rusher'
                ? './Assets/images/Weapons/Guns/gun2.glb'
                : './Assets/images/Weapons/Guns/gun3.glb';
          const wLen = weaponSlot === 'knife' ? 0.48 : role === 'sniper' ? 1.35 : 1.1;
          loadGlbClone(wPath).then(wg => {
            if (this.waveId !== activeWave || !this.entities.includes(entity)) return;
            normalizeWeaponModel(
              wg.scene,
              wLen,
              weaponSlot === 'knife' ? [0, Math.PI / 2, 0] : [0, -Math.PI / 2, 0]
            );
            styleWeaponMaterial(wg.scene, 0xcbd5e1);
            weaponMount.remove(fallbackGun);
            disposeObjectTree(fallbackGun);
            weaponMount.add(wg.scene);
          }).catch(() => {});

          applyArmyWeaponPose({
            root,
            bones: entity.bones,
            weaponMount,
            slot: weaponSlot,
            isMoving: false,
            aimBlend: 0
          });
        }
      })
      .catch(err => {
        console.warn('Model fallback active for:', modelPath, err);
      });
  }

  hasLineOfSight(fromPos, toPos, wallMeshes) {
    if (!wallMeshes || wallMeshes.length === 0) return true;
    _vOrigin.copy(fromPos);
    _vOrigin.y = 1.35;
    _vTarget.copy(toPos);
    _vTarget.y = 1.3;
    _vDir.subVectors(_vTarget, _vOrigin);
    const maxDist = _vDir.length();
    if (maxDist < 0.2) return true;
    _vDir.divideScalar(maxDist);

    this.losRay.set(_vOrigin, _vDir);
    this.losRay.far = maxDist;
    const wallHits = this.losRay.intersectObjects(wallMeshes, false);
    return wallHits.length === 0;
  }

  findNearestEnemy(fromPos) {
    let best = null;
    let bestDist = Infinity;
    for (const x of this.entities) {
      if (x.isAlly) continue;
      const d = fromPos.distanceTo(x.mesh.position);
      if (d < bestDist) {
        bestDist = d;
        best = x;
      }
    }
    return best;
  }

  findNearestTargetForEnemy(enemy, playerPos) {
    let bestPos = playerPos;
    let bestEntity = null;
    let bestDist = enemy.mesh.position.distanceTo(playerPos);
    for (const x of this.entities) {
      if (!x.isAlly) continue;
      const d = enemy.mesh.position.distanceTo(x.mesh.position);
      if (d < bestDist) {
        bestDist = d;
        bestPos = x.mesh.position;
        bestEntity = x;
      }
    }
    return { targetPos: bestPos, targetEntity: bestEntity, dist: bestDist };
  }

  triggerHitFlash(entity, attackerPos = null) {
    if (!entity || !entity.mesh) return;
    entity.hitFlashTimer = 0.1;
    entity.staggerTimer = entity.isBoss ? 0.04 : 0.14;
    entity.mesh.traverse(child => {
      if (!child.isMesh || !child.material) return;
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const mat of mats) {
        if (mat && !mat.userData?.sharedResource && (mat.isMeshStandardMaterial || mat.isMeshLambertMaterial)) {
          mat.emissive.setHex(0xff5500);
          mat.emissiveIntensity = 0.72;
        }
      }
    });
    if (attackerPos && !entity.isBoss) {
      _vPush.subVectors(entity.mesh.position, attackerPos);
      _vPush.y = 0;
      const pushLenSq = _vPush.lengthSq();
      if (pushLenSq > 0.001) {
        _vPush.multiplyScalar(0.22 / Math.sqrt(pushLenSq));
        entity.mesh.position.add(_vPush);
      }
    }
  }

  update(dt, playerPos, mode, colliders, wallMeshes, onDamagePlayer, onEnemyDie, onEnemyShoot, nowMs = performance.now()) {
    this._tickCount = (this._tickCount || 0) + 1;
    const snapshot = [...this.entities];
    for (let idx = 0; idx < snapshot.length; idx++) {
      const e = snapshot[idx];
      if (!this.entities.includes(e)) continue;

      if (e.hitFlashTimer > 0) {
        e.hitFlashTimer -= dt;
        if (e.hitFlashTimer <= 0) {
          e.mesh.traverse(child => {
            if (!child.isMesh || !child.material) return;
            const mats = Array.isArray(child.material) ? child.material : [child.material];
            for (const mat of mats) {
              if (mat && !mat.userData?.sharedResource && (mat.isMeshStandardMaterial || mat.isMeshLambertMaterial)) {
                mat.emissive.setHex(e.isBoss ? 0xea580c : 0x000000);
                mat.emissiveIntensity = e.isBoss ? 0.45 : 0;
              }
            }
          });
        }
      }

      if (e.hpBar && e.hpFill) {
        const showBar = e.isBoss || e.hp < e.maxHp;
        e.hpBar.visible = showBar;
        if (showBar) {
          e.hpFill.scale.x = Math.max(0.01, e.hp / e.maxHp);
          e.hpBar.lookAt(playerPos.x, e.hpBar.position.y, playerPos.z);
        }
      }

      let targetPos = playerPos;
      let targetEntity = null;
      if (e.isAlly) {
        const foe = this.findNearestEnemy(e.mesh.position);
        if (!foe) {
          if (e.mixer && e.runAction) {
            e.animBlend = 0;
            e.runAction.setEffectiveWeight(0);
            e.mixer.update(0);
          }
          if (!e.isBoss) {
            e.aimBlend = 0;
            applyArmyWeaponPose({
              root: e.mesh,
              bones: e.bones,
              weaponMount: e.weaponMount,
              slot: e.weaponSlot,
              isMoving: false,
              aimBlend: 0,
              nowMs
            });
          }
          continue;
        }
        targetPos = foe.mesh.position;
        targetEntity = foe;
      } else {
        const nearest = this.findNearestTargetForEnemy(e, playerPos);
        targetPos = nearest.targetPos;
        targetEntity = nearest.targetEntity;
      }

      _vDir.subVectors(targetPos, e.mesh.position);
      _vDir.y = 0;
      const dist = _vDir.length();
      e.losTimer -= dt;
      if (e.losTimer <= 0) {
        e.losTimer = 0.14;
        e.losCached = this.hasLineOfSight(e.mesh.position, targetPos, wallMeshes);
      }
      const canSeeTarget = e.losCached;
      let isEnemyMoving = false;

      if (e.staggerTimer > 0) e.staggerTimer = Math.max(0, e.staggerTimer - dt);
      const moveSpeed = e.staggerTimer > 0 ? e.speed * 0.28 : e.speed;

      if (dist > 0.1) {
        e.mesh.lookAt(targetPos.x, 0, targetPos.z);
        e.mesh.rotateY(Math.PI);

        const stopRange = mode === 'knife'
          ? 1.8
          : e.isBoss
            ? 11
            : e.role === 'sniper'
              ? 22
              : e.role === 'rusher'
                ? 4.2
                : 9;
        _vDir.divideScalar(dist);

        // Advance if out of range OR blocked by cover wall so soldiers flank around bunkers
        if (dist > stopRange || (!canSeeTarget && dist > 2.5)) {
          isEnemyMoving = true;
          e.mesh.position.addScaledVector(_vDir, moveSpeed * dt);
        }

        // Combat strafe weave when in range so enemies don't stand like easy targets
        if (dist <= stopRange + 5 && mode !== 'knife' && e.role !== 'sniper') {
          e.strafeTimer -= dt;
          if (e.strafeTimer <= 0) {
            e.strafeDir *= -1;
            e.strafeTimer = 1.0 + Math.random() * 1.4;
          }
          _vSide.set(-_vDir.z * e.strafeDir, 0, _vDir.x * e.strafeDir);
          e.mesh.position.addScaledVector(_vSide, moveSpeed * 0.52 * dt);
          isEnemyMoving = true;
        }
      }

      // Keep soldiers spread out so they never stack into one spot
      for (const other of this.entities) {
        if (other === e) continue;
        _vSep.subVectors(e.mesh.position, other.mesh.position);
        _vSep.y = 0;
        const dSq = _vSep.lengthSq();
        const minSep = e.radius + other.radius + 1.15;
        if (dSq > 1e-6 && dSq < minSep * minSep) {
          const d = Math.sqrt(dSq);
          _vSep.multiplyScalar(((minSep - d) * Math.min(1, dt * 6)) / d);
          e.mesh.position.add(_vSep);
        }
      }
      resolveColliderXZ(e.mesh.position, e.radius, colliders);

      const attackRange = mode === 'knife' ? 2.5 : e.isBoss ? 30 : e.role === 'sniper' ? 38 : 22;
      const isInFireStance = dist <= attackRange && canSeeTarget;
      const farOrSettled = dist > 20 || (!isEnemyMoving && Math.abs(e.aimBlend - (isInFireStance ? 1 : 0)) < 0.015);
      const shouldUpdatePoseThisFrame = !farOrSettled || ((this._tickCount + idx) % 2 === 0);

      if (e.mixer && e.runAction) {
        const targetBlend = isEnemyMoving ? 1 : 0;
        e.animBlend += (targetBlend - e.animBlend) * Math.min(1, dt * 12);
        if (e.animBlend < 0.01 && !isEnemyMoving) e.animBlend = 0;
        if (shouldUpdatePoseThisFrame) {
          e.runAction.setEffectiveWeight(e.animBlend);
          e.mixer.update((isEnemyMoving || e.animBlend > 0.02) ? (farOrSettled ? dt * 2 : dt) : 0);
        }
      }

      if (!e.isBoss) {
        const targetAim = isInFireStance ? 1 : 0;
        e.aimBlend += (targetAim - e.aimBlend) * Math.min(1, dt * 10);
        if (shouldUpdatePoseThisFrame) {
          applyArmyWeaponPose({
            root: e.mesh,
            bones: e.bones,
            weaponMount: e.weaponMount,
            slot: e.weaponSlot,
            isMoving: isEnemyMoving,
            aimBlend: e.aimBlend,
            nowMs
          });
        }
      }

      // Boss special heavy burst attack every ~5.5s when player is visible
      if (e.isBoss && !e.isAlly && canSeeTarget && dist <= 34) {
        e.burstCooldown -= dt;
        if (e.burstCooldown <= 0) {
          e.burstCooldown = Math.max(4.0, 5.8 - e.level * 0.2);
          _vMuzzleTmp.copy(e.mesh.position).add(_vAimTmp.set(0, 2.2, 0));
          for (let b = -1; b <= 1; b++) {
            const spreadTarget = targetPos.clone().add(_vAimTmp.set(b * 1.1, 1.2, (Math.random() - 0.5) * 0.8));
            if (onEnemyShoot) onEnemyShoot(_vMuzzleTmp, spreadTarget, true);
          }
          if (targetEntity) {
            targetEntity.hp -= 18;
          } else {
            onDamagePlayer(12 + e.level, e.mesh.position);
          }
        }
      }

      e.attackCooldown -= dt;
      if (e.laserLine) {
        const showLaser = isInFireStance && e.attackCooldown <= 0.78 && e.attackCooldown > 0;
        e.laserLine.visible = showLaser;
        if (showLaser) {
          e.weaponMount.getWorldPosition(_vMuzzleTmp);
          const posAttr = e.laserLine.geometry.attributes.position;
          posAttr.setXYZ(0, _vMuzzleTmp.x, _vMuzzleTmp.y, _vMuzzleTmp.z);
          posAttr.setXYZ(1, targetPos.x, 1.25, targetPos.z);
          posAttr.needsUpdate = true;
        }
      }

      if (e.attackCooldown <= 0 && isInFireStance) {
        if (e.isBoss) {
          _vMuzzleTmp.copy(e.mesh.position).add(_vAimTmp.set(0, 2.1, 0));
        } else {
          e.weaponMount.getWorldPosition(_vMuzzleTmp);
        }

        if (e.isAlly && targetEntity) {
          if (mode !== 'knife' && onEnemyShoot) {
            onEnemyShoot(_vMuzzleTmp, targetPos.clone().add(_vAimTmp.set(0, 1.2, 0)), false, 0x38bdf8);
          }
          targetEntity.hp -= 10;
          e.attackCooldown = 1.3;
          if (targetEntity.hp <= 0) {
            if (onEnemyDie) onEnemyDie(targetEntity);
            else this.removeEntity(targetEntity);
          }
        } else if (!e.isAlly) {
          // Enemies fire visible red tracers with fair, exciting combat pacing
          const baseAcc = e.role === 'sniper' ? 0.58 : e.role === 'rusher' ? 0.30 : 0.34;
          const accuracy = Math.min(0.76, baseAcc + e.level * 0.03);
          const hitsTarget = mode === 'knife' ? true : Math.random() < accuracy;
          const aimPoint = targetPos.clone().add(_vAimTmp.set(
            hitsTarget ? 0 : (Math.random() - 0.5) * 2.8,
            1.25 + (hitsTarget ? 0 : (Math.random() - 0.5) * 0.8),
            hitsTarget ? 0 : (Math.random() - 0.5) * 2.8
          ));
          if (mode !== 'knife' && onEnemyShoot) {
            onEnemyShoot(_vMuzzleTmp, aimPoint, e.isBoss || e.role === 'sniper', e.role === 'sniper' ? 0xc084fc : null);
          }

          if (hitsTarget) {
            const baseDmg = e.isBoss
              ? (12 + Math.floor(e.level * 1.5))
              : e.role === 'sniper'
                ? (13 + Math.floor(e.level * 0.7))
                : (e.isElite ? 8 : 5) + Math.floor(e.level * 0.5);
            if (targetEntity) {
              targetEntity.hp -= baseDmg;
              if (targetEntity.hp <= 0) {
                this.removeEntity(targetEntity);
              }
            } else {
              onDamagePlayer(baseDmg, e.mesh.position);
            }
          }

          e.attackCooldown = e.isBoss
            ? Math.max(1.2, 1.8 - e.level * 0.06)
            : e.role === 'sniper'
              ? Math.max(2.1, 3.0 - e.level * 0.06)
              : e.role === 'rusher'
                ? Math.max(0.85, 1.4 - e.level * 0.04)
                : Math.max(1.05, 1.85 - e.level * 0.06);
        }
      }
    }
  }
}
