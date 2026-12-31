import React, { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Cloud,
  CloudOff,
  CreditCard,
  FilePlus2,
  FileSearch,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  MoreHorizontal,
  Package,
  RefreshCw,
  RotateCcw,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { StatusBadge } from '../components/StatusBadge';
import { ToastContainer } from '../components/ToastContainer';
import { useErp } from '../context/ErpContext';
import { loadSidebarCollapsedPref, saveSidebarCollapsedPref } from '../services/repository';
import type { StaffPermissionKey } from '../types';

interface NavItem {
  to: string;
  label: string;
  icon: React.FC<{ className?: string }>;
  permission: StaffPermissionKey;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, permission: 'dashboard' },
  { to: '/billing/new', label: 'New Bill', icon: FilePlus2, permission: 'billing' },
  { to: '/customers', label: 'Customers', icon: Users, permission: 'customers' },
  { to: '/invoices', label: 'Bill Search', icon: FileSearch, permission: 'billing' },
  { to: '/stock', label: 'Cylinder Stock', icon: Package, permission: 'stock' },
  { to: '/empty-returns', label: 'Empty Return', icon: RotateCcw, permission: 'empty_returns' },
  { to: '/payments', label: 'Payments', icon: CreditCard, permission: 'payments' },
  { to: '/reports', label: 'Reports', icon: BarChart3, permission: 'reports' },
  { to: '/settings', label: 'Admin Settings', icon: Settings, permission: 'settings' },
];

const MORE_ROUTES = ['/invoices', '/empty-returns', '/payments', '/reports', '/settings'];

