import { echoAudio } from '../audio/synth';
import { createGameCanvas, type BoardBounds } from '../canvas/gameCanvas';
import { generateDailySectors, getUtcDateKey } from '../engine/daily';
import { createEndlessRunSeed, generateEndlessSector } from '../engine/endless';
import { rememberedBfsNextStep } from '../engine/grid';
import {
  SECTORS_PER_CHAPTER,
  TUTORIAL_SECTOR,
  getCampaignSector,
  getCampaignSectorByIndex,
  getChapterForSector,
} from '../engine/levels';
import {
  advanceTutorialStep,
  cloneTutorialSnapshot,
  createTutorialProgress,
  getTutorialHighlightTiles,
  getTutorialStep,
  TUTORIAL_STEPS,
} from '../engine/tutorial';
import { createGameState, evaluateStars, scoreSector, stepTurn } from '../engine/turn';
import type { Coord, GameState, SectorDef, TurnAction, TurnResult } from '../engine/types';
import {
  markTutorialCompleted,
  recordCampaignClear,
  recordDailyClear,
  recordEndlessFloorClear,
} from '../state/storage';
import { applyThemeToDom, resolveReducedMotion, resolveTheme, type ResolvedTheme } from '../state/theme';
import { createAnimatedCounter, setStatusPill } from '../ui/animatedPill';
import type { AppContext, GameLaunchParams } from '../ui/appContext';
import type { ScreenHandle } from '../ui/router';

const STYLE_ELEMENT_ID = 'echo-ping-game-stage-styles';
const SVG_NS = 'http://www.w3.org/2000/svg';
const DAILY_RETRY_PENALTY = 5;
const FEEDBACK_TIMEOUT_MS = 3800;

const BACK_PATHS = ['m15 18-6-6 6-6'];
const SUN_PATHS = [
  'M12 3v2',
  'M12 19v2',
  'm4.93 4.93 1.41 1.41',
  'm17.66 17.66 1.41 1.41',
  'M3 12h2',
  'M19 12h2',
  'm4.93 19.07 1.41-1.41',
  'm17.66 6.34 1.41-1.41',
  'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z',
];
const MOON_PATHS = ['M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z'];
const GEAR_PATHS = [
  'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z',
];

