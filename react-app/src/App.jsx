import { Fragment, useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import LoginPage from './pages/Login';
import Dashboard from './pages/Dashboard';
import KioskLogin from './pages/KioskLogin';
import { PASSWORD_SETUP_PATH } from './lib/passwordSetupLink';

const ProtectedRoute = ({ children }) => {
  const { user, kioskDevice } = useAuth();
  if (!user) {
    return <Navigate to={kioskDevice?.token ? '/kiosk' : '/login'} replace />;
  }
  return <Fragment key={user.session_token}>{children}</Fragment>;
};

const PublicRoute = ({ children }) => {
  const { user } = useAuth();
  const location = useLocation();
  if (user) {
    return <Navigate to={location.state?.from || '/'} replace />;
  }
  return children;
};

function useModalScrollLock() {
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return undefined;

    let locked = false;
    let scrollY = 0;
    let raf = null;
    const body = document.body;
    const root = document.documentElement;

    const hasVisibleModal = () => [...document.querySelectorAll('.ap-overlay, .overlay, .journal-overlay')]
      .some(el => {
        const style = window.getComputedStyle(el);
        return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
      });

    const lock = () => {
      if (locked) return;
      locked = true;
      scrollY = window.scrollY || root.scrollTop || 0;
      body.classList.add('modal-open');
      root.classList.add('modal-open');
      body.style.position = 'fixed';
      body.style.top = `-${scrollY}px`;
      body.style.left = '0';
      body.style.right = '0';
      body.style.width = '100%';
    };

    const unlock = () => {
      if (!locked) return;
      locked = false;
      body.classList.remove('modal-open');
      root.classList.remove('modal-open');
      body.style.position = '';
      body.style.top = '';
      body.style.left = '';
      body.style.right = '';
      body.style.width = '';
      window.scrollTo(0, scrollY);
    };

    const syncLock = () => {
      raf = null;
      if (hasVisibleModal()) lock();
      else unlock();
    };

    const scheduleSync = () => {
      if (raf) return;
      raf = window.requestAnimationFrame(syncLock);
    };

    const observer = new MutationObserver(scheduleSync);
    observer.observe(body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style'],
    });
    syncLock();

    return () => {
      observer.disconnect();
      if (raf) window.cancelAnimationFrame(raf);
      unlock();
    };
  }, []);
}

function App({ initialPasswordSetup }) {
  useModalScrollLock();
  const [passwordSetup, setPasswordSetup] = useState(initialPasswordSetup);

  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/kiosk" element={<KioskLogin />} />
          <Route path="/login" element={
            <PublicRoute>
              <LoginPage />
            </PublicRoute>
          } />
          <Route path={PASSWORD_SETUP_PATH} element={
            <LoginPage setup initialSetup={passwordSetup} onExitSetup={() => setPasswordSetup(null)} />
          } />
          <Route path="/register" element={<Navigate to="/login" replace />} />
          <Route path="/*" element={
            <ProtectedRoute>
              <Dashboard />
            </ProtectedRoute>
          } />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
