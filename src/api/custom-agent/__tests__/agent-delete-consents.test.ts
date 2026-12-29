/**
 * Deleting an agent erases the voice consents made for it (statement, transcript and the
 * reader's speaker print), also when the agent itself was already gone.
 */
import type { IncomingMessage, ServerResponse } from 'http';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { eraseCustomAgent, eraseAgentConsents } = vi.hoisted(() => ({
  eraseCustomAgent: vi.fn(),
  eraseAgentConsents: vi.fn(async () => undefined),
}));
vi.mock('../../../services/custom-agent/index.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  eraseCustomAgent,
}));
vi.mock('../voice-consent-gate.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  eraseAgentConsents,
}));

const { handleDeleteAgent } = await import('../agent-routes.js');

function response(): ServerResponse & { statusCode: number } {
  const res = { statusCode: 0, headersSent: false } as ServerResponse & { statusCode: number };
  res.writeHead = vi.fn((code: number) => {
    res.statusCode = code;
    return res;
  }) as unknown as ServerResponse['writeHead'];
  res.setHeader = vi.fn() as unknown as ServerResponse['setHeader'];
  res.end = vi.fn() as unknown as ServerResponse['end'];
  return res;
}

beforeEach(() => {
  eraseCustomAgent.mockReset();
  eraseAgentConsents.mockClear();
});

describe('DELETE /api/custom-agents/:agentId', () => {
  it("erases the agent's voice consents once the agent is deleted", async () => {
    eraseCustomAgent.mockResolvedValueOnce({ found: true, clone: 'none', audioFilesDeleted: 0 });
    const res = response();
    await handleDeleteAgent({} as IncomingMessage, res, 'uid-1', 'agent-1');
    expect(res.statusCode).toBe(204);
    expect(eraseAgentConsents).toHaveBeenCalledWith('uid-1', 'agent-1');
  });

  it('erases consents an older delete left behind, even when the agent is already gone', async () => {
    eraseCustomAgent.mockResolvedValueOnce({ found: false, clone: 'none', audioFilesDeleted: 0 });
    const res = response();
    await handleDeleteAgent({} as IncomingMessage, res, 'uid-1', 'agent-1');
    expect(eraseAgentConsents).toHaveBeenCalledWith('uid-1', 'agent-1');
  });
});
