/**
 * Vertex Gemini on @google/genai for the two callers still on @google-cloud/vertexai.
 *
 * llm-utils.ts (background LLM calls) and vertex-transcribe.ts (voice journal
 * speech-to-text) build their Vertex client with @google-cloud/vertexai, whose
 * generative AI module Google shut down on 2026-06-24. With GENAI_SDK_VERTEX
 * on, they build this client instead: @google/genai with vertexai: true, the
 * SDK gemini-config.ts already uses, on the same project, location and host.
 *
 * It keeps the old client's shape (getGenerativeModel, then generateContent or
 * countTokens, the reply under `response`), so neither caller's request,
 * timeout race, circuit breaker, 429 retry, thinking config or token count
 * changes. The old SDK's per-request `timeout` becomes httpOptions.timeout.
 * Requests carry the billing labels the shared Gemini client sends.
 *
 * Off (the default) the callers build the old client, unchanged. Once this is
 * proven on prod the old branch and the @google-cloud/vertexai dependency go,
 * and the callers can take the @google/genai shape directly.
 *
 * @module config/genai-vertex-client
 */

import { flagOn, type Env } from './env-flag.js';
import {
  geminiBillingLabels,
  withBillingLabels,
  type BillingLabels,
} from './gemini-billing-labels.js';
import { geminiLocation, vertexGenAIOptions } from './vertex-endpoint.js';

type Config = Record<string, unknown>;

interface Part {
  text?: string;
  thought?: boolean;
}

/** A generateContent reply, as both SDKs return it (the old one under `response`). */
export interface GeminiReply {
  candidates?: Array<{ finishReason?: string; content?: { parts?: Part[] } }>;
}

/** What the callers send: the old SDK's request, which @google/genai reads the same. */
interface ModelRequest {
  contents: Array<{ role: string; parts: Array<Record<string, unknown>> }>;
  generationConfig?: Config;
}

/** The old SDK's model: one model name, its options fixed when it was made. */
export interface LegacyShapedModel {
  generateContent: (request: ModelRequest) => Promise<{ response: GeminiReply }>;
  countTokens: (request: Pick<ModelRequest, 'contents'>) => Promise<{ totalTokens?: number }>;
}

/** The old SDK's client: `new VertexAI(...)`. */
export interface LegacyShapedClient {
  getGenerativeModel: (
    params: { model: string },
    options?: { timeout?: number }
  ) => LegacyShapedModel;
}

/** The part of a GoogleGenAI client this uses. */
export interface GenAIModels {
  models: {
    generateContent: (request: {
      model: string;
      contents: ModelRequest['contents'];
      config?: Config;
    }) => Promise<GeminiReply>;
    countTokens: (request: {
      model: string;
      contents: ModelRequest['contents'];
      config?: Config;
    }) => Promise<{ totalTokens?: number }>;
  };
}

/** True when the Vertex callers should build their client on @google/genai. */
export function genaiVertexOn(env: Env = process.env): boolean {
  return flagOn('GENAI_SDK_VERTEX', env);
}

/** `ai` behind the old SDK's getGenerativeModel shape; `labels` go on generateContent. */
export function legacyShaped(ai: GenAIModels, labels?: BillingLabels): LegacyShapedClient {
  return {
    getGenerativeModel({ model }, options) {
      const http: Config =
        options?.timeout !== undefined ? { httpOptions: { timeout: options.timeout } } : {};
      return {
        async generateContent({ contents, generationConfig }) {
          const own = { ...generationConfig, ...http };
          const config = labels ? withBillingLabels(own, labels) : own;
          return { response: await ai.models.generateContent({ model, contents, config }) };
        },
        countTokens: async ({ contents }) =>
          ai.models.countTokens({ model, contents, config: http }),
      };
    },
  };
}

/**
 * A Vertex Gemini client on @google/genai for `project` and `location`
 * (default GEMINI_LOCATION), with the host vertex-endpoint.ts pins.
 */
export async function createGenAIVertexClient(
  project: string,
  location: string = geminiLocation()
): Promise<LegacyShapedClient> {
  const { GoogleGenAI } = await import('@google/genai');
  const ai = new GoogleGenAI(vertexGenAIOptions(project, location));
  return legacyShaped(ai, geminiBillingLabels()); // Vertex takes labels; the shared client sends them too
}
