import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import './tailwind.css'
import './index.css'
import i18n from './i18n/index.js'
import { initSentry, captureError } from './lib/sentry'
import { setupChunkReload } from './lib/chunkReload'
import { readPasswordSetupLink } from './lib/passwordSetupLink'

const initialPasswordSetup = readPasswordSetupLink(window.location, window.history)

// Inicjalizacja monitoringu błędów. No-op bez VITE_SENTRY_DSN.
initSentry()
// Po deployu stare lazy-chunki znikają z CDN — cichy auto-reload zamiast crasha.
setupChunkReload()

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidCatch(error, info) {
    // React połyka błędy renderu z window.onerror — zgłaszamy je ręcznie.
    captureError(error, { componentStack: info?.componentStack });
  }
  render() {
    if (this.state.hasError) {
      return (
        <main className="auth-screen">
          <div className="auth-card">
            <h1 className="auth-title">{i18n.t('auth.errorAppCrashed')}</h1>
            <button type="button" className="auth-submit" onClick={() => window.location.reload()}>{i18n.t('common.retry')}</button>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App initialPasswordSetup={initialPasswordSetup} />
    </ErrorBoundary>
  </React.StrictMode>,
)
