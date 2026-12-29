/**
 * A Gmail API message (`users.messages.get`, format=full), as far as reading a
 * reply needs it.
 *
 * @module services/outreach/email-reply/gmail-message
 */
export interface MailPart {
  mimeType?: string;
  filename?: string;
  headers?: ReadonlyArray<{ name: string; value: string }>;
  body?: { data?: string };
  parts?: readonly MailPart[];
}

export interface MailMessage {
  id: string;
  threadId: string;
  payload: MailPart;
}

/** Every value of a header, top of the message first. */
export function headersOf(part: MailPart, name: string): string[] {
  const wanted = name.toLowerCase();
  return (part.headers ?? []).filter((h) => h.name.toLowerCase() === wanted).map((h) => h.value);
}
