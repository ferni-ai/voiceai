/**
 * The lockfile resolves exactly one @livekit/agents, and every @livekit/agents-plugin-*
 * resolves to that same version, the one package.json pins (#4670).
 *
 * The plugins peer-depend on the exact agents version. Two copies in one install mean a
 * plugin loads its own AgentSession classes, our pnpm patch reaches only one of them, and
 * `instanceof` checks between the two fail silently.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(__dirname, '..', '..', '..');
const lock = readFileSync(join(ROOT, 'pnpm-lock.yaml'), 'utf8');
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
  dependencies: Record<string, string>;
};

/** Every version the lockfile's packages section resolves for one package name. */
function lockedVersions(name: string): string[] {
  const escaped = name.replace(/[/@.-]/g, (c) => `\\${c}`);
  const key = new RegExp(`^  '?${escaped}@(\\d+\\.\\d+\\.\\d+[^(':]*)`, 'gm');
  return [...new Set([...lock.matchAll(key)].map((m) => m[1]))].sort();
}

const livekitPackages = Object.keys(pkg.dependencies).filter(
  (n) => n === '@livekit/agents' || n.startsWith('@livekit/agents-plugin-')
);

describe('one @livekit/agents version in the lockfile', () => {
  const pinned = pkg.dependencies['@livekit/agents'];

  it('package.json pins an exact agents version, and every plugin pins the same one', () => {
    expect(pinned).toMatch(/^\d+\.\d+\.\d+$/);
    expect(livekitPackages.length).toBeGreaterThan(1);
    for (const n of livekitPackages) expect([n, pkg.dependencies[n]]).toEqual([n, pinned]);
  });

  it.each(livekitPackages)('%s resolves to exactly the pinned version', (name) => {
    expect(lockedVersions(name)).toEqual([pinned]);
  });
});
