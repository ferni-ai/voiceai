/**
 * AI Interactions for Landing Page
 *
 * Provides real AI-powered interactions for the landing page:
 * - Persona preview responses
 * - Smart FAQ answers
 * - Personalized hero headlines
 *
 * @module services/landing-intelligence/ai-interactions
 */

import { createLogger } from '../../utils/safe-logger.js';
import { landingAiEnabled } from './landing-ai-flag.js';
import { landingCrisisReply } from './landing-ai-guard.js';

const log = createLogger({ module: 'LandingAIInteractions' });

// ============================================================================
// GEMINI CONFIG (uses centralized config)
// ============================================================================

import { getGenerativeAI, type GenerativeAI } from '../../config/generative-model.js';
import {
  isGeminiConfigured,
  getDefaultModel,
  TEMP_EXTRACTION,
  TEMP_REASONING,
  TEMP_CONTENT,
  TEMP_CREATIVE,
  MAX_TOKENS_TINY,
  MAX_TOKENS_SHORT,
} from '../../config/gemini-config.js';

// ============================================================================
// CONFIGURATION (model name from gemini-config.ts)
// ============================================================================

// Model name comes from centralized config (GEMINI_MODEL env var)
const MODEL_NAME = getDefaultModel();

// The shared Gemini client in the old SDK's shape; null (static fallbacks) when LANDING_AI is off
async function getGenAI(): Promise<GenerativeAI | null> {
  if (!landingAiEnabled() || !isGeminiConfigured()) return null;
  return getGenerativeAI();
}

// ============================================================================
// TYPES
// ============================================================================

export interface PersonaPreviewRequest {
  persona: 'ferni' | 'maya' | 'peter' | 'alex' | 'jordan' | 'nayan';
  question: string;
  visitorId?: string;
}

export interface PersonaPreviewResponse {
  persona: string;
  question: string;
  response: string;
  traits: string[];
}

export interface SmartFAQRequest {
  question: string;
  visitorId?: string;
  context?: string;
}

export interface SmartFAQResponse {
  question: string;
  answer: string;
  relatedQuestions?: string[];
  confidence: number;
}

export interface PersonalizedHeroRequest {
  hour: number;
  referrer?: string;
  isReturning: boolean;
  visitCount: number;
  device: 'mobile' | 'tablet' | 'desktop';
  sentiment?: number;
  topSectionsViewed?: string[];
}

export interface PersonalizedHeroResponse {
  tagline: string;
  headline: string;
  subhead: string;
  ctaText: string;
  generationReason: string;
}

// ============================================================================
// PERSONA DEFINITIONS
// ============================================================================

const PERSONA_PROMPTS: Record<
  string,
  { name: string; role: string; traits: string[]; style: string }
> = {
  ferni: {
    name: 'Ferni',
    role: 'Friend & Guide',
    traits: ['warm', 'curious', 'insightful', 'present'],
    style: 'Warm and grounded. Ask thoughtful questions. Never preachy. Conversational.',
  },
  maya: {
    name: 'Maya Santos',
    role: 'Habits & Routines Expert',
    traits: ['practical', 'patient', 'encouraging', 'systematic'],
    style: 'Focus on tiny steps. Make habits embarrassingly small. No judgment about setbacks.',
  },
  peter: {
    name: 'Peter John',
    role: 'Research & Deep Dives',
    traits: ['thorough', 'curious', 'analytical', 'patient'],
    style: 'Help them think through decisions. Explore angles they might have missed.',
  },
  alex: {
    name: 'Alex Chen',
    role: 'Communications Expert',
    traits: ['clear', 'empathetic', 'strategic', 'diplomatic'],
    style: 'Help with difficult conversations. Draft messages. Practice scenarios.',
  },
  jordan: {
    name: 'Jordan Taylor',
    role: 'Event & Life Planner',
    traits: ['organized', 'creative', 'detail-oriented', 'celebratory'],
    style: 'Help plan and celebrate life moments. Focus on what matters most to them.',
  },
  nayan: {
    name: 'Nayan Patel',
    role: 'Sage & Mentor',
    traits: ['wise', 'calm', 'perspective-giving', 'philosophical'],
    style: 'Offer wisdom and perspective. Help them see the bigger picture. Never preach.',
  },
};

