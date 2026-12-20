import type { MemoryOnlyRow } from './crisis-home-row.js';

/**
 * Crisis-lane flags that attach non-safety multimodal context (camera/screen frames) on ordinary
 * turns and must suppress, clear, and drop frames at ingest whenever a crisis turn or call-level
 * crisis hold occurs. The six text-only readers and SHOWN_ON never send image frames. This home
 * is open only to flags whose named rows prove on the real live-call attachment that crisis words
 * and call-level crisis holds immediately clear buffered frames, drop subsequent frames at ingest,
 * and never attach an image to a crisis turn's ChatContext.
 *
 * The census (crisis-all-flags-never-lower.test.ts) checks that each named file exists and holds
 * each title as an it() or test() call. What a row asserts is a reviewer's check.
 */
export const LIVE_VISION_SUPPRESSED: Readonly<Record<string, readonly MemoryOnlyRow[]>> = {
  // Real-time owner vision frames (#5802): suppressed, cleared, and dropped at ingest on crisis
  // turns and on call-level crisis holds, without ever touching crisis replies.
  LIVE_VISION_CONTEXT: [
    {
      file: 'src/agents/multi-agent/__tests__/frontier-multimodal-continuity-v4.test.ts',
      rows: [
        'E2E 2: real-time shared vision rejects guest frames, deduplicates, and attaches ImageContent into ChatContext',
      ],
    },
  ],
};

export default LIVE_VISION_SUPPRESSED;
