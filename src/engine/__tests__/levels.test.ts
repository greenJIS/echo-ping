import { describe, expect, it } from 'vitest';
import { bfsNextStep, isWalkable, parseSectorGrid } from '../grid';
import {
  CAMPAIGN_CHAPTERS,
  CAMPAIGN_SECTORS,
  HANDCRAFTED_SECTORS,
  SECTORS_PER_CHAPTER,
  TOTAL_CAMPAIGN_CHAPTERS,
  TOTAL_CAMPAIGN_SECTORS,
  TUTORIAL_SECTOR,
  getCampaignSector,
  getCampaignSectorByIndex,
  getChapterForSector,
  getChapterSectors,
  toRoman,
} from '../levels';
import { createGameState, evaluateStars, scoreSector, stepTurn } from '../turn';
import type { Coord, GameState, SectorDef, TurnAction } from '../types';

const CARDINAL_DIRS: readonly Coord[] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

function bfsPathLength(grid: string[]): number | null {
  const parsed = parseSectorGrid(grid);
  let cur: Coord = parsed.spawn;
  let steps = 0;
  const maxSteps = parsed.width * parsed.height;

  while (cur[0] !== parsed.exit[0] || cur[1] !== parsed.exit[1]) {
    const next = bfsNextStep(parsed.tiles, cur, parsed.exit);
    if (!next || steps > maxSteps) {
      return null;
    }
    cur = next;
    steps += 1;
  }

  return steps;
}

function countSurfaces(grid: string[]): Record<'stone' | 'moss' | 'glass', number> {
  const counts = { stone: 0, moss: 0, glass: 0 };
  for (const row of grid) {
    for (const ch of row) {
      if (ch === '.') counts.stone += 1;
      else if (ch === 'm') counts.moss += 1;
      else if (ch === 'g') counts.glass += 1;
    }
  }
  return counts;
}

function stateKey(state: GameState): string {
  const hunters = state.hunters
    .map(
      (h) =>
        `${h.pos[0]},${h.pos[1]},${h.state},${h.patrolIndex},${h.alertTurns},${
          h.target ? `${h.target[0]}:${h.target[1]}` : '-'
        }`,
    )
    .join('|');
  return `${state.player[0]},${state.player[1]};${state.chimes};${hunters}`;
}

class MinHeap<T> {
  private items: Array<{ priority: number; value: T }> = [];

  get size(): number {
    return this.items.length;
  }

  push(priority: number, value: T): void {
    const items = this.items;
    items.push({ priority, value });
    let idx = items.length - 1;

    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      if (items[parent].priority <= items[idx].priority) {
        break;
      }
      const tmp = items[parent];
      items[parent] = items[idx];
      items[idx] = tmp;
      idx = parent;
    }
  }

  pop(): T | undefined {
    const items = this.items;
    if (items.length === 0) {
      return undefined;
    }
    const top = items[0].value;
    const last = items.pop()!;
    if (items.length > 0) {
      items[0] = last;
      let idx = 0;
      const len = items.length;
      while (true) {
        const left = idx * 2 + 1;
        const right = left + 1;
        let smallest = idx;
        if (left < len && items[left].priority < items[smallest].priority) {
          smallest = left;
        }
        if (right < len && items[right].priority < items[smallest].priority) {
          smallest = right;
        }
        if (smallest === idx) {
          break;
        }
        const tmp = items[idx];
        items[idx] = items[smallest];
        items[smallest] = tmp;
        idx = smallest;
      }
    }
    return top;
  }
}

function computeExitDistanceMap(grid: string[]): { width: number; dist: Int32Array } {
  const parsed = parseSectorGrid(grid);
  const { width, height, tiles, exit } = parsed;
  const dist = new Int32Array(width * height).fill(-1);
  const key = (x: number, y: number): number => y * width + x;

  dist[key(exit[0], exit[1])] = 0;
  const queue: Coord[] = [exit];
  let head = 0;

  while (head < queue.length) {
    const [cx, cy] = queue[head++];
    const nextDist = dist[key(cx, cy)] + 1;
    for (const [dx, dy] of CARDINAL_DIRS) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || nx >= width || ny < 0 || ny >= height || tiles[ny][nx].wall) {
        continue;
      }
      const nKey = key(nx, ny);
      if (dist[nKey] !== -1) {
        continue;
      }
      dist[nKey] = nextDist;
      queue.push([nx, ny]);
    }
  }

  return { width, dist };
}

