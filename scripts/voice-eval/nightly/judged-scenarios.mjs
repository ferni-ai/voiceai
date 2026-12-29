// Which scenarios a judged check counted (inventedHistory, reAsked), by name only, so a night's
// trust-gate line says where to look ("calls-invented=4 (...) in memlive-mover-quiz x2, first-call-return").
// Names only: never the judge's quotes, which would print the sealed eval content (#4580).

/** Scenario names of the runs, most frequent first, then by name; a repeat is shown as "x2". */
export function scenariosOf(runs) {
  const counts = new Map();
  for (const r of runs) counts.set(r.scenario, (counts.get(r.scenario) ?? 0) + 1);
  return [...counts]
    .sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))
    .map(([name, n]) => (n > 1 ? `${name} x${n}` : String(name)));
}

/** " in a, b" for a check line, or nothing. */
export const whereText = (where) => (where?.length ? ` in ${where.join(', ')}` : '');
