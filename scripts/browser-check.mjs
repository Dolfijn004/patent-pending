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
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const OUT = path.join(ROOT, 'browser-out');
const BASE_PREFIX = '/patent-pending/';

const MOCK_KEY = 'sk_browser_test_key_not_real';
const SKETCH_MODEL = 'openai/gpt-5.4-nano';
const PITCH_MODEL = 'openai/gpt-6-luna';

// ── Mock jury ───────────────────────────────────────────────────────────────

// Sub-scores [fit, craft, spark] per round of each kind, per player id.
const SCORES = {
  sketch: [
    { p1: [9, 7, 8], p2: [5, 5, 5], p3: [7, 6, 5] },
    { p1: [6, 6, 6], p2: [9, 8, 9], p3: [4, 5, 4] },
  ],
  pitch: [
    { p1: [8, 9, 8], p2: [7, 7, 8], p3: [6, 7, 6] },
    { p1: [5, 5, 6], p2: [7, 7, 7], p3: [9, 9, 8] },
  ],
};
const VERDICTS = {
  sketch: [
    { p1: 'Chaotic genius', p2: 'Safe and sturdy', p3: 'Nearly brilliant' },
    { p1: 'Solid effort', p2: 'Instant classic', p3: 'Needs a rethink' },
  ],
  pitch: [
    { p1: 'Sharp and funny', p2: 'Charming idea', p3: 'Promising start' },
    { p1: 'A bit muffled', p2: 'Steady hand', p3: 'Sales masterclass' },
  ],
};
const REASONS = {
  sketch: [
    {
      p1: 'Bold outlines and a clear label make the idea easy to read, and the punchline lands fast.',
      p2: 'The main idea is visible, but the smaller shapes in the corner are hard to make out.',
      p3: 'A lively drawing with a funny detail, though part of the brief is hidden in the scribbles.',
    },
    {
      p1: 'Clear enough to follow, yet the middle of the sheet is crowded with tiny marks.',
      p2: 'Strong shapes, a readable label and a great joke make this the one to beat.',
      p3: 'Most of the sheet is empty and the brief is hard to spot.',
    },
  ],
  pitch: [
    {
      p1: 'A crisp name and a vivid one-line picture: the quiet Monday is instantly obvious.',
      p2: 'The street-wide snooze is a funny picture, though the sentence runs a little long.',
      p3: 'It answers the brief with a cheeky idea, but the product name is missing.',
    },
    {
      p1: 'The gag is clear, yet the pitch stays vague about what the gadget actually does.',
      p2: 'Tidy, specific and likeable, with a product name that does its job.',
      p3: 'A punchy name, a vivid scene and a twist that lands in one line.',
    },
  ],
};

function completion(content, model, promptTokens, completionTokens) {
  return {
    id: `chatcmpl-mock-${Math.random().toString(36).slice(2, 10)}`,
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
    usage: {
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      total_tokens: promptTokens + completionTokens,
    },
  };
}

function parseSketchRequest(body, problems) {
  if (body.model !== SKETCH_MODEL) problems.push(`sketch round used model ${body.model}`);
  const messages = body.messages ?? [];
  const system = String(messages[0]?.content ?? '');
  if (!system.includes('PATENT PENDING')) problems.push('jury system prompt is missing');
  if (body.response_format?.type !== 'json_object') problems.push('response_format json_object missing');
  if (body.reasoning_effort !== 'none') problems.push('reasoning_effort none missing');
  const user = messages[1]?.content;
  if (!Array.isArray(user)) {
    problems.push('sketch user content is not an array of parts');
    return [];
  }
  const ids = [];
  for (let i = 0; i < user.length; i += 1) {
    const part = user[i];
    if (part?.type !== 'text') continue;
    const label = String(part.text).match(/^ENTRY (p\d+) - ([^:]+):$/);
    if (!label) continue;
    const image = user[i + 1];
    const url = image?.type === 'image_url' ? String(image.image_url?.url ?? '') : '';
    if (!url.startsWith('data:image/jpeg;base64,')) {
      problems.push(`entry ${label[1]} has no JPEG data URL`);
      continue;
    }
    const bytes = Buffer.from(url.slice('data:image/jpeg;base64,'.length), 'base64');
    if (bytes.length < 1500 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
      problems.push(`entry ${label[1]} image looks empty or broken (${bytes.length} bytes)`);
    }
    ids.push(label[1]);
  }
  if (ids.length === 0) problems.push('sketch request had no entries');
  return ids;
}

