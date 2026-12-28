import type { FlagSpec } from '../flag-spec.js';

// off | on (#4060): statesUnder18 also reads a caller's own age said in Spanish ("tengo 14 años", "cumplí 15", "voy a cumplir 17", or "14." answering "¿cuántos años tienes?"), so a Spanish-speaking caller under 18 gets the youth crisis line (YOUTH_SCRIPT_LINE_ES) and the minor-care memory hold an English one gets. Never a duration ("tengo 14 años trabajando aquí"), the past ("cuando tenía 14"), someone else ("mi hijo tiene 14 años") or a laugh. Add-only: it can mark more callers under 18, never fewer. Off: English only, as before. Read in utils/minor-care-detect-es.ts.
export const MINOR_CARE_SPANISH_AGE = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-28',
  issue: '#4060',
  context:
    'Promote after an independent verify, the crisis owner yes, and a held-out Spanish set with no adult false holds worse than English; then make permanent, else delete.',
} as const satisfies FlagSpec;
