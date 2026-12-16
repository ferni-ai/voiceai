/**
 * Taint-tagged Workplace & Knowledge Connectors (Slack, Notion, Google Drive,
 * Linear, Jira, GitHub).
 *
 * Pure L3 HTTP adapter layer:
 * - Zero Firestore imports.
 * - Every read returns `tainted: true`, `trustLevel: 'untrusted_external'`,
 *   `allowDirectMutatingTools: false` so external docs/issues/messages can never
 *   inject direct mutating tool calls.
 *
 * @module services/workplace/connectors
 */

export type WorkplaceProvider = 'slack' | 'notion' | 'google_drive' | 'linear' | 'jira' | 'github';

interface WorkplaceItem {
  readonly provider: WorkplaceProvider;
  readonly id: string;
  readonly title: string;
  readonly snippet: string;
  readonly url?: string;
  readonly updatedAt?: string;
  readonly tainted: true;
  readonly trustLevel: 'untrusted_external';
  readonly allowDirectMutatingTools: false;
}

interface WorkplaceSearchResult {
  readonly ok: boolean;
  readonly provider: WorkplaceProvider;
  readonly items: readonly WorkplaceItem[];
  readonly error?:
    'not_connected' | 'unauthorized' | 'http_error' | 'network_error' | 'invalid_jira_host';
}

export type WorkplaceFetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export const cleanWorkplaceText = (v: unknown, max = 280): string =>
  typeof v === 'string'
    ? v
        .replace(/[\r\n\t]+/g, ' ')
        .trim()
        .slice(0, max)
    : '';

function makeItem(
  provider: WorkplaceProvider,
  id: string,
  title: string,
  snippet: string,
  url?: string,
  updatedAt?: string
): WorkplaceItem {
  return {
    provider,
    id,
    title: cleanWorkplaceText(title, 160),
    snippet: cleanWorkplaceText(snippet, 300),
    ...(url ? { url } : {}),
    ...(updatedAt ? { updatedAt } : {}),
    tainted: true,
    trustLevel: 'untrusted_external',
    allowDirectMutatingTools: false,
  };
}

export async function callWorkplaceJson(
  url: string,
  init: RequestInit,
  fetchImpl: WorkplaceFetchLike
): Promise<
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; error: 'unauthorized' | 'http_error' | 'network_error' }
> {
  try {
    const res = await fetchImpl(url, init);
    if (res.status === 401 || res.status === 403) return { ok: false, error: 'unauthorized' };
    if (!res.ok) return { ok: false, error: 'http_error' };
    return { ok: true, data: (await res.json()) as Record<string, unknown> };
  } catch {
    return { ok: false, error: 'network_error' };
  }
}

type SearchCtx = { auth: Record<string, string>; query: string; fetchImpl: WorkplaceFetchLike };

async function searchSlack({ auth, query, fetchImpl }: SearchCtx): Promise<WorkplaceSearchResult> {
  const res = await callWorkplaceJson(
    `https://slack.com/api/search.messages?query=${encodeURIComponent(query)}&count=5`,
    { headers: auth },
    fetchImpl
  );
  if (!res.ok) return { ok: false, provider: 'slack', items: [], error: res.error };
  const matches = ((res.data.messages as { matches?: Array<Record<string, unknown>> })?.matches ??
    []) as Array<Record<string, unknown>>;
  const c = cleanWorkplaceText;
  return {
    ok: true,
    provider: 'slack',
    items: matches.map((m, i) =>
      makeItem(
        'slack',
        c(m.iid ?? m.ts ?? `slack-${i}`, 80),
        c((m.channel as { name?: string })?.name ?? 'Slack message', 80),
        c(m.text),
        c(m.permalink, 240) || undefined
      )
    ),
  };
}

async function searchNotion({ auth, query, fetchImpl }: SearchCtx): Promise<WorkplaceSearchResult> {
  const res = await callWorkplaceJson(
    'https://api.notion.com/v1/search',
    {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json', 'Notion-Version': '2022-06-28' },
      body: JSON.stringify({ query, page_size: 5 }),
    },
    fetchImpl
  );
  if (!res.ok) return { ok: false, provider: 'notion', items: [], error: res.error };
  const rows = Array.isArray(res.data.results)
    ? (res.data.results as Array<Record<string, unknown>>)
    : [];
  const c = cleanWorkplaceText;
  return {
    ok: true,
    provider: 'notion',
    items: rows.map((r, i) =>
      makeItem(
        'notion',
        c(r.id ?? `notion-${i}`, 80),
        c(r.object === 'database' ? 'Notion Database' : 'Notion Page', 80),
        c(r.url ?? r.id),
        c(r.url, 240) || undefined,
        c(r.last_edited_time, 40) || undefined
      )
    ),
  };
}

