import type {
  Complaint,
  ComplaintStatus,
  Device,
  Quotation,
  Resolution,
  ServiceBookEntry,
  UserRole,
  WarrantyStatus,
} from '../types/cms';

export const WORKFLOW_STAGES: ComplaintStatus[] = [
  'New',
  'Warranty Verified',
  'Quotation Pending',
  'Quotation Submitted',
  'Approved',
  'Technician Assigned',
  'Visit Scheduled',
  'Visit Done',
  'Resolved',
  'Closed',
];

export const COMPLAINT_TYPES = [
  'Equipment not working',
  'Cooling issue',
  'Electrical issue',
  'Glass-Physical damage',
  'Other',
] as const;

export const ALLOWED_TRANSITIONS: Record<ComplaintStatus, ComplaintStatus[]> = {
  New: ['Warranty Verified', 'Cancelled'],
  'Warranty Verified': ['Quotation Pending', 'Technician Assigned', 'Cancelled'],
  'Quotation Pending': ['Quotation Submitted', 'Cancelled'],
  'Quotation Submitted': ['Approved', 'Rejected', 'Cancelled'],
  Approved: ['Technician Assigned', 'Cancelled'],
  Rejected: ['Quotation Submitted', 'Closed', 'Cancelled'],
  'Technician Assigned': ['Visit Scheduled', 'Visit Done', 'Cancelled'],
  'Visit Scheduled': ['Visit Done', 'Technician Assigned', 'Cancelled'],
  'Visit Done': ['Visit Scheduled', 'Resolved', 'Quotation Pending'],
  Resolved: ['Closed', 'Reopened'],
  Closed: ['Reopened'],
  Reopened: ['Warranty Verified', 'Technician Assigned', 'Visit Scheduled', 'Resolved'],
  Cancelled: [],
};

