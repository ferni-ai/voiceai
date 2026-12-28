function parseStrictPort(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return undefined;
  const parsed = Number.parseInt(trimmed, 10);
  return parsed >= 0 && parsed <= 65535 ? parsed : undefined;
}

/**
 * Resolve the TCP port for the voice agent health check server.
 *
 * Precedence (first strictly valid integer port in 0..65535 wins):
 *   1. `VOICE_AGENT_HEALTH_PORT` (explicit override for local multi-service stacks)
 *   2. `PORT` (Cloud Run / container standard; `'0'` binds an ephemeral port in tests)
 *   3. `8081` when `FIRESTORE_EMULATOR_HOST` is set (avoids colliding with the local
 *      Firestore emulator on port `8080` from `firebase.json` / `start-signed-in-stack.sh`)
 *   4. `8080` otherwise (Cloud Run default)
 */
export function resolveHealthCheckPort(env: NodeJS.ProcessEnv = process.env): number {
  for (const candidate of [env['VOICE_AGENT_HEALTH_PORT'], env['PORT']]) {
    const port = parseStrictPort(candidate);
    if (port !== undefined) return port;
  }
  return env['FIRESTORE_EMULATOR_HOST'] ? 8081 : 8080;
}
