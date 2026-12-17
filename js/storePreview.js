import * as THREE from 'three';
import {
  loadGlbClone,
  normalizeCharacterModel,
  normalizeWeaponModel,
  styleWeaponMaterial,
  findMixamoBones,
  buildHumanArmySoldier,
  fitObjectForPreview
} from './models.js';

const PREVIEW_W = 260;
const PREVIEW_H = 160;

class StorePreviewManager {
  constructor() {
    this.renderer = null;
    this.camera = new THREE.PerspectiveCamera(34, PREVIEW_W / PREVIEW_H, 0.1, 30);
    this.camera.position.set(0, 0.25, 4.15);
    this.camera.lookAt(0, 0, 0);

    this.entries = new Map();
    this.activeIds = [];
    this.rafId = null;
    this.running = false;
    this.rrIndex = 0;
    this.lastTime = performance.now();
  }

  ensureRenderer() {
    if (this.renderer) return;
    this.renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(PREVIEW_W, PREVIEW_H, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
  }

  createStudioScene() {
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x1e293b, 1.35));
    scene.add(new THREE.AmbientLight(0xffffff, 0.55));

    const key = new THREE.DirectionalLight(0xffffff, 1.65);
    key.position.set(3, 5, 4);
    scene.add(key);

    const rimWarm = new THREE.DirectionalLight(0xfbbf24, 0.65);
    rimWarm.position.set(-4, 2, -3);
    scene.add(rimWarm);

    const rimCyan = new THREE.DirectionalLight(0x38bdf8, 0.6);
    rimCyan.position.set(4, -1, -2);
    scene.add(rimCyan);

