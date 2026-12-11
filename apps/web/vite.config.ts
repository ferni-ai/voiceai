import { existsSync, readFileSync } from 'fs';
import { basename, dirname, resolve, sep } from 'path';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { appleAppSiteAssociationPlugin } from './scripts/apple-app-site-association';
import { assetLinksPlugin } from './scripts/asset-links';
import { i18nSplitPlugin } from './scripts/i18n-split-plugin';

const INTERNAL_DASHBOARDS_DIR = resolve(__dirname, 'internal-dashboards');

/** Dev-only middleware so admin portal links to moved internal dashboards still resolve under `vite dev`, while `vite build` ships none of them. */
function internalDashboardsDevPlugin(): Plugin {
  return {
    name: 'ferni-internal-dashboards-dev',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const pathname = (req.url ?? '').split('?')[0];
        if (!pathname || !pathname.endsWith('.html')) return next();
        const candidate = resolve(INTERNAL_DASHBOARDS_DIR, pathname.replace(/^\/+/, ''));
        if (!candidate.startsWith(`${INTERNAL_DASHBOARDS_DIR}${sep}`) || !existsSync(candidate)) {
          return next();
        }
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(readFileSync(candidate));
      });
    },
  };
}

// Stub for Firebase when not configured (dev only)
const firebaseStub = resolve(__dirname, 'src/stubs/firebase-stub.ts');

