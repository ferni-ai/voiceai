/**
 * Census (T1): every failure branch of a tool's execute returns a structured failure
 * ({ success: false, ... }), never plain text that can read as success. What counts as a failure
 * branch and as structured is in tool-failure-scan.ts.
 *
 * NOT_YET pins today's offenders, per file under src/tools/domains. It only shrinks: a file over
 * its count fails (a new plain-text failure), and a file under it fails until its pin is lowered.
 * The crisis lane's two files return crisis resources from their fallbacks; changing those is a
 * held crisis PR of its own, never a cleanup here.
 */
import { describe, expect, it } from 'vitest';

import { failureReturnCensus, offendingLines, toolSourceFiles } from './tool-failure-scan.js';

const ROOT = process.cwd();
const DOMAINS = 'src/tools/domains/';

// prettier-ignore
const NOT_YET: Readonly<Record<string, number>> = {
  'ambient-mode/index.ts': 8,
  'anger/index.ts': 2,
  'books/index.ts': 10,
  'calendar/index.ts': 5,
  'calendar/smart-calendar-tools.ts': 2,
  'capacity-monitoring/index.ts': 3,
  'ceo-coaching/briefing-tools.ts': 2,
  'ceo-coaching/focus-tools.ts': 2,
  'ceo-coaching/planning-tools.ts': 4,
  'ceo-coaching/tracking-tools.ts': 4,
  'commitment-tracking/index.ts': 3,
  'communication/index.ts': 3,
  'communication/notifications.ts': 1,
  'communication/outreach/batch-outreach.ts': 1,
  'concierge/index.ts': 2,
  'connection/index.ts': 3,
  'contemplative-practice/index.ts': 3,
  'conversation/conversation-tools.ts': 2,
  'crisis/index.ts': 2, // crisis lane: an error fallback that returns crisis resources; held PR only
  'developer/index.ts': 10,
  'dream-tracking/index.ts': 3,
  'entertainment/apple-music-tools.ts': 2,
  'entertainment/spotify.ts': 2,
  'finance/plaid.ts': 2,
  'games/index.ts': 5,
  'grief/index.ts': 3,
  'group-conversation/index.ts': 3,
  'habits/habit-voice-tools.ts': 4,
  'habits/intelligence.ts': 1,
  'habits/persistence.ts': 4,
  'human-transfer/index.ts': 2, // crisis lane: an error fallback that returns crisis resources; held PR only
  'information/enhanced-briefing.ts': 1,
  'information/environmental/index.ts': 5,
  'insights/weekly-summary-tools.ts': 1,
  'life-synthesis/index.ts': 3,
  'life-thesis/thesis-tools.ts': 11,
  'local-search/index.ts': 2,
  'local-search/restaurant-pick.ts': 1,
  'marketing/index.ts': 5,
  'pattern-mastery/index.ts': 3,
  'perfectionism/index.ts': 2,
  'podcasts/index.ts': 4,
  'proactive/index.ts': 8,
  'proactive/outreach/agent-to-user.ts': 1,
  'procrastination/index.ts': 2,
  'productivity/commitments.ts': 1,
  'research/superhuman-tools/n1-analytics.ts': 8,
  'scheduling/index.ts': 2,
  'scheduling/unified-schedule-view.ts': 2,
  'seasonal-awareness/index.ts': 3,
  'settings/language-tools.ts': 3,
  'settings/theme-tools.ts': 2,
  'simple-utilities/app-settings-tools.ts': 1,
  'simple-utilities/dictionary-tools.ts': 2,
  'simple-utilities/math-tools.ts': 1,
  'simple-utilities/shortcuts-tools.ts': 9,
  'simple-utilities/sms-reading-tools.ts': 3,
  'simple-utilities/voice-memos-tools.ts': 5,
  'ui-navigation/navigation-tools.ts': 2,
  'video/index.ts': 4,
  'visual-memory/index.ts': 7,
  'voice-enrollment/self-registration-tool.ts': 1,
  'webhooks/index.ts': 3,
};

