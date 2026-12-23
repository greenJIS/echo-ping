import { describe, expect, it } from 'vitest';
import {
  generateDailySectors,
  getUtcDateKey,
  hashUtcDate,
  mulberry32,
} from '../daily';
import { bfsNextStep, isWalkable, parseSectorGrid } from '../grid';
import { createGameState, scoreSector, stepTurn } from '../turn';
import type { Coord, GameState, SectorDef, TurnAction } from '../types';

function shortestPathLength(
  grid: string[],
): { length: number; spawn: Coord; exit: Coord } | null {
  const parsed = parseSectorGrid(grid);
  let cur: Coord = parsed.spawn;
  let steps = 0;
  const maxSteps = parsed.width * parsed.height;

  while (cur[0] !== parsed.exit[0] || cur[1] !== parsed.exit[1]) {
    const next = bfsNextStep(parsed.tiles, cur, parsed.exit);
    if (!next || steps >= maxSteps) {
      return null;
    }
    cur = next;
    steps += 1;
  }

  return { length: steps, spawn: parsed.spawn, exit: parsed.exit };
}

function buildConsecutiveDateKeys(startIso: string, count: number): string[] {
  const base = new Date(`${startIso}T00:00:00.000Z`);
  const keys: string[] = [];
  for (let i = 0; i < count; i++) {
    const d = new Date(base.getTime() + i * 86_400_000);
    keys.push(getUtcDateKey(d));
  }
  return keys;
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

function isWinnableWithStepTurn(sector: SectorDef, maxExpansions = 15000): boolean {
  const initial = createGameState(sector);
  const parsed = parseSectorGrid(sector.grid);
  const { width, height, tiles, exit } = parsed;
  const dist = new Int32Array(width * height).fill(-1);
  const idxOf = (x: number, y: number): number => y * width + x;

  dist[idxOf(exit[0], exit[1])] = 0;
  const bfsQueue: Coord[] = [exit];
  let head = 0;
  const dirs: readonly Coord[] = [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
  ];

  while (head < bfsQueue.length) {
    const [cx, cy] = bfsQueue[head++];
    const nd = dist[idxOf(cx, cy)] + 1;
    for (const [dx, dy] of dirs) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || nx >= width || ny < 0 || ny >= height || tiles[ny][nx].wall) continue;
      const k = idxOf(nx, ny);
      if (dist[k] !== -1) continue;
      dist[k] = nd;
      bfsQueue.push([nx, ny]);
    }
  }

  const bestScore = new Map<string, number>();
  bestScore.set(stateKey(initial), 0);

  const heap: Array<{ f: number; state: GameState }> = [
    { f: dist[idxOf(initial.player[0], initial.player[1])], state: initial },
  ];
  const heapPush = (entry: { f: number; state: GameState }): void => {
    heap.push(entry);
    let idx = heap.length - 1;
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      if (heap[parent].f <= heap[idx].f) break;
      const tmp = heap[parent];
      heap[parent] = heap[idx];
      heap[idx] = tmp;
      idx = parent;
    }
  };
  const heapPop = (): GameState => {
    const top = heap[0].state;
    const last = heap.pop()!;
    if (heap.length > 0) {
      heap[0] = last;
      let idx = 0;
      const len = heap.length;
      while (true) {
        const left = idx * 2 + 1;
        const right = left + 1;
        let smallest = idx;
        if (left < len && heap[left].f < heap[smallest].f) smallest = left;
        if (right < len && heap[right].f < heap[smallest].f) smallest = right;
        if (smallest === idx) break;
        const tmp = heap[idx];
        heap[idx] = heap[smallest];
        heap[smallest] = tmp;
        idx = smallest;
      }
    }
    return top;
  };

  let expansions = 0;

  while (heap.length > 0 && expansions < maxExpansions) {
    const current = heapPop();
    expansions += 1;

    const actions: TurnAction[] = [
      ...dirs.map((dir): TurnAction => ({ type: 'step', dir })),
      { type: 'wait' },
    ];
    if (current.chimes > 0) {
      for (const dir of dirs) {
        actions.push({ type: 'chime', dir, distance: 4 });
      }
    }

    for (const action of actions) {
      const res = stepTurn(current, action);
      if (!res.consumedTurn || res.outcome === 'lost') continue;
      if (res.outcome === 'won') return true;
      if (
        action.type === 'chime' &&
        (res.heardHunters.length === 0 ||
          (res.chimeResult &&
            res.chimeResult.landing[0] === current.player[0] &&
            res.chimeResult.landing[1] === current.player[1]))
      ) {
        continue;
      }

      const g = scoreSector(res.state.steps, res.state.pings);
      if (g > sector.par2 + 12) continue;
      const k = stateKey(res.state);
      const prev = bestScore.get(k);
      if (prev !== undefined && prev <= g) continue;
      bestScore.set(k, g);

      const h = dist[idxOf(res.state.player[0], res.state.player[1])];
      heapPush({ f: g + h + res.state.turn * 0.01, state: res.state });
    }
  }

  return false;
}

