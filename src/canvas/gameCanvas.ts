import { hasLineOfSight } from '../engine/grid';
import type {
  ChimeThrowResult,
  Coord,
  GameState,
  Hunter,
  PingKind,
  Tile,
  TurnResult,
} from '../engine/types';
import {
  THEME_PALETTES,
  THEME_TRANSITION_MS,
  lerpPalette,
  type PaletteColors,
  type ResolvedTheme,
} from '../state/theme';

export interface BoardBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
  tileSize: number;
}

export interface GameCanvasOptions {
  onTileTap: (gx: number, gy: number) => void;
  getHighContrast: () => boolean;
  getMotionReduced: () => boolean;
  onLayoutChange?: (bounds: BoardBounds) => void;
}

export interface GameCanvasController {
  renderState(state: GameState, fx?: TurnResult): void;
  setTheme(mode: ResolvedTheme): void;
  setChimeMode(active: boolean, hoveredTile: Coord | null): void;
  setHighlightTiles(coords: Coord[]): void;
  setHudInsets(topPx: number, bottomPx: number): void;
  getBoardBounds(): BoardBounds | null;
  destroy(): void;
}

interface Layout {
  tileSize: number;
  boardW: number;
  boardH: number;
  originX: number;
  originY: number;
}

interface IlluminatedTile {
  x: number;
  y: number;
  dist: number;
  peak: number;
  triggered: boolean;
}

interface VisualWave {
  origin: Coord;
  maxRadius: number;
  kind: PingKind;
  loud: boolean;
  isGlassStep: boolean;
  startTime: number;
  duration: number;
  illuminated: IlluminatedTile[];
}

interface ChimeArcAnim {
  trail: Coord[];
  landing: Coord;
  bounced: boolean;
  startTime: number;
  travelDuration: number;
  fadeDuration: number;
}

interface ErasePuff {
  x: number;
  y: number;
  startTime: number;
  duration: number;
}

interface EntityGlide {
  from: Coord;
  to: Coord;
  startTime: number;
  duration: number;
}

interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

const MAX_TILE_SIZE = 54;
const CHALK_MEMORY_ALPHA = 0.18;
const CHALK_MEMORY_HIGH_CONTRAST = 0.42;
const HUNTER_GLIDE_MS = 120;
const PLAYER_GLIDE_MS = 110;
const FLASH_DECAY_PER_SEC = 1.15;
const REDUCED_FLASH_DECAY_PER_SEC = 4.2;
const BUMP_SHAKE_MS = 160;
const BUMP_SHAKE_PX = 3.5;
const CAUGHT_SHAKE_MS = 280;
const CAUGHT_SHAKE_PX = 6;
const CAUGHT_FLASH_MS = 420;
const BUMP_FLASH_MS = 380;
const ERASE_PUFF_MS = 320;
const CHIME_MAX_DISTANCE = 4;

const CARDINAL_DIRS: readonly Coord[] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

const MOSS_SPECKLES: ReadonlyArray<readonly [number, number, number]> = [
  [0.26, 0.28, 0.085],
  [0.72, 0.24, 0.07],
  [0.34, 0.72, 0.075],
  [0.74, 0.68, 0.09],
  [0.52, 0.48, 0.06],
];

function readInitialTheme(): ResolvedTheme {
  if (typeof document !== 'undefined') {
    const attr = document.documentElement?.getAttribute('data-theme');
    if (attr === 'light' || attr === 'dark') {
      return attr;
    }
  }
  return 'light';
}

function parseColor(color: string): Rgba {
  const trimmed = color.trim();
  if (trimmed.startsWith('#')) {
    const hex = trimmed.slice(1);
    if (hex.length === 6) {
      return {
        r: parseInt(hex.slice(0, 2), 16),
        g: parseInt(hex.slice(2, 4), 16),
        b: parseInt(hex.slice(4, 6), 16),
        a: 1,
      };
    }
  }
  const match =
    /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i.exec(
      trimmed,
    );
  if (match) {
    return {
      r: Number(match[1]),
      g: Number(match[2]),
      b: Number(match[3]),
      a: match[4] !== undefined ? Number(match[4]) : 1,
    };
  }
  return { r: 45, g: 212, b: 191, a: 1 };
}

function colorAlpha(color: string, alpha: number): string {
  const c = parseColor(color);
  const clamped = Math.max(0, Math.min(1, c.a * alpha));
  return `rgba(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)}, ${clamped.toFixed(3)})`;
}

function easeOutCubic(t: number): number {
  const inv = 1 - t;
  return 1 - inv * inv * inv;
}

