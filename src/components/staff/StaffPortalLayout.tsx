import React, { useState } from 'react';
import {
  BarChart3,
  Building2,
  ClipboardList,
  CreditCard,
  FileSpreadsheet,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  PlusCircle,
  Settings,
  Sun,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { hasPermission } from '../../lib/workflow';
import type { AuthSessionUser } from '../../types/cms';
import { StaffDashboard } from './StaffDashboard';
import { ComplaintsList } from './ComplaintsList';
import { RegisterComplaintPage } from './RegisterComplaintPage';
import { ComplaintDetailPage } from './ComplaintDetailPage';
import {
  CustomersPage,
  DevicesPage,
  PaymentsPage,
  QuotationsPage,
  TechniciansPage,
} from './OperationsPages';
import {
  AuditLogPage,
  ReportsPage,
  SettingsPage,
  StaffManagementPage,
} from './ReportsAndAdminPages';

type StaffPage =
  | 'dashboard'
  | 'complaints'
  | 'register'
  | 'complaint-detail'
  | 'technicians'
  | 'customers'
  | 'devices'
  | 'quotations'
  | 'payments'
  | 'reports'
  | 'staff'
  | 'settings'
  | 'audit';

interface StaffPortalLayoutProps {
  user: AuthSessionUser;
  darkMode: boolean;
  onToggleDark: () => void;
  onSignOut: () => void;
}

const ROLE_LABELS: Record<string, string> = {
  admin: 'Admin',
  executive: 'Complaint Executive',
  manager: 'Service Manager',
  technician: 'Service Technician',
  management: 'Management',
};

export function StaffPortalLayout({
  user,
  darkMode,
  onToggleDark,
  onSignOut,
}: StaffPortalLayoutProps) {
  const [activePage, setActivePage] = useState<StaffPage>('dashboard');
  const [selectedComplaintId, setSelectedComplaintId] = useState<string>('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const openComplaint = (id: string) => {
    setSelectedComplaintId(id);
    setActivePage('complaint-detail');
    setMobileMenuOpen(false);
  };

  const navigate = (page: string) => {
    setActivePage(page as StaffPage);
    setMobileMenuOpen(false);
  };

  const canRegister = hasPermission(user.role, 'register_complaint');
  const canReports = hasPermission(user.role, 'view_reports');

  const navItems: Array<{
    id: StaffPage;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    visible: boolean;
  }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, visible: true },
    { id: 'complaints', label: 'Complaints', icon: ClipboardList, visible: true },
    {
      id: 'register',
      label: 'Register Complaint',
      icon: PlusCircle,
      visible: canRegister,
    },
    { id: 'technicians', label: 'Technicians', icon: Wrench, visible: user.role !== 'technician' },
    { id: 'customers', label: 'Customers', icon: Building2, visible: user.role !== 'technician' },
    { id: 'devices', label: 'Devices', icon: Package, visible: true },
    { id: 'quotations', label: 'Quotations', icon: FileSpreadsheet, visible: user.role !== 'technician' },
    { id: 'payments', label: 'Payments', icon: CreditCard, visible: user.role !== 'technician' },
    {
      id: 'reports',
      label: 'Reports',
      icon: BarChart3,
      visible: canReports,
    },
    {
      id: 'staff',
      label: 'Staff Management',
      icon: Users,
      visible: hasPermission(user.role, 'manage_staff'),
    },
    {
      id: 'settings',
      label: 'Settings',
      icon: Settings,
      visible: hasPermission(user.role, 'manage_settings'),
    },
    {
      id: 'audit',
      label: 'Audit Log',
      icon: History,
      visible: hasPermission(user.role, 'view_audit_log'),
    },
  ];

  const visibleNav = navItems.filter((n) => n.visible);

  // Mobile bottom quick-switch bar items (4 core tabs + More menu)
  const mobileBarItems: Array<{
    id: StaffPage;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    highlight?: boolean;
  }> = [
    { id: 'dashboard', label: 'Home', icon: LayoutDashboard },
    { id: 'complaints', label: 'Tickets', icon: ClipboardList },
    canRegister
      ? { id: 'register', label: 'New', icon: PlusCircle, highlight: true }
      : { id: 'devices', label: 'Devices', icon: Package },
    canReports
      ? { id: 'reports', label: 'Reports', icon: BarChart3 }
      : { id: 'devices', label: 'Devices', icon: Package },
  ];

  const pageTitleMap: Record<StaffPage, string> = {
    dashboard: 'Dashboard',
    complaints: 'Complaints',
    register: 'Register Complaint',
    'complaint-detail': 'Complaint Detail',
    technicians: 'Technicians',
    customers: 'Customers',
    devices: 'Devices',
    quotations: 'Quotations',
    payments: 'Payments',
    reports: 'Reports',
    staff: 'Staff Management',
    settings: 'Settings',
    audit: 'Audit Log',
  };

  const renderSidebarLinks = () => (
    <nav aria-label="Staff navigation" className="flex-1 overflow-y-auto px-3 py-4 space-y-1.5">
      {visibleNav.map((item) => {
        const Icon = item.icon;
        const isActive =
          activePage === item.id ||
          (item.id === 'complaints' && activePage === 'complaint-detail');
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => navigate(item.id)}
            className={`w-full flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold min-h-[44px] transition-all text-left ${
              isActive
                ? 'btn-3d-primary'
                : 'text-slate-700 dark:text-slate-300 hover:bg-blue-50/70 dark:hover:bg-slate-800/80'
            }`}
          >
            <Icon className="h-4 w-4 shrink-0" />
            <span className="truncate">{item.label}</span>
          </button>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen bg-transparent flex">
      {/* Desktop Persistent Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 border-r border-slate-200/80 dark:border-slate-800 bg-white/92 dark:bg-slate-900/95 backdrop-blur-md z-30">
        <div className="h-16 px-5 border-b border-slate-200/80 dark:border-slate-800 flex items-center">
          <button
            type="button"
            onClick={() => navigate('dashboard')}
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap"
          >
            Prestair System LLP
          </button>
        </div>
        {renderSidebarLinks()}
        <div className="p-4 border-t border-slate-200/80 dark:border-slate-800 text-xs space-y-2.5">
          <div>
            <p className="font-semibold text-slate-900 dark:text-white truncate">{user.name}</p>
            <p className="text-blue-700 dark:text-blue-400 font-medium">{ROLE_LABELS[user.role] || user.role}</p>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            className="btn-3d-secondary w-full rounded-xl px-3 py-2 text-xs font-semibold min-h-[40px] flex items-center justify-center gap-2"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile / Tablet Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Staff navigation drawer">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-[2px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="fixed inset-y-0 left-0 w-72 max-w-[85vw] bg-white/95 dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col shadow-2xl">
            <div className="h-14 px-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <span className="font-display text-base font-bold text-slate-900 dark:text-white">
                Prestair Staff
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close staff menu"
                className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[44px] min-w-[44px] flex items-center justify-center"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderSidebarLinks()}
            <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="text-xs">
                <p className="font-semibold text-slate-900 dark:text-white">{user.name}</p>
                <p className="text-blue-700 dark:text-blue-400 font-medium">{ROLE_LABELS[user.role]}</p>
              </div>
              <button
                type="button"
                onClick={onSignOut}
                className="btn-3d-secondary w-full rounded-xl px-3 py-2.5 text-xs font-semibold min-h-[44px] flex items-center justify-center gap-2"
              >
                <LogOut className="h-4 w-4" />
                Sign Out
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Wrapper */}
      <div className="flex-1 flex flex-col min-w-0 lg:pl-64">
        <header className="sticky top-0 z-20 h-14 lg:h-16 border-b border-slate-200/80 dark:border-slate-800 bg-white/90 dark:bg-slate-900/95 backdrop-blur-md px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open staff navigation menu"
              className="lg:hidden p-2 rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[40px] min-w-[40px] flex items-center justify-center"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="text-sm font-medium text-slate-500 dark:text-slate-400 truncate">
              <span className="hidden sm:inline">Prestair</span>
              <span className="hidden sm:inline mx-2 text-slate-300 dark:text-slate-700">/</span>
              <span className="font-display font-bold text-slate-900 dark:text-white">
                {pageTitleMap[activePage]}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden sm:inline text-xs font-medium text-slate-600 dark:text-slate-400 whitespace-nowrap">
              {user.name} · {ROLE_LABELS[user.role]}
            </span>
            <button
              type="button"
              onClick={onToggleDark}
              aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              className="btn-3d-secondary rounded-xl p-2 min-h-[38px] min-w-[38px] flex items-center justify-center"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 pb-24 lg:pb-8 max-w-[1600px] w-full mx-auto">
          {activePage === 'dashboard' && (
            <StaffDashboard
              user={user}
              onOpenComplaint={openComplaint}
              onNavigate={navigate}
            />
          )}
          {activePage === 'complaints' && (
            <ComplaintsList
              user={user}
              onOpenComplaint={openComplaint}
              onRegisterNew={() => navigate('register')}
            />
          )}
          {activePage === 'register' && (
            <RegisterComplaintPage
              onSuccess={(id) => openComplaint(id)}
              onCancel={() => navigate('complaints')}
            />
          )}
          {activePage === 'complaint-detail' && selectedComplaintId && (
            <ComplaintDetailPage
              complaintId={selectedComplaintId}
              user={user}
              onBack={() => navigate('complaints')}
            />
          )}
          {activePage === 'technicians' && (
            <TechniciansPage user={user} onOpenComplaint={openComplaint} />
          )}
          {activePage === 'customers' && (
            <CustomersPage user={user} onOpenComplaint={openComplaint} />
          )}
          {activePage === 'devices' && <DevicesPage user={user} />}
          {activePage === 'quotations' && (
            <QuotationsPage user={user} onOpenComplaint={openComplaint} />
          )}
          {activePage === 'payments' && (
            <PaymentsPage user={user} onOpenComplaint={openComplaint} />
          )}
          {activePage === 'reports' && <ReportsPage onOpenComplaint={openComplaint} />}
          {activePage === 'staff' && <StaffManagementPage />}
          {activePage === 'settings' && <SettingsPage />}
          {activePage === 'audit' && <AuditLogPage />}
        </main>

        {/* Mobile Quick-Switch Bottom Navigation Bar */}
        <nav
          aria-label="Mobile quick navigation"
          className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-16 border-t border-slate-200/90 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md px-2 flex items-center justify-around gap-1 shadow-[0_-6px_20px_-8px_rgba(15,23,42,0.12)]"
        >
          {mobileBarItems.map((item) => {
            const Icon = item.icon;
            const isActive =
              activePage === item.id ||
              (item.id === 'complaints' && activePage === 'complaint-detail');
            return (
              <button
                key={item.id + item.label}
                type="button"
                onClick={() => navigate(item.id)}
                className={`flex-1 flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 min-h-[48px] text-[11px] font-semibold transition-all whitespace-nowrap ${
                  isActive
                    ? 'btn-3d-primary'
                    : item.highlight
                      ? 'text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-slate-800'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="flex-1 flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 min-h-[48px] text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Menu className="h-4 w-4 shrink-0" />
            <span>More</span>
          </button>
        </nav>
      </div>
    </div>
  );
}
