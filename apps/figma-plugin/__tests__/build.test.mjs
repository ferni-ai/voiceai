import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

test('manifest.json points to built code and ui bundles', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  assert.equal(manifest.main, 'dist/code.js');
  assert.equal(manifest.ui, 'dist/ui.html');
  assert.ok(Array.isArray(manifest.editorType) && manifest.editorType.includes('figma'));
});

test('build emits non-empty code.js, ui.js, and ui.html artifacts', () => {
  for (const rel of ['dist/code.js', 'dist/ui.js', 'dist/ui.html']) {
    const file = path.join(ROOT, rel);
    assert.ok(fs.existsSync(file), `missing build artifact: ${rel}`);
    assert.ok(fs.statSync(file).size > 0, `empty build artifact: ${rel}`);
  }
});
