export const SETTINGS_THEME_STYLES_2 = `
      @media (max-width: 480px) {
        .settings-trigger {
          top: calc(var(--ma-breath, 13px) + env(safe-area-inset-top, 0px));
          right: calc(var(--ma-breath, 13px) + env(safe-area-inset-right, 0px));
          width: 40px;
          height: 40px;
        }

        .settings-menu__card {
          width: 100%;
          max-width: none;
          border-left: none;
          border-radius: 0;
          height: 100vh;
          height: 100dvh;
        }

        .settings-menu__nav {
          -webkit-overflow-scrolling: touch;
          overscroll-behavior: contain;
          padding-bottom: calc(var(--space-6, 24px) + env(safe-area-inset-bottom, 0));
          padding-left: env(safe-area-inset-left, 0);
          padding-right: env(safe-area-inset-right, 0);
        }

        .settings-menu__header {
          padding: var(--space-4, 16px);
          padding-top: calc(var(--space-4, 16px) + env(safe-area-inset-top, 0));
          padding-left: calc(var(--space-4, 16px) + env(safe-area-inset-left, 0));
          padding-right: calc(var(--space-4, 16px) + env(safe-area-inset-right, 0));
        }

        .settings-menu__section {
          padding: 0 calc(var(--space-4, 16px) + env(safe-area-inset-left, 0));
          padding-right: calc(var(--space-4, 16px) + env(safe-area-inset-right, 0));
        }

        .settings-menu__item {
          min-height: 48px;
          -webkit-tap-highlight-color: transparent;
        }

        .settings-menu__close {
          margin-top: 0;
        }

        .settings-menu__language-list-inner {
          max-height: 300px;
          overflow-y: auto;
        }
      }

      @media (min-width: 390px) and (max-width: 430px) {
        .settings-menu__card {
          width: 100%;
          max-width: none;
        }
      }

      @supports (-webkit-touch-callout: none) {
        @media (max-width: 480px) {
          .settings-menu__card {
            height: -webkit-fill-available;
          }

          .settings-menu__nav {
            -webkit-overflow-scrolling: touch;
          }
        }
      }

      @media (prefers-reduced-motion: reduce) {
        .settings-menu__backdrop,
        .settings-menu__card {
          transition: none !important;
        }

        .settings-menu--visible .settings-menu__card {
          transform: translateX(0);
        }
      }
  `;
