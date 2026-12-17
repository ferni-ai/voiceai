import { beforeEach, describe, expect, it, vi } from 'vitest';

const logRecords = new Map<string, Array<{ level: string; args: unknown[] }>>();

vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
  return {
    ...actual,
    createLogger: (ctx: string | { module?: string }) => {
      const mod = typeof ctx === 'string' ? ctx : (ctx.module ?? 'unknown');
      const push =
        (level: string) =>
        (...args: unknown[]) => {
          const list = logRecords.get(mod) ?? [];
          list.push({ level, args });
          logRecords.set(mod, list);
        };
      return {
        debug: push('debug'),
        info: push('info'),
        warn: push('warn'),
        error: push('error'),
      };
    },
  };
});

import { llm } from '@livekit/agents';
import { composeAgentInstructions } from '../../multi-agent/agent-instructions.js';
import { TURN_CONTEXT_HEADER } from '../../multi-agent/turn-context-header.js';
import { warmPromptCache } from '../cache-warm.js';
import { DeclarationCache } from '../gemini-declarations.js';
import {
  assembleCacheStablePrompt,
  cacheWarmPrimaryEnabled,
  canonicalizeDeclarations,
  computePrefixFingerprint,
  findVolatileTokens,
  splitStablePrefixAndVolatileSuffix,
  type PrefixToolDeclaration,
} from '../prefix-cache.js';

const PII_CANARIES = [
  'elena.vance@example.test',
  '555-019-4821',
  'Elena Vance',
  '42 Maple Crest Way',
];

function buildToolSet(count: number, shuffle: boolean): PrefixToolDeclaration[] {
  const list: PrefixToolDeclaration[] = [];
  for (let i = 0; i < count; i++) {
    const name =
      i === 0 ? 'playMusic' : i === 1 ? 'getWeather' : `domainTool_${String(i).padStart(2, '0')}`;
    list.push({
      name,
      description: `Execute ${name} safely.`,
      parameters:
        shuffle && i % 2 === 0
          ? {
              required: ['query'],
              properties: { zLimit: { type: 'number' }, aQuery: { type: 'string' } },
              type: 'object',
            }
          : {
              type: 'object',
              properties: { aQuery: { type: 'string' }, zLimit: { type: 'number' } },
              required: ['query'],
            },
    });
  }
  return shuffle ? [...list].reverse() : list;
}

class WarmTestStream extends llm.LLMStream {
  constructor(owner: llm.LLM, opts: Parameters<llm.LLM['chat']>[0]) {
    super(owner, { chatCtx: opts.chatCtx, toolCtx: opts.toolCtx, connOptions: opts.connOptions! });
  }
  protected async run(): Promise<void> {
    this.queue.put({ id: 'warm-1', delta: { role: 'assistant', content: 'ok' } });
  }
}

class WarmTestLLM extends llm.LLM {
  label(): string {
    return 'gemini-vertex-test';
  }
  chat(opts: Parameters<llm.LLM['chat']>[0]): llm.LLMStream {
    return new WarmTestStream(this, opts);
  }
}

