/**
 * Show Ferni: the call button, sharing a camera or screen, and the frames sent
 * to Ferni on the vision byte-stream topic.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DataMessageDeps } from '../../../app/data-messages/types.js';

vi.mock('../../../i18n/index.js', () => ({ t: (key: string) => key }));
const conn = vi.hoisted(() => {
  const state: { room: unknown } = { room: null };
  return state;
});
vi.mock('../../../services/connection.service.js', () => ({
  connectionService: { getRoom: () => conn.room },
}));
const frames = vi.hoisted(() => {
  const state: { next: Uint8Array | null } = { next: new Uint8Array([0xff, 0xd8, 1, 2]) };
  return state;
});
vi.mock('../frame-sender.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../frame-sender.js')>()),
  captureFrame: () => Promise.resolve(frames.next),
}));

const { asFrameRoom, fitWithin, sendFrame, VISION_FRAME_TOPIC, MAX_FRAME_SIDE } =
  await import('../frame-sender.js');
const ui = await import('../show-ferni.ui.js');
const { dispatchTypedMessage } = await import('../../../app/data-messages/dispatch-typed.js');
const { holdCrisisFace, releaseCrisisFace } = await import('../../face/crisis-face-hold.js');

function fakeRoom() {
  const sent: { options: Record<string, unknown>; bytes: Uint8Array[]; closed: boolean }[] = [];
  const told: { message: unknown; to: string[] }[] = [];
  return {
    sent,
    told,
    remoteParticipants: new Map([['agent-AJ_1', { identity: 'agent-AJ_1', isAgent: true }]]),
    localParticipant: {
      publishData(data: Uint8Array, options: { destinationIdentities: string[] }) {
        const message: unknown = JSON.parse(new TextDecoder().decode(data));
        told.push({ message, to: options.destinationIdentities });
        return Promise.resolve();
      },
      streamBytes(options: Record<string, unknown>) {
        const entry = { options, bytes: [] as Uint8Array[], closed: false };
        sent.push(entry);
        return Promise.resolve({
          write: (chunk: Uint8Array) => {
            entry.bytes.push(chunk);
            return Promise.resolve();
          },
          close: () => {
            entry.closed = true;
            return Promise.resolve();
          },
        });
      },
    },
  };
}

function fakeStream() {
  const track = new EventTarget() as EventTarget & { stop: ReturnType<typeof vi.fn> };
  track.stop = vi.fn();
  return { track, stream: { getTracks: () => [track], getVideoTracks: () => [track] } };
}

/** What the agent's `vision_ready` message becomes in the app (data-messages/dispatch-typed.ts). */
const ferniCanSee = (): void => {
  dispatchTypedMessage({ type: 'vision_ready' }, {} as DataMessageDeps);
};
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const button = (): HTMLButtonElement | null => document.querySelector('#showFerniBtn');

describe('frame sender', () => {
  it('scales the longer side down to the cap and never up', () => {
    expect(fitWithin(4032, 3024)).toEqual([MAX_FRAME_SIDE, 768]);
    expect(fitWithin(640, 480)).toEqual([640, 480]);
  });

  it('only accepts a room that can send byte streams', () => {
    expect(asFrameRoom(null)).toBeNull();
    expect(asFrameRoom({ localParticipant: {} })).toBeNull();
    expect(asFrameRoom(fakeRoom())).not.toBeNull();
  });

  it('sends one JPEG on the vision topic with its source', async () => {
    const room = fakeRoom();
    await sendFrame(room, new Uint8Array([1, 2, 3]), 'screen', 'agent-AJ_1');
    expect(room.sent).toHaveLength(1);
    expect(room.sent[0]?.options).toMatchObject({
      topic: VISION_FRAME_TOPIC,
      mimeType: 'image/jpeg',
      totalSize: 3,
      attributes: { source: 'screen' },
      destinationIdentities: ['agent-AJ_1'],
    });
    expect(room.sent[0]?.closed).toBe(true);
  });
});

