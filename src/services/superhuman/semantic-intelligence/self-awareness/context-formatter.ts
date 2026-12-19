/**
 * Prompt-context formatting for Self-Awareness Intelligence.
 *
 * @module services/superhuman/semantic-intelligence/self-awareness/context-formatter
 */

import { getGaps, getUnsurfacedBlindSpots } from './blind-spots-and-gaps.js';
import type { CognitiveDistortionProfile } from './types.js';
import {
  getDistortionProfile,
  getMisalignedValues,
  getValuesAlignment,
} from './values-and-distortions.js';

const DISTORTION_LABELS: Record<string, string> = {
  all_or_nothing: 'all-or-nothing thinking',
  catastrophizing: 'catastrophizing',
  mind_reading: 'mind reading',
  fortune_telling: 'fortune telling',
  should_statements: '"should" statements',
  personalization: 'personalization',
  overgeneralization: 'overgeneralization',
  mental_filtering: 'mental filtering',
  discounting_positives: 'discounting positives',
  emotional_reasoning: 'emotional reasoning',
};

function appendDistortionSection(
  lines: string[],
  distortions: CognitiveDistortionProfile | null
): void {
  if (!distortions?.primaryDistortion) return;

  lines.push('🧠 THINKING PATTERNS:');
  const primaryName =
    DISTORTION_LABELS[distortions.primaryDistortion] ?? distortions.primaryDistortion;
  lines.push(`  Primary pattern: ${primaryName}`);

  const data = distortions.distortions.get(distortions.primaryDistortion);
  if (data && data.recentExamples.length > 0) {
    lines.push(`  Recent example: "${data.recentExamples[0]}"`);
  }
  lines.push('');
}

export async function formatSelfAwarenessContext(userId: string): Promise<string> {
  const [blindSpots, gaps, values, distortions] = await Promise.all([
    getUnsurfacedBlindSpots(userId),
    getGaps(userId),
    getValuesAlignment(userId),
    getDistortionProfile(userId),
  ]);

  const lines = [
    '═══════════════════════════════════════════════════════════',
    'SELF-AWARENESS INTELLIGENCE - Help them see clearly',
    '═══════════════════════════════════════════════════════════',
    '',
  ];

  if (blindSpots.length > 0) {
    lines.push('🔍 POTENTIAL BLIND SPOTS (surface very gently if relevant):');
    for (const b of blindSpots.slice(0, 2)) {
      lines.push(`  - ${b.pattern}`);
      lines.push(`    (${b.occurrences} instances, ${Math.round(b.confidence * 100)}% confidence)`);
    }
    lines.push('');
  }

  if (gaps.length > 0) {
    lines.push('📊 PERCEPTION GAPS:');
    for (const g of gaps.slice(0, 2)) {
      lines.push(`  - ${g.gapDescription}`);
    }
    lines.push('');
  }

  if (values && values.overallAlignment < 0.5) {
    const misaligned = await getMisalignedValues(userId);
    if (misaligned.length > 0) {
      lines.push('⚖️ VALUES vs BEHAVIOR:');
      for (const v of misaligned.slice(0, 2)) {
        lines.push(`  - States "${v.value}" as important, yet observed behavior diverges:`);
        for (const ex of v.examples.slice(0, 2)) {
          lines.push(`    ${ex}`);
        }
      }
      lines.push('');
    }
  }

  appendDistortionSection(lines, distortions);

  lines.push('NOTE: Surface these insights with extreme care and empathy.');
  lines.push('═══════════════════════════════════════════════════════════');

  return lines.join('\n');
}
