import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { devPanelMayEnable } from '../../src/ui/dev-panel-gate.js';

const WEB_ROOT = resolve(__dirname, '../..');

describe('Web cold-boot payload diet & production hosting hygiene', () => {
  it('defers voice-engine.js in head, keeps body GSAP non-deferred for Vite prod builds, and uses variable Google Fonts ranges', () => {
    const html = readFileSync(resolve(WEB_ROOT, 'index.html'), 'utf8');
    expect(html).toMatch(/<script\s+src="\/voice-engine\.js"\s+defer><\/script>/);
    const gsapTag = html.match(/<script[^>]*gsap\.min\.js[^>]*><\/script>/)?.[0] ?? '';
    expect(gsapTag).toContain('gsap.min.js');
    expect(gsapTag).not.toMatch(/\bdefer\b/);
    expect(html).toContain('Inter:wght@400..700');
    expect(html).toContain('Plus+Jakarta+Sans:wght@500..700');
  });

  it('excludes internal admin/debug/showcase HTML pages from ferni-prod Firebase Hosting', () => {
    const firebase = JSON.parse(readFileSync(resolve(WEB_ROOT, 'firebase.json'), 'utf8')) as {
      hosting: Array<{ target: string; ignore: string[] }>;
    };
    const prod = firebase.hosting.find((h) => h.target === 'ferni-prod');
    expect(prod).toBeDefined();
    expect(prod!.ignore).toContain('*-dashboard.html');
    expect(prod!.ignore).toContain('design-system-*.html');
    expect(prod!.ignore).toContain('admin.html');
    expect(prod!.ignore).toContain('feature-flags.html');
    expect(prod!.ignore).not.toContain('offline.html');
    expect(prod!.ignore).not.toContain('plaid-link.html');
  });

  it('blocks dev panel chunk loading for production visitors without a matching key', () => {
    expect(devPanelMayEnable({ DEV: false }, '?dev=1')).toBe(false);
    expect(devPanelMayEnable({ DEV: false, VITE_DEV_PANEL_KEY: 'secret' }, '?dev=wrong')).toBe(
      false
    );
    expect(devPanelMayEnable({ DEV: false, VITE_DEV_PANEL_KEY: 'secret' }, '?dev=secret')).toBe(
      true
    );
  });
});
