/**
 * #4794 ratchet: no new context builder that nothing reads.
 *
 * registerContextBuilder() only puts a builder in a map nothing in production reads, so
 * the on-behalf call prompt (outbound-call-context.ts) never reached a call (2026-12-05).
 *
 * The check is per builder. A builder is read when another production file uses its
 * build function through an import of its module: the builder object, the function
 * its `build` names, or (DELEGATES) the one function an inline build returns, by its
 * imported name (an alias counts, a same-named local does not) or as a module member
 * (`import * as m`, `import()`). Comments, strings, import/export lines and tests are
 * not reads. KNOWN_UNREAD holds today's unread builders with the issue that will wire
 * or delete each; it only shrinks.
 */
import { dirname } from 'path';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  buildersIn,
  DELEGATES,
  parsedFiles,
  productionSources,
  REGISTRY,
  type Source,
  unreadBuilders,
} from './unread-builders-scan.js';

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

const tree = productionSources();
const OUTBOUND = `${DIR}external/outbound-call-context.ts#outboundCallContextBuilder`;
const RECALL_FILE = `${DIR}memory-retrieval-builder.ts`;
const RECALL = `${RECALL_FILE}#memoryRetrievalBuilder`;
const TURN = 'src/agents/voice-agent/turn-handler.ts';
const RECALL_SPEC = '../../intelligence/context-builders/memory-retrieval-builder.js';
const IMPORT = `import { buildMemoryRetrievalContext } from '${RECALL_SPEC}';\n`;
const CALL = 'await buildMemoryRetrievalContext(input);\n';
const VOICE = dirname(TURN);

/**
 * Files the cold pass may parse. It parses builder files and the files whose relative imports
 * resolve to one: 91 of 5,762 on 2026-12-10. It used to parse every file twice, which took
 * 20 s in a CI shard (1.8 s locally) and timed out (#4804 follow-up).
 */
const PARSE_BUDGET = 200;
let coldParses = 0;

// The cold pass runs once here; the rows reuse its per-file cache. About 0.3 s locally, and
// CI shards ran this file ~12x slower, so the hook gets 30 s.
beforeAll(() => {
  const before = parsedFiles();
  unreadBuilders(tree);
  coldParses = parsedFiles() - before;
}, 30_000);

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

/** Whether a file reads the recall builder, judged by the scan itself (any name, any reader). */
const readsRecall = (s: Source): boolean =>
  s.path !== RECALL_FILE && !unreadBuilders([source(RECALL_FILE), s]).includes(RECALL);