/**
 * Bounded best-first search using real `stepTurn` calls to verify a sector
 * is genuinely winnable at 3-star par without cheating engine rules.
 */
function findWinningScoreWithinPar(
  sector: SectorDef,
  options: { maxExpansions?: number; allowChimes?: boolean; maxScore?: number } = {},
): number | null {
  const maxExpansions = options.maxExpansions ?? 25000;
  const allowChimes = options.allowChimes ?? true;
  const maxScore = options.maxScore ?? sector.par3;

  const initial = createGameState(sector);
  const { width, dist } = computeExitDistanceMap(sector.grid);
  const bestScoreByKey = new Map<string, number>();
  bestScoreByKey.set(stateKey(initial), 0);

  const heuristic = (s: GameState): number => {
    const d = dist[s.player[1] * width + s.player[0]];
    return d >= 0 ? d : Math.abs(s.player[0] - s.exit[0]) + Math.abs(s.player[1] - s.exit[1]);
  };

  const queue = new MinHeap<GameState>();
  queue.push(heuristic(initial), initial);
  let expansions = 0;

  while (queue.size > 0 && expansions < maxExpansions) {
    const current = queue.pop()!;
    expansions += 1;

    const actions: TurnAction[] = [
      ...CARDINAL_DIRS.map((dir): TurnAction => ({ type: 'step', dir })),
      { type: 'wait' },
    ];

    if (allowChimes && current.chimes > 0) {
      for (const dir of CARDINAL_DIRS) {
        actions.push({ type: 'chime', dir, distance: 4 });
      }
    }

    for (const action of actions) {
      const res = stepTurn(current, action);
      if (!res.consumedTurn || res.outcome === 'lost') {
        continue;
      }
      if (
        action.type === 'chime' &&
        (res.heardHunters.length === 0 ||
          (res.chimeResult &&
            res.chimeResult.landing[0] === current.player[0] &&
            res.chimeResult.landing[1] === current.player[1]))
      ) {
        continue;
      }

      const nextScore = scoreSector(res.state.steps, res.state.pings);
      if (res.outcome === 'won') {
        if (nextScore <= maxScore) {
          return nextScore;
        }
        continue;
      }

      if (nextScore + heuristic(res.state) > maxScore) {
        continue;
      }

      const key = stateKey(res.state);
      const prevBest = bestScoreByKey.get(key);
      if (prevBest !== undefined && prevBest <= nextScore) {
        continue;
      }
      bestScoreByKey.set(key, nextScore);

      queue.push(nextScore + heuristic(res.state) + res.state.turn * 0.01, res.state);
    }
  }

  return null;
}

