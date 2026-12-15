/**
 * L3 -> L4 Port for Chief-of-Staff Voice Tools (`runCallSwarm`, `warmTransferOwner`,
 * `whisperToOwner`) so `src/tools/` never imports `src/agents/` or `src/services/outreach/`.
 *
 * @module tools/registry/chief-of-staff-port
 */

export interface SwarmToolTarget {
  readonly name: string;
  readonly phone: string;
  readonly notes?: string;
}

export interface SwarmToolResponse {
  readonly status: 'won' | 'all_failed' | 'disabled' | 'empty';
  readonly winnerName?: string;
  readonly summary: string;
  readonly cancelledCount: number;
}

export interface WarmTransferToolResponse {
  readonly transferred: boolean;
  readonly introLine?: string;
  readonly reason?: string;
}

export interface OwnerWhisperToolResponse {
  readonly delivered: boolean;
  readonly reason?: string;
}

export interface ChiefOfStaffPort {
  readonly runSwarm: (params: {
    readonly sessionId?: string;
    readonly userId: string;
    readonly objective: string;
    readonly targets: readonly SwarmToolTarget[];
  }) => Promise<SwarmToolResponse>;
  readonly warmTransfer: (params: {
    readonly sessionId?: string;
    readonly userId: string;
    readonly ownerName: string;
    readonly repLabel: string;
    readonly contextSummary: string;
  }) => Promise<WarmTransferToolResponse>;
  readonly whisperOwner: (params: {
    readonly sessionId?: string;
    readonly whisperText: string;
  }) => Promise<OwnerWhisperToolResponse>;
}

let activePort: ChiefOfStaffPort | null = null;

/** Install the L4 Chief-of-Staff implementation once at worker startup. */
export function registerChiefOfStaffPort(port: ChiefOfStaffPort): void {
  activePort = port;
}

export async function invokeCallSwarm(
  params: Parameters<ChiefOfStaffPort['runSwarm']>[0]
): Promise<SwarmToolResponse> {
  if (!activePort) {
    return {
      status: 'disabled',
      summary: 'Parallel call swarm is not configured.',
      cancelledCount: 0,
    };
  }
  return activePort.runSwarm(params);
}

export async function invokeWarmTransfer(
  params: Parameters<ChiefOfStaffPort['warmTransfer']>[0]
): Promise<WarmTransferToolResponse> {
  if (!activePort) return { transferred: false, reason: 'warm_transfer_not_configured' };
  return activePort.warmTransfer(params);
}

export async function invokeOwnerWhisper(
  params: Parameters<ChiefOfStaffPort['whisperOwner']>[0]
): Promise<OwnerWhisperToolResponse> {
  if (!activePort) return { delivered: false, reason: 'whisper_not_configured' };
  return activePort.whisperOwner(params);
}
