/**
 * Text on a gradient or image background, measured from the pixels.
 *
 * website-dark-contrast.spec.ts reads backgrounds from computed style, so it
 * skips any text whose background is painted (a gradient or an image). That
 * gap let two home page bands ship unreadable in light mode: the final call
 * to action drew its heading in light-theme ink on a near-black gradient
 * (about 1.2:1), and the memory demo's quotes went dark on dark.
 *
 * Here every visible line of text on a painted background is checked against
 * what is really behind it: the text is made transparent, the element is
 * screenshotted, and the median colour of those pixels is the background. Light
 * and dark, because the light theme is what most visitors see.
 *
 * Needs a built site: cd apps/website/ferni-website && npm run build
 */

import { expect, test, type Page } from '@playwright/test';

import { keepOffProdApi, serveBuiltSite, type BuiltSite } from './built-site-server';
import { installColourReader } from './computed-colour';

const PORT = 8768;
const SITE = `http://127.0.0.1:${PORT}`;
const MIN_RATIO = 3;

let site: BuiltSite | undefined;

/** Scroll reveals start hidden; show them so their text is measured. */
const STILL_CSS =
  '*{animation:none!important;transition:none!important}' +
  '.reveal,[data-animate],[class*="fade"]{opacity:1!important;transform:none!important}' +
  '#cookieBanner{display:none!important}';

/** Hides every glyph but keeps every box and background where it was. */
const NO_TEXT_CSS =
  '*{color:transparent!important;-webkit-text-fill-color:transparent!important;' +
  'text-shadow:none!important;caret-color:transparent!important}';

interface Candidate {
  index: number;
  fg: { r: number; g: number; b: number };
  selector: string;
  text: string;
}

export interface PaintedLowContrast {
  ratio: number;
  selector: string;
  text: string;
}

/** Visible text elements whose background (or an ancestor's) is painted. */
async function paintedText(page: Page): Promise<Candidate[]> {
  await installColourReader(page);
  return page.evaluate(() => {
    const reader = window.ferniColour;
    if (!reader) throw new Error('colour reader not installed');
    const found: Candidate[] = [];
    const seen = new Set<Element>();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const el = walker.currentNode.parentElement;
      const text = walker.currentNode.textContent?.trim() ?? '';
      if (!el || !text || seen.has(el)) continue;
      seen.add(el);
      if (el.closest('[aria-hidden="true"], script, style, noscript, svg, .skip-link')) continue;
      const style = getComputedStyle(el);
      if (style.visibility === 'hidden' || Number(style.opacity) === 0) continue;
      // Gradient text (background-clip: text) paints its own glyphs.
      if (style.webkitTextFillColor && reader.read(style.webkitTextFillColor).a === 0) continue;
      const fg = reader.read(style.color);
      if (fg.a < 1) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 4 || rect.height < 4) continue;
      let painted = false;
      let hidden = false;
      for (let node: Element | null = el; node; node = node.parentElement) {
        const s = getComputedStyle(node);
        if (s.display === 'none' || Number(s.opacity) === 0) hidden = true;
        if (s.backgroundImage !== 'none') painted = true;
        if (reader.read(s.backgroundColor).a >= 1) break;
      }
      if (hidden || !painted) continue;
      const classes =
        typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 2) : [];
      el.setAttribute('data-painted-contrast', String(found.length));
      found.push({
        index: found.length,
        fg: { r: fg.r, g: fg.g, b: fg.b },
        selector: [el.tagName.toLowerCase(), ...classes].join('.'),
        text: text.slice(0, 40),
      });
    }
    return found;
  });
}

/**
 * Median-luminance colour of a PNG, decoded by the page's own canvas. The
 * median ignores the page showing through a round avatar's corners and the
 * thin edges of a card, which a mean would blend in.
 */
async function backgroundColour(
  page: Page,
  png: Buffer
): Promise<{ r: number; g: number; b: number }> {
  return page.evaluate(async (data) => {
    const img = new Image();
    img.src = `data:image/png;base64,${data}`;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no 2d canvas');
    ctx.drawImage(img, 0, 0);
    const px = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const pixels: Array<[number, number, number, number]> = [];
    for (let i = 0; i < px.length; i += 4) {
      const [r, g, b] = [px[i], px[i + 1], px[i + 2]];
      pixels.push([0.2126 * r + 0.7152 * g + 0.0722 * b, r, g, b]);
    }
    pixels.sort((a, b) => a[0] - b[0]);
    const [, r, g, b] = pixels[Math.floor(pixels.length / 2)];
    return { r, g, b };
  }, png.toString('base64'));
}

