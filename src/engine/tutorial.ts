import type { Coord, GameState, TurnAction, TurnResult } from './types';

export type TutorialStepId = 'step' | 'ping' | 'moss' | 'chime' | 'exit';

export type TutorialHighlightAction = 'step' | 'ping' | 'chime' | 'exit';

export interface TutorialStepDef {
  index: 1 | 2 | 3 | 4 | 5;
  id: TutorialStepId;
  title: string;
  instruction: string;
  highlightAction: TutorialHighlightAction;
}

export interface TutorialProgress {
  stepIndex: number;
  completed: boolean;
  stepSnapshot: GameState;
}

export interface TutorialStepOutcome {
  stepIndex: number;
  advanced: boolean;
  completed: boolean;
  rewound: boolean;
  state: GameState;
  stepSnapshot: GameState;
  feedback: string | null;
}

export const TUTORIAL_MIN_CHIMES = 2;

export const TUTORIAL_STEPS: readonly TutorialStepDef[] = [
  {
    index: 1,
    id: 'step',
    title: 'Move on Stone',
    instruction: 'Tap the highlighted Stone tile or press D / → to take a step.',
    highlightAction: 'step',
  },
  {
    index: 2,
    id: 'ping',
    title: 'Sonar Ping',
    instruction: 'Tap PING (or press Space) to reveal walls and chalk memory.',
    highlightAction: 'ping',
  },
  {
    index: 3,
    id: 'moss',
    title: 'Silent Moss',
    instruction: 'Follow the corridor onto violet Moss tiles — Moss makes zero noise.',
    highlightAction: 'step',
  },
  {
    index: 4,
    id: 'chime',
    title: 'Bounce a Chime',
    instruction: 'Head up to the north hall, tap CHIME (F), and bounce it off the east wall to lure the hunter.',
    highlightAction: 'chime',
  },
  {
    index: 5,
    id: 'exit',
    title: 'Reach Exit',
    instruction: 'The hunter moved! Slip past down to the glowing emerald Exit (E).',
    highlightAction: 'exit',
  },
];

function cloneCoord(c: Coord): Coord {
  return [c[0], c[1]];
}

export function cloneTutorialSnapshot(state: GameState): GameState {
  return {
    ...state,
    tiles: state.tiles.map((row) => row.map((tile) => ({ ...tile }))),
    player: cloneCoord(state.player),
    prevPlayer: cloneCoord(state.prevPlayer),
    spawn: cloneCoord(state.spawn),
    exit: cloneCoord(state.exit),
    hunters: state.hunters.map((hunter) => ({
      ...hunter,
      pos: cloneCoord(hunter.pos),
      prevPos: cloneCoord(hunter.prevPos),
      patrolPath: hunter.patrolPath.map(cloneCoord),
      target: hunter.target ? cloneCoord(hunter.target) : null,
    })),
    waves: [],
    lastChimeLanding: state.lastChimeLanding ? cloneCoord(state.lastChimeLanding) : null,
    lastNoiseOrigin: state.lastNoiseOrigin ? cloneCoord(state.lastNoiseOrigin) : null,
  };
}

export function getTutorialStep(stepIndex: number): TutorialStepDef {
  const clamped = Math.max(1, Math.min(TUTORIAL_STEPS.length, Math.trunc(stepIndex)));
  return TUTORIAL_STEPS[clamped - 1];
}

export function createTutorialProgress(initialState: GameState): TutorialProgress {
  return {
    stepIndex: 1,
    completed: false,
    stepSnapshot: cloneTutorialSnapshot(initialState),
  };
}

function restoreWithChimes(snapshot: GameState): GameState {
  const restored = cloneTutorialSnapshot(snapshot);
  restored.chimes = Math.max(restored.chimes, TUTORIAL_MIN_CHIMES);
  restored.status = 'playing';
  return restored;
}

function rewindOutcome(
  stepIndex: number,
  snapshot: GameState,
  feedback: string,
): TutorialStepOutcome {
  return {
    stepIndex,
    advanced: false,
    completed: false,
    rewound: true,
    state: restoreWithChimes(snapshot),
    stepSnapshot: restoreWithChimes(snapshot),
    feedback,
  };
}

