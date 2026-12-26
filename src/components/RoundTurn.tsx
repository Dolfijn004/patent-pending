import { useRef, useState } from 'react';
import {
  MAX_PITCH_LENGTH,
  MIN_PITCH_LENGTH,
  ROUND_KIND_LABEL,
  normalizePitch,
  validatePitch,
  type Brief,
  type Entry,
  type Player,
} from '../lib/game';
import { DrawBoard, type DrawBoardHandle } from './DrawBoard';
import { RoundTrack } from './Doodles';

interface RoundTurnProps {
  plan: readonly Brief[];
  roundIndex: number;
  brief: Brief;
  player: Player;
  playerIndex: number;
  playerCount: number;
  /** Existing entry when a player goes back to change it after a safety refusal. */
  initialEntry?: Entry;
  onSubmit: (entry: Entry) => void;
  onQuit: () => void;
}

/**
 * One player's turn: first a handoff curtain so the device can be passed, then
 * the brief and the sketch or pitch editor. A new key per turn remounts it, so
 * every turn starts clean.
 */
export function RoundTurn({
  plan,
  roundIndex,
  brief,
  player,
  playerIndex,
  playerCount,
  initialEntry,
  onSubmit,
  onQuit,
}: RoundTurnProps) {
  const editing = Boolean(initialEntry);
  const [started, setStarted] = useState(false);
  const [hasInk, setHasInk] = useState(
    initialEntry?.kind === 'sketch' && Boolean(initialEntry.imageDataUrl),
  );
  const [pitch, setPitch] = useState(initialEntry?.kind === 'pitch' ? (initialEntry.text ?? '') : '');
  const [error, setError] = useState<string | null>(null);
  const boardRef = useRef<DrawBoardHandle>(null);

  const roundLabel = `Round ${roundIndex + 1} of ${plan.length} · ${ROUND_KIND_LABEL[brief.kind]}`;

  if (!started) {
    return (
      <section className="screen handoff-screen" data-testid="handoff" aria-labelledby="handoff-title">
        <div className="screen-top">
          <RoundTrack plan={plan} current={roundIndex} done={roundIndex} />
          <button type="button" className="link-btn" onClick={onQuit}>
            Quit to lobby
          </button>
        </div>
        <div className="card handoff-card">
          <p className="eyebrow">{roundLabel}</p>
          <h2 className="handoff-title" id="handoff-title" tabIndex={-1} autoFocus>
            Pass the device to <span className="name-emph">{player.name}</span>
          </h2>
          <p className="handoff-copy">
            {editing
              ? 'The jury blocked this round. Pass the device back to change the entry, then send it again.'
              : 'Everyone gets the same brief. Keep your idea secret until the jury has spoken.'}
          </p>
          <button
            type="button"
            className="btn btn-primary btn-big"
            data-testid="handoff-cta"
            onClick={() => setStarted(true)}
          >
            {editing ? `I'm ${player.name} — change my entry` : `I'm ${player.name} — show my brief`}
          </button>
          <p className="turn-counter">
            Player {playerIndex + 1} of {playerCount} · no peeking
          </p>
        </div>
      </section>
    );
  }

  const submitSketch = () => {
    const imageDataUrl = boardRef.current?.exportJpeg();
    if (!imageDataUrl) {
      setError('Draw something first — the jury needs to see your invention.');
      return;
    }
    setError(null);
    onSubmit({ playerId: player.id, kind: 'sketch', imageDataUrl });
  };

  const submitPitch = () => {
    const problem = validatePitch(pitch);
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    onSubmit({ playerId: player.id, kind: 'pitch', text: normalizePitch(pitch) });
  };

  const canSubmit = brief.kind === 'sketch' ? hasInk : pitch.trim().length > 0;

  return (
    <section className="screen turn-screen" data-testid="turn-editor" aria-labelledby="turn-heading">
      <div className="screen-top">
        <RoundTrack plan={plan} current={roundIndex} done={roundIndex} />
        <button type="button" className="link-btn" onClick={onQuit}>
          Quit to lobby
        </button>
      </div>

      <article className={`card brief-card kind-${brief.kind}`}>
        <div className="brief-head">
          <span className="kind-tag">
            {brief.kind === 'sketch' ? 'Sketch brief' : 'Pitch brief'}
          </span>
          <span className="player-chip">
            <b>{player.name}</b> · player {playerIndex + 1} of {playerCount}
          </span>
        </div>
        <h2 className="brief-title" id="turn-heading" tabIndex={-1} autoFocus>
          {brief.title}
        </h2>
        <p className="brief-prompt">{brief.prompt}</p>
        <p className="brief-tip">
          {brief.kind === 'sketch'
            ? editing
              ? 'Change your drawing, then send it back to the jury. Labels count as part of the picture.'
              : 'Draw it, label it, make the joke land. Your sheet goes to the jury as a picture.'
            : editing
              ? `Change the product name and pitch (max ${MAX_PITCH_LENGTH} characters), then send it back to the jury.`
              : `Write the product name and a one-line pitch (max ${MAX_PITCH_LENGTH} characters). One shot — no edits after you send.`}
        </p>
      </article>

      {brief.kind === 'sketch' ? (
        <>
          <DrawBoard
            ref={boardRef}
            initialImage={initialEntry?.kind === 'sketch' ? initialEntry.imageDataUrl : undefined}
            onInkChange={(ink) => {
              setHasInk(ink);
              if (ink && error) setError(null);
            }}
          />
          <div className="turn-actions">
            <button
              type="button"
              className="btn btn-primary btn-big"
              data-testid="submit-entry"
              disabled={!hasInk}
              onClick={submitSketch}
            >
              Send my sketch to the jury
            </button>
            <p
              className={`turn-note${error ? ' is-error' : ''}`}
              role={error ? 'alert' : undefined}
              data-testid="turn-note"
            >
              {error ??
                (hasInk
                  ? editing
                    ? 'Happy with it? It goes back to the jury.'
                    : 'Happy with it? Once you send, the device moves on.'
                  : 'Your sheet is blank. Draw something first.')}
            </p>
          </div>
        </>
      ) : (
        <>
          <div className="card pitch-box">
            <label className="pitch-label" htmlFor="pitch-input">
              Your product name and one-line pitch
            </label>
            <textarea
              id="pitch-input"
              data-testid="pitch-input"
              className="pitch-input"
              value={pitch}
              rows={4}
              maxLength={MAX_PITCH_LENGTH}
              placeholder={'Name: The Monday Muffler\nPitch: One squirt and Mondays go quiet.'}
              onChange={(event) => {
                setPitch(event.target.value);
                if (error) setError(null);
              }}
            />
            <div className="pitch-meta">
              <span>
                {pitch.trim().length} / {MAX_PITCH_LENGTH} characters
              </span>
              <span>At least {MIN_PITCH_LENGTH} characters</span>
            </div>
          </div>
          <div className="turn-actions">
            <button
              type="button"
              className="btn btn-primary btn-big"
              data-testid="submit-entry"
              disabled={!canSubmit}
              onClick={submitPitch}
            >
              Send my pitch to the jury
            </button>
            <p
              className={`turn-note${error ? ' is-error' : ''}`}
              role={error ? 'alert' : undefined}
              data-testid="turn-note"
            >
              {error ??
                (editing
                  ? 'Change what you need, then send it back to the jury.'
                  : 'Read it once. Once you send, the device moves on.')}
            </p>
          </div>
        </>
      )}
    </section>
  );
}
