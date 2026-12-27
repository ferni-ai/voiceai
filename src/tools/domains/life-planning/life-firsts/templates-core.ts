/**
 * Life's Firsts Tracker — Major Life Milestone Templates (Part 1).
 *
 * @module tools/domains/life-planning/life-firsts/templates-core
 */

import type { MilestoneTemplate } from './types.js';

export const CORE_MILESTONE_TEMPLATES: Record<
  | 'first-home'
  | 'first-baby'
  | 'wedding'
  | 'engagement'
  | 'graduation'
  | 'milestone-birthday'
  | 'retirement'
  | 'first-job',
  MilestoneTemplate
> = {
  'first-home': {
    name: 'First Home',
    description: 'The journey to your first home - from house hunting to housewarming',
    defaultChecklist: [
      { task: 'Get pre-approved for mortgage', category: 'finance', completed: false },
      { task: 'Define must-haves vs nice-to-haves', category: 'planning', completed: false },
      { task: 'Research neighborhoods', category: 'research', completed: false },
      { task: 'Find a real estate agent', category: 'team', completed: false },
      { task: 'Start house hunting', category: 'search', completed: false },
      { task: 'Make an offer', category: 'purchase', completed: false },
      { task: 'Home inspection', category: 'purchase', completed: false },
      { task: 'Final walkthrough', category: 'purchase', completed: false },
      { task: 'Close on the house', category: 'purchase', completed: false },
      { task: 'Plan the move', category: 'moving', completed: false },
      { task: 'Change address everywhere', category: 'admin', completed: false },
      { task: 'Set up utilities', category: 'admin', completed: false },
      { task: 'Plan housewarming party', category: 'celebration', completed: false },
    ],
    tips: [
      'Keep housing costs below 28% of gross income',
      'Have 6 months expenses saved BEYOND your down payment',
      'Get pre-approved before you fall in love with a house',
      "Don't skip the home inspection - ever",
    ],
    typicalTimeline: '3-6 months',
    budgetRange: { low: 5000, mid: 15000, high: 50000 },
  },
  'first-baby': {
    name: 'First Baby',
    description: 'Preparing for your newest family member',
    defaultChecklist: [
      { task: 'Choose a healthcare provider/OB', category: 'health', completed: false },
      { task: 'Start prenatal vitamins', category: 'health', completed: false },
      { task: 'Plan the baby shower', category: 'celebration', completed: false },
      { task: 'Create baby registry', category: 'planning', completed: false },
      { task: 'Set up nursery', category: 'preparation', completed: false },
      { task: 'Choose a pediatrician', category: 'health', completed: false },
      { task: 'Take childbirth class', category: 'education', completed: false },
      { task: 'Pack hospital bag', category: 'preparation', completed: false },
      { task: 'Install car seat', category: 'safety', completed: false },
      { task: 'Childproof the home', category: 'safety', completed: false },
      { task: 'Set up parental leave', category: 'work', completed: false },
      { task: 'Stock up on essentials', category: 'supplies', completed: false },
      { task: 'Plan meal prep/help schedule', category: 'support', completed: false },
    ],
    tips: [
      "You don't need everything on day one - babies need very little at first",
      'Accept help when offered',
      'Sleep when the baby sleeps (really!)',
      'Second-hand items are perfectly fine for most things',
    ],
    typicalTimeline: '9 months',
    budgetRange: { low: 2000, mid: 8000, high: 20000 },
  },
  wedding: {
    name: 'Wedding',
    description: 'Planning your big day from engagement to "I do"',
    defaultChecklist: [
      { task: 'Set the budget', category: 'finance', completed: false },
      { task: 'Choose a date', category: 'planning', completed: false },
      { task: 'Book the venue', category: 'venue', completed: false },
      { task: 'Send save-the-dates', category: 'guests', completed: false },
      { task: 'Choose wedding party', category: 'people', completed: false },
      { task: 'Book photographer/videographer', category: 'vendors', completed: false },
      { task: 'Book caterer', category: 'vendors', completed: false },
      { task: 'Choose officiant', category: 'ceremony', completed: false },
      { task: 'Find attire (dress/suit)', category: 'attire', completed: false },
      { task: 'Plan ceremony details', category: 'ceremony', completed: false },
      { task: 'Create registry', category: 'gifts', completed: false },
      { task: 'Send invitations', category: 'guests', completed: false },
      { task: 'Book honeymoon', category: 'travel', completed: false },
      { task: 'Final fittings', category: 'attire', completed: false },
      { task: 'Rehearsal dinner', category: 'events', completed: false },
      { task: 'Marriage license', category: 'legal', completed: false },
    ],
    tips: [
      'Book venue and photographer first - they fill up fastest',
      'Fridays and Sundays are often cheaper than Saturdays',
      'Have a rain/backup plan for outdoor weddings',
      'The best weddings are about the couple, not the Pinterest board',
    ],
    typicalTimeline: '12-18 months',
    budgetRange: { low: 5000, mid: 30000, high: 100000 },
  },
  engagement: {
    name: 'Engagement',
    description: 'Planning the perfect proposal',
    defaultChecklist: [
      { task: 'Determine ring style preferences', category: 'ring', completed: false },
      { task: 'Set ring budget', category: 'finance', completed: false },
      { task: 'Shop for ring', category: 'ring', completed: false },
      { task: 'Plan the proposal location', category: 'planning', completed: false },
      { task: 'Arrange proposal logistics', category: 'logistics', completed: false },
      { task: 'Consider photographer for moment', category: 'memory', completed: false },
      { task: 'Plan post-proposal celebration', category: 'celebration', completed: false },
      { task: 'Think about who to tell first', category: 'announcement', completed: false },
    ],
    tips: [
      'Pay attention to hints about ring preferences',
      'The proposal should reflect your relationship, not social media trends',
      'Have the ring insured immediately',
      'The element of surprise matters less than the sincerity',
    ],
    typicalTimeline: '1-3 months planning',
    budgetRange: { low: 1000, mid: 5000, high: 20000 },
  },
  graduation: {
    name: 'Graduation',
    description: 'Celebrating academic achievement',
    defaultChecklist: [
      { task: 'Order cap and gown', category: 'attire', completed: false },
      { task: 'Send graduation announcements', category: 'announcements', completed: false },
      { task: 'Plan graduation party', category: 'celebration', completed: false },
      { task: 'Create guest list', category: 'guests', completed: false },
      { task: 'Book venue/reserve backyard', category: 'venue', completed: false },
      { task: 'Order party supplies', category: 'supplies', completed: false },
      { task: 'Plan catering/food', category: 'food', completed: false },
      { task: 'Create photo slideshow', category: 'memories', completed: false },
      { task: 'Thank-you cards', category: 'etiquette', completed: false },
    ],
    tips: [
      'Order announcements early - they take time to print and mail',
      'A simple party with good food beats an elaborate one with stress',
      'Capture the moments - hire a photographer or designate someone',
      'Write thank-you notes promptly',
    ],
    typicalTimeline: '2-3 months',
    budgetRange: { low: 500, mid: 2000, high: 10000 },
  },
  'milestone-birthday': {
    name: 'Milestone Birthday',
    description: 'Celebrating the big ones - 1, 16, 18, 21, 30, 40, 50, 60+',
    defaultChecklist: [
      { task: 'Choose party style/theme', category: 'planning', completed: false },
      { task: 'Create guest list', category: 'guests', completed: false },
      { task: 'Book venue', category: 'venue', completed: false },
      { task: 'Send invitations', category: 'invites', completed: false },
      { task: 'Plan menu/catering', category: 'food', completed: false },
      { task: 'Order cake', category: 'food', completed: false },
      { task: 'Plan decorations', category: 'decor', completed: false },
      { task: 'Arrange entertainment', category: 'entertainment', completed: false },
      { task: 'Plan speeches/toasts', category: 'program', completed: false },
      { task: 'Create memory book/slideshow', category: 'memories', completed: false },
    ],
    tips: [
      'Milestone birthdays deserve recognition - make them feel special',
      'Collect memories and messages from friends and family',
      "Consider a surprise element if they'd enjoy it",
      "It's not about age - it's about celebrating the person",
    ],
    typicalTimeline: '1-2 months',
    budgetRange: { low: 300, mid: 1500, high: 10000 },
  },
  retirement: {
    name: 'Retirement',
    description: 'Celebrating a career and launching the next chapter',
    defaultChecklist: [
      { task: 'Plan retirement party', category: 'celebration', completed: false },
      {
        task: 'Create guest list (colleagues, friends, family)',
        category: 'guests',
        completed: false,
      },
      { task: 'Gather career highlights/stories', category: 'memories', completed: false },
      { task: 'Plan speeches and recognition', category: 'program', completed: false },
      { task: 'Create memory book from coworkers', category: 'gifts', completed: false },
      { task: 'Plan gift or group contribution', category: 'gifts', completed: false },
      { task: 'Book venue', category: 'venue', completed: false },
      { task: 'Plan "next chapter" celebration element', category: 'future', completed: false },
    ],
    tips: [
      'Focus on celebrating achievements, not "getting old"',
      "Include plans for what's next - retirement is a beginning",
      'Collect written memories from colleagues',
      'Make it personal - generic retirement parties are forgettable',
    ],
    typicalTimeline: '1-2 months',
    budgetRange: { low: 500, mid: 2000, high: 8000 },
  },
  'first-job': {
    name: 'First Job',
    description: 'Celebrating the start of a career',
    defaultChecklist: [
      { task: 'Plan celebration dinner', category: 'celebration', completed: false },
      { task: 'Set up professional wardrobe', category: 'preparation', completed: false },
      { task: 'Prepare first day logistics', category: 'logistics', completed: false },
      { task: 'Set up 401k/benefits', category: 'finance', completed: false },
      { task: 'Create budget with new income', category: 'finance', completed: false },
    ],
    tips: [
      'This is a big deal - celebrate it!',
      'Start retirement savings from day one, even small amounts',
      'First impressions matter - be prepared and professional',
    ],
    typicalTimeline: '1-2 weeks',
    budgetRange: { low: 100, mid: 500, high: 2000 },
  },
};