function advanceOutcome(
  nextStepIndex: number,
  completed: boolean,
  nextState: GameState,
  feedback: string | null,
): TutorialStepOutcome {
  const state =
    nextStepIndex === 4 && nextState.chimes < TUTORIAL_MIN_CHIMES
      ? { ...nextState, chimes: TUTORIAL_MIN_CHIMES }
      : nextState;

  return {
    stepIndex: nextStepIndex,
    advanced: true,
    completed,
    rewound: false,
    state,
    stepSnapshot: cloneTutorialSnapshot(state),
    feedback,
  };
}

export function advanceTutorialStep(
  stepIndex: number,
  action: TurnAction,
  result: TurnResult,
  snapshot?: GameState,
): TutorialStepOutcome {
  const safeStep = Math.max(1, Math.min(TUTORIAL_STEPS.length, Math.trunc(stepIndex)));
  const baseSnapshot = snapshot ?? result.state;

  if (result.outcome === 'lost') {
    const feedback =
      safeStep === 5
        ? 'Spotted near the Exit! Rewound so you can try again.'
        : 'Spotted by the hunter! Rewound to the start of this step with chimes restored.';
    return rewindOutcome(safeStep, baseSnapshot, feedback);
  }

  switch (safeStep) {
    case 1: {
      const movedOnStone =
        action.type === 'step' &&
        result.consumedTurn &&
        !result.bumpedWall &&
        result.outcome === 'playing' &&
        result.state.steps > 0 &&
        result.steppedSurface !== 'moss' &&
        result.steppedSurface !== 'glass';

      if (movedOnStone) {
        return advanceOutcome(2, false, result.state, 'Nice step! Now sweep the cavern with Sonar.');
      }

      if (result.state.chimes === 0) {
        return rewindOutcome(
          1,
          baseSnapshot,
          'Out of chimes — rewound so you keep at least 2 chimes.',
        );
      }

      return {
        stepIndex: 1,
        advanced: false,
        completed: false,
        rewound: false,
        state: result.state,
        stepSnapshot: cloneTutorialSnapshot(baseSnapshot),
        feedback: result.bumpedWall
          ? 'Solid wall! Step onto the open Stone tile to the right.'
          : 'Take a step onto Stone to continue.',
      };
    }

    case 2: {
      if (action.type === 'ping' && result.consumedTurn && result.outcome === 'playing') {
        if (result.state.alertStatus !== 'quiet') {
          return rewindOutcome(
            2,
            baseSnapshot,
            'Ping alerted the hunter! Rewound to a quiet turn — ping earlier from safety.',
          );
        }
        return advanceOutcome(3, false, result.state, 'Walls memorized in chalk! Head onto violet Moss.');
      }

      if (result.state.alertStatus !== 'quiet') {
        return rewindOutcome(
          2,
          baseSnapshot,
          'Too loud — the hunter heard you! Rewound to a quiet turn so you can ping safely.',
        );
      }

      if (result.state.chimes === 0) {
        return rewindOutcome(
          2,
          baseSnapshot,
          'Out of chimes — rewound so you keep at least 2 chimes.',
        );
      }

      return {
        stepIndex: 2,
        advanced: false,
        completed: false,
        rewound: false,
        state: result.state,
        stepSnapshot: cloneTutorialSnapshot(baseSnapshot),
        feedback: 'Tap PING (or press Space) to sweep the cavern with sonar.',
      };
    }

    case 3: {
      const [px, py] = result.state.player;
      const standingSurface = result.state.tiles[py]?.[px]?.surface;

      if (result.state.alertStatus !== 'quiet') {
        return rewindOutcome(
          3,
          baseSnapshot,
          'Too loud — the hunter heard you! Rewound so you can slip onto Moss quietly.',
        );
      }

      if (result.outcome === 'playing' && standingSurface === 'moss') {
        return advanceOutcome(
          4,
          false,
          result.state,
          'Silent step! Now head north and bounce a Chime off the east wall.',
        );
      }

      if (result.state.chimes === 0) {
        return rewindOutcome(
          3,
          baseSnapshot,
          'Out of chimes — rewound so you keep at least 2 chimes.',
        );
      }

      return {
        stepIndex: 3,
        advanced: false,
        completed: false,
        rewound: false,
        state: result.state,
        stepSnapshot: cloneTutorialSnapshot(baseSnapshot),
        feedback: null,
      };
    }

    case 4: {
      if (action.type === 'chime') {
        const chime = result.chimeResult;
        const movedOffPlayer = Boolean(
          chime &&
            (chime.landing[0] !== result.state.player[0] ||
              chime.landing[1] !== result.state.player[1]),
        );

        if (chime?.bounced && movedOffPlayer && result.heardHunters.length > 0 && result.outcome === 'playing') {
          return advanceOutcome(
            5,
            false,
            result.state,
            'Hunter lured! Wait a beat if needed, then head for the emerald Exit (E).',
          );
        }

        if (!chime?.bounced) {
          return rewindOutcome(
            4,
            baseSnapshot,
            'Bounce the Chime off a wall! Rewound with chimes restored.',
          );
        }

        if (!movedOffPlayer) {
          return rewindOutcome(
            4,
            baseSnapshot,
            'Too close to the wall — aim down an open corridor! Rewound with chimes restored.',
          );
        }

        return rewindOutcome(
          4,
          baseSnapshot,
          'Too far for the hunter to hear! Aim at the east wall in the upper hall. Rewound with chimes restored.',
        );
      }

      if (result.state.chimes === 0) {
        return rewindOutcome(
          4,
          baseSnapshot,
          'Out of chimes — rewound with chimes restored.',
        );
      }

      return {
        stepIndex: 4,
        advanced: false,
        completed: false,
        rewound: false,
        state: result.state,
        stepSnapshot: cloneTutorialSnapshot(baseSnapshot),
        feedback: null,
      };
    }

    case 5: {
      if (result.outcome === 'won') {
        return advanceOutcome(5, true, result.state, 'Training complete! Exit reached.');
      }

      return {
        stepIndex: 5,
        advanced: false,
        completed: false,
        rewound: false,
        state: result.state,
        stepSnapshot: cloneTutorialSnapshot(baseSnapshot),
        feedback: null,
      };
    }

    default:
      return {
        stepIndex: safeStep,
        advanced: false,
        completed: false,
        rewound: false,
        state: result.state,
        stepSnapshot: cloneTutorialSnapshot(baseSnapshot),
        feedback: null,
      };
  }
}

