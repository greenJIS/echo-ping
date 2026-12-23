import { describe, expect, it, vi, afterEach } from 'vitest';
import { TOTAL_CAMPAIGN_SECTORS } from '../../engine/levels';
import {
  DEFAULT_SAVE_DATA,
  DEFAULT_SETTINGS,
  MemoryStorage,
  SAVE_STORAGE_KEY,
  SETTINGS_STORAGE_KEY,
  loadSaveData,
  loadSettings,
  markTutorialCompleted,
  recordCampaignClear,
  recordDailyClear,
  recordEndlessFloorClear,
  resetSaveData,
  saveSettings,
  type StorageLike,
} from '../storage';
import {
  THEME_PALETTES,
  THEME_TRANSITION_MS,
  applyThemeToDom,
  lerpPalette,
  resolveReducedMotion,
  resolveTheme,
  watchSystemTheme,
} from '../theme';
import { EchoAudioSynth, echoAudio } from '../../audio/synth';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('storage: settings persistence & fallback', () => {
  it('defaults theme to light and returns default settings when storage is empty or corrupted JSON', () => {
    expect(DEFAULT_SETTINGS.theme).toBe('light');
    const mem = new MemoryStorage();
    expect(loadSettings(mem)).toEqual(DEFAULT_SETTINGS);

    mem.setItem(SETTINGS_STORAGE_KEY, '{not-valid-json');
    expect(loadSettings(mem)).toEqual(DEFAULT_SETTINGS);

    mem.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({
        theme: 'sepia',
        soundEnabled: 'yes',
        volume: 42,
        haptics: null,
        motion: 'warp',
        highContrast: 'true',
      }),
    );
    expect(loadSettings(mem)).toEqual({
      ...DEFAULT_SETTINGS,
      volume: 1, // finite number clamped to [0, 1]
    });
  });

  it('persists exact settings keys expected by index.html pre-paint script', () => {
    const mem = new MemoryStorage();
    const next = {
      theme: 'light' as const,
      soundEnabled: false,
      volume: 0.4,
      haptics: false,
      motion: 'reduced' as const,
      highContrast: true,
    };

    saveSettings(next, mem);
    const raw = mem.getItem(SETTINGS_STORAGE_KEY);
    expect(raw).not.toBeNull();
    const parsed = JSON.parse(raw!);
    expect(parsed.theme).toBe('light');
    expect(parsed.motion).toBe('reduced');
    expect(parsed.highContrast).toBe(true);
    expect(loadSettings(mem)).toEqual(next);
  });

  it('falls back safely when storage throws or localStorage is absent in Node', () => {
    const throwingStorage: StorageLike = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {
        throw new Error('SecurityError');
      },
    };

    expect(() => loadSettings(throwingStorage)).not.toThrow();
    expect(loadSettings(throwingStorage)).toEqual(DEFAULT_SETTINGS);
    expect(() => saveSettings(DEFAULT_SETTINGS, throwingStorage)).not.toThrow();
    expect(() => resetSaveData(throwingStorage)).not.toThrow();

    // No explicit adapter and no window/localStorage in Node
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
    expect(loadSaveData()).toEqual(DEFAULT_SAVE_DATA);
  });
});

