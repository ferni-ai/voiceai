/**
 * Review H1 (part 1): continuation-tts's tag contract is changing (PR #171
 * puts a base-relative <speed> on every sentence and can shift emotion
 * mid-reply). The Director must compose with an incoming speed, never
 * overwrite it, and with the emotion lever live keep one emotion per reply.
 */
import { ReadableStream } from 'node:stream/web';
import { afterEach, describe, expect, it } from 'vitest';

import { LESTER_PRO_V3_VOICE_ID } from '../../../../config/voice-ids.js';
import type { PlayfulGateSnapshot } from '../../../../utils/playful-gate.js';
import { clearReplyAudioPlan, takeReplyAudioPlan } from '../../../reply-audio-plan.js';
import type { ReplyStream } from '../../providers/cartesia-reply-stream.js';
import { getSSMLProcessor } from '../../ssml/processor.js';
import { decideEmotion, isExpressiveMicroRegister } from '../emotion.js';
import { composeSpeed } from '../engine.js';
import { planComedicBeat, planPauses } from '../pauses.js';
import { directSpeech, type PlanSummary } from '../reply-director.js';
import { DirectorSessions } from '../session-state.js';
import type { SpeechPlan, TurnContext } from '../types.js';

class Recorder implements ReplyStream {
  pushes: string[] = [];
  push(text: string): void {
    this.pushes.push(text);
  }
  end(): void {}
  cancel(): void {}
  async *[Symbol.asyncIterator](): AsyncGenerator<ArrayBuffer> {}
}

/** Pace-matched pushes: every sentence carries a speed, one shifts emotion. */
const PUSHES = [
  '<speed ratio="1.1"/><emotion value="sympathetic"/>I\'m so sorry for your loss. ',
  '<speed ratio="1.1"/>Take all the time you need. ',
  '<speed ratio="1.1"/><emotion value="sad"/>It still hurts, I know. ',
  '<speed ratio="1.1"/>And that is okay. ',
];

async function run(env: Record<string, string>) {
  const inner = new Recorder();
  let summary: PlanSummary | undefined;
  const directed = directSpeech(inner, {
    textStream: new ReadableStream<string>({
      start(c) {
        c.enqueue(PUSHES.join(''));
        c.close();
      },
    }),
    voiceId: 'fdeb5d75-4f2e-4224-9e98-6aa6aa1188bc',
    sessionId: 'tags',
    personaId: 'ferni',
    env,
    sessions: new DirectorSessions(),
    onPlan: (s) => (summary = s),
  });
  for await (const _ of directed.textStream) {
    /* observe */
  }
  for (const p of PUSHES) directed.reply.push(p);
  directed.reply.end();
  return { pushes: inner.pushes, summary: summary! };
}

const speedOf = (push: string): number | undefined => {
  const m = /^(?:<[^>]+>)*?<speed ratio="([\d.]+)"\/>/.exec(push);
  return m ? Number(m[1]) : undefined;
};

describe('composeSpeed', () => {
  it('multiplies and clamps to 0.6-1.5', () => {
    expect(composeSpeed(1.1, 0.97)).toBe(1.07);
    expect(composeSpeed(0.9, 0.97)).toBe(0.87);
    expect(composeSpeed(1.4, 1.2)).toBe(1.5);
    expect(composeSpeed(0.5, 0.9)).toBe(0.6);
  });
});

describe('pace-matched pushes with every lever live', () => {
  it("scales each sentence's own speed by the reply speed instead of replacing it", async () => {
    const { pushes, summary } = await run({ SPEECH_DIRECTOR: 'live' });
    expect(summary.speed).toBe(0.97);
    expect(pushes).toHaveLength(PUSHES.length);
    for (const push of pushes) expect(speedOf(push)).toBe(1.07);
  });

  it('keeps one emotion for the whole reply: the opening one', async () => {
    const { pushes } = await run({ SPEECH_DIRECTOR: 'live' });
    const emotions = pushes.flatMap((p) => p.match(/<emotion value="[a-z_]+"\/>/g) ?? []);
    expect(emotions).toEqual(['<emotion value="sympathetic"/>']);
    expect(pushes[0]).toContain('<emotion value="sympathetic"/>');
    // The words are all still there.
    expect(pushes[2]).toContain('It still hurts, I know.');
  });
});

