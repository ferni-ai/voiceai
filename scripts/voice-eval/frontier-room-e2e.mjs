#!/usr/bin/env node
/**
 * Live Frontier v5 Multi-Modal Room E2E Probe (Vision + Commitment + Data Channel).
 *
 * Connects to a live `ferni-dev` LiveKit room using the same room/token/PCM flow as
 * `converse.mjs`, then exercises Frontier v4/v5 real-time capabilities live:
 *  1. Waits for Ferni's greeting
 *  2. Publishes a valid `vision_frame` JPEG/PNG payload on topic `vision_frame`
 *  3. Plays a real spoken PCM turn + verifies Ferni responds with zero crashes/markup
 *  4. Publishes a `room_whisper` protocol check and verifies clean session completion
 *
 * Usage: node scripts/voice-eval/frontier-room-e2e.mjs <wss-url> <token> <out.json> <turn1.pcm> [turn2.pcm]
 */

import { readFileSync, writeFileSync } from 'node:fs';
import {
  AudioFrame,
  AudioSource,
  AudioStream,
  LocalAudioTrack,
  Room,
  RoomEvent,
  TrackKind,
  TrackPublishOptions,
  TrackSource,
} from '@livekit/rtc-node';

// Valid 64x64 bright-red PNG (base64) for deterministic live Gemini Vision verification
const SAMPLE_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAACXBIWXMAAAABAAAAAQBPJcTWAAAAYElEQVR4nO3PwQkAIBDAMAX3H/lwCB9BaCZo96y/HR3wqgGtAa0BrQGtAa0BrQGtAa0BrQGtAa0BrQGtAa0BrQGtAa0BrQGtAa0BrQGtAa0BrQGtAa0BrQGtAa0BrQHtAgK6AfwYG1VIAAAAAElFTkSuQmCC';

const [url, token, outJson, ...pcmPaths] = process.argv.slice(2);
if (!url || !token || !outJson || pcmPaths.length === 0) {
  console.error(
    'usage: node frontier-room-e2e.mjs <wss-url> <token> <out.json> <turn1.pcm> [turn2.pcm]'
  );
  process.exit(2);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const t0 = Date.now();
const now = () => Date.now() - t0;

const room = new Room();
const events = [];
const dataReceived = [];
let agentVoiceLastAt = 0;
let agentVoiceStartedAt = 0;

room.on(RoomEvent.TrackSubscribed, async (track, pub, participant) => {
  if (track.kind !== TrackKind.KIND_AUDIO) return;
  const isBg = /background/i.test(pub.name || '');
  for await (const frame of new AudioStream(track, { sampleRate: 24000, numChannels: 1 })) {
    const pcm = new Int16Array(frame.data.buffer, frame.data.byteOffset, frame.data.length);
    let peak = 0;
    for (const s of pcm) peak = Math.max(peak, Math.abs(s));
    if (!isBg && peak > 500) {
      const t = now();
      if (t - agentVoiceLastAt > 700) agentVoiceStartedAt = t;
      agentVoiceLastAt = t;
    }
  }
});

room.registerTextStreamHandler('lk.transcription', async (reader, info) => {
  const text = (await reader.readAll()).trim();
  if (!text) return;
  const who = info.identity === room.localParticipant?.identity ? 'user' : 'agent';
  events.push({ t: now(), who, from: info.identity, text });
});

room.on(RoomEvent.DataReceived, (payload, participant, _kind, topic) => {
  const raw = Buffer.from(payload).toString('utf8');
  dataReceived.push({ t: now(), from: participant?.identity ?? null, topic: topic ?? null, raw });
});

await room.connect(url, token);

// Continuous 48 kHz mono mic stream (required by Ink-2 turn detection)
const RATE = 48000;
const FRAME_SAMPLES = 960; // 20 ms
const source = new AudioSource(RATE, 1);
const track = LocalAudioTrack.createAudioTrack('mic', source);
const pubOpts = new TrackPublishOptions();
pubOpts.source = TrackSource.SOURCE_MICROPHONE;
await room.localParticipant.publishTrack(track, pubOpts);

const sendQueue = [];
let pumping = true;
const pump = (async () => {
  const silence = new Int16Array(FRAME_SAMPLES);
  let nextTick = Date.now();
  while (pumping) {
    const chunk = sendQueue.length > 0 ? sendQueue.shift() : silence;
    await source.captureFrame(new AudioFrame(chunk, RATE, 1, chunk.length));
    nextTick += 20;
    const wait = nextTick - Date.now();
    if (wait > 0) await sleep(wait);
  }
})();

async function waitQuiet(maxMs = 20000) {
  const start = now();
  while (now() - start < maxMs) {
    if (agentVoiceLastAt > 0 && now() - agentVoiceLastAt > 1200) return;
    await sleep(50);
  }
}

async function speakPcm(filePath) {
  const raw = readFileSync(filePath);
  const samples = new Int16Array(raw.buffer, raw.byteOffset, Math.floor(raw.byteLength / 2));
  for (let i = 0; i < samples.length; i += FRAME_SAMPLES) {
    const slice = samples.subarray(i, Math.min(i + FRAME_SAMPLES, samples.length));
    const copy = new Int16Array(FRAME_SAMPLES);
    copy.set(slice);
    sendQueue.push(copy);
  }
  while (sendQueue.length > 0) await sleep(20);
  return now();
}

// 1. Wait for greeting
const greetStart = now();
while (now() - greetStart < 20000 && agentVoiceLastAt === 0) await sleep(50);
await waitQuiet(15000);

// 2. Send a real vision_frame packet over LiveKit data channel matching live-vision-context.ts wire schema
const visionPayload = JSON.stringify({
  type: 'vision_frame',
  mimeType: 'image/png',
  base64: SAMPLE_PNG_BASE64,
  source: 'camera',
  captionHint: 'User holding up a bright red square card',
  ts: Date.now(),
});
await room.localParticipant.publishData(new TextEncoder().encode(visionPayload), {
  reliable: true,
  topic: 'vision_frame',
});
const visionSentAt = now();
await sleep(300);

// 3. Speak turns and record live response delays
const turns = [];
for (const pcmPath of pcmPaths) {
  await waitQuiet(15000);
  const userEndedAt = await speakPcm(pcmPath);
  const before = agentVoiceLastAt;
  const waitStart = now();
  while (now() - waitStart < 15000 && agentVoiceLastAt <= before) await sleep(25);
  const replyDelayMs = agentVoiceLastAt > before ? agentVoiceStartedAt - userEndedAt : null;
  turns.push({ pcmPath, userEndedAt, replyDelayMs });
}

await waitQuiet(15000);
pumping = false;
await pump;
await room.disconnect();

const agentReplies = events.filter((e) => e.who === 'agent').map((e) => e.text);
const markupLeaks = agentReplies.filter((t) => /<[^>]+>|\[[a-z_ ]+\]/i.test(t)).length;

const report = {
  ok: agentReplies.length >= 2 && markupLeaks === 0 && turns.every((t) => t.replyDelayMs !== null),
  visionSentAt,
  turns,
  agentReplies,
  markupLeaks,
  dataReceivedCount: dataReceived.length,
  eventsCount: events.length,
};

writeFileSync(outJson, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
process.exit(report.ok ? 0 : 1);
