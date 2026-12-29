/**
 * A reply nobody asked for still ends on a caller turn that says so.
 *
 * Gemini refuses a request that ends on the model's own turn, so the SDK's
 * Google format (`@livekit/agents` llm/provider_format/google.js) appends a
 * user turn of "." to every request that does: each silence remark, late-night
 * presence line and handoff greeting. The model reads that "." as something
 * the caller said and answers it. Prod 2026-10-17, into a long silence:
 * "Sometimes a quiet dot is all the conversation we need." (and earlier
 * "Yeah, exactly." to nothing). Such a request now carries a caller turn that
 * says what actually happened, so the SDK adds no ".". Only the request sent
 * to the model changes; the saved history does not. CALLER_TURN_NOTE=off
 * restores the old request.
 *
 * @module agents/personas/caller-turn
 */

import { llm } from '@livekit/agents';

import { flagOn, type Env } from '../../config/env-flag.js';
import {
  consumeOpeningGentleNote,
  consumeSessionAcousticReflexCue,
  consumeSessionAssistantUpdates,
  consumeSessionAudioDirectPart,
  getSessionAcousticSceneCue,
  getSessionActiveSpeakerCue,
  getSessionRhythmCue,
} from '../multi-agent/frontier-voice-runtime.js';
import { consumeSessionProsodySubtext } from '../multi-agent/audio-prosody-subtext.js';
import { consumeSessionVisionImage } from '../multi-agent/live-vision-context.js';
import { attachNativeAudioInToChatCtx } from '../model-provider/native-audio-in.js';
import { consumePreRingBriefing } from '../multi-agent/pre-ring-prefetch.js';
import { NO_NEW_WORDS_NOTE } from '../multi-agent/turn-context-header.js';

/** llmNode notes the caller's words each reply answers (reply-caller-turn.ts). */
export { noteReplyCallerTurn } from '../shared/reply-caller-turn.js';

/** The caller turn for a reply they didn't prompt. Bracketed like the other stage notes. */
export { NO_NEW_WORDS_NOTE };

const hasContent = (m: llm.ChatMessage): boolean =>
  m.content.some((c) => (typeof c === 'string' ? c.trim() !== '' : true));

/** Who the request ends on, as the Google format lays it out: the caller, the model, or a tool's result. */
type LastTurn = 'none' | 'caller' | 'model' | 'tool_result';

/**
 * As in the Google format, the first system message is the system prompt, a later one counts as
 * a caller turn, and a message with no content adds no turn.
 */
function lastTurn(items: readonly llm.ChatItem[]): LastTurn {
  let systemSeen = false;
  let last: LastTurn = 'none';
  for (const item of items) {
    if (item.type === 'function_call') last = 'model';
    else if (item.type === 'function_call_output') last = 'tool_result';
    else if (item.type === 'message') {
      const isSystem = item.role === 'system' || item.role === 'developer';
      const first = isSystem && !systemSeen;
      if (isSystem) systemSeen = true;
      if ((first && item.role === 'system') || !hasContent(item)) continue;
      last = item.role === 'assistant' ? 'model' : 'caller';
    }
  }
  return last;
}

/** True when the request ends on the model's turn: an assistant line or a tool call after the last caller turn. */
export function endsOnModelTurn(items: readonly llm.ChatItem[]): boolean {
  return lastTurn(items) === 'model';
}

/**
 * True when the caller's own words are the last thing in the request: no model turn, tool result,
 * or later system/developer note follows them. Such a note counts as a caller turn in the Google
 * format, but it is not their words, and guidance riding on their words would be read before it.
 */
function endsOnCallerTurn(items: readonly llm.ChatItem[]): boolean {
  if (lastTurn(items) !== 'caller') return false;
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    if (item?.type === 'message' && hasContent(item)) return item.role === 'user';
  }
  return false;
}

/** The request with a caller turn appended when it would end on the model's turn. */
export function withCallerTurn(chatCtx: llm.ChatContext, env: Env = process.env): llm.ChatContext {
  if (!flagOn('CALLER_TURN_NOTE', env) || !endsOnModelTurn(chatCtx.items)) return chatCtx;
  const ctx = chatCtx.copy();
  ctx.addMessage({ role: 'user', content: NO_NEW_WORDS_NOTE });
  return ctx;
}

/**
 * When only system/developer notes (a recall note) follow the caller's last words, the request
 * with those notes moved, in order, to just before the words. Otherwise undefined.
 */
function withNotesBeforeCallerWords(chatCtx: llm.ChatContext): llm.ChatContext | undefined {
  const { items } = chatCtx;
  let words = -1;
  for (let i = items.length - 1; i >= 0 && words < 0; i--) {
    const item = items[i];
    if (item?.type === 'message' && item.role === 'user' && hasContent(item)) words = i;
  }
  if (words < 0) return undefined;
  const isNote = (item: llm.ChatItem): boolean =>
    item.type === 'message' && (item.role === 'system' || item.role === 'developer');
  const trailing = items.slice(words + 1);
  if (trailing.length === 0 || !trailing.every(isNote)) return undefined;
  const ctx = chatCtx.copy();
  const copied = ctx.items; // reorder the copy's items, never the saved history's
  ctx.items = [
    ...copied.slice(0, words),
    ...copied.slice(words + 1),
    copied[words] as llm.ChatItem,
  ];
  return ctx;
}

