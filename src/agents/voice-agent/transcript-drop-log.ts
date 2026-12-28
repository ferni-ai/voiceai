/**
 * Transcript drop log: why a final caller transcript never became a saved turn.
 *
 * Three exits in transcript-handler.ts return before recordUserTurn: the transcript validator
 * (noise, foreign characters, an echo of Ferni's last reply), the short-speech filter, and the
 * phantom-transcript check after an interruption. Each logged only through diag at debug level, so
 * a call that lost most of its caller turns could not say which exit took them. Each exit now
 * writes one info line with a fixed message and counts only: never the words, and nothing derived
 * from them.
 *
 * At most one line per exit per call in each RATE_WINDOW_MS; `suppressed` carries the drops in
 * between, so a call's totals survive the limit.
 *
 * @module voice-agent/transcript-drop-log
 */
import type { UserData } from '../shared/types.js';
import { createLogger } from '../../utils/safe-logger.js';
import type { TranscriptValidationResult } from './transcript-validator.js';

type ValidatorReason = TranscriptValidationResult['reason'];
/** The validator's reason, or the name of the filter that dropped the transcript. */
type DropCause = ValidatorReason | 'short_speech' | 'interrupt_echo';

const RATE_WINDOW_MS = 5_000;
/** Stale entries are pruned once this many (session, exit) pairs are tracked. */
const MAX_TRACKED = 512;
const FILTER_REASON = {
  short_speech: 'below_min_speech',
  interrupt_echo: 'phantom_after_interrupt',
} as const;

const logger = createLogger({ module: 'TranscriptDrop' });
const lastLine = new Map<string, { at: number; suppressed: number }>();

function prune(now: number): void {
  for (const [key, entry] of lastLine) {
    if (now - entry.at >= RATE_WINDOW_MS) lastLine.delete(key);
  }
  // Still full (hundreds of calls dropping at once): forget the oldest pair.
  const oldest = lastLine.keys().next();
  if (lastLine.size >= MAX_TRACKED && !oldest.done) lastLine.delete(oldest.value);
}

/**
 * Logs one dropped final transcript, unless this exit already logged for this call within the
 * window. Takes the transcript's length, never the transcript. Returns whether a line was written.
 */
export function logTranscriptDrop(
  sessionId: string,
  userData: Pick<UserData, 'lastSpeechDurationMs' | 'lastAgentSpeechEndTime'>,
  cause: DropCause,
  textLength: number,
  now = Date.now()
): boolean {
  const exit = cause === 'short_speech' || cause === 'interrupt_echo' ? cause : 'validator';
  const key = `${sessionId}:${exit}`;
  const previous = lastLine.get(key);
  if (previous && now - previous.at < RATE_WINDOW_MS) {
    previous.suppressed++;
    return false;
  }
  if (lastLine.size >= MAX_TRACKED) prune(now);
  lastLine.set(key, { at: now, suppressed: 0 });
  const spokeAt = userData.lastAgentSpeechEndTime;
  logger.info(
    {
      sessionId,
      exit,
      reason: exit === 'validator' ? (cause ?? 'unknown') : FILTER_REASON[exit],
      textLength,
      speechMs: userData.lastSpeechDurationMs ?? null,
      msSinceAgentSpoke: spokeAt !== undefined && spokeAt > 0 ? now - spokeAt : null,
      suppressed: previous?.suppressed ?? 0,
    },
    'Caller transcript dropped before the turn was saved'
  );
  return true;
}
