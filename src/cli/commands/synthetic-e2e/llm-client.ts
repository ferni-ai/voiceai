/**
 * Unified LLM client for Synthetic E2E testing (Vertex AI Express, Vertex AI ADC, and Developer API).
 *
 * @module cli/commands/synthetic-e2e/llm-client
 */

import type { GoogleGenAI } from '@google/genai';
import {
  SchemaType,
  VertexAI,
  type FunctionDeclaration,
  type FunctionDeclarationSchemaProperty,
} from '@google-cloud/vertexai';
import { vertexOptions } from '../../../config/gemini-config.js';
import { useVertexAI } from '../../../config/vertex-flag.js';
import { ApiKeyManager } from './api-key-manager.js';
import { sleepMs } from './rate-limiter.js';
import type { GenerateContentResult, SimpleFunctionDeclaration } from './types.js';

const MODEL = 'gemini-3.5-flash';

const USE_VERTEX_AI = useVertexAI();
const { VERTEX_AI_API_KEY } = process.env;
const VERTEX_PROJECT =
  process.env.GOOGLE_CLOUD_PROJECT || process.env.GCP_PROJECT_ID || 'johnb-2025';
const VERTEX = vertexOptions(VERTEX_PROJECT);
const VERTEX_API_ENDPOINT = `https://${VERTEX.apiEndpoint}/v1/projects/${VERTEX_PROJECT}/locations/${VERTEX.location}/publishers/google/models`;

interface ResponsePartLike {
  functionCall?: { name?: string; args?: unknown };
  text?: string;
}

interface RawVertexResponse {
  candidates?: Array<{
    content?: {
      parts?: ResponsePartLike[];
    };
  }>;
}

function toSchemaType(typeName: string): SchemaType {
  switch (typeName.toLowerCase()) {
    case 'number':
      return SchemaType.NUMBER;
    case 'integer':
      return SchemaType.INTEGER;
    case 'boolean':
      return SchemaType.BOOLEAN;
    case 'array':
      return SchemaType.ARRAY;
    case 'object':
      return SchemaType.OBJECT;
    default:
      return SchemaType.STRING;
  }
}

function toVertexDeclarations(tools: SimpleFunctionDeclaration[]): FunctionDeclaration[] {
  return tools.map((tool) => {
    const properties: Record<string, FunctionDeclarationSchemaProperty> = {};
    for (const [key, prop] of Object.entries(tool.parameters.properties)) {
      properties[key] = {
        type: toSchemaType(prop.type),
        description: prop.description,
      };
    }
    return {
      name: tool.name,
      description: tool.description,
      parameters: {
        type: toSchemaType(tool.parameters.type),
        properties,
        required: tool.parameters.required,
      },
    };
  });
}

function extractParts(parts: readonly ResponsePartLike[]): GenerateContentResult {
  let functionCall: { name: string; args: Record<string, unknown> } | undefined;
  let text = '';

  for (const part of parts) {
    if (part.functionCall) {
      functionCall = {
        name: part.functionCall.name ?? '',
        args: (part.functionCall.args as Record<string, unknown> | undefined) ?? {},
      };
    }
    if (part.text) {
      text += part.text;
    }
  }

  return { functionCall, text };
}

export interface SyntheticLlmClientConfig {
  tools: SimpleFunctionDeclaration[];
  systemPrompt: string;
  createDeveloperGenAI: (apiKey: string) => GoogleGenAI;
}

export class SyntheticLlmClient {
  private keyManager: ApiKeyManager | null = null;
  private vertexAI: VertexAI | null = null;
  private useVertex: boolean;
  private tools: SimpleFunctionDeclaration[];
  private vertexDeclarations: FunctionDeclaration[];
  private systemPrompt: string;
  private createDeveloperGenAI: (apiKey: string) => GoogleGenAI;

