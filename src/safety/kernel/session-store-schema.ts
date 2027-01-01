/**
 * Runtime validation schema, port interfaces, and zero-PII export helpers
 * for `CrisisSessionStore`.
 *
 * @module safety/kernel/session-store-schema
 */

import { z } from 'zod';
import { CrisisCategorySchema, CrisisStateSchema } from '../contract/crisis-state-event.js';
import type { CrisisCategory, CrisisSessionState, CrisisState, CssrsLevel } from './types.js';

const SAFE_ID_RE = /^[A-Za-z0-9:._-]{1,128}$/;
const BCP47_LOCALE_RE = /^[A-Za-z]{2,4}(?:-[A-Za-z0-9]{2,8})*$/;

const CssrsLevelSchema = z.union([
  z.literal(0),
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
]);

const CrisisSubjectSchema = z.enum(['self', 'third_party', 'bereaved', 'none']);

export const PersistedCrisisSessionStateSchema = z
  .object({
    sessionId: z.string().regex(SAFE_ID_RE),
    userId: z.string().regex(SAFE_ID_RE).optional(),
    state: CrisisStateSchema,
    previousState: CrisisStateSchema,
    seq: z.number().int().nonnegative(),
    category: CrisisCategorySchema,
    subject: CrisisSubjectSchema,
    highestCssrsLevel: CssrsLevelSchema,
    highestStateReached: CrisisStateSchema,
    calmTurnStreak: z.number().int().nonnegative(),
    turnsInCurrentState: z.number().int().nonnegative(),
    memoryQuarantined: z.boolean(),
    everEnteredAcute: z.boolean(),
    locale: z.string().regex(BCP47_LOCALE_RE),
    isMinor: z.boolean(),
    createdAtMs: z.number().int().nonnegative(),
    updatedAtMs: z.number().int().nonnegative(),
  })
  .strict();

export interface CrisisSessionSaveResult {
  readonly stored: boolean;
  readonly conflict: boolean;
  readonly currentSeq: number;
}

export interface CrisisSessionMetadataExport {
  readonly sessionId: string;
  readonly state: CrisisState;
  readonly seq: number;
  readonly category: CrisisCategory;
  readonly highestCssrsLevel: CssrsLevel;
  readonly highestStateReached: CrisisState;
  readonly memoryQuarantined: boolean;
  readonly locale: string;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

export interface CrisisSessionStore {
  readonly get: (sessionId: string) => Promise<CrisisSessionState | null>;
  readonly save: (state: CrisisSessionState) => Promise<CrisisSessionSaveResult>;
  readonly delete: (sessionId: string) => Promise<void>;
  readonly eraseUserCrisisSessions: (userId: string) => Promise<{ readonly erasedCount: number }>;
  readonly exportUserCrisisSessionMetadata: (
    userId: string
  ) => Promise<readonly CrisisSessionMetadataExport[]>;
}

export interface CrisisRedisPort {
  readonly get: (key: string) => Promise<string | null>;
  readonly set: (key: string, value: string, ttlSeconds: number) => Promise<void>;
  readonly del: (key: string) => Promise<void>;
  readonly sadd?: (key: string, member: string) => Promise<void>;
  readonly smembers?: (key: string) => Promise<readonly string[]>;
  readonly srem?: (key: string, member: string) => Promise<void>;
}

export interface CrisisFirestorePort {
  readonly getSession: (sessionId: string) => Promise<Record<string, unknown> | null>;
  readonly saveSession: (
    sessionId: string,
    data: Record<string, unknown>,
    minSeq: number
  ) => Promise<{ readonly written: boolean; readonly existingSeq: number }>;
  readonly deleteSession: (sessionId: string) => Promise<void>;
  readonly listUserSessions: (userId: string) => Promise<ReadonlyArray<Record<string, unknown>>>;
  readonly deleteUserSessions: (userId: string) => Promise<number>;
}

export interface CrisisStoreLogger {
  readonly warn: (fields: Record<string, unknown>, message: string) => void;
  readonly error: (fields: Record<string, unknown>, message: string) => void;
}

export interface RedisFirestoreStoreOptions {
  readonly redis?: CrisisRedisPort;
  readonly firestore?: CrisisFirestorePort;
  readonly ttlSeconds?: number;
  readonly logger?: CrisisStoreLogger;
}

export function assertSafeId(value: string, label: 'sessionId' | 'userId'): void {
  if (!SAFE_ID_RE.test(value) || value === '.' || value === '..') {
    throw new Error(`Invalid ${label} format`);
  }
}

export function validatePersistedState(
  raw: unknown,
  logger: CrisisStoreLogger,
  source: 'write' | 'redis' | 'firestore'
): CrisisSessionState | null {
  const parsed = PersistedCrisisSessionStateSchema.safeParse(raw);
  if (!parsed.success) {
    logger.warn(
      { source, issueCount: parsed.error.issues.length },
      'Crisis session schema rejected'
    );
    return null;
  }
  return Object.freeze({ ...parsed.data });
}

export function toMetadataExport(state: CrisisSessionState): CrisisSessionMetadataExport {
  return Object.freeze({
    sessionId: state.sessionId,
    state: state.state,
    seq: state.seq,
    category: state.category,
    highestCssrsLevel: state.highestCssrsLevel,
    highestStateReached: state.highestStateReached,
    memoryQuarantined: state.memoryQuarantined,
    locale: state.locale,
    createdAtMs: state.createdAtMs,
    updatedAtMs: state.updatedAtMs,
  });
}
