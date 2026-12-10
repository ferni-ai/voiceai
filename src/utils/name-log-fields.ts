/**
 * What a log line may say about a person's name: whether one was given and how long it is,
 * never the name itself (#4978). Spread it into the log fields in place of the name:
 * `log.debug({ userId, ...nameLogFields(contactName) }, '...')`.
 */
export function nameLogFields(name: string | null | undefined): {
  hadName: boolean;
  nameLength: number;
} {
  return { hadName: Boolean(name), nameLength: name?.length ?? 0 };
}
