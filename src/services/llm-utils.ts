/**
 * LLM Utility Functions
 *
 * Provides supplementary LLM capabilities for:
 * - Emotion inference (when keyword detection is uncertain)
 * - Conversation summarization (richer than extraction)
 * - Intent disambiguation
 * - Context enrichment
 *
 * These are NOT for main conversation - that goes through the realtime model.
 * These are for background analysis that enhances the agent's understanding.
 *
 * Uses Vertex AI (enterprise tier) for higher quotas than consumer Google AI API.
 *
 * @module services/llm-utils
 */

import {
  getExtractionModel,
  getGeminiClient,
  getOpenAIFallbackModel,
  LLM_TIMEOUT_MS,
  MAX_TOKENS_MEDIUM,
  TEMP_EXTRACTION,
  vertexOptions,
} from '../config/gemini-config.js';
import {
  CIRCUIT_FAILURE_THRESHOLD,
  CIRCUIT_RESET_TIMEOUT_MS,
  CIRCUIT_SUCCESS_THRESHOLD,
} from '../config/resilience-config.js';
import { TimeoutError, withTimeout } from '../utils/async.js';
import { CircuitOpenError, getCircuitBreaker } from '../utils/circuit-breaker.js';
import { getLogger } from '../utils/safe-logger.js';
import { vertexText, type VertexTextModel } from './llm/vertex-text.js';
import { claudeText, routesToClaude, type LLMTask } from './llm/claude-text.js';
import { useVertexAI, vertexProject } from '../config/vertex-flag.js';
import { createGenAIVertexClient, genaiVertexOn } from '../config/genai-vertex-client.js';

// Check if Vertex AI is explicitly enabled
const USE_VERTEX_AI = useVertexAI();

// ============================================================================
// CIRCUIT BREAKERS
// ============================================================================

const vertexAICircuitBreaker = getCircuitBreaker('vertex-ai', {
  failureThreshold: CIRCUIT_FAILURE_THRESHOLD,
  resetTimeout: CIRCUIT_RESET_TIMEOUT_MS,
  successThreshold: CIRCUIT_SUCCESS_THRESHOLD,
});

const openAICircuitBreaker = getCircuitBreaker('openai', {
  failureThreshold: CIRCUIT_FAILURE_THRESHOLD,
  resetTimeout: CIRCUIT_RESET_TIMEOUT_MS,
  successThreshold: CIRCUIT_SUCCESS_THRESHOLD,
});

// ============================================================================
// TYPES
// ============================================================================

export type LLMProvider = 'vertex' | 'openai' | 'anthropic';

export interface LLMCallOptions {
  maxTokens?: number;
  temperature?: number;
  timeout?: number;
  /** Retry a Vertex 429 three times (0.5s, 1s, 2s). Default: no retry. */
  retry429?: boolean;
  task?: LLMTask; // CLAUDE_LLM_TASKS can route this background job to Claude first
}

const is429 = (error: unknown): boolean => /429|RESOURCE_EXHAUSTED/.test(String(error));
const retries429 = (o: LLMCallOptions): number => (o.retry429 ? 3 : 0);

// ============================================================================
// VERTEX AI (Primary) - Enterprise tier with higher quotas
// ============================================================================

interface VertexAIClient {
  getGenerativeModel: (config: { model: string }) => VertexTextModel;
}

let vertexAIClient: VertexAIClient | null = null;
// Concurrent callers share one initialization promise instead of each starting their own.
let vertexAIClientInitPromise: Promise<VertexAIClient | null> | null = null;

async function getVertexAIClient(): Promise<VertexAIClient | null> {
  // Fast path: return cached client
  if (vertexAIClient) return vertexAIClient;

  // If initialization is already in progress, wait for it
  if (vertexAIClientInitPromise) {
    return vertexAIClientInitPromise;
  }

  // Start initialization and store the promise so concurrent callers can wait
  vertexAIClientInitPromise = initializeVertexAIClient();
  return vertexAIClientInitPromise;
}

