/**
 * Zero-read per-persona world slices (Wave 3, W3).
 *
 * `worldSliceFor(personaId, callSheet, options)` slices an already-loaded in-memory
 * call sheet for the active or arriving persona in 0 Firestore reads, enforces
 * `PERSONA_VISIBILITY`, masks sensitive calendar titles, filters forgotten topics and
 * contact data, and caps output strictly <= 600 chars with deterministic truncation.
 *
 * Pure domain module: zero Firestore imports, zero vendor SDKs, zero network I/O.
 *
 * @module memory/domain/world-slice
 */

import { flagOn } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { getPersonaVisibilityRule } from './persona-visibility.js';
import { collectCallSheetLines, createSliceCollector } from './world-slice-collectors.js';
import {
  MAX_WORLD_SLICE_CHARS,
  PERSONA_SLICE_SPECS,
  type WorldSliceCallSheet,
  type WorldSliceOptions,
} from './world-slice-types.js';

export * from './world-slice-types.js';

const log = createLogger({ module: 'world-slice' });

function truncateCleanly(text: string, maxLen: number): string {
  if (maxLen <= 0) return '';
  if (text.length <= maxLen) return text;
  if (maxLen <= 3) return text.slice(0, maxLen);
  const slice = text.slice(0, maxLen - 3);
  const lastSpace = slice.lastIndexOf(' ');
  const cut = lastSpace >= Math.floor((maxLen - 3) * 0.5) ? slice.slice(0, lastSpace) : slice;
  return `${cut.replace(/[\s,;:.-]+$/, '')}...`;
}

function fitToBudget(heading: string, lines: readonly string[], cap: number): string {
  if (lines.length === 0 || cap <= 0) return '';
  const selected: string[] = [];
  for (const line of lines) {
    if (`${heading}\n${[...selected, line].join('\n')}`.length <= cap) {
      selected.push(line);
      continue;
    }
    if (selected.length === 0) {
      const clipped = truncateCleanly(line, cap - heading.length - 1);
      if (clipped) selected.push(clipped);
    }
    break;
  }
  return selected.length > 0 ? truncateCleanly(`${heading}\n${selected.join('\n')}`, cap) : '';
}

/**
 * Pure zero-read persona slice over an in-memory call sheet / snapshot (W3).
 * Gated on `PERSONA_VISIBILITY` (flag-off returns `''`, byte-identical to main).
 * Strictly `<= 600` chars, 0 Firestore reads, fail-closed on unknown/crisis/held.
 */
export function worldSliceFor(
  personaId: string,
  callSheet: WorldSliceCallSheet | null | undefined,
  options: WorldSliceOptions = {}
): string {
  const enabled = options.enabled ?? flagOn('PERSONA_VISIBILITY', options.env);
  if (!enabled || options.crisisActive || options.memoryHeld || options.forgottenTopics === null) {
    const outcome = !enabled
      ? 'flag_off'
      : options.crisisActive
        ? 'crisis_suppressed'
        : options.memoryHeld
          ? 'memory_held'
          : 'forgotten_unreadable';
    log.debug({ personaId, outcome, chars: 0 }, 'worldSliceFor');
    return '';
  }
  const rule = getPersonaVisibilityRule(personaId);
  if (!rule) {
    log.debug({ personaId, outcome: 'unknown_persona', chars: 0 }, 'worldSliceFor');
    return '';
  }
  const spec = PERSONA_SLICE_SPECS[rule.personaId];
  const cap = Math.min(
    options.maxChars ?? spec.budgetChars,
    spec.budgetChars,
    MAX_WORLD_SLICE_CHARS
  );
  if (cap <= 0 || !spec.heading || !callSheet) {
    log.debug({ personaId: rule.personaId, outcome: 'locked_or_empty', chars: 0 }, 'worldSliceFor');
    return '';
  }
  const collector = createSliceCollector(rule.personaId, options.forgottenTopics ?? []);
  collectCallSheetLines(rule.personaId, callSheet, options.forgottenTopics ?? [], collector);
  const rendered = fitToBudget(spec.heading, collector.lines, cap);
  log.debug(
    {
      personaId: rule.personaId,
      outcome: rendered ? 'rendered' : 'empty',
      chars: rendered.length,
      renderedCount: collector.lines.length,
      withheldCount: collector.withheld,
    },
    'worldSliceFor'
  );
  return rendered;
}
