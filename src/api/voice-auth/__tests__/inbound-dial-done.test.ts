/**
 * An inbound call's apology plays only when Ferni's SIP leg never connected. It used to sit
 * after <Dial>, so a caller still on the line heard "I wasn't able to connect" after every
 * normal goodbye.
 */
import { describe, expect, it } from 'vitest';

import {
  generateAttestedTwiml,
  inboundDialDoneTwiml,
  inboundDialTwiml,
} from '../attested-twiml.js';

const APOLOGY = "I wasn't able to connect";

describe('inbound dial TwiML', () => {
  it('nothing follows the dial; its action decides', () => {
    const twiml = inboundDialTwiml('+15555550100', 'sip:+15555550199@example.sip.livekit.cloud');
    expect(twiml).toContain('action="/api/voice/inbound/dial-done" method="POST"');
    expect(twiml).not.toContain(APOLOGY);
    expect(twiml.trim().endsWith('</Dial>\n</Response>')).toBe(true);
  });

  it('the attested dial uses the same TwiML', () => {
    const twiml = generateAttestedTwiml(
      { secret: 'fictional-secret', sipHost: 'example.sip.livekit.cloud' },
      { callSid: 'CA1', from: '+15555550100', to: '+15555550199' }
    );
    expect(twiml).toContain('action="/api/voice/inbound/dial-done"');
    expect(twiml).not.toContain(APOLOGY);
  });

  it.each(['completed', 'answered'])('a call that connected (%s) just hangs up', (status) => {
    const twiml = inboundDialDoneTwiml(status);
    expect(twiml).toContain('<Hangup/>');
    expect(twiml).not.toContain(APOLOGY);
  });

  it.each(['failed', 'busy', 'no-answer', 'canceled', undefined])(
    'a dial that never connected (%s) apologises, then hangs up',
    (status) => {
      expect(inboundDialDoneTwiml(status)).toMatch(
        new RegExp(`${APOLOGY}.*</Say>\\s*<Hangup/>`, 's')
      );
    }
  );
});
