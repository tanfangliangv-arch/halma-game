/**
 * Vibrant tactile 3D ceramic/vinyl voxel color palette.
 * Designed for high luminance contrast, visual joy, and readability on mobile & desktop.
 */

export const PALETTE = {
  1: {
    id: 1,
    name: '曜石黑',
    hex: '#262D40',
    rgb: [0.15, 0.18, 0.25],
    glow: [0.42, 0.54, 0.85],
    roughness: 0.28,
  },
  2: {
    id: 2,
    name: '云朵白',
    hex: '#F3F7FF',
    rgb: [0.95, 0.97, 1.0],
    glow: [1.0, 1.0, 1.0],
    roughness: 0.22,
  },
  3: {
    id: 3,
    name: '珊瑚红',
    hex: '#FF4769',
    rgb: [1.0, 0.28, 0.41],
    glow: [1.0, 0.58, 0.68],
    roughness: 0.24,
  },
  4: {
    id: 4,
    name: '琥珀金',
    hex: '#FFB800',
    rgb: [1.0, 0.72, 0.0],
    glow: [1.0, 0.9, 0.42],
    roughness: 0.20,
  },
  5: {
    id: 5,
    name: '翡翠绿',
    hex: '#10D98E',
    rgb: [0.06, 0.85, 0.56],
    glow: [0.45, 1.0, 0.8],
    roughness: 0.24,
  },
  6: {
    id: 6,
    name: '极光青',
    hex: '#00CCFF',
    rgb: [0.0, 0.80, 1.0],
    glow: [0.55, 0.95, 1.0],
    roughness: 0.20,
  },
  7: {
    id: 7,
    name: '星云紫',
    hex: '#9D5CFF',
    rgb: [0.62, 0.36, 1.0],
    glow: [0.82, 0.66, 1.0],
    roughness: 0.24,
  },
  8: {
    id: 8,
    name: '元气橙',
    hex: '#FF7B29',
    rgb: [1.0, 0.48, 0.16],
    glow: [1.0, 0.76, 0.48],
    roughness: 0.25,
  },
  9: {
    id: 9,
    name: '樱花粉',
    hex: '#FF85C8',
    rgb: [1.0, 0.52, 0.78],
    glow: [1.0, 0.78, 0.92],
    roughness: 0.24,
  },
  10: {
    id: 10,
    name: '焦糖暖沙',
    hex: '#E6BC8A',
    rgb: [0.90, 0.74, 0.54],
    glow: [1.0, 0.9, 0.74],
    roughness: 0.30,
  },
};

export function getColor(id) {
  return PALETTE[id] || PALETTE[2];
}
