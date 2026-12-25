/**
 * The call process installs the tool factory: loading job-executor (as the worker and every job
 * child do) is enough for every tool in the domains that build through `defineTool` to build as
 * a LiveKit function tool. With nothing installed, building one throws a clear error.
 */
import { llm } from '@livekit/agents';
import { describe, expect, it, vi } from 'vitest';

import { registerToolFactory } from '../../../tools/ports/tool-factory.js';
import type { ToolContext, ToolDefinition } from '../../../tools/registry/types.js';
import { definitions as ambientMode } from '../../../tools/domains/ambient-mode/index.js';
import { definitions as anger } from '../../../tools/domains/anger/index.js';
import { definitions as awareness } from '../../../tools/domains/awareness/index.js';
import { definitions as behavior } from '../../../tools/domains/behavior/index.js';
import { definitions as books } from '../../../tools/domains/books/index.js';
import { definitions as boundaries } from '../../../tools/domains/boundaries/index.js';
import { definitions as breakupRecovery } from '../../../tools/domains/breakup-recovery/index.js';
import { definitions as burnoutRecovery } from '../../../tools/domains/burnout-recovery/index.js';
import { definitions as cameo } from '../../../tools/domains/cameo/index.js';
import { definitions as career } from '../../../tools/domains/career/index.js';

vi.mock('../../voice-agent-entry/index.js', () => ({ runFullVoiceAgentEntry: vi.fn() }));

const MIGRATED: readonly ToolDefinition[] = [
  ...ambientMode,
  ...anger,
  ...awareness,
  ...behavior,
  ...books,
  ...boundaries,
  ...breakupRecovery,
  ...burnoutRecovery,
  ...cameo,
  ...career,
];

/** The 72 tools these 10 domains build on main, where each one called `llm.tool` directly. */
const MAIN_TOOL_NAMES = [
  'addToReadingList',
  'adjustPacing',
  'angerCoolDown',
  'angerInTheMoment',
  'assertNotAggressive',
  'assessBurnout',
  'assessCareerSatisfaction',
  'assessWorkBurnout',
  'boundariesForRecovery',
  'boundaryInventory',
  'burnoutRecoveryPlan',
  'burnoutWarningSigns',
  'checkCameoOpportunity',
  'chronicAnger',
  'clarifyCareerGoals',
  'completeCameo',
  'createLearningPath',
  'expandNetwork',
  'exploreGrowthAreas',
  'expressAngerHealthily',
  'expressPresence',
  'flagAngerPatternForMaya',
  'getAmbientContext',
  'getAmbientPreferences',
  'getBookDetails',
  'getBookRecommendations',
  'getConversationAwareness',
  'getCurrentContext',
  'getEnergyWaveAwareness',
  'getFullAmbientIntelligence',
  'getPopularBooks',
  'getProactiveInsights',
  'getReadingList',
  'getReadingStats',
  'getSeasonalAwareness',
  'getTodaySignificance',
  'getUserContext',
  'grievingRelationship',
  'healFromBoundaryViolation',
  'holdSpace',
  'identifyAngerTriggers',
  'identifyBoundaryNeeds',
  'inviteCameo',
  'maintainBoundary',
  'markBookRead',
  'noContact',
  'planCareerTransition',
  'practiceInterview',
  'prepareSTARStories',
  'processBreakup',
  'processing',
  'rebuildIdentity',
  'recoverFromPeoplePleasing',
  'rediscoverSelf',
  'removeFromReadingList',
  'repairAfterAnger',
  'researchSalary',
  'restAsSkill',
  'rolePlayNegotiation',
  'sayNoWithGrace',
  'searchBooks',
  'setBoundary',
  'setQuietHours',
  'setWorkBoundary',
  'shareAngerInsightWithNayan',
  'shiftMode',
  'suggestJobSearchStrategy',
  'suggestNudge',
  'toggleAmbientMode',
  'trackJobApplication',
  'understandAnger',
  'updateReadingProgress',
];

const ctx = {
  userId: 'test-user',
  sessionId: 'test-session',
  agentId: 'ferni',
  agentDisplayName: 'Ferni',
} as ToolContext;

describe('tool factory installed by the call process', () => {
  it('refuses to build a domain tool when no factory is installed', () => {
    registerToolFactory(null);
    expect(() => career[0].create(ctx)).toThrow(
      /ToolFactory port is not installed: call installLiveKitToolFactory\(\)/
    );
  });

  it('loading job-executor builds every tool in the 10 domains, with main names and count', async () => {
    registerToolFactory(null);
    expect(() => career[0].create(ctx)).toThrow(/not installed/);

    await import('../job-executor.js');

    const built = Object.fromEntries(MIGRATED.map((def) => [def.id, def.create(ctx)]));
    expect(Object.keys(built).sort()).toEqual([...MAIN_TOOL_NAMES].sort());
    expect(Object.keys(built)).toHaveLength(MAIN_TOOL_NAMES.length);
    for (const [name, tool] of Object.entries(built)) {
      expect(llm.isTool(tool) && !llm.isProviderTool(tool), name).toBe(true);
    }
    expect(() => new llm.ToolContext(built as never)).not.toThrow();
  });
});
