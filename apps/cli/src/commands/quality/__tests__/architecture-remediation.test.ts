import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { RULES, type Rule, type Violation } from '../architecture-gate.js';
import { formatRemediationHint, remediationFor } from '../architecture-remediation.js';

const MAP: Record<string, string> = {
  'src/app': 'L5',
  'src/pipeline': 'L4',
  'src/memory': 'L3:memory',
  'src/affect': 'L3:affect',
  'src/kernel': 'L2',
  'src/adapters': 'L1',
};

let root: string | undefined;

function makeRepo(files: Record<string, string>): string {
  root = mkdtempSync(join(tmpdir(), 'arch-remediation-'));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

afterEach(() => {
  if (root) {
    rmSync(root, { recursive: true, force: true });
    root = undefined;
  }
});

describe('architecture remediation recipes', () => {
  it('covers every rule in RULES with a non-generic, path-specific single-turn recipe', () => {
    const dir = makeRepo({
      'src/memory/recall/index.ts': 'export {};\n',
      'src/memory/recall/engine.ts': 'export {};\n',
    });

    const samples: Record<Rule, Violation> = {
      upward: { rule: 'upward', from: 'src/memory/store.ts', to: 'src/pipeline/turn.ts', line: 7 },
      'type-upward': {
        rule: 'type-upward',
        from: 'src/memory/store.ts',
        to: 'src/pipeline/turn.ts',
        line: 9,
      },
      'core-to-platform': {
        rule: 'core-to-platform',
        from: 'src/memory/store.ts',
        to: 'src/adapters/db.ts',
        line: 4,
      },
      'type-core-to-platform': {
        rule: 'type-core-to-platform',
        from: 'src/memory/store.ts',
        to: 'src/adapters/db.ts',
        line: 5,
      },
      'context-internal': {
        rule: 'context-internal',
        from: 'src/memory/store.ts',
        to: 'src/affect/deep/arc.ts',
        line: 11,
      },
      'type-context-internal': {
        rule: 'type-context-internal',
        from: 'src/memory/store.ts',
        to: 'src/affect/deep/arc.ts',
        line: 12,
      },
      'orchestration-internal': {
        rule: 'orchestration-internal',
        from: 'src/pipeline/turn.ts',
        to: 'src/memory/recall/engine.ts',
        line: 3,
      },
      'type-orchestration-internal': {
        rule: 'type-orchestration-internal',
        from: 'src/pipeline/turn.ts',
        to: 'src/memory/recall/engine.ts',
        line: 8,
      },
      cycle: { rule: 'cycle', from: 'src/memory/a.ts', to: 'src/memory/b.ts', line: 2 },
      vendor: { rule: 'vendor', from: 'src/memory/store.ts', to: 'firebase-admin', line: 1 },
    };

    for (const rule of RULES) {
      const v = samples[rule];
      const recipe = remediationFor(v, dir, MAP);
      expect(recipe.rule).toBe(rule);
      expect(recipe.summary).not.toContain('Remove disallowed edge');
      expect(recipe.steps.length).toBeGreaterThanOrEqual(2);
      expect(recipe.verify).toBe('pnpm quality:arch');

      const hint = formatRemediationHint(v, dir, MAP);
      expect(hint).not.toContain('\n');
      expect(hint).toContain('[verify: pnpm quality:arch]');
    }
  });

  it('names the exact nearest barrel or index.ts to create for orchestration-internal', () => {
    const dir = makeRepo({
      'src/memory/index.ts': 'export {};\n'.repeat(25),
      'src/memory/recall/index.ts': 'export {};\n',
      'src/memory/recall/engine.ts': 'export {};\n',
      'src/memory/recall/deep/leaf.ts': 'export {};\n',
      'src/memory/store/file.ts': 'export {};\n',
      'src/affect/arc/inner.ts': 'export {};\n',
    });

    const sameDir = remediationFor(
      {
        rule: 'orchestration-internal',
        from: 'src/pipeline/turn.ts',
        to: 'src/memory/recall/engine.ts',
        line: 10,
      },
      dir,
      MAP
    );
    expect(sameDir.summary).toContain('src/memory/recall/index.ts');
    expect(sameDir.steps.join(' ')).toContain("'../memory/recall/index.js'");

    const ancestor = remediationFor(
      {
        rule: 'orchestration-internal',
        from: 'src/pipeline/turn.ts',
        to: 'src/memory/recall/deep/leaf.ts',
        line: 14,
      },
      dir,
      MAP
    );
    expect(ancestor.summary).toContain('src/memory/recall/index.ts');
    expect(ancestor.summary).toContain('src/memory/recall/deep/index.ts');

    const prefixRoot = remediationFor(
      {
        rule: 'type-orchestration-internal',
        from: 'src/pipeline/turn.ts',
        to: 'src/memory/store/file.ts',
        line: 6,
      },
      dir,
      MAP
    );
    expect(prefixRoot.summary).toContain('src/memory/store/index.ts');
    expect(prefixRoot.summary).toContain('26-line src/memory/index.ts');
    expect(prefixRoot.steps.join(' ')).toContain('src/types/');

    const none = remediationFor(
      {
        rule: 'orchestration-internal',
        from: 'src/pipeline/turn.ts',
        to: 'src/affect/arc/inner.ts',
        line: 4,
      },
      dir,
      MAP
    );
    expect(none.summary).toContain('Add src/affect/arc/index.ts');
  });

  it('names the target context barrel for context-internal and src/types/ for type-context-internal', () => {
    const runtime = remediationFor(
      { rule: 'context-internal', from: 'src/memory/a.ts', to: 'src/affect/deep/y.ts', line: 15 },
      process.cwd(),
      MAP
    );
    expect(runtime.summary).toContain('src/affect/index.ts');
    expect(runtime.steps.join(' ')).toContain("'../affect/index.js'");

    const typeOnly = remediationFor(
      {
        rule: 'type-context-internal',
        from: 'src/memory/a.ts',
        to: 'src/affect/deep/y.ts',
        line: 16,
      },
      process.cwd(),
      MAP
    );
    expect(typeOnly.summary).toContain('src/affect/index.ts');
    expect(typeOnly.summary).toContain('src/types/');
  });

  it('names a port file and L1 adapter guidance for core-to-platform and vendor violations', () => {
    const c2p = remediationFor(
      { rule: 'core-to-platform', from: 'src/memory/store.ts', to: 'src/adapters/db.ts', line: 5 },
      process.cwd(),
      MAP
    );
    expect(c2p.summary).toContain('src/memory/ports.ts');
    expect(c2p.summary).toContain('L3');

    const fbVendor = remediationFor(
      { rule: 'vendor', from: 'src/memory/store.ts', to: 'firebase-admin', line: 1 },
      process.cwd(),
      MAP
    );
    expect(fbVendor.summary).toContain('src/services/persistence/');
    expect(fbVendor.summary).toContain('src/memory/ports.ts');

    const lkVendor = remediationFor(
      { rule: 'vendor', from: 'src/kernel/room.ts', to: '@livekit/rtc-node', line: 2 },
      process.cwd(),
      MAP
    );
    expect(lkVendor.summary).toContain('src/agents/model-provider/');
    expect(lkVendor.summary).toContain('L2');

    const googleVendor = remediationFor(
      { rule: 'vendor', from: 'src/memory/embed.ts', to: '@google/genai', line: 3 },
      process.cwd(),
      MAP
    );
    expect(googleVendor.summary).toContain('src/services/llm/');
  });

  it('distinguishes barrel vs leaf cycles in cycle recipes', () => {
    const barrelCycle = remediationFor(
      { rule: 'cycle', from: 'src/memory/a.ts', to: 'src/memory/index.ts', line: 3 },
      process.cwd(),
      MAP
    );
    expect(barrelCycle.summary).toContain(
      'Import the specific sibling module directly instead of barrel src/memory/index.ts'
    );

    const leafCycle = remediationFor(
      { rule: 'cycle', from: 'src/memory/a.ts', to: 'src/memory/b.ts', line: 3 },
      process.cwd(),
      MAP
    );
    expect(leafCycle.summary).toContain(
      'Extract shared types/helpers from src/memory/a.ts and src/memory/b.ts'
    );
  });
});
