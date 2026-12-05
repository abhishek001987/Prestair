import React, { useCallback, useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  CalendarClock,
  Camera,
  CheckCircle2,
  ClipboardList,
  Clock,
  IndianRupee,
  Plus,
  RotateCcw,
  Sparkles,
  Wallet,
} from 'lucide-react';
import { apiRequest, useRealtimeRefresh } from '../../lib/api';
import { formatIndianCurrency, formatShortDate, hasPermission } from '../../lib/workflow';
import type { AuthSessionUser, EnrichedComplaint } from '../../types/cms';
import { StatusText, TableSkeleton, WarrantyText, useToast } from '../ui/ToastAndPrimitives';

interface DashboardData {
  kpis: {
    totalComplaints: number;
    pendingComplaints: number;
    visitsDueToday: number;
    resolvedComplaints: number;
    reopenedComplaints: number;
    todaysNew: number;
    paymentsReceived: number;
    paymentsPending: number;
    slaBreachedCount: number;
  };
  ageingBuckets: Array<{ bucket: string; count: number }>;
  monthlyTrend: Array<{ key: string; label: string; total: number; resolved: number }>;
  recentComplaints: EnrichedComplaint[];
  slaBreachedList: EnrichedComplaint[];
}

interface StaffDashboardProps {
  user: AuthSessionUser;
  onOpenComplaint: (id: string) => void;
  onNavigate: (page: string) => void;
}

const AGEING_COLORS = ['#10b981', '#2563eb', '#f59e0b', '#ea580c', '#e11d48'];

