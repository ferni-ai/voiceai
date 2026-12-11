import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { zonedWallTimeToUtc } from '../../../utils/time-zone.js';
import { evaluateCommsGovernor } from '../comms-governor.js';
import type {
  CommsGovernorRequest,
  CommsGovernorState,
  CommsLedgerEntry,
} from '../comms-governor-types.js';

const NY = 'America/New_York';
const LA = 'America/Los_Angeles';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const nyAt = (day: number, hour: number, minute = 0, month = 10): Date =>
  zonedWallTimeToUtc({ year: 2026, month, day, hour, minute }, NY);
const NOON = nyAt(14, 12, 0);

const req = (over: Partial<CommsGovernorRequest> = {}): CommsGovernorRequest => ({
  channel: 'sms',
  priority: 'proactive',
  kind: 'check-in',
  topicHash: 'topic_a',
  itemHash: 'item_a',
  ...over,
});

const state = (over: Partial<CommsGovernorState> = {}): CommsGovernorState => ({
  now: NOON,
  timeZone: NY,
  prefs: {},
  entries: [],
  ...over,
});

const touch = (over: Partial<CommsLedgerEntry> & { sentAt: string }): CommsLedgerEntry => ({
  id: `e_${over.sentAt}`,
  channel: 'sms',
  outcome: 'delivered',
  proactive: true,
  ...over,
});

const isoOffset = (msDelta: number): string => new Date(NOON.getTime() + msDelta).toISOString();

