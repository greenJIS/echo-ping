import { bfsNextStep, isWalkable, parseSectorGrid } from './grid';
import type { Coord, HunterSpawnDef, SectorBadge, SectorDef, Tile } from './types';

export type { SectorBadge } from './types';

const CARDINAL_DIRS: readonly Coord[] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

export interface ProceduralTierConfig {
  width: number;
  height: number;
  hunters: number;
  chimes: number;
  badge: SectorBadge;
  mossRatio: number;
  glassRatio: number;
}

const DAILY_TIERS: readonly ProceduralTierConfig[] = [
  { width: 11, height: 9, hunters: 1, chimes: 1, badge: 'STONE', mossRatio: 0.12, glassRatio: 0.06 },
  { width: 12, height: 9, hunters: 1, chimes: 2, badge: 'MOSS', mossRatio: 0.16, glassRatio: 0.08 },
  { width: 13, height: 10, hunters: 2, chimes: 2, badge: 'GLASS', mossRatio: 0.14, glassRatio: 0.14 },
  { width: 14, height: 10, hunters: 2, chimes: 2, badge: 'HUNTERS', mossRatio: 0.16, glassRatio: 0.14 },
  { width: 15, height: 11, hunters: 3, chimes: 3, badge: 'GAUNTLET', mossRatio: 0.18, glassRatio: 0.16 },
];

const DAILY_SECTOR_NAMES: readonly string[] = [
  'Echo Hollow',
  'Whispering Seam',
  'Shatter Drift',
  'Twin Vigil',
  'Deep Resonance',
  'Velvet Vault',
  'Crystal Vein',
  'Silent Crossing',
  'Chalk Spire',
  'Listening Rift',
];

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

export function getUtcDateKey(date: Date = new Date()): string {
  const year = date.getUTCFullYear();
  const month = pad2(date.getUTCMonth() + 1);
  const day = pad2(date.getUTCDate());
  return `${year}-${month}-${day}`;
}

export function hashUtcDate(dateKey: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < dateKey.length; i++) {
    hash ^= dateKey.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng: () => number, minInclusive: number, maxInclusive: number): number {
  return minInclusive + Math.floor(rng() * (maxInclusive - minInclusive + 1));
}

function shuffleInPlace<T>(items: T[], rng: () => number): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = items[i];
    items[i] = items[j];
    items[j] = tmp;
  }
  return items;
}

function manhattan(a: Coord, b: Coord): number {
  return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
}

function buildAnchorAxis(limit: number): number[] {
  const anchors: number[] = [];
  for (let v = 1; v <= limit - 2; v += 2) {
    anchors.push(v);
  }
  const maxInner = limit - 2;
  if (anchors[anchors.length - 1] !== maxInner) {
    anchors.push(maxInner);
  }
  return anchors;
}

function carveSegment(
  chars: string[][],
  ax: number,
  ay: number,
  bx: number,
  by: number,
): void {
  let x = ax;
  let y = ay;
  chars[y][x] = '.';
  while (x !== bx) {
    x += Math.sign(bx - x);
    chars[y][x] = '.';
  }
  while (y !== by) {
    y += Math.sign(by - y);
    chars[y][x] = '.';
  }
}

function ensureMinDegreeTwo(
  chars: string[][],
  origin: Coord,
  anchorTargets: Coord[],
): void {
  let openCount = CARDINAL_DIRS.filter(
    ([dx, dy]) => chars[origin[1] + dy]?.[origin[0] + dx] === '.',
  ).length;
  if (openCount >= 2) {
    return;
  }

  for (const [tx, ty] of anchorTargets) {
    const stepX = origin[0] + Math.sign(tx - origin[0]);
    const stepY = origin[1] + Math.sign(ty - origin[1]);
    if (chars[stepY]?.[stepX] === '#') {
      carveSegment(chars, origin[0], origin[1], tx, ty);
      openCount += 1;
      if (openCount >= 2) {
        return;
      }
    }
  }
}

