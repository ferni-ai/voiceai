/**
 * Platform and codebase audit command.
 */

import { spawnSync } from 'child_process';
import { join } from 'path';
import { PROJECT_ROOT, colors, log } from './shared.js';

export async function handleAudit(args: string[]): Promise<void> {
  const subcommand = args[0] || 'status';

  log.header(`🔍 Code & Architecture Audit`);

  const scriptsDir = join(PROJECT_ROOT, 'scripts');

  if (!subcommand || subcommand === 'status') {
    console.log(`${colors.bold}Audit Commands:${colors.reset}\n`);
    console.log(
      `  ${colors.cyan}ferni audit quality${colors.reset}       - Run code quality checks`
    );
    console.log(
      `  ${colors.cyan}ferni audit architecture${colors.reset}  - Validate architecture layers`
    );
    console.log(
      `  ${colors.cyan}ferni audit bth${colors.reset}           - Audit Better Than Human capabilities`
    );
    console.log(
      `  ${colors.cyan}ferni audit tools${colors.reset}         - Validate tool definitions`
    );
    console.log(`  ${colors.cyan}ferni audit data-layer${colors.reset}    - Validate data layer`);
    console.log(
      `  ${colors.cyan}ferni audit intelligence${colors.reset}  - Validate intelligence system`
    );
    console.log(`  ${colors.cyan}ferni audit legacy${colors.reset}        - Find legacy code`);
    console.log(
      `  ${colors.cyan}ferni audit a11y${colors.reset}          - Run accessibility audit`
    );
    console.log(
      `  ${colors.cyan}ferni audit package${colors.reset}     - Run src package audit (quality + arch + checklist)`
    );
    console.log(
      `  ${colors.cyan}ferni audit package <name>${colors.reset} - Audit one package (e.g. agents, memory)`
    );
    console.log(`  ${colors.cyan}ferni audit all${colors.reset}           - Run all audits`);
    return;
  }

  if (subcommand === 'quality') {
    console.log(`${colors.cyan}Running code quality checks...${colors.reset}\n`);
    spawnSync('sh', ['-c', 'pnpm quality:check'], { stdio: 'inherit' });
  }

  if (subcommand === 'architecture') {
    console.log(`${colors.cyan}Validating architecture layers...${colors.reset}\n`);
    spawnSync('sh', ['-c', 'pnpm quality:arch'], { stdio: 'inherit' });
  }

  if (subcommand === 'bth') {
    console.log(`${colors.cyan}Auditing Better Than Human capabilities...${colors.reset}\n`);
    spawnSync('sh', ['-c', `npx tsx ${scriptsDir}/audit-better-than-human.ts`], {
      stdio: 'inherit',
    });
  }

  if (subcommand === 'tools') {
    console.log(`${colors.cyan}Validating tool definitions...${colors.reset}\n`);
    spawnSync('sh', ['-c', `npx tsx ${scriptsDir}/validate-tools.ts`], { stdio: 'inherit' });
  }

  if (subcommand === 'data-layer') {
    console.log(`${colors.cyan}Validating data layer...${colors.reset}\n`);
    spawnSync('sh', ['-c', `npx tsx ${scriptsDir}/validate-data-layer.ts`], { stdio: 'inherit' });
  }

  if (subcommand === 'intelligence') {
    console.log(`${colors.cyan}Validating intelligence system...${colors.reset}\n`);
    spawnSync('sh', ['-c', `npx tsx ${scriptsDir}/validate-intelligence-system.ts`], {
      stdio: 'inherit',
    });
  }

  if (subcommand === 'legacy') {
    console.log(`${colors.cyan}Finding legacy code patterns...${colors.reset}\n`);
    spawnSync('sh', ['-c', `npx tsx ${scriptsDir}/find-legacy-code.ts`], { stdio: 'inherit' });
  }

  if (subcommand === 'a11y') {
    console.log(`${colors.cyan}Running accessibility audit...${colors.reset}\n`);
    spawnSync('sh', ['-c', `${scriptsDir}/a11y-audit.sh`], { stdio: 'inherit' });
  }

  if (subcommand === 'package') {
    const pkgName = args[1];
    console.log(`${colors.cyan}src package audit${colors.reset}\n`);
    console.log('Running quality:check and quality:arch...\n');
    const checkResult = spawnSync('sh', ['-c', 'pnpm quality:check'], { stdio: 'inherit' });
    const archResult = spawnSync('sh', ['-c', 'pnpm quality:arch'], { stdio: 'inherit' });
    const auditDocPath = join(PROJECT_ROOT, 'docs', 'audits', 'SRC-PACKAGE-AUDIT.md');
    console.log(`\n${colors.bold}Checklist:${colors.reset} ${auditDocPath}`);
    if (pkgName) {
      console.log(
        `\nPackage ${colors.cyan}src/${pkgName}${colors.reset}: use the six criteria (clean code, clean architecture, wired, normalized, e2e, valuable) in the doc above.`
      );
      console.log('Run tests: pnpm vitest run src/' + pkgName + ' --reporter=dot');
    } else {
      console.log(
        '\nPackages: agents, api, audio, config, context, conversation, diagnostics, errors, handoff, intelligence, integrations, memory, marketplace, personas, personality, runtime, servers, services, session, speech, ssml, tasks, tools, types, utils, workers, jobs, i18n.'
      );
      console.log('Run ferni audit package <name> to focus one package.');
    }
    process.exit(checkResult.status !== 0 || archResult.status !== 0 ? 1 : 0);
  }

  if (subcommand === 'all') {
    console.log(`${colors.cyan}Running all audits...${colors.reset}\n`);

    const audits = [
      { name: 'Quality', cmd: 'pnpm quality:check' },
      { name: 'Architecture', cmd: 'pnpm quality:arch' },
      { name: 'Better Than Human', cmd: `npx tsx ${scriptsDir}/audit-better-than-human.ts` },
      { name: 'Tools', cmd: `npx tsx ${scriptsDir}/validate-tools.ts` },
    ];

    for (const audit of audits) {
      console.log(`\n${colors.bold}Running ${audit.name} audit...${colors.reset}`);
      spawnSync('sh', ['-c', audit.cmd], { stdio: 'inherit' });
    }
  }
}
