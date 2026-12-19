/**
 * Closed-Loop Commitment Verifier (`COMMITMENT_VERIFIER`, off by default).
 *
 * Captures explicit promises made by BOTH the account owner ("I'll send the deck by 5")
 * and third parties Ferni spoke with ("They said they'll email the quote today"), verifies
 * completion against incoming signals/confirmations, and surfaces approaching or overdue
 * commitments gently before anything slips.
 *
 * @module agents/multi-agent/commitment-verifier
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import type { LiveCallBehaviorsInput } from './live-call-behaviors.js';

const log = createLogger({ module: 'CommitmentVerifier' });

function commitmentVerifierOn(env: Env = process.env): boolean {
  return flagOn('COMMITMENT_VERIFIER', env);
}

type CommitmentOwner = 'self' | 'third_party';
type CommitmentStatus = 'open' | 'verified' | 'overdue';

export interface TrackedCommitment {
  readonly id: string;
  readonly userId: string;
  readonly owner: CommitmentOwner;
  readonly counterparty?: string;
  readonly summary: string;
  readonly dueAtMs: number;
  status: CommitmentStatus;
  readonly createdAtMs: number;
  verifiedAtMs?: number;
}

const commitmentsByUser = new Map<string, TrackedCommitment[]>();
const MAX_COMMITMENTS_PER_USER = 50;

const SELF_COMMITMENT_RE =
  /\b(?:i(?:'ll|\s+will|\s+need\s+to|\s+have\s+to|\s+gotta)\s+)(send|email|text|call|pay|submit|finish|book|reply|share|follow\s+up)\b([^.!?]{2,90})/i;

const THIRD_PARTY_COMMITMENT_RE =
  /\b(?:they|she|he|office|clinic|rep)\s+(?:said\s+)?(?:they(?:'ll|\s+will)|will|promised\s+to)\s+(send|email|text|call\s+back|refund|confirm|waive|deliver)\b([^.!?]{2,90})/i;

const COMPLETION_SIGNAL_RE =
  /\b(?:i\s+(?:just\s+)?(?:sent|emailed|paid|submitted|finished|booked|called)|already\s+(?:sent|paid|done|handled)|got\s+the\s+(?:quote|email|confirmation|refund))\b/i;

function normalizeKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getList(userId: string): TrackedCommitment[] {
  let list = commitmentsByUser.get(userId);
  if (!list) {
    list = [];
    commitmentsByUser.set(userId, list);
  }
  return list;
}

/** Record an explicit commitment for `userId` (deduplicated by normalized summary). */
function noteInCallPromise(params: {
  readonly userId: string;
  readonly owner: CommitmentOwner;
  readonly summary: string;
  readonly counterparty?: string;
  readonly dueAtMs?: number;
  readonly nowMs?: number;
}): TrackedCommitment {
  const nowMs = params.nowMs ?? Date.now();
  const list = getList(params.userId);
  const norm = normalizeKey(params.summary);
  const existing = list.find((c) => c.status === 'open' && normalizeKey(c.summary) === norm);
  if (existing) return existing;

  const entry: TrackedCommitment = {
    id: `cmt_${nowMs.toString(36)}_${list.length + 1}`,
    userId: params.userId,
    owner: params.owner,
    counterparty: params.counterparty,
    summary: params.summary.trim().slice(0, 140),
    dueAtMs: params.dueAtMs ?? nowMs + 6 * 3600_000,
    status: 'open',
    createdAtMs: nowMs,
  };
  if (list.length >= MAX_COMMITMENTS_PER_USER) list.shift();
  list.push(entry);
  log.info({ userId: params.userId, owner: entry.owner, id: entry.id }, 'COMMITMENT_RECORDED');
  return entry;
}

/** Extract commitments or completion signals from a spoken/outreach transcript. */
function observeCommitmentText(
  userId: string,
  text: string,
  source: 'caller' | 'outreach',
  counterparty?: string,
  nowMs = Date.now()
): { readonly added: TrackedCommitment | null; readonly verifiedIds: string[] } {
  const verifiedIds: string[] = [];
  if (COMPLETION_SIGNAL_RE.test(text)) {
    const words = new Set(
      normalizeKey(text)
        .split(' ')
        .filter((w) => w.length >= 4)
    );
    for (const c of getList(userId)) {
      if (c.status === 'verified') continue;
      const cWords = normalizeKey(c.summary)
        .split(' ')
        .filter((w) => w.length >= 4);
      if (cWords.some((w) => words.has(w))) {
        c.status = 'verified';
        c.verifiedAtMs = nowMs;
        verifiedIds.push(c.id);
      }
    }
  }

  const selfMatch = source === 'caller' ? SELF_COMMITMENT_RE.exec(text) : null;
  if (selfMatch) {
    const summary = `${selfMatch[1] ?? ''}${selfMatch[2] ?? ''}`.trim();
    return {
      added: noteInCallPromise({ userId, owner: 'self', summary, nowMs }),
      verifiedIds,
    };
  }

  const thirdMatch = THIRD_PARTY_COMMITMENT_RE.exec(text);
  if (thirdMatch) {
    const summary = `${thirdMatch[1] ?? ''}${thirdMatch[2] ?? ''}`.trim();
    return {
      added: noteInCallPromise({ userId, owner: 'third_party', counterparty, summary, nowMs }),
      verifiedIds,
    };
  }

  return { added: null, verifiedIds };
}

/** List open/overdue commitments for `userId`, marking any past-due ones as overdue. */
export function getOpenCommitments(userId: string, nowMs = Date.now()): TrackedCommitment[] {
  const list = commitmentsByUser.get(userId) ?? [];
  for (const c of list) {
    if (c.status === 'open' && nowMs > c.dueAtMs) c.status = 'overdue';
  }
  return list.filter((c) => c.status !== 'verified');
}

/** Attach live caller commitment observation on `conversation_item_added`. */
export function installCommitmentVerifier(
  input: LiveCallBehaviorsInput,
  env: Env = process.env,
  nowMs?: () => number
): (() => void) | null {
  if (!commitmentVerifierOn(env) || !input.userId) return null;
  const { userId, sessionWithEvents, sessionEventHandlers } = input;
  const onItem = (ev: unknown): void => {
    const item = (
      ev as { item?: { role?: unknown; textContent?: unknown; counterparty?: unknown } } | undefined
    )?.item;
    if (typeof item?.textContent !== 'string') return;
    const now = nowMs?.() ?? Date.now();
    if (item.role === 'user') {
      observeCommitmentText(userId, item.textContent, 'caller', undefined, now);
    } else if (item.role === 'outreach') {
      const cp = typeof item.counterparty === 'string' ? item.counterparty : undefined;
      observeCommitmentText(userId, item.textContent, 'outreach', cp, now);
    }
  };
  sessionWithEvents.on?.('conversation_item_added', onItem);
  sessionEventHandlers.push({ event: 'conversation_item_added', handler: onItem });
  return () => undefined;
}
