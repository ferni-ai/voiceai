import { EventEmitter } from 'node:events';
import { llm, voice } from '@livekit/agents';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const logCalls = vi.hoisted(() => ({
  info: [] as Array<{ module: string; fields: unknown; msg: unknown }>,
  warn: [] as Array<{ module: string; fields: unknown; msg: unknown }>,
}));

vi.mock('../../../utils/safe-logger.js', () => ({
  createLogger: (opts?: { module?: string } | string) => {
    const mod = typeof opts === 'string' ? opts : (opts?.module ?? 'unknown');
    return {
      debug: vi.fn(),
      info: vi.fn((fields: unknown, msg?: unknown) => {
        logCalls.info.push({ module: mod, fields, msg });
      }),
      warn: vi.fn((fields: unknown, msg?: unknown) => {
        logCalls.warn.push({ module: mod, fields, msg });
      }),
      error: vi.fn(),
    };
  },
}));

import { attachCutReplyHistory } from '../../../agents/shared/cut-reply-history.js';
import { ReplyWordTimings } from '../../tts-gateway/word-timings.js';
import {
  PROVENANCE_SPAN_EXTRA,
  attachDeliveredBoundaryLedger,
  createDeliveredBoundaryLedger,
  getDeliveredBoundaryLedger,
  getSessionBoundaryLedger,
  taste2BoundaryTruncationOn,
  type ProvenanceSpan,
} from '../delivered-boundary-ledger.js';

const settle = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });

