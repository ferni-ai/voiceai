/**
 * Avatar Feedback Drop Zone & Eating Animation
 *
 * Drag-and-drop removal interaction where the avatar opens into a donut
 * and "eats" the dropped agent.
 *
 * @module avatar-feedback/eating
 */

import { feedbackLog, feedbackState, getAvatarFeedbackTokens } from './state.js';
import { whisperStatus } from './whisper.js';

function startHungryAnimation(): void {
  if (!feedbackState.avatar || !feedbackState.avatarRing) return;
  const tokens = getAvatarFeedbackTokens();

  feedbackState.avatar.animate(
    [
      { transform: 'scale(1)', boxShadow: tokens.shadowDonutClosed },
      { transform: 'scale(1.2)', boxShadow: tokens.shadowDonutOpen },
    ],
    {
      duration: 300,
      easing: tokens.easingSpring,
      fill: 'forwards',
    }
  );

  feedbackState.avatarRing.animate(
    [
      { transform: 'scale(1)', opacity: '0.3' },
      { transform: 'scale(1.15)', opacity: '0.8' },
    ],
    {
      duration: 300,
      easing: 'ease-out',
      fill: 'forwards',
    }
  );
}

function cancelHungryAnimation(): void {
  feedbackState.avatarContainer?.classList.remove('avatar-hungry');
  const tokens = getAvatarFeedbackTokens();

  if (feedbackState.avatar) {
    feedbackState.avatar.classList.remove('avatar-anticipating');
    feedbackState.avatar.animate(
      [
        { transform: 'scale(1.2)', boxShadow: tokens.shadowDonutOpen },
        { transform: 'scale(1)', boxShadow: tokens.shadowDonutClosed },
      ],
      {
        duration: 200,
        easing: 'ease-out',
        fill: 'forwards',
      }
    );
  }

  if (feedbackState.avatarRing) {
    feedbackState.avatarRing.animate(
      [
        { transform: 'scale(1.15)', opacity: '0.8' },
        { transform: 'scale(1)', opacity: '0.3' },
      ],
      {
        duration: 200,
        easing: 'ease-out',
        fill: 'forwards',
      }
    );
  }
}

async function playEatingAnimation(getNomNomText: () => string): Promise<void> {
  if (
    !feedbackState.avatar ||
    !feedbackState.avatarContainer ||
    !feedbackState.avatarRing ||
    feedbackState.isEating
  ) {
    return;
  }

  const tokens = getAvatarFeedbackTokens();
  feedbackState.isEating = true;
  feedbackState.avatar.classList.remove('avatar-anticipating');
  feedbackState.avatarContainer.classList.add('avatar-eating');

  // Phase 1: Quick close of the donut hole (gulp!)
  await feedbackState.avatar.animate(
    [
      { transform: 'scale(1.2)', boxShadow: tokens.shadowDonutOpen },
      { transform: 'scale(1.25)', boxShadow: tokens.shadowDonutClosed },
    ],
    {
      duration: 150,
      easing: 'ease-in',
      fill: 'forwards',
    }
  ).finished;

  // Phase 2: Digest - gentle pulse outward then settle
  await feedbackState.avatar.animate(
    [
      { transform: 'scale(1.25)' },
      { transform: 'scale(1.1)' },
      { transform: 'scale(1.15)' },
      { transform: 'scale(1)' },
    ],
    {
      duration: 400,
      easing: tokens.easingSpring,
      fill: 'forwards',
    }
  ).finished;

  // Ring settles back
  feedbackState.avatarRing.animate(
    [
      { transform: 'scale(1.15)', opacity: '0.8' },
      { transform: 'scale(1)', opacity: '0.3' },
    ],
    {
      duration: 300,
      easing: 'ease-out',
      fill: 'forwards',
    }
  );

  // Phase 3: Satisfied little bounce
  await feedbackState.avatar.animate(
    [
      { transform: 'scale(1)' },
      { transform: 'scale(1.05)' },
      { transform: 'scale(0.98)' },
      { transform: 'scale(1)' },
    ],
    {
      duration: 250,
      easing: 'ease-in-out',
      fill: 'forwards',
    }
  ).finished;

  feedbackState.avatar.style.transform = 'scale(1)';
  feedbackState.avatar.style.boxShadow = '';

  feedbackState.avatarContainer.classList.remove('avatar-eating');
  feedbackState.isEating = false;

  whisperStatus(getNomNomText(), 'success', 1500);
}

/**
 * Setup the avatar as a drop zone for agent "eating".
 */
export function setupAvatarDropZoneWithCopy(
  onAgentDropped: (agentId: string) => void,
  getNomNomText: () => string
): void {
  feedbackState.dropZoneElement = document.getElementById('coach');
  if (!feedbackState.dropZoneElement) {
    feedbackLog.warn('🍴 Drop zone element #coach not found');
    return;
  }

  feedbackState.avatar ??= document.getElementById('coachAvatar');
  feedbackState.avatarContainer ??= document.getElementById('coach');
  feedbackState.avatarRing ??= document.getElementById('avatarRing');

  feedbackState.dropZoneElement.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!feedbackState.isEating && feedbackState.avatarContainer) {
      feedbackState.avatarContainer.classList.add('avatar-hungry');
      if (feedbackState.avatar && !feedbackState.avatar.classList.contains('avatar-anticipating')) {
        feedbackState.avatar.classList.add('avatar-anticipating');
        startHungryAnimation();
      }
    }
  });

  feedbackState.dropZoneElement.addEventListener('dragleave', (e) => {
    const relatedTarget = e.relatedTarget as Node | null;
    if (relatedTarget && feedbackState.dropZoneElement?.contains(relatedTarget)) return;

    e.preventDefault();
    cancelHungryAnimation();
  });

  feedbackState.dropZoneElement.addEventListener('drop', (e) => {
    e.preventDefault();
    e.stopPropagation();

    const agentId = e.dataTransfer?.getData('text/plain');
    cancelHungryAnimation();

    if (!agentId || feedbackState.isEating) return;

    void (async () => {
      await playEatingAnimation(getNomNomText);
      onAgentDropped(agentId);
    })();
  });

  feedbackLog.debug('🍴 Avatar drop zone initialized');
}

/**
 * Check if avatar is currently eating
 */
export function isAvatarEating(): boolean {
  return feedbackState.isEating;
}
