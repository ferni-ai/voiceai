/**
 * What runs once a call's greeting starts playing: the reply model's prompt
 * cache warm, once the tools settle and again when they change (cache-warm.ts,
 * CASCADE_CACHE_WARM / FIRST_TURN_FAST).
 *
 * A post-greeting STT socket refresh (STT_REFRESH_AFTER_GREETING, #521) used
 * to live here. It was removed: it fired on 6/6 dev calls but the first-turn
 * metric stayed ~1,066 ms, because that metric on turn 1 is measured from the
 * plugin's audio clock rather than VAD, so the "gain" was a metric artifact.
 * It was never turned on in prod.
 *
 * @module agents/model-provider/after-greeting
 */

import { createLogger } from '../../utils/safe-logger.js';
import { armPromptCacheWarm } from './cache-warm.js';
import { prewarmTurn1Pipeline } from './turn1-prewarm.js';

const log = createLogger({ module: 'AfterGreeting' });

/** Arms the prompt-cache warm and runs bounded Turn-1 transport/schema prewarm during greeting. */
export function run(session: unknown, env: Record<string, string | undefined> = process.env): void {
  armPromptCacheWarm(session, env);
  void prewarmTurn1Pipeline(session, env).catch((error: unknown) =>
    log.warn({ error: String(error) }, 'Turn-1 prewarm rejected unexpectedly')
  );
}
