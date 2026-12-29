/**
 * After-call ask: "Want Ferni to know it's you when you call?"
 *
 * Phone callers are recognised only by a number the member verified with a
 * texted code (Contact Settings), and almost nobody has one, so every call in
 * is treated as a stranger. This asks once per person per browser, right after
 * a call, and Yes opens Contact Settings where the code is sent and checked.
 * Nothing is sent from here.
 *
 * Off by default: on only for a browser with localStorage
 * `ferni:flag:phone-ask` = 'true'. Shown only when signed in, the account has
 * no verified phone (GET /api/user/contact), and the push ask (push-ask.ts) is
 * not on the card, so a card never carries two asks. It never blocks closing
 * the card.
 *
 * @module ui/after-call/phone-ask
 */

import { t } from '../../i18n/index.js';
import { getFirebaseUid } from '../../services/firebase-auth.service.js';
import { apiGet } from '../../utils/api.js';
import { createLogger } from '../../utils/logger.js';

const log = createLogger('AfterCallPhoneAsk');

export const PHONE_ASK_FLAG_KEY = 'ferni:flag:phone-ask';
const ASK_CLASS = 'after-call-phone-ask';
const STYLE_ID = 'ferni-after-call-phone-ask-styles';
const ASKED_KEY_PREFIX = 'ferni:after-call-phone-ask:';

export interface PhoneAskContext {
  flagOn: boolean;
  /** The signed-in account, or null. */
  uid: string | null;
  /** Asked before on this browser; null when storage is blocked (then never ask). */
  alreadyAsked: boolean | null;
  /** The push ask is already on this card. */
  otherAskShown: boolean;
  /** The account has a verified phone; null when it could not be read. */
  hasVerifiedPhone: boolean | null;
}

/** Whether to ask. Pure: every input is in the context. */
export function shouldAskForPhone(c: PhoneAskContext): boolean {
  return (
    c.flagOn &&
    !!c.uid &&
    c.alreadyAsked === false &&
    !c.otherAskShown &&
    c.hasVerifiedPhone === false
  );
}

function storageGet(key: string): string | null | undefined {
  try {
    return localStorage.getItem(key);
  } catch {
    return undefined;
  }
}

function flagOn(): boolean {
  return storageGet(PHONE_ASK_FLAG_KEY) === 'true';
}

function wasAsked(uid: string): boolean | null {
  const value = storageGet(`${ASKED_KEY_PREFIX}${uid}`);
  return value === undefined ? null : value !== null;
}

function rememberAsked(uid: string): void {
  try {
    localStorage.setItem(`${ASKED_KEY_PREFIX}${uid}`, new Date().toISOString());
  } catch (error) {
    log.debug('Phone ask not remembered', { error: String(error) });
  }
}

async function readHasVerifiedPhone(): Promise<boolean | null> {
  try {
    const res = await apiGet<{ contactInfo?: { verifiedPhone?: string | null } | null }>(
      '/api/user/contact'
    );
    if (!res.ok) return null;
    return !!res.data?.contactInfo?.verifiedPhone;
  } catch (error) {
    log.debug('Verified phone not read', { error: String(error) });
    return null;
  }
}

/** Reads the browser and, only when the answer could be yes, asks the server. */
async function readContext(otherAskShown: boolean): Promise<PhoneAskContext> {
  const uid = getFirebaseUid();
  const base = {
    flagOn: flagOn(),
    uid,
    alreadyAsked: uid ? wasAsked(uid) : null,
    otherAskShown,
  };
  const worthReading = shouldAskForPhone({ ...base, hasVerifiedPhone: false });
  return { ...base, hasVerifiedPhone: worthReading ? await readHasVerifiedPhone() : null };
}

function injectStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .${ASK_CLASS} {
      margin-top: var(--space-md);
      padding-top: var(--space-sm);
      border-top: 1px solid var(--color-border-subtle);
    }
    .${ASK_CLASS} p { margin: 0; font-size: var(--text-base); line-height: var(--leading-normal); }
    .${ASK_CLASS} .phone-ask-hint { margin-top: var(--space-xs); font-size: var(--text-sm); color: var(--color-text-secondary); }
    .${ASK_CLASS} .phone-ask-actions {
      display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-sm); margin-top: var(--space-sm);
    }
    .${ASK_CLASS} button { min-height: 36px; border-radius: var(--radius-full); font-size: var(--text-sm); cursor: pointer; }
    .${ASK_CLASS} .phone-ask-yes {
      padding: var(--space-xs) var(--space-md); border: none;
      background: var(--color-accent-primary); color: var(--color-text-on-accent);
      font-weight: var(--font-weight-semibold);
    }
    .${ASK_CLASS} .phone-ask-later {
      padding: var(--space-xs) var(--space-sm); border: none; background: transparent; color: var(--color-text-secondary);
    }
  `;
  document.head.appendChild(style);
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(className: string, text: string, onClick: () => void): HTMLButtonElement {
  const b = el('button', className, text);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

function openContactSettings(): void {
  void import('../lazy-screens.js')
    .then((m) => m.openContactSettings())
    .catch((error: unknown) => log.warn('Contact settings did not open', { error: String(error) }));
}

/** The ask. Yes opens Contact Settings; Not now removes it. */
export function buildPhoneAsk(onYes: () => void = openContactSettings): HTMLElement {
  injectStyles();
  const section = el('section', ASK_CLASS);
  const question = el('p', 'phone-ask-question', t('afterCall.phoneAskQuestion'));
  question.id = 'after-call-phone-ask-question';
  section.setAttribute('aria-labelledby', question.id);
  const hint = el('p', 'phone-ask-hint', t('afterCall.phoneAskHint'));
  const actions = el('div', 'phone-ask-actions');
  actions.append(
    button('phone-ask-yes', t('afterCall.phoneAskYes'), () => {
      section.remove();
      onYes();
    }),
    button('phone-ask-later', t('afterCall.phoneAskNotNow'), () => section.remove())
  );
  section.append(question, hint, actions);
  return section;
}

/**
 * Add the ask to the after-call card when it applies. Never throws, and does
 * nothing if the card closed while the phone was being read.
 */
export async function addPhoneAsk(
  card: HTMLElement,
  otherAskShown: boolean,
  read: (otherAskShown: boolean) => Promise<PhoneAskContext> = readContext
): Promise<boolean> {
  try {
    const context = await read(otherAskShown);
    if (!shouldAskForPhone(context) || !card.isConnected || !context.uid) return false;
    card.insertBefore(buildPhoneAsk(), card.querySelector('.after-call-support'));
    rememberAsked(context.uid);
    log.info('After-call phone ask shown');
    return true;
  } catch (error) {
    log.warn('After-call phone ask skipped', { error: String(error) });
    return false;
  }
}
