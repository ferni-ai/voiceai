/**
 * No voice prompt module models a one-word reaction tic or asks for a reaction as the first word.
 *
 * Replies kept opening with the same reaction word ("Seriously.", "Wow."). The source was the
 * persona coaching text: example lines that end on a lone "Seriously." or "Literally.", and a
 * rule that the first word of a reply be a reaction. The model copies what the prompt models.
 * This reads each persona's voice_agent_modules from its _assembly.json, the same list the
 * prompt loader uses, so a new bundle or module is covered without editing this file.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const bundlesDir = join(dirname(fileURLToPath(import.meta.url)), '..');

interface Assembly {
  prompt_modules?: Record<string, string>;
  voice_agent_modules?: string[];
}

/** Bundle-relative paths of every persona's voice prompt modules ("maya-santos/identity/voice-guidance.md"). */
function voiceModuleFiles(): string[] {
  const files: string[] = [];
  for (const persona of readdirSync(bundlesDir, { withFileTypes: true })) {
    if (!persona.isDirectory()) continue;
    const assemblyPath = join(bundlesDir, persona.name, 'content', 'prompts', '_assembly.json');
    if (!existsSync(assemblyPath)) continue;
    const assembly = JSON.parse(readFileSync(assemblyPath, 'utf8')) as Assembly;
    // The prompt loader's default when an assembly names no voice modules.
    for (const key of assembly.voice_agent_modules ?? ['core_identity', 'function_calling']) {
      const ref = assembly.prompt_modules?.[key];
      if (ref === undefined || ref.startsWith('shared:')) continue;
      files.push(`${persona.name}/${ref}`);
    }
  }
  return files;
}

const TIC_WORDS = new Set(['seriously', 'honestly', 'totally', 'literally']);

