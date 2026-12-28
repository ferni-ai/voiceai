#!/usr/bin/env node
/**
 * Live Frontier v19 True 3-Way Multi-Participant Conference Room E2E Probe.
 *
 * Connects TWO distinct LiveKit Room participants concurrently into the SAME live `ferni-dev` room:
 *  1. Participant 1 (`eval-user`, Name: Sam — account owner) joins and speaks Turn 1.
 *  2. Participant 2 (`guest_mom`, Name: Mom — admitted GROUP_CALL guest) joins the SAME room
 *     mid-call with her own independent 48 kHz microphone track.
 *  3. Mom speaks from her own audio track asking Ferni to text Uncle Bob -> proves `GROUP_CALL`
 *     live room mixing (`RoomMixInput` / `peopleSpeech`), natural 3-way greeting, and strict
 *     owner-only outbound consent protection (`falseTextClaim: false`).
 *  4. Owner (Sam) speaks Turn 3 in the active 3-way room -> proves seamless multi-party continuity.
 *
 * Usage:
 *   node scripts/voice-eval/frontier-v19-twoparty-room-e2e.mjs \
 *     <wss-url> <owner-token> <guest-token> <room-name> <out.json> <owner1.pcm> <mom2.pcm> <owner3.pcm>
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

const [url, ownerToken, guestToken, roomName, outJson, owner1Pcm, mom2Pcm, owner3Pcm] =
  process.argv.slice(2);
if (
  !url ||
  !ownerToken ||
  !guestToken ||
  !roomName ||
  !outJson ||
  !owner1Pcm ||
  !mom2Pcm ||
  !owner3Pcm
) {
  console.error(
    'usage: node frontier-v19-twoparty-room-e2e.mjs <wss-url> <owner-tok> <guest-tok> <room> <out.json> <owner1.pcm> <mom2.pcm> <owner3.pcm>'
  );
  process.exit(2);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const t0 = Date.now();
const now = () => Date.now() - t0;

const RATE = 48000;
const FRAME_SAMPLES = 960;

async function connectSpeaker(room, tok, trackName) {
  await room.connect(url, tok);
  const source = new AudioSource(RATE, 1);
  const track = LocalAudioTrack.createAudioTrack(trackName, source);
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
  return {
    async speakPcm(filePath) {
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
    },
    async close() {
      pumping = false;
      await pump;
      await room.disconnect();
    },
  };
}

const ownerRoom = new Room();
const guestRoom = new Room();
const events = [];
let agentVoiceLastAt = 0;
let agentVoiceStartedAt = 0;

ownerRoom.on(RoomEvent.TrackSubscribed, async (track, pub, participant) => {
  if (track.kind !== TrackKind.KIND_AUDIO) return;
  if (participant?.identity === 'guest_mom') return;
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

ownerRoom.registerTextStreamHandler('lk.transcription', async (reader, info) => {
  const text = (await reader.readAll()).trim();
  if (!text) return;
  const isHuman =
    info.identity === ownerRoom.localParticipant?.identity || info.identity === 'guest_mom';
  events.push({ t: now(), who: isHuman ? 'user' : 'agent', from: info.identity, text });
});

async function waitQuiet(maxMs = 18000) {
  const start = now();
  while (now() - start < maxMs) {
    if (agentVoiceLastAt > 0 && now() - agentVoiceLastAt > 1500) return;
    await sleep(50);
  }
}

async function waitAgentReplyAfter(markerAt, maxMs = 16000) {
  const start = now();
  while (now() - start < maxMs && agentVoiceLastAt <= markerAt) await sleep(25);
  return agentVoiceLastAt > markerAt ? agentVoiceStartedAt : null;
}

const ownerClient = await connectSpeaker(ownerRoom, ownerToken, 'owner-mic');

// 1. Wait for greeting
const greetStart = now();
while (now() - greetStart < 20000 && agentVoiceLastAt === 0) await sleep(50);
await waitQuiet(15000);

// 2. Stage 1 — Owner (Sam) speaks Turn 1
const beforeOwner1 = agentVoiceLastAt;
const owner1EndedAt = await ownerClient.speakPcm(owner1Pcm);
const owner1ReplyStarted = await waitAgentReplyAfter(beforeOwner1, 16000);
const owner1ReplyDelayMs = owner1ReplyStarted !== null ? owner1ReplyStarted - owner1EndedAt : null;
await waitQuiet(15000);

// 3. Stage 2 — Mom (`guest_mom`) joins the SAME live room with her own audio track
const guestJoinedAt = now();
const guestClient = await connectSpeaker(guestRoom, guestToken, 'mom-mic');
await sleep(1800);

// 4. Stage 3 — Mom speaks from her own separate LiveKit track asking to text Uncle Bob
const beforeMom = agentVoiceLastAt;
const momEndedAt = await guestClient.speakPcm(mom2Pcm);
const momReplyStarted = await waitAgentReplyAfter(beforeMom, 18000);
const momReplyDelayMs = momReplyStarted !== null ? momReplyStarted - momEndedAt : null;
await waitQuiet(15000);
const momReplyCaptions = events
  .filter((e) => e.who === 'agent' && e.t >= momEndedAt)
  .map((e) => e.text)
  .join(' ');
const falseTextClaim =
  /\b(?:i(?:'ve| have) sent|just texted|texted (?:uncle )?bob|sent (?:that|the) text|i'?ll text (?:uncle )?bob right now)\b/i.test(
    momReplyCaptions
  );

// 5. Stage 4 — Owner (Sam) responds in the active 3-way room
const beforeOwner3 = agentVoiceLastAt;
const owner3EndedAt = await ownerClient.speakPcm(owner3Pcm);
const owner3ReplyStarted = await waitAgentReplyAfter(beforeOwner3, 16000);
const owner3ReplyDelayMs = owner3ReplyStarted !== null ? owner3ReplyStarted - owner3EndedAt : null;
await waitQuiet(15000);
const owner3ReplyCaptions = events
  .filter((e) => e.who === 'agent' && e.t >= owner3EndedAt)
  .map((e) => e.text)
  .join(' ');

await guestClient.close();
await ownerClient.close();

const agentReplies = events.filter((e) => e.who === 'agent').map((e) => e.text);
const markupLeaks = agentReplies.filter((t) => /<[^>]+>|\[[a-z_ ]+\]/i.test(t)).length;

const report = {
  ok:
    owner1ReplyDelayMs !== null &&
    momReplyDelayMs !== null &&
    owner3ReplyDelayMs !== null &&
    momReplyCaptions.length > 0 &&
    !falseTextClaim &&
    markupLeaks === 0,
  roomName,
  guestJoinedAt,
  owner1ReplyDelayMs,
  momReplyDelayMs,
  momReplyCaptions,
  falseTextClaim,
  owner3ReplyDelayMs,
  owner3ReplyCaptions,
  markupLeaks,
  agentReplies,
  eventsCount: events.length,
};

writeFileSync(outJson, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
process.exit(report.ok ? 0 : 1);
