/** lookupLineType: Twilio Lookup's line type, mapped to what errands may call; anything else is unknown. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lookupLineType } from '../twilio-lookup.js';

const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubEnv('TWILIO_ACCOUNT_SID', 'AC_test');
  vi.stubEnv('TWILIO_AUTH_TOKEN', 'secret');
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

const answer = (body: unknown, ok = true): Response =>
  ({ ok, status: ok ? 200 : 404, json: async () => body }) as unknown as Response;

describe('lookupLineType', () => {
  it.each([
    ['landline', 'landline'],
    ['mobile', 'mobile'],
    ['fixedVoip', 'voip'],
    ['nonFixedVoip', 'voip'],
    ['tollFree', 'unknown'],
    [undefined, 'unknown'],
  ])('reads %s as %s, asking only for the line type', async (type, line) => {
    fetchMock.mockResolvedValue(answer({ line_type_intelligence: type ? { type } : null }));

    expect(await lookupLineType('+15550100101')).toBe(line);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      'https://lookups.twilio.com/v2/PhoneNumbers/%2B15550100101?Fields=line_type_intelligence'
    );
    expect((init.headers as Record<string, string>).Authorization).toBe(
      `Basic ${Buffer.from('AC_test:secret').toString('base64')}`
    );
  });

  it('says unknown when the lookup is refused or fails, and without credentials', async () => {
    fetchMock.mockResolvedValueOnce(answer({}, false));
    expect(await lookupLineType('+15550100101')).toBe('unknown');
    fetchMock.mockRejectedValueOnce(new Error('timeout'));
    expect(await lookupLineType('+15550100101')).toBe('unknown');
    vi.stubEnv('TWILIO_AUTH_TOKEN', '');
    expect(await lookupLineType('+15550100101')).toBe('unknown');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
