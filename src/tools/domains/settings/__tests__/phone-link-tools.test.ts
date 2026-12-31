/**
 * PHONE_LINK_BY_VOICE (#6523): a signed-in member can link their phone from a
 * call; nobody else can, and the flag off offers nothing.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerToolFactory, type ToolSpec } from '../../../ports/tool-factory.js';
import type { Tool, ToolContext } from '../../../registry/types.js';
import {
  phoneLinkToolDefinitions,
  registerPhoneLinkPorts,
  type PhoneLinkPorts,
} from '../phone-link-tools.js';

const ON = { PHONE_LINK_BY_VOICE: 'on' };
/** What Ferni says, as the tool words it (kept here so a change to the words is reviewed). */
const PHONE_LINK_SAY = {
  noAccount:
    "I can only link a number once you're signed in to the app. You can add it later in Settings.",
  sent: "I've texted a code to that number. Read it to me when it arrives.",
  cantSend: "Texting codes isn't working right now. You can try again later in Settings.",
  linked: "Done. That number's linked, so I'll know it's you when you call.",
  inUse:
    "That number is already on another Ferni account, so I didn't link it. You can sort it out in Settings.",
  failed: "That code didn't work. Want me to send a new one?",
};
const UID = 'AbCdEfGhIjKlMnOpQrStUvWxYz12';
const ctx = (userId: string): ToolContext => ({
  userId,
  agentId: 'ferni',
  agentDisplayName: 'Ferni',
});

type Spec = ToolSpec<undefined, unknown>;
const specs = new WeakMap<object, Spec>();

function ports(over: Partial<PhoneLinkPorts> = {}): PhoneLinkPorts {
  const p: PhoneLinkPorts = {
    send: vi.fn(async () => ({ sent: true as const })),
    confirm: vi.fn(async () => ({ ok: true as const, phone: '+15555550123', linked: true })),
    ...over,
  };
  registerPhoneLinkPorts(p);
  return p;
}

/** Run one of the two tools as the model would, for `userId`. */
async function run(id: string, userId: string, args: Record<string, unknown>): Promise<unknown> {
  const def = phoneLinkToolDefinitions(ON).find((d) => d.id === id);
  if (!def) throw new Error(`no tool ${id}`);
  const tool = def.create(ctx(userId));
  const spec = specs.get(tool as object);
  if (!spec) throw new Error('spec not captured');
  return spec.execute(args, {} as Parameters<Spec['execute']>[1]);
}

beforeEach(() => {
  registerToolFactory((spec) => {
    const tool = {} as Tool;
    specs.set(tool as object, spec as Spec);
    return tool;
  });
  vi.stubEnv('PHONE_LINK_BY_VOICE', 'on');
});

afterEach(() => {
  registerToolFactory(null);
  registerPhoneLinkPorts(null);
  vi.unstubAllEnvs();
});

describe('phone link tools', () => {
  it('offers no tools while the flag is off, two when on', () => {
    expect(phoneLinkToolDefinitions({})).toEqual([]);
    expect(phoneLinkToolDefinitions(ON).map((d) => d.id)).toEqual([
      'textPhoneLinkCode',
      'confirmPhoneLinkCode',
    ]);
  });

  it('texts a code for a signed-in member and says so without repeating the number', async () => {
    const p = ports();
    const said = await run('textPhoneLinkCode', UID, { phoneNumber: '(555) 555-0123' });
    expect(p.send).toHaveBeenCalledWith(UID, '(555) 555-0123');
    expect(said).toBe(PHONE_LINK_SAY.sent);
    expect(String(said)).not.toMatch(/\d/);
  });

  it('refuses a session with no signed-in account and sends nothing', async () => {
    for (const id of ['anon:abc', 'phone:+15555550123', 'device:xyz', '']) {
      const p = ports();
      expect(await run('textPhoneLinkCode', id, { phoneNumber: '5555550123' })).toBe(
        PHONE_LINK_SAY.noAccount
      );
      expect(await run('confirmPhoneLinkCode', id, { code: '123456' })).toBe(
        PHONE_LINK_SAY.noAccount
      );
      expect(p.send).not.toHaveBeenCalled();
      expect(p.confirm).not.toHaveBeenCalled();
    }
  });

  it('does nothing with the flag off even if a tool was built', async () => {
    const p = ports();
    vi.stubEnv('PHONE_LINK_BY_VOICE', 'off');
    expect(await run('textPhoneLinkCode', UID, { phoneNumber: '5555550123' })).toBe(
      PHONE_LINK_SAY.noAccount
    );
    expect(p.send).not.toHaveBeenCalled();
  });

  it('says it cannot send before the shared step is registered', async () => {
    expect(await run('textPhoneLinkCode', UID, { phoneNumber: '5555550123' })).toBe(
      PHONE_LINK_SAY.cantSend
    );
  });

  it('a quiet refusal sounds like a send', async () => {
    ports({ send: vi.fn(async () => ({ sent: false as const, reason: 'quiet' as const })) });
    expect(await run('textPhoneLinkCode', UID, { phoneNumber: '5555550123' })).toBe(
      PHONE_LINK_SAY.sent
    );
  });

  it('confirms the spoken digits onto the member own account', async () => {
    const p = ports();
    expect(await run('confirmPhoneLinkCode', UID, { code: '12 34-56' })).toBe(
      PHONE_LINK_SAY.linked
    );
    expect(p.confirm).toHaveBeenCalledWith(UID, '123456', true);
  });

  it('says a number on another account was not linked', async () => {
    ports({ confirm: vi.fn(async () => ({ ok: false as const, reason: 'in-use' as const })) });
    expect(await run('confirmPhoneLinkCode', UID, { code: '123456' })).toBe(PHONE_LINK_SAY.inUse);
  });

  it('a wrong code asks to send a new one', async () => {
    ports({ confirm: vi.fn(async () => ({ ok: false as const, reason: 'failed' as const })) });
    expect(await run('confirmPhoneLinkCode', UID, { code: '000000' })).toBe(PHONE_LINK_SAY.failed);
  });

  it('is not on the phone-safe allowlist, so a phone caller never gets it', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const src = readFileSync(
      join(__dirname, '..', '..', '..', '..', 'agents', 'shared', 'phone-safe-tools.ts'),
      'utf8'
    );
    expect(src).not.toMatch(/PhoneLinkCode/);
  });
});
