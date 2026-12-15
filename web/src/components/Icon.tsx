// LeakTrace pictograms. Solid, filled, two-tone: the main shape takes currentColor and
// the accent part takes --icon-accent. Drawn on a 24px grid for this project.
type Part = { d: string; acc?: boolean; stroke?: boolean }

const ICONS: Record<string, Part[]> = {
  cabinet: [
    { d: 'M4 3h16v18H4z M6 5v6h12V5z M6 13v6h12v-6z' },
    { d: 'M10 7h4v2h-4z M10 15h4v2h-4z', acc: true },
  ],
  key: [
    { d: 'M8 7a5 5 0 1 1 0 10A5 5 0 0 1 8 7z M8 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4z M13 10.5h8v3h-8z' },
    { d: 'M16 13.5h2v3h-2z M19 13.5h2v2h-2z', acc: true },
  ],
  magnifier: [
    { d: 'M10 3.5a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13z M10 6a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M14.6 13.2l6.2 6.2-1.6 1.6-6.2-6.2z' },
    { d: 'M7.5 8.6h5v1.4h-5z M7.5 11h3.4v1.4H7.5z', acc: true },
  ],
  upload: [{ d: 'M3 15h4v3h10v-3h4v6H3z' }, { d: 'M12 3l5 5h-3v6h-4V8H7z', acc: true }],
  download: [{ d: 'M3 15h4v3h10v-3h4v6H3z' }, { d: 'M10 3h4v6h3l-5 5-5-5h3z', acc: true }],
  transfer: [
    { d: 'M3 5.5h11V3l6 4-6 4V8.5H3z' },
    { d: 'M21 15.5H10V13l-6 4 6 4v-2.5h11z', acc: true },
  ],
  revoke: [
    { d: 'M4 4h16v16H4z M6 6v12h12V6z' },
    {
      d: 'M8.2 7l3.8 3.8L15.8 7 17 8.2 13.2 12l3.8 3.8-1.2 1.2-3.8-3.8L8.2 17 7 15.8l3.8-3.8L7 8.2z',
      acc: true,
    },
  ],
  sync: [
    { d: 'M12 4a8 8 0 0 1 7.4 5H22l-3.5 4.5L15 9h2.1A5.5 5.5 0 0 0 6.6 10.5L4.2 9.8A8 8 0 0 1 12 4z' },
    { d: 'M12 20a8 8 0 0 1-7.4-5H2l3.5-4.5L9 15H6.9a5.5 5.5 0 0 0 10.5-1.5l2.4.7A8 8 0 0 1 12 20z', acc: true },
  ],
  coin: [
    { d: 'M12 4a8 8 0 1 1 0 16 8 8 0 0 1 0-16z M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10z' },
    { d: 'M12 9l3 3-3 3-3-3z', acc: true },
  ],
  alert: [{ d: 'M12 3l10 18H2z M11 9v6h2V9z M11 16.5v2h2v-2z' }],
  shield: [
    { d: 'M12 2l8 3v6c0 5-3.4 9.3-8 11-4.6-1.7-8-6-8-11V5z' },
    { d: 'M10.6 15.4L7.2 12l1.4-1.4 2 2 4.8-4.8 1.4 1.4z', acc: true },
  ],
  seismo: [{ d: 'M2 13h4l2.2-6 4 11 3-8 2 3H22', stroke: true }],
  file: [
    { d: 'M5 2h10l5 5v15H5z M8 11v1.6h8V11z M8 14.5v1.6h8v-1.6z M8 18v1.6h5V18z' },
    { d: 'M15 2v5h5z', acc: true },
  ],
  clip: [{ d: 'M9 12V6.5a3 3 0 0 1 6 0V16a5 5 0 0 1-10 0V8', stroke: true }],
  wallet: [{ d: 'M3 6h15v3h3v11H3z' }, { d: 'M15 12.5h6v4h-6z', acc: true }],
  clock: [{ d: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18z M11 7v6.4l4.2 2.6.9-1.5-3.1-1.9V7z' }],
  check: [{ d: 'M4 12.5l1.8-1.8L9.5 14.4l8.7-8.7L20 7.5 9.5 18z' }],
  external: [{ d: 'M13 3h8v8l-3-3-6 6-2-2 6-6z M4 6h6v2H6v10h10v-4h2v6H4z' }],
  stamp: [{ d: 'M9 3h6v6l-1 3h5v4H5v-4h5l-1-3z' }, { d: 'M4 18h16v3H4z', acc: true }],
  fingerprint: [
    {
      d: 'M12 3.2c-4.6 0-8.3 3.6-8.3 8.1 M20.3 11.3c0-2-.7-3.8-1.9-5.2 M7 18.9c-.9-1.9-1.4-4.2-1.4-6.6 0-3.4 2.9-6.2 6.4-6.2s6.4 2.8 6.4 6.2c0 1 0 1.9-.1 2.8 M12 9.2c-1.6 0-2.9 1.3-2.9 2.9 0 3.2.8 6.2 2.2 8.7 M12 12.1c0 3.3.9 6.3 2.6 8.6 M15 12.1c0 .9 0 1.8-.1 2.6 M17.6 17.6c-.3 1-.7 2-1.1 2.9',
      stroke: true,
    },
  ],
}

export type IconName = keyof typeof ICONS

export function Icon({ name, size = 18, className = '' }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg className={`icon ${className}`} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      {ICONS[name].map((p, i) =>
        p.stroke ? (
          <path
            key={i}
            d={p.d}
            fill="none"
            stroke="currentColor"
            strokeWidth={2.2}
            strokeLinecap="square"
            strokeLinejoin="miter"
          />
        ) : (
          <path key={i} d={p.d} fillRule="evenodd" fill={p.acc ? 'var(--icon-accent, currentColor)' : 'currentColor'} />
        ),
      )}
    </svg>
  )
}

/** Brand mark: a fingerprint on a solid purple block, stacked on a brown sheet. */
export function Mark() {
  return (
    <span className="mark" aria-hidden="true">
      <span className="mark-sheet" />
      <span className="mark-face">
        <svg viewBox="0 0 24 24" width="26" height="26">
          <path
            className="mark-ridges"
            d={ICONS.fingerprint[0].d}
            fill="none"
            stroke="currentColor"
            strokeWidth={1.9}
            strokeLinecap="round"
          />
        </svg>
      </span>
    </span>
  )
}

/**
 * Generative fingerprint. Ridges are broken arcs whose gaps come from a seed (a wallet
 * address or a hash), so every wallet gets its own print.
 */
function ridgesFor(seed: string) {
  let h = 2166136261
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  const rand = () => {
    h ^= h << 13
    h ^= h >>> 17
    h ^= h << 5
    return ((h >>> 0) % 1000) / 1000
  }
  return Array.from({ length: 13 }, (_, i) => {
    const rx = 8 + i * 7.2
    const ry = rx * 1.22
    const circ = Math.PI * (rx + ry)
    return {
      rx,
      ry,
      cy: 118 + i * 1.6,
      dash: `${(circ * (0.18 + rand() * 0.5)).toFixed(1)} ${(circ * (0.02 + rand() * 0.06)).toFixed(1)}`,
      offset: (rand() * circ).toFixed(1),
    }
  })
}

export function Print({ seed = 'leaktrace', size = 220, className = '' }: { seed?: string; size?: number; className?: string }) {
  const ridges = ridgesFor(seed).map((r, i) => (
    <ellipse
      key={i}
      cx={110}
      cy={r.cy}
      rx={r.rx}
      ry={r.ry}
      fill="none"
      stroke="currentColor"
      strokeWidth={3.2}
      strokeDasharray={r.dash}
      strokeDashoffset={r.offset}
      style={{ animationDelay: `${i * 45}ms` }}
    />
  ))
  return (
    <svg className={`print ${className}`} viewBox="0 0 220 240" width={size} height={size * 1.09} aria-hidden="true">
      <clipPath id={`pc-${seed.slice(0, 10)}`}>
        <ellipse cx="110" cy="122" rx="96" ry="114" />
      </clipPath>
      <g clipPath={`url(#pc-${seed.slice(0, 10)})`}>{ridges}</g>
    </svg>
  )
}
