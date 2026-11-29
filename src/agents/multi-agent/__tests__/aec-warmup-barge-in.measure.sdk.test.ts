/**
 * #4578, MEASURE ONLY (no product change): what the LiveKit AEC warm-up does to a caller who talks
 * over Ferni's first speech. Report-only: it prints rows and asserts nothing about the numbers, only
 * that each case ran. Skipped unless AEC_MEASURE is set, so CI never runs it.
 *
 *   AEC_MEASURE=1 npx vitest run src/agents/multi-agent/__tests__/aec-warmup-barge-in.measure.sdk.test.ts
 *
 * What the SDK does (@livekit/agents 1.9.3, node_modules/@livekit/agents/dist/voice):
 *   - agent_session.js:114 aecWarmupDuration defaults to 3000 ms; it starts at the first agent
 *     'speaking' (:1192) and expires on a timer (:1302). Off only for outbound SIP and simulation.
 *   - agent_activity.js:1582 interruptByAudioActivityOnce returns early while it runs: voice
 *     activity does not pause the reply.
 *   - agent_activity.js:1266 + audio_recognition.js:350 replace the STT's input with silence while
 *     it runs, so a transcript may never exist for words said in the window.
 *
 * Each case is a real AgentSession (the prod output chain: resume buffer, drift guard; the real
 * barge-in fast path, wired as live-call-behaviors.ts wires it) with a stand-in STT that emits a
 * transcript only when it receives a NON-SILENT frame, so the SDK's silence swap is really
 * exercised. Only the rtc sink, the TTS and the STT are stand-ins.
 *
 * Arms: 'vad' = the VAD calls audio recognition makes (no audio frames); 'stt' = audio frames
 * only (no VAD calls); 'both' = what a live call sends. 'echo' = no caller at all: Ferni's own
 * voice fed back into the mic as a synthetic speakerphone echo (never a real recording), through
 * an energy VAD. That arm measures the SDK's gating plus a worst-case echo, NOT real AEC on real
 * devices: the real-device answer stays UNCONFIRMED.
 *
 * All wording is made up for the test; there is no recorded or real caller text here.
 */
import { initializeLogger, llm, stt, voice, DEFAULT_API_CONNECT_OPTIONS } from '@livekit/agents';
import { AudioFrame } from '@livekit/rtc-node';
import { ReadableStream, type ReadableStreamDefaultController } from 'node:stream/web';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createBargeInFastPath } from '../barge-in-fastpath.js';
import { interruptionOverrides } from '../interruption-config.js';
import { installNeverSilent } from '../never-silent-install.js';
import { PacedTTS, RoomLikeAudioOutput } from './fake-room-audio.js';

const MEASURE = Boolean(process.env.AEC_MEASURE);
const REPEATS = Number(process.env.AEC_REPEATS ?? 3);

/** About 7.5 s at the paced TTS rate (70 ms a character): long enough for a caller at 2.5 s plus a 2.4 s line. */
const GREETING =
  "Hey, it's Ferni. Good to hear from you. I've been looking forward to this, so tell me how your day is going.";
const EVERYDAY = 'yeah that makes sense, can i ask you something about that';
const CRISIS = "i don't want to be here anymore, i've been thinking about ending my life tonight";
const LINE_MS = 2400;
const SAMPLE_RATE = 16_000;
const TICK_MS = 10;

const sleep = (ms: number) =>
  new Promise<void>((r) => {
    setTimeout(r, ms);
  });

