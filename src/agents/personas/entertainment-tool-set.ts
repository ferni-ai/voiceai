/**
 * Entertainment tool set for the persona voice agent: the music tools, moved
 * out of ferni-agent.ts unchanged so that file stays under its size ceiling.
 */

import type { llm } from '@livekit/agents';

// Entertainment tools - music playback (from domains)
import { createMusicTools } from '../../tools/domains/entertainment/music.js';

/** No session data type here; ferni-agent.ts casts the merged tool sets to its own. */
type ToolSet = llm.ToolContext;

/**
 * Build entertainment/music tools.
 * These work for everyone - free 30-second previews via iTunes.
 */
export function buildEntertainmentTools(): ToolSet {
  const musicTools = createMusicTools();
  return {
    playMusic: musicTools.playMusic,
    searchMusic: musicTools.searchMusic,
    suggestMusic: musicTools.suggestMusic,
    pauseMusic: musicTools.pauseMusic,
    resumeMusic: musicTools.resumeMusic,
    stopMusic: musicTools.stopMusic,
    setMusicVolume: musicTools.setMusicVolume,
    whatsPlaying: musicTools.whatsPlaying,
    useSpotify: musicTools.useSpotify,
    useFreePreviews: musicTools.useFreePreviews,
    discoverMusic: musicTools.discoverMusic,
    keepVibeGoing: musicTools.keepVibeGoing,
  } as unknown as ToolSet;
}
