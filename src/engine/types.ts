export type Surface = 'stone' | 'moss' | 'glass';

export type Coord = [number, number];

export interface Tile {
  x: number;
  y: number;
  wall: boolean;
  surface: Surface;
  exit: boolean;
  revealAlpha: number;
  chalkMemory: boolean;
}

export type HunterState = 'patrol' | 'investigate' | 'chase';

export interface Hunter {
  id: number;
  pos: Coord;
  prevPos: Coord;
  state: HunterState;
  patrolPath: Coord[];
  patrolIndex: number;
  target: Coord | null;
  alertTurns: number;
  lastSoundPriority: number;
  revealAlpha: number;
}

export type PingKind = 'spawn' | 'ping' | 'chime' | 'step' | 'hunter' | 'exit-bearing';

export interface PingWave {
  origin: Coord;
  radius: number;
  maxRadius: number;
  kind: PingKind;
  progress: number;
  loud: boolean;
}

export interface HunterSpawnDef {
  patrolPath: Coord[];
}

export type SectorBadge = string;

export interface SectorDef {
  id: string;
  index: number;
  name: string;
  badge: SectorBadge;
  grid: string[];
  hunters: HunterSpawnDef[];
  chimes: number;
  par3: number;
  par2: number;
}

export type GameStatus = 'playing' | 'won' | 'lost';

export type AlertStatus = 'quiet' | 'investigating' | 'alerted';

export interface GameState {
  sectorId: string;
  width: number;
  height: number;
  tiles: Tile[][];
  player: Coord;
  prevPlayer: Coord;
  spawn: Coord;
  exit: Coord;
  hunters: Hunter[];
  chimes: number;
  steps: number;
  pings: number;
  turn: number;
  status: GameStatus;
  alertStatus: AlertStatus;
  waves: PingWave[];
  lastChimeLanding: Coord | null;
  lastNoiseOrigin: Coord | null;
}

export type TurnAction =
  | { type: 'step'; dir: Coord }
  | { type: 'ping' }
  | { type: 'chime'; dir: Coord; distance: number }
  | { type: 'wait' };

export interface ChimeThrowResult {
  landing: Coord;
  bounced: boolean;
  trail: Coord[];
}

export interface TurnResult {
  state: GameState;
  consumedTurn: boolean;
  bumpedWall: boolean;
  bumpedCoord: Coord | null;
  steppedSurface: Surface | null;
  emittedNoiseRadius: number;
  chimeResult: ChimeThrowResult | null;
  heardHunters: number[];
  erasedTiles: number;
  outcome: GameStatus;
}
