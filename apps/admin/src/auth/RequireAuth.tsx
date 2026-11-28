import { Navigate, useLocation } from 'react-router-dom';
import { LOGIN_PATH } from '../routes';
import type { RequireAuthProps } from '../types';
import { useAuth } from './AuthContext';

/** Shows its children only to a signed-in admin; everyone else goes to /login. */
export function RequireAuth({ children }: RequireAuthProps) {
  const { status, error, retry, signOut } = useAuth();
  const location = useLocation();

  if (status === 'checking') {
    return (
      <div className="auth-screen">
        <p className="loading-text" role="status">Checking your session…</p>
      </div>
    );
  }
  if (status === 'error') {
    return (
      <div className="auth-screen">
        <div className="state-box" role="alert">
          <p className="state-title">Couldn't check your session</p>
          <p className="state-text">{error}</p>
          <div className="state-actions">
            <button type="button" className="btn btn-primary" onClick={retry}>Try again</button>
            <button type="button" className="btn" onClick={signOut}>Sign in again</button>
          </div>
        </div>
      </div>
    );
  }
  if (status === 'signed-out') {
    // Remember where they were going, so signing in brings them back there.
    return <Navigate to={LOGIN_PATH} replace state={{ from: location.pathname + location.search }} />;
  }
  return <>{children}</>;
}
