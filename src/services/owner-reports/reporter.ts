/**
 * How a context below outreach tells the owner that its work finished.
 * Workflows (L3) can't import the outreach senders (L4), so each process's
 * composition root registers the real reporter once
 * (services/outreach/owner-report-register.ts); unregistered, reports go
 * nowhere, as before. Never throws.
 *
 * @module services/owner-reports/reporter
 */

import { createLogger } from '../../utils/safe-logger.js';
import type { OwnerReport } from './owner-report.js';

const log = createLogger({ module: 'owner-reporter' });

type OwnerReporter = (report: OwnerReport) => Promise<unknown>;

let reporter: OwnerReporter = () => Promise.resolve(undefined);

/** Called once per process by its composition root. */
export function useOwnerReporter(fn: OwnerReporter): void {
  reporter = fn;
}

/** Tell the owner through the registered reporter; a failure is logged and returned as false. */
export async function reportToOwner(report: OwnerReport): Promise<boolean> {
  try {
    await reporter(report);
    return true;
  } catch (error) {
    log.warn({ source: report.source, error: String(error) }, 'Owner report failed');
    return false;
  }
}
