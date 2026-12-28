import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { handlePostFrontierEfeRoutes } from '../../../servers/api/routes/post-frontier-efe.js';
import { evaluateActiveInferencePolicy } from '../active-inference-efe.js';

function makeReq(method: string, body?: unknown): IncomingMessage {
  const chunks = body === undefined ? [] : [Buffer.from(JSON.stringify(body))];
  const stream = Readable.from(chunks) as unknown as IncomingMessage;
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

describe('Post-Frontier P1 — Active Inference Expected Free Energy G(pi)', () => {
  afterEach(() => {
    delete process.env.POST_FRONTIER_ACTIVE_INFERENCE;
  });

  it('selects epistemic questioning under high ambiguity, restraint under overload, and action when calm/focused', () => {
    // 1. Ambiguous clarity-seeking state -> epistemic value lifts questioning / prep over premature action
    const ambiguous = evaluateActiveInferencePolicy({
      stateBelief: {
        calm_focused: 0.2,
        strained_overloaded: 0.1,
        seeking_clarity: 0.45,
        celebrating_momentum: 0.05,
        avoidant_stuck: 0.2,
      },
      candidateQuestions: [
        {
          id: 'q-vague',
          text: 'How are things?',
          diagnosticWeights: {
            calm_focused: 0.5,
            strained_overloaded: 0.5,
            seeking_clarity: 0.5,
            avoidant_stuck: 0.5,
          },
        },
        {
          id: 'q-surgical',
          text: 'Is the blocker unclear scope or dread around the conversation?',
          diagnosticWeights: {
            calm_focused: 0.1,
            strained_overloaded: 0.1,
            seeking_clarity: 0.9,
            avoidant_stuck: 0.15,
          },
        },
      ],
    });
    expect(ambiguous.beliefEntropy).toBeGreaterThan(1.0);
    expect(ambiguous.selectedPolicy).toBe('ask_surgical_question');
    expect(ambiguous.topQuestion?.id).toBe('q-surgical');
    expect(ambiguous.topQuestion!.infoGainNats).toBeGreaterThan(0.1);
    const askBreakdown = ambiguous.policies.find((p) => p.policy === 'ask_surgical_question');
    const actionBreakdown = ambiguous.policies.find((p) => p.policy === 'propose_micro_action');
    expect(askBreakdown!.epistemicValue).toBeGreaterThan(actionBreakdown!.epistemicValue);

    // 2. Calm, focused belief -> proposes micro-action directly (lowest G at default cost)
    const calm = evaluateActiveInferencePolicy({
      stateBelief: { calm_focused: 1.0 },
    });
    expect(calm.selectedPolicy).toBe('propose_micro_action');

    // 3. Celebrating momentum -> offers warm reflection
    const celebrating = evaluateActiveInferencePolicy({
      stateBelief: { celebrating_momentum: 1.0 },
    });
    expect(celebrating.selectedPolicy).toBe('offer_warm_reflection');

    // 4. High strain/overload with elevated interruption cost -> holds silence (lowest G)
    const overloaded = evaluateActiveInferencePolicy({
      stateBelief: { strained_overloaded: 0.92, calm_focused: 0.08 },
      interruptionCostMultiplier: 2.0,
    });
    expect(overloaded.selectedPolicy).toBe('hold_silence');

    // 5. Safety hold fails closed immediately
    const held = evaluateActiveInferencePolicy({
      stateBelief: { calm_focused: 1.0 },
      safetyHold: true,
    });
    expect(held.safetySuppressed).toBe(true);
    expect(held.selectedPolicy).toBe('hold_silence');
  });

  it('maintains byte-identical flag-off parity and validates payloads when on', async () => {
    const offRes = makeRes();
    expect(
      await handlePostFrontierEfeRoutes(
        makeReq('POST', {}),
        offRes.res,
        '/api/intelligent-routing/post-frontier/efe'
      )
    ).toBe(false);
    expect(offRes.status()).toBe(0);

    process.env.POST_FRONTIER_ACTIVE_INFERENCE = 'on';
    const badRes = makeRes();
    await handlePostFrontierEfeRoutes(
      makeReq('POST', { stateBelief: {} }),
      badRes.res,
      '/api/intelligent-routing/post-frontier/efe'
    );
    expect(badRes.status()).toBe(400);

    const okRes = makeRes();
    await handlePostFrontierEfeRoutes(
      makeReq('POST', {
        stateBelief: { strained_overloaded: 0.9, calm_focused: 0.1 },
        interruptionCostMultiplier: 2.0,
      }),
      okRes.res,
      '/api/intelligent-routing/post-frontier/efe'
    );
    expect(okRes.status()).toBe(200);
    expect(okRes.body()).toMatchObject({
      success: true,
      decision: { selectedPolicy: 'hold_silence' },
    });
  });
});
