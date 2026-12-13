import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const DOCKERFILES = [
  'Dockerfile.persona-service',
  'Dockerfile.tool-service',
  'Dockerfile.worker',
  'docker/Dockerfile.agent',
  'docker/Dockerfile.context',
  'docker/Dockerfile.landing',
  'docker/Dockerfile.outreach',
  'docker/Dockerfile.ui',
  'infra/Dockerfile.context',
  'infra/Dockerfile.worker',
  'infrastructure/docker/Dockerfile.context',
  'infrastructure/docker/Dockerfile.worker',
];

describe('Dockerfile supply-chain digest pinning', () => {
  it('pins every external FROM base image to an immutable @sha256 digest', () => {
    const root = process.cwd();
    const unpinned: string[] = [];

    for (const rel of DOCKERFILES) {
      const content = readFileSync(join(root, rel), 'utf8');
      const stageAliases = new Set<string>();
      for (const rawLine of content.split('\n')) {
        const line = rawLine.trim();
        const match = /^FROM\s+(?:--platform=\S+\s+)?(\S+)(?:\s+AS\s+(\S+))?/i.exec(line);
        if (!match) continue;
        const image = match[1];
        const alias = match[2];
        if (!stageAliases.has(image) && !/@sha256:[a-f0-9]{64}$/.test(image)) {
          unpinned.push(`${rel}: ${line}`);
        }
        if (alias) stageAliases.add(alias);
      }
    }

    expect(unpinned).toEqual([]);
  });
});