describe('Show Ferni in a call', () => {
  let getUserMedia: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    document.body.innerHTML =
      '<main class="main"><div class="controls-row"><div class="controls"><button id="muteBtn"></button></div></div></main>';
    localStorage.clear();
    conn.room = fakeRoom();
    getUserMedia = vi.fn();
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia },
    });
  });
  afterEach(() => {
    ui.stopSharing();
    document.dispatchEvent(new CustomEvent('ferni:disconnected')); // a hang-up clears a crisis hold
    releaseCrisisFace(); // what call-end does
  });

  it('shows no button on a call where Ferni has not said he can see', () => {
    ui.initShowFerni();
    document.dispatchEvent(new CustomEvent('ferni:connected'));
    expect(button()).toBeNull();
  });

  it('adds the button once Ferni says he can see, and removes it on hang-up', () => {
    ui.initShowFerni();
    document.dispatchEvent(new CustomEvent('ferni:connected'));
    expect(button()).toBeNull();
    ferniCanSee();
    expect(button()?.getAttribute('aria-pressed')).toBe('false');
    document.dispatchEvent(new CustomEvent('ferni:disconnected'));
    expect(button()).toBeNull();
    document.dispatchEvent(new CustomEvent('ferni:connected'));
    expect(button()).toBeNull(); // the next call has to say so again
  });

  it('keeps the button when Ferni says so before the call controls are up', () => {
    const controls = document.querySelector('.controls-row');
    controls?.remove();
    ui.initShowFerni();
    ferniCanSee();
    if (controls) document.querySelector('.main')?.append(controls);
    document.dispatchEvent(new CustomEvent('ferni:connected'));
    expect(button()).not.toBeNull();
  });

  it('shares the camera, sends a frame once there is a picture, and Stop ends it', async () => {
    const { stream, track } = fakeStream();
    getUserMedia.mockResolvedValue(stream);
    await ui.startSharing('camera');
    const video = document.querySelector<HTMLVideoElement>('#showFerniPanel video');
    expect(video).not.toBeNull();
    // Above the row of call buttons, not in it, where a phone would push it off the screen
    expect(document.querySelector('.controls-row')?.previousElementSibling?.id).toBe(
      'showFerniPanel'
    );
    expect(document.body.classList.contains('sharing-with-ferni')).toBe(true); // Ferni moves up to look
    video?.dispatchEvent(new Event('playing'));
    await settle();
    const room = conn.room as ReturnType<typeof fakeRoom>;
    expect(room.sent).toHaveLength(1);
    expect(room.sent[0]?.options).toMatchObject({
      topic: 'ferni.vision',
      attributes: { source: 'camera' },
      destinationIdentities: ['agent-AJ_1'],
    });
    document.querySelector<HTMLButtonElement>('.show-ferni-stop')?.click();
    expect(track.stop).toHaveBeenCalled();
    expect(document.querySelector('#showFerniPanel')).toBeNull();
    expect(document.body.classList.contains('sharing-with-ferni')).toBe(false);
    expect(room.told).toEqual([{ message: { type: 'vision_end' }, to: ['agent-AJ_1'] }]);
    ui.stopSharing();
    expect(room.told).toHaveLength(1); // nothing was shared, so nothing to forget
  });

  it('sends no picture that was still being made when they pressed Stop', async () => {
    const { stream } = fakeStream();
    getUserMedia.mockResolvedValue(stream);
    await ui.startSharing('camera');
    document.querySelector('#showFerniPanel video')?.dispatchEvent(new Event('playing'));
    document.querySelector<HTMLButtonElement>('.show-ferni-stop')?.click(); // before the JPEG is ready
    await settle();
    expect((conn.room as ReturnType<typeof fakeRoom>).sent).toHaveLength(0);
  });

  it('flips to the camera on the back of a phone and back, unmirrored when it points away', async () => {
    getUserMedia.mockImplementation(() => Promise.resolve(fakeStream().stream));
    const flip = (): HTMLButtonElement | null => document.querySelector('.show-ferni-flip');
    const mirrored = (): boolean => document.querySelector('.show-ferni-mirror') !== null;
    const facing = (): unknown =>
      (getUserMedia.mock.lastCall as [{ video: MediaTrackConstraints }])[0].video.facingMode;
    await ui.startSharing('camera');
    flip()?.click();
    await settle();
    expect([facing(), mirrored()]).toEqual(['environment', false]);
    expect(document.activeElement).toBe(flip());
    flip()?.click();
    await settle();
    expect([facing(), mirrored()]).toEqual(['user', true]);
  });

  it('keeps the last picture up while the other camera opens, and clears it if that one fails', async () => {
    getUserMedia.mockImplementationOnce(() => Promise.resolve(fakeStream().stream));
    let refuse: (reason: Error) => void = () => undefined;
    getUserMedia.mockImplementationOnce(() => new Promise((_, reject) => (refuse = reject)));
    await ui.startSharing('camera');
    document.querySelector<HTMLButtonElement>('.show-ferni-flip')?.click();
    expect(document.querySelectorAll('#showFerniPanel')).toHaveLength(1);
    refuse(new DOMException('in use', 'NotReadableError'));
    await settle();
    expect(document.querySelector('#showFerniPanel')).toBeNull();
    expect(document.body.classList.contains('sharing-with-ferni')).toBe(false);
  });

  it("takes the picture's own shape, so what you see is all of what Ferni sees", async () => {
    getUserMedia.mockResolvedValue(fakeStream().stream);
    await ui.startSharing('camera');
    const stage = document.querySelector<HTMLElement>('#showFerniPanel');
    const video = stage?.querySelector('video');
    Object.defineProperties(video, { videoWidth: { value: 720 }, videoHeight: { value: 960 } });
    video?.dispatchEvent(new Event('loadedmetadata'));
    expect(stage?.style.getPropertyValue('--picture-shape')).toBe('0.75');
  });

  it('asks a computer which to show, and Escape goes back to the button', async () => {
    const getDisplayMedia = vi.fn().mockResolvedValue(fakeStream().stream);
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia, getDisplayMedia },
    });
    ui.initShowFerni();
    ferniCanSee();
    const menu = (): Element | null => document.querySelector('#showFerniChooser');
    button()?.click();
    expect(menu()?.contains(document.activeElement)).toBe(true);
    menu()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(button());
    button()?.click();
    menu()?.querySelectorAll('button')[1]?.click();
    await settle();
    expect(menu()).toBeNull();
    expect(getDisplayMedia).toHaveBeenCalled();
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it('asks for the camera that faces the caller and mirrors only the self view', async () => {
    const { stream } = fakeStream();
    getUserMedia.mockResolvedValue(stream);
    await ui.startSharing('camera');
    const [constraints] = getUserMedia.mock.calls[0] as [MediaStreamConstraints];
    expect(constraints.video).toMatchObject({ facingMode: 'user' });
    expect(constraints.audio).toBe(false);
    const video = document.querySelector('#showFerniPanel video');
    expect(video?.classList.contains('show-ferni-mirror')).toBe(true);
  });

  it('does not mirror a shared screen', async () => {
    const { stream } = fakeStream();
    const getDisplayMedia = vi.fn().mockResolvedValue(stream);
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia, getDisplayMedia },
    });
    await ui.startSharing('screen');
    expect(getDisplayMedia).toHaveBeenCalled();
    const video = document.querySelector('#showFerniPanel video');
    expect(video?.classList.contains('show-ferni-mirror')).toBe(false);
    expect(document.querySelector('.show-ferni-flip')).toBeNull(); // a screen has no other side
  });

  it('sends nothing while Ferni is not in the room', async () => {
    const room = fakeRoom();
    room.remoteParticipants.clear();
    conn.room = room;
    const { stream } = fakeStream();
    getUserMedia.mockResolvedValue(stream);
    await ui.startSharing('camera');
    document.querySelector('#showFerniPanel video')?.dispatchEvent(new Event('playing'));
    await settle();
    expect(room.sent).toHaveLength(0);
  });

  it('sends one frame at a time: a tick during a slow send is skipped', async () => {
    vi.useFakeTimers();
    const room = fakeRoom();
    let release: () => void = () => undefined;
    let asked = 0;
    const slow = room.localParticipant.streamBytes.bind(room.localParticipant);
    room.localParticipant.streamBytes = (options) => {
      asked++;
      return new Promise((resolve) => {
        release = () => resolve(slow(options));
      });
    };
    conn.room = room;
    const { stream } = fakeStream();
    getUserMedia.mockResolvedValue(stream);
    await ui.startSharing('camera');
    await vi.advanceTimersByTimeAsync(ui.FRAME_INTERVAL_MS * 3);
    expect(asked).toBe(1); // the first send is still waiting, so later ticks sent nothing
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(room.sent).toHaveLength(1);
    vi.useRealTimers();
  });

  it("ends when the browser's own Stop sharing ends the track", async () => {
    const { stream, track } = fakeStream();
    getUserMedia.mockResolvedValue(stream);
    await ui.startSharing('camera');
    track.dispatchEvent(new Event('ended'));
    expect(document.querySelector('#showFerniPanel')).toBeNull();
  });

  it('a crisis ends the share, sends no more frames, and keeps the button off until hang-up', async () => {
    vi.useFakeTimers();
    ui.initShowFerni();
    document.dispatchEvent(new CustomEvent('ferni:connected'));
    ferniCanSee();
    const { stream, track } = fakeStream();
    getUserMedia.mockResolvedValue(stream);
    await ui.startSharing('camera');
    document.querySelector('#showFerniPanel video')?.dispatchEvent(new Event('playing'));
    await vi.advanceTimersByTimeAsync(0);
    const room = conn.room as ReturnType<typeof fakeRoom>;
    expect(room.sent).toHaveLength(1);

    document.dispatchEvent(new CustomEvent('ferni:crisis-detected', { detail: {} }));
    expect(track.stop).toHaveBeenCalled();
    expect(document.querySelector('#showFerniPanel')).toBeNull();
    expect(button()?.disabled).toBe(true);
    await vi.advanceTimersByTimeAsync(ui.FRAME_INTERVAL_MS * 3);
    expect(room.sent).toHaveLength(1);

    getUserMedia.mockClear();
    await ui.startSharing('camera');
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(document.querySelector('#showFerniPanel')).toBeNull();

    document.dispatchEvent(new CustomEvent('ferni:disconnected'));
    document.dispatchEvent(new CustomEvent('ferni:connected'));
    ferniCanSee();
    expect(button()?.disabled).toBe(false);
    vi.useRealTimers();
  });

  it('a crisis message (the crisis face hold) ends the share too', async () => {
    vi.useFakeTimers();
    ui.initShowFerni();
    document.dispatchEvent(new CustomEvent('ferni:connected'));
    ferniCanSee();
    const { stream, track } = fakeStream();
    getUserMedia.mockResolvedValue(stream);
    await ui.startSharing('camera');
    document.querySelector('#showFerniPanel video')?.dispatchEvent(new Event('playing'));
    await vi.advanceTimersByTimeAsync(0);
    const room = conn.room as ReturnType<typeof fakeRoom>;
    expect(room.sent).toHaveLength(1);

    holdCrisisFace(); // what observeCrisisSignal does for a crisis_detected message
    expect(track.stop).toHaveBeenCalled();
    expect(button()?.disabled).toBe(true);
    await vi.advanceTimersByTimeAsync(ui.FRAME_INTERVAL_MS * 3);
    expect(room.sent).toHaveLength(1);

    document.dispatchEvent(new CustomEvent('ferni:disconnected'));
    document.dispatchEvent(new CustomEvent('ferni:connected'));
    ferniCanSee();
    expect(button()?.disabled).toBe(true); // still held until call-end releases it
    vi.useRealTimers();
  });

  it('stops a camera that opens after a crisis was flagged', async () => {
    ui.initShowFerni();
    const { stream, track } = fakeStream();
    let grant: (s: unknown) => void = () => undefined;
    getUserMedia.mockReturnValue(new Promise((r) => (grant = r)));
    const pending = ui.startSharing('camera');
    document.dispatchEvent(new CustomEvent('ferni:crisis-detected', { detail: {} }));
    grant(stream);
    await pending;
    expect(track.stop).toHaveBeenCalled();
    expect(document.querySelector('#showFerniPanel')).toBeNull();
  });

  it('leaves things as they were when camera permission is refused', async () => {
    getUserMedia.mockRejectedValue(new DOMException('denied', 'NotAllowedError'));
    await ui.startSharing('camera');
    expect(document.querySelector('#showFerniPanel')).toBeNull();
  });
});
