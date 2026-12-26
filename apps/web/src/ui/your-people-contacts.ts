/**
 * Your People contacts
 *
 * GET /api/contacts answers `{ contacts, count }` (src/api/contacts-routes.ts). Contacts are saved
 * by calls, imports and the panel, so a stored field can come back as a number, null or an object.
 * The panel reads people only through parseContactsResponse: text fields are strings or absent,
 * counts are finite numbers or absent. A contact with no usable name is listed under its email or
 * phone, so it stays reachable; only an entry with none of the three is left out. Nothing
 * downstream then calls a string method on a number, and nothing that isn't a number reaches a
 * count placeholder, which is filled in without escaping.
 */

import { isPlainObject } from '../utils/guards.js';

export interface Person {
  contactId: string;
  name: string;
  email?: string;
  phone?: string;
  relationship?: string;
  notes?: string;
  strengthScore?: number;
  strengthTrend?: string;
  lastInteraction?: string;
  daysSinceContact?: number;
  upcomingDate?: {
    type: string;
    label?: string;
    daysUntil: number;
  };
  needsAttention?: boolean;
}

/** A string as it is, a finite number as its digits (a phone saved as a number), else nothing. */
function text(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return undefined;
}

function count(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function upcomingDate(value: unknown): Person['upcomingDate'] {
  if (!isPlainObject(value)) return undefined;
  const daysUntil = count(value.daysUntil);
  if (daysUntil === undefined) return undefined;
  return { type: text(value.type) ?? '', label: text(value.label), daysUntil };
}

function shown(value: string | undefined): string | undefined {
  return value?.trim() ? value : undefined;
}

function person(value: unknown): Person | null {
  if (!isPlainObject(value)) return null;
  const email = text(value.email);
  const phone = text(value.phone);
  const name = shown(text(value.name)) ?? shown(email) ?? shown(phone);
  if (!name) return null;
  return {
    contactId: text(value.contactId) ?? '',
    name,
    email,
    phone,
    relationship: text(value.relationship),
    notes: text(value.notes),
    strengthScore: count(value.strengthScore),
    strengthTrend: text(value.strengthTrend),
    lastInteraction: text(value.lastInteraction),
    daysSinceContact: count(value.daysSinceContact),
    upcomingDate: upcomingDate(value.upcomingDate),
    needsAttention: value.needsAttention === true,
  };
}

/** The people in a contacts response; anything that isn't a usable person is left out. */
export function parseContactsResponse(body: unknown): Person[] {
  const list = Array.isArray(body) ? body : isPlainObject(body) ? body.contacts : undefined;
  if (!Array.isArray(list)) return [];
  return list.map(person).filter((p): p is Person => p !== null);
}
