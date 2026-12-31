/**
 * Upbeat, Joyful Arcade-Pop Procedural Web Audio Engine for 《千万别点错》.
 * - 136 BPM bouncy Nintendo/marimba-pop BGM with 4-track arrangement:
 *   1) Sparkly marimba/toy-bell lead hook (32-step A-B melody)
 *   2) Bouncy funky octave bassline
 *   3) Cheerful off-beat chord stabs (C -> G -> Am -> F pop progression)
 *   4) Crisp light pop kick + filtered shaker hi-hat groove
 * - Zero external audio assets needed (100% offline, tiny mini-game footprint).
 * - Compatible with Web AudioContext, WeChat (`wx.createWebAudioContext`), and Douyin (`tt.createWebAudioContext`).
 */

// Bright C-Major scale (C4 to G6) for super cheerful, uplifting melodies
const NOTES = {
  C3: 130.81, D3: 146.83, E3: 164.81, F3: 174.61, G3: 196.00, A3: 220.00, B3: 246.94,
  C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392.00, A4: 440.00, B4: 493.88,
  C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99, A5: 880.00, B5: 987.77,
  C6: 1046.50, D6: 1174.66, E6: 1318.51, G6: 1567.98,
};

// Pentatonic ladder for tactile pop & escalating chain blast SFX
const SCALE_HZ = [
  NOTES.C4, NOTES.D4, NOTES.E4, NOTES.G4, NOTES.A4,
  NOTES.C5, NOTES.D5, NOTES.E5, NOTES.G5, NOTES.A5,
  NOTES.C6, NOTES.D6, NOTES.E6, NOTES.G6,
];

// Upbeat 32-step bouncy arcade-pop melody (A section + playful B turnaround!)
const BGM_MELODY = [
  // Bar 1 (C major - bright hop!)
  NOTES.E5, NOTES.G5, NOTES.C6, null, NOTES.A5, NOTES.G5, NOTES.E5, NOTES.D5,
  // Bar 2 (G major - cheerful bounce!)
  NOTES.D5, NOTES.G5, NOTES.B5, null, NOTES.A5, NOTES.G5, NOTES.D5, null,
  // Bar 3 (Am7 -> Fmaj7 - playful syncopation!)
  NOTES.E5, NOTES.A5, NOTES.C6, NOTES.B5, NOTES.A5, null, NOTES.G5, NOTES.E5,
  // Bar 4 (F -> G7 joyful lift back to C!)
  NOTES.F5, NOTES.A5, NOTES.C6, null, NOTES.B5, NOTES.A5, NOTES.G5, NOTES.D5,
];

// Bouncy octave-jumping bassline (32 steps)
const BGM_BASS = [
  NOTES.C3, null, NOTES.C4, null, NOTES.G3, null, NOTES.E3, null,
  NOTES.G3, null, NOTES.G3 * 2, null, NOTES.D3, null, NOTES.G3, null,
  NOTES.A3, null, NOTES.E3, null, NOTES.A3, null, NOTES.G3, null,
  NOTES.F3, null, NOTES.C4, null, NOTES.G3, null, NOTES.B3, null,
];

