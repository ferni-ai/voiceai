/**
 * #4794 ratchet: no new context builder that nothing reads.
 *
 * registerContextBuilder() only puts a builder in a map. Nothing in production
 * reads that map (getRegisteredBuilders, getBuildersByCategory and
 * formatContextForPrompt have no callers), and no production code calls a
 * registered builder's build(). A probe of the real session setup and turn path
 * (2026-12-05) found the on-behalf call prompt (outbound-call-context.ts) in
 * neither, so its purpose, script and voicemail rules never reached a call.
 *
 * KNOWN_UNREAD holds today's builders that nothing reads, each with the issue that
 * will wire or delete it. A new builder nobody reads fails here; so does an
 * entry whose builder is now read or gone, so the list only shrinks.
 */
import { readdirSync, readFileSync } from 'fs';
import { join, relative } from 'path';
import { describe, expect, it } from 'vitest';

const ROOT = join(__dirname, '..', '..', '..', '..');
const REGISTRY = 'src/intelligence/context-builders/index.ts';
const SKIP_DIR =
  /^(__tests__|__mocks__|node_modules)$|fixtures|heldout|held-out|blind|sealed|corpus/;
const SKIP_FILE = /\.(test|spec)\.ts$|\.d\.ts$/;
const RUNNER = /\b(?:getRegisteredBuilders|getBuildersByCategory|formatContextForPrompt)\(/;
const REGISTERS = /\bregisterContextBuilder\(\s*([A-Za-z_$][\w$]*)?/g;

/** Builders to wire or delete one by one, each with its own runtime check. */
const TRIAGE = 4795;
const WHY = 'registered, but nothing runs the registry or calls its build()';

/** Builders nothing reads on 2026-12-05: file -> the issue that wires or deletes it. */
const KNOWN_UNREAD: Record<string, { issue: number; why: string }> = {
  'src/intelligence/context-builders/external/outbound-call-context.ts': {
    issue: 4794,
    why: 'the on-behalf call prompt; wired into session setup behind a flag',
  },
  ...Object.fromEntries(
    [
      'awareness/domain-awareness.ts',
      'awareness/system-state-awareness.ts',
      'awareness/tool-timing-awareness.ts',
      'coaching/coaching-context.ts',
      'emotional/advanced-voice-emotion.ts',
      'emotional/energy-matcher.ts',
      'emotional/human-listening.ts',
      'emotional/laughter-contagion.ts',
      'external/account-linking-context.ts',
      'external/first-call-onboarding-context.ts',
      'external/inbound-call-context.ts',
      'external/macos-context.ts',
      'external/personal-journey.ts',
      'external/proactive-session-context.ts',
      'external/voice-mismatch-context.ts',
      'family/family-connection-nudge.ts',
      'family/special-dates-awareness.ts',
      'humanization/deep-humanization.ts',
      'humanization/speech-naturalizer.ts',
      'intelligence/deep-understanding.ts',
      'intelligence/predictive-context.ts',
      'intelligence/temporal-intelligence.ts',
      'memory-retrieval-builder.ts',
      'memory/human-memory.ts',
      'memory/unified-data-context.ts',
      'personality-context.ts',
      'personas/alex-communication-insights/index.ts',
      'personas/deep-human-orchestrator.ts',
      'personas/ferni-coordinator-insights.ts',
      'personas/joel-dickson-insights/index.ts',
      'personas/jordan-milestone-insights/index.ts',
      'personas/maya-coaching-insights/index.ts',
      'personas/nayan-wisdom-insights/index.ts',
      'personas/persona-memory.ts',
      'personas/peter-research-insights/index.ts',
      'personas/secret-mode-detector.ts',
      'relationship/arc/first-meeting-magic.ts',
      'relationship/callback-opportunities.ts',
      'relationship/deep-relationship.ts',
      'safety/crisis.ts',
      'safety/honesty-guardrail.ts',
      'safety/principal-alignment.ts',
      'safety/wellbeing-context.ts',
      'superhuman/conversational-superpowers.ts',
      'superhuman/memory-lane-context.ts',
      'superhuman/superhuman-insights.ts',
      'superhuman/superhuman-intelligence-context.ts',
      'team/team-availability.ts',
    ].map((f) => [`src/intelligence/context-builders/${f}`, { issue: TRIAGE, why: WHY }])
  ),
};

interface Source {
  path: string;
  text: string;
}

function productionSources(dir = join(ROOT, 'src')): Source[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e): Source[] => {
    const full = join(dir, e.name);
    if (e.isDirectory()) return SKIP_DIR.test(e.name) ? [] : productionSources(full);
    if (!e.name.endsWith('.ts') || SKIP_FILE.test(e.name)) return [];
    return [{ path: relative(ROOT, full), text: readFileSync(full, 'utf8') }];
  });
}

/**
 * Files that register a builder nothing reads. A builder is read when some
 * production file runs the registry, or calls that builder's build() outside
 * its own file. A builder registered by name with a bare function can only be
 * read through the registry.
 */
function unreadBuilders(sources: Source[]): string[] {
  const others = (path: string) => sources.filter((s) => s.path !== path && s.path !== REGISTRY);
  if (others('').some((s) => RUNNER.test(s.text))) return [];
  return sources
    .filter((s) => s.path !== REGISTRY && s.text.match(REGISTERS))
    .filter((s) => {
      const names = [...s.text.matchAll(REGISTERS)].map((m) => m[1]).filter(Boolean);
      return !names.some((name) =>
        others(s.path).some((o) => new RegExp(`\\b${name}\\.build\\(`).test(o.text))
      );
    })
    .map((s) => s.path)
    .sort();
}

const tree = productionSources();

describe('context builders nothing reads (#4794)', () => {
  it('is exactly the pinned list: no new unread builder, and none left listed once read', () => {
    expect(unreadBuilders(tree)).toEqual(Object.keys(KNOWN_UNREAD).sort());
  });

  it('every pinned entry names an issue and a reason', () => {
    for (const [file, entry] of Object.entries(KNOWN_UNREAD)) {
      expect(entry.issue, file).toBeGreaterThan(0);
      expect(entry.why.length, file).toBeGreaterThan(10);
    }
  });

  it('a newly registered builder that nothing reads is reported', () => {
    const fresh = {
      path: 'src/intelligence/context-builders/external/unread-probe.ts',
      text: 'export const probeBuilder = { name: "p" };\nregisterContextBuilder(probeBuilder);\n',
    };
    expect(unreadBuilders([...tree, fresh])).toContain(fresh.path);
  });

  it('a production call to its build() takes a builder off the list', () => {
    const outbound = 'src/intelligence/context-builders/external/outbound-call-context.ts';
    const caller = {
      path: 'src/agents/multi-agent/call-prompt.ts',
      text: 'await outboundCallContextBuilder.build(input);\n',
    };
    expect(unreadBuilders(tree)).toContain(outbound);
    expect(unreadBuilders([...tree, caller])).not.toContain(outbound);
  });

  it('a production reader of the registry makes every builder read', () => {
    const runner = {
      path: 'src/agents/run-builders.ts',
      text: 'getRegisteredBuilders().map(run);\n',
    };
    expect(unreadBuilders([...tree, runner])).toEqual([]);
  });
});
