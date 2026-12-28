/**
 * Group Conversation Domain Tools
 *
 * Tools for multi-participant voice conversations:
 * - Team Roundtables (multiple AI personas)
 * - Conference Calls (user + agent + external person via SIP)
 *
 * DOMAIN: group-conversation
 *
 * Example voice commands:
 * - "Start a roundtable with Peter and Maya about my career"
 * - "Call my friend Sarah and let's all chat together"
 * - "End this group conversation"
 */

import { z } from 'zod';
import { getJobContext, llm } from '@livekit/agents';
import { flagOn } from '../../../config/env-flag.js';
import { liveRoomFor, withLiveSessionId } from '../../registry/live-session.js';
import {
  dialGroupCallGuest,
  enrollRoomVoiceprintForSession,
  sendDtmfForSession,
} from '../../registry/voiceprint-port.js';
import { createChiefOfStaffToolDefinitions } from './chief-of-staff-tools.js';
import { createDomainExport } from '../../registry/loader.js';
import type { ToolDefinition, ToolContext, Tool } from '../../registry/types.js';
import { getLogger } from '../../../utils/safe-logger.js';

const log = getLogger();

// ============================================================================
// START TEAM ROUNDTABLE
// ============================================================================

const startRoundtableDef: ToolDefinition = {
  id: 'startRoundtable',
  name: 'Start Team Roundtable',
  description: 'Start a conversation with multiple AI personas for a focused discussion',
  domain: 'group-conversation',
  tags: ['roundtable', 'team', 'multi-agent', 'collaboration'],

  create: (ctx: ToolContext): Tool => {
    return llm.tool({
      description: `Start a team roundtable discussion with multiple Ferni team members. 
Use this when the user wants to:
- Discuss something with multiple perspectives
- Get advice from different team members together
- Have a group brainstorming session
- Talk through a decision with multiple viewpoints

Available personas: Peter (research/finance), Maya (habits/productivity), 
Alex (communication/organization), Jordan (milestones/planning), Nayan (wisdom/philosophy)`,

      parameters: z.object({
        personas: z
          .array(z.string())
          .min(1)
          .max(5)
          .describe(
            'Array of persona IDs to invite. Options: peter-john, maya-habits, alex-chen, jordan-taylor, nayan-sharma'
          ),
        topic: z.string().optional().describe('The topic or question to discuss'),
        collaborationMode: z
          .enum(['discussion', 'debate', 'brainstorm', 'interview'])
          .optional()
          .default('discussion')
          .describe('How the personas should interact'),
      }),

      execute: async (params) => {
        try {
          log.info({ agentId: ctx.agentId, personas: params.personas }, 'Starting team roundtable');

          // Normalize legacy aliases and validate against real persona bundle IDs.
          const aliasMap: Record<string, string> = {
            'maya-habits': 'maya-santos',
            'nayan-sharma': 'nayan-patel',
          };
          const normalizedPersonas = params.personas.map((p) => aliasMap[p] ?? p);
          const validPersonas = [
            'peter-john',
            'maya-santos',
            'alex-chen',
            'jordan-taylor',
            'nayan-patel',
          ];
          const invalidPersonas = normalizedPersonas.filter((p) => !validPersonas.includes(p));

          if (invalidPersonas.length > 0) {
            return `I don't recognize these team members: ${invalidPersonas.join(', ')}. Available team members are: Peter, Maya, Alex, Jordan, and Nayan.`;
          }

          // Send message to voice agent to start roundtable
          // This will be handled by the GroupVoiceIntegration in voice-agent-entry.ts
          const result = {
            action: 'START_ROUNDTABLE',
            personas: normalizedPersonas,
            topic: params.topic,
            collaborationMode: params.collaborationMode || 'discussion',
          };

          // Format response for voice
          const personaNames = normalizedPersonas
            .map((p) => {
              const nameMap: Record<string, string> = {
                'peter-john': 'Peter',
                'maya-santos': 'Maya',
                'alex-chen': 'Alex',
                'jordan-taylor': 'Jordan',
                'nayan-patel': 'Nayan',
              };
              return nameMap[p] || p;
            })
            .join(' and ');

          const topicIntro = params.topic ? ` to discuss ${params.topic}` : '';
          const modeIntro =
            params.collaborationMode === 'debate'
              ? "We'll share different perspectives"
              : params.collaborationMode === 'brainstorm'
                ? "We'll brainstorm ideas together"
                : params.collaborationMode === 'interview'
                  ? "We'll take turns asking questions"
                  : "We'll discuss together";

          return JSON.stringify({
            ...result,
            voiceResponse: `Perfect! Let me bring ${personaNames} into our conversation${topicIntro}. ${modeIntro}. Just a moment...`,
          });
        } catch (error) {
          log.error({ error: String(error) }, 'Failed to start roundtable');
          return "I had trouble starting the team roundtable. Let's try again - which team members would you like to invite?";
        }
      },
    });
  },
};

