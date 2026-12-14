/**
 * Resolve the TCP port for the voice agent health check server.
 *
 * Precedence:
 *   1. `VOICE_AGENT_HEALTH_PORT` (explicit override for local multi-service stacks)
 *   2. `PORT` (Cloud Run / container standard; `'0'` binds an ephemeral port in tests)
 *   3. `8081` when `FIRESTORE_EMULATOR_HOST` is set (avoids colliding with the local
 *      Firestore emulator on port `8080` from `firebase.json` / `start-signed-in-stack.sh`)
 *   4. `8080` otherwise (Cloud Run default)
 */
export function resolveHealthCheckPort(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env['VOICE_AGENT_HEALTH_PORT'] ?? env['PORT'];
  if (raw !== undefined && raw !== '') {
    const parsed = Number.parseInt(raw, 10);
    if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 65535) {
      return parsed;
    }
  }
  return env['FIRESTORE_EMULATOR_HOST'] ? 8081 : 8080;
}
