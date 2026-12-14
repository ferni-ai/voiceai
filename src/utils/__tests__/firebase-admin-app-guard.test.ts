/**
 * Nothing new may initialize firebase-admin itself or use its namespaced API.
 *
 * firebase-admin 14 removes the namespaced API (`import admin from 'firebase-admin'`,
 * `admin.firestore()`, `admin.apps`), and the default app must be initialized in one
 * place (getAdminApp in ../firebase-admin-app.ts) so its config doesn't depend on which
 * module runs first. The files below predate that and still initialize the app
 * themselves; remove a file from the list when you move it onto getAdminApp().
 *
 * The firebase-admin 14 bump does not wait for this list to empty. v14 still exports
 * initializeApp and getApps by name from firebase-admin/app, and these files already
 * call them that way with the same options they always passed, so the bump changes
 * none of their behaviour. Moving them onto getAdminApp() is separate work, and this
 * test keeps new direct initialization from coming back meanwhile.
 *
 * The root `firebase-admin` import is the namespaced API, so it is checked in every
 * tracked source file (src, scripts, apps), in any form TypeScript's import scanner
 * sees: static, re-export, `typeof import()`, `import()` and `require()`. Text inside
 * strings and templates (test fixtures) is not an import. Direct `initializeApp(` is
 * checked in src only.
 */
import { execFileSync } from 'child_process';
import { readdirSync, readFileSync, statSync } from 'fs';
import type { IncomingMessage, ServerResponse } from 'http';
import { join, relative } from 'path';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';

const REPO_ROOT = join(__dirname, '..', '..', '..');
const HELPER = 'src/utils/firebase-admin-app.ts';
const SHARED_FIRESTORE_HELPER = 'src/utils/shared-firestore.ts';

const NOT_YET_MIGRATED = new Set([
  'src/agents/shared/performance/batch-firestore.ts',
  'src/agents/shared/shutdown-handler.ts',
  'src/agents/voice-agent/session-init-handler.ts',
  'src/api/v1/developers/auth-routes.ts',
  'src/api/v1/developers/shared/developer-auth.ts',
  'src/api/waitlist-routes.ts',
  'src/audio/music-transition-analytics.ts',
  'src/conversation/humanization/persistence.ts',
  'src/conversation/humanization/voice-pattern-learning.ts',
  'src/intelligence/semantic-intelligence/persistence.ts',
  'src/marketplace/billing/persistence.ts',
  'src/marketplace/persistence/firestore.ts',
  'src/marketplace/reviews/persistence.ts',
  'src/services/admin-activity.ts',
  'src/services/admin/daily-report.ts',
  'src/services/analytics/user-analytics.ts',
  'src/services/billing/subscription-metrics.ts',
  'src/services/data-layer/ttl-cleanup.ts',
  'src/services/games/game-analytics.ts',
  'src/services/gtm/gtm-storage.ts',
  'src/services/identity/firebase-auth.ts',
  'src/services/outreach/firestore-persistence.ts',
  'src/services/outreach/unified-delivery.ts',
  'src/services/pubsub/worker-main.ts',
  'src/services/self-healing/health-monitors.ts',
  'src/services/trust-systems/notification-delivery.ts',
  'src/utils/__tests__/firestore-ref-wrapping.test.ts',
]);

const ROOT_SPECIFIER = 'firebase-admin';
const DIRECT_INIT = /\binitializeApp\(/;
const SOURCE_GLOBS = ['*.ts', '*.tsx', '*.mts', '*.cts', '*.js', '*.mjs', '*.cjs', '*.jsx'];

// The scanner reports only string-literal specifiers, so a file that imports the root
// has the literal 'firebase-admin' in its text (unless it spells it with escape
// sequences, which nobody does). Files without it can't match, so they skip the scanner.
// About 430 of the ~11.4k tracked files contain it; scanning them all took ~9 s per test
// under --coverage and timed out in CI.
function importsRoot(text: string): boolean {
  return (
    text.includes(ROOT_SPECIFIER) &&
    ts
      .preProcessFile(text, true, true)
      .importedFiles.some(({ fileName }) => fileName === ROOT_SPECIFIER)
  );
}

/** Every tracked or new (not ignored) JS/TS file in the repo, repo-relative. */
function repoSourceFiles(): string[] {
  const out = execFileSync(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...SOURCE_GLOBS],
    { cwd: REPO_ROOT, maxBuffer: 1 << 28 }
  );
  return out.toString('utf8').split('\0').filter(Boolean);
}

