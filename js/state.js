import { sfx } from './audio.js';

const STORAGE_KEY = 'tactical_gun_arena_v1';

const defaultState = {
  cash: 500,
  vipTickets: 1,
  soundOn: true,
  lastMode: 'alone',
  lastMap: 'docks',
  totalKills: 0,
  bossKills: 0,
  matchesWon: 0,
  headshots: 0,
  knifeKills: 0,
  bombsUsed: 0,
  equippedGun: 'pistol',
  equippedKnife: 'm9_knife',
  equippedHero: 'hero_blue',
  heroUpgrades: {
    hero_blue: 0,
    hero_red: 0,
    hero_green: 0
  },
  bombs: 3,
  shields: 3,
  medkits: 3,
  shieldUnlocked: true,
  unlockedItems: ['pistol', 'm9_knife', 'hero_blue'],
  brokenLocks: [],
  lockAdProgress: {},
  dailyDay: 1,
  lastDailyDate: '',
  lastSpinDate: '',
  claimedPrizes: [],
  adProgress: {},
  highestCompletedLevel: 0,
  gunProgressionV2: true,
  economyV3: true,
  economyV4: true,
  levelProgress: {
    alone: 1,
    team: 1,
    knife: 1,
    boss: 1
  }
};

export const MODE_CONFIG = {
  alone: { maxLevels: 40 },
  team: { maxLevels: 35 },
  knife: { maxLevels: 35 },
  boss: {
    maxLevels: 10,
    names: [
      'Iron Crusher', 'Shadow Stalker', 'Inferno Titan', 'Cyber Warlord', 'OMEGA OVERLORD',
      'Cyber Titan', 'Crimson Executioner', 'Phantom Warden', 'Doom Juggernaut', 'APEX EMPEROR'
    ]
  }
};

