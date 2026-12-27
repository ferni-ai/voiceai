/**
 * Cartesia cascade provider: Cartesia STT -> Gemini text LLM (Vertex) -> Cartesia TTS.
 *
 * The LLM defaults were chosen by measurement (2026-09-27, Vertex global,
 * streaming, voice-length reply): gemini-3.5-flash at MINIMAL thinking gave
 * 0.7-0.9s to first text; LOW gave 1.4-1.9s. The plugin ignores thinkingBudget
 * for Gemini 3, so the level must be set explicitly. These tests pin the
 * defaults so a later edit cannot silently re-enable hidden thinking.
 */
import { llm as lkLlm } from '@livekit/agents';
import * as google from '@livekit/agents-plugin-google';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getProviderIdSync as configProviderId } from '../../../config/model-provider-config.js';
import { clearModelProvider, getProviderIdSync as factoryProviderId } from '../factory.js';
import {
  CartesiaCascadeProvider,
  buildCascadeHedge,
  buildCascadeLLMOptions,
  buildCascadeSTTOptions,
  buildCascadeKeyterms,
  buildFastLane,
  cascadeThinking,
  createProviderSTT,
  logStreamOpens,
} from '../cartesia-cascade.js';
import type { FastLaneLLM } from '../fast-lane.js';

const ENV_KEYS = [
  'CASCADE_LLM_MODEL',
  'CASCADE_LLM_LOCATION',
  'CASCADE_STT_MODEL',
  'CASCADE_STT_KEYTERMS',
  'CASCADE_TURN_DETECTION',
  'VOICE_PIPELINE',
  'GEMINI_BILLING_JOB',
  'STT_AUDIO_DIAGNOSTICS',
];
afterEach(() => {
  for (const k of ENV_KEYS) delete process.env[k];
});

describe('buildCascadeLLMOptions', () => {
  it('defaults to gemini-3.5-flash on Vertex global at MINIMAL thinking', () => {
    const opts = buildCascadeLLMOptions({ GOOGLE_CLOUD_PROJECT: 'proj' });
    expect(opts.model).toBe('gemini-3.5-flash');
    expect(opts.vertexai).toBe(true);
    expect(opts.project).toBe('proj');
    expect(opts.location).toBe('global');
    expect(opts.thinkingConfig).toEqual({ thinkingLevel: 'MINIMAL' });
  });

  it('honours CASCADE_LLM_MODEL and CASCADE_LLM_LOCATION overrides', () => {
    const opts = buildCascadeLLMOptions({
      CASCADE_LLM_MODEL: 'gemini-3.1-flash-lite',
      CASCADE_LLM_LOCATION: 'us-central1',
    });
    expect(opts.model).toBe('gemini-3.1-flash-lite');
    expect(opts.location).toBe('us-central1');
  });
});

describe('cascade thinking level', () => {
  it('uses LOW for gemini-3.8 models, which reject MINIMAL', () => {
    const opts = buildCascadeLLMOptions({ CASCADE_LLM_MODEL: 'gemini-3.8-flash' });
    expect(opts.thinkingConfig).toEqual({ thinkingLevel: 'LOW' });
  });

  it('honours CASCADE_LLM_THINKING', () => {
    const opts = buildCascadeLLMOptions({ CASCADE_LLM_THINKING: 'medium' });
    expect(opts.thinkingConfig).toEqual({ thinkingLevel: 'MEDIUM' });
  });

  // #4230: Neon and Hydrogen answer MINIMAL with a 400 and the stream ends empty.
  it('uses LOW for gemini-4 models, which reject MINIMAL', () => {
    for (const model of ['gemini-4-neon', 'gemini-4-hydrogen', 'gemini-4.1-argon-preview']) {
      expect(buildCascadeLLMOptions({ CASCADE_LLM_MODEL: model }).thinkingConfig).toEqual({
        thinkingLevel: 'LOW',
      });
      expect(cascadeThinking(model, {})).toEqual({ thinkingLevel: 'LOW' });
    }
  });

  it('keeps MINIMAL for every model prod sends today', () => {
    const primary = buildCascadeLLMOptions({});
    const hedge = buildCascadeHedge({});
    const fast = buildFastLane({ CASCADE_FAST_LANE: 'on' }, primary);
    expect(primary.model).toBe('gemini-3.5-flash');
    expect(hedge?.backup.model).toBe('gemini-3.5-flash-lite');
    expect(fast?.options.model).toBe('gemini-3.5-flash-lite');
    for (const thinking of [primary, hedge?.backup, fast?.options].map((o) => o?.thinkingConfig))
      expect(thinking).toEqual({ thinkingLevel: 'MINIMAL' });
    for (const model of ['gemini-3-flash-preview', 'gemini-3.1-flash-lite', 'gemini-40-flash'])
      expect(cascadeThinking(model, {})).toEqual({ thinkingLevel: 'MINIMAL' });
  });

  it('CASCADE_LLM_THINKING still wins over the gemini-4 floor', () => {
    expect(cascadeThinking('gemini-4-neon', { CASCADE_LLM_THINKING: 'high' })).toEqual({
      thinkingLevel: 'HIGH',
    });
  });

  it('turns thinking off with a zero budget on 2.x models, which ignore a level', () => {
    for (const model of ['gemini-2.5-flash', 'gemini-2.5-flash-lite']) {
      expect(buildCascadeLLMOptions({ CASCADE_LLM_MODEL: model }).thinkingConfig).toEqual({
        thinkingBudget: 0,
      });
    }
  });
});

