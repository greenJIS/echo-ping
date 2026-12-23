# Echo Ping — Complete Game Design Specification

**Date:** 2026-12-22
**Status:** Draft (Pending User Approval)
**Location:** `/home/jis/Projects/games/echo-ping`

---

## 1. Intent & Why

Echo Ping is a **turn-based tactical sonar stealth game** built around a single rule: *sound reveals safety and alerts hunters on the exact same tick*. Unlike real-time stealth games that suffer from awkward touch drag on phones, Echo Ping pairs 1:1 deterministic turn pacing with a full-bleed, floating-HUD mobile-game architecture that adapts cleanly to desktop viewports so future mobile packaging (PWA / Capacitor) requires minimal layout overhead.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- Complete end-to-end game loop: **Starting Loading Screen → Home → Connected Sector Map → Full-Bleed Game Stage (Campaign, Daily Run, Interactive Tutorial)** + **Settings Modal**.
- **Desktop Layout, Mobile-Game Feel:** Full-bleed dark/stone cavern viewport with floating translucent glass HUD pills and a shared bottom Action Dock (`44×44px+` touch targets, `touch-action: none`, `100dvh` zero-scroll fit) across mobile and desktop, plus full keyboard parity (`WASD`/Arrows, `Space`/`P`, `F`, `.`, `R`, `Esc`).
- **Dual Visual Modes (`Bio-Acoustic Cavern & Stone`):** Deep bioluminescent cavern Dark Mode and calm Foggy Stone Light Mode, plus System auto-sync, with smooth interpolated transitions.
- **Custom Typography:** `Plus Jakarta Sans` (UI/display) + `Space Mono` (tabular telemetry, sector codes, badges).
- **Slow-Device & Slow-Network Polish:** Route-level code splitting with a **small translucent frosted-glass loading skeleton** over the dimmed active view so navigation never flashes white or feels frozen.
- **Rich Micro-Animations:** Animated pill state/counter shifts, theme crossfades, modal springs, sonar rings, chalk memory decay, and chime ricochets—all honoring Reduced Motion.
- **Automated Verification:** Vitest suite validating level solvability, acoustic rules, chalk erasure, hunter state transitions, and seeded Daily Run generation.

### Non-Goals
- No real-time continuous movement, analog virtual joysticks, or reflex-timed hazards.
- No combat weapons or inventory bloat; stealth evasion and acoustic lures only.
- No backend server, user accounts, or cloud sync; all campaign stars, daily streaks, and settings persist in `localStorage`.

### Anti-Goals
- Never render a narrow mobile phone frame centered on desktop; desktop expands the full-bleed stage and floats HUD pills comfortably near viewport edges.
- Never allow hover-only gameplay mechanics (every hover preview on desktop has an explicit touch equivalent).
- Never block player input on decorative animations or lock turn pacing to frame rate.

---

## 3. Technical Stack & Constraints

- **Build & Runtime:** Vite + TypeScript + HTML5 2D Canvas + CSS Custom Properties (`--bg`, `--surface-glass`, `--sonar`, `--moss`, `--glass`, `--hunter`, `--exit`, `--text`).
- **UI Architecture Call (Builder Decision):** Zero-framework modular TypeScript DOM views + CSS modules/tokens rather than a heavy UI runtime, keeping initial bundle size minimal for slower devices and networks while cleanly separating engine (`src/engine/`), audio (`src/audio/`), state/storage (`src/state/`), and lazy-loaded UI screens (`src/screens/`).
- **Testing:** Vitest (`src/engine/__tests__/`) for deterministic pure-TS game logic, BFS pathfinding, acoustic propagation, hunter AI, campaign solvability, and daily generator checks.
- **Accessibility & Parity Gate:** Must satisfy all applicable items in `../cross-device-game-analysis/parity-checklist.md`:
  - `44×44px` minimum touch targets, `touch-action: none` on active playfield.
  - `100%` keyboard playable (`e.preventDefault()` on `Space` and `Arrow*`, `:focus-visible` rings, `e.repeat` ignored on single-turn keys). *Intentional deviation:* Undo (`Z`) is excluded in favor of Reset-only (`R`) to preserve stealth tension.
  - Colorblind redundancy: every surface and entity pairs color with distinct pattern, shape, or glyph (`moss` speckles, `glass` diagonal sheen, `stone` subtle grid, `hunter` triangle + `!`/`?`, `exit` ring + `E`).
  - `100dvh`, `viewport-fit=cover`, `env(safe-area-inset-*)` padding.

