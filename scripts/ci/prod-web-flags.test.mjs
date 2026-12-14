/**
 * prod-web-flags.mjs: the menu gate's web build gets prod's VITE_* flags from the one
 * place prod reads them (deploy-firebase.yml + the repo variables), with the Venmo
 * account replaced, and fails loudly on a shape it can't resolve.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  COUPLED_SERVER_FLAGS,
  PLACEHOLDERS,
  SERVER_ENV,
  WEB_BUILD,
  alignWithServerFlags,
  diffTable,
  resolve,
  serverFlags,
  stepEnv,
  varsFromEnv,
  webFlags,
} from './prod-web-flags.mjs';

const workflow = readFileSync(WEB_BUILD, 'utf8');

describe('prod web flags', () => {
  it('reads every VITE_* flag of the app.ferni.ai build, and nothing else', () => {
    const env = stepEnv(workflow, 'Build frontend');
    expect(env.VITE_MEMORY_VIEW).toBe("${{ vars.VITE_MEMORY_VIEW || 'true' }}");
    expect(env.VITE_PROMISES_PANEL).toBe("${{ vars.VITE_PROMISES_PANEL || 'true' }}");
    expect(env.VITE_VENMO_CHIP_IN).toBe('${{ vars.VITE_VENMO_CHIP_IN }}');
    expect(Object.keys(env).every((k) => k.startsWith('VITE_'))).toBe(true);
  });

  it('resolves each flag from the repo variables, with the workflow default when unset', () => {
    const flags = webFlags(workflow, {
      VITE_VENMO_CHIP_IN: 'true',
      VITE_VENMO_HANDLE: 'real-person-handle',
    });
    expect(flags.VITE_MEMORY_VIEW).toBe('true'); // `vars.VITE_MEMORY_VIEW || 'true'`
    expect(flags.VITE_PROMISES_PANEL).toBe('true'); // `vars.VITE_PROMISES_PANEL || 'true'`
    expect(flags.VITE_VENMO_CHIP_IN).toBe('true');
    expect(flags.VITE_TRY_FIRST).toBe('true'); // `vars.VITE_TRY_FIRST || 'true'`
    expect(flags.VITE_CALL_WRAP_UP).toBe('true');
    expect(flags.VITE_CALL_ROOM).toBe('true');
    expect(flags.VITE_SPEAKER_CUES).toBe('true');
    expect(flags.VITE_CAPTIONS_V2).toBe('true');
    expect(flags.VITE_CAPTIONS_BREATH).toBe('true');
    expect(flags.VITE_CAPTIONS_HEARD).toBe('true');
    expect(flags.VITE_WEB_AUDIO_START_WATCH).toBe('true');
    expect(flags.VITE_AGENT_DROP_PROMPT).toBe('true');
    expect(flags.VITE_CALM_IDLE).toBe('true');
    expect(flags.VITE_IDLE_LIFE).toBe('true');
    expect(flags.VITE_APPLE_WEB_SIGNIN).toBe('');
    // The real account never reaches the walk; an unset one stays unset (chip-in stays off)
    expect(flags.VITE_VENMO_HANDLE).toBe(PLACEHOLDERS.VITE_VENMO_HANDLE);
    expect(webFlags(workflow, {}).VITE_VENMO_HANDLE).toBe('');
    expect(diffTable(flags)).not.toContain('real-person-handle');
  });

  it('the walk workflows pass exactly the variables the build reads, and never the handle', () => {
    for (const file of ['.github/workflows/menu-e2e.yml', '.github/workflows/signed-in-e2e.yml']) {
      const text = readFileSync(file, 'utf8');
      expect(text, file).not.toMatch(/toJSON\(vars\)\s*\}\}/);
      expect(text, file).not.toMatch(/vars\.VITE_VENMO_HANDLE\s*\}\}/);
      const env = Object.fromEntries(
        [...text.matchAll(/^\s+(PROD_VAR_[A-Z0-9_]+):/gm)].map((m) => [m[1], 'x'])
      );
      for (const name of Object.keys(PLACEHOLDERS)) env[`PROD_VAR_${name}_SET`] = 'true';
      expect(() => varsFromEnv(workflow, env), file).not.toThrow();
    }
  });

  it('reads only the PROD_VAR_* it is given: a missing or extra one fails', () => {
    const env = {
      PROD_VAR_VITE_MEMORY_VIEW: 'true',
      PROD_VAR_VITE_VENMO_CHIP_IN: 'true',
      PROD_VAR_VITE_VENMO_HANDLE_SET: 'true',
      PROD_VAR_VITE_STRIPE_PUBLISHABLE_KEY_SET: 'false',
    };
    expect(() => varsFromEnv(workflow, env)).toThrow(/missing: .*PROD_VAR_VITE_CAPTIONS_V2/);
    const all = Object.fromEntries(
      Object.values(stepEnv(workflow, 'Build frontend')).map((raw) => [
        `PROD_VAR_${/vars\.([A-Z0-9_]+)/.exec(raw)[1]}`,
        '',
      ])
    );
    delete all.PROD_VAR_VITE_VENMO_HANDLE;
    delete all.PROD_VAR_VITE_STRIPE_PUBLISHABLE_KEY;
    const full = { ...all, ...env, PATH: '/usr/bin' };
    expect(varsFromEnv(workflow, full)).toMatchObject({
      VITE_MEMORY_VIEW: 'true',
      VITE_VENMO_HANDLE: PLACEHOLDERS.VITE_VENMO_HANDLE,
    });
    expect(
      varsFromEnv(workflow, { ...full, PROD_VAR_VITE_VENMO_HANDLE_SET: 'false' })
    ).not.toHaveProperty('VITE_VENMO_HANDLE');
    expect(() => varsFromEnv(workflow, { ...full, PROD_VAR_VITE_VENMO_HANDLE: 'real' })).toThrow(
      /not read by the build: PROD_VAR_VITE_VENMO_HANDLE/
    );
  });

  it('a variable set to "false" wins over the default', () => {
    expect(resolve('X', "${{ vars.X || 'true' }}", { X: 'false' })).toBe('false');
  });

  it("fails on a value it can't resolve, rather than building with it off", () => {
    expect(() => resolve('X', '${{ secrets.X }}', {})).toThrow(/not \$\{\{ vars\.X \}\}/);
    expect(() => stepEnv(workflow, 'No such step')).toThrow(/no "No such step" step/);
  });

  it('passes every avatar motion switch, calm idle and four more switches to each web build, default when unset', () => {
    // The switches these files read; a new one must reach deploy and the walks too.
    // Calm idle was left out of #3023, so no repo variable could turn it on; the
    // agent-drop prompt, after-call card, no-streaks and report-reply switches were
    // never passed at all. Each reader treats "" as its default, so an unset repo
    // variable builds exactly what a build without the line did.
    const readNames = (file) => [
      ...new Set(
        [...readFileSync(file, 'utf8').matchAll(/import\.meta\.env\.(VITE_[A-Z0-9_]+)/g)].map(
          (m) => m[1]
        )
      ),
    ];
    const motion = readNames('apps/web/src/config/motion-flags.ts');
    const calmIdle = readNames('apps/web/src/config/calm-idle.ts');
    const switches = [
      'apps/web/src/config/agent-drop-prompt-flag.ts',
      'apps/web/src/ui/after-call/after-call-flag.ts',
      'apps/web/src/config/no-streaks.ts',
      'apps/web/src/ui/report-reply/report-reply-entry.ts',
    ].flatMap(readNames);
    expect(motion.length).toBeGreaterThanOrEqual(13);
    expect(calmIdle).toEqual(['VITE_CALM_IDLE']);
    expect(switches).toEqual([
      'VITE_AGENT_DROP_PROMPT',
      'VITE_AFTER_CALL_CARD',
      'VITE_NO_STREAKS',
      'VITE_REPORT_REPLY',
    ]);

    const build = stepEnv(workflow, 'Build frontend');
    const image = readFileSync('.github/workflows/deploy-production.yml', 'utf8');
    const dockerfile = readFileSync('docker/Dockerfile.ui', 'utf8');
    const walks = ['.github/workflows/menu-e2e.yml', '.github/workflows/signed-in-e2e.yml'].map(
      (file) => [file, readFileSync(file, 'utf8')]
    );
    const defaultOn = new Set([...motion, ...calmIdle, 'VITE_AGENT_DROP_PROMPT']);
    for (const name of [...motion, ...calmIdle, ...switches]) {
      const expr = defaultOn.has(name)
        ? `\${{ vars.${name} || 'true' }}`
        : `\${{ vars.${name} }}`;
      expect(build[name], `${WEB_BUILD} Build frontend: ${name}`).toBe(expr);
      expect(resolve(name, build[name], {}), `${name} default`).toBe(
        defaultOn.has(name) ? 'true' : ''
      );
      if (defaultOn.has(name)) {
        expect(resolve(name, build[name], { [name]: 'false' }), `${name} kill switch`).toBe(
          'false'
        );
      }
      expect(image, `deploy-production.yml build-arg ${name}`).toContain(
        `--build-arg ${name}="${expr}"`
      );
      expect(dockerfile, `Dockerfile.ui ARG ${name}`).toMatch(new RegExp(`^ARG ${name}=""$`, 'm'));
      expect(dockerfile, `Dockerfile.ui ENV ${name}`).toContain(`${name}=$${name}`);
      for (const [file, text] of walks) {
        expect(text, `${file}: PROD_VAR_${name}`).toContain(
          `PROD_VAR_${name}: \${{ vars.${name} }}`
        );
      }
    }
  });

  it('passes the Stripe browser key to each web build; the walks get only whether it is set', () => {
    const name = 'VITE_STRIPE_PUBLISHABLE_KEY';
    const build = stepEnv(workflow, 'Build frontend');
    expect(build[name], `${WEB_BUILD} Build frontend: ${name}`).toBe(`\${{ vars.${name} }}`);
    expect(readFileSync('.github/workflows/deploy-production.yml', 'utf8')).toContain(
      `--build-arg ${name}="\${{ vars.${name} }}"`
    );
    const dockerfile = readFileSync('docker/Dockerfile.ui', 'utf8');
    expect(dockerfile).toMatch(new RegExp(`^ARG ${name}=""$`, 'm'));
    expect(dockerfile).toContain(`${name}=$${name}`);
    for (const file of ['.github/workflows/menu-e2e.yml', '.github/workflows/signed-in-e2e.yml']) {
      const text = readFileSync(file, 'utf8');
      expect(text, file).toContain(`PROD_VAR_${name}_SET: \${{ vars.${name} != '' }}`);
      expect(text, file).not.toMatch(new RegExp(`vars\\.${name}\\s*\\}\\}`));
    }
    // The real key never reaches the walk; an unset one stays unset (no card payments)
    expect(webFlags(workflow, { [name]: 'pk_live_real' })[name]).toBe(PLACEHOLDERS[name]);
    expect(webFlags(workflow, {})[name]).toBe('');
  });

  it('never builds the dev panel key or the Google One Tap client id into prod web', () => {
    // VITE_DEV_PANEL_KEY opens the debug-only dev panel; a prod build must not have one.
    // VITE_GOOGLE_CLIENT_ID turns on Google One Tap, which Seth declined on 2026-11-09:
    // the popup sign-in stays. Neither may reach a prod web build.
    const files = [
      '.github/workflows/deploy-firebase.yml',
      '.github/workflows/deploy-production.yml',
      'docker/Dockerfile.ui',
    ];
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      for (const name of ['VITE_DEV_PANEL_KEY', 'VITE_GOOGLE_CLIENT_ID']) {
        expect(text.includes(name), `${file} must not mention ${name}`).toBe(false);
      }
    }
  });

  it('passes every web build flag to the prod UI image too: a build-arg plus an ARG and ENV', () => {
    // Known gaps on main: the image build never gets these, so prod web takes the code's
    // default (gate-first on, try-first off) and the repo variable can't change it.
    // Remove a name once deploy-production.yml and Dockerfile.ui pass it.
    const KNOWN_GAPS = new Set(['VITE_GATE_FIRST', 'VITE_TRY_FIRST']);
    const build = stepEnv(workflow, 'Build frontend');
    const image = readFileSync('.github/workflows/deploy-production.yml', 'utf8');
    const dockerfile = readFileSync('docker/Dockerfile.ui', 'utf8');
    const names = Object.keys(build).filter((name) => name.startsWith('VITE_'));
    expect(names.length).toBeGreaterThanOrEqual(25);
    for (const name of names) {
      const passed = [
        image.includes(`--build-arg ${name}="${build[name]}"`),
        new RegExp(`^ARG ${name}=""$`, 'm').test(dockerfile),
        dockerfile.includes(`${name}=$${name}`),
      ];
      // A known gap must stay fully missing, so the list can only shrink.
      const want = KNOWN_GAPS.has(name) ? [false, false, false] : [true, true, true];
      expect(passed, `${name}: [build-arg, ARG, ENV] in the prod UI image`).toEqual(want);
    }
  });

  it("takes the API server's on/off flags from its prod env file", () => {
    const flags = serverFlags(readFileSync(SERVER_ENV, 'utf8'));
    expect(flags.MEMORY_VIEW).toBe('on');
    expect(flags.PROMISES_PANEL).toBe('on');
    expect(Object.values(flags).every((v) => v === 'on' || v === 'off')).toBe(true);
    expect(flags).not.toHaveProperty('ALLOWED_ORIGINS');
  });

  it('aligns coupled web flags off when their backing server flag is off', () => {
    expect(COUPLED_SERVER_FLAGS.VITE_PROMISES_PANEL).toBe('PROMISES_PANEL');
    const alignedOff = webFlags(
      workflow,
      { VITE_PROMISES_PANEL: 'true', VITE_MEMORY_VIEW: 'true' },
      { PROMISES_PANEL: 'off', MEMORY_VIEW: 'on' }
    );
    expect(alignedOff.VITE_PROMISES_PANEL).toBe('');
    expect(alignedOff.VITE_MEMORY_VIEW).toBe('true');

    const alignedOn = alignWithServerFlags(
      { VITE_PROMISES_PANEL: 'true', VITE_MEMORY_VIEW: 'true' },
      { PROMISES_PANEL: 'on', MEMORY_VIEW: 'on' }
    );
    expect(alignedOn.VITE_PROMISES_PANEL).toBe('true');
  });
});
