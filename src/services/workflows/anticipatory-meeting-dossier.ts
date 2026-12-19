/**
 * Anticipatory Meeting Dossier (L5 Better-Than-Human Pre-Meeting Synthesis).
 * Pure L3 assembler with injected L1 port (zero Firestore imports).
 *
 * Matches open commitments and waiting-on items strictly by whole attendee names
 * (never generic title words or short substrings) so unrelated items never leak
 * into pre-meeting push payloads.
 *
 * @module services/workflows/anticipatory-meeting-dossier
 */

import { forgottenTopicsOrNull, isForgotten } from '../../memory/index.js';
import type { CalendarEvent } from '../calendar/index.js';

export interface MeetingDossierPort {
  loadInputs(userId: string): Promise<{
    readonly openCommitments: readonly string[];
    readonly waitingOnItems: readonly string[];
  }>;
  hasDedupe(userId: string, eventId: string): Promise<boolean>;
  markDedupe(userId: string, eventId: string): Promise<void>;
}

export interface AnticipatoryMeetingDossier {
  readonly eventId: string;
  readonly eventTitle: string;
  readonly openCommitments: readonly string[];
  readonly waitingOnItems: readonly string[];
  readonly suggestedFocus: string | null;
}

let dossierPort: MeetingDossierPort | null = null;

export function setMeetingDossierPort(port: MeetingDossierPort): void {
  dossierPort = port;
}

export function getMeetingDossierPort(): MeetingDossierPort | null {
  return dossierPort;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractWholeAttendeeNames(attendees: readonly unknown[] | undefined): string[] {
  const names = new Set<string>();
  for (const raw of attendees ?? []) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    // Strip optional "Display Name <email@domain>" wrapper to get the whole display name.
    const angleIdx = trimmed.indexOf('<');
    if (angleIdx > 0) {
      const display = trimmed
        .slice(0, angleIdx)
        .trim()
        .replace(/^["']|["']$/g, '')
        .trim();
      if (display.length >= 3) names.add(display.toLowerCase());
      continue;
    }
    if (trimmed.includes('@')) {
      const local = trimmed.split('@')[0]?.trim() ?? '';
      const normalized = local
        .replace(/[._-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (normalized.length >= 3) names.add(normalized.toLowerCase());
      continue;
    }
    const normalized = trimmed.replace(/\s+/g, ' ');
    if (normalized.length >= 3) names.add(normalized.toLowerCase());
  }
  return [...names];
}

export async function buildAnticipatoryMeetingDossier(
  userId: string,
  event: CalendarEvent
): Promise<AnticipatoryMeetingDossier> {
  const wholeNames = extractWholeAttendeeNames(event.attendees);
  const matchers = wholeNames.map(
    (name) => new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(name)}(?:$|[^a-z0-9])`, 'i')
  );

  const matches = (text: string): boolean => matchers.some((re) => re.test(text));

  const inputs =
    matchers.length > 0 && dossierPort
      ? await dossierPort
          .loadInputs(userId)
          .catch(() => ({ openCommitments: [], waitingOnItems: [] }))
      : { openCommitments: [], waitingOnItems: [] };

  const matchedCommitments = inputs.openCommitments.filter(matches);
  const matchedWaiting = inputs.waitingOnItems.filter(matches);

  // Privacy: apply forget-by-topic and fail closed if the forget lookup fails.
  const forgotten =
    matchedCommitments.length > 0 || matchedWaiting.length > 0
      ? await forgottenTopicsOrNull(userId).catch(() => null)
      : [];
  const openCommitments =
    forgotten === null
      ? []
      : matchedCommitments.filter((text) => !isForgotten(text, forgotten)).slice(0, 3);
  const waitingOnItems =
    forgotten === null
      ? []
      : matchedWaiting.filter((text) => !isForgotten(text, forgotten)).slice(0, 3);
  const suggestedFocus = openCommitments[0]
    ? `Close loop on: ${openCommitments[0]}`
    : waitingOnItems[0]
      ? `Check status on waiting-on: ${waitingOnItems[0]}`
      : null;

  return {
    eventId: event.id,
    eventTitle: event.title,
    openCommitments,
    waitingOnItems,
    suggestedFocus,
  };
}
