import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it, vi } from 'vitest';

const logCalls = vi.hoisted(() => [] as Array<{ level: string; args: unknown[] }>);

vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
  return {
    ...actual,
    createLogger: () => ({
      debug: (...args: unknown[]) => logCalls.push({ level: 'debug', args }),
      info: (...args: unknown[]) => logCalls.push({ level: 'info', args }),
      warn: (...args: unknown[]) => logCalls.push({ level: 'warn', args }),
      error: (...args: unknown[]) => logCalls.push({ level: 'error', args }),
    }),
  };
});

import type { PlayfulGateSnapshot } from '../../integrations/quirk-gate.js';
import { withPlayful } from '../ferni-playful-turn.js';
import {
  createPlayfulFrictionSession,
  devilsAdvocateEnabled,
  PLAYFUL_FRICTION_LIMITS,
  type PlayfulFrictionDecision,
} from '../playful-friction.js';
import { getDevilsAdvocateLens } from '../playful-friction-lenses.js';

const ENV_ON = { DEVILS_ADVOCATE_MODE: 'on' };
const ENV_OFF = { DEVILS_ADVOCATE_MODE: 'off' };

const CANONICAL_NINE = [
  'ferni',
  'peter-john',
  'alex-chen',
  'maya-santos',
  'jordan-taylor',
  'nayan-patel',
  'joel-dickson',
  'john-bogle',
  'seth',
] as const;

function safeSnapshot(overrides: Partial<PlayfulGateSnapshot> = {}): PlayfulGateSnapshot {
  return {
    state: 'none',
    suppressPlayfulSounds: false,
    suppressCelebrations: false,
    heavyCallSticky: false,
    sessionPlayfulness: 'subtle',
    ...overrides,
  };
}

