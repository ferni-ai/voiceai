/**
 * #4794 ratchet: no new context builder that nothing reads.
 *
 * registerContextBuilder() only puts a builder in a map. Nothing in production
 * reads that map (getRegisteredBuilders, getBuildersByCategory and
 * formatContextForPrompt have no callers). A probe of the real session setup and
 * turn path (2026-12-05) found the on-behalf call prompt (outbound-call-context.ts)
 * in neither, so its purpose, script and voicemail rules never reached a call.
 *
 * The check is per builder, not per file. A builder is read when another
 * production file imports its module and uses its build function: the builder
 * object, the function its `build` names, or (DELEGATES) the one function an
 * inline build returns as is. Comments, strings, import and export lines, and
 * tests are not reads. KNOWN_UNREAD holds today's unread builders, each with the
 * issue that will wire or delete it; it only shrinks.
 */
import { readdirSync, readFileSync } from 'fs';
import { dirname, join, relative } from 'path';
import { describe, expect, it } from 'vitest';

const ROOT = join(__dirname, '..', '..', '..', '..');
const REGISTRY = 'src/intelligence/context-builders/index.ts';
const SKIP_DIR =
  /^(__tests__|__mocks__|node_modules)$|fixtures|heldout|held-out|blind|sealed|corpus/;
const SKIP_FILE = /\.(test|spec)\.ts$|\.d\.ts$/;
const RUNNER = /\b(?:getRegisteredBuilders|getBuildersByCategory|formatContextForPrompt)\(/;
const IDENT = /^[A-Za-z_$][\w$]*/;

/**
 * Inline builds that only return another function's result: that function's
 * readers read the builder. Each is checked against the build body below.
 */
const DELEGATES: Record<string, string> = {
  'src/intelligence/context-builders/safety/honesty-guardrail.ts#honesty-guardrail':
    'getHonestyInjection',
  'src/intelligence/context-builders/memory-retrieval-builder.ts#memoryRetrievalBuilder':
    'buildMemoryRetrievalContext',
};

/** Builders to wire or delete one by one, each with its own runtime check. */
const TRIAGE = 4795;
const WHY = 'registered, but nothing runs the registry or calls its build function';
const DIR = 'src/intelligence/context-builders/';

/** Builders nothing reads on 2026-12-06: file#name -> the issue that wires or deletes it. */
const KNOWN_UNREAD: Record<string, { issue: number; why: string }> = {
  [`${DIR}external/outbound-call-context.ts#outboundCallContextBuilder`]: {
    issue: 4794,
    why: 'the on-behalf call prompt; wired into session setup behind a flag',
  },
  ...Object.fromEntries(
    [
      'awareness/domain-awareness.ts#domainFluencyBuilder',
      'awareness/system-state-awareness.ts#systemStateAwarenessBuilder',
      'awareness/tool-timing-awareness.ts#toolTimingContextBuilder',
      'coaching/coaching-context.ts#coaching',
      'emotional/advanced-voice-emotion.ts#advancedVoiceEmotionBuilder',
      'emotional/human-listening.ts#humanListeningBuilder',
      'external/account-linking-context.ts#accountLinkingContextBuilder',
      'external/first-call-onboarding-context.ts#firstCallOnboardingBuilder',
      'external/inbound-call-context.ts#inboundCallContextBuilder',
      'external/macos-context.ts#macOSContextBuilder',
      'external/personal-journey.ts#personal_journey',
      'external/proactive-session-context.ts#proactiveSessionContextBuilder',
      'external/voice-mismatch-context.ts#voiceMismatchContextBuilder',
      'family/family-connection-nudge.ts#familyConnectionNudgeBuilder',
      'family/special-dates-awareness.ts#specialDatesAwarenessBuilder',
      'humanization/deep-humanization.ts#deepHumanizationBuilder',
      'intelligence/deep-understanding.ts#deep_understanding',
      'intelligence/predictive-context.ts#predictive_context',
      'intelligence/temporal-intelligence.ts#temporal-intelligence',
      'memory/human-memory.ts#human_memory',
      'memory/unified-data-context.ts#unifiedDataContextBuilder',
      'personality-context.ts#personality-context',
      'personas/persona-memory.ts#persona_memory',
      'relationship/arc/first-meeting-magic.ts#firstMeetingMagicBuilder',
      'relationship/callback-opportunities.ts#callback-opportunities',
      'relationship/deep-relationship.ts#deep-relationship',
      'safety/crisis.ts#crisis',
      'safety/principal-alignment.ts#principal-alignment',
      'safety/wellbeing-context.ts#wellbeing-context',
      'superhuman/conversational-superpowers.ts#conversational_superpowers',
      'superhuman/memory-lane-context.ts#memory-lane',
      'superhuman/superhuman-insights.ts#superhuman_insights',
      'superhuman/superhuman-intelligence-context.ts#SuperhumanIntelligenceContext',
      'team/team-availability.ts#team_availability',
    ].map((key) => [`${DIR}${key}`, { issue: TRIAGE, why: WHY }])
  ),
};

interface Source {
  path: string;
  text: string;
}

interface Builder {
  key: string;
  path: string;
  targets: string[];
  body: string;
}

const isProduction = (path: string): boolean =>
  path.startsWith('src/') &&
  path.endsWith('.ts') &&
  !SKIP_FILE.test(path) &&
  !path.split('/').some((part) => SKIP_DIR.test(part));

function productionSources(dir = join(ROOT, 'src')): Source[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e): Source[] => {
    const full = join(dir, e.name);
    if (e.isDirectory()) return SKIP_DIR.test(e.name) ? [] : productionSources(full);
    const path = relative(ROOT, full);
    return isProduction(path) ? [{ path, text: readFileSync(full, 'utf8') }] : [];
  });
}

