import { DURATION } from '../visualizations/utils/dom.js';
import { STORY_ROW_STYLES } from '../your-story-layout.js';

export const YOUR_STORY_CORE_STYLES = `${STORY_ROW_STYLES}
      .your-story {
        position: fixed;
        inset: 0;
        z-index: var(--z-modal);
        display: flex;
        align-items: center;
        justify-content: center;
        opacity: 0;
        visibility: hidden;
        transition: opacity ${DURATION.SLOW}ms cubic-bezier(0.4, 0, 0.2, 1);
      }

      .your-story--visible {
        opacity: 1;
        visibility: visible;
      }

      .your-story__backdrop {
        position: absolute;
        inset: 0;
        background: rgba(44, 37, 32, 0.75);
      }

      .your-story__card {
        position: relative;
        width: min(95%, 52rem);
        max-height: 90vh;
        background: var(--color-bg-elevated, #ffffff);
        border-radius: var(--radius-2xl, 1.5rem);
        box-shadow: var(--shadow-2xl, 0 25px 50px -12px rgba(0, 0, 0, 0.15));
        overflow: hidden;
        transform: translateY(1.25rem) scale(0.96);
        opacity: 0;
        transition:
          transform ${DURATION.MODERATE}ms cubic-bezier(0.34, 1.56, 0.64, 1),
          opacity ${DURATION.SLOW}ms cubic-bezier(0.4, 0, 0.2, 1);
      }

      .your-story--visible .your-story__card {
        transform: translateY(0) scale(1);
        opacity: 1;
      }

      .your-story__card::before {
        content: '';
        position: absolute;
        top: 0;
        left: 0;
        right: 0;
        height: 120px;
        background: linear-gradient(180deg, rgba(255, 255, 255, 0.08) 0%, transparent 100%);
        pointer-events: none;
        border-radius: var(--radius-2xl, 1.5rem) var(--radius-2xl, 1.5rem) 0 0;
      }

      .your-story__content {
        position: relative;
        max-height: 90vh;
        overflow-y: auto;
        overflow-x: hidden;
        padding: clamp(1.5rem, 5vw, 3.4rem);
        scroll-behavior: smooth;
        -webkit-overflow-scrolling: touch;
      }

      .your-story__content::-webkit-scrollbar { width: 6px; }
      .your-story__content::-webkit-scrollbar-track { background: transparent; }
      .your-story__content::-webkit-scrollbar-thumb {
        background: var(--color-border-subtle, #e5e2de);
        border-radius: 3px;
      }
      .your-story__content::-webkit-scrollbar-thumb:hover {
        background: var(--color-border-medium, #d0ccc6);
      }

      .your-story__header {
        margin-bottom: 2.125rem;
        animation: your-story-slide-up 500ms cubic-bezier(0.16, 1, 0.3, 1) forwards;
      }

      .your-story__header-top {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        gap: 1rem;
        margin-bottom: 1.3125rem;
      }

      .your-story__title {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: clamp(1.5rem, 4vw, 2.25rem);
        font-weight: 700;
        line-height: 1.15;
        letter-spacing: -0.015em;
        color: var(--color-text-primary, #2C2520);
        margin: 0;
      }

      .your-story__subtitle {
        font-family: var(--font-body, 'Inter', sans-serif);
        font-size: 0.8125rem;
        line-height: 1.5;
        color: var(--color-text-secondary, #5c544a);
        margin: 0.5rem 0 0;
        opacity: 0.9;
      }

      .your-story__close {
        flex-shrink: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        width: 2.5rem;
        height: 2.5rem;
        background: transparent;
        border: none;
        padding: 0;
        cursor: pointer;
        color: var(--color-text-muted, #8a8279);
        border-radius: var(--radius-lg, 1rem);
        transition:
          background 150ms cubic-bezier(0.4, 0, 0.2, 1),
          color 150ms cubic-bezier(0.4, 0, 0.2, 1),
          transform 80ms cubic-bezier(0.38, -0.4, 0.88, 0.65);
      }

      .your-story__close:hover {
        background: var(--color-bg-tertiary, #f5f3f0);
        color: var(--color-text-secondary, #5c544a);
        transform: scale(0.98);
      }

      .your-story__close:hover svg { transform: rotate(90deg); }
      .your-story__close svg {
        width: 1.25rem;
        height: 1.25rem;
        transition: transform 300ms cubic-bezier(0.34, 1.56, 0.64, 1);
      }
      .your-story__close:active { transform: scale(0.94); }
      .your-story__close:focus-visible {
        outline: 2px solid var(--color-accent, #3D5A45);
        outline-offset: 2px;
      }

      .your-story__stats {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 0.8125rem;
        margin-bottom: 1.3125rem;
        animation: your-story-fade-in 400ms cubic-bezier(0.4, 0, 0.2, 1) 100ms both;
      }

      @media (max-width: 479px) {
        .your-story__stats { grid-template-columns: 1fr 1fr; }
        .your-story__stat:last-child { grid-column: span 2; }
      }

      .your-story__stat {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 0.375rem;
        padding: 0.8125rem;
        font-family: var(--font-body, 'Inter', sans-serif);
        background: var(--color-background-elevated);
        border: 1px solid var(--color-border-subtle);
        border-radius: var(--radius-lg, 1rem);
        box-shadow: var(--shadow-sm, 0 2px 12px rgba(0, 0, 0, 0.04));
        transition:
          transform 200ms cubic-bezier(0.34, 1.56, 0.64, 1),
          box-shadow 200ms cubic-bezier(0.4, 0, 0.2, 1);
      }

      .your-story__stat:hover {
        transform: translateY(-2px) scale(1.02);
        box-shadow: var(--shadow-md, 0 4px 20px rgba(0, 0, 0, 0.08));
      }

      .your-story__stat:hover svg { transform: scale(1.15) rotate(-5deg); }
      .your-story__stat:focus-visible {
        outline: 2px solid var(--color-accent, #3D5A45);
        outline-offset: 2px;
      }

      .your-story__stat svg {
        width: 1.25rem;
        height: 1.25rem;
        color: var(--color-accent, #3D5A45);
        opacity: 0.9;
        transition: transform 300ms cubic-bezier(0.34, 1.56, 0.64, 1);
      }

      .your-story__stat-value {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: 1.5rem;
        font-weight: 700;
        line-height: 1;
        color: var(--color-text-primary, #2C2520);
        letter-spacing: -0.02em;
      }

      .your-story__stat-label {
        font-size: 0.6875rem;
        font-weight: 500;
        color: var(--color-text-muted, #8a8279);
        text-transform: uppercase;
        letter-spacing: 0.04em;
      }

      .your-story__stage {
        position: relative;
        background: linear-gradient(
          135deg,
          var(--color-bg-tertiary, #f9f8f6) 0%,
          var(--color-bg-elevated, #fffdfb) 100%
        );
        border: 1px solid var(--color-border-subtle, rgba(44, 37, 32, 0.05));
        padding: 1rem 1.3125rem;
        border-radius: var(--radius-xl, 1.25rem);
        margin-bottom: 1.3125rem;
        animation: your-story-fade-in 400ms cubic-bezier(0.4, 0, 0.2, 1) 150ms both;
        box-shadow: var(--shadow-sm, 0 2px 8px rgba(0, 0, 0, 0.03));
        transition:
          box-shadow 200ms cubic-bezier(0.2, 0, 0.2, 1),
          transform 200ms cubic-bezier(0.2, 0, 0.2, 1);
      }

      .your-story__stage:hover {
        box-shadow: var(--shadow-md, 0 4px 16px rgba(0, 0, 0, 0.05));
        transform: translateY(-1px);
      }

      .your-story__stage-info {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        gap: 1rem;
        margin-bottom: 0.625rem;
      }`;