describe('levers that are not live leave the tags alone', () => {
  it('passes a later emotion through when the emotion lever is off', async () => {
    const { pushes } = await run({ SPEECH_DIRECTOR: 'live', SPEECH_DIRECTOR_EMOTION: 'off' });
    expect(pushes.join('')).toContain('<emotion value="sad"/>');
  });

  it('passes every speed through untouched when the pacing lever is off', async () => {
    const { pushes } = await run({ SPEECH_DIRECTOR: 'live', SPEECH_DIRECTOR_PACING: 'off' });
    for (const push of pushes) expect(speedOf(push)).toBe(1.1);
  });
});

/**
 * Review LOW (engine.ts pendingTags): a push held whole by phrasing used to
 * leave its tags pending, and the NEXT push's tags were emitted with them in
 * front of the held text, so the next phrase's speed applied one phrase early.
 * Tags now travel inline with the text they arrived with.
 */
describe('tags from a fully held push', () => {
  const HELD = [
    'Hello there, my friend. ',
    '<speed ratio="1.1"/>and honestly that is a lot of',
    '<speed ratio="0.9"/>money to find in one month. ',
  ];

  async function runPushes(pushes: string[], env: Record<string, string>) {
    const inner = new Recorder();
    const directed = directSpeech(inner, {
      textStream: new ReadableStream<string>({
        start(c) {
          c.enqueue(pushes.join(''));
          c.close();
        },
      }),
      voiceId: 'fdeb5d75-4f2e-4224-9e98-6aa6aa1188bc',
      sessionId: 'held-tags',
      env,
      sessions: new DirectorSessions(),
      onPlan: () => undefined,
    });
    for await (const _ of directed.textStream) {
      /* observe */
    }
    for (const p of pushes) directed.reply.push(p);
    directed.reply.end();
    return inner.pushes.join('');
  }

  it('attach to the text they arrived with, not the held phrase before it', async () => {
    const all = await runPushes(HELD, { SPEECH_DIRECTOR: 'live', SPEECH_DIRECTOR_PACING: 'off' });
    expect(all.indexOf('<speed ratio="1.1"/>')).toBeLessThan(all.indexOf('and honestly'));
    expect(all.indexOf('<speed ratio="0.9"/>')).toBeGreaterThan(all.indexOf('a lot of'));
    expect(all.indexOf('<speed ratio="0.9"/>')).toBeLessThan(all.indexOf('money to find'));
  });

  it('compose with the reply speed in place when pacing is live', async () => {
    const all = await runPushes(HELD, { SPEECH_DIRECTOR: 'live' });
    const speeds = [...all.matchAll(/<speed ratio="([\d.]+)"\/>/g)].map((m) => m.index ?? -1);
    expect(speeds).toHaveLength(2);
    expect(speeds[1]).toBeGreaterThan(all.indexOf('a lot of'));
    expect(speeds[1]).toBeLessThan(all.indexOf('money to find'));
  });
});