describe('TASTE2 Exact Delivered-Boundary Ledger (TASTE2_BOUNDARY_TRUNCATION)', () => {
  beforeEach(() => {
    logCalls.info.length = 0;
    logCalls.warn.length = 0;
  });

  it('is off by default and leaves session and chat history untouched when off', () => {
    const offEnv = {};
    expect(taste2BoundaryTruncationOn(offEnv)).toBe(false);

    const session = new EventEmitter();
    const detach = attachDeliveredBoundaryLedger(
      session,
      'sess-off',
      createDeliveredBoundaryLedger(),
      offEnv
    );
    expect(getDeliveredBoundaryLedger(session)).toBeUndefined();
    expect(getSessionBoundaryLedger('sess-off')).toBeUndefined();
    detach();
  });

  it('truncates mid-sentence at exact word playback boundary without leaking unspoken tail', () => {
    const ledger = createDeliveredBoundaryLedger();
    const fullText = 'Let us check your calendar before calling Mia about Biscuit tonight.';
    ledger.beginReply('r1', fullText, 'sess-word');
    ledger.recordWordTimings('r1', [
      { word: 'Let', startMs: 0, endMs: 120 },
      { word: 'us', startMs: 120, endMs: 220 },
      { word: 'check', startMs: 220, endMs: 400 },
      { word: 'your', startMs: 400, endMs: 540 },
      { word: 'calendar', startMs: 540, endMs: 920 },
      { word: 'before', startMs: 920, endMs: 1200 },
      { word: 'calling', startMs: 1200, endMs: 1480 },
      { word: 'Mia', startMs: 1480, endMs: 1680 },
      { word: 'about', startMs: 1680, endMs: 1880 },
      { word: 'Biscuit', startMs: 1880, endMs: 2150 },
      { word: 'tonight.', startMs: 2150, endMs: 2500 },
    ]);

    const result = ledger.truncateAtPlayback('r1', 540);
    expect(result).toBeDefined();
    expect(result!.deliveredText).toBe('Let us check your');
    expect(result!.unspokenTail).toContain('calendar');
    expect(result!.deliveredText).not.toContain('Mia');
    expect(result!.deliveredText).not.toContain('Biscuit');
    expect(result!.provenanceSpan.charStart).toBe(0);
    expect(result!.provenanceSpan.charEnd).toBe('Let us check your'.length);
    expect(result!.provenanceSpan.wordEnd).toBe(4);
    expect(result!.provenanceSpan.playbackEndMs).toBe(540);
    expect(result!.provenanceSpan.truncated).toBe(true);
    expect(fullText.slice(0, result!.provenanceSpan.charEnd)).toBe(result!.deliveredText);
  });

  it('truncates mid-word at the exact syllable heard', () => {
    const ledger = createDeliveredBoundaryLedger();
    const fullText = 'I was remembering everything about Thursday afternoon.';
    ledger.beginReply('r2', fullText, 'sess-syl');
    ledger.recordWordTimings('r2', [
      { word: 'I', startMs: 0, endMs: 100 },
      { word: 'was', startMs: 100, endMs: 240 },
      { word: 'remembering', startMs: 240, endMs: 840 },
      { word: 'everything', startMs: 840, endMs: 1300 },
    ]);

    // 550ms is ~51.6% through "remembering" (4 syllables: re-mem-ber-ing -> 2 syllables heard)
    const result = ledger.truncateAtPlayback('r2', 550);
    expect(result).toBeDefined();
    expect(result!.truncatedMidWord).toBe(true);
    expect(result!.provenanceSpan.lastWordSyllablesHeard).toBeGreaterThan(0);
    expect(result!.provenanceSpan.lastWordSyllablesHeard).toBeLessThan(
      result!.provenanceSpan.lastWordSyllablesTotal
    );
    expect(result!.deliveredText).toBe(fullText.slice(0, result!.provenanceSpan.charEnd));
    expect(result!.deliveredText.startsWith('I was re')).toBe(true);
    expect(result!.deliveredText).not.toContain('remembering');
    expect(result!.deliveredText).not.toContain('everything');
  });

  it('streams word timings and playback ms from ReplyWordTimings observer', () => {
    const ledger = createDeliveredBoundaryLedger();
    ledger.beginReply('r3', 'Good morning Sam.', 'sess-stream');

    const timings = new ReplyWordTimings(true, {
      onWordTimings: (entries) => ledger.recordWordTimings('r3', entries),
      onPlaybackMs: (emittedMs) => ledger.advancePlayback('r3', emittedMs),
    });
    timings.add([
      { word: 'Good', start: 0, end: 0.2 },
      { word: 'morning', start: 0.2, end: 0.5 },
      { word: 'Sam.', start: 0.5, end: 0.8 },
    ]);
    // 24 kHz mono s16le: 24000 bytes = 500ms of playback
    const frames = [...timings.place([{ userdata: {} } as never], 24000, 24000)];
    expect(frames).toHaveLength(1);

    const cut = ledger.truncateAtPlayback('r3');
    expect(cut!.deliveredText).toBe('Good morning');
    expect(cut!.provenanceSpan.playbackEndMs).toBe(500);
    expect(cut!.deliveredText).not.toContain('Sam');
  });

  it('truncates canonical agent chatCtx and attaches ProvenanceSpan on barge-in', async () => {
    const env = { TASTE2_BOUNDARY_TRUNCATION: 'on' };
    const agent = new voice.Agent({ instructions: 'You are Ferni.' });
    const session = Object.assign(new EventEmitter(), { currentAgent: agent });
    const ledger = createDeliveredBoundaryLedger();
    const detachLedger = attachDeliveredBoundaryLedger(session, 'sess-chat', ledger, env);
    const detachCut = attachCutReplyHistory(session as never, { sessionId: 'sess-chat' }, env);

    const fullReply = 'We should check Thursday first and then confirm the surprise party for Mia.';
    ledger.beginReply('r4', fullReply, 'sess-chat');
    ledger.recordWordTimings('r4', [
      { word: 'We', startMs: 0, endMs: 120 },
      { word: 'should', startMs: 120, endMs: 280 },
      { word: 'check', startMs: 280, endMs: 460 },
      { word: 'Thursday', startMs: 460, endMs: 820 },
      { word: 'first', startMs: 820, endMs: 1050 },
      { word: 'and', startMs: 1050, endMs: 1180 },
      { word: 'then', startMs: 1180, endMs: 1320 },
      { word: 'confirm', startMs: 1320, endMs: 1620 },
      { word: 'the', startMs: 1620, endMs: 1700 },
      { word: 'surprise', startMs: 1700, endMs: 2050 },
      { word: 'party', startMs: 2050, endMs: 2300 },
      { word: 'for', startMs: 2300, endMs: 2420 },
      { word: 'Mia.', startMs: 2420, endMs: 2700 },
    ]);
    ledger.advancePlayback('r4', 820);

    const handle = voice.SpeechHandle.create();
    session.emit('speech_created', { speechHandle: handle, createdAt: 1000 });
    const committed = llm.ChatMessage.create({
      role: 'assistant',
      content: fullReply,
      interrupted: true,
      createdAt: 1500,
    });
    const ctx = agent.chatCtx.copy();
    ctx.insert(committed);
    await agent.updateChatCtx(ctx);
    handle._itemAdded([committed]);
    handle.interrupt();
    handle._markDone();
    await settle();

    const assistantMsgs = agent.chatCtx.items.filter(
      (i): i is llm.ChatMessage => i.type === 'message' && i.role === 'assistant'
    );
    expect(assistantMsgs).toHaveLength(1);
    const msg = assistantMsgs[0]!;
    expect(msg.textContent).toBe('We should check Thursday');
    expect(msg.textContent).not.toContain('surprise');
    expect(msg.textContent).not.toContain('Mia');

    const span = msg.extra?.[PROVENANCE_SPAN_EXTRA] as ProvenanceSpan | undefined;
    expect(span).toBeDefined();
    expect(span!.charEnd).toBe('We should check Thursday'.length);
    expect(span!.playbackEndMs).toBe(820);
    expect(span!.truncated).toBe(true);
    expect(fullReply.slice(span!.charStart, span!.charEnd)).toBe('We should check Thursday');

    detachCut();
    detachLedger();
  });

  it('logs structured boundary metrics with >= 1 hit and zero PII leakage', () => {
    const piiTokens = ['Sam Rivera', '555-0142', 'sam@example.com', 'Mia', 'Biscuit'];
    const ledger = createDeliveredBoundaryLedger();
    ledger.beginReply(
      'r-pii',
      'Sam Rivera emailed sam@example.com from 555-0142 about Mia and Biscuit.',
      'sess-pii-ledger'
    );
    ledger.recordWordTimings('r-pii', [
      { word: 'Sam', startMs: 0, endMs: 150 },
      { word: 'Rivera', startMs: 150, endMs: 350 },
      { word: 'emailed', startMs: 350, endMs: 600 },
    ]);
    ledger.truncateAtPlayback('r-pii', 350);

    const ledgerLogs = [...logCalls.info, ...logCalls.warn].filter(
      (entry) => entry.module === 'DeliveredBoundaryLedger'
    );
    expect(ledgerLogs.length).toBeGreaterThanOrEqual(1);
    const serialized = JSON.stringify(ledgerLogs);
    for (const token of piiTokens) {
      expect(serialized).not.toContain(token);
    }
  });
});
