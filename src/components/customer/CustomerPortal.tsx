import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  ClipboardList,
  Download,
  LogOut,
  Menu,
  Moon,
  Package,
  Phone,
  Plus,
  ShieldCheck,
  Star,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import { apiRequest, apiUploadFiles, useRealtimeRefresh } from '../../lib/api';
import { exportServiceReportPdf } from '../../lib/exports';
import {
  COMPLAINT_TYPES,
  WORKFLOW_STAGES,
  formatIndianCurrency,
  formatShortDate,
} from '../../lib/workflow';
import type {
  AuthSessionUser,
  ComplaintType,
  Customer,
  Device,
  EnrichedComplaint,
  Outlet,
  SystemSettings,
  WarrantyStatus,
} from '../../types/cms';
import { MediaGallery } from '../ui/MediaGallery';
import { EmptyState, StatusText, TableSkeleton, WarrantyText, useToast } from '../ui/ToastAndPrimitives';
import { CameraCapturePanel } from './CameraCapturePanel';

function toTelHref(phone?: string): string {
  if (!phone) return '';
  const cleaned = phone.replace(/[^+\d]/g, '');
  return cleaned ? `tel:${cleaned}` : '';
}

function getComplaintTechPhone(c: EnrichedComplaint): string {
  if (c.assignedTechnicianPhone) return c.assignedTechnicianPhone;
  const latestWithPhone = [...c.visits].reverse().find((v) => v.technicianPhone);
  return latestWithPhone?.technicianPhone || '';
}

interface CustomerDevice extends Device {
  outlet?: Outlet;
  warrantyStatus: WarrantyStatus;
  complaintCount: number;
}

interface PortalPayload {
  customer: Customer;
  outlets: Outlet[];
  devices: CustomerDevice[];
  complaints: EnrichedComplaint[];
  company: SystemSettings;
}

interface CustomerPortalProps {
  user: AuthSessionUser;
  darkMode: boolean;
  onToggleDark: () => void;
  onSignOut: () => void;
}

