import { describe, expect, it } from 'vitest';
import {
  createGameState,
  evaluateStars,
  scoreSector,
  stepTurn,
} from '../turn';
import type { SectorDef } from '../types';

function makeSector(overrides: Partial<SectorDef> = {}): SectorDef {
  return {
    id: 'test-sector',
    index: 1,
    name: 'Test Sector',
    badge: 'STONE',
    grid: [
      '#########',
      '#S..m..E#',
      '#.......#',
      '#.......#',
      '#########',
    ],
    hunters: [],
    chimes: 2,
    par3: 15,
    par2: 20,
    ...overrides,
  };
}

describe('createGameState', () => {
  it('initializes hunters, runs 2.6 spawn reveal + exit-bearing wave without incrementing pings, and keeps distant exit dark', () => {
    const sector = makeSector({
      hunters: [
        {
          patrolPath: [
            [6, 3],
            [7, 3],
          ],
        },
      ],
    });

    const state = createGameState(sector);

    expect(state.player).toEqual([1, 1]);
    expect(state.spawn).toEqual([1, 1]);
    expect(state.exit).toEqual([7, 1]);
    expect(state.pings).toBe(0);
    expect(state.steps).toBe(0);
    expect(state.turn).toBe(0);
    expect(state.status).toBe('playing');
    expect(state.alertStatus).toBe('quiet');

    expect(state.hunters).toHaveLength(1);
    expect(state.hunters[0].pos).toEqual([6, 3]);
    expect(state.hunters[0].state).toBe('patrol');
    expect(state.hunters[0].patrolIndex).toBe(0);
    expect(state.hunters[0].target).toBeNull();
    expect(state.hunters[0].alertTurns).toBe(0);
    expect(state.hunters[0].revealAlpha).toBe(0);

    // Spawn reveal illuminates tiles within 2.6 radius, keeps distant exit dark
    expect(state.tiles[1][1].chalkMemory).toBe(true);
    expect(state.tiles[1][3].chalkMemory).toBe(true);
    expect(state.tiles[1][7].chalkMemory).toBe(false);
    expect(state.tiles[1][7].revealAlpha).toBe(0);

    const spawnWave = state.waves.find((w) => w.kind === 'spawn');
    const bearingWave = state.waves.find((w) => w.kind === 'exit-bearing');
    expect(spawnWave).toBeDefined();
    expect(spawnWave?.maxRadius).toBe(2.6);
    expect(spawnWave?.loud).toBe(false);
    expect(bearingWave).toBeDefined();
  });
});