// Sunny major pop chords (C -> G -> Am -> F/G)
const BGM_CHORDS = [
  [NOTES.C4, NOTES.E4, NOTES.G4],
  [NOTES.B3, NOTES.D4, NOTES.G4],
  [NOTES.C4, NOTES.E4, NOTES.A4],
  [NOTES.C4, NOTES.F4, NOTES.A4],
];

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.bgmGain = null;
    this.sfxGain = null;
    this.noiseBuffer = null;

    this.bgmEnabled = true;
    this.sfxEnabled = true;
    this.unlocked = false;
    this.tensionMode = false;

    this._bgmTimer = null;
    this._bgmStep = 0;
    this._nextNoteTime = 0;
    this._lastHoverAt = 0;
  }

  _createAudioContext() {
    if (typeof wx !== 'undefined' && typeof wx.createWebAudioContext === 'function') {
      return wx.createWebAudioContext();
    }
    if (typeof tt !== 'undefined' && typeof tt.createWebAudioContext === 'function') {
      return tt.createWebAudioContext();
    }
    const Ctx =
      (typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext)) ||
      null;
    return Ctx ? new Ctx() : null;
  }

  _createNoiseBuffer(ctx) {
    try {
      const len = Math.floor(ctx.sampleRate * 0.08);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.25));
      }
      return buf;
    } catch {
      return null;
    }
  }

  unlock() {
    try {
      if (!this.ctx) {
        this.ctx = this._createAudioContext();
        if (!this.ctx) return false;

        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = 0.85;
        this.masterGain.connect(this.ctx.destination);

        this.bgmGain = this.ctx.createGain();
        this.bgmGain.gain.value = this.bgmEnabled ? 0.34 : 0.0;
        this.bgmGain.connect(this.masterGain);

        this.sfxGain = this.ctx.createGain();
        this.sfxGain.gain.value = this.sfxEnabled ? 0.74 : 0.0;
        this.sfxGain.connect(this.masterGain);

        this.noiseBuffer = this._createNoiseBuffer(this.ctx);
      }

      if (this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
        this.ctx.resume().catch(() => {});
      }

      this.unlocked = true;
      if (this.bgmEnabled && !this._bgmTimer) {
        this.startBgm();
      }
      return true;
    } catch {
      return false;
    }
  }

  setBgmEnabled(enabled) {
    this.bgmEnabled = Boolean(enabled);
    if (this.bgmGain && this.ctx) {
      this.bgmGain.gain.setTargetAtTime(this.bgmEnabled ? 0.34 : 0.0, this.ctx.currentTime, 0.06);
    }
    if (this.bgmEnabled && this.unlocked && !this._bgmTimer) {
      this.startBgm();
    } else if (!this.bgmEnabled && this._bgmTimer) {
      this.stopBgm();
    }
  }

  setSfxEnabled(enabled) {
    this.sfxEnabled = Boolean(enabled);
    if (this.sfxGain && this.ctx) {
      this.sfxGain.gain.setTargetAtTime(this.sfxEnabled ? 0.74 : 0.0, this.ctx.currentTime, 0.04);
    }
  }

  setTensionMode(isTense) {
    this.tensionMode = Boolean(isTense);
  }

  startBgm() {
    if (!this.ctx || !this.bgmEnabled || this._bgmTimer) return;
    this._nextNoteTime = this.ctx.currentTime + 0.06;
    const baseStepDur = 0.215; // ~140 BPM peppy arcade-pop eighth notes!

    this._bgmTimer = setInterval(() => {
      if (!this.ctx || !this.bgmEnabled || this.ctx.state === 'suspended') return;
      const now = this.ctx.currentTime;
      if (this._nextNoteTime < now - 0.5) {
        this._nextNoteTime = now + 0.05;
      }

      while (this._nextNoteTime < now + 0.16) {
        this._scheduleBgmStep(this._bgmStep, this._nextNoteTime);
        this._bgmStep = (this._bgmStep + 1) % BGM_MELODY.length;
        // Subtle upbeat swing + brisker groove in tension mode
        const stepDur = this.tensionMode ? baseStepDur * 0.91 : baseStepDur;
        this._nextNoteTime += stepDur;
      }
    }, 55);
  }

  stopBgm() {
    if (this._bgmTimer) {
      clearInterval(this._bgmTimer);
      this._bgmTimer = null;
    }
  }

  _scheduleBgmStep(step, t) {
    const ctx = this.ctx;
    if (!ctx || !this.bgmGain) return;

    // 1. Bouncy Pop Kick on downbeats (0, 4, 8, 12...)
    if (step % 4 === 0) {
      const kick = ctx.createOscillator();
      const kg = ctx.createGain();
      kick.type = 'sine';
      kick.frequency.setValueAtTime(148, t);
      kick.frequency.exponentialRampToValueAtTime(48, t + 0.09);
      kg.gain.setValueAtTime(0.24, t);
      kg.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
      kick.connect(kg);
      kg.connect(this.bgmGain);
      kick.start(t);
      kick.stop(t + 0.12);
    }

    // 2. Crisp Cheerful Hi-Hat / Shaker on off-beats (and 8th notes in tension mode)
    if (this.noiseBuffer && (step % 2 === 1 || this.tensionMode)) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = step % 4 === 2 ? 4200 : 6800;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(step % 4 === 2 ? 0.095 : 0.055, t);
      ng.gain.exponentialRampToValueAtTime(0.001, t + 0.055);
      src.connect(hp);
      hp.connect(ng);
      ng.connect(this.bgmGain);
      src.start(t);
      src.stop(t + 0.065);
    }

    // 3. Off-beat Sunny Chord Stabs (steps 2, 6 of every 8-step bar — classic upbeat Nintendo groove!)
    if (step % 8 === 2 || step % 8 === 6) {
      const chord = BGM_CHORDS[Math.floor(step / 8) % BGM_CHORDS.length];
      for (let i = 0; i < chord.length; i++) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(chord[i], t);
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.068, t + 0.012);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
        osc.connect(g);
        g.connect(this.bgmGain);
        osc.start(t);
        osc.stop(t + 0.24);
      }
    }

    // 4. Bouncy Funky Bass Pluck
    const bassFreq = BGM_BASS[step];
    if (bassFreq) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(bassFreq, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.15, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      osc.connect(g);
      g.connect(this.bgmGain);
      osc.start(t);
      osc.stop(t + 0.25);
    }

    // 5. Sparkly Xylophone / Toy-Bell Lead Melody
    const leadFreq = BGM_MELODY[step];
    if (leadFreq) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(leadFreq, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.165, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      osc.connect(g);
      g.connect(this.bgmGain);
      osc.start(t);
      osc.stop(t + 0.25);

      // Bright bell harmonic overtone
      const bell = ctx.createOscillator();
      const bg = ctx.createGain();
      bell.type = 'triangle';
      bell.frequency.setValueAtTime(leadFreq * 2, t);
      bg.gain.setValueAtTime(0.048, t);
      bg.gain.exponentialRampToValueAtTime(0.001, t + 0.095);
      bell.connect(bg);
      bg.connect(this.bgmGain);
      bell.start(t);
      bell.stop(t + 0.11);
    }
  }

  _canPlaySfx() {
    return this.sfxEnabled && this.ctx && this.sfxGain && this.ctx.state !== 'suspended';
  }

  playHover(clusterSize = 4, triggersChain = false) {
    if (!this._canPlaySfx()) return;
    const nowMs = Date.now();
    if (nowMs - this._lastHoverAt < 55) return;
    this._lastHoverAt = nowMs;

    const ctx = this.ctx;
    const t = ctx.currentTime;
    const pitchIdx = Math.min(SCALE_HZ.length - 1, 3 + Math.floor(Math.log2(Math.max(1, clusterSize))));
    const freq = SCALE_HZ[pitchIdx];

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.14, t + 0.045);
    g.gain.setValueAtTime(0.085, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.065);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.07);

    if (triggersChain) {
      const sOsc = ctx.createOscillator();
      const sg = ctx.createGain();
      sOsc.type = 'triangle';
      sOsc.frequency.setValueAtTime(freq * 2.0, t + 0.015);
      sg.gain.setValueAtTime(0.06, t + 0.015);
      sg.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
      sOsc.connect(sg);
      sg.connect(this.sfxGain);
      sOsc.start(t + 0.015);
      sOsc.stop(t + 0.15);
    }
  }

  playBlast(chainLevel = 1, clearedCount = 10) {
    if (!this._canPlaySfx()) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;

    const power = Math.min(1.0, 0.38 + Math.sqrt(clearedCount) * 0.06 + (chainLevel - 1) * 0.16);
    const sub = ctx.createOscillator();
    const subG = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(155 + chainLevel * 18, t);
    sub.frequency.exponentialRampToValueAtTime(38, t + 0.23);
    subG.gain.setValueAtTime(0.45 * power, t);
    subG.gain.exponentialRampToValueAtTime(0.001, t + 0.27);
    sub.connect(subG);
    subG.connect(this.sfxGain);
    sub.start(t);
    sub.stop(t + 0.29);

    const baseIdx = Math.min(SCALE_HZ.length - 3, 4 + (chainLevel - 1));
    const notes = chainLevel >= 2
      ? [SCALE_HZ[baseIdx], SCALE_HZ[baseIdx + 1], SCALE_HZ[baseIdx + 2]]
      : [SCALE_HZ[baseIdx], SCALE_HZ[baseIdx + 2]];

    for (let i = 0; i < notes.length; i++) {
      const nt = t + i * 0.03;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = chainLevel >= 2 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(notes[i], nt);
      g.gain.setValueAtTime(0.001, nt);
      g.gain.linearRampToValueAtTime(0.19 + Math.min(0.12, chainLevel * 0.025), nt + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, nt + 0.35 + chainLevel * 0.045);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(nt);
      osc.stop(nt + 0.46);
    }
  }

  playPop(chainLevel = 1, stepIndex = 0) {
    if (!this._canPlaySfx()) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const idx = Math.min(SCALE_HZ.length - 1, 5 + ((stepIndex + chainLevel) % 8));
    const freq = SCALE_HZ[idx];

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.48, t + 0.055);
    g.gain.setValueAtTime(0.095, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.075);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.08);
  }

  playLanding(blockCount = 5) {
    if (!this._canPlaySfx()) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const vol = Math.min(0.24, 0.08 + Math.sqrt(blockCount) * 0.018);

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, t);
    osc.frequency.exponentialRampToValueAtTime(86, t + 0.06);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.075);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.08);
  }

  playUiClick() {
    if (!this._canPlaySfx()) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(720, t);
    osc.frequency.exponentialRampToValueAtTime(980, t + 0.04);
    g.gain.setValueAtTime(0.11, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.055);
  }

  playUndo() {
    if (!this._canPlaySfx()) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    [NOTES.D5, NOTES.A4].forEach((freq, i) => {
      const nt = t + i * 0.055;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, nt);
      g.gain.setValueAtTime(0.13, nt);
      g.gain.exponentialRampToValueAtTime(0.001, nt + 0.10);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(nt);
      osc.stop(nt + 0.11);
    });
  }

  playHint() {
    if (!this._canPlaySfx()) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    [NOTES.E5, NOTES.G5, NOTES.C6].forEach((freq, i) => {
      const nt = t + i * 0.055;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, nt);
      g.gain.setValueAtTime(0.15, nt);
      g.gain.exponentialRampToValueAtTime(0.001, nt + 0.24);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(nt);
      osc.stop(nt + 0.25);
    });
  }

  playVictory() {
    if (!this._canPlaySfx()) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const fanfare = [NOTES.C5, NOTES.E5, NOTES.G5, NOTES.C6, NOTES.E6, NOTES.G6];
    fanfare.forEach((freq, i) => {
      const nt = t + i * 0.068;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, nt);
      g.gain.setValueAtTime(0.001, nt);
      g.gain.linearRampToValueAtTime(0.22, nt + 0.018);
      g.gain.exponentialRampToValueAtTime(0.001, nt + (i === fanfare.length - 1 ? 0.85 : 0.32));
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(nt);
      osc.stop(nt + 0.9);
    });
  }

  playFail() {
    if (!this._canPlaySfx()) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    [NOTES.G4, NOTES.F4, NOTES.E4, NOTES.C4].forEach((freq, i) => {
      const nt = t + i * 0.10;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, nt);
      g.gain.setValueAtTime(0.16, nt);
      g.gain.exponentialRampToValueAtTime(0.001, nt + 0.22);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(nt);
      osc.stop(nt + 0.24);
    });
  }
}
