import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  Lock,
  Phone,
  Plus,
  RotateCcw,
  Upload,
  Wrench,
} from 'lucide-react';
import { apiRequest, apiUploadFiles, useRealtimeRefresh } from '../../lib/api';
import { exportServiceReportPdf } from '../../lib/exports';
import {
  ALLOWED_TRANSITIONS,
  WORKFLOW_STAGES,
  canAssignTechnician,
  evaluateClosureReadiness,
  formatIndianCurrency,
  formatShortDate,
  hasPermission,
} from '../../lib/workflow';
import type {
  AuditLog,
  AuthSessionUser,
  ComplaintStatus,
  EnrichedComplaint,
  ReasonPending,
  StaffUser,
} from '../../types/cms';
import { MediaGallery } from '../ui/MediaGallery';
import { StatusText, TableSkeleton, WarrantyText, useToast } from '../ui/ToastAndPrimitives';

function toTelHref(phone?: string): string {
  if (!phone) return '';
  const cleaned = phone.replace(/[^+\d]/g, '');
  return cleaned ? `tel:${cleaned}` : '';
}

interface ComplaintDetailPageProps {
  complaintId: string;
  user: AuthSessionUser;
  onBack: () => void;
}

export function ComplaintDetailPage({ complaintId, user, onBack }: ComplaintDetailPageProps) {
  const { pushToast } = useToast();
  const [complaint, setComplaint] = useState<EnrichedComplaint | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [technicians, setTechnicians] = useState<StaffUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Section B — Warranty & Quotation state
  const [qtWarranty, setQtWarranty] = useState<'In Warranty' | 'Out of Warranty'>('In Warranty');
  const [qtRequired, setQtRequired] = useState(false);
  const [qtSubmitted, setQtSubmitted] = useState(false);
  const [qtNo, setQtNo] = useState('');
  const [qtAmount, setQtAmount] = useState('');
  const [qtDate, setQtDate] = useState('');
  const [qtApproval, setQtApproval] = useState<'Pending' | 'Approved' | 'Rejected'>('Pending');
  const [qtNote, setQtNote] = useState('');

  // Section C — Add Visit state
  const [assignTechId, setAssignTechId] = useState('');
  const [visitDate, setVisitDate] = useState(new Date().toISOString().slice(0, 10));
  const [visitTechId, setVisitTechId] = useState('');
  const [visitCompleted, setVisitCompleted] = useState(false);
  const [visitResolved, setVisitResolved] = useState(false);
  const [visitNextDate, setVisitNextDate] = useState('');
  const [visitReasonPending, setVisitReasonPending] = useState<ReasonPending>('');
  const [visitNotes, setVisitNotes] = useState('');

  // Section D — Resolution Details state
  const [resProblem, setResProblem] = useState('');
  const [resDone, setResDone] = useState('');
  const [resParts, setResParts] = useState('');
  const [resVisitedBy, setResVisitedBy] = useState('');
  const [resDate, setResDate] = useState('');
  const [resCustomerConfirmed, setResCustomerConfirmed] = useState(false);
  const [resRemarks, setResRemarks] = useState('');

  // Section E — Service Book state
  const [sbSerialNo, setSbSerialNo] = useState('');
  const [sbBookNo, setSbBookNo] = useState('');
  const [sbSNo, setSbSNo] = useState('');
  const [sbEntryDate, setSbEntryDate] = useState(new Date().toISOString().slice(0, 10));

  // Reopen Modal state
  const [reopenOpen, setReopenOpen] = useState(false);
  const [reopenReason, setReopenReason] = useState('');

  const hydrateForms = (c: EnrichedComplaint) => {
    setQtWarranty(c.warrantyStatus);
    setQtRequired(c.quotation?.required ?? c.warrantyStatus === 'Out of Warranty');
    setQtSubmitted(c.quotation?.submitted ?? false);
    setQtNo(c.quotation?.quotationNo || '');
    setQtAmount(c.quotation?.amount ? String(c.quotation.amount) : '');
    setQtDate(c.quotation?.date || new Date().toISOString().slice(0, 10));
    setQtApproval(c.quotation?.customerApproval || 'Pending');
    setQtNote(c.quotation?.serviceChargesNote || '');

    setAssignTechId(c.assignedTechnicianId || '');
    setVisitTechId(c.assignedTechnicianId || '');

    setResProblem(c.resolution?.problemIdentified || '');
    setResDone(c.resolution?.resolutionDone || '');
    setResParts(c.resolution?.partsReplaced || '');
    setResVisitedBy(c.resolution?.visitedBy || c.assignedTechnicianName || '');
    setResDate(c.resolution?.dateResolved || new Date().toISOString().slice(0, 10));
    setResCustomerConfirmed(c.resolution?.customerConfirmation ?? false);
    setResRemarks(c.resolution?.remarks || '');

    setSbSerialNo(c.serviceBookEntry?.serialNo || c.device?.serialNo || '');
    setSbBookNo(c.serviceBookEntry?.bookNo || c.device?.serviceBookNo || '');
    setSbSNo(c.serviceBookEntry?.sNo || '');
    setSbEntryDate(c.serviceBookEntry?.entryDate || new Date().toISOString().slice(0, 10));
  };

  const loadDetail = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [detailRes, techRes] = await Promise.all([
        apiRequest<{ complaint: EnrichedComplaint; auditLogs: AuditLog[] }>(
          `/api/complaints/${complaintId}`
        ),
        apiRequest<{ technicians: StaffUser[] }>('/api/technicians'),
      ]);
      setComplaint(detailRes.complaint);
      setAuditLogs(detailRes.auditLogs);
      setTechnicians(techRes.technicians);
      if (!silent) {
        hydrateForms(detailRes.complaint);
      }
    } catch (err) {
      if (!silent) {
        pushToast(err instanceof Error ? err.message : 'Failed to load complaint details.', 'error');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [complaintId, pushToast]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  useRealtimeRefresh(() => {
    void loadDetail(true);
  });

  if (loading) return <TableSkeleton rows={8} cols={4} />;
  if (!complaint) return null;

  const isReadOnly = user.role === 'management';
  const canEditQuotation = hasPermission(user.role, 'manage_quotations');
  const canAssign = hasPermission(user.role, 'assign_technician');
  const canLogVisit = hasPermission(user.role, 'log_visit');
  const canEditRes = hasPermission(user.role, 'edit_resolution');
  const canEditSb = hasPermission(user.role, 'edit_service_book');

  const techGate = canAssignTechnician(complaint, complaint.quotation);
  const closureGate = evaluateClosureReadiness({
    resolution: complaint.resolution,
    serviceBookEntry: complaint.serviceBookEntry,
    device: complaint.device,
    hasSignedReportAttachment: complaint.attachments.some((a) => a.fileType === 'signed_report'),
  });
  const allowedNext = ALLOWED_TRANSITIONS[complaint.status] || [];

  const handleStatusChange = async (nextStatus: ComplaintStatus, reason?: string) => {
    if (nextStatus === 'Reopened' && !reason) {
      setReopenOpen(true);
      return;
    }
    setSaving(true);
    try {
      await apiRequest(`/api/complaints/${complaint.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus, reopenReason: reason }),
      });
      pushToast(`Status updated to ${nextStatus}.`, 'success');
      setReopenOpen(false);
      setReopenReason('');
      await loadDetail();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Status update blocked.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveQuotation = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiRequest(`/api/complaints/${complaint.id}/quotation`, {
        method: 'PUT',
        body: JSON.stringify({
          warrantyStatus: qtWarranty,
          required: qtRequired,
          submitted: qtSubmitted,
          quotationNo: qtNo,
          amount: Number(qtAmount) || 0,
          date: qtDate,
          customerApproval: qtApproval,
          serviceChargesNote: qtNote,
        }),
      });
      pushToast('Section B (Warranty & Quotation) saved.', 'success');
      await loadDetail();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to save quotation.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAssignTech = async () => {
    if (!assignTechId) {
      pushToast('Select a technician first.', 'error');
      return;
    }
    setSaving(true);
    try {
      await apiRequest(`/api/complaints/${complaint.id}/assign`, {
        method: 'POST',
        body: JSON.stringify({ technicianId: assignTechId }),
      });
      pushToast('Technician assigned and customer notified.', 'success');
      await loadDetail();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Technician assignment blocked.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAddVisit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiRequest(`/api/complaints/${complaint.id}/visits`, {
        method: 'POST',
        body: JSON.stringify({
          date: visitDate,
          technicianId: visitTechId || complaint.assignedTechnicianId,
          completed: visitCompleted,
          resolved: visitResolved,
          nextVisitDate: visitNextDate,
          reasonPending: visitReasonPending,
          notes: visitNotes,
        }),
      });
      setVisitNotes('');
      setVisitCompleted(false);
      setVisitResolved(false);
      setVisitReasonPending('');
      setVisitNextDate('');
      pushToast('Service visit logged permanently.', 'success');
      await loadDetail();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to log visit.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveResolution = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiRequest(`/api/complaints/${complaint.id}/resolution`, {
        method: 'PUT',
        body: JSON.stringify({
          problemIdentified: resProblem,
          resolutionDone: resDone,
          partsReplaced: resParts,
          visitedBy: resVisitedBy,
          dateResolved: resDate,
          customerConfirmation: resCustomerConfirmed,
          remarks: resRemarks,
        }),
      });
      pushToast('Section D (Resolution Details) saved.', 'success');
      await loadDetail();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to save resolution.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveServiceBook = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiRequest(`/api/complaints/${complaint.id}/service-book`, {
        method: 'PUT',
        body: JSON.stringify({
          serialNo: sbSerialNo,
          bookNo: sbBookNo,
          sNo: sbSNo,
          entryDate: sbEntryDate,
        }),
      });
      pushToast('Section E (Service Book) saved.', 'success');
      await loadDetail();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to save service book.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadReport = async (
    e: React.ChangeEvent<HTMLInputElement>,
    fileType: 'service_report' | 'signed_report' | 'media'
  ) => {
    const selected = Array.from(e.target.files || []);
    if (selected.length === 0) return;
    setSaving(true);
    try {
      await apiUploadFiles(
        `/api/complaints/${complaint.id}/attachments`,
        selected,
        fileType === 'media' ? undefined : { fileType }
      );
      pushToast(
        fileType === 'signed_report'
          ? 'Signed service report uploaded.'
          : fileType === 'media'
            ? 'Photos / videos uploaded.'
            : 'Service report uploaded.',
        'success'
      );
      await loadDetail();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Upload failed.', 'error');
    } finally {
      setSaving(false);
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Action Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Complaints List
          </button>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
              {complaint.complaintNo}
            </h1>
            <span className="text-slate-400">·</span>
            <StatusText status={complaint.status} />
            <span className="text-slate-400">·</span>
            <WarrantyText status={complaint.warrantyStatus} />
            {complaint.slaBreached && (
              <>
                <span className="text-slate-400">·</span>
                <span className="text-xs font-semibold text-red-600 dark:text-red-400">
                  SLA Breached ({complaint.ageDays} days)
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => exportServiceReportPdf(complaint)}
            className="btn-3d-secondary rounded-lg px-3.5 py-2 text-xs font-semibold min-h-[40px] flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            Service Report PDF
          </button>

          {!isReadOnly && allowedNext.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {allowedNext.map((nextSt) => (
                <button
                  key={nextSt}
                  type="button"
                  disabled={saving}
                  onClick={() => void handleStatusChange(nextSt)}
                  className={`rounded-lg px-3.5 py-2 text-xs font-semibold min-h-[40px] whitespace-nowrap ${
                    nextSt === 'Closed'
                      ? 'btn-3d-success'
                      : nextSt === 'Reopened' || nextSt === 'Cancelled' || nextSt === 'Rejected'
                        ? 'btn-3d-danger'
                        : 'btn-3d-primary'
                  }`}
                >
                  {nextSt === 'Reopened' && <RotateCcw className="inline h-3.5 w-3.5 mr-1" />}
                  Move to {nextSt}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Workflow Stage Progress Bar */}
      <div className="milk-card rounded-2xl p-5 overflow-x-auto">
        <ol className="flex items-center gap-2 min-w-[760px]">
          {WORKFLOW_STAGES.map((stage, idx) => {
            const cur = WORKFLOW_STAGES.indexOf(complaint.status);
            const done = cur >= idx;
            return (
              <li key={stage} className="flex-1 space-y-1.5">
                <div
                  className={`h-2 rounded-full ${
                    done ? 'bg-blue-600 dark:bg-blue-500' : 'bg-slate-200 dark:bg-slate-800'
                  }`}
                />
                <span
                  className={`block text-[11px] leading-tight ${
                    done
                      ? 'font-bold text-slate-900 dark:text-slate-100'
                      : 'text-slate-400 dark:text-slate-500'
                  }`}
                >
                  {stage}
                </span>
              </li>
            );
          })}
        </ol>
      </div>

      {/* Live Status Summary Strip — What's Happening Right Now */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        <div className="milk-card-blue rounded-2xl p-4 space-y-1">
          <div className="flex items-center justify-between text-xs font-semibold text-blue-800 dark:text-blue-300">
            <span>Current Stage</span>
            <Clock className="h-4 w-4 text-blue-600 dark:text-blue-400" />
          </div>
          <div className="text-base font-bold text-slate-900 dark:text-white pt-0.5">
            <StatusText status={complaint.status} />
          </div>
          <p className="text-[11px] text-slate-600 dark:text-slate-400 truncate">
            {complaint.resolutionUpdateLabel}
          </p>
        </div>

        <div className="milk-card-violet rounded-2xl p-4 space-y-1">
          <div className="flex items-center justify-between text-xs font-semibold text-violet-800 dark:text-violet-300">
            <span>Technician & Visits</span>
            <Wrench className="h-4 w-4 text-violet-600 dark:text-violet-400" />
          </div>
          <p className="text-base font-bold text-slate-900 dark:text-white truncate pt-0.5">
            {complaint.assignedTechnicianName || 'Unassigned'}
          </p>
          {complaint.assignedTechnicianPhone && toTelHref(complaint.assignedTechnicianPhone) && (
            <a
              href={toTelHref(complaint.assignedTechnicianPhone)}
              className="inline-flex items-center gap-1 text-xs font-mono font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
            >
              <Phone className="h-3 w-3 shrink-0" />
              {complaint.assignedTechnicianPhone}
            </a>
          )}
          <p className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
            {complaint.visits.length} Visit{complaint.visits.length === 1 ? '' : 's'}
            {complaint.visits[complaint.visits.length - 1]?.nextVisitDate
              ? ` · Next ${formatShortDate(complaint.visits[complaint.visits.length - 1].nextVisitDate)}`
              : ''}
          </p>
        </div>

        <div className="milk-card-amber rounded-2xl p-4 space-y-1">
          <div className="flex items-center justify-between text-xs font-semibold text-amber-800 dark:text-amber-300">
            <span>Quotation / Billing</span>
            <CreditCard className="h-4 w-4 text-amber-600 dark:text-amber-400" />
          </div>
          <p className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white pt-0.5">
            {complaint.quotation?.amount
              ? formatIndianCurrency(complaint.quotation.amount)
              : complaint.warrantyStatus}
          </p>
          <p className="text-[11px] text-slate-600 dark:text-slate-400 truncate">
            {complaint.quotation
              ? `${complaint.quotation.status} (${complaint.quotation.customerApproval})`
              : complaint.payments.length > 0
                ? `Payment ${complaint.payments[0].status}`
                : 'Covered under warranty'}
          </p>
        </div>

        <div
          className={`${
            complaint.slaBreached ? 'milk-card-rose' : 'milk-card-emerald'
          } rounded-2xl p-4 space-y-1`}
        >
          <div className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-300">
            <span>Ticket Age / SLA</span>
            <AlertTriangle
              className={`h-4 w-4 ${
                complaint.slaBreached
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            />
          </div>
          <p
            className={`text-base font-bold font-mono tabular-nums pt-0.5 ${
              complaint.slaBreached
                ? 'text-rose-700 dark:text-rose-300'
                : 'text-emerald-700 dark:text-emerald-300'
            }`}
          >
            {complaint.ageDays} day{complaint.ageDays === 1 ? '' : 's'}
          </p>
          <p className="text-[11px] text-slate-600 dark:text-slate-400">
            {complaint.slaBreached ? 'Exceeded SLA threshold' : `Priority: ${complaint.priority}`}
          </p>
        </div>
      </div>

      {/* Closure Gate Checklist (visible when Resolved and not yet Closed) */}
      {complaint.status === 'Resolved' && !closureGate.canClose && (
        <div className="milk-card-amber rounded-2xl p-4 text-sm space-y-1.5">
          <div className="flex items-center gap-2 font-bold text-amber-900 dark:text-amber-200">
            <Lock className="h-4 w-4 shrink-0" />
            Complete these items before closing:
          </div>
          <ul className="list-disc pl-6 text-xs text-amber-800 dark:text-amber-300 space-y-0.5">
            {closureGate.missing.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </div>
      )}

      {/* SECTION A — COMPLAINT INFO & ATTACHED PHOTOS / VIDEOS */}
      <section className="milk-card rounded-2xl p-6 space-y-5">
        <div className="border-b border-slate-200/80 dark:border-slate-800 pb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
            A. Original Complaint & Media
          </h2>
          <div className="flex items-center gap-2.5">
            <span className="text-xs font-mono tabular-nums text-slate-500">
              Priority: {complaint.priority} · Logged {formatShortDate(complaint.createdAt)}
            </span>
            {!isReadOnly && (
              <label className="btn-3d-secondary rounded-xl px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                <Upload className="h-3.5 w-3.5" />
                Add Photo / Video
                <input
                  type="file"
                  multiple
                  accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm"
                  onChange={(e) => void handleUploadReport(e, 'media')}
                  className="sr-only"
                />
              </label>
            )}
          </div>
        </div>

        <dl className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
          <div>
            <dt className="text-xs text-slate-500">Party / Customer</dt>
            <dd className="font-semibold text-slate-900 dark:text-white mt-0.5">{complaint.customer?.name}</dd>
            <dd className="text-xs text-slate-500">{complaint.customer?.contactPerson}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Mobile & Email</dt>
            <dd className="font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">{complaint.customer?.phone}</dd>
            <dd className="text-xs text-slate-500 truncate">{complaint.customer?.email}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Outlet & Address</dt>
            <dd className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">{complaint.outlet?.name}</dd>
            <dd className="text-xs text-slate-500">{complaint.outlet?.address}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Equipment / Serial / Invoice</dt>
            <dd className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
              {complaint.device?.productName} ({complaint.device?.model})
            </dd>
            <dd className="text-xs font-mono text-slate-500">
              S/N: {complaint.device?.serialNo} · Inv: {complaint.device?.invoiceNo || '—'} ({complaint.device?.invoiceDate || '—'})
            </dd>
          </div>
        </dl>

        {/* Highlighted Original Complaint Description */}
        <div className="milk-card-blue rounded-xl p-4 space-y-1.5">
          <div className="text-xs font-bold text-blue-800 dark:text-blue-300">
            Reported Problem · {complaint.type}
          </div>
          <p className="font-display text-base font-bold text-slate-900 dark:text-white">
            {complaint.issueSummary}
          </p>
          <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
            {complaint.description}
          </p>
          {complaint.reopenReason && (
            <p className="pt-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300">
              Reopen Reason: {complaint.reopenReason}
            </p>
          )}
        </div>

        {/* Inline Photos, Playable Videos & Voice Notes */}
        <div className="pt-1">
          <MediaGallery
            attachments={complaint.attachments.filter(
              (a) => a.fileType === 'photo' || a.fileType === 'video' || a.fileType === 'audio'
            )}
            title="Customer & Site Photos, Videos & Voice Notes"
            emptyText="No photos, videos, or voice notes attached to this complaint yet."
          />
        </div>
      </section>

      {/* SECTION B — WARRANTY & QUOTATION */}
      <section className="milk-card rounded-2xl p-6 space-y-4">
        <div className="border-b border-slate-200/80 dark:border-slate-800 pb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
            B. Warranty & Quotation
          </h2>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            Warranty Expiry: {formatShortDate(complaint.device?.warrantyEnd || '')}
          </span>
        </div>

        {!techGate.allowed && (
          <div className="rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 px-4 py-3 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2.5">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
            <span>{techGate.reason}</span>
          </div>
        )}

        <form onSubmit={handleSaveQuotation} className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label htmlFor="qt-warranty" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Warranty Status
            </label>
            <select
              id="qt-warranty"
              disabled={!canEditQuotation}
              value={qtWarranty}
              onChange={(e) => {
                const v = e.target.value as 'In Warranty' | 'Out of Warranty';
                setQtWarranty(v);
                if (v === 'Out of Warranty') setQtRequired(true);
              }}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]"
            >
              <option value="In Warranty">In Warranty</option>
              <option value="Out of Warranty">Out of Warranty</option>
            </select>
          </div>

          <div>
            <label htmlFor="qt-no" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Quotation No
            </label>
            <input
              id="qt-no"
              disabled={!canEditQuotation}
              placeholder="QT-2612-001"
              value={qtNo}
              onChange={(e) => setQtNo(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono min-h-[42px]"
            />
          </div>

          <div>
            <label htmlFor="qt-amount" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Quotation Amount (₹)
            </label>
            <input
              id="qt-amount"
              type="number"
              min="0"
              disabled={!canEditQuotation}
              value={qtAmount}
              onChange={(e) => setQtAmount(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums min-h-[42px]"
            />
          </div>

          <div>
            <label htmlFor="qt-date" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Quotation Date
            </label>
            <input
              id="qt-date"
              type="date"
              disabled={!canEditQuotation}
              value={qtDate}
              onChange={(e) => setQtDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]"
            />
          </div>

          <div>
            <label htmlFor="qt-approval" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Customer Approval
            </label>
            <select
              id="qt-approval"
              disabled={!canEditQuotation}
              value={qtApproval}
              onChange={(e) => setQtApproval(e.target.value as 'Pending' | 'Approved' | 'Rejected')}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]"
            >
              <option value="Pending">Pending</option>
              <option value="Approved">Approved</option>
              <option value="Rejected">Rejected</option>
            </select>
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="qt-note" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Service Charges Note (Excel Column)
            </label>
            <input
              id="qt-note"
              disabled={!canEditQuotation}
              placeholder="e.g. QUOTATION SUBMITTED / 2 YEAR WARRANTY"
              value={qtNote}
              onChange={(e) => setQtNote(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]"
            />
          </div>

          <div className="flex items-center gap-4 pt-4">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                disabled={!canEditQuotation}
                checked={qtRequired}
                onChange={(e) => setQtRequired(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300"
              />
              Required
            </label>
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                disabled={!canEditQuotation}
                checked={qtSubmitted}
                onChange={(e) => setQtSubmitted(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300"
              />
              Submitted
            </label>
          </div>

          {canEditQuotation && (
            <div className="sm:col-span-2 lg:col-span-4 flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="btn-3d-primary rounded-lg px-4 py-2 text-xs font-semibold min-h-[42px]"
              >
                Save Warranty & Quotation
              </button>
            </div>
          )}
        </form>
      </section>

      {/* SECTION C — SERVICE VISITS (MULTIPLE VISITS PERMANENTLY SAVED) */}
      <section className="milk-card rounded-2xl p-6 space-y-5">
        <div className="border-b border-slate-200/80 dark:border-slate-800 pb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
            C. Service Visits ({complaint.visits.length})
          </h2>

          {canAssign && (
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="assign-tech-sel" className="sr-only">Assign technician</label>
              <select
                id="assign-tech-sel"
                value={assignTechId}
                onChange={(e) => setAssignTechId(e.target.value)}
                disabled={!techGate.allowed}
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs min-h-[38px]"
              >
                <option value="">Select Technician...</option>
                {technicians.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
              <button
                type="button"
                disabled={!techGate.allowed || saving}
                onClick={() => void handleAssignTech()}
                className="btn-3d-primary rounded-xl px-3.5 py-2 text-xs font-semibold min-h-[38px] whitespace-nowrap"
              >
                Assign Technician
              </button>
            </div>
          )}
        </div>

        {/* Permanent Visit History Table */}
        {complaint.visits.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">
            No field visits logged yet. Assign a technician and record each visit permanently below.
          </p>
        ) : (
          <div className="overflow-x-auto px-0.5">
            <table className="table-3d w-full text-left text-xs">
              <thead className="font-semibold text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="px-3">Visit #</th>
                  <th className="px-3">Date</th>
                  <th className="px-3">Technician</th>
                  <th className="px-3">Completed</th>
                  <th className="px-3">Resolved</th>
                  <th className="px-3">Next Visit</th>
                  <th className="px-3">Reason Pending</th>
                  <th className="px-3">Visit Notes</th>
                </tr>
              </thead>
              <tbody>
                {complaint.visits.map((v) => {
                  const phone = v.technicianPhone || complaint.assignedTechnicianPhone || '';
                  const href = toTelHref(phone);
                  return (
                    <tr key={v.id} className="row-3d">
                      <td className="px-3 py-3 font-mono font-bold tabular-nums text-blue-700 dark:text-blue-400">#{v.visitNo}</td>
                      <td className="px-3 py-3 font-mono tabular-nums whitespace-nowrap">{formatShortDate(v.date)}</td>
                      <td className="px-3 py-3 font-semibold whitespace-nowrap">
                        <div>{v.technicianName}</div>
                        {href && (
                          <a
                            href={href}
                            className="inline-flex items-center gap-1 text-[11px] font-mono text-emerald-700 dark:text-emerald-400 hover:underline"
                          >
                            <Phone className="h-3 w-3" />
                            {phone}
                          </a>
                        )}
                      </td>
                      <td className="px-3 py-3">{v.completed ? 'Yes' : 'No'}</td>
                      <td className="px-3 py-3">{v.resolved ? 'Yes' : 'No'}</td>
                      <td className="px-3 py-3 font-mono tabular-nums whitespace-nowrap">
                        {v.nextVisitDate ? formatShortDate(v.nextVisitDate) : '—'}
                      </td>
                      <td className="px-3 py-3">{v.reasonPending || '—'}</td>
                      <td className="px-3 py-3 text-slate-600 dark:text-slate-300">{v.notes || '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Log New Service Visit Form */}
        {canLogVisit && techGate.allowed && (
          <form
            onSubmit={handleAddVisit}
            className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-3"
          >
            <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Log Service Visit #{complaint.visits.length + 1}
            </h3>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label htmlFor="v-date" className="block text-xs text-slate-500 mb-1">Visit Date *</label>
                <input id="v-date" type="date" required value={visitDate} onChange={(e) => setVisitDate(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[40px]" />
              </div>
              <div>
                <label htmlFor="v-tech" className="block text-xs text-slate-500 mb-1">Technician *</label>
                <select id="v-tech" value={visitTechId} onChange={(e) => setVisitTechId(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[40px]">
                  <option value="">Select Technician</option>
                  {technicians.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="v-next" className="block text-xs text-slate-500 mb-1">Next Visit Date</label>
                <input id="v-next" type="date" value={visitNextDate} onChange={(e) => setVisitNextDate(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[40px]" />
              </div>
              <div>
                <label htmlFor="v-reason" className="block text-xs text-slate-500 mb-1">Reason Pending</label>
                <select id="v-reason" value={visitReasonPending} onChange={(e) => setVisitReasonPending(e.target.value as ReasonPending)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[40px]">
                  <option value="">None</option>
                  <option value="Parts required">Parts required</option>
                  <option value="Customer unavailable">Customer unavailable</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <div className="sm:col-span-2 lg:col-span-3">
                <label htmlFor="v-notes" className="block text-xs text-slate-500 mb-1">Visit Notes</label>
                <input id="v-notes" placeholder="Parts inspected, site status, customer feedback..." value={visitNotes} onChange={(e) => setVisitNotes(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[40px]" />
              </div>
              <div className="flex items-center gap-4 pt-5">
                <label className="inline-flex items-center gap-1.5 text-xs">
                  <input type="checkbox" checked={visitCompleted} onChange={(e) => setVisitCompleted(e.target.checked)} className="h-4 w-4 rounded" />
                  Completed
                </label>
                <label className="inline-flex items-center gap-1.5 text-xs">
                  <input type="checkbox" checked={visitResolved} onChange={(e) => { setVisitResolved(e.target.checked); if (e.target.checked) setVisitCompleted(true); }} className="h-4 w-4 rounded" />
                  Resolved
                </label>
              </div>
            </div>
            <div className="flex justify-end">
              <button type="submit" disabled={saving} className="btn-3d-secondary rounded-lg px-4 py-2 text-xs font-semibold min-h-[40px] inline-flex items-center gap-1.5">
                <Plus className="h-3.5 w-3.5" />
                Save Visit Record
              </button>
            </div>
          </form>
        )}
      </section>

      {/* SECTION D — RESOLUTION DETAILS */}
      <section className="milk-card rounded-2xl p-6 space-y-4">
        <div className="border-b border-slate-200/80 dark:border-slate-800 pb-3">
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
            D. Resolution Details
          </h2>
        </div>

        <form onSubmit={handleSaveResolution} className="grid sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="res-prob" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Problem Identified *
            </label>
            <textarea
              id="res-prob"
              rows={2}
              disabled={!canEditRes}
              value={resProblem}
              onChange={(e) => setResProblem(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="res-done" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Resolution / Working Update *
            </label>
            <textarea
              id="res-done"
              rows={2}
              disabled={!canEditRes}
              value={resDone}
              onChange={(e) => setResDone(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="res-parts" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Parts Replaced
            </label>
            <input id="res-parts" disabled={!canEditRes} value={resParts} onChange={(e) => setResParts(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="res-by" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Person Who Visited
              </label>
              <input id="res-by" disabled={!canEditRes} value={resVisitedBy} onChange={(e) => setResVisitedBy(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]" />
            </div>
            <div>
              <label htmlFor="res-date" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Date Resolved
              </label>
              <input id="res-date" type="date" disabled={!canEditRes} value={resDate} onChange={(e) => setResDate(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]" />
            </div>
          </div>
          <div>
            <label htmlFor="res-remarks" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Remarks
            </label>
            <input id="res-remarks" disabled={!canEditRes} value={resRemarks} onChange={(e) => setResRemarks(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]" />
          </div>
          <div className="flex items-center justify-between pt-4">
            <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                disabled={!canEditRes}
                checked={resCustomerConfirmed}
                onChange={(e) => setResCustomerConfirmed(e.target.checked)}
                className="h-4 w-4 rounded"
              />
              Customer Confirmation Received
            </label>
            {canEditRes && (
              <button type="submit" disabled={saving} className="btn-3d-primary rounded-lg px-4 py-2 text-xs font-semibold min-h-[42px]">
                Save Resolution
              </button>
            )}
          </div>
        </form>
      </section>

      {/* SECTION E — SERVICE BOOK & SIGNED REPORTS */}
      <section className="milk-card rounded-2xl p-6 space-y-5">
        <div className="border-b border-slate-200/80 dark:border-slate-800 pb-3 flex items-center justify-between">
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
            E. Service Book & Signed Report
          </h2>
          {closureGate.canClose && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="h-4 w-4" />
              Ready to Close
            </span>
          )}
        </div>

        <form onSubmit={handleSaveServiceBook} className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label htmlFor="sb-serial" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Equipment Serial No *
            </label>
            <input id="sb-serial" disabled={!canEditSb} value={sbSerialNo} onChange={(e) => setSbSerialNo(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono min-h-[42px]" />
          </div>
          <div>
            <label htmlFor="sb-book" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Service Book No *
            </label>
            <input id="sb-book" disabled={!canEditSb} value={sbBookNo} onChange={(e) => setSbBookNo(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono min-h-[42px]" />
          </div>
          <div>
            <label htmlFor="sb-sno" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Report S.No (Excel Column)
            </label>
            <input id="sb-sno" disabled={!canEditSb} placeholder="e.g. 574" value={sbSNo} onChange={(e) => setSbSNo(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono min-h-[42px]" />
          </div>
          <div>
            <label htmlFor="sb-date" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Entry Date *
            </label>
            <input id="sb-date" type="date" disabled={!canEditSb} value={sbEntryDate} onChange={(e) => setSbEntryDate(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]" />
          </div>

          {canEditSb && (
            <div className="sm:col-span-2 lg:col-span-4 flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-3">
                <label className="btn-3d-secondary rounded-lg px-3.5 py-2 text-xs font-semibold min-h-[40px] inline-flex items-center gap-1.5 cursor-pointer">
                  <Upload className="h-3.5 w-3.5" />
                  Upload Service Report / Photos
                  <input
                    type="file"
                    multiple
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    onChange={(e) => void handleUploadReport(e, 'service_report')}
                    className="sr-only"
                  />
                </label>

                <label className="btn-3d-secondary rounded-lg px-3.5 py-2 text-xs font-semibold min-h-[40px] inline-flex items-center gap-1.5 cursor-pointer">
                  <Upload className="h-3.5 w-3.5" />
                  Upload Signed Service Report *
                  <input
                    type="file"
                    accept="image/jpeg,image/png,application/pdf"
                    onChange={(e) => void handleUploadReport(e, 'signed_report')}
                    className="sr-only"
                  />
                </label>
              </div>

              <button type="submit" disabled={saving} className="btn-3d-primary rounded-lg px-4 py-2 text-xs font-semibold min-h-[42px]">
                Save Service Book Entry
              </button>
            </div>
          )}
        </form>

        <div className="text-xs text-slate-600 dark:text-slate-400 flex flex-wrap gap-4 border-t border-slate-100 dark:border-slate-800 pt-3">
          <span>
            Signed Report:{' '}
            {complaint.serviceBookEntry?.signedReportUrl ? (
              <strong className="text-emerald-700 dark:text-emerald-400">Uploaded</strong>
            ) : (
              <strong className="text-amber-700 dark:text-amber-400">Pending Upload</strong>
            )}
          </span>
          {complaint.attachments
            .filter((a) => a.fileType === 'service_report' || a.fileType === 'signed_report')
            .map((a) => (
              <a
                key={a.id}
                href={a.fileUrl}
                target="_blank"
                rel="noreferrer"
                className="text-blue-700 dark:text-blue-400 underline"
              >
                {a.fileName} ({a.fileType === 'signed_report' ? 'Signed' : 'Report'})
              </a>
            ))}
        </div>
      </section>

      {/* Complaint Audit Trail */}
      <section className="milk-card rounded-2xl p-6 space-y-3">
        <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
          Activity Timeline ({auditLogs.length})
        </h2>
        {auditLogs.length === 0 ? (
          <p className="text-xs text-slate-500">No activity records yet for this complaint.</p>
        ) : (
          <ul className="space-y-2.5 text-xs">
            {auditLogs.map((log) => (
              <li
                key={log.id}
                className="milk-card rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1"
              >
                <div>
                  <span className="font-bold text-blue-700 dark:text-blue-400">{log.action}</span>
                  <span className="text-slate-400 mx-1.5">·</span>
                  <span className="text-slate-700 dark:text-slate-200">{log.details}</span>
                </div>
                <span className="font-mono tabular-nums text-slate-500 shrink-0">
                  {log.userName} ({log.userRole}) · {new Date(log.timestamp).toLocaleString('en-IN')}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Reopen Reason Modal */}
      {reopenOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4" role="dialog" aria-modal="true" aria-label="Reopen complaint">
          <div className="milk-card w-full max-w-md rounded-2xl p-6 space-y-4">
            <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Reopen Complaint {complaint.complaintNo}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              A documented reason is mandatory before reopening a resolved or closed complaint.
            </p>
            <div>
              <label htmlFor="reopen-reason-input" className="block text-xs font-medium mb-1">
                Reason for Reopening *
              </label>
              <textarea
                id="reopen-reason-input"
                rows={3}
                value={reopenReason}
                onChange={(e) => setReopenReason(e.target.value)}
                placeholder="Explain why the issue recurred or requires rework..."
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setReopenOpen(false)}
                className="btn-3d-secondary rounded-lg px-4 py-2 text-xs font-semibold min-h-[40px]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleStatusChange('Reopened', reopenReason)}
                className="btn-3d-danger rounded-lg px-4 py-2 text-xs font-semibold min-h-[40px]"
              >
                Confirm Reopen
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
