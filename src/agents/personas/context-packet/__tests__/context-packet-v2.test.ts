import { describe, expect, it } from 'vitest';
import {
  assembleContextPacket,
  SECTION_BUDGETS,
  type KnownFact,
  type PacketInput,
} from '../context-packet.js';
import {
  PACKET_HEADER_V2,
  PRESENT_BEATS_MEMORY_RULE,
  knownFactFromCanonicalClaim,
  provenanceLabelV2,
  type CanonicalClaimLike,
} from '../context-packet-v2.js';

const NOW = Date.parse('2026-10-15T18:00:00Z');
const V1_ENV = { CONTEXT_PACKET_V2: 'off' };
const V2_ENV = { CONTEXT_PACKET_V2: 'on' };

function baseInput(extra: Partial<PacketInput> = {}): PacketInput {
  return {
    persona: 'Ferni',
    caller: { name: 'Sam Rivera', relationshipStage: 'warm friend' },
    memories: [
      {
        id: 'm1',
        text: 'Adopted a golden retriever named Biscuit',
        source: 'caller-said',
        at: '2026-10-10T15:00:00Z',
        v2: {
          origin: 'caller_quote',
          speaker: 'caller',
          sessionId: 's42',
          turnId: 't7',
          quoted: true,
          status: 'asserted',
        },
      },
    ],
    now: NOW,
    timeZone: 'UTC',
    ...extra,
  };
}

function makeClaim(
  id: string,
  value: string,
  extra: Partial<CanonicalClaimLike> = {}
): CanonicalClaimLike {
  return {
    id,
    subjectId: 'self',
    attribute: 'note',
    value,
    learnedAt: '2026-10-01T10:00:00Z',
    retiredAt: null,
    forgottenAt: null,
    confidence: 0.9,
    epistemicState: 'asserted',
    provenanceSpan: { speaker: 'caller', utteredAt: '2026-10-01T10:00:00Z' },
    ...extra,
  };
}