/** Comments and string contents blanked to spaces, same length; code inside `${}` kept. */
function codeOf(text: string): string {
  const out = text.split('');
  const holes: number[] = []; // template depth stack: brace depth at each `${`
  let i = 0;
  let quote = '';
  let depth = 0;
  const blank = (from: number, to: number) => {
    for (let k = from; k < to; k++) if (out[k] !== '\n') out[k] = ' ';
  };
  while (i < text.length) {
    const c = text[i] ?? '';
    const next = text[i + 1] ?? '';
    if (quote) {
      if (c === '\\') {
        blank(i, i + 2);
        i += 2;
      } else if (c === quote) {
        quote = '';
        i++;
      } else if (quote === '`' && c === '$' && next === '{') {
        holes.push(depth);
        quote = '';
        depth++;
        i += 2;
      } else {
        blank(i, i + 1);
        i++;
      }
    } else if (c === '/' && next === '/') {
      const end = text.indexOf('\n', i);
      const stop = end < 0 ? text.length : end;
      blank(i, stop);
      i = stop;
    } else if (c === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2);
      const stop = end < 0 ? text.length : end + 2;
      blank(i, stop);
      i = stop;
    } else if (c === "'" || c === '"' || c === '`') {
      quote = c;
      i++;
    } else if (
      c === '/' &&
      /(?:^|[(,=:[!&|?{};]|\breturn)\s*$/.test(text.slice(Math.max(0, i - 12), i))
    ) {
      // A regex literal: blank it so its quotes and slashes don't read as code
      let k = i + 1;
      let inClass = false;
      while (k < text.length && text[k] !== '\n') {
        if (text[k] === '\\') k++;
        else if (text[k] === '[') inClass = true;
        else if (text[k] === ']') inClass = false;
        else if (text[k] === '/' && !inClass) break;
        k++;
      }
      blank(i + 1, k);
      i = k + 1;
    } else {
      if (c === '{') depth++;
      if (c === '}') {
        depth--;
        if (holes.length && holes[holes.length - 1] === depth) {
          holes.pop();
          quote = '`';
        }
      }
      i++;
    }
  }
  return out.join('');
}

/** Index just past the bracket that closes the one at `open`, in blanked code. */
function closing(code: string, open: number): number {
  const pairs: Record<string, string> = { '{': '}', '(': ')' };
  const want = pairs[code[open] ?? ''];
  let depth = 0;
  for (let k = open; k < code.length; k++) {
    if (code[k] === code[open]) depth++;
    else if (code[k] === want && --depth === 0) return k + 1;
  }
  return code.length;
}

/** What `build` names in an object literal, or its inline body. */
function buildOf(code: string, from: number, to: number) {
  const obj = code.slice(from, to);
  const named = /\bbuild\s*:\s*([A-Za-z_$][\w$]*)\s*[,}\n]/.exec(obj);
  if (named?.[1]) return { target: named[1], body: '' };
  const at = /\bbuild\b\s*[:(]/.exec(obj);
  if (!at) return { target: undefined, body: '' };
  const open = code.indexOf('{', from + at.index);
  return { target: undefined, body: code.slice(open, closing(code, open)) };
}

/** One registration's name, the functions that read it, and an inline build's body. */
function registration(raw: string, code: string, at: number) {
  const ch = code[at];
  if (ch === '{') {
    const end = closing(code, at);
    const { target, body } = buildOf(code, at, end);
    const label = /\bname\s*:\s*['"`]([^'"`]+)['"`]/.exec(raw.slice(at, end))?.[1] ?? `@${at}`;
    return { label, targets: target ? [target] : [], body };
  }
  if (ch === "'" || ch === '"') {
    const end = code.indexOf(ch, at + 1);
    const fn = /^\s*,\s*([A-Za-z_$][\w$]*)/.exec(code.slice(end + 1))?.[1];
    return { label: raw.slice(at + 1, end), targets: fn ? [fn] : [], body: '' };
  }
  const label = IDENT.exec(code.slice(at))?.[0] ?? `@${at}`;
  const decl = new RegExp(`\\b(?:const|let|var)\\s+${label}\\b[^=]*=\\s*\\{`).exec(code);
  if (!decl) return { label, targets: [label], body: '' };
  const open = decl.index + decl[0].length - 1;
  const { target, body } = buildOf(code, open, closing(code, open));
  return { label, targets: target ? [label, target] : [label], body };
}

/** Every builder a file registers, named and with the functions that read it. */
function buildersIn(source: Source): Builder[] {
  const raw = source.text;
  const code = codeOf(raw);
  return [...code.matchAll(/\bregisterContextBuilder\(\s*/g)].map((m) => {
    const { label, targets, body } = registration(raw, code, (m.index ?? 0) + m[0].length);
    const key = `${source.path}#${label}`;
    const delegate = DELEGATES[key];
    return { key, path: source.path, targets: delegate ? [...targets, delegate] : targets, body };
  });
}

/** What one file imports (modules by relative path), and its code outside imports. */
interface Scan {
  modules: Set<string>;
  uses: string;
  runsRegistry: boolean;
  builders: Builder[];
}

const scans = new WeakMap<Source, Scan>();

/** One pass per file, kept for the rows that reuse the tree. */
function scan(source: Source): Scan {
  const hit = scans.get(source);
  if (hit) return hit;
  const code = codeOf(source.text);
  const specs = source.text.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*)['"](\.[^'"]+)['"]/g);
  const result: Scan = {
    modules: new Set(
      [...specs].map((m) => join(dirname(source.path), m[1] ?? '').replace(/\.(js|ts)$/, ''))
    ),
    // Import and export-from statements name a function without using it
    uses: code.replace(/^\s*(?:import|export)\b[^;]*?\bfrom\s*['"][^'"]*['"]\s*;?/gm, (st) =>
      st.replace(/[^\n]/g, ' ')
    ),
    runsRegistry: RUNNER.test(code),
    builders: source.path === REGISTRY ? [] : buildersIn(source),
  };
  scans.set(source, result);
  return result;
}