function isExempt(file: string): boolean {
  return file === HELPER || file.startsWith('src/utils/__tests__/firebase-admin-app');
}

function tsFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === 'node_modules') return [];
    if (statSync(path).isDirectory()) return tsFiles(path);
    return path.endsWith('.ts') ? [path] : [];
  });
}

function offenders(): string[] {
  const directInit = tsFiles(join(REPO_ROOT, 'src'))
    .map((path) => ({ file: relative(REPO_ROOT, path), text: readFileSync(path, 'utf8') }))
    .filter(({ file, text }) => !isExempt(file) && DIRECT_INIT.test(text))
    .map(({ file }) => file);
  const rootImport = repoSourceFiles().filter(
    (file) => !isExempt(file) && importsRoot(readFileSync(join(REPO_ROOT, file), 'utf8'))
  );
  return [...new Set([...directInit, ...rootImport])].sort();
}

describe('firebase-admin is initialized in one place', () => {
  // Both checks below read the same scan, so it runs once.
  const found = offenders();

  it('the root import is found in every form the scanner reads, and not inside strings', () => {
    expect(importsRoot("import admin from 'firebase-admin';")).toBe(true);
    expect(importsRoot("const a = (await import('firebase-admin')).default;")).toBe(true);
    expect(importsRoot("let p: Promise<typeof import('firebase-admin')> | null = null;")).toBe(
      true
    );
    expect(importsRoot("const admin = require('firebase-admin');")).toBe(true);
    expect(importsRoot("export * from 'firebase-admin';")).toBe(true);
    expect(importsRoot("import { getApps } from 'firebase-admin/app';")).toBe(false);
    expect(importsRoot('const s = "await import(\'firebase-admin\')";')).toBe(false);
    expect(importsRoot("const s = `\nimport admin from 'firebase-admin';\n`;")).toBe(false);
  });

  it('no file outside the migration list imports the namespaced API or calls initializeApp', () => {
    const unexpected = found.filter((file) => !NOT_YET_MIGRATED.has(file));
    expect(unexpected, `use getAdminApp()/getAdminFirestore() from ${HELPER}`).toEqual([]);
  });

  it('the migration list only names files that still need migrating', () => {
    const stillOffending = new Set(found);
    const migrated = [...NOT_YET_MIGRATED].filter((file) => !stillOffending.has(file));
    expect(migrated, 'remove these from NOT_YET_MIGRATED').toEqual([]);
  });
});

