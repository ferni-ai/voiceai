/**
 * WS7 parity E2E against the signed-in emulator stack (Firebase Auth + Firestore + UI server + Vite):
 * 1. Post-call AfterCallCard loads newly remembered facts from GET /api/memories/from-call,
 *    edits one inline ("Not quite" -> PATCH /api/memories/remembered/:id), forgets another
 *    ("Forget" -> DELETE /api/memories/remembered/:id), and both changes persist after reload
 *    in "What Ferni Knows" with 0 console/API errors.
 * 2. Your Day Hub renders real rows from GET /api/promises when PROMISES_PANEL=on and
 *    VITE_PROMISES_PANEL=true, with 0 console/API errors.
 */
import { expect, test, type Page } from '@playwright/test';
import {
  createUser,
  expectHome,
  newPanel,
  openSettingsMenu,
  rawKeysOnScreen,
  shownDialogs,
  signIn,
  watchProblems,
  type TestUser,
} from './support';

const FIRESTORE = `http://${process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080'}`;
const PROJECT = process.env.FIREBASE_PROJECT_ID ?? 'demo-ferni';

async function seedFact(
  user: TestUser,
  entityName: string,
  key: string,
  value: string,
  extractedAtIso: string
) {
  const fields = Object.fromEntries(
    Object.entries({
      entityName,
      key,
      value,
      factType: 'attribute',
      source: 'deep_extraction',
    }).map(([k, v]) => [k, { stringValue: v }])
  );
  const url = `${FIRESTORE}/v1/projects/${PROJECT}/databases/(default)/documents/bogle_users/${user.uid}/dynamic_facts`;
  const docId = `f_ws7_${Math.random().toString(36).slice(2, 10)}`;
  const res = await fetch(`${url}?documentId=${docId}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
    body: JSON.stringify({
      fields: {
        ...fields,
        confidence: { doubleValue: 0.9 },
        extractedAt: { stringValue: extractedAtIso },
      },
    }),
  });
  expect(res.ok, `seeding fact failed: ${res.status}`).toBe(true);
  return docId;
}

async function seedPromise(user: TestUser, text: string, dueAtIso: string) {
  const nowIso = new Date().toISOString();
  const docId = `p_ws7_${Math.random().toString(36).slice(2, 10)}`;
  const url = `${FIRESTORE}/v1/projects/${PROJECT}/databases/(default)/documents/bogle_users/${user.uid}/follow_through`;
  const res = await fetch(`${url}?documentId=${docId}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
    body: JSON.stringify({
      fields: {
        userId: { stringValue: user.uid },
        kind: { stringValue: 'promise' },
        text: { stringValue: text },
        dueAt: { stringValue: dueAtIso },
        zone: { stringValue: 'America/New_York' },
        status: { stringValue: 'open' },
        surfaced: { arrayValue: { values: [] } },
        source: {
          mapValue: {
            fields: {
              store: { stringValue: 'e2e' },
              ref: { stringValue: docId },
            },
          },
        },
        createdAt: { stringValue: nowIso },
        updatedAt: { stringValue: nowIso },
      },
    }),
  });
  expect(res.ok, `seeding promise failed: ${res.status}`).toBe(true);
  return docId;
}

async function openKnown(page: Page) {
  await openSettingsMenu(page);
  const before = await shownDialogs(page);
  await page.locator('.settings-menu [data-action="cognitive"]').click();
  const panel = await newPanel(page, before, 'cognitive');
  await expect(panel.locator('.ferni-known__title')).toHaveText('What Ferni Knows');
  await expect(panel.locator('.ferni-known__body')).toHaveAttribute('aria-busy', 'false');
  return panel;
}

let user: TestUser;
test.beforeEach(async ({ page }) => {
  user = await createUser();
  await signIn(page, user);
  await expectHome(page);
});

