/**
 * Media & Career Entity Indexing Policies
 *
 * @module services/memory/persistence/policies-media-career
 */

import { definePolicies } from './policy-rule.js';

export const MEDIA_POLICIES = definePolicies([
  {
    entityType: 'music_preference',
    priority: 'always',
    conditions: { maxPerUser: 50 },
    contentFields: ['artist', 'genre', 'song', 'mood', 'emotionalAssociation'],
    ttlDays: 0,
  },
  {
    entityType: 'emotional_song',
    priority: 'always',
    conditions: { maxPerUser: 30 },
    contentFields: ['song', 'artist', 'emotion', 'memory'],
    ttlDays: 0,
  },
  {
    entityType: 'playlist_memory',
    priority: 'always',
    conditions: { maxPerUser: 20 },
    contentFields: ['playlistName', 'association', 'mood'],
    ttlDays: 0,
  },
  {
    entityType: 'book_highlight',
    priority: 'always',
    conditions: { maxPerUser: 100 },
    contentFields: ['bookTitle', 'author', 'highlight', 'reflection'],
    ttlDays: 0,
  },
  {
    entityType: 'reading_goal',
    priority: 'active_only',
    conditions: { activeOnly: true, maxPerUser: 5 },
    contentFields: ['goal', 'booksTarget', 'booksRead', 'genres'],
    ttlDays: 365,
  },
  {
    entityType: 'podcast_insight',
    priority: 'always',
    conditions: { maxPerUser: 50 },
    contentFields: ['podcastName', 'episodeTitle', 'insight', 'topic'],
    ttlDays: 365,
  },
  {
    entityType: 'movie_preference',
    priority: 'always',
    conditions: { maxPerUser: 50 },
    contentFields: ['title', 'genre', 'reaction', 'memorable'],
    ttlDays: 0,
  },
  {
    entityType: 'game_preference',
    priority: 'always',
    conditions: { maxPerUser: 20 },
    contentFields: ['game', 'platform', 'genre', 'playStyle'],
    ttlDays: 0,
  },
  {
    entityType: 'content_recommendation',
    priority: 'always',
    conditions: { maxPerUser: 50 },
    contentFields: ['content', 'type', 'reason', 'feedback'],
    ttlDays: 180,
  },
  {
    entityType: 'media_memory',
    priority: 'always',
    conditions: { maxPerUser: 50 },
    contentFields: ['media', 'type', 'memory'],
    ttlDays: 0,
  },
]);

export const CAREER_POLICIES = definePolicies([
  {
    entityType: 'career_goal',
    priority: 'active_only',
    conditions: { activeOnly: true, maxPerUser: 10 },
    contentFields: ['goal', 'category', 'timeframe', 'progress'],
    ttlDays: 0,
  },
  {
    entityType: 'job_search',
    priority: 'active_only',
    conditions: { activeOnly: true, maxPerUser: 5 },
    contentFields: ['targetRole', 'targetCompanies', 'status'],
    ttlDays: 180,
  },
  {
    entityType: 'skill_development',
    priority: 'always',
    conditions: { maxPerUser: 20 },
    contentFields: ['skill', 'currentLevel', 'targetLevel', 'method'],
    ttlDays: 0,
  },
  {
    entityType: 'professional_network',
    priority: 'always',
    conditions: { maxPerUser: 50 },
    contentFields: ['person', 'company', 'role', 'connectionType'],
    ttlDays: 0,
  },
  {
    entityType: 'work_achievement',
    priority: 'always',
    conditions: { maxPerUser: 50 },
    contentFields: ['achievement', 'impact', 'category'],
    ttlDays: 0,
  },
  {
    entityType: 'career_reflection',
    priority: 'always',
    conditions: { maxPerUser: 30 },
    contentFields: ['reflection', 'topic', 'insight'],
    ttlDays: 365,
  },
  {
    entityType: 'work_challenge',
    priority: 'active_only',
    conditions: { activeOnly: true, maxPerUser: 10 },
    contentFields: ['challenge', 'context', 'strategies'],
    ttlDays: 90,
  },
  {
    entityType: 'career_aspiration',
    priority: 'always',
    conditions: { maxPerUser: 10 },
    contentFields: ['aspiration', 'why', 'timeframe', 'firstSteps'],
    ttlDays: 0,
  },
]);