function contrast(
  a: { r: number; g: number; b: number },
  b: { r: number; g: number; b: number }
): number {
  const lum = ({ r, g, b: bl }: { r: number; g: number; b: number }): number => {
    const [lr, lg, lb] = [r, g, bl].map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * Waits until late scripts stop growing the page. ai-copy-magic.js adds a
 * voice input to each team card about a second after load; measuring while
 * that moves the cards reads the wrong pixels behind their text.
 */
async function settledLayout(page: Page): Promise<void> {
  let last = -1;
  let still = 0;
  for (let tries = 0; tries < 30 && still < 3; tries++) {
    await page.waitForTimeout(300);
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    still = height === last ? still + 1 : 0;
    last = height;
  }
}

/** Every painted-background text element under MIN_RATIO against its real pixels. */
export async function lowContrastOnPaint(page: Page): Promise<PaintedLowContrast[]> {
  // Non-critical sheets load as media="print" and swap in on load: measure after.
  await page.waitForFunction(
    () => document.querySelectorAll('link[rel="stylesheet"][media="print"]').length === 0
  );
  await page.addStyleTag({ content: STILL_CSS });
  await page.evaluate(() => document.fonts.ready);
  await settledLayout(page);
  const candidates = await paintedText(page);
  const clearText = await page.addStyleTag({ content: NO_TEXT_CSS });
  const found: PaintedLowContrast[] = [];
  for (const c of candidates) {
    // Scroll the element to the middle of the viewport and shoot only the
    // visible part of it. A full-page shot resizes the viewport, which moves
    // every vh-sized section and so every box measured before it.
    const clip = await page.evaluate((index) => {
      const el = document.querySelector(`[data-painted-contrast="${index}"]`);
      if (!el) return null;
      el.scrollIntoView({ block: 'center', inline: 'nearest' });
      const r = el.getBoundingClientRect();
      const x = Math.max(0, r.left);
      const y = Math.max(0, r.top);
      const width = Math.min(r.right, window.innerWidth) - x;
      const height = Math.min(r.bottom, window.innerHeight) - y;
      return width >= 1 && height >= 1 ? { x, y, width, height } : null;
    }, c.index);
    if (!clip) continue;
    const png = await page.screenshot({ clip, animations: 'disabled' });
    const bg = await backgroundColour(page, png);
    const ratio = contrast(c.fg, bg);
    if (ratio < MIN_RATIO) {
      found.push({ ratio: Math.round(ratio * 100) / 100, selector: c.selector, text: c.text });
    }
  }
  await clearText.evaluate((node) => (node as Element).remove());
  return found;
}

test.describe('ferni.ai text on painted backgrounds', () => {
  test.beforeAll(async () => {
    site = await serveBuiltSite(PORT);
  });

  test.afterAll(() => {
    site?.stop();
  });

  test.beforeEach(async ({ context }) => {
    await keepOffProdApi(context);
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`/ in ${scheme} mode has no text under 3:1 on a gradient or image`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      const response = await page.goto(`${SITE}/`, { waitUntil: 'networkidle' });
      expect(response?.ok()).toBe(true);
      expect(await lowContrastOnPaint(page)).toEqual([]);
    });
  }

  // The check is only as good as its pixel reading: dark ink on a dark
  // gradient must fail, and light ink on it must pass.
  test('flags dark text on a dark gradient and passes light text on it', async ({ page }) => {
    await page.setContent(
      '<section style="background:linear-gradient(#141210,#1a1714);padding:40px">' +
        '<h2 id="bad" style="color:rgb(44,37,32);font-size:40px">Unreadable</h2>' +
        '<h2 id="good" style="color:rgb(250,248,245);font-size:40px">Readable</h2>' +
        '</section>'
    );
    const found = await lowContrastOnPaint(page);
    expect(found.map((f) => f.text)).toEqual(['Unreadable']);
    expect(found[0].ratio).toBeLessThan(1.5);
  });
});
