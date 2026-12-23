import {
  applyChalkErasure,
  collectHeardHunters,
  computeSonarReveal,
  resolveChimeThrow,
} from './acoustics';
import {
  bfsNextStep,
  hasCardinalLos,
  hasLineOfSight,
  inBounds,
  parseSectorGrid,
} from './grid';
import type {
  AlertStatus,
  Coord,
  GameState,
  Hunter,
  SectorDef,
  Surface,
  Tile,
  TurnAction,
  TurnResult,
} from './types';

const SPAWN_REVEAL_RADIUS = 2.6;
const EXIT_BEARING_WAVE_RADIUS = 2.2;
const BASE_PING_RADIUS = 6.5;
const CHIME_NOISE_RADIUS = 7.5;
const STONE_STEP_NOISE = 1.5;
const GLASS_STEP_NOISE = 3.0;
const MOSS_STEP_NOISE = 0;
const ALERT_DURATION = 8;
const PATROL_CARDINAL_SIGHT = 2;
const ALERT_LOS_SIGHT = 3;
const HUNTER_FOOTSTEP_CUE_RADIUS = 3.6;
const HUNTER_FOOTSTEP_WAVE_RADIUS = 1.6;
const WALL_BUMP_ALPHA = 0.55;

const NOISE_PRIORITY = {
  step: 1,
  ping: 2,
  chime: 3,
} as const;

function sameCoord(a: Coord, b: Coord): boolean {
  return a[0] === b[0] && a[1] === b[1];
}

function cloneCoord(c: Coord): Coord {
  return [c[0], c[1]];
}

function cloneTiles(tiles: Tile[][]): Tile[][] {
  return tiles.map((row) => row.map((tile) => ({ ...tile })));
}

function cloneHunter(hunter: Hunter): Hunter {
  return {
    ...hunter,
    pos: cloneCoord(hunter.pos),
    prevPos: cloneCoord(hunter.prevPos),
    patrolPath: hunter.patrolPath.map(cloneCoord),
    target: hunter.target ? cloneCoord(hunter.target) : null,
  };
}

function cloneGameState(state: GameState): GameState {
  return {
    ...state,
    tiles: cloneTiles(state.tiles),
    player: cloneCoord(state.player),
    prevPlayer: cloneCoord(state.prevPlayer),
    spawn: cloneCoord(state.spawn),
    exit: cloneCoord(state.exit),
    hunters: state.hunters.map(cloneHunter),
    waves: [],
    lastChimeLanding: state.lastChimeLanding ? cloneCoord(state.lastChimeLanding) : null,
    lastNoiseOrigin: state.lastNoiseOrigin ? cloneCoord(state.lastNoiseOrigin) : null,
  };
}

function computeAlertStatus(hunters: Hunter[]): AlertStatus {
  if (hunters.some((h) => h.state === 'chase')) {
    return 'alerted';
  }
  if (hunters.some((h) => h.state === 'investigate')) {
    return 'investigating';
  }
  return 'quiet';
}

function canHunterSpotPlayer(tiles: Tile[][], hunter: Hunter, player: Coord): boolean {
  const [hx, hy] = hunter.pos;
  const [px, py] = player;
  const manhattan = Math.abs(px - hx) + Math.abs(py - hy);

  if (manhattan <= 1) {
    return true;
  }

  if (hunter.state === 'patrol') {
    return manhattan <= PATROL_CARDINAL_SIGHT && hasCardinalLos(tiles, hunter.pos, player);
  }

  return Math.hypot(px - hx, py - hy) <= ALERT_LOS_SIGHT && hasLineOfSight(tiles, hunter.pos, player);
}

function applySoundToHunters(
  state: GameState,
  heardIds: number[],
  origin: Coord,
  priority: number,
): void {
  if (heardIds.length === 0) {
    return;
  }
  const heardSet = new Set(heardIds);

  for (const hunter of state.hunters) {
    if (!heardSet.has(hunter.id) || hunter.state === 'chase') {
      continue;
    }
    if (hunter.state === 'patrol' || priority >= hunter.lastSoundPriority) {
      hunter.state = 'investigate';
      hunter.target = cloneCoord(origin);
      hunter.alertTurns = ALERT_DURATION;
      hunter.lastSoundPriority = priority;
    }
  }
}

