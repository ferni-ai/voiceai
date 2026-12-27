/**
 * Memorable moment extraction and merging for meaningful-silence callbacks.
 * Extracted from meaningful-silence.ts to keep the main silence orchestrator modular.
 *
 * @module personas/meaningful-silence-moments
 */

import { extractMemorableMoments as extractFromUnified } from './unified-moment-detection.js';

const MEMORABLE_PATTERNS = [
  {
    pattern:
      /\b(?:my|our)\s+(mom|mother|dad|father|wife|husband|spouse|son|daughter|kid|child|brother|sister|grandma|grandfather|grandmother|grandpa|baby)\b/i,
    category: 'family',
  },
  { pattern: /\b(?:named?|called?)\s+(\w+)/i, category: 'name' },
  { pattern: /\b(?:getting|got)\s+(?:married|engaged|divorced)/i, category: 'life_event' },
  { pattern: /\b(?:expecting|pregnant|having)\s+(?:a\s+)?(?:baby|child)/i, category: 'life_event' },
  { pattern: /\b(?:retiring|retired|retirement)/i, category: 'life_event' },
  { pattern: /\b(?:moving|moved)\s+(?:to|from)/i, category: 'life_event' },
  {
    pattern: /\b(?:starting|started)\s+(?:a\s+)?(?:new\s+)?(?:job|business|company)/i,
    category: 'life_event',
  },
  { pattern: /\b(?:lost|passed|died|death)/i, category: 'loss' },
  { pattern: /\b(?:worried|scared|afraid|anxious|nervous)\s+(?:about|that)/i, category: 'fear' },
  { pattern: /\b(?:dream|hope|wish|want)\s+(?:to|is|was)/i, category: 'dream' },
  { pattern: /\b(?:struggling|struggle)\s+with/i, category: 'struggle' },
  { pattern: /\b(?:proud|excited|happy)\s+(?:about|that|of)/i, category: 'joy' },
  { pattern: /(\d+)\s+years?\s+(?:old|ago|married|together)/i, category: 'time_detail' },
  { pattern: /\b(?:first|only|last)\s+(?:time|child|job|house|home|car)/i, category: 'milestone' },
];

/**
 * Extract memorable moments from user message.
 * Delegates to unified moment detection and supplements with local patterns.
 */
export function extractMemorableMoments(message: string): string[] {
  const unifiedDetails = extractFromUnified(message);
  const localMoments: string[] = [];
  const messageLower = message.toLowerCase();

  for (const { pattern, category } of MEMORABLE_PATTERNS) {
    const match = message.match(pattern);
    if (!match) continue;

    switch (category) {
      case 'family':
        if (match[1]) localMoments.push(`your ${match[1].toLowerCase()}`);
        break;
      case 'name':
        if (match[1] && match[1].length > 2) localMoments.push(match[1]);
        break;
      case 'life_event':
        if (messageLower.includes('married') || messageLower.includes('engaged')) {
          localMoments.push('getting married');
        } else if (messageLower.includes('baby') || messageLower.includes('pregnant')) {
          localMoments.push('the baby');
        } else if (messageLower.includes('retir')) {
          localMoments.push('retirement');
        } else if (messageLower.includes('mov')) {
          localMoments.push('the move');
        } else if (messageLower.includes('job') || messageLower.includes('business')) {
          localMoments.push('the new job');
        }
        break;
      case 'loss':
        localMoments.push('your loss');
        break;
      case 'fear': {
        const fearMatch = message.match(
          /(?:worried|scared|afraid|anxious|nervous)\s+(?:about|that)\s+(.{10,50})/i
        );
        if (fearMatch) localMoments.push(fearMatch[1].replace(/[.,!?].*/, '').trim());
        break;
      }
      case 'dream': {
        const dreamMatch = message.match(/(?:dream|hope|wish|want)\s+(?:to|is|was)\s+(.{10,50})/i);
        if (dreamMatch) {
          localMoments.push(`wanting to ${dreamMatch[1].replace(/[.,!?].*/, '').trim()}`);
        }
        break;
      }
      case 'milestone':
        if (messageLower.includes('first')) {
          const firstMatch = message.match(/first\s+(\w+)/i);
          if (firstMatch) localMoments.push(`your first ${firstMatch[1].toLowerCase()}`);
        }
        break;
    }
  }

  return [...new Set([...unifiedDetails, ...localMoments])].slice(0, 5);
}

/** Merge new memorable moments with existing ones, keeping the 5 most recent. */
export function mergeMemorableMoments(existing: string[], newMoments: string[]): string[] {
  return [...new Set([...newMoments, ...existing])].slice(0, 5);
}
