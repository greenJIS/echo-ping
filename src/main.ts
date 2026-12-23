import './styles/tokens.css';
import './styles/animations.css';
import './styles/app.css';

import { echoAudio } from './audio/synth';
import {
  loadSaveData,
  loadSettings,
  saveSettings,
  type SaveState,
  type SettingsState,
} from './state/storage';
import { applyThemeToDom, watchSystemTheme } from './state/theme';
import type { AppContext, GameLaunchParams } from './ui/appContext';
import { createRouter, type RouteName, type Router, type ScreenModule } from './ui/router';
import { mountSplash } from './ui/splash';

let settingsToastTimer: number | null = null;

function showSettingsLoadToast(root: HTMLElement): void {
  if (settingsToastTimer !== null) {
    window.clearTimeout(settingsToastTimer);
    settingsToastTimer = null;
  }
  root.querySelector('[data-settings-toast="true"]')?.remove();

  const toast = document.createElement('div');
  toast.className = 'glass-pill';
  toast.dataset.settingsToast = 'true';
  toast.setAttribute('role', 'status');
  toast.setAttribute('aria-live', 'polite');
  toast.style.position = 'fixed';
  toast.style.left = '50%';
  toast.style.bottom = 'max(16px, var(--safe-bottom))';
  toast.style.transform = 'translateX(-50%)';
  toast.style.zIndex = '950';
  toast.style.maxWidth = 'calc(100dvw - 24px)';
  toast.style.padding = '8px 12px 8px 16px';
  toast.style.gap = '10px';
  toast.style.fontSize = '0.8rem';
  toast.style.fontWeight = '600';

  const msg = document.createElement('span');
  msg.textContent = 'Settings unavailable offline. Try again.';

  const dismiss = (): void => {
    if (settingsToastTimer !== null) {
      window.clearTimeout(settingsToastTimer);
      settingsToastTimer = null;
    }
    toast.remove();
  };

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', 'Dismiss notice');
  closeBtn.textContent = '✕';
  closeBtn.style.minWidth = '28px';
  closeBtn.style.minHeight = '28px';
  closeBtn.style.borderRadius = 'var(--radius-pill)';
  closeBtn.style.border = '1px solid var(--border-glass-subtle)';
  closeBtn.style.fontSize = '0.75rem';
  closeBtn.style.fontWeight = '700';
  closeBtn.style.lineHeight = '1';
  closeBtn.style.flexShrink = '0';
  closeBtn.addEventListener('click', dismiss);

  toast.append(msg, closeBtn);
  root.appendChild(toast);

  settingsToastTimer = window.setTimeout(dismiss, 4500);
}

function renderBootFallback(root: HTMLElement, onRetry: () => void): void {
  const existing = root.querySelector('[data-boot-fallback="true"]');
  existing?.remove();

  const backdrop = document.createElement('div');
  backdrop.className = 'glass-backdrop';
  backdrop.dataset.bootFallback = 'true';

  const modal = document.createElement('div');
  modal.className = 'glass-modal';
  modal.setAttribute('role', 'alertdialog');
  modal.setAttribute('aria-modal', 'true');
  modal.style.padding = '24px 22px';
  modal.style.display = 'flex';
  modal.style.flexDirection = 'column';
  modal.style.alignItems = 'center';
  modal.style.gap = '14px';
  modal.style.textAlign = 'center';

  const title = document.createElement('h1');
  title.textContent = 'Signal Interrupted';
  title.style.margin = '0';
  title.style.fontSize = '1.35rem';
  title.style.fontWeight = '700';

  const message = document.createElement('p');
  message.textContent = 'Echo Ping could not load initial assets. Check your connection and try again.';
  message.style.margin = '0';
  message.style.fontSize = '0.875rem';
  message.style.lineHeight = '1.45';
  message.style.color = 'var(--text-muted)';

  const retryBtn = document.createElement('button');
  retryBtn.type = 'button';
  retryBtn.className = 'glass-pill';
  retryBtn.textContent = 'RETRY BOOT';
  retryBtn.style.minWidth = '160px';
  retryBtn.style.fontFamily = 'var(--font-mono)';
  retryBtn.style.fontSize = '0.8rem';
  retryBtn.style.fontWeight = '700';
  retryBtn.style.letterSpacing = '0.06em';
  retryBtn.style.backgroundColor = 'var(--sonar-soft)';
  retryBtn.style.borderColor = 'var(--sonar)';
  retryBtn.addEventListener('click', () => {
    backdrop.remove();
    onRetry();
  });

  modal.append(title, message, retryBtn);
  backdrop.appendChild(modal);
  root.appendChild(backdrop);
  retryBtn.focus({ preventScroll: true });
}

