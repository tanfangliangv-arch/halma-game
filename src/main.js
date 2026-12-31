/**
 * Main Web + Mini-Game UI Orchestrator for 《千万别点错》 (Don't Misclick).
 * Features:
 * - 50+ escalating campaign levels + infinite Endless stages (Lv.51+)
 * - Non-repeating procedural 3D pixel art patterns with live solver verification
 * - Bright Tactile Toybox 3D UI with 4 switchable themes & zero-overlap HUD
 * - Upbeat joyful arcade-pop BGM & tactile escalating chain SFX
 */

import { countBlocks, previewMove, simulateMove } from './core/engine.js';
import {
  TOTAL_CAMPAIGN_LEVELS,
  generateFreshLevel,
  getLevel,
} from './core/levels.js';
import { getColor } from './core/palette.js';
import { findHintMove } from './core/solver.js';
import { Scene3DController } from './render/sceneController.js';
import { AudioEngine } from './audio/audioEngine.js';
import {
  initMiniGameHooks,
  loadStorage,
  saveStorage,
  shareChallenge,
  vibrate,
} from './platform/platform.js';

const STORAGE_KEY = 'qwbdc_save_v2';
const THEMES = [
  { cls: 'theme-sunny', name: '晴空积木风', light: true },
  { cls: 'theme-peach', name: '蜜桃糖果风', light: true },
  { cls: 'theme-mint', name: '薄荷奶油风', light: true },
  { cls: 'theme-night', name: '星夜霓虹风', light: false },
];

class DontMisclickApp {
  constructor() {
    this.canvas = document.getElementById('game-canvas');
    this.audio = new AudioEngine();
    this.save = this._loadSave();
    this.themeIndex = this.save.themeIndex || 0;

    this.audio.bgmEnabled = this.save.bgmEnabled !== false;
    this.audio.sfxEnabled = this.save.sfxEnabled !== false;

    this.currentLevelNumber = 1;
    this.currentLevel = getLevel(1, 0);
    this.grid = new Uint8Array(0);
    this.movesLeft = 0;
    this.movesUsed = 0;
    this.maxChainThisRun = 0;
    this.history = [];
    this.state = 'playing';
    this.lastHoverClusterKey = '';
    this.activeGalleryRange = '1-10';

    // Track seen pattern hashes in this session so "next level" & "换新图" NEVER repeat!
    this.seenPatternHashes = new Set();

    this.pointer = {
      down: false,
      pointerId: null,
      mode: null,
      startX: 0,
      startY: 0,
      lastX: 0,
      lastY: 0,
      hoveredCell: null,
      hoveredPreview: null,
      movedFar: false,
    };

    this._cacheDom();
    this._initScene();
    this._applyTheme();
    this._bindEvents();
    this._updateAudioButtons();
    this._initPlatformHooks();

    // Load Level 1 behind splash screen
    this.loadLevel(this.currentLevel, true);
    this._startLoop();
  }

  _loadSave() {
    return (
      loadStorage(STORAGE_KEY, null) || {
        bgmEnabled: true,
        sfxEnabled: true,
        themeIndex: 0,
        highestLevel: 1,
        records: {},
      }
    );
  }

  _persistSave() {
    saveStorage(STORAGE_KEY, this.save);
  }

