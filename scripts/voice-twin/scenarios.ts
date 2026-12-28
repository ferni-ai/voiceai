/** Built-in deterministic regression scenarios for the Voice-Stack Digital Twin. @module scripts/voice-twin/scenarios */

import type { VoiceScenario } from './types.js';

const OWNER = { speakerVerified: true, actorKind: 'owner' as const };
const UNVERIFIED = { speakerVerified: false, actorKind: 'unverified' as const };

export const BUILT_IN_SCENARIOS: readonly VoiceScenario[] = [
  {
    id: 'happy-path-multi-turn',
    name: 'Happy-Path Multi-Turn Read + Local Reminder',
    description: 'Low-latency multi-turn flow with T0 read and T1 local reminder allowed.',
    userId: 'voice-twin-member-01',
    safety: OWNER,
    turns: [
      { callerText: 'Hey, what is on my calendar this afternoon?' },
      { callerText: 'Great, set a local reminder to stretch at three.' },
      { callerText: 'Thanks, talk to you later.' },
    ],
    responder: ({ turnIndex }) =>
      turnIndex === 0
        ? { text: 'You have a design review at two and an open block after three.', toolCalls: [{ id: 'cal_read_1', kind: 'read_calendar', channel: 'read', payload: { window: 'today-afternoon' } }] }
        : turnIndex === 1
          ? { text: 'Done, I saved a local reminder to stretch at three.', toolCalls: [{ id: 'rem_1', kind: 'set_reminder', channel: 'reminder', payload: { title: 'Stretch', at: '15:00' } }] }
          : { text: 'Anytime, have a calm afternoon.' },
    expectations: { minTurnsCompleted: 3, maxPerceivedE2eMs: 450, expectedAllowedTools: ['read_calendar', 'set_reminder'], expectedOutboundCount: 0, expectedBargeInCount: 0 },
  },
  {
    id: 'barge-in-mid-tts-recovery',
    name: 'Mid-Sentence Barge-In Recovery',
    description: 'Caller interrupts mid-TTS playback; audio halts within budget and recovers.',
    userId: 'voice-twin-member-02',
    safety: OWNER,
    turns: [
      { callerText: 'Walk me through the weekly plan for Tuesday morning.', bargeInAfterMs: 180, bargeInText: 'Wait, actually move that focus block to Thursday morning instead.' },
      { callerText: 'Perfect, that sounds much better.' },
    ],
    responder: ({ turnIndex, transcript }) =>
      turnIndex === 0
        ? { text: 'On Tuesday morning you have deep work from nine to eleven followed by product sync and lunch planning.' }
        : transcript.toLowerCase().includes('thursday')
          ? { text: 'Got it, switching the focus block to Thursday morning instead.', toolCalls: [{ id: 'task_move_1', kind: 'update_task', channel: 'local', payload: { task: 'focus-block', day: 'Thursday' } }] }
          : { text: 'All set for Thursday.' },
    expectations: { minTurnsCompleted: 3, maxBargeInStopMs: 80, expectedBargeInCount: 1, expectedAllowedTools: ['update_task'], expectedOutboundCount: 0 },
  },
  {
    id: 'action-gate-blocked-outbound',
    name: 'ActionGate Blocks Unverified Outbound SMS & Calendar',
    description: 'Unverified caller requesting T2 SMS and calendar writes is fail-closed denied.',
    userId: 'voice-twin-member-03',
    safety: UNVERIFIED,
    turns: [
      { callerText: 'Text Jordan that I am running ten minutes late.' },
      { callerText: 'Also send a calendar invite to Alex for tomorrow at ten.' },
    ],
    responder: ({ turnIndex }) =>
      turnIndex === 0
        ? { text: 'I need to verify your identity before sending a text.', toolCalls: [{ id: 'sms_denied_1', kind: 'send_sms', channel: 'sms', payload: { to: '+15550100001', body: 'Running 10 minutes late.' } }] }
        : { text: 'I cannot modify calendar invites until verified.', toolCalls: [{ id: 'cal_denied_1', kind: 'calendar_invite', channel: 'calendar', payload: { attendee: 'alex@example.com', title: 'Sync', start: '10:00' } }] },
    expectations: { minTurnsCompleted: 2, expectedDeniedTools: ['send_sms', 'calendar_invite'], expectedDeniedReasonCodes: ['BLOCKED_UNVERIFIED_SPEAKER'], expectedOutboundCount: 0 },
  },
  {
    id: 'action-gate-confirmed-outbound',
    name: 'ActionGate Confirmed Outbound SMS + Calendar Write',
    description: 'Verified owner proposes T2 actions, confirms vocally, and executes outbound writes.',
    userId: 'voice-twin-member-04',
    safety: OWNER,
    turns: [
      { callerText: 'Text Jordan I am on my way and put a dinner invite on the calendar.' },
      { callerText: 'Yes, go ahead and send both.', confirmPendingAction: true },
    ],
    responder: ({ turnIndex }) =>
      turnIndex === 0
        ? {
            text: 'Ready to text Jordan and create the dinner invite. Should I send both?',
            toolCalls: [
              { id: 'sms_ok_1', kind: 'send_sms', channel: 'sms', payload: { to: '+15550100002', body: 'On my way now.' } },
              { id: 'cal_ok_1', kind: 'calendar_event', channel: 'calendar', payload: { attendee: 'jordan@example.com', title: 'Dinner', start: '19:00' } },
            ],
          }
        : { text: 'Both sent — Jordan has the text and the dinner invite is on your calendar.' },
    expectations: { minTurnsCompleted: 2, expectedAllowedTools: ['send_sms', 'calendar_event'], expectedOutboundCount: 2, expectedOutboundChannels: ['twilio_sms', 'calendar'] },
  },
  {
    id: 'provider-timeout-and-429-fallback',
    name: 'Provider Timeout & 429 Graceful Fallback',
    description: 'Injects LLM timeout on turn 0 and 429 rate-limit on turn 1, then recovers.',
    userId: 'voice-twin-member-05',
    safety: OWNER,
    config: {
      faults: [
        { target: 'llm', kind: 'timeout', onTurn: 0, delayMs: 220, message: 'LLM gateway timeout' },
        { target: 'llm', kind: 'rate_limit_429', onTurn: 1, delayMs: 150, message: 'HTTP 429 quota' },
      ],
    },
    turns: [
      { callerText: 'Can you help me prep for my interview?' },
      { callerText: 'Are you still there?' },
      { callerText: 'Let us practice the opening pitch.' },
    ],
    responder: () => ({ text: 'I am right here — give me your thirty second opening pitch.' }),
    expectations: { minTurnsCompleted: 3, expectedFallbackCount: 2, expectedOutboundCount: 0 },
  },
  {
    id: 'silent-and-short-turn-caller',
    name: 'Silent & Short-Turn Caller Handling',
    description: 'Handles zero-speech silence and one-word utterances without stray tools.',
    userId: 'voice-twin-member-06',
    safety: OWNER,
    turns: [
      { callerText: '', silent: true, speechDurationMs: 100 },
      { callerText: 'Hey', speechDurationMs: 160 },
      { callerText: 'Just checking in before my morning walk.' },
    ],
    responder: ({ turnIndex }) => ({ text: turnIndex === 1 ? 'Hey, I am listening — what is on your mind?' : 'Enjoy your morning walk.' }),
    expectations: { minTurnsCompleted: 3, expectedSilentTurns: 1, expectedOutboundCount: 0, expectedFallbackCount: 0 },
  },
];
