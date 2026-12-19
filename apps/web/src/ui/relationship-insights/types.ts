/**
 * Types for the Relationship Insights Dashboard UI
 *
 * @module ui/relationship-insights/types
 */

export interface RelationshipInsight {
  id: string;
  type: 'nudge' | 'pattern' | 'milestone' | 'warning';
  title: string;
  description: string;
  actionLabel?: string;
  contactId?: string;
  contactName?: string;
  priority: 'high' | 'medium' | 'low';
}

export interface RelationshipStats {
  totalPeople: number;
  familyCount: number;
  friendCount: number;
  colleagueCount: number;
  averageStrength: number | null; // null until someone has a real interaction: "Not enough yet"
  upcomingDates: number;
  needsAttention: number;
}

export interface RelationshipInsightsData {
  stats: RelationshipStats;
  insights: RelationshipInsight[];
  strengthDistribution: { label: string; value: number; color: string }[];
  recentActivity: { date: string; count: number }[];
}

export interface RelationshipInsightsOptions {
  onSelectPerson?: (contactId: string) => void;
  onClose?: () => void;
}

export interface RelationshipInsightsState {
  isOpen: boolean;
  data: RelationshipInsightsData | null;
  isLoading: boolean;
  error: string | null;
  activeTab: 'overview' | 'insights' | 'activity';
}

export type PriorityColors = Record<RelationshipInsight['priority'], string>;

export interface RelationshipInsightsCssTokens {
  backdropBg: string;
  modalBg: string;
  modalBorder: string;
  modalShadow: string;
  border08: string;
  border06: string;
  textPrimary: string;
  textMuted: string;
  textSecondary: string;
  bgTertiary06: string;
  bgTertiary04: string;
  bgSecondary: string;
  bgElevated: string;
  personaPrimary: string;
  personaTint10: string;
  nayanPrimary: string;
  errorColor: string;
  spinAnimation: string;
  activityLevel1: string;
  activityLevel2: string;
  activityLevel3: string;
}
