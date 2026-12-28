// LiveKit RTC + Server SDK transport adapter for the synthetic voice canary probe.
// Streams paced 20 ms 48 kHz mono s16le mic frames and forwards decoded 24 kHz agent PCM frames.
import { performance } from 'node:perf_hooks';

const MIC_SAMPLE_RATE = 48000;
const AGENT_SAMPLE_RATE = 24000;
const CHANNELS = 1;
const FRAME_MS = 20;
const SAMPLES_PER_20MS = (MIC_SAMPLE_RATE * FRAME_MS) / 1000; // 960
const SEND_QUEUE_MS = 200;

const sleepMs = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function withTimeout(promise, timeoutMs, code) {
  let timer = null;
  const timeout = new Promise((_resolve, reject) => {
    timer = setTimeout(() => {
      const err = new Error(code);
      err.code = code;
      reject(err);
    }, timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer !== null) clearTimeout(timer);
  });
}

function wrapInfraError(err, fallbackCode) {
  const msg = String(err?.message ?? '').toLowerCase();
  const code =
    err?.code === 'CONNECT_TIMEOUT'
      ? 'CONNECT_TIMEOUT'
      : msg.includes('401') ||
          msg.includes('403') ||
          msg.includes('unauthorized') ||
          msg.includes('token')
        ? 'CONNECT_AUTH_ERROR'
        : fallbackCode;
  const wrapped = new Error(code);
  wrapped.code = code;
  return wrapped;
}

