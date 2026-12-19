/**
 * Built ferni.ai home page hero: one tap to talk, one tap to hear Ferni.
 *
 * "Talk to Ferni now" opens the app, whose sign-in gate leads with a free
 * call that needs no account. "Hear Ferni say hello" plays his real voice
 * from the landing TTS route, sending only the fixed greeting.
 *
 * Needs a built site: cd apps/website/ferni-website && npm run build
 */

import { expect, test, type BrowserContext } from '@playwright/test';

import { keepOffProdApi, serveBuiltSite, type BuiltSite } from './built-site-server';

const PORT = 8772;
const SITE = `http://127.0.0.1:${PORT}`;

/** A 0.1 s silent 8 kHz mono WAV, so the browser has real audio to play. */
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

let site: BuiltSite | undefined;

/** Answers the TTS route with `status` and records each request body. */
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

test.describe('ferni.ai hero', () => {
  test.beforeAll(async () => {
    site = await serveBuiltSite(PORT);
  });

  test.afterAll(() => {
    site?.stop();
  });

  test('leads with talking to Ferni, with no signup', async ({ context, page }) => {
    await keepOffProdApi(context);
    let appNavAttempted = false;
    await context.route('https://app.ferni.ai/**', async (route) => {
      appNavAttempted = true;
      await route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body>App</body></html>' });
    });
    await page.goto(`${SITE}/`, { waitUntil: 'load' });

    const talk = page.locator('.hero__cta a.btn--primary');
    await expect(talk).toHaveText(/Talk to Ferni now/);
    await expect(talk).toHaveAttribute('href', 'https://app.ferni.ai');
    await expect(page.locator('.hero')).toContainText('Free, no account needed');

    await talk.click();
    await expect.poll(() => appNavAttempted, { timeout: 3000 }).toBe(true);
    await expect(page.locator('#waitlistModal')).toBeHidden();
  });

  test('plays the hello and sends only the greeting', async ({ context, page }) => {
    await keepOffProdApi(context);
    const bodies = await stubTts(context, 200);
    await page.goto(`${SITE}/`, { waitUntil: 'load' });

    const hello = page.locator('[data-hero-hello]');
    await hello.click();
    await expect.poll(() => bodies.length).toBe(1);
    const sent = JSON.parse(bodies[0]) as Record<string, unknown>;
    expect(Object.keys(sent).sort()).toEqual(['personaId', 'text']);
    expect(sent.personaId).toBe('ferni');
    expect(String(sent.text)).toContain("I'm Ferni");
    // The silent clip is 0.1 s, so the button is back to idle soon after playing.
    await expect(hello).toHaveAttribute('data-state', /playing|idle/);
    await expect(hello).toHaveAttribute('data-state', 'idle', { timeout: 5000 });
  });

  test('says so when the voice cannot be reached', async ({ context, page }) => {
    await keepOffProdApi(context);
    await stubTts(context, 503);
    await page.goto(`${SITE}/`, { waitUntil: 'load' });

    const hello = page.locator('[data-hero-hello]');
    await hello.click();
    await expect(hello).toHaveAttribute('data-state', 'failed');
    await expect(hello).toContainText("Couldn't play");
  });
});
