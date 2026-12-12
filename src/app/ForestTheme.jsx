import { formatProgress, knownProgress } from './torrent-model.js';
import React from 'react';
import { ArrowDown, ChevronRight, Clock3 } from 'lucide-react';

export function ForestMark({ className = '' }) {
  return (
    <svg
      className={`forest-mark ${className}`}
      viewBox="0 0 44 44"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id="forest-mark-glow" cx="50%" cy="40%" r="55%">
          <stop stopColor="#efffba" stopOpacity=".9" />
          <stop offset="50%" stopColor="#76d48b" stopOpacity=".4" />
          <stop offset="100%" stopColor="#10251f" stopOpacity="0" />
        </radialGradient>
      </defs>
      {/* Outer botanical ring */}
      <circle cx="22" cy="22" r="20" stroke="currentColor" strokeWidth="1.2" opacity=".35" strokeDasharray="3 3" />
      <circle cx="22" cy="22" r="18" stroke="currentColor" strokeWidth="1.5" opacity=".7" />
      <circle cx="22" cy="18" r="13" fill="url(#forest-mark-glow)" opacity=".45" />

      {/* Ancient Tree: Trunk & Deep Spread Roots */}
      <path
        d="M22 37v-16M19 37c1-3 3-5 3-9M25 37c-1-3-3-5-3-9M15 39c3-1 6-4 7-8M29 39c-3-1-6-4-7-8"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />

      {/* Majestic tiered pine canopy */}
      {/* Top crown */}
      <polygon
        points="22,5 16,13 28,13"
        fill="currentColor"
        fillOpacity=".6"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      {/* Mid tier */}
      <polygon
        points="22,10 13,20 31,20"
        fill="currentColor"
        fillOpacity=".45"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      {/* Bottom tier */}
      <polygon
        points="22,16 10,27 34,27"
        fill="currentColor"
        fillOpacity=".35"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />

      {/* Needle details */}
      <path
        d="M22 7v19M18 12l4-3 4 3M15 18l7-4 7 4M12 25l10-5 10 5"
        stroke="#efffba"
        strokeWidth="0.8"
        opacity=".7"
      />

      {/* Glowing spore at apex */}
      <circle cx="22" cy="5" r="1.5" fill="#efffba" />
    </svg>
  );
}

export function ForestIdentity({ compact = false }) {
  return (
    <div
      className={`forest-identity${compact ? ' compact' : ''}`}
      aria-label="Deluge Deck"
    >
      <ForestMark />
      {!compact && <strong className="forest-wordmark">Deluge Deck</strong>}
    </div>
  );
}

export function ForestStatIcon({ label }) {
  const mark = {
    // Download: Clean downward arrow with elegant twin seedling leaves
    Download: (
      <>
        <path d="M16 6v14m-5-5 5 5 5-5" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M16 9C12 6 10 9 16 11M16 9C20 6 22 9 16 11" fill="currentColor" fillOpacity=".35" />
        <circle cx="16" cy="24" r="1.5" fill="#efffba" />
      </>
    ),
    // Upload: Clean upward arrow with tiered pine boughs
    Upload: (
      <>
        <path d="M16 26V8m-5 5 5-5 5 5" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <polygon points="16,5 12,10 20,10" fill="currentColor" fillOpacity=".4" />
        <circle cx="16" cy="5" r="1.2" fill="#efffba" />
      </>
    ),
    // Connections: Root & node network
    Connections: (
      <>
        <circle cx="16" cy="16" r="3.5" fill="currentColor" fillOpacity=".3" strokeWidth="1.6" />
        <circle cx="8" cy="10" r="2" fill="currentColor" />
        <circle cx="24" cy="10" r="2" fill="currentColor" />
        <circle cx="8" cy="22" r="2" fill="currentColor" />
        <circle cx="24" cy="22" r="2" fill="currentColor" />
        <path d="M16 12.5V6M16 19.5v6M13 14 9.5 11M19 14l3.5-3M13 18l-3.5 3M19 18l3.5 3" strokeWidth="1.4" strokeLinecap="round" opacity=".8" />
        <circle cx="16" cy="16" r="1.2" fill="#efffba" />
      </>
    ),
    // Library: Concentric tree growth rings
    Library: (
      <>
        <circle cx="16" cy="16" r="12" strokeDasharray="3 3" opacity=".5" strokeWidth="1.2" />
        <circle cx="16" cy="16" r="8" strokeWidth="1.4" opacity=".7" />
        <circle cx="16" cy="16" r="4" fill="currentColor" fillOpacity=".4" />
        <circle cx="16" cy="16" r="1.5" fill="#efffba" />
      </>
    ),
  }[label];

  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="forest-stat-icon"
    >
      {mark}
    </svg>
  );
}