function ensureStyles(): void {
  if (typeof document === 'undefined' || !document.head) return;
  if (document.getElementById(STYLE_ELEMENT_ID)) return;

  const style = document.createElement('style');
  style.id = STYLE_ELEMENT_ID;
  style.textContent = `
.ep-stage {
  --ep-bg-cx: 50%;
  --ep-bg-cy: 48%;
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background-color: #050a08;
  background-image:
    repeating-radial-gradient(
      circle at var(--ep-bg-cx) var(--ep-bg-cy),
      transparent 0 26px,
      rgba(45, 212, 191, 0.075) 26px 27px
    ),
    radial-gradient(
      circle at 15% 85%,
      rgba(167, 139, 250, 0.10),
      transparent 55%
    );
  color: var(--text);
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  transition:
    background-color var(--duration-theme) var(--ease-theme),
    color var(--duration-theme) var(--ease-theme);
}

:root[data-theme='light'] .ep-stage {
  background-color: #e8efeb;
  background-image:
    repeating-radial-gradient(
      circle at var(--ep-bg-cx) var(--ep-bg-cy),
      transparent 0 26px,
      rgba(13, 148, 136, 0.075) 26px 27px
    ),
    radial-gradient(
      circle at 15% 85%,
      rgba(109, 40, 217, 0.07),
      transparent 55%
    );
}

.ep-board-backdrop {
  position: absolute;
  z-index: 0;
  pointer-events: none;
  background: rgba(7, 16, 13, 0.20);
  backdrop-filter: blur(2px);
  -webkit-backdrop-filter: blur(2px);
  box-shadow:
    0 20px 40px rgba(0, 0, 0, 0.68),
    0 0 0 5px rgba(45, 212, 191, 0.08);
  transition:
    background-color var(--duration-theme) var(--ease-theme),
    box-shadow var(--duration-theme) var(--ease-theme);
}

:root[data-theme='light'] .ep-board-backdrop {
  background: rgba(255, 255, 255, 0.18);
  box-shadow:
    0 18px 34px rgba(15, 23, 42, 0.13),
    0 0 0 5px rgba(13, 148, 136, 0.08);
}

:root[data-contrast='high'] .ep-board-backdrop {
  background: rgba(7, 16, 13, 0.44);
}

:root[data-theme='light'][data-contrast='high'] .ep-board-backdrop {
  background: rgba(255, 255, 255, 0.56);
}

.ep-stage-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  z-index: 1;
}

.ep-stage-top {
  position: absolute;
  top: 0;
  inset-inline: 0;
  width: min(1024px, 100%);
  margin-inline: auto;
  z-index: 10;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding:
    max(10px, var(--safe-top))
    max(10px, var(--safe-right))
    0
    max(10px, var(--safe-left));
  pointer-events: none;
}

.ep-stage-top-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  width: 100%;
  min-width: 0;
}

.ep-stage-cluster {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  pointer-events: none;
}

.ep-stage-cluster--right {
  flex-shrink: 0;
}

.ep-stage-cluster .glass-pill,
.ep-stage-cluster button {
  pointer-events: auto;
}

.ep-stage-icon-btn {
  width: var(--touch-min);
  height: var(--touch-min);
  min-width: var(--touch-min);
  min-height: var(--touch-min);
  padding: 0;
  flex-shrink: 0;
  font-family: var(--font-mono);
  font-size: 0.875rem;
  font-weight: 700;
}

.ep-stage-badge-pill {
  min-width: 0;
  padding: 0 12px;
  font-family: var(--font-mono);
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: none;
}

.ep-stage-subrow {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  pointer-events: none;
}

.ep-stage-telemetry {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  min-height: 36px;
  padding: 0 13px;
  border-radius: var(--radius-pill);
  background-color: var(--surface-glass);
  border: 1px solid var(--border-glass-subtle);
  box-shadow: var(--shadow-glass);
  backdrop-filter: blur(var(--blur-glass));
  -webkit-backdrop-filter: blur(var(--blur-glass));
  pointer-events: none;
}

.ep-stage-metric {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  font-family: var(--font-mono);
  font-size: 0.6875rem;
  line-height: 1;
  white-space: nowrap;
}

.ep-stage-metric-label {
  color: var(--text-muted);
  font-weight: 400;
  letter-spacing: 0.06em;
}

.ep-stage-metric-val {
  color: var(--text);
  font-weight: 700;
  font-size: 0.78rem;
  min-width: 1.5ch;
  text-align: right;
}

.ep-stage-status-pill {
  min-height: 36px;
  min-width: auto;
  padding: 0 13px;
  gap: 6px;
  pointer-events: none;
}

/* Coach-mark pill (tutorial) */
.ep-coach {
  position: absolute;
  top: max(92px, calc(var(--safe-top) + 84px));
  left: 50%;
  transform: translateX(-50%);
  z-index: 12;
  width: min(500px, calc(100% - 20px));
  display: flex;
  flex-direction: column;
  gap: 6px;
  pointer-events: none;
}

.ep-coach-pill {
  pointer-events: auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 8px 8px 14px;
  border-radius: var(--radius-lg);
  background-color: var(--surface-glass-strong);
  border: 1px solid var(--sonar);
  box-shadow: 0 0 0 1px var(--sonar-soft), var(--shadow-glass);
  backdrop-filter: blur(var(--blur-glass));
  -webkit-backdrop-filter: blur(var(--blur-glass));
}

.ep-coach-body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1;
}

.ep-coach-step {
  font-family: var(--font-mono);
  font-size: 0.65rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: var(--sonar);
}

.ep-coach-text {
  font-size: 0.8rem;
  font-weight: 600;
  line-height: 1.28;
  color: var(--text);
}

.ep-coach-skip {
  flex-shrink: 0;
  min-height: var(--touch-min);
  min-width: var(--touch-min);
  padding: 0 12px;
  font-family: var(--font-mono);
  font-size: 0.6875rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  color: var(--text-muted);
}

.ep-stage-feedback {
  align-self: center;
  max-width: 100%;
  padding: 6px 12px;
  border-radius: var(--radius-pill);
  background-color: var(--surface-glass-strong);
  border: 1px solid var(--chime);
  color: var(--text);
  font-size: 0.72rem;
  font-weight: 600;
  text-align: center;
  box-shadow: var(--shadow-glass);
  backdrop-filter: blur(var(--blur-glass));
  -webkit-backdrop-filter: blur(var(--blur-glass));
}

.ep-stage-toast {
  position: absolute;
  left: 50%;
  bottom: max(76px, calc(var(--safe-bottom) + 66px));
  transform: translateX(-50%);
  z-index: 14;
  max-width: calc(100% - 24px);
  padding: 7px 14px;
  border-radius: var(--radius-pill);
  background-color: var(--surface-glass-strong);
  border: 1px solid var(--border-glass);
  box-shadow: var(--shadow-glass);
  color: var(--text);
  font-size: 0.72rem;
  font-weight: 600;
  text-align: center;
  pointer-events: none;
  backdrop-filter: blur(var(--blur-glass));
  -webkit-backdrop-filter: blur(var(--blur-glass));
}

/* Legend popover */
.ep-legend {
  position: absolute;
  top: max(62px, calc(var(--safe-top) + 54px));
  right: max(10px, calc(50% - min(512px, 50%) + 14px));
  z-index: 25;
  width: min(300px, calc(100% - 20px));
  padding: 14px;
  border-radius: var(--radius-lg);
  background-color: var(--surface-glass-strong);
  border: 1px solid var(--border-glass);
  box-shadow: var(--shadow-modal);
  backdrop-filter: blur(var(--blur-modal));
  -webkit-backdrop-filter: blur(var(--blur-modal));
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.ep-legend-title {
  margin: 0;
  font-family: var(--font-mono);
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.1em;
  color: var(--sonar);
}

.ep-legend-list {
  display: grid;
  gap: 7px;
  font-size: 0.78rem;
  line-height: 1.3;
  color: var(--text);
}

.ep-legend-row {
  display: flex;
  align-items: center;
  gap: 9px;
}

.ep-legend-swatch {
  width: 22px;
  height: 22px;
  border-radius: 6px;
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-family: var(--font-mono);
  font-size: 0.72rem;
  font-weight: 700;
  border: 1.5px solid var(--border-glass);
}

.ep-legend-muted {
  color: var(--text-muted);
  font-size: 0.72rem;
}

.ep-legend-controls {
  padding-top: 8px;
  border-top: 1px solid var(--border-glass-subtle);
  font-family: var(--font-mono);
  font-size: 0.65rem;
  line-height: 1.5;
  color: var(--text-muted);
}

/* Bottom floating Action Dock */
.ep-dock-wrap {
  position: absolute;
  bottom: 0;
  inset-inline: 0;
  z-index: 10;
  display: flex;
  justify-content: center;
  padding:
    0
    max(8px, var(--safe-right))
    max(12px, var(--safe-bottom))
    max(8px, var(--safe-left));
  pointer-events: none;
}

.ep-dock {
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px;
  max-width: 100%;
  border-radius: var(--radius-pill);
  background-color: var(--surface-glass);
  border: 1px solid var(--border-glass);
  box-shadow: var(--shadow-glass);
  backdrop-filter: blur(var(--blur-glass)) saturate(1.25);
  -webkit-backdrop-filter: blur(var(--blur-glass)) saturate(1.25);
  transition:
    background-color var(--duration-theme) var(--ease-theme),
    border-color var(--duration-theme) var(--ease-theme);
}

.ep-dock-btn {
  min-height: var(--touch-min);
  min-width: var(--touch-min);
  padding: 0 12px;
  gap: 6px;
  border-radius: var(--radius-pill);
  background-color: transparent;
  border: 1px solid transparent;
  box-shadow: none;
  font-family: var(--font-mono);
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.05em;
  color: var(--text);
  white-space: nowrap;
  flex-shrink: 0;
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
}

.ep-dock-btn:hover:not(:disabled) {
  background-color: var(--sonar-soft);
  border-color: var(--border-glass);
}

.ep-dock-btn--ping {
  background-color: var(--sonar-soft);
  border-color: var(--border-glass);
}

.ep-dock-btn--chime.is-armed-chime {
  background-color: var(--chime-soft);
  border-color: var(--chime);
  color: var(--text);
}

.ep-dock-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 2px 6px;
  border-radius: var(--radius-pill);
  background-color: var(--chime-soft);
  color: var(--chime);
  font-size: 0.65rem;
  font-weight: 700;
  line-height: 1;
}

.ep-keycap {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 2px 5px;
  border-radius: 5px;
  border: 1px solid var(--border-glass-subtle);
  background-color: var(--surface-glass-strong);
  color: var(--text-muted);
  font-family: var(--font-mono);
  font-size: 0.58rem;
  font-weight: 700;
  line-height: 1.1;
  letter-spacing: 0.03em;
}

@media (pointer: coarse) {
  .ep-keycap,
  .ep-legend-controls {
    display: none;
  }
}

/* Result Glass Sheet */
.ep-result-modal {
  padding: 24px 22px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 16px;
  text-align: center;
}

.ep-result-kicker {
  font-family: var(--font-mono);
  font-size: 0.6875rem;
  font-weight: 700;
  letter-spacing: 0.14em;
  color: var(--sonar);
}

.ep-result-kicker--lost {
  color: var(--hunter);
}

.ep-result-title {
  margin: 0;
  font-family: var(--font-sans);
  font-size: 1.6rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  line-height: 1.15;
  color: var(--text);
}

.ep-result-sub {
  margin: 0;
  font-size: 0.875rem;
  line-height: 1.4;
  color: var(--text-muted);
}

.ep-result-stars {
  display: inline-flex;
  align-items: center;
  gap: 10px;
}

.ep-result-star {
  color: var(--chime);
}

.ep-result-star--empty {
  color: var(--text-muted);
  opacity: 0.35;
}

.ep-result-stats {
  width: 100%;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.ep-result-stat:last-child:nth-child(odd) {
  grid-column: 1 / -1;
}

.ep-result-stat {
  padding: 10px 12px;
  border-radius: var(--radius-md);
  background-color: var(--surface-glass);
  border: 1px solid var(--border-glass-subtle);
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.ep-result-stat-label {
  font-family: var(--font-mono);
  font-size: 0.625rem;
  letter-spacing: 0.08em;
  color: var(--text-muted);
}

.ep-result-stat-value {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 1.1rem;
  font-weight: 700;
  color: var(--text);
}

.ep-result-actions {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ep-result-btn {
  width: 100%;
  min-height: 48px;
  font-size: 0.875rem;
  font-weight: 700;
  letter-spacing: 0.05em;
}

.ep-result-btn--primary {
  background-color: var(--sonar-soft);
  border-color: var(--sonar);
}

.ep-result-btn--lost {
  background-color: var(--hunter-soft);
  border-color: var(--hunter);
}

.ep-result-row {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

@media (max-width: 440px) {
  .ep-dock {
    flex-wrap: wrap;
    justify-content: center;
  }
}

@media (max-width: 480px) {
  .ep-stage-cluster {
    gap: 4px;
  }

  .ep-stage-badge-pill {
    font-size: 0.68rem;
    padding: 0 10px;
  }

  .ep-stage-telemetry {
    flex: 0 0 auto;
    padding: 0 11px;
    gap: 9px;
    min-height: 34px;
  }

  .ep-stage-status-pill {
    flex-shrink: 0;
    min-height: 34px;
    padding: 0 11px;
  }
}

@media (max-width: 390px) {
  .ep-dock {
    gap: 4px;
    padding: 4px;
    border-radius: var(--radius-lg);
  }

  .ep-dock-btn {
    padding: 0 9px;
    font-size: 0.66rem;
    gap: 4px;
  }

  .ep-keycap {
    display: none;
  }

  .ep-stage-badge-pill {
    font-size: 0.65rem;
    padding: 0 9px;
  }
}

@media (min-width: 600px) and (max-width: 959px) {
  .ep-stage-top {
    gap: 8px;
    padding:
      max(12px, var(--safe-top))
      max(16px, var(--safe-right))
      0
      max(16px, var(--safe-left));
  }

  .ep-stage-telemetry,
  .ep-stage-status-pill {
    min-height: 38px;
    padding: 0 13px;
  }
}

@media (min-width: 960px) {
  .ep-stage-top {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding:
      max(14px, var(--safe-top))
      max(18px, var(--safe-right))
      0
      max(18px, var(--safe-left));
  }

  .ep-stage-top-row {
    display: contents;
  }

  .ep-stage-cluster--left {
    order: 1;
    flex: 1 1 0;
    justify-content: flex-start;
  }

  .ep-stage-subrow {
    order: 2;
    flex: 0 0 auto;
    width: auto;
    justify-content: center;
    gap: 8px;
  }

  .ep-stage-cluster--right {
    order: 3;
    flex: 1 1 0;
    justify-content: flex-end;
  }

  .ep-stage-telemetry,
  .ep-stage-status-pill {
    min-height: var(--touch-min);
    padding: 0 14px;
  }

  .ep-stage-metric {
    font-size: 0.72rem;
    gap: 5px;
  }

  .ep-stage-metric-val {
    font-size: 0.85rem;
  }

  .ep-coach {
    top: max(70px, calc(var(--safe-top) + 64px));
  }

  .ep-dock-btn {
    padding: 0 15px;
    font-size: 0.76rem;
  }
}

@media (forced-colors: active) {
  .ep-dock,
  .ep-stage-telemetry,
  .ep-coach-pill,
  .ep-legend {
    border: 1px solid CanvasText;
    background-color: Canvas;
    color: CanvasText;
  }
}
`;
  document.head.appendChild(style);
}