describe('buildCascadeHedge', () => {
  it('hedges gemini-3.5-flash with gemini-3.5-flash-lite after 1.3 s by default', () => {
    const hedge = buildCascadeHedge({ GOOGLE_CLOUD_PROJECT: 'proj' });
    expect(hedge?.hedgeAfterMs).toBe(1300);
    expect(hedge?.backup).toMatchObject({
      model: 'gemini-3.5-flash-lite',
      location: 'global',
      vertexai: true,
    });
  });

  it('gives the reply after a tool result a 500 ms hedge only under LOOKUP_BRIDGE', () => {
    expect(buildCascadeHedge({})?.afterToolHedgeMs).toBeUndefined();
    expect(buildCascadeHedge({ LOOKUP_BRIDGE: 'on' })?.afterToolHedgeMs).toBe(500);
  });

  it('can be turned off, and never hedges a model with itself', () => {
    expect(buildCascadeHedge({ CASCADE_LLM_HEDGE_MS: 'off' })).toBeNull();
    expect(buildCascadeHedge({ CASCADE_LLM_BACKUP_MODEL: 'gemini-3.5-flash' })).toBeNull();
  });

  it('takes the delay, backup model and region from env', () => {
    const hedge = buildCascadeHedge({
      CASCADE_LLM_HEDGE_MS: '900',
      CASCADE_LLM_BACKUP_MODEL: 'gemini-2.5-flash',
      CASCADE_LLM_BACKUP_LOCATION: 'us-central1',
    });
    expect(hedge).toMatchObject({
      hedgeAfterMs: 900,
      backup: { model: 'gemini-2.5-flash', location: 'us-central1' },
    });
  });
});

describe('buildCascadeSTTOptions', () => {
  it('defaults to Cartesia ink-2 in English', () => {
    expect(buildCascadeSTTOptions({})).toMatchObject({ model: 'ink-2', language: 'en' });
  });

  it('honours CASCADE_STT_MODEL', () => {
    expect(buildCascadeSTTOptions({ CASCADE_STT_MODEL: 'ink-whisper' }).model).toBe('ink-whisper');
  });

  it('sends a phone caller to ink at 8 kHz under PHONE_AUDIO_MODE=on', () => {
    expect(buildCascadeSTTOptions({}, { phone: true }).sampleRate).toBeUndefined();
    expect(buildCascadeSTTOptions({ PHONE_AUDIO_MODE: 'on' }, { phone: true }).sampleRate).toBe(
      8000
    );
  });

  it('leaves app callers at the plugin rate whatever PHONE_AUDIO_MODE says', () => {
    expect(buildCascadeSTTOptions({ PHONE_AUDIO_MODE: 'on' }).sampleRate).toBeUndefined();
    expect(
      buildCascadeSTTOptions({ PHONE_AUDIO_MODE: 'on' }, { phone: false }).sampleRate
    ).toBeUndefined();
  });
});

