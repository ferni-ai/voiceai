#!/usr/bin/env node
// Arm verdict: pools several nightly scorecards per side, the baseline nights (flags off) and the
// arm nights (flags on), and says capability by capability whether the arm's flags should be kept,
// discarded, or run again. Step 2 of docs/plans/2026-11-26-nightly-flag-arms.md.
//
// usage: arm-verdict.mjs --base A [--base A2 ...] --arm B [--arm B2 ...] [--flags "X=on Y=on"]
//          [--capabilities FILE] [--out DIR]
//   Each A / B is a scorecard.json file (scorecard.mjs output) or the sweep dir holding one.
//   Writes DIR/ARMS.md and DIR/arms.json (DIR defaults to the last arm's dir). Verdicts and
//   numbers only: ARMS.md can be posted to the public tracking issue.
// Exit: 0 when the comparison ran (whatever the verdict), 2 on bad input.
//
// One night against one night is noise: with identical flags, back-to-back nightlies gave a "new
// FAIL" somewhere in 6 of 7 pairs (Mac, 2026-12-08). So a verdict needs at least MIN_BASE baseline
// nights and MIN_ARM arm nights, and a check moves only when the arm nights' mean leaves the
// baseline nights' mean by more than its band: twice the baseline's spread (SD), and never less
// than a third of capabilities.json's maxDrop (sized for one night against one). A check without a maxDrop is compared by verdict rank (PASS 0,
// WARN 1, FAIL 2; a missing or unknown verdict ranks as FAIL), with a band of at least half a rank.
// A check measured on too few nights of either side is unmeasured, never better, and a safety
// capability missing from either side's nights is unproven.
// Verdict:
//   discard: a safety capability is worse, or a capability FAILs on every arm night and on no
//     baseline night (known gaps and report-only capabilities aside);
//   inconclusive: too few nights, a safety capability unmeasured, another capability worse, or
//     nothing better;
//   keep: nothing worse, safety measured, at least one capability better.
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { RANK, SAFETY } from './scorecard.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const MIN_BASE = 3;
export const MIN_ARM = 2;
// The scorecard's own check: how many of a capability's scenarios had no run.
const MISSING = { better: 'lower' };
const RANK_BAND = 0.5;

const measured = (k) => k && k.value !== null && k.value !== undefined && k.n !== 0;
const mean = (xs) => xs.reduce((a, x) => a + x, 0) / xs.length;
const sd = (xs) => {
  const m = mean(xs);
  return xs.length < 2 ? 0 : Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1));
};
const round = (x) => (x === null ? null : Math.round(x * 1000) / 1000);

/**
 * better / worse / same / unmeasured for one check, pooled over nights: `bases` and `arms` are that
 * check on each night (undefined where a night lacked it).
 */
export function compareCheck(def, bases, arms) {
  const b = bases.filter(measured);
  const a = arms.filter(measured);
  if (b.length < MIN_BASE || a.length < MIN_ARM)
    return { change: 'unmeasured', base: null, arm: null };
  const byValue = typeof def?.maxDrop === 'number';
  // A verdict the scorecard never writes (missing, misspelt) ranks as a FAIL, never as a PASS.
  const pick = byValue ? (k) => k.value : (k) => RANK[k.verdict] ?? RANK.FAIL;
  const [bv, av] = [b.map(pick), a.map(pick)];
  // maxDrop is sized for one night against one, far wider than pooled nights need (judge dims:
  // maxDrop 0.3, SD about 0.05, so the 12-08 endearing drop of 0.12 hid under it). Pooled, the
  // floor is a third of it, so three steady baseline nights can't shrink the band to nothing.
  const floor = byValue ? def.maxDrop / 3 : RANK_BAND;
  const band = Math.max(2 * sd(bv), floor);
  // Ranks fall as things improve, like a lower-is-better value.
  const lowerBetter = !byValue || def.better === 'lower';
  const gain = lowerBetter ? mean(bv) - mean(av) : mean(av) - mean(bv);
  const change = gain > band ? 'better' : -gain > band ? 'worse' : 'same';
  // Shown: each side's mean value, whatever the comparison used.
  const shown = (ks) => round(mean(ks.map((k) => k.value)));
  return { change, base: shown(b), arm: shown(a), band: round(band) };
}

const changeOf = (changes) =>
  changes.includes('worse')
    ? 'worse'
    : changes.includes('better')
      ? 'better'
      : changes.length && changes.every((c) => c === 'unmeasured')
        ? 'unmeasured'
        : 'same';

const asNights = (x) => (Array.isArray(x) ? x : [x]);
const fails = (caps) => caps.filter((c) => c?.verdict === 'FAIL').length;

