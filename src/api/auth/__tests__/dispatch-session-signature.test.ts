/**
 * #1212 Signed Dispatch Session Identity (`SIGNED_DISPATCH_IDENTITY`) tests.
 * Proves flag-off byte-identical parity and fail-closed 401 rejection of
 * forged/unsigned dispatch account claims when enabled.
 * Fictional fixtures only (Sam Rivera).
 */

import type { IncomingMessage, ServerResponse } from 'node:http';
import { describe, expect, it } from 'vitest';
import {
  enforceSignedDispatchMetadata,
  requireSignedDispatchIdentity,
  signDispatchMetadataPayload,
} from '../dispatch-session-signature.js';
import {
  trustedDeviceId,
  trustedFirebaseUid,
} from '../../../services/identity/signed-dispatch-identity.js';
import { signDispatch } from '../../../services/outreach/on-behalf-dispatch.js';

const SECRET = 'test-dispatch-signing-secret-sam-01';

function fakeHttp(headers: Record<string, string | undefined> = {}): {
  req: IncomingMessage;
  res: ServerResponse;
  status: () => number | undefined;
  body: () => string;
} {
  let code: number | undefined;
  let written = '';
  const req = { headers } as unknown as IncomingMessage;
  const res = {
    writeHead(statusCode: number) {
      code = statusCode;
      return res;
    },
    end(chunk?: string) {
      written = chunk ?? '';
      return res;
    },
  } as unknown as ServerResponse;
  return { req, res, status: () => code, body: () => written };
}