function getFallbackResponse(userMessage: string, persona: string): string {
  const personaConfig = PERSONA_PROMPTS[persona] || PERSONA_PROMPTS.ferni;
  const lowerMessage = userMessage.toLowerCase();

  // Basic intent detection for fallback
  if (lowerMessage.includes('stress') || lowerMessage.includes('overwhelm')) {
    return "That sounds like a lot to carry. What's weighing on you the most right now?";
  }
  if (lowerMessage.includes('habit') || lowerMessage.includes('routine')) {
    return "Building habits is one of my favorite topics! What's one small change you've been thinking about?";
  }
  if (lowerMessage.includes('decision') || lowerMessage.includes('choose')) {
    return 'Big decisions deserve space to breathe. What are you weighing?';
  }
  if (
    lowerMessage.includes('work') ||
    lowerMessage.includes('job') ||
    lowerMessage.includes('career')
  ) {
    return "Work stuff can be complicated. What's going on?";
  }
  if (
    lowerMessage.includes('relationship') ||
    lowerMessage.includes('friend') ||
    lowerMessage.includes('family')
  ) {
    return "Relationships can be tricky to navigate. Who's on your mind?";
  }
  if (lowerMessage.includes('hello') || lowerMessage.includes('hi ') || lowerMessage === 'hi') {
    return `Hey! I'm ${personaConfig.name}. What's on your mind today?`;
  }

  return "I hear you. Tell me more about what's going on.";
}

// ============================================================================
// PERSONA PREVIEW
// ============================================================================

/**
 * Generate a preview response from a specific persona
 */
export async function generatePersonaPreview(
  request: PersonaPreviewRequest
): Promise<PersonaPreviewResponse> {
  const personaConfig = PERSONA_PROMPTS[request.persona] || PERSONA_PROMPTS.ferni;
  const crisis = landingCrisisReply(request.question);
  const genAI = crisis ? null : await getGenAI();
  if (!genAI) {
    return {
      persona: personaConfig.name,
      question: request.question,
      response: crisis ?? getFallbackResponse(request.question, request.persona),
      traits: personaConfig.traits,
    };
  }

  const prompt = `You are ${personaConfig.name}, ${personaConfig.role}.

Traits: ${personaConfig.traits.join(', ')}
Style: ${personaConfig.style}

Someone on the landing page just asked: "${request.question}"

Give a BRIEF response (1-2 sentences) that shows your unique perspective and personality. Make them want to talk to you more.`;

  try {
    const model = genAI.getGenerativeModel({ model: MODEL_NAME });
    const result = await model.generateContent({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        maxOutputTokens: MAX_TOKENS_TINY,
        temperature: TEMP_CONTENT,
      },
    });

    return {
      persona: personaConfig.name,
      question: request.question,
      response: result.response.text(),
      traits: personaConfig.traits,
    };
  } catch (error) {
    log.error({ error }, 'Failed to generate persona preview');
    return {
      persona: personaConfig.name,
      question: request.question,
      response: getFallbackResponse(request.question, request.persona),
      traits: personaConfig.traits,
    };
  }
}

// ============================================================================
// SMART FAQ
// ============================================================================