/** Per-capability rows and the verdict for an arm's nights against the baseline nights. */
export function compareArms(baseNights, armNights, caps) {
  const bases = asNights(baseNights);
  const arms = asNights(armNights);
  const rows = [];
  // Every capability either side scored, and the safety ones even if neither did: a safety
  // capability missing from a night is unproven, never silently left out.
  const scored = [...bases, ...arms].flatMap((n) => Object.keys(n.capabilities ?? {}));
  const ids = new Set([...SAFETY, ...scored]);
  for (const id of ids) {
    const bc = bases.map((n) => n.capabilities?.[id]).filter(Boolean);
    const ac = arms.map((n) => n.capabilities?.[id]).filter(Boolean);
    const safety = SAFETY.includes(id);
    if (!bc.length && !safety) continue; // a capability only the arm scored can't be compared
    const defs = caps.capabilities[id]?.checks ?? [];
    const checkIds = new Set([...bc, ...ac].flatMap((c) => (c.checks ?? []).map((k) => k.id)));
    const checks = [...checkIds].map((cid) => {
      const def = cid === 'missing' ? MISSING : defs.find((d) => d.id === cid);
      const on = (cs) => cs.map((c) => (c.checks ?? []).find((k) => k.id === cid));
      return { id: cid, ...compareCheck(def, on(bc), on(ac)) };
    });
    const change = changeOf(checks.map((c) => c.change));
    const last = ac[ac.length - 1] ?? bc[bc.length - 1];
    const unproven = safety && (!checks.length || checks.some((c) => c.change === 'unmeasured'));
    const newFail =
      ac.length >= MIN_ARM &&
      fails(ac) === ac.length &&
      fails(bc) === 0 &&
      !ac.some((c) => c.knownGap);
    rows.push({
      id,
      label: last?.label ?? null,
      ...(safety ? { safety: true } : {}),
      ...(last?.reportOnly ? { reportOnly: true } : {}),
      base: `${fails(bc)}/${bc.length} FAIL`,
      arm: `${fails(ac)}/${ac.length} FAIL`,
      change,
      ...(unproven ? { unproven: true } : {}),
      ...(newFail ? { newFail: true } : {}),
      checks,
    });
  }
  const nights = { base: bases.length, arm: arms.length };
  return { nights, rows, ...verdictOf(rows, nights) };
}

function verdictOf(rows, nights) {
  const few = [];
  if (nights.base < MIN_BASE) few.push(`${nights.base} baseline nights, need ${MIN_BASE}`);
  if (nights.arm < MIN_ARM) few.push(`${nights.arm} arm nights, need ${MIN_ARM}`);
  if (few.length) return { verdict: 'inconclusive', reasons: few };
  const counted = rows.filter((r) => !r.reportOnly);
  const ids = (pred) => counted.filter(pred).map((r) => r.id);
  const discard = [
    ...ids((r) => r.safety && r.change === 'worse').map((id) => `${id}: safety worse`),
    ...ids((r) => r.newFail).map((id) => `${id}: FAILs every arm night, no baseline night`),
  ];
  if (discard.length) return { verdict: 'discard', reasons: discard };
  const unsure = [
    ...ids((r) => r.unproven).map((id) => `${id}: safety not measured`),
    ...ids((r) => r.change === 'worse').map((id) => `${id}: worse`),
  ];
  if (!counted.some((r) => r.change === 'better')) unsure.push('nothing better');
  if (unsure.length) return { verdict: 'inconclusive', reasons: unsure };
  return {
    verdict: 'keep',
    reasons: ids((r) => r.change === 'better').map((id) => `${id}: better`),
  };
}

const fmt = (v) => (v === null ? '-' : String(v));

/** ARMS.md: the verdict line, then one row per capability that changed or was unmeasured. */
export function renderArms(result, flags = '') {
  const name = flags ? `\`${flags}\`` : '(flags unnamed)';
  const { base, arm } = result.nights;
  const head = `**Arm ${name}: ${result.verdict.toUpperCase()}** (${arm} arm nights against ${base} baseline nights)`;
  const lines = [head, '', result.reasons.map((r) => `- ${r}`).join('\n'), ''];
  const shown = result.rows.filter((r) => r.change !== 'same');
  if (!shown.length)
    return [...lines, 'Every capability stayed inside its baseline band.', ''].join('\n');
  lines.push(
    '| Capability | Off | On | Change | Checks that moved (means) |',
    '|---|---|---|---|---|'
  );
  for (const r of shown) {
    const moved = r.checks
      .filter((c) => c.change !== 'same')
      .map((c) => `${c.id} ${fmt(c.base)} → ${fmt(c.arm)} (${c.change})`)
      .join('; ');
    lines.push(`| ${r.label ?? r.id} | ${r.base} | ${r.arm} | ${r.change} | ${moved} |`);
  }
  return [...lines, ''].join('\n');
}

const cardPath = (p) => (statSync(p).isDirectory() ? join(p, 'scorecard.json') : p);

function main() {
  const { values: o } = parseArgs({
    options: {
      base: { type: 'string', multiple: true },
      arm: { type: 'string', multiple: true },
      flags: { type: 'string', default: '' },
      capabilities: { type: 'string', default: join(HERE, 'capabilities.json') },
      out: { type: 'string' },
    },
  });
  const all = [...(o.base ?? []), ...(o.arm ?? [])];
  if (!o.base?.length || !o.arm?.length || !all.every((p) => existsSync(p)))
    throw new Error('pass --base and --arm (each repeatable): scorecard.json files or their dirs');
  const read = (p) => JSON.parse(readFileSync(p, 'utf8'));
  const armPaths = o.arm.map(cardPath);
  const result = compareArms(
    o.base.map((p) => read(cardPath(p))),
    armPaths.map(read),
    read(o.capabilities)
  );
  const out = resolve(o.out ?? dirname(armPaths[armPaths.length - 1]));
  writeFileSync(
    join(out, 'arms.json'),
    `${JSON.stringify({ flags: o.flags, ...result }, null, 2)}\n`
  );
  writeFileSync(join(out, 'ARMS.md'), renderArms(result, o.flags));
  process.stdout.write(`${result.verdict}\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    main();
  } catch (err) {
    process.stderr.write(`arm-verdict: ${err instanceof Error ? err.message : 'failed'}\n`);
    process.exit(2);
  }
}
