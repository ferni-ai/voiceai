/**
 * Default Firestore OAuth token resolver for workplace voice tools.
 *
 * Reads sealed user tokens and stored metadata from the canonical OAuth store
 * (`users/{userId}/oauth_tokens/{provider}`) via `getOAuthTokensWithMetadata`,
 * and for Jira validates that the stored site URL is an HTTPS `*.atlassian.net` host.
 *
 * @module tools/domains/productivity/workplace-token-resolver
 */

import { getOAuthTokensWithMetadata } from '../../../services/integrations/index.js';

export type WorkplaceProvider = 'slack' | 'notion' | 'google_drive' | 'linear' | 'jira' | 'github';
export type WorkplaceIssueProvider = 'linear' | 'jira' | 'github';

export interface WorkplaceToken {
  readonly accessToken: string;
  readonly baseUrl?: string;
}

const ATLASSIAN_HOST_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.atlassian\.net$/i;

function normalizeJiraBaseUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:') return undefined;
    if (!ATLASSIAN_HOST_RE.test(parsed.hostname)) return undefined;
    return `https://${parsed.hostname.toLowerCase()}`;
  } catch {
    return undefined;
  }
}

export async function resolveStoredWorkplaceToken(
  userId: string,
  provider: WorkplaceProvider
): Promise<WorkplaceToken | null> {
  if (!userId) return null;
  const record = await getOAuthTokensWithMetadata(userId, provider);
  if (!record?.tokens?.accessToken) return null;
  if (provider !== 'jira') {
    return { accessToken: record.tokens.accessToken };
  }
  const meta = record.metadata;
  const baseUrl =
    normalizeJiraBaseUrl(meta?.baseUrl) ??
    normalizeJiraBaseUrl(meta?.siteUrl) ??
    normalizeJiraBaseUrl(meta?.cloudHost) ??
    normalizeJiraBaseUrl(meta?.siteHost);
  return baseUrl
    ? { accessToken: record.tokens.accessToken, baseUrl }
    : { accessToken: record.tokens.accessToken };
}
