/**
 * Dependency inspection and maintenance command.
 */

import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import {
  PROJECT_ROOT,
  Spinner,
  colors,
  execCommand,
  execCommandWithStatus,
  log,
} from './shared.js';

export async function handleDeps(args: string[]): Promise<void> {
  const subcommand = args[0] || 'audit';

  log.header(`📦 Dependency Management`);

  if (subcommand === 'audit') {
    console.log(`${colors.bold}Security Audit:${colors.reset}\n`);

    // Run npm audit
    const spinner = new Spinner('Running security audit...');
    spinner.start();

    const auditResult = execCommandWithStatus('npm audit --json 2>/dev/null');
    spinner.stop(true);

    if (auditResult.success) {
      try {
        const audit = JSON.parse(auditResult.output);
        const vulnerabilities = audit.metadata?.vulnerabilities || {};

        const critical = vulnerabilities.critical || 0;
        const high = vulnerabilities.high || 0;
        const moderate = vulnerabilities.moderate || 0;
        const low = vulnerabilities.low || 0;

        console.log(`  ${colors.red}Critical:${colors.reset} ${critical}`);
        console.log(`  ${colors.yellow}High:${colors.reset} ${high}`);
        console.log(`  ${colors.blue}Moderate:${colors.reset} ${moderate}`);
        console.log(`  ${colors.dim}Low:${colors.reset} ${low}`);

        if (critical > 0 || high > 0) {
          console.log();
          log.warn('Run `npm audit fix` to fix vulnerabilities');
        } else {
          console.log();
          log.success('No critical or high vulnerabilities found');
        }
      } catch {
        log.info('Could not parse audit results');
        // Fallback to text output
        const textAudit = execCommand('npm audit 2>&1 | head -30');
        console.log(textAudit);
      }
    }

    // Check frontend too
    const frontendPath = join(PROJECT_ROOT, 'apps/web');
    if (existsSync(frontendPath)) {
      console.log(`\n${colors.bold}Frontend Audit:${colors.reset}\n`);
      const frontendAudit = execCommand(`cd ${frontendPath} && npm audit 2>&1 | head -10`);
      console.log(frontendAudit);
    }
  }

  if (subcommand === 'outdated') {
    console.log(`${colors.bold}Outdated Dependencies:${colors.reset}\n`);

    const spinner = new Spinner('Checking for updates...');
    spinner.start();

    const outdated = execCommand('npm outdated 2>&1');
    spinner.stop(true);

    if (outdated) {
      console.log(outdated);
    } else {
      log.success('All dependencies are up to date');
    }

    // Check frontend
    const frontendPath = join(PROJECT_ROOT, 'apps/web');
    if (existsSync(frontendPath)) {
      console.log(`\n${colors.bold}Frontend:${colors.reset}\n`);
      const frontendOutdated = execCommand(`cd ${frontendPath} && npm outdated 2>&1`);
      if (frontendOutdated) {
        console.log(frontendOutdated);
      } else {
        log.success('All frontend dependencies are up to date');
      }
    }
  }

  if (subcommand === 'update') {
    const pkg = args[1];

    if (pkg) {
      console.log(`${colors.bold}Updating ${pkg}...${colors.reset}\n`);

      const spinner = new Spinner(`Updating ${pkg}...`);
      spinner.start();

      const result = execCommandWithStatus(`npm update ${pkg}`);
      spinner.stop(result.success);

      if (result.success) {
        log.success(`Updated ${pkg}`);
      } else {
        log.error(`Failed to update ${pkg}`);
      }
    } else {
      console.log(`${colors.bold}Updating all dependencies...${colors.reset}\n`);

      log.warn('This will update all packages to their latest semver-compatible versions');
      console.log(`\n  To update all: ${colors.cyan}npm update${colors.reset}`);
      console.log(`  To update specific: ${colors.cyan}ferni deps update <package>${colors.reset}`);
      console.log(
        `  To update to latest: ${colors.cyan}npm install <package>@latest${colors.reset}`
      );
    }
  }

  if (subcommand === 'cleanup') {
    console.log(`${colors.bold}Cleaning up dependencies...${colors.reset}\n`);

    // Find potentially unused dependencies
    const spinner = new Spinner('Analyzing dependency usage...');
    spinner.start();

    // Check package.json dependencies
    const packageJson = JSON.parse(readFileSync(join(PROJECT_ROOT, 'package.json'), 'utf-8'));
    const deps = Object.keys(packageJson.dependencies || {});
    const devDeps = Object.keys(packageJson.devDependencies || {});

    spinner.stop(true);

    console.log(`  ${colors.cyan}Dependencies:${colors.reset} ${deps.length}`);
    console.log(`  ${colors.cyan}Dev Dependencies:${colors.reset} ${devDeps.length}`);

    // Check for duplicates in lock file
    const duplicates = execCommand(
      `npm ls --all 2>/dev/null | grep -E "deduped|invalid" | head -10`
    );
    if (duplicates) {
      console.log(`\n  ${colors.yellow}Potential issues:${colors.reset}`);
      console.log(duplicates);
    }

    console.log(`\n  ${colors.bold}Cleanup commands:${colors.reset}`);
    console.log(`    ${colors.cyan}npm prune${colors.reset} - Remove extraneous packages`);
    console.log(`    ${colors.cyan}npm dedupe${colors.reset} - Reduce duplication`);
    console.log(
      `    ${colors.cyan}rm -rf node_modules && npm install${colors.reset} - Fresh install`
    );
  }

  if (subcommand === 'licenses') {
    console.log(`${colors.bold}License Analysis:${colors.reset}\n`);

    const spinner = new Spinner('Analyzing licenses...');
    spinner.start();

    // Try to use license-checker if available, otherwise basic analysis
    const hasLicenseChecker = execCommand('npx license-checker --version 2>/dev/null');

    if (hasLicenseChecker) {
      const licenses = execCommand('npx license-checker --summary 2>/dev/null');
      spinner.stop(true);
      console.log(licenses);
    } else {
      spinner.stop(true);

      // Basic license check from package-lock.json
      const packageJson = JSON.parse(readFileSync(join(PROJECT_ROOT, 'package.json'), 'utf-8'));
      const license = packageJson.license || 'Not specified';

      console.log(`  Project license: ${colors.cyan}${license}${colors.reset}`);
      console.log(`\n  For detailed analysis, install license-checker:`);
      console.log(`    ${colors.cyan}npm install -g license-checker${colors.reset}`);
      console.log(`    ${colors.cyan}license-checker --summary${colors.reset}`);
    }
  }

  if (subcommand === 'tree') {
    const pkg = args[1];

    if (pkg) {
      console.log(`${colors.bold}Dependency tree for ${pkg}:${colors.reset}\n`);
      const tree = execCommand(`npm ls ${pkg} 2>&1`);
      console.log(tree);
    } else {
      console.log(`${colors.bold}Top-level dependencies:${colors.reset}\n`);
      const tree = execCommand('npm ls --depth=0 2>&1');
      console.log(tree);

      console.log(`\n  For full tree: ${colors.cyan}npm ls${colors.reset}`);
      console.log(`  For specific package: ${colors.cyan}ferni deps tree <package>${colors.reset}`);
    }
  }
}
