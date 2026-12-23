import type { Surface } from '../engine/types';

export type HapticKind = 'ping' | 'step' | 'bump' | 'chime' | 'alert' | 'win' | 'caught';

const HAPTIC_PATTERNS: Record<HapticKind, number | number[]> = {
  ping: 12,
  step: 6,
  bump: 18,
  chime: [10, 24, 14],
  alert: [25, 35, 25],
  win: [15, 30, 15, 30, 40],
  caught: [50, 30, 70],
};

function getAudioContextCtor(): typeof AudioContext | null {
  try {
    if (typeof window !== 'undefined') {
      const win = window as unknown as {
        AudioContext?: typeof AudioContext;
        webkitAudioContext?: typeof AudioContext;
      };
      return win.AudioContext ?? win.webkitAudioContext ?? null;
    }
    if (typeof globalThis !== 'undefined' && 'AudioContext' in globalThis) {
      return globalThis.AudioContext;
    }
  } catch {
    // Ignore restricted global access
  }
  return null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export class EchoAudioSynth {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private soundEnabled = true;
  private volume = 0.75;
  private hapticsEnabled = true;

  init(): void {
    if (this.ctx) return;
    const Ctor = getAudioContextCtor();
    if (!Ctor) return;

    try {
      const ctx = new Ctor();
      const gain = ctx.createGain();
      gain.gain.value = this.soundEnabled ? this.volume : 0;
      gain.connect(ctx.destination);
      this.ctx = ctx;
      this.masterGain = gain;
    } catch {
      this.ctx = null;
      this.masterGain = null;
    }
  }

  unlock(): void {
    this.init();
    if (!this.ctx) return;
    try {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
    } catch {
      // Ignore resume errors before user gesture
    }
  }

  setConfig(enabled: boolean, volume: number, haptics?: boolean): void {
    this.soundEnabled = Boolean(enabled);
    this.volume = Number.isFinite(volume) ? clamp(volume, 0, 1) : 0.75;
    if (haptics !== undefined) {
      this.hapticsEnabled = Boolean(haptics);
    }

    if (this.ctx && this.masterGain) {
      const target = this.soundEnabled ? this.volume : 0;
      this.masterGain.gain.setValueAtTime(target, this.ctx.currentTime);
    }
  }

  setHaptics(enabled: boolean): void {
    this.hapticsEnabled = Boolean(enabled);
  }

  private ensureReady(): { ctx: AudioContext; out: GainNode } | null {
    if (!this.soundEnabled || this.volume <= 0) return null;
    this.init();
    if (!this.ctx || !this.masterGain) return null;
    if (this.ctx.state === 'suspended') {
      try {
        void this.ctx.resume().catch(() => {});
      } catch {
        // Ignore
      }
    }
    return { ctx: this.ctx, out: this.masterGain };
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const length = Math.floor(ctx.sampleRate * 0.25);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  private playTone(
    type: OscillatorType,
    startFreq: number,
    endFreq: number,
    duration: number,
    peakGain: number,
    delay = 0,
  ): void {
    const ready = this.ensureReady();
    if (!ready) return;
    const { ctx, out } = ready;
    const t0 = ctx.currentTime + delay;

    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, startFreq), t0);
    if (endFreq !== startFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + duration);
    }

    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(peakGain, t0 + Math.min(0.012, duration * 0.25));
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    osc.connect(env);
    env.connect(out);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  private playFilteredNoise(
    filterType: BiquadFilterType,
    startFreq: number,
    endFreq: number,
    q: number,
    duration: number,
    peakGain: number,
    delay = 0,
  ): void {
    const ready = this.ensureReady();
    if (!ready) return;
    const { ctx, out } = ready;
    const t0 = ctx.currentTime + delay;

    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(Math.max(40, startFreq), t0);
    if (endFreq !== startFreq) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t0 + duration);
    }

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(peakGain, t0 + Math.min(0.008, duration * 0.3));
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    src.connect(filter);
    filter.connect(env);
    env.connect(out);
    src.start(t0);
    src.stop(t0 + duration + 0.02);
  }

  playPing(): void {
    this.playTone('sine', 880, 660, 0.36, 0.26);
    this.playTone('sine', 1320, 990, 0.22, 0.09, 0.015);
  }

  playStep(surface: Surface): void {
    if (surface === 'moss') {
      this.playFilteredNoise('lowpass', 480, 260, 0.8, 0.075, 0.12);
      return;
    }
    if (surface === 'glass') {
      this.playTone('sine', 1480, 1420, 0.13, 0.14);
      this.playTone('triangle', 2217, 2093, 0.11, 0.07, 0.01);
      return;
    }
    // Stone click
    this.playFilteredNoise('bandpass', 920, 640, 2.2, 0.045, 0.14);
    this.playTone('sine', 195, 110, 0.045, 0.12);
  }

  playWallBump(): void {
    this.playTone('triangle', 115, 55, 0.09, 0.22);
    this.playFilteredNoise('lowpass', 240, 120, 1.0, 0.06, 0.12);
  }

  playChimeThrow(): void {
    this.playFilteredNoise('bandpass', 600, 1450, 2.0, 0.11, 0.12);
    this.playTone('triangle', 988, 1175, 0.09, 0.09);
  }

  playChimeBounce(): void {
    this.playTone('sine', 1318.5, 1318.5, 0.28, 0.2);
    this.playTone('sine', 1975.5, 1975.5, 0.22, 0.11, 0.02);
  }

  playAlert(): void {
    this.playTone('sawtooth', 440, 587.33, 0.17, 0.13);
    this.playTone('triangle', 659.25, 880, 0.14, 0.09, 0.06);
  }

  playWin(): void {
    const notes = [523.25, 659.25, 783.99, 987.77];
    notes.forEach((freq, idx) => {
      this.playTone('sine', freq, freq, 0.34, 0.16, idx * 0.065);
      this.playTone('triangle', freq * 2, freq * 2, 0.2, 0.04, idx * 0.065);
    });
  }

  playCaught(): void {
    this.playTone('sawtooth', 220, 88, 0.34, 0.2);
    this.playTone('sine', 92, 42, 0.36, 0.24, 0.02);
    this.playFilteredNoise('lowpass', 900, 160, 1.4, 0.28, 0.12);
  }

  triggerHaptic(kind: HapticKind): void {
    if (!this.hapticsEnabled) return;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(HAPTIC_PATTERNS[kind]);
      }
    } catch {
      // Ignore blocked vibration calls
    }
  }
}

export const echoAudio = new EchoAudioSynth();
