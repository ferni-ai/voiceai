/**
 * CI-enforced `<= 1,000 LOC` ceiling for `apps/web/src/ui/*.ui.ts`.
 *
 * Shrink-only transitional allowlist covers Wave 19 (#5684) and the remaining
 * unmerged >1k panels on main: entries may drop `<= 1,000` LOC at any time
 * without breaking CI, may never grow, and no new `.ui.ts` may exceed 1,000 LOC.
 */

import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

import { WEB_ROOT } from './module-graph';

const UI_DIR = join(WEB_ROOT, 'src/ui');
const UI_MONOLITH_CEILING = 1000;
const HARD_UPPER_CEILING = 2000;

const TRANSITIONAL_OVER_1K_RAW = `
  group-coaching.ui.ts:1138 journey.ui.ts:1138 predictions.ui.ts:1111 webhook-settings.ui.ts:1140
  activity.ui.ts:1024 agent-page-builder.ui.ts:1298 analytics-dashboard.ui.ts:1755
  avatar-feedback.ui.ts:1421 avatar-sidekicks.ui.ts:1324 chronicle.ui.ts:1619
  cognitive-insights.ui.ts:1371 contact-settings.ui.ts:1010 conversation-memory.ui.ts:1387
  creative-you-dashboard.ui.ts:1791 custom-agent-editor.ui.ts:1545 digital-twin.ui.ts:1602
  easter-eggs.ui.ts:1840 engagement.ui.ts:1004 evalops-dashboard.ui.ts:1481
  ferni-milestones.ui.ts:1355 ferni-moments.ui.ts:1258 game-picker.ui.ts:1024
  household-manager.ui.ts:1403 insights-view.ui.ts:1396 life-context-dashboard.ui.ts:1320
  mobile-delights.ui.ts:1023 music-dashboard.ui.ts:1958 notification-settings.ui.ts:1845
  now-playing.ui.ts:1635 outreach-schedule.ui.ts:1032 practice-experience.ui.ts:1414
  presence.ui.ts:1434 professional-tasks.ui.ts:1033 sanctuary.ui.ts:1616
  smart-home-settings.ui.ts:1828 stage-celebration.ui.ts:1599 subscription.ui.ts:1739
  support-ferni.ui.ts:1366 team-insights.ui.ts:1593 teaser-preview.ui.ts:1270
  voice-clone-recorder.ui.ts:1315 wellbeing-dashboard.ui.ts:1921 your-people.ui.ts:1289
`;

const TRANSITIONAL_OVER_1K = new Map<string, number>(
  TRANSITIONAL_OVER_1K_RAW.trim()
    .split(/\s+/)
    .map((entry) => {
      const [file, max] = entry.split(':');
      return [file ?? '', Number(max)] as const;
    })
);

function countLines(filePath: string): number {
  const text = readFileSync(filePath, 'utf8');
  if (!text) return 0;
  return text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
}

describe('apps/web src/ui/*.ui.ts monolith ceiling', () => {
  const uiFiles = readdirSync(UI_DIR)
    .filter((name) => name.endsWith('.ui.ts'))
    .sort();

  it('locks every .ui.ts file at <= 1,000 LOC (shrink-only transitional allowlist)', () => {
    const violations: string[] = [];
    for (const file of uiFiles) {
      const lines = countLines(join(UI_DIR, file));
      if (lines <= UI_MONOLITH_CEILING) continue;
      const cap = TRANSITIONAL_OVER_1K.get(file);
      if (cap === undefined) {
        violations.push(`${file}: ${lines} > ${UI_MONOLITH_CEILING} (not allowlisted)`);
      } else if (lines > cap) {
        violations.push(`${file}: grew ${cap} -> ${lines} (shrink-only cap)`);
      }
      if (lines > HARD_UPPER_CEILING) {
        violations.push(`${file}: ${lines} > hard ceiling ${HARD_UPPER_CEILING}`);
      }
    }
    expect(violations).toEqual([]);
  });
});
