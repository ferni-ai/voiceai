/**
 * Account deletion and the export walk two lists: user-stores.ts (ERASED_STORES, what
 * deletion empties) and user-records-owned-elsewhere.ts (what the export reads outside the
 * two records). This holds them together: every store deletion empties is exported, never
 * exported by kind (a credential, an entry in someone else's document), or named below.
 */

import { describe, expect, it } from 'vitest';

import {
  CREDENTIAL_STORES,
  ENTRIES_IN_OTHERS_DOCS,
  ERASED_STORES,
  USER_RECORD_ROOTS,
  storeLabel,
} from '../user-stores.js';
import { OWNED_ELSEWHERE as EXPORTED_ELSEWHERE } from '../user-records-owned-elsewhere.js';

// shrink-only; each entry awaits a field review for the export (tracked privately)
const UNCLASSIFIED_STORES: readonly string[] = [
  'reply_report_quota/{uid}',
  'call_felt_off_quota/{uid}',
  'holder_verification_sends/{uid}',
  'guest_invites[uid]',
  'unified_user_models/{uid}',
  'superhuman_intelligence/{uid}',
  'user_builder_preferences/{uid}',
  'user_listening_baselines/{uid}',
  'user_tool_profiles/{uid}',
  'user_preferences/{uid}',
  'emotional_history/{uid}',
  'memory_intelligence_profiles/{uid}',
  'coaching_profiles/{uid}',
  'ant_patterns/{uid}',
  'ant_entries/{uid}',
  'creative_dna/{uid}',
  'topic_history/{uid}',
  'crisis_signals/{uid}',
  'cameo_preferences/{uid}',
  'cameo_engagements/{uid}',
  'voice_memories/{uid}',
  'voice_profile_index/{uid}',
  'knowledge_graph/{uid}',
  'entity_store/{uid}',
  'emotional_data/{uid}',
  'emotional_patterns/{uid}',
  'growth_moments/{uid}',
  'user_gifts/{uid}',
  'user_contacts/{uid}',
  'profiles/{uid}',
  'feature_flag_overrides/{uid}',
  'minor_care_holds/{uid}',
  'apple_health_status/{uid}',
  'apple_health_data/{uid}',
  'outreach_profiles/{uid}',
  'outreach_context/{uid}',
  'outreach_history/{uid}',
  'analytics_users/{uid}',
  'story_journeys/{uid}',
  'user_gardens/{uid}',
  'user_sleep_patterns/{uid}',
  'user_streak_rewards/{uid}',
  'twin_profiles/{uid}',
  'maya_leaderboards/weekly/entries/{uid}',
  'maya_leaderboards/monthly/entries/{uid}',
  'maya_leaderboards/all_time/entries/{uid}',
  'entities[userId]',
  'entity_mentions[userId]',
  'entity_correlations[userId]',
  'correlation_observations[userId]',
  'userPatterns[userId]',
  'memory_intelligence_records[userId]',
  'creative_insights[userId]',
  'watch_history[userId]',
  'learning_journey_progress[userId]',
  'user_contacts[userId]',
  'contact_groups[userId]',
  'ferni_actions[userId]',
  'concierge_requests[userId]',
  'tracked_appointments[userId]',
  'message_drafts[userId]',
  'delivery_orders[userId]',
  'delivery_order_history[userId]',
  'user_habits[userId]',
  'habit_completions[userId]',
  'coaching_sessions[userId]',
  'roleplay_sessions[userId]',
  'task_sessions[userId]',
  'deployed-sites[userId]',
  'shareable_cards[userId]',
  'user_milestones[userId]',
  'feature_votes[userId]',
  'roadmap_suggestions[userId]',
  'outreach_triggers[userId]',
  'outreach_history[userId]',
  'daily_outreach_locks[userId]',
  'scheduled_deliveries[userId]',
  'pending_inapp_messages[userId]',
  'voice_conversations[userId]',
  'marketplace_installations[userId]',
  'trust_analytics[userId]',
  'game_analytics_events[userId]',
  'bth_production_events[userId]',
  'phone_mappings[userId]',
  'feature_checkins[userId]',
  'local_calendar_events[userId]',
  'intelligence_queue[userId]',
  'resource_frontiers[userId]',
  'answer_cards[userId]',
  'share_links[ownerId]',
  'share_invites[ownerId]',
  'voice_households[ownerId]',
  'family_messages[toUserId]',
  'family_shared_context[toUserId]',
  'voice_referrals[referrerId]',
  'analytics_sessions[odId]',
  'user_profiles[firebaseUid]',
  'context_injection_outcomes[injection.userId]',
  'feature_held_texts[text.userId]',
];

const exported = new Set([
  ...USER_RECORD_ROOTS.map((root) => `${root}/{uid}`),
  ...EXPORTED_ELSEWHERE.map(storeLabel),
]);
const neverExported = new Set([...CREDENTIAL_STORES, ...ENTRIES_IN_OTHERS_DOCS].map(storeLabel));
const erased = new Set(ERASED_STORES.map(storeLabel));

describe('export and account deletion cover the same stores', () => {
  it('every store deletion empties is exported, never exported by kind, or listed', () => {
    const unclassified = [...erased].filter(
      (store) =>
        !exported.has(store) && !neverExported.has(store) && !UNCLASSIFIED_STORES.includes(store)
    );
    expect(unclassified).toEqual([]);
  });

  it('the unclassified list only holds erased stores the export does not read', () => {
    const stale = UNCLASSIFIED_STORES.filter((store) => exported.has(store) || !erased.has(store));
    expect(stale).toEqual([]);
    expect(new Set(UNCLASSIFIED_STORES).size).toBe(UNCLASSIFIED_STORES.length);
  });

  it('the export reads no store that deletion leaves behind', () => {
    expect([...exported].filter((store) => !erased.has(store))).toEqual([]);
  });
});
