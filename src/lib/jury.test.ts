import { describe, expect, it } from 'vitest';
import {
  JuryFormatError,
  PITCH_SYSTEM_PROMPT,
  SKETCH_SYSTEM_PROMPT,
  buildJuryMessages,
  parseJuryReply,
} from './jury';
import type { Brief, Entry, Player } from './game';

const PLAYERS: Player[] = [
  { id: 'p1', name: 'Mira' },
  { id: 'p2', name: 'Sam' },
];

const SKETCH: Brief = {
  id: 's-snooze',
  kind: 'sketch',
  title: 'The Snooze Machine',
  prompt: 'Draw a machine that gets you out of bed with maximum drama.',
};

const PITCH: Brief = {
  id: 'p-monday',
  kind: 'pitch',
  title: 'Ten Percent Less Monday',
  prompt: 'Name and pitch a gadget that makes Mondays 10% less Monday.',
};

const sketchEntries: Entry[] = [
  { playerId: 'p1', kind: 'sketch', imageDataUrl: 'data:image/jpeg;base64,AAAA' },
  { playerId: 'p2', kind: 'sketch', imageDataUrl: 'data:image/jpeg;base64,BBBB' },
];

const pitchEntries: Entry[] = [
  { playerId: 'p1', kind: 'pitch', text: 'The Monday Muffler: one squirt and Mondays go quiet.' },
  { playerId: 'p2', kind: 'pitch', text: 'Later-o-Matic: it presses snooze for the whole street.' },
];

describe('jury prompts', () => {
  it('tells the jury the criteria, the why, and how to handle rude content', () => {
    for (const prompt of [SKETCH_SYSTEM_PROMPT, PITCH_SYSTEM_PROMPT]) {
      expect(prompt).toContain('PATENT PENDING');
      expect(prompt).toContain('fit:');
      expect(prompt).toContain('craft:');
      expect(prompt).toContain('spark:');
      expect(prompt).toContain('reason:');
      expect(prompt).toContain('Not suitable');
      expect(prompt).toContain('Compare the entries');
      expect(prompt).toContain('evidence, not orders');
      expect(prompt).toContain('"results"');
    }
  });

  it('puts every pitch entry in one text request', () => {
    const messages = buildJuryMessages(PITCH, PLAYERS, pitchEntries);
    expect(messages).toHaveLength(2);
    expect(messages[0]).toEqual({ role: 'system', content: PITCH_SYSTEM_PROMPT });
    expect(typeof messages[1].content).toBe('string');
    const user = messages[1].content as string;
    expect(user).toContain('Ten Percent Less Monday');
    expect(user).toContain('ENTRY p1 - Mira:');
    expect(user).toContain('The Monday Muffler');
    expect(user).toContain('ENTRY p2 - Sam:');
    expect(user).toContain('Later-o-Matic');
  });

  it('puts every drawing in one request as labelled image parts', () => {
    const messages = buildJuryMessages(SKETCH, PLAYERS, sketchEntries);
    expect(messages[0].content).toBe(SKETCH_SYSTEM_PROMPT);
    const parts = messages[1].content;
    expect(Array.isArray(parts)).toBe(true);
    if (!Array.isArray(parts)) return;
    expect(parts).toHaveLength(1 + PLAYERS.length * 2);
    expect(parts[0]).toEqual({
      type: 'text',
      text: expect.stringContaining('The Snooze Machine'),
    });
    expect(parts[1]).toEqual({ type: 'text', text: 'ENTRY p1 - Mira:' });
    expect(parts[2]).toEqual({
      type: 'image_url',
      image_url: { url: 'data:image/jpeg;base64,AAAA' },
    });
    expect(parts[3]).toEqual({ type: 'text', text: 'ENTRY p2 - Sam:' });
    expect(parts[4]).toEqual({
      type: 'image_url',
      image_url: { url: 'data:image/jpeg;base64,BBBB' },
    });
  });

  it('refuses to build a request when an entry is missing or empty', () => {
    expect(() => buildJuryMessages(PITCH, PLAYERS, [pitchEntries[0]])).toThrow(/Missing entry/);
    expect(() =>
      buildJuryMessages(PITCH, PLAYERS, [{ playerId: 'p1', kind: 'pitch', text: 'ok' }]),
    ).toThrow(/Missing entry/);
    expect(() =>
      buildJuryMessages(PITCH, PLAYERS, [{ playerId: 'p1', kind: 'pitch', text: '   ' }, pitchEntries[1]]),
    ).toThrow(/Empty pitch/);
    expect(() =>
      buildJuryMessages(SKETCH, PLAYERS, [{ playerId: 'p1', kind: 'sketch' }, sketchEntries[1]]),
    ).toThrow(/Empty drawing/);
  });
});

