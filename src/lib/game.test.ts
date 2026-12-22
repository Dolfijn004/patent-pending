import { describe, expect, it } from 'vitest';
import {
  advanceTurn,
  applyScores,
  buildPlayers,
  clampScore,
  computeStandings,
  currentPlayer,
  normalizePitch,
  roundPlace,
  scoreFromCriteria,
  soleWinner,
  sortByScore,
  tieBreakApplied,
  topScorers,
  validatePitch,
  type Brief,
  type Player,
  type RoundRecord,
  type ScoredEntry,
} from './game';

const SKETCH_BRIEF: Brief = {
  id: 's-test',
  kind: 'sketch',
  title: 'Test Brief',
  prompt: 'Draw a test.',
};

function scored(playerId: string, fit: number, craft: number, spark: number): ScoredEntry {
  return applyScores([
    { playerId, fit, craft, spark, verdict: 'Test stamp', reason: `Reason for ${playerId}.` },
  ])[0];
}

function round(brief: Brief, scores: ScoredEntry[]): RoundRecord {
  return {
    brief,
    entries: scores.map((score) =>
      brief.kind === 'sketch'
        ? { playerId: score.playerId, kind: 'sketch', imageDataUrl: 'data:image/jpeg;base64,AAAA' }
        : { playerId: score.playerId, kind: 'pitch', text: 'Test pitch, long enough.' },
    ),
    scores,
    model: 'test/model',
    usage: null,
    costUsd: null,
    calls: 1,
  };
}

const P1: Player = { id: 'p1', name: 'Mira' };
const P2: Player = { id: 'p2', name: 'Sam' };
const P3: Player = { id: 'p3', name: 'Jo' };

describe('scoring', () => {
  it('clamps and rounds jury criteria to whole numbers from 0 to 10', () => {
    expect(clampScore(7.6)).toBe(8);
    expect(clampScore(-3)).toBe(0);
    expect(clampScore(14)).toBe(10);
    expect(clampScore(Number.NaN)).toBe(0);
  });

  it('computes round points as fit x4 + craft x3 + spark x3', () => {
    expect(scoreFromCriteria(9, 7, 8)).toBe(81);
    expect(scoreFromCriteria(10, 10, 10)).toBe(100);
    expect(scoreFromCriteria(0, 0, 0)).toBe(0);
    expect(scoreFromCriteria(11, -2, 5.4)).toBe(40 + 0 + 15);
  });

  it('adds the computed total to each jury rating', () => {
    const scores = applyScores([
      { playerId: 'p1', fit: 9, craft: 7, spark: 8, verdict: 'Genius', reason: 'Because.' },
      { playerId: 'p2', fit: 0, craft: 0, spark: 0, verdict: 'Not suitable', reason: 'Not for this game.' },
    ]);
    expect(scores.map((score) => score.score)).toEqual([81, 0]);
    expect(scores[0].verdict).toBe('Genius');
  });

  it('sorts by score and keeps the players input order for ties', () => {
    const sorted = sortByScore(
      [scored('p3', 5, 5, 5), scored('p1', 9, 9, 9), scored('p2', 5, 5, 5)],
      ['p1', 'p2', 'p3'],
    );
    expect(sorted.map((score) => score.playerId)).toEqual(['p1', 'p2', 'p3']);
  });

  it('gives equal scores a shared place within the round', () => {
    const scores = [scored('p1', 8, 8, 8), scored('p2', 8, 8, 8), scored('p3', 4, 4, 4)];
    expect(roundPlace(scores, scores[0])).toBe(1);
    expect(roundPlace(scores, scores[1])).toBe(1);
    expect(roundPlace(scores, scores[2])).toBe(3);
    const clear = [scored('p1', 9, 9, 9), scored('p2', 5, 5, 5), scored('p3', 1, 1, 1)];
    expect(clear.map((entry) => roundPlace(clear, entry))).toEqual([1, 2, 3]);
  });

  it('finds shared top scorers and gives no win to an all-zero round', () => {
    const scores = [scored('p1', 8, 8, 8), scored('p2', 8, 8, 8), scored('p3', 4, 4, 4)];
    expect(topScorers(scores)).toEqual(['p1', 'p2']);
    expect(soleWinner(topScorers(scores))).toBeNull();
    const zeroes = [scored('p1', 0, 0, 0), scored('p2', 0, 0, 0)];
    expect(topScorers(zeroes)).toEqual([]);
    expect(topScorers([scored('p1', 9, 9, 9), scored('p2', 1, 1, 1)])).toEqual(['p1']);
    expect(soleWinner(topScorers([scored('p1', 9, 9, 9), scored('p2', 1, 1, 1)]))).toBe('p1');
  });
});

