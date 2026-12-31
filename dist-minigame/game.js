/**
 * Pure Mini-Game Entry Point (zero DOM) for WeChat Mini Game (wx) & Douyin Mini Game (tt).
 * Runs 50+ infinite escalating non-repeating 3D voxel levels with upbeat procedural BGM & SFX.
 */

import { countBlocks, previewMove, simulateMove } from './src/core/engine.js';
import { generateFreshLevel, getLevel } from './src/core/levels.js';
import { findHintMove } from './src/core/solver.js';
import { Scene3DController } from './src/render/sceneController.js';
import { AudioEngine } from './src/audio/audioEngine.js';
import { initMiniGameHooks, vibrate } from './src/platform/platform.js';

const api = typeof tt !== 'undefined' ? tt : typeof wx !== 'undefined' ? wx : null;

if (api && typeof api.createCanvas === 'function') {
  const sys = api.getSystemInfoSync();
  const canvas = api.createCanvas();
  const dpr = Math.min(sys.pixelRatio || 2, 2);
  const viewW = sys.windowWidth;
  const viewH = sys.windowHeight;

  const audio = new AudioEngine();
  let levelNum = 1;
  let level = getLevel(levelNum, 0);
  let grid = new Uint8Array(level.grid);
  let movesLeft = level.maxMoves;
  let movesUsed = 0;
  let state = 'playing';

  const scene = new Scene3DController(canvas, {
    onBlastWave: ({ chainLevel, clearedCount }) => {
      audio.playBlast(chainLevel, clearedCount);
      vibrate(chainLevel >= 2 ? 'heavy' : 'medium');
    },
    onBlockPop: (chainLevel, idx) => audio.playPop(chainLevel, idx),
    onLanding: (count) => audio.playLanding(count),
    onTimelineComplete: (sim) => {
      grid = new Uint8Array(sim.finalGrid);
      if (sim.clearedAll) {
        state = 'won';
        audio.playVictory();
        scene.spawnVictoryFireworks();
        api.showModal({
          title: `第${levelNum}关通关！${level.name}`,
          content: `仅用 ${movesUsed} 步清屏（最优 ${level.optimalMoves} 步）！下一关随机生成更高难度新图案！`,
          confirmText: '下一关',
          cancelText: '换新图重玩',
          success: (res) => {
            if (res.confirm) {
              levelNum++;
            }
            loadStage(levelNum, levelNum !== 5);
          },
        });
      } else if (movesLeft <= 0) {
        state = 'lost';
        audio.playFail();
        const rem = countBlocks(grid);
        api.showModal({
          title: `仅剩 ${rem} 块！千万别点错`,
          content: '步数已耗尽，重来或领取 +2 步破局提示？',
          confirmText: '换新图重开',
          cancelText: '+2步提示',
          success: (res) => {
            if (res.confirm) {
              loadStage(levelNum, true);
            } else {
              movesLeft += 2;
              state = 'playing';
              const h = findHintMove(grid, level.width, level.height, movesLeft, level.chainThreshold);
              if (h) {
                const p = previewMove(grid, level.width, level.height, h.x, h.y, level.chainThreshold);
                if (p) scene.setHintCluster(p.cluster);
              }
            }
          },
        });
      } else {
        state = 'playing';
      }
    },
  });

  function loadStage(num, fresh = true) {
    levelNum = num;
    level = fresh && num > 1 ? generateFreshLevel(num) : getLevel(num, 0);
    grid = new Uint8Array(level.grid);
    movesLeft = level.maxMoves;
    movesUsed = 0;
    state = 'playing';
    scene.loadGrid(grid, level.width, level.height, true);
  }

  scene.setLightTheme(false); // Mini-Game raw WebGL canvas defaults to crisp dark studio backdrop
  scene.resize(viewW, viewH, dpr);
  loadStage(1, false);

  initMiniGameHooks({
    onPause: () => audio.stopBgm(),
    onResume: () => {
      if (audio.bgmEnabled && audio.unlocked) audio.startBgm();
    },
    getShareTitle: () => `《千万别点错》第${levelNum}关「${level.name}」：${level.viralPrompt}`,
  });

  let touchMode = null;
  let lastX = 0;
  let lastY = 0;
  let hoverHit = null;

  api.onTouchStart((e) => {
    audio.unlock();
    if (!e.touches || !e.touches.length || state !== 'playing') return;
    const t = e.touches[0];
    lastX = t.clientX;
    lastY = t.clientY;
    const hit = scene.pickVoxelAt(t.clientX, t.clientY);
    if (hit) {
      touchMode = 'block';
      hoverHit = hit;
      const p = previewMove(grid, level.width, level.height, hit.x, hit.y, level.chainThreshold);
      if (p) {
        scene.setHoverCluster(p.cluster, p.triggersChain);
        audio.playHover(p.immediateCount, p.triggersChain);
      }
    } else {
      touchMode = 'orbit';
      hoverHit = null;
      scene.setHoverCluster(null, false);
    }
  });

  api.onTouchMove((e) => {
    if (!e.touches || !e.touches.length || state !== 'playing') return;
    const t = e.touches[0];
    const dx = t.clientX - lastX;
    const dy = t.clientY - lastY;
    lastX = t.clientX;
    lastY = t.clientY;

    if (touchMode === 'orbit') {
      scene.orbitBy(dx, dy);
    } else if (touchMode === 'block') {
      const hit = scene.pickVoxelAt(t.clientX, t.clientY);
      hoverHit = hit;
      if (hit) {
        const p = previewMove(grid, level.width, level.height, hit.x, hit.y, level.chainThreshold);
        scene.setHoverCluster(p ? p.cluster : null, p ? p.triggersChain : false);
      } else {
        scene.setHoverCluster(null, false);
      }
    }
  });

  api.onTouchEnd(() => {
    if (touchMode === 'block' && hoverHit && state === 'playing' && movesLeft > 0) {
      const sim = simulateMove(grid, level.width, level.height, hoverHit.x, hoverHit.y, level.chainThreshold, true);
      if (sim.valid) {
        movesLeft--;
        movesUsed++;
        state = 'animating';
        scene.playMoveTimeline(sim);
      }
    }
    touchMode = null;
    hoverHit = null;
    scene.setHoverCluster(null, false);
  });

  let lastTs = Date.now();
  function loop() {
    const now = Date.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
    lastTs = now;
    scene.updateAndRender(dt);
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
}
