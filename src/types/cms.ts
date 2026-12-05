export type StaffRole =
  | 'admin'
  | 'executive'
  | 'manager'
  | 'technician'
  | 'management';

export type UserRole = StaffRole | 'customer';

export type ComplaintStatus =
  | 'New'
  | 'Warranty Verified'
  | 'Quotation Pending'
  | 'Quotation Submitted'
  | 'Approved'
  | 'Rejected'
  | 'Technician Assigned'
  | 'Visit Scheduled'
  | 'Visit Done'
  | 'Resolved'
  | 'Closed'
  | 'Reopened'
  | 'Cancelled';

export type ComplaintType =
  | 'Equipment not working'
  | 'Cooling issue'
  | 'Electrical issue'
  | 'Glass-Physical damage'
  | 'Other';

export type WarrantyStatus = 'In Warranty' | 'Out of Warranty';
export type PriorityLevel = 'Low' | 'Medium' | 'High' | 'Critical';
export type QuotationApprovalStatus = 'Pending' | 'Approved' | 'Rejected';
export type PaymentStatus = 'Pending' | 'Partial' | 'Received';
export type PaymentMode = 'UPI' | 'NEFT' | 'RTGS' | 'Cash' | 'Cheque' | 'Card';
export type ReasonPending = 'Parts required' | 'Customer unavailable' | 'Other' | '';

export interface StaffUser {
  id: string;
  name: string;
  email: string;
  role: StaffRole;
  phone?: string;
  active: boolean;
  createdAt: string;
}

export interface Outlet {
  id: string;
  customerId: string;
  ownerUid?: string;
  ownerEmail?: string;
  name: string;
  address: string;
  city?: string;
}

export interface Customer {
  id: string;
  ownerUid?: string;
  ownerEmail?: string;
  name: string;
  contactPerson: string;
  phone: string;
  email: string;
  googleId?: string;
  passwordConfigured: boolean;
  createdAt: string;
}

export interface Device {
  id: string;
  customerId: string;
  ownerUid?: string;
  ownerEmail?: string;
  outletId: string;
  productName: string;
  itemCode: string;
  model: string;
  serialNo: string;
  invoiceNo: string;
  invoiceDate: string;
  purchaseDate: string;
  warrantyStart: string;
  warrantyEnd: string;
  warrantyNote?: string;
  serviceBookNo: string;
  specs?: string;
}

export interface Visit {
  id: string;
  complaintId: string;
  ownerUid?: string;
  ownerEmail?: string;
  visitNo: number;
  date: string;
  technicianId: string;
  technicianName: string;
  technicianPhone?: string;
  completed: boolean;
  resolved: boolean;
  nextVisitDate: string;
  reasonPending: ReasonPending;
  notes: string;
  createdAt: string;
}

export interface Quotation {
  id: string;
  complaintId: string;
  quotationNo: string;
  amount: number;
  date: string;
  required: boolean;
  submitted: boolean;
  status: 'Pending' | 'Submitted' | 'Approved' | 'Rejected';
  customerApproval: QuotationApprovalStatus;
  serviceChargesNote: string;
  updatedAt: string;
}

export interface Resolution {
  id: string;
  complaintId: string;
  problemIdentified: string;
  resolutionDone: string;
  partsReplaced: string;
  visitedBy: string;
  dateResolved: string;
  customerConfirmation: boolean;
  remarks: string;
  updatedAt: string;
}

export interface Payment {
  id: string;
  complaintId: string;
  quotationId?: string;
  amount: number;
  status: PaymentStatus;
  receivedAt: string;
  mode: PaymentMode | '';
  referenceNo?: string;
  notes?: string;
}

export interface Attachment {
  id: string;
  complaintId: string;
  ownerUid?: string;
  ownerEmail?: string;
  visitId?: string;
  fileUrl: string;
  fileName: string;
  fileType: 'photo' | 'video' | 'audio' | 'service_report' | 'signed_report';
  mimeType: string;
  sizeBytes: number;
  chunkCount?: number;
  uploadedBy: string;
  uploadedAt: string;
}

export interface ServiceBookEntry {
  id: string;
  complaintId: string;
  serialNo: string;
  bookNo: string;
  sNo: string;
  entryDate: string;
  reportUrl: string;
  signedReportUrl: string;
}

export interface NotificationRecord {
  id: string;
  userId: string;
  recipient: string;
  channel: 'WhatsApp' | 'Email';
  template: string;
  message: string;
  status: 'Sent' | 'Queued' | 'Logged';
  sentAt: string;
  complaintNo?: string;
}

export interface AuditLog {
  id: string;
  userId: string;
  userName: string;
  userRole: UserRole;
  action: string;
  entity: string;
  entityId: string;
  details: string;
  timestamp: string;
}

export interface Feedback {
  id: string;
  complaintId: string;
  rating: number;
  comment: string;
  createdAt: string;
}

export interface Complaint {
  id: string;
  complaintNo: string;
  customerId: string;
  ownerUid?: string;
  ownerEmail?: string;
  outletId: string;
  deviceId: string;
  type: ComplaintType;
  issueSummary: string;
  description: string;
  status: ComplaintStatus;
  warrantyStatus: WarrantyStatus;
  priority: PriorityLevel;
  assignedTechnicianId?: string;
  assignedTechnicianName?: string;
  assignedTechnicianPhone?: string;
  reopenReason?: string;
  escalated: boolean;
  createdAt: string;
  updatedAt: string;
  resolvedAt?: string;
  closedAt?: string;
}

export interface EnrichedComplaint extends Complaint {
  customer?: Customer;
  outlet?: Outlet;
  device?: Device;
  quotation?: Quotation;
  visits: Visit[];
  resolution?: Resolution;
  serviceBookEntry?: ServiceBookEntry;
  payments: Payment[];
  attachments: Attachment[];
  feedback?: Feedback;
  ageDays: number;
  slaBreached: boolean;
  resolutionUpdateLabel: 'Resolved' | 'Not Visited' | 'Not Resolved' | 'Pending';
}

export interface SystemSettings {
  companyName: string;
  companyAddress: string;
  companyPhone: string;
  companyEmail: string;
  gstNo: string;
  complaintNoFormat: string;
  slaThresholdDays: number;
  notificationTemplates: {
    complaintRegistered: string;
    technicianAssigned: string;
    visitScheduled: string;
    complaintResolved: string;
    slaBreachManager: string;
  };
}

export interface AuthSessionUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  portal: 'customer' | 'staff';
  customerId?: string;
  needsPasswordSetup?: boolean;
}
