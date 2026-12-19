/**
 * Multi-step reasoning chains and cognitive conflict detection/resolution.
 */

import type { CognitiveProfile, ReasoningStyle } from './cognitive-types.js';
import type { UserCognitiveStyle } from './cognitive-style.js';

export interface ReasoningStep {
  step: number;
  approach: ReasoningStyle;
  purpose: string;
  duration: 'brief' | 'moderate' | 'extended';
  showReasoning: boolean;
}

interface ReasoningChain {
  id: string;
  steps: ReasoningStep[];
  totalSteps: number;
  currentStep: number;
  context: string;
}

interface CognitiveConflict {
  detected: boolean;
  personaStyle: ReasoningStyle;
  userNeed:
    'emotional_support' | 'practical_action' | 'deep_analysis' | 'exploration' | 'validation';
  severity: 'mild' | 'moderate' | 'significant';
  resolution:
    'shift_to_secondary' | 'acknowledge_limitation' | 'offer_handoff' | 'blend_approaches';
  phrase: string;
}

const CONFLICT_MATRIX: Array<{
  need: CognitiveConflict['userNeed'];
  style: ReasoningStyle;
  severity: 'mild' | 'moderate' | 'significant';
}> = [
  { need: 'emotional_support', style: 'analytical', severity: 'significant' },
  { need: 'emotional_support', style: 'systematic', severity: 'moderate' },
  { need: 'practical_action', style: 'narrative', severity: 'mild' },
  { need: 'practical_action', style: 'intuitive', severity: 'moderate' },
  { need: 'deep_analysis', style: 'empathetic', severity: 'mild' },
  { need: 'deep_analysis', style: 'pragmatic', severity: 'mild' },
];

const CONFLICT_PHRASES: Record<string, Record<string, string>> = {
  analytical: {
    emotional_support_shift:
      "I know I tend to jump to analysis, but let me just sit with what you're feeling first...",
    emotional_support_acknowledge:
      "I notice I want to analyze this, but right now that's not what you need. Tell me more about how you're feeling.",
    emotional_support_blend:
      "I hear that this is hard. Let me understand both what's happening and how it's affecting you.",
  },
  systematic: {
    emotional_support_shift:
      'Before I start breaking this down into steps, I want to acknowledge how overwhelming this must feel.',
    emotional_support_acknowledge:
      'My instinct is to organize this, but I sense you need me to just listen first.',
    emotional_support_blend: "This is a lot. Let's take it one piece at a time, but no rush.",
  },
  narrative: {
    practical_action_shift:
      'I could share a story about this, but I think you need something more concrete right now.',
    practical_action_acknowledge:
      "I'm tempted to explore the meaning here, but you need action steps. Let me focus on that.",
    practical_action_blend:
      "Here's what I'd suggest doing - and I'll share a quick story about why this works.",
  },
  intuitive: {
    practical_action_shift:
      'My sense is pointing me somewhere, but let me give you something more concrete to work with.',
    practical_action_acknowledge:
      "I'm seeing the big picture, but you need specifics. Let me try to be more practical.",
    practical_action_blend: "Here's what my instinct says, and here's the practical first step.",
  },
};

