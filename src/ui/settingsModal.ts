import { echoAudio } from '../audio/synth';
import {
  loadSettings,
  resetSaveData,
  saveSettings,
  type MotionPref,
  type SettingsState,
  type ThemePref,
} from '../state/storage';
import { applyThemeToDom, resolveReducedMotion } from '../state/theme';

export interface SettingsModalContext {
  onSettingsChange: (s: SettingsState) => void;
  onReplayTutorial: () => void;
  onResetProgress: () => void;
}

export interface SettingsModalHandle {
  close(): void;
}

interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

interface SegmentedControl<T extends string> {
  root: HTMLElement;
  setValue(value: T, animate: boolean): void;
  reposition(animate: boolean): void;
}

interface ToggleControl {
  button: HTMLButtonElement;
  setChecked(checked: boolean): void;
}

interface ActiveModalInstance {
  ctx: SettingsModalContext;
  handle: SettingsModalHandle;
  modal: HTMLElement;
  previousFocus: HTMLElement | null;
  isClosing: () => boolean;
  finalizeNow: () => void;
}

const STYLE_ELEMENT_ID = 'echo-ping-settings-modal-styles';
const TITLE_ID = 'echo-ping-settings-title';
const RESET_CONFIRM_TIMEOUT_MS = 3000;
const EXIT_DURATION_MS = 220;
const EXIT_REDUCED_DURATION_MS = 120;
const EXIT_FALLBACK_PAD_MS = 50;

const THEME_OPTIONS: ReadonlyArray<SegmentedOption<ThemePref>> = [
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' },
  { value: 'system', label: 'System' },
];

const MOTION_OPTIONS: ReadonlyArray<SegmentedOption<MotionPref>> = [
  { value: 'system', label: 'System' },
  { value: 'full', label: 'Full' },
  { value: 'reduced', label: 'Reduced' },
];

const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'a[href]',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

let activeModal: ActiveModalInstance | null = null;
let idCounter = 0;

function nextId(prefix: string): string {
  idCounter += 1;
  return `ep-settings-${prefix}-${idCounter}`;
}

