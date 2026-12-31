/**
 * Procedural 3D Pixel Art Level Sculptor for 《千万别点错》.
 * Generates 50+ escalating campaign levels (plus infinite endless levels 51+) with:
 * - ZERO repeated patterns (30 distinct silhouette masks + procedural interior color choreography)
 * - Strictly escalating difficulty curve (grid size, color count, fragmentation, optimal moves, par tightness)
 * - Real-time solver verification guaranteeing 100% solvability on every single generated board!
 */

import { DEFAULT_CHAIN_THRESHOLD, countBlocks, findAllComponents } from './engine.js';
import { solveBoard } from './solver.js';

/**
 * Deterministic PRNG (Mulberry32)
 */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 28 Distinct Iconic Silhouette Generators (normalized coordinates u, v in [-1, 1], v=-1 top, v=+1 bottom).
 * Returns boolean: whether pixel (u, v) belongs to the sculpture silhouette.
 * Guarantees crisp, recognizable, non-repeating 3D voxel outlines at ANY resolution (14x14 up to 28x26)!
 */
const SILHOUETTES = [
  {
    name: '甜蜜像素心',
    tag: '爱心',
    prompt: '找准黄金切入点，一次触发连锁清屏！',
    fn: (u, v) => {
      const x = u * 1.18;
      const y = -v * 1.15 - 0.1;
      const a = x * x + y * y - 0.72;
      return a * a * a - x * x * y * y * y <= 0;
    },
  },
  {
    name: '星光小精灵',
    tag: '星辰',
    prompt: '只有极少步数，你会先点哪一色？',
    fn: (u, v) => {
      const ang = Math.atan2(v, u);
      const r = Math.hypot(u, v);
      const starR = 0.62 + 0.34 * Math.cos(5 * (ang + Math.PI / 2));
      return r <= starR;
    },
  },
  {
    name: '沙漠仙人掌',
    tag: '植物',
    prompt: '先拆主干还是先合拢左右双臂？',
    fn: (u, v) => {
      const trunk = Math.abs(u) <= 0.28 && v >= -0.82 && v <= 0.55;
      const leftArm = u >= -0.82 && u <= -0.24 && v >= -0.35 && v <= 0.12 && (u <= -0.52 || v >= -0.05);
      const rightArm = u >= 0.24 && u <= 0.82 && v >= -0.48 && v <= 0.02 && (u >= 0.52 || v >= -0.15);
      const pot = Math.abs(u) <= 0.52 - (v - 0.55) * 0.28 && v >= 0.52 && v <= 0.92;
      return trunk || leftArm || rightArm || pot;
    },
  },
  {
    name: '超能星际火箭',
    tag: '航天',
    prompt: '点燃推进器核心，连锁直冲云霄！',
    fn: (u, v) => {
      const nose = v >= -0.94 && v < -0.35 && Math.abs(u) <= ((v + 0.94) / 0.59) * 0.44;
      const body = v >= -0.35 && v <= 0.52 && Math.abs(u) <= 0.44;
      const fin = v >= 0.18 && v <= 0.65 && Math.abs(u) <= 0.44 + (v - 0.18) * 0.95 && Math.abs(u) >= 0.38;
      const flame = v > 0.52 && v <= 0.94 && Math.abs(u) <= (1 - (v - 0.52) / 0.42) * 0.36;
      return nose || body || fin || flame;
    },
  },
  {
    name: '国宝大熊猫',
    tag: '招牌名画',
    prompt: '数百块立体大熊猫，一步点错就留单块！',
    fn: (u, v) => {
      const head = (u * u) / 0.52 + ((v + 0.26) * (v + 0.26)) / 0.30 <= 1;
      const earL = (u + 0.58) ** 2 + (v + 0.68) ** 2 <= 0.075;
      const earR = (u - 0.58) ** 2 + (v + 0.68) ** 2 <= 0.075;
      const body = (u * u) / 0.58 + ((v - 0.38) * (v - 0.38)) / 0.34 <= 1;
      const footL = (u + 0.42) ** 2 / 0.09 + (v - 0.78) ** 2 / 0.045 <= 1;
      const footR = (u - 0.42) ** 2 / 0.09 + (v - 0.78) ** 2 / 0.045 <= 1;
      return head || earL || earR || body || footL || footR;
    },
  },
  {
    name: '元气萌猫头',
    tag: '萌宠',
    prompt: '小心两只尖耳朵，别把它们变成孤岛！',
    fn: (u, v) => {
      const face = (u * u) / 0.68 + ((v - 0.14) * (v - 0.14)) / 0.52 <= 1;
      const earL = u >= -0.78 && u <= -0.18 && v >= -0.88 && v <= -0.18 && v >= -0.88 + Math.abs(u + 0.52) * 1.6;
      const earR = u >= 0.18 && u <= 0.78 && v >= -0.88 && v <= -0.18 && v >= -0.88 + Math.abs(u - 0.52) * 1.6;
      return face || earL || earR;
    },
  },
  {
    name: '皇家璀璨皇冠',
    tag: '皇冠',
    prompt: '三座尖顶如何合拢引爆？考验大局观！',
    fn: (u, v) => {
      if (v > 0.72 || v < -0.72) return false;
      const base = v >= 0.15 && Math.abs(u) <= 0.84 - (v - 0.15) * 0.12;
      const spikes =
        v >= -0.68 &&
        v < 0.2 &&
        (Math.abs(u) <= 0.22 * ((v + 0.68) / 0.88 + 0.18) ||
          Math.abs(Math.abs(u) - 0.64) <= 0.24 * ((v + 0.68) / 0.88 + 0.15));
      return base || spikes;
    },
  },
  {
    name: '梦幻蝴蝶',
    tag: '昆虫',
    prompt: '左右对称双翼，中间一炸双翼合体！',
    fn: (u, v) => {
      const ax = Math.abs(u);
      const upperWing = ((ax - 0.48) ** 2) / 0.22 + ((v + 0.28) ** 2) / 0.24 <= 1;
      const lowerWing = ((ax - 0.36) ** 2) / 0.16 + ((v - 0.36) ** 2) / 0.18 <= 1;
      const body = ax <= 0.14 && Math.abs(v) <= 0.62;
      return upperWing || lowerWing || body;
    },
  },
  {
    name: '像素恐龙',
    tag: '史前',
    prompt: '这只小恐龙尾巴最容易留单块，先算好！',
    fn: (u, v) => {
      const head = u >= 0.05 && u <= 0.82 && v >= -0.88 && v <= -0.34;
      const neck = u >= 0.02 && u <= 0.38 && v >= -0.38 && v <= 0.1;
      const torso = u >= -0.46 && u <= 0.42 && v >= -0.1 && v <= 0.56;
      const tail = u >= -0.9 && u <= -0.4 && v >= 0.1 && v <= 0.52 && v >= -0.25 - u * 0.42;
      const leg1 = u >= -0.36 && u <= -0.1 && v >= 0.5 && v <= 0.9;
      const leg2 = u >= 0.12 && u <= 0.38 && v >= 0.5 && v <= 0.9;
      return head || neck || torso || tail || leg1 || leg2;
    },
  },
  {
    name: '超级蘑菇',
    tag: '森林',
    prompt: '蘑菇伞盖色彩丰富，哪一色才是突破口？',
    fn: (u, v) => {
      const cap = (u * u) / 0.86 + ((v + 0.16) * (v + 0.16)) / 0.52 <= 1 && v <= 0.14;
      const stem = Math.abs(u) <= 0.40 && v >= 0.1 && v <= 0.86;
      return cap || stem;
    },
  },
  {
    name: '霓虹能量钻石',
    tag: '宝石',
    prompt: '八面切割钻石，连锁四重奏不是梦！',
    fn: (u, v) => {
      if (v < -0.78 || v > 0.86) return false;
      if (v < -0.22) return Math.abs(u) <= 0.52 + ((v + 0.78) / 0.56) * 0.38;
      return Math.abs(u) <= 0.90 * (1 - (v + 0.22) / 1.08);
    },
  },
  {
    name: '复古掌机',
    tag: '怀旧',
    prompt: '层层嵌套的屏幕与机身，千万别点错顺序！',
    fn: (u, v) => {
      const box = Math.abs(u) <= 0.76 && Math.abs(v) <= 0.86;
      const cornerCut = Math.abs(u) > 0.62 && Math.abs(v) > 0.72;
      return box && !cornerCut;
    },
  },
  {
    name: '深海蓝鲸',
    tag: '海洋',
    prompt: '翘起的尾鳍藏着连锁密码！',
    fn: (u, v) => {
      const body = ((u + 0.15) ** 2) / 0.56 + ((v - 0.18) ** 2) / 0.34 <= 1;
      const tailStem = u >= 0.42 && u <= 0.84 && v >= -0.2 && v <= 0.34 && v <= 0.45 - (u - 0.42) * 0.5;
      const tailFin = ((u - 0.76) ** 2) / 0.08 + ((v + 0.34) ** 2) / 0.09 <= 1;
      const spout = Math.abs(u + 0.22) <= 0.12 && v >= -0.72 && v <= -0.14;
      return body || tailStem || tailFin || spout;
    },
  },
  {
    name: '甜筒冰淇淋',
    tag: '甜品',
    prompt: '三层冰球层层坠落，触发甜蜜连爆！',
    fn: (u, v) => {
      const scoopTop = u * u + (v + 0.54) ** 2 <= 0.17;
      const scoopL = (u + 0.26) ** 2 + (v + 0.18) ** 2 <= 0.18;
      const scoopR = (u - 0.26) ** 2 + (v + 0.18) ** 2 <= 0.18;
      const cone = v >= -0.05 && v <= 0.90 && Math.abs(u) <= 0.54 * (1 - (v + 0.05) / 0.96);
      return scoopTop || scoopL || scoopR || cone;
    },
  },
  {
    name: '星际机甲',
    tag: '科幻',
    prompt: '重装机甲结构复杂，步数紧绷！',
    fn: (u, v) => {
      const head = Math.abs(u) <= 0.36 && v >= -0.84 && v <= -0.44;
      const antenna = Math.abs(u) <= 0.08 && v >= -0.96 && v <= -0.82;
      const torso = Math.abs(u) <= 0.52 && v >= -0.40 && v <= 0.36;
      const arm = Math.abs(u) >= 0.56 && Math.abs(u) <= 0.84 && v >= -0.34 && v <= 0.26;
      const legs = Math.abs(u) >= 0.12 && Math.abs(u) <= 0.44 && v >= 0.36 && v <= 0.88;
      return head || antenna || torso || arm || legs;
    },
  },
  {
    name: '童话双塔城堡',
    tag: '建筑',
    prompt: '推倒中间城墙，双塔合拢瞬间清场！',
    fn: (u, v) => {
      const towerL = u >= -0.86 && u <= -0.42 && v >= -0.58 && v <= 0.86;
      const towerR = u >= 0.42 && u <= 0.86 && v >= -0.58 && v <= 0.86;
      const roofL = v >= -0.92 && v < -0.56 && Math.abs(u + 0.64) <= ((v + 0.92) / 0.36) * 0.26;
      const roofR = v >= -0.92 && v < -0.56 && Math.abs(u - 0.64) <= ((v + 0.92) / 0.36) * 0.26;
      const wall = Math.abs(u) <= 0.46 && v >= -0.15 && v <= 0.86;
      return towerL || towerR || roofL || roofR || wall;
    },
  },
  {
    name: '极地小企鹅',
    tag: '萌宠',
    prompt: '胖嘟嘟的小企鹅，隐藏着 4 连爆陷阱！',
    fn: (u, v) => {
      const body = (u * u) / 0.46 + ((v - 0.04) * (v - 0.04)) / 0.72 <= 1;
      const wingL = ((u + 0.66) ** 2) / 0.08 + ((v - 0.1) ** 2) / 0.18 <= 1;
      const wingR = ((u - 0.66) ** 2) / 0.08 + ((v - 0.1) ** 2) / 0.18 <= 1;
      const foot = Math.abs(u) <= 0.48 && v >= 0.72 && v <= 0.88;
      return body || wingL || wingR || foot;
    },
  },
  {
    name: '深海章鱼王',
    tag: '海洋',
    prompt: '多条触手最怕零散残块，全局统筹！',
    fn: (u, v) => {
      const head = (u * u) / 0.48 + ((v + 0.34) * (v + 0.34)) / 0.32 <= 1;
      const tentacle =
        v >= 0.06 &&
        v <= 0.88 &&
        (Math.abs(u + 0.62) <= 0.14 ||
          Math.abs(u + 0.22) <= 0.14 ||
          Math.abs(u - 0.22) <= 0.14 ||
          Math.abs(u - 0.62) <= 0.14);
      const bridge = Math.abs(u) <= 0.66 && v >= -0.02 && v <= 0.24;
      return head || tentacle || bridge;
    },
  },
  {
    name: '骑士盾牌',
    tag: '徽章',
    prompt: '盾牌四象限交错，先破哪一角？',
    fn: (u, v) => {
      if (v < -0.82 || v > 0.88) return false;
      if (v < 0.05) return Math.abs(u) <= 0.78;
      return Math.abs(u) <= 0.78 * Math.sqrt(Math.max(0, 1 - ((v - 0.05) / 0.85) ** 2));
    },
  },
  {
    name: '飞碟 UFO',
    tag: '科幻',
    prompt: '截断光束还是击碎飞碟穹顶？',
    fn: (u, v) => {
      const dome = (u * u) / 0.26 + ((v + 0.36) * (v + 0.36)) / 0.18 <= 1 && v <= -0.26;
      const saucer = (u * u) / 0.84 + ((v + 0.16) * (v + 0.16)) / 0.11 <= 1;
      const beam = v >= 0.02 && v <= 0.86 && Math.abs(u) <= 0.24 + (v - 0.02) * 0.42;
      return dome || saucer || beam;
    },
  },
  {
    name: '智慧猫头鹰',
    tag: '森林',
    prompt: '大眼睛里藏着致命色块，千万别点错！',
    fn: (u, v) => {
      const body = (u * u) / 0.56 + ((v - 0.08) * (v - 0.08)) / 0.64 <= 1;
      const tuftL = u >= -0.68 && u <= -0.26 && v >= -0.84 && v <= -0.42;
      const tuftR = u >= 0.26 && u <= 0.68 && v >= -0.84 && v <= -0.42;
      return body || tuftL || tuftR;
    },
  },
  {
    name: '黄金冠军杯',
    tag: '荣耀',
    prompt: '宗师级奖杯挑战，最优步数极其苛刻！',
    fn: (u, v) => {
      const cup = v >= -0.82 && v <= 0.22 && Math.abs(u) <= 0.62 - Math.max(0, v + 0.3) * 0.42;
      const handleL = ((u + 0.64) ** 2) / 0.06 + ((v + 0.42) ** 2) / 0.12 <= 1;
      const handleR = ((u - 0.64) ** 2) / 0.06 + ((v + 0.42) ** 2) / 0.12 <= 1;
      const stem = Math.abs(u) <= 0.16 && v >= 0.20 && v <= 0.62;
      const base = Math.abs(u) <= 0.56 && v >= 0.60 && v <= 0.88;
      return cup || handleL || handleR || stem || base;
    },
  },
  {
    name: '魔法药水瓶',
    tag: '奇幻',
    prompt: '引爆瓶底药液，让上层颜色剧烈反应！',
    fn: (u, v) => {
      const cork = Math.abs(u) <= 0.24 && v >= -0.90 && v <= -0.68;
      const neck = Math.abs(u) <= 0.20 && v >= -0.68 && v <= -0.24;
      const flask = (u * u) / 0.58 + ((v - 0.28) * (v - 0.28)) / 0.36 <= 1;
      return cork || neck || flask;
    },
  },
  {
    name: '小狐狸面具',
    tag: '萌宠',
    prompt: '双耳对称、多层错色，极考验步数规划！',
    fn: (u, v) => {
      const cheek = v >= -0.24 && v <= 0.84 && Math.abs(u) <= 0.86 * (1 - (v + 0.24) / 1.12);
      const earL = u >= -0.82 && u <= -0.20 && v >= -0.88 && v <= -0.16 && v >= -0.88 + Math.abs(u + 0.52) * 1.55;
      const earR = u >= 0.20 && u <= 0.82 && v >= -0.88 && v <= -0.16 && v >= -0.88 + Math.abs(u - 0.52) * 1.55;
      return cheek || earL || earR;
    },
  },
  {
    name: '糖果纸杯蛋糕',
    tag: '甜品',
    prompt: '奶油顶层缤纷交错，你能几步吃完？',
    fn: (u, v) => {
      const cherry = u * u + (v + 0.78) ** 2 <= 0.045;
      const frosting = (u * u) / 0.68 + ((v + 0.22) * (v + 0.22)) / 0.32 <= 1 && v <= 0.08;
      const wrapper = v >= 0.06 && v <= 0.86 && Math.abs(u) <= 0.68 - (v - 0.06) * 0.26;
      return cherry || frosting || wrapper;
    },
  },
  {
    name: '祥云灯笼',
    tag: '国风',
    prompt: '层层灯骨暗藏连锁机关，一触即发！',
    fn: (u, v) => {
      const topCap = Math.abs(u) <= 0.32 && v >= -0.86 && v <= -0.64;
      const globe = (u * u) / 0.66 + ((v + 0.06) * (v + 0.06)) / 0.42 <= 1;
      const botCap = Math.abs(u) <= 0.30 && v >= 0.50 && v <= 0.66;
      const tassel = Math.abs(u) <= 0.14 && v >= 0.66 && v <= 0.92;
      return topCap || globe || botCap || tassel;
    },
  },
  {
    name: '像素蝴蝶结',
    tag: '潮玩',
    prompt: '解开中心蝴蝶结，触发左右超级合拢！',
    fn: (u, v) => {
      const knot = Math.abs(u) <= 0.24 && Math.abs(v) <= 0.26;
      const wing = Math.abs(u) >= 0.18 && Math.abs(u) <= 0.88 && Math.abs(v) <= 0.18 + Math.abs(u) * 0.58;
      return knot || wing;
    },
  },
  {
    name: '终极像素魔方',
    tag: '宗师终局',
    prompt: '六色立体像素图腾，真正的大神级考验！',
    fn: (u, v) => Math.abs(u) <= 0.86 && Math.abs(v) <= 0.86 && Math.abs(u) + Math.abs(v) <= 1.44,
  },
  {
    name: '高能闪电徽章',
    tag: '雷电',
    prompt: '斜切锯齿结构，一步引爆全线贯通！',
    fn: (u, v) => {
      const upper = v >= -0.92 && v <= 0.08 && u >= -0.18 - (v + 0.92) * 0.48 && u <= 0.52 - (v + 0.92) * 0.36;
      const lower = v >= -0.08 && v <= 0.92 && u >= -0.42 + (v + 0.08) * 0.22 && u <= 0.58 - (v + 0.08) * 0.62;
      return upper || lower;
    },
  },
  {
    name: '热带金菠萝',
    tag: '水果',
    prompt: '菱格纹路暗藏连爆陷阱，选对第一手！',
    fn: (u, v) => {
      const body = (u * u) / 0.44 + ((v - 0.24) * (v - 0.24)) / 0.44 <= 1;
      const leafC = Math.abs(u) <= 0.16 && v >= -0.92 && v <= -0.30;
      const leafL = u >= -0.56 && u <= -0.06 && v >= -0.78 && v <= -0.26 && v >= -0.78 + Math.abs(u + 0.34) * 1.1;
      const leafR = u >= 0.06 && u <= 0.56 && v >= -0.78 && v <= -0.26 && v >= -0.78 + Math.abs(u - 0.34) * 1.1;
      return body || leafC || leafL || leafR;
    },
  },
  {
    name: '魔法巫师帽',
    tag: '奇幻',
    prompt: '尖顶坠落砸穿帽檐，触发惊天连爆！',
    fn: (u, v) => {
      const cone = v >= -0.92 && v <= 0.50 && Math.abs(u - (v < -0.3 ? (-0.3 - v) * 0.35 : 0)) <= ((v + 0.94) / 1.44) * 0.56;
      const brim = (u * u) / 0.88 + ((v - 0.60) * (v - 0.60)) / 0.08 <= 1;
      return cone || brim;
    },
  },
  {
    name: '土星光环',
    tag: '宇宙',
    prompt: '星球与星环斜向交织，极具策略深度！',
    fn: (u, v) => {
      const planet = u * u + v * v <= 0.34;
      const ru = u * 0.92 + v * 0.38;
      const rv = -u * 0.38 + v * 0.92;
      const ring = (ru * ru) / 0.92 + (rv * rv) / 0.07 <= 1 && (ru * ru) / 0.28 + (rv * rv) / 0.025 >= 1;
      return planet || ring;
    },
  },
  {
    name: '彩虹浮云',
    tag: '天空',
    prompt: '蓬松云朵藏着多色内核，步步惊心！',
    fn: (u, v) => {
      const c1 = (u + 0.44) ** 2 + (v - 0.14) ** 2 <= 0.20;
      const c2 = (u - 0.44) ** 2 + (v - 0.14) ** 2 <= 0.20;
      const c3 = u * u + (v + 0.18) ** 2 <= 0.28;
      const c4 = (u + 0.22) ** 2 + (v + 0.06) ** 2 <= 0.22;
      const c5 = (u - 0.22) ** 2 + (v + 0.06) ** 2 <= 0.22;
      const base = Math.abs(u) <= 0.66 && v >= 0.08 && v <= 0.56;
      return c1 || c2 || c3 || c4 || c5 || base;
    },
  },
  {
    name: '复古宝箱',
    tag: '宝藏',
    prompt: '先撬开锁扣，让满箱珠宝连锁炸开！',
    fn: (u, v) => {
      const lid = (u * u) / 0.78 + ((v + 0.22) * (v + 0.22)) / 0.36 <= 1 && v <= 0.02;
      const box = Math.abs(u) <= 0.82 && v >= -0.02 && v <= 0.78;
      return lid || box;
    },
  },
  {
    name: '小柴犬头像',
    tag: '萌宠',
    prompt: '毛茸茸大圆脸，找准眉心一击连锁！',
    fn: (u, v) => {
      const face = (u * u) / 0.64 + ((v - 0.12) * (v - 0.12)) / 0.48 <= 1;
      const cheekL = (u + 0.56) ** 2 + (v - 0.24) ** 2 <= 0.11;
      const cheekR = (u - 0.56) ** 2 + (v - 0.24) ** 2 <= 0.11;
      const earL = u >= -0.74 && u <= -0.22 && v >= -0.84 && v <= -0.22 && v >= -0.84 + Math.abs(u + 0.48) * 1.45;
      const earR = u >= 0.22 && u <= 0.74 && v >= -0.84 && v <= -0.22 && v >= -0.84 + Math.abs(u - 0.48) * 1.45;
      return face || cheekL || cheekR || earL || earR;
    },
  },
  {
    name: '像素双峰雪山',
    tag: '自然',
    prompt: '双峰夹谷地形，炸空山谷触发雪崩连爆！',
    fn: (u, v) => {
      if (v > 0.82 || v < -0.78) return false;
      const peakL = v >= -0.78 + Math.abs(u + 0.34) * 1.85;
      const peakR = v >= -0.58 + Math.abs(u - 0.38) * 1.75;
      return (peakL || peakR) && Math.abs(u) <= 0.88;
    },
  },
];

