// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onCallEnded } from '../../src/app/call-end.js';
import { handleDataMessage } from '../../src/app/data-message-handlers.js';
import {
  clearConnectInviteOnCallEnd,
  CONNECT_CHIP_TTL_MS,
  ConnectInviteChipController,
  dismissConnectInviteChip,
  handleConnectInviteMessage,
  parseConnectInviteMessage,
  renderConnectInviteChip,
} from '../../src/ui/connect-invite-chip.ui.js';
import { holdCrisisFace, releaseCrisisFace } from '../../src/ui/face/crisis-face-hold.js';

const VALID_INVITE = 'a'.repeat(43);

describe('in-call connect invite chip (#3331)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.unstubAllEnvs();
    document.body.innerHTML = '';
    releaseCrisisFace();
    clearConnectInviteOnCallEnd();
  });

  afterEach(() => {
    clearConnectInviteOnCallEnd();
    releaseCrisisFace();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it('stays inert when VITE_CONNECT_CHIP is unset (flag off by default) through handleDataMessage and handleConnectInviteMessage', () => {
    handleDataMessage({
      type: 'connect_invite',
      integration: 'calendar',
      invite: VALID_INVITE,
    });
    expect(document.getElementById('ferni-connect-invite-chip')).toBeNull();

    handleConnectInviteMessage({
      type: 'connect_invite',
      integration: 'calendar',
      invite: VALID_INVITE,
    });
    expect(document.getElementById('ferni-connect-invite-chip')).toBeNull();
  });

  it('validates 43-char base64url invites, rejects unsupported payloads, and screens D2 labels', () => {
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
      label: 'AI Calendar Assistant',
    });
    expect(offer?.label).toBe('Connect Google Calendar');
    expect(offer?.label).not.toMatch(/\bAI\b/i);
    expect(offer?.consentLine).not.toMatch(/\bAI\b/i);
  });

  it('auto-expires visible chip at 30 minutes and opens /connect#i=<invite> on tap', () => {
    const ctrl = new ConnectInviteChipController();
    const t0 = 50_000;
    vi.setSystemTime(t0);
    ctrl.receive(
      { type: 'connect_invite', integration: 'calendar', invite: VALID_INVITE },
      { flagEnabled: true, hadCrisis: false, now: t0 }
    );
    renderConnectInviteChip(ctrl);
    expect(document.getElementById('ferni-connect-invite-chip')).not.toBeNull();

    // Auto-expires after 30 minutes without tapping.
    vi.advanceTimersByTime(CONNECT_CHIP_TTL_MS);
    expect(document.getElementById('ferni-connect-invite-chip')).toBeNull();
    expect(ctrl.offer).toBeNull();

    // New call -> tap opens fragment URL and removes chip immediately.
    ctrl.resetForCall();
    const t1 = t0 + CONNECT_CHIP_TTL_MS + 1000;
    vi.setSystemTime(t1);
    ctrl.receive(
      { type: 'connect_invite', integration: 'calendar', invite: VALID_INVITE },
      { flagEnabled: true, hadCrisis: false, now: t1 }
    );
    const openUrl = vi.fn();
    const chip = renderConnectInviteChip(ctrl, { openUrl });
    const button = chip?.querySelector('button.ferni-connect-chip__action') as HTMLButtonElement;
    button.click();
    expect(openUrl).toHaveBeenCalledWith(`/connect#i=${VALID_INVITE}`);
    expect(ctrl.offer).toBeNull();
    expect(document.getElementById('ferni-connect-invite-chip')).toBeNull();
  });

  it('runtime wiring: suppresses on crisis-before-invite, dismisses on mid-offer crisis, and resets on onCallEnded', () => {
    vi.stubEnv('VITE_CONNECT_CHIP', 'true');

    // 1. Crisis-before-invite suppresses chip completely.
    holdCrisisFace();
    handleConnectInviteMessage({
      type: 'connect_invite',
      integration: 'calendar',
      invite: VALID_INVITE,
    });
    expect(document.getElementById('ferni-connect-invite-chip')).toBeNull();

    // 2. Call end clears crisis + resets per-call limit so the next call can show a chip.
    onCallEnded();
    handleDataMessage({
      type: 'connect_invite',
      integration: 'calendar',
      invite: VALID_INVITE,
    });
    expect(document.getElementById('ferni-connect-invite-chip')).not.toBeNull();

    // 3. Mid-offer crisis hold immediately removes the chip and stays sticky for the rest of the call.
    holdCrisisFace();
    expect(document.getElementById('ferni-connect-invite-chip')).toBeNull();
    handleConnectInviteMessage({
      type: 'connect_invite',
      integration: 'calendar',
      invite: 'b'.repeat(43),
    });
    expect(document.getElementById('ferni-connect-invite-chip')).toBeNull();

    // 4. Call end removes any active chip on hang-up.
    onCallEnded();
    handleConnectInviteMessage({
      type: 'connect_invite',
      integration: 'calendar',
      invite: 'c'.repeat(43),
    });
    expect(document.getElementById('ferni-connect-invite-chip')).not.toBeNull();
    onCallEnded();
    expect(document.getElementById('ferni-connect-invite-chip')).toBeNull();
    dismissConnectInviteChip();
  });
});