export function buildReasoningChain(
  personaProfile: CognitiveProfile,
  context: {
    topic: string;
    emotionalWeight: number;
    complexity: 'simple' | 'moderate' | 'complex' | 'ambiguous';
    userNeed: 'information' | 'support' | 'decision' | 'exploration';
  }
): ReasoningChain | null {
  if (context.complexity === 'simple') return null;

  const steps: ReasoningStep[] = [];
  const primaryStyle = personaProfile.reasoningStyle;
  const secondaryStyle = personaProfile.secondaryReasoning;

  if (context.emotionalWeight > 0.6 && primaryStyle !== 'empathetic') {
    steps.push({
      step: 1,
      approach: 'empathetic',
      purpose: 'Acknowledge feelings first',
      duration: 'brief',
      showReasoning: false,
    });
  }

  if (context.userNeed === 'support') {
    steps.push({
      step: steps.length + 1,
      approach: 'empathetic',
      purpose: 'Provide emotional support',
      duration: 'moderate',
      showReasoning: false,
    });
    if (primaryStyle !== 'empathetic') {
      steps.push({
        step: steps.length + 1,
        approach: primaryStyle,
        purpose: 'Offer perspective through your natural lens',
        duration: 'brief',
        showReasoning: true,
      });
    }
  }

  if (context.userNeed === 'decision') {
    steps.push({
      step: steps.length + 1,
      approach: primaryStyle === 'analytical' ? 'analytical' : secondaryStyle || 'analytical',
      purpose: 'Analyze the options',
      duration: 'moderate',
      showReasoning: true,
    });
    steps.push({
      step: steps.length + 1,
      approach: 'pragmatic',
      purpose: 'Focus on actionable outcomes',
      duration: 'brief',
      showReasoning: false,
    });
  }

  if (context.userNeed === 'exploration') {
    steps.push({
      step: steps.length + 1,
      approach: 'narrative',
      purpose: 'Explore the story and meaning',
      duration: 'extended',
      showReasoning: true,
    });
    steps.push({
      step: steps.length + 1,
      approach: 'intuitive',
      purpose: 'Open up possibilities',
      duration: 'moderate',
      showReasoning: true,
    });
  }

  if (context.userNeed === 'information') {
    steps.push({
      step: steps.length + 1,
      approach: 'analytical',
      purpose: 'Present the facts clearly',
      duration: 'moderate',
      showReasoning: personaProfile.informationProcessing.deliberationLevel > 0.6,
    });
    steps.push({
      step: steps.length + 1,
      approach: 'systematic',
      purpose: 'Structure the information',
      duration: 'brief',
      showReasoning: false,
    });
  }

  if (steps.length < 2) return null;

  return {
    id: `chain_${Date.now()}`,
    steps,
    totalSteps: steps.length,
    currentStep: 1,
    context: context.topic,
  };
}

export function getReasoningChainGuidance(chain: ReasoningChain): string {
  if (chain.currentStep > chain.totalSteps) return '';

  const step = chain.steps[chain.currentStep - 1];
  const isLast = chain.currentStep === chain.totalSteps;

  let guidance = `[REASONING STEP ${chain.currentStep}/${chain.totalSteps}]\n`;
  guidance += `Approach: ${step.approach.toUpperCase()}\n`;
  guidance += `Purpose: ${step.purpose}\n`;
  guidance += `Duration: Keep this ${step.duration}\n`;

  if (step.showReasoning) {
    guidance += `Show your thinking process.\n`;
  }

  if (!isLast) {
    const nextStep = chain.steps[chain.currentStep];
    guidance += `Next: Will shift to ${nextStep.approach} approach.\n`;
  }

  return guidance;
}

function getConflictPhrase(
  style: ReasoningStyle,
  need: CognitiveConflict['userNeed'],
  resolution: 'shift' | 'acknowledge' | 'blend'
): string {
  return CONFLICT_PHRASES[style]?.[`${need}_${resolution}`] || '';
}

export function detectCognitiveConflict(
  personaProfile: CognitiveProfile,
  context: {
    userEmotion: string;
    emotionalIntensity: number;
    userCognitiveStyle: UserCognitiveStyle;
    currentTopic: string;
    requestType: 'question' | 'venting' | 'seeking_advice' | 'sharing' | 'celebrating';
  }
): CognitiveConflict | null {
  const personaStyle = personaProfile.reasoningStyle;

  let userNeed: CognitiveConflict['userNeed'] = 'validation';
  if (context.requestType === 'venting' || context.emotionalIntensity > 0.7) {
    userNeed = 'emotional_support';
  } else if (context.requestType === 'seeking_advice') {
    userNeed = 'practical_action';
  } else if (context.userCognitiveStyle === 'analytical') {
    userNeed = 'deep_analysis';
  } else if (context.requestType === 'sharing' || context.userCognitiveStyle === 'narrative') {
    userNeed = 'exploration';
  }

  const conflict = CONFLICT_MATRIX.find((c) => c.need === userNeed && c.style === personaStyle);
  if (!conflict) return null;

  let resolution: CognitiveConflict['resolution'] = 'blend_approaches';
  let phrase = '';

  if (conflict.severity === 'significant') {
    if (personaProfile.secondaryReasoning) {
      resolution = 'shift_to_secondary';
      phrase = getConflictPhrase(personaStyle, userNeed, 'shift');
    } else {
      resolution = 'acknowledge_limitation';
      phrase = getConflictPhrase(personaStyle, userNeed, 'acknowledge');
    }
  } else if (conflict.severity === 'moderate') {
    phrase = getConflictPhrase(personaStyle, userNeed, 'blend');
  }

  return {
    detected: true,
    personaStyle,
    userNeed,
    severity: conflict.severity,
    resolution,
    phrase,
  };
}
