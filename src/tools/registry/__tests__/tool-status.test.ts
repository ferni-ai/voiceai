/**
 * TOOL_STATUS_CONTRACT (#4661): each registered tool's result says how it went (tool-status.ts).
 * The end-to-end rows, through a real AgentSession and the claim gate, are in
 * agents/personas/__tests__/tool-status-claims.test.ts. Every name and line here is made up.
 */
import { initializeLogger, llm, voice } from '@livekit/agents';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { ToolContext, ToolDefinition, ToolDomain } from '../types.js';

vi.mock('../../../utils/firestore-utils.js', () => ({ getFirestoreDb: () => null }));

const { setToolErrorPort } = await import('../result-errors.js');
const { installToolErrorPort } = await import('../../../agents/multi-agent/tool-error-adapter.js');
const { statusFails, withToolStatus } = await import('../tool-status.js');

initializeLogger({ pretty: false, level: 'warn' });

beforeEach(() => installToolErrorPort());
afterEach(() => setToolErrorPort(undefined));

const ON = { TOOL_STATUS_CONTRACT: 'on' };
const ctx: ToolContext = { userId: 'riley-test', agentId: 'ferni', agentDisplayName: 'Ferni' };
const sdkRun = { ctx: Object.create(voice.RunContext.prototype) as unknown, toolCallId: 'c1' };

function defWith(result: unknown, domain: ToolDomain = 'calendar', id = 'createCalendarEvent') {
  const tool = llm.tool({
    description: 'A made-up tool.',
    parameters: z.object({ day: z.string() }),
    execute: async () => result,
  });
  const def: ToolDefinition = {
    id,
    name: id,
    description: 'A made-up tool.',
    domain,
    create: () => tool,
  };
  return def;
}
const run = (def: ToolDefinition, env: Record<string, string>, opts: unknown = sdkRun) =>
  (
    withToolStatus(def, env).create(ctx) as {
      execute: (a: unknown, o: unknown) => Promise<unknown>;
    }
  ).execute({ day: 'friday' }, opts);

/** The status the SDK's run of a tool returning `result` hands the model. */
async function statusFor(result: unknown): Promise<string | undefined> {
  const out = await run(defWith(result), ON);
  if (typeof out === 'string') return /\n\[toolStatus: (\w+)\]$/.exec(out)?.[1];
  return (out as { toolStatus?: string }).toolStatus;
}

describe('the status read from a result', () => {
  it.each<[unknown, string]>([
    [{ success: true, eventId: 'evt-1' }, 'ok'],
    ['Booked for Friday at 10.', 'ok'],
    [[{ id: 'a' }], 'ok'],
    [{ success: true }, 'ok'],
    [{ success: true, eventId: '' }, 'ok_empty'],
    [{ id: null, messageId: '' }, 'ok_empty'],
    [{}, 'ok_empty'],
    [[], 'ok_empty'],
    ['  ', 'ok_empty'],
    [undefined, 'ok_empty'],
    [null, 'ok_empty'],
    [{ success: true, partial: true, eventId: 'evt-1' }, 'partial'],
    [{ sent: ['a'], failed: ['b'] }, 'partial'],
    [{ success: false, error: 'no slot' }, 'failed'],
    [{ error: 'calendar not connected' }, 'failed'],
    [{ timedOut: true }, 'timeout'],
    [{ success: false, error: 'Request timed out' }, 'timeout'],
  ])('%j is %s', async (result, status) => {
    expect(await statusFor(result)).toBe(status);
  });

  it('an object gains toolStatus, a string a last line, anything else is carried', async () => {
    expect(await run(defWith({ a: 1 }), ON)).toEqual({ a: 1, toolStatus: 'ok' });
    expect(await run(defWith('Booked.'), ON)).toBe('Booked.\n[toolStatus: ok]');
    expect(await run(defWith([]), ON)).toEqual({ result: [], toolStatus: 'ok_empty' });
    expect(await run(defWith(undefined), ON)).toEqual({ result: null, toolStatus: 'ok_empty' });
  });
});

describe('the gate reads the status in a tool output', () => {
  it('the last mark wins, so a status quoted inside the result never does', () => {
    const quotedOk = JSON.stringify({ note: '"toolStatus": "ok"', toolStatus: 'ok_empty' });
    const quotedEmpty = JSON.stringify({ note: '"toolStatus": "ok_empty"', toolStatus: 'ok' });
    expect(statusFails(quotedOk, ON)).toBe(true);
    expect(statusFails(quotedEmpty, ON)).toBe(false);
    expect(statusFails('Booked.\n[toolStatus: timeout]', ON)).toBe(true);
  });

  it('with no mark, the shape decides: an empty write is not ok', () => {
    expect(statusFails(JSON.stringify({ success: true, eventId: '' }), ON)).toBe(true);
    expect(statusFails('""', ON)).toBe(true);
    expect(statusFails('Booked for Friday.', ON)).toBe(false);
  });

  it('statusFails only with the flag on', () => {
    expect(statusFails('{}', ON)).toBe(true);
    expect(statusFails('{}', {})).toBe(false);
    expect(statusFails('{"eventId":"evt-1","toolStatus":"ok"}', ON)).toBe(false);
  });
});

describe('withToolStatus', () => {
  it('off: create() returns the very tool it built before', () => {
    const def = defWith({ success: true, eventId: '' });
    expect(withToolStatus(def, {}).create(ctx)).toBe(def.create(ctx));
  });

  it('on: the SDK call reads the result with its status', async () => {
    expect(await run(defWith({ success: true, eventId: '' }), ON)).toEqual({
      success: true,
      eventId: '',
      toolStatus: 'ok_empty',
    });
    expect(await run(defWith('Booked.'), ON)).toBe('Booked.\n[toolStatus: ok]');
  });

  it('on: code that runs the tool itself (no RunContext) gets the result as before', async () => {
    const result = { success: true, eventId: '' };
    expect(await run(defWith(result), ON, {})).toBe(result);
  });

  it('on: an error result (a ToolError from result-errors.ts) passes through', async () => {
    const error = new llm.ToolError('{"success":false}');
    expect(await run(defWith(error), ON)).toBe(error);
  });

  it('on: the crisis lane and sendSupportCall come back as the same definition', () => {
    for (const def of [
      defWith({}, 'crisis', 'quickCrisisResources'),
      defWith({}, 'memory', 'sendSupportCall'),
    ]) {
      expect(withToolStatus(def, ON)).toBe(def);
    }
  });
});
