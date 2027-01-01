import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../utils/safe-logger.js', () => ({
  createLogger: () => ({ info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() }),
}));

import { callerFlag } from '../caller-flag.js';
import {
  applyCallerFlags,
  COHORT_FLAGS,
  forgetAgentValues,
  missingPrerequisites,
  type Cohort,
  type CohortStore,
} from '../cohort-flags.js';

const store = (cohorts: Record<string, Cohort[]>): CohortStore => ({
  cohortsFor: async (u) => cohorts[u] ?? [],
  overridesFor: async () => ({}),
  sampledCohorts: async () => [],
});

describe('COHORT_FLAGS', () => {
  // Every entry was checked read by read (the comments in cohort-flags.ts name each
  // site). Adding one without that check, or dropping one, must fail here.
  it('is exactly the switches whose reads are safe per caller', () => {
    expect([...COHORT_FLAGS].sort()).toEqual(
      [
        'TURN_DETECTOR', 'TURN_DETECTOR_SOLE', 'LIVEKIT_EOT_V1_1', 'TURN_OPENING_SOUND', 'TOOL_ACK_CLIP', 'REPAIR_MODE', 'ASK_WHEN_UNCLEAR',
        'SEMANTIC_RECALL', 'RECALL_PEOPLE', 'RECALL_EPISODES', 'RECALL_RARE_WORDS',
        'FACT_SUPERSESSION', 'EXTRACTION_CONTEXT', 'FACT_SUBJECT_GUARD', 'FACT_SWEEP_CALLER_SAID', 'OPENER_FOLLOW_UP', 'LIVE_SUMMARIES', 'LIVE_VISION_CONTEXT',
        'COACH_FOLLOW_THROUGH', 'LIFE_MOVES_ON', 'CANDOR', 'WEB_SEARCH', 'WORLD_MODEL_TEMPORAL',
        'WORLD_FACTS_IN_CALL', 'POST_CALL_CHECKIN', 'FOLLOW_THROUGH_TEXTS',
        'OUTREACH_PONDERED_NOTES', 'CALL_WRAP_UP', 'WRAP_UP', 'SHORT_GOODBYE', 'PHONE_GOODBYE',
        'HAPPY_EXITS', 'HANDOFF_TALK_THROUGH', 'NAME_CORRECTION', 'ROOM_GUESTS',
        'BARGE_IN_ACK_WORDS', 'FRIEND_FOLLOWUPS', 'INSIDE_JOKES', 'SHARED_WORDS', 'HANDOFF_FULL_TOOLS',
        'TEAM_VOICES', 'FERNI_PERSONA_SLIP_GUARD', 'DIRECTOR_PERSONA_AWARE', 'DATES_THAT_MATTER',
        'PROACTIVE_CHANNELS', 'DAILY_CARE_CALL', 'WEEKLY_PREDICTION', 'WELLBEING_AFTER_CALL', 'TOOLS_REAL_CALL_USER',
        'COACH_WINS', 'CASUAL_DEPTH', 'FAST_LANE_KEEP_STYLE', 'TOLD_NOTE_SURVIVES_COMPACT', 'SELF_STORY_PAST_NARRATION',
        'FRIEND_CELEBRATIONS', 'REVIVED_INTELLIGENCE', 'CALL_JOURNAL', 'FOLLOW_THROUGH_IMPORT',
        'PONDERING', 'HANDOFF_FIRST_FIX', 'MORNING_BRIEF', 'TOOLS_SAME_TURN', 'PERSON_MODEL',
        'FOLLOW_THROUGH_OPENER', 'NAMED_TUNE', 'GOOD_NEWS_BIGGER', 'ALEX_CHIEF_OF_STAFF',
        'WEB_PUSH_DELIVERY', 'PERSONA_VOICE', 'TURN_LENGTH', 'TURN_TEXTURE',
        'REMINDER_SMS_DEFAULT', 'REMINDER_IN_APP_PUSH', 'FAMILY_TABLE', 'OPEN_LOOPS_IN_CONTEXT',
        'IOS_PUSH', 'FIRST_CALL_INTRO', 'RECALL_VECTOR_INDEX', 'SPECIALIST_TOOLS', 'CUSTOM_AGENT_LIVE',
        'FOCUS_HOLD', 'OUTREACH_SERVER_CONFIRM', 'COMMITMENT_SINGLE_WRITER',
        'ACTION_CLAIM_STREAM', 'PREEMPT_STABLE_CONTEXT', 'CACHE_WARM_PRIMARY',
        'HANDOFF_CACHE_WARM', 'FORGET_DELETES', 'CRISIS_IMMINENT_NEEDS_AGREEMENT',
        'GMAIL_SEND_AS_USER', 'ONE_REPLY_LENGTH', 'REPEAT_REPORT_NARROW_SAFETY',
        'PERSONA_GROWTH', 'QUIET_AFTER_QUESTION', 'DONE_REPORTS',
        'CALL_NEWS_OPENER', 'TURN_MEMORY_RRF_SCALE', 'TURN_MEMORY_RERANK', 'CALLER_CARD', 'CALLER_CARD_CANT_HAVE', 'CALLER_CARD_PEOPLE',
        'DATES_IN_HELLO', 'PERSONA_BRIEFING_ALEX', 'PERSONA_BRIEFING_JORDAN',
        'PERSONA_BRIEFING_MAYA', 'PERSONA_BRIEFING_NAYAN', 'PERSONA_BRIEFING_PETER_HANDOFF',
        'HANDOFF_DESK', 'REMEMBER_TO_RECALL', 'MEMORY_TOOLS_HONEST', 'FACTS_DUAL_WRITE',
        'MEMORY_FACTS', 'CHAT_REMEMBER_TO_RECALL',
        'DELIBERATION', 'DELIBERATION_DEEP', 'PERSON_MODEL_READ', 'CALLER_WORDS_LAST', 'THEORY_OF_MIND', 'MIND_NOTE_PREDICTION',
        'DIRECTOR_NOTES_BEFORE_WORDS',
        'LIVING_BACKCHANNEL_V2', 'HUMAN_SPONTANEOUS_SPEECH', 'NATURAL_COURSE_CHANGE', 'NAME_FALLING_SPLIT',
        'NATURAL_TRANSITIONS', 'LEAD_IN_GATE', 'HANDOFF_OWN_WORDS', 'CALLER_SELF_REPAIR', 'REPEAT_AWARE',
      ].sort() // prettier-ignore
    );
  });

  it('follow-up texts need the import, pondered notes need pondering', () => {
    expect(missingPrerequisites({ FOLLOW_THROUGH_TEXTS: 'on' })).toEqual([
      'FOLLOW_THROUGH_TEXTS needs FOLLOW_THROUGH_IMPORT',
    ]);
    expect(missingPrerequisites({ OUTREACH_PONDERED_NOTES: 'on' })).toEqual([
      'OUTREACH_PONDERED_NOTES needs PONDERING',
    ]);
  });

  it('turn rerank needs the rescale; dates in the hello need the dates writer and temporal facts', () => {
    expect(missingPrerequisites({ TURN_MEMORY_RERANK: 'on' })).toEqual([
      'TURN_MEMORY_RERANK needs TURN_MEMORY_RRF_SCALE',
    ]);
    expect(missingPrerequisites({ DATES_IN_HELLO: 'on', DATES_THAT_MATTER: 'on' })).toEqual([
      'DATES_IN_HELLO needs WORLD_MODEL_TEMPORAL',
    ]);
    expect(missingPrerequisites({ DATES_IN_HELLO: 'on' })).toEqual([
      'DATES_IN_HELLO needs DATES_THAT_MATTER, WORLD_MODEL_TEMPORAL',
    ]);
    const all = { TURN_MEMORY_RRF_SCALE: 'on', TURN_MEMORY_RERANK: 'on', DATES_THAT_MATTER: 'on' };
    expect(
      missingPrerequisites({ ...all, WORLD_MODEL_TEMPORAL: 'on', DATES_IN_HELLO: 'on' })
    ).toEqual([]);
  });
  it('the facts dual write needs the facts store', () => {
    expect(missingPrerequisites({ FACTS_DUAL_WRITE: 'on' })).toEqual([
      'FACTS_DUAL_WRITE needs MEMORY_FACTS',
    ]);
    expect(missingPrerequisites({ FACTS_DUAL_WRITE: 'on', MEMORY_FACTS: 'on' })).toEqual([]);
  });
});

