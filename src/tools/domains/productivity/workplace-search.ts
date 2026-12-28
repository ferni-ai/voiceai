/**
 * Workplace Voice Tool Search Client (Slack, Notion, Google Drive, Linear, Jira, GitHub)
 *
 * Pure L3 search client with mandatory external-taint tagging so retrieved
 * workplace text can never directly trigger mutating tools.
 *
 * @module tools/domains/productivity/workplace-search
 */

import {
  resolveStoredWorkplaceToken,
  type WorkplaceIssueProvider,
  type WorkplaceProvider,
  type WorkplaceToken,
} from './workplace-token-resolver.js';

export type { WorkplaceIssueProvider, WorkplaceProvider };

type WorkplaceTokenResolver = (
  userId: string,
  provider: WorkplaceProvider
) => Promise<WorkplaceToken | null>;

interface WorkplaceSearchItem {
  readonly provider: WorkplaceProvider;
  readonly id: string;
  readonly title: string;
  readonly snippet: string;
  readonly url?: string;
  readonly tainted: true;
  readonly trustLevel: 'untrusted_external';
  readonly allowDirectMutatingTools: false;
}

export interface WorkplaceSearchResult {
  readonly connected: boolean;
  readonly items: readonly WorkplaceSearchItem[];
  readonly error?: string;
}

export interface WorkplaceClientOptions {
  readonly resolveToken?: WorkplaceTokenResolver;
  readonly fetchImpl?: typeof fetch;
}

const REQUEST_TIMEOUT_MS = 8_000;
const MAX_SNIPPET = 240;

const PROVIDER_LABELS: Record<WorkplaceProvider, string> = {
  slack: 'Slack',
  notion: 'Notion',
  google_drive: 'Google Drive',
  linear: 'Linear',
  jira: 'Jira',
  github: 'GitHub',
};

export function workplaceProviderLabel(provider: WorkplaceProvider): string {
  return PROVIDER_LABELS[provider];
}

export async function fetchWorkplaceJson(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit
): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetchImpl(url, { ...init, signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as Record<string, unknown>;
  } finally {
    clearTimeout(timer);
  }
}

function tagUntrusted(
  provider: WorkplaceProvider,
  raw: { id: string; title: string; snippet: string; url?: string }
): WorkplaceSearchItem {
  return {
    provider,
    id: raw.id,
    title: raw.title.trim().slice(0, 140),
    snippet: raw.snippet.replace(/\s+/g, ' ').trim().slice(0, MAX_SNIPPET),
    ...(raw.url ? { url: raw.url } : {}),
    tainted: true,
    trustLevel: 'untrusted_external',
    allowDirectMutatingTools: false,
  };
}