async function initializeVertexAIClient(): Promise<VertexAIClient | null> {
  try {
    // VERTEX_PROJECT, else the GCP project from the environment (same as Firestore)
    const projectId =
      vertexProject() || process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT_ID || 'johnb-2025';
    const options = vertexOptions(projectId, process.env.VERTEX_AI_LOCATION || undefined);
    const genai = genaiVertexOn(); // GENAI_SDK_VERTEX: the same client on @google/genai
    getLogger().info({ ...options, genai }, 'Initializing Vertex AI client...');
    if (genai) {
      vertexAIClient = await createGenAIVertexClient(projectId, options.location);
    } else {
      const { VertexAI } = await import('@google-cloud/vertexai');
      vertexAIClient = new VertexAI(options) as unknown as VertexAIClient;
    }
    getLogger().info('Vertex AI client initialized successfully (enterprise quotas)');
    return vertexAIClient;
  } catch (error) {
    getLogger().warn({ error: String(error) }, 'Failed to initialize Vertex AI client');
    // Clear promise so retry is possible
    vertexAIClientInitPromise = null;
    return null;
  }
}

/** Startup warm-up (call-path-warmup.ts): build the client before a call's first turn does. */
export async function warmVertexClient(): Promise<boolean> {
  return (await getVertexAIClient()) !== null;
}

/**
 * Call Vertex AI (Gemini) for supplementary analysis
 * Uses enterprise tier with much higher quotas than consumer API
 */
async function callVertexAI(
  prompt: string,
  options: LLMCallOptions = {},
  attempt = 0
): Promise<string | null> {
  // Check circuit breaker first
  if (!vertexAICircuitBreaker.canRequest()) {
    getLogger().warn('Vertex AI circuit breaker is open, skipping request');
    return null;
  }

  try {
    const client = await getVertexAIClient();
    if (!client) {
      getLogger().warn('Vertex AI client is null - initialization failed');
      return null;
    }

    const {
      maxTokens = MAX_TOKENS_MEDIUM,
      temperature = TEMP_EXTRACTION,
      timeout = LLM_TIMEOUT_MS,
    } = options;

    try {
      // The timeout races inside the breaker, so a model that hangs counts as a failure (#3872).
      const response = await vertexAICircuitBreaker.execute(async () => {
        // Use Vertex AI SDK - extraction model for supplementary analysis
        // NOTE: Do NOT use getDefaultModel() as it may return a realtime-only model
        // that doesn't work with generateContent API
        const name = getExtractionModel();
        const model = client.getGenerativeModel({ model: name });
        return withTimeout(vertexText(model, name, prompt, maxTokens, temperature), timeout);
      });

      return typeof response === 'string' ? response : null;
    } catch (error) {
      if (error instanceof TimeoutError) {
        getLogger().debug('LLM call timed out');
        return null;
      }
      if (error instanceof CircuitOpenError) {
        getLogger().debug('Vertex AI circuit breaker opened');
        return null;
      }
      throw error;
    }
  } catch (error) {
    if (is429(error) && attempt < retries429(options)) {
      const delayMs = 500 * 2 ** attempt;
      getLogger().debug({ attempt: attempt + 1, delayMs }, 'Vertex AI 429, retrying with backoff');
      await new Promise((resolve) => {
        setTimeout(resolve, delayMs);
      });
      return callVertexAI(prompt, options, attempt + 1);
    }
    getLogger().warn({ error: String(error) }, 'Vertex AI call failed');
    return null;
  }
}

// ============================================================================
// GEMINI API (Consumer tier - used when USE_VERTEX_AI=false)
// ============================================================================

const geminiAPICircuitBreaker = getCircuitBreaker('gemini-api', {
  failureThreshold: 3,
  resetTimeout: 30000,
  successThreshold: 2,
});