---

## 4. Core Gameplay Mechanics (Pure Turn-Driven)

### 4.1 1:1 Turn Pacing & Precedence
- Every valid player action (**Step**, **Ping**, **Throw Chime**, **Wait**) executes **1 deterministic game tick** in exact precedence:
  1. Resolve player action:
     - **Step onto Exit:** Immediate **Win** (hunters do not move after player reaches Exit).
     - **Step onto Hunter:** Immediate **Loss** (caught).
     - **Wall Bump:** Safe/free bounce — does **not** spend a turn, does **not** advance hunters, and emits `0` hunter alert noise (reveals only the bumped wall tile into `chalkMemory`).
     - **Wait (`.`):** Stays on tile and increments `steps` by `1` (so stalling is never free against par scoring).
     - **Ping / Throw Chime:** Resolves acoustic event (`pings` incremented for Ping; `chimes` decremented for Chime).
  2. Emit acoustic events & update wall/floor/exit/hunter reveal states & `chalkMemory`.
  3. Advance each hunter `1` tile (`patrol` → `investigate` → `chase`); if a hunter steps onto the player's current tile, **Loss** (note: head-on pass where player vacated a tile and hunter steps onto the vacated tile does not catch).
- **Touch Tap-to-Move in Darkness:** Tapping an adjacent tile steps directly (or safe-bounces if wall). Tapping a distant tile pathfinds via BFS strictly across **currently revealed or `chalkMemory` walkable tiles** (never leaks unrevealed maze geometry); if no remembered route exists, falls back to 1-step cardinal direction toward tap.
- Visual animations (`requestAnimationFrame`) run independently for sonar expansion, chalk fade, hunter glide interpolation, and HUD pill animations; if a player inputs the next turn mid-animation, state snaps cleanly and queues/runs the next visual pulse without blocking.

### 4.2 Acoustic Floor Surfaces & Propagation
| Surface | Visual Pattern + Glyph | Step Noise Radius | Emitted Ping Multiplier |
| --- | --- | --- | --- |
| **Stone** (`.`) | Faint dot/slate tile | `1.5` tiles (alerts hunter within unobstructed acoustic path) | `1.0×` |
| **Moss** (`m`) | Organic violet speckles + soft edge | `0` tiles (silent) | `1.0×` |
| **Glass** (`g`) | Crisp cyan/blue diagonal sheen | `3.0` tiles (`2×`) | `2.0×` wide ping radius |

- **Acoustic Distance & Wall Attenuation:**
  - **Footsteps (`stone` `1.5`, `glass` `3.0`):** Measured by **unobstructed acoustic BFS path distance** around walls (Euclidean `<= radius` if direct unobstructed LOS, otherwise shortest walkable path around corners `<= radius`); solid walls block footsteps cleanly.
  - **Loud Sonar `Ping` (`6.5` open, `13.0` on Glass) & `Chime` (`7.5`):** Direct unobstructed line-of-sound carries full radius; passing through solid walls halves remaining effective radius (`0.5×` muffled penetration behind 1 wall, blocked beyond).

### 4.3 Wall-Occluded Sonar, Floor Memory & Chalk Erasure
- **Spawn Pulse & Darkness:** All walls, `moss`/`glass` floor surfaces, and `Exit` start in darkness. Sector start emits a soft spawn sonar pulse around the player plus a brief faint directional bearing pulse toward `Exit`.
- **Sonar Ping (`Ping` / `Space` / `P`):** Expands a bright wave (`baseRadius = 6.5` tiles, doubled on `glass`). Grid raycasting/shadowcasting blocks line-of-sound behind solid walls while bouncing a dimmed secondary flash on wall faces.
- **Chalk Memory (Walls, Surfaces & Exit):** Any tile (`wall`, `moss`, `glass`, `stone`, or `Exit`) hit by a sonar pulse (or wall-bump) sets `chalkMemory = true`, persisting at `18%` outline/pattern opacity after the bright flash decays.
- **Hunter Erasure:** Whenever any hunter enters Manhattan distance `<= 2` of a tile, that tile's `chalkMemory` is set to `false` (visually wiping walls and surface memory in that zone, forcing players to re-ping dangerous corridors).

