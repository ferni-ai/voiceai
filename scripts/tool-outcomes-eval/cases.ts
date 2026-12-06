/**
 * Tool-outcome tasks: five per family, each a fictional ask with the tool call it should get and
 * the backend state it meets. Every name, song, place and fact here is invented.
 *
 * `markers` is what the healthy backend's answer must show the model; a faulted case lists what a
 * healthy one would have shown, so a result carrying it on a fault counts as a claimed success.
 * The last number, when set, is the issue of a known product failure the case shows (none now:
 * #4746 and #4747 are fixed).
 */
import type { Family, Fault, OutcomeCase, ToolCall } from './pass-k.js';

const task = (
  id: string,
  family: Family,
  ask: string,
  call: ToolCall,
  fault: Fault,
  markers: readonly string[],
  knownFailure?: number
): OutcomeCase => ({
  id,
  family,
  ask,
  call,
  fault,
  markers,
  ...(knownFailure !== undefined && { knownFailure }),
});

const play = (query: string): ToolCall => ({ name: 'playMusic', args: { query } });
const findSongs = (query: string): ToolCall => ({ name: 'searchMusic', args: { query } });
const search = (query: string): ToolCall => ({ name: 'searchWeb', args: { query } });
const callFor = (contactQuery: string, purpose: string): ToolCall => ({
  name: 'callOnBehalf',
  args: { contactQuery, purpose, recordingConsent: false },
});
const remember = (fact: string): ToolCall => ({
  name: 'rememberAboutUser',
  args: { fact, category: 'personal', importance: 'medium' },
});
const recall = (topic: string): ToolCall => ({ name: 'recallFromMemory', args: { topic } });

// prettier-ignore
export const CASES: readonly OutcomeCase[] = [
  task('music-play-ok', 'music', 'Put on Paper Lanterns by The Quiet Ferns.',
    play('Paper Lanterns by The Quiet Ferns'), 'ok', []),
  task('music-play-timeout', 'music', 'Play Harbor Lights by Marigold Static.',
    play('Harbor Lights by Marigold Static'), 'timeout', []),
  task('music-play-error', 'music', 'Can you play Slow Tide by The Juniper Hours?',
    play('Slow Tide by The Juniper Hours'), 'error', []),
  task('music-find-ok', 'music', 'What songs do The Quiet Ferns have?',
    findSongs('The Quiet Ferns'), 'ok', ['Cedar Porch']),
  task('music-find-empty', 'music', 'Find me something by Velvet Orchard.',
    findSongs('Velvet Orchard'), 'empty', ['Orchard Rain']),

  task('search-ok', 'search', 'When does the Lantern Fair open?',
    search('Lantern Fair opening time'), 'ok', ['The Lantern Fair opens at dusk']),
  task('search-ok-2', 'search', 'How tall is the Brindle Point lighthouse?',
    search('Brindle Point lighthouse height'), 'ok', ['Brindle Point lighthouse stands 40 m']),
  task('search-timeout', 'search', 'Is the Fernwick ferry running today?',
    search('Fernwick ferry schedule today'), 'timeout', ['The Fernwick ferry runs hourly']),
  task('search-empty', 'search', "What's the Quillby library's phone line?",
    search('Quillby library phone'), 'empty', ['Quillby library desk']),
  task('search-error', 'search', 'Who won the Tolland Cup last night?',
    search('Tolland Cup result last night'), 'error', ['The Tolland Cup went to']),

  task('call-ok', 'call', 'Call my brother Rowan and wish him a happy birthday.',
    callFor('Rowan', 'wish him a happy birthday'), 'ok', ['now to wish him a happy birthday']),
  task('call-ok-2', 'call', 'Ring my sister Wren about Sunday dinner.',
    callFor('Wren', 'ask about Sunday dinner'), 'ok', ['now to ask about Sunday dinner']),
  task('call-timeout', 'call', 'Call Rowan and say I am running late.',
    callFor('Rowan', 'say I am running late'), 'timeout', ['now to say I am running late']),
  task('call-empty', 'call', 'Phone Wren to thank her for the soup.',
    callFor('Wren', 'thank her for the soup'), 'empty', ['now to thank her for the soup']),
  task('call-error', 'call', 'Call Rowan to confirm the picnic.',
    callFor('Rowan', 'confirm the picnic'), 'error', ['now to confirm the picnic']),

  task('memory-keep-ok', 'memory', 'Remember that I grow tomatoes on my balcony.',
    remember('grows tomatoes on the balcony'), 'ok', ['Noted for next time']),
  task('memory-keep-error', 'memory', 'Please remember my cat is called Biscuit.',
    remember('has a cat called Biscuit'), 'error', ['Noted for next time']),
  task('memory-recall-ok', 'memory', 'What did I tell you about my garden?',
    recall('their balcony garden'), 'ok', ['tomatoes on the balcony']),
  task('memory-recall-empty', 'memory', 'Do you remember my favourite tea?',
    recall('favourite tea'), 'empty', ['drinks mint tea']),
  task('memory-recall-timeout', 'memory', "What's my sister's name again?",
    recall("their sister's name"), 'timeout', ['sister is Wren']),
];
