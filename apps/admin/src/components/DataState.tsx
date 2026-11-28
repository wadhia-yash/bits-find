import type { DataStateProps } from '../types';

/** Loading and error placeholder shown while a page's data isn't ready. */
export function DataState({ loading, error, onRetry }: DataStateProps) {
  if (loading) {
    return (
      <div className="panel state-box" role="status" aria-live="polite">
        <span className="spinner" aria-hidden="true" />
        <p className="state-text">Loading data…</p>
      </div>
    );
  }
  return (
    <div className="panel state-box" role="alert">
      <p className="state-title">Couldn't load this page</p>
      <p className="state-text">{error}</p>
      <div className="state-actions">
        <button type="button" className="btn btn-primary" onClick={onRetry}>Try again</button>
      </div>
    </div>
  );
}