describe('daily seeded procedural generator', () => {
  it('formats UTC date keys as YYYY-MM-DD', () => {
    expect(getUtcDateKey(new Date('2026-12-22T23:59:59.999Z'))).toBe('2026-12-22');
    expect(getUtcDateKey(new Date('2026-01-05T00:00:00.000Z'))).toBe('2026-01-05');
    expect(getUtcDateKey(new Date('2026-12-22T23:30:00-05:00'))).toBe('2026-12-23');
    expect(getUtcDateKey()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('hashes date keys deterministically with 32-bit FNV-1a', () => {
    const a = hashUtcDate('2026-12-22');
    const b = hashUtcDate('2026-12-22');
    const c = hashUtcDate('2026-12-23');

    expect(hashUtcDate('')).toBe(0x811c9dc5);
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(Number.isInteger(a)).toBe(true);
    expect(a).toBeGreaterThanOrEqual(0);
    expect(a).toBeLessThanOrEqual(0xffffffff);
  });

  it('produces deterministic [0, 1) floats from mulberry32', () => {
    const rngA = mulberry32(hashUtcDate('2026-12-22'));
    const rngB = mulberry32(hashUtcDate('2026-12-22'));
    const rngC = mulberry32(hashUtcDate('2026-12-23'));

    const seqA = Array.from({ length: 12 }, () => rngA());
    const seqB = Array.from({ length: 12 }, () => rngB());
    const seqC = Array.from({ length: 12 }, () => rngC());

    expect(seqA).toEqual(seqB);
    expect(seqA).not.toEqual(seqC);
    for (const value of seqA) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it('generates identical sectors for the same date and distinct sectors for another date', () => {
    const first = generateDailySectors('2026-12-22');
    const second = generateDailySectors('2026-12-22');
    const nextDay = generateDailySectors('2026-12-23');

    expect(first).toEqual(second);
    expect(first).not.toEqual(nextDay);
    expect(first).toHaveLength(5);
    expect(nextDay).toHaveLength(5);
  });

  it('emits 5 valid progressive sectors (11x9 up to 15x11) with safe hunters and valid pars across 30 consecutive dates in < 500ms', () => {
    const dateKeys = buildConsecutiveDateKeys('2026-12-01', 30);

    const startMs = performance.now();
    const generatedDays = dateKeys.map((dateKey) => ({
      dateKey,
      sectors: generateDailySectors(dateKey),
    }));
    const elapsedMs = performance.now() - startMs;

    expect(elapsedMs).toBeLessThan(500);

    for (const { sectors } of generatedDays) {
      expect(sectors).toHaveLength(5);

      let prevWidth = 0;
      let prevHeight = 0;

      for (let i = 0; i < sectors.length; i++) {
        const sector = sectors[i];
        expect(sector.index).toBe(i + 1);
        expect(sector.id.length).toBeGreaterThan(0);
        expect(sector.name.length).toBeGreaterThan(0);
        expect(sector.badge.length).toBeGreaterThan(0);
        expect(sector.chimes).toBeGreaterThanOrEqual(1);
        expect(sector.hunters.length).toBeGreaterThanOrEqual(1);
        expect(sector.hunters.length).toBeLessThanOrEqual(3);

        const parsed = parseSectorGrid(sector.grid);
        expect(parsed.width).toBeGreaterThanOrEqual(prevWidth);
        expect(parsed.height).toBeGreaterThanOrEqual(prevHeight);
        prevWidth = parsed.width;
        prevHeight = parsed.height;

        if (i === 0) {
          expect(parsed.width).toBe(11);
          expect(parsed.height).toBe(9);
        }
        if (i === 4) {
          expect(parsed.width).toBe(15);
          expect(parsed.height).toBe(11);
        }

        const shortest = shortestPathLength(sector.grid);
        expect(shortest).not.toBeNull();
        expect(shortest!.length).toBeGreaterThanOrEqual(4);
        expect(sector.par3).toBeGreaterThanOrEqual(shortest!.length);
        expect(sector.par2).toBeGreaterThan(sector.par3);

        const [sx, sy] = parsed.spawn;
        const [ex, ey] = parsed.exit;
        const cardinalDirs: readonly Coord[] = [
          [0, -1],
          [1, 0],
          [0, 1],
          [-1, 0],
        ];
        const spawnDegree = cardinalDirs.filter(([dx, dy]) =>
          isWalkable(parsed.tiles, sx + dx, sy + dy),
        ).length;
        const exitDegree = cardinalDirs.filter(([dx, dy]) =>
          isWalkable(parsed.tiles, ex + dx, ey + dy),
        ).length;
        expect(spawnDegree).toBeGreaterThanOrEqual(2);
        expect(exitDegree).toBeGreaterThanOrEqual(2);

        const seenWaypoints = new Set<string>();
        for (const hunter of sector.hunters) {
          expect(hunter.patrolPath.length).toBeGreaterThanOrEqual(2);

          for (let w = 0; w < hunter.patrolPath.length; w++) {
            const wp = hunter.patrolPath[w];
            const wpKey = `${wp[0]},${wp[1]}`;
            expect(seenWaypoints.has(wpKey)).toBe(false);
            seenWaypoints.add(wpKey);
            expect(isWalkable(parsed.tiles, wp[0], wp[1])).toBe(true);

            const manhattanFromSpawn = Math.abs(wp[0] - sx) + Math.abs(wp[1] - sy);
            expect(manhattanFromSpawn).toBeGreaterThan(3);

            const nextWp = hunter.patrolPath[(w + 1) % hunter.patrolPath.length];
            if (wp[0] !== nextWp[0] || wp[1] !== nextWp[1]) {
              expect(bfsNextStep(parsed.tiles, wp, nextWp)).not.toBeNull();
            }
          }
        }

        const state = createGameState(sector);
        expect(state.status).toBe('playing');
        const pingResult = stepTurn(state, { type: 'ping' });
        expect(pingResult.consumedTurn).toBe(true);
      }
    }
  });

  it(
    'produces enclosed grids with moss/glass surfaces and genuinely winnable stepTurn paths across 5 consecutive dates',
    () => {
      const dateKeys = buildConsecutiveDateKeys('2026-12-22', 5);

    for (const dateKey of dateKeys) {
      const sectors = generateDailySectors(dateKey);
      for (const sector of sectors) {
        const height = sector.grid.length;
        const width = sector.grid[0].length;
        let mossCount = 0;
        let glassCount = 0;

        for (let y = 0; y < height; y++) {
          expect(sector.grid[y].length).toBe(width);
          for (let x = 0; x < width; x++) {
            const ch = sector.grid[y][x];
            if (y === 0 || y === height - 1 || x === 0 || x === width - 1) {
              expect(ch).toBe('#');
            }
            if (ch === 'm') mossCount += 1;
            if (ch === 'g') glassCount += 1;
          }
        }

        expect(mossCount).toBeGreaterThanOrEqual(2);
        expect(glassCount).toBeGreaterThanOrEqual(2);
        expect(
          isWinnableWithStepTurn(sector),
          `unwinnable ${sector.id}\n${sector.grid.join('\n')}\nhunters=${JSON.stringify(sector.hunters)}`,
        ).toBe(true);
      }
    }
  }, 15000);
});
