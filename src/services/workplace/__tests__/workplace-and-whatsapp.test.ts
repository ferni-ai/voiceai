import { describe, expect, it, vi } from 'vitest';
import {
  buildWhatsAppOutboundPayload,
  parseWhatsAppInbound,
} from '../../messaging/whatsapp-adapter.js';
import { sendWhatsAppCloudMessage } from '../../messaging/whatsapp-cloud-client.js';
import { createWorkplaceAction, searchWorkplace } from '../index.js';

describe('WhatsApp Meta Cloud API adapter', () => {
  it('parses real Meta webhook envelopes with untrusted taint tags', () => {
    const metaPayload = {
      entry: [
        {
          changes: [
            {
              value: {
                messages: [
                  {
                    id: 'wamid.123',
                    from: '15551234567',
                    timestamp: '1765890000',
                    text: { body: 'Can you check my Q4 deck?' },
                  },
                ],
              },
            },
          ],
        },
      ],
    };
    const parsed = parseWhatsAppInbound(metaPayload);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.message.messageId).toBe('wamid.123');
      expect(parsed.message.text).toBe('Can you check my Q4 deck?');
      expect(parsed.message.tainted).toBe(true);
      expect(parsed.message.allowDirectMutatingTools).toBe(false);
    }
  });

  it('sends approved outbound payloads to Meta Graph API v21.0', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ messages: [{ id: 'wamid.out.1' }] }), { status: 200 })
    );
    const payload = buildWhatsAppOutboundPayload(
      '+15551234567',
      'Confirmed for 7pm.',
      'a'.repeat(64)
    );
    const res = await sendWhatsAppCloudMessage({
      phoneNumberId: '100200300',
      accessToken: 'meta-token',
      payload,
      fetchImpl: fetchMock,
    });
    expect(res).toEqual({ ok: true, messageId: 'wamid.out.1' });
  });
});