export const STORE_CATALOG = [
  // Soldiers: 5 upgrades each; next soldier's base (Lv 0) is strictly stronger than previous soldier's max (Lv 5)
  {
    id: 'hero_blue', category: 'hero', name: 'Alpha Commando',
    price: 0, adUnlock: false, adCost: 0, reqLevel: 0,
    maxHp: 100, armor: 0, hpPerUpgrade: 10, armorPerUpgrade: 0.016,
    upgradeCosts: [400, 650, 950, 1300, 1750],
    glbPath: './Assets/images/hero.glb',
    desc: 'Free starter woodland uniform (100→150 HP)'
  },
  {
    id: 'hero_red', category: 'hero', name: 'Desert Ranger',
    price: 5000, adUnlock: true, adCost: 5, lockAdCost: 5, reqLevel: 4,
    maxHp: 170, armor: 0.10, hpPerUpgrade: 14, armorPerUpgrade: 0.016,
    upgradeCosts: [900, 1400, 2000, 2800, 3800],
    glbPath: './Assets/images/hero.glb',
    desc: 'Sand Camo & Tactical Rig (170→240 HP • Complete Lvl 4)'
  },
  {
    id: 'hero_green', category: 'hero', name: 'Jungle Spec-Ops',
    price: 14000, adUnlock: true, adCost: 7, lockAdCost: 7, reqLevel: 14,
    maxHp: 265, armor: 0.20, hpPerUpgrade: 21, armorPerUpgrade: 0.02,
    upgradeCosts: [1800, 2600, 3600, 4800, 6500],
    glbPath: './Assets/images/hero.glb',
    desc: 'Heavy Spec-Ops Armor (265→370 HP • Complete Lvl 14)'
  },

  // Guns: Strictly gated by level toughness — starter pistol only for easy levels (1-3)
  {
    id: 'pistol', category: 'gun', name: 'Desert Hawk Pistol',
    price: 0, adUnlock: false, adCost: 0, lockAdCost: 0, reqLevel: 0, semiAuto: true, damage: 28, rate: 250, mag: 12,
    glbPath: './Assets/images/Weapons/Guns/Gun_Pistol 1.glb',
    length: 0.54, rot: [0, -Math.PI / 2, 0], gripOffset: 0.22,
    desc: 'Semi-auto starter sidearm (1 click per shot • 112 DPS)'
  },
  {
    id: 'rifle', category: 'gun', name: 'Assault Rifle',
    price: 2800, adUnlock: true, adCost: 4, lockAdCost: 4, reqLevel: 3, damage: 30, rate: 140, mag: 30,
    glbPath: './Assets/images/Weapons/Guns/gun3.glb',
    length: 1.12, rot: [0, -Math.PI / 2, 0], gripOffset: 0.20,
    desc: 'Balanced auto rifle (214 DPS • Complete Level 3)'
  },
  {
    id: 'smg', category: 'gun', name: 'Viper Tactical Carbine',
    price: 7500, adUnlock: true, adCost: 6, lockAdCost: 6, reqLevel: 9, damage: 25, rate: 85, mag: 45,
    glbPath: './Assets/images/Weapons/Guns/gun2.glb',
    length: 1.18, rot: [0, -Math.PI / 2, 0], gripOffset: 0.20,
    desc: 'High-RPM tactical carbine (294 DPS • Complete Level 9)'
  },
  {
    id: 'sniper', category: 'gun', name: 'Phantom Sniper',
    price: 18000, adUnlock: false, adCost: 0, lockAdCost: 8, reqLevel: 18, damage: 165, rate: 520, mag: 10,
    glbPath: './Assets/images/Weapons/Guns/gun1.glb',
    length: 1.38, rot: [0, -Math.PI / 2, 0], gripOffset: 0.20,
    desc: 'One-shot lethal sniper (317 DPS • Complete Level 18)'
  },

  // Blades: Strictly gated by level toughness — starter M9 knife for easy levels (1-3)
  {
    id: 'm9_knife', category: 'knife', name: 'M9 Combat Knife',
    price: 0, adUnlock: false, adCost: 0, lockAdCost: 0, reqLevel: 0, damage: 55, rate: 360, range: 3.5,
    glbPath: './Assets/images/Weapons/Knief/m9_knife 1.glb',
    length: 0.64, rot: [0, Math.PI / 2, 0], gripOffset: 0.18,
    desc: 'Free starter tactical bayonet (153 DPS)'
  },
  {
    id: 'knife_stealth', category: 'knife', name: 'Stealth Tanto',
    price: 2500, adUnlock: true, adCost: 4, lockAdCost: 4, reqLevel: 3, damage: 72, rate: 300, range: 3.7,
    glbPath: './Assets/images/Weapons/Knief/m9_knief 5.glb',
    length: 0.66, rot: [-Math.PI / 2, 0, 0], gripOffset: 0.18,
    desc: 'Fast-slash combat blade (240 DPS • Complete Level 3)'
  },
  {
    id: 'knife_dagger', category: 'knife', name: 'Royal Shadow Dagger',
    price: 5600, adUnlock: true, adCost: 5, lockAdCost: 5, reqLevel: 7, damage: 85, rate: 270, range: 3.9,
    glbPath: './Assets/images/Weapons/Knief/m9_knief 3.glb',
    length: 0.70, rot: [-Math.PI / 2, 0, 0], gripOffset: 0.18,
    desc: 'Ornate assassin dagger (315 DPS • Complete Level 7)'
  },
  {
    id: 'knife_saber', category: 'knife', name: 'Cavalry Saber',
    price: 11000, adUnlock: true, adCost: 6, lockAdCost: 6, reqLevel: 12, damage: 118, rate: 310, range: 4.3,
    glbPath: './Assets/images/Weapons/Knief/m9_knief 2.glb',
    length: 1.02, rot: [-Math.PI / 2, 0, 0], gripOffset: 0.14,
    desc: 'Long-reach officer saber (381 DPS • Complete Level 12)'
  },
  {
    id: 'katana', category: 'knife', name: 'Antique Katana',
    price: 24000, adUnlock: false, adCost: 0, lockAdCost: 9, reqLevel: 22, damage: 145, rate: 290, range: 4.7,
    glbPath: './Assets/images/Weapons/Knief/m9_knief 4.glb',
    length: 1.22, rot: [-Math.PI / 2, 0, 0], gripOffset: 0.14,
    desc: 'Legendary samurai blade (500 DPS • Complete Level 22)'
  },

  // Tactical Gear & Consumables (Cash only)
  {
    id: 'medkit_pack', category: 'medkit', name: '3x Field Medkits',
    price: 300, adUnlock: false, adCost: 0,
    desc: 'Restores +40 HP in combat [H]'
  },
  {
    id: 'bomb_pack', category: 'bomb', name: '3x Frag Bombs',
    price: 400, adUnlock: false, adCost: 0,
    desc: 'Area blast grenades [G]'
  },
  {
    id: 'shield_pack', category: 'shield', name: '3x Titan Shields',
    price: 500, adUnlock: false, adCost: 0,
    desc: 'Blocks 85% incoming damage [E]'
  }
];

