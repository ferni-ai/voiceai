/**
 * Values-behavior alignment and cognitive distortion tracking.
 *
 * @module services/superhuman/semantic-intelligence/self-awareness/values-and-distortions
 */

import {
  loadDistortionProfile,
  loadValuesAlignment,
  saveDistortionProfile,
  saveValuesAlignment,
} from './persistence.js';
import {
  distortionCache,
  valuesCache,
  type CognitiveDistortion,
  type CognitiveDistortionProfile,
  type ValuesBehaviorAlignment,
} from './types.js';

const DISTORTION_PATTERNS: Array<{
  distortion: CognitiveDistortion;
  patterns: RegExp[];
}> = [
  {
    distortion: 'all_or_nothing',
    patterns: [
      /\b(always|never|completely|totally|nothing|everything|everyone|no one)\b/i,
      /\b(ruined|perfect|disaster|failure)\b/i,
    ],
  },
  {
    distortion: 'catastrophizing',
    patterns: [
      /\bwhat if\b.*\b(terrible|horrible|disaster|worst|awful)\b/i,
      /\bgoing to be (terrible|horrible|a disaster)\b/i,
      /\bcan't handle|won't survive|end of the world\b/i,
    ],
  },
  {
    distortion: 'mind_reading',
    patterns: [
      /\bthey (probably )?(think|believe|feel)\b/i,
      /\bI know (they|he|she) (thinks|believes|feels)\b/i,
      /\bthey must (think|hate|dislike)\b/i,
    ],
  },
  {
    distortion: 'fortune_telling',
    patterns: [
      /\bI know (it will|this will|things will)\b/i,
      /\bit's going to (fail|go wrong|be terrible)\b/i,
      /\bwon't work\b/i,
    ],
  },
  {
    distortion: 'should_statements',
    patterns: [
      /\bi (should|shouldn't|must|have to|need to)\b/i,
      /\bthey (should|shouldn't|must|ought to)\b/i,
    ],
  },
  {
    distortion: 'personalization',
    patterns: [
      /\bmy fault\b/i,
      /\bbecause of me\b/i,
      /\bI made (them|it|this)\b/i,
      /\bif I had(n't)?\b.*\bwouldn't have\b/i,
    ],
  },
  {
    distortion: 'overgeneralization',
    patterns: [
      /\bthis always happens\b/i,
      /\beveryone (does|is|thinks)\b/i,
      /\bnothing ever\b/i,
      /\beverything (is|goes)\b.*\b(wrong|bad)\b/i,
    ],
  },
  {
    distortion: 'emotional_reasoning',
    patterns: [
      /\bI feel (like I'm|stupid|worthless|a failure)\b/i,
      /\bI feel .*, so (I am|it must be|it's true)\b/i,
    ],
  },
];

export async function recordStatedValue(
  userId: string,
  value: string,
  context: string
): Promise<void> {
  let alignment = valuesCache.get(userId) ?? (await loadValuesAlignment(userId));

  alignment ??= {
    userId,
    statedValues: [],
    alignmentScores: new Map(),
    overallAlignment: 0.5,
    lastUpdated: new Date(),
  };

  const normalized = value.toLowerCase();
  alignment.statedValues.push({ value: normalized, statedAt: new Date(), context });

  if (!alignment.alignmentScores.has(normalized)) {
    alignment.alignmentScores.set(normalized, {
      value: normalized,
      alignedBehaviors: 0,
      misalignedBehaviors: 0,
      score: 0.5,
      examples: [],
    });
  }

  alignment.lastUpdated = new Date();
  await saveValuesAlignment(userId, alignment);
  valuesCache.set(userId, alignment);
}

export async function recordValueBehavior(
  userId: string,
  value: string,
  behavior: string,
  aligned: boolean
): Promise<void> {
  const alignment = valuesCache.get(userId) ?? (await loadValuesAlignment(userId));
  if (!alignment) return;

  const valueData = alignment.alignmentScores.get(value.toLowerCase());
  if (!valueData) return;

  if (aligned) {
    valueData.alignedBehaviors++;
  } else {
    valueData.misalignedBehaviors++;
  }

  const total = valueData.alignedBehaviors + valueData.misalignedBehaviors;
  valueData.score = total > 0 ? valueData.alignedBehaviors / total : 0.5;
  valueData.examples.push(`${aligned ? '✓' : '✗'} ${behavior}`);
  valueData.examples = valueData.examples.slice(-5);

  let totalScore = 0;
  let count = 0;
  for (const v of alignment.alignmentScores.values()) {
    if (v.alignedBehaviors + v.misalignedBehaviors >= 2) {
      totalScore += v.score;
      count++;
    }
  }
  alignment.overallAlignment = count > 0 ? totalScore / count : 0.5;
  alignment.lastUpdated = new Date();

  await saveValuesAlignment(userId, alignment);
  valuesCache.set(userId, alignment);
}

export async function getValuesAlignment(userId: string): Promise<ValuesBehaviorAlignment | null> {
  const cached = valuesCache.get(userId);
  if (cached) return cached;
  return loadValuesAlignment(userId);
}

export async function getMisalignedValues(
  userId: string
): Promise<Array<{ value: string; score: number; examples: string[] }>> {
  const alignment = await getValuesAlignment(userId);
  if (!alignment) return [];

  return [...alignment.alignmentScores.values()]
    .filter((v) => v.score < 0.4 && v.alignedBehaviors + v.misalignedBehaviors >= 3)
    .map((v) => ({ value: v.value, score: v.score, examples: v.examples }));
}

export function detectDistortions(text: string): CognitiveDistortion[] {
  const detected: CognitiveDistortion[] = [];
  for (const { distortion, patterns } of DISTORTION_PATTERNS) {
    if (patterns.some((p) => p.test(text))) {
      detected.push(distortion);
    }
  }
  return detected;
}

export async function recordDistortions(
  userId: string,
  text: string
): Promise<CognitiveDistortion[]> {
  const detected = detectDistortions(text);
  if (detected.length === 0) return [];

  let profile = distortionCache.get(userId) ?? (await loadDistortionProfile(userId));
  profile ??= {
    userId,
    distortions: new Map(),
    reductionTrend: 0,
    lastUpdated: new Date(),
  };

  const now = new Date();
  for (const distortion of detected) {
    const existing = profile.distortions.get(distortion) ?? {
      count: 0,
      recentExamples: [],
      lastSeen: now,
    };
    existing.count++;
    existing.recentExamples.push(text.slice(0, 100));
    existing.recentExamples = existing.recentExamples.slice(-5);
    existing.lastSeen = now;
    profile.distortions.set(distortion, existing);
  }

  let maxCount = 0;
  for (const [distortion, data] of profile.distortions) {
    if (data.count > maxCount) {
      maxCount = data.count;
      profile.primaryDistortion = distortion;
    }
  }

  profile.lastUpdated = now;
  await saveDistortionProfile(userId, profile);
  distortionCache.set(userId, profile);
  return detected;
}

export async function getDistortionProfile(
  userId: string
): Promise<CognitiveDistortionProfile | null> {
  const cached = distortionCache.get(userId);
  if (cached) return cached;
  return loadDistortionProfile(userId);
}