describe('Cache-stable prompt & tool prefix ordering (CACHE_WARM_PRIMARY)', () => {
  beforeEach(() => {
    logRecords.clear();
  });

  it('is flag-off byte-identical for composeAgentInstructions and DeclarationCache', () => {
    const persona =
      'You are Ferni.\n\n## Current Date & Time\nToday is Wednesday, Dec 9, 2026 at 7:30 PM EST.';
    const base = 'Speak warmly and concisely.';
    const offEnv = { CACHE_WARM_PRIMARY: 'off', GEMINI_CONTEXT_CACHE: 'off' };
    expect(cacheWarmPrimaryEnabled(offEnv)).toBe(false);
    expect(
      composeAgentInstructions(
        persona,
        base,
        { modelInstructionsInAgentPrompt: true },
        { env: offEnv }
      )
    ).toBe(`${base}\n\n---\n\n${persona}`);

    const cache = new DeclarationCache((toolCtx) =>
      llm.sortedToolEntries(toolCtx).map(([name, t]) => ({ name, description: t.description }))
    );
    const ctx = new llm.ToolContext({
      zetaTool: llm.tool({ description: 'Zeta', execute: async () => 'ok' }),
      playMusic: llm.tool({ description: 'Music', execute: async () => 'ok' }),
    });
    const offDecls = cache.declarationsFor(ctx, offEnv);
    const onDecls = cache.declarationsFor(ctx, { CACHE_WARM_PRIMARY: 'on' });
    // Flag off preserves default sorted order; flag on pins essential tool playMusic first.
    expect(offDecls.map((d) => d.name)).toEqual(['playMusic', 'zetaTool']);
    expect(onDecls.map((d) => d.name)).toEqual(['playMusic', 'zetaTool']);
    const ctx2 = new llm.ToolContext({
      alphaTool: llm.tool({ description: 'Alpha', execute: async () => 'ok' }),
      playMusic: llm.tool({ description: 'Music', execute: async () => 'ok' }),
    });
    expect(cache.declarationsFor(ctx2, offEnv).map((d) => d.name)).toEqual([
      'alphaTool',
      'playMusic',
    ]);
    expect(cache.declarationsFor(ctx2, { CACHE_WARM_PRIMARY: 'on' }).map((d) => d.name)).toEqual([
      'playMusic',
      'alphaTool',
    ]);
  });

  it('separates immutable static prefix from volatile timestamps, turn IDs, and UUIDs with zero volatile tokens in prefix', () => {
    const promptWithVolatile = [
      'You are Ferni, a warm voice coach.',
      'Always listen before advising.',
      '',
      '## Current Date & Time',
      'Timestamp: 2026-12-09T19:42:11.204Z (epoch 1796845331204)',
      'Local clock: 7:42 PM',
      '',
      '## Turn State',
      'turn_id=trn_9a8b7c6d session_id=sess-4411 uuid=550e8400-e29b-41d4-a716-446655440000',
      'live_ttfb_ms=215',
      '',
      `${TURN_CONTEXT_HEADER} Caller Elena Vance (elena.vance@example.test, 555-019-4821) at 42 Maple Crest Way.`,
    ].join('\n');

    const { staticPrefix, volatileSuffix } = splitStablePrefixAndVolatileSuffix(promptWithVolatile);
    expect(findVolatileTokens(staticPrefix)).toEqual([]);
    expect(staticPrefix).toContain('You are Ferni, a warm voice coach.');
    expect(volatileSuffix).toContain('2026-12-09T19:42:11.204Z');
    expect(volatileSuffix).toContain('550e8400-e29b-41d4-a716-446655440000');

    const assembled = assembleCacheStablePrompt(promptWithVolatile, 'Keep replies crisp.');
    expect(findVolatileTokens(assembled.staticPrefix)).toEqual([]);
    expect(assembled.prompt.startsWith(assembled.staticPrefix)).toBe(true);
    expect(assembled.prompt.indexOf('Keep replies crisp.')).toBeLessThan(
      assembled.prompt.indexOf('2026-12-09T19:42:11.204Z')
    );

    const composed = composeAgentInstructions(
      promptWithVolatile,
      'Keep replies crisp.',
      { modelInstructionsInAgentPrompt: true },
      { env: { CACHE_WARM_PRIMARY: 'on' } }
    );
    expect(composed.startsWith(assembled.staticPrefix)).toBe(true);
  });

  it('canonicalizes 80 tool schemas deterministically and achieves >90% shared prefix across turns', () => {
    const stableBody = Array.from(
      { length: 40 },
      (_, i) =>
        `Core coaching guideline #${i + 1}: respond naturally, clearly, and compassionately.`
    ).join('\n');

    const turn1Prompt = `${stableBody}\n\n## Current Date & Time\n2026-12-09T19:40:00.000Z\nturn_id=turn-001`;
    const turn2Prompt = `${stableBody}\n\n## Current Date & Time\n2026-12-09T19:41:15.512Z\nturn_id=turn-002`;

    const a1 = assembleCacheStablePrompt(turn1Prompt, 'Base voice rules.');
    const a2 = assembleCacheStablePrompt(turn2Prompt, 'Base voice rules.');
    expect(a1.staticPrefix).toBe(a2.staticPrefix);

    const toolsA = canonicalizeDeclarations(buildToolSet(80, false));
    const toolsB = canonicalizeDeclarations(buildToolSet(80, true));
    expect(toolsA).toEqual(toolsB);
    // Real essential tools pinned lexicographically ahead of non-essential domain tools.
    expect(toolsA[0].name).toBe('getWeather');
    expect(toolsA[1].name).toBe('playMusic');

    const fp1 = computePrefixFingerprint({ staticPrefix: a1.staticPrefix, declarations: toolsA });
    const fp2 = computePrefixFingerprint({ staticPrefix: a2.staticPrefix, declarations: toolsB });
    expect(fp1.prefixSha256).toBe(fp2.prefixSha256);
    expect(fp1.toolsSha256).toBe(fp2.toolsSha256);
    expect(fp1.volatileTokensInPrefix).toBe(0);

    const sharedBytes = a1.staticPrefix.length + JSON.stringify(toolsA).length;
    const totalBytes = a2.prompt.length + JSON.stringify(toolsB).length;
    expect(sharedBytes / totalBytes).toBeGreaterThan(0.9);
  });

  it('logs zero PII across PrefixCache and CacheWarm logger modules', async () => {
    const noisyPrompt = [
      'You are Ferni.',
      '## Who You Are Talking To',
      'Caller: Elena Vance, email elena.vance@example.test, phone 555-019-4821, 42 Maple Crest Way.',
      '## Current Date & Time',
      '2026-12-09T19:45:00.000Z turn_id=trn-999',
    ].join('\n');
    splitStablePrefixAndVolatileSuffix(noisyPrompt);

    const chatCtx = new llm.ChatContext();
    chatCtx.addMessage({ role: 'system', content: noisyPrompt });
    const fakeSession = {
      llm: new WarmTestLLM(),
      currentAgent: {
        chatCtx,
        toolCtx: new llm.ToolContext({
          getWeather: llm.tool({ description: 'Weather', execute: async () => 'sunny' }),
        }),
      },
    };
    await warmPromptCache(fakeSession, {
      CASCADE_CACHE_WARM: 'on',
      CACHE_WARM_PRIMARY: 'on',
    });

    expect(JSON.stringify(logRecords.get('CacheWarm'))).toContain('prefixKey');
    for (const mod of ['PrefixCache', 'CacheWarm']) {
      const hits = logRecords.get(mod) ?? [];
      expect(hits.length).toBeGreaterThanOrEqual(1);
      const serialized = JSON.stringify(hits);
      for (const pii of PII_CANARIES) {
        expect(serialized).not.toContain(pii);
      }
    }
  });

  it('keeps per-caller city, recent texts, call-sheet notes, and --- dividers out of staticPrefix across callers', () => {
    const sharedCore = 'You are Ferni, a warm voice companion.\nAlways stay grounded and concise.';
    const callerA = [
      sharedCore,
      '## Current Date & Time',
      'Saturday evening, Dec 12',
      '---',
      '## Where They Are',
      'Austin, TX',
      '## Texts you sent them before this call',
      'Sent reminder about dentist.',
      '---',
      '## Your Notes On This Caller',
      'Training for a half marathon in spring.',
    ].join('\n\n');
    const callerB = [
      sharedCore,
      '## Current Date & Time',
      'Sunday morning, Dec 13',
      '---',
      '## Where They Are',
      'Seattle, WA',
      '## Texts you sent them before this call',
      'Checked in on mom.',
      '---',
      '## Your Notes On This Caller',
      'Starting a new pottery studio.',
    ].join('\n\n');

    const splitA = splitStablePrefixAndVolatileSuffix(callerA);
    const splitB = splitStablePrefixAndVolatileSuffix(callerB);

    expect(splitA.staticPrefix).toBe(sharedCore);
    expect(splitB.staticPrefix).toBe(sharedCore);
    expect(splitA.volatileSuffix).toContain('Austin, TX');
    expect(splitA.volatileSuffix).toContain('Training for a half marathon');
    expect(splitB.volatileSuffix).toContain('Seattle, WA');
    expect(splitB.volatileSuffix).toContain('pottery studio');

    const fpA = computePrefixFingerprint({ staticPrefix: splitA.staticPrefix, declarations: [] });
    const fpB = computePrefixFingerprint({ staticPrefix: splitB.staticPrefix, declarations: [] });
    expect(fpA.prefixSha256).toBe(fpB.prefixSha256);
  });

  it('canonicalizes parametersJsonSchema recursively for key-order invariance in declarations and fingerprints', () => {
    const declsA: PrefixToolDeclaration[] = [
      {
        name: 'searchCalendar',
        description: 'Search upcoming events',
        parametersJsonSchema: {
          required: ['startDate'],
          properties: {
            maxResults: { minimum: 1, type: 'integer' },
            startDate: { description: 'ISO date', type: 'string' },
            filters: {
              items: {
                properties: { zTag: { type: 'string' }, aKind: { type: 'string' } },
                type: 'object',
              },
              type: 'array',
            },
          },
          type: 'object',
        },
      },
      {
        name: 'getWeather',
        description: 'Check local forecast',
        parametersJsonSchema: {
          type: 'object',
          properties: { units: { type: 'string' }, city: { type: 'string' } },
        },
      },
    ];
    const declsB: PrefixToolDeclaration[] = [
      {
        name: 'getWeather',
        description: 'Check local forecast',
        parametersJsonSchema: {
          properties: { city: { type: 'string' }, units: { type: 'string' } },
          type: 'object',
        },
      },
      {
        name: 'searchCalendar',
        description: 'Search upcoming events',
        parametersJsonSchema: {
          type: 'object',
          properties: {
            filters: {
              type: 'array',
              items: {
                type: 'object',
                properties: { aKind: { type: 'string' }, zTag: { type: 'string' } },
              },
            },
            startDate: { type: 'string', description: 'ISO date' },
            maxResults: { type: 'integer', minimum: 1 },
          },
          required: ['startDate'],
        },
      },
    ];
    const canonA = canonicalizeDeclarations(declsA);
    const canonB = canonicalizeDeclarations(declsB);
    expect(JSON.stringify(canonA)).toBe(JSON.stringify(canonB));
    expect(canonA.map((d) => d.name)).toEqual(['getWeather', 'searchCalendar']);
    const fpA = computePrefixFingerprint({ staticPrefix: 'You are Ferni.', declarations: declsA });
    const fpB = computePrefixFingerprint({ staticPrefix: 'You are Ferni.', declarations: declsB });
    expect(fpA.toolsSha256).toBe(fpB.toolsSha256);
    expect(fpA.prefixSha256).toBe(fpB.prefixSha256);
  });
});