const FAQ_KNOWLEDGE = `
Ferni is a voice AI companion: software, not a person. A friend who actually listens, with a team:
- Ferni: friend & guide, connects you to the right specialist
- Peter: research & deep dives; Alex: communication; Maya: habits & routines
- Jordan: planning & organization; Nayan: wisdom & perspective
Price: free right now, no plans or contracts. People who want to can chip in at ferni.ai/give.
Memory: remembers what you share when you talk in the app signed in; it can get things wrong, and you can see, correct or delete what it remembers. Phone calls start fresh for now.
Privacy: saves conversations so it can remember you; never sells data; outside providers (like the models that write replies) process it; download anytime; deleting the account erases it.
How to use: the app at app.ferni.ai (free, no account needed to try), or call the number on the site. Available 24/7.
Not a therapist or a doctor, and not a substitute for professional help. In a crisis in the US, call or text 988, any hour.
Never promise features not listed here (no calendar, smart home, music or predictions today).
`;

/**
 * Answer a visitor's question with AI
 */
export async function answerSmartFAQ(request: SmartFAQRequest): Promise<SmartFAQResponse> {
  const crisis = landingCrisisReply(request.question);
  if (crisis)
    return { question: request.question, answer: crisis, relatedQuestions: [], confidence: 1 };
  const genAI = await getGenAI();
  if (!genAI) return getFallbackFAQ(request.question);

  const prompt = `You are Ferni, answering a question on our landing page FAQ.

KNOWLEDGE BASE:
${FAQ_KNOWLEDGE}

VISITOR QUESTION: "${request.question}"

Rules:
- Answer in 2-3 sentences max
- Be warm and helpful, not salesy
- If you're not sure, say so honestly
- Suggest related questions they might have

Respond in JSON format:
{
  "answer": "Your answer here",
  "relatedQuestions": ["Related question 1", "Related question 2"],
  "confidence": 0.9
}`;

  try {
    const model = genAI.getGenerativeModel({ model: MODEL_NAME });
    const result = await model.generateContent({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        maxOutputTokens: MAX_TOKENS_SHORT,
        temperature: TEMP_EXTRACTION,
        responseMimeType: 'application/json',
      },
    });

    const parsed = JSON.parse(result.response.text());
    return {
      question: request.question,
      answer: parsed.answer,
      relatedQuestions: parsed.relatedQuestions,
      confidence: parsed.confidence,
    };
  } catch (error) {
    log.error({ error }, 'Failed to answer FAQ');
    return getFallbackFAQ(request.question);
  }
}

function getFallbackFAQ(question: string): SmartFAQResponse {
  const lowerQ = question.toLowerCase();

  if (lowerQ.includes('price') || lowerQ.includes('cost') || lowerQ.includes('free')) {
    return {
      question,
      answer:
        "Ferni is free right now, with no plans, no contracts and nothing to cancel. If he's helped, you can chip in at ferni.ai/give.",
      relatedQuestions: ['What can I talk to Ferni about?', 'Is my data private?'],
      confidence: 0.95,
    };
  }

  if (
    lowerQ.includes('therapy') ||
    lowerQ.includes('therapist') ||
    lowerQ.includes('mental health')
  ) {
    return {
      question,
      answer:
        "Ferni is a friend to talk to, not a therapist or a doctor, and not a substitute for professional help. For mental health needs, please work with a licensed professional. If you're in crisis in the US, call or text 988, any hour.",
      relatedQuestions: ['What can I talk to Ferni about?', 'Is my data private?'],
      confidence: 0.95,
    };
  }

  if (lowerQ.includes('private') || lowerQ.includes('secure') || lowerQ.includes('data')) {
    return {
      question,
      answer:
        'Ferni saves your conversations so it can remember you next time. We never sell your data, and outside providers process it to make Ferni work. You can download it anytime, and deleting your account erases it.',
      relatedQuestions: ['Where is my data stored?', 'Can I delete my account?'],
      confidence: 0.95,
    };
  }

  return {
    question,
    answer:
      "Great question! I'd love to help you understand Ferni better. Try talking to me in the app, free with no account needed, and I can answer this in a real conversation.",
    relatedQuestions: ['How does Ferni work?', 'What makes Ferni different?'],
    confidence: 0.5,
  };
}

