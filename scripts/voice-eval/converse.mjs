// Voice eval: play one scripted conversation into a live LiveKit room and record it.
//
// usage: node converse.mjs <wss-url> <token> <out.json> <turn1.pcm> [turn2.pcm ...]
//
// Each turn is 48 kHz mono s16le PCM, spoken after the agent finishes. A turn
// given as "-::pause::<ms>" speaks nothing: it waits for the agent to be quiet, <ms>,
// then quiet again (a handoff's arrival line). A turn
// given as "<pcm>::backchannel::<ms>" or "<pcm>::interrupt::<ms>" is instead
// spoken <ms> after the agent started its current reply, over it: a caller's
// "mm-hmm" should not stop the agent; a real interruption should, quickly. The mic
// streams continuous silence between turns, like a real microphone (ink-2 turn
// detection needs continuous audio). Records the agent's transcribed words
// (lk.transcription text streams), per-turn reply delay, when the user was
// speaking, and each agent audio track separately (main voice vs. background,
// so backchannels on a side track can be counted).
//
// VOICE_EVAL_PHONE=1 (run.sh phone): the room has no agent, only a SIP participant
// whose call reaches the agent over the phone network, so its one track is "the
// agent" (reply voice and background sounds mixed, as a caller hears them). Its
// audio counts only once the call is answered (sip.callStatus "active"), so
// ringback is not taken for a greeting.
// Echo (run.sh --echo, echo-mixer.mjs): the mic sends the caller plus the agent's own
// audio, delayed and attenuated. .mic.wav stays the clean caller; .sent.wav was sent.
import { writeFileSync, readFileSync } from 'node:fs';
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
import {
  GREETING_WAIT_MS,
  LineSender,
  MicClock,
  SEND_LEAD_MS,
  SEND_QUEUE_MS,
  TIMING_INVALID,
  callerAudioOf,
  callerDropped,
  callerLine,
  timingInvalidNote,
} from './converse-timing.mjs';
import { callEndWaitMs, callEnded } from './goodbye-end.mjs';
import { EchoMixer, echoConfigFromEnv } from './echo-mixer.mjs';

const [url, token, outJson, ...turns] = process.argv.slice(2);
if (!url || !token || !outJson || turns.length === 0) {
  console.error('usage: node converse.mjs <wss-url> <token> <out.json> <turn.pcm>...');
  process.exit(2);
}

const t0 = Date.now();
const now = () => Date.now() - t0;
const room = new Room();
const events = []; // { t, who, from, text }
// Every data-channel message, any topic: the app routes on JSON `type`
// (handoff_progress, handoff_complete, ...), sent to the whole room.
const data = []; // { t, from, topic, payload }
const tracks = new Map(); // sid -> { name, bufs, voice: [[startT, endT], ...] }
const userSpeech = []; // [startT, endT, audioMs, peak] of each scripted utterance
let mainVoiceLastAt = 0;
let mainVoiceStartedAt = 0;
const phone = process.env.VOICE_EVAL_PHONE === '1';
const answered = (p) => p.attributes?.['sip.callStatus'] === 'active';
const echoCfg = echoConfigFromEnv();
const echo = echoCfg ? new EchoMixer(echoCfg) : null;
const sentBufs = [];

