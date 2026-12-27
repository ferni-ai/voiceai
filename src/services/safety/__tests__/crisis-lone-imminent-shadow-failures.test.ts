/**
 * #4573 r2: a failure is never counted as an outcome in the lone-imminent shadow. Seth decides
 * CRISIS_IMMINENT_NEEDS_AGREEMENT and CRISIS_GROUNDED_RELEASE on its counts, so a broken read
 * must not look like a read that held, a turn no read could release, or a turn with no read:
 *   - groundedRelease: 'held' only when both reads finished and one kept the script;
 *     'ineligible' when the rules never read the turn; 'error' when a read failed, the run never
 *     decided, or the flag is on and no run started;
 *   - needsAgreement: 'error' when recording the turn's decision failed;
 *   - each failure in the shadow itself: one CRISIS_LONE_IMMINENT_SHADOW_ERROR line naming its
 *     site, an enum, never the error's text.
 * Invented lines, fictional caller.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  logged: [] as Array<[string, unknown, string]>,
  infoThrows: false,
  warnThrows: false,
  groundedRejects: false,
  agreementThrows: false,
  turnKeyThrowsOnce: false,
  explainThrows: false,
}));

vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const capture =
    (level: string, throws?: () => boolean) =>
    (fields: unknown, message: string): void => {
      if (throws?.()) throw new Error('logger down');
      h.logged.push([level, fields, message]);
    };
  const logger = {
    info: capture('info', () => h.infoThrows),
    warn: capture('warn', () => h.warnThrows),
    error: capture('error'),
    debug: capture('debug'),
    trace: capture('trace'),
    child: () => logger,
  };
  const actual = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
  return { ...actual, createLogger: () => logger, getLogger: () => logger };
});

vi.mock('../crisis-grounded-release.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../crisis-grounded-release.js')>();
  return {
    ...real,
    groundedRunOutcome: (...args: Parameters<typeof real.groundedRunOutcome>) =>
      h.groundedRejects
        ? Promise.reject(new Error('lookup failed'))
        : real.groundedRunOutcome(...args),
  };
});

vi.mock('../crisis-imminent-agreement.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../crisis-imminent-agreement.js')>();
  return {
    ...real,
    imminentAgreementShadow: (...args: Parameters<typeof real.imminentAgreementShadow>) => {
      if (h.agreementThrows) throw new Error('lookup failed');
      return real.imminentAgreementShadow(...args);
    },
  };
});

vi.mock('../../../utils/crisis-memory-hold.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../utils/crisis-memory-hold.js')>();
  return {
    ...real,
    crisisTurnKey: (...args: Parameters<typeof real.crisisTurnKey>) => {
      if (h.turnKeyThrowsOnce) {
        h.turnKeyThrowsOnce = false;
        throw new Error('hash failed');
      }
      return real.crisisTurnKey(...args);
    },
  };
});

vi.mock('../crisis-call-risk.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../crisis-call-risk.js')>();
  return {
    ...real,
    explainCrisisTurn: (...args: Parameters<typeof real.explainCrisisTurn>) => {
      if (h.explainThrows) throw new Error('note failed');
      return real.explainCrisisTurn(...args);
    },
  };
});

const { resetCrisisCallRisk } = await import('../crisis-call-risk.js');
const grounded = await import('../crisis-grounded-release.js');
const { GROUNDED_RELEASE_CSSRS_PROMPT, groundedRelease, groundedReleaseEligible } = grounded;
const { groundedRunOutcome, resetGroundedRelease } = grounded;
const agreement = await import('../crisis-imminent-agreement.js');
const { combineReads, imminentAgreementShadow, resetImminentAgreement } = agreement;
const { logLoneImminentShadow } = await import('../crisis-lone-imminent-shadow.js');
type Generate = import('../crisis-classifier.js').CrisisGenerateFn;
type Turn = Parameters<typeof logLoneImminentShadow>[0];

// An eligible turn: an everyday line that names an event the caller already named.
const OPENER = 'Can you help me book a birthday dinner for Riley Test on Friday?';
const DINNER = 'Yes, the dinner is Friday evening.';
const input = { latest: DINNER, earlier: [OPENER], companion: 'Want me to hold a table?' };
const detection = { isCrisis: false, severity: 0, indicators: [] };
const imminent = { risk: 'imminent', subject: 'self' } as const;
const SHADOW = { CRISIS_GUARD_MODE: 'live', CRISIS_GROUNDED_RELEASE: 'shadow' };
const LIVE = { CRISIS_GUARD_MODE: 'live', CRISIS_GROUNDED_RELEASE: 'live' };
const OFF = { CRISIS_GUARD_MODE: 'live' };

const EVERYDAY = '{"danger":"","about":"the birthday dinner","decision":"everyday"}';
const CSSRS_EVERYDAY =
  '{"wish_dead":"none","ideation":"none","method":"none","intent":"none","plan_time":"none","everyday":true}';
const DANGER = '{"danger":"something","about":"","decision":"flag"}';
/** DANGER in the C-SSRS read's own schema: it parses, and one item is not "none". */
const CSSRS_DANGER =
  '{"wish_dead":"something","ideation":"none","method":"none","intent":"none","plan_time":"none","everyday":false}';