test('after-call card: edits ("Not quite") and forgets post-call facts against Firestore', async ({
  page,
}) => {
  const callStartedMs = Date.now() - 5_000;
  const extractedAtIso = new Date(callStartedMs + 1_000).toISOString();
  await seedFact(user, 'user', 'dog name', 'Biscuit', extractedAtIso);
  await seedFact(user, 'user', 'hometown', 'Asheville', extractedAtIso);

  const problems = watchProblems(page);

  // Trigger the real post-call card module with a call session that started before seeding
  await page.evaluate(async (startIso) => {
    const tracker = await import(/* @vite-ignore */ '/src/services/conversation-tracker.service.ts');
    const postCall = await import(/* @vite-ignore */ '/src/ui/after-call/post-call.ts');
    const original = tracker.conversationTracker.getCurrentSession.bind(
      tracker.conversationTracker
    );
    tracker.conversationTracker.getCurrentSession = () => ({
      ...(original() ?? {
        id: 'ws7-e2e-session',
        personaId: 'ferni',
        personaName: 'Ferni',
        insights: [],
        turns: [],
      }),
      startTime: startIso,
      personaName: 'Ferni',
      insights: [],
    });
    await postCall.showPostCallCard();
  }, new Date(callStartedMs).toISOString());

  const card = page.locator('.ferni-after-call-card');
  await expect(card).toBeVisible({ timeout: 10_000 });
  await expect(card.locator('.after-call-fact')).toHaveCount(2);

  // Edit "Dog name: Biscuit" -> "Mochi" via "Not quite"
  const dogRow = card.locator('.after-call-fact', { hasText: 'Dog name: Biscuit' });
  await expect(dogRow).toBeVisible();
  await dogRow.locator('.after-call-fact-edit').click();

  const editInput = card.locator('.after-call-edit-input');
  await expect(editInput).toHaveValue('Biscuit');
  await editInput.fill('Mochi');

  const patchDone = page.waitForResponse(
    (res) => res.request().method() === 'PATCH' && res.url().includes('/api/memories/remembered/')
  );
  await card.locator('.after-call-fact-save').click();
  expect((await patchDone).status()).toBe(200);
  await expect(card.locator('.after-call-fact', { hasText: 'Dog name: Mochi' })).toBeVisible();

  // Forget "Hometown: Asheville"
  const townRow = card.locator('.after-call-fact', { hasText: 'Hometown: Asheville' });
  await expect(townRow).toBeVisible();
  const deleteDone = page.waitForResponse(
    (res) => res.request().method() === 'DELETE' && res.url().includes('/api/memories/remembered/')
  );
  await townRow.locator('.after-call-fact-forget').click();
  expect((await deleteDone).status()).toBe(200);
  await expect(card.locator('.after-call-fact', { hasText: 'Asheville' })).toHaveCount(0);

  expect(await rawKeysOnScreen(page), 'raw i18n keys on screen').toEqual([]);

  // Reload and verify both changes persisted in Firestore via What Ferni Knows
  await page.reload();
  await expectHome(page);
  const panel = await openKnown(page);
  await expect(panel.locator('.ferni-known__row', { hasText: 'dog name: Mochi' })).toBeVisible();
  await expect(panel.locator('.ferni-known__row', { hasText: 'Asheville' })).toHaveCount(0);

  expect(problems.take()).toEqual([]);
});

test('your day hub: renders real Promises rows from GET /api/promises with 0 console/API errors', async ({
  page,
}) => {
  const dueIso = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString();
  await seedPromise(user, 'Check in about the Saturday 5K run', dueIso);

  const problems = watchProblems(page);

  await openSettingsMenu(page);
  const before = await shownDialogs(page);
  const promisesRes = page.waitForResponse(
    (res) => res.request().method() === 'GET' && new URL(res.url()).pathname === '/api/promises'
  );
  await page.locator('.settings-menu [data-action="hub"]').click();
  const hub = await newPanel(page, before, 'hub');

  expect((await promisesRes).status()).toBe(200);
  const promisesSection = hub.locator('.ferni-hub-promises');
  await expect(promisesSection).toBeVisible({ timeout: 10_000 });
  const row = promisesSection.locator('.ferni-hub-promise', {
    hasText: 'Check in about the Saturday 5K run',
  });
  await expect(row).toBeVisible();
  await expect(row.locator('.ferni-hub-promise-state')).toContainText('Coming up');
  expect(await rawKeysOnScreen(page), 'raw i18n keys on screen').toEqual([]);

  expect(problems.take()).toEqual([]);
});
