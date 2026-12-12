/**
 * The avatar's boot, in one place. The app (`app.ts` initializeUI) and the
 * admin avatar lab both run it, so the lab shows exactly what users get.
 *
 * Each step keeps the name and delay it had in app.ts, and the deferred steps
 * keep their dynamic imports so the bundle's chunks are unchanged. The caller
 * supplies the runner (the app adapts its safeInit/deferredInit) and how
 * speaker cues and turn following start.
 */
import { initAvatarFeedback } from './avatar-feedback.ui.js';
import { initCoachUI } from './coach.ui.js';
import { initExpressiveEyes } from './expressive-eyes.ui.js';
import { initFerniExpressions } from './ferni-expressions.ui.js';
import { initNaturalBlink } from './avatar-motion/natural-blink.js';
import { initPresenceUI } from './presence.ui.js';
import { initThinkingUI } from './thinking.ui.js';

export interface AvatarBootRunner {
  now(name: string, fn: () => void | Promise<void>): void;
  later(name: string, delayMs: number, fn: () => void | Promise<void>): void;
}

export interface AvatarBootOptions {
  /** Starts speaker cues, before turn following (app: initSpeakerCues). Optional. */
  startCues?: () => void | Promise<void>;
  /** Starts turn following; returns whether turns are active (app: initAvatarTurns). */
  startTurns: () => boolean;
  /** Adds a listener the caller removes on teardown (app: addTrackedListener). Default: target.addEventListener. */
  listen?: (target: EventTarget, type: string, handler: EventListener) => void;
  /** Registers a cleanup callback for deferred avatar modules once they load. */
  onDispose?: (fn: () => void) => void;
}

interface AvatarBootStep {
  name: string;
  delayMs: number;
  run: (opts: AvatarBootOptions) => void | Promise<void>;
}

function registerDispose(
  mod: Record<string, unknown>,
  exportName: string,
  onDispose?: (dispose: () => void) => void
): void {
  if (!onDispose || !Object.keys(mod).includes(exportName)) return;
  const fn = mod[exportName];
  if (typeof fn === 'function') onDispose(fn as () => void);
}

const STEPS: readonly AvatarBootStep[] = [
  {
    name: 'ThinkingUI',
    delayMs: 100,
    run: async (opts) => {
      initThinkingUI();
      await opts.startCues?.();
      // The gestures module loads first, so turns and gestures start back to back with no
      // gap a turn event could fall into. Turns on unless ferni:avatar-turns=off; gestures
      // need ferni:turn-gestures.
      const { initTurnGestures } = await import('./avatar-motion/turn-gestures.js');
      initTurnGestures(opts.startTurns());
      initNaturalBlink(); // off unless ferni:natural-blink
    },
  },
  {
    name: 'AvatarFeedback',
    delayMs: 100,
    run: () => {
      initAvatarFeedback();
    },
  },
  {
    name: 'PresenceUI',
    delayMs: 300,
    run: () => {
      initPresenceUI();
    },
  },
  {
    name: 'AvatarTapReactionsUI', // tap the avatar for laugh/wink reactions
    delayMs: 400,
    run: async () => {
      (await import('./avatar-tap-reactions.ui.js')).initAvatarTapReactionsUI();
    },
  },
  {
    name: 'FerniExpressions',
    delayMs: 300,
    run: () => {
      initFerniExpressions();
    },
  },
  {
    name: 'EmotionExpressionBridge',
    delayMs: 400,
    run: async () => {
      (await import('../emotion/emotion-expression-bridge.js')).enableEmotionExpressionBridge();
    },
  },
  {
    name: 'LogoExpressions',
    delayMs: 400,
    run: async (opts) => {
      const mod = await import('./logo-expressions.ui.js');
      mod.initLogoExpressions();
      mod.hookIntoAvatarFeedback();
      registerDispose(mod, 'disposeLogoExpressions', opts.onDispose);
    },
  },
  {
    name: 'AvatarSoul',
    delayMs: 600,
    run: async (opts) => {
      const mod = await import('./avatar-soul.ui.js');
      mod.initAvatarSoul();
      registerDispose(mod, 'disposeAvatarSoul', opts.onDispose);
      const listen =
        opts.listen ??
        ((target: EventTarget, type: string, handler: EventListener) =>
          target.addEventListener(type, handler));
      listen(document, 'ferni:conversation-turn', () => {
        mod.avatarSoul.recordInteraction(0.5);
      });
    },
  },
  {
    name: 'AvatarLamp',
    delayMs: 700,
    run: async (opts) => {
      const mod = await import('./avatar-lamp.ui.js');
      mod.initAvatarLamp();
      registerDispose(mod, 'disposeAvatarLamp', opts.onDispose);
      if (typeof window !== 'undefined') {
        (window as unknown as Record<string, unknown>).__avatarLamp = mod.avatarLamp;
      }
    },
  },
  {
    name: 'AmbientLife',
    delayMs: 800,
    run: async (opts) => {
      const mod = await import('./ambient-life.ui.js');
      mod.initAmbientLife();
      registerDispose(mod, 'disposeAmbientLife', opts.onDispose);
    },
  },
];

/** Name and delay of every deferred avatar init, in registration order. */
export const AVATAR_BOOT_STEPS: readonly { name: string; delayMs: number }[] = STEPS.map(
  ({ name, delayMs }) => ({ name, delayMs })
);

/** Coach and expressive eyes, run where app.ts ran them (before roster/team/controls). */
export function bootAvatarNow(run: AvatarBootRunner): void {
  run.now('CoachUI', () => initCoachUI());
  run.now('ExpressiveEyes', () => initExpressiveEyes()); // Pixar-style eye expressions
}

/** Every deferred avatar init, each at its existing delay. */
export function scheduleAvatar(run: AvatarBootRunner, opts: AvatarBootOptions): void {
  for (const step of STEPS) run.later(step.name, step.delayMs, () => step.run(opts));
}
