/**
 * The one reply a tool gives instead of a write on a call that keeps nothing personal, when the
 * hold is crisis risk or the tool cannot tell which hold it is (toolWriteHeld, held-write.ts).
 * Neutral on purpose: no crisis word, no "cheer them on", and no claim that anything was kept.
 * The minor-care text (MINOR_CARE_NOT_SAVED) stays for a care hold or a held caller only.
 *
 * Kept outside held-write.ts so the shared text adds no export to a crisis-lane module (whose
 * symbols only the owner regenerates).
 *
 * @module tools/registry/not-kept
 */
export const NOT_KEPT_REPLY =
  "Not saved: nothing personal is kept from this call. Don't say it was saved.";
