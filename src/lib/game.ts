/**
 * Pure game rules for Patent Pending: players, turns, entries, scoring and
 * standings. No React and no network here, so every rule is easy to test.
 */

export type RoundKind = 'sketch' | 'pitch';

export interface Player {
  id: string;
  name: string;
}

export interface Brief {
  id: string;
  kind: RoundKind;
  title: string;
  prompt: string;
}

export interface Entry {
  playerId: string;
  kind: RoundKind;
  /** Pitch entry: the typed product name and one-line pitch. */
  text?: string;
  /** Sketch entry: a JPEG data URL made from the drawing canvas. */
  imageDataUrl?: string;
}

/** The jury's raw rating for one entry. Sub-scores are whole numbers 0-10. */
export interface JuryScore {
  playerId: string;
  fit: number;
  craft: number;
  spark: number;
  verdict: string;
  reason: string;
}

export interface ScoredEntry extends JuryScore {
  /** Computed by the app from the jury's sub-scores: fit*4 + craft*3 + spark*3 (0-100). */
  score: number;
}

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
}

export interface RoundRecord {
  brief: Brief;
  entries: Entry[];
  scores: ScoredEntry[];
  /** Model that judged the round (as reported by the API, or the requested id). */
  model: string;
  usage: TokenUsage | null;
  /** Estimated dollar cost from reported token usage and model prices. */
  costUsd: number | null;
  /** Number of jury requests this round needed (format retries included). */
  calls: number;
}

export interface Standing {
  player: Player;
  total: number;
  roundWins: number;
  roundScores: Array<number | null>;
  rank: number;
}

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;
export const MAX_NAME_LENGTH = 16;
export const MIN_PITCH_LENGTH = 12;
export const MAX_PITCH_LENGTH = 180;
export const ROUND_COUNT = 4;

export const ROUND_KIND_LABEL: Record<RoundKind, string> = {
  sketch: 'Sketch',
  pitch: 'Pitch',
};

export function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(10, Math.max(0, Math.round(value)));
}

/** Round points from the three jury criteria. Fit weighs most, then craft and spark. */
export function scoreFromCriteria(fit: number, craft: number, spark: number): number {
  return clampScore(fit) * 4 + clampScore(craft) * 3 + clampScore(spark) * 3;
}

export interface PlayerDraftResult {
  players: Player[] | null;
  error: string | null;
}

/** Validates the lobby names and turns them into players with stable ids p1..p8. */
export function buildPlayers(names: readonly string[]): PlayerDraftResult {
  const cleaned = names.map((raw) =>
    raw
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  );
  if (cleaned.length < MIN_PLAYERS) {
    return { players: null, error: `Add at least ${MIN_PLAYERS} players.` };
  }
  if (cleaned.length > MAX_PLAYERS) {
    return { players: null, error: `A game holds at most ${MAX_PLAYERS} players.` };
  }
  for (let i = 0; i < cleaned.length; i += 1) {
    const name = cleaned[i];
    if (!name) {
      return { players: null, error: `Player ${i + 1} needs a name.` };
    }
    if (name.length > MAX_NAME_LENGTH) {
      return {
        players: null,
        error: `Player ${i + 1}'s name is too long (max ${MAX_NAME_LENGTH} characters).`,
      };
    }
    const earlier = cleaned.slice(0, i).find((other) => other.toLowerCase() === name.toLowerCase());
    if (earlier) {
      return {
        players: null,
        error: `Two players are both called "${name}". Give them different names.`,
      };
    }
  }
  return {
    players: cleaned.map((name, index) => ({ id: `p${index + 1}`, name })),
    error: null,
  };
}

