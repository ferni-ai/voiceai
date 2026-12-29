/**
 * The hero's voice orb (flag HERO_VOICE_ORB, #5367).
 *
 * When on, "Hear Ferni say hello" plays a recorded greeting served from
 * ferni.ai instead of asking the TTS route each time, so it starts at once.
 * While it plays, a caption shows the sentence being spoken and the orb grows
 * and glows with the loudness of his voice. With reduced motion the orb stays
 * still; the captions still show.
 *
 * On when the build set data-voice-orb on the button (HERO_VOICE_ORB=on), or in
 * this browser with localStorage "ferni:hero-voice-orb" = "on" (for trying it).
 * "off" in this browser turns it off even where the build turned it on.
 * hero-hello.js calls window.FerniVoiceOrb.
 *
 * @module hero-voice-orb
 */
(function () {
  'use strict';

  const SRC = '/audio/ferni-hello.mp3';
  // Sentence start times (seconds) in ferni-hello.mp3, measured from its pauses.
  const CUES = [
    { start: 0, text: "Hi, I'm Ferni." },
    { start: 1.3, text: "I'm here whenever you want to talk, about anything at all." },
    { start: 4.35, text: 'Tap talk to Ferni now and say hello back.' },
  ];

  let context = null;
  let warmed = null;

  /** This browser's choice ("on" or "off") wins over the build's. */
  function enabled(button) {
    let choice = null;
    try {
      choice = localStorage.getItem('ferni:hero-voice-orb');
    } catch (error) {
      console.debug('[hero-voice-orb] could not read the try-out setting', error);
    }
    if (choice === 'on') return true;
    if (choice === 'off') return false;
    return button.hasAttribute('data-voice-orb');
  }

  /** Starts downloading the greeting, so a tap plays it at once. */
  function warm() {
    if (warmed) return;
    warmed = new Audio();
    warmed.preload = 'auto';
    warmed.src = SRC;
  }

  /** The caption line under the buttons; made here if the build left it out. */
  function captionFor(button) {
    const cta = button.closest('.hero__cta');
    let caption = document.querySelector('[data-hero-caption]');
    if (!caption && cta) {
      caption = document.createElement('p');
      caption.className = 'hero__caption';
      caption.setAttribute('data-hero-caption', '');
      caption.setAttribute('aria-hidden', 'true');
      cta.after(caption);
    }
    return caption;
  }

  function cueAt(seconds) {
    let text = CUES[0].text;
    for (const cue of CUES) if (seconds >= cue.start) text = cue.text;
    return text;
  }

  /** Follows the voice's loudness with --voice-level (0 to 1) on the orb. */
  function follow(audio, orb) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!orb || !AudioContextClass) return () => {};
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return () => {};
    context = context || new AudioContextClass();
    if (context.state === 'suspended') {
      context.resume().catch((error) => {
        // eslint-disable-next-line no-console -- report in the browser console
        console.debug('[hero-voice-orb] audio context refused', error);
      });
    }
    const source = context.createMediaElementSource(audio);
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);
    analyser.connect(context.destination);
    const samples = new Uint8Array(analyser.fftSize);
    let frame = 0;
    const tick = () => {
      analyser.getByteTimeDomainData(samples);
      let sum = 0;
      for (const sample of samples) sum += ((sample - 128) / 128) ** 2;
      const level = Math.min(1, Math.sqrt(sum / samples.length) * 4);
      orb.style.setProperty('--voice-level', level.toFixed(3));
      frame = requestAnimationFrame(tick);
    };
    orb.classList.add('is-speaking');
    tick();
    return () => {
      cancelAnimationFrame(frame);
      orb.classList.remove('is-speaking');
      orb.style.removeProperty('--voice-level');
      source.disconnect();
      analyser.disconnect();
    };
  }

  /**
   * Plays the greeting on `audio` with captions and the orb following it.
   * Returns a function that undoes both.
   */
  function attach(audio, button) {
    const caption = captionFor(button);
    const orb = document.getElementById('heroFerni');
    const show = () => {
      if (caption) caption.textContent = cueAt(audio.currentTime);
    };
    audio.addEventListener('timeupdate', show);
    show();
    const unfollow = follow(audio, orb);
    return () => {
      audio.removeEventListener('timeupdate', show);
      if (caption) caption.textContent = '';
      unfollow();
    };
  }

  function init() {
    const button = document.querySelector('[data-hero-hello]');
    if (!button || !enabled(button)) return;
    button.setAttribute('aria-describedby', 'heroHelloTranscript');
    for (const type of ['pointerenter', 'focus', 'touchstart']) {
      button.addEventListener(type, warm, { once: true, passive: true });
    }
  }

  window.FerniVoiceOrb = { SRC, enabled, attach };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
