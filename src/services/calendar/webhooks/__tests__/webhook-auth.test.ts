import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';

const mockOutlookDocs: Array<Record<string, unknown>> = [];
const mockGoogleDocs: Array<Record<string, unknown>> = [];
const mockDelete = vi.fn().mockResolvedValue(undefined);

const mockFirestore = {
  collectionGroup: vi.fn((name: string) => ({
    where: vi.fn((field: string, _op: string, value: string) => ({
      limit: vi.fn(() => ({
        get: vi.fn(async () => {
          const source = name === 'outlook_subscriptions' ? mockOutlookDocs : mockGoogleDocs;
          const matches = source.filter((d) => d[field] === value);
          return {
            empty: matches.length === 0,
            docs: matches.map((d) => ({
              data: () => d,
              ref: { delete: mockDelete },
            })),
          };
        }),
      })),
    })),
  })),
  collection: vi.fn(() => ({
    doc: vi.fn(() => ({
      set: vi.fn().mockResolvedValue(undefined),
      delete: mockDelete,
      get: vi.fn().mockResolvedValue({ exists: false }),
    })),
  })),
};

vi.mock('@google-cloud/firestore', () => ({
  Firestore: vi.fn(function () {
    return mockFirestore;
  }),
}));

const mockOutlookFetchEvents = vi.fn();
vi.mock('../../providers/outlook-provider.js', () => ({
  outlookCalendarProvider: {
    fetchEvents: (...args: unknown[]) => mockOutlookFetchEvents(...args),
    isConnected: vi.fn().mockResolvedValue(true),
  },
}));

const mockGoogleFetchEvents = vi.fn();
vi.mock('../../providers/google-provider.js', () => ({
  googleCalendarProvider: {
    fetchEvents: (...args: unknown[]) => mockGoogleFetchEvents(...args),
  },
}));

const mockImportEvents = vi.fn().mockResolvedValue(undefined);
vi.mock('../../unified-calendar-store.js', () => ({
  importEventsFromProvider: (...args: unknown[]) => mockImportEvents(...args),
}));

vi.mock('../../../superhuman/commitment-calendar-integration.js', () => ({
  onCalendarChange: vi.fn().mockResolvedValue([]),
}));

function makeRequest(options: {
  method?: string;
  url: string;
  headers?: Record<string, string>;
  chunks?: Array<Buffer | string>;
}): IncomingMessage {
  const stream = Readable.from(options.chunks ?? []);
  const req = stream as unknown as IncomingMessage;
  req.method = options.method ?? 'POST';
  req.url = options.url;
  req.headers = { host: 'app.ferni.ai', ...(options.headers ?? {}) };
  return req;
}

function makeResponse(): ServerResponse & {
  _status: number;
  _headers: Record<string, string | number | string[]>;
  _body: string;
} {
  const res = {
    _status: 200,
    _headers: {} as Record<string, string | number | string[]>,
    _body: '',
    writeHead(status: number, headers?: Record<string, string | number | string[]>) {
      this._status = status;
      if (headers) {
        for (const [k, v] of Object.entries(headers)) {
          this._headers[k.toLowerCase()] = v;
        }
      }
      return this;
    },
    end(chunk?: string | Buffer) {
      if (chunk !== undefined) {
        this._body += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
      }
      return this;
    },
  };
  return res as unknown as ServerResponse & {
    _status: number;
    _headers: Record<string, string | number | string[]>;
    _body: string;
  };
}

