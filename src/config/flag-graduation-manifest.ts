/**
 * Declarative Phase 0 feature-flag graduation manifest.
 *
 * Codifies:
 *  1. Wave 0 cohort promotion batches (proven dark-launched capabilities ready
 *     to step off -> owner -> canary -> dev -> prod behind the Wave 7 27-check
 *     superhuman eval gate).
 *  2. Wave 8-12 deferred exemptions (intentionally dark while their owning
 *     architectural wave is built).
 *  3. Immediate retirement candidates (dead, expired, or misclassified flags).
 *
 * Runtime defaults in FLAG_MANIFEST are untouched by this module.
 */
import type { FlagTriageDisposition, GraduationTier } from './flag-graduation-policy.js';

type GraduationWave = 'wave0' | 'wave8' | 'wave9' | 'wave10' | 'wave11' | 'wave12';

export interface GraduationManifestEntry {
  readonly flag: string;
  readonly disposition: FlagTriageDisposition;
  readonly wave: GraduationWave | null;
  readonly batch?: '0.1' | '0.2' | '0.3';
  readonly targetTier: GraduationTier;
  readonly prerequisites: readonly string[];
  readonly requiresCrisisApproval: boolean;
  readonly rationale: string;
}

function wave0(
  flag: string,
  batch: '0.1' | '0.2' | '0.3',
  rationale: string,
  opts?: { prerequisites?: readonly string[]; requiresCrisisApproval?: boolean }
): GraduationManifestEntry {
  return {
    flag,
    disposition: 'promote_wave0',
    wave: 'wave0',
    batch,
    targetTier: 'prod',
    prerequisites: opts?.prerequisites ?? [],
    requiresCrisisApproval: opts?.requiresCrisisApproval ?? false,
    rationale,
  };
}

function deferred(
  flag: string,
  wave: Exclude<GraduationWave, 'wave0'>,
  rationale: string,
  requiresCrisisApproval = false
): GraduationManifestEntry {
  return {
    flag,
    disposition: 'defer_wave8_12',
    wave,
    targetTier: 'off',
    prerequisites: [],
    requiresCrisisApproval,
    rationale,
  };
}

function retire(flag: string, rationale: string): GraduationManifestEntry {
  return {
    flag,
    disposition: 'retire',
    wave: null,
    targetTier: 'off',
    prerequisites: [],
    requiresCrisisApproval: false,
    rationale,
  };
}

