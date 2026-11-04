import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import './index.css';
import { IN_APP_KEY, LANDING_PATH, SIGNIN_PARAM, shouldShowLanding } from './utils/landingRedirect';

// The main address opens the public homepage; "/?signin" (Sign in / Open HomeOS) and returns from
// Google or email links open the app. A tab that is already in the app stays in it on reload.
const tabStore = (() => { try { return window.sessionStorage; } catch { return null; } })();
const inApp = (() => { try { return tabStore?.getItem(IN_APP_KEY) === '1'; } catch { return false; } })();
const { pathname, search, hash } = window.location;
if (shouldShowLanding({ pathname, search, hash, inApp })) {
  window.location.replace(LANDING_PATH);
} else {
  try { tabStore?.setItem(IN_APP_KEY, '1'); } catch { /* storage blocked: the app still opens */ }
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
