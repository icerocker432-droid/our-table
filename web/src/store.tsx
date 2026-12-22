import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { ApiError, api } from './api';
import { LOCAL_USER, setMode, useMode } from './mode';
import type { User } from './types';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<void>;
  register: (username: string, password: string, displayName: string) => Promise<void>;
  logout: () => Promise<void>;
  setUser: (user: User | null) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const mode = useMode();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  // Re-runs on mode change: switching to local signs the pseudo-user in,
  // switching to the server falls back to the cookie/bearer check.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);

    if (mode === 'local') {
      setUser(LOCAL_USER);
      setLoading(false);
      return () => {
        cancelled = true;
      };
    }

    setUser(null);
    api
      .me()
      .then((me) => {
        if (!cancelled) setUser(me);
      })
      .catch((error) => {
        // 401 simply means "not signed in yet"; anything else is worth a log.
        if (!(error instanceof ApiError) || (error.status !== 401 && error.status !== 0)) {
          console.error('Не удалось проверить сессию', error);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [mode]);

  const login = useCallback(async (username: string, password: string) => {
    setUser(await api.login(username, password));
  }, []);

  const register = useCallback(async (username: string, password: string, displayName: string) => {
    setUser(await api.register(username, password, displayName));
  }, []);

  const logout = useCallback(async () => {
    if (mode === 'local') {
      // Leaving the offline hero is the way back to the real server.
      setUser(null);
      setMode('server');
      return;
    }
    try {
      await api.logout();
    } finally {
      setUser(null);
    }
  }, [mode]);

  const value = useMemo(
    () => ({ user, loading, login, register, logout, setUser }),
    [user, loading, login, register, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth должен использоваться внутри AuthProvider');
  return context;
}
