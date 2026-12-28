/**
 * Multimodal Native Audio-IN -> Sonic-3 SSML-OUT Bridge (`NATIVE_AUDIO_IN_UNDERSTANDING`).
 *
 * Allows Gemini Flash/Pro on Vertex to natively HEAR the caller's raw 16 kHz AEC-cleaned
 * voice clip (sarcasm, sighing, choking back tears, laughter, background ambience) on the
 * exact same `google.LLM` turn — while keeping 100% of Ferni's spoken output on Cartesia
 * Sonic-3 + SSML + `PostTTSTransform` + `CrisisGate` + Rust `DuplexMixerOutput`.
 *
 * Implementation notes:
 * - `@livekit/agents` `provider_format/google` serializes non-image `ChatContent` objects as
 *   literal JSON text. Instead of patching the SDK lockfile or polluting saved chat history,
 *   we attach the ephemeral `audio/wav` `inlineData` part in a WeakMap keyed by the per-turn
 *   `ChatContext` copy and inject it directly into the last `role: 'user'` turn's `parts`
 *   array inside `toProviderFormat('google')`.
 * - Preserves attachment across both `chatCtx.copy()` and `buildCachedChatContext()`
 *   (`LLM_CONTEXT_CACHE=on`).
 *
 * @module agents/model-provider/native-audio-in
 */

import type { llm } from '@livekit/agents';
import { flagOn, type Env } from '../../config/env-flag.js';

const MAX_AUDIO_BASE64_CHARS = 320_000; // ~240 KB WAV (~7.5 s 16 kHz mono PCM)

interface InlineAudioPartLike {
  readonly inlineData: {
    readonly mimeType: 'audio/wav';
    readonly data: string;
  };
}

const attachedAudioByCtx = new WeakMap<llm.ChatContext, InlineAudioPartLike>();

interface GoogleTurnLike {
  role?: unknown;
  parts?: unknown[];
}

function bindAudioProviderFormat(ctx: llm.ChatContext, audioPart: InlineAudioPartLike): void {
  if (attachedAudioByCtx.has(ctx)) {
    attachedAudioByCtx.set(ctx, audioPart);
    return;
  }
  attachedAudioByCtx.set(ctx, audioPart);

  const origToProviderFormat = ctx.toProviderFormat.bind(ctx);
  const origCopy = ctx.copy.bind(ctx);

  Object.defineProperty(ctx, 'toProviderFormat', {
    configurable: true,
    value: async (
      format: Parameters<llm.ChatContext['toProviderFormat']>[0],
      opts?: Parameters<llm.ChatContext['toProviderFormat']>[1]
    ) => {
      const result = await origToProviderFormat(format, opts);
      if (format !== 'google') return result;
      const part = attachedAudioByCtx.get(ctx);
      if (!part) return result;
      const turns = Array.isArray(result) ? (result[0] as GoogleTurnLike[] | undefined) : undefined;
      if (!Array.isArray(turns)) return result;
      for (let i = turns.length - 1; i >= 0; i--) {
        const turn = turns[i];
        if (turn?.role === 'user' && Array.isArray(turn.parts)) {
          turn.parts.push({
            inlineData: {
              mimeType: part.inlineData.mimeType,
              data: part.inlineData.data,
            },
          });
          break;
        }
      }
      return result;
    },
  });

  Object.defineProperty(ctx, 'copy', {
    configurable: true,
    value: (opts?: Parameters<llm.ChatContext['copy']>[0]) => {
      const cloned = origCopy(opts);
      const part = attachedAudioByCtx.get(ctx);
      if (part) bindAudioProviderFormat(cloned, part);
      return cloned;
    },
  });
}

/**
 * Attach a bounded 16 kHz WAV `inlineData` clip to an ephemeral outgoing `ChatContext` copy
 * when `NATIVE_AUDIO_IN_UNDERSTANDING=on`. Never mutates saved history.
 */
export function attachNativeAudioInToChatCtx(
  ctx: llm.ChatContext,
  audioPart: InlineAudioPartLike,
  env: Env = process.env
): boolean {
  if (!flagOn('NATIVE_AUDIO_IN_UNDERSTANDING', env)) return false;
  const { data } = audioPart.inlineData;
  if (!data || data.length > MAX_AUDIO_BASE64_CHARS) return false;
  if (audioPart.inlineData.mimeType !== 'audio/wav') return false;
  bindAudioProviderFormat(ctx, audioPart);
  return true;
}

/** Preserve an attached native audio-in clip when constructing a derived `ChatContext` (e.g. explicit cache). */
export function carryNativeAudioIn(source: llm.ChatContext, target: llm.ChatContext): void {
  const part = attachedAudioByCtx.get(source);
  if (part) bindAudioProviderFormat(target, part);
}
