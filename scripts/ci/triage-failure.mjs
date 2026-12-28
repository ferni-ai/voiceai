#!/usr/bin/env node
/**
 * Intelligent CI/CD Failure Triage & Flake Classifier.
 *
 * Reads CI, deploy, or live voice canary failure logs and deterministically separates:
 *   - `infra_flake` (retryable: LiveKit CLI scanner truncation, Vertex 503/deadline, DNS/network)
 *   - `voice_regression` (blocking: active LOOP_STALL, Vertex cache bust, false starts, markup leak)
 *   - `code_regression` (blocking: TS/ESLint/Vitest/Rust compile, architecture/dead-code/ratchet)
 *
 * Usage:
 *   node scripts/ci/triage-failure.mjs --log <failure.log> [--markdown]
 */

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const TRIAGE_RULES = [
  {
    category: 'infra_flake',
    retryable: true,
    code: 'livekit_cli_scanner_limit',
    pattern: /bufio\.Scanner:\s*token too long/i,
    rootCause: 'LiveKit CLI log stream truncated on a long Docker build line.',
    action: 'Verify deployment via `lk agent status` and ensure Dockerfile outputs stay bounded.',
  },
  {
    category: 'infra_flake',
    retryable: true,
    code: 'transient_network_or_vertex_503',
    pattern:
      /(?:503 Service Unavailable|DEADLINE_EXCEEDED|EAI_AGAIN|ETIMEDOUT|ECONNRESET|lookup .* no such host|registry.*timeout)/i,
    rootCause: 'Transient upstream network, registry, or Vertex/LiveKit API outage.',
    action: 'Safe for bounded automatic retry (max 2 attempts with exponential backoff).',
  },
  {
    category: 'voice_regression',
    retryable: false,
    code: 'active_event_loop_stall',
    pattern: /Detected \d+ active LOOP_STALL|"msg":"LOOP_STALL"[^}\n]*"agentState":"(?:thinking|speaking)"/i,
    rootCause: 'Main Node.js event loop blocked during active turn thinking or speaking.',
    action: 'Move synchronous compute/ONNX inference onto libuv worker pool (`evaluateAsync`).',
  },
  {
    category: 'voice_regression',
    retryable: false,
    code: 'vertex_explicit_cache_bust',
    pattern: /Vertex explicit cache busted|"outcome":"miss_creating"[^}\n]*"turn":[2-9]/i,
    rootCause: 'Prompt prefix or offered tool set mutated mid-call, busting Vertex explicit cache.',
    action: 'Keep dynamic cues in the turn tail and enforce stable core tool declarations (`TOOL_CORE_STATIC=on`).',
  },
  {
    category: 'voice_regression',
    retryable: false,
    code: 'caption_or_false_start_regression',
    pattern: /(?:falseStartCaptions=[1-9]|markupInCaptions=[1-9])/i,
    rootCause: 'Premature turn commit (false start) or unstripped SSML markup leaked into captions.',
    action: 'Inspect `smart-turn-vad-eot.ts` setup-clause guards and `caption-filter.ts` stripping.',
  },
  {
    category: 'code_regression',
    retryable: false,
    code: 'quality_or_ratchet_violation',
    pattern: /(?:architecture violations added|dead code added|over the 300-line cap|Quality ratchet.*regression)/i,
    rootCause: 'Codebase architecture, dead-code, or file-size ratchet gate rejected the diff.',
    action: 'Split oversized new files (< 300 lines), import via module barrel index, and remove dead exports.',
  },
  {
    category: 'code_regression',
    retryable: false,
    code: 'compile_lint_or_test_failure',
    pattern: /(?:error TS\d+|ESLint found too many warnings|FAIL\s+src\/|error\[E\d{4}\])/i,
    rootCause: 'Deterministic TypeScript, ESLint, Rust, or unit test failure.',
    action: 'Fix the failing test/type/lint diagnostic directly — do not retry.',
  },
];

/** Classify a raw CI/CD failure log into a deterministic triage verdict. */
export function triageFailureLog(rawLog) {
  const text = String(rawLog ?? '');
  for (const rule of TRIAGE_RULES) {
    if (rule.pattern.test(text)) {
      return {
        category: rule.category,
        retryable: rule.retryable,
        code: rule.code,
        rootCause: rule.rootCause,
        action: rule.action,
      };
    }
  }
  return {
    category: 'unknown',
    retryable: false,
    code: 'unclassified_failure',
    rootCause: 'Unrecognized CI failure signature.',
    action: 'Inspect full workflow log manually and add a rule to scripts/ci/triage-failure.mjs if recurring.',
  };
}

export function formatTriageMarkdown(verdict) {
  return [
    `### CI Failure Triage: \`${verdict.category}\` (\`${verdict.code}\`)`,
    `- **Auto-retryable:** ${verdict.retryable ? 'Yes (bounded infra flake)' : 'No (blocking regression)'}`,
    `- **Root cause:** ${verdict.rootCause}`,
    `- **Recommended action:** ${verdict.action}`,
  ].join('\n');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  const logIdx = args.indexOf('--log');
  const markdown = args.includes('--markdown');
  const raw = logIdx !== -1 && args[logIdx + 1] ? readFileSync(args[logIdx + 1], 'utf8') : '';
  const verdict = triageFailureLog(raw);
  console.log(markdown ? formatTriageMarkdown(verdict) : JSON.stringify(verdict, null, 2));
}
