import eslint from '@eslint/js';
import tseslint from '@typescript-eslint/eslint-plugin';
import tsparser from '@typescript-eslint/parser';
import prettier from 'eslint-plugin-prettier';
import { builtinRules } from 'eslint/use-at-your-own-risk';

// NOTE: To enable import ordering rules, install eslint-plugin-import:
// npm install -D eslint-plugin-import eslint-import-resolver-typescript
// Then uncomment the import plugin configuration below

/**
 * 🏛️ Enterprise-Grade ESLint Configuration
 * 
 * Inspired by code quality standards from:
 * - Google (Gemini CLI, Angular)
 * - Anthropic (Claude)
 * - Apple (Swift-style clarity principles)
 * 
 * Goals:
 * 1. Type Safety - Catch bugs at compile time
 * 2. Clean Architecture - Enforce proper dependencies
 * 3. Maintainability - Readable, self-documenting code
 * 4. Consistency - Uniform style across codebase
 */

/**
 * `process.env.X === 'on'` (or `'true'`, either side, `!==` too): a flag read that skips flagOn,
 * so it misses the other vocabulary and the manifest default. Exported for its test
 * (src/config/__tests__/env-flag-compare-lint.test.ts).
 */
const ENV = (side) => `[${side}.object.object.name='process'][${side}.object.property.name='env']`;
export const ENV_FLAG_COMPARE = [
  `BinaryExpression[operator=/^[!=]==?$/]${ENV('left')}[right.value=/^(on|true)$/]`,
  `BinaryExpression[operator=/^[!=]==?$/]${ENV('right')}[left.value=/^(on|true)$/]`,
].map((selector) => ({
  selector,
  message:
    "Read env flags with flagOn/flagModeOf (src/config/env-flag.ts), not a raw === 'on'|'true' check.",
}));

/**
 * A hard-coded spoken line (SSML: it carries a <break>, <speed>, <emotion> or <volume> tag) whose
 * words hold an ellipsis. The voice text rules (src/agents/personas/speech-markup-notes.ts) ban
 * them because the voice says them unevenly; "So... what brings you here?" reached TTS in a
 * first-time greeting (#2063). Only words outside tags count. Exported for its test
 * (src/config/__tests__/spoken-ellipsis-lint.test.ts).
 */
const SSML_TAG = '<(break|speed|emotion|volume)\\b';
const SPOKEN_DOTS = '(^|>)[^<]*(\\.\\.\\.|…)';
export const SPOKEN_ELLIPSIS = [
  `Literal[value=/${SSML_TAG}/][value=/${SPOKEN_DOTS}/]`,
  `TemplateLiteral:has(TemplateElement[value.raw=/${SSML_TAG}/]) > TemplateElement[value.raw=/${SPOKEN_DOTS}/]`,
].map((selector) => ({
  selector,
  message:
    'No ellipsis in spoken words (speech-markup-notes.ts): end the sentence, or pause with a <break> and a comma.',
}));

/** The repo's own lint rules: each is no-restricted-syntax under its own id, one plugin object. */
const FERNI_PLUGIN = {
  rules: {
    'no-env-flag-compare': builtinRules.get('no-restricted-syntax'),
    'no-spoken-ellipsis': builtinRules.get('no-restricted-syntax'),
  },
};

