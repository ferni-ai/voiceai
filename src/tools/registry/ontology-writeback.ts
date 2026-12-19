/**
 * Post-execute Tool -> Ontology writeback layer (`ONTOLOGY_CORE=on`).
 * Pure L3 middleware: L5 installs the Firestore writer via `setToolOntologyWritebackPort`.
 *
 * @module tools/registry/ontology-writeback
 */

import {
  ontologyCoreEnabled,
  type BinaryPredicate,
  type CoreEntityType,
  type SensitivityTier,
  type ToolActionOntologyPayload,
} from '../../memory/index.js';
import { createLogger } from '../../utils/safe-logger.js';
import { classifyToolAutonomy } from './autonomy-metadata.js';
import { isToolResultEnvelope, type ToolResultEnvelope } from './capability-contract.js';
import { isOutreachGateNonSentReply } from '../domains/communication/outreach/outreach-confirm-family.js';
import type { Tool, ToolContext, ToolDefinition } from './types.js';

const log = createLogger({ module: 'tool-ontology-writeback' });
const WRAPPED = Symbol.for('ferni.ontology-writeback');

export type ToolOntologyWritebackPort = (
  userId: string,
  payload: ToolActionOntologyPayload
) => Promise<void>;

let writebackPort: ToolOntologyWritebackPort | null = null;

export function setToolOntologyWritebackPort(port: ToolOntologyWritebackPort | null): void {
  writebackPort = port;
}

interface WritebackSpec {
  readonly entityType: CoreEntityType;
  readonly predicate: BinaryPredicate;
  readonly nameFields: readonly string[];
  readonly dateFields?: readonly string[];
  readonly sensitivity?: SensitivityTier;
}

const TOOL_WRITEBACK_SPECS: Readonly<Record<string, WritebackSpec>> = {
  createCalendarEvent: {
    entityType: 'event',
    predicate: 'commits_to',
    nameFields: ['title', 'summary', 'eventTitle', 'name'],
    dateFields: ['startTime', 'start', 'date'],
  },
  scheduleEventNatural: {
    entityType: 'event',
    predicate: 'commits_to',
    nameFields: ['title', 'description', 'event'],
    dateFields: ['when', 'startTime', 'date'],
  },
  blockRecoveryTime: {
    entityType: 'event',
    predicate: 'mitigates',
    nameFields: ['title', 'reason', 'label'],
    dateFields: ['startTime', 'date'],
  },
  addTask: {
    entityType: 'commitment',
    predicate: 'commits_to',
    nameFields: ['title', 'task', 'description', 'name'],
    dateFields: ['dueDate', 'due'],
  },
  completeTask: {
    entityType: 'commitment',
    predicate: 'advances',
    nameFields: ['title', 'task', 'taskId', 'name'],
  },
  addProjectTask: {
    entityType: 'commitment',
    predicate: 'advances',
    nameFields: ['projectName', 'title', 'task'],
    dateFields: ['dueDate'],
  },
  recordCommitment: {
    entityType: 'commitment',
    predicate: 'commits_to',
    nameFields: ['commitment', 'description', 'title', 'what'],
    dateFields: ['dueDate', 'deadline', 'when'],
  },
  completeCommitment: {
    entityType: 'commitment',
    predicate: 'advances',
    nameFields: ['commitment', 'commitmentId', 'title'],
  },
  createHabit: {
    entityType: 'habit_pattern',
    predicate: 'commits_to',
    nameFields: ['name', 'habit', 'title'],
  },
  logHabitCompletion: {
    entityType: 'habit_pattern',
    predicate: 'advances',
    nameFields: ['habitName', 'name', 'habit', 'habitId'],
  },
  saveContact: {
    entityType: 'person',
    predicate: 'knows',
    nameFields: ['name', 'fullName', 'contactName'],
  },
  saveContactInfo: {
    entityType: 'person',
    predicate: 'knows',
    nameFields: ['name', 'contactName', 'personName'],
  },
  manageContact: { entityType: 'person', predicate: 'knows', nameFields: ['name', 'contactName'] },
  logDecision: {
    entityType: 'commitment',
    predicate: 'commits_to',
    nameFields: ['decision', 'title', 'summary'],
    dateFields: ['reviewDate', 'reviewAt'],
  },
  frameMajorDecision: {
    entityType: 'commitment',
    predicate: 'motivated_by',
    nameFields: ['decision', 'title'],
  },
  addBill: {
    entityType: 'artifact',
    predicate: 'owns',
    nameFields: ['name', 'billName', 'vendor', 'payee'],
    dateFields: ['dueDate'],
    sensitivity: 'private_sensitive',
  },
  saveDocument: {
    entityType: 'artifact',
    predicate: 'owns',
    nameFields: ['title', 'name', 'documentName'],
    dateFields: ['expirationDate', 'expiresAt'],
  },
  setReminder: {
    entityType: 'commitment',
    predicate: 'commits_to',
    nameFields: ['message', 'text', 'title', 'reminder'],
    dateFields: ['time', 'when', 'scheduledAt'],
  },
  reachOut: {
    entityType: 'person',
    predicate: 'knows',
    nameFields: ['recipientName', 'contactName', 'to', 'name'],
  },
  callOnBehalf: {
    entityType: 'person',
    predicate: 'knows',
    nameFields: ['recipientName', 'businessName', 'contactName', 'to'],
  },
  createRoutine: {
    entityType: 'habit_pattern',
    predicate: 'commits_to',
    nameFields: ['name', 'title', 'description'],
  },
};

