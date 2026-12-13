import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, useData, fmt, fmtTime, label } from '../lib.jsx';
import { PageHeader, Badge, ErrorNote, KV } from '../components/ui.jsx';

const STEPS = ['pending', 'reviewed', 'assigned', 'under_maintenance', 'awaiting_verification', 'resolved'];

function Reading({ title, r }) {
  if (!r) return null;
  const diff = r.incoming_flow_lpm - r.outgoing_flow_lpm;
  return (
    <div>
      <h3 className="text-sm font-semibold mb-2">{title}</h3>
      <KV rows={[
        ['Incoming flow', `${fmt(r.incoming_flow_lpm)} L/min`],
        ['Outgoing flow', `${fmt(r.outgoing_flow_lpm)} L/min`],
        ['Flow difference', `${fmt(diff)} L/min`],
        ['Pressure', `${fmt(r.pressure_bar, 2)} bar`],
        ['Vibration', `${fmt(r.vibration_mms, 2)} mm/s`],
        ['Time', fmtTime(r.measured_at)],
      ]} />
    </div>
  );
}

export default function AlertDetail() {
  const { id } = useParams();
  const { data: a, error, reload } = useData(`/alerts/${id}`);
  const config = useData('/config');
  const [team, setTeam] = useState('');
  const [note, setNote] = useState('');
  const [actionError, setActionError] = useState(null);
  const [busy, setBusy] = useState(false);

  const act = async (action, body) => {
    setBusy(true); setActionError(null);
    try { await api(`/alerts/${id}/${action}`, { method: 'POST', body }); reload(); if (action === 'assign') setTeam(''); if (action === 'progress') setNote(''); }
    catch (err) { setActionError(err); }
    finally { setBusy(false); }
  };

  if (error) return <ErrorNote error={error} />;
  if (!a) return <p className="text-ink-muted">Loading…</p>;
  const need = config.data?.find(c => c.key === 'verification_normal_readings')?.value;
  const stepIdx = STEPS.indexOf(a.status);

  return (
    <>
      <PageHeader title={`Alert #${a.id}`} subtitle={<>Pipeline <Link to={`/areas/${a.area_id}`} className="font-mono text-primary">{a.pipeline_id}</Link>{a.pipeline_name ? ` · ${a.pipeline_name}` : ''}</>}>
        <div className="flex items-center gap-2"><Badge value={a.severity} />{a.status === 'resolved' && <Badge value="resolved" />}</div>
      </PageHeader>

      <ol className="flex flex-wrap gap-1 mb-5 text-xs">
        {STEPS.map((s, i) => (
          <li key={s} className={`rounded-full px-3 py-1 border ${i < stepIdx ? 'bg-normal-bg border-normal-bg text-normal' : i === stepIdx ? 'bg-primary text-white border-primary' : 'border-line text-ink-muted'}`}>{label(s)}</li>
        ))}
      </ol>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-5">
          <section className="card p-4">
            <h2 className="font-semibold mb-3">Issue details</h2>
            <KV rows={[
              ['Condition', label(a.severity)],
              ['Issue type', a.issue_type ? label(a.issue_type) : 'Not specified by scenario'],
              ['Start node', a.start_node],
              ['End node', a.end_node],
              ['Length', `${a.length_m} m`],
              ['Damage location', a.damage_location_m === null ? 'Segment level only' : `${fmt(a.damage_location_m, 0)} m from ${a.start_node} (configured in simulation)`],
              ['Detected', fmtTime(a.detected_at)],
              ['Last update', fmtTime(a.updated_at)],
            ]} />
          </section>
          <section className="card p-4 grid gap-5 sm:grid-cols-2">
            <Reading title="Reading at detection" r={a.detection_reading} />
            {a.latest_reading_id !== a.detection_reading_id && <Reading title="Latest reading" r={a.latest_reading} />}
          </section>
          <section className="card p-4">
            <h2 className="font-semibold mb-3">History</h2>
            <ol className="space-y-2 text-sm">
              {a.history.map((h, i) => (
                <li key={i} className="flex gap-3">
                  <span className="text-ink-muted whitespace-nowrap w-40 shrink-0">{fmtTime(h.created_at)}</span>
                  <span>{h.note}<span className="text-ink-muted"> · {label(h.status)}{h.user_name ? ` · ${h.user_name}` : ''}</span></span>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <aside className="card p-4 space-y-4 self-start">
          <h2 className="font-semibold">Maintenance</h2>
          <ErrorNote error={actionError} />
          {a.status === 'pending' && <button className="btn btn-primary" disabled={busy} onClick={() => act('review')}>Mark as reviewed</button>}
          {['reviewed', 'assigned'].includes(a.status) && (
            <form className="space-y-2" onSubmit={e => { e.preventDefault(); act('assign', { team_name: team }); }}>
              <label className="label" htmlFor="team">{a.status === 'assigned' ? 'Reassign to team or worker' : 'Assign to team or worker'}</label>
              <input id="team" className="input" value={team} onChange={e => setTeam(e.target.value)} required />
              <button className="btn btn-primary" disabled={busy}>Assign</button>
            </form>
          )}
          {a.status === 'assigned' && <button className="btn btn-primary" disabled={busy} onClick={() => act('start')}>Start repair work</button>}
          {a.status === 'under_maintenance' && <button className="btn btn-primary" disabled={busy} onClick={() => act('complete')}>Report repair complete</button>}
          {a.status === 'awaiting_verification' && (
            <div className="space-y-2 text-sm">
              <p>Waiting for sensor verification: <strong>{a.verify_normal_count}</strong> of <strong>{need ?? '–'}</strong> consecutive normal readings received.</p>
              <p className="text-ink-muted">Submit new readings for {a.pipeline_id} in <Link to="/settings/simulation" className="text-primary underline">Hardware Simulation</Link>. The issue resolves automatically once readings are normal.</p>
              <button className="btn" disabled={busy} onClick={() => act('reopen')}>Return to maintenance</button>
            </div>
          )}
          {a.status === 'resolved' && <p className="text-sm text-normal">Resolved {fmtTime(a.resolved_at)} after sensor verification.</p>}

          {a.assignments.length > 0 && (
            <div className="text-sm border-t border-line pt-3">
              <p className="label">Assignments</p>
              {a.assignments.map((m, i) => <p key={i}>{m.team_name} <span className="text-ink-muted">· {fmtTime(m.assigned_at)}{m.assigned_by ? ` · by ${m.assigned_by}` : ''}</span></p>)}
            </div>
          )}

          {a.status !== 'resolved' && (
            <form className="space-y-2 border-t border-line pt-3" onSubmit={e => { e.preventDefault(); act('progress', { note }); }}>
              <label className="label" htmlFor="note">Progress note</label>
              <textarea id="note" className="input" rows={2} value={note} onChange={e => setNote(e.target.value)} required />
              <button className="btn" disabled={busy}>Add note</button>
            </form>
          )}
        </aside>
      </div>
    </>
  );
}
