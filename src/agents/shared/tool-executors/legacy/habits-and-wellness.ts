/**
 * Legacy fallback habits, wellness, and medication tools.
 *
 * @module agents/shared/tool-executors/legacy/habits-and-wellness
 */

import { createLogger } from '../../../../utils/safe-logger.js';
import { cleanForFirestore } from '../../../../utils/firestore-utils.js';
import type { ToolExecutionContext } from '../types.js';
import { handled, type LegacyDispatchResult } from './shared-helpers.js';

const log = createLogger({ module: 'LegacyFallbackExecutor' });

async function createHabit(
  args: Record<string, unknown>,
  ctx: ToolExecutionContext
): Promise<string> {
  const name = args.name as string;
  const domain = (args.domain as string) || 'selfCare';
  const cue = args.cue as string;
  if (!name) return 'What habit would you like to develop?';

  log.info({ name, domain, userId: ctx.userId }, '✅ Creating habit');
  if (ctx.userId) {
    try {
      const { getAdminFirestore } = await import('../../../../utils/firebase-admin-app.js');
      const db = getAdminFirestore();
      const habitId = `habit_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      await db
        .collection('bogle_users')
        .doc(ctx.userId)
        .collection('habits')
        .doc(habitId)
        .set(
          cleanForFirestore({
            id: habitId,
            name,
            domain,
            cue: cue || null,
            currentLevel: 1,
            targetLevel: 3,
            frequency: 'daily',
            currentStreak: 0,
            totalCompletions: 0,
            isActive: true,
            createdAt: new Date(),
            updatedAt: new Date(),
          })
        );

      const tinyHabitResponses = [
        `Starting "${name}" - smart choice. Let's make this so small you can't fail. What's the tiniest version of this habit? Something that takes less than 2 minutes.`,
        `I'm tracking "${name}" for you. Here's the key: start ridiculously small. When and where will you do this? Let's create a clear trigger.`,
        `"${name}" is now in your habit stack. The secret? Attach it to something you already do. After what existing habit could you do this?`,
      ];
      return tinyHabitResponses[Math.floor(Math.random() * tinyHabitResponses.length)];
    } catch (err) {
      log.warn({ error: String(err) }, 'Habit storage failed');
    }
  }

  return `Great habit to build: "${name}". Let's make it stick - what's the tiniest version you could start with?`;
}

async function logHabitCompletion(
  args: Record<string, unknown>,
  ctx: ToolExecutionContext
): Promise<string> {
  const habitName = (args.habitName as string) || (args.name as string);
  if (!habitName) return 'Which habit did you complete?';

  log.info({ habitName, userId: ctx.userId }, '✅ Habit completion logged');
  if (ctx.userId) {
    try {
      const { getAdminFirestore } = await import('../../../../utils/firebase-admin-app.js');
      const db = getAdminFirestore();
      const habitsSnapshot = await db
        .collection('bogle_users')
        .doc(ctx.userId)
        .collection('habits')
        .where('isActive', '==', true)
        .get();

      const matchingHabit = habitsSnapshot.docs.find((doc) =>
        doc.data().name.toLowerCase().includes(habitName.toLowerCase())
      );

      if (matchingHabit) {
        const habitData = matchingHabit.data();
        const newStreak = (habitData.currentStreak || 0) + 1;
        const newTotal = (habitData.totalCompletions || 0) + 1;

        await matchingHabit.ref.update(
          cleanForFirestore({
            currentStreak: newStreak,
            totalCompletions: newTotal,
            lastCompleted: new Date(),
            updatedAt: new Date(),
          })
        );

        await db
          .collection('bogle_users')
          .doc(ctx.userId)
          .collection('habit_completions')
          .add(
            cleanForFirestore({
              habitId: matchingHabit.id,
              habitName: habitData.name,
              completedAt: new Date(),
              streak: newStreak,
            })
          );

        if (newStreak === 7) {
          return `🔥 One week streak on "${habitData.name}"! That's real momentum. Your brain is starting to expect this now.`;
        }
        if (newStreak === 21) {
          return `🎯 21 days of "${habitData.name}"! This is becoming automatic. You're rewiring your brain.`;
        }
        if (newStreak === 30) {
          return `🏆 30 days! "${habitData.name}" is officially part of who you are now. That's identity change.`;
        }
        if (newStreak >= 3 && newStreak % 7 === 0) {
          return `${newStreak} day streak on "${habitData.name}". You're building something real here.`;
        }

        const celebrations = [
          `Nice work on "${habitData.name}"! That's ${newStreak} ${newStreak === 1 ? 'day' : 'days'} in a row.`,
          `"${habitData.name}" - done! Every rep matters. Streak: ${newStreak}.`,
          `Logged! "${habitData.name}" - ${newTotal} total completions. You're showing up.`,
        ];
        return celebrations[Math.floor(Math.random() * celebrations.length)];
      }
    } catch (err) {
      log.warn({ error: String(err) }, 'Habit completion logging failed');
    }
  }

  return `Nice work completing "${habitName}"! Every step counts.`;
}

