/**
 * The web can't buy or restore App Store purchases (only the native iOS app runs
 * StoreKit), so the manage-subscription modal must not offer "Restore purchases"
 * on an iPhone browser. Before, it did, and the button could only ever report
 * that nothing was found.
 *
 * A status read that fails must not show a paying member the free plan and a
 * Join button; it says so and offers Try again. A close() or another open() while
 * Try again reads wins over that read. Make Changes opens one portal
 * session however many times it is clicked.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ apiGet: vi.fn(), openBillingPortal: vi.fn() }));

vi.mock('../../src/utils/api.js', () => ({ apiGet: mocks.apiGet, apiPost: vi.fn() }));
vi.mock('../../src/utils/billing.js', () => ({ openBillingPortal: mocks.openBillingPortal }));

const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

const PATRON = { ok: true, status: 200, data: { tier: 'partner', billingSource: 'stripe' } };

beforeEach(() => {
  vi.resetModules();
  document.body.innerHTML = '';
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(IPHONE_UA);
  mocks.apiGet.mockReset();
  mocks.apiGet.mockResolvedValue({ ok: true, status: 200, data: { tier: 'free', paywall: true } });
  mocks.openBillingPortal.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}

async function openModal(onClose?: () => void): Promise<HTMLElement | null> {
  // resetModules drops the English strings tests/setup.ts loaded; reload them
  const { setLocale } = await import('../../src/i18n/index.js');
  await setLocale('en-US', { reload: false });
  const { manageSubscriptionUI } = await import('../../src/ui/manage-subscription.ui.js');
  await manageSubscriptionUI.open('alice', { onClose });
  return document.querySelector<HTMLElement>('.manage-sub');
}

describe('manage subscription on an iPhone browser', () => {
  it('reads the status from the server and offers no App Store restore', async () => {
    const modal = await openModal();

    expect(mocks.apiGet).toHaveBeenCalledWith('/api/subscription/status?userId=alice');
    expect(modal?.querySelector('[data-action="upgrade"]')).not.toBeNull();
    expect(modal?.querySelector('[data-action="restore"]')).toBeNull();
  });
});

describe('manage subscription when the status read fails', () => {
  it.each([
    [
      'the server answers with an error',
      () => mocks.apiGet.mockResolvedValue({ ok: false, status: 500 }),
    ],
    ['the request never arrives', () => mocks.apiGet.mockRejectedValue(new Error('offline'))],
  ])('says so and offers Try again, never the free plan, when %s', async (_case, fail) => {
    fail();
    const modal = await openModal();

    expect(modal?.querySelector('[data-action="retry"]')?.textContent?.trim()).toBe('Try again');
    expect(modal?.querySelector('.manage-sub__gratitude')?.textContent?.trim()).toBe(
      'Something went wrong'
    );
    expect(modal?.querySelector('.manage-sub__plan-badge')).toBeNull();
    expect(modal?.textContent).not.toContain('Community');
    expect(modal?.querySelector('[data-action="upgrade"]')).toBeNull();
  });

  it('reads again on Try again and shows the real plan, without closing', async () => {
    mocks.apiGet.mockResolvedValueOnce({ ok: false, status: 503 }).mockResolvedValueOnce(PATRON);
    const onClose = vi.fn();
    await openModal(onClose);

    document.querySelector<HTMLElement>('[data-action="retry"]')?.click();
    await vi.waitFor(() =>
      expect(document.querySelector('.manage-sub__plan-badge')).not.toBeNull()
    );

    expect(mocks.apiGet).toHaveBeenCalledTimes(2);
    expect(document.querySelectorAll('.manage-sub')).toHaveLength(1);
    const modal = document.querySelector('.manage-sub');
    expect(modal?.querySelector('.manage-sub__plan-badge')?.textContent?.trim()).toBe(
      'Founding Patron'
    );
    expect(modal?.querySelector('[data-action="retry"]')).toBeNull();
    expect(modal?.querySelector('[data-action="billing-portal"]')).not.toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('stays closed when it is closed while Try again reads', async () => {
    const reading = deferred<unknown>();
    mocks.apiGet
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockReturnValueOnce(reading.promise);
    await openModal();
    const { manageSubscriptionUI } = await import('../../src/ui/manage-subscription.ui.js');

    document.querySelector<HTMLElement>('[data-action="retry"]')?.click();
    expect(mocks.apiGet).toHaveBeenCalledTimes(2);
    manageSubscriptionUI.close();
    reading.resolve(PATRON);

    await vi.waitFor(() => expect(document.querySelector('.manage-sub')).toBeNull());
  });

  it('shows only the member opened while Try again reads', async () => {
    const reading = deferred<unknown>();
    mocks.apiGet
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockReturnValueOnce(reading.promise)
      .mockResolvedValueOnce(PATRON);
    await openModal();
    const { manageSubscriptionUI } = await import('../../src/ui/manage-subscription.ui.js');

    document.querySelector<HTMLElement>('[data-action="retry"]')?.click();
    await manageSubscriptionUI.open('bob');
    reading.resolve({ ok: true, status: 200, data: { tier: 'free', paywall: true } });

    expect(mocks.apiGet).toHaveBeenLastCalledWith('/api/subscription/status?userId=bob');
    await vi.waitFor(() => expect(document.querySelectorAll('.manage-sub')).toHaveLength(1));
    const modal = document.querySelector('.manage-sub');
    expect(modal?.querySelector('.manage-sub__plan-badge')?.textContent?.trim()).toBe(
      'Founding Patron'
    );
    expect(modal?.querySelector('[data-action="upgrade"]')).toBeNull();
  });
});

describe('Make Changes for a Stripe plan', () => {
  it('opens one portal session on a double click', async () => {
    mocks.apiGet.mockResolvedValue(PATRON);
    mocks.openBillingPortal.mockReturnValue(new Promise(() => {}));
    const modal = await openModal();
    const portal = modal?.querySelector<HTMLButtonElement>('[data-action="billing-portal"]');

    portal?.click();
    portal?.click();

    expect(mocks.openBillingPortal).toHaveBeenCalledTimes(1);
  });

  it('can be tried again after the portal failed to open', async () => {
    mocks.apiGet.mockResolvedValue(PATRON);
    mocks.openBillingPortal.mockResolvedValue({ success: false, error: 'HTTP 500' });
    const modal = await openModal();
    const portal = modal?.querySelector<HTMLButtonElement>('[data-action="billing-portal"]');

    portal?.click();
    await vi.waitFor(() => expect(portal?.disabled).toBe(false));
    portal?.click();

    expect(mocks.openBillingPortal).toHaveBeenCalledTimes(2);
  });
});
