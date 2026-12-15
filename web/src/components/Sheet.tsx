import type { ReactNode } from 'react'
import { Icon, type IconName } from './Icon'

/** An exhibit sheet inside the case folder. */
export function Sheet({
  exhibit,
  title,
  icon,
  note,
  right,
  children,
}: {
  exhibit: string
  title: string
  icon?: IconName
  note?: ReactNode
  right?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="sheet">
      <header className="sheet-head">
        {icon && <Icon name={icon} size={22} />}
        <h2>{title}</h2>
        {right}
        <span className="exhibit">{exhibit}</span>
      </header>
      {note && <p className="sheet-note">{note}</p>}
      {children}
    </section>
  )
}

export function Stamp({ tone = '', children }: { tone?: '' | 'ok' | 'bad' | 'brown' | 'purple'; children: ReactNode }) {
  return <span className={`stamp ${tone}`}>{children}</span>
}

export function Note({ kind = '', children }: { kind?: '' | 'ok' | 'error' | 'warn'; children: ReactNode }) {
  const icon: IconName = kind === 'ok' ? 'shield' : kind === 'error' || kind === 'warn' ? 'alert' : 'file'
  return (
    <div className={`note ${kind}`}>
      <Icon name={icon} size={16} />
      <div style={{ flex: 1 }}>{children}</div>
    </div>
  )
}
