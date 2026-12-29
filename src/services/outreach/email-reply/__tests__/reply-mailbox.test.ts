/** The reply mailbox client: which mail it lists, and that it never leaks its sign-in. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// outbound-guard: own-refusing-mock (a fake OAuth2Client that returns a test token without network)
vi.mock('google-auth-library', () => ({
  OAuth2Client: class {
    setCredentials = vi.fn();
    getAccessToken = async () => ({ token: 'access-1' });
  },
}));
const { openReplyMailbox } = await import('../reply-mailbox.js');

const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const signIn = { client_id: 'c', client_secret: 's', refresh_token: 'r' };

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('EMAIL_REPLY_MAILBOX_CREDENTIALS', JSON.stringify(signIn));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('openReplyMailbox', () => {
  it('lists the last two days across pages, oldest first', async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json({ messages: [{ id: 'c' }], nextPageToken: 'p2' }))
      .mockResolvedValueOnce(Response.json({ messages: [{ id: 'b' }, { id: 'a' }] }));
    expect(await openReplyMailbox().recentIds()).toEqual(['a', 'b', 'c']);
    const [first, second] = fetchMock.mock.calls.map(([url]) => new URL(url).searchParams);
    expect(first.get('q')).toBe('newer_than:2d');
    expect(second.get('pageToken')).toBe('p2');
    expect(fetchMock.mock.calls[0][1].headers).toEqual({ Authorization: 'Bearer access-1' });
  });

  it('is empty for an empty mailbox and throws when Gmail refuses', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ resultSizeEstimate: 0 }));
    expect(await openReplyMailbox().recentIds()).toEqual([]);
    fetchMock.mockResolvedValueOnce(new Response('who: replies@ferni.example', { status: 403 }));
    await expect(openReplyMailbox().recentIds()).rejects.toThrow(
      /^reply mailbox read failed: 403$/
    );
  });

  it.each([
    ['nothing', ''],
    ['not JSON', 'refresh-token-value'],
    ['no refresh token', JSON.stringify({ ...signIn, refresh_token: '' })],
  ])('refuses a sign-in that is %s, without repeating it', (_what, value) => {
    vi.stubEnv('EMAIL_REPLY_MAILBOX_CREDENTIALS', value);
    expect(() => openReplyMailbox()).toThrow(/^EMAIL_REPLY_MAILBOX_CREDENTIALS (is missing|lacks)/);
  });
});