export const DAILY_REWARDS = [
  { day: 1, label: '💵 200 Cash', type: 'cash', amount: 200 },
  { day: 2, label: '💣 3 Bombs', type: 'bomb', amount: 3 },
  { day: 3, label: '💵 400 Cash', type: 'cash', amount: 400 },
  { day: 4, label: '🎟️ 1 VIP Ticket', type: 'vip', amount: 1 },
  { day: 5, label: '💵 600 Cash', type: 'cash', amount: 600 },
  { day: 6, label: '💣 5 Bombs', type: 'bomb', amount: 5 },
  { day: 7, label: '🎟️ 2 VIP + 💵 1000', type: 'mega', amount: 1000 }
];

export const PRIZES_LIST = [
  { id: 'k10', title: 'Rookie Hunter (10 Kills)', target: 10, stat: 'totalKills', reward: 300 },
  { id: 'k50', title: 'Arena Veteran (50 Kills)', target: 50, stat: 'totalKills', reward: 1000 },
  { id: 'k150', title: 'War Machine (150 Kills)', target: 150, stat: 'totalKills', reward: 2500 },
  { id: 'k300', title: 'Immortal Legend (300 Kills)', target: 300, stat: 'totalKills', reward: 5000 },
  { id: 'hs10', title: 'Sharpshooter (10 Headshots)', target: 10, stat: 'headshots', reward: 600 },
  { id: 'hs35', title: 'Deadeye Sniper (35 Headshots)', target: 35, stat: 'headshots', reward: 1800 },
  { id: 'kn10', title: 'Blade Assassin (10 Melee Kills)', target: 10, stat: 'knifeKills', reward: 700 },
  { id: 'bm10', title: 'Demolitionist (10 Frag Bombs)', target: 10, stat: 'bombsUsed', reward: 500 },
  { id: 'w3', title: 'Champion (Win 3 Matches)', target: 3, stat: 'matchesWon', reward: 800 },
  { id: 'w10', title: 'Arena Conqueror (Win 10 Matches)', target: 10, stat: 'matchesWon', reward: 2200 },
  { id: 'b1', title: 'Titan Slayer (Defeat 1 Boss)', target: 1, stat: 'bossKills', reward: 1500 },
  { id: 'b5', title: 'Boss Annihilator (Defeat 5 Bosses)', target: 5, stat: 'bossKills', reward: 4500 }
];

function freshDefaultState() {
  return {
    ...defaultState,
    heroUpgrades: { ...defaultState.heroUpgrades },
    levelProgress: { ...defaultState.levelProgress },
    unlockedItems: [...defaultState.unlockedItems],
    brokenLocks: [],
    lockAdProgress: {},
    adProgress: {},
    claimedPrizes: []
  };
}

