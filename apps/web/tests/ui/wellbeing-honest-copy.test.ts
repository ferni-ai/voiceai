/**
 * How you're feeling could contradict itself: "Mood ↓ down" beside "Mood is
 * steady", a low anxiety score rising beside "Some tension lately"
 * (the card read the anxiety score upside down), and an ACHIEVEMENTS chip that
 * said only "anxiety" while anxiety rose, repeated under "Helping You".
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../src/utils/api-helpers.js', () => ({
  apiFetch: vi.fn((url: string) => fetch(url)),
}));

const { fetchDashboardData } = await import('../../src/ui/wellbeing-dashboard/data.js');

const NOW = '2026-12-18T12:00:00.000Z';
const info = (direction: string) => ({ asOf: NOW, observations: 10, direction });

function respondWith(currentState: Record<string, unknown>, insights: unknown[]): void {
  const dashboard = {
    userId: 'u',
    hasData: true,
    currentState: { lastUpdated: NOW, ...currentState },
    trends: { period: 'week', direction: 'stable', changedDimensions: [] },
    insights,
    warnings: [],
    streaks: { currentDays: 1, bestDays: 1, lastCheckIn: NOW },
  };
  globalThis.fetch = vi.fn(async (url: string | URL | Request) => {
    const body = String(url).includes('/trends')
      ? { userId: 'u', period: 'month', dataPoints: [], averages: {} }
      : dashboard;
    return new Response(JSON.stringify(body), { status: 200 });
  }) as typeof fetch;
}

const FALLING_DAY = {
  mood: 0.6,
  energy: null,
  anxiety: 0.2,
  connection: null,
  purpose: null,
  sleep: null,
  fields: {
    mood: info('falling'),
    energy: null,
    anxiety: info('rising'),
    connection: null,
    purpose: null,
    sleep: null,
  },
};
const WELL_MANAGED = {
  type: 'celebration',
  message: 'Anxiety seems well-managed.',
  dimension: 'anxiety',
};

describe("How you're feeling copy", () => {
  it('never pairs a falling mood with "steady"', async () => {
    respondWith(FALLING_DAY, []);
    const data = await fetchDashboardData();
    const mood = data?.dimensions.find((d) => d.dimension === 'mood');
    expect(mood?.trend).toBe('down');
    expect(mood?.insight).not.toMatch(/steady/i);
  });

  it('no locale calls a mood that may be falling stable', () => {
    // What each locale said on main before this fix: "stable" whatever the trend.
    const OLD_STABLE: Record<string, string> = {
      ar: 'المزاج مستقر. الإنجازات الصغيرة تتراكم لتصنع فارقاً.',
      de: 'Deine Stimmung ist stabil. Kleine Erfolge summieren sich.',
      'en-GB': 'Mood is steady. Small wins add up.',
      'en-US': 'Mood is steady. Small wins add up.',
      es: 'Tu estado de ánimo es estable. Los pequeños logros suman.',
      fr: "Ton humeur est stable. Les petites victoires s'accumulent.",
      he: 'מצב הרוח יציב. ניצחונות קטנים מצטברים.',
      ja: '気分は安定しています。小さな積み重ねが大切です。',
      ko: '기분이 안정적이에요. 작은 성취들이 쌓이고 있어요.',
      'zh-Hans': '心情很平稳。点滴的进步都在累积。',
      'zh-Hant': '心情滿平穩的。小小的進步累積起來也是大力量。',
    };
    const dir = join(__dirname, '..', '..', 'src', 'i18n', 'locales');
    const locales = readdirSync(dir).filter((f) => f.endsWith('.json'));
    expect(locales.map((f) => f.replace('.json', '')).sort()).toEqual(
      Object.keys(OLD_STABLE).sort()
    );
    for (const file of locales) {
      const json = JSON.parse(readFileSync(join(dir, file), 'utf8')) as {
        wellbeing?: { insightMoodMedium?: string };
      };
      const text = json.wellbeing?.insightMoodMedium;
      expect(text, file).toBeTruthy();
      expect(text, file).not.toBe(OLD_STABLE[file.replace('.json', '')]);
    }
  });

  it('reads a low anxiety score as calm, and says no more than "managing" while it rises', async () => {
    respondWith(FALLING_DAY, []);
    const anxiety = (await fetchDashboardData())?.dimensions.find((d) => d.dimension === 'anxiety');
    expect(anxiety?.insight).toBe('Managing stress reasonably well.');
    respondWith({ ...FALLING_DAY, fields: { ...FALLING_DAY.fields, anxiety: info('steady') } }, []);
    const calm = (await fetchDashboardData())?.dimensions.find((d) => d.dimension === 'anxiety');
    expect(calm?.insight).toBe('Feeling calm and centered.');
  });

  it('names the celebrated dimension in words, once, and not while it gets worse', async () => {
    respondWith({ ...FALLING_DAY, fields: { ...FALLING_DAY.fields, anxiety: info('steady') } }, [
      WELL_MANAGED,
    ]);
    const steady = await fetchDashboardData();
    expect(steady?.achievements.map((a) => [a.title, a.description])).toEqual([
      ['Anxiety', 'Anxiety seems well-managed.'],
    ]);
    expect(steady?.prediction && 'protectiveFactors' in steady.prediction).toBe(false);

    respondWith(FALLING_DAY, [WELL_MANAGED]);
    expect((await fetchDashboardData())?.achievements).toEqual([]);
  });
});
