import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Legend } from 'recharts';
import { useData, fmt, fmtTime, label, isStale, STATUS_COLOR, NO_DATA_COLOR } from '../lib.jsx';
import { PageHeader, Badge, ErrorNote, Empty, Icon } from '../components/ui.jsx';
import NetworkMap from '../components/NetworkMap.jsx';
import PipelinePanel from '../components/PipelinePanel.jsx';

function Stat({ title, value, unit, tone }) {
  return (
    <div className="card px-4 py-3">
      <p className="text-xs text-ink-muted">{title}</p>
      <p className={`text-2xl font-semibold mt-0.5 ${tone || ''}`}>{value}{unit && <span className="text-sm font-normal text-ink-muted ml-1">{unit}</span>}</p>
    </div>
  );
}

export default function Overview() {
  const { areaId } = useParams();
  const network = useData(`/areas/${areaId}/network`);
  const summary = useData(`/areas/${areaId}/summary`);
  const alerts = useData('/alerts?scope=open');
  const [selected, setSelected] = useState(null);
  const s = summary.data;
  const interval = s?.interval_min ?? 30;

  const pie = s ? [
    { name: 'Normal', value: s.normal, color: STATUS_COLOR.normal },
    { name: 'Suspicious', value: s.suspicious, color: STATUS_COLOR.suspicious },
    { name: 'Critical', value: s.critical, color: STATUS_COLOR.critical },
  ].filter(d => d.value > 0) : [];

  return (
    <>
      <PageHeader title={network.data ? `${network.data.area.name} network` : 'Network'}
        subtitle={<><Link to="/" className="hover:underline">Bengaluru</Link> / {network.data?.area.name} · Last update {fmtTime(s?.last_update)}{s?.last_update && isStale(s.last_update, interval) ? ' (stale)' : ''}</>} />
      <ErrorNote error={network.error || summary.error} />

      {s && (
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3 mb-5">
          <Stat title="Total pipelines" value={s.total} />
          <Stat title="Normal zones" value={s.normal} tone="text-normal" />
          <Stat title="Suspicious zones" value={s.suspicious} tone="text-suspicious" />
          <Stat title="Critical zones" value={s.critical} tone="text-critical" />
          <Stat title={`Est. water loss (${interval} min)`} value={fmt(s.loss_volume_l, 0)} unit="L" />
          <Stat title="Active alerts" value={s.active_alerts} />
        </div>
      )}
      {s && s.no_data > 0 && (
        <p className="text-sm text-ink-muted mb-3">{s.no_data} of {s.total} pipelines have no readings yet and are not counted in any zone. Run scenarios in <Link to="/settings/simulation" className="text-primary underline">Settings → Hardware Simulation</Link>.</p>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        {network.data ? <NetworkMap network={network.data} selected={selected} onSelect={setSelected} height="h-[520px]" /> : <div className="card h-[520px]" />}
        <aside className="card p-4 lg:max-h-[520px] lg:overflow-y-auto">
          {selected ? <PipelinePanel id={selected} intervalMin={interval} onClose={() => setSelected(null)} />
            : <Empty icon="touch_app" title="Select a pipeline">Click any pipeline on the map to see its nodes, sensors and latest readings.</Empty>}
        </aside>
      </div>

      <div className="grid gap-5 lg:grid-cols-3 mt-5">
        <section className="card p-4">
          <h2 className="font-semibold">Zone distribution</h2>
          <p className="text-xs text-ink-muted mb-2">Pipelines with readings, by current classification</p>
          {pie.length ? (
            <ResponsiveContainer width="100%" height={220}>
              <PieChart>
                <Pie data={pie} dataKey="value" nameKey="name" innerRadius={50} outerRadius={80} label={d => d.value}>
                  {pie.map(d => <Cell key={d.name} fill={d.color} />)}
                </Pie>
                <Tooltip /><Legend />
              </PieChart>
            </ResponsiveContainer>
          ) : <Empty icon="donut_large" title="No classified pipelines yet" />}
        </section>

        <section className="card p-4">
          <h2 className="font-semibold">Incoming vs outgoing flow</h2>
          <p className="text-xs text-ink-muted mb-2">L/min · latest reading · largest flow difference first (up to 10)</p>
          {s?.flows.length ? (
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={s.flows} margin={{ left: -10 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e7e1de" />
                <XAxis dataKey="pipeline_id" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip formatter={v => `${fmt(v)} L/min`} />
                <Legend />
                <Bar dataKey="incoming_flow_lpm" name="Incoming" fill={NO_DATA_COLOR} />
                <Bar dataKey="outgoing_flow_lpm" name="Outgoing" fill="#cfc2b5" />
              </BarChart>
            </ResponsiveContainer>
          ) : <Empty icon="bar_chart" title="No flow readings yet" />}
        </section>

        <section className="card p-4">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Active alerts</h2>
            <Link to="/alerts" className="text-sm text-primary">View all</Link>
          </div>
          {alerts.data?.length ? (
            <ul className="mt-2 divide-y divide-line">
              {alerts.data.slice(0, 5).map(a => (
                <li key={a.id}>
                  <Link to={`/alerts/${a.id}`} className="flex items-center justify-between gap-2 py-2 text-sm hover:text-primary">
                    <span><span className="font-mono">{a.pipeline_id}</span> · {label(a.status)}</span>
                    <Badge value={a.severity} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : <Empty icon="check_circle" title="No active alerts" />}
        </section>
      </div>
      <p className="text-xs text-ink-muted mt-4 flex items-center gap-1"><Icon name="info" className="!text-[16px]" />Network extracted from the BWSSB.AI simulation lab. All readings are simulated.</p>
    </>
  );
}
