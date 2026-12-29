// Cut a recorded voice-eval call into the windows a listener model scores: a few alternating
// caller and Ferni turns, each its own 16 kHz mono clip, ending on a Ferni turn (listener-score.mjs).
//
// Listener models trained on spoken dialogue (SDiaReward and its kind) take one short multi-turn
// episode at a time: turns alternate, start with the other speaker, and each clip is cut at 30 s.
// A whole call does not fit, so each Ferni reply ends one window holding the turns just before it.
//
// Turns come from the run's own clock, never from captions: a caller turn is a scripted line
// (userSpeech, silence-only lines dropped), a Ferni turn runs from his first voice after a line
// (userEndedAt + replyDelayMs) to the next caller line, or to the end of his audio. The words
// beside each clip are the captions heard in that span. Only test calls are cut (isTestRun).
import { callerSilent } from './predicates/index.mjs';
import { MIX_RATE, mixParts, partsOf, wavBytes } from './mix-tracks.mjs';

/** The id prefix of every voice-eval test account (eval-users.ts EVAL_PREFIX). */
export const TEST_UID_PREFIX = 'voice-eval-';
export const LISTENER_RATE = 16000;
export const MAX_TURN_MS = 30000;
export const MAX_WINDOW_TURNS = 8;

/** True only for a converse.mjs run of a voice-eval test account: never a member's call. */
export function isTestRun(run) {
  const uid = run?.meta?.uid;
  return typeof uid === 'string' && uid.startsWith(TEST_UID_PREFIX) && Boolean(run?.mic?.file);
}

/** The call's turns on one clock, in order: { role: 'user' | 'assistant', startT, endT }. */
export function turnsOf(run, audioEndT) {
  const lines = (run.userSpeech ?? []).filter((l) => !callerSilent(l)).map(([s, e]) => [s, e]);
  const replies = (run.results ?? [])
    .filter((r) => typeof r.userEndedAt === 'number' && typeof r.replyDelayMs === 'number')
    .map((r) => r.userEndedAt + r.replyDelayMs)
    .filter((t) => t >= 0);
  const firstLine = lines.length ? lines[0][0] : audioEndT;
  const greeting = (run.tracks ?? []).map((t) => t.startT).filter((t) => typeof t === 'number');
  const starts =
    greeting.length && Math.min(...greeting) < firstLine ? [Math.min(...greeting)] : [];
  const turns = lines.map(([s, e]) => ({ role: 'user', startT: s, endT: e }));
  for (const start of [...starts, ...replies]) {
    const next = lines.find(([s]) => s > start);
    const endT = next ? next[0] : audioEndT;
    if (endT > start) turns.push({ role: 'assistant', startT: start, endT });
  }
  turns.sort((a, b) => a.startT - b.startT);
  // One turn per speaker change: a reply cut by the caller and resumed is still one turn.
  const merged = [];
  for (const t of turns) {
    const last = merged.at(-1);
    if (last && last.role === t.role) last.endT = Math.max(last.endT, t.endT);
    else merged.push({ ...t });
  }
  return merged;
}

/** The words heard in a turn: the fullest caption of each line said in that span. */
export function wordsIn(run, turn) {
  const who = turn.role === 'user' ? 'user' : 'agent';
  const said = (run.events ?? [])
    .filter((e) => e.who === who && e.t >= turn.startT && e.t <= turn.endT + 1500)
    .map((e) => String(e.text ?? '').trim())
    .filter(Boolean);
  // Captions grow word by word: keep a line only if no later one extends it.
  return said
    .filter((text, i) => !said.slice(i + 1).some((later) => later.startsWith(text)))
    .join(' ');
}

/** Each window: the turns ending on one Ferni turn, starting on a caller turn, at most maxTurns. */
export function windowsOf(turns, maxTurns = MAX_WINDOW_TURNS) {
  const windows = [];
  turns.forEach((turn, i) => {
    if (turn.role !== 'assistant') return;
    let from = Math.max(0, i - maxTurns + 1);
    if (turns[from].role === 'assistant') from += 1;
    if (from < i) windows.push({ endsOnTurn: i, turns: turns.slice(from, i + 1) });
  });
  return windows;
}

/** 24 kHz PCM resampled to 16 kHz (linear). */
export function to16k(pcm) {
  const n = Math.floor((pcm.length * LISTENER_RATE) / MIX_RATE);
  const out = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i * MIX_RATE) / LISTENER_RATE;
    const j = Math.floor(x);
    const a = pcm[j] ?? 0;
    const b = pcm[j + 1] ?? a;
    out[i] = Math.round(a + (b - a) * (x - j));
  }
  return out;
}

/**
 * The run's windows with their clips: { id, endsOnTurn, conversation } where conversation is the
 * chat-format list listener models read ({ role, content: [{ type: 'text' }, { type: 'audio' }] }).
 * writeClip(name, bytes) saves one clip and returns its path.
 */
export function listenerWindows(run, writeClip, { readWav, maxTurns } = {}) {
  const parts = partsOf(run, readWav);
  const stereo = mixParts(parts, { stereo: true });
  const t0 = Math.min(...parts.map((p) => p.startT));
  const frames = stereo.pcm.length / 2;
  const audioEndT = t0 + (frames / MIX_RATE) * 1000;
  const turns = turnsOf(run, audioEndT);
  const clipOf = (turn, i) => {
    const ch = turn.role === 'user' ? 0 : 1;
    const from = Math.max(0, Math.round(((turn.startT - t0) / 1000) * MIX_RATE));
    const span = Math.min(turn.endT - turn.startT, MAX_TURN_MS);
    const to = Math.min(frames, from + Math.round((span / 1000) * MIX_RATE));
    const mono = new Int16Array(Math.max(0, to - from));
    for (let k = 0; k < mono.length; k++) mono[k] = stereo.pcm[(from + k) * 2 + ch];
    return writeClip(`turn-${i}.wav`, wavBytes(to16k(mono), { rate: LISTENER_RATE }));
  };
  const clips = new Map();
  const clip = (i) => {
    if (!clips.has(i)) clips.set(i, clipOf(turns[i], i));
    return clips.get(i);
  };
  return windowsOf(turns, maxTurns).map((w) => ({
    id: `w${w.endsOnTurn}`,
    endsOnTurn: w.endsOnTurn,
    conversation: w.turns.map((t) => {
      const i = turns.indexOf(t);
      return {
        role: t.role,
        content: [
          { type: 'text', text: wordsIn(run, t) },
          { type: 'audio', audio: clip(i) },
        ],
      };
    }),
  }));
}
