/**
 * Signed-in closed-loop E2E against the real local stack (Firebase Auth + Firestore emulators + API + Vite):
 * 1. GET /api/capabilities advertises promisesPanel, memoryView, reminders, milestones.
 * 2. Unauthenticated requests to /api/milestones and /api/reminders return 401.
 * 3. Milestones closed loop: sync + monotonic PUT merge + GET + prototype/invalid ID rejection (400).
 * 4. Reminders closed loop: in_app create + GET + PATCH completed + third-party relay rejection (400).
 * 5. Home quick-doors: #engagementTriggerBtn -> Your Day (ferni-hub) and #insightsTriggerBtn -> What Ferni Knows (ferni-known).
 */
import { expect, test } from '@playwright/test';
import {
  createUser,
  expectHome,
  expectNoStuckLoader,
  idTokenFor,
  isGone,
  newPanel,
  rawKeysOnScreen,
  shownDialogs,
  signIn,
  watchProblems,
} from './support';

const API_BASE = process.env.E2E_API_URL ?? process.env.E2E_BASE_URL ?? 'http://localhost:3004';

interface MilestoneRecord {
  id: string;
  unlockedAt: string;
  celebrated: boolean;
  progress?: number;
  metadata?: Record<string, string | number | boolean>;
  updatedAt: string;
}

interface ReminderRecord {
  id: string;
  message: string;
  scheduledFor: string;
  timezone: string;
  deliveryMethod: string;
  deliveryAddress: string;
  status: string;
}

async function apiCall(
  path: string,
  opts: { method?: string; token?: string; body?: unknown } = {}
): Promise<Response> {
  const headers: Record<string, string> = {};
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  return fetch(`${API_BASE}${path}`, {
    method: opts.method ?? 'GET',
    headers: Object.keys(headers).length ? headers : undefined,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
}

test('capabilities: GET /api/capabilities advertises closed-loop feature flags', async () => {
  const res = await apiCall('/api/capabilities');
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({
    success: true,
    promisesPanel: true,
    memoryView: true,
    reminders: true,
    milestones: true,
  });
});

test('auth boundary: unauthenticated /api/milestones and /api/reminders return 401', async () => {
  const futureIso = new Date(Date.now() + 3_600_000).toISOString();
  const cases: Array<[string, string, unknown?]> = [
    ['GET', '/api/milestones'],
    ['POST', '/api/milestones/sync', { milestones: [] }],
    ['PUT', '/api/milestones/first_call', { celebrated: true }],
    ['GET', '/api/reminders'],
    ['POST', '/api/reminders', { message: 'Stretch', scheduledFor: futureIso }],
  ];
  for (const [method, path, body] of cases) {
    const res = await apiCall(path, { method, body });
    expect(res.status, `${method} ${path}`).toBe(401);
  }
});

test('milestones closed loop: sync, monotonic upsert merge, list, and invalid ID rejection', async () => {
  const token = await idTokenFor(await createUser());
  const earlierIso = '2026-01-10T12:00:00.000Z';
  const laterIso = '2026-06-15T12:00:00.000Z';

  const syncRes = await apiCall('/api/milestones/sync', {
    method: 'POST',
    token,
    body: {
      milestones: [
        {
          id: 'first_call',
          unlockedAt: earlierIso,
          celebrated: true,
          progress: 3,
          metadata: { source: 'e2e' },
        },
      ],
    },
  });
  expect(syncRes.status).toBe(200);
  expect(await syncRes.json()).toMatchObject({ success: true, synced: 1, count: 1 });

  // Regressing fields on existing milestone must preserve monotonic merge semantics
  const mergeRes = await apiCall('/api/milestones/first_call', {
    method: 'PUT',
    token,
    body: { unlockedAt: laterIso, celebrated: false, progress: 1, metadata: { channel: 'web' } },
  });
  expect(mergeRes.status).toBe(200);

  const createRes = await apiCall('/api/milestones/week_one', {
    method: 'PUT',
    token,
    body: { unlockedAt: laterIso, celebrated: true, progress: 7 },
  });
  expect(createRes.status).toBe(201);

  const listRes = await apiCall('/api/milestones', { token });
  expect(listRes.status).toBe(200);
  const listed = (await listRes.json()) as {
    success: boolean;
    count: number;
    milestones: MilestoneRecord[];
  };
  expect(listed.success).toBe(true);
  expect(listed.count).toBe(2);
  expect(listed.milestones.find((m) => m.id === 'first_call')).toMatchObject({
    id: 'first_call',
    unlockedAt: earlierIso,
    celebrated: true,
    progress: 3,
    metadata: { source: 'e2e', channel: 'web' },
  });

  expect(
    (
      await apiCall('/api/milestones/__proto__', {
        method: 'PUT',
        token,
        body: { celebrated: true },
      })
    ).status
  ).toBe(400);
  expect(
    (
      await apiCall('/api/milestones/sync', {
        method: 'POST',
        token,
        body: { milestones: [{ id: '__proto__' }] },
      })
    ).status
  ).toBe(400);
});

test('reminders closed loop: create in_app, list, complete, and reject relay fields', async () => {
  const token = await idTokenFor(await createUser());
  const scheduledFor = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();

  const createRes = await apiCall('/api/reminders', {
    method: 'POST',
    token,
    body: {
      message: 'Take a five-minute walk outside',
      scheduledFor,
      timezone: 'America/New_York',
      deliveryMethod: 'in_app',
    },
  });
  expect(createRes.status).toBe(201);
  const created = (await createRes.json()) as { success: boolean; reminder: ReminderRecord };
  expect(created.success).toBe(true);
  expect(created.reminder).toMatchObject({
    message: 'Take a five-minute walk outside',
    deliveryMethod: 'in_app',
    deliveryAddress: '',
    status: 'pending',
  });
  const id = created.reminder.id;

  const listRes = await apiCall('/api/reminders', { token });
  expect(listRes.status).toBe(200);
  const listed = (await listRes.json()) as { success: boolean; reminders: ReminderRecord[] };
  expect(listed.success).toBe(true);
  expect(listed.reminders.some((r) => r.id === id)).toBe(true);

  const patchRes = await apiCall(`/api/reminders/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    token,
    body: { status: 'completed' },
  });
  expect(patchRes.status).toBe(200);
  expect(((await patchRes.json()) as { reminder: ReminderRecord }).reminder.status).toBe(
    'completed'
  );

  const completed = (await (
    await apiCall('/api/reminders?status=completed', { token })
  ).json()) as {
    reminders: ReminderRecord[];
  };
  expect(completed.reminders.some((r) => r.id === id && r.status === 'completed')).toBe(true);

  const relayPayloads: Array<Record<string, unknown>> = [
    { message: 'Relay email', scheduledFor, deliveryMethod: 'email' },
    { message: 'Relay sms', scheduledFor, deliveryMethod: 'sms' },
    { message: 'Relay addr email', scheduledFor, deliveryAddress: 'thirdparty@example.com' },
    { message: 'Relay addr phone', scheduledFor, deliveryAddress: '+15551234567' },
  ];
  for (const body of relayPayloads) {
    expect((await apiCall('/api/reminders', { method: 'POST', token, body })).status).toBe(400);
  }
  expect(
    (
      await apiCall(`/api/reminders/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        token,
        body: { deliveryAddress: '+15551234567' },
      })
    ).status
  ).toBe(400);
});

