/**
 * Realtime Communication
 *
 * Centralized module for all real-time communication with the frontend.
 */

export * from './frontend-publisher.js';
export * from './session-publishers.js';
export * from './emotion-event-dispatcher.js';
export {
  CLIENT_AUDIO_TELEMETRY_TOPIC,
  ClientAudioTelemetryCoordinator,
  attachClientAudioTelemetryReceiver,
  computeRouteTuning,
  parseClientAudioTelemetry,
  vocalEntrainmentOn,
  type AudioRouteTuning,
  type ClientAudioRoute,
  type ClientAudioTelemetryPacket,
  type DataChannelRoomLike,
  type TelemetryTuningTargets,
} from './client-audio-telemetry.js';
