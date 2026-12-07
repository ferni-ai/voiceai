/**
 * A realtime voice pipeline runs without the crisis reply gate (the SDK never calls llmNode on
 * a realtime model), so startup refuses it unless REALTIME_WITHOUT_CRISIS_GATE=on (#4706).
 * Driven through getModelProvider, which voice-agent-entry/index.ts and agent-setup.ts call at
 * module load: a throw there stops the agent from starting.
 */
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { effectiveSettingsLines } from '../effective-settings.js';
import { PIPELINE_CLASS } from '../model-provider-config.js';
import { realtimeCrisisGateOrFail } from '../realtime-crisis-gate.js';

const ROOT = join(__dirname, '../../..');
const PROVIDERS = 'src/agents/model-provider';
const FACTORY = `${PROVIDERS}/factory.ts`;
const SKIP_DIR = /^(?:node_modules|__tests__)$|fixtures|heldout|held-out|blind|sealed|corpus/;
/** A provider that builds a RealtimeModel: the SDK skips llmNode on it. */
const BUILDS_REALTIME_MODEL = /\bnew (?:[\w.]+\.)?RealtimeModel\(/;

/** A fresh factory module, and the warn of the logger it made (the global safe-logger mock). */
async function loadFactory() {
  vi.resetModules();
  const factory = await import('../../agents/model-provider/factory.js');
  const { createLogger } = await import('../../utils/safe-logger.js');
  const made = vi.mocked(createLogger).mock;
  const at = made.calls.findIndex(([bindings]) => bindings.module === 'ModelProviderFactory');
  const log = made.results[at]?.value;
  if (!log) throw new Error('the factory made no logger');
  return { ...factory, warn: vi.mocked(log.warn) };
}

function setEnv(pipeline: string, optOut: string): void {
  vi.stubEnv('VOICE_PIPELINE', pipeline);
  vi.stubEnv('REALTIME_WITHOUT_CRISIS_GATE', optOut);
}

async function expectRefused(pipeline: string, optOut: string): Promise<void> {
  setEnv(pipeline, optOut);
  const { getModelProvider, warn } = await loadFactory();
  expect(() => getModelProvider()).toThrow(
    new RegExp(`VOICE_PIPELINE=${pipeline} runs without the crisis reply gate`)
  );
  expect(() => getModelProvider()).toThrow(/REALTIME_WITHOUT_CRISIS_GATE=on/);
  expect(() => getModelProvider()).toThrow(/llmNode/);
  expect(warn).not.toHaveBeenCalled();
}

async function expectStartsAndWarnsOnce(pipeline: string): Promise<void> {
  setEnv(pipeline, 'on');
  const { getModelProvider, warn } = await loadFactory();
  const provider = getModelProvider();
  expect(provider.id).toBe(pipeline);
  expect(getModelProvider()).toBe(provider);
  expect(warn).toHaveBeenCalledTimes(1);
  expect(warn).toHaveBeenCalledWith(
    { pipeline },
    expect.stringContaining('runs without the crisis reply gate')
  );
}

async function expectUnchanged(pipeline: string, id: string, optOut: string): Promise<void> {
  setEnv(pipeline, optOut);
  const { getModelProvider, warn } = await loadFactory();
  expect(getModelProvider().id, `${pipeline || 'unset'} ${optOut || 'unset'}`).toBe(id);
  expect(warn).not.toHaveBeenCalled();
}

/** Every non-test .ts file under `dir`, repo-relative. */
function sourceFiles(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return SKIP_DIR.test(entry.name) ? [] : sourceFiles(rel);
    return /\.ts$/.test(entry.name) && !/\.test\.ts$/.test(entry.name) ? [rel] : [];
  });
}

interface Provider {
  readonly id: string;
  readonly className: string;
  readonly realtime: boolean;
}

