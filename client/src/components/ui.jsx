import { label } from '../lib.jsx';

const BADGE = {
  normal: 'bg-normal-bg text-normal',
  suspicious: 'bg-suspicious-bg text-suspicious',
  critical: 'bg-critical-bg text-critical',
  resolved: 'bg-normal-bg text-normal',
};

export function Badge({ value, fallback = 'No data' }) {
  return (
    <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${BADGE[value] || 'bg-card-low text-ink-muted border border-line'}`}>
      {value ? label(value) : fallback}
    </span>
  );
}

export function Icon({ name, className = '' }) {
  return <span className={`icon ${className}`} aria-hidden="true">{name}</span>;
}

export function PageHeader({ title, subtitle, children }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 mb-5">
      <div>
        <h1 className="text-2xl font-semibold">{title}</h1>
        {subtitle && <p className="text-sm text-ink-muted mt-0.5">{subtitle}</p>}
      </div>
      {children}
    </div>
  );
}

export function Empty({ icon = 'inbox', title, children }) {
  return (
    <div className="flex flex-col items-center text-center py-10 px-4 text-ink-muted">
      <Icon name={icon} className="!text-4xl mb-2 text-outline" />
      <p className="font-medium text-ink">{title}</p>
      {children && <p className="text-sm mt-1 max-w-md">{children}</p>}
    </div>
  );
}

export function ErrorNote({ error }) {
  if (!error) return null;
  return <p className="rounded-md bg-critical-bg text-critical text-sm px-3 py-2">{error.message}</p>;
}

export function KV({ rows }) {
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-ink-muted">{k}</dt>
          <dd className="font-medium text-right font-mono">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
