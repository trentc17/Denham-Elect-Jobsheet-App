import { useEffect, useState } from 'react';
import { NavLink, Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { LOGO_DATA_URI } from '../brand';
import Icon from './Icon';

function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  return online;
}

export default function Layout({ children }) {
  const { profile, isAdmin, signOut } = useAuth();
  const online = useOnline();
  const [menu, setMenu] = useState(false);
  const name = profile?.full_name || profile?.email || '';
  const initials = name.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map(s => s[0]?.toUpperCase()).join('') || '?';

  return (
    <div className="shell">
      <header className={`topbar ${isAdmin ? 'is-admin' : ''}`}>
        <div className="topbar-inner">
          <Link to="/" className="brand" aria-label="Denham Electrical – home">
            <img src={LOGO_DATA_URI} alt="" className="brand-logo" />
            <span className="brand-text">
              <strong>DENHAM ELECTRICAL</strong>
              <small>Job sheets</small>
            </span>
          </Link>
          <nav className="topnav" aria-label="Main">
            {isAdmin ? (
              <>
                <NavLink to="/admin" end><Icon name="grid" size={16} /><span>Dashboard</span></NavLink>
                <NavLink to="/maintenance"><Icon name="calendar" size={16} /><span>Maintenance</span></NavLink>
                <NavLink to="/admin/users"><Icon name="users" size={16} /><span>Users</span></NavLink>
                <NavLink to="/admin/settings"><Icon name="settings" size={16} /><span>Settings</span></NavLink>
              </>
            ) : (
              <>
                <NavLink to="/" end><Icon name="list" size={16} /><span>My jobs</span></NavLink>
                <NavLink to="/maintenance"><Icon name="calendar" size={16} /><span>Maintenance</span></NavLink>
              </>
            )}
          </nav>
          <div className="user-menu">
            <button type="button" className="avatar" onClick={() => setMenu(m => !m)} aria-expanded={menu} aria-label="Account menu">
              {initials}
            </button>
            {menu && (
              <>
                <div className="menu-backdrop" onClick={() => setMenu(false)} />
                <div className="menu" role="menu">
                  <div className="menu-head">
                    <strong>{profile?.full_name || 'Signed in'}</strong>
                    <span>{profile?.email}</span>
                    <span className="menu-role">{isAdmin ? 'Administrator' : 'Electrician'}</span>
                  </div>
                  {isAdmin && <Link to="/my-jobs" className="menu-item" onClick={() => setMenu(false)} role="menuitem"><Icon name="list" size={16} /> My own jobs</Link>}
                  <button type="button" className="menu-item" onClick={signOut} role="menuitem"><Icon name="logout" size={16} /> Sign out</button>
                </div>
              </>
            )}
          </div>
        </div>
      </header>
      {!online && (
        <div className="offline-bar" role="status">
          <Icon name="cloudOff" size={16} /> You're offline. Keep working – changes are saved on this device and will sync automatically.
        </div>
      )}
      <main className="page">{children}</main>
      <footer className="footer">
        <img src={LOGO_DATA_URI} alt="" width="28" />
        <span>Denham Electrical Pty Ltd · Electrical Lic. EC15143</span>
      </footer>
    </div>
  );
}