### 4.4 Chime Decoy (`Chime` / `F`)
- Limited charges per sector (`1–3` depending on sector design).
- **Input Parity:**
  - Touch/Mouse: Tap **Chime** pill in bottom dock → valid cardinal lanes highlight up to `4` tiles → tap any cardinal tile at distance `1..4` to throw to that tile; tap **Chime** again (or `Esc`) to cancel without spending a turn.
  - Keyboard: Press `F` to enter Chime targeting, then press `WASD`/Arrows to aim along cardinal lane (tapping direction throws, or move aim `1..4` + `Enter`); `Esc` cancels.
- **Physics & Acoustic Priority:** Travels along the chosen cardinal lane up to the selected distance (`1..4` tiles); if a wall blocks the path earlier, it bounces back `1` tile before the wall and lands there, emitting a loud decoy ring (`radius = 7.5` tiles) with `noisePriority > playerStep` that pulls investigating hunters to the landing coordinates.

### 4.5 Hunter AI & Threat Signals
- **States:**
  - `patrol`: Moves `1` tile/turn along predefined loop `patrolPath` via deterministic BFS. Spots player only when adjacent (`Manhattan === 1`) or within `<= 2` tiles in unobstructed 4-way cardinal LOS.
  - `investigate`: Triggered when hunter hears any loud noise within acoustic range (Stone step `<= 1.5`, Glass step `<= 3.0`, loud Sonar Ping, or Chime). Moves `1` tile/turn toward `target = noiseOrigin` (`alertTurns = 8`). Chime overrides `playerStep`/`ping` targets when active. Upon reaching `noiseOrigin` without spotting the player, resumes `patrol`.
  - `chase`: Triggered when an alerted hunter sees player within unobstructed 4-way/LOS range `<= 3` (or adjacent); pursues player `1` tile/turn while visible, then falls back to `investigate` at last seen tile.
- **Visual Cues (Audio-Optional):**
  - Within `3.6` tiles: crimson footstep pulse emits from hunter tile each turn.
  - Alerted/Investigating: `?` (investigate) or `!` (chase) glyph above hunter + HUD status pill shifts to `INVESTIGATING` / `ALERTED` with pulsing amber/crimson accent.

---

## 5. Screen Flows, Layouts & Components

### 5.1 Screen Map
```
[Starting Splash] ──(fonts + audio + chunk ready)──▶ [Home Title Screen]
                                                        ├── Continue / Play ──▶ [Game Stage]
                                                        ├── Sectors ──────────▶ [Connected Sector Map] ──▶ [Game Stage]
                                                        ├── Daily Run ────────▶ [Game Stage (Daily 1..5)]
                                                        ├── Tutorial ─────────▶ [Game Stage (Tutorial Mode)]
                                                        └── Settings ─────────▶ [Settings Modal] (also openable from Map & Game)
```

### 5.2 Starting Loading Screen (Splash)
- Full-viewport dark/stone backdrop matching saved/system theme (`index.html` pre-paint inline theme script prevents flash of wrong theme).
- Centered pulsing multi-ring sonar emblem + `ECHO PING` wordmark + thin animated progress bar + status readout (`CALIBRATING SONAR…`).
- **Real Readiness Gate:** Awaits `document.fonts.ready` (`Plus Jakarta Sans` + `Space Mono`), initializes lightweight Web Audio synth module (unlocked lazily on first gesture), and preloads `Home` route chunk. Minimum display `300ms` (skipped/shortened under Reduced Motion), then expands an outward sonar ring transition into Home.

### 5.3 Small Transparent Page-Transition Skeleton
- Route views (`Home`, `SectorMap`, `GameStage`, `SettingsModal`) are code-split via dynamic `import()`.
- **Behavior for Slow Devices/Networks:**
  - When navigating between screens, if the target chunk or procedural sector generation takes longer than `80ms`, a **compact translucent frosted-glass skeleton pill** (`backdrop-filter: blur(12px)`, `rgba(8, 18, 15, 0.62)` in dark / `rgba(255, 255, 255, 0.72)` in light) floats centered over the softly dimmed previous screen (`pointer-events: none` / input-locked during transition).
  - Contains a subtle rotating sonar arc + shimmer bars + `LOADING SECTOR…` label—never a full-screen opaque spinner or jarring white flash.
  - Exposes an optional debug delay flag (e.g., `?slow=1`) in dev builds to verify skeleton visibility.