/**
 * Call Gemini API for supplementary analysis
 * Uses consumer tier (via centralized gemini-config client)
 */
async function callGeminiAPI(prompt: string, options: LLMCallOptions = {}): Promise<string | null> {
  // Check circuit breaker first
  if (!geminiAPICircuitBreaker.canRequest()) {
    getLogger().warn('Gemini API circuit breaker is open, skipping request');
    return null;
  }

  try {
    const client = await getGeminiClient();
    if (!client) {
      getLogger().warn('Gemini API client is null - not configured');
      return null;
    }

    const {
      maxTokens = MAX_TOKENS_MEDIUM,
      temperature = TEMP_EXTRACTION,
      timeout = LLM_TIMEOUT_MS,
    } = options;

    try {
      // The timeout races inside the breaker, so a model that hangs counts as a failure (#3872).
      const response = await geminiAPICircuitBreaker.execute(async () => {
        // Use centralized Gemini client (respects USE_VERTEX_AI setting)
        // NOTE: Use extraction model, NOT default model (may be realtime-only)
        const model = (
          client as {
            models: {
              generateContent: (params: {
                model: string;
                contents: string;
                config?: { maxOutputTokens?: number; temperature?: number };
              }) => Promise<{ text?: string }>;
            };
          }
        ).models.generateContent({
          model: getExtractionModel(),
          contents: prompt,
          config: {
            maxOutputTokens: maxTokens,
            temperature,
          },
        });
        const result = await withTimeout(model, timeout);
        return result?.text?.trim() || null;
      });

      return typeof response === 'string' ? response : null;
    } catch (error) {
      if (error instanceof TimeoutError) {
        getLogger().debug('Gemini API call timed out');
        return null;
      }
      if (error instanceof CircuitOpenError) {
        getLogger().debug('Gemini API circuit breaker opened');
        return null;
      }
      throw error;
    }
  } catch (error) {
    getLogger().warn({ error: String(error) }, 'Gemini API call failed');
    return null;
  }
}

// ============================================================================
// OPENAI (Fallback)
// ============================================================================

let openAIClient: unknown = null;
// FIX: Use Promise-based singleton to prevent race condition (same pattern as Vertex AI)
let openAIClientInitPromise: Promise<unknown> | null = null;

async function getOpenAIClient(): Promise<unknown> {
  // Fast path: return cached client
  if (openAIClient) return openAIClient;

  // If initialization is already in progress, wait for it
  if (openAIClientInitPromise) {
    return openAIClientInitPromise;
  }

  // Start initialization and store the promise
  openAIClientInitPromise = initializeOpenAIClient();
  return openAIClientInitPromise;
}

async function initializeOpenAIClient(): Promise<unknown> {
  try {
    const OpenAI = (await import('openai')).default;
    const apiKey = process.env.OPENAI_API_KEY;

    if (!apiKey) {
      openAIClientInitPromise = null;
      return null;
    }

    openAIClient = new OpenAI({ apiKey });
    return openAIClient;
  } catch {
    openAIClientInitPromise = null;
    return null;
  }
}

async function callOpenAI(prompt: string, options: LLMCallOptions = {}): Promise<string | null> {
  // Check circuit breaker first
  if (!openAICircuitBreaker.canRequest()) {
    getLogger().debug('OpenAI circuit breaker is open, skipping request');
    return null;
  }

  try {
    const client = await getOpenAIClient();
    if (!client) return null;

    const { maxTokens = 500, temperature = 0.3, timeout = 5000 } = options;

    const response = await openAICircuitBreaker.execute(async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeout);
      try {
        return await (
          client as {
            chat: {
              completions: {
                create: (
                  params: {
                    model: string;
                    messages: Array<{ role: string; content: string }>;
                    max_tokens: number;
                    temperature: number;
                  },
                  requestOpts?: { signal?: AbortSignal }
                ) => Promise<{ choices: Array<{ message: { content: string } }> }>;
              };
            };
          }
        ).chat.completions.create(
          {
            model: getOpenAIFallbackModel(),
            messages: [{ role: 'user', content: prompt }],
            max_tokens: maxTokens,
            temperature,
          },
          { signal: controller.signal }
        );
      } finally {
        clearTimeout(timer);
      }
    });

    if (!response) return null;
    return response.choices[0]?.message?.content || null;
  } catch (error) {
    if (error instanceof CircuitOpenError) {
      getLogger().debug('OpenAI circuit breaker opened');
      return null;
    }
    getLogger().debug({ error: String(error) }, 'OpenAI call failed');
    return null;
  }
}