/** Each provider file's id, class name and whether it builds a RealtimeModel, read from source. */
function providers(): Provider[] {
  return sourceFiles(PROVIDERS).flatMap((file) => {
    const text = readFileSync(join(ROOT, file), 'utf8');
    const id = /readonly id: ModelProviderId = '([a-z-]+)'/.exec(text)?.[1];
    const className = /^export class (\w+)/m.exec(text)?.[1];
    return id && className ? [{ id, className, realtime: BUILDS_REALTIME_MODEL.test(text) }] : [];
  });
}

/** The quoted members of `export type <name> = 'a' | 'b';` in a source file. */
function unionMembers(file: string, name: string): string[] {
  const text = readFileSync(join(ROOT, file), 'utf8');
  const body = new RegExp(`export type ${name} =([^;]+);`).exec(text)?.[1] ?? '';
  return [...body.matchAll(/'([a-z-]+)'/g)].map((m) => m[1]).sort();
}

/** The new-expression of any provider PIPELINE_CLASS calls realtime. */
function realtimeProviderNew(): RegExp {
  const names = providers()
    .filter((p) => PIPELINE_CLASS[p.id as keyof typeof PIPELINE_CLASS] === 'realtime')
    .map((p) => p.className);
  expect(names.length).toBeGreaterThan(0);
  return new RegExp(`\\bnew (?:${names.join('|')})\\(`);
}

afterEach(() => vi.unstubAllEnvs());

