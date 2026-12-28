/**
 * Warm Greeting Generator
 *
 * Generates instant greetings during prewarm so first response is immediate.
 * ZERO DEPENDENCIES — loaded during the prewarm hot path.
 *
 * @module agents/shared/warm-greeting
 */

// Type-only: erased at build, so the prewarm path stays dependency-free.
import type { CanonicalPersonaId } from '../../personas/identity/index.js';
import { LEGEND_INSTANT_GREETINGS } from './legend-greetings.js';
import { pick, type GreetingContext } from './warm-greeting-building-blocks.js';
import { buildDynamicFerniGreeting } from './warm-greeting-ferni.js';
import { buildDynamicNayanGreeting } from './warm-greeting-nayan.js';
import { buildProfiledPersonaGreeting } from './warm-greeting-persona-profiles.js';

export type { GreetingContext };

const _log = (level: string, msg: string, data?: Record<string, unknown>) => {
  if (process.env.NODE_ENV !== 'production' || level === 'error') {
    const dataStr = data ? ` ${JSON.stringify(data)}` : '';
    process.stderr.write(`[warm-greeting] [${level}] ${msg}${dataStr}\n`);
  }
};

interface WarmGreetingCache {
  greeting: string;
  personaId: string;
  generatedAt: number;
  isGeneric: boolean;
}

let warmGreetingCache: WarmGreetingCache | null = null;
const allPersonaGreetingsCache = new Map<string, string>();

const INSTANT_GREETINGS: Record<string, string[]> = {
  ferni: [
    '<break time="40ms"/>[soft breath]<break time="60ms"/><speed ratio="0.9"/><emotion value="affectionate"/>Hey.<break time="150ms"/><speed ratio="1.0"/>What\'s going on?<break time="450ms"/>',
    '<break time="50ms"/><speed ratio="0.88"/><emotion value="affectionate"/>...hey.<break time="160ms"/><speed ratio="1.0"/>What\'s up?<break time="420ms"/>',
    '<break time="40ms"/><speed ratio="0.92"/><emotion value="curious"/>Oh, hey.<break time="140ms"/><speed ratio="1.0"/>What\'s on your mind?<break time="480ms"/>',
    '<break time="60ms"/><speed ratio="0.9"/><emotion value="affectionate"/>Hey.<break time="180ms"/><speed ratio="1.0"/>Talk to me.<break time="450ms"/>',
    '<break time="30ms"/>[breath]<break time="50ms"/><speed ratio="0.92"/><emotion value="affectionate"/>Hey.<break time="150ms"/><speed ratio="1.0"/>What\'s happening?<break time="420ms"/>',
  ],
  'alex-chen': [
    '<break time="40ms"/><speed ratio="0.95"/><emotion value="happy"/>Hey!<break time="100ms"/><speed ratio="1.0"/>What\'s up?<break time="380ms"/>',
    '<break time="30ms"/><speed ratio="0.92"/><emotion value="happy"/>Oh— hey!<break time="90ms"/><speed ratio="1.0"/>What\'s going on?<break time="350ms"/>',
    '<break time="40ms"/><speed ratio="0.95"/><emotion value="affectionate"/>Hey.<break time="110ms"/><speed ratio="1.0"/>Need help with something?<break time="380ms"/>',
  ],
  'maya-santos': [
    '<break time="40ms"/><speed ratio="0.95"/><emotion value="happy"/>Hey!<break time="100ms"/><speed ratio="1.0"/>What\'s going on?<break time="420ms"/>',
    '<break time="35ms"/><speed ratio="0.92"/><emotion value="friendly"/>Oh— hey!<break time="90ms"/><speed ratio="1.0"/>How are you?<break time="400ms"/>',
    '<break time="40ms"/><speed ratio="0.95"/><emotion value="friendly"/>Hey!<break time="100ms"/><speed ratio="1.0"/>What\'s on your mind?<break time="420ms"/>',
  ],
  'jordan-taylor': [
    '<break time="30ms"/><speed ratio="0.98"/><emotion value="surprised"/>Oh!<break time="60ms"/><emotion value="happy"/>Hey!<break time="80ms"/><speed ratio="1.0"/>What are we planning?<break time="350ms"/>',
    '<break time="30ms"/><speed ratio="0.95"/><emotion value="happy"/>Hey!<break time="90ms"/><speed ratio="1.0"/>What\'s happening?<break time="350ms"/>',
    '<break time="35ms"/><speed ratio="0.95"/><emotion value="happy"/>Oh— hey!<break time="80ms"/><speed ratio="1.0"/>Tell me everything!<break time="320ms"/>',
  ],
  'peter-john': [
    '<break time="50ms"/><speed ratio="0.9"/><emotion value="curious"/>Hey.<break time="130ms"/><speed ratio="1.0"/>What are you thinking about?<break time="480ms"/>',
    '<break time="40ms"/><speed ratio="0.92"/><emotion value="curious"/>Oh, hey.<break time="120ms"/><speed ratio="1.0"/>What\'s interesting?<break time="450ms"/>',
    '<break time="50ms"/>[breath]<break time="50ms"/><speed ratio="0.9"/><emotion value="curious"/>Hey.<break time="140ms"/><speed ratio="1.0"/>What\'s on your mind?<break time="480ms"/>',
  ],
  'nayan-patel': [
    '<break time="80ms"/>[soft breath]<break time="80ms"/><speed ratio="0.82"/><emotion value="affectionate"/>Hey.<break time="200ms"/><speed ratio="0.9"/>I\'m listening.<break time="600ms"/>',
    '<break time="70ms"/><speed ratio="0.8"/><emotion value="affectionate"/>...hey.<break time="220ms"/><speed ratio="0.9"/>What brings you?<break time="650ms"/>',
    '<break time="80ms"/>[quiet breath]<break time="70ms"/><speed ratio="0.82"/><emotion value="affectionate"/>Hello, friend.<break time="200ms"/><speed ratio="0.9"/>What\'s on your mind?<break time="600ms"/>',
  ],
  'joel-dickson': [
    '<break time="40ms"/><speed ratio="0.94"/><emotion value="happy"/>Hey!<break time="120ms"/><speed ratio="1.0"/>What\'s on your mind?<break time="420ms"/>',
    '<break time="35ms"/><speed ratio="0.92"/><emotion value="happy"/>Oh— hey!<break time="100ms"/><speed ratio="1.0"/>How are you doing?<break time="400ms"/>',
    '<break time="40ms"/>[breath]<break time="50ms"/><speed ratio="0.92"/><emotion value="affectionate"/>Hey.<break time="140ms"/><speed ratio="1.0"/>Talk to me.<break time="450ms"/>',
    '<break time="30ms"/><speed ratio="0.95"/><emotion value="curious"/>Hey!<break time="110ms"/><speed ratio="1.0"/>What\'s going on?<break time="400ms"/>',
  ],
  ...LEGEND_INSTANT_GREETINGS,
} satisfies Record<CanonicalPersonaId, string[]>;

