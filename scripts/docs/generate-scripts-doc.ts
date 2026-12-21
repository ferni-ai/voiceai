#!/usr/bin/env npx tsx
/**
 * Deterministically generate SCRIPTS.md from root package.json (pnpm-only).
 *
 * Usage:
 *   pnpm tsx scripts/docs/generate-scripts-doc.ts
 *   pnpm tsx scripts/docs/generate-scripts-doc.ts --check
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(__dirname, '..', '..');

interface ScriptCategory {
  name: string;
  description: string;
  patterns: RegExp[];
}

const CATEGORIES: ScriptCategory[] = [
  {
    name: 'Core Development',
    description: 'Primary development, build, and local server commands.',
    patterns: [/^dev(?::|$)/, /^start(?::|$)/, /^build$/, /^ui-server$/, /^gateway$/, /^gen:/],
  },
  {
    name: 'Testing & Evals',
    description: 'Unit, integration, E2E, validation, and evaluation runners.',
    patterns: [/^test(?::|$)/, /^validate(?::|$)/, /^eval(?::|$)/, /^canary(?::|$)/],
  },
  {
    name: 'Code Quality & Audits',
    description: 'Typechecking, linting, formatting, ratchets, and audits.',
    patterns: [
      /^typecheck(?::|$)/,
      /^lint(?::|$)/,
      /^format(?::|$)/,
      /^quality(?::|$)/,
      /^audit(?::|$)/,
      /^debt(?::|$)/,
      /^ci(?::|$)/,
    ],
  },
  {
    name: 'Feature Flags',
    description: 'Flag creation, manifest generation, expiry, and graduation checks.',
    patterns: [/^flags(?::|$)/],
  },
  {
    name: 'Design System & Brand',
    description: 'Design tokens, icons, i18n, brand checks, and Storybook.',
    patterns: [
      /^tokens(?::|$)/,
      /^design(?::|-system)/,
      /^brand(?::|$)/,
      /^i18n(?::|$)/,
      /^icons(?::|$)/,
      /^favicons(?::|$)/,
      /^storybook(?::|$)/,
      /^sync(?::|$)/,
    ],
  },
  {
    name: 'Tools, Agents & Personas',
    description: 'Tool schemas, routing reports, personas, and agent CLI commands.',
    patterns: [
      /^tools?(?::|$)/,
      /^agents(?::|$)/,
      /^persona(?::|$)/,
      /^bridge(?::|$)/,
      /^semantic(?::|$)/,
    ],
  },
  {
    name: 'Build & Generation',
    description: 'Build pipelines, bundles, Turbo tasks, and code/doc generators.',
    patterns: [/^build:/, /^prebuild:/, /^turbo:/, /^bundle:/, /^generate(?::|$)/, /^docs:/],
  },
  {
    name: 'Deployment, Ops & Release',
    description: 'Deployments, rollouts, operations, infrastructure, and release checks.',
    patterns: [
      /^deploy(?::|$)/,
      /^ops(?::|$)/,
      /^rollout(?::|$)/,
      /^release(?::|$)/,
      /^infra(?::|$)/,
      /^backup(?::|$)/,
      /^warmup(?::|$)/,
      /^docker(?::|$)/,
      /^job(?::|$)/,
    ],
  },
  {
    name: 'Setup & Environment',
    description: 'Local setup, secrets sync, services, and environment tooling.',
    patterns: [
      /^setup(?::|$)/,
      /^env(?::|$)/,
      /^secrets(?::|$)/,
      /^services(?::|$)/,
      /^service(?::|$)/,
      /^sandbox$/,
      /^seed(?::|$)/,
      /^smart-home(?::|$)/,
      /^ecobee(?::|$)/,
    ],
  },
];

function formatCommandForDocs(command: string): string {
  const normalized = command.replace(/\bnpm run\b/g, 'pnpm').replace(/\|/g, '\\|');
  return normalized.length > 72 ? `${normalized.slice(0, 69)}...` : normalized;
}

/** Generate deterministic SCRIPTS.md markdown from a package.json scripts map. */
export function generateScriptsDoc(scripts: Record<string, string>): string {
  const categorized = new Map<string, Array<{ name: string; command: string }>>();
  const uncategorized: Array<{ name: string; command: string }> = [];

  for (const [name, command] of Object.entries(scripts)) {
    let matched = false;
    for (const category of CATEGORIES) {
      if (category.patterns.some((p) => p.test(name))) {
        const list = categorized.get(category.name) ?? [];
        list.push({ name, command });
        categorized.set(category.name, list);
        matched = true;
        break;
      }
    }
    if (!matched) {
      uncategorized.push({ name, command });
    }
  }

  const lines: string[] = [
    '# Ferni Scripts Reference',
    '',
    '> **Auto-generated** from `package.json`. Do not edit directly. Run `pnpm tsx scripts/docs/generate-scripts-doc.ts` (or `pnpm generate:scripts-doc`) to update.',
    '',
    'This project uses **pnpm** (`packageManager` in `package.json`). All commands below are invoked with `pnpm <script>`.',
    '',
    '## Quick Start',
    '',
    '```bash',
    'pnpm install                 # install dependencies and configure git hooks',
    'pnpm dev                     # start voice agent worker (src/agent.ts dev)',
    'pnpm ui-server               # start UI/API server on :3002',
    'pnpm -C apps/web dev         # start web app on :3004',
    'pnpm typecheck               # TypeScript check (8 GB heap)',
    'pnpm test:unit               # unit tests',
    'pnpm quality                 # typecheck + lint + format + tests',
    'pnpm ferni                   # interactive CLI',
    '```',
    '',
    '---',
    '',
  ];

  for (const category of CATEGORIES) {
    const entries = categorized.get(category.name);
    if (!entries || entries.length === 0) continue;

    lines.push(`## ${category.name}`, '', category.description, '');
    lines.push('| Script | Command |', '| --- | --- |');
    for (const { name, command } of [...entries].sort((a, b) => a.name.localeCompare(b.name))) {
      lines.push(`| \`pnpm ${name}\` | \`${formatCommandForDocs(command)}\` |`);
    }
    lines.push('');
  }

  if (uncategorized.length > 0) {
    lines.push('## Other Scripts', '');
    lines.push('| Script | Command |', '| --- | --- |');
    for (const { name, command } of [...uncategorized].sort((a, b) =>
      a.name.localeCompare(b.name)
    )) {
      lines.push(`| \`pnpm ${name}\` | \`${formatCommandForDocs(command)}\` |`);
    }
    lines.push('');
  }

  lines.push(
    '---',
    '',
    '## Additional Resources',
    '',
    '- [AGENTS.md](./AGENTS.md) — current stack, shipping rules, and conventions',
    '- [ONBOARDING.md](./ONBOARDING.md) — local setup and first PR walkthrough',
    '- [docs/decisions/register.md](./docs/decisions/register.md) — CI-enforced product and design decisions',
    '- [docs/runbooks/deploy.md](./docs/runbooks/deploy.md) — deploy and rollback runbook',
    '- [docs/README.md](./docs/README.md) — index of living documentation',
    ''
  );

  return lines.join('\n');
}

function main(): void {
  const checkOnly = process.argv.includes('--check');
  const pkgPath = join(REPO_ROOT, 'package.json');
  const outPath = join(REPO_ROOT, 'SCRIPTS.md');
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { scripts?: Record<string, string> };
  const scripts = pkg.scripts ?? {};
  const generated = generateScriptsDoc(scripts);

  if (checkOnly) {
    const existing = readFileSync(outPath, 'utf8');
    if (existing !== generated) {
      console.error(
        'SCRIPTS.md is out of date. Run `pnpm tsx scripts/docs/generate-scripts-doc.ts` to regenerate.'
      );
      process.exit(1);
    }
    console.log(`SCRIPTS.md is up to date (${Object.keys(scripts).length} scripts).`);
    return;
  }

  writeFileSync(outPath, generated, 'utf8');
  console.log(`Generated SCRIPTS.md with ${Object.keys(scripts).length} scripts.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