describe('Calendar webhook authentication & hardening (AD-09)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockOutlookDocs.length = 0;
    mockGoogleDocs.length = 0;
    mockOutlookFetchEvents.mockResolvedValue([
      { id: 'ev-1', title: 'Standup', startTime: new Date(), endTime: new Date(), isAllDay: false },
    ]);
    mockGoogleFetchEvents.mockResolvedValue([
      { id: 'ev-g1', title: 'Sync', startTime: new Date(), endTime: new Date(), isAllDay: false },
    ]);
  });

  describe('Outlook webhook clientState verification', () => {
    const validSubscription = {
      id: 'outlook_user-1_100',
      subscriptionId: 'sub-123',
      userId: 'user-1',
      resource: '/me/events',
      changeType: 'created,updated,deleted',
      expirationDateTime: new Date(Date.now() + 86_400_000).toISOString(),
      clientState: 'secret-client-state-abc123',
      createdAt: new Date().toISOString(),
    };

    const baseNotification = {
      subscriptionId: 'sub-123',
      subscriptionExpirationDateTime: validSubscription.expirationDateTime,
      changeType: 'updated' as const,
      resource: '/me/events/ev-1',
    };

    it('processes notification when clientState matches stored secret', async () => {
      mockOutlookDocs.push(validSubscription);
      const { handleWebhookNotification } = await import('../outlook-webhook.js');

      const result = await handleWebhookNotification({
        value: [{ ...baseNotification, clientState: 'secret-client-state-abc123' }],
      });

      expect(result).toEqual({ success: true, synced: 1 });
      expect(mockOutlookFetchEvents).toHaveBeenCalledTimes(1);
      expect(mockImportEvents).toHaveBeenCalledWith('user-1', 'outlook', expect.any(Array));
    });

    it('rejects notification when clientState is omitted', async () => {
      mockOutlookDocs.push(validSubscription);
      const { handleWebhookNotification } = await import('../outlook-webhook.js');

      const result = await handleWebhookNotification({
        value: [{ ...baseNotification }],
      });

      expect(result).toEqual({ success: false, synced: 0, unauthorized: true });
      expect(mockOutlookFetchEvents).not.toHaveBeenCalled();
    });

    it('rejects notification when clientState is empty string', async () => {
      mockOutlookDocs.push(validSubscription);
      const { handleWebhookNotification } = await import('../outlook-webhook.js');

      const result = await handleWebhookNotification({
        value: [{ ...baseNotification, clientState: '' }],
      });

      expect(result).toEqual({ success: false, synced: 0, unauthorized: true });
      expect(mockOutlookFetchEvents).not.toHaveBeenCalled();
    });

    it('rejects notification when clientState does not match (same length and different length)', async () => {
      mockOutlookDocs.push(validSubscription);
      const { handleWebhookNotification } = await import('../outlook-webhook.js');

      const sameLen = await handleWebhookNotification({
        value: [{ ...baseNotification, clientState: 'secret-client-state-abc124' }],
      });
      expect(sameLen).toEqual({ success: false, synced: 0, unauthorized: true });

      const diffLen = await handleWebhookNotification({
        value: [{ ...baseNotification, clientState: 'short' }],
      });
      expect(diffLen).toEqual({ success: false, synced: 0, unauthorized: true });
      expect(mockOutlookFetchEvents).not.toHaveBeenCalled();
    });

    it('fails closed when stored subscription has empty clientState', async () => {
      mockOutlookDocs.push({ ...validSubscription, clientState: '' });
      const { handleWebhookNotification } = await import('../outlook-webhook.js');

      const result = await handleWebhookNotification({
        value: [{ ...baseNotification, clientState: 'anything' }],
      });

      expect(result).toEqual({ success: false, synced: 0, unauthorized: true });
      expect(mockOutlookFetchEvents).not.toHaveBeenCalled();
    });
  });

  describe('Google webhook channelToken & resourceId verification', () => {
    const validChannel = {
      id: 'ferni_user-2_1000',
      resourceId: 'res-xyz-987',
      resourceUri: 'https://www.googleapis.com/calendar/v3/calendars/primary/events',
      expiration: Date.now() + 86_400_000,
      userId: 'user-2',
      calendarId: 'primary',
      token: 'goog-secret-token-deadbeef',
      createdAt: new Date().toISOString(),
    };

    it('syncs events when channelToken and resourceId both match', async () => {
      mockGoogleDocs.push(validChannel);
      const { handleWebhookNotification } = await import('../google-webhook.js');

      const result = await handleWebhookNotification({
        channelId: validChannel.id,
        resourceId: validChannel.resourceId,
        resourceState: 'exists',
        channelToken: validChannel.token,
      });

      expect(result).toEqual({ success: true, synced: 1 });
      expect(mockGoogleFetchEvents).toHaveBeenCalledTimes(1);
      expect(mockImportEvents).toHaveBeenCalledWith('user-2', 'google', expect.any(Array));
    });

    it('supports legacy channels without stored token by validating against userId', async () => {
      const { token: _unused, ...legacyChannel } = validChannel;
      mockGoogleDocs.push(legacyChannel);
      const { handleWebhookNotification } = await import('../google-webhook.js');

      const ok = await handleWebhookNotification({
        channelId: legacyChannel.id,
        resourceId: legacyChannel.resourceId,
        resourceState: 'sync',
        channelToken: legacyChannel.userId,
      });
      expect(ok).toEqual({ success: true });

      const bad = await handleWebhookNotification({
        channelId: legacyChannel.id,
        resourceId: legacyChannel.resourceId,
        resourceState: 'exists',
        channelToken: 'other-user',
      });
      expect(bad).toEqual({ success: false, reason: 'unauthorized' });
      expect(mockGoogleFetchEvents).not.toHaveBeenCalled();
    });

    it('rejects missing channelToken without syncing', async () => {
      mockGoogleDocs.push(validChannel);
      const { handleWebhookNotification } = await import('../google-webhook.js');

      const result = await handleWebhookNotification({
        channelId: validChannel.id,
        resourceId: validChannel.resourceId,
        resourceState: 'exists',
      });

      expect(result).toEqual({ success: false, reason: 'unauthorized' });
      expect(mockGoogleFetchEvents).not.toHaveBeenCalled();
    });

    it('rejects mismatched channelToken (including userId when channel.token is set)', async () => {
      mockGoogleDocs.push(validChannel);
      const { handleWebhookNotification } = await import('../google-webhook.js');

      const wrongToken = await handleWebhookNotification({
        channelId: validChannel.id,
        resourceId: validChannel.resourceId,
        resourceState: 'exists',
        channelToken: 'goog-secret-token-deadbeee',
      });
      expect(wrongToken).toEqual({ success: false, reason: 'unauthorized' });

      const userIdFallbackRejected = await handleWebhookNotification({
        channelId: validChannel.id,
        resourceId: validChannel.resourceId,
        resourceState: 'exists',
        channelToken: validChannel.userId,
      });
      expect(userIdFallbackRejected).toEqual({ success: false, reason: 'unauthorized' });
      expect(mockGoogleFetchEvents).not.toHaveBeenCalled();
    });

    it('rejects mismatched resourceId and does not delete channel on forged not_exists', async () => {
      mockGoogleDocs.push(validChannel);
      const { handleWebhookNotification } = await import('../google-webhook.js');

      const result = await handleWebhookNotification({
        channelId: validChannel.id,
        resourceId: 'res-xyz-988',
        resourceState: 'not_exists',
        channelToken: validChannel.token,
      });

      expect(result).toEqual({ success: false, reason: 'unauthorized' });
      expect(mockDelete).not.toHaveBeenCalled();
      expect(mockGoogleFetchEvents).not.toHaveBeenCalled();
    });
  });

  describe('HTTP route hardening (calendar-webhook-routes.ts)', () => {
    it('echoes valid Microsoft Graph validationToken as text/plain with nosniff', async () => {
      const { handleCalendarWebhookRoutes } =
        await import('../../../../api/calendar-webhook-routes.js');
      const token =
        'Validation: Testing client application reachability for subscription Request-Id: 12345678-1234-1234-1234-1234567890ab';
      const req = makeRequest({
        url: `/webhooks/calendar/outlook?validationToken=${encodeURIComponent(token)}`,
      });
      const res = makeResponse();

      const handled = await handleCalendarWebhookRoutes(req, res, '/webhooks/calendar/outlook');

      expect(handled).toBe(true);
      expect(res._status).toBe(200);
      expect(res._headers['content-type']).toBe('text/plain; charset=utf-8');
      expect(res._headers['x-content-type-options']).toBe('nosniff');
      expect(res._body).toBe(token);
    });

    it('rejects oversized or unsafe validationToken values with 400', async () => {
      const { handleCalendarWebhookRoutes } =
        await import('../../../../api/calendar-webhook-routes.js');

      for (const badToken of [
        'a'.repeat(1025),
        '<script>alert(1)</script>',
        'ok\r\nX-Inject: 1',
        '',
      ]) {
        const req = makeRequest({
          url: `/webhooks/calendar/outlook?validationToken=${encodeURIComponent(badToken)}`,
        });
        const res = makeResponse();
        await handleCalendarWebhookRoutes(req, res, '/webhooks/calendar/outlook');
        expect(res._status).toBe(400);
      }
    });

    it('returns 413 when streaming Outlook payload exceeds 1 MiB without buffering unbounded memory', async () => {
      const { handleCalendarWebhookRoutes } =
        await import('../../../../api/calendar-webhook-routes.js');
      const oneMiB = 1024 * 1024;

      const chunk = Buffer.alloc(300 * 1024, 'a');
      let chunksEmitted = 0;
      const stream = new Readable({
        read() {
          chunksEmitted++;
          if (chunksEmitted <= 20) {
            this.push(chunk);
          } else {
            this.push(null);
          }
        },
      });
      const req = stream as unknown as IncomingMessage;
      req.method = 'POST';
      req.url = '/webhooks/calendar/outlook';
      req.headers = { host: 'app.ferni.ai' };
      const res = makeResponse();

      await handleCalendarWebhookRoutes(req, res, '/webhooks/calendar/outlook');

      expect(res._status).toBe(413);
      expect(JSON.parse(res._body)).toEqual({ error: 'Payload Too Large', maxBytes: oneMiB });
      expect(chunksEmitted).toBeLessThan(10);
    });

    it('returns 413 immediately when declared Content-Length exceeds 1 MiB', async () => {
      const { handleCalendarWebhookRoutes } =
        await import('../../../../api/calendar-webhook-routes.js');
      const oneMiB = 1024 * 1024;
      const req = makeRequest({
        url: '/webhooks/calendar/outlook',
        headers: { 'content-length': String(oneMiB + 1) },
        chunks: ['{}'],
      });
      const res = makeResponse();

      await handleCalendarWebhookRoutes(req, res, '/webhooks/calendar/outlook');

      expect(res._status).toBe(413);
      expect(JSON.parse(res._body)).toEqual({ error: 'Payload Too Large', maxBytes: oneMiB });
    });

    it('returns 401 on spoofed Outlook webhook and 202 on valid Outlook webhook', async () => {
      const { handleCalendarWebhookRoutes } =
        await import('../../../../api/calendar-webhook-routes.js');
      mockOutlookDocs.push({
        id: 'outlook_user-1_1',
        subscriptionId: 'sub-http-1',
        userId: 'user-1',
        resource: '/me/events',
        changeType: 'updated',
        expirationDateTime: new Date(Date.now() + 86_400_000).toISOString(),
        clientState: 'valid-secret',
        createdAt: new Date().toISOString(),
      });

      const spoofReq = makeRequest({
        url: '/webhooks/calendar/outlook',
        chunks: [
          JSON.stringify({
            value: [
              { subscriptionId: 'sub-http-1', changeType: 'updated', resource: '/me/events' },
            ],
          }),
        ],
      });
      const spoofRes = makeResponse();
      await handleCalendarWebhookRoutes(spoofReq, spoofRes, '/webhooks/calendar/outlook');
      expect(spoofRes._status).toBe(401);

      const okReq = makeRequest({
        url: '/webhooks/calendar/outlook',
        chunks: [
          JSON.stringify({
            value: [
              {
                subscriptionId: 'sub-http-1',
                changeType: 'updated',
                resource: '/me/events',
                clientState: 'valid-secret',
              },
            ],
          }),
        ],
      });
      const okRes = makeResponse();
      await handleCalendarWebhookRoutes(okReq, okRes, '/webhooks/calendar/outlook');
      expect(okRes._status).toBe(202);
    });

    it('returns 401 on Google webhook missing or mismatched X-Goog-Channel-Token / X-Goog-Resource-ID', async () => {
      const { handleCalendarWebhookRoutes } =
        await import('../../../../api/calendar-webhook-routes.js');
      mockGoogleDocs.push({
        id: 'chan-http-1',
        resourceId: 'res-http-1',
        resourceUri: 'https://example.com',
        expiration: Date.now() + 86_400_000,
        userId: 'user-9',
        calendarId: 'primary',
        token: 'tok-http-secret',
        createdAt: new Date().toISOString(),
      });

      const missingTokenRes = makeResponse();
      await handleCalendarWebhookRoutes(
        makeRequest({
          url: '/webhooks/calendar/google',
          headers: {
            'x-goog-channel-id': 'chan-http-1',
            'x-goog-resource-id': 'res-http-1',
            'x-goog-resource-state': 'exists',
          },
        }),
        missingTokenRes,
        '/webhooks/calendar/google'
      );
      expect(missingTokenRes._status).toBe(401);

      const wrongResourceRes = makeResponse();
      await handleCalendarWebhookRoutes(
        makeRequest({
          url: '/webhooks/calendar/google',
          headers: {
            'x-goog-channel-id': 'chan-http-1',
            'x-goog-resource-id': 'wrong-res',
            'x-goog-resource-state': 'exists',
            'x-goog-channel-token': 'tok-http-secret',
          },
        }),
        wrongResourceRes,
        '/webhooks/calendar/google'
      );
      expect(wrongResourceRes._status).toBe(401);

      const validRes = makeResponse();
      await handleCalendarWebhookRoutes(
        makeRequest({
          url: '/webhooks/calendar/google',
          headers: {
            'x-goog-channel-id': 'chan-http-1',
            'x-goog-resource-id': 'res-http-1',
            'x-goog-resource-state': 'exists',
            'x-goog-channel-token': 'tok-http-secret',
          },
        }),
        validRes,
        '/webhooks/calendar/google'
      );
      expect(validRes._status).toBe(200);
    });
  });
});