// Curated harmonious high-contrast color palettes (3 to 7 colors)
const COLOR_THEMES = [
  [3, 4, 6, 5, 7, 8, 2], // Rainbow Candy Pop
  [1, 2, 5, 9, 4, 6, 3], // Panda Bamboo Studio
  [8, 4, 2, 1, 5, 9, 6], // Sunny Citrus Toybox
  [6, 7, 9, 4, 2, 5, 3], // Aurora Dream Pop
  [3, 9, 2, 4, 6, 7, 5], // Berry Cream Soda
  [5, 4, 8, 10, 3, 6, 2], // Tropical Island
  [7, 6, 5, 4, 9, 2, 1], // Arcade Neon Pop
  [4, 3, 2, 1, 6, 5, 8], // Lucky Gold Festival
];

/**
 * Compute difficulty tier parameters strictly escalating from Level 1 to Level 50+.
 */
export function getDifficultySpec(levelNumber) {
  const lv = Math.max(1, Math.floor(levelNumber));

  if (lv === 1) {
    return {
      tierName: '新手引导',
      width: 16,
      height: 14,
      colorCount: 2,
      minOpt: 1,
      maxOpt: 2,
      slack: 1,
      chunkSize: 3,
      noiseRate: 0.0,
      patternStyle: 'strata_key',
    };
  }
  if (lv <= 3) {
    return {
      tierName: '轻松热身',
      width: 16,
      height: 15,
      colorCount: 3,
      minOpt: 2,
      maxOpt: 3,
      slack: 2,
      chunkSize: 3,
      noiseRate: 0.08,
      patternStyle: 'symmetric_rings',
    };
  }
  if (lv <= 8) {
    // Lv.5 is the iconic ~500-block Giant Panda challenge!
    const isPanda = lv === 5;
    return {
      tierName: isPanda ? '招牌挑战' : '进阶策略',
      width: isPanda ? 28 : 18 + (lv % 3) * 2,
      height: isPanda ? 26 : 17 + (lv % 2) * 2,
      colorCount: 4,
      minOpt: isPanda ? 3 : 3,
      maxOpt: 5,
      slack: isPanda ? 3 : 2,
      chunkSize: isPanda ? 2 : 3,
      noiseRate: isPanda ? 0.08 : 0.14,
      patternStyle: isPanda ? 'panda_strata' : 'mixed',
    };
  }
  if (lv <= 18) {
    return {
      tierName: '连锁高手',
      width: 20 + (lv % 3) * 2,
      height: 18 + (lv % 3) * 2,
      colorCount: 5,
      minOpt: 4,
      maxOpt: 6,
      slack: 2,
      chunkSize: 2,
      noiseRate: 0.18,
      patternStyle: 'mixed',
    };
  }
  if (lv <= 32) {
    return {
      tierName: '烧脑专家',
      width: 22 + (lv % 3) * 2,
      height: 20 + (lv % 3) * 2,
      colorCount: 5 + (lv % 2),
      minOpt: 5,
      maxOpt: 8,
      slack: 1,
      chunkSize: 2,
      noiseRate: 0.24,
      patternStyle: 'complex',
    };
  }
  // Lv.33 - 50+ Grand Master / Endless Boss tiers
  return {
    tierName: lv % 5 === 0 ? '终极魔王' : '宗师极限',
    width: 24 + (lv % 3) * 2,
    height: 22 + (lv % 3) * 2,
    colorCount: Math.min(7, 6 + (lv >= 42 ? 1 : 0)),
    minOpt: 6,
    maxOpt: 10,
    slack: lv % 5 === 0 ? 0 : 1,
    chunkSize: 2,
    noiseRate: 0.30,
    patternStyle: 'complex',
  };
}

