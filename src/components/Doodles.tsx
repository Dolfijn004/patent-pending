import type { Brief } from '../lib/game';

/** The Patent Pending mark: a cheerful lightbulb on a stamp-red tile. */
export function BulbMark({ size = 42 }: { size?: number }) {
  return (
    <svg
      className="bulb-mark"
      width={size}
      height={size}
      viewBox="0 0 48 48"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="2" y="2" width="44" height="44" rx="12" fill="#d6492b" stroke="#1e1a15" strokeWidth="3" />
      <path
        d="M24 10c-6.4 0-11.2 4.7-11.2 10.7 0 3.8 2 6.5 4.2 8.4 1 .9 1.8 2 1.8 3.2h10.4c0-1.2.8-2.3 1.8-3.2 2.2-1.9 4.2-4.6 4.2-8.4C35.2 14.7 30.4 10 24 10Z"
        fill="#fffdf7"
        stroke="#1e1a15"
        strokeWidth="2.6"
        strokeLinejoin="round"
      />
      <path d="M19.5 36.5h9M21.2 40.5h5.6" stroke="#1e1a15" strokeWidth="2.6" strokeLinecap="round" />
      <circle cx="20.8" cy="22.5" r="1.5" fill="#1e1a15" />
      <circle cx="27.2" cy="22.5" r="1.5" fill="#1e1a15" />
      <path d="M21 26.4c1.8 1.6 4.2 1.6 6 0" fill="none" stroke="#1e1a15" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

export function PencilIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path
        d="M2.5 13.5l.8-3 7.6-7.6 2.2 2.2-7.6 7.6-3 .8zM10 3.9l2.2 2.2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function QuillIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path
        d="M3 13c1-4 3.4-7.6 9.6-10-.4 4-2 8.4-6.2 9.4-1.2.3-2.2 0-3.4.6zM3 13c1.5-2.6 3.6-4.4 6.4-6"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function CrownIcon({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 24" aria-hidden="true" focusable="false">
      <path
        d="M3 19L1.5 6.5l6.4 4.2L14 3l6.1 7.7 6.4-4.2L25 19H3z"
        fill="#f0b13c"
        stroke="#1e1a15"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      <path d="M4.5 22h19" stroke="#1e1a15" strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="14" cy="12.5" r="1.8" fill="#d6492b" stroke="#1e1a15" strokeWidth="1.3" />
    </svg>
  );
}

/** Four round pills: done, current, upcoming. */
export function RoundTrack({
  plan,
  current,
  done,
}: {
  plan: readonly Brief[];
  current: number;
  done: number;
}) {
  return (
    <ol className="round-track" aria-label={`Round ${Math.min(current + 1, plan.length)} of ${plan.length}`}>
      {plan.map((brief, index) => {
        const state = index < done ? 'done' : index === current ? 'current' : 'todo';
        return (
          <li
            key={brief.id}
            className={`round-pip is-${state} kind-${brief.kind}`}
            aria-current={index === current ? 'step' : undefined}
          >
            <span className="pip-num">{state === 'done' ? '✓' : index + 1}</span>
            <span className="pip-kind">
              {brief.kind === 'sketch' ? <PencilIcon size={12} /> : <QuillIcon size={12} />}
              {brief.kind === 'sketch' ? 'Sketch' : 'Pitch'}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** Lobby artwork: a blueprint brief, a jury verdict card and a round seal. */
export function HeroArt() {
  return (
    <div className="hero-art" aria-hidden="true">
      <div className="art-card art-blueprint">
        <span className="tape tape-left" />
        <span className="tape tape-right" />
        <p className="art-eyebrow">Sketch brief · Round 1</p>
        <p className="art-title">The Snooze Machine</p>
        <svg className="art-doodle" viewBox="0 0 320 190" focusable="false">
          <circle cx="152" cy="80" r="46" fill="rgba(255,253,247,0.08)" stroke="#fffdf7" strokeWidth="4" />
          <path d="M118 48c-10-12-24-12-28-2 9-3 17-1 22 8M186 48c10-12 24-12 28-2-9-3-17-1-22 8" fill="none" stroke="#fffdf7" strokeWidth="4" strokeLinecap="round" />
          <path d="M152 14v14" stroke="#fffdf7" strokeWidth="4" strokeLinecap="round" />
          <circle cx="152" cy="12" r="5" fill="#f0b13c" stroke="#fffdf7" strokeWidth="3" />
          <path d="M152 54v26l20 12" fill="none" stroke="#fffdf7" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="152" cy="80" r="4" fill="#fffdf7" />
          <path d="M152 38v7M190 80h-7M152 122v-7M114 80h7" stroke="#fffdf7" strokeWidth="3" strokeLinecap="round" />
          <path d="M138 122l-8 26M166 122l8 26" stroke="#fffdf7" strokeWidth="4.5" strokeLinecap="round" />
          <path d="M114 160c0-9 6-14 16-14h14c8 3 12 8 14 14z" fill="#f0b13c" stroke="#fffdf7" strokeWidth="3.5" strokeLinejoin="round" />
          <path d="M162 160c0-9 6-14 16-14h14c8 3 12 8 14 14z" fill="#f0b13c" stroke="#fffdf7" strokeWidth="3.5" strokeLinejoin="round" />
          <path d="M62 132h30M50 150h40M70 168h22" stroke="#fffdf7" strokeWidth="3.5" strokeLinecap="round" opacity="0.8" />
          <path d="M258 34l4 10 10 4-10 4-4 10-4-10-10-4 10-4z" fill="#f0b13c" stroke="#fffdf7" strokeWidth="3" strokeLinejoin="round" />
          <path d="M286 152l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" fill="#fffdf7" />
          <path d="M236 112c10-22 30-32 52-24" fill="none" stroke="#fffdf7" strokeWidth="3.5" strokeLinecap="round" strokeDasharray="2 9" />
        </svg>
        <p className="art-caption">“Draw a machine that gets you out of bed with maximum drama.”</p>
      </div>

      <div className="art-card art-verdict">
        <p className="art-eyebrow">Jury verdict</p>
        <div className="art-stamp">Chaotic genius</div>
        <p className="art-score">
          <b>91</b>
          <span>/100</span>
        </p>
        <p className="art-criteria">Fit 9 · Craft 7 · Spark 9</p>
        <p className="art-reason">“The rocket alarm is loud enough to wake the whole street.”</p>
      </div>

      <div className="art-seal">
        <span>AI JURY</span>
        <b>★</b>
        <span>SCORES + WHY</span>
      </div>
      <p className="art-scrawl">pass the phone — no peeking!</p>
    </div>
  );
}

/** Small decorative sparkles used on the verdict and final screens. */
export function Sparks() {
  return (
    <svg className="sparks" viewBox="0 0 120 80" aria-hidden="true" focusable="false">
      <path d="M12 16l4 10 10 4-10 4-4 10-4-10-10-4 10-4z" fill="#f0b13c" stroke="#1e1a15" strokeWidth="2.4" strokeLinejoin="round" />
      <path d="M96 8l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" fill="#d6492b" stroke="#1e1a15" strokeWidth="2.2" strokeLinejoin="round" />
      <path d="M92 54l2.5 6 6 2.5-6 2.5-2.5 6-2.5-6-6-2.5 6-2.5z" fill="#21408f" stroke="#1e1a15" strokeWidth="2" strokeLinejoin="round" />
    </svg>
  );
}