export const MainLayout: React.FC = () => {
  const {
    state,
    currentUser,
    cloudStatus,
    cloudError,
    syncNow,
    hasPermission,
    logout,
  } = useErp();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => loadSidebarCollapsedPref());
  const location = useLocation();
  const navigate = useNavigate();

  const visibleNav = NAV_ITEMS.filter((item) => hasPermission(item.permission));

  const currentPageTitle =
    NAV_ITEMS.find((n) =>
      n.to === '/' ? location.pathname === '/' : location.pathname.startsWith(n.to)
    )?.label || 'STAR ENTERPRISES';

  const isMoreActive = MORE_ROUTES.some((r) => location.pathname.startsWith(r));

  const moreItems = visibleNav.filter((item) =>
    ['/invoices', '/empty-returns', '/payments', '/reports', '/settings'].includes(item.to)
  );

  return (
    <div className="min-h-screen flex bg-white text-slate-900">
      {/* Desktop / Laptop Collapsible Sidebar */}
      <aside
        className={`hidden lg:flex lg:flex-col lg:fixed lg:inset-y-0 bg-[#0F2744] text-white border-r border-slate-800 no-print ${
          sidebarCollapsed ? 'lg:w-20' : 'lg:w-64'
        }`}
      >
        <div className="px-4 py-4 border-b border-white/10 flex items-center justify-between gap-2">
          <BrandLogo
            dark
            compact={sidebarCollapsed}
            companyName={state.settings.companyName}
            logoUrl={state.settings.companyLogoUrl}
            size="sm"
          />
          <button
            type="button"
            onClick={() =>
              setSidebarCollapsed((prev) => {
                const next = !prev;
                saveSidebarCollapsedPref(next);
                return next;
              })
            }
            title={sidebarCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
            aria-label={sidebarCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
            className="p-2 rounded-lg text-slate-300 hover:bg-white/10 hover:text-white shrink-0"
          >
            {sidebarCollapsed ? (
              <ChevronRight className="w-4 h-4" />
            ) : (
              <ChevronLeft className="w-4 h-4" />
            )}
          </button>
        </div>

        <nav
          aria-label="Main navigation"
          className="flex-1 overflow-y-auto px-3 py-4 space-y-1.5"
        >
          {visibleNav.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                title={sidebarCollapsed ? item.label : undefined}
                className={({ isActive }) =>
                  `flex items-center ${
                    sidebarCollapsed ? 'justify-center px-2' : 'gap-3 px-3.5'
                  } py-3 rounded-xl text-[15px] font-medium transition-colors ${
                    isActive
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-slate-200 hover:bg-white/10 hover:text-white'
                  }`
                }
              >
                <Icon className="w-5 h-5 shrink-0" />
                {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
              </NavLink>
            );
          })}
        </nav>

        <div className="p-3 border-t border-white/10 bg-[#0B1D33]">
          <div className="flex items-center justify-between gap-2">
            {!sidebarCollapsed && currentUser && (
              <div className="min-w-0">
                <div className="text-xs font-bold text-white truncate">
                  {currentUser.name}
                </div>
                <div className="text-[11px] text-blue-200 font-medium">
                  {currentUser.role}
                </div>
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                logout();
                navigate('/login');
              }}
              title="Sign Out"
              aria-label="Sign Out"
              className={`p-2 rounded-lg bg-white/10 hover:bg-rose-600 text-slate-200 hover:text-white transition-colors ${
                sidebarCollapsed ? 'mx-auto' : 'shrink-0'
              }`}
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Collapsible Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] bg-[#0F2744] text-white flex flex-col h-full shadow-2xl z-10">
            <div className="px-4 py-4 border-b border-white/10 flex items-center justify-between">
              <BrandLogo
                dark
                companyName={state.settings.companyName}
                logoUrl={state.settings.companyLogoUrl}
                size="sm"
              />
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="p-2 rounded-lg text-slate-300 hover:bg-white/10 min-w-[40px] min-h-[40px] flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav
              aria-label="Mobile drawer navigation"
              className="flex-1 overflow-y-auto px-3 py-4 space-y-1.5"
            >
              {visibleNav.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === '/'}
                    onClick={() => setMobileMenuOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center gap-3 px-3.5 py-3 rounded-xl text-[15px] font-medium transition-colors min-h-[44px] ${
                        isActive
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-200 hover:bg-white/10 hover:text-white'
                      }`
                    }
                  >
                    <Icon className="w-5 h-5 shrink-0" />
                    <span>{item.label}</span>
                  </NavLink>
                );
              })}
            </nav>
            <div className="p-3 border-t border-white/10 bg-[#0B1D33] space-y-2">
              {currentUser && (
                <div className="px-1 flex items-center justify-between">
                  <span className="text-xs font-bold text-white truncate">
                    {currentUser.name}
                  </span>
                  <span className="text-[11px] text-blue-200">{currentUser.role}</span>
                </div>
              )}
              <button
                type="button"
                onClick={async () => {
                  setMobileMenuOpen(false);
                  await logout();
                  navigate('/login');
                }}
                className="w-full flex items-center justify-center gap-2 py-2.5 min-h-[44px] rounded-xl bg-white/10 hover:bg-rose-600 text-xs font-semibold text-white"
              >
                <LogOut className="w-4 h-4" />
                Sign Out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Mobile "More" Bottom Sheet */}
      {moreSheetOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex items-end no-print">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMoreSheetOpen(false)}
          />
          <div className="relative w-full bg-white rounded-t-2xl border-t border-slate-200 shadow-2xl p-4 pb-6 z-10 max-h-[80dvh] overflow-y-auto space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <div>
                <h2 className="text-base font-bold text-[#0F2744]">More Options</h2>
                {currentUser && (
                  <p className="text-xs text-slate-500">
                    Signed in as {currentUser.name} ({currentUser.role})
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setMoreSheetOpen(false)}
                aria-label="Close More menu"
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 min-w-[40px] min-h-[40px] flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {moreItems.map((item) => {
                const Icon = item.icon;
                const active = location.pathname.startsWith(item.to);
                return (
                  <button
                    key={item.to}
                    type="button"
                    onClick={() => {
                      setMoreSheetOpen(false);
                      navigate(item.to);
                    }}
                    className={`flex items-center gap-2.5 p-3.5 rounded-xl border text-left min-h-[52px] text-sm font-semibold ${
                      active
                        ? 'bg-[#0F2744] text-white border-[#0F2744]'
                        : 'bg-slate-50 text-slate-800 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-5 h-5 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={async () => {
                setMoreSheetOpen(false);
                await logout();
                navigate('/login');
              }}
              className="w-full flex items-center justify-center gap-2 py-3 min-h-[44px] rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-sm font-semibold"
            >
              <LogOut className="w-4 h-4" />
              Sign Out
            </button>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div
        className={`flex-1 flex flex-col min-w-0 print:pl-0 ${
          sidebarCollapsed ? 'lg:pl-20' : 'lg:pl-64'
        }`}
      >
        {/* Compact Mobile + Clean Desktop Header */}
        <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-3 sm:px-6 lg:px-8 py-2.5 sm:py-3.5 flex items-center justify-between gap-2 no-print">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-xl text-slate-700 hover:bg-slate-100 min-w-[40px] min-h-[40px] flex items-center justify-center shrink-0"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="lg:hidden flex items-center gap-2 min-w-0">
              <BrandLogo
                compact
                companyName={state.settings.companyName}
                logoUrl={state.settings.companyLogoUrl}
                size="sm"
              />
              <h1 className="text-base font-bold text-[#0F2744] truncate">
                {currentPageTitle}
              </h1>
            </div>

            <h1 className="hidden lg:block text-xl font-bold text-[#0F2744] truncate">
              {currentPageTitle}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void syncNow()}
              title={cloudError || 'Synchronize with Supabase'}
              className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-semibold border ${
                cloudStatus === 'connected'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                  : cloudStatus === 'syncing'
                  ? 'bg-blue-50 text-blue-700 border-blue-200'
                  : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
              }`}
            >
              {cloudStatus === 'syncing' ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : cloudStatus === 'offline' || cloudStatus === 'error' ? (
                <CloudOff className="w-3.5 h-3.5" />
              ) : (
                <Cloud className="w-3.5 h-3.5" />
              )}
              <span>
                {cloudStatus === 'connected'
                  ? 'Synced'
                  : cloudStatus === 'syncing'
                  ? 'Syncing...'
                  : cloudStatus === 'offline'
                  ? 'Offline'
                  : 'Sync Error'}
              </span>
            </button>
            {currentUser && (
              <span className="hidden sm:inline-flex">
                <StatusBadge status={currentUser.role} />
              </span>
            )}
            <button
              type="button"
              onClick={() => navigate('/billing/new')}
              className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 min-h-[40px] rounded-xl text-xs sm:text-sm font-semibold text-white bg-[#0F2744] hover:bg-blue-800 shadow-xs"
            >
              <FilePlus2 className="w-4 h-4" />
              <span>New Bill</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-3 sm:p-6 lg:p-8 pb-24 lg:pb-8 max-w-7xl w-full mx-auto bg-white print:p-0 print:pb-0 print:max-w-none">
          {(cloudStatus === 'offline' || cloudStatus === 'error') && (
            <div className="mb-4 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs sm:text-sm text-rose-800 flex flex-wrap items-center justify-between gap-3 no-print">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                <span>
                  <strong>Cloud Synchronization Issue: </strong>
                  {cloudError || 'Unable to reach Supabase cloud backend.'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => void syncNow()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Retry Sync
              </button>
            </div>
          )}
          <Outlet />
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar (5 primary items: Home, New Bill, Customers, Stock, More) */}
      <nav
        aria-label="Mobile bottom navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-slate-200 px-1 py-1 grid grid-cols-5 gap-0.5 shadow-lg no-print"
      >
        <NavLink
          to="/"
          end
          className={({ isActive }) =>
            `flex flex-col items-center justify-center py-1.5 rounded-xl text-[11px] font-semibold min-h-[52px] ${
              isActive ? 'text-[#0F2744] bg-blue-50' : 'text-slate-500'
            }`
          }
        >
          <Home className="w-5 h-5 mb-0.5" />
          <span>Home</span>
        </NavLink>

        <NavLink
          to="/billing/new"
          className={({ isActive }) =>
            `flex flex-col items-center justify-center py-1.5 rounded-xl text-[11px] font-semibold min-h-[52px] ${
              isActive ? 'text-[#0F2744] bg-blue-50' : 'text-slate-500'
            }`
          }
        >
          <FilePlus2 className="w-5 h-5 mb-0.5" />
          <span>New Bill</span>
        </NavLink>

        <NavLink
          to="/customers"
          className={({ isActive }) =>
            `flex flex-col items-center justify-center py-1.5 rounded-xl text-[11px] font-semibold min-h-[52px] ${
              isActive ? 'text-[#0F2744] bg-blue-50' : 'text-slate-500'
            }`
          }
        >
          <Users className="w-5 h-5 mb-0.5" />
          <span>Customers</span>
        </NavLink>

        <NavLink
          to="/stock"
          className={({ isActive }) =>
            `flex flex-col items-center justify-center py-1.5 rounded-xl text-[11px] font-semibold min-h-[52px] ${
              isActive ? 'text-[#0F2744] bg-blue-50' : 'text-slate-500'
            }`
          }
        >
          <Package className="w-5 h-5 mb-0.5" />
          <span>Stock</span>
        </NavLink>

        <button
          type="button"
          onClick={() => setMoreSheetOpen(true)}
          className={`flex flex-col items-center justify-center py-1.5 rounded-xl text-[11px] font-semibold min-h-[52px] ${
            isMoreActive || moreSheetOpen ? 'text-[#0F2744] bg-blue-50' : 'text-slate-500'
          }`}
        >
          <MoreHorizontal className="w-5 h-5 mb-0.5" />
          <span>More</span>
        </button>
      </nav>

      <div className="no-print">
        <ToastContainer />
      </div>
    </div>
  );
};
