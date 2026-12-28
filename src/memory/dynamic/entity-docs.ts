/**
 * Reading bogle_users/{uid}/dynamic_entities: the field names and the read order, in one place.
 *
 * The one writer (deep-extraction-worker.ts, via extraction-firestore-docs.ts) stores
 * {name, type, attributes, confidence, extractedAt (ISO string), sessionId, turnNumber}. Readers
 * that ordered by lastSeenAt or importance got nothing back: Firestore's orderBy leaves out every
 * document without the field, and no writer sets either. `type` arrives in many spellings
 * ("person", "Person"), so readers compare entityKind().
 *
 * @module memory/dynamic/entity-docs
 */
import type {
  CollectionReference,
  DocumentData,
  QueryDocumentSnapshot,
} from '@google-cloud/firestore';

/** The entity's name: `name` as the writer stores it, else the legacy `value`. */
export function entityName(doc: DocumentData): string | undefined {
  const raw: unknown = typeof doc.name === 'string' ? doc.name : doc.value;
  return typeof raw === 'string' && raw.trim() ? raw.trim() : undefined;
}

/** The entity's type, trimmed and lower-cased: "Person" and "person " are one kind. */
export function entityKind(type: unknown): string {
  return typeof type === 'string' ? type.trim().toLowerCase() : '';
}

/**
 * Up to `limit` entity documents, newest extraction first. A short ordered page is topped up
 * from an unordered one (no duplicates), so documents without extractedAt still count.
 * `fields`, when given, reads only those fields.
 */
export async function readEntities(
  entities: CollectionReference,
  limit: number,
  fields: string[] = []
): Promise<QueryDocumentSnapshot[]> {
  const base = fields.length > 0 ? entities.select(...fields) : entities;
  const ordered = (await base.orderBy('extractedAt', 'desc').limit(limit).get()).docs;
  if (ordered.length >= limit) return ordered;
  const seen = new Set(ordered.map((d) => d.id));
  const rest = (await base.limit(limit).get()).docs.filter((d) => !seen.has(d.id));
  return [...ordered, ...rest].slice(0, limit);
}