describe('storage: campaign, daily streak & reset', () => {
  it('recordCampaignClear advances unlockedIndex, keeps highest stars and lowest best score', () => {
    const mem = new MemoryStorage();

    const s1 = recordCampaignClear('sector-01', 1, 22, 2, mem);
    expect(s1.unlockedIndex).toBe(2);
    expect(s1.sectorStars['sector-01']).toBe(2);
    expect(s1.sectorBestScore['sector-01']).toBe(22);

    // Replay with worse score & lower stars should not regress stars or best score
    const s1Worse = recordCampaignClear('sector-01', 1, 30, 1, mem);
    expect(s1Worse.unlockedIndex).toBe(2);
    expect(s1Worse.sectorStars['sector-01']).toBe(2);
    expect(s1Worse.sectorBestScore['sector-01']).toBe(22);

    // Replay with better score & 3 stars should upgrade both
    const s1Better = recordCampaignClear('sector-01', 1, 16, 3, mem);
    expect(s1Better.sectorStars['sector-01']).toBe(3);
    expect(s1Better.sectorBestScore['sector-01']).toBe(16);

    // Clearing sector 02 unlocks 3; replaying sector 01 keeps unlockedIndex at 3
    recordCampaignClear('sector-02', 2, 20, 2, mem);
    const afterReplay = recordCampaignClear('sector-01', 1, 15, 3, mem);
    expect(afterReplay.unlockedIndex).toBe(3);

    // Clearing sector 20 unlocks sector 21 across chapter boundary
    const ch1Clear = recordCampaignClear('sector-20', 20, 42, 3, mem);
    expect(ch1Clear.unlockedIndex).toBe(21);

    // Clearing final sector caps unlockedIndex at TOTAL_CAMPAIGN_SECTORS (400)
    expect(TOTAL_CAMPAIGN_SECTORS).toBe(400);
    const finalClear = recordCampaignClear('sector-400', 400, 48, 3, mem);
    expect(finalClear.unlockedIndex).toBe(TOTAL_CAMPAIGN_SECTORS);

    mem.setItem(
      SAVE_STORAGE_KEY,
      JSON.stringify({ ...finalClear, unlockedIndex: 999 }),
    );
    expect(loadSaveData(mem).unlockedIndex).toBe(400);

    // Non-finite or < 1 sectorIndex is ignored without mutating save state
    const baseline = loadSaveData(mem);
    expect(recordCampaignClear('tutorial', 0, 10, 3, mem)).toEqual(baseline);
    expect(recordCampaignClear('bad', NaN, 10, 3, mem)).toEqual(baseline);
    expect(recordCampaignClear('bad', -3, 10, 3, mem)).toEqual(baseline);
    expect(recordCampaignClear('bad', 0.5, 10, 3, mem)).toEqual(baseline);
  });

  it('recordEndlessFloorClear tracks bestFloor, bestScoreAtBestFloor, totalCleared, and sanitizes endless save', () => {
    const mem = new MemoryStorage();

    // Floor 1 cleared with score 24
    const f1 = recordEndlessFloorClear(1, 24, mem);
    expect(f1.endless).toEqual({
      bestFloor: 1,
      bestScoreAtBestFloor: 24,
      totalCleared: 1,
    });

    // Floor 2 cleared with score 30 -> advances bestFloor and resets bestScoreAtBestFloor to 30
    const f2 = recordEndlessFloorClear(2, 30, mem);
    expect(f2.endless).toEqual({
      bestFloor: 2,
      bestScoreAtBestFloor: 30,
      totalCleared: 2,
    });

    // Re-clearing lower floor 1 does not change bestFloor or bestScoreAtBestFloor, only totalCleared
    const lowerReplay = recordEndlessFloorClear(1, 12, mem);
    expect(lowerReplay.endless).toEqual({
      bestFloor: 2,
      bestScoreAtBestFloor: 30,
      totalCleared: 3,
    });

    // Re-clearing bestFloor 2 with worse score keeps 30
    const sameWorse = recordEndlessFloorClear(2, 35, mem);
    expect(sameWorse.endless).toEqual({
      bestFloor: 2,
      bestScoreAtBestFloor: 30,
      totalCleared: 4,
    });

    // Re-clearing bestFloor 2 with better score updates to 22
    const sameBetter = recordEndlessFloorClear(2, 22, mem);
    expect(sameBetter.endless).toEqual({
      bestFloor: 2,
      bestScoreAtBestFloor: 22,
      totalCleared: 5,
    });

    // Sanitization handles corrupted/negative endless values cleanly
    mem.setItem(
      SAVE_STORAGE_KEY,
      JSON.stringify({
        unlockedIndex: 3,
        endless: {
          bestFloor: -4,
          bestScoreAtBestFloor: 18,
          totalCleared: 'bad',
        },
      }),
    );
    expect(loadSaveData(mem).endless).toEqual({
      bestFloor: 0,
      bestScoreAtBestFloor: null,
      totalCleared: 0,
    });

    mem.setItem(
      SAVE_STORAGE_KEY,
      JSON.stringify({
        endless: {
          bestFloor: 4.9,
          bestScoreAtBestFloor: 41.7,
          totalCleared: 9.2,
        },
      }),
    );
    expect(loadSaveData(mem).endless).toEqual({
      bestFloor: 4,
      bestScoreAtBestFloor: 41,
      totalCleared: 9,
    });
  });

  it('recordDailyClear increments consecutive UTC streak, prevents same-day double increment, and resets after missed day', () => {
    const mem = new MemoryStorage();

    // Day 1
    const d1 = recordDailyClear('2026-12-30', 84, mem);
    expect(d1.daily.streak).toBe(1);
    expect(d1.daily.lastCompletedUtc).toBe('2026-12-30');
    expect(d1.daily.bestScores['2026-12-30']).toBe(84);

    // Same-day replay with worse score: streak stays 1, best score stays 84
    const d1ReplayWorse = recordDailyClear('2026-12-30', 95, mem);
    expect(d1ReplayWorse.daily.streak).toBe(1);
    expect(d1ReplayWorse.daily.bestScores['2026-12-30']).toBe(84);

    // Same-day replay with better score: streak stays 1, best score updates to 72
    const d1ReplayBetter = recordDailyClear('2026-12-30', 72, mem);
    expect(d1ReplayBetter.daily.streak).toBe(1);
    expect(d1ReplayBetter.daily.bestScores['2026-12-30']).toBe(72);

    // Consecutive UTC day across month & year boundary
    const d2 = recordDailyClear('2026-12-31', 79, mem);
    expect(d2.daily.streak).toBe(2);
    const d3 = recordDailyClear('2027-01-01', 68, mem);
    expect(d3.daily.streak).toBe(3);

    // Missed 2027-01-02 -> clears 2027-01-03 -> streak resets to 1
    const dMissed = recordDailyClear('2027-01-03', 80, mem);
    expect(dMissed.daily.streak).toBe(1);
    expect(dMissed.daily.lastCompletedUtc).toBe('2027-01-03');
    expect(dMissed.daily.bestScores['2027-01-01']).toBe(68);

    const malformed = recordDailyClear('not-a-date', 42, mem);
    expect(malformed.daily.bestScores['not-a-date']).toBeUndefined();
    expect(malformed.daily.streak).toBe(1);
    expect(malformed.daily.lastCompletedUtc).toBe('2027-01-03');
  });

  it('markTutorialCompleted and resetSaveData preserve user settings', () => {
    const mem = new MemoryStorage();
    const customSettings = {
      theme: 'light' as const,
      soundEnabled: false,
      volume: 0.35,
      haptics: false,
      motion: 'reduced' as const,
      highContrast: true,
    };

    saveSettings(customSettings, mem);
    recordCampaignClear('sector-01', 1, 18, 3, mem);
    recordDailyClear('2026-12-22', 75, mem);
    recordEndlessFloorClear(3, 44, mem);
    const withTut = markTutorialCompleted(mem);
    expect(withTut.tutorialCompleted).toBe(true);
    expect(withTut.endless.bestFloor).toBe(3);

    const reset = resetSaveData(mem);
    expect(reset).toEqual(DEFAULT_SAVE_DATA);
    expect(reset.endless).toEqual({
      bestFloor: 0,
      bestScoreAtBestFloor: null,
      totalCleared: 0,
    });
    expect(JSON.parse(mem.getItem(SAVE_STORAGE_KEY)!)).toEqual(DEFAULT_SAVE_DATA);
    expect(loadSettings(mem)).toEqual(customSettings);
  });
});

