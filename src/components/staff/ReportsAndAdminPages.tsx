import React, { useCallback, useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download, FileSpreadsheet, FileText, Plus, Search } from 'lucide-react';
import { apiRequest, useRealtimeRefresh } from '../../lib/api';
import {
  downloadCsv,
  exportFullReportsExcelXlsx,
  exportFullReportsPdf,
} from '../../lib/exports';
import { formatIndianCurrency, formatShortDate } from '../../lib/workflow';
import type {
  AuditLog,
  EnrichedComplaint,
  NotificationRecord,
  StaffRole,
  StaffUser,
  SystemSettings,
} from '../../types/cms';
import { StatusText, TableSkeleton, useToast } from '../ui/ToastAndPrimitives';

// =========================================================
// 11. REPORTS PAGE (CHARTS + EXCEL .XLSX + BRANDED PDF + CSV)
// =========================================================

interface ReportsPayload {
  slaThresholdDays: number;
  byDay: Array<{ date: string; total: number; resolved: number; pending: number }>;
  byMonth: Array<{ month: string; total: number; resolved: number; pending: number }>;
  summary: {
    total: number;
    resolvedCount: number;
    pendingCount: number;
    inWarrantyCount: number;
    outOfWarrantyCount: number;
    quotationsTotal: number;
    quotationsSubmitted: number;
    quotationsApproved: number;
    quotationsRejected: number;
    quotationsValueApproved: number;
    avgResolutionHours: number;
  };
  technicianWise: Array<{
    technicianId: string;
    name: string;
    assigned: number;
    resolved: number;
    pending: number;
    visitsDone: number;
    resolutionRate: number;
  }>;
  customerWise: Array<{
    customerId: string;
    name: string;
    phone: string;
    total: number;
    resolved: number;
    pending: number;
    oowCount: number;
  }>;
  repeatComplaints: EnrichedComplaint[];
  pendingOverSla: EnrichedComplaint[];
}

