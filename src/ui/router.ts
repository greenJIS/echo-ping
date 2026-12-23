import { loadSettings } from '../state/storage';
import { resolveReducedMotion } from '../state/theme';

export type RouteName = 'home' | 'sectors' | 'game';

export interface ScreenHandle {
  destroy(): void;
}

export type ScreenModule<P = unknown> = (
  container: HTMLElement,
  params?: P,
) => ScreenHandle | Promise<ScreenHandle>;

export interface Router {
  navigate(route: RouteName, params?: unknown): Promise<void>;
  current(): RouteName;
}

const SKELETON_DELAY_MS = 80;
const SLOW_PARAM_DELAY_MS = 700;
const SCREEN_CROSSFADE_MS = 220;
const SCREEN_CROSSFADE_REDUCED_MS = 120;

const SKELETON_LABELS: Record<RouteName, string> = {
  home: 'LOADING…',
  sectors: 'LOADING…',
  game: 'LOADING SECTOR…',
};

function hasSlowQueryParam(): boolean {
  try {
    if (typeof window === 'undefined' || !window.location) {
      return false;
    }
    return new URLSearchParams(window.location.search).get('slow') === '1';
  } catch {
    return false;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

function setLayerInert(layer: HTMLElement | null, inert: boolean): void {
  if (!layer) return;
  layer.inert = inert;
  if (inert) {
    layer.setAttribute('inert', '');
  } else {
    layer.removeAttribute('inert');
  }
}

function safeDestroy(handle: ScreenHandle | null): void {
  if (!handle) return;
  try {
    handle.destroy();
  } catch {
    // Prevent screen teardown error from stranding router state
  }
}

function createSkeletonOverlay(): { overlay: HTMLElement; label: HTMLElement } {
  const overlay = document.createElement('div');
  overlay.className = 'glass-skeleton-overlay';
  overlay.setAttribute('role', 'status');
  overlay.setAttribute('aria-live', 'polite');

  const pill = document.createElement('div');
  pill.className = 'glass-skeleton';

  const arc = document.createElement('div');
  arc.className = 'skeleton-arc';
  arc.setAttribute('aria-hidden', 'true');

  const bars = document.createElement('div');
  bars.className = 'skeleton-bars';
  bars.setAttribute('aria-hidden', 'true');
  bars.style.minWidth = '56px';

  const bar1 = document.createElement('div');
  bar1.className = 'skeleton-bar';
  bar1.style.width = '100%';

  const bar2 = document.createElement('div');
  bar2.className = 'skeleton-bar';
  bar2.style.width = '68%';

  bars.append(bar1, bar2);

  const label = document.createElement('span');
  label.className = 'skeleton-label';
  label.style.whiteSpace = 'nowrap';
  label.textContent = 'LOADING…';

  pill.append(arc, bars, label);
  overlay.append(pill);

  return { overlay, label };
}

export function createRouter(
  container: HTMLElement,
  routes: Record<RouteName, () => Promise<ScreenModule>>,
): Router {
  let currentRoute: RouteName = 'home';
  let activeLayer: HTMLElement | null = null;
  let activeHandle: ScreenHandle | null = null;
  let navSeq = 0;

  let skeletonTimer: number | null = null;
  let skeletonParts: { overlay: HTMLElement; label: HTMLElement } | null = null;
  let skeletonMounted = false;

  let exitingCleanup: (() => void) | null = null;

  function flushExitingLayer(): void {
    if (!exitingCleanup) return;
    const cleanup = exitingCleanup;
    exitingCleanup = null;
    cleanup();
  }

  function clearSkeletonTimer(): void {
    if (skeletonTimer !== null) {
      window.clearTimeout(skeletonTimer);
      skeletonTimer = null;
    }
  }

  function showSkeleton(route: RouteName): void {
    if (!skeletonParts) {
      skeletonParts = createSkeletonOverlay();
    }
    skeletonParts.label.textContent = SKELETON_LABELS[route];
    skeletonParts.overlay.classList.add('backdrop-enter');
    if (!skeletonMounted) {
      container.appendChild(skeletonParts.overlay);
      skeletonMounted = true;
    }
  }

  function hideSkeleton(): void {
    clearSkeletonTimer();
    if (skeletonMounted && skeletonParts) {
      skeletonParts.overlay.remove();
      skeletonParts.overlay.classList.remove('backdrop-enter');
      skeletonMounted = false;
    }
  }

  async function navigate(route: RouteName, params?: unknown): Promise<void> {
    const seq = ++navSeq;
    const loader = routes[route];

    flushExitingLayer();
    clearSkeletonTimer();
    if (skeletonMounted && skeletonParts) {
      skeletonParts.label.textContent = SKELETON_LABELS[route];
    }

    // .glass-skeleton-overlay has pointer-events: none; lock underlying screen via inert
    container.setAttribute('aria-busy', 'true');
    setLayerInert(activeLayer, true);

    skeletonTimer = window.setTimeout(() => {
      skeletonTimer = null;
      if (seq === navSeq) {
        showSkeleton(route);
      }
    }, SKELETON_DELAY_MS);

    let nextLayer: HTMLElement | null = null;
    let nextHandle: ScreenHandle | null = null;

    try {
      const slowTask = hasSlowQueryParam() ? sleep(SLOW_PARAM_DELAY_MS) : Promise.resolve();
      const [screenFactory] = await Promise.all([loader(), slowTask]);

      if (seq !== navSeq) {
        return;
      }

      nextLayer = document.createElement('div');
      nextLayer.className = 'screen-layer';
      nextLayer.style.opacity = '0';
      nextLayer.style.zIndex = '2';
      nextLayer.style.pointerEvents = 'none';
      nextLayer.setAttribute('aria-hidden', 'true');
      setLayerInert(nextLayer, true);
      container.appendChild(nextLayer);

      const created = await screenFactory(nextLayer, params);
      nextHandle = created;

      if (seq !== navSeq) {
        safeDestroy(nextHandle);
        nextLayer.remove();
        nextLayer = null;
        nextHandle = null;
        return;
      }

      const prevLayer = activeLayer;
      const prevHandle = activeHandle;
      const reducedMotion = resolveReducedMotion(loadSettings().motion);
      const fadeMs = reducedMotion ? SCREEN_CROSSFADE_REDUCED_MS : SCREEN_CROSSFADE_MS;

      hideSkeleton();

      currentRoute = route;
      activeLayer = nextLayer;
      activeHandle = nextHandle;

      nextLayer.style.opacity = '';
      nextLayer.style.pointerEvents = '';
      nextLayer.removeAttribute('aria-hidden');
      nextLayer.classList.add('screen-enter');
      setLayerInert(nextLayer, false);
      container.removeAttribute('aria-busy');

      if (prevLayer) {
        prevLayer.style.zIndex = '1';
        prevLayer.setAttribute('aria-hidden', 'true');
        setLayerInert(prevLayer, true);
        prevLayer.style.transition = `opacity ${fadeMs}ms ease`;
        void prevLayer.offsetWidth;
        prevLayer.style.opacity = '0';

        let disposed = false;
        const finishExit = () => {
          if (disposed) return;
          disposed = true;
          window.clearTimeout(exitTimer);
          safeDestroy(prevHandle);
          prevLayer.remove();
          if (nextLayer && seq === navSeq) {
            nextLayer.style.zIndex = '';
          }
          if (exitingCleanup === finishExit) {
            exitingCleanup = null;
          }
        };

        const exitTimer = window.setTimeout(finishExit, fadeMs);
        exitingCleanup = finishExit;
      } else {
        nextLayer.style.zIndex = '';
      }
    } catch (error) {
      if (nextHandle) {
        safeDestroy(nextHandle);
      }
      if (nextLayer && nextLayer !== activeLayer) {
        nextLayer.remove();
      }
      if (seq === navSeq) {
        hideSkeleton();
        setLayerInert(activeLayer, false);
        container.removeAttribute('aria-busy');
      }
      throw error;
    }
  }

  return {
    navigate,
    current(): RouteName {
      return currentRoute;
    },
  };
}