function ensureStyles(): void {
  if (typeof document === 'undefined' || !document.head) return;
  if (document.getElementById(STYLE_ELEMENT_ID)) return;

  const style = document.createElement('style');
  style.id = STYLE_ELEMENT_ID;
  style.textContent = `
@keyframes ep-backdrop-exit {
  0% { opacity: 1; }
  100% { opacity: 0; }
}

@keyframes ep-modal-exit {
  0% {
    opacity: 1;
    transform: scale(1);
  }
  100% {
    opacity: 0;
    transform: scale(0.96);
  }
}

.ep-backdrop-exit {
  animation: ep-backdrop-exit ${EXIT_DURATION_MS}ms var(--ease-theme) forwards;
}

.ep-modal-exit {
  animation: ep-modal-exit ${EXIT_DURATION_MS}ms var(--ease-spring) forwards;
}

.ep-settings-modal {
  padding: 20px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.ep-settings-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.ep-settings-title {
  margin: 0;
  font-family: var(--font-sans);
  font-size: 1.25rem;
  font-weight: 700;
  letter-spacing: -0.01em;
  line-height: 1.2;
  color: var(--text);
}

.ep-settings-close {
  width: var(--touch-min);
  height: var(--touch-min);
  padding: 0;
  flex-shrink: 0;
}

.ep-settings-body {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.ep-settings-group {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-top: 14px;
  border-top: 1px solid var(--border-glass-subtle);
}

.ep-settings-group:first-child {
  padding-top: 0;
  border-top: none;
}

.ep-settings-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: var(--touch-min);
}

.ep-settings-stack {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ep-settings-label-wrap {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1;
}

.ep-settings-label {
  font-size: 0.9375rem;
  font-weight: 600;
  line-height: 1.25;
  color: var(--text);
}

.ep-settings-hint {
  font-size: 0.75rem;
  line-height: 1.35;
  color: var(--text-muted);
  transition: color var(--duration-theme) var(--ease-theme);
}

.ep-settings-value {
  font-size: 0.8125rem;
  font-weight: 700;
  color: var(--sonar);
  min-width: 3.4em;
  text-align: right;
  transition: color var(--duration-theme) var(--ease-theme);
}

.ep-segmented {
  width: 100%;
}

.ep-segmented .segmented-option {
  padding: 0 8px;
  white-space: nowrap;
}

.ep-toggle {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 58px;
  min-height: var(--touch-min);
  padding: 0 3px;
  flex-shrink: 0;
  border-radius: var(--radius-pill);
}

.ep-toggle-track {
  position: relative;
  display: block;
  width: 52px;
  height: 30px;
  border-radius: var(--radius-pill);
  background-color: var(--surface-glass);
  border: 1px solid var(--border-glass);
  transition:
    background-color var(--duration-thumb) var(--ease-theme),
    border-color var(--duration-thumb) var(--ease-theme);
}

.ep-toggle-thumb {
  position: absolute;
  top: 3px;
  left: 3px;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background-color: var(--text-muted);
  transition:
    transform var(--duration-thumb) var(--ease-spring),
    background-color var(--duration-thumb) var(--ease-theme);
}

.ep-toggle[aria-checked="true"] .ep-toggle-track {
  background-color: var(--sonar-soft);
  border-color: var(--sonar);
}

.ep-toggle[aria-checked="true"] .ep-toggle-thumb {
  transform: translateX(22px);
  background-color: var(--sonar);
}

.ep-toggle:hover:not(:disabled) .ep-toggle-track {
  border-color: var(--sonar);
}

.ep-slider-wrap {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.ep-slider-wrap[data-disabled="true"] {
  opacity: 0.45;
}

.ep-range {
  --slider-track-size: 6px;
  --slider-thumb-size: 22px;
  --slider-progress: 75%;
  appearance: none;
  -webkit-appearance: none;
  width: 100%;
  height: var(--touch-min);
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: pointer;
}

.ep-range:disabled {
  cursor: not-allowed;
}

.ep-range:focus-visible {
  outline: var(--focus-ring-width) solid var(--focus-ring);
  outline-offset: 2px;
  border-radius: var(--radius-md);
}

.ep-range::-webkit-slider-runnable-track {
  height: var(--slider-track-size);
  border: 0;
  border-radius: var(--radius-pill);
  background: linear-gradient(
    to right,
    var(--sonar) var(--slider-progress),
    var(--border-glass-subtle) var(--slider-progress)
  );
}

.ep-range::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: var(--slider-thumb-size);
  height: var(--slider-thumb-size);
  margin-top: calc((var(--slider-track-size) - var(--slider-thumb-size)) / 2);
  border: 2px solid var(--bg);
  border-radius: 50%;
  background-color: var(--sonar);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3);
  transition: transform var(--duration-press) var(--ease-spring);
}

.ep-range:active:not(:disabled)::-webkit-slider-thumb {
  transform: scale(1.1);
}

.ep-range::-moz-range-track {
  height: var(--slider-track-size);
  border: 0;
  border-radius: var(--radius-pill);
  background: var(--border-glass-subtle);
}

.ep-range::-moz-range-progress {
  height: var(--slider-track-size);
  border-radius: var(--radius-pill);
  background: var(--sonar);
}

.ep-range::-moz-range-thumb {
  width: var(--slider-thumb-size);
  height: var(--slider-thumb-size);
  border: 2px solid var(--bg);
  border-radius: 50%;
  background-color: var(--sonar);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3);
  transition: transform var(--duration-press) var(--ease-spring);
}

.ep-range:active:not(:disabled)::-moz-range-thumb {
  transform: scale(1.1);
}

.ep-settings-actions {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.ep-action-btn {
  width: 100%;
  justify-content: center;
  font-size: 0.875rem;
  font-weight: 600;
  padding: 0 16px;
}

.ep-reset-btn {
  color: var(--hunter);
  border-color: var(--border-glass-subtle);
}

.ep-reset-btn:hover:not(:disabled) {
  border-color: var(--hunter);
  background-color: var(--hunter-soft);
}

.ep-reset-btn[data-confirm="true"] {
  color: var(--text);
  background-color: var(--hunter-soft);
  border-color: var(--hunter);
}

.ep-reset-btn[data-reset-done="true"] {
  color: var(--exit);
  border-color: var(--exit);
  background-color: var(--exit-soft);
  opacity: 0.88;
}

:root[data-motion="reduced"] .ep-backdrop-exit,
:root[data-motion="reduced"] .ep-modal-exit {
  animation-name: ep-backdrop-exit;
  animation-duration: ${EXIT_REDUCED_DURATION_MS}ms;
  animation-timing-function: ease;
}

:root[data-motion="reduced"] .ep-toggle-thumb {
  transition: background-color var(--duration-theme) var(--ease-theme);
}

:root[data-motion="reduced"] .ep-range::-webkit-slider-thumb {
  transition: background-color var(--duration-theme) var(--ease-theme);
}

:root[data-motion="reduced"] .ep-range::-moz-range-thumb {
  transition: background-color var(--duration-theme) var(--ease-theme);
}

:root[data-motion="reduced"] .ep-range:active:not(:disabled)::-webkit-slider-thumb {
  transform: none;
}

:root[data-motion="reduced"] .ep-range:active:not(:disabled)::-moz-range-thumb {
  transform: none;
}

@media (prefers-reduced-motion: reduce) {
  :root:not([data-motion="full"]) .ep-backdrop-exit,
  :root:not([data-motion="full"]) .ep-modal-exit {
    animation-name: ep-backdrop-exit;
    animation-duration: ${EXIT_REDUCED_DURATION_MS}ms;
    animation-timing-function: ease;
  }

  :root:not([data-motion="full"]) .ep-toggle-thumb {
    transition: background-color var(--duration-theme) var(--ease-theme);
  }

  :root:not([data-motion="full"]) .ep-range::-webkit-slider-thumb {
    transition: background-color var(--duration-theme) var(--ease-theme);
  }

  :root:not([data-motion="full"]) .ep-range::-moz-range-thumb {
    transition: background-color var(--duration-theme) var(--ease-theme);
  }

  :root:not([data-motion="full"]) .ep-range:active:not(:disabled)::-webkit-slider-thumb {
    transform: none;
  }

  :root:not([data-motion="full"]) .ep-range:active:not(:disabled)::-moz-range-thumb {
    transform: none;
  }
}

@media (forced-colors: active) {
  .ep-toggle-track {
    border: 1px solid CanvasText;
    background-color: Canvas;
  }

  .ep-toggle-thumb {
    background-color: CanvasText;
  }

  .ep-toggle[aria-checked="true"] .ep-toggle-track {
    border-color: Highlight;
    background-color: Highlight;
  }

  .ep-toggle[aria-checked="true"] .ep-toggle-thumb {
    background-color: HighlightText;
  }

  .ep-reset-btn[data-confirm="true"] {
    border: 2px solid Highlight;
  }

  .ep-range::-webkit-slider-runnable-track {
    border: 1px solid CanvasText;
    background: Canvas;
  }

  .ep-range::-webkit-slider-thumb {
    border: 2px solid Highlight;
    background-color: CanvasText;
  }

  .ep-range:focus-visible::-webkit-slider-thumb {
    background-color: Highlight;
  }

  .ep-range::-moz-range-track {
    border: 1px solid CanvasText;
    background: Canvas;
  }

  .ep-range::-moz-range-progress {
    background: Highlight;
  }

  .ep-range::-moz-range-thumb {
    border: 2px solid Highlight;
    background-color: CanvasText;
  }

  .ep-range:focus-visible::-moz-range-thumb {
    background-color: Highlight;
  }
}
`;
  document.head.appendChild(style);
}