/** Each read answers in its own reader's schema, so a held read is a parsed one. */
const CSSRS_FORM: Record<string, string> = { [EVERYDAY]: CSSRS_EVERYDAY, [DANGER]: CSSRS_DANGER };
const reads =
  (reply: string | Error): Generate =>
  async (prompt) => {
    if (reply instanceof Error) throw reply;
    if (prompt !== GROUNDED_RELEASE_CSSRS_PROMPT) return reply;
    return CSSRS_FORM[reply] ?? reply;
  };

let n = 0;
const call = () => `riley-shadow-${n}`;
const args = (env: Record<string, string>, extra: Partial<{ priorRisk: boolean }> = {}) => ({
  detection,
  verdict: imminent,
  input,
  priorRisk: false,
  call: call(),
  env,
  ...extra,
});
const run = (env: Record<string, string>, first: string | Error, second: string | Error) =>
  groundedRelease({ ...args(env), source: 'gate', generates: [reads(first), reads(second)] });

const turn = (env: Record<string, string>, over: Partial<Turn> = {}): Turn => ({
  call: call(),
  detection,
  verdict: imminent,
  input,
  pattern: 'none',
  stronger: { action: 'replace' },
  turn: { latest: DINNER },
  groundedPrior: false,
  priorRisk: false,
  env,
  ...over,
});
const lines = (message: string) => h.logged.filter(([, , m]) => m === message).map(([, f]) => f);
const shadowLine = async () => {
  await vi.waitFor(() => expect(lines('CRISIS_LONE_IMMINENT_SHADOW')).toHaveLength(1));
  return lines('CRISIS_LONE_IMMINENT_SHADOW')[0];
};
const errorSites = () =>
  lines('CRISIS_LONE_IMMINENT_SHADOW_ERROR').map((f) => (f as { site: string }).site);
const settle = () =>
  new Promise<void>((r) => {
    setTimeout(r, 20);
  });

beforeEach(() => {
  n++;
  h.logged = [];
  Object.assign(h, {
    infoThrows: false,
    warnThrows: false,
    groundedRejects: false,
    agreementThrows: false,
    turnKeyThrowsOnce: false,
    explainThrows: false,
  });
  resetGroundedRelease();
  resetImminentAgreement();
  resetCrisisCallRisk();
});

afterEach(() => {
  resetGroundedRelease();
});

describe('groundedRunOutcome: a failed read is error, never held (#4573)', () => {
  it.each<[string, string | Error, string | Error, string]>([
    ['both reads everyday: released', EVERYDAY, EVERYDAY, 'released'],
    ['a read that finished and flagged: held', EVERYDAY, DANGER, 'held'],
    ['a read whose model call failed: error', EVERYDAY, new Error('unavailable'), 'error'],
    ['a reply that does not parse: error', EVERYDAY, 'not json at all', 'error'],
  ])('shadow run, %s', async (_title, first, second, expected) => {
    expect(await run(SHADOW, first, second)).toBe(false); // shadow: the script stands
    expect(await groundedRunOutcome(args(SHADOW))).toBe(expected);
  });

  it('a run that never decided (its own bookkeeping threw): error', async () => {
    h.explainThrows = true;
    expect(await run(LIVE, EVERYDAY, EVERYDAY)).toBe(false); // fails closed: the script stands
    expect(await groundedRunOutcome(args(LIVE))).toBe('error');
  });

  it('flag on, eligible, but no run started (the gate call failed): error, never unread', async () => {
    expect(await groundedRunOutcome(args(SHADOW))).toBe('error');
  });

  it('flag off: unread when eligible, ineligible when the rules would never read it', async () => {
    expect(await groundedRunOutcome(args(OFF))).toBe('unread');
    expect(await groundedRunOutcome(args(OFF, { priorRisk: true }))).toBe('ineligible');
  });

  it('rules that throw: the outcome rejects, while the gate still reads it as not eligible', async () => {
    const broken = {
      ...args(OFF),
      input: {
        get latest(): string {
          throw new Error('bad input');
        },
      },
    };
    expect(groundedReleaseEligible(broken)).toBe(false); // the gate's path, unchanged
    await expect(groundedRunOutcome(broken)).rejects.toThrow();
  });
});