const DEFAULT_GREETINGS = [
  '<break time="40ms"/>[soft breath]<break time="60ms"/><speed ratio="0.9"/><emotion value="affectionate"/>Hey.<break time="150ms"/><speed ratio="1.0"/>What\'s going on?<break time="450ms"/>',
  '<break time="50ms"/><speed ratio="0.92"/><emotion value="affectionate"/>...hey.<break time="160ms"/><speed ratio="1.0"/>What\'s up?<break time="420ms"/>',
  '<break time="40ms"/><speed ratio="0.9"/><emotion value="affectionate"/>Hey.<break time="180ms"/><speed ratio="1.0"/>Talk to me.<break time="450ms"/>',
];

function resolvePersonaGreeting(personaId: string, ctx?: GreetingContext): string {
  const hour = ctx?.hour ?? new Date().getHours();
  if (personaId === 'ferni') return buildDynamicFerniGreeting(hour, ctx);
  if (personaId === 'nayan-patel') return buildDynamicNayanGreeting(hour, ctx);
  const profiled = buildProfiledPersonaGreeting(personaId, hour, ctx);
  if (profiled !== null) return profiled;
  return pick(INSTANT_GREETINGS[personaId] || DEFAULT_GREETINGS);
}

/** Generate a context-aware greeting for a persona. */
export function generateContextAwareGreeting(personaId: string, ctx: GreetingContext): string {
  return resolvePersonaGreeting(personaId, ctx);
}

/** Generate an instant greeting for a persona (used during prewarm). */
export function generateWarmGreeting(personaId: string, ctx?: GreetingContext): string {
  return resolvePersonaGreeting(personaId, ctx);
}

/** Pre-warm a greeting during agent initialization. */
export function prewarmGreeting(personaId: string): void {
  const greeting = generateWarmGreeting(personaId);
  warmGreetingCache = {
    greeting,
    personaId,
    generatedAt: Date.now(),
    isGeneric: true,
  };
  _log('debug', 'Prewarmed greeting', { personaId, greeting: greeting.slice(0, 30) });
}

/** Get the prewarmed greeting if available and not stale (>5 min). */
export function getWarmGreeting(personaId?: string): string | null {
  if (!warmGreetingCache) return null;

  const age = Date.now() - warmGreetingCache.generatedAt;
  if (age > 5 * 60 * 1000) {
    _log('debug', 'Warm greeting expired');
    warmGreetingCache = null;
    return null;
  }

  if (personaId && warmGreetingCache.personaId !== personaId) {
    _log('debug', 'Warm greeting persona mismatch', {
      cached: warmGreetingCache.personaId,
      requested: personaId,
    });
    return null;
  }

  return warmGreetingCache.greeting;
}

/** Clear the warm greeting cache. */
export function clearWarmGreeting(): void {
  warmGreetingCache = null;
}

/** Check if we have a valid warm greeting. */
export function hasWarmGreeting(personaId?: string): boolean {
  return getWarmGreeting(personaId) !== null;
}

/** Pre-warm greetings for all canonical personas during worker startup. */
export function prewarmGreetingsForAllPersonas(): void {
  const personas = Object.keys(INSTANT_GREETINGS);
  for (const personaId of personas) {
    const greeting = generateWarmGreeting(personaId);
    allPersonaGreetingsCache.set(personaId, greeting);
    _log('debug', 'Pre-cached greeting for persona', {
      personaId,
      greeting: greeting.slice(0, 30),
    });
  }
  prewarmGreeting('ferni');
  _log('info', 'All persona greetings pre-cached', { count: personas.length });
}

/** Get pre-cached greeting for any persona (falls back to on-demand generation). */
export function getPrewarmedGreetingForPersona(personaId: string): string {
  return allPersonaGreetingsCache.get(personaId) ?? generateWarmGreeting(personaId);
}

export default {
  generateWarmGreeting,
  generateContextAwareGreeting,
  prewarmGreeting,
  prewarmGreetingsForAllPersonas,
  getWarmGreeting,
  getPrewarmedGreetingForPersona,
  clearWarmGreeting,
  hasWarmGreeting,
};
