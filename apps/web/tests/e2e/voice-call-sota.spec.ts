/**
 * Deterministic SOTA Voice-Call E2E Spec (Desktop + Mobile)
 *
 * Exercises the real browser app with ALL SOTA voice flags enabled together:
 *   VITE_CALL_ROOM, VITE_SPEAKER_CUES, VITE_CAPTIONS_V2/BREATH/HEARD,
 *   VITE_CALL_WRAP_UP, VITE_WEB_AUDIO_START_WATCH, VITE_AGENT_DROP_PROMPT,
 *   VITE_CALM_IDLE, and all avatar-motion switches.
 *
 * Flow covered on both desktop (1440x900) and mobile (390x844):
 *   1. Connect -> agent joins -> audio track subscribed & playing
 *   2. Speaking / listening / thinking cue transitions + mic ring + polite SR
 *   3. Tap-to-Interrupt publishes `{ type: 'user_interrupt' }` and hides button
 *   4. LiveCaptions v2 toggle in Call Room `.controls`, Breath word spans +
 *      Heard check mark + no-overlap geometry, plus Report Reply flow
 *   5. Clean wrap-up (`conversation_end`) -> AfterCallCard rendered & dismissed
 *   6. Zero console errors & zero page errors throughout
 */

import { expect, test, type Page } from '@playwright/test';
import { MOCK_LIVEKIT_SCRIPT } from './helpers/mock-livekit-room.js';

interface ViewportCase {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly mobile: boolean;
}

const VIEWPORTS: readonly ViewportCase[] = [
  { name: 'desktop 1440x900', width: 1440, height: 900, mobile: false },
  { name: 'mobile 390x844', width: 390, height: 844, mobile: true },
];

interface Box {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

interface MockRoomHandle {
  setAgentState(state: string, opts?: { canInterrupt?: boolean }): void;
  setUserSpeaking(speaking: boolean, level?: number): void;
  emitTranscriptStream(speaker: 'user' | 'agent', chunks: string[], isFinal?: boolean): Promise<void>;
  sendAgentData(payload: Record<string, unknown>): void;
  getPublishedData(): unknown[];
  disconnect(): Promise<void>;
}

const intersects = (a: Box, b: Box): boolean =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

async function setupRoutes(page: Page, reportedPayloads: unknown[]): Promise<void> {
  // Inject mock LiveKit via addInitScript so the spec works both before WS5
  // (UMD script tag) and after WS5 deletes public/voice-engine.js (dynamic
  // import('livekit-client') reuses window.LiveKit when already defined).
  await page.addInitScript(MOCK_LIVEKIT_SCRIPT);
  // Pre-WS5 index.html still requests /voice-engine.js; stub it empty so the
  // real UMD bundle does not overwrite window.LiveKit (no-op once WS5 removes it).
  await page.route('**/voice-engine.js', (route) =>
    route.fulfill({ status: 200, contentType: 'application/javascript', body: '' })
  );

  await page.route(/\/token(\?|$)/, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        token: 'mock-livekit-jwt',
        url: 'wss://mock.livekit.local',
        room: 'sota-voice-room-1',
        username: 'user-e2e',
        agent_dispatched: true,
      }),
    })
  );

  // Stub proxied backend endpoints so isolated Vite runs have zero 502s
  await page.route('**/subscription/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ tier: 'free', active: false, paywallEnabled: false }),
    })
  );
  await page.route('**/spotify/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '{"connected":false}' })
  );
  await page.route('**/wearables/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '{"connected":false}' })
  );
  await page.route('**/usage/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' })
  );

  // Register catch-all /api/** first because Playwright evaluates routes in LIFO order
  await page.route('**/api/**', (route) => {
    const url = route.request().url();
    if (url.includes('/api/persona') || url.includes('/api/agents')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{"agents":[]}' });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
  });

  await page.route('**/api/reports*', async (route) => {
    const body = route.request().postDataJSON();
    reportedPayloads.push(body);
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ok: true, id: 'rep-e2e-1' }),
    });
  });

  await page.route('**/api/cognitive/memories*', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        memories: [
          { content: 'Training for a Saturday trail run', learnedAt: new Date().toISOString() },
        ],
      }),
    })
  );

  await page.route('**/api/commitments*', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        items: [{ description: 'Pack trail shoes Friday night', createdAt: Date.now() }],
      }),
    })
  );
}

