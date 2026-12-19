import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ExplainedMemory, MemoryItem } from '../../../memory/index.js';
import { getLearningEngine } from '../../../memory/learning-engine.js';
import { getMemoryGraph, type MemoryLink } from '../../../memory/memory-graph.js';
import { loadFrontierMemoryBoosts } from '../../intelligence/frontier-memory-reranker.js';
import { ProactiveMemorySurfacingService } from '../../intelligence/proactive-memory-surfacing.js';
import { cadenceHold, engagementLevel } from '../outreach-cadence.js';

function makeLink(
  id: string,
  sourceMemoryId: string,
  targetMemoryId: string,
  strength: number
): MemoryLink {
  const now = new Date();
  return {
    id,
    sourceMemoryId,
    targetMemoryId,
    linkType: 'topic',
    strength,
    metadata: { createdAt: now, lastActivated: now, activationCount: 1 },
  };
}

function makeExplained(
  id: string,
  connectionStrength: 'strong' | 'moderate' | 'subtle',
  connectionType: ExplainedMemory['connectionType']
): ExplainedMemory {
  const item = {
    id,
    userId: 'u-wire2',
    content: `Memory ${id}`,
    summary: `Summary ${id}`,
    category: 'work',
    importance: 0.6,
    createdAt: new Date(),
  } as unknown as MemoryItem;
  return {
    item,
    score: 0.6,
    scoreBreakdown: {},
    reason: 'test',
    naturalExplanation: `Linked ${id}`,
    suggestedReference: `Remember ${id}`,
    connectionType,
    connectionStrength,
  } as unknown as ExplainedMemory;
}

describe('Wire 2 — Live Memory Reranking & Causal Outreach Restraint', () => {
  afterEach(() => {
    delete process.env.FRONTIER_LIVE_MEMORY_OUTREACH;
    vi.restoreAllMocks();
  });

  it('keeps cadenceHold byte-identical when FRONTIER_LIVE_MEMORY_OUTREACH is off', () => {
    const now = Date.now();
    // Exact bogle_users doc shape passed by automated-scheduler.ts
    const fatiguedDoc = {
      lastContact: new Date(now - 12 * 86_400_000).toISOString(),
      lastOutreachDate: new Date(now - 5 * 86_400_000).toISOString(),
      outreachUnanswered: 2,
      totalConversations: 4,
    };
    const level = engagementLevel(fatiguedDoc, now);
    expect(level).toBe('low');
    expect(cadenceHold(fatiguedDoc, level, now, {})).toBeNull();
  });

  it('holds back proactive outreach on real bogle_users fatigue signals while allowing active engaged users', () => {
    const env = { FRONTIER_LIVE_MEMORY_OUTREACH: 'on' };
    const now = Date.now();
    // Exact production bogle_users document shapes (no synthetic stress/energy fields)
    const fatiguedDoc = {
      lastContact: new Date(now - 12 * 86_400_000).toISOString(),
      lastOutreachDate: new Date(now - 5 * 86_400_000).toISOString(),
      outreachUnanswered: 2,
      totalConversations: 4,
    };
    const engagedDoc = {
      lastContact: new Date(now - 1 * 86_400_000).toISOString(),
      lastOutreachDate: new Date(now - 3 * 86_400_000).toISOString(),
      outreachUnanswered: 0,
      totalConversations: 18,
    };

    expect(cadenceHold(fatiguedDoc, engagementLevel(fatiguedDoc, now), now, env)).toBe(
      'Causal restraint hold (unanswered/disengagement fatigue)'
    );
    expect(cadenceHold(engagedDoc, engagementLevel(engagedDoc, now), now, env)).toBeNull();
  });

  it('keeps seed candidate boost strictly equal to 1 and boosts only linked non-seed candidates', async () => {
    const links: MemoryLink[] = [
      makeLink('e1', 'mem-seed', 'mem-bridge', 0.9),
      makeLink('e2', 'mem-bridge', 'mem-2hop', 0.9),
    ];
    const memories = [
      {
        item: { id: 'mem-seed' },
        connectionStrength: 'strong' as const,
        connectionType: 'milestone',
      },
      {
        item: { id: 'mem-unlinked-milestone' },
        connectionStrength: 'moderate' as const,
        connectionType: 'milestone',
      },
      {
        item: { id: 'mem-2hop' },
        connectionStrength: 'moderate' as const,
        connectionType: 'topic_match',
      },
    ];

    expect(await loadFrontierMemoryBoosts(async () => links, ['mem-seed'], memories)).toBeNull();

    process.env.FRONTIER_LIVE_MEMORY_OUTREACH = 'on';
    const boosts = await loadFrontierMemoryBoosts(async () => links, ['mem-seed'], memories);
    // Seed candidate never self-boosts (even with milestone connectionType)
    expect(boosts?.get('mem-seed')).toBe(1);
    // Unlinked candidate gets zero surprise boost when activationEnergy is 0
    expect(boosts?.get('mem-unlinked-milestone')).toBe(1);
    // 2-hop linked candidate receives spreading-activation boost > 1
    expect(boosts?.get('mem-2hop')).toBeGreaterThan(1);
    expect(boosts?.get('mem-2hop')).toBeLessThanOrEqual(1.65);
  });

  it('selectBestMemory promotes a 2-hop memory_links candidate when flag is on and not when off or unlinked', async () => {
    const links: MemoryLink[] = [
      makeLink('l1', 'mem-anchor', 'mem-bridge', 0.92),
      makeLink('l2', 'mem-bridge', 'mem-linked-2hop', 0.92),
    ];
    vi.spyOn(getLearningEngine(), 'getThresholds').mockResolvedValue({
      minConfidence: 0.4,
    } as never);
    const linksSpy = vi.spyOn(getMemoryGraph(), 'getLinks').mockResolvedValue(links);

    const svc = new ProactiveMemorySurfacingService() as unknown as {
      selectBestMemory: (
        ctx: {
          userId: string;
          currentInput: string;
          personaId: string;
          turnNumber: number;
          sessionId: string;
        },
        memories: ExplainedMemory[]
      ) => Promise<ExplainedMemory | null>;
    };
    const ctx = {
      userId: 'u-wire2',
      currentInput: 'thinking about the roadmap',
      personaId: 'ferni',
      turnNumber: 4,
      sessionId: 'sess-wire2-select-best',
    };
    // Both candidates share identical strength and connectionType so only
    // spreading activation over memory_links can break the tie.
    const candidates = [
      makeExplained('mem-anchor', 'moderate', 'topic_match'),
      makeExplained('mem-linked-2hop', 'moderate', 'topic_match'),
    ];

    // 1. Flag OFF -> tie goes to first candidate (mem-anchor)
    const offPick = await svc.selectBestMemory(ctx, candidates);
    expect(offPick?.item.id).toBe('mem-anchor');

    // 2. Flag ON with 2-hop links -> mem-anchor seeds the graph (boost=1),
    //    mem-linked-2hop activates over memory_links and wins.
    process.env.FRONTIER_LIVE_MEMORY_OUTREACH = 'on';
    const onPick = await svc.selectBestMemory(ctx, candidates);
    expect(onPick?.item.id).toBe('mem-linked-2hop');

    // 3. Flag ON with zero links (activationEnergy=0) -> falls back to mem-anchor
    linksSpy.mockResolvedValueOnce([]);
    const unlinkedPick = await svc.selectBestMemory(ctx, candidates);
    expect(unlinkedPick?.item.id).toBe('mem-anchor');
  });
});
