/**
 * Approval-gated write actions for Workplace & Knowledge Connectors
 * (Slack, GitHub, Linear). Every call requires an explicit `approvalId`.
 *
 * @module services/workplace/actions
 */

import { callWorkplaceJson, cleanWorkplaceText, type WorkplaceFetchLike } from './connectors.js';

interface WorkplaceWriteResult {
  readonly ok: boolean;
  readonly provider: 'slack' | 'github' | 'linear';
  readonly externalId?: string;
  readonly url?: string;
  readonly error?: string;
}

export interface WorkplaceApprovalScope {
  readonly provider: 'slack' | 'github' | 'linear';
  readonly target: string;
  readonly title?: string;
  readonly body: string;
}

/** owner/repo as GitHub allows them; "." and ".." are never a repo. */
const GITHUB_OWNER_RE = /^[A-Za-z0-9-]{1,39}$/;
const GITHUB_REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;

/** The issues path for an "owner/repo" target, each part encoded; null for any other shape. */
function githubIssuesPath(target: string): string | null {
  const parts = target.split('/');
  if (parts.length !== 2) return null;
  const [owner = '', repo = ''] = parts;
  if (!GITHUB_OWNER_RE.test(owner) || !GITHUB_REPO_RE.test(repo)) return null;
  if (repo === '.' || repo === '..') return null;
  return `repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues`;
}

export type WorkplaceApprovalVerifier = (
  approvalId: string,
  scope: WorkplaceApprovalScope
) => Promise<boolean>;

export async function createWorkplaceAction(params: {
  readonly provider: 'slack' | 'github' | 'linear';
  readonly accessToken: string | null;
  readonly approvalId: string;
  readonly verifyApproval?: WorkplaceApprovalVerifier;
  readonly target: string;
  readonly title?: string;
  readonly body: string;
  readonly fetchImpl?: WorkplaceFetchLike;
}): Promise<WorkplaceWriteResult> {
  const id = params.approvalId.trim();
  // Checked before the approval is used, so a target that can't run doesn't spend it.
  const githubPath = params.provider === 'github' ? githubIssuesPath(params.target) : null;
  if (params.provider === 'github' && !githubPath) {
    return { ok: false, provider: 'github', error: 'invalid_target' };
  }
  if (!id || !params.verifyApproval) {
    return { ok: false, provider: params.provider, error: 'approval_required' };
  }
  const approved = await params.verifyApproval(id, {
    provider: params.provider,
    target: params.target,
    ...(params.title ? { title: params.title } : {}),
    body: params.body,
  });
  if (!approved) {
    return { ok: false, provider: params.provider, error: 'approval_required' };
  }
  if (!params.accessToken) return { ok: false, provider: params.provider, error: 'not_connected' };
  const fetchImpl = params.fetchImpl ?? fetch;
  const headers = {
    Authorization: `Bearer ${params.accessToken}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };

  if (params.provider === 'slack') {
    const res = await callWorkplaceJson(
      'https://slack.com/api/chat.postMessage',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ channel: params.target, text: params.body }),
      },
      fetchImpl
    );
    if (!res.ok) return { ok: false, provider: 'slack', error: res.error };
    return {
      ok: Boolean(res.data.ok ?? true),
      provider: 'slack',
      externalId: cleanWorkplaceText(res.data.ts, 64),
    };
  }

  if (params.provider === 'github' && githubPath) {
    const res = await callWorkplaceJson(
      `https://api.github.com/${githubPath}`,
      {
        method: 'POST',
        headers: { ...headers, 'X-GitHub-Api-Version': '2022-11-28' },
        body: JSON.stringify({
          title: params.title ?? params.body.slice(0, 80),
          body: params.body,
        }),
      },
      fetchImpl
    );
    if (!res.ok) return { ok: false, provider: 'github', error: res.error };
    return {
      ok: true,
      provider: 'github',
      externalId: String(res.data.number ?? res.data.id ?? ''),
      url: cleanWorkplaceText(res.data.html_url, 240) || undefined,
    };
  }

  const res = await callWorkplaceJson(
    'https://api.linear.app/graphql',
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        query:
          'mutation($teamId: String!, $title: String!, $desc: String) { issueCreate(input: { teamId: $teamId, title: $title, description: $desc }) { success issue { id url } } }',
        variables: {
          teamId: params.target,
          title: params.title ?? params.body.slice(0, 80),
          desc: params.body,
        },
      }),
    },
    fetchImpl
  );
  if (!res.ok) return { ok: false, provider: 'linear', error: res.error };
  const created = (
    res.data.data as { issueCreate?: { success?: boolean; issue?: { id?: string; url?: string } } }
  )?.issueCreate;
  return {
    ok: Boolean(created?.success),
    provider: 'linear',
    externalId: created?.issue?.id,
    url: created?.issue?.url,
  };
}
