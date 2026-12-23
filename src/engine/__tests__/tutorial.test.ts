import { describe, expect, it } from 'vitest';
import { TUTORIAL_SECTOR } from '../levels';
import { createGameState, stepTurn } from '../turn';
import {
  TUTORIAL_MIN_CHIMES,
  TUTORIAL_STEPS,
  advanceTutorialStep,
  cloneTutorialSnapshot,
  createTutorialProgress,
  getTutorialHighlightTiles,
} from '../tutorial';
import type { Coord, GameState, TurnAction, TurnResult } from '../types';

function mockLostResult(state: GameState): TurnResult {
  const lostState = cloneTutorialSnapshot(state);
  lostState.status = 'lost';
  lostState.alertStatus = 'alerted';
  return {
    state: lostState,
    consumedTurn: true,
    bumpedWall: false,
    bumpedCoord: null,
    steppedSurface: 'stone',
    emittedNoiseRadius: 1.5,
    chimeResult: null,
    heardHunters: [0],
    erasedTiles: 0,
    outcome: 'lost',
  };
}

describe('Interactive Tutorial Progression & Rewind Guardrails', () => {
  it('defines exactly 5 guided steps in order: step -> ping -> moss -> chime -> exit', () => {
    expect(TUTORIAL_STEPS).toHaveLength(5);
    expect(TUTORIAL_STEPS.map((s) => s.index)).toEqual([1, 2, 3, 4, 5]);
    expect(TUTORIAL_STEPS.map((s) => s.id)).toEqual(['step', 'ping', 'moss', 'chime', 'exit']);
  });

  it('step 1 advances only on a valid non-bumping Stone step with outcome playing', () => {
    const start = createGameState(TUTORIAL_SECTOR);
    const progress = createTutorialProgress(start);

    // Wall bump (north into # at (1,0)) does not advance or rewind
    const bumpAction: TurnAction = { type: 'step', dir: [0, -1] };
    const bumpRes = stepTurn(start, bumpAction);
    expect(bumpRes.bumpedWall).toBe(true);
    const afterBump = advanceTutorialStep(progress.stepIndex, bumpAction, bumpRes, progress.stepSnapshot);
    expect(afterBump.advanced).toBe(false);
    expect(afterBump.rewound).toBe(false);
    expect(afterBump.stepIndex).toBe(1);

    // Wait does not advance step 1
    const waitAction: TurnAction = { type: 'wait' };
    const waitRes = stepTurn(start, waitAction);
    const afterWait = advanceTutorialStep(progress.stepIndex, waitAction, waitRes, progress.stepSnapshot);
    expect(afterWait.advanced).toBe(false);
    expect(afterWait.stepIndex).toBe(1);

    // Ping does not advance step 1
    const pingAction: TurnAction = { type: 'ping' };
    const pingRes = stepTurn(start, pingAction);
    const afterPing = advanceTutorialStep(progress.stepIndex, pingAction, pingRes, progress.stepSnapshot);
    expect(afterPing.advanced).toBe(false);
    expect(afterPing.stepIndex).toBe(1);

    // Valid step East onto Stone (2,1) advances to step 2
    const stepAction: TurnAction = { type: 'step', dir: [1, 0] };
    const stepRes = stepTurn(start, stepAction);
    const afterStep = advanceTutorialStep(progress.stepIndex, stepAction, stepRes, progress.stepSnapshot);
    expect(afterStep.advanced).toBe(true);
    expect(afterStep.rewound).toBe(false);
    expect(afterStep.completed).toBe(false);
    expect(afterStep.stepIndex).toBe(2);
    expect(afterStep.stepSnapshot.player).toEqual([2, 1]);
  });

  it('step 2 advances only when firing a quiet Sonar Ping and rewinds if ping alerts hunter', () => {
    const start = createGameState(TUTORIAL_SECTOR);
    const step1 = stepTurn(start, { type: 'step', dir: [1, 0] }).state;
    const snap = cloneTutorialSnapshot(step1);

    // Moving further on stone does not advance step 2
    const moveRes = stepTurn(step1, { type: 'step', dir: [1, 0] });
    const afterMove = advanceTutorialStep(2, { type: 'step', dir: [1, 0] }, moveRes, snap);
    expect(afterMove.advanced).toBe(false);
    expect(afterMove.stepIndex).toBe(2);

    // Walking close to the hunter before pinging (e.g. (4,4)) and pinging alerts the hunter -> rewind
    let nearHunter = step1;
    const approachToNearHunter: Coord[] = [
      [1, 0],
      [0, 1],
      [0, 1],
      [0, 1],
      [1, 0],
    ];
    for (const dir of approachToNearHunter) {
      nearHunter = stepTurn(nearHunter, { type: 'step', dir }).state;
    }
    expect(nearHunter.player).toEqual([4, 4]);
    const loudPingRes = stepTurn(nearHunter, { type: 'ping' });
    expect(loudPingRes.state.alertStatus).not.toBe('quiet');
    const afterLoudPing = advanceTutorialStep(2, { type: 'ping' }, loudPingRes, snap);
    expect(afterLoudPing.advanced).toBe(false);
    expect(afterLoudPing.rewound).toBe(true);
    expect(afterLoudPing.stepIndex).toBe(2);
    expect(afterLoudPing.state.alertStatus).toBe('quiet');
    expect(afterLoudPing.state.player).toEqual(snap.player);
    expect(afterLoudPing.feedback).toBeTruthy();

    // Firing Ping from safety advances to step 3
    const pingRes = stepTurn(step1, { type: 'ping' });
    expect(pingRes.state.alertStatus).toBe('quiet');
    const afterPing = advanceTutorialStep(2, { type: 'ping' }, pingRes, snap);
    expect(afterPing.advanced).toBe(true);
    expect(afterPing.rewound).toBe(false);
    expect(afterPing.stepIndex).toBe(3);
  });

  it('step 3 advances only when standing on silent moss with alertStatus quiet', () => {
    let state = createGameState(TUTORIAL_SECTOR);
    state = stepTurn(state, { type: 'step', dir: [1, 0] }).state;
    state = stepTurn(state, { type: 'ping' }).state;
    const snap = cloneTutorialSnapshot(state);

    // Stone moves stay on step 3 without rewinding while quiet
    const stoneDirs: Coord[] = [
      [1, 0],
      [0, 1],
      [0, 1],
      [0, 1],
    ];
    for (const dir of stoneDirs) {
      const res = stepTurn(state, { type: 'step', dir });
      const out = advanceTutorialStep(3, { type: 'step', dir }, res, snap);
      expect(out.advanced).toBe(false);
      expect(out.rewound).toBe(false);
      expect(out.stepIndex).toBe(3);
      state = out.state;
    }

    // If alertStatus becomes investigating on step 3, rewind to snapshot
    const alertedRes = stepTurn(state, { type: 'step', dir: [1, 0] });
    alertedRes.state.alertStatus = 'investigating';
    const afterAlert = advanceTutorialStep(3, { type: 'step', dir: [1, 0] }, alertedRes, snap);
    expect(afterAlert.advanced).toBe(false);
    expect(afterAlert.rewound).toBe(true);
    expect(afterAlert.stepIndex).toBe(3);
    expect(afterAlert.state.player).toEqual(snap.player);
    expect(afterAlert.state.chimes).toBeGreaterThanOrEqual(TUTORIAL_MIN_CHIMES);
    expect(afterAlert.feedback).toBeTruthy();

    // Stepping silently onto moss at (4,4) advances to step 4 with >= 2 chimes guaranteed
    const mossRes = stepTurn(state, { type: 'step', dir: [1, 0] });
    expect(mossRes.state.tiles[mossRes.state.player[1]][mossRes.state.player[0]].surface).toBe('moss');
    expect(mossRes.state.alertStatus).toBe('quiet');
    const afterMoss = advanceTutorialStep(3, { type: 'step', dir: [1, 0] }, mossRes, snap);
    expect(afterMoss.advanced).toBe(true);
    expect(afterMoss.rewound).toBe(false);
    expect(afterMoss.stepIndex).toBe(4);
    expect(afterMoss.state.chimes).toBeGreaterThanOrEqual(TUTORIAL_MIN_CHIMES);
  });

  it('step 4 allows positioning moves, rewinds on chime misthrows, and advances on bounced lure heard by hunter', () => {
    let state = createGameState(TUTORIAL_SECTOR);
    const approachToMoss: Coord[] = [
      [1, 0],
      [1, 0],
      [0, 1],
      [0, 1],
      [0, 1],
      [1, 0],
    ];
    for (const dir of approachToMoss) {
      state = stepTurn(state, { type: 'step', dir }).state;
    }
    const snap = cloneTutorialSnapshot(state);

    // Positioning moves toward upper corridor do not advance or rewind
    const walkToCorner: Coord[] = [
      [1, 0],
      [1, 0],
      [0, -1],
      [0, -1],
    ];
    for (const dir of walkToCorner) {
      const res = stepTurn(state, { type: 'step', dir });
      const out = advanceTutorialStep(4, { type: 'step', dir }, res, snap);
      expect(out.advanced).toBe(false);
      expect(out.rewound).toBe(false);
      expect(out.stepIndex).toBe(4);
      state = out.state;
    }

    // Chime that doesn't bounce rewinds with replenished chimes
    const shortThrow: TurnAction = { type: 'chime', dir: [1, 0], distance: 2 };
    const shortRes = stepTurn(state, shortThrow);
    expect(shortRes.chimeResult?.bounced).toBe(false);
    const afterShort = advanceTutorialStep(4, shortThrow, shortRes, snap);
    expect(afterShort.advanced).toBe(false);
    expect(afterShort.rewound).toBe(true);
    expect(afterShort.state.player).toEqual(snap.player);
    expect(afterShort.state.chimes).toBeGreaterThanOrEqual(TUTORIAL_MIN_CHIMES);
    expect(afterShort.feedback).toBeTruthy();

    // Chime that bounces back onto player (landing === player) rewinds
    const adjacentToWall = stepTurn(state, { type: 'step', dir: [-1, 0] }).state; // (5,2) next to wall at (4,2)
    const selfBounce: TurnAction = { type: 'chime', dir: [-1, 0], distance: 2 };
    const selfRes = stepTurn(adjacentToWall, selfBounce);
    expect(selfRes.chimeResult?.bounced).toBe(true);
    expect(selfRes.chimeResult?.landing).toEqual(adjacentToWall.player);
    const afterSelf = advanceTutorialStep(4, selfBounce, selfRes, snap);
    expect(afterSelf.advanced).toBe(false);
    expect(afterSelf.rewound).toBe(true);
    expect(afterSelf.state.chimes).toBeGreaterThanOrEqual(TUTORIAL_MIN_CHIMES);

    // Chime that bounces off East wall away from player but heardHunters is empty rewinds
    const deafRes = stepTurn(state, { type: 'chime', dir: [1, 0], distance: 4 });
    const mockedDeaf: TurnResult = { ...deafRes, heardHunters: [] };
    const afterDeaf = advanceTutorialStep(
      4,
      { type: 'chime', dir: [1, 0], distance: 4 },
      mockedDeaf,
      snap,
    );
    expect(afterDeaf.advanced).toBe(false);
    expect(afterDeaf.rewound).toBe(true);
    expect(afterDeaf.state.chimes).toBeGreaterThanOrEqual(TUTORIAL_MIN_CHIMES);

    // Valid wall-bounce chime off East wall (10,2) -> (9,2) heard by hunter advances to step 5
    const goodAction: TurnAction = { type: 'chime', dir: [1, 0], distance: 4 };
    const goodRes = stepTurn(state, goodAction);
    expect(goodRes.chimeResult?.bounced).toBe(true);
    expect(goodRes.chimeResult?.landing).not.toEqual(state.player);
    expect(goodRes.heardHunters.length).toBeGreaterThan(0);

    const afterGood = advanceTutorialStep(4, goodAction, goodRes, snap);
    expect(afterGood.advanced).toBe(true);
    expect(afterGood.rewound).toBe(false);
    expect(afterGood.completed).toBe(false);
    expect(afterGood.stepIndex).toBe(5);
  });

  it('rewinds steps 1..4 when caught or when chimes hit 0 before advancing step 4', () => {
    const start = createGameState(TUTORIAL_SECTOR);
    const snap = cloneTutorialSnapshot(start);
    snap.chimes = 0;

    for (const step of [1, 2, 3, 4]) {
      const lostRes = mockLostResult(start);
      const out = advanceTutorialStep(step, { type: 'step', dir: [1, 0] }, lostRes, snap);
      expect(out.rewound).toBe(true);
      expect(out.advanced).toBe(false);
      expect(out.stepIndex).toBe(step);
      expect(out.state.status).toBe('playing');
      expect(out.state.chimes).toBeGreaterThanOrEqual(TUTORIAL_MIN_CHIMES);
      expect(out.feedback).toBeTruthy();

      // Running out of chimes before advancing step 4 also rewinds with >= 2 chimes
      const depletedRes = stepTurn(start, { type: 'wait' });
      depletedRes.state.chimes = 0;
      const outDepleted = advanceTutorialStep(step, { type: 'wait' }, depletedRes, snap);
      expect(outDepleted.rewound).toBe(true);
      expect(outDepleted.advanced).toBe(false);
      expect(outDepleted.stepIndex).toBe(step);
      expect(outDepleted.state.chimes).toBeGreaterThanOrEqual(TUTORIAL_MIN_CHIMES);
      expect(outDepleted.feedback).toBeTruthy();
    }
  });

  it('step 5 completes tutorial only on outcome won and rewinds if caught', () => {
    let state = createGameState(TUTORIAL_SECTOR);
    const setup: Coord[] = [
      [1, 0],
      [1, 0],
      [0, 1],
      [0, 1],
      [0, 1],
      [1, 0],
      [1, 0],
      [1, 0],
      [0, -1],
      [0, -1],
    ];
    for (const dir of setup) {
      state = stepTurn(state, { type: 'step', dir }).state;
    }
    state = stepTurn(state, { type: 'chime', dir: [1, 0], distance: 4 }).state;
    state = stepTurn(state, { type: 'wait' }).state;
    const snap = cloneTutorialSnapshot(state);

    // Caught on step 5 rewinds safely instead of soft-locking
    const caughtOut = advanceTutorialStep(5, { type: 'wait' }, mockLostResult(state), snap);
    expect(caughtOut.rewound).toBe(true);
    expect(caughtOut.completed).toBe(false);
    expect(caughtOut.stepIndex).toBe(5);
    expect(caughtOut.state.status).toBe('playing');

    // Escape to Exit completes tutorial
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
    let lastOut = advanceTutorialStep(
      5,
      { type: 'wait' },
      stepTurn(state, { type: 'wait' }),
      snap,
    );
    expect(lastOut.completed).toBe(false);

    for (const dir of escapeDirs) {
      const action: TurnAction = { type: 'step', dir };
      const res = stepTurn(state, action);
      lastOut = advanceTutorialStep(5, action, res, snap);
      state = lastOut.state;
    }

    expect(lastOut.advanced).toBe(true);
    expect(lastOut.completed).toBe(true);
    expect(lastOut.rewound).toBe(false);
    expect(lastOut.stepIndex).toBe(5);
    expect(lastOut.state.status).toBe('won');
  });

  it('deep-clones snapshots so mutations to live state cannot corrupt rewind targets', () => {
    const start = createGameState(TUTORIAL_SECTOR);
    const snap = cloneTutorialSnapshot(start);
    start.player[0] = 99;
    start.tiles[1][1].chalkMemory = false;
    start.hunters[0].pos[0] = 99;
    expect(snap.player[0]).toBe(1);
    expect(snap.tiles[1][1].chalkMemory).toBe(true);
    expect(snap.hunters[0].pos[0]).toBe(7);
  });

  it('getTutorialHighlightTiles guides steps 1..5 and highlights [10, py] in step 4 east-wall range', () => {
    const start = createGameState(TUTORIAL_SECTOR);
    expect(getTutorialHighlightTiles(1, start)).toEqual([[2, 1]]);

    const step2State = stepTurn(start, { type: 'step', dir: [1, 0] }).state;
    expect(getTutorialHighlightTiles(2, step2State)).toEqual([[2, 1]]);

    const mossTiles = getTutorialHighlightTiles(3, step2State);
    expect(mossTiles).toEqual([
      [4, 4],
      [5, 4],
      [6, 4],
    ]);

    // Step 4: outside north-hall launch lane (e.g. (5, 2) or moss (4, 4)) -> guides to [6, 2]
    const atMoss = cloneTutorialSnapshot(start);
    atMoss.player = [4, 4];
    expect(getTutorialHighlightTiles(4, atMoss)).toEqual([[6, 2]]);

    const atWestNorthHall = cloneTutorialSnapshot(start);
    atWestNorthHall.player = [5, 2];
    expect(getTutorialHighlightTiles(4, atWestNorthHall)).toEqual([[6, 2]]);

    // Step 4: inside launch lane px in 6..9, py in 1..3 -> highlights east wall [10, py]
    for (const [px, py] of [
      [6, 2],
      [7, 1],
      [9, 3],
    ] as const) {
      const inLane = cloneTutorialSnapshot(start);
      inLane.player = [px, py];
      expect(getTutorialHighlightTiles(4, inLane)).toEqual([[10, py]]);
    }

    expect(getTutorialHighlightTiles(5, start)).toEqual([[9, 7]]);
  });
});
