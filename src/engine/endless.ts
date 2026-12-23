import {
  generateProceduralSector,
  hashUtcDate,
  type ProceduralTierConfig,
} from './daily';
import type { SectorDef } from './types';

const ENDLESS_FLOOR_NAMES: readonly string[] = [
  'Echo Hollow',
  'Whispering Seam',
  'Shatter Drift',
  'Twin Vigil',
  'Deep Resonance',
  'Velvet Vault',
  'Crystal Vein',
  'Silent Crossing',
  'Chalk Spire',
  'Listening Rift',
  'Basalt Gallery',
  'Resonant Well',
];

function clampFloor(floor: number): number {
  return Number.isFinite(floor) ? Math.max(1, Math.floor(floor)) : 1;
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

export function createEndlessRunSeed(): number {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return buf[0] >>> 0;
  }
  return (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
}

export function getEndlessTier(floor: number): ProceduralTierConfig {
  const f = clampFloor(floor);

  if (f <= 2) {
    return {
      width: 11,
      height: 9,
      hunters: 1,
      chimes: 1,
      badge: 'STONE',
      mossRatio: 0.12,
      glassRatio: 0.08,
    };
  }

  if (f <= 4) {
    return {
      width: 12,
      height: 9,
      hunters: 2,
      chimes: 2,
      badge: 'MOSS',
      mossRatio: 0.16,
      glassRatio: 0.10,
    };
  }

  if (f <= 7) {
    return {
      width: 13,
      height: 10,
      hunters: 2,
      chimes: 2,
      badge: 'GLASS',
      mossRatio: 0.14,
      glassRatio: 0.14,
    };
  }

  if (f <= 9) {
    return {
      width: 14,
      height: 10,
      hunters: 2,
      chimes: 2,
      badge: 'HUNTERS',
      mossRatio: 0.15,
      glassRatio: 0.15,
    };
  }

  if (f === 10) {
    return {
      width: 14,
      height: 10,
      hunters: 3,
      chimes: 2,
      badge: 'HUNTERS',
      mossRatio: 0.16,
      glassRatio: 0.15,
    };
  }

  if (f <= 14) {
    return {
      width: 15,
      height: 11,
      hunters: 3,
      chimes: 3,
      badge: 'GAUNTLET',
      mossRatio: 0.17,
      glassRatio: 0.15,
    };
  }

  return {
    width: 15,
    height: 11,
    hunters: 3,
    chimes: f % 2 === 1 ? 3 : 2,
    badge: 'GAUNTLET',
    mossRatio: 0.16,
    glassRatio: 0.16,
  };
}

function mixEndlessSeed(runSeed: number, floor: number): number {
  const uSeed = runSeed >>> 0;
  const tagHash = hashUtcDate(`endless:${uSeed}:${floor}`);
  return (uSeed ^ Math.imul(floor, 0x9e3779b9) ^ tagHash) >>> 0;
}

export function generateEndlessSector(runSeed: number, floor: number): SectorDef {
  const safeFloor = clampFloor(floor);
  const tier = getEndlessTier(safeFloor);
  const seed = mixEndlessSeed(runSeed, safeFloor);
  const nameIdx = (safeFloor - 1 + (seed & 0xff)) % ENDLESS_FLOOR_NAMES.length;

  return generateProceduralSector(seed, tier, {
    id: `endless-f${safeFloor}`,
    index: safeFloor,
    name: `Floor ${pad2(safeFloor)} · ${ENDLESS_FLOOR_NAMES[nameIdx]}`,
    badge: tier.badge,
    par3Slack: 4 + Math.min(safeFloor, 6),
  });
}
