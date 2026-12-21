/**
 * Words for a relative or contact ("my dad", "my boss"), each mapped to one canonical role.
 * Capture extracts with this table and matches saved contacts by role, so "dad", "daddy",
 * "pops" and "father" all find the same saved father.
 */

export const RELATIONSHIP_MAP: Readonly<Record<string, string>> = {
  mom: 'mother',
  mommy: 'mother',
  mother: 'mother',
  dad: 'father',
  daddy: 'father',
  father: 'father',
  pops: 'father',
  sis: 'sister',
  sister: 'sister',
  bro: 'brother',
  brother: 'brother',
  wife: 'wife',
  husband: 'husband',
  spouse: 'spouse',
  partner: 'partner',
  boyfriend: 'boyfriend',
  girlfriend: 'girlfriend',
  fiance: 'fiancé',
  fiancee: 'fiancée',
  son: 'son',
  daughter: 'daughter',
  grandma: 'grandmother',
  grandmother: 'grandmother',
  grandpa: 'grandfather',
  grandfather: 'grandfather',
  aunt: 'aunt',
  uncle: 'uncle',
  cousin: 'cousin',
  boss: 'boss',
  manager: 'manager',
  coworker: 'coworker',
  colleague: 'colleague',
  friend: 'friend',
  neighbor: 'neighbor',
  doctor: 'doctor',
  dentist: 'dentist',
  therapist: 'therapist',
};

const ROLES = new Set(Object.values(RELATIONSHIP_MAP));

/** The canonical role a word names ("Dad", "pops", "father" → "father"), if it names one. */
export function roleOf(word: string | undefined): string | undefined {
  const w = word?.trim().toLowerCase();
  if (!w) return undefined;
  return RELATIONSHIP_MAP[w] ?? (ROLES.has(w) ? w : undefined);
}

export type RelationshipGroup = 'family' | 'friend' | 'colleague' | 'other';

const GROUPS: Readonly<Record<string, RelationshipGroup>> = {
  mother: 'family',
  father: 'family',
  brother: 'family',
  sister: 'family',
  wife: 'family',
  husband: 'family',
  son: 'family',
  daughter: 'family',
  friend: 'friend',
  boss: 'colleague',
  coworker: 'colleague',
  colleague: 'colleague',
};

/** The contact_relationships group a role belongs to ("father" → "family"), else "other". */
export function relationshipGroupOf(role: string | undefined): RelationshipGroup {
  return GROUPS[role ?? ''] ?? 'other';
}
