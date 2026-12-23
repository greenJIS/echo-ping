import {
  acousticBfsDistance,
  hasLineOfSight,
  inBounds,
  isWalkable,
} from './grid';
import type { ChimeThrowResult, Coord, GameState, Tile } from './types';

const WALL_BOUNCE_ALPHA = 0.55;
const CHALK_ERASURE_RADIUS = 2;
const CHIME_MIN_DISTANCE = 1;
const CHIME_MAX_DISTANCE = 4;

interface RayWallHit {
  x: number;
  y: number;
}

function traceWallCrossings(tiles: Tile[][], origin: Coord, target: Coord): RayWallHit[] {
  const [ax, ay] = origin;
  const [bx, by] = target;

  const swap = ax > bx || (ax === bx && ay > by);
  const start = swap ? target : origin;
  const end = swap ? origin : target;

  let cx = start[0];
  let cy = start[1];
  const ex = end[0];
  const ey = end[1];

  const dx = Math.abs(ex - cx);
  const dy = Math.abs(ey - cy);
  const sx = cx < ex ? 1 : -1;
  const sy = cy < ey ? 1 : -1;
  let err = dx - dy;

  const hits: RayWallHit[] = [];

  while (cx !== ex || cy !== ey) {
    const prevX = cx;
    const prevY = cy;
    const e2 = 2 * err;

    let steppedX = false;
    let steppedY = false;

    if (e2 > -dy) {
      err -= dy;
      cx += sx;
      steppedX = true;
    }
    if (e2 < dx) {
      err += dx;
      cy += sy;
      steppedY = true;
    }

    if (steppedX && steppedY) {
      if (tiles[prevY][cx].wall && tiles[cy][prevX].wall) {
        hits.push({ x: (prevX + cx) / 2, y: (prevY + cy) / 2 });
      }
    }

    const isOriginOrTarget =
      (cx === ax && cy === ay) || (cx === bx && cy === by);
    if (!isOriginOrTarget && tiles[cy][cx].wall) {
      hits.push({ x: cx, y: cy });
    }

    if (hits.length > 1) {
      return hits;
    }
  }

  return hits;
}

function canHearLoudSound(
  tiles: Tile[][],
  origin: Coord,
  target: Coord,
  radius: number,
): boolean {
  const [ox, oy] = origin;
  const [tx, ty] = target;

  if (!inBounds(tiles, tx, ty) || tiles[ty][tx].wall) {
    return false;
  }

  const directDist = Math.hypot(tx - ox, ty - oy);
  if (directDist > radius) {
    return false;
  }
  if (ox === tx && oy === ty) {
    return true;
  }
  if (hasLineOfSight(tiles, origin, target)) {
    return true;
  }

  const wallHits = traceWallCrossings(tiles, origin, target);
  if (wallHits.length !== 1) {
    return false;
  }

  const wallDist = Math.hypot(wallHits[0].x - ox, wallHits[0].y - oy);
  const effectiveMaxDist = wallDist + (radius - wallDist) * 0.5;
  return directDist <= effectiveMaxDist;
}

export function computeSonarReveal(
  state: GameState,
  origin: Coord,
  radius: number,
  loud: boolean,
): Coord[] {
  const [ox, oy] = origin;
  if (radius < 0 || !inBounds(state, ox, oy)) {
    return [];
  }

  const maxR = Math.ceil(radius);
  const minY = Math.max(0, oy - maxR);
  const maxY = Math.min(state.tiles.length - 1, oy + maxR);
  const floorAlpha = loud ? 1 : 0.7;
  const revealed: Coord[] = [];

  for (let y = minY; y <= maxY; y++) {
    const rowWidth = state.tiles[y]?.length ?? 0;
    const minX = Math.max(0, ox - maxR);
    const maxX = Math.min(rowWidth - 1, ox + maxR);

    for (let x = minX; x <= maxX; x++) {
      if (Math.hypot(x - ox, y - oy) > radius) {
        continue;
      }
      if (!hasLineOfSight(state.tiles, origin, [x, y])) {
        continue;
      }

      const tile = state.tiles[y][x];
      const nextAlpha = tile.wall ? WALL_BOUNCE_ALPHA : floorAlpha;
      tile.revealAlpha = Math.max(tile.revealAlpha, nextAlpha);
      tile.chalkMemory = true;
      revealed.push([x, y]);
    }
  }

  for (const hunter of state.hunters) {
    const [hx, hy] = hunter.pos;
    if (
      Math.hypot(hx - ox, hy - oy) <= radius &&
      hasLineOfSight(state.tiles, origin, hunter.pos)
    ) {
      hunter.revealAlpha = Math.max(hunter.revealAlpha, floorAlpha);
    }
  }

  return revealed;
}

export function applyChalkErasure(state: GameState): number {
  let erased = 0;

  for (const hunter of state.hunters) {
    const [hx, hy] = hunter.pos;

    for (let dy = -CHALK_ERASURE_RADIUS; dy <= CHALK_ERASURE_RADIUS; dy++) {
      const maxDx = CHALK_ERASURE_RADIUS - Math.abs(dy);
      for (let dx = -maxDx; dx <= maxDx; dx++) {
        const nx = hx + dx;
        const ny = hy + dy;
        if (!inBounds(state, nx, ny)) {
          continue;
        }

        const tile = state.tiles[ny][nx];
        if (tile.chalkMemory) {
          tile.chalkMemory = false;
          erased++;
        }
      }
    }
  }

  return erased;
}

export function resolveChimeThrow(
  state: GameState,
  dir: Coord,
  distance: number,
): ChimeThrowResult {
  const [dx, dy] = dir;
  if (
    !Number.isInteger(dx) ||
    !Number.isInteger(dy) ||
    Math.abs(dx) + Math.abs(dy) !== 1
  ) {
    throw new Error('Chime throw direction must be a cardinal unit vector');
  }

  const steps = Math.max(
    CHIME_MIN_DISTANCE,
    Math.min(CHIME_MAX_DISTANCE, Math.floor(distance)),
  );
  let [cx, cy] = state.player;
  const trail: Coord[] = [[cx, cy]];
  let bounced = false;

  for (let step = 1; step <= steps; step++) {
    const nx = cx + dx;
    const ny = cy + dy;
    if (!isWalkable(state, nx, ny)) {
      bounced = true;
      break;
    }
    cx = nx;
    cy = ny;
    trail.push([cx, cy]);
  }

  return {
    landing: [cx, cy],
    bounced,
    trail,
  };
}

export function collectHeardHunters(
  state: GameState,
  origin: Coord,
  radius: number,
  kind: 'step' | 'ping' | 'chime',
): number[] {
  const [ox, oy] = origin;
  if (radius < 0 || !inBounds(state, ox, oy) || state.tiles[oy][ox].wall) {
    return [];
  }

  const heard: number[] = [];

  for (const hunter of state.hunters) {
    if (kind === 'step') {
      if (acousticBfsDistance(state.tiles, origin, hunter.pos, radius) !== null) {
        heard.push(hunter.id);
      }
    } else if (canHearLoudSound(state.tiles, origin, hunter.pos, radius)) {
      heard.push(hunter.id);
    }
  }

  return heard;
}
