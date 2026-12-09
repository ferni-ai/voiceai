import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SITE = process.env.SITE_DIR || path.join(__dirname, '..', '_site');

function htmlFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return htmlFiles(full);
    return entry.name.endsWith('.html') ? [full] : [];
  });
}

function builtFile(url) {
  const candidate = path.join(SITE, decodeURIComponent(url));
  return [
    candidate,
    path.join(candidate, 'index.html'),
    `${candidate.replace(/\/$/, '')}.html`,
  ].find((file) => fs.existsSync(file) && fs.statSync(file).isFile());
}

const pages = htmlFiles(SITE).map((file) => ({
  file: path.relative(SITE, file),
  html: fs.readFileSync(file, 'utf8'),
}));

test('the build emits index, 404, core stylesheets, and design-system docs pages', () => {
  for (const required of [
    '/index.html',
    '/404.html',
    '/css/docs.css',
    '/css/tokens.css',
    '/css/components.css',
    '/colors/',
    '/typography/',
    '/components/',
  ]) {
    assert.ok(builtFile(required), `missing required output: ${required}`);
  }
  assert.ok(pages.length >= 40, `expected >= 40 built HTML pages, found ${pages.length}`);
});

test('every built page has a non-empty title and HTML document structure', () => {
  const invalid = pages
    .filter(({ html }) => !/<title>[^<]+<\/title>/i.test(html) || !/<html\b/i.test(html))
    .map(({ file }) => file);
  assert.deepEqual(invalid, []);
});

test('all sidebar navigation links and local stylesheet/script assets resolve to built files', () => {
  const broken = [];
  for (const { file, html } of pages) {
    for (const match of html.matchAll(/<(?:link|script)\b[^>]*(?:href|src)="(\/[^"#?]*)"/gi)) {
      const target = match[1];
      if (!target || target.startsWith('//')) continue;
      if (!builtFile(target)) broken.push(`${file} -> ${target}`);
    }
    for (const nav of html.matchAll(/<nav\b[^>]*class="[^"]*sidebar-nav[^"]*"[^>]*>[\s\S]*?<\/nav>/gi)) {
      for (const match of nav[0].matchAll(/href="(\/[^"#?]*)"/gi)) {
        const target = match[1];
        if (!target || target.startsWith('//')) continue;
        if (!builtFile(target)) broken.push(`${file} (sidebar) -> ${target}`);
      }
    }
  }
  assert.deepEqual([...new Set(broken)], []);
});
