/**
 * Live `bogle_users/{uid}/pre_briefings` Writer (`hadPreBriefing=true` on 100%
 * of handoffs), GDPR Erasure/Export Parity, `persona-swap.ts` In-Flight Tool &
 * Pending Confirmation Preservation (100%), and Zero-PII Logger-Spy Suite.
 */
import type { Firestore } from '@google-cloud/firestore';
import type { llm, voice } from '@livekit/agents';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const logRecords = vi.hoisted(
  () => [] as Array<{ module: string; level: string; args: unknown[] }>
);
const dbHolder = vi.hoisted(() => ({ db: null as Firestore | null }));

vi.mock('../../../utils/safe-logger.js', () => {
  const make = (mod: string) => {
    const push =
      (level: string) =>
      (...args: unknown[]) => {
        logRecords.push({ module: mod, level, args });
      };
    return {
      debug: push('debug'),
      info: push('info'),
      warn: push('warn'),
      error: push('error'),
      child: (childBindings?: { module?: string }) => make(childBindings?.module ?? mod),
    };
  };
  return {
    createLogger: (bindings: string | { module?: string }) =>
      make(typeof bindings === 'string' ? bindings : (bindings?.module ?? 'unknown')),
    getLogger: () => make('root'),
  };
});

vi.mock('../../../utils/firestore-utils.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../utils/firestore-utils.js')>();
  return { ...actual, getFirestoreDb: () => dbHolder.db };
});

import {
  EXPORTED_STORES,
  KNOWN_USER_STORES,
} from '../../../services/platform/user-records-export.js';
import { withOutreachConfirmation } from '../../../tools/domains/communication/outreach/outreach-confirm.js';
import type { ToolDefinition } from '../../../tools/registry/types.js';
import { sanitizeWhisperLine } from '../../cognition/whisper-bus/visibility-acl.js';
import { installSilentWhisperBus } from '../../cognition/whisper-bus/index.js';
import { briefFromDesk, type HandoffDesk } from '../handoff-desk.js';
import { conversationSoFar } from '../persona-swap.js';
import { writeLivePreBriefing } from '../pre-briefing-writer.js';

interface FakeDbHandle {
  db: Firestore;
  writes: Array<{ path: string; data: Record<string, unknown> }>;
}

function makeFakeFirestore(userDoc: {
  exists: boolean;
  data?: Record<string, unknown>;
}): FakeDbHandle {
  const writes: Array<{ path: string; data: Record<string, unknown> }> = [];
  const db = {
    collection: (root: string) => ({
      doc: (uid: string) => ({
        get: async () => ({ exists: userDoc.exists, data: () => userDoc.data }),
        collection: (sub: string) => ({
          doc: (docId: string) => ({
            set: async (data: Record<string, unknown>) => {
              writes.push({ path: `${root}/${uid}/${sub}/${docId}`, data });
            },
          }),
        }),
      }),
    }),
  } as unknown as Firestore;
  return { db, writes };
}