describe('#1212 Signed Dispatch Session Identity (SIGNED_DISPATCH_IDENTITY)', () => {
  it('preserves byte-identical flag-off parity when SIGNED_DISPATCH_IDENTITY is off', () => {
    const env = { SIGNED_DISPATCH_IDENTITY: 'off', DISPATCH_SIGNING_SECRET: SECRET };
    const meta = { persona_id: 'ferni', firebase_uid: 'uid-sam-1', device_id: 'dev-sam-1' };

    expect(signDispatchMetadataPayload(meta, 'room-sam-1', env)).toBe(JSON.stringify(meta));
    expect(enforceSignedDispatchMetadata(JSON.stringify(meta), { ...meta }, { env })).toEqual({
      ok: true,
      bypassed: true,
    });

    const http = fakeHttp({});
    expect(requireSignedDispatchIdentity(http.req, http.res, { env })).toEqual({
      ok: true,
      bypassed: true,
    });
    expect(http.status()).toBeUndefined();
    expect(trustedFirebaseUid(meta, SECRET, env)).toBe('uid-sam-1');
  });

  it('rejects unsigned and forged HTTP dispatch tokens with 401 fail-closed', () => {
    const env = { SIGNED_DISPATCH_IDENTITY: 'on', DISPATCH_SIGNING_SECRET: SECRET };

    // 1. Missing token
    const missing = fakeHttp({});
    const missingRes = requireSignedDispatchIdentity(missing.req, missing.res, {
      expectedSub: 'uid-sam-1',
      secrets: SECRET,
      env,
    });
    expect(missingRes.ok).toBe(false);
    expect(missing.status()).toBe(401);

    // 2. Forged signature (signed with attacker key)
    const forgedPayload = JSON.parse(
      signDispatchMetadataPayload({ firebase_uid: 'uid-sam-1' }, 'room-sam-1', {
        SIGNED_DISPATCH_IDENTITY: 'on',
        DISPATCH_SIGNING_SECRET: 'attacker-wrong-key',
      })
    ) as { dispatch_session_token: string };
    const forged = fakeHttp({ 'x-dispatch-session-token': forgedPayload.dispatch_session_token });
    const forgedRes = requireSignedDispatchIdentity(forged.req, forged.res, {
      expectedSub: 'uid-sam-1',
      secrets: SECRET,
      env,
    });
    expect(forgedRes.ok).toBe(false);
    expect(forged.status()).toBe(401);

    // 3. Subject mismatch (valid token for another user replayed for Sam)
    const otherPayload = JSON.parse(
      signDispatchMetadataPayload({ firebase_uid: 'uid-mia-2' }, 'room-mia-2', env)
    ) as { dispatch_session_token: string };
    const mismatch = fakeHttp({ 'x-dispatch-session-token': otherPayload.dispatch_session_token });
    const mismatchRes = requireSignedDispatchIdentity(mismatch.req, mismatch.res, {
      expectedSub: 'uid-sam-1',
      secrets: SECRET,
      env,
    });
    expect(mismatchRes.ok).toBe(false);
    expect(mismatch.status()).toBe(401);

    // 4. alg:none downgrade attack
    const noneHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString(
      'base64url'
    );
    const noneBody = Buffer.from(
      JSON.stringify({
        sub: 'uid-sam-1',
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 600,
      })
    ).toString('base64url');
    const algNone = fakeHttp({ 'x-dispatch-session-token': `${noneHeader}.${noneBody}.` });
    const algNoneRes = requireSignedDispatchIdentity(algNone.req, algNone.res, {
      expectedSub: 'uid-sam-1',
      secrets: SECRET,
      env,
    });
    expect(algNoneRes.ok).toBe(false);
    expect(algNone.status()).toBe(401);
  });

  it('accepts validly signed dispatch session token and strips forged job metadata claims', () => {
    const env = { SIGNED_DISPATCH_IDENTITY: 'on', DISPATCH_SIGNING_SECRET: SECRET };

    // Valid signed dispatch round-trip
    const signedRaw = signDispatchMetadataPayload(
      { persona_id: 'ferni', firebase_uid: 'uid-sam-1', device_id: 'dev-sam-1' },
      'room-sam-1',
      env
    );
    const parsedSigned = JSON.parse(signedRaw) as Record<string, unknown>;
    const validHttp = fakeHttp({
      'x-dispatch-session-token': String(parsedSigned.dispatch_session_token),
    });
    const httpRes = requireSignedDispatchIdentity(validHttp.req, validHttp.res, {
      expectedSub: 'uid-sam-1',
      secrets: SECRET,
      env,
    });
    expect(httpRes.ok).toBe(true);
    expect(validHttp.status()).toBeUndefined();

    const metaOk = enforceSignedDispatchMetadata(
      signedRaw,
      { ...parsedSigned },
      { secrets: SECRET, env }
    );
    expect(metaOk.ok).toBe(true);

    // Forged unsigned metadata must strip all account claims fail-closed
    const forgedMeta: Record<string, unknown> = {
      persona_id: 'ferni',
      firebase_uid: 'uid-sam-1',
      user_id: 'uid-sam-1',
      device_id: 'dev-sam-1',
      callerPhone: '+15555550142',
    };
    const metaFail = enforceSignedDispatchMetadata(JSON.stringify(forgedMeta), forgedMeta, {
      secrets: SECRET,
      env,
    });
    expect(metaFail.ok).toBe(false);
    expect(forgedMeta.firebase_uid).toBeUndefined();
    expect(forgedMeta.user_id).toBeUndefined();
    expect(forgedMeta.device_id).toBeUndefined();
    expect(forgedMeta.callerPhone).toBeUndefined();
    expect(forgedMeta.persona_id).toBe('ferni');
  });

  it('gates trustedFirebaseUid and trustedDeviceId behind signed dispatch when flag is on', () => {
    const env = { SIGNED_DISPATCH_IDENTITY: 'on', TRUST_UNSIGNED_DEVICE_ID: 'on' };
    const unsigned = { firebase_uid: 'uid-sam-1', device_id: 'dev-sam-1' };
    expect(trustedFirebaseUid(unsigned, SECRET, env)).toBeNull();
    expect(trustedDeviceId(unsigned, SECRET, env)).toBeNull();

    const signed = signDispatch(unsigned, SECRET);
    expect(trustedFirebaseUid(signed, SECRET, env)).toBe('uid-sam-1');
    expect(trustedDeviceId(signed, SECRET, env)).toBe('dev-sam-1');
  });
});
