import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth/AuthProvider';
import LoginPage, { SetPasswordPage } from './auth/LoginPage';
import Layout from './components/Layout';
import { ToastProvider } from './components/Toast';
import { Spinner, EmptyState, Button } from './components/ui';
import MyJobs from './features/home/MyJobs';
import JobEditorPage, { NewJobRedirect } from './features/job/JobEditorPage';

const AdminDashboard = lazy(() => import('./features/admin/AdminDashboard'));
const AdminJobPage = lazy(() => import('./features/admin/AdminJobPage'));
const UsersPage = lazy(() => import('./features/admin/UsersPage'));
const SettingsPage = lazy(() => import('./features/admin/SettingsPage'));
const MaintenancePage = lazy(() => import('./features/maintenance/MaintenancePage'));

function AdminOnly({ children }) {
  const { isAdmin } = useAuth();
  return isAdmin ? children : <Navigate to="/" replace />;
}

function Home() {
  const { isAdmin } = useAuth();
  return isAdmin ? <Navigate to="/admin" replace /> : <MyJobs />;
}

function Gate() {
  const { session, profile, loading, recovery, signOut } = useAuth();
  if (loading) return <div className="boot"><Spinner label="Loading…" /></div>;
  if (recovery) return <SetPasswordPage />;
  if (!session) return <LoginPage />;
  if (!profile) return <div className="boot"><Spinner label="Loading your account…" /></div>;
  if (!profile.active) {
    return (
      <div className="boot">
        <EmptyState icon="user" title="Account disabled" action={<Button onClick={signOut}>Sign out</Button>}>
          Your account has been deactivated. Please contact the office.
        </EmptyState>
      </div>
    );
  }
  return (
    <Layout>
      <Suspense fallback={<Spinner />}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/my-jobs" element={<MyJobs />} />
          <Route path="/jobs/new" element={<NewJobRedirect />} />
          <Route path="/jobs/:jobId" element={<JobEditorPage />} />
          <Route path="/admin" element={<AdminOnly><AdminDashboard /></AdminOnly>} />
          <Route path="/admin/jobs/:jobId" element={<AdminOnly><AdminJobPage /></AdminOnly>} />
          <Route path="/admin/users" element={<AdminOnly><UsersPage /></AdminOnly>} />
          <Route path="/admin/settings" element={<AdminOnly><SettingsPage /></AdminOnly>} />
          <Route path="/maintenance" element={<MaintenancePage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </Layout>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <ToastProvider>
          <Gate />
        </ToastProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