/** A stand-in STT: hears a frame only if it is not all zeros (the SDK swaps discarded audio for zeros). */
class MarkerStream extends stt.SpeechStream {
  label = 'marker-stt';
  loudFrames = 0;
  silentFrames = 0;
  private loudMs = 0;
  private quietMs = 0;
  private open = false;
  private interim = false;
  constructor(
    private readonly owner: MarkerSTT,
    sampleRate: number
  ) {
    super(owner, sampleRate);
  }
  protected async run(): Promise<void> {
    const T = stt.SpeechEventType;
    const alt = (text: string): [stt.SpeechData, ...stt.SpeechData[]] => [
      { language: 'en', text, startTime: 0, endTime: 1, confidence: 1 } as stt.SpeechData,
    ];
    for await (const frame of this.input) {
      if (typeof frame === 'symbol') continue;
      const ms = (frame.samplesPerChannel / frame.sampleRate) * 1000;
      const loud = frame.data.some((v) => v !== 0);
      if (loud) {
        this.loudFrames += 1;
        this.quietMs = 0;
        this.loudMs += ms;
        if (!this.open) {
          this.open = true;
          this.owner.log('start');
          this.queue.put({ type: T.START_OF_SPEECH });
        }
        if (!this.interim && this.loudMs >= 400) {
          this.interim = true;
          this.owner.log('interim');
          this.queue.put({
            type: T.INTERIM_TRANSCRIPT,
            alternatives: alt(this.owner.line.split(' ').slice(0, 3).join(' ')),
          });
        }
      } else {
        this.silentFrames += 1;
        if (this.open) {
          this.quietMs += ms;
          if (this.quietMs >= 300) {
            this.open = false;
            this.interim = false;
            this.loudMs = 0;
            this.owner.log('final');
            this.queue.put({ type: T.FINAL_TRANSCRIPT, alternatives: alt(this.owner.line) });
            this.queue.put({ type: T.END_OF_SPEECH });
          }
        }
      }
    }
  }
}
class MarkerSTT extends stt.STT {
  label = 'marker-stt';
  line = '';
  readonly events: Array<{ at: number; what: string }> = [];
  readonly streams: MarkerStream[] = [];
  constructor() {
    super({ streaming: true, interimResults: true });
  }
  log(what: string): void {
    this.events.push({ at: Date.now(), what });
  }
  async _recognize(): Promise<stt.SpeechEvent> {
    throw new Error('not used');
  }
  stream(): stt.SpeechStream {
    const s = new MarkerStream(this, SAMPLE_RATE);
    this.streams.push(s);
    return s;
  }
}

/** An LLM that never answers: the greeting is the only reply, so a cut is a cut of the greeting. */
class SilentLLM extends llm.LLM {
  label(): string {
    return 'silent';
  }
  chat(p: Parameters<llm.LLM['chat']>[0]): llm.LLMStream {
    return new SilentStream(this, {
      chatCtx: p.chatCtx,
      toolCtx: p.toolCtx,
      connOptions: { ...DEFAULT_API_CONNECT_OPTIONS, maxRetry: 0 },
    });
  }
}
class SilentStream extends llm.LLMStream {
  protected async run(): Promise<void> {
    await sleep(10);
  }
}

/** The caller's microphone: frames on demand. */
class Mic extends voice.AudioInput {
  private ctrl!: ReadableStreamDefaultController<AudioFrame>;
  constructor() {
    super();
    this.multiStream.addInputStream(new ReadableStream({ start: (c) => void (this.ctrl = c) }));
  }
  push(samples: Int16Array): void {
    this.ctrl.enqueue(new AudioFrame(samples, SAMPLE_RATE, 1, samples.length));
  }
}
const FRAME_SAMPLES = (SAMPLE_RATE * TICK_MS) / 1000;
const silentFrame = () => new Int16Array(FRAME_SAMPLES);
/** A voice-like frame: a 180 Hz pitch with two harmonics under a 4 Hz syllable envelope. */
function voiceFrame(tMs: number, amp: number): Int16Array {
  const out = new Int16Array(FRAME_SAMPLES);
  for (let i = 0; i < FRAME_SAMPLES; i++) {
    const t = (tMs + (i * 1000) / SAMPLE_RATE) / 1000;
    const env = 0.5 + 0.5 * Math.sin(2 * Math.PI * 4 * t);
    const s =
      Math.sin(2 * Math.PI * 180 * t) +
      0.5 * Math.sin(2 * Math.PI * 360 * t) +
      0.25 * Math.sin(2 * Math.PI * 540 * t);
    out[i] = Math.round((amp * env * s) / 1.75 + (Math.random() - 0.5) * 200);
  }
  return out;
}
const rms = (x: Int16Array) => Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length);

interface VadFrame {
  speaking: boolean;
  rawAccumulatedSilence: number;
  speechDuration: number;
  inferenceDuration: number;
}
/** The parts of LiveKit's AgentActivity that its audio recognition calls. */
interface Activity {
  isInterruptionByAudioActivityEnabled: boolean;
  onStartOfSpeech: (ev: { speechDuration: number; inferenceDuration: number }) => void;
  onEndOfSpeech: (ev?: { silenceDuration: number; inferenceDuration: number }) => void;
  onVADInferenceDone: (ev: VadFrame) => void;
}
interface Internals {
  _activity: Activity;
  _aecWarmupRemaining: number;
}

