/**
 * Caller recognition on the phone: the inbound call webhook
 * (api/voice-auth/attested-twiml.ts) signs the caller's number only when
 * PHONE_ATTEST_SECRET and LIVEKIT_SIP_HOST are both set, and the voice agent
 * verifies with the same secret. The production web server gets both as
 * Secret Manager mounts, never as plain env values (the repo is public).
 */
import { describe, expect, it } from 'vitest';
import { uiServerEnv, uiServerSecrets } from './ui-deploy-env.js';

const MOUNTS = {
  PHONE_ATTEST_SECRET: 'phone-attest-secret',
  LIVEKIT_SIP_HOST: 'livekit-sip-host',
} as const;

describe('phone attestation secrets on the production web server', () => {
  for (const [name, secret] of Object.entries(MOUNTS)) {
    it(`mounts ${name} from Secret Manager`, () => {
      expect(uiServerSecrets()).toContain(`${name}=${secret}:latest`);
    });

    it(`never sets ${name} as a plain env var`, () => {
      expect(uiServerEnv().filter((v) => v.startsWith(`${name}=`))).toEqual([]);
    });
  }
});
