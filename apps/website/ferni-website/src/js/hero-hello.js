/**
 * "Hear Ferni say hello" in the home page hero.
 *
 * One tap plays Ferni's real voice (Cartesia, through the landing TTS route
 * that the voice samples already use) saying a short hello. A second tap
 * stops it. Nothing is sent but the fixed greeting text: no visitor id, so it
 * needs no cookie consent. If the voice can't be reached, the button says so
 * and points at the call instead.
 *
 * @module hero-hello
 */
(function () {
  'use strict';

  const TTS_ENDPOINT = 'https://app.ferni.ai/api/landing/tts';
  const GREETING =
    "Hi, I'm Ferni. I'm here whenever you want to talk, about anything at all. Tap talk to Ferni now and say hello back.";
  const LABELS = {
    idle: 'Hear Ferni say hello',
    loading: 'One moment',
    playing: 'Stop',
    failed: "Couldn't play. Try the call instead",
  };

  let audio = null;
  let audioUrl = null;

  function setState(button, state) {
    const label = button.querySelector('[data-hero-hello-label]');
    if (label) label.textContent = LABELS[state];
    button.dataset.state = state;
    button.setAttribute('aria-pressed', state === 'playing' ? 'true' : 'false');
  }

  function stop(button) {
    if (audio) audio.pause();
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    audio = null;
    audioUrl = null;
    setState(button, 'idle');
  }

  async function play(button) {
    setState(button, 'loading');
    try {
      const response = await fetch(TTS_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: GREETING, personaId: 'ferni' }),
      });
      if (!response.ok) throw new Error(`TTS ${response.status}`);
      audioUrl = URL.createObjectURL(await response.blob());
      audio = new Audio(audioUrl);
      audio.addEventListener('ended', () => stop(button));
      setState(button, 'playing');
      await audio.play();
    } catch (error) {
      // eslint-disable-next-line no-console -- report failures in the browser console
      console.warn('[hero-hello] could not play the greeting', error);
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      audio = null;
      audioUrl = null;
      setState(button, 'failed');
    }
  }

  function init() {
    const button = document.querySelector('[data-hero-hello]');
    if (!button) return;
    button.addEventListener('click', () => {
      if (button.dataset.state === 'playing') stop(button);
      else if (button.dataset.state !== 'loading') play(button);
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
