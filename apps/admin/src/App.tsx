import { Route, Routes } from 'react-router-dom';
import { RequireAuth } from './auth/RequireAuth';
import { Dashboard } from './Dashboard';
import { Login } from './pages/Login';
import { LOGIN_PATH } from './routes';

/** /login is public; everything else needs a signed-in admin. */
export default function App() {
  return (
    <Routes>
      <Route path={LOGIN_PATH} element={<Login />} />
      <Route
        path="*"
        element={
          <RequireAuth>
            <Dashboard />
          </RequireAuth>
        }
      />
    </Routes>
  );
}
