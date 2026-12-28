#!/usr/bin/env node
// The nightly flag arm's report (docs/plans/2026-11-26-nightly-flag-arms.md, design 1): the same
// scenarios, same night, same build, called once as an ordinary eval caller (off) and once as a
// caller whose own flag overrides set NIGHTLY_ARM_FLAGS (on). Per metric: off and on scenario
// means, on minus off, and a 95% CI from scenario resamples (paired.mjs). Report only: it never
// changes the sweep's exit code. An arm whose flags the dev logs don't show applied ("Cohort flags
// applied" naming every armed flag) is NO DATA: the on calls may have run with the agent defaults.
//
// usage: arm-report.mjs <off-dir> <on-dir> "<FLAG=value ...>" <cloud-agents.json>   (markdown on stdout)
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { MIN_BOOT_CLUSTERS } from '../judge-stats.mjs';
import { pairedCompare, sweepValues } from '../paired.mjs';

/** The metrics worth a row: every judge dimension, humanLikelihood, the gate and the reply gap. */
const shown = (metric) =>
  metric.startsWith('judge:') || metric === 'gate' || metric === 'replyGapMedMs';

const f = (x) => (typeof x === 'number' ? x.toFixed(2) : '-');

/**
 * How many dev log entries say "Cohort flags applied" with every armed flag name in them
 * (cohort-flags.ts logs the caller's own flags). `logs` is gcloud logging read's JSON array.
 */
export function appliedCount(logs, flags = '') {
  const names = String(flags)
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.split('=')[0]);
  if (!Array.isArray(logs) || !names.length) return 0;
  // Whole flag names only: DELIBERATION must not match an entry naming only DELIBERATION_DEEP.
  const named = names.map((n) => new RegExp(`(^|[^A-Z0-9_])${n}($|[^A-Z0-9_])`));
  return logs
    .map((entry) => JSON.stringify(entry))
    .filter((t) => t.includes('Cohort flags applied') && named.every((re) => re.test(t))).length;
}

/** Markdown for one night's arm from pairedCompare rows (off as A, on as B). */
export function armReport(rows, flags, applied = 0) {
  const kept = rows.filter((r) => shown(r.metric));
  const head = `## Flag arm: ${flags || '(none)'}\n\nSame build, same night: each armed scenario called off and on (on = the eval caller's own flag overrides). Report only.\n`;
  if (!applied)
    return `${head}\nNO DATA: the dev logs don't show "Cohort flags applied" for these flags, so the on calls may have run with the agent's defaults (is COHORT_FLAGS=on on dev?).\n`; // prettier-ignore
  if (!kept.length) return `${head}\nNO DATA: fewer than 2 scenarios ran in both arms.\n`;
  const lines = [
    '| Metric | Off | On | On - off | 95% CI | Scenarios | Calls off/on |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...kept.map((r) => {
      const clear = r.ci[0] > 0 || r.ci[1] < 0;
      const diff = `${f(r.diff)}${clear ? ' *' : ''}`;
      return `| ${r.metric.replace(/^judge:/, '')} | ${f(r.meanA)} | ${f(r.meanB)} | ${diff} | [${f(r.ci[0])}, ${f(r.ci[1])}] | ${r.scenarios} | ${r.calls.join('/')} |`;
    }),
  ];
  const notes = ['`*`: the CI is clear of 0.'];
  if (kept.some((r) => r.scenarios < MIN_BOOT_CLUSTERS))
    notes.push(`Under ${MIN_BOOT_CLUSTERS} shared scenarios the CI runs narrow: a direction, not a verdict; count a flag only after two arm nights out of three agree.`); // prettier-ignore
  return `${head}\n${lines.join('\n')}\n\n${notes.join(' ')}\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const [off, on, flags = '', logFile = ''] = process.argv.slice(2);
  if (!off || !on) {
    console.error(
      'usage: arm-report.mjs <off-dir> <on-dir> "<FLAG=value ...>" <cloud-agents.json>'
    );
    process.exit(2);
  }
  let logs = [];
  try {
    if (logFile && existsSync(logFile)) logs = JSON.parse(readFileSync(logFile, 'utf8'));
  } catch (error) {
    console.error(`arm-report: ${logFile} is not JSON (${error.message}); the arm is NO DATA`);
  }
  const applied = appliedCount(logs, flags);
  process.stdout.write(armReport(pairedCompare(sweepValues(off), sweepValues(on)), flags, applied));
}
