import { EventEmitter } from 'events';
import type { IncomingMessage, ServerResponse } from 'http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { evaluateDyadicSilence } from '../dyadic-silence-engine.js';

vi.mock('../../../api/auth-middleware.js', () => ({
  requireAuth: vi.fn(async (req: IncomingMessage, res: ServerResponse) => {
    if (req.headers.authorization === 'Bearer valid') return { userId: 'u-1' };
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Unauthorized' }));
    return null;
  }),
}));

import { handleHorizon0DyadicSilenceRoutes } from '../../../servers/api/routes/horizon0-dyadic-silence.js';

function makeMockReq(method: string, body?: unknown, auth?: string): IncomingMessage {
  const req = new EventEmitter() as IncomingMessage;
  req.method = method;
  req.headers = { 'content-type': 'application/json', ...(auth ? { authorization: auth } : {}) };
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

describe('Horizon-Zero H5 — Dyadic Conversational Physics & Insight-Protecting Silence', () => {
  afterEach(() => {
    delete process.env.HORIZON0_DYADIC_SILENCE;
  });

  it('holds silence during active synthesis, responds immediately to questions or safetyHold, and scores entrainment', () => {
    const synthesis = evaluateDyadicSilence({
      callerPitchSeriesHz: [140, 148, 155, 160],
      companionPitchSeriesHz: [142, 149, 154, 161],
      callerSpeechRateWpm: 120,
      companionSpeechRateWpm: 125,
      currentSilenceMs: 700,
      prePauseSpeechRateDropRatio: 0.55,
      risingThoughtInflection01: 0.85,
      recentSelfCorrectionCount: 2,
      callerQuestionAsked: false,
    });
    expect(synthesis.entrainmentScore01).toBeGreaterThan(0.9);
    expect(synthesis.recommendedAction).toBe('hold_insight_silence');
    expect(synthesis.holdSilenceMs).toBeGreaterThan(1000);

    const question = evaluateDyadicSilence({
      callerPitchSeriesHz: [140, 148, 155, 160],
      companionPitchSeriesHz: [160, 155, 148, 140],
      callerSpeechRateWpm: 120,
      companionSpeechRateWpm: 185,
      currentSilenceMs: 700,
      prePauseSpeechRateDropRatio: 0.55,
      risingThoughtInflection01: 0.85,
      recentSelfCorrectionCount: 2,
      callerQuestionAsked: true,
    });
    expect(question.entrainmentScore01).toBeLessThan(0.3);
    expect(question.recommendedAction).toBe('respond_now');
    expect(question.holdSilenceMs).toBe(0);

    const held = evaluateDyadicSilence({
      callerPitchSeriesHz: [140, 150, 160],
      companionPitchSeriesHz: [140, 150, 160],
      callerSpeechRateWpm: 120,
      companionSpeechRateWpm: 120,
      currentSilenceMs: 500,
      prePauseSpeechRateDropRatio: 0.5,
      risingThoughtInflection01: 0.9,
      recentSelfCorrectionCount: 3,
      callerQuestionAsked: false,
      safetyHold: true,
    });
    expect(held.safetySuppressed).toBe(true);
    expect(held.recommendedAction).toBe('respond_now');
    expect(held.holdSilenceMs).toBe(0);
  });

  it('enforces flag-off parity, auth, payload bounds, and 200 OK route response', async () => {
    const valid = {
      callerPitchSeriesHz: [140, 148, 155],
      companionPitchSeriesHz: [142, 149, 156],
      callerSpeechRateWpm: 130,
      companionSpeechRateWpm: 135,
      currentSilenceMs: 600,
      prePauseSpeechRateDropRatio: 0.6,
      risingThoughtInflection01: 0.8,
      recentSelfCorrectionCount: 2,
      callerQuestionAsked: false,
    };
    delete process.env.HORIZON0_DYADIC_SILENCE;
    const offRes = makeMockRes();
    expect(
      await handleHorizon0DyadicSilenceRoutes(
        makeMockReq('POST', valid, 'Bearer valid'),
        offRes.res,
        '/api/music/horizon0/dyadic-silence'
      )
    ).toBe(false);

    process.env.HORIZON0_DYADIC_SILENCE = 'on';
    const unauthRes = makeMockRes();
    expect(
      await handleHorizon0DyadicSilenceRoutes(
        makeMockReq('POST', valid),
        unauthRes.res,
        '/api/music/horizon0/dyadic-silence'
      )
    ).toBe(true);
    expect(unauthRes.status()).toBe(401);

    const badRes = makeMockRes();
    expect(
      await handleHorizon0DyadicSilenceRoutes(
        makeMockReq('POST', { ...valid, callerPitchSeriesHz: [10] }, 'Bearer valid'),
        badRes.res,
        '/api/music/horizon0/dyadic-silence'
      )
    ).toBe(true);
    expect(badRes.status()).toBe(400);

    const okRes = makeMockRes();
    expect(
      await handleHorizon0DyadicSilenceRoutes(
        makeMockReq('POST', valid, 'Bearer valid'),
        okRes.res,
        '/api/music/horizon0/dyadic-silence'
      )
    ).toBe(true);
    expect(okRes.status()).toBe(200);
    expect(okRes.body().report.recommendedAction).toBe('hold_insight_silence');
  });
});
