import React, { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2 } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { COMPLAINT_TYPES, computeWarrantyStatus } from '../../lib/workflow';
import type {
  ComplaintType,
  Customer,
  Device,
  EnrichedComplaint,
  Outlet,
  PriorityLevel,
} from '../../types/cms';
import { WarrantyText, useToast } from '../ui/ToastAndPrimitives';

interface CustomerWithOutlets extends Customer {
  outlets: Outlet[];
}

interface RegisterComplaintPageProps {
  onSuccess: (complaintId: string) => void;
  onCancel: () => void;
}

export function RegisterComplaintPage({ onSuccess, onCancel }: RegisterComplaintPageProps) {
  const { pushToast } = useToast();
  const [step, setStep] = useState<1 | 2>(1);
  const [customers, setCustomers] = useState<CustomerWithOutlets[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);

  // Step 1: Existing vs New Customer
  const [customerMode, setCustomerMode] = useState<'existing' | 'new'>('existing');
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [selectedOutletId, setSelectedOutletId] = useState('');

  // Inline new customer fields
  const [newName, setNewName] = useState('');
  const [newContact, setNewContact] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newOutletName, setNewOutletName] = useState('');
  const [newOutletAddress, setNewOutletAddress] = useState('');

  // Step 2: Complaint & Device
  const [deviceMode, setDeviceMode] = useState<'existing' | 'new'>('existing');
  const [selectedDeviceId, setSelectedDeviceId] = useState('');
  const [newProdName, setNewProdName] = useState('');
  const [newModel, setNewModel] = useState('');
  const [newSerial, setNewSerial] = useState('');
  const [newInvoiceNo, setNewInvoiceNo] = useState('');
  const [newWarrantyEnd, setNewWarrantyEnd] = useState('2027-12-04');

  const [type, setType] = useState<ComplaintType>('Cooling issue');
  const [priority, setPriority] = useState<PriorityLevel>('High');
  const [issueSummary, setIssueSummary] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    Promise.all([
      apiRequest<{ items: CustomerWithOutlets[] }>('/api/customers'),
      apiRequest<{ items: Device[] }>('/api/devices'),
    ])
      .then(([custRes, devRes]) => {
        setCustomers(custRes.items);
        setDevices(devRes.items);
        if (custRes.items.length > 0) {
          setSelectedCustomerId(custRes.items[0].id);
          setSelectedOutletId(custRes.items[0].outlets[0]?.id || '');
        }
      })
      .catch((err) => {
        pushToast(err instanceof Error ? err.message : 'Failed to load customers.', 'error');
      });
  }, [pushToast]);

  const currentCustomer = customers.find((c) => c.id === selectedCustomerId);
  const customerDevices = devices.filter((d) => d.customerId === selectedCustomerId);
  const selectedDevice = customerDevices.find((d) => d.id === selectedDeviceId);

  useEffect(() => {
    if (customerDevices.length > 0) {
      setSelectedDeviceId(customerDevices[0].id);
      setDeviceMode('existing');
    } else {
      setSelectedDeviceId('');
      setDeviceMode('new');
    }
  }, [selectedCustomerId, devices.length]);

  const handleStep1Next = async (e: React.FormEvent) => {
    e.preventDefault();
    if (customerMode === 'new') {
      if (!newName.trim() || !newContact.trim() || !newPhone.trim() || !newEmail.trim()) {
        pushToast('Fill all required customer details.', 'error');
        return;
      }
      setSubmitting(true);
      try {
        const res = await apiRequest<{ customer: CustomerWithOutlets; outlet: Outlet }>(
          '/api/customers',
          {
            method: 'POST',
            body: JSON.stringify({
              name: newName,
              contactPerson: newContact,
              phone: newPhone,
              email: newEmail,
              outletName: newOutletName || newName,
              outletAddress: newOutletAddress,
            }),
          }
        );
        setCustomers((prev) => [...prev, res.customer]);
        setSelectedCustomerId(res.customer.id);
        setSelectedOutletId(res.outlet.id);
        setCustomerMode('existing');
        setDeviceMode('new');
        pushToast(`Customer ${res.customer.name} created.`, 'success');
        setStep(2);
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Failed to add customer.', 'error');
      } finally {
        setSubmitting(false);
      }
    } else {
      if (!selectedCustomerId) {
        pushToast('Please select a customer.', 'error');
        return;
      }
      setStep(2);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!description.trim()) {
      pushToast('Please enter the complaint description.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      let deviceIdToUse = selectedDeviceId;
      if (deviceMode === 'new') {
        if (!newProdName.trim() || !newSerial.trim() || !newWarrantyEnd) {
          pushToast('Product name, serial number, and warranty end date are required.', 'error');
          setSubmitting(false);
          return;
        }
        const devRes = await apiRequest<{ device: Device }>('/api/devices', {
          method: 'POST',
          body: JSON.stringify({
            customerId: selectedCustomerId,
            outletId: selectedOutletId || currentCustomer?.outlets[0]?.id || '',
            productName: newProdName,
            model: newModel || 'Standard',
            serialNo: newSerial,
            invoiceNo: newInvoiceNo,
            warrantyEnd: newWarrantyEnd,
          }),
        });
        deviceIdToUse = devRes.device.id;
      }

      const cmpRes = await apiRequest<{ complaint: EnrichedComplaint }>('/api/complaints', {
        method: 'POST',
        body: JSON.stringify({
          customerId: selectedCustomerId,
          outletId: selectedOutletId || currentCustomer?.outlets[0]?.id,
          deviceId: deviceIdToUse,
          type,
          priority,
          issueSummary: issueSummary.trim() || `${type.toUpperCase()}`,
          description,
        }),
      });

      pushToast(`Complaint ${cmpRes.complaint.complaintNo} registered.`, 'success');
      onSuccess(cmpRes.complaint.id);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to register complaint.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const previewWarranty =
    deviceMode === 'existing' && selectedDevice
      ? computeWarrantyStatus(selectedDevice.warrantyEnd)
      : computeWarrantyStatus(newWarrantyEnd);

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Register New Complaint
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Complaint number (PS-YYMM-####) and date are assigned automatically on submission.
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="btn-3d-secondary rounded-lg px-3.5 py-2 text-xs font-semibold min-h-[40px]"
        >
          Cancel
        </button>
      </div>

      {/* Stepper Indicator */}
      <div className="grid grid-cols-2 gap-3.5">
        <div
          className={`rounded-2xl px-4 py-3.5 text-sm ${
            step === 1
              ? 'milk-card-blue text-blue-900 dark:text-blue-200 font-bold'
              : 'milk-card text-slate-500 dark:text-slate-400 font-medium'
          }`}
        >
          Step 1 · Select or Add Customer
        </div>
        <div
          className={`rounded-2xl px-4 py-3.5 text-sm ${
            step === 2
              ? 'milk-card-blue text-blue-900 dark:text-blue-200 font-bold'
              : 'milk-card text-slate-500 dark:text-slate-400 font-medium'
          }`}
        >
          Step 2 · Equipment & Complaint Details
        </div>
      </div>

      {step === 1 ? (
        <form
          onSubmit={handleStep1Next}
          className="milk-card rounded-2xl p-6 space-y-5"
        >
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setCustomerMode('existing')}
              className={`rounded-xl px-4 py-2 text-xs font-semibold min-h-[38px] whitespace-nowrap ${
                customerMode === 'existing' ? 'btn-3d-primary' : 'btn-3d-secondary'
              }`}
            >
              Existing Customer
            </button>
            <button
              type="button"
              onClick={() => setCustomerMode('new')}
              className={`rounded-xl px-4 py-2 text-xs font-semibold min-h-[38px] whitespace-nowrap ${
                customerMode === 'new' ? 'btn-3d-primary' : 'btn-3d-secondary'
              }`}
            >
              Add New Customer
            </button>
          </div>

          {customerMode === 'existing' ? (
            <div className="space-y-4">
              <div>
                <label htmlFor="reg-cmp-cust" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Select Party / Customer *
                </label>
                <select
                  id="reg-cmp-cust"
                  value={selectedCustomerId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setSelectedCustomerId(id);
                    const c = customers.find((x) => x.id === id);
                    setSelectedOutletId(c?.outlets[0]?.id || '');
                  }}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm min-h-[44px]"
                >
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.phone})
                    </option>
                  ))}
                </select>
              </div>

              {currentCustomer && (
                <div>
                  <label htmlFor="reg-cmp-outlet" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Select Outlet *
                  </label>
                  <select
                    id="reg-cmp-outlet"
                    value={selectedOutletId}
                    onChange={(e) => setSelectedOutletId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm min-h-[44px]"
                  >
                    {currentCustomer.outlets.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name} — {o.address}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="nc-name" className="block text-xs font-medium mb-1">Party / Company Name *</label>
                <input id="nc-name" required value={newName} onChange={(e) => setNewName(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]" />
              </div>
              <div>
                <label htmlFor="nc-contact" className="block text-xs font-medium mb-1">Contact Person *</label>
                <input id="nc-contact" required value={newContact} onChange={(e) => setNewContact(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]" />
              </div>
              <div>
                <label htmlFor="nc-phone" className="block text-xs font-medium mb-1">Mobile Number *</label>
                <input id="nc-phone" required value={newPhone} onChange={(e) => setNewPhone(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]" />
              </div>
              <div>
                <label htmlFor="nc-email" className="block text-xs font-medium mb-1">Email Address *</label>
                <input id="nc-email" type="email" required value={newEmail} onChange={(e) => setNewEmail(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]" />
              </div>
              <div>
                <label htmlFor="nc-outlet" className="block text-xs font-medium mb-1">Outlet Name</label>
                <input id="nc-outlet" value={newOutletName} onChange={(e) => setNewOutletName(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]" />
              </div>
              <div>
                <label htmlFor="nc-address" className="block text-xs font-medium mb-1">Outlet Address *</label>
                <input id="nc-address" required value={newOutletAddress} onChange={(e) => setNewOutletAddress(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]" />
              </div>
            </div>
          )}

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={submitting}
              className="btn-3d-primary rounded-lg px-5 py-2.5 text-sm font-semibold min-h-[44px] inline-flex items-center gap-2"
            >
              Continue to Step 2
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </form>
      ) : (
        <form
          onSubmit={handleRegisterSubmit}
          className="milk-card rounded-2xl p-6 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 dark:border-slate-800 pb-4 text-sm">
            <div>
              <span className="text-slate-500">Customer:</span>{' '}
              <span className="font-semibold text-slate-900 dark:text-white">{currentCustomer?.name}</span>
            </div>
            <div className="text-xs font-mono">
              Auto Warranty Check: <WarrantyText status={previewWarranty} />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={customerDevices.length === 0}
              onClick={() => setDeviceMode('existing')}
              className={`rounded-xl px-4 py-2 text-xs font-semibold min-h-[38px] whitespace-nowrap ${
                deviceMode === 'existing' ? 'btn-3d-primary' : 'btn-3d-secondary'
              }`}
            >
              Linked Equipment ({customerDevices.length})
            </button>
            <button
              type="button"
              onClick={() => setDeviceMode('new')}
              className={`rounded-xl px-4 py-2 text-xs font-semibold min-h-[38px] whitespace-nowrap ${
                deviceMode === 'new' ? 'btn-3d-primary' : 'btn-3d-secondary'
              }`}
            >
              Register Equipment Inline
            </button>
          </div>

          {deviceMode === 'existing' ? (
            <div>
              <label htmlFor="reg-cmp-device" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Product / Equipment *
              </label>
              <select
                id="reg-cmp-device"
                value={selectedDeviceId}
                onChange={(e) => setSelectedDeviceId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm min-h-[44px]"
              >
                {customerDevices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.productName} ({d.model}) — S/N {d.serialNo}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 gap-3.5">
              <div>
                <label htmlFor="nd-prod" className="block text-xs font-medium mb-1">Product Name *</label>
                <input id="nd-prod" required placeholder="e.g. Bakery Deck Oven 4-Tray" value={newProdName} onChange={(e) => setNewProdName(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]" />
              </div>
              <div>
                <label htmlFor="nd-model" className="block text-xs font-medium mb-1">Model</label>
                <input id="nd-model" placeholder="e.g. Prestair BakePro" value={newModel} onChange={(e) => setNewModel(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]" />
              </div>
              <div>
                <label htmlFor="nd-serial" className="block text-xs font-medium mb-1">Serial Number *</label>
                <input id="nd-serial" required placeholder="PS-2612-XXXX" value={newSerial} onChange={(e) => setNewSerial(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]" />
              </div>
              <div>
                <label htmlFor="nd-wend" className="block text-xs font-medium mb-1">Warranty Expiry Date *</label>
                <input id="nd-wend" type="date" required value={newWarrantyEnd} onChange={(e) => setNewWarrantyEnd(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]" />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="nd-inv" className="block text-xs font-medium mb-1">Invoice Number</label>
                <input id="nd-inv" placeholder="e.g. 1709" value={newInvoiceNo} onChange={(e) => setNewInvoiceNo(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]" />
              </div>
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="reg-cmp-type" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Complaint Type *
              </label>
              <select
                id="reg-cmp-type"
                value={type}
                onChange={(e) => setType(e.target.value as ComplaintType)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm min-h-[44px]"
              >
                {COMPLAINT_TYPES.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="reg-cmp-priority" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Priority
              </label>
              <select
                id="reg-cmp-priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value as PriorityLevel)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm min-h-[44px]"
              >
                {(['Low', 'Medium', 'High', 'Critical'] as PriorityLevel[]).map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="reg-cmp-summary" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Short Issue Title (Tracker Column)
            </label>
            <input
              id="reg-cmp-summary"
              placeholder="e.g. DISPLAY COOLING ISSUE / ROTARY SWITCH SHORT"
              value={issueSummary}
              onChange={(e) => setIssueSummary(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm min-h-[44px]"
            />
          </div>

          <div>
            <label htmlFor="reg-cmp-desc" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Detailed Description *
            </label>
            <textarea
              id="reg-cmp-desc"
              required
              rows={4}
              placeholder="Describe the reported failure, symptoms, or site observations..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm"
            />
          </div>

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="btn-3d-secondary rounded-lg px-4 py-2.5 text-sm font-semibold min-h-[44px] inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="h-4 w-4" />
              Back
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="btn-3d-primary rounded-lg px-5 py-2.5 text-sm font-semibold min-h-[44px] inline-flex items-center gap-2"
            >
              <CheckCircle2 className="h-4 w-4" />
              {submitting ? 'Registering...' : 'Register Complaint'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
