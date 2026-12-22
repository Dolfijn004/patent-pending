import { BulbMark } from './Doodles';

interface HeaderProps {
  connected: boolean;
  pulse: boolean;
  /** Changes when the <polli-connect> element must be remounted with fresh state. */
  connectKey: number;
  onBrand: () => void;
}

/**
 * The page header. It holds the one and only <polli-connect> element, so the
 * Connect button stays mounted on every view.
 */
export function Header({ connected, pulse, connectKey, onBrand }: HeaderProps) {
  return (
    <header className="site-header">
      <a
        className="brand"
        href="./"
        aria-label="Patent Pending — back to the lobby"
        onClick={(event) => {
          event.preventDefault();
          onBrand();
        }}
      >
        <BulbMark />
        <span className="brand-text">
          <span className="brand-name">Patent Pending</span>
          <span className="brand-tag">daft inventions, fairly judged</span>
        </span>
      </a>
      <div className="header-tools">
        {connected ? (
          <span className="pill pill-live">
            <span className="pill-dot" aria-hidden="true" />
            Jury funded
          </span>
        ) : null}
        <div className={`connect-slot${pulse ? ' is-pulsing' : ''}`} id="connect-slot">
          <polli-connect key={connectKey} budget="1" expiry="7" models="text"></polli-connect>
        </div>
      </div>
    </header>
  );
}
