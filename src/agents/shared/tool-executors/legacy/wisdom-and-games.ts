/**
 * Legacy fallback wisdom, reflection, and games tools.
 *
 * @module agents/shared/tool-executors/legacy/wisdom-and-games
 */

import { createLogger } from '../../../../utils/safe-logger.js';
import { handled, type LegacyDispatchResult } from './shared-helpers.js';

const log = createLogger({ module: 'LegacyFallbackExecutor' });

export function handleLegacyWisdomGamesTool(
  fnLower: string,
  args: Record<string, unknown>
): LegacyDispatchResult {
  if (fnLower === 'paradoxoftheday') {
    log.info({ action: args.action }, '🤔 Paradox requested');
    const paradoxes = [
      "Here's one to sit with: The more you try to control, the less control you have. What does that bring up for you?",
      'Consider this paradox: We must accept ourselves to change ourselves. How does that land?',
      'A paradox to ponder: The obstacle is often the way. What might that mean in your situation?',
    ];
    return handled(paradoxes[Math.floor(Math.random() * paradoxes.length)]);
  }

  if (fnLower === 'questionbeneath') {
    const question = args.initialQuestion as string;
    log.info({ question }, '❓ Question beneath requested');
    return handled(
      question
        ? `You asked: "${question}". But let me ask you - what's the deeper question underneath that one?`
        : "What question is on your mind? I'd like to explore what might be underneath it."
    );
  }

  if (fnLower === 'lifeportfolioreview') {
    const domain = args.domain as string;
    log.info({ domain }, '📊 Life portfolio review requested');
    return handled(
      domain
        ? `Let's look at how ${domain} fits into your overall life. On a scale of 1-10, how satisfied are you with this area right now?`
        : "Let's review your life portfolio. Which area would you like to explore: career, relationships, health, purpose, or something else?"
    );
  }

  if (fnLower === 'startgame' || fnLower === 'starttextgame') {
    const game = args.game as string;
    log.info({ game }, '🎮 Game started');
    return handled(
      game
        ? `Let's play ${game}! I'll explain the rules as we go. Ready?`
        : "I'd love to play a game with you! What sounds fun - 20 questions, word association, or something else?"
    );
  }

  if (fnLower === 'inboxzerochallenge') {
    log.info({ action: args.action }, '🎮 Inbox Zero Challenge');
    return handled(
      "Inbox Zero Challenge! Let's tackle that email backlog together. Start by picking the 5 oldest unread emails. Ready to begin?"
    );
  }

  if (fnLower === 'sundayprepgame') {
    log.info({ action: args.action }, '🎮 Sunday Prep Game');
    return handled(
      "Sunday Prep Game! Let's set up your week for success. First question: What's the ONE thing that would make this week feel like a win?"
    );
  }

  if (fnLower === 'compoundinterestgame') {
    log.info({ action: args.action }, '🎮 Compound Interest Game');
    return handled(
      "Compound Interest Game! Let's explore how small consistent actions compound over time. What's one tiny habit you'd like to explore?"
    );
  }

  if (fnLower === 'predictionmarket') {
    const { action } = args as { action?: string };
    log.info({ action }, '🔮 Prediction Market');
    return handled(
      `Predicting your own life helps calibrate your intuition. What outcome would you like to predict?`
    );
  }

  if (fnLower === 'game_trivia') {
    const { query } = args as { query?: string };
    log.info({ query }, '🎮 Trivia game requested (semantic ID)');
    return handled(null);
  }

  if (fnLower === 'game_play' || fnLower === 'game_storytelling') {
    const { gameType, query } = args as { gameType?: string; query?: string };
    log.info({ gameType, query }, '🎮 Game requested (semantic ID)');
    return handled(null);
  }

  if (fnLower === 'submitgameanswer') {
    log.info({ answer: args.answer }, '🎮 Game answer submitted');
    return handled(`Got your answer! Let's see how you did.`);
  }

  if (fnLower === 'getgamehint') {
    log.info('🎮 Game hint requested');
    return handled(`Here's a hint: Think about it from a different angle.`);
  }

  if (fnLower === 'skipgameround') {
    log.info('🎮 Skipping game round');
    return handled(`Skipping this one. Ready for the next?`);
  }

  if (fnLower === 'endgame') {
    log.info('🎮 Ending game');
    return handled(`Good game! Thanks for playing.`);
  }

  if (fnLower === 'getgamestatus') {
    log.info('🎮 Game status requested');
    return handled(`Let me check how you're doing in the game.`);
  }

  if (fnLower === 'suggestgame') {
    log.info('🎮 Game suggestion');
    return handled(`How about a quick trivia game? Or we could do word association!`);
  }

  if (fnLower === 'maketextgamemove') {
    const { move } = args as { move?: string };
    log.info({ move }, '🎯 Text game move');
    return handled(`Good move! "${move || 'Interesting choice'}". My turn...`);
  }

  if (fnLower === 'gettextgameboard') {
    log.info('🎯 Getting game board');
    return handled(`Here's the current game state. Your turn!`);
  }

  if (fnLower === 'endtextgame') {
    log.info('🎯 Ending text game');
    return handled(`Fun game! Let's play again sometime.`);
  }

  return null;
}
