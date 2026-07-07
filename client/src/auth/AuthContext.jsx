import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { api, setToken, getToken } from '../api.js';
import { canManageWorks } from '../roles.js';

const AuthContext = createContext(null);

// Decodifica o payload de um JWT (sem verificar — só para ler role/email no client).
function decodeJwt(token) {
  try {
    const [, payload] = token.split('.');
    return JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')));
  } catch {
    return null;
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);

  // Restaura sessão a partir do token guardado.
  useEffect(() => {
    const token = getToken();
    if (token) {
      const payload = decodeJwt(token);
      // exp em segundos; verifica validade.
      if (payload && (!payload.exp || payload.exp * 1000 > Date.now())) {
        setUser({
          id: payload.uid, email: payload.email, role: payload.role, team_id: payload.team_id,
          countries: payload.countries || [], departmentIds: payload.departmentIds || [],
        });
      } else {
        setToken(null);
      }
    }
    setReady(true);
  }, []);

  // Logout forçado quando a API devolve 401.
  useEffect(() => {
    const onLogout = () => { setUser(null); };
    window.addEventListener('fc-logout', onLogout);
    return () => window.removeEventListener('fc-logout', onLogout);
  }, []);

  const login = useCallback(async (email, password) => {
    const { token, user: u } = await api.login(email, password);
    setToken(token);
    setUser(u);
    return u;
  }, []);

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
  }, []);

  const canManage = !!user && canManageWorks(user.role);
  const isAdmin = !!user && user.role === 'ADMIN';
  const isTerreno = !!user && user.role === 'TERRENO';

  return (
    <AuthContext.Provider value={{ user, ready, login, logout, canManage, isAdmin, isTerreno }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
