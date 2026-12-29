/**
 * The ids room attribution once saved guests' voiceprints under.
 *
 * Until 2026-12, a guest enrolled mid-call ("remember Sarah's voice") was saved for good as
 * bogle_users/hh_<ownerUid>_<name-slug>/voice_profile, although the guest was told it was
 * "for this conversation". Guests are no longer saved (voiceprint-sync.ts). The old id shape
 * is still needed where guests left over are skipped (the call-start gallery and
 * identifyHouseholdSpeaker) and where account deletion erases them with the owner
 * (services/platform/guest-voiceprint-refs.ts).
 *
 * @module services/voice/guest-voiceprint-ids
 */

/** Every saved guest voiceprint of this owner has an id starting with this */
function guestVoiceprintIdPrefix(ownerUserId: string): string {
  return `hh_${ownerUserId}_`;
}

/** Those ids as a range, start included and end not: '`' is the character after '_' */
export function guestVoiceprintIdRange(ownerUserId: string): readonly [string, string] {
  return [guestVoiceprintIdPrefix(ownerUserId), `hh_${ownerUserId}\``];
}

/** True when the id is one of this owner's saved guest voiceprints */
export function isGuestVoiceprintId(ownerUserId: string, id: string): boolean {
  return id.startsWith(guestVoiceprintIdPrefix(ownerUserId));
}
