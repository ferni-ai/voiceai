/**
 * The ids room attribution once saved guests' voiceprints under.
 *
 * Until 2026-12, a guest enrolled mid-call ("remember Sarah's voice") was saved for good as
 * bogle_users/hh_<ownerUid>_<name-slug>/voice_profile, although the guest was told it was
 * "for this conversation". Guests are no longer saved (voiceprint-sync.ts). Two readers
 * still need the old id shape: the call-start gallery, which skips any guest left over,
 * and account deletion, which erases them with the owner (erase-guest-voiceprints.ts).
 *
 * @module services/voice/guest-voiceprint-ids
 */

/** Every saved guest voiceprint of this owner has an id starting with this */
export function guestVoiceprintIdPrefix(ownerUserId: string): string {
  return `hh_${ownerUserId}_`;
}

/** True when the id is one of this owner's saved guest voiceprints */
export function isGuestVoiceprintId(ownerUserId: string, id: string): boolean {
  return id.startsWith(guestVoiceprintIdPrefix(ownerUserId));
}
