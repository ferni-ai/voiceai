/**
 * Phase 0 PR 0.3 — 5 Cross-Layer Ontology Compounding Wires tests.
 * Covers flag-off byte-identical parity and flag-on behavior for Wires 1–5.
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit).
 */

import { describe, expect, it, vi } from 'vitest';
import { ReadableStream as NodeReadableStream } from 'node:stream/web';
import {
  directSpeech,
  type PlanSummary,
} from '../../../speech/tts-gateway/director/reply-director.js';
import type { ReplyStream } from '../../../speech/tts-gateway/providers/cartesia-reply-stream.js';
import { buildDeliberationPrompt, Deliberator } from '../../../agents/personas/deliberation.js';
import { assembleContextPacket } from '../../../agents/personas/context-packet/context-packet.js';
import { applyNightlyStyleProfileHook } from '../../../agents/personas/style-profile.js';
import { runNightlyDreamCycle, type MomentPrediction } from '../index.js';
import { stageReadOnlyDraft, type StagedDraftCard } from '../../../services/actions/index.js';
import {
  adaptSensorSourceRecord,
  type SensorPortPayload,
} from '../../../memory/ontology/ports/index.js';
import { runNightlyOntologyWires } from '../../../api/scheduled-jobs/ontology-wires-hook.js';

function fakeReplyStream(): { stream: ReplyStream; pushed: string[] } {
  const pushed: string[] = [];
  const stream: ReplyStream = {
    push(text: string) {
      pushed.push(text);
    },
    end() {},
    cancel() {},
    async *[Symbol.asyncIterator]() {},
  };
  return { stream, pushed };
}

function makeTextStream(chunks: string[]): NodeReadableStream<string> {
  return new NodeReadableStream<string>({
    start(controller) {
      for (const c of chunks) controller.enqueue(c);
      controller.close();
    },
  });
}

