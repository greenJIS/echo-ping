import { describe, expect, it } from 'vitest';
import { parseSectorGrid } from '../grid';
import type { Coord, GameState, Hunter } from '../types';
import {
  applyChalkErasure,
  collectHeardHunters,
  computeSonarReveal,
  resolveChimeThrow,
} from '../acoustics';

function makeHunter(id: number, pos: Coord): Hunter {
  return {
    id,
    pos,
    prevPos: pos,
    state: 'patrol',
    patrolPath: [pos],
    patrolIndex: 0,
    target: null,
    alertTurns: 0,
    lastSoundPriority: 0,
    revealAlpha: 0,
  };
}

function makeState(grid: string[], player: Coord, hunters: Hunter[] = []): GameState {
  const parsed = parseSectorGrid(grid);
  return {
    sectorId: 'test',
    width: parsed.width,
    height: parsed.height,
    tiles: parsed.tiles,
    player,
    prevPlayer: player,
    spawn: parsed.spawn,
    exit: parsed.exit,
    hunters,
    chimes: 2,
    steps: 0,
    pings: 0,
    turn: 0,
    status: 'playing',
    alertStatus: 'quiet',
    waves: [],
    lastChimeLanding: null,
    lastNoiseOrigin: null,
  };
}

describe('acoustics & chalk erasure', () => {
  it('computeSonarReveal illuminates LOS floor/wall/exit and keeps tiles behind walls dark', () => {
    const grid = [
      '#######',
      '#S.m#.#',
      '#..g#.E',
      '#.....#',
      '#######',
    ];
    const state = makeState(grid, [1, 1], [makeHunter(1, [2, 1]), makeHunter(2, [5, 1])]);

    const revealed = computeSonarReveal(state, [1, 1], 6.5, true);

    expect(revealed.length).toBeGreaterThan(0);
    // Origin floor, moss, and glass in LOS are illuminated with chalkMemory
    expect(state.tiles[1][1].chalkMemory).toBe(true);
    expect(state.tiles[1][1].revealAlpha).toBeGreaterThan(0.55);
    expect(state.tiles[1][3].chalkMemory).toBe(true);
    expect(state.tiles[1][3].revealAlpha).toBeGreaterThan(0.55);
    expect(state.tiles[2][3].chalkMemory).toBe(true);
    expect(state.tiles[2][3].revealAlpha).toBeGreaterThan(0.55);

    // Wall face hit by sonar gets dimmed revealAlpha = 0.55 + chalkMemory = true
    expect(state.tiles[1][4].chalkMemory).toBe(true);
    expect(state.tiles[1][4].revealAlpha).toBeCloseTo(0.55, 5);

    // Tiles hidden behind the wall column at x=4 remain completely dark
    expect(state.tiles[1][5].chalkMemory).toBe(false);
    expect(state.tiles[1][5].revealAlpha).toBe(0);
    expect(state.tiles[2][5].chalkMemory).toBe(false);
    expect(state.tiles[2][5].revealAlpha).toBe(0);
    expect(state.tiles[2][6].chalkMemory).toBe(false);

    // Hunter in LOS revealed; hunter behind wall stays hidden
    expect(state.hunters[0].revealAlpha).toBeGreaterThan(0);
    expect(state.hunters[1].revealAlpha).toBe(0);
  });

  it('computeSonarReveal illuminates exit when in LOS and inside radius', () => {
    const grid = [
      '#####',
      '#S.E#',
      '#####',
    ];
    const state = makeState(grid, [1, 1]);

    computeSonarReveal(state, [1, 1], 3, true);

    expect(state.tiles[1][3].exit).toBe(true);
    expect(state.tiles[1][3].chalkMemory).toBe(true);
    expect(state.tiles[1][3].revealAlpha).toBeGreaterThan(0.55);
  });

  it('applyChalkErasure clears chalkMemory within Manhattan <= 2 and leaves >= 3 intact', () => {
    const grid = [
      '#######',
      '#S.m.g#',
      '#..#..#',
      '#....E#',
      '#######',
    ];
    const state = makeState(grid, [1, 1], [makeHunter(1, [3, 2]), makeHunter(2, [4, 2])]);

    for (const row of state.tiles) {
      for (const tile of row) {
        tile.chalkMemory = true;
      }
    }

    const erased = applyChalkErasure(state);

    // Hunter 1 at (3,2): Manhattan <= 2 includes wall (3,2), moss (3,1) [d=1], stone (1,2) [d=2], exit? (5,3) is d=3 from (3,2) but d=2 from (4,2)
    expect(state.tiles[2][3].chalkMemory).toBe(false); // wall at (3,2)
    expect(state.tiles[1][3].chalkMemory).toBe(false); // moss at (3,1)
    expect(state.tiles[1][5].chalkMemory).toBe(false); // glass at (5,1), Manhattan 2 from (4,2)
    expect(state.tiles[3][5].chalkMemory).toBe(false); // exit at (5,3), Manhattan 2 from (4,2)

    // Manhattan >= 3 from both (3,2) and (4,2) stays remembered
    expect(state.tiles[1][1].chalkMemory).toBe(true); // (1,1): d=3 from (3,2), d=4 from (4,2)
    expect(state.tiles[0][0].chalkMemory).toBe(true); // (0,0): d=5 from (3,2)
    expect(state.tiles[3][1].chalkMemory).toBe(true); // (1,3): d=3 from (3,2), d=4 from (4,2)

    // Overlapping hunters must not double-count erased tiles
    let expectedErased = 0;
    for (let y = 0; y < state.height; y++) {
      for (let x = 0; x < state.width; x++) {
        const d1 = Math.abs(x - 3) + Math.abs(y - 2);
        const d2 = Math.abs(x - 4) + Math.abs(y - 2);
        if (Math.min(d1, d2) <= 2) {
          expectedErased++;
        }
      }
    }
    expect(erased).toBe(expectedErased);
    // Re-running erasure on already-cleared tiles returns 0
    expect(applyChalkErasure(state)).toBe(0);
  });

  it('resolveChimeThrow travels up to 4 tiles and bounces 1 tile before a blocking wall', () => {
    const grid = [
      '#######',
      '#S..#E#',
      '#.....#',
      '#######',
    ];
    const state = makeState(grid, [1, 1]);

    // Wall is at x=4 (step 3 from x=1). Throwing distance 4 east bounces back to x=3 (step 2).
    const bounced = resolveChimeThrow(state, [1, 0], 4);
    expect(bounced.bounced).toBe(true);
    expect(bounced.landing).toEqual([3, 1]);
    expect(bounced.trail[bounced.trail.length - 1]).toEqual([3, 1]);

    // Unobstructed throw south/east
    const open = resolveChimeThrow(state, [0, 1], 1);
    expect(open.bounced).toBe(false);
    expect(open.landing).toEqual([1, 2]);

    // Immediate wall west at x=0 bounces back to player tile (1, 1)
    const immediateWall = resolveChimeThrow(state, [-1, 0], 3);
    expect(immediateWall.bounced).toBe(true);
    expect(immediateWall.landing).toEqual([1, 1]);
  });

  it('collectHeardHunters blocks step beyond 1.5 across walls and halves remaining ping/chime radius across 1 wall', () => {
    const grid = [
      '########',
      '#S.#...#',
      '#..#...#',
      '#.....E#',
      '########',
    ];
    // Player at (1,1); solid vertical wall at x=3 for y=1,2
    // Hunter 1 at (4,1): direct dist=3 across 1 wall at (3,1)
    // Hunter 2 at (2,1): adjacent in open LOS, dist=1
    // Hunter 3 at (5,1): direct dist=4 across 1 wall at (3,1)
    // Hunter 4 at (2,3): open around corner (1,1)->(1,2)->(1,3)->(2,3) = 3 steps (no wall, dist=sqrt(5)~2.236)
    const state = makeState(grid, [1, 1], [
      makeHunter(1, [4, 1]),
      makeHunter(2, [2, 1]),
      makeHunter(3, [5, 1]),
      makeHunter(4, [2, 3]),
    ]);

    // Stone step (radius 1.5): only Hunter 2 within 1.5 unobstructed acoustic BFS; blocked by wall to Hunter 1 & 3, too far to Hunter 4
    expect(collectHeardHunters(state, [1, 1], 1.5, 'step')).toEqual([2]);

    // Glass step (radius 3.0): hears Hunter 2 (dist 1) and Hunter 4 around corner (dist ~2.24 in LOS / 3 steps), still blocked from Hunter 1 behind wall (BFS around (3,1)-(3,2) is 7 steps)
    expect(collectHeardHunters(state, [1, 1], 3.0, 'step')).toEqual([2, 4]);

    // Ping (radius 6.5):
    // Hunter 1 at (4,1): wall at (3,1) is dWall=2, remaining=(6.5-2)*0.5=2.25, max=4.25 >= 3 -> HEARD
    // Hunter 3 at (5,1): wall at (3,1) is dWall=2, max=4.25 >= 4 -> HEARD
    // Hunter 2 & 4 in LOS -> HEARD
    expect(collectHeardHunters(state, [1, 1], 6.5, 'ping')).toEqual([1, 2, 3, 4]);

    // Ping with smaller radius 5.0:
    // wall at (3,1) dWall=2, remaining=(5.0-2)*0.5=1.5, max=3.5
    // Hunter 1 (dist 3 <= 3.5) HEARD, Hunter 3 (dist 4 > 3.5) NOT heard
    expect(collectHeardHunters(state, [1, 1], 5.0, 'ping')).toEqual([1, 2, 4]);

    // Double wall blocks ping/chime completely
    const twoWallGrid = [
      '#######',
      '#S#.#E#',
      '#######',
    ];
    const twoWallState = makeState(twoWallGrid, [1, 1], [makeHunter(1, [5, 1])]);
    expect(collectHeardHunters(twoWallState, [1, 1], 13.0, 'chime')).toEqual([]);
  });
});