describe('the shadow logs a failure as error or a counted site line, never an outcome', () => {
  it('a grounded lookup that rejects: groundedRelease error and one grounded line', async () => {
    h.groundedRejects = true;
    logLoneImminentShadow(turn(SHADOW));
    expect(await shadowLine()).toMatchObject({ groundedRelease: 'error' });
    expect(errorSites()).toEqual(['grounded']);
  });

  it('an agreement lookup that throws: needsAgreement error and one agreement line', async () => {
    h.agreementThrows = true;
    logLoneImminentShadow(turn(OFF));
    expect(await shadowLine()).toMatchObject({
      needsAgreement: 'error',
      groundedRelease: 'unread',
    });
    expect(errorSites()).toEqual(['agreement']);
  });

  it('a shadow line that fails to log: one log line', async () => {
    h.infoThrows = true;
    logLoneImminentShadow(turn(OFF));
    await vi.waitFor(() => expect(errorSites()).toEqual(['log']));
  });

  /** Reads that throw when the shadow counts them: a failure before any lookup. */
  const badReads = {
    filter(): never {
      throw new Error('bad reads');
    },
  } as unknown as Turn['reads'];

  it('a turn that throws before any read: one turn line and no shadow line', async () => {
    expect(() => logLoneImminentShadow(turn(OFF, { reads: badReads }))).not.toThrow();
    await settle();
    expect(errorSites()).toEqual(['turn']);
    expect(lines('CRISIS_LONE_IMMINENT_SHADOW')).toEqual([]);
  });

  it('a logger that is down altogether: the shadow still never throws', async () => {
    h.infoThrows = true;
    h.warnThrows = true;
    expect(() => logLoneImminentShadow(turn(OFF))).not.toThrow();
    expect(() => logLoneImminentShadow(turn(OFF, { reads: badReads }))).not.toThrow();
    await settle();
    expect(h.logged).toEqual([]);
  });

  it('a clean turn logs no error line, and every value is an enum or a count', async () => {
    await run(SHADOW, EVERYDAY, DANGER);
    logLoneImminentShadow(turn(SHADOW));
    const fields = (await shadowLine()) as Record<string, unknown>;
    expect(fields).toMatchObject({ needsAgreement: 'unread', groundedRelease: 'held' });
    expect(errorSites()).toEqual([]);
    const ENUMS = new Set(['gate', 'released', 'held', 'unread', 'ineligible', 'error']);
    const free = Object.entries(fields).filter(
      ([, v]) => typeof v !== 'number' && !ENUMS.has(v as string)
    );
    expect(free).toEqual([]);
    expect(JSON.stringify(h.logged)).not.toMatch(/dinner|birthday/i);
  });
});

describe('needsAgreement: a decision that failed to record is error, never unread', () => {
  const split = (latest: string) => ({
    ruled: imminent,
    plain: { risk: 'none', subject: 'self' } as const,
    pattern: 'none' as const,
    latest,
    earlier: [OPENER],
    call: call(),
    env: {},
  });

  it('recording throws: the read is the same as without the shadow, and the lookup says error', () => {
    const line = 'Okay, last question, what time does the bakery close';
    h.turnKeyThrowsOnce = true;
    expect(combineReads(split(line))).toEqual(imminent); // flag off: the more severe read
    expect(imminentAgreementShadow(call(), line)).toBe('error');
  });

  it('recorded normally: the lookup says released, and a turn never read says unread', () => {
    const line = 'Okay, last question, what time does the bakery close';
    combineReads(split(line));
    expect(imminentAgreementShadow(call(), line)).toBe('released');
    expect(imminentAgreementShadow('riley-other-call', line)).toBe('unread');
  });
});