function createSvgIcon(paths: ReadonlyArray<string>, size = 18): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  for (const d of paths) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  }
  return svg;
}

function createStarIcon(filled: boolean, size = 34): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', filled ? 'currentColor' : 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute(
    'd',
    'M12 2.75l2.85 5.77 6.37.93-4.61 4.49 1.09 6.35L12 17.29l-5.7 3 1.09-6.35L2.78 9.45l6.37-.93L12 2.75z',
  );
  svg.appendChild(path);
  return svg;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function isSettingsModalOpen(): boolean {
  return Boolean(document.querySelector('[data-settings-backdrop="true"]'));
}

function formatSectorBadge(
  params: GameLaunchParams,
  sector: SectorDef,
  dailyIdx: number,
  endlessFloor: number,
): string {
  if (params.mode === 'tutorial') {
    return 'TRAINING';
  }
  if (params.mode === 'daily') {
    return `DAILY ${dailyIdx + 1}/5`;
  }
  if (params.mode === 'endless') {
    return `ENDLESS · F${pad2(endlessFloor)}`;
  }
  const ch = getChapterForSector(sector.index);
  return `CH ${ch.roman} · S${pad2(sector.index)}`;
}

function getBackRoute(mode: GameLaunchParams['mode']): 'sectors' | 'home' {
  return mode === 'campaign' ? 'sectors' : 'home';
}