// Pre-existing production files that still call `new Firestore(...)` directly.
// Remove a file from this list when you move it onto sharedFirestore() / getFirestoreDb();
// nothing new may add `new Firestore(...)` outside src/utils/shared-firestore.ts.
const NOT_YET_MIGRATED_NEW_FIRESTORE = new Set([
  'src/api/publisher-auth.ts',
  'src/api/v1/developers/auth-routes.ts',
  'src/api/v1/developers/shared/developer-auth.ts',
  'src/conversation/superhuman/analytics-persistence.ts',
  'src/intelligence/predictive/predictive-intelligence.ts',
  'src/intelligence/surfacing/proactive-surfacing-engine.ts',
  'src/memory/entity-store/correlation-engine.ts',
  'src/memory/entity-store/legacy-adapter.ts',
  'src/memory/entity-store/migration.ts',
  'src/memory/entity-store/person-phone.ts',
  'src/memory/entity-store/store.ts',
  'src/memory/knowledge-graph/storage/insight-store.ts',
  'src/memory/knowledge-graph/storage/thread-store.ts',
  'src/memory/storage/firestore-store.ts',
  'src/memory/unified-store/graph/firestore-links.ts',
  'src/personas/cognitive-persistence.ts',
  'src/services/analytics/outreach-analytics.ts',
  'src/services/analytics/tool-usage-analytics.ts',
  'src/services/books/reading-list-store.ts',
  'src/services/calendar/calendar-load-service.ts',
  'src/services/calendar/calendar-selection.ts',
  'src/services/calendar/conflict-resolver.ts',
  'src/services/calendar/local-calendar-store.ts',
  'src/services/calendar/polling/apple-polling.ts',
  'src/services/calendar/providers/apple-provider.ts',
  'src/services/calendar/providers/outlook-provider.ts',
  'src/services/calendar/webhooks/google-webhook.ts',
  'src/services/calendar/webhooks/outlook-webhook.ts',
  'src/services/contacts/contact-groups.ts',
  'src/services/contacts/gift-suggestions.ts',
  'src/services/contacts/gift-tracking-service.ts',
  'src/services/contacts/optimal-timing.ts',
  'src/services/contacts/person-removal.ts',
  'src/services/contacts/personalized-outreach.ts',
  'src/services/conversation-thread/thread-persistence.ts',
  'src/services/engagement/engagement-store.ts',
  'src/services/engagement/gamification-store.ts',
  'src/services/external-apis/food-delivery.ts',
  // AD-12 privacy-lane deferred: touches src/services/identity/, handled in a separate privacy-lane PR.
  'src/services/identity/apple-signin-oauth.ts',
  'src/services/identity/contacts/contacts-management.ts',
  'src/services/identity/ecobee-auth.ts',
  'src/services/identity/spotify-room-config-store.ts',
  'src/services/landing-intelligence/content-cache.ts',
  'src/services/message-validation/message-validation-service.ts',
  'src/services/outreach/scheduled-multi-outreach.ts',
  'src/services/webhooks/webhook-config-store.ts',
  'src/tasks/scheduled/calendar-briefing-job.ts',
  'src/tools/domains/research/quant-firestore.ts',
  'src/tools/semantic-router/persistence/firestore-persistence.ts',
  'src/utils/safe-firestore.ts',
]);

const MIGRATED_AD12_FILES = [
  'src/api/routes/practice-calendar.ts',
  'src/api/routes/practice-view.ts',
  'src/servers/api/routes/health.ts',
  'src/services/workflows/calendar-trigger-worker.ts',
  'src/services/calendar/meeting-pattern-learning.ts',
  'src/services/calendar/notification-preferences.ts',
  'src/services/superhuman/commitment-calendar-integration.ts',
  'src/memory/signals/background-indexer.ts',
] as const;

function isProductionSrcFile(relPath: string): boolean {
  const normalized = relPath.replace(/\\/g, '/');
  if (!normalized.endsWith('.ts') || normalized.endsWith('.d.ts')) return false;
  if (normalized.endsWith('.test.ts') || normalized.endsWith('.spec.ts')) return false;
  if (normalized.startsWith('src/tests/') || normalized.includes('/__tests__/')) return false;
  return true;
}

