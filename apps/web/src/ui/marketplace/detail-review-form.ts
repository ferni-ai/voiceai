/**
 * Marketplace Detail Panel Review Form Handlers
 *
 * Interactive star rating selector, validation, and API submission for reviews.
 *
 * @module marketplace/detail-review-form
 */

import { t } from '../../i18n/index.js';
import { getAuthState, getFirebaseUid } from '../../services/firebase-auth.service.js';
import { apiPost } from '../../utils/api.js';
import { addTapListener } from '../../utils/ios-touch.js';
import { createLogger } from '../../utils/logger.js';
import { soundUI } from '../sound.ui.js';
import { toast } from '../whisper.ui.js';

const log = createLogger('Marketplace');

function updateStarDisplay(starBtns: NodeListOf<Element>, rating: number): void {
  starBtns.forEach((btn) => {
    const starBtn = btn as HTMLButtonElement;
    const btnRating = parseInt(starBtn.dataset.rating || '0', 10);
    const svg = starBtn.querySelector('svg');
    if (svg) {
      if (btnRating <= rating) {
        svg.setAttribute('fill', 'currentColor');
        starBtn.classList.add('selected');
      } else {
        svg.setAttribute('fill', 'none');
        starBtn.classList.remove('selected');
      }
    }
  });
}

function validateReviewForm(form: HTMLFormElement, submitBtn: HTMLButtonElement): void {
  const rating = parseInt(
    (form.querySelector('input[name="rating"]') as HTMLInputElement).value,
    10
  );
  const body = (form.querySelector('textarea[name="body"]') as HTMLTextAreaElement).value.trim();

  const isValid = rating >= 1 && rating <= 5 && body.length >= 10;
  submitBtn.disabled = !isValid;
}

async function submitReview(
  form: HTMLFormElement,
  agentId: string,
  submitBtn: HTMLButtonElement
): Promise<void> {
  const userId = getFirebaseUid();
  if (!userId) {
    toast.error(t('toasts.signInToLeaveAReview'));
    return;
  }

  const authState = getAuthState();
  const formData = new FormData(form);
  const rating = parseInt(formData.get('rating') as string, 10);
  const title = (formData.get('title') as string)?.trim() || undefined;
  const body = (formData.get('body') as string).trim();

  if (rating < 1 || rating > 5 || body.length < 10) {
    toast.warning(t('toasts.addARatingAndAtLeast10Characters'));
    return;
  }

  submitBtn.disabled = true;
  submitBtn.textContent = t('marketplace.reviews.submitting');

  try {
    const response = await apiPost<{ error?: string }>('/api/marketplace/reviews', {
      itemId: agentId,
      itemType: 'agent',
      userId,
      userName: authState.displayName || undefined,
      rating,
      title,
      body,
    });

    if (!response.ok) {
      throw new Error(response.error || 'Failed to submit review');
    }

    toast.success(t('toasts.thanksForYourReview'));
    soundUI.play('success');

    form.reset();
    const starBtns = form.querySelectorAll('.star-btn');
    updateStarDisplay(starBtns, 0);
    const charCount = form.querySelector<HTMLElement>('.char-count');
    if (charCount) charCount.textContent = '0/1000';

    log.info({ agentId, rating }, 'Review submitted successfully');
  } catch (err) {
    log.error({ error: err, agentId }, 'Failed to submit review');
    toast.error(t('toasts.couldNotSubmitReview'));
    submitBtn.disabled = false;
    submitBtn.textContent = t('marketplace.reviews.submit');
  }
}

/** Set up event listeners for the review form inside the agent detail panel. */
export function setupReviewFormListeners(panel: HTMLElement, agentId: string): void {
  const form = panel.querySelector<HTMLFormElement>('.review-form');
  if (!form) return;

  const starBtns = form.querySelectorAll('.star-btn');
  const ratingInput = form.querySelector('input[name="rating"]') as HTMLInputElement;
  const bodyInput = form.querySelector('textarea[name="body"]') as HTMLTextAreaElement;
  const charCount = form.querySelector('.char-count') as HTMLElement;
  const submitBtn = form.querySelector('.review-submit-btn') as HTMLButtonElement;

  let selectedRating = 0;

  starBtns.forEach((btn) => {
    const starBtn = btn as HTMLButtonElement;
    const rating = parseInt(starBtn.dataset.rating || '0', 10);

    starBtn.addEventListener('mouseenter', () => {
      updateStarDisplay(starBtns, rating);
    });

    starBtn.addEventListener('mouseleave', () => {
      updateStarDisplay(starBtns, selectedRating);
    });

    addTapListener(starBtn, () => {
      selectedRating = rating;
      ratingInput.value = String(rating);
      updateStarDisplay(starBtns, rating);
      validateReviewForm(form, submitBtn);
      soundUI.play('switch');
    });
  });

  bodyInput.addEventListener('input', () => {
    charCount.textContent = `${bodyInput.value.length}/1000`;
    validateReviewForm(form, submitBtn);
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    void submitReview(form, agentId, submitBtn);
  });
}
