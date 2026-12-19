/**
 * GET /api/app-config/ios: nulls when unset or malformed (never blocks), the
 * configured minimum otherwise, public and cacheable for five minutes. Crisis
 * mode is on unless IOS_CRISIS_MODE is exactly "off".
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { appConfigIos, handleAppConfigIos, MESSAGE_MAX_CHARS } from '../app-config-ios.js';

describe('appConfigIos', () => {
  it('is null and null when nothing is set', () => {
    expect(appConfigIos({})).toEqual({ minimumBuild: null, message: null, crisisMode: true });
  });

  it('reads the minimum build and the message', () => {
    expect(
      appConfigIos({ IOS_MIN_BUILD: '1234', IOS_MIN_BUILD_MESSAGE: 'Please update.' })
    ).toEqual({ minimumBuild: 1234, message: 'Please update.', crisisMode: true });
    expect(appConfigIos({ IOS_MIN_BUILD: ' 57 ' }).minimumBuild).toBe(57);
    expect(appConfigIos({ IOS_MIN_BUILD: '2026121605' }).minimumBuild).toBe(2026121605);
  });

  it('reads dotted build numbers as canonical strings so .10 and .1 stay distinct', () => {
    expect(appConfigIos({ IOS_MIN_BUILD: '2026121605.35' }).minimumBuild).toBe('2026121605.35');
    expect(appConfigIos({ IOS_MIN_BUILD: ' 2026121605.10 ' }).minimumBuild).toBe('2026121605.10');
    expect(appConfigIos({ IOS_MIN_BUILD: '2026121605.05' }).minimumBuild).toBe('2026121605.5');
    expect(appConfigIos({ IOS_MIN_BUILD: '2026121605.0' }).minimumBuild).toBe('2026121605.0');
    expect(appConfigIos({ IOS_MIN_BUILD: '2026121605.35.1' }).minimumBuild).toBe('2026121605.35.1');
    expect(appConfigIos({ IOS_MIN_BUILD: '0.1' }).minimumBuild).toBe('0.1');
  });

  it.each([
    '',
    ' ',
    'abc',
    '-3',
    '+7',
    '1e3',
    '0x10',
    '12abc',
    '0',
    '00',
    '0.0',
    '0.0.0',
    '.5',
    '5.',
    '1..2',
    '1.2.3.4',
    '12345678901',
    '2026121605.12345678901',
    '1.-2',
    '1. 2',
    'NaN',
    'Infinity',
  ])('reads a malformed IOS_MIN_BUILD (%j) as null', (raw) =>
    expect(appConfigIos({ IOS_MIN_BUILD: raw }).minimumBuild).toBeNull()
  );

  it('keeps the message to one plain line, capped, and null when blank', () => {
    expect(appConfigIos({ IOS_MIN_BUILD_MESSAGE: 'a\n\tb\u0000c' }).message).toBe('a b c');
    expect(appConfigIos({ IOS_MIN_BUILD_MESSAGE: ' \n ' }).message).toBeNull();
    expect(appConfigIos({ IOS_MIN_BUILD_MESSAGE: 'x'.repeat(1000) }).message).toHaveLength(
      MESSAGE_MAX_CHARS
    );
  });

  it('a bad minimum does not take the message with it, and neither blocks the other', () => {
    expect(appConfigIos({ IOS_MIN_BUILD: 'soon', IOS_MIN_BUILD_MESSAGE: 'Hi' })).toEqual({
      minimumBuild: null,
      message: 'Hi',
      crisisMode: true,
    });
  });

  it('keeps crisis mode on when IOS_CRISIS_MODE is unset', () => {
    expect(appConfigIos({}).crisisMode).toBe(true);
  });

  it.each(['off', 'OFF ', ' Off\n'])('turns crisis mode off only for "off" (%j)', (raw) =>
    expect(appConfigIos({ IOS_CRISIS_MODE: raw }).crisisMode).toBe(false)
  );

  it.each(['on', 'false', '0', 'no', 'disabled', '', ' ', 'of', 'offf', 'o ff', 'garbage'])(
    'keeps crisis mode on for anything but "off" (%j)',
    (raw) => expect(appConfigIos({ IOS_CRISIS_MODE: raw }).crisisMode).toBe(true)
  );
});

describe('GET /api/app-config/ios', () => {
  let server: Server;
  let base = '';
  let env: Record<string, string | undefined> = {};
  beforeAll(async () => {
    server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (!handleAppConfigIos(req, res, url.pathname, env)) res.writeHead(404).end();
    });
    await new Promise<void>((r) => {
      server.listen(0, '127.0.0.1', r);
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(
    () =>
      new Promise<void>((r) => {
        server.close(() => r());
      })
  );
  beforeEach(() => {
    env = {};
  });

  it('answers nulls with no auth when unset', async () => {
    const res = await fetch(`${base}/api/app-config/ios`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/application\/json/);
    expect(await res.json()).toEqual({ minimumBuild: null, message: null, crisisMode: true });
  });

  it('answers the configured values', async () => {
    env = { IOS_MIN_BUILD: '42', IOS_MIN_BUILD_MESSAGE: 'A newer Ferni is out.' };
    const res = await fetch(`${base}/api/app-config/ios`);
    expect(await res.json()).toEqual({
      minimumBuild: 42,
      message: 'A newer Ferni is out.',
      crisisMode: true,
    });
  });

  it('answers dotted build stamps as JSON strings', async () => {
    env = { IOS_MIN_BUILD: '2026121605.35', IOS_MIN_BUILD_MESSAGE: 'Update available.' };
    const res = await fetch(`${base}/api/app-config/ios`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      minimumBuild: '2026121605.35',
      message: 'Update available.',
      crisisMode: true,
    });
  });

  it('answers crisisMode false when the switch is off', async () => {
    env = { IOS_CRISIS_MODE: 'off' };
    const res = await fetch(`${base}/api/app-config/ios`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ minimumBuild: null, message: null, crisisMode: false });
  });

  it('answers null, not an error, for a malformed minimum', async () => {
    env = { IOS_MIN_BUILD: 'twelve' };
    const res = await fetch(`${base}/api/app-config/ios`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ minimumBuild: null, message: null, crisisMode: true });
  });

  it('is cacheable for five minutes, publicly', async () => {
    const res = await fetch(`${base}/api/app-config/ios`);
    const cache = res.headers.get('cache-control') ?? '';
    expect(cache).toContain('public');
    expect(cache).toContain('max-age=300');
    expect(cache).toContain('s-maxage=300');
  });

  it('answers only GET on that path', async () => {
    expect((await fetch(`${base}/api/app-config/ios`, { method: 'POST' })).status).toBe(404);
    expect((await fetch(`${base}/api/app-config/android`)).status).toBe(404);
  });
});
