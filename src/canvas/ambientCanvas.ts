import {
  THEME_PALETTES,
  THEME_TRANSITION_MS,
  lerpPalette,
  type PaletteColors,
  type ResolvedTheme,
} from '../state/theme';

export interface AmbientCanvasController {
  setTheme(mode: ResolvedTheme): void;
  pulseAt(x: number, y: number): void;
  destroy(): void;
}

interface Ripple {
  x: number;
  y: number;
  startTime: number;
  duration: number;
  maxRadius: number;
  interactive: boolean;
  staticOnly: boolean;
}

interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

const MAX_RIPPLES = 8;
const AUTO_WAVE_MIN_MS = 2200;
const AUTO_WAVE_MAX_MS = 3400;
const AUTO_WAVE_DURATION_MS = 3100;
const INTERACTIVE_DURATION_MS = 1400;
const REDUCED_PULSE_DURATION_MS = 240;

function readInitialTheme(): ResolvedTheme {
  if (typeof document !== 'undefined') {
    const attr = document.documentElement?.getAttribute('data-theme');
    if (attr === 'light' || attr === 'dark') {
      return attr;
    }
  }
  return 'light';
}

function parseColor(color: string): Rgba {
  const trimmed = color.trim();
  if (trimmed.startsWith('#')) {
    const hex = trimmed.slice(1);
    if (hex.length === 6) {
      return {
        r: parseInt(hex.slice(0, 2), 16),
        g: parseInt(hex.slice(2, 4), 16),
        b: parseInt(hex.slice(4, 6), 16),
        a: 1,
      };
    }
  }
  const match =
    /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i.exec(
      trimmed,
    );
  if (match) {
    return {
      r: Number(match[1]),
      g: Number(match[2]),
      b: Number(match[3]),
      a: match[4] !== undefined ? Number(match[4]) : 1,
    };
  }
  return { r: 45, g: 212, b: 191, a: 1 };
}

function colorAlpha(color: string, alpha: number): string {
  const c = parseColor(color);
  const clamped = Math.max(0, Math.min(1, c.a * alpha));
  return `rgba(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)}, ${clamped.toFixed(3)})`;
}

function easeOutCubic(t: number): number {
  const inv = 1 - t;
  return 1 - inv * inv * inv;
}

