/**
 * `ferni logs agent` calls lk itself, not through runLkAgent, so it needs lkEnv too:
 * lk 3.0 refuses project keys without LIVEKIT_LEGACY_AUTH.
 */
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { handleAgentLogs } from '../cli-groups/logs-commands.js';

afterEach(() => vi.unstubAllEnvs());

it.each([
  ['streaming', ['--dev']],
  ['errors only', ['--dev', '--errors']],
])('agent logs, %s: lk gets LIVEKIT_LEGACY_AUTH', async (_name, args) => {
  const dir = mkdtempSync(join(tmpdir(), 'agent-logs-legacy-auth-'));
  const calls = join(dir, 'calls');
  writeFileSync(
    join(dir, 'lk'),
    `#!/bin/sh\necho "$1 $2 legacy=$LIVEKIT_LEGACY_AUTH" >> '${calls}'\n`
  );
  chmodSync(join(dir, 'lk'), 0o755);
  vi.stubEnv('PATH', `${dir}:${process.env.PATH}`);
  vi.stubEnv('LIVEKIT_LEGACY_AUTH', undefined);
  await handleAgentLogs(args);
  expect(readFileSync(calls, 'utf-8')).toContain('agent logs legacy=1');
});
