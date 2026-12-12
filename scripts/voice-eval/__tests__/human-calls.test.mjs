import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { turnsOf } from '../humanness.mjs';
import { transcriptOf } from '../judge.mjs';
import { baselineOf, runOf } from '../human-calls.mjs';

const SCRIPT = fileURLToPath(new URL('../human-calls.mjs', import.meta.url));
const REPO = fileURLToPath(new URL('../../../', import.meta.url));

// Fictional call between two made-up friends.
const CALL = `Dana: Hey, you around?
Robin: Yeah, just got back from the vet with Pickles.
Dana: Oh no, is she okay?
Robin: She's fine. She ate a sock.
again, the blue one.
Dana: Classic Pickles.`;

// An invented word that appears only in the call, so finding it anywhere saved means words leaked.
const PLANTED = 'Zorblaxian';
const PLANTED_CALL = `Dana: Did the ${PLANTED} parcel come?\nRobin: It did, the ${PLANTED} one.\nDana: Great.`;

// A stand-in for the local judge (Ollama /api/chat), so the CLI runs its real judge path offline.
// Its reply quotes the call back, as real judges do, to prove quotes are not saved.
let judge;
let judgeHost;
beforeAll(async () => {
  judge = createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      const verdict = {
        scores: { empathy: 4, understanding: 3 },
        evidence: { empathy: `turn 2: "the ${PLANTED} one"` },
        worstMoment: { turn: 1, quote: `the ${PLANTED} parcel`, why: 'x' },
        inventedHistory: [`a ${PLANTED} order`],
        humanLikelihood: 0.6,
      };
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ message: { content: JSON.stringify(verdict) } }));
    });
  });
  await new Promise((r) => judge.listen(0, '127.0.0.1', r));
  judgeHost = `http://127.0.0.1:${judge.address().port}`;
});
afterAll(() => judge?.close());

const scratch = () => mkdtempSync(join(tmpdir(), 'hc-test-'));

/** Run the CLI; never throws, resolves with its exit code and output. */
function cli(args, env = {}) {
  const base = { ...process.env };
  delete base.JUDGE_PROVIDER;
  delete base.JUDGE_PROVIDERS;
  return new Promise((done) => {
    execFile(
      process.execPath,
      [SCRIPT, ...args],
      { env: { ...base, JUDGE_PROVIDERS: 'qwen', OLLAMA_HOST: judgeHost, JUDGE_K: '1', ...env } },
      (error, stdout, stderr) => done({ code: error ? (error.code ?? 1) : 0, stdout, stderr })
    );
  });
}

/** A scratch dir holding one fictional transcript and, optionally, a consent list naming it. */
function setup({ name = 'robin-and-dana-call.txt', text = PLANTED_CALL, consent = [name] } = {}) {
  const dir = scratch();
  const transcript = join(dir, name);
  writeFileSync(transcript, text);
  const list = join(dir, 'consented.txt');
  if (consent) writeFileSync(list, `${consent.join('\n')}\n`);
  return { dir, transcript, list, out: join(dir, 'out') };
}

const filesIn = (dir) => (existsSync(dir) ? readdirSync(dir) : []);

describe('human-calls runOf', () => {
  it('makes the named friend the judged speaker and keeps the call in order', () => {
    const run = runOf(CALL, { friend: 'dana' });
    expect(run.events.map((e) => e.who)).toEqual(['agent', 'user', 'agent', 'user', 'agent']);
    expect(run.events[3].text).toBe("She's fine. She ate a sock. again, the blue one.");
    expect(run.meta).toMatchObject({ persona: 'ferni', human: true });
  });

  it('reads the same way the judge reads a Ferni call, opening line included', () => {
    const run = runOf(CALL, { friend: 'Dana' });
    expect(turnsOf(run, { greeting: true }).map((t) => t.who)).toEqual([
      'agent',
      'user',
      'agent',
      'user',
      'agent',
    ]);
    const shown = transcriptOf(run, 'Ferni', { sounds: false }).split('\n');
    expect(shown[0]).toBe('1. FERNI (answering the call): Hey, you around?');
    expect(shown[1]).toBe('2. CALLER: Yeah, just got back from the vet with Pickles.');
  });

  it('refuses a transcript with no line from the friend or from anyone else', () => {
    expect(() => runOf(CALL, { friend: 'Sam' })).toThrow(/no line from the judged speaker/);
    expect(() => runOf('Dana: hello\nDana: anyone?', { friend: 'Dana' })).toThrow(/anyone else/);
  });

  it('keeps a "Note:" line in the turn above instead of starting a caller turn', () => {
    const run = runOf('Dana: How was it?\nRobin: Loud.\nNote: both laugh here\nDana: Ha.', {
      friend: 'Dana',
    });
    expect(run.events.map((e) => e.who)).toEqual(['agent', 'user', 'agent']);
    expect(run.events[1].text).toBe('Loud. Note: both laugh here');
  });
});