/** Sentences in one line that are nothing but a tic word: "Seriously." / "Literally." / "Honestly?" */
function loneTicSentences(line: string): string[] {
  const text = line.replace(/<[^>]*>/g, ' ').replace(/\[[^\]]*\]/g, ' ');
  return text
    .split(/(?<=[.!?…])\s+/)
    .map((s) => s.replace(/^[\s"'“”‘’*_(]+|[\s"'“”‘’*_).!?…,]+$/g, '').toLowerCase())
    .filter((s) => TIC_WORDS.has(s));
}

/** A rule asking for a reaction word as the first word of a reply. */
const REACTION_FIRST_RULE =
  /\bfirst word\b[^.\n]*\b(?:should|must|has to|needs to)\s+be\s+an?\s+(?:reaction|exclamation|interjection)\b/i;

/**
 * One-word quoted examples ("Wow." / "Ha!") on the lines of a "React First" section. That section
 * models how a reply opens, so a one-word item there teaches a stock opener. Reaction vocabularies
 * elsewhere ("Mm." "Yeah.") are left alone.
 */
function oneWordReactFirstExamples(text: string): Array<{ line: number; example: string }> {
  const found: Array<{ line: number; example: string }> = [];
  let inReactFirst = false;
  text.split('\n').forEach((line, i) => {
    if (/^#+\s/.test(line)) inReactFirst = /^#+\s+react first\b/i.test(line);
    if (!inReactFirst) return;
    for (const [, example] of line.matchAll(/["“]([^"”]+)["”]/g)) {
      const core = example.replace(/^[\s*_]+|[\s.!?…,—–-]+$/g, '');
      if (/^[a-z'’]+$/i.test(core)) found.push({ line: i + 1, example });
    }
  });
  return found;
}

/** Phrases the model already overuses; rewording a module must not add more of them. */
const COMMON_PHRASE_CEILING: Record<string, number> = {
  'you know what': 26,
  "here's the thing": 9,
  'i mean': 7,
};

function countPhrase(text: string, phrase: string): number {
  const pattern = phrase.replace(/'/g, "['’]").replace(/\s+/g, '\\s+');
  return (text.match(new RegExp(`\\b${pattern}\\b`, 'gi')) ?? []).length;
}

/** The modules reworded to drop the tics. Crisis wording and crisis numbers stay out of them. */
const REWORDED = [
  'ferni/identity/core-identity.md',
  'joel-dickson/identity/system-prompt.md',
  'maya-santos/identity/voice-guidance.md',
  'maya-santos/identity/directors-notes.md',
  'alex-chen/identity/directors-notes.md',
  'jordan-taylor/identity/system-prompt.md',
];
const CRISIS_WORDING = /\b(?:988|911)\b|crisis|suicid|self[-\s]?harm|hotline/i;

describe('voice prompt reaction tics', () => {
  const files = voiceModuleFiles();
  const read = (f: string): string => readFileSync(join(bundlesDir, f), 'utf8');

  it('reads every persona voice module from the assembly files (positive control)', () => {
    expect(files.length).toBeGreaterThanOrEqual(25);
    for (const f of REWORDED) expect(files, f).toContain(f);
    expect(files.some((f) => f.endsWith('/character.md'))).toBe(false);
  });

  it('matches the lone tic sentences and the reaction-first rule it is meant to catch', () => {
    expect(loneTicSentences('<emotion value="friendly"/><speed ratio="0.95"/>Seriously.')).toEqual([
      'seriously',
    ]);
    expect(loneTicSentences('"Go easy on yourself this week. Seriously."')).toEqual(['seriously']);
    expect(
      loneTicSentences('You met at a disaster. Literally. A retreat that went sideways.')
    ).toEqual(['literally']);
    expect(loneTicSentences('Honestly? That surprised me.')).toEqual(['honestly']);
    for (const s of [
      'I take that seriously.',
      'And honestly? That is exciting.',
      "I'm literally bouncing right now.",
      'My dog is smarter than me, honestly.',
    ]) {
      expect(loneTicSentences(s), s).toEqual([]);
    }
    expect(REACTION_FIRST_RULE.test('- First word should be a reaction: "Wow.", "Ha!"')).toBe(true);
    expect(
      REACTION_FIRST_RULE.test('Your first word should feel like an exhale, not a presentation.')
    ).toBe(false);
    const section = [
      '### React First',
      '- "Wow." / "That\'s heavy." / "Ha!" / "Wait—what?!"',
      '- "Oh! I did NOT see that coming."',
      '### Presence',
      '- "Mm." "Yeah." (warm, brief)',
    ].join('\n');
    expect(oneWordReactFirstExamples(section)).toEqual([
      { line: 2, example: 'Wow.' },
      { line: 2, example: 'Ha!' },
    ]);
  });

  it('no voice module has a lone tic sentence or a reaction-first rule', () => {
    const hits: string[] = [];
    for (const f of files) {
      for (const { line, example } of oneWordReactFirstExamples(read(f)))
        hits.push(`${f}:${line} one-word React First example "${example}"`);
      read(f)
        .split('\n')
        .forEach((line, i) => {
          for (const tic of loneTicSentences(line)) hits.push(`${f}:${i + 1} lone "${tic}"`);
          if (REACTION_FIRST_RULE.test(line)) hits.push(`${f}:${i + 1} reaction-first rule`);
        });
    }
    expect(hits).toEqual([]);
  });

  it('the overused phrases do not grow across the voice modules', () => {
    expect(countPhrase("Here's the thing. You know what? I mean it.", "here's the thing")).toBe(1);
    expect(countPhrase('Here’s the thing.', "here's the thing")).toBe(1);
    expect(countPhrase('I meant it.', 'i mean')).toBe(0);
    const all = files.map(read).join('\n');
    for (const [phrase, ceiling] of Object.entries(COMMON_PHRASE_CEILING)) {
      expect(countPhrase(all, phrase), phrase).toBeLessThanOrEqual(ceiling);
    }
  });

  it('the reworded modules carry no crisis wording or crisis numbers', () => {
    for (const f of REWORDED) expect(read(f), f).not.toMatch(CRISIS_WORDING);
  });
});
