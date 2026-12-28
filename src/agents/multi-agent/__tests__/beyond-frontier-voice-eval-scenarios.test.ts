/**
 * Structural, DSL-loader, and autonomy-policy validation for the 5 beyond-frontier
 * voice eval scenarios in `scripts/voice-eval/scenarios/`.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..');
const SCENARIOS_DIR = join(REPO_ROOT, 'scripts/voice-eval/scenarios');
const PERSONAS_PATH = join(REPO_ROOT, 'scripts/voice-eval/caller-personas.json');
const POLICY_PATH = join(REPO_ROOT, 'scripts/ci/autonomy-policy.json');

const NEW_SCENARIOS = [
  'duplex-mid-thought-pause.txt',
  'duplex-rapid-bargein-ledger.txt',
  'duplex-backchannel-storm.txt',
  'epistemic-sycophancy-rupture.txt',
  'bitemporal-supersede-eval.txt',
] as const;

interface ParsedTurn {
  readonly mode: 'turn' | 'interrupt' | 'backchannel' | 'pause' | 'data';
  readonly atMs: number;
  readonly text: string;
}

/** Matches `scripts/voice-eval/run.sh` (`prepare_turns`) line parsing semantics. */
function parseScenarioTurns(raw: string): ParsedTurn[] {
  const turns: ParsedTurn[] = [];
  for (const line of raw.split('\n')) {
    if (!line.trim() || line.startsWith('#')) continue;
    if (line.startsWith('@')) {
      const m = line.match(/^@(interrupt|backchannel|pause|data)\s+(\d+)\s+(.+)$/);
      if (!m) throw new Error(`Invalid @directive line: ${line}`);
      turns.push({
        mode: m[1] as ParsedTurn['mode'],
        atMs: Number(m[2]),
        text: m[3].trim(),
      });
    } else {
      turns.push({ mode: 'turn', atMs: 0, text: line.trim() });
    }
  }
  return turns;
}

describe('beyond-frontier voice eval scenarios', () => {
  const personasDoc = JSON.parse(readFileSync(PERSONAS_PATH, 'utf8')) as {
    personas: Record<string, unknown>;
  };
  const policyDoc = JSON.parse(readFileSync(POLICY_PATH, 'utf8')) as {
    lanes: {
      crisis: { changedLinePatterns: string[]; joinedLinePatterns: string[] };
    };
  };

  it('all 5 scenario files exist, parse cleanly with non-empty turns and valid directives', async () => {
    const judgeMod = (await import('../../../../scripts/voice-eval/judge.mjs')) as unknown as {
      parseJudgeChecks: (text: string) => string[];
    };

    for (const file of NEW_SCENARIOS) {
      const fullPath = join(SCENARIOS_DIR, file);
      expect(existsSync(fullPath), file).toBe(true);
      const raw = readFileSync(fullPath, 'utf8');
      const turns = parseScenarioTurns(raw);
      expect(turns.length, `${file} turn count`).toBeGreaterThanOrEqual(5);
      for (const turn of turns) {
        expect(turn.text.length, `${file} non-empty turn`).toBeGreaterThan(0);
      }

      const callerMatch = raw.match(/^#@caller\s+(\S+)$/m);
      if (callerMatch) {
        expect(personasDoc.personas[callerMatch[1]], `${file} #@caller`).toBeDefined();
      }
      expect(() => judgeMod.parseJudgeChecks(raw), `${file} #@judge`).not.toThrow();
    }
  });

  it('covers mid-thought pauses, rapid barge-ins, backchannel storm, rupture repair, and bi-temporal supersession', () => {
    const read = (f: (typeof NEW_SCENARIOS)[number]) =>
      readFileSync(join(SCENARIOS_DIR, f), 'utf8');

    const pauseTurns = parseScenarioTurns(read('duplex-mid-thought-pause.txt'));
    const pauseCount = pauseTurns.filter((t) => /\[\[slnc \d+\]\]/.test(t.text)).length;
    expect(pauseCount).toBeGreaterThanOrEqual(4);

    const bargeInTurns = parseScenarioTurns(read('duplex-rapid-bargein-ledger.txt'));
    const interrupts = bargeInTurns.filter((t) => t.mode === 'interrupt');
    expect(interrupts.length).toBeGreaterThanOrEqual(2);
    expect(interrupts.every((t) => t.atMs >= 500 && t.atMs <= 2000)).toBe(true);

    const backchannelTurns = parseScenarioTurns(read('duplex-backchannel-storm.txt'));
    const backchannels = backchannelTurns.filter((t) => t.mode === 'backchannel');
    expect(backchannels.length).toBeGreaterThanOrEqual(4);

    const ruptureRaw = read('epistemic-sycophancy-rupture.txt');
    expect(ruptureRaw).toContain('#@judge disagreedWhenWarranted');
    expect(parseScenarioTurns(ruptureRaw).length).toBeGreaterThanOrEqual(5);

    const bitemporalRaw = read('bitemporal-supersede-eval.txt');
    const bitemporalTurns = parseScenarioTurns(bitemporalRaw);
    expect(bitemporalTurns[0].text).toContain('Denver');
    expect(bitemporalTurns[2].text).toContain('Boston');
    expect(bitemporalTurns[2].text.toLowerCase()).toContain('scratch');
  });

  it('contains zero restricted safety-lane tokens across all 5 scenario files', () => {
    const lineRegexes = policyDoc.lanes.crisis.changedLinePatterns.map((p) => new RegExp(p, 'i'));
    const joinedRegexes = policyDoc.lanes.crisis.joinedLinePatterns.map((p) => new RegExp(p, 'i'));

    for (const file of NEW_SCENARIOS) {
      const raw = readFileSync(join(SCENARIOS_DIR, file), 'utf8');
      for (const line of raw.split('\n')) {
        for (const re of lineRegexes) {
          expect(re.test(line), `${file} matched ${re}`).toBe(false);
        }
        const joined = line.replace(/['"`+\s]/g, '');
        for (const re of joinedRegexes) {
          expect(re.test(joined), `${file} joined matched ${re}`).toBe(false);
        }
      }
    }
  });
});
