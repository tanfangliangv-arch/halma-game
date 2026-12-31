/**
 * Unified Platform Adapter for Web, WeChat Mini Game (wx), and Douyin Mini Game (tt).
 * Abstracts storage, haptics, social sharing, and lifecycle hooks cleanly so the game
 * runs seamlessly offline in browsers AND ships directly to WeChat / Douyin Mini Game platforms.
 */

function detectPlatform() {
  if (typeof tt !== 'undefined' && typeof tt.getSystemInfoSync === 'function') {
    return 'douyin';
  }
  if (typeof wx !== 'undefined' && typeof wx.getSystemInfoSync === 'function') {
    return 'wechat';
  }
  return 'web';
}

export const PLATFORM = detectPlatform();
const miniApi = PLATFORM === 'douyin' ? tt : PLATFORM === 'wechat' ? wx : null;

/**
 * Persist JSON-serializable state safely across Web / WeChat / Douyin.
 */
export function saveStorage(key, value) {
  try {
    const raw = JSON.stringify(value);
    if (miniApi && typeof miniApi.setStorageSync === 'function') {
      miniApi.setStorageSync(key, raw);
    } else if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, raw);
    }
  } catch {
    // Ignore storage quota or private-mode failures gracefully
  }
}

export function loadStorage(key, fallback = null) {
  try {
    let raw = null;
    if (miniApi && typeof miniApi.getStorageSync === 'function') {
      raw = miniApi.getStorageSync(key);
    } else if (typeof localStorage !== 'undefined') {
      raw = localStorage.getItem(key);
    }
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

/**
 * Tactile haptic vibration (super impactful on mobile WeChat / Douyin Mini Games!).
 * intensity: 'light' | 'medium' | 'heavy'
 */
export function vibrate(intensity = 'light') {
  try {
    if (miniApi && typeof miniApi.vibrateShort === 'function') {
      miniApi.vibrateShort({ type: intensity });
    } else if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      const ms = intensity === 'heavy' ? 35 : intensity === 'medium' ? 18 : 8;
      navigator.vibrate(ms);
    }
  } catch {
    // Ignore if unsupported
  }
}

/**
 * Share viral challenge card (WeChat/Douyin shareAppMessage or Web Clipboard/Share API).
 */
export async function shareChallenge({ title, text }) {
  try {
    if (miniApi && typeof miniApi.shareAppMessage === 'function') {
      miniApi.shareAppMessage({ title });
      return { ok: true, method: PLATFORM };
    }
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      await navigator.share({ title, text });
      return { ok: true, method: 'web-share' };
    }
    if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return { ok: true, method: 'clipboard' };
    }
  } catch {
    // Fallback below
  }
  return { ok: false, method: 'none', text };
}

/**
 * Register passive WeChat / Douyin share menu & onShow/onHide audio lifecycle hooks.
 */
export function initMiniGameHooks({ onPause, onResume, getShareTitle }) {
  if (!miniApi) return;
  try {
    if (typeof miniApi.showShareMenu === 'function') {
      miniApi.showShareMenu({ withShareTicket: true });
    }
    if (typeof miniApi.onShareAppMessage === 'function') {
      miniApi.onShareAppMessage(() => ({
        title: getShareTitle ? getShareTitle() : '《千万别点错》这关只有3次机会，你会先点哪里？',
      }));
    }
    if (typeof miniApi.onHide === 'function' && onPause) {
      miniApi.onHide(onPause);
    }
    if (typeof miniApi.onShow === 'function' && onResume) {
      miniApi.onShow(onResume);
    }
  } catch {
    // Ignore
  }
}

export function getPlatformLabel() {
  if (PLATFORM === 'wechat') return '微信小游戏';
  if (PLATFORM === 'douyin') return '抖音小游戏';
  return 'Web 3D 离线版';
}
