import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ErpProvider, useErp } from './context/ErpContext';
import { MainLayout } from './layouts/MainLayout';
import { DashboardPage } from './pages/DashboardPage';
import { LoginPage } from './pages/LoginPage';
import type { StaffPermissionKey } from './types';

const NewBillingPage = lazy(() =>
  import('./pages/NewBillingPage').then((m) => ({ default: m.NewBillingPage }))
);
const CustomersPage = lazy(() =>
  import('./pages/CustomersPage').then((m) => ({ default: m.CustomersPage }))
);
const CustomerLedgerPage = lazy(() =>
  import('./pages/CustomerLedgerPage').then((m) => ({ default: m.CustomerLedgerPage }))
);
const InvoiceSearchPage = lazy(() =>
  import('./pages/InvoiceSearchPage').then((m) => ({ default: m.InvoiceSearchPage }))
);
const StockManagementPage = lazy(() =>
  import('./pages/StockManagementPage').then((m) => ({ default: m.StockManagementPage }))
);
const EmptyReturnsPage = lazy(() =>
  import('./pages/EmptyReturnsPage').then((m) => ({ default: m.EmptyReturnsPage }))
);
const PaymentsPage = lazy(() =>
  import('./pages/PaymentsPage').then((m) => ({ default: m.PaymentsPage }))
);
const ReportsPage = lazy(() =>
  import('./pages/ReportsPage').then((m) => ({ default: m.ReportsPage }))
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);

const PageLoader: React.FC = () => (
  <div className="py-16 flex flex-col items-center justify-center text-sm text-slate-500">
    <div className="w-7 h-7 border-2 border-[#0F2744] border-t-transparent rounded-full animate-spin" />
    <span className="mt-2">Loading page...</span>
  </div>
);

const RequireAuth: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, loading } = useErp();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white text-sm text-slate-600">
        Loading STAR ENTERPRISES...
      </div>
    );
  }
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
};

const PermissionGate: React.FC<{
  permission: StaffPermissionKey;
  children: React.ReactNode;
}> = ({ permission, children }) => {
  const { hasPermission } = useErp();
  if (!hasPermission(permission)) {
    return (
      <div className="bg-white rounded-2xl border border-rose-200 p-8 text-center max-w-lg mx-auto mt-8">
        <h2 className="text-base font-bold text-rose-700">Access Restricted</h2>
        <p className="mt-1 text-sm text-slate-600">
          Your current Staff account does not have permission for this section. Ask an Admin to
          update permissions in Admin Settings → User Management.
        </p>
      </div>
    );
  }
  return <Suspense fallback={<PageLoader />}>{children}</Suspense>;
};

export function App() {
  return (
    <ErpProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route
            path="/"
            element={
              <RequireAuth>
                <MainLayout />
              </RequireAuth>
            }
          >
            <Route
              index
              element={
                <PermissionGate permission="dashboard">
                  <DashboardPage />
                </PermissionGate>
              }
            />
            <Route
              path="billing/new"
              element={
                <PermissionGate permission="billing">
                  <NewBillingPage />
                </PermissionGate>
              }
            />
            <Route
              path="customers"
              element={
                <PermissionGate permission="customers">
                  <CustomersPage />
                </PermissionGate>
              }
            />
            <Route
              path="ledger"
              element={
                <PermissionGate permission="customers">
                  <CustomerLedgerPage />
                </PermissionGate>
              }
            />
            <Route
              path="ledger/:customerId"
              element={
                <PermissionGate permission="customers">
                  <CustomerLedgerPage />
                </PermissionGate>
              }
            />
            <Route
              path="invoices"
              element={
                <PermissionGate permission="billing">
                  <InvoiceSearchPage />
                </PermissionGate>
              }
            />
            <Route
              path="stock"
              element={
                <PermissionGate permission="stock">
                  <StockManagementPage />
                </PermissionGate>
              }
            />
            <Route
              path="empty-returns"
              element={
                <PermissionGate permission="empty_returns">
                  <EmptyReturnsPage />
                </PermissionGate>
              }
            />
            <Route
              path="payments"
              element={
                <PermissionGate permission="payments">
                  <PaymentsPage />
                </PermissionGate>
              }
            />
            <Route
              path="reports"
              element={
                <PermissionGate permission="reports">
                  <ReportsPage />
                </PermissionGate>
              }
            />
            <Route
              path="settings"
              element={
                <PermissionGate permission="settings">
                  <SettingsPage />
                </PermissionGate>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </ErpProvider>
  );
}

export default App;