describe('theme: palettes, resolution, DOM sync & RGB interpolation', () => {
  it('defines exact Bio-Acoustic Cavern (dark) and Foggy Stone (light) palettes', () => {
    expect(THEME_TRANSITION_MS).toBe(260);
    expect(THEME_PALETTES.dark.bg).toBe('#060c0a');
    expect(THEME_PALETTES.dark.sonar).toBe('#2dd4bf');
    expect(THEME_PALETTES.dark.moss).toBe('#a78bfa');
    expect(THEME_PALETTES.dark.glass).toBe('#38bdf8');
    expect(THEME_PALETTES.dark.hunter).toBe('#f43f5e');
    expect(THEME_PALETTES.dark.exit).toBe('#10b981');
    expect(THEME_PALETTES.dark.chime).toBe('#fbbf24');

    expect(THEME_PALETTES.light.bg).toBe('#edf2ef');
    expect(THEME_PALETTES.light.sonar).toBe('#0d9488');
    expect(THEME_PALETTES.light.moss).toBe('#6d28d9');
    expect(THEME_PALETTES.light.glass).toBe('#0284c7');
    expect(THEME_PALETTES.light.hunter).toBe('#e11d48');
    expect(THEME_PALETTES.light.exit).toBe('#059669');
    expect(THEME_PALETTES.light.chime).toBe('#d97706');
  });

  it('lerpPalette interpolates hex and rgba colors cleanly and clamps t', () => {
    const start = lerpPalette(THEME_PALETTES.dark, THEME_PALETTES.light, -0.5);
    expect(start).toEqual(THEME_PALETTES.dark);

    const end = lerpPalette(THEME_PALETTES.dark, THEME_PALETTES.light, 1.5);
    expect(end).toEqual(THEME_PALETTES.light);

    const mid = lerpPalette(THEME_PALETTES.dark, THEME_PALETTES.light, 0.5);
    // dark.bg #060c0a -> (6,12,10), light.bg #edf2ef -> (237,242,239) => (122, 127, 125) => #7a7f7d
    expect(mid.bg).toBe('#7a7f7d');
    expect(mid.surfaceGlass).toMatch(/^rgba\(\d+, \d+, \d+, 0\.75\)$/);
  });

  it('resolves system theme & reduced motion via matchMedia and applies DOM attributes safely', () => {
    expect(resolveTheme('dark')).toBe('dark');
    expect(resolveTheme('light')).toBe('light');
    expect(resolveTheme('system')).toBe('dark'); // headless default
    expect(resolveReducedMotion('reduced')).toBe(true);
    expect(resolveReducedMotion('full')).toBe(false);
    expect(resolveReducedMotion('system')).toBe(false);

    // Headless DOM safety
    expect(() => applyThemeToDom(DEFAULT_SETTINGS)).not.toThrow();
    const unsubHeadless = watchSystemTheme(() => {});
    expect(() => unsubHeadless()).not.toThrow();

    // Mocked browser matchMedia & document
    const listeners = new Map<string, Set<() => void>>();
    vi.stubGlobal('window', {
      matchMedia: (query: string) => ({
        matches: query.includes('prefers-color-scheme: light') || query.includes('prefers-reduced-motion: reduce'),
        media: query,
        addEventListener: (_ev: string, fn: () => void) => {
          if (!listeners.has(query)) listeners.set(query, new Set());
          listeners.get(query)!.add(fn);
        },
        removeEventListener: (_ev: string, fn: () => void) => {
          listeners.get(query)?.delete(fn);
        },
      }),
    });

    expect(resolveTheme('system')).toBe('light');
    expect(resolveReducedMotion('system')).toBe(true);

    const attrs = new Map<string, string>();
    const schemeMeta = { setAttribute: vi.fn() };
    const themeMeta = { setAttribute: vi.fn() };
    vi.stubGlobal('document', {
      documentElement: {
        setAttribute: (k: string, v: string) => attrs.set(k, v),
        removeAttribute: (k: string) => attrs.delete(k),
      },
      querySelector: (selector: string) => {
        if (selector === 'meta[name="color-scheme"]') return schemeMeta;
        if (selector === 'meta[name="theme-color"]') return themeMeta;
        return null;
      },
    });

    applyThemeToDom({ theme: 'system', motion: 'system', highContrast: true });
    expect(attrs.get('data-theme')).toBe('light');
    expect(attrs.get('data-motion')).toBe('reduced');
    expect(attrs.get('data-contrast')).toBe('high');
    expect(schemeMeta.setAttribute).toHaveBeenCalledWith('content', 'light dark');
    expect(themeMeta.setAttribute).toHaveBeenCalledWith('content', '#edf2ef');

    applyThemeToDom({ theme: 'dark', motion: 'full', highContrast: false });
    expect(attrs.get('data-theme')).toBe('dark');
    expect(attrs.get('data-motion')).toBe('full');
    expect(attrs.has('data-contrast')).toBe(false);
    expect(schemeMeta.setAttribute).toHaveBeenCalledWith('content', 'dark');
    expect(themeMeta.setAttribute).toHaveBeenCalledWith('content', '#060c0a');

    const onChange = vi.fn();
    const stop = watchSystemTheme(onChange);
    for (const set of listeners.values()) {
      for (const fn of set) fn();
    }
    expect(onChange).toHaveBeenCalledTimes(2);
    stop();
    expect(listeners.get('(prefers-color-scheme: light)')?.size).toBe(0);
  });
});

