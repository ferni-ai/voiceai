/**
 * `/ferni logs` used to ssh into the GCE VM voiceai-agent-gce, which no longer
 * runs. It now reads the LiveKit Cloud agent's logs from Cloud Logging.
 */
import { describe, expect, it } from 'vitest';

import { buildAgentLogsCommand, clampLogLines, MAX_LOG_LINES } from '../agent-logs-command.js';

describe('buildAgentLogsCommand', () => {
  it('reads the prod LiveKit Cloud agent logs from Cloud Logging, not the GCE VM', () => {
    const cmd = buildAgentLogsCommand(20);
    expect(cmd).toContain(
      `logName="projects/johnb-2025/logs/cloud-agents" AND labels.agent_id="CA_GeFvEpsNXLSF"`
    );
    expect(cmd).toContain('--project=johnb-2025');
    expect(cmd).toContain('--limit=20');
    expect(cmd).not.toMatch(/ssh|voiceai-agent-gce|docker/);
  });

  it('clamps the line count', () => {
    expect(clampLogLines(5)).toBe(5);
    expect(clampLogLines(500)).toBe(MAX_LOG_LINES);
    expect(clampLogLines(-3)).toBe(20);
    expect(clampLogLines(Number.NaN)).toBe(20);
    expect(clampLogLines(7.9)).toBe(7);
    expect(buildAgentLogsCommand(500)).toContain(`--limit=${MAX_LOG_LINES}`);
  });
});
