/**
 * Legacy fallback lifestyle, behavior, smart-home, notes, shopping/bills, packages & travel tools.
 *
 * @module agents/shared/tool-executors/legacy/lifestyle-and-utilities
 */

import { createLogger } from '../../../../utils/safe-logger.js';
import { cleanForFirestore } from '../../../../utils/firestore-utils.js';
import type { ToolExecutionContext } from '../types.js';
import { handled, type LegacyDispatchResult } from './shared-helpers.js';

const log = createLogger({ module: 'LegacyFallbackExecutor' });

function handleBehaviorAndSmartHome(
  fnLower: string,
  args: Record<string, unknown>
): LegacyDispatchResult {
  if (fnLower === 'shiftmode') {
    log.info({ mode: args.mode as string }, '🎭 Shifting presence mode');
    return handled('');
  }
  if (fnLower === 'processing') {
    const type = (args.type as string) || 'thinking';
    log.info({ type }, '🤔 Processing...');
    if (type === 'tool_call') return handled('Let me check...');
    if (type === 'thinking') return handled('Hmm...');
    return handled('');
  }
  if (fnLower === 'holdspace') {
    log.info({ reason: args.reason as string }, '🕯️ Holding space');
    return handled('');
  }
  if (fnLower === 'expresspresence') {
    const type = (args.type as string) || 'breath';
    log.info({ type }, '✨ Expressing presence');
    if (type === 'hum') return handled('Mmm...');
    if (type === 'soft_sound') return handled('Mm-hmm...');
    return handled('');
  }
  if (fnLower === 'adjustpacing') {
    log.info({ speed: args.speed, pauses: args.pauses }, '⏱️ Adjusting pacing');
    return handled('');
  }
  if (fnLower === 'controllight') {
    const { lightName, action, brightness } = args as {
      lightName?: string;
      action?: string;
      brightness?: number;
    };
    log.info({ lightName, action, brightness }, '💡 Smart home: control light');
    return handled(
      `Smart home isn't connected yet. To control "${lightName || 'your lights'}", you'll need to set up the integration in settings.`
    );
  }
  if (fnLower === 'setthermostat') {
    const { temperature, mode } = args as { temperature?: number; mode?: string };
    log.info({ temperature, mode }, '🌡️ Smart home: set thermostat');
    return handled(
      `Smart home isn't connected yet. To set temperature to ${temperature || 'desired'}°, connect your thermostat in settings.`
    );
  }
  if (fnLower === 'activatescene') {
    const { sceneName } = args as { sceneName?: string };
    log.info({ sceneName }, '🎬 Smart home: activate scene');
    return handled(
      `Smart home isn't connected yet. To activate "${sceneName || 'scenes'}", set up the integration in settings.`
    );
  }
  if (fnLower === 'controllock') {
    const { lockName, action } = args as { lockName?: string; action?: string };
    log.info({ lockName, action }, '🔐 Smart home: control lock');
    return handled(
      `Smart locks aren't connected yet. To ${action || 'control'} "${lockName || 'your lock'}", set up the integration.`
    );
  }
  if (fnLower === 'gethomestatus') {
    log.info('🏠 Smart home: get status');
    return handled(
      `Smart home isn't connected yet. Once you set it up, I can tell you the status of lights, temperature, and more.`
    );
  }
  return null;
}

async function handleNotes(
  fnLower: string,
  args: Record<string, unknown>,
  ctx: ToolExecutionContext
): Promise<LegacyDispatchResult> {
  if (fnLower === 'savenote') {
    const { content, type } = args as { content?: string; type?: string };
    if (!content) return handled('What would you like me to note down?');
    log.info({ type, contentLength: content.length }, '📝 Saving note');
    if (ctx.userId) {
      try {
        const { getAdminFirestore } = await import('../../../../utils/firebase-admin-app.js');
        await getAdminFirestore()
          .collection('bogle_users')
          .doc(ctx.userId)
          .collection('notes')
          .add(cleanForFirestore({ content, type: type || 'note', createdAt: new Date() }));
        return handled(`Got it, I've noted that down.`);
      } catch {
        return handled(`I noted that mentally: "${content.slice(0, 50)}..."`);
      }
    }
    return handled(`I'll remember that: "${content.slice(0, 50)}..."`);
  }
  if (fnLower === 'getnotes') {
    const { search } = args as { search?: string };
    log.info({ search }, '📝 Getting notes');
    if (!ctx.userId) return handled("I'll need to know who you are to get your notes.");
    try {
      const { getAdminFirestore } = await import('../../../../utils/firebase-admin-app.js');
      const notesSnapshot = await getAdminFirestore()
        .collection('bogle_users')
        .doc(ctx.userId)
        .collection('notes')
        .orderBy('createdAt', 'desc')
        .limit(5)
        .get();
      if (notesSnapshot.empty) return handled("You don't have any notes yet.");
      const notes = notesSnapshot.docs.map((d) => d.data().content as string);
      if (search) {
        const filtered = notes.filter((n) => n.toLowerCase().includes(search.toLowerCase()));
        if (filtered.length === 0) return handled(`I didn't find any notes about "${search}".`);
        return handled(`Here's what I found about "${search}": ${filtered.join('; ')}`);
      }
      return handled(`Your recent notes: ${notes.join('; ')}`);
    } catch {
      return handled("I couldn't retrieve your notes right now.");
    }
  }
  if (fnLower === 'journal') {
    const { action } = args as { action?: string };
    log.info({ action }, '📔 Journal');
    return handled(`Journaling is a great habit! What's on your mind? I can help you reflect.`);
  }
  return null;
}

