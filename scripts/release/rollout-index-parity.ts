import { commitShaOf, resolveGitRef } from './git-merge-tree.ts';
import type { ReleaseTrainManifest } from './release-train-schema.ts';

export interface RolloutIndexEntry {
  readonly sourcePath: string;
  readonly line: number;
  readonly prLabel: string;
  readonly branch: string;
  readonly recordedSha: string;
}

export interface RolloutParityItem {
  readonly sourcePath: string;
  readonly line: number;
  readonly prLabel: string;
  readonly branch: string;
  readonly recordedSha: string;
  readonly liveHeadSha: string | null;
  readonly status: 'match' | 'mismatch' | 'missing-branch';
  readonly inManifest: boolean;
}

const BRANCH_IN_BACKTICKS = /`((?:cursor|feat|fix|chore|release)\/[A-Za-z0-9._/-]+)`/;
const BRANCH_IN_LINK = /\[((?:cursor|feat|fix|chore|release)\/[A-Za-z0-9._/-]+)\]\([^)]+\)/;
const SHA_IN_BACKTICKS = /^`([0-9a-f]{7,40})`$/i;

export function parseRolloutIndexMarkdown(
  content: string,
  sourcePath: string
): readonly RolloutIndexEntry[] {
  const entries: RolloutIndexEntry[] = [];
  const lines = content.split('\n');

  for (let idx = 0; idx < lines.length; idx += 1) {
    const trimmed = lines[idx].trim();
    if (!trimmed.startsWith('|') || !trimmed.endsWith('|')) continue;
    const cells = trimmed
      .slice(1, -1)
      .split('|')
      .map((cell) => cell.trim());
    if (cells.length < 3 || cells.every((c) => /^:?-+:?$/.test(c))) continue;

    let branch: string | null = null;
    let branchIdx = -1;
    for (let c = 0; c < cells.length; c += 1) {
      const match = cells[c].match(BRANCH_IN_BACKTICKS) ?? cells[c].match(BRANCH_IN_LINK);
      if (match) {
        branch = match[1];
        branchIdx = c;
        break;
      }
    }
    if (!branch) continue;

    let recordedSha: string | null = null;
    for (let c = branchIdx + 1; c < cells.length; c += 1) {
      const shaMatch = cells[c].match(SHA_IN_BACKTICKS);
      if (shaMatch) {
        recordedSha = shaMatch[1].toLowerCase();
        break;
      }
    }
    if (!recordedSha) continue;

    const prLabel = cells[0].replace(/\*\*/g, '').trim() || branch;
    entries.push({ sourcePath, line: idx + 1, prLabel, branch, recordedSha });
  }
  return entries;
}

export function verifyRolloutIndexParity(
  entries: readonly RolloutIndexEntry[],
  manifest: ReleaseTrainManifest,
  options: { readonly cwd: string; readonly remote: string }
): readonly RolloutParityItem[] {
  const knownBranches = new Set(manifest.prs.map((pr) => pr.branch));
  return entries.map((entry) => {
    const ref = resolveGitRef(entry.branch, options.remote, options.cwd);
    const liveHeadSha = ref ? commitShaOf(ref, options.cwd) : null;
    const inManifest = knownBranches.has(entry.branch);

    if (!liveHeadSha) {
      return {
        ...entry,
        liveHeadSha: null,
        status: 'missing-branch',
        inManifest,
      };
    }

    const matches = liveHeadSha.toLowerCase().startsWith(entry.recordedSha.toLowerCase());
    return {
      ...entry,
      liveHeadSha,
      status: matches ? 'match' : 'mismatch',
      inManifest,
    };
  });
}
