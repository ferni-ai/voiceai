/**
 * Chief-of-Staff Live Voice Tools (`PARALLEL_CALL_SWARM`, `WARM_TRANSFER_WHISPER`).
 *
 * Accepts the tool builder from `group-conversation/index.ts` so this module stays
 * vendor-SDK-free (0 L3 vendor violations) while exposing live parallel call swarms,
 * warm transfers, and owner-only private coaching whispers.
 *
 * @module tools/domains/group-conversation/chief-of-staff-tools
 */

import { z } from 'zod';
import { flagOn } from '../../../config/env-flag.js';
import {
  invokeCallSwarm,
  invokeOwnerWhisper,
  invokeWarmTransfer,
} from '../../registry/chief-of-staff-port.js';
import { withLiveSessionId } from '../../registry/live-session.js';
import type { Tool, ToolContext, ToolDefinition } from '../../registry/types.js';

export type ToolBuilder = <T extends z.ZodTypeAny>(spec: {
  description: string;
  parameters: T;
  execute: (params: z.infer<T>) => Promise<string>;
}) => object;

function makeRunCallSwarmDef(buildTool: ToolBuilder): ToolDefinition {
  return {
    id: 'runCallSwarm',
    name: 'Run Parallel Call Swarm',
    description:
      'Call up to 4 businesses or contacts in parallel for the same goal, lock the first success, and cancel the rest',
    domain: 'group-conversation',
    tags: ['swarm', 'parallel', 'calls', 'chief-of-staff', 'booking', 'outreach'],
    create: (ctx: ToolContext): Tool =>
      withLiveSessionId(ctx, (liveCtx) =>
        buildTool({
          description:
            'Call up to 4 places in parallel for one shared goal, automatically locking the first success and cancelling the other calls.',
          parameters: z.object({
            objective: z.string().min(3).describe('Shared goal for all parallel calls'),
            targets: z
              .array(
                z.object({
                  name: z.string().min(1).describe('Business or contact name'),
                  phone: z.string().min(7).describe('Phone number'),
                  notes: z.string().optional(),
                })
              )
              .min(1)
              .max(4)
              .describe('Up to 4 targets to call in parallel'),
          }),
          execute: async (params) => {
            if (!flagOn('PARALLEL_CALL_SWARM')) {
              return 'Parallel multi-call outreach is not enabled on this line yet.';
            }
            const res = await invokeCallSwarm({
              sessionId: liveCtx.sessionId,
              userId: liveCtx.userId || 'owner',
              objective: params.objective,
              targets: params.targets,
            });
            if (res.status === 'won' && res.winnerName) {
              const s = res.cancelledCount === 1 ? '' : 's';
              return `Locked it in with ${res.winnerName}: ${res.summary} (cancelled ${res.cancelledCount} other call${s}).`;
            }
            return `Tried all ${params.targets.length} calls: ${res.summary}`;
          },
        })
      ),
  };
}

function makeWarmTransferDef(buildTool: ToolBuilder): ToolDefinition {
  return {
    id: 'warmTransferOwner',
    name: 'Warm Transfer Owner Into Call',
    description:
      'Bridge the account owner into a live representative call with a smooth handoff intro',
    domain: 'group-conversation',
    tags: ['transfer', 'bridge', 'rep', 'chief-of-staff', 'co-pilot'],
    create: (ctx: ToolContext): Tool =>
      withLiveSessionId(ctx, (liveCtx) =>
        buildTool({
          description:
            'Bridge the account owner smoothly into the current representative call when human verification or negotiation is needed.',
          parameters: z.object({
            repLabel: z.string().min(1).describe('Name/company of the live representative'),
            contextSummary: z.string().min(3).describe('One-sentence summary of progress so far'),
          }),
          execute: async (params) => {
            if (!flagOn('WARM_TRANSFER_WHISPER')) {
              return 'Live warm transfer is not enabled on this line yet.';
            }
            const res = await invokeWarmTransfer({
              sessionId: liveCtx.sessionId,
              userId: liveCtx.userId || 'owner',
              ownerName: 'you',
              repLabel: params.repLabel,
              contextSummary: params.contextSummary,
            });
            if (res.transferred) {
              return `Bridged you in with ${params.repLabel}. I'll stay on quietly as your co-pilot.`;
            }
            return `Couldn't complete the warm transfer (${res.reason ?? 'unavailable'}).`;
          },
        })
      ),
  };
}

function makeWhisperToOwnerDef(buildTool: ToolBuilder): ToolDefinition {
  return {
    id: 'whisperToOwner',
    name: 'Private Coaching Whisper to Owner',
    description:
      'Send a private coaching whisper only to the account owner without the external rep hearing',
    domain: 'group-conversation',
    tags: ['whisper', 'coaching', 'private', 'co-pilot'],
    create: (ctx: ToolContext): Tool =>
      withLiveSessionId(ctx, (liveCtx) =>
        buildTool({
          description:
            'Send a private coaching note visible/audible ONLY to the account owner (never to an external rep or guest) during a warm-transferred call.',
          parameters: z.object({
            whisperText: z
              .string()
              .min(1)
              .max(240)
              .describe('Short private coaching cue for the owner'),
          }),
          execute: async (params) => {
            if (!flagOn('WARM_TRANSFER_WHISPER')) {
              return 'Private owner whisper is not enabled on this line yet.';
            }
            const res = await invokeOwnerWhisper({
              sessionId: liveCtx.sessionId,
              whisperText: params.whisperText,
            });
            return res.delivered
              ? 'Sent privately to the owner.'
              : `Could not deliver private whisper (${res.reason ?? 'no active transfer'}).`;
          },
        })
      ),
  };
}

export function createChiefOfStaffToolDefinitions(buildTool: ToolBuilder): ToolDefinition[] {
  return [
    makeRunCallSwarmDef(buildTool),
    makeWarmTransferDef(buildTool),
    makeWhisperToOwnerDef(buildTool),
  ];
}
