/**
 * The Error Rate Monitor's UI server check must see app errors. The UI server logs pino
 * JSON to stderr with no Cloud Logging severity (19,371 of 19,456 lines in a day had none,
 * 2026-12-28), so a filter on severity>=ERROR alone counted zero forever.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(__dirname, '..', '..', '..');
const workflow = readFileSync(join(ROOT, '.github/workflows/error-alerting.yml'), 'utf8');

function uiStep(): string {
  const start = workflow.indexOf('- name: Check UI Server errors');
  expect(start, 'UI step exists').toBeGreaterThan(-1);
  const next = workflow.indexOf('\n      - name: ', start + 1);
  return workflow.slice(start, next === -1 ? undefined : next);
}

describe('UI server error alerting', () => {
  it('counts pino error lines (level >= 50), not only Cloud Logging severity', () => {
    expect(uiStep()).toContain('jsonPayload.level>=50');
  });

  it('fails loudly when the log query fails instead of reporting zero', () => {
    const body = uiStep();
    expect(body).toContain('set -euo pipefail');
    expect(body).not.toMatch(/2>\/dev\/null/);
    expect(body).not.toMatch(/\|\|\s*echo "0"/);
  });
});
