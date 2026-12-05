import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Package,
  PackagePlus,
  Pencil,
  Phone,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { apiRequest, useRealtimeRefresh } from '../../lib/api';
import {
  filterAndRankCustomers,
  type CustomerFilterMode,
  type CustomerWithPurchases,
} from '../../lib/customerSearch';
import {
  canAssignTechnician,
  formatIndianCurrency,
  formatShortDate,
  hasPermission,
} from '../../lib/workflow';
import type {
  AuthSessionUser,
  Device,
  EnrichedComplaint,
  Payment,
  PaymentMode,
  Quotation,
  StaffUser,
  WarrantyStatus,
} from '../../types/cms';
import { EmptyState, StatusText, TableSkeleton, WarrantyText, useToast } from '../ui/ToastAndPrimitives';

// =========================================================
// 6. TECHNICIANS PAGE
// =========================================================

interface TechnicianSummary extends StaffUser {
  activeCount: number;
  resolvedCount: number;
  totalAssigned: number;
  activeComplaints: EnrichedComplaint[];
}

export function TechniciansPage({
  user,
  onOpenComplaint,
}: {
  user: AuthSessionUser;
  onOpenComplaint: (id: string) => void;
}) {
  const { pushToast } = useToast();
  const [techs, setTechs] = useState<TechnicianSummary[]>([]);
  const [unassigned, setUnassigned] = useState<EnrichedComplaint[]>([]);
  const [assignChoice, setAssignChoice] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await apiRequest<{
        technicians: TechnicianSummary[];
        unassigned: EnrichedComplaint[];
      }>('/api/technicians');
      setTechs(res.technicians);
      setUnassigned(res.unassigned);
    } catch (err) {
      if (!silent) {
        pushToast(err instanceof Error ? err.message : 'Failed to load technicians.', 'error');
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

  const canAssign = hasPermission(user.role, 'assign_technician');

  const handleQuickAssign = async (complaintId: string) => {
    const techId = assignChoice[complaintId];
    if (!techId) {
      pushToast('Choose a technician first.', 'error');
      return;
    }
    try {
      await apiRequest(`/api/complaints/${complaintId}/assign`, {
        method: 'POST',
        body: JSON.stringify({ technicianId: techId }),
      });
      pushToast('Technician assigned.', 'success');
      await load();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Assignment blocked.', 'error');
    }
  };

  if (loading) return <TableSkeleton rows={6} cols={4} />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
          Technicians & Workload
        </h1>
      </div>

      {/* Technician Workload Cards */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {techs.map((t) => (
          <div
            key={t.id}
            className="milk-card rounded-2xl p-5 space-y-3.5"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  {t.name}
                </h2>
                {t.phone ? (
                  <a
                    href={`tel:${t.phone.replace(/[^+\d]/g, '')}`}
                    className="inline-flex items-center gap-1 text-xs font-mono font-semibold text-emerald-700 dark:text-emerald-400 hover:underline mt-0.5"
                  >
                    <Phone className="h-3 w-3 shrink-0" />
                    {t.phone}
                  </a>
                ) : (
                  <p className="text-xs font-mono text-slate-500">{t.email}</p>
                )}
              </div>
              <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                {t.active ? 'Active' : 'Inactive'}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="milk-card-amber rounded-xl py-2.5 px-1">
                <div className="font-mono text-lg font-bold tabular-nums text-amber-700 dark:text-amber-300">
                  {t.activeCount}
                </div>
                <div className="text-[11px] font-medium text-slate-600 dark:text-slate-400">Active</div>
              </div>
              <div className="milk-card-emerald rounded-xl py-2.5 px-1">
                <div className="font-mono text-lg font-bold tabular-nums text-emerald-700 dark:text-emerald-300">
                  {t.resolvedCount}
                </div>
                <div className="text-[11px] font-medium text-slate-600 dark:text-slate-400">Resolved</div>
              </div>
              <div className="milk-card-blue rounded-xl py-2.5 px-1">
                <div className="font-mono text-lg font-bold tabular-nums text-blue-700 dark:text-blue-300">
                  {t.totalAssigned}
                </div>
                <div className="text-[11px] font-medium text-slate-600 dark:text-slate-400">Total</div>
              </div>
            </div>

            {t.activeComplaints.length > 0 ? (
              <div className="space-y-2 pt-1">
                {t.activeComplaints.slice(0, 3).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onOpenComplaint(c.id)}
                    className="milk-card-blue milk-card-interactive w-full rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-xs text-left"
                  >
                    <span className="font-mono font-semibold text-blue-700 dark:text-blue-300 truncate">
                      {c.complaintNo} · {c.outlet?.name}
                    </span>
                    <StatusText status={c.status} />
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500">No open complaints.</p>
            )}
          </div>
        ))}
      </div>

      {/* Unassigned Queue */}
      <div className="milk-card rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800">
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Unassigned Complaints ({unassigned.length})
          </h2>
        </div>
        {unassigned.length === 0 ? (
          <div className="p-6 text-sm text-slate-500">All open complaints are assigned.</div>
        ) : (
          <div className="p-2 sm:p-3 overflow-x-auto">
            <table className="table-3d w-full text-left text-xs">
              <thead className="font-bold text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="px-4 py-2.5">Complaint</th>
                  <th className="px-4 py-2.5">Party / Issue</th>
                  <th className="px-4 py-2.5">Warranty</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Assignment</th>
                </tr>
              </thead>
              <tbody>
                {unassigned.map((c) => {
                  const gate = canAssignTechnician(c, c.quotation);
                  return (
                    <tr
                      key={c.id}
                      onClick={() => onOpenComplaint(c.id)}
                      className="row-3d row-3d-clickable"
                    >
                      <td className="px-4 py-3 whitespace-nowrap font-mono font-bold text-blue-700 dark:text-blue-400">
                        {c.complaintNo}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">{c.outlet?.name}</div>
                        <div className="text-slate-500">{c.issueSummary}</div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <WarrantyText status={c.warrantyStatus} />
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <StatusText status={c.status} />
                      </td>
                      <td
                        className="px-4 py-3 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {!gate.allowed ? (
                          <span className="text-amber-700 dark:text-amber-400 font-semibold">
                            Quotation Approval Required
                          </span>
                        ) : canAssign ? (
                          <div className="inline-flex items-center gap-2">
                            <select
                              aria-label={`Select technician for ${c.complaintNo}`}
                              value={assignChoice[c.id] || ''}
                              onChange={(e) =>
                                setAssignChoice((prev) => ({ ...prev, [c.id]: e.target.value }))
                              }
                              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs min-h-[36px]"
                            >
                              <option value="">Choose tech...</option>
                              {techs.map((t) => (
                                <option key={t.id} value={t.id}>
                                  {t.name} ({t.activeCount})
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={() => void handleQuickAssign(c.id)}
                              className="btn-3d-primary rounded-xl px-3 py-1.5 text-xs font-semibold min-h-[36px]"
                            >
                              Assign
                            </button>
                          </div>
                        ) : (
                          <span className="text-slate-500">Manager Required</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// =========================================================
// 7. CUSTOMERS PAGE (Smart Search, Purchases View, Edit & Delete)
// =========================================================

type CustomerRow = CustomerWithPurchases;

const CUSTOMER_FILTER_TABS: Array<{ id: CustomerFilterMode; label: string }> = [
  { id: 'all', label: 'All Customers' },
  { id: 'has_devices', label: 'Has Equipment' },
  { id: 'in_warranty', label: 'In Warranty' },
  { id: 'out_of_warranty', label: 'Out of Warranty' },
  { id: 'open_tickets', label: 'Open Tickets' },
  { id: 'awaiting_login', label: 'Awaiting 1st Login' },
];

export function CustomersPage({
  user,
  onOpenComplaint,
}: {
  user: AuthSessionUser;
  onOpenComplaint?: (id: string) => void;
}) {
  const { pushToast } = useToast();
  const [items, setItems] = useState<CustomerRow[]>([]);
  const [search, setSearch] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [filterMode, setFilterMode] = useState<CustomerFilterMode>('all');
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);

  // Selected customer for Purchases & Profile modal
  const [activeCustomerId, setActiveCustomerId] = useState<string | null>(null);
  const [showAddPurchaseInModal, setShowAddPurchaseInModal] = useState(false);
  const [savingPurchase, setSavingPurchase] = useState(false);

  // Edit Customer modal state
  const [editingCustomer, setEditingCustomer] = useState<CustomerRow | null>(null);
  const [editName, setEditName] = useState('');
  const [editContact, setEditContact] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editOutletName, setEditOutletName] = useState('');
  const [editOutletAddress, setEditOutletAddress] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Delete Customer confirmation modal state
  const [deletingCustomer, setDeletingCustomer] = useState<CustomerRow | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  // Add Customer fields
  const [name, setName] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [outletName, setOutletName] = useState('');
  const [outletAddress, setOutletAddress] = useState('');

  // Optional sold device onboarding inline (also reused inside customer detail modal)
  const [includeDevice, setIncludeDevice] = useState(true);
  const [devProductName, setDevProductName] = useState('');
  const [devItemCode, setDevItemCode] = useState('');
  const [devModel, setDevModel] = useState('');
  const [devSerialNo, setDevSerialNo] = useState('');
  const [devInvoiceNo, setDevInvoiceNo] = useState('');
  const [devWarrantyEnd, setDevWarrantyEnd] = useState('2027-12-04');
  const [devServiceBookNo, setDevServiceBookNo] = useState('');

  // Quick-add purchased device inside Customer Detail modal
  const [buyOutletId, setBuyOutletId] = useState('');
  const [buyProductName, setBuyProductName] = useState('');
  const [buyModel, setBuyModel] = useState('');
  const [buyItemCode, setBuyItemCode] = useState('');
  const [buySerialNo, setBuySerialNo] = useState('');
  const [buyInvoiceNo, setBuyInvoiceNo] = useState('');
  const [buyWarrantyEnd, setBuyWarrantyEnd] = useState('2027-12-04');
  const [buyServiceBookNo, setBuyServiceBookNo] = useState('');

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await apiRequest<{ items: CustomerRow[] }>('/api/customers');
      setItems(res.items);
    } catch (err) {
      if (!silent) {
        pushToast(err instanceof Error ? err.message : 'Failed to load customers.', 'error');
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

  const canManage = hasPermission(user.role, 'manage_customers_devices');

  const activeCustomer = useMemo(
    () => items.find((c) => c.id === activeCustomerId) || null,
    [items, activeCustomerId]
  );

  const rankedMatches = useMemo(
    () => filterAndRankCustomers(items, search, filterMode),
    [items, search, filterMode]
  );

  const filterCounts = useMemo(
    () => ({
      all: items.length,
      has_devices: items.filter((c) => c.devices.length > 0).length,
      in_warranty: items.filter((c) => c.devices.some((d) => d.warrantyStatus === 'In Warranty')).length,
      out_of_warranty: items.filter((c) => c.devices.some((d) => d.warrantyStatus === 'Out of Warranty')).length,
      open_tickets: items.filter((c) => c.openComplaintsCount > 0).length,
      awaiting_login: items.filter((c) => !c.passwordConfigured).length,
    }),
    [items]
  );

  const openCustomerProfile = (customer: CustomerRow) => {
    setActiveCustomerId(customer.id);
    setBuyOutletId(customer.outlets[0]?.id || '');
    setShowAddPurchaseInModal(false);
    setSearchFocused(false);
  };

  const openEditModal = (customer: CustomerRow) => {
    setEditingCustomer(customer);
    setEditName(customer.name);
    setEditContact(customer.contactPerson);
    setEditPhone(customer.phone);
    setEditEmail(customer.email);
    setEditOutletName(customer.outlets[0]?.name || '');
    setEditOutletAddress(customer.outlets[0]?.address || '');
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload: Record<string, unknown> = {
        name,
        contactPerson,
        phone,
        email,
        outletName,
        outletAddress,
      };
      if (includeDevice && devProductName.trim() && devSerialNo.trim()) {
        payload.device = {
          productName: devProductName,
          itemCode: devItemCode,
          model: devModel,
          serialNo: devSerialNo,
          invoiceNo: devInvoiceNo,
          warrantyEnd: devWarrantyEnd,
          serviceBookNo: devServiceBookNo,
        };
      }

      await apiRequest('/api/customers', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      setName('');
      setContactPerson('');
      setPhone('');
      setEmail('');
      setOutletName('');
      setOutletAddress('');
      setDevProductName('');
      setDevItemCode('');
      setDevModel('');
      setDevSerialNo('');
      setDevInvoiceNo('');
      setDevServiceBookNo('');
      setShowAdd(false);
      pushToast('Customer onboarded. They can now sign in with Gmail & set their password.', 'success');
      await load();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not add customer.', 'error');
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCustomer) return;
    setSavingEdit(true);
    try {
      await apiRequest(`/api/customers/${editingCustomer.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editName,
          contactPerson: editContact,
          phone: editPhone,
          email: editEmail,
          outletName: editOutletName,
          outletAddress: editOutletAddress,
        }),
      });
      pushToast(`Updated ${editName.trim()}.`, 'success');
      setEditingCustomer(null);
      await load();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not update customer.', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingCustomer) return;
    setDeletingBusy(true);
    try {
      await apiRequest(`/api/customers/${deletingCustomer.id}`, { method: 'DELETE' });
      if (activeCustomerId === deletingCustomer.id) {
        setActiveCustomerId(null);
      }
      pushToast(`Deleted customer ${deletingCustomer.name}.`, 'success');
      setDeletingCustomer(null);
      await load();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not delete customer.', 'error');
    } finally {
      setDeletingBusy(false);
    }
  };

  const handleAddPurchaseForCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCustomer) return;
    setSavingPurchase(true);
    try {
      await apiRequest('/api/devices', {
        method: 'POST',
        body: JSON.stringify({
          customerId: activeCustomer.id,
          outletId: buyOutletId || activeCustomer.outlets[0]?.id || '',
          productName: buyProductName,
          model: buyModel || 'Standard',
          itemCode: buyItemCode,
          serialNo: buySerialNo,
          invoiceNo: buyInvoiceNo,
          warrantyEnd: buyWarrantyEnd,
          serviceBookNo: buyServiceBookNo,
        }),
      });
      setBuyProductName('');
      setBuyModel('');
      setBuyItemCode('');
      setBuySerialNo('');
      setBuyInvoiceNo('');
      setBuyServiceBookNo('');
      setShowAddPurchaseInModal(false);
      pushToast(`Purchased machine added to ${activeCustomer.name}.`, 'success');
      await load();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not add equipment.', 'error');
    } finally {
      setSavingPurchase(false);
    }
  };

  const totalDevicesAcrossCustomers = items.reduce((sum, c) => sum + c.devices.length, 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Customers, Purchases & Outlets
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {items.length} customer accounts · {totalDevicesAcrossCustomers} purchased machines · Click any row to view purchases & edit
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={() => setShowAdd(!showAdd)}
            className="btn-3d-primary rounded-xl px-4 py-2.5 text-xs font-semibold min-h-[42px] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            Add Customer & Sale
          </button>
        )}
      </div>

      {showAdd && (
        <form
          onSubmit={handleAdd}
          className="milk-card rounded-2xl p-5 space-y-5"
        >
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label htmlFor="c-name" className="block text-xs font-semibold mb-1">Party / Company Name *</label>
              <input id="c-name" required value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[40px]" />
            </div>
            <div>
              <label htmlFor="c-contact" className="block text-xs font-semibold mb-1">Contact Person *</label>
              <input id="c-contact" required value={contactPerson} onChange={(e) => setContactPerson(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[40px]" />
            </div>
            <div>
              <label htmlFor="c-phone" className="block text-xs font-semibold mb-1">Mobile *</label>
              <input id="c-phone" required value={phone} onChange={(e) => setPhone(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[40px]" />
            </div>
            <div>
              <label htmlFor="c-email" className="block text-xs font-semibold mb-1">Customer Gmail / Email *</label>
              <input id="c-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="buyer@gmail.com" className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[40px]" />
            </div>
            <div>
              <label htmlFor="c-out" className="block text-xs font-semibold mb-1">Outlet Name</label>
              <input id="c-out" value={outletName} onChange={(e) => setOutletName(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[40px]" />
            </div>
            <div>
              <label htmlFor="c-addr" className="block text-xs font-semibold mb-1">Outlet Address</label>
              <input id="c-addr" value={outletAddress} onChange={(e) => setOutletAddress(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[40px]" />
            </div>
          </div>

          {/* Inline Sold Equipment Registration */}
          <div className="milk-card-blue rounded-xl p-4 space-y-3">
            <label className="flex items-center gap-2 text-xs font-bold text-blue-900 dark:text-blue-200 cursor-pointer">
              <input
                type="checkbox"
                checked={includeDevice}
                onChange={(e) => setIncludeDevice(e.target.checked)}
                className="rounded border-blue-400"
              />
              <PackagePlus className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              Also Register Sold Equipment (Optional)
            </label>

            {includeDevice && (
              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
                <div>
                  <label htmlFor="cd-prod" className="block text-[11px] font-semibold mb-1">Product Name</label>
                  <input id="cd-prod" placeholder="Deck Oven / Cold Storage" value={devProductName} onChange={(e) => setDevProductName(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs min-h-[38px]" />
                </div>
                <div>
                  <label htmlFor="cd-ser" className="block text-[11px] font-semibold mb-1">Serial No</label>
                  <input id="cd-ser" placeholder="PS-OV-9021" value={devSerialNo} onChange={(e) => setDevSerialNo(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono min-h-[38px]" />
                </div>
                <div>
                  <label htmlFor="cd-model" className="block text-[11px] font-semibold mb-1">Model</label>
                  <input id="cd-model" placeholder="DO-300" value={devModel} onChange={(e) => setDevModel(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs min-h-[38px]" />
                </div>
                <div>
                  <label htmlFor="cd-code" className="block text-[11px] font-semibold mb-1">Item Code</label>
                  <input id="cd-code" placeholder="EQ-4401" value={devItemCode} onChange={(e) => setDevItemCode(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono min-h-[38px]" />
                </div>
                <div>
                  <label htmlFor="cd-inv" className="block text-[11px] font-semibold mb-1">Invoice No</label>
                  <input id="cd-inv" placeholder="INV-2026-102" value={devInvoiceNo} onChange={(e) => setDevInvoiceNo(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono min-h-[38px]" />
                </div>
                <div>
                  <label htmlFor="cd-wend" className="block text-[11px] font-semibold mb-1">Warranty Expiry</label>
                  <input id="cd-wend" type="date" value={devWarrantyEnd} onChange={(e) => setDevWarrantyEnd(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs min-h-[38px]" />
                </div>
                <div>
                  <label htmlFor="cd-sb" className="block text-[11px] font-semibold mb-1">Service Book No</label>
                  <input id="cd-sb" placeholder="SB-2026-41" value={devServiceBookNo} onChange={(e) => setDevServiceBookNo(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono min-h-[38px]" />
                </div>
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowAdd(false)} className="btn-3d-secondary rounded-xl px-4 py-2 text-xs font-semibold min-h-[40px]">Cancel</button>
            <button type="submit" className="btn-3d-primary rounded-xl px-4 py-2 text-xs font-semibold min-h-[40px]">Save Customer</button>
          </div>
        </form>
      )}

      {/* Smart Customer Search Bar + Quick Filters */}
      <div className="milk-card rounded-2xl p-4 space-y-3.5">
        <div className="relative">
          <label htmlFor="cust-search" className="sr-only">
            Smart search customers by name, mobile, email, outlet, purchased equipment, serial number, or invoice
          </label>
          <Search className="h-4 w-4 text-blue-600 dark:text-blue-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            id="cust-search"
            type="text"
            placeholder="Smart search: customer name, phone, email, outlet, purchased machine, serial no, invoice..."
            value={search}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-xl border border-blue-200/90 dark:border-slate-700 bg-white/95 dark:bg-slate-950 pl-10 pr-24 py-2.5 text-sm min-h-[44px] focus:outline-none focus:ring-2 focus:ring-blue-500/40"
          />
          <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
            <span className="text-[11px] font-mono tabular-nums text-slate-500 hidden sm:inline">
              {rankedMatches.length} found
            </span>
            {search && (
              <button
                type="button"
                aria-label="Clear customer search"
                onClick={() => setSearch('')}
                className="btn-3d-secondary rounded-lg p-1.5 min-h-[30px] min-w-[30px] flex items-center justify-center"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Instant Smart Suggestions Dropdown */}
          {searchFocused && search.trim().length > 0 && (
            <div
              role="listbox"
              aria-label="Smart customer matches"
              className="absolute z-30 left-0 right-0 mt-2 milk-card rounded-2xl p-2 shadow-2xl max-h-80 overflow-y-auto space-y-1.5"
            >
              {rankedMatches.length === 0 ? (
                <div className="px-3 py-3 text-xs text-slate-500">
                  No customer or purchased machine matches &ldquo;{search}&rdquo;.
                </div>
              ) : (
                rankedMatches.slice(0, 6).map(({ customer, matchHint }) => (
                  <button
                    key={customer.id}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      openCustomerProfile(customer);
                    }}
                    className="milk-card-blue milk-card-interactive w-full rounded-xl px-3.5 py-2.5 text-left flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                        {customer.name}
                      </div>
                      <div className="text-xs text-slate-600 dark:text-slate-300 truncate">
                        {matchHint || `${customer.contactPerson} · ${customer.phone}`}
                      </div>
                    </div>
                    <div className="text-right shrink-0 font-mono text-[11px] tabular-nums text-blue-700 dark:text-blue-300 font-semibold">
                      {customer.devices.length} Machine{customer.devices.length === 1 ? '' : 's'}
                    </div>
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        {/* 3D Smart Filter Tabs */}
        <div className="flex flex-wrap gap-2">
          {CUSTOMER_FILTER_TABS.map((tab) => {
            const active = filterMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterMode(tab.id)}
                className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold min-h-[36px] whitespace-nowrap inline-flex items-center gap-1.5 ${
                  active ? 'btn-3d-primary' : 'btn-3d-secondary'
                }`}
              >
                <span>{tab.label}</span>
                <span className="font-mono tabular-nums opacity-80">
                  ({filterCounts[tab.id]})
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {loading ? (
        <TableSkeleton rows={6} cols={7} />
      ) : rankedMatches.length === 0 ? (
        <EmptyState
          title="No matching customers"
          description="Try searching by customer name, phone, outlet, purchased equipment name, or serial number."
          actionLabel="Reset Search"
          onAction={() => {
            setSearch('');
            setFilterMode('all');
          }}
        />
      ) : (
        <>
          {/* Mobile 3D Customer Cards (no horizontal table scrolling needed on phones) */}
          <div className="md:hidden space-y-3">
            {rankedMatches.map(({ customer: c, matchHint }) => (
              <div
                key={c.id}
                onClick={() => openCustomerProfile(c)}
                className="milk-card milk-card-interactive rounded-2xl p-4 space-y-3 cursor-pointer"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-display font-bold text-base text-slate-900 dark:text-white leading-snug">
                      {c.name}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {c.contactPerson} · <span className="font-mono tabular-nums">{c.phone}</span>
                    </div>
                    <div className="text-xs text-slate-500 truncate">{c.email}</div>
                  </div>
                  <span
                    className={`text-[11px] font-semibold shrink-0 ${
                      c.passwordConfigured
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {c.passwordConfigured ? 'Active' : 'Awaiting 1st Login'}
                  </span>
                </div>

                {matchHint && (
                  <div className="text-xs font-medium text-blue-700 dark:text-blue-300">
                    {matchHint}
                  </div>
                )}

                <div className="milk-card-blue rounded-xl px-3 py-2.5 space-y-1">
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    Purchased Equipment ({c.devices.length})
                  </div>
                  {c.devices.length === 0 ? (
                    <div className="text-xs text-slate-500">No machines recorded</div>
                  ) : (
                    <>
                      <div className="text-xs font-bold text-blue-900 dark:text-blue-200 leading-snug">
                        {c.devices.slice(0, 2).map((d) => d.productName).join(', ')}
                        {c.devices.length > 2 ? ` +${c.devices.length - 2} more` : ''}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {c.devices[0].serialNo} · {c.outlets[0]?.name || 'Primary Outlet'}
                      </div>
                    </>
                  )}
                </div>

                <div
                  className="flex flex-wrap items-center justify-between gap-2 pt-1"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300 font-semibold">
                    {c.complaintsCount} Ticket{c.complaintsCount === 1 ? '' : 's'}
                    {c.openComplaintsCount > 0 && (
                      <span className="text-amber-600 dark:text-amber-400"> · {c.openComplaintsCount} open</span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openCustomerProfile(c)}
                      aria-label={`View purchases for ${c.name}`}
                      className="btn-3d-secondary rounded-xl px-3 py-1.5 text-xs font-semibold min-h-[36px] inline-flex items-center gap-1"
                    >
                      <Package className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                      Purchases
                    </button>
                    {canManage && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditModal(c)}
                          aria-label={`Edit ${c.name}`}
                          className="btn-3d-secondary rounded-xl px-2.5 py-1.5 text-xs font-semibold min-h-[36px] inline-flex items-center gap-1"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingCustomer(c)}
                          aria-label={`Delete ${c.name}`}
                          className="btn-3d-danger rounded-xl px-2.5 py-1.5 text-xs font-semibold min-h-[36px] inline-flex items-center gap-1"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop 3D Customers Table — all columns & actions visible without horizontal clipping */}
          <div className="hidden md:block milk-card rounded-2xl p-2 sm:p-3 overflow-x-auto">
            <table className="table-3d w-full text-left text-sm">
              <thead className="text-xs font-bold text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="px-3 py-2.5 whitespace-nowrap">Customer / Contact</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">Mobile & Email</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">Purchased Equipment</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">Outlets</th>
                  <th className="px-3 py-2.5 text-right whitespace-nowrap">Tickets</th>
                  <th className="px-3 py-2.5 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rankedMatches.map(({ customer: c, matchHint }) => (
                  <tr
                    key={c.id}
                    onClick={() => openCustomerProfile(c)}
                    className="row-3d row-3d-clickable"
                  >
                    <td className="px-3 py-3 max-w-[230px]">
                      <div className="font-bold text-slate-900 dark:text-white truncate">{c.name}</div>
                      <div className="text-xs text-slate-500 flex items-center gap-1.5 truncate">
                        <span className="truncate">{c.contactPerson}</span>
                        <span>·</span>
                        {c.passwordConfigured ? (
                          <span className="font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">Active</span>
                        ) : (
                          <span className="font-semibold text-amber-700 dark:text-amber-400 shrink-0">1st Login Pending</span>
                        )}
                      </div>
                      {matchHint && (
                        <div className="text-[11px] font-medium text-blue-700 dark:text-blue-300 mt-0.5 truncate">
                          {matchHint}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <div className="font-mono text-xs tabular-nums font-medium">{c.phone}</div>
                      <div className="text-xs text-slate-500 max-w-[175px] truncate">{c.email}</div>
                    </td>
                    <td className="px-3 py-3 max-w-[220px]">
                      {c.devices.length === 0 ? (
                        <span className="text-xs text-slate-400">No machines recorded</span>
                      ) : (
                        <div className="space-y-0.5">
                          <div className="text-xs font-semibold text-blue-800 dark:text-blue-300 truncate">
                            {c.devices.slice(0, 2).map((d) => d.productName).join(', ')}
                            {c.devices.length > 2 ? ` +${c.devices.length - 2} more` : ''}
                          </div>
                          <div className="text-[11px] font-mono tabular-nums text-slate-500 truncate">
                            {c.devices.length} unit{c.devices.length === 1 ? '' : 's'} · {c.devices[0].serialNo}
                          </div>
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 text-xs text-slate-700 dark:text-slate-300 max-w-[140px] truncate">
                      {c.outlets.map((o) => o.name).join(' · ') || '—'}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                      <div>{c.complaintsCount}</div>
                      {c.openComplaintsCount > 0 && (
                        <div className="text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                          {c.openComplaintsCount} open
                        </div>
                      )}
                    </td>
                    <td
                      className="px-3 py-3 text-right whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openCustomerProfile(c)}
                          aria-label={`View purchases for ${c.name}`}
                          className="btn-3d-secondary rounded-xl px-2.5 py-1.5 text-xs font-semibold min-h-[34px] inline-flex items-center gap-1"
                        >
                          <Package className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                          <span>Purchases</span>
                        </button>
                        {canManage && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditModal(c)}
                              aria-label={`Edit ${c.name}`}
                              className="btn-3d-secondary rounded-xl px-2.5 py-1.5 text-xs font-semibold min-h-[34px] inline-flex items-center gap-1"
                            >
                              <Pencil className="h-3.5 w-3.5 text-slate-700 dark:text-slate-200" />
                              <span className="hidden lg:inline">Edit</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingCustomer(c)}
                              aria-label={`Delete ${c.name}`}
                              className="btn-3d-danger rounded-xl px-2.5 py-1.5 text-xs font-semibold min-h-[34px] inline-flex items-center gap-1"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span className="hidden lg:inline">Delete</span>
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* CUSTOMER PURCHASES & PROFILE MODAL */}
      {activeCustomer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Customer profile and purchases for ${activeCustomer.name}`}
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-950/65 backdrop-blur-xs"
          onClick={() => setActiveCustomerId(null)}
        >
          <div
            className="milk-card rounded-2xl w-full max-w-4xl max-h-[90vh] overflow-y-auto p-5 sm:p-6 space-y-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-slate-200/80 dark:border-slate-800 pb-4">
              <div className="space-y-1 flex-1 min-w-0">
                <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
                  {activeCustomer.name}
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                  {activeCustomer.contactPerson} ·{' '}
                  <span className="font-mono tabular-nums">{activeCustomer.phone}</span> ·{' '}
                  {activeCustomer.email}
                </p>
                {activeCustomer.outlets.length > 0 && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 flex items-start gap-1.5 pt-0.5">
                    <Building2 className="h-3.5 w-3.5 shrink-0 mt-0.5 text-blue-600 dark:text-blue-400" />
                    <span>
                      {activeCustomer.outlets.map((o) => `${o.name} (${o.address})`).join(' · ')}
                    </span>
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {canManage && (
                  <>
                    <button
                      type="button"
                      onClick={() => openEditModal(activeCustomer)}
                      className="btn-3d-secondary rounded-xl px-3 py-2 text-xs font-semibold min-h-[38px] inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Edit Customer
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingCustomer(activeCustomer)}
                      className="btn-3d-danger rounded-xl px-3 py-2 text-xs font-semibold min-h-[38px] inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </button>
                  </>
                )}
                <button
                  type="button"
                  aria-label="Close customer profile"
                  onClick={() => setActiveCustomerId(null)}
                  className="btn-3d-secondary rounded-xl p-2 min-h-[38px] min-w-[38px] flex items-center justify-center"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Purchased Equipment Section */}
            <div className="space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Package className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                  Purchased Equipment ({activeCustomer.devices.length})
                </h3>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => setShowAddPurchaseInModal(!showAddPurchaseInModal)}
                    className="btn-3d-primary rounded-xl px-3.5 py-2 text-xs font-semibold min-h-[36px] inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <PackagePlus className="h-3.5 w-3.5" />
                    Add Sold Machine
                  </button>
                )}
              </div>

              {showAddPurchaseInModal && (
                <form
                  onSubmit={handleAddPurchaseForCustomer}
                  className="milk-card-blue rounded-2xl p-4 grid sm:grid-cols-2 lg:grid-cols-4 gap-3"
                >
                  <div>
                    <label htmlFor="buy-prod" className="block text-[11px] font-semibold mb-1">Product Name *</label>
                    <input id="buy-prod" required placeholder="Bakery Deck Oven" value={buyProductName} onChange={(e) => setBuyProductName(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs min-h-[38px]" />
                  </div>
                  <div>
                    <label htmlFor="buy-ser" className="block text-[11px] font-semibold mb-1">Serial No *</label>
                    <input id="buy-ser" required placeholder="PS-OV-2612" value={buySerialNo} onChange={(e) => setBuySerialNo(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono min-h-[38px]" />
                  </div>
                  <div>
                    <label htmlFor="buy-model" className="block text-[11px] font-semibold mb-1">Model</label>
                    <input id="buy-model" placeholder="DO-400" value={buyModel} onChange={(e) => setBuyModel(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs min-h-[38px]" />
                  </div>
                  <div>
                    <label htmlFor="buy-code" className="block text-[11px] font-semibold mb-1">Item Code</label>
                    <input id="buy-code" placeholder="PS-OV-400" value={buyItemCode} onChange={(e) => setBuyItemCode(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono min-h-[38px]" />
                  </div>
                  <div>
                    <label htmlFor="buy-inv" className="block text-[11px] font-semibold mb-1">Invoice No</label>
                    <input id="buy-inv" placeholder="INV-2612" value={buyInvoiceNo} onChange={(e) => setBuyInvoiceNo(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono min-h-[38px]" />
                  </div>
                  <div>
                    <label htmlFor="buy-wend" className="block text-[11px] font-semibold mb-1">Warranty Expiry *</label>
                    <input id="buy-wend" type="date" required value={buyWarrantyEnd} onChange={(e) => setBuyWarrantyEnd(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs min-h-[38px]" />
                  </div>
                  <div>
                    <label htmlFor="buy-sb" className="block text-[11px] font-semibold mb-1">Service Book No</label>
                    <input id="buy-sb" placeholder="SB-2612" value={buyServiceBookNo} onChange={(e) => setBuyServiceBookNo(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono min-h-[38px]" />
                  </div>
                  <div className="flex items-end justify-end gap-2">
                    <button type="button" onClick={() => setShowAddPurchaseInModal(false)} className="btn-3d-secondary rounded-xl px-3 py-2 text-xs font-semibold min-h-[38px]">Cancel</button>
                    <button type="submit" disabled={savingPurchase} className="btn-3d-success rounded-xl px-3.5 py-2 text-xs font-semibold min-h-[38px]">
                      {savingPurchase ? 'Saving...' : 'Save'}
                    </button>
                  </div>
                </form>
              )}

              {activeCustomer.devices.length === 0 ? (
                <div className="milk-card rounded-xl p-4 text-xs text-slate-500">
                  No purchased machines registered for this customer yet.
                </div>
              ) : (
                <div className="grid sm:grid-cols-2 gap-3.5">
                  {activeCustomer.devices.map((dev) => (
                    <div
                      key={dev.id}
                      className={`${
                        dev.warrantyStatus === 'In Warranty' ? 'milk-card-emerald' : 'milk-card-amber'
                      } rounded-2xl p-4 space-y-2.5`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h4 className="font-display text-sm font-bold text-slate-900 dark:text-white leading-snug">
                            {dev.productName}
                          </h4>
                          <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                            {dev.outletName}
                          </p>
                        </div>
                        <WarrantyText status={dev.warrantyStatus} />
                      </div>
                      <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs pt-2 border-t border-slate-200/70 dark:border-slate-700/60">
                        <div>
                          <dt className="text-[11px] text-slate-500">Model / Code</dt>
                          <dd className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {dev.model} · {dev.itemCode}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11px] text-slate-500">Serial No</dt>
                          <dd className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                            {dev.serialNo}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11px] text-slate-500">Purchase / Invoice</dt>
                          <dd className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                            {formatShortDate(dev.purchaseDate)} · #{dev.invoiceNo || '—'}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11px] text-slate-500">Warranty Expiry</dt>
                          <dd className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                            {formatShortDate(dev.warrantyEnd)}
                          </dd>
                        </div>
                        <div className="col-span-2 flex items-center justify-between text-[11px] pt-0.5 text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                          <span>Service Book: {dev.serviceBookNo}</span>
                          <span>{dev.complaintsCount} Ticket{dev.complaintsCount === 1 ? '' : 's'}</span>
                        </div>
                      </dl>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Customer Complaint History */}
            <div className="space-y-3 border-t border-slate-200/80 dark:border-slate-800 pt-4">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Service & Complaint History ({activeCustomer.complaints.length})
              </h3>
              {activeCustomer.complaints.length === 0 ? (
                <p className="text-xs text-slate-500">No service complaints logged for this customer.</p>
              ) : (
                <div className="space-y-2">
                  {activeCustomer.complaints.map((cmp) => (
                    <button
                      key={cmp.id}
                      type="button"
                      onClick={() => {
                        setActiveCustomerId(null);
                        onOpenComplaint?.(cmp.id);
                      }}
                      className="milk-card milk-card-interactive w-full rounded-xl px-4 py-3 text-left flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold text-blue-700 dark:text-blue-400">
                            {cmp.complaintNo}
                          </span>
                          <span className="text-slate-400">·</span>
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {cmp.productName}
                          </span>
                          <span className="text-slate-400">·</span>
                          <span className="font-mono text-slate-500 tabular-nums">
                            {formatShortDate(cmp.createdAt)}
                          </span>
                        </div>
                        <p className="text-slate-600 dark:text-slate-300 truncate mt-0.5">
                          {cmp.issueSummary}
                        </p>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <WarrantyText status={cmp.warrantyStatus} />
                        <StatusText status={cmp.status} />
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* EDIT CUSTOMER MODAL */}
      {editingCustomer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Edit customer ${editingCustomer.name}`}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-xs"
          onClick={() => setEditingCustomer(null)}
        >
          <form
            onSubmit={handleSaveEdit}
            onClick={(e) => e.stopPropagation()}
            className="milk-card rounded-2xl w-full max-w-xl p-6 space-y-5 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200/80 dark:border-slate-800 pb-3">
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                Edit Customer Details
              </h2>
              <button
                type="button"
                aria-label="Close edit customer dialog"
                onClick={() => setEditingCustomer(null)}
                className="btn-3d-secondary rounded-xl p-1.5 min-h-[34px] min-w-[34px] flex items-center justify-center"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="ec-name" className="block text-xs font-semibold mb-1">Party / Company Name *</label>
                <input id="ec-name" required value={editName} onChange={(e) => setEditName(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]" />
              </div>
              <div>
                <label htmlFor="ec-contact" className="block text-xs font-semibold mb-1">Contact Person *</label>
                <input id="ec-contact" required value={editContact} onChange={(e) => setEditContact(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]" />
              </div>
              <div>
                <label htmlFor="ec-phone" className="block text-xs font-semibold mb-1">Mobile *</label>
                <input id="ec-phone" required value={editPhone} onChange={(e) => setEditPhone(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono min-h-[42px]" />
              </div>
              <div>
                <label htmlFor="ec-email" className="block text-xs font-semibold mb-1">Gmail / Email *</label>
                <input id="ec-email" type="email" required value={editEmail} onChange={(e) => setEditEmail(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]" />
              </div>
              <div>
                <label htmlFor="ec-out" className="block text-xs font-semibold mb-1">Primary Outlet Name</label>
                <input id="ec-out" value={editOutletName} onChange={(e) => setEditOutletName(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]" />
              </div>
              <div>
                <label htmlFor="ec-addr" className="block text-xs font-semibold mb-1">Primary Outlet Address</label>
                <input id="ec-addr" value={editOutletAddress} onChange={(e) => setEditOutletAddress(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]" />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setEditingCustomer(null)}
                className="btn-3d-secondary rounded-xl px-4 py-2 text-xs font-semibold min-h-[40px]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="btn-3d-primary rounded-xl px-5 py-2 text-xs font-semibold min-h-[40px]"
              >
                {savingEdit ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* DELETE CUSTOMER CONFIRMATION MODAL */}
      {deletingCustomer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Confirm delete ${deletingCustomer.name}`}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-xs"
          onClick={() => setDeletingCustomer(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="milk-card-rose rounded-2xl w-full max-w-md p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-start gap-3">
              <AlertTriangle className="h-6 w-6 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  Delete Customer?
                </h2>
                <p className="text-sm text-slate-700 dark:text-slate-300">
                  This will permanently remove <span className="font-bold">{deletingCustomer.name}</span> along with:
                </p>
                <ul className="text-xs font-mono tabular-nums text-rose-700 dark:text-rose-300 space-y-0.5 pt-1">
                  <li>• {deletingCustomer.outlets.length} Outlet(s)</li>
                  <li>• {deletingCustomer.devices.length} Purchased Machine(s)</li>
                  <li>• {deletingCustomer.complaintsCount} Service Complaint(s)</li>
                </ul>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setDeletingCustomer(null)}
                className="btn-3d-secondary rounded-xl px-4 py-2 text-xs font-semibold min-h-[40px]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingBusy}
                onClick={() => void handleConfirmDelete()}
                className="btn-3d-danger rounded-xl px-4 py-2 text-xs font-semibold min-h-[40px]"
              >
                {deletingBusy ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// =========================================================
// 8. DEVICES / EQUIPMENT PAGE
// =========================================================

interface DeviceRow extends Device {
  warrantyStatus: WarrantyStatus;
  customerName: string;
  outletName: string;
  complaintsCount: number;
}

export function DevicesPage({ user }: { user: AuthSessionUser }) {
  const { pushToast } = useToast();
  const [devices, setDevices] = useState<DeviceRow[]>([]);
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);

  const [customerId, setCustomerId] = useState('');
  const [outletId, setOutletId] = useState('');
  const [productName, setProductName] = useState('');
  const [itemCode, setItemCode] = useState('');
  const [model, setModel] = useState('');
  const [serialNo, setSerialNo] = useState('');
  const [invoiceNo, setInvoiceNo] = useState('');
  const [warrantyEnd, setWarrantyEnd] = useState('2027-12-04');
  const [serviceBookNo, setServiceBookNo] = useState('');

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [devRes, custRes] = await Promise.all([
        apiRequest<{ items: DeviceRow[] }>('/api/devices'),
        apiRequest<{ items: CustomerRow[] }>('/api/customers'),
      ]);
      setDevices(devRes.items);
      setCustomers(custRes.items);
      if (custRes.items.length > 0 && !customerId) {
        setCustomerId(custRes.items[0].id);
        setOutletId(custRes.items[0].outlets[0]?.id || '');
      }
    } catch (err) {
      if (!silent) {
        pushToast(err instanceof Error ? err.message : 'Failed to load devices.', 'error');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [customerId, pushToast]);

  useEffect(() => {
    void load();
  }, [load]);

  useRealtimeRefresh(() => {
    void load(true);
  });

  const canManage = hasPermission(user.role, 'manage_customers_devices');
  const currentCust = customers.find((c) => c.id === customerId);

  const handleAddDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/devices', {
        method: 'POST',
        body: JSON.stringify({
          customerId,
          outletId: outletId || currentCust?.outlets[0]?.id,
          productName,
          itemCode,
          model,
          serialNo,
          invoiceNo,
          warrantyEnd,
          serviceBookNo,
        }),
      });
      setProductName('');
      setItemCode('');
      setModel('');
      setSerialNo('');
      setInvoiceNo('');
      setServiceBookNo('');
      setShowAdd(false);
      pushToast('Equipment added.', 'success');
      await load();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not add equipment.', 'error');
    }
  };

  const filtered = devices.filter((d) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      d.productName.toLowerCase().includes(q) ||
      d.serialNo.toLowerCase().includes(q) ||
      d.model.toLowerCase().includes(q) ||
      d.customerName.toLowerCase().includes(q) ||
      d.outletName.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Devices & Equipment
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {devices.length} commercial kitchen units
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={() => setShowAdd(!showAdd)}
            className="btn-3d-primary rounded-xl px-4 py-2.5 text-xs font-semibold min-h-[42px] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            Add Equipment
          </button>
        )}
      </div>

      {showAdd && (
        <form
          onSubmit={handleAddDevice}
          className="milk-card rounded-2xl p-5 grid sm:grid-cols-2 lg:grid-cols-4 gap-4"
        >
          <div>
            <label htmlFor="d-cust" className="block text-xs font-semibold mb-1">Customer *</label>
            <select
              id="d-cust"
              value={customerId}
              onChange={(e) => {
                setCustomerId(e.target.value);
                const c = customers.find((x) => x.id === e.target.value);
                setOutletId(c?.outlets[0]?.id || '');
              }}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[40px]"
            >
              {customers.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="d-out" className="block text-xs font-semibold mb-1">Outlet *</label>
            <select
              id="d-out"
              value={outletId}
              onChange={(e) => setOutletId(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[40px]"
            >
              {(currentCust?.outlets || []).map((o) => (
                <option key={o.id} value={o.id}>{o.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="d-prod" className="block text-xs font-semibold mb-1">Product Name *</label>
            <input id="d-prod" required value={productName} onChange={(e) => setProductName(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[40px]" />
          </div>
          <div>
            <label htmlFor="d-code" className="block text-xs font-semibold mb-1">Item Code</label>
            <input id="d-code" value={itemCode} onChange={(e) => setItemCode(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono min-h-[40px]" />
          </div>
          <div>
            <label htmlFor="d-model" className="block text-xs font-semibold mb-1">Model</label>
            <input id="d-model" value={model} onChange={(e) => setModel(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[40px]" />
          </div>
          <div>
            <label htmlFor="d-ser" className="block text-xs font-semibold mb-1">Serial No *</label>
            <input id="d-ser" required value={serialNo} onChange={(e) => setSerialNo(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono min-h-[40px]" />
          </div>
          <div>
            <label htmlFor="d-inv" className="block text-xs font-semibold mb-1">Invoice No</label>
            <input id="d-inv" value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono min-h-[40px]" />
          </div>
          <div>
            <label htmlFor="d-wend" className="block text-xs font-semibold mb-1">Warranty Expiry *</label>
            <input id="d-wend" type="date" required value={warrantyEnd} onChange={(e) => setWarrantyEnd(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[40px]" />
          </div>
          <div>
            <label htmlFor="d-sb" className="block text-xs font-semibold mb-1">Service Book No</label>
            <input id="d-sb" value={serviceBookNo} onChange={(e) => setServiceBookNo(e.target.value)} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono min-h-[40px]" />
          </div>
          <div className="sm:col-span-2 lg:col-span-3 flex items-end justify-end gap-2">
            <button type="button" onClick={() => setShowAdd(false)} className="btn-3d-secondary rounded-xl px-4 py-2 text-xs font-semibold min-h-[40px]">Cancel</button>
            <button type="submit" className="btn-3d-primary rounded-xl px-4 py-2 text-xs font-semibold min-h-[40px]">Save Equipment</button>
          </div>
        </form>
      )}

      <div className="relative max-w-md">
        <label htmlFor="dev-search" className="sr-only">Search equipment</label>
        <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          id="dev-search"
          type="search"
          placeholder="Search serial, product, model, customer..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white/95 dark:bg-slate-900 pl-10 pr-3 py-2 text-sm min-h-[42px]"
        />
      </div>

      {loading ? (
        <TableSkeleton rows={6} cols={6} />
      ) : (
        <div className="milk-card rounded-2xl p-2 sm:p-3 overflow-x-auto">
          <table className="table-3d w-full text-left text-xs">
            <thead className="font-bold text-slate-600 dark:text-slate-300">
              <tr>
                <th className="px-4 py-2.5">Equipment & Model</th>
                <th className="px-4 py-2.5">Serial & Book No</th>
                <th className="px-4 py-2.5">Customer / Outlet</th>
                <th className="px-4 py-2.5">Invoice</th>
                <th className="px-4 py-2.5">Warranty</th>
                <th className="px-4 py-2.5 text-right">Tickets</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((d) => (
                <tr key={d.id} className="row-3d">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900 dark:text-white">{d.productName}</div>
                    <div className="text-slate-500">{d.model} · {d.itemCode}</div>
                  </td>
                  <td className="px-4 py-3 font-mono tabular-nums">
                    <div>{d.serialNo}</div>
                    <div className="text-slate-500">{d.serviceBookNo}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900 dark:text-slate-100">{d.outletName}</div>
                    <div className="text-slate-500">{d.customerName}</div>
                  </td>
                  <td className="px-4 py-3 font-mono tabular-nums">
                    {d.invoiceNo ? `#${d.invoiceNo} (${d.invoiceDate})` : '—'}
                  </td>
                  <td className="px-4 py-3">
                    <WarrantyText status={d.warrantyStatus} />
                    <div className="font-mono text-slate-500 tabular-nums">
                      Exp: {formatShortDate(d.warrantyEnd)}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold">
                    {d.complaintsCount}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// =========================================================
// 9. QUOTATIONS PAGE
// =========================================================

interface QuotationRow extends Quotation {
  complaint?: EnrichedComplaint;
}

export function QuotationsPage({
  user,
  onOpenComplaint,
}: {
  user: AuthSessionUser;
  onOpenComplaint: (id: string) => void;
}) {
  const { pushToast } = useToast();
  const [items, setItems] = useState<QuotationRow[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await apiRequest<{ items: QuotationRow[] }>('/api/quotations');
      setItems(res.items);
    } catch (err) {
      if (!silent) {
        pushToast(err instanceof Error ? err.message : 'Failed to load quotations.', 'error');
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

  const canManage = hasPermission(user.role, 'manage_quotations');

  const updateQuotationAction = async (
    q: QuotationRow,
    patch: Partial<Pick<Quotation, 'submitted' | 'customerApproval'>>
  ) => {
    try {
      await apiRequest(`/api/complaints/${q.complaintId}/quotation`, {
        method: 'PUT',
        body: JSON.stringify({
          submitted: patch.submitted ?? q.submitted,
          customerApproval: patch.customerApproval ?? q.customerApproval,
        }),
      });
      pushToast(`Quotation ${q.quotationNo} updated.`, 'success');
      await load();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Update failed.', 'error');
    }
  };

  const filtered =
    statusFilter === 'All'
      ? items
      : items.filter((q) => q.status === statusFilter);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
          Quotations
        </h1>
      </div>

      <div className="flex flex-wrap gap-2">
        {['All', 'Pending', 'Submitted', 'Approved', 'Rejected'].map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setStatusFilter(tab)}
            className={`rounded-xl px-4 py-2 text-xs font-semibold min-h-[38px] whitespace-nowrap ${
              statusFilter === tab ? 'btn-3d-primary' : 'btn-3d-secondary'
            }`}
          >
            {tab}
          </button>
        ))}
      </div>

      {loading ? (
        <TableSkeleton rows={5} cols={6} />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No quotations found"
          description="Out-of-Warranty complaints appear here when a repair estimate is tracked."
        />
      ) : (
        <div className="milk-card rounded-2xl p-2 sm:p-3 overflow-x-auto">
          <table className="table-3d w-full text-left text-xs">
            <thead className="font-bold text-slate-600 dark:text-slate-300">
              <tr>
                <th className="px-4 py-2.5">Quotation No</th>
                <th className="px-4 py-2.5">Complaint / Party</th>
                <th className="px-4 py-2.5 text-right">Amount (₹)</th>
                <th className="px-4 py-2.5">Date</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((q) => (
                <tr
                  key={q.id}
                  onClick={() => onOpenComplaint(q.complaintId)}
                  className="row-3d row-3d-clickable"
                >
                  <td className="px-4 py-3 font-mono font-bold tabular-nums">{q.quotationNo}</td>
                  <td className="px-4 py-3">
                    {q.complaint && (
                      <div className="font-mono font-bold text-blue-700 dark:text-blue-400">
                        {q.complaint.complaintNo}
                      </div>
                    )}
                    <div className="text-slate-700 dark:text-slate-300">
                      {q.complaint?.outlet?.name} · {q.complaint?.issueSummary}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-bold tabular-nums">
                    {formatIndianCurrency(q.amount)}
                  </td>
                  <td className="px-4 py-3 font-mono tabular-nums whitespace-nowrap">
                    {formatShortDate(q.date)}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <StatusText status={q.status} />
                  </td>
                  <td
                    className="px-4 py-3 text-right whitespace-nowrap space-x-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {canManage && !q.submitted && (
                      <button
                        type="button"
                        onClick={() => void updateQuotationAction(q, { submitted: true })}
                        className="btn-3d-secondary rounded-xl px-3 py-1.5 text-xs font-semibold min-h-[34px]"
                      >
                        Submit
                      </button>
                    )}
                    {canManage && q.customerApproval !== 'Approved' && (
                      <button
                        type="button"
                        onClick={() =>
                          void updateQuotationAction(q, { submitted: true, customerApproval: 'Approved' })
                        }
                        className="btn-3d-success rounded-xl px-3 py-1.5 text-xs font-semibold min-h-[34px]"
                      >
                        Approve
                      </button>
                    )}
                    {canManage && q.customerApproval !== 'Rejected' && (
                      <button
                        type="button"
                        onClick={() =>
                          void updateQuotationAction(q, { submitted: true, customerApproval: 'Rejected' })
                        }
                        className="btn-3d-danger rounded-xl px-3 py-1.5 text-xs font-semibold min-h-[34px]"
                      >
                        Reject
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// =========================================================
// 10. PAYMENTS PAGE
// =========================================================

interface PaymentRow extends Payment {
  complaintNo: string;
  partyName: string;
  quotationNo: string;
}

export function PaymentsPage({
  user,
  onOpenComplaint,
}: {
  user: AuthSessionUser;
  onOpenComplaint: (id: string) => void;
}) {
  const { pushToast } = useToast();
  const [items, setItems] = useState<PaymentRow[]>([]);
  const [totalReceived, setTotalReceived] = useState(0);
  const [totalPending, setTotalPending] = useState(0);
  const [loading, setLoading] = useState(true);
  const [modeMap, setModeMap] = useState<Record<string, PaymentMode>>({});

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await apiRequest<{
        items: PaymentRow[];
        totalReceived: number;
        totalPending: number;
      }>('/api/payments');
      setItems(res.items);
      setTotalReceived(res.totalReceived);
      setTotalPending(res.totalPending);
    } catch (err) {
      if (!silent) {
        pushToast(err instanceof Error ? err.message : 'Failed to load payments.', 'error');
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

  const canManage = hasPermission(user.role, 'manage_payments');

  const markReceived = async (payment: PaymentRow) => {
    const mode = modeMap[payment.id] || 'UPI';
    try {
      await apiRequest(`/api/payments/${payment.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'Received', mode }),
      });
      pushToast(`Marked ${formatIndianCurrency(payment.amount)} received via ${mode}.`, 'success');
      await load();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not update payment.', 'error');
    }
  };

  if (loading) return <TableSkeleton rows={5} cols={6} />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
          Payments & Collections
        </h1>
      </div>

      <div className="grid sm:grid-cols-2 gap-4">
        <div className="milk-card-emerald rounded-2xl p-5">
          <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">Payments Received</p>
          <p className="mt-1.5 font-mono text-3xl font-bold tabular-nums text-emerald-700 dark:text-emerald-300">
            {formatIndianCurrency(totalReceived)}
          </p>
        </div>
        <div className="milk-card-amber rounded-2xl p-5">
          <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">Payments Pending</p>
          <p className="mt-1.5 font-mono text-3xl font-bold tabular-nums text-amber-700 dark:text-amber-300">
            {formatIndianCurrency(totalPending)}
          </p>
        </div>
      </div>

      <div className="milk-card rounded-2xl p-2 sm:p-3 overflow-x-auto">
        <table className="table-3d w-full text-left text-xs">
          <thead className="font-bold text-slate-600 dark:text-slate-300">
            <tr>
              <th className="px-4 py-2.5">Complaint / Quotation</th>
              <th className="px-4 py-2.5">Party / Outlet</th>
              <th className="px-4 py-2.5 text-right">Amount (₹)</th>
              <th className="px-4 py-2.5">Status</th>
              <th className="px-4 py-2.5">Mode / Date</th>
              <th className="px-4 py-2.5 text-right">Action</th>
            </tr>
          </thead>
          <tbody>
            {items.map((p) => (
              <tr
                key={p.id}
                onClick={() => onOpenComplaint(p.complaintId)}
                className="row-3d row-3d-clickable"
              >
                <td className="px-4 py-3 whitespace-nowrap">
                  <div className="font-mono font-bold text-blue-700 dark:text-blue-400">
                    {p.complaintNo}
                  </div>
                  <div className="font-mono text-slate-500">{p.quotationNo || 'Direct Billing'}</div>
                </td>
                <td className="px-4 py-3">
                  <div className="font-semibold text-slate-900 dark:text-slate-100">{p.partyName}</div>
                  <div className="text-slate-500">{p.notes || '—'}</div>
                </td>
                <td className="px-4 py-3 text-right font-mono font-bold tabular-nums">
                  {formatIndianCurrency(p.amount)}
                </td>
                <td className="px-4 py-3 whitespace-nowrap">
                  <StatusText status={p.status} />
                </td>
                <td className="px-4 py-3 font-mono tabular-nums whitespace-nowrap">
                  {p.status === 'Received'
                    ? `${p.mode} · ${formatShortDate(p.receivedAt)}`
                    : 'Pending'}
                </td>
                <td
                  className="px-4 py-3 text-right whitespace-nowrap"
                  onClick={(e) => e.stopPropagation()}
                >
                  {canManage && p.status !== 'Received' && (
                    <div className="inline-flex items-center gap-2">
                      <select
                        aria-label={`Payment mode for ${p.complaintNo}`}
                        value={modeMap[p.id] || 'UPI'}
                        onChange={(e) =>
                          setModeMap((prev) => ({ ...prev, [p.id]: e.target.value as PaymentMode }))
                        }
                        className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs min-h-[34px]"
                      >
                        {(['UPI', 'NEFT', 'RTGS', 'Cash', 'Cheque', 'Card'] as PaymentMode[]).map((m) => (
                          <option key={m} value={m}>{m}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => void markReceived(p)}
                        className="btn-3d-success rounded-xl px-3 py-1.5 text-xs font-semibold min-h-[34px]"
                      >
                        Mark Received
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
