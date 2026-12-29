import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, ApiError } from "../api/client";
import type { LoginOutput, MeOutput } from "../api/types";

type AuthState =
  | { kind: "loading" }
  | { kind: "anonymous" }
  | { kind: "authenticated"; me: MeOutput };

interface AuthValue {
  state: AuthState;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  reload: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ kind: "loading" });

  const reload = useCallback(async () => {
    try {
      const me = await api.get<MeOutput>("/auth/me");
      setState({ kind: "authenticated", me });
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) setState({ kind: "anonymous" });
      else setState({ kind: "anonymous" });
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  const login = useCallback(async (username: string, password: string) => {
    await api.post<LoginOutput>("/auth/login", { username, password });
    const me = await api.get<MeOutput>("/auth/me");
    setState({ kind: "authenticated", me });
  }, []);

  const logout = useCallback(async () => {
    try { await api.post<{ ok: boolean }>("/auth/logout"); } finally { setState({ kind: "anonymous" }); }
  }, []);

  const value = useMemo(() => ({ state, login, logout, reload }), [state, login, logout, reload]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const v = useContext(AuthContext);
  if (!v) throw new Error("AuthProvider missing");
  return v;
}
