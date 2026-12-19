/**
 * LLM Dynamic Content Generator
 *
 * Shared utility for generating dynamic, contextual voice content via LLM
 * with caching, pre-warming, and template fallbacks. Decomposed into cohesive
 * sub-modules under `./dynamic-content/`.
 *
 * @module services/llm-dynamic-content
 */

import { getLogger } from '../../utils/safe-logger.js';
import { callLLM } from '../llm-utils.js';
import { registerConversationalContentGenerators } from './dynamic-content/conversational-generators.js';
import { registerCoreContentGenerators } from './dynamic-content/core-generators.js';
import {
  getContentMetrics,
  getMetricsSummary,
  recordContentMetric,
  resetContentMetrics,
} from './dynamic-content/metrics.js';
import type {
  ContentContext,
  ContentGeneratorConfig,
  ContentType,
  GeneratedContent,
} from './dynamic-content/types.js';
import { FERNI_VOICE_DNA } from './dynamic-content/voice-dna.js';

export type {
  ContentContext,
  ContentGeneratorConfig,
  ContentType,
  GeneratedContent,
} from './dynamic-content/types.js';
export { FERNI_VOICE_DNA } from './dynamic-content/voice-dna.js';
export {
  getContentMetrics,
  getMetricsSummary,
  resetContentMetrics,
} from './dynamic-content/metrics.js';

const log = getLogger();

interface CacheEntry {
  content: string;
  ssml?: string;
  generatedAt: number;
}

const contentCache = new Map<string, CacheEntry>();
const pendingGenerations = new Map<string, Promise<GeneratedContent | null>>();
const generators = new Map<ContentType, ContentGeneratorConfig>();
const DEFAULT_CACHE_TTL_MS = 30 * 60 * 1000;
const MAX_CACHE_SIZE = 500;

function getCacheKey(contentType: ContentType, context: ContentContext): string {
  const parts = [
    contentType,
    context.personaId ?? 'default',
    context.emotion ?? '',
    context.topic ?? '',
    context.userMessage?.slice(0, 50) ?? '',
  ];
  return parts.join(':');
}

function cleanCache(): void {
  if (contentCache.size <= MAX_CACHE_SIZE) return;
  const entries = [...contentCache.entries()].sort((a, b) => a[1].generatedAt - b[1].generatedAt);
  const toRemove = entries.slice(0, entries.length - MAX_CACHE_SIZE);
  for (const [key] of toRemove) {
    contentCache.delete(key);
  }
}

export function registerContentGenerator(
  contentType: ContentType,
  config: ContentGeneratorConfig
): void {
  generators.set(contentType, config);
  log.debug({ contentType }, '📝 Registered LLM content generator');
}