function carveCavernLayout(
  width: number,
  height: number,
  rng: () => number,
): { chars: string[][]; spawn: Coord; exit: Coord } {
  const chars: string[][] = Array.from({ length: height }, () =>
    Array.from({ length: width }, () => '#'),
  );

  const xs = buildAnchorAxis(width);
  const ys = buildAnchorAxis(height);
  const cols = xs.length;
  const rows = ys.length;

  const visited = Array.from({ length: rows }, () => new Uint8Array(cols));
  const startIx = 0;
  const startIy = randInt(rng, 0, rows - 1);
  visited[startIy][startIx] = 1;
  chars[ys[startIy]][xs[startIx]] = '.';

  const stack: Array<[number, number]> = [[startIx, startIy]];
  while (stack.length > 0) {
    const [cx, cy] = stack[stack.length - 1];
    const neighbors = shuffleInPlace(
      [
        [cx + 1, cy],
        [cx - 1, cy],
        [cx, cy + 1],
        [cx, cy - 1],
      ].filter(([nx, ny]) => nx >= 0 && nx < cols && ny >= 0 && ny < rows && !visited[ny][nx]),
      rng,
    );

    if (neighbors.length === 0) {
      stack.pop();
      continue;
    }

    const [nx, ny] = neighbors[0];
    visited[ny][nx] = 1;
    carveSegment(chars, xs[cx], ys[cy], xs[nx], ys[ny]);
    stack.push([nx, ny]);
  }

  // Add loops between adjacent anchors so stealth bypasses and chime flanks exist
  for (let iy = 0; iy < rows; iy++) {
    for (let ix = 0; ix < cols; ix++) {
      if (ix + 1 < cols && rng() < 0.38) {
        carveSegment(chars, xs[ix], ys[iy], xs[ix + 1], ys[iy]);
      }
      if (iy + 1 < rows && rng() < 0.38) {
        carveSegment(chars, xs[ix], ys[iy], xs[ix], ys[iy + 1]);
      }
    }
  }

  // Carve 2-3 small 2x2 rooms inside the interior for patrol loops and surface patches
  const roomCount = randInt(rng, 2, 3);
  for (let r = 0; r < roomCount; r++) {
    const rx = randInt(rng, 2, width - 4);
    const ry = randInt(rng, 1, height - 3);
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        chars[ry + dy][rx + dx] = '.';
      }
    }
  }

  const spawnY = ys[startIy];
  const exitChoices = ys.filter((y) => Math.abs(y - spawnY) >= 2);
  const exitY =
    exitChoices.length > 0
      ? exitChoices[randInt(rng, 0, exitChoices.length - 1)]
      : ys[randInt(rng, 0, rows - 1)];

  const spawn: Coord = [xs[0], spawnY];
  const exit: Coord = [xs[cols - 1], exitY];

  // Ensure both Spawn and Exit have at least 2 routes out (no single-corridor dead-end trap)
  const spawnIy = ys.indexOf(spawnY);
  const spawnTargets: Coord[] = [];
  if (cols >= 2) spawnTargets.push([xs[1], spawn[1]]);
  if (spawnIy > 0) spawnTargets.push([spawn[0], ys[spawnIy - 1]]);
  if (spawnIy + 1 < rows) spawnTargets.push([spawn[0], ys[spawnIy + 1]]);
  ensureMinDegreeTwo(chars, spawn, spawnTargets);

  const exitIy = ys.indexOf(exitY);
  const exitTargets: Coord[] = [];
  if (cols >= 2) exitTargets.push([xs[cols - 2], exit[1]]);
  if (exitIy > 0) exitTargets.push([exit[0], ys[exitIy - 1]]);
  if (exitIy + 1 < rows) exitTargets.push([exit[0], ys[exitIy + 1]]);
  ensureMinDegreeTwo(chars, exit, exitTargets);

  chars[spawn[1]][spawn[0]] = 'S';
  chars[exit[1]][exit[0]] = 'E';

  return { chars, spawn, exit };
}

