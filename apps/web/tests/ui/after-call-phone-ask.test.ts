/**
 * After-call phone ask: one optional "Want Ferni to know it's you when you call?".
 *
 * Off unless this browser has localStorage `ferni:flag:phone-ask` = 'true'.
 * Shown only when signed in, the account has no verified phone, the push ask
 * is not on the card, and never asked before on this browser. Yes opens
 * Contact Settings (where the code is texted and checked); nothing is sent
 * from the card.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockApiGet = vi.fn();
const auth = { uid: 'uid-ana' as string | null };

vi.mock('../../src/utils/api.js', () => ({
  apiGet: mockApiGet,
  apiPost: vi.fn(async () => ({ ok: true, status: 200 })),
  getApiHeaders: vi.fn(() => ({})),
}));
vi.mock('../../src/services/firebase-auth.service.js', () => ({
  getFirebaseUid: () => auth.uid,
}));

const { addPhoneAsk, buildPhoneAsk, shouldAskForPhone, PHONE_ASK_FLAG_KEY } =
  await import('../../src/ui/after-call/phone-ask.js');

const ASK = '.after-call-phone-ask';

function verifiedPhone(phone: string | null): void {
  mockApiGet.mockImplementation(async (path: string) =>
    path === '/api/user/contact'
      ? { ok: true, status: 200, data: { contactInfo: { verifiedPhone: phone } } }
      : { ok: false, status: 404 }
  );
}

function card(): HTMLElement {
  const el = document.createElement('div');
  const support = document.createElement('div');
  support.className = 'after-call-support';
  el.appendChild(support);
  document.body.appendChild(el);
  return el;
}

const yes = {
  flagOn: true,
  uid: 'uid-ana',
  alreadyAsked: false,
  otherAskShown: false,
  hasVerifiedPhone: false,
} as const;

describe('shouldAskForPhone', () => {
  it('asks a signed-in member with no verified phone', () => {
    expect(shouldAskForPhone(yes)).toBe(true);
  });

  it.each([
    ['flag off', { flagOn: false }],
    ['signed out', { uid: null }],
    ['asked before', { alreadyAsked: true }],
    ['storage blocked', { alreadyAsked: null }],
    ['push ask already on the card', { otherAskShown: true }],
    ['phone already verified', { hasVerifiedPhone: true }],
    ['phone could not be read', { hasVerifiedPhone: null }],
  ])('does not ask when %s', (_why, change) => {
    expect(shouldAskForPhone({ ...yes, ...change })).toBe(false);
  });
});

describe('addPhoneAsk', () => {
  beforeEach(() => {
    localStorage.clear();
    auth.uid = 'uid-ana';
    mockApiGet.mockReset();
    verifiedPhone(null);
  });
  afterEach(() => {
    document.body.replaceChildren();
  });

  it('stays off and reads nothing without the browser flag', async () => {
    const c = card();
    expect(await addPhoneAsk(c, false)).toBe(false);
    expect(c.querySelector(ASK)).toBeNull();
    expect(mockApiGet).not.toHaveBeenCalled();
  });

  it('with the flag on, shows once before the support link, then never again', async () => {
    localStorage.setItem(PHONE_ASK_FLAG_KEY, 'true');
    const c = card();
    expect(await addPhoneAsk(c, false)).toBe(true);
    const ask = c.querySelector(ASK);
    expect(ask?.nextElementSibling?.className).toBe('after-call-support');
    expect(mockApiGet).toHaveBeenCalledWith('/api/user/contact');

    const again = card();
    expect(await addPhoneAsk(again, false)).toBe(false);
    expect(again.querySelector(ASK)).toBeNull();
  });

  it('does not show for an account that already has a verified phone', async () => {
    localStorage.setItem(PHONE_ASK_FLAG_KEY, 'true');
    verifiedPhone('+15555550123');
    const c = card();
    expect(await addPhoneAsk(c, false)).toBe(false);
    expect(c.querySelector(ASK)).toBeNull();
  });

  it('does not show when the push ask is already on the card', async () => {
    localStorage.setItem(PHONE_ASK_FLAG_KEY, 'true');
    const c = card();
    expect(await addPhoneAsk(c, true)).toBe(false);
    expect(mockApiGet).not.toHaveBeenCalled();
  });

  it('does not show when the contact read fails', async () => {
    localStorage.setItem(PHONE_ASK_FLAG_KEY, 'true');
    mockApiGet.mockRejectedValue(new Error('offline'));
    const c = card();
    expect(await addPhoneAsk(c, false)).toBe(false);
    expect(c.querySelector(ASK)).toBeNull();
  });
});

describe('buildPhoneAsk', () => {
  it('Yes opens contact settings and removes the ask; Not now only removes it', () => {
    const onYes = vi.fn();
    const first = buildPhoneAsk(onYes);
    document.body.appendChild(first);
    first.querySelector<HTMLButtonElement>('.phone-ask-yes')?.click();
    expect(onYes).toHaveBeenCalledTimes(1);
    expect(first.isConnected).toBe(false);

    const second = buildPhoneAsk(onYes);
    document.body.appendChild(second);
    second.querySelector<HTMLButtonElement>('.phone-ask-later')?.click();
    expect(onYes).toHaveBeenCalledTimes(1);
    expect(second.isConnected).toBe(false);
  });
});
