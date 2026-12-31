/**
 * 3D Scene Controller for 《千万别点错》.
 * Orchestrates:
 * - Deterministic 3D voxel sculpture synced with core engine
 * - Radial wave detonation, micro hit-stop, camera trauma shake, and dynamic blast lighting
 * - Pre-allocated 3D tumbling debris particle pool with real pedestal floor bounce
 * - Smooth gravity drop, horizontal center-compaction, and elastic squash-and-stretch landings
 * - Interactive 3D orbit camera + exact ray-AABB 3D voxel picking
 */

import { getColor, PALETTE } from '../core/palette.js';
import {
  intersectRayAABB,
  mat4Create,
  mat4Invert,
  mat4LookAt,
  mat4Multiply,
  mat4Perspective,
  projectToScreen,
  unprojectRay,
} from './math3d.js';
import { InstancedVoxelRenderer } from './glRenderer.js';

const MAX_PARTICLES = 900;
const AMBIENT_COUNT = 36;

export class Scene3DController {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.callbacks = callbacks; // { onBlastWave, onBlockPop, onLanding, onChainBanner, onTimelineComplete }
    this.renderer = new InstancedVoxelRenderer(canvas);

    this.width = 16;
    this.height = 14;
    this.viewW = 800;
    this.viewH = 600;
    this.dpr = 1;

    // Matrices (pre-allocated, zero per-frame allocations)
    this.projMat = mat4Create();
    this.viewMat = mat4Create();
    this.viewProjMat = mat4Create();
    this.invViewProjMat = mat4Create();
    this.cameraPos = [0, 2, 28];

    // Camera orbit & spring targets
    this.baseYaw = 0.08;
    this.basePitch = 0.12;
    this.yaw = this.baseYaw;
    this.pitch = this.basePitch;
    this.targetYaw = this.baseYaw;
    this.targetPitch = this.basePitch;
    this.baseDist = 28;
    this.dist = 36;
    this.targetDist = 28;
    this.trauma = 0;
    this.zoomKick = 0;
    this.hitStopTimer = 0;
    this.time = 0;

    // Dynamic point light flash on blast
    this.flash = { x: 0, y: 0, z: 4, r: 1, g: 1, b: 1, intensity: 0 };

    // Voxel render state
    this.voxels = []; // Active board voxels
    this.hoverKeys = new Set();
    this.hoverTriggersChain = false;
    this.hintKeys = new Set();
    this.hintTimer = 0;

    // Shockwave rings
    this.shockwaves = [];

    // Active animation timeline (from engine.simulateMove)
    this.timeline = null;
    this.isAnimating = false;