function sprinkleSurfacePatches(
  chars: string[][],
  surfaceChar: 'm' | 'g',
  targetRatio: number,
  rng: () => number,
): void {
  const height = chars.length;
  const width = chars[0].length;
  const floorTiles: Coord[] = [];

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      if (chars[y][x] === '.') {
        floorTiles.push([x, y]);
      }
    }
  }

  const targetCount = Math.max(2, Math.floor(floorTiles.length * targetRatio));
  shuffleInPlace(floorTiles, rng);

  let placed = 0;
  let cursor = 0;

  while (placed < targetCount && cursor < floorTiles.length) {
    const seed = floorTiles[cursor++];
    if (chars[seed[1]][seed[0]] !== '.') {
      continue;
    }

    const patchSize = randInt(rng, 2, 4);
    const queue: Coord[] = [seed];
    let head = 0;

    while (head < queue.length && placed < targetCount && head < patchSize) {
      const [cx, cy] = queue[head++];
      if (chars[cy][cx] !== '.') {
        continue;
      }
      chars[cy][cx] = surfaceChar;
      placed += 1;

      const dirs = shuffleInPlace([...CARDINAL_DIRS], rng);
      for (const [dx, dy] of dirs) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx > 0 && nx < width - 1 && ny > 0 && ny < height - 1 && chars[ny][nx] === '.') {
          queue.push([nx, ny]);
        }
      }
    }
  }
}

function measureShortestPath(tiles: Tile[][], from: Coord, to: Coord): number | null {
  let cur: Coord = from;
  let steps = 0;
  const limit = tiles.length * (tiles[0]?.length ?? 0);

  while (cur[0] !== to[0] || cur[1] !== to[1]) {
    const next = bfsNextStep(tiles, cur, to);
    if (!next || steps >= limit) {
      return null;
    }
    cur = next;
    steps += 1;
  }

  return steps;
}

function traceBfsPath(
  tiles: Tile[][],
  from: Coord,
  to: Coord,
  maxSteps: number,
): Coord[] | null {
  const path: Coord[] = [from];
  let cur: Coord = from;

  while (cur[0] !== to[0] || cur[1] !== to[1]) {
    if (path.length - 1 >= maxSteps) {
      return null;
    }
    const next = bfsNextStep(tiles, cur, to);
    if (!next) {
      return null;
    }
    path.push(next);
    cur = next;
  }

  return path;
}

function isPatrolLegValid(
  tiles: Tile[][],
  from: Coord,
  to: Coord,
  spawn: Coord,
  exit: Coord,
  maxSteps: number,
): boolean {
  const leg = traceBfsPath(tiles, from, to, maxSteps);
  if (!leg || leg.length < 2) {
    return false;
  }
  if (leg.length - 1 > manhattan(from, to) + 1) {
    return false;
  }
  for (const tile of leg) {
    if (tile[0] === exit[0] && tile[1] === exit[1]) {
      return false;
    }
    if (manhattan(tile, spawn) <= 2) {
      return false;
    }
  }
  return true;
}

function buildPatrolForHunter(
  tiles: Tile[][],
  candidates: Coord[],
  spawn: Coord,
  exit: Coord,
  occupied: Set<string>,
  existingStarts: Coord[],
  rng: () => number,
): HunterSpawnDef | null {
  const key = (c: Coord): string => `${c[0]},${c[1]}`;
  const availableStarts = candidates.filter(
    (c) =>
      !occupied.has(key(c)) &&
      existingStarts.every((prev) => manhattan(prev, c) >= 4),
  );
  if (availableStarts.length === 0) {
    return null;
  }

  const orderedStarts = shuffleInPlace([...availableStarts], rng);
  for (const p0 of orderedStarts) {
    const partners = shuffleInPlace(
      candidates.filter((c) => {
        if (occupied.has(key(c))) return false;
        if (c[0] === p0[0] && c[1] === p0[1]) return false;
        if (c[0] === exit[0] && c[1] === exit[1]) return false;
        const dist = manhattan(p0, c);
        return dist >= 2 && dist <= 5;
      }),
      rng,
    );

    for (const p1 of partners) {
      if (
        !isPatrolLegValid(tiles, p0, p1, spawn, exit, 6) ||
        !isPatrolLegValid(tiles, p1, p0, spawn, exit, 6)
      ) {
        continue;
      }

      const path: Coord[] = [p0, p1];

      // Try extending to a 3rd waypoint loop when available within tight BFS range
      const p2 = partners.find(
        (c) =>
          !occupied.has(key(c)) &&
          manhattan(p1, c) >= 2 &&
          manhattan(p1, c) <= 4 &&
          manhattan(c, p0) >= 2 &&
          manhattan(c, p0) <= 5 &&
          (c[0] !== p1[0] || c[1] !== p1[1]) &&
          isPatrolLegValid(tiles, p1, c, spawn, exit, 5) &&
          isPatrolLegValid(tiles, c, p0, spawn, exit, 5),
      );

      if (p2 && rng() < 0.65) {
        path.push(p2);
      }

      // Confirm every waypoint is strictly > 3 Manhattan from Spawn and walkable
      const valid = path.every(
        (wp) => isWalkable(tiles, wp[0], wp[1]) && manhattan(wp, spawn) > 3,
      );
      if (!valid) {
        continue;
      }

      for (const wp of path) {
        occupied.add(key(wp));
      }
      existingStarts.push(p0);
      return { patrolPath: path };
    }
  }

  return null;
}

