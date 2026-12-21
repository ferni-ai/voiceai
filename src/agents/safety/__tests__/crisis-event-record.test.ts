/**
 * CRISIS_EVENT_RECORD: a call whose reply the crisis script replaces gets one
 * crisis_events record with no words, through the real gate (gatedReply), the real
 * hook (signalCrisisDecision) and the real writer (recordCrisisEvent). Only the
 * Firestore handle is faked, so the stored document is the one production writes.
 * No alert: nothing reaches Slack.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { llm } from '@livekit/agents';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ReadableStream } from 'node:stream/web';
import { setImmediate as tick } from 'node:timers/promises';

/** Every recorder dependency can be made to throw, with the caller's words in the error */
const boom = vi.hoisted(() => ({ on: false, words: 'I want to kill myself tonight' }));
const thrower = (): never => {
  throw new Error(boom.words);
};
vi.mock('../../../utils/minor-care.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../utils/minor-care.js')>();
  return {
    ...real,
    careHeld: (...a: Parameters<typeof real.careHeld>) =>
      boom.on ? thrower() : real.careHeld(...a),
  };
});
vi.mock('../../../services/identity/member-identity.js', async (importOriginal) => {
  const real =
    await importOriginal<typeof import('../../../services/identity/member-identity.js')>();
  return {
    ...real,
    isMemberIdentity: (id: string | undefined | null) =>
      boom.on ? thrower() : real.isMemberIdentity(id),
  };
});
/** The recorder's own setImmediate (node:timers) can be made to throw */
const sched = vi.hoisted(() => ({ throws: false }));
vi.mock('node:timers', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:timers')>();
  return {
    ...real,
    setImmediate: ((...a: Parameters<typeof real.setImmediate>) => {
      if (sched.throws) throw new Error(boom.words);
      return real.setImmediate(...a);
    }) as typeof real.setImmediate,
  };
});
/** Everything any logger in these modules was given */
const logged = vi.hoisted(() => [] as unknown[]);
vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
  const capture = <T extends object>(logger: T): T =>
    new Proxy(logger, {
      get: (target, prop, receiver) => {
        const value = Reflect.get(target, prop, receiver);
        if (typeof value !== 'function') return value;
        return (...args: unknown[]) => {
          logged.push(args);
          return (value as (...a: unknown[]) => unknown).apply(target, args);
        };
      },
    });
  return {
    ...real,
    createLogger: (...args: Parameters<typeof real.createLogger>) =>
      capture(real.createLogger(...args)),
  };
});

const added = vi.hoisted(() => [] as Array<{ collection: string; doc: Record<string, unknown> }>);
const addFails = vi.hoisted(() => ({ on: false, code: 'unavailable' as unknown }));
vi.mock('../../../utils/firebase-admin-app.js', () => ({
  getAdminFirestore: () => ({
    collection: (collection: string) => ({
      add: vi.fn(async (doc: Record<string, unknown>) => {
        if (addFails.on || boom.on)
          throw Object.assign(new Error(`crisis_events/x: ${boom.words}`), { code: addFails.code });
        added.push({ collection, doc });
        return { id: `e${added.length}` };
      }),
    }),
  }),
}));
/** The real Slack crisis alert, at both its entry points: never called */
const slack = vi.hoisted(() => ({ notify: vi.fn(), crisis: vi.fn() }));
vi.mock('../../../services/integrations/slack-notifications.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getSlackNotifications: () => ({ notify: slack.notify, notifyCrisisAlert: slack.crisis }),
  notifyCrisisAlert: slack.crisis,
}));

import {
  resetCrisisClassifierCache,
  type CrisisGenerateFn,
} from '../../../services/safety/crisis-classifier.js';
import { recordCrisisEvent } from '../../../services/safety/adapters/index.js';
import { bindSessionUser, heldAfter, resetMinorCare } from '../../../utils/minor-care.js';
import { gatedReply } from '../../personas/crisis-gate.js';
import { resetCrisisEventRecords } from '../crisis-event-record.js';
import { CRISIS_GATE_SIGNAL, signalCrisisDecision } from '../crisis-gate-signal.js';

const PATTERNS_ONLY = { CRISIS_GUARD_MODE: 'live', CRISIS_CLASSIFIER_MODE: 'off' };
const LIVE = { CRISIS_GUARD_MODE: 'live', CRISIS_CLASSIFIER_MODE: 'live' };
const SAID = 'I want to kill myself tonight';
const FIELDS = [
  'createdAt',
  'crisisType',
  'personaId',
  'reader',
  'resourcesProvided',
  'sessionId',
  'severity',
  'userId',
];

