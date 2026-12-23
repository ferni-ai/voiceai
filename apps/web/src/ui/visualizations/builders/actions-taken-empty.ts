/**
 * When "What I've Done for You" may say "No actions yet": only when nothing at
 * all is counted. With no recent care moments but 4 promises kept, the card
 * read "0 Calls, 0 Messages, 4 Kept" over "No actions yet" (app.ferni.ai, 12-22).
 *
 * @module visualizations/builders/actions-taken-empty
 */

/** The fields this reads, so actions-taken.ts can import it without a cycle. */
interface CareCounts {
  recentCare: readonly unknown[];
  summary: {
    callsMade: number;
    messagesSent: number;
    remindersKept: number;
    commitmentsFulfilled: number | null;
  };
  commitmentProgress?: { kept: number } | null;
}

export function nothingDoneYet(data: CareCounts): boolean {
  const { callsMade, messagesSent, remindersKept, commitmentsFulfilled } = data.summary;
  const kept = data.commitmentProgress?.kept ?? commitmentsFulfilled ?? 0;
  return data.recentCare.length === 0 && callsMade + messagesSent + remindersKept + kept === 0;
}