describe('turn engine & precedence', () => {
  it('wall-bump safety reveals only the bumped wall tile without spending a turn or moving hunters', () => {
    const sector = makeSector({
      grid: [
        '#####',
        '#S..#',
        '#..E#',
        '#####',
      ],
      hunters: [{ patrolPath: [[3, 1], [3, 2]] }],
    });

    const initial = createGameState(sector);
    const result = stepTurn(initial, { type: 'step', dir: [0, -1] });

    expect(result.bumpedWall).toBe(true);
    expect(result.bumpedCoord).toEqual([1, 0]);
    expect(result.consumedTurn).toBe(false);
    expect(result.outcome).toBe('playing');
    expect(result.state.steps).toBe(0);
    expect(result.state.turn).toBe(0);
    expect(result.state.player).toEqual([1, 1]);
    expect(result.state.tiles[0][1].chalkMemory).toBe(true);
    // Unrelated distant wall stays dark
    expect(result.state.tiles[3][3].chalkMemory).toBe(false);
    // Hunter did not move
    expect(result.state.hunters[0].pos).toEqual([3, 1]);
  });

  it('wins immediately when stepping onto exit before hunters move', () => {
    const sector = makeSector({
      grid: [
        '#####',
        '#S.E#',
        '#...#',
        '#####',
      ],
      hunters: [{ patrolPath: [[3, 2], [2, 2]] }],
    });

    let state = createGameState(sector);
    const step1 = stepTurn(state, { type: 'step', dir: [1, 0] });
    state = step1.state;
    // Hunter moved from [3,2] to [2,2], player is at [2,1]
    const winStep = stepTurn(state, { type: 'step', dir: [1, 0] });

    expect(winStep.outcome).toBe('won');
    expect(winStep.state.status).toBe('won');
    expect(winStep.state.player).toEqual([3, 1]);

    // Subsequent actions are no-ops once won
    const afterWin = stepTurn(winStep.state, { type: 'wait' });
    expect(afterWin.consumedTurn).toBe(false);
    expect(afterWin.outcome).toBe('won');
    expect(afterWin.state.steps).toBe(winStep.state.steps);
  });

  it('does not catch on head-on pass when player vacates a tile, but catches when hunter steps onto player tile', () => {
    const sector = makeSector({
      grid: [
        '########',
        '#S....E#',
        '########',
      ],
      hunters: [{ patrolPath: [[4, 1], [3, 1], [2, 1]] }],
    });
    let state = createGameState(sector);
    // Move player to [2,1] on turn 1; hunter goes [4,1] -> [3,1].
    state = stepTurn(state, { type: 'step', dir: [1, 0] }).state;
    expect(state.player).toEqual([2, 1]);
    expect(state.hunters[0].pos).toEqual([3, 1]);

    // Now player steps left from [2,1] -> [1,1] (away from hunter).
    // Hunter moves [3,1] -> [2,1] (vacated tile) -> NO catch!
    const passResult = stepTurn(state, { type: 'step', dir: [-1, 0] });
    expect(passResult.outcome).toBe('playing');
    expect(passResult.state.player).toEqual([1, 1]);
    expect(passResult.state.hunters[0].pos).toEqual([2, 1]);

    // Now player waits at [1,1]; hunter at [2,1] sees adjacent player and steps onto [1,1] -> caught!
    const catchResult = stepTurn(passResult.state, { type: 'wait' });
    expect(catchResult.outcome).toBe('lost');
    expect(catchResult.state.status).toBe('lost');
    expect(catchResult.state.alertStatus).toBe('alerted');
    expect(catchResult.state.hunters[0].state).toBe('chase');
    expect(catchResult.state.hunters[0].revealAlpha).toBe(1);
    expect(catchResult.state.hunters[0].pos).toEqual([1, 1]);
  });
});

