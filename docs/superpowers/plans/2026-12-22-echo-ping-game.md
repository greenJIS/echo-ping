# Echo Ping — Complete Game Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the complete **Echo Ping** turn-based tactical sonar stealth game with Starting Loading Screen, Home screen, Connected Sector Map, Full-Bleed Game Stage (floating glass HUD pills, shared bottom Action Dock, Interactive Tutorial, Daily Seeded Run), Settings Modal, Dark/Light/System themes, custom typography, and micro-animations.

**Architecture:** Zero-framework modular TypeScript + CSS Custom Properties + HTML5 2D Canvas built on Vite, separating deterministic turn-based engine (`src/engine/`) from procedural Web Audio (`src/audio/`), theme/save persistence (`src/state/`), Canvas rendering (`src/canvas/`), and lazy-loaded UI screens (`src/screens/`) connected by a translucent-skeleton router (`src/ui/router.ts`).

**Tech Stack:** Vite 6, TypeScript 5, HTML5 2D Canvas, Web Audio API, CSS Custom Properties, Vitest.

**Spec:** [2026-12-22-echo-ping-design.md](file:///home/jis/Projects/games/echo-ping/docs/superpowers/specs/2026-12-22-echo-ping-design.md)

## Global Constraints

- Pure `1:1` turn pacing: `Step`, `Ping`, `Throw Chime`, and `Wait` execute 1 deterministic tick; animations never block input or advance hunters on timers.
- Zero external UI frameworks or backend servers; persistence strictly in `localStorage` (`echo-ping:settings:v1`, `echo-ping:save:v1`).
- Dual themes (`Bio-Acoustic Cavern` Dark `#060c0a` / `Foggy Stone` Light `#edf2ef` + `System`) with `260ms` synchronized CSS + Canvas palette interpolation.
- Typography: `Plus Jakarta Sans` (500, 600, 700) + `Space Mono` (400, 700, `tabular-nums`), gated on `document.fonts.ready` in Splash.
- Touch/Keyboard parity (`../cross-device-game-analysis/parity-checklist.md`): `44×44px` min targets, `touch-action: none` on game canvas, `100dvh` + `viewport-fit=cover` + `env(safe-area-inset-*)`, `e.preventDefault()` on `Space`/`Arrow*`, `e.repeat` ignored, Reset-only (`R`) with Undo (`Z`) intentionally excluded.
- Reduced Motion (`prefers-reduced-motion: reduce` or Settings `Motion = Reduced`) disables camera shake, scale springs, and ambient waves, keeping `120ms` opacity crossfades.
- Note on git: directory has no git repository yet; do not run `git commit` unless user initializes git and requests commits.

## Review Focus

- **Wall-bump & Chime cancel turn safety:** Bumping an unrevealed wall or cancelling Chime targeting (`Esc` / re-tap) spends `0` turns, leaves `steps`/`pings` unchanged, and does not move hunters (wall bump reveals only that wall tile). Pinned in Task 4.
- **Darkness anti-leak on touch tap-to-move:** Touch BFS pathfinding routes strictly through `revealed` or `chalkMemory` walkable tiles so tapping across darkness never leaks hidden maze geometry. Pinned in Task 2.
- **Floor (`moss`/`glass`) & `Exit` memory erasure:** Surfaces and `Exit` start dark, persist in `chalkMemory` after sonar hit, and wipe when any hunter enters Manhattan distance `<= 2`. Pinned in Task 3.
- **Daily Run determinism, solvability & retry penalty:** `generateDailySectors(utcDate)` always emits 5 solvable sectors with hunters `> 3` Manhattan tiles from `Spawn`, and retrying a failed Daily sector adds `+5` score penalty cleanly. Pinned in Task 6 & Task 7.
- **Campaign solvability & Tutorial soft-lock guardrails:** All 10 handcrafted sectors reach `Exit` cleanly without hunter spawn traps, and Tutorial steps `1–4` auto-rewind on mistake/capture with unlimited Chimes. Pinned in Task 5 & Task 12.

---

### Task 1: Project Scaffolding, Tokens & Pre-Paint Theme Boot

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `.gitignore`, `index.html`
- Create: `src/styles/tokens.css`, `src/styles/animations.css`, `src/styles/app.css`

**Interfaces:**
- Produces: Vite dev/build (`npm run dev`, `npm run build`), Vitest (`npm test`), CSS token contract (`[data-theme="dark" | "light"]`, `[data-motion="reduced"]`, `[data-contrast="high"]`, `.glass-pill`, `.glass-modal`, `.glass-skeleton`).

- [ ] **Step 1: Initialize project manifests and `.gitignore`**

Create `package.json` (`type: "module"`, scripts `dev`, `build`, `preview`, `test`, `test:watch`, `typecheck`), `tsconfig.json` (`strict: true`, `target: "ES2022"`, `moduleResolution: "bundler"`), `vite.config.ts` (code-splitting manual chunks optional, `base: "./"`), `vitest.config.ts` (`environment: "node"`), and `.gitignore` (`node_modules/`, `dist/`, `.superpowers/`).

- [ ] **Step 2: Install dev dependencies (`vite`, `typescript`, `vitest`)**

Run: `cd /home/jis/Projects/games/echo-ping && npm install -D vite typescript vitest`
Expected: `node_modules/` created and `package-lock.json` written with 0 errors.

- [ ] **Step 3: Create `index.html` with pre-paint theme script, safe-area viewport, and custom fonts**

Include `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />`, Google Fonts `<link>` for `Plus Jakarta Sans:wght@500;600;700` and `Space+Mono:wght@400;700`, inline `<script>` reading `echo-ping:settings:v1` + `matchMedia('(prefers-color-scheme: light)')` to set `data-theme` and `data-motion` on `<html>` before first paint, and `<div id="app"></div>` mounting `/src/main.ts`.

- [ ] **Step 4: Create `src/styles/tokens.css`, `src/styles/animations.css`, and `src/styles/app.css`**

Define exact Dark (`#060c0a`, `rgba(10, 22, 18, 0.72)`, `#2dd4bf`, `#a78bfa`, `#38bdf8`, `#f43f5e`, `#10b981`, `#fbbf24`) and Light (`#edf2ef`, `rgba(255, 255, 255, 0.78)`, `#0d9488`, `#6d28d9`, `#0284c7`, `#e11d48`, `#059669`, `#d97706`) custom properties, `260ms` theme crossfade transitions, segmented pill thumb spring (`220ms cubic-bezier(0.22, 1, 0.36, 1)`), numeric badge pop/roll keyframes, translucent skeleton shimmer, and `[data-motion="reduced"]` / `@media (prefers-reduced-motion: reduce)` overrides.

- [ ] **Step 5: Verify TypeScript & Vite baseline**

Run: `cd /home/jis/Projects/games/echo-ping && npx tsc --noEmit`
Expected: Exit code 0 (create minimal placeholder `src/main.ts` if needed before Step 5, or verify after Task 7/13).

---

### Task 2: Engine Types & Grid / Pathfinding Primitives

**Files:**
- Create: `src/engine/types.ts`
- Create: `src/engine/grid.ts`
- Test: `src/engine/__tests__/grid.test.ts`

**Interfaces:**
- Produces:
  - Types in `src/engine/types.ts`: `Surface` (`'stone' | 'moss' | 'glass'`), `Tile`, `Coord` (`[number, number]`), `HunterState` (`'patrol' | 'investigate' | 'chase'`), `Hunter`, `PingWave`, `SectorDef`, `GameState`, `TurnAction`, `TurnResult`
  - Functions in `src/engine/grid.ts`: `parseSectorGrid(grid: string[]): { width: number; height: number; tiles: Tile[][]; spawn: Coord; exit: Coord }`, `inBounds(state, x, y): boolean`, `isWalkable(state, x, y): boolean`, `bfsNextStep(tiles, from, to): Coord | null`, `rememberedBfsNextStep(tiles, from, to): Coord | null`, `acousticBfsDistance(tiles, from, to, maxDist): number | null`, `hasCardinalLos(tiles, a, b): boolean`, `hasLineOfSight(tiles, a, b): boolean`

- [ ] **Step 1: Write failing grid & darkness-BFS tests in `src/engine/__tests__/grid.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import { parseSectorGrid, bfsNextStep, rememberedBfsNextStep, acousticBfsDistance, hasCardinalLos } from '../grid';

const SAMPLE = [
  '#####',
  '#S.m#',
  '#.#g#',
  '#..E#',
  '#####',
];

describe('grid primitives', () => {
  it('parses walls, surfaces, spawn, and exit', () => {
    const parsed = parseSectorGrid(SAMPLE);
    expect(parsed.spawn).toEqual([1, 1]);
    expect(parsed.exit).toEqual([3, 3]);
    expect(parsed.tiles[1][3].surface).toBe('moss');
    expect(parsed.tiles[2][3].surface).toBe('glass');
    expect(parsed.tiles[2][2].wall).toBe(true);
    expect(parsed.tiles[1][3].chalkMemory).toBe(false);
  });

  it('rememberedBfsNextStep refuses unrevealed tiles to prevent darkness wall leaks', () => {
    const parsed = parseSectorGrid(SAMPLE);
    // Mark only (1,1) and (2,1) remembered; (2,2) wall is unknown -> must not route around it blindly
    parsed.tiles[1][1].chalkMemory = true;
    parsed.tiles[1][2].chalkMemory = true;
    expect(rememberedBfsNextStep(parsed.tiles, [1, 1], [3, 3])).toBeNull();
    // Once full path is remembered, routes cleanly
    for (const row of parsed.tiles) for (const t of row) t.chalkMemory = true;
    expect(rememberedBfsNextStep(parsed.tiles, [1, 1], [3, 3])).toEqual([2, 1]);
  });

  it('acousticBfsDistance measures walkable corner distance and blocks through solid walls', () => {
    const parsed = parseSectorGrid(SAMPLE);
    expect(acousticBfsDistance(parsed.tiles, [1, 1], [1, 3], 2)).toBe(2);
    expect(acousticBfsDistance(parsed.tiles, [1, 1], [3, 1], 1.5)).toBeNull();
    expect(hasCardinalLos(parsed.tiles, [1, 1], [1, 3])).toBe(true);
    expect(hasCardinalLos(parsed.tiles, [1, 1], [3, 3])).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /home/jis/Projects/games/echo-ping && npx vitest run src/engine/__tests__/grid.test.ts`
Expected: FAIL (`Cannot find module '../grid'`).

- [ ] **Step 3: Implement `src/engine/types.ts` and `src/engine/grid.ts`**

Implement grid parser (`#` wall, `.` stone, `m` moss, `g` glass, `S` spawn on stone, `E` exit on stone), BFS shortest path, `rememberedBfsNextStep` restricting traversal to tiles with `chalkMemory || revealAlpha > 0.05` (target tile allowed only if remembered), Euclidean/grid-step acoustic BFS distance, and cardinal/2D Bresenham wall-occlusion LOS checks.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /home/jis/Projects/games/echo-ping && npx vitest run src/engine/__tests__/grid.test.ts`
Expected: PASS (all 3 tests green).

---

### Task 3: Acoustic Propagation, Chalk Erasure & Chime Ricochet

**Files:**
- Create: `src/engine/acoustics.ts`
- Test: `src/engine/__tests__/acoustics.test.ts`

**Interfaces:**
- Consumes: `src/engine/types.ts`, `src/engine/grid.ts` (`inBounds`, `isWalkable`, `hasLineOfSight`, `acousticBfsDistance`)
- Produces:
  - `computeSonarReveal(state: GameState, origin: Coord, radius: number, loud: boolean): Coord[]` (sets `revealAlpha` and `chalkMemory = true` on walls, floors, and exit inside line-of-sound radius; bounced wall faces get dimmed `revealAlpha = 0.55` + `chalkMemory = true`)
  - `applyChalkErasure(state: GameState): number` (wipes `chalkMemory = false` on all tiles within Manhattan distance `<= 2` of any hunter; returns erased tile count)
  - `resolveChimeThrow(state: GameState, dir: Coord, distance: number): { landing: Coord; bounced: boolean; trail: Coord[] }` (travels `1..4` cardinal tiles; stops 1 tile before wall and sets `bounced: true` on impact)
  - `collectHeardHunters(state: GameState, origin: Coord, radius: number, kind: 'step' | 'ping' | 'chime'): number[]` (uses `acousticBfsDistance` for `'step'`, and LOS + `0.5×` single-wall attenuation for `'ping'`/`'chime'`)

- [ ] **Step 1: Write failing acoustics & chalk erasure tests in `src/engine/__tests__/acoustics.test.ts`**

Pin:
- Wall-occluded sonar illuminates floor/wall/exit in LOS and leaves tiles hidden behind walls dark (`chalkMemory === false`).
- `applyChalkErasure` clears `chalkMemory` on tiles (walls, moss, glass, exit) within Manhattan `<= 2` of a hunter while leaving distance `>= 3` intact.
- `resolveChimeThrow` traveling `4` tiles into a wall at step `3` bounces back `1` tile (`bounced: true`) to step `2`.
- `collectHeardHunters` blocks `'step'` around/through solid wall beyond `1.5` radius, while `'ping'`/`'chime'` halve remaining radius (`0.5×`) across 1 wall.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /home/jis/Projects/games/echo-ping && npx vitest run src/engine/__tests__/acoustics.test.ts`
Expected: FAIL (`Cannot find module '../acoustics'`).

- [ ] **Step 3: Implement `src/engine/acoustics.ts`**

Implement `computeSonarReveal`, `applyChalkErasure`, `resolveChimeThrow`, and `collectHeardHunters` matching exact spec rules.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /home/jis/Projects/games/echo-ping && npx vitest run src/engine/__tests__/acoustics.test.ts`
Expected: PASS.

---

### Task 4: Pure 1:1 Turn Engine, Hunter AI & Scoring

**Files:**
- Create: `src/engine/turn.ts`
- Test: `src/engine/__tests__/turn.test.ts`

**Interfaces:**
- Consumes: `src/engine/types.ts`, `src/engine/grid.ts`, `src/engine/acoustics.ts`
- Produces:
  - `createGameState(sector: SectorDef): GameState` (runs initial spawn sonar pulse `radius = 2.6` + bearing pulse toward `exit`)
  - `stepTurn(state: GameState, action: TurnAction): TurnResult` (`TurnAction`: `{ type: 'step'; dx: number; dy: number } | { type: 'ping' } | { type: 'wait' } | { type: 'chime'; dir: Coord; distance: number }`)
  - `scoreSector(steps: number, pings: number): number` (`steps + pings * 2`)
  - `evaluateStars(score: number, par3: number, par2: number): 1 | 2 | 3`

- [ ] **Step 1: Write failing turn & hunter AI tests in `src/engine/__tests__/turn.test.ts`**

Pin every rule from Spec §4 & Review Focus:
- **Wall-bump safety:** Stepping into a wall returns `outcome: 'bumped'`, reveals only that wall tile (`chalkMemory = true`), keeps `steps === 0` and hunter positions unchanged.
- **Turn precedence & head-on pass:** Stepping onto `exit` returns `outcome: 'won'` immediately before hunters move; stepping off a tile onto safety as a hunter steps onto the vacated tile does not catch; hunter stepping onto player's current tile catches (`outcome: 'lost'`).
- **Surface noise & Glass `2×` Ping:** Stepping on `moss` emits `0` noise; stepping on `stone` (`1.5`) alerts hunter at `1` tile; firing `ping` while standing on `glass` doubles ping radius (`13.0`).
- **Wait cost & Chime priority:** `wait` increments `steps` by `1` and advances hunters; `chime` overrides an investigating hunter's `playerStep` target (`noisePriority`) and pulls them to chime landing coordinates.
- **Hunter transitions:** `patrol` spots at `Manhattan === 1` or `<= 2` cardinal LOS; `investigate` decrements `alertTurns` (`8`) and returns to `patrol` at origin; `chase` triggers at `<= 3` unobstructed LOS when alerted.
- **Scoring:** `scoreSector(10, 2) === 14`, `evaluateStars(14, 15, 20) === 3`, `evaluateStars(18, 15, 20) === 2`, `evaluateStars(25, 15, 20) === 1`.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /home/jis/Projects/games/echo-ping && npx vitest run src/engine/__tests__/turn.test.ts`
Expected: FAIL (`Cannot find module '../turn'`).

- [ ] **Step 3: Implement `src/engine/turn.ts`**

Ensure immutable or cleanly cloned state transitions / deterministic updates with `TurnResult` returning visual event descriptors (`waves`, `chimeTrail`, `erasedCount`, `bumpedWall`, `outcome`) for the Canvas renderer without coupling engine to DOM.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /home/jis/Projects/games/echo-ping && npx vitest run src/engine/__tests__/turn.test.ts`
Expected: PASS.

---

### Task 5: 10 Handcrafted Campaign Sectors & Tutorial Sector

**Files:**
- Create: `src/engine/levels.ts`
- Test: `src/engine/__tests__/levels.test.ts`

**Interfaces:**
- Consumes: `src/engine/types.ts`, `src/engine/grid.ts` (`parseSectorGrid`, `bfsNextStep`, `isWalkable`), `src/engine/turn.ts`
- Produces:
  - `TUTORIAL_SECTOR: SectorDef`
  - `CAMPAIGN_SECTORS: SectorDef[]` (exactly `10` sectors: `01 · First Echo` through `10 · The Listening Heart`, each with `id`, `index`, `name`, `tag`, `hint`, `grid`, `hunters`, `chimes`, `par3`, `par2`)
  - `getCampaignSector(id: string): SectorDef | undefined`

- [ ] **Step 1: Write failing campaign validation tests in `src/engine/__tests__/levels.test.ts`**

Verify:
- `CAMPAIGN_SECTORS.length === 10` and `TUTORIAL_SECTOR` exists.
- Every sector's `Spawn` has a valid `bfsNextStep` path to `Exit` (using full BFS solvability check).
- All hunter `patrolPath` waypoints are walkable and mutually reachable via BFS.
- No hunter spawns within Manhattan distance `<= 3` of `Spawn`.
- `par3 < par2` and surface progression introduces `moss` by Sector 2, `glass` by Sector 3, and `chimes >= 1` from Sector 4 onward.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /home/jis/Projects/games/echo-ping && npx vitest run src/engine/__tests__/levels.test.ts`
Expected: FAIL (`Cannot find module '../levels'`).

- [ ] **Step 3: Author `TUTORIAL_SECTOR` and `CAMPAIGN_SECTORS` (`01`–`10`) in `src/engine/levels.ts`**

Craft tight `11×9` to `15×11` tactical labyrinths matching §6.1 curriculum (`First Echo`, `Soft Step`, `Thin Ice`, `Ricochet`, `Chalk Drift`, `Twin Sweep`, `Glass Gallery`, `Crossfire`, `Blind Vault`, `The Listening Heart`) with calibrated `par3` / `par2`.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /home/jis/Projects/games/echo-ping && npx vitest run src/engine/__tests__/levels.test.ts`
Expected: PASS.

---

### Task 6: Daily Seeded Procedural Generator

**Files:**
- Create: `src/engine/daily.ts`
- Test: `src/engine/__tests__/daily.test.ts`

**Interfaces:**
- Consumes: `src/engine/types.ts`, `src/engine/grid.ts`, `src/engine/turn.ts`
- Produces:
  - `getUtcDateKey(date?: Date): string` (`YYYY-MM-DD`)
  - `hashUtcDate(dateKey: string): number` (FNV-1a 32-bit)
  - `mulberry32(seed: number): () => number`
  - `generateDailySectors(dateKey: string): SectorDef[]` (returns `5` progressive sectors `11×9`..`15×11`, each guaranteed solvable with safe hunter spawns `Manhattan > 3` from `Spawn`)

- [ ] **Step 1: Write failing daily generator tests in `src/engine/__tests__/daily.test.ts`**

Pin:
- Determinism: `generateDailySectors('2026-12-22')` matches identical call deeply, differs from `'2026-12-23'`.
- Solvability & safety across 30 consecutive UTC date keys: every sector (`5` per day) has reachable `Exit`, valid walkable patrol loops, and no hunter within Manhattan `<= 3` of `Spawn`.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /home/jis/Projects/games/echo-ping && npx vitest run src/engine/__tests__/daily.test.ts`
Expected: FAIL (`Cannot find module '../daily'`).

- [ ] **Step 3: Implement `src/engine/daily.ts`**

Carve seeded corridor/room grids with guaranteed `Spawn → Exit` path + loops, sprinkle `moss` and `glass` patches, place `1–3` patrolling hunters on disjoint/non-trapping loops `> 3` Manhattan tiles from `Spawn`, compute reasonable `par3`/`par2` from shortest path length, and validate solvability with retry loop on seed step.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /home/jis/Projects/games/echo-ping && npx vitest run src/engine/__tests__/daily.test.ts`
Expected: PASS.

---

### Task 7: Storage, Theme System & Web Audio Synth

**Files:**
- Create: `src/state/storage.ts`
- Create: `src/state/theme.ts`
- Create: `src/audio/synth.ts`
- Test: `src/state/__tests__/storage.test.ts`

**Interfaces:**
- Produces in `src/state/storage.ts`:
  - `SettingsState` (`theme: 'dark' | 'light' | 'system'`, `soundEnabled: boolean`, `volume: number`, `haptics: boolean`, `motion: 'system' | 'full' | 'reduced'`, `highContrast: boolean`)
  - `SaveState` (`unlockedIndex: number`, `sectorStars: Record<string, 1 | 2 | 3>`, `sectorBestScore: Record<string, number>`, `tutorialCompleted: boolean`, `daily: { lastCompletedUtc: string | null; streak: number; bestScores: Record<string, number> }`)
  - `loadSettings()`, `saveSettings(s)`, `loadSaveData()`, `recordCampaignClear(sectorId, sectorIndex, score, stars)`, `recordDailyClear(utcDate, totalScore)`, `markTutorialCompleted()`, `resetSaveData()`
- Produces in `src/state/theme.ts`:
  - `PaletteColors` & `THEME_PALETTES` (`dark` / `light`), `resolveTheme(pref)`, `resolveReducedMotion(pref)`, `applyThemeToDom(settings)`, `lerpPalette(from, to, t)`
- Produces in `src/audio/synth.ts`:
  - `echoAudio`: `init()`, `unlock()`, `setConfig(enabled, volume)`, `playPing()`, `playStep(surface)`, `playWallBump()`, `playChimeThrow()`, `playChimeBounce()`, `playAlert()`, `playWin()`, `playCaught()`, `triggerHaptic(kind)`

- [ ] **Step 1: Write failing persistence & theme-lerp tests in `src/state/__tests__/storage.test.ts`**

Use an injected/mocked `Storage` adapter (or `MemoryStorage` fallback when `localStorage` absent in Node) to test:
- Default settings & corrupted JSON fallback.
- `recordCampaignClear` updates `unlockedIndex`, keeps highest stars & lowest best score.
- `recordDailyClear` increments `streak` on consecutive UTC dates, resets streak after a missed day, updates `bestScores[utcDate]` if lower, and never double-increments streak on same-day replay.
- `resetSaveData` resets campaign/daily/tutorial without wiping user settings.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /home/jis/Projects/games/echo-ping && npx vitest run src/state/__tests__/storage.test.ts`
Expected: FAIL (`Cannot find module '../storage'`).

- [ ] **Step 3: Implement `src/state/storage.ts`, `src/state/theme.ts`, and `src/audio/synth.ts`**

Implement defensive storage with `Storage` injection for tests, live system media-query listener (`matchMedia`) for `theme: 'system'` and `motion: 'system'`, RGB palette interpolation (`lerpPalette`), and zero-asset Web Audio oscillator + filtered noise synthesizer + safe `navigator.vibrate` wrapper.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /home/jis/Projects/games/echo-ping && npx vitest run src/state/__tests__/storage.test.ts`
Expected: PASS.

---

### Task 8: Canvas Renderers (`ambientCanvas.ts` & `gameCanvas.ts`)

**Files:**
- Create: `src/canvas/ambientCanvas.ts`
- Create: `src/canvas/gameCanvas.ts`

**Interfaces:**
- Consumes: `src/engine/types.ts`, `src/state/theme.ts` (`THEME_PALETTES`, `lerpPalette`, `PaletteColors`)
- Produces:
  - `createAmbientCanvas(canvas: HTMLCanvasElement, getMotionReduced: () => boolean): { setTheme(mode: 'dark' | 'light'): void; pulseAt(x: number, y: number): void; destroy(): void }`
  - `createGameCanvas(canvas: HTMLCanvasElement, opts: { onTileTap: (gx: number, gy: number) => void; getHighContrast: () => boolean; getMotionReduced: () => boolean }): { renderState(state: GameState, fx?: TurnResult): void; setTheme(mode: 'dark' | 'light'): void; setChimeMode(active: boolean, hoveredTile: Coord | null): void; setHighlightTiles(coords: Coord[]): void; destroy(): void }`

- [ ] **Step 1: Implement `src/canvas/ambientCanvas.ts`**

Render subtle organic cavern grid + periodic autonomous sonar rings + interactive pointer tap ripples for Home/Splash, pausing smoothly under `visibilitychange` and toning down under `getMotionReduced()`.

- [ ] **Step 2: Implement `src/canvas/gameCanvas.ts`**

Handle high-DPI `devicePixelRatio` sizing inside viewport bounds (`maxTile = 54px` on desktop, responsive fit on `360px` mobile), smooth `260ms` color interpolation (`lerpPalette`) on Dark ↔ Light toggle, wall flash → `18%` chalk memory fade, distinct surface textures (`moss` violet speckles, `glass` cyan diagonal sheen, `stone` subtle dot), hunter triangle + `!`/`?` + smooth `120ms` tile glide + crimson proximity pulse, Chime cardinal target lanes + bounce trail arc, and `touch-action: none` pointer-to-grid hit-testing.

- [ ] **Step 3: Typecheck canvas modules**

Run: `cd /home/jis/Projects/games/echo-ping && npx tsc --noEmit`
Expected: PASS (no errors in `src/canvas/*` when integrated with temporary/real imports, or verified at Task 13).

---

### Task 9: Router, Starting Splash & Transparent Page Skeleton

**Files:**
- Create: `src/ui/router.ts`
- Create: `src/ui/splash.ts`
- Create: `src/ui/animatedPill.ts`

**Interfaces:**
- Consumes: `src/state/theme.ts`, `src/audio/synth.ts`
- Produces:
  - `createRouter(container: HTMLElement, routes: Record<RouteName, () => Promise<ScreenModule>>): { navigate(route: RouteName, params?: unknown): Promise<void>; current(): RouteName }` (`RouteName = 'home' | 'sectors' | 'game'`)
  - `mountSplash(root: HTMLElement, onReady: () => Promise<void>): Promise<void>` (awaits `document.fonts.ready` + `echoAudio.init()` + Home preload, updates real progress bar, runs `300ms` min display then sonar pulse-out exit)
  - `createAnimatedCounter(el: HTMLElement): (value: number | string) => void` & `setStatusPill(el: HTMLElement, status: 'quiet' | 'investigating' | 'alerted')`

- [ ] **Step 1: Implement `src/ui/animatedPill.ts`**

Update counter badges with CSS pop/roll class retrigger (`font-variant-numeric: tabular-nums`) and smooth status pill morphing (`QUIET` / `INVESTIGATING` / `ALERTED`).

- [ ] **Step 2: Implement `src/ui/router.ts` with small transparent skeleton**

On `navigate(...)`, start an `80ms` timer; if dynamic `import()` (plus optional `?slow=1` `700ms` simulated delay for testing) hasn't resolved yet, reveal the centered compact translucent frosted-glass skeleton pill (`backdrop-filter: blur(12px)`, `LOADING…` + rotating sonar arc + shimmer bars) over the softly dimmed current view; cleanly crossfade (`220ms`) once mounted and call `destroy()` on previous screen.

- [ ] **Step 3: Implement `src/ui/splash.ts`**

Render themed starting loading screen with pulsing sonar emblem, `ECHO PING` wordmark, progress bar driven by font readiness + audio init + Home chunk load, then clean pulse-out dismissal.

---

### Task 10: Settings Modal

**Files:**
- Create: `src/ui/settingsModal.ts`

**Interfaces:**
- Consumes: `src/state/storage.ts`, `src/state/theme.ts`, `src/audio/synth.ts`
- Produces:
  - `openSettingsModal(ctx: { onSettingsChange: (s: SettingsState) => void; onReplayTutorial: () => void; onResetProgress: () => void }): { close(): void }`

- [ ] **Step 1: Implement `src/ui/settingsModal.ts`**

Build translucent glass modal (`role="dialog"`, `aria-modal="true"`, `Esc` & backdrop close, `:focus-visible` trap/restore):
- Segmented Theme pill (`Dark` / `Light` / `System`) with animated sliding thumb.
- Audio SFX toggle + Volume slider (`0–100%`) firing live test tick on release.
- Haptics toggle (mobile vibration).
- Motion segmented pill (`System` / `Full` / `Reduced`).
- High-Contrast Patterns toggle.
- `Replay Interactive Tutorial` button + two-tap `Reset Progress` (`Reset Progress` → `Tap again to confirm`) with zero native dialogs.

---

### Task 11: Home Page & Connected Sector Map Screens

**Files:**
- Create: `src/screens/home.ts`
- Create: `src/screens/sectorMap.ts`

**Interfaces:**
- Consumes: `src/canvas/ambientCanvas.ts`, `src/engine/levels.ts`, `src/engine/daily.ts`, `src/state/storage.ts`, `src/ui/router.ts`, `src/ui/settingsModal.ts`
- Produces:
  - `mountHomeScreen(container: HTMLElement, ctx: AppContext): ScreenHandle`
  - `mountSectorMapScreen(container: HTMLElement, ctx: AppContext): ScreenHandle`

- [ ] **Step 1: Implement `src/screens/home.ts`**

Full-bleed interactive `ambientCanvas` backdrop + centered glass menu stack:
- Quick top-right floating pills: Theme cycle (`Dark`/`Light`), Mute toggle, Settings (`⚙`).
- `ECHO PING` hero + `Turn-Based Sound Tactics` subtitle.
- Primary CTA pill: `CONTINUE · SECTOR XX` (or `START · SECTOR 01` on fresh save; highlights `TRY TUTORIAL` pill if `!save.tutorialCompleted`).
- `SECTORS` button (`X / 10 CLEARED` chip).
- `DAILY RUN` button (today's UTC date + streak count + today's best score if cleared).
- `INTERACTIVE TUTORIAL` button.

- [ ] **Step 2: Implement `src/screens/sectorMap.ts`**

Top glass bar (`◀ HOME`, `SECTORS`, `★ XX / 30`, `⚙`) + responsive node-linked progression graph across `CAMPAIGN_SECTORS`:
- Desktop (`>= 768px`): 2-row serpentine constellation connected by SVG `<path>` lines (solid glowing sonar for unlocked/cleared links, dashed muted for locked).
- Mobile (`< 768px`): compact zig-zag/vertical connected path.
- Each node card shows sector number, name, mechanic badge, stars (`0–3★`), best score, and lock state; clicking unlocked node routes to `game` with sector payload.

---

### Task 12: Full-Bleed Game Stage, Interactive Tutorial & App Entry

**Files:**
- Create: `src/screens/gameStage.ts`
- Create: `src/main.ts`
- Test: `src/engine/__tests__/tutorial.test.ts`

**Interfaces:**
- Consumes: `src/engine/turn.ts`, `src/engine/levels.ts`, `src/engine/daily.ts`, `src/canvas/gameCanvas.ts`, `src/audio/synth.ts`, `src/state/storage.ts`, `src/ui/animatedPill.ts`, `src/ui/settingsModal.ts`, `src/ui/router.ts`, `src/ui/splash.ts`
- Produces:
  - `mountGameStage(container: HTMLElement, ctx: AppContext, params: GameLaunchParams): ScreenHandle` (`mode: 'campaign' | 'daily' | 'tutorial'`)
  - Full app entry in `src/main.ts` wiring Splash → Router → `visibilitychange`/`blur` key clear + theme/motion sync.

- [ ] **Step 1: Write failing tutorial-progression & rewind guardrail tests in `src/engine/__tests__/tutorial.test.ts`**

Test a pure helper `advanceTutorialStep(stepIndex, action, result)` exported from `src/screens/tutorialLogic.ts` (or `src/engine/tutorial.ts`) verifying:
- Steps `1..5` (`step` → `ping` → `moss` → `chime` → `exit`) only advance when the required action/condition succeeds.
- Getting caught or running out of chimes in Steps `1..4` restores the pre-step snapshot with `chimes` replenished (zero soft-lock).

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /home/jis/Projects/games/echo-ping && npx vitest run src/engine/__tests__/tutorial.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/engine/tutorial.ts`, `src/screens/gameStage.ts`, and `src/main.ts`**

In `gameStage.ts`:
- Full-bleed `gameCanvas` + floating translucent top pills (`◀` back, Sector/Daily badge, animated `STEPS`/`PINGS`/`CHIMES` counters, morphing `QUIET`/`INVESTIGATING`/`ALERTED` pill, Legend `?` popover, quick Theme toggle, Settings `⚙`).
- Centered bottom floating Action Dock (`PING`, `CHIME ×N`, `WAIT`, `RESET`, all `>= 44×44px`, desktop keycap hints hidden on coarse pointers).
- Full keyboard parity (`WASD`/Arrows, `Space`/`P`, `F`, `.`, `R`, `Esc` canceling Chime or opening Settings; `e.preventDefault()` on `Space`/`Arrow*`, `e.repeat` ignored).
- Tutorial coach-mark pill (`TRAINING X/5`, `SKIP`, pulsing target ring, auto-rewind on mistake).
- End-of-sector glass overlay (1–3★ animated reveal, score vs par, `Next Sector` / `Next Daily` / `Retry (+5)` / `Sector Map`).

- [ ] **Step 4: Run full Vitest suite, TypeScript check, and Vite production build**

Run: `cd /home/jis/Projects/games/echo-ping && npm test && npx tsc --noEmit && npm run build`
Expected: All Vitest tests PASS, `tsc --noEmit` exits 0, `npm run build` outputs `dist/` cleanly with code-split chunks.

---

### Task 13: Real-Browser E2E & Cross-Device Parity Verification

**Files:**
- Verify live app in Chromium/Playwright or Chrome DevTools MCP across Desktop (`1280×800`) and Mobile (`360×640`) viewports.

- [ ] **Step 1: Boot preview/dev server and inspect Splash, Home, Sector Map, Game Stage, Tutorial, Daily Run, and Settings**

Run `npm run dev` (or `npm run preview`) and verify:
- Starting loading screen → Home transition works cleanly with loaded `Plus Jakarta Sans` + `Space Mono`.
- Navigating with `?slow=1` displays the small translucent frosted-glass loading skeleton pill cleanly without white flash.
- Switching `Dark` ↔ `Light` in Settings and HUD pill smoothly animates both DOM pills and Canvas palette.
- Tutorial Steps `1–5` complete cleanly; Sector `01` → `02` unlocks and persists across reload; Daily Run generates `5` sectors and handles retry penalty; keyboard-only (`WASD`, `Space`, `F`, `.`, `R`) and touch/pointer tap-to-move (`360×640`, zero horizontal overflow, `44×44px+` buttons) pass all checks in `../cross-device-game-analysis/parity-checklist.md`.

---

## Self-Review Check (Completed)

1. **Spec coverage:** Splash (Task 9), Transparent Skeleton (Task 9), Home + Sector Map (Task 11), Full-bleed Game Stage + Floating Pills + Action Dock (Task 12), Interactive Tutorial + Guardrails (Task 12), Settings Modal (Task 10), Dark/Light/System + Fonts + Animations (Tasks 1, 7, 8, 9), Campaign 10 Sectors (Task 5), Daily Seeded 5-Sector Run (Task 6), Turn Engine + Acoustics + Chalk Erasure + Chime (Tasks 2–4).
2. **Type & signature consistency:** Verified `SectorDef`, `GameState`, `TurnAction`, `TurnResult`, `SettingsState`, `SaveState`, `RouteName`, `echoAudio`, `createAmbientCanvas`, `createGameCanvas`, `openSettingsModal` match across producer/consumer `Interfaces` blocks.
3. **Review Focus coverage:** All 5 failure modes pinned with explicit test steps in Tasks 2, 3, 4, 5, 6, 7, and 12.