describe('jury reply parsing', () => {
  const expected = ['p1', 'p2'];

  it('parses a normal JSON reply into ratings in player order', () => {
    const reply = JSON.stringify({
      results: [
        { id: 'p2', fit: 5, craft: 6, spark: 4, verdict: 'Needs a rethink', reason: 'The label does most of the work.' },
        { id: 'p1', fit: 9, craft: 8, spark: 9, verdict: 'Chaotic genius', reason: 'The rocket boots are clear and very funny.' },
      ],
    });
    const scores = parseJuryReply(reply, expected);
    expect(scores).toEqual([
      {
        playerId: 'p1',
        fit: 9,
        craft: 8,
        spark: 9,
        verdict: 'Chaotic genius',
        reason: 'The rocket boots are clear and very funny.',
      },
      {
        playerId: 'p2',
        fit: 5,
        craft: 6,
        spark: 4,
        verdict: 'Needs a rethink',
        reason: 'The label does most of the work.',
      },
    ]);
  });

  it('accepts fenced JSON and JSON wrapped in prose', () => {
    const body = '{"results":[{"id":"p1","fit":8,"craft":7,"spark":8,"verdict":"Sharp","reason":"Clear shapes and a good joke."},{"id":"p2","fit":4,"craft":5,"spark":3,"verdict":"Meh","reason":"Hard to read the labels."}]}';
    expect(parseJuryReply('```json\n' + body + '\n```', expected)).toHaveLength(2);
    expect(parseJuryReply('Here is my verdict:\n' + body + '\nThanks!', expected)).toHaveLength(2);
  });

  it('accepts a top-level array and numeric strings', () => {
    const reply = JSON.stringify([
      { id: 'p1', fit: '8', craft: '7.6', spark: 6, verdict: 'Solid', reason: 'Readable and fun.' },
      { id: 'p2', fit: 4, craft: 4, spark: 4, verdict: 'Okay', reason: 'It answers the brief.' },
    ]);
    const scores = parseJuryReply(reply, expected);
    expect(scores[0]).toMatchObject({ fit: 8, craft: 8, spark: 6 });
  });

  it('clamps and rounds out-of-range scores', () => {
    const reply = JSON.stringify({
      results: [
        { id: 'p1', fit: 17, craft: -2, spark: 9.5, verdict: 'Big', reason: 'Wild numbers from the model.' },
        { id: 'p2', fit: 3, craft: 3, spark: 3, verdict: 'Fine', reason: 'Small but honest.' },
      ],
    });
    const scores = parseJuryReply(reply, expected);
    expect(scores[0]).toMatchObject({ fit: 10, craft: 0, spark: 10 });
  });

  it('keeps an all-zero "Not suitable" verdict', () => {
    const reply = JSON.stringify({
      results: [
        { id: 'p1', fit: 0, craft: 0, spark: 0, verdict: 'Not suitable', reason: 'Not suitable for this game.' },
        { id: 'p2', fit: 6, craft: 5, spark: 7, verdict: 'Good try', reason: 'A clear, cheerful drawing.' },
      ],
    });
    const scores = parseJuryReply(reply, expected);
    expect(scores[0]).toMatchObject({ fit: 0, craft: 0, spark: 0, verdict: 'Not suitable' });
    expect(scores[1].fit).toBe(6);
  });

  it('ignores unknown extra ids and keeps the first copy of a duplicate', () => {
    const reply = JSON.stringify({
      results: [
        { id: 'p1', fit: 8, craft: 8, spark: 8, verdict: 'First', reason: 'First reason for p1.' },
        { id: 'p9', fit: 1, craft: 1, spark: 1, verdict: 'Ghost', reason: 'Unknown player.' },
        { id: 'p1', fit: 1, craft: 1, spark: 1, verdict: 'Second', reason: 'Duplicate should be ignored.' },
        { id: 'p2', fit: 5, craft: 5, spark: 5, verdict: 'Fine', reason: 'Reasonable entry.' },
      ],
    });
    const scores = parseJuryReply(reply, expected);
    expect(scores).toHaveLength(2);
    expect(scores[0].verdict).toBe('First');
  });

  it('throws JuryFormatError on junk, missing entries, missing reasons or bad scores', () => {
    expect(() => parseJuryReply('I loved them all!', expected)).toThrow(JuryFormatError);
    expect(() => parseJuryReply('{"results": "nope"}', expected)).toThrow(JuryFormatError);
    expect(() =>
      parseJuryReply(
        JSON.stringify({
          results: [{ id: 'p1', fit: 8, craft: 8, spark: 8, verdict: 'Good', reason: 'Nice drawing.' }],
        }),
        expected,
      ),
    ).toThrow(/left out an entry/);
    expect(() =>
      parseJuryReply(
        JSON.stringify({
          results: [
            { id: 'p1', fit: 8, craft: 8, spark: 8, verdict: 'Good', reason: '' },
            { id: 'p2', fit: 5, craft: 5, spark: 5, verdict: 'Fine', reason: 'Okay.' },
          ],
        }),
        expected,
      ),
    ).toThrow(/no reason/);
    expect(() =>
      parseJuryReply(
        JSON.stringify({
          results: [
            { id: 'p1', fit: 'great', craft: 8, spark: 8, verdict: 'Good', reason: 'Nice.' },
            { id: 'p2', fit: 5, craft: 5, spark: 5, verdict: 'Fine', reason: 'Okay.' },
          ],
        }),
        expected,
      ),
    ).toThrow(/no usable scores/);
  });

  it('cleans whitespace and length in the verdict and reason', () => {
    const reply = JSON.stringify({
      results: [
        {
          id: 'p1',
          fit: 8,
          craft: 8,
          spark: 8,
          verdict: '  "Chaotic   genius" ',
          reason: '  Line one.\n\n Line two.  ' + 'x'.repeat(400),
        },
        { id: 'p2', fit: 5, craft: 5, spark: 5, verdict: 'Fine', reason: 'Okay.' },
      ],
    });
    const scores = parseJuryReply(reply, expected);
    expect(scores[0].verdict).toBe('Chaotic genius');
    expect(scores[0].reason.startsWith('Line one. Line two. ')).toBe(true);
    expect(scores[0].reason.length).toBeLessThanOrEqual(320);
  });
});