    // Pre-allocated 3D debris particle pool
    this.particles = new Array(MAX_PARTICLES);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles[i] = {
        active: false,
        x: 0, y: 0, z: 0,
        vx: 0, vy: 0, vz: 0,
        rx: 0, ry: 0, rz: 0,
        vrx: 0, vry: 0, vrz: 0,
        scale: 0.3,
        life: 0,
        maxLife: 1,
        r: 1, g: 1, b: 1,
        gr: 1, gg: 1, gb: 1,
        emissive: 0,
      };
    }
    this.particleCursor = 0;

    // Visual studio mode ('light' | 'dark') for adaptive pedestal & ambient cubes
    this.isLightTheme = true;

    // Subtle floating ambient background cubes for parallax depth
    this.ambientCubes = [];
    for (let i = 0; i < AMBIENT_COUNT; i++) {
      const col = getColor((i % 9) + 2);
      this.ambientCubes.push({
        x: (Math.random() - 0.5) * 44,
        y: (Math.random() - 0.5) * 34,
        z: -9 - Math.random() * 14,
        scale: 0.22 + Math.random() * 0.38,
        speed: 0.35 + Math.random() * 0.65,
        phase: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 0.9,
        r: col.rgb[0] * 0.55,
        g: col.rgb[1] * 0.55,
        b: col.rgb[2] * 0.55,
        gr: col.glow[0],
        gg: col.glow[1],
        gb: col.glow[2],
      });
    }
  }

  gridToWorldX(gx) {
    return gx - (this.width - 1) * 0.5;
  }

  gridToWorldY(gy) {
    // gy=height-1 rests on floorY + 0.5; gy=0 is at the top
    return (this.height - 1 - gy) - (this.height - 1) * 0.5;
  }

  getFloorY() {
    return -this.height * 0.5;
  }

  resize(viewW, viewH, dpr = 1) {
    this.viewW = Math.max(1, viewW);
    this.viewH = Math.max(1, viewH);
    this.dpr = Math.min(dpr, 2); // Cap DPR at 2 for buttery 60fps on 3x mobile displays
    this.renderer.resize(this.viewW, this.viewH, this.dpr);
    this._recomputeFraming();
  }

  _recomputeFraming() {
    const aspect = this.viewW / this.viewH;
    const fovy = (38 * Math.PI) / 180;
    const tanHalfY = Math.tan(fovy * 0.5);
    const tanHalfX = tanHalfY * aspect;

    // Leave clean breathing room for top HUD & bottom controls on both desktop & mobile portrait
    const padW = this.width + 5.2;
    const padH = this.height + 9.0;
    const distY = (padH * 0.5) / tanHalfY;
    const distX = (padW * 0.5) / tanHalfX;

    this.baseDist = Math.max(distY, distX, 18) + 2.4;
    this.targetDist = this.baseDist;
  }

  setLightTheme(isLight) {
    this.isLightTheme = Boolean(isLight);
  }

  resetCamera() {
    this.targetYaw = this.baseYaw;
    this.targetPitch = this.basePitch;
    this.targetDist = this.baseDist;
  }

  orbitBy(deltaX, deltaY) {
    this.targetYaw = Math.max(-0.68, Math.min(0.68, this.targetYaw + deltaX * 0.0065));
    this.targetPitch = Math.max(-0.34, Math.min(0.46, this.targetPitch + deltaY * 0.0055));
  }

  /**
   * Load a level grid with a satisfying bottom-to-top 3D build cascade.
   */
  loadGrid(grid, width, height, animateIntro = true) {
    this.width = width;
    this.height = height;
    this.timeline = null;
    this.isAnimating = false;
    this.hoverKeys.clear();
    this.hintKeys.clear();
    this.shockwaves.length = 0;

    this._recomputeFraming();
    if (animateIntro) {
      this.dist = this.baseDist * 1.18;
      this.yaw = this.baseYaw - 0.16;
      this.targetYaw = this.baseYaw;
      this.targetPitch = this.basePitch;
    }

    this.voxels = [];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const color = grid[y * width + x];
        if (color === 0) continue;
        const wx = this.gridToWorldX(x);
        const wy = this.gridToWorldY(y);
        const rowFromBottom = height - 1 - y;
        const delay = animateIntro ? rowFromBottom * 0.012 + Math.abs(x - width * 0.5) * 0.006 : 0;

        this.voxels.push({
          gx: x,
          gy: y,
          color,
          x: wx,
          y: wy,
          z: 0,
          targetX: wx,
          targetY: wy,
          startX: wx,
          startY: wy,
          scale: animateIntro ? 0.001 : 1.0,
          squashY: 1.0,
          squashVel: 0,
          emissive: 0,
          introDelay: delay,
          introTimer: animateIntro ? 0 : 1,
          // Detonation state
          dying: false,
          dieDelay: 0,
          dieElapsed: 0,
          popped: false,
          // Move animation state
          moving: false,
          moveElapsed: 0,
          moveDuration: 0.28,
        });
      }
    }
  }

  /**
   * Immediately sync voxels to a grid snapshot (used for Undo).
   */
  syncGridImmediate(grid, width, height) {
    this.loadGrid(grid, width, height, false);
    // Small tactile bounce on all blocks so undo feels responsive
    for (let i = 0; i < this.voxels.length; i++) {
      this.voxels[i].squashY = 1.12;
    }
  }

  setHoverCluster(cluster, triggersChain = false) {
    this.hoverKeys.clear();
    this.hoverTriggersChain = triggersChain;
    if (cluster && cluster.cells) {
      for (let i = 0; i < cluster.cells.length; i++) {
        const c = cluster.cells[i];
        this.hoverKeys.add(c.y * this.width + c.x);
      }
    }
  }

  setHintCluster(cluster) {
    this.hintKeys.clear();
    this.hintTimer = 4.0;
    if (cluster && cluster.cells) {
      for (let i = 0; i < cluster.cells.length; i++) {
        const c = cluster.cells[i];
        this.hintKeys.add(c.y * this.width + c.x);
      }
    }
  }

  clearHint() {
    this.hintKeys.clear();
    this.hintTimer = 0;
  }

  /**
   * Project grid coordinate (gx, gy) to viewport pixels for floating UI badges.
   */
  projectGridToViewport(gx, gy, zOffset = 0.6) {
    const wx = this.gridToWorldX(gx);
    const wy = this.gridToWorldY(gy);
    const p = projectToScreen(this.viewProjMat, wx, wy, zOffset);
    if (!p) return null;
    return {
      x: p.nx * this.viewW,
      y: p.ny * this.viewH,
    };
  }

  /**
   * Exact 3D Ray-Box picking from viewport coordinates (px, py).
   */
  pickVoxelAt(px, py) {
    if (this.isAnimating) return null;
    const ndcX = (px / this.viewW) * 2 - 1;
    const ndcY = 1 - (py / this.viewH) * 2;
    const ray = unprojectRay(this.invViewProjMat, ndcX, ndcY);

    let bestHit = null;
    let bestT = Infinity;

    for (let i = 0; i < this.voxels.length; i++) {
      const v = this.voxels[i];
      if (v.dying || v.popped) continue;
      const h = 0.505;
      const t = intersectRayAABB(
        ray.origin,
        ray.dir,
        v.x - h,
        v.y - h,
        v.z - h,
        v.x + h,
        v.y + h,
        v.z + h
      );
      if (t >= 0 && t < bestT) {
        bestT = t;
        bestHit = { x: v.gx, y: v.gy, color: v.color };
      }
    }
    return bestHit;
  }

  /**
   * Play back a complete move timeline produced by engine.simulateMove().
   */
  playMoveTimeline(simResult) {
    if (!simResult || !simResult.valid || !simResult.steps.length) return;
    this.hoverKeys.clear();
    this.clearHint();
    this.isAnimating = true;
    this.timeline = {
      simResult,
      stepIndex: 0,
      phase: 'init_step', // init_step -> blast -> fall -> pause -> next
      phaseTimer: 0,
      maxWaveDuration: 0,
      maxFallDuration: 0,
    };
  }

  /**
   * Spawn celebratory 3D confetti fountain on Victory!
   */
  spawnVictoryFireworks() {
    const colorIds = [3, 4, 5, 6, 7, 8, 9];
    const floorY = this.getFloorY();
    for (let i = 0; i < 180; i++) {
      const col = getColor(colorIds[i % colorIds.length]);
      const angle = Math.random() * Math.PI * 2;
      const speed = 3 + Math.random() * 9;
      this._spawnParticle(
        (Math.random() - 0.5) * this.width * 0.65,
        floorY + 1 + Math.random() * 3,
        (Math.random() - 0.5) * 4,
        Math.cos(angle) * speed,
        10 + Math.random() * 14,
        Math.sin(angle) * speed * 0.8 + 2,
        0.24 + Math.random() * 0.24,
        1.4 + Math.random() * 1.1,
        col,
        0.7
      );
    }
  }

  _spawnParticle(x, y, z, vx, vy, vz, scale, maxLife, col, emissive = 0.25) {
    const p = this.particles[this.particleCursor];
    this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;

    p.active = true;
    p.x = x; p.y = y; p.z = z;
    p.vx = vx; p.vy = vy; p.vz = vz;
    p.rx = Math.random() * 6.28;
    p.ry = Math.random() * 6.28;
    p.rz = Math.random() * 6.28;
    p.vrx = (Math.random() - 0.5) * 14;
    p.vry = (Math.random() - 0.5) * 14;
    p.vrz = (Math.random() - 0.5) * 14;
    p.scale = scale;
    p.life = 0;
    p.maxLife = maxLife;
    p.r = col.rgb[0];
    p.g = col.rgb[1];
    p.b = col.rgb[2];
    p.gr = col.glow[0];
    p.gg = col.glow[1];
    p.gb = col.glow[2];
    p.emissive = emissive;
  }

  _spawnBlockDebris(voxel, blastOriginX, blastOriginY, shardsPerBlock, chainBoost) {
    const col = getColor(voxel.color);
    let dx = voxel.x - blastOriginX;
    let dy = voxel.y - blastOriginY;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len;
    dy /= len;

    for (let i = 0; i < shardsPerBlock; i++) {
      const spread = 2.4 + Math.random() * 4.5 + chainBoost * 1.4;
      const vx = dx * spread * (0.45 + Math.random() * 0.75) + (Math.random() - 0.5) * 4.2;
      const vy = dy * spread * 0.35 + 4.2 + Math.random() * 6.2 + chainBoost * 1.3;
      const vz = 2.8 + Math.random() * 6.5 + chainBoost * 1.2;
      this._spawnParticle(
        voxel.x + (Math.random() - 0.5) * 0.45,
        voxel.y + (Math.random() - 0.5) * 0.45,
        voxel.z + (Math.random() - 0.5) * 0.45,
        vx,
        vy,
        vz,
        0.22 + Math.random() * 0.22,
        0.65 + Math.random() * 0.55,
        col,
        0.45
      );
    }
  }

  _addShockwave(wx, wy, colorId, maxRadius, duration = 0.45) {
    const col = getColor(colorId);
    this.shockwaves.push({
      x: wx,
      y: wy,
      z: 0.9,
      radius: 0.5,
      maxRadius,
      elapsed: 0,
      duration,
      r: col.glow[0],
      g: col.glow[1],
      b: col.glow[2],
      alpha: 0.95,
    });
  }

  _triggerBlastFlash(wx, wy, colorId, intensity) {
    const col = getColor(colorId);
    this.flash.x = wx;
    this.flash.y = wy;
    this.flash.z = 3.2;
    this.flash.r = col.glow[0];
    this.flash.g = col.glow[1];
    this.flash.b = col.glow[2];
    this.flash.intensity = Math.max(this.flash.intensity, intensity);
  }

  _updateTimeline(dt) {
    const tl = this.timeline;
    if (!tl) return;

    const step = tl.simResult.steps[tl.stepIndex];
    if (!step) {
      this.isAnimating = false;
      this.timeline = null;
      if (this.callbacks.onTimelineComplete) {
        this.callbacks.onTimelineComplete(tl.simResult);
      }
      return;
    }

    if (tl.phase === 'init_step') {
      // Build fast lookup from grid key to voxel
      const voxelMap = new Map();
      for (let i = 0; i < this.voxels.length; i++) {
        const v = this.voxels[i];
        voxelMap.set(v.gy * this.width + v.gx, v);
      }

      // Compute adaptive wave timing so both small (4-block) and massive (450-block) blasts feel snappy!
      let globalMaxDist = 1;
      for (let c = 0; c < step.clusters.length; c++) {
        if (step.clusters[c].maxDist > globalMaxDist) {
          globalMaxDist = step.clusters[c].maxDist;
        }
      }
      const perRingDelay = Math.min(0.022, 0.24 / Math.max(1, globalMaxDist));
      const shardsPerBlock = step.clearedCount > 140 ? 1 : step.clearedCount > 45 ? 2 : 3;

      let sumWX = 0;
      let sumWY = 0;
      let totalCells = 0;

      for (let c = 0; c < step.clusters.length; c++) {
        const cl = step.clusters[c];
        const origWX = this.gridToWorldX(cl.originX);
        const origWY = this.gridToWorldY(cl.originY);
        const cenWX = this.gridToWorldX(cl.centerX);
        const cenWY = this.gridToWorldY(cl.centerY);

        for (let i = 0; i < cl.cells.length; i++) {
          const cell = cl.cells[i];
          const v = voxelMap.get(cell.y * this.width + cell.x);
          if (!v) continue;
          v.dying = true;
          v.dieDelay = cell.dist * perRingDelay;
          v.dieElapsed = 0;
          v.popped = false;
          v.blastOriginX = origWX;
          v.blastOriginY = origWY;
          v.shardsPerBlock = shardsPerBlock;
          v.chainLevel = step.chainLevel;
          sumWX += v.x;
          sumWY += v.y;
          totalCells++;
        }

        // Spawn 3D shockwave ring on significant clusters or any chain wave
        if (cl.cells.length >= 6 || step.chainLevel >= 2) {
          const radius = Math.min(18, 3.8 + Math.sqrt(cl.cells.length) * 1.1 + step.chainLevel * 1.5);
          this._addShockwave(cenWX, cenWY, cl.color, radius, 0.42 + step.chainLevel * 0.04);
        }
      }

      const avgX = totalCells > 0 ? sumWX / totalCells : 0;
      const avgY = totalCells > 0 ? sumWY / totalCells : 0;
      const mainColor = step.clusters[0]?.color || 4;

      // Dynamic flash, camera trauma & micro hit-stop for visceral impact!
      const impactScale = Math.min(1.0, Math.sqrt(step.clearedCount) / 14 + (step.chainLevel - 1) * 0.28);
      this._triggerBlastFlash(avgX, avgY, mainColor, 1.1 + impactScale * 1.6);
      this.trauma = Math.min(1.0, this.trauma + 0.24 + impactScale * 0.56);
      this.zoomKick = Math.min(2.6, 0.55 + impactScale * 1.75);
      if (step.clearedCount >= 14 || step.chainLevel >= 2) {
        this.hitStopTimer = 0.026 + Math.min(0.022, step.chainLevel * 0.006);
      }

      // Notify Audio + Floating HUD Banners
      const screenPt = projectToScreen(this.viewProjMat, avgX, avgY, 0.8);
      if (this.callbacks.onBlastWave) {
        this.callbacks.onBlastWave({
          chainLevel: step.chainLevel,
          clearedCount: step.clearedCount,
          color: mainColor,
          screenX: screenPt ? screenPt.nx * this.viewW : this.viewW * 0.5,
          screenY: screenPt ? screenPt.ny * this.viewH : this.viewH * 0.45,
        });
      }

      tl.phase = 'blast';
      tl.phaseTimer = 0;
      tl.maxWaveDuration = globalMaxDist * perRingDelay + 0.13;
      tl.popSoundBudget = Math.min(10, Math.max(2, Math.ceil(Math.sqrt(step.clearedCount))));
      tl.popSoundTimer = 0;
      return;
    }

    if (tl.phase === 'blast') {
      tl.phaseTimer += dt;
      tl.popSoundTimer += dt;

      let allPopped = true;
      let poppedThisFrame = 0;
      for (let i = 0; i < this.voxels.length; i++) {
        const v = this.voxels[i];
        if (!v.dying || v.popped) continue;
        allPopped = false;
        v.dieElapsed += dt;
        const localT = v.dieElapsed - v.dieDelay;
        if (localT >= 0) {
          const swellDur = 0.075;
          if (localT < swellDur) {
            const p = localT / swellDur;
            v.scale = 1.0 + Math.sin(p * Math.PI * 0.5) * 0.30;
            v.emissive = 0.6 + p * 1.4;
            v.z = p * 0.45;
          } else {
            v.popped = true;
            poppedThisFrame++;
            this._spawnBlockDebris(
              v,
              v.blastOriginX,
              v.blastOriginY,
              v.shardsPerBlock,
              v.chainLevel - 1
            );
          }
        }
      }

      if (poppedThisFrame > 0 && tl.popSoundBudget > 0 && tl.popSoundTimer >= 0.028) {
        tl.popSoundTimer = 0;
        tl.popSoundBudget--;
        if (this.callbacks.onBlockPop) {
          this.callbacks.onBlockPop(step.chainLevel, 10 - tl.popSoundBudget);
        }
      }

      if (allPopped || tl.phaseTimer >= tl.maxWaveDuration) {
        // Ensure any stragglers pop cleanly
        for (let i = 0; i < this.voxels.length; i++) {
          const v = this.voxels[i];
          if (v.dying && !v.popped) {
            v.popped = true;
            this._spawnBlockDebris(v, v.blastOriginX, v.blastOriginY, 1, step.chainLevel - 1);
          }
        }
        // Remove dead voxels
        this.voxels = this.voxels.filter((v) => !v.dying);

        // Initiate Gravity Drop & Horizontal Center-Compaction for surviving voxels
        if (step.moves.length > 0) {
          const moveMap = new Map();
          for (let i = 0; i < step.moves.length; i++) {
            const m = step.moves[i];
            moveMap.set(m.fromY * this.width + m.fromX, m);
          }

          let maxDur = 0.16;
          for (let i = 0; i < this.voxels.length; i++) {
            const v = this.voxels[i];
            const m = moveMap.get(v.gy * this.width + v.gx);
            if (!m) continue;
            v.startX = v.x;
            v.startY = v.y;
            v.gx = m.toX;
            v.gy = m.toY;
            v.targetX = this.gridToWorldX(m.toX);
            v.targetY = this.gridToWorldY(m.toY);
            const dropDist = Math.abs(m.toY - m.fromY);
            const slideDist = Math.abs(m.toX - m.fromX);
            v.moveDuration = Math.min(0.36, 0.13 + Math.sqrt(dropDist) * 0.055 + slideDist * 0.015);
            v.moveElapsed = 0;
            v.moving = true;
            v.hasDrop = dropDist > 0;
            if (v.moveDuration > maxDur) maxDur = v.moveDuration;
          }
          tl.phase = 'fall';
          tl.phaseTimer = 0;
          tl.maxFallDuration = maxDur;
          tl.landedSoundPlayed = false;
        } else {
          tl.phase = 'pause';
          tl.phaseTimer = 0;
        }
      }
      return;
    }

    if (tl.phase === 'fall') {
      tl.phaseTimer += dt;
      let anyMoving = false;
      let justLandedCount = 0;

      for (let i = 0; i < this.voxels.length; i++) {
        const v = this.voxels[i];
        if (!v.moving) continue;
        v.moveElapsed += dt;
        const t = Math.min(1, v.moveElapsed / v.moveDuration);

        // Gravity acceleration for Y, smooth cubic ease for horizontal center-slide X
        const ty = t * t;
        const tx = 1 - Math.pow(1 - t, 3);

        v.x = v.startX + (v.targetX - v.startX) * tx;
        v.y = v.startY + (v.targetY - v.startY) * ty;

        // Subtle vertical stretch while falling fast
        if (v.hasDrop && t < 1) {
          v.squashY = 1.0 + Math.sin(t * Math.PI) * 0.12;
        }

        if (t >= 1) {
          v.moving = false;
          v.x = v.targetX;
          v.y = v.targetY;
          // Crisp elastic landing squash!
          v.squashY = v.hasDrop ? 0.74 : 0.90;
          v.squashVel = v.hasDrop ? 4.2 : 1.6;
          justLandedCount++;
        } else {
          anyMoving = true;
        }
      }

      if (justLandedCount > 0 && !tl.landedSoundPlayed) {
        tl.landedSoundPlayed = true;
        if (this.callbacks.onLanding) {
          this.callbacks.onLanding(justLandedCount);
        }
      }

      if (!anyMoving || tl.phaseTimer >= tl.maxFallDuration + 0.04) {
        // Guarantee exact grid alignment
        for (let i = 0; i < this.voxels.length; i++) {
          const v = this.voxels[i];
          v.moving = false;
          v.x = v.targetX;
          v.y = v.targetY;
        }
        tl.phase = 'pause';
        tl.phaseTimer = 0;
      }
      return;
    }

    if (tl.phase === 'pause') {
      tl.phaseTimer += dt;
      const hasNextChain = tl.stepIndex + 1 < tl.simResult.steps.length;
      const pauseDur = hasNextChain ? 0.14 : 0.06;

      // During brief pre-chain pause, light up the upcoming resonance cluster with golden glow!
      if (hasNextChain) {
        const nextStep = tl.simResult.steps[tl.stepIndex + 1];
        const nextKeys = new Set();
        for (let c = 0; c < nextStep.clusters.length; c++) {
          const cells = nextStep.clusters[c].cells;
          for (let i = 0; i < cells.length; i++) {
            nextKeys.add(cells[i].y * this.width + cells[i].x);
          }
        }
        const pulse = Math.min(1, tl.phaseTimer / pauseDur);
        for (let i = 0; i < this.voxels.length; i++) {
          const v = this.voxels[i];
          if (nextKeys.has(v.gy * this.width + v.gx)) {
            v.emissive = 0.5 + pulse * 1.0;
            v.z = pulse * 0.35;
          }
        }
      }

      if (tl.phaseTimer >= pauseDur) {
        tl.stepIndex++;
        tl.phase = 'init_step';
        tl.phaseTimer = 0;
      }
    }
  }

  /**
   * Step physics, animations, camera, and submit all instances to WebGL.
   */
  updateAndRender(rawDt) {
    const clampedDt = Math.min(rawDt, 0.05);
    this.time += clampedDt;

    // Micro hit-stop freezes simulation briefly for heavy cinematic punch, while camera shake keeps vibrating!
    let simDt = clampedDt;
    if (this.hitStopTimer > 0) {
      this.hitStopTimer = Math.max(0, this.hitStopTimer - clampedDt);
      simDt = clampedDt * 0.12;
    }

    // Update hint timer
    if (this.hintTimer > 0) {
      this.hintTimer = Math.max(0, this.hintTimer - clampedDt);
      if (this.hintTimer === 0) this.hintKeys.clear();
    }

    // Update move timeline
    if (this.isAnimating) {
      this._updateTimeline(simDt);
    }

    // Smooth camera spring + subtle idle living motion + trauma shake
    const smooth = 1 - Math.exp(-clampedDt * 8.5);
    this.yaw += (this.targetYaw - this.yaw) * smooth;
    this.pitch += (this.targetPitch - this.pitch) * smooth;
    this.zoomKick *= Math.exp(-clampedDt * 9.0);
    this.dist += (this.targetDist - this.zoomKick - this.dist) * smooth;
    this.trauma = Math.max(0, this.trauma - clampedDt * 2.1);

    const shake = this.trauma * this.trauma;
    const shakeX = Math.sin(this.time * 58) * shake * 0.85;
    const shakeY = Math.cos(this.time * 67) * shake * 0.72;

    const idleYaw = Math.sin(this.time * 0.55) * 0.025;
    const idlePitch = Math.cos(this.time * 0.42) * 0.014;
    const effYaw = this.yaw + idleYaw;
    const effPitch = this.pitch + idlePitch;

    const cosP = Math.cos(effPitch);
    const camX = Math.sin(effYaw) * cosP * this.dist + shakeX;
    const camY = Math.sin(effPitch) * this.dist - 0.35 + shakeY;
    const camZ = Math.cos(effYaw) * cosP * this.dist;
    this.cameraPos[0] = camX;
    this.cameraPos[1] = camY;
    this.cameraPos[2] = camZ;

    const aspect = this.viewW / this.viewH;
    mat4Perspective(this.projMat, (38 * Math.PI) / 180, aspect, 0.5, 160);
    mat4LookAt(this.viewMat, this.cameraPos, [shakeX * 0.3, -1.05 + shakeY * 0.3, 0], [0, 1, 0]);
    mat4Multiply(this.viewProjMat, this.projMat, this.viewMat);
    mat4Invert(this.invViewProjMat, this.viewProjMat);

    // Decay dynamic blast light
    this.flash.intensity *= Math.exp(-clampedDt * 7.5);

    // Update shockwaves
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.elapsed += simDt;
      const p = sw.elapsed / sw.duration;
      if (p >= 1) {
        this.shockwaves.splice(i, 1);
      } else {
        const ease = 1 - Math.pow(1 - p, 3);
        sw.radius = 0.6 + ease * sw.maxRadius;
        sw.alpha = (1 - p) * (1 - p) * 0.92;
      }
    }

    // Begin WebGL instance batch
    const r = this.renderer;
    r.beginFrame();
    const floorY = this.getFloorY();

    // 1. Push subtle floating ambient background 3D cubes
    for (let i = 0; i < this.ambientCubes.length; i++) {
      const ac = this.ambientCubes[i];
      const ay = ac.y + Math.sin(this.time * ac.speed + ac.phase) * 0.9;
      const rot = this.time * ac.rotSpeed + ac.phase;
      const tintBoost = this.isLightTheme ? 1.32 : 1.0;
      r.pushVoxel(
        ac.x,
        ay,
        ac.z,
        ac.scale,
        rot * 0.7,
        rot,
        rot * 0.4,
        1.0,
        Math.min(1.0, ac.r * tintBoost),
        Math.min(1.0, ac.g * tintBoost),
        Math.min(1.0, ac.b * tintBoost),
        this.isLightTheme ? 0.22 : 0.15,
        ac.gr,
        ac.gg,
        ac.gb,
        this.isLightTheme ? 0.45 : 0.55
      );
    }

    // 2. Push sleek 3D Floating Stage Pedestal underneath the sculpture
    const pedW = Math.min(this.width + 2, 32);
    const pedY = floorY - 0.56;
    for (let i = 0; i < pedW; i++) {
      const px = i - (pedW - 1) * 0.5;
      const isEdge = i === 0 || i === pedW - 1;
      const pulse = 0.08 + 0.06 * Math.sin(this.time * 2.2 + i * 0.35);
      if (this.isLightTheme) {
        r.pushVoxel(
          px,
          pedY,
          0,
          0.98,
          0,
          0,
          0,
          0.36,
          isEdge ? 0.30 : 0.78,
          isEdge ? 0.62 : 0.84,
          isEdge ? 0.98 : 0.94,
          isEdge ? 0.28 + pulse : 0.05,
          0.35,
          0.75,
          1.0,
          1.0
        );
      } else {
        r.pushVoxel(
          px,
          pedY,
          0,
          0.98,
          0,
          0,
          0,
          0.34,
          isEdge ? 0.18 : 0.11,
          isEdge ? 0.25 : 0.14,
          isEdge ? 0.40 : 0.24,
          isEdge ? 0.35 + pulse : pulse * 0.35,
          0.25,
          0.72,
          1.0,
          1.0
        );
      }
    }

    // 3. Push live sculpture 3D voxels
    const hoverPulse = 0.5 + 0.5 * Math.sin(this.time * 8.5);
    const hintPulse = 0.5 + 0.5 * Math.sin(this.time * 10.5);

    for (let i = 0; i < this.voxels.length; i++) {
      const v = this.voxels[i];
      if (v.popped) continue;

      // Intro spring animation
      if (v.introTimer < 1) {
        if (v.introDelay > 0) {
          v.introDelay = Math.max(0, v.introDelay - clampedDt);
          continue;
        }
        v.introTimer = Math.min(1, v.introTimer + clampedDt * 4.5);
        // Overshoot spring curve
        const t = v.introTimer;
        v.scale = 1 - Math.pow(1 - t, 3) + Math.sin(t * Math.PI) * 0.16;
      } else if (!v.dying) {
        v.scale += (1.0 - v.scale) * Math.min(1, clampedDt * 14);
      }

      // Elastic squash-and-stretch spring damper
      if (!v.moving) {
        const force = (1.0 - v.squashY) * 165;
        v.squashVel = (v.squashVel + force * clampedDt) * Math.exp(-clampedDt * 12);
        v.squashY += v.squashVel * clampedDt;
      }

      const key = v.gy * this.width + v.gx;
      const isHovered = !this.isAnimating && this.hoverKeys.has(key);
      const isHinted = !this.isAnimating && this.hintKeys.has(key);

      let targetZ = 0;
      let targetEmissive = 0;
      let scaleBoost = 1.0;

      if (isHovered) {
        targetZ = 0.36 + hoverPulse * 0.12;
        targetEmissive = this.hoverTriggersChain ? 0.52 + hoverPulse * 0.42 : 0.28 + hoverPulse * 0.22;
        scaleBoost = 1.045;
      } else if (isHinted) {
        targetZ = 0.32 + hintPulse * 0.18;
        targetEmissive = 0.45 + hintPulse * 0.55;
        scaleBoost = 1.05;
      }

      if (!v.dying && (!this.timeline || this.timeline.phase !== 'pause')) {
        v.z += (targetZ - v.z) * Math.min(1, clampedDt * 16);
        v.emissive += (targetEmissive - v.emissive) * Math.min(1, clampedDt * 14);
      }

      const col = getColor(v.color);
      const glowR = isHovered && this.hoverTriggersChain ? 1.0 : isHinted ? 1.0 : col.glow[0];
      const glowG = isHovered && this.hoverTriggersChain ? 0.92 : isHinted ? 0.85 : col.glow[1];
      const glowB = isHovered && this.hoverTriggersChain ? 0.42 : isHinted ? 0.25 : col.glow[2];

      r.pushVoxel(
        v.x,
        v.y,
        v.z,
        v.scale * scaleBoost,
        0,
        0,
        0,
        v.squashY,
        col.rgb[0],
        col.rgb[1],
        col.rgb[2],
        v.emissive,
        glowR,
        glowG,
        glowB,
        1.0
      );
    }

    // 4. Update & push 3D tumbling debris particles with real pedestal bounce!
    const gravity = -34.0;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;

      p.life += simDt;
      if (p.life >= p.maxLife) {
        p.active = false;
        continue;
      }

      p.vy += gravity * simDt;
      p.x += p.vx * simDt;
      p.y += p.vy * simDt;
      p.z += p.vz * simDt;

      // Bounce off 3D stage pedestal top surface
      const bouncePlane = floorY + p.scale * 0.5;
      if (p.y < bouncePlane && Math.abs(p.x) < pedW * 0.55 && Math.abs(p.z) < 5.5) {
        p.y = bouncePlane;
        if (p.vy < -1.5) {
          p.vy = -p.vy * 0.44;
          p.vx *= 0.78;
          p.vz *= 0.78;
          p.vrx *= 0.72;
          p.vry *= 0.72;
        } else {
          p.vy = 0;
          p.vx *= 0.85;
          p.vz *= 0.85;
        }
      }

      p.rx += p.vrx * simDt;
      p.ry += p.vry * simDt;
      p.rz += p.vrz * simDt;

      const lifeRatio = p.life / p.maxLife;
      const curScale = p.scale * (lifeRatio > 0.65 ? Math.max(0.01, (1 - lifeRatio) / 0.35) : 1.0);
      const curEmiss = p.emissive * (1 - lifeRatio);

      r.pushVoxel(
        p.x,
        p.y,
        p.z,
        curScale,
        p.rx,
        p.ry,
        p.rz,
        1.0,
        p.r,
        p.g,
        p.b,
        curEmiss,
        p.gr,
        p.gg,
        p.gb,
        1.0
      );
    }

    r.renderFrame({
      viewProj: this.viewProjMat,
      cameraPos: this.cameraPos,
      floorY,
      flash: this.flash,
      shockwaves: this.shockwaves,
    });
  }
}