function advancePatrolStep(tiles: Tile[][], hunter: Hunter): void {
  const pathLen = hunter.patrolPath.length;
  if (
    pathLen === 0 ||
    (pathLen === 1 && sameCoord(hunter.pos, hunter.patrolPath[0]))
  ) {
    return;
  }

  let nextIdx = pathLen === 1 ? 0 : (hunter.patrolIndex + 1) % pathLen;
  if (pathLen > 1 && sameCoord(hunter.pos, hunter.patrolPath[nextIdx])) {
    hunter.patrolIndex = nextIdx;
    nextIdx = (nextIdx + 1) % pathLen;
  }

  const waypoint = hunter.patrolPath[nextIdx];
  const step = bfsNextStep(tiles, hunter.pos, waypoint);
  if (step) {
    hunter.pos = step;
    if (sameCoord(hunter.pos, waypoint)) {
      hunter.patrolIndex = nextIdx;
    }
  }
}

function advanceHunters(state: GameState): number {
  for (const hunter of state.hunters) {
    hunter.prevPos = cloneCoord(hunter.pos);

    if (canHunterSpotPlayer(state.tiles, hunter, state.player)) {
      hunter.state = 'chase';
      hunter.target = cloneCoord(state.player);
      hunter.alertTurns = ALERT_DURATION;
    } else if (hunter.state === 'chase') {
      hunter.state = 'investigate';
      hunter.lastSoundPriority = NOISE_PRIORITY.step;
    }

    if (hunter.state === 'chase' && hunter.target) {
      const step = bfsNextStep(state.tiles, hunter.pos, hunter.target);
      if (step) {
        hunter.pos = step;
      }
    } else if (hunter.state === 'investigate') {
      if (hunter.target) {
        const step = bfsNextStep(state.tiles, hunter.pos, hunter.target);
        if (step) {
          hunter.pos = step;
        }
      }
      hunter.alertTurns = Math.max(0, hunter.alertTurns - 1);
    } else {
      advancePatrolStep(state.tiles, hunter);
    }

    if (sameCoord(hunter.pos, state.player)) {
      state.status = 'lost';
      hunter.state = 'chase';
      hunter.revealAlpha = 1;
      state.alertStatus = 'alerted';
      return 0;
    }

    if (canHunterSpotPlayer(state.tiles, hunter, state.player)) {
      hunter.state = 'chase';
      hunter.target = cloneCoord(state.player);
      hunter.alertTurns = ALERT_DURATION;
    } else if (hunter.state === 'investigate') {
      const reachedOrigin = hunter.target !== null && sameCoord(hunter.pos, hunter.target);
      if (reachedOrigin || hunter.alertTurns <= 0) {
        hunter.state = 'patrol';
        hunter.target = null;
        hunter.alertTurns = 0;
        hunter.lastSoundPriority = 0;
      }
    }

    const distToPlayer = Math.hypot(
      hunter.pos[0] - state.player[0],
      hunter.pos[1] - state.player[1],
    );
    if (distToPlayer <= HUNTER_FOOTSTEP_CUE_RADIUS) {
      state.waves.push({
        origin: cloneCoord(hunter.pos),
        radius: 0,
        maxRadius: HUNTER_FOOTSTEP_WAVE_RADIUS,
        kind: 'hunter',
        progress: 0,
        loud: false,
      });
    }
  }

  const erasedTiles = applyChalkErasure(state);
  state.alertStatus = computeAlertStatus(state.hunters);
  return erasedTiles;
}

function getStepNoiseRadius(surface: Surface): number {
  switch (surface) {
    case 'moss':
      return MOSS_STEP_NOISE;
    case 'glass':
      return GLASS_STEP_NOISE;
    case 'stone':
      return STONE_STEP_NOISE;
  }
}

