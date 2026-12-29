import { describe, expect, it } from 'vitest';
import { codeFrom, credentialsFor, readClientFile } from '../authorize-reply-mailbox.js';

const CLIENT = { clientId: 'id.example', clientSecret: 'fake-client-value' };
const BOX = 'replies@ferni.example';

describe('readClientFile', () => {
  it('reads a Desktop app client', () => {
    const file = { installed: { client_id: CLIENT.clientId, client_secret: CLIENT.clientSecret } };
    expect(readClientFile(JSON.stringify(file))).toEqual(CLIENT);
  });

  it('refuses a web client', () => {
    expect(() => readClientFile('{"web":{"client_id":"a","client_secret":"b"}}')).toThrow(
      'Desktop app'
    );
  });
});

describe('codeFrom', () => {
  it('takes the code only from a redirect carrying our state', () => {
    expect(codeFrom('/?state=s1&code=c1', 's1')).toBe('c1');
    expect(codeFrom('/?state=other&code=c1', 's1')).toBeUndefined();
    expect(codeFrom('/?code=c1', 's1')).toBeUndefined();
    expect(codeFrom('/favicon.ico', 's1')).toBeUndefined();
  });

  it('a refusal from Google ends the wait', () => {
    expect(() => codeFrom('/?state=s1&error=access_denied', 's1')).toThrow('access_denied');
  });
});

describe('credentialsFor', () => {
  it('the mailbox itself, in any case: the JSON the mail reader expects', () => {
    expect(JSON.parse(credentialsFor(CLIENT, 'fake-grant', 'Replies@Ferni.example', BOX))).toEqual({
      client_id: CLIENT.clientId,
      client_secret: CLIENT.clientSecret,
      refresh_token: 'fake-grant',
    });
  });

  it('another account: nothing, and its address is not repeated', () => {
    const signIn = () => credentialsFor(CLIENT, 'fake-grant', 'riley@ferni.example', BOX);
    expect(signIn).toThrow('Nothing was saved');
    expect(signIn).not.toThrow('riley');
  });

  it('no lasting grant: nothing', () => {
    expect(() => credentialsFor(CLIENT, undefined, BOX, BOX)).toThrow('no lasting sign-in');
  });
});