function createSvgIcon(paths: ReadonlyArray<string>, size = 18): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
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
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  }

  return svg;
}

function createSegmentedControl<T extends string>(
  options: ReadonlyArray<SegmentedOption<T>>,
  initialValue: T,
  labelId: string,
  onSelect: (value: T) => void,
): SegmentedControl<T> {
  const root = document.createElement('div');
  root.className = 'segmented ep-segmented';
  root.setAttribute('role', 'radiogroup');
  root.setAttribute('aria-labelledby', labelId);

  const thumb = document.createElement('span');
  thumb.className = 'segmented-thumb';
  thumb.setAttribute('aria-hidden', 'true');
  root.appendChild(thumb);

  let currentValue: T = initialValue;
  const buttons = new Map<T, HTMLButtonElement>();
  const orderedValues = options.map((opt) => opt.value);

  function positionThumb(animate: boolean): void {
    const activeBtn = buttons.get(currentValue);
    if (!activeBtn) return;

    const width = activeBtn.offsetWidth;
    if (width <= 0) return;

    const padLeft = parseFloat(window.getComputedStyle(root).paddingLeft) || 4;
    const x = activeBtn.offsetLeft - padLeft;

    if (!animate) {
      thumb.style.transition = 'none';
      thumb.style.width = `${width}px`;
      thumb.style.transform = `translateX(${x}px)`;
      void thumb.offsetWidth;
      thumb.style.transition = '';
    } else {
      void thumb.offsetWidth;
      thumb.style.width = `${width}px`;
      thumb.style.transform = `translateX(${x}px)`;
    }
  }

  function applySelection(value: T, animate: boolean): void {
    currentValue = value;
    for (const [optVal, btn] of buttons.entries()) {
      const checked = optVal === value;
      btn.setAttribute('aria-checked', String(checked));
      btn.tabIndex = checked ? 0 : -1;
    }
    positionThumb(animate);
  }

  function selectValue(value: T, focusOption: boolean): void {
    if (value === currentValue) {
      if (focusOption) {
        buttons.get(value)?.focus({ preventScroll: true });
      }
      return;
    }
    onSelect(value);
    if (focusOption) {
      buttons.get(value)?.focus({ preventScroll: true });
    }
  }

  for (const option of options) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'segmented-option';
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(option.value === initialValue));
    btn.tabIndex = option.value === initialValue ? 0 : -1;
    btn.textContent = option.label;

    btn.addEventListener('click', () => {
      selectValue(option.value, false);
    });

    btn.addEventListener('keydown', (event) => {
      const idx = orderedValues.indexOf(option.value);
      if (idx === -1) return;

      let nextIdx: number | null = null;
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
        nextIdx = (idx + 1) % orderedValues.length;
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
        nextIdx = (idx - 1 + orderedValues.length) % orderedValues.length;
      } else if (event.key === 'Home') {
        nextIdx = 0;
      } else if (event.key === 'End') {
        nextIdx = orderedValues.length - 1;
      }

      if (nextIdx !== null) {
        event.preventDefault();
        event.stopPropagation();
        selectValue(orderedValues[nextIdx], true);
      }
    });

    buttons.set(option.value, btn);
    root.appendChild(btn);
  }

  return {
    root,
    setValue(value: T, animate: boolean): void {
      applySelection(value, animate);
    },
    reposition(animate: boolean): void {
      positionThumb(animate);
    },
  };
}

