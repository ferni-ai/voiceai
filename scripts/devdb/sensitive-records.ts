/**
 * Sensitive records the dev copy leaves in prod. No dev test needs a real person's
 * health, feelings, journal, voice or money: the memory and person-model lanes test
 * with made-up records (fictional recall worlds, seeded moods and entries) instead.
 * copy-user.ts spreads these into EXCLUDED_STORES and EXCLUDED_SUBCOLLECTIONS, so each
 * subcollection name is skipped at any depth.
 */

const HEALTH = 'health, sleep and body readings stay in prod: dev tests need no real ones';
const FEELINGS = 'emotion, mood and wellbeing records stay in prod: dev tests seed made-up ones';
const JOURNAL = 'journal entries stay in prod: dev tests seed made-up ones';
const VOICE = 'voice recordings and vocal readings stay in prod: dev tests seed made-up ones';
const MONEY = 'finances stay in prod: no dev test reads them';
const MINOR = 'a hold set when a caller seemed under 18 stays in prod';

/** Root stores, by the label storeLabel writes */
export const SENSITIVE_STORES: Readonly<Record<string, string>> = {
  'apple_health_status/{uid}': HEALTH,
  'apple_health_data/{uid}': HEALTH,
  'user_sleep_patterns/{uid}': HEALTH,
  'emotional_history/{uid}': FEELINGS,
  'emotional_data/{uid}': FEELINGS,
  'emotional_patterns/{uid}': FEELINGS,
  'voice_memories/{uid}': VOICE,
  'user_listening_baselines/{uid}': VOICE,
  'voice_conversations[userId]': VOICE,
  'ant_patterns/{uid}': FEELINGS, // automatic negative thoughts
  'ant_entries/{uid}': FEELINGS,
  'minor_care_holds/{uid}': MINOR,
};

/** Subcollection names, skipped at any depth */
export const SENSITIVE_SUBCOLLECTIONS: Readonly<Record<string, string>> = {
  health_metrics: HEALTH,
  health_summaries: HEALTH,
  ios_health_w7_summaries: HEALTH,
  biometric_readings: HEALTH,
  emotion_vocabulary: FEELINGS,
  emotional_arcs: FEELINGS,
  emotional_patterns: FEELINGS,
  emotional_threads: FEELINGS,
  mood_calendar: FEELINGS,
  moods: FEELINGS,
  wellbeing: FEELINGS,
  wellbeing_profile: FEELINGS,
  wellbeing_snapshots: FEELINGS,
  weather_history: FEELINGS, // daily emotional weather, under engagement_profiles
  recovery_events: FEELINGS, // how long they take to recover after hard conversations
  vulnerability_tracking: FEELINGS, // when they first shared something hard
  vulnerability_deposits: FEELINGS,
  burnout_patterns: FEELINGS,
  energy_readings: FEELINGS,
  energy: FEELINGS, // energy levels, like energy_readings
  energy_data: FEELINGS,
  ceo_energy: FEELINGS,
  protective_boundaries: FEELINGS, // topics never to raise (loss, trauma, health), with reasons
  human_signals: FEELINGS, // fears, stress triggers, avoidances (beside dreams and dates)
  unspoken_needs: FEELINGS,
  unsaid_topics: FEELINGS,
  journal: JOURNAL,
  ceo_journal: JOURNAL,
  voice_memos: VOICE,
  voice_sessions: VOICE,
  voice_biomarkers: VOICE,
  vocal_baseline: VOICE,
  voice_prosody: VOICE,
  financial_data: MONEY,
  financial_goals: MONEY,
  financial_profile: MONEY,
  behavioral_finance: MONEY,
  portfolio: MONEY,
  fire_progress: MONEY,
  investment_theses: MONEY,
  risk_events: MONEY, // portfolio drawdowns with emotional state and regrets
};
