/**
 * The audit table (audit-tasks.ts) points only at scripts that exist, and runs them from the
 * repo root (#4907). Before, every entry said `scripts/<name>.ts` and ran from
 * apps/cli/src/commands, so `pnpm audit:architecture` failed with ERR_MODULE_NOT_FOUND.
 */
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import { AUDIT_ROOT, AUDITS } from '../audit-tasks.js';

const pkg = JSON.parse(readFileSync(join(AUDIT_ROOT, 'package.json'), 'utf8')) as {
  scripts: Record<string, string>;
};

describe('audit table', () => {
  it('runs from the repo root, the directory package.json runs the audits from', () => {
    expect(pkg.scripts['audit:architecture']).toBe(
      'npx tsx apps/cli/src/commands/quality/audit.ts architecture'
    );
    expect(existsSync(join(AUDIT_ROOT, 'src'))).toBe(true);
  });

  it.each(Object.entries(AUDITS))('%s: its script resolves to a file', (_key, task) => {
    expect(existsSync(join(AUDIT_ROOT, task.script)), task.script).toBe(true);
  });

  it('architecture runs the same gate as quality:arch', () => {
    expect(pkg.scripts['quality:arch']).toBe(`npx tsx ${AUDITS.architecture.script}`);
  });
});
