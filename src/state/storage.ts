import { TOTAL_CAMPAIGN_SECTORS } from '../engine/levels';

export type ThemePref = 'dark' | 'light' | 'system';
export type MotionPref = 'system' | 'full' | 'reduced';

export interface SettingsState {
  theme: ThemePref;
  soundEnabled: boolean;
  volume: number;
  haptics: boolean;
  motion: MotionPref;
  highContrast: boolean;
}

export interface DailySaveState {
  lastCompletedUtc: string | null;
  streak: number;
  bestScores: Record<string, number>;
}

export interface EndlessSaveState {
  bestFloor: number;
  bestScoreAtBestFloor: number | null;
  totalCleared: number;
}

export interface SaveState {
  unlockedIndex: number;
  sectorStars: Record<string, 1 | 2 | 3>;
  sectorBestScore: Record<string, number>;
  tutorialCompleted: boolean;
  daily: DailySaveState;
  endless: EndlessSaveState;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export const SETTINGS_STORAGE_KEY = 'echo-ping:settings:v1';
export const SAVE_STORAGE_KEY = 'echo-ping:save:v1';

export const DEFAULT_SETTINGS: SettingsState = {
  theme: 'system',
  soundEnabled: true,
  volume: 0.75,
  haptics: true,
  motion: 'system',
  highContrast: false,
};

export const DEFAULT_SAVE_DATA: SaveState = {
  unlockedIndex: 1,
  sectorStars: {},
  sectorBestScore: {},
  tutorialCompleted: false,
  daily: {
    lastCompletedUtc: null,
    streak: 0,
    bestScores: {},
  },
  endless: {
    bestFloor: 0,
    bestScoreAtBestFloor: null,
    totalCleared: 0,
  },
};

export class MemoryStorage implements StorageLike {
  private readonly store = new Map<string, string>();

  getItem(key: string): string | null {
    return this.store.has(key) ? (this.store.get(key) ?? null) : null;
  }

  setItem(key: string, value: string): void {
    this.store.set(key, String(value));
  }

  removeItem(key: string): void {
    this.store.delete(key);
  }
}

const fallbackMemoryStorage = new MemoryStorage();

function getDefaultStorage(): StorageLike {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // Blocked storage (e.g., restricted iframe / private mode)
  }
  return fallbackMemoryStorage;
}

function readRaw(key: string, storage?: StorageLike): string | null {
  const target = storage ?? getDefaultStorage();
  try {
    return target.getItem(key);
  } catch {
    if (!storage && target !== fallbackMemoryStorage) {
      return fallbackMemoryStorage.getItem(key);
    }
    return null;
  }
}

function writeRaw(key: string, value: string, storage?: StorageLike): void {
  const target = storage ?? getDefaultStorage();
  try {
    target.setItem(key, value);
  } catch {
    if (!storage && target !== fallbackMemoryStorage) {
      fallbackMemoryStorage.setItem(key, value);
    }
  }
}

function cloneDefaultSettings(): SettingsState {
  return { ...DEFAULT_SETTINGS };
}

function cloneDefaultSaveData(): SaveState {
  return {
    unlockedIndex: DEFAULT_SAVE_DATA.unlockedIndex,
    sectorStars: {},
    sectorBestScore: {},
    tutorialCompleted: DEFAULT_SAVE_DATA.tutorialCompleted,
    daily: {
      lastCompletedUtc: null,
      streak: 0,
      bestScores: {},
    },
    endless: {
      bestFloor: 0,
      bestScoreAtBestFloor: null,
      totalCleared: 0,
    },
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function sanitizeSettings(raw: unknown): SettingsState {
  if (!raw || typeof raw !== 'object') {
    return cloneDefaultSettings();
  }

  const obj = raw as Record<string, unknown>;
  const theme: ThemePref =
    obj.theme === 'dark' || obj.theme === 'light' || obj.theme === 'system'
      ? obj.theme
      : DEFAULT_SETTINGS.theme;
  const motion: MotionPref =
    obj.motion === 'system' || obj.motion === 'full' || obj.motion === 'reduced'
      ? obj.motion
      : DEFAULT_SETTINGS.motion;
  const soundEnabled =
    typeof obj.soundEnabled === 'boolean' ? obj.soundEnabled : DEFAULT_SETTINGS.soundEnabled;
  const volume =
    typeof obj.volume === 'number' && Number.isFinite(obj.volume)
      ? clamp(obj.volume, 0, 1)
      : DEFAULT_SETTINGS.volume;
  const haptics = typeof obj.haptics === 'boolean' ? obj.haptics : DEFAULT_SETTINGS.haptics;
  const highContrast =
    typeof obj.highContrast === 'boolean' ? obj.highContrast : DEFAULT_SETTINGS.highContrast;

  return {
    theme,
    soundEnabled,
    volume,
    haptics,
    motion,
    highContrast,
  };
}

function sanitizeStarsMap(raw: unknown): Record<string, 1 | 2 | 3> {
  if (!raw || typeof raw !== 'object') return {};
  const result: Record<string, 1 | 2 | 3> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (value === 1 || value === 2 || value === 3) {
      result[key] = value;
    }
  }
  return result;
}

function sanitizeScoreMap(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object') return {};
  const result: Record<string, number> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
      result[key] = Math.trunc(value);
    }
  }
  return result;
}

