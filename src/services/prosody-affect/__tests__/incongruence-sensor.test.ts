import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { analyzeProsodyIncongruence } from '../index.js';
import { handleFrontierProsodyRoutes } from '../../../servers/api/routes/frontier-prosody.js';

function makeReq(method: string, body: unknown): IncomingMessage {
  const stream = Readable.from([Buffer.from(JSON.stringify(body))]) as unknown as IncomingMessage;
  stream.method = method;
  return stream;
}

function makeRes(): { res: ServerResponse; status: () => number; body: () => unknown } {
  let code = 0;
  let text = '';
  let sent = false;
  const res = {
    get headersSent() {
      return sent;
    },
    writeHead(statusCode: number) {
      code = statusCode;
      sent = true;
      return res;
    },
    end(chunk?: string) {
      if (chunk) text += chunk;
      return res;
    },
  } as unknown as ServerResponse;
  return { res, status: () => code, body: () => (text ? JSON.parse(text) : null) };
}

describe('Acoustic-Lexical Incongruence Adapter over voice-mismatch.ts', () => {
  afterEach(() => {
    delete process.env.FRONTIER_PROSODY_INCONGRUENCE;
  });

  it('delegates masking detection to voice-mismatch.ts when upbeat words diverge from drained prosody', () => {
    const res = analyzeProsodyIncongruence({
      pitchVarianceRatio: 0.42,
      speechRateRatio: 0.65,
      sighCount: 2,
      pauseLatencyRatio: 2.1,
      energyDbDelta: -6.5,
      lexicalValence: 0.65,
      utteranceText: "Yeah, I'm totally fine, no worries.",
    });

    expect(res.maskingDetected).toBe(true);
    expect(res.mismatch.type).toBe('masking_negative');
    expect(res.mismatch.hasMismatch).toBe(true);
    expect(res.incongruenceScore).toBeGreaterThanOrEqual(0.6);
    expect(res.recommendedVoiceDelivery.triggerRestraint).toBe(true);
    expect(res.recommendedVoiceDelivery.paceMultiplier).toBeLessThan(0.95);
    expect(res.fusionDirective).toBe(res.mismatch.suggestedApproach);
  });

  it('suppresses surfacing directives when safetyHold is active', () => {
    const res = analyzeProsodyIncongruence({
      pitchVarianceRatio: 1.55,
      speechRateRatio: 1.45,
      sighCount: 2,
      pauseLatencyRatio: 1.8,
      energyDbDelta: 2,
      lexicalValence: 0.5,
      utteranceText: "I'm fine",
      safetyHold: true,
    });

    expect(res.safetySuppressed).toBe(true);
    expect(res.mismatch.shouldSurface).toBe(false);
    expect(res.fusionDirective).toBe('');
    expect(res.recommendedVoiceDelivery.triggerRestraint).toBe(true);
  });

  it('does not misclassify negated phrases like "not feeling at all good" as masking', () => {
    const sadProsody = {
      pitchVarianceRatio: 0.45,
      speechRateRatio: 0.65,
      sighCount: 0,
      pauseLatencyRatio: 1.0,
      energyDbDelta: -6.0,
      lexicalValence: -0.5,
    };

    const negated = analyzeProsodyIncongruence({
      ...sadProsody,
      utteranceText: "I'm not feeling at all good today.",
    });
    expect(negated.maskingDetected).toBe(false);
    expect(negated.mismatch.type).toBe('none');

    const affirmative = analyzeProsodyIncongruence({
      ...sadProsody,
      utteranceText: 'All good today.',
    });
    expect(affirmative.maskingDetected).toBe(true);
    expect(affirmative.mismatch.type).toBe('masking_negative');
  });

  it('recognizes congruent energized state without triggering restraint', () => {
    const res = analyzeProsodyIncongruence({
      pitchVarianceRatio: 1.05,
      speechRateRatio: 1.04,
      sighCount: 0,
      pauseLatencyRatio: 0.95,
      energyDbDelta: 1.2,
      lexicalValence: 0.7,
      utteranceText: 'Feeling great about shipping this milestone today.',
    });

    expect(res.maskingDetected).toBe(false);
    expect(res.mismatch.type).toBe('none');
    expect(res.recommendedVoiceDelivery.triggerRestraint).toBe(false);
  });

  it('preserves byte-identical flag-off parity and validates flag-on requests including literal null', async () => {
    const offRes = makeRes();
    expect(
      await handleFrontierProsodyRoutes(
        makeReq('POST', {}),
        offRes.res,
        '/api/ambient-mode/prosody-affect'
      )
    ).toBe(false);
    expect(offRes.status()).toBe(0);

    process.env.FRONTIER_PROSODY_INCONGRUENCE = 'on';

    const nullRes = makeRes();
    await handleFrontierProsodyRoutes(
      makeReq('POST', null),
      nullRes.res,
      '/api/ambient-mode/prosody-affect'
    );
    expect(nullRes.status()).toBe(400);

    const badRes = makeRes();
    await handleFrontierProsodyRoutes(
      makeReq('POST', { pitchVarianceRatio: 'flat' }),
      badRes.res,
      '/api/ambient-mode/prosody-affect'
    );
    expect(badRes.status()).toBe(400);

    const badSighRes = makeRes();
    await handleFrontierProsodyRoutes(
      makeReq('POST', {
        pitchVarianceRatio: 0.45,
        speechRateRatio: 0.7,
        sighCount: 1e9,
        pauseLatencyRatio: 1.9,
        energyDbDelta: -5,
        lexicalValence: 0.6,
      }),
      badSighRes.res,
      '/api/ambient-mode/prosody-affect'
    );
    expect(badSighRes.status()).toBe(400);

    const okRes = makeRes();
    await handleFrontierProsodyRoutes(
      makeReq('POST', {
        pitchVarianceRatio: 0.45,
        speechRateRatio: 0.7,
        sighCount: 2,
        pauseLatencyRatio: 1.9,
        energyDbDelta: -5,
        lexicalValence: 0.6,
        utteranceText: "I'm fine",
      }),
      okRes.res,
      '/api/ambient-mode/prosody-affect'
    );
    expect(okRes.status()).toBe(200);
    expect(okRes.body()).toMatchObject({
      success: true,
      analysis: {
        maskingDetected: true,
        mismatch: { type: 'masking_negative', hasMismatch: true },
      },
    });
  });
});