describe('human-calls consent and output', () => {
  it('refuses to run without a consent list, writing nothing', async () => {
    const s = setup({ consent: null });
    const r = await cli(['--friend', 'Dana', '--out', s.out, s.transcript]);
    expect(r.code).not.toBe(0);
    expect(r.stdout).toBe('');
    expect(filesIn(s.out)).toEqual([]);
    rmSync(s.dir, { recursive: true, force: true });
  });

  it('refuses a transcript that is not on the consent list, writing nothing', async () => {
    const s = setup({ consent: ['some-other-call.txt'] });
    // Transcript before --consented: a CLI that ignored the flag would write before failing.
    const r = await cli(['--friend', 'Dana', '--out', s.out, s.transcript, '--consented', s.list]);
    expect(r.code).not.toBe(0);
    expect(r.stdout).toBe('');
    expect(filesIn(s.out)).toEqual([]);
    rmSync(s.dir, { recursive: true, force: true });
  });

  it('refuses an --out inside the repo', async () => {
    const s = setup();
    const inside = join(REPO, `hc-test-out-${process.pid}`);
    try {
      const r = await cli([
        '--consented',
        s.list,
        '--friend',
        'Dana',
        '--out',
        inside,
        s.transcript,
      ]);
      expect(r.code).not.toBe(0);
      expect(existsSync(inside)).toBe(false);
    } finally {
      rmSync(inside, { recursive: true, force: true });
      rmSync(s.dir, { recursive: true, force: true });
    }
  });

  it('saves scores and counts, but no word of the call and not the file name', async () => {
    const s = setup();
    const r = await cli(['--friend', 'Dana', '--out', s.out, s.transcript, '--consented', s.list]);
    expect(r.code).toBe(0);
    const names = filesIn(s.out).filter((n) => n.endsWith('.json'));
    expect(names.length).toBe(2); // the call's shape and its one verdict
    const saved = names.map((n) => readFileSync(join(s.out, n), 'utf8')).join('\n');
    expect(saved).not.toContain(PLANTED);
    expect(`${names.join(' ')} ${saved} ${r.stdout}`).not.toContain('robin-and-dana');
    const verdict = JSON.parse(
      readFileSync(
        join(
          s.out,
          names.find((n) => n.includes('.judge.'))
        ),
        'utf8'
      )
    );
    expect(verdict.scores.empathy).toBe(4);
    expect(verdict.inventedHistoryCount).toBe(1);
    rmSync(s.dir, { recursive: true, force: true });
  });

  it('never prints the --friend name, even when the call has no line from that speaker', async () => {
    const s = setup();
    // The transcript comes first, so the old CLI reads it (and throws on the name) before the list.
    const r = await cli([
      s.transcript,
      '--friend',
      'Quillon',
      '--out',
      s.out,
      '--consented',
      s.list,
    ]);
    expect(r.code).not.toBe(0);
    expect(`${r.stderr}${r.stdout}`).not.toContain('Quillon');
    rmSync(s.dir, { recursive: true, force: true });
  });
});

describe('human-calls baselineOf', () => {
  it('averages each dimension and humanLikelihood over the verdicts that scored it', () => {
    const b = baselineOf([
      { scores: { empathy: 4, recall: null }, humanLikelihood: 0.8 },
      { scores: { empathy: 3 }, humanLikelihood: 0.6 },
    ]);
    expect(b.empathy).toBe(3.5);
    expect(b.recall).toBeNull();
    expect(b.humanLikelihood).toBe(0.7);
    expect(b.calls).toBe(2);
  });

  it('--baseline reads the judge named in JUDGE_PROVIDERS', async () => {
    const dir = scratch();
    writeFileSync(join(dir, 'a1.json'), '{}');
    writeFileSync(
      join(dir, 'a1.judge.claude.json'),
      JSON.stringify({ scores: { empathy: 2 }, humanLikelihood: 0.4 })
    );
    const r = await cli(['--baseline', dir], { JUDGE_PROVIDERS: 'claude' });
    const b = JSON.parse(r.stdout);
    expect(b.calls).toBe(1);
    expect(b.empathy).toBe(2);
    rmSync(dir, { recursive: true, force: true });
  });
});
