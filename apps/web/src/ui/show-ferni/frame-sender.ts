/**
 * Grabs one still from a playing video and sends it to Ferni as a JPEG byte
 * stream on topic `ferni.vision` (the same topic the iOS and Android apps use),
 * addressed to the agent only. The agent reads it only from the signed-in
 * owner and drops it during a crisis (agents/multi-agent/live-vision-context.ts).
 * Frames are never stored on either side.
 *
 * @module ui/show-ferni/frame-sender
 */

export const VISION_FRAME_TOPIC = 'ferni.vision';
/** Longest side of a sent frame, in pixels: enough to read a label or a bill. */
export const MAX_FRAME_SIDE = 1024;
/** The agent drops streams over 337.5 KB; stay under it. */
export const MAX_FRAME_BYTES = 300_000;
const QUALITIES = [0.72, 0.55, 0.4] as const;

export type FrameSource = 'camera' | 'screen';

interface ByteWriter {
  write(chunk: Uint8Array): Promise<void>;
  close(): Promise<void>;
}

export interface FrameRoom {
  localParticipant: {
    streamBytes(options: {
      topic: string;
      mimeType: string;
      totalSize: number;
      attributes: Record<string, string>;
      destinationIdentities: string[];
    }): Promise<ByteWriter>;
    publishData(
      data: Uint8Array,
      options: { reliable: boolean; destinationIdentities: string[] }
    ): Promise<void>;
  };
}

/** Narrow the connection service's room to one that can send byte streams. */
export function asFrameRoom(room: unknown): FrameRoom | null {
  if (typeof room !== 'object' || room === null || !('localParticipant' in room)) return null;
  const local: unknown = room.localParticipant;
  if (typeof local !== 'object' || local === null) return null;
  if (!('streamBytes' in local) || typeof local.streamBytes !== 'function') return null;
  if (!('publishData' in local) || typeof local.publishData !== 'function') return null;
  return room as FrameRoom;
}

/** Scale (w, h) so the longer side is at most `max`, keeping the shape. */
export function fitWithin(width: number, height: number, max = MAX_FRAME_SIDE): [number, number] {
  const scale = Math.min(1, max / Math.max(width, height, 1));
  return [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
}

// One canvas, reused: the share sends one frame at a time (show-ferni.ui.ts), so captures never overlap.
let canvas: HTMLCanvasElement | null = null;

function toJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
}

/** One JPEG of the video's current picture, under MAX_FRAME_BYTES; null before it has a picture. */
export async function captureFrame(video: HTMLVideoElement): Promise<Uint8Array | null> {
  if (!video.videoWidth || !video.videoHeight) return null;
  const [width, height] = fitWithin(video.videoWidth, video.videoHeight);
  canvas ??= document.createElement('canvas'); // one canvas for the whole share, not one a frame
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, width, height);
  for (const quality of QUALITIES) {
    const blob = await toJpeg(canvas, quality);
    if (blob && blob.size <= MAX_FRAME_BYTES) return new Uint8Array(await blob.arrayBuffer());
  }
  return null;
}

/** Send one JPEG frame on the vision topic, to the agent only (never the room at large). */
export async function sendFrame(
  room: FrameRoom,
  bytes: Uint8Array,
  source: FrameSource,
  agentIdentity: string
): Promise<void> {
  const writer = await room.localParticipant.streamBytes({
    topic: VISION_FRAME_TOPIC,
    mimeType: 'image/jpeg',
    totalSize: bytes.length,
    attributes: { source },
    destinationIdentities: [agentIdentity],
  });
  try {
    await writer.write(bytes);
  } finally {
    await writer.close(); // never leave a half-sent stream open
  }
}

/** They stopped sharing: Ferni forgets the picture now, not when it would have gone stale. */
export async function sendShareEnded(room: FrameRoom, agentIdentity: string): Promise<void> {
  const message = new TextEncoder().encode(JSON.stringify({ type: 'vision_end' }));
  await room.localParticipant.publishData(message, {
    reliable: true,
    destinationIdentities: [agentIdentity],
  });
}
