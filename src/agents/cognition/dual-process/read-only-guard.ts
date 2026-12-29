/**
 * Hard read-only tool guard for Loop 2 (Heartbeat Speculative Thinkers) and
 * Loop 3 (Async System-2 Deliberator v2).
 *
 * Fail-closed: any speculative or System-2 tool call not explicitly marked
 * readOnly, not in the read-only allowlist, or matching a mutating verb is
 * rejected before execution.
 *
 * @module agents/cognition/dual-process/read-only-guard
 */
import { createLogger } from '../../../utils/safe-logger.js';

const log = createLogger({ module: 'ReadOnlyToolGuard' });

export interface ReadOnlyToolSpec {
  readonly name: string;
  readonly readOnly: boolean;
  readonly mutating?: boolean;
}

type ViolationReason =
  'mutating_flag' | 'not_marked_read_only' | 'mutating_verb' | 'not_allowlisted';

export class ReadOnlyToolViolationError extends Error {
  readonly toolName: string;
  readonly reason: ViolationReason;

  constructor(toolName: string, reason: ViolationReason) {
    super(`Read-only guard rejected tool "${toolName}" (${reason})`);
    this.name = 'ReadOnlyToolViolationError';
    this.toolName = toolName;
    this.reason = reason;
  }
}

// The real read-only tools the heartbeat planner may start (speculative-plan.ts).
const READ_ONLY_TOOL_ALLOWLIST: ReadonlySet<string> = new Set([
  'getCalendarToday',
  'getCalendarWeek',
  'getContactInfo',
  'recallFromMemory',
  // The deliberator's own context lookups (deliberator-v2.ts readOnlyLookups).
  'readOntologyContext',
  'readBdiFraming',
]);

const MUTATING_TOOL_PATTERN =
  /(?:^|_|-)(?:send|delete|remove|update|create|book|schedule|reschedule|pay|transfer|call|dial|sms|write|mutate|cancel|post|put|patch|approve|confirm|erase|forget|modify|set|add)(?:[A-Z]|_|-|$)|(?:Send|Delete|Remove|Update|Create|Book|Schedule|Pay|Transfer|Dial|Write|Mutate|Cancel|Erase|Forget|Modify)/;

function reject(toolName: string, reason: ViolationReason): never {
  log.warn({ toolName, reason }, 'READ_ONLY_TOOL_REJECTED');
  throw new ReadOnlyToolViolationError(toolName, reason);
}

/**
 * Throws ReadOnlyToolViolationError if `spec` is not strictly read-only.
 */
export function assertReadOnlyTool(spec: ReadOnlyToolSpec): void {
  const name = spec.name.trim();
  if (spec.mutating === true) reject(name, 'mutating_flag');
  if (spec.readOnly !== true) reject(name, 'not_marked_read_only');
  if (MUTATING_TOOL_PATTERN.test(name)) reject(name, 'mutating_verb');
  if (!READ_ONLY_TOOL_ALLOWLIST.has(name)) reject(name, 'not_allowlisted');
}

/**
 * Executes a read-only tool call after passing the hard read-only guard.
 * Returns null immediately if `signal` is already aborted.
 */
export async function executeReadOnlyGuarded<T>(
  spec: ReadOnlyToolSpec,
  run: (signal: AbortSignal) => Promise<T>,
  signal: AbortSignal
): Promise<T | null> {
  assertReadOnlyTool(spec);
  if (signal.aborted) return null;
  return run(signal);
}
