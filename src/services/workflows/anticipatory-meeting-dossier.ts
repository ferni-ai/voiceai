/**
 * Anticipatory Meeting Dossier (L5 Better-Than-Human Pre-Meeting Synthesis).
 * Pure L3 assembler with injected L1 port (zero Firestore imports).
 *
 * @module services/workflows/anticipatory-meeting-dossier
 */

import type { CalendarEvent } from '../calendar/types.js';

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

export async function buildAnticipatoryMeetingDossier(
  userId: string,
  event: CalendarEvent
): Promise<AnticipatoryMeetingDossier> {
  const attendeeTerms = (event.attendees ?? [])
    .flatMap((a) => (typeof a === 'string' ? [a, a.includes('@') ? a.split('@')[0] : a] : []))
    .filter((v): v is string => v.trim().length >= 2)
    .map((v) => v.trim().toLowerCase());
  const titleWords = (event.title ?? '')
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 4);

  const matches = (text: string): boolean => {
    const lower = text.toLowerCase();
    return (
      attendeeTerms.some((t) => lower.includes(t)) || titleWords.some((w) => lower.includes(w))
    );
  };

  const inputs = dossierPort
    ? await dossierPort
        .loadInputs(userId)
        .catch(() => ({ openCommitments: [], waitingOnItems: [] }))
    : { openCommitments: [], waitingOnItems: [] };

  const openCommitments = inputs.openCommitments.filter(matches).slice(0, 3);
  const waitingOnItems = inputs.waitingOnItems.filter(matches).slice(0, 3);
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
