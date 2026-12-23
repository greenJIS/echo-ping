import { echoAudio } from '../audio/synth';
import {
  CAMPAIGN_CHAPTERS,
  SECTORS_PER_CHAPTER,
  TOTAL_CAMPAIGN_SECTORS,
  getChapterForSector,
  getChapterSectors,
  type ChapterDef,
} from '../engine/levels';
import type { SectorDef } from '../engine/types';
import type { SaveState } from '../state/storage';
import type { AppContext } from '../ui/appContext';
import type { ScreenHandle } from '../ui/router';

const STYLE_ELEMENT_ID = 'echo-ping-sector-map-styles';
const SVG_NS = 'http://www.w3.org/2000/svg';
const LOCK_TOAST_MS = 2600;

function ensureStyles(): void {
  if (typeof document === 'undefined' || !document.head) return;
  if (document.getElementById(STYLE_ELEMENT_ID)) return;

  const style = document.createElement('style');
  style.id = STYLE_ELEMENT_ID;
  style.textContent = `
@keyframes ep-link-glow-pulse {
  0%, 100% {
    opacity: 0.42;
  }
  50% {
    opacity: 0.78;
  }
}

@keyframes ep-node-shake {
  0%, 100% { transform: translateX(0); }
  22% { transform: translateX(-5px); }
  45% { transform: translateX(5px); }
  68% { transform: translateX(-3px); }
  88% { transform: translateX(2px); }
}

.ep-map {
  position: relative;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background-color: var(--bg);
  background-image:
    radial-gradient(circle at 50% 24%, var(--sonar-soft), transparent 58%),
    radial-gradient(circle at 14% 88%, var(--moss-soft), transparent 52%);
  color: var(--text);
  transition:
    background-color var(--duration-theme) var(--ease-theme),
    color var(--duration-theme) var(--ease-theme);
}

.ep-map-header {
  position: relative;
  z-index: 10;
  flex-shrink: 0;
  padding:
    max(12px, var(--safe-top))
    max(12px, var(--safe-right))
    10px
    max(12px, var(--safe-left));
  border-bottom: 1px solid var(--border-glass-subtle);
  background-color: var(--surface-glass);
  backdrop-filter: blur(var(--blur-glass)) saturate(1.2);
  -webkit-backdrop-filter: blur(var(--blur-glass)) saturate(1.2);
  transition:
    background-color var(--duration-theme) var(--ease-theme),
    border-color var(--duration-theme) var(--ease-theme);
}

.ep-map-header-inner {
  width: min(1024px, 100%);
  margin-inline: auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

@media (min-width: 600px) {
  .ep-map-header-inner {
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
  }
}

.ep-map-back-btn {
  justify-self: start;
  padding: 0 11px;
  gap: 5px;
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  white-space: nowrap;
  flex-shrink: 0;
}

.ep-map-title {
  justify-self: center;
  margin: 0;
  font-family: var(--font-sans);
  font-size: 0.9375rem;
  font-weight: 700;
  letter-spacing: 0.14em;
  padding-inline-start: 0.14em;
  text-align: center;
  color: var(--text);
  white-space: nowrap;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ep-map-header-right {
  justify-self: end;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.ep-map-stars-pill {
  padding: 0 10px;
  gap: 5px;
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.03em;
  color: var(--text);
  white-space: nowrap;
  pointer-events: none;
}

.ep-map-stars-pill-icon {
  color: var(--chime);
  display: inline-flex;
  align-items: center;
}

.ep-map-settings-btn {
  width: var(--touch-min);
  height: var(--touch-min);
  padding: 0;
  flex-shrink: 0;
}

.ep-map-chapters {
  position: relative;
  z-index: 9;
  flex-shrink: 0;
  display: block;
  width: 100%;
  max-width: 100%;
  min-width: 0;
  overflow-x: auto;
  overflow-y: hidden;
  overscroll-behavior-x: contain;
  -webkit-overflow-scrolling: touch;
  scrollbar-width: thin;
  scrollbar-color: var(--border-glass) transparent;
  padding:
    8px
    max(12px, var(--safe-right))
    8px
    max(12px, var(--safe-left));
  border-bottom: 1px solid var(--border-glass-subtle);
  background-color: var(--surface-glass);
  backdrop-filter: blur(var(--blur-glass)) saturate(1.15);
  -webkit-backdrop-filter: blur(var(--blur-glass)) saturate(1.15);
  transition:
    background-color var(--duration-theme) var(--ease-theme),
    border-color var(--duration-theme) var(--ease-theme);
}

.ep-map-chapters-track {
  position: relative;
  display: flex;
  align-items: center;
  gap: 6px;
  width: max-content;
  margin-inline: auto;
}

.ep-map-chapter-thumb {
  position: absolute;
  top: 0;
  left: 0;
  height: 100%;
  border-radius: var(--radius-pill);
  background-color: var(--sonar-soft);
  border: 1px solid var(--sonar);
  box-shadow: 0 0 0 1px var(--sonar-soft), var(--shadow-glass);
  pointer-events: none;
  z-index: 0;
  opacity: 0;
  transition:
    transform 240ms var(--ease-spring),
    width 240ms var(--ease-spring),
    opacity 140ms ease,
    background-color var(--duration-theme) var(--ease-theme),
    border-color var(--duration-theme) var(--ease-theme);
}

.ep-map-chapters::-webkit-scrollbar {
  height: 4px;
}

.ep-map-chapters::-webkit-scrollbar-thumb {
  background-color: var(--border-glass);
  border-radius: 999px;
}

.ep-map-chapter-pill {
  position: relative;
  z-index: 1;
  flex: 0 0 auto;
  min-height: max(44px, var(--touch-min));
  min-width: max(44px, var(--touch-min));
  padding: 0 12px;
  font-family: var(--font-mono);
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  white-space: nowrap;
  color: var(--text);
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
}

.ep-map-chapter-pill[data-locked="true"] {
  opacity: 0.58;
  border-style: dashed;
  border-color: var(--border-glass-subtle);
  color: var(--text-muted);
}

.ep-map-chapter-pill[data-active="true"] {
  background-color: transparent;
  border-color: transparent;
  border-style: solid;
  color: var(--sonar);
  opacity: 1;
  box-shadow: none;
}

.ep-map-chapter-summary {
  flex-shrink: 0;
  width: 100%;
  max-width: 1120px;
  margin: 0 auto 18px;
  padding: 8px 14px;
  border-radius: var(--radius-lg);
  border: 1px solid var(--border-glass-subtle);
  background-color: var(--surface-glass);
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 0.6875rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  line-height: 1.45;
  text-align: center;
  color: var(--text-muted);
  overflow-wrap: anywhere;
  overflow: hidden;
  perspective: 650px;
  transition:
    background-color var(--duration-theme) var(--ease-theme),
    border-color var(--duration-theme) var(--ease-theme),
    color var(--duration-theme) var(--ease-theme);
}

.ep-map-chapter-summary-text {
  display: inline-block;
  max-width: 100%;
  backface-visibility: hidden;
  -webkit-backface-visibility: hidden;
}

.ep-map-scroll {
  flex: 1 1 auto;
  min-height: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  overflow-x: hidden;
  overscroll-behavior: contain;
  scrollbar-gutter: stable;
  -webkit-overflow-scrolling: touch;
  padding:
    16px
    max(16px, var(--safe-right))
    max(32px, calc(var(--safe-bottom) + 24px))
    max(16px, var(--safe-left));
}

.ep-map-graph {
  flex-shrink: 0;
  position: relative;
  width: 100%;
  max-width: 1120px;
  margin: 0 auto auto;
}

.ep-map-links {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  overflow: visible;
  z-index: 0;
}

.ep-link-glow {
  fill: none;
  stroke: var(--sonar-glow);
  stroke-width: 8;
  stroke-linecap: round;
  opacity: 0.55;
  animation: ep-link-glow-pulse 2.6s ease-in-out infinite;
}

.ep-link-glow--cleared {
  stroke: var(--exit-soft);
}

.ep-link-solid {
  fill: none;
  stroke: var(--sonar);
  stroke-width: 2.5;
  stroke-linecap: round;
  transition: stroke var(--duration-theme) var(--ease-theme);
}

.ep-link-solid--cleared {
  stroke: var(--exit);
}

.ep-link-dashed {
  fill: none;
  stroke: var(--text-muted);
  stroke-opacity: 0.42;
  stroke-width: 2;
  stroke-dasharray: 6 7;
  stroke-linecap: round;
  transition: stroke var(--duration-theme) var(--ease-theme);
}

.ep-map-nodes {
  position: relative;
  z-index: 1;
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 20px;
  max-width: 440px;
  margin-inline: auto;
}

.ep-map-node-item {
  position: relative;
  display: flex;
  width: min(86%, 296px);
}

.ep-map-node-item:nth-child(odd) {
  align-self: flex-start;
}

.ep-map-node-item:nth-child(even) {
  align-self: flex-end;
}

.ep-map-node {
  position: relative;
  width: 100%;
  min-height: 112px;
  padding: 13px 14px;
  border-radius: var(--radius-lg);
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 10px;
  text-align: left;
  background-color: var(--surface-glass-strong);
  border: 1.5px solid var(--border-glass);
  box-shadow: var(--shadow-glass);
  color: var(--text);
  backdrop-filter: blur(var(--blur-glass)) saturate(1.2);
  -webkit-backdrop-filter: blur(var(--blur-glass)) saturate(1.2);
  transition:
    background-color var(--duration-theme) var(--ease-theme),
    border-color var(--duration-theme) var(--ease-theme),
    color var(--duration-theme) var(--ease-theme),
    box-shadow var(--duration-theme) var(--ease-theme),
    transform var(--duration-press) var(--ease-spring),
    opacity 180ms ease;
}

.ep-map-node:hover:not([aria-disabled="true"]) {
  border-color: var(--sonar);
  transform: translateY(-2px);
}

.ep-map-node:active:not([aria-disabled="true"]) {
  transform: scale(0.97);
}

.ep-map-node[data-state="cleared"] {
  border-color: var(--exit);
  box-shadow: 0 0 0 1px var(--exit-soft), var(--shadow-glass);
}

.ep-map-node[data-state="current"] {
  border-color: var(--sonar);
  background-color: var(--surface-glass-strong);
  box-shadow: 0 0 0 2px var(--sonar-soft), 0 0 22px var(--sonar-soft), var(--shadow-glass);
}

.ep-map-node[data-state="locked"] {
  opacity: 0.62;
  border-style: dashed;
  border-color: var(--border-glass-subtle);
  background-color: var(--surface-glass);
  cursor: not-allowed;
}

.ep-map-node.is-locked-shake {
  animation: ep-node-shake 280ms ease;
}

.ep-map-node-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.ep-map-node-num {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 0.875rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: var(--sonar);
}

.ep-map-node[data-state="cleared"] .ep-map-node-num {
  color: var(--exit);
}

.ep-map-node[data-state="locked"] .ep-map-node-num {
  color: var(--text-muted);
}

.ep-map-node-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background-color: var(--sonar);
  box-shadow: 0 0 8px var(--sonar-glow);
}

.ep-map-badge {
  display: inline-flex;
  align-items: center;
  padding: 3px 7px;
  border-radius: var(--radius-pill);
  font-family: var(--font-mono);
  font-size: 0.625rem;
  font-weight: 700;
  letter-spacing: 0.07em;
  line-height: 1;
  white-space: nowrap;
  border: 1px solid var(--border-glass-subtle);
  background-color: var(--sonar-soft);
  color: var(--sonar);
}

.ep-map-badge[data-tone="moss"] {
  background-color: var(--moss-soft);
  color: var(--moss);
  border-color: var(--moss);
}

.ep-map-badge[data-tone="glass"] {
  background-color: var(--glass-soft);
  color: var(--glass);
  border-color: var(--glass);
}

.ep-map-badge[data-tone="chime"] {
  background-color: var(--chime-soft);
  color: var(--chime);
  border-color: var(--chime);
}

.ep-map-badge[data-tone="hunter"] {
  background-color: var(--hunter-soft);
  color: var(--hunter);
  border-color: var(--hunter);
}

.ep-map-node[data-state="locked"] .ep-map-badge {
  color: var(--text-muted);
  border-color: var(--border-glass-subtle);
  background-color: transparent;
}

.ep-map-node-name {
  font-size: 0.9375rem;
  font-weight: 700;
  line-height: 1.25;
  color: var(--text);
}

.ep-map-node[data-state="locked"] .ep-map-node-name {
  color: var(--text-muted);
}

.ep-map-node-bottom {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.ep-map-node-stars {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  color: var(--chime);
}

.ep-map-star-empty {
  color: var(--text-muted);
  opacity: 0.45;
}

.ep-map-node-lock {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-family: var(--font-mono);
  font-size: 0.625rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  color: var(--text-muted);
}

.ep-map-node-score {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 0.6875rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: var(--text-muted);
  white-space: nowrap;
}

.ep-map-node[data-state="cleared"] .ep-map-node-score {
  color: var(--text);
}

.ep-map-chapter-tag {
  position: absolute;
  top: -10px;
  left: 12px;
  z-index: 2;
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  font-family: var(--font-mono);
  font-size: 0.5625rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  line-height: 1.2;
  white-space: nowrap;
  color: var(--sonar);
  background-color: var(--bg);
  border: 1px solid var(--border-glass);
  pointer-events: none;
  transition:
    background-color var(--duration-theme) var(--ease-theme),
    border-color var(--duration-theme) var(--ease-theme),
    color var(--duration-theme) var(--ease-theme);
}

.ep-map-node[data-state="locked"] .ep-map-chapter-tag {
  color: var(--text-muted);
  border-color: var(--border-glass-subtle);
}

.ep-map-toast {
  position: absolute;
  left: 50%;
  bottom: max(16px, var(--safe-bottom));
  transform: translateX(-50%) translateY(8px);
  z-index: 20;
  max-width: calc(100% - 24px);
  padding: 10px 16px;
  border-radius: var(--radius-pill);
  background-color: var(--surface-glass-strong);
  border: 1px solid var(--border-glass);
  box-shadow: var(--shadow-modal);
  font-family: var(--font-mono);
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.03em;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: none;
  opacity: 0;
  backdrop-filter: blur(var(--blur-glass));
  -webkit-backdrop-filter: blur(var(--blur-glass));
  transition: opacity 180ms ease, transform 180ms var(--ease-spring);
}

.ep-map-toast[data-visible="true"] {
  opacity: 1;
  transform: translateX(-50%) translateY(0);
}

@media (min-width: 900px) {
  .ep-map-header {
    padding:
      max(14px, var(--safe-top))
      max(20px, var(--safe-right))
      12px
      max(20px, var(--safe-left));
  }

  .ep-map-chapters {
    padding:
      8px
      max(20px, var(--safe-right))
      8px
      max(20px, var(--safe-left));
  }

  .ep-map-chapter-summary {
    margin-bottom: 22px;
    font-size: 0.75rem;
  }

  .ep-map-title {
    font-size: 1rem;
  }

  .ep-map-nodes {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    grid-auto-rows: auto;
    column-gap: clamp(16px, 2.4vw, 32px);
    row-gap: clamp(36px, 5vh, 58px);
    max-width: none;
    align-items: stretch;
  }

  .ep-map-node-item {
    width: 100%;
    align-self: stretch !important;
    grid-row: var(--ep-grid-row, auto);
    grid-column: var(--ep-grid-col, auto);
  }

  .ep-map-node {
    min-height: 122px;
    padding: 14px 14px;
  }
}

@media (max-width: 390px) {
  .ep-map-header {
    gap: 4px;
  }

  .ep-map-back-btn {
    padding: 0 8px;
    font-size: 0.6875rem;
  }

  .ep-map-title {
    font-size: 0.8125rem;
    letter-spacing: 0.09em;
    padding-inline-start: 0.09em;
  }

  .ep-map-stars-pill {
    padding: 0 7px;
    gap: 4px;
    font-size: 0.66rem;
  }
}

@media (max-width: 360px) {
  .ep-map-header {
    gap: 4px;
  }

  .ep-map-back-btn {
    width: var(--touch-min);
    height: var(--touch-min);
    padding: 0;
  }

  .ep-map-back-btn span {
    display: none;
  }

  .ep-map-stars-pill {
    padding: 0 7px;
  }
}

@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  .ep-map-header,
  .ep-map-chapters,
  .ep-map-chapter-summary,
  .ep-map-node,
  .ep-map-toast {
    background-color: var(--surface-glass-solid);
  }
}

@keyframes ep-chapter-enter-next {
  0% {
    opacity: 0;
    transform: translateX(24px);
  }
  100% {
    opacity: 1;
    transform: translateX(0);
  }
}

@keyframes ep-chapter-enter-prev {
  0% {
    opacity: 0;
    transform: translateX(-24px);
  }
  100% {
    opacity: 1;
    transform: translateX(0);
  }
}

@keyframes ep-summary-flip-down {
  0% {
    opacity: 0;
    transform: perspective(700px) rotateX(78deg) translateY(-4px);
  }
  58% {
    opacity: 1;
    transform: perspective(700px) rotateX(-10deg) translateY(0);
  }
  100% {
    opacity: 1;
    transform: perspective(700px) rotateX(0deg);
  }
}

@keyframes ep-summary-flip-up {
  0% {
    opacity: 0;
    transform: perspective(700px) rotateX(-78deg) translateY(4px);
  }
  58% {
    opacity: 1;
    transform: perspective(700px) rotateX(10deg) translateY(0);
  }
  100% {
    opacity: 1;
    transform: perspective(700px) rotateX(0deg);
  }
}

@keyframes ep-pill-activate {
  0% {
    transform: scale(0.92);
  }
  55% {
    transform: scale(1.06);
  }
  100% {
    transform: scale(1);
  }
}

@keyframes ep-chapter-fade {
  0% {
    opacity: 0;
  }
  100% {
    opacity: 1;
  }
}

.ep-map-graph.is-chapter-next {
  animation: ep-chapter-enter-next 240ms var(--ease-spring) both;
}

.ep-map-graph.is-chapter-prev {
  animation: ep-chapter-enter-prev 240ms var(--ease-spring) both;
}

.ep-map-chapter-summary-text.is-summary-flip-down {
  transform-origin: 50% 0%;
  animation: ep-summary-flip-down 300ms var(--ease-spring) both;
}

.ep-map-chapter-summary-text.is-summary-flip-up {
  transform-origin: 50% 100%;
  animation: ep-summary-flip-up 300ms var(--ease-spring) both;
}

.ep-map-chapter-pill.is-pill-activating {
  animation: ep-pill-activate 220ms var(--ease-spring) both;
}

:root[data-motion="reduced"] .ep-link-glow,
:root[data-motion="reduced"] .ep-map-node.is-locked-shake,
:root[data-motion="reduced"] .ep-map-chapter-pill.is-pill-activating {
  animation: none;
}

:root[data-motion="reduced"] .ep-map-chapter-thumb {
  transition:
    opacity 120ms ease,
    background-color var(--duration-theme) var(--ease-theme),
    border-color var(--duration-theme) var(--ease-theme);
}

:root[data-motion="reduced"] .ep-map-graph.is-chapter-next,
:root[data-motion="reduced"] .ep-map-graph.is-chapter-prev,
:root[data-motion="reduced"] .ep-map-chapter-summary-text.is-summary-flip-down,
:root[data-motion="reduced"] .ep-map-chapter-summary-text.is-summary-flip-up {
  animation: ep-chapter-fade 120ms ease both;
}

:root[data-motion="reduced"] .ep-map-node:hover:not([aria-disabled="true"]),
:root[data-motion="reduced"] .ep-map-node:active:not([aria-disabled="true"]) {
  transform: none;
}

:root[data-motion="reduced"] .ep-map-toast {
  transition: opacity 120ms ease;
  transform: translateX(-50%);
}

@media (prefers-reduced-motion: reduce) {
  :root:not([data-motion="full"]) .ep-link-glow,
  :root:not([data-motion="full"]) .ep-map-node.is-locked-shake,
  :root:not([data-motion="full"]) .ep-map-chapter-pill.is-pill-activating {
    animation: none;
  }

  :root:not([data-motion="full"]) .ep-map-chapter-thumb {
    transition:
      opacity 120ms ease,
      background-color var(--duration-theme) var(--ease-theme),
      border-color var(--duration-theme) var(--ease-theme);
  }

  :root:not([data-motion="full"]) .ep-map-graph.is-chapter-next,
  :root:not([data-motion="full"]) .ep-map-graph.is-chapter-prev,
  :root:not([data-motion="full"]) .ep-map-chapter-summary-text.is-summary-flip-down,
  :root:not([data-motion="full"]) .ep-map-chapter-summary-text.is-summary-flip-up {
    animation: ep-chapter-fade 120ms ease both;
  }

  :root:not([data-motion="full"]) .ep-map-node:hover:not([aria-disabled="true"]),
  :root:not([data-motion="full"]) .ep-map-node:active:not([aria-disabled="true"]) {
    transform: none;
  }

  :root:not([data-motion="full"]) .ep-map-toast {
    transition: opacity 120ms ease;
    transform: translateX(-50%);
  }
}

@media (forced-colors: active) {
  .ep-map-chapter-thumb {
    display: none;
  }

  .ep-map-chapter-pill[data-active="true"] {
    border: 2px solid Highlight;
  }

  .ep-map-node {
    border: 1px solid CanvasText;
    background-color: Canvas;
    color: CanvasText;
  }

  .ep-map-node[data-state="current"] {
    border: 2px solid Highlight;
  }

  .ep-link-solid,
  .ep-link-dashed {
    stroke: CanvasText;
  }

  .ep-link-glow {
    display: none;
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

function createStarIcon(filled: boolean, size = 14): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', filled ? 'currentColor' : 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  if (!filled) {
    svg.classList.add('ep-map-star-empty');
  }

  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute(
    'd',
    'M12 2.75l2.85 5.77 6.37.93-4.61 4.49 1.09 6.35L12 17.29l-5.7 3 1.09-6.35L2.78 9.45l6.37-.93L12 2.75z',
  );
  svg.appendChild(path);
  return svg;
}

const BACK_PATHS = ['m15 18-6-6 6-6'];
const LOCK_PATHS = [
  'M7 11V7a5 5 0 0 1 10 0v4',
  'M5 11h14a1 1 0 0 1 1 1v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a1 1 0 0 1 1-1Z',
];
const GEAR_PATHS = [
  'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z',
];

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function getBadgeTone(badge: string): string {
  switch (badge) {
    case 'MOSS':
      return 'moss';
    case 'GLASS':
      return 'glass';
    case 'CHIME':
      return 'chime';
    case 'HUNTERS':
    case 'GAUNTLET':
      return 'hunter';
    default:
      return 'sonar';
  }
}

function buildConnectorPath(ax: number, ay: number, bx: number, by: number): string {
  const isDesktopGrid =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(min-width: 900px)').matches
      : Math.abs(bx - ax) >= Math.abs(by - ay) * 1.4;
  const dx = bx - ax;
  const dy = by - ay;
  if (isDesktopGrid && Math.abs(dx) >= Math.abs(dy)) {
    const midX = (ax + bx) / 2;
    return `M ${ax.toFixed(1)} ${ay.toFixed(1)} C ${midX.toFixed(1)} ${ay.toFixed(1)}, ${midX.toFixed(1)} ${by.toFixed(1)}, ${bx.toFixed(1)} ${by.toFixed(1)}`;
  }
  const midY = (ay + by) / 2;
  return `M ${ax.toFixed(1)} ${ay.toFixed(1)} C ${ax.toFixed(1)} ${midY.toFixed(1)}, ${bx.toFixed(1)} ${midY.toFixed(1)}, ${bx.toFixed(1)} ${by.toFixed(1)}`;
}

function countTotalCampaignStars(save: SaveState): number {
  let total = 0;
  for (const [id, stars] of Object.entries(save.sectorStars)) {
    if (!stars) continue;
    const match = /^sector-(\d+)$/.exec(id);
    if (!match) continue;
    const index = Number(match[1]);
    if (index >= 1 && index <= TOTAL_CAMPAIGN_SECTORS && `sector-${pad2(index)}` === id) {
      total += stars;
    }
  }
  return total;
}

function scrollPillIntoView(pill: HTMLButtonElement): void {
  if (typeof pill.scrollIntoView !== 'function') return;
  const reduced =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false;
  pill.scrollIntoView({
    behavior: reduced ? 'auto' : 'smooth',
    block: 'nearest',
    inline: 'center',
  });
}

interface NodeRefs {
  sector: SectorDef;
  button: HTMLButtonElement;
  dotEl: HTMLElement;
  bottomLeft: HTMLElement;
  scoreEl: HTMLElement;
}

interface ChapterPillRef {
  chapter: ChapterDef;
  button: HTMLButtonElement;
}

export function mountSectorMapScreen(container: HTMLElement, ctx: AppContext): ScreenHandle {
  ensureStyles();

  let destroyed = false;
  let linkRafId: number | null = null;
  let pillRafId: number | null = null;
  let toastTimer: number | null = null;
  let activeChapterIndex = getChapterForSector(
    Math.min(ctx.getSave().unlockedIndex, TOTAL_CAMPAIGN_SECTORS),
  ).index;

  const root = document.createElement('div');
  root.className = 'ep-map';

  // Header glass bar
  const header = document.createElement('header');
  header.className = 'ep-map-header';
  const headerInner = document.createElement('div');
  headerInner.className = 'ep-map-header-inner';
  header.appendChild(headerInner);

  const backBtn = document.createElement('button');
  backBtn.type = 'button';
  backBtn.className = 'glass-pill ep-map-back-btn';
  backBtn.setAttribute('aria-label', 'Back to home');
  backBtn.append(createSvgIcon(BACK_PATHS, 15));
  const backLabel = document.createElement('span');
  backLabel.textContent = 'HOME';
  backBtn.append(backLabel);

  const title = document.createElement('h1');
  title.className = 'ep-map-title';
  title.textContent = 'SECTORS';

  const rightCluster = document.createElement('div');
  rightCluster.className = 'ep-map-header-right';

  const starsPill = document.createElement('div');
  starsPill.className = 'glass-pill ep-map-stars-pill mono tabular-nums';
  const starsPillIcon = document.createElement('span');
  starsPillIcon.className = 'ep-map-stars-pill-icon';
  starsPillIcon.appendChild(createStarIcon(true, 13));
  const starsPillText = document.createElement('span');
  const starsPillSr = document.createElement('span');
  starsPillSr.className = 'sr-only';
  starsPillSr.textContent = ' stars earned';
  starsPill.append(starsPillIcon, starsPillText, starsPillSr);

  const settingsBtn = document.createElement('button');
  settingsBtn.type = 'button';
  settingsBtn.className = 'glass-pill ep-map-settings-btn';
  settingsBtn.setAttribute('aria-label', 'Open settings');
  settingsBtn.appendChild(createSvgIcon(GEAR_PATHS, 18));

  rightCluster.append(starsPill, settingsBtn);
  headerInner.append(backBtn, title, rightCluster);

  // Horizontal scrollable chapter selector strip
  const chapterNav = document.createElement('nav');
  chapterNav.className = 'ep-map-chapters';
  chapterNav.setAttribute('aria-label', 'Campaign chapters');

  const chapterTrack = document.createElement('div');
  chapterTrack.className = 'ep-map-chapters-track';
  const chapterThumb = document.createElement('span');
  chapterThumb.className = 'ep-map-chapter-thumb';
  chapterThumb.setAttribute('aria-hidden', 'true');
  chapterTrack.appendChild(chapterThumb);
  chapterNav.appendChild(chapterTrack);

  function positionChapterThumb(pill: HTMLButtonElement | null, animate: boolean): void {
    if (!pill) {
      chapterThumb.style.opacity = '0';
      return;
    }
    const width = pill.offsetWidth;
    const left = pill.offsetLeft;
    if (width <= 0) {
      chapterThumb.style.opacity = '0';
      return;
    }
    const prevTransition = chapterThumb.style.transition;
    if (!animate) {
      chapterThumb.style.transition = 'none';
    }
    chapterThumb.style.width = `${width}px`;
    chapterThumb.style.transform = `translateX(${left}px)`;
    chapterThumb.style.opacity = '1';
    if (!animate) {
      void chapterThumb.offsetWidth;
      chapterThumb.style.transition = prevTransition;
    }
  }

  const chapterPills: ChapterPillRef[] = [];

  for (const chapter of CAMPAIGN_CHAPTERS) {
    const pill = document.createElement('button');
    pill.type = 'button';
    pill.className = 'glass-pill ep-map-chapter-pill';
    pill.textContent = chapter.roman;
    pill.setAttribute(
      'aria-label',
      `Chapter ${chapter.roman}: Sectors ${pad2(chapter.startSector)}–${pad2(chapter.endSector)}`,
    );
    pill.addEventListener('click', () => {
      echoAudio.unlock();
      if (activeChapterIndex === chapter.index) {
        scrollPillIntoView(pill);
        return;
      }
      activeChapterIndex = chapter.index;
      scrollWrap.scrollTop = 0;
      renderChapterView(ctx.getSave(), true);
    });
    chapterPills.push({ chapter, button: pill });
    chapterTrack.appendChild(pill);
  }

  // Scroll container inside overflow:hidden .screen-layer
  const scrollWrap = document.createElement('main');
  scrollWrap.className = 'ep-map-scroll';

  const chapterSummary = document.createElement('div');
  chapterSummary.className = 'ep-map-chapter-summary';
  chapterSummary.setAttribute('role', 'status');
  chapterSummary.setAttribute('aria-live', 'polite');
  const chapterSummaryText = document.createElement('span');
  chapterSummaryText.className = 'ep-map-chapter-summary-text';
  chapterSummary.appendChild(chapterSummaryText);

  const graph = document.createElement('div');
  graph.className = 'ep-map-graph';

  const linksSvg = document.createElementNS(SVG_NS, 'svg');
  linksSvg.classList.add('ep-map-links');
  linksSvg.setAttribute('aria-hidden', 'true');

  const nodeList = document.createElement('ol');
  nodeList.className = 'ep-map-nodes';
  nodeList.setAttribute('role', 'list');

  // Locked-node status feedback toast
  const toast = document.createElement('div');
  toast.className = 'ep-map-toast';
  toast.setAttribute('role', 'status');
  toast.setAttribute('aria-live', 'polite');
  toast.dataset.visible = 'false';

  function showLockHint(sector: SectorDef): void {
    const prevIndex = Math.max(1, sector.index - 1);
    toast.textContent = `SECTOR ${pad2(sector.index)} LOCKED · CLEAR ${pad2(prevIndex)}`;
    toast.dataset.visible = 'true';
    if (toastTimer !== null) {
      window.clearTimeout(toastTimer);
    }
    toastTimer = window.setTimeout(() => {
      toastTimer = null;
      toast.dataset.visible = 'false';
    }, LOCK_TOAST_MS);
  }

  let nodeRefs: NodeRefs[] = [];
  let renderedChapterIndex = -1;

  function buildChapterNodes(chapter: ChapterDef): void {
    nodeList.textContent = '';
    nodeRefs = [];
    nodeList.setAttribute(
      'aria-label',
      `Chapter ${chapter.roman} sectors ${pad2(chapter.startSector)} to ${pad2(chapter.endSector)}`,
    );

    const sectors = getChapterSectors(chapter.index);

    for (const sector of sectors) {
      const slot = sector.index - chapter.startSector;
      const gridRow = Math.floor(slot / 5) + 1;
      const posInRow = slot % 5;
      const gridCol = gridRow % 2 === 1 ? posInRow + 1 : 5 - posInRow;

      const li = document.createElement('li');
      li.className = 'ep-map-node-item';
      li.dataset.sectorIndex = String(sector.index);
      li.style.setProperty('--ep-grid-row', String(gridRow));
      li.style.setProperty('--ep-grid-col', String(gridCol));

      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'ep-map-node';
      button.dataset.sectorId = sector.id;

      if (slot === 0) {
        const chapterTag = document.createElement('span');
        chapterTag.className = 'ep-map-chapter-tag';
        chapterTag.setAttribute('aria-hidden', 'true');
        chapterTag.textContent = `CH ${chapter.roman}`;
        button.appendChild(chapterTag);
      }

      const topRow = document.createElement('div');
      topRow.className = 'ep-map-node-top';

      const numEl = document.createElement('span');
      numEl.className = 'ep-map-node-num';
      const dotEl = document.createElement('span');
      dotEl.className = 'ep-map-node-dot';
      dotEl.setAttribute('aria-hidden', 'true');
      numEl.append(document.createTextNode(pad2(sector.index)), dotEl);

      const badgeEl = document.createElement('span');
      badgeEl.className = 'ep-map-badge';
      badgeEl.dataset.tone = getBadgeTone(sector.badge);
      badgeEl.textContent = sector.badge;

      topRow.append(numEl, badgeEl);

      const nameEl = document.createElement('div');
      nameEl.className = 'ep-map-node-name';
      nameEl.textContent = sector.name;

      const bottomRow = document.createElement('div');
      bottomRow.className = 'ep-map-node-bottom';

      const bottomLeft = document.createElement('div');
      bottomLeft.className = 'ep-map-node-stars';

      const scoreEl = document.createElement('span');
      scoreEl.className = 'ep-map-node-score';

      bottomRow.append(bottomLeft, scoreEl);
      button.append(topRow, nameEl, bottomRow);

      button.addEventListener('click', () => {
        echoAudio.unlock();
        const save = ctx.getSave();
        if (sector.index > save.unlockedIndex) {
          echoAudio.playWallBump();
          button.classList.remove('is-locked-shake');
          void button.offsetWidth;
          button.classList.add('is-locked-shake');
          showLockHint(sector);
          return;
        }
        void ctx.launchGame({ mode: 'campaign', sectorId: sector.id });
      });

      nodeRefs.push({ sector, button, dotEl, bottomLeft, scoreEl });
      li.appendChild(button);
      nodeList.appendChild(li);
    }

    renderedChapterIndex = chapter.index;
  }

  graph.append(linksSvg, nodeList);
  scrollWrap.append(chapterSummary, graph);
  root.append(header, chapterNav, scrollWrap, toast);
  container.appendChild(root);

  function renderLinks(save: SaveState): void {
    if (destroyed) return;
    const graphRect = graph.getBoundingClientRect();
    if (graphRect.width <= 0 || graphRect.height <= 0) return;

    linksSvg.setAttribute(
      'viewBox',
      `0 0 ${graphRect.width.toFixed(1)} ${graphRect.height.toFixed(1)}`,
    );
    linksSvg.textContent = '';

    for (let i = 0; i < nodeRefs.length - 1; i++) {
      const a = nodeRefs[i];
      const b = nodeRefs[i + 1];
      const aRect = a.button.getBoundingClientRect();
      const bRect = b.button.getBoundingClientRect();

      const ax = aRect.left - graphRect.left + aRect.width / 2;
      const ay = aRect.top - graphRect.top + aRect.height / 2;
      const bx = bRect.left - graphRect.left + bRect.width / 2;
      const by = bRect.top - graphRect.top + bRect.height / 2;

      const d = buildConnectorPath(ax, ay, bx, by);
      const nextUnlocked = b.sector.index <= save.unlockedIndex;
      const bothCleared =
        Boolean(save.sectorStars[a.sector.id]) && Boolean(save.sectorStars[b.sector.id]);

      if (nextUnlocked) {
        const glow = document.createElementNS(SVG_NS, 'path');
        glow.setAttribute('d', d);
        glow.classList.add('ep-link-glow');
        if (bothCleared) {
          glow.classList.add('ep-link-glow--cleared');
        }
        linksSvg.appendChild(glow);

        const core = document.createElementNS(SVG_NS, 'path');
        core.setAttribute('d', d);
        core.classList.add('ep-link-solid');
        if (bothCleared) {
          core.classList.add('ep-link-solid--cleared');
        }
        linksSvg.appendChild(core);
      } else {
        const lockedPath = document.createElementNS(SVG_NS, 'path');
        lockedPath.setAttribute('d', d);
        lockedPath.classList.add('ep-link-dashed');
        linksSvg.appendChild(lockedPath);
      }
    }
  }

  function scheduleRenderLinks(): void {
    if (destroyed || linkRafId !== null) return;
    linkRafId = requestAnimationFrame(() => {
      linkRafId = null;
      if (destroyed) return;
      renderLinks(ctx.getSave());
    });
  }

  function triggerChapterTransition(direction: 'next' | 'prev', pill: HTMLButtonElement | null): void {
    graph.classList.remove('is-chapter-next', 'is-chapter-prev');
    chapterSummaryText.classList.remove('is-summary-flip-down', 'is-summary-flip-up');
    for (const ref of chapterPills) {
      ref.button.classList.remove('is-pill-activating');
    }
    void graph.offsetWidth;
    graph.classList.add(direction === 'next' ? 'is-chapter-next' : 'is-chapter-prev');
    chapterSummaryText.classList.add(
      direction === 'next' ? 'is-summary-flip-down' : 'is-summary-flip-up',
    );
    if (pill) {
      pill.classList.add('is-pill-activating');
    }
  }

  function renderChapterView(save: SaveState, shouldScrollPill = false): void {
    const chapter = CAMPAIGN_CHAPTERS[activeChapterIndex - 1] ?? CAMPAIGN_CHAPTERS[0];
    const prevRendered = renderedChapterIndex;
    const chapterChanged = prevRendered > 0 && prevRendered !== chapter.index;
    if (prevRendered !== chapter.index) {
      buildChapterNodes(chapter);
    }

    let activePill: HTMLButtonElement | null = null;
    for (const ref of chapterPills) {
      const isActive = ref.chapter.index === chapter.index;
      const isLocked = ref.chapter.startSector > save.unlockedIndex;
      ref.button.dataset.active = String(isActive);
      ref.button.dataset.locked = String(isLocked);
      ref.button.setAttribute('aria-pressed', String(isActive));
      if (isActive) {
        activePill = ref.button;
      }
    }

    if (chapterChanged) {
      triggerChapterTransition(chapter.index > prevRendered ? 'next' : 'prev', activePill);
    }
    positionChapterThumb(activePill, chapterChanged);

    if (shouldScrollPill && activePill) {
      scrollPillIntoView(activePill);
    }

    let chapterStars = 0;

    for (const ref of nodeRefs) {
      const { sector, button, dotEl, bottomLeft, scoreEl } = ref;
      const locked = sector.index > save.unlockedIndex;
      const stars = save.sectorStars[sector.id] ?? 0;
      const bestScore = save.sectorBestScore[sector.id];
      chapterStars += stars;

      const state = locked ? 'locked' : stars > 0 ? 'cleared' : 'current';
      button.dataset.state = state;

      if (locked) {
        button.setAttribute('aria-disabled', 'true');
        button.setAttribute(
          'aria-label',
          `Sector ${pad2(sector.index)}: ${sector.name}, ${sector.badge}. Locked.`,
        );
      } else {
        button.removeAttribute('aria-disabled');
        const scoreText =
          bestScore !== undefined ? `Best score ${bestScore}.` : `Par ${sector.par3}.`;
        button.setAttribute(
          'aria-label',
          `Play Sector ${pad2(sector.index)}: ${sector.name}, ${sector.badge}. ${stars} of 3 stars. ${scoreText}`,
        );
      }

      dotEl.style.display = state === 'current' ? '' : 'none';
      bottomLeft.textContent = '';

      if (locked) {
        bottomLeft.className = 'ep-map-node-lock';
        bottomLeft.append(createSvgIcon(LOCK_PATHS, 13), document.createTextNode('LOCKED'));
        scoreEl.textContent = '—';
        scoreEl.removeAttribute('title');
      } else {
        bottomLeft.className = 'ep-map-node-stars';
        for (let s = 1; s <= 3; s++) {
          bottomLeft.appendChild(createStarIcon(s <= stars, 14));
        }
        if (bestScore !== undefined) {
          scoreEl.textContent = `BEST ${bestScore}`;
          scoreEl.setAttribute('title', 'Best score (Steps + Pings × 2)');
        } else {
          scoreEl.textContent = `PAR ${sector.par3}`;
          scoreEl.setAttribute('title', '3-star par score (Steps + Pings × 2)');
        }
      }
    }

    const totalStars = countTotalCampaignStars(save);
    const maxStars = TOTAL_CAMPAIGN_SECTORS * 3;
    const maxChapterStars = SECTORS_PER_CHAPTER * 3;
    starsPillText.textContent = `${totalStars} / ${maxStars}`;
    chapterSummaryText.textContent =
      `CH ${chapter.roman} · ${chapter.title} · SECTORS ${pad2(chapter.startSector)}–${pad2(chapter.endSector)} · ★ ${chapterStars} / ${maxChapterStars}`;
    scheduleRenderLinks();
  }

  backBtn.addEventListener('click', () => {
    echoAudio.unlock();
    void ctx.navigate('home');
  });

  settingsBtn.addEventListener('click', () => {
    echoAudio.unlock();
    ctx.openSettings();
  });

  renderChapterView(ctx.getSave(), false);
  pillRafId = requestAnimationFrame(() => {
    pillRafId = null;
    if (destroyed) return;
    const currentPill = chapterPills[activeChapterIndex - 1]?.button ?? null;
    positionChapterThumb(currentPill, false);
    if (currentPill) {
      scrollPillIntoView(currentPill);
    }
  });

  function handleResize(): void {
    scheduleRenderLinks();
    positionChapterThumb(chapterPills[activeChapterIndex - 1]?.button ?? null, false);
  }

  const resizeObserver =
    typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => handleResize()) : null;
  if (resizeObserver) {
    resizeObserver.observe(graph);
    resizeObserver.observe(chapterTrack);
  } else {
    window.addEventListener('resize', handleResize);
  }

  if (typeof document !== 'undefined' && 'fonts' in document && document.fonts?.ready) {
    document.fonts.ready.then(
      () => handleResize(),
      () => {},
    );
  }

  let modalWasOpen = Boolean(document.querySelector('[data-settings-backdrop="true"]'));
  const bodyObserver =
    typeof MutationObserver !== 'undefined' && document.body
      ? new MutationObserver(() => {
          if (destroyed) return;
          const modalOpen = Boolean(document.querySelector('[data-settings-backdrop="true"]'));
          if (modalWasOpen && !modalOpen) {
            renderChapterView(ctx.refreshSave(), false);
          }
          modalWasOpen = modalOpen;
        })
      : null;

  if (bodyObserver) {
    bodyObserver.observe(document.body, { childList: true });
  }

  function onDocumentClick(event: MouseEvent): void {
    if (destroyed) return;
    const target = event.target;
    if (target instanceof Element && target.closest('[data-settings-backdrop="true"]')) {
      queueMicrotask(() => {
        if (!destroyed) {
          renderChapterView(ctx.refreshSave(), false);
        }
      });
    }
  }

  document.addEventListener('click', onDocumentClick);

  return {
    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      if (linkRafId !== null) {
        cancelAnimationFrame(linkRafId);
        linkRafId = null;
      }
      if (pillRafId !== null) {
        cancelAnimationFrame(pillRafId);
        pillRafId = null;
      }
      if (toastTimer !== null) {
        window.clearTimeout(toastTimer);
        toastTimer = null;
      }
      if (resizeObserver) {
        resizeObserver.disconnect();
      } else {
        window.removeEventListener('resize', handleResize);
      }
      bodyObserver?.disconnect();
      document.removeEventListener('click', onDocumentClick);
    },
  };
}
