/**
 * Judged Better-Than-Human Scorecard dimensions, including blind-audio listener axes
 * (`audio-judge.mjs`: `voiceHuman`, `voiceTiming`, `voiceProsody`, `voiceReactions`) and
 * honest pushback (`judge.mjs`: `candor`), plus a Markdown scoreboard renderer.
 */

const JUDGE_ANCHOR = {
  value: 3,
  source: 'judge.mjs anchor: 3 = a good human friend (a wording, not a measured friend)',
};

const AUDIO_ANCHOR = {
  value: 3,
  source: 'audio-judge.mjs anchor: 3 = a good human friend on the phone (blind stereo listener)',
};

const BTH_TARGET = { value: 4, why: 'judge anchor 4 = better than most friends' };
const AUDIO_TARGET = { value: 4, why: 'blind audio anchor 4 = better than most friends' };

const FELT_KEYS = ['feltUnderstood', 'feltValidated', 'feltCaredFor'];
const AUDIO_AND_CANDOR_KEYS = [
  'candor',
  'voiceHuman',
  'voiceTiming',
  'voiceProsody',
  'voiceReactions',
];

/** All judge.mjs + audio-judge.mjs score keys tracked in scorecard.json. */
export const BTH_JUDGED_KEYS = [...FELT_KEYS, 'callbackTact', ...AUDIO_AND_CANDOR_KEYS];

/** Dimension metadata merged into scorecard.mjs DIMENSIONS. */
export const BTH_JUDGED_DIMENSIONS = {
  ...Object.fromEntries(
    FELT_KEYS.map((k) => [
      k,
      {
        label: `Judge: ${k}`,
        unit: 'score 1-5',
        better: 'higher',
        human: JUDGE_ANCHOR,
        target: BTH_TARGET,
      },
    ])
  ),
  callbackTact: {
    label: 'Judge: callbacks to an earlier call feel natural, not watched',
    unit: 'score 1-5',
    better: 'higher',
    human: JUDGE_ANCHOR,
    target: BTH_TARGET,
  },
  candor: {
    label: 'Judge: honest pushback and candor instead of sycophantic agreement',
    unit: 'score 1-5',
    better: 'higher',
    human: JUDGE_ANCHOR,
    target: BTH_TARGET,
  },
  voiceHuman: {
    label: 'Blind audio: right-channel voice sounds like a real person on the phone',
    unit: 'score 1-5',
    better: 'higher',
    human: AUDIO_ANCHOR,
    target: AUDIO_TARGET,
  },
  voiceTiming: {
    label: 'Blind audio: turn timing, barge-in yield, and pause rhythm sound human',
    unit: 'score 1-5',
    better: 'higher',
    human: AUDIO_ANCHOR,
    target: AUDIO_TARGET,
  },
  voiceProsody: {
    label: 'Blind audio: tone, pace, and emphasis fit the emotional moment',
    unit: 'score 1-5',
    better: 'higher',
    human: AUDIO_ANCHOR,
    target: AUDIO_TARGET,
  },
  voiceReactions: {
    label: 'Blind audio: laughs, mm-hms, and vocal reactions sound spontaneous',
    unit: 'score 1-5',
    better: 'higher',
    human: AUDIO_ANCHOR,
    target: AUDIO_TARGET,
  },
};

function formatCell(side) {
  if (!side || typeof side.value !== 'number') return '-';
  return `${side.value.toFixed(2)} (n=${side.n})`;
}

function verdictOf(dim) {
  const active =
    typeof dim?.current?.prodReal?.value === 'number'
      ? dim.current.prodReal.value
      : typeof dim?.current?.devEval?.value === 'number'
        ? dim.current.devEval.value
        : null;
  if (active === null) return 'NO DATA';
  const target = dim.target?.value ?? 4;
  return active >= target ? 'MET' : 'BELOW TARGET';
}

/** Render a concise Markdown scoreboard table for the blind-audio and candor BTH dimensions. */
export function formatAudioAndCandorSection(card) {
  const rows = AUDIO_AND_CANDOR_KEYS.map((key) => {
    const dim = card?.dimensions?.[key];
    if (!dim) return null;
    const human = dim.human?.value ?? '-';
    const target = dim.target?.value ?? '-';
    return `| \`${key}\` | ${formatCell(dim.current?.prodReal)} | ${formatCell(dim.current?.devEval)} | ${human} | >= ${target} | ${verdictOf(dim)} |`;
  }).filter(Boolean);

  return [
    `## Blind Audio & Candor Scoreboard (${card?.windowDays ?? 14}-day window)`,
    '',
    '| Dimension | Prod Real | Dev Eval | Human Anchor | BTH Target | Status |',
    '|---|---:|---:|---:|---:|---|',
    ...rows,
  ].join('\n');
}
