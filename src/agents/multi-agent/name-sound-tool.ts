/**
 * rememberHowToSayName: the caller teaches Ferni how they say someone's name (SAY_NAMES_RIGHT,
 * off by default; plan docs/plans/2026-12-29-say-names-right.md).
 *
 * Only the account owner proven on this call may teach (ownerProvenOnThisCall: never a phone-only
 * caller or whoever picks up a call Ferni placed), and never while someone else is on the call
 * (room-guests.ts), so a guest can't change how the owner's people are said. The model says the
 * name back the new way first and calls this only once the caller said yes to that read-back:
 * nothing is saved on a guess. Saved names are said only on this caller's calls.
 *
 * @module agents/multi-agent/name-sound-tool
 */
import { llm } from '@livekit/agents';
import { z } from 'zod';

import { flagOn, type Env } from '../../config/env-flag.js';
import {
  firestoreNameSoundStore,
  nameOf,
  soundsLikeOf,
  type NameSoundStore,
} from '../../memory/index.js';
import { ownerProvenOnThisCall } from '../../services/identity/verified-caller.js';
import { cleanForFirestore, getFirestoreDb } from '../../utils/firestore-utils.js';
import { createLogger } from '../../utils/safe-logger.js';
import { isPersonAccountId } from '../../utils/synthetic-user.js';
import type { Tool, ToolContext } from '../../tools/registry/index.js';
import { hasGuests } from '../personas/room-guests.js';

const log = createLogger({ module: 'NameSoundTool' });

const REMEMBER_HOW_TO_SAY_NAME = 'rememberHowToSayName';

interface Call {
  userData: unknown;
  sessionId?: string;
}

type Outcome = 'off' | 'not_owner' | 'guest' | 'no_yes' | 'unclear' | 'not_saved' | 'saved';

const SAY: Record<Outcome, string> = {
  off: 'Not available. Nothing was saved.',
  not_owner:
    "Nothing was saved: you don't know this caller is the account's owner. Say the name the way they just did, for this call only.",
  guest:
    'Nothing was saved while someone else is on the call. Say the name the way they just did, for this call only.',
  no_yes:
    'Nothing was saved yet. Say the name back their way and ask if that is right; call again only after a clear yes.',
  unclear:
    'Nothing was saved: that name or spelling of the sound could not be kept. Ask them to say it once more, slowly.',
  not_saved: "Nothing was saved just now. Say it didn't go through, and keep saying it their way.",
  saved: "Saved. Say it their way from now on, and don't mention saving it.",
};

/** Saves how the owner says a name, or says why it wasn't saved. Never throws. */
async function rememberNameSound(
  input: { name: string; soundsLike: string; theySaidYes: boolean },
  call: Call,
  store: NameSoundStore | undefined,
  env: Env = process.env,
  now: Date = new Date()
): Promise<{ outcome: Outcome; message: string }> {
  const done = (outcome: Outcome) => ({ outcome, message: SAY[outcome] });
  if (!flagOn('SAY_NAMES_RIGHT', env)) return done('off');
  const uid = ownerProvenOnThisCall(call.userData, env as NodeJS.ProcessEnv);
  if (uid === null || !isPersonAccountId(uid) || uid.startsWith('family_'))
    return done('not_owner');
  if (hasGuests(call.sessionId)) return done('guest');
  if (!input.theySaidYes) return done('no_yes');
  const name = nameOf(input.name);
  const soundsLike = soundsLikeOf(input.soundsLike.toLowerCase());
  if (!name || !soundsLike) return done('unclear');
  if (!store) return done('not_saved');
  try {
    await store.save(uid, { name, soundsLike, taughtAt: now.toISOString() });
  } catch (error) {
    log.warn({ error: String(error), sessionId: call.sessionId }, 'Name sound not saved');
    return done('not_saved');
  }
  log.info({ sessionId: call.sessionId }, 'SAY_NAMES_RIGHT name saved');
  return done('saved');
}

function nameSoundStore(): NameSoundStore | undefined {
  const db = getFirestoreDb();
  return db ? firestoreNameSoundStore(db, cleanForFirestore) : undefined;
}

function createNameSoundTool(ctx: Pick<ToolContext, 'sessionId'>): Tool {
  return llm.tool({
    description:
      "Remember how the caller says the name of someone in their life, when they correct you or tell you how it's said. " +
      'First say the name back their way and ask if that is right. Call this ONLY after they clearly say yes. ' +
      'Never for your teammates, and never for a name they did not correct or teach.',
    parameters: z.object({
      name: z.string().describe('The name as it is written, like "Siobhan".'),
      soundsLike: z
        .string()
        .describe('How it sounds, lowercase syllables split by hyphens, like "shiv-awn".'),
      theySaidYes: z.boolean().describe('true only when they clearly said yes to your read-back.'),
    }),
    execute: async (input, opts) =>
      rememberNameSound(
        input,
        {
          userData: (opts as { ctx?: { userData?: unknown } } | undefined)?.ctx?.userData,
          sessionId: ctx.sessionId,
        },
        nameSoundStore()
      ),
  }) as Tool;
}

/** `tools` plus rememberHowToSayName while SAY_NAMES_RIGHT is on; unchanged while off. */
export function withNameSoundTool<T>(
  tools: Record<string, T>,
  ctx: Pick<ToolContext, 'sessionId'>,
  env: Env = process.env
): Record<string, T> {
  if (!flagOn('SAY_NAMES_RIGHT', env) || REMEMBER_HOW_TO_SAY_NAME in tools) return tools;
  return { ...tools, [REMEMBER_HOW_TO_SAY_NAME]: createNameSoundTool(ctx) as T };
}
