/**
 * Debug output for createAgentSession (session-creator.ts): when the session's model emits
 * input transcription events, each one's length is written to stderr (a count, never words).
 *
 * @module agents/voice-agent-entry/input-transcript-debug
 */

/** Writes the length of each input transcription `llm` reports, when it reports them. */
export function logInputTranscriptLengths(llm: unknown): void {
  const llmWithEvents = llm as { on?: (event: string, handler: (event: unknown) => void) => void };
  if (llmWithEvents.on) {
    llmWithEvents.on('input_audio_transcription_completed', (event: unknown) => {
      const transcriptionEvent = event as { transcript?: string };
      process.stderr.write(
        `\n🎤 [GEMINI STT] Input transcribed: ${transcriptionEvent.transcript?.length ?? 0} chars\n`
      );
    });
  }
}
