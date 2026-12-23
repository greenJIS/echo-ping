import { echoAudio } from '../audio/synth';
import { loadSettings } from '../state/storage';
import { resolveReducedMotion, watchSystemTheme } from '../state/theme';

const MIN_SPLASH_MS = 300;
const FONT_READY_TIMEOUT_MS = 2500;
const EXIT_RING_MS = 420;
const EXIT_FADE_MS = 300;
const EXIT_REDUCED_FADE_MS = 120;

function isReducedMotion(): boolean {
  return resolveReducedMotion(loadSettings().motion);
}

function waitForFontsReady(timeoutMs = FONT_READY_TIMEOUT_MS): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document) || !document.fonts?.ready) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(finish, timeoutMs);
    document.fonts.ready.then(finish, finish);
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

function createSonarEmblem(reducedMotion: boolean): {
  emblem: HTMLElement;
  stopLoops: () => void;
} {
  const emblem = document.createElement('div');
  emblem.setAttribute('aria-hidden', 'true');
  emblem.style.position = 'relative';
  emblem.style.width = '104px';
  emblem.style.height = '104px';
  emblem.style.display = 'grid';
  emblem.style.placeItems = 'center';

  const loopingRings: HTMLElement[] = [];

  if (reducedMotion) {
    const outer = document.createElement('span');
    outer.style.position = 'absolute';
    outer.style.inset = '6px';
    outer.style.borderRadius = '50%';
    outer.style.border = '1.5px solid var(--sonar)';
    outer.style.opacity = '0.28';

    const inner = document.createElement('span');
    inner.style.position = 'absolute';
    inner.style.inset = '22px';
    inner.style.borderRadius = '50%';
    inner.style.border = '1.5px solid var(--sonar)';
    inner.style.opacity = '0.52';

    emblem.append(outer, inner);
  } else {
    const baseRing = document.createElement('span');
    baseRing.style.position = 'absolute';
    baseRing.style.inset = '22px';
    baseRing.style.borderRadius = '50%';
    baseRing.style.border = '1.5px solid var(--sonar)';
    baseRing.style.opacity = '0.32';
    emblem.append(baseRing);

    const delays = ['0ms', '600ms', '1200ms'];
    for (const animDelay of delays) {
      const ring = document.createElement('span');
      ring.style.position = 'absolute';
      ring.style.inset = '8px';
      ring.style.borderRadius = '50%';
      ring.style.border = '1.5px solid var(--sonar)';
      ring.style.opacity = '0';
      ring.style.animation = `sonar-ring-expand 1800ms var(--ease-spring) ${animDelay} infinite`;
      emblem.append(ring);
      loopingRings.push(ring);
    }
  }

  const core = document.createElement('span');
  core.style.position = 'relative';
  core.style.width = '18px';
  core.style.height = '18px';
  core.style.borderRadius = '50%';
  core.style.backgroundColor = 'var(--sonar)';
  core.style.boxShadow = '0 0 22px var(--sonar-glow)';
  emblem.append(core);

  return {
    emblem,
    stopLoops(): void {
      for (const ring of loopingRings) {
        ring.style.animation = 'none';
        ring.style.opacity = '0.24';
        ring.style.transform = 'scale(0.82)';
      }
    },
  };
}

function exitReducedFade(overlay: HTMLElement): Promise<void> {
  overlay.style.pointerEvents = 'none';
  overlay.style.transition = `opacity ${EXIT_REDUCED_FADE_MS}ms ease`;
  void overlay.offsetWidth;
  overlay.style.opacity = '0';

  return new Promise<void>((resolve) => {
    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      window.clearTimeout(timer);
      overlay.remove();
      resolve();
    };
    const timer = window.setTimeout(done, EXIT_REDUCED_FADE_MS + 30);
    overlay.addEventListener(
      'transitionend',
      (event) => {
        if (event.target === overlay && event.propertyName === 'opacity') {
          done();
        }
      },
      { once: true },
    );
  });
}

function exitSonarPulse(root: HTMLElement, overlay: HTMLElement): Promise<void> {
  overlay.style.pointerEvents = 'none';

  const ringHost = document.createElement('div');
  ringHost.setAttribute('aria-hidden', 'true');
  ringHost.style.position = 'fixed';
  ringHost.style.inset = '0';
  ringHost.style.zIndex = '1001';
  ringHost.style.display = 'grid';
  ringHost.style.placeItems = 'center';
  ringHost.style.pointerEvents = 'none';
  ringHost.style.overflow = 'hidden';

  const exitRing = document.createElement('span');
  exitRing.className = 'splash-exit-ring';
  exitRing.style.width = '120px';
  exitRing.style.height = '120px';
  exitRing.style.borderRadius = '50%';
  exitRing.style.border = '2px solid var(--sonar)';
  exitRing.style.boxShadow = '0 0 28px var(--sonar-glow)';
  ringHost.append(exitRing);
  root.appendChild(ringHost);

  overlay.style.transition = `opacity ${EXIT_FADE_MS}ms ease`;
  void overlay.offsetWidth;
  overlay.style.opacity = '0';

  return new Promise<void>((resolve) => {
    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      window.clearTimeout(timer);
      overlay.remove();
      ringHost.remove();
      resolve();
    };
    const timer = window.setTimeout(done, EXIT_RING_MS + 40);
    exitRing.addEventListener('animationend', done, { once: true });
  });
}

