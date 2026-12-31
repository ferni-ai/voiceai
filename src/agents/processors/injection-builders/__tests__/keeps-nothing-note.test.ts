/** A call that keeps nothing tells the model so, and looks up no linked service (EPHEMERAL_CALL) */
import { afterEach, describe, expect, it, vi } from 'vitest';

const { isConnectedAsync } = vi.hoisted(() => ({ isConnectedAsync: vi.fn() }));
vi.mock('../../../../services/integrations/index.js', () => ({
  getIntegrationHub: () => ({ isConnectedAsync }),
}));

const { buildServiceAvailabilityInjection } = await import('../service-availability.js');
const { keepsNothingNote } = await import('../keeps-nothing-note.js');
/** The set answer, as the note quotes it */
const NOT_KEPT_LINE =
  /If they ask whether this call is kept, say: "([^"]+)"/.exec(
    keepsNothingNote('ephemeral:x')?.content ?? ''
  )?.[1] ?? '';
const { clearNonVolatileInjectionCache } = await import('../cache.js');

const ctx = (userId: string) => ({ services: { userId } }) as never;

describe('a call that keeps nothing (EPHEMERAL_CALL)', () => {
  afterEach(() => {
    isConnectedAsync.mockReset();
    clearNonVolatileInjectionCache('u1');
  });

  it('says the call is kept nowhere, and never to promise to remember or remind', async () => {
    const note = await buildServiceAvailabilityInjection(ctx('ephemeral:abc123'));
    expect(note?.content).toContain('THIS CALL IS NOT SAVED TO MEMORY');
    expect(note?.content).toMatch(/Never offer or promise to remember.*remind/);
    expect(note?.content).toContain(NOT_KEPT_LINE);
    expect(note?.content).toContain('Safety comes first');
    // asked mid-crisis, the help comes before the answer about keeping the call
    expect(note?.content).toMatch(/may be in danger, help them first, and only after that answer/);
    // no linked-service lookup for a throwaway subject
    expect(isConnectedAsync).not.toHaveBeenCalled();
  });

  it('leaves every other caller to the usual service note', async () => {
    isConnectedAsync.mockResolvedValue(false);
    const note = await buildServiceAvailabilityInjection(ctx('u1'));
    expect(note?.content).toContain('NOT CONNECTED');
    expect(note?.content).not.toContain('NOT SAVED TO MEMORY');
    for (const id of ['anon:abc', 'onbehalf:abc', 'u1', 'xephemeral:abc', undefined]) {
      expect(keepsNothingNote(id)).toBeNull();
    }
  });

  it('speaks by the voice rules: no em dash, no ellipsis', () => {
    expect(NOT_KEPT_LINE).not.toMatch(/\u2014|\u2026|\.\.\./);
  });

  it("names the safety exception, since a signed-in caller's crisis records are kept", () => {
    expect(NOT_KEPT_LINE).toMatch(/\bdanger\b/);
    expect(NOT_KEPT_LINE).toMatch(/\bif you're signed in\b/);
    expect(NOT_KEPT_LINE).toMatch(/\bYour words on this call aren't kept\b/);
    // never the absolute promise, which a signed-in caller's crisis would make false
    expect(NOT_KEPT_LINE).not.toMatch(/\bnothing\b/i);
  });
});
