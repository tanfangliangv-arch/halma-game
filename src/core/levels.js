/**
 * Level Catalog & Dynamic Procedural Stage Manager for 《千万别点错》.
 * - Supports 50 escalating campaign levels + infinite Endless stages (Lv.51+)
 * - Every level can be generated with a fresh random seed so patterns NEVER repeat!
 * - Also exports parseAsciiArt() for unit tests and custom pixel blueprints.
 */

import { countBlocks } from './engine.js';
import {
  TOTAL_CAMPAIGN_LEVELS,
  generateCampaignLevel,
  getDifficultySpec,
} from './levelGenerator.js';

export { TOTAL_CAMPAIGN_LEVELS, generateCampaignLevel, getDifficultySpec };

const CHAR_TO_COLOR = {
  '.': 0,
  ' ': 0,
  K: 1,
  W: 2,
  R: 3,
  Y: 4,
  G: 5,
  C: 6,
  P: 7,
  O: 8,
  M: 9,
  S: 10,
};

/**
 * Parse an ASCII pixel art array into { width, height, grid: Uint8Array, blockCount }.
 */
export function parseAsciiArt(lines, scale = 1) {
  const cleanLines = lines.map((l) => l.replace(/\r/g, '')).filter((l) => l.length > 0);
  const rawH = cleanLines.length;
  const rawW = Math.max(...cleanLines.map((l) => l.length));
  const width = rawW * scale;
  const height = rawH * scale;
  const grid = new Uint8Array(width * height);

  for (let y = 0; y < rawH; y++) {
    const line = cleanLines[y];
    for (let x = 0; x < rawW; x++) {
      const ch = line[x] || '.';
      const color = CHAR_TO_COLOR[ch] ?? 0;
      if (color === 0) continue;
      for (let sy = 0; sy < scale; sy++) {
        for (let sx = 0; sx < scale; sx++) {
          const gx = x * scale + sx;
          const gy = y * scale + sy;
          grid[gy * width + gx] = color;
        }
      }
    }
  }

  return { width, height, grid, blockCount: countBlocks(grid) };
}

// Per-session cache so gallery previews load instantaneously while supporting fresh random rolls
const levelCache = new Map();

/**
 * Get (or generate) a solver-verified level for `levelNumber` (1..50+) with optional `variationSalt`.
 */
export function getLevel(levelNumber, variationSalt = 0) {
  const lv = Math.max(1, Math.floor(levelNumber));
  const key = `${lv}_${variationSalt}`;
  if (levelCache.has(key)) {
    return levelCache.get(key);
  }
  const built = generateCampaignLevel(lv, variationSalt);
  // Keep cache bounded
  if (levelCache.size > 120) {
    const oldest = levelCache.keys().next().value;
    levelCache.delete(oldest);
  }
  levelCache.set(key, built);
  return built;
}

/**
 * Generate a brand-new, never-repeating random pattern at the exact difficulty tier of `levelNumber`.
 */
export function generateFreshLevel(levelNumber) {
  const lv = Math.max(1, Math.floor(levelNumber));
  // Randomize variationSalt per play so every stage generates a fresh pattern!
  const salt = lv === 1 ? 0 : Math.floor(Math.random() * 899999) + 1;
  return generateCampaignLevel(lv, salt);
}

/**
 * Generate a Daily / Mystery Box challenge level from a date or custom seed.
 */
export function generateDailyLevel(seedInput) {
  const today = new Date();
  const dateSeed =
    seedInput ??
    today.getFullYear() * 10000 + (today.getMonth() + 1) * 100 + today.getDate();
  const virtualTier = 14 + (Math.abs(dateSeed) % 18); // Challenging mid-high tier
  const lv = generateCampaignLevel(virtualTier, (Math.abs(dateSeed) % 9999) + 101);
  return {
    ...lv,
    id: 1000 + (Math.abs(dateSeed) % 9999),
    isDaily: true,
    seed: dateSeed,
    name: `每日盲盒·${lv.name}`,
    badge: '每日挑战',
    viralPrompt: `今日盲盒 #${dateSeed}，最优 ${lv.optimalMoves} 步，你能过吗？`,
  };
}

/**
 * Pre-generated Level 1..10 list for instant startup & backwards compatibility.
 */
export const LEVELS = Array.from({ length: 10 }, (_, idx) => getLevel(idx + 1, 0));
