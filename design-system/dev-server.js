#!/usr/bin/env node
/**
 * Design System Development Server
 *
 * Serves the style guide and watches for token changes.
 *
 * Usage:
 *   node design-system/dev-server.js
 *   npm run design-system:dev
 */

import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { exec } from 'child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3333);

// MIME types
const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

// Simple static file server
const server = http.createServer((req, res) => {
  const pathname = new URL(req.url || '/', `http://localhost:${PORT}`).pathname;
  const relativePath = pathname === '/' ? '/site/index.html' : pathname;
  let filePath = path.resolve(__dirname, '.' + relativePath);

  if (!filePath.startsWith(__dirname + path.sep) && filePath !== __dirname) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
    filePath = path.join(filePath, 'index.html');
  }

  const ext = path.extname(filePath);
  const contentType = mimeTypes[ext] || 'text/plain; charset=utf-8';

  fs.readFile(filePath, (err, content) => {
    if (err) {
      if (err.code === 'ENOENT') {
        res.writeHead(404);
        res.end('Not found');
      } else {
        res.writeHead(500);
        res.end('Server error');
      }
    } else {
      // Add cache-busting headers for development
      res.writeHead(200, {
        'Content-Type': contentType,
        'Cache-Control': 'no-cache, no-store, must-revalidate',
      });
      res.end(content);
    }
  });
});

// Watch for token changes
const tokensDir = path.join(__dirname, 'tokens');
let rebuildTimeout = null;

function rebuild() {
  console.log('🔄 Token change detected, running full sync...');
  // Run tokens:sync which builds everything: CSS, animation constants, Tailwind config, promo
  const rootDir = path.join(__dirname, '..');
  exec('npm run tokens:sync', { cwd: rootDir }, (err, stdout, stderr) => {
    if (err) {
      console.error('❌ Sync error:', stderr);
    } else {
      console.log(stdout);
      console.log('✨ All tokens synced! Reload the browser to see changes');
    }
  });
}

fs.watch(tokensDir, { recursive: true }, (eventType, filename) => {
  if (filename && filename.endsWith('.json')) {
    // Debounce rebuilds
    clearTimeout(rebuildTimeout);
    rebuildTimeout = setTimeout(rebuild, 100);
  }
});

// Start server
server.listen(PORT, () => {
  console.log(`
╔═══════════════════════════════════════════════════════════════╗
║                                                               ║
║   🎨  Ferni Design System                                     ║
║                                                               ║
║   Style Guide:  http://localhost:${PORT}                        ║
║   Tokens CSS:   http://localhost:${PORT}/dist/tokens.css        ║
║                                                               ║
║   ⚡ Watching tokens/*.json for changes...                    ║
║   Auto-syncs: CSS, Animation Constants, Tailwind, Promo       ║
║                                                               ║
╚═══════════════════════════════════════════════════════════════╝
  `);
});
