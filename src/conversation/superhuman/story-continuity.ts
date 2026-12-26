/**
 * Storyline types: a thread in the caller's story and its updates, and the
 * relationship kinds a person in it can have. Types only; nothing here tracks
 * or stores anyone.
 *
 * @module conversation/superhuman/story-continuity
 */

export type RelationshipType =
  | 'partner'
  | 'spouse'
  | 'parent'
  | 'child'
  | 'sibling'
  | 'friend'
  | 'coworker'
  | 'boss'
  | 'ex'
  | 'therapist'
  | 'doctor'
  | 'other';

export interface Storyline {
  id: string;
  summary: string;
  startDate: Date;
  lastUpdate: Date;
  isResolved: boolean;
  updates: StorylineUpdate[];
}

export interface StorylineUpdate {
  timestamp: Date;
  update: string;
}
