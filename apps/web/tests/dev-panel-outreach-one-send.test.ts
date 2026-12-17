/**
 * Each Dev Panel outreach button sends at most once per click, and each reaction button
 * fires one reaction. The panel has a Test SMS and a Test Email in two sections: the
 * Outreach Testing sequence buttons send through outreachService, and the Outreach
 * section's buttons (.dev-expression-btn--outreach) POST to /api/outreach/*. The sequence
 * binding also matched the Outreach section's buttons, so each click there sent twice, a
 * real SMS or email both times. Every button also carries the panel-wide
 * .dev-expression-btn listener, which acts only on data-expression, so listener counts
 * say nothing: these rows count what a click actually sends.
 * The send service, fetch and the reaction handlers are mocked: nothing leaves the test.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** Names of the outreachService methods called, in order: each one is a real send. */
const serviceSends = vi.hoisted((): string[] => []);
const sendTestMessage = vi.hoisted(() =>
  vi.fn((_channel: string, _message: string, _subject?: string) => {
    serviceSends.push('sendTestMessage');
    return Promise.resolve({ success: true });
  })
);
vi.mock('../src/services/outreach.service.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/services/outreach.service.js')>();
  const stubbed = Object.fromEntries(
    Object.keys(real.outreachService).map((name) => [
      name,
      vi.fn(() => {
        serviceSends.push(name);
        return Promise.resolve({ success: true });
      }),
    ])
  );
  return { ...real, outreachService: { ...stubbed, sendTestMessage } };
});

const triggerReaction = vi.hoisted(() => vi.fn((_reaction: string) => undefined));
const triggerExpression = vi.hoisted(() => vi.fn((_expression: string) => undefined));
vi.mock('../src/ui/dev-panel/handlers/emotion-effects.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/ui/dev-panel/handlers/emotion-effects.js')>()),
  triggerReaction,
}));
vi.mock('../src/ui/dev-panel/handlers/expression-controls.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/ui/dev-panel/handlers/expression-controls.js')>()),
  triggerExpression,
}));

import { hidePanel, showPanel } from '../src/ui/dev-panel.ui.js';

const fetchMock = vi.fn((_url: string, _init?: RequestInit) =>
  Promise.resolve(new Response(JSON.stringify({ success: true }), { status: 200 }))
);

/** The POSTs that send a test message: the Outreach section's path. */
const testSendPosts = (): Array<[string, RequestInit | undefined]> =>
  fetchMock.mock.calls.filter(([url]) => String(url).includes('/api/outreach/test/send'));

/** Lets each click's async handler run to its end. */
const settle = (): Promise<void> => new Promise((done) => setTimeout(done, 10));

/**
 * Clicks once after the panel's own startup work, with every recorder reset, and returns
 * the real sends the click made.
 */
async function sendsPerClick(button: HTMLElement): Promise<number> {
  await settle();
  fetchMock.mockClear();
  sendTestMessage.mockClear();
  triggerReaction.mockClear();
  triggerExpression.mockClear();
  serviceSends.length = 0;
  button.click();
  await settle();
  const writes = fetchMock.mock.calls.filter(
    ([, init]) => (init?.method ?? 'GET').toUpperCase() !== 'GET'
  );
  return writes.length + serviceSends.length;
}

let panel: HTMLElement;

beforeEach(() => {
  sendTestMessage.mockClear();
  triggerReaction.mockClear();
  triggerExpression.mockClear();
  serviceSends.length = 0;
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    callback(0);
    return 0;
  });
  showPanel();
  panel = document.querySelector('.dev-panel') as HTMLElement;
});

