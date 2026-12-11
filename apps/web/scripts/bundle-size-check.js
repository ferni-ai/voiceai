#!/usr/bin/env node
/**
 * Bundle Size & Production Surface Check
 *
 * Validates that the production bundle stays within size budgets (reading
 * dist/.vite/manifest.json so initial load is measured separately from lazy
 * screens and per-locale chunks) and that no dev-only panels, quarantined
 * verticals, duplicate voice-engine scripts, or internal demo HTML files ship.
 *
 * Run after build: node scripts/bundle-size-check.js
 *
 * Exit codes:
 *   0 - All budgets and surface checks passed
 *   1 - One or more budgets or surface checks failed
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const DIST_ROOT = join(__dirname, '..', 'dist');
const DIST_ASSETS = join(DIST_ROOT, 'assets');
const MANIFEST_PATH = join(DIST_ROOT, '.vite', 'manifest.json');

// Budgets in KiB (1024 bytes)
const LIMITS = {
  initialTotalKB: 1350, // Entry JS + static imports + entry CSS
  mainEntryKB: 600, // Main index-*.js chunk
  vendorChunkKB: 300, // Initial vendor-*.js chunk
  vendorRtcChunkKB: 650, // Lazy livekit-client vendor-rtc-*.js chunk
  lazyAppChunkKB: 380, // Any single lazy app screen chunk
  localeCoreChunkKB: 130, // Any single <locale>.core-*.js chunk
  localePanelChunkKB: 240, // Any single <locale>.panels-*.js chunk
  warningThreshold: 0.9,
};

// Dev-only / quarantined chunks that must never appear in dist/assets/
const FORBIDDEN_CHUNK_PREFIXES = [
  'dev-panel.ui-',
  'insights-debug-panel.ui-',
  'trigger-debug-panel.ui-',
  'bth-analytics-dashboard.ui-',
  'marketplace.ui-',
  'marketplace-admin.ui-',
  'vibe-controller.ui-',
  'smart-home-settings.ui-',
  'roadmap-panel.ui-',
  'roadmap.service-',
  'custom-agent-wizard.ui-',
  'custom-agent-editor.ui-',
  'music-dashboard.ui-',
  'knowledge-quiz.ui-',
  'ritual-builder.ui-',
  'household-manager.ui-',
  'voice-enrollment.ui-',
  'voice-reenroll-card.ui-',
  'voice-id-badge.ui-',
  'predictions.ui-',
  'prediction-tracker.ui-',
  'wearable-settings.ui-',
  'oura-settings.ui-',
  'apple-health-settings.ui-',
  'video-settings.ui-',
];

const ALLOWED_DIST_HTML = new Set(['index.html', 'offline.html', 'plaid-link.html']);

function formatKB(kb) {
  return kb < 1024 ? `${kb.toFixed(1)} KB` : `${(kb / 1024).toFixed(2)} MB`;
}

function collectInitialFiles(manifest) {
  const entry = manifest['index.html'];
  const files = new Set();
  if (!entry) return files;
  const seen = new Set();
  const stack = ['index.html'];
  while (stack.length > 0) {
    const key = stack.pop();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const chunk = manifest[key];
    if (!chunk) continue;
    files.add(chunk.file);
    for (const css of chunk.css ?? []) files.add(css);
    for (const imp of chunk.imports ?? []) stack.push(imp);
  }
  return files;
}

function main() {
  console.log('');
  console.log('='.repeat(64));
  console.log('  BUNDLE SIZE & PRODUCTION SURFACE CHECK');
  console.log('='.repeat(64));

  if (!existsSync(DIST_ASSETS) || !existsSync(MANIFEST_PATH)) {
    console.error('Error: dist/assets or dist/.vite/manifest.json missing. Run "pnpm build" first.');
    process.exit(1);
  }

  const manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));
  const initialSet = collectInitialFiles(manifest);
  const entryFile = manifest['index.html']?.file ?? '';

  const assetFiles = readdirSync(DIST_ASSETS).filter((f) => /\.(js|css)$/.test(f));
  const jsChunks = [];
  const cssFiles = [];
  let initialTotalKB = 0;

  for (const name of assetFiles) {
    const kb = statSync(join(DIST_ASSETS, name)).size / 1024;
    const rel = `assets/${name}`;
    if (initialSet.has(rel)) initialTotalKB += kb;
    if (name.endsWith('.js')) jsChunks.push({ name, rel, kb });
    else if (name.endsWith('.css')) cssFiles.push({ name, rel, kb });
  }

  jsChunks.sort((a, b) => b.kb - a.kb);

  const failures = [];
  const warnings = [];

  function checkBudget(label, actualKB, limitKB) {
    const icon =
      actualKB > limitKB ? '✗' : actualKB > limitKB * LIMITS.warningThreshold ? '⚠' : '✓';
    console.log(`  ${icon} ${label}: ${formatKB(actualKB)} (limit: ${formatKB(limitKB)})`);
    if (actualKB > limitKB) failures.push(`${label}: ${formatKB(actualKB)} > ${formatKB(limitKB)}`);
    else if (actualKB > limitKB * LIMITS.warningThreshold) warnings.push(label);
  }

  console.log('\n📦 Initial Load Budget');
  console.log('-'.repeat(64));
  checkBudget('Initial load total (JS + CSS)', initialTotalKB, LIMITS.initialTotalKB);

  const entryChunk = jsChunks.find((c) => c.rel === entryFile);
  if (entryChunk) {
    checkBudget(`Main entry (${entryChunk.name})`, entryChunk.kb, LIMITS.mainEntryKB);
  } else {
    failures.push('Could not locate main entry chunk in manifest');
  }

  console.log('\n📄 Chunk Budgets');
  console.log('-'.repeat(64));
  let maxLazyApp = null;
  let maxLocaleCore = null;
  let maxLocalePanel = null;

  for (const chunk of jsChunks) {
    if (chunk.rel === entryFile) continue;

    if (chunk.name.startsWith('vendor-rtc-')) {
      checkBudget(`Lazy RTC vendor (${chunk.name})`, chunk.kb, LIMITS.vendorRtcChunkKB);
      continue;
    }
    if (chunk.name.startsWith('vendor-') || chunk.name.startsWith('firestore-')) {
      checkBudget(`Vendor (${chunk.name})`, chunk.kb, LIMITS.vendorChunkKB);
      continue;
    }
    if (/\.core-[A-Za-z0-9_-]+\.js$/.test(chunk.name)) {
      if (!maxLocaleCore || chunk.kb > maxLocaleCore.kb) maxLocaleCore = chunk;
      if (chunk.kb > LIMITS.localeCoreChunkKB) {
        failures.push(
          `Locale core chunk ${chunk.name}: ${formatKB(chunk.kb)} > ${formatKB(LIMITS.localeCoreChunkKB)}`
        );
      }
      continue;
    }
    if (/\.panels-\d+-[A-Za-z0-9_-]+\.js$/.test(chunk.name)) {
      if (!maxLocalePanel || chunk.kb > maxLocalePanel.kb) maxLocalePanel = chunk;
      if (chunk.kb > LIMITS.localePanelChunkKB) {
        failures.push(
          `Locale panel chunk ${chunk.name}: ${formatKB(chunk.kb)} > ${formatKB(LIMITS.localePanelChunkKB)}`
        );
      }
      continue;
    }

    if (!maxLazyApp || chunk.kb > maxLazyApp.kb) maxLazyApp = chunk;
    if (chunk.kb > LIMITS.lazyAppChunkKB) {
      failures.push(
        `Lazy app chunk ${chunk.name}: ${formatKB(chunk.kb)} > ${formatKB(LIMITS.lazyAppChunkKB)}`
      );
    }
  }

  if (maxLazyApp) {
    checkBudget(`Largest lazy app chunk (${maxLazyApp.name})`, maxLazyApp.kb, LIMITS.lazyAppChunkKB);
  }
  if (maxLocaleCore) {
    checkBudget(
      `Largest core locale chunk (${maxLocaleCore.name})`,
      maxLocaleCore.kb,
      LIMITS.localeCoreChunkKB
    );
  }
  if (maxLocalePanel) {
    checkBudget(
      `Largest panel locale chunk (${maxLocalePanel.name})`,
      maxLocalePanel.kb,
      LIMITS.localePanelChunkKB
    );
  }

  console.log('\n🛡️  Production Surface Guards');
  console.log('-'.repeat(64));

  const forbiddenFound = jsChunks
    .filter((c) => FORBIDDEN_CHUNK_PREFIXES.some((prefix) => c.name.startsWith(prefix)))
    .map((c) => c.name);
  if (forbiddenFound.length > 0) {
    console.log(`  ✗ Forbidden dev/quarantined chunks found: ${forbiddenFound.join(', ')}`);
    failures.push(`Forbidden chunks shipped: ${forbiddenFound.join(', ')}`);
  } else {
    console.log('  ✓ Zero dev-panel or quarantined vertical chunks in dist/assets');
  }

  if (existsSync(join(DIST_ROOT, 'voice-engine.js'))) {
    console.log('  ✗ Legacy render-blocking dist/voice-engine.js found');
    failures.push('dist/voice-engine.js must not ship');
  } else {
    console.log('  ✓ No legacy render-blocking voice-engine.js in dist/');
  }

  const unexpectedHtml = readdirSync(DIST_ROOT).filter(
    (f) => f.endsWith('.html') && !ALLOWED_DIST_HTML.has(f)
  );
  if (unexpectedHtml.length > 0) {
    console.log(`  ✗ Unexpected internal/demo HTML pages in dist/: ${unexpectedHtml.join(', ')}`);
    failures.push(`Unexpected HTML files in dist/: ${unexpectedHtml.join(', ')}`);
  } else {
    console.log(
      `  ✓ Only allowed HTML files in dist/ (${[...ALLOWED_DIST_HTML].join(', ')})`
    );
  }

  console.log('\n' + '='.repeat(64));
  if (failures.length > 0) {
    console.log('  STATUS: FAILED');
    for (const f of failures) console.log(`  - ${f}`);
    console.log('='.repeat(64));
    process.exit(1);
  }
  if (warnings.length > 0) {
    console.log(`  STATUS: PASSED (with ${warnings.length} approaching-limit warning(s))`);
  } else {
    console.log('  STATUS: PASSED');
  }
  console.log('='.repeat(64));
  console.log('');
}

main();
