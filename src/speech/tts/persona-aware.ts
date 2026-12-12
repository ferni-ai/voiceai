/** Persona-Aware TTS wrapper with voice switching, accent support, and stream tracking. */
import { CartesiaMarkupFilter, filterCartesiaMarkup } from './cartesia-markup-filter.js';
import { tts } from '@livekit/agents';
import { TTS as CartesiaTTS } from '@livekit/agents-plugin-cartesia';
import {
  CARTESIA_API_VERSION,
  CARTESIA_MODEL,
  getVoiceIdForPersona,
} from '../../config/voice-ids.js';
import { forwardTtsEvents } from './forward-tts-events.js';
import { prewarmReplyVoice } from './prewarm-voice.js';
import { withAlignedTranscript } from './aligned-transcript.js';
import type { PersonaVoiceConfig } from './types.js';

// ============================================================================
// ACCENT TYPES
// ============================================================================

export type EnglishAccent = 'american' | 'british' | 'australian' | 'indian';
export const DEFAULT_ACCENT: EnglishAccent = 'american';
export const SUPPORTED_ACCENTS: EnglishAccent[] = ['american', 'british', 'australian', 'indian'];

// ============================================================================
// CARTESIA TTS FACTORY
// ============================================================================

function createCartesiaTTSInstance(voiceId: string): CartesiaTTS {
  return new CartesiaTTS({
    model: CARTESIA_MODEL,
    apiVersion: CARTESIA_API_VERSION,
    voice: voiceId,
    language: 'en',
    sampleRate: 24000,
    encoding: 'pcm_s16le',
  });
}

// ============================================================================
// LAZY-LOADED LOGGER
// ============================================================================

// Logger is lazy-loaded to avoid import chain in lightweight contexts
let _logger: { info: Function; debug: Function; warn: Function; error: Function } | null = null;

async function getLogger() {
  if (!_logger) {
    try {
      const { getLogger: _getLogger } = await import('../../utils/safe-logger.js');
      _logger = _getLogger();
    } catch {
      // Fallback to console in contexts where logger isn't available
      _logger = {
        info: (data: unknown, msg: string) => console.log(`[PersonaAwareTTS] ${msg}`, data),
        debug: (data: unknown, msg: string) => console.debug(`[PersonaAwareTTS] ${msg}`, data),
        warn: (data: unknown, msg: string) => console.warn(`[PersonaAwareTTS] ${msg}`, data),
        error: (data: unknown, msg: string) => console.error(`[PersonaAwareTTS] ${msg}`, data),
      };
    }
  }
  return _logger;
}

// Sync logger for hot paths (uses cached logger or fallback)
function log(level: 'info' | 'debug' | 'warn' | 'error', data: unknown, msg: string) {
  if (_logger) {
    _logger[level](data, msg);
  } else {
    // Fallback for before async init
    process.stderr.write(`[PersonaAwareTTS] ${msg} ${JSON.stringify(data)}\n`);
  }
}

// ============================================================================
// PERSONA-AWARE TTS CLASS
// ============================================================================

/**
 * Persona-Aware TTS
 *
 * A TTS implementation that uses the voice configuration from a PersonaConfig.
 * This allows each persona (Ferni, Peter John, etc.) to have its own distinct voice.
 *
 * Features:
 * - VOICE SWITCHING: Call switchVoice() to change voices at runtime
 * - ACCENT SUPPORT: Pass a localized voice ID for British/Australian/Indian
 * - THREAD SAFETY: Voice switches are synchronized during active synthesis
 */
export class PersonaAwareTTS extends tts.TTS {
  readonly label = 'persona-aware-tts';

  private personaTTS: CartesiaTTS;
  /** Stops passing the current inner TTS's metrics and errors on to this one. */
  private stopForwarding: () => void;
  private personaName: string;
  private voiceId: string;
  private accent: EnglishAccent;
  private isLocalizedVoice: boolean;

  // Synchronization state for safe voice switching
  private isSwitching = false;
  private pendingSwitch: { personaName: string; voiceId: string; accent?: EnglishAccent } | null =
    null;
  private activeStreamCount = 0;
  private prewarmWarned = false; // a prewarm failure is logged once

  // Legacy property for backwards compatibility (no longer auto-subscribes to events)
  private voiceSwitchHandler: ((data: { newAgent: string; voiceId: string }) => void) | null = null;