export function mountGameStage(
  container: HTMLElement,
  ctx: AppContext,
  params: GameLaunchParams,
): ScreenHandle {
  ensureStyles();

  let destroyed = false;
  let chimeMode = false;
  let legendOpen = false;
  let bounceSoundTimer: number | null = null;
  let feedbackTimer: number | null = null;
  let toastTimer: number | null = null;
  let resultBackdrop: HTMLElement | null = null;
  let resultPrimaryAction: (() => void) | null = null;
  let resultRetryAction: (() => void) | null = null;

  // Mode-specific progression state
  const dailyUtcDate = params.mode === 'daily' ? (params.utcDate ?? getUtcDateKey()) : '';
  const dailySectors: SectorDef[] =
    params.mode === 'daily' ? generateDailySectors(dailyUtcDate) : [];
  let dailyIndex =
    params.mode === 'daily'
      ? Math.max(0, Math.min(dailySectors.length - 1, params.sectorIndex ?? 0))
      : 0;
  let dailyCompletedScore = 0;
  let dailyRetryPenalties = 0;

  let endlessRunSeed = params.mode === 'endless' ? (params.runSeed ?? createEndlessRunSeed()) : 0;
  let endlessFloor =
    params.mode === 'endless'
      ? Number.isFinite(params.floor)
        ? Math.max(1, Math.trunc(params.floor!))
        : 1
      : 1;
  let endlessRunScore = 0;

  let currentSector: SectorDef =
    params.mode === 'tutorial'
      ? TUTORIAL_SECTOR
      : params.mode === 'daily'
        ? dailySectors[dailyIndex]
        : params.mode === 'endless'
          ? generateEndlessSector(endlessRunSeed, endlessFloor)
          : (getCampaignSector(params.sectorId) ?? getCampaignSectorByIndex(1)!);

  let state: GameState = createGameState(currentSector);
  let tutorialProgress =
    params.mode === 'tutorial' ? createTutorialProgress(state) : null;

  // Build DOM
  const root = document.createElement('div');
  root.className = 'ep-stage';

  const boardBackdrop = document.createElement('div');
  boardBackdrop.className = 'ep-board-backdrop';
  boardBackdrop.setAttribute('aria-hidden', 'true');
  boardBackdrop.hidden = true;

  const canvas = document.createElement('canvas');
  canvas.className = 'game-canvas ep-stage-canvas';
  canvas.setAttribute('aria-label', 'Echo Ping game board');

  // Floating top HUD
  const top = document.createElement('header');
  top.className = 'ep-stage-top';

  const topRow = document.createElement('div');
  topRow.className = 'ep-stage-top-row';

  const leftCluster = document.createElement('div');
  leftCluster.className = 'ep-stage-cluster ep-stage-cluster--left';

  const backBtn = document.createElement('button');
  backBtn.type = 'button';
  backBtn.className = 'glass-pill ep-stage-icon-btn';
  backBtn.setAttribute(
    'aria-label',
    params.mode === 'campaign' ? 'Back to sector map' : 'Back to home',
  );
  backBtn.appendChild(createSvgIcon(BACK_PATHS, 18));

  const badgePill = document.createElement('div');
  badgePill.className = 'glass-pill ep-stage-badge-pill';
  badgePill.textContent = formatSectorBadge(params, currentSector, dailyIndex, endlessFloor);

  leftCluster.append(backBtn, badgePill);

  const rightCluster = document.createElement('div');
  rightCluster.className = 'ep-stage-cluster ep-stage-cluster--right';

  const legendBtn = document.createElement('button');
  legendBtn.type = 'button';
  legendBtn.className = 'glass-pill ep-stage-icon-btn';
  legendBtn.setAttribute('aria-label', 'Acoustic legend');
  legendBtn.setAttribute('aria-expanded', 'false');
  legendBtn.textContent = '?';

  const themeBtn = document.createElement('button');
  themeBtn.type = 'button';
  themeBtn.className = 'glass-pill ep-stage-icon-btn';
  themeBtn.setAttribute('aria-label', 'Toggle theme');

  const settingsBtn = document.createElement('button');
  settingsBtn.type = 'button';
  settingsBtn.className = 'glass-pill ep-stage-icon-btn';
  settingsBtn.setAttribute('aria-label', 'Open settings');
  settingsBtn.appendChild(createSvgIcon(GEAR_PATHS, 18));

  rightCluster.append(legendBtn, themeBtn, settingsBtn);
  topRow.append(leftCluster, rightCluster);

  const subRow = document.createElement('div');
  subRow.className = 'ep-stage-subrow';

  const telemetry = document.createElement('div');
  telemetry.className = 'ep-stage-telemetry';

  const stepsMetric = document.createElement('span');
  stepsMetric.className = 'ep-stage-metric';
  const stepsLabel = document.createElement('span');
  stepsLabel.className = 'ep-stage-metric-label';
  stepsLabel.textContent = 'STEPS';
  const stepsVal = document.createElement('span');
  stepsVal.className = 'ep-stage-metric-val';
  stepsMetric.append(stepsLabel, stepsVal);

  const pingsMetric = document.createElement('span');
  pingsMetric.className = 'ep-stage-metric';
  const pingsLabel = document.createElement('span');
  pingsLabel.className = 'ep-stage-metric-label';
  pingsLabel.textContent = 'PINGS';
  const pingsVal = document.createElement('span');
  pingsVal.className = 'ep-stage-metric-val';
  pingsMetric.append(pingsLabel, pingsVal);

  telemetry.append(stepsMetric, pingsMetric);

  const statusPill = document.createElement('div');
  statusPill.className = 'glass-pill ep-stage-status-pill';

  subRow.append(telemetry, statusPill);
  top.append(topRow, subRow);

  const updateStepsCounter = createAnimatedCounter(stepsVal);
  const updatePingsCounter = createAnimatedCounter(pingsVal);

  // Tutorial coach-mark pill
  let coachWrap: HTMLElement | null = null;
  let coachStepLabel: HTMLElement | null = null;
  let coachTextEl: HTMLElement | null = null;
  let coachFeedbackEl: HTMLElement | null = null;

  if (params.mode === 'tutorial') {
    coachWrap = document.createElement('div');
    coachWrap.className = 'ep-coach';

    const coachPill = document.createElement('div');
    coachPill.className = 'ep-coach-pill';

    const coachBody = document.createElement('div');
    coachBody.className = 'ep-coach-body';

    coachStepLabel = document.createElement('span');
    coachStepLabel.className = 'ep-coach-step';

    coachTextEl = document.createElement('span');
    coachTextEl.className = 'ep-coach-text';

    coachBody.append(coachStepLabel, coachTextEl);

    const skipBtn = document.createElement('button');
    skipBtn.type = 'button';
    skipBtn.className = 'glass-pill ep-coach-skip';
    skipBtn.textContent = 'SKIP';
    skipBtn.addEventListener('click', () => {
      echoAudio.unlock();
      markTutorialCompleted();
      ctx.refreshSave();
      void ctx.navigate('home');
    });

    coachPill.append(coachBody, skipBtn);

    coachFeedbackEl = document.createElement('div');
    coachFeedbackEl.className = 'ep-stage-feedback';
    coachFeedbackEl.setAttribute('role', 'status');
    coachFeedbackEl.setAttribute('aria-live', 'polite');
    coachFeedbackEl.hidden = true;

    coachWrap.append(coachPill, coachFeedbackEl);
  }

  // Non-tutorial brief toast (e.g. Chime empty notice)
  const toastEl = document.createElement('div');
  toastEl.className = 'ep-stage-toast';
  toastEl.setAttribute('role', 'status');
  toastEl.setAttribute('aria-live', 'polite');
  toastEl.hidden = true;

  // Legend popover
  const legendPopover = document.createElement('aside');
  legendPopover.className = 'ep-legend modal-enter';
  legendPopover.setAttribute('aria-label', 'Acoustic legend');
  legendPopover.hidden = true;

  const legendTitle = document.createElement('h2');
  legendTitle.className = 'ep-legend-title';
  legendTitle.textContent = 'ACOUSTIC LEGEND';

  const legendList = document.createElement('div');
  legendList.className = 'ep-legend-list';

  const legendRows: Array<{
    glyph: string;
    color: string;
    bg: string;
    title: string;
    desc: string;
  }> = [
    { glyph: '·', color: 'var(--text-muted)', bg: 'var(--surface-glass)', title: 'Stone', desc: 'Step noise 1.5' },
    { glyph: 'm', color: 'var(--moss)', bg: 'var(--moss-soft)', title: 'Moss', desc: 'Silent step (0 noise)' },
    { glyph: '◇', color: 'var(--glass)', bg: 'var(--glass-soft)', title: 'Glass', desc: '2× step & 2× ping radius' },
    { glyph: '#', color: 'var(--sonar)', bg: 'var(--sonar-soft)', title: 'Chalk Wall', desc: 'Blocks sound; fades near hunters' },
    { glyph: '▲', color: 'var(--hunter)', bg: 'var(--hunter-soft)', title: 'Hunter', desc: '? investigate · ! chase' },
    { glyph: '◆', color: 'var(--chime)', bg: 'var(--chime-soft)', title: 'Chime', desc: 'Bounce lure (radius 7.5)' },
    { glyph: 'E', color: 'var(--exit)', bg: 'var(--exit-soft)', title: 'Exit', desc: 'Reach to clear sector' },
  ];

  for (const row of legendRows) {
    const item = document.createElement('div');
    item.className = 'ep-legend-row';
    const swatch = document.createElement('span');
    swatch.className = 'ep-legend-swatch';
    swatch.style.color = row.color;
    swatch.style.backgroundColor = row.bg;
    swatch.style.borderColor = row.color;
    swatch.textContent = row.glyph;

    const copy = document.createElement('div');
    const strong = document.createElement('strong');
    strong.textContent = `${row.title} — `;
    const muted = document.createElement('span');
    muted.className = 'ep-legend-muted';
    muted.textContent = row.desc;
    copy.append(strong, muted);
    item.append(swatch, copy);
    legendList.appendChild(item);
  }

  const legendControls = document.createElement('div');
  legendControls.className = 'ep-legend-controls';
  legendControls.textContent = 'WASD / Arrows: Step · Space / P: Ping · F: Chime · .: Wait · R: Reset · Esc: Cancel / Settings';

  legendPopover.append(legendTitle, legendList, legendControls);

  // Bottom floating Action Dock
  const dockWrap = document.createElement('div');
  dockWrap.className = 'ep-dock-wrap';

  const dock = document.createElement('nav');
  dock.className = 'ep-dock';
  dock.setAttribute('aria-label', 'Game actions');

  function makeKeycap(text: string): HTMLElement {
    const k = document.createElement('kbd');
    k.className = 'ep-keycap';
    k.textContent = text;
    return k;
  }

  const pingBtn = document.createElement('button');
  pingBtn.type = 'button';
  pingBtn.className = 'glass-pill ep-dock-btn ep-dock-btn--ping';
  pingBtn.append(document.createTextNode('PING'), makeKeycap('SPACE'));

  const chimeBtn = document.createElement('button');
  chimeBtn.type = 'button';
  chimeBtn.className = 'glass-pill ep-dock-btn ep-dock-btn--chime';
  const chimeCountBadge = document.createElement('span');
  chimeCountBadge.className = 'ep-dock-badge mono tabular-nums';
  chimeBtn.append(document.createTextNode('CHIME'), chimeCountBadge, makeKeycap('F'));

  const updateChimesCounter = createAnimatedCounter(chimeCountBadge);

  const waitBtn = document.createElement('button');
  waitBtn.type = 'button';
  waitBtn.className = 'glass-pill ep-dock-btn';
  waitBtn.append(document.createTextNode('WAIT'), makeKeycap('.'));

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'glass-pill ep-dock-btn';
  const resetLabelEl = document.createTextNode('RESET');
  resetBtn.append(resetLabelEl, makeKeycap('R'));

  dock.append(pingBtn, chimeBtn, waitBtn, resetBtn);
  dockWrap.appendChild(dock);

  root.append(boardBackdrop, canvas, top);
  if (coachWrap) {
    root.appendChild(coachWrap);
  }
  root.append(toastEl, legendPopover, dockWrap);
  container.appendChild(root);

  // Canvas controller
  let onCanvasLayoutChange = (_bounds: BoardBounds): void => {};
  const canvasCtrl = createGameCanvas(canvas, {
    onTileTap: (gx, gy) => handleTileTap(gx, gy),
    getHighContrast: () => ctx.getSettings().highContrast,
    getMotionReduced: () => resolveReducedMotion(ctx.getSettings().motion),
    onLayoutChange: (bounds) => onCanvasLayoutChange(bounds),
  });

  let lastCanvasTheme: ResolvedTheme = resolveTheme(ctx.getSettings().theme);

  function syncThemeButton(): void {
    const resolved = resolveTheme(ctx.getSettings().theme);
    themeBtn.textContent = '';
    themeBtn.appendChild(createSvgIcon(resolved === 'dark' ? MOON_PATHS : SUN_PATHS, 18));
    themeBtn.setAttribute(
      'aria-label',
      resolved === 'dark' ? 'Switch to light theme' : 'Switch to dark theme',
    );
    if (resolved !== lastCanvasTheme) {
      lastCanvasTheme = resolved;
      canvasCtrl.setTheme(resolved);
    }
  }

  function showToast(text: string): void {
    if (toastTimer !== null) {
      window.clearTimeout(toastTimer);
      toastTimer = null;
    }
    toastEl.textContent = text;
    toastEl.hidden = false;
    toastTimer = window.setTimeout(() => {
      toastTimer = null;
      toastEl.hidden = true;
    }, FEEDBACK_TIMEOUT_MS);
  }

  function showCoachFeedback(text: string | null): void {
    if (!coachFeedbackEl) return;
    if (feedbackTimer !== null) {
      window.clearTimeout(feedbackTimer);
      feedbackTimer = null;
    }
    if (!text) {
      coachFeedbackEl.hidden = true;
      updateHudInsets();
      return;
    }
    coachFeedbackEl.textContent = text;
    coachFeedbackEl.hidden = false;
    updateHudInsets();
    feedbackTimer = window.setTimeout(() => {
      feedbackTimer = null;
      if (coachFeedbackEl) {
        coachFeedbackEl.hidden = true;
        updateHudInsets();
      }
    }, FEEDBACK_TIMEOUT_MS);
  }

  function setLegendOpen(open: boolean): void {
    legendOpen = open;
    legendPopover.hidden = !open;
    legendBtn.setAttribute('aria-expanded', String(open));
    legendBtn.dataset.active = String(open);
  }

  function setChimeMode(active: boolean): void {
    const next = active && state.chimes > 0 && state.status === 'playing';
    chimeMode = next;
    chimeBtn.dataset.active = String(next);
    chimeBtn.setAttribute('aria-pressed', String(next));
    chimeBtn.classList.toggle('is-armed-chime', next);
    canvasCtrl.setChimeMode(next, null);
  }

  function syncTutorialVisuals(): void {
    pingBtn.classList.remove('is-coach-target');
    chimeBtn.classList.remove('is-coach-target');

    if (params.mode !== 'tutorial' || !tutorialProgress) {
      canvasCtrl.setHighlightTiles([]);
      return;
    }

    const def = getTutorialStep(tutorialProgress.stepIndex);
    if (coachStepLabel) {
      coachStepLabel.textContent = `TRAINING ${def.index}/${TUTORIAL_STEPS.length} · ${def.title.toUpperCase()}`;
    }
    if (coachTextEl) {
      coachTextEl.textContent = def.instruction;
    }

    if (state.status === 'playing') {
      if (def.highlightAction === 'ping') {
        pingBtn.classList.add('is-coach-target');
      } else if (def.highlightAction === 'chime') {
        chimeBtn.classList.add('is-coach-target');
      }
      canvasCtrl.setHighlightTiles(getTutorialHighlightTiles(tutorialProgress.stepIndex, state));
    } else {
      canvasCtrl.setHighlightTiles([]);
    }
  }

  function syncHud(): void {
    badgePill.textContent = formatSectorBadge(params, currentSector, dailyIndex, endlessFloor);
    updateStepsCounter(state.steps);
    updatePingsCounter(state.pings);
    updateChimesCounter(`×${state.chimes}`);
    setStatusPill(statusPill, state.alertStatus);

    const playing = state.status === 'playing';
    pingBtn.disabled = !playing;
    waitBtn.disabled = !playing;
    chimeBtn.disabled = !playing || state.chimes <= 0;
    chimeBtn.setAttribute(
      'aria-label',
      chimeMode ? 'Cancel chime throw' : `Throw chime, ${state.chimes} remaining`,
    );

    if (params.mode === 'endless') {
      resetLabelEl.textContent = 'NEW RUN';
      resetBtn.setAttribute('aria-label', 'Start new Endless run from Floor 1');
    } else {
      const dailyResetPenalized = playing && params.mode === 'daily' && state.turn > 0;
      resetLabelEl.textContent = dailyResetPenalized ? 'RESET +5' : 'RESET';
      resetBtn.setAttribute(
        'aria-label',
        dailyResetPenalized ? 'Reset sector (+5 Daily penalty)' : 'Reset sector',
      );
    }

    if (chimeMode && (!playing || state.chimes <= 0)) {
      setChimeMode(false);
    }

    syncTutorialVisuals();
    updateHudInsets();
  }

  function getTopHudBottomOffset(stageRect: DOMRect): number {
    let maxTopBottom = stageRect.top;
    const topRect = top.getBoundingClientRect();
    if (topRect.height > 0) {
      maxTopBottom = Math.max(maxTopBottom, topRect.bottom);
    }
    const subRect = subRow.getBoundingClientRect();
    if (subRect.height > 0) {
      maxTopBottom = Math.max(maxTopBottom, subRect.bottom);
    }
    return Math.max(0, Math.ceil(maxTopBottom - stageRect.top));
  }

  function positionBoardChrome(bounds: BoardBounds | null): void {
    if (destroyed) return;
    if (!bounds) {
      boardBackdrop.hidden = true;
      return;
    }
    const pad = 4;
    const radius = Math.min(14, bounds.tileSize * 0.28);
    boardBackdrop.hidden = false;
    boardBackdrop.style.left = `${bounds.left - pad}px`;
    boardBackdrop.style.top = `${bounds.top - pad}px`;
    boardBackdrop.style.width = `${bounds.width + pad * 2}px`;
    boardBackdrop.style.height = `${bounds.height + pad * 2}px`;
    boardBackdrop.style.borderRadius = `${radius}px`;

    root.style.setProperty('--ep-bg-cx', `${Math.round(bounds.left + bounds.width * 0.5)}px`);
    root.style.setProperty('--ep-bg-cy', `${Math.round(bounds.top + bounds.height * 0.5)}px`);

    const stageRect = root.getBoundingClientRect();
    if (stageRect.width <= 0 || stageRect.height <= 0) return;

    const topHudBottom = getTopHudBottomOffset(stageRect);

    if (coachWrap && !coachWrap.hidden) {
      const coachH = coachWrap.offsetHeight;
      if (coachH > 0) {
        const minCoachTop = topHudBottom + 8;
        const idealCoachTop = bounds.top - 4 - coachH - 10;
        const coachTop = Math.round(Math.max(minCoachTop, idealCoachTop));
        coachWrap.style.top = `${coachTop}px`;
      }
    }

    const dockWrapH = dockWrap.offsetHeight;
    if (dockWrapH > 0) {
      const maxDockTop = Math.max(0, stageRect.height - dockWrapH);
      const idealDockTop = bounds.bottom + 4 + 10;
      const dockTop = Math.round(Math.min(maxDockTop, Math.max(bounds.bottom + 8, idealDockTop)));
      dockWrap.style.bottom = 'auto';
      dockWrap.style.top = `${dockTop}px`;
      toastEl.style.bottom = `${Math.round(Math.max(12, stageRect.height - dockTop + 8))}px`;
    }
  }

  onCanvasLayoutChange = (bounds) => {
    positionBoardChrome(bounds);
  };

  function updateHudInsets(): void {
    if (destroyed) return;
    const stageRect = root.getBoundingClientRect();
    if (stageRect.width <= 0 || stageRect.height <= 0) return;

    const topHudBottom = getTopHudBottomOffset(stageRect);
    const coachH =
      coachWrap && !coachWrap.hidden && coachWrap.offsetHeight > 0
        ? coachWrap.offsetHeight + 10
        : 0;
    const topInset = topHudBottom > 0 ? topHudBottom + 10 + coachH : coachH;

    const dockWrapH = dockWrap.offsetHeight;
    const bottomInset = dockWrapH > 0 ? dockWrapH + 10 : 0;

    canvasCtrl.setHudInsets(topInset, bottomInset);
    positionBoardChrome(canvasCtrl.getBoardBounds());
  }

  function closeResultSheet(): void {
    if (resultBackdrop) {
      resultBackdrop.remove();
      resultBackdrop = null;
    }
    resultPrimaryAction = null;
    resultRetryAction = null;
  }

  function buildResultModal(): {
    backdrop: HTMLElement;
    modal: HTMLElement;
    actions: HTMLElement;
  } {
    const backdrop = document.createElement('div');
    backdrop.className = 'glass-backdrop backdrop-enter';
    backdrop.dataset.resultBackdrop = 'true';

    const modal = document.createElement('div');
    modal.className = 'glass-modal ep-result-modal modal-enter';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.tabIndex = -1;

    const actions = document.createElement('div');
    actions.className = 'ep-result-actions';

    backdrop.appendChild(modal);
    return { backdrop, modal, actions };
  }

  function addStat(grid: HTMLElement, label: string, value: string): void {
    const card = document.createElement('div');
    card.className = 'ep-result-stat';
    const l = document.createElement('span');
    l.className = 'ep-result-stat-label';
    l.textContent = label;
    const v = document.createElement('span');
    v.className = 'ep-result-stat-value';
    v.textContent = value;
    card.append(l, v);
    grid.appendChild(card);
  }

  function startFreshEndlessRun(): void {
    endlessRunSeed = createEndlessRunSeed();
    endlessFloor = 1;
    endlessRunScore = 0;
    currentSector = generateEndlessSector(endlessRunSeed, endlessFloor);
    restartCurrentSector(false);
  }

  function showVictorySheet(): void {
    closeResultSheet();
    const score = scoreSector(state.steps, state.pings);
    const stars = evaluateStars(score, currentSector.par3, currentSector.par2);
    const { backdrop, modal, actions } = buildResultModal();

    if (params.mode === 'tutorial') {
      markTutorialCompleted();
      ctx.refreshSave();

      const kicker = document.createElement('span');
      kicker.className = 'ep-result-kicker';
      kicker.textContent = 'TRAINING COMPLETE';

      const title = document.createElement('h2');
      title.className = 'ep-result-title';
      title.textContent = 'Signal Mastered';

      const sub = document.createElement('p');
      sub.className = 'ep-result-sub';
      sub.textContent = 'You can ping walls, walk silent moss, bounce chimes, and slip past hunters.';

      const startBtn = document.createElement('button');
      startBtn.type = 'button';
      startBtn.className = 'glass-pill ep-result-btn ep-result-btn--primary';
      startBtn.textContent = 'PLAY SECTOR 01';
      const launchFirst = () => {
        void ctx.launchGame({ mode: 'campaign', sectorId: 'sector-01' });
      };
      startBtn.addEventListener('click', launchFirst);
      resultPrimaryAction = launchFirst;

      const row = document.createElement('div');
      row.className = 'ep-result-row';
      const replayBtn = document.createElement('button');
      replayBtn.type = 'button';
      replayBtn.className = 'glass-pill ep-result-btn';
      replayBtn.textContent = 'REPLAY';
      const doReplay = () => restartCurrentSector(false);
      replayBtn.addEventListener('click', doReplay);
      resultRetryAction = doReplay;

      const mapBtn = document.createElement('button');
      mapBtn.type = 'button';
      mapBtn.className = 'glass-pill ep-result-btn';
      mapBtn.textContent = 'SECTOR MAP';
      mapBtn.addEventListener('click', () => {
        void ctx.navigate('sectors');
      });

      row.append(replayBtn, mapBtn);
      actions.append(startBtn, row);
      modal.append(kicker, title, sub, actions);
    } else if (params.mode === 'daily') {
      const cumulative = dailyCompletedScore + score;
      const isFinal = dailyIndex >= dailySectors.length - 1;

      if (isFinal) {
        const totalWithPenalties = cumulative + dailyRetryPenalties;
        const saved = recordDailyClear(dailyUtcDate, totalWithPenalties);
        ctx.refreshSave();
        const bestToday = saved.daily.bestScores[dailyUtcDate] ?? totalWithPenalties;

        const kicker = document.createElement('span');
        kicker.className = 'ep-result-kicker';
        kicker.textContent = `DAILY RUN · ${dailyUtcDate}`;

        const title = document.createElement('h2');
        title.className = 'ep-result-title';
        title.textContent = '5/5 Complete';

        const stats = document.createElement('div');
        stats.className = 'ep-result-stats';
        addStat(stats, 'TOTAL SCORE', String(totalWithPenalties));
        addStat(stats, 'TODAY BEST', String(bestToday));
        addStat(stats, 'STREAK', `${saved.daily.streak}D`);
        addStat(stats, 'RETRY PENALTY', dailyRetryPenalties > 0 ? `+${dailyRetryPenalties}` : '0');

        const replayDailyBtn = document.createElement('button');
        replayDailyBtn.type = 'button';
        replayDailyBtn.className = 'glass-pill ep-result-btn ep-result-btn--primary';
        replayDailyBtn.textContent = 'REPLAY DAILY';
        const doReplayDaily = () => {
          dailyIndex = 0;
          dailyCompletedScore = 0;
          dailyRetryPenalties = 0;
          currentSector = dailySectors[0];
          restartCurrentSector(false);
        };
        replayDailyBtn.addEventListener('click', doReplayDaily);
        resultPrimaryAction = doReplayDaily;
        resultRetryAction = doReplayDaily;

        const row = document.createElement('div');
        row.className = 'ep-result-row';
        const mapBtn = document.createElement('button');
        mapBtn.type = 'button';
        mapBtn.className = 'glass-pill ep-result-btn';
        mapBtn.textContent = 'SECTOR MAP';
        mapBtn.addEventListener('click', () => {
          void ctx.navigate('sectors');
        });
        const homeBtn = document.createElement('button');
        homeBtn.type = 'button';
        homeBtn.className = 'glass-pill ep-result-btn';
        homeBtn.textContent = 'HOME';
        homeBtn.addEventListener('click', () => {
          void ctx.navigate('home');
        });
        row.append(mapBtn, homeBtn);
        actions.append(replayDailyBtn, row);
        modal.append(kicker, title, stats, actions);
      } else {
        const kicker = document.createElement('span');
        kicker.className = 'ep-result-kicker';
        kicker.textContent = `DAILY ${dailyIndex + 1}/5 CLEAR`;

        const title = document.createElement('h2');
        title.className = 'ep-result-title';
        title.textContent = currentSector.name;

        const stats = document.createElement('div');
        stats.className = 'ep-result-stats';
        addStat(stats, 'SECTOR SCORE', String(score));
        addStat(stats, 'RUN TOTAL', String(cumulative + dailyRetryPenalties));

        const nextBtn = document.createElement('button');
        nextBtn.type = 'button';
        nextBtn.className = 'glass-pill ep-result-btn ep-result-btn--primary';
        nextBtn.textContent = `NEXT DAILY (${dailyIndex + 2}/5)`;
        const goNextDaily = () => {
          dailyCompletedScore = cumulative;
          dailyIndex += 1;
          currentSector = dailySectors[dailyIndex];
          restartCurrentSector(false);
        };
        nextBtn.addEventListener('click', goNextDaily);
        resultPrimaryAction = goNextDaily;

        const homeBtn = document.createElement('button');
        homeBtn.type = 'button';
        homeBtn.className = 'glass-pill ep-result-btn';
        homeBtn.textContent = 'HOME';
        homeBtn.addEventListener('click', () => {
          void ctx.navigate('home');
        });

        actions.append(nextBtn, homeBtn);
        modal.append(kicker, title, stats, actions);
      }
    } else if (params.mode === 'endless') {
      const cumulative = endlessRunScore + score;
      const saved = recordEndlessFloorClear(endlessFloor, cumulative);
      ctx.refreshSave();

      const kicker = document.createElement('span');
      kicker.className = 'ep-result-kicker';
      kicker.textContent = `ENDLESS · FLOOR ${pad2(endlessFloor)}`;

      const title = document.createElement('h2');
      title.className = 'ep-result-title';
      title.textContent = 'Floor Cleared';

      const stats = document.createElement('div');
      stats.className = 'ep-result-stats';
      addStat(stats, 'FLOOR SCORE', String(score));
      addStat(stats, 'RUN TOTAL', String(cumulative));
      addStat(stats, 'BEST FLOOR', `F${pad2(saved.endless.bestFloor)}`);

      const nextBtn = document.createElement('button');
      nextBtn.type = 'button';
      nextBtn.className = 'glass-pill ep-result-btn ep-result-btn--primary';
      nextBtn.textContent = `NEXT FLOOR (F${pad2(endlessFloor + 1)})`;
      const goNextFloor = () => {
        endlessRunScore = cumulative;
        endlessFloor += 1;
        currentSector = generateEndlessSector(endlessRunSeed, endlessFloor);
        restartCurrentSector(false);
      };
      nextBtn.addEventListener('click', goNextFloor);
      resultPrimaryAction = goNextFloor;
      resultRetryAction = null;

      const row = document.createElement('div');
      row.className = 'ep-result-row';
      const newRunBtn = document.createElement('button');
      newRunBtn.type = 'button';
      newRunBtn.className = 'glass-pill ep-result-btn';
      newRunBtn.textContent = 'NEW RUN';
      newRunBtn.addEventListener('click', startFreshEndlessRun);

      const homeBtn = document.createElement('button');
      homeBtn.type = 'button';
      homeBtn.className = 'glass-pill ep-result-btn';
      homeBtn.textContent = 'HOME';
      homeBtn.addEventListener('click', () => {
        void ctx.navigate('home');
      });

      row.append(newRunBtn, homeBtn);
      actions.append(nextBtn, row);
      modal.append(kicker, title, stats, actions);
    } else {
      // Campaign victory
      recordCampaignClear(currentSector.id, currentSector.index, score, stars);
      ctx.refreshSave();

      const ch = getChapterForSector(currentSector.index);
      const kicker = document.createElement('span');
      kicker.className = 'ep-result-kicker';
      kicker.textContent = `CH ${ch.roman} · SECTOR ${pad2(currentSector.index)}`;

      const title = document.createElement('h2');
      title.className = 'ep-result-title';
      title.textContent = currentSector.name;

      const starRow = document.createElement('div');
      starRow.className = 'ep-result-stars';
      starRow.setAttribute('aria-label', `${stars} out of 3 stars`);
      for (let i = 1; i <= 3; i++) {
        const earned = i <= stars;
        const star = createStarIcon(earned, 34);
        star.classList.add(earned ? 'ep-result-star' : 'ep-result-star--empty');
        if (earned) {
          star.classList.add('star-reveal');
          star.style.animationDelay = `${(i - 1) * 110}ms`;
        }
        starRow.appendChild(star);
      }

      const stats = document.createElement('div');
      stats.className = 'ep-result-stats';
      addStat(stats, 'SCORE (S+P×2)', `${score}`);
      addStat(stats, '3★ / 2★ PAR', `${currentSector.par3} / ${currentSector.par2}`);
      addStat(stats, 'STEPS', `${state.steps}`);
      addStat(stats, 'PINGS', `${state.pings}`);

      const nextSector = getCampaignSectorByIndex(currentSector.index + 1);
      if (nextSector) {
        const nextBtn = document.createElement('button');
        nextBtn.type = 'button';
        nextBtn.className = 'glass-pill ep-result-btn ep-result-btn--primary';
        if (nextSector.index % SECTORS_PER_CHAPTER === 1) {
          const nextCh = getChapterForSector(nextSector.index);
          nextBtn.textContent = `NEXT · CH ${nextCh.roman} (${pad2(nextSector.index)})`;
        } else {
          nextBtn.textContent = `NEXT SECTOR (${pad2(nextSector.index)})`;
        }
        const goNext = () => {
          currentSector = nextSector;
          restartCurrentSector(false);
        };
        nextBtn.addEventListener('click', goNext);
        resultPrimaryAction = goNext;
        actions.appendChild(nextBtn);
      }

      const row = document.createElement('div');
      row.className = 'ep-result-row';
      const replayBtn = document.createElement('button');
      replayBtn.type = 'button';
      replayBtn.className = 'glass-pill ep-result-btn';
      replayBtn.textContent = 'REPLAY';
      const doReplay = () => restartCurrentSector(false);
      replayBtn.addEventListener('click', doReplay);
      resultRetryAction = doReplay;
      if (!nextSector) {
        resultPrimaryAction = doReplay;
      }

      const mapBtn = document.createElement('button');
      mapBtn.type = 'button';
      mapBtn.className = 'glass-pill ep-result-btn';
      mapBtn.textContent = 'SECTOR MAP';
      mapBtn.addEventListener('click', () => {
        void ctx.navigate('sectors');
      });

      row.append(replayBtn, mapBtn);
      actions.appendChild(row);
      modal.append(kicker, title, starRow, stats, actions);
    }

    root.appendChild(backdrop);
    resultBackdrop = backdrop;
    const firstBtn = actions.querySelector<HTMLButtonElement>('button');
    firstBtn?.focus({ preventScroll: true });
  }

  function showCaughtSheet(): void {
    closeResultSheet();
    const { backdrop, modal, actions } = buildResultModal();

    if (params.mode === 'endless') {
      const saved = ctx.getSave();

      const kicker = document.createElement('span');
      kicker.className = 'ep-result-kicker ep-result-kicker--lost';
      kicker.textContent = `ENDLESS · FLOOR ${pad2(endlessFloor)}`;

      const title = document.createElement('h2');
      title.className = 'ep-result-title';
      title.textContent = 'Run Ended';

      const sub = document.createElement('p');
      sub.className = 'ep-result-sub';
      sub.textContent = `Reached Floor ${endlessFloor} (${endlessFloor - 1} cleared).`;

      const stats = document.createElement('div');
      stats.className = 'ep-result-stats';
      addStat(stats, 'FLOOR', `F${pad2(endlessFloor)}`);
      addStat(stats, 'RUN SCORE', String(endlessRunScore));
      addStat(
        stats,
        'BEST FLOOR',
        saved.endless.bestFloor > 0 ? `F${pad2(saved.endless.bestFloor)}` : '—',
      );

      const newRunBtn = document.createElement('button');
      newRunBtn.type = 'button';
      newRunBtn.className = 'glass-pill ep-result-btn ep-result-btn--lost';
      newRunBtn.textContent = 'NEW ENDLESS RUN';
      newRunBtn.addEventListener('click', startFreshEndlessRun);
      resultPrimaryAction = startFreshEndlessRun;
      resultRetryAction = startFreshEndlessRun;

      const homeBtn = document.createElement('button');
      homeBtn.type = 'button';
      homeBtn.className = 'glass-pill ep-result-btn';
      homeBtn.textContent = 'HOME';
      homeBtn.addEventListener('click', () => {
        void ctx.navigate(getBackRoute(params.mode));
      });

      actions.append(newRunBtn, homeBtn);
      modal.append(kicker, title, sub, stats, actions);

      root.appendChild(backdrop);
      resultBackdrop = backdrop;
      newRunBtn.focus({ preventScroll: true });
      return;
    }

    const kicker = document.createElement('span');
    kicker.className = 'ep-result-kicker ep-result-kicker--lost';
    if (params.mode === 'daily') {
      kicker.textContent = `DAILY ${dailyIndex + 1}/5`;
    } else if (params.mode === 'campaign') {
      const ch = getChapterForSector(currentSector.index);
      kicker.textContent = `CH ${ch.roman} · SECTOR ${pad2(currentSector.index)}`;
    } else {
      kicker.textContent = `SECTOR ${pad2(currentSector.index)}`;
    }

    const title = document.createElement('h2');
    title.className = 'ep-result-title';
    title.textContent = 'Caught';

    const sub = document.createElement('p');
    sub.className = 'ep-result-sub';
    sub.textContent =
      params.mode === 'daily'
        ? `A hunter triangulated your echo. Retrying adds +${DAILY_RETRY_PENALTY} to your Daily score.`
        : 'A hunter triangulated your echo.';

    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'glass-pill ep-result-btn ep-result-btn--lost';
    retryBtn.textContent =
      params.mode === 'daily' ? `RETRY (+${DAILY_RETRY_PENALTY})` : 'RETRY SECTOR';
    const doRetry = () => restartCurrentSector(params.mode === 'daily');
    retryBtn.addEventListener('click', doRetry);
    resultPrimaryAction = doRetry;
    resultRetryAction = doRetry;

    const backToNavBtn = document.createElement('button');
    backToNavBtn.type = 'button';
    backToNavBtn.className = 'glass-pill ep-result-btn';
    backToNavBtn.textContent = params.mode === 'campaign' ? 'SECTOR MAP' : 'HOME';
    backToNavBtn.addEventListener('click', () => {
      void ctx.navigate(getBackRoute(params.mode));
    });

    actions.append(retryBtn, backToNavBtn);
    modal.append(kicker, title, sub, actions);

    root.appendChild(backdrop);
    resultBackdrop = backdrop;
    retryBtn.focus({ preventScroll: true });
  }

  function restartCurrentSector(applyDailyPenalty: boolean): void {
    if (applyDailyPenalty && params.mode === 'daily') {
      dailyRetryPenalties += DAILY_RETRY_PENALTY;
    }
    if (bounceSoundTimer !== null) {
      window.clearTimeout(bounceSoundTimer);
      bounceSoundTimer = null;
    }
    closeResultSheet();
    setLegendOpen(false);
    state = createGameState(currentSector);
    tutorialProgress = params.mode === 'tutorial' ? createTutorialProgress(state) : null;
    setChimeMode(false);
    canvasCtrl.renderState(state);
    showCoachFeedback(null);
    syncHud();
  }

  function playAudioForTurn(
    action: TurnAction,
    fx: TurnResult,
    prevAlert: GameState['alertStatus'],
  ): void {
    if (fx.bumpedWall) {
      echoAudio.playWallBump();
      echoAudio.triggerHaptic('bump');
      return;
    }

    if (action.type === 'ping') {
      echoAudio.playPing();
      echoAudio.triggerHaptic('ping');
    } else if (action.type === 'step') {
      echoAudio.playStep(fx.steppedSurface ?? 'stone');
      echoAudio.triggerHaptic('step');
    } else if (action.type === 'chime' && fx.chimeResult) {
      echoAudio.playChimeThrow();
      echoAudio.triggerHaptic('chime');
      if (fx.chimeResult.bounced) {
        if (bounceSoundTimer !== null) {
          window.clearTimeout(bounceSoundTimer);
        }
        bounceSoundTimer = window.setTimeout(() => {
          bounceSoundTimer = null;
          echoAudio.playChimeBounce();
        }, 140);
      }
    }

    if (fx.outcome === 'won') {
      echoAudio.playWin();
      echoAudio.triggerHaptic('win');
    } else if (fx.outcome === 'lost') {
      echoAudio.playCaught();
      echoAudio.triggerHaptic('caught');
    } else if (
      (prevAlert !== 'alerted' && fx.state.alertStatus === 'alerted') ||
      (prevAlert === 'quiet' && fx.state.alertStatus === 'investigating')
    ) {
      echoAudio.playAlert();
      echoAudio.triggerHaptic('alert');
    }
  }

  function executeAction(action: TurnAction): void {
    if (destroyed || state.status !== 'playing' || isSettingsModalOpen()) return;
    echoAudio.unlock();

    const prevAlert = state.alertStatus;
    const fx = stepTurn(state, action);
    playAudioForTurn(action, fx, prevAlert);

    if (params.mode === 'tutorial' && tutorialProgress) {
      const outcome = advanceTutorialStep(
        tutorialProgress.stepIndex,
        action,
        fx,
        tutorialProgress.stepSnapshot,
      );

      if (outcome.rewound) {
        if (bounceSoundTimer !== null) {
          window.clearTimeout(bounceSoundTimer);
          bounceSoundTimer = null;
        }
        state = cloneTutorialSnapshot(outcome.state);
        tutorialProgress = {
          stepIndex: outcome.stepIndex,
          completed: false,
          stepSnapshot: outcome.stepSnapshot,
        };
        setChimeMode(false);
        canvasCtrl.renderState(state);
        showCoachFeedback(outcome.feedback);
        syncHud();
        return;
      }

      state = outcome.state;
      tutorialProgress = {
        stepIndex: outcome.stepIndex,
        completed: outcome.completed,
        stepSnapshot: outcome.stepSnapshot,
      };
      if (outcome.feedback) {
        showCoachFeedback(outcome.feedback);
      }
      canvasCtrl.renderState(state, fx);
      syncHud();
      if (outcome.completed) {
        showVictorySheet();
      }
      return;
    }

    state = fx.state;
    canvasCtrl.renderState(state, fx);
    syncHud();

    if (fx.outcome === 'won') {
      showVictorySheet();
    } else if (fx.outcome === 'lost') {
      showCaughtSheet();
    }
  }

  function handleTileTap(gx: number, gy: number): void {
    if (destroyed || state.status !== 'playing' || isSettingsModalOpen() || resultBackdrop) {
      return;
    }
    echoAudio.unlock();
    if (legendOpen) {
      setLegendOpen(false);
    }

    const [px, py] = state.player;
    const dx = gx - px;
    const dy = gy - py;

    if (chimeMode) {
      if (dx === 0 && dy === 0) {
        setChimeMode(false);
        return;
      }
      if ((dx === 0) !== (dy === 0)) {
        const dist = Math.min(4, Math.abs(dx) + Math.abs(dy));
        const dir: Coord = [Math.sign(dx), Math.sign(dy)];
        setChimeMode(false);
        executeAction({ type: 'chime', dir, distance: dist });
        return;
      }
      setChimeMode(false);
      return;
    }

    if (dx === 0 && dy === 0) {
      executeAction({ type: 'ping' });
      return;
    }

    if (Math.abs(dx) + Math.abs(dy) === 1) {
      executeAction({ type: 'step', dir: [dx, dy] });
      return;
    }

    const next = rememberedBfsNextStep(state.tiles, state.player, [gx, gy]);
    if (next) {
      executeAction({ type: 'step', dir: [next[0] - px, next[1] - py] });
      return;
    }

    // Fallback cardinal step when destination isn't connected in chalkMemory
    const dir: Coord =
      Math.abs(dx) >= Math.abs(dy) ? [Math.sign(dx), 0] : [0, Math.sign(dy)];
    executeAction({ type: 'step', dir });
  }

  function handleManualReset(): void {
    echoAudio.unlock();
    if (params.mode === 'endless') {
      const shouldToast = state.turn > 0 || endlessFloor > 1;
      startFreshEndlessRun();
      if (shouldToast) {
        showToast('Started fresh Endless run (Floor 1).');
      }
      return;
    }
    const penalize =
      state.status === 'playing' && params.mode === 'daily' && state.turn > 0;
    restartCurrentSector(penalize);
    if (penalize) {
      showToast('Sector reset (+5 Daily penalty).');
    }
  }

  function toggleChimeMode(): void {
    if (state.status !== 'playing') return;
    if (state.chimes <= 0) {
      showToast('No chimes left this sector.');
      return;
    }
    setChimeMode(!chimeMode);
  }

  function handleKeyDown(event: KeyboardEvent): void {
    if (destroyed || !root.isConnected || root.closest('[inert]') || isSettingsModalOpen()) {
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (isEditableTarget(event.target)) return;

    const key = event.key;
    if (
      key === ' ' ||
      key === 'ArrowUp' ||
      key === 'ArrowDown' ||
      key === 'ArrowLeft' ||
      key === 'ArrowRight'
    ) {
      event.preventDefault();
    }

    if (event.repeat) return;

    if (resultBackdrop) {
      if (key === 'Tab') {
        const buttons = Array.from(
          resultBackdrop.querySelectorAll<HTMLButtonElement>('button:not([disabled])'),
        );
        event.preventDefault();
        if (buttons.length === 0) {
          resultBackdrop.querySelector<HTMLElement>('.ep-result-modal')?.focus({ preventScroll: true });
          return;
        }
        const active = document.activeElement;
        const idx = active instanceof HTMLButtonElement ? buttons.indexOf(active) : -1;
        const nextIdx =
          idx === -1
            ? event.shiftKey
              ? buttons.length - 1
              : 0
            : (idx + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length;
        buttons[nextIdx].focus({ preventScroll: true });
        return;
      }

      const targetBtn =
        event.target instanceof Element ? event.target.closest('button') : null;
      const isResultButton = Boolean(targetBtn && resultBackdrop.contains(targetBtn));

      if (key === 'Enter' && resultPrimaryAction && !isResultButton) {
        event.preventDefault();
        resultPrimaryAction();
      } else if ((key === 'r' || key === 'R') && resultRetryAction) {
        event.preventDefault();
        resultRetryAction();
      }
      return;
    }

    if (key === 'Escape') {
      event.preventDefault();
      if (legendOpen) {
        setLegendOpen(false);
      } else if (chimeMode) {
        setChimeMode(false);
      } else {
        ctx.openSettings();
      }
      return;
    }

    let dir: Coord | null = null;
    if (key === 'w' || key === 'W' || key === 'ArrowUp') dir = [0, -1];
    else if (key === 's' || key === 'S' || key === 'ArrowDown') dir = [0, 1];
    else if (key === 'a' || key === 'A' || key === 'ArrowLeft') dir = [-1, 0];
    else if (key === 'd' || key === 'D' || key === 'ArrowRight') dir = [1, 0];

    if (dir) {
      if (legendOpen) setLegendOpen(false);
      if (chimeMode) {
        setChimeMode(false);
        executeAction({ type: 'chime', dir, distance: 4 });
      } else {
        executeAction({ type: 'step', dir });
      }
      return;
    }

    if (key === ' ' || key === 'p' || key === 'P') {
      if (legendOpen) setLegendOpen(false);
      if (chimeMode) setChimeMode(false);
      executeAction({ type: 'ping' });
      return;
    }

    if (key === 'f' || key === 'F') {
      echoAudio.unlock();
      if (legendOpen) setLegendOpen(false);
      toggleChimeMode();
      return;
    }

    if (key === '.') {
      if (legendOpen) setLegendOpen(false);
      if (chimeMode) setChimeMode(false);
      executeAction({ type: 'wait' });
      return;
    }

    if (key === 'r' || key === 'R') {
      handleManualReset();
    }
  }

  function handleDocumentClick(event: MouseEvent): void {
    if (!legendOpen || destroyed) return;
    const target = event.target;
    if (
      target instanceof Node &&
      (legendPopover.contains(target) || legendBtn.contains(target))
    ) {
      return;
    }
    setLegendOpen(false);
  }

  // Bind UI controls
  backBtn.addEventListener('click', () => {
    echoAudio.unlock();
    void ctx.navigate(getBackRoute(params.mode));
  });

  legendBtn.addEventListener('click', () => {
    echoAudio.unlock();
    setLegendOpen(!legendOpen);
  });

  themeBtn.addEventListener('click', () => {
    echoAudio.unlock();
    const nextTheme: ResolvedTheme =
      resolveTheme(ctx.getSettings().theme) === 'dark' ? 'light' : 'dark';
    const updated = ctx.updateSettings({ theme: nextTheme });
    applyThemeToDom(updated);
    syncThemeButton();
  });

  settingsBtn.addEventListener('click', () => {
    echoAudio.unlock();
    setLegendOpen(false);
    ctx.openSettings();
  });

  pingBtn.addEventListener('click', () => {
    if (legendOpen) setLegendOpen(false);
    if (chimeMode) setChimeMode(false);
    executeAction({ type: 'ping' });
  });

  chimeBtn.addEventListener('click', () => {
    echoAudio.unlock();
    if (legendOpen) setLegendOpen(false);
    toggleChimeMode();
  });

  waitBtn.addEventListener('click', () => {
    if (legendOpen) setLegendOpen(false);
    if (chimeMode) setChimeMode(false);
    executeAction({ type: 'wait' });
  });

  resetBtn.addEventListener('click', () => {
    handleManualReset();
  });

  window.addEventListener('keydown', handleKeyDown);
  document.addEventListener('click', handleDocumentClick);

  const rootObserver =
    typeof MutationObserver !== 'undefined' && document.documentElement
      ? new MutationObserver(() => {
          if (destroyed) return;
          syncThemeButton();
          canvasCtrl.renderState(state);
        })
      : null;

  if (rootObserver) {
    rootObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-motion', 'data-contrast'],
    });
  }

  const hudResizeObserver =
    typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => updateHudInsets())
      : null;
  if (hudResizeObserver) {
    hudResizeObserver.observe(root);
    hudResizeObserver.observe(top);
    hudResizeObserver.observe(subRow);
    hudResizeObserver.observe(dockWrap);
    if (coachWrap) {
      hudResizeObserver.observe(coachWrap);
    }
  }

  // Initial sync & render
  setLegendOpen(false);
  syncThemeButton();
  canvasCtrl.renderState(state);
  syncHud();

  return {
    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      if (bounceSoundTimer !== null) {
        window.clearTimeout(bounceSoundTimer);
        bounceSoundTimer = null;
      }
      if (feedbackTimer !== null) {
        window.clearTimeout(feedbackTimer);
        feedbackTimer = null;
      }
      if (toastTimer !== null) {
        window.clearTimeout(toastTimer);
        toastTimer = null;
      }
      closeResultSheet();
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('click', handleDocumentClick);
      rootObserver?.disconnect();
      hudResizeObserver?.disconnect();
      canvasCtrl.destroy();
    },
  };
}
