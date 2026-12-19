/**
 * SOTA Interactive Studio on ferni.ai:
 * 1. Subtle Luxo eye gaze tracking & audio-reactive pulse on #heroFerni.
 * 2. One-tap specialist voice audition buttons on #team cards (Cartesia TTS, no visitor ID).
 * 3. Client-side interactive "What Ferni Remembers" forget/restore example chips.
 *
 * @module sota-showcase
 */
(function () {
  'use strict';

  const TTS_ENDPOINT = 'https://app.ferni.ai/api/landing/tts';
  const SILENCE =
    'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAESsAACJWAAACABAAZGF0YQAAAAA=';
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function initHeroPresence() {
    const heroFerni = document.getElementById('heroFerni');
    if (!heroFerni) return;

    if (reducedMotion) {
      heroFerni.classList.remove('is-speaking');
      return;
    }

    const helloBtn = document.querySelector('[data-hero-hello]');
    if (helloBtn) {
      const syncSpeaking = () => {
        heroFerni.classList.toggle('is-speaking', helloBtn.dataset.state === 'playing');
      };
      new MutationObserver(syncSpeaking).observe(helloBtn, {
        attributes: true,
        attributeFilter: ['data-state'],
      });
      syncSpeaking();
    }

    const eyes = heroFerni.querySelector('.eyes-group');
    if (!eyes) return;
    document.addEventListener(
      'pointermove',
      (event) => {
        const rect = heroFerni.getBoundingClientRect();
        if (rect.bottom < 0 || rect.top > window.innerHeight) return;
        const dx = Math.max(-1, Math.min(1, (event.clientX - (rect.left + rect.width / 2)) / 360));
        const dy = Math.max(-1, Math.min(1, (event.clientY - (rect.top + rect.height / 2)) / 360));
        eyes.style.transform = `translate(${(dx * 2.8).toFixed(2)}px, ${(dy * 2.2).toFixed(2)}px)`;
      },
      { passive: true }
    );
  }

  function initTeamAuditions() {
    const buttons = Array.from(document.querySelectorAll('[data-voice-audition]'));
    if (!buttons.length) return;

    const cache = new Map();
    let activeAudio = null;
    let activeBtn = null;

    function resetBtn(btn, state) {
      if (!btn) return;
      const name = btn.dataset.personaName || 'voice';
      const label = btn.querySelector('[data-audition-label]');
      btn.dataset.state = state;
      btn.setAttribute('aria-pressed', state === 'playing' ? 'true' : 'false');
      if (!label) return;
      if (state === 'loading') label.textContent = 'Loading...';
      else if (state === 'playing') label.textContent = `Stop ${name}`;
      else if (state === 'failed') label.textContent = "Couldn't play";
      else label.textContent = `Hear ${name}`;
    }

    function stopCurrent() {
      if (activeAudio) {
        activeAudio.pause();
        activeAudio = null;
      }
      if (activeBtn) {
        resetBtn(activeBtn, 'idle');
        activeBtn = null;
      }
    }

    async function playSample(btn) {
      const personaId = btn.dataset.voiceAudition;
      const text = btn.dataset.sampleText || '';
      if (!personaId || !text) return;

      if (activeBtn === btn && btn.dataset.state === 'playing') {
        stopCurrent();
        return;
      }
      stopCurrent();

      activeBtn = btn;
      resetBtn(btn, 'loading');
      const el = new Audio(SILENCE);
      activeAudio = el;
      el.play().catch((err) => {
        // The unlock is best effort; the real play() below reports a failure.
        // eslint-disable-next-line no-console -- report in the browser console
        console.debug('[sota-showcase] audio unlock refused', err);
      });

      try {
        let url = cache.get(personaId);
        if (!url) {
          const res = await fetch(TTS_ENDPOINT, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ personaId, text }),
          });
          if (!res.ok) throw new Error(`TTS ${res.status}`);
          url = URL.createObjectURL(await res.blob());
          cache.set(personaId, url);
        }
        if (activeBtn !== btn) return;
        el.src = url;
        el.addEventListener('ended', () => {
          if (activeBtn === btn) stopCurrent();
        });
        resetBtn(btn, 'playing');
        await el.play();
      } catch (err) {
        // eslint-disable-next-line no-console -- report failures in the browser console
        console.debug('[sota-showcase] voice audition playback failed', err);
        if (activeBtn === btn) {
          activeAudio = null;
          activeBtn = null;
          resetBtn(btn, 'failed');
        }
      }
    }

    buttons.forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.state !== 'loading') playSample(btn);
      });
    });
  }

  function initMemoryControl() {
    const chips = Array.from(document.querySelectorAll('[data-memory-chip]'));
    const status = document.querySelector('[data-memory-status]');
    const restore = document.querySelector('[data-memory-restore]');
    if (!chips.length) return;

    function render() {
      const forgotten = chips.filter((c) => c.getAttribute('aria-pressed') === 'true').length;
      const kept = chips.length - forgotten;
      if (status) {
        status.textContent = `${kept} of ${chips.length} example memories kept. Tap any memory to forget or restore it.`;
      }
      if (restore) restore.hidden = forgotten === 0;
    }

    chips.forEach((chip) => {
      chip.addEventListener('click', () => {
        const next = chip.getAttribute('aria-pressed') !== 'true';
        chip.setAttribute('aria-pressed', next ? 'true' : 'false');
        render();
      });
    });

    if (restore) {
      restore.addEventListener('click', () => {
        chips.forEach((c) => c.setAttribute('aria-pressed', 'false'));
        render();
      });
    }
    render();
  }

  function init() {
    initHeroPresence();
    initTeamAuditions();
    initMemoryControl();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