export function CustomerPortal({
  user,
  darkMode,
  onToggleDark,
  onSignOut,
}: CustomerPortalProps) {
  const { pushToast } = useToast();
  const [data, setData] = useState<PortalPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [activeView, setActiveView] = useState<
    'devices' | 'device-detail' | 'raise-complaint' | 'complaints' | 'complaint-detail' | 'success'
  >('devices');

  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [selectedComplaintId, setSelectedComplaintId] = useState<string>('');
  const [createdComplaint, setCreatedComplaint] = useState<EnrichedComplaint | null>(null);

  // Raise complaint form state
  const [complaintType, setComplaintType] = useState<ComplaintType>('Cooling issue');
  const [description, setDescription] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);

  // Feedback form state
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');

  const loadPortal = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const payload = await apiRequest<PortalPayload>('/api/customer/portal');
      setData(payload);
    } catch (err) {
      if (!silent) {
        pushToast(err instanceof Error ? err.message : 'Failed to load portal data.', 'error');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadPortal();
  }, [loadPortal]);

  useRealtimeRefresh(() => {
    void loadPortal(true);
  });

  const selectedDevice = data?.devices.find((d) => d.id === selectedDeviceId) || null;
  const selectedComplaint = data?.complaints.find((c) => c.id === selectedComplaintId) || null;

  const openRaiseForDevice = (deviceId: string) => {
    setSelectedDeviceId(deviceId);
    setComplaintType('Cooling issue');
    setDescription('');
    setFiles([]);
    setActiveView('raise-complaint');
    setDrawerOpen(false);
  };

  const addValidatedFiles = (incoming: File[]) => {
    const next = [...files, ...incoming];
    const photos = next.filter((f) => f.type.startsWith('image/'));
    const videos = next.filter((f) => f.type.startsWith('video/'));
    const audios = next.filter((f) => f.type.startsWith('audio/'));

    if (photos.length > 5) {
      pushToast('Maximum 5 photos allowed per complaint.', 'error');
      return false;
    }
    if (videos.length > 2) {
      pushToast('Maximum 2 videos allowed per complaint.', 'error');
      return false;
    }
    if (audios.length > 3) {
      pushToast('Maximum 3 voice notes allowed per complaint.', 'error');
      return false;
    }
    const oversized = next.find((f) => f.size > 50 * 1024 * 1024);
    if (oversized) {
      pushToast(`File "${oversized.name}" exceeds the 50 MB limit.`, 'error');
      return false;
    }
    setFiles(next);
    return true;
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const incoming = Array.from(e.target.files || []);
    if (incoming.length > 0) {
      addValidatedFiles(incoming);
    }
    e.target.value = '';
  };

  const handleUploadDirectMedia = async (complaintId: string, file: File) => {
    setUploadingMedia(true);
    try {
      await apiUploadFiles<{ complaint: EnrichedComplaint }>(
        `/api/complaints/${complaintId}/attachments`,
        [file]
      );
      await loadPortal(true);
      pushToast('Media uploaded to your complaint.', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Upload failed.', 'error');
    } finally {
      setUploadingMedia(false);
    }
  };

  const handleSubmitComplaint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDevice || !description.trim()) {
      pushToast('Please enter an issue description.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiRequest<{ complaint: EnrichedComplaint }>('/api/complaints', {
        method: 'POST',
        body: JSON.stringify({
          deviceId: selectedDevice.id,
          outletId: selectedDevice.outletId,
          type: complaintType,
          issueSummary: `${selectedDevice.productName} — ${complaintType}`,
          description,
        }),
      });

      let finalComplaint = res.complaint;
      if (files.length > 0) {
        const up = await apiUploadFiles<{ complaint: EnrichedComplaint }>(
          `/api/complaints/${res.complaint.id}/attachments`,
          files
        );
        finalComplaint = up.complaint;
      }

      setCreatedComplaint(finalComplaint);
      await loadPortal();
      setActiveView('success');
      pushToast(`Complaint ${finalComplaint.complaintNo} registered.`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to submit complaint.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmResolution = async (complaintId: string) => {
    try {
      await apiRequest(`/api/complaints/${complaintId}/confirm`, { method: 'POST' });
      pushToast('Resolution confirmed.', 'success');
      await loadPortal();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not confirm resolution.', 'error');
    }
  };

  const handleSubmitFeedback = async (e: React.FormEvent, complaintId: string) => {
    e.preventDefault();
    try {
      await apiRequest(`/api/complaints/${complaintId}/feedback`, {
        method: 'POST',
        body: JSON.stringify({ rating, comment }),
      });
      pushToast('Feedback submitted.', 'success');
      setComment('');
      await loadPortal();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to submit feedback.', 'error');
    }
  };

  const navItems = [
    { id: 'devices' as const, label: 'My Devices', icon: Package },
    { id: 'complaints' as const, label: 'My Complaints', icon: ClipboardList },
  ];

  const inWarrantyCount = data?.devices.filter((d) => d.warrantyStatus === 'In Warranty').length || 0;
  const openComplaintsCount =
    data?.complaints.filter((c) => c.status !== 'Resolved' && c.status !== 'Closed').length || 0;

  return (
    <div className="min-h-screen bg-transparent flex flex-col">
      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 dark:border-slate-800 bg-white/90 dark:bg-slate-900/95 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-14 md:h-16 flex items-center justify-between gap-4 sm:gap-8">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open customer menu"
              className="md:hidden p-2 rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[40px] min-w-[40px] flex items-center justify-center"
            >
              <Menu className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => setActiveView('devices')}
              className="font-display text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
            >
              Prestair System LLP
            </button>
          </div>

          <nav aria-label="Customer navigation" className="hidden md:flex items-center gap-3 text-sm font-semibold">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active =
                activeView === item.id ||
                (item.id === 'devices' && (activeView === 'device-detail' || activeView === 'raise-complaint')) ||
                (item.id === 'complaints' && (activeView === 'complaint-detail' || activeView === 'success'));
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveView(item.id)}
                  className={`whitespace-nowrap shrink-0 rounded-xl px-4 py-2 text-xs font-semibold flex items-center gap-2 transition-all ${
                    active
                      ? 'btn-3d-primary'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-blue-50/70 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleDark}
              aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              className="btn-3d-secondary rounded-xl p-2 min-h-[38px] min-w-[38px] flex items-center justify-center"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={onSignOut}
              aria-label="Sign Out"
              className="btn-3d-secondary rounded-xl px-3 py-2 text-xs font-semibold min-h-[38px] flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true" aria-label="Customer menu">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-[2px]"
            onClick={() => setDrawerOpen(false)}
          />
          <div className="fixed inset-y-0 left-0 w-72 max-w-[85vw] bg-white/95 dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col p-5 shadow-2xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200 dark:border-slate-800">
              <span className="font-display font-bold text-slate-900 dark:text-white">
                Customer Portal
              </span>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close customer menu"
                className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[44px] min-w-[44px] flex items-center justify-center"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="py-4 border-b border-slate-200 dark:border-slate-800 text-xs">
              <p className="font-semibold text-slate-900 dark:text-white">{user.name}</p>
              <p className="text-slate-500 dark:text-slate-400 truncate">{user.email}</p>
            </div>
            <nav className="flex-1 py-4 space-y-1.5">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeView === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveView(item.id);
                      setDrawerOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 rounded-xl px-3.5 py-3 text-sm font-semibold min-h-[44px] ${
                      active
                        ? 'btn-3d-primary'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    {item.label}
                  </button>
                );
              })}
            </nav>
            <button
              type="button"
              onClick={onSignOut}
              className="btn-3d-secondary w-full rounded-xl px-4 py-3 text-sm font-semibold min-h-[44px] flex items-center justify-center gap-2"
            >
              <LogOut className="h-4 w-4" />
              Sign Out
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-8 pb-24 md:pb-8 space-y-6">
        {loading ? (
          <TableSkeleton rows={5} cols={4} />
        ) : !data ? (
          <EmptyState
            title="Unable to load customer portal"
            description="Please retry loading your equipment and service records."
            actionLabel="Retry"
            onAction={() => void loadPortal()}
          />
        ) : (
          <>
            {/* Customer Header + Quick KPI Strip */}
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                    {data.customer.name}
                  </h1>
                  <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                    {data.customer.contactPerson} · <span className="font-mono tabular-nums">{data.customer.phone}</span>
                  </p>
                </div>
                {data.devices.length > 0 && activeView !== 'raise-complaint' && (
                  <button
                    type="button"
                    onClick={() => openRaiseForDevice(data.devices[0].id)}
                    className="btn-3d-primary rounded-xl px-4 py-2.5 text-sm font-semibold min-h-[44px] flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
                  >
                    <Plus className="h-4 w-4" />
                    Raise Complaint
                  </button>
                )}
              </div>

              {(activeView === 'devices' || activeView === 'complaints') && (
                <div className="grid grid-cols-3 gap-3 sm:gap-4">
                  <button
                    type="button"
                    onClick={() => setActiveView('devices')}
                    className="milk-card-blue rounded-2xl p-3.5 sm:p-4 text-left"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] sm:text-xs font-semibold text-slate-600 dark:text-slate-300">
                        Devices
                      </span>
                      <Package className="h-4 w-4 text-blue-600 dark:text-blue-400 hidden sm:block" />
                    </div>
                    <p className="mt-1.5 font-mono text-xl sm:text-2xl font-bold tabular-nums text-blue-700 dark:text-blue-300">
                      {data.devices.length}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveView('devices')}
                    className="milk-card-emerald rounded-2xl p-3.5 sm:p-4 text-left"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] sm:text-xs font-semibold text-slate-600 dark:text-slate-300">
                        In Warranty
                      </span>
                      <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400 hidden sm:block" />
                    </div>
                    <p className="mt-1.5 font-mono text-xl sm:text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-300">
                      {inWarrantyCount}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveView('complaints')}
                    className="milk-card-amber rounded-2xl p-3.5 sm:p-4 text-left"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] sm:text-xs font-semibold text-slate-600 dark:text-slate-300">
                        Open Tickets
                      </span>
                      <ClipboardList className="h-4 w-4 text-amber-600 dark:text-amber-400 hidden sm:block" />
                    </div>
                    <p className="mt-1.5 font-mono text-xl sm:text-2xl font-bold tabular-nums text-amber-700 dark:text-amber-300">
                      {openComplaintsCount}
                    </p>
                  </button>
                </div>
              )}
            </div>

            {/* VIEW 1: MY DEVICES */}
            {activeView === 'devices' && (
              <section className="space-y-4">
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  Purchased Equipment
                </h2>
                {data.devices.length === 0 ? (
                  <EmptyState
                    title="No equipment registered yet"
                    description="Prestair staff will link your purchased commercial kitchen equipment to this account."
                  />
                ) : (
                  <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
                    {data.devices.map((device) => (
                      <article
                        key={device.id}
                        className="milk-card rounded-2xl p-5 flex flex-col justify-between gap-4"
                      >
                        <div className="space-y-3">
                          <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2">
                            <span className="truncate font-medium text-blue-700 dark:text-blue-400">
                              {device.outlet?.name || 'Primary Outlet'}
                            </span>
                            <WarrantyText status={device.warrantyStatus} />
                          </div>
                          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white leading-snug">
                            {device.productName}
                          </h3>
                          <dl className="grid grid-cols-2 gap-x-3 gap-y-2 pt-2.5 border-t border-slate-200/70 dark:border-slate-800 text-xs">
                            <div>
                              <dt className="text-slate-500 dark:text-slate-400">Model</dt>
                              <dd className="font-semibold text-slate-900 dark:text-slate-100 truncate">{device.model}</dd>
                            </div>
                            <div>
                              <dt className="text-slate-500 dark:text-slate-400">Serial No</dt>
                              <dd className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">{device.serialNo}</dd>
                            </div>
                            <div>
                              <dt className="text-slate-500 dark:text-slate-400">Purchase Date</dt>
                              <dd className="font-mono tabular-nums text-slate-800 dark:text-slate-200">{formatShortDate(device.purchaseDate)}</dd>
                            </div>
                            <div>
                              <dt className="text-slate-500 dark:text-slate-400">Warranty Expiry</dt>
                              <dd className="font-mono tabular-nums text-slate-800 dark:text-slate-200">{formatShortDate(device.warrantyEnd)}</dd>
                            </div>
                            <div className="col-span-2">
                              <dt className="text-slate-500 dark:text-slate-400">Service Book / Invoice</dt>
                              <dd className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                                {device.serviceBookNo} · #{device.invoiceNo || '—'}
                              </dd>
                            </div>
                          </dl>
                        </div>

                        <div className="flex items-center gap-2.5 pt-1">
                          <button
                            type="button"
                            onClick={() => openRaiseForDevice(device.id)}
                            className="btn-3d-primary flex-1 rounded-xl px-3.5 py-2.5 text-xs font-semibold min-h-[44px] whitespace-nowrap"
                          >
                            Raise Complaint
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedDeviceId(device.id);
                              setActiveView('device-detail');
                            }}
                            className="btn-3d-secondary rounded-xl px-3.5 py-2.5 text-xs font-semibold min-h-[44px] whitespace-nowrap"
                          >
                            Details
                          </button>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* VIEW 2: DEVICE DETAIL */}
            {activeView === 'device-detail' && selectedDevice && (
              <section className="space-y-5">
                <button
                  type="button"
                  onClick={() => setActiveView('devices')}
                  className="btn-3d-secondary rounded-xl px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <ArrowLeft className="h-4 w-4" />
                  My Devices
                </button>

                <div className="milk-card rounded-2xl p-6 space-y-6">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-slate-200/80 dark:border-slate-800 pb-5">
                    <div>
                      <p className="text-xs font-medium text-blue-700 dark:text-blue-400">
                        {selectedDevice.outlet?.name} · {selectedDevice.outlet?.address}
                      </p>
                      <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white mt-1">
                        {selectedDevice.productName}
                      </h2>
                      <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                        {selectedDevice.specs || 'Commercial kitchen equipment supplied by Prestair System LLP.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => openRaiseForDevice(selectedDevice.id)}
                      className="btn-3d-primary rounded-xl px-4 py-2.5 text-sm font-semibold min-h-[44px] whitespace-nowrap shrink-0"
                    >
                      Raise Complaint
                    </button>
                  </div>

                  <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm">
                    <div className="milk-card-blue rounded-xl p-3.5">
                      <dt className="text-xs text-slate-500 dark:text-slate-400">Model / Code</dt>
                      <dd className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                        {selectedDevice.model} · {selectedDevice.itemCode}
                      </dd>
                    </div>
                    <div className="milk-card-violet rounded-xl p-3.5">
                      <dt className="text-xs text-slate-500 dark:text-slate-400">Serial Number</dt>
                      <dd className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                        {selectedDevice.serialNo}
                      </dd>
                    </div>
                    <div
                      className={`${
                        selectedDevice.warrantyStatus === 'In Warranty'
                          ? 'milk-card-emerald'
                          : 'milk-card-amber'
                      } rounded-xl p-3.5`}
                    >
                      <dt className="text-xs text-slate-500 dark:text-slate-400">Warranty</dt>
                      <dd className="mt-0.5">
                        <WarrantyText status={selectedDevice.warrantyStatus} />
                        <span className="text-xs text-slate-500 dark:text-slate-400 block font-mono tabular-nums">
                          {formatShortDate(selectedDevice.warrantyStart)} – {formatShortDate(selectedDevice.warrantyEnd)}
                        </span>
                      </dd>
                    </div>
                    <div className="milk-card-blue rounded-xl p-3.5">
                      <dt className="text-xs text-slate-500 dark:text-slate-400">Service Book</dt>
                      <dd className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                        {selectedDevice.serviceBookNo} / #{selectedDevice.invoiceNo || '—'}
                      </dd>
                    </div>
                  </dl>

                  <div className="border-t border-slate-200/80 dark:border-slate-800 pt-5 space-y-3">
                    <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                      Service History
                    </h3>
                    {data.complaints.filter((c) => c.deviceId === selectedDevice.id).length === 0 ? (
                      <p className="text-sm text-slate-500 dark:text-slate-400">
                        No complaints logged for this unit yet.
                      </p>
                    ) : (
                      <div className="space-y-3">
                        {data.complaints
                          .filter((c) => c.deviceId === selectedDevice.id)
                          .map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => {
                                setSelectedComplaintId(c.id);
                                setActiveView('complaint-detail');
                              }}
                              className="milk-card milk-card-interactive w-full rounded-2xl p-4 text-left flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                            >
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2 text-sm">
                                  <span className="font-mono font-bold text-blue-700 dark:text-blue-400">
                                    {c.complaintNo}
                                  </span>
                                  <span className="text-slate-400">·</span>
                                  <StatusText status={c.status} />
                                  <span className="text-slate-400">·</span>
                                  <span className="text-xs font-mono tabular-nums text-slate-500">
                                    {formatShortDate(c.createdAt)}
                                  </span>
                                  {c.attachments.length > 0 && (
                                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                                      <Camera className="h-3 w-3" />
                                      {c.attachments.length}
                                    </span>
                                  )}
                                </div>
                                <p className="text-sm text-slate-700 dark:text-slate-300 mt-1 line-clamp-2">
                                  {c.description}
                                </p>
                              </div>
                              <span className="btn-3d-secondary rounded-xl px-3.5 py-2 text-xs font-semibold min-h-[38px] inline-flex items-center justify-center whitespace-nowrap shrink-0">
                                View Details
                              </span>
                            </button>
                          ))}
                      </div>
                    )}
                  </div>
                </div>
              </section>
            )}

            {/* VIEW 3: RAISE COMPLAINT FORM */}
            {activeView === 'raise-complaint' && selectedDevice && (
              <section className="max-w-2xl mx-auto space-y-5">
                <button
                  type="button"
                  onClick={() => setActiveView('devices')}
                  className="btn-3d-secondary rounded-xl px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <ArrowLeft className="h-4 w-4" />
                  My Devices
                </button>

                <div className="milk-card rounded-2xl p-6 space-y-5">
                  <div className="border-b border-slate-200/80 dark:border-slate-800 pb-4">
                    <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                      Raise Service Complaint
                    </h2>
                  </div>

                  {/* Auto-selected device & warranty banner */}
                  <div
                    className={`${
                      selectedDevice.warrantyStatus === 'In Warranty'
                        ? 'milk-card-emerald'
                        : 'milk-card-amber'
                    } rounded-xl p-4 space-y-1.5 text-sm`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900 dark:text-white">
                        {selectedDevice.productName} ({selectedDevice.model})
                      </span>
                      <WarrantyText status={selectedDevice.warrantyStatus} />
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                      SN: {selectedDevice.serialNo} · {selectedDevice.outlet?.name} · Exp: {formatShortDate(selectedDevice.warrantyEnd)}
                    </p>
                    {selectedDevice.warrantyStatus === 'Out of Warranty' && (
                      <p className="text-xs font-medium text-amber-800 dark:text-amber-300 pt-1">
                        Out of Warranty — quotation approval required before technician dispatch.
                      </p>
                    )}
                  </div>

                  <form onSubmit={handleSubmitComplaint} className="space-y-4">
                    <div>
                      <label htmlFor="cmp-device-select" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                        Equipment
                      </label>
                      <select
                        id="cmp-device-select"
                        value={selectedDeviceId}
                        onChange={(e) => setSelectedDeviceId(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm min-h-[44px]"
                      >
                        {data.devices.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.productName} — {d.serialNo} ({d.warrantyStatus})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label htmlFor="cmp-type" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                        Complaint Type *
                      </label>
                      <select
                        id="cmp-type"
                        value={complaintType}
                        onChange={(e) => setComplaintType(e.target.value as ComplaintType)}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm min-h-[44px]"
                      >
                        {COMPLAINT_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label htmlFor="cmp-desc" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                        Problem Description *
                      </label>
                      <textarea
                        id="cmp-desc"
                        required
                        rows={4}
                        placeholder="Describe symptoms, error codes, or damaged parts..."
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm"
                      />
                    </div>

                    <div className="space-y-3">
                      <label htmlFor="cmp-files" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Capture or Upload Photos, Videos & Voice Notes (max 5 photos + 2 videos + 3 voice notes)
                      </label>

                      <CameraCapturePanel
                        uploadButtonLabel="Attach"
                        onUploadFile={(file) => {
                          if (addValidatedFiles([file])) {
                            pushToast(`Attached ${file.name} to complaint.`, 'success');
                          }
                        }}
                      />

                      <label
                        htmlFor="cmp-files"
                        className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-blue-300/80 dark:border-slate-700 bg-blue-50/40 dark:bg-slate-950 px-4 py-5 cursor-pointer hover:border-blue-500 transition-colors"
                      >
                        <Upload className="h-5 w-5 text-blue-600 dark:text-blue-400 mb-1.5" />
                        <span className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                          Or Pick From Device Gallery
                        </span>
                        <span className="text-xs text-slate-500 mt-0.5">
                          JPG, PNG, WEBP, MP4, MOV, WEBM, MP3, WAV, M4A
                        </span>
                        <input
                          id="cmp-files"
                          type="file"
                          multiple
                          accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm,audio/*"
                          onChange={handleFileChange}
                          className="sr-only"
                        />
                      </label>
                      {files.length > 0 && (
                        <ul className="mt-2.5 space-y-1.5">
                          {files.map((f, idx) => (
                            <li
                              key={`${f.name}-${idx}`}
                              className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900 px-3 py-2 text-xs"
                            >
                              <span className="truncate pr-3 font-medium">
                                {f.name} ({(f.size / (1024 * 1024)).toFixed(2)} MB)
                              </span>
                              <button
                                type="button"
                                onClick={() => setFiles((prev) => prev.filter((_, i) => i !== idx))}
                                className="text-rose-600 font-semibold hover:underline shrink-0"
                              >
                                Remove
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <div className="flex items-center justify-end gap-3 pt-2">
                      <button
                        type="button"
                        onClick={() => setActiveView('devices')}
                        className="btn-3d-secondary rounded-xl px-4 py-2.5 text-sm font-semibold min-h-[44px]"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={submitting}
                        className="btn-3d-primary rounded-xl px-5 py-2.5 text-sm font-semibold min-h-[44px]"
                      >
                        {submitting ? 'Submitting...' : 'Submit Complaint'}
                      </button>
                    </div>
                  </form>
                </div>
              </section>
            )}

            {/* VIEW 4: SUCCESS SCREEN */}
            {activeView === 'success' && createdComplaint && (
              <section className="max-w-xl mx-auto milk-card rounded-2xl p-8 text-center space-y-5">
                <CheckCircle2 className="h-12 w-12 text-emerald-600 dark:text-emerald-400 mx-auto" />
                <div className="space-y-1">
                  <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                    Complaint Registered
                  </h2>
                  <p className="text-sm text-slate-600 dark:text-slate-400">
                    Your ticket is live with Prestair service desk.
                  </p>
                </div>
                <div className="milk-card-blue rounded-xl p-4 space-y-1">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Complaint Number</p>
                  <p className="font-mono text-2xl font-bold text-blue-700 dark:text-blue-300 tabular-nums">
                    {createdComplaint.complaintNo}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    {createdComplaint.device?.productName} · {createdComplaint.warrantyStatus}
                  </p>
                </div>
                <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedComplaintId(createdComplaint.id);
                      setActiveView('complaint-detail');
                    }}
                    className="btn-3d-primary w-full sm:w-auto rounded-xl px-5 py-2.5 text-sm font-semibold min-h-[44px]"
                  >
                    Track Status
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveView('devices')}
                    className="btn-3d-secondary w-full sm:w-auto rounded-xl px-5 py-2.5 text-sm font-semibold min-h-[44px]"
                  >
                    My Devices
                  </button>
                </div>
              </section>
            )}

            {/* VIEW 5: MY COMPLAINTS LIST */}
            {activeView === 'complaints' && (
              <section className="space-y-4">
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  My Complaints
                </h2>
                {data.complaints.length === 0 ? (
                  <EmptyState
                    title="No complaints raised yet"
                    description="Choose any device to log a service request."
                    actionLabel="View My Devices"
                    onAction={() => setActiveView('devices')}
                  />
                ) : (
                  <div className="milk-card rounded-2xl p-2 sm:p-3 overflow-x-auto">
                    <table className="table-3d w-full text-left text-sm">
                      <thead className="text-xs font-bold text-slate-600 dark:text-slate-300">
                        <tr>
                          <th className="px-4 py-2.5 whitespace-nowrap">Complaint No</th>
                          <th className="px-4 py-2.5 whitespace-nowrap">Equipment</th>
                          <th className="px-4 py-2.5 whitespace-nowrap">Issue</th>
                          <th className="px-4 py-2.5 whitespace-nowrap">Warranty</th>
                          <th className="px-4 py-2.5 whitespace-nowrap">Technician</th>
                          <th className="px-4 py-2.5 whitespace-nowrap">Status</th>
                          <th className="px-4 py-2.5 whitespace-nowrap text-right">Details</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.complaints.map((c) => (
                          <tr
                            key={c.id}
                            onClick={() => {
                              setSelectedComplaintId(c.id);
                              setActiveView('complaint-detail');
                            }}
                            className="row-3d row-3d-clickable"
                          >
                            <td className="px-4 py-3 font-mono font-bold text-blue-700 dark:text-blue-400 whitespace-nowrap tabular-nums">
                              <div className="flex items-center gap-1.5">
                                <span>{c.complaintNo}</span>
                                {c.attachments.length > 0 && (
                                  <span
                                    title={`${c.attachments.length} attached media`}
                                    className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-blue-600 dark:text-blue-300"
                                  >
                                    <Camera className="h-3 w-3" />
                                    {c.attachments.length}
                                  </span>
                                )}
                              </div>
                              <div className="text-xs font-normal text-slate-500">
                                {formatShortDate(c.createdAt)}
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              <div className="font-semibold text-slate-900 dark:text-slate-100">
                                {c.device?.productName}
                              </div>
                              <div className="text-xs text-slate-500 font-mono">{c.device?.serialNo}</div>
                            </td>
                            <td className="px-4 py-3 max-w-xs">
                              <div className="font-semibold text-slate-800 dark:text-slate-200">{c.type}</div>
                              <div className="text-xs text-slate-500 truncate">{c.description}</div>
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap">
                              <WarrantyText status={c.warrantyStatus} />
                            </td>
                            <td
                              className="px-4 py-3 text-slate-700 dark:text-slate-300 whitespace-nowrap"
                              onClick={(e) => {
                                if ((e.target as HTMLElement).closest('a')) e.stopPropagation();
                              }}
                            >
                              <div className="font-semibold text-slate-900 dark:text-slate-100">
                                {c.assignedTechnicianName || 'Pending'}
                              </div>
                              {(() => {
                                const phone = getComplaintTechPhone(c);
                                const href = toTelHref(phone);
                                return phone && href ? (
                                  <a
                                    href={href}
                                    onClick={(e) => e.stopPropagation()}
                                    className="btn-3d-success mt-1 inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-mono font-semibold"
                                  >
                                    <Phone className="h-3 w-3 shrink-0" />
                                    {phone}
                                  </a>
                                ) : null;
                              })()}
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap">
                              <StatusText status={c.status} />
                            </td>
                            <td
                              className="px-4 py-3 text-right whitespace-nowrap"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedComplaintId(c.id);
                                  setActiveView('complaint-detail');
                                }}
                                className="btn-3d-secondary rounded-xl px-3 py-1.5 text-xs font-semibold min-h-[36px]"
                              >
                                Open
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}

            {/* VIEW 6: COMPLAINT REAL-TIME DETAIL & FEEDBACK */}
            {activeView === 'complaint-detail' && selectedComplaint && (
              <section className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setActiveView('complaints')}
                    className="btn-3d-secondary rounded-xl px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <ArrowLeft className="h-4 w-4" />
                    My Complaints
                  </button>
                  <button
                    type="button"
                    onClick={() => exportServiceReportPdf(selectedComplaint, data.company.companyName)}
                    className="btn-3d-primary rounded-xl px-3.5 py-2 text-xs font-semibold min-h-[40px] flex items-center gap-2"
                  >
                    <Download className="h-4 w-4" />
                    Service Report PDF
                  </button>
                </div>

                {/* Live Stage Tracker */}
                <div className="milk-card rounded-2xl p-6 space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200/80 dark:border-slate-800 pb-4">
                    <div>
                      <div className="flex items-center gap-2.5">
                        <h2 className="font-mono text-xl font-bold text-slate-900 dark:text-white tabular-nums">
                          {selectedComplaint.complaintNo}
                        </h2>
                        <span className="text-slate-400">·</span>
                        <StatusText status={selectedComplaint.status} />
                      </div>
                      <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                        {selectedComplaint.device?.productName} ({selectedComplaint.device?.serialNo}) · {selectedComplaint.outlet?.name}
                      </p>
                    </div>
                    <div className="text-left sm:text-right text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      <div>Logged: {formatShortDate(selectedComplaint.createdAt)}</div>
                      <div>Technician: {selectedComplaint.assignedTechnicianName || 'Pending'}</div>
                    </div>
                  </div>

                  {/* Live Status Summary Cards */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="milk-card-blue rounded-xl p-3.5 space-y-0.5">
                      <p className="text-[11px] font-semibold text-blue-800 dark:text-blue-300">Current Progress</p>
                      <div className="text-sm font-bold">
                        <StatusText status={selectedComplaint.status} />
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400">
                        {selectedComplaint.type}
                      </p>
                    </div>
                    <div className="milk-card-violet rounded-xl p-3.5 space-y-1">
                      <p className="text-[11px] font-semibold text-violet-800 dark:text-violet-300">Technician & Visits</p>
                      <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                        {selectedComplaint.assignedTechnicianName || 'Assigning soon'}
                      </p>
                      <p className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {selectedComplaint.visits.length} visit{selectedComplaint.visits.length === 1 ? '' : 's'} logged
                      </p>
                    </div>
                    <div
                      className={`${
                        selectedComplaint.warrantyStatus === 'In Warranty'
                          ? 'milk-card-emerald'
                          : 'milk-card-amber'
                      } rounded-xl p-3.5 space-y-0.5`}
                    >
                      <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">Warranty / Estimate</p>
                      <div className="text-sm font-bold">
                        <WarrantyText status={selectedComplaint.warrantyStatus} />
                      </div>
                      <p className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {selectedComplaint.quotation
                          ? `${selectedComplaint.quotation.quotationNo} · ${selectedComplaint.quotation.customerApproval}`
                          : 'Covered under warranty'}
                      </p>
                    </div>
                  </div>

                  {/* Scheduled Technician Direct Contact Card */}
                  {selectedComplaint.assignedTechnicianName && (() => {
                    const techPhone = getComplaintTechPhone(selectedComplaint);
                    const telHref = toTelHref(techPhone);
                    const latestVisit = selectedComplaint.visits[selectedComplaint.visits.length - 1];
                    return (
                      <div className="milk-card-emerald rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-0.5">
                          <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-800 dark:text-emerald-300">
                            Assigned Technician Contact
                          </p>
                          <p className="text-base font-bold text-slate-900 dark:text-white">
                            {selectedComplaint.assignedTechnicianName}
                            {techPhone ? (
                              <span className="ml-2 font-mono text-sm font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums">
                                {techPhone}
                              </span>
                            ) : null}
                          </p>
                          {latestVisit && (
                            <p className="text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                              Latest Visit: {formatShortDate(latestVisit.date)}
                              {latestVisit.nextVisitDate ? ` · Next Visit: ${formatShortDate(latestVisit.nextVisitDate)}` : ''}
                            </p>
                          )}
                        </div>
                        {telHref ? (
                          <a
                            href={telHref}
                            className="btn-3d-success rounded-xl px-4 py-2.5 text-sm font-semibold min-h-[44px] inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
                          >
                            <Phone className="h-4 w-4 shrink-0" />
                            Call Technician
                          </a>
                        ) : (
                          <span className="text-xs text-slate-500 dark:text-slate-400">
                            Phone number not set yet
                          </span>
                        )}
                      </div>
                    );
                  })()}

                  {/* Stepper */}
                  <div className="overflow-x-auto pb-2">
                    <ol className="flex items-center gap-2 min-w-[680px]">
                      {WORKFLOW_STAGES.map((stage, idx) => {
                        const currentIdx = WORKFLOW_STAGES.indexOf(selectedComplaint.status);
                        const reached = currentIdx >= idx;
                        return (
                          <li key={stage} className="flex-1 flex flex-col gap-1.5">
                            <div
                              className={`h-2 rounded-full ${
                                reached ? 'bg-blue-600 dark:bg-blue-500' : 'bg-slate-200 dark:bg-slate-800'
                              }`}
                            />
                            <span
                              className={`text-[11px] leading-tight ${
                                reached
                                  ? 'font-semibold text-slate-900 dark:text-slate-100'
                                  : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {stage}
                            </span>
                          </li>
                        );
                      })}
                    </ol>
                  </div>

                  <div className="grid md:grid-cols-2 gap-6 pt-2">
                    <div className="space-y-3">
                      <div className="milk-card-blue rounded-xl p-4 space-y-1.5">
                        <h3 className="text-xs font-bold uppercase tracking-wide text-blue-800 dark:text-blue-300">
                          Reported Issue · {selectedComplaint.type}
                        </h3>
                        <p className="text-sm font-semibold text-slate-900 dark:text-white">
                          {selectedComplaint.issueSummary}
                        </p>
                        <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                          {selectedComplaint.description}
                        </p>
                      </div>
                      {selectedComplaint.quotation && (
                        <div className="milk-card-amber rounded-xl p-4 text-xs space-y-1">
                          <div className="font-bold text-slate-900 dark:text-white">
                            Quotation {selectedComplaint.quotation.quotationNo}
                          </div>
                          <div className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            Amount:{' '}
                            {!selectedComplaint.quotation.submitted && selectedComplaint.quotation.amount === 0
                              ? 'Pending Estimate'
                              : formatIndianCurrency(selectedComplaint.quotation.amount)}{' '}
                            · {selectedComplaint.quotation.customerApproval}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Technician Visit History */}
                    <div className="space-y-3">
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                        Technician Visits ({selectedComplaint.visits.length})
                      </h3>
                      {selectedComplaint.visits.length === 0 ? (
                        <div className="milk-card rounded-xl p-4 text-sm text-slate-500 dark:text-slate-400">
                          No visits recorded yet.
                        </div>
                      ) : (
                        <ul className="space-y-2.5">
                          {selectedComplaint.visits.map((v) => {
                            const visitPhone = v.technicianPhone || selectedComplaint.assignedTechnicianPhone || '';
                            const visitTel = toTelHref(visitPhone);
                            return (
                              <li
                                key={v.id}
                                className="milk-card-blue rounded-xl p-3.5 text-xs space-y-1.5"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-slate-900 dark:text-slate-100">
                                  <span>
                                    Visit #{v.visitNo} · {v.technicianName}
                                  </span>
                                  <span className="font-mono tabular-nums text-slate-500">
                                    {formatShortDate(v.date)}
                                  </span>
                                </div>
                                <p className="text-slate-600 dark:text-slate-300">{v.notes || 'Inspection visit'}</p>
                                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                                  <div className="text-slate-500">
                                    {v.resolved ? 'Resolved' : v.completed ? 'Completed' : 'Scheduled'}
                                    {v.reasonPending ? ` · Pending: ${v.reasonPending}` : ''}
                                    {v.nextVisitDate ? ` · Next: ${formatShortDate(v.nextVisitDate)}` : ''}
                                  </div>
                                  {visitTel && (
                                    <a
                                      href={visitTel}
                                      className="btn-3d-success rounded-lg px-2.5 py-1 text-[11px] font-mono font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                                    >
                                      <Phone className="h-3 w-3 shrink-0" />
                                      Call {visitPhone}
                                    </a>
                                  )}
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  </div>

                  {/* Inline Photos, Playable Videos & Voice Notes + Direct Camera Upload */}
                  <div className="border-t border-slate-200/80 dark:border-slate-800 pt-5 space-y-4">
                    <MediaGallery
                      attachments={selectedComplaint.attachments}
                      title="Attached Photos, Videos & Voice Notes"
                      emptyText="No photos, videos, or voice notes attached to this complaint yet."
                    />
                    {selectedComplaint.status !== 'Closed' && (
                      <div className="space-y-2">
                        <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                          Need to add another photo, video, or voice note? Capture and upload live:
                        </p>
                        <CameraCapturePanel
                          uploading={uploadingMedia}
                          uploadButtonLabel="Upload"
                          onUploadFile={(file) => handleUploadDirectMedia(selectedComplaint.id, file)}
                        />
                      </div>
                    )}
                  </div>

                  {/* Resolution Confirmation & Feedback */}
                  {(selectedComplaint.status === 'Resolved' || selectedComplaint.status === 'Closed') && (
                    <div className="border-t border-slate-200/80 dark:border-slate-800 pt-5 grid md:grid-cols-2 gap-6">
                      <div className="space-y-2.5">
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                          Resolution Summary
                        </h3>
                        <p className="text-xs text-slate-600 dark:text-slate-400">
                          <span className="font-semibold text-slate-800 dark:text-slate-200">Problem:</span>{' '}
                          {selectedComplaint.resolution?.problemIdentified || '—'}
                        </p>
                        <p className="text-xs text-slate-600 dark:text-slate-400">
                          <span className="font-semibold text-slate-800 dark:text-slate-200">Work Done:</span>{' '}
                          {selectedComplaint.resolution?.resolutionDone || '—'}
                        </p>
                        <p className="text-xs text-slate-600 dark:text-slate-400">
                          <span className="font-semibold text-slate-800 dark:text-slate-200">Parts:</span>{' '}
                          {selectedComplaint.resolution?.partsReplaced || 'None'}
                        </p>
                        {!selectedComplaint.resolution?.customerConfirmation ? (
                          <button
                            type="button"
                            onClick={() => void handleConfirmResolution(selectedComplaint.id)}
                            className="btn-3d-success mt-2 rounded-xl px-4 py-2.5 text-xs font-semibold min-h-[44px]"
                          >
                            Confirm Resolution
                          </button>
                        ) : (
                          <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 pt-1">
                            Confirmed by customer.
                          </p>
                        )}
                      </div>

                      <div className="space-y-3">
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                          Feedback
                        </h3>
                        {selectedComplaint.feedback ? (
                          <div className="milk-card-emerald rounded-xl p-4 space-y-1.5 text-sm">
                            <div className="font-mono font-bold text-amber-600 dark:text-amber-400">
                              Rating: {selectedComplaint.feedback.rating} / 5
                            </div>
                            <p className="text-slate-700 dark:text-slate-300">
                              {selectedComplaint.feedback.comment || 'No comment provided.'}
                            </p>
                          </div>
                        ) : (
                          <form onSubmit={(e) => void handleSubmitFeedback(e, selectedComplaint.id)} className="space-y-3">
                            <div className="flex items-center gap-1.5">
                              {[1, 2, 3, 4, 5].map((star) => (
                                <button
                                  key={star}
                                  type="button"
                                  aria-label={`Rate ${star} stars`}
                                  onClick={() => setRating(star)}
                                  className="p-1.5 min-h-[40px] min-w-[40px] flex items-center justify-center"
                                >
                                  <Star
                                    className={`h-5 w-5 ${
                                      star <= rating
                                        ? 'fill-amber-400 text-amber-500'
                                        : 'text-slate-300 dark:text-slate-600'
                                    }`}
                                  />
                                </button>
                              ))}
                              <span className="text-xs font-mono text-slate-500 ml-1">{rating}/5</span>
                            </div>
                            <textarea
                              rows={2}
                              placeholder="Share service feedback..."
                              value={comment}
                              onChange={(e) => setComment(e.target.value)}
                              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                            />
                            <button
                              type="submit"
                              className="btn-3d-primary rounded-xl px-4 py-2 text-xs font-semibold min-h-[44px]"
                            >
                              Submit Feedback
                            </button>
                          </form>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </section>
            )}
          </>
        )}
      </main>

      {/* Mobile Bottom Quick-Switch Bar for Customer Portal */}
      <nav
        aria-label="Customer mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 h-16 border-t border-slate-200/90 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md px-3 flex items-center justify-around gap-2 shadow-[0_-6px_20px_-8px_rgba(15,23,42,0.12)]"
      >
        <button
          type="button"
          onClick={() => setActiveView('devices')}
          className={`flex-1 flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 min-h-[48px] text-[11px] font-semibold whitespace-nowrap ${
            activeView === 'devices' || activeView === 'device-detail'
              ? 'btn-3d-primary'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <Package className="h-4 w-4 shrink-0" />
          <span>My Devices</span>
        </button>

        {data && data.devices.length > 0 && (
          <button
            type="button"
            onClick={() => openRaiseForDevice(selectedDeviceId || data.devices[0].id)}
            className={`flex-1 flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 min-h-[48px] text-[11px] font-semibold whitespace-nowrap ${
              activeView === 'raise-complaint'
                ? 'btn-3d-primary'
                : 'btn-3d-amber'
            }`}
          >
            <Plus className="h-4 w-4 shrink-0" />
            <span>Raise Ticket</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setActiveView('complaints')}
          className={`flex-1 flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 min-h-[48px] text-[11px] font-semibold whitespace-nowrap ${
            activeView === 'complaints' || activeView === 'complaint-detail' || activeView === 'success'
              ? 'btn-3d-primary'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <ClipboardList className="h-4 w-4 shrink-0" />
          <span>Complaints</span>
        </button>
      </nav>
    </div>
  );
}
