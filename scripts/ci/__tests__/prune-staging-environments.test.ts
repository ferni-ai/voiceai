import { describe, expect, it, vi } from 'vitest';

import {
  createGitHubApi,
  DEFAULT_OLDER_THAN_DAYS,
  isPrunableStagingEnvName,
  parseArgs,
  pruneStagingEnvironments,
  sanitizeBranchName,
  selectOrphanedEnvironments,
  stagingEnvName,
} from '../prune-staging-environments.mjs';

const NOW_MS = Date.parse('2026-12-10T12:00:00Z');
const daysAgo = (days: number): string => new Date(NOW_MS - days * 86_400_000).toISOString();

describe('prune-staging-environments helpers', () => {
  it('sanitizes branch names identically to staging.yml', () => {
    expect(sanitizeBranchName('feat/Add_New-Button!1234567890')).toBe('feat-addnew-button12');
    expect(stagingEnvName('fix/My-PR')).toBe('staging-fix-my-pr');
    expect(stagingEnvName('///')).toBe('staging----');
    expect(stagingEnvName('   ')).toBeNull();
  });

  it('strictly allows only non-empty staging-* names and protects reserved environments', () => {
    expect(isPrunableStagingEnvName('staging-feat-123')).toBe(true);
    expect(isPrunableStagingEnvName('staging-pr-42')).toBe(true);

    expect(isPrunableStagingEnvName('production')).toBe(false);
    expect(isPrunableStagingEnvName('staging')).toBe(false);
    expect(isPrunableStagingEnvName('staging-')).toBe(false);
    expect(isPrunableStagingEnvName('testflight')).toBe(false);
    expect(isPrunableStagingEnvName('voice-prod')).toBe(false);
    expect(isPrunableStagingEnvName('voice-dev')).toBe(false);
    expect(isPrunableStagingEnvName('prod-staging-x')).toBe(false);
  });

  it('defaults parseArgs to dry-run and requires explicit --apply', () => {
    expect(parseArgs([], {})).toMatchObject({
      apply: false,
      dryRun: true,
      olderThanDays: DEFAULT_OLDER_THAN_DAYS,
      limit: null,
    });
    expect(parseArgs(['--dry-run'], {})).toMatchObject({ apply: false, dryRun: true });
    expect(parseArgs(['--apply', '--older-than-days', '14', '--limit=25'], {})).toMatchObject({
      apply: true,
      dryRun: false,
      olderThanDays: 14,
      limit: 25,
    });
    expect(() => parseArgs(['--dry-run', '--apply'], {})).toThrow(/both --dry-run and --apply/);
    expect(() => parseArgs(['--older-than-days', '-1'], {})).toThrow(/Invalid --older-than-days/);
    expect(() => parseArgs(['--limit', '0'], {})).toThrow(/Invalid --limit/);
    expect(() => parseArgs(['--repo', 'not-a-repo'], {})).toThrow(/Invalid --repo/);
    expect(() => parseArgs(['--bogus'], {})).toThrow(/Unknown argument/);
  });

  it('selects deleted-branch and stale staging-* envs while protecting production, staging, and open PRs', () => {
    const result = selectOrphanedEnvironments({
      nowMs: NOW_MS,
      olderThanDays: 7,
      environments: [
        { name: 'production', updated_at: daysAgo(120) },
        { name: 'staging', updated_at: daysAgo(120) },
        { name: 'testflight', updated_at: daysAgo(120) },
        { name: 'staging-feat-open-pr', updated_at: daysAgo(45) },
        { name: 'staging-pr-99', updated_at: daysAgo(30) },
        { name: 'staging-chore-merged', updated_at: daysAgo(1) },
        { name: 'staging-stale-branch', updated_at: daysAgo(10) },
        { name: 'staging-fresh-branch', updated_at: daysAgo(2) },
      ],
      openPullRequests: [{ number: 99, head: { ref: 'feat/open-pr' } }],
      activeBranches: [
        { name: 'main' },
        { name: 'feat/open-pr' },
        { name: 'stale/branch' },
        { name: 'fresh/branch' },
      ],
    });

    expect(result.skippedNonStaging.map((e) => e.name)).toEqual([
      'production',
      'staging',
      'testflight',
    ]);
    expect(result.kept).toEqual([
      { name: 'staging-feat-open-pr', ageDays: 45, reason: 'active-open-pr' },
      { name: 'staging-pr-99', ageDays: 30, reason: 'active-open-pr' },
      { name: 'staging-fresh-branch', ageDays: 2, reason: 'recent-active-branch' },
    ]);
    expect(result.candidates).toEqual([
      { name: 'staging-chore-merged', ageDays: 1, reason: 'deleted-branch' },
      { name: 'staging-stale-branch', ageDays: 10, reason: 'older-than-cutoff' },
    ]);
  });
});

