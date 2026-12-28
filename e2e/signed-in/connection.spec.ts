/**
 * Losing and regaining the connection: the app says it's offline, the message
 * can be read, and it goes away when the connection is back.
 *
 * Two surfaces, chosen by the overlay-host flag (ui/overlay/overlay-flag.ts):
 * the full-width banner (flag off) and the status island's offline state
 * (flag on, on in prod since 2026-12-19). This e2e build copies prod's VITE_*
 * repo vars, so each surface is pinned here with the flag's localStorage
 * override instead of following whatever prod runs.
 *
 * Needs the signed-in local stack (scripts/e2e/start-signed-in-stack.sh).
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { createUser, expectHome, signIn, watchProblems } from './support';

async function pinOverlayHost(context: BrowserContext, on: boolean): Promise<void> {
  await context.addInitScript((value) => {
    localStorage.setItem('ferni:flag:overlay-host', value);
  }, String(on));
}

/** A probe answered at the drop (#2180), then the rest fail as offline ones do. */
async function answerFirstProbe(context: BrowserContext): Promise<() => number> {
  let probes = 0;
  await context.route('**/health/circuits', (route) =>
    probes++ === 0 ? route.fulfill({ status: 200 }) : route.abort('internetdisconnected')
  );
  return () => probes;
}

async function signedInHome(page: Page): Promise<void> {
  await signIn(page, await createUser());
  await expectHome(page);
}

test.describe('overlay host off: the offline banner', () => {
  test.beforeEach(async ({ context }) => pinOverlayHost(context, false));

  test('going offline shows a reachable notice; coming back clears it', async ({
    page,
    context,
  }) => {
    await signedInHome(page);
    const problems = watchProblems(page);
    const banner = page.locator('.offline-banner');

    await context.setOffline(true);
    await expect(banner).toHaveClass(/visible/, { timeout: 10_000 });
    await expect(banner).toBeInViewport();
    expect(
      await banner.evaluate((el) => el.inert),
      'the notice can be read and its button reached'
    ).toBe(false);
    await expect(banner.getByRole('button')).toBeVisible();

    await context.setOffline(false);
    // Online, the notice is not in the page at all: no "You're offline" alert for
    // screen readers, nothing in the tab order
    await expect(banner, 'removed once the connection is back').toHaveCount(0, {
      timeout: 15_000,
    });
    // Requests that failed while offline are expected; nothing should have crashed
    expect(problems.take().filter((p) => p.startsWith('pageerror'))).toEqual([]);
  });

  test('a probe answered at the moment of the drop still shows the notice', async ({
    page,
    context,
  }) => {
    await signedInHome(page);
    const banner = page.locator('.offline-banner');
    const probes = await answerFirstProbe(context);

    await context.setOffline(true);
    await expect(banner).toHaveClass(/visible/, { timeout: 5_000 });
    expect(probes(), 'the first probe answered, a later one decided').toBeGreaterThanOrEqual(2);
  });
});

test.describe('overlay host on: the status island', () => {
  test.beforeEach(async ({ context }) => pinOverlayHost(context, true));

  test('going offline shows the island offline state as an alert; coming back clears it', async ({
    page,
    context,
  }) => {
    await signedInHome(page);
    const problems = watchProblems(page);
    const island = page.locator('.status-island__connection');

    await context.setOffline(true);
    await expect(island).toHaveAttribute('data-state', 'offline', { timeout: 10_000 });
    await expect(island).toHaveAttribute('role', 'alert');
    await expect(island).toBeInViewport();
    await expect(page.locator('.offline-banner'), 'one surface, not two').toHaveCount(0);

    await context.setOffline(false);
    // "Back online" flashes, then the island goes back to idle (a status region, no alert)
    await expect(island).toHaveAttribute('data-state', 'idle', { timeout: 15_000 });
    await expect(island).toHaveAttribute('role', 'status');
    expect(problems.take().filter((p) => p.startsWith('pageerror'))).toEqual([]);
  });

  test('a probe answered at the moment of the drop still shows the island offline state', async ({
    page,
    context,
  }) => {
    await signedInHome(page);
    const island = page.locator('.status-island__connection');
    const probes = await answerFirstProbe(context);

    await context.setOffline(true);
    await expect(island).toHaveAttribute('data-state', 'offline', { timeout: 5_000 });
    expect(probes(), 'the first probe answered, a later one decided').toBeGreaterThanOrEqual(2);
  });
});