afterEach(() => {
  logCalls.length = 0;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('DEVILS_ADVOCATE_MODE flag & flag-off parity', () => {
  it('defaults to off and emits nothing with zero logs when disabled', () => {
    expect(devilsAdvocateEnabled({})).toBe(false);
    expect(devilsAdvocateEnabled(ENV_OFF)).toBe(false);
    expect(devilsAdvocateEnabled(ENV_ON)).toBe(true);

    const session = createPlayfulFrictionSession();
    const res = session.evaluate(
      {
        utterance: 'Roast my plan right now',
        personaId: 'peter-john',
        now: 1_000,
        snapshot: safeSnapshot({ sessionPlayfulness: 'lively' }),
        callCount: 20,
        prosodyTextDivergence: 0.95,
      },
      ENV_OFF
    );

    expect(res).toEqual({ kind: 'none', reason: 'disabled', active: false, note: '' });
    expect(session.isRoastActive(1_000)).toBe(false);
    expect(logCalls).toHaveLength(0);
  });
});

describe('Roast My Plan / Devil’s Advocate mode', () => {
  it('activates on explicit voice trigger, runs max 3 stress-tests, and exits cleanly on step 3', () => {
    const session = createPlayfulFrictionSession();
    const t0 = 10_000;

    const nonTrigger = session.evaluate(
      {
        utterance: 'Here is my plan for Monday',
        personaId: 'peter-john',
        now: t0,
        snapshot: safeSnapshot(),
      },
      ENV_ON
    );
    expect(nonTrigger.kind).toBe('none');
    expect(session.isRoastActive(t0)).toBe(false);

    const step1 = session.evaluate(
      {
        utterance: 'Roast my plan before I pitch it',
        personaId: 'peter-john',
        now: t0,
        snapshot: safeSnapshot(),
      },
      ENV_ON
    );
    expect(step1.kind).toBe('roast_stress_test');
    expect(step1.reason).toBe('roast_active');
    expect(step1.active).toBe(true);
    expect(step1.stressTestIndex).toBe(1);
    expect(step1.personaId).toBe('peter-john');
    expect(step1.registerHint).toBe('skeptical');
    expect(step1.expiresAt).toBe(t0 + PLAYFUL_FRICTION_LIMITS.roastTtlMs);
    expect(step1.note).toContain('Peter');

    const step2 = session.evaluate(
      {
        utterance: 'Okay what if we cut scope by half?',
        personaId: 'peter-john',
        now: t0 + 20_000,
        snapshot: safeSnapshot(),
      },
      ENV_ON
    );
    expect(step2.kind).toBe('roast_stress_test');
    expect(step2.active).toBe(true);
    expect(step2.stressTestIndex).toBe(2);

    const step3 = session.evaluate(
      {
        utterance: 'And we launch on Friday with two beta users',
        personaId: 'peter-john',
        now: t0 + 40_000,
        snapshot: safeSnapshot(),
      },
      ENV_ON
    );
    expect(step3.kind).toBe('roast_stress_test');
    expect(step3.reason).toBe('roast_completed');
    expect(step3.active).toBe(false);
    expect(step3.stressTestIndex).toBe(3);
    expect(step3.note).toContain('hat off');
    expect(session.isRoastActive(t0 + 41_000)).toBe(false);

    const afterDone = session.evaluate(
      {
        utterance: 'What do you think now?',
        personaId: 'peter-john',
        now: t0 + 50_000,
        snapshot: safeSnapshot(),
      },
      ENV_ON
    );
    expect(afterDone.kind).toBe('none');
    expect(afterDone.reason).toBe('no_trigger');
  });

  it('enforces the exact 2-minute TTL boundary and allows fresh re-trigger after expiry', () => {
    const session = createPlayfulFrictionSession();
    const t0 = 50_000;

    session.evaluate(
      {
        utterance: "Play devil's advocate on this",
        personaId: 'alex-chen',
        now: t0,
        snapshot: safeSnapshot(),
      },
      ENV_ON
    );
    expect(session.isRoastActive(t0 + 119_999)).toBe(true);
    expect(session.isRoastActive(t0 + 120_000)).toBe(false);

    const expired = session.evaluate(
      {
        utterance: 'Keep going on the timeline',
        personaId: 'alex-chen',
        now: t0 + 120_000,
        snapshot: safeSnapshot(),
      },
      ENV_ON
    );
    expect(expired.kind).toBe('none');
    expect(expired.reason).toBe('roast_ttl_expired');
    expect(expired.note).toBe('');

    const restarted = session.evaluate(
      {
        utterance: 'Okay tear it apart again',
        personaId: 'alex-chen',
        now: t0 + 125_000,
        snapshot: safeSnapshot(),
      },
      ENV_ON
    );
    expect(restarted.kind).toBe('roast_stress_test');
    expect(restarted.stressTestIndex).toBe(1);
    expect(restarted.expiresAt).toBe(t0 + 125_000 + 120_000);
  });

  it('exits cleanly on explicit calm exit cues ("hat off", "drop the roast", "actually stop")', () => {
    for (const cue of ['Hat off, thanks', 'Drop the roast now', 'Actually stop']) {
      const session = createPlayfulFrictionSession();
      session.evaluate(
        {
          utterance: 'Stress-test my plan',
          personaId: 'ferni',
          now: 1_000,
          snapshot: safeSnapshot(),
        },
        ENV_ON
      );
      const exited = session.evaluate(
        { utterance: cue, personaId: 'ferni', now: 5_000, snapshot: safeSnapshot() },
        ENV_ON
      );
      expect(exited.kind, cue).toBe('roast_exit');
      expect(exited.reason, cue).toBe('roast_caller_exit');
      expect(exited.active, cue).toBe(false);
      expect(exited.note, cue).toContain('hat off cleanly');
      expect(session.isRoastActive(6_000), cue).toBe(false);
    }
  });

  it('aborts immediately with zero ironic framing on distress, spoken quiet override, or any unsafe gate snapshot', () => {
    const unsafeCases: Array<{
      label: string;
      utterance?: string;
      snapshot: PlayfulGateSnapshot | null | undefined;
    }> = [
      { label: 'watch state', snapshot: safeSnapshot({ state: 'watch' }) },
      { label: 'elevated state', snapshot: safeSnapshot({ state: 'elevated' }) },
      { label: 'acute state', snapshot: safeSnapshot({ state: 'acute' }) },
      {
        label: 'post_crisis_deescalation',
        snapshot: safeSnapshot({ state: 'post_crisis_deescalation' }),
      },
      { label: 'suppressPlayfulSounds', snapshot: safeSnapshot({ suppressPlayfulSounds: true }) },
      { label: 'suppressCelebrations', snapshot: safeSnapshot({ suppressCelebrations: true }) },
      { label: 'heavyCallSticky', snapshot: safeSnapshot({ heavyCallSticky: true }) },
      {
        label: 'sessionPlayfulness quiet',
        snapshot: safeSnapshot({ sessionPlayfulness: 'quiet' }),
      },
      { label: 'null snapshot (fail-closed)', snapshot: null },
      { label: 'undefined snapshot (fail-closed)', snapshot: undefined },
      {
        label: 'spoken quiet override',
        utterance: 'Serious mode today please',
        snapshot: safeSnapshot({ sessionPlayfulness: 'lively' }),
      },
      {
        label: 'distress abort',
        utterance: "Actually stop, I'm stressed",
        snapshot: safeSnapshot({ sessionPlayfulness: 'lively' }),
      },
    ];

    for (const tc of unsafeCases) {
      const session = createPlayfulFrictionSession();
      const start = session.evaluate(
        {
          utterance: 'Roast my plan',
          personaId: 'maya-santos',
          now: 1_000,
          snapshot: safeSnapshot({ sessionPlayfulness: 'lively' }),
        },
        ENV_ON
      );
      expect(start.active, tc.label).toBe(true);

      const aborted = session.evaluate(
        {
          utterance: tc.utterance ?? 'Next point in my plan',
          personaId: 'maya-santos',
          now: 4_000,
          snapshot: tc.snapshot,
        },
        ENV_ON
      );
      expect(aborted.kind, tc.label).toBe('none');
      expect(aborted.reason, tc.label).toBe('roast_safety_abort');
      expect(aborted.note, tc.label).toBe('');
      expect(aborted.registerHint, tc.label).toBeUndefined();
      expect(session.isRoastActive(5_000), tc.label).toBe(false);

      // Next normal turn must also remain free of lingering roast framing.
      const followUp = session.evaluate(
        {
          utterance: 'Okay let us just walk through step one',
          personaId: 'maya-santos',
          now: 8_000,
          snapshot: safeSnapshot({ sessionPlayfulness: 'lively' }),
        },
        ENV_ON
      );
      expect(followUp.kind, `${tc.label} follow-up`).toBe('none');
      expect(followUp.note, `${tc.label} follow-up`).toBe('');
    }
  });

  it('sticks quiet mode for the rest of the call after spoken quiet override', () => {
    const session = createPlayfulFrictionSession();
    const lock = session.evaluate(
      {
        utterance: 'No jokes today, serious mode please',
        personaId: 'ferni',
        now: 1_000,
        snapshot: safeSnapshot({ sessionPlayfulness: 'lively' }),
      },
      ENV_ON
    );
    expect(lock.reason).toBe('quiet_override');
    expect(session.exportState().quietLocked).toBe(true);

    const blocked = session.evaluate(
      {
        utterance: 'Roast my plan',
        personaId: 'ferni',
        now: 5_000,
        snapshot: safeSnapshot({ sessionPlayfulness: 'lively' }),
      },
      ENV_ON
    );
    expect(blocked.kind).toBe('none');
    expect(blocked.reason).toBe('gate_blocked');
  });

  it('provides distinct Devil’s Advocate lenses for all 9 canonical persona bundles', () => {
    const prompts = new Set<string>();
    const angles = new Set<string>();
    for (const id of CANONICAL_NINE) {
      const lens = getDevilsAdvocateLens(id);
      expect(lens, id).not.toBeNull();
      expect(lens?.personaId).toBe(id);
      expect(lens?.promptLine.length).toBeGreaterThan(20);
      prompts.add(lens!.promptLine);
      angles.add(lens!.angle);
    }
    expect(prompts.size).toBe(9);
    expect(angles.size).toBe(9);
    expect(getDevilsAdvocateLens('unknown-persona')).toBeNull();
  });
});

describe('Earned Affectionate Pattern-Tease', () => {
  it('requires rapport >= established (>= 8 calls), lively playfulness, >= 10 turns post-heavy, safe valence, and caps at 1/call', () => {
    const lively = safeSnapshot({ sessionPlayfulness: 'lively' });
    const rationalization = 'Just one quick tweak and then I will stop';

    // Blocked when callCount < 8 or missing rapport
    const newCaller = createPlayfulFrictionSession();
    expect(
      newCaller.evaluate(
        {
          utterance: rationalization,
          personaId: 'maya-santos',
          now: 1_000,
          snapshot: lively,
          callCount: 7,
        },
        ENV_ON
      ).kind
    ).toBe('none');
    expect(
      newCaller.evaluate(
        { utterance: rationalization, personaId: 'maya-santos', now: 2_000, snapshot: lively },
        ENV_ON
      ).kind
    ).toBe('none');

    // Blocked when playfulness is subtle
    expect(
      newCaller.evaluate(
        {
          utterance: rationalization,
          personaId: 'maya-santos',
          now: 3_000,
          snapshot: safeSnapshot({ sessionPlayfulness: 'subtle' }),
          callCount: 12,
        },
        ENV_ON
      ).kind
    ).toBe('none');

    // Blocked on shame/stress/distress valence
    for (const valence of ['ashamed', 'stressed', 'distressed', 'sad', 'anxious']) {
      expect(
        newCaller.evaluate(
          {
            utterance: rationalization,
            personaId: 'maya-santos',
            now: 4_000,
            snapshot: lively,
            callCount: 12,
            callerValence: valence,
          },
          ENV_ON
        ).kind,
        valence
      ).toBe('none');
    }

    // Blocked until >= 10 turns after a heavy turn, then allowed once and capped at 1/call
    const established = createPlayfulFrictionSession();
    established.recordHeavyTurn();
    for (let turn = 1; turn <= 9; turn++) {
      const blocked = established.evaluate(
        {
          utterance: rationalization,
          personaId: 'maya-santos',
          now: turn * 1_000,
          snapshot: lively,
          callCount: 8,
          rapportStage: 'established',
        },
        ENV_ON
      );
      expect(blocked.kind, `turn ${turn} post-heavy`).toBe('none');
    }

    const allowed = established.evaluate(
      {
        utterance: rationalization,
        personaId: 'maya-santos',
        now: 10_000,
        snapshot: lively,
        callCount: 8,
        rapportStage: 'established',
      },
      ENV_ON
    );
    expect(allowed.kind).toBe('pattern_tease');
    expect(allowed.reason).toBe('pattern_tease_ok');
    expect(allowed.note).toContain('Maya');

    // Hard cap: max 1 per call
    const secondAttempt = established.evaluate(
      {
        utterance: 'Only five more minutes I promise',
        personaId: 'maya-santos',
        now: 11_000,
        snapshot: lively,
        callCount: 8,
        rapportStage: 'established',
      },
      ENV_ON
    );
    expect(secondAttempt.kind).toBe('none');
    expect(established.exportState().patternTeasesThisCall).toBe(1);
  });
});

describe('Prosody-Divergence Unfiltered Version Cue', () => {
  it('triggers only at >= 0.72, caps at max 1 per 4 calls across sessions, and suppresses on unsafe snapshots', () => {
    const call1 = createPlayfulFrictionSession();
    // Below threshold or NaN: suppressed
    expect(
      call1.evaluate(
        {
          utterance: 'No it is totally fine, really',
          personaId: 'ferni',
          now: 1_000,
          snapshot: safeSnapshot(),
          prosodyTextDivergence: 0.719,
          currentCallNumber: 1,
        },
        ENV_ON
      ).kind
    ).toBe('none');
    expect(
      call1.evaluate(
        {
          utterance: 'No it is totally fine',
          personaId: 'ferni',
          now: 2_000,
          snapshot: safeSnapshot(),
          prosodyTextDivergence: Number.NaN,
          currentCallNumber: 1,
        },
        ENV_ON
      ).kind
    ).toBe('none');

    // Suppressed on crisis/heavy/quiet
    expect(
      call1.evaluate(
        {
          utterance: 'I am fine',
          personaId: 'ferni',
          now: 3_000,
          snapshot: safeSnapshot({ heavyCallSticky: true }),
          prosodyTextDivergence: 0.85,
          currentCallNumber: 1,
        },
        ENV_ON
      ).kind
    ).toBe('none');
    expect(
      call1.evaluate(
        {
          utterance: 'I am fine',
          personaId: 'ferni',
          now: 4_000,
          snapshot: safeSnapshot({ sessionPlayfulness: 'quiet' }),
          prosodyTextDivergence: 0.85,
          currentCallNumber: 1,
        },
        ENV_ON
      ).kind
    ).toBe('none');

    // Fires on safe call 1 at exact 0.72 threshold
    const fired = call1.evaluate(
      {
        utterance: 'Yeah everything is great',
        personaId: 'ferni',
        now: 5_000,
        snapshot: safeSnapshot(),
        prosodyTextDivergence: 0.72,
        currentCallNumber: 1,
      },
      ENV_ON
    );
    expect(fired.kind).toBe('unfiltered_cue');
    expect(fired.reason).toBe('unfiltered_cue_ok');
    expect(fired.note).toContain('unfiltered version');

    // Blocked for calls 2, 3, 4 via persisted seed; allowed again on call 5 (gap === 4)
    const persisted = call1.exportState();
    for (const n of [2, 3, 4]) {
      const nextCall = createPlayfulFrictionSession({
        lastUnfilteredCallNumber: persisted.lastUnfilteredCallNumber,
      });
      expect(
        nextCall.evaluate(
          {
            utterance: 'Everything is totally fine',
            personaId: 'ferni',
            now: 10_000,
            snapshot: safeSnapshot(),
            prosodyTextDivergence: 0.9,
            currentCallNumber: n,
          },
          ENV_ON
        ).kind,
        `call ${n}`
      ).toBe('none');
    }

    const call5 = createPlayfulFrictionSession({
      lastUnfilteredCallNumber: persisted.lastUnfilteredCallNumber,
    });
    const firedAgain = call5.evaluate(
      {
        utterance: 'Everything is totally fine',
        personaId: 'ferni',
        now: 10_000,
        snapshot: safeSnapshot(),
        prosodyTextDivergence: 0.88,
        currentCallNumber: 5,
      },
      ENV_ON
    );
    expect(firedAgain.kind).toBe('unfiltered_cue');
  });
});

describe('Integration with ferni-playful-turn, instance isolation, zero-PII & static hygiene', () => {
  it('wires per-session friction through withPlayful and aborts on hard turns without breaking flag-off parity', () => {
    const session = { userData: { personaId: 'peter-john' } };
    const decisions: PlayfulFrictionDecision[] = [];

    // Flag off: untouched
    const offOut = withPlayful(session, 'Roast my plan', undefined, ENV_OFF, {
      personaId: 'peter-john',
      now: 1_000,
      snapshot: safeSnapshot(),
      onDecision: (d) => decisions.push(d),
    });
    expect(offOut).toBeUndefined();
    expect(decisions).toHaveLength(0);

    // Flag on: teammate persona evaluates friction without turning on Ferni's `playful` signal
    withPlayful(session, 'Roast my plan', undefined, ENV_ON, {
      personaId: 'peter-john',
      now: 1_000,
      snapshot: safeSnapshot(),
      onDecision: (d) => decisions.push(d),
    });
    expect(decisions[0]?.kind).toBe('roast_stress_test');

    // Hard turn resets and aborts active roast
    withPlayful(session, 'Honestly I am overwhelmed and had a terrible day', undefined, ENV_ON, {
      personaId: 'peter-john',
      now: 2_000,
      snapshot: safeSnapshot(),
      onDecision: (d) => decisions.push(d),
    });
    // Next calm turn does not continue the aborted roast
    withPlayful(session, 'Anyway how is the weather', undefined, ENV_ON, {
      personaId: 'peter-john',
      now: 3_000,
      snapshot: safeSnapshot(),
      onDecision: (d) => decisions.push(d),
    });
    expect(decisions[decisions.length - 1]?.kind).toBe('none');
  });

  it('keeps sessions strictly isolated with zero cross-session bleed', () => {
    const s1 = createPlayfulFrictionSession();
    const s2 = createPlayfulFrictionSession();

    s1.evaluate(
      { utterance: 'Roast my plan', personaId: 'seth', now: 1_000, snapshot: safeSnapshot() },
      ENV_ON
    );
    expect(s1.isRoastActive(2_000)).toBe(true);
    expect(s2.isRoastActive(2_000)).toBe(false);
  });

  it('logs zero PII across every transition and stores zero PII in exported state', () => {
    const pii = 'SENSITIVE_CALLER_NAME_99481_SSN_SECRET';
    const session = createPlayfulFrictionSession();
    const lively = safeSnapshot({ sessionPlayfulness: 'lively' });

    session.evaluate(
      { utterance: `Roast my plan for ${pii}`, personaId: 'ferni', now: 1_000, snapshot: lively },
      ENV_ON
    );
    session.evaluate(
      { utterance: `Step two about ${pii}`, personaId: 'ferni', now: 5_000, snapshot: lively },
      ENV_ON
    );
    session.evaluate(
      { utterance: `Hat off on ${pii}`, personaId: 'ferni', now: 9_000, snapshot: lively },
      ENV_ON
    );
    session.evaluate(
      {
        utterance: `Just one quick tweak for ${pii}`,
        personaId: 'maya-santos',
        now: 12_000,
        snapshot: lively,
        callCount: 12,
      },
      ENV_ON
    );
    session.evaluate(
      {
        utterance: `I am fine with ${pii}`,
        personaId: 'ferni',
        now: 15_000,
        snapshot: lively,
        prosodyTextDivergence: 0.9,
        currentCallNumber: 1,
      },
      ENV_ON
    );
    session.evaluate(
      {
        utterance: `Serious mode today about ${pii}`,
        personaId: 'ferni',
        now: 18_000,
        snapshot: lively,
      },
      ENV_ON
    );

    expect(logCalls.length).toBeGreaterThanOrEqual(5);
    const serializedLogs = JSON.stringify(logCalls);
    expect(serializedLogs).not.toContain(pii);
    expect(serializedLogs).not.toContain('SENSITIVE_CALLER');
    expect(JSON.stringify(session.exportState())).not.toContain(pii);
  });

  it('has zero /safety/ or crisis imports and zero console.* calls in production modules', () => {
    const dir = dirname(fileURLToPath(import.meta.url));
    for (const file of ['../playful-friction.ts', '../playful-friction-lenses.ts']) {
      const src = readFileSync(resolve(dir, file), 'utf8');
      expect(src, file).not.toMatch(/from\s+['"][^'"]*\/safety\//);
      expect(src, file).not.toMatch(/from\s+['"][^'"]*crisis[^'"]*['"]/i);
      expect(src, file).not.toMatch(/\bconsole\.(?:log|warn|error|info|debug)\b/);
    }
  });
});