export function createGameState(sector: SectorDef): GameState {
  const parsed = parseSectorGrid(sector.grid);

  const hunters: Hunter[] = sector.hunters.map((def, index) => {
    if (def.patrolPath.length === 0) {
      throw new Error(`Hunter ${index} patrolPath cannot be empty`);
    }
    const start = cloneCoord(def.patrolPath[0]);
    return {
      id: index,
      pos: start,
      prevPos: cloneCoord(start),
      state: 'patrol',
      patrolPath: def.patrolPath.map(cloneCoord),
      patrolIndex: 0,
      target: null,
      alertTurns: 0,
      lastSoundPriority: 0,
      revealAlpha: 0,
    };
  });

  const state: GameState = {
    sectorId: sector.id,
    width: parsed.width,
    height: parsed.height,
    tiles: parsed.tiles,
    player: cloneCoord(parsed.spawn),
    prevPlayer: cloneCoord(parsed.spawn),
    spawn: cloneCoord(parsed.spawn),
    exit: cloneCoord(parsed.exit),
    hunters,
    chimes: sector.chimes,
    steps: 0,
    pings: 0,
    turn: 0,
    status: 'playing',
    alertStatus: 'quiet',
    waves: [],
    lastChimeLanding: null,
    lastNoiseOrigin: null,
  };

  computeSonarReveal(state, state.spawn, SPAWN_REVEAL_RADIUS, false);

  state.waves.push(
    {
      origin: cloneCoord(state.spawn),
      radius: 0,
      maxRadius: SPAWN_REVEAL_RADIUS,
      kind: 'spawn',
      progress: 0,
      loud: false,
    },
    {
      origin: cloneCoord(state.exit),
      radius: 0,
      maxRadius: EXIT_BEARING_WAVE_RADIUS,
      kind: 'exit-bearing',
      progress: 0,
      loud: false,
    },
  );

  return state;
}

