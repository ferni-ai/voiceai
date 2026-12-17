import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  parseWhatsAppInbound,
  verifyMetaWebhookSignature,
} from '../../messaging/whatsapp-adapter.js';
import { searchWorkplace } from '../index.js';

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

  it('verifies X-Hub-Signature-256 HMAC in constant time', () => {
    const raw = '{"hello":"world"}';
    const secret = 'meta-app-secret';
    const sig = `sha256=${createHmac('sha256', secret).update(raw, 'utf8').digest('hex')}`;
    expect(verifyMetaWebhookSignature(raw, sig, secret)).toBe(true);
    expect(verifyMetaWebhookSignature(raw, 'sha256=deadbeef', secret)).toBe(false);
    expect(verifyMetaWebhookSignature(raw, undefined, secret)).toBe(false);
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
});
