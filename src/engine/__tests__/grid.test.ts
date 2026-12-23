import { describe, expect, it } from 'vitest';
import {
  parseSectorGrid,
  inBounds,
  isWalkable,
  bfsNextStep,
  rememberedBfsNextStep,
  acousticBfsDistance,
  hasCardinalLos,
  hasLineOfSight,
} from '../grid';

const SAMPLE = [
  '#####',
  '#S.m#',
  '#.#g#',
  '#..E#',
  '#####',
];

describe('grid primitives', () => {
  it('parses walls, surfaces, spawn, and exit', () => {
    const parsed = parseSectorGrid(SAMPLE);
    expect(parsed.width).toBe(5);
    expect(parsed.height).toBe(5);
    expect(parsed.spawn).toEqual([1, 1]);
    expect(parsed.exit).toEqual([3, 3]);
    expect(parsed.tiles[1][1].surface).toBe('stone');
    expect(parsed.tiles[1][3].surface).toBe('moss');
    expect(parsed.tiles[2][3].surface).toBe('glass');
    expect(parsed.tiles[2][2].wall).toBe(true);
    expect(parsed.tiles[3][3].exit).toBe(true);
    expect(parsed.tiles[1][3].chalkMemory).toBe(false);
    expect(parsed.tiles[1][3].revealAlpha).toBe(0);
  });

  it('rememberedBfsNextStep refuses unrevealed tiles to prevent darkness wall leaks', () => {
    const parsed = parseSectorGrid(SAMPLE);
    // Mark only (1,1) and (2,1) remembered; (2,2) wall is unknown -> must not route around it blindly
    parsed.tiles[1][1].chalkMemory = true;
    parsed.tiles[1][2].chalkMemory = true;
    expect(rememberedBfsNextStep(parsed.tiles, [1, 1], [3, 3])).toBeNull();
    // Once full path is remembered, routes cleanly
    for (const row of parsed.tiles) for (const t of row) t.chalkMemory = true;
    expect(rememberedBfsNextStep(parsed.tiles, [1, 1], [3, 3])).toEqual([2, 1]);
  });

  it('acousticBfsDistance measures walkable corner distance and blocks through solid walls', () => {
    const parsed = parseSectorGrid(SAMPLE);
    expect(acousticBfsDistance(parsed.tiles, [1, 1], [1, 3], 2)).toBe(2);
    expect(acousticBfsDistance(parsed.tiles, [1, 1], [3, 1], 1.5)).toBeNull();
    expect(hasCardinalLos(parsed.tiles, [1, 1], [1, 3])).toBe(true);
    expect(hasCardinalLos(parsed.tiles, [1, 1], [3, 3])).toBe(false);
  });

  it('checks bounds, walkability, full BFS, and 2D Bresenham line of sight', () => {
    const parsed = parseSectorGrid(SAMPLE);
    expect(inBounds(parsed, 0, 0)).toBe(true);
    expect(inBounds(parsed, 4, 4)).toBe(true);
    expect(inBounds(parsed, -1, 0)).toBe(false);
    expect(inBounds(parsed, 5, 2)).toBe(false);

    expect(isWalkable(parsed, 1, 1)).toBe(true);
    expect(isWalkable(parsed, 2, 2)).toBe(false);
    expect(isWalkable(parsed, -1, -1)).toBe(false);

    expect(bfsNextStep(parsed.tiles, [1, 1], [3, 3])).toEqual([2, 1]);
    expect(bfsNextStep(parsed.tiles, [1, 1], [1, 1])).toBeNull();
    expect(bfsNextStep(parsed.tiles, [1, 1], [2, 2])).toBeNull();

    // Wall at (2,2) occludes diagonal LOS from (1,1) to (3,3)
    expect(hasLineOfSight(parsed.tiles, [1, 1], [3, 3])).toBe(false);
    // Unobstructed cardinal LOS and LOS to a wall face itself
    expect(hasLineOfSight(parsed.tiles, [1, 1], [3, 1])).toBe(true);
    expect(hasLineOfSight(parsed.tiles, [1, 1], [2, 2])).toBe(true);
    // Cardinal LOS blocked by wall at (2,2)
    expect(hasLineOfSight(parsed.tiles, [1, 2], [3, 2])).toBe(false);
  });
});