function parsePitchRequest(body, problems) {
  if (body.model !== PITCH_MODEL) problems.push(`pitch round used model ${body.model}`);
  const messages = body.messages ?? [];
  const system = String(messages[0]?.content ?? '');
  if (!system.includes('PATENT PENDING')) problems.push('jury system prompt is missing');
  if (body.response_format?.type !== 'json_object') problems.push('response_format json_object missing');
  if (body.reasoning_effort !== 'none') problems.push('reasoning_effort none missing');
  const user = messages[1]?.content;
  if (typeof user !== 'string') {
    problems.push('pitch user content is not text');
    return [];
  }
  const ids = [];
  const blocks = [...user.matchAll(/^ENTRY (p\d+) - ([^:]+):\n([\s\S]*?)(?=\n\nENTRY |$)/gm)];
  for (const block of blocks) {
    const text = block[3].trim();
    if (text.length < 12) problems.push(`entry ${block[1]} pitch is too short (${text.length})`);
    ids.push(block[1]);
  }
  if (ids.length === 0) problems.push('pitch request had no entries');
  return ids;
}

function buildReply(kind, roundIdx, ids) {
  const table = SCORES[kind][roundIdx] ?? {};
  const verdicts = VERDICTS[kind][roundIdx] ?? {};
  const reasons = REASONS[kind][roundIdx] ?? {};
  return JSON.stringify({
    results: ids.map((id) => {
      const [fit, craft, spark] = table[id] ?? [5, 5, 5];
      return {
        id,
        fit,
        craft,
        spark,
        verdict: verdicts[id] ?? 'Fair attempt',
        reason: reasons[id] ?? 'A clear entry that answers the brief in its own way.',
      };
    }),
  });
}

async function installPollinationsMock(context) {
  const mock = {
    modelsRequests: 0,
    chatCalls: [],
    replyCounts: { sketch: 0, pitch: 0 },
    failNextChat: [],
    garbleNextChat: false,
    problems: [],
    delay: { sketch: 450, pitch: 260 },
  };

  await context.route('https://gen.pollinations.ai/**', async (route) => {
    const request = route.request();
    const url = request.url();
    const respond = (status, body) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        headers: { 'Access-Control-Allow-Origin': '*' },
        body: JSON.stringify(body),
      });

    if (url.endsWith('/text/models') && request.method() === 'GET') {
      mock.modelsRequests += 1;
      return respond(200, [
        {
          name: SKETCH_MODEL,
          title: 'GPT-5.4 Nano',
          category: 'text',
          paid_only: false,
          pricing: { currency: 'pollen', promptTextTokens: '0.00000015', completionTextTokens: '0.0000009375' },
          input_modalities: ['text', 'image'],
          context_length: 400000,
          supported_endpoints: ['/v1/chat/completions', '/text'],
        },
        {
          name: PITCH_MODEL,
          title: 'GPT-6 Luna',
          category: 'text',
          paid_only: false,
          pricing: {
            currency: 'pollen',
            promptTextTokens: '0.000000075',
            promptImageTokens: '0.000000075',
            completionTextTokens: '0.000000375',
          },
          input_modalities: ['text', 'image'],
          context_length: 1050000,
          supported_endpoints: ['/v1/chat/completions', '/text'],
        },
        {
          name: 'paid/only-premium',
          title: 'Paid Only Premium',
          category: 'text',
          paid_only: true,
          pricing: { currency: 'pollen', promptTextTokens: '0.001', completionTextTokens: '0.002' },
          supported_endpoints: ['/v1/chat/completions'],
        },
      ]);
    }

    if (url.endsWith('/v1/chat/completions') && request.method() === 'POST') {
      const headers = await request.allHeaders();
      let body = null;
      try {
        body = request.postDataJSON();
      } catch {
        body = null;
      }
      mock.chatCalls.push({ headers, body });

      if (headers.authorization !== `Bearer ${MOCK_KEY}`) {
        mock.problems.push('a chat request had the wrong bearer key');
        return respond(401, { error: { message: 'Missing or wrong bearer key' } });
      }
      if (!body || typeof body.model !== 'string' || !Array.isArray(body.messages)) {
        mock.problems.push('a chat request was missing model or messages');
        return respond(400, { error: { message: 'Bad request body' } });
      }

      const kind = body.model === SKETCH_MODEL ? 'sketch' : body.model === PITCH_MODEL ? 'pitch' : null;
      if (!kind) {
        mock.problems.push(`unexpected model ${body.model}`);
        return respond(404, { error: { message: 'Unknown model' } });
      }

      if (mock.failNextChat.length > 0) {
        const status = mock.failNextChat.shift();
        await new Promise((resolve) => setTimeout(resolve, 120));
        return respond(status, { error: { message: status === 402 ? 'INSUFFICIENT_BALANCE' : 'Mock failure' } });
      }

      await new Promise((resolve) => setTimeout(resolve, mock.delay[kind]));
      const ids = kind === 'sketch' ? parseSketchRequest(body, mock.problems) : parsePitchRequest(body, mock.problems);

      if (mock.garbleNextChat) {
        mock.garbleNextChat = false;
        return respond(200, completion('I think every single one deserves a gold star!', body.model, 180, 24));
      }

      const roundIdx = mock.replyCounts[kind];
      mock.replyCounts[kind] = roundIdx + 1;
      let content = buildReply(kind, roundIdx, ids);
      // Round 2 verdict comes back inside a markdown fence to exercise parsing.
      if (kind === 'pitch' && roundIdx === 0) content = '```json\n' + content + '\n```';
      const promptTokens = kind === 'sketch' ? 1300 + 420 * ids.length : 280 + 60 * ids.length;
      const completionTokens = 120 + 30 * ids.length;
      return respond(200, completion(content, body.model, promptTokens, completionTokens));
    }

    return route.continue();
  });

  return mock;
}