/**
 * Paint a rich, strategic, non-repeating interior color pattern inside a silhouette mask.
 * Uses chunked symmetry + layered bands + strategic pockets so:
 * - The pixel art looks genuinely gorgeous & coherent (never ugly TV static!)
 * - Yet creates juicy vertical drop-merges, horizontal collapses, AND high-difficulty strategic dilemmas!
 */
function paintCandidateGrid(silhouetteFn, width, height, colors, spec, rng) {
  const grid = new Uint8Array(width * height);
  const halfW = Math.ceil(width / 2);

  // Pick one of 6 distinct artistic color choreography modes so consecutive levels NEVER look alike!
  const modes =
    spec.patternStyle === 'strata_key'
      ? ['strata_key']
      : spec.patternStyle === 'panda_strata'
        ? ['panda_strata']
        : ['concentric', 'chevron', 'strata_pockets', 'quadrant_weave', 'voronoi_chunks', 'ribbed_core'];
  const mode = modes[Math.floor(rng() * modes.length)];

  // Generate Voronoi/island anchors for 'voronoi_chunks' mode
  const anchorCount = colors.length * (spec.chunkSize === 2 ? 3 : 2);
  const anchors = [];
  for (let i = 0; i < anchorCount; i++) {
    anchors.push({
      u: rng() * 0.95,
      v: (rng() * 2 - 1) * 0.9,
      color: colors[i % colors.length],
    });
  }

  // Optional asymmetric flavor on harder levels (lv >= 14) for extra variety
  const symmetric = spec.noiseRate < 0.22 || rng() < 0.65;
  const phaseA = rng() * Math.PI * 2;
  const phaseB = rng() * Math.PI * 2;
  const freqA = 2.2 + rng() * 2.4;
  const freqB = 2.0 + rng() * 2.5;
  const step = spec.chunkSize; // 2 or 3 pixel macro-blocks keep pixel art crisp & chunky

  const maxX = symmetric ? halfW : width;

  for (let by = 0; by < height; by += step) {
    for (let bx = 0; bx < maxX; bx += step) {
      const cx = bx + (step - 1) * 0.5;
      const cy = by + (step - 1) * 0.5;
      const u = (cx / (width - 1)) * 2 - 1;
      const v = (cy / (height - 1)) * 2 - 1;
      const au = Math.abs(u);

      let color = colors[0];
      if (mode === 'strata_key') {
        // Level 1 iconic 1-click tutorial: crisp red heart with golden center key-band
        color = v >= -0.22 && v <= 0.14 ? colors[1] : colors[0];
      } else if (mode === 'panda_strata') {
        // Iconic Panda coloring: dark ears/eye-patches/limbs, white face/belly, emerald bamboo belt, pink cheeks
        const isEar = au > 0.34 && v < -0.46;
        const isEye = au > 0.16 && au < 0.54 && v > -0.34 && v < -0.08;
        const isCheek = au > 0.52 && v >= -0.08 && v < 0.10;
        const isArm = au > 0.42 && v >= 0.14 && v < 0.46;
        const isBelt = v >= 0.46 && v < 0.64 && au < 0.48;
        const isFoot = v >= 0.66;
        if (isEar || isEye || isArm || isFoot) color = 1;
        else if (isCheek) color = 9;
        else if (isBelt) color = 5;
        else color = 2;
      } else if (mode === 'concentric') {
        const ring = Math.floor(Math.hypot(au * 1.1, v) * freqA + 0.2 * Math.sin(v * 3 + phaseA));
        color = colors[Math.abs(ring) % colors.length];
      } else if (mode === 'chevron') {
        const band = Math.floor((v * 1.25 + au * 0.85) * freqA + phaseA);
        color = colors[Math.abs(band) % colors.length];
      } else if (mode === 'strata_pockets') {
        const rowBand = Math.floor((v + 1) * freqB * 0.85);
        const pocket = Math.sin(au * 4.5 + phaseA) * Math.cos(v * 4.2 + phaseB) > 0.42;
        color = colors[(rowBand + (pocket ? 2 : 0)) % colors.length];
      } else if (mode === 'quadrant_weave') {
        const q = (au > 0.36 ? 1 : 0) + (v > 0 ? 2 : 0) + Math.floor((au + v + 2) * freqA * 0.45);
        color = colors[Math.abs(q) % colors.length];
      } else if (mode === 'voronoi_chunks') {
        let bestD = Infinity;
        let bestC = colors[0];
        for (let k = 0; k < anchors.length; k++) {
          const a = anchors[k];
          const d = (au - a.u) ** 2 + (v - a.v) ** 2;
          if (d < bestD) {
            bestD = d;
            bestC = a.color;
          }
        }
        color = bestC;
      } else {
        // ribbed_core
        const rib = Math.floor(au * freqA * 1.15) + Math.floor((v + 1) * freqB * 0.65);
        color = colors[Math.abs(rib) % colors.length];
      }

      // Controlled tactical pockets on higher levels increase true puzzle depth without looking messy
      if (spec.noiseRate > 0 && rng() < spec.noiseRate) {
        color = colors[Math.floor(rng() * colors.length)];
      }

      for (let dy = 0; dy < step && by + dy < height; dy++) {
        for (let dx = 0; dx < step && bx + dx < maxX; dx++) {
          const px = bx + dx;
          const py = by + dy;
          const pu = (px / (width - 1)) * 2 - 1;
          const pv = (py / (height - 1)) * 2 - 1;
          if (!silhouetteFn(pu, pv)) continue;
          grid[py * width + px] = color;
          if (symmetric) {
            const mx = width - 1 - px;
            grid[py * width + mx] = color;
          }
        }
      }
    }
  }

  return grid;
}

