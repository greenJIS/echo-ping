import type { Coord, Surface, Tile } from './types';

export type GridSource = Tile[][] | { tiles: Tile[][]; width?: number; height?: number };

export interface ParsedSectorGrid {
  width: number;
  height: number;
  tiles: Tile[][];
  spawn: Coord;
  exit: Coord;
}

const CARDINAL_DIRS: readonly Coord[] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

function extractTiles(source: GridSource): Tile[][] {
  return Array.isArray(source) ? source : source.tiles;
}

function isTileRemembered(tile: Tile): boolean {
  return tile.chalkMemory || tile.revealAlpha > 0.05;
}

export function parseSectorGrid(grid: string[]): ParsedSectorGrid {
  if (grid.length === 0) {
    throw new Error('Sector grid cannot be empty');
  }

  const height = grid.length;
  const width = grid.reduce((max, row) => Math.max(max, row.length), 0);
  if (width === 0) {
    throw new Error('Sector grid rows cannot be empty');
  }

  let spawn: Coord | null = null;
  let exit: Coord | null = null;
  const tiles: Tile[][] = [];

  for (let y = 0; y < height; y++) {
    const rowStr = grid[y] ?? '';
    const row: Tile[] = [];

    for (let x = 0; x < width; x++) {
      const ch = rowStr[x] ?? '#';
      let wall = false;
      let surface: Surface = 'stone';
      let isExit = false;

      switch (ch) {
        case '#':
          wall = true;
          break;
        case '.':
          break;
        case 'm':
          surface = 'moss';
          break;
        case 'g':
          surface = 'glass';
          break;
        case 'S':
          spawn = [x, y];
          break;
        case 'E':
          isExit = true;
          exit = [x, y];
          break;
        default:
          throw new Error(`Unknown sector tile character '${ch}' at (${x}, ${y})`);
      }

      row.push({
        x,
        y,
        wall,
        surface,
        exit: isExit,
        revealAlpha: 0,
        chalkMemory: false,
      });
    }

    tiles.push(row);
  }

  if (!spawn) {
    throw new Error('Sector grid is missing spawn tile (S)');
  }
  if (!exit) {
    throw new Error('Sector grid is missing exit tile (E)');
  }

  return { width, height, tiles, spawn, exit };
}

export function inBounds(state: GridSource, x: number, y: number): boolean {
  const tiles = extractTiles(state);
  return (
    Number.isInteger(x) &&
    Number.isInteger(y) &&
    y >= 0 &&
    y < tiles.length &&
    x >= 0 &&
    x < (tiles[y]?.length ?? 0)
  );
}

export function isWalkable(state: GridSource, x: number, y: number): boolean {
  if (!inBounds(state, x, y)) {
    return false;
  }
  const tiles = extractTiles(state);
  return !tiles[y][x].wall;
}

function findBfsNextStep(
  tiles: Tile[][],
  from: Coord,
  to: Coord,
  canEnter: (tile: Tile) => boolean,
): Coord | null {
  const [fx, fy] = from;
  const [tx, ty] = to;

  if (fx === tx && fy === ty) {
    return null;
  }
  if (!inBounds(tiles, fx, fy) || !inBounds(tiles, tx, ty)) {
    return null;
  }
  if (tiles[fy][fx].wall || !canEnter(tiles[ty][tx])) {
    return null;
  }

  const height = tiles.length;
  const width = tiles[0]?.length ?? 0;
  const visited = new Uint8Array(width * height);
  const firstStep = new Array<Coord | null>(width * height).fill(null);

  const key = (x: number, y: number): number => y * width + x;
  visited[key(fx, fy)] = 1;

  const queue: Coord[] = [[fx, fy]];
  let head = 0;

  while (head < queue.length) {
    const [cx, cy] = queue[head++];
    const currentStep = firstStep[key(cx, cy)];

    for (const [dx, dy] of CARDINAL_DIRS) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (!inBounds(tiles, nx, ny)) {
        continue;
      }

      const nKey = key(nx, ny);
      if (visited[nKey]) {
        continue;
      }

      const tile = tiles[ny][nx];
      if (!canEnter(tile)) {
        continue;
      }

      const step: Coord = currentStep ?? [nx, ny];
      if (nx === tx && ny === ty) {
        return step;
      }

      visited[nKey] = 1;
      firstStep[nKey] = step;
      queue.push([nx, ny]);
    }
  }

  return null;
}