describe('Phase 0 PR 0.3 — 5 Cross-Layer Ontology Compounding Wires', () => {
  describe('Wire 1: Ontology affect & sensitivity -> SPEECH_DIRECTOR / VOICE_ATTUNE', () => {
    it('maintains byte-identical flag-off parity when ONTOLOGY_COMPOUNDING_WIRES is off', () => {
      const baseEnv = {
        SPEECH_DIRECTOR: 'live',
        VOICE_ATTUNE: 'on',
        ONTOLOGY_COMPOUNDING_WIRES: 'off',
      };
      let baselineSummary: PlanSummary | undefined;
      let flagOffSummary: PlanSummary | undefined;

      const s1 = fakeReplyStream();
      const d1 = directSpeech(s1.stream, {
        voiceId: 'sonic-voice-1',
        textStream: makeTextStream(['I am right here with you, Sam.']),
        env: baseEnv,
        turnContext: { userRequest: 'Just checking in today.' },
        onPlan: (s) => {
          baselineSummary = s;
        },
      });
      d1.reply.push('I am right here with you, Sam.');
      d1.reply.end();

      const s2 = fakeReplyStream();
      const d2 = directSpeech(s2.stream, {
        voiceId: 'sonic-voice-1',
        textStream: makeTextStream(['I am right here with you, Sam.']),
        env: baseEnv,
        turnContext: {
          userRequest: 'Just checking in today.',
          ontologyAffect: { sensitivity: 'let_them_lead', affect: { valence: -0.8 } },
        },
        onPlan: (s) => {
          flagOffSummary = s;
        },
      });
      d2.reply.push('I am right here with you, Sam.');
      d2.reply.end();

      expect(s2.pushed).toEqual(s1.pushed);
      expect(flagOffSummary?.speed).toBe(baselineSummary?.speed);
      expect(flagOffSummary?.volume).toBe(baselineSummary?.volume);
      expect(flagOffSummary?.emotion).toBe(baselineSummary?.emotion);
      expect(flagOffSummary?.ontologySoftened).toBeUndefined();
    });

    it('softens speed, volume, emotion, and suppresses laughter for sensitivity=let_them_lead', () => {
      const env = {
        SPEECH_DIRECTOR: 'live',
        SPEECH_DIRECTOR_LAUGHTER: 'live',
        VOICE_ATTUNE: 'on',
        ONTOLOGY_COMPOUNDING_WIRES: 'on',
      };
      let summary: PlanSummary | undefined;
      const sink = fakeReplyStream();
      const directed = directSpeech(sink.stream, {
        voiceId: 'sonic-voice-1',
        textStream: makeTextStream([
          'Haha that sounds wild, Sam! Tell me more when you are ready.',
        ]),
        env,
        turnContext: {
          userRequest: 'Mia mentioned the anniversary is next week.',
          ontologyAffect: {
            sensitivity: 'let_them_lead',
            affect: { valence: -0.75, label: 'grief' },
          },
        },
        onPlan: (s) => {
          summary = s;
        },
      });
      directed.reply.push('Haha that sounds wild, Sam! Tell me more when you are ready.');
      directed.reply.end();

      expect(summary).toBeDefined();
      expect(summary!.ontologySoftened).toBe(true);
      expect(summary!.speed).toBeLessThanOrEqual(0.86);
      expect(summary!.volume).toBeLessThanOrEqual(0.85);
      expect(['calm', 'sympathetic']).toContain(summary!.emotion);
      expect(summary!.laughter).toBeUndefined();
      expect(sink.pushed.join('')).not.toContain('[laughter]');
    });

    it('softens speech on high-probability risk prediction (>= 0.7)', () => {
      const env = {
        SPEECH_DIRECTOR: 'live',
        ONTOLOGY_COMPOUNDING_WIRES: 'on',
      };
      let summary: PlanSummary | undefined;
      const sink = fakeReplyStream();
      const directed = directSpeech(sink.stream, {
        voiceId: 'sonic-voice-1',
        textStream: makeTextStream(['Take a breath, we can take this one step at a time.']),
        env,
        turnContext: {
          ontologyAffect: {
            sensitivity: 'normal',
            riskPrediction: { kind: 'risk', probability: 0.82, domain: 'sleep' },
          },
        },
        onPlan: (s) => {
          summary = s;
        },
      });
      directed.reply.push('Take a breath, we can take this one step at a time.');
      directed.reply.end();

      expect(summary?.ontologySoftened).toBe(true);
      expect(summary?.speed).toBeLessThanOrEqual(0.86);
      expect(summary?.volume).toBeLessThanOrEqual(0.85);
    });
  });

  describe('Wire 2: ego_v2 / Causal / BDI / Curiosity -> Deliberator & ContextPacket', () => {
    const signals = {
      causalChains: [
        {
          id: 'c1',
          cause: 'late work sprint',
          effect: 'skipped Biscuit walk and short sleep',
          hops: 2,
          confidence: 0.84,
        },
      ],
      bdiDrifts: [
        {
          id: 'b1',
          statedValue: 'protect quiet evenings with Mia',
          observedPattern: 'three late-night calls this week',
          driftScore: 0.78,
        },
      ],
      curiosityCandidates: [
        {
          id: 'q1',
          question: 'How did the Sunday hike feel after the busy week?',
          priority: 0.9,
          sensitivity: 'normal' as const,
        },
        {
          id: 'q2',
          question: 'Should we talk about the delicate loss?',
          priority: 0.99,
          sensitivity: 'let_them_lead' as const,
        },
      ],
    };

    it('keeps Deliberator prompt and ContextPacket byte-identical when flag is off', () => {
      vi.stubEnv('ONTOLOGY_COMPOUNDING_WIRES', 'off');
      const lines = [
        { speaker: 'user' as const, text: 'I feel torn about taking on another project.' },
      ];
      const basePrompt = buildDeliberationPrompt(lines, 'Biscuit is their dog.', 'Sam');
      const withSignalsOff = buildDeliberationPrompt(
        lines,
        'Biscuit is their dog.',
        'Sam',
        '',
        undefined,
        signals
      );
      expect(withSignalsOff).toBe(basePrompt);

      const basePacket = assembleContextPacket({ persona: 'Ferni', now: 1_760_000_000_000 });
      const packetOff = assembleContextPacket({
        persona: 'Ferni',
        now: 1_760_000_000_000,
        ontologySignals: signals,
      });
      expect(packetOff.text).toBe(basePacket.text);
      vi.unstubAllEnvs();
    });

    it('injects causal, BDI drift, and safe curiosity signals while suppressing let_them_lead', async () => {
      vi.stubEnv('ONTOLOGY_COMPOUNDING_WIRES', 'on');
      const seenPrompts: string[] = [];
      const deliberator = new Deliberator({
        sessionId: 'sess-sam-1',
        userName: 'Sam',
        think: async (_sys, prompt) => {
          seenPrompts.push(prompt);
          return { text: '{"kind":"none"}' };
        },
      });
      await deliberator.observe(
        [
          {
            speaker: 'user',
            text: 'I am torn and not sure whether to accept this extra project right now.',
          },
          { speaker: 'ferni', text: 'What feels heaviest about it?' },
        ],
        null,
        '',
        '',
        undefined,
        signals
      );

      expect(seenPrompts).toHaveLength(1);
      expect(seenPrompts[0]).toContain('Causal (2-hop)');
      expect(seenPrompts[0]).toContain('Value-action drift');
      expect(seenPrompts[0]).toContain('Sunday hike');
      expect(seenPrompts[0]).not.toContain('delicate loss');

      const packet = assembleContextPacket({
        persona: 'Ferni',
        now: 1_760_000_000_000,
        ontologySignals: signals,
      });
      expect(packet.text).toContain('causal 2-hop');
      expect(packet.text).toContain('value-action drift');
      expect(packet.text).not.toContain('delicate loss');
      vi.unstubAllEnvs();
    });
  });

  describe('Wire 3 & Wire 4: Moment Radar -> read-only draft staging & Nightly Dream -> style_profile', () => {
    const predictions: MomentPrediction[] = [
      {
        id: 'pred-high',
        userId: 'uid-sam-1',
        kind: 'anticipation',
        domain: 'family',
        probability: 0.85,
        suggestedChannel: 'in_app_card',
        draftSummary: 'Draft check-in card for dinner planning with Mia',
        expiresAtIso: '2026-12-12T00:00:00.000Z',
      },
      {
        id: 'pred-low',
        userId: 'uid-sam-1',
        kind: 'opportunity',
        domain: 'habits',
        probability: 0.74,
        suggestedChannel: 'voice',
        draftSummary: 'Below threshold should skip',
        expiresAtIso: '2026-12-12T00:00:00.000Z',
      },
      {
        id: 'pred-held',
        userId: 'uid-sam-1',
        kind: 'risk',
        domain: 'focus',
        probability: 0.92,
        suggestedChannel: 'sms_draft',
        draftSummary: 'Focus hold must skip',
        expiresAtIso: '2026-12-12T00:00:00.000Z',
        focusHold: true,
      },
    ];

    it('is a no-op when flag is off', async () => {
      const env = { ONTOLOGY_COMPOUNDING_WIRES: 'off' };
      const res = await runNightlyDreamCycle({ userId: 'uid-sam-1', predictions }, {}, env);
      expect(res.ran).toBe(false);
      expect(res.skippedReason).toBe('flag_off');
      expect(res.stagedDrafts).toEqual([]);
      expect(
        await stageReadOnlyDraft(
          {
            predictionId: 'p1',
            userId: 'uid-sam-1',
            kind: 'opportunity',
            domain: 'habits',
            probability: 0.9,
            suggestedChannel: 'in_app_card',
            draftSummary: 'No-op',
            expiresAtIso: '2026-12-12T00:00:00.000Z',
          },
          undefined,
          env
        )
      ).toBeNull();
    });

    it('stages read-only drafts for probability >= 0.75 and invokes bounded style_profile hook', async () => {
      const env = { ONTOLOGY_COMPOUNDING_WIRES: 'on' };
      const savedDrafts: StagedDraftCard[] = [];
      const savedProfiles: Array<{ userId: string; replyLength: number; laugh: number }> = [];

      const res = await runNightlyDreamCycle(
        {
          userId: 'uid-sam-1',
          predictions,
          styleProposal: {
            replyLength: 2.2, // clamped to 1.5
            laugh: 0.2, // clamped to 0.5
            source: 'nightly_dream',
          },
        },
        {
          draftStore: {
            saveDraft: async (card) => {
              savedDrafts.push(card);
            },
          },
          onStyleProposal: async (uid, proposal) => {
            await applyNightlyStyleProfileHook(
              uid,
              proposal,
              {
                safety: { minorHeld: false, activeCrisis: false, guardReadable: true },
                baseProfile: { replyLength: 1, laugh: 1, opinion: 1, filler: 1 },
                hook: async (id, merged) => {
                  savedProfiles.push({
                    userId: id,
                    replyLength: merged.replyLength,
                    laugh: merged.laugh,
                  });
                },
              },
              env
            );
          },
        },
        env
      );

      expect(res.ran).toBe(true);
      expect(res.stagedDrafts).toHaveLength(1);
      expect(savedDrafts).toHaveLength(1);
      expect(savedDrafts[0].predictionId).toBe('pred-high');
      expect(savedDrafts[0].status).toBe('staged_draft');
      expect(savedDrafts[0].requiresApproval).toBe(true);
      expect(savedDrafts[0].externalSendExecuted).toBe(false);
      expect(savedDrafts[0].payloadSha256).toMatch(/^[a-f0-9]{64}$/);
      expect(res.styleHookInvoked).toBe(true);
      expect(savedProfiles).toEqual([{ userId: 'uid-sam-1', replyLength: 1.5, laugh: 0.5 }]);
    });

    it('skips minor-held accounts fail-closed in Nightly Dream and style_profile hook', async () => {
      const env = { ONTOLOGY_COMPOUNDING_WIRES: 'on' };
      const dream = await runNightlyDreamCycle(
        { userId: 'uid-minor-1', minorHeld: true, predictions },
        {},
        env
      );
      expect(dream.ran).toBe(false);
      expect(dream.skippedReason).toBe('minor_held');

      const hookRes = await applyNightlyStyleProfileHook(
        'uid-minor-1',
        { replyLength: 1.1, source: 'nightly_dream' },
        { minorHeld: true },
        env
      );
      expect(hookRes.applied).toBe(false);
      expect(hookRes.reason).toBe('minor_held');
    });
  });

  describe('Wire 5: Source-Record Port sensor adapter contracts & L5 coordinator', () => {
    it('validates W7 HealthKit, EventKit, Contacts, and R2 place_arrival contracts', async () => {
      const env = { ONTOLOGY_COMPOUNDING_WIRES: 'on' };
      const payloads: SensorPortPayload[] = [
        {
          kind: 'healthkit_daily_totals',
          userId: 'uid-sam-1',
          observedAtIso: '2026-12-10T08:00:00.000Z',
          windowDays: 35,
          dailyTotals: [{ dateIso: '2026-12-09', steps: 8200, sleepMinutes: 430 }],
        },
        {
          kind: 'eventkit_call_snapshot',
          userId: 'uid-sam-1',
          observedAtIso: '2026-12-10T08:00:00.000Z',
          ephemeralCallOnly: true,
          slots: [
            {
              eventHash: 'ev-hash-1',
              startIso: '2026-12-10T14:00:00.000Z',
              endIso: '2026-12-10T15:00:00.000Z',
              busyState: 'busy',
            },
          ],
        },
        {
          kind: 'contacts_uri_hint',
          userId: 'uid-sam-1',
          observedAtIso: '2026-12-10T08:00:00.000Z',
          contactUri: 'cn://contact-mia-01',
          relationshipRole: 'partner',
        },
        {
          kind: 'place_arrival_geofence',
          userId: 'uid-sam-1',
          observedAtIso: '2026-12-10T08:00:00.000Z',
          eventType: 'place_arrival',
          placeId: 'place-home-1',
          placeKind: 'home',
        },
      ];

      const summary = await runNightlyOntologyWires(
        { userId: 'uid-sam-1', predictions: [], sensorPayloads: payloads },
        env
      );
      expect(summary.ran).toBe(true);
      expect(summary.sensorOutcomes.every((o) => o.ok)).toBe(true);

      // Fail-closed contract boundaries:
      expect(
        adaptSensorSourceRecord(
          {
            kind: 'healthkit_daily_totals',
            userId: 'uid-sam-1',
            observedAtIso: '2026-12-10T08:00:00.000Z',
            windowDays: 36,
            dailyTotals: [],
          },
          env
        )
      ).toEqual({ ok: false, reason: 'window_exceeds_35_days' });

      expect(
        adaptSensorSourceRecord(
          {
            kind: 'healthkit_daily_totals',
            userId: 'uid-sam-1',
            observedAtIso: '2026-12-10T08:00:00.000Z',
            windowDays: 7,
            dailyTotals: [],
            containsRawSamples: true,
          },
          env
        )
      ).toEqual({ ok: false, reason: 'raw_samples_forbidden' });

      expect(
        adaptSensorSourceRecord(
          {
            kind: 'place_arrival_geofence',
            userId: 'uid-sam-1',
            observedAtIso: '2026-12-10T08:00:00.000Z',
            eventType: 'place_arrival',
            placeId: 'place-home-1',
            placeKind: 'home',
            rawCoordinatesProvided: true,
          },
          env
        )
      ).toEqual({ ok: false, reason: 'raw_coordinates_forbidden' });
    });
  });
});
