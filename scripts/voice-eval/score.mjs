// Score a converse.mjs recording.
//
// usage: node score.mjs <run.json> [more.json ...]   (several runs are pooled)
//
// Reply timing: gap from the end of the user's audio to the first agent audio.
//   Human median is ~200 ms; over ~700 ms reads as hesitation (Levinson &
//   Torreira 2015). Ours includes STT end-of-turn, LLM and TTS.
// Reply shape: words per reply, their spread (humans vary a lot), how often a
//   reply ends on a question, stock reaction-word openers, markup leaking into
//   captions.
// Listening: short agent sounds while the user is still talking are
//   backchannels ("mm-hm"); long ones are interruptions. presence: when the
//   mid-turn clips start relative to the caller's pause, and how many land on
//   their next phrase.
// Sounds: every non-speech sound by kind, where each landed (a caller pause,
//   their words, Ferni's own speech, just before a reply, or silence over
//   2.5 s after the caller stopped), and the same clip again within 60 s
//   (sounds.mjs). Thresholds start WARN-only (nightly/capabilities.json).
// Caller audio: a run whose caller lines went out over MAX_SEND_RATIO x real time
//   (converse-timing.mjs) was heard in fragments, so it is left out of every
//   timing number; when no run is left, those numbers read "timing invalid".
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareToTargets, computeHumanness } from './humanness.mjs';
import { extractEntrainmentSamples } from './entrainment.mjs';
import { presenceOfRuns } from './presence.mjs';
import { cutSoundsOf, placeSounds, poolSoundMetrics, soundMetrics } from './sounds.mjs';
import { scoreTemporalPhysics } from './temporal-physics.mjs';
import { checksFor } from './transcript-checks.mjs';
import { TIMING_INVALID, callerAudioOfRun, timingInvalidNote } from './converse-timing.mjs';

const STOCK_OPENER = /^(?:oh+|ugh+|ha(?:ha)*|hah|yeah|yep|hmm+|mm+|ah+|aw+|wow|whoa)\b/i;
const BACKCHANNEL_MAX_MS = 1500;

const pct = (xs, p) => {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
};
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const round = (x, d = 2) => (x === null ? null : Math.round(x * 10 ** d) / 10 ** d);

const THERAPIST =
  /how (does|did|do) (that|it|this) (feel|make you feel)|what's that like for you|what's underneath|that sounds (really |so |incredibly )?(exhausting|frustrating|hard|tough|overwhelming|stressful|difficult)|that's (so |incredibly |really )?(valid|frustrating|exhausting)|i hear you|thank you for (sharing|trusting)|i'm honored|i'm (right )?here (for you|if you)|sit (with|in) (that|the quiet)|be gentle with yourself|give yourself permission/i;
const HUMAN_MARKERS =
  /\b(i mean|honestly|kinda|sort of|kind of|you know|wait|actually|oh man|man,|haha|ha,|like,|anyway|i dunno|i guess|pretty much)\b|\[laughter\]/i;
const HUMAN_MARKERS_G = new RegExp(HUMAN_MARKERS.source, 'gi');
// Ferni telling its own story instead of answering: backstory names, fabricated
// pet/personal anecdotes ("mine once ate a shoe"), "what I'm doing right now" asides,
// and "I remember when" openers.
const SELF_STORY =
  /\b(tanaka|wyoming|japan|my (old )?(neighbou?r|mentor|dad|mom|grandm\w*|porch|kitchen)|my (?:dog|cat|pet|puppy|kitten) once|mine once\b|i once (?:had|owned|ate|woke|tried) a|i remember (when|this)|(just )?(poured|pouring|brewing|sipping) (myself )?(a |another )?(cup|tea|coffee)|cup of (tea|coffee|genmaicha)|when i was (a kid|young|growing up)|reminds me of (a|this|one|when) )/i;
// Lines written by code, not the model: the time-of-day presence lines and
// task-transition phrases (src/personas/shared/better-than-human-personality.ts,
// src/tasks/transitions.ts).
const SCRIPTED =
  /weekend evenings feel different|that golden hour light|day winding down|the transition into evening|let's not skip over this|do you realize what you just said|stop\. let me acknowledge something|before we move on.{0,3}that's worth celebrating|can i share a lesson i picked up/i;