function sanitizeSaveData(raw: unknown): SaveState {
  if (!raw || typeof raw !== 'object') {
    return cloneDefaultSaveData();
  }

  const obj = raw as Record<string, unknown>;
  const maxSectors = Math.max(1, TOTAL_CAMPAIGN_SECTORS);
  const unlockedIndex =
    typeof obj.unlockedIndex === 'number' && Number.isFinite(obj.unlockedIndex)
      ? clamp(Math.trunc(obj.unlockedIndex), 1, maxSectors)
      : DEFAULT_SAVE_DATA.unlockedIndex;

  const dailyRaw =
    obj.daily && typeof obj.daily === 'object' ? (obj.daily as Record<string, unknown>) : {};
  const lastCompletedUtc =
    typeof dailyRaw.lastCompletedUtc === 'string' && parseUtcDateMs(dailyRaw.lastCompletedUtc) !== null
      ? dailyRaw.lastCompletedUtc
      : null;
  const streak =
    typeof dailyRaw.streak === 'number' && Number.isFinite(dailyRaw.streak) && dailyRaw.streak >= 0
      ? Math.trunc(dailyRaw.streak)
      : 0;

  const endlessRaw =
    obj.endless && typeof obj.endless === 'object' ? (obj.endless as Record<string, unknown>) : {};
  const bestFloor =
    typeof endlessRaw.bestFloor === 'number' &&
    Number.isFinite(endlessRaw.bestFloor) &&
    endlessRaw.bestFloor >= 0
      ? Math.trunc(endlessRaw.bestFloor)
      : 0;
  const bestScoreAtBestFloor =
    bestFloor > 0 &&
    typeof endlessRaw.bestScoreAtBestFloor === 'number' &&
    Number.isFinite(endlessRaw.bestScoreAtBestFloor) &&
    endlessRaw.bestScoreAtBestFloor >= 0
      ? Math.trunc(endlessRaw.bestScoreAtBestFloor)
      : null;
  const totalCleared =
    typeof endlessRaw.totalCleared === 'number' &&
    Number.isFinite(endlessRaw.totalCleared) &&
    endlessRaw.totalCleared >= 0
      ? Math.trunc(endlessRaw.totalCleared)
      : 0;

  return {
    unlockedIndex,
    sectorStars: sanitizeStarsMap(obj.sectorStars),
    sectorBestScore: sanitizeScoreMap(obj.sectorBestScore),
    tutorialCompleted:
      typeof obj.tutorialCompleted === 'boolean'
        ? obj.tutorialCompleted
        : DEFAULT_SAVE_DATA.tutorialCompleted,
    daily: {
      lastCompletedUtc,
      streak,
      bestScores: sanitizeScoreMap(dailyRaw.bestScores),
    },
    endless: {
      bestFloor,
      bestScoreAtBestFloor,
      totalCleared,
    },
  };
}

function parseUtcDateMs(utcDate: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(utcDate);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ms = Date.UTC(year, month - 1, day);
  const d = new Date(ms);
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month - 1 ||
    d.getUTCDate() !== day
  ) {
    return null;
  }
  return ms;
}

export function loadSettings(storage?: StorageLike): SettingsState {
  const raw = readRaw(SETTINGS_STORAGE_KEY, storage);
  if (!raw) return cloneDefaultSettings();
  try {
    return sanitizeSettings(JSON.parse(raw));
  } catch {
    return cloneDefaultSettings();
  }
}

export function saveSettings(settings: SettingsState, storage?: StorageLike): SettingsState {
  const sanitized = sanitizeSettings(settings);
  writeRaw(SETTINGS_STORAGE_KEY, JSON.stringify(sanitized), storage);
  return sanitized;
}

