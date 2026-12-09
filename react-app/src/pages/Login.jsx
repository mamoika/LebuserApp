import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { PASSWORD_SETUP_PATH } from '../lib/passwordSetupLink';
import DomainNotice from '../components/DomainNotice';
import LanguageSwitcher from '../components/LanguageSwitcher';
import logoImg from '../assets/logo-icon.png';

export default function LoginPage({ setup = false, initialSetup = null, onExitSetup }) {
  const { t } = useTranslation();
  const { getLoginStep, setFirstPassword, setPasswordWithCode, login } = useAuth();
  const { state } = useLocation();
  const navigate = useNavigate();
  const [phase, setPhase] = useState(setup ? 'code' : 'username');
  const [passwordSaved, setPasswordSaved] = useState(false);
  const [username, setUsername] = useState(initialSetup?.username ?? state?.username ?? '');
  const [code, setCode] = useState(initialSetup?.code ?? '');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const usernameStep = phase === 'username';
  const codeStep = phase === 'code';
  const settingPassword = phase === 'first-password' || codeStep;
  const fromLink = codeStep && Boolean(initialSetup);

  const handleSubmit = async event => {
    event.preventDefault();
    if (loading || !username.trim()) return;
    if (settingPassword && ([...password.trim()].length < 12 || new TextEncoder().encode(password).length > 72)) {
      setError(t('auth.passwordSetupRequirements'));
      return;
    }
    if (settingPassword && password !== confirmation) {
      setError(t('auth.passwordsDontMatch'));
      return;
    }

    setLoading(true);
    setError('');
    try {
      if (usernameStep) {
        const result = await getLoginStep(username.trim());
        if (result.error) setError(result.error);
        else setPhase(result.firstPassword ? 'first-password' : 'password');
        return;
      }
      if (settingPassword) {
        const result = codeStep
          ? await setPasswordWithCode(username.trim(), code, password)
          : await setFirstPassword(username.trim(), password);
        if (result.error) {
          setError(result.error);
          return;
        }
        setPasswordSaved(true);
        setPhase('password');
        setCode('');
        setConfirmation('');
        onExitSetup?.();
      }
      const result = await login(username.trim(), password);
      if (result.error) setError(result.error);
      else if (setup) navigate(state?.from || '/', { replace: true });
    } catch {
      setError(t('auth.requestFailed'));
    } finally {
      setLoading(false);
    }
  };

  const changeUsername = () => {
    setPhase('username');
    setPassword('');
    setConfirmation('');
    setPasswordSaved(false);
    setError('');
  };

  return (
    <main className="auth-screen">
      <div className="auth-card">
        <div className="auth-logo-section">
          <img src={logoImg} alt="" style={{ maxWidth: '100%', width: 'auto', height: 'auto', maxHeight: '72px', objectFit: 'contain', marginBottom: '16px' }} />
          {settingPassword ? (
            <h1 className="auth-title">{t('auth.setupTitle')}</h1>
          ) : (
            <>
              <h1 className="sr-only">{t('auth.signIn')} · {t('common.appName')}</h1>
              <p className="auth-subtitle">{t('common.appSubtitle')}</p>
            </>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '16px' }}>
          <LanguageSwitcher size="sm" />
        </div>

        {error && <div className="auth-error" role="alert">{error}</div>}
        {passwordSaved && !loading && <p className="auth-hint" role="status">{t('auth.passwordSaved')}</p>}

        <form key={phase} onSubmit={handleSubmit} className="auth-form" aria-busy={loading}>
          <div className="auth-field">
            <label htmlFor="auth-username">{t('auth.login')}</label>
            <input id="auth-username" name="username" value={username}
              onChange={event => setUsername(event.target.value)} required autoComplete="username"
              autoCapitalize="none" spellCheck={false} placeholder={t('auth.loginPlaceholder')}
              disabled={loading} readOnly={!usernameStep && (!codeStep || fromLink)}
              autoFocus={usernameStep || (codeStep && !fromLink)} />
          </div>
          {codeStep && !fromLink && (
            <div className="auth-field">
              <label htmlFor="auth-setup-code">{t('auth.setupCode')}</label>
              <input id="auth-setup-code" name="setup-code" value={code}
                onChange={event => setCode(event.target.value)} required autoComplete="one-time-code"
                aria-describedby="auth-setup-hint" spellCheck={false} maxLength={64} disabled={loading} />
              <span id="auth-setup-hint" className="auth-hint">{t('auth.setPasswordHint')}</span>
            </div>
          )}
          {!usernameStep && (
            <div className="auth-field">
              <label htmlFor="auth-password">{t(settingPassword ? 'auth.newPassword' : 'auth.password')}</label>
              <input id="auth-password" name="password" type="password" value={password}
                onChange={event => setPassword(event.target.value)} required
                autoComplete={settingPassword ? 'new-password' : 'current-password'}
                aria-describedby={settingPassword ? 'auth-password-hint' : undefined}
                disabled={loading} autoFocus={!codeStep || fromLink} />
              {settingPassword && <span id="auth-password-hint" className="auth-hint">{t('auth.passwordSetupRequirements')}</span>}
            </div>
          )}
          {settingPassword && (
            <div className="auth-field">
              <label htmlFor="auth-password-confirmation">{t('auth.repeatPassword')}</label>
              <input id="auth-password-confirmation" name="password-confirmation" type="password"
                value={confirmation} onChange={event => setConfirmation(event.target.value)}
                required autoComplete="new-password" disabled={loading} />
            </div>
          )}
          <button type="submit" disabled={loading || !username.trim()} className="auth-submit">
            {usernameStep && t(loading ? 'auth.checking' : 'auth.continue')}
            {settingPassword && t(loading ? 'common.saving' : 'auth.setPasswordAndLogin')}
            {phase === 'password' && t(loading ? 'auth.signingIn' : 'auth.signIn')}
          </button>
          {!setup && !usernameStep && (
            <button type="button" className="auth-mode-button" onClick={changeUsername} disabled={loading}>
              {t('auth.changeUser')}
            </button>
          )}
          {(setup || usernameStep) && (
            <Link to={setup ? '/login' : PASSWORD_SETUP_PATH} state={{ ...state, username }} className="auth-mode-button"
              aria-disabled={loading} onClick={event => {
                if (loading) event.preventDefault();
                else if (setup) onExitSetup?.();
              }}>
              {t(setup ? 'auth.goToLogin' : 'auth.useSetupCode')}
            </Link>
          )}
        </form>
        <DomainNotice />
      </div>
    </main>
  );
}
