/**
 * POST /api/responsiveness (frontier move 18): the flag, who may answer, the
 * strict body, and exactly which zero-PII eval_results rows are queued (never
 * call_events, whose readers count every row as a call).
 */
import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';

import { buildRow } from '../../../services/analytics/bq-events.js';
import { responsivenessRows } from '../responsiveness-input.js';
import { handleResponsivenessRoutes, type ResponsivenessDeps } from '../responsiveness-routes.js';

const GOOD = {
  schema: 1,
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

  it('queues one zero-PII eval_results row per answer, never a call_events row', async () => {
    const r = await call(GOOD);
    expect(r.status).toBe(202);
    expect(JSON.parse(r.sent)).toEqual({ ok: true, rows: 2 });
    expect(r.emit).toHaveBeenCalledTimes(2);
    expect(r.emit).not.toHaveBeenCalledWith('call_events', expect.anything(), expect.anything());
    expect(r.emit).toHaveBeenCalledWith(
      'eval_results',
      expect.objectContaining({ metric: 'responsiveness_understood', value: 1, scenario: 'ferni' }),
      {}
    );
    expect(r.emit).toHaveBeenCalledWith(
      'eval_results',
      expect.objectContaining({ metric: 'responsiveness_valued', value: 0.5, scenario: 'ferni' }),
      {}
    );
    expect(JSON.stringify(vi.mocked(r.emit).mock.calls)).not.toContain(r.uid);
  });

  it('refuses free text, unknown keys, other answers and a wrong schema, queuing nothing', async () => {
    for (const bad of [
      { ...GOOD, note: 'he got me' },
      { ...GOOD, understood: 'very' },
      { ...GOOD, persona: 'Ferni Bot' },
      { ...GOOD, call: 'room-abc_123' },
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
  const NOW = new Date('2027-01-04T10:00:00Z');

  it('skips an unanswered question and scores no, somewhat, yes as 0, 0.5, 1', () => {
    const one = responsivenessRows(
      { schema: 1, persona: 'ferni', valued: 'no' },
      NOW,
      'abc1234def'
    );
    expect(one).toEqual([
      {
        run_id: 'live-20270104-abc123',
        scenario: 'ferni',
        arm: 'after_call',
        agent_version: null,
        metric: 'responsiveness_valued',
        value: 0,
        flags: [],
      },
    ]);
    expect(responsivenessRows({ schema: 1, persona: 'ferni' }, NOW)).toEqual([]);
    const all = ['no', 'somewhat', 'yes'].map(
      (a) =>
        responsivenessRows({ schema: 1, persona: 'ferni', understood: a as 'no' }, NOW)[0]?.value
    );
    expect(all).toEqual([0, 0.5, 1]);
  });

  it('names the run like the live flywheel, with 000000 when the build is unknown', () => {
    const [row] = responsivenessRows(
      { schema: 1, persona: 'ferni', understood: 'yes' },
      NOW,
      undefined
    );
    expect(row?.run_id).toBe('live-20270104-000000');
  });

  it('builds rows eval_results accepts, with every value kept by the allowlist', () => {
    const [row] = responsivenessRows({ ...GOOD, valued: undefined } as never, NOW, 'abc123');
    const built = buildRow('eval_results', row!, {}, { LOG_HASH_SECRET: 'test-secret' });
    expect('row' in built).toBe(true);
    const out = (built as { row: Record<string, unknown> }).row;
    expect(out).toMatchObject({
      run_id: 'live-20270104-abc123',
      scenario: 'ferni',
      arm: 'after_call',
      metric: 'responsiveness_understood',
      value: 1,
    });
    expect(out).not.toHaveProperty('user_hash');
  });
});
