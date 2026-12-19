import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cleanupSpeakerChangeIndicator,
  getSpeakerIndicatorState,
  initSpeakerChangeIndicator,
  showSpeakerCheck,
} from '../../src/ui/speaker-change-indicator.ui.js';
import {
  requestLocationWithWarmPrompt,
  showLocationPrompt,
} from '../../src/ui/location-prompt.ui.js';
import { modalCoordinator } from '../../src/services/modal-coordinator.service.js';
import { resetMemoryFeedbackManager, showMemoryFeedback } from '../../src/ui/memory-feedback.ui.js';

describe('Wave 1A recurring-popup silence & auto-dismiss guarantees', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    modalCoordinator.setConversationActive(false);
  });

  afterEach(() => {
    cleanupSpeakerChangeIndicator();
    resetMemoryFeedbackManager();
    modalCoordinator.setConversationActive(false);
    localStorage.clear();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('auto-dismisses the speaker_changed pill after 15 s instead of staying pinned forever', () => {
    initSpeakerChangeIndicator();
    showSpeakerCheck();
    expect(getSpeakerIndicatorState()).toBe('speaker_changed');

    vi.advanceTimersByTime(14_999);
    expect(getSpeakerIndicatorState()).toBe('speaker_changed');

    vi.advanceTimersByTime(2);
    expect(getSpeakerIndicatorState()).toBe('hidden');
  });

  it('remembers "Not now" on location prompt and suppresses repeat prompts during cooldown', async () => {
    const promise = showLocationPrompt('weather');
    const notNowBtn = document.querySelector<HTMLButtonElement>('[data-action="not-now"]');
    expect(notNowBtn).not.toBeNull();
    notNowBtn!.click();
    const first = await promise;
    expect(first).toEqual({ allowed: false, rememberChoice: true });
    expect(localStorage.getItem('ferni_location_prompt_dismissed_at')).not.toBeNull();

    // Advance past hide animation and ensure a follow-up request is suppressed silently
    vi.advanceTimersByTime(500);
    const second = await requestLocationWithWarmPrompt('weather');
    expect(second).toEqual({ success: false });
    expect(document.querySelector('.ferni-location-prompt-overlay')).toBeNull();
  });

  it('suppresses memory-feedback prompts during an active voice conversation', () => {
    modalCoordinator.setConversationActive(true);
    showMemoryFeedback({ memoryId: 'mem-1', memoryContent: 'Loves hiking', userId: 'u-1' });
    vi.advanceTimersByTime(100);
    expect(document.querySelector('.memory-feedback')).toBeNull();
  });
});
