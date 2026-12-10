/**
 * Durable, session-scoped Crisis Session Store (Redis hot cache + Firestore fallback).
 *
 * Invariants: zero module-level mutable state, strict Zod validation on write
 * (rejecting raw caller text), monotonic `seq` optimistic conflict guard, and
 * zero-PII error logging via `errorFields()`.
 *
 * @module safety/kernel/session-store
 */

import { errorFields } from '../../utils/error-class.js';
import { createLogger } from '../../utils/safe-logger.js';
import {
  assertSafeId,
  PersistedCrisisSessionStateSchema,
  toMetadataExport,
  validatePersistedState,
  type CrisisFirestorePort,
  type CrisisRedisPort,
  type CrisisSessionMetadataExport,
  type CrisisSessionSaveResult,
  type CrisisSessionStore,
  type CrisisStoreLogger,
  type RedisFirestoreStoreOptions,
} from './session-store-schema.js';
import type { CrisisSessionState } from './types.js';

export { PersistedCrisisSessionStateSchema };
export type {
  CrisisFirestorePort,
  CrisisRedisPort,
  CrisisSessionMetadataExport,
  CrisisSessionSaveResult,
  CrisisSessionStore,
  CrisisStoreLogger,
  RedisFirestoreStoreOptions,
};

const DEFAULT_TTL_SECONDS = 6 * 60 * 60;
const REDIS_SESSION_PREFIX = 'crisis:v2:session:';
const REDIS_USER_INDEX_PREFIX = 'crisis:v2:user_sessions:';

const sessionKey = (sessionId: string): string => `${REDIS_SESSION_PREFIX}${sessionId}`;
const userIndexKey = (userId: string): string => `${REDIS_USER_INDEX_PREFIX}${userId}`;

interface StoreContext {
  readonly redis?: CrisisRedisPort;
  readonly firestore?: CrisisFirestorePort;
  readonly ttlSeconds: number;
  readonly logger: CrisisStoreLogger;
}

function parseRedisJson(raw: string, logger: CrisisStoreLogger): CrisisSessionState | null {
  try {
    return validatePersistedState(JSON.parse(raw), logger, 'redis');
  } catch (err) {
    logger.warn(errorFields(err), 'Crisis session Redis JSON decode failed');
    return null;
  }
}

async function readFromRedis(
  ctx: StoreContext,
  sessionId: string
): Promise<CrisisSessionState | null> {
  if (!ctx.redis) return null;
  try {
    const raw = await ctx.redis.get(sessionKey(sessionId));
    return raw === null ? null : parseRedisJson(raw, ctx.logger);
  } catch (err) {
    ctx.logger.warn(errorFields(err), 'Crisis session Redis read failed');
    return null;
  }
}

async function writeToRedis(ctx: StoreContext, state: CrisisSessionState): Promise<boolean> {
  if (!ctx.redis) return false;
  try {
    await ctx.redis.set(sessionKey(state.sessionId), JSON.stringify(state), ctx.ttlSeconds);
    if (state.userId && ctx.redis.sadd) {
      await ctx.redis.sadd(userIndexKey(state.userId), state.sessionId);
    }
    return true;
  } catch (err) {
    ctx.logger.warn(errorFields(err), 'Crisis session Redis write failed');
    return false;
  }
}

async function saveWithPorts(
  ctx: StoreContext,
  validated: CrisisSessionState
): Promise<CrisisSessionSaveResult> {
  const serialized: Record<string, unknown> = { ...validated };
  if (ctx.firestore) {
    try {
      const res = await ctx.firestore.saveSession(validated.sessionId, serialized, validated.seq);
      if (!res.written) {
        return Object.freeze({ stored: false, conflict: true, currentSeq: res.existingSeq });
      }
      await writeToRedis(ctx, validated);
      return Object.freeze({ stored: true, conflict: false, currentSeq: validated.seq });
    } catch (err) {
      ctx.logger.error(errorFields(err), 'Crisis session Firestore write failed');
    }
    if (!ctx.redis) throw new Error('Crisis session store write failed');
  }
  const existing = await readFromRedis(ctx, validated.sessionId);
  if (existing !== null && validated.seq < existing.seq) {
    return Object.freeze({ stored: false, conflict: true, currentSeq: existing.seq });
  }
  const wroteRedis = await writeToRedis(ctx, validated);
  if (!wroteRedis) throw new Error('Crisis session store write failed');
  return Object.freeze({ stored: true, conflict: false, currentSeq: validated.seq });
}

async function eraseUserWithPorts(
  ctx: StoreContext,
  userId: string
): Promise<{ readonly erasedCount: number }> {
  assertSafeId(userId, 'userId');
  const sessionIds = new Set<string>();
  let erasedCount = 0;

  if (ctx.firestore) {
    let firestoreFailed = false;
    try {
      const docs = await ctx.firestore.listUserSessions(userId);
      for (const doc of docs) {
        const valid = validatePersistedState(doc, ctx.logger, 'firestore');
        if (valid) sessionIds.add(valid.sessionId);
      }
      erasedCount = await ctx.firestore.deleteUserSessions(userId);
    } catch (err) {
      ctx.logger.error(errorFields(err), 'Crisis session Firestore user erasure failed');
      firestoreFailed = true;
    }
    if (firestoreFailed) throw new Error('Failed to erase user crisis sessions');
  }

  if (ctx.redis) {
    const redisPort = ctx.redis;
    try {
      if (redisPort.smembers) {
        const indexed = await redisPort.smembers(userIndexKey(userId));
        for (const id of indexed) sessionIds.add(id);
      }
      await Promise.all([...sessionIds].map(async (id) => redisPort.del(sessionKey(id))));
      await redisPort.del(userIndexKey(userId));
      if (!ctx.firestore) erasedCount = sessionIds.size;
    } catch (err) {
      ctx.logger.warn(errorFields(err), 'Crisis session Redis user erasure failed');
    }
  }

  return Object.freeze({ erasedCount });
}

