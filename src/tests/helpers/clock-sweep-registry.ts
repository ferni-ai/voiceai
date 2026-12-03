/**
 * The clock readers that take no arguments (findClockReaders, synchronous, none required), each
 * swept by src/utils/__tests__/clock-sweep.test.ts or listed with why not. The census
 * (src/tests/__tests__/clock-census.test.ts) fails when one is on neither list, so a new reader is
 * swept the day it lands. Readers that take arguments are swept in follow-ups (#4647).
 */
import type { ClockOracle } from './clock-sweep.js';

export interface SweptReader {
  load: () => Promise<Record<string, unknown>>;
  /** 'wall' unless the code is pinned to one zone on purpose. */
  oracle?: ClockOracle;
}

export const SWEPT: Record<string, SweptReader> = {
  'src/agents/realtime/emotion-event-dispatcher.ts#getTimeContext': {
    load: () => import('../../agents/realtime/emotion-event-dispatcher.js'),
  },
  'src/agents/shared/types.ts#getDayContext': {
    load: () => import('../../agents/shared/types.js'),
  },
  // Pinned to one zone on purpose: the UTC day, shared with the practice view.
  'src/api/routes/practice-intentions.ts#dayKey': {
    load: () => import('../../api/routes/practice-intentions.js'),
    oracle: 'instant',
  },
  'src/audio/music-humanization.ts#getTimeOfDay': {
    load: () => import('../../audio/music-humanization.js'),
  },
  'src/conversation/humanization/voice-pattern-learning.ts#getCurrentTimeOfDay': {
    load: () => import('../../conversation/humanization/voice-pattern-learning.js'),
  },
  'src/conversation/superhuman/late-night-warmth.ts#getLateNightContext': {
    load: () => import('../../conversation/superhuman/late-night-warmth.js'),
  },
  'src/i18n/formatters/date.ts#getTimeOfDay': {
    load: () => import('../../i18n/formatters/date.js'),
  },
  'src/intelligence/context-builders/personas/alex-communication-insights/data-fetchers.ts#getTimeOfDayContext':
    {
      load: () =>
        import('../../intelligence/context-builders/personas/alex-communication-insights/data-fetchers.js'),
    },
  'src/intelligence/context-builders/personas/persona-mood.ts#getMoodContext': {
    load: () => import('../../intelligence/context-builders/personas/persona-mood.js'),
  },
  'src/intelligence/patterns/temporal-patterns.ts#getTemporalContext': {
    load: () => import('../../intelligence/patterns/temporal-patterns.js'),
  },
  'src/intelligence/processing-intelligence.ts#getThinkingProcessing': {
    load: () => import('../../intelligence/processing-intelligence.js'),
  },
  'src/memory/retrieval/predictive-cache-warming.ts#detectTimeSignals': {
    load: () => import('../../memory/retrieval/predictive-cache-warming.js'),
  },
  'src/personas/behaviors.ts#getDayContext': { load: () => import('../../personas/behaviors.js') },
  'src/personas/behaviors.ts#getSeasonalContext': {
    load: () => import('../../personas/behaviors.js'),
  },
  'src/personas/behaviors.ts#getTimeContext': { load: () => import('../../personas/behaviors.js') },
  'src/services/intelligence/cultural-awareness.ts#getUpcomingHolidayMention': {
    load: () => import('../../services/intelligence/cultural-awareness.js'),
  },
  'src/services/intelligence/cultural-awareness.ts#isFinanciallyRelevantDate': {
    load: () => import('../../services/intelligence/cultural-awareness.js'),
  },
  'src/services/landing-intelligence/time-aware.ts#getTimeAwareContent': {
    load: () => import('../../services/landing-intelligence/time-aware.js'),
  },
  'src/services/landing-intelligence/time-aware.ts#getTimeMode': {
    load: () => import('../../services/landing-intelligence/time-aware.js'),
  },
  'src/services/monetization/journey.ts#getCurrentSeason': {
    load: () => import('../../services/monetization/journey.js'),
  },
  'src/services/musical-you/daily-challenges.ts#getDailyChallenge': {
    load: () => import('../../services/musical-you/daily-challenges.js'),
  },
  'src/services/musical-you/daily-challenges.ts#getUpcomingChallenges': {
    load: () => import('../../services/musical-you/daily-challenges.js'),
  },
  'src/services/outreach/channel-selector.ts#getTimeOfDay': {
    load: () => import('../../services/outreach/channel-selector.js'),
  },
  'src/services/outreach/channel-selector.ts#isWorkHours': {
    load: () => import('../../services/outreach/channel-selector.js'),
  },
  'src/services/outreach/semantic-message-system.ts#getTimeContext': {
    load: () => import('../../services/outreach/semantic-message-system.js'),
  },
  'src/services/outreach/thinking-of-you.ts#getCurrentSeason': {
    load: () => import('../../services/outreach/thinking-of-you.js'),
  },
  'src/services/outreach/thinking-of-you.ts#isSeasonTransition': {
    load: () => import('../../services/outreach/thinking-of-you.js'),
  },
  'src/services/persona/persona-behavior-manager.ts#getTimeOfDay': {
    load: () => import('../../services/persona/persona-behavior-manager.js'),
  },
  'src/services/personal-journey/seasonal-memory.ts#getCurrentSeason': {
    load: () => import('../../services/personal-journey/seasonal-memory.js'),
  },
  'src/services/rituals/growth-letter.ts#getCurrentTheme': {
    load: () => import('../../services/rituals/growth-letter.js'),
  },
  'src/services/rituals/growth-letter.ts#isFirstSundayOfMonth': {
    load: () => import('../../services/rituals/growth-letter.js'),
  },
  'src/services/rituals/reflection-sunday.ts#getCurrentWeekNumber': {
    load: () => import('../../services/rituals/reflection-sunday.js'),
  },
  'src/services/rituals/reflection-sunday.ts#isSunday': {
    load: () => import('../../services/rituals/reflection-sunday.js'),
  },
  'src/services/session/pre-session-briefing.ts#getTimeAwareGreetingHint': {
    load: () => import('../../services/session/pre-session-briefing.js'),
  },
  'src/services/superhuman/life-trajectory-simulator.ts#identifyFreshStarts': {
    load: () => import('../../services/superhuman/life-trajectory-simulator.js'),
  },
  'src/services/superhuman/seasonal-awareness.ts#getCurrentSeason': {
    load: () => import('../../services/superhuman/seasonal-awareness.js'),
  },
  'src/services/team-engagement/intelligent-banter.ts#detectTimeOfDay': {
    load: () => import('../../services/team-engagement/intelligent-banter.js'),
  },
  'src/services/trust-systems/seasonal-awareness.ts#getCurrentSeason': {
    load: () => import('../../services/trust-systems/seasonal-awareness.js'),
  },
  'src/speech/adaptive-ssml/temporal-voice.ts#getTimePeriodName': {
    load: () => import('../../speech/adaptive-ssml/temporal-voice.js'),
  },
  'src/speech/adaptive-ssml/temporal-voice.ts#isLateNight': {
    load: () => import('../../speech/adaptive-ssml/temporal-voice.js'),
  },
  'src/speech/humanization/behavior-loader/context-matching.ts#isLateNightHours': {
    load: () => import('../../speech/humanization/behavior-loader/context-matching.js'),
  },
  'src/speech/output-control/speech-context.ts#isLateNightHours': {
    load: () => import('../../speech/output-control/speech-context.js'),
  },
  // Pinned to one zone on purpose: the UTC day, close enough for "already out".
  'src/tools/domains/entertainment/tmdb-client.ts#todayIso': {
    load: () => import('../../tools/domains/entertainment/tmdb-client.js'),
    oracle: 'instant',
  },
  // Pinned to one zone on purpose: US market hours, in New York time.
  'src/tools/domains/finance/market-data.ts#getMarketStatus': {
    load: () => import('../../tools/domains/finance/market-data.js'),
    oracle: 'instant',
  },
  'src/tools/domains/wisdom/wisdom.ts#getThisDayInHistory': {
    load: () => import('../../tools/domains/wisdom/wisdom.js'),
  },
  'src/types/subscription.ts#getCurrentPeriod': {
    load: () => import('../../types/subscription.js'),
  },
  'src/utils/us-holidays.ts#thanksgivingDay': { load: () => import('../../utils/us-holidays.js') },
};