const withoutRecall = (files = tree): Source[] => files.filter((s) => !readsRecall(s));
const recallUse = (text: string, n = 'recall-use.ts'): Source => ({ path: `${VOICE}/${n}`, text });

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
    expect(tree.filter(readsRecall).map((s) => s.path)).toContain(TURN);
    expect(unreadBuilders([...withoutRecall(), recallUse(IMPORT + CALL)])).not.toContain(RECALL);
    expect(unreadBuilders([...withoutRecall(), recallUse(IMPORT)])).toContain(RECALL);
  });

  it('a second reader, by any name, is dropped with the first', () => {
    const alias = `import { buildMemoryRetrievalContext as recall } from '${RECALL_SPEC}';\n`;
    const files = [...tree, recallUse(`${alias}await recall(input);\n`, 'recall-second.ts')];
    expect(unreadBuilders(files.filter((s) => s.path !== TURN))).not.toContain(RECALL);
    expect(unreadBuilders(withoutRecall(files))).toContain(RECALL);
  });

  it('a comment, a string, an import, a re-export or a test is not a read', () => {
    const mentions = [
      `import { buildMemoryRetrievalContext } from '${RECALL_SPEC}';`,
      `export { buildMemoryRetrievalContext } from '${RECALL_SPEC}';`,
      '// await buildMemoryRetrievalContext(input);',
      '/* buildMemoryRetrievalContext(input) */',
      "log('buildMemoryRetrievalContext(input) skipped');",
    ].join('\n');
    const test = recallUse(
      `import { buildMemoryRetrievalContext } from '../${RECALL_SPEC}';\n${CALL}`,
      '__tests__/recall.test.ts'
    );
    expect(unreadBuilders([...withoutRecall(), recallUse(mentions), test])).toContain(RECALL);
    // Control: one real call in the same file is a read
    expect(unreadBuilders([...withoutRecall(), recallUse(`${mentions}\n${CALL}`)])).not.toContain(
      RECALL
    );
  });

  // The reader must use the name it imported from the builder's module, or a member of the module
  it.each([
    [
      'a same-named local function, the module imported for other names',
      false,
      `// import { buildMemoryRetrievalContext } from '${RECALL_SPEC}';\nimport { formatRecall } from '${RECALL_SPEC}';\nconst buildMemoryRetrievalContext = (i: unknown) => formatRecall(i);\nawait buildMemoryRetrievalContext(input);\nawait other.buildMemoryRetrievalContext(input);\n`,
    ],
    [
      'an alias imported, the original name called',
      false,
      `import { buildMemoryRetrievalContext as recall } from '${RECALL_SPEC}';\nawait buildMemoryRetrievalContext(input);\n`,
    ],
    [
      'an import() destructure never called',
      false,
      `const { buildMemoryRetrievalContext: run } = await import('${RECALL_SPEC}');\nawait buildMemoryRetrievalContext(input);\n`,
    ],
    [
      'an aliased import, used',
      true,
      `import { buildMemoryRetrievalContext as recall } from '${RECALL_SPEC}';\nawait recall(input);\n`,
    ],
    [
      'a namespace member',
      true,
      `import * as recallMod from '${RECALL_SPEC}';\nawait recallMod.buildMemoryRetrievalContext(input);\n`,
    ],
    [
      'an import() destructure, aliased and called',
      true,
      `const { buildMemoryRetrievalContext: run } = await import('${RECALL_SPEC}');\nawait run(input);\n`,
    ],
    [
      'an import().then member',
      true,
      `await import('${RECALL_SPEC}').then((m) => m.buildMemoryRetrievalContext(input));\n`,
    ],
  ])('%s: read is %s', (_label, read, text) => {
    expect(unreadBuilders([...withoutRecall(), recallUse(text)]).includes(RECALL)).toBe(!read);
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
    // The same name imported from another module, or not imported, is someone else's function
    const stranger = {
      path: 'src/agents/multi-agent/other.ts',
      text: "import { buildPersonalJourneyContext } from './journey-elsewhere.js';\nawait buildPersonalJourneyContext(input);\n",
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

describe('which importer reads, and how a folder module is imported (#4804 follow-up)', () => {
  it('every importer is checked: one that never calls the builder does not hide one that does', () => {
    const importsOnly = recallUse(IMPORT, 'recall-import-only.ts');
    const alias = `import { buildMemoryRetrievalContext as recall } from '${RECALL_SPEC}';\n`;
    const reader = recallUse(`${alias}await recall(input);\n`, 'recall-reader.ts');
    // Both readers present: the tree's own and this one
    expect(unreadBuilders([...tree, reader])).not.toContain(RECALL);
    // The non-calling importer comes first; the reader after it still counts
    expect(unreadBuilders([importsOnly, ...withoutRecall(), reader])).not.toContain(RECALL);
    // Control: the importer alone reads nothing
    expect(unreadBuilders([importsOnly, ...withoutRecall()])).toContain(RECALL);
  });

  it('a builder in a folder index.ts is read through the folder or its index', () => {
    const builder = {
      path: `${DIR}folder-probe/index.ts`,
      text: "export const buildFolderProbe = async () => '';\nregisterContextBuilder({ name: 'folder-probe', build: buildFolderProbe });\n",
    };
    const key = `${builder.path}#folder-probe`;
    const spec = '../../intelligence/context-builders/folder-probe';
    const reader = (from: string): Source => ({
      path: 'src/agents/multi-agent/folder-reader.ts',
      text: `import { buildFolderProbe } from '${from}';\nawait buildFolderProbe();\n`,
    });
    expect(unreadBuilders([...tree, builder])).toContain(key);
    expect(unreadBuilders([...tree, builder, reader(spec)])).not.toContain(key);
    expect(unreadBuilders([...tree, builder, reader(`${spec}/index.js`)])).not.toContain(key);
  });
});

describe('the scan stays cheap (#4804 follow-up)', () => {
  it('the cold pass parses only builder files and the files that may import one', () => {
    expect(coldParses).toBeGreaterThan(0);
    expect(coldParses).toBeLessThanOrEqual(PARSE_BUDGET);
  });
});
