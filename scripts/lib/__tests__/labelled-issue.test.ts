import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { type Gh, keepOneIssue } from '../labelled-issue.ts';

describe('keepOneIssue', () => {
  it('hands gh a file holding exactly the body, under the given title and label', () => {
    const seen: Array<{ args: string[]; body: string }> = [];
    const gh: Gh = (args) => {
      seen.push({ args, body: readFileSync(args.at(-1) ?? '', 'utf8') });
      return '';
    };
    const issue = { label: 'chores', title: 'Nightly chore', closeComment: 'done' };
    expect(keepOneIssue(gh, [], { ...issue, body: 'line one\n\n- item' })).toBe(
      'opened a new issue'
    );
    expect(
      keepOneIssue(gh, [{ number: 9, title: 'Nightly chore' }], { ...issue, body: 'two' })
    ).toBe('updated #9');
    expect(seen.map((s) => [s.args.slice(0, 4), s.body])).toEqual([
      [['issue', 'create', '--title', 'Nightly chore'], 'line one\n\n- item'],
      [['issue', 'edit', '9', '--body-file'], 'two'],
    ]);
    expect(seen[0]?.args.slice(4, 6)).toEqual(['--label', 'chores']);
  });
});