describe('comms-governor purity', () => {
  const dir = join(dirname(fileURLToPath(import.meta.url)), '..');
  const govSrc = readFileSync(join(dir, 'comms-governor.ts'), 'utf8');
  const winSrc = readFileSync(join(dir, 'comms-governor-windows.ts'), 'utf8');

  it('imports only pure siblings and time-zone utilities', () => {
    const importsOf = (s: string) =>
      [...s.matchAll(/^\s*import\s+[\s\S]*?from\s+['"]([^'"]+)['"]/gm)].map((m) => m[1]).sort();
    expect(importsOf(govSrc)).toEqual([
      './comms-governor-types.js',
      './comms-governor-windows.js',
      './focus.js',
    ]);
    expect(importsOf(winSrc)).toEqual(['../../utils/time-zone.js', './comms-governor-types.js']);
  });

  it('uses no process, wall clock, randomness, or globals', () => {
    for (const raw of [govSrc, winSrc]) {
      const code = raw.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      for (const bad of [
        /\bprocess\b/,
        /\bglobalThis\b/,
        /\bDate\.now\s*\(/,
        /\bnew\s+Date\s*\(\s*\)/,
        /\bMath\.random\s*\(/,
      ]) {
        expect(code).not.toMatch(bad);
      }
    }
  });
});

describe('CommsGovernor: global frequency caps and spacing', () => {
  it('enforces default 2/day cap across mixed external channels', () => {
    const e1 = touch({
      id: '1',
      channel: 'sms',
      sentAt: isoOffset(-10 * HOUR),
      outcome: 'replied',
    });
    const e2 = touch({
      id: '2',
      channel: 'push',
      sentAt: isoOffset(-5 * HOUR),
      outcome: 'replied',
    });
    expect(
      evaluateCommsGovernor(
        req({ channel: 'email', topicHash: 'fresh' }),
        state({ entries: [e1, e2] })
      )
    ).toEqual({
      action: 'hold',
      reason: 'daily-cap',
      channel: 'email',
      holdUntil: new Date(Date.parse(e1.sentAt) + DAY),
    });
  });

  it('enforces default 6/wk cap across rolling 7 days', () => {
    const entries = Array.from({ length: 6 }, (_, idx) => {
      const i = idx + 1;
      return touch({
        id: `w${i}`,
        channel: i % 2 === 0 ? 'push' : 'sms',
        sentAt: isoOffset(-(i + 0.5) * DAY),
        outcome: 'replied',
      });
    });
    const oldest = Math.min(...entries.map((e) => Date.parse(e.sentAt)));
    expect(evaluateCommsGovernor(req({ topicHash: 'new_t' }), state({ entries }))).toEqual({
      action: 'hold',
      reason: 'weekly-cap',
      channel: 'sms',
      holdUntil: new Date(oldest + 7 * DAY),
    });
  });

  it('enforces 4h min spacing and supports tier/pref overrides and failed exemptions', () => {
    const recent = touch({ sentAt: isoOffset(-2 * HOUR), outcome: 'replied' });
    expect(evaluateCommsGovernor(req({ topicHash: 'o' }), state({ entries: [recent] }))).toEqual({
      action: 'hold',
      reason: 'min-spacing',
      channel: 'sms',
      holdUntil: new Date(Date.parse(recent.sentAt) + 4 * HOUR),
    });

    const one = touch({ sentAt: isoOffset(-5 * HOUR), outcome: 'replied' });
    expect(
      evaluateCommsGovernor(
        req({ topicHash: 't2' }),
        state({ entries: [one], prefs: { tier: 'free' } })
      ).reason
    ).toBe('daily-cap');
    expect(
      evaluateCommsGovernor(
        req({ topicHash: 't2' }),
        state({ entries: [one], prefs: { tier: 'free', maxPerDay: 2 } })
      ).action
    ).toBe('allow');
    expect(evaluateCommsGovernor(req(), state({ prefs: { proactiveFrequency: 'off' } }))).toEqual({
      action: 'drop',
      reason: 'proactive-off',
      channel: 'sms',
    });

    const ignored = [
      touch({ id: 'f1', sentAt: isoOffset(-HOUR), outcome: 'failed' }),
      touch({ id: 'r1', sentAt: isoOffset(-30 * 60_000), proactive: false }),
    ];
    expect(
      evaluateCommsGovernor(req({ topicHash: 't3' }), state({ entries: ignored })).action
    ).toBe('allow');
  });
});

describe('CommsGovernor: topic exponential backoff (1d -> 3d -> 7d -> suppress) and step-down', () => {
  const interacted = new Date(NOON.getTime() - 10 * 60_000);
  const topicReq = req({ topicHash: 'topic_a', itemHash: undefined });

  it('backs off 1d, 3d, 7d, then suppresses on 4th unanswered touch', () => {
    const e1 = touch({ id: '1', topicHash: 'topic_a', sentAt: isoOffset(-20 * HOUR) });
    expect(
      evaluateCommsGovernor(topicReq, state({ entries: [e1], lastUserInteractionAt: interacted }))
    ).toEqual({
      action: 'hold',
      reason: 'topic-cooldown',
      channel: 'sms',
      holdUntil: new Date(Date.parse(e1.sentAt) + 1 * DAY),
    });
    expect(
      evaluateCommsGovernor(
        topicReq,
        state({
          now: new Date(Date.parse(e1.sentAt) + 1 * DAY),
          entries: [e1],
          lastUserInteractionAt: interacted,
        })
      ).action
    ).toBe('allow');

    const t2 = NOON.getTime() - 2 * DAY;
    const two = [
      touch({ id: '1', topicHash: 'topic_a', sentAt: new Date(t2 - 3 * DAY).toISOString() }),
      touch({ id: '2', topicHash: 'topic_a', sentAt: new Date(t2).toISOString() }),
    ];
    expect(
      evaluateCommsGovernor(topicReq, state({ entries: two, lastUserInteractionAt: interacted }))
    ).toEqual({
      action: 'hold',
      reason: 'topic-cooldown',
      channel: 'sms',
      holdUntil: new Date(t2 + 3 * DAY),
    });

    const three = [...two, touch({ id: '3', topicHash: 'topic_a', sentAt: isoOffset(-5 * DAY) })];
    const last3 = Math.max(...three.map((e) => Date.parse(e.sentAt)));
    expect(
      evaluateCommsGovernor(topicReq, state({ entries: three, lastUserInteractionAt: interacted }))
    ).toEqual({
      action: 'hold',
      reason: 'topic-cooldown',
      channel: 'sms',
      holdUntil: new Date(last3 + 7 * DAY),
    });

    const four = [...three, touch({ id: '4', topicHash: 'topic_a', sentAt: isoOffset(-10 * DAY) })];
    expect(
      evaluateCommsGovernor(topicReq, state({ entries: four, lastUserInteractionAt: interacted }))
    ).toEqual({ action: 'drop', reason: 'topic-suppressed', channel: 'sms' });
  });

  it('suppresses dismissed topics, resets on reply, and steps down after 2 unanswered externals', () => {
    const dismissed = touch({
      topicHash: 'topic_a',
      outcome: 'dismissed',
      sentAt: isoOffset(-5 * DAY),
    });
    expect(
      evaluateCommsGovernor(
        topicReq,
        state({ entries: [dismissed], lastUserInteractionAt: interacted })
      )
    ).toEqual({ action: 'drop', reason: 'topic-suppressed', channel: 'sms' });

    const replied = touch({
      topicHash: 'topic_a',
      outcome: 'replied',
      sentAt: isoOffset(-5 * HOUR),
      respondedAt: isoOffset(-4.5 * HOUR),
    });
    expect(
      evaluateCommsGovernor(
        topicReq,
        state({ entries: [dismissed, replied], lastUserInteractionAt: interacted })
      ).action
    ).toBe('allow');

    const unanswered = [
      touch({ id: 'u1', topicHash: 'x', sentAt: isoOffset(-3 * DAY) }),
      touch({ id: 'u2', topicHash: 'y', channel: 'push', sentAt: isoOffset(-2 * DAY) }),
    ];
    expect(
      evaluateCommsGovernor(req({ topicHash: 'z', itemHash: 'z' }), state({ entries: unanswered }))
    ).toEqual({ action: 'step_down', reason: 'non-response-backoff', channel: 'in_app' });
    expect(
      evaluateCommsGovernor(
        req({ topicHash: 'z', itemHash: 'z' }),
        state({ entries: unanswered, lastUserInteractionAt: new Date(NOON.getTime() - DAY) })
      ).action
    ).toBe('allow');
  });
});

describe('CommsGovernor: strict IANA quiet hours, DST, snooze, and Focus hold', () => {
  it('enforces IANA quiet hours (quiet in NY, open in LA) and exact DST fall-back math', () => {
    const ny22 = nyAt(14, 22, 0);
    expect(evaluateCommsGovernor(req(), state({ now: ny22, timeZone: NY }))).toEqual({
      action: 'hold',
      reason: 'quiet-hours',
      channel: 'sms',
      holdUntil: nyAt(15, 8, 0),
    });
    expect(evaluateCommsGovernor(req(), state({ now: ny22, timeZone: LA })).action).toBe('allow');

    const eve = zonedWallTimeToUtc({ year: 2026, month: 10, day: 31, hour: 22, minute: 0 }, NY);
    const expected = zonedWallTimeToUtc({ year: 2026, month: 11, day: 1, hour: 8, minute: 0 }, NY);
    expect(evaluateCommsGovernor(req(), state({ now: eve, timeZone: NY }))).toEqual({
      action: 'hold',
      reason: 'quiet-hours',
      channel: 'sms',
      holdUntil: expected,
    });
    expect(expected.getTime() - eve.getTime()).toBe(11 * HOUR);
  });

  it('fails safe when timezone is missing or invalid and supports coast fallback', () => {
    expect(evaluateCommsGovernor(req(), state({ timeZone: undefined }))).toEqual({
      action: 'hold',
      reason: 'no-timezone',
      channel: 'sms',
    });
    expect(evaluateCommsGovernor(req(), state({ timeZone: 'Not/A_Zone' })).reason).toBe(
      'no-timezone'
    );
    expect(
      evaluateCommsGovernor(
        req(),
        state({ now: nyAt(14, 22, 0), timeZone: undefined, prefs: { allowCoastFallback: true } })
      ).reason
    ).toBe('quiet-hours');
  });

  it('enforces Focus hold, snooze, overlapping quiet windows, and priority exemptions', () => {
    const cap = nyAt(14, 17, 0);
    const focus = {
      held: true,
      kind: 'work' as const,
      remindersThrough: true,
      since: nyAt(14, 9, 0).toISOString(),
      capUntil: cap.toISOString(),
      byDevice: { dev1: true },
      updatedAt: nyAt(14, 9, 0).toISOString(),
    };
    expect(evaluateCommsGovernor(req(), state({ focus }))).toEqual({
      action: 'hold',
      reason: 'focus-hold',
      channel: 'sms',
      holdUntil: cap,
    });
    expect(evaluateCommsGovernor(req({ channel: 'in_app' }), state({ focus })).action).toBe(
      'allow'
    );
    expect(evaluateCommsGovernor(req({ priority: 'responsive' }), state({ focus })).action).toBe(
      'allow'
    );
    expect(evaluateCommsGovernor(req({ priority: 'urgent' }), state({ focus })).action).toBe(
      'allow'
    );
    expect(
      evaluateCommsGovernor(req({ priority: 'user_requested' }), state({ focus })).action
    ).toBe('allow');
    expect(
      evaluateCommsGovernor(
        req({ priority: 'user_requested' }),
        state({ focus: { ...focus, remindersThrough: false } })
      ).reason
    ).toBe('focus-hold');

    const snooze = nyAt(14, 18, 0);
    expect(evaluateCommsGovernor(req(), state({ prefs: { snoozeUntil: snooze } }))).toEqual({
      action: 'hold',
      reason: 'snoozed',
      channel: 'sms',
      holdUntil: snooze,
    });

    const d = evaluateCommsGovernor(
      req(),
      state({
        now: nyAt(14, 22, 30),
        prefs: {
          quietWindows: [
            { startHour: 21, startMinute: 0, endHour: 8, endMinute: 0 },
            { startHour: 22, startMinute: 0, endHour: 9, endMinute: 30 },
          ],
        },
      })
    );
    expect(d.holdUntil).toEqual(nyAt(15, 9, 30));
  });
});