describe('surface noise, glass 2x ping, wait & chime priority', () => {
  it('moss emits 0 noise, stone emits 1.5 alerting hunter at 1 tile, and glass doubles ping radius to 13.0', () => {
    const sector = makeSector({
      grid: [
        '#########',
        '#Smm.g.E#',
        '#.......#',
        '#.......#',
        '#########',
      ],
      hunters: [{ patrolPath: [[3, 3], [4, 3]] }],
    });

    // Step onto moss [2,1] -> 0 noise
    let state = createGameState(sector);
    const mossStep = stepTurn(state, { type: 'step', dir: [1, 0] });
    expect(mossStep.steppedSurface).toBe('moss');
    expect(mossStep.emittedNoiseRadius).toBe(0);
    expect(mossStep.heardHunters).toEqual([]);
    expect(mossStep.state.hunters[0].state).toBe('patrol');

    // Step onto stone [4,1] with a hunter 1 tile away at [4,2]
    const stoneSector = makeSector({
      grid: [
        '#######',
        '#S...E#',
        '#.....#',
        '#######',
      ],
      hunters: [{ patrolPath: [[2, 2], [3, 2]] }],
    });
    const stoneInit = createGameState(stoneSector);
    // Wall-occlude vision? At [2,2], distance from [2,1] is 1 so vision also triggers.
    // Put a wall? No, acousticBfsDistance around corner distance <= 1.5 -> distance 1 is direct.
    // Test stone radius = 1.5 with hunter at [2,2] (distance 1) while player is at [2,1].
    const stoneStep = stepTurn(stoneInit, { type: 'step', dir: [1, 0] });
    expect(stoneStep.steppedSurface).toBe('stone');
    expect(stoneStep.emittedNoiseRadius).toBe(1.5);
    expect(stoneStep.heardHunters).toEqual([0]);

    // Glass ping doubles radius to 13.0
    const glassSector = makeSector({
      grid: [
        '#########',
        '#Sg....E#',
        '#########',
      ],
      hunters: [],
    });
    let gState = createGameState(glassSector);
    gState = stepTurn(gState, { type: 'step', dir: [1, 0] }).state; // onto glass [2,1]
    const pingRes = stepTurn(gState, { type: 'ping' });
    expect(pingRes.emittedNoiseRadius).toBe(13.0);
    expect(pingRes.state.pings).toBe(1);
    const pingWave = pingRes.state.waves.find((w) => w.kind === 'ping');
    expect(pingWave?.maxRadius).toBe(13.0);
  });

  it('wait increments steps by 1 and advances hunters; chime overrides playerStep target via noisePriority', () => {
    const sector = makeSector({
      grid: [
        '###########',
        '#S.......E#',
        '#.#.......#',
        '#.........#',
        '###########',
      ],
      hunters: [{ patrolPath: [[5, 3], [6, 3]] }],
      chimes: 2,
    });

    let state = createGameState(sector);
    // Wait increments steps by 1 and advances hunter patrol
    const waitRes = stepTurn(state, { type: 'wait' });
    expect(waitRes.state.steps).toBe(1);
    expect(waitRes.state.turn).toBe(1);
    expect(waitRes.state.hunters[0].pos).toEqual([6, 3]);
    state = waitRes.state;

    // Step onto stone [2,1]; ping so hunter at [5,3] hears player's ping (priority 2) or step if within range
    // Move hunter closer or ping so hunter investigates [2,1]
    const pingRes = stepTurn(state, { type: 'ping' });
    state = pingRes.state;
    expect(state.hunters[0].state).toBe('investigate');
    expect(state.hunters[0].target).toEqual([1, 1]);

    // Throw chime right along row 1 distance 4 -> lands at [5,1], pulling investigating hunter to [5,1]
    const chimeRes = stepTurn(state, { type: 'chime', dir: [1, 0], distance: 4 });
    expect(chimeRes.consumedTurn).toBe(true);
    expect(chimeRes.chimeResult?.landing).toEqual([5, 1]);
    expect(chimeRes.state.chimes).toBe(1);
    expect(chimeRes.state.hunters[0].state).toBe('investigate');
    expect(chimeRes.state.hunters[0].target).toEqual([5, 1]);
    expect(chimeRes.state.lastChimeLanding).toEqual([5, 1]);
  });
});

