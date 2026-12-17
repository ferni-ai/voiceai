/**
 * In-call "Connect" chip (#3331): when the voice agent pushes a single-use
 * connect invite over the room data channel, show a non-intrusive one-tap
 * chip on the call screen that opens `/connect#i=<invite>` in a new tab.
 *
 * Guardrails:
 * - Off by default unless explicitly enabled (window.__FERNI_CONNECT_CHIP__ === true).
 * - Strict 43-char base64url invite validation matching `connect-invites.ts`.
 * - At most one chip per call, 30-minute auto-expiry TTL, suppressed & dismissed on
 *   any crisis hold via `crisis-face-hold.ts`, and reset on call end via `call-end.ts`.
 *
 * @module ui/connect-invite-chip
 */

import { isCrisisFaceHeld, onCrisisHoldStart } from './face/crisis-face-hold.js';
import { CONNECT_PAGE_PATH } from './connect-invite-page.ui.js';

export const CONNECT_CHIP_TTL_MS = 30 * 60 * 1000;
const INVITE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const DISALLOWED_LABEL_PATTERN = /(?<![a-z])(ai|a\.i\.|artificial\s+intelligence)(?![a-z])/i;
const SUPPORTED_INTEGRATIONS = new Set(['calendar']);
const CHIP_ID = 'ferni-connect-invite-chip';
const STYLE_ID = 'ferni-connect-invite-chip-styles';

export interface ConnectInviteOffer {
  readonly integration: string;
  readonly invite: string;
  readonly label: string;
  readonly consentLine: string;
  readonly expiresAt: number;
}

export function buildConnectInviteUrl(invite: string): string {
  return `${CONNECT_PAGE_PATH}#i=${invite}`;
}

export function parseConnectInviteMessage(
  raw: Record<string, unknown>,
  now = Date.now(),
  ttlMs = CONNECT_CHIP_TTL_MS
): ConnectInviteOffer | null {
  if (raw.type !== 'connect_invite') return null;
  const integration = typeof raw.integration === 'string' ? raw.integration.trim() : '';
  if (!SUPPORTED_INTEGRATIONS.has(integration)) return null;
  const invite = typeof raw.invite === 'string' ? raw.invite : '';
  if (!INVITE_TOKEN_PATTERN.test(invite)) return null;
  const rawLabel = typeof raw.label === 'string' ? raw.label.trim() : '';
  const safeLabel =
    rawLabel && rawLabel.length <= 60 && !DISALLOWED_LABEL_PATTERN.test(rawLabel)
      ? rawLabel
      : 'Connect Google Calendar';
  return {
    integration,
    invite,
    label: safeLabel,
    consentLine: 'Opens Google Calendar sign-in so Ferni can check your schedule.',
    expiresAt: now + ttlMs,
  };
}

export class ConnectInviteChipController {
  private activeOffer: ConnectInviteOffer | null = null;
  private offeredThisCall = false;
  private crisisThisCall = false;

  get offer(): ConnectInviteOffer | null {
    return this.activeOffer;
  }

  receive(
    raw: Record<string, unknown>,
    opts: { flagEnabled: boolean; hadCrisis: boolean; now?: number; ttlMs?: number }
  ): ConnectInviteOffer | null {
    const now = opts.now ?? Date.now();
    if (opts.hadCrisis) {
      this.markCrisis();
      return null;
    }
    if (!opts.flagEnabled || this.crisisThisCall || this.offeredThisCall) return null;
    const parsed = parseConnectInviteMessage(raw, now, opts.ttlMs ?? CONNECT_CHIP_TTL_MS);
    if (!parsed) return null;
    this.offeredThisCall = true;
    this.activeOffer = parsed;
    return parsed;
  }

  /** Sticky for the rest of the current call: clears any visible offer and blocks future ones. */
  markCrisis(): void {
    this.crisisThisCall = true;
    this.activeOffer = null;
  }

  consume(now = Date.now()): string | null {
    const current = this.activeOffer;
    this.activeOffer = null;
    if (!current || this.crisisThisCall || now >= current.expiresAt) return null;
    return buildConnectInviteUrl(current.invite);
  }

  expireIfNeeded(now = Date.now()): boolean {
    if (this.activeOffer && now >= this.activeOffer.expiresAt) {
      this.activeOffer = null;
      return true;
    }
    return false;
  }

  dismiss(): void {
    this.activeOffer = null;
  }

  resetForCall(): void {
    this.activeOffer = null;
    this.offeredThisCall = false;
    this.crisisThisCall = false;
  }
}

