/**
 * Pages served by the UI server may use passkeys (WebAuthn) for their own
 * origin, and nothing else the policy shuts off is opened up.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setApiSecurityHeaders, setRequestSecurityHeaders } from '../../shared/security-headers.js';

/** The Permissions-Policy entries `send` sets. */
function policyFrom(send: (res: ServerResponse) => void): string[] {
  const headers = new Map<string, string>();
  send({
    setHeader: (k: string, v: string) => void headers.set(k, v),
  } as unknown as ServerResponse);
  return (headers.get('Permissions-Policy') ?? '').split(', ');
}

const pagePolicy = (host?: string): string[] =>
  policyFrom((res) =>
    setRequestSecurityHeaders({ url: '/', headers: { host } } as IncomingMessage, res)
  );

describe('Permissions-Policy', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('allows passkeys for this origin only, and keeps camera and payment off', () => {
    const policy = pagePolicy();
    expect(policy).toContain('publickey-credentials-get=(self)');
    expect(policy).toContain('publickey-credentials-create=(self)');
    expect(policy).toContain('camera=()');
    expect(policy).toContain('display-capture=()');
    expect(policy).toContain('payment=()');
  });

  it('lets the dev host app pages open the camera and share a screen (Show Ferni)', () => {
    vi.stubEnv('DEPLOY_ENV', 'dev');
    const policy = pagePolicy();
    expect(policy).toContain('camera=(self)');
    expect(policy).toContain('display-capture=(self)');
    expect(policy).not.toContain('camera=()');
    expect(policy).not.toContain('display-capture=()');
    expect(policy).toContain('payment=()');
  });

  it('keeps them off on the dev host for custom sites and API answers, and in production', () => {
    vi.stubEnv('DEPLOY_ENV', 'dev');
    expect(pagePolicy('joel-dickson.ferni.ai')).toContain('camera=()');
    expect(policyFrom(setApiSecurityHeaders)).toContain('camera=()');
    vi.stubEnv('DEPLOY_ENV', 'production');
    expect(pagePolicy()).toContain('camera=()');
  });
});