// ── Helpers ─────────────────────────────────────────────────────────────────

const checks = [];
function check(name, condition, detail = '') {
  checks.push({ name, ok: Boolean(condition), detail });
  console.log(`${condition ? 'OK  ' : 'FAIL'} ${name}${!condition && detail ? ` -- ${detail}` : ''}`);
}

function watchPage(page) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const text = message.text();
    // Browsers log every non-2xx fetch as a console error; the 402 round is intentional.
    if (text.includes('Failed to load resource')) return;
    errors.push(text);
  });
  return errors;
}

async function connectMock(page) {
  await page.evaluate((key) => {
    const el = document.querySelector('polli-connect');
    if (!el) throw new Error('polli-connect element missing');
    el.apiKey = key;
    el.dispatchEvent(new Event('change'));
  }, MOCK_KEY);
  await page.waitForSelector('.pill-live', { state: 'attached', timeout: 5000 });
}

async function addPlayersAndStart(page, names) {
  for (let index = 0; index < names.length; index += 1) {
    if (index >= 2) await page.getByTestId('add-player').click();
    await page.getByTestId(`player-name-${index}`).fill(names[index]);
  }
  await page.getByTestId('start-game').click();
  await page.waitForSelector('[data-testid="handoff"]');
}

async function beginTurn(page, playerName) {
  const title = await page.locator('.handoff-title').innerText();
  check(`handoff names ${playerName}`, title.includes(playerName), title);
  await page.getByTestId('handoff-cta').click();
  await page.waitForSelector('[data-testid="turn-editor"]');
}

async function canvasBox(page) {
  const canvas = page.locator('[data-testid="draw-canvas"]');
  await canvas.scrollIntoViewIfNeeded();
  await page.waitForTimeout(120);
  let box = await canvas.boundingBox();
  if (!box) throw new Error('canvas is not visible');
  if (box.y < 86) {
    await page.evaluate((dy) => window.scrollBy(0, dy), box.y - 96);
    await page.waitForTimeout(120);
    box = await canvas.boundingBox();
    if (!box) throw new Error('canvas disappeared after scroll');
  }
  return box;
}

async function stroke(page, points) {
  await page.mouse.move(points[0][0], points[0][1]);
  await page.mouse.down();
  for (const [x, y] of points.slice(1)) await page.mouse.move(x, y, { steps: 4 });
  await page.mouse.up();
}