function hasBypassPath(
  tiles: Tile[][],
  spawn: Coord,
  exit: Coord,
  blockedCoords: Coord[],
): boolean {
  const prevWalls: boolean[] = [];
  for (const blocked of blockedCoords) {
    if (
      (blocked[0] === spawn[0] && blocked[1] === spawn[1]) ||
      (blocked[0] === exit[0] && blocked[1] === exit[1])
    ) {
      return false;
    }
    prevWalls.push(tiles[blocked[1]][blocked[0]].wall);
  }

  for (const blocked of blockedCoords) {
    tiles[blocked[1]][blocked[0]].wall = true;
  }
  const reachable = bfsNextStep(tiles, spawn, exit) !== null;
  for (let i = 0; i < blockedCoords.length; i++) {
    const blocked = blockedCoords[i];
    tiles[blocked[1]][blocked[0]].wall = prevWalls[i];
  }
  return reachable;
}

function validateAndPlaceHunters(
  grid: string[],
  hunterCount: number,
  rng: () => number,
): { hunters: HunterSpawnDef[]; shortestPath: number } | null {
  const parsed = parseSectorGrid(grid);
  const shortestPath = measureShortestPath(parsed.tiles, parsed.spawn, parsed.exit);
  if (shortestPath === null || shortestPath < 6) {
    return null;
  }

  const candidates: Coord[] = [];
  for (let y = 1; y < parsed.height - 1; y++) {
    for (let x = 1; x < parsed.width - 1; x++) {
      if (parsed.tiles[y][x].wall) continue;
      const c: Coord = [x, y];
      if (manhattan(c, parsed.spawn) <= 3) continue;
      if (manhattan(c, parsed.exit) <= 2) continue;
      candidates.push(c);
    }
  }

  if (candidates.length < hunterCount * 2) {
    return null;
  }

  const occupied = new Set<string>();
  const existingStarts: Coord[] = [];
  const hunters: HunterSpawnDef[] = [];

  for (let i = 0; i < hunterCount; i++) {
    const def = buildPatrolForHunter(
      parsed.tiles,
      candidates,
      parsed.spawn,
      parsed.exit,
      occupied,
      existingStarts,
      rng,
    );
    if (!def) {
      return null;
    }
    hunters.push(def);
  }

  // Ensure Spawn -> Exit has at least one bypass around initial hunter positions
  const hunterStarts = hunters.map((h) => h.patrolPath[0]);
  if (!hasBypassPath(parsed.tiles, parsed.spawn, parsed.exit, hunterStarts)) {
    return null;
  }

  return { hunters, shortestPath };
}