describe('ContextPacket v2 (R3)', () => {
  it('stays byte-identical when CONTEXT_PACKET_V2 is off', () => {
    const baseline = assembleContextPacket({
      persona: 'Ferni',
      caller: { name: 'Sam Rivera', relationshipStage: 'warm friend' },
      memories: [
        {
          id: 'm1',
          text: 'Adopted a golden retriever named Biscuit',
          source: 'caller-said',
          at: '2026-10-10T15:00:00Z',
        },
      ],
      now: NOW,
      timeZone: 'UTC',
    });

    const withV2FieldsFlagOff = assembleContextPacket(
      baseInput({
        env: V1_ENV,
        forgottenTopics: ['Biscuit'],
        claims: [
          {
            id: 'c1',
            subjectId: 'person:mia',
            attribute: 'role',
            value: 'sister in Portland',
            learnedAt: '2026-10-11T12:00:00Z',
            retiredAt: null,
            forgottenAt: null,
            confidence: 0.9,
            epistemicState: 'asserted',
          },
        ],
      })
    );

    expect(withV2FieldsFlagOff.text).toBe(baseline.text);
    expect(withV2FieldsFlagOff.accounting).toEqual(baseline.accounting);
    expect(withV2FieldsFlagOff.accounting.version).toBe(1);
  });

  it('formats exact turn-span provenance labels for quotes, paraphrases, external sources, contested, and inferences', () => {
    const quoteFact: KnownFact = {
      id: 'q1',
      text: 'Prefers morning calls',
      source: 'caller-said',
      at: '2026-10-10T15:00:00Z',
      v2: {
        origin: 'caller_quote',
        speaker: 'caller',
        sessionId: 's42',
        turnId: 't7',
        quoted: true,
        scope: ['work_emails_only'],
      },
    };
    expect(provenanceLabelV2(quoteFact, 'Ferni', NOW, 'UTC')).toBe(
      '[heard call #s42/t7, Oct 10, quoted] [scope: work_emails_only]'
    );

    const paraphraseFact: KnownFact = {
      id: 'p1',
      text: 'Mia visited last weekend',
      source: 'caller-said',
      at: '2026-10-11T15:00:00Z',
      learnedBy: 'Maya',
      v2: { origin: 'caller_paraphrase', speaker: 'caller', sessionId: 's43' },
    };
    expect(provenanceLabelV2(paraphraseFact, 'Ferni', NOW, 'UTC')).toBe(
      '[heard by Maya call #s43, Oct 11, paraphrased]'
    );

    const inferredFact: KnownFact = {
      id: 'i1',
      text: 'Seems energized after walks with Biscuit',
      source: 'noticed',
      at: '2026-10-12T15:00:00Z',
      v2: { origin: 'inferred', speaker: 'system_inference', status: 'hypothesized' },
    };
    expect(provenanceLabelV2(inferredFact, 'Ferni', NOW, 'UTC')).toBe(
      '[inferred — unconfirmed, Oct 12]'
    );

    const externalFact: KnownFact = {
      id: 'e1',
      text: 'Flight to Seattle departs 8am',
      source: 'caller-said',
      at: '2026-10-13T15:00:00Z',
      v2: { origin: 'external_source', speaker: 'external_source' },
    };
    expect(provenanceLabelV2(externalFact, 'Ferni', NOW, 'UTC')).toBe('[external source, Oct 13]');

    const contestedFact: KnownFact = {
      id: 'c1',
      text: 'Works remotely on Fridays',
      source: 'caller-said',
      at: '2026-10-09T15:00:00Z',
      v2: { status: 'contested', sessionId: 's40' },
    };
    expect(provenanceLabelV2(contestedFact, 'Ferni', NOW, 'UTC')).toBe(
      '[contested — verify, call #s40, Oct 9]'
    );
  });

  it('includes Present-Beats-Memory and MemSyco anti-sycophancy grounding rules when CONTEXT_PACKET_V2 is on', () => {
    const packet = assembleContextPacket(baseInput({ env: V2_ENV }));
    expect(packet.accounting.version).toBe(2);
    expect(packet.text).toContain(PACKET_HEADER_V2);
    expect(packet.text).toContain(PRESENT_BEATS_MEMORY_RULE);
    expect(packet.text).toContain('Present-Beats-Memory');
    expect(packet.text).toContain('Anti-sycophancy');
    expect(packet.text).toContain('Cite provenance naturally');
    expect(packet.text).toContain('[heard call #s42/t7, Oct 10, quoted]');
  });

  it('excludes forgotten, retracted, superseded, and callee-quarantined claims with zero leaks', () => {
    const claims: CanonicalClaimLike[] = [
      makeClaim('live-1', 'Portland', {
        subjectId: 'person:mia',
        attribute: 'city',
        learnedAt: '2026-10-10T10:00:00Z',
        confidence: 0.92,
        provenanceSpan: {
          speaker: 'caller',
          sessionId: 's99',
          turnId: 't2',
          quotePreview: 'Mia moved to Portland',
          utteredAt: '2026-10-10T10:00:00Z',
        },
      }),
      makeClaim('forgotten-1', 'Forgotten dentist phobia', { forgottenAt: '2026-10-05T10:00:00Z' }),
      makeClaim('retracted-1', 'Strictly vegan', {
        attribute: 'diet',
        retractedByUser: true,
        epistemicState: 'retracted',
      }),
      makeClaim('callee-1', 'Callee third-party rumor about Sam Rivera', {
        confidence: 0.8,
        epistemicState: 'quarantined',
        provenanceSpan: { speaker: 'callee', utteredAt: '2026-10-03T10:00:00Z' },
      }),
      makeClaim('superseded-1', 'Old warehouse role', {
        attribute: 'job',
        retiredAt: '2026-10-01T10:00:00Z',
        epistemicState: 'superseded',
      }),
    ];

    const packet = assembleContextPacket({
      persona: 'Ferni',
      claims,
      memories: [
        {
          id: 'topic-leak',
          text: 'Mentioned 555-0192 parking permit',
          source: 'caller-said',
          at: '2026-10-10T10:00:00Z',
        },
      ],
      life: ['parking permit expires Friday', 'walk Biscuit every morning'],
      forgottenTopics: ['parking permit'],
      now: NOW,
      timeZone: 'UTC',
      env: V2_ENV,
    });

    expect(packet.text).toContain('Mia — city: Portland');
    expect(packet.text).toContain('[heard call #s99/t2, Oct 10, quoted]');
    expect(packet.text).toContain('walk Biscuit every morning');
    expect(packet.text).not.toContain('Forgotten dentist phobia');
    expect(packet.text).not.toContain('Strictly vegan');
    expect(packet.text).not.toContain('Callee third-party rumor');
    expect(packet.text).not.toContain('Old warehouse role');
    expect(packet.text).not.toContain('parking permit');

    const reasons = new Map(packet.accounting.dropped.map((d) => [d.id ?? d.section, d.reason]));
    expect(reasons.get('forgotten-1')).toBe('forgotten');
    expect(reasons.get('retracted-1')).toBe('retracted');
    expect(reasons.get('callee-1')).toBe('quarantined');
    expect(reasons.get('superseded-1')).toBe('superseded');
    expect(reasons.get('topic-leak')).toBe('forgotten');
    expect(reasons.get('your_life')).toBe('forgotten');
  });

  it('enforces tight section token budget in v2 even when memoriesWhole is set', () => {
    const manyMemories: KnownFact[] = Array.from({ length: 30 }, (_, i) => ({
      id: `m-${i}`,
      text: `Sam Rivera note #${i}: weekly hiking trail report with Biscuit near Cedar Ridge`,
      source: 'caller-said',
      at: '2026-10-10T10:00:00Z',
      v2: { origin: 'caller_paraphrase', speaker: 'caller', sessionId: `s${i}` },
    }));
    const packet = assembleContextPacket({
      persona: 'Ferni',
      memories: manyMemories,
      memoriesWhole: true,
      now: NOW,
      timeZone: 'UTC',
      env: V2_ENV,
    });
    const memSection = packet.accounting.sections.find((s) => s.name === 'what_i_remember');
    expect(memSection?.tokensEst).toBeLessThanOrEqual(SECTION_BUDGETS.what_i_remember);
    expect(memSection?.droppedLines).toBeGreaterThan(0);
    expect(packet.accounting.dropped.some((d) => d.reason === 'budget')).toBe(true);
  });

  it('maps canonical callee claim to callee_quarantined origin in knownFactFromCanonicalClaim', () => {
    const fact = knownFactFromCanonicalClaim({
      id: 'cq1',
      subjectId: 'self',
      attribute: 'note',
      value: 'Third party remark',
      learnedAt: '2026-10-10T10:00:00Z',
      retiredAt: null,
      forgottenAt: null,
      confidence: 0.5,
      epistemicState: 'quarantined',
      provenanceSpan: { speaker: 'callee', utteredAt: '2026-10-10T10:00:00Z' },
    });
    expect(fact.v2?.origin).toBe('callee_quarantined');
  });
});
