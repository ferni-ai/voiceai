/**
 * Pure person rules of the memory context, for callers outside it. Importing these leaf
 * modules, not src/memory/index.ts, keeps the store adapters (redis, Firestore) out of
 * bundles that only need a rule, such as the web build.
 *
 * @module memory/domain
 */

export { couldBePerson, isStandInSubject, nameAsSaid } from './person-name.js';
export { cantHaveLines } from './cant-have.js';
export { containsContactData } from './contact-data.js';
export { cutDownSlug, isSubjectNamed, nameKeys } from './subject-id.js';
export { placeAfter, properNameAsSaid } from './place-name.js';
export {
  groupOf,
  keepLetters,
  nameTokens,
  OWNER_LEAD,
  personKey,
  relationOf,
} from './person-key.js';
export { relationWordNearest, relationWords } from './person-key.js';
export type { RelationGroup } from './person-key.js';
export {
  getDomainAccess,
  isSensitiveCalendarTitle,
  maskSensitiveCalendarTitle,
  releasesContent,
  resolveDomainOwnerHint,
} from './persona-visibility.js';
export type { DomainAccess } from './persona-visibility.js';
// The seven life domains the visibility matrix is keyed on.
export { isOntologyDomain } from '../ontology/domain/ids.js';
export type { OntologyDomain } from '../ontology/domain/ids.js';
