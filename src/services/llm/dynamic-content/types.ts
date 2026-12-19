/**
 * Shared types for the LLM Dynamic Content Generator.
 *
 * @module services/llm/dynamic-content/types
 */

export type ContentType =
  | 'thinking_phrase'
  | 'empathetic_reflection'
  | 'music_interjection'
  | 'question_followup'
  | 'proactive_starter'
  | 'active_listening'
  | 'post_music_checkin'
  | 'celebration'
  | 'greeting'
  | 'closing'
  | 'transition'
  | 'encouragement'
  | 'acknowledgment'
  | 'clarification'
  | 'summary_intro'
  | 'humor';

export interface ContentContext {
  contentType: ContentType;
  personaId?: string;
  emotion?: string;
  userMessage?: string;
  topic?: string;
  metadata?: Record<string, unknown>;
}

export interface GeneratedContent {
  content: string;
  ssml?: string;
  source: 'llm' | 'template';
  generatedAt: number;
}

export interface ContentGeneratorConfig {
  voiceDna: string;
  templates: string[];
  buildPrompt: (context: ContentContext) => string;
  maxTokens?: number;
  temperature?: number;
  timeout?: number;
  cacheTtl?: number;
}

export interface ContentMetrics {
  totalRequests: number;
  llmHits: number;
  cacheHits: number;
  templateFallbacks: number;
  llmFailures: number;
  avgLatencyMs: number;
  byType: Record<
    string,
    {
      requests: number;
      llmHits: number;
      cacheHits: number;
      fallbacks: number;
      avgLatencyMs: number;
    }
  >;
  lastReset: number;
}
