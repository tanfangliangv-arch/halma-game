/**
 * Core deterministic puzzle engine for 《千万别点错》 (Don't Misclick).
 * Zero DOM dependencies — 100% compatible with Web, WeChat Mini Game, Douyin Mini Game, and Node.js.
 *
 * Core Rules:
 * 1. Click any voxel block to detonate its entire 4-connected same-color cluster.
 * 2. Remaining blocks fall straight down under gravity; completely empty columns slide inward
 *    toward the center of the board to maintain a cohesive sculpture and unlock cross-column merges.
 * 3. RESONANCE CHAIN (连锁爆破): After gravity & center-compaction settle, if two or more
 *    previously disconnected clusters of the same color collide and fuse into a connected cluster
 *    of size >= chainThreshold, that cluster AUTOMATICALLY DETONATES as a Chain Reaction (×2, ×3, ...)!
 */

export const DEFAULT_CHAIN_THRESHOLD = 6;

const DX = [1, -1, 0, 0];
const DY = [0, 0, 1, -1];

/**
 * Count remaining non-empty blocks in grid.
 */
export function countBlocks(grid) {
  let count = 0;
  for (let i = 0; i < grid.length; i++) {
    if (grid[i] !== 0) count++;
  }
  return count;
}

/**
 * Label every non-empty cell with its 4-connected component ID (1..numComponents).
 * Returns { labels: Int32Array, components: Array<{ id, color, cells: Array<{x,y}> }> }
 */
export function findAllComponents(grid, width, height) {
  const size = width * height;
  const labels = new Int32Array(size);
  const components = [];
  const queueX = new Int32Array(size);
  const queueY = new Int32Array(size);
  let compId = 0;

  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      const idx = rowOff + x;
      const color = grid[idx];
      if (color === 0 || labels[idx] !== 0) continue;

      compId++;
      labels[idx] = compId;
      let head = 0;
      let tail = 0;
      queueX[tail] = x;
      queueY[tail] = y;
      tail++;

      const cells = [];
      let sumX = 0;
      let sumY = 0;

      while (head < tail) {
        const cx = queueX[head];
        const cy = queueY[head];
        head++;
        cells.push({ x: cx, y: cy });
        sumX += cx;
        sumY += cy;

        for (let d = 0; d < 4; d++) {
          const nx = cx + DX[d];
          const ny = cy + DY[d];
          if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
          const nIdx = ny * width + nx;
          if (labels[nIdx] === 0 && grid[nIdx] === color) {
            labels[nIdx] = compId;
            queueX[tail] = nx;
            queueY[tail] = ny;
            tail++;
          }
        }
      }

      components.push({
        id: compId,
        color,
        cells,
        centerX: sumX / cells.length,
        centerY: sumY / cells.length,
      });
    }
  }

  return { labels, components };
}

/**
 * Find the 4-connected cluster starting from (startX, startY), with BFS wave distance from origin.
 */
export function getClusterAt(grid, width, height, startX, startY) {
  if (startX < 0 || startX >= width || startY < 0 || startY >= height) return null;
  const startIdx = startY * width + startX;
  const color = grid[startIdx];
  if (color === 0) return null;

  const size = width * height;
  const visited = new Uint8Array(size);
  const queueX = new Int32Array(size);
  const queueY = new Int32Array(size);
  const queueD = new Int32Array(size);

  visited[startIdx] = 1;
  let head = 0;
  let tail = 0;
  queueX[tail] = startX;
  queueY[tail] = startY;
  queueD[tail] = 0;
  tail++;

  const cells = [];
  let maxDist = 0;
  let sumX = 0;
  let sumY = 0;

  while (head < tail) {
    const cx = queueX[head];
    const cy = queueY[head];
    const cd = queueD[head];
    head++;

    cells.push({ x: cx, y: cy, dist: cd });
    if (cd > maxDist) maxDist = cd;
    sumX += cx;
    sumY += cy;

    for (let d = 0; d < 4; d++) {
      const nx = cx + DX[d];
      const ny = cy + DY[d];
      if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
      const nIdx = ny * width + nx;
      if (!visited[nIdx] && grid[nIdx] === color) {
        visited[nIdx] = 1;
        queueX[tail] = nx;
        queueY[tail] = ny;
        queueD[tail] = cd + 1;
        tail++;
      }
    }
  }

  return {
    color,
    cells,
    maxDist,
    originX: startX,
    originY: startY,
    centerX: sumX / cells.length,
    centerY: sumY / cells.length,
  };
}

