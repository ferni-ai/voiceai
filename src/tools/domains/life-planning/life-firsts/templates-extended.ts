/**
 * Life's Firsts Tracker — Personal, Cultural & Custom Milestone Templates (Part 2).
 *
 * @module tools/domains/life-planning/life-firsts/templates-extended
 */

import type { MilestoneCategory, MilestoneTemplate } from './types.js';
import { CORE_MILESTONE_TEMPLATES } from './templates-core.js';

const EXTENDED_MILESTONE_TEMPLATES: Record<
  | 'first-car'
  | 'first-pet'
  | 'first-solo-trip'
  | 'college-sendoff'
  | 'coming-of-age'
  | 'anniversary'
  | 'memorial'
  | 'other',
  MilestoneTemplate
> = {
  'first-car': {
    name: 'First Car',
    description: 'The freedom of your first wheels',
    defaultChecklist: [
      { task: 'Set budget', category: 'finance', completed: false },
      { task: 'Research options', category: 'research', completed: false },
      { task: 'Check insurance costs', category: 'finance', completed: false },
      { task: 'Get pre-approved for loan (if needed)', category: 'finance', completed: false },
      { task: 'Test drive at least 3 cars', category: 'shopping', completed: false },
      { task: 'Get vehicle history report (used)', category: 'research', completed: false },
      { task: 'Negotiate price', category: 'purchase', completed: false },
      { task: 'Complete purchase', category: 'purchase', completed: false },
      { task: 'Get insurance', category: 'admin', completed: false },
      { task: 'Register vehicle', category: 'admin', completed: false },
    ],
    tips: [
      'Best times to buy: end of month, end of quarter, end of model year',
      'Never pay sticker price',
      'Total cost of ownership matters more than purchase price',
      "Test drive in conditions you'll actually drive in",
    ],
    typicalTimeline: '2-4 weeks',
    budgetRange: { low: 5000, mid: 20000, high: 50000 },
  },
  'first-pet': {
    name: 'First Pet',
    description: 'Welcoming a furry (or scaly) family member',
    defaultChecklist: [
      { task: 'Research pet types and breeds', category: 'research', completed: false },
      { task: 'Evaluate lifestyle compatibility', category: 'planning', completed: false },
      { task: 'Budget for ongoing costs', category: 'finance', completed: false },
      { task: 'Pet-proof your home', category: 'preparation', completed: false },
      { task: 'Buy essential supplies', category: 'supplies', completed: false },
      { task: 'Find a veterinarian', category: 'health', completed: false },
      { task: 'Schedule first vet visit', category: 'health', completed: false },
      { task: 'Plan training approach', category: 'training', completed: false },
    ],
    tips: [
      "Adopt, don't shop - shelters have amazing pets",
      'Budget for unexpected vet bills',
      'Pets are 10-15 year commitments',
      'The first week is an adjustment - be patient',
    ],
    typicalTimeline: '1-4 weeks',
    budgetRange: { low: 300, mid: 1000, high: 3000 },
  },
  'first-solo-trip': {
    name: 'First Solo Trip',
    description: 'Your first adventure on your own',
    defaultChecklist: [
      { task: 'Choose destination', category: 'planning', completed: false },
      { task: 'Research safety considerations', category: 'safety', completed: false },
      { task: 'Book flights', category: 'travel', completed: false },
      { task: 'Book accommodations', category: 'travel', completed: false },
      { task: 'Plan itinerary (but stay flexible)', category: 'planning', completed: false },
      { task: 'Share itinerary with someone at home', category: 'safety', completed: false },
      { task: 'Get travel insurance', category: 'admin', completed: false },
      { task: 'Download offline maps', category: 'preparation', completed: false },
      { task: 'Pack light', category: 'packing', completed: false },
    ],
    tips: [
      'Start with somewhere relatively easy for your first solo trip',
      'Stay in social accommodations (hostels, Airbnb) if you want to meet people',
      'Trust your instincts about safety',
      'Solo travel is the best way to learn about yourself',
    ],
    typicalTimeline: '2-3 months',
    budgetRange: { low: 1000, mid: 3000, high: 10000 },
  },
  'college-sendoff': {
    name: 'College Send-off',
    description: 'Launching your child into their college adventure',
    defaultChecklist: [
      { task: 'Plan going-away party', category: 'celebration', completed: false },
      { task: 'Create dorm shopping list', category: 'supplies', completed: false },
      { task: 'Shop for dorm essentials', category: 'shopping', completed: false },
      { task: 'Set up banking/finances', category: 'finance', completed: false },
      { task: 'Plan move-in day', category: 'logistics', completed: false },
      { task: 'Create first care package', category: 'support', completed: false },
      { task: 'Establish communication expectations', category: 'family', completed: false },
      {
        task: 'Have "the talks" (health, safety, finances)',
        category: 'preparation',
        completed: false,
      },
    ],
    tips: [
      'Let them make decisions - this is their space',
      'Move-in day is emotional - bring tissues',
      'Set up regular check-in times',
      'Care packages are always appreciated',
    ],
    typicalTimeline: '2-3 months',
    budgetRange: { low: 500, mid: 2000, high: 5000 },
  },
  'coming-of-age': {
    name: 'Coming of Age Celebration',
    description: 'Cultural celebrations marking the transition to adulthood',
    defaultChecklist: [
      { task: 'Set date and reserve venue', category: 'venue', completed: false },
      { task: 'Book officiant/religious leader', category: 'ceremony', completed: false },
      { task: 'Plan ceremony details', category: 'ceremony', completed: false },
      { task: 'Send invitations', category: 'guests', completed: false },
      { task: 'Arrange attire', category: 'attire', completed: false },
      { task: 'Book catering', category: 'food', completed: false },
      { task: 'Plan entertainment', category: 'entertainment', completed: false },
      { task: 'Arrange photography/videography', category: 'memories', completed: false },
      { task: 'Plan party favors', category: 'details', completed: false },
    ],
    tips: [
      'Honor traditions while making it personal',
      'This is about the young person - involve them in decisions',
      'Start planning early - popular venues book quickly',
      'Balance religious/cultural elements with celebration',
    ],
    typicalTimeline: '6-12 months',
    budgetRange: { low: 3000, mid: 15000, high: 50000 },
  },
  anniversary: {
    name: 'Anniversary',
    description: 'Celebrating years together',
    defaultChecklist: [
      { task: 'Choose celebration style', category: 'planning', completed: false },
      { task: 'Make reservations', category: 'booking', completed: false },
      { task: 'Plan surprise element (if applicable)', category: 'surprise', completed: false },
      { task: 'Choose meaningful gift', category: 'gifts', completed: false },
      { task: 'Arrange childcare (if needed)', category: 'logistics', completed: false },
      { task: 'Create/gather memory items', category: 'memories', completed: false },
    ],
    tips: [
      'Big milestones (10, 25, 50) deserve big celebrations',
      'Recreating first date elements is always romantic',
      'Sometimes the best gift is dedicated time together',
    ],
    typicalTimeline: '2-4 weeks',
    budgetRange: { low: 100, mid: 500, high: 5000 },
  },
  memorial: {
    name: 'Memorial/Celebration of Life',
    description: 'Honoring and remembering someone special',
    defaultChecklist: [
      { task: 'Gather photos and memories', category: 'memories', completed: false },
      { task: 'Choose venue', category: 'venue', completed: false },
      { task: 'Plan order of service', category: 'ceremony', completed: false },
      { task: 'Invite speakers', category: 'program', completed: false },
      { task: 'Arrange catering', category: 'food', completed: false },
      { task: 'Create memory display', category: 'memories', completed: false },
      { task: 'Plan music/readings', category: 'ceremony', completed: false },
      { task: 'Arrange flowers', category: 'decor', completed: false },
    ],
    tips: [
      'Focus on celebrating their life, not just mourning',
      'Include their personality - humor if they were funny',
      "Delegate tasks - you don't have to do everything",
      "It's okay to not be okay",
    ],
    typicalTimeline: '1-2 weeks',
    budgetRange: { low: 500, mid: 3000, high: 15000 },
  },
  other: {
    name: 'Custom Milestone',
    description: 'Your unique life moment',
    defaultChecklist: [
      { task: 'Define what makes this special', category: 'planning', completed: false },
      { task: 'Set a celebration date', category: 'planning', completed: false },
      { task: 'Plan how to mark the occasion', category: 'celebration', completed: false },
    ],
    tips: [
      'Every milestone deserves recognition',
      'Make it personal to you',
      'Document the moment',
    ],
    typicalTimeline: 'Varies',
    budgetRange: { low: 0, mid: 500, high: 5000 },
  },
};

export const MILESTONE_TEMPLATES: Record<MilestoneCategory, MilestoneTemplate> = {
  ...CORE_MILESTONE_TEMPLATES,
  ...EXTENDED_MILESTONE_TEMPLATES,
};
