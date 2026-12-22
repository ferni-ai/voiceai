/**
 * Real-data scan: the repo is public, and fixtures, comments, commit messages and
 * PR text must be made up (AGENTS.md: "fixtures fictional, 555-01xx numbers").
 * Squash merges copy branch commit messages onto main, so those count too.
 * Gitleaks finds secrets; this looks for people.
 *
 * Flags, in added lines, commit messages and PR text:
 *   phone      a NANP number that isn't 555-01xx
 *   email      an address at a personal mail provider (gmail, icloud, ...)
 *   provenance words that say a line came off a call or out of prod
 * Prints where and what kind, never the value: CI logs are public too.
 *
 *   node --experimental-strip-types scripts/ci/real-data-scan.ts --range origin/main..HEAD
 *   node --experimental-strip-types scripts/ci/real-data-scan.ts --pr 123
 * Exit 1 on a finding. A line holding `real-data-ok` is skipped: say why on it.
 */
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export type Kind = 'phone' | 'email' | 'provenance';
export interface Finding {
  where: string;
  kind: Kind;
}
export interface Text {
  where: string;
  text: string;
}

const PHONE = /(?<![\w+.-])(?:\+?1[ .-]?)?\(?([2-9]\d\d)\)?[ .-]?([2-9]\d\d)[ .-](\d{4})(?![\w-])/g;
const PERSONAL_MAIL =
  /\b[\w.+-]+@(?:gmail|googlemail|yahoo|hotmail|outlook|live|msn|icloud|me|mac|aol|proton|protonmail|gmx|yandex|comcast|att|verizon)\.(?:com|net|me|ch|co\.uk)\b/gi;
const PROVENANCE = new RegExp(
  [
    String.raw`\bfrom (?:a |the |an )?(?:real|actual|prod(?:uction)?) (?:call|caller|user|transcript|conversation)s?\b`,
    String.raw`\b(?:real|actual) (?:caller|user|customer)(?:'s)? (?:words|quote|said|transcript|utterance)s?\b`,
    String.raw`\bprod(?:uction)? (?:transcript|utterance|call text|call log)s?\b`,
    String.raw`\bverbatim from (?:prod|production|a call|the call|a user|the user)\b`,
    String.raw`\b(?:copied|taken|pulled|lifted) from (?:prod|production|a real|the real|real)\b`,
  ].join('|'),
  'i'
);
/** Lockfiles and generated files hold hashes and vendor data, not people. */
const SKIP_FILE =
  /(?:^|\/)(?:pnpm-lock\.yaml|package-lock\.json|yarn\.lock|Cargo\.lock)$|\.generated\.|\.min\.js$|\.snap$/;
const OK = 'real-data-ok';

/** A rule that forbids real data ("no text from real calls") isn't real data. */
const NEGATED = /\b(?:no|never|not|without|don't|nothing)\b/i;
/** Toll-free numbers belong to businesses and helplines, not people. */
const TOLL_FREE = new Set(['800', '833', '844', '855', '866', '877', '888']);

/** 555-0100 to 555-0199 is reserved for fiction; any other exchange may be a person. */
function isPersonalPhone(area: string, exchange: string, line: string): boolean {
  if (TOLL_FREE.has(area)) return false;
  return !(exchange === '555' && /^01\d\d$/.test(line));
}

export function scanText(t: Text): Finding[] {
  const found: Finding[] = [];
  const lines = t.text.split('\n');
  lines.forEach((line, i) => {
    if (line.includes(OK)) return;
    const where = lines.length > 1 ? `${t.where}:${i + 1}` : t.where;
    for (const m of line.matchAll(PHONE)) {
      if (isPersonalPhone(m[1] ?? '', m[2] ?? '', m[3] ?? '')) {
        found.push({ where, kind: 'phone' });
        break;
      }
    }
    if (PERSONAL_MAIL.test(line)) found.push({ where, kind: 'email' });
    PERSONAL_MAIL.lastIndex = 0;
    if (PROVENANCE.test(line) && !NEGATED.test(line)) found.push({ where, kind: 'provenance' });
  });
  return found;
}

/** Added lines of a unified diff, each tagged with its file and new line number. */
export function addedLines(diff: string): Text[] {
  const out: Text[] = [];
  let file = '';
  let line = 0;
  for (const raw of diff.split('\n')) {
    if (raw.startsWith('+++ ')) file = raw.replace(/^\+\+\+ (?:b\/)?/, '');
    else if (raw.startsWith('@@')) line = Number(/\+(\d+)/.exec(raw)?.[1] ?? 0);
    else if (raw.startsWith('+') && !SKIP_FILE.test(file))
      out.push({ where: `${file}:${line++}`, text: raw.slice(1) });
    else if (!raw.startsWith('-')) line++;
  }
  return out;
}

export function scan(texts: Text[]): Finding[] {
  return texts.flatMap((t) => scanText(t));
}

function sh(cmd: string, args: string[]): string {
  return execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
}

function rangeTexts(range: string): Text[] {
  const messages = sh('git', ['log', '--format=%H%x00%B%x01', range])
    .split('\x01')
    .map((m) => m.trim())
    .filter(Boolean)
    .map((m) => {
      const [sha = '', body = ''] = m.split('\x00');
      return { where: `commit ${sha.slice(0, 10)} message`, text: body };
    });
  return [...addedLines(sh('git', ['diff', '--no-color', '--unified=0', range])), ...messages];
}

function prTexts(pr: number): Text[] {
  const api = (path: string): unknown[] =>
    (JSON.parse(sh('gh', ['api', '--paginate', '--slurp', path])) as unknown[][]).flat();
  const pull = JSON.parse(sh('gh', ['api', `repos/{owner}/{repo}/pulls/${pr}`])) as {
    title?: string;
    body?: string | null;
  };
  const files = api(`repos/{owner}/{repo}/pulls/${pr}/files?per_page=100`) as {
    filename: string;
    patch?: string;
  }[];
  const commits = api(`repos/{owner}/{repo}/pulls/${pr}/commits?per_page=100`) as {
    sha: string;
    commit: { message: string };
  }[];
  return [
    { where: 'PR title', text: pull.title ?? '' },
    { where: 'PR description', text: pull.body ?? '' },
    ...files.flatMap((f) => (f.patch ? addedLines(`+++ b/${f.filename}\n${f.patch}`) : [])),
    ...commits.map((c) => ({
      where: `commit ${c.sha.slice(0, 10)} message`,
      text: c.commit.message,
    })),
  ];
}

function main(argv: string[]): number {
  const [flag, value] = argv;
  if ((flag !== '--range' && flag !== '--pr') || !value) {
    console.error('usage: real-data-scan.ts --range <a>..<b> | --pr <n>');
    return 2;
  }
  const findings = scan(flag === '--pr' ? prTexts(Number(value)) : rangeTexts(value));
  if (findings.length === 0) {
    console.log('✅ real-data scan: no phone numbers, personal emails or real-call markers added.');
    return 0;
  }
  console.log(
    `❌ real-data scan: ${findings.length} line(s) may hold real people's data (values not printed):`
  );
  for (const f of findings) console.log(`   ${f.where}  ${f.kind}`);
  console.log(
    '   The repo is public. Make the line up (555-01xx numbers, example.com addresses, invented words).'
  );
  console.log(`   A genuine false positive: add "${OK}: <why>" on that line.`);
  return 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  process.exit(main(process.argv.slice(2)));