  constructor(
    personaName: string,
    voiceConfig: PersonaVoiceConfig & { isLocalizedVoice?: boolean }
  ) {
    // Call parent with sample rate and channels
    // IMPORTANT: Cartesia outputs at 24000 Hz - must match!
    super(24000, 1, { streaming: true });

    this.personaName = personaName;
    this.voiceId = voiceConfig.voiceId || getVoiceIdForPersona('ferni');
    this.accent = (voiceConfig.accent as EnglishAccent) ?? DEFAULT_ACCENT;
    this.isLocalizedVoice = voiceConfig.isLocalizedVoice ?? this.accent !== 'american';

    this.personaTTS = createCartesiaTTSInstance(this.voiceId);
    this.stopForwarding = forwardTtsEvents(this.personaTTS, this);

    // Initialize logger asynchronously (non-blocking)
    getLogger().then((logger) => {
      logger.info(
        {
          persona: personaName,
          voiceId: this.voiceId,
          accent: this.accent,
          isLocalizedVoice: this.isLocalizedVoice,
          model: CARTESIA_MODEL,
        },
        '🌍 PersonaAwareTTS initialized'
      );
    });
  }

  /** TTS_ALIGNED_TRANSCRIPT (aligned-transcript.ts); read per reply, so a voice switch counts. */
  override get capabilities(): tts.TTSCapabilities {
    return withAlignedTranscript(super.capabilities, this.personaTTS);
  }

  cleanup(): void {
    this.stopForwarding();
    if ('close' in this.personaTTS && typeof this.personaTTS.close === 'function') {
      void Promise.resolve(this.personaTTS.close()).catch((err: unknown) =>
        log('debug', { error: String(err) }, 'Cartesia TTS cleanup close failed')
      );
    }
  }

  /**
   * Switch to a different voice at runtime (e.g., for persona handoffs).
   *
   * If a stream is currently active, the switch is queued and applied
   * after the current stream completes.
   *
   * @param newPersonaName - Name of the new persona
   * @param newVoiceId - Voice ID for the new persona
   * @param newAccent - Optional accent override
   */
  switchVoice(newPersonaName: string, newVoiceId: string, newAccent?: EnglishAccent): void {
    const targetAccent = newAccent ?? this.accent;

    if (this.voiceId === newVoiceId && this.accent === targetAccent) {
      log('debug', { persona: newPersonaName }, 'Already using this voice and accent');
      return;
    }

    // If we're in the middle of a stream, queue the switch
    if (this.activeStreamCount > 0) {
      log(
        'info',
        { persona: newPersonaName, activeStreams: this.activeStreamCount },
        '⏸️ Voice switch queued'
      );
      this.pendingSwitch = {
        personaName: newPersonaName,
        voiceId: newVoiceId,
        accent: targetAccent,
      };
      return;
    }

    this.performVoiceSwitch(newPersonaName, newVoiceId, targetAccent);
  }

  /**
   * Switch accent without changing the persona.
   *
   * @param newAccent - The new accent to use
   * @param personaId - The persona ID to get localized voice for (defaults to current persona name)
   * @deprecated Use switchToLocalizedAccent() directly for proper accent changes
   */
  switchAccent(newAccent: EnglishAccent, personaId?: string): void {
    if (this.accent === newAccent) {
      log('debug', { accent: newAccent }, 'Already using this accent');
      return;
    }

    log(
      'warn',
      { from: this.accent, to: newAccent, persona: this.personaName },
      '⚠️ switchAccent() is deprecated - calling switchToLocalizedAccent() instead'
    );
    // Call the proper async method (fire-and-forget since this method is sync)
    void this.switchToLocalizedAccent(newAccent, personaId ?? this.personaName);
  }

  /**
   * Switch to a localized accent by getting the proper voice ID from Cartesia.
   *
   * @param newAccent - The new accent to use
   * @param personaId - The persona ID (e.g., 'ferni', 'peter-john')
   * @returns Promise resolving to true if switch was successful
   */
  async switchToLocalizedAccent(newAccent: EnglishAccent, personaId: string): Promise<boolean> {
    if (this.accent === newAccent) {
      log('debug', { accent: newAccent }, 'Already using this accent');
      return true;
    }

    log(
      'info',
      { from: this.accent, to: newAccent, persona: personaId },
      '🌍 Localized accent switch requested'
    );

    try {
      // Dynamic import to avoid circular dependencies
      const { getLocalizedVoiceId } =
        await import('../../services/voice/cartesia-voice-localization.js');
      const result = await getLocalizedVoiceId(personaId, newAccent);

      this.switchVoice(this.personaName, result.voiceId, newAccent);

      log(
        'info',
        { voiceId: result.voiceId, isLocalized: result.isLocalized },
        '✅ Switched to localized accent'
      );
      return true;
    } catch (error) {
      log('error', { error: String(error), accent: newAccent }, '❌ Failed to switch accent');
      return false;
    }
  }