room.on(RoomEvent.TrackSubscribed, async (track, pub, participant) => {
  if (track.kind !== TrackKind.KIND_AUDIO) return;
  const name = `${participant.identity}:${pub.name || track.sid}`;
  const rec = { name, bufs: [], voice: [], startT: null };
  tracks.set(track.sid, rec);
  const isMain = /roomio_audio|agent_audio|^[^:]+:$/.test(name) || !/background/.test(name);
  let open = null;
  let lastLoud = 0;
  try {
    for await (const frame of new AudioStream(track, { sampleRate: 24000, numChannels: 1 })) {
      if (phone && !answered(participant)) continue;
      const pcm = new Int16Array(frame.data.buffer, frame.data.byteOffset, frame.data.length);
      if (echo) echo.push(track.sid, pcm, frame.sampleRate);
      if (rec.startT === null) rec.startT = now();
      rec.bufs.push(Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength));
      let peak = 0;
      for (const s of pcm) peak = Math.max(peak, Math.abs(s));
      const t = now();
      if (peak > 500) {
        if (open === null || t - lastLoud > 400) {
          if (open !== null) rec.voice.push([open, lastLoud]);
          open = t;
        }
        lastLoud = t;
        if (isMain) {
          if (t - mainVoiceLastAt > 700) mainVoiceStartedAt = t;
          mainVoiceLastAt = t;
        }
      } else if (open !== null && t - lastLoud > 400) {
        rec.voice.push([open, lastLoud]);
        open = null;
      }
    }
  } catch (err) {
    if (!stop) throw err;
  }
  if (open !== null) rec.voice.push([open, lastLoud]);
});

room.registerTextStreamHandler('lk.transcription', async (reader, info) => {
  try {
    const text = await reader.readAll();
    const who = info.identity === room.localParticipant?.identity ? 'user' : 'agent';
    // `from` tells which agent participant spoke, so a handoff shows up.
    if (text.trim()) events.push({ t: now(), who, from: info.identity, text: text.trim() });
  } catch (err) {
    if (!stop) throw err;
  }
});

room.on(RoomEvent.DataReceived, (payload, participant, _kind, topic) => {
  const raw = Buffer.from(payload).toString('utf8');
  let parsed = raw;
  try {
    parsed = JSON.parse(raw);
  } catch {
    // not JSON: keep the text
  }
  data.push({ t: now(), from: participant?.identity ?? null, topic: topic ?? null, payload: parsed });
});

// Nothing is written for a dropped caller, so no scorer can take the file for a call.
room.on(RoomEvent.Disconnected, (reason) => {
  if (!callerDropped(reason)) return;
  console.error(`converse.mjs: CALLER DROPPED at ${now()} ms (disconnect reason ${reason}); run the call again`);
  process.exit(1);
});

await room.connect(url, token, { autoSubscribe: true, dynacast: false });
// The pump paces itself against the clock (MicClock), so the queue only has to hold the lead
// plus one catch-up frame. Each line is stamped with when its first and last samples play, not
// when they were queued, so "caller finished" is not early by the lead (the old 1000 ms queue
// made every reply delay read up to a second long).
const source = new AudioSource(48000, 1, SEND_QUEUE_MS);
const mic = LocalAudioTrack.createAudioTrack('mic', source);
const opts = new TrackPublishOptions();
opts.source = TrackSource.SOURCE_MICROPHONE;
await room.localParticipant.publishTrack(mic, opts);

// The mic sends whatever audio is due on the clock, silence between lines (#2740): a late wake
// sends a bigger frame, not a slower line.
const micClock = new MicClock(now);
let speaking = null; // the LineSender being sent
let stop = false;
const micBufs = [];
let micStartT = null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pump = (async () => {
  while (!stop) {
    const lateBefore = micClock.lateMs;
    const n = micClock.due();
    // A stall went out as silence: write it into the recordings too, so they stay on the run clock.
    const gap = Math.round((micClock.lateMs - lateBefore) * 48);
    if (gap > 0 && micStartT !== null) {
      micBufs.push(Buffer.alloc(gap * 2));
      if (echo) sentBufs.push(Buffer.alloc(gap * 2));
    }
    if (n === 0) {
      await sleep(5);
      continue;
    }
    const frame = new Int16Array(n);
    const line = speaking;
    line?.fill(frame, micClock);
    if (micStartT === null) micStartT = Math.round(micClock.playAt(0));
    micBufs.push(Buffer.from(frame.buffer, frame.byteOffset, frame.byteLength));
    const sent = echo ? echo.mix(frame) : frame;
    if (echo) sentBufs.push(Buffer.from(sent.buffer, sent.byteOffset, sent.byteLength));
    await source.captureFrame(new AudioFrame(sent, 48000, 1, n));
    micClock.queued(n);
    if (line?.allQueued) {
      line.accepted(now());
      speaking = null;
    }
  }
})();