/** Create a live LiveKit room transport for synthetic voice canary probing. */
export function createLiveKitCanaryTransport(config) {
  const clock = config.clock ?? (() => performance.now());
  let room = null;
  let roomService = null;
  let roomName = null;
  let roomCreated = false;
  let stopPump = false;
  let pumpPromise = null;
  let activeUtterance = null;
  const streamLoops = [];

  async function startSilencePump(source, AudioFrame) {
    let nextTickMs = clock();
    while (!stopPump) {
      const frame = new Int16Array(SAMPLES_PER_20MS);
      const current = activeUtterance;
      if (current) {
        if (current.startedAtMs === null) current.startedAtMs = clock();
        const take = Math.min(SAMPLES_PER_20MS, current.samples.length - current.offset);
        if (take > 0) {
          frame.set(current.samples.subarray(current.offset, current.offset + take), 0);
          current.offset += take;
          current.frameCount += 1;
        }
        if (current.offset >= current.samples.length) {
          activeUtterance = null;
          current.resolve({
            startedAtMs: current.startedAtMs,
            endedAtMs: clock() + FRAME_MS,
            frameCount: current.frameCount,
          });
        }
      }
      await source.captureFrame(new AudioFrame(frame, MIC_SAMPLE_RATE, CHANNELS, SAMPLES_PER_20MS));
      nextTickMs += FRAME_MS;
      const wait = nextTickMs - clock();
      if (wait > 1) await sleepMs(wait);
      else if (wait < -100) nextTickMs = clock();
    }
  }

  return {
    async connect(opts) {
      const [serverSdk, rtc] = await Promise.all([
        import('livekit-server-sdk'),
        import('@livekit/rtc-node'),
      ]);
      const { AccessToken, AgentDispatchClient, RoomServiceClient } = serverSdk;
      const {
        AudioFrame,
        AudioSource,
        AudioStream,
        LocalAudioTrack,
        Room,
        RoomEvent,
        TrackKind,
        TrackPublishOptions,
        TrackSource,
      } = rtc;

      roomName = opts.roomName;
      roomService = new RoomServiceClient(config.livekitUrl, config.apiKey, config.apiSecret);
      const dispatch = new AgentDispatchClient(config.livekitUrl, config.apiKey, config.apiSecret);
      const metaJson = JSON.stringify(opts.metadata);

      try {
        await withTimeout(
          roomService.createRoom({ name: roomName, emptyTimeout: 60, metadata: metaJson }),
          opts.timeoutMs,
          'CONNECT_TIMEOUT'
        );
        roomCreated = true;
      } catch (err) {
        throw wrapInfraError(err, 'TRANSPORT_ERROR');
      }

      try {
        await withTimeout(
          dispatch.createDispatch(roomName, config.agentName, { metadata: metaJson }),
          opts.timeoutMs,
          'DISPATCH_ERROR'
        );
      } catch (err) {
        throw wrapInfraError(err, 'DISPATCH_ERROR');
      }

      const token = new AccessToken(config.apiKey, config.apiSecret, {
        identity: opts.identity,
        name: opts.identity,
        metadata: metaJson,
      });
      token.addGrant({
        room: roomName,
        roomJoin: true,
        canPublish: true,
        canSubscribe: true,
        canPublishData: true,
      });

      room = new Room();
      let agentNotified = false;
      const notifyAgent = (p) => {
        if (agentNotified || !p?.identity || p.identity === opts.identity) return;
        agentNotified = true;
        opts.onAgentJoined?.({ agentIdentity: p.identity, timestampMs: clock() });
      };

      room.on(RoomEvent.ParticipantConnected, notifyAgent);
      room.on(RoomEvent.TrackSubscribed, (track, _pub, participant) => {
        if (track.kind !== TrackKind.KIND_AUDIO) return;
        notifyAgent(participant);
        streamLoops.push(
          (async () => {
            for await (const frame of new AudioStream(track, {
              sampleRate: AGENT_SAMPLE_RATE,
              numChannels: CHANNELS,
            })) {
              const copy = new Int16Array(frame.data.length);
              copy.set(frame.data);
              opts.onAgentAudioFrame?.({
                samples: copy,
                sampleRate: frame.sampleRate || AGENT_SAMPLE_RATE,
                timestampMs: clock(),
              });
            }
          })().catch(() => undefined)
        );
      });

      try {
        await withTimeout(
          room.connect(config.livekitUrl, await token.toJwt(), {
            autoSubscribe: true,
            dynacast: false,
          }),
          opts.timeoutMs,
          'CONNECT_TIMEOUT'
        );
      } catch (err) {
        throw wrapInfraError(err, 'CONNECT_AUTH_ERROR');
      }

      for (const participant of room.remoteParticipants.values()) notifyAgent(participant);
      const source = new AudioSource(MIC_SAMPLE_RATE, CHANNELS, SEND_QUEUE_MS);
      const pubOpts = new TrackPublishOptions();
      pubOpts.source = TrackSource.SOURCE_MICROPHONE;
      await room.localParticipant.publishTrack(
        LocalAudioTrack.createAudioTrack('canary-mic', source),
        pubOpts
      );

      stopPump = false;
      pumpPromise = startSilencePump(source, AudioFrame);
    },

    streamPcm(pcmBuffer) {
      const samples = new Int16Array(Math.floor(pcmBuffer.byteLength / 2));
      for (let i = 0; i < samples.length; i += 1) samples[i] = pcmBuffer.readInt16LE(i * 2);
      return new Promise((resolve) => {
        activeUtterance = { samples, offset: 0, frameCount: 0, startedAtMs: null, resolve };
      });
    },

    async getActiveCallsCount() {
      if (!roomService || !roomName) return 0;
      const rooms = await roomService.listRooms([roomName]);
      return Array.isArray(rooms) ? rooms.length : 0;
    },

    async disconnectAndCleanup() {
      stopPump = true;
      if (activeUtterance) {
        activeUtterance.resolve({ startedAtMs: clock(), endedAtMs: clock(), frameCount: 0 });
        activeUtterance = null;
      }
      if (pumpPromise) await pumpPromise.catch(() => undefined);
      pumpPromise = null;

      let disconnected = true;
      if (room) {
        try {
          await room.disconnect();
        } catch {
          disconnected = false;
        }
        room = null;
      }
      await Promise.allSettled(streamLoops);

      let roomDeleted = !roomCreated;
      if (roomCreated && roomService && roomName) {
        try {
          await roomService.deleteRoom(roomName);
          roomDeleted = true;
        } catch {
          roomDeleted = false;
        }
        roomCreated = false;
      }
      return { disconnected, roomDeleted };
    },
  };
}
