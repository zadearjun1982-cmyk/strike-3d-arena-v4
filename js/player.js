import * as THREE from 'three';
import { gameState, STORE_CATALOG } from './state.js';
import {
  loadGlbClone,
  normalizeCharacterModel,
  normalizeWeaponModel,
  styleWeaponMaterial,
  findMixamoBones,
  buildHumanArmySoldier,
  applyArmyWeaponPose
} from './models.js';

export class PlayerCharacter {
  constructor(scene) {
    this.scene = scene;
    this.root = new THREE.Group();
    this.scene.add(this.root);

    this.modelGroup = new THREE.Group();
    this.root.add(this.modelGroup);
    this.mixer = null;
    this.runAction = null;
    this.animBlend = 0;
    this.aimBlend = 0;
    this.recoilKick = 0;
    this.slashBlend = 0;
    this.bones = {};
    this.muzzlePoints = {};
    this.activeSlot = 'gun';

    this.loadHeroGlb();
    this.buildWeapons();
  }

  async loadHeroGlb() {
    const styleKey = gameState.equippedHero || 'hero_blue';

    try {
      const gltf = await loadGlbClone('./Assets/images/hero.glb');
      this.modelGroup.clear();
      const model = gltf.scene;
      // Mixamo rig faces +Z; rotate PI so character faces -Z (away from 3rd-person camera)
      normalizeCharacterModel(model, 1.85, Math.PI);

      this.bones = findMixamoBones(model);
      buildHumanArmySoldier(model, this.bones, styleKey);

      this.modelGroup.add(model);

      if (gltf.animations.length > 0) {
        this.mixer = new THREE.AnimationMixer(model);
        this.runAction = this.mixer.clipAction(gltf.animations[0]);
        this.runAction.play();
        this.runAction.setEffectiveWeight(0);
        this.mixer.update(0);
      }

      this.applyPose(false);
    } catch (err) {
      console.warn('Hero GLB fallback active:', err);
      this.modelGroup.clear();
      const fallback = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.38, 1.0, 4, 8),
        new THREE.MeshStandardMaterial({ color: 0x4b5336, roughness: 0.85, metalness: 0.1 })
      );
      fallback.position.y = 0.9;
      this.modelGroup.add(fallback);
    }
  }

  buildWeapons() {
    this.weaponMount = new THREE.Group();
    this.weaponMount.position.set(0.21, 1.12, -0.24);
    this.root.add(this.weaponMount);

    this.weaponSlots = {};
    this.weaponCatalog = new Map();
    STORE_CATALOG.forEach(item => {
      if ((item.category === 'gun' || item.category === 'knife') && item.glbPath) {
        this.weaponCatalog.set(item.id, item);
      }
    });

    this.activeWeaponKey = 'pistol';
    this.syncEquippedWeapon('gun');
  }

  ensureWeaponLoaded(weaponId) {
    if (this.weaponSlots[weaponId]) return this.weaponSlots[weaponId];
    const cfg = this.weaponCatalog.get(weaponId);
    if (!cfg) return null;

    const slotGroup = new THREE.Group();
    this.weaponSlots[cfg.id] = slotGroup;
    const muzzle = new THREE.Object3D();
    muzzle.position.set(0, 0.04, -(cfg.length || 0.7) * 0.78);
    slotGroup.add(muzzle);
    this.muzzlePoints[cfg.id] = muzzle;
    this.weaponMount.add(slotGroup);

    loadGlbClone(cfg.glbPath)
      .then(g => {
        const { muzzleZ } = normalizeWeaponModel(
          g.scene,
          cfg.length || 0.7,
          cfg.rot || [0, -Math.PI / 2, 0],
          cfg.gripOffset ?? 0.22
        );
        styleWeaponMaterial(g.scene, cfg.category === 'knife' ? 0xf8fafc : 0xcbd5e1);
        if (cfg.category === 'knife') {
          g.scene.traverse(child => {
            if (child.isMesh && child.material) {
              child.material.emissive = new THREE.Color(0x64748b);
              child.material.emissiveIntensity = 0.55;
            }
          });
        }
        muzzle.position.set(0, 0.03, muzzleZ);
        slotGroup.add(g.scene);
      })
      .catch(err => {
        console.warn('Weapon GLB fallback active:', cfg.glbPath, err);
        if (cfg.category === 'knife') {
          const blade = new THREE.Mesh(
            new THREE.BoxGeometry(0.03, 0.06, cfg.length || 0.48),
            new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.7, roughness: 0.3 })
          );
          slotGroup.add(blade);
        }
      });

    return slotGroup;
  }

  syncEquippedWeapon(slot) {
    this.activeSlot = slot === 'knife' ? 'knife' : 'gun';
    Object.values(this.weaponSlots).forEach(g => { g.visible = false; });

    if (this.activeSlot === 'knife') {
      const knifeKey = this.weaponCatalog.has(gameState.equippedKnife) ? gameState.equippedKnife : 'm9_knife';
      this.activeWeaponKey = knifeKey;
      const slotGroup = this.ensureWeaponLoaded(knifeKey);
      if (slotGroup) slotGroup.visible = true;
      return;
    }

    const gunKey = this.weaponCatalog.has(gameState.equippedGun) ? gameState.equippedGun : 'pistol';
    this.activeWeaponKey = gunKey;
    const slotGroup = this.ensureWeaponLoaded(gunKey);
    if (slotGroup) slotGroup.visible = true;
  }

  triggerRecoil() {
    this.aimBlend = 1;
    this.recoilKick = 1;
  }

  triggerSlash() {
    this.slashBlend = 1;
  }

  applyPose(isMoving, nowMs = performance.now()) {
    applyArmyWeaponPose({
      root: this.root,
      bones: this.bones,
      weaponMount: this.weaponMount,
      slot: this.activeSlot,
      isMoving,
      aimBlend: this.aimBlend,
      recoilKick: this.recoilKick,
      slashBlend: this.slashBlend,
      nowMs
    });
  }

  getMuzzleWorldPosition() {
    const muzzle = this.muzzlePoints[this.activeWeaponKey];
    if (muzzle) {
      return muzzle.getWorldPosition(new THREE.Vector3());
    }
    return this.weaponMount.getWorldPosition(new THREE.Vector3());
  }

  update(dt, pos, yaw, isMoving, isCombatAim = false, nowMs = performance.now()) {
    this.root.position.set(pos.x, pos.y - 1.7, pos.z);
    this.root.rotation.y = yaw;

    if (this.mixer && this.runAction) {
      const targetAnim = isMoving ? 1 : 0;
      this.animBlend += (targetAnim - this.animBlend) * Math.min(1, dt * 12);
      if (this.animBlend < 0.01 && !isMoving) this.animBlend = 0;
      this.runAction.setEffectiveWeight(this.animBlend);
      this.mixer.update(isMoving || this.animBlend > 0.02 ? dt : 0);
    }

    const targetAim = isCombatAim ? 1 : 0;
    this.aimBlend += (targetAim - this.aimBlend) * Math.min(1, dt * 14);
    this.recoilKick = Math.max(0, this.recoilKick - dt * 8);
    this.slashBlend = Math.max(0, this.slashBlend - dt * 3.4);

    this.modelGroup.position.y = isMoving ? 0 : Math.sin(nowMs * 0.003) * 0.012;
    this.applyPose(isMoving, nowMs);
  }
}
