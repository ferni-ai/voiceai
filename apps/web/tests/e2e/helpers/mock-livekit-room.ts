/**
 * Deterministic LiveKit UMD client mock for Playwright browser E2E tests.
 *
 * Served in place of `/voice-engine.js` so the real browser app runs its full
 * connection, audio-track, speaker-cues, live-transcription, call-room,
 * captions-v2, report-reply, and wrap-up / after-call-card pipeline with zero
 * network flakiness or external LiveKit Cloud dependency.
 */

export const MOCK_LIVEKIT_SCRIPT = `(() => {
  const listenersMap = new WeakMap();

  class Emitter {
    constructor() {
      listenersMap.set(this, new Map());
    }
    on(event, fn) {
      const map = listenersMap.get(this);
      if (!map.has(event)) map.set(event, new Set());
      map.get(event).add(fn);
      return this;
    }
    off(event, fn) {
      const map = listenersMap.get(this);
      map.get(event)?.delete(fn);
      return this;
    }
    emit(event, ...args) {
      const set = listenersMap.get(this)?.get(event);
      if (!set) return;
      for (const fn of [...set]) {
        try { fn(...args); } catch (e) { console.error('[MockLiveKit]', event, e); }
      }
    }
  }

  function createFakeAudioTrack(sid, kind = 'audio') {
    const attachedElements = [];
    let mediaStreamTrack;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      const ctx = new Ctx();
      const dest = ctx.createMediaStreamDestination();
      mediaStreamTrack = dest.stream.getAudioTracks()[0];
    } catch {
      mediaStreamTrack = {
        id: sid + '-mst',
        kind,
        enabled: true,
        readyState: 'live',
        stop() { this.readyState = 'ended'; },
        addEventListener() {},
        removeEventListener() {},
      };
    }
    return {
      sid,
      kind,
      mediaStreamTrack,
      attachedElements,
      attach() {
        const el = document.createElement('audio');
        el.dataset.mockLivekitTrack = sid;
        let playing = false;
        Object.defineProperty(el, 'paused', { get: () => !playing, configurable: true });
        Object.defineProperty(el, 'ended', { get: () => false, configurable: true });
        Object.defineProperty(el, 'readyState', { get: () => (playing ? 4 : 2), configurable: true });
        el.load = () => {};
        el.play = () => {
          playing = true;
          setTimeout(() => el.dispatchEvent(new Event('playing')), 0);
          return Promise.resolve();
        };
        el.pause = () => { playing = false; };
        attachedElements.push(el);
        return el;
      },
      detach() {
        const copy = [...attachedElements];
        attachedElements.length = 0;
        return copy;
      },
    };
  }

  class MockRoom extends Emitter {
    constructor() {
      super();
      this.name = 'sota-voice-room-1';
      this.state = 'disconnected';
      this.canPlaybackAudio = true;
      this.remoteParticipants = new Map();
      this._textHandlers = new Map();
      this._publishedData = [];
      this._micEnabled = false;
      this.localParticipant = {
        identity: 'user-e2e',
        isSpeaking: false,
        audioLevel: 0,
        attributes: {},
        trackPublications: new Map(),
        audioTrackPublications: new Map(),
        getTrackPublications: () => [{ trackSid: 'local-mic-track' }],
        setMicrophoneEnabled: async (enabled) => {
          this._micEnabled = Boolean(enabled);
          return { trackSid: 'local-mic-track', isMuted: !enabled };
        },
        publishData: async (data) => {
          const text = new TextDecoder().decode(data);
          try {
            this._publishedData.push(JSON.parse(text));
          } catch {
            this._publishedData.push(text);
          }
        },
      };
      this._agent = {
        identity: 'agent-ferni',
        sid: 'PA_agent_ferni',
        kind: 4, // ParticipantKind.AGENT
        attributes: {
          'lk.agent.state': 'listening',
          'ferni.tap_interrupt': 'on',
        },
        audioTrackPublications: new Map(),
        trackPublications: new Map(),
      };
      window.__mockLiveKitRoom = this;
    }

    registerTextStreamHandler(topic, handler) {
      this._textHandlers.set(topic, handler);
    }

    unregisterTextStreamHandler(topic) {
      this._textHandlers.delete(topic);
    }

    async connect(_url, _token) {
      this.state = 'connected';
      this.emit('connectionStateChanged', 'connected');
      this.remoteParticipants.set(this._agent.identity, this._agent);
      this.emit('participantConnected', this._agent);
      // Subscribe agent voice audio track deterministically right after join
      setTimeout(() => {
        if (this.state !== 'connected') return;
        this.subscribeAgentAudio();
      }, 20);
    }

    subscribeAgentAudio() {
      if (this._agent.audioTrackPublications.size > 0) return;
      const track = createFakeAudioTrack('TR_ferni_voice', 'audio');
      const publication = {
        trackSid: 'TR_ferni_voice',
        trackName: 'agent_voice',
        kind: 'audio',
        isSubscribed: true,
        track,
      };
      this._agent.audioTrackPublications.set(publication.trackSid, publication);
      this._agent.trackPublications.set(publication.trackSid, publication);
      this.emit('trackPublished', publication, this._agent);
      this.emit('trackSubscribed', track, publication, this._agent);
    }

    async startAudio() {
      this.canPlaybackAudio = true;
      this.emit('audioPlaybackChanged', true);
    }

    async disconnect(stopTracks = true) {
      if (this.state === 'disconnected') return;
      this.state = 'disconnected';
      this.remoteParticipants.clear();
      this.emit('connectionStateChanged', 'disconnected');
      this.emit('disconnected', stopTracks ? 1 : 0);
    }

    // ---- Deterministic test driver methods ----
    setAgentState(state, opts = {}) {
      const prev = { ...this._agent.attributes };
      this._agent.attributes = {
        ...this._agent.attributes,
        'lk.agent.state': state,
        ...(opts.canInterrupt !== undefined
          ? { 'ferni.tap_interrupt': opts.canInterrupt ? 'on' : 'off' }
          : {}),
      };
      this.emit('participantAttributesChanged', prev, this._agent);
    }

    setUserSpeaking(speaking, level = 0.65) {
      this.localParticipant.isSpeaking = Boolean(speaking);
      this.localParticipant.audioLevel = speaking ? level : 0;
      const speakers = speaking ? [this.localParticipant] : [];
      this.emit('activeSpeakersChanged', speakers);
    }

    async emitTranscriptStream(speaker, chunks, isFinal = true) {
      const handler = this._textHandlers.get('lk.transcription');
      if (!handler) throw new Error('No lk.transcription text stream handler registered');
      const id = 'seg-' + Math.random().toString(36).slice(2, 8);
      const attributes = speaker === 'user'
        ? {
            'lk.transcribed_track_id': 'local-mic-track',
            'lk.transcription_final': isFinal ? 'true' : 'false',
          }
        : {
            'lk.transcribed_track_id': 'TR_ferni_voice',
            'lk.transcription_final': isFinal ? 'true' : 'false',
          };
      const reader = {
        info: { id, attributes },
        async *[Symbol.asyncIterator]() {
          for (const chunk of chunks) {
            yield chunk;
            await new Promise((r) => setTimeout(r, 15));
          }
        },
      };
      const participant = speaker === 'user'
        ? { identity: this.localParticipant.identity }
        : { identity: this._agent.identity };
      handler(reader, participant);
      await new Promise((r) => setTimeout(r, chunks.length * 20 + 40));
    }

    sendAgentData(payload) {
      const bytes = new TextEncoder().encode(JSON.stringify(payload));
      this.emit('dataReceived', bytes, this._agent);
    }

    getPublishedData() {
      return [...this._publishedData];
    }
  }

  window.LiveKit = {
    Room: MockRoom,
    RoomEvent: {
      Connected: 'connected',
      Disconnected: 'disconnected',
      Reconnecting: 'reconnecting',
      Reconnected: 'reconnected',
      ConnectionStateChanged: 'connectionStateChanged',
      ParticipantConnected: 'participantConnected',
      ParticipantDisconnected: 'participantDisconnected',
      ParticipantAttributesChanged: 'participantAttributesChanged',
      ActiveSpeakersChanged: 'activeSpeakersChanged',
      TrackPublished: 'trackPublished',
      TrackSubscribed: 'trackSubscribed',
      TrackUnsubscribed: 'trackUnsubscribed',
      LocalTrackPublished: 'localTrackPublished',
      LocalTrackUnpublished: 'localTrackUnpublished',
      TrackMuted: 'trackMuted',
      TrackUnmuted: 'trackUnmuted',
      DataReceived: 'dataReceived',
      AudioPlaybackStatusChanged: 'audioPlaybackChanged',
    },
    Track: {
      Kind: { Audio: 'audio', Video: 'video' },
      Source: { Microphone: 'microphone', Camera: 'camera', Unknown: 'unknown' },
    },
    ConnectionState: {
      Disconnected: 'disconnected',
      Connecting: 'connecting',
      Connected: 'connected',
      Reconnecting: 'reconnecting',
    },
  };
})();`;
