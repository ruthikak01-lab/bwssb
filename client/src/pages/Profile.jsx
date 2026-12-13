import { useState } from 'react';
import { api, useApp, fmtTime } from '../lib.jsx';
import { PageHeader, ErrorNote } from '../components/ui.jsx';

export default function Profile() {
  const { user, setUser } = useApp();
  const [name, setName] = useState(user.name);
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(false);

  const save = async e => {
    e.preventDefault(); setError(null); setSaved(false);
    try { setUser(await api('/profile', { method: 'PATCH', body: { name } })); setSaved(true); }
    catch (err) { setError(err); }
  };

  return (
    <>
      <PageHeader title="Profile" />
      <form onSubmit={save} className="card p-5 max-w-md space-y-4">
        <div><label className="label" htmlFor="pname">Name</label><input id="pname" className="input" value={name} onChange={e => setName(e.target.value)} required /></div>
        <div><p className="label">Email</p><p className="text-sm">{user.email}</p></div>
        <div><p className="label">Member since</p><p className="text-sm">{fmtTime(user.created_at)}</p></div>
        <ErrorNote error={error} />
        {saved && <p className="text-sm text-normal">Profile saved.</p>}
        <div className="flex gap-2">
          <button className="btn btn-primary">Save</button>
          <button type="button" className="btn" onClick={async () => { await api('/auth/logout', { method: 'POST' }); setUser(null); }}>Sign out</button>
        </div>
      </form>
    </>
  );
}
