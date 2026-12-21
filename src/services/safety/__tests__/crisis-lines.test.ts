import { describe, expect, it, vi } from 'vitest';

import * as LINES from '../crisis-lines.js';
import { CRISIS_RESOURCES } from '../crisis-response.js';

const entries = Object.values(CRISIS_RESOURCES).flat();

describe('crisis lines', () => {
  it('are CRISIS_RESOURCES entries, not copies', () => {
    for (const line of Object.values(LINES)) expect(entries).toContain(line);
  });

  it('carry the numbers callers print', () => {
    expect(LINES.LIFELINE_988).toMatchObject({
      name: '988 Suicide & Crisis Lifeline',
      phone: '988',
      text: 'Text 988',
      chat: 'https://988lifeline.org/chat',
    });
    expect(LINES.CRISIS_TEXT_LINE.text).toBe('Text HOME to 741741');
    expect(LINES.DOMESTIC_VIOLENCE_HOTLINE).toMatchObject({
      phone: '1-800-799-7233',
      text: 'Text START to 88788',
    });
    expect(LINES.SUBSTANCE_HELPLINE.phone).toBe('1-800-662-4357');
    expect(LINES.CHILD_ABUSE_HOTLINE.phone).toBe('1-800-422-4453');
    expect(LINES.MENTAL_HEALTH_HELPLINE.text).toBe('Text NAMI to 62640');
  });

  it("send NAMI's text route to NAMI, not to Crisis Text Line under NAMI's weekday hours", () => {
    const nami = entries.filter((r) => r.name === 'NAMI Helpline');
    expect(nami.length).toBeGreaterThan(1);
    for (const r of nami) {
      expect(r.text ?? '').not.toContain('741741');
      expect(r.available).toContain('closed federal holidays');
    }
  });

  it('lead a panic attack with the 24/7 988 line, not a weekday-only one', () => {
    const first = CRISIS_RESOURCES.panic_attack[0];
    expect(first).toMatchObject({ name: LINES.LIFELINE_988.name, phone: '988', available: '24/7' });
  });

  it('lead eating-disorder crisis with 24/7 lines and never file 741741 under weekday hours (#4885)', () => {
    const ed = CRISIS_RESOURCES.eating_disorder_crisis;
    expect(ed[0]).toMatchObject({ name: LINES.LIFELINE_988.name, phone: '988', available: '24/7' });
    const textRoutes = ed.filter((r) => r.text?.includes('741741'));
    expect(textRoutes.length).toBeGreaterThan(0);
    for (const r of textRoutes) {
      expect(r.name).toBe(LINES.CRISIS_TEXT_LINE.name);
      expect(r.available).toBe('24/7');
    }
    expect(LINES.EATING_DISORDER_HELPLINE).toMatchObject({
      name: 'ANAD Eating Disorders Helpline',
      phone: '1-888-375-7767',
      available: 'M-F 10am-10pm ET',
    });
    expect(ed.some((r) => r.phone === '1-866-662-1235')).toBe(true);
    expect(ed.some((r) => r.phone === '1-800-931-2237')).toBe(false);
  });

  it('give each name and number one line, so a rewrite back to a reference is unambiguous', () => {
    const values = Object.values(LINES).flatMap((l) =>
      [l.name, l.phone, l.text, l.chat].filter((v): v is string => typeof v === 'string')
    );
    expect(new Set(values).size).toBe(values.length);
  });

  it('are the first CRISIS_RESOURCES entry with their name', () => {
    for (const line of Object.values(LINES))
      expect(line).toBe(entries.find((r) => r.name === line.name));
  });

  it('throw on load when the first entry with a name lacks a field, instead of reading a later one', async () => {
    // A later entry with the same name still has the field, so falling through would load.
    expect(entries.filter((r) => r.name === 'NAMI Helpline' && r.phone).length).toBeGreaterThan(1);
    const load = async (emptyFirstNamiPhone: boolean) => {
      vi.resetModules();
      vi.doMock('../crisis-response.js', async (importOriginal) => {
        const real = await importOriginal<typeof import('../crisis-response.js')>();
        let first = emptyFirstNamiPhone;
        const resources = Object.fromEntries(
          Object.entries(real.CRISIS_RESOURCES).map(([type, list]) => [
            type,
            list.map((r) => {
              if (!first || r.name !== 'NAMI Helpline') return r;
              first = false;
              return { ...r, phone: '' };
            }),
          ])
        );
        return { ...real, CRISIS_RESOURCES: resources };
      });
      try {
        return await import('../crisis-lines.js');
      } finally {
        vi.doUnmock('../crisis-response.js');
        vi.resetModules();
      }
    };
    await expect(load(false)).resolves.toHaveProperty('MENTAL_HEALTH_HELPLINE');
    await expect(load(true)).rejects.toThrow('first "NAMI Helpline" entry has no phone');
  });
});