async function seedAllSotaFlags(page: Page): Promise<void> {
  await page.addInitScript(() => {
    // Enable all SOTA voice flags explicitly in browser storage too
    localStorage.setItem('ferni:flag:call-room', 'true');
    localStorage.setItem('ferni:speaker-cues', 'true');
    localStorage.setItem('ferni:flag:captions-v2', 'true');
    localStorage.setItem('ferni:flag:captions-breath', 'true');
    localStorage.setItem('ferni:flag:captions-heard', 'true');
    localStorage.setItem('ferni:flag:call-wrap-up', 'true');
    localStorage.setItem('ferni:flag:audio-start-watch', 'true');
    localStorage.setItem('ferni:flag:agent-drop-prompt', 'true');
    localStorage.setItem('ferni:calm-idle', 'true');
    localStorage.setItem('ferni:flag:after-call-card', 'true');
    localStorage.setItem('ferni:flag:report-reply', 'true');
    localStorage.setItem('ferni:flag:try-first', 'true');
    // Skip first-run onboarding/auth gates so Connect is directly usable
    localStorage.setItem('ferni_onboarding_complete', 'true');
    localStorage.setItem('ferni:onboarding:complete', 'true');
    localStorage.setItem('ferni_user_id', 'user-e2e-sota');
    localStorage.setItem('ferni_device_id', 'device-e2e-sota');
    localStorage.setItem('voiceai_deviceId', 'device-e2e-sota');
    // Avatar motion switches
    for (const key of [
      'ferni:natural-blink',
      'ferni:lid-blend',
      'ferni:gaze',
      'ferni:listen-nods',
      'ferni:spring-body',
      'ferni:weighted-easing',
      'ferni:speech-beats',
      'ferni:thinking-glance',
      'ferni:turn-gestures',
      'ferni:face-engine',
      'ferni:expression-arbiter',
      'ferni:reply-tone',
      'ferni:sound-director',
    ]) {
      localStorage.setItem(key, 'true');
    }
  });
}