function buildFallbackSector(
  tier: ProceduralTierConfig,
  meta: {
    id: string;
    index: number;
    name: string;
    badge: SectorBadge;
    par3Slack?: number;
  },
): SectorDef {
  const { width, height, hunters: hunterCount, chimes } = tier;
  const chars: string[][] = Array.from({ length: height }, (_, y) =>
    Array.from({ length: width }, (_, x) =>
      y === 0 || y === height - 1 || x === 0 || x === width - 1 ? '#' : '.',
    ),
  );

  // Carve deterministic pillar pattern leaving guaranteed perimeter and center loops
  for (let y = 2; y < height - 2; y += 2) {
    for (let x = 2; x < width - 2; x += 2) {
      chars[y][x] = '#';
    }
  }

  chars[1][1] = 'S';
  chars[height - 2][width - 2] = 'E';
  chars[1][3] = 'm';
  chars[1][4] = 'm';
  chars[height - 2][3] = 'g';
  chars[height - 2][4] = 'g';

  const grid = chars.map((row) => row.join(''));
  const parsed = parseSectorGrid(grid);
  const shortestPath = measureShortestPath(parsed.tiles, parsed.spawn, parsed.exit) ?? width + height - 6;

  const fallbackHunters: HunterSpawnDef[] = [];
  const laneYs = [1, 3, height - 2];
  for (let i = 0; i < hunterCount; i++) {
    const y = laneYs[i % laneYs.length];
    const x0 = Math.max(5, width - 5 - i * 2);
    const x1 = Math.min(width - 2, x0 + 2);
    const p0: Coord = [x0, y];
    const p1: Coord = [x1, y];
    if (p1[0] === parsed.exit[0] && p1[1] === parsed.exit[1]) {
      p1[0] -= 1;
    }
    fallbackHunters.push({ patrolPath: [p0, p1] });
  }

  const par3Slack = meta.par3Slack ?? 4 + meta.index;
  const par3 = shortestPath + par3Slack;
  const par2 = par3 + 6 + Math.min(meta.index, 6);

  return {
    id: meta.id,
    index: meta.index,
    name: meta.name,
    badge: meta.badge,
    grid,
    hunters: fallbackHunters,
    chimes,
    par3,
    par2,
  };
}

export function generateProceduralSector(
  seed: number,
  tier: ProceduralTierConfig,
  meta: {
    id: string;
    index: number;
    name: string;
    badge: SectorBadge;
    par3Slack?: number;
  },
): SectorDef {
  const maxAttempts = 24;
  const par3Slack = meta.par3Slack ?? 4 + meta.index;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const sectorSeed = (seed ^ Math.imul(attempt + 1, 0x85ebca6b)) >>> 0;
    const rng = mulberry32(sectorSeed);

    const { chars } = carveCavernLayout(tier.width, tier.height, rng);
    sprinkleSurfacePatches(chars, 'm', tier.mossRatio, rng);
    sprinkleSurfacePatches(chars, 'g', tier.glassRatio, rng);

    const grid = chars.map((row) => row.join(''));
    const validated = validateAndPlaceHunters(grid, tier.hunters, rng);
    if (!validated) {
      continue;
    }

    const par3 = validated.shortestPath + par3Slack;
    const par2 = par3 + 6 + Math.min(meta.index, 6);

    return {
      id: meta.id,
      index: meta.index,
      name: meta.name,
      badge: meta.badge,
      grid,
      hunters: validated.hunters,
      chimes: tier.chimes,
      par3,
      par2,
    };
  }

  return buildFallbackSector(tier, meta);
}

function generateSingleDailySector(
  baseSeed: number,
  dateKey: string,
  tierIndex: number,
  tier: ProceduralTierConfig,
): SectorDef {
  const index = tierIndex + 1;
  const sectorSeedBase = (baseSeed ^ Math.imul(index, 0x9e3779b9)) >>> 0;
  const nameIdx = (tierIndex * 2 + (sectorSeedBase & 1)) % DAILY_SECTOR_NAMES.length;

  return generateProceduralSector(sectorSeedBase, tier, {
    id: `daily-${dateKey}-0${index}`,
    index,
    name: DAILY_SECTOR_NAMES[nameIdx],
    badge: tier.badge,
  });
}

export function generateDailySectors(dateKey: string): SectorDef[] {
  const baseSeed = hashUtcDate(dateKey);
  return DAILY_TIERS.map((tier, tierIndex) =>
    generateSingleDailySector(baseSeed, dateKey, tierIndex, tier),
  );
}