  /**
   * Actually perform the voice switch.
   */
  private performVoiceSwitch(
    newPersonaName: string,
    newVoiceId: string,
    newAccent?: EnglishAccent
  ): void {
    if (this.isSwitching) {
      this.pendingSwitch = { personaName: newPersonaName, voiceId: newVoiceId, accent: newAccent };
      return;
    }

    this.isSwitching = true;

    const oldPersona = this.personaName;
    const oldVoiceId = this.voiceId;

    this.personaName = newPersonaName;
    this.voiceId = newVoiceId;
    this.accent = newAccent ?? this.accent;
    this.isLocalizedVoice = this.accent !== 'american';

    const previousTts = this.personaTTS;
    this.stopForwarding();
    this.personaTTS = createCartesiaTTSInstance(newVoiceId);
    this.stopForwarding = forwardTtsEvents(this.personaTTS, this);
    if ('close' in previousTts && typeof previousTts.close === 'function') {
      void Promise.resolve(previousTts.close()).catch((err: unknown) =>
        log('debug', { error: String(err) }, 'Previous Cartesia TTS close failed')
      );
    }
    log(
      'info',
      { from: oldPersona, to: newPersonaName, oldVoiceId, newVoiceId },
      '🔄 Voice switched'
    );

    this.isSwitching = false;

    // Process any pending switch
    if (this.pendingSwitch && this.pendingSwitch.voiceId !== this.voiceId) {
      const pending = this.pendingSwitch;
      this.pendingSwitch = null;
      this.performVoiceSwitch(pending.personaName, pending.voiceId, pending.accent);
    }
  }

  /**
   * Track stream lifecycle for safe voice switching.
   */
  private trackStream<T>(operation: () => T): T {
    this.activeStreamCount++;

    try {
      return operation();
    } finally {
      // Decrement after small delay to allow stream to start
      setTimeout(() => {
        this.activeStreamCount = Math.max(0, this.activeStreamCount - 1);

        // Process pending switch if all streams are done
        if (this.activeStreamCount === 0 && this.pendingSwitch) {
          const pending = this.pendingSwitch;
          this.pendingSwitch = null;
          this.performVoiceSwitch(pending.personaName, pending.voiceId, pending.accent);
        }
      }, 100);
    }
  }

  /**
   * Clean up colon-based patterns that sound unnatural in speech.
   * OpenAI models often produce "The pro: X. The con: Y." patterns.
   * TTS either says "colon" or pauses awkwardly.
   */
  private cleanColonPatterns(text: string): string {
    let result = text;

    // "The pro: X" → "On one hand, X"
    result = result.replace(/\bThe pro:\s*/gi, 'On one hand, ');
    // "The con: X" → "On the other hand, X"
    result = result.replace(/\bThe con:\s*/gi, 'On the other hand, ');

    // "Pros: X" → "The advantages are X"
    result = result.replace(/\bPros?:\s*/gi, 'The advantage is ');
    // "Cons: X" → "The downside is X"
    result = result.replace(/\bCons?:\s*/gi, 'The downside is ');

    // "Option one: X" / "Option 1: X" → "One option is X"
    result = result.replace(/\bOption\s*(?:one|1):\s*/gi, 'One option is ');
    result = result.replace(/\bOption\s*(?:two|2):\s*/gi, 'Another option is ');
    result = result.replace(/\bOption\s*(?:three|3):\s*/gi, 'A third option is ');

    // "Step one: X" / "Step 1: X" → "First, X"
    result = result.replace(/\bStep\s*(?:one|1):\s*/gi, 'First, ');
    result = result.replace(/\bStep\s*(?:two|2):\s*/gi, 'Second, ');
    result = result.replace(/\bStep\s*(?:three|3):\s*/gi, 'Third, ');

    // "Note: X" → "One thing to note, X"
    result = result.replace(/\bNote:\s*/gi, 'One thing to note, ');

    // "Summary: X" → "To summarize, X"
    result = result.replace(/\bSummary:\s*/gi, 'To summarize, ');

    // "Example: X" → "For example, X"
    result = result.replace(/\bExample:\s*/gi, 'For example, ');

    // "Result: X" → "The result is X"
    result = result.replace(/\bResult:\s*/gi, 'The result is ');

    // "Answer: X" → "The answer is X"
    result = result.replace(/\bAnswer:\s*/gi, 'The answer is ');

    // "Reason: X" → "The reason is X"
    result = result.replace(/\bReason:\s*/gi, 'The reason is ');

    // Generic "Label: value" at sentence start - replace colon with period or comma
    // "Here's the thing: X" → "Here's the thing. X"
    result = result.replace(/:\s*(?=[A-Z])/g, '. ');

    // Cleanup: fix double spaces and awkward punctuation
    result = result.replace(/\.\s*\./g, '.');
    result = result.replace(/,\s*,/g, ',');
    result = result.replace(/\s+/g, ' ');

    return result;
  }