export default defineConfig(({ mode }) => {
  // Load env vars to check if Firebase is configured
  const env = loadEnv(mode, process.cwd(), '');
  const isFirebaseConfigured = !!(
    env.VITE_FIREBASE_API_KEY &&
    env.VITE_FIREBASE_AUTH_DOMAIN &&
    env.VITE_FIREBASE_PROJECT_ID
  );

  // Only stub Firebase in development when credentials aren't provided
  const shouldStubFirebase = mode === 'development' && !isFirebaseConfigured;

  // The UI server the dev proxy forwards to. Set UI_SERVER_PORT for both this and
  // `pnpm ui-server` to run a second checkout's stack beside one already on 3002.
  const uiServer = `http://localhost:${env.UI_SERVER_PORT || '3002'}`;

  // The version reports carry (POST /api/reports): package version, plus the commit when CI sets one.
  const { version } = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf8')) as {
    version: string;
  };
  const sha = (env.BUILD_SHA || env.GITHUB_SHA || '').slice(0, 7);

  return {
    root: '.',
    publicDir: 'public',
    define: { __FERNI_APP_VERSION__: JSON.stringify(sha ? `${version}+${sha}` : version) },
    // dist/.well-known/assetlinks.json for the Android app, from ANDROID_CERT_SHA256,
    // and dist/.well-known/apple-app-site-association for the iPhone app.
    plugins: [assetLinksPlugin(), appleAppSiteAssociationPlugin(), i18nSplitPlugin(), internalDashboardsDevPlugin()],
    resolve: {
      // Allow .js imports to resolve to .ts files (Node-style ESM imports)
      extensions: ['.mjs', '.js', '.mts', '.ts', '.jsx', '.tsx', '.json'],
      alias: {
        '@': resolve(__dirname, './src'),
        // Design system - specific file alias first, then directory
        '@design-system/tokens': resolve(__dirname, '../../design-system/dist/tokens.ts'),
        '@design-system/components': resolve(__dirname, '../../design-system/components/index.ts'),
        '@design-system': resolve(__dirname, '../../design-system/dist'),
        // Firebase stubs ONLY in development without credentials
        ...(shouldStubFirebase && {
          'firebase/app': firebaseStub,
          'firebase/auth': firebaseStub,
        }),
      },
    },
    // Use global GSAP from CDN instead of bundling npm version
    // This avoids duplicate instances and plugin registration issues
    optimizeDeps: {
      exclude: [
        'gsap',
        // Node/agent SDK - not for browser; excluding avoids 504 Outdated Optimize Dep
        '@livekit/agents',
      ],
      // Pre-bundle these heavy dependencies on server start (not on first request)
      // This significantly speeds up the first page load
      include: [
        'firebase/app',
        'firebase/auth',
        'firebase/firestore',
        '@tsparticles/effect-shadow',
        '@tsparticles/engine',
        '@tsparticles/slim',
        'uuid',
      ],
    },
    // Warm up frequently used files for faster first load
    warmup: {
      clientFiles: [
        './src/app.ts',
        './src/ui/coach.ui.ts',
        './src/ui/controls.ui.ts',
        './src/ui/waveform.ui.ts',
        './src/services/livekit.service.ts',
      ],
    },
    server: {
      port: 3004,
      proxy: {
        // UI server handles EVERYTHING (tokens, OAuth, APIs): `pnpm ui-server`
        '/token': uiServer,
        '/token-url': uiServer,
        '/demo-token': uiServer,
        '/spotify': uiServer,
        '/wearables': uiServer,
        '/auth': uiServer,
        '/api': uiServer,
        '/calendar': uiServer, // Calendar provider routes (Apple, Outlook)
        '/subscription': uiServer,
        '/usage': uiServer,
        '/health': uiServer,
        // WebSocket for real-time team insights
        // Note: WebSocket proxy can be flaky in dev - failures are non-critical
        '/ws/insights': {
          target: uiServer,
          ws: true,
          changeOrigin: true,
          configure: (proxy) => {
            proxy.on('error', () => {
              // Silently handle proxy errors - WS reconnects automatically
            });
          },
        },
        '/ws/life-context': {
          target: uiServer,
          ws: true,
          changeOrigin: true,
          configure: (proxy) => {
            proxy.on('error', () => {
              // Silently handle proxy errors - WS reconnects automatically
            });
          },
        },
      },
    },
    build: {
      outDir: 'dist',
      sourcemap: process.env.SOURCE_MAP === 'true', // Only enable if explicitly requested
      // Vite 8 defaults to Oxc (JS) and Lightning CSS. Lightning CSS rejects
      // src/styles/inline-styles.css, whose media queries use min(Npx, 100%)
      // (a percentage is invalid in a media feature, so browsers already ignore
      // those blocks). Keep esbuild for both until that CSS is fixed, so the
      // shipped bundle matches what Vite 6 produced.
      minify: 'esbuild',
      cssMinify: 'esbuild',
      target: 'es2022',
      // dist/.vite/manifest.json: the chunk graph the bundle ratchet
      // (apps/cli/src/commands/quality/ratchet.ts) reads to tell initial
      // chunks from lazy ones. Firebase hosting skips dot-directories.
      manifest: true,
      // Drop console logs and debugger in production
      esbuild: {
        drop: ['console', 'debugger'],
      },
      rolldownOptions: {
        // Treat gsap as external - use window.gsap from CDN
        external: ['gsap'],
        // A circular chunk is a runtime TDZ crash waiting for the right import
        // order; it shipped once as a warning nobody read. Fail the build.
        onwarn(warning, warn) {
          if (warning.code === 'CIRCULAR_CHUNK') {
            throw new Error(`[vite.config] ${warning.message}`);
          }
          warn(warning);
        },
        output: {
          // Map gsap imports to the global
          globals: {
            gsap: 'gsap',
          },
          // Rollup names a chunk after its module's file, so a lazily loaded
          // foo/index.ts became index-*.js: indistinguishable from the entry in
          // devtools, and counted as initial by the bundle ratchet. Use the folder.
          chunkFileNames(chunk) {
            const id = chunk.facadeModuleId ?? chunk.moduleIds.at(-1);
            if (chunk.name === 'index' && id) return `assets/${basename(dirname(id))}-[hash].js`;
            return 'assets/[name]-[hash].js';
          },
          // Smart chunking strategy for optimal loading
          manualChunks(id) {
            // Vendor libraries - separate chunks for parallel loading
            if (id.includes('node_modules')) {
              if (id.includes('@tsparticles')) return 'vendor-particles';
              if (id.includes('livekit-client')) return 'vendor-rtc';
              // Only lazy screens use Firestore. In the catch-all below, every
              // visitor downloaded it with the entry. It imports @firebase/app
              // (in vendor); nothing in vendor imports it, so no chunk cycle.
              // The regex also takes the firebase/firestore wrapper: left in
              // vendor, it would import this chunk and close a cycle.
              if (/\/@?firebase\/(firestore|webchannel-wrapper)\//.test(id)) return 'firestore';
              // Other node_modules go to vendor chunk
              return 'vendor';
            }

            // App code is deliberately NOT hand-assigned. Name-based rules
            // (includes('engagement'), '/admin/', ...) split modules that import
            // each other eagerly into cyclic chunks; Rollup cannot order a chunk
            // cycle, so a chunk ran its top-level code before a dependency's
            // `const` was initialized ("Cannot access 'v' before initialization"
            // in admin-*.js took down app.ferni.ai). Rollup's automatic chunking
            // still splits at real dynamic-import() boundaries, and never cycles.
            return undefined;
          },
        },
      },
      // Increase warning limit since we're chunking now
      chunkSizeWarningLimit: 500,
    },
  };
});