// ============================================================================
// PERSONALIZED HERO HEADLINES
// ============================================================================

/**
 * Generate personalized hero content based on visitor context
 */
export async function generatePersonalizedHero(
  request: PersonalizedHeroRequest
): Promise<PersonalizedHeroResponse> {
  const timeContext = getTimeContext(request.hour);
  const deviceContext = request.device === 'mobile' ? 'on their phone' : 'on desktop';

  const genAI = await getGenAI();
  if (!genAI) {
    return getDefaultHero(request);
  }

  const prompt = `Generate personalized landing page hero content for Ferni (a voice AI companion, software not a person).

VISITOR CONTEXT:
- Time: ${request.hour}:00 (${timeContext})
- Device: ${deviceContext}
- Returning visitor: ${request.isReturning ? `Yes, visit #${request.visitCount}` : 'No, first time'}
- Referrer: ${request.referrer || 'direct'}
- Top sections viewed: ${request.topSectionsViewed?.join(', ') || 'none yet'}
- Engagement sentiment: ${request.sentiment ? (request.sentiment > 0.6 ? 'positive' : request.sentiment < 0.4 ? 'skeptical' : 'neutral') : 'unknown'}

BRAND VOICE:
- Warm, grounded, wise, present; lead with emotion, not features
- Our tagline is "A friend who actually listens." Never say Ferni beats people, or is a coach or a therapist
- The page has never met this visitor: never say you remember them or a past conversation

Generate hero content that feels RIGHT for this specific visitor.

Respond in JSON:
{
  "tagline": "Short tagline (4-6 words)",
  "headline": "Main headline, plain text, no HTML",
  "subhead": "Subheadline (1-2 sentences)",
  "ctaText": "CTA button text",
  "generationReason": "Why this content fits this visitor"
}`;

  try {
    const model = genAI.getGenerativeModel({ model: MODEL_NAME });
    const result = await model.generateContent({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        maxOutputTokens: MAX_TOKENS_SHORT,
        temperature: TEMP_CONTENT,
        responseMimeType: 'application/json',
      },
    });

    return JSON.parse(result.response.text());
  } catch (error) {
    log.error({ error }, 'Failed to generate personalized hero');
    return getDefaultHero(request);
  }
}

function getTimeContext(hour: number): string {
  if (hour >= 0 && hour < 5) return 'late night/early morning';
  if (hour >= 5 && hour < 9) return 'early morning';
  if (hour >= 9 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 14) return 'lunch time';
  if (hour >= 14 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 20) return 'evening';
  return 'night';
}

function getDefaultHero(request: PersonalizedHeroRequest): PersonalizedHeroResponse {
  // Time-based defaults
  if (request.hour >= 0 && request.hour < 5) {
    return {
      tagline: "Can't sleep?",
      headline: "I'm here. <span class='hero__headline-accent'>Right now.</span>",
      subhead: 'No judgment about the hour. No tired sighs. Just presence when you need it most.',
      ctaText: 'Talk to me',
      generationReason: 'Late night visitor likely dealing with something keeping them up',
    };
  }

  if (request.isReturning && request.visitCount > 2) {
    return {
      tagline: 'Welcome back.',
      headline: "Good to <span class='hero__headline-accent'>see you again.</span>",
      subhead: "Sign in to the app and we'll pick up where we left off.",
      ctaText: 'Talk to Ferni now',
      generationReason: 'Returning visitor who has been here multiple times',
    };
  }

  // Default
  return {
    tagline: 'A friend who actually listens.',
    headline: "Finally, someone who <span class='hero__headline-accent'>gets it.</span>",
    subhead:
      "Someone who remembers your whole story, hears what you're not saying, and shows up at 2am with the same presence as noon.",
    ctaText: 'Talk to Ferni now',
    generationReason: 'Default for new visitors',
  };
}

// ============================================================================
// HOVER PREVIEW GENERATION
// ============================================================================

/**
 * Generate "What would Ferni say?" hover preview
 */
export async function generateHoverPreview(
  elementType: 'faq' | 'feature' | 'testimonial' | 'cta',
  context: string
): Promise<string> {
  const genAI = await getGenAI();
  if (!genAI) {
    const fallbacks: Record<string, string> = {
      faq: "I'd love to explain this in more detail...",
      feature: 'Let me show you how this actually works...',
      testimonial: 'Stories like this make me smile...',
      cta: 'No pressure. Just try talking to me.',
    };
    return fallbacks[elementType] || 'Tell me more...';
  }

  const prompt = `Generate a brief (under 10 words) "Ferni whisper" for hovering over a ${elementType} element.

Context: ${context}

This should feel like Ferni gently commenting or inviting conversation. Warm, not pushy.

Just return the text, no quotes.`;

  try {
    const model = genAI.getGenerativeModel({ model: MODEL_NAME });
    const result = await model.generateContent({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        maxOutputTokens: MAX_TOKENS_TINY,
        temperature: TEMP_CREATIVE,
      },
    });

    return result.response.text().trim();
  } catch (error) {
    log.error({ error }, 'Failed to generate hover preview');
    return 'Tell me more...';
  }
}

// ============================================================================
// SENTIMENT-REACTIVE COPY
// ============================================================================

export interface SentimentCopyRequest {
  sentiment: number; // 0-1
  currentSection: string;
  timeOnPage: number;
  originalCopy: {
    ctaText?: string;
    subhead?: string;
  };
}

export interface SentimentCopyResponse {
  ctaText?: string;
  subhead?: string;
  reason: string;
}

/**
 * Generate copy variations based on visitor sentiment
 */
export async function generateSentimentReactiveCopy(
  request: SentimentCopyRequest
): Promise<SentimentCopyResponse> {
  // Only react to significant sentiment signals
  if (request.sentiment > 0.4 && request.sentiment < 0.7) {
    return {
      reason: 'Sentiment neutral, no copy change needed',
    };
  }

  const isLowSentiment = request.sentiment < 0.4;
  const isHighSentiment = request.sentiment > 0.7;

  const genAI = await getGenAI();
  if (!genAI) {
    // Fallback for low sentiment
    if (isLowSentiment) {
      return {
        ctaText: 'Just try talking, no pressure',
        subhead: "Take your time. I'm not going anywhere.",
        reason: 'Low sentiment detected, softening copy',
      };
    }
    if (isHighSentiment) {
      return {
        ctaText: "Let's do this",
        reason: 'High sentiment detected, energizing copy',
      };
    }
    return { reason: 'No change' };
  }

  const prompt = `Adjust landing page copy based on visitor sentiment.

Current sentiment: ${request.sentiment} (${isLowSentiment ? 'skeptical/hesitant' : 'engaged/positive'})
Current section: ${request.currentSection}
Time on page: ${request.timeOnPage}s
Original CTA: "${request.originalCopy.ctaText || 'Start free'}"
Original subhead: "${request.originalCopy.subhead || ''}"

${
  isLowSentiment
    ? 'Visitor seems hesitant. Make copy softer, lower pressure, more reassuring.'
    : 'Visitor is engaged! Make copy more energizing and inviting.'
}

Return JSON:
{
  "ctaText": "New CTA text (or null if no change)",
  "subhead": "New subhead (or null if no change)",
  "reason": "Why this change"
}`;

  try {
    const model = genAI.getGenerativeModel({ model: MODEL_NAME });
    const result = await model.generateContent({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        maxOutputTokens: MAX_TOKENS_TINY,
        temperature: TEMP_REASONING,
        responseMimeType: 'application/json',
      },
    });

    return JSON.parse(result.response.text());
  } catch (error) {
    log.error({ error }, 'Failed to generate sentiment-reactive copy');
    return { reason: 'Generation failed' };
  }
}
