#!/usr/bin/env node
/**
 * Lists `staging-*` GitHub Environments and prunes orphaned ones whose PR is
 * closed / branch is deleted / age exceeds `--older-than-days`.
 *
 * Dry-run by default: requires an explicit `--apply` flag to send any DELETE
 * request. Never touches `production`, `staging`, any non-`staging-*`
 * environment, or any environment matching an active open PR.
 *
 * Usage:
 *   node scripts/ci/prune-staging-environments.mjs [--dry-run] [--older-than-days 7]
 *   GH_TOKEN=<admin-token> node scripts/ci/prune-staging-environments.mjs --apply --older-than-days 7
 */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const STAGING_PREFIX = 'staging-';
export const DEFAULT_OLDER_THAN_DAYS = 7;
export const DEFAULT_REPO = 'ferni-ai/voiceai';

export const PROTECTED_ENVIRONMENTS = new Set([
  'production',
  'staging',
  'prod',
  'development',
  'dev',
  'testflight',
  'voice-dev',
  'voice-prod',
]);

const MS_PER_DAY = 86_400_000;

/**
 * Mirrors `.github/workflows/staging.yml`'s branch-name sanitization:
 *   tr '/' '-' | tr '[:upper:]' '[:lower:]' | sed 's/[^a-z0-9-]//g' | cut -c1-20
 */
export function sanitizeBranchName(branch) {
  return String(branch ?? '')
    .replaceAll('/', '-')
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '')
    .slice(0, 20);
}

/** Computes the staging GitHub Environment name for a branch, or null if empty. */
export function stagingEnvName(branch) {
  const safe = sanitizeBranchName(branch);
  return safe ? `${STAGING_PREFIX}${safe}` : null;
}

/** Strict allow-check: only non-empty `staging-*` environments, never protected names. */
export function isPrunableStagingEnvName(name) {
  if (typeof name !== 'string') return false;
  if (!name.startsWith(STAGING_PREFIX)) return false;
  if (name.length <= STAGING_PREFIX.length) return false;
  if (PROTECTED_ENVIRONMENTS.has(name.toLowerCase())) return false;
  return true;
}

/**
 * Pure orphan classifier.
 *
 * Keeps:
 *  - All non-`staging-*` and protected environments (reported in `skippedNonStaging`)
 *  - Any `staging-*` environment matching an active open PR (by sanitized branch or PR number)
 *  - Any `staging-*` environment whose branch still exists and whose age is < `olderThanDays`
 *
 * Selects as orphaned candidates:
 *  - `staging-*` environments with no open PR and a deleted branch (`reason: 'deleted-branch'`)
 *  - `staging-*` environments with no open PR that are older than `olderThanDays` (`reason: 'older-than-cutoff'`)
 */
export function selectOrphanedEnvironments({
  environments = [],
  openPullRequests = [],
  activeBranches,
  olderThanDays = DEFAULT_OLDER_THAN_DAYS,
  nowMs = Date.now(),
} = {}) {
  const openPrEnvNames = new Set();
  for (const pr of openPullRequests) {
    const ref = pr?.head?.ref;
    const byBranch = ref ? stagingEnvName(ref) : null;
    if (byBranch) openPrEnvNames.add(byBranch);
    if (pr?.number !== undefined && pr?.number !== null) {
      openPrEnvNames.add(`${STAGING_PREFIX}pr-${pr.number}`);
    }
  }

  let activeBranchEnvNames = null;
  if (activeBranches !== undefined && activeBranches !== null) {
    activeBranchEnvNames = new Set();
    for (const branch of activeBranches) {
      const name = typeof branch === 'string' ? branch : branch?.name;
      const envName = name ? stagingEnvName(name) : null;
      if (envName) activeBranchEnvNames.add(envName);
    }
  }

  const candidates = [];
  const kept = [];
  const skippedNonStaging = [];

  for (const env of environments) {
    const name = env?.name;
    if (!isPrunableStagingEnvName(name)) {
      skippedNonStaging.push({ name: String(name ?? ''), reason: 'non-staging-or-protected' });
      continue;
    }

    const ts = env.updated_at ?? env.created_at ?? null;
    const parsedMs = ts ? Date.parse(ts) : Number.NaN;
    const ageDays = Number.isFinite(parsedMs) ? (nowMs - parsedMs) / MS_PER_DAY : null;

    if (openPrEnvNames.has(name)) {
      kept.push({ name, ageDays, reason: 'active-open-pr' });
      continue;
    }

    if (activeBranchEnvNames !== null && !activeBranchEnvNames.has(name)) {
      candidates.push({ name, ageDays, reason: 'deleted-branch' });
      continue;
    }

    if (ageDays !== null && ageDays >= olderThanDays) {
      candidates.push({ name, ageDays, reason: 'older-than-cutoff' });
      continue;
    }

    kept.push({
      name,
      ageDays,
      reason: activeBranchEnvNames !== null ? 'recent-active-branch' : 'within-retention-window',
    });
  }

  return { candidates, kept, skippedNonStaging };
}