async function runGeneration(
  context: ContentContext,
  generator: ContentGeneratorConfig,
  cacheKey: string
): Promise<GeneratedContent | null> {
  const startTime = Date.now();
  try {
    const prompt = generator.buildPrompt(context);
    const result = await callLLM(prompt, {
      maxTokens: generator.maxTokens ?? 100,
      temperature: generator.temperature ?? 0.8,
      timeout: generator.timeout ?? 3000,
      retry429: true,
    });
    const latencyMs = Date.now() - startTime;

    if (result !== null && result !== '') {
      const cleaned = result.trim().replace(/^["']|["']$/g, '');
      const entry: CacheEntry = {
        content: cleaned,
        ssml: `<break time="150ms"/>${cleaned}`,
        generatedAt: Date.now(),
      };
      contentCache.set(cacheKey, entry);
      cleanCache();

      log.debug(
        { contentType: context.contentType, contentLen: cleaned.length, latencyMs },
        '📝 LLM content generated'
      );
      recordContentMetric(context.contentType, 'llm_hit', latencyMs);

      return {
        content: cleaned,
        ssml: entry.ssml,
        source: 'llm',
        generatedAt: entry.generatedAt,
      };
    }

    recordContentMetric(context.contentType, 'failure');
    return null;
  } catch (error) {
    log.warn({ error: String(error) }, '📝 LLM content generation failed');
    recordContentMetric(context.contentType, 'failure');
    return null;
  } finally {
    pendingGenerations.delete(cacheKey);
  }
}

export async function generateContent(context: ContentContext): Promise<GeneratedContent | null> {
  if (process.env.LLM_DYNAMIC_CONTENT_ENABLED === 'false') {
    log.debug({ contentType: context.contentType }, '📝 LLM content disabled, using templates');
    return null;
  }

  const generator = generators.get(context.contentType);
  if (!generator) {
    log.warn({ contentType: context.contentType }, 'No generator registered for content type');
    return null;
  }

  const cacheKey = getCacheKey(context.contentType, context);
  const cacheTtl = generator.cacheTtl ?? DEFAULT_CACHE_TTL_MS;
  const cached = contentCache.get(cacheKey);
  if (cached && Date.now() - cached.generatedAt < cacheTtl) {
    log.debug({ contentType: context.contentType }, '📝 Using cached LLM content');
    recordContentMetric(context.contentType, 'cache_hit');
    return {
      content: cached.content,
      ssml: cached.ssml,
      source: 'llm',
      generatedAt: cached.generatedAt,
    };
  }

  const pending = pendingGenerations.get(cacheKey);
  if (pending) return pending;

  const generationPromise = runGeneration(context, generator, cacheKey);
  pendingGenerations.set(cacheKey, generationPromise);
  return generationPromise;
}

export function getContentSync(context: ContentContext): GeneratedContent | null {
  const generator = generators.get(context.contentType);
  if (!generator) return null;

  const cacheKey = getCacheKey(context.contentType, context);
  const cacheTtl = generator.cacheTtl ?? DEFAULT_CACHE_TTL_MS;
  const cached = contentCache.get(cacheKey);
  if (cached && Date.now() - cached.generatedAt < cacheTtl) {
    return {
      content: cached.content,
      ssml: cached.ssml,
      source: 'llm',
      generatedAt: cached.generatedAt,
    };
  }

  void generateContent(context);
  return null;
}

export function getContentWithFallback(context: ContentContext): GeneratedContent {
  const generator = generators.get(context.contentType);
  const llmContent = getContentSync(context);
  if (llmContent) return llmContent;

  recordContentMetric(context.contentType, 'fallback');
  if (generator && generator.templates.length > 0) {
    const template = generator.templates[Math.floor(Math.random() * generator.templates.length)];
    return {
      content: template,
      ssml: `<break time="150ms"/>${template}`,
      source: 'template',
      generatedAt: Date.now(),
    };
  }

  return {
    content: '',
    source: 'template',
    generatedAt: Date.now(),
  };
}

async function delay(ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
}

export async function prewarmContent(contexts: ContentContext[]): Promise<void> {
  const STAGGER_DELAY_MS = 200;

  const succeeded = await contexts.reduce<Promise<number>>(async (accPromise, ctx, index) => {
    let count = await accPromise;
    try {
      await generateContent(ctx);
      count++;
    } catch {
      // Logged inside generateContent
    }
    if (index < contexts.length - 1) {
      await delay(STAGGER_DELAY_MS);
    }
    return count;
  }, Promise.resolve(0));

  log.debug({ count: contexts.length, succeeded }, '📝 Pre-warmed content cache');
}

export function clearContentCache(contentType?: ContentType): void {
  if (contentType) {
    for (const key of contentCache.keys()) {
      if (key.startsWith(contentType)) {
        contentCache.delete(key);
      }
    }
  } else {
    contentCache.clear();
  }
  pendingGenerations.clear();
}

export function getContentCacheStats(): {
  size: number;
  pendingGenerations: number;
  byType: Record<string, number>;
} {
  const byType: Record<string, number> = {};
  for (const key of contentCache.keys()) {
    const type = key.split(':')[0];
    byType[type] = (byType[type] ?? 0) + 1;
  }

  return {
    size: contentCache.size,
    pendingGenerations: pendingGenerations.size,
    byType,
  };
}

registerCoreContentGenerators(registerContentGenerator);
registerConversationalContentGenerators(registerContentGenerator);

export default {
  registerContentGenerator,
  generateContent,
  getContentSync,
  getContentWithFallback,
  prewarmContent,
  clearContentCache,
  getContentCacheStats,
  getContentMetrics,
  resetContentMetrics,
  getMetricsSummary,
  FERNI_VOICE_DNA,
};
