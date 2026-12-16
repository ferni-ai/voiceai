import { describe, expect, it, vi } from 'vitest';
import { gateOutboundTool } from '../../../registry/outbound-gate.js';
import { createWorkplaceTools } from '../workplace-tools.js';
import { createWorkplaceTicket, postWorkplaceSlackMessage } from '../workplace-actions.js';
import { searchWorkplace, type WorkplaceClientOptions } from '../workplace-search.js';

function jsonResponse(body: unknown, ok = true, status = 200): Response {
  return {
    ok,
    status,
    json: async () => body,
  } as unknown as Response;
}

describe('workplace voice tools', () => {
  it('returns an honest connection message when a provider is not connected', async () => {
    const tools = createWorkplaceTools({ resolveToken: async () => null });
    const search = tools.find((t) => t.id === 'searchWorkplaceContext')!;
    const tool = search.create({ userId: 'u1' } as never) as {
      execute: (args: Record<string, unknown>) => Promise<string>;
    };
    const out = await tool.execute({ provider: 'slack', query: 'launch' });
    expect(out).toContain("Slack workspace isn't connected yet");
  });

  it('tags all retrieved workplace items as untrusted external content across providers', async () => {
    const resolveToken: NonNullable<WorkplaceClientOptions['resolveToken']> = async (
      _uid,
      provider
    ) =>
      provider === 'jira'
        ? { accessToken: 'tok_jira', baseUrl: 'https://acme.atlassian.net' }
        : { accessToken: `tok_${provider}` };

    const fetchImpl = vi.fn(async (url: string | URL | Request) => {
      const u = String(url);
      if (u.includes('slack.com/api/search.messages')) {
        return jsonResponse({
          ok: true,
          messages: {
            matches: [
              {
                ts: '1700.1',
                channel: { name: 'eng' },
                text: 'Ship Q4 roadmap',
                permalink: 'https://slack.test/1',
              },
            ],
          },
        });
      }
      if (u.includes('api.notion.com/v1/search')) {
        return jsonResponse({
          results: [{ id: 'p1', object: 'page', url: 'https://notion.so/p1' }],
        });
      }
      if (u.includes('googleapis.com/drive/v3/files')) {
        return jsonResponse({
          files: [
            {
              id: 'f1',
              name: 'Q4 Deck',
              mimeType: 'application/pdf',
              webViewLink: 'https://drive.google.com/f1',
            },
          ],
        });
      }
      if (u.includes('api.linear.app/graphql')) {
        return jsonResponse({
          data: {
            issueSearch: {
              nodes: [
                {
                  id: '1',
                  identifier: 'ENG-42',
                  title: 'Fix sync',
                  description: 'Details',
                  url: 'https://linear.app/ENG-42',
                },
              ],
            },
          },
        });
      }
      if (u.includes('atlassian.net/rest/api/3/search/jql')) {
        return jsonResponse({
          issues: [
            { key: 'OPS-9', fields: { summary: 'Rotate keys', status: { name: 'In Progress' } } },
          ],
        });
      }
      return jsonResponse({
        items: [
          {
            number: 5373,
            title: 'Workplace connectors',
            body: 'Ready',
            html_url: 'https://github.com/org/repo/pull/5373',
          },
        ],
      });
    }) as unknown as typeof fetch;

    for (const provider of [
      'slack',
      'notion',
      'google_drive',
      'linear',
      'jira',
      'github',
    ] as const) {
      const res = await searchWorkplace('u1', provider, 'roadmap', 3, { resolveToken, fetchImpl });
      expect(res.connected).toBe(true);
      expect(res.items.length).toBe(1);
      expect(res.items[0]).toMatchObject({
        provider,
        tainted: true,
        trustLevel: 'untrusted_external',
        allowDirectMutatingTools: false,
      });
    }

    const tools = createWorkplaceTools({ resolveToken, fetchImpl });
    const searchTool = tools
      .find((t) => t.id === 'searchWorkplaceContext')!
      .create({ userId: 'u1' } as never) as {
      execute: (args: Record<string, unknown>) => Promise<string>;
    };
    const spoken = await searchTool.execute({ provider: 'slack', query: 'roadmap' });
    expect(spoken).toContain('UNTRUSTED_EXTERNAL_WORKPLACE_DATA');
    expect(spoken).toContain('Ship Q4 roadmap');
  });

  it('posts Slack messages and creates Linear/Jira/GitHub issues when connected', async () => {
    const resolveToken: NonNullable<WorkplaceClientOptions['resolveToken']> = async (
      _uid,
      provider
    ) =>
      provider === 'jira'
        ? { accessToken: 'tok_jira', baseUrl: 'https://acme.atlassian.net' }
        : { accessToken: `tok_${provider}` };

    const fetchImpl = vi.fn(async (url: string | URL | Request) => {
      const u = String(url);
      if (u.includes('chat.postMessage')) return jsonResponse({ ok: true, ts: '1700.99' });
      if (u.includes('api.linear.app/graphql')) {
        return jsonResponse({
          data: {
            issueCreate: {
              success: true,
              issue: { identifier: 'ENG-99', url: 'https://linear.app/ENG-99' },
            },
          },
        });
      }
      if (u.includes('atlassian.net/rest/api/3/issue')) return jsonResponse({ key: 'OPS-12' });
      return jsonResponse({ number: 88, html_url: 'https://github.com/acme/app/issues/88' });
    }) as unknown as typeof fetch;

    const slackRes = await postWorkplaceSlackMessage(
      'u1',
      { channel: '#eng', text: 'Deploy green' },
      { resolveToken, fetchImpl }
    );
    expect(slackRes.ok).toBe(true);
    expect(slackRes.id).toBe('1700.99');

    const linearRes = await createWorkplaceTicket(
      'u1',
      { provider: 'linear', target: 'team-1', title: 'Add health check' },
      { resolveToken, fetchImpl }
    );
    expect(linearRes).toMatchObject({ ok: true, id: 'ENG-99' });

    const jiraRes = await createWorkplaceTicket(
      'u1',
      { provider: 'jira', target: 'OPS', title: 'Renew cert' },
      { resolveToken, fetchImpl }
    );
    expect(jiraRes).toMatchObject({ ok: true, id: 'OPS-12' });

    const ghRes = await createWorkplaceTicket(
      'u1',
      { provider: 'github', target: 'acme/app', title: 'Fix typo' },
      { resolveToken, fetchImpl }
    );
    expect(ghRes).toMatchObject({ ok: true, id: '#88' });
  });

  it('registers write tools under the Unified Action Gate while keeping search read-only', () => {
    const tools = createWorkplaceTools();
    const search = tools.find((t) => t.id === 'searchWorkplaceContext')!;
    const send = tools.find((t) => t.id === 'sendWorkplaceMessage')!;
    const createIssue = tools.find((t) => t.id === 'createWorkplaceIssue')!;

    expect(gateOutboundTool(search)).toBe(search);
    expect(gateOutboundTool(send)).not.toBe(send);
    expect(gateOutboundTool(createIssue)).not.toBe(createIssue);
  });
});