test('home quick doors: Your Day (ferni-hub) and What Ferni Knows (ferni-known) open and close cleanly', async ({
  page,
}) => {
  const user = await createUser();
  const token = await idTokenFor(user);
  const reminderMsg = 'Check in on evening stretch';
  const seed = await apiCall('/api/reminders', {
    method: 'POST',
    token,
    body: {
      message: reminderMsg,
      scheduledFor: new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString(),
      timezone: 'America/New_York',
      deliveryMethod: 'in_app',
    },
  });
  expect(seed.status).toBe(201);

  await signIn(page, user);
  await expectHome(page);
  const problems = watchProblems(page);

  const beforeHub = await shownDialogs(page);
  await page.locator('#engagementTriggerBtn').click();
  const hub = await newPanel(page, beforeHub, 'Your Day');
  const hubId = (await hub.getAttribute('data-e2e-dialog')) as string;
  await expect(hub).toHaveClass(/ferni-hub-panel/);
  await expectNoStuckLoader(hub, 'Your Day');
  await expect(hub.locator('.ferni-hub-reminder-card', { hasText: reminderMsg })).toBeVisible({
    timeout: 10_000,
  });
  expect(await rawKeysOnScreen(page), 'raw i18n keys in Your Day').toEqual([]);
  await page.keyboard.press('Escape');
  await expect
    .poll(() => isGone(page, hubId), {
      message: 'Your Day did not close on Escape',
      timeout: 5_000,
    })
    .toBe(true);
  expect(problems.take(), 'Your Day raised problems').toEqual([]);

  const beforeKnown = await shownDialogs(page);
  await page.locator('#insightsTriggerBtn').click();
  const known = await newPanel(page, beforeKnown, 'What Ferni Knows');
  const knownId = (await known.getAttribute('data-e2e-dialog')) as string;
  await expect(known).toHaveClass(/ferni-known/);
  await expect(known.locator('.ferni-known__title')).toHaveText('What Ferni knows');
  await expect(known.locator('.ferni-known__body')).toHaveAttribute('aria-busy', 'false');
  expect(await rawKeysOnScreen(page), 'raw i18n keys in What Ferni Knows').toEqual([]);
  await page.keyboard.press('Escape');
  await expect
    .poll(() => isGone(page, knownId), {
      message: 'What Ferni Knows did not close on Escape',
      timeout: 5_000,
    })
    .toBe(true);
  expect(problems.take(), 'What Ferni Knows raised problems').toEqual([]);
});
