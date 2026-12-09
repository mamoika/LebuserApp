import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import i18n, { SUPPORTED_LANGUAGES } from '../i18n/index.js';
import { setSentryUser, clearSentryUser } from '../lib/sentry';
import { getSessionDeviceInfo } from '../lib/deviceInfo';
import { MODULE_ACCESS, normalizeModuleAccess } from '../lib/modulePermissions';
import { scheduleSessionExpiry } from '../lib/sessionExpiry';

const applyLanguage = (lang) => {
  if (lang && SUPPORTED_LANGUAGES.includes(lang) && i18n.language !== lang) {
    i18n.changeLanguage(lang);
  }
};

const AuthContext = createContext({});
export const useAuth = () => useContext(AuthContext);

const STORAGE_KEY = 'lebuser_user';
const BACKUP_KEY  = 'lebuser_admin_backup'; // kopia sesji admina podczas impersonacji
const KIOSK_DEVICE_KEY = 'lebuser_kiosk_device';
export const PRIVACY_NOTICE_VERSION = 'privacy_notice_v1';

const loadModuleAccess = async (sessionToken, role, username, fallback = null) => {
  if (!sessionToken) return normalizeModuleAccess(role, fallback, username);
  try {
    const { data, error } = await supabase.rpc('get_my_module_permissions', {
      p_session_token: sessionToken,
    });
    if (error || data?.error) return normalizeModuleAccess(role, fallback, username);
    return normalizeModuleAccess(role, data?.module_access, username);
  } catch {
    // Zachowaj dotychczasowe prawa roli podczas wdrażania migracji lub awarii RPC.
    return normalizeModuleAccess(role, fallback, username);
  }
};

const isSessionExpired = (session) => {
  if (!session?.session_expires_at) return false;
  const expiresAt = Date.parse(session.session_expires_at);
  return Number.isFinite(expiresAt) && expiresAt <= Date.now();
};

