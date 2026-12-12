import { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { AuthProvider } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import {
  AdminRoute,
  GuestOnlyRoute,
  ProtectedRoute,
} from './components/auth/ProtectedRoute';

const AppLayout = lazy(() =>
  import('./components/layout/AppLayout').then((m) => ({ default: m.AppLayout }))
);
const LoginPage = lazy(() =>
  import('./pages/auth/LoginPage').then((m) => ({ default: m.LoginPage }))
);
const RegisterPage = lazy(() =>
  import('./pages/auth/RegisterPage').then((m) => ({ default: m.RegisterPage }))
);
const PendingApprovalPage = lazy(() =>
  import('./pages/auth/PendingApprovalPage').then((m) => ({ default: m.PendingApprovalPage }))
);
const ForgotPasswordPage = lazy(() =>
  import('./pages/auth/ForgotPasswordPage').then((m) => ({ default: m.ForgotPasswordPage }))
);
const DashboardPage = lazy(() =>
  import('./pages/dashboard/DashboardPage').then((m) => ({ default: m.DashboardPage }))
);
const TripsPage = lazy(() =>
  import('./pages/trips/TripsPage').then((m) => ({ default: m.TripsPage }))
);
const ZayavkaPage = lazy(() =>
  import('./pages/zayavka/ZayavkaPage').then((m) => ({ default: m.ZayavkaPage }))
);
const FinancePage = lazy(() =>
  import('./pages/finance/FinancePage').then((m) => ({ default: m.FinancePage }))
);
const CrmPage = lazy(() =>
  import('./pages/crm/CrmPage').then((m) => ({ default: m.CrmPage }))
);
const AdminBrokersPage = lazy(() =>
  import('./pages/admin/AdminBrokersPage').then((m) => ({ default: m.AdminBrokersPage }))
);
const DriverLocationPage = lazy(() =>
  import('./pages/public/DriverLocationPage').then((m) => ({ default: m.DriverLocationPage }))
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 20_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function RouteFallback() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4 text-xs text-ink-secondary">
      <div className="flex items-center gap-2">
        <Loader2 className="h-4 w-4 animate-spin text-brand-navy" />
        <span>Yüklənir...</span>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter>
            <Suspense fallback={<RouteFallback />}>
              <Routes>
                {/* Public Driver GPS & Fallback Status Page (No Login Required) */}
                <Route path="/loc/:token" element={<DriverLocationPage />} />

                {/* Guest Auth Routes */}
                <Route element={<GuestOnlyRoute />}>
                  <Route path="/login" element={<LoginPage />} />
                  <Route path="/register" element={<RegisterPage />} />
                  <Route path="/forgot-password" element={<ForgotPasswordPage />} />
                </Route>
                <Route path="/pending-approval" element={<PendingApprovalPage />} />

                {/* Protected Broker & Admin Workspace */}
                <Route element={<ProtectedRoute />}>
                  <Route element={<AppLayout />}>
                    <Route path="/dashboard" element={<DashboardPage />} />
                    <Route path="/trips" element={<TripsPage />} />
                    <Route path="/zayavka" element={<ZayavkaPage />} />
                    <Route path="/finance" element={<FinancePage />} />
                    <Route path="/crm" element={<CrmPage />} />

                    {/* Admin Pilot Control */}
                    <Route element={<AdminRoute />}>
                      <Route path="/admin/brokers" element={<AdminBrokersPage />} />
                    </Route>
                  </Route>
                </Route>

                {/* Default Redirect */}
                <Route path="*" element={<Navigate to="/dashboard" replace />} />
              </Routes>
            </Suspense>
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
}
