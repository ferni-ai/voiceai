// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CONNECT_CHIP_TTL_MS,
  ConnectInviteChipController,
  dismissConnectInviteChip,
  parseConnectInviteMessage,
  renderConnectInviteChip,
} from '../../src/ui/connect-invite-chip.ui.js';

const VALID_INVITE = 'a'.repeat(43);

describe('in-call connect invite chip (#3331)', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    dismissConnectInviteChip();
  });

  it('validates 43-char base64url invites and rejects malformed or unsupported payloads', () => {
    expect(
      parseConnectInviteMessage({
        type: 'connect_invite',
        integration: 'calendar',
        invite: 'short',
      })
    ).toBeNull();
    expect(
      parseConnectInviteMessage({
        type: 'connect_invite',
        integration: 'unknown',
        invite: VALID_INVITE,
      })
    ).toBeNull();
    const offer = parseConnectInviteMessage({
      type: 'connect_invite',
      integration: 'calendar',
      invite: VALID_INVITE,
    });
    expect(offer?.label).toBe('Connect Google Calendar');
    expect(offer?.label).not.toMatch(/\bAI\b/i);
    expect(offer?.consentLine).not.toMatch(/\bAI\b/i);
  });

  it('stays hidden when flag is off, suppresses on crisis, allows max 1 per call, and expires at 30 min', () => {
    const ctrl = new ConnectInviteChipController();
    const t0 = 10_000;

    expect(
      ctrl.receive(
        { type: 'connect_invite', integration: 'calendar', invite: VALID_INVITE },
        { flagEnabled: false, hadCrisis: false, now: t0 }
      )
    ).toBeNull();

    expect(
      ctrl.receive(
        { type: 'connect_invite', integration: 'calendar', invite: VALID_INVITE },
        { flagEnabled: true, hadCrisis: true, now: t0 }
      )
    ).toBeNull();

    const first = ctrl.receive(
      { type: 'connect_invite', integration: 'calendar', invite: VALID_INVITE },
      { flagEnabled: true, hadCrisis: false, now: t0 }
    );
    expect(first?.invite).toBe(VALID_INVITE);

    // Second invite in same call is ignored.
    expect(
      ctrl.receive(
        { type: 'connect_invite', integration: 'calendar', invite: 'b'.repeat(43) },
        { flagEnabled: true, hadCrisis: false, now: t0 + 1000 }
      )
    ).toBeNull();

    // Expires at 30 minutes.
    expect(ctrl.expireIfNeeded(t0 + CONNECT_CHIP_TTL_MS)).toBe(true);
    expect(ctrl.offer).toBeNull();

    // Call reset allows a fresh chip; mid-offer crisis clears it.
    ctrl.resetForCall();
    expect(
      ctrl.receive(
        { type: 'connect_invite', integration: 'calendar', invite: VALID_INVITE },
        { flagEnabled: true, hadCrisis: false, now: t0 }
      )
    ).not.toBeNull();
    expect(
      ctrl.receive(
        { type: 'connect_invite', integration: 'calendar', invite: 'b'.repeat(43) },
        { flagEnabled: true, hadCrisis: true, now: t0 + 500 }
      )
    ).toBeNull();
    expect(ctrl.offer).toBeNull();
  });

  it('opens /connect#i=<invite> on tap and removes the chip immediately', () => {
    const ctrl = new ConnectInviteChipController();
    const t0 = 50_000;
    ctrl.receive(
      { type: 'connect_invite', integration: 'calendar', invite: VALID_INVITE },
      { flagEnabled: true, hadCrisis: false, now: t0 }
    );
    const openUrl = vi.fn();
    const chip = renderConnectInviteChip(ctrl, { openUrl, now: () => t0 + 1000 });
    expect(chip).not.toBeNull();
    const button = chip?.querySelector('button.ferni-connect-chip__action') as HTMLButtonElement;
    button.click();
    expect(openUrl).toHaveBeenCalledWith(`/connect#i=${VALID_INVITE}`);
    expect(ctrl.offer).toBeNull();
    expect(document.getElementById('ferni-connect-invite-chip')).toBeNull();
  });
});
