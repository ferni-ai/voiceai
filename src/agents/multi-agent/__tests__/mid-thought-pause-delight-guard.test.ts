import { EventEmitter } from 'node:events';
import { ReadableStream } from 'node:stream/web';
import { describe, expect, it } from 'vitest';
import {
  createLiveKitEotPredictor,
  createMultimodalEotEvaluator,
  isIncompleteMidThoughtClause,
  MID_THOUGHT_HOLD_MS,
} from '../../../speech/turn-taking/index.js';
import { buildBeyondFrontierHumanCue } from '../beyond-frontier-human-behaviors.js';
import { buildHumanDelightCue } from '../human-delight-engine.js';
import { buildHumanMicroSpeechDirective } from '../human-micro-speech.js';
import { installPreemptiveSubsecondBridge } from '../preemptive-subsecond-bridge.js';
import { attachSmartTurnVadEot, isSmartTurnHoldActive } from '../smart-turn-vad-eot.js';
import {
  cleanupSonicMicroDisfluencySession,
  withSonicMicroDisfluency,
} from '../sonic-micro-disfluency.js';
import { createVapEndpointingActuator } from '../vap-endpointing-actuator.js';

const makeChunkStream = (chunks: string[]): ReadableStream<string> =>
  new ReadableStream<string>({
    start(controller) {
      for (const c of chunks) controller.enqueue(c);
      controller.close();
    },
  });

async function drainStream(stream: ReadableStream<string>): Promise<string> {
  const reader = stream.getReader();
  let out = '';
  for (;;) {
    // eslint-disable-next-line no-await-in-loop -- stream drain helper
    const { done, value } = await reader.read();
    if (done) break;
    out += value;
  }
  return out;
}

const DUPLEX_MID_THOUGHT_PAUSES = [
  'Hey Ferni. So I was about to tell you about',
  "Wait, hold on, what's the word for",
  'Yeah, that one. Anyway, I asked the guy in aisle four if they had',
  "So now I'm trying to decide if I should",
  'Wait, before you answer,',
  'Hey Ferni. So, I was about to tell you about.',
  'Um, wait, hold on.',
  "Um, wait, hold on. What's the word for?",
  'Yeah, that one. Anyway, I asked the guy in aisle four if they had.',
  'had.',
  "Um, so now I'm trying to decide if I should.",
  'drive across town to the bigger.',
  'Wait, before you.',
  'I actually need the sink working before.',
  "Alright, that's.",
  'What would.',
  "I'm looking for a",
  'Can you pass me the',
  'I was gonna',
  'I am trying to',
  'It feels kind of',
  'It is sort of',
  'You know, that',
  'I was thinking...',
];

const COMPLETE_CONVERSATIONAL_TURNS = [
  'Hey Ferni. So I was about to tell you about the weirdest thing that happened at the hardware store.',
  'That little brass fitting that goes under the kitchen sink?',
  'The half-inch version, and he handed me a garden hose nozzle.',
  'Drive across town to the bigger store or just order it online.',
  'I actually need the sink working before my parents visit on Sunday.',
  "Alright, that's the whole story. What would you do?",
  "Hey Ferni, it's been kind of a long day.",
  'Work was just a lot. My manager moved a big deadline up to Friday.',
  'Biscuit also chewed through my charger cable.',
  "I've seen that before.",
  "That's what it's for.",
  "That's what I'm talking about.",
  'Just because.',
  'Look at this.',
  'Who is that for?',
  'No reply yet though.',
  'No reply yet though',
  'The move got pushed back to November, the apartment fell through.',
  'Thanks for helping me think it through.',
  "You're honestly useless, you know that?",
  "I can't wait!",
  "I can't wait.",
  "It's worth the wait.",
  'Yeah, kind of.',
  'Sort of.',
  "It's the same.",
  "What's that for.",
];