// ============================================================================
// INVITE EXTERNAL PARTICIPANT (SIP CALL)
// ============================================================================

const inviteParticipantDef: ToolDefinition = {
  id: 'inviteParticipant',
  name: 'Invite External Participant',
  description: 'Call someone on their phone and add them to our conversation',
  domain: 'group-conversation',
  tags: ['conference', 'call', 'sip', 'phone', 'external'],

  create: (ctx: ToolContext): Tool =>
    withLiveSessionId(ctx, (liveCtx) =>
      llm.tool({
        description: `Call someone on their phone and add them to the current conversation.
Use this when the user wants to:
- Include a friend or family member in the discussion
- Have a three-way conversation with someone
- Get someone's input on a topic in real-time

The person will receive a phone call and be connected to our conversation.`,

        parameters: z.object({
          phoneNumber: z
            .string()
            .describe("The person's phone number (e.g., +15551234567 or 555-123-4567)"),
          name: z.string().describe('The name of the person being called'),
          relationship: z
            .string()
            .optional()
            .describe('How the user knows this person (friend, family, colleague)'),
          introduction: z
            .string()
            .optional()
            .describe('Brief context about why they are being called'),
        }),

        execute: async (params) => {
          try {
            log.info(
              {
                agentId: liveCtx.agentId,
                sessionId: liveCtx.sessionId,
                name: params.name,
                relationship: params.relationship,
              },
              'Inviting external participant'
            );

            // Validate phone number format and normalize to E.164
            const cleanPhone = params.phoneNumber.replace(/[\s\-\(\)\.]/g, '');
            if (!/^\+?\d{10,15}$/.test(cleanPhone)) {
              return "That phone number doesn't look right. Could you give me the number again? For example: 555-123-4567 or +1 555 123 4567";
            }

            if (!flagOn('GROUP_CALL')) {
              log.warn(
                { agentId: liveCtx.agentId },
                'inviteParticipant: GROUP_CALL off, nothing placed'
              );
              return `Nothing was dialed: I can't add ${params.name} to this call by phone yet.`;
            }

            let roomName = liveRoomFor(liveCtx.sessionId)?.name;
            if (!roomName) {
              try {
                roomName = getJobContext().room?.name;
              } catch {
                roomName = undefined;
              }
            }
            const livekitUrl = process.env.LIVEKIT_URL ?? '';
            const livekitApiKey = process.env.LIVEKIT_API_KEY ?? '';
            const livekitApiSecret = process.env.LIVEKIT_API_SECRET ?? '';
            const trunkId =
              process.env.SIP_TRUNK_ID ?? process.env.LIVEKIT_SIP_OUTBOUND_TRUNK_ID ?? '';
            if (!roomName || !livekitUrl || !livekitApiKey || !livekitApiSecret || !trunkId) {
              log.warn(
                { hasRoom: Boolean(roomName), hasTrunk: Boolean(trunkId) },
                'inviteParticipant: missing LiveKit room or SIP trunk config'
              );
              return `Nothing was dialed: phone bridging isn't configured for this call yet.`;
            }

            const e164 = cleanPhone.startsWith('+')
              ? cleanPhone
              : cleanPhone.length === 10
                ? `+1${cleanPhone}`
                : `+${cleanPhone}`;
            const slug =
              params.name
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, '_')
                .replace(/^_|_$/g, '')
                .slice(0, 20) || 'guest';
            const participantIdentity = `guest_${slug}_${Date.now().toString(36)}`;

            const dialed = await dialGroupCallGuest({
              livekitUrl,
              livekitApiKey,
              livekitApiSecret,
              trunkId,
              phone: e164,
              roomName,
              userId: liveCtx.userId || 'owner',
              options: {
                participantIdentity,
                participantName: params.name,
                playDialtone: true,
                ringingTimeout: 30,
              },
            });

            log.info(
              {
                sessionId: liveCtx.sessionId,
                roomName,
                participantIdentity,
                participantId: dialed.participantId,
              },
              'GROUP_CALL: dialed external SIP guest into active room'
            );
            return `Ringing ${params.name} now — as soon as they pick up, they'll join right into our call.`;
          } catch (error) {
            log.error({ error: String(error) }, 'Failed to invite participant');
            return "I couldn't place that call. Would you like me to try again?";
          }
        },
      })
    ),
};

// ============================================================================
// END GROUP CONVERSATION
// ============================================================================

