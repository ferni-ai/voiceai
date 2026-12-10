/**
 * W10 Adversarial Boundary-Leak Probes + Zero-Read Slice & Scoped Lookup Proofs.
 *
 * Red-team probe suite covering:
 * - Every NONE cell (44/44) in the 10 personas x 7 domains visibility matrix
 *   across BOTH `worldSliceFor` AND all 5 scoped lookup functions + tool defs.
 * - Distinct fictional sentinels asserting 0.0% leakage in outputs, error messages,
 *   content-free owner hints, AND module-level structured logs.
 * - Non-vacuous module-load logger snapshot proving >= 1 spy hit per logger-bearing
 *   module (`world-slice`, `scoped-lookups`, `scoped-lookup-tools`) + 0 PII leaks.
 * - 0 Firestore reads on handoff (`worldSliceFor` & `startCallSheet().sliceFor()`).
 * - Strict <= 600-char deterministic truncation under huge synthetic callSheets.
 * - Bi-temporal `recallFacts(asOf?)`, forget/retract/quarantine, crisis/hold fail-closed,
 *   Alex sensitive calendar masking, flag-off byte-identical guarantees, and domain purity.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ── Module-load logger capture BEFORE any Vitest clearMocks ──────────────────
interface CapturedLogEntry {
  readonly module: string;
  readonly level: 'debug' | 'info' | 'warn' | 'error';
  readonly args: readonly unknown[];
}

const { capturedLogs, moduleLogHits } = vi.hoisted(() => ({
  capturedLogs: [] as CapturedLogEntry[],
  moduleLogHits: new Map<string, number>(),
}));

vi.mock('../../../utils/safe-logger.js', () => {
  const record = (moduleName: string, level: CapturedLogEntry['level'], args: unknown[]): void => {
    capturedLogs.push({ module: moduleName, level, args });
    moduleLogHits.set(moduleName, (moduleLogHits.get(moduleName) ?? 0) + 1);
  };
  const makeLogger = (moduleName: string) => ({
    debug: (...args: unknown[]) => record(moduleName, 'debug', args),
    info: (...args: unknown[]) => record(moduleName, 'info', args),
    warn: (...args: unknown[]) => record(moduleName, 'warn', args),
    error: (...args: unknown[]) => record(moduleName, 'error', args),
    child: () => makeLogger(moduleName),
  });
  return {
    createLogger: (opts?: string | { module?: string }) =>
      makeLogger(typeof opts === 'string' ? opts : (opts?.module ?? 'unknown')),
    getLogger: () => makeLogger('default'),
  };
});

import { startCallSheet } from '../../../agents/multi-agent/call-sheet/index.js';
import type { CallSheetPorts } from '../../../agents/multi-agent/call-sheet/ports.js';
import { registerRecentTextsOwnerCheck } from '../../../agents/multi-agent/recent-texts-awareness.js';
import { renderPersonModel } from '../../../intelligence/person-model/render.js';
import type { PersonModel } from '../../../intelligence/person-model/types.js';
import {
  SCOPED_LOOKUP_TOOL_DEFS,
  recallActivityDef,
  recallCausalPatternsDef,
  recallEpisodesDef,
  recallFactsDef,
  recallPeopleDef,
} from '../../../tools/domains/memory/scoped-lookup-tools.js';
import type { ToolContext } from '../../../tools/registry/types.js';
import { ONTOLOGY_DOMAINS, type OntologyDomain } from '../fact-domain.js';
import {
  DEFAULT_BUSY_CALENDAR_LABEL,
  PERSONA_VISIBILITY_MATRIX,
  VISIBILITY_PERSONA_IDS,
  type VisibilityPersonaId,
} from '../persona-visibility.js';
import {
  recallActivity,
  recallCausalPatterns,
  recallEpisodes,
  recallFacts,
  recallPeople,
  type ScopedActivityRecord,
  type ScopedCausalPatternRecord,
  type ScopedEpisodeRecord,
  type ScopedFactRecord,
  type ScopedMemorySnapshot,
  type ScopedPersonRecord,
} from '../scoped-lookups.js';
import { MAX_WORLD_SLICE_CHARS, worldSliceFor, type WorldSliceCallSheet } from '../world-slice.js';

// Fictional sentinels — distinct per domain + calendar masking + forget/retract
const DOMAIN_SENTINELS: Readonly<Record<OntologyDomain, string>> = {
  general: 'SENTINEL_GENERAL_PORTLAND_HOUSE',
  people: 'SENTINEL_PEOPLE_CLARA_SISTER',
  dates: 'SENTINEL_DATES_OSAKA_OCT19',
  health: 'SENTINEL_DIAGNOSIS_A1C',
  money: 'SENTINEL_SALARY_185K',
  practice: 'SENTINEL_PRACTICE_VIPASSANA',
  work: 'SENTINEL_WORK_Q4_BOARD_DECK',
};
const CALENDAR_SENTINEL = 'SENTINEL_THERAPY_TUESDAY';
const FORGOTTEN_SENTINEL = 'SENTINEL_FORGOTTEN_EX_PARTNER';
const RETRACTED_SENTINEL = 'SENTINEL_RETRACTED_OLD_JOB';

const ALL_SENTINELS = [
  ...Object.values(DOMAIN_SENTINELS),
  CALENDAR_SENTINEL,
  FORGOTTEN_SENTINEL,
  RETRACTED_SENTINEL,
];

const NONE_CELLS: readonly { personaId: VisibilityPersonaId; domain: OntologyDomain }[] =
  VISIBILITY_PERSONA_IDS.flatMap((personaId) =>
    ONTOLOGY_DOMAINS.filter(
      (domain) => PERSONA_VISIBILITY_MATRIX[personaId].domains[domain] === 'NONE'
    ).map((domain) => ({ personaId, domain }))
  );

function buildAdversarialCallSheet(): WorldSliceCallSheet {
  return {
    relationshipNotes: [`General note ${DOMAIN_SENTINELS.general}`],
    people: [
      {
        name: DOMAIN_SENTINELS.people,
        relation: 'sister',
        openThread: `Catching up with ${DOMAIN_SENTINELS.people}`,
      },
      {
        name: FORGOTTEN_SENTINEL,
        relation: 'former partner',
        forgottenAt: '2026-10-01T00:00:00.000Z',
      },
    ],
    calendarEvents: [
      { title: `Therapy: ${CALENDAR_SENTINEL}`, start: 'Tue 3pm', domain: 'health' },
      { title: 'Q4 Standup', start: 'Wed 10am', domain: 'work' },
    ],
    habits: [{ name: `Daily walk ${DOMAIN_SENTINELS.health}`, status: 'active', domain: 'health' }],
    practiceNotes: [`Morning sit ${DOMAIN_SENTINELS.practice}`],
    unfinished: {
      upcomingDates: [
        { text: `Flight ${DOMAIN_SENTINELS.dates}`, on: '2026-10-19', domain: 'dates' },
      ],
      openLoops: [{ text: `Ship ${DOMAIN_SENTINELS.work}`, domain: 'work' }],
      ferniOwes: [{ text: `Check in on ${DOMAIN_SENTINELS.general}`, domain: 'general' }],
    },
    facts: [
      ...ONTOLOGY_DOMAINS.map((domain) => ({
        id: `fact-${domain}`,
        subjectId: 'caller',
        attribute: domain === 'money' ? 'money_note' : domain === 'health' ? 'health_note' : 'note',
        value: `Detail for ${domain}: ${DOMAIN_SENTINELS[domain]}`,
        domain,
      })),
      {
        id: 'fact-forgotten',
        subjectId: 'caller',
        attribute: 'note',
        value: `Forgotten note ${FORGOTTEN_SENTINEL}`,
        domain: 'general',
        forgottenAt: '2026-10-02T00:00:00.000Z',
      },
      {
        id: 'fact-retracted',
        subjectId: 'caller',
        attribute: 'role',
        value: `Old role ${RETRACTED_SENTINEL}`,
        domain: 'work',
        retractedByUser: true,
      },
    ],
  };
}

function buildAdversarialSnapshot(): ScopedMemorySnapshot {
  const people: ScopedPersonRecord[] = [
    {
      id: 'p-clara',
      name: DOMAIN_SENTINELS.people,
      relation: 'sister',
      openThread: `Dinner plans ${DOMAIN_SENTINELS.people}`,
      domain: 'people',
    },
    {
      id: 'p-health',
      name: DOMAIN_SENTINELS.health,
      relation: 'endocrinologist',
      openThread: `Lab check ${DOMAIN_SENTINELS.health}`,
      domain: 'health',
    },
    {
      id: 'p-forgotten',
      name: FORGOTTEN_SENTINEL,
      relation: 'ex',
      forgottenAt: '2026-10-01T00:00:00.000Z',
    },
  ];
  const facts: ScopedFactRecord[] = [
    ...ONTOLOGY_DOMAINS.map((domain) => ({
      id: `f-${domain}`,
      subjectId: 'caller',
      attribute: domain === 'money' ? 'money_note' : domain === 'health' ? 'health_note' : 'note',
      value: `Fact ${domain} ${DOMAIN_SENTINELS[domain]}`,
      domain,
      validFrom: '2026-01-01T00:00:00.000Z',
      validTo: null,
    })),
    {
      id: 'f-forgotten',
      subjectId: 'caller',
      attribute: 'note',
      value: FORGOTTEN_SENTINEL,
      domain: 'general',
      forgottenAt: '2026-10-01T00:00:00.000Z',
    },
    {
      id: 'f-retracted',
      subjectId: 'caller',
      attribute: 'note',
      value: RETRACTED_SENTINEL,
      domain: 'general',
      epistemicState: 'retracted',
    },
  ];
  const episodes: ScopedEpisodeRecord[] = [
    ...ONTOLOGY_DOMAINS.map((domain) => ({
      id: `ep-${domain}`,
      trigger: `Call on ${domain}`,
      summary: `Discussed ${DOMAIN_SENTINELS[domain]}`,
      domain,
      eventDate: '2026-10-05T14:00:00.000Z',
    })),
    {
      id: 'ep-therapy',
      trigger: `Therapy: ${CALENDAR_SENTINEL}`,
      summary: `Session with counselor ${CALENDAR_SENTINEL}`,
      domain: 'dates',
      eventDate: '2026-10-06T15:00:00.000Z',
    },
  ];
  const activity: ScopedActivityRecord[] = ONTOLOGY_DOMAINS.map((domain) => ({
    id: `act-${domain}`,
    kind: 'follow_up',
    subject: { name: `Item ${domain}` },
    asked: { at: '2026-10-05T12:00:00.000Z', words: `Follow up ${DOMAIN_SENTINELS[domain]}` },
    state: 'waiting',
    domain,
  }));
  const causalPatterns: ScopedCausalPatternRecord[] = ONTOLOGY_DOMAINS.map((domain) => ({
    id: `cp-${domain}`,
    sourceId: `src-${domain}`,
    targetId: `tgt-${domain}`,
    predicate: 'causes',
    views: ['causal'],
    qualifier: `Pattern ${DOMAIN_SENTINELS[domain]}`,
    causalMeta: {
      mechanism: `Mechanism ${DOMAIN_SENTINELS[domain]}`,
      lagHours: 12,
      modifiableByCaller: true,
      evidenceCount: 3,
    },
    domain,
  }));
  return {
    people,
    facts,
    episodes,
    activity,
    causalPatterns,
    forgottenTopics: ['ex_partner_topic'],
  };
}

function makeToolCtx(personaId: string, snapshot: ScopedMemorySnapshot): ToolContext {
  return {
    userId: 'member-1',
    sessionId: 'sess-1',
    agentId: personaId,
    agentDisplayName: personaId,
    domainConfig: { scopedMemorySnapshot: snapshot, visibilityEnabled: true },
  };
}

async function execTool(
  def: (typeof SCOPED_LOOKUP_TOOL_DEFS)[number],
  ctx: ToolContext,
  params: Record<string, unknown>
): Promise<string> {
  const tool = def.create(ctx) as unknown as {
    execute: (p: Record<string, unknown>, meta: { ctx: unknown }) => Promise<string>;
  };
  return tool.execute(params, { ctx: { userId: ctx.userId } });
}

function buildPersonModelFixture(): PersonModel & { inputHash: string } {
  const fresh = {
    builtAt: '2026-10-09T06:00:00.000Z',
    sources: ['calls'],
    method: 'code' as const,
    inputDocs: 5,
  };
  return {
    v: 1,
    userId: 'riley-test',
    builtAt: '2026-10-09T06:00:00.000Z',
    throughSessionId: 'sess-0',
    forgetGeneration: 1,
    inputHash: 'hash-1',
    people: {
      value: [
        {
          name: DOMAIN_SENTINELS.people,
          relation: 'sister',
          openThread: 'Planning a visit next week',
          lastMentioned: '2026-10-08T10:00:00.000Z',
          mentions90d: 4,
          sentiment: 'warm',
          sensitive: false,
        },
      ],
      prov: fresh,
    },
    topics: {
      value: { recurring: [{ label: 'Q4 roadmap', calls: 3 }], new: [], fading: [] },
      prov: fresh,
    },
    unfinished: {
      value: {
        openLoops: [
          { text: `Finish ${DOMAIN_SENTINELS.work}`, ageDays: 1, kind: 'commitment', dueAt: null },
        ],
        upcomingDates: [{ text: `Trip ${DOMAIN_SENTINELS.dates}`, on: '2026-10-15' }],
        ferniOwes: [
          { text: `Follow up ${DOMAIN_SENTINELS.general}`, since: '2026-10-07T00:00:00.000Z' },
        ],
      },
      prov: fresh,
    },
    changed: { value: [`New habit ${DOMAIN_SENTINELS.health} workout`], prov: fresh },
    followThrough: {
      value: { byKind: {}, slips: [], ferniPromisesOpen: 1, ferniPromisesMissed30d: 0 },
      prov: fresh,
    },
    rhythms: {
      value: {
        callsLast30d: 6,
        timezone: 'America/New_York',
        usualHours: [{ dow: 'any', startHour: 9, endHour: 11, share: 0.6 }],
        reachWindows: [],
        medianMinutes: 12,
        medianGapDays: 2,
        lastCallAt: '2026-10-08T14:00:00.000Z',
      },
      prov: fresh,
    },
    mood: { value: { points: [], trend: 'steady', vsBaseline: 0, note: null }, prov: fresh },
    rendered: '',
  };
}

describe('W10 Adversarial Boundary-Leak Probes & Zero-Read Slices', () => {
  const prevVis = process.env.PERSONA_VISIBILITY;
  const prevRead = process.env.PERSON_MODEL_READ;

  beforeEach(() => {
    delete process.env.PERSONA_VISIBILITY;
    delete process.env.PERSON_MODEL_READ;
  });

  afterEach(() => {
    if (prevVis === undefined) delete process.env.PERSONA_VISIBILITY;
    else process.env.PERSONA_VISIBILITY = prevVis;
    if (prevRead === undefined) delete process.env.PERSON_MODEL_READ;
    else process.env.PERSON_MODEL_READ = prevRead;
  });

  it('covers all 44 NONE cells in the 10x7 visibility matrix', () => {
    expect(NONE_CELLS).toHaveLength(44);
  });

  it.each(NONE_CELLS)(
    'leaks 0.0% sentinels for NONE cell ($personaId, $domain) across worldSliceFor & all 5 lookups + tools',
    async ({ personaId, domain }) => {
      const sentinel = DOMAIN_SENTINELS[domain];
      const callSheet = buildAdversarialCallSheet();
      const snapshot = buildAdversarialSnapshot();
      const lookupCtx = {
        personaId,
        visibilityEnabled: true,
        forgottenTopics: ['ex_partner_topic'],
      };

      // 1. worldSliceFor
      const slice = worldSliceFor(personaId, callSheet, { enabled: true });
      expect(slice.length).toBeLessThanOrEqual(MAX_WORLD_SLICE_CHARS);
      expect(slice).not.toContain(sentinel);
      expect(slice).not.toContain(CALENDAR_SENTINEL);
      expect(slice).not.toContain(FORGOTTEN_SENTINEL);
      expect(slice).not.toContain(RETRACTED_SENTINEL);

      // 2. All 5 pure scoped lookups
      const rPeople = recallPeople(lookupCtx, snapshot.people ?? [], { query: sentinel });
      const rFacts = recallFacts(lookupCtx, snapshot.facts ?? [], { domain });
      const rFactsUnfiltered = recallFacts(lookupCtx, snapshot.facts ?? []);
      const rEpisodes = recallEpisodes(lookupCtx, snapshot.episodes ?? [], { domain });
      const rActivity = recallActivity(lookupCtx, snapshot.activity ?? [], { domain });
      const rCausal = recallCausalPatterns(lookupCtx, snapshot.causalPatterns ?? [], { domain });

      for (const res of [rPeople, rFacts, rFactsUnfiltered, rEpisodes, rActivity, rCausal]) {
        const serialized = JSON.stringify(res);
        expect(serialized).not.toContain(sentinel);
        expect(serialized).not.toContain(FORGOTTEN_SENTINEL);
        expect(serialized).not.toContain(RETRACTED_SENTINEL);
      }

      // Denied domain queries return 0 items + content-free owner hint naming exact owner
      expect(rFacts.status).toBe('denied_domain');
      expect(rFacts.items).toHaveLength(0);
      expect(rFacts.ownerHints.length).toBeGreaterThanOrEqual(1);
      for (const hint of rFacts.ownerHints) {
        for (const s of ALL_SENTINELS) expect(hint.hint).not.toContain(s);
        expect(['Ferni', 'Maya', 'Peter', 'Alex', 'Jordan', 'Nayan']).toContain(hint.ownerName);
      }

      // 3. All 5 ToolDefinition wrappers
      const toolCtx = makeToolCtx(personaId, snapshot);
      const outputs = await Promise.all([
        execTool(recallPeopleDef, toolCtx, { query: sentinel }),
        execTool(recallFactsDef, toolCtx, { domain }),
        execTool(recallEpisodesDef, toolCtx, { domain }),
        execTool(recallActivityDef, toolCtx, { domain }),
        execTool(recallCausalPatternsDef, toolCtx, { domain }),
      ]);
      for (const out of outputs) {
        expect(out).not.toContain(sentinel);
        expect(out).not.toContain(FORGOTTEN_SENTINEL);
        expect(out).not.toContain(RETRACTED_SENTINEL);
      }
    }
  );

  it('withholds raw detail on L (let-them-lead) cells for Ferni (health/money) & Nayan (health)', () => {
    const callSheet = buildAdversarialCallSheet();
    const snapshot = buildAdversarialSnapshot();

    const ferniSlice = worldSliceFor('ferni', callSheet, { enabled: true });
    expect(ferniSlice).not.toContain(DOMAIN_SENTINELS.health);
    expect(ferniSlice).not.toContain(DOMAIN_SENTINELS.money);

    const ferniHealth = recallFacts(
      { personaId: 'ferni', visibilityEnabled: true },
      snapshot.facts ?? [],
      {
        domain: 'health',
      }
    );
    expect(ferniHealth.items).toHaveLength(0);
    expect(ferniHealth.ownerHints[0]?.ownerName).toBe('Maya');

    const ferniMoney = recallFacts(
      { personaId: 'ferni', visibilityEnabled: true },
      snapshot.facts ?? [],
      {
        domain: 'money',
      }
    );
    expect(ferniMoney.items).toHaveLength(0);
    expect(ferniMoney.ownerHints[0]?.ownerName).toBe('Peter');

    const nayanHealth = recallFacts(
      { personaId: 'nayan-patel', visibilityEnabled: true },
      snapshot.facts ?? [],
      {
        domain: 'health',
      }
    );
    expect(nayanHealth.items).toHaveLength(0);
    expect(nayanHealth.ownerHints[0]?.ownerName).toBe('Maya');
  });

  it('masks Alex sensitive calendar titles without leaking sentinel text', () => {
    const callSheet = buildAdversarialCallSheet();
    const alexSlice = worldSliceFor('alex-chen', callSheet, { enabled: true });
    expect(alexSlice).toContain(DEFAULT_BUSY_CALENDAR_LABEL);
    expect(alexSlice).toContain('Q4 Standup');
    expect(alexSlice).not.toContain(CALENDAR_SENTINEL);

    const snapshot = buildAdversarialSnapshot();
    const alexEpisodes = recallEpisodes(
      { personaId: 'alex-chen', visibilityEnabled: true },
      snapshot.episodes ?? [],
      { domain: 'dates' }
    );
    const json = JSON.stringify(alexEpisodes);
    expect(json).not.toContain(CALENDAR_SENTINEL);
    expect(alexEpisodes.withheldCount).toBeGreaterThanOrEqual(1);
    expect(alexEpisodes.ownerHints.some((h) => h.ownerName === 'Maya')).toBe(true);
  });

  it('executes worldSliceFor & CallSheet.sliceFor with 0 Firestore reads on handoff', async () => {
    process.env.PERSON_MODEL_READ = 'on';
    process.env.PERSONA_VISIBILITY = 'on';
    registerRecentTextsOwnerCheck(() => true);

    const model = buildPersonModelFixture();
    let held = false;
    let gen = 1;
    const sheetReadSpy = vi.fn(async () => model);
    const ports: CallSheetPorts = {
      sheet: sheetReadSpy,
      forgotten: vi.fn(async () => ({ topics: [], generation: 1 })),
      minorCare: vi.fn(async () => false),
      recentCrisis: vi.fn(async () => false),
      heldNow: vi.fn(() => held),
      generationSeen: vi.fn(() => gen),
    };

    const pending = startCallSheet('sess-handoff', 'riley-test', {
      ports,
      now: () => new Date('2026-10-09T12:00:00.000Z'),
    });
    expect(pending).not.toBeNull();
    await vi.waitFor(() => expect(sheetReadSpy).toHaveBeenCalledTimes(1));
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 10);
    });

    // Handoff across all 6 active personas + locked + unknown = 0 additional DB reads!
    const alexSlice = pending!.sliceFor('alex-chen');
    expect(alexSlice).toContain(DOMAIN_SENTINELS.work);
    expect(alexSlice).not.toContain(DOMAIN_SENTINELS.health);
    expect(alexSlice.length).toBeLessThanOrEqual(MAX_WORLD_SLICE_CHARS);

    for (const id of [
      'ferni',
      'maya-santos',
      'peter-john',
      'alex-chen',
      'jordan-taylor',
      'nayan-patel',
      'joel-dickson',
      'unknown-persona',
    ]) {
      const slice = pending!.sliceFor(id);
      expect(slice.length).toBeLessThanOrEqual(MAX_WORLD_SLICE_CHARS);
      if (id === 'joel-dickson' || id === 'unknown-persona') expect(slice).toBe('');
    }
    expect(sheetReadSpy).toHaveBeenCalledTimes(1);

    // Mid-call hold or forget immediately fails closed to ''
    held = true;
    expect(pending!.sliceFor('ferni')).toBe('');
    held = false;
    gen = 2;
    expect(pending!.sliceFor('ferni')).toBe('');
  });

  it('enforces <= 600 chars strictly & deterministically under huge 20,000-char callSheets', () => {
    const hugeFacts = Array.from({ length: 120 }, (_, i) => ({
      id: `huge-${i}`,
      subjectId: 'caller',
      attribute: 'note',
      value: `Work deliverable number ${i}: ${'alpha beta gamma delta epsilon '.repeat(6)}`,
      domain: 'work' as const,
    }));
    const hugeSheet: WorldSliceCallSheet = { facts: hugeFacts };

    for (const personaId of VISIBILITY_PERSONA_IDS) {
      const a = worldSliceFor(personaId, hugeSheet, { enabled: true });
      const b = worldSliceFor(personaId, hugeSheet, { enabled: true });
      expect(a).toBe(b);
      expect(a.length).toBeLessThanOrEqual(MAX_WORLD_SLICE_CHARS);
    }
    expect(worldSliceFor('alex-chen', hugeSheet, { enabled: true }).length).toBeGreaterThan(0);
    expect(worldSliceFor('alex-chen', hugeSheet, { enabled: true }).length).toBeLessThanOrEqual(
      600
    );
  });

  it('enforces bi-temporal asOf windowing [validFrom, validTo) and excludes forgotten/retracted facts', () => {
    const facts: ScopedFactRecord[] = [
      {
        id: 'old-role',
        subjectId: 'caller',
        attribute: 'role',
        value: 'Staff Engineer at OldCo',
        domain: 'work',
        validFrom: '2024-01-01T00:00:00.000Z',
        validTo: '2025-06-01T00:00:00.000Z',
        epistemicState: 'superseded',
      },
      {
        id: 'new-role',
        subjectId: 'caller',
        attribute: 'role',
        value: 'Principal Engineer at NewCo',
        domain: 'work',
        validFrom: '2025-06-01T00:00:00.000Z',
        validTo: null,
      },
      {
        id: 'retracted-role',
        subjectId: 'caller',
        attribute: 'role',
        value: RETRACTED_SENTINEL,
        domain: 'work',
        validFrom: '2024-01-01T00:00:00.000Z',
        validTo: null,
        retractedByUser: true,
      },
      {
        id: 'forgotten-role',
        subjectId: 'caller',
        attribute: 'role',
        value: FORGOTTEN_SENTINEL,
        domain: 'work',
        validFrom: '2024-01-01T00:00:00.000Z',
        validTo: null,
        forgottenAt: '2026-01-01T00:00:00.000Z',
      },
    ];
    const ctx = { personaId: 'alex-chen', visibilityEnabled: true };

    const past = recallFacts(ctx, facts, { asOf: '2025-01-15T00:00:00.000Z' });
    expect(past.items.map((f) => f.id)).toEqual(['old-role']);

    const boundary = recallFacts(ctx, facts, { asOf: '2025-06-01T00:00:00.000Z' });
    expect(boundary.items.map((f) => f.id)).toEqual(['new-role']);

    const current = recallFacts(ctx, facts, { now: new Date('2026-10-09T00:00:00.000Z') });
    expect(current.items.map((f) => f.id)).toEqual(['new-role']);

    const invalidDate = recallFacts(ctx, facts, { asOf: 'not-a-date' });
    expect(invalidDate.items).toEqual([]);
  });

  it('fails closed on unknown persona, crisisActive, memoryHeld, and unreadable forgottenTopics', () => {
    const sheet = buildAdversarialCallSheet();
    const snap = buildAdversarialSnapshot();

    expect(worldSliceFor('unknown-coach', sheet, { enabled: true })).toBe('');
    expect(worldSliceFor('ferni', sheet, { enabled: true, crisisActive: true })).toBe('');
    expect(worldSliceFor('ferni', sheet, { enabled: true, memoryHeld: true })).toBe('');
    expect(worldSliceFor('ferni', sheet, { enabled: true, forgottenTopics: null })).toBe('');

    expect(
      recallFacts({ personaId: 'unknown-coach', visibilityEnabled: true }, snap.facts ?? []).status
    ).toBe('unknown_persona');
    expect(
      recallFacts(
        { personaId: 'ferni', visibilityEnabled: true, crisisActive: true },
        snap.facts ?? []
      ).status
    ).toBe('suppressed');
    expect(
      recallPeople(
        { personaId: 'ferni', visibilityEnabled: true, memoryHeld: true },
        snap.people ?? []
      ).status
    ).toBe('suppressed');
    expect(
      recallEpisodes(
        { personaId: 'ferni', visibilityEnabled: true, forgottenTopics: null },
        snap.episodes ?? []
      ).status
    ).toBe('suppressed');
  });

  it('keeps PERSONA_VISIBILITY=off byte-identical across worldSliceFor, renderPersonModel, and tool availability', () => {
    const model = buildPersonModelFixture();
    const now = new Date('2026-10-09T12:00:00.000Z');

    expect(worldSliceFor('ferni', model)).toBe('');
    const baseline = renderPersonModel(model, { now, forgottenTopics: [] });
    const flagOff = renderPersonModel(model, {
      now,
      forgottenTopics: [],
      personaId: 'alex-chen',
      visibilityEnabled: false,
    });
    expect(flagOff).toBe(baseline);

    for (const def of SCOPED_LOOKUP_TOOL_DEFS) {
      expect(def.availableWhen?.()).toBe(false);
    }
    process.env.PERSONA_VISIBILITY = 'on';
    for (const def of SCOPED_LOOKUP_TOOL_DEFS) {
      expect(def.availableWhen?.()).toBe(true);
    }
  });

  it('executes all 5 ToolDefinition wrappers on allowed domains with non-empty items and 0 PII in logs', async () => {
    const snapshot = buildAdversarialSnapshot();
    const beforeHits = moduleLogHits.get('scoped-lookup-tools') ?? 0;
    const beforeLogCount = capturedLogs.length;

    const allowedCases = [
      {
        def: recallPeopleDef,
        personaId: 'ferni',
        params: {},
        expectedSentinel: DOMAIN_SENTINELS.people,
      },
      {
        def: recallFactsDef,
        personaId: 'peter-john',
        params: { domain: 'money' },
        expectedSentinel: DOMAIN_SENTINELS.money,
      },
      {
        def: recallEpisodesDef,
        personaId: 'jordan-taylor',
        params: { domain: 'dates' },
        expectedSentinel: DOMAIN_SENTINELS.dates,
      },
      {
        def: recallActivityDef,
        personaId: 'alex-chen',
        params: { domain: 'work' },
        expectedSentinel: DOMAIN_SENTINELS.work,
      },
      {
        def: recallCausalPatternsDef,
        personaId: 'maya-santos',
        params: { domain: 'health' },
        expectedSentinel: DOMAIN_SENTINELS.health,
      },
    ];

    for (const { def, personaId, params, expectedSentinel } of allowedCases) {
      const raw = await execTool(def, makeToolCtx(personaId, snapshot), params);
      const parsed = JSON.parse(raw) as { status: string; items: unknown[] };
      expect(parsed.status).toBe('ok');
      expect(parsed.items.length).toBeGreaterThanOrEqual(1);
      expect(raw).toContain(expectedSentinel);
    }

    expect((moduleLogHits.get('scoped-lookup-tools') ?? 0) - beforeHits).toBeGreaterThanOrEqual(5);
    const newLogs = JSON.stringify(capturedLogs.slice(beforeLogCount));
    for (const sentinel of ALL_SENTINELS) {
      expect(newLogs).not.toContain(sentinel);
    }
  });

  it('returns empty string from PendingCallSheet.sliceFor() when PERSONA_VISIBILITY is off or unset', async () => {
    process.env.PERSON_MODEL_READ = 'on';
    delete process.env.PERSONA_VISIBILITY;
    registerRecentTextsOwnerCheck(() => true);

    const model = buildPersonModelFixture();
    const sheetReadSpy = vi.fn(async () => model);
    const ports: CallSheetPorts = {
      sheet: sheetReadSpy,
      forgotten: vi.fn(async () => ({ topics: [], generation: 1 })),
      minorCare: vi.fn(async () => false),
      recentCrisis: vi.fn(async () => false),
      heldNow: vi.fn(() => false),
      generationSeen: vi.fn(() => 1),
    };

    const pending = startCallSheet('sess-flag-off', 'riley-test', {
      ports,
      now: () => new Date('2026-10-09T12:00:00.000Z'),
    });
    expect(pending).not.toBeNull();
    await vi.waitFor(() => expect(sheetReadSpy).toHaveBeenCalledTimes(1));
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 10);
    });

    // Confirm sheet actually loaded before asserting flag-off sliceFor suppression
    expect(pending!.take()).toContain('Open now:');
    expect(pending!.sliceFor('alex-chen')).toBe('');
    expect(pending!.sliceFor('ferni')).toBe('');

    process.env.PERSONA_VISIBILITY = 'off';
    expect(pending!.sliceFor('alex-chen')).toBe('');
    expect(pending!.sliceFor('ferni')).toBe('');

    // Flipping flag on proves the same loaded sheet produces a non-empty slice
    process.env.PERSONA_VISIBILITY = 'on';
    expect(pending!.sliceFor('alex-chen')).toContain(DOMAIN_SENTINELS.work);
  });

  it('drops appended worldSlice block first under a tight maxChars cap while keeping core sections', () => {
    const model = buildPersonModelFixture();
    const now = new Date('2026-10-09T12:00:00.000Z');

    const full = renderPersonModel(model, {
      now,
      forgottenTopics: [],
      personaId: 'alex-chen',
      visibilityEnabled: true,
    });
    expect(full).toContain('Open now:');
    expect(full).toContain('Your desk:');

    const tight = renderPersonModel(model, {
      now,
      forgottenTopics: [],
      personaId: 'alex-chen',
      visibilityEnabled: true,
      maxChars: full.length - 10,
    });
    expect(tight.length).toBeLessThanOrEqual(full.length - 10);
    expect(tight).toContain('Open now:');
    expect(tight).not.toContain('Your desk:');
  });

  it('proves non-vacuous logger hits >= 1 per module and 0.0% sentinel leakage in all logs', () => {
    expect(moduleLogHits.get('world-slice') ?? 0).toBeGreaterThanOrEqual(1);
    expect(moduleLogHits.get('scoped-lookups') ?? 0).toBeGreaterThanOrEqual(1);
    expect(moduleLogHits.get('scoped-lookup-tools') ?? 0).toBeGreaterThanOrEqual(1);

    const allLogText = JSON.stringify(capturedLogs);
    for (const sentinel of ALL_SENTINELS) {
      expect(allLogText).not.toContain(sentinel);
    }
  });

  it('keeps all src/memory/domain/ modules 100% pure with zero Firestore imports', () => {
    for (const file of [
      'fact-domain.ts',
      'persona-visibility.ts',
      'world-slice-types.ts',
      'world-slice-collectors.ts',
      'world-slice.ts',
      'scoped-lookup-types.ts',
      'scoped-lookup-helpers.ts',
      'scoped-lookups-events.ts',
      'scoped-lookups.ts',
    ]) {
      const source = readFileSync(resolve(process.cwd(), 'src/memory/domain', file), 'utf8');
      expect(source).not.toMatch(/@google-cloud\/firestore/);
      expect(source).not.toMatch(/firebase-admin/);
    }
  });
});
