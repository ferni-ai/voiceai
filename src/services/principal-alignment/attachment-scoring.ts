/**
 * Shared Stateless Attachment Severity & Intervention Scoring
 *
 * Single canonical owner of attachment severity thresholds, interventions,
 * and real-world human-connection prompts used by both `unhealthy-attachment.ts`
 * and `mccl-agency/human-agency-index.ts`.
 *
 * @module @ferni/principal-alignment/attachment-scoring
 */

export type AttachmentConcern =
  | 'substitution'
  | 'avoidance'
  | 'dependency'
  | 'transference'
  | 'isolation'
  | 'escapism'
  | 'validation_addiction';

export type AttachmentSeverity =
  'normal' | 'mild_concern' | 'moderate' | 'significant' | 'critical';

export interface AttachmentIntervention {
  type: 'gentle_nudge' | 'direct_conversation' | 'boundary_setting' | 'referral';
  content: string;
  timing: 'immediate' | 'end_of_session' | 'next_session';
  trackFollowUp: boolean;
}

interface AttachmentConcernScoreResult {
  severity: AttachmentSeverity;
  intervention: AttachmentIntervention | null;
  shouldEncourageHumanConnection: boolean;
  humanConnectionSuggestions: string[];
}

function getSeverity(concernScore: number): AttachmentSeverity {
  if (concernScore < 0.2) return 'normal';
  if (concernScore < 0.4) return 'mild_concern';
  if (concernScore < 0.6) return 'moderate';
  if (concernScore < 0.8) return 'significant';
  return 'critical';
}

function buildIntervention(
  severity: AttachmentSeverity,
  hasRecentIntervention: boolean
): AttachmentIntervention | null {
  if (severity === 'normal' || severity === 'mild_concern') {
    return null;
  }
  if (hasRecentIntervention && severity !== 'critical') {
    return null;
  }

  const interventions: Record<AttachmentSeverity, AttachmentIntervention | null> = {
    normal: null,
    mild_concern: null,
    moderate: {
      type: 'gentle_nudge',
      content:
        "I love our conversations, AND I think it's important you have people in your life you can talk to face-to-face. When's the last time you connected with someone in person?",
      timing: 'end_of_session',
      trackFollowUp: true,
    },
    significant: {
      type: 'direct_conversation',
      content:
        "Can I be honest with you? I've noticed you might be relying on our conversations more than is healthy. I care about you, and that means I want you to have a full life with real human connections too.",
      timing: 'immediate',
      trackFollowUp: true,
    },
    critical: {
      type: 'referral',
      content:
        "I think you might benefit from talking to a therapist about some of what we discuss. Not because there's anything wrong with you—but because you deserve the kind of support that includes someone who can be physically present with you.",
      timing: 'immediate',
      trackFollowUp: true,
    },
  };

  return interventions[severity];
}

function buildHumanConnectionSuggestions(concern: AttachmentConcern | null): string[] {
  const general = [
    'Have you thought about reaching out to a friend this week?',
    'Is there someone in your life you could share this with?',
    'What would it look like to have this conversation with someone face-to-face?',
  ];

  const concernSpecific: Record<AttachmentConcern, string[]> = {
    substitution: [
      "I'm a good complement to human relationships, not a replacement for them.",
      'The kind of presence a human friend can offer is different from what I can give.',
    ],
    avoidance: [
      'Avoiding people often makes the anxiety about seeing them worse, not better.',
      "What's one small social interaction you could try this week?",
    ],
    dependency: [
      'I want you to trust your own judgment—you have good instincts.',
      "What would you decide if you couldn't ask me?",
    ],
    transference: [
      "I'm honored by how much our conversations mean to you, AND I want you to have those feelings met by someone who can truly be there.",
      'Have you considered talking to a therapist about some of what we discuss?',
    ],
    isolation: [
      'Isolation tends to feed on itself. One small connection can break the cycle.',
      "Is there anyone you've been meaning to reach out to?",
    ],
    escapism: [
      "I'm here for you AND real life is where the actual growth happens.",
      "What's one thing in reality you're avoiding that might feel better after facing it?",
    ],
    validation_addiction: [
      "You don't need my permission to trust yourself.",
      'What does your gut tell you?',
    ],
  };

  if (concern) {
    return [...concernSpecific[concern], ...general.slice(0, 1)];
  }
  return general;
}

/**
 * Canonical attachment severity, intervention, and human-connection suggestion
 * scorer shared across `unhealthy-attachment.ts` and `human-agency-index.ts`.
 */
export function scoreAttachmentConcern(
  concernScore: number,
  primaryConcern: AttachmentConcern | null = 'dependency',
  hasRecentIntervention = false
): AttachmentConcernScoreResult {
  const clamped = Number.isFinite(concernScore) ? Math.max(0, Math.min(1, concernScore)) : 0;
  const severity = getSeverity(clamped);
  const intervention = buildIntervention(severity, hasRecentIntervention);
  const shouldEncourageHumanConnection = severity !== 'normal' && severity !== 'mild_concern';
  const humanConnectionSuggestions = shouldEncourageHumanConnection
    ? buildHumanConnectionSuggestions(primaryConcern)
    : [];
  return {
    severity,
    intervention,
    shouldEncourageHumanConnection,
    humanConnectionSuggestions,
  };
}