function bootstrap(): void {
  const appRoot = document.getElementById('app');
  if (!appRoot) {
    throw new Error('Missing #app root element');
  }

  let settings: SettingsState = loadSettings();
  let save: SaveState = loadSaveData();

  applyThemeToDom(settings);
  echoAudio.setConfig(settings.soundEnabled, settings.volume, settings.haptics);

  let router: Router | null = null;

  const ctx: AppContext = {
    getSettings: () => settings,
    updateSettings(patch: Partial<SettingsState>): SettingsState {
      settings = saveSettings({ ...settings, ...patch });
      applyThemeToDom(settings);
      echoAudio.setConfig(settings.soundEnabled, settings.volume, settings.haptics);
      return settings;
    },
    getSave: () => save,
    refreshSave(): SaveState {
      save = loadSaveData();
      return save;
    },
    navigate(route: RouteName, params?: unknown): Promise<void> {
      return router ? router.navigate(route, params) : Promise.resolve();
    },
    openSettings(): void {
      void import('./ui/settingsModal')
        .then(({ openSettingsModal }) => {
          openSettingsModal({
            onSettingsChange(next) {
              settings = next;
            },
            onReplayTutorial() {
              void ctx.launchGame({ mode: 'tutorial' });
            },
            onResetProgress() {
              save = loadSaveData();
              if (router) {
                const target = router.current() === 'game' ? 'home' : router.current();
                void router.navigate(target);
              }
            },
          });
        })
        .catch((error) => {
          console.warn('Failed to load settings modal:', error);
          showSettingsLoadToast(appRoot);
        });
    },
    launchGame(params: GameLaunchParams): Promise<void> {
      return router ? router.navigate('game', params) : Promise.resolve();
    },
  };

  let preloadedHome: Promise<{ mountHomeScreen: (c: HTMLElement, ctx: AppContext) => ReturnType<ScreenModule> }> | null = null;
  const loadHomeChunk = () => {
    if (!preloadedHome) {
      preloadedHome = import('./screens/home').catch((error) => {
        preloadedHome = null;
        throw error;
      });
    }
    return preloadedHome;
  };

  router = createRouter(appRoot, {
    home: async () => {
      const mod = await loadHomeChunk();
      return (container) => mod.mountHomeScreen(container, ctx);
    },
    sectors: async () => {
      const mod = await import('./screens/sectorMap');
      return (container) => mod.mountSectorMapScreen(container, ctx);
    },
    game: async () => {
      const mod = await import('./screens/gameStage');
      return (container, params) => {
        const launchParams = (params ?? { mode: 'campaign', sectorId: 'sector-01' }) as GameLaunchParams;
        return mod.mountGameStage(container, ctx, launchParams);
      };
    },
  });

  watchSystemTheme(() => {
    applyThemeToDom(settings);
  });

  const handleFirstGestureUnlock = () => {
    echoAudio.unlock();
  };
  window.addEventListener('pointerdown', handleFirstGestureUnlock, { once: true, passive: true });
  window.addEventListener('keydown', handleFirstGestureUnlock, { once: true });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      applyThemeToDom(settings);
    }
  });

  window.addEventListener('blur', () => {
    // Re-sync audio mute/volume safely after tab/window loses focus
    echoAudio.setConfig(settings.soundEnabled, settings.volume, settings.haptics);
  });

  const startBoot = (): void => {
    void mountSplash(appRoot, async () => {
      await loadHomeChunk();
      await router!.navigate('home');
    }).catch((error) => {
      console.error('Echo Ping boot failed:', error);
      renderBootFallback(appRoot, startBoot);
    });
  };

  startBoot();
}

bootstrap();