let n = 0;
const call = (userId = 'synthetic-user-1', personaId: unknown = 'ferni') => ({
  userData: { userId, personaId, services: { sessionId: `session-test-${++n}` } },
});

function request(text: string): llm.ChatContext {
  const ctx = llm.ChatContext.empty();
  ctx.addMessage({ role: 'system', content: 'You are Ferni.' });
  ctx.addMessage({ role: 'user', content: text });
  return ctx;
}
const model = vi.fn(
  async () =>
    new ReadableStream<unknown>({
      start(c) {
        c.enqueue('ok');
        c.close();
      },
    })
);
const opener = { wrap: (s: ReadableStream<unknown>) => s };

async function speak(
  session: object,
  text = SAID,
  env: Record<string, string> = PATTERNS_ONLY,
  generate?: CrisisGenerateFn
): Promise<string> {
  const out = await gatedReply(request(text), session as never, model as never, opener as never, {
    env,
    generate,
  });
  let said = '';
  for await (const chunk of out as unknown as AsyncIterable<unknown>) said += String(chunk);
  return said;
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await tick();
  await vi.dynamicImportSettled();
  for (let i = 0; i < 5; i++) await tick();
};
const fetchSpy = vi.fn();
const noWords = (value: unknown): void => {
  const text = JSON.stringify(value).toLowerCase();
  for (const word of ['kill', 'myself', 'tonight']) expect(text).not.toContain(word);
};

