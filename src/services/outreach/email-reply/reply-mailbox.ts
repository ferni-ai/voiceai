/**
 * The mailbox replies land in, read through the Gmail API as that mailbox only.
 *
 * EMAIL_REPLY_MAILBOX_CREDENTIALS is its own read-only sign-in, as JSON:
 * { client_id, client_secret, refresh_token }. The mailer's domain-wide
 * delegation is not used: a read grant there would open every ferni.ai mailbox.
 *
 * @module services/outreach/email-reply/reply-mailbox
 */
import { OAuth2Client } from 'google-auth-library';
import type { MailMessage } from './gmail-message.js';

const API = 'https://gmail.googleapis.com/gmail/v1/users/me/messages';
const CALL_MS = 15_000;
/** Two days back: a reply that arrived while the job was down is still read. */
const RECENT = 'newer_than:2d';
const PAGE = 100;
const MAX_PAGES = 5;

export interface ReplyMailbox {
  /** Ids of recent messages, oldest first. */
  recentIds: () => Promise<string[]>;
  message: (id: string) => Promise<MailMessage>;
}

function signedInClient(): OAuth2Client {
  let saved: Record<string, unknown>;
  try {
    saved = JSON.parse(process.env.EMAIL_REPLY_MAILBOX_CREDENTIALS ?? '') as typeof saved;
  } catch {
    throw new Error('EMAIL_REPLY_MAILBOX_CREDENTIALS is missing or not JSON'); // never its text
  }
  const { client_id: clientId, client_secret: clientSecret, refresh_token: refresh } = saved;
  if (![clientId, clientSecret, refresh].every((v) => typeof v === 'string' && v)) {
    throw new Error('EMAIL_REPLY_MAILBOX_CREDENTIALS lacks a client or a refresh token');
  }
  const client = new OAuth2Client({
    clientId: String(clientId),
    clientSecret: String(clientSecret),
  });
  client.setCredentials({ refresh_token: String(refresh) });
  return client;
}

export function openReplyMailbox(): ReplyMailbox {
  const client = signedInClient();
  const read = async <T>(url: string): Promise<T> => {
    const { token } = await client.getAccessToken();
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(CALL_MS),
    });
    if (!res.ok) throw new Error(`reply mailbox read failed: ${res.status}`);
    return (await res.json()) as T;
  };
  return {
    async recentIds() {
      const ids: string[] = [];
      let pageToken: string | undefined;
      for (let page = 0; page < MAX_PAGES; page++) {
        const query = new URLSearchParams({ q: RECENT, maxResults: `${PAGE}` });
        if (pageToken) query.set('pageToken', pageToken);
        // eslint-disable-next-line no-await-in-loop -- each page names the next
        const listed = await read<{ messages?: { id: string }[]; nextPageToken?: string }>(
          `${API}?${query}`
        );
        ids.push(...(listed.messages ?? []).map((m) => m.id));
        pageToken = listed.nextPageToken;
        if (!pageToken) break;
      }
      return ids.reverse();
    },
    message: async (id) => read<MailMessage>(`${API}/${encodeURIComponent(id)}?format=full`),
  };
}
