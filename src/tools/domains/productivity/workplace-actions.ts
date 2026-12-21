/**
 * Workplace Voice Tool Write Actions (Slack message, Linear/Jira/GitHub issues)
 *
 * Called only behind `OUTBOUND_TOOLS` (spoken owner confirmation regardless of `UNIFIED_ACTION_GATE`).
 *
 * @module tools/domains/productivity/workplace-actions
 */

import {
  fetchWorkplaceJson,
  workplaceProviderLabel,
  type WorkplaceClientOptions,
  type WorkplaceIssueProvider,
} from './workplace-search.js';
import { resolveStoredWorkplaceToken } from './workplace-token-resolver.js';

export interface WorkplaceWriteResult {
  readonly ok: boolean;
  readonly connected: boolean;
  readonly id?: string;
  readonly url?: string;
  readonly message: string;
}

export async function postWorkplaceSlackMessage(
  userId: string,
  params: { channel: string; text: string; threadTs?: string },
  opts: WorkplaceClientOptions = {}
): Promise<WorkplaceWriteResult> {
  const resolveToken = opts.resolveToken ?? resolveStoredWorkplaceToken;
  const token = await resolveToken(userId, 'slack');
  if (!token?.accessToken) {
    return { ok: false, connected: false, message: 'Slack is not connected yet.' };
  }
  const data = await fetchWorkplaceJson(
    opts.fetchImpl ?? fetch,
    'https://slack.com/api/chat.postMessage',
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        channel: params.channel,
        text: params.text,
        ...(params.threadTs ? { thread_ts: params.threadTs } : {}),
      }),
    }
  );
  if (data.ok !== true) {
    return {
      ok: false,
      connected: true,
      message: `Slack error: ${String(data.error ?? 'unknown')}`,
    };
  }
  return {
    ok: true,
    connected: true,
    id: String(data.ts ?? ''),
    message: `Posted to Slack ${params.channel}.`,
  };
}

export async function createWorkplaceTicket(
  userId: string,
  params: { provider: WorkplaceIssueProvider; target: string; title: string; description?: string },
  opts: WorkplaceClientOptions = {}
): Promise<WorkplaceWriteResult> {
  const resolveToken = opts.resolveToken ?? resolveStoredWorkplaceToken;
  const token = await resolveToken(userId, params.provider);
  if (!token?.accessToken) {
    return {
      ok: false,
      connected: false,
      message: `${workplaceProviderLabel(params.provider)} not connected.`,
    };
  }
  const fetchImpl = opts.fetchImpl ?? fetch;
  const auth = { Authorization: `Bearer ${token.accessToken}`, 'Content-Type': 'application/json' };
  if (params.provider === 'linear') {
    const data = await fetchWorkplaceJson(fetchImpl, 'https://api.linear.app/graphql', {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({
        query:
          'mutation($input:IssueCreateInput!){issueCreate(input:$input){success issue{identifier url}}}',
        variables: {
          input: {
            teamId: params.target,
            title: params.title,
            description: params.description ?? '',
          },
        },
      }),
    });
    const issue = (data.data as { issueCreate?: { issue?: { identifier?: string; url?: string } } })
      ?.issueCreate?.issue;
    return {
      ok: Boolean(issue?.identifier),
      connected: true,
      id: issue?.identifier,
      url: issue?.url,
      message: issue?.identifier
        ? `Created Linear issue ${issue.identifier}: ${params.title}.`
        : 'Linear error.',
    };
  }
  if (params.provider === 'jira') {
    const base = (token.baseUrl ?? '').replace(/\/$/, '');
    if (!base) return { ok: false, connected: true, message: 'Jira site URL is missing.' };
    const jiraFields: Record<string, unknown> = {
      project: { key: params.target },
      summary: params.title,
      issuetype: { name: 'Task' },
    };
    if (params.description?.trim()) {
      jiraFields.description = {
        type: 'doc',
        version: 1,
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: params.description.trim() }],
          },
        ],
      };
    }
    const data = await fetchWorkplaceJson(fetchImpl, `${base}/rest/api/3/issue`, {
      method: 'POST',
      headers: { ...auth, Accept: 'application/json' },
      body: JSON.stringify({ fields: jiraFields }),
    });
    const key = String(data.key ?? '');
    return {
      ok: Boolean(key),
      connected: true,
      id: key || undefined,
      url: key ? `${base}/browse/${key}` : undefined,
      message: key ? `Created Jira ticket ${key}: ${params.title}.` : 'Jira error.',
    };
  }
  const [owner, repo] = params.target.split('/');
  if (!owner || !repo) {
    return { ok: false, connected: true, message: 'GitHub target must be "owner/repo".' };
  }
  const data = await fetchWorkplaceJson(
    fetchImpl,
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues`,
    {
      method: 'POST',
      headers: {
        ...auth,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      body: JSON.stringify({ title: params.title, body: params.description ?? '' }),
    }
  );
  const num = data.number ? `#${String(data.number)}` : undefined;
  return {
    ok: Boolean(num),
    connected: true,
    id: num,
    url: typeof data.html_url === 'string' ? data.html_url : undefined,
    message: num
      ? `Created GitHub issue ${num} in ${params.target}: ${params.title}.`
      : 'GitHub error.',
  };
}
