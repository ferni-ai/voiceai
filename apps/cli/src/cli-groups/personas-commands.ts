/**
 * Persona management CLI command.
 */

import { spawnSync } from 'child_process';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { PROJECT_ROOT, Spinner, colors, execCommand, icons, log } from './shared.js';

export async function handlePersonas(args: string[]): Promise<void> {
  const subcommand = args[0] || 'list';

  log.header(`🎭 Persona Management`);

  const personaDir = join(PROJECT_ROOT, 'src', 'personas', 'bundles');

  if (subcommand === 'list') {
    console.log(`${colors.bold}Available Personas:${colors.reset}\n`);

    const personas = execCommand(`ls -d ${personaDir}/*/ 2>/dev/null | xargs -I{} basename {}`);
    if (personas) {
      const personaList = personas.split('\n').filter(Boolean);
      for (const persona of personaList) {
        const manifestPath = join(personaDir, persona, 'persona.manifest.json');
        let info = '';
        try {
          const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8'));
          info = ` ${colors.dim}- ${manifest.displayName || persona}${colors.reset}`;
        } catch {
          // No manifest
        }
        console.log(`  ${colors.green}${icons.bullet}${colors.reset} ${persona}${info}`);
      }
      console.log();
      log.info(`Total: ${personaList.length} personas`);
    } else {
      log.warn('No personas found');
    }
  }

  if (subcommand === 'show') {
    const personaId = args[1];
    if (!personaId) {
      log.error('Please specify a persona ID');
      log.info('Usage: ferni personas show <persona-id>');
      return;
    }

    const manifestPath = join(personaDir, personaId, 'persona.manifest.json');
    const systemPromptPath = join(personaDir, personaId, 'identity', 'system-prompt.md');

    console.log(`${colors.bold}Persona: ${personaId}${colors.reset}\n`);

    if (existsSync(manifestPath)) {
      try {
        const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8'));
        console.log(
          `  ${colors.cyan}Display Name:${colors.reset} ${manifest.displayName || 'N/A'}`
        );
        console.log(
          `  ${colors.cyan}Voice:${colors.reset} ${manifest.voice?.provider || 'N/A'} - ${manifest.voice?.id || 'N/A'}`
        );
        console.log(`  ${colors.cyan}Model:${colors.reset} ${manifest.model || 'default'}`);
        if (manifest.capabilities) {
          console.log(
            `  ${colors.cyan}Capabilities:${colors.reset} ${manifest.capabilities.join(', ')}`
          );
        }
      } catch (e) {
        log.error('Failed to parse manifest');
      }
    } else {
      log.warn('No manifest found');
    }

    console.log();
    if (existsSync(systemPromptPath)) {
      const promptPreview = readFileSync(systemPromptPath, 'utf-8').slice(0, 500);
      console.log(`${colors.bold}System Prompt Preview:${colors.reset}\n`);
      console.log(`  ${colors.dim}${promptPreview.replace(/\n/g, '\n  ')}...${colors.reset}`);
    }
  }

  if (subcommand === 'validate') {
    console.log(`${colors.bold}Validating all personas...${colors.reset}\n`);

    const spinner = new Spinner('Running persona validation...');
    spinner.start();

    const result = spawnSync('npm', ['run', 'validate', 'personas'], {
      cwd: PROJECT_ROOT,
      stdio: 'pipe',
      shell: true,
    });

    spinner.stop(result.status === 0);

    if (result.status !== 0) {
      console.log(result.stdout?.toString() || result.stderr?.toString());
    }
  }

  if (subcommand === 'generate') {
    log.info('Generating persona files...');

    spawnSync('npm', ['run', 'generate', 'personas'], {
      cwd: PROJECT_ROOT,
      stdio: 'inherit',
      shell: true,
    });
  }

  if (subcommand === 'stats') {
    console.log(`${colors.bold}Persona Statistics:${colors.reset}\n`);

    const personas = execCommand(`ls -d ${personaDir}/*/ 2>/dev/null | xargs -I{} basename {}`);
    const personaList = personas.split('\n').filter(Boolean);

    let totalTools = 0;
    let totalBehaviors = 0;

    for (const persona of personaList) {
      const toolsDir = join(personaDir, persona, 'tools');
      const behaviorsDir = join(personaDir, persona, 'content', 'behaviors');

      const tools = existsSync(toolsDir)
        ? execCommand(`ls ${toolsDir}/*.ts 2>/dev/null | wc -l`).trim()
        : '0';
      const behaviors = existsSync(behaviorsDir)
        ? execCommand(`ls ${behaviorsDir}/*.json 2>/dev/null | wc -l`).trim()
        : '0';

      totalTools += parseInt(tools);
      totalBehaviors += parseInt(behaviors);

      console.log(`  ${colors.cyan}${persona}:${colors.reset}`);
      console.log(`    Tools: ${tools}, Behaviors: ${behaviors}`);
    }

    console.log();
    console.log(
      `  ${colors.bold}Total:${colors.reset} ${personaList.length} personas, ${totalTools} tools, ${totalBehaviors} behaviors`
    );
  }

  if (subcommand === 'compare') {
    const persona1 = args[1];
    const persona2 = args[2];

    if (!persona1 || !persona2) {
      log.error('Please specify two personas to compare');
      log.info('Usage: ferni personas compare <persona1> <persona2>');
      return;
    }

    console.log(`${colors.bold}Comparing ${persona1} vs ${persona2}:${colors.reset}\n`);
    log.info('Comparison feature coming soon');
  }
}
