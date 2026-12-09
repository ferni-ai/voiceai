/**
 * Deep Nightly Dream cadence (Caller-Local `02:00-04:00` window):
 * - Enforces caller-local `02:00-04:00` window (graceful skip unless `forceWindow: true`)
 * - Hippocampal replay across recent episodes (excluding forgotten episodes)
 * - Non-destructive contradiction detection & healing (zero silent data loss)
 * - Cross-domain synthesis across work/health/people/money/dates/practice/general
 * - CallSheet & `ego_v2` pre-warm trigger via clean port
 *
 * Pure use-case module: zero Firestore or vendor SDK imports. Zero-PII structured logs.
 *
 * @module intelligence/dreaming/nightly-dream
 */

import type { Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { createDreamRunCounts, type DreamRunCounts } from './domain/dream-types.js';
import {
  dreamingEnabled,
  isWithinNightlyLocalWindow,
  type SafetyGateOutcome,
} from './dream-gates.js';
import type { CadenceExecutionResult } from './micro-dream.js';
import { detectAndPlanContradictions, synthesizeCrossDomainLinks } from './nightly-analysis.js';
import type {
  NightlyDreamInput,
  NightlyDreamPort,
  PrewarmTriggerRequest,
} from './ports/dream-ports.js';

export { detectAndPlanContradictions, synthesizeCrossDomainLinks } from './nightly-analysis.js';

const log = createLogger({ module: 'nightly-dream' });

export interface NightlyDreamExecutionOptions {
  readonly userId: string;
  readonly periodKey: string;
  readonly forgetGeneration: number;
  readonly callerTimeZone: string | null;
  readonly forceWindow?: boolean;
  readonly now: Date;
  readonly env?: Env;
  readonly verifyBeforeWrite?: () => Promise<SafetyGateOutcome>;
}

/** Runs the Deep Nightly Dream cadence with `02:00-04:00` local window and pre-write safety check. */
export async function executeNightlyDream(
  port: NightlyDreamPort,
  opts: NightlyDreamExecutionOptions
): Promise<CadenceExecutionResult> {
  if (!dreamingEnabled(opts.env)) return { ok: false, skipReason: 'flag_off' };

  if (!opts.forceWindow) {
    const windowCheck = isWithinNightlyLocalWindow(opts.now, opts.callerTimeZone);
    if (!windowCheck.inWindow) {
      log.info(
        {
          uid: opts.userId,
          cadence: 'nightly',
          periodKey: opts.periodKey,
          reason: 'outside_local_window',
        },
        'Nightly Dream skipped outside caller-local window'
      );
      return { ok: false, skipReason: 'outside_local_window' };
    }
  }

  const nowIso = opts.now.toISOString();
  const input: NightlyDreamInput = await port.loadNightlyInputs(opts.userId, {
    periodKey: opts.periodKey,
    nowIso,
  });
  const activeEpisodes = input.episodes.filter((e) => e.forgottenAt === null);
  const resolutions = detectAndPlanContradictions(input.activeClaims);
  const crossDomainLinks = synthesizeCrossDomainLinks(activeEpisodes, input.activeClaims);

  if (opts.verifyBeforeWrite) {
    const check = await opts.verifyBeforeWrite();
    if (!check.allowed) return { ok: false, skipReason: check.reason };
  }

  const contradictionsHealed =
    resolutions.length > 0 ? await port.applyContradictionResolutions(opts.userId, resolutions) : 0;
  const crossDomainRecorded =
    crossDomainLinks.length > 0
      ? await port.recordCrossDomainLinks(opts.userId, crossDomainLinks)
      : 0;
  const prewarmReq: PrewarmTriggerRequest = {
    periodKey: opts.periodKey,
    forgetGeneration: opts.forgetGeneration,
    targetArtifacts: ['call_sheet', 'ego_v2'],
    contradictionsHealed,
    crossDomainLinksFound: crossDomainRecorded,
    requestedAtIso: nowIso,
  };
  const prewarmed = await port.triggerPrewarm(opts.userId, prewarmReq);

  const counts: DreamRunCounts = createDreamRunCounts({
    episodesReplayed: activeEpisodes.length,
    contradictionsDetected: resolutions.length,
    contradictionsHealed,
    crossDomainLinksFound: crossDomainRecorded,
    prewarmsTriggered: prewarmed ? 1 : 0,
  });

  log.info(
    { uid: opts.userId, cadence: 'nightly', periodKey: opts.periodKey, counts },
    'Nightly Dream completed'
  );
  return { ok: true, counts };
}
