/**
 * Life Event Impact Patterns catalog for Predictive Personal Modeling.
 */

interface LifeEventImpactArea {
  readonly area: string;
  readonly impact: 'major' | 'moderate' | 'minor';
  readonly duration: string;
  readonly peakTime: string;
}

export interface LifeEventPattern {
  readonly areas: readonly LifeEventImpactArea[];
  readonly preparation: readonly string[];
  readonly warnings: readonly string[];
  readonly recovery: string;
}

export const LIFE_EVENT_PATTERNS: Record<string, LifeEventPattern> = {
  job_change: {
    areas: [
      { area: 'Income', impact: 'major', duration: 'permanent', peakTime: 'immediate' },
      { area: 'Stress', impact: 'major', duration: '3-6 months', peakTime: 'first month' },
      { area: 'Relationships', impact: 'moderate', duration: '6 months', peakTime: '2-3 months' },
      { area: 'Identity', impact: 'moderate', duration: '6-12 months', peakTime: '3-6 months' },
      { area: 'Habits', impact: 'major', duration: '2-3 months', peakTime: 'first month' },
    ],
    preparation: [
      'Build 6-month emergency fund',
      'Document your current routines',
      'Strengthen key relationships before the change',
    ],
    warnings: [
      'Existing habits will be disrupted - expect this',
      'Decision quality decreases during high-stress transitions',
      "Don't make other big decisions for 3 months",
    ],
    recovery: '3-6 months to new normal',
  },
  move: {
    areas: [
      { area: 'Routines', impact: 'major', duration: '2-3 months', peakTime: 'first month' },
      { area: 'Relationships', impact: 'major', duration: '6-12 months', peakTime: '3-6 months' },
      { area: 'Finances', impact: 'major', duration: '3 months', peakTime: 'first month' },
      { area: 'Mental health', impact: 'moderate', duration: '6 months', peakTime: '2-3 months' },
    ],
    preparation: [
      'Identify anchor habits that travel with you',
      'Schedule regular calls with important people',
      'Budget for hidden costs (30% more than expected)',
    ],
    warnings: [
      'Loneliness peaks at 3-6 months, not immediately',
      'Takes ~2 years to rebuild social network',
      'Expect productivity dip for 2-3 months',
    ],
    recovery: '6-12 months to feel settled',
  },
  health_change: {
    areas: [
      { area: 'Energy', impact: 'major', duration: 'varies', peakTime: 'first 3 months' },
      { area: 'Mood', impact: 'major', duration: '6+ months', peakTime: 'first month' },
      { area: 'Relationships', impact: 'moderate', duration: 'ongoing', peakTime: '1-2 months' },
      { area: 'Finances', impact: 'moderate', duration: 'ongoing', peakTime: '2-3 months' },
      { area: 'Identity', impact: 'major', duration: '12+ months', peakTime: '3-6 months' },
    ],
    preparation: [
      'Build support system before you need it',
      'Simplify other areas of life',
      "Document what helps and what doesn't",
    ],
    warnings: [
      'Grief is normal even for non-terminal changes',
      'Others may not understand the invisible impacts',
      'Recovery is rarely linear',
    ],
    recovery: 'Highly individual - be patient',
  },
  relationship_start: {
    areas: [
      {
        area: 'Time allocation',
        impact: 'major',
        duration: 'permanent',
        peakTime: 'first 6 months',
      },
      { area: 'Friendships', impact: 'moderate', duration: '6-12 months', peakTime: '3-6 months' },
      { area: 'Finances', impact: 'moderate', duration: 'permanent', peakTime: '6-12 months' },
      { area: 'Habits', impact: 'moderate', duration: '3-6 months', peakTime: '2-3 months' },
    ],
    preparation: [
      'Maintain existing friendships intentionally',
      'Discuss financial approaches early',
      'Keep some individual identity/activities',
    ],
    warnings: [
      'NRE (new relationship energy) skews judgment',
      'Existing habits often slip - protect keystones',
      "Don't make major decisions in first 6 months",
    ],
    recovery: 'N/A - this is a positive event',
  },
  relationship_end: {
    areas: [
      {
        area: 'Emotional wellbeing',
        impact: 'major',
        duration: '6-12 months',
        peakTime: '1-3 months',
      },
      { area: 'Social network', impact: 'major', duration: '6+ months', peakTime: '2-4 months' },
      { area: 'Finances', impact: 'major', duration: '6 months', peakTime: 'immediate' },
      { area: 'Identity', impact: 'major', duration: '12+ months', peakTime: '3-6 months' },
      { area: 'Productivity', impact: 'major', duration: '3-6 months', peakTime: '1-2 months' },
    ],
    preparation: [
      'Secure financial independence',
      'Identify your support people',
      'Lower expectations for productivity',
    ],
    warnings: [
      'Major decisions during grief are often regretted',
      'The "I\'m fine" phase is often followed by delayed grief',
      'Recovery is not linear - expect waves',
    ],
    recovery: '6-18 months depending on duration/intensity',
  },
  financial_windfall: {
    areas: [
      {
        area: 'Stress (initially)',
        impact: 'moderate',
        duration: '1-3 months',
        peakTime: 'first month',
      },
      { area: 'Relationships', impact: 'moderate', duration: '6+ months', peakTime: '2-4 months' },
      { area: 'Decision quality', impact: 'major', duration: '3 months', peakTime: 'first month' },
      {
        area: 'Lifestyle inflation',
        impact: 'major',
        duration: 'permanent',
        peakTime: '3-6 months',
      },
    ],
    preparation: [
      'Wait 3-6 months before major decisions',
      'Tell as few people as possible',
      'Work with a fee-only financial advisor',
    ],
    warnings: [
      '70% of lottery winners end up worse off',
      'Lifestyle inflation is the #1 danger',
      'Money amplifies existing patterns - good and bad',
    ],
    recovery: 'N/A - focus on not creating problems',
  },
  child: {
    areas: [
      { area: 'Sleep', impact: 'major', duration: '2+ years', peakTime: 'first year' },
      { area: 'Relationship', impact: 'major', duration: 'permanent', peakTime: 'first 2 years' },
      { area: 'Finances', impact: 'major', duration: 'permanent', peakTime: 'ongoing' },
      { area: 'Identity', impact: 'major', duration: 'permanent', peakTime: 'first year' },
      { area: 'Time', impact: 'major', duration: 'permanent', peakTime: 'first 5 years' },
    ],
    preparation: [
      'Build habits NOW that can survive sleep deprivation',
      'Strengthen relationship before baby arrives',
      'Build financial buffer for unexpected costs',
    ],
    warnings: [
      'Everything takes 3x longer than expected',
      'Relationship satisfaction typically dips - this is normal',
      "Self-care isn't selfish, it's necessary",
    ],
    recovery: 'New normal emerges around 6-12 months',
  },
  retirement: {
    areas: [
      { area: 'Identity', impact: 'major', duration: '12-24 months', peakTime: '3-6 months' },
      { area: 'Purpose', impact: 'major', duration: '12+ months', peakTime: '6-12 months' },
      {
        area: 'Social connections',
        impact: 'major',
        duration: 'permanent',
        peakTime: '6-12 months',
      },
      { area: 'Health', impact: 'moderate', duration: 'permanent', peakTime: '12+ months' },
    ],
    preparation: [
      'Develop identity beyond work BEFORE retiring',
      'Build social connections outside work',
      'Have a "to" not just "from" - retire TO something',
    ],
    warnings: [
      'Depression peaks 6-12 months after retirement',
      'Health often declines without structure',
      'Marital stress increases with more time together',
    ],
    recovery: '12-24 months to find new rhythm',
  },
  education_start: {
    areas: [
      { area: 'Time', impact: 'major', duration: 'program length', peakTime: 'first semester' },
      { area: 'Finances', impact: 'major', duration: 'program length+', peakTime: 'ongoing' },
      { area: 'Stress', impact: 'major', duration: 'program length', peakTime: 'finals/deadlines' },
      {
        area: 'Relationships',
        impact: 'moderate',
        duration: 'program length',
        peakTime: 'first 6 months',
      },
    ],
    preparation: [
      'Build sustainable study habits before starting',
      'Communicate expectations with family/friends',
      'Create financial plan for the full duration',
    ],
    warnings: [
      'Imposter syndrome is normal and temporary',
      'Protect sleep - it affects learning more than extra study time',
      "First semester grades don't predict success",
    ],
    recovery: 'Adjustment within first semester',
  },
  financial_loss: {
    areas: [
      { area: 'Stress', impact: 'major', duration: '6-12 months', peakTime: 'first 3 months' },
      { area: 'Relationships', impact: 'moderate', duration: '6 months', peakTime: '2-4 months' },
      { area: 'Decision quality', impact: 'major', duration: '3 months', peakTime: 'first month' },
      { area: 'Identity', impact: 'moderate', duration: '6+ months', peakTime: '2-4 months' },
    ],
    preparation: [
      'Separate self-worth from net worth',
      'Focus on what you can control',
      'Avoid compounding with bad decisions',
    ],
    warnings: [
      'Shame leads to isolation - stay connected',
      'Recovery often takes longer than expected',
      "Don't try to 'make it back' through risk",
    ],
    recovery: '6-24 months depending on severity',
  },
};
