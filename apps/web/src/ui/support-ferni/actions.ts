/**
 * Support Ferni Payment & Tip Actions
 *
 * Handles tier upgrade checkout, one-time seed contributions, tip amount
 * selection, and button loading state updates.
 *
 * @module support-ferni/actions
 */

import { t } from '../../i18n/index.js';
import { payForSeed, seedPaymentFailureMessage } from '../../services/seed-payment.js';
import { appState } from '../../state/app.state.js';
import { apiPost } from '../../utils/api.js';
import { billingErrorMessage } from '../../utils/billing.js';
import { createLogger } from '../../utils/logger.js';
import { collectCardPayment } from '../seed-payment-form.ui.js';
import { toast } from '../whisper.ui.js';

const log = createLogger('SupportFerniUI');

export function selectSupportTipAmount(
  container: HTMLElement,
  amount: number,
  isCustom = false
): number {
  container.querySelectorAll('.support-ferni-tip-btn').forEach((btn) => {
    const btnAmount = parseInt((btn as HTMLElement).dataset.tipAmount ?? '0', 10);
    btn.classList.toggle('support-ferni-tip-btn--selected', btnAmount === amount && !isCustom);
  });

  if (!isCustom) {
    const customInput = container.querySelector('.support-ferni-tip-custom') as HTMLInputElement;
    if (customInput) customInput.value = '';
  }

  const plantBtn = container.querySelector('[data-action="plant-seed"]') as HTMLButtonElement;
  if (plantBtn) {
    plantBtn.disabled = amount <= 0;
  }

  return amount;
}

export function updateSupportLoadingState(
  overlay: HTMLElement | null,
  loading: boolean,
  selectedTipAmount: number
): void {
  const plantBtn = overlay?.querySelector('[data-action="plant-seed"]');
  const upgradeButtons = overlay?.querySelectorAll('[data-upgrade-tier]');

  if (loading) {
    plantBtn?.setAttribute('disabled', 'true');
    upgradeButtons?.forEach((btn) => btn.setAttribute('disabled', 'true'));
  } else {
    if (selectedTipAmount > 0) {
      plantBtn?.removeAttribute('disabled');
    }
    upgradeButtons?.forEach((btn) => btn.removeAttribute('disabled'));
  }
}

export async function handleSupportUpgrade(
  tier: string,
  setLoading: (loading: boolean) => void
): Promise<void> {
  const deviceId = appState.getState().deviceId;
  if (!deviceId) {
    toast.error(t('support.errorTryAgain'));
    return;
  }

  setLoading(true);

  try {
    const response = await apiPost<{ url?: string }>('/subscription/checkout', {
      tier,
      successUrl: window.location.origin + '?upgrade=success&tier=' + tier,
      cancelUrl: window.location.origin + '?upgrade=cancel',
    });

    if (response.ok && response.data?.url) {
      window.location.href = response.data.url;
    } else {
      toast.error(billingErrorMessage(response.status));
    }
  } catch (error) {
    log.error('Upgrade failed:', error);
    toast.error(t('support.errorTryAgain'));
  } finally {
    setLoading(false);
  }
}

export async function handleSupportPlantSeed(
  selectedTipAmount: number,
  setLoading: (loading: boolean) => void
): Promise<void> {
  if (selectedTipAmount <= 0) return;

  const deviceId = appState.getState().deviceId;
  if (!deviceId) {
    toast.error(t('support.errorTryAgain'));
    return;
  }

  setLoading(true);

  try {
    const outcome = await payForSeed(selectedTipAmount, collectCardPayment);
    const problem = seedPaymentFailureMessage(outcome);
    if (problem) {
      log.error('Plant seed failed:', outcome);
      toast.error(problem);
    }
  } catch (error) {
    log.error('Plant seed failed:', error);
    toast.error(t('support.errorTryAgain'));
  } finally {
    setLoading(false);
  }
}