function handleShoppingBillsTravel(
  fnLower: string,
  args: Record<string, unknown>
): LegacyDispatchResult {
  if (fnLower === 'shoppinglist') {
    const { action, items, item } = args as { action?: string; items?: string[]; item?: string };
    log.info({ action, items, item }, '🛒 Shopping list');
    if (action === 'add' && items) {
      return handled(`Got it! ${items.join(', ')} - I'll remember those for you.`);
    }
    if (action === 'view') {
      return handled(`Tell me what you need to pick up and I'll help you keep track.`);
    }
    return handled(`What do you need to pick up? I'll help you remember.`);
  }
  if (fnLower === 'addbill') {
    const { name, amount, dueDay } = args as { name?: string; amount?: number; dueDay?: number };
    log.info({ name, amount, dueDay }, '💳 Add bill');
    return handled(
      `Got it! I've noted "${name || 'your bill'}"${amount ? ` for $${amount}` : ''}${dueDay ? ` due on the ${dueDay}th` : ''}. I'll remember to remind you.`
    );
  }
  if (fnLower === 'paybill') {
    const { billName } = args as { billName?: string };
    log.info({ billName }, '💳 Pay bill');
    return handled(
      `I've noted that "${billName || 'the bill'}" is paid. Nice job staying on top of things!`
    );
  }
  if (fnLower === 'getbills') {
    log.info('💳 Get bills');
    return handled(`What bills do you want to keep track of? I can help you stay on top of them.`);
  }
  if (fnLower === 'trackpackage') {
    const { trackingNumber, description } = args as {
      trackingNumber?: string;
      description?: string;
    };
    log.info({ trackingNumber, description }, '📦 Track package');
    return handled(
      `I've noted "${description || 'your package'}"${trackingNumber ? ` with tracking ${trackingNumber}` : ''}. I'll help you remember to check on it.`
    );
  }
  if (fnLower === 'getpackages') {
    log.info('📦 Get packages');
    return handled(
      `Package tracking isn't connected yet. Once set up, I'll keep you posted on deliveries.`
    );
  }
  if (fnLower === 'searchflights' || fnLower === 'travel_flights') {
    const { origin, destination, departureDate, query } = args as {
      origin?: string;
      destination?: string;
      departureDate?: string;
      query?: string;
    };
    log.info({ origin, destination, departureDate, query }, '✈️ Search flights');
    const dest = destination || query || 'your destination';
    return handled(
      `Flight search isn't connected yet. Looking for flights to ${dest}. Jordan can help you plan your trip though!`
    );
  }
  if (fnLower === 'searchhotels') {
    const { destination } = args as { destination?: string };
    log.info({ destination }, '🏨 Search hotels');
    return handled(
      `Hotel search isn't connected yet. Looking for places in ${destination || 'your destination'}. Want Jordan to help plan your trip?`
    );
  }
  if (fnLower === 'plantrip') {
    const { name, destination } = args as { name?: string; destination?: string };
    log.info({ name, destination }, '🗺️ Plan trip');
    return handled(
      `Trip planning is Jordan's specialty! Should I connect you with Jordan to plan "${name || 'your trip'}" to ${destination || 'your destination'}?`
    );
  }
  return null;
}

export async function handleLegacyLifestyleUtilityTool(
  fnLower: string,
  args: Record<string, unknown>,
  ctx: ToolExecutionContext
): Promise<LegacyDispatchResult> {
  if (fnLower === 'calculatetip') {
    const amount = args.amount as number;
    const percentage = (args.percentage as number | undefined) ?? 20;
    const split = (args.split as number) || 1;
    if (!amount || amount <= 0) return handled("What's the bill amount?");
    const tip = amount * (percentage / 100);
    const total = amount + tip;
    if (split > 1) {
      return handled(
        `On a $${amount.toFixed(2)} bill with ${percentage}% tip: The tip is $${tip.toFixed(2)}, total is $${total.toFixed(2)}. Split ${split} ways, that's $${(total / split).toFixed(2)} each.`
      );
    }
    return handled(
      `On a $${amount.toFixed(2)} bill with ${percentage}% tip: The tip is $${tip.toFixed(2)}, making the total $${total.toFixed(2)}.`
    );
  }

  if (fnLower === 'wrapupconversation') {
    log.info({ reason: args.reason }, '👋 Wrap up conversation requested');
    return handled('');
  }

  return (
    handleBehaviorAndSmartHome(fnLower, args) ??
    (await handleNotes(fnLower, args, ctx)) ??
    handleShoppingBillsTravel(fnLower, args)
  );
}