describe('audio synth: headless safety, mute/volume gating & haptics', () => {
  it('safely no-ops all methods in headless Node without AudioContext or navigator', () => {
    expect(() => {
      echoAudio.init();
      echoAudio.unlock();
      echoAudio.setConfig(true, 0.8);
      echoAudio.playPing();
      echoAudio.playStep('stone');
      echoAudio.playStep('moss');
      echoAudio.playStep('glass');
      echoAudio.playWallBump();
      echoAudio.playChimeThrow();
      echoAudio.playChimeBounce();
      echoAudio.playAlert();
      echoAudio.playWin();
      echoAudio.playCaught();
      echoAudio.triggerHaptic('ping');
    }).not.toThrow();
  });

  it('gates haptics and sound playback properly when browser APIs exist', () => {
    const vibrate = vi.fn(() => true);
    vi.stubGlobal('navigator', { vibrate });

    echoAudio.setHaptics(false);
    echoAudio.triggerHaptic('alert');
    expect(vibrate).not.toHaveBeenCalled();

    echoAudio.setHaptics(true);
    echoAudio.triggerHaptic('ping');
    expect(vibrate).toHaveBeenCalledTimes(1);
  });

  it('unlocks AudioContext on gesture and gates oscillator/noise playback on soundEnabled and volume', () => {
    const resume = vi.fn(async () => {});
    const oscStarts: number[] = [];
    const bufStarts: number[] = [];

    class MockAudioContext {
      state: AudioContextState = 'suspended';
      currentTime = 1.0;
      sampleRate = 44100;
      destination = {} as AudioDestinationNode;
      resume = resume;

      createGain() {
        return {
          gain: {
            value: 1,
            setValueAtTime: vi.fn(),
            linearRampToValueAtTime: vi.fn(),
            exponentialRampToValueAtTime: vi.fn(),
          },
          connect: vi.fn(),
        };
      }

      createOscillator() {
        return {
          type: 'sine' as OscillatorType,
          frequency: {
            setValueAtTime: vi.fn(),
            exponentialRampToValueAtTime: vi.fn(),
          },
          connect: vi.fn(),
          start: (t: number) => oscStarts.push(t),
          stop: vi.fn(),
        };
      }

      createBuffer(_channels: number, length: number, sampleRate: number) {
        const data = new Float32Array(length);
        return {
          sampleRate,
          getChannelData: () => data,
        };
      }

      createBufferSource() {
        return {
          buffer: null,
          connect: vi.fn(),
          start: (t: number) => bufStarts.push(t),
          stop: vi.fn(),
        };
      }

      createBiquadFilter() {
        return {
          type: 'lowpass' as BiquadFilterType,
          Q: { value: 1 },
          frequency: {
            setValueAtTime: vi.fn(),
            exponentialRampToValueAtTime: vi.fn(),
          },
          connect: vi.fn(),
        };
      }
    }

    vi.stubGlobal('window', { AudioContext: MockAudioContext });

    const synth = new EchoAudioSynth();
    synth.unlock();
    expect(resume).toHaveBeenCalledTimes(1);

    // Muted: should not schedule any oscillators or noise buffers
    synth.setConfig(false, 0.8);
    synth.playPing();
    synth.playStep('moss');
    expect(oscStarts).toHaveLength(0);
    expect(bufStarts).toHaveLength(0);

    // Unmuted: plays all sound effects cleanly
    synth.setConfig(true, 0.6);
    synth.playPing();
    synth.playStep('stone');
    synth.playStep('moss');
    synth.playStep('glass');
    synth.playWallBump();
    synth.playChimeThrow();
    synth.playChimeBounce();
    synth.playAlert();
    synth.playWin();
    synth.playCaught();

    expect(oscStarts.length).toBeGreaterThan(10);
    expect(bufStarts.length).toBeGreaterThan(3);
  });
});
