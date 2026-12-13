/**
 * The sender PersonaVoiceAgent.sttNode hands processAudioStream for the app's data messages
 * (voice emotion, biomarkers). Non-critical: a publisher not set up yet is skipped.
 *
 * @module agents/personas/frontend-data-message
 */

/** Sends `type` and `payload` on this call's frontend publisher when it is connected. */
export function frontendDataSender(
  sessionId: string
): (type: string, payload: Record<string, unknown>) => Promise<void> {
  return async (type, payload) => {
    try {
      const { getFrontendPublisher } = await import('../realtime/index.js');
      const pub = getFrontendPublisher(sessionId === '' ? undefined : sessionId);
      if (pub.isConnected()) await pub.sendData(type, payload);
    } catch {
      // Non-critical — frontend publisher may not be initialized yet
    }
  };
}