/**
 * The request with the caller's words last, so crisis guidance riding on the last caller turn
 * (crisis-gate.ts) is the last thing the model reads. Notes that trail the words move ahead of
 * them; they are still sent. After a tool round (a tool call or its output) or a model turn, a
 * caller turn saying they haven't spoken since is appended, which is true there. It is never added
 * right after their words.
 * Not behind CALLER_TURN_NOTE: crisis guidance is always the last thing the model reads.
 */
export function withTrailingCallerTurn(chatCtx: llm.ChatContext): llm.ChatContext {
  if (endsOnCallerTurn(chatCtx.items)) return chatCtx;
  const reordered = withNotesBeforeCallerWords(chatCtx);
  if (reordered) return reordered;
  const ctx = chatCtx.copy();
  ctx.addMessage({ role: 'user', content: NO_NEW_WORDS_NOTE });
  return ctx;
}

function collectFrontierDeveloperNotes(
  sessionId: string,
  env: Env
): {
  readonly devNotes: string[];
  readonly audioPart: ReturnType<typeof consumeSessionAudioDirectPart>;
} {
  const devNotes: string[] = [];
  const push = (label: string, val: string | null): void => {
    if (val) devNotes.push(`[${label}: ${val}]`);
  };
  push('Situational briefing', consumePreRingBriefing(sessionId));
  push('Opening voice register', consumeOpeningGentleNote(sessionId, env));

  const prosodySubtext = consumeSessionProsodySubtext(sessionId);
  const audioPart = consumeSessionAudioDirectPart(sessionId);
  if (prosodySubtext) {
    devNotes.push(`[${prosodySubtext}]`);
  } else if (audioPart) {
    devNotes.push(
      `[Audio-direct turn cue (${audioPart.reason}, ${Math.round(audioPart.durationMs)}ms clip): attend closely to vocal tone and subtext rather than taking brief literal phrasing at face value.]`
    );
  }
  push('Acoustic reflex', consumeSessionAcousticReflexCue(sessionId));
  push('Conversational rhythm', getSessionRhythmCue(sessionId));
  push('Acoustic scene', getSessionAcousticSceneCue(sessionId));
  push('Room speaker voiceprint', getSessionActiveSpeakerCue(sessionId));
  for (const update of consumeSessionAssistantUpdates(sessionId)) {
    devNotes.push(
      `[Live assistant update — share naturally if not already spoken or if the caller asks: ${update}]`
    );
  }
  return { devNotes, audioPart };
}

/**
 * Put the shared picture on the caller's own turn, after their words. As a turn of its own it was
 * the last "caller turn" of the request, so every guard that reads what the caller just said
 * (action-claim-guard.ts and the call checks beside it) read the picture's note instead.
 */
function addPicture(
  ctx: llm.ChatContext,
  { note, image }: NonNullable<ReturnType<typeof consumeSessionVisionImage>>
): void {
  const { items } = ctx;
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    if (item?.type !== 'message' || item.role !== 'user' || !hasContent(item)) continue;
    const { id, createdAt, content } = item;
    // A new message in the copy: the saved one is shared, and must stay just their words.
    const seen = llm.ChatMessage.create({
      role: 'user',
      content: [...content, `\n${note}`, image],
      id,
      createdAt,
    });
    ctx.items = [...items.slice(0, i), seen, ...items.slice(i + 1)];
    return;
  }
  ctx.addMessage({ role: 'user', content: [note, image] });
}

/**
 * Append frontier voice context when active:
 * - `LONGITUDINAL_ACOUSTIC_MEMORY=on`: one-shot non-clinical Turn-1 register note.
 * - `AUDIO_DIRECT_TURN=on` / `AUDIO_DIRECT_PROSODY_VECTOR=on`: acoustic subtext cue.
 * - `NATIVE_AUDIO_IN_UNDERSTANDING=on`: attaches raw 16 kHz WAV `inlineData` for Gemini audio-in
 *   while keeping 100% of spoken output on Cartesia Sonic-3 + SSML.
 * Zero-cost no-op when all frontier flags are off.
 */
export function withFrontierTurnNote(
  chatCtx: llm.ChatContext,
  sessionId: string | undefined,
  env: Env = process.env
): llm.ChatContext {
  if (!sessionId) return chatCtx;
  const { devNotes, audioPart } = collectFrontierDeveloperNotes(sessionId, env);
  const lastUserMsg = [...chatCtx.items]
    .reverse()
    .find((i) => i.type === 'message' && i.role === 'user');
  const lastUserText =
    lastUserMsg && lastUserMsg.type === 'message' ? (lastUserMsg.textContent ?? '') : '';
  const vision = consumeSessionVisionImage(sessionId, lastUserText);
  if (devNotes.length === 0 && !vision && !audioPart) return chatCtx;

  const ctx = chatCtx.copy();
  if (vision) addPicture(ctx, vision);
  if (audioPart && attachNativeAudioInToChatCtx(ctx, audioPart, env)) {
    devNotes.push(
      `[Native audio-in attached (${audioPart.reason}, ${Math.round(audioPart.durationMs)}ms): listen directly to the caller's voice clip for tone, sarcasm, sighs, laughter, or emotion, then reply naturally in your own voice.]`
    );
  }
  for (const content of devNotes) {
    ctx.addMessage({ role: 'developer', content });
  }
  return ctx;
}