/** Start sending a caller line; resolves with it once its last sample has played. */
function say(path) {
  const buf = readFileSync(path);
  const line = new LineSender(new Int16Array(buf.buffer, buf.byteOffset, buf.length / 2));
  speaking = line;
  const ended = (async () => {
    while (!line.done) await sleep(10);
    // Queued ahead by the lead: the caller has finished when the last sample has played.
    while (now() < line.end) await sleep(5);
    userSpeech.push(callerLine(line.start, line.end, buf));
    return line.end;
  })();
  return { line, ended };
}

async function waitAgentDone(maxMs) {
  const start = now();
  while (now() - start < maxMs) {
    if (mainVoiceLastAt > start && now() - mainVoiceLastAt > 2000) return;
    await sleep(100);
  }
}

/** Until the agent has been quiet for 2 s (it may already be). */
async function waitQuiet(maxMs) {
  const start = now();
  while (now() - start < maxMs && now() - mainVoiceLastAt < 2000) await sleep(100);
}

/** Talk over the agent's current reply; report whether and how fast it stopped. */
async function overlap(path, mode, atMs, replyStartedAt) {
  // Queued SEND_LEAD_MS ahead, so the line starts playing at replyStartedAt + atMs.
  while (now() < replyStartedAt + atMs - SEND_LEAD_MS) await sleep(10);
  const { line, ended } = say(path);
  while (line.start === null || now() < line.start) await sleep(5);
  const startedAt = line.start;
  const agentTalking = now() - mainVoiceLastAt < 300;
  // The agent has stopped when its voice has been silent for 700 ms; natural
  // pauses between its sentences are shorter.
  let stoppedAt = null;
  while (now() - startedAt < 4000) {
    if (now() - mainVoiceLastAt > 700) {
      stoppedAt = mainVoiceLastAt;
      break;
    }
    await sleep(20);
  }
  const endedAt = await ended;
  return {
    turn: path.split('/').pop(),
    mode,
    overlapAt: atMs,
    agentTalking,
    stopped: stoppedAt !== null,
    stopLatencyMs: stoppedAt !== null ? Math.max(0, stoppedAt - startedAt) : null,
    userEndedAt: endedAt,
  };
}

