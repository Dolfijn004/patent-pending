#!/usr/bin/env node
/**
 * Browser check for Patent Pending.
 *
 * Without an argument it serves the production build (dist/) under
 * /patent-pending/ — the same sub-path GitHub Pages uses — and drives it in
 * headless Chromium. Pass a URL to run the same checks against the live site:
 *
 *   node scripts/browser-check.mjs https://dolfijn004.github.io/patent-pending/
 *
 * The Pollinations API is mocked at the network layer with Playwright routes:
 * GET  https://gen.pollinations.ai/text/models
 * POST https://gen.pollinations.ai/v1/chat/completions
 * No real key is used and no real request leaves the browser. The script
 * checks the request shape (URL, bearer header, model, messages, images)
 * against the docs, plays a full four-round game with three players (two
 * sketch rounds and two pitch rounds) including an API error and a jury retry,
 * and captures screenshots in browser-out/.
 */


import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright';
import { BASE_PREFIX, DIST, OUT, checks } from './browser-check-lib.mjs';
import { runDesktopFlow } from './browser-check-desktop.mjs';
import { runShowcaseAndMobile } from './browser-check-mobile.mjs';

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const arg = process.argv.slice(2).find((value) => /^https?:\/\//.test(value));
  let server = null;
  let baseUrl;
  if (arg) {
    baseUrl = arg.endsWith('/') ? arg : `${arg}/`;
    console.log(`Checking live site at ${baseUrl}`);
  } else {
    if (!fs.existsSync(path.join(DIST, 'index.html'))) {
      console.error('dist/index.html is missing. Run "npm run build" first.');
      process.exit(2);
    }
    const mime = {
      '.html': 'text/html; charset=utf-8',
      '.js': 'text/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.svg': 'image/svg+xml',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.woff2': 'font/woff2',
      '.woff': 'font/woff',
      '.json': 'application/json',
    };
    server = await new Promise((resolve) => {
      const handler = http.createServer((req, res) => {
        let rel = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
        if (!rel.startsWith(BASE_PREFIX)) {
          res.writeHead(404);
          res.end('not found');
          return;
        }
        rel = rel.slice(BASE_PREFIX.length);
        if (rel === '' || rel.endsWith('/')) rel += 'index.html';
        const file = path.join(DIST, path.normalize(rel).replace(/^(\.\.[/\\])+/, ''));
        if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
          res.writeHead(404);
          res.end('not found');
          return;
        }
        res.writeHead(200, { 'Content-Type': mime[path.extname(file)] ?? 'application/octet-stream' });
        fs.createReadStream(file).pipe(res);
      });
      handler.listen(0, '127.0.0.1', () => resolve(handler));
    });
    baseUrl = `http://127.0.0.1:${server.address().port}${BASE_PREFIX}`;
    console.log(`Serving dist/ at ${baseUrl}`);
  }

  const browser = await chromium.launch();
  try {
    await runDesktopFlow(browser, baseUrl);
    await runShowcaseAndMobile(browser, baseUrl);
  } finally {
    await browser.close();
    if (server) server.close();
  }

  const failed = checks.filter((entry) => !entry.ok);
  console.log(`\n${checks.length - failed.length}/${checks.length} checks passed.`);
  if (failed.length > 0) {
    console.error('Failed checks:\n' + failed.map((entry) => ` - ${entry.name}${entry.detail ? ` (${entry.detail})` : ''}`).join('\n'));
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
