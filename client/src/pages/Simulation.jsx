import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, useData, fmt, label } from '../lib.jsx';
import { PageHeader, ErrorNote, Empty, Badge } from '../components/ui.jsx';
import NetworkMap from '../components/NetworkMap.jsx';
import PipelinePanel from '../components/PipelinePanel.jsx';

const EMPTY = { damage_enabled: false, damage_type: 'leakage', severity: 'medium', damage_location_m: '', incoming_flow_lpm: '', outgoing_flow_lpm: '', pressure_bar: '', vibration_mms: '' };

function NumField({ id, labelText, unit, value, onChange, max }) {
  return (
    <div>
      <label className="label" htmlFor={id}>{labelText} <span className="font-normal">({unit})</span></label>
      <input id={id} type="number" step="any" min="0" max={max} className="input" value={value} onChange={e => onChange(e.target.value)} required />
    </div>
  );
}

// Hardware Simulation Portal (documentation 7): same network and pipeline IDs as
// the User Portal. The backend detection engine decides the official status.
export default function Simulation() {
  const network = useData('/areas/indiranagar/network');
  const config = useData('/config');
  const [selected, setSelected] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const detail = useData(selected ? `/pipelines/${selected}` : null);

  const pipe = network.data?.pipelines.find(p => p.id === selected);
  const set = k => v => setForm(f => ({ ...f, [k]: v }));
  const interval = config.data?.find(c => c.key === 'monitoring_interval_min')?.value ?? 30;
  const latest = detail.data?.id === selected ? detail.data.latest_reading : null;

  const select = id => { setSelected(id); setResult(null); setError(null); setForm(f => ({ ...f, damage_location_m: '' })); };

  const submit = async e => {
    e.preventDefault();
    setBusy(true); setError(null); setResult(null);
    try { setResult(await api('/simulation/run', { method: 'POST', body: { ...form, pipeline_id: selected } })); }
    catch (err) { setError(err); }
    finally { setBusy(false); }
  };

  const preview = pipe && form.damage_enabled && form.damage_location_m !== '' && Number(form.damage_location_m) <= pipe.length_m
    ? { pipeline_id: pipe.id, damage_location_m: Number(form.damage_location_m) } : null;

  return (
    <>
      <PageHeader title="Hardware Simulation" subtitle={<><Link to="/settings" className="hover:underline">Settings</Link> / Hardware Simulation · Indiranagar · simulated readings only</>} />
      <ErrorNote error={network.error} />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_400px]">
        <div className="space-y-5">
          {network.data ? <NetworkMap network={network.data} selected={selected} onSelect={select} previewDamage={preview} height="h-[560px]" /> : <div className="card h-[560px]" />}
          {selected && <section className="card p-4"><PipelinePanel id={selected} intervalMin={interval} /></section>}
        </div>

        <aside className="card p-4 self-start">
          {!pipe ? <Empty icon="touch_app" title="Select a pipeline">Click a pipeline on the map to configure a scenario for it.</Empty> : (
            <form onSubmit={submit} className="space-y-4">
              <div>
                <p className="label">Pipeline</p>
                <p className="font-mono font-semibold">{pipe.id} <span className="font-sans font-normal text-sm text-ink-muted">· {pipe.name || 'Unnamed street'} · {pipe.length_m} m · {pipe.start_node} → {pipe.end_node}</span></p>
              </div>

              <label className="flex items-center gap-2 text-sm font-medium">
                <input type="checkbox" checked={form.damage_enabled} onChange={e => set('damage_enabled')(e.target.checked)} /> Damage enabled
              </label>

              {form.damage_enabled && (
                <div className="grid grid-cols-2 gap-3 rounded-md bg-card-low p-3">
                  <div>
                    <label className="label" htmlFor="dtype">Damage type</label>
                    <select id="dtype" className="input" value={form.damage_type} onChange={e => set('damage_type')(e.target.value)}>
                      <option value="leakage">Leakage</option><option value="blockage">Blockage</option>
                    </select>
                  </div>
                  <div>
                    <label className="label" htmlFor="sev">Severity</label>
                    <select id="sev" className="input" value={form.severity} onChange={e => set('severity')(e.target.value)}>
                      <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option>
                    </select>
                  </div>
                  <div className="col-span-2">
                    <NumField id="dloc" labelText={`Damage location from ${pipe.start_node}`} unit={`m, max ${pipe.length_m}`} max={pipe.length_m} value={form.damage_location_m} onChange={set('damage_location_m')} />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <NumField id="qin" labelText="Incoming flow" unit="L/min" value={form.incoming_flow_lpm} onChange={set('incoming_flow_lpm')} />
                <NumField id="qout" labelText="Outgoing flow" unit="L/min" value={form.outgoing_flow_lpm} onChange={set('outgoing_flow_lpm')} />
                <NumField id="pres" labelText="Pressure" unit="bar" value={form.pressure_bar} onChange={set('pressure_bar')} />
                <NumField id="vib" labelText="Vibration" unit="mm/s" value={form.vibration_mms} onChange={set('vibration_mms')} />
              </div>
              {latest && (
                <button type="button" className="text-xs text-primary underline" onClick={() => setForm(f => ({
                  ...f, incoming_flow_lpm: String(latest.incoming_flow_lpm), outgoing_flow_lpm: String(latest.outgoing_flow_lpm), pressure_bar: String(latest.pressure_bar), vibration_mms: String(latest.vibration_mms),
                }))}>Copy values from latest reading</button>
              )}

              <ErrorNote error={error} />
              <div className="flex gap-2">
                <button className="btn btn-primary" disabled={busy}>Run simulation</button>
                <button type="button" className="btn" onClick={() => { setForm(EMPTY); setResult(null); }}>Clear</button>
              </div>

              {result && (
                <div className="rounded-md border border-line p-3 text-sm space-y-1">
                  <p className="flex items-center gap-2">Detection result <Badge value={result.result.classification} /></p>
                  <p>Zone status: <Badge value={result.zone} /></p>
                  <p>Breaches: {result.result.breaches.length ? result.result.breaches.map(label).join(', ') : 'None'}</p>
                  <p>Flow difference {fmt(result.result.flow_difference_lpm)} L/min · water loss {result.result.water_loss_pct === null ? '–' : fmt(result.result.water_loss_pct) + ' %'}</p>
                  {result.alert_id && <p>Alert: <Link className="text-primary underline" to={`/alerts/${result.alert_id}`}>#{result.alert_id}</Link> ({result.alert_action === 'none' ? 'unchanged' : result.alert_action === 'create' ? 'created' : result.alert_action === 'resolve' ? 'resolved' : 'updated'})</p>}
                </div>
              )}
            </form>
          )}
        </aside>
      </div>
    </>
  );
}
