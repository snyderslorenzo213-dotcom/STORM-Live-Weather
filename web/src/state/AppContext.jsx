import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { translate } from '../i18n';

const Ctx = createContext(null);

export function useApp() {
  return useContext(Ctx);
}

export function AppProvider({ children }) {
  const [user, setUser] = useState(null);
  const [prefs, setPrefs] = useState(null);
  const [status, setStatus] = useState(null);
  const [booting, setBooting] = useState(true);
  const [toasts, setToasts] = useState([]);

  const toast = useCallback((message, type = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    setToasts((list) => [...list, { id, message, type }]);
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), 4400);
  }, []);

  const load = useCallback(async () => {
    try {
      const data = await api.get('/auth/me');
      setUser(data.user);
      setPrefs(data.preferences);
    } catch {
      setUser(null);
      setPrefs(null);
    } finally {
      setBooting(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const refreshStatus = useCallback(async () => {
    try {
      setStatus(await api.get('/system/status'));
    } catch {
      /* status is advisory */
    }
  }, []);

  useEffect(() => {
    if (user) refreshStatus();
  }, [user, refreshStatus]);

  useEffect(() => {
    document.documentElement.dataset.theme = prefs?.theme || 'midnight';
  }, [prefs?.theme]);

  const login = useCallback(async (email, password) => {
    await api.post('/auth/login', { email, password });
    const me = await api.get('/auth/me');
    setUser(me.user);
    setPrefs(me.preferences);
    return me.user;
  }, []);

  const register = useCallback(async (payload) => {
    await api.post('/auth/register', payload);
    const me = await api.get('/auth/me');
    setUser(me.user);
    setPrefs(me.preferences);
    return me.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } finally {
      setUser(null);
      setPrefs(null);
      setStatus(null);
    }
  }, []);

  const updatePrefs = useCallback(async (patch) => {
    const data = await api.patch('/preferences', patch);
    setPrefs(data.preferences);
    return data.preferences;
  }, []);

  const t = useCallback((key) => translate(prefs?.language || 'en', key), [prefs?.language]);

  const value = useMemo(
    () => ({ user, prefs, status, booting, toasts, toast, login, register, logout, updatePrefs, refreshStatus, t }),
    [user, prefs, status, booting, toasts, toast, login, register, logout, updatePrefs, refreshStatus, t],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
