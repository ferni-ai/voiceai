import { EventEmitter } from 'events';
import type { IncomingMessage, ServerResponse } from 'http';
import { afterEach, describe, expect, it } from 'vitest';
import { handleHorizon0VocalBiomarkersRoutes } from '../../../servers/api/routes/horizon0-vocal-biomarkers.js';
import { extractVocalBiomarkers } from '../vocal-biomarker-dsp.js';

function makeRng(seedStart: number): () => number {
  let s = seedStart >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (((t ^ (t >>> 14)) >>> 0) + 0.5) / 4294967296;
  };
}

function makeMockReq(method: string, body?: unknown, userId?: string): IncomingMessage {
  const req = new EventEmitter() as IncomingMessage;
  req.method = method;
  req.headers = {
    'content-type': 'application/json',
    ...(userId ? { 'x-firebase-uid': userId } : {}),
  };
  process.nextTick(() => {
    if (body !== undefined) req.emit('data', Buffer.from(JSON.stringify(body)));
    req.emit('end');
  });
  return req;
}

function makeMockRes() {
  let statusCode = 0;
  let rawBody = '';
  const resObj = {
    headersSent: false,
    writeHead(code: number) {
      statusCode = code;
      resObj.headersSent = true;
      return resObj;
    },
    end(chunk?: string) {
      if (chunk) rawBody += chunk;
      return resObj;
    },
  };
  return {
    res: resObj as unknown as ServerResponse,
    status: () => statusCode,
    body: () => (rawBody ? JSON.parse(rawBody) : null),
  };
}

describe('Horizon-Zero H1 — Zero-Wearable PCM Vocal Biomarker Engine', () => {
  afterEach(() => {
    delete process.env.HORIZON0_VOCAL_BIOMARKERS;
  });

  it('separates steady voiced speech, strained fatigued speech, and silence directly from PCM samples', () => {
    const fs = 16000;
    const len = 8000; // 0.5s buffer

    // 1. Clean steady voiced vowel at 150 Hz
    const cleanPcm = Array.from({ length: len }, (_, i) => {
      const t = i / fs;
      return 0.5 * Math.sin(2 * Math.PI * 150 * t) + 0.25 * Math.sin(2 * Math.PI * 300 * t);
    });
    const clean = extractVocalBiomarkers({ sampleRateHz: fs, pcmSamples: cleanPcm });
    expect(clean.insufficientVoicedAudio).toBe(false);
    expect(clean.f0Hz).toBeGreaterThan(145);
    expect(clean.f0Hz).toBeLessThan(155);
    expect(clean.jitterPct).toBeLessThan(1);
    expect(clean.shimmerPct).toBeLessThan(2);
    expect(clean.hnrDb).toBeGreaterThan(18);
    expect(clean.loadTier).toBe('rested_steady');

    // 2. Strained fatigued speech: FM pitch tremor + AM shimmer + additive breathy noise
    const rng = makeRng(2031);
    let phase = 0;
    const strainedPcm = Array.from({ length: len }, (_, i) => {
      const t = i / fs;
      const instF0 = 150 + 22 * Math.sin(2 * Math.PI * 19 * t);
      phase += (2 * Math.PI * instF0) / fs;
      const amp = 0.32 * (1 + 0.45 * Math.sin(2 * Math.PI * 23 * t));
      const noise = (rng() - 0.5) * 0.42;
      return Math.max(-1, Math.min(1, amp * Math.sin(phase) + noise));
    });
    const strained = extractVocalBiomarkers({ sampleRateHz: fs, pcmSamples: strainedPcm });
    expect(strained.insufficientVoicedAudio).toBe(false);
    expect(strained.jitterPct).toBeGreaterThan(clean.jitterPct + 2);
    expect(strained.shimmerPct).toBeGreaterThan(clean.shimmerPct + 5);
    expect(strained.hnrDb).toBeLessThan(clean.hnrDb - 6);
    expect(strained.loadTier).toBe('fatigued_strain');
    expect(strained.estimatedSleepDebtDeltaHours).toBeGreaterThanOrEqual(2);

    // 3. Silence fails safely to insufficient_signal
    const silence = extractVocalBiomarkers({
      sampleRateHz: fs,
      pcmSamples: new Array<number>(len).fill(0),
    });
    expect(silence.insufficientVoicedAudio).toBe(true);
    expect(silence.loadTier).toBe('insufficient_signal');
  });

  it('enforces flag-off parity, verified auth, payload bounds, and 200 OK route response', async () => {
    const samplePcm = Array.from(
      { length: 2400 },
      (_, i) => 0.5 * Math.sin((2 * Math.PI * 160 * i) / 16000)
    );
    delete process.env.HORIZON0_VOCAL_BIOMARKERS;
    const offRes = makeMockRes();
    expect(
      await handleHorizon0VocalBiomarkersRoutes(
        makeMockReq('POST', { sampleRateHz: 16000, pcmSamples: samplePcm }, 'u-1'),
        offRes.res,
        '/wearables/horizon0/vocal-biomarkers'
      )
    ).toBe(false);

    process.env.HORIZON0_VOCAL_BIOMARKERS = 'on';
    const unauthRes = makeMockRes();
    expect(
      await handleHorizon0VocalBiomarkersRoutes(
        makeMockReq('POST', { sampleRateHz: 16000, pcmSamples: samplePcm }),
        unauthRes.res,
        '/wearables/horizon0/vocal-biomarkers'
      )
    ).toBe(true);
    expect(unauthRes.status()).toBe(401);

    const badRes = makeMockRes();
    expect(
      await handleHorizon0VocalBiomarkersRoutes(
        makeMockReq('POST', { sampleRateHz: 100, pcmSamples: [0, 0] }, 'u-1'),
        badRes.res,
        '/wearables/horizon0/vocal-biomarkers'
      )
    ).toBe(true);
    expect(badRes.status()).toBe(400);

    const okRes = makeMockRes();
    expect(
      await handleHorizon0VocalBiomarkersRoutes(
        makeMockReq('POST', { sampleRateHz: 16000, pcmSamples: samplePcm }, 'u-1'),
        okRes.res,
        '/wearables/horizon0/vocal-biomarkers'
      )
    ).toBe(true);
    expect(okRes.status()).toBe(200);
    expect(okRes.body().report.loadTier).toBe('rested_steady');
  });
});
