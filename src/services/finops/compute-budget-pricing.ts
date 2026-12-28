/**
 * Unified USD compute metering anchored on finops-prices.ts list rates.
 *
 * Covers every billable unit governed by the Compute Budget Governor:
 * - audio/STT seconds (PRICING.stt)
 * - LLM input/output tokens (PRICING.llm)
 * - TTS characters (PRICING.tts)
 * - LiveKit session transport minutes (PRICING.livekit)
 * - Confidential TEE compute minutes/tokens (OpenPcc uplift)
 * - Nightly/weekly Dreaming runs (derived from flash-lite token budget)
 *
 * Pure module with zero mutable state.
 *
 * @module services/finops/compute-budget-pricing
 */

import { PRICING } from '../observability/finops-prices.js';

type MeteredTtsProvider = keyof typeof PRICING.tts;
type MeteredSttProvider = keyof typeof PRICING.stt;
type DreamingRunKind = 'standard' | 'light';

export interface ComputeUsageEvent {
  readonly sttSeconds?: number;
  readonly sttProvider?: MeteredSttProvider;
  readonly llmModel?: string;
  readonly llmInputTokens?: number;
  readonly llmOutputTokens?: number;
  readonly ttsCharacters?: number;
  readonly ttsProvider?: MeteredTtsProvider;
  readonly sessionMinutes?: number;
  readonly teeMinutes?: number;
  readonly teeTokens?: number;
  readonly dreamingRuns?: number;
  readonly dreamingKind?: DreamingRunKind;
}

export interface ComputeCostBreakdown {
  readonly sttUsd: number;
  readonly llmUsd: number;
  readonly ttsUsd: number;
  readonly livekitUsd: number;
  readonly teeUsd: number;
  readonly dreamingUsd: number;
  readonly totalUsd: number;
}

/** Confidential TEE compute uplift rates (GCP Confidential H100/TDX enclave). */
const TEE_COMPUTE_RATES = {
  perMinuteUsd: 0.0012,
  per1KTokensUsd: 0.00025,
} as const;

const FLASH_LITE_RATE = PRICING.llm['gemini-3.5-flash-lite'];

/** Per-run Dreaming rates anchored directly on PRICING.llm['gemini-3.5-flash-lite']. */
const DREAMING_RUN_RATES = {
  standardRunUsd: 25 * FLASH_LITE_RATE.inputPer1KTokens + 4 * FLASH_LITE_RATE.outputPer1KTokens,
  lightRunUsd: 8 * FLASH_LITE_RATE.inputPer1KTokens + 1.5 * FLASH_LITE_RATE.outputPer1KTokens,
} as const;

function nonNegative(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return value;
}

function resolveLlmRate(model: string | undefined): {
  readonly inputPer1KTokens: number;
  readonly outputPer1KTokens: number;
} {
  if (model === 'gemini-3.5-flash') {
    return PRICING.llm['gemini-3.5-flash'];
  }
  if (model === 'gemini-3.5-flash-lite') {
    return PRICING.llm['gemini-3.5-flash-lite'];
  }
  return PRICING.llm.default;
}

/** Meter a single compute usage event into exact USD cost components. */
export function meterUsageCost(event: ComputeUsageEvent): ComputeCostBreakdown {
  const sttRate =
    event.sttProvider === 'cartesia'
      ? PRICING.stt.cartesia.perMinute
      : PRICING.stt.default.perMinute;
  const sttUsd = (nonNegative(event.sttSeconds) / 60) * sttRate;

  const llmRate = resolveLlmRate(event.llmModel);
  const llmUsd =
    (nonNegative(event.llmInputTokens) / 1000) * llmRate.inputPer1KTokens +
    (nonNegative(event.llmOutputTokens) / 1000) * llmRate.outputPer1KTokens;

  const ttsRate =
    event.ttsProvider === 'cartesia'
      ? PRICING.tts.cartesia.perCharacter
      : PRICING.tts.default.perCharacter;
  const ttsUsd = nonNegative(event.ttsCharacters) * ttsRate;

  const livekitUsd = nonNegative(event.sessionMinutes) * PRICING.livekit.perMinute;

  const teeUsd =
    nonNegative(event.teeMinutes) * TEE_COMPUTE_RATES.perMinuteUsd +
    (nonNegative(event.teeTokens) / 1000) * TEE_COMPUTE_RATES.per1KTokensUsd;

  const dreamingUnit =
    event.dreamingKind === 'light'
      ? DREAMING_RUN_RATES.lightRunUsd
      : DREAMING_RUN_RATES.standardRunUsd;
  const dreamingUsd = nonNegative(event.dreamingRuns) * dreamingUnit;

  const totalUsd = sttUsd + llmUsd + ttsUsd + livekitUsd + teeUsd + dreamingUsd;

  return {
    sttUsd,
    llmUsd,
    ttsUsd,
    livekitUsd,
    teeUsd,
    dreamingUsd,
    totalUsd,
  };
}
