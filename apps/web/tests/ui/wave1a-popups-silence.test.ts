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
import {
  disposeProactiveOutreachUI,
  initProactiveOutreachUI,
  showOutreach,
} from '../../src/ui/proactive-outreach.ui.js';
import {
  destroyFeatureHints,
  initFeatureHints,
  registerHint,
  resetDismissedHints,
} from '../../src/ui/feature-hints.ui.js';
import {
  resetSession as resetCrossTeamSession,
  setEnabled as setCrossTeamEnabled,
  showCrossTeamNotification,
} from '../../src/services/cross-team-notifications.service.js';
import { setConnectionState } from '../../src/state/app.state.js';
import { connectionService } from '../../src/services/connection.service.js';

describe('Wave 1A recurring-popup silence & auto-dismiss guarantees', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    document.body.innerHTML = '';
    setConnectionState('disconnected');
    modalCoordinator.setConversationActive(false);
  });

  afterEach(() => {
    cleanupSpeakerChangeIndicator();
    resetMemoryFeedbackManager();
    disposeProactiveOutreachUI();
    destroyFeatureHints();
    resetDismissedHints();
    setCrossTeamEnabled(true);
    resetCrossTeamSession();
    setConnectionState('disconnected');
    modalCoordinator.setConversationActive(false);
    localStorage.clear();
    document.body.innerHTML = '';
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

  it('disables speaker_changed buttons and ignores double-submit while reply is in flight', async () => {
    let resolvePublish!: () => void;
    const publishData = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolvePublish = resolve;
        })
    );
    vi.spyOn(connectionService, 'getRoom').mockReturnValue({
      localParticipant: { publishData },
    } as unknown as ReturnType<typeof connectionService.getRoom>);

    initSpeakerChangeIndicator();
    showSpeakerCheck();
    const yesBtn = document.querySelector<HTMLButtonElement>('[data-action="yes"]');
    const newBtn = document.querySelector<HTMLButtonElement>('[data-action="new"]');
    expect(yesBtn).not.toBeNull();
    expect(newBtn).not.toBeNull();

    yesBtn!.click();
    yesBtn!.click();
    newBtn!.click();

    expect(yesBtn!.disabled).toBe(true);
    expect(newBtn!.disabled).toBe(true);
    expect(publishData).toHaveBeenCalledTimes(1);

    resolvePublish();
    await Promise.resolve();
    await Promise.resolve();
  });

  it('remembers "Not now" on location prompt and suppresses repeat prompts during cooldown', async () => {
    const promise = showLocationPrompt('weather');
    const notNowBtn = document.querySelector<HTMLButtonElement>('[data-action="not-now"]');
    expect(notNowBtn).not.toBeNull();
    notNowBtn!.click();
    const first = await promise;
    expect(first).toEqual({ allowed: false, rememberChoice: true });
    expect(localStorage.getItem('ferni_location_prompt_dismissed_at')).not.toBeNull();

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

  it('proactive-outreach does not register a duplicate ferni:data-message listener on init', () => {
    const shownEvents: CustomEvent[] = [];
    const onShown = (e: Event): void => {
      shownEvents.push(e as CustomEvent);
    };
    document.addEventListener('ferni:proactive-outreach', onShown);
    try {
      initProactiveOutreachUI();
      document.dispatchEvent(
        new CustomEvent('ferni:data-message', {
          detail: { type: 'proactive_outreach', id: 'o-1', message: 'Checking in' },
        })
      );
      expect(shownEvents).toHaveLength(0);

      showOutreach({ id: 'o-1', type: 'thinking_of_you', message: 'Checking in' });
      expect(shownEvents).toHaveLength(1);
    } finally {
      document.removeEventListener('ferni:proactive-outreach', onShown);
    }
  });

  it('feature-hints pendingHints dedup prevents scheduling duplicate delayed hints across poll cycles', () => {
    const prevAnimate = HTMLElement.prototype.animate;
    HTMLElement.prototype.animate = vi.fn(() => {
      const anim = { onfinish: null as (() => void) | null, cancel: vi.fn() };
      queueMicrotask(() => anim.onfinish?.());
      return anim as unknown as Animation;
    });
    try {
      vi.spyOn(modalCoordinator, 'hasMinimumConversations').mockReturnValue(true);
      const requestHintSpy = vi
        .spyOn(modalCoordinator, 'requestHint')
        .mockImplementation((_id, show) => {
          show();
          return true;
        });
      const target = document.createElement('button');
      target.className = 'wave1a-hint-target';
      target.getBoundingClientRect = () =>
        ({ width: 40, height: 40, top: 10, left: 10, right: 50, bottom: 50, x: 10, y: 10, toJSON: () => ({}) }) as DOMRect;
      document.body.appendChild(target);

      registerHint({
        id: 'wave1a-delayed-dedup',
        type: 'tooltip',
        targetSelector: '.wave1a-hint-target',
        title: 'Delayed hint',
        message: 'Only scheduled once',
        showOnce: true,
        showAfterDelay: 5000,
        priority: 10,
      });

      initFeatureHints();
      // Poll fires at 1s (schedules 5s timer), then 2s and 4s (must skip while pending), then displays once at 6s
      vi.advanceTimersByTime(10_000);
      expect(requestHintSpy).toHaveBeenCalledTimes(1);
      expect(document.querySelectorAll('.feature-hint[data-hint-id="wave1a-delayed-dedup"]')).toHaveLength(1);
      destroyFeatureHints();
    } finally {
      HTMLElement.prototype.animate = prevAnimate;
    }
  });

  it('cross-team-notifications enforces active-call deferral, 10-min cooldown, and max 2 per session', () => {
    initProactiveOutreachUI();
    setCrossTeamEnabled(true);
    resetCrossTeamSession();
    const baseInsight = {
      id: 'ct-1',
      type: 'celebration' as const,
      sourcePersona: 'fern',
      targetPersona: 'fern',
      message: 'Milestone reached',
      priority: 'high' as const,
      timestamp: new Date().toISOString(),
    };

    // Active call -> deferred
    setConnectionState('connected');
    expect(showCrossTeamNotification(baseInsight)).toBe(false);

    // Disconnected -> first allowed
    setConnectionState('disconnected');
    expect(showCrossTeamNotification(baseInsight)).toBe(true);

    // Within 10-minute cooldown -> blocked
    vi.advanceTimersByTime(5 * 60_000);
    expect(showCrossTeamNotification({ ...baseInsight, id: 'ct-2' })).toBe(false);

    // Past 10-minute cooldown -> second allowed
    vi.advanceTimersByTime(5 * 60_000 + 1);
    expect(showCrossTeamNotification({ ...baseInsight, id: 'ct-2' })).toBe(true);

    // Third in same session -> blocked by maxPerSession=2 even past cooldown
    vi.advanceTimersByTime(20 * 60_000);
    expect(showCrossTeamNotification({ ...baseInsight, id: 'ct-3' })).toBe(false);
  });
});
