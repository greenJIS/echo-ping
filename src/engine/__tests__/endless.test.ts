import { describe, expect, it } from 'vitest';
import {
  createEndlessRunSeed,
  generateEndlessSector,
  getEndlessTier,
} from '../endless';
import { bfsNextStep, isWalkable, parseSectorGrid } from '../grid';
import { createGameState, scoreSector, stepTurn } from '../turn';
import type { Coord, GameState, SectorDef, TurnAction } from '../types';

function shortestPathLength(grid: string[]): number | null {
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

  return steps;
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

function isWinnableWithStepTurn(sector: SectorDef, maxExpansions = 20000): boolean {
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

describe('endless procedural sector generator', () => {
  it('creates unsigned 32-bit run seeds', () => {
    for (let i = 0; i < 10; i++) {
      const seed = createEndlessRunSeed();
      expect(Number.isInteger(seed)).toBe(true);
      expect(seed).toBeGreaterThanOrEqual(0);
      expect(seed).toBeLessThanOrEqual(0xffffffff);
    }
  });

  it('clamps floor >= 1 and scales tiers smoothly across endless floors', () => {
    expect(getEndlessTier(0)).toEqual(getEndlessTier(1));
    expect(getEndlessTier(-5)).toEqual(getEndlessTier(1));

    const t1 = getEndlessTier(1);
    const t2 = getEndlessTier(2);
    expect(t1).toMatchObject({ width: 11, height: 9, hunters: 1, chimes: 1 });
    expect(t2).toMatchObject({ width: 11, height: 9, hunters: 1, chimes: 1 });

    const t3 = getEndlessTier(3);
    expect(t3).toMatchObject({ width: 12, height: 9, hunters: 2, chimes: 2 });

    const t5 = getEndlessTier(5);
    expect(t5).toMatchObject({ width: 13, height: 10, hunters: 2, chimes: 2 });

    const t8 = getEndlessTier(8);
    expect(t8.width).toBe(14);
    expect(t8.height).toBe(10);
    expect(t8.hunters).toBeGreaterThanOrEqual(2);
    expect(t8.hunters).toBeLessThanOrEqual(3);
    expect(t8.chimes).toBe(2);

    const t10 = getEndlessTier(10);
    expect(t10.width).toBe(14);
    expect(t10.height).toBe(10);
    expect(t10.hunters).toBeGreaterThanOrEqual(2);
    expect(t10.hunters).toBeLessThanOrEqual(3);
    expect(t10.chimes).toBe(2);

    const t11 = getEndlessTier(11);
    const t25 = getEndlessTier(25);
    expect(t11.width).toBe(15);
    expect(t11.height).toBe(11);
    expect(t11.hunters).toBe(3);
    expect(t11.chimes).toBeGreaterThanOrEqual(2);
    expect(t11.chimes).toBeLessThanOrEqual(3);
    expect(t25).toMatchObject({ width: 15, height: 11, hunters: 3 });
    expect(t25.chimes).toBeGreaterThanOrEqual(2);
    expect(t25.chimes).toBeLessThanOrEqual(3);
  });

  it('is deterministic per (runSeed, floor) and produces distinct grids across consecutive floors and seeds', () => {
    const seedA = 0x12345678;
    const seedB = 0x12345679;

    expect(generateEndlessSector(seedA, 1)).toEqual(generateEndlessSector(seedA, 1));
    expect(generateEndlessSector(seedA, 12)).toEqual(generateEndlessSector(seedA, 12));

    const f1 = generateEndlessSector(seedA, 1);
    const f2 = generateEndlessSector(seedA, 2);
    const f1OtherSeed = generateEndlessSector(seedB, 1);

    expect(f1.grid).not.toEqual(f2.grid);
    expect(f1.grid).not.toEqual(f1OtherSeed.grid);

    const f5 = generateEndlessSector(seedA, 5);
    const f6 = generateEndlessSector(seedA, 6);
    expect(f5.grid).not.toEqual(f6.grid);
  });

  it('generates valid sectors across Floors 1..25 with enclosed borders, degree >= 2, reachable exit, safe disjoint hunter loops, surfaces >= 2, and par3 < par2', () => {
    const runSeed = 0xdeadbeef;
    const cardinalDirs: readonly Coord[] = [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ];

    for (let floor = 1; floor <= 25; floor++) {
      const sector = generateEndlessSector(runSeed, floor);
      expect(sector.id).toBe(`endless-f${floor}`);
      expect(sector.index).toBe(floor);
      expect(sector.name.length).toBeGreaterThan(0);
      expect(sector.badge.length).toBeGreaterThan(0);

      const tier = getEndlessTier(floor);
      const parsed = parseSectorGrid(sector.grid);
      expect(parsed.width).toBe(tier.width);
      expect(parsed.height).toBe(tier.height);
      expect(sector.hunters).toHaveLength(tier.hunters);
      expect(sector.chimes).toBe(tier.chimes);

      let mossCount = 0;
      let glassCount = 0;
      for (let y = 0; y < parsed.height; y++) {
        expect(sector.grid[y]).toHaveLength(parsed.width);
        for (let x = 0; x < parsed.width; x++) {
          const ch = sector.grid[y][x];
          if (y === 0 || y === parsed.height - 1 || x === 0 || x === parsed.width - 1) {
            expect(ch).toBe('#');
          }
          if (ch === 'm') mossCount += 1;
          if (ch === 'g') glassCount += 1;
        }
      }
      expect(mossCount).toBeGreaterThanOrEqual(2);
      expect(glassCount).toBeGreaterThanOrEqual(2);

      const [sx, sy] = parsed.spawn;
      const [ex, ey] = parsed.exit;
      const spawnDegree = cardinalDirs.filter(([dx, dy]) =>
        isWalkable(parsed.tiles, sx + dx, sy + dy),
      ).length;
      const exitDegree = cardinalDirs.filter(([dx, dy]) =>
        isWalkable(parsed.tiles, ex + dx, ey + dy),
      ).length;
      expect(spawnDegree).toBeGreaterThanOrEqual(2);
      expect(exitDegree).toBeGreaterThanOrEqual(2);

      const shortest = shortestPathLength(sector.grid);
      expect(shortest).not.toBeNull();
      expect(shortest!).toBeGreaterThanOrEqual(4);
      expect(sector.par3).toBeGreaterThanOrEqual(shortest!);
      expect(sector.par3).toBeLessThan(sector.par2);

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
    }
  });

  it('produces genuinely winnable stepTurn paths on sample floors (1, 5, 10, 15, 20)', () => {
    const sampleFloors = [1, 5, 10, 15, 20];
    const runSeed = 0xcafebabe;

    for (const floor of sampleFloors) {
      const sector = generateEndlessSector(runSeed, floor);
      expect(
        isWinnableWithStepTurn(sector),
        `unwinnable ${sector.id}\n${sector.grid.join('\n')}\nhunters=${JSON.stringify(sector.hunters)}`,
      ).toBe(true);
    }
  }, 15000);
});
