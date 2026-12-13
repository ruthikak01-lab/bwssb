import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createBrowserClient } from '@supabase/ssr';

// ----- API -----
export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch('/api' + path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `Request failed (${res.status})`), { status: res.status });
  return data;
}

// ----- Sign-in mode -----
// The server says whether it uses Supabase Auth (and gives the project URL and
// publishable key) or local email and password. The Supabase browser client
// from @supabase/ssr keeps the Supabase session in cookies.
let authConfig;
export async function getAuthConfig() {
  authConfig ||= api('/auth/config').then(c => ({
    ...c,
    supabase: c.mode === 'supabase' ? createBrowserClient(c.supabase.url, c.supabase.publishableKey) : null,
  })).catch(err => { authConfig = null; throw err; });
  return authConfig;
}

export async function signOut() {
  const { supabase } = await getAuthConfig();
  if (supabase) await supabase.auth.signOut();
  await api('/auth/logout', { method: 'POST' });
}

// ----- Session and real-time updates -----
const AppCtx = createContext(null);
export const useApp = () => useContext(AppCtx);

export function AppProvider({ children }) {
  const [user, setUser] = useState(undefined); // undefined = loading, null = signed out
  const [tick, setTick] = useState(0);
  const [connected, setConnected] = useState(false);

  useEffect(() => { api('/auth/me').then(setUser, () => setUser(null)); }, []);

  // WebSocket: every server change notice bumps `tick`, and pages refetch.
  useEffect(() => {
    if (!user) return;
    let ws, retry, closed = false;
    const open = () => {
      ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
      ws.onopen = () => { setConnected(true); setTick(t => t + 1); };
      ws.onclose = () => { setConnected(false); if (!closed) retry = setTimeout(open, 3000); };
      ws.onmessage = e => {
        const msg = JSON.parse(e.data);
        setTick(t => t + 1);
        if (msg.alert_action === 'create' && 'Notification' in window && Notification.permission === 'granted') {
          new Notification('BWSSD.ai alert', { body: `New issue detected on pipeline ${msg.pipeline_id}` });
        }
      };
    };
    open();
    return () => { closed = true; clearTimeout(retry); ws?.close(); };
  }, [user]);

  return <AppCtx.Provider value={{ user, setUser, tick, connected }}>{children}</AppCtx.Provider>;
}

// Fetches `path` and refetches on every real-time change notice.
export function useData(path) {
  const { tick } = useApp();
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const latest = useRef(path);
  latest.current = path;
  const load = useCallback(() => {
    if (!path) return;
    api(path).then(
      data => latest.current === path && setState({ data, error: null, loading: false }),
      error => latest.current === path && setState(s => ({ ...s, error, loading: false })),
    );
  }, [path]);
  useEffect(() => { setState(s => ({ ...s, loading: true })); }, [path]);
  useEffect(load, [load, tick]);
  return { ...state, reload: load };
}

// ----- Formatting -----
export const fmt = (v, d = 1) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? '–' : Number(v).toFixed(d));
export const fmtTime = t => (t ? new Date(t).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '–');
export const label = s => (s ? s.replaceAll('_', ' ').replace(/^./, c => c.toUpperCase()) : '');
export const isStale = (t, intervalMin) => t && Date.now() - new Date(t).getTime() > intervalMin * 60_000;

export const STATUS_COLOR = { normal: '#2e6b45', suspicious: '#8c5800', critical: '#ba1a1a' };
export const NO_DATA_COLOR = '#2b7a9b';
