/**
 * Parity guard: every VITE_* switch read by apps/web/src or apps/web/index.html
 * must be plumbed into deploy-firebase.yml ("Build frontend") and .env.e2e-all-features,
 * unless explicitly classified as runtime config, dev-only, or declined.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const THIS_DIR = dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = join(THIS_DIR, '..', '..');
const REPO_ROOT = join(WEB_ROOT, '..', '..');

const NON_PLUMBED_ALLOWLIST: Readonly<Record<string, 'config' | 'dev-only' | 'declined'>> = {
  VITE_DEV_PANEL_AUTO: 'dev-only',
  VITE_DEV_PANEL_KEY: 'dev-only',
  VITE_FIREBASE_API_KEY: 'config',
  VITE_FIREBASE_APP_ID: 'config',
  VITE_FIREBASE_AUTH_DOMAIN: 'config',
  VITE_FIREBASE_MESSAGING_SENDER_ID: 'config',
  VITE_FIREBASE_PROJECT_ID: 'config',
  VITE_FIREBASE_STORAGE_BUCKET: 'config',
  VITE_GOOGLE_CLIENT_ID: 'declined',
  VITE_USE_FIREBASE_EMULATORS: 'dev-only',
  VITE_VAPID_PUBLIC_KEY: 'config',
};

const SOURCE_FILE = /\.(?:[cm]?[jt]sx?|vue)$/;
const NOT_A_READ_FILE = /\.(?:test|spec)\.[^.]+$|\.d\.[cm]?ts$/;
const NOT_A_READ_DIR = new Set(['__tests__', '__mocks__', 'node_modules']);
const COMMENT_LINE = /^\s*(?:\/\/|\/\*|\*)/;
const ACCESS = [
  /\benv\s*\??\.\s*(VITE_[A-Z0-9_]+)\b/g,
  /\benv\??\.?\[\s*['"`](VITE_[A-Z0-9_]+)['"`]\s*\]/g,
];

function collectSourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!NOT_A_READ_DIR.has(entry.name)) files.push(...collectSourceFiles(full));
    } else if (SOURCE_FILE.test(entry.name) && !NOT_A_READ_FILE.test(entry.name)) {
      files.push(full);
    }
  }
  return files;
}

function collectReadFlags(): Set<string> {
  const found = new Set<string>();
  for (const file of collectSourceFiles(join(WEB_ROOT, 'src'))) {
    const code = readFileSync(file, 'utf8')
      .split('\n')
      .filter((line) => !COMMENT_LINE.test(line))
      .join('\n');
    for (const pattern of ACCESS) {
      for (const match of code.matchAll(pattern)) {
        if (match[1]) found.add(match[1]);
      }
    }
  }
  const html = readFileSync(join(WEB_ROOT, 'index.html'), 'utf8');
  for (const match of html.matchAll(/%(VITE_[A-Z0-9_]+)%/g)) {
    if (match[1]) found.add(match[1]);
  }
  return found;
}

function collectWorkflowFlags(workflowPath: string, stepName: string): Set<string> {
  const lines = readFileSync(workflowPath, 'utf8').split('\n');
  const start = lines.findIndex((line) => line.trim() === `- name: ${stepName}`);
  if (start < 0) throw new Error(`Missing step "${stepName}" in ${workflowPath}`);
  const flags = new Set<string>();
  for (const line of lines.slice(start + 1)) {
    if (/^\s*- (name|uses):/.test(line)) break;
    const match = /^\s+(VITE_[A-Z0-9_]+):\s*.+$/.exec(line);
    if (match?.[1]) flags.add(match[1]);
  }
  return flags;
}

function collectEnvFileFlags(envPath: string): Set<string> {
  const text = readFileSync(envPath, 'utf8');
  return new Set([...text.matchAll(/^(VITE_[A-Z0-9_]+)=/gm)].map((m) => m[1] as string));
}

describe('VITE_* flag plumbing parity', () => {
  const readFlags = collectReadFlags();
  const deployFlags = collectWorkflowFlags(
    join(REPO_ROOT, '.github/workflows/deploy-firebase.yml'),
    'Build frontend'
  );
  const e2eEnvFlags = collectEnvFileFlags(join(REPO_ROOT, '.env.e2e-all-features'));

  it('plumbs every product VITE_* flag read by apps/web into deploy-firebase.yml', () => {
    const unplumbed = [...readFlags]
      .filter((name) => !deployFlags.has(name) && !(name in NON_PLUMBED_ALLOWLIST))
      .sort();
    expect(unplumbed).toEqual([]);
  });

  it('plumbs every product VITE_* flag read by apps/web into .env.e2e-all-features', () => {
    const missingInE2e = [...readFlags]
      .filter((name) => !(name in NON_PLUMBED_ALLOWLIST) && !e2eEnvFlags.has(name))
      .sort();
    expect(missingInE2e).toEqual([]);
  });

  it('keeps dev-only and declined flags out of deploy-firebase.yml', () => {
    for (const [name, category] of Object.entries(NON_PLUMBED_ALLOWLIST)) {
      if (category === 'dev-only' || category === 'declined') {
        expect(deployFlags.has(name), `${name} (${category}) must not be built into prod`).toBe(
          false
        );
      }
    }
  });
});