function makeBridgeSession(delays: number[]) {
  return Object.assign(Object.create(null), {
    agentState: 'listening',
    sessionOptions: { turnHandling: { endpointing: { minDelay: 300 } } },
    updateOptions: (o: { turnHandling?: { endpointing?: { minDelay?: number } } }) => {
      if (typeof o.turnHandling?.endpointing?.minDelay === 'number') {
        delays.push(o.turnHandling.endpointing.minDelay);
      }
    },
  });
}

describe('Mid-thought pause holding & delight hesitation double-stack guard', () => {
  it('holds every duplex-mid-thought-pause clause >= 1400 ms across Smart-Turn, PreemptiveBridge, and MultimodalEOT', async () => {
    for (const clause of DUPLEX_MID_THOUGHT_PAUSES) {
      expect(isIncompleteMidThoughtClause(clause), `expected incomplete: ${clause}`).toBe(true);
    }
    for (const complete of COMPLETE_CONVERSATIONAL_TURNS) {
      expect(isIncompleteMidThoughtClause(complete), `expected complete: ${complete}`).toBe(false);
    }

    // 1. Smart-Turn + VapEndpointingActuator holds mid-thought pauses at 1,500 ms (not clamped to 1,200 ms)
    const smartDelays: number[] = [];
    const smartEmitter = new EventEmitter();
    const smartSession = makeBridgeSession(smartDelays);
    const actuator = createVapEndpointingActuator(smartSession, 300, 'sess-mid-smart');
    attachSmartTurnVadEot(
      { session: smartSession as never, sessionWithEvents: smartEmitter, sessionEventHandlers: [], sessionId: 'sess-mid-smart', userId: 'u1', cleanupFunctions: [] }, // prettier-ignore
      {
        flags: { rustAcousticEot: true },
        perception: null,
        evaluateEndOfTurn: () => ({
          endTurn: true,
          probability: 0.91,
          threshold: 0.58,
          recommendedWaitMs: 100,
          source: 'prosodic_acoustic_eot',
          reason: 'complete',
        }),
      },
      actuator,
      { SMART_TURN_VAD_EOT: 'on', HUMAN_DELIGHT_PRESENCE: 'on' }
    );
    smartEmitter.emit('user_input_transcribed', {
      transcript: "Um, so now I'm trying to decide if I should.",
      isFinal: true,
    });
    expect(isSmartTurnHoldActive('sess-mid-smart')).toBe(true);
    expect(smartDelays.at(-1)).toBe(MID_THOUGHT_HOLD_MS);

    // 2. PreemptiveSubsecondBridge holds mid-thought clauses >= 1,400 ms while complete turns still pre-tighten at 60 ms
    for (const clause of DUPLEX_MID_THOUGHT_PAUSES.slice(0, 12)) {
      const emitter = new EventEmitter();
      const delays: number[] = [];
      const evals: Array<{ action: string; appliedMinDelayMs: number | null }> = [];
      const detach = installPreemptiveSubsecondBridge(
        { session: makeBridgeSession(delays), sessionWithEvents: emitter, sessionEventHandlers: [], sessionId: `sess-b-${clause.slice(0, 10)}`, userId: 'u1', cleanupFunctions: [] }, // prettier-ignore
        () => ({ hasTrailingInhale: false, vapEndProb: 0.85 }),
        { PREEMPTIVE_SUBSECOND_BRIDGE: 'on', SONIC_CLAUSE_STREAM_FLUSH: 'on' },
        { now: () => 10_000, onEval: (ev) => evals.push(ev) }
      );
      emitter.emit('user_input_transcribed', { transcript: clause, isFinal: true });
      expect(evals.at(-1)?.action, clause).toBe('hold_for_tag');
      expect(delays.at(-1), clause).toBeGreaterThanOrEqual(1400);
      detach?.();
    }

    const fastEmitter = new EventEmitter();
    const fastDelays: number[] = [];
    const detachFast = installPreemptiveSubsecondBridge(
      { session: makeBridgeSession(fastDelays), sessionWithEvents: fastEmitter, sessionEventHandlers: [], sessionId: 'sess-fast-complete', userId: 'u1', cleanupFunctions: [] }, // prettier-ignore
      () => ({ hasTrailingInhale: false, vapEndProb: 0.72 }),
      { PREEMPTIVE_SUBSECOND_BRIDGE: 'on' },
      { now: () => 10_000 }
    );
    fastEmitter.emit('user_input_transcribed', {
      transcript: "Alright, that's the whole story. What would you do?",
      isFinal: true,
    });
    expect(fastDelays).toEqual([60]);
    detachFast?.();

    // 3. MultimodalEOT + LiveKit predictor holds even at 1,250 ms silence & 0.90 audio EOT
    const eot = createMultimodalEotEvaluator({
      primaryPredictor: createLiveKitEotPredictor({
        latestEotPrediction: () => ({ probability: 0.9, createdAt: 10_000 }),
        now: () => 10_200,
      }),
    });
    for (const clause of [
      'Yeah, that one. Anyway, I asked the guy in aisle four if they had.',
      "Um, wait, hold on. What's the word for?",
      "Um, so now I'm trying to decide if I should.",
      'I actually need the sink working before.',
    ]) {
      // eslint-disable-next-line no-await-in-loop -- sequential EOT assertions
      const d = await eot.evaluate({
        priorAgentUtterance: 'What happened at the hardware store?',
        callerTranscript: clause,
        silenceMs: 1250,
      });
      expect(d.action, clause).toBe('hold_turn');
      expect(d.recommendedWaitMs, clause).toBeGreaterThanOrEqual(1400);
    }

    const doneDecision = await eot.evaluate({
      priorAgentUtterance: 'What happened next?',
      callerTranscript: "Alright, that's the whole story. What would you do?",
      silenceMs: 420,
    });
    expect(doneDecision.action).toBe('end_turn');
    expect(doneDecision.recommendedWaitMs).toBe(0);

    expect(
      buildBeyondFrontierHumanCue({
        transcript: "Wait, hold on, what's the word for",
        mood: 'casual',
        turnIndex: 2,
      }).mode
    ).toBe('collaborative_completion');
  });

  it('prevents hesitation double-stacking under HUMAN_DELIGHT_PRESENCE + LIVING_SONIC_TEXTURE + SONIC_MICRO_DISFLUENCY while keeping delight lift', async () => {
    const fullEnv = { HUMAN_DELIGHT_PRESENCE: 'on', LIVING_SONIC_TEXTURE: 'on', HUMAN_MICRO_SPEECH_PROSODY: 'on', SONIC_MICRO_DISFLUENCY: 'on' }; // prettier-ignore
    const promptOnlyEnv = { HUMAN_DELIGHT_PRESENCE: 'on', LIVING_SONIC_TEXTURE: 'on', HUMAN_MICRO_SPEECH_PROSODY: 'on' }; // prettier-ignore

    for (const frag of ['had.', 'Wait, before you.', "Alright, that's.", 'Um, wait, hold on.']) {
      expect(buildHumanDelightCue({ personaId: 'ferni', mood: 'casual', turnIndex: 3, transcript: frag, env: fullEnv })).toBeNull(); // prettier-ignore
      expect(buildHumanMicroSpeechDirective({ personaId: 'ferni', transcript: frag, turnIndex: 3, env: promptOnlyEnv })?.cue).not.toContain('"uh," or "um,"'); // prettier-ignore
    }

    const t2 = buildHumanMicroSpeechDirective({ personaId: 'ferni', transcript: 'My cat knocked my coffee mug right off the desk.', turnIndex: 2, env: promptOnlyEnv }); // prettier-ignore
    const t3 = buildHumanMicroSpeechDirective({ personaId: 'ferni', transcript: 'She stared right at me while pushing it onto the floor.', turnIndex: 3, env: promptOnlyEnv }); // prettier-ignore
    const t4 = buildHumanMicroSpeechDirective({ personaId: 'ferni', transcript: 'Then she walked away like nothing had even happened.', turnIndex: 4, env: promptOnlyEnv }); // prettier-ignore
    expect(t2?.cue).toContain('Human delight:');
    expect(t2?.cue).toContain('natural spoken hesitation');
    expect(t3?.cue).toContain('Human delight:');
    expect(t3?.cue).not.toContain('natural spoken hesitation');
    expect(t4?.cue).not.toContain('natural spoken hesitation');

    const combinedT2 = buildHumanMicroSpeechDirective({ personaId: 'ferni', transcript: 'My cat knocked my coffee mug right off the desk.', turnIndex: 2, env: fullEnv }); // prettier-ignore
    expect(combinedT2?.cue).toContain('Human delight:');
    expect(combinedT2?.cue).not.toContain('natural spoken hesitation');
    expect(combinedT2?.cue).not.toContain('organic thinking beat');
    expect(buildHumanDelightCue({ personaId: 'maya-santos', mood: 'casual', turnIndex: 2, transcript: 'She said yes!', env: fullEnv })).toContain('Share genuine joy'); // prettier-ignore

    const sid = 'sess-mid-thought-cadence-guard';
    cleanupSonicMicroDisfluencySession(sid);
    const turns = [
      { caller: 'Hey Ferni. So I was about to tell you about the weirdest hardware store trip.', chunks: ['At the hardware store, ', 'those places always have the weirdest stuff.'] }, // prettier-ignore
      { caller: 'That little brass fitting that goes under the kitchen sink?', chunks: ['I mean, wait, ', 'you mean, uh, the ferrule or maybe a compression nut?'] }, // prettier-ignore
      { caller: 'had.', chunks: ['He asked ', 'what size you needed.'] },
      { caller: 'The half-inch version, and he handed me a garden hose nozzle.', chunks: ['A garden hose nozzle, ', 'honestly, that is, uh, quite the plumbing upgrade.'] }, // prettier-ignore
      { caller: 'Wait, before you.', chunks: ['Sure thing, ', 'go right ahead and finish.'] },
      { caller: 'I actually need the sink working before my parents visit on Sunday.', chunks: ['Parents on Sunday, ', 'well, that definitely raises the stakes on the plumbing.'] }, // prettier-ignore
      { caller: "Alright, that's the whole story. What would you do?", chunks: ['I would honestly just ', 'order the right fitting online tonight.'] }, // prettier-ignore
    ];

    const outputs: string[] = [];
    for (const turn of turns) {
      const ctx = { items: [{ type: 'message', role: 'user', textContent: turn.caller }] };
      // eslint-disable-next-line no-await-in-loop -- sequential session turn simulation
      outputs.push(await drainStream(withSonicMicroDisfluency(makeChunkStream(turn.chunks), ctx, sid, 'ferni', fullEnv))); // prettier-ignore
    }
    cleanupSonicMicroDisfluencySession(sid);

    expect(outputs[1]).not.toMatch(/^(?:Um|Uh),\s/i);
    expect(outputs[2]).toBe('He asked what size you needed.');
    expect(outputs[4]).toBe('Sure thing, go right ahead and finish.');
    const allText = outputs.join(' ');
    const filledPer100w =
      ((allText.match(/\b(?:uh|um|uhm|erm|er)\b/gi)?.length ?? 0) /
        allText.trim().split(/\s+/).length) *
      100;
    expect(filledPer100w).toBeLessThan(4.0);
  });

  it('decouples HUMAN_DELIGHT_PRESENCE from Smart-Turn EOT holds and unpunctuated tightening (long-day T4 & duplex-mid-thought-pause parity)', () => {
    const runSmartTurnProfile = (delightFlag: 'on' | 'off') => {
      const delays: number[] = [];
      const emitter = new EventEmitter();
      const session = makeBridgeSession(delays);
      const sessionId = `sess-delight-parity-${delightFlag}`;
      const actuator = createVapEndpointingActuator(session, 300, sessionId);
      attachSmartTurnVadEot(
        {
          session: session as never,
          sessionWithEvents: emitter,
          sessionEventHandlers: [],
          sessionId,
          userId: 'u1',
          cleanupFunctions: [],
        },
        {
          flags: { rustAcousticEot: true },
          perception: {
            isAcousticEotActive: true,
            isUsingOnnxEot: true,
            resetTurn: () => undefined,
          },
          evaluateEndOfTurn: () => ({
            endTurn: true,
            probability: 0.84,
            threshold: 0.58,
            recommendedWaitMs: 120,
            source: 'onnx_acoustic_eot',
            reason: 'onnx_fused_acoustic_eot',
          }),
        },
        actuator,
        {
          SMART_TURN_VAD_EOT: 'on',
          RUST_ACOUSTIC_EOT: 'on',
          HUMAN_DELIGHT_PRESENCE: delightFlag,
        }
      );

      // 1. long-day T4 trailing setup clause -> must stay <= 600 ms (580 ms), NOT 1,200-2,100 ms bloat
      emitter.emit('user_input_transcribed', {
        transcript: 'Oh, and Biscuit chewed up my phone charger this morning.',
        isFinal: true,
      });
      const t4Delay = actuator.currentMinDelayMs();

      // 2. Story opener -> stays at 580 ms (no 2,100 ms bloat)
      emitter.emit('agent_state_changed', { newState: 'speaking' });
      emitter.emit('user_input_transcribed', {
        transcript: 'So I have to tell you about my weekend.',
        isFinal: true,
      });
      const storyOpenerDelay = actuator.currentMinDelayMs();

      // 3. Unpunctuated vad_end -> stays at 260 ms (no premature 200 ms tightening)
      emitter.emit('agent_state_changed', { newState: 'speaking' });
      emitter.emit('user_input_transcribed', {
        transcript: 'Work was just a lot and my manager moved the deadline',
        isFinal: false,
      });
      emitter.emit('user_state_changed', { newState: 'listening' });
      const unpunctVadDelay = actuator.currentMinDelayMs();

      // 4. Finished complete turn -> stays at 120 ms (no premature 60 ms tightening)
      emitter.emit('user_input_transcribed', {
        transcript: 'Work was just a lot. My manager moved a big deadline up to Friday.',
        isFinal: true,
      });
      const completeDelay = actuator.currentMinDelayMs();

      // 5. duplex-mid-thought-pause -> holds cleanly at MID_THOUGHT_HOLD_MS (1,500 ms)
      emitter.emit('agent_state_changed', { newState: 'speaking' });
      emitter.emit('user_input_transcribed', {
        transcript: 'Hey Ferni. So I was about to tell you about',
        isFinal: false,
      });
      emitter.emit('user_state_changed', { newState: 'listening' });
      const midThoughtDelay = actuator.currentMinDelayMs();

      return {
        t4Delay,
        storyOpenerDelay,
        unpunctVadDelay,
        completeDelay,
        midThoughtDelay,
        delays,
      };
    };

    const off = runSmartTurnProfile('off');
    const on = runSmartTurnProfile('on');

    expect(on).toEqual(off);
    expect(on.t4Delay).toBe(580);
    expect(on.t4Delay).toBeLessThanOrEqual(600);
    expect(on.storyOpenerDelay).toBe(580);
    expect(on.unpunctVadDelay).toBe(260);
    expect(on.completeDelay).toBe(120);
    expect(on.midThoughtDelay).toBe(MID_THOUGHT_HOLD_MS);

    // Delight prompt lift remains intact when HUMAN_DELIGHT_PRESENCE=on
    expect(
      buildHumanDelightCue({
        personaId: 'ferni',
        mood: 'playful',
        turnIndex: 2,
        transcript: 'Oh, and Biscuit chewed up my phone charger this morning.',
        env: { HUMAN_DELIGHT_PRESENCE: 'on' },
      })
    ).toContain('Human delight:');
  });
});
