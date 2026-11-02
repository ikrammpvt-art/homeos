import React from 'react';

/**
 * Last-resort screen: if any part of the app crashes while drawing, show a plain message with a Reload
 * button instead of a blank white page. Saved records are not affected; only the screen failed.
 */
export class AppErrorBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    // Name only: never log patient data that may be part of the message.
    console.error('[App] screen error:', error instanceof Error ? error.name : 'error');
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="min-h-screen flex items-center justify-center p-4 bg-slate-50 dark:bg-slate-950">
        <section role="alert" className="w-full max-w-md bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6">
          <h1 className="text-lg font-bold text-slate-900 dark:text-white">This screen stopped working</h1>
          <p className="mt-2 text-sm text-slate-700 dark:text-slate-300">
            Your saved records are safe. Reload the page to continue. If it happens again, tell the clinic admin what you clicked just before.
          </p>
          <button type="button" onClick={() => window.location.reload()}
            className="mt-4 min-h-11 px-4 rounded-lg bg-teal-700 text-white text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2">
            Reload
          </button>
        </section>
      </main>
    );
  }
}
