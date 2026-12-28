const PINNED_STORAGE_KEY = 'ferni_menu_pinned';
const EXPANDED_STORAGE_KEY = 'ferni_menu_expanded';

const DEFAULT_EXPANDED_SECTIONS = [
  'yourPractices',
  'understandingYou',
  'waysToConnect',
  'yourPeople',
  'connectedLife',
  'settings',
  // The regrouped layout's groups (groups.ts, menu regroup flag)
  'checkIns',
  'whatIRemember',
  'yourDay',
  'yourJourney',
  'groupedSettings',
];

export function getPinnedItems(): Set<string> {
  try {
    const stored = localStorage.getItem(PINNED_STORAGE_KEY);
    return stored ? new Set(JSON.parse(stored)) : new Set();
  } catch {
    return new Set();
  }
}

export function savePinnedItems(items: Set<string>): void {
  localStorage.setItem(PINNED_STORAGE_KEY, JSON.stringify([...items]));
}

export function getExpandedSections(): Set<string> {
  try {
    const stored = localStorage.getItem(EXPANDED_STORAGE_KEY);
    return stored ? new Set(JSON.parse(stored)) : new Set(DEFAULT_EXPANDED_SECTIONS);
  } catch {
    return new Set(DEFAULT_EXPANDED_SECTIONS);
  }
}

export function saveExpandedSections(sections: Set<string>): void {
  localStorage.setItem(EXPANDED_STORAGE_KEY, JSON.stringify([...sections]));
}
