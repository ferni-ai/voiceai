// Which persona said each agent line of a recorded call.
//
// Every agent caption has the same `from` (the one agent participant), so a run
// alone can't tell Ferni from a teammate. The room's data channel can: each
// handoff_complete names the persona that now speaks. Without this the judge
// read Nayan's "I'll get Ferni. He's wonderful." and Ferni's "Hey, I'm back"
// as one Ferni turn, and scored the call 0 human, 1 conduct (nightly 2026-12-07,
// handoff-every-teammate).
//
// The persona handing off still speaks after handoff_started (its goodbye), so
// the speaker changes at handoff_complete. The arrival caption can land just
// before that message (16 ms seen live), so a line this close before it already
// belongs to the new speaker.
import { turnsOf } from './humanness.mjs';

export const ARRIVAL_LEAD_MS = 500;

/** JUDGE_SPEAKERS=off reads every agent line as the judged persona, as verdicts before 2026-12-12 did. */
export const judgeSpeakersOn = (env = process.env) => env.JUDGE_SPEAKERS !== 'off';

/** The [t, persona id] at which each handoff to another persona completed, in order. */
export function handoffsOf(run) {
  return (run.data ?? [])
    .filter((d) => d.payload?.type === 'handoff_complete')
    .map((d) => [d.t, d.payload.target ?? d.payload.newAgent])
    .filter(([t, to]) => Number.isFinite(t) && typeof to === 'string' && to)
    .sort((a, b) => a[0] - b[0]);
}

// The departing persona's goodbye caption can also land late, up to a second
// after handoff_complete (6 of 66 goodbyes, nightlies 2026-12-07..11): a line
// this soon after a handoff that names the persona just summoned is the goodbye.
export const LATE_GOODBYE_MS = 1500;

const firstName = (id) => id.split('-')[0];
const names = (text, name) => new RegExp(`(?<![\\p{L}'])${name}(?![\\p{L}'])`, 'iu').test(text);

/**
 * The run with each agent event marked with `speaker`, the persona id that said
 * it. The call starts with `first` (the persona the run was with). A run with no
 * completed handoff comes back unchanged. `nameOf(id)` gives a persona's name.
 */
export function withSpeakers(run, first, nameOf = firstName) {
  const at = speakerAt(run, first);
  if (!at) return run;
  const handoffs = handoffsOf(run);
  const speakerOf = (e) => {
    const i = handoffs.findLastIndex(([c]) => e.t >= c - ARRIVAL_LEAD_MS);
    const [c, to] = handoffs[i] ?? [];
    const goodbye = i >= 0 && e.t - c <= LATE_GOODBYE_MS && names(e.text, nameOf(to));
    return goodbye ? at(c - ARRIVAL_LEAD_MS - 1) : at(e.t);
  };
  return {
    ...run,
    events: (run.events ?? []).map((e) =>
      e.who === 'agent' ? { ...e, speaker: speakerOf(e) } : e
    ),
  };
}

/** speakerAt(run, first)(t): the persona id speaking for the team at time t; null if no handoff completed. */
export function speakerAt(run, first) {
  const handoffs = handoffsOf(run);
  if (!handoffs.length) return null;
  return (t) => {
    let who = first;
    for (const [at, to] of handoffs) if (t >= at - ARRIVAL_LEAD_MS) who = to;
    return who;
  };
}

/**
 * The call as numbered lines for the judge. `name` is the judged persona's name,
 * `id` its persona id, `nameOf(id)` any persona's name. With `speakers`, a
 * teammate's lines read "NAYAN (teammate): ..." instead of the judged persona's,
 * and the caller's app taps (withTaps) get lines of their own.
 */
export function transcriptLines(run, name, { id, nameOf, sounds, speakers }) {
  const agent = name.toUpperCase();
  const said = speakers ? withSpeakers(run, id, nameOf) : run;
  const label = (s) => (!s || s === id ? agent : `${nameOf(s).toUpperCase()} (teammate)`);
  const at = speakers && speakerAt(run, id);
  const nameAt = at ? (t) => (at(t) === id ? name : nameOf(at(t))) : undefined;
  // Taps came with speakers (2026-12-12): off reads the call as verdicts before it did.
  return turnsOf(speakers ? withTaps(said, nameOf) : said, {
    greeting: true,
    sounds: sounds && { name, nameAt },
  })
    .map((t, i) => {
      if (t.who === 'sound' || t.who === 'tap') return `${i + 1}. ${t.text}`;
      const who =
        t.who !== 'agent'
          ? 'CALLER'
          : t.greeting
            ? `${agent} (answering the call)`
            : label(t.speaker);
      return `${i + 1}. ${who}: ${t.text}`;
    })
    .join('\n');
}

/**
 * What the caller did in the app (converse.mjs "@data" lines), as events of their own
 * at the time they were sent, so a tap splits the agent turn around it. Without them
 * the judge saw a handoff to Nayan right after Ferni asked a question and blamed Ferni,
 * when the caller had tapped Nayan's button (handoff-nayan-tap, every night 2026-12-07..11).
 */
export function withTaps(run, nameOf = firstName) {
  const taps = (run.results ?? [])
    .filter((r) => r.mode === 'data' && Number.isFinite(r.sentAt) && r.payload?.type)
    .map((r) => ({
      who: 'tap',
      t: r.sentAt,
      text:
        r.payload.type === 'handoff_request' && r.payload.target
          ? `[CALLER taps ${nameOf(r.payload.target)} in the app's team bar]`
          : `[CALLER uses the app: ${r.payload.type}]`,
    }));
  if (!taps.length) return run;
  return { ...run, events: [...(run.events ?? []), ...taps].sort((a, b) => a.t - b.t) };
}
