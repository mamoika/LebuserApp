import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import DomainNotice from '../components/DomainNotice';
import LanguageSwitcher from '../components/LanguageSwitcher';
import logoImg from '../assets/logo-icon.png';

export default function LoginPage() {
  const { t } = useTranslation();
  const { setPasswordWithCode, login } = useAuth();
  const [setupMode, setSetupMode] = useState(false);
  const [username, setUsername] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async event => {
    event.preventDefault();
    if (loading || !username.trim()) return;
    if (setupMode && ([...password.trim()].length < 12 || new TextEncoder().encode(password).length > 72)) {
      setError(t('auth.passwordSetupRequirements'));
      return;
    }
    if (setupMode && password !== confirmation) {
      setError(t('auth.passwordsDontMatch'));
      return;
    }

    setLoading(true);
    setError('');
    try {
      if (setupMode) {
        const result = await setPasswordWithCode(username.trim(), code, password);
        if (result.error) {
          setError(result.error);
          return;
        }
        setSetupMode(false);
        setCode('');
        setConfirmation('');
      }
      const result = await login(username.trim(), password);
      if (result.error) setError(result.error);
    } catch {
      setError(t('auth.requestFailed'));
    } finally {
      setLoading(false);
    }
  };

  const toggleSetupMode = () => {
    setSetupMode(value => !value);
    setCode('');
    setPassword('');
    setConfirmation('');
    setError('');
  };

  return (
    <main className="auth-screen">
      <div className="auth-card">
        <div className="auth-logo-section">
          <img src={logoImg} alt="" style={{ maxWidth: '100%', width: 'auto', height: 'auto', maxHeight: '72px', objectFit: 'contain', marginBottom: '16px' }} />
          <h1 className="sr-only">{t('auth.signIn')} · {t('common.appName')}</h1>
          <p className="auth-subtitle">{t('common.appSubtitle')}</p>
        </div>

        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '16px' }}>
          <LanguageSwitcher size="sm" />
        </div>

        {error && <div className="auth-error" role="alert">{error}</div>}

        <form onSubmit={handleSubmit} className="auth-form" aria-busy={loading}>
          <div className="auth-field">
            <label htmlFor="auth-username">{t('auth.login')}</label>
            <input id="auth-username" name="username" value={username}
              onChange={event => setUsername(event.target.value)} required autoComplete="username"
              autoCapitalize="none" spellCheck={false} placeholder={t('auth.loginPlaceholder')}
              disabled={loading} autoFocus />
          </div>
          {setupMode && (
            <div className="auth-field">
              <label htmlFor="auth-setup-code">{t('auth.setupCode')}</label>
              <input id="auth-setup-code" name="setup-code" value={code}
                onChange={event => setCode(event.target.value)} required autoComplete="one-time-code"
                aria-describedby="auth-setup-hint" spellCheck={false} maxLength={64} disabled={loading} />
              <span id="auth-setup-hint" className="auth-hint">{t('auth.setPasswordHint')}</span>
            </div>
          )}
          <div className="auth-field">
            <label htmlFor="auth-password">{t(setupMode ? 'auth.newPassword' : 'auth.password')}</label>
            <input id="auth-password" name="password" type="password" value={password}
              onChange={event => setPassword(event.target.value)} required
              autoComplete={setupMode ? 'new-password' : 'current-password'}
              aria-describedby={setupMode ? 'auth-password-hint' : undefined} disabled={loading} />
            {setupMode && <span id="auth-password-hint" className="auth-hint">{t('auth.passwordSetupRequirements')}</span>}
          </div>
          {setupMode && (
            <div className="auth-field">
              <label htmlFor="auth-password-confirmation">{t('auth.repeatPassword')}</label>
              <input id="auth-password-confirmation" name="password-confirmation" type="password"
                value={confirmation} onChange={event => setConfirmation(event.target.value)}
                required autoComplete="new-password" disabled={loading} />
            </div>
          )}
          <button type="submit" disabled={loading} className="auth-submit">
            {t(setupMode
              ? (loading ? 'common.saving' : 'auth.setPasswordAndLogin')
              : (loading ? 'auth.signingIn' : 'auth.signIn'))}
          </button>
          <button type="button" className="auth-mode-button" onClick={toggleSetupMode} disabled={loading}>
            {t(setupMode ? 'common.back' : 'auth.useSetupCode')}
          </button>
        </form>
        <DomainNotice />
      </div>
    </main>
  );
}
