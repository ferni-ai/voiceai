import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * The Rust media plane's barge-in detector (binary_protocol.rs) mirrors the Node yield
 * rules in duplex-fast-yield.ts. Both read the same mic frames when
 * RUST_DIRECT_WEBRTC_MIC_LOOP is on, so a threshold changed on one side only would make
 * the two detectors disagree. This row fails on any drift.
 */
const SHARED_THRESHOLDS = [
  'SINGLE_BURST_CONFIRM_MS',
  'ASSERTIVE_CONFIRM_MS',
  'ASSERTIVE_MIN_VOICED_MS',
  'ASSERTIVE_RMS_DB',
  'ASSERTIVE_MIN_ZCR',
  'CONSONANT_RMS_DB',
  'CONSONANT_MIN_ZCR',
  'CONSONANT_CONFIRM_MS',
  'CONSONANT_MIN_VOICED_MS',
  'FIRST_BURST_MIN_MS',
  'MULTI_BURST_MIN_GAP_MS',
  'MULTI_BURST_MAX_GAP_MS',
  'SECOND_BURST_MIN_MS',
  'MULTI_BURST_VOICED_MS',
] as const;

const tsSource = readFileSync(new URL('../duplex-fast-yield.ts', import.meta.url), 'utf8');
const rustSource = readFileSync(
  new URL('../../../../apps/rust-media-plane/src/binary_protocol.rs', import.meta.url),
  'utf8'
);

function constValue(source: string, pattern: (name: string) => RegExp, name: string): number {
  const matches = [...source.matchAll(pattern(name))];
  expect(matches, `${name}: exactly one definition`).toHaveLength(1);
  return Number(matches[0]?.[1]);
}

const tsConst = (name: string) => new RegExp(`^const ${name} = (-?[\\d.]+);$`, 'gm');
const rustConst = (name: string) =>
  new RegExp(`^(?:pub )?const ${name}: (?:u16|u32|f32) = (-?[\\d.]+);$`, 'gm');

describe('Rust and Node barge-in thresholds', () => {
  it.each(SHARED_THRESHOLDS)('%s is the same on both sides', (name) => {
    const node = constValue(tsSource, tsConst, name);
    const rust = constValue(rustSource, rustConst, name);
    expect(Number.isFinite(node)).toBe(true);
    expect(rust).toBe(node);
  });
});