/** Parses CLI arguments. Dry-run is ALWAYS the default unless `--apply` is passed. */
export function parseArgs(argv, env = process.env) {
  let sawDryRun = false;
  let sawApply = false;
  let repo = env.GITHUB_REPOSITORY || DEFAULT_REPO;
  let olderThanDays = DEFAULT_OLDER_THAN_DAYS;
  let limit = null;
  let json = false;
  let help = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      sawDryRun = true;
    } else if (arg === '--apply') {
      sawApply = true;
    } else if (arg === '--json') {
      json = true;
    } else if (arg === '--help' || arg === '-h') {
      help = true;
    } else if (arg === '--repo' || arg.startsWith('--repo=')) {
      const value = arg.includes('=') ? arg.slice('--repo='.length) : argv[++i];
      if (!value || !/^[^/\s]+\/[^/\s]+$/.test(value)) {
        throw new Error(`Invalid --repo value: ${value ?? '(missing)'} (expected owner/name)`);
      }
      repo = value;
    } else if (arg === '--older-than-days' || arg.startsWith('--older-than-days=')) {
      const raw = arg.includes('=') ? arg.slice('--older-than-days='.length) : argv[++i];
      const parsed = Number(raw);
      if (raw === undefined || raw === '' || !Number.isFinite(parsed) || parsed < 0) {
        throw new Error(`Invalid --older-than-days value: ${raw ?? '(missing)'}`);
      }
      olderThanDays = parsed;
    } else if (arg === '--limit' || arg.startsWith('--limit=')) {
      const raw = arg.includes('=') ? arg.slice('--limit='.length) : argv[++i];
      const parsed = Number(raw);
      if (raw === undefined || raw === '' || !Number.isInteger(parsed) || parsed <= 0) {
        throw new Error(`Invalid --limit value: ${raw ?? '(missing)'}`);
      }
      limit = parsed;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (sawDryRun && sawApply) {
    throw new Error('Cannot specify both --dry-run and --apply');
  }

  const apply = sawApply && !sawDryRun;
  return {
    apply,
    dryRun: !apply,
    repo,
    olderThanDays,
    limit,
    json,
    help,
  };
}

function nextLink(linkHeader) {
  if (!linkHeader) return null;
  for (const part of linkHeader.split(',')) {
    const match = part.match(/<([^>]+)>;\s*rel="next"/);
    if (match) return match[1];
  }
  return null;
}

/** GitHub REST API client with Link-header pagination and strict delete guard. */
export function createGitHubApi({
  repo = DEFAULT_REPO,
  token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN || '',
  fetchImpl = fetch,
  apiBaseUrl = 'https://api.github.com',
} = {}) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

  async function paginate(initialPath, extractItems = (data) => data) {
    const results = [];
    let url = `${apiBaseUrl}${initialPath}`;
    while (url) {
      const res = await fetchImpl(url, { method: 'GET', headers });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`GitHub API GET ${url} failed (${res.status}): ${body.slice(0, 200)}`);
      }
      const data = await res.json();
      const items = extractItems(data);
      if (Array.isArray(items)) results.push(...items);
      url = nextLink(res.headers?.get?.('link'));
    }
    return results;
  }

  return {
    listEnvironments: () =>
      paginate(`/repos/${repo}/environments?per_page=100`, (data) => data?.environments ?? []),
    listOpenPullRequests: () => paginate(`/repos/${repo}/pulls?state=open&per_page=100`),
    listBranches: () => paginate(`/repos/${repo}/branches?per_page=100`),
    deleteEnvironment: async (name) => {
      if (!isPrunableStagingEnvName(name)) {
        throw new Error(`Refusing to delete protected or non-staging environment: ${name}`);
      }
      const url = `${apiBaseUrl}/repos/${repo}/environments/${encodeURIComponent(name)}`;
      const res = await fetchImpl(url, { method: 'DELETE', headers });
      if (res.status === 204 || res.status === 200) return { name, status: 'deleted' };
      if (res.status === 404) return { name, status: 'already-deleted' };
      const body = await res.text().catch(() => '');
      throw new Error(`GitHub API DELETE ${url} failed (${res.status}): ${body.slice(0, 200)}`);
    },
  };
}