export async function mountSplash(root: HTMLElement, onReady: () => Promise<void>): Promise<void> {
  const startTime = performance.now();
  const initialReduced = isReducedMotion();

  const overlay = document.createElement('div');
  overlay.setAttribute('role', 'status');
  overlay.setAttribute('aria-live', 'polite');
  overlay.style.position = 'fixed';
  overlay.style.inset = '0';
  overlay.style.zIndex = '1000';
  overlay.style.display = 'grid';
  overlay.style.placeItems = 'center';
  overlay.style.backgroundColor = 'var(--bg)';
  overlay.style.color = 'var(--text)';
  overlay.style.overflow = 'hidden';
  overlay.style.padding =
    'max(24px, var(--safe-top)) max(24px, var(--safe-right)) max(24px, var(--safe-bottom)) max(24px, var(--safe-left))';
  overlay.style.transition =
    'background-color var(--duration-theme) var(--ease-theme), color var(--duration-theme) var(--ease-theme)';

  const stack = document.createElement('div');
  stack.style.display = 'flex';
  stack.style.flexDirection = 'column';
  stack.style.alignItems = 'center';
  stack.style.gap = '20px';
  stack.style.textAlign = 'center';

  const { emblem, stopLoops } = createSonarEmblem(initialReduced);

  const wordmark = document.createElement('h1');
  wordmark.textContent = 'ECHO PING';
  wordmark.style.margin = '0';
  wordmark.style.fontFamily = 'var(--font-sans)';
  wordmark.style.fontSize = 'clamp(1.75rem, 5vw, 2.35rem)';
  wordmark.style.fontWeight = '700';
  wordmark.style.letterSpacing = '0.22em';
  wordmark.style.paddingLeft = '0.22em';
  wordmark.style.lineHeight = '1.1';
  wordmark.style.color = 'var(--text)';

  const barWrap = document.createElement('div');
  barWrap.setAttribute('role', 'progressbar');
  barWrap.setAttribute('aria-label', 'Loading progress');
  barWrap.setAttribute('aria-valuemin', '0');
  barWrap.setAttribute('aria-valuemax', '100');
  barWrap.setAttribute('aria-valuenow', '10');
  barWrap.style.width = 'min(220px, 68vw)';
  barWrap.style.height = '3px';
  barWrap.style.borderRadius = 'var(--radius-pill)';
  barWrap.style.backgroundColor = 'var(--border-glass-subtle)';
  barWrap.style.overflow = 'hidden';

  const barFill = document.createElement('div');
  barFill.style.width = '100%';
  barFill.style.height = '100%';
  barFill.style.backgroundColor = 'var(--sonar)';
  barFill.style.borderRadius = 'var(--radius-pill)';
  barFill.style.transformOrigin = 'left center';
  barFill.style.transform = 'scaleX(0.1)';
  barFill.style.transition = initialReduced
    ? 'none'
    : 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)';
  barWrap.append(barFill);

  const statusText = document.createElement('p');
  statusText.className = 'mono';
  statusText.textContent = 'CALIBRATING SONAR…';
  statusText.style.margin = '0';
  statusText.style.fontSize = '0.6875rem';
  statusText.style.fontWeight = '700';
  statusText.style.letterSpacing = '0.1em';
  statusText.style.textTransform = 'uppercase';
  statusText.style.color = 'var(--text-muted)';

  stack.append(emblem, wordmark, barWrap, statusText);
  overlay.append(stack);
  root.appendChild(overlay);

  const unwatch = watchSystemTheme(() => {
    if (isReducedMotion()) {
      stopLoops();
      barFill.style.transition = 'none';
    }
  });

  let progress = 0.1;
  const advance = (delta: number, message?: string) => {
    progress = Math.min(1, progress + delta);
    barFill.style.transform = `scaleX(${progress.toFixed(3)})`;
    barWrap.setAttribute('aria-valuenow', String(Math.round(progress * 100)));
    if (message) {
      statusText.textContent = message;
    }
  };

  let readyError: unknown = null;
  let hasError = false;

  try {
    try {
      echoAudio.init();
    } catch {
      // Audio remains lazy-unlocked on first gesture if unavailable
    }
    advance(0.15, 'SYNCING ACOUSTICS…');

    let homeDone = false;
    const fontsTask = waitForFontsReady().then(() => {
      advance(0.3, homeDone ? undefined : 'PREPARING STAGE…');
    });

    const homeTask = Promise.resolve()
      .then(() => onReady())
      .then(() => {
        homeDone = true;
        advance(0.45);
      });

    await Promise.all([fontsTask, homeTask]);
    progress = 1;
    barFill.style.transform = 'scaleX(1)';
    barWrap.setAttribute('aria-valuenow', '100');
    statusText.textContent = 'SIGNAL LOCKED';

    const elapsed = performance.now() - startTime;
    if (!isReducedMotion() && elapsed < MIN_SPLASH_MS) {
      await delay(MIN_SPLASH_MS - elapsed);
    }
  } catch (error) {
    hasError = true;
    readyError = error;
  } finally {
    unwatch();
    if (isReducedMotion()) {
      await exitReducedFade(overlay);
    } else {
      await exitSonarPulse(root, overlay);
    }
  }

  if (hasError) {
    throw readyError;
  }
}
