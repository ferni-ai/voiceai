#!/usr/bin/env tsx
/**
 * Validated Flag Graduation & Rave-Worthy Rollout Plan Generator.
 *
 * Verifies every flag in the staged rollout (Wave 0 core -> Human Audio Plane ->
 * Assistant Core & Done Reports -> Superintelligent Coaching & Delight) actually
 * exists in the repo's flag manifests, and prints exact AGENTS.md-compliant
 * `lk agent update-secrets` commands (one `--secrets "KEY=on"` per flag, explicit
 * `--project` and `--config`).
 *
 * Usage: pnpm tsx scripts/flags/rave-rollout-plan.ts [--project ferni-dev --config livekit.toml]
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export interface RolloutStage {
  readonly id: string;
  readonly title: string;
  readonly flags: readonly string[];
}

export const RAVE_ROLLOUT_STAGES: readonly RolloutStage[] = [
  {
    id: 'stage-1-wave0-core',
    title: 'Wave 0 Core: Prompt Cache, Latency, Speech Director & Barge-In',
    flags: [
      'PROMPT_STABLE_PREFIX',
      'CACHE_WARM_PRIMARY',
      'LLM_CONTEXT_CACHE',
      'PREEMPTIVE_TTS',
      'SPEECH_DIRECTOR',
      'VOICE_ATTUNE',
      'BARGE_IN_SOFT_PAUSE',
      'BARGE_IN_FAST_STOP',
      'NEVER_SILENT_TOOL_WAIT',
      'TTS_ALIGNED_TRANSCRIPT',
      'CALLER_CARD',
    ],
  },
  {
    id: 'stage-2-human-audio-plane',
    title: 'Low-Level Rust Human Audio Plane & Expressive Prosody',
    flags: [
      'RUST_SUBBAND_AEC',
      'DUPLEX_AUDIO_MIXER',
      'RUST_ACOUSTIC_EOT',
      'VOCAL_ENTRAINMENT',
      'RUST_VAP_PROJECTION',
      'AUDIO_DIRECT_TURN',
      'EXPRESSIVE_TTS_PROSODY',
      'LONGITUDINAL_ACOUSTIC_MEMORY',
      'AIRPODS_HEAD_MOTION',
    ],
  },
  {
    id: 'stage-3-assistant-core',
    title: 'Perfect Assistant Loop: Real Writes, Done Reports, On-It & Proactive Budget',
    flags: [
      'PROACTIVE_BUDGET',
      'CALENDAR_WRITE_TO_PROVIDER',
      'DONE_REPORTS',
      'FERNI_ON_IT',
      'DURABLE_WORKFLOW_ENGINE',
      'COACH_FOLLOW_THROUGH',
      'PERSONA_TOOLSETS',
    ],
  },
  {
    id: 'stage-4-superintelligent-delight',
    title: 'Superintelligent Coaching, Shared Lore & Signature Delight',
    flags: [
      'SUBCONSCIOUS_STRATEGIST',
      'OUTCOME_ADAPTIVE_COACH',
      'MAGIC_FIRST_CALL',
      'KEEPSAKE_ARTIFACTS',
      'INSIDE_JOKES',
      'BIDS_TURN_TOWARD',
      'VOICED_QUIRKS',
      'COACH_WINS',
      'FRIEND_CELEBRATIONS',
    ],
  },
  {
    id: 'stage-5-memory-recall-precision',
    // Note: CRISIS_CLASSIFIER_EVERYDAY_RULES, CRISIS_CLASSIFIER_HEAVY_FEELINGS, and
    // CRISIS_CLASSIFIER_SECOND_READ are intentionally excluded after live Vertex model.ts
    // and ferni-dev voice testing showed recall regressions or false 988 overrides.
    title: 'Bi-Temporal Memory Recall Precision (Crisis Classifier Flags Held Off)',
    flags: ['SEMANTIC_RECALL', 'MEMORY_VALIDITY', 'TURN_MEMORY_RERANK'],
  },
];

export function collectKnownFlags(repoRoot: string): Set<string> {
  const known = new Set<string>();
  const manifests = [
    'src/config/flag-manifest.ts',
    'src/config/flag-manifest-entries.ts',
    'src/config/flag-manifest-blocks.ts',
  ];
  for (const rel of manifests) {
    const full = join(repoRoot, rel);
    if (!existsSync(full)) continue;
    const text = readFileSync(full, 'utf8');
    for (const m of text.matchAll(/^\s*([A-Z][A-Z0-9_]+):\s*\{/gm)) {
      known.add(m[1]);
    }
  }
  for (const stage of RAVE_ROLLOUT_STAGES) {
    for (const flag of stage.flags) {
      if (existsSync(join(repoRoot, 'src/config/flags', `${flag}.ts`))) {
        known.add(flag);
      }
    }
  }
  return known;
}

export function validateRolloutPlan(repoRoot: string): { ok: boolean; missing: string[] } {
  const known = collectKnownFlags(repoRoot);
  const missing: string[] = [];
  for (const stage of RAVE_ROLLOUT_STAGES) {
    for (const flag of stage.flags) {
      if (!known.has(flag)) missing.push(flag);
    }
  }
  return { ok: missing.length === 0, missing };
}

export function formatStageCommand(
  stage: RolloutStage,
  project = 'ferni-dev',
  config = 'livekit.toml'
): string {
  const secrets = stage.flags.map((f) => `--secrets "${f}=on"`).join(' \\\n  ');
  return `# ${stage.title}\nlk agent update-secrets --project ${project} --config ${config} \\\n  ${secrets}`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = process.cwd();
  const check = validateRolloutPlan(root);
  if (!check.ok) {
    console.error('Unknown flags in rollout plan:', check.missing.join(', '));
    process.exit(1);
  }
  const projectIdx = process.argv.indexOf('--project');
  const configIdx = process.argv.indexOf('--config');
  const project = projectIdx >= 0 ? process.argv[projectIdx + 1] : 'ferni-dev';
  const config = configIdx >= 0 ? process.argv[configIdx + 1] : 'livekit.toml';
  console.log(
    `Validated ${RAVE_ROLLOUT_STAGES.reduce((n, s) => n + s.flags.length, 0)} flags across ${RAVE_ROLLOUT_STAGES.length} stages.\n`
  );
  for (const stage of RAVE_ROLLOUT_STAGES) {
    console.log(formatStageCommand(stage, project, config));
    console.log('');
  }
}
