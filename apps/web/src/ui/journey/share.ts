/**
 * Journey Sharing Helper
 *
 * Shares the user's journey summary card via native share, image download,
 * or clipboard text fallback.
 *
 * @module journey/share
 */

import { createLogger } from '../../utils/logger.js';
import { shareJourneySummaryCard } from '../milestone-card.ui.js';
import { toast } from '../whisper.ui.js';

const log = createLogger('JourneyUI');

function showShareConfirmation(message = 'Copied to clipboard'): void {
  toast.success(message);
}

/**
 * Share your journey with others.
 * Creates a beautiful visual card and shares via native share or download.
 */
export async function shareJourney(
  celebrated: number,
  total: number,
  streak: number,
  totalDays: number
): Promise<void> {
  const cardData = {
    celebrated,
    total,
    streak,
    daysTogether: totalDays,
  };

  try {
    const shared = await shareJourneySummaryCard(cardData);
    if (shared) {
      log.info('Journey card shared via native share');
    } else {
      showShareConfirmation('Image saved');
      log.info('Journey card downloaded');
    }
  } catch (err) {
    log.warn('Card share failed, falling back to text:', err);

    const messages = [
      `${celebrated}/${total} milestones`,
      streak > 1 ? `${streak} day streak` : '',
      totalDays > 0 ? `${totalDays} days together` : '',
    ].filter(Boolean);

    const shareText = `My journey with Ferni:\n${messages.join(' • ')}\n\nferni.ai`;

    try {
      await navigator.clipboard.writeText(shareText);
      showShareConfirmation('Copied to clipboard');
    } catch {
      log.warn('Could not copy to clipboard');
    }
  }
}