const readStoredSession = (key) => {
  const stored = localStorage.getItem(key);
  if (!stored) return null;
  try {
    const parsed = JSON.parse(stored);
    if (isSessionExpired(parsed)) {
      localStorage.removeItem(key);
      return null;
    }
    return parsed;
  } catch {
    localStorage.removeItem(key);
    return null;
  }
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(() => readStoredSession(STORAGE_KEY));
  const [adminBackup, setAdminBackup] = useState(() => readStoredSession(BACKUP_KEY));
  const sessionTokenRef = useRef(user?.session_token);
  const moduleAccessRef = useRef(user?.module_access || null);

  useEffect(() => {
    moduleAccessRef.current = user?.module_access || null;
  }, [user?.module_access]);

  // Synchronizuj język z zapisaną sesją (źródło prawdy = baza).
  useEffect(() => {
    applyLanguage(user?.language);
  }, [user?.language]);

  // Powiąż błędy w Sentry z zalogowanym użytkownikiem (id konta, login, rola)
  // — żeby od razu wiedzieć, czy coś pękło u kierowcy, czy u admina.
  useEffect(() => {
    if (user?.id) setSentryUser({ id: user.id, username: user.username, role: user.role });
    else clearSentryUser();
  }, [user?.id, user?.username, user?.role]);

  const storeUser = useCallback((userData) => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(userData));
    sessionTokenRef.current = userData.session_token;
    setUser(userData);
  }, []);

  const attachDeviceInfo = useCallback(async (sessionToken) => {
    if (!sessionToken) return;
    try {
      const { device_label, user_agent } = getSessionDeviceInfo();
      await supabase.rpc('set_session_client_info', {
        p_session_token: sessionToken,
        p_device_label: device_label,
        p_user_agent: user_agent,
      });
    } catch {
      // Device metadata is helpful for admins, but should never block login.
    }
  }, []);

  const clearSession = useCallback(() => {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(BACKUP_KEY);
    sessionTokenRef.current = undefined;
    setUser(null);
    setAdminBackup(null);
  }, []);

  const refreshUserProfile = useCallback(async () => {
    const token = user?.session_token;
    if (!token) return;
    const { data, error } = await supabase.rpc('session_user', {
      p_session_token: token,
    });
    if (error || sessionTokenRef.current !== token) return;
    const fresh = Array.isArray(data) ? data[0] : data;
    if (!fresh?.id) {
      clearSession();
      return;
    }
    const moduleAccess = await loadModuleAccess(
      token,
      fresh.role,
      fresh.username,
      moduleAccessRef.current
    );
    setUser((prev) => {
      if (!prev || prev.session_token !== token) return prev;
      const next = {
        ...prev,
        id: fresh.id,
        username: fresh.username,
        name: fresh.name,
        role: fresh.role,
        routes: fresh.routes,
        module_access: moduleAccess,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  }, [clearSession, user?.session_token]);

  useEffect(() => {
    refreshUserProfile();
  }, [refreshUserProfile]);

  useEffect(() => {
    const refreshPermissions = () => {
      if (document.visibilityState === 'visible') refreshUserProfile();
    };
    window.addEventListener('focus', refreshPermissions);
    document.addEventListener('visibilitychange', refreshPermissions);
    return () => {
      window.removeEventListener('focus', refreshPermissions);
      document.removeEventListener('visibilitychange', refreshPermissions);
    };
  }, [refreshUserProfile]);

  useEffect(() => {
    if (user?.session_token && !user?.kiosk_mode) {
      attachDeviceInfo(user.session_token);
    }
  }, [attachDeviceInfo, user?.kiosk_mode, user?.session_token]);

  useEffect(() => {
    const token = user?.session_token;
    return scheduleSessionExpiry(user?.session_expires_at, () => {
      if (sessionTokenRef.current === token) clearSession();
    });
  }, [clearSession, user?.session_expires_at, user?.session_token]);

  const getLoginStep = async username => {
    const { data, error } = await supabase.rpc('get_login_step', { p_username: username });
    // Keep ordinary sign-in usable while the database and frontend are deployed.
    if (error?.code === 'PGRST202') return { firstPassword: false };
    if (error) return { error: i18n.t('auth.requestFailed') };
    return { firstPassword: data?.first_password === true };
  };

  const savePassword = async (rpc, values) => {
    const { data, error } = await supabase.rpc(rpc, values);
    if (data?.error === 'invalid_password_setup_code') return { error: i18n.t('auth.invalidSetupCode') };
    if (data?.error === 'invalid_new_password') return { error: i18n.t('auth.passwordSetupRequirements') };
    if (data?.error === 'first_password_unavailable') return { error: i18n.t('auth.firstPasswordUnavailable') };
    if (error || !data?.ok) return { error: i18n.t('auth.requestFailed') };
    return { ok: true };
  };

  const setFirstPassword = (username, password) => savePassword('set_new_account_password', {
    p_username: username, p_password: password,
  });

  const setPasswordWithCode = (username, code, password) => savePassword('set_password_with_code', {
    p_username: username, p_code: code, p_password: password,
  });

  const login = async (username, password) => {
    const { data, error } = await supabase.rpc('login_user', {
      p_username: username,
      p_password: password,
    });
    if (error) return { error: i18n.t('auth.requestFailed') };
    if (!data?.session_token) return { error: i18n.t('auth.invalidCredentials') };

    const userData = {
      id: data.id,
      username: data.username,
      name: data.name,
      role: data.role,
      routes: data.routes,
      language: data.language,
      privacy_notice_ack_at: data.privacy_notice_ack_at,
      privacy_notice_ack_version: data.privacy_notice_ack_version,
      session_token: data.session_token,
      session_expires_at: data.session_expires_at,
    };
    userData.module_access = await loadModuleAccess(data.session_token, data.role, data.username);
    storeUser(userData);
    applyLanguage(data.language);
    return { ok: true };
  };

  const readKioskDevice = useCallback(() => {
    try {
      return JSON.parse(localStorage.getItem(KIOSK_DEVICE_KEY) || 'null');
    } catch {
      localStorage.removeItem(KIOSK_DEVICE_KEY);
      return null;
    }
  }, []);

  const activateKioskDevice = async (name) => {
    const { data, error } = await supabase.rpc('admin_activate_kiosk_device', {
      p_session_token: user?.session_token || null,
      p_name: name,
    });
    if (error) return { error: error.message };
    if (data?.error) return { error: data.error };
    const device = {
      id: data.device_id,
      name: data.device_name,
      token: data.device_token,
    };
    localStorage.setItem(KIOSK_DEVICE_KEY, JSON.stringify(device));
    return { ok: true, device };
  };

  const getKioskDrivers = async () => {
    const device = readKioskDevice();
    if (!device?.token) return { error: i18n.t('kiosk.notActive') };
    const { data, error } = await supabase.rpc('get_kiosk_drivers', {
      p_device_token: device.token,
    });
    if (error) return { error: error.message };
    if (data?.error) {
      if (data.code === 'device_inactive') {
        localStorage.removeItem(KIOSK_DEVICE_KEY);
        return { error: data.error, device_revoked: true };
      }
      return { error: data.error };
    }
    return data;
  };

  const kioskLogin = async (userId) => {
    const device = readKioskDevice();
    if (!device?.token) return { error: i18n.t('kiosk.notActive') };
    const { data, error } = await supabase.rpc('kiosk_login_driver', {
      p_device_token: device.token,
      p_user_id: userId,
    });
    if (error) return { error: error.message };
    if (data?.error) return { error: data.error };

    const userData = {
      id: data.id,
      username: data.username,
      name: data.name,
      role: data.role,
      routes: data.routes,
      language: data.language,
      privacy_notice_ack_at: data.privacy_notice_ack_at,
      privacy_notice_ack_version: data.privacy_notice_ack_version,
      session_token: data.session_token,
      session_expires_at: data.session_expires_at,
      kiosk_mode: true,
      kiosk_device_id: data.kiosk_device_id,
      kiosk_device_name: data.kiosk_device_name,
    };
    userData.module_access = await loadModuleAccess(data.session_token, data.role, data.username);
    storeUser(userData);
    applyLanguage(data.language);
    return { ok: true };
  };

  const switchKioskUser = useCallback(async () => {
    const token = user?.session_token;
    clearSession();
    if (token) await supabase.rpc('logout_user', { p_session_token: token });
  }, [clearSession, user?.session_token]);

  const impersonate = async (targetUserId) => {
    const { data, error } = await supabase.rpc('admin_impersonate_user', {
      p_session_token: user?.session_token || null,
      p_user_id: targetUserId,
    });
    if (error) return { error: error.message };
    if (data?.error) return { error: data.error };

    // Zapisz backup aktualnej sesji admina
    const backup = user;
    localStorage.setItem(BACKUP_KEY, JSON.stringify(backup));
    setAdminBackup(backup);

    const targetUser = {
      id: data.id,
      username: data.username,
      name: data.name,
      role: data.role,
      routes: data.routes,
      language: data.language,
      has_password: data.has_password,
      privacy_notice_ack_at: data.privacy_notice_ack_at,
      privacy_notice_ack_version: data.privacy_notice_ack_version,
      session_token: data.session_token,
      session_expires_at: data.session_expires_at,
    };
    targetUser.module_access = await loadModuleAccess(data.session_token, data.role, data.username);
    await attachDeviceInfo(data.session_token);
    storeUser(targetUser);
    applyLanguage(data.language);
    return { ok: true };
  };

  // Zmiana języka interfejsu. Aktualizuje i18n + localStorage (przez detektor),
  // a dla zalogowanego użytkownika zapisuje preferencję w bazie.
  const setLanguage = useCallback(async (lang) => {
    if (!SUPPORTED_LANGUAGES.includes(lang)) return { error: i18n.t('auth.unsupportedLanguage') };
    await i18n.changeLanguage(lang);
    setUser((prev) => {
      if (!prev) return prev;
      const next = { ...prev, language: lang };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      return next;
    });
    const token = user?.session_token;
    if (token) {
      const { error } = await supabase.rpc('set_user_language', {
        p_session_token: token,
        p_language: lang,
      });
      if (error) return { error: error.message };
    }
    return { ok: true };
  }, [user?.session_token]);

  const acknowledgePrivacyNotice = async (version = PRIVACY_NOTICE_VERSION) => {
    const token = user?.session_token;
    const { data, error } = await supabase.rpc('acknowledge_privacy_notice', {
      p_session_token: token || null,
      p_version: version,
    });
    if (error) return { error: error.message };
    if (data?.error) return { error: data.error };

    setUser(previous => {
      if (!previous || previous.session_token !== token || sessionTokenRef.current !== token) return previous;
      const next = {
        ...previous,
        privacy_notice_ack_at: data.privacy_notice_ack_at,
        privacy_notice_ack_version: data.privacy_notice_ack_version,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      return next;
    });
    return { ok: true };
  };

  // Wróć do konta admina
  const stopImpersonating = async () => {
    if (!adminBackup) return { error: i18n.t('auth.noSavedAdminSession') };
    const impersonatedToken = user?.session_token;
    if (impersonatedToken && impersonatedToken !== adminBackup.session_token) {
      try {
        await supabase.rpc('logout_user', { p_session_token: impersonatedToken });
      } catch {
        // Local admin restore should not be blocked by a transient revoke failure.
      }
    }
    if (!adminBackup.session_token) {
      clearSession();
      return { needsLogin: true };
    }
    storeUser(adminBackup);
    localStorage.removeItem(BACKUP_KEY);
    setAdminBackup(null);
    return { ok: true };
  };

  const signOut = useCallback(() => {
    const tokens = [user?.session_token, adminBackup?.session_token].filter(Boolean);
    [...new Set(tokens)].forEach((token) => {
      supabase.rpc('logout_user', { p_session_token: token });
    });
    clearSession();
  }, [adminBackup?.session_token, clearSession, user?.session_token]);

  const role = user?.role ?? null;
  const isAdmin = role === 'admin';
  const isAdminViewer = role === 'admin_viewer' || role === 'admin_viewer_driver';
  const isDriver = role === 'driver' || role === 'admin_viewer_driver';
  const isViewer = role === 'viewer';
  const isTunnel = role === 'tunnel';
  const isPacker = role === 'packer';
  const moduleAccess = normalizeModuleAccess(role, user?.module_access, user?.username);
  const canViewModule = module => (moduleAccess[module] || 0) >= MODULE_ACCESS.view;
  const canEditModule = module => (moduleAccess[module] || 0) >= MODULE_ACCESS.edit;

  // Zgodność ze starszymi komponentami; nowe widoki używają canViewModule/canEditModule.
  const canViewLaundry = canViewModule('wash');
  const canViewAdminData = ['live_routes', 'work_schedule', 'costs'].some(canViewModule);
  // Panel sterujący widzi każda rola administracyjna (admin i podglądy admina).
  const canViewControlPanel = isAdmin || isAdminViewer;

  return (
    <AuthContext.Provider value={{
      user,
      sessionToken: user?.session_token ?? null,
      adminBackup,       // nie null = jesteśmy w trybie impersonacji
      login,
      activateKioskDevice,
      getKioskDrivers,
      kioskLogin,
      switchKioskUser,
      kioskDevice: readKioskDevice(),
      getLoginStep,
      setFirstPassword,
      setPasswordWithCode,
      impersonate,
      stopImpersonating,
      acknowledgePrivacyNotice,
      setLanguage,
      refreshUserProfile,
      signOut,
      isAdmin,
      isAdminViewer,
      canViewControlPanel,
      isDriver,
      isViewer,
      moduleAccess,
      canViewModule,
      canEditModule,
      canViewAdminData,
      canEdit: canEditModule('route') || canEditModule('schedule'),
      isTunnel,
      isPacker,
      canViewLaundry
    }}>
      {children}
    </AuthContext.Provider>
  );
};
