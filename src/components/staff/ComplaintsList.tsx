import React, { useCallback, useEffect, useState } from 'react';
import { Camera, Download, FileSpreadsheet, LayoutList, Plus, Search, Table2 } from 'lucide-react';
import { apiRequest, useRealtimeRefresh } from '../../lib/api';
import { exportComplaintsExcelCsv, exportComplaintsExcelXlsx } from '../../lib/exports';
import {
  formatExcelDate,
  formatIndianCurrency,
  formatShortDate,
  hasPermission,
} from '../../lib/workflow';
import type { AuthSessionUser, EnrichedComplaint, StaffUser } from '../../types/cms';
import { EmptyState, StatusText, TableSkeleton, WarrantyText, useToast } from '../ui/ToastAndPrimitives';

const STATUS_FILTERS = [
  'All',
  'New',
  'Warranty',
  'Out-of-Warranty',
  'Quotation Pending',
  'Quotation Submitted',
  'Visit Pending',
  'Resolved',
  'Reopened',
  'Closed',
] as const;

interface ComplaintsListProps {
  user: AuthSessionUser;
  onOpenComplaint: (id: string) => void;
  onRegisterNew: () => void;
}

export function ComplaintsList({ user, onOpenComplaint, onRegisterNew }: ComplaintsListProps) {
  const { pushToast } = useToast();
  const [filter, setFilter] = useState<string>('All');
  const [search, setSearch] = useState('');
  const [technicianId, setTechnicianId] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [viewMode, setViewMode] = useState<'excel' | 'compact'>('excel');

  const [items, setItems] = useState<EnrichedComplaint[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [technicians, setTechnicians] = useState<StaffUser[]>([]);
  const [loading, setLoading] = useState(true);

  const loadList = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const qs = new URLSearchParams({
        filter,
        search,
        technicianId,
        dateFrom,
        dateTo,
        page: String(page),
        pageSize: '15',
      });
      const res = await apiRequest<{
        items: EnrichedComplaint[];
        total: number;
        totalPages: number;
      }>(`/api/complaints?${qs.toString()}`);
      setItems(res.items);
      setTotal(res.total);
      setTotalPages(res.totalPages);
    } catch (err) {
      if (!silent) {
        pushToast(err instanceof Error ? err.message : 'Failed to fetch complaints.', 'error');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [filter, search, technicianId, dateFrom, dateTo, page, pushToast]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useRealtimeRefresh(() => {
    void loadList(true);
  });

  useEffect(() => {
    apiRequest<{ technicians: StaffUser[] }>('/api/technicians')
      .then((res) => setTechnicians(res.technicians))
      .catch(() => {});
  }, []);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Complaints Tracker
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {total} matching record{total === 1 ? '' : 's'} · Complete Excel tracker column parity
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
            <button
              type="button"
              onClick={() => setViewMode('excel')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold min-h-[36px] whitespace-nowrap ${
                viewMode === 'excel'
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Table2 className="h-3.5 w-3.5" />
              Excel Columns
            </button>
            <button
              type="button"
              onClick={() => setViewMode('compact')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold min-h-[36px] whitespace-nowrap ${
                viewMode === 'compact'
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <LayoutList className="h-3.5 w-3.5" />
              Compact
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              exportComplaintsExcelXlsx(items);
              pushToast('Excel tracker (.xlsx) downloaded.', 'success');
            }}
            className="btn-3d-success rounded-xl px-3.5 py-2 text-xs font-semibold min-h-[40px] flex items-center gap-1.5 whitespace-nowrap"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Excel (.xlsx)
          </button>

          <button
            type="button"
            onClick={() => {
              exportComplaintsExcelCsv(items);
              pushToast('CSV downloaded.', 'success');
            }}
            className="btn-3d-secondary rounded-xl px-3 py-2 text-xs font-semibold min-h-[40px] flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            CSV
          </button>

          {hasPermission(user.role, 'register_complaint') && (
            <button
              type="button"
              onClick={onRegisterNew}
              className="btn-3d-primary rounded-xl px-4 py-2 text-xs font-semibold min-h-[40px] flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              New Complaint
            </button>
          )}
        </div>
      </div>

      {/* Filter Bar */}
      <div className="milk-card rounded-2xl p-4 space-y-4">
        {/* Segmented Filter Tabs */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1.5">
          {STATUS_FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => {
                setFilter(f);
                setPage(1);
              }}
              className={`rounded-xl px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 min-h-[36px] transition-all ${
                filter === f
                  ? 'btn-3d-primary'
                  : 'btn-3d-secondary'
              }`}
            >
              {f}
            </button>
          ))}
        </div>

        {/* Search, Technician & Date Range Controls */}
        <div className="grid sm:grid-cols-2 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-5 relative">
            <label htmlFor="cmp-search" className="sr-only">Search complaints</label>
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="cmp-search"
              type="search"
              placeholder="Search complaint no, party, mobile, serial, issue..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-3 py-2 text-sm min-h-[42px]"
            />
          </div>

          <div className="lg:col-span-3">
            <label htmlFor="cmp-tech-filter" className="sr-only">Filter by technician</label>
            <select
              id="cmp-tech-filter"
              value={technicianId}
              onChange={(e) => {
                setTechnicianId(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]"
            >
              <option value="all">All Technicians</option>
              <option value="unassigned">Unassigned Only</option>
              {technicians.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-2">
            <label htmlFor="cmp-date-from" className="sr-only">From date</label>
            <input
              id="cmp-date-from"
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]"
            />
          </div>

          <div className="lg:col-span-2">
            <label htmlFor="cmp-date-to" className="sr-only">To date</label>
            <input
              id="cmp-date-to"
              type="date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]"
            />
          </div>
        </div>
      </div>

      {/* Table */}
      {loading ? (
        <TableSkeleton rows={8} cols={7} />
      ) : items.length === 0 ? (
        <EmptyState
          title="No complaints match your filters"
          description="Adjust the status filter, date range, or search keyword to view complaints."
          actionLabel="Reset Filters"
          onAction={() => {
            setFilter('All');
            setSearch('');
            setTechnicianId('all');
            setDateFrom('');
            setDateTo('');
            setPage(1);
          }}
        />
      ) : viewMode === 'excel' ? (
        <div className="milk-card rounded-2xl p-3 sm:p-4 overflow-x-auto">
          <table className="table-3d w-full text-left text-xs min-w-[1440px]">
            <thead className="font-semibold text-slate-700 dark:text-slate-200">
              <tr>
                <th className="px-3 whitespace-nowrap">Date / Day</th>
                <th className="px-3 whitespace-nowrap">Complaint No</th>
                <th className="px-3 whitespace-nowrap">Party Name</th>
                <th className="px-3 whitespace-nowrap">Mobile No</th>
                <th className="px-3 whitespace-nowrap">Issue</th>
                <th className="px-3 whitespace-nowrap">Technician Name</th>
                <th className="px-3 whitespace-nowrap">Warranty Status</th>
                <th className="px-3 whitespace-nowrap">Item Code / Name</th>
                <th className="px-3 whitespace-nowrap">Invoice No. & Date</th>
                <th className="px-3 whitespace-nowrap">Resolution Update</th>
                <th className="px-3 whitespace-nowrap">Service Charges</th>
                <th className="px-3 whitespace-nowrap">Problem Identified</th>
                <th className="px-3 whitespace-nowrap">Resolution / Working Update</th>
                <th className="px-3 whitespace-nowrap text-right">S.No</th>
              </tr>
            </thead>
            <tbody>
              {items.map((c) => {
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
                    aria-label={`Open complaint ${c.complaintNo} for ${c.outlet?.name || c.customer?.name}`}
                    className="row-3d row-3d-clickable"
                  >
                    <td className="px-3 py-3 font-mono tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-400">
                      {formatExcelDate(c.createdAt)}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <span className="font-mono font-bold text-blue-700 dark:text-blue-400 tabular-nums">
                        {c.complaintNo}
                      </span>
                      <div className="flex items-center gap-2 mt-0.5">
                        {c.slaBreached && (
                          <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                            SLA {c.ageDays}d
                          </span>
                        )}
                        {mediaCount > 0 && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                            <Camera className="h-3 w-3" />
                            {mediaCount}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-3 font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {c.outlet?.name || c.customer?.name}
                    </td>
                    <td className="px-3 py-3 font-mono tabular-nums whitespace-nowrap text-slate-700 dark:text-slate-300">
                      {c.customer?.phone || '—'}
                    </td>
                    <td className="px-3 py-3 max-w-[200px]">
                      <div className="font-semibold text-slate-900 dark:text-slate-100 truncate" title={c.issueSummary}>
                        {c.issueSummary}
                      </div>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap text-slate-800 dark:text-slate-200">
                      {c.assignedTechnicianName || '—'}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <WarrantyText status={c.warrantyStatus} />
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap text-slate-700 dark:text-slate-300">
                      <span className="font-mono text-slate-500">{c.device?.itemCode}</span>{' '}
                      {c.device?.productName}
                    </td>
                    <td className="px-3 py-3 font-mono tabular-nums whitespace-nowrap text-slate-700 dark:text-slate-300">
                      {c.device?.invoiceNo
                        ? `${c.device.invoiceNo} / ${c.device.invoiceDate}`
                        : c.warrantyStatus.toUpperCase()}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <StatusText status={c.status} />
                      <div className="text-[11px] text-slate-500">{c.resolutionUpdateLabel}</div>
                    </td>
                    <td className="px-3 py-3 max-w-[180px] text-slate-700 dark:text-slate-300">
                      {c.quotation?.serviceChargesNote ||
                        (c.quotation?.amount
                          ? `${formatIndianCurrency(c.quotation.amount)} (${c.quotation.customerApproval})`
                          : c.device?.warrantyNote || '—')}
                    </td>
                    <td className="px-3 py-3 max-w-[220px] text-slate-600 dark:text-slate-400">
                      <div className="line-clamp-2" title={c.resolution?.problemIdentified}>
                        {c.resolution?.problemIdentified || '—'}
                      </div>
                    </td>
                    <td className="px-3 py-3 max-w-[240px] text-slate-600 dark:text-slate-400">
                      <div className="line-clamp-2" title={c.resolution?.resolutionDone}>
                        {c.resolution?.resolutionDone || '—'}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap text-slate-800 dark:text-slate-200">
                      {c.serviceBookEntry?.sNo || '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((c) => {
            const mediaCount = c.attachments.filter(
              (a) => a.fileType === 'photo' || a.fileType === 'video'
            ).length;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => onOpenComplaint(c.id)}
                className="milk-card milk-card-interactive w-full rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-left"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono text-sm font-bold text-blue-700 dark:text-blue-400 tabular-nums">
                      {c.complaintNo}
                    </span>
                    <span className="text-slate-400">·</span>
                    <StatusText status={c.status} />
                    <span className="text-slate-400">·</span>
                    <WarrantyText status={c.warrantyStatus} />
                    <span className="text-slate-400">·</span>
                    <span className="font-mono tabular-nums text-slate-500">{formatShortDate(c.createdAt)}</span>
                    {mediaCount > 0 && (
                      <>
                        <span className="text-slate-400">·</span>
                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
                          <Camera className="h-3.5 w-3.5" />
                          {mediaCount} Media
                        </span>
                      </>
                    )}
                  </div>
                  <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                    {c.outlet?.name || c.customer?.name} — {c.issueSummary}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {c.device?.productName} ({c.device?.serialNo}) · Tech: {c.assignedTechnicianName || 'Unassigned'} · Mobile: {c.customer?.phone}
                  </p>
                </div>
                <span className="btn-3d-secondary rounded-xl px-3.5 py-2 text-xs font-semibold min-h-[40px] inline-flex items-center justify-center whitespace-nowrap shrink-0">
                  Open Details
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
          <span className="font-mono tabular-nums">
            Page {page} of {totalPages} ({total} total)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="btn-3d-secondary rounded-lg px-3 py-2 text-xs font-semibold min-h-[38px]"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="btn-3d-secondary rounded-lg px-3 py-2 text-xs font-semibold min-h-[38px]"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