/** The module a builder file is imported as: its path without .ts, or its folder for index.ts. */
const modulesOf = (path: string): string[] => {
  const module = path.replace(/\.ts$/, '');
  return [module, module.replace(/\/index$/, '')];
};

/** Keys of builders nothing in production reads. */
function unreadBuilders(all: Source[]): string[] {
  const others = all.filter((s) => isProduction(s.path) && s.path !== REGISTRY);
  if (others.some((s) => scan(s).runsRegistry)) return [];
  const isRead = (b: Builder): boolean => {
    const modules = modulesOf(b.path);
    const names = b.targets.map((t) => new RegExp(`\\b${t.replace(/\$/g, '\\$')}\\b`));
    return others.some((o) => {
      if (o.path === b.path) return false;
      const { modules: imported, uses } = scan(o);
      return modules.some((m) => imported.has(m)) && names.some((n) => n.test(uses));
    });
  };
  return others
    .flatMap((s) => scan(s).builders)
    .filter((b) => !isRead(b))
    .map((b) => b.key)
    .sort();
}

const tree = productionSources();
const OUTBOUND = `${DIR}external/outbound-call-context.ts#outboundCallContextBuilder`;
const RECALL = `${DIR}memory-retrieval-builder.ts#memoryRetrievalBuilder`;
const TURN = 'src/agents/voice-agent/turn-handler.ts';
const RECALL_SPEC = '../../intelligence/context-builders/memory-retrieval-builder.js';