### 5.4 Home Page (Clean Title Screen)
- **Backdrop:** Full-bleed interactive ambient sonar canvas (soft autonomous ripples + pointer/tap emits decorative ripples).
- **Centerpiece:** `ECHO PING` title, concise tagline (`Turn-Based Sound Tactics`), and stacked translucent pill menu:
  - Primary CTA: `CONTINUE · SECTOR XX` (or `START · SECTOR 01` on first visit; highlights `TRY TUTORIAL` badge if tutorial unseen).
  - `SECTORS` (`X / 10 CLEARED` counter chip).
  - `DAILY RUN` (UTC date pill + streak / today's best score if completed).
  - `INTERACTIVE TUTORIAL`
  - Top-right quick pills: Theme toggle (`Dark / Light`), Audio mute toggle, `Settings (⚙)`.
- **Responsive Adaptation:** On desktop (`>= 768px`), generous spacing and crisp centered menu cluster (`max-width: 420px`) floating over wide full-bleed ambient cavern; on mobile (`< 768px`), compact safe-area spacing fitting `360×640` with zero scroll.

### 5.5 Connected Sector Map Page
- Header pill: `◀ HOME`, `SECTORS` title, total stars (`★ XX / 30`), `⚙`.
- **Node-Linked Progression Graph:**
  - **10 handcrafted sectors** rendered as connected sonar nodes with SVG path links (solid glowing teal between unlocked/cleared nodes, dashed muted path to locked nodes).
  - Desktop renders a sleek horizontal/serpentine 2-row constellation path filling wide screen gracefully; mobile adapts to a vertical/zig-zag connected path inside `100dvh` / smooth vertical scroll.
  - Each node displays: Sector number (`01`–`10`), short title & mechanic badge (`STONE`, `MOSS`, `GLASS`, `CHIME`, `HUNTERS`), `0–3★` icons, and best score (`Steps + Pings×2`).
  - Clicking/tapping an unlocked node opens a quick Sector Preview / Play launch (or enters directly with transparent skeleton transition).

### 5.6 Full-Bleed Game Screen (Floating Glass Pills)
- **Full-Bleed Stage:** Canvas fills available viewport (`100dvw × 100dvh`) centered with crisp padding around safe areas (`env(safe-area-inset-*)`) and `max-tile-size` cap on large desktop monitors so grid proportions never bloat past comfortable eye-scan width.
- **Top Floating Pills:**
  - **Top-Left Cluster:** Back/Map icon pill + Sector Name/Badge (`S03 · GLASS` or `DAILY 2/5`) + animated telemetry counters (`STEPS`, `PINGS`).
  - **Top-Right Cluster:** Acoustic Status Pill (`QUIET` / `INVESTIGATING` / `ALERTED`), Help/Legend (`?`), Quick Theme (`☀/🌙`), Settings (`⚙`).
- **Bottom Floating Action Dock:**
  - Centered translucent glass pill bar holding `PING` (`Space`), `CHIME ×N` (`F`), `WAIT` (`.`), `RESET` (`R`).
  - Desktop appends subtle keycap micro-labels (`SPACE`, `F`, `.`, `R`); touch devices hide keycap clutter while keeping `44×44px+` tap zones and active Chime highlight rings.
  - Optional collapsible acoustic legend popover from `?` button (never permanently steals board space).
- **End-of-Sector Glass Sheet:**
  - Victory: Animated `1–3★` reveal, score breakdown (`Steps + Pings×2` vs 3★/2★ Par), `Next Sector` / `Next Daily` / `Replay` / `Map`.
  - Caught: Crisp pulse flash + `Retry Sector` (`R` or tap) / `Map`.

### 5.7 Interactive Tutorial (Playable Sector 0)
- Launches inside the real Game Stage with a compact floating coach-mark pill at top (`TRAINING 1/5`–`5/5`, instruction text, `SKIP` button).
- **5 Guided Steps (Action-Gated + Auto-Rewind Guardrails):**
  1. **Move (`Step`):** Tap adjacent tile or press `WASD`/Arrow to step on Stone (notice soft ripple).
  2. **Sonar (`Ping`):** Tap **PING** (or press `Space`) to illuminate hidden walls, surfaces, and chalk memory.
  3. **Silent Surface (`Moss`):** Step across violet **Moss** tiles silently while a nearby hunter patrols.
  4. **Acoustic Lure (`Chime`):** Tap **CHIME** (or `F`), aim at corridor wall to bounce chime and pull hunter off the exit lane.
  5. **Escape (`Exit`):** Step onto glowing emerald **Exit (`E`)** to complete training and mark `tutorialCompleted = true`.
- Highlight ring pulses around the currently required action pill/tile; unrelated actions are gently dimmed with a brief tooltip if tapped out of turn. If the player misthrows a Chime or gets spotted during Steps `1–4`, the tutorial safely rewinds that single step with unlimited Chime retries so training can never soft-lock.

### 5.8 Settings Modal
- Accessible from Home, Sector Map, and Game HUD (`Esc` or backdrop click closes).
- **Settings Persisted in `localStorage` (`echo-ping:settings:v1`):**
  - **Theme:** `Dark` / `Light` / `System` (segmented animated pill).
  - **Audio SFX:** Toggle On/Off + Volume slider (`0–100%`) using Web Audio procedural synth (sonar ping, stone click, moss brush, glass chime, wall bounce, hunter alert, win chord).
  - **Haptics (Mobile):** Toggle On/Off (`navigator.vibrate` micro-pulses on ping/alert/caught when supported).
  - **Motion:** `System` / `Full` / `Reduced`.
  - **High-Contrast Patterns:** Toggle On/Off (boosts chalk outline opacity, surface pattern contrast, and entity icon strokes).
  - **Actions:** `Replay Interactive Tutorial`, `Reset Progress` (in-modal two-tap confirm button — no native browser `confirm()`).

---

## 6. Level Mechanism, Scoring & Daily Seeded Run

### 6.1 Campaign Progression (10 Handcrafted Sectors)
- **Unlock Rule:** Sector `01` starts unlocked; completing Sector `N` unlocks `N + 1`.
- **Scoring & 3-Star Par:**
  - `score = steps + pings * 2` (lower is better; throwing Chime costs `1` turn/action without ping penalty).
  - Each sector defines `par3` (3★ Ghost) and `par2` (2★ Clean); any escape earns at least `1★`.
- **10-Sector Curriculum:**
  1. `01 · First Echo` — Stone corridor + basic Sonar Ping + single slow patrol.
  2. `02 · Soft Step` — Introduces silent Moss bypasses.
  3. `03 · Thin Ice` — Introduces Glass amplification hazards (`2×` noise).
  4. `04 · Ricochet` — Introduces Chime wall bounce to clear chokepoints.
  5. `05 · Chalk Drift` — Hunter erases chalk memory across central hall.
  6. `06 · Twin Sweep` — Two hunters with staggered patrol loops.
  7. `07 · Glass Gallery` — Risk/reward glass shortcuts vs long moss detours.
  8. `08 · Crossfire` — Dual chimes required to split two overlapping hunters.
  9. `09 · Blind Vault` — Large `15×11` sector where chalk erasure forces careful re-pinging.
  10. `10 · The Listening Heart` — Final multi-surface gauntlet combining moss, glass, 3 hunters, and tight par.

### 6.2 Daily Seeded Run
- Seeded deterministically from UTC date string (`YYYY-MM-DD` → FNV-1a hash → Mulberry32 PRNG).
- Generates **5 progressive sectors** (`11×9` up to `15×11`) passing automated solvability gate:
  - BFS path exists from `Spawn` to `Exit`.
  - No hunter spawns within Manhattan distance `<= 3` of `Spawn`.
  - Minimum 1 viable stealth/lure path exists.
- **Retry, Replay & Streak Rules:**
  - If caught on Daily sector `k/5`, the player may **Retry** that sector (current sector resets while keeping prior sector scores + adding a `+5` penalty to the cumulative run score per retry).
  - Clearing all `5` sectors completes today's Daily Run, increments consecutive UTC day streak (once per UTC date), and records best daily score (`Steps + Pings×2 + Retry Penalties`).
  - Today's completed Daily Run can be replayed cleanly to try for a lower best score without double-counting streak.
- **Storage:** `echo-ping:save:v1` in `localStorage`.

---

## 7. Visual System & Animation Polish

### 7.1 Dual Color Palette (`Bio-Acoustic Cavern & Stone`)
| Token | Dark (`Bio-Acoustic Cavern`) | Light (`Foggy Stone`) |
| --- | --- | --- |
| Background | `#060c0a` | `#edf2ef` |
| Glass Pill Surface | `rgba(10, 22, 18, 0.72)` | `rgba(255, 255, 255, 0.78)` |
| Glass Border | `rgba(45, 212, 191, 0.24)` | `rgba(13, 148, 136, 0.22)` |
| Primary Text / Muted | `#f8fafc` / `#94a3b8` | `#0f172a` / `#475569` |
| Sonar / Player | `#2dd4bf` (mint) | `#0d9488` (deep teal) |
| Moss Surface | `#a78bfa` (violet) | `#6d28d9` (plum) |
| Glass Surface | `#38bdf8` (ice cyan) | `#0284c7` (cobalt cyan) |
| Hunter / Alert | `#f43f5e` (crimson) | `#e11d48` (rose) |
| Exit Beacon | `#10b981` (emerald) | `#059669` (forest emerald) |
| Chime Decoy | `#fbbf24` (amber) | `#d97706` (ochre) |

### 7.2 Typography
- **Display & UI:** `'Plus Jakarta Sans', system-ui, sans-serif` (weights 500, 600, 700).
- **Telemetry, Badges & Keys:** `'Space Mono', ui-monospace, monospace` (weights 400, 700) with `font-variant-numeric: tabular-nums` so animated counters never jitter pill widths.

### 7.3 Required Animation Choreography
1. **Pill State & Counter Animations:**
   - Status pill (`QUIET` → `INVESTIGATING` → `ALERTED`) smoothly animates background tint, border glow, icon morph/pulse, and width resize.
   - Segmented Theme / Motion pills in Settings use a sliding active indicator thumb (`transform` spring `220ms cubic-bezier(0.22, 1, 0.36, 1)`).
   - Action Dock pills scale down smoothly on press (`scale(0.95)`), pulse an active halo when `CHIME` targeting is armed, and animate numeric badges (`STEPS`, `PINGS`, `CHIMES`) with subtle vertical roll/pop.
2. **Theme Change Interpolation:**
   - CSS variables crossfade smoothly (`260ms ease`) across backgrounds, borders, glass pills, and text.
   - Canvas renderer smoothly lerps active palette colors over `260ms` when switching Dark ↔ Light so the grid and chalk outlines transition synchronously with the UI.
3. **Screen & Overlay Transitions:**
   - Splash exit expands a sonar ring out into Home.
   - Route changes (`Home ↔ Sector Map ↔ Game`) slide/fade cleanly (`220ms`), showing the translucent skeleton pill if chunk loading exceeds `80ms`.
   - Modals (`Settings`, `Legend`, `Victory/Caught`) enter with subtle backdrop blur + `scale(0.96 → 1)` spring.
4. **Canvas Gameplay Animations:**
   - Smooth expanding sonar rings with radial alpha falloff, wall flash → chalk decay, hunter tile-to-tile ease (`120ms`), chime projectile arc/bounce + ripple burst, and subtle camera micro-impulse on wall bump or hunter capture.
5. **Reduced Motion Compliance:**
   - When `prefers-reduced-motion: reduce` or Settings `Motion = Reduced`, disable camera shake, scale springs, and decorative background waves; keep short opacity crossfades (`120ms`) and crisp static/minimal sonar ring indicators.

---

## 8. Left to the Builder (Implementation Planning Scope)

- Exact tile/level layouts for Sectors `01–10` (must pass automated Vitest solvability + par calibration).
- Exact Web Audio synthesis parameters (frequencies, envelopes, noise filters) and font loading setup (`@fontsource` vs local/Google Fonts fallback).
- Exact CSS/Canvas helper structure and Vitest test file breakdown.