const PRUNES = 'prunes stored records by age; answers with no calendar value';
const STATS = 'counts events over a time window; answers with no calendar value';
const TOOLS = 'builds tool or helper definitions; each handler reads the clock when called';

export const NOT_SWEPT: Record<string, string> = {
  'src/context/context-builders.ts#buildContinuityContext':
    'says nothing about time without a user profile: swept with arguments in a follow-up',
  'src/intelligence/predictive/reinforcement-learner.ts#cleanupOldPredictions': PRUNES,
  'src/intelligence/superhuman-memory/delivery-tracking.ts#cleanupDeliveryRecords': PRUNES,
  'src/memory/entity-store/migration.ts#getMigrationHealth': STATS,
  'src/personas/shared/cross-persona-learning.ts#prunePatterns': PRUNES,
  'src/servers/token/demo-rate-limit.ts#cleanupOldRateLimits': PRUNES,
  'src/services/observability/cost-tracking.ts#getSnapshot': STATS,
  'src/services/observability/finops.ts#getSnapshot': STATS,
  'src/services/outreach/ab-testing/ab-testing.ts#clearOldTests': PRUNES,
  'src/services/outreach/analytics.ts#calculateGlobalAnalytics': STATS,
  'src/services/outreach/analytics.ts#pruneOldAnalyticsData': PRUNES,
  'src/services/outreach/context-aggregator.ts#pruneOldData': PRUNES,
  'src/services/outreach/delivery/delivery-tracker.ts#clearOldRecords': PRUNES,
  'src/services/outreach/delivery/email-delivery.ts#clearOldRecords': PRUNES,
  'src/services/outreach/delivery/push-notifications.ts#clearOldRecords': PRUNES,
  'src/services/outreach/maintenance.ts#cleanupDeadTriggers': PRUNES,
  'src/services/outreach/maintenance.ts#pruneOutreachHistory': PRUNES,
  'src/services/outreach/outreach-analytics.ts#getOutreachDashboard': STATS,
  'src/services/outreach/outreach-analytics.ts#getOutreachMetrics': STATS,
  'src/services/outreach/outreach-intelligence.ts#pruneStaleOutreachData': PRUNES,
  'src/services/outreach/webhooks/twilio-webhooks.ts#clearOldInbound': PRUNES,
  'src/services/page-generator/template-encoders.ts#registerHelpers': TOOLS,
  'src/services/platform/security-events.ts#getSecurityMetrics': STATS,
  'src/services/scheduling/calendar-reminders.ts#pruneOldCalendarData': PRUNES,
  'src/services/scheduling/reminder-scheduler.ts#cleanupOldReminders': PRUNES,
  'src/services/session/pre-session-briefing.ts#createInstantPreSessionBriefing':
    'says nothing about time without a user profile: swept with arguments in a follow-up',
  'src/services/social-graph/index.ts#cleanupInactiveGraphs': PRUNES,
  'src/services/superhuman/seasonal-awareness.ts#getDaysUntilSeasonChange':
    'swept in its own suite by the calendar-day fix that follows #4644',
  'src/services/trust-systems/relationship-health.ts#getTrustAggregates': STATS,
  'src/services/trust-systems/rollout.ts#getRolloutState': STATS,
  'src/tools/domains/communication/communication-tools.ts#createCommunicationTools': TOOLS,
  'src/tools/domains/communication/contact-relationship-tools.ts#getContactRelationshipToolDefinitions':
    TOOLS,
  'src/tools/domains/communication/notifications.ts#createNotificationTools': TOOLS,
  'src/tools/domains/communication/superhuman-tools/llm-tools.ts#createSuperhumanCommunicationTools':
    TOOLS,
  'src/tools/domains/finance/bills.ts#createBillTools': TOOLS,
  'src/tools/domains/finance/financial-habits.ts#createFinancialHabitsTools': TOOLS,
  'src/tools/domains/finance/market-data.ts#createMarketDataTools': TOOLS,
  'src/tools/domains/finance/plaid.ts#createPlaidTools': TOOLS,
  'src/tools/domains/finance/retirement-planning.ts#createRetirementPlanningTools': TOOLS,
  'src/tools/domains/habits/habits.ts#createHabitTools': TOOLS,
  'src/tools/domains/home/packages.ts#createPackageTools': TOOLS,
  'src/tools/domains/information/daily-briefing.ts#createDailyBriefingTools': TOOLS,
  'src/tools/domains/information/relationships/index.ts#createRelationshipTools': TOOLS,
  'src/tools/domains/life-planning/event-planning.ts#createEventPlanningTools': TOOLS,
  'src/tools/domains/life-planning/life-firsts-tracker.ts#createLifeFirstsTools': TOOLS,
  'src/tools/domains/life-planning/milestone-proactive.ts#createMilestoneProactiveTools': TOOLS,
  'src/tools/domains/proactive/coaching/proactive-coaching.ts#createProactiveCoachingTools': TOOLS,
  'src/tools/domains/research/insights-analysis.ts#createInsightsAnalysisTools': TOOLS,
  'src/tools/domains/research/quant-tools.ts#createPersistentQuantTools': TOOLS,
  'src/tools/domains/travel/travel.ts#createTravelTools': TOOLS,
  'src/tools/domains/wellness/medications.ts#createMedicationTools': TOOLS,
  'src/tools/habit-coaching/tools.ts#createHabitCoachingTools': TOOLS,
  'src/tools/handoff/team-coordination/tools.ts#createTeamIntegrationTools': TOOLS,
  'src/tools/scheduling/appointments-tools.ts#createAppointmentTools': TOOLS,
  'src/tools/semantic-router/integration/routing-analytics.ts#getDashboardData': STATS,
  'src/types/subscription.ts#createDefaultSubscription':
    'stamps a new record with the time it was made',
};