export function StaffDashboard({ user, onOpenComplaint, onNavigate }: StaffDashboardProps) {
  const { pushToast } = useToast();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  const loadDashboard = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const res = await apiRequest<DashboardData>('/api/dashboard');
        setData(res);
      } catch (err) {
        if (!silent) {
          pushToast(err instanceof Error ? err.message : 'Failed to load dashboard.', 'error');
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [pushToast]
  );

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  useRealtimeRefresh(() => {
    void loadDashboard(true);
  });

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-28 rounded-2xl milk-card animate-pulse" />
          ))}
        </div>
        <TableSkeleton rows={6} cols={6} />
      </div>
    );
  }

  if (!data) return null;

  const isTech = user.role === 'technician';

  const kpiCards = [
    {
      label: 'Total Complaints',
      value: String(data.kpis.totalComplaints),
      cardClass: 'milk-card-blue',
      valueTone: 'text-blue-700 dark:text-blue-300',
      iconTone: 'text-blue-600 dark:text-blue-400',
      icon: ClipboardList,
      target: 'complaints',
    },
    {
      label: 'Pending Complaints',
      value: String(data.kpis.pendingComplaints),
      cardClass: 'milk-card-amber',
      valueTone: 'text-amber-700 dark:text-amber-300',
      iconTone: 'text-amber-600 dark:text-amber-400',
      icon: Clock,
      target: 'complaints',
    },
    {
      label: 'Visits Due Today',
      value: String(data.kpis.visitsDueToday),
      cardClass: 'milk-card-violet',
      valueTone: 'text-violet-700 dark:text-violet-300',
      iconTone: 'text-violet-600 dark:text-violet-400',
      icon: CalendarClock,
      target: 'complaints',
    },
    {
      label: 'Resolved',
      value: String(data.kpis.resolvedComplaints),
      cardClass: 'milk-card-emerald',
      valueTone: 'text-emerald-700 dark:text-emerald-300',
      iconTone: 'text-emerald-600 dark:text-emerald-400',
      icon: CheckCircle2,
      target: 'complaints',
    },
    {
      label: 'Reopened',
      value: String(data.kpis.reopenedComplaints),
      cardClass: 'milk-card-rose',
      valueTone: 'text-rose-700 dark:text-rose-300',
      iconTone: 'text-rose-600 dark:text-rose-400',
      icon: RotateCcw,
      target: 'complaints',
    },
    {
      label: "Today's New",
      value: String(data.kpis.todaysNew),
      cardClass: 'milk-card-blue',
      valueTone: 'text-sky-700 dark:text-sky-300',
      iconTone: 'text-sky-600 dark:text-sky-400',
      icon: Sparkles,
      target: 'complaints',
    },
    {
      label: 'Payments Received',
      value: formatIndianCurrency(data.kpis.paymentsReceived),
      cardClass: 'milk-card-emerald',
      valueTone: 'text-emerald-700 dark:text-emerald-300',
      iconTone: 'text-emerald-600 dark:text-emerald-400',
      icon: IndianRupee,
      target: isTech ? 'complaints' : 'payments',
    },
    {
      label: 'Payments Pending',
      value: formatIndianCurrency(data.kpis.paymentsPending),
      cardClass: 'milk-card-amber',
      valueTone: 'text-amber-700 dark:text-amber-300',
      iconTone: 'text-amber-600 dark:text-amber-400',
      icon: Wallet,
      target: isTech ? 'complaints' : 'payments',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Operations Dashboard
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            {isTech ? `Assigned queue · ${user.name}` : 'Live service overview'}
          </p>
        </div>
        {hasPermission(user.role, 'register_complaint') && (
          <button
            type="button"
            onClick={() => onNavigate('register')}
            className="btn-3d-primary rounded-xl px-4 py-2.5 text-sm font-semibold min-h-[44px] flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            Register Complaint
          </button>
        )}
      </div>

      {/* SLA Escalation Strip */}
      {data.kpis.slaBreachedCount > 0 && (
        <div className="milk-card-rose rounded-2xl px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <div className="text-sm">
              <span className="font-semibold text-rose-900 dark:text-rose-200">
                {data.kpis.slaBreachedCount} SLA Escalation{data.kpis.slaBreachedCount > 1 ? 's' : ''}
              </span>
              <span className="block text-xs text-rose-700 dark:text-rose-300 mt-0.5 font-mono tabular-nums">
                {data.slaBreachedList.slice(0, 4).map((c, idx) => (
                  <React.Fragment key={c.id}>
                    {idx > 0 && <span className="mx-1.5">·</span>}
                    <button
                      type="button"
                      onClick={() => onOpenComplaint(c.id)}
                      className="underline font-semibold hover:text-rose-900 dark:hover:text-rose-100"
                    >
                      {c.complaintNo} ({c.ageDays}d)
                    </button>
                  </React.Fragment>
                ))}
              </span>
            </div>
          </div>
          {hasPermission(user.role, 'view_reports') && (
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="btn-3d-danger rounded-xl px-3.5 py-2 text-xs font-semibold min-h-[40px] whitespace-nowrap shrink-0"
            >
              View Escalations
            </button>
          )}
        </div>
      )}

      {/* 8 Colorful Glossy KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        {kpiCards.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <button
              key={kpi.label}
              type="button"
              onClick={() => onNavigate(kpi.target)}
              className={`${kpi.cardClass} rounded-2xl p-4 sm:p-5 text-left transition-transform duration-150 hover:-translate-y-0.5 focus:outline-none`}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-600 dark:text-slate-300 leading-tight">
                  {kpi.label}
                </p>
                <Icon className={`h-4 w-4 shrink-0 ${kpi.iconTone}`} />
              </div>
              <p className={`mt-2.5 font-mono text-xl sm:text-2xl xl:text-3xl font-bold tabular-nums truncate ${kpi.valueTone}`}>
                {kpi.value}
              </p>
            </button>
          );
        })}
      </div>

      {/* Charts Row: Monthly Trend + Ageing Buckets */}
      <div className="grid lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 milk-card rounded-2xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Monthly Complaint Trend
            </h2>
            <span className="text-xs font-medium text-blue-700 dark:text-blue-400">Logged vs Resolved</span>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data.monthlyTrend} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.22} />
                <XAxis dataKey="label" tick={{ fontSize: 12 }} stroke="#64748b" />
                <YAxis tick={{ fontSize: 12 }} stroke="#64748b" allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    border: '1px solid #334155',
                    borderRadius: '10px',
                    color: '#f8fafc',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Line type="monotone" dataKey="total" name="Total Logged" stroke="#2563eb" strokeWidth={2.75} dot={{ r: 3.5 }} />
                <Line type="monotone" dataKey="resolved" name="Resolved" stroke="#10b981" strokeWidth={2.75} dot={{ r: 3.5 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 milk-card rounded-2xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Pending Ageing Buckets
            </h2>
            <span className="text-xs font-medium text-amber-700 dark:text-amber-400">Open Queue</span>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.ageingBuckets} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.22} />
                <XAxis dataKey="bucket" tick={{ fontSize: 11 }} stroke="#64748b" />
                <YAxis tick={{ fontSize: 12 }} stroke="#64748b" allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    border: '1px solid #334155',
                    borderRadius: '10px',
                    color: '#f8fafc',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="count" name="Pending" radius={[8, 8, 0, 0]}>
                  {data.ageingBuckets.map((entry, idx) => (
                    <Cell key={entry.bucket} fill={AGEING_COLORS[idx % AGEING_COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Recent Complaints Table — 3D Sculpted Clickable Rows */}
      <div className="milk-card rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Recent Complaints
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('complaints')}
            className="btn-3d-secondary rounded-xl px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap"
          >
            View All
          </button>
        </div>
        <div className="overflow-x-auto px-0.5">
          <table className="table-3d w-full text-left text-sm min-w-[760px]">
            <thead className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              <tr>
                <th className="px-4 whitespace-nowrap">Complaint No</th>
                <th className="px-4 whitespace-nowrap">Party / Outlet</th>
                <th className="px-4 whitespace-nowrap">Issue</th>
                <th className="px-4 whitespace-nowrap">Warranty</th>
                <th className="px-4 whitespace-nowrap">Technician</th>
                <th className="px-4 whitespace-nowrap">Status</th>
                <th className="px-4 whitespace-nowrap text-right">Age</th>
              </tr>
            </thead>
            <tbody>
              {data.recentComplaints.map((c) => {
                const mediaCount = c.attachments.filter(
                  (a) => a.fileType === 'photo' || a.fileType === 'video'
                ).length;
                return (
                  <tr
                    key={c.id}
                    onClick={() => onOpenComplaint(c.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onOpenComplaint(c.id);
                      }
                    }}
                    tabIndex={0}
                    role="button"
                    aria-label={`Open complaint ${c.complaintNo}`}
                    className="row-3d row-3d-clickable"
                  >
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="font-mono font-bold text-blue-700 dark:text-blue-400 tabular-nums">
                        {c.complaintNo}
                      </div>
                      <div className="flex items-center gap-2 text-xs text-slate-500 font-mono">
                        <span>{formatShortDate(c.createdAt)}</span>
                        {mediaCount > 0 && (
                          <span className="inline-flex items-center gap-0.5 text-emerald-700 dark:text-emerald-400 font-sans font-semibold">
                            <Camera className="h-3 w-3" />
                            {mediaCount}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">{c.outlet?.name || c.customer?.name}</div>
                      <div className="text-xs text-slate-500 font-mono">{c.customer?.phone}</div>
                    </td>
                    <td className="px-4 py-3 max-w-xs">
                      <div className="font-semibold text-slate-800 dark:text-slate-200 truncate">{c.issueSummary}</div>
                      <div className="text-xs text-slate-500 truncate">{c.device?.productName}</div>
                    </td>
                    <td className="px-4 py-3">
                      <WarrantyText status={c.warrantyStatus} />
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-slate-700 dark:text-slate-300">
                      {c.assignedTechnicianName || 'Unassigned'}
                    </td>
                    <td className="px-4 py-3">
                      <StatusText status={c.status} />
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                      <span className={c.slaBreached ? 'font-bold text-rose-600 dark:text-rose-400' : 'text-slate-600 dark:text-slate-400'}>
                        {c.ageDays}d
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
