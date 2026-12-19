/**
 * The slide-in mobile menu (#mobileMenu, opened by #mobileMenuToggle).
 *
 * One handler for every layout that has this menu. Four layouts used to carry
 * their own copy, and none of them took the closed menu out of the tab order,
 * so desktop keyboard users tabbed through seven invisible links. Closed, the
 * menu is inert. Open, focus moves into it, Escape closes it, and focus goes
 * back to the button that opened it.
 */
(function () {
  'use strict';

  const toggle = document.getElementById('mobileMenuToggle');
  const menu = document.getElementById('mobileMenu');
  if (!toggle || !menu) return;

  const closeButton = menu.querySelector('.mobile-menu__close');

  toggle.setAttribute('aria-controls', 'mobileMenu');
  toggle.setAttribute('aria-expanded', 'false');
  menu.inert = true;

  function open() {
    menu.inert = false;
    menu.classList.add('is-open');
    toggle.setAttribute('aria-expanded', 'true');
    toggle.setAttribute('aria-label', 'Close menu');
    document.body.style.overflow = 'hidden';
    const first = closeButton || menu.querySelector('a, button');
    if (first) first.focus();
  }

  function close(returnFocus) {
    if (!menu.classList.contains('is-open')) return;
    menu.classList.remove('is-open');
    menu.inert = true;
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-label', 'Open menu');
    document.body.style.overflow = '';
    if (returnFocus) toggle.focus();
  }

  toggle.addEventListener('click', () => {
    if (menu.classList.contains('is-open')) close(true);
    else open();
  });
  if (closeButton) closeButton.addEventListener('click', () => close(true));
  menu.querySelectorAll('a').forEach((link) => link.addEventListener('click', () => close(false)));
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') close(true);
  });
})();
