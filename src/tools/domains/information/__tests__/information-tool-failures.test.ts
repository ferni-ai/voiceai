/**
 * getNews, getSports, getWeather and getWeatherForecast fail with a structured failure
 * ({ success: false }), never words that could pass for an answer. On main a news error answered
 * "I couldn't get news right now. Try again in a moment?": plain text that the success: false
 * readers (TOOL_RESULT_ERRORS, the tool status reader) took for a success. The news, sports and
 * weather lookups are stubs that throw or come back empty when a row says so; names are fictional.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Fault = '' | 'throw' | 'timeout' | 'empty';
const s = vi.hoisted(() => ({ fault: '' as Fault }));

async function answer(text: string): Promise<string> {
  if (s.fault === 'throw') throw new Error('feed gone');
  if (s.fault === 'timeout') throw Object.assign(new Error('timed out'), { name: 'TimeoutError' });
  return s.fault === 'empty' ? '' : text;
}

vi.mock('@livekit/agents', async (importOriginal) => {
  const real = await importOriginal<typeof import('@livekit/agents')>();
  return { ...real, llm: { ...real.llm, tool: vi.fn((config: unknown) => config) } };
});
vi.mock('../news.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../news.js')>()),
  searchNewsByTopic: (topic: string) =>
    answer(`Headlines about ${topic}: the Maple Street fair opens.`),
  getGeneralNews: () => answer('Headlines: the Maple Street fair opens.'),
}));
vi.mock('../sports.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../sports.js')>()),
  getTeamScore: (team: string) => answer(`${team} won 3 to 1.`),
  getSportScores: (league: string) => answer(`${league}: Otters 3, Herons 1.`),
}));
vi.mock('../weather.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../weather.js')>()),
  currentWeatherWithin: async (place: string) => ({
    text: await answer(`${place}: 61°F and clear.`),
    timedOut: false,
  }),
  getWeatherForecast: (place: string) => answer(`${place}: clear all week.`),
}));

import type { ToolContext, ToolDefinition } from '../../../registry/types.js';
import {
  getNewsToolDefinitions,
  getSportsToolDefinitions,
  getWeatherToolDefinitions,
} from '../index.js';

const ctx: ToolContext = { userId: 'member-test', agentId: 'ferni', agentDisplayName: 'Ferni' };
const ALL: ToolDefinition[] = [
  ...getNewsToolDefinitions(),
  ...getSportsToolDefinitions(),
  ...getWeatherToolDefinitions(),
];
function tool(id: string): (args: Record<string, unknown>) => Promise<unknown> {
  const def = ALL.find((d) => d.id === id);
  if (!def) throw new Error(`${id} is not registered`);
  const t = def.create(ctx) as unknown as {
    execute: (args: Record<string, unknown>, opts: unknown) => Promise<unknown>;
  };
  return (args) => t.execute(args, { ctx: { userData: {} } });
}

const PLACE = 'Cedar Falls';
const CASES = [
  ['getNews', { topic: 'gardening' }, "Couldn't get the news, so there are no headlines.", 'No news came back.'],
  ['getNews', {}, "Couldn't get the news, so there are no headlines.", 'No news came back.'],
  ['getSports', { team: 'Otters' }, "Couldn't get sports scores, so there's no answer.", 'No sports scores came back.'],
  ['getSports', { league: 'nhl' }, "Couldn't get sports scores, so there's no answer.", 'No sports scores came back.'],
  ['getWeather', { location: PLACE }, `Couldn't get the weather for ${PLACE}, so there's no answer.`, `No weather came back for ${PLACE}.`],
  ['getWeatherForecast', { location: PLACE }, `Couldn't get the forecast for ${PLACE}, so there's no answer.`, `No forecast came back for ${PLACE}.`],
] as const; // prettier-ignore

beforeEach(() => {
  s.fault = '';
});

describe('information tools: a failed lookup is a structured failure', () => {
  const failing = CASES.flatMap(([id, args, error]) =>
    (['throw', 'timeout'] as const).map(
      (fault) => [id, JSON.stringify(args), fault, error] as const
    )
  );
  it.each(failing)(
    '%s %s when the lookup fails (%s) has no answer',
    async (id, args, fault, error) => {
      s.fault = fault;

      expect(await tool(id)(JSON.parse(args))).toMatchObject({
        success: false,
        error,
        code: 'UNAVAILABLE',
      });
    }
  );

  it.each(CASES.map(([id, args, , error]) => [id, JSON.stringify(args), error] as const))(
    '%s %s that comes back empty is a failure, not an empty answer',
    async (id, args, error) => {
      s.fault = 'empty';

      expect(await tool(id)(JSON.parse(args))).toMatchObject({
        success: false,
        error,
        code: 'EMPTY',
      });
    }
  );
});

describe('information tools: an answer that works is unchanged', () => {
  it('getNews on a topic returns the headlines', async () => {
    expect(await tool('getNews')({ topic: 'gardening' })).toBe(
      'Headlines about gardening: the Maple Street fair opens.'
    );
  });

  it('getSports for a team returns the score', async () => {
    expect(await tool('getSports')({ team: 'Otters' })).toBe('Otters won 3 to 1.');
  });

  it('getWeather for a named place returns the weather', async () => {
    expect(await tool('getWeather')({ location: PLACE })).toBe(`${PLACE}: 61°F and clear.`);
  });

  it('getWeatherForecast for a named place returns the forecast', async () => {
    expect(await tool('getWeatherForecast')({ location: PLACE })).toBe(`${PLACE}: clear all week.`);
  });

  it('a stock request with no ticker still asks for one', async () => {
    expect(await tool('getNews')({ category: 'stock' })).toBe(
      'Please specify a stock ticker symbol (e.g., AAPL, TSLA)'
    );
  });
});
