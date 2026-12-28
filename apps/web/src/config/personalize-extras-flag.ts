/**
 * Make It Yours extras flag. Off by default.
 *
 * Several catalog items change nothing yet: the sound packs play
 * public/sounds/ambient/*.mp3, which are identical 3,600-byte files of
 * silence; the themes only set a --theme-accent-hue that no stylesheet reads
 * (light and dark are picked in Look & feel alone); and voice packs have no
 * caller on the agent (getVoicePackModifiers). While off, Make It Yours lists
 * only what really changes something: the avatar styles. Turn it on with
 * `VITE_PERSONALIZE_EXTRAS=true` once those items do something.
 */
export function isPersonalizeExtrasOn(): boolean {
  return import.meta.env.VITE_PERSONALIZE_EXTRAS === 'true';
}
