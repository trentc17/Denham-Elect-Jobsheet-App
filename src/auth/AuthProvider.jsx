import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';

const AuthContext = createContext(null);

// Invitation and password-reset links arrive with the type in the URL hash;
// read it before the Supabase client consumes the hash.
const INITIAL_LINK_TYPE = typeof window !== 'undefined'
  ? (/[#&?]type=(invite|recovery)/.exec(window.location.hash + window.location.search)?.[1] ?? null)
  : null;

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [recovery, setRecovery] = useState(Boolean(INITIAL_LINK_TYPE));

  const loadProfile = useCallback(async user => {
    if (!user) { setProfile(null); return; }
    const { data, error } = await supabase.from('profiles').select('*').eq('id', user.id).maybeSingle();
    if (error && !data) {
      // Offline: keep the last known profile so field work can continue.
      try {
        const cached = JSON.parse(localStorage.getItem('de-profile') || 'null');
        if (cached?.id === user.id) { setProfile(cached); return; }
      } catch { /* ignore */ }
      setProfile({ id: user.id, email: user.email, full_name: '', role: 'electrician', active: true, offline: true });
      return;
    }
    setProfile(data);
    try { localStorage.setItem('de-profile', JSON.stringify(data)); } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    let mounted = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!mounted) return;
      setSession(data.session);
      await loadProfile(data.session?.user);
      if (mounted) setLoading(false);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, next) => {
      if (event === 'PASSWORD_RECOVERY') setRecovery(true);
      setSession(next);
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') {
        // Defer: calling Supabase inside this callback can deadlock the client.
        setTimeout(() => loadProfile(next?.user), 0);
      }
    });
    return () => { mounted = false; subscription.unsubscribe(); };
  }, [loadProfile]);

  const value = useMemo(() => ({
    session,
    user: session?.user ?? null,
    profile,
    loading,
    recovery,
    isAdmin: profile?.role === 'admin' && profile?.active,
    // Administrators can be set up without price access (managed on the Users page).
    canSeePricing: profile?.role === 'admin' && profile?.active && profile?.can_see_pricing !== false,
    signIn: (email, password) => supabase.auth.signInWithPassword({ email, password }),
    signOut: async () => {
      try { localStorage.removeItem('de-profile'); } catch { /* ignore */ }
      await supabase.auth.signOut();
    },
    sendReset: email => supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin }),
    setPassword: async password => {
      const res = await supabase.auth.updateUser({ password });
      if (!res.error) setRecovery(false);
      return res;
    },
    refreshProfile: () => loadProfile(session?.user),
  }), [session, profile, loading, recovery, loadProfile]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  return useContext(AuthContext);
}
