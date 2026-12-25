import { Component, type ReactNode } from 'react';
import { saveCrash } from '../core/crash/report';
import { getSettings } from '../core/settings/settings';

/** A broken screen offers a reload instead of leaving the window empty. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() { return { failed: true }; }

  componentDidCatch(error: unknown) { if (getSettings().crashReports) saveCrash(error); }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="app-failed" role="alert">
        <h1>Something went wrong</h1>
        <button type="button" onClick={() => window.location.reload()}>Reload</button>
      </main>
    );
  }
}