function waveDurationMs(kind: PingKind, maxRadius: number, reduced: boolean): number {
  if (reduced) {
    return 220;
  }
  switch (kind) {
    case 'spawn':
      return 900;
    case 'exit-bearing':
      return 1650;
    case 'ping':
      return maxRadius > 8 ? 1050 : 860;
    case 'chime':
      return 960;
    case 'hunter':
      return 680;
    case 'step':
      return maxRadius > 2 ? 620 : 480;
  }
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export function createGameCanvas(
  canvas: HTMLCanvasElement,
  opts: GameCanvasOptions,
): GameCanvasController {
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return {
      renderState() {},
      setTheme() {},
      setChimeMode() {},
      setHighlightTiles() {},
      setHudInsets() {},
      getBoardBounds() {
        return null;
      },
      destroy() {},
    };
  }

  let destroyed = false;
  let rafId: number | null = null;
  let viewW = 1;
  let viewH = 1;
  let dpr = 1;
  let lastFrameAt = performance.now();
  let wasHidden = typeof document !== 'undefined' ? document.hidden : false;

  canvas.style.touchAction = 'none';
  canvas.style.userSelect = 'none';
  canvas.style.setProperty('-webkit-user-select', 'none');

  const initialTheme = readInitialTheme();
  let fromPalette: PaletteColors = { ...THEME_PALETTES[initialTheme] };
  let toPalette: PaletteColors = { ...THEME_PALETTES[initialTheme] };
  let activePalette: PaletteColors = { ...THEME_PALETTES[initialTheme] };
  let themeTransitionStart = 0;
  let themeTransitioning = false;

  let currentState: GameState | null = null;
  let lastStateRef: GameState | null = null;
  let lastSectorId: string | null = null;
  let lastTurn = -1;
  let lastStatus: GameState['status'] = 'playing';
  let prevChalk: boolean[][] = [];
  let tileFlash: number[][] = [];

  let visualWaves: VisualWave[] = [];
  let chimeArc: ChimeArcAnim | null = null;
  let erasePuffs: ErasePuff[] = [];
  let bumpFlash: { coord: Coord; startTime: number } | null = null;
  let shakeAnim: { startTime: number; duration: number; amplitude: number } | null = null;
  let caughtFlashStart: number | null = null;
  let playerGlide: EntityGlide | null = null;
  const hunterGlides = new Map<number, EntityGlide>();
  const hunterHeadings = new Map<number, Coord>();

  let chimeActive = false;
  let chimeHovered: Coord | null = null;
  let highlightTiles: Coord[] = [];
  let hudInsetTop: number | null = null;
  let hudInsetBottom: number | null = null;

  let layout: Layout = {
    tileSize: 32,
    boardW: 0,
    boardH: 0,
    originX: 0,
    originY: 0,
  };
  let lastNotifiedKey = '';

  function currentBoardBounds(): BoardBounds | null {
    if (!currentState || layout.boardW <= 0 || layout.boardH <= 0) return null;
    return {
      left: layout.originX,
      top: layout.originY,
      right: layout.originX + layout.boardW,
      bottom: layout.originY + layout.boardH,
      width: layout.boardW,
      height: layout.boardH,
      tileSize: layout.tileSize,
    };
  }

  function notifyLayoutChange(): void {
    const bounds = currentBoardBounds();
    if (!bounds || !opts.onLayoutChange) return;
    const key = `${bounds.left},${bounds.top},${bounds.width},${bounds.height}`;
    if (key === lastNotifiedKey) return;
    lastNotifiedKey = key;
    opts.onLayoutChange(bounds);
  }

  function computeLayout(cols: number, rows: number): Layout {
    const padX = viewW < 480 ? 10 : Math.min(48, Math.round(viewW * 0.045));
    const defaultPadTop = viewH < 520 ? 52 : viewH < 720 ? 74 : 88;
    const defaultPadBottom = viewH < 520 ? 58 : viewH < 720 ? 84 : 96;
    const hasCustomInsets = hudInsetTop !== null || hudInsetBottom !== null;
    const rawPadTop =
      hudInsetTop !== null ? Math.max(defaultPadTop, hudInsetTop) : defaultPadTop;
    const rawPadBottom =
      hudInsetBottom !== null ? Math.max(defaultPadBottom, hudInsetBottom) : defaultPadBottom;
    const minAvailH = hasCustomInsets
      ? Math.max(1, Math.min(64, Math.floor(viewH * 0.25)))
      : 0;
    const maxVertPad = hasCustomInsets
      ? Math.max(0, viewH - minAvailH)
      : viewH * 0.36;
    const totalRawVert = rawPadTop + rawPadBottom;
    const vertScale =
      totalRawVert > maxVertPad && totalRawVert > 0 ? maxVertPad / totalRawVert : 1;
    const padTop =
      vertScale < 1 ? Math.floor(rawPadTop * vertScale) : Math.round(rawPadTop);
    const padBottom =
      vertScale < 1 ? Math.floor(rawPadBottom * vertScale) : Math.round(rawPadBottom);

    const availW = Math.max(1, viewW - padX * 2);
    const availH = Math.max(1, viewH - padTop - padBottom);
    const fitTile = Math.floor(Math.min(availW / Math.max(1, cols), availH / Math.max(1, rows)));
    const tileSize = Math.max(1, Math.min(MAX_TILE_SIZE, fitTile));
    const boardW = cols * tileSize;
    const boardH = rows * tileSize;
    const originX = Math.floor((viewW - boardW) / 2);
    const originY = Math.floor(padTop + (availH - boardH) / 2);

    return { tileSize, boardW, boardH, originX, originY };
  }

  function resize(): void {
    if (destroyed) return;
    const rect = canvas.getBoundingClientRect();
    const fallbackW = canvas.parentElement?.clientWidth || window.innerWidth || 1;
    const fallbackH = canvas.parentElement?.clientHeight || window.innerHeight || 1;
    viewW = Math.max(1, Math.round(rect.width > 0 ? rect.width : fallbackW));
    viewH = Math.max(1, Math.round(rect.height > 0 ? rect.height : fallbackH));
    dpr = Math.min(Math.max(window.devicePixelRatio || 1, 1), 3);

    const targetW = Math.max(1, Math.round(viewW * dpr));
    const targetH = Math.max(1, Math.round(viewH * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (currentState) {
      layout = computeLayout(currentState.width, currentState.height);
      notifyLayoutChange();
    }
    renderFrame(performance.now());
  }

  function resetVisualBuffers(state: GameState): void {
    tileFlash = Array.from({ length: state.height }, (_, y) =>
      Array.from({ length: state.width }, (_, x) => state.tiles[y]?.[x]?.revealAlpha * 0.65 || 0),
    );
    prevChalk = Array.from({ length: state.height }, (_, y) =>
      Array.from({ length: state.width }, (_, x) => Boolean(state.tiles[y]?.[x]?.chalkMemory)),
    );
    visualWaves = [];
    chimeArc = null;
    erasePuffs = [];
    bumpFlash = null;
    shakeAnim = null;
    caughtFlashStart = null;
    playerGlide = null;
    hunterGlides.clear();
    hunterHeadings.clear();
  }

  function collectIlluminatedTiles(
    state: GameState,
    origin: Coord,
    radius: number,
    loud: boolean,
  ): IlluminatedTile[] {
    const [ox, oy] = origin;
    const maxR = Math.ceil(radius);
    const minY = Math.max(0, oy - maxR);
    const maxY = Math.min(state.height - 1, oy + maxR);
    const list: IlluminatedTile[] = [];

    for (let y = minY; y <= maxY; y++) {
      const row = state.tiles[y];
      const minX = Math.max(0, ox - maxR);
      const maxX = Math.min(state.width - 1, ox + maxR);
      for (let x = minX; x <= maxX; x++) {
        const tile = row[x];
        if (!tile.chalkMemory) continue;
        const dist = Math.hypot(x - ox, y - oy);
        if (dist > radius) continue;
        if (!hasLineOfSight(state.tiles, origin, [x, y])) continue;
        list.push({
          x,
          y,
          dist,
          peak: tile.wall ? (loud ? 0.8 : 0.6) : loud ? 1 : 0.72,
          triggered: false,
        });
      }
    }
    return list;
  }

  function ingestStateWaves(state: GameState, now: number, reduced: boolean): void {
    for (const wave of state.waves) {
      const isRevealWave = wave.kind === 'ping' || wave.kind === 'spawn';
      const illuminated = isRevealWave
        ? collectIlluminatedTiles(state, wave.origin, wave.maxRadius, wave.loud)
        : [];

      if (reduced) {
        for (const item of illuminated) {
          if (item.y < tileFlash.length && item.x < tileFlash[item.y].length) {
            tileFlash[item.y][item.x] = Math.max(tileFlash[item.y][item.x], item.peak);
          }
          item.triggered = true;
        }
      }

      const standingTile = state.tiles[wave.origin[1]]?.[wave.origin[0]];
      const isGlassStep = wave.kind === 'step' && standingTile?.surface === 'glass';

      visualWaves.push({
        origin: [wave.origin[0], wave.origin[1]],
        maxRadius: wave.maxRadius,
        kind: wave.kind,
        loud: wave.loud,
        isGlassStep,
        startTime: now,
        duration: waveDurationMs(wave.kind, wave.maxRadius, reduced),
        illuminated,
      });
    }
  }

  function ingestChimeFx(chime: ChimeThrowResult, now: number, reduced: boolean): void {
    chimeArc = {
      trail: chime.trail.map((c) => [c[0], c[1]] as Coord),
      landing: [chime.landing[0], chime.landing[1]],
      bounced: chime.bounced,
      startTime: now,
      travelDuration: reduced ? 0 : 280,
      fadeDuration: reduced ? 320 : 880,
    };
  }

  function tileCenter(x: number, y: number): [number, number] {
    return [
      layout.originX + (x + 0.5) * layout.tileSize,
      layout.originY + (y + 0.5) * layout.tileSize,
    ];
  }

  function updateTheme(now: number, reduced: boolean): void {
    if (!themeTransitioning) return;
    const duration = reduced ? 0 : THEME_TRANSITION_MS;
    const t = duration <= 0 ? 1 : Math.min(1, Math.max(0, (now - themeTransitionStart) / duration));
    if (t >= 1) {
      activePalette = { ...toPalette };
      themeTransitioning = false;
    } else {
      activePalette = lerpPalette(fromPalette, toPalette, easeOutCubic(t));
    }
  }

  function getInterpolatedCoord(
    fallback: Coord,
    glide: EntityGlide | null | undefined,
    now: number,
    reduced: boolean,
  ): Coord {
    if (!glide || reduced) {
      return fallback;
    }
    const t =
      glide.duration <= 0 ? 1 : Math.min(1, Math.max(0, (now - glide.startTime) / glide.duration));
    if (t >= 1) {
      return glide.to;
    }
    const eased = easeOutCubic(t);
    return [
      glide.from[0] + (glide.to[0] - glide.from[0]) * eased,
      glide.from[1] + (glide.to[1] - glide.from[1]) * eased,
    ];
  }

  function updateAnimations(now: number, dtSec: number, reduced: boolean): boolean {
    let active = themeTransitioning;
    const decayRate = reduced ? REDUCED_FLASH_DECAY_PER_SEC : FLASH_DECAY_PER_SEC;

    for (let i = visualWaves.length - 1; i >= 0; i--) {
      const wave = visualWaves[i];
      const elapsed = now - wave.startTime;
      const progress = wave.duration <= 0 ? 1 : Math.min(1, Math.max(0, elapsed / wave.duration));

      if (wave.illuminated.length > 0 && !reduced) {
        const front = wave.maxRadius * easeOutCubic(Math.min(1, progress * 1.15));
        for (const item of wave.illuminated) {
          if (!item.triggered && item.dist <= front) {
            item.triggered = true;
            if (item.y < tileFlash.length && item.x < tileFlash[item.y].length) {
              tileFlash[item.y][item.x] = Math.max(tileFlash[item.y][item.x], item.peak);
            }
          }
        }
      }

      if (elapsed >= wave.duration) {
        visualWaves.splice(i, 1);
      } else {
        active = true;
      }
    }

    for (let y = 0; y < tileFlash.length; y++) {
      const row = tileFlash[y];
      for (let x = 0; x < row.length; x++) {
        if (row[x] > 0) {
          row[x] = Math.max(0, row[x] - decayRate * dtSec);
          if (row[x] > 0.005) {
            active = true;
          } else {
            row[x] = 0;
          }
        }
      }
    }

    if (bumpFlash) {
      if (now - bumpFlash.startTime >= BUMP_FLASH_MS) {
        bumpFlash = null;
      } else {
        active = true;
      }
    }

    if (chimeArc) {
      if (now - chimeArc.startTime >= chimeArc.travelDuration + chimeArc.fadeDuration) {
        chimeArc = null;
      } else {
        active = true;
      }
    }

    for (let i = erasePuffs.length - 1; i >= 0; i--) {
      if (now - erasePuffs[i].startTime >= erasePuffs[i].duration) {
        erasePuffs.splice(i, 1);
      } else {
        active = true;
      }
    }

    if (shakeAnim) {
      if (reduced || now - shakeAnim.startTime >= shakeAnim.duration) {
        shakeAnim = null;
      } else {
        active = true;
      }
    }

    if (caughtFlashStart !== null) {
      if (now - caughtFlashStart >= CAUGHT_FLASH_MS) {
        caughtFlashStart = null;
      } else {
        active = true;
      }
    }

    if (playerGlide) {
      if (reduced || now - playerGlide.startTime >= playerGlide.duration) {
        playerGlide = null;
      } else {
        active = true;
      }
    }

    for (const [id, glide] of hunterGlides.entries()) {
      if (reduced || now - glide.startTime >= glide.duration) {
        hunterGlides.delete(id);
      } else {
        active = true;
      }
    }

    return active;
  }

  function renderStageBackground(): void {
    ctx!.clearRect(0, 0, viewW, viewH);
  }

  function renderBoardFrame(p: PaletteColors, highContrast: boolean): void {
    const pad = 4;
    const x = layout.originX - pad;
    const y = layout.originY - pad;
    const w = layout.boardW + pad * 2;
    const h = layout.boardH + pad * 2;
    const radius = Math.min(14, layout.tileSize * 0.28);

    const bgColor = parseColor(p.bg);
    const isDark = (bgColor.r * 299 + bgColor.g * 587 + bgColor.b * 114) / 1000 < 128;

    drawRoundedRect(ctx!, x, y, w, h, radius);
    ctx!.strokeStyle = colorAlpha(p.sonar, highContrast ? 0.78 : isDark ? 0.48 : 0.42);
    ctx!.lineWidth = highContrast ? 2 : 1.5;
    ctx!.stroke();
  }

  function renderWallTile(
    x: number,
    y: number,
    ts: number,
    alpha: number,
    flash: number,
    isBumped: boolean,
    p: PaletteColors,
    highContrast: boolean,
  ): void {
    const inset = Math.max(1, ts * 0.06);
    const rx = x + inset;
    const ry = y + inset;
    const rw = ts - inset * 2;
    const rh = ts - inset * 2;

    drawRoundedRect(ctx!, rx, ry, rw, rh, Math.min(6, ts * 0.14));
    ctx!.fillStyle = colorAlpha(
      p.sonar,
      alpha * (highContrast ? 0.24 : 0.14) + flash * 0.18 + (isBumped ? 0.28 : 0),
    );
    ctx!.fill();

    // Subtle hatch gives solid walls a non-color silhouette
    if (ts >= 18) {
      ctx!.save();
      ctx!.clip();
      ctx!.strokeStyle = colorAlpha(p.sonar, alpha * (highContrast ? 0.34 : 0.18));
      ctx!.lineWidth = 1;
      ctx!.beginPath();
      const step = Math.max(6, ts * 0.34);
      for (let d = -rh; d < rw + rh; d += step) {
        ctx!.moveTo(rx + d, ry);
        ctx!.lineTo(rx + d - rh, ry + rh);
      }
      ctx!.stroke();
      ctx!.restore();
    }

    drawRoundedRect(ctx!, rx, ry, rw, rh, Math.min(6, ts * 0.14));
    ctx!.strokeStyle = isBumped
      ? colorAlpha(p.chime, 0.92)
      : colorAlpha(p.sonar, Math.min(1, alpha * (highContrast ? 1.1 : 0.95)));
    ctx!.lineWidth = isBumped ? 2.4 : highContrast ? 2 : 1.25;
    ctx!.stroke();
  }

  function renderFloorTile(
    tile: Tile,
    x: number,
    y: number,
    ts: number,
    alpha: number,
    flash: number,
    p: PaletteColors,
    highContrast: boolean,
  ): void {
    const inset = Math.max(1, ts * 0.06);
    const rx = x + inset;
    const ry = y + inset;
    const rw = ts - inset * 2;
    const rh = ts - inset * 2;
    const cx = x + ts * 0.5;
    const cy = y + ts * 0.5;

    if (tile.surface === 'moss') {
      drawRoundedRect(ctx!, rx, ry, rw, rh, Math.min(8, ts * 0.24));
      ctx!.fillStyle = colorAlpha(p.moss, alpha * (highContrast ? 0.26 : 0.16) + flash * 0.1);
      ctx!.fill();
      ctx!.strokeStyle = colorAlpha(p.moss, alpha * (highContrast ? 0.85 : 0.55));
      ctx!.lineWidth = highContrast ? 1.6 : 1;
      ctx!.stroke();

      ctx!.fillStyle = colorAlpha(p.moss, Math.min(1, alpha * (highContrast ? 1.25 : 0.95)));
      for (const [ox, oy, or] of MOSS_SPECKLES) {
        ctx!.beginPath();
        ctx!.arc(x + ts * ox, y + ts * oy, Math.max(1.1, ts * or), 0, Math.PI * 2);
        ctx!.fill();
      }
      return;
    }

    if (tile.surface === 'glass') {
      drawRoundedRect(ctx!, rx, ry, rw, rh, Math.min(5, ts * 0.12));
      ctx!.fillStyle = colorAlpha(p.glass, alpha * (highContrast ? 0.25 : 0.14) + flash * 0.12);
      ctx!.fill();

      ctx!.save();
      ctx!.clip();
      ctx!.strokeStyle = colorAlpha(p.glass, Math.min(1, alpha * (highContrast ? 1.15 : 0.88)));
      ctx!.lineWidth = highContrast ? 1.8 : 1.2;
      ctx!.beginPath();
      ctx!.moveTo(x + ts * 0.14, y + ts * 0.82);
      ctx!.lineTo(x + ts * 0.62, y + ts * 0.14);
      ctx!.moveTo(x + ts * 0.42, y + ts * 0.88);
      ctx!.lineTo(x + ts * 0.88, y + ts * 0.22);
      ctx!.stroke();
      ctx!.restore();

      // Small shard diamond glyph for colorblind redundancy
      const shardR = Math.max(2, ts * 0.13);
      ctx!.beginPath();
      ctx!.moveTo(cx, cy - shardR);
      ctx!.lineTo(cx + shardR * 0.72, cy);
      ctx!.lineTo(cx, cy + shardR);
      ctx!.lineTo(cx - shardR * 0.72, cy);
      ctx!.closePath();
      ctx!.strokeStyle = colorAlpha(p.glass, Math.min(1, alpha * (highContrast ? 1.2 : 0.92)));
      ctx!.lineWidth = highContrast ? 1.5 : 1;
      ctx!.stroke();

      drawRoundedRect(ctx!, rx, ry, rw, rh, Math.min(5, ts * 0.12));
      ctx!.strokeStyle = colorAlpha(p.glass, alpha * (highContrast ? 0.9 : 0.55));
      ctx!.lineWidth = highContrast ? 1.6 : 1;
      ctx!.stroke();
      return;
    }

    // Stone surface: subtle tile frame + centered dot
    drawRoundedRect(ctx!, rx, ry, rw, rh, Math.min(4, ts * 0.1));
    ctx!.strokeStyle = colorAlpha(p.textMuted, alpha * (highContrast ? 0.5 : 0.28));
    ctx!.lineWidth = highContrast ? 1.1 : 0.75;
    ctx!.stroke();

    ctx!.fillStyle = colorAlpha(p.textMuted, Math.min(1, alpha * (highContrast ? 0.95 : 0.62)));
    ctx!.beginPath();
    ctx!.arc(cx, cy, Math.max(1.2, ts * 0.065), 0, Math.PI * 2);
    ctx!.fill();
  }

  function renderExitBeacon(
    tileX: number,
    tileY: number,
    ts: number,
    alpha: number,
    now: number,
    p: PaletteColors,
    highContrast: boolean,
    reduced: boolean,
  ): void {
    const [cx, cy] = tileCenter(tileX, tileY);
    const pulse = reduced ? 0 : 0.5 + 0.5 * Math.sin(now * 0.004);
    const baseR = ts * 0.34;

    ctx!.fillStyle = colorAlpha(p.exit, alpha * (highContrast ? 0.26 : 0.16));
    ctx!.beginPath();
    ctx!.arc(cx, cy, baseR + 2, 0, Math.PI * 2);
    ctx!.fill();

    ctx!.strokeStyle = colorAlpha(p.exit, Math.min(1, alpha * 1.1));
    ctx!.lineWidth = highContrast ? 2.6 : 1.9;
    ctx!.beginPath();
    ctx!.arc(cx, cy, baseR, 0, Math.PI * 2);
    ctx!.stroke();

    if (!reduced) {
      ctx!.strokeStyle = colorAlpha(p.exit, alpha * (0.42 - pulse * 0.26));
      ctx!.lineWidth = 1.25;
      ctx!.beginPath();
      ctx!.arc(cx, cy, baseR + pulse * ts * 0.12, 0, Math.PI * 2);
      ctx!.stroke();
    }

    ctx!.fillStyle = colorAlpha(p.exit, Math.min(1, alpha * 1.25));
    ctx!.font = `700 ${Math.max(10, Math.round(ts * 0.42))}px "Space Mono", ui-monospace, monospace`;
    ctx!.textAlign = 'center';
    ctx!.textBaseline = 'middle';
    ctx!.fillText('E', cx, cy + 0.5);
  }

  function renderTiles(state: GameState, now: number, p: PaletteColors, highContrast: boolean, reduced: boolean): void {
    const ts = layout.tileSize;
    const memAlpha = highContrast ? CHALK_MEMORY_HIGH_CONTRAST : CHALK_MEMORY_ALPHA;
    const bumpT = bumpFlash ? 1 - (now - bumpFlash.startTime) / BUMP_FLASH_MS : 0;

    for (let y = 0; y < state.height; y++) {
      const row = state.tiles[y];
      for (let x = 0; x < state.width; x++) {
        const tile = row[x];
        if (!tile.chalkMemory) continue;

        const flash = tileFlash[y]?.[x] ?? 0;
        const alpha = Math.min(1, Math.max(memAlpha, flash));
        const px = layout.originX + x * ts;
        const py = layout.originY + y * ts;
        const isBumped =
          bumpFlash !== null &&
          bumpT > 0 &&
          bumpFlash.coord[0] === x &&
          bumpFlash.coord[1] === y;

        if (tile.wall) {
          renderWallTile(px, py, ts, alpha, flash, isBumped, p, highContrast);
        } else {
          renderFloorTile(tile, px, py, ts, alpha, flash, p, highContrast);
          if (tile.exit) {
            renderExitBeacon(x, y, ts, Math.min(1, Math.max(memAlpha * 2.2, flash)), now, p, highContrast, reduced);
          }
        }
      }
    }
  }

  function renderErasePuffs(now: number, p: PaletteColors): void {
    const ts = layout.tileSize;
    for (const puff of erasePuffs) {
      const progress = Math.min(1, Math.max(0, (now - puff.startTime) / puff.duration));
      const alpha = (1 - progress) * 0.28;
      const [cx, cy] = tileCenter(puff.x, puff.y);
      ctx!.strokeStyle = colorAlpha(p.hunter, alpha);
      ctx!.lineWidth = 1.25;
      ctx!.beginPath();
      ctx!.arc(cx, cy, ts * (0.2 + progress * 0.24), 0, Math.PI * 2);
      ctx!.stroke();
    }
  }

  function renderHighlightTiles(now: number, p: PaletteColors, highContrast: boolean, reduced: boolean): void {
    if (highlightTiles.length === 0 || !currentState) return;
    const ts = layout.tileSize;
    const pulse = reduced ? 0.8 : 0.65 + 0.35 * Math.sin(now * 0.006);
    const bracket = Math.max(5, ts * 0.24);

    for (const [gx, gy] of highlightTiles) {
      if (gx < 0 || gy < 0 || gx >= currentState.width || gy >= currentState.height) continue;
      const x = layout.originX + gx * ts + 2;
      const y = layout.originY + gy * ts + 2;
      const s = ts - 4;

      drawRoundedRect(ctx!, x, y, s, s, Math.min(6, ts * 0.16));
      ctx!.fillStyle = colorAlpha(p.chime, 0.12 * pulse);
      ctx!.fill();

      ctx!.strokeStyle = colorAlpha(p.chime, (highContrast ? 0.98 : 0.82) * pulse);
      ctx!.lineWidth = highContrast ? 2.6 : 2;
      ctx!.beginPath();
      // Top-left
      ctx!.moveTo(x, y + bracket);
      ctx!.lineTo(x, y);
      ctx!.lineTo(x + bracket, y);
      // Top-right
      ctx!.moveTo(x + s - bracket, y);
      ctx!.lineTo(x + s, y);
      ctx!.lineTo(x + s, y + bracket);
      // Bottom-right
      ctx!.moveTo(x + s, y + s - bracket);
      ctx!.lineTo(x + s, y + s);
      ctx!.lineTo(x + s - bracket, y + s);
      // Bottom-left
      ctx!.moveTo(x + bracket, y + s);
      ctx!.lineTo(x, y + s);
      ctx!.lineTo(x, y + s - bracket);
      ctx!.stroke();
    }
  }

  function isKnownWall(state: GameState, x: number, y: number): boolean {
    const tile = state.tiles[y]?.[x];
    return Boolean(tile && tile.chalkMemory && tile.wall);
  }

  function renderChimePreview(
    state: GameState,
    now: number,
    p: PaletteColors,
    highContrast: boolean,
    reduced: boolean,
  ): void {
    if (!chimeActive || state.chimes <= 0 || state.status !== 'playing') return;

    const ts = layout.tileSize;
    const [px, py] = state.player;
    const pulse = reduced ? 0.85 : 0.72 + 0.28 * Math.sin(now * 0.007);

    let activeDir: Coord | null = null;
    let activeDist = 0;
    if (chimeHovered) {
      const dx = chimeHovered[0] - px;
      const dy = chimeHovered[1] - py;
      if ((dx === 0) !== (dy === 0)) {
        activeDir = [Math.sign(dx), Math.sign(dy)];
        activeDist = Math.min(CHIME_MAX_DISTANCE, Math.abs(dx) + Math.abs(dy));
      }
    }

    for (const [dx, dy] of CARDINAL_DIRS) {
      const isFocusedLane =
        activeDir !== null && activeDir[0] === dx && activeDir[1] === dy;
      const laneCoords: Coord[] = [];
      let hitKnownWall = false;

      for (let d = 1; d <= CHIME_MAX_DISTANCE; d++) {
        const tx = px + dx * d;
        const ty = py + dy * d;
        if (tx < 0 || ty < 0 || tx >= state.width || ty >= state.height) break;
        if (isKnownWall(state, tx, ty)) {
          hitKnownWall = true;
          break;
        }
        laneCoords.push([tx, ty]);
      }

      const laneEndDist = laneCoords.length;
      const targetDist = isFocusedLane ? Math.min(activeDist, laneEndDist) : 0;

      for (let i = 0; i < laneCoords.length; i++) {
        const d = i + 1;
        const [tx, ty] = laneCoords[i];
        const x = layout.originX + tx * ts + 2.5;
        const y = layout.originY + ty * ts + 2.5;
        const s = ts - 5;
        const inFocusedRange = isFocusedLane && d <= targetDist;
        const isTargetCell = isFocusedLane && d === targetDist;

        drawRoundedRect(ctx!, x, y, s, s, Math.min(6, ts * 0.16));
        ctx!.fillStyle = colorAlpha(
          p.chime,
          inFocusedRange ? 0.22 * pulse : isFocusedLane ? 0.11 : 0.09,
        );
        ctx!.fill();
        ctx!.strokeStyle = colorAlpha(
          p.chime,
          isTargetCell ? 0.96 : inFocusedRange ? 0.72 : highContrast ? 0.62 : 0.42,
        );
        ctx!.lineWidth = isTargetCell ? 2.4 : highContrast ? 1.7 : 1.25;
        ctx!.stroke();

        const [cx, cy] = tileCenter(tx, ty);
        ctx!.fillStyle = colorAlpha(p.chime, isTargetCell ? 0.98 : 0.62);
        ctx!.beginPath();
        ctx!.arc(
          cx,
          cy,
          isTargetCell ? Math.max(3, ts * 0.11) : Math.max(1.8, ts * 0.065),
          0,
          Math.PI * 2,
        );
        ctx!.fill();
      }

      if (isFocusedLane && targetDist > 0) {
        const [sx, sy] = tileCenter(px, py);
        const [ex, ey] = tileCenter(px + dx * targetDist, py + dy * targetDist);
        ctx!.save();
        ctx!.setLineDash([4, 4]);
        ctx!.strokeStyle = colorAlpha(p.chime, 0.8);
        ctx!.lineWidth = 1.6;
        ctx!.beginPath();
        ctx!.moveTo(sx, sy);
        ctx!.lineTo(ex, ey);
        ctx!.stroke();
        ctx!.restore();

        if (hitKnownWall && activeDist > laneEndDist) {
          const [wx, wy] = tileCenter(
            px + dx * (laneEndDist + 0.5),
            py + dy * (laneEndDist + 0.5),
          );
          ctx!.strokeStyle = colorAlpha(p.chime, 0.95);
          ctx!.lineWidth = 2;
          ctx!.beginPath();
          ctx!.arc(wx, wy, Math.max(4, ts * 0.14), 0, Math.PI * 2);
          ctx!.stroke();
        }
      }
    }
  }

  function renderWaves(state: GameState, now: number, p: PaletteColors, reduced: boolean): void {
    const ts = layout.tileSize;

    for (const wave of visualWaves) {
      const elapsed = now - wave.startTime;
      const progress = wave.duration <= 0 ? 1 : Math.min(1, Math.max(0, elapsed / wave.duration));
      const fade = 1 - progress;
      const [ox, oy] = tileCenter(wave.origin[0], wave.origin[1]);

      if (wave.kind === 'exit-bearing') {
        // Brief faint directional hint from spawn toward Exit without revealing maze layout
        const [sx, sy] = tileCenter(state.spawn[0], state.spawn[1]);
        const angle = Math.atan2(oy - sy, ox - sx);
        const dist = Math.hypot(ox - sx, oy - sy);
        if (dist > ts * 0.8) {
          const notchStart = ts * 0.65;
          const notchEnd = Math.min(dist * 0.55, ts * 2.1);
          ctx!.strokeStyle = colorAlpha(p.exit, fade * 0.36);
          ctx!.lineWidth = 1.5;
          ctx!.beginPath();
          ctx!.moveTo(sx + Math.cos(angle) * notchStart, sy + Math.sin(angle) * notchStart);
          ctx!.lineTo(sx + Math.cos(angle) * notchEnd, sy + Math.sin(angle) * notchEnd);
          ctx!.stroke();
        }

        const r = reduced ? ts * 0.5 : ts * (0.28 + easeOutCubic(progress) * wave.maxRadius * 0.55);
        ctx!.strokeStyle = colorAlpha(p.exit, fade * 0.42);
        ctx!.lineWidth = 1.6;
        ctx!.beginPath();
        ctx!.arc(ox, oy, r, 0, Math.PI * 2);
        ctx!.stroke();
        continue;
      }

      const color =
        wave.kind === 'chime'
          ? p.chime
          : wave.kind === 'hunter'
            ? p.hunter
            : wave.isGlassStep
              ? p.glass
              : p.sonar;

      const radius = reduced
        ? Math.max(ts * 0.45, Math.min(wave.maxRadius * ts * 0.42, ts * 1.8))
        : Math.max(4, easeOutCubic(progress) * wave.maxRadius * ts);
      const peakAlpha =
        wave.kind === 'ping' || wave.kind === 'chime'
          ? 0.84
          : wave.kind === 'hunter'
            ? 0.72
            : wave.kind === 'spawn'
              ? 0.62
              : wave.isGlassStep
                ? 0.68
                : 0.46;

      // Soft outer stroke halo avoids expensive blur filters on low-end mobile GPUs
      if (wave.loud && !reduced) {
        ctx!.strokeStyle = colorAlpha(color, peakAlpha * fade * 0.28);
        ctx!.lineWidth = 7;
        ctx!.beginPath();
        ctx!.arc(ox, oy, radius, 0, Math.PI * 2);
        ctx!.stroke();
      }

      ctx!.strokeStyle = colorAlpha(color, peakAlpha * fade);
      ctx!.lineWidth = wave.kind === 'ping' || wave.kind === 'chime' ? 2.4 : 1.75;
      ctx!.beginPath();
      ctx!.arc(ox, oy, radius, 0, Math.PI * 2);
      ctx!.stroke();

      if (!reduced && (wave.loud || wave.isGlassStep) && progress > 0.14) {
        const innerR = Math.max(2, easeOutCubic(progress - 0.14) * wave.maxRadius * ts * 0.88);
        ctx!.strokeStyle = colorAlpha(color, peakAlpha * fade * 0.45);
        ctx!.lineWidth = 1.25;
        ctx!.beginPath();
        ctx!.arc(ox, oy, innerR, 0, Math.PI * 2);
        ctx!.stroke();
      }
    }
  }

  function renderChimeArc(now: number, p: PaletteColors, reduced: boolean): void {
    if (!chimeArc || chimeArc.trail.length === 0) return;
    const elapsed = now - chimeArc.startTime;
    const total = chimeArc.travelDuration + chimeArc.fadeDuration;
    if (elapsed >= total) return;

    const ts = layout.tileSize;
    const start = chimeArc.trail[0];
    const end = chimeArc.landing;
    const [sx, sy] = tileCenter(start[0], start[1]);
    const [ex, ey] = tileCenter(end[0], end[1]);
    const mx = (sx + ex) * 0.5;
    const my = (sy + ey) * 0.5 - Math.min(ts * 0.9, Math.hypot(ex - sx, ey - sy) * 0.22);

    const fadeProgress =
      elapsed <= chimeArc.travelDuration
        ? 0
        : (elapsed - chimeArc.travelDuration) / Math.max(1, chimeArc.fadeDuration);
    const alpha = 1 - fadeProgress;

    ctx!.save();
    ctx!.setLineDash([5, 4]);
    ctx!.strokeStyle = colorAlpha(p.chime, alpha * 0.8);
    ctx!.lineWidth = 2;
    ctx!.beginPath();
    ctx!.moveTo(sx, sy);
    ctx!.quadraticCurveTo(mx, my, ex, ey);
    ctx!.stroke();
    ctx!.restore();

    if (chimeArc.bounced) {
      const len = chimeArc.trail.length;
      const bounceOffsetX =
        len >= 2 ? Math.sign(chimeArc.trail[len - 1][0] - chimeArc.trail[len - 2][0]) * ts * 0.38 : 0;
      const bounceOffsetY =
        len >= 2 ? Math.sign(chimeArc.trail[len - 1][1] - chimeArc.trail[len - 2][1]) * ts * 0.38 : 0;
      const r = Math.max(3.5, ts * 0.13);
      ctx!.save();
      ctx!.translate(ex + bounceOffsetX, ey + bounceOffsetY);
      ctx!.rotate(Math.PI * 0.25);
      ctx!.strokeStyle = colorAlpha(p.chime, alpha * 0.95);
      ctx!.lineWidth = 2;
      ctx!.strokeRect(-r, -r, r * 2, r * 2);
      ctx!.restore();
    }

    if (!reduced && elapsed < chimeArc.travelDuration && chimeArc.travelDuration > 0) {
      const t = easeOutCubic(elapsed / chimeArc.travelDuration);
      const inv = 1 - t;
      const bx = inv * inv * sx + 2 * inv * t * mx + t * t * ex;
      const by = inv * inv * sy + 2 * inv * t * my + t * t * ey;
      ctx!.fillStyle = p.chime;
      ctx!.beginPath();
      ctx!.arc(bx, by, Math.max(3.5, ts * 0.12), 0, Math.PI * 2);
      ctx!.fill();
    } else {
      ctx!.fillStyle = colorAlpha(p.chime, alpha * 0.9);
      ctx!.beginPath();
      ctx!.arc(ex, ey, Math.max(3, ts * 0.1), 0, Math.PI * 2);
      ctx!.fill();
    }
  }

  function renderHunter(
    hunter: Hunter,
    now: number,
    p: PaletteColors,
    highContrast: boolean,
    reduced: boolean,
  ): void {
    if (hunter.revealAlpha <= 0.05) return;

    const ts = layout.tileSize;
    const pos = getInterpolatedCoord(hunter.pos, hunterGlides.get(hunter.id), now, reduced);
    const [cx, cy] = tileCenter(pos[0], pos[1]);
    const alpha = Math.min(1, Math.max(0.72, hunter.revealAlpha));
    const heading = hunterHeadings.get(hunter.id) ?? [0, -1];
    const angle = Math.atan2(heading[1], heading[0]) + Math.PI * 0.5;
    const r = Math.max(6, ts * 0.3);

    if (hunter.state !== 'patrol') {
      const alertColor = hunter.state === 'chase' ? p.hunter : p.chime;
      const pulse = reduced ? 0.45 : 0.3 + 0.3 * Math.sin(now * 0.008);
      ctx!.strokeStyle = colorAlpha(alertColor, alpha * pulse);
      ctx!.lineWidth = 2;
      ctx!.beginPath();
      ctx!.arc(cx, cy, r * 1.42, 0, Math.PI * 2);
      ctx!.stroke();
    }

    ctx!.save();
    ctx!.translate(cx, cy);
    ctx!.rotate(angle);
    ctx!.beginPath();
    ctx!.moveTo(0, -r * 1.08);
    ctx!.lineTo(r * 0.92, r * 0.82);
    ctx!.lineTo(-r * 0.92, r * 0.82);
    ctx!.closePath();
    ctx!.fillStyle = colorAlpha(p.hunter, alpha * (highContrast ? 0.45 : 0.28));
    ctx!.fill();
    ctx!.strokeStyle = colorAlpha(p.hunter, alpha);
    ctx!.lineWidth = highContrast ? 2.8 : 2.1;
    ctx!.stroke();

    ctx!.fillStyle = colorAlpha(p.hunter, alpha);
    ctx!.beginPath();
    ctx!.arc(0, r * 0.2, Math.max(1.8, r * 0.22), 0, Math.PI * 2);
    ctx!.fill();
    ctx!.restore();

    if (hunter.state === 'chase' || hunter.state === 'investigate') {
      const badgeText = hunter.state === 'chase' ? '!' : '?';
      const badgeColor = hunter.state === 'chase' ? p.hunter : p.chime;
      const badgeR = Math.max(6.5, ts * 0.22);
      const bx = cx;
      const by = cy - r - badgeR * 0.55;

      ctx!.fillStyle = colorAlpha(p.bg, 0.92);
      ctx!.beginPath();
      ctx!.arc(bx, by, badgeR, 0, Math.PI * 2);
      ctx!.fill();
      ctx!.strokeStyle = colorAlpha(badgeColor, 0.95);
      ctx!.lineWidth = highContrast ? 2 : 1.5;
      ctx!.stroke();

      ctx!.fillStyle = badgeColor;
      ctx!.font = `700 ${Math.max(9, Math.round(badgeR * 1.45))}px "Space Mono", ui-monospace, monospace`;
      ctx!.textAlign = 'center';
      ctx!.textBaseline = 'middle';
      ctx!.fillText(badgeText, bx, by + 0.5);
    }
  }

  function renderPlayer(
    state: GameState,
    now: number,
    p: PaletteColors,
    highContrast: boolean,
    reduced: boolean,
  ): void {
    const ts = layout.tileSize;
    const pos = getInterpolatedCoord(state.player, playerGlide, now, reduced);
    let [cx, cy] = tileCenter(pos[0], pos[1]);

    if (!reduced && bumpFlash) {
      const bt = 1 - Math.min(1, (now - bumpFlash.startTime) / BUMP_FLASH_MS);
      const nudge = Math.sin(bt * Math.PI) * ts * 0.14;
      const dx = Math.sign(bumpFlash.coord[0] - state.player[0]);
      const dy = Math.sign(bumpFlash.coord[1] - state.player[1]);
      cx += dx * nudge;
      cy += dy * nudge;
    }

    const coreR = Math.max(5.5, ts * 0.24);
    const breath = reduced ? 0 : 0.5 + 0.5 * Math.sin(now * 0.0045);
    const playerColor = state.status === 'won' ? p.exit : p.sonar;

    ctx!.fillStyle = colorAlpha(playerColor, highContrast ? 0.28 : 0.2 + breath * 0.08);
    ctx!.beginPath();
    ctx!.arc(cx, cy, coreR * (1.75 + breath * 0.22), 0, Math.PI * 2);
    ctx!.fill();

    ctx!.fillStyle = colorAlpha(playerColor, 0.35);
    ctx!.beginPath();
    ctx!.arc(cx, cy, coreR * 1.28, 0, Math.PI * 2);
    ctx!.fill();

    ctx!.fillStyle = playerColor;
    ctx!.beginPath();
    ctx!.arc(cx, cy, coreR, 0, Math.PI * 2);
    ctx!.fill();

    ctx!.strokeStyle = highContrast ? p.text : p.bg;
    ctx!.lineWidth = highContrast ? 2.4 : 1.8;
    ctx!.stroke();

    ctx!.fillStyle = p.text;
    ctx!.beginPath();
    ctx!.arc(cx, cy, Math.max(1.8, coreR * 0.34), 0, Math.PI * 2);
    ctx!.fill();
  }

  function renderCaughtOverlay(now: number, p: PaletteColors): void {
    if (caughtFlashStart === null) return;
    const progress = Math.min(1, Math.max(0, (now - caughtFlashStart) / CAUGHT_FLASH_MS));
    const alpha = (1 - progress) * 0.28;
    const grad = ctx!.createRadialGradient(
      viewW * 0.5,
      viewH * 0.5,
      Math.min(viewW, viewH) * 0.25,
      viewW * 0.5,
      viewH * 0.5,
      Math.max(viewW, viewH) * 0.72,
    );
    grad.addColorStop(0, colorAlpha(p.hunter, 0));
    grad.addColorStop(1, colorAlpha(p.hunter, alpha));
    ctx!.fillStyle = grad;
    ctx!.fillRect(0, 0, viewW, viewH);
  }

  function renderFrame(now: number): boolean {
    if (destroyed) return false;
    const dtSec = Math.min(0.05, Math.max(0, (now - lastFrameAt) * 0.001));
    lastFrameAt = now;

    const reduced = opts.getMotionReduced();
    const highContrast = opts.getHighContrast();
    updateTheme(now, reduced);
    const hasActiveAnim = updateAnimations(now, dtSec, reduced);

    const p = activePalette;
    renderStageBackground();

    if (!currentState) {
      return hasActiveAnim;
    }

    let shakeX = 0;
    let shakeY = 0;
    if (!reduced && shakeAnim) {
      const elapsed = now - shakeAnim.startTime;
      const t = Math.min(1, Math.max(0, elapsed / shakeAnim.duration));
      const damping = 1 - t;
      shakeX = Math.sin(elapsed * 0.065) * shakeAnim.amplitude * damping;
      shakeY = Math.cos(elapsed * 0.082) * shakeAnim.amplitude * 0.6 * damping;
    }

    ctx!.save();
    if (shakeX !== 0 || shakeY !== 0) {
      ctx!.translate(shakeX, shakeY);
    }

    renderBoardFrame(p, highContrast);
    renderTiles(currentState, now, p, highContrast, reduced);
    renderErasePuffs(now, p);
    renderChimePreview(currentState, now, p, highContrast, reduced);
    renderHighlightTiles(now, p, highContrast, reduced);
    renderWaves(currentState, now, p, reduced);
    renderChimeArc(now, p, reduced);

    for (const hunter of currentState.hunters) {
      renderHunter(hunter, now, p, highContrast, reduced);
    }
    renderPlayer(currentState, now, p, highContrast, reduced);

    ctx!.restore();
    renderCaughtOverlay(now, p);

    return (
      hasActiveAnim ||
      (!reduced &&
        (chimeActive || highlightTiles.length > 0 || currentState.status === 'playing'))
    );
  }

  function tick(now: number): void {
    rafId = null;
    if (destroyed || wasHidden) return;
    const keepGoing = renderFrame(now);
    if (keepGoing) {
      rafId = requestAnimationFrame(tick);
    }
  }

  function ensureLoop(): void {
    if (destroyed || wasHidden || rafId !== null) return;
    rafId = requestAnimationFrame(tick);
  }

  function stopLoop(): void {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function pointerToGrid(clientX: number, clientY: number): Coord | null {
    if (!currentState) return null;
    const rect = canvas.getBoundingClientRect();
    const lx = clientX - rect.left;
    const ly = clientY - rect.top;
    const gx = Math.floor((lx - layout.originX) / layout.tileSize);
    const gy = Math.floor((ly - layout.originY) / layout.tileSize);
    if (gx < 0 || gy < 0 || gx >= currentState.width || gy >= currentState.height) {
      return null;
    }
    return [gx, gy];
  }

  function handlePointerDown(e: PointerEvent): void {
    if (destroyed || !currentState) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const coord = pointerToGrid(e.clientX, e.clientY);
    if (!coord) return;
    opts.onTileTap(coord[0], coord[1]);
  }

  function handlePointerMove(e: PointerEvent): void {
    if (destroyed || !chimeActive || e.pointerType !== 'mouse') return;
    const coord = pointerToGrid(e.clientX, e.clientY);
    const unchanged =
      coord === null
        ? chimeHovered === null
        : chimeHovered !== null && coord[0] === chimeHovered[0] && coord[1] === chimeHovered[1];
    if (!unchanged) {
      chimeHovered = coord;
      renderFrame(performance.now());
      ensureLoop();
    }
  }

  function handlePointerLeave(): void {
    if (destroyed || !chimeActive || chimeHovered === null) return;
    chimeHovered = null;
    renderFrame(performance.now());
    ensureLoop();
  }

  function handleVisibilityChange(): void {
    if (destroyed) return;
    wasHidden = document.hidden;
    if (wasHidden) {
      stopLoop();
    } else {
      lastFrameAt = performance.now();
      renderFrame(lastFrameAt);
      ensureLoop();
    }
  }

  const resizeObserver =
    typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => resize()) : null;
  if (resizeObserver) {
    resizeObserver.observe(canvas);
  } else {
    window.addEventListener('resize', resize);
  }

  const mutationObserver =
    typeof MutationObserver !== 'undefined' && document.documentElement
      ? new MutationObserver(() => {
          if (destroyed) return;
          renderFrame(performance.now());
          ensureLoop();
        })
      : null;
  if (mutationObserver) {
    mutationObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-motion', 'data-contrast'],
    });
  }

  canvas.addEventListener('pointerdown', handlePointerDown);
  canvas.addEventListener('pointermove', handlePointerMove);
  canvas.addEventListener('pointerleave', handlePointerLeave);
  document.addEventListener('visibilitychange', handleVisibilityChange);

  resize();

  return {
    renderState(state: GameState, fx?: TurnResult): void {
      if (destroyed) return;
      const now = performance.now();
      const reduced = opts.getMotionReduced();

      if (state === lastStateRef && !fx) {
        renderFrame(now);
        ensureLoop();
        return;
      }

      const prevTurn = lastTurn;
      const prevStatus = lastStatus;
      const isReset =
        lastSectorId !== state.sectorId ||
        state.turn < prevTurn ||
        (state.turn === 0 && !fx && state.waves.some((w) => w.kind === 'spawn')) ||
        tileFlash.length !== state.height ||
        (tileFlash[0]?.length ?? 0) !== state.width;

      currentState = state;
      lastStateRef = state;
      layout = computeLayout(state.width, state.height);
      notifyLayoutChange();

      if (isReset) {
        resetVisualBuffers(state);
      } else {
        for (let y = 0; y < state.height; y++) {
          for (let x = 0; x < state.width; x++) {
            const hadChalk = prevChalk[y]?.[x] ?? false;
            const hasChalk = state.tiles[y][x].chalkMemory;
            if (hadChalk && !hasChalk && !reduced) {
              erasePuffs.push({ x, y, startTime: now, duration: ERASE_PUFF_MS });
            }
            if (!hasChalk && tileFlash[y]) {
              tileFlash[y][x] = 0;
            }
            if (prevChalk[y]) {
              prevChalk[y][x] = hasChalk;
            }
          }
        }
      }

      lastSectorId = state.sectorId;
      lastTurn = state.turn;
      lastStatus = state.status;

      const advancedTurn = !isReset && state.turn > prevTurn;
      if (advancedTurn && !reduced) {
        const pdx = state.player[0] - state.prevPlayer[0];
        const pdy = state.player[1] - state.prevPlayer[1];
        if (Math.abs(pdx) + Math.abs(pdy) === 1) {
          playerGlide = {
            from: [state.prevPlayer[0], state.prevPlayer[1]],
            to: [state.player[0], state.player[1]],
            startTime: now,
            duration: PLAYER_GLIDE_MS,
          };
        }

        for (const hunter of state.hunters) {
          const hdx = hunter.pos[0] - hunter.prevPos[0];
          const hdy = hunter.pos[1] - hunter.prevPos[1];
          if (hdx !== 0 || hdy !== 0) {
            hunterHeadings.set(hunter.id, [Math.sign(hdx), Math.sign(hdy)]);
            if (Math.abs(hdx) + Math.abs(hdy) === 1) {
              hunterGlides.set(hunter.id, {
                from: [hunter.prevPos[0], hunter.prevPos[1]],
                to: [hunter.pos[0], hunter.pos[1]],
                startTime: now,
                duration: HUNTER_GLIDE_MS,
              });
            }
          }
        }
      } else {
        for (const hunter of state.hunters) {
          const hdx = hunter.pos[0] - hunter.prevPos[0];
          const hdy = hunter.pos[1] - hunter.prevPos[1];
          if (hdx !== 0 || hdy !== 0) {
            hunterHeadings.set(hunter.id, [Math.sign(hdx), Math.sign(hdy)]);
          }
        }
      }

      ingestStateWaves(state, now, reduced);

      if (fx?.chimeResult) {
        ingestChimeFx(fx.chimeResult, now, reduced);
      }

      if (fx?.bumpedWall && fx.bumpedCoord) {
        const [bx, by] = fx.bumpedCoord;
        if (tileFlash[by] && bx >= 0 && bx < tileFlash[by].length) {
          tileFlash[by][bx] = Math.max(tileFlash[by][bx], 0.92);
        }
        bumpFlash = { coord: [bx, by], startTime: now };
        if (!reduced) {
          shakeAnim = { startTime: now, duration: BUMP_SHAKE_MS, amplitude: BUMP_SHAKE_PX };
        }
      }

      if (state.status === 'lost' && prevStatus !== 'lost') {
        caughtFlashStart = now;
        if (!reduced) {
          shakeAnim = { startTime: now, duration: CAUGHT_SHAKE_MS, amplitude: CAUGHT_SHAKE_PX };
        }
      }

      renderFrame(now);
      ensureLoop();
    },

    setTheme(mode: ResolvedTheme): void {
      if (destroyed) return;
      const nextPalette = THEME_PALETTES[mode];
      const now = performance.now();

      if (opts.getMotionReduced()) {
        fromPalette = { ...nextPalette };
        toPalette = { ...nextPalette };
        activePalette = { ...nextPalette };
        themeTransitioning = false;
        renderFrame(now);
        return;
      }

      fromPalette = { ...activePalette };
      toPalette = { ...nextPalette };
      themeTransitionStart = now;
      themeTransitioning = true;
      renderFrame(now);
      ensureLoop();
    },

    setChimeMode(active: boolean, hoveredTile: Coord | null): void {
      if (destroyed) return;
      chimeActive = active;
      chimeHovered = active && hoveredTile ? [hoveredTile[0], hoveredTile[1]] : null;
      renderFrame(performance.now());
      ensureLoop();
    },

    setHighlightTiles(coords: Coord[]): void {
      if (destroyed) return;
      highlightTiles = coords.map((c) => [c[0], c[1]] as Coord);
      renderFrame(performance.now());
      ensureLoop();
    },

    setHudInsets(topPx: number, bottomPx: number): void {
      if (destroyed) return;
      const nextTop = Number.isFinite(topPx) ? Math.max(0, topPx) : 0;
      const nextBottom = Number.isFinite(bottomPx) ? Math.max(0, bottomPx) : 0;
      if (hudInsetTop === nextTop && hudInsetBottom === nextBottom) {
        return;
      }
      hudInsetTop = nextTop;
      hudInsetBottom = nextBottom;
      if (currentState) {
        layout = computeLayout(currentState.width, currentState.height);
        notifyLayoutChange();
      }
      renderFrame(performance.now());
      ensureLoop();
    },

    getBoardBounds(): BoardBounds | null {
      return currentBoardBounds();
    },

    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      stopLoop();
      if (resizeObserver) {
        resizeObserver.disconnect();
      } else {
        window.removeEventListener('resize', resize);
      }
      if (mutationObserver) {
        mutationObserver.disconnect();
      }
      canvas.removeEventListener('pointerdown', handlePointerDown);
      canvas.removeEventListener('pointermove', handlePointerMove);
      canvas.removeEventListener('pointerleave', handlePointerLeave);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      visualWaves = [];
      erasePuffs = [];
      highlightTiles = [];
      hunterGlides.clear();
      hunterHeadings.clear();
    },
  };
}
