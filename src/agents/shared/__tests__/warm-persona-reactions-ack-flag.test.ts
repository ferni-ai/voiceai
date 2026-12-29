/**
 * A caller's cohort can turn TOOL_ACK_CLIP on for one call (latency-cohort-flags.ts). The
 * persona's clips were warmed for the call before it with the flag off, inside the retry
 * window, so without a fresh warm the ack lines would never be cached and every ack would be
 * skipped as no_clip. Render failures are faked, so no audio is made.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('warmPersonaReactions and TOOL_ACK_CLIP per caller', () => {
  it('renders the ack lines once a later call has the flag on', async () => {
    vi.stubEnv('CARTESIA_API_KEY', 'fake-key');
    vi.stubEnv('TOOL_ACK_CLIP', 'off');
    const said: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: { body: string }) => {
        said.push((JSON.parse(init.body) as { transcript: string }).transcript);
        return new Response(null, { status: 500 });
      })
    );
    vi.resetModules();
    const { warmPersonaReactions } = await import('../conversational-audio-cache.js');
    const { toolAckClipTexts } = await import('../../personas/tool-ack-clip-lines.js');

    await warmPersonaReactions('ferni');
    const acks = toolAckClipTexts({ TOOL_ACK_CLIP: 'on' });
    expect(acks.length).toBeGreaterThan(0);
    expect(said.some((t) => acks.includes(t))).toBe(false);

    vi.stubEnv('TOOL_ACK_CLIP', 'on'); // the next caller's cohort, seconds later
    said.length = 0;
    await warmPersonaReactions('ferni');
    expect(acks.every((t) => said.includes(t))).toBe(true);
  });
});
