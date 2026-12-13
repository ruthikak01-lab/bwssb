import { useData, label } from '../lib.jsx';
import { PageHeader, ErrorNote, Empty } from '../components/ui.jsx';
import { AlertTable } from './Alerts.jsx';

const GROUPS = ['pending', 'reviewed', 'assigned', 'under_maintenance', 'awaiting_verification'];

// Operational list of open issues grouped by workflow state (documentation 6.5).
export default function Maintenance() {
  const { data, error } = useData('/alerts?scope=open');
  return (
    <>
      <PageHeader title="Maintenance" subtitle="Review, assign and track repairs. Issues close only after sensor verification." />
      <ErrorNote error={error} />
      {data && !data.length && <div className="card"><Empty icon="build" title="No open issues" /></div>}
      {data && data.length > 0 && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mb-5">
            {GROUPS.map(g => (
              <div key={g} className="card px-4 py-3">
                <p className="text-xs text-ink-muted">{label(g)}</p>
                <p className="text-2xl font-semibold">{data.filter(a => a.status === g).length}</p>
              </div>
            ))}
          </div>
          <AlertTable rows={data} showTeam />
        </>
      )}
    </>
  );
}
