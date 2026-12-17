import {
  gameState,
  saveState,
  addCash,
  addVipTicket,
  showRewardedAd,
  getHighestCompletedLevel,
  STORE_CATALOG,
  getHeroStats,
  DAILY_REWARDS,
  PRIZES_LIST,
  MODE_CONFIG
} from './state.js';
import { sfx } from './audio.js';
import { storePreview } from './storePreview.js';

export function initUI(onStartGameCallback) {
  let selectedMode = gameState.lastMode || 'alone';
  let selectedMap = gameState.lastMap || 'docks';
  let selectedLevel = 1;
  let toastTimer = null;

  function showToast(msg) {
    const el = document.getElementById('toast-banner');
    if (!el) return;
    el.innerText = msg;
    el.classList.remove('hidden');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 2400);
  }
  window.addEventListener('gameToast', e => {
    if (e?.detail) showToast(e.detail);
  });

  function syncSelectionCards() {
    document.querySelectorAll('#mode-list .select-card').forEach(c => {
      c.classList.toggle('active', c.dataset.mode === selectedMode);
    });
    document.querySelectorAll('#map-list .select-card').forEach(c => {
      c.classList.toggle('active', c.dataset.map === selectedMap);
    });
    const quickBtn = document.getElementById('btn-quick-play');
    if (quickBtn) {
      const cfg = MODE_CONFIG[selectedMode] || { maxLevels: 1 };
      const lvl = Math.max(1, Math.min(gameState.levelProgress?.[selectedMode] || 1, cfg.maxLevels));
      quickBtn.innerText = `⚡ QUICK PLAY (${selectedMode.toUpperCase()} • LVL ${lvl})`;
    }
  }

  // Top Bar Sync
  function refreshTopBar() {
    document.getElementById('cash-display').innerText = gameState.cash;
    document.getElementById('vip-display').innerText = gameState.vipTickets;
    document.getElementById('btn-sound').innerText = gameState.soundOn ? '🔊' : '🔇';
    syncSelectionCards();
  }
  window.addEventListener('stateUpdated', refreshTopBar);
  refreshTopBar();

  // Sound Toggle
  document.getElementById('btn-sound').onclick = () => {
    gameState.soundOn = !gameState.soundOn;
    saveState();
  };

  // Screen Navigation
  function showScreen(id) {
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    document.getElementById(id).classList.add('active');
    if (id === 'screen-menu') syncSelectionCards();
  }

  document.getElementById('btn-quick-play')?.addEventListener('click', () => {
    const cfg = MODE_CONFIG[selectedMode] || { maxLevels: 1 };
    const lvl = Math.max(1, Math.min(gameState.levelProgress?.[selectedMode] || 1, cfg.maxLevels));
    if (selectedMode === 'boss') {
      if (gameState.vipTickets <= 0) {
        openModal('modal-vip');
        return;
      }
      gameState.vipTickets -= 1;
      saveState();
    }
    selectedLevel = lvl;
    showScreen('screen-hud');
    onStartGameCallback(selectedMode, selectedMap, selectedLevel);
  });

  document.getElementById('btn-play').onclick = () => showScreen('screen-select');

  // Levels Screen Logic
  function renderLevelGrid() {
    const box = document.getElementById('level-grid');
    box.innerHTML = '';
    const config = MODE_CONFIG[selectedMode] || { maxLevels: 1 };
    const progress = Math.max(1, Math.min(gameState.levelProgress?.[selectedMode] || 1, config.maxLevels));

    const titleEl = document.getElementById('level-mode-title');
    if (titleEl) titleEl.innerText = `${selectedMode.toUpperCase()} — Select Level`;

    for (let i = 1; i <= config.maxLevels; i++) {
      const card = document.createElement('div');
      card.className = 'level-card';

      let status = '🔒';
      if (i < progress) status = '✅';
      else if (i === progress) status = '▶';

      if (i > progress) card.classList.add('locked');

      let nameStr = `Level ${i}`;
      if (selectedMode === 'boss' && config.names) {
        nameStr = config.names[i - 1];
      }

      card.innerHTML = `<span>${status}</span><h4>${nameStr}</h4>`;
      if (i <= progress) {
        card.onclick = () => {
          if (selectedMode === 'boss') {
            if (gameState.vipTickets <= 0) {
              openModal('modal-vip');
              return;
            }
            gameState.vipTickets -= 1;
            saveState();
          }
          selectedLevel = i;
          showScreen('screen-hud');
          onStartGameCallback(selectedMode, selectedMap, selectedLevel);
        };
      } else {
        card.onclick = () => showToast(`🔒 Level ${i} locked! Complete Level ${progress} first.`);
      }
      box.appendChild(card);
    }
  }

  document.getElementById('btn-select-next').onclick = () => {
    showScreen('screen-levels');
    renderLevelGrid();
  };

  document.querySelectorAll('.btn-back').forEach(btn => {
    btn.onclick = () => showScreen(btn.dataset.screen);
  });

  // Mode & Map Selection Cards
  document.querySelectorAll('#mode-list .select-card').forEach(card => {
    card.onclick = () => {
      selectedMode = card.dataset.mode;
      gameState.lastMode = selectedMode;
      saveState();
      syncSelectionCards();
    };
  });

  document.querySelectorAll('#map-list .select-card').forEach(card => {
    card.onclick = () => {
      selectedMap = card.dataset.map;
      gameState.lastMap = selectedMap;
      saveState();
      syncSelectionCards();
    };
  });

  // Modals Open/Close
  const overlay = document.getElementById('modal-overlay');
  let storeFilter = 'all';

  function openModal(modalId) {
    overlay.classList.remove('hidden');
    document.querySelectorAll('.modal').forEach(m => m.classList.add('hidden'));
    document.getElementById(modalId).classList.remove('hidden');
    if (modalId === 'modal-store') {
      renderStore();
      storePreview.start();
    } else {
      storePreview.stop();
    }
    if (modalId === 'modal-daily') renderDaily();
    if (modalId === 'modal-prizes') renderPrizes();
  }
  function closeModals() {
    storePreview.stop();
    overlay.classList.add('hidden');
  }

  document.querySelectorAll('#store-tabs .store-tab').forEach(tab => {
    tab.onclick = () => {
      document.querySelectorAll('#store-tabs .store-tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      storeFilter = tab.dataset.cat;
      renderStore();
    };
  });

  document.querySelectorAll('.btn-nav').forEach(btn => {
    btn.onclick = () => openModal(btn.dataset.open);
  });
  document.querySelectorAll('.close-modal').forEach(btn => {
    btn.onclick = closeModals;
  });

  // VIP Modal Actions
  document.getElementById('btn-buy-vip').onclick = () => {
    if (gameState.cash >= 500) {
      gameState.cash -= 500;
      addVipTicket(1);
      sfx.reward();
      closeModals();
    } else {
      showToast('Not enough Cash! Need 💵 500');
    }
  };
  document.getElementById('btn-ad-vip').onclick = () => {
    showRewardedAd(() => {
      addVipTicket(1);
      sfx.reward();
      closeModals();
    });
  };

  // Render Store (Soldiers, Guns, Blades, Bombs, Shield) with live 3D asset previews
  function renderStore() {
    const box = document.getElementById('store-items');
    box.innerHTML = '';

    const items = STORE_CATALOG.filter(item => {
      if (storeFilter === 'all') return true;
      if (storeFilter === 'gear') {
        return item.category === 'bomb' || item.category === 'shield' || item.category === 'medkit';
      }
      return item.category === storeFilter;
    });

    const visibleIds = [];
    const categoryLabels = {
      hero: 'SOLDIER',
      gun: 'GUN',
      knife: 'BLADE',
      medkit: 'HEALTH',
      bomb: 'EXPLOSIVE',
      shield: 'SHIELD'
    };

    items.forEach(item => {
      visibleIds.push(item.id);
      const unlocked = gameState.unlockedItems.includes(item.id);
      const reqLevel = item.reqLevel || 0;
      const completedLvl = getHighestCompletedLevel();
      const brokenLocks = Array.isArray(gameState.brokenLocks) ? gameState.brokenLocks : [];
      const lockBroken = brokenLocks.includes(item.id);
      const levelLocked = !unlocked && reqLevel > 0 && completedLvl < reqLevel && !lockBroken;

      // Only the item directly after an already-unlocked item can break its level lock with Ads
      const catList = STORE_CATALOG.filter(i => i.category === item.category);
      const catIdx = catList.findIndex(i => i.id === item.id);
      const prevUnlocked = catIdx > 0 && gameState.unlockedItems.includes(catList[catIdx - 1].id);
      const canBreakLockWithAd = levelLocked && prevUnlocked && (item.lockAdCost || 0) > 0;
      const equipped =
        gameState.equippedGun === item.id ||
        gameState.equippedKnife === item.id ||
        gameState.equippedHero === item.id;
      const card = document.createElement('div');
      card.className = `store-card cat-${item.category}${equipped ? ' is-equipped' : ''}${levelLocked ? ' is-locked' : ''}`;

      const badge = categoryLabels[item.category] || 'ITEM';
      let statsHtml = '';
      if (item.category === 'gun') {
        const rpm = Math.round(60000 / (item.rate || 140));
        const dps = Math.round(((item.damage || 0) * 1000) / (item.rate || 140));
        const lockChip = levelLocked ? `<span class="stat-chip lock-chip">🔒 LVL ${reqLevel}</span>` : '';
        const fireModeChip = item.semiAuto ? `<span class="stat-chip">SEMI</span>` : `<span class="stat-chip">AUTO</span>`;
        statsHtml = `<div class="store-stats">${lockChip}${fireModeChip}<span class="stat-chip">DMG ${item.damage}</span><span class="stat-chip">${dps} DPS</span><span class="stat-chip">${rpm} RPM</span><span class="stat-chip">MAG ${item.mag}</span></div>`;
      } else if (item.category === 'knife') {
        const dps = Math.round(((item.damage || 0) * 1000) / (item.rate || 350));
        const lockChip = levelLocked ? `<span class="stat-chip lock-chip">🔒 LVL ${reqLevel}</span>` : '';
        statsHtml = `<div class="store-stats">${lockChip}<span class="stat-chip">DMG ${item.damage}</span><span class="stat-chip">${dps} DPS</span><span class="stat-chip">RANGE ${item.range || 3.6}m</span></div>`;
      } else if (item.category === 'medkit') {
        statsHtml = `<div class="store-stats"><span class="stat-chip">+40 HP</span><span class="stat-chip">OWNED ${gameState.medkits}</span></div>`;
      } else if (item.category === 'bomb') {
        statsHtml = `<div class="store-stats"><span class="stat-chip">BLAST 140</span><span class="stat-chip">OWNED ${gameState.bombs}</span></div>`;
      } else if (item.category === 'shield') {
        statsHtml = `<div class="store-stats"><span class="stat-chip">85% BLOCK</span><span class="stat-chip">OWNED ${gameState.shields}</span></div>`;
      } else if (item.category === 'hero') {
        const hs = getHeroStats(item.id);
        const lockChip = levelLocked ? `<span class="stat-chip lock-chip">🔒 LVL ${reqLevel}</span>` : '';
        const upgLabel = unlocked ? `UPG ${hs.tier}/${hs.maxTier}` : `BASE LVL 0`;
        const armorPct = Math.round(hs.armor * 1000) / 10;
        const pips = unlocked
          ? `<div class="hero-upg-bar">${Array.from({ length: hs.maxTier }, (_, i) => `<span class="hero-upg-pip${i < hs.tier ? ' filled' : ''}"></span>`).join('')}</div>`
          : '';
        statsHtml = `<div class="store-stats">${lockChip}<span class="stat-chip">HP ${hs.maxHp}</span><span class="stat-chip">ARMOR ${armorPct}%</span><span class="stat-chip">${upgLabel}</span></div>${pips}`;
      }

      let btnHtml = '';
      const adDone = (gameState.adProgress?.[item.id]) || 0;
      const adTotal = item.adCost || 1;
      const adLabel = adTotal > 1 ? `📺 Ad (${adDone}/${adTotal})` : `📺 1 Ad`;
      const isConsumable = item.category === 'bomb' || item.category === 'shield' || item.category === 'medkit';

      if (isConsumable) {
        if (item.adUnlock) {
          btnHtml = `<div class="store-actions"><button class="btn-primary" data-buy="${item.id}">Buy 3x (💵 ${item.price})</button><button class="btn-ad" data-ad="${item.id}">📺 +1 (1 Ad)</button></div>`;
        } else {
          btnHtml = `<button class="btn-primary" data-buy="${item.id}">Buy 3x (💵 ${item.price})</button>`;
        }
      } else if (unlocked && item.category === 'hero') {
        const hs = getHeroStats(item.id);
        const equipBtn = equipped
          ? `<button class="btn-nav" disabled>✅ Equipped</button>`
          : `<button class="btn-primary" data-equip="${item.id}">Equip</button>`;
        const upgBtn = hs.tier < hs.maxTier
          ? `<button class="btn-upgrade" data-upgrade-hero="${item.id}" title="Next: ${hs.nextMaxHp} HP • ${Math.round(hs.nextArmor * 1000) / 10}% Armor">⬆ +HP (💵 ${hs.upgradeCost})</button>`
          : `<button class="btn-nav" disabled>⭐ MAX 5/5</button>`;
        btnHtml = `<div class="store-actions">${equipBtn}${upgBtn}</div>`;
      } else if (unlocked) {
        btnHtml = equipped
          ? `<button class="btn-nav" disabled>✅ Equipped</button>`
          : `<button class="btn-primary" data-equip="${item.id}">Equip</button>`;
      } else if (levelLocked && canBreakLockWithAd) {
        const lockDone = (gameState.lockAdProgress?.[item.id]) || 0;
        const lockNeed = item.lockAdCost || 4;
        btnHtml = `<div class="store-actions"><button class="btn-locked" data-locked="${reqLevel}">🔒 Lvl ${reqLevel} (${completedLvl}/${reqLevel})</button><button class="btn-ad" data-break-lock="${item.id}">📺 Break Lock (${lockDone}/${lockNeed})</button></div>`;
      } else if (levelLocked) {
        btnHtml = `<button class="btn-locked" data-locked="${reqLevel}">🔒 Complete Lvl ${reqLevel} (${completedLvl}/${reqLevel}) • 💵 ${item.price}</button>`;
      } else if (item.price > 0 && item.adUnlock) {
        btnHtml = `<div class="store-actions"><button class="btn-primary" data-buy="${item.id}">Buy 💵 ${item.price}</button><button class="btn-ad" data-ad="${item.id}">${adLabel}</button></div>`;
      } else if (item.adUnlock) {
        btnHtml = `<button class="btn-ad" data-ad="${item.id}">${adLabel}</button>`;
      } else {
        btnHtml = `<button class="btn-primary" data-buy="${item.id}">Buy 💵 ${item.price}</button>`;
      }

      card.innerHTML = `
        <div class="store-preview">
          <canvas class="store-preview-canvas"></canvas>
          <span class="store-preview-status">Loading 3D...</span>
          <span class="store-preview-tag">${badge}</span>
          <span class="store-preview-hint">3D • Drag</span>
        </div>
        <div>
          <h4>${item.name}</h4>
          <p style="font-size:0.78rem;color:#94a3b8;margin:4px 0 6px">${item.desc}</p>
          ${statsHtml}
        </div>
        ${btnHtml}
      `;
      box.appendChild(card);

      const canvas = card.querySelector('.store-preview-canvas');
      const statusEl = card.querySelector('.store-preview-status');
      storePreview.bindCard(item, canvas, statusEl);
    });

    storePreview.setVisibleItems(visibleIds);

    box.querySelectorAll('[data-locked]').forEach(b => {
      b.onclick = () => showToast(`🔒 Complete Level ${b.dataset.locked} first to unlock purchase!`);
    });

    box.querySelectorAll('[data-break-lock]').forEach(b => {
      b.onclick = () => {
        const it = STORE_CATALOG.find(i => i.id === b.dataset.breakLock);
        if (!it) return;
        const catList = STORE_CATALOG.filter(i => i.category === it.category);
        const catIdx = catList.findIndex(i => i.id === it.id);
        const prevUnlocked = catIdx > 0 && gameState.unlockedItems.includes(catList[catIdx - 1].id);
        if (!prevUnlocked) {
          return showToast('🔒 Unlock the previous weapon first!');
        }
        showRewardedAd(() => {
          if (!gameState.lockAdProgress) gameState.lockAdProgress = {};
          if (!Array.isArray(gameState.brokenLocks)) gameState.brokenLocks = [];
          const need = it.lockAdCost || 4;
          const nextCount = (gameState.lockAdProgress[it.id] || 0) + 1;
          gameState.lockAdProgress[it.id] = nextCount;
          if (nextCount >= need) {
            if (!gameState.brokenLocks.includes(it.id)) {
              gameState.brokenLocks.push(it.id);
            }
            showToast(`🔓 Level Lock Broken for ${it.name}! You can buy it now!`);
          } else {
            showToast(`📺 Lock Break Ad ${nextCount}/${need} for ${it.name}!`);
          }
          sfx.reward();
          saveState();
          renderStore();
        });
      };
    });

    box.querySelectorAll('[data-buy]').forEach(b => {
      b.onclick = () => {
        const it = STORE_CATALOG.find(i => i.id === b.dataset.buy);
        const lockBroken = Array.isArray(gameState.brokenLocks) && gameState.brokenLocks.includes(it.id);
        if ((it.reqLevel || 0) > 0 && getHighestCompletedLevel() < it.reqLevel && !lockBroken) {
          return showToast(`🔒 Complete Level ${it.reqLevel} first!`);
        }
        if (gameState.cash < it.price) return showToast('Not enough Cash!');
        gameState.cash -= it.price;
        if (it.category === 'bomb') gameState.bombs += 3;
        else if (it.category === 'shield') gameState.shields += 3;
        else if (it.category === 'medkit') gameState.medkits += 3;
        else gameState.unlockedItems.push(it.id);
        sfx.reward();
        saveState();
        renderStore();
      };
    });

    box.querySelectorAll('[data-ad]').forEach(b => {
      b.onclick = () => {
        const it = STORE_CATALOG.find(i => i.id === b.dataset.ad);
        if (!it) return;
        const lockBroken = Array.isArray(gameState.brokenLocks) && gameState.brokenLocks.includes(it.id);
        if ((it.reqLevel || 0) > 0 && getHighestCompletedLevel() < it.reqLevel && !lockBroken) {
          return showToast(`🔒 Complete Level ${it.reqLevel} first!`);
        }
        showRewardedAd(() => {
          if (it.category === 'shield') {
            gameState.shields += 1;
            showToast('🛡️ +1 Titan Shield added!');
          } else if (it.category === 'medkit') {
            gameState.medkits += 1;
            showToast('❤️ +1 Field Medkit added!');
          } else if (it.category === 'bomb') {
            gameState.bombs += 1;
            showToast('💣 +1 Frag Bomb added!');
          } else {
            if (!gameState.adProgress) gameState.adProgress = {};
            const need = it.adCost || 1;
            const nextCount = (gameState.adProgress[it.id] || 0) + 1;
            gameState.adProgress[it.id] = nextCount;
            if (nextCount >= need) {
              if (!gameState.unlockedItems.includes(it.id)) {
                gameState.unlockedItems.push(it.id);
              }
              showToast(`🎉 ${it.name} Unlocked!`);
            } else {
              showToast(`📺 Ad ${nextCount}/${need} watched for ${it.name}!`);
            }
          }
          sfx.reward();
          saveState();
          renderStore();
        });
      };
    });

    box.querySelectorAll('[data-equip]').forEach(b => {
      b.onclick = () => {
        const it = STORE_CATALOG.find(i => i.id === b.dataset.equip);
        if (it.category === 'gun') gameState.equippedGun = it.id;
        if (it.category === 'knife') gameState.equippedKnife = it.id;
        if (it.category === 'hero') gameState.equippedHero = it.id;
        saveState();
        renderStore();
      };
    });

    box.querySelectorAll('[data-upgrade-hero]').forEach(b => {
      b.onclick = () => {
        const heroId = b.dataset.upgradeHero;
        const hs = getHeroStats(heroId);
        if (hs.tier >= hs.maxTier) return showToast('⭐ Soldier already at Max Level 5!');
        if (gameState.cash < hs.upgradeCost) return showToast(`Need 💵 ${hs.upgradeCost} to upgrade!`);
        gameState.cash -= hs.upgradeCost;
        if (!gameState.heroUpgrades) gameState.heroUpgrades = {};
        gameState.heroUpgrades[heroId] = hs.tier + 1;
        sfx.powerup();
        saveState();
        const nextStats = getHeroStats(heroId);
        showToast(`⬆ ${hs.cfg.name} UPG ${nextStats.tier}/5! (${nextStats.maxHp} HP • ${Math.round(nextStats.armor * 1000) / 10}% Armor)`);
        renderStore();
      };
    });
  }

  // Spin Wheel & Surprise Box
  const wheelPrizes = [
    { label: '💵 250 Cash', fn: () => addCash(250) },
    { label: '🎟️ 1 VIP Ticket', fn: () => addVipTicket(1) },
    { label: '💣 3 Frag Bombs', fn: () => { gameState.bombs += 3; saveState(); } },
    { label: '💵 500 Cash', fn: () => addCash(500) }
  ];

  let isSpinning = false;
  document.getElementById('btn-spin').onclick = () => {
    if (isSpinning) return;
    const today = new Date().toDateString();
    const spinBtn = document.getElementById('btn-spin');
    const doSpin = () => {
      isSpinning = true;
      if (spinBtn) spinBtn.disabled = true;
      const wheel = document.getElementById('wheel-visual');
      wheel.style.transition = 'transform 1s ease-out';
      wheel.style.transform = `rotate(${720 + Math.random() * 360}deg)`;
      setTimeout(() => {
        const win = wheelPrizes[Math.floor(Math.random() * wheelPrizes.length)];
        win.fn();
        sfx.reward();
        document.getElementById('spin-result').innerText = `🎉 Won: ${win.label}`;
        isSpinning = false;
        if (spinBtn) spinBtn.disabled = false;
      }, 1000);
    };

    if (gameState.lastSpinDate !== today) {
      gameState.lastSpinDate = today;
      saveState();
      doSpin();
    } else {
      showRewardedAd(doSpin);
    }
  };

  function openSurpriseBox() {
    const win = wheelPrizes[Math.floor(Math.random() * wheelPrizes.length)];
    win.fn();
    sfx.reward();
    document.getElementById('box-result').innerText = `🎁 Box Opened: ${win.label}!`;
  }

  document.getElementById('btn-box-cash').onclick = () => {
    if (gameState.cash < 300) return showToast('Need 💵 300!');
    gameState.cash -= 300;
    saveState();
    openSurpriseBox();
  };
  document.getElementById('btn-box-ad').onclick = () => showRewardedAd(openSurpriseBox);

  // Daily 7-Day Rewards
  function renderDaily() {
    const grid = document.getElementById('daily-grid');
    grid.innerHTML = '';
    const today = new Date().toDateString();
    const rewardMeta = {
      cash: { icon: '💵', sub: 'Combat Funds' },
      bomb: { icon: '💣', sub: 'Tactical Explosives' },
      vip: { icon: '🎟️', sub: 'Lucky Spin Pass' },
      mega: { icon: '👑', sub: '7-Day Grand Streak Jackpot' }
    };

    const claimedToday = gameState.lastDailyDate === today;
    const cycleFinishedToday = claimedToday && gameState.dailyDay === 1;

    DAILY_REWARDS.forEach(d => {
      const isCurrent = !claimedToday && d.day === gameState.dailyDay;
      const isClaimed = cycleFinishedToday || d.day < gameState.dailyDay;
      const isTomorrow = claimedToday && !cycleFinishedToday && d.day === gameState.dailyDay;
      const isMega = d.day === 7;
      const meta = rewardMeta[d.type] || { icon: '🎁', sub: 'Daily Bonus' };
      const title = d.type === 'mega'
        ? '2 VIP + 💵 1,000'
        : d.label.replace(/^\S+\s*/, '');

      const stateClass = isCurrent ? 'is-current' : (isClaimed ? 'is-claimed' : 'is-locked');
      const badgeText = isCurrent
        ? '⚡ READY'
        : isClaimed
          ? '✓ CLAIMED'
          : isTomorrow
            ? '⏳ TOMORROW'
            : isMega
              ? '🏆 JACKPOT'
              : 'UPCOMING';

      const card = document.createElement('div');
      card.className = `daily-card type-${d.type} ${stateClass}${isMega ? ' is-mega' : ''}`;
      card.innerHTML = `
        <div class="daily-card-top">
          <span class="daily-day-pill">DAY ${d.day}</span>
          <span class="daily-state-badge">${badgeText}</span>
        </div>
        <div class="daily-card-body">
          <div class="daily-icon-ring"><span>${meta.icon}</span></div>
          <div class="daily-info">
            <div class="daily-reward-title">${title}</div>
            <div class="daily-reward-sub">${meta.sub}</div>
          </div>
        </div>
        <div class="daily-footer">
          ${isCurrent
            ? `<button class="btn-primary daily-claim-btn" id="claim-daily">🎁 Claim Reward</button>`
            : `<span class="daily-status ${isClaimed ? 'claimed' : 'locked'}">${isClaimed ? '✅ Claimed' : isTomorrow ? '⏳ Come Back Tomorrow' : '🔒 Locked'}</span>`
          }
        </div>
      `;
      grid.appendChild(card);
    });

    const claimBtn = document.getElementById('claim-daily');
    if (claimBtn) {
      claimBtn.onclick = () => {
        if (gameState.lastDailyDate === today) return;
        const reward = DAILY_REWARDS[gameState.dailyDay - 1];
        if (reward.type === 'cash') addCash(reward.amount);
        if (reward.type === 'bomb') { gameState.bombs += reward.amount; saveState(); }
        if (reward.type === 'vip') addVipTicket(reward.amount);
        if (reward.type === 'mega') { addCash(1000); addVipTicket(2); }
        gameState.lastDailyDate = today;
        gameState.dailyDay = gameState.dailyDay >= 7 ? 1 : gameState.dailyDay + 1;
        sfx.reward();
        saveState();
        showToast(`🎁 Day ${reward ? DAILY_REWARDS.indexOf(reward) + 1 : ''} claimed! Come back tomorrow!`);
        renderDaily();
      };
    }
  }

  // Prizes / Missions
  function renderPrizes() {
    const list = document.getElementById('prizes-list');
    list.innerHTML = '';
    PRIZES_LIST.forEach(p => {
      const current = gameState[p.stat] || 0;
      const clamped = Math.min(current, p.target);
      const pct = Math.min(100, Math.round((clamped / p.target) * 100));
      const done = current >= p.target;
      const claimed = gameState.claimedPrizes.includes(p.id);

      const card = document.createElement('div');
      card.className = `prize-row${claimed ? ' is-claimed' : done ? ' is-ready' : ''}`;
      card.innerHTML = `
        <div class="prize-top">
          <strong>${p.title}</strong>
          <span class="prize-reward-pill">💵 ${p.reward}</span>
        </div>
        <div class="prize-progress-wrap">
          <div class="prize-progress-meta">
            <span>Progress</span>
            <span>${clamped} / ${p.target}</span>
          </div>
          <div class="prize-bar-bg">
            <div class="prize-bar-fill" style="width: ${pct}%"></div>
          </div>
        </div>
        <div class="prize-footer">
          ${claimed
            ? '<span class="prize-status claimed">✅ Claimed</span>'
            : done
              ? `<button class="btn-primary prize-claim-btn" data-prize="${p.id}">Claim 💵 ${p.reward}</button>`
              : '<span class="prize-status pending">⏳ In Progress</span>'}
        </div>
      `;
      list.appendChild(card);
    });

    list.querySelectorAll('[data-prize]').forEach(b => {
      b.onclick = () => {
        const p = PRIZES_LIST.find(x => x.id === b.dataset.prize);
        if (!p || gameState.claimedPrizes.includes(p.id)) return;
        gameState.claimedPrizes.push(p.id);
        addCash(p.reward);
        sfx.reward();
        renderPrizes();
      };
    });
  }

  return { showScreen, openVipModal: () => openModal('modal-vip') };
}
