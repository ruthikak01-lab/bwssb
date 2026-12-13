import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, useData } from '../lib.jsx';
import { PageHeader, ErrorNote, Icon } from '../components/ui.jsx';

export default function Settings() {
  const { data, error } = useData('/config');
  const [form, setForm] = useState({});
  const [msg, setMsg] = useState(null);
  const [saveError, setSaveError] = useState(null);

  // Fill the form once; later real-time refetches must not overwrite unsaved edits.
  useEffect(() => { if (data) setForm(f => (Object.keys(f).length ? f : Object.fromEntries(data.map(c => [c.key, String(c.value)])))); }, [data]);

  const save = async e => {
    e.preventDefault();
    setMsg(null); setSaveError(null);
    try { await api('/config', { method: 'PUT', body: form }); setMsg('Settings saved. New readings use these values.'); }
    catch (err) { setSaveError(err); }
  };

  return (
    <>
      <PageHeader title="Settings" />
      <Link to="/settings/simulation" className="card p-5 flex items-center gap-4 hover:border-primary mb-6">
        <Icon name="memory" className="!text-3xl text-primary" />
        <div className="flex-1">
          <h2 className="font-semibold">Hardware Simulation</h2>
          <p className="text-sm text-ink-muted">Select a pipeline, configure leakage or blockage, and submit simulated flow, pressure and vibration readings.</p>
        </div>
        <Icon name="arrow_forward" />
      </Link>

      <form onSubmit={save} className="card p-5 max-w-2xl space-y-4">
        <div>
          <h2 className="font-semibold">Detection rules</h2>
          <p className="text-sm text-ink-muted">Each parameter beyond its limit counts as one breach. 0 breaches = Normal, 1 = Suspicious, 2 or more = Critical.</p>
        </div>
        <ErrorNote error={error || saveError} />
        {data?.map(c => (
          <div key={c.key} className="grid sm:grid-cols-[1fr_160px] gap-2 items-center">
            <label htmlFor={c.key} className="text-sm">{c.description}</label>
            <div className="flex items-center gap-2">
              <input id={c.key} type="number" step="any" min="0" className="input" value={form[c.key] ?? ''} onChange={e => setForm(f => ({ ...f, [c.key]: e.target.value }))} required />
              <span className="text-sm text-ink-muted w-16">{c.unit}</span>
            </div>
          </div>
        ))}
        {msg && <p className="text-sm text-normal">{msg}</p>}
        <button className="btn btn-primary">Save settings</button>
      </form>
    </>
  );
}
