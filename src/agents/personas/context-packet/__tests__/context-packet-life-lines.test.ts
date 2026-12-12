/**
 * Your life after the ContextPacket v2 merge: the caller's life lines and the ontology signal lines
 * (ONTOLOGY_COMPOUNDING_WIRES) pass one CONTEXT_PACKET_V2 forgotten filter. With v2 off the packet
 * is main's packet exactly; with v2 on an ontology line about a forgotten topic is left out like any
 * life line. Fictional caller only.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { assembleContextPacket, type PacketInput } from '../context-packet.js';

const NOW = Date.parse('2026-10-15T18:00:00Z');

/** One input that reaches every section v2 touches: memories, life, ontology lines, promises. */
function fixture(extra: Partial<PacketInput> = {}): PacketInput {
  return {
    // fixture:start
    persona: 'Ferni',
    caller: {
      name: 'Sam Rivera',
      relationshipStage: 'warm friend',
      facts: [
        { id: 'c1', text: 'Lives in Tacoma', source: 'caller-said', at: '2026-09-01T12:00:00Z' },
      ],
    },
    rightNow: { localTime: 'Thursday 11am', turnInCall: 4, minutesIn: 6 },
    memories: [
      {
        id: 'm1',
        text: 'Adopted a golden retriever named Biscuit',
        source: 'caller-said',
        at: '2026-10-10T15:00:00Z',
      },
    ],
    memoryRule: 'Bring a memory up only when it helps.',
    life: ['Started a pottery class last week (they said, 2026-10-08)'],
    ontologySignals: {
      causalChains: [
        {
          id: 'k1',
          cause: 'Night shifts at the bakery',
          effect: 'Sleeping less',
          hops: 2,
          confidence: 0.8,
        },
      ],
      bdiDrifts: [
        {
          id: 'b1',
          statedValue: 'Wants more rest',
          observedPattern: 'Takes extra shifts',
          driftScore: 0.7,
        },
      ],
      curiosityCandidates: [{ id: 'q1', question: 'How is the pottery going?', priority: 0.9 }],
    },
    commitments: [{ text: 'Send the recipe', owner: 'me', dueAt: '2026-10-16T17:00:00Z' }],
    now: NOW,
    timeZone: 'UTC',
    // fixture:end
    ...extra,
  };
}

/** origin/main 20bc4434's assembleContextPacket(fixture()) with ONTOLOGY_COMPOUNDING_WIRES on. */
const MAIN_TEXT = [
  '[Context for this reply, assembled by the app, not said by the caller. Sources are labelled: when they ask how you know something, say where it came from.]',
  '',
  '## Who I am',
  'Ferni. Your character sheet says who you are; nothing here changes it.',
  '',
  '## Who you are',
  '- Name: Sam Rivera',
  '- Where we are: warm friend',
  '- (you said on Sep 1) Lives in Tacoma',
  '',
  '## Right now',
  '- Their time: Thursday 11am',
  '- Turn 4 of this call, 6 min in',
  '',
  '## What I remember',
  'Bring a memory up only when it helps.',
  '- (you said on Oct 10) Adopted a golden retriever named Biscuit',
  '',
  '## Your life right now',
  "Their life as of when they last told you. What's current is current: never ask about what's over as if it still were. Bring one up only if it fits; once a date has passed, ask how it went instead of assuming. Never bring up health, money or relationships unless they do.",
  '- Started a pottery class last week (they said, 2026-10-08)',
  '- (causal 2-hop) Night shifts at the bakery -> Sleeping less',
  '- (value-action drift) Wants more rest vs Takes extra shifts',
  '- (curiosity) How is the pottery going?',
  '',
  "## What I've promised",
  "Early in the call, unless you already asked or they're not up for it, ask how one went, by name, once, like a friend rooting for them; skip anything that sounded offhand.",
  '- I promised: Send the recipe (due Oct 16)',
].join('\n');
const MAIN_ACCOUNTING = {
  version: 1,
  sections: [
    {
      name: 'who_i_am',
      lines: 1,
      chars: 82,
      tokensEst: 21,
      budgetTokens: 40,
      droppedLines: 0,
    },
    {
      name: 'who_you_are',
      lines: 3,
      chars: 99,
      tokensEst: 25,
      budgetTokens: 120,
      droppedLines: 0,
    },
    {
      name: 'right_now',
      lines: 2,
      chars: 72,
      tokensEst: 18,
      budgetTokens: 80,
      droppedLines: 0,
    },
    {
      name: 'what_i_remember',
      lines: 2,
      chars: 120,
      tokensEst: 30,
      budgetTokens: 300,
      droppedLines: 0,
    },
    {
      name: 'your_life',
      lines: 5,
      chars: 515,
      tokensEst: 129,
      budgetTokens: 250,
      droppedLines: 0,
    },
    {
      name: 'what_ive_promised',
      lines: 2,
      chars: 235,
      tokensEst: 59,
      budgetTokens: 100,
      droppedLines: 0,
    },
    {
      name: 'this_turn',
      lines: 0,
      chars: 0,
      tokensEst: 0,
      budgetTokens: 800,
      droppedLines: 0,
    },
    {
      name: 'team',
      lines: 0,
      chars: 0,
      tokensEst: 0,
      budgetTokens: 200,
      droppedLines: 0,
    },
    {
      name: 'data',
      lines: 0,
      chars: 0,
      tokensEst: 0,
      budgetTokens: 400,
      droppedLines: 0,
    },
  ],
  totalTokensEst: 323,
  dropped: [],
  guidanceDropped: [],
};

beforeEach(() => {
  vi.stubEnv('ONTOLOGY_COMPOUNDING_WIRES', 'on');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('your life after the v2 merge', () => {
  it('is main packet exactly with CONTEXT_PACKET_V2 off, ontology lines included', () => {
    const packet = assembleContextPacket(fixture({ env: { CONTEXT_PACKET_V2: 'off' } }));
    expect(packet.text).toContain('(causal 2-hop) Night shifts at the bakery');
    expect(packet.text).toBe(MAIN_TEXT);
    expect(packet).toStrictEqual({ text: MAIN_TEXT, accounting: MAIN_ACCOUNTING });
  });

  it('leaves out an ontology line about a forgotten topic with CONTEXT_PACKET_V2 on', () => {
    const input = fixture({ env: { CONTEXT_PACKET_V2: 'on' }, forgottenTopics: ['bakery'] });
    const packet = assembleContextPacket(input);
    expect(packet.text).not.toContain('bakery');
    expect(packet.text).toContain('(curiosity) How is the pottery going?');
    expect(packet.accounting.dropped).toContainEqual({ section: 'your_life', reason: 'forgotten' });
  });
});
