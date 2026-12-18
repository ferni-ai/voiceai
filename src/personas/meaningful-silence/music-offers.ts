/**
 * Meaningful Silence Music & Game Offers
 *
 * Spontaneous DJ music offers, music game suggestions, and music conversation
 * starters triggered during extended silence windows.
 *
 * @module personas/meaningful-silence/music-offers
 */

import { getMusicPlayer } from '../../audio/index.js';
import {
  getMusicConversationStarter,
  getSpontaneousMusicOffer,
} from '../../services/dj-service.js';
import { MUSIC_OFFERINGS } from '../meaningful-silence-phrases.js';
import type { PersonaConfig } from '../types.js';
import { getCanonicalPersonaId } from '../voice-registry.js';
import { randomFrom } from './cache.js';
import { getGameSuggestion } from './helpers.js';
import type { SilenceContext, SilenceResponse } from './types.js';

export function tryMusicOrGameOffer(
  persona: PersonaConfig,
  context: SilenceContext
): SilenceResponse | null {
  const musicMasterEnabled = process.env.MUSIC_ENABLED !== 'false';
  const ambientEnabled = process.env.AMBIENT_MUSIC_ENABLED !== 'false';
  const hasAmbientTracks = !!(
    process.env.AMBIENT_TRACK_1 ||
    process.env.AMBIENT_MUSIC_URLS ||
    process.env.SPOTIFY_CLIENT_ID
  );

  if (Math.random() < 0.3 && musicMasterEnabled && ambientEnabled && hasAmbientTracks) {
    const currentHour = context.currentHour ?? new Date().getHours();
    const timeOfDay =
      currentHour < 12
        ? 'morning'
        : currentHour < 17
          ? 'afternoon'
          : currentHour < 21
            ? 'evening'
            : 'night';

    const djOffer = getSpontaneousMusicOffer(getCanonicalPersonaId(persona.id), {
      silenceDurationSec: context.silenceDurationSeconds,
      recentMood:
        context.recentEmotionalTone === 'heavy'
          ? 'stressed'
          : context.recentEmotionalTone === 'light'
            ? 'happy'
            : undefined,
      isAfterEmotionalMoment: context.recentEmotionalTone === 'heavy',
      timeOfDay,
    });

    return {
      type: 'music_offering',
      text: djOffer || randomFrom(MUSIC_OFFERINGS),
      invitesReply: true,
    };
  }

  if (Math.random() < 0.15 && context.recentEmotionalTone !== 'heavy' && musicMasterEnabled) {
    const gameSuggestion = getGameSuggestion(getCanonicalPersonaId(persona.id));
    if (gameSuggestion) {
      return { type: 'game_suggestion', text: gameSuggestion, invitesReply: true };
    }
  }

  if (Math.random() < 0.1 && musicMasterEnabled) {
    try {
      const musicPlayer = getMusicPlayer();
      const sessionHistory = musicPlayer.getSessionHistory();
      if (sessionHistory && sessionHistory.length > 0) {
        const conversationStarter = getMusicConversationStarter(getCanonicalPersonaId(persona.id), {
          track: sessionHistory[sessionHistory.length - 1]?.track,
          sessionHistory,
        });
        if (conversationStarter) {
          return { type: 'music_conversation', text: conversationStarter, invitesReply: true };
        }
      }
    } catch {
      // Music player not available
    }
  }

  return null;
}
