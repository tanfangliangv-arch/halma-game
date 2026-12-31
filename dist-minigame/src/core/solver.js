/**
 * Fast Beam-Search + Exact Short-Horizon Solver for 《千万别点错》.
 * Used both offline (level verification & par calibration) and in-game (live "智能提示" hint).
 */

import {
  DEFAULT_CHAIN_THRESHOLD,
  countBlocks,
  findAllComponents,
  hashGrid,
  simulateMove,
} from './engine.js';

/**
 * Evaluate a board state (lower score is closer to winning).
 */
function scoreState(grid, width, height) {
  const { components } = findAllComponents(grid, width, height);
  if (components.length === 0) return -1e9;

  let blockCount = 0;
  let singletons = 0;
  const colorCount = new Uint8Array(16);
  let distinctColors = 0;

  for (let i = 0; i < components.length; i++) {
    const c = components[i];
    blockCount += c.cells.length;
    if (c.cells.length === 1) singletons++;
    if (colorCount[c.color] === 0) distinctColors++;
    colorCount[c.color]++;
  }

  // Fewer components is the strongest lower bound on remaining moves!
  // Penalize isolated singletons and high color fragmentation.
  return components.length * 100 + distinctColors * 35 + singletons * 22 + blockCount * 0.45;
}

/**
 * Solve a board within `maxMoves` using width-bounded Beam Search.
 * Returns { solved, movesUsed, path: [{x, y, color, chain, cleared}] }
 */
export function solveBoard(
  initialGrid,
  width,
  height,
  {
    maxMoves = 12,
    beamWidth = 48,
    chainThreshold = DEFAULT_CHAIN_THRESHOLD,
    timeBudgetMs = 80,
  } = {}
) {
  const startTime = Date.now();
  const initialRemaining = countBlocks(initialGrid);
  if (initialRemaining === 0) {
    return { solved: true, movesUsed: 0, path: [] };
  }

  let frontier = [
    {
      grid: new Uint8Array(initialGrid),
      path: [],
      score: scoreState(initialGrid, width, height),
      remaining: initialRemaining,
    },
  ];

  let bestPartial = frontier[0];

  for (let depth = 1; depth <= maxMoves; depth++) {
    const nextCandidates = [];
    const seen = new Set();

    for (let f = 0; f < frontier.length; f++) {
      if (Date.now() - startTime > timeBudgetMs && depth > 1) break;

      const node = frontier[f];
      const { components } = findAllComponents(node.grid, width, height);

      // Quick lower-bound pruning: can't clear more distinct colors if no chains? Actually chains CAN
      // clear multiple colors in 1 move, so don't over-prune; instead explore all components cleanly.
      for (let i = 0; i < components.length; i++) {
        const comp = components[i];
        const rep = comp.cells[0];
        const sim = simulateMove(
          node.grid,
          width,
          height,
          rep.x,
          rep.y,
          chainThreshold,
          false
        );

        const moveRec = {
          x: rep.x,
          y: rep.y,
          color: comp.color,
          chain: sim.maxChain,
          cleared: sim.totalCleared,
        };
        const nextPath = [...node.path, moveRec];

        if (sim.clearedAll) {
          return {
            solved: true,
            movesUsed: depth,
            path: nextPath,
          };
        }

        const key = hashGrid(sim.finalGrid);
        if (seen.has(key)) continue;
        seen.add(key);

        const stScore = scoreState(sim.finalGrid, width, height) - sim.maxChain * 12;
        const candidate = {
          grid: sim.finalGrid,
          path: nextPath,
          score: stScore,
          remaining: sim.remainingCount,
        };

        if (
          candidate.remaining < bestPartial.remaining ||
          (candidate.remaining === bestPartial.remaining && candidate.score < bestPartial.score)
        ) {
          bestPartial = candidate;
        }
        nextCandidates.push(candidate);
      }
    }

    if (nextCandidates.length === 0) break;
    nextCandidates.sort((a, b) => a.score - b.score);
    frontier = nextCandidates.slice(0, beamWidth);

    if (Date.now() - startTime > timeBudgetMs) break;
  }

  return {
    solved: false,
    movesUsed: bestPartial.path.length,
    path: bestPartial.path,
    bestRemaining: bestPartial.remaining,
  };
}

/**
 * In-game fast hint finder: tries to find a winning move within movesLeft,
 * falling back to the single highest-impact move if the player is already in a tight spot.
 */
export function findHintMove(
  grid,
  width,
  height,
  movesLeft,
  chainThreshold = DEFAULT_CHAIN_THRESHOLD
) {
  const res = solveBoard(grid, width, height, {
    maxMoves: Math.max(1, Math.min(movesLeft, 10)),
    beamWidth: 36,
    chainThreshold,
    timeBudgetMs: 45,
  });

  if (res.path && res.path.length > 0) {
    return {
      x: res.path[0].x,
      y: res.path[0].y,
      color: res.path[0].color,
      solvable: res.solved,
      projectedMoves: res.movesUsed,
    };
  }

  // Fallback: pick single best immediate reduction
  const { components } = findAllComponents(grid, width, height);
  let best = null;
  let bestScore = Infinity;
  for (let i = 0; i < components.length; i++) {
    const rep = components[i].cells[0];
    const sim = simulateMove(grid, width, height, rep.x, rep.y, chainThreshold, false);
    const sc = sim.clearedAll ? -1e9 : scoreState(sim.finalGrid, width, height);
    if (sc < bestScore) {
      bestScore = sc;
      best = { x: rep.x, y: rep.y, color: components[i].color, solvable: sim.clearedAll, projectedMoves: 1 };
    }
  }
  return best;
}
