/**
 * Cost pages read the finops FinOpsSnapshot.
 *
 * GET /api/observability/cost returns finops.getSnapshot(), and GET /api/observability
 * nests the same snapshot under `cost`. Both pages read it from plain inline JS, so no type
 * check sees a renamed or removed field: the page just shows $0 or "undefined".
 * The census reads every field the pages touch and checks it against the declared type.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { JSDOM, VirtualConsole } from 'jsdom';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';

const publicDir = join(__dirname, '..', 'public');
const finopsPath = join(__dirname, '../../../src/services/observability/finops.ts');

/** Field name → its own declared fields when it is an object, else null. */
type Fields = Map<string, Fields | null>;

function declaredSnapshotFields(): Fields {
  const text = readFileSync(finopsPath, 'utf8');
  const source = ts.createSourceFile(finopsPath, text, ts.ScriptTarget.Latest, true);
  const interfaces = new Map<string, ts.InterfaceDeclaration>();
  source.forEachChild((node) => {
    if (ts.isInterfaceDeclaration(node)) interfaces.set(node.name.text, node);
  });
  const fieldsOf = (members: ts.NodeArray<ts.TypeElement>): Fields => {
    const fields: Fields = new Map();
    for (const member of members) {
      if (!ts.isPropertySignature(member) || !member.type) continue;
      const type = member.type;
      const referenced =
        ts.isTypeReferenceNode(type) && ts.isIdentifier(type.typeName)
          ? interfaces.get(type.typeName.text)
          : undefined;
      let nested: Fields | null = null;
      if (ts.isTypeLiteralNode(type)) nested = fieldsOf(type.members);
      else if (referenced) nested = fieldsOf(referenced.members);
      fields.set(member.name.getText(source), nested);
    }
    return fields;
  };
  const snapshot = interfaces.get('FinOpsSnapshot');
  if (!snapshot) throw new Error(`FinOpsSnapshot not found in ${finopsPath}`);
  return fieldsOf(snapshot.members);
}

/** Every `<prefix>.a` or `<prefix>?.a?.b` read in the page, as 'a' or 'a.b'. */
function snapshotReads(file: string, prefix: string): string[] {
  const html = readFileSync(join(publicDir, file), 'utf8');
  const pattern = new RegExp(`\\b${prefix}\\??\\.(\\w+)(?:\\??\\.(\\w+))?`, 'g');
  return [...html.matchAll(pattern)].map(([, field, sub]) => (sub ? `${field}.${sub}` : field));
}

function undeclared(reads: string[], fields: Fields): string[] {
  const unique = [...new Set(reads)];
  return unique.filter((read) => {
    const [field, sub] = read.split('.');
    if (!fields.has(field)) return true;
    const nested = fields.get(field);
    return Boolean(sub && nested && !nested.has(sub));
  });
}

/** A full FinOpsSnapshot with values distinct enough to find in the rendered text. */
const snapshot = {
  timestamp: 1734256800000,
  activeSessionCount: 3,
  currentBurnRatePerHour: 0.42,
  costLast24h: 10.08,
  costThisMonth: 45.23,
  projectedMonthCost: 96.92,
  avgCostPerConversation: 0.12,
  avgCostPerFreeUser: 0.34,
  avgCostPerPaidUser: 0.9,
  avgRevenuePerPaidUser: 10,
  grossMargin: 0.84,
  contributionMargin: 234.77,
  costByTier: {
    free: { cost: 20.1, sessions: 180, users: 60 },
    friend: { cost: 15, sessions: 120, users: 20 },
    partner: { cost: 10.13, sessions: 70, users: 8 },
  },
  costByService: { llm: 32.5, tts: 8.2, stt: 3.15, livekit: 1, infra: 0.38 },
  projectedBreakeven: null,
  monthlyRecurringRevenue: 280,
  runwayMonths: null,
  ltvCac: {},
  unitEconomics: {},
  powerUsers: [],
  freeTierCostPercent: 44.4,
  alerts: [],
};

/** Runs the page's own script against a stubbed fetch; returns body text and console errors. */
async function renderPage(file: string, body: unknown, ready: string) {
  const errors: string[] = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('error', (...args: unknown[]) => errors.push(args.map(String).join(' ')));
  virtualConsole.on('jsdomError', (error: Error) => errors.push(error.message));
  const dom = new JSDOM(readFileSync(join(publicDir, file), 'utf8'), {
    url: 'http://localhost/',
    runScripts: 'dangerously',
    virtualConsole,
    beforeParse(window) {
      window.fetch = (async () => ({
        ok: true,
        json: async () => body,
      })) as unknown as typeof fetch;
    },
  });
  try {
    await vi.waitFor(() => {
      if (!dom.window.document.querySelector(ready)) throw new Error(`${file} did not render`);
    });
    return { text: dom.window.document.body.textContent ?? '', errors };
  } finally {
    dom.window.close();
  }
}

describe('observability cost pages read FinOpsSnapshot', () => {
  const fields = declaredSnapshotFields();

  it('the stub is a whole FinOpsSnapshot', () => {
    expect(Object.keys(snapshot).sort()).toEqual([...fields.keys()].sort());
  });

  it('cost-dashboard.html reads only declared fields', () => {
    const reads = snapshotReads('cost-dashboard.html', 'data');
    expect(reads.length).toBeGreaterThan(0);
    expect(undeclared(reads, fields)).toEqual([]);
  });

  it('observability-hub.html reads only declared cost fields', () => {
    const reads = snapshotReads('observability-hub.html', 'data\\??\\.cost');
    expect(reads.length).toBeGreaterThan(0);
    expect(undeclared(reads, fields)).toEqual([]);
  });

  it('cost-dashboard.html renders the snapshot without undefined, NaN or console errors', async () => {
    const { text, errors } = await renderPage('cost-dashboard.html', snapshot, '.cost-hero');
    expect(errors).toEqual([]);
    expect(text).not.toMatch(/undefined|NaN/);
    for (const shown of ['$45.23', '$0.420', '$10.08', '$96.92', '$0.120', '$32.50', '$0.380']) {
      expect(text).toContain(shown);
    }
  });

  it('observability-hub.html renders the cost card without undefined, NaN or console errors', async () => {
    const health = { llmHealth: 90, connectionHealth: 90, uxHealth: 90, memoryHealth: 90 };
    const hub = {
      ...health,
      overallHealth: 90,
      costHealth: 90,
      errorHealth: 90,
      personaHealth: 90,
      criticalAlerts: 0,
      warningAlerts: 0,
      alerts: [],
      cost: snapshot,
    };
    const { text, errors } = await renderPage('observability-hub.html', hub, '.health-hero');
    expect(errors).toEqual([]);
    expect(text).not.toMatch(/undefined|NaN/);
    for (const shown of ['$0.4200', '$45.2300', '$0.1200', '$96.9200']) {
      expect(text).toContain(shown);
    }
  });
});
