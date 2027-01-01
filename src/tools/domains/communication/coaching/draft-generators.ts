/**
 * Difficult Message Draft Generators & Frameworks
 *
 * Implements SBI, Three-Part Assertion, and scenario-specific message draft
 * generators for Alex's communication coaching tools.
 *
 * @module tools/domains/communication/coaching/draft-generators
 */

export type ConversationType =
  | 'asking_for_raise'
  | 'asking_for_promotion'
  | 'giving_feedback'
  | 'receiving_feedback'
  | 'declining_request'
  | 'setting_boundary'
  | 'following_up'
  | 'delivering_bad_news'
  | 'resolving_conflict'
  | 'negotiating_deadline'
  | 'addressing_issue'
  | 'building_relationship'
  | 'other';

export type Tone = 'formal' | 'professional' | 'friendly' | 'direct' | 'diplomatic' | 'warm';

export type MessageFormat = 'email' | 'text' | 'slack' | 'talking_points' | 'script';

export interface DraftMessageParams {
  recipient: string;
  context: string;
  keyPoints: string;
  tone: Tone;
  format: MessageFormat;
}

/** Apply the SBI (Situation-Behavior-Impact) framework for feedback. */
function applySBIFramework(params: {
  situation: string;
  behavior: string;
  impact: string;
  isPositive: boolean;
}): string {
  const { situation, behavior, impact, isPositive } = params;

  if (isPositive) {
    return `In ${situation}, when you ${behavior}, it ${impact}. I wanted you to know how much that meant.`;
  } else {
    return `I wanted to share something with you. ${situation}, ${behavior}. The impact is that ${impact}. I'm sharing this because I value our working relationship and want us to be successful together.`;
  }
}

/** Apply the Three-Part Assertion framework. */
export function applyAssertionFramework(params: {
  acknowledgment: string;
  statement: string;
  invitation: string;
}): string {
  return `${params.acknowledgment} ${params.statement} ${params.invitation}`;
}

export function generateRaiseRequest(params: {
  recipient: string;
  context: string;
  keyPoints: string;
  tone: Tone;
}): string {
  return `Hi ${params.recipient.split(' ')[0]},

I'd like to schedule some time to discuss my compensation.

Over the past [time period], I've [specific accomplishments - pull from: ${params.keyPoints}]. These contributions have [measurable impact].

Based on my research into market rates for this role and my contributions, I believe a salary of [specific number] would be appropriate.

I'd love to hear your thoughts on this. When would be a good time to discuss?

Thanks,
[Your name]`;
}

export function generatePromotionRequest(params: {
  recipient: string;
  context: string;
  keyPoints: string;
  tone: Tone;
}): string {
  return `Hi ${params.recipient.split(' ')[0]},

I've been thinking about my growth here and wanted to discuss moving into [target role].

Over the past [time], I've already been taking on responsibilities at that level: ${params.keyPoints}

I see [specific opportunity] where I could contribute even more in this expanded role.

I'd value your perspective: What would you need to see to feel confident about this transition?

[Your name]`;
}

export function generateFeedbackMessage(params: DraftMessageParams): string {
  const sbiContent = applySBIFramework({
    situation: params.context,
    behavior: params.keyPoints,
    impact: '[describe the specific impact on you, the team, or the project]',
    isPositive: false,
  });

  return `Hey ${params.recipient.split(' ')[0]},

I wanted to share something with you.

${sbiContent}

How do you see it?`;
}

export function generateDecline(params: DraftMessageParams): string {
  return `Thanks for thinking of me for this.

I won't be able to take this on right now—${params.keyPoints}

[Alternative if applicable]: What I can do is [offer alternative]. Would that help?

Let me know.`;
}

export function generateBoundary(params: DraftMessageParams): string {
  return applyAssertionFramework({
    acknowledgment: `I understand ${params.context}—I can see why this matters.`,
    statement: `Here's where I'm at: ${params.keyPoints}`,
    invitation: 'How can we work together to find a solution that works for both of us?',
  });
}

export function generateBadNews(params: DraftMessageParams): string {
  return `I need to let you know: ${params.keyPoints}

Here's what happened: ${params.context}

I've already [action taken or proposed solution].

Want to hop on a quick call to discuss, or does this plan work for you?`;
}

export function generateConflictResolution(params: DraftMessageParams): string {
  return `Hey, I want to clear the air about ${params.context}.

I know from your perspective [acknowledge their view]. Here's where I was coming from: ${params.keyPoints}

What I really want is [desired outcome]. How can we get there together?`;
}

export function generateFollowUpMessage(params: DraftMessageParams): string {
  return `Hi ${params.recipient.split(' ')[0]},

Circling back on ${params.context}. ${params.keyPoints}

Let me know if there's anything you need from me, or if there's a better time to discuss.`;
}

export function generateDeadlineNegotiation(params: DraftMessageParams): string {
  return `I know the ${params.context} deadline is important.

Here's my situation: ${params.keyPoints}

What I CAN deliver by then: [partial deliverable]
What I'd need more time for: [full deliverable]

Which works better for your needs?`;
}

export function generateGenericDifficult(
  params: DraftMessageParams & { desiredOutcome: string }
): string {
  return `Hi ${params.recipient.split(' ')[0]},

I wanted to reach out about ${params.context}.

${params.keyPoints}

Ideally, I'm hoping we can ${params.desiredOutcome}.

What are your thoughts?`;
}
