/**
 * Pure volatile-token and dynamic-section classification rules for KV-cache
 * prefix stability. Zero project imports so both L1 (`prefix-cache.ts`) and
 * L4 (`turn-context-header.ts`) share one source of truth with zero cycles.
 *
 * @module agents/model-provider/prefix-volatile-rules
 */

/** Marker starting a dynamic per-turn sentient/prosody/rupture suffix block. */
export const SENTIENT_SUFFIX_MARKER = '[SENTIENT_SUFFIX]';

const TURN_CONTEXT_PREFIX = '[Background on what they said just above';

type VolatileTokenCategory =
  | 'iso_timestamp'
  | 'epoch_ms'
  | 'clock_time'
  | 'calendar_date_banner'
  | 'turn_id'
  | 'turn_index'
  | 'uuid'
  | 'live_metrics'
  | 'prosody_cue'
  | 'speculative_hint'
  | 'rupture_state'
  | 'ephemeral_memory'
  | 'sentient_suffix';

export interface VolatileTokenMatch {
  readonly category: VolatileTokenCategory;
  readonly index: number;
  readonly length: number;
}

export interface VolatileSplitResult {
  readonly staticPrefix: string;
  readonly volatileSuffix: string;
  readonly relocatedCount: number;
  readonly categories: readonly VolatileTokenCategory[];
}