for (const vp of VIEWPORTS) {
  test(`full SOTA voice call lifecycle on ${vp.name}`, async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      isMobile: vp.mobile,
      hasTouch: vp.mobile,
      serviceWorkers: 'block',
      permissions: ['microphone'],
    });
    const page = await context.newPage();

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const reportedPayloads: unknown[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await setupRoutes(page, reportedPayloads);
    await seedAllSotaFlags(page);

    await page.goto('/?e2e=1');
    await expect(page.locator('#connectBtn')).toBeVisible({ timeout: 10_000 });

    // 1. Connect -> audio track subscribed & playing
    await page.locator('#connectBtn').click();

    await expect(page.locator('body')).toHaveClass(/call-room/, { timeout: 10_000 });
    await expect(page.locator('#disconnectBtn')).toBeVisible();
    await expect(page.locator('audio[data-mock-livekit-track="TR_ferni_voice"]')).toHaveCount(1);
    await expect(page.locator('.call-room-state')).toBeVisible();

    // Captions toggle must live inside .controls (visible in Call Room mode, not hidden in .engagement-triggers)
    const captionsToggle = page.locator('.controls .ferni-captions-toggle');
    await expect(captionsToggle).toBeVisible();
    await expect(captionsToggle).toHaveAttribute('aria-pressed', 'false');

    // 2. Speaking cue + Tap-to-Interrupt + polite SR announcement
    await page.evaluate(() => {
      const room = (window as unknown as { __mockLiveKitRoom: MockRoomHandle }).__mockLiveKitRoom;
      room.setAgentState('speaking', { canInterrupt: true });
    });

    await expect(page.locator('#coach')).toHaveClass(/cue-ferni-speaking/);
    const interruptBtn = page.locator('.speaker-cues__interrupt');
    await expect(interruptBtn).toBeVisible();
    // Polite SR region announces Ferni speaking after 700ms settle
    const srRegion = page.locator('#coach .speaker-cues__part.sr-only');
    await expect(srRegion).not.toHaveText('', { timeout: 2_000 });

    // 3. Tap-to-Interrupt sends { type: 'user_interrupt' } and hides button
    await interruptBtn.click();
    await expect(interruptBtn).toBeHidden();
    const published = await page.evaluate(() =>
      (window as unknown as { __mockLiveKitRoom: MockRoomHandle }).__mockLiveKitRoom.getPublishedData()
    );
    expect(published).toContainEqual(expect.objectContaining({ type: 'user_interrupt' }));

    // Listening cue + mic ring level
    await page.evaluate(() => {
      const room = (window as unknown as { __mockLiveKitRoom: MockRoomHandle }).__mockLiveKitRoom;
      room.setAgentState('listening', { canInterrupt: true });
      room.setUserSpeaking(true, 0.7);
    });
    await expect(page.locator('#coach')).toHaveClass(/cue-user-speaking/);
    const micLevel = await page.evaluate(() =>
      document.getElementById('coach')?.style.getPropertyValue('--cue-mic-level')
    );
    expect(Number(micLevel)).toBeGreaterThan(0);

    // Thinking cue
    await page.evaluate(() => {
      const room = (window as unknown as { __mockLiveKitRoom: MockRoomHandle }).__mockLiveKitRoom;
      room.setUserSpeaking(false, 0);
      room.setAgentState('thinking', { canInterrupt: true });
    });
    await expect(page.locator('#coach')).toHaveClass(/cue-thinking/);

    // 4. LiveCaptions v2 (Breath + Heard) + Report Reply
    await captionsToggle.click();
    await expect(captionsToggle).toHaveAttribute('aria-pressed', 'true');

    await page.evaluate(async () => {
      const room = (window as unknown as { __mockLiveKitRoom: MockRoomHandle }).__mockLiveKitRoom;
      await room.emitTranscriptStream('user', ['I want to run the ridge trail Saturday'], false);
      await room.emitTranscriptStream('user', ['I want to run the ridge trail Saturday morning.'], true);
      room.setAgentState('speaking', { canInterrupt: true });
      await room.emitTranscriptStream(
        'agent',
        ['That sounds ', 'like a great ', 'Saturday morning plan.'],
        true
      );
    });

    await expect(page.locator('.ferni-captions.ferni-captions--visible')).toBeVisible();
    await expect(page.locator('.ferni-caption-line[data-speaker="agent"] .ferni-caption-word')).not.toHaveCount(0);
    await expect(page.locator('.ferni-caption-line[data-speaker="agent"]')).toContainText(
      'Saturday morning plan.'
    );
    // Heard check appears on settled caller line once agent replies
    await expect(page.locator('.ferni-caption-check')).toHaveCount(1);

    // Captions geometry stays clear of avatar and above controls on both desktop & mobile
    const geom = await page.evaluate(() => {
      const box = (sel: string): Box | null => {
        const r = document.querySelector(sel)?.getBoundingClientRect();
        return r && r.height > 0 ? { top: r.top, bottom: r.bottom, left: r.left, right: r.right } : null;
      };
      return {
        captions: box('.ferni-captions'),
        avatar: box('.avatar-container'),
        controls: box('.controls-row'),
      };
    });
    expect(geom.captions).not.toBeNull();
    expect(geom.avatar).not.toBeNull();
    expect(intersects(geom.captions as Box, geom.avatar as Box)).toBe(false);
    if (geom.controls) {
      expect(geom.captions!.bottom).toBeLessThanOrEqual(geom.controls.top);
    }

    // Report reply button appears once Ferni has spoken a final reply
    const reportBtn = page.locator('#reportReplyBtn');
    await expect(reportBtn).toBeVisible();
    await reportBtn.click();
    const reportDialog = page.locator('dialog.ferni-report-sheet');
    await expect(reportDialog).toBeVisible();
    await expect(reportDialog).toContainText('Saturday morning plan.');
    // Choose a reason and submit
    const firstReason = reportDialog.locator('input[name="reason"]').first();
    await firstReason.check();
    await reportDialog.locator('button[type="submit"]').click();
    await expect.poll(() => reportedPayloads.length).toBe(1);
    await expect(reportDialog).toBeHidden({ timeout: 5_000 });

    // 5. Clean wrap-up (planned goodbye ceremony) -> AfterCallCard
    await page.evaluate(() => {
      const room = (window as unknown as { __mockLiveKitRoom: MockRoomHandle }).__mockLiveKitRoom;
      room.sendAgentData({
        type: 'conversation_end',
        reason: 'goodbye_complete',
        exitType: 'warm',
        disconnectDelay: 100,
      });
    });

    await expect(page.locator('body')).not.toHaveClass(/call-room/, { timeout: 6_000 });
    const afterCallCard = page.locator('.ferni-after-call-card.visible');
    await expect(afterCallCard).toBeVisible({ timeout: 5_000 });
    await expect(afterCallCard).toContainText('Training for a Saturday trail run');
    await expect(afterCallCard).toContainText('Pack trail shoes Friday night');

    // Dismiss AfterCallCard cleanly
    await afterCallCard.locator('button[aria-label]').first().click();
    await expect(page.locator('.ferni-after-call-card.visible')).toHaveCount(0);

    // 6. Zero console errors & zero page errors
    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);

    await context.close();
  });
}