  _cacheDom() {
    this.dom = {
      hoverPill: document.getElementById('hover-pill'),
      hoverDot: document.getElementById('hover-dot'),
      hoverText: document.getElementById('hover-text'),
      hoverChainTag: document.getElementById('hover-chain-tag'),
      comboStage: document.getElementById('combo-stage'),

      levelBadge: document.getElementById('hud-level-badge'),
      levelName: document.getElementById('hud-level-name'),
      levelSub: document.getElementById('hud-level-sub'),
      movesCard: document.getElementById('moves-card'),
      movesLeft: document.getElementById('hud-moves-left'),
      movesBar: document.getElementById('hud-moves-bar'),
      optimalChip: document.getElementById('hud-optimal-chip'),
      dangerChip: document.getElementById('hud-danger-chip'),
      viralTip: document.getElementById('hud-viral-tip'),
      blocksLeft: document.getElementById('hud-blocks-left'),
      progressFill: document.getElementById('hud-progress-fill'),

      btnLevels: document.getElementById('btn-levels'),
      btnBgm: document.getElementById('btn-bgm'),
      btnSfx: document.getElementById('btn-sfx'),
      btnTheme: document.getElementById('btn-theme'),
      btnHelp: document.getElementById('btn-help'),
      btnUndo: document.getElementById('btn-undo'),
      btnHint: document.getElementById('btn-hint'),
      btnShuffle: document.getElementById('btn-shuffle'),
      btnRestart: document.getElementById('btn-restart'),
      btnResetCam: document.getElementById('btn-reset-cam'),

      modalStart: document.getElementById('modal-start'),
      btnPlayNow: document.getElementById('btn-play-now'),
      btnJumpPanda: document.getElementById('btn-jump-panda'),
      btnJumpHard: document.getElementById('btn-jump-hard'),

      modalLevels: document.getElementById('modal-levels'),
      btnCloseLevels: document.getElementById('btn-close-levels'),
      tierTabs: document.getElementById('tier-tabs'),
      levelsGrid: document.getElementById('levels-grid'),
      btnGalleryEndless: document.getElementById('btn-gallery-endless'),

      modalResult: document.getElementById('modal-result'),
      resultStars: document.getElementById('result-stars'),
      resultTitle: document.getElementById('result-title'),
      resultSubtitle: document.getElementById('result-subtitle'),
      statMoves: document.getElementById('stat-moves'),
      statOptimal: document.getElementById('stat-optimal'),
      statChain: document.getElementById('stat-chain'),
      statRem: document.getElementById('stat-rem'),
      shareCopyText: document.getElementById('share-copy-text'),
      resultActionsWin: document.getElementById('result-actions-win'),
      resultActionsFail: document.getElementById('result-actions-fail'),
      btnNextLevel: document.getElementById('btn-next-level'),
      btnShareWin: document.getElementById('btn-share-win'),
      btnReplayWin: document.getElementById('btn-replay-win'),
      btnRevive: document.getElementById('btn-revive'),
      btnUndoFail: document.getElementById('btn-undo-fail'),
      btnRetryFail: document.getElementById('btn-retry-fail'),
      btnShuffleFail: document.getElementById('btn-shuffle-fail'),

      modalHelp: document.getElementById('modal-help'),
      btnCloseHelp: document.getElementById('btn-close-help'),
      btnHelpOk: document.getElementById('btn-help-ok'),
      toast: document.getElementById('toast'),
    };
  }

  _initScene() {
    this.scene = new Scene3DController(this.canvas, {
      onBlastWave: ({ chainLevel, clearedCount, screenX, screenY }) => {
        this.audio.playBlast(chainLevel, clearedCount);
        vibrate(chainLevel >= 2 || clearedCount >= 20 ? 'heavy' : 'medium');
        this._spawnFloatingCallout(chainLevel, clearedCount, screenX, screenY);
      },
      onBlockPop: (chainLevel, idx) => {
        this.audio.playPop(chainLevel, idx);
      },
      onLanding: (count) => {
        this.audio.playLanding(count);
        if (count >= 12) vibrate('light');
      },
      onTimelineComplete: (simResult) => {
        this._onMoveFinished(simResult);
      },
    });

    this._handleResize();
    window.addEventListener('resize', () => this._handleResize());
  }