describe('Taint-tagged Workplace & Knowledge connectors', () => {
  it('returns not_connected honestly when accessToken is missing', async () => {
    const res = await searchWorkplace({ provider: 'notion', accessToken: null, query: 'roadmap' });
    expect(res).toEqual({ ok: false, provider: 'notion', items: [], error: 'not_connected' });
  });

  it('normalizes Slack, Notion, Google Drive, Linear, Jira, and GitHub with untrusted taint tags', async () => {
    const makeFetch = (body: unknown) =>
      vi.fn(async () => new Response(JSON.stringify(body), { status: 200 }));

    const slack = await searchWorkplace({
      provider: 'slack',
      accessToken: 'tok',
      query: 'launch',
      fetchImpl: makeFetch({
        messages: { matches: [{ iid: 'm1', channel: { name: 'eng' }, text: 'Ship Friday' }] },
      }),
    });
    expect(slack.ok && slack.items[0]?.tainted && !slack.items[0]?.allowDirectMutatingTools).toBe(
      true
    );

    const notion = await searchWorkplace({
      provider: 'notion',
      accessToken: 'tok',
      query: 'spec',
      fetchImpl: makeFetch({
        results: [{ id: 'p1', object: 'page', url: 'https://notion.so/p1' }],
      }),
    });
    expect(notion.ok && notion.items[0]?.provider).toBe('notion');

    const drive = await searchWorkplace({
      provider: 'google_drive',
      accessToken: 'tok',
      query: 'budget',
      fetchImpl: makeFetch({ files: [{ id: 'f1', name: 'Q4 Budget', mimeType: 'text/csv' }] }),
    });
    expect(drive.ok && drive.items[0]?.title).toBe('Q4 Budget');

    const linear = await searchWorkplace({
      provider: 'linear',
      accessToken: 'tok',
      query: 'auth',
      fetchImpl: makeFetch({
        data: { searchIssues: { nodes: [{ id: 'l1', identifier: 'ENG-42', title: 'Fix OAuth' }] } },
      }),
    });
    expect(linear.ok && linear.items[0]?.title).toContain('ENG-42');

    const jiraBadHost = await searchWorkplace({
      provider: 'jira',
      accessToken: 'tok',
      query: 'billing',
      jiraCloudHost: '169.254.169.254',
      fetchImpl: makeFetch({}),
    });
    expect(jiraBadHost).toEqual({
      ok: false,
      provider: 'jira',
      items: [],
      error: 'invalid_jira_host',
    });

    const jira = await searchWorkplace({
      provider: 'jira',
      accessToken: 'tok',
      query: 'billing',
      jiraCloudHost: 'acme.atlassian.net',
      fetchImpl: makeFetch({
        issues: [{ key: 'PROJ-9', fields: { summary: 'Audit billing' } }],
      }),
    });
    expect(jira.ok && jira.items[0]?.url).toBe('https://acme.atlassian.net/browse/PROJ-9');

    const github = await searchWorkplace({
      provider: 'github',
      accessToken: 'tok',
      query: 'ontology',
      fetchImpl: makeFetch({
        items: [
          {
            id: 99,
            title: 'Wire ontology',
            body: 'Details',
            html_url: 'https://github.com/o/r/issues/99',
          },
        ],
      }),
    });
    expect(github.ok && github.items[0]?.title).toBe('Wire ontology');
  });

  it('requires server-verified approval before executing workplace write actions', async () => {
    const blockedNoVerifier = await createWorkplaceAction({
      provider: 'slack',
      accessToken: 'tok',
      approvalId: 'arbitrary-8-char-string',
      target: 'C123',
      body: 'Hello team',
    });
    expect(blockedNoVerifier).toEqual({ ok: false, provider: 'slack', error: 'approval_required' });

    const blockedRejected = await createWorkplaceAction({
      provider: 'slack',
      accessToken: 'tok',
      approvalId: 'appr_12345678',
      verifyApproval: async () => false,
      target: 'C123',
      body: 'Hello team',
    });
    expect(blockedRejected).toEqual({ ok: false, provider: 'slack', error: 'approval_required' });

    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ ok: true, ts: '1700.1' }), { status: 200 })
    );
    const ok = await createWorkplaceAction({
      provider: 'slack',
      accessToken: 'tok',
      approvalId: 'appr_verified_1',
      verifyApproval: async (id, scope) =>
        id === 'appr_verified_1' && scope.provider === 'slack' && scope.target === 'C123',
      target: 'C123',
      body: 'Shipped!',
      fetchImpl: fetchMock,
    });
    expect(ok).toEqual({ ok: true, provider: 'slack', externalId: '1700.1' });
  });

  it('creates GitHub issues only for an owner/repo target, encoded, before using the approval', async () => {
    const verifyApproval = vi.fn(async () => true);
    const invalid = [
      'octo/repo/../../user',
      'octo',
      'octo/repo?x=1',
      'octo/..',
      '../repo',
      'octo/re po',
    ];
    for (const target of invalid) {
      const fetchMock = vi.fn(async () => new Response('{}', { status: 201 }));
      const res = await createWorkplaceAction({
        provider: 'github',
        accessToken: 'tok',
        approvalId: 'appr_gh_1',
        verifyApproval,
        target,
        body: 'Bug report',
        fetchImpl: fetchMock,
      });
      expect(res).toEqual({ ok: false, provider: 'github', error: 'invalid_target' });
      expect(fetchMock).not.toHaveBeenCalled();
    }
    expect(verifyApproval).not.toHaveBeenCalled();

    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ number: 7, html_url: 'https://github.com/octo/repo.js/issues/7' }),
          { status: 201 }
        )
    );
    const ok = await createWorkplaceAction({
      provider: 'github',
      accessToken: 'tok',
      approvalId: 'appr_gh_1',
      verifyApproval,
      target: 'octo/repo.js',
      body: 'Bug report',
      fetchImpl: fetchMock,
    });
    expect(ok).toMatchObject({ ok: true, provider: 'github', externalId: '7' });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.github.com/repos/octo/repo.js/issues',
      expect.anything()
    );
    expect(verifyApproval).toHaveBeenCalledTimes(1);
  });
});