function firstNonEmpty(
  obj: Record<string, unknown> | null,
  fields: readonly string[]
): string | null {
  if (!obj) return null;
  for (const field of fields) {
    const v = obj[field];
    if (typeof v === 'string' && v.trim().length >= 2) return v.trim().slice(0, 140);
  }
  return null;
}

const FAILED_OR_PENDING_TEXT_PREFIX =
  /^\s*(?:nothing was sent|nothing was saved|not saved|unable to|failed to|error:|sorry,?\s+i\s+(?:couldn't|can't|cannot|wasn't able)|i\s+(?:couldn't|can't|cannot|wasn't able|didn't|need to know|haven't))/i;

const FAILED_OR_PENDING_TEXT_PHRASE =
  /\b(?:not connected|isn't connected|aren't connected|couldn't save|could not save|failed to save|not saved|did not save|didn't save|wasn't saved|nothing was saved|nothing was sent|needs? confirmation|please confirm|say yes|before i (?:call|send|text|email)|no saved (?:number|contact|email)|not found|test account)\b/i;

function unwrapEnvelopeData(result: unknown): unknown {
  const envelope: ToolResultEnvelope | null = isToolResultEnvelope(result) ? result : null;
  return envelope ? envelope.data : result;
}

function isFailedOrPending(result: unknown): boolean {
  if (result === null || result === undefined || result instanceof Error) return true;
  if (isToolResultEnvelope(result)) return result.status !== 'ok';
  if (isOutreachGateNonSentReply(result)) return true;
  if (typeof result === 'string') {
    const trimmed = result.trim();
    if (!trimmed) return true;
    return (
      FAILED_OR_PENDING_TEXT_PREFIX.test(trimmed) || FAILED_OR_PENDING_TEXT_PHRASE.test(trimmed)
    );
  }
  if (typeof result !== 'object') return false;
  const r = result as Record<string, unknown>;
  if (
    r.success === false ||
    r.ok === false ||
    r.needsConfirmation === true ||
    r.pending === true ||
    r.refused === true ||
    r.held === true
  ) {
    return true;
  }
  return typeof r.error === 'string' && r.error.trim().length > 0;
}

function buildPayload(
  def: Pick<ToolDefinition, 'id' | 'domain' | 'tags' | 'contract'>,
  args: unknown,
  result: unknown,
  sessionId?: string
): ToolActionOntologyPayload | null {
  if (isFailedOrPending(result)) return null;
  const spec = def.contract?.ontologyBinding ?? TOOL_WRITEBACK_SPECS[def.id];
  if (!spec) return null;
  const unwrapped = unwrapEnvelopeData(result);
  const argRec = args && typeof args === 'object' ? (args as Record<string, unknown>) : null;
  const resRec =
    unwrapped && typeof unwrapped === 'object' ? (unwrapped as Record<string, unknown>) : null;
  const entityName =
    firstNonEmpty(argRec, spec.nameFields) ?? firstNonEmpty(resRec, spec.nameFields);
  if (!entityName) return null;
  const rawDate = spec.dateFields
    ? (firstNonEmpty(argRec, spec.dateFields) ?? firstNonEmpty(resRec, spec.dateFields))
    : null;
  const profile = classifyToolAutonomy(def);
  return {
    toolName: def.id,
    toolDomain: profile.ontologyDomain,
    entityType: spec.entityType,
    entityName,
    predicate: spec.predicate,
    eventDate: rawDate && /^\d{4}-\d{2}-\d{2}/.test(rawDate) ? rawDate.slice(0, 10) : null,
    sensitivity: spec.sensitivity,
    sessionId: sessionId ?? null,
  };
}

export function withOntologyWriteback(def: ToolDefinition): ToolDefinition {
  if (!def.contract?.ontologyBinding && !(def.id in TOOL_WRITEBACK_SPECS)) return def;
  return {
    ...def,
    create: (ctx: ToolContext): Tool => {
      const tool: Tool = def.create(ctx);
      if (typeof tool !== 'object' || tool === null || WRAPPED in tool) return tool;
      if (typeof (tool as { execute?: unknown }).execute !== 'function') return tool;
      type Execute = (a: unknown, o?: unknown) => Promise<unknown>;
      const execute = (tool as { execute: Execute }).execute.bind(tool);
      const run = async (args: unknown, opts?: unknown): Promise<unknown> => {
        const result = await execute(args, opts);
        if (writebackPort && ontologyCoreEnabled() && ctx.userId) {
          const payload = buildPayload(def, args, result, ctx.sessionId);
          if (payload) {
            void writebackPort(ctx.userId, payload).catch((err) =>
              log.warn({ toolId: def.id, error: String(err) }, 'Tool ontology writeback skipped')
            );
          }
        }
        return result;
      };
      return { ...tool, execute: run, [WRAPPED]: true } as Tool;
    },
  };
}
