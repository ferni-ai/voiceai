/**
 * Garden Monthly Subscription Route Handlers
 *
 * Handles POST /api/garden/subscribe, PUT /api/garden/subscription, and
 * DELETE /api/garden/subscription via Stripe Checkout and Billing Portal.
 *
 * @module api/garden/subscription-handlers
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { parseBody, sendError, sendJSON } from '../helpers.js';
import type { StartMonthlyRequest, SubscriptionResponse } from '../../types/seed-fund.types.js';
import { isStripeConfigured } from '../../services/stripe-payments.js';
import { createPortalSession } from '../../services/stripe-subscription.js';
import * as seedFund from '../../services/billing/seed-fund-checkout.js';
import { gardenLog } from './garden-db.js';

/**
 * POST /api/garden/subscribe: start a monthly contribution with Stripe Checkout.
 * `verifiedUid` (signed-in callers only) is who the founding seed bonus pays.
 */
export async function handleStartMonthly(
  req: IncomingMessage,
  res: ServerResponse,
  userId: string,
  verifiedUid: string | undefined
): Promise<void> {
  try {
    const body = await parseBody<StartMonthlyRequest>(req);
    const amountCents = seedFund.monthlyGiftCents(body.amount);
    if (amountCents === null) {
      sendError(res, seedFund.GIFT_AMOUNT_ERROR, 400);
      return;
    }
    const { amount } = body;

    if (!isStripeConfigured()) {
      gardenLog.warn({ userId }, 'Stripe not configured for garden subscription');
      const response: SubscriptionResponse = {
        success: false,
        error: 'Subscription system not configured',
      };
      sendJSON(res, response, 503);
      return;
    }

    const host = req.headers.host || 'localhost:3002';
    const protocol = host.includes('localhost') ? 'http' : 'https';
    const baseUrl = `${protocol}://${host}`;

    const checkoutResult = await seedFund.createSeedFundCheckout({
      userId,
      seedsUid: verifiedUid,
      amountCents,
      successUrl: `${baseUrl}/garden/success`,
      cancelUrl: `${baseUrl}/garden/cancel`,
    });

    gardenLog.info(
      { userId, amount, sessionId: checkoutResult.sessionId },
      'Garden subscription checkout created'
    );

    const response: SubscriptionResponse = {
      success: true,
      checkoutUrl: checkoutResult.url,
    };

    sendJSON(res, response);
  } catch (error) {
    gardenLog.error({ error: String(error) }, 'Failed to create subscription');
    sendError(res, 'Failed to create subscription');
  }
}

/**
 * PUT /api/garden/subscription
 * Update monthly amount - redirects to Stripe billing portal
 */
export async function handleUpdateMonthly(
  req: IncomingMessage,
  res: ServerResponse,
  userId: string
): Promise<void> {
  try {
    const body = await parseBody<{ newAmount?: number }>(req);
    const { newAmount } = body;

    if (newAmount !== undefined && newAmount < 5) {
      sendError(res, 'Monthly amount must be at least $5', 400);
      return;
    }

    if (!isStripeConfigured()) {
      gardenLog.warn({ userId }, 'Stripe not configured for subscription update');
      const response: SubscriptionResponse = {
        success: false,
        error: 'Subscription system not configured',
      };
      sendJSON(res, response, 503);
      return;
    }

    const host = req.headers.host || 'localhost:3002';
    const protocol = host.includes('localhost') ? 'http' : 'https';
    const returnUrl = `${protocol}://${host}/garden`;

    try {
      const portalResult = await createPortalSession(userId, returnUrl);

      gardenLog.info({ userId }, 'Garden subscription portal session created');

      const response: SubscriptionResponse = {
        success: true,
        checkoutUrl: portalResult.url,
      };

      sendJSON(res, response);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      if (errorMessage.includes('does not have a Stripe customer ID')) {
        const response: SubscriptionResponse = {
          success: false,
          error: 'No active subscription found. Please subscribe first.',
        };
        sendJSON(res, response);
        return;
      }
      throw error;
    }
  } catch (error) {
    gardenLog.error({ error: String(error) }, 'Failed to update subscription');
    sendError(res, 'Failed to update subscription');
  }
}

/**
 * DELETE /api/garden/subscription
 * Cancel monthly contribution - redirects to Stripe billing portal
 */
export async function handleCancelMonthly(
  req: IncomingMessage,
  res: ServerResponse,
  userId: string
): Promise<void> {
  try {
    if (!isStripeConfigured()) {
      gardenLog.warn({ userId }, 'Stripe not configured for subscription cancellation');
      const response: SubscriptionResponse = {
        success: false,
        error: 'Subscription system not configured',
      };
      sendJSON(res, response, 503);
      return;
    }

    const host = req.headers.host || 'localhost:3002';
    const protocol = host.includes('localhost') ? 'http' : 'https';
    const returnUrl = `${protocol}://${host}/garden`;

    try {
      const portalResult = await createPortalSession(userId, returnUrl);

      gardenLog.info({ userId }, 'Garden cancellation portal session created');

      const response: SubscriptionResponse = {
        success: true,
        checkoutUrl: portalResult.url,
      };

      sendJSON(res, response);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      if (errorMessage.includes('does not have a Stripe customer ID')) {
        const response: SubscriptionResponse = {
          success: false,
          error: 'No active subscription found.',
        };
        sendJSON(res, response);
        return;
      }
      throw error;
    }
  } catch (error) {
    gardenLog.error({ error: String(error) }, 'Failed to cancel subscription');
    sendError(res, 'Failed to cancel subscription');
  }
}