// ============================================================================
// UNIFIED LLM CALL
// ============================================================================

/**
 * Make a supplementary LLM call with automatic fallback
 *
 * A call whose task is listed in CLAUDE_LLM_TASKS tries Claude first (llm/claude-text.ts).
 * Then priority depends on USE_VERTEX_AI setting:
 * - If USE_VERTEX_AI=true (default): Vertex AI → OpenAI → null
 * - If USE_VERTEX_AI=false: Gemini API (consumer) → OpenAI → null
 *
 * Use this for:
 * - Emotion inference when keyword detection is uncertain
 * - Conversation summarization
 * - Intent disambiguation
 *
 * DO NOT use for main conversation responses (those go through realtime model)
 */
export async function callLLM(
  prompt: string,
  options: LLMCallOptions = {}
): Promise<string | null> {
  const claude = routesToClaude(options.task) ? await claudeText(prompt, options) : null;
  if (claude) return claude;
  if (USE_VERTEX_AI) {
    // Try Vertex AI first (enterprise tier with higher quotas)
    const vertexResult = await callVertexAI(prompt, options);
    if (vertexResult) return vertexResult;
  } else {
    // USE_VERTEX_AI=false: Use consumer Gemini API
    const geminiResult = await callGeminiAPI(prompt, options);
    if (geminiResult) return geminiResult;
  }

  // Fall back to OpenAI
  const openAIResult = await callOpenAI(prompt, options);
  if (openAIResult) return openAIResult;

  getLogger().debug('All LLM providers failed or unavailable');
  return null;
}

/**
 * Make an LLM call that expects JSON response
 * Parses the response and returns the object
 */
export async function callLLMForJSON<T>(
  prompt: string,
  options: LLMCallOptions = {}
): Promise<T | null> {
  const response = await callLLM(prompt, options);
  if (!response) return null;

  try {
    // Extract JSON from response (might have markdown code blocks)
    const jsonMatch = response.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      getLogger().debug('LLM response did not contain JSON');
      return null;
    }

    return JSON.parse(jsonMatch[0]) as T;
  } catch (error) {
    getLogger().debug({ error: String(error) }, 'Failed to parse LLM JSON response');
    return null;
  }
}

// ============================================================================
// SPECIALIZED LLM FUNCTIONS
// ============================================================================

/**
 * Create LLM call function for emotion detection
 * This can be passed to EmotionDetector.detectWithLLM()
 */
export function createEmotionLLMCaller(): (prompt: string) => Promise<string> {
  return async (prompt: string) => {
    const result = await callLLM(prompt, {
      maxTokens: 200,
      temperature: 0.2,
      timeout: 3000,
    });
    return result || '';
  };
}

/**
 * Create LLM call function for summarization
 * This can be passed to summarizeWithLLM()
 */
export function createSummarizationLLMCaller(): (prompt: string) => Promise<string> {
  return async (prompt: string) => {
    const result = await callLLM(prompt, {
      maxTokens: 1000,
      temperature: 0.4,
      timeout: 10000,
      task: 'summary',
    });
    return result || '';
  };
}

export default {
  callLLM,
  callLLMForJSON,
  createEmotionLLMCaller,
  createSummarizationLLMCaller,
};