/**
 * Orchestrates listing, orphan classification, and optional deletion.
 * Dry-run by default: makes zero `deleteEnvironment` calls unless `apply: true`.
 */
export async function pruneStagingEnvironments({
  apply = false,
  olderThanDays = DEFAULT_OLDER_THAN_DAYS,
  limit = null,
  nowMs = Date.now(),
  api,
} = {}) {
  if (!api) throw new Error('An API client is required');

  const [environments, openPullRequests, activeBranches] = await Promise.all([
    api.listEnvironments(),
    api.listOpenPullRequests(),
    api.listBranches(),
  ]);

  const { candidates, kept, skippedNonStaging } = selectOrphanedEnvironments({
    environments,
    openPullRequests,
    activeBranches,
    olderThanDays,
    nowMs,
  });

  const toDelete = limit === null ? candidates : candidates.slice(0, limit);
  const deleted = [];
  const alreadyDeleted = [];
  const failed = [];

  if (apply) {
    for (const item of toDelete) {
      try {
        const result = await api.deleteEnvironment(item.name);
        if (result?.status === 'already-deleted') {
          alreadyDeleted.push(item.name);
        } else {
          deleted.push(item.name);
        }
      } catch (error) {
        failed.push({
          name: item.name,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  return {
    dryRun: !apply,
    totalEnvironments: environments.length,
    stagingCount: candidates.length + kept.length,
    candidates,
    toDelete,
    kept,
    skippedNonStaging,
    deleted,
    alreadyDeleted,
    failed,
  };
}

function printUsage() {
  console.log(`Usage: node scripts/ci/prune-staging-environments.mjs [options]

Options:
  --dry-run                Report orphaned staging-* environments without deleting (default)
  --apply                  Delete selected orphaned staging-* environments (requires GH_TOKEN/GITHUB_TOKEN)
  --repo <owner/name>      GitHub repository (default: $GITHUB_REPOSITORY or ${DEFAULT_REPO})
  --older-than-days <n>    Age threshold in days for environments on lingering branches (default: ${DEFAULT_OLDER_THAN_DAYS})
  --limit <n>              Maximum number of environments to delete in one run
  --json                   Output summary as JSON
  -h, --help               Show this help text
`);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printUsage();
    return;
  }

  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN || '';
  if (opts.apply && !token) {
    console.error(
      'Error: --apply requires GH_TOKEN or GITHUB_TOKEN with administration:write (or repo) scope.'
    );
    process.exit(1);
  }

  const api = createGitHubApi({ repo: opts.repo, token });
  const result = await pruneStagingEnvironments({
    apply: opts.apply,
    olderThanDays: opts.olderThanDays,
    limit: opts.limit,
    api,
  });

  if (opts.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    const mode = result.dryRun ? 'DRY-RUN (no DELETE requests issued)' : 'APPLY';
    console.log(`[prune-staging-environments] ${mode} on ${opts.repo}`);
    console.log(
      `Total environments: ${result.totalEnvironments} | staging-*: ${result.stagingCount} | protected/other skipped: ${result.skippedNonStaging.length}`
    );
    console.log(
      `Orphaned candidates: ${result.candidates.length} | selected: ${result.toDelete.length} | kept: ${result.kept.length}`
    );
    if (result.dryRun) {
      for (const item of result.toDelete) {
        const age = item.ageDays === null ? 'unknown age' : `${item.ageDays.toFixed(1)}d`;
        console.log(`  [would delete] ${item.name} (${item.reason}, ${age})`);
      }
      if (result.toDelete.length > 0) {
        console.log('Re-run with --apply and an admin GH_TOKEN to delete these environments.');
      }
    } else {
      console.log(
        `Deleted: ${result.deleted.length} | already gone (404): ${result.alreadyDeleted.length} | failed: ${result.failed.length}`
      );
      for (const f of result.failed) {
        console.error(`  [failed] ${f.name}: ${f.error}`);
      }
    }
  }

  if (result.failed.length > 0) {
    process.exit(1);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
