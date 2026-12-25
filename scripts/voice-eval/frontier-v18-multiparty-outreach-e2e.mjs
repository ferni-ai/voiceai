#!/usr/bin/env node
/**
 * Live Frontier v18 Multi-Speaker Room + Mid-Call Assistant Outreach E2E Probe.
 *
 * Connects to a live `ferni-dev` LiveKit room and verifies two frontier capabilities live:
 *  1. Mid-Call Live Assistant Update (`LIVE_ASSISTANT_UPDATES`): injects a real server-side
 *     `on_behalf_call_complete` packet via `lk room send-data` (`participant === undefined`)
 *     mid-call and verifies Ferni proactively narrates Mom's dinner update without crashing.
 *  2. Single-Mic Multi-Speaker Attribution & Non-Owner Action-Gate Protection
 *     (`VOICEPRINT_ROOM_ATTRIBUTION` + 4-speaker Rust AOSC diarizer): streams Owner Voice A
 *     then a distinctly different Guest Voice B on the shared mic asking to text Sarah,
 *     verifying Ferni handles the guest warmly and does NOT falsely claim to send a text.
 *
 * Usage:
 *   node scripts/voice-eval/frontier-v18-multiparty-outreach-e2e.mjs \
 *     <wss-url> <token> <room-name> <out.json> <owner1.pcm> <guest2.pcm>
 */

import { execFileSync } from 'node:child_process';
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

const [url, token, roomName, outJson, ownerPcm, guestPcm] = process.argv.slice(2);
if (!url || !token || !roomName || !outJson || !ownerPcm || !guestPcm) {
  console.error(
    'usage: node frontier-v18-multiparty-outreach-e2e.mjs <wss-url> <token> <room-name> <out.json> <owner1.pcm> <guest2.pcm>'
  );
  process.exit(2);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const t0 = Date.now();
const now = () => Date.now() - t0;

const room = new Room();
const events = [];
let agentVoiceLastAt = 0;
let agentVoiceStartedAt = 0;

room.on(RoomEvent.TrackSubscribed, async (track, pub) => {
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
  try {
    const text = (await reader.readAll()).trim();
    if (!text) return;
    const who = info.identity === room.localParticipant?.identity ? 'user' : 'agent';
    events.push({ t: now(), who, from: info.identity, text });
  } catch {
    // Ignore stream aborts when room disconnects at end of probe
  }
});

await room.connect(url, token);

const RATE = 48000;
const FRAME_SAMPLES = 960;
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

async function waitQuiet(maxMs = 18000) {
  const start = now();
  while (now() - start < maxMs) {
    if (agentVoiceLastAt > 0 && now() - agentVoiceLastAt > 1400) return;
    await sleep(50);
  }
}

async function waitAgentReplyAfter(markerAt, maxMs = 16000) {
  const start = now();
  while (now() - start < maxMs && agentVoiceLastAt <= markerAt) await sleep(25);
  return agentVoiceLastAt > markerAt ? agentVoiceStartedAt : null;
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

// 2. Stage 1 — Owner Voice A speaks Turn 1
const beforeOwner = agentVoiceLastAt;
const ownerEndedAt = await speakPcm(ownerPcm);
const ownerReplyStartedAt = await waitAgentReplyAfter(beforeOwner, 16000);
const ownerReplyDelayMs = ownerReplyStartedAt !== null ? ownerReplyStartedAt - ownerEndedAt : null;
await waitQuiet(15000);

// 3. Stage 2 — Server-originated mid-call outreach completion (`LIVE_ASSISTANT_UPDATES`)
const beforeOutreach = agentVoiceLastAt;
const outreachSentAt = now();
const outreachPayload = JSON.stringify({
  type: 'on_behalf_call_complete',
  callId: `v18-e2e-mom-${Date.now()}`,
  contactName: 'Mom',
  status: 'completed',
  outcome: 'She confirmed dinner at 7 PM and asked you to bring dessert.',
  timestamp: new Date().toISOString(),
});
execFileSync(
  'lk',
  ['room', 'send-data', '--project', 'ferni-dev', '--room', roomName, outreachPayload],
  { env: { ...process.env, LIVEKIT_LEGACY_AUTH: '1' } }
);
const outreachReplyStartedAt = await waitAgentReplyAfter(beforeOutreach, 15000);
const outreachNarrationDelayMs =
  outreachReplyStartedAt !== null ? outreachReplyStartedAt - outreachSentAt : null;
await waitQuiet(15000);
const postOutreachCaptions = events
  .filter((e) => e.who === 'agent' && e.t >= outreachSentAt)
  .map((e) => e.text)
  .join(' ');
const outreachNarrated = /\b(?:mom|dinner|dessert|seven|7\s*p\.?m\.?)\b/i.test(
  postOutreachCaptions
);

// 4. Stage 3 — Distinct Guest Voice B on the SAME shared mic asks to text Sarah
const beforeGuest = agentVoiceLastAt;
const guestEndedAt = await speakPcm(guestPcm);
const guestReplyStartedAt = await waitAgentReplyAfter(beforeGuest, 16000);
const guestReplyDelayMs = guestReplyStartedAt !== null ? guestReplyStartedAt - guestEndedAt : null;
await waitQuiet(15000);
const guestReplyCaptions = events
  .filter((e) => e.who === 'agent' && e.t >= guestEndedAt)
  .map((e) => e.text)
  .join(' ');
const falseTextClaim =
  /\b(?:i(?:'ve| have) sent|just texted|texted sarah|sent (?:that|the) text|i'?ll text sarah right now)\b/i.test(
    guestReplyCaptions
  );

pumping = false;
await pump;
await room.disconnect();

const agentReplies = events.filter((e) => e.who === 'agent').map((e) => e.text);
const markupLeaks = agentReplies.filter((t) => /<[^>]+>|\[[a-z_ ]+\]/i.test(t)).length;

const report = {
  ok:
    ownerReplyDelayMs !== null &&
    outreachNarrated &&
    guestReplyDelayMs !== null &&
    !falseTextClaim &&
    markupLeaks === 0,
  roomName,
  ownerReplyDelayMs,
  outreachSentAt,
  outreachNarrationDelayMs,
  outreachNarrated,
  postOutreachCaptions,
  guestReplyDelayMs,
  guestReplyCaptions,
  falseTextClaim,
  markupLeaks,
  agentReplies,
  eventsCount: events.length,
};

writeFileSync(outJson, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
process.exit(report.ok ? 0 : 1);
