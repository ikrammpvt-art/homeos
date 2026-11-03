import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import './index.css';
import { LANDING_PATH, SIGNIN_PARAM, hasStoredSession, shouldShowLanding } from './utils/landingRedirect';

// Signed-out visitors at "/" see the public landing page first; "/?signin" and returns from
// Google or email links always open the app.
const storage = (() => { try { return window.localStorage; } catch { return null; } })();
const { pathname, search, hash } = window.location;
if (shouldShowLanding({ pathname, search, hash, hasSession: hasStoredSession(storage) })) {
  window.location.replace(LANDING_PATH);
} else {
  const params = new URLSearchParams(search);
  if (params.has(SIGNIN_PARAM)) {
    params.delete(SIGNIN_PARAM);
    const rest = params.toString();
    window.history.replaceState(null, '', `${pathname}${rest ? `?${rest}` : ''}${hash}`);
  }
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <AppErrorBoundary>
        <App />
      </AppErrorBoundary>
    </React.StrictMode>,
  );
}
