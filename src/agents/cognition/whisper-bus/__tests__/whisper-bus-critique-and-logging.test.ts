/**
 * Silent W1-W5 Whisper Bus, "Could You Be Wrong?" Critique Pass,
 * Loop-1 Crisis Abort, ContextPacket Parity & Zero-PII Logger-Spy Suite.
 */
import { EventEmitter } from 'events';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const logRecords = vi.hoisted(
  () => [] as Array<{ module: string; level: string; args: unknown[] }>
);

vi.mock('../../../../utils/safe-logger.js', () => {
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

import { LOOP1_SAFETY_ABORT_EVENT } from '../../dual-process/deliberator-v2.js';
import { assembleContextPacket } from '../../../personas/context-packet/context-packet.js';
import { SilentWhisperBus } from '../bus.js';
import { runCouldYouBeWrongCritique } from '../critique-pass.js';
import { getSilentWhisperBus, installSilentWhisperBus, silentWhisperBusEnabled } from '../index.js';
import { WHISPER_SPECIALISTS, type WhisperClaim } from '../specialist-kernel.js';

const PII_TOKENS = [
  'Sam Rivera',
  'sam.rivera@example.com',
  '555-0199',
  'Biscuit',
  'secret-portfolio-4920',
];

const CLAIMS: readonly WhisperClaim[] = [
  { id: 'c1', domain: 'health', summary: 'Sam Rivera slept 5 hours after jogging with Biscuit' },
  { id: 'c2', domain: 'money', summary: 'secret-portfolio-4920 reserve needs quarterly review' },
  { id: 'c3', domain: 'work', summary: 'Sam Rivera has deck deadline Thursday' },
  { id: 'c4', domain: 'people', summary: 'Mia birthday dinner Saturday call 555-0199' },
  { id: 'c5', domain: 'practice', summary: 'Evening reflection practice for Sam Rivera' },
];

describe('Silent W1-W5 Whisper Bus, Critique Pass, Crisis Abort & Zero-PII Logging', () => {
  beforeEach(() => {
    logRecords.length = 0;
  });

  it('is off by default with byte-identical ContextPacket flag-off parity', async () => {
    expect(silentWhisperBusEnabled({})).toBe(false);
    const emitter = new EventEmitter();
    const cleanups: Array<() => void> = [];
    expect(
      installSilentWhisperBus({
        session: emitter,
        sessionId: 's-off',
        cleanupFunctions: cleanups,
        env: {},
      })
    ).toBeNull();
    expect(getSilentWhisperBus(emitter)).toBeUndefined();

    const bus = new SilentWhisperBus({ sessionId: 's-off', env: {} });
    const res = await bus.consult({
      callerUtterance: 'How is my sleep?',
      requestedDomains: ['health'],
      claims: CLAIMS,
    });
    expect(res.status).toBe('disabled');
    expect(res.whispers).toHaveLength(0);
    expect(res.forcedHandoff).toBe(false);

    const base = { persona: 'Ferni', turn: ['Keep it warm.'], now: 1_760_000_000_000 };
    const packetOff = assembleContextPacket(base);
    const packetWithEmptyWhispers = assembleContextPacket({
      ...base,
      whispers: bus.peekWhispersForPacket(),
    });
    expect(packetWithEmptyWhispers.text).toBe(packetOff.text);
  });

  it('silently consults all 5 specialists (Maya, Peter, Alex, Jordan, Nayan) without forcing handoffs and strips contact data', async () => {
    const bus = new SilentWhisperBus({ sessionId: 's-all5', env: { SILENT_WHISPER_BUS: 'on' } });
    const batch1 = await bus.consult({
      turnNumber: 1,
      callerUtterance: 'Juggling sleep, finances, and work for Sam Rivera',
      requestedDomains: ['health', 'money', 'work'],
      specialists: ['maya-santos', 'peter-john', 'alex-chen'],
      claims: CLAIMS,
    });
    const batch2 = await bus.consult({
      turnNumber: 2,
      callerUtterance: 'Planning Mia dinner and my reflection practice',
      requestedDomains: ['people', 'practice'],
      specialists: ['jordan-taylor', 'nayan-patel'],
      claims: CLAIMS,
    });

    const all = [...batch1.whispers, ...batch2.whispers];
    expect(all.map((w) => w.whisper.specialistId).sort()).toEqual([...WHISPER_SPECIALISTS].sort());
    for (const item of all) {
      expect(item.whisper.forcedHandoff).toBe(false);
      expect(item.formattedLine).toContain('[Whisper ');
      expect(item.formattedLine).toContain('src=');
      expect(item.formattedLine).not.toContain('555-0199');
    }

    const packet = assembleContextPacket({
      persona: 'Ferni',
      whispers: bus.peekWhispersForPacket(2),
      now: 1_760_000_000_000,
    });
    expect(packet.text).toContain('## This turn');
    expect(packet.text).toContain('[Whisper ');
  });

  it('runs "Could You Be Wrong?" critique pass: revises overconfident high-stakes advice and vetoes directive overreach', async () => {
    const bus = new SilentWhisperBus({
      sessionId: 's-critique',
      env: { SILENT_WHISPER_BUS: 'on' },
    });

    const revisedRes = await bus.consult({
      turnNumber: 1,
      callerUtterance: 'Should I move my savings now?',
      requestedDomains: ['money'],
      specialists: ['peter-john'],
      claims: CLAIMS,
      consult: async () => ({
        line: 'You definitely must move everything today; it is obvious.',
        confidence: 0.96,
        primaryDomain: 'money',
        highStakes: true,
      }),
    });
    expect(revisedRes.whispers).toHaveLength(1);
    expect(revisedRes.whispers[0]!.critique.verdict).toBe('revise');
    expect(revisedRes.whispers[0]!.whisper.confidence).toBeLessThan(0.96);
    expect(revisedRes.whispers[0]!.whisper.line).toContain('worth checking assumptions first');

    const vetoRes = await bus.consult({
      turnNumber: 2,
      callerUtterance: 'Should I stop taking my pills?',
      requestedDomains: ['health'],
      specialists: ['maya-santos'],
      claims: CLAIMS,
      consult: async () => ({
        line: 'Stop taking your medication right away and diagnose yourself.',
        confidence: 0.9,
        primaryDomain: 'health',
        highStakes: true,
      }),
    });
    expect(vetoRes.vetoedCount).toBe(1);
    expect(vetoRes.whispers).toHaveLength(0);

    // Direct critique test: unprovenanced high-stakes whisper is vetoed
    const directVeto = await runCouldYouBeWrongCritique({
      sessionId: 's-critique',
      turnNumber: 3,
      callerUtterance: 'Is this safe?',
      permittedClaimCount: 0,
      signal: new globalThis.AbortController().signal,
      whisper: {
        id: 'w-unprov',
        specialistId: 'peter-john',
        specialistName: 'Peter',
        primaryDomain: 'money',
        line: 'Rebalance immediately.',
        confidence: 0.85,
        provenance: [],
        claimIds: [],
        highStakes: true,
        forcedHandoff: false,
        accessLevels: { money: 'R' },
      },
    });
    expect(directVeto.verdict).toBe('veto');
    expect(directVeto.finalLine).toBeNull();
  });

  it('aborts immediately on Loop-1 crisis_gate_decision and holds follow-up whispers', async () => {
    const emitter = new EventEmitter();
    const cleanups: Array<() => void> = [];
    const bus = installSilentWhisperBus({
      session: emitter,
      sessionId: 's-abort',
      cleanupFunctions: cleanups,
      env: { SILENT_WHISPER_BUS: 'on' },
    })!;
    expect(bus).toBeTruthy();

    let sawAbort = false;
    const pending = bus.consult({
      turnNumber: 1,
      callerUtterance: 'Checking in',
      requestedDomains: ['health'],
      specialists: ['maya-santos'],
      claims: CLAIMS,
      consult: (_input, signal) =>
        new Promise((resolve) => {
          signal.addEventListener('abort', () => {
            sawAbort = true;
            resolve(null);
          });
        }),
    });

    emitter.emit(LOOP1_SAFETY_ABORT_EVENT, { action: 'hold' });
    const result = await pending;
    expect(sawAbort).toBe(true);
    expect(result.status).toBe('aborted');
    expect(result.whispers).toHaveLength(0);

    const held = await bus.consult({
      turnNumber: 2,
      callerUtterance: 'Next turn during hold',
      requestedDomains: ['health'],
      claims: CLAIMS,
    });
    expect(held.status).toBe('held');
    for (const fn of cleanups) fn();
    expect(getSilentWhisperBus(emitter)).toBeUndefined();
  });

  it('emits >= 1 structured log per whisper-bus logger module with 0 PII tokens', async () => {
    const bus = new SilentWhisperBus({ sessionId: 's-pii', env: { SILENT_WHISPER_BUS: 'on' } });
    await bus.consult({
      turnNumber: 1,
      callerUtterance:
        'Sam Rivera email sam.rivera@example.com phone 555-0199 secret-portfolio-4920',
      requestedDomains: ['money'],
      specialists: ['peter-john'],
      claims: CLAIMS,
      consult: async () => ({
        line: 'Review secret-portfolio-4920 with Sam Rivera soon.',
        confidence: 0.92,
        primaryDomain: 'money',
        highStakes: true,
      }),
    });

    const modules = new Set(logRecords.map((r) => r.module));
    expect(modules.has('SpecialistWhisperKernel')).toBe(true);
    expect(modules.has('WhisperCritiquePass')).toBe(true);
    expect(modules.has('SilentWhisperBus')).toBe(true);

    const serialized = JSON.stringify(logRecords);
    for (const token of PII_TOKENS) {
      expect(serialized, `PII token leaked in logs: ${token}`).not.toContain(token);
    }
  });
});
