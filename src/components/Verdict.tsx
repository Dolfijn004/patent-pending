import {
  PITCH_MODEL,
  SKETCH_MODEL,
  formatUsd,
  modelTitle,
  type TextModel,
} from '../lib/api';
import {
  ROUND_KIND_LABEL,
  roundPlace,
  sortByScore,
  topScorers,
  type Brief,
  type Entry,
  type Player,
  type RoundRecord,
} from '../lib/game';
import { RoundTrack } from './Doodles';

interface VerdictProps {
  plan: readonly Brief[];
  roundIndex: number;
  record: RoundRecord;
  players: readonly Player[];
  models: TextModel[];
  onNext: () => void;
  onQuit: () => void;
}

function Criterion({
  label,
  hint,
  value,
  tone,
}: {
  label: string;
  hint: string;
  value: number;
  tone: 'blue' | 'red' | 'gold';
}) {
  return (
    <li className="criterion" title={hint}>
      <span className="crit-name">{label}</span>
      <span className="crit-bar" aria-hidden="true">
        {value > 0 ? <span className={`crit-fill tone-${tone}`} style={{ width: `${value * 10}%` }} /> : null}
      </span>
      <span className="crit-value">
        {value}
        <small>/10</small>
      </span>
    </li>
  );
}

/** Round reveal: every entry with the jury's score, stamp and reason. */
export function Verdict({ plan, roundIndex, record, players, models, onNext, onQuit }: VerdictProps) {
  const { brief } = record;
  const playerOrder = players.map((player) => player.id);
  const ordered = sortByScore(record.scores, playerOrder);
  const top = topScorers(record.scores);
  const playerById = new Map(players.map((player) => [player.id, player]));
  const entryById = new Map<string, Entry>(record.entries.map((entry) => [entry.playerId, entry]));
  const modelId = brief.kind === 'sketch' ? SKETCH_MODEL : PITCH_MODEL;
  const isLast = roundIndex + 1 >= plan.length;

  return (
    <section className="screen verdict-screen" data-testid="verdict" aria-labelledby="verdict-title">
      <div className="screen-top">
        <RoundTrack plan={plan} current={roundIndex} done={roundIndex + 1} />
        <button type="button" className="link-btn" onClick={onQuit}>
          Quit to lobby
        </button>
      </div>

      <header className="verdict-head">
        <p className="eyebrow">
          Round {roundIndex + 1} verdict · {ROUND_KIND_LABEL[brief.kind]}
        </p>
        <h2 className="screen-title" id="verdict-title" tabIndex={-1} autoFocus>
          {brief.title}
        </h2>
        <p className="verdict-sub">{brief.prompt}</p>
      </header>

      <ol className={`verdict-grid count-${ordered.length}`}>
        {ordered.map((score) => {
          const player = playerById.get(score.playerId);
          const entry = entryById.get(score.playerId);
          const isTop = top.includes(score.playerId);
          const place = roundPlace(record.scores, score);
          return (
            <li
              key={score.playerId}
              className={`card verdict-card${isTop ? ' is-top' : ''}`}
              data-testid={`verdict-card-${score.playerId}`}
            >
              <header className="verdict-card-head">
                <span className="rank-badge" aria-label={`Place ${place}`}>
                  #{place}
                </span>
                <h3 className="verdict-player">{player?.name ?? score.playerId}</h3>
                {isTop ? <span className="ribbon">Top of the round</span> : null}
              </header>

              <div className="verdict-body">
                <div className="verdict-entry">
                  {entry?.kind === 'sketch' && entry.imageDataUrl ? (
                    <img
                      className="verdict-img"
                      src={entry.imageDataUrl}
                      alt={`${player?.name ?? 'Player'}'s drawing for ${brief.title}`}
                    />
                  ) : (
                    <blockquote className="verdict-pitch">“{entry?.text ?? ''}”</blockquote>
                  )}
                </div>

                <div className="verdict-meta">
                  <div className="verdict-stamp-row">
                    <span className={`stamp verdict-stamp${score.score === 0 ? ' is-zero' : ''}`}>
                      {score.verdict}
                    </span>
                    <span className="score-big" data-testid={`score-${score.playerId}`}>
                      {score.score}
                      <span>/100</span>
                    </span>
                  </div>
                  <ul className="criteria">
                    <Criterion label="Fit" hint="Answers the brief" value={score.fit} tone="blue" />
                    <Criterion
                      label="Craft"
                      hint={brief.kind === 'sketch' ? 'Clear to read and well made' : 'Well written and specific'}
                      value={score.craft}
                      tone="red"
                    />
                    <Criterion label="Spark" hint="Funny, surprising or memorable" value={score.spark} tone="gold" />
                  </ul>
                </div>
              </div>

              <div className="why">
                <span className="why-tag">Why</span>
                <p className="why-text" data-testid={`reason-${score.playerId}`}>
                  {score.reason}
                </p>
              </div>
            </li>
          );
        })}
      </ol>

      <div className="verdict-foot">
        <p className="formula-note">
          <b>Scoring:</b> Fit × 4 + Craft × 3 + Spark × 3 = up to 100 points. Fit = answers the
          brief · Craft = clear and well made · Spark = funny or surprising.
        </p>
        <p className="spend-note">
          This round: {record.calls} jury {record.calls === 1 ? 'call' : 'calls'} on{' '}
          {modelTitle(models, modelId)} ·{' '}
          {record.costUsd !== null
            ? `about ${formatUsd(record.costUsd)} from reported token usage`
            : 'cost unavailable'}
          .
        </p>
        <button type="button" className="btn btn-primary btn-big" data-testid="next-round" onClick={onNext}>
          {isLast ? 'See who wins' : 'Next round'} <span aria-hidden="true">→</span>
        </button>
      </div>
    </section>
  );
}
