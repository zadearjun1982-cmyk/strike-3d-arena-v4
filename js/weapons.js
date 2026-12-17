import * as THREE from 'three';
import { gameState, saveState, STORE_CATALOG } from './state.js';
import { sfx } from './audio.js';
import { resolveColliderXZ } from './models.js';

const UNIT_TRACER_GEO = new THREE.CylinderGeometry(1, 1, 1, 6);
UNIT_TRACER_GEO.translate(0, 0.5, 0);
UNIT_TRACER_GEO.rotateX(Math.PI / 2);
const SHARED_FLASH_GEO = new THREE.SphereGeometry(0.11, 8, 8);
const SHARED_BOMB_GEO = new THREE.SphereGeometry(0.16, 12, 12);

export class WeaponSystem {
  constructor(camera, scene) {
    this.camera = camera;
    this.scene = scene;
    this.activeSlot = 'gun';
    this.reloading = false;
    this.lastShot = 0;

    this.shieldActive = false;
    this.shieldEnergy = 0;

    this.bombsInAir = [];
    this.tracers = [];
    this.flashes = [];
    this.explosions = [];
    this.slashArcs = [];
    this.reloadTimer = null;

    this.gunStats =
      STORE_CATALOG.find(i => i.id === gameState.equippedGun && i.category === 'gun') ||
      STORE_CATALOG.find(i => i.category === 'gun');
    this.knifeStats =
      STORE_CATALOG.find(i => i.id === gameState.equippedKnife && i.category === 'knife') ||
      STORE_CATALOG.find(i => i.category === 'knife');
    this.ammo = this.gunStats.mag;

    this.buildViewModels();
  }

