/**
 * Worker-level Silero VAD cache keyed by minSilenceDuration.
 *
 * Pre-warmed once at worker startup and shared across both multi-agent
 * (`call-session.ts`) and single-agent (`session-creator.ts`) sessions,
 * eliminating ~400-764ms ONNX initialization latency per call.
 *
 * @module agents/shared/vad-cache
 */

type SileroModule = typeof import('@livekit/agents-plugin-silero');
export type VadInstance = Awaited<ReturnType<SileroModule['VAD']['load']>>;

const cachedVads = new Map<number, VadInstance>();
const pendingLoads = new Map<number, Promise<VadInstance>>();

/**
 * Default multi-agent silence threshold (matches call-session.ts).
 * When `SMART_TURN_VAD_EOT=on`, Smart-Turn v3.2 + trailing setup holds own pause patience,
 * so Silero's raw hangover tightens from 350 ms to 220 ms (-130 ms reply latency floor).
 */
export function defaultVadMinSilenceMs(): number {
  const explicit = Number(process.env.VAD_MIN_SILENCE_MS);
  if (explicit > 0) return explicit;
  return process.env.SMART_TURN_VAD_EOT === 'on' ? 220 : 350;
}

/** Load (or reuse) a Silero VAD instance for `minSilenceDuration` ms. */
export async function getOrLoadCachedVAD(
  silero: SileroModule,
  minSilenceDuration: number = defaultVadMinSilenceMs()
): Promise<VadInstance> {
  const existing = cachedVads.get(minSilenceDuration);
  if (existing) return existing;

  const inflight = pendingLoads.get(minSilenceDuration);
  if (inflight) return inflight;

  const loadPromise = (async () => {
    const start = Date.now();
    const vad = await silero.VAD.load({ minSilenceDuration });
    cachedVads.set(minSilenceDuration, vad);
    process.stderr.write(
      `[vad-cache] 🎙️ Silero VAD loaded (minSilence=${minSilenceDuration}ms) in ${Date.now() - start}ms\n`
    );
    return vad;
  })().finally(() => {
    pendingLoads.delete(minSilenceDuration);
  });

  pendingLoads.set(minSilenceDuration, loadPromise);
  return loadPromise;
}
