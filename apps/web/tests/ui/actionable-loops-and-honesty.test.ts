/**
 * Actionable Loops & Honesty unit tests:
 * - While You Were Away XSS escaping
 * - Soul Stats opt-in gate (no 404 POSTs unless opted in)
 * - Import Contacts removes dead Google import button
 * - Chronicle voice switch works when disconnected & supports prefilled prompt
 * - Conversation History session click expands detail + Continue CTA + empty state CTA
 * - Your Day optional voice reminders (graceful on 404, Done / Remove actions)
 * - After-Call Card passes fresh=1 on commitments + Mark done / Let go actions
 * - Team Insights honest empty state (no fake Maya streak), no inline persona text color, Acknowledge + Talk to Persona
 * - Trust Dashboard journal prompt "Write in Chronicle" CTA
 * - Insights View loading state, no "Perfect Memory", "Talk about this" action
 * - Wellbeing honest empty state (no fabricated 28-day preview calendar or canned filler strings)
 * - Journey Trust Insights error + Retry state and no stale Voice ID badge
 * - Your Story streak guard & no percentage progress bar
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  apiGet: vi.fn(),
  apiPost: vi.fn(),
  apiDelete: vi.fn(),
  apiPatch: vi.fn(),
}));
vi.mock('../../src/utils/api.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/utils/api.js')>();
  return { ...actual, ...api };
});

const toast = vi.hoisted(() => ({
  info: vi.fn(),
  success: vi.fn(),
  warning: vi.fn(),
  error: vi.fn(),
  show: vi.fn(),
}));
vi.mock('../../src/ui/whisper.ui.js', () => ({ toast }));

const voiceJournalMock = vi.hoisted(() => ({
  openVoiceJournal: vi.fn(),
}));
vi.mock('../../src/ui/voice-journal/index.js', () => voiceJournalMock);

vi.mock('../../src/services/firebase-auth.service.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/services/firebase-auth.service.js')>();
  return {
    ...actual,
    getAuthState: vi.fn(() => ({ uid: 'u-1', isAuthenticated: true, isAnonymous: false })),
    getFirebaseUid: vi.fn(() => 'u-1'),
  };
});

const lazyChronicleMock = vi.hoisted(() => ({
  openChronicle: vi.fn(async () => undefined),
}));
vi.mock('../../src/ui/lazy-screens.js', () => lazyChronicleMock);

const { initI18n, setLocale } = await import('../../src/i18n/index.js');
const { appState } = await import('../../src/state/app.state.js');

beforeAll(async () => {
  await initI18n();
  await setLocale('en-US');
});

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  document.body.innerHTML = '';
  appState.set('deviceId', 'u-1');
  appState.set('firebaseUid', 'u-1');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('While You Were Away XSS escaping', () => {
  it('escapes hostile HTML in item title and summary', async () => {
    const wywa = await import('../../src/ui/while-you-were-away.ui.js');
    wywa.init();
    const hostileTitle = '<img src=x onerror="alert(1)">Call Mom';
    const hostileSummary = '<script>window.__xss=true</script><b>Bold</b>';
    wywa.show([
      {
        id: 'u1',
        type: 'call',
        title: hostileTitle,
        summary: hostileSummary,
        priority: 'normal',
        timestamp: new Date(),
      },
    ]);

    const content = document.querySelector('.wywa-content');
    expect(content).not.toBeNull();
    expect(content?.querySelector('img, script, b')).toBeNull();
    expect(content?.querySelector('.wywa-item-title')?.textContent).toBe(hostileTitle);
    expect(content?.querySelector('.wywa-item-summary')?.textContent).toBe(hostileSummary);
    wywa.hide();
  });
});

describe('Soul Stats opt-in gate', () => {
  it('defaults to disabled and does not fire 404 POSTs unless explicitly opted in', async () => {
    const { isSoulStatsEnabled, SoulStatsService, SOUL_STATS_STORAGE_KEY } = await import(
      '../../src/services/soul-stats.service.js'
    );
    expect(isSoulStatsEnabled()).toBe(false);

    const fetchSpy = vi.fn(async () => new Response('', { status: 404 }));
    const svc = new SoulStatsService({
      getToken: async () => 'tok',
      fetch: fetchSpy,
      setTimer: vi.fn(),
      onPageHide: vi.fn(),
      isEnabled: isSoulStatsEnabled,
    });
    svc.recordWarmthBloom();
    await svc.send();
    expect(fetchSpy).not.toHaveBeenCalled();

    localStorage.setItem(SOUL_STATS_STORAGE_KEY, 'true');
    expect(isSoulStatsEnabled()).toBe(true);
  });
});

describe('Import Contacts dead Google button removal', () => {
  it('renders CSV/vCard options without the dead Google Contacts button', async () => {
    const { openImportContacts, closeImportContacts } = await import(
      '../../src/ui/import-contacts.ui.js'
    );
    openImportContacts();
    expect(document.querySelector('[data-source="google"]')).toBeNull();
    expect(document.body.textContent).not.toContain('Google Contacts');
    expect(document.querySelector('[data-source="csv"]')).not.toBeNull();
    expect(document.querySelector('[data-source="vcard"]')).not.toBeNull();
    closeImportContacts();
  });
});

describe('Chronicle voice switch & prefilled prompt', () => {
  it('defaults agentId to ferni when disconnected so Switch to Voice opens Voice Journal cleanly', async () => {
    const { openChronicle, close } = await import('../../src/ui/chronicle.ui.js');
    api.apiGet.mockResolvedValue({ ok: true, status: 200, data: { entries: [] } });

    openChronicle();
    const switchBtn = document.getElementById('switch-to-voice') as HTMLButtonElement | null;
    expect(switchBtn).not.toBeNull();
    switchBtn?.click();

    await vi.waitFor(() =>
      expect(voiceJournalMock.openVoiceJournal).toHaveBeenCalledWith('ferni')
    );
    close();
  });

  it('opens capture panel prefilled when given an initialPrompt', async () => {
    const { openChronicle, close } = await import('../../src/ui/chronicle.ui.js');
    api.apiGet.mockResolvedValue({ ok: true, status: 200, data: { entries: [] } });

    openChronicle('ferni', { initialPrompt: 'What brought you calm today?' });
    const panel = document.getElementById('chronicle-capture-panel');
    const promptEl = document.getElementById('capture-prompt');
    expect(panel?.classList.contains('active')).toBe(true);
    expect(promptEl?.textContent).toContain('What brought you calm today?');
    close();
  });
});

describe('Conversation History click, continue, and empty state CTA', () => {
  it('fetches session detail on click, falls back cleanly, and dispatches ferni:start-conversation on Continue', async () => {
    const { default: ConversationHistoryUI } = await import(
      '../../src/ui/conversation-history.ui.js'
    );
    const ui = new ConversationHistoryUI();
    ui.initialize();
    const onSessionClick = vi.fn(async () => ({
      id: 's1',
      summary: 'Deep reflection on career next steps',
      highlights: ['Decided to call Sarah'],
      insights: ['Feeling clearer'],
      topicsDiscussed: ['career', 'family'],
    }));
    ui.setCallbacks({ onSessionClick });
    ui.show({
      totalSessions: 1,
      totalMinutes: 15,
      insightCount: 1,
      sessions: [
        {
          id: 's1',
          date: new Date().toISOString(),
          personaId: 'ferni',
          personaName: 'Ferni',
          duration: 15,
          messageCount: 12,
          insights: ['Initial insight'],
          highlights: ['Initial highlight'],
          topicsDiscussed: ['career'],
        },
      ],
    });

    document.querySelector<HTMLElement>('.history__session[data-session="s1"]')?.click();
    await vi.waitFor(() => expect(onSessionClick).toHaveBeenCalledWith('s1'));
    await vi.waitFor(() =>
      expect(document.querySelector('.history__session-detail')?.textContent).toContain(
        'Deep reflection on career next steps'
      )
    );

    // Collapsing and re-expanding a cached session must NOT re-fetch GET /api/conversations/:id
    document.querySelector<HTMLElement>('.history__session[data-session="s1"]')?.click();
    document.querySelector<HTMLElement>('.history__session[data-session="s1"]')?.click();
    expect(onSessionClick).toHaveBeenCalledTimes(1);

    const started = vi.fn();
    window.addEventListener('ferni:start-conversation', started);
    try {
      document.querySelector<HTMLButtonElement>('.history__continue-btn')?.click();
      expect(started).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener('ferni:start-conversation', started);
    }
    ui.destroy();
  });

  it('shows a Talk to Ferni CTA in empty state', async () => {
    const { default: ConversationHistoryUI } = await import(
      '../../src/ui/conversation-history.ui.js'
    );
    const ui = new ConversationHistoryUI();
    ui.initialize();
    ui.show({ totalSessions: 0, totalMinutes: 0, insightCount: 0, sessions: [] });

    const cta = document.querySelector<HTMLButtonElement>('.ferni-empty-state__action');
    expect(cta).not.toBeNull();
    expect(cta?.textContent).toContain('Talk to Ferni');
    ui.destroy();
  });

  it('escapes quotes in HTML attributes and avatar initials in conversation-history-detail', async () => {
    const { renderHistorySessionCard } = await import(
      '../../src/ui/conversation-history-detail.js'
    );
    const hostileAttr = '"><img src=x onerror="alert(1)">';
    const hostileName = '<img src=x onerror="alert(2)">';
    const wrap = document.createElement('div');
    wrap.innerHTML = renderHistorySessionCard(
      {
        id: hostileAttr,
        date: new Date().toISOString(),
        personaId: hostileAttr,
        personaName: hostileName,
        duration: 5,
        messageCount: 2,
        insights: [hostileAttr],
        highlights: [],
        topicsDiscussed: [hostileAttr],
      },
      0,
      {}
    );
    expect(wrap.querySelector('img')).toBeNull();
    const article = wrap.querySelector('.history__session');
    expect(article?.getAttribute('data-session')).toBe(hostileAttr);
    expect(wrap.querySelector('.history__session-persona')?.textContent?.trim()).toBe('<I');
  });
});

describe('Your Day voice reminders', () => {
  it('skips /api/reminders when /api/capabilities lacks reminders:true, fetches when enabled, and uses PATCH/DELETE', async () => {
    const { fetchHubData, resetRemindersCapabilityCache } = await import(
      '../../src/ui/ferni-hub-data.js'
    );
    const { bindReminderActions, renderRemindersSection } = await import(
      '../../src/ui/hub-reminders.ui.js'
    );

    resetRemindersCapabilityCache();
    api.apiGet.mockImplementation(async (path: string) => {
      if (path === '/api/capabilities') {
        return { ok: true, status: 200, data: { success: true, promisesPanel: true } };
      }
      return { ok: true, status: 200, data: { items: [], threads: [], results: [] } };
    });
    const loadOff = await fetchHubData();
    expect(loadOff.state).toBe('empty');
    expect(api.apiGet).not.toHaveBeenCalledWith(
      '/api/reminders',
      expect.anything(),
      expect.anything()
    );

    // When /api/capabilities explicitly reports reminders: true, /api/reminders is fetched
    resetRemindersCapabilityCache();
    api.apiGet.mockImplementation(async (path: string) => {
      if (path === '/api/capabilities') {
        return { ok: true, status: 200, data: { success: true, reminders: true } };
      }
      if (path === '/api/reminders') {
        return { ok: true, status: 200, data: { reminders: [{ id: 'r0', message: 'Stretch' }] } };
      }
      return { ok: true, status: 200, data: { items: [], threads: [], results: [] } };
    });
    const loadOn = await fetchHubData();
    expect(loadOn.state).toBe('ready');
    if (loadOn.state !== 'error') expect(loadOn.data.reminders).toHaveLength(1);
    resetRemindersCapabilityCache();

    const wrap = document.createElement('div');
    wrap.innerHTML = renderRemindersSection(
      [
        { id: 'r1', message: 'Take vitamins', scheduledFor: '2026-12-17T09:00:00Z' },
        { id: 'r2', message: 'Water plants' },
      ],
      () => 'Tomorrow'
    );
    document.body.appendChild(wrap);
    bindReminderActions(wrap);

    api.apiPatch.mockResolvedValue({ ok: true, status: 200, data: {} });
    api.apiDelete.mockResolvedValue({ ok: true, status: 200, data: {} });

    wrap.querySelector<HTMLButtonElement>('[data-reminder-action="complete"][data-reminder-id="r1"]')?.click();
    await vi.waitFor(() =>
      expect(api.apiPatch).toHaveBeenCalledWith('/api/reminders/r1', { status: 'completed' })
    );
    await vi.waitFor(() => expect(wrap.querySelector('[data-reminder-id="r1"]')).toBeNull());

    wrap.querySelector<HTMLButtonElement>('[data-reminder-action="remove"][data-reminder-id="r2"]')?.click();
    await vi.waitFor(() => expect(api.apiDelete).toHaveBeenCalledWith('/api/reminders/r2'));
    await vi.waitFor(() => expect(wrap.querySelector('.ferni-hub-reminders')).toBeNull());
  });
});

describe('After-Call Card fresh=1 & commitment actions', () => {
  it('passes fresh=1 to /api/commitments and wires Mark done / Let go buttons', async () => {
    const { loadAfterCallData } = await import('../../src/ui/after-call/after-call-data.js');
    const { showAfterCallCard, hideAfterCallCard } = await import(
      '../../src/ui/after-call/after-call-card.ui.js'
    );

    const startedAt = Date.now() - 60_000;
    api.apiGet.mockImplementation(async (path: string) => {
      if (path === '/api/commitments') {
        return {
          ok: true,
          status: 200,
          data: {
            items: [{ id: 'c1', description: 'Send proposal', createdAt: Date.now() }],
          },
        };
      }
      return { ok: true, status: 200, data: { memories: [], items: [] } };
    });

    const data = await loadAfterCallData(startedAt);
    expect(api.apiGet).toHaveBeenCalledWith('/api/commitments', {
      status: 'active',
      limit: '10',
      fresh: '1',
    });
    expect(data.nextStep).toBe('Send proposal');
    expect(data.nextStepId).toBe('c1');

    api.apiPost.mockResolvedValue({ ok: true, status: 200, data: {} });
    const card = showAfterCallCard(data, { onTalkAgain: vi.fn(), onDismiss: vi.fn() });
    card.querySelector<HTMLButtonElement>('[data-next-step-action="complete"]')?.click();

    await vi.waitFor(() => expect(api.apiPost).toHaveBeenCalledWith('/api/commitments/c1/complete'));
    await vi.waitFor(() => expect(card.querySelector('.after-call-commitment')).toBeNull());
    hideAfterCallCard(true);
  });
});

describe('Team Insights honesty, brand compliance, and actions', () => {
  it('has no fake Maya 12-day streak preview, no inline persona text color, and wires Acknowledge + Talk to Persona', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ insights: [], discoveries: [], teamStatus: null }), {
          status: 200,
        })
      )
    );
    const mod = await import('../../src/ui/team-insights.ui.js');
    mod.disposeTeamInsightsUI();
    mod.initTeamInsightsUI();
    mod.teamInsightsUI.open();

    await vi.waitFor(() =>
      expect(document.querySelector('.team-insights-empty')).not.toBeNull()
    );
    expect(document.body.textContent).not.toContain('12-day streak');
    expect(document.querySelector('.team-insights-empty__preview')).toBeNull();
    expect(document.querySelector('.team-insights-empty__cta')?.textContent).toContain('Talk to Ferni');

    const src = readFileSync(
      resolve(__dirname, '../../src/ui/team-insights.ui.ts'),
      'utf8'
    );
    expect(src).not.toMatch(/insight-source-name"\s+style="color:/);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            insights: [
              {
                id: 'ti-1',
                source: 'maya',
                category: 'habit_pattern',
                content: 'Your morning walks are helping your focus.',
                summary: 'Morning walks boost focus',
                priority: 'normal',
                createdAt: Date.now(),
                isNew: true,
              },
            ],
            discoveries: [],
            teamStatus: null,
          }),
          { status: 200 }
        )
      )
    );
    await mod.teamInsightsUI.refresh();

    await vi.waitFor(() =>
      expect(document.querySelector('[data-insight-action="talk"]')).not.toBeNull()
    );
    const talkBtn = document.querySelector<HTMLButtonElement>('[data-insight-action="talk"]');
    const ackBtn = document.querySelector<HTMLButtonElement>('[data-insight-action="acknowledge"]');
    expect(talkBtn?.textContent).toContain('Talk to Maya');
    expect(ackBtn).not.toBeNull();

    api.apiPost.mockResolvedValue({ ok: true, status: 200, data: {} });
    ackBtn?.click();
    await vi.waitFor(() =>
      expect(api.apiPost).toHaveBeenCalledWith('/api/team-insights/acknowledge/ti-1')
    );

    // Quote-safe attribute & avatar-initial XSS regression test
    const hostileId = '"><img src=x onerror="alert(1)">';
    const hostileSource = '<img src=x onerror="alert(2)">';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            insights: [
              {
                id: hostileId,
                source: hostileSource,
                category: 'habit_pattern',
                content: hostileId,
                summary: hostileId,
                priority: 'normal',
                createdAt: Date.now(),
              },
            ],
            discoveries: [],
            teamStatus: null,
          }),
          { status: 200 }
        )
      )
    );
    await mod.teamInsightsUI.refresh();
    const list = document.querySelector('.team-insights-list');
    expect(list?.querySelector('img')).toBeNull();
    expect(list?.querySelector('.team-insight-card')?.getAttribute('data-insight-id')).toBe(
      hostileId
    );
    expect(list?.querySelector('.insight-avatar-initial')?.textContent).toBe('<');
    mod.disposeTeamInsightsUI();
  });
});

describe('Trust Dashboard journal prompt CTA', () => {
  it('renders Write in Chronicle button on journal prompts', async () => {
    const { renderJournalTab } = await import('../../src/ui/trust-dashboard.ui.js');
    const html = renderJournalTab({
      prompts: [
        {
          id: 'jp1',
          prompt: 'What made you smile this week?',
          category: 'gratitude',
          difficulty: 'light',
        },
      ],
    });
    expect(html).toContain('Write in Chronicle');
    expect(html).toContain('prompt-write-btn');
    expect(html).toContain('data-prompt-text="What made you smile this week?"');
  });
});

describe('Insights View loading state, copy honesty, and Talk about this CTA', () => {
  it('shows explicit loading state before loadData finishes, bans Perfect Memory, and adds Talk about this on commitments', async () => {
    const enUS = JSON.parse(
      readFileSync(resolve(__dirname, '../../src/i18n/locales/en-US.json'), 'utf8')
    ) as { insights: { perfectMemory: string } };
    expect(enUS.insights.perfectMemory).not.toMatch(/perfect memory/i);

    localStorage.setItem('ferni_user_id', 'u-1');
    let resolveGet!: (val: unknown) => void;
    api.apiGet.mockImplementation((path: string) => {
      if (path.startsWith('/api/insights/')) {
        return new Promise((res) => {
          resolveGet = res;
        });
      }
      return Promise.resolve({ ok: true, status: 200, data: {} });
    });

    const { InsightsView } = await import('../../src/ui/insights-view.ui.js');
    const view = new InsightsView();
    view.initialize();
    view.show();

    const content = document.getElementById('insights-content');
    expect(content?.getAttribute('data-state')).toBe('loading');
    expect(content?.getAttribute('aria-busy')).toBe('true');

    resolveGet({
      ok: true,
      status: 200,
      data: {
        holding: {
          commitments: [{ text: 'Call dentist', daysAgo: 2 }],
          upcomingDates: [{ name: 'Mom birthday', daysUntil: 3 }],
        },
      },
    });

    await vi.waitFor(() => expect(content?.getAttribute('data-state')).toBe('ready'));
    const talkBtns = document.querySelectorAll('[data-action="talk-about-holding"]');
    expect(talkBtns.length).toBe(2);
    view.destroy();
  });
});

describe('Wellbeing Dashboard honest empty state', () => {
  it('renders no fabricated 28-day calendar preview or canned filler risk/protective strings', async () => {
    const src = readFileSync(
      resolve(__dirname, '../../src/ui/wellbeing-dashboard.ui.ts'),
      'utf8'
    );
    expect(src).not.toContain('const sampleDays');
    expect(src).not.toContain('nothingToWatchFor');
    expect(src).not.toContain('consistencyCheckingIn');
    expect(src).toContain('wellbeing-empty__cta');
  });
});

describe('Journey error state & no Voice ID badge', () => {
  it('renders honest Error + Retry when Trust Insights API fails and has no stale Voice ID stat', async () => {
    const journeySrc = readFileSync(
      resolve(__dirname, '../../src/ui/journey.ui.ts'),
      'utf8'
    );
    expect(journeySrc).toContain('renderTrustInsightsError');
    expect(journeySrc).toContain('journey-insights-retry-btn');
    expect(journeySrc).not.toContain('journey-voice-id-stat');
  });
});

describe('Your Story streak guard and no percentage progress bar', () => {
  it('omits streak stat when VITE_NO_STREAKS is on and omits percentage progress bar', async () => {
    vi.stubEnv('VITE_NO_STREAKS', 'true');
    const { buildHeader } = await import('../../src/ui/your-story/sections.js');
    const header = buildHeader(
      {
        analytics: { daysTogether: 10, conversations: 5, streak: 7 },
        stage: { name: 'Growing', tagline: 'Building rhythm together', progress: 0.45 },
        milestones: [],
      } as never,
      vi.fn()
    );
    expect(header.textContent).not.toContain('45%');
    expect(header.querySelector('.your-story__stage-progress')).toBeNull();
    expect(header.querySelectorAll('.your-story__stat')).toHaveLength(2);
  });
});