  buildViewModels() {
    this.holder = new THREE.Group();
    this.camera.add(this.holder);

    // First-person fallback/shield rig attached to camera
    this.gunMesh = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, 0.14, 0.55),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.7, roughness: 0.3 })
    );
    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.025, 0.35),
      new THREE.MeshStandardMaterial({ color: 0x00e5ff })
    );
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.03, -0.35);

    this.muzzleFlash = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.12, 0),
      new THREE.MeshBasicMaterial({ color: 0xffd166 })
    );
    this.muzzleFlash.position.set(0, 0.03, -0.56);
    this.muzzleFlash.visible = false;

    this.gunMesh.add(body, barrel, this.muzzleFlash);
    this.gunMesh.position.set(0.28, -0.24, -0.5);
    this.holder.add(this.gunMesh);

    this.knifeMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.03, 0.08, 0.45),
      new THREE.MeshStandardMaterial({ color: 0x00ff88, emissive: 0x004422 })
    );
    this.knifeMesh.position.set(0.28, -0.22, -0.45);
    this.knifeMesh.visible = false;
    this.holder.add(this.knifeMesh);

    // 3D Transparent Shield
    this.shieldMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.1, 0.75),
      new THREE.MeshPhysicalMaterial({ color: 0x00e5ff, transparent: true, opacity: 0.32, roughness: 0.1 })
    );
    this.shieldMesh.position.set(0, -0.05, -0.75);
    this.shieldMesh.visible = false;
    this.camera.add(this.shieldMesh);
  }

  fireVisuals(targetPoint, customStart = null, colorOverride = null, radius = 0.02) {
    const startPos = customStart ? customStart.clone() : new THREE.Vector3();
    if (!customStart) {
      this.camera.getWorldPosition(startPos);
      startPos.y -= 0.35;
    }

    const delta = new THREE.Vector3().subVectors(targetPoint, startPos);
    const len = delta.length();
    if (len < 0.05) return;

    const tracerColor = colorOverride !== null
      ? colorOverride
      : (this.gunStats.id === 'sniper' ? 0x00e5ff : 0xffbe0b);

    // 3D glowing bullet tracer beam (shared geometry prevents per-shot geometry leak)
    const beamMat = new THREE.MeshBasicMaterial({
      color: tracerColor,
      transparent: true,
      opacity: 0.92
    });
    const beam = new THREE.Mesh(UNIT_TRACER_GEO, beamMat);
    beam.position.copy(startPos);
    beam.lookAt(targetPoint);
    beam.scale.set(radius, radius, len);
    this.scene.add(beam);
    this.tracers.push({ mesh: beam, life: 0.09, maxLife: 0.09 });

    // Muzzle flash sphere at barrel tip
    const flash = new THREE.Mesh(
      SHARED_FLASH_GEO,
      new THREE.MeshBasicMaterial({ color: colorOverride !== null ? tracerColor : 0xffd166 })
    );
    flash.position.copy(startPos);
    this.scene.add(flash);
    this.flashes.push({ mesh: flash, life: 0.05 });
  }

  switchWeapon(slot, forceKnifeOnly = false) {
    if (forceKnifeOnly) slot = 'knife';
    this.activeSlot = slot;
    this.gunMesh.visible = slot === 'gun';
    this.knifeMesh.visible = slot === 'knife';
  }

  setEquippedGun(gunId) {
    const gun = STORE_CATALOG.find(i => i.id === gunId && i.category === 'gun');
    if (!gun) return false;
    if (this.reloadTimer) {
      clearTimeout(this.reloadTimer);
      this.reloadTimer = null;
    }
    this.reloading = false;
    this.gunMesh.rotation.x = 0;
    this.gunStats = gun;
    this.ammo = gun.mag;
    gameState.equippedGun = gun.id;
    saveState();
    return true;
  }

  setEquippedKnife(knifeId) {
    const knife = STORE_CATALOG.find(i => i.id === knifeId && i.category === 'knife');
    if (!knife) return false;
    this.knifeStats = knife;
    gameState.equippedKnife = knife.id;
    saveState();
    return true;
  }

  toggleShield() {
    if (this.shieldActive) {
      this.shieldActive = false;
      this.shieldMesh.visible = false;
      document.getElementById('shield-overlay').classList.add('hidden');
      return false;
    }

    if (this.shieldEnergy <= 15) {
      if ((gameState.shields || 0) <= 0) return false;
      gameState.shields -= 1;
      this.shieldEnergy = 100;
      saveState();
    }

    this.shieldActive = true;
    this.shieldMesh.visible = true;
    document.getElementById('shield-overlay').classList.remove('hidden');
    sfx.shield();
    return true;
  }

  reload() {
    if (this.reloading || this.ammo === this.gunStats.mag) return;
    this.reloading = true;
    sfx.reload();
    this.gunMesh.rotation.x = -0.6;
    this.reloadTimer = setTimeout(() => {
      this.ammo = this.gunStats.mag;
      this.reloading = false;
      this.gunMesh.rotation.x = 0;
      this.reloadTimer = null;
    }, 650);
  }

  throwBomb(originPos = null) {
    if (gameState.bombs <= 0) return;
    gameState.bombs -= 1;
    gameState.bombsUsed = (gameState.bombsUsed || 0) + 1;
    const mesh = new THREE.Mesh(
      SHARED_BOMB_GEO,
      new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0x7f1d1d })
    );
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);

    const spawnBase = originPos ? originPos.clone() : this.camera.position.clone();
    mesh.position.copy(spawnBase).addScaledVector(dir, 0.9);
    this.scene.add(mesh);

    this.bombsInAir.push({
      mesh,
      vel: dir.multiplyScalar(19).add(new THREE.Vector3(0, 5.5, 0)),
      timer: 1.5
    });
  }

  fireExplosion(pos) {
    const ball = new THREE.Mesh(
      new THREE.SphereGeometry(0.6, 14, 12),
      new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.9 })
    );
    ball.position.copy(pos);
    this.scene.add(ball);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.4, 0.85, 24),
      new THREE.MeshBasicMaterial({ color: 0xfef08a, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(pos.x, 0.12, pos.z);
    this.scene.add(ring);

    this.explosions.push({ ball, ring, life: 0.36, maxLife: 0.36 });
  }

  fireSlashArc(originPos, yaw) {
    const arc = new THREE.Mesh(
      new THREE.RingGeometry(0.95, 1.35, 18, 1, -Math.PI * 0.4, Math.PI * 0.8),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
    );
    const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    arc.position.copy(originPos).addScaledVector(forward, 0.85);
    arc.position.y = 1.15;
    arc.rotation.set(-Math.PI / 2 + 0.35, 0, yaw + Math.PI / 2);
    this.scene.add(arc);
    this.slashArcs.push({ mesh: arc, life: 0.18, maxLife: 0.18 });
  }

  update(dt, enemies, onHitEnemy, colliders = []) {
    // Update Bullet Tracers (shared geometry — dispose per-shot material only)
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.life -= dt;
      if (t.life <= 0) {
        this.scene.remove(t.mesh);
        t.mesh.material.dispose();
        this.tracers.splice(i, 1);
      } else {
        t.mesh.material.opacity = Math.max(0, t.life / t.maxLife);
      }
    }

    // Update Muzzle Flashes (shared geometry — dispose per-shot material only)
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      this.flashes[i].life -= dt;
      if (this.flashes[i].life <= 0) {
        this.scene.remove(this.flashes[i].mesh);
        this.flashes[i].mesh.material.dispose();
        this.flashes.splice(i, 1);
      }
    }

    // Shield Energy (each deployed Shield lasts ~6.5s of active protection)
    if (this.shieldActive) {
      this.shieldEnergy -= dt * 15;
      if (this.shieldEnergy <= 0) {
        this.shieldEnergy = 0;
        this.shieldActive = false;
        this.shieldMesh.visible = false;
        document.getElementById('shield-overlay').classList.add('hidden');
      }
    }

    // Bombs Physics
    for (let i = this.bombsInAir.length - 1; i >= 0; i--) {
      const b = this.bombsInAir[i];
      b.vel.y -= 18 * dt;
      const prevX = b.mesh.position.x;
      const prevZ = b.mesh.position.z;
      b.mesh.position.addScaledVector(b.vel, dt);

      resolveColliderXZ(b.mesh.position, 0.2, colliders);
      if (Math.abs(b.mesh.position.x - prevX) < 0.001 && Math.abs(b.vel.x) > 0.5) b.vel.x *= -0.4;
      if (Math.abs(b.mesh.position.z - prevZ) < 0.001 && Math.abs(b.vel.z) > 0.5) b.vel.z *= -0.4;

      if (b.mesh.position.y < 0.2) {
        b.mesh.position.y = 0.2;
        b.vel.multiplyScalar(0.45);
      }
      b.timer -= dt;
      if (b.timer <= 0) {
        sfx.explosion();
        this.fireExplosion(b.mesh.position);
        enemies.forEach(e => {
          if (!e.isAlly && e.mesh.position.distanceTo(b.mesh.position) < 8) {
            onHitEnemy(e, 140);
          }
        });
        this.scene.remove(b.mesh);
        b.mesh.material.dispose();
        this.bombsInAir.splice(i, 1);
      }
    }

    // Update Explosions
    for (let i = this.explosions.length - 1; i >= 0; i--) {
      const ex = this.explosions[i];
      ex.life -= dt;
      if (ex.life <= 0) {
        this.scene.remove(ex.ball);
        this.scene.remove(ex.ring);
        ex.ball.geometry.dispose();
        ex.ball.material.dispose();
        ex.ring.geometry.dispose();
        ex.ring.material.dispose();
        this.explosions.splice(i, 1);
      } else {
        const p = 1 - ex.life / ex.maxLife;
        ex.ball.scale.setScalar(1 + p * 7.5);
        ex.ball.material.opacity = (1 - p) * 0.85;
        ex.ring.scale.setScalar(1 + p * 9.5);
        ex.ring.material.opacity = (1 - p) * 0.9;
      }
    }

    // Update Slash Arcs
    for (let i = this.slashArcs.length - 1; i >= 0; i--) {
      const sa = this.slashArcs[i];
      sa.life -= dt;
      if (sa.life <= 0) {
        this.scene.remove(sa.mesh);
        sa.mesh.geometry.dispose();
        sa.mesh.material.dispose();
        this.slashArcs.splice(i, 1);
      } else {
        const p = 1 - sa.life / sa.maxLife;
        sa.mesh.scale.setScalar(1 + p * 0.45);
        sa.mesh.material.opacity = (1 - p) * 0.85;
      }
    }
  }

  cleanup() {
    if (this.reloadTimer) {
      clearTimeout(this.reloadTimer);
      this.reloadTimer = null;
    }
    this.tracers.forEach(t => {
      this.scene.remove(t.mesh);
      t.mesh.material.dispose();
    });
    this.flashes.forEach(f => {
      this.scene.remove(f.mesh);
      f.mesh.material.dispose();
    });
    this.bombsInAir.forEach(b => {
      this.scene.remove(b.mesh);
      b.mesh.material.dispose();
    });
    this.explosions.forEach(ex => {
      this.scene.remove(ex.ball);
      this.scene.remove(ex.ring);
      ex.ball.geometry.dispose();
      ex.ball.material.dispose();
      ex.ring.geometry.dispose();
      ex.ring.material.dispose();
    });
    this.slashArcs.forEach(sa => {
      this.scene.remove(sa.mesh);
      sa.mesh.geometry.dispose();
      sa.mesh.material.dispose();
    });
    if (this.holder) {
      this.camera.remove(this.holder);
      this.holder.traverse(child => {
        if (child.geometry) child.geometry.dispose();
        if (child.material) child.material.dispose();
      });
    }
    if (this.shieldMesh) {
      this.camera.remove(this.shieldMesh);
      this.shieldMesh.geometry.dispose();
      this.shieldMesh.material.dispose();
    }
    this.tracers = [];
    this.flashes = [];
    this.bombsInAir = [];
    this.explosions = [];
    this.slashArcs = [];
    this.shieldActive = false;
    const shieldOverlay = document.getElementById('shield-overlay');
    if (shieldOverlay) shieldOverlay.classList.add('hidden');
  }
}