export function generateComplaintNumber(
  date: Date,
  existingNumbers: string[],
  format = 'PS-YYMM-####'
): string {
  const yy = String(date.getFullYear()).slice(-2);
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const prefix = format.replace('YYMM', `${yy}${mm}`).replace(/#+$/, '');
  const seqWidth = (format.match(/#+/)?.[0] || '####').length;

  let maxSeq = 0;
  for (const num of existingNumbers) {
    if (num.startsWith(prefix)) {
      const tail = num.slice(prefix.length);
      const parsed = Number.parseInt(tail, 10);
      if (!Number.isNaN(parsed) && parsed > maxSeq) {
        maxSeq = parsed;
      }
    }
  }

  return `${prefix}${String(maxSeq + 1).padStart(seqWidth, '0')}`;
}

export function computeWarrantyStatus(
  warrantyEnd: string,
  referenceDate: Date = new Date()
): WarrantyStatus {
  if (!warrantyEnd) return 'Out of Warranty';
  const end = new Date(warrantyEnd);
  if (Number.isNaN(end.getTime())) return 'Out of Warranty';
  // Compare end-of-day UTC against reference date
  const endDay = new Date(end.getFullYear(), end.getMonth(), end.getDate(), 23, 59, 59);
  return endDay.getTime() >= referenceDate.getTime() ? 'In Warranty' : 'Out of Warranty';
}

export function canAssignTechnician(
  complaint: Pick<Complaint, 'warrantyStatus' | 'status'>,
  quotation?: Pick<Quotation, 'submitted' | 'customerApproval' | 'amount'>
): { allowed: boolean; reason?: string } {
  if (complaint.status === 'Closed' || complaint.status === 'Cancelled') {
    return { allowed: false, reason: `Cannot assign technician when complaint is ${complaint.status}.` };
  }
  if (complaint.warrantyStatus === 'Out of Warranty') {
    if (!quotation || !quotation.submitted) {
      return {
        allowed: false,
        reason: 'Out-of-Warranty complaint requires a submitted quotation before technician assignment.',
      };
    }
    if (quotation.customerApproval !== 'Approved') {
      return {
        allowed: false,
        reason: `Out-of-Warranty quotation must be Approved by customer before technician assignment (currently: ${quotation.customerApproval}).`,
      };
    }
  }
  return { allowed: true };
}

export interface ClosureReadiness {
  canClose: boolean;
  missing: string[];
}

export function evaluateClosureReadiness(params: {
  resolution?: Resolution;
  serviceBookEntry?: ServiceBookEntry;
  device?: Device;
  hasSignedReportAttachment?: boolean;
}): ClosureReadiness {
  const missing: string[] = [];
  const { resolution, serviceBookEntry, device, hasSignedReportAttachment } = params;

  if (!resolution || !resolution.problemIdentified.trim() || !resolution.resolutionDone.trim()) {
    missing.push('Resolution details (problem identified & resolution done)');
  }
  if (!resolution || !resolution.customerConfirmation) {
    missing.push('Customer confirmation');
  }
  const serial = serviceBookEntry?.serialNo?.trim() || device?.serialNo?.trim() || '';
  if (!serial) {
    missing.push('Equipment serial number');
  }
  if (!serviceBookEntry || !serviceBookEntry.bookNo.trim() || !serviceBookEntry.entryDate.trim()) {
    missing.push('Service book entry (book no & entry date)');
  }
  const hasSigned = Boolean(serviceBookEntry?.signedReportUrl?.trim()) || Boolean(hasSignedReportAttachment);
  if (!hasSigned) {
    missing.push('Signed service report upload');
  }

  return {
    canClose: missing.length === 0,
    missing,
  };
}

export function validateStatusTransition(params: {
  complaint: Complaint;
  nextStatus: ComplaintStatus;
  quotation?: Quotation;
  resolution?: Resolution;
  serviceBookEntry?: ServiceBookEntry;
  device?: Device;
  hasSignedReportAttachment?: boolean;
  reopenReason?: string;
}): { valid: boolean; error?: string } {
  const { complaint, nextStatus, quotation, resolution, serviceBookEntry, device, hasSignedReportAttachment, reopenReason } = params;

  if (complaint.status === nextStatus) {
    return { valid: true };
  }

  const allowed = ALLOWED_TRANSITIONS[complaint.status] || [];
  if (!allowed.includes(nextStatus)) {
    return {
      valid: false,
      error: `Invalid status transition from "${complaint.status}" to "${nextStatus}".`,
    };
  }

  if (nextStatus === 'Technician Assigned' || nextStatus === 'Visit Scheduled') {
    const gate = canAssignTechnician(complaint, quotation);
    if (!gate.allowed) {
      return { valid: false, error: gate.reason };
    }
  }

  if (nextStatus === 'Closed') {
    const closure = evaluateClosureReadiness({
      resolution,
      serviceBookEntry,
      device,
      hasSignedReportAttachment,
    });
    if (!closure.canClose) {
      return {
        valid: false,
        error: `Cannot close complaint. Missing: ${closure.missing.join(', ')}.`,
      };
    }
  }

  if (nextStatus === 'Reopened') {
    if (!reopenReason || reopenReason.trim().length < 5) {
      return {
        valid: false,
        error: 'A clear reason (at least 5 characters) is required to reopen a complaint.',
      };
    }
  }

  return { valid: true };
}

export function computeAgeDays(createdAt: string, now: Date = new Date()): number {
  const start = new Date(createdAt);
  if (Number.isNaN(start.getTime())) return 0;
  const diffMs = Math.max(0, now.getTime() - start.getTime());
  return Math.floor(diffMs / (1000 * 60 * 60 * 24));
}

export type AgeingBucket = '0-3' | '4-7' | '8-15' | '16-30' | '30+';

export function getAgeingBucket(ageDays: number): AgeingBucket {
  if (ageDays <= 3) return '0-3';
  if (ageDays <= 7) return '4-7';
  if (ageDays <= 15) return '8-15';
  if (ageDays <= 30) return '16-30';
  return '30+';
}

export function isSlaBreached(
  complaint: Pick<Complaint, 'status' | 'createdAt'>,
  slaThresholdDays: number,
  now: Date = new Date()
): boolean {
  if (complaint.status === 'Resolved' || complaint.status === 'Closed' || complaint.status === 'Cancelled') {
    return false;
  }
  return computeAgeDays(complaint.createdAt, now) > slaThresholdDays;
}

export function getResolutionUpdateLabel(
  status: ComplaintStatus,
  visitsCount: number
): 'Resolved' | 'Not Visited' | 'Not Resolved' | 'Pending' {
  if (status === 'Resolved' || status === 'Closed') return 'Resolved';
  if (status === 'Reopened') return 'Not Resolved';
  if (visitsCount === 0 && (status === 'Technician Assigned' || status === 'Visit Scheduled')) {
    return 'Not Visited';
  }
  if (status === 'Visit Done') return 'Not Resolved';
  return 'Pending';
}

export type PermissionAction =
  | 'view_staff_portal'
  | 'register_complaint'
  | 'edit_complaint'
  | 'manage_quotations'
  | 'assign_technician'
  | 'log_visit'
  | 'edit_resolution'
  | 'edit_service_book'
  | 'manage_payments'
  | 'manage_customers_devices'
  | 'view_reports'
  | 'manage_staff'
  | 'manage_settings'
  | 'view_audit_log';

const ROLE_PERMISSIONS: Record<UserRole, PermissionAction[]> = {
  admin: [
    'view_staff_portal',
    'register_complaint',
    'edit_complaint',
    'manage_quotations',
    'assign_technician',
    'log_visit',
    'edit_resolution',
    'edit_service_book',
    'manage_payments',
    'manage_customers_devices',
    'view_reports',
    'manage_staff',
    'manage_settings',
    'view_audit_log',
  ],
  executive: [
    'view_staff_portal',
    'register_complaint',
    'edit_complaint',
    'manage_quotations',
    'manage_payments',
    'manage_customers_devices',
    'view_reports',
    'view_audit_log',
  ],
  manager: [
    'view_staff_portal',
    'register_complaint',
    'edit_complaint',
    'manage_quotations',
    'assign_technician',
    'log_visit',
    'edit_resolution',
    'edit_service_book',
    'manage_payments',
    'manage_customers_devices',
    'view_reports',
    'view_audit_log',
  ],
  technician: [
    'view_staff_portal',
    'log_visit',
    'edit_resolution',
    'edit_service_book',
  ],
  management: [
    'view_staff_portal',
    'view_reports',
    'view_audit_log',
  ],
  customer: [],
};

export function hasPermission(role: UserRole, action: PermissionAction): boolean {
  return ROLE_PERMISSIONS[role]?.includes(action) ?? false;
}

export function formatIndianCurrency(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount || 0);
}

export function formatShortDate(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function formatExcelDate(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const day = d.getDate();
  const month = d.getMonth() + 1;
  const yr = String(d.getFullYear()).slice(-2);
  const weekday = d.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase();
  return `${day}.${month}.${yr} ${weekday}`;
}
