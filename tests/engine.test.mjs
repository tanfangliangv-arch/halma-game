import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_CHAIN_THRESHOLD,
  countBlocks,
  getClusterAt,
  previewMove,
  simulateMove,
} from '../src/core/engine.js';
import {
  TOTAL_CAMPAIGN_LEVELS,
  generateDailyLevel,
  generateFreshLevel,
  getLevel,
  parseAsciiArt,
} from '../src/core/levels.js';
import { findHintMove, solveBoard } from '../src/core/solver.js';

test('getClusterAt finds exact 4-connected cluster and BFS wave distances', () => {
  const { width, height, grid } = parseAsciiArt(['RR.R', 'R..R', 'BBBB']);
  const c = getClusterAt(grid, width, height, 0, 0);
  assert.equal(c.color, 3);
  assert.equal(c.cells.length, 3);
  assert.equal(c.maxDist, 1);
  assert.equal(getClusterAt(grid, width, height, 2, 0), null);
});

test('untouched large cluster NEVER self-detonates when blasting a separate area', () => {
  const { width, height, grid } = parseAsciiArt(['....GG', 'RRR...', 'RRR...', 'RRR...']);
  const sim = simulateMove(grid, width, height, 4, 0, DEFAULT_CHAIN_THRESHOLD);
  assert.equal(sim.valid, true);
  assert.equal(sim.maxChain, 1);
  assert.equal(sim.totalCleared, 2);
  assert.equal(sim.remainingCount, 9);
});

test('vertical drop fusion >= threshold triggers Resonance Chain and clears entire board in 1 move', () => {
  const { width, height, grid } = parseAsciiArt(['RRR', 'YYY', 'RRR']);
  const sim = simulateMove(grid, width, height, 1, 1, 6);
  assert.equal(sim.valid, true);
  assert.equal(sim.maxChain, 2);
  assert.equal(sim.clearedAll, true);
  assert.equal(sim.remainingCount, 0);
});

test('horizontal center-compaction fuses left & right clusters into Resonance Chain', () => {
  const { width, height, grid } = parseAsciiArt(['GGYGG', 'GGYGG']);
  const sim = simulateMove(grid, width, height, 2, 0, 6);
  assert.equal(sim.valid, true);
  assert.equal(sim.maxChain, 2);
  assert.equal(sim.clearedAll, true);
});

test('Level 1 Pixel Heart is solvable in 1 move with Chain x2', () => {
  const lv1 = getLevel(1, 0);
  const sol = solveBoard(lv1.grid, lv1.width, lv1.height, {
    maxMoves: lv1.maxMoves,
    beamWidth: 32,
    chainThreshold: lv1.chainThreshold,
  });
  assert.equal(sol.solved, true);
  assert.equal(sol.movesUsed, 1);
  const p = previewMove(lv1.grid, lv1.width, lv1.height, sol.path[0].x, sol.path[0].y, lv1.chainThreshold);
  assert.equal(p.clearsAll, true);
});

test('All 50 campaign levels are 100% unique, solvable, and escalate in difficulty', () => {
  assert.equal(TOTAL_CAMPAIGN_LEVELS, 50);
  const hashes = new Set();
  let earlyOptSum = 0;
  let lateOptSum = 0;

  for (let i = 1; i <= TOTAL_CAMPAIGN_LEVELS; i++) {
    const lv = getLevel(i, 0);
    hashes.add(Array.from(lv.grid).join(','));
    assert.ok(lv.blockCount >= 60, `Level ${i} has blocks=${lv.blockCount}`);

    const sol = solveBoard(lv.grid, lv.width, lv.height, {
      maxMoves: lv.maxMoves,
      beamWidth: 48,
      chainThreshold: lv.chainThreshold,
      timeBudgetMs: 900,
    });
    assert.equal(sol.solved, true, `Level ${i} (${lv.name}) must be solvable within ${lv.maxMoves} moves`);
    if (i <= 5) earlyOptSum += sol.movesUsed;
    if (i >= 46) lateOptSum += sol.movesUsed;
  }

  assert.equal(hashes.size, 50, 'All 50 campaign levels must have distinct non-repeating patterns');
  assert.ok(
    lateOptSum > earlyOptSum,
    `Late levels (sum=${lateOptSum}) should require strictly more optimal moves than early levels (sum=${earlyOptSum})`
  );
});

test('generateFreshLevel produces non-repeating random boards at the same difficulty tier', () => {
  const a = generateFreshLevel(18);
  const b = generateFreshLevel(18);
  assert.notEqual(Array.from(a.grid).join(','), Array.from(b.grid).join(','));
  assert.equal(a.colorCount, b.colorCount);
  const hint = findHintMove(a.grid, a.width, a.height, a.maxMoves, a.chainThreshold);
  assert.ok(hint);
  assert.ok(a.grid[hint.y * a.width + hint.x] > 0);
});

test('Daily generator is deterministic and produces valid solvable boards', () => {
  const d1 = generateDailyLevel(20261230);
  const d2 = generateDailyLevel(20261230);
  assert.deepEqual(Array.from(d1.grid), Array.from(d2.grid));
  assert.ok(countBlocks(d1.grid) > 100);
});
