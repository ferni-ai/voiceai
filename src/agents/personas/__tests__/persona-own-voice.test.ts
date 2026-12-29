/**
 * PERSONA_OWN_VOICE (#6462): each teammate's sheet takes its "How you talk" from the bundle's
 * identity/voice.md. Off, the sheet is exactly today's. On, the shared template is gone, every
 * other section is untouched, and no two teammates' speaking styles read alike.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { characterSheet } from '../character-spark.js';

const TEAM = [
  'ferni',
  'maya-santos',
  'peter-john',
  'alex-chen',
  'jordan-taylor',
  'nayan-patel',
  'john-bogle',
  'joel-dickson',
] as const;

const TEMPLATE =
  'You talk like someone on the phone, not like someone writing. Contractions, plain words';
const on = { PERSONA_OWN_VOICE: 'on', PERSONA_SPARK: 'on' };
const off = { PERSONA_OWN_VOICE: 'off', PERSONA_SPARK: 'on' };

afterEach(() => vi.unstubAllEnvs());

const section = (sheet: string, heading: string): string => {
  const start = sheet.indexOf(`## ${heading}\n`);
  const next = sheet.indexOf('\n## ', start + 3);
  return sheet.slice(start, next === -1 ? undefined : next);
};

/** Share of a's words that b has, in order (a cheap stand-in for difflib's ratio). */
function overlap(a: string, b: string): number {
  const x = a.toLowerCase().split(/\W+/).filter(Boolean);
  const y = b.toLowerCase().split(/\W+/).filter(Boolean);
  const dp: number[] = new Array<number>(y.length + 1).fill(0);
  for (const w of x) {
    let prev = 0;
    for (let j = 1; j <= y.length; j++) {
      const keep = dp[j];
      dp[j] = w === y[j - 1] ? prev + 1 : Math.max(dp[j], dp[j - 1]);
      prev = keep;
    }
  }
  return (2 * dp[y.length]) / (x.length + y.length);
}

describe('PERSONA_OWN_VOICE off', () => {
  it("keeps today's sheet, shared template and all", async () => {
    for (const id of TEAM) {
      const sheet = (await characterSheet(id, off)) ?? '';
      expect(section(sheet, 'How you talk')).toContain('Contractions, plain words');
    }
  });
});

describe('PERSONA_OWN_VOICE on', () => {
  it('gives every teammate a "How you talk" of their own, with no shared template', async () => {
    const talks: string[] = [];
    for (const id of TEAM) {
      const sheet = (await characterSheet(id, on)) ?? '';
      const talk = section(sheet, 'How you talk');
      expect(talk.length).toBeGreaterThan(400);
      expect(talk).not.toContain(TEMPLATE);
      talks.push(talk);
    }
    for (let i = 0; i < talks.length; i++) {
      for (let j = i + 1; j < talks.length; j++) {
        expect(overlap(talks[i], talks[j]), `${TEAM[i]} vs ${TEAM[j]}`).toBeLessThan(0.35);
      }
    }
  });

  it('leaves every other section of the sheet as it was', async () => {
    for (const id of TEAM) {
      const before = (await characterSheet(id, off)) ?? '';
      const after = (await characterSheet(id, on)) ?? '';
      for (const heading of ['Your life', 'How you are with people', "Lines you don't cross"]) {
        expect(section(after, heading), `${id}: ${heading}`).toBe(section(before, heading));
      }
    }
  });

  it('keeps spoken-text rules: no em dashes or ellipses in any voice file', async () => {
    for (const id of TEAM) {
      const talk = section((await characterSheet(id, on)) ?? '', 'How you talk');
      expect(talk).not.toMatch(/\u2014|\u2026|\.\.\./);
    }
  });
});