describe('Live Pre-Briefing Writer & Persona-Swap In-Flight Tool Preservation', () => {
  beforeEach(() => {
    logRecords.length = 0;
    dbHolder.db = null;
  });

  it('writes bogle_users/{uid}/pre_briefings so 100% of handoffs have hadPreBriefing=true (rich & empty desk) with zero contact PII', async () => {
    const fake = makeFakeFirestore({ exists: true, data: { id: 'u_sam' } });
    dbHolder.db = fake.db;

    const session = { on: vi.fn(), off: vi.fn() };
    const cleanups: Array<() => void> = [];
    const bus = installSilentWhisperBus({
      session,
      sessionId: 'sess-handoff-1',
      cleanupFunctions: cleanups,
      env: { SILENT_WHISPER_BUS: 'on' },
    })!;
    await bus.consult({
      turnNumber: 1,
      callerUtterance: 'Checking on tax reserve',
      requestedDomains: ['money'],
      specialists: ['peter-john'],
      claims: [{ id: 'c_m1', domain: 'money', summary: 'Quarterly tax reserve target is $4,200' }],
    });

    const richDesk: HandoffDesk = {
      fromPersonaId: 'ferni',
      toPersonaId: 'peter-john',
      asked: ['Sam Rivera asked to review budget; email sam.rivera@example.com phone 555-0142'],
      waiting: undefined,
      unfinished: [],
    };
    const emptyDesk: HandoffDesk = {
      fromPersonaId: 'ferni',
      toPersonaId: 'maya-santos',
      asked: [],
      unfinished: [],
    };

    const cases = [
      { desk: richDesk, target: 'peter-john' },
      { desk: emptyDesk, target: 'maya-santos' },
      { desk: null, target: 'alex-chen' },
    ];

    let hadPreBriefingCount = 0;
    for (const c of cases) {
      const res = await briefFromDesk(
        c.desk,
        'u_sam',
        { targetPersonaId: c.target },
        { personaId: 'ferni', session, env: { SILENT_WHISPER_BUS: 'on' } }
      );
      if (res.preBriefing) hadPreBriefingCount++;
    }

    expect(hadPreBriefingCount).toBe(cases.length); // 100% hadPreBriefing=true
    expect(fake.writes).toHaveLength(cases.length);
    expect(fake.writes[0]!.path).toMatch(/^bogle_users\/u_sam\/pre_briefings\/brief_/);
    expect(JSON.stringify(fake.writes[0]!.data)).not.toContain('555-0142');
    expect(JSON.stringify(fake.writes[0]!.data)).not.toContain('sam.rivera@example.com');
    // Maya (money=NONE) must NOT receive Peter's money whisper in her pre-briefing!
    expect(JSON.stringify(fake.writes[1]!.data)).not.toContain('4,200');
    // Peter (money=R) DOES receive the money whisper in his pre-briefing!
    expect(JSON.stringify(fake.writes[0]!.data)).toContain('4,200');
  });

  it('respects GDPR erasure (skips writes when user is erasing/erased) and includes pre_briefings in GDPR export', async () => {
    const erasingFake = makeFakeFirestore({ exists: true, data: { erasing: true } });
    const skippedErasing = await writeLivePreBriefing({
      userId: 'u_erasing',
      fromPersonaId: 'ferni',
      targetPersonaId: 'alex-chen',
      desk: null,
      sanitizeText: sanitizeWhisperLine,
      db: erasingFake.db,
      env: { SILENT_WHISPER_BUS: 'on' },
    });
    expect(skippedErasing).toBeNull();
    expect(erasingFake.writes).toHaveLength(0);

    const erasedFake = makeFakeFirestore({ exists: false });
    const skippedErased = await writeLivePreBriefing({
      userId: 'u_gone',
      fromPersonaId: 'ferni',
      targetPersonaId: 'alex-chen',
      desk: null,
      sanitizeText: sanitizeWhisperLine,
      db: erasedFake.db,
      env: { SILENT_WHISPER_BUS: 'on' },
    });
    expect(skippedErased).toBeNull();
    expect(erasedFake.writes).toHaveLength(0);

    expect(EXPORTED_STORES.bogle_users).toContain('pre_briefings');
    expect(KNOWN_USER_STORES).toContain('bogle_users/{uid}/pre_briefings');
  });

  it('preserves 100% of in-flight tool calls and pending confirmations across persona swaps while dropping completed/handoff tools', async () => {
    const fc = (id: string, callId: string, name: string, args: string) =>
      ({ type: 'function_call', id, callId, name, args }) as unknown as llm.ChatItem;
    const fco = (id: string, callId: string, name: string, output: string) =>
      ({
        type: 'function_call_output',
        id,
        callId,
        name,
        output,
        isError: false,
      }) as unknown as llm.ChatItem;

    const userMsg = {
      type: 'message',
      id: 'm_1',
      role: 'user',
      content: ['Text Mia I am running late, and ask Alex about Friday.'],
    } as unknown as llm.ChatItem;
    const allItems = [
      userMsg,
      fc('fc_2', 'call_done_2', 'getWeather', '{"city":"Austin"}'),
      fco('fco_2', 'call_done_2', 'getWeather', '72F sunny'),
      fc('fc_4', 'call_pending_4', 'sendTextMessage', '{"to":"Mia","body":"Running 10 min late"}'),
      fco('fco_4', 'call_pending_4', 'sendTextMessage', 'Waiting on confirmation for Mia.'),
      fc('fc_1', 'call_inflight_1', 'lookupCalendar', '{"day":"Friday"}'),
      fc('fc_3', 'call_handoff_3', 'handoffToAlex', '{}'),
    ];
    const fakeSession = {
      currentAgent: { chatCtx: { items: allItems, copy: () => ({ items: [userMsg] }) } },
    } as unknown as voice.AgentSession<unknown>;

    const prevConfirm = process.env.OUTBOUND_CONFIRM;
    process.env.OUTBOUND_CONFIRM = 'on';
    try {
      const gated = withOutreachConfirmation(
        {
          id: 'sendTextMessage',
          create: () => ({ execute: vi.fn(async () => 'Sent.') }),
        } as unknown as ToolDefinition,
        {
          prepare: async (args) => ({ args, readBack: 'a text to Mia saying Running 10 min late' }),
        }
      );
      const tool = gated.create({ userId: 'u_sam' } as never) as {
        execute: (a: unknown, o: unknown) => Promise<unknown>;
      };
      await tool.execute(
        { to: 'Mia' },
        { ctx: { session: fakeSession }, toolCallId: 'call_pending_4' }
      );

      expect(conversationSoFar(fakeSession, {}).items).toHaveLength(1);
      const onCtx = conversationSoFar(fakeSession, { SILENT_WHISPER_BUS: 'on' }, 'call_pending_4');
      expect(onCtx.items.map((i) => (i as { id?: string }).id)).toEqual([
        'm_1',
        'fc_4',
        'fco_4',
        'fc_1',
      ]);
      // Also works automatically without explicit callId via confirmation output pattern
      const autoCtx = conversationSoFar(fakeSession, { SILENT_WHISPER_BUS: 'on' });
      expect(autoCtx.items.map((i) => (i as { id?: string }).id)).toEqual([
        'm_1',
        'fc_4',
        'fco_4',
        'fc_1',
      ]);
    } finally {
      if (prevConfirm === undefined) delete process.env.OUTBOUND_CONFIRM;
      else process.env.OUTBOUND_CONFIRM = prevConfirm;
    }

    expect(new Set(logRecords.map((r) => r.module)).has('PersonaSwap')).toBe(true);
    const serialized = JSON.stringify(logRecords);
    for (const token of ['Running 10 min late', 'Mia', 'u_sam']) {
      expect(serialized).not.toContain(token);
    }
  });

  it('logs >= 1 PreBriefingWriter event with zero PII', async () => {
    const fake = makeFakeFirestore({ exists: true, data: { id: 'u_sam' } });
    await writeLivePreBriefing({
      userId: 'u_sam',
      fromPersonaId: 'ferni',
      targetPersonaId: 'alex-chen',
      desk: {
        fromPersonaId: 'ferni',
        toPersonaId: 'alex-chen',
        asked: ['Sam Rivera secret-agenda-99 555-0199'],
        unfinished: [],
      },
      sanitizeText: sanitizeWhisperLine,
      db: fake.db,
      env: { SILENT_WHISPER_BUS: 'on' },
    });

    expect(logRecords.some((r) => r.module === 'PreBriefingWriter')).toBe(true);
    const serialized = JSON.stringify(logRecords);
    for (const token of ['Sam Rivera', 'secret-agenda-99', '555-0199', 'u_sam']) {
      expect(serialized).not.toContain(token);
    }
  });
});
