/**
 * Compatibility checks for Captions v2 + Call Room enabled together.
 *
 * When Call Room is on, `.engagement-triggers` is hidden during calls and
 * `.header` flex-grows to `.main`. Captions v2 must mount its toggle inside
 * `.controls` (visible only while connected) and keep its layout ceiling
 * anchored to `#coach`.
 *
 * @vitest-environment jsdom
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CALL_ROOM_STORAGE_KEY } from '@/config/call-room-flag.js';
import { PREFERENCE_KEYS } from '@/config/storage-keys.js';
import { setConnectionState } from '@/state/app.state.js';
import { captionsOn, mountCaptionsToggle } from '@/ui/captions/captions-toggle.js';

describe('captions toggle with call-room enabled', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    localStorage.removeItem(CALL_ROOM_STORAGE_KEY);
    localStorage.removeItem(PREFERENCE_KEYS.SHOW_TRANSCRIPTION);
    setConnectionState('disconnected');
  });

  afterEach(() => {
    document.body.innerHTML = '';
    localStorage.removeItem(CALL_ROOM_STORAGE_KEY);
    localStorage.removeItem(PREFERENCE_KEYS.SHOW_TRANSCRIPTION);
    setConnectionState('disconnected');
  });

  it('mounts into .controls instead of hidden .engagement-triggers and tracks connection state', () => {
    localStorage.setItem(CALL_ROOM_STORAGE_KEY, 'true');
    const triggers = document.createElement('div');
    triggers.className = 'engagement-triggers';
    const controls = document.createElement('div');
    controls.className = 'controls';
    document.body.append(triggers, controls);

    const onChange = vi.fn();
    mountCaptionsToggle(onChange);

    expect(triggers.querySelector('.ferni-captions-toggle')).toBeNull();
    const button = controls.querySelector<HTMLButtonElement>('.ferni-captions-toggle');
    expect(button).not.toBeNull();
    expect(button?.classList.contains('btn-mute')).toBe(true);
    expect(button?.hidden).toBe(true);
    expect(button?.style.display).toBe('none');

    setConnectionState('connected');
    expect(button?.hidden).toBe(false);
    expect(button?.style.display).toBe('');

    button?.click();
    expect(captionsOn()).toBe(true);
    expect(button?.getAttribute('aria-pressed')).toBe('true');
    expect(onChange).toHaveBeenCalledTimes(1);

    setConnectionState('disconnected');
    expect(button?.hidden).toBe(true);
    expect(button?.style.display).toBe('none');
  });
});
