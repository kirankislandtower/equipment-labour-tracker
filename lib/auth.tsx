import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { Session, User } from '@supabase/supabase-js';
import { supabase } from './supabase';

type AuthContextType = {
  session: Session | null;
  user: User | null;
  initialized: boolean;
  // The users-table role (ADMIN/FOREMAN/ENGINEER/DRIVER), fetched alongside the
  // auth user -- null until that fetch resolves, even if `user` is already set.
  role: string | null;
  // True after a session was ended because admin deleted (soft-deleted) this
  // login. The login screen shows the "Account Deactivated" message for it.
  deactivatedNotice: boolean;
  showDeactivatedNotice: () => void;
  dismissDeactivatedNotice: () => void;
};

const AuthContext = createContext<AuthContextType>({
  session: null,
  user: null,
  initialized: false,
  role: null,
  deactivatedNotice: false,
  showDeactivatedNotice: () => {},
  dismissDeactivatedNotice: () => {},
});

// How often an open app re-checks whether its login was deleted.
const RECHECK_MS = 2 * 60 * 1000;

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState<string | null>(null);
  const [initialized, setInitialized] = useState<boolean>(false);
  const [deactivatedNotice, setDeactivatedNotice] = useState(false);
  const userIdRef = useRef<string | null>(null);
  const kickingRef = useRef(false);

  // A deleted login's session token stays valid until it expires, so without
  // this a driver/foreman already signed in keeps working after admin deletes
  // them. Sign them out as soon as we see deleted_at, and log a LOGOUT so the
  // admin pages show them Offline.
  const kickOut = useCallback(async (userId: string) => {
    if (kickingRef.current) return;
    kickingRef.current = true;
    try {
      await supabase.from('attendance_logs').insert({ user_id: userId, action: 'LOGOUT' });
    } catch {
      // Best effort -- signing out matters more than the log row.
    }
    setDeactivatedNotice(true);
    await supabase.auth.signOut();
    kickingRef.current = false;
  }, []);

  const loadProfile = useCallback(async (userId: string | undefined) => {
    if (!userId) {
      setRole(null);
      return;
    }
    const { data, error } = await supabase.from('users').select('role, deleted_at').eq('id', userId).maybeSingle();
    // On a network error keep the current state; never kick someone out just
    // because they're offline on site.
    if (error) return;
    if (data?.deleted_at) {
      await kickOut(userId);
      return;
    }
    setRole(data?.role ?? null);
  }, [kickOut]);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setUser(session?.user ?? null);
      userIdRef.current = session?.user?.id ?? null;
      loadProfile(session?.user?.id).finally(() => setInitialized(true));
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        setSession(session);
        setUser(session?.user ?? null);
        userIdRef.current = session?.user?.id ?? null;
        loadProfile(session?.user?.id);
      }
    );

    return () => subscription.unsubscribe();
  }, [loadProfile]);

  // Re-check when the app comes back to the foreground, and periodically while
  // it stays open.
  useEffect(() => {
    const recheck = () => {
      if (userIdRef.current) loadProfile(userIdRef.current);
    };

    const appStateSub = AppState.addEventListener('change', state => {
      if (state === 'active') recheck();
    });

    let onVisible: (() => void) | null = null;
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      onVisible = () => {
        if (document.visibilityState === 'visible') recheck();
      };
      document.addEventListener('visibilitychange', onVisible);
    }

    const timer = setInterval(recheck, RECHECK_MS);

    return () => {
      appStateSub.remove();
      if (onVisible) document.removeEventListener('visibilitychange', onVisible);
      clearInterval(timer);
    };
  }, [loadProfile]);

  const showDeactivatedNotice = useCallback(() => setDeactivatedNotice(true), []);
  const dismissDeactivatedNotice = useCallback(() => setDeactivatedNotice(false), []);

  return (
    <AuthContext.Provider value={{ session, user, initialized, role, deactivatedNotice, showDeactivatedNotice, dismissDeactivatedNotice }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