describe('player names', () => {
  it('builds players with stable ids and cleaned names', () => {
    const result = buildPlayers(['  Mira  ', 'Sam   the   Second']);
    expect(result.error).toBeNull();
    expect(result.players).toEqual([
      { id: 'p1', name: 'Mira' },
      { id: 'p2', name: 'Sam the Second' },
    ]);
  });

  it('rejects fewer than two players', () => {
    expect(buildPlayers(['Mira']).error).toMatch(/at least 2/i);
  });

  it('rejects empty names, duplicates and names over 16 characters', () => {
    expect(buildPlayers(['Mira', '   ']).error).toMatch(/Player 2 needs a name/);
    expect(buildPlayers(['Mira', 'mira']).error).toMatch(/both called "mira"/);
    expect(buildPlayers(['Mira', 'A very long inventor name']).error).toMatch(/too long/);
  });

  it('accepts at most eight players', () => {
    expect(buildPlayers(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']).players).toHaveLength(8);
    expect(buildPlayers(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i']).error).toMatch(/at most 8/);
  });
});

describe('pitch text', () => {
  it('normalises whitespace and newlines', () => {
    expect(normalizePitch('  Name:  The   Muffler \n\n Pitch: hush. ')).toBe('Name: The Muffler Pitch: hush.');
  });

  it('rejects empty and tiny pitches, accepts a proper one', () => {
    expect(validatePitch('   ')).toMatch(/first/i);
    expect(validatePitch('Too short')).toMatch(/at least 12/);
    expect(validatePitch('The Monday Muffler: one squirt and Mondays go quiet.')).toBeNull();
    expect(validatePitch('x'.repeat(181))).toMatch(/under 180/);
  });
});

describe('turn changes', () => {
  const players = [P1, P2, P3];

  it('walks through every player and ends the round after the last entry', () => {
    let state = { turnIndex: 0, entries: [] as Array<{ playerId: string; kind: 'pitch'; text: string }> };
    expect(currentPlayer(players, state.turnIndex)).toEqual(P1);

    let turn = advanceTurn(state, { playerId: 'p1', kind: 'pitch', text: 'First pitch text.' }, 3);
    expect(turn).toMatchObject({ turnIndex: 1, roundDone: false });
    expect(turn.entries).toHaveLength(1);
    expect(currentPlayer(players, turn.turnIndex)).toEqual(P2);

    turn = advanceTurn(turn, { playerId: 'p2', kind: 'pitch', text: 'Second pitch text.' }, 3);
    expect(turn).toMatchObject({ turnIndex: 2, roundDone: false });
    expect(currentPlayer(players, turn.turnIndex)).toEqual(P3);

    turn = advanceTurn(turn, { playerId: 'p3', kind: 'pitch', text: 'Third pitch text.' }, 3);
    expect(turn).toMatchObject({ turnIndex: 3, roundDone: true });
    expect(turn.entries).toHaveLength(3);
    expect(currentPlayer(players, turn.turnIndex)).toBeNull();
  });

  it('does not mutate the previous state', () => {
    const state = { turnIndex: 0, entries: [] };
    const next = advanceTurn(state, { playerId: 'p1', kind: 'pitch', text: 'Hello there.' }, 2);
    expect(state.entries).toHaveLength(0);
    expect(next.entries).toHaveLength(1);
  });
});

describe('standings', () => {
  const players = [P1, P2, P3];

  it('sums round points, counts round wins and ranks players', () => {
    const rounds = [
      round(SKETCH_BRIEF, [scored('p1', 9, 8, 8), scored('p2', 5, 5, 5), scored('p3', 7, 6, 6)]),
      round(
        { ...SKETCH_BRIEF, id: 's-test-2' },
        [scored('p1', 5, 6, 6), scored('p2', 8, 8, 8), scored('p3', 6, 6, 6)],
      ),
    ];
    const standings = computeStandings(players, rounds);
    expect(standings.map((row) => row.player.id)).toEqual(['p1', 'p2', 'p3']);
    // p1: 84 + 56 = 140, p2: 50 + 80 = 130, p3: 64 + 60 = 124.
    expect(standings.map((row) => row.total)).toEqual([84 + 56, 50 + 80, 64 + 60]);
    expect(standings.map((row) => row.roundWins)).toEqual([1, 1, 0]);
    expect(standings.map((row) => row.rank)).toEqual([1, 2, 3]);
    expect(standings[0].roundScores).toEqual([84, 56]);
    expect(tieBreakApplied(standings)).toBe(false);
  });

  it('shares rank one when total points and round wins are equal', () => {
    const rounds = [
      round(SKETCH_BRIEF, [scored('p1', 10, 10, 10), scored('p2', 2, 2, 2), scored('p3', 5, 5, 5)]),
      round({ ...SKETCH_BRIEF, id: 's-test-2' }, [
        scored('p1', 2, 2, 2),
        scored('p2', 10, 10, 10),
        scored('p3', 5, 5, 5),
      ]),
    ];
    const standings = computeStandings(players, rounds);
    expect(standings.map((row) => row.rank)).toEqual([1, 1, 3]);
    expect(standings[0].total).toBe(standings[1].total);
    expect(standings[0].roundWins).toBe(1);
    expect(standings[1].roundWins).toBe(1);
    expect(tieBreakApplied(standings)).toBe(false);
  });

  it('breaks a points tie by round wins', () => {
    const rounds = [
      round(SKETCH_BRIEF, [scored('p1', 5, 5, 5), scored('p2', 7, 7, 7), scored('p3', 10, 10, 10)]),
      round({ ...SKETCH_BRIEF, id: 's-test-2' }, [
        scored('p1', 10, 10, 10),
        scored('p2', 7, 7, 7),
        scored('p3', 2, 2, 2),
      ]),
    ];
    // p1: 50 + 100 = 150, wins round 2. p2: 70 + 70 = 140. Let p2 tie p1 instead:
    const tied = computeStandings([P1, P2], [
      round(SKETCH_BRIEF, [scored('p1', 4, 4, 4), scored('p2', 6, 6, 6)]),
      round({ ...SKETCH_BRIEF, id: 's-test-2' }, [scored('p1', 6, 6, 6), scored('p2', 4, 4, 4)]),
    ]);
    // Both total 60 and both won one round: shared first place.
    expect(tied.map((row) => row.rank)).toEqual([1, 1]);

    const broken = computeStandings([P1, P2, P3], rounds);
    // p1 = 50 + 100 = 150 (1 win), p3 = 100 + 20 = 120 (1 win), p2 = 70 + 70 = 140 (0 wins)
    expect(broken.map((row) => row.player.id)).toEqual(['p1', 'p2', 'p3']);
    expect(broken.map((row) => row.rank)).toEqual([1, 2, 3]);

    const equalTotal = computeStandings([P1, P2, P3], [
      round(SKETCH_BRIEF, [scored('p1', 4, 4, 4), scored('p2', 5, 5, 5), scored('p3', 7, 7, 7)]),
      round({ ...SKETCH_BRIEF, id: 's-test-2' }, [
        scored('p1', 6, 6, 6),
        scored('p2', 5, 5, 5),
        scored('p3', 1, 1, 1),
      ]),
    ]);
    // p1: 40 + 60 = 100 (1 win: round 2). p2: 50 + 50 = 100 (0 wins). p3: 70 + 10 = 80 (1 win: round 1).
    expect(equalTotal.map((row) => row.player.id)).toEqual(['p1', 'p2', 'p3']);
    expect(equalTotal.map((row) => row.total)).toEqual([100, 100, 80]);
    expect(equalTotal.map((row) => row.roundWins)).toEqual([1, 0, 1]);
    expect(equalTotal.map((row) => row.rank)).toEqual([1, 2, 3]);
    expect(tieBreakApplied(equalTotal)).toBe(true);
  });

  it('keeps players with no points at the bottom', () => {
    const rounds = [
      round(SKETCH_BRIEF, [scored('p1', 8, 8, 8), scored('p2', 0, 0, 0)]),
    ];
    const standings = computeStandings([P1, P2], rounds);
    expect(standings.map((row) => row.player.id)).toEqual(['p1', 'p2']);
    expect(standings[1].total).toBe(0);
  });
});
