/**
 * The effective settings this process runs with, as numbered greppable lines.
 *
 * The agent logs `EFFECTIVE_SETTINGS {...}` lines at boot, so two deployments can
 * be compared by the hash of their non-secret settings instead of by hand. Every
 * manifest flag is listed with its resolved value. Every other env name the code
 * reads is listed too, but its value is printed only when it matches a strict
 * shape for that name. Anything else is `<set>` or `<unset>`, so no secret value
 * can reach the line.
 *
 * @module config/effective-settings
 */
import { createHash } from 'node:crypto';
import { ENV_CLASSIFICATION } from './env-classification.js';
import { ENV_READ_NAMES } from './env-read-names.generated.js';
import { FLAG_MANIFEST, type FlagName } from './flag-manifest.js';
import { assertGeneratedList, MIN_ENV_READ_NAMES } from './generated-guard.js';
import { PIPELINE_CLASS, type PipelineClass, voicePipeline } from './model-provider-config.js';

assertGeneratedList('env-read-names.generated.ts', ENV_READ_NAMES.length, MIN_ENV_READ_NAMES);

export type Env = Readonly<Record<string, string | undefined>>;

export interface EffectiveSettings {
  readonly commit: string;
  /**
   * `cascade` or `realtime` (PIPELINE_CLASS), so a deploy shows from the boot line alone whether
   * its replies pass the crisis gate in llmNode (#4706). In the hash.
   */
  readonly pipeline: PipelineClass;
  /**
   * Hash of the printed values only (flags and printable names). A value shown as `<set>` is not
   * in it, so equal hashes mean equal printed settings, not equal settings.
   */
  readonly hash: string;
  readonly flags: Readonly<Record<string, string>>;
  readonly env: Readonly<Record<string, string>>;
}

/** Shown in place of a value we will not print. */
export const SET = '<set>';
const UNSET = '<unset>';

/**
 * Name shapes that carry secrets. Deny by default: substring match, so
 * `MY_API_KEY`, `db_password` and `WEBHOOK_SECRET` all match. Over-matching only
 * hides a value; under-matching leaks one.
 */
const SECRET_NAME =
  /KEY|SECRET|TOKEN|PASSWORD|PASS|CREDENTIAL|PRIVATE|DSN|AUTH|CERT|SIGNING|WEBHOOK|URL/i;

/**
 * Non-secret names and the one strict shape each value must match to be printed.
 * A shape excludes `:`, `/`, `@` and spaces, so a URL with credentials or a
 * pasted key never matches. A name missing here is shown as `<set>`.
 */
const PRINTABLE: ReadonlyMap<string, RegExp> = new Map([
  ['AGENT_JOB_EXECUTOR', /^(process|inproc|thread|off)$/],
  ['AGENT_NAME', /^[a-z0-9][a-z0-9-]{0,62}$/],
  ['BUILD_SHA', /^[0-9a-f]{7,40}$/],
  ['CALL_OPENING_AMD', /^(on|off|true|false|shadow)$/],
  ['CARTESIA_MODEL', /^[a-z0-9][a-z0-9._-]{0,40}$/],
  ['CLAUDE_LLM_TASKS', /^[a-z0-9,_-]{1,64}$/],
  ['FERNI_VOICE_EMOTION', /^[a-z0-9,._-]{1,80}$/],
  ['FERNI_VOICE_SPEED', /^[a-z0-9._-]{1,24}$/],
  ['GEMINI_LOCATION', /^[a-z0-9-]{2,32}$/],
  ['GEMINI_MODEL', /^gemini-[a-z0-9.-]{1,40}$/],
  ['GOOGLE_CLOUD_PROJECT', /^[a-z][a-z0-9-]{4,29}$/],
  ['MEMORY_STORE_TYPE', /^[a-z0-9_-]{1,32}$/],
  ['NODE_ENV', /^(development|production|staging|test)$/],
  ['OUTPUT_QUEUE_MS', /^\d{1,5}$/],
  ['PERSONA_ID', /^[a-z][a-z-]{0,39}$/],
  ['PORT', /^\d{1,5}$/],
  ['PROD_EVAL_WRITES', /^[a-z0-9_-]{1,32}$/],
  ['PROMPT_MODE', /^[a-z0-9_-]{1,32}$/],
  ['REACTION_SIDETRACK', /^[a-z0-9_-]{1,32}$/],
  ['TURN_DETECTOR', /^(off|cloud|local)$/],
  ['TURN_LENGTH', /^[a-z0-9_-]{1,32}$/],
  ['TURN_OPENING_SOUND', /^[a-z0-9_-]{1,32}$/],
  ['TURN_SHAPE', /^(on|off|model|dice)$/],
  ['TURN_TEXTURE', /^[a-z0-9_-]{1,32}$/],
  ['TURN_UNDERSTANDING', /^(off|shadow|live)$/],
  ['WORKER_RECYCLE_RSS_MB', /^\d{1,6}$/],
]);

/**
 * Persona voice ids (`MAYA_SANTOS_VOICE_ID`, …) print too: they pick a voice, they don't
 * unlock anything, and scripts/ops/secrets-parity.ts compares them between dev and prod
 * (prod Maya once ran on a meditation voice for weeks). Only names env-classification.ts
 * classes as config, and only UUID-shaped values (Cartesia voice ids); anything else is `<set>`.
 */
