/**
 * Decides whether the website's computed-style diff fails its job
 * (.github/workflows/website-checks.yml, job style-diff).
 *
 * The diff itself is report-only: a website PR that means to look different shows differences,
 * and most website PRs do. What always fails, label or not, is a comparison that didn't happen:
 * no report.json, a report this can't read, no page read, or a built page the spec couldn't read
 * (it failed to load or its test errored). Before this, both passed unless the PR was labelled.
 * A PR labelled theme:refactor must also leave every light-mode computed colour unchanged.
 *
 *   node scripts/ci/website-style-diff-gate.mjs <report.json>
 *
 * LABELS_URL (with GITHUB_TOKEN) names the PR's labels endpoint; without it there are no labels.
 */
import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const REFACTOR_LABEL = 'theme:refactor';

/** Every reason the job fails; empty when it passes. `report` is null when the file is missing. */
export function gateErrors(report, labels) {
  if (report === null) {
    return ['no style-diff report: the comparison step failed before writing it. See its log.'];
  }
  const pages = report?.pages;
  if (!Array.isArray(pages?.unread) || typeof pages.read !== 'number') {
    return ['the style-diff report has no page counts, so it says nothing about the build.'];
  }
  const errors = [];
  if (pages.read === 0) errors.push('the style-diff report read no pages.');
  if (pages.unread.length > 0) {
    const shown = pages.unread.slice(0, 10).join(', ');
    errors.push(
      `${pages.unread.length} of ${pages.built} built pages were not read: ${shown}. A page that ` +
        "doesn't load or whose test errored was never compared. See the job summary."
    );
  }
  if (labels.includes(REFACTOR_LABEL)) {
    const light = report.totals?.light;
    if (typeof light?.differences !== 'number') {
      errors.push('theme:refactor PR: the report has no light-mode totals.');
    } else if (light.differences > 0) {
      errors.push(
        `theme:refactor PR changes light mode: ${light.differences} element differences on ` +
          `${light.pagesWithDifferences} pages. See the job summary.`
      );
    }
  }
  return errors;
}

async function labelsOf(url, token) {
  if (!url) return [];
  const response = await fetch(url, {
    headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' },
  });
  if (!response.ok) throw new Error(`labels: HTTP ${response.status}`);
  return (await response.json()).map((label) => label.name);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const path = process.argv[2];
  if (!path) throw new Error('usage: website-style-diff-gate.mjs <report.json>');
  const report = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
  const labels = await labelsOf(process.env.LABELS_URL, process.env.GITHUB_TOKEN);
  const errors = gateErrors(report, labels);
  for (const error of errors) console.log(`::error::${error}`);
  if (errors.length > 0) process.exit(1);
  console.log(
    `Every built page was compared (${report.pages.read}). The differences are report-only` +
      (labels.includes(REFACTOR_LABEL)
        ? '; light mode is identical, as theme:refactor needs.'
        : '.')
  );
}