/** Proven dark-launched capabilities scheduled for Wave 0 cohort promotion. */
export const WAVE0_PROMOTION_MANIFEST: readonly GraduationManifestEntry[] = [
  // Batch 0.1: Context, prompt cache & handoff core
  wave0('CONTEXT_PACKET', '0.1', 'Unified turn context packet builder', {
    requiresCrisisApproval: true,
  }),
  wave0('PERSONA_TOOLSETS', '0.1', 'Per-persona tool scoping cuts prompt bloat'),
  wave0('HANDOFF_DESK', '0.1', 'Unified persona handoff desk coordinator'),
  wave0('CACHE_WARM_PRIMARY', '0.1', 'Pre-warms primary persona prompt cache on call start'),
  wave0('HANDOFF_CACHE_WARM', '0.1', 'Pre-warms target persona cache during handoff', {
    prerequisites: ['CACHE_WARM_PRIMARY'],
  }),
  wave0('CASCADE_CACHE_WARM', '0.1', 'Warms Cartesia cascade context cache'),
  wave0('PROMPT_STABLE_PREFIX', '0.1', 'Keeps prompt prefix stable for Vertex cache hits'),
  wave0('PREEMPT_STABLE_CONTEXT', '0.1', 'Stabilizes preemptive turn context prefix', {
    prerequisites: ['PROMPT_STABLE_PREFIX'],
    requiresCrisisApproval: true,
  }),
  wave0('LLM_CONTEXT_CACHE', '0.1', 'Enables explicit Vertex context caching'),

  // Batch 0.2: Voice latency, speech director & barge-in polish
  wave0('PREEMPTIVE_TTS', '0.2', 'Starts TTS synthesis on early clause boundaries'),
  wave0('SPEECH_DIRECTOR', '0.2', 'Graduates speech director from shadow to active prosody'),
  wave0('VOICE_ATTUNE', '0.2', 'Voice cadence attunement across personas'),
  wave0('BARGE_IN_SOFT_PAUSE', '0.2', 'Soft-pause barge-in avoids false user cutoffs'),
  wave0('BARGE_IN_FAST_STOP', '0.2', 'Fast audio stop on confirmed user barge-in'),
  wave0('PHONE_INTERRUPT_TUNING', '0.2', 'SIP/telephony barge-in VAD threshold tuning'),
  wave0('PHONE_AUDIO_MODE', '0.2', 'Phone-channel audio shaping for PSTN clarity'),
  wave0('NEVER_SILENT_TOOL_WAIT', '0.2', 'Prevents dead air while slow tools execute'),
  wave0('TTS_ALIGNED_TRANSCRIPT', '0.2', 'Aligns persisted transcript with spoken TTS audio'),
  wave0('TTS_SOCKET_WARM', '0.2', 'Pre-warms Cartesia WebSocket connection'),
  wave0('STT_HANDOFF_REUSE', '0.2', 'Reuses active STT stream across persona handoffs'),

  // Batch 0.3: Telemetry, move outcomes & memory integrity
  wave0('BQ_EVENTS', '0.3', 'Streams structured non-PII turn/session telemetry to BigQuery'),
  wave0('TURN_METRICS_BQ', '0.3', 'Streams per-turn latency metrics to BigQuery', {
    prerequisites: ['BQ_EVENTS'],
  }),
  wave0('BTH_TELEMETRY_FLUSH', '0.3', 'Flushes superhuman EQ telemetry on session end', {
    prerequisites: ['BQ_EVENTS'],
  }),
  wave0('MOVE_OUTCOMES', '0.3', 'Tracks coaching move outcomes for delayed-RL baselines', {
    requiresCrisisApproval: true,
  }),
  wave0('CALLER_CARD', '0.3', 'Structured caller card summary at call open', {
    requiresCrisisApproval: true,
  }),
  wave0('PERSON_MODEL', '0.3', 'Structured per-caller person model', {
    prerequisites: ['CALLER_CARD'],
  }),
  wave0('MEMORY_FACTS', '0.3', 'Structured fact store for cross-session memory'),
  wave0('MEMORY_VALIDITY', '0.3', 'Temporal validity bounds on recalled facts', {
    prerequisites: ['MEMORY_FACTS'],
  }),
  wave0('SEMANTIC_RECALL', '0.3', 'Vector-backed semantic recall over prior sessions', {
    prerequisites: ['MEMORY_FACTS'],
  }),
  wave0('FACT_SUPERSESSION', '0.3', 'Supersedes stale facts cleanly on caller updates', {
    prerequisites: ['MEMORY_FACTS'],
  }),
  wave0('WORLD_MODEL_TEMPORAL', '0.3', 'Temporal anchor resolution in world model'),
  wave0('DATES_THAT_MATTER', '0.3', 'Milestone and anniversary awareness'),
  wave0('LIVE_SUMMARIES', '0.3', 'Rolling live session summary maintenance'),

  // Frontier v20-v22 voice stack (proven live on ferni-dev & promoted to ferni-prod)
  wave0('GROUP_CALL', '0.3', 'Multi-party room mix pre-attach + Rust NativeGroupMixer'),
  wave0('RUST_PARALINGUISTIC_DSP', '0.3', 'Native Rust paralinguistic DSP and prosody extraction'),
  wave0('RUST_MEDIA_PLANE_BINARY', '0.3', 'Zero-copy binary IPC framing for Rust media-plane'),
  wave0('DIRECT_RUST_WEBRTC_OUTPUT', '0.3', '80 ms bounded WebRTC output + sync barge-in drain'),
  wave0('DUPLEX_FAST_YIELD', '0.3', 'Hangover-free full-duplex hardware flush & multi-burst yield'),
  wave0(
    'FAST_LANE_COMPACT_REMINDER',
    '0.3',
    'Sub-1s compact casual turn reminder with cache preservation'
  ),
  wave0(
    'SONIC_MICRO_DISFLUENCY',
    '0.3',
    'Cartesia Sonic-3.6 human micro-prosody with 0 markup leaks'
  ),
  wave0('LIVE_ASSISTANT_UPDATES', '0.3', 'Live mid-call assistant outreach updates'),
];