const VOICE_ID_NAME = /^[A-Z0-9_]+_VOICE_ID$/;
const VOICE_ID_VALUE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isVoiceId = (name: string) =>
  VOICE_ID_NAME.test(name) && ENV_CLASSIFICATION[name] === 'config';

/**
 * Words a flag may show: `on`, `off` and the other words the manifest uses as
 * defaults. Any other value is a secret-shaped risk and shows as `<set>`. A new
 * mode word appears here once PR 2 classifies it.
 */
const FLAG_WORDS: ReadonlySet<string> = new Set([
  '0',
  '1',
  'false',
  'live',
  'no',
  'shadow',
  'true',
  'yes',
  ...Object.values(FLAG_MANIFEST).map((spec) => spec.default),
]);

/** A flag's resolved value: its env value lower-cased, a strict PRINTABLE shape, or `<set>`. */
export function flagValue(name: FlagName, env: Env): string {
  const raw = env[name]?.trim();
  if (!raw) return FLAG_MANIFEST[name].default;
  const lower = raw.toLowerCase();
  if (FLAG_WORDS.has(lower)) return lower;
  const shape = PRINTABLE.get(name);
  if (shape && !SECRET_NAME.test(name) && shape.test(raw)) return raw;
  return SET;
}

/** A non-flag env value we will print, or a marker. */
function envValue(name: string, env: Env): string {
  const raw = env[name]?.trim();
  if (!raw) return UNSET;
  const shape = PRINTABLE.get(name) ?? (isVoiceId(name) ? VOICE_ID_VALUE : undefined);
  if (!shape || SECRET_NAME.test(name)) return SET;
  return shape.test(raw) ? raw : SET;
}

/** Stable hash of a map: sorted keys, so the same settings always give the same hash. */
function hashOf(map: Readonly<Record<string, string>>): string {
  const sorted = Object.keys(map)
    .sort()
    .map((k) => [k, map[k]]);
  return createHash('sha256').update(JSON.stringify(sorted)).digest('hex').slice(0, 16);
}

/** The commit this process was built from (build-sha.ts), as the boot line prints it. */
export function buildCommit(env: Env = process.env): string {
  const commit = env.BUILD_SHA?.trim() ?? '';
  return commit ? (PRINTABLE.get('BUILD_SHA')?.test(commit) ? commit : SET) : 'unknown';
}

export function effectiveSettings(env: Env = process.env): EffectiveSettings {
  const flags: Record<string, string> = {};
  for (const name of Object.keys(FLAG_MANIFEST) as FlagName[]) {
    flags[name] = flagValue(name, env);
  }

  const envMap: Record<string, string> = {};
  for (const name of new Set(ENV_READ_NAMES)) {
    if (name in FLAG_MANIFEST) continue;
    envMap[name] = envValue(name, env);
  }

  // Hash only values that are printed. Neither marker moves the hash, so a
  // secret being set or unset never changes it.
  const pipeline = PIPELINE_CLASS[voicePipeline(env)];
  const printed = Object.fromEntries(
    Object.entries({ ...flags, ...envMap }).filter(([, v]) => v !== SET && v !== UNSET)
  );

  return {
    commit: buildCommit(env),
    pipeline,
    hash: hashOf({ ...printed, pipeline }),
    flags,
    env: envMap,
  };
}

const PREFIX = 'EFFECTIVE_SETTINGS ';

/** Longest line the agent logs. A log pipeline may truncate a long line, so the settings are split into parts. */
export const PART_MAX_CHARS = 12_000;

/** Room kept free in each part for its `part`, `parts`, commit, pipeline and hash fields. */
const PART_ROOM = 300;

type Section = Record<string, string>;
interface Chunk {
  readonly flags: Section;
  readonly env: Section;
}

/**
 * The lines the agent logs at boot, each `EFFECTIVE_SETTINGS {...}`. Every part repeats the
 * commit, pipeline class and hash and holds a slice of the flags and env names, in order, so no part is
 * dependent on another and each stays under PART_MAX_CHARS. PR 2's snapshot script joins
 * the flags and env of all parts (by `part` and `parts`) back into one settings object.
 */
export function effectiveSettingsLines(env: Env = process.env): string[] {
  const settings = effectiveSettings(env);
  const measure = (chunk: Chunk): number =>
    JSON.stringify({ part: 0, parts: 0, commit: settings.commit, hash: settings.hash, ...chunk })
      .length;

  const chunks: Chunk[] = [];
  let current: Chunk = { flags: {}, env: {} };
  for (const section of ['flags', 'env'] as const) {
    for (const [name, value] of Object.entries(settings[section])) {
      const grown: Chunk = { ...current, [section]: { ...current[section], [name]: value } };
      const full = Object.keys(current.flags).length + Object.keys(current.env).length > 0;
      if (full && measure(grown) > PART_MAX_CHARS - PART_ROOM) {
        chunks.push(current);
        current = { flags: {}, env: {} };
        current[section][name] = value;
      } else {
        current = grown;
      }
    }
  }
  chunks.push(current);

  return chunks.map(
    (chunk, i) =>
      `${PREFIX}${JSON.stringify({
        part: i + 1,
        parts: chunks.length,
        commit: settings.commit,
        pipeline: settings.pipeline,
        hash: settings.hash,
        flags: chunk.flags,
        env: chunk.env,
      })}`
  );
}