function hasNewFirestore(fileName: string, text: string): boolean {
  if (!text.includes('Firestore')) return false;
  const sf = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, false);
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (ts.isNewExpression(node)) {
      const expr = node.expression;
      if (ts.isIdentifier(expr) && expr.text === 'Firestore') {
        found = true;
        return;
      }
      if (ts.isPropertyAccessExpression(expr) && expr.name.text === 'Firestore') {
        found = true;
        return;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

function newFirestoreOffenders(): string[] {
  return tsFiles(join(REPO_ROOT, 'src'))
    .map((path) => ({
      file: relative(REPO_ROOT, path).replace(/\\/g, '/'),
      text: readFileSync(path, 'utf8'),
    }))
    .filter(
      ({ file, text }) =>
        isProductionSrcFile(file) && file !== SHARED_FIRESTORE_HELPER && hasNewFirestore(file, text)
    )
    .map(({ file }) => file)
    .sort();
}

describe('Firestore clients come from the shared singleton', () => {
  const found = newFirestoreOffenders();

  it('detects direct and namespaced new Firestore() calls and ignores comments and strings', () => {
    expect(hasNewFirestore('a.ts', 'const db = new Firestore();')).toBe(true);
    expect(hasNewFirestore('a.ts', 'const db = new firestore.Firestore({ databaseId });')).toBe(
      true
    );
    expect(hasNewFirestore('a.ts', '// const db = new Firestore();')).toBe(false);
    expect(hasNewFirestore('a.ts', 'const s = "new Firestore()";')).toBe(false);
    expect(hasNewFirestore('a.ts', 'const db = sharedFirestore();')).toBe(false);
  });

  it('no production file outside the migration list constructs new Firestore() directly', () => {
    const unexpected = found.filter((file) => !NOT_YET_MIGRATED_NEW_FIRESTORE.has(file));
    expect(
      unexpected,
      `use sharedFirestore() from ${SHARED_FIRESTORE_HELPER} or getFirestoreDb() from src/utils/firestore-utils.ts`
    ).toEqual([]);
  });

  it('the new Firestore() migration list only names files that still construct it', () => {
    const stillOffending = new Set(found);
    const migrated = [...NOT_YET_MIGRATED_NEW_FIRESTORE].filter(
      (file) => !stillOffending.has(file)
    );
    expect(migrated, 'remove these from NOT_YET_MIGRATED_NEW_FIRESTORE').toEqual([]);
  });

  it('none of the migrated AD-12 files construct new Firestore() directly', () => {
    const stillOffending = new Set(found);
    const leaked = MIGRATED_AD12_FILES.filter(
      (file) => stillOffending.has(file) || NOT_YET_MIGRATED_NEW_FIRESTORE.has(file)
    );
    expect(leaked).toEqual([]);
  });
});

interface FakeRes {
  res: ServerResponse;
  statusCode: number;
  body: string;
}

function makeFakeRes(): FakeRes {
  const state: FakeRes = {
    res: null as unknown as ServerResponse,
    statusCode: 0,
    body: '',
  };
  state.res = {
    writeHead(code: number) {
      state.statusCode = code;
      return this;
    },
    end(chunk?: string) {
      if (chunk) state.body += chunk;
    },
  } as unknown as ServerResponse;
  return state;
}

function createMockFirestoreModule() {
  const ctorCalls: unknown[] = [];

  function makeQueryNode(): Record<string, unknown> {
    const node: Record<string, unknown> = {
      collection: () => makeQueryNode(),
      doc: () => makeQueryNode(),
      where: () => makeQueryNode(),
      orderBy: () => makeQueryNode(),
      limit: () => makeQueryNode(),
      get: async () => ({ exists: false, docs: [], data: () => undefined }),
      set: async () => undefined,
      update: async () => undefined,
    };
    return node;
  }

  class MockFirestore {
    readonly settingsArg: unknown;
    constructor(settings?: unknown) {
      ctorCalls.push(settings);
      this.settingsArg = settings;
    }
    listCollections = async () => [];
    collection = () => makeQueryNode();
    collectionGroup = () => makeQueryNode();
  }

  class MockFieldValue {
    static serverTimestamp() {
      return { _methodName: 'FieldValue.serverTimestamp' };
    }
    static delete() {
      return { _methodName: 'FieldValue.delete' };
    }
    static arrayUnion(...items: unknown[]) {
      return { _methodName: 'FieldValue.arrayUnion', items };
    }
    static increment(n: number) {
      return { _methodName: 'FieldValue.increment', n };
    }
  }

  return {
    ctorCalls,
    moduleExports: { Firestore: MockFirestore, FieldValue: MockFieldValue },
  };
}

describe('migrated handlers and services reuse the shared Firestore singleton', () => {
  afterEach(() => {
    vi.doUnmock('@google-cloud/firestore');
    vi.resetModules();
  });

  it('reuses one Firestore client across repeated sharedFirestore() and getFirestoreDb() calls', async () => {
    vi.resetModules();
    vi.doUnmock('../firestore-utils.js');
    const { ctorCalls, moduleExports } = createMockFirestoreModule();
    vi.doMock('@google-cloud/firestore', () => moduleExports);

    const { sharedFirestore, resetSharedFirestore } = await import('../shared-firestore.js');
    const { getFirestoreDb } = await import('../firestore-utils.js');
    resetSharedFirestore();

    const first = sharedFirestore({ databaseId: '(default)' });
    const second = sharedFirestore({ databaseId: '(default)' });
    expect(first).toBe(second);
    expect(ctorCalls).toHaveLength(1);

    const dbA = getFirestoreDb();
    const dbB = getFirestoreDb();
    expect(dbA).not.toBeNull();
    expect(dbA).toBe(dbB);
    expect(ctorCalls).toHaveLength(2);
  });

  it('reuses a single Firestore client across repeated /health/ready and /health/firestore requests', async () => {
    vi.resetModules();
    const { ctorCalls, moduleExports } = createMockFirestoreModule();
    vi.doMock('@google-cloud/firestore', () => moduleExports);

    const { resetSharedFirestore } = await import('../shared-firestore.js');
    const { handleHealthRoutes } = await import('../../servers/api/routes/health.js');
    resetSharedFirestore();
    ctorCalls.length = 0;

    const runHealthCheck = async (pathname: string): Promise<FakeRes> => {
      const req = { url: pathname, method: 'GET', headers: {} } as unknown as IncomingMessage;
      const fake = makeFakeRes();
      const handled = await handleHealthRoutes(req, fake.res, pathname);
      expect(handled).toBe(true);
      return fake;
    };

    const fs1 = await runHealthCheck('/health/firestore');
    const fs2 = await runHealthCheck('/health/firestore');
    for (const fake of [fs1, fs2]) {
      expect(fake.statusCode).toBe(200);
      const body = JSON.parse(fake.body) as { firestore?: { connected?: boolean } };
      expect(body.firestore?.connected).toBe(true);
    }
    expect(ctorCalls).toHaveLength(1);

    const r1 = await runHealthCheck('/health/ready');
    const afterFirstReady = ctorCalls.length;
    const r2 = await runHealthCheck('/health/ready');
    const r3 = await runHealthCheck('/health/ready');
    for (const fake of [r1, r2, r3]) {
      const body = JSON.parse(fake.body) as { checks?: { firestore?: { status?: string } } };
      expect(body.checks?.firestore?.status).toBe('ok');
    }

    expect(ctorCalls).toHaveLength(afterFirstReady);
  });

  it('reuses a single Firestore client across repeated calendar preference, pattern, and practice calls', async () => {
    vi.resetModules();
    vi.doUnmock('../firestore-utils.js');
    const { ctorCalls, moduleExports } = createMockFirestoreModule();
    vi.doMock('@google-cloud/firestore', () => moduleExports);

    const { resetSharedFirestore } = await import('../shared-firestore.js');
    resetSharedFirestore();

    const { getNotificationPreferences } =
      await import('../../services/calendar/notification-preferences.js');
    const { getMeetingPatterns } =
      await import('../../services/calendar/meeting-pattern-learning.js');
    const { handlePracticeCalendarRoutes } = await import('../../api/routes/practice-calendar.js');

    await getNotificationPreferences('user-alpha');
    await getNotificationPreferences('user-beta');
    await getMeetingPatterns('user-alpha');
    await getMeetingPatterns('user-beta');

    const callPractices = async (uid: string): Promise<void> => {
      const parsedUrl = new URL('http://localhost/api/practices');
      const req = {
        url: '/api/practices',
        method: 'GET',
        headers: { 'x-firebase-uid': uid },
      } as unknown as IncomingMessage;
      const fake = makeFakeRes();
      const handled = await handlePracticeCalendarRoutes(
        req,
        fake.res,
        '/api/practices',
        parsedUrl
      );
      expect(handled).toBe(true);
      expect(fake.statusCode).toBe(200);
    };
    await callPractices('user-alpha');
    await callPractices('user-beta');

    expect(ctorCalls).toHaveLength(1);
  });
});
