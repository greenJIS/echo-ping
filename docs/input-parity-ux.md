# Echo Ping — Cross-Device Input Parity & UX

## Parity Principle
Replacing real-time drag with **discrete grid turns** removes the biggest mobile parity flaw while keeping sonar tension sharp.

## Input Contract

| Action | Touch / Pointer | Keyboard |
| --- | --- | --- |
| Step 1 tile (or path 1 step toward tapped tile) | Tap adjacent or distant tile | `WASD` / `Arrow` keys |
| Wide Sonar Ping | Tap **Ping** button or tap player dot | `Space` / `P` |
| Throw Chime decoy | Tap **Chime** toggle, then tap target tile (within range 4) | `F`, then `WASD`/Arrows or cursor + `Enter` |
| Wait 1 turn silently | Double-tap player? No — dedicated **Wait** button (`44px`) | `.` / `Shift+Space` |
| Reset sector | Tap **Reset** button | `R` |

## Mobile & Responsive UX Rules
- **No Virtual Joysticks:** Tapping any visible/remembered tile steps 1 tile along the shortest BFS route toward it; tapping adjacent moves directly.
- **Tap-Self Clarity:** Keep a dedicated `44×44px` **Ping** and **Chime** action bar below the canvas so touch users never misfire a step when trying to ping.
- **Readability in Darkness:**
  - Active ping: bright cyan walls (`100%` opacity).
  - Chalk memory: dim slate outline (`18%` opacity) until erased by hunter proximity.
  - Hunter nearby: directional crimson edge pulse + `!` alert indicator + crisp warning text in HUD.
- **Screen Sizes:** Canvas scales cleanly to `100%` width on `360px` phones (`touch-action: none`).

## Accessibility
- Visual alert banner + HUD badge (`Quiet` / `Alerted`) ensures audio is optional.
- High-contrast color tokens (`#38bdf8` sonar, `#10b981` exit, `#f43f5e` hunter, `#a78bfa` moss).

## Shared QA Gate
- Must pass all checks in [parity-checklist.md](../../cross-device-game-analysis/parity-checklist.md).
