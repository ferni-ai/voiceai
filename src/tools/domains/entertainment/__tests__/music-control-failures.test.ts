/**
 * musicControl and musicInfo fail with a structured failure ({ success: false }), never words
 * that could pass for done. On main a player error answered "Hmm, couldn't pause the music right
 * now. Let me try again?": plain text that the success: false readers (TOOL_RESULT_ERRORS, the
 * tool status reader) took for a success, and a retry nothing runs. The player is a stub that
 * throws when a row says so; names are fictional.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Fault = '' | 'throw' | 'timeout';
const s = vi.hoisted(() => ({ fault: '' as Fault, suggest: 'Try "Cedar Porch".' }));
const TRACK = { name: 'Cedar Porch', artist: 'The Quiet Ferns' };

function boom(): void {
  if (s.fault === 'throw') throw new Error('player gone');
  if (s.fault === 'timeout') throw Object.assign(new Error('timed out'), { name: 'TimeoutError' });
}

vi.mock('@livekit/agents', async (importOriginal) => {
  const real = await importOriginal<typeof import('@livekit/agents')>();
  return { ...real, llm: { ...real.llm, tool: vi.fn((config: unknown) => config) } };
});
vi.mock('../../../../audio/index.js', async (importOriginal) => {
  const player = {
    getCurrentTrack: () => (boom(), TRACK),
    getState: () => (boom(), { isPlaying: true, currentTrack: TRACK }),
    pause: boom, stop: boom, skip: boom, setVolume: boom,
    resume: async () => boom(),
  }; // prettier-ignore
  return {
    ...(await importOriginal<Record<string, unknown>>()),
    getMusicPlayer: () => player,
  };
});
// The legacy suggestMusic tool (music.ts) is replaced, so a row can make it throw or come back empty.
vi.mock('../music.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../music.js')>()),
  createMusicTools: () => ({
    suggestMusic: {
      execute: async () => {
        boom();
        return s.suggest;
      },
    },
  }),
}));

import type { ToolContext } from '../../../registry/types.js';
import { getUnifiedMusicToolDefinitions } from '../index.js';

const ctx: ToolContext = { userId: 'member-test', agentId: 'ferni', agentDisplayName: 'Ferni' };
function tool(id: string): (args: Record<string, unknown>) => Promise<unknown> {
  const def = getUnifiedMusicToolDefinitions().find((d) => d.id === id);
  if (!def) throw new Error(`${id} is not registered`);
  const t = def.create(ctx) as unknown as {
    execute: (args: Record<string, unknown>) => Promise<unknown>;
  };
  return (args) => t.execute(args);
}
const FAULTS: Fault[] = ['throw', 'timeout'];
const ACTIONS = ['pause', 'resume', 'stop', 'skip', 'volume'] as const;

beforeEach(() => {
  s.fault = '';
  s.suggest = 'Try "Cedar Porch".';
});

describe('musicControl: a player failure is a structured failure', () => {
  const cases = ACTIONS.flatMap((action) => FAULTS.map((fault) => [action, fault] as const));
  it.each(cases)('%s when the player fails (%s) is not done', async (action, fault) => {
    s.fault = fault;

    const result = await tool('musicControl')({ action, level: 40 });

    expect(result).toMatchObject({
      success: false,
      error: `Couldn't ${action} the music, so nothing changed.`,
      code: 'NOT_DONE',
    });
  });

  it('a pause that works is unchanged: words naming the track', async () => {
    const said = await tool('musicControl')({ action: 'pause' });

    expect(typeof said).toBe('string');
    expect(said).toContain('"Cedar Porch"');
  });

  it('a volume change that works is unchanged', async () => {
    expect(await tool('musicControl')({ action: 'volume', level: 90 })).toContain('Volume at 90%!');
  });
});

describe('musicInfo: a failure is a structured failure', () => {
  it.each(FAULTS)('"playing" when the player fails (%s) has no answer', async (fault) => {
    s.fault = fault;

    expect(await tool('musicInfo')({ action: 'playing' })).toMatchObject({
      success: false,
      error: "Couldn't read the music player, so there's no answer.",
      code: 'UNAVAILABLE',
    });
  });

  it.each(FAULTS)('"suggest" when the suggestion fails (%s) has no answer', async (fault) => {
    s.fault = fault;

    expect(await tool('musicInfo')({ action: 'suggest', mood: 'focus' })).toMatchObject({
      success: false,
      code: 'UNAVAILABLE',
    });
  });

  it('"suggest" that comes back empty is a failure, not an empty answer', async () => {
    s.suggest = '';

    expect(await tool('musicInfo')({ action: 'suggest', mood: 'focus' })).toMatchObject({
      success: false,
      error: 'No music suggestions came back.',
      code: 'EMPTY',
    });
  });

  it('a suggestion that works is unchanged: the suggestion itself', async () => {
    expect(await tool('musicInfo')({ action: 'suggest', mood: 'focus' })).toBe(
      'Try "Cedar Porch".'
    );
  });

  it('"playing" that works is unchanged: names the track', async () => {
    expect(await tool('musicInfo')({ action: 'playing' })).toContain(
      'This is "Cedar Porch" by The Quiet Ferns.'
    );
  });
});
