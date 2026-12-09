export const YOUR_STORY_VIZ_STYLES_2 = `
      @media (min-width: 1024px) {
        .your-story .viz-header h3 { font-size: 1rem; }
        .your-story .mobile-card { padding: 1rem 1.25rem; }
        .your-story .mobile-card:hover { transform: translateY(-2px); }
      }

      @media (prefers-reduced-motion: reduce) {
        .your-story .mobile-card,
        .your-story .mobile-card:hover {
          transform: none;
          transition: box-shadow 150ms linear;
        }

        .your-story [style*="grid"][style*="7"] > div,
        .your-story [style*="grid"][style*="7"] > div:hover {
          transform: none;
        }
      }
  `;