export default [
  // ============================================================================
  // GLOBAL IGNORES
  // ============================================================================
  {
    ignores: [
      'dist/**',
      'node_modules/**',
      'coverage/**',
      '*.config.js',
      '*.config.mjs',
      'apps/web/**',
      'design-system/**',
      'apps/async/**',
      'apps/figma-plugin/**',
      'apps/intelligence-worker/**',
      'apps/ios-native/**',
      'apps/macos-menubar/**',
      'apps/marketing/**',
      'apps/marketplace-agents/**',
      'apps/ml-training/**',
      'apps/rust-audio/**',
      'apps/rust-perf/**',
      'apps/shared/**',
      'apps/sonata/**',
      'apps/vscode-extension/**',
      // apps/web uses its own apps/web/eslint.config.mjs (ignored at line 78)
      'apps/website/**',
      // apps/cli is linted (the deploy commands are production code); its other files are not yet.
      'marketplace-agents/**',
      'e2e/**',
      'promo/**',
      // scripts/ TypeScript is linted (see the block at the end); its JavaScript is not yet.
      'scripts/**/*.{js,mjs,cjs}',
      'brand/**',
    ],
  },

  // ============================================================================
  // TYPESCRIPT FILES - STRICT CONFIGURATION
  // ============================================================================
  {
    files: ['**/*.ts', '**/*.tsx'],
    languageOptions: {
      parser: tsparser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
        project: './tsconfig.json',
      },
      globals: {
        console: 'readonly',
        process: 'readonly',
        Buffer: 'readonly',
        __dirname: 'readonly',
        __filename: 'readonly',
        setTimeout: 'readonly',
        clearTimeout: 'readonly',
        setInterval: 'readonly',
        clearInterval: 'readonly',
        fetch: 'readonly',
        AbortSignal: 'readonly',
        URL: 'readonly',
        URLSearchParams: 'readonly',
        TextEncoder: 'readonly',
        TextDecoder: 'readonly',
        NodeJS: 'readonly',
        require: 'readonly',
        global: 'readonly',
        performance: 'readonly',
        // Browser globals for frontend
        document: 'readonly',
        window: 'readonly',
        HTMLElement: 'readonly',
        Event: 'readonly',
        CustomEvent: 'readonly',
        requestAnimationFrame: 'readonly',
        cancelAnimationFrame: 'readonly',
        localStorage: 'readonly',
        sessionStorage: 'readonly',
        navigator: 'readonly',
        MediaRecorder: 'readonly',
        AudioContext: 'readonly',
        WebSocket: 'readonly',
        // Firebase/Firestore types
        FirebaseFirestore: 'readonly',
        // Node.js 17+ globals
        structuredClone: 'readonly',
        AbortController: 'readonly',
        crypto: 'readonly',
        Response: 'readonly',
        RequestInit: 'readonly',
      },
    },
    plugins: {
      '@typescript-eslint': tseslint,
      'prettier': prettier,
      // 'import': importPlugin, // Uncomment after installing eslint-plugin-import
    },
    rules: {
      // ========================================================================
      // BASE RULES
      // ========================================================================
      ...eslint.configs.recommended.rules,
      ...tseslint.configs['recommended'].rules,
      ...tseslint.configs['stylistic'].rules,
      'prettier/prettier': 'warn',

      // ========================================================================
      // 🔒 TYPE SAFETY (Google/Anthropic Style)
      // These rules catch bugs before they happen
      // ========================================================================
      
      // Require explicit return types for better API contracts
      '@typescript-eslint/explicit-function-return-type': ['warn', {
        allowExpressions: true,
        allowTypedFunctionExpressions: true,
        allowHigherOrderFunctions: true,
        allowDirectConstAssertionInArrowFunctions: true,
      }],
      
      // Explicit module boundary types (public API clarity)
      '@typescript-eslint/explicit-module-boundary-types': ['warn', {
        allowArgumentsExplicitlyTypedAsAny: false,
        allowDirectConstAssertionInArrowFunctions: true,
        allowHigherOrderFunctions: true,
        allowTypedFunctionExpressions: true,
      }],
      
      // Strict any usage - prefer unknown for safety
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unsafe-assignment': 'warn',
      '@typescript-eslint/no-unsafe-member-access': 'warn',
      '@typescript-eslint/no-unsafe-call': 'warn',
      '@typescript-eslint/no-unsafe-return': 'warn',
      '@typescript-eslint/no-unsafe-argument': 'warn',
      
      // Prevent runtime type errors
      '@typescript-eslint/no-non-null-assertion': 'warn',
      '@typescript-eslint/strict-boolean-expressions': ['warn', {
        allowString: true,
        allowNumber: true,
        allowNullableObject: true,
        allowNullableBoolean: true,
        allowNullableString: true,
        allowNullableNumber: false,
        allowAny: false,
      }],
      
      // Async/await safety
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': ['error', { checksConditionals: true }],
      '@typescript-eslint/await-thenable': 'error',
      '@typescript-eslint/require-await': 'warn',
      '@typescript-eslint/promise-function-async': 'warn',

      // The agent runs as plain Node ESM, where a bare require() throws ReferenceError
      // (guarded by src/utils/__tests__/no-bare-require.test.ts). Use import,
      // await import(), or createRequire for CJS-only JSON or packages.
      '@typescript-eslint/no-require-imports': 'error',

      // Type assertion safety (warn instead of error for flexibility)
      '@typescript-eslint/consistent-type-assertions': ['warn', {
        assertionStyle: 'as',
        objectLiteralTypeAssertions: 'allow-as-parameter',
      }],
      
      // Unused variables (allow underscore prefix for intentionally unused)
      '@typescript-eslint/no-unused-vars': ['warn', {
        argsIgnorePattern: '^_',
        varsIgnorePattern: '^_',
        caughtErrorsIgnorePattern: '^_',
      }],

      // ========================================================================
      // 🏗️ CLEAN ARCHITECTURE & CODE QUALITY
      // ========================================================================
      
      // Consistent type imports/exports (tree-shaking friendly)
      '@typescript-eslint/consistent-type-imports': ['error', {
        prefer: 'type-imports',
        disallowTypeAnnotations: false,
        fixStyle: 'separate-type-imports',
      }],
      '@typescript-eslint/consistent-type-exports': ['error', {
        fixMixedExportsWithInlineTypeSpecifier: true,
      }],
      
      // Naming conventions (Google style)
      '@typescript-eslint/naming-convention': [
        'warn',
        // Variables: camelCase or UPPER_CASE for constants
        {
          selector: 'variable',
          format: ['camelCase', 'UPPER_CASE', 'PascalCase'],
          leadingUnderscore: 'allow',
        },
        // Functions: camelCase
        {
          selector: 'function',
          format: ['camelCase', 'PascalCase'],
        },
        // Types, interfaces, enums: PascalCase
        {
          selector: 'typeLike',
          format: ['PascalCase'],
        },
        // Interface names should NOT have I prefix (modern style)
        {
          selector: 'interface',
          format: ['PascalCase'],
          custom: {
            regex: '^I[A-Z]',
            match: false,
          },
        },
        // Enum members: PascalCase or UPPER_CASE
        {
          selector: 'enumMember',
          format: ['PascalCase', 'UPPER_CASE'],
        },
        // Private members: camelCase with optional underscore
        {
          selector: 'memberLike',
          modifiers: ['private'],
          format: ['camelCase'],
          leadingUnderscore: 'allow',
        },
      ],
      
      // Prefer interfaces over types for object shapes (better error messages)
      '@typescript-eslint/consistent-type-definitions': ['warn', 'interface'],
      
      // Array type consistency
      '@typescript-eslint/array-type': ['warn', { default: 'array-simple' }],
      
      // Method signature style
      '@typescript-eslint/method-signature-style': ['warn', 'property'],

      // ========================================================================
      // 📏 CODE SIZE LIMITS (Prevent God Objects)
      // ========================================================================
      
      'max-lines': ['warn', {
        max: 500,
        skipBlankLines: true,
        skipComments: true,
      }],
      'max-lines-per-function': ['warn', {
        max: 80,
        skipBlankLines: true,
        skipComments: true,
        IIFEs: true,
      }],
      'max-depth': ['warn', 4],
      'max-nested-callbacks': ['warn', 3],
      'max-params': ['warn', 5],
      'complexity': ['warn', 15],

      // ========================================================================
      // 🎯 IMPORT ORGANIZATION (Clean Dependencies)
      // Uncomment after: npm install -D eslint-plugin-import eslint-import-resolver-typescript
      // ========================================================================
      
      // 'import/order': ['warn', {
      //   'groups': [
      //     'builtin',
      //     'external',
      //     'internal',
      //     ['parent', 'sibling'],
      //     'index',
      //     'type',
      //   ],
      //   'newlines-between': 'always',
      //   'alphabetize': {
      //     order: 'asc',
      //     caseInsensitive: true,
      //   },
      // }],
      // 'import/no-duplicates': 'error',
      // 'import/no-cycle': ['warn', { maxDepth: 3 }],
      // 'import/no-self-import': 'error',
      // Separate `import type` lines are what consistent-type-imports' fixer writes.
      'no-duplicate-imports': ['error', { allowSeparateTypeImports: true }],
      
      // ========================================================================
      // 🚫 BANNED PATTERNS & ANTI-PATTERNS
      // ========================================================================
      
      'no-console': 'off', // Allow for voice agent logging
      'no-debugger': 'error',
      'no-var': 'error',
      'prefer-const': 'error',
      'no-throw-literal': 'error',
      'prefer-promise-reject-errors': 'error',
      
      // Prevent common mistakes
      'no-return-await': 'error',
      'no-await-in-loop': 'warn',
      'no-promise-executor-return': 'error',
      'require-atomic-updates': 'warn',
      
      // Object/array best practices
      'prefer-object-spread': 'error',
      'prefer-destructuring': ['warn', {
        array: false,
        object: true,
      }],
      
      // String best practices
      'prefer-template': 'warn',
      'no-useless-concat': 'error',
      
      // Comparison safety
      'eqeqeq': ['error', 'always', { null: 'ignore' }],
      'no-eq-null': 'off',
      
      // Allow empty functions/blocks (often intentional, e.g., no-op handlers)
      '@typescript-eslint/no-empty-function': 'off',
      'no-empty': ['warn', { allowEmptyCatch: true }],
      
      // Escape characters in strings (too strict for SSML patterns)
      'no-useless-escape': 'warn',
      
      // ========================================================================
      // 🔧 CUSTOM PROJECT RULES
      // ========================================================================
      
      // Prevent unsafe LiveKit logger usage (warn only - many legacy patterns exist)
      'no-restricted-syntax': [
        'warn',
        {
          selector: "VariableDeclarator[init.type='ArrowFunctionExpression'][init.body.type='CallExpression'][init.body.callee.name='log']",
          message: '❌ Unsafe logger pattern! Use `import { getLogger } from "utils/safe-logger.js"` instead.',
        },
        // Note: Removed direct log() and magic number rules - too noisy for legacy code
      ],
      
      // Restrict certain imports (architectural boundaries)
      'no-restricted-imports': ['warn', {
        patterns: [
          {
            group: ['../**/services/*'],
            message: 'Avoid deep relative imports to services. Use absolute imports.',
          },
        ],
      }],

      // ========================================================================
      // 🏗️ SERVICES LAYER BOUNDARIES (DDD Refactor)
      // Services (L60) must not import from Application layer (L100)
      // ========================================================================
      // NOTE: Domain layer imports (L70) are allowed via ALLOWED_EXCEPTIONS
      // in the architecture validator. Use adapter interfaces for new code.

      // ========================================================================
      // 🚀 PERFORMANCE PATTERNS (from PERFORMANCE-AUDIT-DEC-2024.md)
      // ========================================================================

      // Warn on raw setInterval (should use registerInterval from utils/interval-manager.js)
      // This prevents memory leaks from untracked intervals
      'no-restricted-globals': ['warn', {
        name: 'setInterval',
        message: '⏱️ Use registerInterval() from utils/interval-manager.js instead of raw setInterval. This prevents memory leaks.',
      }],
    },
  },

  // ============================================================================
  // TEST FILES - RELAXED RULES
  // These rules are disabled for tests as they don't need strict type checking
  // Type-aware rules must be disabled when project: null is set
  // ============================================================================
  {
    files: ['**/*.test.ts', '**/*.spec.ts', '**/tests/**/*.ts'],
    languageOptions: {
      parserOptions: {
        project: null, // Disable type-aware linting for tests
      },
    },
    rules: {
      // Type-aware rules (require parserOptions.project)
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unsafe-return': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-floating-promises': 'off',
      '@typescript-eslint/no-misused-promises': 'off',
      '@typescript-eslint/await-thenable': 'off',
      '@typescript-eslint/require-await': 'off',
      '@typescript-eslint/promise-function-async': 'off',
      '@typescript-eslint/strict-boolean-expressions': 'off',
      '@typescript-eslint/consistent-type-exports': 'off',
      '@typescript-eslint/consistent-type-imports': 'off',
      '@typescript-eslint/naming-convention': 'off',
      '@typescript-eslint/explicit-function-return-type': 'off',
      '@typescript-eslint/explicit-module-boundary-types': 'off',
      // Size limits don't apply to tests
      'max-lines': 'off',
      'max-lines-per-function': 'off',
      'max-depth': 'off',
      'max-nested-callbacks': 'off',
      'complexity': 'off',
    },
  },

  // ============================================================================
  // FRONTEND FILES - ADJUSTED RULES
  // ============================================================================
  {
    files: ['apps/web/**/*.ts'],
    rules: {
      // Frontend often needs DOM manipulation with any-like patterns
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      // Event handlers don't always need explicit returns
      '@typescript-eslint/explicit-function-return-type': 'off',
    },
  },

  // ============================================================================
  // UI FILES - DESIGN SYSTEM ENFORCEMENT
  // Prevent hardcoded CSS values that should use design tokens
  // ============================================================================
  {
    files: ['apps/web/src/ui/**/*.ts'],
    rules: {
      'no-restricted-syntax': [
        'warn',
        // ❌ Prevent hardcoded hex colors (should use CSS variables)
        {
          selector: "Literal[value=/^#[0-9a-fA-F]{3,8}$/]",
          message: '🎨 Hardcoded hex color! Use CSS variable: var(--color-*) or var(--persona-*). See FERNI-BRAND-GUIDELINES.md',
        },
        // ❌ Prevent hardcoded rgba() in template literals (in CSS strings)
        {
          selector: "TemplateLiteral[quasis.0.value.raw=/rgba\\s*\\(/]",
          message: '🎨 Hardcoded rgba() color! Use CSS variable: var(--backdrop-*), var(--persona-tint), or var(--color-border-subtle). See tokens.css',
        },
        // ❌ Prevent hardcoded font-family strings
        {
          selector: "Literal[value=/font-family:\\s*['\"][^v]/]",
          message: '📝 Hardcoded font-family! Use CSS variable: var(--font-body) or var(--font-display). See tokens.css',
        },
        // ❌ Prevent hardcoded blur values
        {
          selector: "Literal[value=/backdrop-filter:\\s*blur\\([0-9]+px\\)/]",
          message: '💨 Hardcoded blur value! Use CSS variable: var(--glass-blur-subtle) or var(--glass-blur-heavy). See tokens.css',
        },
        // ❌ Prevent hardcoded transition durations (should use DURATION constants)
        {
          selector: "Literal[value=/transition.*[0-9]{3,4}ms/]",
          message: '⏱️ Hardcoded duration! Import { DURATION } from animation-constants.js and use DURATION.SLOW, DURATION.NORMAL, etc.',
        },
        // ❌ Prevent hardcoded box-shadow with rgba
        {
          selector: "Literal[value=/box-shadow:.*rgba/]",
          message: '🌫️ Hardcoded box-shadow! Use CSS variable: var(--shadow-sm), var(--shadow-md), var(--shadow-lg), etc. See tokens.css',
        },
        // ============================================================================
        // 🌍 i18n ENFORCEMENT - Prevent hardcoded user-facing strings
        // ============================================================================
        // ❌ Prevent hardcoded toast messages (should use t())
        {
          selector: "CallExpression[callee.object.name='toast'][callee.property.name=/^(success|error|info|warning)$/][arguments.0.type='Literal']",
          message: "🌍 Hardcoded toast message! Use t('toasts.yourKey') instead. Add key to apps/web/src/i18n/locales/en-US.json",
        },
        // ❌ Prevent hardcoded textContent assignments (common pattern)
        {
          selector: "AssignmentExpression[left.property.name='textContent'][right.type='Literal'][right.value=/^[A-Z][a-z]/]",
          message: "🌍 Hardcoded textContent! Use t('yourKey') instead for user-facing text.",
        },
      ],
    },
  },

  // ============================================================================
  // UI FILES - i18n ENFORCEMENT (Stricter rules for new files)
  // Skip existing files with many violations, but enforce on new code
  // ============================================================================
  {
    files: ['apps/web/src/ui/**/*.ts'],
    ignores: [
      // Legacy files with many hardcoded strings - fix these separately
      'apps/web/src/ui/dev-panel.ui.ts',
      'apps/web/src/ui/smart-home-settings.ui.ts',
      'apps/web/src/ui/marketplace.ui.ts',
      'apps/web/src/ui/custom-agent-editor.ui.ts',
      'apps/web/src/ui/evalops-dashboard.ui.ts',
    ],
    rules: {
      // These will be warnings for now, can be upgraded to errors after cleanup
    },
  },

  // ============================================================================
  // SERVICES LAYER - ARCHITECTURE BOUNDARIES (DDD Refactor)
  // Services (L60) must not import from Application layer (L100)
  // ============================================================================
  {
    files: ['src/services/**/*.ts'],
    ignores: ['src/services/**/*.test.ts', 'src/services/**/*.spec.ts', 'src/services/**/__tests__/**'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          {
            group: ['../agents/*', '../agents/**'],
            message: '🏗️ Services (L60) cannot import from agents/ (L100). Use dependency injection or adapter interfaces from core/adapters.ts.',
          },
          {
            group: ['../api/*', '../api/**'],
            message: '🏗️ Services (L60) cannot import from api/ (L100). Use dependency injection or adapter interfaces from core/adapters.ts.',
          },
        ],
      }],
    },
  },

  // ============================================================================
  // HTTP HANDLERS - UNAWAITED PROMISES ARE AUTH HOLES
  // `const auth = requireAdmin(req, res); if (!auth) return;` never returns: a
  // Promise is always truthy, so the handler ran unauthenticated (PR #295, 11
  // sites). Last in the file so no later block can relax it for route code.
  // `pnpm lint` must list these globs: an unquoted src/**/*.ts in an npm script
  // is expanded by sh, where ** means *, and never reached src/api/v1/admin/.
  // ============================================================================
  {
    files: ['src/api/**/*.ts', 'src/servers/**/*.ts'],
    ignores: ['**/*.test.ts', '**/*.spec.ts', '**/tests/**/*.ts'],
    languageOptions: {
      parserOptions: {
        project: './tsconfig.json',
      },
    },
    rules: {
      '@typescript-eslint/no-misused-promises': ['error', { checksConditionals: true }],
      '@typescript-eslint/no-floating-promises': 'error',
    },
  },

  // ============================================================================
  // ENV FLAGS ARE READ IN ONE PLACE (code-health 2026-10-23, G7)
  // no-restricted-syntax under its own id, so it can be an error while the logger
  // selectors above stay warnings. Only env-flag.ts (flagOn itself) is exempt. The 112 existing
  // sites are in eslint-suppressions.json (ESLint bulk suppressions): a new one fails, and the
  // lint-coverage ratchet fails until a fixed one is pruned (`npx eslint --prune-suppressions <file>`).
  // ============================================================================
  {
    files: ['src/**/*.ts'],
    ignores: ['src/config/env-flag.ts', '**/*.test.ts', '**/*.spec.ts', '**/__tests__/**', 'src/tests/**'],
    plugins: { ferni: FERNI_PLUGIN },
    rules: {
      'ferni/no-env-flag-compare': ['error', ...ENV_FLAG_COMPARE],
    },
  },

  // ============================================================================
  // NO ELLIPSIS IN HARD-CODED SPOKEN LINES (#2063)
  // The sites that existed when the rule landed are in eslint-suppressions.json: a new one fails,
  // and a fixed one is pruned with `npx eslint --prune-suppressions <file>`.
  // ============================================================================
  {
    files: ['src/**/*.ts'],
    ignores: ['**/*.test.ts', '**/*.spec.ts', '**/__tests__/**', 'src/tests/**'],
    plugins: { ferni: FERNI_PLUGIN },
    rules: {
      'ferni/no-spoken-ellipsis': ['error', ...SPOKEN_ELLIPSIS],
    },
  },

  // apps/cli: typed linting against the CLI's own tsconfig (the root tsconfig only covers src/).
  // Test files keep project: null from the test block above.
  {
    files: ['apps/cli/src/**/*.ts'],
    ignores: ['**/*.test.ts', '**/*.spec.ts', '**/tests/**/*.ts'],
    languageOptions: {
      parserOptions: {
        project: './apps/cli/tsconfig.json',
      },
    },
  },

  // scripts/: typed linting against tsconfig.scripts.json (the root tsconfig only covers src/).
  // Until 2026-11 scripts/** was ignored outright, so lint on it passed whatever it held. The
  // lint-coverage ratchet holds each file to its baseline error count; a new error fails.
  {
    files: ['scripts/**/*.ts', 'scripts/**/*.mts'],
    ignores: ['**/*.test.ts', '**/*.spec.ts', '**/tests/**/*.ts'],
    languageOptions: {
      parserOptions: {
        project: './tsconfig.scripts.json',
      },
    },
  },
];
