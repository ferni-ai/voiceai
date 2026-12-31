/**
 * What the prod -> dev copy takes: a short reviewed ALLOWLIST. Everything else stays in
 * prod, with one reason (HELD_IN_PROD): almost every store of the person's own memory
 * (facts, people, episodes, summaries, transcripts, search vectors) holds free text about
 * them, so dev tests of memory, recall and the person model run on fictional data (the
 * recall worlds the nightly uses, seeded made-up records), never a copied person.
 *
 * A store or subcollection added to the code later is not copied until someone adds it
 * here with a reason, after checking what its documents hold. copy-user.test.ts fails on
 * an entry here that names no real store.
 */

export const HELD_IN_PROD =
  'not on the reviewed dev-copy allowlist: dev tests use fictional data, not a copied person';

/** The root stores copied, by the label storeLabel writes */
export const COPIED_ROOT_STORES: Readonly<Record<string, string>> = {
  'bogle_users/{uid}': 'the account record, only its ACCOUNT_FIELDS',
  'users/{uid}': 'the account record, only its ACCOUNT_FIELDS',
  'feature_flag_overrides/{uid}': 'flags turned on for this person alone: { flags }, names only',
};

/**
 * The account record's fields copied (bogle_users/{uid} and users/{uid}): settings dev
 * needs to run a call as this account. Names, phone numbers, emails, profile text and
 * every other field stay in prod.
 */
export const ACCOUNT_FIELDS: ReadonlySet<string> = new Set([
  'createdAt',
  'updatedAt',
  'timezone',
  'timeZone',
  'locale',
  'language',
  'onboardingComplete',
  'onboardingCompleted',
  'currentPersona',
  'preferredPersona',
  'tier',
]);

/**
 * The fields copied from each root document that is copied, by its collection. Every
 * other field stays in prod. A flag override is kept as flag names to 'on' or 'off' only.
 */
export const COPIED_FIELDS: Readonly<Record<string, ReadonlySet<string>>> = {
  bogle_users: ACCOUNT_FIELDS,
  users: ACCOUNT_FIELDS,
  feature_flag_overrides: new Set(['flags']),
};

/** Subcollections copied from under the account record, with what their documents hold */
export const COPIED_SUBCOLLECTION_REASONS: Readonly<Record<string, string>> = {
  routing_preferences: 'tool-routing bandit stats: tool ids, weights and a time',
};
