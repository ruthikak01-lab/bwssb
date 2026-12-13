import { useState } from 'react';
import { NavLink, Navigate, Route, Routes, useNavigate, Link } from 'react-router-dom';
import { AppProvider, useApp, useData, api, fmtTime } from './lib.jsx';
import { Icon } from './components/ui.jsx';
import Login from './pages/Login.jsx';
import Areas from './pages/Areas.jsx';
import Overview from './pages/Overview.jsx';
import Alerts from './pages/Alerts.jsx';
import AlertDetail from './pages/AlertDetail.jsx';
import Maintenance from './pages/Maintenance.jsx';
import Settings from './pages/Settings.jsx';
import Simulation from './pages/Simulation.jsx';
import Profile from './pages/Profile.jsx';

export default function App() {
  return (
    <AppProvider>
      <Gate />
    </AppProvider>
  );
}

function Gate() {
  const { user } = useApp();
  if (user === undefined) return <p className="p-8 text-ink-muted">Loading…</p>;
  if (!user) return <Login />;
  return (
    <div className="min-h-screen flex flex-col">
      <TopNav />
      <main className="flex-1 w-full max-w-[1400px] mx-auto px-4 sm:px-6 py-6">
        <Routes>
          <Route path="/" element={<Areas />} />
          <Route path="/areas/:areaId" element={<Overview />} />
          <Route path="/alerts" element={<Alerts />} />
          <Route path="/alerts/:id" element={<AlertDetail />} />
          <Route path="/maintenance" element={<Maintenance />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/settings/simulation" element={<Simulation />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </main>
    </div>
  );
}

const NAV = [['/', 'Overview', 'dashboard'], ['/alerts', 'Alerts', 'notifications_active'], ['/maintenance', 'Maintenance', 'build'], ['/settings', 'Settings', 'settings'], ['/profile', 'Profile', 'person']];

function TopNav() {
  const { connected } = useApp();
  return (
    <header className="bg-card border-b border-line sticky top-0 z-20">
      <div className="max-w-[1400px] mx-auto px-4 sm:px-6 h-14 flex items-center gap-4">
        <Link to="/" className="flex items-center gap-1.5 font-semibold text-lg shrink-0">
          <Icon name="water_drop" className="text-primary" /> BWSSD.ai
        </Link>
        <nav className="flex gap-1 overflow-x-auto">
          {NAV.map(([to, text, icon]) => (
            <NavLink key={to} to={to} end={to === '/'}
              className={({ isActive }) => `flex items-center gap-1 rounded-md px-2.5 py-1.5 text-sm whitespace-nowrap ${isActive ? 'bg-secondary/50 font-semibold' : 'text-ink-muted hover:bg-card-low'}`}>
              <Icon name={icon} className="!text-[18px]" /><span className="hidden md:inline">{text}</span>
            </NavLink>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-3">
          <span className={`hidden sm:inline-flex items-center gap-1 text-xs ${connected ? 'text-normal' : 'text-suspicious'}`}>
            <i className={`w-2 h-2 rounded-full ${connected ? 'bg-normal' : 'bg-suspicious'}`} />{connected ? 'Live' : 'Reconnecting'}
          </span>
          <Notifications />
        </div>
      </div>
    </header>
  );
}

function Notifications() {
  const [open, setOpen] = useState(false);
  const { data } = useData('/notifications');
  const navigate = useNavigate();
  const unread = (data || []).filter(n => !n.read_at).length;
  const canAsk = 'Notification' in window && Notification.permission === 'default';

  return (
    <div className="relative">
      <button className="btn !px-2 relative" onClick={() => setOpen(o => !o)} aria-label="Notifications">
        <Icon name="notifications" />
        {unread > 0 && <span className="absolute -top-1.5 -right-1.5 bg-critical text-white text-[10px] font-bold rounded-full min-w-4 h-4 px-1 flex items-center justify-center">{unread}</span>}
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-80 card shadow-lg p-2 z-30">
          <div className="flex items-center justify-between px-2 py-1">
            <span className="text-sm font-semibold">Notifications</span>
            {unread > 0 && <button className="text-xs text-primary" onClick={() => api('/notifications/read-all', { method: 'POST' })}>Mark all read</button>}
          </div>
          {canAsk && <button className="w-full text-left text-xs text-primary px-2 py-1" onClick={() => Notification.requestPermission()}>Enable browser notifications</button>}
          <div className="max-h-80 overflow-y-auto">
            {!data?.length && <p className="text-sm text-ink-muted px-2 py-3">No notifications yet.</p>}
            {data?.map(n => (
              <button key={n.id} className={`w-full text-left px-2 py-2 rounded-md hover:bg-card-low text-sm ${n.read_at ? 'text-ink-muted' : 'font-medium'}`}
                onClick={() => { setOpen(false); navigate(`/alerts/${n.alert_id}`); }}>
                {n.message}
                <span className="block text-xs text-ink-muted font-normal">{fmtTime(n.created_at)}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