describe('callerFlag (the agent’s per-person lookup)', () => {
  beforeEach(() => forgetAgentValues());

  it('is the ended call’s caller’s value, not the next caller’s in process.env', async () => {
    const s = store({ mom: [{ id: 'mom', enabled: true, flags: { COACH_WINS: 'on' } }] });
    const env: NodeJS.ProcessEnv = { COHORT_FLAGS: 'on' };
    await applyCallerFlags('mom', { store: s, env });
    expect(env.COACH_WINS).toBe('on');
    // Seth's call ended; mom's call has started and applied her flags.
    expect(await callerFlag('seth', 'COACH_WINS', { store: s, env })).toBe('off');
    expect(await callerFlag('mom', 'COACH_WINS', { store: s, env })).toBe('on');
  });
});

describe('missingPrerequisites', () => {
  it('names a memory switch turned on without what it builds on', () => {
    expect(missingPrerequisites({ RECALL_EPISODES: 'on' })).toEqual([
      'RECALL_EPISODES needs SEMANTIC_RECALL',
    ]);
    expect(missingPrerequisites({ SHARED_WORDS: 'on' })).toEqual([
      'SHARED_WORDS needs INSIDE_JOKES, SEMANTIC_RECALL',
    ]);
    expect(missingPrerequisites({ RECALL_VECTOR_INDEX: 'on' })).toEqual([
      'RECALL_VECTOR_INDEX needs SEMANTIC_RECALL',
    ]);
    expect(missingPrerequisites({ WORLD_FACTS_IN_CALL: 'on' })).toEqual([
      'WORLD_FACTS_IN_CALL needs WORLD_MODEL_TEMPORAL',
    ]);
    expect(
      missingPrerequisites({
        SEMANTIC_RECALL: 'on',
        RECALL_EPISODES: 'on',
        WORLD_MODEL_TEMPORAL: 'on',
        WORLD_FACTS_IN_CALL: 'on',
      })
    ).toEqual([]);
  });
});