export function bfsNextStep(tiles: Tile[][], from: Coord, to: Coord): Coord | null {
  return findBfsNextStep(tiles, from, to, (tile) => !tile.wall);
}

export function rememberedBfsNextStep(tiles: Tile[][], from: Coord, to: Coord): Coord | null {
  return findBfsNextStep(tiles, from, to, (tile) => !tile.wall && isTileRemembered(tile));
}

export function hasCardinalLos(tiles: Tile[][], a: Coord, b: Coord): boolean {
  const [ax, ay] = a;
  const [bx, by] = b;

  if (!inBounds(tiles, ax, ay) || !inBounds(tiles, bx, by)) {
    return false;
  }
  if (tiles[ay][ax].wall) {
    return false;
  }
  if (ax !== bx && ay !== by) {
    return false;
  }
  if (ax === bx && ay === by) {
    return true;
  }

  const dx = Math.sign(bx - ax);
  const dy = Math.sign(by - ay);
  let cx = ax + dx;
  let cy = ay + dy;

  while (cx !== bx || cy !== by) {
    if (tiles[cy][cx].wall) {
      return false;
    }
    cx += dx;
    cy += dy;
  }

  return true;
}

export function hasLineOfSight(tiles: Tile[][], a: Coord, b: Coord): boolean {
  const [ax, ay] = a;
  const [bx, by] = b;

  if (!inBounds(tiles, ax, ay) || !inBounds(tiles, bx, by)) {
    return false;
  }
  if (tiles[ay][ax].wall) {
    return false;
  }
  if (ax === bx && ay === by) {
    return true;
  }

  // Canonical endpoint order keeps floor-to-floor LOS symmetric while allowing wall-face target `b`
  const swap = ax > bx || (ax === bx && ay > by);
  const start = swap ? b : a;
  const end = swap ? a : b;

  let cx = start[0];
  let cy = start[1];
  const ex = end[0];
  const ey = end[1];

  const dx = Math.abs(ex - cx);
  const dy = Math.abs(ey - cy);
  const sx = cx < ex ? 1 : -1;
  const sy = cy < ey ? 1 : -1;
  let err = dx - dy;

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

    // Prevent diagonal sight from squeezing between two solid adjacent walls
    if (steppedX && steppedY) {
      if (tiles[prevY][cx].wall && tiles[cy][prevX].wall) {
        return false;
      }
    }

    const isOriginOrTarget =
      (cx === ax && cy === ay) || (cx === bx && cy === by);
    if (!isOriginOrTarget && tiles[cy][cx].wall) {
      return false;
    }
  }

  return true;
}

export function acousticBfsDistance(
  tiles: Tile[][],
  from: Coord,
  to: Coord,
  maxDist: number,
): number | null {
  if (maxDist < 0) {
    return null;
  }
  const [fx, fy] = from;
  const [tx, ty] = to;

  if (!inBounds(tiles, fx, fy) || !inBounds(tiles, tx, ty)) {
    return null;
  }
  if (tiles[fy][fx].wall || tiles[ty][tx].wall) {
    return null;
  }
  if (fx === tx && fy === ty) {
    return 0;
  }

  const directDist = Math.hypot(tx - fx, ty - fy);
  if (directDist <= maxDist && hasLineOfSight(tiles, from, to)) {
    return directDist;
  }

  const maxSteps = Math.floor(maxDist);
  if (maxSteps < 1) {
    return null;
  }

  const height = tiles.length;
  const width = tiles[0]?.length ?? 0;
  const visited = new Uint8Array(width * height);
  const key = (x: number, y: number): number => y * width + x;

  visited[key(fx, fy)] = 1;
  const queue: Array<{ x: number; y: number; dist: number }> = [{ x: fx, y: fy, dist: 0 }];
  let head = 0;

  while (head < queue.length) {
    const curr = queue[head++];
    if (curr.dist >= maxSteps) {
      continue;
    }

    const nextDist = curr.dist + 1;
    for (const [dx, dy] of CARDINAL_DIRS) {
      const nx = curr.x + dx;
      const ny = curr.y + dy;
      if (!inBounds(tiles, nx, ny) || tiles[ny][nx].wall) {
        continue;
      }

      if (nx === tx && ny === ty) {
        return nextDist;
      }

      const nKey = key(nx, ny);
      if (visited[nKey]) {
        continue;
      }
      visited[nKey] = 1;
      queue.push({ x: nx, y: ny, dist: nextDist });
    }
  }

  return null;
}
