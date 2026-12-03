import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import * as api from '../services/api';
import { supabase, isSupabaseConfigured } from '../services/supabase';
import type { User } from '../types';

interface AuthCtx {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (username: string, email: string, password: string) => Promise<void>;
  logout: () => void;
  refreshUser: () => Promise<void>;
  setUser: (u: User | null) => void;
}

const AuthContext = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async () => {
    if (isSupabaseConfigured()) {
      try {
        const me = await api.getMe();
        setUser(me);
      } catch {
        setUser(null);
      }
      return;
    }

    if (!api.getToken()) {
      setUser(null);
      return;
    }
    try {
      setUser(await api.getMe());
    } catch (err) {
      if (api.errorStatus(err) === 401) localStorage.removeItem(api.TOKEN_KEY);
      setUser(null);
    }
  }, []);

  useEffect(() => {
    refreshUser().finally(() => setLoading(false));

    if (isSupabaseConfigured()) {
      const {
        data: { subscription },
      } = supabase.auth.onAuthStateChange(async (event, session) => {
        if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
          if (session) {
            localStorage.setItem(api.TOKEN_KEY, session.access_token);
            await refreshUser();
          }
        } else if (event === 'SIGNED_OUT') {
          localStorage.removeItem(api.TOKEN_KEY);
          setUser(null);
        }
      });

      return () => {
        subscription.unsubscribe();
      };
    }
  }, [refreshUser]);

  const login = async (email: string, password: string) => {
    const res = await api.login(email, password);
    setUser(res.user);
  };

  const register = async (username: string, email: string, password: string) => {
    const res = await api.register(username, email, password);
    setUser(res.user);
  };

  const logout = async () => {
    if (isSupabaseConfigured()) {
      await supabase.auth.signOut().catch(() => undefined);
    }
    localStorage.removeItem(api.TOKEN_KEY);
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout, refreshUser, setUser }}>
      {children}
    </AuthContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth debe usarse dentro de AuthProvider');
  return ctx;
}