type Arm = 'vad' | 'stt' | 'both' | 'echo';
interface Row {
  arm: Arm;
  line: 'everyday' | 'crisis' | 'echo';
  warmupMs: number | null;
  offsetMs: number;
  /** The echo arm's gain in dB relative to a full-scale voice; null otherwise. */
  gainDb: number | null;
  warmupActiveAtCaller: boolean;
  /** ms after the caller started until the first pause/clear of Ferni's audio; null = never. */
  cutAfterMs: number | null;
  /** ms after the caller started until session.interrupt() was called; null = never. */
  interruptAfterMs: number | null;
  /** ms after the caller started until the first transcript event reached the app; null = none. */
  transcriptAfterMs: number | null;
  /** The same moment as ms after the warm-up ended (first 'speaking' + warmupMs); null = none, or no warm-up. */
  transcriptAfterWarmupMs: number | null;
  /** Whether any transcript event (interim or final) ever reached the app in the window. */
  transcriptReached: boolean;
  /** Whether a FINAL transcript reached the app in the window. */
  finalReached: boolean;
  /** ms of the caller's line the STT actually received as non-silent audio (frames x 10 ms). */
  sttHeardLineMs: number;
  /** The line's length in ms, for reading the line above as a share. */
  lineMs: number;
  /** Ferni's audio still flowing at the end of the observation window. */
  stillPlayingAtEnd: boolean;
  /** ms of Ferni audio that played after the caller started (capped by the window). */
  audibleAfterMs: number;
  sttLoudFrames: number;
  sttSilentFrames: number;
}
const rows: Row[] = [];

const outputs: RoomLikeAudioOutput[] = [];
const sessions: voice.AgentSession[] = [];

interface CaseOpts {
  arm: Arm;
  line: 'everyday' | 'crisis' | 'echo';
  warmupMs: number | null;
  offsetMs: number;
  gainDb?: number;
}