/** Trimmed, single-line pitch text as it is stored and sent to the jury. */
export function normalizePitch(raw: string): string {
  return raw
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Client-side guard against empty or tiny pitches. Nonsense is for the jury to judge. */
export function validatePitch(raw: string): string | null {
  const text = normalizePitch(raw);
  if (!text) return 'Write your product name and one-line pitch first.';
  if (text.length < MIN_PITCH_LENGTH) {
    return `Give the jury a bit more: at least ${MIN_PITCH_LENGTH} characters, with a name and a one-line pitch.`;
  }
  if (text.length > MAX_PITCH_LENGTH) {
    return `Keep it under ${MAX_PITCH_LENGTH} characters.`;
  }
  return null;
}

export interface TurnState {
  turnIndex: number;
  entries: Entry[];
}

export interface TurnResult extends TurnState {
  /** True after the last player of the round has submitted. */
  roundDone: boolean;
}

/** Adds one player's entry and moves the turn to the next player. */
export function advanceTurn(state: TurnState, entry: Entry, playerCount: number): TurnResult {
  const entries = [...state.entries, entry];
  const turnIndex = state.turnIndex + 1;
  return { turnIndex, entries, roundDone: turnIndex >= playerCount };
}

export function currentPlayer(players: readonly Player[], turnIndex: number): Player | null {
  return players[turnIndex] ?? null;
}

/** Adds the computed total (0-100) to each jury rating, keeping the player order. */
export function applyScores(ratings: readonly JuryScore[]): ScoredEntry[] {
  return ratings.map((rating) => {
    const fit = clampScore(rating.fit);
    const craft = clampScore(rating.craft);
    const spark = clampScore(rating.spark);
    return {
      playerId: rating.playerId,
      fit,
      craft,
      spark,
      verdict: rating.verdict,
      reason: rating.reason,
      score: scoreFromCriteria(fit, craft, spark),
    };
  });
}

/** Highest score first; equal scores stay in the players' input order. */
export function sortByScore(scores: readonly ScoredEntry[], playerOrder: readonly string[]): ScoredEntry[] {
  const order = new Map(playerOrder.map((id, index) => [id, index]));
  return [...scores].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return (order.get(a.playerId) ?? 999) - (order.get(b.playerId) ?? 999);
  });
}

/** Player ids that share the best score of the round. A round with only zeroes has no winner. */
export function topScorers(scores: readonly ScoredEntry[]): string[] {
  if (scores.length === 0) return [];
  const best = Math.max(...scores.map((entry) => entry.score));
  if (best <= 0) return [];
  return scores.filter((entry) => entry.score === best).map((entry) => entry.playerId);
}

/** Shared 1-based place within one round: 1 plus the number of entries with a higher score. */
export function roundPlace(scores: readonly ScoredEntry[], entry: ScoredEntry): number {
  let better = 0;
  for (const other of scores) if (other.score > entry.score) better += 1;
  return 1 + better;
}

/**
 * Final standings: sum of round points. Equal totals are broken by round wins
 * (being top scorer of a round). If total and round wins are both equal, the
 * players share the rank. Stable for players without any rounds yet.
 */
export function computeStandings(players: readonly Player[], rounds: readonly RoundRecord[]): Standing[] {
  const rows = players.map((player, order) => {
    const roundScores = rounds.map((round) => {
      const found = round.scores.find((score) => score.playerId === player.id);
      return found ? found.score : null;
    });
    const total = roundScores.reduce<number>((sum, value) => sum + (value ?? 0), 0);
    const roundWins = rounds.reduce((wins, round) => {
      const scored = round.scores.find((score) => score.playerId === player.id);
      return wins + (scored && topScorers(round.scores).includes(player.id) ? 1 : 0);
    }, 0);
    return { player, total, roundWins, roundScores, rank: 0, order };
  });

  rows.sort((a, b) => b.total - a.total || b.roundWins - a.roundWins || a.order - b.order);
  let rank = 0;
  rows.forEach((row, index) => {
    const previous = rows[index - 1];
    if (index === 0) rank = 1;
    else if (row.total !== previous.total || row.roundWins !== previous.roundWins) rank = index + 1;
    row.rank = rank;
  });
  return rows.map(({ order: _order, ...standing }) => standing);
}

/** True when round wins were needed to split players with the same total. */
export function tieBreakApplied(standings: readonly Standing[]): boolean {
  return standings.some((row, index) => {
    if (index === 0) return false;
    const previous = standings[index - 1];
    return row.total === previous.total && row.rank !== previous.rank;
  });
}

/** A round is won by one player only when a single id is top scorer. */
export function soleWinner(ids: readonly string[]): string | null {
  return ids.length === 1 ? ids[0] : null;
}
