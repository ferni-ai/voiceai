/**
 * Frontier v12 Human Delight, Zero-Orphan Clause Streaming, VAP Backchannel Valley Shield
 * & DuplexAct/RSS Telemetry Gate Verification:
 * 1. `createStreamingTTSTransform` never flushes a bare 1-word interjection ("Oh,", "Wait,")
 *    solo as chunk 1 (eliminates `falseStartCaptions: 1` while keeping 6 ms flush on 2+ word clauses).
 * 2. `HUMAN_DELIGHT_PRESENCE=on` blocks late backchannels (> 420 ms) and imminent VAP turn shifts
 *    (`bcSteppedOnRate -> 0`), enriches contextual story reactions ("drove up", "she said yes"),
 *    and injects distinct persona delight quirks (suppressed on heavy/distressed turns).
 * 3. `voice-telemetry-gate.mjs` catches worker RSS spikes (> 900 MB) and stepped-on backchannel
 *    regressions (`bcSteppedOnRate > 0.25`).
 */

import { describe, expect, it } from 'vitest';
import { pickContextualBackchannel, REACTIONS } from '../../integrations/backchannel-context.js';
import {
  createStreamingTTSTransform,
  getOptimizedStreamingConfig,
} from '../../shared/performance/streaming-tts-transform.js';
import { buildHumanDelightCue, shouldAllowBackchannelInValley } from '../human-delight-engine.js';
import { buildHumanMicroSpeechDirective } from '../human-micro-speech.js';
import { createVapEndpointingActuator } from '../vap-endpointing-actuator.js';
import { createVapPreEotSpeculator, isBackchannelBlockedByVap } from '../vap-pre-eot-speculator.js';

describe('Frontier v12 Human Delight, Zero-Orphan Clause Flush & VAP Valley Shield', () => {
  it('E2E 1: Streaming TTS transform holds bare 1-word "Oh," and flushes intact 2+ word first clause', async () => {
    const cfg = getOptimizedStreamingConfig(
      { isFirstTurn: false },
      { SONIC_CLAUSE_STREAM_FLUSH: 'on' }
    );
    const transform = createStreamingTTSTransform({ ...cfg, enableMetrics: false });
    const chunks: string[] = [];
    const writer = transform.writable.getWriter();

    const readDone = (async () => {
      for await (const chunk of transform.readable) {
        chunks.push(chunk);
      }
    })();

    await writer.write('<emotion value="happy"/>Oh, ');
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 25);
    });
    // Must NOT flush bare "Oh," solo on the 6 ms timer
    expect(chunks.length).toBe(0);

    await writer.write('wow, two years is a long time.');
    await writer.close();
    await readDone;

    expect(chunks.length).toBeGreaterThanOrEqual(1);
    expect(
      chunks[0]
        ?.replace(/<[^>]*>/g, '')
        .trim()
        .split(/\s+/).length
    ).toBeGreaterThanOrEqual(2);
  });

  it('E2E 2: HUMAN_DELIGHT_PRESENCE gates late/turn-shift backchannels, enriches story cues, and differentiates personas', () => {
    const env = {
      HUMAN_DELIGHT_PRESENCE: 'on',
      VAP_PRE_EOT_SPECULATION: 'on',
      LIVING_SONIC_TEXTURE: 'on',
    };
    const session = Object.assign(Object.create(null), {
      agentState: 'listening',
      updateOptions: () => undefined,
    });
    const actuator = createVapEndpointingActuator(session, 300, 'sess-v12-bc');
    const spec = createVapPreEotSpeculator({
      sessionId: 'sess-v12-bc',
      endpointActuator: actuator,
      env,
    });
    expect(spec).not.toBeNull();

    // Safe 260 ms breath valley with low pShift -> allowed
    expect(
      shouldAllowBackchannelInValley({
        pauseMs: 260,
        vapTurnShiftImminent: isBackchannelBlockedByVap('sess-v12-bc', 1000),
        env,
      }).allow
    ).toBe(true);

    // Late 930 ms pause -> blocked so we never step on the caller's next sentence
    const late = shouldAllowBackchannelInValley({
      pauseMs: 930,
      vapTurnShiftImminent: false,
      env,
    });
    expect(late.allow).toBe(false);
    expect(late.reason).toBe('pause_past_breath_valley');

    // Imminent VAP turn-shift (pShift >= 0.55) -> blocked cleanly
    spec?.onSpeculativeTurnShift(
      {
        pNowCaller: 0.1,
        pFutureCaller: 0.2,
        pShift: 0.72,
        pHold: 0.28,
        pBackchannel: 0.1,
        pInterrupt: 0.05,
        entropy: 0.25,
        speculativeTrigger: true,
        backchannelTrigger: false,
        usingNativeVap: true,
        usingOnnx: true,
      },
      2000
    );
    expect(isBackchannelBlockedByVap('sess-v12-bc', 2100)).toBe(true);
    expect(
      shouldAllowBackchannelInValley({
        pauseMs: 260,
        vapTurnShiftImminent: isBackchannelBlockedByVap('sess-v12-bc', 2100),
        env,
      }).reason
    ).toBe('vap_turn_shift_imminent');

    // Enriched contextual reactions fire on celebratory & tender everyday moments
    expect(REACTIONS.tender).toContain(
      pickContextualBackchannel('She finally drove up after two years', false, null)
    );
    expect(REACTIONS.surprise).toContain(
      pickContextualBackchannel('And plot twist, she said yes on the trail', false, null)
    );

    // Persona delight quirks are distinct and suppressed on heavy/distressed moods
    const ferniCue = buildHumanMicroSpeechDirective({
      personaId: 'ferni',
      transcript: 'She looked me dead in the eye and knocked the mug over.',
      turnIndex: 2,
      env,
    });
    const alexCue = buildHumanMicroSpeechDirective({
      personaId: 'alex-chen',
      transcript: 'She looked me dead in the eye and knocked the mug over.',
      turnIndex: 2,
      env,
    });
    expect(ferniCue?.cue).toContain('Human delight:');
    expect(ferniCue?.cue).not.toBe(alexCue?.cue);
    expect(
      buildHumanDelightCue({
        personaId: 'ferni',
        mood: 'heavy',
        turnIndex: 2,
        transcript: 'I am completely exhausted and stressed.',
        env,
      })
    ).toBeNull();
  });
});
