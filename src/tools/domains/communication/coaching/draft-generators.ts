/**
 * Communication Coaching — Frameworks & Difficult-Message Draft Generators.
 *
 * @module tools/domains/communication/coaching/draft-generators
 */

type ConversationType =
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

type Tone = 'formal' | 'professional' | 'friendly' | 'direct' | 'diplomatic' | 'warm';
type MessageFormat = 'email' | 'text' | 'slack' | 'talking_points' | 'script';

export interface DraftMessageParams {
  conversationType: ConversationType;
  recipient: string;
  context: string;
  keyPoints: string;
  desiredOutcome: string;
  format: MessageFormat;
  tone: Tone;
}

function applySBIFramework(params: {
  situation: string;
  behavior: string;
  impact: string;
  isPositive: boolean;
}): string {
  const { situation, behavior, impact, isPositive } = params;
  if (isPositive) {
    return `In ${situation}, when you ${behavior}, it ${impact}. I wanted you to know how much that meant.`;
  }
  return `I wanted to share something with you. ${situation}, ${behavior}. The impact is that ${impact}. I'm sharing this because I value our working relationship and want us to be successful together.`;
}

export function applyAssertionFramework(params: {
  acknowledgment: string;
  statement: string;
  invitation: string;
}): string {
  return `${params.acknowledgment} ${params.statement} ${params.invitation}`;
}

function generateRaiseRequest(p: DraftMessageParams): string {
  return `Hi ${p.recipient.split(' ')[0]},

I'd like to schedule some time to discuss my compensation.

Over the past [time period], I've [specific accomplishments - pull from: ${p.keyPoints}]. These contributions have [measurable impact].

Based on my research into market rates for this role and my contributions, I believe a salary of [specific number] would be appropriate.

I'd love to hear your thoughts on this. When would be a good time to discuss?

Thanks,
[Your name]`;
}

function generatePromotionRequest(p: DraftMessageParams): string {
  return `Hi ${p.recipient.split(' ')[0]},

I've been thinking about my growth here and wanted to discuss moving into [target role].

Over the past [time], I've already been taking on responsibilities at that level: ${p.keyPoints}

I see [specific opportunity] where I could contribute even more in this expanded role.

I'd value your perspective: What would you need to see to feel confident about this transition?

[Your name]`;
}

function generateFeedbackMessage(p: DraftMessageParams): string {
  const sbiContent = applySBIFramework({
    situation: p.context,
    behavior: p.keyPoints,
    impact: '[describe the specific impact on you, the team, or the project]',
    isPositive: false,
  });
  return `Hey ${p.recipient.split(' ')[0]},

I wanted to share something with you.

${sbiContent}

How do you see it?`;
}

function generateDecline(p: DraftMessageParams): string {
  return `Thanks for thinking of me for this.

I won't be able to take this on right now—${p.keyPoints}

[Alternative if applicable]: What I can do is [offer alternative]. Would that help?

Let me know.`;
}

function generateBoundary(p: DraftMessageParams): string {
  return applyAssertionFramework({
    acknowledgment: `I understand ${p.context}—I can see why this matters.`,
    statement: `Here's where I'm at: ${p.keyPoints}`,
    invitation: 'How can we work together to find a path that works for both of us?',
  });
}

function generateBadNews(p: DraftMessageParams): string {
  return `I need to let you know: ${p.keyPoints}

Here's what happened: ${p.context}

I've already [action taken or proposed next step].

Want to hop on a quick call to discuss, or does this plan work for you?`;
}

function generateConflictResolution(p: DraftMessageParams): string {
  return `Hey, I want to clear the air about ${p.context}.

I know from your perspective [acknowledge their view]. Here's where I was coming from: ${p.keyPoints}

What I really want is [desired outcome]. How can we get there together?`;
}

