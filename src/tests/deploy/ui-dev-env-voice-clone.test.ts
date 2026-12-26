/**
 * The dev web server clones voices for real, behind a spoken consent, with its
 * samples in the dev bucket. Dev's env is set inline in its deploy workflow, so
 * dropping a flag, a second copy of a key that wins, the prod-default bucket
 * (johnb-2025-custom-agents) or a missing Cartesia key turns this red.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const WORKFLOW = join(__dirname, '..', '..', '..', '.github', 'workflows', 'deploy-ui-dev.yml');

/** The KEY=value pairs of one --set-* list in the dev UI deploy. */
function devUiList(flag: '--set-env-vars' | '--set-secrets'): string[] {
  const sets = [...readFileSync(WORKFLOW, 'utf8').matchAll(new RegExp(`${flag} "([^"]*)"`, 'g'))];
  if (sets.length !== 1) throw new Error(`expected one ${flag}, found ${sets.length}`);
  return sets[0][1].split(',');
}

function only(list: string[], key: string): string[] {
  return list.filter((kv) => kv.startsWith(`${key}=`));
}

describe('dev UI deploy: voice cloning', () => {
  it('turns on cloning and its consent gate, each set once', () => {
    const env = devUiList('--set-env-vars');
    expect(only(env, 'TWIN_VOICE_CONSENT')).toEqual(['TWIN_VOICE_CONSENT=on']);
    expect(only(env, 'VOICE_CLONE_CREATION')).toEqual(['VOICE_CLONE_CREATION=on']);
  });

  it('keeps dev samples in the dev bucket', () => {
    expect(only(devUiList('--set-env-vars'), 'GCS_CUSTOM_AGENT_BUCKET')).toEqual([
      'GCS_CUSTOM_AGENT_BUCKET=johnb-2025-custom-agents-dev',
    ]);
  });

  it('mounts the dev Cartesia key and builds the web recorder in', () => {
    expect(only(devUiList('--set-secrets'), 'CARTESIA_API_KEY')).toEqual([
      'CARTESIA_API_KEY=ferni-ui-dev-cartesia-api-key:latest',
    ]);
    expect(readFileSync(WORKFLOW, 'utf8')).toContain('--build-arg VITE_VOICE_CLONE_CREATION=true');
  });

  it('draws the twin and legacy screens, the only way into the recorder', () => {
    expect(readFileSync(WORKFLOW, 'utf8')).toContain('--build-arg VITE_CUSTOM_AGENTS_UI=true');
  });
});
