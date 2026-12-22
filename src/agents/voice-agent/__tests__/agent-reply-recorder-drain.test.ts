/**
 * Regression tests for #4846 (LIFE_LEDGER_DRAIN):
 * 1. Lazily resolves member identity when userId becomes available after
 *    registerAgentReplyRecorder (or lives on userData.userId).
 * 2. Tracks life-ledger flush in after-call-tasks so drainAfterCallTasks()
 *    waits for persona_told writes before per-call job process exit.
 * 3. Flag off preserves legacy behavior; logs contain zero caller PII/quotes.
 *
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit).
 */
import { EventEmitter } from 'node:events';
import { llm, voice } from '@livekit/agents';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  saved: [] as unknown[],
  logCalls: [] as unknown[][],
  releaseExtract: null as (() => void) | null,
  holdExtract: false,
}));

vi.mock('../../../utils/safe-logger.js', () => {
  const make = (): Record<string, unknown> => ({
    debug: (...a: unknown[]) => state.logCalls.push(a),
    info: (...a: unknown[]) => state.logCalls.push(a),
    warn: (...a: unknown[]) => state.logCalls.push(a),
    error: (...a: unknown[]) => state.logCalls.push(a),
    child: () => make(),
  });
  return { createLogger: make, getLogger: make };
});

vi.mock('../../../conversation/advanced-humanization-integration.js', () => ({
  recordAgentResponse: vi.fn(),
  recordAdviceGiven: vi.fn(),
}));

vi.mock('../../../services/identity/member-identity.js', () => ({
  isMemberIdentity: (id: string | undefined) => !!id && id.startsWith('uid-'),
}));

vi.mock('../../../config/generative-model.js', () => ({
  getGenerativeModel: async () => ({
    generateContent: async () => {
      if (state.holdExtract) {
        await new Promise<void>((resolve) => {
          state.releaseExtract = resolve;
        });
      }
      return {
        response: {
          text: () => 'Ferni has been reading an old mountaineering book about alpine peaks',
        },
      };
    },
  }),
}));

vi.mock('../../../utils/firestore-utils.js', async (orig) => ({
  ...(await orig<object>()),
  getFirestoreDb: () => {
    const col = { doc: () => ({}) };
    return {
      collection: () => ({ doc: () => ({ collection: () => col }) }),
      batch: () => ({
        set: (_: unknown, f: unknown) => void state.saved.push(f),
        commit: async () => undefined,
      }),
    };
  },
}));

import {
  clearAfterCallTasks,
  drainAfterCallTasks,
  pendingAfterCallTasks,
} from '../../../services/session/after-call-tasks.js';
import { holdForCrisis, resetCrisisMemoryHold } from '../../../utils/crisis-memory-hold.js';
import { noteCallerWords, resetMinorCare } from '../../../utils/minor-care.js';
import type { SessionServices } from '../../../services/index.js';
import type { UserData } from '../../shared/types.js';
import { registerAgentReplyRecorder } from '../agent-reply-recorder.js';

describe('agent reply recorder self-recall drain (#4846, LIFE_LEDGER_DRAIN)', () => {
  beforeEach(() => {
    clearAfterCallTasks();
    resetCrisisMemoryHold();
    resetMinorCare();
    state.saved.length = 0;
    state.logCalls.length = 0;
    state.holdExtract = false;
    state.releaseExtract = null;
    vi.unstubAllEnvs();
  });

  afterEach(() => {
    clearAfterCallTasks();
    resetCrisisMemoryHold();
    resetMinorCare();
    vi.unstubAllEnvs();
  });

  it('flag on: lazily binds late-resolved memberId and drains life-ledger flush via after-call-tasks', async () => {
    vi.stubEnv('LIFE_LEDGER_DRAIN', 'on');
    state.holdExtract = true;

    const session = new EventEmitter();
    // Simulate registration before member identity resolves (services is null initially)
    const userData = { personaId: 'ferni', userId: undefined as string | undefined } as UserData;
    const ctx = {
      sessionId: 'call-4846-on',
      services: null as SessionServices | null,
      userData,
    };
    registerAgentReplyRecorder(session as never, ctx);

    // Member identity resolves after greeting
    userData.userId = 'uid-sam-rivera';
    session.emit(voice.AgentSessionEventTypes.ConversationItemAdded, {
      type: 'conversation_item_added',
      item: llm.ChatMessage.create({
        role: 'assistant',
        content: 'I have been reading an old mountaineering book this week.',
      }),
    });
    await vi.waitFor(() => expect(userData.lastAgentResponse).toBeTruthy());
    await new Promise<void>((r) => {
      setTimeout(r, 0);
    });

    session.emit(voice.AgentSessionEventTypes.Close, {});
    expect(pendingAfterCallTasks()).toBeGreaterThan(0);

    let drained = false;
    const draining = drainAfterCallTasks(2000).then((left) => {
      drained = true;
      return left;
    });
    await new Promise<void>((r) => {
      setTimeout(r, 20);
    });
    expect(drained).toBe(false);

    // Release slow Gemini extraction and verify drain waits until saved
    await vi.waitFor(() => expect(state.releaseExtract).toBeTruthy());
    state.releaseExtract?.();
    expect(await draining).toBe(0);
    expect(state.saved).toHaveLength(1);

    const serialized = JSON.stringify(state.logCalls);
    expect(serialized).not.toContain('Sam Rivera');
    expect(serialized).not.toContain('mountaineering');
  });

  it('flag off (default): preserves legacy fire-and-forget behavior', async () => {
    const session = new EventEmitter();
    const userData = { personaId: 'ferni', userId: 'uid-sam-rivera' } as UserData;
    registerAgentReplyRecorder(session as never, {
      sessionId: 'call-4846-off',
      services: null,
      userData,
    });

    session.emit(voice.AgentSessionEventTypes.ConversationItemAdded, {
      type: 'conversation_item_added',
      item: llm.ChatMessage.create({
        role: 'assistant',
        content: 'I have been reading an old mountaineering book this week.',
      }),
    });
    await vi.waitFor(() => expect(userData.lastAgentResponse).toBeTruthy());
    session.emit(voice.AgentSessionEventTypes.Close, {});
    expect(pendingAfterCallTasks()).toBe(0);
    expect(state.saved).toEqual([]);
  });

  it('flag on: stores nothing on crisis-held or MINOR_CARE-held calls', async () => {
    vi.stubEnv('LIFE_LEDGER_DRAIN', 'on');
    vi.stubEnv('MINOR_CARE', 'on');

    for (const [sid, setup] of [
      ['call-4846-crisis', () => holdForCrisis('call-4846-crisis')],
      ['call-4846-minor', () => noteCallerWords('call-4846-minor', "I'm 15 years old")],
    ] as const) {
      setup();
      const session = new EventEmitter();
      const userData = { personaId: 'ferni', userId: 'uid-sam-rivera' } as UserData;
      registerAgentReplyRecorder(session as never, {
        sessionId: sid,
        services: null,
        userData,
      });
      session.emit(voice.AgentSessionEventTypes.ConversationItemAdded, {
        type: 'conversation_item_added',
        item: llm.ChatMessage.create({
          role: 'assistant',
          content: 'I have been reading an old mountaineering book this week.',
        }),
      });
      await vi.waitFor(() => expect(userData.lastAgentResponse).toBeTruthy());
      session.emit(voice.AgentSessionEventTypes.Close, {});
      expect(await drainAfterCallTasks(1000)).toBe(0);
    }
    expect(state.saved).toEqual([]);
  });
});