function loadState() {
  try {
    if (typeof window !== 'undefined' && window.location?.search?.includes('reset=1')) {
      localStorage.removeItem(STORAGE_KEY);
      if (window.history?.replaceState) {
        window.history.replaceState(null, '', window.location.pathname || '/');
      }
      return freshDefaultState();
    }
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return freshDefaultState();
    const saved = JSON.parse(raw);
    const merged = { ...defaultState, ...saved };
    merged.levelProgress = { ...defaultState.levelProgress, ...(saved.levelProgress || {}) };
    merged.unlockedItems = Array.isArray(saved.unlockedItems) ? saved.unlockedItems : [...defaultState.unlockedItems];
    merged.brokenLocks = Array.isArray(saved.brokenLocks) ? saved.brokenLocks : [];
    merged.lockAdProgress = saved.lockAdProgress && typeof saved.lockAdProgress === 'object' ? { ...saved.lockAdProgress } : {};
    merged.adProgress = saved.adProgress && typeof saved.adProgress === 'object' ? { ...saved.adProgress } : {};
    if (!saved.economyV3) {
      merged.unlockedItems = ['hero_blue', 'pistol', 'm9_knife'];
      merged.equippedHero = 'hero_blue';
      merged.equippedGun = 'pistol';
      merged.equippedKnife = 'm9_knife';
      merged.adProgress = {};
      merged.economyV3 = true;
    }
    if (!saved.economyV4) {
      merged.shields = Math.max(3, parseInt(saved.shields, 10) || 3);
      merged.medkits = Math.max(3, parseInt(saved.medkits, 10) || 3);
      merged.economyV4 = true;
    }
    merged.shields = Math.max(0, parseInt(merged.shields, 10) || 0);
    merged.medkits = Math.max(0, parseInt(merged.medkits, 10) || 0);
    merged.headshots = Math.max(0, parseInt(merged.headshots, 10) || 0);
    merged.knifeKills = Math.max(0, parseInt(merged.knifeKills, 10) || 0);
    merged.bombsUsed = Math.max(0, parseInt(merged.bombsUsed, 10) || 0);
    ['hero_blue', 'pistol', 'm9_knife'].forEach(starterId => {
      if (!merged.unlockedItems.includes(starterId)) merged.unlockedItems.push(starterId);
    });
    if (
      !STORE_CATALOG.some(i => i.id === merged.equippedHero && i.category === 'hero') ||
      !merged.unlockedItems.includes(merged.equippedHero)
    ) {
      merged.equippedHero = 'hero_blue';
    }
    if (
      !STORE_CATALOG.some(i => i.id === merged.equippedGun && i.category === 'gun') ||
      !merged.unlockedItems.includes(merged.equippedGun)
    ) {
      merged.equippedGun = 'pistol';
    }
    if (
      !STORE_CATALOG.some(i => i.id === merged.equippedKnife && i.category === 'knife') ||
      !merged.unlockedItems.includes(merged.equippedKnife)
    ) {
      merged.equippedKnife = 'm9_knife';
    }
    merged.claimedPrizes = Array.isArray(saved.claimedPrizes) ? saved.claimedPrizes : [];
    Object.keys(MODE_CONFIG).forEach(mode => {
      const p = parseInt(merged.levelProgress[mode], 10);
      merged.levelProgress[mode] = Number.isFinite(p)
        ? Math.max(1, Math.min(p, MODE_CONFIG[mode].maxLevels))
        : 1;
    });
    const derivedCompleted = Math.max(
      0,
      ...Object.values(merged.levelProgress).map(v => (v || 1) - 1)
    );
    merged.highestCompletedLevel = Math.max(parseInt(saved.highestCompletedLevel, 10) || 0, derivedCompleted);
    const savedUpgrades = saved.heroUpgrades && typeof saved.heroUpgrades === 'object' ? saved.heroUpgrades : {};
    merged.heroUpgrades = {};
    ['hero_blue', 'hero_red', 'hero_green'].forEach(hid => {
      const tier = parseInt(savedUpgrades[hid], 10);
      merged.heroUpgrades[hid] = Number.isFinite(tier) ? Math.max(0, Math.min(5, tier)) : 0;
    });
    if (!MODE_CONFIG[merged.lastMode]) merged.lastMode = 'alone';
    if (!['docks', 'desert', 'neon'].includes(merged.lastMap)) merged.lastMap = 'docks';
    return merged;
  } catch {
    return { ...defaultState, levelProgress: { ...defaultState.levelProgress }, heroUpgrades: { ...defaultState.heroUpgrades } };
  }
}

