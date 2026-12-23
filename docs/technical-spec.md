# Echo Ping — Technical Specification

## Demo Reference
- Throwaway prototype for feel reference: `../cross-device-game-analysis/demo/games/echo-ping.js`

## Recommended Stack
- **Build:** Vite + TypeScript + HTML5 2D Canvas (`requestAnimationFrame` solely for smooth sonar wave expansion & chalk fade; game logic is 100% turn-driven).
- **Testing:** Vitest for BFS pathfinding, acoustic propagation, and hunter AI state transitions.

## Core Data Model
```ts
type Surface = 'stone' | 'moss' | 'glass';

type Tile = {
  wall: boolean;
  surface: Surface;
  revealAlpha: number; // active flash 1.0 -> decays to chalkMemory
  chalkMemory: boolean;
};

type Hunter = {
  id: string;
  x: number;
  y: number;
  state: 'patrol' | 'investigate' | 'chase';
  patrolPath: [number, number][];
  patrolIdx: number;
  target: [number, number] | null;
  alertTurns: number;
};
```

## Key Algorithms
1. **Wall-Occluded Sonar Propagation:**
   - Visual ring expands smoothly across pixels, while grid raycasting / shadowcasting determines which walls block line-of-sound vs bounce a dimmed echo.
   - Glass tiles double the emitted ping radius.
2. **Chalk Memory & Hunter Erasure:**
   - Pinged wall tiles set `chalkMemory = true`.
   - Whenever a hunter enters Manhattan distance `<= 2` of a wall tile, set `chalkMemory = false` (forcing players to re-ping dangerous zones).
3. **Chime Ricochet:**
   - Throw Chime travels up to `4` tiles in cardinal direction; if it hits a wall, it bounces back 1 tile and triggers a loud decoy ping at landing coordinates (`noisePriority > playerStep`).
4. **Seeded Sector Generator + Solvability Gate:**
   - Generate sectors via seeded room/corridor carving + guaranteed BFS path from `Spawn` to `Exit` that does not intersect hunter spawn within 3 turns.
