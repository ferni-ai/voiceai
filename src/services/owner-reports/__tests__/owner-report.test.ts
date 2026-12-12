import { describe, expect, it } from 'vitest';
import { REPORT_LINE_MAX, channelOrder, reportKey, reportLine } from '../index.js';

describe('reportKey', () => {
  it('gives the same key for the same finished thing, so it is told once', () => {
    expect(reportKey('workflow', 'run-42')).toBe(reportKey('workflow', 'run-42'));
    expect(reportKey('workflow', 'run-42')).not.toBe(reportKey('routine', 'run-42'));
  });

  it('makes a key Firestore can use as a document id', () => {
    const key = reportKey('goal', 'goals/abc def.1');
    expect(key).toBe('goal_goals_abc_def_1');
    expect(key).not.toContain('/');
    expect(reportKey('errand', 'x'.repeat(500)).length).toBeLessThanOrEqual(187);
  });
});

describe('channelOrder', () => {
  it('texts only when it needs them and texts are on, with push behind it', () => {
    expect(channelOrder(true, true)).toEqual(['text', 'push']);
  });

  it('pushes when it is only news, or texts are off', () => {
    expect(channelOrder(false, true)).toEqual(['push']);
    expect(channelOrder(true, false)).toEqual(['push']);
  });
});

describe('reportLine', () => {
  it('keeps no em dash or ellipsis (voice text rules)', () => {
    const line = reportLine('Your Sunday plan ran — three reminders set… all good...');
    expect(line).toBe('Your Sunday plan ran, three reminders set. all good.');
    expect(line).not.toMatch(/[—–…]/);
  });

  it('cuts a long line at a word and ends it with a full stop', () => {
    const line = reportLine(`${'word '.repeat(100)}end`);
    expect(line.length).toBeLessThanOrEqual(REPORT_LINE_MAX);
    expect(line.endsWith('word.')).toBe(true);
  });

  it('is empty for an empty headline', () => {
    expect(reportLine('   ')).toBe('');
  });
});