function seededOffset(ix: number, iy: number): number {
  const n = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

export function createAmbientCanvas(
  canvas: HTMLCanvasElement,
  getMotionReduced: () => boolean,
): AmbientCanvasController {
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return {
      setTheme() {},
      pulseAt() {},
      destroy() {},
    };
  }

  let destroyed = false;
  let rafId: number | null = null;
  let viewW = 1;
  let viewH = 1;
  let dpr = 1;

  const initialTheme = readInitialTheme();
  let targetTheme: ResolvedTheme = initialTheme;
  let fromPalette: PaletteColors = { ...THEME_PALETTES[initialTheme] };
  let toPalette: PaletteColors = { ...THEME_PALETTES[initialTheme] };
  let activePalette: PaletteColors = { ...THEME_PALETTES[initialTheme] };
  let themeTransitionStart = 0;
  let themeTransitioning = false;

  const ripples: Ripple[] = [];
  let nextAutoWaveAt = performance.now() + 350;
  let wasHidden = typeof document !== 'undefined' ? document.hidden : false;
  let motionWasReduced = getMotionReduced();

  canvas.style.display = 'block';
  canvas.style.pointerEvents = 'none';

  function resize(): void {
    if (destroyed) return;
    const rect = canvas.getBoundingClientRect();
    const fallbackW = canvas.parentElement?.clientWidth || window.innerWidth || 1;
    const fallbackH = canvas.parentElement?.clientHeight || window.innerHeight || 1;
    viewW = Math.max(1, Math.round(rect.width > 0 ? rect.width : fallbackW));
    viewH = Math.max(1, Math.round(rect.height > 0 ? rect.height : fallbackH));
    dpr = Math.min(Math.max(window.devicePixelRatio || 1, 1), 3);

    const targetW = Math.max(1, Math.round(viewW * dpr));
    const targetH = Math.max(1, Math.round(viewH * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
    renderFrame(performance.now());
  }

  function scheduleNextAutoWave(now: number): void {
    const jitter = AUTO_WAVE_MIN_MS + Math.random() * (AUTO_WAVE_MAX_MS - AUTO_WAVE_MIN_MS);
    nextAutoWaveAt = now + jitter;
  }

  function pushRipple(ripple: Ripple): void {
    ripples.push(ripple);
    if (ripples.length > MAX_RIPPLES) {
      ripples.splice(0, ripples.length - MAX_RIPPLES);
    }
  }

  function spawnAutoRipple(now: number, nearCenter: boolean): void {
    const padX = Math.min(viewW * 0.16, 140);
    const padY = Math.min(viewH * 0.18, 120);
    const spanX = Math.max(1, viewW - padX * 2);
    const spanY = Math.max(1, viewH - padY * 2);
    const x = nearCenter ? viewW * 0.5 : padX + Math.random() * spanX;
    const y = nearCenter ? viewH * 0.46 : padY + Math.random() * spanY;
    const baseMax = Math.min(viewW, viewH) * 0.44;
    const maxRadius = Math.max(150, Math.min(380, baseMax));

    pushRipple({
      x,
      y,
      startTime: now,
      duration: AUTO_WAVE_DURATION_MS,
      maxRadius,
      interactive: false,
      staticOnly: false,
    });
  }

  function updateTheme(now: number, reduced: boolean): void {
    if (!themeTransitioning) return;
    const duration = reduced ? 0 : THEME_TRANSITION_MS;
    const t = duration <= 0 ? 1 : Math.min(1, Math.max(0, (now - themeTransitionStart) / duration));
    if (t >= 1) {
      activePalette = { ...toPalette };
      themeTransitioning = false;
    } else {
      activePalette = lerpPalette(fromPalette, toPalette, easeOutCubic(t));
    }
  }

  function pruneRipples(now: number, reduced: boolean): void {
    for (let i = ripples.length - 1; i >= 0; i--) {
      const r = ripples[i];
      if (reduced && !r.interactive) {
        ripples.splice(i, 1);
        continue;
      }
      if (now - r.startTime >= r.duration) {
        ripples.splice(i, 1);
      }
    }
  }

  function renderCavernBackdrop(p: PaletteColors): void {
    ctx!.fillStyle = p.bg;
    ctx!.fillRect(0, 0, viewW, viewH);

    const cx = viewW * 0.5;
    const cy = viewH * 0.44;
    const outerR = Math.max(viewW, viewH) * 0.72;
    const centerGlow = ctx!.createRadialGradient(cx, cy, 0, cx, cy, outerR);
    centerGlow.addColorStop(0, colorAlpha(p.sonar, targetTheme === 'light' ? 0.085 : 0.095));
    centerGlow.addColorStop(0.45, colorAlpha(p.sonar, targetTheme === 'light' ? 0.03 : 0.035));
    centerGlow.addColorStop(1, colorAlpha(p.bg, 0));
    ctx!.fillStyle = centerGlow;
    ctx!.fillRect(0, 0, viewW, viewH);

    const accentR = Math.max(viewW, viewH) * 0.48;
    const cornerGlow = ctx!.createRadialGradient(
      viewW * 0.16,
      viewH * 0.86,
      0,
      viewW * 0.16,
      viewH * 0.86,
      accentR,
    );
    cornerGlow.addColorStop(0, colorAlpha(p.moss, 0.06));
    cornerGlow.addColorStop(1, colorAlpha(p.bg, 0));
    ctx!.fillStyle = cornerGlow;
    ctx!.fillRect(0, 0, viewW, viewH);
  }

  function renderOrganicGrid(p: PaletteColors, now: number, reduced: boolean): void {
    const spacing = Math.max(42, Math.min(56, Math.round(Math.min(viewW, viewH) / 9)));
    const cols = Math.ceil(viewW / spacing) + 1;
    const rows = Math.ceil(viewH / spacing) + 1;
    const offsetX = Math.floor((viewW - (cols - 1) * spacing) / 2);
    const offsetY = Math.floor((viewH - (rows - 1) * spacing) / 2);
    const timeSec = now * 0.001;
    const lineBaseAlpha = targetTheme === 'light' ? 0.075 : 0.06;
    const dotBaseAlpha = targetTheme === 'light' ? 0.16 : 0.13;

    ctx!.lineWidth = 1;
    ctx!.beginPath();
    for (let ry = 0; ry < rows; ry++) {
      for (let rx = 0; rx < cols; rx++) {
        const seed = seededOffset(rx, ry);
        const x = offsetX + rx * spacing;
        const y = offsetY + ry * spacing;

        // Break segments organically so the cavern grid never looks rigid
        if (rx + 1 < cols && seed > 0.28) {
          ctx!.moveTo(x + 4, y);
          ctx!.lineTo(x + spacing - 4, y);
        }
        if (ry + 1 < rows && seededOffset(rx + 19, ry + 7) > 0.34) {
          ctx!.moveTo(x, y + 4);
          ctx!.lineTo(x, y + spacing - 4);
        }
      }
    }
    ctx!.strokeStyle = colorAlpha(p.sonar, lineBaseAlpha);
    ctx!.stroke();

    for (let ry = 0; ry < rows; ry++) {
      for (let rx = 0; rx < cols; rx++) {
        const seed = seededOffset(rx, ry);
        const x = offsetX + rx * spacing;
        const y = offsetY + ry * spacing;
        const breath = reduced
          ? 0.5
          : 0.5 + 0.5 * Math.sin(timeSec * 0.8 + rx * 0.45 + ry * 0.38 + seed * 6.28);

        let boost = 0;
        for (let i = 0; i < ripples.length; i++) {
          const r = ripples[i];
          if (r.staticOnly) continue;
          const progress = Math.min(1, Math.max(0, (now - r.startTime) / r.duration));
          const waveR = r.maxRadius * easeOutCubic(progress);
          const dist = Math.hypot(x - r.x, y - r.y);
          const band = Math.abs(dist - waveR);
          if (band < 36) {
            const falloff = (1 - band / 36) * (1 - progress);
            if (falloff > boost) boost = falloff;
          }
        }

        const alpha = dotBaseAlpha * (0.55 + 0.6 * breath) + boost * 0.42;
        const radius = (seed > 0.82 ? 1.8 : 1.25) + boost * 1.1;
        ctx!.fillStyle = colorAlpha(p.sonar, alpha);
        ctx!.beginPath();
        ctx!.arc(x, y, radius, 0, Math.PI * 2);
        ctx!.fill();
      }
    }
  }

  function renderWatermarkContours(p: PaletteColors): void {
    const cx = viewW * 0.5;
    const cy = viewH * 0.44;
    const base = Math.min(viewW, viewH);
    const radii = [base * 0.24, base * 0.38];

    ctx!.lineWidth = 1;
    ctx!.strokeStyle = colorAlpha(p.sonar, targetTheme === 'light' ? 0.08 : 0.065);
    for (const r of radii) {
      ctx!.beginPath();
      ctx!.arc(cx, cy, r, 0, Math.PI * 2);
      ctx!.stroke();
    }
  }

  function renderRipples(p: PaletteColors, now: number): void {
    for (let i = 0; i < ripples.length; i++) {
      const r = ripples[i];
      const progress = Math.min(1, Math.max(0, (now - r.startTime) / r.duration));
      const fade = (1 - progress) * (1 - progress);

      if (r.staticOnly) {
        const ringAlpha = fade * 0.45;
        ctx!.strokeStyle = colorAlpha(p.sonar, ringAlpha);
        ctx!.lineWidth = 1.6;
        ctx!.beginPath();
        ctx!.arc(r.x, r.y, r.maxRadius, 0, Math.PI * 2);
        ctx!.stroke();
        continue;
      }

      const radius = Math.max(4, r.maxRadius * easeOutCubic(progress));
      const peakAlpha = r.interactive ? 0.48 : 0.26;

      ctx!.strokeStyle = colorAlpha(p.sonar, peakAlpha * fade);
      ctx!.lineWidth = r.interactive ? 2 : 1.4;
      ctx!.beginPath();
      ctx!.arc(r.x, r.y, radius, 0, Math.PI * 2);
      ctx!.stroke();

      if (progress > 0.1) {
        const echoProgress = Math.max(0, progress - 0.1);
        const echoRadius = Math.max(2, r.maxRadius * easeOutCubic(echoProgress) * 0.82);
        ctx!.strokeStyle = colorAlpha(p.sonar, peakAlpha * 0.5 * fade);
        ctx!.lineWidth = 1;
        ctx!.beginPath();
        ctx!.arc(r.x, r.y, echoRadius, 0, Math.PI * 2);
        ctx!.stroke();
      }
    }
  }

  function renderFrame(now: number): void {
    if (destroyed) return;
    const reduced = getMotionReduced();
    if (reduced !== motionWasReduced) {
      motionWasReduced = reduced;
      if (!reduced) {
        nextAutoWaveAt = now + 300;
      }
    }

    updateTheme(now, reduced);
    pruneRipples(now, reduced);

    if (!reduced && !wasHidden && now >= nextAutoWaveAt) {
      spawnAutoRipple(now, ripples.length === 0);
      scheduleNextAutoWave(now);
    }

    const p = activePalette;
    renderCavernBackdrop(p);
    renderWatermarkContours(p);
    renderOrganicGrid(p, now, reduced);
    renderRipples(p, now);
  }

  function shouldKeepLooping(reduced: boolean): boolean {
    if (destroyed || wasHidden) return false;
    if (!reduced) return true;
    return themeTransitioning || ripples.length > 0;
  }

  function tick(now: number): void {
    rafId = null;
    if (destroyed || wasHidden) return;
    renderFrame(now);
    if (shouldKeepLooping(getMotionReduced())) {
      rafId = requestAnimationFrame(tick);
    }
  }

  function ensureLoop(): void {
    if (destroyed || wasHidden || rafId !== null) return;
    if (shouldKeepLooping(getMotionReduced())) {
      rafId = requestAnimationFrame(tick);
    }
  }

  function stopLoop(): void {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function handleVisibilityChange(): void {
    if (destroyed) return;
    wasHidden = document.hidden;
    if (wasHidden) {
      stopLoop();
    } else {
      const now = performance.now();
      if (!getMotionReduced()) {
        scheduleNextAutoWave(now);
      }
      renderFrame(now);
      ensureLoop();
    }
  }

  const resizeObserver =
    typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => resize()) : null;
  if (resizeObserver) {
    resizeObserver.observe(canvas);
  } else {
    window.addEventListener('resize', resize);
  }

  const mutationObserver =
    typeof MutationObserver !== 'undefined' && document.documentElement
      ? new MutationObserver(() => {
          if (destroyed) return;
          const now = performance.now();
          renderFrame(now);
          ensureLoop();
        })
      : null;
  if (mutationObserver) {
    mutationObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-motion'],
    });
  }

  document.addEventListener('visibilitychange', handleVisibilityChange);

  resize();
  if (!getMotionReduced() && !wasHidden) {
    spawnAutoRipple(performance.now(), true);
    scheduleNextAutoWave(performance.now());
  }
  ensureLoop();

  return {
    setTheme(mode: ResolvedTheme): void {
      if (destroyed) return;
      targetTheme = mode;
      const nextPalette = THEME_PALETTES[mode];
      const now = performance.now();

      if (getMotionReduced()) {
        fromPalette = { ...nextPalette };
        toPalette = { ...nextPalette };
        activePalette = { ...nextPalette };
        themeTransitioning = false;
        renderFrame(now);
        return;
      }

      fromPalette = { ...activePalette };
      toPalette = { ...nextPalette };
      themeTransitionStart = now;
      themeTransitioning = true;
      renderFrame(now);
      ensureLoop();
    },

    pulseAt(x: number, y: number): void {
      if (destroyed) return;
      const rect = canvas.getBoundingClientRect();
      const lx = x - rect.left;
      const ly = y - rect.top;
      const now = performance.now();
      const reduced = getMotionReduced();

      pushRipple({
        x: lx,
        y: ly,
        startTime: now,
        duration: reduced ? REDUCED_PULSE_DURATION_MS : INTERACTIVE_DURATION_MS,
        maxRadius: reduced ? 38 : Math.max(96, Math.min(200, Math.min(viewW, viewH) * 0.28)),
        interactive: true,
        staticOnly: reduced,
      });

      renderFrame(now);
      ensureLoop();
    },

    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      stopLoop();
      if (resizeObserver) {
        resizeObserver.disconnect();
      } else {
        window.removeEventListener('resize', resize);
      }
      if (mutationObserver) {
        mutationObserver.disconnect();
      }
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      ripples.length = 0;
    },
  };
}