/**
 * Compute BFS wave distances inside an already-known component starting from the cell closest to its centroid.
 */
function annotateWaveFromCentroid(grid, width, height, comp) {
  let bestCell = comp.cells[0];
  let bestDistSq = Infinity;
  for (let i = 0; i < comp.cells.length; i++) {
    const c = comp.cells[i];
    const dx = c.x - comp.centerX;
    const dy = c.y - comp.centerY;
    const dSq = dx * dx + dy * dy;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestCell = c;
    }
  }
  return getClusterAt(grid, width, height, bestCell.x, bestCell.y);
}

/**
 * Apply vertical gravity + horizontal center-compaction.
 * Preserves each block's pre-blast component ID so Resonance Chain fusion can be accurately detected.
 */
function applyPhysics(grid, preLabels, width, height) {
  const size = width * height;
  const fallenGrid = new Uint8Array(size);
  const fallenPreLabels = new Int32Array(size);
  const colBlocks = []; // tracks active columns and their blocks

  for (let x = 0; x < width; x++) {
    let writeY = height - 1;
    const blocksInCol = [];
    for (let y = height - 1; y >= 0; y--) {
      const idx = y * width + x;
      const color = grid[idx];
      if (color !== 0) {
        const dstIdx = writeY * width + x;
        fallenGrid[dstIdx] = color;
        fallenPreLabels[dstIdx] = preLabels[idx];
        blocksInCol.push({
          fromX: x,
          fromY: y,
          midY: writeY,
          color,
          preLabel: preLabels[idx],
        });
        writeY--;
      }
    }
    if (blocksInCol.length > 0) {
      colBlocks.push({ srcX: x, blocks: blocksInCol });
    }
  }

  // Horizontal center-compaction: keep active columns tightly packed around the center
  const activeCount = colBlocks.length;
  const startCol = Math.floor((width - activeCount) / 2);

  const nextGrid = new Uint8Array(size);
  const nextPreLabels = new Int32Array(size);
  const moves = [];

  for (let i = 0; i < activeCount; i++) {
    const targetX = startCol + i;
    const { blocks } = colBlocks[i];
    for (let j = 0; j < blocks.length; j++) {
      const b = blocks[j];
      const dstIdx = b.midY * width + targetX;
      nextGrid[dstIdx] = b.color;
      nextPreLabels[dstIdx] = b.preLabel;
      if (b.fromX !== targetX || b.fromY !== b.midY) {
        moves.push({
          fromX: b.fromX,
          fromY: b.fromY,
          toX: targetX,
          toY: b.midY,
          color: b.color,
        });
      }
    }
  }

  return { nextGrid, nextPreLabels, moves };
}

/**
 * Simulate a complete player move at (startX, startY), including all cascading Resonance Chains.
 * Returns a deterministic timeline of waves for the 3D renderer and the final settled grid.
 */
