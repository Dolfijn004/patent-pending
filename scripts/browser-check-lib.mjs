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
    policyNextChat: false,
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

      if (mock.policyNextChat) {
        mock.policyNextChat = false;
        await new Promise((resolve) => setTimeout(resolve, 120));
        return respond(400, { error: { message: 'Request blocked by content_policy_violation' } });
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

/** Drags across the canvas using fractions of its width and height. */
async function dragOnCanvas(page, fx0, fy0, fx1, fy1) {
  const box = await canvasBox(page);
  const x0 = box.x + box.width * fx0;
  const y0 = box.y + box.height * fy0;
  const x1 = box.x + box.width * fx1;
  const y1 = box.y + box.height * fy1;
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  await page.mouse.move((x0 + x1) / 2, (y0 + y1) / 2, { steps: 3 });
  await page.mouse.move(x1, y1, { steps: 3 });
  await page.mouse.up();
}

async function clickCanvasAt(page, fx, fy) {
  const box = await canvasBox(page);
  await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
}

/** Reads one canvas pixel (fractions of width and height) as a lower-case hex colour. */
async function canvasPixel(page, fx, fy) {
  return page.evaluate(([px, py]) => {
    const canvas = document.querySelector('[data-testid="draw-canvas"]');
    const ctx = canvas.getContext('2d');
    const x = Math.min(canvas.width - 1, Math.max(0, Math.floor(px * canvas.width)));
    const y = Math.min(canvas.height - 1, Math.max(0, Math.floor(py * canvas.height)));
    const data = ctx.getImageData(x, y, 1, 1).data;
    return `#${[data[0], data[1], data[2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  }, [fx, fy]);
}

async function isPressed(page, name) {
  return (await page.getByRole('button', { name, exact: true }).getAttribute('aria-pressed')) === 'true';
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

async function expectNoOverflow(page, label, maxWidth = 390) {
  // Compare against the device width: on a phone the layout viewport can grow
  // to fit overflowing content, so window.innerWidth alone hides the bug.
  const sizes = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  check(
    `no horizontal overflow on ${label}`,
    sizes.scrollWidth <= maxWidth + 1 && Math.abs(sizes.innerWidth - maxWidth) <= 1,
    `scrollWidth ${sizes.scrollWidth}px, innerWidth ${sizes.innerWidth}px, screen ${maxWidth}px`,
  );
}

/** Every item of a horizontal list (and the list itself) must stay inside the screen. */
async function expectListFits(page, label, selector, maxWidth = 390) {
  const box = await page.locator(selector).first().boundingBox();
  const items = await page.locator(`${selector} li`).evaluateAll((nodes) =>
    nodes.map((node) => {
      const rect = node.getBoundingClientRect();
      return { left: rect.left, right: rect.right };
    }),
  );
  check(
    `${label} fits inside the ${maxWidth}px screen`,
    Boolean(
      box &&
        box.x >= -1 &&
        box.x + box.width <= maxWidth + 1 &&
        items.length > 0 &&
        items.every((item) => item.left >= -1 && item.right <= maxWidth + 1),
    ),
    JSON.stringify({ box, items: items.map((item) => [Math.round(item.left), Math.round(item.right)]) }),
  );
}

export {
  BASE_PREFIX,
  DIST,
  OUT,
  MOCK_KEY,
  SKETCH_MODEL,
  PITCH_MODEL,
  checks,
  check,
  watchPage,
  connectMock,
  addPlayersAndStart,
  beginTurn,
  canvasBox,
  stroke,
  dragOnCanvas,
  clickCanvasAt,
  canvasPixel,
  isPressed,
  drawRobot,
  submitEntry,
  waitForVerdict,
  pngSize,
  screenshot,
  expectNoOverflow,
  expectListFits,
  installPollinationsMock,
};
