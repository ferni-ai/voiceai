/**
 * Opt-In Zero-Retention LiveKit Multimodal Vision Keyframe Track
 *
 * Samples 1-2 on-demand push-to-show camera/screen-share keyframes per turn.
 * Enforces zero disk/bucket/Firestore persistence by explicitly zeroing and
 * releasing frame buffers immediately after turn analysis, and tags all
 * extracted visual descriptions as untrusted tainted external data that can
 * never directly invoke mutating tools.
 *
 * @module speech/multimodal/vision-keyframe-track
 */

import { flagOn } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'vision-keyframe-track' });

export const MAX_KEYFRAMES_PER_TURN = 2;
const MAX_KEYFRAME_BYTES = 2 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'] as const);
const FORBIDDEN_PERSISTENCE_URI_RE = /\b(?:gs|s3|file|firestore|https?):\/\/[^\s]+/i;

type VisionSourceKind = 'camera_push_to_show' | 'screen_share_push_to_show';
type VisionMimeType = 'image/jpeg' | 'image/png' | 'image/webp';

export interface VisionKeyframeInput {
  readonly frameId: string;
  readonly sourceKind: VisionSourceKind;
  readonly mimeType: VisionMimeType;
  readonly capturedAtMs: number;
  readonly bytes: Uint8Array;
}

interface VisionTurnRequest {
  readonly turnId: string;
  readonly pushToShowOptIn: boolean;
  readonly keyframes: readonly VisionKeyframeInput[];
}

interface VisionAnalysisOutput {
  readonly summary: string;
  readonly detectedLabels?: readonly string[];
  readonly persisted?: boolean;
  readonly storageUri?: string;
}

export interface VisionFrameAnalyzer {
  describeKeyframe(frame: {
    readonly frameId: string;
    readonly sourceKind: VisionSourceKind;
    readonly mimeType: VisionMimeType;
    readonly bytes: Uint8Array;
  }): Promise<VisionAnalysisOutput>;
}

export interface TaintedVisionContext {
  readonly frameId: string;
  readonly sourceKind: VisionSourceKind;
  readonly description: string;
  readonly labels: readonly string[];
  readonly tainted: true;
  readonly trustLevel: 'untrusted_external';
  readonly source: 'livekit_vision_keyframe';
  readonly allowDirectMutatingTools: false;
  readonly retainedInMemory: false;
}

interface VisionTurnResult {
  readonly status: 'disabled' | 'processed' | 'rejected';
  readonly framesProcessed: number;
  readonly zeroedFrameCount: number;
  readonly retainedBufferCount: number;
  readonly contextItems: readonly TaintedVisionContext[];
  readonly code?: string;
  readonly reason?: string;
}

interface VisionToolGateDecision {
  readonly allowed: boolean;
  readonly code:
    'allowed_read_only' | 'blocked_tainted_mutating_tool' | 'allowed_explicit_approval';
  readonly reason: string;
}

export interface VisionToolCandidate {
  readonly toolName: string;
  readonly mutating: boolean;
  readonly explicitOwnerApprovalToken?: string;
}

interface VisionTrackObserver {
  onBufferZeroed?(frameId: string, byteLength: number): void;
}

function zeroBuffer(bytes: Uint8Array): void {
  bytes.fill(0);
}

function isValidMimeType(value: string): value is VisionMimeType {
  return ALLOWED_MIME_TYPES.has(value as VisionMimeType);
}

function validateTurnRequest(
  request: VisionTurnRequest
): { ok: true } | { ok: false; code: string; reason: string } {
  if (!request.pushToShowOptIn) {
    return {
      ok: false,
      code: 'opt_in_required',
      reason: 'Push-to-show explicit opt-in is required per turn',
    };
  }
  if (request.keyframes.length === 0) {
    return {
      ok: false,
      code: 'no_keyframes',
      reason: 'At least 1 keyframe is required for a vision turn',
    };
  }
  if (request.keyframes.length > MAX_KEYFRAMES_PER_TURN) {
    return {
      ok: false,
      code: 'max_keyframes_exceeded',
      reason: `At most ${MAX_KEYFRAMES_PER_TURN} keyframes allowed per turn`,
    };
  }
  for (const frame of request.keyframes) {
    if (!isValidMimeType(frame.mimeType)) {
      return { ok: false, code: 'unsupported_mime_type', reason: 'Unsupported keyframe MIME type' };
    }
    if (frame.bytes.byteLength === 0 || frame.bytes.byteLength > MAX_KEYFRAME_BYTES) {
      return {
        ok: false,
        code: 'invalid_frame_size',
        reason: 'Keyframe byte length outside allowed bounds',
      };
    }
  }
  return { ok: true };
}

