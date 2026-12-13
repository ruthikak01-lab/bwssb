import { Link } from 'react-router-dom';
import { useData } from '../lib.jsx';
import { PageHeader, Icon, ErrorNote, Empty } from '../components/ui.jsx';

// City level (documentation 5.1): Bengaluru, listing only areas that have network data.
export default function Areas() {
  const { data, error } = useData('/areas');
  return (
    <>
      <PageHeader title="Bengaluru" subtitle="Select an area to open its pipeline network and monitoring dashboard." />
      <ErrorNote error={error} />
      {data && !data.length && <Empty icon="map" title="No areas configured" />}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {data?.map(a => (
          <Link key={a.id} to={`/areas/${a.id}`} className="card p-5 hover:border-primary transition-colors">
            <div className="flex items-center gap-2 text-ink-muted text-sm"><Icon name="location_on" />{a.city}</div>
            <h2 className="text-xl font-semibold mt-1">{a.name}</h2>
            <p className="text-sm text-ink-muted mt-1">{a.pipeline_count} pipeline segments</p>
            <span className="inline-flex items-center gap-1 text-sm text-primary font-medium mt-4">Open network <Icon name="arrow_forward" className="!text-[18px]" /></span>
          </Link>
        ))}
      </div>
    </>
  );
}