async function searchDrive({ auth, query, fetchImpl }: SearchCtx): Promise<WorkplaceSearchResult> {
  const q = `name contains '${query.replace(/'/g, "\\'")}' and trashed = false`;
  const res = await callWorkplaceJson(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&pageSize=5&fields=files(id,name,mimeType,webViewLink,modifiedTime)`,
    { headers: auth },
    fetchImpl
  );
  if (!res.ok) return { ok: false, provider: 'google_drive', items: [], error: res.error };
  const files = Array.isArray(res.data.files)
    ? (res.data.files as Array<Record<string, unknown>>)
    : [];
  const c = cleanWorkplaceText;
  return {
    ok: true,
    provider: 'google_drive',
    items: files.map((f, i) =>
      makeItem(
        'google_drive',
        c(f.id ?? `drive-${i}`, 80),
        c(f.name ?? 'Drive file'),
        c(f.mimeType ?? ''),
        c(f.webViewLink, 240) || undefined,
        c(f.modifiedTime, 40) || undefined
      )
    ),
  };
}

async function searchLinear({ auth, query, fetchImpl }: SearchCtx): Promise<WorkplaceSearchResult> {
  const res = await callWorkplaceJson(
    'https://api.linear.app/graphql',
    {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query:
          'query($q: String!) { searchIssues(term: $q, first: 5) { nodes { id identifier title url updatedAt } } }',
        variables: { q: query },
      }),
    },
    fetchImpl
  );
  if (!res.ok) return { ok: false, provider: 'linear', items: [], error: res.error };
  const nodes = ((
    (res.data.data as Record<string, unknown> | undefined)?.searchIssues as
      { nodes?: Array<Record<string, unknown>> } | undefined
  )?.nodes ?? []) as Array<Record<string, unknown>>;
  const c = cleanWorkplaceText;
  return {
    ok: true,
    provider: 'linear',
    items: nodes.map((n, i) =>
      makeItem(
        'linear',
        c(n.id ?? `linear-${i}`, 80),
        c(`${c(n.identifier, 24)} ${c(n.title, 120)}`),
        c(n.title),
        c(n.url, 240) || undefined,
        c(n.updatedAt, 40) || undefined
      )
    ),
  };
}

const ATLASSIAN_CLOUD_HOST = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.atlassian\.net$/i;

async function searchJira(
  { auth, query, fetchImpl }: SearchCtx,
  jiraCloudHost?: string
): Promise<WorkplaceSearchResult> {
  const host = (jiraCloudHost ?? '').replace(/^https?:\/\//, '').replace(/\/+$/, '');
  if (!host) return { ok: false, provider: 'jira', items: [], error: 'not_connected' };
  if (!ATLASSIAN_CLOUD_HOST.test(host)) {
    return { ok: false, provider: 'jira', items: [], error: 'invalid_jira_host' };
  }
  const jql = `summary ~ "${query.replace(/"/g, '\\"')}" ORDER BY updated DESC`;
  const res = await callWorkplaceJson(
    `https://${host}/rest/api/3/search/jql?jql=${encodeURIComponent(jql)}&maxResults=5`,
    { headers: auth },
    fetchImpl
  );
  if (!res.ok) return { ok: false, provider: 'jira', items: [], error: res.error };
  const issues = Array.isArray(res.data.issues)
    ? (res.data.issues as Array<Record<string, unknown>>)
    : [];
  const c = cleanWorkplaceText;
  return {
    ok: true,
    provider: 'jira',
    items: issues.map((iss, i) => {
      const fields = (iss.fields ?? {}) as Record<string, unknown>;
      return makeItem(
        'jira',
        c(iss.key ?? iss.id ?? `jira-${i}`, 80),
        c(`${c(iss.key, 24)} ${c(fields.summary, 120)}`),
        c(fields.summary),
        `https://${host}/browse/${c(iss.key, 40)}`,
        c(fields.updated, 40) || undefined
      );
    }),
  };
}

async function searchGitHub({ auth, query, fetchImpl }: SearchCtx): Promise<WorkplaceSearchResult> {
  const res = await callWorkplaceJson(
    `https://api.github.com/search/issues?q=${encodeURIComponent(query)}&per_page=5`,
    { headers: { ...auth, 'X-GitHub-Api-Version': '2022-11-28' } },
    fetchImpl
  );
  if (!res.ok) return { ok: false, provider: 'github', items: [], error: res.error };
  const rows = Array.isArray(res.data.items)
    ? (res.data.items as Array<Record<string, unknown>>)
    : [];
  const c = cleanWorkplaceText;
  return {
    ok: true,
    provider: 'github',
    items: rows.map((it, i) =>
      makeItem(
        'github',
        String(it.id ?? `gh-${i}`),
        c(it.title),
        c(it.body),
        c(it.html_url, 240) || undefined,
        c(it.updated_at, 40) || undefined
      )
    ),
  };
}

export async function searchWorkplace(params: {
  readonly provider: WorkplaceProvider;
  readonly accessToken: string | null;
  readonly query: string;
  readonly jiraCloudHost?: string;
  readonly fetchImpl?: WorkplaceFetchLike;
}): Promise<WorkplaceSearchResult> {
  if (!params.accessToken) {
    return { ok: false, provider: params.provider, items: [], error: 'not_connected' };
  }
  const ctx: SearchCtx = {
    auth: { Authorization: `Bearer ${params.accessToken}`, Accept: 'application/json' },
    query: params.query,
    fetchImpl: params.fetchImpl ?? fetch,
  };
  if (params.provider === 'slack') return searchSlack(ctx);
  if (params.provider === 'notion') return searchNotion(ctx);
  if (params.provider === 'google_drive') return searchDrive(ctx);
  if (params.provider === 'linear') return searchLinear(ctx);
  if (params.provider === 'jira') return searchJira(ctx, params.jiraCloudHost);
  return searchGitHub(ctx);
}