function generateFollowUpMessage(p: DraftMessageParams): string {
  return `Hi ${p.recipient.split(' ')[0]},

Circling back on ${p.context}. ${p.keyPoints}

Let me know if there's anything you need from me, or if there's a better time to discuss.`;
}

function generateDeadlineNegotiation(p: DraftMessageParams): string {
  return `I know the ${p.context} deadline is important.

Here's my situation: ${p.keyPoints}

What I CAN deliver by then: [partial deliverable]
What I'd need more time for: [full deliverable]

Which works better for your needs?`;
}

function generateGenericDifficult(p: DraftMessageParams): string {
  return `Hi ${p.recipient.split(' ')[0]},

I wanted to reach out about ${p.context}.

${p.keyPoints}

Ideally, I'm hoping we can ${p.desiredOutcome}.

What are your thoughts?`;
}

interface DraftStrategy {
  build: (p: DraftMessageParams) => string;
  note: string;
}

const DRAFT_STRATEGIES: Readonly<Partial<Record<ConversationType, DraftStrategy>>> = {
  asking_for_raise: {
    build: generateRaiseRequest,
    note: "Key moves here: Lead with value you've delivered, cite specific accomplishments, give a concrete number (not a range), and end with an invitation for dialogue. Don't apologize for asking—you're making a business case.",
  },
  asking_for_promotion: {
    build: generatePromotionRequest,
    note: "Notice I'm framing this as 'already doing the work at that level' rather than 'I want a title.' Asking 'what would you need to see?' puts them in advisor mode instead of gatekeeper mode.",
  },
  giving_feedback: {
    build: generateFeedbackMessage,
    note: 'Using the SBI framework here: Situation, Behavior, Impact. Facts over feelings. Specific over vague. The goal is information, not accusation.',
  },
  declining_request: {
    build: generateDecline,
    note: "Key: 'I can't' is stronger than 'I don't think I can.' Brief explanation, no over-justifying. Offering an alternative shows you're still invested in the outcome.",
  },
  setting_boundary: {
    build: generateBoundary,
    note: "Using the Three-Part Assertion: Acknowledge their perspective, state your boundary clearly, invite a path forward. You're not fighting them—you're partnering with them.",
  },
  delivering_bad_news: {
    build: generateBadNews,
    note: "Lead with the news—don't bury it. Brief explanation, take responsibility where appropriate, propose next steps, offer to discuss. No long preambles.",
  },
  resolving_conflict: {
    build: generateConflictResolution,
    note: "The STAR approach: acknowledge their perspective first, share yours without accusation, focus on moving forward. It's not about winning—it's about the relationship.",
  },
  following_up: {
    build: generateFollowUpMessage,
    note: 'Persistent without pushy. Each follow-up adds value or context. The third follow-up includes a graceful exit—releases pressure while leaving door open.',
  },
  negotiating_deadline: {
    build: generateDeadlineNegotiation,
    note: "Acknowledge the deadline matters, be clear about what IS possible, offer alternatives. You're problem-solving together, not making excuses.",
  },
};

const DEFAULT_NOTE =
  'General principle: clarity is kindness. Say what you mean, leave room for them to respond, and focus on the relationship, not just this moment.';

export function formatDifficultMessageDraft(params: DraftMessageParams): string {
  const strategy = DRAFT_STRATEGIES[params.conversationType];
  const draft = strategy ? strategy.build(params) : generateGenericDifficult(params);
  const coachingNote = strategy ? strategy.note : DEFAULT_NOTE;

  let response = `📝 **Draft for ${params.recipient}** (${params.format})\n\n---\n${draft}\n---\n\n`;
  response += `💡 **Coaching Note:**\n${coachingNote}\n\n`;
  response += `**Questions to consider:**\n`;
  response += `- Does this say what you actually mean?\n`;
  response += `- How might they receive this?\n`;
  response += `- Is there anything you'd want to soften or strengthen?\n\n`;
  response += `Want me to adjust anything?`;
  return response;
}