  /**
   * Synthesize text to speech. Supported Cartesia markup passes through;
   * anything Cartesia would read aloud is dropped. See cartesia-markup-filter.ts.
   */
  synthesize(text: string): tts.ChunkedStream {
    const cleanText = filterCartesiaMarkup(text);
    log(
      'debug',
      { persona: this.personaName, voiceId: this.voiceId, hadSsml: cleanText !== text },
      'TTS synthesize'
    );
    return this.trackStream(() => this.personaTTS.synthesize(cleanText));
  }

  /**
   * Start a streaming synthesis.
   *
   * The returned stream wraps pushText() so every tag reaches Cartesia whole.
   */
  stream(): tts.SynthesizeStream {
    log('debug', { persona: this.personaName, voiceId: this.voiceId }, 'TTS stream');
    const underlyingStream = this.trackStream(() =>
      this.personaTTS.stream()
    ) as tts.SynthesizeStream;

    // Assemble markup across chunk boundaries so Cartesia gets each tag whole: a
    // tag split between two chunks ("<break ti" + "me=\"80ms\"/>") is read aloud.
    // See cartesia-markup-filter.ts.
    const markup = new CartesiaMarkupFilter();
    const originalPushText = underlyingStream.pushText.bind(underlyingStream);
    const forward = (text: string): void => {
      const cleaned = this.cleanColonPatterns(text);
      if (cleaned) originalPushText(cleaned);
    };
    underlyingStream.pushText = (text: string) => {
      forward(markup.push(text));
    };
    const originalFlush = underlyingStream.flush.bind(underlyingStream);
    underlyingStream.flush = () => {
      forward(markup.flush());
      originalFlush();
    };
    const originalEndInput = underlyingStream.endInput.bind(underlyingStream);
    underlyingStream.endInput = () => {
      forward(markup.flush());
      originalEndInput();
    };

    return underlyingStream;
  }

  /** Called by @livekit/agents on each activity start and handoff (prewarm-voice.ts). Never throws. */
  prewarm(): void {
    prewarmReplyVoice(this.personaTTS, (error) => {
      if (this.prewarmWarned) return;
      this.prewarmWarned = true;
      log('warn', { persona: this.personaName, error: String(error) }, 'TTS prewarm failed');
    });
  }

  /** Frees the inner plugin TTS's idle sockets; the shared gateway socket is left alone. */
  async releaseIdleConnections(): Promise<void> {
    await this.personaTTS.releaseIdleConnections();
  }

  // ============================================================================
  // GETTERS
  // ============================================================================

  getVoiceId(): string {
    return this.voiceId;
  }

  getPersonaName(): string {
    return this.personaName;
  }

  getAccent(): EnglishAccent {
    return this.accent;
  }

  isLocalized(): boolean {
    return this.isLocalizedVoice;
  }

  hasPendingSwitch(): boolean {
    return this.pendingSwitch !== null;
  }
}

// ============================================================================
// FACTORY FUNCTION
// ============================================================================

/**
 * Create a PersonaAwareTTS instance for a specific persona.
 *
 * @param personaName - The name of the persona (for logging)
 * @param voiceConfig - The voice configuration from the persona
 * @returns A TTS instance configured for the persona's voice
 *
 * @example
 * ```ts
 * const tts = createPersonaAwareTTS('Ferni', sessionPersona.voice);
 * ```
 */
export function createPersonaAwareTTS(
  personaName: string,
  voiceConfig: PersonaVoiceConfig
): PersonaAwareTTS {
  return new PersonaAwareTTS(personaName, voiceConfig);
}

// ============================================================================
// RE-EXPORTS
// ============================================================================

export { CARTESIA_MODEL, DEFAULT_VOICE_IDS, getVoiceIdForPersona } from '../../config/voice-ids.js';
export type { PersonaVoiceConfig, VoiceConfig } from './types.js';