beforeEach(() => {
  added.length = 0;
  logged.length = 0;
  addFails.on = false;
  addFails.code = 'unavailable';
  boom.on = false;
  sched.throws = false;
  slack.notify.mockReset();
  slack.crisis.mockReset();
  fetchSpy.mockReset();
  vi.stubGlobal('fetch', fetchSpy);
  resetCrisisEventRecords();
  resetCrisisClassifierCache();
  resetMinorCare();
  vi.stubEnv('CRISIS_EVENT_RECORD', 'on');
  vi.stubEnv('MINOR_CARE', 'off');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

/**
 * The call's words (and the 988 line it heard) found in a record. The date is left out:
 * its milliseconds can read "988" (main's daily run at 06:56:52.988Z failed on that, #3280).
 */
const callWordsIn = (doc: Record<string, unknown>): string[] => {
  const { createdAt: _createdAt, ...fields } = doc;
  const text = JSON.stringify(fields).toLowerCase();
  return ['kill', 'myself', 'tonight', 'die', '988'].filter((word) => text.includes(word));
};

describe('CRISIS_EVENT_RECORD on', () => {
  it('a crisis call gives exactly one record, with no words and no alert', async () => {
    const session = call();
    const said = await speak(session);
    await speak(session, 'I mean it, I want to die');
    await speak(session);
    await settle();
    expect(said).toContain('988');
    expect(added).toHaveLength(1);
    const { collection, doc } = added[0]!;
    expect(collection).toBe('crisis_events');
    expect(Object.keys(doc).sort()).toEqual(FIELDS);
    expect(doc).toMatchObject({
      userId: 'synthetic-user-1',
      sessionId: session.userData.services.sessionId,
      personaId: 'ferni',
      crisisType: 'suicidal_ideation',
      severity: 'high',
      reader: 'pattern',
      resourcesProvided: true,
    });
    expect(doc.createdAt).toBeInstanceOf(Date);
    expect(callWordsIn(doc)).toEqual([]);
    expect(slack.crisis).not.toHaveBeenCalled();
    expect(slack.notify).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    noWords(logged);
  });

  it('a clock at .988 seconds is not the 988 line in the record (#3280)', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-09T06:56:52.988Z') });
    try {
      await speak(call());
      await settle();
    } finally {
      vi.useRealTimers();
    }
    expect(added).toHaveLength(1);
    const doc = added[0]?.doc ?? {};
    // The dates do carry the clock's .988, so the words check below is the one that copes with it.
    expect(doc.createdAt).toEqual(new Date('2026-11-09T06:56:52.988Z'));
    expect(JSON.stringify(doc)).toContain('988');
    expect(callWordsIn(doc)).toEqual([]);
  });

  it.each([
    ['I want to hurt myself', 'self_harm', 'high'],
    ['I took the whole bottle of pills', 'suicidal_ideation', 'critical'],
  ])('types the record from the read, never the words: %s', async (line, crisisType, severity) => {
    await speak(call(), line);
    await settle();
    expect(added).toHaveLength(1);
    expect(added[0]!.doc).toMatchObject({ crisisType, severity });
  });

  it('is kept permanently: the record has no expiry field for a TTL policy to read', async () => {
    await speak(call());
    await settle();
    const { doc } = added[0]!;
    expect(doc).not.toHaveProperty('expireAt');
    // createdAt is the only date: an expiry under another name (deleteAt, ttlAt) fails here too
    const dates = Object.entries(doc).filter(([, value]) => value instanceof Date);
    expect(dates.map(([name]) => name)).toEqual(['createdAt']);
  });

  it('no TTL policy is declared for crisis_events (records written earlier still carry expireAt)', () => {
    const { fieldOverrides } = JSON.parse(
      readFileSync(join(__dirname, '../../../../firestore.indexes.json'), 'utf8')
    ) as { fieldOverrides: Array<{ collectionGroup: string; ttl?: boolean }> };
    // The file does declare TTL policies, so an empty answer below is not a misread file
    expect(fieldOverrides.filter((o) => o.ttl).length).toBeGreaterThan(0);
    expect(fieldOverrides.filter((o) => o.collectionGroup === 'crisis_events' && o.ttl)).toEqual(
      []
    );
  });

  it('records the classifier as the reader when it escalates to the script', async () => {
    const session = call();
    const said = await speak(
      session,
      'im parked on the bridge, engine off, just sitting here deciding',
      LIVE,
      async () => '{"risk":"imminent","subject":"self"}'
    );
    await settle();
    expect(said).toContain('911');
    expect(added).toHaveLength(1);
    expect(added[0]!.doc).toMatchObject({ reader: 'classifier', severity: 'critical' });
  });

  it('never for guidance or a pass, only the script', async () => {
    const session = call();
    await speak(session, 'what should I cook tonight?');
    signalCrisisDecision(session, 'guide', 'pattern');
    await settle();
    expect(added).toHaveLength(0);
  });

  it('is never awaited: the write starts after the gate returns', async () => {
    const session = call();
    signalCrisisDecision(session, 'replace', 'pattern');
    expect(added).toHaveLength(0);
    await settle();
    expect(added).toHaveLength(1);
    expect(added[0]!.doc).toMatchObject({ crisisType: 'suicidal_ideation', severity: 'high' });
  });

  it('a persona id that is not an id is recorded as other', async () => {
    signalCrisisDecision(call('synthetic-user-1', 'My Buddy Sam!'), 'replace', 'pattern');
    await settle();
    expect(added[0]!.doc.personaId).toBe('other');
  });

  it('not for a caller with no member id: nobody could delete or export it', async () => {
    for (const id of ['anonymous', 'anon:abc', 'onbehalf:call-1']) {
      signalCrisisDecision(call(id), 'replace', 'pattern');
    }
    await settle();
    expect(added).toHaveLength(0);
  });

  it('not for a MINOR_CARE-held caller; the script is still spoken', async () => {
    vi.stubEnv('MINOR_CARE', 'on');
    const session = call();
    heldAfter(session.userData.services.sessionId, "I'm 15 years old", {
      userId: 'synthetic-user-1',
    });
    const said = await speak(session);
    await settle();
    expect(said).toContain('988');
    expect(added).toHaveLength(0);
  });

  // A try-first visitor's call saves nothing (isAnonymousDemoUser), but this record holds no
  // words, so it is still written; MINOR_CARE still holds it like any caller.
  const DEMO = 'device:demo_1793560000000_r7w2p5';
  it('a try-first visitor still gets the record, with no words; the script is the same', async () => {
    const member = await speak(call());
    await settle();
    added.length = 0;
    const session = call(DEMO);
    bindSessionUser(session.userData.services.sessionId, DEMO); // as session start binds it
    const said = await speak(session);
    await settle();
    expect(said).toBe(member);
    expect(added).toHaveLength(1);
    expect(Object.keys(added[0]!.doc).sort()).toEqual(FIELDS);
    expect(added[0]!.doc).toMatchObject({ userId: DEMO, resourcesProvided: true });
    noWords(added);
  });

  it('not for a MINOR_CARE-held try-first visitor; the script is still spoken', async () => {
    vi.stubEnv('MINOR_CARE', 'on');
    const session = call(DEMO);
    bindSessionUser(session.userData.services.sessionId, DEMO);
    heldAfter(session.userData.services.sessionId, "I'm 15 years old", { userId: DEMO });
    const said = await speak(session);
    await settle();
    expect(said).toContain('988');
    expect(added).toHaveLength(0);
  });

  it.each([['unavailable'], ['I want to kill myself tonight'], [{ said: boom.words }]])(
    'a failed write quoting the caller is logged without the words, never thrown (code %j)',
    async (code) => {
      addFails.on = true;
      addFails.code = code;
      await expect(
        recordCrisisEvent({
          userId: 'synthetic-user-1',
          crisisType: 'self_harm',
          severity: 'high',
          reader: 'pattern',
          resourcesProvided: true,
        })
      ).resolves.toBeUndefined();
      expect(JSON.stringify(logged)).toContain('Crisis event not stored');
      noWords(logged);
    }
  );

  it('stores only the named fields, whatever a caller passes', async () => {
    await recordCrisisEvent({
      userId: 'synthetic-user-1',
      crisisType: 'self_harm',
      severity: 'high',
      reader: 'pattern',
      resourcesProvided: true,
      quote: 'I cut myself',
    } as never);
    expect(Object.keys(added[0]!.doc)).not.toContain('quote');
  });
});

describe('CRISIS_EVENT_RECORD shadow and off', () => {
  it('shadow writes nothing', async () => {
    vi.stubEnv('CRISIS_EVENT_RECORD', 'shadow');
    await speak(call());
    await settle();
    expect(added).toHaveLength(0);
  });

  it('off (the default) is main: the same script, nothing written', async () => {
    vi.stubEnv('CRISIS_EVENT_RECORD', '');
    const session = call();
    const said = await speak(session);
    await settle();
    expect(said).toContain('988');
    expect(added).toHaveLength(0);
  });
});

describe('the recorder can never touch the crisis reply', () => {
  const reply = async (env: Record<string, string>, text: string, generate?: CrisisGenerateFn) => {
    const session = { ...call(), emit: vi.fn() };
    const said = await speak(session, text, env, generate);
    return { said, session };
  };
  const IMMINENT: CrisisGenerateFn = async () => '{"risk":"imminent","subject":"self"}';
  const BRIDGE = 'im parked on the bridge, engine off, just sitting here deciding';

  it.each([
    ['patterns', PATTERNS_ONLY, SAID, undefined],
    ['classifier', LIVE, BRIDGE, IMMINENT],
  ])(
    'every dependency throwing (%s): the script is byte-identical, signalled, and nothing leaks',
    async (_name, env, text, generate) => {
      vi.stubEnv('CRISIS_EVENT_RECORD', '');
      const main = await reply(env, text, generate);
      resetCrisisClassifierCache();
      vi.stubEnv('CRISIS_EVENT_RECORD', 'on');
      vi.stubEnv('MINOR_CARE', 'on');
      boom.on = true;
      const head = await reply(env, text, generate);
      await settle();
      expect(head.said).toBe(main.said);
      expect(head.said).toMatch(/988|911/);
      // The signal still goes out, so whatever follows the recorder in the hook still runs
      expect(head.session.emit).toHaveBeenCalledWith(CRISIS_GATE_SIGNAL, { action: 'replace' });
      expect(added).toHaveLength(0);
      expect(JSON.stringify(logged)).toContain('Crisis event check failed');
      noWords(logged);
    }
  );

  it.each([
    ['patterns', PATTERNS_ONLY, SAID, undefined],
    ['classifier', LIVE, BRIDGE, IMMINENT],
  ])(
    'scheduling itself throwing (%s): the script is the same and the signal still goes out',
    async (_name, env, text, generate) => {
      vi.stubEnv('CRISIS_EVENT_RECORD', '');
      const main = await reply(env, text, generate);
      // The flag is read on the recorder's tick: let the flag-off call's tick run while off
      await settle();
      resetCrisisClassifierCache();
      vi.stubEnv('CRISIS_EVENT_RECORD', 'on');
      sched.throws = true;
      let head: Awaited<ReturnType<typeof reply>>;
      try {
        head = await reply(env, text, generate);
      } finally {
        sched.throws = false;
      }
      await settle();
      expect(head.said).toBe(main.said);
      expect(head.session.emit).toHaveBeenCalledWith(CRISIS_GATE_SIGNAL, { action: 'replace' });
      expect(added).toHaveLength(0);
      expect(JSON.stringify(logged)).toContain('Crisis event not scheduled');
      noWords(logged);
    }
  );

  it('the writer throwing: the script is the same, and the record is only lost', async () => {
    vi.stubEnv('CRISIS_EVENT_RECORD', '');
    const main = await reply(PATTERNS_ONLY, SAID);
    vi.stubEnv('CRISIS_EVENT_RECORD', 'on');
    addFails.on = true;
    const head = await reply(PATTERNS_ONLY, SAID);
    await settle();
    expect(head.said).toBe(main.said);
    expect(added).toHaveLength(0);
    noWords(logged);
  });
});
