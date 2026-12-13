import { useEffect, useState } from 'react';
import { api, useApp, getAuthConfig } from '../lib.jsx';
import { Icon, ErrorNote } from '../components/ui.jsx';

export default function Login() {
  const { setUser } = useApp();
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const [config, setConfig] = useState(null);
  const set = k => e => setForm(f => ({ ...f, [k]: e.target.value }));

  useEffect(() => { getAuthConfig().then(setConfig, setError); }, []);

  // Supabase Auth: sign in with Supabase, then exchange its token for this app's session.
  const supabaseSubmit = async supabase => {
    const { data, error: err } = mode === 'login'
      ? await supabase.auth.signInWithPassword({ email: form.email, password: form.password })
      : await supabase.auth.signUp({ email: form.email, password: form.password, options: { data: { name: form.name } } });
    if (err) throw err;
    if (!data.session) { setNotice('Account created. Confirm it from the email Supabase sent, then sign in.'); setMode('login'); return; }
    setUser(await api('/auth/supabase', { method: 'POST', body: { access_token: data.session.access_token } }));
  };

  const submit = async e => {
    e.preventDefault();
    setBusy(true); setError(null); setNotice(null);
    try {
      if (config.supabase) await supabaseSubmit(config.supabase);
      else setUser(await api(mode === 'login' ? '/auth/login' : '/auth/register', { method: 'POST', body: form }));
    }
    catch (err) { setError(err); }
    finally { setBusy(false); }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-2">
      <section className="hidden lg:flex flex-col justify-center gap-6 bg-primary text-white p-14">
        <p className="flex items-center gap-2 text-2xl font-semibold"><Icon name="water_drop" className="!text-3xl" /> BWSSD.ai</p>
        <h1 className="text-4xl font-semibold leading-tight">Water pipeline monitoring and damage detection</h1>
        <p className="text-white/80 max-w-md">Monitor the Indiranagar pipeline network, detect leakage and blockage from flow, pressure and vibration readings, and track each issue from alert to verified repair.</p>
        <p className="text-sm text-white/60">Prototype using simulated sensor readings. Values shown are not live measurements from Bengaluru water infrastructure.</p>
      </section>

      <section className="flex items-center justify-center p-6">
        <form onSubmit={submit} className="card w-full max-w-sm p-6 space-y-4">
          <div className="flex rounded-md border border-line overflow-hidden text-sm">
            {[['login', 'Sign in'], ['register', 'Create account']].map(([m, t]) => (
              <button type="button" key={m} onClick={() => { setMode(m); setError(null); }}
                className={`flex-1 py-1.5 ${mode === m ? 'bg-primary text-white' : 'hover:bg-card-low'}`}>{t}</button>
            ))}
          </div>
          {mode === 'register' && (
            <div><label className="label" htmlFor="name">Name</label><input id="name" className="input" value={form.name} onChange={set('name')} required autoComplete="name" /></div>
          )}
          <div><label className="label" htmlFor="email">Email</label><input id="email" type="email" className="input" value={form.email} onChange={set('email')} required autoComplete="email" /></div>
          <div>
            <label className="label" htmlFor="password">Password</label>
            <input id="password" type="password" className="input" value={form.password} onChange={set('password')} required minLength={mode === 'register' ? 8 : undefined}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
            {mode === 'register' && <p className="text-xs text-ink-muted mt-1">At least 8 characters.</p>}
          </div>
          <ErrorNote error={error} />
          {notice && <p className="rounded-md bg-normal-bg text-normal text-sm px-3 py-2">{notice}</p>}
          <button className="btn btn-primary w-full justify-center" disabled={busy || !config}>{mode === 'login' ? 'Sign in' : 'Create account'}</button>
          {config && <p className="text-xs text-ink-muted text-center">{config.supabase ? 'Sign-in by Supabase Auth' : 'Local account on this server'}</p>}
        </form>
      </section>
    </div>
  );
}
