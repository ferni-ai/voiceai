/**
 * The hero's voice orb (HERO_VOICE_ORB, #5367): "Hear Ferni say hello" plays
 * the recorded greeting from ferni.ai at once, with captions, while the orb
 * follows his voice, and nothing on the page moves.
 *
 * The flag is switched on here the way a visitor can try it, with
 * localStorage "ferni:hero-voice-orb" = "on"; the build sets data-voice-orb
 * when HERO_VOICE_ORB=on, and "off" in localStorage beats the build.
 *
 * Needs a built site: cd apps/website/ferni-website && npm run build
 */

import { expect, test, type BrowserContext, type Page } from '@playwright/test';

import { keepOffProdApi, serveBuiltSite, type BuiltSite } from './built-site-server';

const PORT = 8776;
const SITE = `http://127.0.0.1:${PORT}`;

let site: BuiltSite | undefined;

async function withOrb(context: BrowserContext): Promise<string[]> {
  await keepOffProdApi(context);
  await context.addInitScript(() => localStorage.setItem('ferni:hero-voice-orb', 'on'));
  const tts: string[] = [];
  context.on('request', (request) => {
    if (request.url().includes('/api/landing/tts')) tts.push(request.url());
  });
  return tts;
}

const heroHeight = (page: Page): Promise<number> =>
  page.evaluate(() => Math.round(document.querySelector('.hero')!.getBoundingClientRect().height));

test.describe('ferni.ai voice orb', () => {
  test.beforeAll(async () => {
    site = await serveBuiltSite(PORT);
  });

  test.afterAll(() => {
    site?.stop();
  });

  test('plays the recorded hello at once, with captions, and calls no TTS', async ({
    context,
    page,
  }) => {
    const tts = await withOrb(context);
    await page.goto(`${SITE}/`, { waitUntil: 'load' });
    const hello = page.locator('[data-hero-hello]');
    await hello.hover();
    await page.waitForTimeout(500);
    const before = await heroHeight(page);

    const started = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          const button = document.querySelector<HTMLElement>('[data-hero-hello]')!;
          const clicked = performance.now();
          const original = HTMLMediaElement.prototype.play;
          HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
            this.addEventListener('playing', () => resolve(performance.now() - clicked), {
              once: true,
            });
            return original.call(this);
          };
          button.click();
        })
    );

    expect(started).toBeLessThan(300);
    await expect(hello).toHaveAttribute('data-state', 'playing');
    await expect(page.locator('[data-hero-caption]')).toHaveText("Hi, I'm Ferni.");
    await expect(page.locator('#heroFerni')).toHaveClass(/is-speaking/);
    await expect
      .poll(() =>
        page.evaluate(() =>
          Number(document.getElementById('heroFerni')!.style.getPropertyValue('--voice-level'))
        )
      )
      .toBeGreaterThan(0.05);
    await expect(hello).toHaveAttribute('aria-describedby', 'heroHelloTranscript');
    expect(await heroHeight(page)).toBe(before);
    expect(tts).toEqual([]);

    await hello.click();
    await expect(hello).toHaveAttribute('data-state', 'idle');
    await expect(page.locator('#heroFerni')).not.toHaveClass(/is-speaking/);
  });

  test('the orb stays still with reduced motion; captions still show', async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    await withOrb(context);
    const page = await context.newPage();
    await page.goto(`${SITE}/`, { waitUntil: 'load' });
    await page.locator('[data-hero-hello]').click();

    await expect(page.locator('[data-hero-caption]')).toHaveText("Hi, I'm Ferni.");
    await expect(page.locator('#heroFerni')).not.toHaveClass(/is-speaking/);
    await context.close();
  });

  test('the build marks the hello for the orb only when HERO_VOICE_ORB is on', async ({ context, page }) => {
    // The site is built and tested with the same HERO_VOICE_ORB (repo variable in CI).
    await keepOffProdApi(context);
    await page.goto(`${SITE}/`, { waitUntil: 'load' });
    await expect(page.locator('[data-hero-hello][data-voice-orb]')).toHaveCount(
      process.env.HERO_VOICE_ORB === 'on' ? 1 : 0,
    );
  });

  test('turned off in this browser: the hello asks the TTS route', async ({ context, page }) => {
    await keepOffProdApi(context);
    await context.addInitScript(() => localStorage.setItem('ferni:hero-voice-orb', 'off'));
    const tts: string[] = [];
    await context.route('**/api/landing/tts', async (route) => {
      tts.push(route.request().url());
      await route.fulfill({ status: 503, body: '' });
    });
    await page.goto(`${SITE}/`, { waitUntil: 'load' });
    await page.locator('[data-hero-hello]').click();

    await expect.poll(() => tts.length).toBe(1);
    // The build may leave the empty caption slot; nothing is written into it.
    await expect(page.locator('[data-hero-caption]:not(:empty)')).toHaveCount(0);
  });
});