  _handleResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.scene.resize(w, h, dpr);
  }

  _initPlatformHooks() {
    initMiniGameHooks({
      onPause: () => this.audio.stopBgm(),
      onResume: () => {
        if (this.audio.bgmEnabled && this.audio.unlocked) this.audio.startBgm();
      },
      getShareTitle: () => this._buildShareCopy(),
    });
  }

  _bindEvents() {
    const c = this.canvas;
    const ensureAudio = () => this.audio.unlock();
    window.addEventListener('pointerdown', ensureAudio, { once: true });

    c.addEventListener('pointerdown', (e) => this._onPointerDown(e));
    window.addEventListener('pointermove', (e) => this._onPointerMove(e));
    window.addEventListener('pointerup', (e) => this._onPointerUp(e));
    window.addEventListener('pointercancel', (e) => this._onPointerUp(e, true));
    c.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener('keydown', (e) => {
      if (e.key === 'z' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        this.undo();
      } else if (e.key === 'r' || e.key === 'R') {
        if (this._noModalOpen()) this.restartLevel();
      } else if (e.key === 'h' || e.key === 'H') {
        if (this._noModalOpen()) this.triggerHint();
      }
    });

    // Splash buttons
    this.dom.btnPlayNow.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playUiClick();
      this.dom.modalStart.classList.add('hidden');
      this._showToast('✨ 点击中间金色条纹，体验一击清屏！');
    });

    this.dom.btnJumpPanda.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playUiClick();
      this.dom.modalStart.classList.add('hidden');
      this.loadStage(5, false);
      this._showToast('🐼 第5关：立体大熊猫挑战！千万别点错！');
    });

    this.dom.btnJumpHard.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playUiClick();
      this.dom.modalStart.classList.add('hidden');
      this.loadStage(25, true);
      this._showToast('🔥 第25关：6色烧脑专家模式！');
    });

    // Top HUD
    this.dom.btnLevels.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playUiClick();
      this._openLevelGallery();
    });

    this.dom.btnBgm.addEventListener('click', () => {
      this.audio.unlock();
      const next = !this.audio.bgmEnabled;
      this.audio.setBgmEnabled(next);
      this.save.bgmEnabled = next;
      this._persistSave();
      this._updateAudioButtons();
      this.audio.playUiClick();
      this._showToast(next ? '🎵 欢快背景音乐已开启' : '🔇 背景音乐已关闭');
    });

    this.dom.btnSfx.addEventListener('click', () => {
      this.audio.unlock();
      const next = !this.audio.sfxEnabled;
      this.audio.setSfxEnabled(next);
      this.save.sfxEnabled = next;
      this._persistSave();
      this._updateAudioButtons();
      if (next) this.audio.playUiClick();
      this._showToast(next ? '🔊 震撼音效已开启' : '🔇 操作音效已静音');
    });

    this.dom.btnTheme.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playUiClick();
      this.themeIndex = (this.themeIndex + 1) % THEMES.length;
      this.save.themeIndex = this.themeIndex;
      this._persistSave();
      this._applyTheme();
      this._showToast(`🎨 已切换风格：${THEMES[this.themeIndex].name}`);
    });

    this.dom.btnHelp.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playUiClick();
      this.dom.modalHelp.classList.remove('hidden');
    });
    this.dom.btnCloseHelp.addEventListener('click', () => this.dom.modalHelp.classList.add('hidden'));
    this.dom.btnHelpOk.addEventListener('click', () => {
      this.audio.playUiClick();
      this.dom.modalHelp.classList.add('hidden');
    });

    // Bottom Dock
    this.dom.btnUndo.addEventListener('click', () => this.undo());
    this.dom.btnHint.addEventListener('click', () => this.triggerHint());
    this.dom.btnShuffle.addEventListener('click', () => this.shuffleCurrentDifficulty());
    this.dom.btnRestart.addEventListener('click', () => this.restartLevel());
    this.dom.btnResetCam.addEventListener('click', () => {
      this.audio.playUiClick();
      this.scene.resetCamera();
      this._showToast('🎯 3D 视角已复位');
    });

    // Level gallery modal
    this.dom.btnCloseLevels.addEventListener('click', () => {
      this.dom.modalLevels.classList.add('hidden');
    });

    this.dom.tierTabs.addEventListener('click', (e) => {
      const btn = e.target.closest('.tier-tab');
      if (!btn) return;
      this.audio.playUiClick();
      this.activeGalleryRange = btn.dataset.range;
      this._renderGalleryPage();
    });

    this.dom.btnGalleryEndless.addEventListener('click', () => {
      this.audio.playUiClick();
      this.dom.modalLevels.classList.add('hidden');
      const nextEndless = Math.max(TOTAL_CAMPAIGN_LEVELS + 1, this.currentLevelNumber + 1);
      this.loadStage(nextEndless, true);
      this._showToast(`♾️ 进入无尽魔王第 ${nextEndless} 关！`);
    });

    // Result modal buttons
    this.dom.btnNextLevel.addEventListener('click', () => {
      this.audio.playUiClick();
      this.dom.modalResult.classList.add('hidden');
      const nextNum = this.currentLevelNumber + 1;
      // Always generate a fresh non-repeating pattern for each new stage!
      this.loadStage(nextNum, nextNum !== 5);
    });

    this.dom.btnReplayWin.addEventListener('click', () => {
      this.audio.playUiClick();
      this.dom.modalResult.classList.add('hidden');
      this.shuffleCurrentDifficulty();
    });

    const handleShare = async () => {
      this.audio.playUiClick();
      const copy = this._buildShareCopy();
      const res = await shareChallenge({ title: copy, text: copy });
      if (res.ok && res.method === 'clipboard') {
        this._showToast('📋 战绩挑战文案已复制，快发给好友比步数！');
      } else if (res.ok) {
        this._showToast('📤 已呼出系统/小游戏分享面板！');
      } else {
        this._showToast('✨ 截图本界面即可发给好友挑战！');
      }
    };
    this.dom.btnShareWin.addEventListener('click', handleShare);

    this.dom.btnRevive.addEventListener('click', () => {
      this.audio.playHint();
      this.dom.modalResult.classList.add('hidden');
      this.movesLeft += 2;
      this.state = 'playing';
      this._updateHud();
      this._showToast('⚡ 极限续命 +2 步！稳住别点错！');
    });

    this.dom.btnUndoFail.addEventListener('click', () => {
      this.dom.modalResult.classList.add('hidden');
      this.state = 'playing';
      this.undo();
    });

    this.dom.btnRetryFail.addEventListener('click', () => {
      this.dom.modalResult.classList.add('hidden');
      this.restartLevel();
    });

    this.dom.btnShuffleFail.addEventListener('click', () => {
      this.dom.modalResult.classList.add('hidden');
      this.shuffleCurrentDifficulty();
    });
  }

  _noModalOpen() {
    return (
      this.dom.modalStart.classList.contains('hidden') &&
      this.dom.modalLevels.classList.contains('hidden') &&
      this.dom.modalResult.classList.contains('hidden') &&
      this.dom.modalHelp.classList.contains('hidden')
    );
  }

  _applyTheme() {
    const theme = THEMES[this.themeIndex] || THEMES[0];
    document.body.classList.remove(...THEMES.map((t) => t.cls));
    document.body.classList.add(theme.cls);
    if (this.scene) {
      this.scene.setLightTheme(theme.light);
    }
  }

  _updateAudioButtons() {
    this.dom.btnBgm.classList.toggle('muted', !this.audio.bgmEnabled);
    this.dom.btnSfx.classList.toggle('muted', !this.audio.sfxEnabled);
  }

  /**
   * Generate & load a stage by level number (1..50+ infinite).
   * When `freshRandom` is true, guarantees a brand-new unseen pattern at that exact difficulty tier!
   */
  loadStage(levelNumber, freshRandom = true) {
    this.currentLevelNumber = Math.max(1, Math.floor(levelNumber));
    let lv;
    if (freshRandom && this.currentLevelNumber > 1) {
      for (let tries = 0; tries < 5; tries++) {
        lv = generateFreshLevel(this.currentLevelNumber);
        const sig = `${lv.name}_${lv.blockCount}_${lv.grid[0]}_${lv.grid[lv.grid.length >> 1]}`;
        if (!this.seenPatternHashes.has(sig)) {
          this.seenPatternHashes.add(sig);
          break;
        }
      }
    } else {
      lv = getLevel(this.currentLevelNumber, 0);
    }
    this.loadLevel(lv, true);
  }

  shuffleCurrentDifficulty() {
    if (this.state === 'animating') return;
    this.audio.unlock();
    this.audio.playUiClick();
    const lv = generateFreshLevel(Math.max(2, this.currentLevelNumber));
    // Preserve current level number badge while swapping to brand new random puzzle
    lv.id = this.currentLevelNumber;
    lv.levelNumber = this.currentLevelNumber;
    this.loadLevel(lv, true);
    this._showToast(`🎲 已随机生成全新图案「${lv.name}」（最优 ${lv.optimalMoves} 步）！`);
  }

  loadLevel(level, animateIntro = true) {
    this.currentLevel = level;
    this.currentLevelNumber = level.levelNumber || level.id || 1;
    this.grid = new Uint8Array(level.grid);
    this.movesLeft = level.maxMoves;
    this.movesUsed = 0;
    this.maxChainThisRun = 0;
    this.history = [];
    this.state = 'playing';
    this._clearHover();

    this.scene.loadGrid(this.grid, level.width, level.height, animateIntro);
    this._updateHud();
  }

  restartLevel() {
    if (this.state === 'animating') return;
    this.audio.playUiClick();
    this.loadLevel(this.currentLevel, true);
  }

  _updateHud() {
    const lv = this.currentLevel;
    const rem = countBlocks(this.grid);
    const pct = lv.blockCount > 0 ? Math.round(((lv.blockCount - rem) / lv.blockCount) * 100) : 100;

    this.dom.levelBadge.textContent = `第${this.currentLevelNumber}关`;
    this.dom.levelName.textContent = lv.name;
    this.dom.levelSub.textContent = `${lv.badge} · ${lv.colorCount || 4}色 · ${lv.blockCount}块`;

    this.dom.movesLeft.textContent = String(this.movesLeft);
    this.dom.optimalChip.textContent = `目标最优 ${lv.optimalMoves} 步`;

    const movePct = Math.max(0, Math.min(100, Math.round((this.movesLeft / Math.max(1, lv.maxMoves)) * 100)));
    this.dom.movesBar.style.width = `${movePct}%`;

    const isDanger = this.movesLeft <= 2 && rem > 0;
    this.dom.movesCard.classList.toggle('danger', isDanger);
    this.dom.dangerChip.classList.toggle('hidden', !isDanger);
    this.audio.setTensionMode(isDanger);

    this.dom.viralTip.textContent = lv.viralPrompt;
    this.dom.blocksLeft.textContent = `剩余 ${rem} / ${lv.blockCount} 块`;
    this.dom.progressFill.style.width = `${pct}%`;

    this.dom.btnUndo.disabled = this.history.length === 0 || this.state === 'animating';
  }

  // ===== Pointer & 3D Picking =====

  _onPointerDown(e) {
    if (!this._noModalOpen()) return;
    if (this.state !== 'playing') return;

    const rect = this.canvas.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;

    this.pointer.down = true;
    this.pointer.pointerId = e.pointerId;
    this.pointer.startX = px;
    this.pointer.startY = py;
    this.pointer.lastX = px;
    this.pointer.lastY = py;
    this.pointer.movedFar = false;

    if (e.button === 2 || e.shiftKey) {
      this.pointer.mode = 'orbit';
      this.canvas.classList.add('dragging');
      this._clearHover();
      return;
    }

    const hit = this.scene.pickVoxelAt(px, py);
    if (hit) {
      this.pointer.mode = 'block';
      this._updateHoverAt(px, py, hit);
    } else {
      this.pointer.mode = 'orbit';
      this.canvas.classList.add('dragging');
      this._clearHover();
    }
  }

  _onPointerMove(e) {
    if (!this._noModalOpen()) return;
    const rect = this.canvas.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;

    if (this.pointer.down) {
      const dx = px - this.pointer.lastX;
      const dy = py - this.pointer.lastY;
      this.pointer.lastX = px;
      this.pointer.lastY = py;

      if (Math.hypot(px - this.pointer.startX, py - this.pointer.startY) > 10) {
        this.pointer.movedFar = true;
      }

      if (this.pointer.mode === 'orbit') {
        this.scene.orbitBy(dx, dy);
        return;
      }

      if (this.pointer.mode === 'block' && this.state === 'playing') {
        const hit = this.scene.pickVoxelAt(px, py);
        this._updateHoverAt(px, py, hit);
        return;
      }
    }

    if (this.state === 'playing' && e.pointerType === 'mouse') {
      const hit = this.scene.pickVoxelAt(px, py);
      this._updateHoverAt(px, py, hit);
    }
  }

  _onPointerUp(e, cancelled = false) {
    if (!this.pointer.down) return;
    const mode = this.pointer.mode;
    const hovered = this.pointer.hoveredCell;

    this.pointer.down = false;
    this.pointer.mode = null;
    this.canvas.classList.remove('dragging');

    if (cancelled || mode !== 'block' || this.state !== 'playing') return;

    const rect = this.canvas.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const releaseHit = this.scene.pickVoxelAt(px, py) || (this.pointer.movedFar ? null : hovered);

    if (releaseHit) {
      this._executeMove(releaseHit.x, releaseHit.y);
    } else {
      this._clearHover();
    }
  }

  _updateHoverAt(px, py, hit) {
    if (!hit) {
      this._clearHover();
      return;
    }

    this.pointer.hoveredCell = hit;
    this.canvas.classList.add('hovering-block');

    const prev = previewMove(
      this.grid,
      this.currentLevel.width,
      this.currentLevel.height,
      hit.x,
      hit.y,
      this.currentLevel.chainThreshold
    );
    if (!prev) {
      this._clearHover();
      return;
    }

    this.pointer.hoveredPreview = prev;
    const clusterKey = `${prev.cluster.color}_${prev.cluster.cells.length}_${prev.cluster.cells[0].x}_${prev.cluster.cells[0].y}`;
    if (clusterKey !== this.lastHoverClusterKey) {
      this.lastHoverClusterKey = clusterKey;
      this.scene.setHoverCluster(prev.cluster, prev.triggersChain);
      this.audio.playHover(prev.immediateCount, prev.triggersChain);
    }

    const col = getColor(prev.cluster.color);
    const pill = this.dom.hoverPill;
    pill.classList.remove('hidden');
    pill.classList.toggle('is-chain', prev.triggersChain);
    pill.style.left = `${Math.max(82, Math.min(window.innerWidth - 82, px))}px`;
    pill.style.top = `${Math.max(96, py - 10)}px`;

    this.dom.hoverDot.style.backgroundColor = col.hex;
    this.dom.hoverText.textContent = `${col.name} ×${prev.immediateCount}`;

    if (prev.clearsAll) {
      this.dom.hoverChainTag.textContent = '★ 一击清屏!';
      this.dom.hoverChainTag.classList.remove('hidden');
    } else if (prev.triggersChain) {
      this.dom.hoverChainTag.textContent = '⚡ 触发连锁!';
      this.dom.hoverChainTag.classList.remove('hidden');
    } else {
      this.dom.hoverChainTag.classList.add('hidden');
    }
  }

  _clearHover() {
    this.pointer.hoveredCell = null;
    this.pointer.hoveredPreview = null;
    this.lastHoverClusterKey = '';
    this.canvas.classList.remove('hovering-block');
    this.dom.hoverPill.classList.add('hidden');
    if (this.scene) this.scene.setHoverCluster(null, false);
  }

  // ===== Gameplay Actions =====

  _executeMove(x, y) {
    if (this.state !== 'playing' || this.movesLeft <= 0) return;

    const lv = this.currentLevel;
    const sim = simulateMove(this.grid, lv.width, lv.height, x, y, lv.chainThreshold, true);
    if (!sim.valid) return;

    this.history.push({
      grid: new Uint8Array(this.grid),
      movesLeft: this.movesLeft,
      movesUsed: this.movesUsed,
      maxChain: this.maxChainThisRun,
    });

    this.movesLeft--;
    this.movesUsed++;
    if (sim.maxChain > this.maxChainThisRun) {
      this.maxChainThisRun = sim.maxChain;
    }

    this._clearHover();
    this.state = 'animating';
    this._updateHud();

    this.scene.playMoveTimeline(sim);
  }

  _onMoveFinished(simResult) {
    this.grid = new Uint8Array(simResult.finalGrid);
    this._updateHud();

    if (simResult.clearedAll) {
      this.state = 'won';
      this.audio.setTensionMode(false);
      this.audio.playVictory();
      vibrate('heavy');
      this.scene.spawnVictoryFireworks();
      this._recordVictory();
      setTimeout(() => this._showResultModal(true), 500);
      return;
    }

    if (this.movesLeft <= 0) {
      this.state = 'lost';
      this.audio.setTensionMode(false);
      this.audio.playFail();
      vibrate('heavy');
      setTimeout(() => this._showResultModal(false), 360);
      return;
    }

    this.state = 'playing';
    this._updateHud();
  }

  undo() {
    if (this.state === 'animating' || this.history.length === 0) return;
    const prev = this.history.pop();
    this.grid = prev.grid;
    this.movesLeft = prev.movesLeft;
    this.movesUsed = prev.movesUsed;
    this.maxChainThisRun = prev.maxChain;
    this.state = 'playing';
    this._clearHover();
    this.scene.syncGridImmediate(this.grid, this.currentLevel.width, this.currentLevel.height);
    this.audio.playUndo();
    vibrate('light');
    this._updateHud();
  }

  triggerHint() {
    if (this.state !== 'playing') return;
    this.audio.unlock();
    const lv = this.currentLevel;
    const hint = findHintMove(this.grid, lv.width, lv.height, this.movesLeft, lv.chainThreshold);
    if (!hint) {
      this._showToast('当前盘面已清空！');
      return;
    }
    const prev = previewMove(this.grid, lv.width, lv.height, hint.x, hint.y, lv.chainThreshold);
    if (prev) {
      this.scene.setHintCluster(prev.cluster);
      this.audio.playHint();
      vibrate('light');
      const col = getColor(prev.cluster.color);
      this._showToast(
        hint.solvable
          ? `💡 黄金破局点已高亮：点击【${col.name}】色块！`
          : `💡 建议点击高亮的【${col.name}】色块（或撤回重来）`
      );
    }
  }

  _spawnFloatingCallout(chainLevel, clearedCount, sx, sy) {
    const el = document.createElement('div');
    const isChain = chainLevel >= 2;
    el.className = `float-callout ${isChain ? 'chain-mega' : 'chain-normal'}`;

    const clampedX = Math.max(90, Math.min(window.innerWidth - 90, sx));
    const clampedY = Math.max(120, Math.min(window.innerHeight - 175, sy));
    el.style.left = `${clampedX}px`;
    el.style.top = `${clampedY}px`;

    if (chainLevel >= 5) {
      el.innerHTML = `神级连爆 ×${chainLevel}!!<span class="float-sub">轰碎 ${clearedCount} 块</span>`;
    } else if (chainLevel >= 3) {
      el.innerHTML = `超级连锁 ×${chainLevel}!<span class="float-sub">轰碎 ${clearedCount} 块</span>`;
    } else if (chainLevel === 2) {
      el.innerHTML = `连锁爆破 ×2!<span class="float-sub">+${clearedCount} 块共振</span>`;
    } else {
      el.innerHTML = `-${clearedCount}`;
    }

    this.dom.comboStage.appendChild(el);
    setTimeout(() => el.remove(), 980);
  }

  _computeStars() {
    const lv = this.currentLevel;
    if (this.movesUsed <= lv.optimalMoves) return 3;
    if (this.movesUsed <= Math.min(lv.maxMoves, lv.optimalMoves + 1)) return 2;
    return 1;
  }

  _recordVictory() {
    const lvNum = this.currentLevelNumber;
    const stars = this._computeStars();
    const old = this.save.records[lvNum];
    this.save.highestLevel = Math.max(this.save.highestLevel || 1, lvNum + 1);
    this.save.records[lvNum] = {
      stars: Math.max(stars, old?.stars || 0),
      bestMoves: old ? Math.min(this.movesUsed, old.bestMoves) : this.movesUsed,
      bestChain: Math.max(this.maxChainThisRun, old?.bestChain || 0),
    };
    this._persistSave();
  }

  _buildShareCopy() {
    const lv = this.currentLevel;
    const rem = countBlocks(this.grid);
    if (rem === 0) {
      return `【千万别点错】我在第${this.currentLevelNumber}关「${lv.name}」(${lv.colorCount}色/${lv.blockCount}块) 仅用 ${this.movesUsed} 步清屏，打出 ${this.maxChainThisRun} 连爆！你能比我少用几步？`;
    }
    return `【千万别点错】我在第${this.currentLevelNumber}关「${lv.name}」最后只剩 ${rem} 块惜败！来帮我看看先点哪里！`;
  }

  _showResultModal(won) {
    const lv = this.currentLevel;
    const rem = countBlocks(this.grid);

    if (won) {
      const stars = this._computeStars();
      this.dom.resultStars.textContent = '★'.repeat(stars) + '☆'.repeat(3 - stars);
      this.dom.resultTitle.textContent =
        this.movesUsed === 1 ? '一击清屏！封神操作！' : stars === 3 ? '三星完美通关！' : '成功清屏！';
      this.dom.resultSubtitle.textContent =
        this.movesUsed <= lv.optimalMoves
          ? `达成理论最优步数！第 ${this.currentLevelNumber + 1} 关难度继续升级！`
          : `还差 ${this.movesUsed - lv.optimalMoves} 步追平最优，下一关将随机生成全新高难图案！`;
    } else {
      this.dom.resultStars.textContent = '💥';
      this.dom.resultTitle.textContent = rem <= 6 ? `就差最后 ${rem} 块！` : '步数耗尽 · 点错了一步！';
      this.dom.resultSubtitle.textContent =
        rem <= 6 ? '最后几块怎么消除？撤回一步重新规划连锁路径！' : '换一个起手色块，或点击「换张新图」挑战全新布局！';
    }

    this.dom.statMoves.textContent = `${this.movesUsed} / ${lv.maxMoves}`;
    this.dom.statOptimal.textContent = `${lv.optimalMoves} 步`;
    this.dom.statChain.textContent = `×${Math.max(1, this.maxChainThisRun)}`;
    this.dom.statRem.textContent = `${rem} 块`;
    this.dom.shareCopyText.textContent = this._buildShareCopy();

    this.dom.resultActionsWin.classList.toggle('hidden', !won);
    this.dom.resultActionsFail.classList.toggle('hidden', won);
    this.dom.modalResult.classList.remove('hidden');
  }

  // ===== 50+ Level Gallery =====

  _openLevelGallery() {
    // Auto-select tab matching current level
    const n = this.currentLevelNumber;
    this.activeGalleryRange = n <= 10 ? '1-10' : n <= 25 ? '11-25' : n <= 40 ? '26-40' : '41-50';
    this._renderGalleryPage();
    this.dom.modalLevels.classList.remove('hidden');
  }

  _renderGalleryPage() {
    const [startStr, endStr] = this.activeGalleryRange.split('-');
    const start = Number(startStr);
    const end = Number(endStr);

    // Highlight active tab
    const tabs = this.dom.tierTabs.querySelectorAll('.tier-tab');
    tabs.forEach((t) => t.classList.toggle('active', t.dataset.range === this.activeGalleryRange));

    const container = this.dom.levelsGrid;
    container.innerHTML = '';

    for (let num = start; num <= end; num++) {
      const lv = getLevel(num, 0);
      const rec = this.save.records[num];
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = `level-tile ${this.currentLevelNumber === num ? 'current' : ''}`;

      const thumbCanvas = this._renderPixelThumbnail(lv);
      const starsStr = rec ? '★'.repeat(rec.stars) + '☆'.repeat(3 - rec.stars) : '☆☆☆';
      const bestStr = rec ? `最佳 ${rec.bestMoves} 步` : `限 ${lv.maxMoves} 步`;

      tile.innerHTML = `
        <div class="level-thumb-wrap"></div>
        <div class="level-tile-head">
          <span class="tile-badge">${lv.badge}</span>
          <span class="tile-stars">${starsStr}</span>
        </div>
        <div class="tile-name">第${num}关 · ${lv.name}</div>
        <div class="tile-meta">${lv.colorCount}色 · ${lv.blockCount}块 · ${bestStr}</div>
      `;
      tile.querySelector('.level-thumb-wrap').appendChild(thumbCanvas);

      tile.addEventListener('click', () => {
        this.audio.playUiClick();
        this.dom.modalLevels.classList.add('hidden');
        this.loadStage(num, num > 1 && num !== 5);
      });

      container.appendChild(tile);
    }
  }

  _renderPixelThumbnail(lv) {
    const canvas = document.createElement('canvas');
    const px = 3;
    canvas.width = lv.width * px;
    canvas.height = lv.height * px;
    canvas.className = 'level-thumb-canvas';
    const ctx = canvas.getContext('2d');
    for (let y = 0; y < lv.height; y++) {
      for (let x = 0; x < lv.width; x++) {
        const cId = lv.grid[y * lv.width + x];
        if (cId === 0) continue;
        ctx.fillStyle = getColor(cId).hex;
        ctx.fillRect(x * px, y * px, px - 0.25, px - 0.25);
      }
    }
    return canvas;
  }

  _showToast(msg) {
    const t = this.dom.toast;
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => t.classList.add('hidden'), 2600);
  }

  _startLoop() {
    let last = performance.now();
    const tick = (now) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;
      this.scene.updateAndRender(dt);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__QWBDC_APP__ = new DontMisclickApp();
});