export function stepTurn(state: GameState, action: TurnAction): TurnResult {
  const next = cloneGameState(state);

  if (state.status !== 'playing') {
    return {
      state: next,
      consumedTurn: false,
      bumpedWall: false,
      bumpedCoord: null,
      steppedSurface: null,
      emittedNoiseRadius: 0,
      chimeResult: null,
      heardHunters: [],
      erasedTiles: 0,
      outcome: state.status,
    };
  }

  let steppedSurface: Surface | null = null;
  let emittedNoiseRadius = 0;
  let chimeResult: TurnResult['chimeResult'] = null;
  let heardHunters: number[] = [];

  if (action.type === 'step') {
    const [dx, dy] = action.dir;
    if (
      !Number.isInteger(dx) ||
      !Number.isInteger(dy) ||
      Math.abs(dx) + Math.abs(dy) !== 1
    ) {
      throw new Error('Step direction must be a cardinal unit vector');
    }

    const nx = next.player[0] + dx;
    const ny = next.player[1] + dy;

    if (!inBounds(next, nx, ny) || next.tiles[ny][nx].wall) {
      let bumpedCoord: Coord | null = null;
      if (inBounds(next, nx, ny)) {
        const wallTile = next.tiles[ny][nx];
        wallTile.chalkMemory = true;
        wallTile.revealAlpha = Math.max(wallTile.revealAlpha, WALL_BUMP_ALPHA);
        bumpedCoord = [nx, ny];
      }

      return {
        state: next,
        consumedTurn: false,
        bumpedWall: true,
        bumpedCoord,
        steppedSurface: null,
        emittedNoiseRadius: 0,
        chimeResult: null,
        heardHunters: [],
        erasedTiles: 0,
        outcome: 'playing',
      };
    }

    next.prevPlayer = cloneCoord(next.player);
    next.player = [nx, ny];
    next.steps += 1;
    next.turn += 1;

    const tile = next.tiles[ny][nx];
    steppedSurface = tile.surface;

    if (sameCoord(next.player, next.exit)) {
      next.status = 'won';
      tile.chalkMemory = true;
      tile.revealAlpha = 1;
      return {
        state: next,
        consumedTurn: true,
        bumpedWall: false,
        bumpedCoord: null,
        steppedSurface,
        emittedNoiseRadius: 0,
        chimeResult: null,
        heardHunters: [],
        erasedTiles: 0,
        outcome: 'won',
      };
    }

    const steppedOnHunter = next.hunters.find((h) => sameCoord(h.pos, next.player));
    if (steppedOnHunter) {
      next.status = 'lost';
      steppedOnHunter.state = 'chase';
      steppedOnHunter.revealAlpha = 1;
      next.alertStatus = 'alerted';
      return {
        state: next,
        consumedTurn: true,
        bumpedWall: false,
        bumpedCoord: null,
        steppedSurface,
        emittedNoiseRadius: 0,
        chimeResult: null,
        heardHunters: [],
        erasedTiles: 0,
        outcome: 'lost',
      };
    }

    emittedNoiseRadius = getStepNoiseRadius(steppedSurface);
    if (emittedNoiseRadius > 0) {
      next.lastNoiseOrigin = cloneCoord(next.player);
      next.waves.push({
        origin: cloneCoord(next.player),
        radius: 0,
        maxRadius: emittedNoiseRadius,
        kind: 'step',
        progress: 0,
        loud: false,
      });
      heardHunters = collectHeardHunters(next, next.player, emittedNoiseRadius, 'step');
      applySoundToHunters(next, heardHunters, next.player, NOISE_PRIORITY.step);
    }
  } else if (action.type === 'ping') {
    next.prevPlayer = cloneCoord(next.player);
    next.pings += 1;
    next.turn += 1;

    const standingSurface = next.tiles[next.player[1]][next.player[0]].surface;
    emittedNoiseRadius =
      standingSurface === 'glass' ? BASE_PING_RADIUS * 2 : BASE_PING_RADIUS;

    computeSonarReveal(next, next.player, emittedNoiseRadius, true);
    next.lastNoiseOrigin = cloneCoord(next.player);
    next.waves.push({
      origin: cloneCoord(next.player),
      radius: 0,
      maxRadius: emittedNoiseRadius,
      kind: 'ping',
      progress: 0,
      loud: true,
    });
    heardHunters = collectHeardHunters(next, next.player, emittedNoiseRadius, 'ping');
    applySoundToHunters(next, heardHunters, next.player, NOISE_PRIORITY.ping);
  } else if (action.type === 'chime') {
    if (next.chimes <= 0) {
      return {
        state: next,
        consumedTurn: false,
        bumpedWall: false,
        bumpedCoord: null,
        steppedSurface: null,
        emittedNoiseRadius: 0,
        chimeResult: null,
        heardHunters: [],
        erasedTiles: 0,
        outcome: 'playing',
      };
    }

    chimeResult = resolveChimeThrow(next, action.dir, action.distance);
    next.prevPlayer = cloneCoord(next.player);
    next.chimes -= 1;
    next.turn += 1;
    next.lastChimeLanding = cloneCoord(chimeResult.landing);
    next.lastNoiseOrigin = cloneCoord(chimeResult.landing);
    emittedNoiseRadius = CHIME_NOISE_RADIUS;

    next.waves.push({
      origin: cloneCoord(chimeResult.landing),
      radius: 0,
      maxRadius: CHIME_NOISE_RADIUS,
      kind: 'chime',
      progress: 0,
      loud: true,
    });
    heardHunters = collectHeardHunters(
      next,
      chimeResult.landing,
      CHIME_NOISE_RADIUS,
      'chime',
    );
    applySoundToHunters(next, heardHunters, chimeResult.landing, NOISE_PRIORITY.chime);
  } else if (action.type === 'wait') {
    next.prevPlayer = cloneCoord(next.player);
    next.steps += 1;
    next.turn += 1;
  }

  const erasedTiles = advanceHunters(next);

  return {
    state: next,
    consumedTurn: true,
    bumpedWall: false,
    bumpedCoord: null,
    steppedSurface,
    emittedNoiseRadius,
    chimeResult,
    heardHunters,
    erasedTiles,
    outcome: next.status,
  };
}

export function scoreSector(steps: number, pings: number): number {
  return steps + pings * 2;
}

export function evaluateStars(score: number, par3: number, par2: number): 1 | 2 | 3 {
  if (score <= par3) {
    return 3;
  }
  if (score <= par2) {
    return 2;
  }
  return 1;
}