describe('pruneStagingEnvironments execution', () => {
  const sampleEnvs = [
    { name: 'production', updated_at: daysAgo(90) },
    { name: 'staging', updated_at: daysAgo(90) },
    { name: 'staging-active-pr', updated_at: daysAgo(20) },
    { name: 'staging-orphan-1', updated_at: daysAgo(15) },
    { name: 'staging-orphan-2', updated_at: daysAgo(2) },
  ];

  it('makes ZERO delete calls in default dry-run mode', async () => {
    const deleteEnvironment = vi.fn();
    const api = {
      listEnvironments: vi.fn().mockResolvedValue(sampleEnvs),
      listOpenPullRequests: vi.fn().mockResolvedValue([{ number: 7, head: { ref: 'active/pr' } }]),
      listBranches: vi.fn().mockResolvedValue([{ name: 'main' }, { name: 'active/pr' }]),
      deleteEnvironment,
    };

    const result = await pruneStagingEnvironments({ api, nowMs: NOW_MS });

    expect(result.dryRun).toBe(true);
    expect(result.toDelete.map((c) => c.name)).toEqual(['staging-orphan-1', 'staging-orphan-2']);
    expect(result.deleted).toEqual([]);
    expect(deleteEnvironment).not.toHaveBeenCalled();
  });

  it('deletes only orphaned staging-* environments under --apply and handles 404 idempotently', async () => {
    const deleteEnvironment = vi
      .fn()
      .mockResolvedValueOnce({ name: 'staging-orphan-1', status: 'deleted' })
      .mockResolvedValueOnce({ name: 'staging-orphan-2', status: 'already-deleted' });

    const api = {
      listEnvironments: vi.fn().mockResolvedValue(sampleEnvs),
      listOpenPullRequests: vi.fn().mockResolvedValue([{ number: 7, head: { ref: 'active/pr' } }]),
      listBranches: vi.fn().mockResolvedValue([{ name: 'main' }, { name: 'active/pr' }]),
      deleteEnvironment,
    };

    const result = await pruneStagingEnvironments({ apply: true, api, nowMs: NOW_MS });

    expect(result.dryRun).toBe(false);
    expect(deleteEnvironment).toHaveBeenCalledTimes(2);
    expect(deleteEnvironment).toHaveBeenCalledWith('staging-orphan-1');
    expect(deleteEnvironment).toHaveBeenCalledWith('staging-orphan-2');
    expect(deleteEnvironment).not.toHaveBeenCalledWith('production');
    expect(deleteEnvironment).not.toHaveBeenCalledWith('staging');
    expect(deleteEnvironment).not.toHaveBeenCalledWith('staging-active-pr');
    expect(result.deleted).toEqual(['staging-orphan-1']);
    expect(result.alreadyDeleted).toEqual(['staging-orphan-2']);
    expect(result.failed).toEqual([]);
  });

  it('respects --limit when applying', async () => {
    const deleteEnvironment = vi.fn().mockResolvedValue({ status: 'deleted' });
    const api = {
      listEnvironments: vi.fn().mockResolvedValue(sampleEnvs),
      listOpenPullRequests: vi.fn().mockResolvedValue([{ number: 7, head: { ref: 'active/pr' } }]),
      listBranches: vi.fn().mockResolvedValue([{ name: 'main' }, { name: 'active/pr' }]),
      deleteEnvironment,
    };

    const result = await pruneStagingEnvironments({ apply: true, limit: 1, api, nowMs: NOW_MS });

    expect(deleteEnvironment).toHaveBeenCalledTimes(1);
    expect(deleteEnvironment).toHaveBeenCalledWith('staging-orphan-1');
    expect(result.candidates).toHaveLength(2);
    expect(result.toDelete).toHaveLength(1);
  });

  it('refuses at the API client layer to delete protected environments and treats 404 as idempotent', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 404,
      text: async () => 'Not Found',
    });
    const api = createGitHubApi({ repo: 'ferni-ai/voiceai', token: 'test-token', fetchImpl });

    await expect(api.deleteEnvironment('production')).rejects.toThrow(/Refusing to delete/);
    await expect(api.deleteEnvironment('staging')).rejects.toThrow(/Refusing to delete/);
    expect(fetchImpl).not.toHaveBeenCalled();

    const res = await api.deleteEnvironment('staging-already-gone');
    expect(res).toEqual({ name: 'staging-already-gone', status: 'already-deleted' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