    const pivot = new THREE.Group();
    scene.add(pivot);
    return { scene, pivot };
  }

  buildBombModel() {
    const group = new THREE.Group();
    const offsets = [
      [-0.48, -0.06, 0.12, 0.22],
      [0, 0.14, -0.1, 0],
      [0.48, -0.06, 0.12, -0.22]
    ];
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x365314, roughness: 0.55, metalness: 0.25 });
    const collarMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.35, metalness: 0.75 });
    const pinMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.3, metalness: 0.8 });

    offsets.forEach(([x, y, z, rz]) => {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.28, 16, 14), bodyMat);
      body.scale.set(0.88, 1.12, 0.88);
      const band = new THREE.Mesh(
        new THREE.TorusGeometry(0.25, 0.028, 8, 20),
        new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0x7f1d1d, emissiveIntensity: 0.35 })
      );
      band.rotation.x = Math.PI / 2;
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.16, 12), collarMat);
      neck.position.y = 0.34;
      const lever = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.24, 0.11), pinMat);
      lever.position.set(0.11, 0.25, 0);
      lever.rotation.z = -0.35;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.065, 0.014, 8, 16), pinMat);
      ring.position.set(-0.09, 0.38, 0);
      g.add(body, band, neck, lever, ring);
      g.position.set(x, y, z);
      g.rotation.z = rz;
      group.add(g);
    });
    return group;
  }

  buildShieldModel() {
    const group = new THREE.Group();
    const plate = new THREE.Mesh(
      new THREE.BoxGeometry(1.55, 1.12, 0.05),
      new THREE.MeshPhysicalMaterial({
        color: 0x00e5ff,
        emissive: 0x0284c7,
        emissiveIntensity: 0.35,
        transparent: true,
        opacity: 0.45,
        roughness: 0.12,
        metalness: 0.15
      })
    );
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.75, roughness: 0.3 });
    const glowMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });

    const topBar = new THREE.Mesh(new THREE.BoxGeometry(1.64, 0.08, 0.09), frameMat);
    topBar.position.y = 0.56;
    const botBar = new THREE.Mesh(new THREE.BoxGeometry(1.64, 0.08, 0.09), frameMat);
    botBar.position.y = -0.56;
    const leftBar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.18, 0.09), frameMat);
    leftBar.position.x = -0.78;
    const rightBar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.18, 0.09), frameMat);
    rightBar.position.x = 0.78;

    const visorStrip = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.05, 0.07), glowMat);
    visorStrip.position.y = 0.24;
    const coreEmitter = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.09, 16), frameMat);
    coreEmitter.rotation.x = Math.PI / 2;
    const coreGlow = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.11, 16), glowMat);
    coreGlow.rotation.x = Math.PI / 2;

    group.add(plate, topBar, botBar, leftBar, rightBar, visorStrip, coreEmitter, coreGlow);
    return group;
  }

  buildMedkitModel() {
    const group = new THREE.Group();
    const caseMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35, metalness: 0.15 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5, metalness: 0.6 });
    const crossMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0x991b1b,
      emissiveIntensity: 0.35,
      roughness: 0.35
    });

    const offsets = [
      [-0.56, -0.08, 0.12, 0.18],
      [0, 0.12, -0.06, 0],
      [0.56, -0.08, 0.12, -0.18]
    ];

    offsets.forEach(([x, y, z, rz]) => {
      const kit = new THREE.Group();
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.44, 0.22), caseMat);
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.08, 0.1), trimMat);
      handle.position.y = 0.25;
      const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.075, 0.03), crossMat);
      crossH.position.z = 0.12;
      const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.24, 0.03), crossMat);
      crossV.position.z = 0.12;
      kit.add(box, handle, crossH, crossV);
      kit.position.set(x, y, z);
      kit.rotation.z = rz;
      group.add(kit);
    });
    return group;
  }

  async populateEntry(entry, item) {
    try {
      if (item.category === 'hero') {
        const gltf = await loadGlbClone(item.glbPath || './Assets/images/hero.glb');
        const model = gltf.scene;
        normalizeCharacterModel(model, 1.85, 0);
        const bones = findMixamoBones(model);
        buildHumanArmySoldier(model, bones, item.id);
        fitObjectForPreview(model, 1.95);
        entry.pivot.add(model);
      } else if ((item.category === 'gun' || item.category === 'knife') && item.glbPath) {
        const gltf = await loadGlbClone(item.glbPath);
        const model = gltf.scene;
        normalizeWeaponModel(
          model,
          item.length || 0.8,
          item.rot || [0, -Math.PI / 2, 0],
          item.gripOffset ?? 0.22
        );
        styleWeaponMaterial(model, 0xcbd5e1);

        const holder = new THREE.Group();
        holder.add(model);
        // Side-profile 3/4 display orientation
        holder.rotation.set(0.12, Math.PI / 2, item.category === 'knife' ? 0.22 : 0);
        fitObjectForPreview(holder, 2.25);
        entry.pivot.add(holder);
      } else if (item.category === 'bomb') {
        const bomb = this.buildBombModel();
        fitObjectForPreview(bomb, 1.85);
        entry.pivot.add(bomb);
      } else if (item.category === 'medkit') {
        const medkit = this.buildMedkitModel();
        fitObjectForPreview(medkit, 1.9);
        entry.pivot.add(medkit);
      } else if (item.category === 'shield') {
        const shield = this.buildShieldModel();
        fitObjectForPreview(shield, 1.9);
        entry.pivot.add(shield);
      }

      entry.ready = true;
      if (entry.badgeEl) entry.badgeEl.classList.add('hidden');
      this.renderEntry(entry);
    } catch (err) {
      console.warn('Store preview failed for', item.id, err);
      if (entry.badgeEl) entry.badgeEl.textContent = '3D Unavailable';
    }
  }

  getOrCreateEntry(item) {
    if (this.entries.has(item.id)) return this.entries.get(item.id);

    const { scene, pivot } = this.createStudioScene();
    const entry = {
      id: item.id,
      item,
      scene,
      pivot,
      angle: item.category === 'hero' ? 0.35 : 0.42,
      ready: false,
      hovered: false,
      dragging: false,
      canvas: null,
      ctx: null,
      badgeEl: null
    };
    this.entries.set(item.id, entry);
    this.populateEntry(entry, item);
    return entry;
  }

  bindCard(item, canvas, badgeEl) {
    this.ensureRenderer();
    canvas.width = PREVIEW_W;
    canvas.height = PREVIEW_H;

    const entry = this.getOrCreateEntry(item);
    entry.canvas = canvas;
    entry.ctx = canvas.getContext('2d');
    entry.badgeEl = badgeEl;

    if (entry.ready) {
      if (badgeEl) badgeEl.classList.add('hidden');
      this.renderEntry(entry);
    }

    let lastX = 0;
    canvas.addEventListener('pointerenter', () => { entry.hovered = true; });
    canvas.addEventListener('pointerleave', () => {
      entry.hovered = false;
      entry.dragging = false;
    });
    canvas.addEventListener('pointerdown', e => {
      entry.dragging = true;
      lastX = e.clientX;
      canvas.setPointerCapture?.(e.pointerId);
    });
    canvas.addEventListener('pointermove', e => {
      if (!entry.dragging) return;
      const dx = e.clientX - lastX;
      lastX = e.clientX;
      entry.angle += dx * 0.02;
      this.renderEntry(entry);
    });
    canvas.addEventListener('pointerup', e => {
      entry.dragging = false;
      canvas.releasePointerCapture?.(e.pointerId);
    });
  }

  setVisibleItems(ids) {
    this.activeIds = ids;
  }

  renderEntry(entry) {
    if (!this.renderer || !entry.ready || !entry.ctx || !entry.canvas?.isConnected) return;
    entry.pivot.rotation.y = entry.angle;
    this.renderer.render(entry.scene, this.camera);
    entry.ctx.clearRect(0, 0, PREVIEW_W, PREVIEW_H);
    entry.ctx.drawImage(this.renderer.domElement, 0, 0, PREVIEW_W, PREVIEW_H);
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now();
    const tick = now => {
      if (!this.running) return;
      this.rafId = requestAnimationFrame(tick);
      const dt = Math.min((now - this.lastTime) / 1000, 0.1);
      this.lastTime = now;

      const visible = this.activeIds
        .map(id => this.entries.get(id))
        .filter(e => e && e.ready && e.canvas?.isConnected);
      if (visible.length === 0) return;

      // Smoothly spin any hovered item at full frame rate
      visible.forEach(e => {
        if (e.hovered && !e.dragging) {
          e.angle += dt * 1.4;
          this.renderEntry(e);
        }
      });

      // Gently rotate remaining visible items round-robin (2 per frame)
      for (let step = 0; step < Math.min(2, visible.length); step++) {
        const idx = this.rrIndex % visible.length;
        this.rrIndex += 1;
        const e = visible[idx];
        if (!e.hovered && !e.dragging) {
          e.angle += dt * 0.45 * visible.length;
          this.renderEntry(e);
        }
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stop() {
    this.running = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }
}

export const storePreview = new StorePreviewManager();
