/**
 * Multi-turn KV-cache prefix-stability CI regression suite (Wave 4 SOTA).
 *
 * Verifies that `splitStaticAndVolatilePrompt` + `buildPrefixFingerprint` keep
 * the static persona/system/tool prefix 100% SHA-256 identical across a
 * 10-turn voice conversation with continuously mutating timestamps, live
 * metrics, turn IDs, and per-turn memory snippets — sustaining >85% cacheable
 * prefix byte invariance.
 */

import { describe, expect, it } from 'vitest';

import {
  computePrefixFingerprint,
  splitStablePrefixAndVolatileSuffix,
  type PrefixToolDeclaration,
} from '../prefix-cache.js';

describe('kv-cache prefix-stability multi-turn invariance', () => {
  const staticPersonaInstructions = [
    '# Identity & Core Guidance',
    'You are Ferni, a warm, attentive, grounded voice companion.',
    'Keep spoken replies natural, concise, and emotionally attuned to the caller.',
    'Never fabricate memories, dates, or tool results; confirm before external outreach.',
    'Follow all safety, privacy, and honest-disclosure commitments without exception.',
    'Maintain consistent conversational rhythm and adapt pacing to caller comfort.',
    'Reference long-term context gently only when directly relevant to the turn.',
    'Confirm recipients, times, and content before sending email, SMS, or placing calls.',
  ]
    .join('\n')
    .repeat(4);

  const tools: PrefixToolDeclaration[] = [
    {
      name: 'get_weather',
      description: 'Check local weather forecast',
      parameters: { city: 'string' },
    },
    { name: 'create_reminder', description: 'Schedule a reminder', parameters: { when: 'string' } },
    {
      name: 'list_events',
      description: 'Read upcoming calendar events',
      parameters: { days: 'number' },
    },
    {
      name: 'search_notes',
      description: 'Search saved caller notes',
      parameters: { query: 'string' },
    },
  ];

  it('maintains 100% prefixSha256 invariance and >85% cacheable prefix ratio across 10 turns', () => {
    const fingerprints: string[] = [];
    const ratios: number[] = [];

    for (let turn = 1; turn <= 10; turn++) {
      const volatileTurnPrompt = [
        staticPersonaInstructions,
        '',
        `## Current Date & Time\nToday is 2026-12-15T10:${String(turn).padStart(2, '0')}:00Z (10:${String(turn).padStart(2, '0')} AM).`,
        '',
        `## Live Turn\nturn_id=turn_${turn} session_id=sess_alpha_${turn} [TURN_METRICS latency=${280 + turn * 7}ms]`,
        '',
        `[Background on what they said just above: caller mentioned task #${turn} at timestamp=179730000${turn}000]`,
      ].join('\n');

      const split = splitStablePrefixAndVolatileSuffix(volatileTurnPrompt);
      const shuffledTools = turn % 2 === 0 ? [...tools].reverse() : [...tools];
      const fp = computePrefixFingerprint({
        declarations: shuffledTools,
        staticPrefix: split.staticPrefix,
      });

      fingerprints.push(fp.prefixSha256);
      expect(fp.volatileTokensInPrefix).toBe(0);

      const cacheableRatio =
        split.staticPrefix.length / (split.staticPrefix.length + split.volatileSuffix.length);
      ratios.push(cacheableRatio);
    }

    // All 10 turns must produce the exact same prefix SHA-256 regardless of tool order or turn volatility
    expect(new Set(fingerprints).size).toBe(1);
    const minRatio = Math.min(...ratios);
    expect(minRatio).toBeGreaterThan(0.85);
  });

  it('isolates live prosody cues, rupture state, speculative hints, turn_count, and [SENTIENT_SUFFIX] into volatileSuffix', () => {
    const hashes: string[] = [];
    for (let turn = 1; turn <= 5; turn++) {
      const prompt = [
        staticPersonaInstructions,
        '',
        `turn_count=${turn} turn_index=${turn - 1}`,
        `Acoustic prosody (hesitant_mid_thought: F0 slope -${turn}.5 Hz/s, creak 0.2${turn}, -24 dBFS, 2.1 wps): leave room.`,
        `[SPECULATIVE_HINT next_intent=clarify_${turn}]`,
        `[RUPTURE_STATE level=${turn % 2 === 0 ? 'mild' : 'none'}]`,
        `[EPHEMERAL_MEMORY recall_evt_${turn}: updated Boston train]`,
        '',
        '[SENTIENT_SUFFIX]',
        `ephemeral_pacing=slow_${turn}`,
        `Dynamic per-turn voice guidance line ${turn}`,
      ].join('\n');

      const split = splitStablePrefixAndVolatileSuffix(prompt);
      const fp = computePrefixFingerprint({
        declarations: tools,
        staticPrefix: split.staticPrefix,
      });
      expect(fp.volatileTokensInPrefix).toBe(0);
      expect(split.staticPrefix).toBe(staticPersonaInstructions);
      expect(split.volatileSuffix).toContain('[SENTIENT_SUFFIX]');
      expect(split.volatileSuffix).toContain(`Dynamic per-turn voice guidance line ${turn}`);
      hashes.push(fp.prefixSha256);
    }
    expect(new Set(hashes).size).toBe(1);
  });
});
