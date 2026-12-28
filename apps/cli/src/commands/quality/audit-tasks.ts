/**
 * The audits `pnpm audit <name>` runs (audit.ts), and the directory they run from.
 *
 * Each `script` is relative to AUDIT_ROOT, the repo root, as package.json runs them: the
 * scripts scan `src/` from the current directory. A test resolves every `script` to a file
 * (#4907: the table pointed at a deleted validator, and ran from apps/cli/src/commands,
 * where audit-legacy found no `src/` and reported 0 items).
 *
 * @module quality/audit-tasks
 */

import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';

export interface AuditTask {
  name: string;
  description: string;
  script: string;
  category: 'quality' | 'architecture' | 'accessibility';
  acceptsArgs?: boolean;
}

/** The repo root: this file is apps/cli/src/commands/quality/audit-tasks.ts. */
export const AUDIT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..');

export const AUDITS: Record<string, AuditTask> = {
  quality: {
    name: 'Code Quality',
    description: 'Check for any types, console.log, file size limits',
    script: 'apps/cli/src/commands/quality/code-quality-check.ts',
    category: 'quality',
  },
  architecture: {
    name: 'Architecture Layers',
    description: 'Validate import direction and layer boundaries',
    script: 'apps/cli/src/commands/quality/architecture-gate.ts',
    category: 'architecture',
  },
  legacy: {
    name: 'Legacy Code',
    description: 'Find deprecated code and backward compatibility shims',
    script: 'apps/cli/src/commands/quality/audit-legacy.ts',
    category: 'quality',
  },
  a11y: {
    name: 'Accessibility',
    description: 'WCAG 2.1 AA accessibility audit (requires URL)',
    script: 'apps/cli/src/commands/quality/accessibility-audit.ts',
    category: 'accessibility',
    acceptsArgs: true,
  },
};