export function ForestProgress({ progress, state, id }) {
  const isComplete = progress >= 100;
  const clamped = Math.max(0, Math.min(100, progress));

  return (
    <svg
      className={`forest-progress ${state}${isComplete ? ' complete' : ''}`}
      preserveAspectRatio="none"
      viewBox="0 0 200 20"
      aria-hidden="true"
    >
      <defs>
        {/* Gradient for the living pine sap meter */}
        <linearGradient id={`${id}-sap`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#1b4930" />
          <stop offset="45%" stopColor="#377d50" />
          <stop offset="85%" stopColor="#76d48b" />
          <stop offset="100%" stopColor="#efffba" />
        </linearGradient>
        {/* Clip path for the progress reveal */}
        <clipPath id={`${id}-clip`}>
          <rect width={`${clamped * 2}`} height="20" rx="3" />
        </clipPath>
        {/* Repeating pine needles and leaf pattern */}
        <pattern id={`${id}-leaves`} width="24" height="20" patternUnits="userSpaceOnUse">
          {/* Pine branch stem */}
          <path d="M0 10 Q12 8 24 10" stroke="#a4eaaf" strokeWidth="1.4" fill="none" opacity=".8" />
          {/* Sprouting pine needles */}
          <path d="M4 10 L8 5 M8 10 L12 4 M12 10 L16 5 M16 10 L20 4" stroke="#efffba" strokeWidth="1.1" strokeLinecap="round" opacity=".85" />
          <path d="M4 10 L8 15 M8 10 L12 16 M12 10 L16 15 M16 10 L20 16" stroke="#efffba" strokeWidth="1.1" strokeLinecap="round" opacity=".85" />
          {/* Glowing sap node */}
          <circle cx="12" cy="10" r="1.2" fill="#efffba" />
        </pattern>
      </defs>

      {/* Progress fill */}
      <g clipPath={`url(#${id}-clip)`}>
        <rect width="200" height="20" fill={`url(#${id}-sap)`} />
        <rect width="200" height="20" fill={`url(#${id}-leaves)`} opacity=".7" />
      </g>

      {/* Sprout runner at the leading edge */}
      {clamped > 2 && clamped < 100 && (
        <g transform={`translate(${clamped * 2}, 10)`} className="forest-runner">
          <circle r="3" fill="#efffba" className="forest-bud-glow" />
          <path d="M0 0 L-4 -5 L0 -2 L4 -5 Z" fill="#efffba" />
          <path d="M0 0 L-4 5 L0 2 L4 5 Z" fill="#efffba" />
        </g>
      )}

      {/* Complete bloom starburst */}
      {isComplete && (
        <g transform="translate(192, 10)" opacity=".95">
          <circle r="3.5" fill="#efffba" />
          <path d="M-6 0h12M0-6v12M-4-4l8 8M-4 4l8-8" stroke="#efffba" strokeWidth="1.2" />
        </g>
      )}
    </svg>
  );
}

function ForestFireflies() {
  const count = 16;
  return (
    <div className="forest-fireflies" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => {
        const left = 3 + (i * 19.3) % 94;
        const top = 12 + (i * 17.7) % 76;
        const size = 2 + (i % 3) * 1.5;
        const dur = 4 + (i % 5) * 1.8;
        const delay = -(i * 1.3);
        return (
          <span
            key={i}
            className="forest-firefly"
            style={{
              left: `${left}%`,
              top: `${top}%`,
              width: `${size}px`,
              height: `${size}px`,
              animationDuration: `${dur}s`,
              animationDelay: `${delay}s`,
            }}
          />
        );
      })}
    </div>
  );
}

export function ForestMasthead({ torrents, onOpen, loading, refreshError }) {
  // Queue order breaks ties so an idle pair does not alternate between polls.
  const current = torrents.reduce((best, torrent) => {
    if (torrent.state !== 'Downloading') return best;
    return !best || torrent.download_payload_rate > best.download_payload_rate ? torrent : best;
  }, null);
  const featured = current || torrents.reduce((latest, torrent) =>
    !latest || torrent.time_added > latest.time_added ? torrent : latest, null);
  const Icon = current ? ArrowDown : Clock3;
  const progress = knownProgress(featured?.progress);
  const label = refreshError ? 'Last synced transfer' : current ? 'Downloading now' : 'Recently added';
  return (
    <header className="forest-masthead">
      <ForestFireflies />
      <div className="forest-feature">
        {featured ? <>
          <span className="forest-feature-label"><Icon size={14} aria-hidden="true" />{label}</span>
          <h2><button type="button" title={featured.name} onClick={() => onOpen(featured)}>
            {featured.name}<ChevronRight size={21} aria-hidden="true" />
          </button></h2>
          {Number.isFinite(progress) && <div className="forest-feature-progress">
            <progress value={progress} max="100" aria-label="Transfer progress" aria-valuetext={formatProgress(progress)} />
            <span>{formatProgress(progress)} complete</span>
          </div>}
        </> : <h2>{loading ? 'Loading your library…' : 'Torrent library'}</h2>}
      </div>
    </header>
  );
}
