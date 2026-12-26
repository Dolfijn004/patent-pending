import { useCallback, useEffect, useState } from 'react';
import { Final } from './components/Final';
import { Header } from './components/Header';
import { Home } from './components/Home';
import { Judging } from './components/Judging';
import { RoundTurn } from './components/RoundTurn';
import { Verdict } from './components/Verdict';
import { FALLBACK_MODELS, fetchTextModels, type TextModel } from './lib/api';
import { pickPlan } from './lib/briefs';
import { CONNECT_NEEDED_NOTE, CONNECT_RETURNED_NOTE, authReturnNote } from './lib/connect';
import {
  advanceTurn,
  type Brief,
  type Entry,
  type Player,
  type RoundRecord,
} from './lib/game';

type View = 'lobby' | 'turn' | 'judging' | 'verdict' | 'final';

interface PolliConnectElement extends HTMLElement {
  apiKey?: string | null;
}

export default function App() {
  const [view, setView] = useState<View>('lobby');
  const [players, setPlayers] = useState<Player[] | null>(null);
  const [plan, setPlan] = useState<Brief[]>([]);
  const [roundIndex, setRoundIndex] = useState(0);
  const [turnIndex, setTurnIndex] = useState(0);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [rounds, setRounds] = useState<RoundRecord[]>([]);
  // Set while a player changes the entry of a round that hit a safety refusal.
  const [editingPlayerId, setEditingPlayerId] = useState<string | null>(null);

  const [apiKey, setApiKey] = useState<string | null>(null);
  const [pulse, setPulse] = useState(false);
  // Remount counter for <polli-connect>. A new value gives the widget fresh state.
  const [connectMount, setConnectMount] = useState(0);
  const [connectNote, setConnectNote] = useState<string | null>(() =>
    authReturnNote(window.location.search),
  );
  const [lobbyHint, setLobbyHint] = useState<string | null>(null);

  const [models, setModels] = useState<TextModel[]>([]);

  // Load the public Pollinations model list once for live prices and titles.
  // The built-in fallback holds the same two non-paid models.
  useEffect(() => {
    const controller = new AbortController();
    fetchTextModels(fetch, controller.signal)
      .then((list) => {
        if (!controller.signal.aborted) setModels(list);
      })
      .catch(() => {
        if (!controller.signal.aborted) setModels([...FALLBACK_MODELS]);
      });
    return () => controller.abort();
  }, []);

  // Read the player's key from the drop-in <polli-connect> element.
  // The element keeps the key in sessionStorage and exposes it as `apiKey`.
  useEffect(() => {
    let disposed = false;
    let removeListener: (() => void) | null = null;
    let interval = 0;

    const attach = () => {
      if (disposed) return true;
      const el = document.querySelector('polli-connect') as PolliConnectElement | null;
      if (!el) return false;
      const sync = () => {
        const next = el.apiKey ?? null;
        setApiKey(next);
        if (next) {
          setConnectNote(null);
          setLobbyHint(null);
        }
      };
      el.addEventListener('change', sync);
      removeListener = () => el.removeEventListener('change', sync);
      sync();
      // The element hydrates its key after the script upgrades it. Poll briefly
      // so a key restored from sessionStorage shows up without a change event.
      let tries = 0;
      interval = window.setInterval(() => {
        sync();
        tries += 1;
        if (customElements.get('polli-connect') || tries > 100) window.clearInterval(interval);
      }, 100);
      return true;
    };

    if (!attach()) {
      let attempts = 0;
      const wait = window.setInterval(() => {
        attempts += 1;
        if (attach() || attempts > 100) window.clearInterval(wait);
      }, 100);
      return () => {
        disposed = true;
        window.clearInterval(wait);
        window.clearInterval(interval);
        removeListener?.();
      };
    }
    return () => {
      disposed = true;
      window.clearInterval(interval);
      removeListener?.();
    };
  }, [connectMount]);

  // The widget remembers that an authorization redirect has started. If the
  // player presses Back from the Pollinations sign-in page, the browser can
  // restore this page from the back-forward cache with that flag still set.
  // Remounting the element restores a working Connect button without a reload.
  useEffect(() => {
    let signInStarted = false;
    const onConnectClick = (event: MouseEvent) => {
      const target = event.target as Element | null;
      if (target && typeof target.closest === 'function' && target.closest('.connect-slot')) {
        signInStarted = true;
      }
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      const el = document.querySelector('polli-connect') as PolliConnectElement | null;
      const wasConnected = Boolean(el?.apiKey);
      setConnectMount((count) => count + 1);
      if (!wasConnected && signInStarted) setConnectNote(CONNECT_RETURNED_NOTE);
      signInStarted = false;
    };
    document.addEventListener('click', onConnectClick, true);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      document.removeEventListener('click', onConnectClick, true);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [view]);

  const promptConnect = useCallback((note: string = CONNECT_NEEDED_NOTE) => {
    setLobbyHint(note);
    setPulse(true);
    const connectRoot = document.querySelector<HTMLElement>('.connect-slot');
    const button = connectRoot?.querySelector<HTMLElement>('button, a');
    if (button) button.focus({ preventScroll: true });
    connectRoot?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    window.setTimeout(() => setPulse(false), 2600);
  }, []);

  const resetToLobby = useCallback(() => {
    setView('lobby');
    setPlayers(null);
    setPlan([]);
    setRoundIndex(0);
    setTurnIndex(0);
    setEntries([]);
    setRounds([]);
    setEditingPlayerId(null);
    setLobbyHint(null);
  }, []);

  const quitToLobby = useCallback(() => {
    if (!window.confirm('Quit this game? Scores will be lost.')) return;
    resetToLobby();
  }, [resetToLobby]);

  const startGame = (named: Player[]) => {
    setPlayers(named);
    setPlan(pickPlan());
    setRoundIndex(0);
    setTurnIndex(0);
    setEntries([]);
    setRounds([]);
    setEditingPlayerId(null);
    setLobbyHint(null);
    setView('turn');
  };

  const handleSubmitEntry = (entry: Entry) => {
    if (!players) return;
    if (editingPlayerId) {
      // Changing one entry after a safety refusal: replace it, keep the rest.
      setEntries((previous) =>
        previous.map((item) => (item.playerId === entry.playerId ? entry : item)),
      );
      setEditingPlayerId(null);
      setView('judging');
      return;
    }
    const next = advanceTurn({ turnIndex, entries }, entry, players.length);
    setEntries(next.entries);
    setTurnIndex(next.turnIndex);
    if (next.roundDone) setView('judging');
  };

  const beginEditEntry = useCallback(
    (playerId: string) => {
      if (!players) return;
      const index = players.findIndex((player) => player.id === playerId);
      if (index < 0) return;
      setTurnIndex(index);
      setEditingPlayerId(playerId);
      setView('turn');
    },
    [players],
  );

  const handleScored = useCallback((record: RoundRecord) => {
    setRounds((previous) => [...previous, record]);
    setView('verdict');
  }, []);

  const handleNextRound = () => {
    if (rounds.length >= plan.length) {
      setView('final');
      return;
    }
    setRoundIndex((index) => index + 1);
    setTurnIndex(0);
    setEntries([]);
    setView('turn');
  };

  const playAgain = () => {
    if (!players || !apiKey) {
      resetToLobby();
      if (!apiKey) promptConnect('Connect again to play another game. It pays for the AI jury.');
      return;
    }
    setPlan(pickPlan());
    setRoundIndex(0);
    setTurnIndex(0);
    setEntries([]);
    setRounds([]);
    setView('turn');
  };

  const inGame = view !== 'lobby';
  const onBrand = () => {
    if (inGame) quitToLobby();
    else window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const brief = plan[roundIndex];
  const current = players ? players[turnIndex] : undefined;

  return (
    <div className="app">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <Header
        connected={Boolean(apiKey)}
        pulse={pulse}
        connectKey={connectMount}
        onBrand={onBrand}
      />
      {connectNote ? (
        <div className="connect-status-row">
          <p className="connect-status" role="status">
            {connectNote}
          </p>
        </div>
      ) : null}

      <main id="main" className="main" tabIndex={-1}>
        {view === 'lobby' || !players || !brief ? (
          <Home
            connected={Boolean(apiKey)}
            models={models}
            hint={lobbyHint}
            onStart={startGame}
            onNeedConnect={() => promptConnect()}
          />
        ) : view === 'turn' && current ? (
          <RoundTurn
            key={`${roundIndex}-${turnIndex}${editingPlayerId ? '-edit' : ''}`}
            plan={plan}
            roundIndex={roundIndex}
            brief={brief}
            player={current}
            playerIndex={turnIndex}
            playerCount={players.length}
            initialEntry={
              editingPlayerId
                ? entries.find((entry) => entry.playerId === editingPlayerId)
                : undefined
            }
            onSubmit={handleSubmitEntry}
            onQuit={quitToLobby}
          />
        ) : view === 'judging' ? (
          <Judging
            plan={plan}
            roundIndex={roundIndex}
            brief={brief}
            players={players}
            entries={entries}
            apiKey={apiKey}
            models={models}
            onScored={handleScored}
            onEditEntry={beginEditEntry}
            onQuit={quitToLobby}
          />
        ) : view === 'verdict' && rounds.length > 0 ? (
          <Verdict
            plan={plan}
            roundIndex={roundIndex}
            record={rounds[rounds.length - 1]}
            players={players}
            models={models}
            onNext={handleNextRound}
            onQuit={quitToLobby}
          />
        ) : (
          <Final
            players={players}
            rounds={rounds}
            models={models}
            onPlayAgain={playAgain}
            onNewPlayers={resetToLobby}
          />
        )}
      </main>

      <footer className="site-footer">
        <a
          className="made-with"
          href="https://pollinations.ai/?ref=badge"
          target="_blank"
          rel="noopener noreferrer"
        >
          <img
            src="https://raw.githubusercontent.com/pollinations/pollinations/main/packages/ui/src/brand/badge-made-with.svg"
            alt="Made with pollinations.ai"
            width="170"
            height="44"
            loading="lazy"
          />
        </a>
        <p className="footer-note">
          No sign-ups, no game server. The browser talks only to Pollinations, and the AI jury is
          paid from your own balance.
        </p>
      </footer>
    </div>
  );
}