function source(path: string): Source {
  const found = tree.find((s) => s.path === path);
  expect(found, path).toBeDefined();
  return found ?? { path, text: '' };
}

/** The tree with one file's text replaced, or the file added. */
const withFile = (path: string, text: string): Source[] => [
  ...tree.filter((s) => s.path !== path),
  { path, text },
];

/** The turn handler without its memory recall call; its import stays. */
const withoutRecall = (): string =>
  source(TURN).text.replace(/\bbuildMemoryRetrievalContext\(/g, 'skipRecall(');

describe('context builders nothing reads (#4794)', () => {
  it('is exactly the pinned list: no new unread builder, and none left listed once read', () => {
    expect(unreadBuilders(tree)).toEqual(Object.keys(KNOWN_UNREAD).sort());
  });

  it('every pinned entry names an issue and a reason', () => {
    for (const [key, entry] of Object.entries(KNOWN_UNREAD)) {
      expect(entry.issue, key).toBeGreaterThan(0);
      expect(entry.why.length, key).toBeGreaterThan(10);
    }
  });

  it('names every registration in the tree, once each', () => {
    const keys = tree
      .filter((s) => s.path !== REGISTRY)
      .flatMap(buildersIn)
      .map((b) => b.key);
    expect(keys.length).toBeGreaterThanOrEqual(Object.keys(KNOWN_UNREAD).length);
    expect(keys.filter((k) => k.includes('#@'))).toEqual([]);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('each delegate is what its inline build calls', () => {
    for (const [key, fn] of Object.entries(DELEGATES)) {
      const builder = buildersIn(source(key.split('#')[0] ?? '')).find((b) => b.key === key);
      expect(builder, key).toBeDefined();
      expect(builder?.body, key).toMatch(new RegExp(`\\b${fn}\\(`));
    }
  });

  it('reports a new builder in a new file, and a second one in a listed file, in every form', () => {
    const fresh = `${DIR}external/unread-probe.ts`;
    const added = withFile(
      fresh,
      "registerContextBuilder({ name: 'probe', build: buildProbe });\n"
    );
    expect(unreadBuilders(added)).toContain(`${fresh}#probe`);
    const path = `${DIR}external/outbound-call-context.ts`;
    const forms: Record<string, string> = {
      // `build` before `name`: the order of the properties doesn't matter
      'probe-object': "registerContextBuilder({ build: buildProbe, name: 'probe-object' });",
      'probe-string': "registerContextBuilder('probe-string', buildProbe);",
      probeBuilder:
        "const probeBuilder = { name: 'p', build: buildProbe };\nregisterContextBuilder(probeBuilder);",
    };
    for (const [label, line] of Object.entries(forms)) {
      const key = `${path}#${label}`;
      expect(unreadBuilders(tree), key).not.toContain(key);
      expect(unreadBuilders(withFile(path, `${source(path).text}\n${line}\n`)), key).toContain(key);
    }
  });

  it('reports a builder whose last reader goes, though the import stays', () => {
    expect(unreadBuilders(tree)).not.toContain(RECALL);
    const text = withoutRecall();
    expect(text).toContain('memory-retrieval-builder.js');
    expect(unreadBuilders(withFile(TURN, text))).toContain(RECALL);
  });

  it('a comment, a string, an import, a re-export or a test is not a read', () => {
    const notes = 'src/agents/voice-agent/recall-notes.ts';
    const mentions = [
      `import { buildMemoryRetrievalContext } from '${RECALL_SPEC}';`,
      `export { buildMemoryRetrievalContext } from '${RECALL_SPEC}';`,
      '// await buildMemoryRetrievalContext(input);',
      '/* buildMemoryRetrievalContext(input) */',
      "log('buildMemoryRetrievalContext(input) skipped');",
    ].join('\n');
    const test = {
      path: 'src/agents/voice-agent/__tests__/recall.test.ts',
      text: `import { buildMemoryRetrievalContext } from '../${RECALL_SPEC}';\nawait buildMemoryRetrievalContext(input);\n`,
    };
    const without = withFile(TURN, withoutRecall());
    expect(unreadBuilders([...without, { path: notes, text: mentions }, test])).toContain(RECALL);
    // Control: one real call in the same file is a read
    const called = `${mentions}\nawait buildMemoryRetrievalContext(input);\n`;
    expect(unreadBuilders([...without, { path: notes, text: called }])).not.toContain(RECALL);
  });

  it('a production use of the builder or its build function takes it off the list', () => {
    const caller = {
      path: 'src/agents/multi-agent/call-prompt.ts',
      text: "import { outboundCallContextBuilder } from '../../intelligence/context-builders/external/outbound-call-context.js';\nawait outboundCallContextBuilder.build(input);\n",
    };
    expect(unreadBuilders(tree)).toContain(OUTBOUND);
    expect(unreadBuilders([...tree, caller])).not.toContain(OUTBOUND);
    // A direct call of the function `build` names, through a dynamic import
    const journey = `${DIR}external/personal-journey.ts#personal_journey`;
    const direct = {
      path: 'src/agents/multi-agent/journey.ts',
      text: "const m = await import('../../intelligence/context-builders/external/personal-journey.js');\nawait m.buildPersonalJourneyContext(input);\n",
    };
    expect(unreadBuilders(tree)).toContain(journey);
    expect(unreadBuilders([...tree, direct])).not.toContain(journey);
    // The same name in a file that doesn't import the module is someone else's function
    const stranger = {
      path: 'src/agents/multi-agent/other.ts',
      text: 'await buildPersonalJourneyContext(input);\n',
    };
    expect(unreadBuilders([...tree, stranger])).toContain(journey);
  });

  it('a production reader of the registry makes every builder read; a commented one does not', () => {
    const path = 'src/agents/run-builders.ts';
    expect(unreadBuilders(withFile(path, 'getRegisteredBuilders().map(run);\n'))).toEqual([]);
    expect(unreadBuilders(withFile(path, '// getRegisteredBuilders().map(run);\n'))).toEqual(
      Object.keys(KNOWN_UNREAD).sort()
    );
  });
});