describe('buildCascadeKeyterms', () => {
  it('biases ink-2 toward the team and the caller by name', () => {
    const terms = buildCascadeKeyterms({ userName: 'Seth Ford' }, {});
    for (const t of ['Ferni', 'Maya', 'Peter', 'Nayan', 'Seth Ford', 'Seth'])
      expect(terms).toContain(t);
  });

  it('adds CASCADE_STT_KEYTERMS, drops duplicates and blanks', () => {
    const terms = buildCascadeKeyterms(
      { userName: ' ' },
      { CASCADE_STT_KEYTERMS: 'St. Petersburg, Ferni,,Tampa Bay' }
    );
    expect(terms).toContain('St. Petersburg');
    expect(terms).toContain('Tampa Bay');
    expect(terms.filter((t) => t === 'Ferni')).toHaveLength(1);
    expect(terms).not.toContain('');
  });

  it("hears Seth's name only while his gate is open (SETH_TEAMMATE)", () => {
    const open = buildCascadeKeyterms(
      {},
      { SETH_TEAMMATE: 'on', ROSTER_VOICE_SETH: 'fake-seth-id' }
    );
    const closed = buildCascadeKeyterms({}, { SETH_TEAMMATE: 'off' });
    expect(open).toContain('Seth');
    expect(closed).not.toContain('Seth');
    // Closed, the list is the one every call had before him, slots and all.
    expect(closed).toEqual(open.filter((t) => t !== 'Seth'));
    expect(buildCascadeKeyterms({}, { SETH_TEAMMATE: 'on' })).not.toContain('Seth');
  });

  it("stays inside Cartesia's limits (100 terms, 1200 characters)", () => {
    const many = Array.from({ length: 300 }, (_, i) => `term${i}`).join(',');
    const terms = buildCascadeKeyterms({}, { CASCADE_STT_KEYTERMS: many });
    expect(terms.length).toBeLessThanOrEqual(100);
    expect(terms.join('').length).toBeLessThanOrEqual(1200);
  });
});

