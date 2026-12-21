/**
 * The room's audio output for live-call tests on a fake session (no rtc track): pausable, and it
 * records what the session asks of it and the frames it was sent.
 */
import { voice } from '@livekit/agents';
import type { AudioFrame } from '@livekit/rtc-node';

export class RoomOutput extends voice.AudioOutput {
  calls: string[] = [];
  played: AudioFrame[] = [];
  /** What the room still holds unplayed; its pause clears this much. */
  audioSource = { queuedDuration: 0 };
  constructor() {
    super(24000, undefined, { pause: true });
  }
  pause(): void {
    this.calls.push('pause');
    super.pause();
  }
  resume(): void {
    this.calls.push('resume');
    super.resume();
  }
  clearBuffer(): void {
    this.calls.push('clear');
  }
  async captureFrame(frame: AudioFrame): Promise<void> {
    this.played.push(frame);
  }
}
