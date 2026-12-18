/**
 * Release management and tagging command.
 */

import { spawnSync } from 'child_process';
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  GCP_PROJECT,
  GCP_REGION,
  PROJECT_ROOT,
  SERVICES,
  colors,
  execCommand,
  log,
  messages,
} from './shared.js';

export async function handleRelease(args: string[]): Promise<void> {
  const subcommand = args[0] || 'status';

  log.header(`📦 Release Management`);

  if (subcommand === 'status') {
    console.log(`${colors.bold}Current Release Status:${colors.reset}\n`);

    // Get current version from package.json
    const packageJson = JSON.parse(readFileSync(join(PROJECT_ROOT, 'package.json'), 'utf-8'));
    console.log(`  Version: ${colors.cyan}${packageJson.version}${colors.reset}`);

    // Get git info
    const branch = execCommand('git rev-parse --abbrev-ref HEAD');
    const lastTag = execCommand('git describe --tags --abbrev=0 2>/dev/null') || 'none';
    const commitsSinceTag =
      execCommand(`git rev-list ${lastTag}..HEAD --count 2>/dev/null`) || 'N/A';
    const lastCommit = execCommand('git log -1 --format="%h %s"');

    console.log(`  Branch: ${colors.cyan}${branch}${colors.reset}`);
    console.log(`  Last tag: ${colors.cyan}${lastTag}${colors.reset}`);
    console.log(`  Commits since tag: ${commitsSinceTag}`);
    console.log(`  Last commit: ${colors.dim}${lastCommit}${colors.reset}`);

    // Check if there are uncommitted changes
    const uncommitted = execCommand('git status --porcelain');
    console.log(
      `  Uncommitted changes: ${uncommitted ? colors.yellow + 'Yes' : colors.green + 'None'}${colors.reset}`
    );

    // Show deployed versions
    console.log(`\n  ${colors.cyan}Deployed Versions:${colors.reset}`);
    for (const [name, service] of Object.entries(SERVICES)) {
      const revision = execCommand(
        `gcloud run services describe ${service} --project=${GCP_PROJECT} --region=${GCP_REGION} --format="value(status.latestReadyRevisionName)" 2>/dev/null`
      );
      console.log(`    ${name}: ${revision || 'not deployed'}`);
    }
  }

  if (subcommand === 'changelog') {
    const sinceTag =
      args[1] || execCommand('git describe --tags --abbrev=0 2>/dev/null') || 'HEAD~20';

    console.log(`${colors.bold}Changelog since ${sinceTag}:${colors.reset}\n`);

    // Group commits by type
    const commits = execCommand(`git log ${sinceTag}..HEAD --format="%s" 2>/dev/null`);

    if (!commits) {
      log.info('No commits since last tag');
      return;
    }

    const features: string[] = [];
    const fixes: string[] = [];
    const refactors: string[] = [];
    const other: string[] = [];

    for (const commit of commits.split('\n').filter(Boolean)) {
      if (commit.startsWith('feat')) {
        features.push(commit);
      } else if (commit.startsWith('fix')) {
        fixes.push(commit);
      } else if (commit.startsWith('refactor')) {
        refactors.push(commit);
      } else {
        other.push(commit);
      }
    }

    if (features.length > 0) {
      console.log(`  ${colors.green}Features:${colors.reset}`);
      features.forEach((c) => console.log(`    • ${c}`));
    }
    if (fixes.length > 0) {
      console.log(`  ${colors.yellow}Fixes:${colors.reset}`);
      fixes.forEach((c) => console.log(`    • ${c}`));
    }
    if (refactors.length > 0) {
      console.log(`  ${colors.blue}Refactors:${colors.reset}`);
      refactors.forEach((c) => console.log(`    • ${c}`));
    }
    if (other.length > 0) {
      console.log(`  ${colors.dim}Other:${colors.reset}`);
      other.forEach((c) => console.log(`    • ${c}`));
    }

    console.log();
    console.log(`  Total: ${commits.split('\n').filter(Boolean).length} commits`);
  }

  if (subcommand === 'create') {
    const version = args[1];

    if (!version) {
      log.error('Please specify a version');
      log.info('Usage: ferni release create <version>');
      log.info('Example: ferni release create v1.2.0');
      return;
    }

    console.log(`${colors.bold}Creating release ${version}...${colors.reset}\n`);

    // Check for uncommitted changes
    const uncommitted = execCommand('git status --porcelain');
    if (uncommitted) {
      log.error(messages.uncommittedChanges());
      return;
    }

    // Check if tag already exists
    const tagExists = execCommand(`git tag -l ${version}`);
    if (tagExists) {
      log.error(messages.tagExists(version));
      return;
    }

    // Update package.json version
    const versionNumber = version.startsWith('v') ? version.slice(1) : version;
    log.step(`Updating package.json to ${versionNumber}...`);
    execCommand(`npm version ${versionNumber} --no-git-tag-version`);

    // Generate changelog
    log.step('Generating changelog...');
    const lastTag = execCommand('git describe --tags --abbrev=0 2>/dev/null');
    const changelog = lastTag
      ? execCommand(`git log ${lastTag}..HEAD --format="- %s" 2>/dev/null`)
      : execCommand('git log --format="- %s" -20 2>/dev/null');

    // Create commit
    log.step('Creating release commit...');
    execCommand('git add package.json package-lock.json');
    execCommand(`git commit -m "chore: release ${version}"`);

    // Create tag
    log.step(`Creating tag ${version}...`);
    const tagMessage = `Release ${version}\n\n${changelog}`;
    spawnSync('git', ['tag', '-a', version, '-m', tagMessage], {
      cwd: PROJECT_ROOT,
      stdio: 'inherit',
    });

    console.log();
    log.success(`Release ${version} created!`);
    console.log();
    log.info('Next steps:');
    console.log(`  1. Review: ${colors.cyan}git show ${version}${colors.reset}`);
    console.log(`  2. Push: ${colors.cyan}git push origin main --tags${colors.reset}`);
    console.log(`  3. Deploy: merging to main runs the deploy workflows`);
  }

  if (subcommand === 'tag') {
    const version = args[1];

    if (!version) {
      // List existing tags
      console.log(`${colors.bold}Recent Tags:${colors.reset}\n`);
      const tags = execCommand('git tag -l --sort=-version:refname | head -10');
      if (tags) {
        tags
          .split('\n')
          .filter(Boolean)
          .forEach((tag) => {
            const date = execCommand(`git log -1 --format="%ci" ${tag} 2>/dev/null`);
            console.log(
              `  ${colors.cyan}${tag}${colors.reset} ${colors.dim}${date}${colors.reset}`
            );
          });
      } else {
        log.info('No tags found');
      }
      return;
    }

    // Create lightweight tag
    log.info(`Creating tag ${version}...`);
    spawnSync('git', ['tag', version], {
      cwd: PROJECT_ROOT,
      stdio: 'inherit',
    });
    log.success(`Tag ${version} created`);
  }

  if (subcommand === 'notes') {
    const version = args[1] || execCommand('git describe --tags --abbrev=0 2>/dev/null');

    if (!version) {
      log.error('No version specified and no tags found');
      return;
    }

    console.log(`${colors.bold}Release Notes for ${version}:${colors.reset}\n`);

    // Get tag message
    const tagMessage = execCommand(`git tag -l -n999 ${version} 2>/dev/null`);
    if (tagMessage) {
      console.log(tagMessage);
    } else {
      log.info('No release notes found for this tag');
    }

    // Get commits for this tag
    const prevTag = execCommand(`git describe --tags --abbrev=0 ${version}^ 2>/dev/null`);
    if (prevTag) {
      console.log(`\n${colors.bold}Commits:${colors.reset}`);
      const commits = execCommand(`git log ${prevTag}..${version} --format="  • %s" 2>/dev/null`);
      console.log(commits);
    }
  }

  if (subcommand === 'history') {
    console.log(`${colors.bold}Release History:${colors.reset}\n`);

    const tags = execCommand('git tag -l --sort=-version:refname | head -10');
    if (!tags) {
      log.info('No releases found');
      return;
    }

    for (const tag of tags.split('\n').filter(Boolean)) {
      const date = execCommand(`git log -1 --format="%ci" ${tag} 2>/dev/null`).split(' ')[0];
      const commitCount = execCommand(`git rev-list ${tag} --count 2>/dev/null`);
      console.log(
        `  ${colors.cyan}${tag.padEnd(12)}${colors.reset} ${colors.dim}${date}${colors.reset}  (${commitCount} commits total)`
      );
    }
  }
}
