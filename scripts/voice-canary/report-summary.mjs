// Markdown for the GitHub step summary: every failed check, not only the first one that
// BigQuery keeps as fail_reason. Run logs are public, so measured numbers are shown only
// for dev; a prod run lists its failed checks alone.

const STAGES = [
  ['connectMs', 'connectTimeoutMs', 'Connect'],
  ['agentDispatchMs', 'agentDispatchMs', 'Agent joined'],
  ['greetingFirstAudioMs', 'greetingFirstAudioMs', 'Greeting first audio'],
  ['turn1GlassToGlassMs', 'turn1GlassToGlassMs', 'Turn 1 reply'],
  ['bargeInStopMs', 'bargeInStopMs', 'Stops when interrupted'],
];

const CLARITY = [
  ['rmsDbfs', 'minOutputRmsDbfs', 'Loudness (dBFS, at least)'],
  ['voicedRatio', 'minVoicedRatio', 'Voiced share (at least)'],
  ['clippingRatio', 'maxClippingRatio', 'Clipping share (at most)'],
  ['maxDropoutStreakFrames', 'maxDropoutStreakFrames', 'Longest dropout, frames (at most)'],
];

const cell = (v) => (v === null || v === undefined ? 'n/a' : String(v));

/** @param {any} report the probe's report, as run-canary writes it */
export function formatReportSummary(report) {
  const lines = [`## Voice canary (${report.env})`, ''];
  lines.push(report.passed ? 'Passed.' : 'Failed.', '');
  const codes = report.infraErrorCode
    ? [report.infraErrorCode, ...report.failCodes]
    : report.failCodes;
  if (codes.length > 0) lines.push(`Failed checks: ${codes.map((c) => `\`${c}\``).join(', ')}`, '');
  if (report.env !== 'dev') return `${lines.join('\n')}\n`;

  const t = report.thresholds ?? {};
  lines.push('| Stage | ms | Limit |', '|---|---|---|');
  for (const [key, limit, label] of STAGES) {
    lines.push(`| ${label} | ${cell(report.stages?.[key])} | ${cell(t[limit])} |`);
  }
  lines.push('', '| Audio | Greeting | Turn 1 | Limit |', '|---|---|---|---|');
  for (const [key, limit, label] of CLARITY) {
    const g = report.clarity?.greeting?.[key];
    const r = report.clarity?.turn1?.[key];
    lines.push(`| ${label} | ${cell(g)} | ${cell(r)} | ${cell(t[limit])} |`);
  }
  return `${lines.join('\n')}\n`;
}