export class ZeroRetentionVisionTrack {
  private readonly retainedBuffers = new Map<string, Uint8Array>();

  activeRetainedBuffers(): number {
    return this.retainedBuffers.size;
  }

  async processPushToShowTurn(
    request: VisionTurnRequest,
    analyzer: VisionFrameAnalyzer,
    observer?: VisionTrackObserver,
    env: NodeJS.ProcessEnv = process.env
  ): Promise<VisionTurnResult> {
    if (!flagOn('LIVEKIT_VISION_TRACK', env)) {
      return {
        status: 'disabled',
        framesProcessed: 0,
        zeroedFrameCount: 0,
        retainedBufferCount: this.retainedBuffers.size,
        contextItems: [],
      };
    }

    const validation = validateTurnRequest(request);
    if (!validation.ok) {
      for (const frame of request.keyframes) {
        const len = frame.bytes.byteLength;
        zeroBuffer(frame.bytes);
        observer?.onBufferZeroed?.(frame.frameId, len);
      }
      log.warn({ turnId: request.turnId, code: validation.code }, 'Rejected vision keyframe turn');
      return {
        status: 'rejected',
        framesProcessed: 0,
        zeroedFrameCount: request.keyframes.length,
        retainedBufferCount: this.retainedBuffers.size,
        contextItems: [],
        code: validation.code,
        reason: validation.reason,
      };
    }

    const contextItems: TaintedVisionContext[] = [];
    let zeroedFrameCount = 0;

    for (const frame of request.keyframes) {
      const byteLength = frame.bytes.byteLength;
      this.retainedBuffers.set(frame.frameId, frame.bytes);
      try {
        const analysis = await analyzer.describeKeyframe({
          frameId: frame.frameId,
          sourceKind: frame.sourceKind,
          mimeType: frame.mimeType,
          bytes: frame.bytes,
        });
        if (analysis.persisted === true || Boolean(analysis.storageUri)) {
          throw new Error(
            'Zero-retention violation: vision analyzer attempted to persist keyframe'
          );
        }
        if (FORBIDDEN_PERSISTENCE_URI_RE.test(analysis.summary)) {
          throw new Error(
            'Zero-retention violation: vision summary referenced persisted storage URI'
          );
        }
        contextItems.push({
          frameId: frame.frameId,
          sourceKind: frame.sourceKind,
          description: analysis.summary.trim().slice(0, 600),
          labels: (analysis.detectedLabels ?? []).slice(0, 12),
          tainted: true,
          trustLevel: 'untrusted_external',
          source: 'livekit_vision_keyframe',
          allowDirectMutatingTools: false,
          retainedInMemory: false,
        });
      } finally {
        zeroBuffer(frame.bytes);
        this.retainedBuffers.delete(frame.frameId);
        zeroedFrameCount += 1;
        observer?.onBufferZeroed?.(frame.frameId, byteLength);
      }
    }

    log.info(
      {
        turnId: request.turnId,
        framesProcessed: contextItems.length,
        zeroedFrameCount,
        retainedBufferCount: this.retainedBuffers.size,
        tainted: true,
      },
      'Processed push-to-show vision keyframes with zero retention'
    );

    return {
      status: 'processed',
      framesProcessed: contextItems.length,
      zeroedFrameCount,
      retainedBufferCount: this.retainedBuffers.size,
      contextItems,
    };
  }
}

export function assertVisionCannotInvokeMutatingTool(
  contextItem: TaintedVisionContext,
  candidate: VisionToolCandidate
): VisionToolGateDecision {
  if (!candidate.mutating) {
    return {
      allowed: true,
      code: 'allowed_read_only',
      reason: 'Read-only tool invocation permitted for tainted vision context',
    };
  }
  const hasExplicitApproval =
    typeof candidate.explicitOwnerApprovalToken === 'string' &&
    candidate.explicitOwnerApprovalToken.trim().length >= 32;
  if (contextItem.tainted && !hasExplicitApproval) {
    log.warn(
      { frameId: contextItem.frameId, toolName: candidate.toolName, tainted: true },
      'Blocked direct mutating tool execution from untrusted vision context'
    );
    return {
      allowed: false,
      code: 'blocked_tainted_mutating_tool',
      reason:
        'Untrusted vision keyframe text cannot directly invoke mutating tools without explicit approval',
    };
  }
  return {
    allowed: true,
    code: 'allowed_explicit_approval',
    reason: 'Mutating tool permitted with explicit owner approval token',
  };
}
