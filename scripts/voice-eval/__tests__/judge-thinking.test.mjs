// JUDGE_THINKING: the weekly sweep judges with Flash at low thinking (run-nightly.sh do_judge).
// Offline: a stub gcloud prints a token and a stub fetch records the request body.
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { askGemini, judgeThinking } from '../judge.mjs';

describe('judgeThinking', () => {
  it('reads JUDGE_THINKING as a Vertex thinking level, and leaves the default when unset', () => {
    expect(judgeThinking({ JUDGE_THINKING: 'low' })).toBe('LOW');
    expect(judgeThinking({ JUDGE_THINKING: ' High ' })).toBe('HIGH');
    expect(judgeThinking({ JUDGE_THINKING: '' })).toBeUndefined();
    expect(judgeThinking({})).toBeUndefined();
  });
});

describe('askGemini', () => {
  const path = process.env.PATH;
  afterEach(() => {
    process.env.PATH = path;
    vi.unstubAllGlobals();
  });

  const bodyFor = async (ctx) => {
    const bin = mkdtempSync(join(tmpdir(), 'judge-gcloud-'));
    writeFileSync(join(bin, 'gcloud'), '#!/bin/sh\necho test-token\n');
    chmodSync(join(bin, 'gcloud'), 0o755);
    process.env.PATH = `${bin}:${path}`;
    const fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({ candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }] }),
    }));
    vi.stubGlobal('fetch', fetch);
    expect(
      await askGemini('judge this', { model: 'gemini-3.5-flash', project: 'p', ...ctx })
    ).toEqual({
      ok: true,
    });
    return JSON.parse(fetch.mock.calls[0][1].body);
  };

  it('sends the thinking level when one is set', async () => {
    const body = await bodyFor({ thinking: 'LOW' });
    expect(body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'LOW' });
    expect(body.generationConfig.maxOutputTokens).toBe(8192);
  });

  it('sends no thinking config when none is set, as before', async () => {
    const body = await bodyFor({});
    expect(body.generationConfig).not.toHaveProperty('thinkingConfig');
  });
});
