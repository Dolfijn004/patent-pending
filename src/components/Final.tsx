import { PITCH_MODEL, SKETCH_MODEL, formatUsd, modelTitle, type TextModel } from '../lib/api';
import {
  computeStandings,
  tieBreakApplied,
  type Player,
  type RoundRecord,
} from '../lib/game';
import { CrownIcon, Sparks } from './Doodles';

interface FinalProps {
  players: readonly Player[];
  rounds: readonly RoundRecord[];
  models: TextModel[];
  onPlayAgain: () => void;
  onNewPlayers: () => void;
}

/** Final standings, winner banner, round-by-round points and total spend. */
export function Final({ players, rounds, models, onPlayAgain, onNewPlayers }: FinalProps) {
  const standings = computeStandings(players, rounds);
  const winners = standings.filter((row) => row.rank === 1);
  const winnerNames = winners.map((row) => row.player.name);
  const tied = winners.length > 1;
  const costKnown = rounds.length > 0 && rounds.every((round) => round.costUsd !== null);
  const totalCost = rounds.reduce((sum, round) => sum + (round.costUsd ?? 0), 0);
  const totalCalls = rounds.reduce((sum, round) => sum + round.calls, 0);
  const usedTieBreak = tieBreakApplied(standings);

  return (
    <section className="screen final-screen" data-testid="final" aria-labelledby="final-title">
      <header className="final-banner card">
        <Sparks />
        <div className="final-banner-copy">
          <p className="eyebrow">
            Final results · {rounds.length} rounds
          </p>
          <h2 className="screen-title" id="final-title" tabIndex={-1} autoFocus>
            {tied ? 'A shared win!' : 'Winner!'}
          </h2>
          <p className="winner-name" data-testid="winner-name">
            {winnerNames.join(' & ')}
          </p>
          <p className="winner-sub">
            {tied
              ? 'Perfectly level. Share the crown and the last biscuit.'
              : `${winners[0]?.total ?? 0} points and the Patent Pending crown.`}
          </p>
        </div>
        <div className="prize-seal" aria-hidden="true">
          <span>PATENT</span>
          <b>GRANTED</b>
          <i>★</i>
        </div>
      </header>

      <ol className="card standing-card" aria-label="Final standings">
        {standings.map((row) => (
          <li
            key={row.player.id}
            className={`standing-row${row.rank === 1 ? ' is-winner' : ''}`}
            data-testid={`standing-${row.player.id}`}
          >
            <span className="standing-rank" aria-label={`Rank ${row.rank}`}>
              {row.rank === 1 ? <CrownIcon /> : `#${row.rank}`}
            </span>
            <div className="standing-who">
              <h3>{row.player.name}</h3>
              <p>
                {rounds
                  .map((round, index) => {
                    const kind = round.brief.kind === 'sketch' ? 'Sketch' : 'Pitch';
                    return `R${index + 1} ${kind} ${row.roundScores[index] ?? '–'}`;
                  })
                  .join(' · ')}
              </p>
            </div>
            <span className="standing-wins">
              {row.roundWins} round win{row.roundWins === 1 ? '' : 's'}
            </span>
            <span className="standing-total" data-testid={`total-${row.player.id}`}>
              {row.total}
              <small> pts</small>
            </span>
          </li>
        ))}
      </ol>

      {usedTieBreak ? (
        <p className="tie-note">
          Level on points? Round wins break the tie. Same points and same round wins means a shared
          place.
        </p>
      ) : null}

      <p className="spend-note final-spend">
        Total spend: {costKnown ? `about ${formatUsd(totalCost)}` : 'cost unavailable'} for{' '}
        {totalCalls} jury {totalCalls === 1 ? 'call' : 'calls'}, estimated from reported token usage
        and paid from your own Pollinations balance. Jury: {modelTitle(models, SKETCH_MODEL)} for
        sketches, {modelTitle(models, PITCH_MODEL)} for pitches.
      </p>

      <div className="final-actions">
        <button
          type="button"
          className="btn btn-primary btn-big"
          data-testid="play-again"
          onClick={onPlayAgain}
        >
          Play again with these players
        </button>
        <button type="button" className="btn btn-ghost" data-testid="new-players" onClick={onNewPlayers}>
          Change players
        </button>
      </div>
    </section>
  );
}