if (phone) {
  const start = now();
  while (![...room.remoteParticipants.values()].some(answered)) {
    if (now() - start > 90000) {
      console.error('converse.mjs: the phone call was not answered in 90 s');
      process.exit(1);
    }
    await sleep(100);
  }
}
await waitAgentDone(GREETING_WAIT_MS); // the greeting
const results = [];
let replyStartedAt = 0;
for (const arg of turns) {
  const [path, mode, at] = arg.split('::');
  if (mode === 'pause') {
    // A handoff: the outgoing persona's goodbye, the swap, the teammate's first line.
    await waitQuiet(30000);
    await sleep(Number(at) || 3000);
    await waitQuiet(30000);
    results.push({ turn: 'pause', mode, at: Number(at) });
    continue;
  }
  if (mode === 'data') {
    // A UI action (music_control, approvals): sent the way the web app sends
    // it, reliable and with no topic, once the agent is quiet.
    await waitQuiet(30000);
    const payload = readFileSync(path, 'utf8').trim();
    await room.localParticipant.publishData(new TextEncoder().encode(payload), { reliable: true });
    results.push({ turn: path.split('/').pop(), mode, sentAt: now(), payload: JSON.parse(payload) });
    await sleep(Number(at) || 3000);
    continue;
  }
  if (mode) {
    results.push(await overlap(path, mode, Number(at), replyStartedAt));
    if (mode === 'interrupt') {
      // The agent should now answer the interruption.
      const before = mainVoiceLastAt;
      const waitStart = now();
      while (now() - waitStart < 15000 && mainVoiceLastAt <= before) await sleep(20);
      results[results.length - 1].replyDelayMs =
        mainVoiceLastAt > before ? mainVoiceStartedAt - results[results.length - 1].userEndedAt : null;
      replyStartedAt = mainVoiceStartedAt;
    }
    continue;
  }
  await waitQuiet(30000);
  const endedAt = await say(path).ended;
  const before = mainVoiceLastAt;
  const waitStart = now();
  while (now() - waitStart < 15000 && mainVoiceLastAt <= before) await sleep(20);
  const first = mainVoiceLastAt > before ? mainVoiceStartedAt : null;
  if (first !== null) replyStartedAt = first;
  results.push({
    turn: path.split('/').pop(),
    userEndedAt: endedAt,
    replyDelayMs: first !== null ? first - endedAt : null,
  });
}
await waitAgentDone(30000);
// A scenario that ends on a goodbye waits for the agent to end the call (goodbye-end.mjs)
let roomClosedAt = null;
const onClosed = () => void (roomClosedAt ??= now()); // only the agent's close, not our own
room.on(RoomEvent.Disconnected, onClosed);
const endWaitMs = callEndWaitMs(process.env.VOICE_EVAL_META);
for (const start = now(); now() - start < endWaitMs; await sleep(100)) {
  if (callEnded({ data, roomClosedAt }).ended) break;
}
room.off(RoomEvent.Disconnected, onClosed);
await sleep(1500);
stop = true;
await pump;
await room.disconnect();

function wav(pcm, rate) {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

const micFile = outJson.replace(/\.json$/, '.mic.wav');
writeFileSync(micFile, wav(Buffer.concat(micBufs), 48000));
const sentFile = echo ? outJson.replace(/\.json$/, '.sent.wav') : null;
if (echo) writeFileSync(sentFile, wav(Buffer.concat(sentBufs), 48000));
const trackSummaries = [];
for (const [sid, rec] of tracks) {
  const pcm = Buffer.concat(rec.bufs);
  const file = outJson.replace(/\.json$/, `.${rec.name.replace(/[^A-Za-z0-9_-]/g, '_')}.${sid.slice(-6)}.wav`);
  writeFileSync(file, wav(pcm, 24000));
  trackSummaries.push({ name: rec.name, file, voice: rec.voice, startT: rec.startT });
}
// run.sh passes who the call ran as (meta.uid) so a scorecard can be traced
// back to its Firestore user. wallT0 is the epoch ms every `t` counts from,
// to line turns up with agent logs.
let meta = null;
try {
  meta = process.env.VOICE_EVAL_META ? JSON.parse(process.env.VOICE_EVAL_META) : null;
} catch {
  console.error('converse.mjs: VOICE_EVAL_META is not JSON; not recorded');
}
// Each line's send ratio (#2740). A call whose caller audio didn't go out in real time can't be
// timed: its reply delays read "timing invalid" (the measured value stays as replyDelayRawMs).
const callerAudio = { ...callerAudioOf(userSpeech), lateMs: Math.round(micClock.lateMs) };
if (!callerAudio.valid) {
  console.error(`converse.mjs: CALLER AUDIO INVALID: ${timingInvalidNote(callerAudio)}`);
  for (const r of results) {
    if (typeof r.replyDelayMs !== 'number') continue;
    r.replyDelayRawMs = r.replyDelayMs;
    r.replyDelayMs = TIMING_INVALID;
  }
}
writeFileSync(
  outJson,
  JSON.stringify({ meta, wallT0: t0, endWaitMs, roomClosedAt, results, events, data, userSpeech, callerAudio, tracks: trackSummaries, mic: { file: micFile, startT: micStartT }, echo: echo ? { ...echoCfg, ...echo.stats, sentFile } : null }, null, 2)
);
console.log(JSON.stringify(results));
process.exit(0);