async function searchProviderRaw(
  provider: WorkplaceProvider,
  token: WorkplaceToken,
  query: string,
  limit: number,
  fetchImpl: typeof fetch
): Promise<WorkplaceSearchItem[]> {
  const auth = { Authorization: `Bearer ${token.accessToken}` };
  if (provider === 'slack') {
    const data = await fetchWorkplaceJson(
      fetchImpl,
      `https://slack.com/api/search.messages?query=${encodeURIComponent(query)}&count=${limit}`,
      { headers: auth }
    );
    const matches = (
      (data.messages as { matches?: Array<Record<string, unknown>> })?.matches ?? []
    ).slice(0, limit);
    return matches.map((m) =>
      tagUntrusted('slack', {
        id: String(m.ts ?? ''),
        title: `#${String((m.channel as { name?: string })?.name ?? 'channel')}`,
        snippet: String(m.text ?? ''),
        url: typeof m.permalink === 'string' ? m.permalink : undefined,
      })
    );
  }
  if (provider === 'notion') {
    const data = await fetchWorkplaceJson(fetchImpl, 'https://api.notion.com/v1/search', {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json', 'Notion-Version': '2022-06-28' },
      body: JSON.stringify({ query, page_size: limit }),
    });
    return ((data.results as Array<Record<string, unknown>>) ?? []).slice(0, limit).map((r) =>
      tagUntrusted('notion', {
        id: String(r.id ?? ''),
        title: String(r.object ?? 'page'),
        snippet: String(r.url ?? r.id ?? ''),
        url: typeof r.url === 'string' ? r.url : undefined,
      })
    );
  }
  if (provider === 'google_drive') {
    const q = encodeURIComponent(
      `name contains '${query.replace(/'/g, "\\'")}' and trashed = false`
    );
    const data = await fetchWorkplaceJson(
      fetchImpl,
      `https://www.googleapis.com/drive/v3/files?q=${q}&pageSize=${limit}&fields=files(id,name,mimeType,webViewLink)`,
      { headers: auth }
    );
    return ((data.files as Array<Record<string, unknown>>) ?? []).slice(0, limit).map((f) =>
      tagUntrusted('google_drive', {
        id: String(f.id ?? ''),
        title: String(f.name ?? 'Untitled'),
        snippet: String(f.mimeType ?? 'file'),
        url: typeof f.webViewLink === 'string' ? f.webViewLink : undefined,
      })
    );
  }
  if (provider === 'linear') {
    const data = await fetchWorkplaceJson(fetchImpl, 'https://api.linear.app/graphql', {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query:
          'query($q:String!,$n:Int!){issueSearch(query:$q,first:$n){nodes{id identifier title description url}}}',
        variables: { q: query, n: limit },
      }),
    });
    const nodes =
      (data.data as { issueSearch?: { nodes?: Array<Record<string, unknown>> } })?.issueSearch
        ?.nodes ?? [];
    return nodes.slice(0, limit).map((n) =>
      tagUntrusted('linear', {
        id: String(n.identifier ?? n.id ?? ''),
        title: String(n.title ?? ''),
        snippet: String(n.description ?? n.title ?? ''),
        url: typeof n.url === 'string' ? n.url : undefined,
      })
    );
  }
  if (provider === 'jira') {
    const base = (token.baseUrl ?? '').replace(/\/$/, '');
    if (!base) throw new Error('Missing Jira baseUrl');
    const jql = encodeURIComponent(`text ~ "${query.replace(/"/g, '\\"')}"`);
    const data = await fetchWorkplaceJson(
      fetchImpl,
      `${base}/rest/api/3/search/jql?jql=${jql}&maxResults=${limit}`,
      { headers: { ...auth, Accept: 'application/json' } }
    );
    return ((data.issues as Array<Record<string, unknown>>) ?? []).slice(0, limit).map((i) => {
      const fields = (i.fields as Record<string, unknown>) ?? {};
      const key = String(i.key ?? i.id ?? '');
      return tagUntrusted('jira', {
        id: key,
        title: `${key}: ${String(fields.summary ?? '')}`.trim(),
        snippet: String((fields.status as { name?: string })?.name ?? 'Jira issue'),
        url: `${base}/browse/${key}`,
      });
    });
  }
  const hasGithubScope = /\b(?:repo|org|user|involves|author|assignee):/i.test(query);
  const scopedQuery = hasGithubScope ? query : `${query} involves:@me`;
  const data = await fetchWorkplaceJson(
    fetchImpl,
    `https://api.github.com/search/issues?q=${encodeURIComponent(scopedQuery)}&per_page=${limit}`,
    {
      headers: {
        ...auth,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
    }
  );
  return ((data.items as Array<Record<string, unknown>>) ?? []).slice(0, limit).map((i) =>
    tagUntrusted('github', {
      id: String(i.number ?? i.id ?? ''),
      title: String(i.title ?? ''),
      snippet: String(i.body ?? i.state ?? ''),
      url: typeof i.html_url === 'string' ? i.html_url : undefined,
    })
  );
}

export async function searchWorkplace(
  userId: string,
  provider: WorkplaceProvider,
  query: string,
  limit: number,
  opts: WorkplaceClientOptions = {}
): Promise<WorkplaceSearchResult> {
  const resolveToken = opts.resolveToken ?? resolveStoredWorkplaceToken;
  const token = await resolveToken(userId, provider);
  if (!token?.accessToken) return { connected: false, items: [] };
  try {
    const items = await searchProviderRaw(
      provider,
      token,
      query.trim(),
      Math.max(1, Math.min(limit, 10)),
      opts.fetchImpl ?? fetch
    );
    return { connected: true, items };
  } catch (err) {
    return { connected: true, items: [], error: err instanceof Error ? err.message : String(err) };
  }
}