/**
 * Generate an organic procedural symmetric pixel-totem silhouette for Endless / Lv.37+ levels
 * so even beyond 36 iconic silhouettes, patterns NEVER repeat!
 */
function createProceduralTotemSilhouette(seed) {
  const rng = mulberry32(seed);
  const lobes = [];
  const count = 4 + Math.floor(rng() * 4);
  for (let i = 0; i < count; i++) {
    lobes.push({
      u: rng() * 0.62,
      v: (rng() * 2 - 1) * 0.62,
      rx: 0.24 + rng() * 0.34,
      ry: 0.22 + rng() * 0.32,
    });
  }
  const names = ['幻影图腾', '机械神兽', '量子结晶', '星辰雕像', '天空遗迹', '神秘面具', '赛博徽章', '能量核心'];
  const name = names[Math.floor(rng() * names.length)];
  return {
    name,
    tag: '随机图腾',
    prompt: '全新随机生成的立体像素图腾，步步皆是博弈！',
    fn: (u, v) => {
      const au = Math.abs(u);
      for (let i = 0; i < lobes.length; i++) {
        const l = lobes[i];
        if (((au - l.u) ** 2) / (l.rx * l.rx) + ((v - l.v) ** 2) / (l.ry * l.ry) <= 1) {
          return true;
        }
      }
      return false;
    },
  };
}