export const MAX_HERO_UPGRADE = 5;

export function getHeroStats(heroId, tierOverride = null) {
  const cfg = STORE_CATALOG.find(i => i.id === heroId && i.category === 'hero')
    || STORE_CATALOG.find(i => i.category === 'hero');
  const rawTier = tierOverride !== null
    ? tierOverride
    : (gameState?.heroUpgrades?.[cfg.id] || 0);
  const tier = Math.max(0, Math.min(MAX_HERO_UPGRADE, parseInt(rawTier, 10) || 0));
  const maxHp = Math.round((cfg.maxHp || 100) + tier * (cfg.hpPerUpgrade || 0));
  const armor = Math.min(0.6, (cfg.armor || 0) + tier * (cfg.armorPerUpgrade || 0));
  const nextTier = Math.min(MAX_HERO_UPGRADE, tier + 1);
  const nextMaxHp = Math.round((cfg.maxHp || 100) + nextTier * (cfg.hpPerUpgrade || 0));
  const nextArmor = Math.min(0.6, (cfg.armor || 0) + nextTier * (cfg.armorPerUpgrade || 0));
  const costs = cfg.upgradeCosts || [];
  const upgradeCost = tier < MAX_HERO_UPGRADE ? (costs[tier] || 1000) : 0;
  return {
    cfg,
    tier,
    maxTier: MAX_HERO_UPGRADE,
    maxHp,
    armor,
    nextMaxHp,
    nextArmor,
    upgradeCost
  };
}

export function getHighestCompletedLevel() {
  const lp = gameState.levelProgress || {};
  const derived = Math.max(0, ...Object.values(lp).map(v => (v || 1) - 1));
  return Math.max(gameState.highestCompletedLevel || 0, derived);
}

export function getUnlockedLevel(mode) {
  if (!gameState.levelProgress) gameState.levelProgress = { ...defaultState.levelProgress };
  const max = (MODE_CONFIG[mode] || {}).maxLevels || 1;
  const p = parseInt(gameState.levelProgress[mode], 10);
  return Number.isFinite(p) ? Math.max(1, Math.min(p, max)) : 1;
}

export function completeLevel(mode, completedLevel) {
  if (!gameState.levelProgress) gameState.levelProgress = { ...defaultState.levelProgress };
  const max = (MODE_CONFIG[mode] || {}).maxLevels || 1;
  const current = getUnlockedLevel(mode);
  const doneLvl = completedLevel || 1;
  const next = Math.min(max, Math.max(current, doneLvl + 1));
  gameState.levelProgress[mode] = next;
  gameState.highestCompletedLevel = Math.max(gameState.highestCompletedLevel || 0, doneLvl);
  saveState();
  return next;
}

export const gameState = loadState();

export function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(gameState));
  window.dispatchEvent(new Event('stateUpdated'));
}

export function addCash(amount) {
  gameState.cash += amount;
  saveState();
}

export function addVipTicket(count = 1) {
  gameState.vipTickets += count;
  saveState();
}

// CrazyGames SDK v3 Integration (with safe local fallback)
let cgSdkReady = false;
let cgInitPromise = null;
let cgLoadingStarted = false;
let cgLoadingStopped = false;
let cgPlatformMuted = false;

function syncPlatformMute(settings) {
  cgPlatformMuted = Boolean(settings?.muteAudio);
  sfx.setExternalMute(cgPlatformMuted);
}

function notifyToast(msg) {
  window.dispatchEvent(new CustomEvent('gameToast', { detail: msg }));
}

