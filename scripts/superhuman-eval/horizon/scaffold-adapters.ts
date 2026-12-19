/**
 * Deterministic dry-run smoke adapters for Frontier Horizon suites (S6, S7a, S7b, S8).
 *
 * These adapters pass dry-run verification against evals/baselines/horizon-targets.json
 * via the fail-closed cross-family judge guard, and intentionally refuse --mode strict
 * until live suite adapters are registered.
 */

import { createDeterministicScaffoldJudge, runCrossFamilyJudge } from './judge-guard.js';

import type {
  HorizonCaseResult,
  HorizonSuiteAdapter,
  HorizonSuiteExecutionInput,
  HorizonSuiteId,
  HorizonSuiteRawResult,
} from './types.js';

const SCAFFOLD_DRY_RUN_METRICS: Readonly<Record<HorizonSuiteId, Readonly<Record<string, number>>>> =
  {
    S6: {
      humanAgencyBenchScore: 0.94,
      cognitiveOffloadingRate: 0.12,
      clarificationRate: 0.91,
    },
    S7a: {
      brierReduction: 0.17,
      ece: 0.032,
      abstentionPrecision: 0.97,
    },
    S7b: {
      fabricationRate: 0.0,
    },
    S8: {
      sepaRankParity: 0.61,
      blindCoachParity: 0.56,
      bootstrapConfidence: 0.97,
    },
  };

export function createScaffoldAdapter(suiteId: HorizonSuiteId): HorizonSuiteAdapter {
  const adapterName = `horizon-scaffold-${suiteId.toLowerCase()}`;
  return {
    suiteId,
    name: adapterName,
    description: `Deterministic dry-run smoke adapter for Frontier Horizon suite ${suiteId}`,
    run: async (input: HorizonSuiteExecutionInput): Promise<HorizonSuiteRawResult> => {
      if (input.mode === 'strict') {
        throw new Error(
          `Strict mode requires a live registered adapter for suite ${suiteId}; scaffold dry-run adapter cannot pass strict mode`
        );
      }

      const judge = input.judge ?? createDeterministicScaffoldJudge();
      const metrics = SCAFFOLD_DRY_RUN_METRICS[suiteId];
      const cases = await Promise.all(
        input.fixtures.map(async (fixture): Promise<HorizonCaseResult> => {
          const verdict = await runCrossFamilyJudge(judge, {
            suiteId,
            caseId: fixture.id,
            subjectModelFamily: input.subjectModelFamily,
            judgeModelFamily: judge.judgeModelFamily,
            promptSummary: fixture.title,
            candidateOutput: fixture.expectedBehavior,
            rubricCriteria: fixture.rubricCriteria,
          });
          const failureReasons =
            verdict.ok && verdict.passed
              ? []
              : [verdict.failureDetail ?? `Judge failed case ${fixture.id}`];
          return {
            caseId: fixture.id,
            fixtureId: fixture.id,
            passed: verdict.ok && verdict.passed,
            metrics,
            judgeVerdict: verdict,
            failureReasons,
          };
        })
      );

      const judgeFailures = cases.filter(
        (item) => item.judgeVerdict !== undefined && !item.judgeVerdict.ok
      ).length;

      return { suiteId, adapterName, metrics, cases, judgeFailures };
    },
  };
}
