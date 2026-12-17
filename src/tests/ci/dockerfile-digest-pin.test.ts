import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const IGNORED_DIRS = new Set([
  '.git',
  '.next',
  '.turbo',
  'build',
  'coverage',
  'dist',
  'node_modules',
  'target',
]);

function discoverDockerfiles(dir: string, root: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!IGNORED_DIRS.has(entry.name)) {
        discoverDockerfiles(join(dir, entry.name), root, out);
      }
      continue;
    }
    if (entry.isFile() && (entry.name === 'Dockerfile' || entry.name.startsWith('Dockerfile.'))) {
      out.push(relative(root, join(dir, entry.name)));
    }
  }
  return out;
}

function findUnpinnedFromLines(relPath: string, content: string): string[] {
  const unpinned: string[] = [];
  const stageAliases = new Set<string>();
  let heredocEnd: string | null = null;
  for (const rawLine of content.split('\n')) {
    const line = rawLine.trim();
    if (heredocEnd !== null) {
      if (line === heredocEnd) heredocEnd = null;
      continue;
    }
    const heredocMatch = /<<-?['"]?([A-Za-z_][A-Za-z0-9_]*)['"]?/.exec(line);
    if (heredocMatch) {
      heredocEnd = heredocMatch[1];
      continue;
    }
    const match = /^FROM\s+(?:--platform=\S+\s+)?(\S+)(?:\s+AS\s+(\S+))?/i.exec(line);
    if (!match) continue;
    const image = match[1];
    const alias = match[2];
    if (image !== 'scratch' && !stageAliases.has(image) && !/@sha256:[a-f0-9]{64}$/.test(image)) {
      unpinned.push(`${relPath}: ${line}`);
    }
    if (alias) stageAliases.add(alias);
  }
  return unpinned;
}

describe('Dockerfile supply-chain digest pinning', () => {
  it('discovers all Dockerfiles in the repo and pins every external FROM image to @sha256', () => {
    const root = process.cwd();
    const dockerfiles = discoverDockerfiles(root, root).sort();
    expect(dockerfiles.length).toBeGreaterThanOrEqual(15);

    const unpinned = dockerfiles.flatMap((rel) =>
      findUnpinnedFromLines(rel, readFileSync(join(root, rel), 'utf8'))
    );
    expect(unpinned).toEqual([]);
  });

  it('flags an unpinned FROM line as a supply-chain regression', () => {
    const sample = 'FROM node:22-slim AS builder\nFROM builder AS final\n';
    expect(findUnpinnedFromLines('synthetic/Dockerfile', sample)).toEqual([
      'synthetic/Dockerfile: FROM node:22-slim AS builder',
    ]);
  });
});
