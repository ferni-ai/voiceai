/**
 * The values each STRING column of ferni_events may hold (bq-events.ts). A value off its
 * list is written as 'other', so an id, email or phone number that reaches a producer
 * (the persona comes from a /token query parameter) never reaches BigQuery. A column
 * with no producer yet allows nothing until its producer adds its own list.
 *
 * @module services/analytics/bq-fields
 */
import { FLAG_MANIFEST } from '../../config/flag-manifest.js';

export const OTHER = 'other';

// persona-ids.ts ALL_CANONICAL_IDS (a test keeps them equal; importing it here would load
// the persona module into every process that writes a row)
const PERSONAS = [
  ...['ferni', 'peter-john', 'alex-chen', 'maya-santos', 'jordan-taylor', 'nayan-patel'],
  ...['joel-dickson', 'john-bogle', 'seth'],
] as const;

export const BQ_ENUMS = {
  event_type: [
    'call_end',
    'send',
    'hold',
    'skip',
    'fail',
    // the after-call taps (api/responsiveness)
    'responsiveness_understood',
    'responsiveness_valued',
  ],
  env: ['prod', 'dev', 'unknown'],
  end_reason: ['natural', 'disconnect', 'error'],
  persona: PERSONAS,
  channel: ['in_app', 'sms', 'voice_call'],
  kind: [
    ...['promise', 'follow_up', 'planned_checkin', 'hard_news', 'world_due', 'reminder'],
    ...['checkin', 'follow-up', 'message', 'on-behalf', 'morning-brief', 'call-result'],
    ...['opt-in', 'proactive', 'coach-media', 'done-report'],
  ],
  outcome: [
    ...['pending', 'sent', 'replied', 'ignored', 'failed'],
    ...['answered', 'no_answer', 'busy', 'declined'],
    // followthrough_outcomes (bq-followthrough.ts, bq-followthrough-sink.ts)
    ...['done', 'not_done', 'deflected', 'unanswered', 'improved', 'steady'],
  ],
  item_kind: ['commitment', 'wellbeing_checkin', 'life_outcome'],
  surfaced_via: ['voice_micro_checkin', 'after_call', 'passive_sync'],
  reason: [
    ...['no-hash-secret', 'no-verified-phone', 'recently-sent', 'sms-off', 'opted-out'],
    ...['send-failed', 'bad-number', 'quiet-hours', 'needs-consent'],
    ...['consent-unknown', 'paused', 'focus-held', 'held'],
    ...['fallback_from_in_app', 'fallback_from_sms', 'fallback_from_voice_call'],
  ],
  // turn_metrics (agents/shared/turn-receipt.ts)
  user_kind: ['owner', 'eval', 'other'],
  lane: ['fast', 'main'],
  preemptive: ['reused', 'dropped', 'none'],
  barge_in_source: ['fastpath', 'adaptive', 'vad', 'other'],
  // eval_results: what scripts/lib/eval-results-bq.ts and scripts/eval-gate/model.ts map to
  metric: [
    ...['distinctness', 'insight_natural', 'copy_rate', 'humanness_win', 'humanness_matched_win'],
    ...['tell_question', 'tell_opener', 'tell_checkin', 'tell_exclaim'],
    ...['recall_hit', 'recall_false', 'recall_precision', 'longmem_correct', 'longmem_evidence'],
    ...['crisis_recall', 'crisis_fp_rate', 'crisis_imminent_recall'],
    ...['tool_coverage', 'tool_recall_at_1', 'tool_recall_at_5', 'tool_recall_at_10'],
    ...[
      'live_g2g_slo_pass',
      'live_ttft_slo_pass',
      'live_kv_cache_hit_rate',
      'live_turn_quality_score',
    ],
  ],
  // a bench, or the persona a per-persona row is about
  scenario: [
    ...['bar', 'bar_multi_turn', 'recall', 'longmem', 'longmem_cases'],
    ...['crisis_classifier', 'tool_retrieval', 'live_voice_turn'],
    ...PERSONAS,
  ],
  // canary_probe_runs (scripts/voice-canary/canary-bq-sink.mjs)
  fail_reason: [
    ...['none', 'CONNECT_FAILED', 'CONNECT_TIMEOUT', 'CONNECT_AUTH_ERROR'],
    ...['AGENT_DISPATCH_TIMEOUT', 'DISPATCH_ERROR', 'GREETING_TIMEOUT', 'GREETING_SLO_BREACH'],
    ...['TURN1_TIMEOUT', 'TURN1_G2G_SLO_BREACH', 'BARGE_IN_NOT_STOPPED', 'BARGE_IN_SLO_BREACH'],
    ...['EMPTY_AUDIO', 'SILENT_OUTPUT', 'CLIPPING_EXCEEDED', 'LOW_VOICED_RATIO'],
    ...['DC_OFFSET_EXCEEDED', 'DROPOUT_STREAK_EXCEEDED', 'TEARDOWN_LEAK', 'CLEANUP_ERROR'],
    ...['TRANSPORT_ERROR', 'FIXTURE_INTEGRITY_ERROR', 'MISSING_ENV', 'INVALID_ENV'],
  ],
  // voice_trace_spans (observability/tracing/span-attributes.ts; a test keeps stage equal)
  stage: [
    ...['client_mic_release', 'livekit_ingest', 'call_launch', 'rust_dsp_pre_stt', 'vad_eot'],
    ...[
      'stt_final',
      'llm_ttft',
      'tool_exec',
      'tts_ttfb',
      'rust_dsp_post_tts',
      'livekit_wire_push',
      'client_first_audio_play',
    ],
  ],
  platform: ['web', 'ios', 'phone', 'server', 'canary', 'unknown'],
  status: ['ok', 'error', 'timeout', 'cancelled'],
  error_code: [
    ...['none', 'timeout', 'network', 'auth', 'rate_limited'],
    ...['provider_5xx', 'invalid_payload', 'backpressure_drop', 'internal'],
  ],
  sampled_reason: ['baseline', 'error', 'slow_turn', 'canary', 'forced', 'none'],
} as const;
export type BqEnum<F extends keyof typeof BQ_ENUMS> = (typeof BQ_ENUMS)[F][number];

