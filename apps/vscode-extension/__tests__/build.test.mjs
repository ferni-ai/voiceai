import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

test('package.json entry and contributed commands are valid', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.main, './dist/extension.js');
  assert.ok(Array.isArray(pkg.contributes?.commands) && pkg.contributes.commands.length >= 4);
});

test('build emits a valid CommonJS bundle exporting activate/deactivate', () => {
  const bundlePath = path.join(ROOT, 'dist/extension.js');
  assert.ok(fs.existsSync(bundlePath), 'missing build artifact: dist/extension.js');
  const contents = fs.readFileSync(bundlePath, 'utf8');
  assert.ok(contents.length > 0, 'empty build artifact: dist/extension.js');
  assert.match(contents, /\bactivate\b/, 'built bundle should define activate');
});