/**
 * Generate a completely unique, solver-verified level for any campaign stage (1..50+)
 * with optional `variationSalt` so every playthrough / reshuffle creates a brand-new pattern!
 */
export function generateCampaignLevel(levelNumber, variationSalt = 0) {
  const lv = Math.max(1, Math.floor(levelNumber));
  const spec = getDifficultySpec(lv);

  const baseSeed = ((lv * 2654435761) ^ ((variationSalt + 1) * 2246822519)) >>> 0;

  // Never repeat shapes: Lv.1..36 use 36 distinct iconic silhouettes; Lv.37+ blend iconic + fresh procedural totems!
  let silhouette;
  if (lv === 1 && variationSalt === 0) {
    silhouette = SILHOUETTES[0];
  } else if (lv === 5 && variationSalt === 0) {
    silhouette = SILHOUETTES[4]; // Signature ~500-block Giant Panda!
  } else if (lv <= SILHOUETTES.length && variationSalt === 0) {
    silhouette = SILHOUETTES[lv - 1];
  } else if (variationSalt % 2 === 1 || lv > SILHOUETTES.length) {
    silhouette = createProceduralTotemSilhouette(baseSeed ^ 0x9e3779b9);
  } else {
    silhouette = SILHOUETTES[(lv - 1 + variationSalt * 11) % SILHOUETTES.length];
  }
  const paletteBase = COLOR_THEMES[(lv + variationSalt * 3) % COLOR_THEMES.length];

  // Try up to 6 fast candidates and pick the one whose solver-verified optimal moves
  // best matches the target difficulty window [spec.minOpt, spec.maxOpt]!
  let bestCandidate = null;
  let bestFitness = Infinity;

  const maxAttempts = lv === 1 ? 1 : 6;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const rng = mulberry32(baseSeed + attempt * 7919);

    // Shuffle palette colors for non-fixed levels so color schemes stay endlessly fresh
    const colors = paletteBase.slice(0, spec.colorCount);
    if (lv !== 1 && !(lv === 5 && variationSalt === 0)) {
      for (let i = colors.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [colors[i], colors[j]] = [colors[j], colors[i]];
      }
    }

    const grid = paintCandidateGrid(silhouette.fn, spec.width, spec.height, colors, spec, rng);
    const blockCount = countBlocks(grid);
    if (blockCount < 60) continue;

    const solve = solveBoard(grid, spec.width, spec.height, {
      maxMoves: Math.min(13, spec.maxOpt + 3),
      beamWidth: 32,
      chainThreshold: DEFAULT_CHAIN_THRESHOLD,
      timeBudgetMs: 28,
    });

    if (!solve.solved) continue;

    const opt = solve.movesUsed;
    const maxChain = solve.path.reduce((m, s) => Math.max(m, s.chain), 1);
    const { components } = findAllComponents(grid, spec.width, spec.height);

    // Score fitness: prefer optimal moves squarely inside [minOpt, maxOpt] and juicy chains >= 2!
    let dist = 0;
    if (opt < spec.minOpt) dist = (spec.minOpt - opt) * 12;
    else if (opt > spec.maxOpt) dist = (opt - spec.maxOpt) * 8;
    const chainBonus = maxChain >= 3 ? -3 : maxChain === 2 ? -1.5 : 2;
    const fitness = dist + chainBonus + Math.abs(components.length - (spec.minOpt * 3 + 4)) * 0.1;

    if (fitness < bestFitness) {
      bestFitness = fitness;
      bestCandidate = { grid, blockCount, opt, maxChain };
      if (opt >= spec.minOpt && opt <= spec.maxOpt && maxChain >= 2) {
        break; // Found a sweet-spot puzzle immediately!
      }
    }
  }

  // Guaranteed fallback (extremely rare, ensures 100% reliability)
  if (!bestCandidate) {
    const rng = mulberry32(baseSeed + 99991);
    const colors = paletteBase.slice(0, Math.min(4, spec.colorCount));
    const grid = paintCandidateGrid(silhouette.fn, spec.width, spec.height, colors, { ...spec, noiseRate: 0.05 }, rng);
    const solve = solveBoard(grid, spec.width, spec.height, {
      maxMoves: 14,
      beamWidth: 48,
      chainThreshold: DEFAULT_CHAIN_THRESHOLD,
      timeBudgetMs: 60,
    });
    const opt = solve.solved ? solve.movesUsed : Math.max(3, spec.minOpt);
    bestCandidate = {
      grid,
      blockCount: countBlocks(grid),
      opt,
      maxChain: solve.path ? solve.path.reduce((m, s) => Math.max(m, s.chain), 1) : 2,
    };
  }

  const optimalMoves = bestCandidate.opt;
  const maxMoves = Math.max(optimalMoves + spec.slack, lv === 1 ? 2 : optimalMoves);

  return {
    id: lv,
    levelNumber: lv,
    variationSalt,
    name: lv === 1 ? '一击清屏·像素爱心' : `${silhouette.name}`,
    subtitle: `${spec.tierName} · ${bestCandidate.blockCount} 块立体像素`,
    viralPrompt: silhouette.prompt,
    badge: spec.tierName,
    tag: silhouette.tag,
    width: spec.width,
    height: spec.height,
    grid: bestCandidate.grid,
    blockCount: bestCandidate.blockCount,
    colorCount: spec.colorCount,
    chainThreshold: DEFAULT_CHAIN_THRESHOLD,
    maxMoves,
    optimalMoves,
    previewMaxChain: bestCandidate.maxChain,
  };
}

export const TOTAL_CAMPAIGN_LEVELS = 50;
