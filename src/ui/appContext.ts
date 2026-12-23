import type { SaveState, SettingsState } from '../state/storage';
import type { RouteName } from './router';

export type GameLaunchParams =
  | { mode: 'campaign'; sectorId: string }
  | { mode: 'daily'; utcDate?: string; sectorIndex?: number }
  | { mode: 'endless'; runSeed?: number; floor?: number }
  | { mode: 'tutorial' };

export interface AppContext {
  getSettings(): SettingsState;
  updateSettings(patch: Partial<SettingsState>): SettingsState;
  getSave(): SaveState;
  refreshSave(): SaveState;
  navigate(route: RouteName, params?: unknown): Promise<void>;
  openSettings(): void;
  launchGame(params: GameLaunchParams): Promise<void>;
}
