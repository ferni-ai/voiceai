/**
 * CONTACT_NAME_AS_SAID (#4471): the outbound prompt never has Ferni ask for, or
 * thank, someone as "my mom". Main's prompt said "ask for my mom warmly" and
 * "Thanks, my mom. Bye!", while the opener's own rule says never to call them that.
 * Real path: setOutboundCallContext (as the agent job stores it) → the outbound
 * prompt (outbound-call-context.ts). Fictional people (Sam, Linda).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { outboundCallContextBuilder, setOutboundCallContext } =
  await import('../../../intelligence/context-builders/external/outbound-call-context.js');
const { buildCallScript, selectScript } =
  await import('../../../tools/domains/telephony/scripts/index.js');

let n = 0;
/** The prompt Ferni gets for a call to `recipientName`, placed for Sam. */
async function promptTo(
  recipientName: string,
  over: { callType?: 'personal' | 'business'; fullContext?: true; mother?: true } = {}
): Promise<string> {
  const sessionId = `ob-name-${++n}`;
  setOutboundCallContext(sessionId, {
    callId: `call-${n}`,
    recipientName,
    recipientPhone: '+15555550100',
    purpose: 'check in on her',
    callType: over.callType ?? 'personal',
    objective: 'check in',
    script: '## CALL SCRIPT',
    complianceScript: '',
    mustConfirm: [],
    mustNotDo: [],
    informationToGather: [],
    userName: 'Sam',
    originalSessionId: 'sam-app-call',
    kind: 'on_behalf',
    ...(over.fullContext ? { fullContext: true as const } : {}),
    // As the agent job stores it from the signed dispatch (relationOf: "mom" → "mother").
    ...(over.mother ? { relationship: 'mother', relationshipGroup: 'family' as const } : {}),
  });
  const injections = await outboundCallContextBuilder.build({ services: { sessionId } } as never);
  return injections.map((i) => i.content).join('\n\n');
}

/** Lines that would have Ferni say "mom" to her as a name. */
const ADDRESSED_AS_MOM = /(?:calling:|ask for|Thanks,)\s+(?:my\s+)?mom\b/i;

beforeEach(() => vi.stubEnv('CALL_OPENING_AMD', 'off'));
afterEach(() => vi.unstubAllEnvs());

describe('CONTACT_NAME_AS_SAID on: the outbound prompt', () => {
  beforeEach(() => vi.stubEnv('CONTACT_NAME_AS_SAID', 'on'));

  it('a contact saved as "my mom" is asked for as Sam\'s mom and thanked without a name', async () => {
    for (const saved of ['my mom', 'Mom']) {
      const prompt = await promptTo(saved);
      expect(prompt, saved).not.toMatch(ADDRESSED_AS_MOM);
      expect(prompt, saved).toContain("You are calling: Sam's mom\n");
      expect(prompt, saved).toContain("ask for Sam's mom warmly");
      expect(prompt, saved).toContain('4. "Thanks. Bye!"');
    }
  });

  it('the closing thanks a named contact by first name on a personal call', async () => {
    expect(await promptTo('Linda Lee')).toContain('4. "Thanks, Linda. Bye!"');
    expect(await promptTo('Mom (Linda)')).toContain('4. "Thanks, Linda. Bye!"');
    expect(await promptTo('Linda Lee', { callType: 'business' })).toContain(
      '4. "Thanks, Linda Lee. Bye!"'
    );
  });

  it("with ON_BEHALF_FULL_CONTEXT too, the relation reading is that flag's, unchanged", async () => {
    const prompt = await promptTo('my mom', { fullContext: true });
    expect(prompt).not.toMatch(ADDRESSED_AS_MOM);
    expect(prompt).toContain("You are calling: Sam's mom\n");
    expect(prompt).toContain('4. "Thanks. Bye!"');
  });
});

describe('CONTACT_NAME_AS_SAID and ON_BEHALF_FULL_CONTEXT on: prompt and greeting agree', () => {
  /** The script greeting the placer builds for Sam's call (it never sees fullContext). */
  const greetingTo = (name: string): string =>
    buildCallScript(
      selectScript({ name, phone: '+15555550100', relationship: 'mother' }, 'check in').script,
      { userName: 'Sam', contactName: name, purpose: 'check in', objective: 'check_in' }
    );

  it('"Sam\'s mom" saved on Sam\'s call is a relation in both, never a name', async () => {
    vi.stubEnv('ON_BEHALF_FULL_CONTEXT', 'on');
    vi.stubEnv('CONTACT_NAME_AS_SAID', 'off');
    // Main + #4497: the prompt reads a relation, the greeting a name. The claim below can fail.
    expect(await promptTo("Sam's mom", { fullContext: true })).toContain(
      "You are calling: Sam's mom\n"
    );
    expect(greetingTo("Sam's mom")).toContain("Hi Sam's mom!");

    vi.stubEnv('CONTACT_NAME_AS_SAID', 'on');
    for (const saved of ["Sam's mom", 'my mom']) {
      const greeting = greetingTo(saved);
      expect(greeting, saved).toContain("Hi, is this Sam's mom? This is ");
      expect(greeting, saved).not.toMatch(/Hi (Sam's|my) mom!/);
      for (const prompt of [
        await promptTo(saved, { fullContext: true }),
        await promptTo(saved, { fullContext: true, mother: true }),
      ]) {
        expect(prompt, saved).toMatch(/You are calling: Sam's (mom|mother)\n/);
        expect(prompt, saved).toContain('4. "Thanks. Bye!"');
        expect(prompt, saved).not.toMatch(/Thanks, (Sam's|my) mom/);
      }
    }
  });

  it('a relation with a known first name greets and thanks by the name in both', async () => {
    vi.stubEnv('ON_BEHALF_FULL_CONTEXT', 'on');
    vi.stubEnv('CONTACT_NAME_AS_SAID', 'on');
    expect(greetingTo("Sam's mom (Linda)")).toContain('Hi Linda! This is ');
    const prompt = await promptTo("Sam's mom (Linda)", { fullContext: true, mother: true });
    expect(prompt).toContain('4. "Thanks, Linda. Bye!"');
  });
});

describe('CONTACT_NAME_AS_SAID off', () => {
  it("the prompt is main's: the saved name, as given", async () => {
    vi.stubEnv('CONTACT_NAME_AS_SAID', 'off');
    const prompt = await promptTo('my mom');
    expect(prompt).toContain('You are calling: my mom\n');
    expect(prompt).toContain('ask for my mom warmly');
    expect(prompt).toContain('4. "Thanks, my mom. Bye!"');
    expect(await promptTo('Linda Lee')).toContain('4. "Thanks, Linda Lee. Bye!"');
  });
});
