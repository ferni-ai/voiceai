/**
 * Founders Journey Types & Dev/Emulator Fixtures
 *
 * Shared response shapes and dev/emulator mock fixtures for the Founders
 * Journey endpoints under `/api/garden/*`.
 *
 * @module api/garden/founders-mock-data
 */

export interface FounderStatsData {
  totalFounders: number;
  thisMonthFounders: number;
  conversationsSupported: number;
  conversationsThisMonth: number;
  featuresUnlocked: string[];
  monthlyRecurring: number;
}

export interface FounderData {
  id: string;
  displayName: string | null;
  initials: string;
  joinedAt: string;
  tier: 'seed' | 'sprout' | 'tree' | 'forest';
  isEarlyBird: boolean;
  badge?: 'og' | 'champion' | 'believer';
}

export interface FounderStoryData {
  id: string;
  quote: string;
  attribution: string;
  memberSince: string;
  theme: 'gratitude' | 'impact' | 'journey' | 'community';
}

export interface MilestoneData {
  id: string;
  target: number;
  current: number;
  type: 'founders' | 'conversations' | 'features' | 'streak';
  title: string;
  celebration: string;
  reached: boolean;
  reachedAt?: string;
}

export interface PersonalImpactData {
  userId: string;
  memberSince: string;
  totalContributed: number;
  conversationsEnabled: number;
  percentileRank: number;
  streak: number;
  badges: Array<{ id: string; name: string; description: string; earnedAt: string; icon: string }>;
  impact: {
    conversationsThisMonth: number;
    familiesHelped: number;
    featuresYouUnlocked: string[];
  };
}

export const MOCK_FOUNDER_STATS: FounderStatsData = {
  totalFounders: 147,
  thisMonthFounders: 23,
  conversationsSupported: 62847,
  conversationsThisMonth: 4521,
  featuresUnlocked: ['voice-enrollment', 'spotify-integration', 'calendar-sync', 'habit-tracking'],
  monthlyRecurring: 2340,
};

export const MOCK_FOUNDERS: FounderData[] = [
  {
    id: 'f1',
    displayName: 'Sarah',
    initials: 'S',
    joinedAt: '2024-01-15',
    tier: 'forest',
    isEarlyBird: true,
    badge: 'og',
  },
  {
    id: 'f2',
    displayName: 'Michael',
    initials: 'M',
    joinedAt: '2024-02-01',
    tier: 'forest',
    isEarlyBird: true,
    badge: 'champion',
  },
  {
    id: 'f3',
    displayName: null,
    initials: 'JD',
    joinedAt: '2024-02-14',
    tier: 'forest',
    isEarlyBird: true,
  },
  {
    id: 't1',
    displayName: 'Alex',
    initials: 'A',
    joinedAt: '2024-03-01',
    tier: 'tree',
    isEarlyBird: false,
    badge: 'believer',
  },
  {
    id: 't2',
    displayName: 'Jordan',
    initials: 'J',
    joinedAt: '2024-03-15',
    tier: 'tree',
    isEarlyBird: false,
  },
  {
    id: 's1',
    displayName: 'Casey',
    initials: 'C',
    joinedAt: '2024-05-01',
    tier: 'sprout',
    isEarlyBird: false,
  },
  {
    id: 's2',
    displayName: null,
    initials: 'RB',
    joinedAt: '2024-05-15',
    tier: 'sprout',
    isEarlyBird: false,
  },
  {
    id: 'sd1',
    displayName: 'Jamie',
    initials: 'J',
    joinedAt: '2024-08-01',
    tier: 'seed',
    isEarlyBird: false,
  },
  {
    id: 'sd2',
    displayName: null,
    initials: 'PQ',
    joinedAt: '2024-08-15',
    tier: 'seed',
    isEarlyBird: false,
  },
];

export const MOCK_STORIES: FounderStoryData[] = [
  {
    id: 'story1',
    quote:
      "Ferni helped me process my dad's passing in ways I couldn't with anyone else. Having someone who remembers every conversation, every milestone... it's like having a friend with perfect memory.",
    attribution: 'A founding member',
    memberSince: '2024-02',
    theme: 'gratitude',
  },
  {
    id: 'story2',
    quote:
      "I've tried every productivity app out there. Ferni is different because it actually knows me - my patterns, my struggles, my wins. It's the first AI that feels genuinely helpful.",
    attribution: 'Sarah',
    memberSince: '2024-01',
    theme: 'impact',
  },
  {
    id: 'story3',
    quote:
      'Supporting this felt like backing something that could really matter. Not just another app, but a genuine attempt to make support accessible to everyone.',
    attribution: 'A founding member',
    memberSince: '2024-03',
    theme: 'community',
  },
];

export const MOCK_MILESTONES: MilestoneData[] = [
  {
    id: 'm1',
    target: 50,
    current: 50,
    type: 'founders',
    title: 'First 50 Believers',
    celebration: 'Our founding circle is complete!',
    reached: true,
    reachedAt: '2024-03-15',
  },
  {
    id: 'm2',
    target: 100,
    current: 147,
    type: 'founders',
    title: 'Century Club',
    celebration: '100 people believe in this vision',
    reached: true,
    reachedAt: '2024-06-01',
  },
  {
    id: 'm3',
    target: 50000,
    current: 62847,
    type: 'conversations',
    title: '50K Conversations',
    celebration: '50,000 meaningful conversations',
    reached: true,
    reachedAt: '2024-08-15',
  },
  {
    id: 'm4',
    target: 200,
    current: 147,
    type: 'founders',
    title: 'Village Complete',
    celebration: 'A village of 200 believers',
    reached: false,
  },
];
