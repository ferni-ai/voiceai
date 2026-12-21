/**
 * Shared types for Marketplace Admin Review Queue UI.
 *
 * @module ui/marketplace-admin/types
 */

export interface QueueItem {
  id: string;
  type: 'tool' | 'agent';
  name: string;
  displayName?: string;
  version: string;
  publisher: {
    id: string;
    name: string;
    verified: boolean;
  };
  description: string;
  submittedAt: string;
  trustLevel: string;
  permissions: {
    required: number;
    optional: number;
  };
  category: string;
  tags: string[];
}

export interface PendingReview {
  id: string;
  itemId: string;
  userName?: string;
  rating: number;
  title?: string;
  body: string;
  createdAt: string;
  status: string;
}

export interface AdminStats {
  items: { total: number; verified: number; pending: number };
  pendingReviews: number;
}

export interface AdminState {
  queue: QueueItem[];
  pendingReviews: PendingReview[];
  stats: AdminStats;
  loading: boolean;
  loadError: boolean;
  activeTab: 'queue' | 'reviews' | 'stats';
  selectedItem: QueueItem | null;
}

export interface AdminSession {
  id: string;
  name: string;
}

export interface MarketplaceAdminCssTokens {
  errorMutedColor: string;
  backdropBg: string;
  tagBgTransition: string;
  fs075: string;
  fs08125: string;
  fs0875: string;
  fs09375: string;
  fs125: string;
  fs150: string;
  fs250: string;
}
