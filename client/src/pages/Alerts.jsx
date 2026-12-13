import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useData, fmtTime, label } from '../lib.jsx';
import { PageHeader, Badge, ErrorNote, Empty } from '../components/ui.jsx';

export function AlertTable({ rows, showTeam }) {
  return (
    <div className="card overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-ink-muted border-b border-line">
          <tr>{['Alert', 'Pipeline', 'Condition', 'Issue type', 'Status', ...(showTeam ? ['Team'] : []), 'Detected', 'Updated'].map(h => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map(a => (
            <tr key={a.id} className="hover:bg-card-low">
              <td className="px-3 py-2"><Link to={`/alerts/${a.id}`} className="text-primary font-medium">#{a.id}</Link></td>
              <td className="px-3 py-2"><span className="font-mono">{a.pipeline_id}</span>{a.pipeline_name && <span className="text-ink-muted"> · {a.pipeline_name}</span>}</td>
              <td className="px-3 py-2"><Badge value={a.severity} /></td>
              <td className="px-3 py-2">{a.issue_type ? label(a.issue_type) : <span className="text-ink-muted">Not specified</span>}</td>
              <td className="px-3 py-2">{a.status === 'resolved' ? <Badge value="resolved" /> : label(a.status)}</td>
              {showTeam && <td className="px-3 py-2">{a.team_name || <span className="text-ink-muted">–</span>}</td>}
              <td className="px-3 py-2 whitespace-nowrap">{fmtTime(a.detected_at)}</td>
              <td className="px-3 py-2 whitespace-nowrap">{fmtTime(a.resolved_at || a.updated_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function Alerts() {
  const [scope, setScope] = useState('open');
  const { data, error } = useData(`/alerts?scope=${scope}`);
  return (
    <>
      <PageHeader title="Alerts" subtitle="Issues created automatically when the detection engine classifies a pipeline as Suspicious or Critical.">
        <div className="flex rounded-md border border-line overflow-hidden text-sm">
          {[['open', 'Active'], ['resolved', 'Resolved'], ['all', 'All']].map(([v, t]) => (
            <button key={v} onClick={() => setScope(v)} className={`px-3 py-1.5 ${scope === v ? 'bg-primary text-white' : 'bg-card hover:bg-card-low'}`}>{t}</button>
          ))}
        </div>
      </PageHeader>
      <ErrorNote error={error} />
      {data && (data.length ? <AlertTable rows={data} /> : <div className="card"><Empty icon="notifications_off" title="No alerts">Alerts appear here when a simulated reading breaches a detection rule.</Empty></div>)}
    </>
  );
}