describe('realtime pipelines refuse to start without the crisis reply gate', () => {
  it('openai-realtime without REALTIME_WITHOUT_CRISIS_GATE: startup throws, naming the missing gate and the opt-out', async () => {
    await expectRefused('openai-realtime', '');
    await expectRefused('openai-realtime', 'off');
  });

  it('gemini-native-audio without REALTIME_WITHOUT_CRISIS_GATE: startup throws, naming the missing gate and the opt-out', async () => {
    await expectRefused('gemini-native-audio', '');
    await expectRefused('gemini-native-audio', 'off');
  });

  it('gemini-live without REALTIME_WITHOUT_CRISIS_GATE: startup throws, naming the missing gate and the opt-out', async () => {
    vi.stubEnv('LLM_REALTIME_MODEL', 'test-live-model'); // gemini-live's own startup check
    await expectRefused('gemini-live', '');
    await expectRefused('gemini-live', 'off');
  });

  it('openai-realtime with REALTIME_WITHOUT_CRISIS_GATE=on: starts and warns once', async () => {
    await expectStartsAndWarnsOnce('openai-realtime');
  });

  it('gemini-native-audio with REALTIME_WITHOUT_CRISIS_GATE=on: starts and warns once', async () => {
    await expectStartsAndWarnsOnce('gemini-native-audio');
  });

  it('gemini-live with REALTIME_WITHOUT_CRISIS_GATE=on: starts and warns once', async () => {
    vi.stubEnv('LLM_REALTIME_MODEL', 'test-live-model'); // gemini-live's own startup check
    await expectStartsAndWarnsOnce('gemini-live');
  });

  it('the default and the cascade start as before, with no warning, the opt-out on or off', async () => {
    await expectUnchanged('', 'cartesia-cascade', '');
    await expectUnchanged('', 'cartesia-cascade', 'on');
    await expectUnchanged('cartesia-cascade', 'cartesia-cascade', '');
    await expectUnchanged('cartesia-cascade', 'cartesia-cascade', 'on');
  });

  it('createProvider refuses a realtime provider the same way', async () => {
    setEnv('', '');
    const { createProvider } = await loadFactory();
    expect(() => createProvider('openai-realtime')).toThrow(/REALTIME_WITHOUT_CRISIS_GATE=on/);
    expect(() => createProvider('gemini-native-audio')).toThrow(/REALTIME_WITHOUT_CRISIS_GATE=on/);
    expect(() => createProvider('gemini-live')).toThrow(/REALTIME_WITHOUT_CRISIS_GATE=on/);
    expect(createProvider('cartesia-cascade').id).toBe('cartesia-cascade');
  });

  it('every voice pipeline is classed: runs llmNode, or refused without REALTIME_WITHOUT_CRISIS_GATE', () => {
    const classed = Object.keys(PIPELINE_CLASS).sort();
    expect(unionMembers(`${PROVIDERS}/types.ts`, 'ModelProviderId')).toEqual(classed);
    expect(unionMembers('src/config/model-provider-config.ts', 'ModelProviderIdSync')).toEqual(
      classed
    );

    const found = providers();
    expect(found.map((p) => p.id).sort()).toEqual(classed);
    for (const { id, realtime } of found) {
      const pipeline = id as keyof typeof PIPELINE_CLASS;
      expect(PIPELINE_CLASS[pipeline], `${id} builds a RealtimeModel: ${realtime}`).toBe(
        realtime ? 'realtime' : 'cascade'
      );
      const warn = vi.fn();
      const start = (optOut: string) =>
        realtimeCrisisGateOrFail(warn, {
          VOICE_PIPELINE: id,
          REALTIME_WITHOUT_CRISIS_GATE: optOut,
        });
      if (realtime) {
        expect(() => start('off'), id).toThrow(/REALTIME_WITHOUT_CRISIS_GATE=on/);
        start('on');
        expect(warn, id).toHaveBeenCalledTimes(1);
      } else {
        start('off');
        start('on');
        expect(warn, id).not.toHaveBeenCalled();
      }
    }
  });

  it('the boot line names the pipeline class, and the realtime override when it is on', () => {
    const boot = (env: Record<string, string>) =>
      effectiveSettingsLines(env).map((line) =>
        JSON.parse(line.slice('EFFECTIVE_SETTINGS '.length))
      );
    const cascade = boot({});
    const realtime = boot({
      VOICE_PIPELINE: 'openai-realtime',
      REALTIME_WITHOUT_CRISIS_GATE: 'on',
    });
    expect(cascade.map((part) => part.pipeline)).toEqual(cascade.map(() => 'cascade'));
    expect(realtime.map((part) => part.pipeline)).toEqual(realtime.map(() => 'realtime'));
    const flag = (parts: typeof cascade, name: string): unknown =>
      parts.find((part) => name in part.flags)?.flags[name];
    expect(flag(cascade, 'REALTIME_WITHOUT_CRISIS_GATE')).toBe('off');
    expect(flag(realtime, 'REALTIME_WITHOUT_CRISIS_GATE')).toBe('on');
    // Both values print as <set>, so only the class tells the hashes apart.
    const unknown = boot({ VOICE_PIPELINE: 'not-a-pipeline' });
    const realtimeOnly = boot({ VOICE_PIPELINE: 'openai-realtime' });
    expect(unknown[0].pipeline).toBe('cascade');
    expect(flag(unknown, 'VOICE_PIPELINE')).toBe('<set>');
    expect(flag(realtimeOnly, 'VOICE_PIPELINE')).toBe('<set>');
    expect(realtimeOnly[0].hash).not.toBe(unknown[0].hash);
  });

  it('only the factory builds a realtime provider, and checks the crisis gate before it does', () => {
    const REALTIME_CLASS = realtimeProviderNew();
    const builders = sourceFiles('src').filter((file) =>
      REALTIME_CLASS.test(readFileSync(join(ROOT, file), 'utf8'))
    );
    expect(builders).toEqual([FACTORY]);

    const factory = readFileSync(join(ROOT, FACTORY), 'utf8');
    expect(factory).toMatch(
      /function refuseWithoutCrisisGate\([^)]*\)[^{]*\{\s*realtimeCrisisGateOrFail\(/
    );
    const building = factory.split(/^export function /m).filter((fn) => REALTIME_CLASS.test(fn));
    expect(building.map((fn) => fn.slice(0, fn.indexOf('('))).sort()).toEqual([
      'createProvider',
      'getModelProvider',
    ]);
    for (const fn of building) {
      const check = fn.indexOf('refuseWithoutCrisisGate(');
      expect(check, fn.slice(0, 40)).toBeGreaterThan(-1);
      expect(check, fn.slice(0, 40)).toBeLessThan(fn.search(REALTIME_CLASS));
    }
  });
});
