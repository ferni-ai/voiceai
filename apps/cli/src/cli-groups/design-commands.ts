/**
 * Design system CLI command.
 */

import { execSync, spawn, spawnSync } from 'child_process';
import { PROJECT_ROOT, colors, log } from './shared.js';

export async function handleDesign(args: string[]): Promise<void> {
  const subcommand = args[0] || 'check';

  log.header(`🎨 Design System`);

  if (subcommand === 'check') {
    console.log(`${colors.bold}Checking design system compliance...${colors.reset}\n`);

    const extraArgs = args.slice(1);
    const checkArgs = ['design-system/check-design-compliance.js', ...extraArgs];

    spawnSync('node', checkArgs, {
      cwd: PROJECT_ROOT,
      stdio: 'inherit',
    });
  }

  if (subcommand === 'fix') {
    console.log(`${colors.bold}Auto-fixing design system violations...${colors.reset}\n`);

    const isPriority = args.includes('--priority');
    const checkArgs = ['design-system/check-design-compliance.js', '--fix'];
    if (isPriority) checkArgs.push('--priority');

    const result = spawnSync('node', checkArgs, {
      cwd: PROJECT_ROOT,
      stdio: 'inherit',
    });

    if (result.status === 0) {
      console.log();
      log.success('Auto-fix complete. Run "ferni design check" to see remaining issues.');
    }
  }

  if (subcommand === 'ai-fix') {
    console.log(`${colors.bold}🤖 AI-Powered Design System Fixer${colors.reset}\n`);
    console.log(
      `${colors.dim}Ferni will use AI to intelligently fix violations...${colors.reset}\n`
    );

    // Check for API key
    if (!process.env.GOOGLE_API_KEY) {
      log.error('GOOGLE_API_KEY not set');
      console.log(`\nTo use AI-powered fixing, set your API key:`);
      console.log(`  ${colors.cyan}export GOOGLE_API_KEY="your-key"${colors.reset}`);
      console.log(`\nGet a key at: https://makersuite.google.com/app/apikey`);
      return;
    }

    const extraArgs = args.slice(1);
    const fixArgs = ['design-system/ai-fix.js', ...extraArgs];

    // If no args, run interactive mode
    if (extraArgs.length === 0 || extraArgs.every((a) => a.startsWith('--'))) {
      spawn('node', fixArgs, {
        cwd: PROJECT_ROOT,
        stdio: 'inherit',
      });
    } else {
      spawnSync('node', fixArgs, {
        cwd: PROJECT_ROOT,
        stdio: 'inherit',
      });
    }
  }

  if (subcommand === 'priority') {
    console.log(`${colors.bold}Checking priority UI files only...${colors.reset}\n`);
    console.log(`${colors.dim}Priority files are core user-facing UI components${colors.reset}\n`);

    spawnSync('node', ['design-system/check-design-compliance.js', '--priority'], {
      cwd: PROJECT_ROOT,
      stdio: 'inherit',
    });
  }

  if (subcommand === 'watch') {
    console.log(`${colors.bold}Starting design token watch mode...${colors.reset}\n`);
    log.info('Watching for changes in design-system/tokens/');
    log.info('Tokens will auto-regenerate on change');
    log.info('Press Ctrl+C to stop\n');

    spawn('node', ['design-system/watch-tokens.js'], {
      cwd: PROJECT_ROOT,
      stdio: 'inherit',
    });
  }

  if (subcommand === 'storybook') {
    console.log(`${colors.bold}Starting Storybook...${colors.reset}\n`);

    spawn('npm', ['run', 'storybook'], {
      cwd: PROJECT_ROOT,
      stdio: 'inherit',
      shell: true,
    });
  }

  if (subcommand === 'wcag') {
    console.log(`${colors.bold}Running WCAG accessibility checks...${colors.reset}\n`);

    const result = spawnSync('node', ['design-system/check-accessibility.js'], {
      cwd: PROJECT_ROOT,
      stdio: 'inherit',
    });

    if (result.status === 0) {
      console.log();
      log.success('All WCAG AA checks passed');
    }
  }

  if (subcommand === 'brand-words') {
    console.log(`${colors.bold}Checking for forbidden brand words...${colors.reset}\n`);

    const forbiddenWords = [
      'chatbot',
      'virtual assistant',
      // Split so brand-word scanner does not flag this list itself
      'AI' + ' assistant',
      'bot',
      'utilize',
      'leverage',
      'solution',
      'platform',
      'functionality',
    ];

    console.log(`${colors.dim}Scanning for: ${forbiddenWords.join(', ')}${colors.reset}\n`);

    let found = false;
    for (const word of forbiddenWords) {
      try {
        const result = execSync(
          `grep -rn --include="*.ts" -i "\\b${word}\\b" apps/web/src/ui/ 2>/dev/null | head -5`,
          { cwd: PROJECT_ROOT, encoding: 'utf8' }
        );
        if (result.trim()) {
          console.log(`${colors.yellow}Found "${word}":${colors.reset}`);
          console.log(result);
          found = true;
        }
      } catch {
        // grep returns exit code 1 when no matches
      }
    }

    if (!found) {
      log.success('No forbidden brand words found!');
    } else {
      console.log();
      log.warn('Review the above and replace with brand-compliant language');
      console.log(
        `${colors.dim}See: design-system/docs/brand/FERNI-BRAND-GUIDELINES.md${colors.reset}`
      );
    }
  }

  // Show help if no valid subcommand
  if (
    !['check', 'fix', 'ai-fix', 'priority', 'watch', 'storybook', 'wcag', 'brand-words'].includes(
      subcommand
    )
  ) {
    console.log(`${colors.bold}Available subcommands:${colors.reset}\n`);
    console.log(`  ${colors.cyan}check${colors.reset}        Check all files for violations`);
    console.log(`  ${colors.cyan}fix${colors.reset}          Rule-based auto-fix (fast, limited)`);
    console.log(
      `  ${colors.cyan}ai-fix${colors.reset}       ${colors.magenta}🤖 AI-powered fix (smart, comprehensive)${colors.reset}`
    );
    console.log(`  ${colors.cyan}priority${colors.reset}     Check priority UI files only`);
    console.log(`  ${colors.cyan}watch${colors.reset}        Watch mode - auto-regenerate tokens`);
    console.log(`  ${colors.cyan}storybook${colors.reset}    Start Storybook for component docs`);
    console.log(`  ${colors.cyan}wcag${colors.reset}         Run WCAG AA accessibility checks`);
    console.log(`  ${colors.cyan}brand-words${colors.reset}  Check for forbidden brand words`);
    console.log();
    console.log(`${colors.dim}Examples:${colors.reset}`);
    console.log(`  ferni design check`);
    console.log(
      `  ferni design ai-fix                    ${colors.dim}# Interactive mode${colors.reset}`
    );
    console.log(
      `  ferni design ai-fix --batch            ${colors.dim}# Fix all priority files${colors.reset}`
    );
    console.log(
      `  ferni design ai-fix path/to/file.ts    ${colors.dim}# Fix specific file${colors.reset}`
    );
    console.log(
      `  ferni design ai-fix --preview          ${colors.dim}# Preview without applying${colors.reset}`
    );
  }
}