describe('EXPRESSIVE_REGISTERS: comedic beats & curated Sonic 3.6 micro-registers', () => {
  const STOCK_VOICE = 'fdeb5d75-4f2e-4224-9e98-6aa6aa1188bc';
  const OPEN_GATE: PlayfulGateSnapshot = { state: 'none', sessionPlayfulness: 'lively' };
  const PUNCHLINE = 'I planned a quiet evening — then the cat happened.';
  const MICRO_REGISTERS = ['mysterious', 'ironic', 'skeptical', 'wistful', 'triumphant'] as const;

  afterEach(() => {
    clearReplyAudioPlan('expr-sess');
  });

  async function runDirected(opts: {
    text: string;
    env: Record<string, string>;
    voiceId?: string;
    personaId?: string;
    sessions?: DirectorSessions;
    replyId?: string;
    turnContext?: TurnContext;
  }): Promise<{ pushes: string[]; summary: PlanSummary; plan: SpeechPlan }> {
    const inner = new Recorder();
    let summary: PlanSummary | undefined;
    let plan: SpeechPlan | undefined;
    const directed = directSpeech(inner, {
      textStream: new ReadableStream<string>({
        start(c) {
          c.enqueue(opts.text);
          c.close();
        },
      }),
      voiceId: opts.voiceId ?? STOCK_VOICE,
      sessionId: 'expr-sess',
      personaId: opts.personaId ?? 'alex',
      replyId: opts.replyId,
      turnContext: opts.turnContext,
      env: opts.env,
      sessions: opts.sessions ?? new DirectorSessions(),
      onPlan: (s, p) => {
        summary = s;
        plan = p;
      },
    });
    for await (const _ of directed.textStream) {
      /* observe */
    }
    directed.reply.push(opts.text);
    directed.reply.end();
    return { pushes: inner.pushes, summary: summary!, plan: plan! };
  }

  it('flag-off byte-identical parity: EXPRESSIVE_REGISTERS=off emits zero comedic beats or micro-registers', async () => {
    const turnContext: TurnContext = {
      turnNumber: 1,
      playfulGate: OPEN_GATE,
      verifiedEmotionIntent: 'ironic',
    };
    const baseline = await runDirected({
      text: PUNCHLINE,
      env: { SPEECH_DIRECTOR: 'live' },
      replyId: 'r-base',
    });
    const flagOff = await runDirected({
      text: PUNCHLINE,
      env: { SPEECH_DIRECTOR: 'live', EXPRESSIVE_REGISTERS: 'off' },
      replyId: 'r-off',
      turnContext,
    });
    expect(flagOff.pushes).toEqual(baseline.pushes);
    expect(flagOff.summary.emotion).toBe(baseline.summary.emotion);
    expect(
      flagOff.plan.segments
        .flatMap((s) => s.rustEvents)
        .some((e) => e.params.kind === 'comedicBeat')
    ).toBe(false);
    expect(takeReplyAudioPlan('expr-sess', 'r-off')?.comedicBeat).toBeUndefined();
  });

  it('schedules a 380-500 ms comedic beat on dry contrast pivots, weighted toward Alex/Ferni/Nate', async () => {
    const { plan } = await runDirected({
      text: PUNCHLINE,
      personaId: 'alex',
      replyId: 'r-alex',
      env: { SPEECH_DIRECTOR: 'live', EXPRESSIVE_REGISTERS: 'on' },
      turnContext: { turnNumber: 1, playfulGate: OPEN_GATE },
    });
    const beats = plan.segments
      .flatMap((s) => s.rustEvents)
      .filter((e) => e.params.kind === 'comedicBeat');
    expect(beats).toHaveLength(1);
    const ms = Number(beats[0].params.durationMs);
    expect(ms).toBeGreaterThanOrEqual(380);
    expect(ms).toBeLessThanOrEqual(500);
    expect(beats[0].params.render).toBe('pcm-silence');
    expect(Number(beats[0].params.personaWeight)).toBeGreaterThan(0.9);

    const stage2 = takeReplyAudioPlan('expr-sess', 'r-alex');
    expect(stage2?.comedicBeat).toEqual({ atWordIndex: 5, durationMs: ms });

    // Alex, Ferni, Nate carry higher persona weight than non-weighted personas
    const alexRes = planComedicBeat(PUNCHLINE, {
      personaId: 'alex',
      playfulGate: OPEN_GATE,
      env: { EXPRESSIVE_REGISTERS: 'on' },
    });
    const ferniRes = planComedicBeat(PUNCHLINE, {
      personaId: 'ferni',
      playfulGate: OPEN_GATE,
      env: { EXPRESSIVE_REGISTERS: 'on' },
    });
    const nateRes = planComedicBeat(PUNCHLINE, {
      personaId: 'nate',
      playfulGate: OPEN_GATE,
      env: { EXPRESSIVE_REGISTERS: 'on' },
    });
    const mayaRes = planComedicBeat(PUNCHLINE, {
      personaId: 'maya',
      playfulGate: OPEN_GATE,
      env: { EXPRESSIVE_REGISTERS: 'on' },
    });
    expect(Number(alexRes.event?.params.personaWeight)).toBeGreaterThan(
      Number(mayaRes.event?.params.personaWeight)
    );
    expect(Number(ferniRes.event?.params.personaWeight)).toBeGreaterThan(
      Number(mayaRes.event?.params.personaWeight)
    );
    expect(Number(nateRes.event?.params.personaWeight)).toBeGreaterThan(
      Number(mayaRes.event?.params.personaWeight)
    );

    // Closing clause >= 6 words must not trigger a comedic beat
    const tooLong = planComedicBeat(
      'I planned a quiet evening — then the entire neighborhood decided to throw a parade.',
      {
        personaId: 'alex',
        playfulGate: OPEN_GATE,
        env: { EXPRESSIVE_REGISTERS: 'on' },
      }
    );
    expect(tooLong.event).toBeUndefined();
    expect(tooLong.blockedReason).toBe('no_pivot');

    // planPauses integrates comedic beat cleanly when context passed
    const pauseEvents = planPauses(PUNCHLINE, {
      personaId: 'alex',
      playfulGate: OPEN_GATE,
      env: { EXPRESSIVE_REGISTERS: 'on' },
    });
    expect(pauseEvents.some((e) => e.params.kind === 'comedicBeat')).toBe(true);
  });

  it('admits all 5 curated Sonic 3.6 micro-registers only when verified, allowed, and voice honors tags', async () => {
    const processor = getSSMLProcessor();
    for (const reg of MICRO_REGISTERS) {
      expect(isExpressiveMicroRegister(reg)).toBe(true);
      expect(processor.parse(`<emotion value="${reg}"/>hi`).prosody.emotion).toBe(reg);

      const d = decideEmotion({
        openingText: 'Well, that took an unexpected turn.',
        verifiedIntent: reg,
        playfulGate: OPEN_GATE,
        voiceId: STOCK_VOICE,
        env: { EXPRESSIVE_REGISTERS: 'on' },
      });
      expect(d).toEqual({ emotion: reg, source: 'micro_register' });

      const { pushes, summary } = await runDirected({
        text: 'Well, that took an unexpected turn.',
        env: { SPEECH_DIRECTOR: 'live', EXPRESSIVE_REGISTERS: 'on' },
        turnContext: { turnNumber: 1, playfulGate: OPEN_GATE, verifiedEmotionIntent: reg },
      });
      expect(summary.emotion).toBe(reg);
      expect(summary.emotionSource).toBe('micro_register');
      expect(pushes[0]).toContain(`<emotion value="${reg}"/>`);
    }

    // Non-curated tags are rejected even when flag and gate are on
    for (const bad of ['angry', 'panicked', 'sarcastic', 'excited']) {
      const d = decideEmotion({
        openingText: 'Well, that took an unexpected turn.',
        verifiedIntent: bad,
        playfulGate: OPEN_GATE,
        voiceId: STOCK_VOICE,
        env: { EXPRESSIVE_REGISTERS: 'on' },
      });
      expect(d.source).not.toBe('micro_register');
      expect(d.emotion).not.toBe(bad);
    }
  });

  it('Adversarial 1 (Heavy/Crisis Suppression): 0ms beat delay & 0 micro-register tags when gate fails', async () => {
    const blockedGates: ReadonlyArray<PlayfulGateSnapshot | null | undefined> = [
      undefined,
      { state: 'watch', sessionPlayfulness: 'unfiltered' },
      { state: 'elevated', sessionPlayfulness: 'unfiltered' },
      { state: 'acute', sessionPlayfulness: 'unfiltered' },
      { state: 'none', heavyCallSticky: true, sessionPlayfulness: 'unfiltered' },
      { state: 'none', suppressPlayfulSounds: true, sessionPlayfulness: 'lively' },
      { state: 'none', sessionPlayfulness: 'quiet' },
    ];
    for (const [idx, playfulGate] of blockedGates.entries()) {
      for (const intent of ['mysterious', 'ironic'] as const) {
        const replyId = `r-adv1-${idx}-${intent}`;
        const { pushes, summary, plan } = await runDirected({
          text: PUNCHLINE,
          replyId,
          env: { SPEECH_DIRECTOR: 'live', EXPRESSIVE_REGISTERS: 'on' },
          turnContext: { turnNumber: 1, playfulGate, verifiedEmotionIntent: intent },
        });
        const beats = plan.segments
          .flatMap((s) => s.rustEvents)
          .filter((e) => e.params.kind === 'comedicBeat');
        expect(beats).toHaveLength(0);
        expect(takeReplyAudioPlan('expr-sess', replyId)?.comedicBeat).toBeUndefined();
        expect(summary.emotionSource).not.toBe('micro_register');
        expect(pushes.join('')).not.toContain(`<emotion value="${intent}"/>`);
      }
    }
  });

  it('Adversarial 3 (Cadence Ceiling): 3 punchlines in 5 turns -> max 2 beats/call and never < 4 turns apart', async () => {
    const sessions = new DirectorSessions();
    const env = { SPEECH_DIRECTOR: 'live', EXPRESSIVE_REGISTERS: 'on' };
    const firedTurns: number[] = [];

    // 3 punchlines across turns 1, 3, 5, plus a 4th punchline on turn 10
    for (const [turnNumber, personaId] of [
      [1, 'alex'],
      [3, 'ferni'],
      [5, 'nate'],
      [10, 'alex'],
    ] as const) {
      const { plan } = await runDirected({
        text: `Attempt ${turnNumber} for a smooth day — total plot twist.`,
        personaId,
        sessions,
        env,
        turnContext: { turnNumber, playfulGate: OPEN_GATE },
      });
      const hasBeat = plan.segments
        .flatMap((s) => s.rustEvents)
        .some((e) => e.params.kind === 'comedicBeat');
      if (hasBeat) firedTurns.push(turnNumber);
    }

    // Turn 1 fires (#1), Turn 3 blocked (gap 2 < 4), Turn 5 fires (#2, gap 4 >= 4), Turn 10 blocked (cap 2/call)
    expect(firedTurns).toEqual([1, 5]);
    expect(firedTurns.length).toBeLessThanOrEqual(2);
    expect(firedTurns[1] - firedTurns[0]).toBeGreaterThanOrEqual(4);
  });

  it('Adversarial 4 (PVC Safety): micro-registers never leak onto voices that disallow emotion tags', async () => {
    for (const reg of MICRO_REGISTERS) {
      const d = decideEmotion({
        openingText: 'Well, that took an unexpected turn.',
        verifiedIntent: reg,
        playfulGate: OPEN_GATE,
        voiceId: LESTER_PRO_V3_VOICE_ID,
        env: { EXPRESSIVE_REGISTERS: 'on' },
      });
      expect(d.source).not.toBe('micro_register');
      expect(d.emotion).not.toBe(reg);

      const { pushes, summary } = await runDirected({
        text: 'Well, that took an unexpected turn.',
        voiceId: LESTER_PRO_V3_VOICE_ID,
        env: { SPEECH_DIRECTOR: 'live', EXPRESSIVE_REGISTERS: 'on' },
        turnContext: { turnNumber: 1, playfulGate: OPEN_GATE, verifiedEmotionIntent: reg },
      });
      expect(summary.emotionSource).not.toBe('micro_register');
      expect(summary.tagsStripped).toBe(true);
      expect(pushes.join('')).not.toMatch(/<emotion\b/);
    }
  });
});
