import { useEffect, useRef, useState } from 'react';
import {
  PITCH_MODEL,
  SKETCH_MODEL,
  PollinationsError,
  describeError,
  estimateCost,
  estimateRoundCost,
  formatUsd,
  modelTitle,
  requestJury,
  resolveModel,
  type TextModel,
} from '../lib/api';
import {
  ROUND_KIND_LABEL,
  applyScores,
  type Brief,
  type Entry,
  type Player,
  type RoundRecord,
} from '../lib/game';
import { RoundTrack } from './Doodles';

interface JudgingProps {
  plan: readonly Brief[];
  roundIndex: number;
  brief: Brief;
  players: readonly Player[];
  entries: readonly Entry[];
  apiKey: string | null;
  models: TextModel[];
  onScored: (record: RoundRecord) => void;
  onEditEntry: (playerId: string) => void;
  onQuit: () => void;
}

/**
 * Waiting room while the single batched jury call runs. On failure the entries
 * stay untouched and the player can ask the jury again.
 */
export function Judging({
  plan,
  roundIndex,
  brief,
  players,
  entries,
  apiKey,
  models,
  onScored,
  onEditEntry,
  onQuit,
}: JudgingProps) {
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState<unknown>(null);
  const [running, setRunning] = useState(true);
  const onScoredRef = useRef(onScored);
  onScoredRef.current = onScored;

  const modelId = brief.kind === 'sketch' ? SKETCH_MODEL : PITCH_MODEL;

  useEffect(() => {
    if (!apiKey) {
      setError(new PollinationsError('auth', 'Not connected.'));
      setRunning(false);
      return;
    }
    const controller = new AbortController();
    let active = true;
    setRunning(true);
    setError(null);
    requestJury({ apiKey, brief, players, entries, signal: controller.signal })
      .then((result) => {
        if (!active) return;
        const record: RoundRecord = {
          brief,
          entries: [...entries],
          scores: applyScores(result.scores),
          model: result.model,
          usage: result.usage,
          costUsd: estimateCost(resolveModel(models, modelId), result.usage),
          calls: result.calls,
        };
        onScoredRef.current(record);
      })
      .catch((caught: unknown) => {
        if (!active) return;
        if (caught instanceof PollinationsError && caught.kind === 'aborted') return;
        setError(caught);
        setRunning(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
    // One run per attempt. apiKey changes do not auto-run: the retry button does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  if (!running && error !== null) {
    const friendly = describeError(error);
    const isSafetyRefusal = error instanceof PollinationsError && error.kind === 'policy';
    return (
      <section className="screen judging-screen" aria-labelledby="judging-error-title">
        <div className="screen-top">
          <RoundTrack plan={plan} current={roundIndex} done={roundIndex} />
          <button type="button" className="link-btn" onClick={onQuit}>
            Quit to lobby
          </button>
        </div>
        <div className="card error-card" data-testid="judging-error" role="alert">
          <p className="eyebrow">
            Round {roundIndex + 1} of {plan.length} · {ROUND_KIND_LABEL[brief.kind]}
          </p>
          <h2 className="judging-title" id="judging-error-title" tabIndex={-1} autoFocus>
            {friendly.title}
          </h2>
          <p className="error-body">{friendly.body}</p>
          <p className="error-note">
            All {entries.length} {entries.length === 1 ? 'entry' : 'entries'} for “{brief.title}”{' '}
            {entries.length === 1 ? 'is' : 'are'} still here. Nothing was lost.
          </p>
          {isSafetyRefusal ? (
            <div className="error-edit">
              <p className="error-note">
                Choose an entry to change, then send it back to the jury.
              </p>
              <ul className="entry-edit-list" aria-label="Entries that can be changed">
                {players.map((player) => (
                  <li key={player.id}>
                    <button
                      type="button"
                      className="btn btn-ghost btn-small"
                      data-testid={`edit-entry-${player.id}`}
                      onClick={() => onEditEntry(player.id)}
                    >
                      Change {player.name}'s {brief.kind === 'sketch' ? 'drawing' : 'pitch'}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className="error-actions">
            <button
              type="button"
              className="btn btn-primary"
              data-testid="retry-judging"
              onClick={() => setAttempt((count) => count + 1)}
            >
              Ask the jury again
            </button>
            <button type="button" className="btn btn-ghost" onClick={onQuit}>
              Quit to lobby
            </button>
          </div>
        </div>
      </section>
    );
  }

  const estimate = estimateRoundCost(brief.kind, players.length, resolveModel(models, modelId));

  return (
    <section className="screen judging-screen" data-testid="judging" aria-labelledby="judging-title">
      <div className="screen-top">
        <RoundTrack plan={plan} current={roundIndex} done={roundIndex} />
      </div>
      <div className="card judging-card" aria-live="polite">
        <div className="jury-seal is-thinking" aria-hidden="true">
          <span>JURY</span>
          <b>IN SESSION</b>
          <i>★</i>
        </div>
        <p className="eyebrow">
          Round {roundIndex + 1} of {plan.length} · {ROUND_KIND_LABEL[brief.kind]}
        </p>
        <h2 className="judging-title" id="judging-title" tabIndex={-1} autoFocus>
          The jury is inspecting…
        </h2>
        <p className="judging-brief">
          “{brief.title}” — {brief.prompt}
        </p>
        <p className="judging-copy">
          All {entries.length} {entries.length === 1 ? 'entry goes' : 'entries go'} to{' '}
          <b>{modelTitle(models, modelId)}</b> in one request, so the jury can compare them side by
          side and explain every score. This usually takes a few seconds.
        </p>
        <ul className="jury-file" aria-label="Entries sent to the jury">
          {players.map((player) => (
            <li key={player.id}>
              <span className="file-tick" aria-hidden="true">
                ✓
              </span>
              {player.name}
              <small>{brief.kind === 'sketch' ? 'drawing' : 'pitch'} in</small>
            </li>
          ))}
        </ul>
        <p className="spend-note">
          1 batched jury call · estimated cost for this round:{' '}
          {estimate !== null ? `up to ${formatUsd(estimate)}` : 'shown after judging'}.
        </p>
        <div className="judging-dots" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      </div>
    </section>
  );
}