describe('tool failure returns: the scanner', () => {
  const tool = (body: string, head = ''): string =>
    `${head}\nexport const def = { create: () => ({ execute: async () => {\n${body}\n} }) };`;

  it('a plain-text return in an execute catch is an offender', () => {
    expect(
      offendingLines(tool("try { await go(); } catch {\nreturn 'Saved, sort of.';\n}"))
    ).toEqual([4]);
  });

  it('a template, a bare return and a non-failure object are offenders too', () => {
    const body =
      'try { await go(); } catch (e) {\nif (a) return `no ${e}`;\nif (b) return;\nreturn { ok: false };\n}';
    expect(offendingLines(tool(body))).toHaveLength(3);
  });

  it('success: false, failure(...) and a same-file failure const pass', () => {
    const head = "const NOT_SAVED = { success: false, error: 'not saved' };";
    const body =
      "try { await go(); } catch {\nif (a) return { success: false, error: 'x' };\nif (b) return failure('x', 'X');\nreturn NOT_SAVED;\n}";
    expect(offendingLines(tool(body, head))).toEqual([]);
  });

  it('an execute passed through a wrapper and an execute method are scanned', () => {
    const wrapped =
      "export const t = { execute: withGuard(async () => {\ntry { await go(); } catch {\nreturn 'oops';\n}\n}) };";
    const method =
      "export const t = { async execute() {\ntry { await go(); } catch {\nreturn 'oops';\n}\n} };";
    expect(offendingLines(wrapped)).toEqual([3]);
    expect(offendingLines(method)).toEqual([3]);
  });

  it('a helper outside execute, and a callback inside the catch, are not tool returns', () => {
    const helper = "function fmt() {\ntry { return go(); } catch {\nreturn 'n/a';\n}\n}";
    const callback =
      "try { await go(); } catch {\nthrow new Error(items.map(() => 'x').join());\n}";
    expect(offendingLines(helper)).toEqual([]);
    expect(offendingLines(tool(callback))).toEqual([]);
  });
});

describe('tool failure returns: census over src/tools/domains', () => {
  const counts = failureReturnCensus(ROOT);
  const pinned = (file: string): number => NOT_YET[file.replace(DOMAINS, '')] ?? 0;

  it('scans the tool tree (a moved tree would pass every row below)', () => {
    expect(toolSourceFiles(ROOT).length).toBeGreaterThan(300);
  });

  it('no tool file has more plain-text failure returns than NOT_YET allows', () => {
    const over = Object.entries(counts)
      .filter(([file, n]) => n > pinned(file))
      .map(([file, n]) => `${file}: ${n} (allowed ${pinned(file)})`);
    expect(over).toEqual([]);
  });

  it('NOT_YET only shrinks: a file fixed below its pin must lower it', () => {
    const under = Object.entries(NOT_YET)
      .filter(([file, n]) => (counts[DOMAINS + file] ?? 0) < n)
      .map(([file, n]) => `${file}: ${counts[DOMAINS + file] ?? 0} (pinned ${n}), lower the pin`);
    expect(under).toEqual([]);
  });

  it('setReminder (productivity/reminders.ts) has no plain-text failure return', () => {
    expect(counts[`${DOMAINS}productivity/reminders.ts`]).toBeUndefined();
    expect(NOT_YET['productivity/reminders.ts']).toBeUndefined();
  });

  it('the information tools (getNews, getSports, getWeather, getWeatherForecast) have no plain-text failure return', () => {
    for (const file of ['information/index.ts', 'information/weather-tools.ts']) {
      expect(counts[DOMAINS + file]).toBeUndefined();
      expect(NOT_YET[file]).toBeUndefined();
    }
  });

  it('the music tools (playMusic, musicControl, musicInfo) have no plain-text failure return', () => {
    for (const file of ['entertainment/index.ts', 'entertainment/music.ts']) {
      expect(counts[DOMAINS + file]).toBeUndefined();
      expect(NOT_YET[file]).toBeUndefined();
    }
  });
});
