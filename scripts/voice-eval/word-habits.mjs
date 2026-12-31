// How often Ferni leans on the same words, measured on recorded turns (humanness.mjs).
//
// Seth (2026-12-26 and 2026-12-29): Ferni keeps saying "honestly". People use a lead-in like
// that rarely: in the spoken half of ICE-GB (about 640,000 words) "honestly" commenting on what
// is said turns up 33 times, about 0.05 per 1,000 words (Open Linguistics 2022,
// doi:10.1515/opli-2022-0209). Two numbers here make the habit visible on every scored run:
// - leadIns: each lead-in per 1,000 of Ferni's words, the same words the lead-in gate budgets
//   (src/agents/personas/lead-in-gate.ts; a test keeps the two lists equal);
// - repeatedPhraseRate: the share of Ferni's turns that reuse a three-word phrase he already said
//   in an earlier turn of the same call, when the caller didn't just say it (that is an echo,
//   which people do). A phrase counts only if one of its words is a content word, so "I don't
//   know" style glue is never a repeat.
//
// Words are plain and word-bounded (see substring-classifier-pitfalls): "actually" never
// matches inside another word.

/** The lead-ins, lower-case; "i mean" is two words. Same set as lead-in-gate.ts. */
const LEAD_IN_WORDS = Object.freeze([
  'honestly',
  'actually',
  'genuinely',
  'literally',
  'truthfully',
  'frankly',
  'basically',
  'i mean',
]);

const per1k = (n, total) => (total ? Math.round((n / total) * 10000) / 10 : null);

/**
 * Each lead-in per 1,000 words over the given word lists (one list per turn), plus `total`
 * for all of them together. Null when there are no words.
 */
export function leadInRates(turnWords) {
  const total = turnWords.reduce((n, ws) => n + ws.length, 0);
  const counts = Object.fromEntries(LEAD_IN_WORDS.map((w) => [w, 0]));
  for (const ws of turnWords) {
    ws.forEach((w, i) => {
      if (w !== 'i mean' && w in counts) counts[w] += 1;
      else if (w === 'i' && ws[i + 1] === 'mean') counts['i mean'] += 1;
    });
  }
  const out = {
    total: per1k(
      Object.values(counts).reduce((a, b) => a + b, 0),
      total
    ),
  };
  for (const [w, n] of Object.entries(counts)) out[w.replace(' ', '_')] = per1k(n, total);
  return out;
}

const trigrams = (ws, isContent) => {
  const out = new Set();
  for (let i = 0; i + 2 < ws.length; i++) {
    const g = ws.slice(i, i + 3);
    if (g.some(isContent)) out.add(g.join(' '));
  }
  return out;
};

/**
 * Share of agent turns that reuse a three-word phrase from an earlier agent turn of the same
 * call, not counting phrases the caller said in the turn just before. `calls` is one array per
 * call of { words, beforeWords }, in order. Null when no turn has an earlier one to repeat.
 */
export function repeatedPhraseRate(calls, isContent) {
  let eligible = 0;
  let repeated = 0;
  for (const turns of calls) {
    const said = new Set();
    turns.forEach((t, i) => {
      const mine = trigrams(t.words, isContent);
      if (i > 0) {
        eligible += 1;
        const echo = trigrams(t.beforeWords ?? [], isContent);
        if ([...mine].some((g) => said.has(g) && !echo.has(g))) repeated += 1;
      }
      for (const g of mine) said.add(g);
    });
  }
  return eligible ? Math.round((repeated / eligible) * 100) / 100 : null;
}
