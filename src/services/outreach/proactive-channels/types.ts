/**
 * Shared shapes for proactive check-ins: what prompted one and where it went.
 *
 * @module services/outreach/proactive-channels/types
 */

export type ProactiveChannel = 'in_app' | 'sms' | 'voice_call';

export type TriggerWeight = 'light' | 'meaningful';

export interface ProactiveTrigger {
  /** Unique per thing Ferni is following up on, so it goes out once. */
  sourceId: string;
  kind:
    | 'promise'
    | 'follow_up'
    | 'planned_checkin'
    | 'hard_news'
    | 'world_due'
    | 'reminder'
    | 'care_call';
  weight: TriggerWeight;
  /** Worth interrupting the user's day for (it is about now, not someday). */
  timely: boolean;
  /** Ferni said she would call about this. */
  promisedCall?: boolean;
  /** What Ferni says, in her words. */
  text: string;
  /** The text is final (grounded-checkin.ts planned and checked it): no model rewrites it. */
  finalText?: boolean;
  /** Why Ferni reached out, for the call opener and the log. */
  reason: string;
  /** After this the moment has passed (a missed promise, a stale follow-up). */
  expiresAt?: Date;
  /** Run once it has gone out (e.g. record a commitment as followed up). */
  afterSend?: () => Promise<void>;
}