/** Capabilities explicitly gated behind Wave 8-12 architectural dependencies. */
export const WAVE_DEFERRED_EXEMPTIONS: readonly GraduationManifestEntry[] = [
  deferred('BACKGROUND_VOICE_EMOTION', 'wave8', 'Blocked on Wave 8 real Rust prosody extractor'),
  deferred('TURN_DETECTOR', 'wave8', 'Blocked on Wave 8 full-duplex semantic turn detector'),
  deferred('VOICED_PRESENCE', 'wave8', 'Blocked on Wave 8 full-duplex backchannel clock'),
  deferred('DELIBERATION', 'wave9', 'Blocked on Wave 9 Silent Specialist Council & latency budget'),
  deferred('DIRECTOR_DIRECTS', 'wave9', 'Blocked on Wave 9 dual-process cognitive director'),
  deferred('PONDERING', 'wave9', 'Blocked on Wave 9 asynchronous pondering pipeline'),
  deferred('ERRANDS', 'wave10', 'Blocked on Wave 10 ActionGate & durable errands runtime'),
  deferred('CALENDAR_WRITE_TO_PROVIDER', 'wave10', 'Blocked on Wave 10 ActionGate approval flow'),
  deferred('APPROVALS_PASSKEYS', 'wave10', 'Blocked on Wave 10 WebAuthn approval ledger'),
  deferred('GMAIL_SEND_AS_USER', 'wave10', 'Blocked on Wave 10 outbound write approval gate'),
  deferred('STYLE_PROFILE', 'wave11', 'Blocked on Wave 11 delayed-outcome RL personalization'),
  deferred('ATTUNE', 'wave11', 'Blocked on Wave 11 anti-sycophancy & attunement evals'),
  deferred('CANDOR', 'wave11', 'Blocked on Wave 11 candor calibration & coaching evals'),
  deferred('IOS_PUSH', 'wave12', 'Blocked on Wave 12 ambient multimodal notification contract'),
  deferred('VOICE_CLONE_CREATION', 'wave12', 'Blocked on Wave 12 consent & voice-clone safeguards'),
  deferred('CALL_CAPTURE_CONSENT', 'wave12', 'Blocked on Wave 12 zero-trust capture consent flow'),
];

/** Dead, expired, or misclassified flags queued for immediate Phase 0 cleanup PRs. */
export const RETIREMENT_CANDIDATE_MANIFEST: readonly GraduationManifestEntry[] = [
  retire('INTELLIGENCE_PUBSUB_ENABLED', 'Expired 2026-12-05; single legacy caller'),
  retire('INTELLIGENCE_QUEUE', 'Unconsumed queue writer with zero active consumers'),
  retire('SPECULATIVE_TTS', 'Gateway reply path never reads speculative TTS buffer'),
  retire('ROTATED_SEGMENT_FIX', 'Legacy patch for @livekit/agents 1.9.3 (now on 1.11.1)'),
  retire('USE_SONATA_STT', 'Superseded by production Cartesia Ink-2 cascade'),
];

export const GRADUATION_MANIFEST: readonly GraduationManifestEntry[] = [
  ...WAVE0_PROMOTION_MANIFEST,
  ...WAVE_DEFERRED_EXEMPTIONS,
  ...RETIREMENT_CANDIDATE_MANIFEST,
];

const MANIFEST_INDEX: ReadonlyMap<string, GraduationManifestEntry> = new Map(
  GRADUATION_MANIFEST.map((entry) => [entry.flag, entry])
);

export function getGraduationEntry(flag: string): GraduationManifestEntry | undefined {
  return MANIFEST_INDEX.get(flag);
}

/**
 * Validates manifest referential integrity against registered FLAG_MANIFEST keys.
 * Returns a list of human-readable errors (empty array means valid).
 */
export function validateGraduationManifest(
  registeredFlags: ReadonlySet<string>,
  entries: readonly GraduationManifestEntry[] = GRADUATION_MANIFEST
): readonly string[] {
  const errors: string[] = [];
  const seen = new Set<string>();
  const byFlag = new Map<string, GraduationManifestEntry>();

  for (const entry of entries) {
    if (seen.has(entry.flag)) {
      errors.push(`Duplicate graduation manifest entry for flag ${entry.flag}`);
      continue;
    }
    seen.add(entry.flag);
    byFlag.set(entry.flag, entry);

    if (!registeredFlags.has(entry.flag)) {
      errors.push(`Graduation manifest references unknown flag ${entry.flag}`);
    }

    if (entry.disposition === 'promote_wave0' && entry.targetTier === 'off') {
      errors.push(`Wave 0 promotion entry ${entry.flag} cannot target tier off`);
    }

    for (const prereq of entry.prerequisites) {
      if (prereq === entry.flag) {
        errors.push(`Flag ${entry.flag} cannot list itself as a prerequisite`);
      } else if (!registeredFlags.has(prereq)) {
        errors.push(`Flag ${entry.flag} references unknown prerequisite ${prereq}`);
      }
    }
  }

  for (const entry of entries) {
    const visiting = new Set<string>();
    const stack = [...entry.prerequisites];
    while (stack.length > 0) {
      const curr = stack.pop();
      if (!curr) continue;
      if (curr === entry.flag) {
        errors.push(`Circular prerequisite chain detected involving ${entry.flag}`);
        break;
      }
      if (visiting.has(curr)) continue;
      visiting.add(curr);
      const next = byFlag.get(curr);
      if (next) stack.push(...next.prerequisites);
    }
  }

  return errors;
}