/** Draws a wobbly robot on the sheet. variant 1 adds a hat. */
async function drawRobot(page, variant = 0) {
  const box = await canvasBox(page);
  const cx = box.x + box.width * (variant === 0 ? 0.46 : 0.54);
  const cy = box.y + box.height * 0.44;
  const rx = Math.min(box.width * 0.15, 130);
  const ry = Math.min(box.height * 0.2, 86);
  // Head: a rough circle drawn in segments.
  const circle = [];
  for (let i = 0; i <= 20; i += 1) {
    const a = (Math.PI * 2 * i) / 20;
    circle.push([cx + Math.cos(a) * rx * (1 + 0.05 * Math.sin(i * 3)), cy + Math.sin(a) * ry]);
  }
  await stroke(page, circle);
  // Antenna.
  await stroke(page, [
    [cx, cy - ry],
    [cx + 6, cy - ry - ry * 0.45],
  ]);
  // Eyes.
  await stroke(page, [
    [cx - rx * 0.38, cy - ry * 0.15],
    [cx - rx * 0.38 + 4, cy - ry * 0.15],
  ]);
  await stroke(page, [
    [cx + rx * 0.34, cy - ry * 0.15],
    [cx + rx * 0.34 + 4, cy - ry * 0.15],
  ]);
  // Mouth.
  await stroke(page, [
    [cx - rx * 0.36, cy + ry * 0.3],
    [cx - rx * 0.1, cy + ry * 0.45],
    [cx + rx * 0.18, cy + ry * 0.42],
    [cx + rx * 0.38, cy + ry * 0.26],
  ]);
  // Arms.
  await stroke(page, [
    [cx - rx * 0.9, cy + ry * 0.15],
    [cx - rx * 1.5, cy + ry * 0.5],
    [cx - rx * 1.2, cy + ry * 0.85],
  ]);
  await stroke(page, [
    [cx + rx * 0.9, cy + ry * 0.15],
    [cx + rx * 1.5, cy - ry * 0.15],
    [cx + rx * 1.7, cy + ry * 0.3],
  ]);
  // Legs.
  await stroke(page, [
    [cx - rx * 0.45, cy + ry],
    [cx - rx * 0.55, cy + ry * 1.75],
    [cx - rx * 0.9, cy + ry * 1.8],
  ]);
  await stroke(page, [
    [cx + rx * 0.45, cy + ry],
    [cx + rx * 0.55, cy + ry * 1.75],
    [cx + rx * 0.9, cy + ry * 1.8],
  ]);
  if (variant === 1) {
    // A wobbly party hat.
    await stroke(page, [
      [cx - rx * 0.6, cy - ry * 0.72],
      [cx + rx * 0.1, cy - ry * 1.7],
      [cx + rx * 0.65, cy - ry * 0.68],
    ]);
  }
}

async function submitEntry(page) {
  const submit = page.getByTestId('submit-entry');
  await submit.scrollIntoViewIfNeeded();
  await submit.click();
}

async function waitForVerdict(page) {
  await page.waitForSelector('[data-testid="verdict"]', { timeout: 20000 });
}

function pngSize(file) {
  const buffer = fs.readFileSync(file);
  if (buffer.length < 24 || buffer.toString('ascii', 1, 4) !== 'PNG') return null;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

async function screenshot(page, name) {
  const file = path.join(OUT, name);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(250);
  await page.screenshot({ path: file });
  return file;
}

async function expectNoOverflow(page, label) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(`no horizontal overflow on ${label}`, overflow <= 1, `${overflow}px`);
}

