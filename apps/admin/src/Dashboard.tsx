import { useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { USE_MOCK_API } from './api/client';
import { useHandovers, useItems } from './api/hooks';
import { useAuth } from './auth/AuthContext';
import { DataState } from './components/DataState';
import { Sidebar } from './components/Sidebar';
import { ORGANIZATIONS } from './config/organizations';
import { ALL, PRODUCT_NAME } from './constants';
import { ROUTES } from './routes';
import type { BranchFilter } from './types';

/** Layout for signed-in admins: sidebar, top bar, and the current page. */
export function Dashboard() {
  const { pathname } = useLocation();
  const { user, signOut } = useAuth();

  // Only the organizations this admin belongs to.
  const orgs = ORGANIZATIONS.filter((o) => user?.orgIds.includes(o.id));
  const [orgId, setOrgId] = useState(orgs[0]?.id ?? '');
  const [branchId, setBranchId] = useState<BranchFilter>(ALL);
  const org = orgs.find((o) => o.id === orgId) ?? orgs[0];

  // Data comes from the API (or the mock API) through SWR, already filtered by branch.
  const itemsQuery = useItems(org?.id ?? null, branchId);
  const handoversQuery = useHandovers(org?.id ?? null, branchId);

  useEffect(() => {
    if (org) document.title = `${PRODUCT_NAME} Admin · ${org.name}`;
  }, [org]);

  if (!user) return null; // RequireAuth only renders this once signed in.

  if (!org) {
    return (
      <div className="auth-screen">
        <div className="state-box" role="alert">
          <p className="state-title">No organization on this account</p>
          <p className="state-text">Ask your LnF contact to add {user.email} to your venue.</p>
          <div className="state-actions">
            <button type="button" className="btn" onClick={signOut}>Sign out</button>
          </div>
        </div>
      </div>
    );
  }

  const changeOrg = (id: string) => {
    setOrgId(id);
    setBranchId(ALL); // branches belong to one organization
  };

  const items = itemsQuery.data;
  const handovers = handoversQuery.data;
  const firstError = itemsQuery.error ?? handoversQuery.error;
  const retry = () => {
    void itemsQuery.mutate();
    void handoversQuery.mutate();
  };
  // Refreshing in the background, or loading a newly picked branch over the old numbers.
  const updating = Boolean(items && handovers) && (itemsQuery.isValidating || handoversQuery.isValidating);

  const showBranch = branchId === ALL;
  const current = ROUTES.find((route) => route.path === pathname) ?? ROUTES[0];

  return (
    <div className="shell">
      <Sidebar org={org} orgs={orgs} onOrgChange={changeOrg} user={user} onSignOut={signOut} />
      <main className="main">
        <header className="topbar">
          <div>
            <h1>{current.title}</h1>
            <p className="sub">{current.subtitle}</p>
          </div>
          <div className="topbar-right">
            {updating && (
              <span className="updating" role="status">
                <span className="spinner spinner-sm" aria-hidden="true" /> Updating…
              </span>
            )}
            {USE_MOCK_API && <span className="sample-tag">Sample data</span>}
            <label className="select-label">
              <span className="sr-only">{org.terms.branch}</span>
              <select value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                <option value={ALL}>All {org.terms.branches.toLowerCase()}</option>
                {org.branches.map((b) => (
                  <option key={b.id} value={b.id}>{b.label}</option>
                ))}
              </select>
            </label>
          </div>
        </header>

        {items && handovers && firstError && (
          <div className="banner" role="alert">
            <span>Couldn't refresh: {firstError.message} Showing the last data loaded.</span>
            <button type="button" className="link-btn" onClick={retry}>Try again</button>
          </div>
        )}

        {items && handovers ? (
          <Routes>
            {ROUTES.map(({ path, component: Page }) => (
              <Route
                key={path}
                path={path}
                element={<Page org={org} branchId={branchId} items={items} handovers={handovers} showBranch={showBranch} />}
              />
            ))}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        ) : (
          <DataState loading={!firstError} error={firstError?.message} onRetry={retry} />
        )}
      </main>
    </div>
  );
}