function injectStyles(): void {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .ferni-connect-chip {
      position: fixed; left: 50%; bottom: calc(var(--space-16, 64px) + var(--space-4, 16px));
      transform: translateX(-50%); z-index: var(--z-banner); max-width: min(420px, calc(100vw - 32px));
      display: flex; align-items: center; gap: var(--space-3, 12px);
      padding: var(--space-3, 12px) var(--space-4, 16px);
      background: var(--color-background-elevated); color: var(--color-text-primary);
      border: 1px solid var(--color-border-subtle); border-radius: var(--radius-full, 999px);
      box-shadow: var(--shadow-md); font-family: var(--font-body);
    }
    .ferni-connect-chip__body { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .ferni-connect-chip__action {
      min-height: 44px; padding: 0 var(--space-4, 16px); border: 0;
      border-radius: var(--radius-full, 999px); cursor: pointer;
      background: var(--color-accent-primary); color: var(--color-text-on-accent);
      font: inherit; font-weight: var(--font-weight-semibold, 600);
    }
    .ferni-connect-chip__sub { margin: 0; font-size: var(--text-xs); color: var(--color-text-secondary); }
    .ferni-connect-chip__close {
      min-width: 44px; min-height: 44px; border: 0; background: transparent;
      color: var(--color-text-secondary); cursor: pointer; font-size: var(--text-lg);
    }
  `;
  document.head.appendChild(style);
}

let expiryTimer: ReturnType<typeof setTimeout> | null = null;

function clearExpiryTimer(): void {
  if (expiryTimer !== null) {
    clearTimeout(expiryTimer);
    expiryTimer = null;
  }
}

export function dismissConnectInviteChip(): void {
  clearExpiryTimer();
  if (typeof document !== 'undefined') document.getElementById(CHIP_ID)?.remove();
}

export function renderConnectInviteChip(
  controller: ConnectInviteChipController,
  opts: {
    container?: HTMLElement;
    openUrl?: (url: string) => void;
    now?: () => number;
  } = {}
): HTMLElement | null {
  dismissConnectInviteChip();
  const offer = controller.offer;
  if (!offer || typeof document === 'undefined') return null;

  injectStyles();
  const chip = document.createElement('aside');
  chip.id = CHIP_ID;
  chip.className = 'ferni-connect-chip';
  chip.setAttribute('role', 'region');
  chip.setAttribute('aria-label', offer.label);

  const action = document.createElement('button');
  action.type = 'button';
  action.className = 'ferni-connect-chip__action';
  action.textContent = offer.label;
  action.addEventListener('click', () => {
    const url = controller.consume(opts.now?.() ?? Date.now());
    dismissConnectInviteChip();
    if (!url) return;
    if (opts.openUrl) {
      opts.openUrl(url);
    } else if (typeof window !== 'undefined') {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  });

  const body = document.createElement('div');
  body.className = 'ferni-connect-chip__body';
  const sub = document.createElement('p');
  sub.className = 'ferni-connect-chip__sub';
  sub.textContent = offer.consentLine;
  body.append(action, sub);

  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'ferni-connect-chip__close';
  close.setAttribute('aria-label', 'Dismiss');
  close.textContent = '×';
  close.addEventListener('click', () => {
    controller.dismiss();
    dismissConnectInviteChip();
  });

  chip.append(body, close);
  (opts.container ?? document.body).appendChild(chip);

  const nowMs = opts.now?.() ?? Date.now();
  const remainingMs = Math.max(0, offer.expiresAt - nowMs);
  expiryTimer = setTimeout(() => {
    expiryTimer = null;
    if (controller.expireIfNeeded(opts.now?.() ?? Date.now())) {
      dismissConnectInviteChip();
    }
  }, remainingMs);

  return chip;
}

declare global {
  interface Window {
    __FERNI_CONNECT_CHIP__?: boolean;
  }
}

const runtimeController = new ConnectInviteChipController();

// Any crisis hold (crisis_detected, emotional_intervention, concernLevel='crisis')
// immediately dismisses any visible chip and keeps future offers suppressed for the call.
onCrisisHoldStart(() => {
  runtimeController.markCrisis();
  dismissConnectInviteChip();
});

export function handleConnectInviteMessage(raw: Record<string, unknown>, hadCrisis = false): void {
  const flagEnabled = typeof window !== 'undefined' && window.__FERNI_CONNECT_CHIP__ === true;
  const offer = runtimeController.receive(raw, {
    flagEnabled,
    hadCrisis: hadCrisis || isCrisisFaceHeld(),
  });
  if (offer) renderConnectInviteChip(runtimeController);
}

export function clearConnectInviteOnCallEnd(): void {
  runtimeController.resetForCall();
  dismissConnectInviteChip();
}