async function exportUserWithPorts(
  ctx: StoreContext,
  userId: string
): Promise<readonly CrisisSessionMetadataExport[]> {
  assertSafeId(userId, 'userId');
  if (!ctx.firestore) return Object.freeze([]);
  try {
    const docs = await ctx.firestore.listUserSessions(userId);
    const records: CrisisSessionMetadataExport[] = [];
    for (const doc of docs) {
      const valid = validatePersistedState(doc, ctx.logger, 'firestore');
      if (valid) records.push(toMetadataExport(valid));
    }
    return Object.freeze(records);
  } catch (err) {
    ctx.logger.error(errorFields(err), 'Crisis session Firestore metadata export failed');
  }
  throw new Error('Failed to export user crisis session metadata');
}

/**
 * Create a Redis (hot) + Firestore (durable fallback) `CrisisSessionStore`.
 */
export function createRedisFirestoreCrisisSessionStore(
  options: RedisFirestoreStoreOptions
): CrisisSessionStore {
  const ctx: StoreContext = {
    redis: options.redis,
    firestore: options.firestore,
    ttlSeconds: options.ttlSeconds ?? DEFAULT_TTL_SECONDS,
    logger: options.logger ?? createLogger({ module: 'crisis-session-store' }),
  };

  return Object.freeze({
    get: async (sessionId: string): Promise<CrisisSessionState | null> => {
      assertSafeId(sessionId, 'sessionId');
      const cached = await readFromRedis(ctx, sessionId);
      if (cached !== null) return cached;
      if (!ctx.firestore) return null;
      try {
        const doc = await ctx.firestore.getSession(sessionId);
        if (doc === null) return null;
        const valid = validatePersistedState(doc, ctx.logger, 'firestore');
        if (valid !== null) await writeToRedis(ctx, valid);
        return valid;
      } catch (err) {
        ctx.logger.error(errorFields(err), 'Crisis session Firestore read failed');
        return null;
      }
    },
    save: async (state: CrisisSessionState): Promise<CrisisSessionSaveResult> => {
      const validated = validatePersistedState(state, ctx.logger, 'write');
      if (validated === null) throw new Error('Invalid crisis session state payload');
      return saveWithPorts(ctx, validated);
    },
    delete: async (sessionId: string): Promise<void> => {
      assertSafeId(sessionId, 'sessionId');
      if (ctx.redis) {
        try {
          await ctx.redis.del(sessionKey(sessionId));
        } catch (err) {
          ctx.logger.warn(errorFields(err), 'Crisis session Redis delete failed');
        }
      }
      if (ctx.firestore) {
        try {
          await ctx.firestore.deleteSession(sessionId);
        } catch (err) {
          ctx.logger.error(errorFields(err), 'Crisis session Firestore delete failed');
        }
      }
    },
    eraseUserCrisisSessions: async (userId: string) => eraseUserWithPorts(ctx, userId),
    exportUserCrisisSessionMetadata: async (userId: string) => exportUserWithPorts(ctx, userId),
  });
}

/**
 * Create an isolated, instance-scoped in-memory `CrisisSessionStore` for tests.
 * Zero module-level global state.
 */
export function createInMemoryCrisisSessionStore(logger?: CrisisStoreLogger): CrisisSessionStore {
  const sessions = new Map<string, CrisisSessionState>();
  const log: CrisisStoreLogger = logger ?? createLogger({ module: 'crisis-session-store-mem' });

  return Object.freeze({
    get: async (sessionId: string): Promise<CrisisSessionState | null> => {
      assertSafeId(sessionId, 'sessionId');
      await Promise.resolve();
      return sessions.get(sessionId) ?? null;
    },
    save: async (state: CrisisSessionState): Promise<CrisisSessionSaveResult> => {
      const validated = validatePersistedState(state, log, 'write');
      if (validated === null) throw new Error('Invalid crisis session state payload');
      await Promise.resolve();
      const existing = sessions.get(validated.sessionId);
      if (existing !== undefined && validated.seq < existing.seq) {
        return Object.freeze({ stored: false, conflict: true, currentSeq: existing.seq });
      }
      sessions.set(validated.sessionId, validated);
      return Object.freeze({ stored: true, conflict: false, currentSeq: validated.seq });
    },
    delete: async (sessionId: string): Promise<void> => {
      assertSafeId(sessionId, 'sessionId');
      sessions.delete(sessionId);
      await Promise.resolve();
    },
    eraseUserCrisisSessions: async (userId: string): Promise<{ readonly erasedCount: number }> => {
      assertSafeId(userId, 'userId');
      await Promise.resolve();
      let erasedCount = 0;
      for (const [id, record] of sessions.entries()) {
        if (record.userId === userId) {
          sessions.delete(id);
          erasedCount += 1;
        }
      }
      return Object.freeze({ erasedCount });
    },
    exportUserCrisisSessionMetadata: async (
      userId: string
    ): Promise<readonly CrisisSessionMetadataExport[]> => {
      assertSafeId(userId, 'userId');
      await Promise.resolve();
      const out: CrisisSessionMetadataExport[] = [];
      for (const record of sessions.values()) {
        if (record.userId === userId) out.push(toMetadataExport(record));
      }
      return Object.freeze(out);
    },
  });
}
