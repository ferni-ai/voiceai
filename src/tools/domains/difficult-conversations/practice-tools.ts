/**
 * Difficult Conversations — Practice & Scripting Tools.
 *
 * @module tools/domains/difficult-conversations/practice-tools
 */

import { z } from 'zod';
import { getLogger } from '../../../utils/safe-logger.js';
import type { Tool, ToolContext, ToolDefinition } from '../../registry/types.js';
import { getToolDescription } from '../../utils/tool-descriptions.js';
import { CONVERSATION_FRAMEWORKS } from './frameworks-and-wisdom.js';
import type { LivekitToolFactory } from './index.js';

function formatPracticeResponse(
  whatToPractice: string,
  mode: 'coach-me' | 'role-play' | 'just-listen',
  context?: string
): string {
  let response = `**Practice Space**\n\n`;
  response += `What you want to say: "${whatToPractice}"\n`;
  if (context) response += `Context: ${context}\n`;
  response += `Mode: ${mode}\n\n---\n\n`;

  if (mode === 'just-listen') {
    response += `**I'm listening.**\n\n`;
    response += `Go ahead and say it out loud. Just speaking the words can help you find them.\n\n`;
    response += `When you're done, I can offer feedback if you want. Or we can just let it sit.\n\n`;
    response += `No judgment here. This is practice.`;
    return response;
  }

  if (mode === 'coach-me') {
    response += `**Let me coach you through this.**\n\nFirst, let's check the structure:\n\n`;
    response += `**1. Opening** - How will you start?\nTip: Start with intention, not accusation.\n`;
    response += `Example: "I want to talk about something that's been on my mind."\n\n`;
    response += `**2. Core message** - What's the ONE thing?\nTip: If you had 30 seconds, what would you say?\n\n`;
    response += `**3. Your experience** - How has this affected you?\nTip: "I feel [emotion]" not "You made me feel [emotion]"\n\n`;
    response += `**4. What you need** - What do you want to happen?\nTip: Be specific and actionable.\n\n`;
    response += `**5. Space for them** - Are you inviting dialogue?\nTip: "I want to understand your perspective too."\n\n---\n\n`;
    response += `Would you like to work through each of these parts?`;
    return response;
  }

  response += `**Let's role-play.**\n\nI can play the other person so you can practice.\n\n`;
  response += `Before we start:\n`;
  response += `- I'll respond how they might respond (you can tell me about them)\n`;
  response += `- You can try different approaches\n`;
  response += `- We can pause and discuss anytime\n`;
  response += `- This is practice - it doesn't have to be perfect\n\n`;
  response += `When you're ready, start the conversation as if you're talking to them.\n\n`;
  response += `(You can also tell me what kind of response you want me to give - easy, difficult, realistic.)`;
  return response;
}

function buildPracticeConversation(tool: LivekitToolFactory): ToolDefinition {
  return {
    id: 'practiceConversation',
    name: 'Practice Conversation',
    description: 'Role-play a difficult conversation in a safe space',
    domain: 'difficult-conversations',
    tags: ['difficult-conversations', 'practice', 'role-play', 'rehearsal'],
    create: (ctx: ToolContext): Tool =>
      tool({
        description: getToolDescription('practiceConversation'),
        parameters: z.object({
          whatToPractice: z.string().describe('What they want to practice saying'),
          mode: z
            .enum(['coach-me', 'role-play', 'just-listen'])
            .describe('How they want to practice'),
          context: z.string().optional().describe('Context about the situation'),
        }),
        execute: async ({ whatToPractice, mode, context }) => {
          getLogger().info({ agentId: ctx.agentId, mode }, 'Practicing conversation');
          await Promise.resolve();
          return formatPracticeResponse(whatToPractice, mode, context);
        },
      }),
  };
}

function formatBuildScript(situation: string, framework?: string): string {
  let response = `**Building Your Conversation Script**\n\nSituation: ${situation}\n\n---\n\n`;
  if (!framework || framework === 'custom') {
    response += `**Communication Frameworks:**\n\n`;
    Object.values(CONVERSATION_FRAMEWORKS).forEach((fw) => {
      response += `**${fw.name}**\n_Best for: ${fw.when_to_use}_\n\n`;
      fw.steps.forEach((step, i) => {
        response += `${i + 1}. **${step.step}:** ${step.description}\n   Example: ${step.example}\n`;
      });
      response += `\n`;
    });
    response += `Which framework resonates with your situation?`;
    return response;
  }

  const key = framework === 'nvc' ? 'nonviolent_communication' : framework;
  const frameworks: Record<string, (typeof CONVERSATION_FRAMEWORKS)['nonviolent_communication']> =
    CONVERSATION_FRAMEWORKS;
  const fw = frameworks[key] ?? CONVERSATION_FRAMEWORKS.nonviolent_communication;
  response += `**Using ${fw.name}:**\n\n_${fw.when_to_use}_\n\n**Fill in your script:**\n\n`;
  fw.steps.forEach((step, i) => {
    response += `**${i + 1}. ${step.step}**\n${step.description}\nTemplate: ${step.example}\nYour version: _[fill in]_\n\n`;
  });
  response += `---\n\n**Tips for delivery:**\n`;
  response += `- Breathe before you start\n- Speak slowly - slower than feels natural\n`;
  response += `- Pause after key points\n- Watch for their reaction and adjust\n`;
  response += `- It's okay to pause and collect yourself\n\nWould you like to practice this script?`;
  return response;
}

function buildScriptTool(tool: LivekitToolFactory): ToolDefinition {
  return {
    id: 'buildScript',
    name: 'Build Script',
    description: 'Create a framework or script for the conversation',
    domain: 'difficult-conversations',
    tags: ['difficult-conversations', 'script', 'framework', 'structure'],
    create: (ctx: ToolContext): Tool =>
      tool({
        description: getToolDescription('buildScript'),
        parameters: z.object({
          situation: z.string().describe('The situation they need to address'),
          framework: z
            .enum(['nvc', 'dear_man', 'softened_startup', 'custom'])
            .optional()
            .describe('Communication framework to use'),
        }),
        execute: async ({ situation, framework }) => {
          getLogger().info({ agentId: ctx.agentId, framework }, 'Building conversation script');
          await Promise.resolve();
          return formatBuildScript(situation, framework);
        },
      }),
  };
}

export function createPracticeTools(tool: LivekitToolFactory): ToolDefinition[] {
  return [buildPracticeConversation(tool), buildScriptTool(tool)];
}
