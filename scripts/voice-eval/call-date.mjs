// The day and hour a call took place, for the judge.
//
// Ferni is told the date and the judge wasn't: on 2026-12-25 it scored true mentions of
// Christmas as invented (14 worst moments in 152 calls). It also took Ferni's own Denver evening
// for a mistake (7), because the caller's zone is picked to make it 14:00 there (caller-clock.mjs).
//
// JUDGE_CALL_DATE=off leaves the note out, as in verdicts before 2026-12-26: compare a night
// across that date only with both judged the same way.
export const FERNI_ZONE = 'America/Denver'; // FERNI_HOME_TZ in src/agents/personas/ferni-state.ts

export const callDateOn = (env = process.env) => env.JUDGE_CALL_DATE !== 'off';

const at = (ms, timeZone) =>
  new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(ms);

const zoneKnown = (timeZone) => {
  try {
    return Boolean(timeZone && new Intl.DateTimeFormat('en-US', { timeZone }));
  } catch {
    return false; // EVAL_TZ=none
  }
};

/** The note for one call, or '' when the run has no start time (an older or a human call). */
export function callDateNote(run, persona, env = process.env) {
  if (!callDateOn(env) || !Number.isFinite(run?.wallT0)) return '';
  const { id, name } = persona;
  const zone = run.meta?.caller_tz;
  const clocks = [
    zoneKnown(zone) ? `${at(run.wallT0, zone)} for the caller` : null,
    id === 'ferni' ? `${at(run.wallT0, FERNI_ZONE)} where ${name} lives` : null,
  ].filter(Boolean);
  if (!clocks.length) clocks.push(`${at(run.wallT0, 'UTC')} UTC`);
  return `WHEN THE CALL TOOK PLACE: ${clocks.join('; ')}. ${name} knows this, so naming the right day, season or a holiday near it is not invented, and neither is ${name}'s own time of day. A wrong day, date or hour for the caller still counts against ${name}, and so does a claim about what the caller did or planned that they never said.\n\n`;
}
