import { loadSettings } from '../state/storage';
import { resolveReducedMotion } from '../state/theme';

export type StatusPillState = 'quiet' | 'investigating' | 'alerted';

interface StatusPresentation {
  label: string;
  glyph: string;
  background: string;
  border: string;
  accent: string;
  shadow: string;
  pulsing: boolean;
}

const STATUS_META: Record<StatusPillState, StatusPresentation> = {
  quiet: {
    label: 'QUIET',
    glyph: '●',
    background: 'var(--sonar-soft)',
    border: 'var(--border-glass)',
    accent: 'var(--sonar)',
    shadow: 'var(--shadow-glass)',
    pulsing: false,
  },
  investigating: {
    label: 'INVESTIGATING',
    glyph: '?',
    background: 'var(--chime-soft)',
    border: 'var(--chime)',
    accent: 'var(--chime)',
    shadow: '0 0 0 1px var(--chime-soft), var(--shadow-glass)',
    pulsing: true,
  },
  alerted: {
    label: 'ALERTED',
    glyph: '!',
    background: 'var(--hunter-soft)',
    border: 'var(--hunter)',
    accent: 'var(--hunter)',
    shadow: '0 0 0 2px var(--hunter-soft), var(--shadow-glass)',
    pulsing: true,
  },
};

const activeWidthAnims = new WeakMap<HTMLElement, Animation>();
const originalOverflows = new WeakMap<HTMLElement, string>();

function isReducedMotion(): boolean {
  return resolveReducedMotion(loadSettings().motion);
}

function triggerClassAnimation(el: HTMLElement, className: 'counter-pop' | 'counter-roll'): void {
  el.classList.remove('counter-pop', 'counter-roll');
  if (isReducedMotion()) {
    return;
  }
  void el.offsetWidth;
  el.classList.add(className);
}

export function createAnimatedCounter(el: HTMLElement): (value: number | string) => void {
  el.classList.add('tabular-nums');
  let lastText: string | null = el.textContent && el.textContent.length > 0 ? el.textContent : null;

  return (value: number | string): void => {
    const nextText = String(value);
    if (lastText === null) {
      el.textContent = nextText;
      lastText = nextText;
      return;
    }
    if (nextText === lastText) {
      return;
    }

    const animClass: 'counter-pop' | 'counter-roll' =
      typeof value === 'number' ? 'counter-pop' : 'counter-roll';
    el.textContent = nextText;
    lastText = nextText;
    triggerClassAnimation(el, animClass);
  };
}

function getOrCreateStatusParts(el: HTMLElement): { glyphEl: HTMLElement; labelEl: HTMLElement } {
  const existingGlyph = el.querySelector<HTMLElement>('[data-status-glyph="true"]');
  const existingLabel = el.querySelector<HTMLElement>('[data-status-label="true"]');
  if (existingGlyph && existingLabel) {
    return { glyphEl: existingGlyph, labelEl: existingLabel };
  }

  el.textContent = '';

  const glyphEl = document.createElement('span');
  glyphEl.dataset.statusGlyph = 'true';
  glyphEl.setAttribute('aria-hidden', 'true');
  glyphEl.className = 'mono';
  glyphEl.style.display = 'inline-flex';
  glyphEl.style.alignItems = 'center';
  glyphEl.style.justifyContent = 'center';
  glyphEl.style.width = '1.15em';
  glyphEl.style.height = '1.15em';
  glyphEl.style.fontWeight = '700';
  glyphEl.style.lineHeight = '1';
  glyphEl.style.flexShrink = '0';

  const labelEl = document.createElement('span');
  labelEl.dataset.statusLabel = 'true';
  labelEl.className = 'mono';
  labelEl.style.fontSize = '0.75rem';
  labelEl.style.fontWeight = '700';
  labelEl.style.letterSpacing = '0.06em';
  labelEl.style.lineHeight = '1';
  labelEl.style.whiteSpace = 'nowrap';

  el.append(glyphEl, labelEl);
  return { glyphEl, labelEl };
}

function animateWidthResize(el: HTMLElement, fromWidth: number): void {
  const prevAnim = activeWidthAnims.get(el);
  if (prevAnim) {
    activeWidthAnims.delete(el);
    prevAnim.cancel();
  }

  const restoreOverflow = () => {
    if (!originalOverflows.has(el)) return;
    const restored = originalOverflows.get(el) ?? '';
    originalOverflows.delete(el);
    el.style.overflow = restored;
  };

  if (isReducedMotion() || fromWidth <= 0 || typeof el.animate !== 'function') {
    restoreOverflow();
    return;
  }

  const toWidth = el.getBoundingClientRect().width;
  if (Math.abs(toWidth - fromWidth) < 1) {
    restoreOverflow();
    return;
  }

  if (!originalOverflows.has(el)) {
    originalOverflows.set(el, el.style.overflow);
  }
  el.style.overflow = 'hidden';

  const anim = el.animate(
    [{ width: `${fromWidth}px` }, { width: `${toWidth}px` }],
    {
      duration: 220,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
    },
  );
  activeWidthAnims.set(el, anim);

  const cleanup = () => {
    if (activeWidthAnims.get(el) !== anim) {
      return;
    }
    activeWidthAnims.delete(el);
    restoreOverflow();
  };
  anim.addEventListener('finish', cleanup, { once: true });
  anim.addEventListener('cancel', cleanup, { once: true });
}

export function setStatusPill(el: HTMLElement, status: StatusPillState): void {
  const meta = STATUS_META[status];
  const prevStatus = el.dataset.status;

  if (!el.hasAttribute('role')) {
    el.setAttribute('role', 'status');
  }
  if (!el.hasAttribute('aria-live')) {
    el.setAttribute('aria-live', 'polite');
  }

  el.style.whiteSpace = 'nowrap';
  el.style.transition =
    'background-color var(--duration-theme) var(--ease-theme), ' +
    'border-color var(--duration-theme) var(--ease-theme), ' +
    'color var(--duration-theme) var(--ease-theme), ' +
    'box-shadow var(--duration-theme) var(--ease-theme)';

  const existingParts =
    el.querySelector('[data-status-glyph="true"]') && el.querySelector('[data-status-label="true"]');
  if (prevStatus === status && existingParts) {
    return;
  }

  const hasPrevious = prevStatus !== undefined && prevStatus !== '' && Boolean(existingParts);
  const fromWidth = hasPrevious ? el.getBoundingClientRect().width : 0;

  const { glyphEl, labelEl } = getOrCreateStatusParts(el);

  el.dataset.status = status;
  el.style.backgroundColor = meta.background;
  el.style.borderColor = meta.border;
  el.style.color = 'var(--text)';
  el.style.boxShadow = meta.shadow;

  glyphEl.textContent = meta.glyph;
  glyphEl.style.color = meta.accent;
  labelEl.textContent = meta.label;

  el.classList.toggle('is-status-pulsing', meta.pulsing);

  if (hasPrevious) {
    triggerClassAnimation(labelEl, 'counter-roll');
    animateWidthResize(el, fromWidth);
  }
}
