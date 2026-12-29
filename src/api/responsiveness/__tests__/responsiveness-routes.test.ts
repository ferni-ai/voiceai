/**
 * POST /api/responsiveness (frontier move 18): the flag, who may answer, the
 * strict body, and exactly which hashed BigQuery rows are queued.
 */
import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';

import { buildRow } from '../../../services/analytics/bq-events.js';
import { responsivenessRows } from '../responsiveness-input.js';
import { handleResponsivenessRoutes, type ResponsivenessDeps } from '../responsiveness-routes.js';

const GOOD = {
  schema: 1,
  call: 'room-abc_123',
  persona: 'ferni',
  understood: 'yes',
  valued: 'somewhat',
};

let uidSeq = 0;
function call(body: unknown, deps: Partial<ResponsivenessDeps> = {}, method = 'POST') {
  const req = Object.assign(new EventEmitter(), {
    url: '/api/responsiveness',
    method,
    headers: { host: 'localhost', 'content-type': 'application/json' },
    socket: { remoteAddress: '203.0.113.9' },
    pause: () => {},
    resume: () => {},
    destroy: () => {},
  });
  let status = 0;
  let sent = '';
  const res = {
    writeHead: (s: number) => void (status = s),
    setHeader: () => {},
    end: (b?: string) => void (sent = b ?? ''),
  };
  const uid = `uid-${++uidSeq}`;
  const emit = vi.fn(() => true);
  const done = handleResponsivenessRoutes(req as never, res as never, '/api/responsiveness', {
    enabled: () => true,
    authenticate: async () => ({ userId: uid }),
    emit,
    ...deps,
  });
  void Promise.resolve().then(() => {
    req.emit('data', Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)));
    req.emit('end');
  });
  return done.then((handled) => ({ handled, status, sent, emit: deps.emit ?? emit, uid }));
}

describe('POST /api/responsiveness', () => {
  it('ignores other paths', async () => {
    const res = { writeHead: vi.fn(), setHeader: vi.fn(), end: vi.fn() };
    expect(await handleResponsivenessRoutes({} as never, res as never, '/api/feedback')).toBe(
      false
    );
    expect(res.writeHead).not.toHaveBeenCalled();
  });

  it('answers 404 before auth while RESPONSIVENESS_CHECK is off', async () => {
    const authenticate = vi.fn(async () => ({ userId: 'u' }));
    const r = await call(GOOD, { enabled: () => false, authenticate });
    expect(r.status).toBe(404);
    expect(authenticate).not.toHaveBeenCalled();
    expect(r.emit).not.toHaveBeenCalled();
  });

  it('queues one call_events row per answer, for the verified caller', async () => {
    const r = await call(GOOD);
    expect(r.status).toBe(202);
    expect(JSON.parse(r.sent)).toEqual({ ok: true, rows: 2 });
    expect(r.emit).toHaveBeenCalledWith(
      'call_events',
      { event_type: 'responsiveness_understood', persona: 'ferni', quality_score: 1 },
      { userId: r.uid, sessionId: 'room-abc_123' }
    );
    expect(r.emit).toHaveBeenCalledWith(
      'call_events',
      { event_type: 'responsiveness_valued', persona: 'ferni', quality_score: 0.5 },
      { userId: r.uid, sessionId: 'room-abc_123' }
    );
  });

  it('refuses free text, unknown keys, other answers and a wrong schema, queuing nothing', async () => {
    for (const bad of [
      { ...GOOD, note: 'he got me' },
      { ...GOOD, understood: 'very' },
      { ...GOOD, persona: 'Ferni Bot' },
      { ...GOOD, call: 'a b' },
      { ...GOOD, schema: 2 },
      'not json',
    ]) {
      const r = await call(bad);
      expect(r.status).toBe(400);
      expect(r.emit).not.toHaveBeenCalled();
    }
  });

  it('stops at auth: a caller without a token gets nothing queued', async () => {
    const r = await call(GOOD, { authenticate: async () => null });
    expect(r.emit).not.toHaveBeenCalled();
  });

  it('answers 405 to anything but POST', async () => {
    expect((await call(GOOD, {}, 'GET')).status).toBe(405);
  });

  it('reports how many rows were queued when bq-events refuses some', async () => {
    const emit = vi.fn().mockReturnValueOnce(true).mockReturnValueOnce(false);
    const r = await call(GOOD, { emit });
    expect(JSON.parse(r.sent)).toEqual({ ok: true, rows: 1 });
  });
});

describe('responsivenessRows', () => {
  it('skips an unanswered question and scores no, somewhat, yes as 0, 0.5, 1', () => {
    const one = responsivenessRows('u', { schema: 1, call: 'c', persona: 'ferni', valued: 'no' });
    expect(one).toEqual([
      {
        row: { event_type: 'responsiveness_valued', persona: 'ferni', quality_score: 0 },
        ids: { userId: 'u', sessionId: 'c' },
      },
    ]);
    expect(responsivenessRows('u', { schema: 1, call: 'c', persona: 'ferni' })).toEqual([]);
  });

  it('builds rows call_events accepts, with the user and call hashed', () => {
    const [{ row, ids }] = responsivenessRows('user-1', { ...GOOD, valued: undefined } as never);
    const built = buildRow('call_events', row, ids, { LOG_HASH_SECRET: 'test-secret' });
    expect('row' in built).toBe(true);
    const out = (built as { row: Record<string, unknown> }).row;
    expect(out.event_type).toBe('responsiveness_understood');
    expect(out.user_hash).toMatch(/^[0-9a-f]+$/);
    expect(JSON.stringify(out)).not.toContain('user-1');
    expect(JSON.stringify(out)).not.toContain('room-abc_123');
  });
});