describe('CartesiaCascadeProvider', () => {
  const provider = new CartesiaCascadeProvider();

  it('identifies as cartesia-cascade with native function calling', () => {
    expect(provider.id).toBe('cartesia-cascade');
    expect(provider.hasNativeFunctionCalling()).toBe(true);
    expect(provider.needsJsonWorkaround()).toBe(false);
  });

  it("ends turns on ink-2's own turn detection, with VAD as the opt-out", () => {
    // A fixed silence timer can end the turn at a thinking pause.
    expect(provider.hasBuiltInTurnDetection()).toBe(false);
    expect(provider.getSessionTurnDetection()).toBe('stt');
    process.env.CASCADE_TURN_DETECTION = 'vad';
    expect(provider.getSessionTurnDetection()).toBe('vad');
  });

  it('creates a Gemini text LLM with the built options', async () => {
    process.env.GOOGLE_CLOUD_PROJECT = process.env.GOOGLE_CLOUD_PROJECT || 'test-project';
    const llm = (await provider.createLLMModel({
      model: 'ignored-realtime-model',
      instructions: 'x',
    })) as { model: string };
    expect(llm.model).toBe('gemini-3.5-flash');
  });

  it('hands the fast lane the consent reader it was given (FAST_LANE_HANDOFF_CONSENT)', async () => {
    process.env.GOOGLE_CLOUD_PROJECT = process.env.GOOGLE_CLOUD_PROJECT || 'test-project';
    vi.stubEnv('CASCADE_FAST_LANE', 'on');
    vi.stubEnv('FAST_LANE_HANDOFF_CONSENT', 'on');
    try {
      const chatCtx = new lkLlm.ChatContext();
      chatCtx.addMessage({ role: 'user', content: "it's been a long day" });
      const laneOf = async (consentsToHandoff?: () => boolean) => {
        const model = await provider.createLLMModel({
          model: 'x',
          instructions: 'x',
          consentsToHandoff,
        });
        return (model as FastLaneLLM).laneFor(chatCtx).lane;
      };
      expect(await laneOf()).toBe('fast');
      expect(await laneOf(() => true)).toBe('main');
      // Read as the persona the model speaks as, so their own name asks for no one.
      const reader = vi.fn(() => false);
      const model = await provider.createLLMModel({
        model: 'x',
        instructions: 'x',
        personaId: 'peter-john',
        consentsToHandoff: reader,
      });
      (model as FastLaneLLM).laneFor(chatCtx);
      expect(reader).toHaveBeenCalledWith(chatCtx, 'peter-john');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('labels every Gemini LLM request for the billing export', async () => {
    process.env.GOOGLE_CLOUD_PROJECT = process.env.GOOGLE_CLOUD_PROJECT || 'test-project';
    process.env.GEMINI_BILLING_JOB = 'Unit Job';
    const chat = vi.spyOn(google.LLM.prototype, 'chat').mockReturnValue({} as never);
    try {
      // The default cascade hedges: label both the primary and the backup model.
      const hedged = (await provider.createLLMModel({ model: 'x', instructions: 'x' })) as {
        primary: { chat: (opts: object) => unknown };
        backup: { chat: (opts: object) => unknown };
      };
      hedged.primary.chat({ extraKwargs: { seed: 7 } });
      hedged.backup.chat({});
      const labels = { ferni_job: 'unit_job', ferni_env: 'local' };
      expect(chat.mock.calls.map((c) => c[0])).toEqual([
        { extraKwargs: { seed: 7, labels } },
        { extraKwargs: { labels } },
      ]);
    } finally {
      chat.mockRestore();
    }
  });

  it('creates a Cartesia STT with the built options', () => {
    process.env.CARTESIA_API_KEY = process.env.CARTESIA_API_KEY || 'test-key';
    const stt = provider.createSTT() as { model: string; provider: string };
    expect(stt.model).toBe('ink-2');
  });
});

describe('config-layer provider id agrees with the factory', () => {
  it('defaults to cartesia-cascade', () => {
    expect(configProviderId()).toBe('cartesia-cascade');
  });

  it('returns gemini-live only when explicitly selected', () => {
    process.env.VOICE_PIPELINE = 'gemini-live';
    expect(configProviderId()).toBe('gemini-live');
  });

  it('selects OpenAI Realtime with VOICE_PIPELINE=openai-realtime', () => {
    process.env.VOICE_PIPELINE = 'openai-realtime';
    expect(configProviderId()).toBe('openai-realtime');
  });

  it('agrees with the factory for every pipeline value', () => {
    clearModelProvider();
    for (const value of [
      undefined,
      'cartesia-cascade',
      'openai-realtime',
      'gemini-live',
      'gemini-native-audio',
      'bogus',
    ]) {
      if (value === undefined) delete process.env.VOICE_PIPELINE;
      else process.env.VOICE_PIPELINE = value;
      expect(configProviderId(), String(value)).toBe(factoryProviderId());
    }
  });
});

describe('createProviderSTT', () => {
  it('returns a Cartesia STT for the cascade provider', () => {
    process.env.CARTESIA_API_KEY = process.env.CARTESIA_API_KEY || 'test-key';
    const stt = createProviderSTT(new CartesiaCascadeProvider()) as { model: string } | undefined;
    expect(stt?.model).toBe('ink-2');
  });

  it('returns undefined for realtime providers, which transcribe internally', () => {
    expect(createProviderSTT({ id: 'openai-realtime' })).toBeUndefined();
  });
});

describe('ink-2 turn detection', () => {
  it('defaults to the Responsive profile and honours CASCADE_TURN_PROFILE', async () => {
    const { inkTurnProfile, INK_TURN_PROFILES, buildCascadeSTTOptions } =
      await import('../cartesia-cascade.js');
    expect(inkTurnProfile({})).toEqual(INK_TURN_PROFILES.responsive);
    expect(inkTurnProfile({ CASCADE_TURN_PROFILE: 'Patient' })).toEqual(INK_TURN_PROFILES.patient);
    expect(inkTurnProfile({ CASCADE_TURN_PROFILE: 'preemptive' })).toEqual(
      INK_TURN_PROFILES.preemptive
    );
    expect(INK_TURN_PROFILES.preemptive).toEqual({
      startThreshold: 0.75,
      eagerEndThreshold: 0.68,
      endThreshold: 0.3,
      endTimeoutMs: 4500,
    });
    expect(inkTurnProfile({ CASCADE_TURN_PROFILE: 'nonsense' })).toEqual(
      INK_TURN_PROFILES.responsive
    );
    expect(buildCascadeSTTOptions({}).turnDetection).toEqual(INK_TURN_PROFILES.responsive);
    // CASCADE_TURN_EAGER overrides only the eager-end threshold, strictly between
    // end (0.3) and start (0.7): ink rejects anything else with 1008
    expect(inkTurnProfile({ CASCADE_TURN_EAGER: '0.68' })).toEqual({
      ...INK_TURN_PROFILES.responsive,
      eagerEndThreshold: 0.68,
    });
    for (const bad of ['0.25', '0.3', '0.7', '2', 'abc']) {
      expect(inkTurnProfile({ CASCADE_TURN_EAGER: bad })).toEqual(INK_TURN_PROFILES.responsive);
    }
  });

  it('waits through thinking pauses: Responsive ends turns no sooner than Balanced', async () => {
    const { INK_TURN_PROFILES } = await import('../cartesia-cascade.js');
    // ink ends the turn when speech probability drops below endThreshold, so a
    // higher value cuts in sooner; 0.4 answered into callers' pauses
    expect(INK_TURN_PROFILES.responsive.endThreshold).toBe(0.3);
    expect(INK_TURN_PROFILES.responsive.endThreshold).toBeLessThanOrEqual(
      INK_TURN_PROFILES.balanced.endThreshold
    );
  });

  it('honours CASCADE_TURN_END strictly between 0 and the eager threshold', async () => {
    const { inkTurnProfile, INK_TURN_PROFILES } = await import('../cartesia-cascade.js');
    expect(inkTurnProfile({ CASCADE_TURN_END: '0.2' })).toEqual({
      ...INK_TURN_PROFILES.responsive,
      endThreshold: 0.2,
    });
    for (const bad of ['0', '0.6', '0.9', '-1', 'soon']) {
      expect(inkTurnProfile({ CASCADE_TURN_END: bad })).toEqual(INK_TURN_PROFILES.responsive);
    }
    // the eager override is checked against the overridden end, not the profile's
    expect(inkTurnProfile({ CASCADE_TURN_END: '0.5', CASCADE_TURN_EAGER: '0.45' })).toEqual({
      ...INK_TURN_PROFILES.responsive,
      endThreshold: 0.5,
    });
    expect(inkTurnProfile({ CASCADE_TURN_END: '0.2', CASCADE_TURN_EAGER: '0.25' })).toEqual({
      ...INK_TURN_PROFILES.responsive,
      endThreshold: 0.2,
      eagerEndThreshold: 0.25,
    });
  });

  it('ignores a CASCADE_TURN_END ink would reject (outside 0.05-0.5), which leaves a call deaf', async () => {
    const { inkTurnProfile, INK_TURN_PROFILES } = await import('../cartesia-cascade.js');
    // 0.55 is below the eager threshold (0.6) but ink closes the socket with 1008
    for (const bad of ['0.55', '0.51', '0.04']) {
      expect(inkTurnProfile({ CASCADE_TURN_END: bad }).endThreshold).toBe(
        INK_TURN_PROFILES.responsive.endThreshold
      );
    }
    expect(inkTurnProfile({ CASCADE_TURN_END: '0.5' }).endThreshold).toBe(0.5);
    expect(inkTurnProfile({ CASCADE_TURN_END: '0.05' }).endThreshold).toBe(0.05);
  });

  it('keeps each profile in the order ink requires (start > eager end > end)', async () => {
    const { INK_TURN_PROFILES } = await import('../cartesia-cascade.js');
    for (const p of Object.values(INK_TURN_PROFILES)) {
      expect(p.startThreshold).toBeGreaterThan(p.eagerEndThreshold);
      expect(p.eagerEndThreshold).toBeGreaterThan(p.endThreshold);
    }
  });

  it('runs with the plugin patch applied, so keyterms and thresholds reach ink', async () => {
    const { cartesiaPluginPatched } = await import('../cartesia-cascade.js');
    expect(cartesiaPluginPatched()).toBe(true);
  });
});

describe('logStreamOpens', () => {
  it('passes each stream() call through and counts them', () => {
    const calls: unknown[][] = [];
    const stt = {
      stream: (...args: unknown[]) => {
        calls.push(args);
        return `stream-${calls.length}`;
      },
    };
    const wrapped = logStreamOpens(stt);
    expect(wrapped).toBe(stt);
    expect(wrapped.stream({ language: 'en' } as never)).toBe('stream-1');
    expect(wrapped.stream()).toBe('stream-2');
    expect(calls).toEqual([[{ language: 'en' }], []]);
  });

  it('hands each stream to the STT_AUDIO_DIAGNOSTICS watch only when the flag is on', () => {
    const pushFrame = (): void => {};
    const stt = {
      stream: () => ({ pushFrame, next: async () => ({ done: true }), close: () => {} }),
    };
    logStreamOpens(stt);
    expect(stt.stream().pushFrame).toBe(pushFrame);
    process.env.STT_AUDIO_DIAGNOSTICS = 'on';
    expect(stt.stream().pushFrame).not.toBe(pushFrame);
  });
});
