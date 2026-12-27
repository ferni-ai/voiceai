/**
 * Every avatar motion writer honours prefers-reduced-motion through one shared
 * check (issue #5568; avatar audit 2026-10-11, W14):
 * - no avatar motion source reads the media query itself; they ask
 *   `avatarMotionAllowed(kind)` (ui/avatar-motion/motion-allowed.ts) or, for a
 *   plain yes/no, `prefersReducedMotion()` (config/animation-constants.ts);
 * - every source that starts motion (Web Animations, GSAP, a transform layer,
 *   an animation frame) imports one of those two, unless it is a primitive
 *   listed below whose callers decide.
 *
 * The behaviour behind each gate is tested per module (natural-blink, gaze,
 * spring-body, speech-beats, face-engine-reduced-motion, ...); this test stops
 * a new writer, or a new private copy of the media query, from slipping in.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '../../../src');
/** The avatar's motion: the motion modules, the face engine, and the listen-nod wiring. */
const ROOTS = ['ui/avatar-motion', 'ui/face', 'app/backchannel-signal.ts'];

/** The shared checks, by the module that exports each. */
const SHARED_CHECKS: Readonly<Record<string, string>> = {
  avatarMotionAllowed: 'motion-allowed.js',
  prefersReducedMotion: 'config/animation-constants.js',
};

/**
 * Writers that only draw what a caller asks for. Each caller is a gated
 * writer (or the gate is in the motion it passes), so the primitive has none.
 */
const PRIMITIVES: Readonly<Record<string, string>> = {
  'ui/avatar-motion/compositor.ts': 'addTransformLayer draws the frames its caller sets',
  'ui/avatar-motion/lid-path-owner.ts': "tweens with the caller's expressionMotion timing",
  'ui/avatar-motion/feeling-posture.ts': 'expressionMotion gives a 0 px lift under reduced motion',
  'ui/face/face-renderer.ts': 'face-engine passes instant and gates the blink',
};

function sources(path: string): string[] {
  if (!statSync(path).isDirectory()) return [path];
  return readdirSync(path).flatMap((name) => {
    const child = join(path, name);
    if (statSync(child).isDirectory()) return sources(child);
    return name.endsWith('.ts') && !name.endsWith('.d.ts') ? [child] : [];
  });
}

interface Scan {
  file: string;
  /** Calls that read the reduced-motion media query directly. */
  ownQueries: number;
  /** Calls that start motion. */
  writes: string[];
  /** Shared checks this file imports. */
  checks: string[];
}

function calleeName(expr: ts.Expression): string {
  if (ts.isIdentifier(expr)) return expr.text;
  if (ts.isPropertyAccessExpression(expr))
    return `${calleeName(expr.expression)}.${expr.name.text}`;
  return '';
}

/** Matches by the last part of the callee, e.g. `el.animate` or `gsap.to`. */
const MOTION_CALL =
  /(^|\.)(animate|requestAnimationFrame|addTransformLayer|safeAnimate)$|^gsap\.(to|from|fromTo|set|timeline)$|(^|\.)(timeline|tl)\.to$/;

function scan(path: string): Scan {
  const text = readFileSync(path, 'utf8');
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const result: Scan = { file: relative(SRC, path), ownQueries: 0, writes: [], checks: [] };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const from = node.moduleSpecifier.text;
      const named = node.importClause?.namedBindings;
      if (named && ts.isNamedImports(named)) {
        for (const el of named.elements) {
          const want = SHARED_CHECKS[el.name.text];
          if (want && from.endsWith(want)) result.checks.push(el.name.text);
        }
      }
    }
    if (ts.isCallExpression(node)) {
      const name = calleeName(node.expression);
      const arg = node.arguments[0];
      if (
        /(^|\.)matchMedia$/.test(name) &&
        arg &&
        ts.isStringLiteralLike(arg) &&
        arg.text.includes('prefers-reduced-motion')
      ) {
        result.ownQueries += 1;
      }
      if (MOTION_CALL.test(name)) result.writes.push(name);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return result;
}

const scans = ROOTS.flatMap((root) => sources(join(SRC, root))).map(scan);

describe('reduced motion gate for avatar motion', () => {
  it('finds the motion writers it guards', () => {
    const writers = scans.filter((s) => s.writes.length > 0).map((s) => s.file);
    for (const file of [
      'ui/avatar-motion/natural-blink.ts',
      'ui/avatar-motion/spring-body.ts',
      'ui/avatar-motion/speech-beats.ts',
      'ui/face/face-renderer.ts',
      ...Object.keys(PRIMITIVES),
    ]) {
      expect(writers).toContain(file);
    }
  });

  it('spots a private reduced-motion query and a motion call', () => {
    const probe = (code: string): Scan => {
      const source = ts.createSourceFile('probe.ts', code, ts.ScriptTarget.Latest, true);
      let queries = 0;
      const writes: string[] = [];
      const visit = (node: ts.Node): void => {
        if (ts.isCallExpression(node)) {
          const name = calleeName(node.expression);
          const arg = node.arguments[0];
          if (/(^|\.)matchMedia$/.test(name) && arg && ts.isStringLiteralLike(arg)) queries += 1;
          if (MOTION_CALL.test(name)) writes.push(name);
        }
        ts.forEachChild(node, visit);
      };
      visit(source);
      return { file: 'probe.ts', ownQueries: queries, writes, checks: [] };
    };
    const found = probe(
      "window.matchMedia('(prefers-reduced-motion: reduce)'); el.animate([], {}); gsap.to(x, {});"
    );
    expect(found.ownQueries).toBe(1);
    expect(found.writes).toEqual(['el.animate', 'gsap.to']);
  });

  it('no avatar motion source reads the reduced-motion media query itself', () => {
    expect(scans.filter((s) => s.ownQueries > 0).map((s) => s.file)).toEqual([]);
  });

  it('every avatar motion writer checks reduced motion through the shared check', () => {
    const ungated = scans
      .filter((s) => s.writes.length > 0 && s.checks.length === 0 && !(s.file in PRIMITIVES))
      .map((s) => `${s.file} (${[...new Set(s.writes)].join(', ')})`);
    expect(ungated).toEqual([]);
  });

  it('lists no primitive that has stopped writing or started checking for itself', () => {
    const stale = Object.keys(PRIMITIVES).filter((file) => {
      const s = scans.find((x) => x.file === file);
      return !s || s.writes.length === 0 || s.checks.length > 0;
    });
    expect(stale).toEqual([]);
  });
});
