#!/usr/bin/env node
/**
 * Spend guard for eval runs that spend Gemini money (live calls to the dev
 * agent, judges, generation). Seth capped the Google Cloud bill at $500 a month
 * (2026-12-29, issue #6471); ad-hoc eval runs and the dev agent calls they drive
 * were most of the overrun. Before such a run starts, this reads the project's
 * month-to-date net cost from the billing export and refuses the run when the
 * month is over pace (cap x day of month / days in month).
 *
 *   node scripts/lib/spend-guard.mjs     exit 0: go; exit 3: over pace, don't run
 *
 * Env:
 *   EVAL_SPEND_OVERRIDE="<why>"  run anyway (the reason is printed in the log)
 *   EVAL_MONTHLY_CAP_USD         the cap (default 500)
 *   BILLING_EXPORT_TABLE         project.dataset.table of the billing export
 *   GEMINI_BILLING_JOB           runs with a scheduled budget (the nightly sweep,
 *                                the eval gate) are exempt: their cost is set by
 *                                their schedule, not by who starts them
 * When the export can't be read (no bq, no credentials), it warns and lets the
 * run go: the guard is a brake on a Mac or CI with access, not a login check.
 *
 * @module scripts/lib/spend-guard
 */
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const DEFAULT_CAP_USD = 500;
/** The billing export table cost-alerts.yml reads (repo variable BILLING_EXPORT_TABLE). */
export const DEFAULT_TABLE = 'johnb-2025.billing_export.gcp_billing_export_v1_015B34_C55C7D_412EDC';
/** Jobs whose spend their schedule already bounds. */
export const EXEMPT_JOBS = ['nightly_sweep', 'ci_eval_gate'];
export const OVER_PACE_EXIT = 3;

/** The month's budget used up to the end of `now`'s UTC day. */
export function paceUsd(capUsd, now) {
  const days = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
  return (capUsd * now.getUTCDate()) / days;
}

/**
 * Go or stop for a run, given the month-to-date cost.
 * @returns {{ go: boolean, reason: string }}
 */
export function spendVerdict({ mtdUsd, now, capUsd = DEFAULT_CAP_USD, job = '', override = '' }) {
  if (override.trim()) return { go: true, reason: `override: ${override.trim()}` };
  if (EXEMPT_JOBS.includes(job)) return { go: true, reason: `${job} has a scheduled budget` };
  const pace = paceUsd(capUsd, now);
  const spent = `$${mtdUsd.toFixed(2)} spent this month, pace allows $${pace.toFixed(2)} of $${capUsd}`;
  return mtdUsd < pace ? { go: true, reason: spent } : { go: false, reason: `over pace: ${spent}` };
}

/** The SQL for the month-to-date net cost (credits included) of the month holding `now`. */
export function monthToDateSql(table, now) {
  if (!/^[A-Za-z0-9_.-]+$/.test(table)) throw new Error(`bad table name: ${table}`);
  const month = now.toISOString().slice(0, 7);
  // The partition filter keeps the scan to this month's rows (the export is
  // partitioned by load time, which can trail usage by a few days).
  return `SELECT ROUND(IFNULL(SUM(cost), 0) + IFNULL(SUM((SELECT SUM(c.amount) FROM UNNEST(credits) c)), 0), 2)
 FROM \`${table}\` WHERE DATE(_PARTITIONTIME) >= DATE '${month}-01' AND invoice.month = '${month.replace('-', '')}'`;
}

function readMonthToDate(table, now) {
  const out = execFileSync(
    'bq',
    ['query', '--use_legacy_sql=false', '--format=csv', '--quiet', monthToDateSql(table, now)],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000 }
  );
  const value = Number(out.trim().split('\n').pop());
  if (!Number.isFinite(value)) throw new Error(`unreadable cost: ${out.trim()}`);
  return value;
}

/** Exit code for this process's env: 0 go, OVER_PACE_EXIT stop. */
export function main(env = process.env, now = new Date(), read = readMonthToDate) {
  if (env.EVAL_DRY_RUN) return 0;
  const job = env.GEMINI_BILLING_JOB ?? '';
  const override = env.EVAL_SPEND_OVERRIDE ?? '';
  // Exempt and overridden runs need no query (the nightly calls run.sh ~60 times).
  const early = spendVerdict({ mtdUsd: 0, now, job, override });
  if (early.go && early.reason !== spendVerdict({ mtdUsd: 0, now }).reason) {
    console.error(`spend-guard: go (${early.reason})`);
    return 0;
  }
  const capUsd = Number(env.EVAL_MONTHLY_CAP_USD) || DEFAULT_CAP_USD;
  let mtdUsd;
  try {
    mtdUsd = read(env.BILLING_EXPORT_TABLE || DEFAULT_TABLE, now);
  } catch (error) {
    console.error(`spend-guard: could not read the billing export, running anyway (${error.message.split('\n')[0]})`);
    return 0;
  }
  const v = spendVerdict({ mtdUsd, now, capUsd });
  console.error(`spend-guard: ${v.go ? 'go' : 'STOP'} (${v.reason})`);
  if (!v.go) console.error('spend-guard: set EVAL_SPEND_OVERRIDE="<why>" to run anyway (issue #6471)');
  return v.go ? 0 : OVER_PACE_EXIT;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main());
}