  constructor(config: SyntheticLlmClientConfig) {
    this.tools = config.tools;
    this.vertexDeclarations = toVertexDeclarations(config.tools);
    this.systemPrompt = config.systemPrompt;
    this.createDeveloperGenAI = config.createDeveloperGenAI;
    this.useVertex = USE_VERTEX_AI;

    if (this.useVertex) {
      if (VERTEX_AI_API_KEY) {
        console.log(`🌐 Using Vertex AI Express with API key (project: ${VERTEX_PROJECT})`);
        console.log('   ✓ Separate quota pool from Generative Language API');
        console.log('   ✓ No ADC required - using API key authentication');
      } else {
        console.log(
          `🌐 Using Vertex AI with ADC (project: ${VERTEX_PROJECT}, location: ${VERTEX.location})`
        );
        console.log('   Vertex AI has separate quotas from Generative Language API');
        this.vertexAI = new VertexAI(VERTEX);
      }
    } else {
      this.keyManager = new ApiKeyManager();
    }
  }

  async generateContent(promptText: string): Promise<GenerateContentResult> {
    if (this.useVertex && VERTEX_AI_API_KEY) {
      return this.generateViaVertexExpress(promptText, VERTEX_AI_API_KEY);
    }
    if (this.useVertex && this.vertexAI) {
      return this.generateViaVertexAdc(promptText, this.vertexAI);
    }
    return this.generateViaGenAI(promptText);
  }

  private async generateViaVertexExpress(
    promptText: string,
    apiKey: string
  ): Promise<GenerateContentResult> {
    const url = `${VERTEX_API_ENDPOINT}/${MODEL}:generateContent?key=${apiKey}`;
    const requestBody = {
      contents: [{ role: 'user', parts: [{ text: promptText }] }],
      systemInstruction: { parts: [{ text: this.systemPrompt }] },
      tools: [{ functionDeclarations: this.tools }],
      generationConfig: { temperature: 0.7, maxOutputTokens: 500 },
    };

    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Vertex AI error ${response.status}: ${errorText}`);
    }

    const data = (await response.json()) as RawVertexResponse;
    const parts = data.candidates?.[0]?.content?.parts ?? [];
    return extractParts(parts);
  }

  private async generateViaVertexAdc(
    promptText: string,
    vertexAI: VertexAI
  ): Promise<GenerateContentResult> {
    const model = vertexAI.getGenerativeModel({
      model: MODEL,
      generationConfig: { temperature: 0.7, maxOutputTokens: 500 },
      tools: [{ functionDeclarations: this.vertexDeclarations }],
      systemInstruction: this.systemPrompt,
    });

    const result = await model.generateContent({
      contents: [{ role: 'user', parts: [{ text: promptText }] }],
    });

    const { response } = result;
    const parts = response.candidates?.[0]?.content?.parts ?? [];
    return extractParts(parts);
  }

  private async generateViaGenAI(promptText: string): Promise<GenerateContentResult> {
    const { keyManager } = this;
    if (!keyManager) {
      throw new Error('API key manager not initialized (using Vertex AI mode)');
    }

    const maxRetries = keyManager.getStats().total;
    let lastError: unknown;

    for (let attempt = 0; attempt < maxRetries; attempt++) {
      try {
        const genai = this.createDeveloperGenAI(keyManager.getCurrentKey());
        const request = {
          model: MODEL,
          contents: [{ role: 'user', parts: [{ text: promptText }] }],
          config: {
            tools: [{ functionDeclarations: this.tools as unknown[] }],
            temperature: 0.7,
            maxOutputTokens: 500,
          },
          systemInstruction: this.systemPrompt,
        } as Parameters<typeof genai.models.generateContent>[0];

        const response = await genai.models.generateContent(request);
        const parts = response.candidates?.[0]?.content?.parts ?? [];
        return extractParts(parts);
      } catch (error) {
        lastError = error;
        if (keyManager.isRateLimitError(error)) {
          keyManager.markCurrentExhausted();
          await sleepMs(1000);
        } else {
          throw error;
        }
      }
    }

    throw lastError instanceof Error ? lastError : new Error('All API keys exhausted');
  }
}
