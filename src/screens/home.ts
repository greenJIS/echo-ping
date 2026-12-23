import { echoAudio } from '../audio/synth';
import { createAmbientCanvas } from '../canvas/ambientCanvas';
import { getUtcDateKey } from '../engine/daily';
import {
  TOTAL_CAMPAIGN_SECTORS,
  getCampaignSectorByIndex,
  getChapterForSector,
} from '../engine/levels';
import type { SaveState, SettingsState } from '../state/storage';
import { applyThemeToDom, resolveReducedMotion, resolveTheme, type ResolvedTheme } from '../state/theme';
import type { AppContext } from '../ui/appContext';
import type { ScreenHandle } from '../ui/router';

const STYLE_ELEMENT_ID = 'echo-ping-home-styles';

function ensureStyles(): void {
  if (typeof document === 'undefined' || !document.head) return;
  if (document.getElementById(STYLE_ELEMENT_ID)) return;

  const style = document.createElement('style');
  style.id = STYLE_ELEMENT_ID;
  style.textContent = `
.ep-home {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background-color: var(--bg);
  color: var(--text);
  transition:
    background-color var(--duration-theme) var(--ease-theme),
    color var(--duration-theme) var(--ease-theme);
}

.ep-home-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
  pointer-events: none;
}

.ep-home-topbar {
  position: absolute;
  top: 0;
  inset-inline: 0;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  padding:
    max(12px, var(--safe-top))
    max(12px, var(--safe-right))
    0
    max(12px, var(--safe-left));
  pointer-events: none;
}

.ep-home-topbar .glass-pill {
  pointer-events: auto;
  padding: 0 12px;
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.04em;
  white-space: nowrap;
}

.ep-home-topbar .ep-home-icon-btn {
  width: var(--touch-min);
  height: var(--touch-min);
  padding: 0;
  flex-shrink: 0;
}

.ep-home-theme-btn {
  gap: 6px;
}

.ep-home-main {
  position: relative;
  z-index: 1;
  width: 100%;
  height: 100%;
  display: grid;
  place-items: center;
  padding:
    max(64px, calc(var(--safe-top) + 52px))
    max(16px, var(--safe-right))
    max(18px, var(--safe-bottom))
    max(16px, var(--safe-left));
  pointer-events: none;
}

.ep-home-center {
  width: min(420px, 100%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 20px;
  text-align: center;
}

.ep-home-hero {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}

.ep-home-emblem {
  position: relative;
  width: 40px;
  height: 40px;
  display: grid;
  place-items: center;
  margin-bottom: 2px;
}

.ep-home-emblem-ring {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  border: 1.5px solid var(--sonar);
  opacity: 0.4;
}

.ep-home-emblem-ring--outer {
  inset: -6px;
  opacity: 0.2;
}

.ep-home-emblem-core {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background-color: var(--sonar);
  box-shadow: 0 0 18px var(--sonar-glow);
}

.ep-home-title {
  margin: 0;
  font-family: var(--font-sans);
  font-size: clamp(2rem, 9.5vw, 3.3rem);
  font-weight: 700;
  letter-spacing: 0.16em;
  padding-inline-start: 0.16em;
  line-height: 1.05;
  color: var(--text);
  text-shadow: 0 0 32px var(--sonar-soft);
}

.ep-home-subtitle {
  margin: 0;
  font-size: clamp(0.875rem, 3.4vw, 1rem);
  font-weight: 500;
  letter-spacing: 0.04em;
  color: var(--text-muted);
  transition: color var(--duration-theme) var(--ease-theme);
}

.ep-home-menu {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.ep-home-btn {
  width: 100%;
  min-height: 52px;
  padding: 10px 16px;
  border-radius: var(--radius-xl);
  justify-content: space-between;
  gap: 10px;
  text-align: left;
  pointer-events: auto;
}

.ep-home-btn-primary {
  min-height: 58px;
  background-color: var(--sonar-soft);
  border-color: var(--sonar);
  box-shadow: 0 0 0 1px var(--sonar-soft), var(--shadow-glass);
}

.ep-home-btn-primary:hover:not(:disabled) {
  background-color: var(--sonar-glow);
}

.ep-home-btn-lead {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  min-width: 0;
}

.ep-home-btn-label {
  max-width: 100%;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 0.875rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  line-height: 1.2;
  color: var(--text);
  white-space: nowrap;
}

.ep-home-btn-primary .ep-home-btn-label {
  font-size: 0.9375rem;
}

.ep-home-btn-meta {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 0.6875rem;
  font-weight: 400;
  letter-spacing: 0.04em;
  line-height: 1.2;
  color: var(--text-muted);
  white-space: nowrap;
}

.ep-home-chips {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 6px;
  flex-shrink: 1;
  min-width: 0;
  max-width: 100%;
}

.ep-home-btn > .ep-home-chip {
  flex-shrink: 0;
}

.ep-home-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 9px;
  border-radius: var(--radius-pill);
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 0.6875rem;
  font-weight: 700;
  letter-spacing: 0.05em;
  line-height: 1;
  white-space: nowrap;
  color: var(--text);
  background-color: var(--surface-glass-strong);
  border: 1px solid var(--border-glass-subtle);
}

.ep-home-chip--sonar {
  color: var(--sonar);
  background-color: var(--sonar-soft);
  border-color: var(--sonar);
}

.ep-home-chip--chime {
  color: var(--chime);
  background-color: var(--chime-soft);
  border-color: var(--chime);
}

.ep-home-chip--exit {
  color: var(--exit);
  background-color: var(--exit-soft);
  border-color: var(--exit);
}

.ep-home-btn-arrow {
  flex-shrink: 0;
  color: var(--sonar);
  display: inline-flex;
  align-items: center;
}

@media (min-width: 768px) {
  .ep-home-center {
    gap: 28px;
  }

  .ep-home-hero {
    gap: 10px;
  }

  .ep-home-emblem {
    width: 48px;
    height: 48px;
  }

  .ep-home-menu {
    gap: 12px;
  }

  .ep-home-btn {
    min-height: 56px;
    padding: 12px 20px;
  }

  .ep-home-btn-primary {
    min-height: 64px;
  }
}

@media (max-width: 480px), (max-height: 680px) {
  .ep-home-topbar {
    padding:
      max(8px, var(--safe-top))
      max(12px, var(--safe-right))
      0
      max(12px, var(--safe-left));
  }

  .ep-home-main {
    padding:
      max(56px, calc(var(--safe-top) + 48px))
      max(14px, var(--safe-right))
      max(12px, var(--safe-bottom))
      max(14px, var(--safe-left));
  }

  .ep-home-center {
    gap: 14px;
  }

  .ep-home-hero {
    gap: 5px;
  }

  .ep-home-emblem {
    width: 32px;
    height: 32px;
    margin-bottom: 0;
  }

  .ep-home-title {
    font-size: clamp(1.75rem, 8.5vw, 2.5rem);
  }

  .ep-home-subtitle {
    font-size: 0.8125rem;
  }

  .ep-home-menu {
    gap: 7px;
  }

  .ep-home-btn {
    min-height: 46px;
    padding: 7px 13px;
    border-radius: var(--radius-lg);
  }

  .ep-home-btn-primary {
    min-height: 52px;
  }
}

@media (max-width: 390px) {
  .ep-home-btn {
    padding: 7px 12px;
    gap: 8px;
  }

  .ep-home-btn-label {
    font-size: 0.78rem;
    letter-spacing: 0.03em;
  }

  .ep-home-btn-primary .ep-home-btn-label {
    font-size: 0.875rem;
  }

  .ep-home-chip {
    font-size: 0.625rem;
    padding: 3px 7px;
  }
}

@media (forced-colors: active) {
  .ep-home-btn-primary {
    border: 2px solid Highlight;
  }

  .ep-home-chip {
    border: 1px solid CanvasText;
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

const AUDIO_ON_PATHS = [
  'M11 5 6 9H2v6h4l5 4V5Z',
  'M15.54 8.46a5 5 0 0 1 0 7.07',
  'M19.07 4.93a10 10 0 0 1 0 14.14',
];

const AUDIO_OFF_PATHS = [
  'M11 5 6 9H2v6h4l5 4V5Z',
  'm23 9-6 6',
  'm17 9 6 6',
];

const GEAR_PATHS = [
  'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z',
];

const CHEVRON_RIGHT_PATHS = ['m9 18 6-6-6-6'];

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function getClearedCount(save: SaveState): number {
  let count = 0;
  for (const [id, stars] of Object.entries(save.sectorStars)) {
    if (!stars) continue;
    const match = /^sector-(\d+)$/.exec(id);
    if (!match) continue;
    const index = Number(match[1]);
    if (index >= 1 && index <= TOTAL_CAMPAIGN_SECTORS && `sector-${pad2(index)}` === id) {
      count += 1;
    }
  }
  return count;
}

function resolveContinueSector(save: SaveState) {
  const clamped = Math.max(1, Math.min(TOTAL_CAMPAIGN_SECTORS, save.unlockedIndex));
  return getCampaignSectorByIndex(clamped) ?? getCampaignSectorByIndex(1)!;
}

export function mountHomeScreen(container: HTMLElement, ctx: AppContext): ScreenHandle {
  ensureStyles();

  let destroyed = false;

  const root = document.createElement('div');
  root.className = 'ep-home';

  const canvas = document.createElement('canvas');
  canvas.className = 'ep-home-canvas';
  canvas.setAttribute('aria-hidden', 'true');

  // Top-right quick glass pills
  const topbar = document.createElement('header');
  topbar.className = 'ep-home-topbar';

  const themeBtn = document.createElement('button');
  themeBtn.type = 'button';
  themeBtn.className = 'glass-pill ep-home-theme-btn';
  const themeIconSlot = document.createElement('span');
  themeIconSlot.style.display = 'inline-flex';
  themeIconSlot.setAttribute('aria-hidden', 'true');
  const themeLabel = document.createElement('span');
  themeBtn.append(themeIconSlot, themeLabel);

  const muteBtn = document.createElement('button');
  muteBtn.type = 'button';
  muteBtn.className = 'glass-pill ep-home-icon-btn';
  muteBtn.setAttribute('aria-label', 'Mute audio');

  const settingsBtn = document.createElement('button');
  settingsBtn.type = 'button';
  settingsBtn.className = 'glass-pill ep-home-icon-btn';
  settingsBtn.setAttribute('aria-label', 'Open settings');
  settingsBtn.appendChild(createSvgIcon(GEAR_PATHS, 18));

  topbar.append(themeBtn, muteBtn, settingsBtn);

  // Centerpiece hero + stacked pill menu
  const main = document.createElement('main');
  main.className = 'ep-home-main';

  const center = document.createElement('div');
  center.className = 'ep-home-center';

  const hero = document.createElement('div');
  hero.className = 'ep-home-hero';

  const emblem = document.createElement('div');
  emblem.className = 'ep-home-emblem';
  emblem.setAttribute('aria-hidden', 'true');
  const outerRing = document.createElement('span');
  outerRing.className = 'ep-home-emblem-ring ep-home-emblem-ring--outer';
  const innerRing = document.createElement('span');
  innerRing.className = 'ep-home-emblem-ring';
  const coreDot = document.createElement('span');
  coreDot.className = 'ep-home-emblem-core';
  emblem.append(outerRing, innerRing, coreDot);

  const title = document.createElement('h1');
  title.className = 'ep-home-title';
  title.textContent = 'ECHO PING';

  const subtitle = document.createElement('p');
  subtitle.className = 'ep-home-subtitle';
  subtitle.textContent = 'Turn-Based Sound Tactics';

  hero.append(emblem, title, subtitle);

  const nav = document.createElement('nav');
  nav.className = 'ep-home-menu';
  nav.setAttribute('aria-label', 'Main menu');

  // Primary CTA: Continue / Start Sector
  const primaryBtn = document.createElement('button');
  primaryBtn.type = 'button';
  primaryBtn.className = 'glass-pill ep-home-btn ep-home-btn-primary';
  const primaryLead = document.createElement('span');
  primaryLead.className = 'ep-home-btn-lead';
  const primaryLabel = document.createElement('span');
  primaryLabel.className = 'ep-home-btn-label mono';
  const primaryMeta = document.createElement('span');
  primaryMeta.className = 'ep-home-btn-meta mono';
  primaryLead.append(primaryLabel, primaryMeta);
  const primaryArrow = document.createElement('span');
  primaryArrow.className = 'ep-home-btn-arrow';
  primaryArrow.appendChild(createSvgIcon(CHEVRON_RIGHT_PATHS, 18));
  primaryBtn.append(primaryLead, primaryArrow);

  // Sectors Map button
  const sectorsBtn = document.createElement('button');
  sectorsBtn.type = 'button';
  sectorsBtn.className = 'glass-pill ep-home-btn';
  const sectorsLead = document.createElement('span');
  sectorsLead.className = 'ep-home-btn-lead';
  const sectorsLabel = document.createElement('span');
  sectorsLabel.className = 'ep-home-btn-label';
  sectorsLabel.textContent = 'SECTORS';
  sectorsLead.append(sectorsLabel);
  const sectorsChip = document.createElement('span');
  sectorsChip.className = 'ep-home-chip ep-home-chip--sonar';
  sectorsBtn.append(sectorsLead, sectorsChip);

  // Daily Run button
  const dailyBtn = document.createElement('button');
  dailyBtn.type = 'button';
  dailyBtn.className = 'glass-pill ep-home-btn';
  const dailyLead = document.createElement('span');
  dailyLead.className = 'ep-home-btn-lead';
  const dailyLabel = document.createElement('span');
  dailyLabel.className = 'ep-home-btn-label';
  dailyLabel.textContent = 'DAILY RUN';
  const dailyDate = document.createElement('span');
  dailyDate.className = 'ep-home-btn-meta mono';
  dailyLead.append(dailyLabel, dailyDate);
  const dailyChips = document.createElement('span');
  dailyChips.className = 'ep-home-chips';
  const dailyStreakChip = document.createElement('span');
  dailyStreakChip.className = 'ep-home-chip ep-home-chip--chime';
  const dailyBestChip = document.createElement('span');
  dailyBestChip.className = 'ep-home-chip ep-home-chip--exit';
  dailyChips.append(dailyStreakChip, dailyBestChip);
  dailyBtn.append(dailyLead, dailyChips);

  // Endless Run button
  const endlessBtn = document.createElement('button');
  endlessBtn.type = 'button';
  endlessBtn.className = 'glass-pill ep-home-btn';
  const endlessLead = document.createElement('span');
  endlessLead.className = 'ep-home-btn-lead';
  const endlessLabel = document.createElement('span');
  endlessLabel.className = 'ep-home-btn-label';
  endlessLabel.textContent = 'ENDLESS RUN';
  const endlessMeta = document.createElement('span');
  endlessMeta.className = 'ep-home-btn-meta mono';
  endlessMeta.textContent = 'Procedural infinite sectors';
  endlessLead.append(endlessLabel, endlessMeta);
  const endlessChip = document.createElement('span');
  endlessChip.className = 'ep-home-chip';
  endlessBtn.append(endlessLead, endlessChip);

  // Interactive Tutorial button
  const tutorialBtn = document.createElement('button');
  tutorialBtn.type = 'button';
  tutorialBtn.className = 'glass-pill ep-home-btn';
  const tutorialLead = document.createElement('span');
  tutorialLead.className = 'ep-home-btn-lead';
  const tutorialLabel = document.createElement('span');
  tutorialLabel.className = 'ep-home-btn-label';
  tutorialLabel.textContent = 'INTERACTIVE TUTORIAL';
  tutorialLead.append(tutorialLabel);
  const tutorialChip = document.createElement('span');
  tutorialChip.className = 'ep-home-chip';
  tutorialBtn.append(tutorialLead, tutorialChip);

  nav.append(primaryBtn, sectorsBtn, dailyBtn, endlessBtn, tutorialBtn);
  center.append(hero, nav);
  main.append(center);
  root.append(canvas, topbar, main);
  container.appendChild(root);

  const ambient = createAmbientCanvas(canvas, () => resolveReducedMotion(ctx.getSettings().motion));
  let lastAmbientTheme: ResolvedTheme = resolveTheme(ctx.getSettings().theme);

  function syncThemeUI(settings: SettingsState): void {
    const resolved = resolveTheme(settings.theme);
    themeIconSlot.textContent = '';
    themeIconSlot.appendChild(createSvgIcon(resolved === 'dark' ? MOON_PATHS : SUN_PATHS, 16));
    themeLabel.textContent = resolved === 'dark' ? 'Dark' : 'Light';
    themeBtn.setAttribute(
      'aria-label',
      resolved === 'dark' ? 'Dark theme (switch to light)' : 'Light theme (switch to dark)',
    );

    if (resolved !== lastAmbientTheme) {
      lastAmbientTheme = resolved;
      ambient.setTheme(resolved);
    }
  }

  function syncAudioUI(settings: SettingsState): void {
    const muted = !settings.soundEnabled || settings.volume <= 0;
    muteBtn.textContent = '';
    muteBtn.appendChild(createSvgIcon(muted ? AUDIO_OFF_PATHS : AUDIO_ON_PATHS, 18));
    muteBtn.setAttribute('aria-pressed', String(muted));
    muteBtn.dataset.active = String(!muted);
  }

  function syncSaveUI(save: SaveState): void {
    const clearedCount = getClearedCount(save);
    const totalSectors = TOTAL_CAMPAIGN_SECTORS;
    const isFreshSave = save.unlockedIndex <= 1 && clearedCount === 0;
    const targetSector = resolveContinueSector(save);
    const chapter = getChapterForSector(targetSector.index);

    primaryLabel.textContent = isFreshSave
      ? `START · SECTOR ${pad2(targetSector.index)}`
      : `CONTINUE · SECTOR ${pad2(targetSector.index)}`;
    primaryMeta.textContent = `CH ${chapter.roman} · ${targetSector.name} · ${targetSector.badge}`;

    const showTryPrompt = !save.tutorialCompleted;

    sectorsChip.textContent = `${clearedCount} / ${totalSectors} CLEARED`;

    const todayUtc = getUtcDateKey();
    dailyDate.textContent = `UTC ${todayUtc}`;
    dailyStreakChip.textContent = `${save.daily.streak}D STREAK`;

    const todayBest = save.daily.bestScores[todayUtc];
    if (todayBest !== undefined) {
      dailyBestChip.style.display = '';
      dailyBestChip.textContent = `BEST ${todayBest}`;
    } else {
      dailyBestChip.style.display = 'none';
    }

    if (save.endless.bestFloor > 0) {
      endlessChip.textContent = `BEST F${pad2(save.endless.bestFloor)}`;
      endlessChip.className = 'ep-home-chip ep-home-chip--sonar';
    } else {
      endlessChip.textContent = 'ENDLESS';
      endlessChip.className = 'ep-home-chip';
    }

    if (showTryPrompt) {
      tutorialChip.textContent = 'TRY TUTORIAL';
      tutorialChip.className = 'ep-home-chip ep-home-chip--sonar';
      tutorialBtn.classList.add('is-coach-target');
    } else {
      tutorialChip.textContent = 'DONE';
      tutorialChip.className = 'ep-home-chip ep-home-chip--exit';
      tutorialBtn.classList.remove('is-coach-target');
    }
  }

  function syncAll(refreshFromStorage = false): void {
    if (destroyed) return;
    const settings = ctx.getSettings();
    const save = refreshFromStorage ? ctx.refreshSave() : ctx.getSave();
    syncThemeUI(settings);
    syncAudioUI(settings);
    syncSaveUI(save);
  }

  syncAll(false);

  // Interactive ambient ripple & audio unlock on backdrop pointerdown
  function onRootPointerDown(event: PointerEvent): void {
    echoAudio.unlock();
    const target = event.target;
    if (target instanceof Element && target.closest('button, a, input, select')) {
      return;
    }
    ambient.pulseAt(event.clientX, event.clientY);
  }

  root.addEventListener('pointerdown', onRootPointerDown);

  themeBtn.addEventListener('click', () => {
    const current = ctx.getSettings();
    const nextTheme: ResolvedTheme = resolveTheme(current.theme) === 'dark' ? 'light' : 'dark';
    const next = ctx.updateSettings({ theme: nextTheme });
    applyThemeToDom(next);
    syncThemeUI(next);
  });

  muteBtn.addEventListener('click', () => {
    const current = ctx.getSettings();
    const wasMuted = !current.soundEnabled || current.volume <= 0;
    const nextEnabled = wasMuted ? true : false;
    const nextVolume = wasMuted && current.volume <= 0 ? 0.75 : current.volume;
    const next = ctx.updateSettings({ soundEnabled: nextEnabled, volume: nextVolume });
    echoAudio.setConfig(next.soundEnabled, next.volume, next.haptics);
    if (nextEnabled) {
      echoAudio.unlock();
      echoAudio.playPing();
    }
    syncAudioUI(next);
  });

  settingsBtn.addEventListener('click', () => {
    echoAudio.unlock();
    ctx.openSettings();
  });

  primaryBtn.addEventListener('click', () => {
    echoAudio.unlock();
    const targetSector = resolveContinueSector(ctx.getSave());
    void ctx.launchGame({ mode: 'campaign', sectorId: targetSector.id });
  });

  sectorsBtn.addEventListener('click', () => {
    echoAudio.unlock();
    void ctx.navigate('sectors');
  });

  dailyBtn.addEventListener('click', () => {
    echoAudio.unlock();
    void ctx.launchGame({ mode: 'daily', utcDate: getUtcDateKey() });
  });

  endlessBtn.addEventListener('click', () => {
    echoAudio.unlock();
    void ctx.launchGame({ mode: 'endless' });
  });

  tutorialBtn.addEventListener('click', () => {
    echoAudio.unlock();
    void ctx.launchGame({ mode: 'tutorial' });
  });

  // Sync theme/audio/save seamlessly when Settings Modal or system theme updates
  const rootObserver =
    typeof MutationObserver !== 'undefined' && document.documentElement
      ? new MutationObserver(() => {
          if (destroyed) return;
          const attrTheme = document.documentElement.getAttribute('data-theme');
          if ((attrTheme === 'dark' || attrTheme === 'light') && attrTheme !== lastAmbientTheme) {
            lastAmbientTheme = attrTheme;
            ambient.setTheme(attrTheme);
          }
          syncAll(false);
        })
      : null;

  if (rootObserver) {
    rootObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-motion'],
    });
  }

  let modalWasOpen = Boolean(document.querySelector('[data-settings-backdrop="true"]'));
  const bodyObserver =
    typeof MutationObserver !== 'undefined' && document.body
      ? new MutationObserver(() => {
          if (destroyed) return;
          const modalOpen = Boolean(document.querySelector('[data-settings-backdrop="true"]'));
          if (modalWasOpen && !modalOpen) {
            syncAll(true);
          }
          modalWasOpen = modalOpen;
        })
      : null;

  if (bodyObserver) {
    bodyObserver.observe(document.body, { childList: true });
  }

  function onDocumentSettingsInteraction(event: Event): void {
    if (destroyed) return;
    const target = event.target;
    if (target instanceof Element && target.closest('[data-settings-backdrop="true"]')) {
      queueMicrotask(() => syncAll(true));
    }
  }

  document.addEventListener('click', onDocumentSettingsInteraction);
  document.addEventListener('input', onDocumentSettingsInteraction);
  document.addEventListener('change', onDocumentSettingsInteraction);

  return {
    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      root.removeEventListener('pointerdown', onRootPointerDown);
      document.removeEventListener('click', onDocumentSettingsInteraction);
      document.removeEventListener('input', onDocumentSettingsInteraction);
      document.removeEventListener('change', onDocumentSettingsInteraction);
      rootObserver?.disconnect();
      bodyObserver?.disconnect();
      ambient.destroy();
    },
  };
}