afterEach(() => {
  hidePanel();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

const sequenceButton = (action: string): HTMLElement =>
  panel.querySelector(
    `[data-outreach="${action}"]:not(.dev-expression-btn--outreach)`
  ) as HTMLElement;
const outreachButton = (action: string): HTMLElement =>
  panel.querySelector(`.dev-expression-btn--outreach[data-outreach="${action}"]`) as HTMLElement;

describe('Dev Panel test sends: one send per click', () => {
  it('the panel has a Test SMS and a Test Email in each of the two sections', () => {
    for (const action of ['test-sms', 'test-email']) {
      const buttons = [...panel.querySelectorAll(`[data-outreach="${action}"]`)];
      expect(buttons, action).toHaveLength(2);
      expect(sequenceButton(action), action).not.toBeNull();
      expect(outreachButton(action), action).not.toBeNull();
    }
  });

  for (const [action, channel] of [
    ['test-sms', 'sms'],
    ['test-email', 'email'],
  ] as const) {
    it(`sequence ${action}: one send through outreachService, no POST`, async () => {
      sequenceButton(action).click();
      await settle();
      expect(sendTestMessage).toHaveBeenCalledTimes(1);
      expect(sendTestMessage.mock.calls[0]?.[0]).toBe(channel);
      expect(testSendPosts()).toHaveLength(0);
    });

    it(`Outreach section ${action}: one POST, no second send through outreachService`, async () => {
      outreachButton(action).click();
      await settle();
      const posts = testSendPosts();
      expect(posts).toHaveLength(1);
      const body = posts[0]?.[1]?.body;
      expect(typeof body, 'the POST body is a JSON string').toBe('string');
      expect((JSON.parse(body as string) as { channel?: unknown }).channel).toBe(channel);
      expect(sendTestMessage).not.toHaveBeenCalled();
    });
  }
});

/**
 * Real sends per click for every [data-outreach] button, keyed "<section> <action>".
 * Sends are outreachService calls plus non-GET requests; the checks and views only read.
 */
const EXPECTED_SENDS: Readonly<Record<string, number>> = {
  'sequence welcome-day0': 1,
  'sequence welcome-day3': 1,
  'sequence welcome-week': 1,
  'sequence milestone': 1,
  'sequence streak-5': 1,
  'sequence streak-14': 1,
  'sequence test-email': 1,
  'sequence test-sms': 1,
  'outreach check-config': 0,
  'outreach test-sms': 1,
  'outreach test-email': 1,
  'outreach test-call': 1,
  'outreach trigger-commitment': 1,
  'outreach trigger-emotional': 1,
  'outreach trigger-celebration': 1,
  'outreach trigger-thinking': 1,
  'outreach view-pending': 0,
  'outreach view-history': 0,
  'outreach view-context': 0,
  'outreach view-timing': 0,
};

const outreachKey = (button: HTMLElement): string =>
  `${button.classList.contains('dev-expression-btn--outreach') ? 'outreach' : 'sequence'} ${
    button.dataset.outreach ?? ''
  }`;

describe('Dev Panel outreach buttons: real sends per click', () => {
  it('every outreach button in the panel is in the expected-sends table, once', () => {
    const keys = [...panel.querySelectorAll<HTMLElement>('[data-outreach]')].map(outreachKey);
    expect([...keys].sort()).toEqual(Object.keys(EXPECTED_SENDS).sort());
  });

  for (const [key, expected] of Object.entries(EXPECTED_SENDS)) {
    it(`button "${key}": ${expected} real send(s) per click`, async () => {
      const [section = '', action = ''] = key.split(' ');
      const button = section === 'outreach' ? outreachButton(action) : sequenceButton(action);
      expect(button, key).not.toBeNull();
      expect(await sendsPerClick(button)).toBe(expected);
    });
  }
});

/** Every [data-reaction] button: 5 in the avatar section, 4 in the emotion section. */
const REACTIONS = [
  'happy',
  'curious',
  'empathy',
  'laugh',
  'surprise',
  'nod',
  'shake',
  'bounce',
  'celebrate',
] as const;

describe('Dev Panel reaction buttons: one reaction per click', () => {
  it('every reaction button in the panel is in the table, once', () => {
    const values = [...panel.querySelectorAll<HTMLElement>('[data-reaction]')].map(
      (button) => button.dataset.reaction ?? ''
    );
    expect([...values].sort()).toEqual([...REACTIONS].sort());
  });

  for (const reaction of REACTIONS) {
    it(`reaction "${reaction}": one triggerReaction per click, no expression`, async () => {
      const button = panel.querySelector<HTMLElement>(`[data-reaction="${reaction}"]`);
      expect(button, reaction).not.toBeNull();
      expect(await sendsPerClick(button as HTMLElement)).toBe(0);
      expect(triggerReaction).toHaveBeenCalledTimes(1);
      expect(triggerReaction).toHaveBeenCalledWith(reaction);
      expect(triggerExpression).not.toHaveBeenCalled();
    });
  }
});