// ── Main ────────────────────────────────────────────────────────────────────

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
    // ── Flow 1 + 2: lobby, sign-in, full 4-round game with 3 players ────────
    console.log('\n[1] Load the lobby');
    const context = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
    const mock = await installPollinationsMock(context);
    const page = await context.newPage();
    const consoleErrors = watchPage(page);

    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.hero-title', { timeout: 20000 });
    check('page title names Patent Pending', (await page.title()).includes('Patent Pending'));
    check('hero renders the pitch', (await page.locator('.hero-title').innerText()).toLowerCase().includes('daft'));
    await page.waitForSelector('polli-connect button', { timeout: 20000 });
    check('polli-connect widget renders a sign-in button', (await page.locator('polli-connect button').count()) >= 1);
    const badge = await page.locator('.made-with').evaluate((el) => ({
      href: el.getAttribute('href'),
      src: el.querySelector('img')?.getAttribute('src'),
      alt: el.querySelector('img')?.getAttribute('alt'),
    }));
    check(
      'footer shows the Made with pollinations.ai badge linked to pollinations.ai',
      badge.href?.includes('pollinations.ai') && badge.src?.includes('badge-made-with.svg') && badge.alt === 'Made with pollinations.ai',
      JSON.stringify(badge),
    );
    await page.waitForFunction(() => document.querySelectorAll('.player-row').length === 2);
    check('model list was requested from Pollinations', mock.modelsRequests >= 1, String(mock.modelsRequests));
    check('cost estimate shows a dollar amount', (await page.getByTestId('cost-estimate').innerText()).includes('$'));
    await screenshot(page, '01-lobby.png');

    console.log('\n[1b] Cancelled sign-in note');
    await page.goto(`${baseUrl}?error=access_denied&state=cancelled-by-user`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.connect-status', { timeout: 10000 });
    check(
      'a cancelled sign-in shows a friendly note',
      (await page.locator('.connect-status').innerText()).toLowerCase().includes('cancelled'),
    );
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('polli-connect button', { timeout: 20000 });

    console.log('\n[1c] Player names, sign-in gate and connection');
    await page.getByTestId('player-name-0').fill('Mira');
    await page.getByTestId('player-name-1').fill('mira');
    await page.getByTestId('start-game').click();
    check('duplicate names are caught', (await page.getByTestId('name-error').innerText()).includes('both called'));
    await page.getByTestId('player-name-1').fill('Sam');
    await page.getByTestId('add-player').click();
    await page.getByTestId('player-name-2').fill('Jo');
    await page.getByTestId('start-game').click();
    await page.waitForSelector('[data-testid="connect-hint"]');
    check('starting without sign-in asks to connect instead', (await page.locator('[data-testid="handoff"]').count()) === 0);
    await connectMock(page);
    check(
      'connection status appears after sign-in',
      (await page.locator('.pill-live').innerText()).toLowerCase().includes('jury funded'),
    );
    await page.getByTestId('start-game').click();
    await page.waitForSelector('[data-testid="handoff"]');
    check('handoff shows the first player', (await page.locator('.handoff-title').innerText()).includes('Mira'));

    console.log('\n[2] Round 1: sketch');
    await beginTurn(page, 'Mira');
    check('sketch brief is labelled', (await page.locator('.kind-tag').innerText()).toLowerCase().includes('sketch'));
    check('submit is disabled while the sheet is blank', await page.getByTestId('submit-entry').isDisabled());
    const firstBox = await canvasBox(page);
    await stroke(page, [
      [firstBox.x + 120, firstBox.y + 120],
      [firstBox.x + 240, firstBox.y + 170],
    ]);
    check('submit unlocks after drawing', !(await page.getByTestId('submit-entry').isDisabled()));
    await page.getByRole('button', { name: 'Undo' }).click();
    check('undo removes the last stroke and locks submit again', await page.getByTestId('submit-entry').isDisabled());
    await stroke(page, [
      [firstBox.x + 140, firstBox.y + 140],
      [firstBox.x + 260, firstBox.y + 190],
    ]);
    await page.getByRole('button', { name: 'Clear' }).click();
    check('clear empties the sheet', await page.getByTestId('submit-entry').isDisabled());

    await drawRobot(page, 0);
    check('the sheet has ink again after drawing', !(await page.getByTestId('submit-entry').isDisabled()));
    await page.getByRole('button', { name: 'Pen colour: Blueprint blue' }).click();
    await page.getByRole('button', { name: 'Medium brush' }).click();
    const again = await canvasBox(page);
    await stroke(page, [
      [again.x + again.width * 0.16, again.y + again.height * 0.82],
      [again.x + again.width * 0.84, again.y + again.height * 0.82],
    ]);
    await page.getByRole('button', { name: 'Eraser' }).click();
    await stroke(page, [
      [again.x + again.width * 0.5, again.y + again.height * 0.8],
      [again.x + again.width * 0.56, again.y + again.height * 0.84],
    ]);
    check(
      'eraser and colour tools are aria-pressed correctly',
      (await page.getByRole('button', { name: 'Eraser' }).getAttribute('aria-pressed')) === 'true' &&
        (await page.getByRole('button', { name: 'Pen colour: Blueprint blue' }).getAttribute('aria-pressed')) === 'false',
    );
    await page.getByRole('button', { name: 'Pen colour: Ink' }).click();
    await page.getByRole('button', { name: 'Bold brush' }).click();
    await screenshot(page, '02-sketch.png');
    await submitEntry(page);

    await beginTurn(page, 'Sam');
    await drawRobot(page, 1);
    await submitEntry(page);
    await beginTurn(page, 'Jo');
    await drawRobot(page, 0);
    await submitEntry(page);

    await page.waitForSelector('[data-testid="judging"]');
    check('judging screen appears after the last entry', (await page.locator('.judging-title').innerText()).includes('inspecting'));
    check('judging screen lists all three entries', (await page.locator('.jury-file li').count()) === 3);
    await waitForVerdict(page);
    check('sketch round made one batched vision call', mock.chatCalls.length === 1, String(mock.chatCalls.length));
    check('sketch round used the non-paid vision model', mock.chatCalls[0]?.body?.model === SKETCH_MODEL);
    check(
      'sketch request contained three valid JPEG drawings',
      mock.problems.length === 0,
      mock.problems.join('; '),
    );
    check('verdict shows three cards', (await page.locator('.verdict-card').count()) === 3);
    check('Mira scores 81 on round 1 (9*4 + 7*3 + 8*3)', (await page.getByTestId('score-p1').innerText()).startsWith('81'));
    check('Sam scores 50 on round 1', (await page.getByTestId('score-p2').innerText()).startsWith('50'));
    check('Jo scores 61 on round 1', (await page.getByTestId('score-p3').innerText()).startsWith('61'));
    check(
      'the AI reason is shown word for word',
      (await page.getByTestId('reason-p1').innerText()).includes('Bold outlines and a clear label'),
    );
    check('only the top scorer gets the round ribbon', (await page.locator('.verdict-card .ribbon').count()) === 1);
    check(
      'the ribbon sits on Mira (p1)',
      (await page.locator('[data-testid="verdict-card-p1"] .ribbon').count()) === 1,
    );
    check('verdict shows the round spend in dollars', (await page.locator('.verdict-foot .spend-note').innerText()).includes('$'));
    const drawnImage = await page.locator('.verdict-img').first().getAttribute('src');
    check('verdict shows the actual drawing', Boolean(drawnImage?.startsWith('data:image/jpeg;base64,')));
    await screenshot(page, '03-verdict.png');
    await page.getByTestId('next-round').click();
    await page.waitForSelector('[data-testid="handoff"]');
    check('round 2 handoff starts with Mira again', (await page.locator('.handoff-title').innerText()).includes('Mira'));
    check('round 2 is a pitch round', (await page.locator('.round-pip.is-current').innerText()).toLowerCase().includes('pitch'));

    console.log('\n[2b] Round 2: pitch, API error and retry');
    await beginTurn(page, 'Mira');
    await page.getByTestId('pitch-input').fill('Too short');
    await page.getByTestId('submit-entry').click();
    check(
      'a too-short pitch is refused with a hint',
      (await page.getByTestId('turn-note').innerText()).toLowerCase().includes('at least 12'),
    );
    await page.getByTestId('pitch-input').fill('The Monday Muffler: one squirt and Mondays go quiet.');
    await submitEntry(page);
    await beginTurn(page, 'Sam');
    await page.getByTestId('pitch-input').fill('Later-o-Matic: it presses snooze for the whole street.');
    await submitEntry(page);
    await beginTurn(page, 'Jo');
    await page.getByTestId('pitch-input').fill("Monday? Never heard of her. One spray and it's Friday.");
    mock.failNextChat.push(402);
    await submitEntry(page);

    await page.waitForSelector('[data-testid="judging-error"]', { timeout: 10000 });
    const errorTitle = await page.locator('.judging-title').innerText();
    check('a 402 from Pollinations shows a balance error', errorTitle === 'Balance too low', errorTitle);
    check(
      'the error screen promises that entries are kept',
      (await page.locator('.error-note').innerText()).includes('3 entries'),
    );
    await page.getByRole('button', { name: 'Ask the jury again' }).click();
    await waitForVerdict(page);
    check('the retry after the error succeeds', (await page.locator('.verdict-card').count()) === 3);
    check('pitch rounds use the text model', mock.chatCalls[1]?.body?.model === PITCH_MODEL);
    check('round 2 pitch scores: Mira 83, Sam 73, Jo 63', 
      (await page.getByTestId('score-p1').innerText()).startsWith('83') &&
        (await page.getByTestId('score-p2').innerText()).startsWith('73') &&
        (await page.getByTestId('score-p3').innerText()).startsWith('63'));
    check(
      'the typed pitch is shown in the verdict',
      (await page.locator('.verdict-pitch').allInnerTexts()).some((text) => text.includes('Monday Muffler')),
    );
    check('fenced jury JSON was parsed', mock.problems.length === 0, mock.problems.join('; '));
    await page.getByTestId('next-round').click();
    await page.waitForSelector('[data-testid="handoff"]');

    console.log('\n[2c] Round 3: sketch');
    for (const name of ['Mira', 'Sam', 'Jo']) {
      await beginTurn(page, name);
      await drawRobot(page, name === 'Sam' ? 1 : 0);
      await submitEntry(page);
    }
    await waitForVerdict(page);
    check('round 3 scores: Mira 60, Sam 87, Jo 43',
      (await page.getByTestId('score-p1').innerText()).startsWith('60') &&
        (await page.getByTestId('score-p2').innerText()).startsWith('87') &&
        (await page.getByTestId('score-p3').innerText()).startsWith('43'));
    check(
      'round 3 ribbon sits on Sam (p2)',
      (await page.locator('[data-testid="verdict-card-p2"] .ribbon').count()) === 1,
    );
    await page.getByTestId('next-round').click();
    await page.waitForSelector('[data-testid="handoff"]');

    console.log('\n[2d] Round 4: pitch with a garbled first reply');
    await beginTurn(page, 'Mira');
    await page.getByTestId('pitch-input').fill('Brew Later: a teapot that files your excuses for you.');
    await submitEntry(page);
    await beginTurn(page, 'Sam');
    await page.getByTestId('pitch-input').fill('Socktopus: eight socks that never need a partner.');
    await submitEntry(page);
    await beginTurn(page, 'Jo');
    await page.getByTestId('pitch-input').fill('Desk Vacuum: it eats crumbs and your to-do list.');
    mock.garbleNextChat = true;
    await submitEntry(page);
    await waitForVerdict(page);
    check(
      'round 4 scores: Mira 53, Sam 70, Jo 87',
      (await page.getByTestId('score-p1').innerText()).startsWith('53') &&
        (await page.getByTestId('score-p2').innerText()).startsWith('70') &&
        (await page.getByTestId('score-p3').innerText()).startsWith('87'),
    );
    check(
      'the garbled first reply was retried once',
      (await page.locator('.verdict-foot .spend-note').innerText()).includes('2 jury calls'),
    );
    check('final button says "See who wins"', (await page.getByTestId('next-round').innerText()).includes('See who wins'));

    console.log('\n[2e] Final standings');
    await page.getByTestId('next-round').click();
    await page.waitForSelector('[data-testid="final"]');
    check('winner is Sam', (await page.getByTestId('winner-name').innerText()).trim() === 'Sam');
    check('Mira total is 277', (await page.getByTestId('total-p1').innerText()).startsWith('277'));
    check('Sam total is 280', (await page.getByTestId('total-p2').innerText()).startsWith('280'));
    check('Jo total is 254', (await page.getByTestId('total-p3').innerText()).startsWith('254'));
    const standingOrder = await page.locator('.standing-row').evaluateAll((rows) =>
      rows.map((row) => row.getAttribute('data-testid')),
    );
    check('standings are ordered Sam, Mira, Jo', standingOrder.join(',') === 'standing-p2,standing-p1,standing-p3', standingOrder.join(','));
    const finalSpend = await page.locator('.final-spend').innerText();
    check('final screen reports the total spend and jury calls', finalSpend.includes('about $') && finalSpend.includes('5 jury calls'), finalSpend);
    check('final screen names both jury models', finalSpend.includes('GPT-5.4 Nano') && finalSpend.includes('GPT-6 Luna'));
    await screenshot(page, '04-final.png');
    await page.getByTestId('play-again').click();
    await page.waitForSelector('[data-testid="handoff"]');
    check('play again starts a new round 1 with the same players', (await page.locator('.handoff-title').innerText()).includes('Mira'));
    check('mock saw 6 chat requests (5 counted + 1 failed with 402)', mock.chatCalls.length === 6, String(mock.chatCalls.length));
    check('all mock request-shape checks passed', mock.problems.length === 0, mock.problems.join('; '));
    check('no uncaught page errors', consoleErrors.length === 0, consoleErrors.join(' | '));
    await context.close();

    // ── Flow 3: two-player verdict screenshot (1600x900) ───────────────────
    console.log('\n[3] Two-player sketch verdict for the 16:9 screenshot');
    const shotContext = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
    const shotMock = await installPollinationsMock(shotContext);
    const shotPage = await shotContext.newPage();
    const shotErrors = watchPage(shotPage);
    await shotPage.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await shotPage.waitForSelector('polli-connect button', { timeout: 20000 });
    await connectMock(shotPage);
    await addPlayersAndStart(shotPage, ['Mira', 'Sam']);
    await beginTurn(shotPage, 'Mira');
    await drawRobot(shotPage, 0);
    await submitEntry(shotPage);
    await beginTurn(shotPage, 'Sam');
    await drawRobot(shotPage, 1);
    await submitEntry(shotPage);
    await waitForVerdict(shotPage);
    const shotFile = await screenshot(shotPage, '08-screenshot-2p-verdict.png');
    const size = pngSize(shotFile);
    check('showcase screenshot is 1600x900 (16:9)', size?.width === 1600 && size?.height === 900, JSON.stringify(size));
    check('showcase verdict shows Mira 81 and Sam 50', 
      (await shotPage.getByTestId('score-p1').innerText()).startsWith('81') &&
        (await shotPage.getByTestId('score-p2').innerText()).startsWith('50'));
    check('showcase flow had no mock problems', shotMock.problems.length === 0, shotMock.problems.join('; '));
    check('showcase flow had no page errors', shotErrors.length === 0, shotErrors.join(' | '));
    await shotContext.close();

    // ── Flow 4: mobile 390px ────────────────────────────────────────────────
    console.log('\n[4] Mobile (390x844) lobby, sketch, verdict');
    const mobileContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 1,
      hasTouch: true,
      isMobile: true,
    });
    const mobileMock = await installPollinationsMock(mobileContext);
    const mobile = await mobileContext.newPage();
    const mobileErrors = watchPage(mobile);
    await mobile.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await mobile.waitForSelector('.hero-title', { timeout: 20000 });
    await mobile.waitForSelector('polli-connect button', { timeout: 20000 });
    await expectNoOverflow(mobile, 'mobile lobby');
    await screenshot(mobile, '05-mobile-lobby.png');
    await connectMock(mobile);
    await addPlayersAndStart(mobile, ['Mira', 'Sam']);
    await expectNoOverflow(mobile, 'mobile handoff');
    await beginTurn(mobile, 'Mira');
    await expectNoOverflow(mobile, 'mobile sketch editor');
    const mobileCanvas = await mobile.locator('[data-testid="draw-canvas"]').boundingBox();
    check('mobile canvas fits the viewport width', Boolean(mobileCanvas && mobileCanvas.width <= 390 && mobileCanvas.width > 250), JSON.stringify(mobileCanvas));
    await drawRobot(mobile, 0);
    await screenshot(mobile, '06-mobile-sketch.png');
    await submitEntry(mobile);
    await beginTurn(mobile, 'Sam');
    await drawRobot(mobile, 1);
    await submitEntry(mobile);
    await waitForVerdict(mobile);
    await expectNoOverflow(mobile, 'mobile verdict');
    check('mobile verdict shows both cards', (await mobile.locator('.verdict-card').count()) === 2);
    await screenshot(mobile, '07-mobile-verdict.png');
    await mobile.getByTestId('next-round').click();
    await mobile.waitForSelector('[data-testid="handoff"]');
    await beginTurn(mobile, 'Mira');
    await expectNoOverflow(mobile, 'mobile pitch editor');
    check('mobile mock had no problems', mobileMock.problems.length === 0, mobileMock.problems.join('; '));
    check('mobile had no page errors', mobileErrors.length === 0, mobileErrors.join(' | '));
    await mobileContext.close();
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
