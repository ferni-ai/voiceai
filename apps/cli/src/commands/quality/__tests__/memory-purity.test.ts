import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  isMemoryPurityPath,
  lowerMemoryPurityBaseline,
  memoryPurityKey,
  newMemoryPurityViolations,
  scanMemoryPurity,
} from '../memory-purity.js';

let root: string;
function repo(files: Record<string, string>): { root: string; files: string[] } {
  root = mkdtempSync(join(tmpdir(), 'memory-purity-'));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return { root, files: Object.keys(files) };
}

const scan = (files: Record<string, string>) => {
  const r = repo(files);
  return scanMemoryPurity(r.root, r.files);
};

afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
});

describe('memory-purity: scoped paths and adapter exemptions', () => {
  it('enforces all 8 pure roots and exempts adapters/firestore', () => {
    expect(isMemoryPurityPath('src/memory/domain/person-key.ts')).toBe(true);
    expect(isMemoryPurityPath('src/memory/use-cases/record-fact.ts')).toBe(true);
    expect(isMemoryPurityPath('src/memory/ontology/domain/entity.ts')).toBe(true);
    expect(isMemoryPurityPath('src/memory/ontology/ports/store.ts')).toBe(true);
    expect(isMemoryPurityPath('src/memory/ontology/use-cases/merge.ts')).toBe(true);
    expect(isMemoryPurityPath('src/memory/ontology/mapping/codec.ts')).toBe(true);
    expect(isMemoryPurityPath('src/intelligence/dreaming/consolidate.ts')).toBe(true);
    expect(isMemoryPurityPath('src/intelligence/reasoning/infer.ts')).toBe(true);

    expect(isMemoryPurityPath('src/memory/adapters/firestore/store.ts')).toBe(false);
    expect(isMemoryPurityPath('src/memory/ontology/adapters/firestore/repo.ts')).toBe(false);
    expect(isMemoryPurityPath('src/services/platform/user-records-export.ts')).toBe(false);
  });
});

describe('memory-purity: detection of Firestore imports', () => {
  it('passes on pure domain, port, dreaming, reasoning, and adapter files', () => {
    expect(
      scan({
        'src/memory/domain/pure.ts':
          'export function normalize(v: string): string { return v.trim(); }\n',
        'src/memory/ontology/ports/repo.ts':
          'export interface EntityRepo { get(id: string): Promise<void>; }\n',
        'src/intelligence/dreaming/cycle.ts':
          "import type { EntityRepo } from '../../memory/ontology/ports/repo.js';\nexport const run = (r: EntityRepo) => r;\n",
        'src/intelligence/reasoning/plan.ts':
          'export const score = (n: number): number => n * 2;\n',
        'src/memory/ontology/adapters/firestore/repo.ts':
          "import { Firestore } from '@google-cloud/firestore';\nexport type Db = Firestore;\n",
      })
    ).toEqual([]);
  });

  it('catches static, type-only, dynamic, require, wrapper, and getFirestore imports', () => {
    const found = scan({
      'src/memory/domain/bad-pkg.ts':
        "import { Firestore } from '@google-cloud/firestore';\nexport const x = Firestore;\n",
      'src/memory/use-cases/bad-type.ts':
        "import type { Timestamp } from '@google-cloud/firestore';\nexport type T = Timestamp;\n",
      'src/memory/ontology/domain/bad-admin.ts':
        "import { getFirestore } from 'firebase-admin/firestore';\nexport const db = getFirestore;\n",
      'src/memory/ontology/ports/bad-named.ts':
        "import { getFirestore } from '../../../utils/db.js';\nexport const db = getFirestore;\n",
      'src/memory/ontology/use-cases/bad-wrapper.ts':
        "import { runQuery } from '../../../utils/firestore-utils.js';\nexport const q = runQuery;\n",
      'src/memory/ontology/mapping/bad-dyn.ts':
        "export const load = () => import('@google-cloud/firestore');\n",
      'src/intelligence/dreaming/bad-req.ts':
        "export const fs = require('@google-cloud/firestore');\n",
      'src/intelligence/reasoning/bad-reexport.ts':
        "export { FieldValue } from '@google-cloud/firestore';\n",
    });

    expect(found.map(memoryPurityKey).sort()).toEqual([
      'src/intelligence/dreaming/bad-req.ts -> @google-cloud/firestore',
      'src/intelligence/reasoning/bad-reexport.ts -> @google-cloud/firestore',
      'src/memory/domain/bad-pkg.ts -> @google-cloud/firestore',
      'src/memory/ontology/domain/bad-admin.ts -> firebase-admin/firestore',
      'src/memory/ontology/mapping/bad-dyn.ts -> @google-cloud/firestore',
      'src/memory/ontology/ports/bad-named.ts -> ../../../utils/db.js#getFirestore',
      'src/memory/ontology/use-cases/bad-wrapper.ts -> ../../../utils/firestore-utils.js',
      'src/memory/use-cases/bad-type.ts -> @google-cloud/firestore',
    ]);
  });
});

describe('memory-purity: shrink-only ratchet', () => {
  it('blocks new violations and lowers baseline when violations are removed', () => {
    const legacyKey = 'src/memory/domain/legacy.ts -> @google-cloud/firestore';
    const base = [legacyKey];
    const now = scan({
      'src/memory/domain/new-bad.ts': "import '@google-cloud/firestore';\n",
    });
    expect(newMemoryPurityViolations(base, now).map(memoryPurityKey)).toEqual([
      'src/memory/domain/new-bad.ts -> @google-cloud/firestore',
    ]);
    expect(lowerMemoryPurityBaseline(base, now)).toEqual([]);
  });
});
