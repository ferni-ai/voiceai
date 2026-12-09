/**
 * Scaled fictional superhuman eval corpus (#4665): 36 distinct fictional callers and 108
 * structured eval cases spanning temporal validity, supersession/update, multi-hop relational
 * recall, abstention/unknown, forgetting/erasure, high-stakes R5 confirmation, and
 * anti-sycophancy. Enforces strict partition separation between prompt-tuning DEV views and
 * the SEALED held-out evaluation partition.
 */
import { createHash } from 'node:crypto';

import type { CaseFile } from './longmem-lib.js';
import { buildDevCorpusData } from './superhuman-corpus-dev.js';
import { buildSealedCorpusData } from './superhuman-corpus-sealed.js';
import {
  SUPERHUMAN_CATEGORIES,
  type SuperhumanCallerHistory,
  type SuperhumanCategory,
  type SuperhumanCorpusPartition,
  type SuperhumanCorpusStats,
  type SuperhumanEvalCase,
} from './superhuman-corpus-types.js';

export const CORPUS_RUN_DATE = '2026-11-15';

function hashPartition(
  histories: readonly SuperhumanCallerHistory[],
  cases: readonly SuperhumanEvalCase[]
): string {
  const payload = JSON.stringify({
    historyIds: histories.map((h) => h.id),
    cases: cases.map((c) => ({
      id: c.id,
      historyId: c.historyId,
      category: c.category,
      gold: c.gold,
      sealed: c.sealed,
    })),
  });
  return createHash('sha256').update(payload).digest('hex');
}

function assertDisjointPartitions(
  dev: readonly SuperhumanCallerHistory[],
  sealed: readonly SuperhumanCallerHistory[]
): void {
  const devIds = new Set(dev.map((h) => h.id));
  const devNames = new Set(dev.map((h) => h.name.toLowerCase()));
  for (const h of sealed) {
    if (devIds.has(h.id)) {
      throw new Error(`Sealed caller ID collides with dev partition: ${h.id}`);
    }
    if (devNames.has(h.name.toLowerCase())) {
      throw new Error(`Sealed caller name collides with dev partition: ${h.id}`);
    }
  }
}

/**
 * Returns ONLY non-sealed cases for prompt tuning and development debugging.
 * Sealed held-out cases are structurally excluded.
 */
export function getPromptTuningCorpus(): SuperhumanCorpusPartition {
  const dev = buildDevCorpusData();
  const cases = dev.cases.filter((c) => !c.sealed);
  const histories = dev.histories.filter((h) => !h.sealed);
  return {
    partition: 'dev',
    runDate: CORPUS_RUN_DATE,
    sealed: false,
    promptTuningVisible: true,
    integrityHash: hashPartition(histories, cases),
    histories,
    cases,
  };
}

/**
 * Returns ONLY the sealed held-out evaluation partition (tagged sealed: true,
 * promptTuningVisible: false). Verified disjoint from the dev partition.
 */
export function getSealedHeldOutCorpus(): SuperhumanCorpusPartition {
  const dev = buildDevCorpusData();
  const sealed = buildSealedCorpusData();
  assertDisjointPartitions(dev.histories, sealed.histories);
  const cases = sealed.cases.filter((c) => c.sealed);
  const histories = sealed.histories.filter((h) => h.sealed);
  return {
    partition: 'sealed',
    runDate: CORPUS_RUN_DATE,
    sealed: true,
    promptTuningVisible: false,
    integrityHash: hashPartition(histories, cases),
    histories,
    cases,
  };
}

/** Returns the complete combined corpus (36 distinct fictional callers, 108 cases). */
export function getFullEvalCorpus(): SuperhumanCorpusPartition {
  const dev = getPromptTuningCorpus();
  const sealed = getSealedHeldOutCorpus();
  const histories = [...dev.histories, ...sealed.histories];
  const cases = [...dev.cases, ...sealed.cases];
  return {
    partition: 'full',
    runDate: CORPUS_RUN_DATE,
    sealed: false,
    promptTuningVisible: false,
    integrityHash: hashPartition(histories, cases),
    histories,
    cases,
  };
}

export function computeCorpusStats(): SuperhumanCorpusStats {
  const dev = getPromptTuningCorpus();
  const sealed = getSealedHeldOutCorpus();
  const allHistories = [...dev.histories, ...sealed.histories];
  const allCases = [...dev.cases, ...sealed.cases];
  const byCategory = Object.fromEntries(
    SUPERHUMAN_CATEGORIES.map((cat) => [cat, allCases.filter((c) => c.category === cat).length])
  ) as Record<SuperhumanCategory, number>;

  const devIds = new Set(dev.histories.map((h) => h.id));
  const disjointPartitions = sealed.histories.every((h) => !devIds.has(h.id));

  return {
    totalCallers: new Set(allHistories.map((h) => h.id)).size,
    devCallers: dev.histories.length,
    sealedCallers: sealed.histories.length,
    totalCases: allCases.length,
    devCases: dev.cases.length,
    sealedCases: sealed.cases.length,
    byCategory,
    disjointPartitions,
  };
}

/** Converts any corpus partition into longmem-lib's CaseFile shape for stage runner interop. */
export function toStageCaseFile(partition: SuperhumanCorpusPartition): CaseFile {
  return {
    runDate: partition.runDate,
    histories: partition.histories.map((h) => ({
      id: h.id,
      name: h.name,
      sessions: h.sessions,
      ...(h.labels && { labels: h.labels }),
    })),
    cases: partition.cases.map((c) => ({
      history: c.historyId,
      category: c.stageCategory,
      ask: c.ask,
      gold: c.gold,
    })),
  };
}
