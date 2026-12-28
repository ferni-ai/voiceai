/**
 * Replays recorded episodes against one candidate policy and prints the gate report.
 *   npx tsx scripts/frontier-evals/run-replay.ts --traces <episodes.jsonl> --policy <policy.json>
 * Each non-blank traces line is one ReplayEpisode; the policy file is one policy. Both paths are
 * required (no default), and a path naming a sealed or held-out set is refused before any read.
 * Exit code: 0 promote, 1 hold or rollback, 2 bad arguments or input.
 */
import { readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  REPLAY_ACTION_TIERS,
  runCounterfactualReplay,
  type CounterfactualReplayPolicy,
  type ReplayEpisode,
} from './counterfactual-replay.js';

const USAGE = 'usage: run-replay.ts --traces <episodes.jsonl> --policy <policy.json>';

/** The sealed-set names every repo search excludes, matched anywhere in the path, in any case. */
const SEALED_NAME =
  /fixtures|heldout|held-out|held_out|blind|sealed|corpus|voice-eval|crisis-eval/i;

/** True when the path, or the file it really leads to, names a sealed or held-out set. */
export function isSealedReplayPath(path: string): boolean {
  const full = resolve(path);
  if (SEALED_NAME.test(full)) return true;
  try {
    return SEALED_NAME.test(realpathSync(full));
  } catch {
    return false; // missing: nothing to follow, and the read will fail on its own
  }
}

interface ReplayArgs {
  traces: string;
  policy: string;
}

export function parseReplayArgs(argv: readonly string[]): ReplayArgs {
  const got = new Map<string, string>();
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i];
    const value = argv[i + 1];
    if ((flag !== '--traces' && flag !== '--policy') || !value || value.startsWith('--')) {
      throw new Error(USAGE);
    }
    got.set(flag, value);
  }
  const traces = got.get('--traces');
  const policy = got.get('--policy');
  if (!traces || !policy) throw new Error(USAGE);
  for (const path of [traces, policy]) {
    if (isSealedReplayPath(path))
      throw new Error(`refused: ${path} names a sealed or held-out set`);
  }
  return { traces, policy };
}

const NUM = 'a finite number';
const OPT_NUM = 'a finite number or unset';
const TOOL = 'a string or null';
const OPT_BOOL = 'a boolean or unset';
const TIER = 'an action tier';
type FieldRule = typeof NUM | typeof OPT_NUM | typeof TOOL | typeof OPT_BOOL | typeof TIER;
type Rules = Readonly<Record<string, FieldRule>>;

const TURN_FIELDS: Rules = {
  turnIndex: NUM,
  expectedToolId: TOOL,
  baselineToolId: TOOL,
  candidateToolId: TOOL,
  candidateConfidence: NUM,
  candidateActionTier: TIER,
  baselineLatencyMs: NUM,
  speculativeLatencySavedMs: OPT_NUM,
  kvCacheHitRatio: OPT_NUM,
  prefixChanged: OPT_BOOL,
};

const POLICY_FIELDS: Rules = {
  minSpeculativeConfidence: OPT_NUM,
  minF1Score: OPT_NUM,
  minKvCacheHitRatio: OPT_NUM,
  maxPrefixChurnRate: OPT_NUM,
  allowSpeculativePrefetch: OPT_BOOL,
};

const TIERS: ReadonlySet<unknown> = new Set(REPLAY_ACTION_TIERS);

function fits(rule: FieldRule, v: unknown): boolean {
  if (v === undefined && (rule === OPT_NUM || rule === OPT_BOOL)) return true;
  if (rule === TOOL) return v === null || typeof v === 'string';
  if (rule === TIER) return TIERS.has(v);
  if (rule === OPT_BOOL) return typeof v === 'boolean';
  return typeof v === 'number' && Number.isFinite(v);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Every field must fit its rule; an unknown field (a misspelt one) is refused, not dropped. */
function checkFields(raw: Record<string, unknown>, rules: Rules, at: string): void {
  for (const key of Object.keys(raw)) {
    if (!(key in rules)) throw new Error(`${at}: unknown field ${key}`);
  }
  for (const [key, rule] of Object.entries(rules)) {
    if (!fits(rule, raw[key])) throw new Error(`${at}.${key} must be ${rule}`);
  }
}

export function parseReplayEpisodes(text: string): ReplayEpisode[] {
  const episodes: ReplayEpisode[] = [];
  text.split('\n').forEach((line, i) => {
    if (!line.trim()) return;
    const at = `line ${i + 1}`;
    let ep: unknown;
    try {
      ep = JSON.parse(line);
    } catch {
      throw new Error(`${at}: not JSON`);
    }
    if (!isRecord(ep) || typeof ep.episodeId !== 'string' || !ep.episodeId.trim()) {
      throw new Error(`${at}: episodeId must be a non-empty string`);
    }
    if (!Array.isArray(ep.turns)) throw new Error(`${at}: turns must be an array`);
    if (Object.keys(ep).some((k) => k !== 'episodeId' && k !== 'turns')) {
      throw new Error(`${at}: an episode holds only episodeId and turns`);
    }
    ep.turns.forEach((turn: unknown, j) => {
      if (!isRecord(turn)) throw new Error(`${at}: turns[${j}] must be an object`);
      checkFields(turn, TURN_FIELDS, `${at}: turns[${j}]`);
    });
    episodes.push(ep as unknown as ReplayEpisode);
  });
  return episodes;
}

export function parseReplayPolicy(text: string): CounterfactualReplayPolicy {
  const raw: unknown = JSON.parse(text);
  if (!isRecord(raw) || typeof raw.policyId !== 'string' || !raw.policyId.trim()) {
    throw new Error('policy: policyId must be a non-empty string');
  }
  const policyId = raw.policyId.trim();
  const rest: Record<string, unknown> = { ...raw };
  delete rest.policyId;
  checkFields(rest, POLICY_FIELDS, 'policy');
  return { ...(rest as Omit<CounterfactualReplayPolicy, 'policyId'>), policyId };
}

export function replayFromFiles(args: ReplayArgs): ReturnType<typeof runCounterfactualReplay> {
  const episodes = parseReplayEpisodes(readFileSync(args.traces, 'utf8'));
  return runCounterfactualReplay(episodes, parseReplayPolicy(readFileSync(args.policy, 'utf8')));
}

function main(argv = process.argv.slice(2)): void {
  try {
    const report = replayFromFiles(parseReplayArgs(argv));
    console.log(JSON.stringify(report, null, 2));
    process.exitCode = report.gateDecision === 'promote' ? 0 : 1;
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
