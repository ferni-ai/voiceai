/**
 * DELETE /api/contacts/:id (contact-delete.ts): the panel shows "removed" for any 2xx, so a
 * removal that did not finish (person-removal.ts `complete: false`) must not answer one.
 */
import type { IncomingMessage, ServerResponse } from 'http';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** What removePerson returns (person-removal.ts Removal), or null for nobody by that id */
interface Result {
  relationships: number;
  complete: boolean;
  [count: string]: number | boolean;
}
const h = vi.hoisted(() => ({ removal: null as Result | null }));

vi.mock('../../services/contacts/person-removal.js', () => ({
  removePerson: async () => h.removal,
}));
vi.mock('../helpers.js', () => ({
  getUserId: () => 'user-1',
  sendError: (res: ServerResponse, message: string, status = 500) => {
    res.writeHead(status);
    res.end(JSON.stringify({ error: message }));
  },
  sendJSON: (res: ServerResponse, data: unknown, status = 200) => {
    res.writeHead(status);
    res.end(JSON.stringify(data));
  },
}));

const { deletePersonHandler } = await import('../contact-delete.js');

async function remove(): Promise<{ status: number; body: Record<string, unknown> }> {
  const out: { status: number; body: Record<string, unknown> } = { status: 0, body: {} };
  const res: Pick<ServerResponse, 'writeHead' | 'end'> = {
    writeHead: (status: number) => {
      out.status = status;
      return res as ServerResponse;
    },
    end: (text?: unknown) => {
      out.body = JSON.parse(String(text)) as Record<string, unknown>;
      return res as ServerResponse;
    },
  };
  await deletePersonHandler(
    {} as IncomingMessage,
    res as ServerResponse,
    new URL('http://x/api/contacts/rel-1'),
    'rel-1'
  );
  return out;
}

const counts = { relationships: 1, saved: 0, interactions: 0, canonicalFacts: 2 };

describe('removing a person from the panel', () => {
  beforeEach(() => {
    h.removal = null;
  });

  it('says deleted when the removal finished', async () => {
    h.removal = { ...counts, complete: true };
    expect(await remove()).toMatchObject({
      status: 200,
      body: { deleted: true, complete: true },
    });
  });

  it('R4: does not answer a success when it did not finish', async () => {
    h.removal = { ...counts, relationships: 0, complete: false };
    const { status, body } = await remove();
    expect(status).toBe(503);
    expect(body).toMatchObject({ deleted: false, complete: false });
    expect(String(body.error)).toMatch(/try again/i);
  });

  it('answers 404 for someone they do not have', async () => {
    expect((await remove()).status).toBe(404);
  });
});