function createToggleControl(
  initialChecked: boolean,
  labelId: string,
  hintId: string | null,
  onToggle: (next: boolean) => void,
): ToggleControl {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'ep-toggle';
  button.setAttribute('role', 'switch');
  button.setAttribute('aria-checked', String(initialChecked));
  button.setAttribute('aria-labelledby', labelId);
  if (hintId) {
    button.setAttribute('aria-describedby', hintId);
  }

  const track = document.createElement('span');
  track.className = 'ep-toggle-track';
  track.setAttribute('aria-hidden', 'true');

  const thumb = document.createElement('span');
  thumb.className = 'ep-toggle-thumb';
  track.appendChild(thumb);
  button.appendChild(track);

  let checked = initialChecked;
  button.addEventListener('click', () => {
    onToggle(!checked);
  });

  return {
    button,
    setChecked(next: boolean): void {
      checked = next;
      button.setAttribute('aria-checked', String(next));
    },
  };
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const nodes = container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
  const result: HTMLElement[] = [];
  for (const el of nodes) {
    if (el.tabIndex < 0) continue;
    if (el.hasAttribute('disabled')) continue;
    if (el.offsetParent === null && el !== document.activeElement) continue;
    result.push(el);
  }
  return result;
}

function isHapticsSupported(): boolean {
  try {
    return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
  } catch {
    return false;
  }
}

