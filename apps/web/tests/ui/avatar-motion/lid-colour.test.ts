/**
 * Lid colour: the caps are cutouts. They take the page colour, so they carve
 * the head's top and bottom edge instead of sitting on top of it (Seth,
 * 2026-12-07: "they should just be cutouts like we had a couple of months
 * ago"; the 2026-10-11 rule). Solid white caps (2026-10-23) and the persona
 * rim (2026-10-29) read as pads laid over the head. The CSS rule in
 * inline-styles.css wins over the SVG's fill attribute, which is the zen page
 * colour as a fallback. A second fill injected by ferni-expressions read as the
 * live rule and the iOS avatar copied it (2026-10-20), so nothing else may set
 * a lid fill.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string): string => readFileSync(resolve(__dirname, '../../../', path), 'utf8');

describe('lid colour', () => {
  it('inline-styles.css fills the caps with the page colour, in every theme', () => {
    const css = read('src/styles/inline-styles.css');
    const rule =
      /\.avatar-lid-overlay \.lid-top,\s*\.avatar-lid-overlay \.lid-bottom \{([^}]*)\}/.exec(css);
    expect(rule?.[1]).toMatch(/fill:\s*var\(--color-background-primary\b/);
    // No theme paints its own cap colour on top of the cutout
    expect(css).not.toMatch(/\[data-theme='midnight'\] \.avatar-lid-overlay[^{]*\{[^}]*fill:/);
  });

  it('no rim outlines the head where it is cut away', () => {
    expect(read('src/styles/inline-styles.css')).not.toMatch(/\.lid-rim\b/);
    expect(read('src/ui/ferni-expressions.ui.ts')).not.toMatch(/lid-rim/);
  });

  it('the lid paths fall back to the zen page colour without the stylesheet', () => {
    const src = read('src/ui/ferni-expressions.ui.ts');
    const fills = [...src.matchAll(/<path class="lid-(?:top|bottom)"[^>]*\sfill="([^"]*)"/g)].map(
      (m) => m[1]
    );
    expect(fills).toEqual(['#faf8f5', '#faf8f5']);
  });

  it('the injected expression styles set no lid fill of their own', () => {
    const injected = /styleElement\.textContent = `([\s\S]*?)`;/.exec(
      read('src/ui/ferni-expressions.ui.ts')
    )?.[1];
    expect(injected).toBeDefined();
    const lidRules = [
      ...(injected ?? '').matchAll(/([^{}]*\.lid-(?:top|bottom)[^{}]*)\{([^}]*)\}/g),
    ];
    expect(lidRules.length).toBeGreaterThan(0); // the reduced-motion rule still names them
    for (const [, , body] of lidRules) expect(body).not.toMatch(/\bfill\s*:/);
  });
});
