import { expect, test, type BrowserContext } from '@playwright/test';

import { keepOffProdApi, serveBuiltSite, type BuiltSite } from './built-site-server';

const PORT = 8775;
const SITE = `http://127.0.0.1:${PORT}`;

function silentWav(): Buffer {
  const samples = 800;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + samples, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(8000, 24);
  header.writeUInt32LE(8000, 28);
  header.writeUInt16LE(1, 32);
  header.writeUInt16LE(8, 34);
  header.write('data', 36);
  header.writeUInt32LE(samples, 40);
  return Buffer.concat([header, Buffer.alloc(samples, 128)]);
}

async function stubTts(context: BrowserContext, status: number): Promise<string[]> {
  const bodies: string[] = [];
  await context.route('**/api/landing/tts', async (route) => {
    bodies.push(route.request().postData() ?? '');
    if (status === 200) {
      await route.fulfill({ status, contentType: 'audio/wav', body: silentWav() });
    } else {
      await route.fulfill({ status, body: '' });
    }
  });
  return bodies;
}

let site: BuiltSite | undefined;

test.describe('ferni.ai SOTA studio, platforms, memory control & locales', () => {
  test.beforeAll(async () => {
    site = await serveBuiltSite(PORT);
  });
  test.afterAll(() => site?.stop());

  test('team voice studio auditions specialists and handles 503 cleanly', async ({ context, page }) => {
    await keepOffProdApi(context);
    const bodies = await stubTts(context, 200);
    await page.goto(`${SITE}/`, { waitUntil: 'load' });

    const buttons = page.locator('[data-voice-audition]');
    await expect(buttons).toHaveCount(6);
    await buttons.first().click();
    await expect.poll(() => bodies.length).toBe(1);
    const sent = JSON.parse(bodies[0]) as Record<string, unknown>;
    expect(Object.keys(sent).sort()).toEqual(['personaId', 'text']);
    expect(sent.personaId).toBe('ferni');

    // Luxo eyes carry zero white pupil-dot circles on the page.
    expect(await page.locator('.ferni-eyes-svg circle').count()).toBe(0);
  });

  test('team voice studio surfaces offline failure cleanly', async ({ context, page }) => {
    await keepOffProdApi(context);
    await stubTts(context, 503);
    await page.goto(`${SITE}/`, { waitUntil: 'load' });

    const btn = page.locator('[data-voice-audition="maya"]');
    await btn.click();
    await expect(btn).toHaveAttribute('data-state', 'failed');
    await expect(btn).toContainText("Couldn't play");
  });

  test('a bare click before any input loads the studio script and plays once', async ({ context, page }) => {
    await keepOffProdApi(context);
    const bodies = await stubTts(context, 503);
    // Only the click may load the script. The loader's section observer never reports here, and
    // any pointer, key or touch input the browser sends on its own is recorded, so a red precondition
    // names the trigger instead of leaving it to guesswork.
    await page.addInitScript(() => {
      const w = window as unknown as { IntersectionObserver: unknown; __loaderInputs: string[] };
      w.IntersectionObserver = class {
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
        takeRecords(): [] {
          return [];
        }
      };
      w.__loaderInputs = [];
      for (const type of ['pointermove', 'pointerdown', 'keydown', 'touchstart']) {
        window.addEventListener(type, () => w.__loaderInputs.push(type), true);
      }
    });
    const scriptRequests: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/js/sota-showcase.js')) scriptRequests.push(request.url());
    });
    await page.goto(`${SITE}/`, { waitUntil: 'load' });
    const inputs = await page.evaluate(
      () => (window as unknown as { __loaderInputs: string[] }).__loaderInputs
    );
    expect(
      scriptRequests,
      `script requested before the click; inputs seen: ${inputs.join(', ') || 'none'}`
    ).toHaveLength(0);

    // A click event with no pointer, key or touch input first, as a screen reader can send.
    const btn = page.locator('[data-voice-audition="maya"]');
    await btn.dispatchEvent('click');
    await expect(btn).toHaveAttribute('data-state', 'failed');
    expect(scriptRequests).toHaveLength(1);
    expect(bodies).toHaveLength(1);
  });

  test('platforms showcase and interactive memory control chips work offline', async ({ context, page }) => {
    await keepOffProdApi(context);
    await page.goto(`${SITE}/`, { waitUntil: 'load' });

    await expect(page.locator('#platforms .sota-platform-card')).toHaveCount(4);
    const firstChip = page.locator('[data-memory-chip]').first();
    const status = page.locator('[data-memory-status]');
    const restore = page.locator('[data-memory-restore]');

    await expect(firstChip).toHaveAttribute('aria-pressed', 'false');
    await expect(restore).toBeHidden();
    await firstChip.click();
    await expect(firstChip).toHaveAttribute('aria-pressed', 'true');
    await expect(status).toContainText('2 of 3');
    await expect(restore).toBeVisible();
    await restore.click();
    await expect(firstChip).toHaveAttribute('aria-pressed', 'false');
    await expect(status).toContainText('3 of 3');
  });

  for (const [path, dir] of [
    ['/es/', 'ltr'],
    ['/ar/', 'rtl'],
  ] as const) {
    test(`localized homepage ${path} renders full layout with zero overflow at 390px`, async ({ browser }) => {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      await keepOffProdApi(context);
      const page = await context.newPage();
      await page.goto(`${SITE}${path}`, { waitUntil: 'load' });
      await expect(page.locator('html')).toHaveAttribute('dir', dir);
      await expect(page.locator('header.locale-nav')).toBeVisible();
      await expect(page.locator('footer.locale-footer a[href="/what-ferni-is/"]')).toBeVisible();
      await expect(page.locator('.locale-card')).toHaveCount(10);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      await context.close();
    });
  }
});