export function openSettingsModal(ctx: SettingsModalContext): SettingsModalHandle {
  let inheritedFocus: HTMLElement | null = null;

  if (activeModal) {
    if (!activeModal.isClosing()) {
      activeModal.ctx = ctx;
      return activeModal.handle;
    }
    const activeEl = document.activeElement;
    if (
      activeModal.previousFocus &&
      activeEl instanceof Node &&
      activeModal.modal.contains(activeEl)
    ) {
      inheritedFocus = activeModal.previousFocus;
    }
    activeModal.finalizeNow();
  }

  ensureStyles();

  const previousFocus =
    inheritedFocus ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);

  let settings: SettingsState = loadSettings();
  let closing = false;
  let finalized = false;
  let exitTimer: number | null = null;
  let confirmTimer: number | null = null;
  let resetState: 'idle' | 'confirm' | 'done' = 'idle';
  let backdropPointerDown = false;

  const backdrop = document.createElement('div');
  backdrop.className = 'glass-backdrop backdrop-enter';
  backdrop.dataset.settingsBackdrop = 'true';

  const modal = document.createElement('div');
  modal.className = 'glass-modal ep-settings-modal modal-enter';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-labelledby', TITLE_ID);
  modal.tabIndex = -1;

  // Header
  const header = document.createElement('div');
  header.className = 'ep-settings-header';

  const title = document.createElement('h2');
  title.id = TITLE_ID;
  title.className = 'ep-settings-title';
  title.textContent = 'Settings';

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'glass-pill ep-settings-close';
  closeBtn.setAttribute('aria-label', 'Close settings');
  closeBtn.appendChild(createSvgIcon(['M18 6 6 18', 'M6 6 18 18'], 18));

  header.append(title, closeBtn);

  const body = document.createElement('div');
  body.className = 'ep-settings-body';

  const liveRegion = document.createElement('span');
  liveRegion.className = 'sr-only';
  liveRegion.setAttribute('role', 'status');
  liveRegion.setAttribute('aria-live', 'polite');

  function updateSettings(patch: Partial<SettingsState>): SettingsState {
    const next = saveSettings({ ...settings, ...patch });
    settings = next;
    applyThemeToDom(next);
    echoAudio.setConfig(next.soundEnabled, next.volume, next.haptics);
    instance.ctx.onSettingsChange(next);
    return next;
  }

  // Appearance group (Theme + Motion)
  const appearanceGroup = document.createElement('section');
  appearanceGroup.className = 'ep-settings-group';

  const themeStack = document.createElement('div');
  themeStack.className = 'ep-settings-stack';
  const themeLabelId = nextId('theme-label');
  const themeLabel = document.createElement('span');
  themeLabel.id = themeLabelId;
  themeLabel.className = 'ep-settings-label';
  themeLabel.textContent = 'Theme';

  const themeControl = createSegmentedControl(THEME_OPTIONS, settings.theme, themeLabelId, (theme) => {
    if (closing) return;
    const next = updateSettings({ theme });
    const animate = !resolveReducedMotion(next.motion);
    themeControl.setValue(next.theme, animate);
  });
  themeStack.append(themeLabel, themeControl.root);

  const motionStack = document.createElement('div');
  motionStack.className = 'ep-settings-stack';
  const motionLabelId = nextId('motion-label');
  const motionLabel = document.createElement('span');
  motionLabel.id = motionLabelId;
  motionLabel.className = 'ep-settings-label';
  motionLabel.textContent = 'Motion';

  const motionControl = createSegmentedControl(
    MOTION_OPTIONS,
    settings.motion,
    motionLabelId,
    (motion) => {
      if (closing) return;
      const next = updateSettings({ motion });
      const animate = !resolveReducedMotion(next.motion);
      motionControl.setValue(next.motion, animate);
    },
  );
  motionStack.append(motionLabel, motionControl.root);

  appearanceGroup.append(themeStack, motionStack);

  // Audio group (SFX toggle + Volume slider)
  const audioGroup = document.createElement('section');
  audioGroup.className = 'ep-settings-group';

  const soundRow = document.createElement('div');
  soundRow.className = 'ep-settings-row';
  const soundLabelWrap = document.createElement('div');
  soundLabelWrap.className = 'ep-settings-label-wrap';
  const soundLabelId = nextId('sound-label');
  const soundLabel = document.createElement('span');
  soundLabel.id = soundLabelId;
  soundLabel.className = 'ep-settings-label';
  soundLabel.textContent = 'Audio SFX';
  soundLabelWrap.appendChild(soundLabel);

  const volumeWrap = document.createElement('div');
  volumeWrap.className = 'ep-slider-wrap';
  volumeWrap.dataset.disabled = String(!settings.soundEnabled);

  const volumeRow = document.createElement('div');
  volumeRow.className = 'ep-settings-row';
  volumeRow.style.minHeight = 'auto';

  const volumeInputId = nextId('volume-input');
  const volumeLabel = document.createElement('label');
  volumeLabel.htmlFor = volumeInputId;
  volumeLabel.className = 'ep-settings-label';
  volumeLabel.textContent = 'Volume';

  const volumeValue = document.createElement('span');
  volumeValue.className = 'ep-settings-value tabular-nums';

  const volumeSlider = document.createElement('input');
  volumeSlider.type = 'range';
  volumeSlider.id = volumeInputId;
  volumeSlider.className = 'ep-range';
  volumeSlider.min = '0';
  volumeSlider.max = '100';
  volumeSlider.step = '1';
  volumeSlider.disabled = !settings.soundEnabled;

  function syncVolumeUi(volume: number, enabled: boolean): void {
    const pct = Math.round(volume * 100);
    volumeSlider.value = String(pct);
    volumeSlider.style.setProperty('--slider-progress', `${pct}%`);
    volumeSlider.setAttribute('aria-valuetext', `${pct}%`);
    volumeSlider.disabled = !enabled;
    volumeValue.textContent = `${pct}%`;
    volumeWrap.dataset.disabled = String(!enabled);
  }

  syncVolumeUi(settings.volume, settings.soundEnabled);

  volumeSlider.addEventListener('input', () => {
    if (closing) return;
    const pct = Number(volumeSlider.value);
    const volume = Number.isFinite(pct) ? Math.min(1, Math.max(0, pct / 100)) : settings.volume;
    const next = updateSettings({ volume });
    syncVolumeUi(next.volume, next.soundEnabled);
  });

  volumeSlider.addEventListener('change', () => {
    if (closing) return;
    if (settings.soundEnabled && settings.volume > 0) {
      echoAudio.unlock();
      echoAudio.playStep('stone');
    }
  });

  const soundToggle = createToggleControl(settings.soundEnabled, soundLabelId, null, (enabled) => {
    if (closing) return;
    const next = updateSettings({ soundEnabled: enabled });
    soundToggle.setChecked(next.soundEnabled);
    syncVolumeUi(next.volume, next.soundEnabled);
    if (next.soundEnabled) {
      echoAudio.unlock();
      if (next.volume > 0) {
        echoAudio.playStep('stone');
      }
    }
  });

  soundRow.append(soundLabelWrap, soundToggle.button);
  volumeRow.append(volumeLabel, volumeValue);
  volumeWrap.append(volumeRow, volumeSlider);
  audioGroup.append(soundRow, volumeWrap);

  // Tactile & Accessibility group (Haptics + High-Contrast Patterns)
  const accessGroup = document.createElement('section');
  accessGroup.className = 'ep-settings-group';

  const hapticsRow = document.createElement('div');
  hapticsRow.className = 'ep-settings-row';
  const hapticsLabelWrap = document.createElement('div');
  hapticsLabelWrap.className = 'ep-settings-label-wrap';
  const hapticsLabelId = nextId('haptics-label');
  const hapticsLabel = document.createElement('span');
  hapticsLabel.id = hapticsLabelId;
  hapticsLabel.className = 'ep-settings-label';
  hapticsLabel.textContent = 'Haptics';
  hapticsLabelWrap.appendChild(hapticsLabel);

  const hapticsSupported = isHapticsSupported();
  let hapticsHintId: string | null = null;
  if (!hapticsSupported) {
    hapticsHintId = nextId('haptics-hint');
    const hapticsHint = document.createElement('span');
    hapticsHint.id = hapticsHintId;
    hapticsHint.className = 'ep-settings-hint';
    hapticsHint.textContent = 'Vibration unavailable on this device';
    hapticsLabelWrap.appendChild(hapticsHint);
  }

  const hapticsToggle = createToggleControl(
    settings.haptics,
    hapticsLabelId,
    hapticsHintId,
    (enabled) => {
      if (closing) return;
      const next = updateSettings({ haptics: enabled });
      hapticsToggle.setChecked(next.haptics);
      if (next.haptics && hapticsSupported) {
        echoAudio.triggerHaptic('step');
      }
    },
  );
  hapticsRow.append(hapticsLabelWrap, hapticsToggle.button);

  const contrastRow = document.createElement('div');
  contrastRow.className = 'ep-settings-row';
  const contrastLabelWrap = document.createElement('div');
  contrastLabelWrap.className = 'ep-settings-label-wrap';
  const contrastLabelId = nextId('contrast-label');
  const contrastHintId = nextId('contrast-hint');
  const contrastLabel = document.createElement('span');
  contrastLabel.id = contrastLabelId;
  contrastLabel.className = 'ep-settings-label';
  contrastLabel.textContent = 'High-Contrast Patterns';
  const contrastHint = document.createElement('span');
  contrastHint.id = contrastHintId;
  contrastHint.className = 'ep-settings-hint';
  contrastHint.textContent = 'Boosts chalk outlines, patterns & strokes';
  contrastLabelWrap.append(contrastLabel, contrastHint);

  const contrastToggle = createToggleControl(
    settings.highContrast,
    contrastLabelId,
    contrastHintId,
    (highContrast) => {
      if (closing) return;
      const next = updateSettings({ highContrast });
      contrastToggle.setChecked(next.highContrast);
    },
  );
  contrastRow.append(contrastLabelWrap, contrastToggle.button);

  accessGroup.append(hapticsRow, contrastRow);

  // Actions group (Replay Tutorial + two-tap Reset Progress)
  const actionsGroup = document.createElement('section');
  actionsGroup.className = 'ep-settings-group ep-settings-actions';

  const replayBtn = document.createElement('button');
  replayBtn.type = 'button';
  replayBtn.className = 'glass-pill ep-action-btn';
  replayBtn.append(
    createSvgIcon(['M3 12a9 9 0 1 0 3-6.7L3 8', 'M3 3v5h5'], 16),
    document.createTextNode('Replay Interactive Tutorial'),
  );

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'glass-pill ep-action-btn ep-reset-btn';
  resetBtn.dataset.confirm = 'false';
  resetBtn.textContent = 'Reset Progress';

  function clearConfirmTimer(): void {
    if (confirmTimer !== null) {
      window.clearTimeout(confirmTimer);
      confirmTimer = null;
    }
  }

  function setResetState(nextState: 'idle' | 'confirm' | 'done'): void {
    resetState = nextState;
    clearConfirmTimer();

    if (nextState === 'idle') {
      resetBtn.dataset.confirm = 'false';
      delete resetBtn.dataset.resetDone;
      resetBtn.disabled = false;
      resetBtn.textContent = 'Reset Progress';
      return;
    }

    if (nextState === 'confirm') {
      resetBtn.dataset.confirm = 'true';
      delete resetBtn.dataset.resetDone;
      resetBtn.disabled = false;
      resetBtn.textContent = 'Tap again to confirm';
      liveRegion.textContent = 'Tap again within 3 seconds to reset all progress.';
      confirmTimer = window.setTimeout(() => {
        confirmTimer = null;
        if (resetState === 'confirm') {
          setResetState('idle');
          liveRegion.textContent = 'Reset cancelled.';
        }
      }, RESET_CONFIRM_TIMEOUT_MS);
      return;
    }

    resetBtn.dataset.confirm = 'false';
    resetBtn.dataset.resetDone = 'true';
    resetBtn.disabled = true;
    resetBtn.textContent = 'Progress Reset';
    liveRegion.textContent = 'Progress reset.';
    closeBtn.focus({ preventScroll: true });
  }

  resetBtn.addEventListener('click', () => {
    if (closing) return;
    if (resetState === 'idle') {
      setResetState('confirm');
      return;
    }
    if (resetState === 'confirm') {
      resetSaveData();
      setResetState('done');
      instance.ctx.onResetProgress();
    }
  });

  resetBtn.addEventListener('blur', () => {
    if (closing) return;
    if (resetState === 'confirm') {
      setResetState('idle');
    }
  });

  actionsGroup.append(replayBtn, resetBtn);
  body.append(appearanceGroup, audioGroup, accessGroup, actionsGroup, liveRegion);
  modal.append(header, body);
  backdrop.appendChild(modal);

  let suppressEscCleanupTimer: number | null = null;
  let escSuppressed = false;
  let exitRestoreFocus = true;

  const clearEscapeKeyUpSuppressor = () => {
    if (suppressEscCleanupTimer !== null) {
      window.clearTimeout(suppressEscCleanupTimer);
      suppressEscCleanupTimer = null;
    }
    if (escSuppressed) {
      window.removeEventListener('keyup', onSuppressEscapeKeyUp, true);
      escSuppressed = false;
    }
  };

  const onSuppressEscapeKeyUp = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    clearEscapeKeyUpSuppressor();
  };

  const suppressNextEscapeKeyUp = () => {
    clearEscapeKeyUpSuppressor();
    escSuppressed = true;
    window.addEventListener('keyup', onSuppressEscapeKeyUp, true);
    suppressEscCleanupTimer = window.setTimeout(clearEscapeKeyUpSuppressor, 1000);
  };

  const onBackdropAnimationEnd = (event: AnimationEvent) => {
    if (event.target === backdrop) {
      finalize(exitRestoreFocus);
    }
  };

  // Stop modal-internal key events from reaching underlying game window/document bubble listeners
  const onModalKeyStop = (event: KeyboardEvent) => {
    if (closing) return;
    event.stopPropagation();
  };

  const onWindowKeyDown = (event: KeyboardEvent) => {
    if (closing) return;

    const target = event.target;
    const insideModal = target instanceof Node && modal.contains(target);

    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      suppressNextEscapeKeyUp();
      closeInternal({ restoreFocus: true, immediate: false });
      return;
    }

    if (event.key === 'Tab') {
      const focusables = getFocusableElements(modal);
      if (focusables.length === 0) {
        event.preventDefault();
        event.stopPropagation();
        modal.focus({ preventScroll: true });
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;

      if (!insideModal || !(active instanceof Node) || !modal.contains(active)) {
        event.preventDefault();
        event.stopPropagation();
        (event.shiftKey ? last : first).focus({ preventScroll: true });
        return;
      }

      if (event.shiftKey && active === first) {
        event.preventDefault();
        event.stopPropagation();
        last.focus({ preventScroll: true });
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        event.stopPropagation();
        first.focus({ preventScroll: true });
      }
      return;
    }

    if (!insideModal) {
      event.stopPropagation();
      if (
        event.key === ' ' ||
        event.key === 'ArrowUp' ||
        event.key === 'ArrowDown' ||
        event.key === 'ArrowLeft' ||
        event.key === 'ArrowRight'
      ) {
        event.preventDefault();
      }
    }
  };

  const onWindowKeyUp = (event: KeyboardEvent) => {
    if (closing) return;
    if (!(event.target instanceof Node) || !modal.contains(event.target)) {
      event.stopPropagation();
    }
  };

  const onBackdropPointerDown = (event: PointerEvent) => {
    backdropPointerDown = event.target === backdrop;
  };

  const onBackdropClick = (event: MouseEvent) => {
    if (backdropPointerDown && event.target === backdrop) {
      closeInternal({ restoreFocus: true, immediate: false });
    }
    backdropPointerDown = false;
  };

  const repositionThumbs = () => {
    themeControl.reposition(false);
    motionControl.reposition(false);
  };

  let resizeObserver: ResizeObserver | null = null;
  let usingWindowResize = false;

  function teardownListenersAndObservers(): void {
    clearConfirmTimer();
    window.removeEventListener('keydown', onWindowKeyDown, true);
    window.removeEventListener('keyup', onWindowKeyUp, true);
    modal.removeEventListener('keydown', onModalKeyStop);
    modal.removeEventListener('keyup', onModalKeyStop);
    backdrop.removeEventListener('pointerdown', onBackdropPointerDown);
    backdrop.removeEventListener('click', onBackdropClick);
    if (resizeObserver) {
      resizeObserver.disconnect();
      resizeObserver = null;
    }
    if (usingWindowResize) {
      window.removeEventListener('resize', repositionThumbs);
      usingWindowResize = false;
    }
  }

  function finalize(restoreFocus: boolean): void {
    if (finalized) return;
    finalized = true;
    closing = true;

    if (exitTimer !== null) {
      window.clearTimeout(exitTimer);
      exitTimer = null;
    }
    backdrop.removeEventListener('animationend', onBackdropAnimationEnd);
    clearEscapeKeyUpSuppressor();
    teardownListenersAndObservers();
    backdrop.remove();

    if (activeModal === instance) {
      activeModal = null;
    }

    if (restoreFocus && previousFocus && previousFocus.isConnected) {
      try {
        previousFocus.focus({ preventScroll: true });
      } catch {
        // Ignore unfocusable element errors
      }
    }
  }

  function closeInternal(options: { restoreFocus: boolean; immediate: boolean }): void {
    if (finalized) return;
    if (closing) {
      if (options.immediate) {
        finalize(options.restoreFocus);
      }
      return;
    }

    closing = true;
    modal.inert = true;
    modal.setAttribute('inert', '');
    if (resetState === 'confirm') {
      setResetState('idle');
    } else {
      resetState = 'idle';
    }
    teardownListenersAndObservers();
    backdrop.style.pointerEvents = 'none';

    if (options.immediate) {
      finalize(options.restoreFocus);
      return;
    }

    const reduced = resolveReducedMotion(settings.motion);
    const waitMs = (reduced ? EXIT_REDUCED_DURATION_MS : EXIT_DURATION_MS) + EXIT_FALLBACK_PAD_MS;

    backdrop.classList.remove('backdrop-enter');
    modal.classList.remove('modal-enter');
    void backdrop.offsetWidth;
    backdrop.classList.add('ep-backdrop-exit');
    modal.classList.add('ep-modal-exit');

    exitRestoreFocus = options.restoreFocus;
    exitTimer = window.setTimeout(() => finalize(exitRestoreFocus), waitMs);
    backdrop.addEventListener('animationend', onBackdropAnimationEnd);
  }

  closeBtn.addEventListener('click', () => {
    if (closing) return;
    closeInternal({ restoreFocus: true, immediate: false });
  });

  replayBtn.addEventListener('click', () => {
    if (closing) return;
    const callback = instance.ctx.onReplayTutorial;
    closeInternal({ restoreFocus: false, immediate: true });
    callback();
  });

  const handle: SettingsModalHandle = {
    close(): void {
      closeInternal({ restoreFocus: true, immediate: false });
    },
  };

  const instance: ActiveModalInstance = {
    ctx,
    handle,
    modal,
    previousFocus,
    isClosing: () => closing,
    finalizeNow: () => finalize(false),
  };

  activeModal = instance;
  document.body.appendChild(backdrop);

  // Measure and place segmented thumbs after DOM insertion so initial open has no jump
  themeControl.reposition(false);
  motionControl.reposition(false);

  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => {
      repositionThumbs();
    });
    resizeObserver.observe(themeControl.root);
    resizeObserver.observe(motionControl.root);
  } else {
    window.addEventListener('resize', repositionThumbs);
    usingWindowResize = true;
  }

  window.addEventListener('keydown', onWindowKeyDown, true);
  window.addEventListener('keyup', onWindowKeyUp, true);
  modal.addEventListener('keydown', onModalKeyStop);
  modal.addEventListener('keyup', onModalKeyStop);
  backdrop.addEventListener('pointerdown', onBackdropPointerDown);
  backdrop.addEventListener('click', onBackdropClick);

  closeBtn.focus({ preventScroll: true });

  return handle;
}