export function loadSaveData(storage?: StorageLike): SaveState {
  const raw = readRaw(SAVE_STORAGE_KEY, storage);
  if (!raw) return cloneDefaultSaveData();
  try {
    return sanitizeSaveData(JSON.parse(raw));
  } catch {
    return cloneDefaultSaveData();
  }
}

function writeSaveData(save: SaveState, storage?: StorageLike): SaveState {
  const sanitized = sanitizeSaveData(save);
  writeRaw(SAVE_STORAGE_KEY, JSON.stringify(sanitized), storage);
  return sanitized;
}

export function recordCampaignClear(
  sectorId: string,
  sectorIndex: number,
  score: number,
  stars: 1 | 2 | 3,
  storage?: StorageLike,
): SaveState {
  const save = loadSaveData(storage);
  if (!Number.isFinite(sectorIndex) || sectorIndex < 1) {
    return save;
  }
  const cleanIndex = Math.trunc(sectorIndex);
  const maxSectors = Math.max(1, TOTAL_CAMPAIGN_SECTORS);
  const nextUnlocked = clamp(cleanIndex + 1, 1, maxSectors);
  save.unlockedIndex = Math.max(save.unlockedIndex, nextUnlocked);

  const validStars: 1 | 2 | 3 = stars === 3 ? 3 : stars === 2 ? 2 : 1;
  const prevStars = save.sectorStars[sectorId];
  save.sectorStars[sectorId] = prevStars ? (Math.max(prevStars, validStars) as 1 | 2 | 3) : validStars;

  const cleanScore = Math.max(0, Math.trunc(Number.isFinite(score) ? score : 0));
  const prevBest = save.sectorBestScore[sectorId];
  save.sectorBestScore[sectorId] = prevBest === undefined ? cleanScore : Math.min(prevBest, cleanScore);

  return writeSaveData(save, storage);
}

export function recordDailyClear(
  utcDate: string,
  totalScore: number,
  storage?: StorageLike,
): SaveState {
  const save = loadSaveData(storage);
  const nextMs = parseUtcDateMs(utcDate);
  if (nextMs === null) {
    return save;
  }

  const cleanScore = Math.max(0, Math.trunc(Number.isFinite(totalScore) ? totalScore : 0));
  const prevBest = save.daily.bestScores[utcDate];
  save.daily.bestScores[utcDate] = prevBest === undefined ? cleanScore : Math.min(prevBest, cleanScore);

  const prevDate = save.daily.lastCompletedUtc;
  if (!prevDate) {
    save.daily.streak = 1;
    save.daily.lastCompletedUtc = utcDate;
  } else if (prevDate === utcDate) {
    save.daily.streak = Math.max(1, save.daily.streak);
  } else {
    const prevMs = parseUtcDateMs(prevDate);
    if (prevMs !== null) {
      const diffDays = Math.round((nextMs - prevMs) / 86_400_000);
      if (diffDays === 1) {
        save.daily.streak = save.daily.streak + 1;
        save.daily.lastCompletedUtc = utcDate;
      } else if (diffDays > 1) {
        save.daily.streak = 1;
        save.daily.lastCompletedUtc = utcDate;
      }
    } else {
      save.daily.streak = 1;
      save.daily.lastCompletedUtc = utcDate;
    }
  }

  return writeSaveData(save, storage);
}

export function recordEndlessFloorClear(
  clearedFloor: number,
  runScore: number,
  storage?: StorageLike,
): SaveState {
  const save = loadSaveData(storage);
  if (!Number.isFinite(clearedFloor)) {
    return save;
  }
  const cleanFloor = Math.trunc(clearedFloor);
  if (cleanFloor < 1) {
    return save;
  }

  const cleanScore = Math.max(0, Math.trunc(Number.isFinite(runScore) ? runScore : 0));
  const prevBestFloor = save.endless.bestFloor;
  const prevScore = save.endless.bestScoreAtBestFloor;

  save.endless.totalCleared += 1;
  if (cleanFloor > prevBestFloor) {
    save.endless.bestFloor = cleanFloor;
    save.endless.bestScoreAtBestFloor = cleanScore;
  } else if (cleanFloor === prevBestFloor && (prevScore === null || cleanScore < prevScore)) {
    save.endless.bestScoreAtBestFloor = cleanScore;
  }

  return writeSaveData(save, storage);
}

export function markTutorialCompleted(storage?: StorageLike): SaveState {
  const save = loadSaveData(storage);
  save.tutorialCompleted = true;
  return writeSaveData(save, storage);
}

export function resetSaveData(storage?: StorageLike): SaveState {
  return writeSaveData(cloneDefaultSaveData(), storage);
}
