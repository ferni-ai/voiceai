/**
 * CONTACT_NAME_AS_SAID (#4471): the script a placed call's model reads greets the
 * person by the name in what was saved, never by who they are to the user. Main
 * stopped the opener's "Hi mom" (2026-10-18) but the script still said
 * "Hi my mom!". Drives selectScript + buildCallScript, the script
 * on-behalf-call-orchestrator.ts builds. Fictional people (Sam, Linda).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildCallScript, selectScript } from '../scripts/index.js';

const scriptTo = (name: string, relationship = 'mother'): string => {
  const contact = { name, phone: '+15555550100', relationship };
  return buildCallScript(selectScript(contact, 'check in on her').script, {
    userName: 'Sam',
    contactName: name,
    purpose: 'check in on her',
    objective: 'check_in',
  });
};

/** A greeting or a "calling ..." line that says "mom" to her as a name. */
const MOM_AS_A_NAME = /(?:Hi,?|calling)\s+(?:my\s+)?mom\b/i;

afterEach(() => vi.unstubAllEnvs());

describe('CONTACT_NAME_AS_SAID on: the call script', () => {
  it('a contact saved as "my mom" with no first name is asked for, never greeted "Hi my mom"', () => {
    vi.stubEnv('CONTACT_NAME_AS_SAID', 'off');
    expect(scriptTo('my mom')).toContain('Hi my mom!'); // main's words: the claim can fail

    vi.stubEnv('CONTACT_NAME_AS_SAID', 'on');
    for (const saved of ['my mom', 'Mom']) {
      const script = scriptTo(saved);
      expect(script, saved).not.toMatch(MOM_AS_A_NAME);
      expect(script, saved).toContain("Hi, is this Sam's mom? This is ");
      expect(script, saved).toContain("calling Sam's mom on behalf of Sam.");
    }
  });

  it('"Sam\'s mom" saved on Sam\'s call is his mom: asked for, never greeted "Hi Sam\'s mom!"', () => {
    vi.stubEnv('CONTACT_NAME_AS_SAID', 'off');
    expect(scriptTo("Sam's mom")).toContain("Hi Sam's mom!"); // main's words: the claim can fail

    vi.stubEnv('CONTACT_NAME_AS_SAID', 'on');
    const script = scriptTo("Sam's mom");
    expect(script).not.toContain("Hi Sam's mom!");
    expect(script).toContain("Hi, is this Sam's mom? This is ");
    expect(scriptTo("Sam's mom (Linda)")).toContain('Hi Linda! This is ');
  });

  it('someone else\'s relative is asked for, never greeted "Hi Jake\'s!" or by the saved phrase', () => {
    const relatives = [
      ["Jake's mom", "Hi, is this Jake's mom? This is "],
      ["Linda's husband", "Hi, is this Linda's husband? This is "],
      ["Jake's mom (Carol)", 'Hi Carol! This is '],
    ];
    vi.stubEnv('CONTACT_NAME_AS_SAID', 'off');
    for (const [saved] of relatives) expect(scriptTo(saved)).toContain(`Hi ${saved}!`); // main

    vi.stubEnv('CONTACT_NAME_AS_SAID', 'on');
    for (const [saved, hello] of relatives) {
      const script = scriptTo(saved);
      expect(script, saved).toContain(hello);
      expect(script, saved).not.toMatch(/Hi (Jake|Linda)['’]s\b/);
      expect(script, saved).not.toContain(`Hi ${saved}!`);
    }
  });

  it('a contact saved with a name is greeted by the first name', () => {
    vi.stubEnv('CONTACT_NAME_AS_SAID', 'off');
    expect(scriptTo('Linda Lee')).toContain('Hi Linda Lee!');

    vi.stubEnv('CONTACT_NAME_AS_SAID', 'on');
    for (const saved of ['Linda Lee', 'Mom (Linda)']) {
      const script = scriptTo(saved);
      expect(script, saved).toContain('Hi Linda! This is ');
      expect(script, saved).not.toMatch(MOM_AS_A_NAME);
    }
  });
});

describe('CONTACT_NAME_AS_SAID off', () => {
  it("the script is main's, byte for byte, for any contact and call type", () => {
    const contacts: Array<[string, string]> = [
      ['my mom', 'mother'],
      ['Linda Lee', 'friend'],
      ['Dr. Linda Park', 'doctor'],
      ['Linda Plumbing', 'plumber'],
    ];
    for (const [name, relationship] of contacts) {
      const unset = scriptTo(name, relationship);
      vi.stubEnv('CONTACT_NAME_AS_SAID', 'off');
      expect(scriptTo(name, relationship), name).toBe(unset);
      expect(unset, name).toContain(`calling ${name} on behalf of Sam.`);
      vi.unstubAllEnvs();
    }
    expect(scriptTo('my mom')).toContain('Hi my mom! This is ');
  });
});