let audibleFalseStarts = 0;
let greeting = null;
let greetingUtterances = 0;
const delays = [];
const perceived = [];
let openingSounds = 0;
const replies = [];
let backchannels = 0;
let interruptions = 0;
let userSpeechMs = 0;
const overlaps = []; // caller talking over the agent (converse.mjs @backchannel / @interrupt)
// Who each run called as (run.sh records meta.uid); empty for runs made
// before 2026-10-05, which all called as voice-eval-sam.
const users = new Set();

const runs = [];
const timedRuns = []; // runs whose caller audio went out in real time: the only ones timed (#2740)
const timingInvalid = []; // { file, maxRatio } of the rest
const soundRuns = [];
// How well the agent heard the scripted caller, and whether it heard itself.
const stt = { edits: 0, refWords: 0 };
const echo = { phantomCallerCaptions: 0, selfInterruptions: 0, phantoms: [] };
// Greetings that asked something, met by a hello, then answered by Ferni himself (B2).
const ownOpener = { asked: 0, answeredByFerni: 0, replies: [] };
const scenarioDir =
  process.env.EVAL_SCENARIO_DIR || join(dirname(fileURLToPath(import.meta.url)), 'scenarios');
for (const file of process.argv.slice(2)) {
  const run = JSON.parse(readFileSync(file, 'utf8'));
  runs.push(run);
  soundRuns.push(soundMetrics(placeSounds(run), { cut: cutSoundsOf(run).length }));
  if (run.meta?.uid) users.add(run.meta.uid);
  const checks = checksFor(run, scenarioDir);
  if (checks) {
    stt.edits += checks.stt.edits;
    stt.refWords += checks.stt.refWords;
    echo.phantomCallerCaptions += checks.echo.phantomCallerCaptions;
    echo.selfInterruptions += checks.echo.selfInterruptions;
    echo.phantoms.push(...checks.echo.phantoms);
    if (checks.opener) {
      ownOpener.asked++;
      if (checks.opener.flagged) {
        ownOpener.answeredByFerni++;
        ownOpener.replies.push(`${checks.opener.asked} -> ${checks.opener.reply}`);
      }
    }
  }
  const audio = callerAudioOfRun(run);
  if (!audio.valid) {
    timingInvalid.push({ file: basename(file), maxRatio: audio.maxRatio });
    console.error(`score.mjs: ${basename(file)}: ${timingInvalidNote(audio)}; not timed`);
  } else timedRuns.push(run);
  // Reply timing, talk-over and backchannels only from a caller who spoke in real time.
  const timed = audio.valid;
  if (timed)
    for (const r of run.results)
      if (typeof r.replyDelayMs === 'number') delays.push(r.replyDelayMs);
  if (timed) for (const r of run.results) if (r.mode) overlaps.push(r);

  // Side-track clips (backchannels, opening sounds) come from a track whose
  // name mentions "background"; the reply voice is the other agent track.
  const side = run.tracks.filter((t) => /background/i.test(t.name));
  for (const r of timed ? run.results : []) {
    if (typeof r.replyDelayMs !== 'number') continue;
    const replyAt = r.userEndedAt + r.replyDelayMs;
    const clipStarts = side
      .flatMap((t) => t.voice.map(([vs]) => vs))
      .filter((vs) => vs >= r.userEndedAt && vs < replyAt);
    if (clipStarts.length) openingSounds++;
    perceived.push(Math.min(r.replyDelayMs, ...clipStarts.map((vs) => vs - r.userEndedAt)));
  }

  // Agent replies to the scripted turns (skip the greeting, before the first turn).
  const firstTurnAt = run.userSpeech[0]?.[0] ?? 0;
  for (const e of run.events) if (e.who === 'agent' && e.t > firstTurnAt) replies.push(e.text);
  greeting ??=
    run.events
      .filter((e) => e.who === 'agent' && e.t <= firstTurnAt)
      .map((e) => e.text)
      .join(' ') || null;
  greetingUtterances = Math.max(
    greetingUtterances,
    run.events.filter((e) => e.who === 'agent' && e.t <= firstTurnAt).length
  );

  for (const [start, end] of timed ? run.userSpeech : []) {
    userSpeechMs += end - start;
    for (const track of run.tracks.filter((t) => !/background/i.test(t.name))) {
      for (const [vs, ve] of track.voice) {
        if (vs > start && vs < end && ve - vs >= 150 && ve - vs <= BACKCHANNEL_MAX_MS)
          audibleFalseStarts++;
      }
    }
    for (const track of run.tracks) {
      for (const [vs, ve] of track.voice) {
        if (vs < start + 300 || vs > end) continue; // starts while the user is talking
        if (ve - vs <= BACKCHANNEL_MAX_MS) backchannels++;
        else interruptions++;
      }
    }
  }
}