describe('hunter AI state transitions & chalk erasure', () => {
  it('patrol spots at Manhattan === 1 or <= 2 cardinal LOS, and chase triggers at <= 3 unobstructed LOS when alerted', () => {
    const sector = makeSector({
      grid: [
        '#########',
        '#S..m..E#',
        '#.......#',
        '#########',
      ],
      hunters: [{ patrolPath: [[4, 1], [5, 1]] }],
    });

    // Player at [1,1], hunter at [4,1] (distance 3, cardinal LOS, patrol does NOT spot at distance 3!)
    let state = createGameState(sector);
    const waitRes = stepTurn(state, { type: 'wait' });
    // Hunter patrols [4,1] -> [5,1], still patrol
    expect(waitRes.state.hunters[0].state).toBe('patrol');

    // Now test patrol spotting at <= 2 cardinal LOS:
    const spotSector = makeSector({
      grid: [
        '#######',
        '#S...E#',
        '#######',
      ],
      hunters: [{ patrolPath: [[3, 1], [4, 1]] }],
    });
    const spotInit = createGameState(spotSector);
    // Player at [1,1], hunter at [3,1] (Manhattan 2, cardinal LOS) -> spots on turn 1 and enters chase
    const spotRes = stepTurn(spotInit, { type: 'wait' });
    expect(spotRes.state.hunters[0].state).toBe('chase');
    expect(spotRes.state.alertStatus).toBe('alerted');
    expect(spotRes.state.hunters[0].pos).toEqual([2, 1]);

    // Test alerted chase at <= 3 unobstructed LOS:
    const chaseSector = makeSector({
      grid: [
        '#########',
        '#S.....E#',
        '#.......#',
        '#########',
      ],
      hunters: [{ patrolPath: [[5, 2], [6, 2]] }],
    });
    const chaseInit = createGameState(chaseSector);
    // Ping at [1,1] alerts hunter at [5,2] (dist ~4.12 <= 6.5) -> investigates [1,1], moves [5,2] -> [5,1] (BFS checks north before west)
    const p1 = stepTurn(chaseInit, { type: 'ping' }).state;
    expect(p1.hunters[0].state).toBe('investigate');
    expect(p1.hunters[0].pos).toEqual([5, 1]);
    // Step right to [2,1]; hunter moves [5,1] -> [4,1] (dist from [2,1] is 2 <= 3, LOS true -> transitions to chase!)
    const p2 = stepTurn(p1, { type: 'step', dir: [1, 0] }).state;
    expect(p2.hunters[0].pos).toEqual([4, 1]);
    expect(p2.hunters[0].state).toBe('chase');
    expect(p2.alertStatus).toBe('alerted');
  });

  it('investigate decrements alertTurns (8) and returns to patrol at origin or when alertTurns expires', () => {
    const cornerSector = makeSector({
      grid: [
        '###########',
        '#S#......E#',
        '#.........#',
        '###########',
      ],
      hunters: [{ patrolPath: [[7, 2], [8, 2]] }],
      chimes: 2,
    });
    let cState = createGameState(cornerSector);
    // Turn 1: step to [1,2]; hunter patrols [7,2] -> [8,2]
    cState = stepTurn(cState, { type: 'step', dir: [0, 1] }).state;
    expect(cState.hunters[0].pos).toEqual([8, 2]);
    // Turn 2: throw chime right 3 -> [4,2]; hunter moves [8,2] -> [7,2], alertTurns = 7
    cState = stepTurn(cState, { type: 'chime', dir: [1, 0], distance: 3 }).state;
    expect(cState.hunters[0].state).toBe('investigate');
    expect(cState.hunters[0].alertTurns).toBe(7);
    expect(cState.hunters[0].pos).toEqual([7, 2]);
    // Turn 3: player steps back behind wall [1,1]; hunter moves [7,2] -> [6,2], alertTurns = 6
    cState = stepTurn(cState, { type: 'step', dir: [0, -1] }).state;
    expect(cState.hunters[0].state).toBe('investigate');
    expect(cState.hunters[0].alertTurns).toBe(6);
    expect(cState.hunters[0].pos).toEqual([6, 2]);
    // Turn 4: wait; hunter moves [6,2] -> [5,2], alertTurns = 5
    cState = stepTurn(cState, { type: 'wait' }).state;
    expect(cState.hunters[0].pos).toEqual([5, 2]);
    expect(cState.hunters[0].alertTurns).toBe(5);

    // Turn 5: wait; hunter reaches [4,2] (origin), wall [2,1] blocks LOS -> returns to patrol!
    const arrival = stepTurn(cState, { type: 'wait' });
    expect(arrival.state.hunters[0].pos).toEqual([4, 2]);
    expect(arrival.state.hunters[0].state).toBe('patrol');
    expect(arrival.state.alertStatus).toBe('quiet');
  });

  it('chase falls back to investigate when LOS breaks, and hunter within 3.6 tiles emits hunter cue wave', () => {
    const sector = makeSector({
      grid: [
        '#########',
        '#S......#',
        '#.#.....#',
        '#......E#',
        '#########',
      ],
      hunters: [{ patrolPath: [[4, 2], [5, 2]] }],
      chimes: 0,
    });

    const state = createGameState(sector);
    // Chime with 0 charges is a no-op
    const noChime = stepTurn(state, { type: 'chime', dir: [1, 0], distance: 1 });
    expect(noChime.consumedTurn).toBe(false);

    // Ping at [1,1]: hunter [4,2] hears ping, moves [4,2] -> [4,1] (dist 3 <= 3, clear LOS -> chase!)
    const s1 = stepTurn(state, { type: 'ping' });
    expect(s1.state.hunters[0].pos).toEqual([4, 1]);
    expect(s1.state.hunters[0].state).toBe('chase');
    expect(s1.state.waves.some((w) => w.kind === 'hunter')).toBe(true);

    // Player steps [1,1] -> [1,2] (dist sqrt(10) > 3, and wall [2,2] blocks [3,1] -> [1,2]):
    // Hunter loses sight and falls back to 'investigate' at last seen tile [1,1].
    const s2 = stepTurn(s1.state, { type: 'step', dir: [0, 1] });
    expect(s2.state.hunters[0].pos).toEqual([3, 1]);
    expect(s2.state.hunters[0].state).toBe('investigate');
    expect(s2.state.hunters[0].target).toEqual([1, 1]);
    expect(s2.state.alertStatus).toBe('investigating');
  });

  it('erases chalkMemory within Manhattan <= 2 of new position after hunters move, leaving old-position-only tiles intact', () => {
    const sector = makeSector({
      grid: [
        '#########',
        '#S.....E#',
        '#.......#',
        '#########',
      ],
      hunters: [{ patrolPath: [[5, 2], [6, 2]] }],
    });

    let state = createGameState(sector);
    // Ping at [1,1]: reveals [7,2] (dist ~6.08 <= 6.5) and alerts hunter [5,2] -> moves left to [5,1] (BFS north first).
    // Wait: [7,2] is Manhattan 2 from old pos [5,2], and Manhattan 3 from new pos [5,1]!
    const pingRes = stepTurn(state, { type: 'ping' });
    expect(pingRes.state.hunters[0].prevPos).toEqual([5, 2]);
    expect(pingRes.state.hunters[0].pos).toEqual([5, 1]);
    expect(pingRes.erasedTiles).toBeGreaterThan(0);
    // Within Manhattan <= 2 of new pos [5,1] -> erased
    expect(pingRes.state.tiles[1][5].chalkMemory).toBe(false);
    // [7,2] was Manhattan 2 from old pos [5,2], but Manhattan 3 from new pos [5,1] -> preserved!
    expect(pingRes.state.tiles[2][7].chalkMemory).toBe(true);
  });

  it('stationary 1-tile guard lured off post returns to patrolPath[0] after investigating', () => {
    const sector = makeSector({
      grid: [
        '###########',
        '#S#......E#',
        '#.........#',
        '###########',
      ],
      hunters: [{ patrolPath: [[7, 2]] }],
      chimes: 1,
    });

    let state = createGameState(sector);
    state = stepTurn(state, { type: 'step', dir: [0, 1] }).state; // [1,2]
    state = stepTurn(state, { type: 'chime', dir: [1, 0], distance: 3 }).state; // chime at [4,2]; hunter [7,2] -> [6,2]
    expect(state.hunters[0].pos).toEqual([6, 2]);
    state = stepTurn(state, { type: 'step', dir: [0, -1] }).state; // back behind wall [1,1]; hunter -> [5,2]
    state = stepTurn(state, { type: 'wait' }).state; // hunter reaches [4,2] -> returns to 'patrol'
    expect(state.hunters[0].pos).toEqual([4, 2]);
    expect(state.hunters[0].state).toBe('patrol');

    // Over 3 patrol turns, stationary guard walks back to its post [7,2]
    state = stepTurn(state, { type: 'wait' }).state;
    expect(state.hunters[0].pos).toEqual([5, 2]);
    state = stepTurn(state, { type: 'wait' }).state;
    expect(state.hunters[0].pos).toEqual([6, 2]);
    state = stepTurn(state, { type: 'wait' }).state;
    expect(state.hunters[0].pos).toEqual([7, 2]);
    // Stays at [7,2]
    state = stepTurn(state, { type: 'wait' }).state;
    expect(state.hunters[0].pos).toEqual([7, 2]);
  });

  it('alertTurns expires cleanly back to patrol when noise origin takes more than 8 steps', () => {
    const longSector = makeSector({
      grid: [
        '#############',
        '#........S.E#',
        '#.#########.#',
        '#...........#',
        '#############',
      ],
      hunters: [{ patrolPath: [[5, 3], [6, 3]] }],
      chimes: 1,
    });
    let state = createGameState(longSector);
    // Player at [9,1], throw chime left 4 -> [5,1].
    // [5,1] -> [5,3] crosses 1 wall [5,2] (dist 2 <= 4.25 effective radius), while BFS path around is 10 steps (> 8).
    const res = stepTurn(state, { type: 'chime', dir: [-1, 0], distance: 4 });
    expect(res.state.hunters[0].state).toBe('investigate');
    expect(res.state.hunters[0].alertTurns).toBe(7);
    state = res.state;

    // Wait 7 more turns until alertTurns hits 0
    for (let i = 0; i < 6; i++) {
      state = stepTurn(state, { type: 'wait' }).state;
      expect(state.hunters[0].state).toBe('investigate');
    }
    state = stepTurn(state, { type: 'wait' }).state;
    expect(state.hunters[0].alertTurns).toBe(0);
    expect(state.hunters[0].state).toBe('patrol');
    expect(state.alertStatus).toBe('quiet');
  });

  it('lower-priority noise (step/ping) does not overwrite active chime target, glass step emits 3.0 and alerts within 3.0, and stepping onto hunter loses immediately', () => {
    const glassSector = makeSector({
      grid: [
        '###########',
        '#Sg......E#',
        '#.........#',
        '###########',
      ],
      hunters: [{ patrolPath: [[5, 1], [6, 1]] }],
      chimes: 0,
    });

    const gInit = createGameState(glassSector);
    // Step onto glass [2,1]: emits 3.0 noise and alerts hunter at [5,1] (distance 3 <= 3.0)
    const glassStep = stepTurn(gInit, { type: 'step', dir: [1, 0] });
    expect(glassStep.steppedSurface).toBe('glass');
    expect(glassStep.emittedNoiseRadius).toBe(3.0);
    expect(glassStep.heardHunters).toEqual([0]);

    // Priority rejection: ping (priority 2) heard by hunter within 6.5 does not overwrite chime (priority 3)
    const prioSector = makeSector({
      grid: [
        '###########',
        '#S.......E#',
        '#.........#',
        '###########',
      ],
      hunters: [{ patrolPath: [[7, 2], [8, 2]] }],
      chimes: 1,
    });
    let pState = createGameState(prioSector);
    // Chime right 4 from [1,1] lands at [5,1]; hunter [7,2] hears chime and moves to [7,1]
    pState = stepTurn(pState, { type: 'chime', dir: [1, 0], distance: 4 }).state;
    expect(pState.hunters[0].pos).toEqual([7, 1]);
    expect(pState.hunters[0].target).toEqual([5, 1]);
    expect(pState.hunters[0].lastSoundPriority).toBe(3);

    // Ping at [1,1] (radius 6.5 >= dist 6.0 to [7,1]): hunter hears ping, but target remains chime landing [5,1]
    const pingRes = stepTurn(pState, { type: 'ping' });
    expect(pingRes.heardHunters).toEqual([0]);
    expect(pingRes.state.hunters[0].pos).toEqual([6, 1]);
    expect(pingRes.state.hunters[0].state).toBe('investigate');
    expect(pingRes.state.hunters[0].target).toEqual([5, 1]);

    // Stepping directly onto a patrolling hunter causes immediate loss with alerted status
    const walkIntoSector = makeSector({
      grid: [
        '#####',
        '#S.E#',
        '#####',
      ],
      hunters: [{ patrolPath: [[2, 1]] }],
    });
    const walkInit = createGameState(walkIntoSector);
    expect(walkInit.hunters[0].state).toBe('patrol');
    expect(walkInit.alertStatus).toBe('quiet');
    const walkRes = stepTurn(walkInit, { type: 'step', dir: [1, 0] });
    expect(walkRes.consumedTurn).toBe(true);
    expect(walkRes.outcome).toBe('lost');
    expect(walkRes.state.status).toBe('lost');
    expect(walkRes.state.alertStatus).toBe('alerted');
    expect(walkRes.state.hunters[0].state).toBe('chase');
    expect(walkRes.state.hunters[0].revealAlpha).toBe(1);
  });
});

describe('scoring & star evaluation', () => {
  it('computes scoreSector and evaluateStars accurately', () => {
    expect(scoreSector(10, 2)).toBe(14);
    expect(evaluateStars(14, 15, 20)).toBe(3);
    expect(evaluateStars(15, 15, 20)).toBe(3);
    expect(evaluateStars(18, 15, 20)).toBe(2);
    expect(evaluateStars(20, 15, 20)).toBe(2);
    expect(evaluateStars(25, 15, 20)).toBe(1);
  });
});
