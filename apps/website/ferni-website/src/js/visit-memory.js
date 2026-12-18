/**
 * Visit memory: the one place ferni.ai counts a visitor's visits.
 *
 * Several scripts used to add one to `ferni_visit_count` on every page load,
 * so a first-time visitor read as "returning" after a single page and the
 * final CTA told them "We started a conversation". Now a visit is counted
 * once per browser session, and only after the visitor accepts cookies.
 * Every other script reads the count through `window.FerniVisits`.
 */
(function () {
  'use strict';

  const COUNT_KEY = 'ferni_visit_count';
  const SESSION_KEY = 'ferni_visit_counted';

  function consented() {
    try {
      return localStorage.getItem('ferni_cookies') === 'accepted';
    } catch (e) {
      return false;
    }
  }

  function storedCount() {
    try {
      return parseInt(localStorage.getItem(COUNT_KEY) || '0', 10) || 0;
    } catch (e) {
      return 0;
    }
  }

  /** Visits including this one. Before consent, nothing is stored and every visit is the first. */
  function count() {
    if (!consented()) return 1;
    try {
      if (sessionStorage.getItem(SESSION_KEY) !== '1') {
        localStorage.setItem(COUNT_KEY, String(storedCount() + 1));
        sessionStorage.setItem(SESSION_KEY, '1');
      }
    } catch (e) {
      return 1;
    }
    return Math.max(storedCount(), 1);
  }

  window.FerniVisits = {
    count,
    isReturning: () => count() > 1,
  };
})();