export function ReportsPage({ onOpenComplaint }: { onOpenComplaint: (id: string) => void }) {
  const { pushToast } = useToast();
  const [data, setData] = useState<ReportsPayload | null>(null);
  const [allComplaints, setAllComplaints] = useState<EnrichedComplaint[]>([]);
  const [loading, setLoading] = useState(true);

  const loadReports = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const [rep, cmps] = await Promise.all([
          apiRequest<ReportsPayload>('/api/reports'),
          apiRequest<{ items: EnrichedComplaint[] }>('/api/complaints?pageSize=500'),
        ]);
        setData(rep);
        setAllComplaints(cmps.items);
      } catch (err) {
        if (!silent) {
          pushToast(err instanceof Error ? err.message : 'Failed to load reports.', 'error');
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [pushToast]
  );

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  useRealtimeRefresh(() => {
    void loadReports(true);
  });

  if (loading) return <TableSkeleton rows={8} cols={5} />;
  if (!data) return null;

  const handleDownloadExcel = () => {
    exportFullReportsExcelXlsx(data, allComplaints);
    pushToast('Excel workbook (.xlsx) downloaded with 6 sheets.', 'success');
  };

  const handleDownloadPdf = () => {
    exportFullReportsPdf(data);
    pushToast('Executive PDF report downloaded.', 'success');
  };

  const handleDownloadCsv = () => {
    downloadCsv(
      'prestair-technician-report.csv',
      ['Technician', 'Assigned', 'Resolved', 'Pending', 'Visits Done', 'Resolution Rate (%)'],
      data.technicianWise.map((t) => [
        t.name,
        t.assigned,
        t.resolved,
        t.pending,
        t.visitsDone,
        `${t.resolutionRate}%`,
      ])
    );
    pushToast('CSV report downloaded.', 'success');
  };

  const warrantyPieData = [
    { name: 'In Warranty', value: data.summary.inWarrantyCount, color: '#2563eb' },
    { name: 'Out of Warranty', value: data.summary.outOfWarrantyCount, color: '#ef4444' },
  ];

  const resolutionRatePct =
    data.summary.total > 0 ? Math.round((data.summary.resolvedCount / data.summary.total) * 100) : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
          Service Reports & Analytics
        </h1>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleDownloadExcel}
            className="btn-3d-success rounded-xl px-4 py-2.5 text-xs font-semibold min-h-[42px] inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <FileSpreadsheet className="h-4 w-4" />
            Download Excel (.xlsx)
          </button>
          <button
            type="button"
            onClick={handleDownloadPdf}
            className="btn-3d-primary rounded-xl px-4 py-2.5 text-xs font-semibold min-h-[42px] inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download className="h-4 w-4" />
            Download PDF
          </button>
          <button
            type="button"
            onClick={handleDownloadCsv}
            className="btn-3d-secondary rounded-xl px-3.5 py-2.5 text-xs font-semibold min-h-[42px] inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <FileText className="h-3.5 w-3.5" />
            CSV
          </button>
        </div>
      </div>

      {/* Colorful Milky Glossy KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="milk-card-emerald rounded-2xl p-4 sm:p-5">
          <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">Resolved vs Pending</p>
          <p className="mt-2 font-mono text-2xl sm:text-3xl font-bold tabular-nums">
            <span className="text-emerald-700 dark:text-emerald-400">{data.summary.resolvedCount}</span>
            <span className="text-slate-400 mx-1.5">/</span>
            <span className="text-amber-600 dark:text-amber-400">{data.summary.pendingCount}</span>
          </p>
          <p className="text-[11px] font-medium text-emerald-700/80 dark:text-emerald-300/80 mt-1 font-mono tabular-nums">
            {resolutionRatePct}% Resolution Rate
          </p>
        </div>

        <div className="milk-card-blue rounded-2xl p-4 sm:p-5">
          <p className="text-xs font-semibold text-blue-800 dark:text-blue-300">Warranty vs Out of Warranty</p>
          <p className="mt-2 font-mono text-2xl sm:text-3xl font-bold tabular-nums">
            <span className="text-blue-700 dark:text-blue-400">{data.summary.inWarrantyCount}</span>
            <span className="text-slate-400 mx-1.5">/</span>
            <span className="text-rose-600 dark:text-rose-400">{data.summary.outOfWarrantyCount}</span>
          </p>
          <p className="text-[11px] font-medium text-blue-700/80 dark:text-blue-300/80 mt-1 font-mono tabular-nums">
            {data.summary.total} Total Logged
          </p>
        </div>

        <div className="milk-card-amber rounded-2xl p-4 sm:p-5">
          <p className="text-xs font-semibold text-amber-800 dark:text-amber-300">Quotations Sub. / Appr.</p>
          <p className="mt-2 font-mono text-2xl sm:text-3xl font-bold tabular-nums text-amber-700 dark:text-amber-400">
            {data.summary.quotationsSubmitted} / {data.summary.quotationsApproved}
          </p>
          <p className="text-[11px] font-medium text-amber-800/80 dark:text-amber-300/80 mt-1 font-mono tabular-nums">
            Approved: {formatIndianCurrency(data.summary.quotationsValueApproved)}
          </p>
        </div>

        <div className="milk-card-violet rounded-2xl p-4 sm:p-5">
          <p className="text-xs font-semibold text-violet-800 dark:text-violet-300">Avg Resolution Time</p>
          <p className="mt-2 font-mono text-2xl sm:text-3xl font-bold tabular-nums text-violet-700 dark:text-violet-400">
            {data.summary.avgResolutionHours} hrs
          </p>
          <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400 mt-1 font-mono tabular-nums">
            {data.pendingOverSla.length} Over {data.slaThresholdDays}d SLA
          </p>
        </div>
      </div>

      {/* Visual Charts Row: Technician Bar Chart + Warranty Donut */}
      <div className="grid lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8 milk-card rounded-2xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Technician Workload & Resolution
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">Resolved vs Pending</span>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.technicianWise} margin={{ top: 8, right: 12, left: -14, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.22} />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} stroke="#64748b" />
                <YAxis tick={{ fontSize: 11 }} stroke="#64748b" allowDecimals={false} />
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
                <Bar dataKey="resolved" name="Resolved" fill="#16a34a" radius={[6, 6, 0, 0]} />
                <Bar dataKey="pending" name="Pending" fill="#f59e0b" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-4 milk-card rounded-2xl p-5 flex flex-col">
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white mb-2">
            Warranty Split
          </h2>
          <div className="h-52 w-full flex-1">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={warrantyPieData}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={48}
                  outerRadius={78}
                  paddingAngle={4}
                >
                  {warrantyPieData.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Pie>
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
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Technician-wise & Customer-wise Tables */}
      <div className="grid lg:grid-cols-2 gap-5">
        <div className="milk-card rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200/80 dark:border-slate-800 font-display text-sm font-bold text-slate-900 dark:text-white">
            Technician-Wise Performance
          </div>
          <div className="p-2 sm:p-3 overflow-x-auto">
            <table className="table-3d w-full text-left text-xs">
              <thead className="font-bold text-slate-700 dark:text-slate-200">
                <tr>
                  <th className="px-4 py-2">Technician</th>
                  <th className="px-4 py-2 text-right">Assigned</th>
                  <th className="px-4 py-2 text-right">Resolved</th>
                  <th className="px-4 py-2 text-right">Pending</th>
                  <th className="px-4 py-2 text-right">Rate</th>
                </tr>
              </thead>
              <tbody>
                {data.technicianWise.map((t) => (
                  <tr key={t.technicianId} className="row-3d">
                    <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-white">{t.name}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{t.assigned}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">{t.resolved}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-amber-600 dark:text-amber-400">{t.pending}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums font-bold text-blue-700 dark:text-blue-400">{t.resolutionRate}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="milk-card rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200/80 dark:border-slate-800 font-display text-sm font-bold text-slate-900 dark:text-white">
            Customer-Wise Summary
          </div>
          <div className="p-2 sm:p-3 overflow-x-auto">
            <table className="table-3d w-full text-left text-xs">
              <thead className="font-bold text-slate-700 dark:text-slate-200">
                <tr>
                  <th className="px-4 py-2">Customer</th>
                  <th className="px-4 py-2 text-right">Total</th>
                  <th className="px-4 py-2 text-right">Resolved</th>
                  <th className="px-4 py-2 text-right">Pending</th>
                  <th className="px-4 py-2 text-right">OOW</th>
                </tr>
              </thead>
              <tbody>
                {data.customerWise.slice(0, 8).map((c) => (
                  <tr key={c.customerId} className="row-3d">
                    <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-white">{c.name}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">{c.total}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">{c.resolved}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-amber-600 dark:text-amber-400">{c.pending}</td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-rose-600 dark:text-rose-400">{c.oowCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Pending > SLA Threshold & Repeat Complaints */}
      <div className="grid lg:grid-cols-2 gap-5">
        <div className="milk-card-rose rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-rose-200/80 dark:border-rose-900/50 flex items-center justify-between">
            <span className="font-display text-sm font-bold text-rose-700 dark:text-rose-300">
              Complaints Pending &gt; {data.slaThresholdDays} Days ({data.pendingOverSla.length})
            </span>
          </div>
          <div className="p-3 space-y-2.5 text-xs">
            {data.pendingOverSla.length === 0 ? (
              <div className="p-2 text-slate-500">No complaints currently exceed SLA threshold.</div>
            ) : (
              data.pendingOverSla.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onOpenComplaint(c.id)}
                  className="milk-card milk-card-interactive w-full rounded-xl px-4 py-3 flex items-center justify-between gap-2 text-left"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-mono font-bold text-blue-700 dark:text-blue-400">
                        {c.complaintNo}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="font-semibold text-slate-900 dark:text-white">{c.outlet?.name}</span>
                    </div>
                    <div className="text-slate-600 dark:text-slate-400 truncate mt-0.5">{c.issueSummary}</div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono font-bold text-rose-600 dark:text-rose-400 tabular-nums">
                      {c.ageDays} days
                    </div>
                    <StatusText status={c.status} />
                  </div>
                </button>
              ))
            )}
          </div>
        </div>

        <div className="milk-card rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200/80 dark:border-slate-800 font-display text-sm font-bold text-slate-900 dark:text-white">
            Repeat / Reopened Complaints ({data.repeatComplaints.length})
          </div>
          <div className="p-3 space-y-2.5 text-xs">
            {data.repeatComplaints.length === 0 ? (
              <div className="p-2 text-slate-500">No repeat or reopened complaints recorded.</div>
            ) : (
              data.repeatComplaints.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onOpenComplaint(c.id)}
                  className="milk-card milk-card-interactive w-full rounded-xl px-4 py-3 flex items-center justify-between gap-2 text-left"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-mono font-bold text-blue-700 dark:text-blue-400">
                        {c.complaintNo}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="font-semibold text-slate-900 dark:text-white">{c.outlet?.name}</span>
                    </div>
                    <div className="text-slate-500 truncate mt-0.5">{c.reopenReason || c.issueSummary}</div>
                  </div>
                  <StatusText status={c.status} />
                </button>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Daily Volume Breakdown */}
      <div className="milk-card rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200/80 dark:border-slate-800 font-display text-sm font-bold text-slate-900 dark:text-white">
          Complaints by Day
        </div>
        <div className="p-2 sm:p-3 overflow-x-auto">
          <table className="table-3d w-full text-left text-xs">
            <thead className="font-bold text-slate-700 dark:text-slate-200">
              <tr>
                <th className="px-4 py-2">Date</th>
                <th className="px-4 py-2 text-right">Logged</th>
                <th className="px-4 py-2 text-right">Resolved / Closed</th>
                <th className="px-4 py-2 text-right">Pending</th>
              </tr>
            </thead>
            <tbody>
              {data.byDay.map((d) => (
                <tr key={d.date} className="row-3d">
                  <td className="px-4 py-2.5 font-mono tabular-nums">{formatShortDate(d.date)}</td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums font-bold">{d.total}</td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">{d.resolved}</td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-amber-600 dark:text-amber-400">{d.pending}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// =========================================================
// 12. STAFF MANAGEMENT PAGE (ADMIN ONLY)
// =========================================================

export function StaffManagementPage() {
  const { pushToast } = useToast();
  const [items, setItems] = useState<StaffUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<StaffRole>('executive');
  const [password, setPassword] = useState('');

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await apiRequest<{ items: StaffUser[] }>('/api/staff');
      setItems(res.items);
    } catch (err) {
      if (!silent) {
        pushToast(err instanceof Error ? err.message : 'Failed to load staff users.', 'error');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void load();
  }, [load]);

  useRealtimeRefresh(() => {
    void load(true);
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/staff', {
        method: 'POST',
        body: JSON.stringify({ name, email, phone, role, password }),
      });
      setName('');
      setEmail('');
      setPhone('');
      setPassword('');
      setShowCreate(false);
      pushToast('Staff account created.', 'success');
      await load();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not create staff user.', 'error');
    }
  };

  const toggleActive = async (staff: StaffUser) => {
    try {
      await apiRequest(`/api/staff/${staff.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: !staff.active }),
      });
      pushToast(`${staff.name} ${staff.active ? 'deactivated' : 'activated'}.`, 'success');
      await load();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Update failed.', 'error');
    }
  };

  const changeRole = async (staff: StaffUser, nextRole: StaffRole) => {
    try {
      await apiRequest(`/api/staff/${staff.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ role: nextRole }),
      });
      pushToast(`Role updated for ${staff.name}.`, 'success');
      await load();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Role update failed.', 'error');
    }
  };

  if (loading) return <TableSkeleton rows={6} cols={5} />;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Staff Management & RBAC
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Create staff accounts, assign operational roles, and manage account status.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate(!showCreate)}
          className="btn-3d-primary rounded-lg px-4 py-2.5 text-xs font-semibold min-h-[42px] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          Add Staff User
        </button>
      </div>

      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="milk-card rounded-2xl p-5 grid sm:grid-cols-2 lg:grid-cols-3 gap-4"
        >
          <div>
            <label htmlFor="su-name" className="block text-xs font-semibold mb-1">Full Name *</label>
            <input id="su-name" required value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[40px]" />
          </div>
          <div>
            <label htmlFor="su-email" className="block text-xs font-semibold mb-1">Work Email *</label>
            <input id="su-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[40px]" />
          </div>
          <div>
            <label htmlFor="su-phone" className="block text-xs font-semibold mb-1">Mobile</label>
            <input id="su-phone" value={phone} onChange={(e) => setPhone(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[40px]" />
          </div>
          <div>
            <label htmlFor="su-role" className="block text-xs font-semibold mb-1">Role *</label>
            <select id="su-role" value={role} onChange={(e) => setRole(e.target.value as StaffRole)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[40px]">
              <option value="admin">Admin</option>
              <option value="executive">Complaint Executive</option>
              <option value="manager">Service Manager</option>
              <option value="technician">Service Technician</option>
              <option value="management">Management (Read-only)</option>
            </select>
          </div>
          <div>
            <label htmlFor="su-pass" className="block text-xs font-semibold mb-1">Initial Password *</label>
            <input id="su-pass" type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[40px]" />
          </div>
          <div className="flex items-end justify-end gap-2">
            <button type="button" onClick={() => setShowCreate(false)} className="btn-3d-secondary rounded-xl px-4 py-2 text-xs font-semibold min-h-[40px]">Cancel</button>
            <button type="submit" className="btn-3d-primary rounded-xl px-4 py-2 text-xs font-semibold min-h-[40px]">Create User</button>
          </div>
        </form>
      )}

      <div className="milk-card rounded-2xl p-2 sm:p-3 overflow-x-auto">
        <table className="table-3d w-full text-left text-xs">
          <thead className="font-bold text-slate-600 dark:text-slate-300">
            <tr>
              <th className="px-4 py-2.5">Name</th>
              <th className="px-4 py-2.5">Email & Phone</th>
              <th className="px-4 py-2.5">Role</th>
              <th className="px-4 py-2.5">Status</th>
              <th className="px-4 py-2.5 text-right">Action</th>
            </tr>
          </thead>
          <tbody>
            {items.map((s) => (
              <tr key={s.id} className="row-3d">
                <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">{s.name}</td>
                <td className="px-4 py-3">
                  <div>{s.email}</div>
                  <div className="font-mono text-slate-500">{s.phone || '—'}</div>
                </td>
                <td className="px-4 py-3">
                  <select
                    aria-label={`Change role for ${s.name}`}
                    value={s.role}
                    onChange={(e) => void changeRole(s, e.target.value as StaffRole)}
                    className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1 text-xs min-h-[34px]"
                  >
                    <option value="admin">Admin</option>
                    <option value="executive">Complaint Executive</option>
                    <option value="manager">Service Manager</option>
                    <option value="technician">Service Technician</option>
                    <option value="management">Management (Read-only)</option>
                  </select>
                </td>
                <td className="px-4 py-3">
                  <span className={s.active ? 'font-semibold text-emerald-700 dark:text-emerald-400' : 'font-semibold text-rose-700 dark:text-rose-400'}>
                    {s.active ? 'Active' : 'Deactivated'}
                  </span>
                </td>
                <td className="px-4 py-3 text-right">
                  <button
                    type="button"
                    onClick={() => void toggleActive(s)}
                    className="btn-3d-secondary rounded-xl px-3 py-1.5 text-xs font-semibold min-h-[34px]"
                  >
                    {s.active ? 'Deactivate' : 'Reactivate'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// =========================================================
// 13. SETTINGS PAGE (ADMIN ONLY)
// =========================================================

export function SettingsPage() {
  const { pushToast } = useToast();
  const [settings, setSettings] = useState<SystemSettings | null>(null);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadSettings = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const [sRes, nRes] = await Promise.all([
          apiRequest<{ settings: SystemSettings }>('/api/settings'),
          apiRequest<{ items: NotificationRecord[] }>('/api/notifications'),
        ]);
        if (!silent) setSettings(sRes.settings);
        setNotifications(nRes.items);
      } catch (err) {
        if (!silent) {
          pushToast(err instanceof Error ? err.message : 'Failed to load settings.', 'error');
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [pushToast]
  );

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  useRealtimeRefresh(() => {
    void loadSettings(true);
  });

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    try {
      const res = await apiRequest<{ settings: SystemSettings }>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(settings),
      });
      setSettings(res.settings);
      pushToast('System settings saved.', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to save settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading || !settings) return <TableSkeleton rows={6} cols={3} />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
          System Settings & Notification Templates
        </h1>
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
          Configure company identity, complaint number format, SLA thresholds, and WhatsApp / Email alerts.
        </p>
      </div>

      <form
        onSubmit={handleSave}
        className="milk-card rounded-2xl p-6 space-y-5"
      >
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label htmlFor="set-co" className="block text-xs font-semibold mb-1">Company Name</label>
            <input id="set-co" value={settings.companyName} onChange={(e) => setSettings({ ...settings, companyName: e.target.value })} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]" />
          </div>
          <div>
            <label htmlFor="set-phone" className="block text-xs font-semibold mb-1">Support Phone</label>
            <input id="set-phone" value={settings.companyPhone} onChange={(e) => setSettings({ ...settings, companyPhone: e.target.value })} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono min-h-[42px]" />
          </div>
          <div>
            <label htmlFor="set-email" className="block text-xs font-semibold mb-1">Support Email</label>
            <input id="set-email" value={settings.companyEmail} onChange={(e) => setSettings({ ...settings, companyEmail: e.target.value })} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]" />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="set-addr" className="block text-xs font-semibold mb-1">Registered Address</label>
            <input id="set-addr" value={settings.companyAddress} onChange={(e) => setSettings({ ...settings, companyAddress: e.target.value })} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]" />
          </div>
          <div>
            <label htmlFor="set-gst" className="block text-xs font-semibold mb-1">GSTIN</label>
            <input id="set-gst" value={settings.gstNo} onChange={(e) => setSettings({ ...settings, gstNo: e.target.value })} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono min-h-[42px]" />
          </div>
          <div>
            <label htmlFor="set-fmt" className="block text-xs font-semibold mb-1">Complaint Number Format</label>
            <input id="set-fmt" value={settings.complaintNoFormat} onChange={(e) => setSettings({ ...settings, complaintNoFormat: e.target.value })} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono min-h-[42px]" />
          </div>
          <div>
            <label htmlFor="set-sla" className="block text-xs font-semibold mb-1">SLA Escalation Threshold (Days)</label>
            <input id="set-sla" type="number" min={1} max={60} value={settings.slaThresholdDays} onChange={(e) => setSettings({ ...settings, slaThresholdDays: Number(e.target.value) || 7 })} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums min-h-[42px]" />
          </div>
        </div>

        <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-3">
          <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
            WhatsApp & Email Notification Templates
          </h2>
          {(
            [
              ['complaintRegistered', 'Complaint Registered'],
              ['technicianAssigned', 'Technician Assigned'],
              ['visitScheduled', 'Visit Scheduled'],
              ['complaintResolved', 'Complaint Resolved'],
              ['slaBreachManager', 'SLA Breach Alert (Manager)'],
            ] as const
          ).map(([key, label]) => (
            <div key={key}>
              <label htmlFor={`tpl-${key}`} className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                {label}
              </label>
              <input
                id={`tpl-${key}`}
                value={settings.notificationTemplates[key]}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    notificationTemplates: {
                      ...settings.notificationTemplates,
                      [key]: e.target.value,
                    },
                  })
                }
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs min-h-[40px]"
              />
            </div>
          ))}
        </div>

        <div className="flex justify-end">
          <button type="submit" disabled={saving} className="btn-3d-primary rounded-xl px-5 py-2.5 text-xs font-semibold min-h-[42px]">
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </form>

      {/* Dispatched Notifications Log */}
      <div className="milk-card rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200/80 dark:border-slate-800 font-display text-sm font-bold text-slate-900 dark:text-white">
          Recent Dispatched Notifications ({notifications.length})
        </div>
        <div className="p-3 space-y-2.5 text-xs">
          {notifications.slice(0, 10).map((n) => (
            <div
              key={n.id}
              className="milk-card rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5"
            >
              <div>
                <span className="font-bold text-blue-700 dark:text-blue-400">{n.channel}</span>
                <span className="text-slate-400 mx-1.5">·</span>
                <span className="font-semibold text-slate-900 dark:text-slate-100">{n.recipient}</span>
                <p className="text-slate-600 dark:text-slate-400 mt-0.5">{n.message}</p>
              </div>
              <span className="font-mono tabular-nums text-slate-500 shrink-0">
                {n.status} · {new Date(n.sentAt).toLocaleString('en-IN')}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// =========================================================
// 14. AUDIT LOG PAGE
// =========================================================

export function AuditLogPage() {
  const { pushToast } = useToast();
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [entity, setEntity] = useState('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const qs = new URLSearchParams({ entity, search });
      const res = await apiRequest<{ items: AuditLog[] }>(`/api/audit-logs?${qs.toString()}`);
      setLogs(res.items);
    } catch (err) {
      if (!silent) {
        pushToast(err instanceof Error ? err.message : 'Failed to load audit log.', 'error');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [entity, search, pushToast]);

  useEffect(() => {
    void load();
  }, [load]);

  useRealtimeRefresh(() => {
    void load(true);
  });

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
          Audit Log
        </h1>
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
          Immutable record of every status change, assignment, quotation, payment, and admin update.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <label htmlFor="audit-search" className="sr-only">Search audit logs</label>
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            id="audit-search"
            type="search"
            placeholder="Search complaint no, user, action..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-9 pr-3 py-2 text-sm min-h-[42px]"
          />
        </div>
        <select
          aria-label="Filter audit entity"
          value={entity}
          onChange={(e) => setEntity(e.target.value)}
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm min-h-[42px]"
        >
          <option value="all">All Entities</option>
          <option value="complaint">Complaints</option>
          <option value="quotation">Quotations</option>
          <option value="visit">Visits</option>
          <option value="resolution">Resolutions</option>
          <option value="service_book">Service Book</option>
          <option value="payment">Payments</option>
          <option value="staff_user">Staff Users</option>
          <option value="settings">Settings</option>
        </select>
      </div>

      {loading ? (
        <TableSkeleton rows={8} cols={5} />
      ) : (
        <div className="milk-card rounded-2xl p-2 sm:p-3 overflow-x-auto">
          <table className="table-3d w-full text-left text-xs">
            <thead className="font-bold text-slate-600 dark:text-slate-300">
              <tr>
                <th className="px-4 py-2.5 whitespace-nowrap">Timestamp</th>
                <th className="px-4 py-2.5 whitespace-nowrap">User & Role</th>
                <th className="px-4 py-2.5 whitespace-nowrap">Action</th>
                <th className="px-4 py-2.5 whitespace-nowrap">Entity / Ref</th>
                <th className="px-4 py-2.5">Details</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.id} className="row-3d">
                  <td className="px-4 py-3 font-mono tabular-nums whitespace-nowrap text-slate-500">
                    {new Date(l.timestamp).toLocaleString('en-IN')}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">{l.userName}</span>
                    <span className="text-slate-400 ml-1">({l.userRole})</span>
                  </td>
                  <td className="px-4 py-3 font-mono font-bold whitespace-nowrap text-blue-700 dark:text-blue-400">
                    {l.action}
                  </td>
                  <td className="px-4 py-3 font-mono whitespace-nowrap">
                    {l.entity} · {l.entityId}
                  </td>
                  <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{l.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