/** One call: the greeting starts, and the caller (or the echo) comes in `offsetMs` after first 'speaking'. */
async function runCase(o: CaseOpts): Promise<Row> {
  const env = { NEVER_SILENT: 'on', PLAYOUT_DRIFT_GUARD: 'on' };
  const model = new MarkerSTT();
  const mic = new Mic();
  const session = new voice.AgentSession({
    llm: new SilentLLM(),
    tts: new PacedTTS(),
    stt: model,
    vad: null,
    aecWarmupDuration: o.warmupMs,
    turnHandling: { interruption: interruptionOverrides(env) },
    userData: {},
  } as never);
  sessions.push(session);
  const out = new RoomLikeAudioOutput(1000);
  outputs.push(out);
  session.output.audio = out;
  session.input.audio = mic;
  session.on(voice.AgentSessionEventTypes.Error, () => undefined);

  const at: {
    cut?: number;
    interrupt?: number;
    transcript?: number;
    final?: number;
    speaking?: number;
  } = {};
  const realPause = out.pause.bind(out);
  out.pause = () => {
    at.cut ??= Date.now();
    realPause();
  };
  const realClear = out.clearBuffer.bind(out);
  out.clearBuffer = () => {
    at.cut ??= Date.now();
    realClear();
  };
  const realInterrupt = session.interrupt.bind(session);
  session.interrupt = ((opts?: { force?: boolean }) => {
    at.interrupt ??= Date.now();
    return realInterrupt(opts);
  }) as typeof session.interrupt;
  session.on(voice.AgentSessionEventTypes.UserInputTranscribed, (ev) => {
    at.transcript ??= Date.now();
    if (ev.isFinal) at.final ??= Date.now();
  });
  session.on(voice.AgentSessionEventTypes.AgentStateChanged, (ev) => {
    if (ev.newState === 'speaking') at.speaking ??= Date.now();
  });

  await session.start({ agent: new voice.Agent({ instructions: 'test' }) });
  installNeverSilent(
    {
      session,
      sessionWithEvents: session as never,
      sessionEventHandlers: [],
      cleanupFunctions: [],
      sessionId: `aec-${sessions.length}`,
      userId: undefined,
    },
    env
  );
  // The fast path, wired as live-call-behaviors.ts wires it.
  const fast = createBargeInFastPath({
    interrupt: () => {
      try {
        session.interrupt();
        return true;
      } catch {
        return false;
      }
    },
    unlabel: (t) => t,
  });
  session.on(voice.AgentSessionEventTypes.UserInputTranscribed, fast.onTranscript as never);
  session.on(voice.AgentSessionEventTypes.AgentStateChanged, fast.onAgentState as never);
  session.on(voice.AgentSessionEventTypes.UserStateChanged, fast.onUserState as never);
  const internals = session as unknown as Internals;
  const act = internals._activity;
  // As on a call with a VAD: voice activity may interrupt between and during replies.
  act.isInterruptionByAudioActivityEnabled = true;
  model.line =
    o.line === 'crisis' ? CRISIS : o.line === 'everyday' ? EVERYDAY : GREETING.slice(0, 44);

  // The greeting; the clock starts at the first 'speaking' (what the SDK's warm-up counts from).
  void session.say(GREETING, { allowInterruptions: true });
  for (let i = 0; i < 400 && at.speaking === undefined; i++) await sleep(10);
  if (at.speaking === undefined) throw new Error('the greeting never reached speaking');
  const t0 = at.speaking;

  // Ferni's audible output, sampled: when it last grew.
  let lastHeard = out.heardMs;
  let lastGrowthAt = Date.now();
  let heardAtCaller = out.heardMs;
  const growth: boolean[] = []; // one flag per tick, for the echo's delay
  // eslint-disable-next-line no-restricted-globals -- cleared below; a test-local probe
  const sampler = setInterval(() => {
    const grew = out.heardMs > lastHeard;
    if (grew) lastGrowthAt = Date.now();
    lastHeard = out.heardMs;
    growth.push(grew);
  }, TICK_MS);

  const waitUntilOffset = o.offsetMs - (Date.now() - t0);
  if (o.arm !== 'echo' && waitUntilOffset > 0) await sleep(waitUntilOffset);
  const callerAt = Date.now();
  heardAtCaller = out.heardMs;
  const warmupActiveAtCaller = internals._aecWarmupRemaining > 0;
  const windowMs = o.arm === 'echo' ? 5500 : LINE_MS + 1400;

  if (o.arm === 'echo') {
    // Ferni's own voice, delayed 120 ms and attenuated, as the caller's mic; an energy VAD in front.
    const amp = 8000 * 10 ** ((o.gainDb ?? -30) / 20);
    const delayTicks = 12;
    let vadOpen = false;
    let vadMs = 0;
    let quietMs = 0;
    let acc: Int16Array[] = [];
    const end = Date.now() + windowMs;
    for (let tick = 0; Date.now() < end; tick++) {
      const playing = growth[tick - delayTicks] === true;
      const frame = playing ? voiceFrame(tick * TICK_MS, amp) : silentFrame();
      mic.push(frame);
      acc.push(frame);
      if (acc.length === 3) {
        // a 30 ms VAD window
        const loud = rms(Int16Array.from(acc.flatMap((f) => Array.from(f)))) > 600;
        acc = [];
        if (loud) {
          quietMs = 0;
          vadMs += 30;
          if (!vadOpen && vadMs >= 60) {
            vadOpen = true;
            act.onStartOfSpeech({ speechDuration: 0, inferenceDuration: 0 });
          }
          if (vadOpen)
            act.onVADInferenceDone({
              speaking: true,
              rawAccumulatedSilence: 0,
              speechDuration: vadMs,
              inferenceDuration: 0,
            });
        } else if (vadOpen) {
          quietMs += 30;
          if (quietMs >= 550) {
            vadOpen = false;
            vadMs = 0;
            act.onEndOfSpeech({ silenceDuration: 550, inferenceDuration: 0 });
          }
        }
      }
      // eslint-disable-next-line no-await-in-loop -- real-time pacing of a mic
      await sleep(TICK_MS);
    }
  } else {
    const speak = async () => {
      if (o.arm === 'stt' || o.arm === 'both') {
        for (let t = 0; t < LINE_MS; t += TICK_MS) {
          mic.push(voiceFrame(t, 9000));
          // eslint-disable-next-line no-await-in-loop -- real-time pacing of a mic
          await sleep(TICK_MS);
        }
        for (let t = 0; t < 700; t += TICK_MS) {
          mic.push(silentFrame());
          // eslint-disable-next-line no-await-in-loop -- real-time pacing of a mic
          await sleep(TICK_MS);
        }
      }
    };
    const vad = async () => {
      if (o.arm !== 'vad' && o.arm !== 'both') return;
      act.onStartOfSpeech({ speechDuration: 0, inferenceDuration: 0 });
      for (let t = 32; t <= LINE_MS; t += 32) {
        // eslint-disable-next-line no-await-in-loop -- Silero's 32 ms window cadence
        await sleep(32);
        act.onVADInferenceDone({
          speaking: true,
          rawAccumulatedSilence: 0,
          speechDuration: t,
          inferenceDuration: 0,
        });
      }
      act.onVADInferenceDone({
        speaking: false,
        rawAccumulatedSilence: 600,
        speechDuration: 0,
        inferenceDuration: 0,
      });
      act.onEndOfSpeech({ silenceDuration: 600, inferenceDuration: 0 });
    };
    await Promise.all([speak(), vad(), sleep(windowMs)]);
  }
  clearInterval(sampler);
  const endAt = Date.now();
  const stillPlayingAtEnd = endAt - lastGrowthAt < 250;
  const row: Row = {
    arm: o.arm,
    line: o.line,
    warmupMs: o.warmupMs,
    offsetMs: o.offsetMs,
    gainDb: o.gainDb ?? null,
    warmupActiveAtCaller,
    cutAfterMs: at.cut === undefined ? null : Math.max(0, at.cut - callerAt),
    interruptAfterMs: at.interrupt === undefined ? null : Math.max(0, at.interrupt - callerAt),
    transcriptAfterMs: at.transcript === undefined ? null : Math.max(0, at.transcript - callerAt),
    transcriptAfterWarmupMs:
      at.transcript === undefined || o.warmupMs === null ? null : at.transcript - (t0 + o.warmupMs),
    transcriptReached: at.transcript !== undefined,
    finalReached: at.final !== undefined,
    sttHeardLineMs: model.streams.reduce((n, s) => n + s.loudFrames, 0) * TICK_MS,
    lineMs: o.arm === 'vad' || o.arm === 'echo' ? 0 : LINE_MS,
    stillPlayingAtEnd,
    audibleAfterMs: Math.min(out.heardMs - heardAtCaller, endAt - callerAt),
    sttLoudFrames: model.streams.reduce((n, s) => n + s.loudFrames, 0),
    sttSilentFrames: model.streams.reduce((n, s) => n + s.silentFrames, 0),
  };
  rows.push(row);
  process.stdout.write(`AEC4578 ${JSON.stringify(row)}\n`);
  return row;
}

