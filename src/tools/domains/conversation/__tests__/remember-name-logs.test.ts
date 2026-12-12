/**
 * #4589 (privacy): rememberName logs the length of the name it was given, never the name.
 * The caller said it ("call me Quillon"), the tool is how it reaches the account, and a log
 * line carries lengths and codes only.
 *
 * Before the fix, the flag-off tool (conversation-tools.ts) wrote the name into the message
 * text of "Remembering user name: ..." and into the persona-name block, and logged `{ name }` on
 * the non-name block, the Firestore save and its failure. The CALL_ME_VOCATIVE=on writer
 * (remember-name.ts) had the same message and the same failure line.
 *
 * Each row runs the REAL tool with the logger faked to record every call (arguments and
 * message, as JSON), then asserts that the line ran with the name's length and that none of the
 * spoken word is anywhere in what was logged. All data is fictional.
 */
import { llm } from '@livekit/agents';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createConversationTools } from '../conversation-tools.js';
import { withTurnReminder } from '../../../../agents/personas/turn-request.js';

const logged = vi.hoisted(() => [] as string[]);
vi.mock('../../../../utils/safe-logger.js', async (orig) => {
  const line = (...args: unknown[]): void => void logged.push(JSON.stringify(args));
  // Any method the code reaches records; `child` is the same recorder.
  const logger: object = new Proxy(
    {},
    { get: (_t, key) => (key === 'child' ? () => logger : line) }
  );
  return {
    ...(await orig<Record<string, unknown>>()),
    getLogger: () => logger,
    createLogger: () => logger,
  };
});
vi.mock('../../../../memory/firestore-store.js', () => ({
  getFirestoreStore: () => ({ atomicProfileUpdate: async () => null }),
}));
vi.mock('../../../../agents/voice-agent-entry/caller-recognition.js', async (real) => ({
  ...(await real<object>()),
  sessionIsVerifiedOwner: () => true,
}));

const saved = { ...process.env };
beforeEach(() => {
  logged.length = 0;
});
afterEach(() => {
  process.env = { ...saved };
});

type Exec = (a: { name: string }, o: { ctx: object }) => Promise<string>;
const { execute } = createConversationTools().rememberName as unknown as { execute: Exec };

const everything = (): string => logged.join('\n').toLowerCase();

/** A session whose profile already holds `onFile`; `saveProfile` resolves or rejects. */
function session(onFile: string, saveFails: boolean) {
  const userProfile = { id: 'u1', name: onFile, preferredName: onFile };
  const userData = {
    userId: 'u1',
    personaId: 'ferni',
    services: {
      sessionId: 's-4589',
      userProfile,
      saveProfile: async () => {
        if (saveFails) throw new Error('disk down');
      },
    },
  };
  return { userData, session: { userData } };
}

describe('rememberName, CALL_ME_VOCATIVE off: the lines log the name length', () => {
  const call = (name: string, saveFails = false) => {
    process.env.CALL_ME_VOCATIVE = 'off';
    process.env.NAME_CAPTURE_STRICT = 'off';
    const s = session('', saveFails);
    return execute({ name }, { ctx: s });
  };

  it('remembering and persisted: the message and the save line carry the length', async () => {
    await call('Quillon');
    expect(everything()).toContain('remembering user name');
    expect(everything()).toContain('user name persisted to firestore');
    expect(everything()).toContain('"namelength":7');
    expect(everything()).not.toContain('quillon');
  });

  it('failed: the save failure line carries the length', async () => {
    await call('Quillon', true);
    expect(everything()).toContain('failed to persist name to firestore');
    expect(everything()).toContain('"namelength":7');
    expect(everything()).not.toContain('quillon');
  });

  it('persona: the blocked persona-name line carries the length', async () => {
    await call('Jordan');
    expect(everything()).toContain('blocked saving persona name');
    expect(everything()).toContain('"namelength":6');
    expect(everything()).not.toContain('jordan');
  });

  it('non-name: the blocked non-name line carries the length', async () => {
    process.env.CALL_ME_VOCATIVE = 'off';
    process.env.NAME_CAPTURE_STRICT = 'on';
    await execute({ name: 'Sure' }, { ctx: session('', false) });
    expect(everything()).toContain('blocked saving a non-name');
    expect(everything()).toContain('"namelength":4');
    expect(everything()).not.toContain('sure');
  });
});

describe('rememberName, CALL_ME_VOCATIVE on: the writer logs the name length', () => {
  /** One caller turn with the owner on the line, then the tool call for the name on file. */
  async function save(saveFails: boolean): Promise<void> {
    process.env.CALL_ME_VOCATIVE = 'on';
    process.env.NAME_CORRECTION = 'off';
    process.env.NAME_CAPTURE_STRICT = 'off';
    const s = session('Quillon', saveFails);
    const ctx = llm.ChatContext.empty();
    ctx.addMessage({ role: 'assistant', content: 'Hey, good to hear you.' });
    ctx.addMessage({ role: 'user', content: 'call me Quillon' });
    withTurnReminder(ctx, s.session); // the preemptive and the final request: one caller turn
    withTurnReminder(ctx, s.session);
    logged.length = 0; // only the tool's own lines count
    await execute({ name: 'Quillon' }, { ctx: s });
  }

  it('remembering: the message carries the length', async () => {
    await save(false);
    expect(everything()).toContain('remembering user name');
    expect(everything()).toContain('"namelength":7');
    expect(everything()).not.toContain('quillon');
  });

  it('failed: the save failure line carries the length', async () => {
    await save(true);
    expect(everything()).toContain('failed to persist name to firestore');
    expect(everything()).toContain('"namelength":7');
    expect(everything()).not.toContain('quillon');
  });
});
