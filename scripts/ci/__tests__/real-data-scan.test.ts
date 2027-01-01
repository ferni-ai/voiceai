import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { addedLines, scan, scanText } from '../real-data-scan.ts';

// Fixtures are assembled from pieces so this file never trips its own scan.
const num = (...parts: string[]): string => parts.join('-');
const at = (user: string, domain: string): string => `${user}@${domain}`;
const kinds = (text: string): string[] => scanText({ where: 'x', text }).map((f) => f.kind);

describe('real-data scan', () => {
  it('flags a phone number outside 555-01xx, in any common spelling', () => {
    expect(kinds(`call me at ${num('212', '867', '5309')}`)).toEqual(['phone']);
    expect(kinds(`(212) ${num('867', '5309')}`)).toEqual(['phone']);
    expect(kinds(`+1 212 867 ${'5309'}`.replace(/ (\d{4})$/, '.$1'))).toEqual(['phone']);
  });

  it('passes fictional, toll-free and non-phone numbers', () => {
    expect(kinds(num('212', '555', '0142'))).toEqual([]);
    expect(kinds(`1-${num('800', '273', '8255')}`)).toEqual([]);
    expect(kinds('released 2026-12-22, build 1234567890, v1.212.867.5309')).toEqual([]);
  });

  it('flags a personal email address but not a test or company one', () => {
    expect(kinds(at('jamie.r', 'gmail.com'))).toEqual(['email']);
    expect(kinds(at('jamie', 'icloud.com'))).toEqual(['email']);
    expect(kinds(`${at('jamie', 'example.com')} ${at('noreply', 'anthropic.com')}`)).toEqual([]);
  });

  it('flags a line that says it came off a real call, unless it forbids that', () => {
    expect(kinds(`// quote taken ${'from a real'} call`)).toEqual(['provenance']);
    expect(kinds(`the ${'real caller'} said this`)).toEqual(['provenance']);
    expect(kinds(`Fictional only: no text ${'from real'} calls.`)).toEqual([]);
    expect(kinds(`placed ${'from a live'} call`)).toEqual([]);
  });

  it('skips a line marked real-data-ok', () => {
    expect(kinds(`${num('212', '867', '5309')} // real-data-ok: a public switchboard`)).toEqual([]);
  });

  it('reads only added lines, with their file and new line number, and skips lockfiles', () => {
    const diff = [
      '+++ b/src/a.test.ts',
      '@@ -3,0 +4,2 @@',
      '+const ok = 1;',
      `+const phone = '${num('212', '867', '5309')}';`,
      '+++ b/pnpm-lock.yaml',
      '@@ -1 +1 @@',
      '-old',
      `+  integrity: ${num('212', '867', '5309')}`,
    ].join('\n');
    expect(scan(addedLines(diff))).toEqual([{ where: 'src/a.test.ts:5', kind: 'phone' }]);
  });

  it('names commit message lines', () => {
    const msg = { where: 'commit abc message', text: `fix: thing\n\nfrom the ${'real user'}s` };
    expect(scan([msg])).toEqual([{ where: 'commit abc message:3', kind: 'provenance' }]);
  });

  it('is wired into pre-push and PR Flow, and never prints the value', () => {
    const root = join(__dirname, '..', '..', '..');
    expect(readFileSync(join(root, '.husky/pre-push'), 'utf8')).toMatch(
      /real-data-scan\.ts" --range "origin\/main\.\.\$local_sha"/
    );
    const flow = readFileSync(join(root, '.github/workflows/pr-flow.yml'), 'utf8');
    expect(flow).toMatch(/real-data-scan\.ts --pr \$\{\{ github\.event\.pull_request\.number \}\}/);
    expect(flow).not.toMatch(/real-data-scan[^\n]*continue-on-error/);
    const src = readFileSync(join(root, 'scripts/ci/real-data-scan.ts'), 'utf8');
    expect(src).not.toMatch(/console\.log\([^)]*\.text/);
  });
});
