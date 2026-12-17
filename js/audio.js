import { gameState } from './state.js';

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.externalMute = false;
  }

  setExternalMute(muted) {
    this.externalMute = Boolean(muted);
    if (this.ctx) {
      if (this.externalMute && this.ctx.state === 'running') {
        this.ctx.suspend().catch(() => {});
      } else if (!this.externalMute && gameState.soundOn && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    }
  }

  isMuted() {
    return !gameState.soundOn || this.externalMute;
  }

  init() {
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (this.ctx.state === 'suspended' && !this.externalMute) {
      this.ctx.resume().catch(() => {});
    }
  }

  playTone(freq, type, duration, vol = 0.2, slideTo = null) {
    if (this.isMuted()) return;
    this.init();
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, this.ctx.currentTime);
    if (slideTo) {
      osc.frequency.exponentialRampToValueAtTime(slideTo, this.ctx.currentTime + duration);
    }
    gain.gain.setValueAtTime(vol, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, this.ctx.currentTime + duration);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start();
    osc.stop(this.ctx.currentTime + duration);
  }

  playNoise(duration, vol = 0.3) {
    if (this.isMuted()) return;
    this.init();
    const bufferSize = this.ctx.sampleRate * duration;
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, this.ctx.currentTime + duration);
    noise.connect(gain);
    gain.connect(this.ctx.destination);
    noise.start();
  }

  shoot(gunId = 'rifle') {
    if (gunId === 'sniper' || gunId === true) {
      this.playNoise(0.28, 0.48);
      this.playTone(170, 'sawtooth', 0.22, 0.28, 35);
      this.playTone(95, 'triangle', 0.3, 0.22, 28);
    } else if (gunId === 'pistol') {
      this.playNoise(0.08, 0.26);
      this.playTone(420, 'square', 0.08, 0.16, 110);
    } else if (gunId === 'smg') {
      this.playNoise(0.06, 0.2);
      this.playTone(480, 'sawtooth', 0.06, 0.13, 180);
    } else {
      // Assault rifle punch
      this.playNoise(0.11, 0.28);
      this.playTone(290, 'sawtooth', 0.11, 0.2, 55);
    }
  }

  reload() {
    this.playTone(260, 'square', 0.06, 0.12, 180);
    setTimeout(() => this.playTone(460, 'triangle', 0.07, 0.14, 620), 280);
  }

  emptyClick() {
    this.playTone(950, 'square', 0.035, 0.12, 500);
  }

  headshot() {
    this.playTone(1320, 'sine', 0.09, 0.22, 1760);
    setTimeout(() => this.playTone(1880, 'triangle', 0.11, 0.18, 2200), 45);
  }

  combo(count = 2) {
    const base = 520 + Math.min(4, count) * 110;
    this.playTone(base, 'triangle', 0.1, 0.18, base * 1.35);
  }

  powerup() {
    this.playTone(440, 'sine', 0.09, 0.18, 660);
    setTimeout(() => this.playTone(660, 'sine', 0.12, 0.2, 990), 85);
  }

  footstep(isSprinting = false) {
    if (this.isMuted()) return;
    this.init();
    const t = this.ctx.currentTime;

    // Low boot thud
    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isSprinting ? 128 : 105, t);
    osc.frequency.exponentialRampToValueAtTime(42, t + 0.065);
    oscGain.gain.setValueAtTime(isSprinting ? 0.13 : 0.09, t);
    oscGain.gain.exponentialRampToValueAtTime(0.005, t + 0.065);
    osc.connect(oscGain);
    oscGain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.07);

    // Filtered boot scuff noise
    const dur = 0.05;
    const bufferSize = Math.floor(this.ctx.sampleRate * dur);
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(isSprinting ? 1100 : 850, t);

    const noiseGain = this.ctx.createGain();
    noiseGain.gain.setValueAtTime(isSprinting ? 0.09 : 0.06, t);
    noiseGain.gain.exponentialRampToValueAtTime(0.005, t + dur);

    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(this.ctx.destination);
    noise.start(t);
  }

  knife() {
    this.playTone(600, 'triangle', 0.12, 0.2, 150);
  }

  hit(isKill = false) {
    this.playTone(isKill ? 980 : 720, 'triangle', isKill ? 0.11 : 0.06, isKill ? 0.22 : 0.14, isKill ? 440 : 520);
  }

  explosion() {
    this.playNoise(0.55, 0.5);
    this.playTone(90, 'sine', 0.5, 0.4, 25);
  }

  shield() {
    this.playTone(300, 'sine', 0.25, 0.2, 750);
  }

  reward() {
    this.playTone(520, 'sine', 0.12, 0.2);
    setTimeout(() => this.playTone(780, 'sine', 0.2, 0.25), 110);
  }
}

export const sfx = new SoundEngine();