describe('Campaign & Tutorial Sectors', () => {
  const all400CampaignSectors: SectorDef[] = Array.from(
    { length: TOTAL_CAMPAIGN_SECTORS },
    (_, i) => getCampaignSectorByIndex(i + 1)!,
  );
  const allSectors: SectorDef[] = [TUTORIAL_SECTOR, ...all400CampaignSectors];
  const sampledProceduralSectors: SectorDef[] = [21, 45, 120, 250, 400].map(
    (idx) => getCampaignSectorByIndex(idx)!,
  );
  const parVerifiedSectors: SectorDef[] = [
    TUTORIAL_SECTOR,
    ...HANDCRAFTED_SECTORS,
    ...sampledProceduralSectors,
  ];

  it('exports chapter metadata for 20 chapters (I..XX) and 400 continuous campaign sectors', () => {
    expect(TOTAL_CAMPAIGN_CHAPTERS).toBe(20);
    expect(SECTORS_PER_CHAPTER).toBe(20);
    expect(TOTAL_CAMPAIGN_SECTORS).toBe(400);
    expect(CAMPAIGN_CHAPTERS).toHaveLength(20);

    const expectedRomans = [
      'I',
      'II',
      'III',
      'IV',
      'V',
      'VI',
      'VII',
      'VIII',
      'IX',
      'X',
      'XI',
      'XII',
      'XIII',
      'XIV',
      'XV',
      'XVI',
      'XVII',
      'XVIII',
      'XIX',
      'XX',
    ];
    expect(CAMPAIGN_CHAPTERS.map((c) => c.roman)).toEqual(expectedRomans);
    expect(toRoman(4)).toBe('IV');
    expect(toRoman(9)).toBe('IX');
    expect(toRoman(14)).toBe('XIV');
    expect(toRoman(19)).toBe('XIX');
    expect(toRoman(42)).toBe('XLII');

    CAMPAIGN_CHAPTERS.forEach((chapter, idx) => {
      const chNum = idx + 1;
      expect(chapter.index).toBe(chNum);
      expect(chapter.roman).toBe(expectedRomans[idx]);
      expect(chapter.title.length).toBeGreaterThan(0);
      expect(chapter.startSector).toBe((chNum - 1) * 20 + 1);
      expect(chapter.endSector).toBe(chNum * 20);
      expect(chapter.count).toBe(20);
      expect(getChapterForSector(chapter.startSector)).toBe(chapter);
      expect(getChapterForSector(chapter.endSector)).toBe(chapter);
    });
  });

  it('keeps continuous sector indices 21..40 in Chapter II (never resetting to 1) and caches generated sectors', () => {
    const ch2 = getChapterSectors(2);
    expect(ch2).toHaveLength(20);
    expect(ch2.map((s) => s.index)).toEqual(Array.from({ length: 20 }, (_, i) => 21 + i));
    expect(ch2.map((s) => s.id)).toEqual(Array.from({ length: 20 }, (_, i) => `sector-${21 + i}`));

    expect(getCampaignSectorByIndex(21)).toBe(ch2[0]);
    expect(getCampaignSector('sector-21')).toBe(ch2[0]);
    expect(getCampaignSector('sector-400')).toBe(getCampaignSectorByIndex(400));
    expect(getCampaignSectorByIndex(0)).toBeUndefined();
    expect(getCampaignSectorByIndex(20.5)).toBeUndefined();
    expect(getCampaignSectorByIndex(401)).toBeUndefined();
    expect(getCampaignSector('sector-0')).toBeUndefined();
    expect(getCampaignSector('sector-021')).toBeUndefined();
    expect(getCampaignSector('sector-401')).toBeUndefined();
    expect(getCampaignSector('sector-1')).toBeUndefined();
    expect(getChapterSectors(0)).toEqual([]);
    expect(getChapterSectors(21)).toEqual([]);
  });

  it('aligns procedural badges with hunter tiers and spreads difficulty smoothly across Chapters II..XX', () => {
    for (let idx = 21; idx <= TOTAL_CAMPAIGN_SECTORS; idx++) {
      const sector = getCampaignSectorByIndex(idx)!;
      const posInChapter = ((idx - 1) % SECTORS_PER_CHAPTER) + 1;
      if (sector.hunters.length < 2) {
        expect(sector.badge).not.toBe('HUNTERS');
        expect(sector.badge).not.toBe('GAUNTLET');
      }
      if (sector.badge === 'GAUNTLET') {
        expect(
          sector.hunters.length >= 3 || (posInChapter === SECTORS_PER_CHAPTER && sector.hunters.length >= 2),
        ).toBe(true);
      }
    }

    const avgHunters = (chapterIdx: number): number => {
      const sectors = getChapterSectors(chapterIdx);
      return sectors.reduce((sum, s) => sum + s.hunters.length, 0) / sectors.length;
    };

    expect(avgHunters(2)).toBeLessThan(avgHunters(10));
    expect(avgHunters(10)).toBeLessThan(avgHunters(20));
    expect(avgHunters(14)).toBeLessThan(avgHunters(20));
    expect(getChapterSectors(20).some((s) => s.hunters.length === 3)).toBe(true);
  });

  it('exports TUTORIAL_SECTOR and 20 HANDCRAFTED_SECTORS with continuous lookup across all 400 sectors', () => {
    expect(TUTORIAL_SECTOR).toBeDefined();
    expect(TUTORIAL_SECTOR.id).toBe('tutorial');
    expect(TUTORIAL_SECTOR.index).toBe(0);

    expect(HANDCRAFTED_SECTORS).toHaveLength(20);
    expect(CAMPAIGN_SECTORS).toHaveLength(20);
    const ids = new Set<string>();
    all400CampaignSectors.forEach((sector, idx) => {
      const globalIndex = idx + 1;
      const expectedId = `sector-${globalIndex < 10 ? `0${globalIndex}` : String(globalIndex)}`;
      expect(sector.id).toBe(expectedId);
      expect(sector.index).toBe(globalIndex);
      expect(sector.name.length).toBeGreaterThan(0);
      expect(sector.badge.length).toBeGreaterThan(0);
      expect(ids.has(sector.id)).toBe(false);
      ids.add(sector.id);
      expect(getCampaignSector(sector.id)).toBe(sector);
    });
    expect(getCampaignSector('non-existent-sector')).toBeUndefined();
  });

  it('validates rectangular dimensions (11x9..15x11), # border, and single S and E in every sector', () => {
    for (const sector of allSectors) {
      const height = sector.grid.length;
      const width = sector.grid[0]?.length ?? 0;

      expect(width).toBeGreaterThanOrEqual(11);
      expect(width).toBeLessThanOrEqual(15);
      expect(height).toBeGreaterThanOrEqual(9);
      expect(height).toBeLessThanOrEqual(11);

      let spawnCount = 0;
      let exitCount = 0;

      for (let y = 0; y < height; y++) {
        const row = sector.grid[y];
        expect(row.length).toBe(width);

        for (let x = 0; x < width; x++) {
          const ch = row[x];
          if (y === 0 || y === height - 1 || x === 0 || x === width - 1) {
            expect(ch).toBe('#');
          }
          if (ch === 'S') spawnCount += 1;
          if (ch === 'E') exitCount += 1;
        }
      }

      expect(spawnCount).toBe(1);
      expect(exitCount).toBe(1);
    }
  });

  it('ensures every sector has valid BFS Spawn->Exit path, walkable mutually-reachable hunter patrols, and safe spawn distance (> 3)', () => {
    for (const sector of allSectors) {
      const parsed = parseSectorGrid(sector.grid);
      const shortest = bfsPathLength(sector.grid);
      expect(shortest).not.toBeNull();
      expect(shortest!).toBeGreaterThan(0);

      expect(sector.hunters.length).toBeGreaterThanOrEqual(1);

      for (const hunter of sector.hunters) {
        expect(hunter.patrolPath.length).toBeGreaterThanOrEqual(2);

        const [sx, sy] = parsed.spawn;
        const [hx, hy] = hunter.patrolPath[0];
        const manhattan = Math.abs(hx - sx) + Math.abs(hy - sy);
        expect(manhattan).toBeGreaterThan(3);

        for (let i = 0; i < hunter.patrolPath.length; i++) {
          const a = hunter.patrolPath[i];
          const b = hunter.patrolPath[(i + 1) % hunter.patrolPath.length];
          expect(
            isWalkable(parsed.tiles, a[0], a[1]),
            `${sector.id} hunter waypoint [${a[0]},${a[1]}] walkable`,
          ).toBe(true);
          expect(a, `${sector.id} hunter waypoint off Exit`).not.toEqual(parsed.exit);
          expect(
            isWalkable(parsed.tiles, b[0], b[1]),
            `${sector.id} hunter waypoint [${b[0]},${b[1]}] walkable`,
          ).toBe(true);

          if (a[0] !== b[0] || a[1] !== b[1]) {
            expect(bfsNextStep(parsed.tiles, a, b)).not.toBeNull();
          }
        }
      }
    }
  });

  it('enforces par3 < par2 and curriculum surface/chime progression', () => {
    for (const sector of allSectors) {
      expect(sector.par3).toBeGreaterThan(0);
      expect(sector.par3).toBeLessThan(sector.par2);
    }

    // Sector 1: Stone focus
    expect(CAMPAIGN_SECTORS[0].name).toBe('First Echo');

    // Sector 2: introduces moss
    expect(CAMPAIGN_SECTORS[1].name).toBe('Soft Step');
    expect(countSurfaces(CAMPAIGN_SECTORS[1].grid).moss).toBeGreaterThan(0);

    // Sector 3: introduces glass
    expect(CAMPAIGN_SECTORS[2].name).toBe('Thin Ice');
    expect(countSurfaces(CAMPAIGN_SECTORS[2].grid).glass).toBeGreaterThan(0);

    // Sector 4+: chimes >= 1
    expect(CAMPAIGN_SECTORS[3].name).toBe('Ricochet');
    for (let i = 3; i < CAMPAIGN_SECTORS.length; i++) {
      expect(CAMPAIGN_SECTORS[i].chimes).toBeGreaterThanOrEqual(1);
    }

    // Sector 6+: multi-hunter
    expect(CAMPAIGN_SECTORS[5].hunters.length).toBeGreaterThanOrEqual(2);

    // Sector 8: dual chimes
    expect(CAMPAIGN_SECTORS[7].chimes).toBeGreaterThanOrEqual(2);

    // Sector 9: 15x11 Blind Vault
    expect(CAMPAIGN_SECTORS[8].grid[0].length).toBe(15);
    expect(CAMPAIGN_SECTORS[8].grid.length).toBe(11);

    // Sector 10: The Listening Heart (moss, glass, 3 hunters)
    const s10Surfaces = countSurfaces(CAMPAIGN_SECTORS[9].grid);
    expect(CAMPAIGN_SECTORS[9].name).toBe('The Listening Heart');
    expect(s10Surfaces.moss).toBeGreaterThan(0);
    expect(s10Surfaces.glass).toBeGreaterThan(0);
    expect(CAMPAIGN_SECTORS[9].hunters.length).toBeGreaterThanOrEqual(3);
  });

  it('plays TUTORIAL_SECTOR from Spawn along moss bypass and wall-bounce chime to pull the hunter off the exit lane and reach E', () => {
    const parsed = parseSectorGrid(TUTORIAL_SECTOR.grid);
    expect(TUTORIAL_SECTOR.chimes).toBeGreaterThanOrEqual(2);

    const [sx, sy] = parsed.spawn;
    const adjacentStone = CARDINAL_DIRS.some(([dx, dy]) => {
      const nx = sx + dx;
      const ny = sy + dy;
      return isWalkable(parsed.tiles, nx, ny) && parsed.tiles[ny][nx].surface === 'stone';
    });
    expect(adjacentStone).toBe(true);

    // Play from Spawn along the moss bypass: (1,1) -> (3,1) -> (3,4) -> (6,4)
    const approachToMoss: Coord[] = [
      [1, 0],
      [1, 0],
      [0, 1],
      [0, 1],
      [0, 1],
      [1, 0],
      [1, 0],
      [1, 0],
    ];

    let state = createGameState(TUTORIAL_SECTOR);
    for (const dir of approachToMoss) {
      const res = stepTurn(state, { type: 'step', dir });
      expect(res.consumedTurn).toBe(true);
      expect(res.outcome).toBe('playing');
      expect(res.state.alertStatus).toBe('quiet');
      state = res.state;
    }

    // At (6,4) on moss, the hunter was at (7,5) within <= 1.5 unobstructed range.
    // Verify that if (6,4) were stone instead of moss, stepping onto it alerts the hunter.
    const stoneVariant: SectorDef = {
      ...TUTORIAL_SECTOR,
      grid: TUTORIAL_SECTOR.grid.map((row, y) =>
        y === 4 ? `${row.slice(0, 6)}.${row.slice(7)}` : row,
      ),
    };
    let stoneState = createGameState(stoneVariant);
    let stoneHeard: number[] = [];
    for (const dir of approachToMoss) {
      const res = stepTurn(stoneState, { type: 'step', dir });
      stoneHeard = res.heardHunters;
      stoneState = res.state;
    }
    expect(stoneHeard).toEqual([0]);
    expect(stoneState.alertStatus).not.toBe('quiet');

    // Step up to (6,2) and bounce a chime off the East wall (10,2) -> landing at (9,2) != player
    for (const dir of [
      [0, -1],
      [0, -1],
    ] as Coord[]) {
      const stepUp = stepTurn(state, { type: 'step', dir });
      expect(stepUp.outcome).toBe('playing');
      state = stepUp.state;
    }

    const chimeRes = stepTurn(state, { type: 'chime', dir: [1, 0], distance: 4 });
    expect(chimeRes.chimeResult?.bounced).toBe(true);
    expect(chimeRes.chimeResult?.landing).not.toEqual(state.player);
    expect(chimeRes.heardHunters).toEqual([0]);
    expect(chimeRes.state.alertStatus).toBe('investigating');
    state = chimeRes.state;

    // Wait 1 turn at (6,2) so the lured hunter clears the corner into (8,5)
    const waitRes = stepTurn(state, { type: 'wait' });
    expect(waitRes.outcome).toBe('playing');
    expect(waitRes.state.alertStatus).toBe('investigating');
    state = waitRes.state;

    // Slip through the cleared exit lane (6,2)->(6,5)->(7,5)->(7,6)->(7,7)->(8,7)->(9,7)=E
    const escapeDirs: Coord[] = [
      [0, 1],
      [0, 1],
      [0, 1],
      [1, 0],
      [0, 1],
      [0, 1],
      [1, 0],
      [1, 0],
    ];
    for (const dir of escapeDirs) {
      const res = stepTurn(state, { type: 'step', dir });
      expect(res.outcome).not.toBe('lost');
      state = res.state;
    }
    expect(state.status).toBe('won');
    expect(state.player).toEqual(parsed.exit);
  });

  it('verifies curriculum authenticity for sectors 02, 04, 07, 08, and keeps sector-10 H2 off Exit', () => {
    // Sector 02 (Soft Step): stepping on moss along direct route stays quiet, while stone at (3,3)..(6,3) alerts
    const s2 = getCampaignSector('sector-02')!;
    const s2Direct: Coord[] = [
      [1, 0],
      [1, 0],
      [0, 1],
      [0, 1],
      [1, 0],
      [1, 0],
      [1, 0],
    ];
    let s2Moss = createGameState(s2);
    for (const dir of s2Direct) {
      const res = stepTurn(s2Moss, { type: 'step', dir });
      expect(res.state.alertStatus).toBe('quiet');
      s2Moss = res.state;
    }
    const s2NoMoss: SectorDef = {
      ...s2,
      grid: s2.grid.map((row) => row.replace(/m/g, '.')),
    };
    let s2Stone = createGameState(s2NoMoss);
    let stoneAlerted = false;
    for (const dir of s2Direct) {
      const res = stepTurn(s2Stone, { type: 'step', dir });
      if (res.state.alertStatus !== 'quiet') {
        stoneAlerted = true;
      }
      s2Stone = res.state;
    }
    expect(stoneAlerted).toBe(true);

    // Sector 04 (Ricochet): quietNoChime cannot win within par3; wall-bounce chime clears exit chokepoint
    const s4 = getCampaignSector('sector-04')!;
    expect(findWinningScoreWithinPar(s4, { allowChimes: false })).toBeNull();
    expect(findWinningScoreWithinPar(s4, { allowChimes: true })).not.toBeNull();

    // Sector 07 (Glass Gallery): glass shortcut is strictly shorter than safe moss detour
    const s7 = getCampaignSector('sector-07')!;
    const s7NoGlass = {
      ...s7,
      grid: s7.grid.map((row) => row.replace(/g/g, '#')),
    };
    const s7NoMoss = {
      ...s7,
      grid: s7.grid.map((row) => row.replace(/m/g, '#')),
    };
    const glassDist = bfsPathLength(s7NoMoss.grid)!;
    const mossDist = bfsPathLength(s7NoGlass.grid)!;
    expect(glassDist).toBeLessThan(mossDist);
    expect(mossDist).toBeGreaterThan(s7.par3);

    // Sector 08 (Crossfire): chimes >= 2 meaningfully beat par3 (0 or 1 chime fails par3)
    const s8 = getCampaignSector('sector-08')!;
    expect(findWinningScoreWithinPar(s8, { allowChimes: false })).toBeNull();
    expect(findWinningScoreWithinPar({ ...s8, chimes: 1 })).toBeNull();
    expect(findWinningScoreWithinPar(s8, { allowChimes: true })).not.toBeNull();

    // Sector 10: H2 patrol stays off Exit (13,9)
    const s10 = getCampaignSector('sector-10')!;
    const s10Parsed = parseSectorGrid(s10.grid);
    let s10State = createGameState(s10);
    for (let t = 0; t < 16; t++) {
      const res = stepTurn(s10State, { type: 'wait' });
      s10State = res.state;
      for (const h of s10State.hunters) {
        expect(h.pos).not.toEqual(s10Parsed.exit);
      }
    }
  });

  it('enforces zero unreachable walkable tiles and keeps hunter patrols off Exit in sectors 11..20', () => {
    const expectedExpansion: Array<{
      id: string;
      name: string;
      badge: string;
      hunters: number;
      chimes: number;
    }> = [
      { id: 'sector-11', name: 'Hollow Vault', badge: 'MOSS', hunters: 2, chimes: 2 },
      { id: 'sector-12', name: 'Shard Alley', badge: 'GLASS', hunters: 2, chimes: 2 },
      { id: 'sector-13', name: 'Echo Chamber', badge: 'ERASE', hunters: 2, chimes: 2 },
      { id: 'sector-14', name: 'Twin Bridges', badge: 'MOSS', hunters: 2, chimes: 2 },
      { id: 'sector-15', name: 'Decoy Relay', badge: 'CHIME', hunters: 2, chimes: 3 },
      { id: 'sector-16', name: 'Crystal Maze', badge: 'GLASS', hunters: 3, chimes: 2 },
      { id: 'sector-17', name: 'Silent Choir', badge: 'HUNTERS', hunters: 3, chimes: 2 },
      { id: 'sector-18', name: 'Shattered Hall', badge: 'GLASS', hunters: 3, chimes: 3 },
      { id: 'sector-19', name: 'Blind Labyrinth', badge: 'ERASE', hunters: 3, chimes: 3 },
      { id: 'sector-20', name: 'Abyssal Core', badge: 'GAUNTLET', hunters: 3, chimes: 3 },
    ];

    for (const spec of expectedExpansion) {
      const sector = getCampaignSector(spec.id)!;
      expect(sector).toBeDefined();
      expect(sector.name).toBe(spec.name);
      expect(sector.badge).toBe(spec.badge);
      expect(sector.hunters).toHaveLength(spec.hunters);
      expect(sector.chimes).toBe(spec.chimes);

      const width = sector.grid[0].length;
      const height = sector.grid.length;
      expect(width).toBeGreaterThanOrEqual(13);
      expect(width).toBeLessThanOrEqual(15);
      expect(height).toBeGreaterThanOrEqual(9);
      expect(height).toBeLessThanOrEqual(11);

      const surfaces = countSurfaces(sector.grid);
      expect(surfaces.moss).toBeGreaterThan(0);
      expect(surfaces.glass).toBeGreaterThan(0);

      const parsed = parseSectorGrid(sector.grid);
      const visited = new Uint8Array(width * height);
      const queue: Coord[] = [parsed.spawn];
      visited[parsed.spawn[1] * width + parsed.spawn[0]] = 1;
      let head = 0;
      while (head < queue.length) {
        const [cx, cy] = queue[head++];
        for (const [dx, dy] of CARDINAL_DIRS) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || nx >= width || ny < 0 || ny >= height || parsed.tiles[ny][nx].wall) {
            continue;
          }
          const key = ny * width + nx;
          if (visited[key]) continue;
          visited[key] = 1;
          queue.push([nx, ny]);
        }
      }

      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          if (!parsed.tiles[y][x].wall) {
            expect(visited[y * width + x], `${sector.id} tile [${x},${y}] reachable`).toBe(1);
          }
        }
      }

      for (const hunter of sector.hunters) {
        const [sx, sy] = parsed.spawn;
        for (const wp of hunter.patrolPath) {
          expect(wp, `${sector.id} waypoint off Exit`).not.toEqual(parsed.exit);
          expect(
            Math.abs(wp[0] - sx) + Math.abs(wp[1] - sy),
            `${sector.id} waypoint [${wp[0]},${wp[1]}] Manhattan >= 4 from Spawn`,
          ).toBeGreaterThanOrEqual(4);
        }

        for (let i = 0; i < hunter.patrolPath.length; i++) {
          let cur: Coord = hunter.patrolPath[i];
          const dst: Coord = hunter.patrolPath[(i + 1) % hunter.patrolPath.length];
          let steps = 0;
          const maxSteps = width * height;
          while ((cur[0] !== dst[0] || cur[1] !== dst[1]) && steps < maxSteps) {
            expect(cur, `${sector.id} hunter ${hunter.patrolPath[i]}->${dst} off Exit`).not.toEqual(
              parsed.exit,
            );
            const next = bfsNextStep(parsed.tiles, cur, dst);
            expect(next).not.toBeNull();
            cur = next!;
            steps += 1;
          }
          expect(cur).toEqual(dst);
        }
      }
    }
  });

  it.each(parVerifiedSectors)(
    'calibrates par3 for $id ($name) so it is genuinely 3-star achievable via stepTurn',
    (sector) => {
      const winningScore = findWinningScoreWithinPar(sector);
      expect(
        winningScore,
        `${sector.id} should be winnable within par3=${sector.par3}`,
      ).not.toBeNull();
      expect(evaluateStars(winningScore!, sector.par3, sector.par2)).toBe(3);
    },
  );
});