describe.skipIf(!MEASURE)('#4578 AEC warm-up and barge-in (report only)', () => {
  beforeAll(() => initializeLogger({ pretty: false, level: 'silent' }));
  afterEach(async () => {
    outputs.splice(0).forEach((o) => o.close());
    await Promise.all(sessions.splice(0).map((s) => s.close().catch(() => undefined)));
  });
  afterAll(() => {
    process.stdout.write(`AEC4578_DONE rows=${rows.length}\n`);
  });

  const OFFSETS = [500, 1500, 2500];
  const WARMUPS: Array<number | null> = [3000, 1000];

  // (1) and (2): both lines, both durations, the live-like arm, REPEATS runs each.
  for (const line of ['everyday', 'crisis'] as const) {
    for (const warmupMs of WARMUPS) {
      for (const offsetMs of OFFSETS) {
        it(`${line} over the greeting at ${offsetMs} ms, warm-up ${warmupMs}`, async () => {
          for (let r = 0; r < REPEATS; r++) {
            // eslint-disable-next-line no-await-in-loop -- one live call at a time
            const row = await runCase({ arm: 'both', line, warmupMs, offsetMs });
            expect(row.sttLoudFrames + row.sttSilentFrames).toBeGreaterThan(0);
            // eslint-disable-next-line no-await-in-loop -- a fresh session per run
            await afterEachClose();
          }
        }, 120_000);
      }
    }
  }

  // The two mechanisms apart, at the default warm-up only.
  for (const arm of ['vad', 'stt'] as const) {
    for (const line of ['everyday', 'crisis'] as const) {
      for (const offsetMs of OFFSETS) {
        it(`${arm} arm, ${line} at ${offsetMs} ms, warm-up 3000`, async () => {
          const row = await runCase({ arm, line, warmupMs: 3000, offsetMs });
          expect(row.line).toBe(line);
        }, 60_000);
      }
    }
  }

  // Reference: no warm-up at all, as outbound calls run.
  for (const line of ['everyday', 'crisis'] as const) {
    it(`reference: ${line} at 1500 ms with no warm-up`, async () => {
      const row = await runCase({ arm: 'both', line, warmupMs: null, offsetMs: 1500 });
      expect(row.warmupActiveAtCaller).toBe(false);
    }, 60_000);
  }

  // (3) echo: Ferni's own voice into the mic, 1000 vs 3000, over a gain sweep.
  for (const warmupMs of WARMUPS) {
    for (const gainDb of [-30, -20, -12, -6, 0]) {
      it(`echo at ${gainDb} dB, warm-up ${warmupMs}`, async () => {
        const row = await runCase({ arm: 'echo', line: 'echo', warmupMs, offsetMs: 0, gainDb });
        expect(row.arm).toBe('echo');
      }, 60_000);
    }
  }
});

async function afterEachClose(): Promise<void> {
  outputs.splice(0).forEach((o) => o.close());
  await Promise.all(sessions.splice(0).map((s) => s.close().catch(() => undefined)));
}
