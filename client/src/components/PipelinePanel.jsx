import { Link } from 'react-router-dom';
import { useData, fmt, fmtTime, label, isStale } from '../lib.jsx';
import { Badge, KV, ErrorNote } from './ui.jsx';

// Pipeline information panel (documentation 5.3).
export default function PipelinePanel({ id, intervalMin, onClose }) {
  const { data: p, error } = useData(id ? `/pipelines/${id}` : null);
  if (!id) return null;
  if (error) return <ErrorNote error={error} />;
  if (!p || p.id !== id) return <p className="text-sm text-ink-muted">Loading {id}…</p>;
  const r = p.latest_reading;
  const stale = r && isStale(r.measured_at, intervalMin);

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold text-lg font-mono">{p.id}</h3>
          <p className="text-sm text-ink-muted">{p.name || 'Unnamed street'} · {p.tier}</p>
        </div>
        <div className="flex items-center gap-2">
          <Badge value={p.classification} />
          {onClose && <button className="text-ink-muted hover:text-ink" onClick={onClose} aria-label="Close panel">✕</button>}
        </div>
      </div>

      <KV rows={[
        ['Start node', p.start_node],
        ['End node', p.end_node],
        ['Length', `${p.length_m} m`],
        ['Sensors', p.sensors.length ? p.sensors.map(s => s.id).join(', ') : 'None at this segment'],
      ]} />

      <div className="border-t border-line pt-3">
        <div className="flex items-center justify-between mb-2">
          <h4 className="text-sm font-semibold">Latest reading</h4>
          {stale && <span className="text-xs font-semibold text-suspicious">Stale (older than {intervalMin} min)</span>}
        </div>
        {r ? (
          <KV rows={[
            ['Incoming flow', `${fmt(r.incoming_flow_lpm)} L/min`],
            ['Outgoing flow', `${fmt(r.outgoing_flow_lpm)} L/min`],
            ['Flow difference', `${fmt(p.flow_difference_lpm)} L/min`],
            ['Water loss', p.water_loss_pct === null ? '–' : `${fmt(p.water_loss_pct)} %`],
            ['Est. loss / interval', `${fmt(Math.max(0, p.flow_difference_lpm) * intervalMin, 0)} L`],
            ['Pressure', `${fmt(r.pressure_bar, 2)} bar`],
            ['Vibration', `${fmt(r.vibration_mms, 2)} mm/s`],
            ['Breaches', p.breaches?.length ? p.breaches.map(label).join(', ') : 'None'],
            ['Damage point', r.damage_enabled ? `${fmt(r.damage_location_m, 0)} m from ${p.start_node} (configured)` : 'None configured'],
            ['Updated', fmtTime(r.measured_at)],
          ]} />
        ) : (
          <p className="text-sm text-ink-muted">No readings yet. Readings appear after a scenario is run in Settings → Hardware Simulation.</p>
        )}
      </div>

      {p.open_alert && (
        <Link to={`/alerts/${p.open_alert.id}`} className="block rounded-md border border-line bg-card-low px-3 py-2 text-sm hover:border-primary">
          Open alert #{p.open_alert.id} · <Badge value={p.open_alert.severity} /> · {label(p.open_alert.status)}
        </Link>
      )}
    </div>
  );
}