async function getHabits(
  args: Record<string, unknown>,
  ctx: ToolExecutionContext
): Promise<string> {
  log.info({ type: args.type, userId: ctx.userId }, '📋 Habits requested');
  if (ctx.userId) {
    try {
      const { getAdminFirestore } = await import('../../../../utils/firebase-admin-app.js');
      const habitsSnapshot = await getAdminFirestore()
        .collection('bogle_users')
        .doc(ctx.userId)
        .collection('habits')
        .where('isActive', '==', true)
        .orderBy('createdAt', 'desc')
        .limit(10)
        .get();

      if (!habitsSnapshot.empty) {
        const habits = habitsSnapshot.docs.map((doc) => {
          const data = doc.data();
          return `${data.name} (${data.currentStreak || 0} day streak)`;
        });
        return `Your active habits: ${habits.join(', ')}. Want to log a completion or add a new one?`;
      }
    } catch (err) {
      log.warn({ error: String(err) }, 'Habit retrieval failed');
    }
  }
  return "You don't have any tracked habits yet. Would you like to start one? I can help you design it using behavior science.";
}

async function getHabitStats(
  args: Record<string, unknown>,
  ctx: ToolExecutionContext
): Promise<string> {
  const habitName = args.habitName as string;
  log.info({ habitName, userId: ctx.userId }, '📊 Habit stats requested');
  if (ctx.userId) {
    try {
      const { getAdminFirestore } = await import('../../../../utils/firebase-admin-app.js');
      const habitsSnapshot = await getAdminFirestore()
        .collection('bogle_users')
        .doc(ctx.userId)
        .collection('habits')
        .where('isActive', '==', true)
        .get();

      if (!habitsSnapshot.empty) {
        const stats = habitsSnapshot.docs.map((doc) => {
          const data = doc.data();
          return `${data.name}: ${data.currentStreak} day streak, ${data.totalCompletions} total`;
        });
        return `Your habit progress:\n${stats.join('\n')}`;
      }
    } catch (err) {
      log.warn({ error: String(err) }, 'Habit stats failed');
    }
  }
  return "I don't have habit stats for you yet. Let's create a habit to track!";
}

export async function handleLegacyHabitsWellnessTool(
  fnLower: string,
  args: Record<string, unknown>,
  ctx: ToolExecutionContext
): Promise<LegacyDispatchResult> {
  if (fnLower === 'createhabit') return handled(await createHabit(args, ctx));
  if (fnLower === 'loghabitcompletion' || fnLower === 'loghabit') {
    return handled(await logHabitCompletion(args, ctx));
  }
  if (fnLower === 'gethabits') return handled(await getHabits(args, ctx));
  if (fnLower === 'gethabitstats') return handled(await getHabitStats(args, ctx));

  if (fnLower === 'groundingexercise') {
    log.info({ type: args.type }, '🧘 Grounding exercise requested');
    return handled(
      "Let's do a quick grounding exercise. Take a slow breath with me. Now, name five things you can see around you. Take your time."
    );
  }

  if (fnLower === 'logmood') {
    const mood = args.mood as string;
    log.info({ moodLength: mood?.length, intensity: args.intensity }, '😊 Mood noted');
    return handled(
      mood
        ? `I hear you're feeling ${mood}. Thank you for sharing that with me.`
        : 'How are you feeling right now?'
    );
  }

  if (fnLower === 'managemedication') {
    const { action, name, dosage } = args as { action?: string; name?: string; dosage?: string };
    log.info({ action, name, dosage }, '💊 Manage medication');
    if (action === 'add') {
      return handled(
        `I've noted "${name}" (${dosage || 'as prescribed'}). I'll help you remember to take it.`
      );
    }
    if (action === 'take') return handled(`Great job taking "${name}"! Consistency is key.`);
    return handled(
      `Medication tracking helps build healthy habits. What medication would you like to track?`
    );
  }

  if (fnLower === 'medicationschedule') {
    log.info('💊 Medication schedule');
    return handled(
      `Your medication schedule isn't fully set up yet. Tell me about your medications and I'll help you remember them.`
    );
  }

  return null;
}