export function initCrazyGamesSDK() {
  if (cgInitPromise) return cgInitPromise;
  cgInitPromise = (async () => {
    try {
      if (window.CrazyGames && window.CrazyGames.SDK && typeof window.CrazyGames.SDK.init === 'function') {
        await window.CrazyGames.SDK.init();
        cgSdkReady = true;
        if (!cgLoadingStarted) {
          cgLoadingStarted = true;
          window.CrazyGames.SDK.game?.loadingStart?.();
        }
        const gameModule = window.CrazyGames.SDK.game;
        if (gameModule) {
          syncPlatformMute(gameModule.settings);
          gameModule.addSettingsChangeListener?.(syncPlatformMute);
        }
      }
    } catch {
      cgSdkReady = false;
    }
    return cgSdkReady;
  })();
  return cgInitPromise;
}

export function cgLoadingStop() {
  if (cgLoadingStopped) return;
  cgLoadingStopped = true;
  try {
    if (cgSdkReady) window.CrazyGames?.SDK?.game?.loadingStop?.();
  } catch { /* ignore outside CrazyGames */ }
}

export function cgGameplayStart() {
  try {
    if (cgSdkReady) window.CrazyGames?.SDK?.game?.gameplayStart?.();
  } catch { /* ignore outside CrazyGames */ }
}

export function cgGameplayStop() {
  try {
    if (cgSdkReady) window.CrazyGames?.SDK?.game?.gameplayStop?.();
  } catch { /* ignore outside CrazyGames */ }
}

export function cgHappyTime() {
  try {
    if (cgSdkReady) window.CrazyGames?.SDK?.game?.happytime?.();
  } catch { /* ignore outside CrazyGames */ }
}

export function showMidgameAd(onDone) {
  const finish = () => { if (typeof onDone === 'function') onDone(); };
  if (!cgSdkReady || !window.CrazyGames?.SDK?.ad?.requestAd) {
    return finish();
  }
  try {
    window.CrazyGames.SDK.ad.requestAd('midgame', {
      adStarted: () => { sfx.setExternalMute(true); },
      adFinished: () => { sfx.setExternalMute(cgPlatformMuted); finish(); },
      adError: () => { sfx.setExternalMute(cgPlatformMuted); finish(); }
    });
  } catch {
    sfx.setExternalMute(cgPlatformMuted);
    finish();
  }
}

export function showRewardedAd(callback, onError = null) {
  const btn = document.activeElement;
  const oldText = btn && btn.tagName === 'BUTTON' ? btn.innerText : '';
  const restoreBtn = () => {
    if (btn && btn.tagName === 'BUTTON') {
      btn.disabled = false;
      btn.innerText = oldText;
    }
  };

  if (btn && btn.tagName === 'BUTTON') {
    btn.disabled = true;
    btn.innerText = '⏳ Loading Ad...';
  }

  if (cgSdkReady && window.CrazyGames?.SDK?.ad?.requestAd) {
    try {
      window.CrazyGames.SDK.ad.requestAd('rewarded', {
        adStarted: () => { sfx.setExternalMute(true); },
        adFinished: () => {
          sfx.setExternalMute(cgPlatformMuted);
          restoreBtn();
          if (typeof callback === 'function') callback();
        },
        adError: () => {
          sfx.setExternalMute(cgPlatformMuted);
          restoreBtn();
          notifyToast('📺 Ad unavailable right now. Please try again!');
          if (typeof onError === 'function') onError();
        }
      });
      return;
    } catch {
      sfx.setExternalMute(cgPlatformMuted);
      restoreBtn();
      notifyToast('📺 Ad unavailable right now. Please try again!');
      if (typeof onError === 'function') onError();
      return;
    }
  }

  // Local offline dev fallback when running outside CrazyGames without the SDK
  if (btn && btn.tagName === 'BUTTON') {
    btn.innerText = '⏳ Simulating Ad (2s)...';
  }
  setTimeout(() => {
    restoreBtn();
    if (typeof callback === 'function') callback();
  }, 1800);
}
