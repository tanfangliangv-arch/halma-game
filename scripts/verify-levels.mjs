import { TOTAL_CAMPAIGN_LEVELS, getLevel, generateDailyLevel } from '../src/core/levels.js';
import { solveBoard } from '../src/core/solver.js';

console.log(`=== Verifying ${TOTAL_CAMPAIGN_LEVELS} Procedural Escalating Levels for 《千万别点错》 ===\n`);

let allPassed = true;
const uniqueBoards = new Set();

for (let lvNum = 1; lvNum <= TOTAL_CAMPAIGN_LEVELS; lvNum++) {
  const level = getLevel(lvNum, 0);
  uniqueBoards.add(Array.from(level.grid).join(','));

  const res = solveBoard(level.grid, level.width, level.height, {
    maxMoves: level.maxMoves,
    beamWidth: 64,
    chainThreshold: level.chainThreshold,
    timeBudgetMs: 1200,
  });

  const ok = res.solved && res.movesUsed <= level.maxMoves;
  if (!ok) allPassed = false;

  if (lvNum <= 10 || lvNum % 5 === 0 || !ok) {
    const maxChain = res.path.reduce((m, s) => Math.max(m, s.chain), 1);
    console.log(
      `[Lv.${String(lvNum).padStart(2, '0')}] ${level.name.padEnd(10, ' ')} (${level.badge}) | ` +
        `${level.width}x${level.height} | ${level.colorCount}色 | blocks=${String(level.blockCount).padStart(3, ' ')} | ` +
        `limit=${level.maxMoves} | opt=${res.movesUsed} | chain=x${maxChain} | ${ok ? 'PASS' : 'FAIL'}`
    );
  }
}

console.log(`\nUnique boards verified: ${uniqueBoards.size} / ${TOTAL_CAMPAIGN_LEVELS}`);
const daily = generateDailyLevel(20261230);
console.log(
  `[Daily] ${daily.name} | ${daily.width}x${daily.height} | ${daily.colorCount}色 | blocks=${daily.blockCount} | limit=${daily.maxMoves} | opt=${daily.optimalMoves}`
);

if (!allPassed || uniqueBoards.size !== TOTAL_CAMPAIGN_LEVELS) {
  process.exitCode = 1;
}