// Five-word runs that show up in more than one reply: a person doesn't
// repeat a sentence a minute later.
const repeatedPhrases = (() => {
  const seen = new Map();
  replies.forEach((t, i) => {
    const w =
      t
        .toLowerCase()
        .replace(/<[^>]+>|\[[^\]]*\]/g, ' ')
        .match(/[a-z']+/g) ?? [];
    for (let k = 0; k + 5 <= w.length; k++) {
      const g = w.slice(k, k + 5).join(' ');
      if (!seen.has(g)) seen.set(g, new Set());
      seen.get(g).add(i);
    }
  });
  return [...seen].filter(([, ids]) => ids.size > 1).map(([g]) => g);
})();
const words = replies.map((t) => t.split(/\s+/).filter(Boolean).length);
const m = mean(words);
const sd = m === null ? null : Math.sqrt(mean(words.map((w) => (w - m) ** 2)));
// Every run's caller audio was stretched: no timing number from this pool means anything.
const untimed = timingInvalid.length > 0 && timedRuns.length === 0;
const timing = (value) => (untimed ? TIMING_INVALID : value);
const score = {
  users: [...users],
  replies: replies.length,
  // Runs left out of every timing number below because their caller audio was sent over
  // MAX_SEND_RATIO x real time (converse-timing.mjs). With none left, those numbers read TIMING_INVALID.
  callerAudio: { runs: runs.length, timingInvalid },
  replyDelayMs: timing({ p50: pct(delays, 50), p90: pct(delays, 90), n: delays.length }),
  // First agent sound of any kind (an opening "mm" counts): the gap people hear.
  perceivedDelayMs: timing({ p50: pct(perceived, 50), p90: pct(perceived, 90) }),
  openingSounds: timing(openingSounds),
  wordsPerReply: {
    mean: round(m, 1),
    min: words.length ? Math.min(...words) : null,
    max: words.length ? Math.max(...words) : null,
    cv: m ? round(sd / m) : null,
  },
  questionEndRate: round(replies.filter((t) => /\?\s*$/.test(t)).length / (replies.length || 1)),
  stockOpenerRate: round(
    replies.filter((t) => STOCK_OPENER.test(t.trim())).length / (replies.length || 1)
  ),
  markupInCaptions: replies.filter((t) => /<[^>]+>|\[[a-z_ ]+\]/i.test(t)).length,
  backchannelsPerMinuteOfUserSpeech: timing(
    round(backchannels / Math.max(userSpeechMs / 60000, 1e-9), 1)
  ),
  backchannels: timing(backchannels),
  interruptions: timing(interruptions),
  // A caller's "mm-hmm" while the agent talks should not stop it (a human
  // keeps going); a real interruption should stop it fast (people yield
  // within a few hundred ms).
  talkOver: timing(
    (() => {
      const bc = overlaps.filter((o) => o.mode === 'backchannel' && o.agentTalking);
      const it = overlaps.filter((o) => o.mode === 'interrupt' && o.agentTalking);
      return {
        backchannels: bc.length,
        backchannelStoppedAgent: bc.filter((o) => o.stopped && o.stopLatencyMs < 1500).length,
        interruptYieldedFast: it.filter((o) => o.stopped && o.stopLatencyMs < 1500).length,
        interrupts: it.length,
        interruptYielded: it.filter((o) => o.stopped).length,
        interruptStopMs: {
          p50: pct(
            it.filter((o) => o.stopped).map((o) => o.stopLatencyMs),
            50
          ),
        },
        notTalkingWhenOverlapped: overlaps.filter((o) => !o.agentTalking).length,
      };
    })()
  ),
  // Therapist / host register a friend wouldn't use (feelings probes, stock
  // validation, performative gratitude), and hype.
  therapistRate: round(replies.filter((t) => THERAPIST.test(t)).length / (replies.length || 1)),
  // Spoken-language markers people use and written text doesn't.
  humanMarkerRate: round(
    replies.filter((t) => HUMAN_MARKERS.test(t)).length / (replies.length || 1)
  ),
  // A marker in too many replies is a tic, not a person ("honestly" in 10 of 26).
  topMarkerRate: (() => {
    const counts = new Map();
    for (const t of replies) {
      for (const m of new Set(
        (t.toLowerCase().match(HUMAN_MARKERS_G) ?? []).map((x) => x.trim())
      )) {
        counts.set(m, (counts.get(m) ?? 0) + 1);
      }
    }
    const [word, n] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
    return { word, rate: round(n / (replies.length || 1)) };
  })(),
  exclamationRate: round(replies.filter((t) => /!/.test(t)).length / (replies.length || 1)),
  // About the caller, not Ferni: replies that tell Ferni's own story.
  selfStoryRate: round(replies.filter((t) => SELF_STORY.test(t)).length / (replies.length || 1)),
  scriptedLineHits: replies.filter((t) => SCRIPTED.test(t)).length,
  // Replies cancelled after a word or two ("The", "So"). Captions appear as a
  // reply starts, so this also counts ones cut within ~20 ms that nobody hears.
  falseStartCaptions: replies.filter((t) => t.trim().split(/\s+/).filter(Boolean).length <= 2)
    .length,
  // The audible kind: 150 ms to 1.5 s of reply voice while the caller is talking.
  audibleFalseStarts: timing(audibleFalseStarts),
  repeatedPhraseCount: repeatedPhrases.length,
  repeatedPhrases: repeatedPhrases.slice(0, 10),
  greetingUtterances,
  greeting,
  // Word error rate of the agent's captions of the caller against the script.
  stt: { ...stt, wer: stt.refWords ? round(stt.edits / stt.refWords, 3) : null },
  echo,
  ownOpener,
  // Phone runs (run.sh phone): background clips heard over the phone line.
  backgroundReach: runs.some((r) => r.agentRoom?.backgroundReach)
    ? runs.reduce(
        (acc, r) => ({
          clips: acc.clips + (r.agentRoom?.backgroundReach?.clips ?? 0),
          reached: acc.reached + (r.agentRoom?.backgroundReach?.reached ?? 0),
        }),
        { clips: 0, reached: 0 }
      )
    : null,
  // Phone runs: each heard gap split into uplink, agent, downlink (phone-merge.mjs).
  phoneLegsMs: (() => {
    const turns = runs
      .flatMap((r) => r.agentRoom?.turns ?? [])
      .filter((t) => t.agentMs !== undefined);
    if (!turns.length) return null;
    const leg = (k) => {
      const xs = turns.map((t) => t[k]).filter((x) => typeof x === 'number');
      return { p50: pct(xs, 50), p90: pct(xs, 90) };
    };
    return {
      n: turns.length,
      uplink: leg('uplinkMs'),
      agent: leg('agentMs'),
      agentVoice: leg('agentVoiceMs'),
      downlink: leg('downlinkMs'),
    };
  })(),
  // Turn shape and stance against human conversation (humanness.mjs). Targets:
  // HUMAN_TARGETS, or the research file when present.
  // nameUseRate: the caller's name (EVAL_CALLER_NAME, default Sam) in Ferni's turns.
  humanness: computeHumanness(runs, { callerName: process.env.EVAL_CALLER_NAME ?? 'Sam' }),
  // Mid-turn backchannels against the caller's pauses (presence.mjs).
  presence: timing(presenceOfRuns(timedRuns)),
  // TurnBench / Service-Duplex-Bench full-duplex temporal physics (temporal-physics.mjs).
  temporalPhysics: timing(
    scoreTemporalPhysics({
      turnTransitionGapsMs: delays,
      bargeInYieldLatenciesMs: overlaps
        .filter(
          (o) =>
            o.mode === 'interrupt' &&
            o.agentTalking &&
            o.stopped &&
            typeof o.stopLatencyMs === 'number'
        )
        .map((o) => o.stopLatencyMs),
      backchannelOverlaps: overlaps
        .filter((o) => o.mode === 'backchannel' && o.agentTalking)
        .map((o) => ({ survived: !(o.stopped && o.stopLatencyMs < 1500) })),
      interruptedReplies: overlaps
        .filter((o) => o.mode === 'interrupt' && o.agentTalking && o.stopped)
        .map(() => ({ unspokenTailReferenced: false })),
      entrainmentSamples: extractEntrainmentSamples(timedRuns),
    })
  ),
  // Ferni's non-speech sounds and where they landed (sounds.mjs).
  sounds: poolSoundMetrics(soundRuns),
  replyTexts: replies,
};
const targetsFile =
  process.env.HUMAN_TARGETS ??
  `${homedir()}/Documents/voiceai-evidence/human-baselines/score-targets.json`;
if (existsSync(targetsFile)) {
  score.vsHuman = compareToTargets(score.humanness, JSON.parse(readFileSync(targetsFile, 'utf8')));
}
console.log(JSON.stringify(score, null, 2));
