/**
 * Pre-attach `RoomMixInput` before `session.start()` when `GROUP_CALL=on`.
 *
 * LiveKit Agents SDK's `AudioRecognition` uses a single-assignment `DeferredReadableStream`
 * (`setSource` throws `'Stream source already set'` if `session.input.audio` is reassigned
 * mid-session while `attachAudioInput` closes the old stream, deafening live group calls).
 *
 * `RoomIO` explicitly respects an existing `session.input.audio` (`if (audioEnabled && !externalAudioInput)`).
 * Pre-attaching `RoomMixInput` for the owner's track before `session.start()` lets `RoomIO`
 * attach `mix.stream` once, so mid-call guest joins mix seamlessly into the live stream with
 * zero audio interruption.
 *
 * @module agents/group-conversation/group-mix-preattach
 */

import { AudioStream, RoomEvent, type Track, TrackKind } from '@livekit/rtc-node';
import { ReadableStream } from 'node:stream/web';
import { flagOn } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { roomInputOptions } from '../multi-agent/room-input-options.js';
import type { CallParticipant, CallRoom, CallSession, CallTrack } from './call-sdk-slices.js';
import { MIX_SAMPLE_RATE, RoomMixInput } from './room-mix-input.js';
import { TalkerLedger } from './talker-ledger.js';

const log = createLogger({ module: 'GroupMixPreattach' });

export interface PreattachedGroupMix {
  readonly ledger: TalkerLedger;
  readonly mix: RoomMixInput;
  readonly mixed: Map<string, CallTrack>;
  readonly detachEarly: () => void;
}

const preattachedBySession = new WeakMap<object, PreattachedGroupMix>();

/** Retrieve and consume a pre-attached `RoomMixInput` for `session`, if one was installed. */
export function takePreattachedGroupMix(session: object): PreattachedGroupMix | undefined {
  const entry = preattachedBySession.get(session);
  if (entry) preattachedBySession.delete(session);
  return entry;
}

/**
 * Install `RoomMixInput` on `session.input.audio` BEFORE `session.start()` when `GROUP_CALL=on`
 * so `RoomIO` binds `mix.stream` once and mid-call guests never trigger a second `setSource()`.
 */
export function preattachGroupMix(
  session: CallSession,
  room: CallRoom,
  ownerParticipant: CallParticipant,
  sessionId: string
): void {
  if (
    !flagOn('GROUP_CALL') ||
    (session.input.audio !== null && session.input.audio !== undefined)
  ) {
    return;
  }
  const owner = ownerParticipant.identity;
  const ledger = new TalkerLedger(owner);
  const mix = new RoomMixInput(ledger);
  const mixed = new Map<string, CallTrack>();
  let handedOff = false;

  const attachOwnerTrack = (person: CallParticipant, track: CallTrack): void => {
    if (handedOff || person.identity !== owner || mixed.get(owner) === track) return;
    mixed.set(owner, track);
    void roomInputOptions(person, sessionId, process.env, MIX_SAMPLE_RATE)
      .then(({ inputOptions }) => {
        if (mixed.get(owner) !== track) return;
        const frames = new AudioStream(track as Track, {
          sampleRate: MIX_SAMPLE_RATE,
          numChannels: 1,
          frameSizeMs: 10,
          noiseCancellation: inputOptions?.noiseCancellation,
        });
        if (frames instanceof ReadableStream) mix.addTrack(owner, frames);
      })
      .catch((error: unknown) => {
        if (mixed.get(owner) === track) mixed.delete(owner);
        log.warn({ sessionId, error: String(error) }, 'GROUP_CALL: preattach owner track failed');
      });
  };

  const onTrack = (track: CallTrack, _pub: unknown, person: CallParticipant): void => {
    if (track.kind === TrackKind.KIND_AUDIO) attachOwnerTrack(person, track);
  };

  session.input.audio = mix;
  room.on(RoomEvent.TrackSubscribed, onTrack);
  for (const { track } of ownerParticipant.trackPublications.values()) {
    if (track?.kind === TrackKind.KIND_AUDIO) attachOwnerTrack(ownerParticipant, track);
  }

  preattachedBySession.set(session, {
    ledger,
    mix,
    mixed,
    detachEarly: () => {
      handedOff = true;
      room.off(RoomEvent.TrackSubscribed, onTrack);
    },
  });
}
