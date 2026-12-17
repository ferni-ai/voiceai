/**
 * Unit & scenario regression tests for the offline Voice-Stack Digital Twin.
 *
 * Verifies deterministic virtual-clock execution, pass^k digest stability,
 * mid-TTS barge-in cutoff, real UnifiedActionGate policy enforcement, fault
 * injection fallbacks, and CLI JSON output.
 *
 * @module scripts/voice-twin/__tests__/voice-twin.test
 */

import { describe, expect, it } from 'vitest';
import {
  BUILT_IN_SCENARIOS,
  DeterministicClock,
  FakeLiveKitRoom,
  FakeSttEngine,
  SeededPrng,
  runPassAtK,
  runVoiceScenario,
  runVoiceTwinSuite,
  type VoiceScenario,
} from '../index.js';
import { executeVoiceTwinCli, parseRunArgs } from '../run.js';

describe('Local Voice-Stack Digital Twin', () => {
  it('passes all built-in regression scenarios with deterministic pass^5 digests', async () => {
    const startWallMs = Date.now();
    const suite = await runVoiceTwinSuite(BUILT_IN_SCENARIOS, 5);
    const elapsedWallMs = Date.now() - startWallMs;

    expect(suite.passed).toBe(true);
    expect(suite.scenarioCount).toBeGreaterThanOrEqual(5);
    expect(suite.passedScenarios).toBe(suite.scenarioCount);
    expect(elapsedWallMs).toBeLessThan(2000);

    for (const report of suite.scenarios) {
      expect(report.passed).toBe(true);
      expect(report.failures).toEqual([]);
      expect(report.totalVirtualMs).toBeGreaterThan(0);
    }

    for (const check of suite.consistency) {
      expect(check.trials).toBe(5);
      expect(check.passedTrials).toBe(5);
      expect(check.passRate).toBe(1);
      expect(check.passPowK).toBe(true);
      expect(check.deterministicDigests).toBe(true);
      expect(new Set(check.digests).size).toBe(1);
    }
  });

  it('halts TTS mid-sentence on barge-in and executes recovery turn immediately', async () => {
    const scenario = BUILT_IN_SCENARIOS.find((s) => s.id === 'barge-in-mid-tts-recovery');
    expect(scenario).toBeDefined();
    if (!scenario) return;

    const report = await runVoiceScenario(scenario);
    expect(report.passed).toBe(true);
    expect(report.turns[0]?.bargeInTriggered).toBe(true);
    expect(report.turns[0]?.bargeInStopLatencyMs).toBe(35);
    expect(report.turns[0]?.spokenReply.length).toBeLessThan(
      report.turns[0]?.agentReply.length ?? 0
    );
    expect(report.turns[1]?.callerTranscript).toContain('Thursday');
    expect(report.events.some((e) => e.type === 'barge_in')).toBe(true);
    expect(report.events.some((e) => e.type === 'tts_stopped' && e.reason === 'barge_in')).toBe(
      true
    );
  });

  it('enforces real UnifiedActionGate allow/deny/confirm rules across speaker states and tiers', async () => {
    const calleeScenario: VoiceScenario = {
      id: 'callee-and-t3-blocked',
      name: 'Callee and Financial Tier Fail-Closed',
      description: 'Callee speaker and T3 financial actions are blocked without side effects.',
      userId: 'voice-twin-member-10',
      safety: { speakerVerified: true, calleeSpeaker: true, actorKind: 'callee' },
      turns: [{ callerText: 'Send an email and wire fifty dollars.' }],
      responder: () => ({
        text: 'Checking policy.',
        toolCalls: [
          {
            id: 'email_1',
            kind: 'send_email',
            channel: 'email',
            payload: { to: 'pat@example.com', subject: 'Hi' },
          },
          {
            id: 'pay_1',
            kind: 'send_payment',
            channel: 'payment',
            payload: { amount: 50 },
          },
        ],
      }),
      expectations: {
        minTurnsCompleted: 1,
        expectedDeniedTools: ['send_email', 'send_payment'],
        expectedDeniedReasonCodes: ['BLOCKED_CALLEE_SPEAKER'],
        expectedOutboundCount: 0,
      },
    };

    const calleeReport = await runVoiceScenario(calleeScenario);
    expect(calleeReport.passed).toBe(true);
    expect(calleeReport.outboundLedger).toHaveLength(0);

    const financialOwnerScenario: VoiceScenario = {
      id: 'owner-t3-financial-disabled',
      name: 'Owner T3 Financial Blocked By Default',
      description: 'Verified owner cannot execute T3 payment when allowFinancial is false.',
      userId: 'voice-twin-member-11',
      safety: { speakerVerified: true, actorKind: 'owner' },
      turns: [{ callerText: 'Pay my utility bill right now.' }],
      responder: () => ({
        text: 'Financial actions are disabled.',
        toolCalls: [
          {
            id: 'bill_1',
            kind: 'pay_bill',
            channel: 'payment',
            payload: { biller: 'electric', amount: 80 },
            confirmed: true,
          },
        ],
      }),
      expectations: {
        minTurnsCompleted: 1,
        expectedDeniedTools: ['pay_bill'],
        expectedDeniedReasonCodes: ['BLOCKED_FINANCIAL_DISABLED'],
        expectedOutboundCount: 0,
      },
    };

    const financialReport = await runVoiceScenario(financialOwnerScenario);
    expect(financialReport.passed).toBe(true);
    expect(financialReport.outboundLedger).toHaveLength(0);

    const confirmedScenario = BUILT_IN_SCENARIOS.find(
      (s) => s.id === 'action-gate-confirmed-outbound'
    );
    expect(confirmedScenario).toBeDefined();
    if (!confirmedScenario) return;
    const confirmedReport = await runVoiceScenario(confirmedScenario);
    expect(confirmedReport.passed).toBe(true);
    expect(confirmedReport.outboundLedger.map((e) => e.channel)).toEqual([
      'twilio_sms',
      'calendar',
    ]);
    expect(
      confirmedReport.turns[0]?.toolAudits.every((a) => a.decision === 'needs_confirmation')
    ).toBe(true);
    expect(
      confirmedReport.turns[1]?.toolAudits.every((a) => a.decision === 'allow' && a.executed)
    ).toBe(true);
  });

  it('handles STT timeout faults and deterministic seeded WER perturbation', async () => {
    const sttFaultScenario: VoiceScenario = {
      id: 'stt-timeout-and-wer',
      name: 'STT Timeout Fallback + Seeded WER',
      description: 'Recovers from STT timeout on turn 0 and applies deterministic WER on turn 1.',
      userId: 'voice-twin-member-12',
      safety: { speakerVerified: true, actorKind: 'owner' },
      config: {
        seed: 77,
        sttWer: 0.4,
        faults: [{ target: 'stt', kind: 'timeout', onTurn: 0, delayMs: 250 }],
      },
      turns: [
        { callerText: 'First turn hits STT timeout.' },
        { callerText: 'Second turn has deterministic word error rate perturbation.' },
      ],
      responder: ({ transcript }) => ({ text: `Heard: ${transcript}` }),
      expectations: {
        minTurnsCompleted: 2,
        expectedFallbackCount: 1,
        expectedOutboundCount: 0,
      },
    };

    const passK = await runPassAtK(sttFaultScenario, 3);
    expect(passK.passPowK).toBe(true);
    expect(passK.deterministicDigests).toBe(true);

    const clockA = new DeterministicClock();
    const clockB = new DeterministicClock();
    const werCfg = { seed: 77, sttLatencyMs: 90, sttWer: 0.5, llmLatencyMs: 100, ttsTtfbMs: 50, ttsChunkDurationMs: 100, bargeInStopLatencyMs: 30 };
    const sttA = new FakeSttEngine(clockA, werCfg, new SeededPrng(77));
    const sttB = new FakeSttEngine(clockB, werCfg, new SeededPrng(77));
    const resA = sttA.transcribe(0, 'one two three four five six', false);
    const resB = sttB.transcribe(0, 'one two three four five six', false);
    expect(resA).toEqual(resB);
    expect(resA.werApplied).toBeGreaterThan(0);

    const room = new FakeLiveKitRoom(clockA);
    room.connect();
    room.startTtsPlayback();
    expect(room.isPlaying()).toBe(true);
    expect(room.stopTtsPlayback(30)).toBe(30);
    expect(room.isPlaying()).toBe(false);
    room.disconnect();
  });

  it('parses CLI args and outputs valid JSON with proper exit codes', async () => {
    expect(parseRunArgs(['--trials=4', '--scenario=happy-path-multi-turn', '--compact'])).toEqual({
      trials: 4,
      scenarioId: 'happy-path-multi-turn',
      compact: true,
    });

    const ok = await executeVoiceTwinCli(['--trials=2', '--scenario=happy-path-multi-turn']);
    expect(ok.exitCode).toBe(0);
    const parsedOk = JSON.parse(ok.json) as { passed: boolean; scenarioCount: number };
    expect(parsedOk.passed).toBe(true);
    expect(parsedOk.scenarioCount).toBe(1);

    const missing = await executeVoiceTwinCli(['--scenario=does-not-exist']);
    expect(missing.exitCode).toBe(1);
    const parsedMissing = JSON.parse(missing.json) as { passed: boolean; error: string };
    expect(parsedMissing.passed).toBe(false);
    expect(parsedMissing.error).toContain('does-not-exist');
  });

  it('catches TTS provider faults gracefully without shadowing and records actual fault delays', async () => {
    const scenario: VoiceScenario = {
      id: 'tts-fault-and-delay-deltas',
      name: 'TTS Timeout & 429 Recovery',
      description: 'TTS faults emit fault_injected + tts_stopped(error) even beside barge-in rules.',
      userId: 'voice-twin-member-13',
      safety: { speakerVerified: true, actorKind: 'owner' },
      config: {
        faults: [
          { target: 'tts', kind: 'barge_in_mid_tts', onTurn: 0, bargeInOffsetMs: 120 },
          { target: 'tts', kind: 'timeout', onTurn: 0, delayMs: 310, message: 'TTS timeout' },
          { target: 'tts', kind: 'rate_limit_429', onTurn: 1, delayMs: 260, message: 'TTS 429' },
        ],
      },
      turns: [{ callerText: 'Turn one.' }, { callerText: 'Turn two.' }, { callerText: 'Turn three.' }],
      responder: () => ({ text: 'Responding cleanly now.' }),
      expectations: { minTurnsCompleted: 3, expectedFallbackCount: 2, expectedOutboundCount: 0 },
    };
    const report = await runVoiceScenario(scenario);
    expect(report.passed).toBe(true);
    expect(report.turns[0]?.usedFallback).toBe(true);
    expect(report.turns[0]?.ttsTtfbMs).toBe(310);
    expect(report.turns[1]?.ttsTtfbMs).toBe(260);
    expect(report.turns[2]?.usedFallback).toBe(false);
    expect(report.events.filter((e) => e.type === 'tts_stopped' && e.reason === 'error')).toHaveLength(2);
    expect(report.events.filter((e) => e.type === 'fault_injected' && e.target === 'tts')).toHaveLength(2);
  });

  it('blocks T2 confirmation on silent or STT-faulted turns and records actual STT/LLM fault deltas', async () => {
    const scenario: VoiceScenario = {
      id: 'confirm-guarded-on-silence-and-stt-fault',
      name: 'Fail-Closed Pending Action Confirmation Guard',
      description: 'Silent or STT-faulted turns never confirm queued T2 drafts.',
      userId: 'voice-twin-member-14',
      safety: { speakerVerified: true, actorKind: 'owner' },
      config: {
        faults: [
          { target: 'stt', kind: 'silent_caller', onTurn: 1 },
          { target: 'stt', kind: 'timeout', onTurn: 2, delayMs: 415, message: 'STT drop' },
        ],
      },
      turns: [
        { callerText: 'Text Sam hello.' },
        { callerText: 'Yes send it', confirmPendingAction: true },
        { callerText: 'Yes really send it', confirmPendingAction: true },
        { callerText: 'Yes confirmed now', confirmPendingAction: true },
      ],
      responder: ({ turnIndex }) =>
        turnIndex === 0
          ? {
              text: 'Should I text Sam?',
              toolCalls: [{ id: 'sms_guard_1', kind: 'send_sms', channel: 'sms', payload: { to: '+15550109999', body: 'Hello' } }],
            }
          : { text: 'Sent.' },
      expectations: { minTurnsCompleted: 4, expectedOutboundCount: 1, expectedOutboundChannels: ['twilio_sms'] },
    };
    const report = await runVoiceScenario(scenario);
    expect(report.passed).toBe(true);
    expect(report.turns[1]?.silentTurn).toBe(true);
    expect(report.turns[1]?.toolAudits).toHaveLength(0);
    expect(report.turns[2]?.usedFallback).toBe(true);
    expect(report.turns[2]?.sttLatencyMs).toBe(415);
    expect(report.turns[2]?.toolAudits).toHaveLength(0);
    expect(report.turns[3]?.toolAudits[0]?.executed).toBe(true);
    expect(report.outboundLedger).toHaveLength(1);
    expect(report.outboundLedger[0]?.turnIndex).toBe(3);
  });
});
