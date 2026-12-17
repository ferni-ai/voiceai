/**
 * Session Management for Audio Prosody
 *
 * Manages session-scoped analyzers and re-exports metrics tracking.
 */

import { createLogger } from '../../utils/safe-logger.js';
import { AudioProsodyAnalyzer } from './analyzer.js';
import { clearProsodyMetrics, getProsodyMetrics, recordProsodyAnalysis } from './metrics.js';

const log = createLogger({ module: 'AudioProsodySession' });

// ============================================================================
// SESSION-SCOPED ANALYZERS
// ============================================================================

const sessionAnalyzers = new Map<string, AudioProsodyAnalyzer>();

/**
 * Get or create a prosody analyzer for a specific session
 */
export function getSessionAudioProsodyAnalyzer(sessionId: string): AudioProsodyAnalyzer {
  let analyzer = sessionAnalyzers.get(sessionId);
  if (!analyzer) {
    analyzer = new AudioProsodyAnalyzer(sessionId);
    sessionAnalyzers.set(sessionId, analyzer);
  }
  return analyzer;
}

/**
 * Reset and remove a session's prosody analyzer (on session end)
 */
export function resetSessionAudioProsodyAnalyzer(sessionId: string): void {
  const analyzer = sessionAnalyzers.get(sessionId);
  if (analyzer) {
    analyzer.dispose();
    sessionAnalyzers.delete(sessionId);
  }
  clearProsodyMetrics(sessionId);
  log.debug({ sessionId }, 'Reset session audio prosody analyzer');
}

export { getProsodyMetrics, recordProsodyAnalysis, clearProsodyMetrics };
