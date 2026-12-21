#!/usr/bin/env npx tsx
/**
 * Auto-generate SCRIPTS.md from package.json (delegates to scripts/docs/generate-scripts-doc.ts).
 *
 * Usage:
 *   pnpm generate:scripts-doc
 */

import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { findProjectRoot } from '../../utils/project-root.js';

const PROJECT_ROOT = findProjectRoot();
const generator = join(PROJECT_ROOT, 'scripts', 'docs', 'generate-scripts-doc.ts');

execFileSync('npx', ['tsx', generator, ...process.argv.slice(2)], {
  cwd: PROJECT_ROOT,
  stdio: 'inherit',
});