const endGroupConversationDef: ToolDefinition = {
  id: 'endGroupConversation',
  name: 'End Group Conversation',
  description: 'End the current group conversation and return to one-on-one mode',
  domain: 'group-conversation',
  tags: ['end', 'close', 'finish', 'roundtable', 'conference'],

  create: (ctx: ToolContext): Tool => {
    return llm.tool({
      description: `End the current group conversation, whether it's a team roundtable or a conference call with an external person.
Use this when the user wants to:
- End the group discussion
- Return to just talking with Ferni
- Say goodbye to other participants
- Wrap up the roundtable`,

      parameters: z.object({
        reason: z.string().optional().describe('Why the conversation is ending'),
        summarize: z
          .boolean()
          .optional()
          .default(true)
          .describe('Whether to provide a summary of the discussion'),
      }),

      execute: async (params) => {
        try {
          log.info({ agentId: ctx.agentId }, 'Ending group conversation');

          const result = {
            action: 'END_GROUP_CONVERSATION',
            summarize: params.summarize ?? true,
            reason: params.reason,
          };

          return JSON.stringify({
            ...result,
            voiceResponse: params.summarize
              ? "Alright, let me wrap up this conversation. I'll give everyone a quick goodbye and then it'll be just us again."
              : "No problem, ending the group conversation now. It's just you and me again.",
          });
        } catch (error) {
          log.error({ error: String(error) }, 'Failed to end group conversation');
          return 'I had trouble ending the group conversation. Let me try again...';
        }
      },
    });
  },
};

// ============================================================================
// REMEMBER VOICEPRINT (SINGLE-MIC MULTI-SPEAKER ENROLLMENT)
// ============================================================================

const rememberVoiceprintDef: ToolDefinition = {
  id: 'rememberVoiceprint',
  name: 'Remember Voiceprint',
  description:
    'Learn the voiceprint of someone currently speaking in the room so Ferni recognizes them on a shared mic',
  domain: 'group-conversation',
  tags: ['voiceprint', 'speaker', 'household', 'guest', 'room', 'diarization'],

  create: (ctx: ToolContext): Tool =>
    withLiveSessionId(ctx, (liveCtx) =>
      llm.tool({
        description: `Enroll the voiceprint of a person who just spoke in the room so Ferni recognizes their voice for the rest of the call. It is never kept after the call.
Use this when the user introduces someone in the room (e.g., "Hey Ferni, this is my mom", "Remember Sarah's voice", "That's my partner Alex talking").`,

        parameters: z.object({
          name: z.string().min(1).describe('Name of the person whose voice should be remembered'),
          relationship: z
            .string()
            .optional()
            .describe('Optional relationship to the user (e.g., mom, partner, friend)'),
        }),

        execute: async (params) => {
          if (!flagOn('VOICEPRINT_ROOM_ATTRIBUTION')) {
            return `Got it — nice to meet ${params.name}! Live voiceprint recognition isn't enabled on this line yet, so just let me know who's speaking if you trade off.`;
          }
          const result = await enrollRoomVoiceprintForSession(liveCtx.sessionId, {
            name: params.name,
            relationship: params.relationship,
            isOwner: false,
          });
          if (result.enrolled) {
            return `Nice to meet you, ${params.name}! I've got your voiceprint for this call, and I won't keep it after we hang up.`;
          }
          if (result.reason === 'not_enough_audio') {
            return `Have ${params.name} say a quick sentence so I can catch their voice, and I'll remember it right away.`;
          }
          return `Nice to meet ${params.name}! I couldn't capture a clean voice sample just yet, so have them say a few words and ask me again.`;
        },
      })
    ),
};

// ============================================================================
// PRESS PHONE KEY (IVR / DTMF KEYPAD NAVIGATION)
// ============================================================================

const pressPhoneKeyDef: ToolDefinition = {
  id: 'pressPhoneKey',
  name: 'Press Phone Key (DTMF)',
  description:
    'Send phone keypad digits (0-9, *, #) to navigate an automated IVR menu or extension',
  domain: 'group-conversation',
  tags: ['dtmf', 'ivr', 'keypad', 'phone', 'extension', 'menu'],

  create: (ctx: ToolContext): Tool =>
    withLiveSessionId(ctx, (liveCtx) =>
      llm.tool({
        description: `Send keypad tones (DTMF digits 0-9, *, #, or w for a brief pause) on the current phone call.
Use this when an automated phone menu says "Press 1 for appointments", asks for an extension, or requests a numeric confirmation code.`,

        parameters: z.object({
          digits: z
            .string()
            .min(1)
            .max(24)
            .describe('Keypad digits to press (e.g., "2", "104#", "0")'),
          reason: z.string().optional().describe('Why these keys are being pressed'),
        }),

        execute: async (params) => {
          if (!flagOn('IVR_HOLD_ASSISTANT')) {
            return 'Keypad tones are not enabled on this line yet.';
          }
          const res = await sendDtmfForSession(liveCtx.sessionId, params.digits);
          if (res.sent) {
            return `Pressed ${res.digitsSent} on the keypad.`;
          }
          return `Couldn't send keypad digits (${res.reason ?? 'unavailable'}).`;
        },
      })
    ),
};

// ============================================================================
// DOMAIN EXPORT
// ============================================================================

export const { getToolDefinitions, domain, definitions } = createDomainExport(
  'group-conversation',
  [
    startRoundtableDef,
    inviteParticipantDef,
    endGroupConversationDef,
    rememberVoiceprintDef,
    pressPhoneKeyDef,
    ...createChiefOfStaffToolDefinitions(llm.tool),
  ]
);

export default getToolDefinitions;