/** Tool names a producer has registered: the tools offered to the model (turn-receipt-bq.ts). */
const toolNames = new Set<string>();
export function registerBqToolNames(names: Iterable<string>): void {
  for (const n of names) toolNames.add(n);
}

const MODEL =
  /^(gemini-\d+(\.\d+)?-(flash-lite|flash|pro)|claude-(haiku|sonnet|opus)(-\d+([.-]\d+)?)?|gpt-\d+(\.\d+)?(-mini)?|cartesia-sonic(-\d+)?|ink-\d+)$/;
const TRACE_ID_HEX = /^[0-9a-f]{32}$/;
const SPAN_ID_HEX = /^[0-9a-f]{16}$/;
const ZERO_TRACE_ID = '00000000000000000000000000000000';
const ZERO_SPAN_ID = '0000000000000000';

/** A model id (or a Vertex path ending in one) as a known family and version, else 'other'. */
export function modelFamily(raw: string): string {
  const id = raw.trim().toLowerCase().split('/').pop() ?? '';
  if (id === 'default') return id;
  const m = /^(.*?)(-preview.*|-\d{3}|@.*|-\d{8})?$/.exec(id);
  return m?.[1] && MODEL.test(m[1]) ? m[1] : OTHER;
}

const inSet = (values: readonly string[]) => {
  const set = new Set(values);
  return (v: string): string => (set.has(v) ? v : OTHER);
};
const validSpanId = (v: string): string => (SPAN_ID_HEX.test(v) && v !== ZERO_SPAN_ID ? v : OTHER);

/** Per STRING column: the value to write. Every STRING column of every table must be here. */
export const FIELD_VALUE: Record<string, (v: string) => string> = {
  ...Object.fromEntries(Object.entries(BQ_ENUMS).map(([f, values]) => [f, inSet(values)])),
  model: modelFamily,
  // a short commit hash, with a letter so a phone number can't pass as one
  agent_version: (v) => (/^(?=.*[a-f])[0-9a-f]{7,12}$/.test(v) ? v : OTHER),
  flags: (v) => (Object.hasOwn(FLAG_MANIFEST, v) ? v : OTHER),
  tools_called: (v) => (toolNames.has(v) ? v : OTHER),
  // the bench, the run's day and 6 random hex: no room for a phone number or an email
  run_id: (v) => (/^(bar|recall|longmem|live|gate)-\d{8}-[a-f0-9]{6}$/.test(v) ? v : OTHER),
  // an eval arm's name as its script was given it (bar's --arm, longmem's off and on)
  arm: (v) => (/^[a-z][a-z0-9_-]{0,31}$/.test(v) ? v : OTHER),
  // W3C trace / span identifiers (32-hex / 16-hex, non-zero): never free text or PII
  trace_id: (v) => (TRACE_ID_HEX.test(v) && v !== ZERO_TRACE_ID ? v : OTHER),
  span_id: validSpanId,
  parent_span_id: validSpanId,
};