export function simulateMove(
  grid,
  width,
  height,
  startX,
  startY,
  chainThreshold = DEFAULT_CHAIN_THRESHOLD,
  recordDetails = true
) {
  const initialCluster = getClusterAt(grid, width, height, startX, startY);
  if (!initialCluster) {
    return { valid: false };
  }

  let curGrid = new Uint8Array(grid);
  const steps = [];
  let totalCleared = 0;
  let chainLevel = 1;

  // Step 1: Player click blast
  const pre0 = findAllComponents(curGrid, width, height);
  for (let i = 0; i < initialCluster.cells.length; i++) {
    const c = initialCluster.cells[i];
    curGrid[c.y * width + c.x] = 0;
  }
  totalCleared += initialCluster.cells.length;

  let phys = applyPhysics(curGrid, pre0.labels, width, height);
  curGrid = phys.nextGrid;
  let postPreLabels = phys.nextPreLabels;

  if (recordDetails) {
    steps.push({
      chainLevel: 1,
      trigger: 'player',
      clusters: [initialCluster],
      clearedCount: initialCluster.cells.length,
      moves: phys.moves,
      gridAfter: new Uint8Array(curGrid),
    });
  }

  // Step 2+: Resonance Chain cascade loop
  while (chainLevel < 64) {
    const { labels: curLabels, components } = findAllComponents(curGrid, width, height);
    const qualifying = [];

    for (let i = 0; i < components.length; i++) {
      const comp = components[i];
      if (comp.cells.length < chainThreshold) continue;

      // Check whether >= 2 distinct pre-movement components fused into this cluster
      let firstPre = 0;
      let fused = false;
      for (let j = 0; j < comp.cells.length; j++) {
        const c = comp.cells[j];
        const preId = postPreLabels[c.y * width + c.x];
        if (firstPre === 0) {
          firstPre = preId;
        } else if (preId !== firstPre) {
          fused = true;
          break;
        }
      }
      if (fused) {
        qualifying.push(comp);
      }
    }

    if (qualifying.length === 0) break;

    chainLevel++;
    const waveClusters = [];
    let waveCleared = 0;

    for (let i = 0; i < qualifying.length; i++) {
      const comp = qualifying[i];
      if (recordDetails) {
        waveClusters.push(annotateWaveFromCentroid(curGrid, width, height, comp));
      }
      waveCleared += comp.cells.length;
    }

    // Detonate all qualifying clusters in this resonance wave
    for (let i = 0; i < qualifying.length; i++) {
      const cells = qualifying[i].cells;
      for (let j = 0; j < cells.length; j++) {
        curGrid[cells[j].y * width + cells[j].x] = 0;
      }
    }

    totalCleared += waveCleared;
    phys = applyPhysics(curGrid, curLabels, width, height);
    curGrid = phys.nextGrid;
    postPreLabels = phys.nextPreLabels;

    if (recordDetails) {
      steps.push({
        chainLevel,
        trigger: 'chain',
        clusters: waveClusters,
        clearedCount: waveCleared,
        moves: phys.moves,
        gridAfter: new Uint8Array(curGrid),
      });
    }
  }

  const remainingCount = countBlocks(curGrid);

  return {
    valid: true,
    steps,
    totalCleared,
    maxChain: chainLevel,
    finalGrid: curGrid,
    remainingCount,
    clearedAll: remainingCount === 0,
  };
}

/**
 * Lightweight preview query for hover / hold feedback:
 * Returns clicked cluster + whether clicking it triggers an automatic Resonance Chain (and total preview count).
 */
export function previewMove(grid, width, height, x, y, chainThreshold = DEFAULT_CHAIN_THRESHOLD) {
  const cluster = getClusterAt(grid, width, height, x, y);
  if (!cluster) return null;
  const sim = simulateMove(grid, width, height, x, y, chainThreshold, false);
  return {
    cluster,
    immediateCount: cluster.cells.length,
    totalCleared: sim.totalCleared,
    maxChain: sim.maxChain,
    triggersChain: sim.maxChain > 1,
    clearsAll: sim.clearedAll,
  };
}

/**
 * Fast hash key for solver deduplication.
 */
export function hashGrid(grid) {
  let h1 = 2166136261 >>> 0;
  let h2 = 5381 >>> 0;
  for (let i = 0; i < grid.length; i++) {
    const v = grid[i];
    h1 ^= v;
    h1 = Math.imul(h1, 16777619) >>> 0;
    h2 = ((h2 << 5) + h2 + v) >>> 0;
  }
  return `${h1.toString(36)}_${h2.toString(36)}`;
}
