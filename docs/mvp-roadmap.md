# Echo Ping — MVP Roadmap

## Milestones

### M0 — Prototype Reference (Done)
- Validated sonar ring wall reveal + hunter alert behavior in `../cross-device-game-analysis/demo/games/echo-ping.js`.

### M1 — Pure Turn-Based Core
- Lock hunter movement strictly to player turn ticks (remove timer-based hunter drift from throwaway demo).
- Implement `moss`, `stone`, and `glass` surface noise rules + Chime decoy throw & wall bounce.
- Implement chalk-memory wall persistence and hunter proximity erasure.

### M2 — Visual Polish & Cross-Device Controls
- High-DPI Canvas wave animation + distinct acoustic surface patterns (moss speckles, glass sheen).
- Clean `44px+` touch action dock (**Ping**, **Chime**, **Wait**, **Reset**) + keyboard bindings.
- Web Audio spatialized click/sonar/chime/alert synth cues with mute toggle.

### M3 — Sector Campaign & Seeded Daily Run
- 8–10 handcrafted stealth puzzle sectors introducing moss, glass, and dual-hunter routes.
- Daily seeded 5-sector stealth run (score = fewest total pings + steps).

## Definition of Done (MVP)
- Zero real-time reflex dependency: player can pause mid-sector indefinitely without dying.
- Automated Vitest check confirms every sector's exit is reachable and hunter AI never soft-locks.
