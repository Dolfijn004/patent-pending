import { useMemo, useState } from 'react';
import {
  PITCH_MODEL,
  SKETCH_MODEL,
  estimateGameCost,
  formatUsd,
  modelTitle,
  type TextModel,
} from '../lib/api';
import {
  MAX_NAME_LENGTH,
  MAX_PLAYERS,
  MIN_PLAYERS,
  buildPlayers,
  type Player,
} from '../lib/game';
import { BulbMark, HeroArt, PencilIcon, QuillIcon } from './Doodles';

interface HomeProps {
  connected: boolean;
  models: TextModel[];
  hint: string | null;
  onStart: (players: Player[]) => void;
  onNeedConnect: () => void;
}

/** Lobby: how the game works, who is playing, and the big start button. */
export function Home({ connected, models, hint, onStart, onNeedConnect }: HomeProps) {
  const [names, setNames] = useState<string[]>(['', '']);
  const [error, setError] = useState<string | null>(null);

  const estimate = useMemo(() => estimateGameCost(names.length, models), [names.length, models]);

  const handleStart = () => {
    const draft = buildPlayers(names);
    if (draft.error || !draft.players) {
      setError(draft.error ?? 'Check the names first.');
      return;
    }
    setError(null);
    if (!connected) {
      onNeedConnect();
      return;
    }
    onStart(draft.players);
  };

  const updateName = (index: number, value: string) => {
    setNames((current) => current.map((name, i) => (i === index ? value : name)));
    if (error) setError(null);
  };

  const addPlayer = () => {
    if (names.length >= MAX_PLAYERS) return;
    setNames((current) => [...current, '']);
    if (error) setError(null);
  };

  const removePlayer = (index: number) => {
    setNames((current) => current.filter((_, i) => i !== index));
    if (error) setError(null);
  };

  return (
    <>
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-copy">
          <p className="eyebrow">A party game · 2–8 players · one device</p>
          <h1 className="hero-title" id="hero-title">
            Invent something <em>daft</em>.<br />
            The AI jury will tell you why it's brilliant.
          </h1>
          <p className="lede">
            Four rounds of gloriously unnecessary inventions. Draw one, pitch one, then pass the
            device. When everyone's entry is in, the jury scores them side by side and explains
            every verdict in plain words.
          </p>
          <ul className="trait-row" aria-label="Game highlights">
            <li>
              <PencilIcon size={16} /> Sketch rounds
            </li>
            <li>
              <QuillIcon size={16} /> Pitch rounds
            </li>
            <li>
              <span className="trait-stamp" aria-hidden="true">★</span> AI reasons, not just points
            </li>
            <li>
              <BulbMark size={20} /> No peeking
            </li>
          </ul>
        </div>
        <HeroArt />
      </section>

      <section className="lobby-grid" aria-label="Game setup">
        <div className="card setup-card">
          <div className="card-head">
            <span className="step-num">1</span>
            <div>
              <h2 className="card-title">Who's playing?</h2>
              <p className="card-sub">Names go on the patent application. Two inventors minimum, eight maximum.</p>
            </div>
          </div>

          <div className="player-rows">
            {names.map((name, index) => (
              <div className="player-row" key={index}>
                <span className="player-num" aria-hidden="true">
                  {index + 1}
                </span>
                <label className="sr-only" htmlFor={`player-name-${index}`}>
                  Player {index + 1} name
                </label>
                <input
                  id={`player-name-${index}`}
                  data-testid={`player-name-${index}`}
                  className="text-input"
                  type="text"
                  value={name}
                  maxLength={MAX_NAME_LENGTH}
                  placeholder={index === 0 ? 'e.g. Mira' : index === 1 ? 'e.g. Sam' : 'Another inventor'}
                  autoComplete="off"
                  autoCapitalize="words"
                  spellCheck={false}
                  onChange={(event) => updateName(index, event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') handleStart();
                  }}
                />
                {names.length > MIN_PLAYERS ? (
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={`Remove player ${index + 1}`}
                    onClick={() => removePlayer(index)}
                  >
                    ×
                  </button>
                ) : null}
              </div>
            ))}
          </div>

          <div className="player-actions">
            <button
              type="button"
              className="btn btn-ghost btn-small"
              data-testid="add-player"
              onClick={addPlayer}
              disabled={names.length >= MAX_PLAYERS}
            >
              + Add player
            </button>
            <span className="player-count">
              {names.length} of {MAX_PLAYERS} inventors
            </span>
          </div>

          {error ? (
            <p className="form-error" role="alert" data-testid="name-error">
              {error}
            </p>
          ) : null}
          {hint ? (
            <p className="form-hint" role="status" data-testid="connect-hint">
              {hint}
            </p>
          ) : null}

          <button
            type="button"
            className="btn btn-primary btn-big start-btn"
            data-testid="start-game"
            onClick={handleStart}
          >
            Start the game <span aria-hidden="true">→</span>
          </button>
          <p className="form-note">
            {connected
              ? 'Connected. Every jury call is paid from your own Pollinations balance — quest credit works.'
              : 'Sign in once with Pollinations (Connect, top right). It pays for the AI jury from your own balance.'}
          </p>
        </div>

        <aside className="card how-card" aria-labelledby="how-title">
          <div className="card-head">
            <span className="step-num step-num-blue">2</span>
            <div>
              <h2 className="card-title" id="how-title">How a game runs</h2>
              <p className="card-sub">Four rounds, about ten minutes, zero mercy from the jury.</p>
            </div>
          </div>

          <ol className="round-strip" aria-label="Round order">
            <li className="kind-sketch">
              <b>1</b>
              <PencilIcon size={15} /> Sketch
            </li>
            <li className="kind-pitch">
              <b>2</b>
              <QuillIcon size={15} /> Pitch
            </li>
            <li className="kind-sketch">
              <b>3</b>
              <PencilIcon size={15} /> Sketch
            </li>
            <li className="kind-pitch">
              <b>4</b>
              <QuillIcon size={15} /> Pitch
            </li>
          </ol>

          <ul className="how-list">
            <li>
              <b>Everyone gets the same brief.</b> Take turns on this device. The next player only
              sees the brief after you send your entry.
            </li>
            <li>
              <b>Sketch on the canvas or type a pitch.</b> One drawing or one product name plus a
              one-line pitch per player, per round.
            </li>
            <li>
              <b>One batched jury call per round.</b> The AI sees every entry together and returns
              Fit /10, Craft /10, Spark /10, a verdict stamp and a concrete reason for each.
            </li>
            <li>
              <b>Points follow the jury.</b> Fit × 4 + Craft × 3 + Spark × 3 makes up to 100 points
              a round. Most points after four rounds wins; round wins break a points tie.
            </li>
          </ul>

          <div className="jury-box">
            <p className="jury-box-title">The jury</p>
            <p>
              <b>Sketch rounds:</b> {modelTitle(models, SKETCH_MODEL)} (vision model).{' '}
              <b>Pitch rounds:</b> {modelTitle(models, PITCH_MODEL)} (text model). Both are standard
              models with <code>paid_only: false</code>, so quest credit can pay for them.
            </p>
            <p className="jury-estimate" data-testid="cost-estimate">
              {estimate !== null
                ? `For ${names.length} player${names.length === 1 ? '' : 's'}: up to ${formatUsd(estimate)} for all four rounds.`
                : 'The exact cost is shown after every round.'}{' '}
              The real spend comes from the token usage Pollinations reports.
            </p>
          </div>
        </aside>
      </section>
    </>
  );
}