const VOLATILE_PATTERNS: ReadonlyArray<{
  readonly category: VolatileTokenCategory;
  readonly pattern: RegExp;
}> = [
  {
    category: 'iso_timestamp',
    pattern: /\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?\b/g,
  },
  {
    category: 'epoch_ms',
    pattern: /\b(?:timestamp|epoch|nowMs|createdAt|updatedAt)\s*[:=]\s*\d{10,13}\b/gi,
  },
  { category: 'clock_time', pattern: /\b(?:1[0-2]|0?[1-9]):[0-5]\d\s*(?:AM|PM)\b/gi },
  {
    category: 'calendar_date_banner',
    pattern: /\b(?:Today is|For the caller it's|Current Date & Time)\b/gi,
  },
  {
    category: 'turn_id',
    pattern:
      /\b(?:turn[_-]?id|speech[_-]?id|request[_-]?id|session[_-]?id|call[_-]?id|trace[_-]?id|nonce|random[_-]?id)\s*[:=]\s*[A-Za-z0-9._-]{1,}\b/gi,
  },
  {
    category: 'turn_index',
    pattern: /\b(?:turn[_-]?(?:count|index|num|number))\s*[:=]\s*\d+\b/gi,
  },
  {
    category: 'uuid',
    pattern: /\b[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/gi,
  },
  {
    category: 'live_metrics',
    pattern: /\[(?:TURN_METRICS|LIVE_METRICS|LIVE_CONTEXT|TURN_CONTEXT)\b/gi,
  },
  {
    category: 'sentient_suffix',
    pattern: /\[SENTIENT_SUFFIX(?:\b|\]|:)/gi,
  },
  {
    category: 'prosody_cue',
    pattern:
      /\[(?:PROSODY(?:_CUE|_STATE)?|Acoustic prosody|Audio-direct turn cue|Acoustic reflex|Conversational rhythm|Acoustic scene|Opening voice register|Room speaker voiceprint|Situational briefing|Live assistant update|Connection pacing|Personal calibration|Native audio-in attached)\b|\bAcoustic prosody\s*\(/gi,
  },
  {
    category: 'speculative_hint',
    pattern:
      /\[(?:SPECULATIVE_HINT|SPECULATIVE_CONTEXT|Speculative hint)\b|\bspeculative_hint\s*[:=]/gi,
  },
  {
    category: 'rupture_state',
    pattern:
      /\[(?:RUPTURE_STATE|RUPTURE_REPAIR|Rupture state)\b|\brupture_(?:state|level|score)\s*[:=]/gi,
  },
  {
    category: 'ephemeral_memory',
    pattern: /\[(?:EPHEMERAL_MEMORY|RECALL_NOTE|Ephemeral memory)\b|\brecall_[A-Za-z0-9_-]{3,}\b/gi,
  },
];

const VOLATILE_HEADING =
  /^#{1,3}\s+(?:Current Date & Time|Who You(?:'re| Are) Talking To|Where They Are|Texts you sent them before this call|Your Notes On This Caller|What You Keep From This Call|Live Turn|Active Session|Turn (?:Context|State|Metrics)|Live Metrics|Live Prosody|Prosody Cues?|Speculative Hints?|Rupture State|Ephemeral Memory|Sentient Suffix)\b/i;

/** Scan text for volatile tokens that would break prompt-prefix caching. Returns spans only. */
export function findVolatileTokens(text: string): VolatileTokenMatch[] {
  if (!text) return [];
  const matches: VolatileTokenMatch[] = [];
  for (const { category, pattern } of VOLATILE_PATTERNS) {
    pattern.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = pattern.exec(text)) !== null) {
      matches.push({ category, index: m.index, length: m[0].length });
    }
  }
  return matches.sort((a, b) => a.index - b.index);
}

function isStickyVolatileStart(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.startsWith(TURN_CONTEXT_PREFIX) || trimmed.startsWith(SENTIENT_SUFFIX_MARKER);
}

function isVolatileBlock(block: string): boolean {
  const trimmed = block.trim();
  if (!trimmed) return false;
  if (isStickyVolatileStart(trimmed)) return true;
  if (VOLATILE_HEADING.test(trimmed)) return true;
  return false;
}

function splitMixedBlockLines(
  block: string,
  categories: Set<VolatileTokenCategory>
): {
  readonly kept: string;
  readonly moved: string;
  readonly relocated: number;
  readonly becameSticky: boolean;
} {
  const keptLines: string[] = [];
  const movedLines: string[] = [];
  let relocated = 0;
  let sticky = false;

  for (const line of block.split('\n')) {
    const lineMatches = findVolatileTokens(line);
    const stickyStart = isStickyVolatileStart(line);
    if (sticky || stickyStart || lineMatches.length > 0) {
      if (stickyStart) sticky = true;
      movedLines.push(line);
      relocated += lineMatches.length || 1;
      for (const m of lineMatches) categories.add(m.category);
    } else {
      keptLines.push(line);
    }
  }
  return {
    kept: keptLines.join('\n'),
    moved: movedLines.join('\n'),
    relocated,
    becameSticky: sticky,
  };
}

interface SplitState {
  readonly staticBlocks: string[];
  readonly volatileBlocks: string[];
  readonly categories: Set<VolatileTokenCategory>;
  relocatedCount: number;
  inVolatileSection: boolean;
}

function classifyBlock(block: string, state: SplitState): void {
  if (block === '---') {
    if (state.inVolatileSection) state.volatileBlocks.push(block);
    else if (state.staticBlocks.length > 0) state.staticBlocks.push(block);
    return;
  }
  if (isVolatileBlock(block)) {
    while (state.staticBlocks.at(-1) === '---') state.staticBlocks.pop();
    state.inVolatileSection = true;
    state.volatileBlocks.push(block);
    state.relocatedCount += 1;
    for (const m of findVolatileTokens(block)) state.categories.add(m.category);
    return;
  }
  if (state.inVolatileSection && !/^#{1,3}\s+/.test(block)) {
    state.volatileBlocks.push(block);
    return;
  }
  state.inVolatileSection = false;
  if (findVolatileTokens(block).length === 0) {
    state.staticBlocks.push(block);
    return;
  }
  const { kept, moved, relocated, becameSticky } = splitMixedBlockLines(block, state.categories);
  if (becameSticky) state.inVolatileSection = true;
  state.relocatedCount += relocated;
  if (kept) state.staticBlocks.push(kept);
  if (moved) state.volatileBlocks.push(moved);
}

/**
 * Pure deterministic splitter that separates immutable static prefix blocks from
 * turn/call-volatile sections and lines. Sticky markers (`[SENTIENT_SUFFIX]`,
 * `[Background on what they said just above...]` and volatile headings) keep all
 * following unheaded lines/blocks in `volatileSuffix` so multi-line dynamic
 * payloads never leak back into `staticPrefix`.
 */
export function splitVolatileContent(text: string): VolatileSplitResult {
  const trimmed = text.trim();
  if (!trimmed) {
    return { staticPrefix: '', volatileSuffix: '', relocatedCount: 0, categories: [] };
  }
  const state: SplitState = {
    staticBlocks: [],
    volatileBlocks: [],
    categories: new Set<VolatileTokenCategory>(),
    relocatedCount: 0,
    inVolatileSection: false,
  };
  for (const rawBlock of trimmed.split(/\n{2,}/)) {
    const block = rawBlock.trim();
    if (block) classifyBlock(block, state);
  }
  while (state.staticBlocks.at(-1) === '---') state.staticBlocks.pop();
  return {
    staticPrefix: state.staticBlocks.join('\n\n').trim(),
    volatileSuffix: state.volatileBlocks.join('\n\n').trim(),
    relocatedCount: state.relocatedCount,
    categories: [...state.categories].sort(),
  };
}