export function getTutorialHighlightTiles(stepIndex: number, state: GameState): Coord[] {
  switch (stepIndex) {
    case 1: {
      const [px, py] = state.player;
      const rightX = px + 1;
      if (state.tiles[py]?.[rightX] && !state.tiles[py][rightX].wall) {
        return [[rightX, py]];
      }
      const fallback: Coord[] = [];
      for (const [dx, dy] of [
        [1, 0],
        [0, 1],
        [-1, 0],
        [0, -1],
      ] as const) {
        const tx = px + dx;
        const ty = py + dy;
        if (state.tiles[ty]?.[tx] && !state.tiles[ty][tx].wall) {
          fallback.push([tx, ty]);
        }
      }
      return fallback;
    }
    case 2:
      return [[state.player[0], state.player[1]]];
    case 3: {
      const moss: Coord[] = [];
      for (let y = 0; y < state.height; y++) {
        for (let x = 0; x < state.width; x++) {
          if (!state.tiles[y][x].wall && state.tiles[y][x].surface === 'moss') {
            moss.push([x, y]);
          }
        }
      }
      return moss;
    }
    case 4: {
      const [px, py] = state.player;
      // Highlight east wall [10, py] once player reaches north-hall launch lane (range 1..4)
      if (px >= 6 && px <= 9 && py >= 1 && py <= 3) {
        return [[10, py]];
      }
      return [[6, 2]];
    }
    case 5:
      return [[state.exit[0], state.exit[1]]];
    default:
      return [];
  }
}
