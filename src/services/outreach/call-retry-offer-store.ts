/**
 * How long a missed call's retry offer is kept, and the cleanup that keeps to it. The offers live
 * at bogle_users/{uid}/call_retry_offers (call-retry.ts reads, stores and takes them).
 * Owner, 2026-11-29: an offer, and the signed dispatch it holds, is deleted once used, or after
 * 7 days at most. Unused ones go at 6 days, so a TTL policy that lags a day still keeps to 7.
 *
 * @module services/outreach/call-retry-offer-store
 */

/** Older offers are dropped: a days-old missed call is asked about afresh, never redialled. */
export const OFFER_TTL_MS = 2 * 24 * 60 * 60 * 1000;

/**
 * How long an unused offer, and the signed dispatch it holds, is kept: 6 days, so the owner's
 * "7 days at most" (2026-11-29) holds when Firestore's TTL deletes up to a day late. A used offer
 * is deleted at the yes (takeOffer). expireAt is set to this for the TTL policy, and dropOldOffers
 * deletes past it whenever the owner's offers are touched.
 */
export const OFFER_KEEP_MS = 6 * 24 * 60 * 60 * 1000;

/** The slice of an owner's offers collection the cleanup uses. */
export interface RetryOffers {
  where(
    field: string,
    op: '==',
    value: unknown
  ): {
    get(): Promise<{ docs: Array<{ id: string; data(): { offeredAt?: unknown } }> }>;
  };
  doc(id: string): { delete(): Promise<unknown> };
}

/** Delete the owner's offers kept OFFER_KEEP_MS or longer (a missing offeredAt counts as old). */
export async function dropOldOffers(offers: RetryOffers, now: Date): Promise<void> {
  const snapshot = await offers.where('status', '==', 'offered').get();
  const old = snapshot.docs.filter(
    (doc) => !(now.getTime() - Number(doc.data().offeredAt) < OFFER_KEEP_MS)
  );
  await Promise.all(old.map((doc) => offers.doc(doc.id).delete()));
}
