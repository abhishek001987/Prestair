import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import type {
  Attachment,
  AuditLog,
  Complaint,
  Customer,
  Device,
  EnrichedComplaint,
  Feedback,
  NotificationRecord,
  Outlet,
  Payment,
  Quotation,
  Resolution,
  ServiceBookEntry,
  StaffUser,
  SystemSettings,
  Visit,
} from '../src/types/cms.ts';
import {
  computeAgeDays,
  getResolutionUpdateLabel,
  isSlaBreached,
} from '../src/lib/workflow.ts';

export interface StoredStaffUser extends StaffUser {
  passwordHash: string;
}

export interface StoredCustomer extends Customer {
  passwordHash: string;
}

export interface CmsDatabase {
  staffUsers: StoredStaffUser[];
  customers: StoredCustomer[];
  outlets: Outlet[];
  devices: Device[];
  complaints: Complaint[];
  visits: Visit[];
  quotations: Quotation[];
  resolutions: Resolution[];
  payments: Payment[];
  attachments: Attachment[];
  serviceBookEntries: ServiceBookEntry[];
  notifications: NotificationRecord[];
  auditLogs: AuditLog[];
  feedbacks: Feedback[];
  settings: SystemSettings;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'cms-store.json');

function buildEmptyDatabase(): CmsDatabase {
  const initialAdminPass = process.env.ADMIN_INITIAL_PASSWORD?.trim() || 'Prestair@2026';
  const adminHash = bcrypt.hashSync(initialAdminPass, 10);

  const staffUsers: StoredStaffUser[] = [
    {
      id: 'stf-admin',
      name: 'Prestair Admin',
      email: 'abhishek699924.3@gmail.com',
      role: 'admin',
      phone: '+91-98110-01001',
      active: true,
      passwordHash: adminHash,
      createdAt: new Date().toISOString(),
    },
  ];

  const settings: SystemSettings = {
    companyName: 'Prestair System LLP',
    companyAddress: 'Plot 42, Sector 59 Industrial Estate, Faridabad / Delhi NCR, India',
    companyPhone: '+91-98110-01001',
    companyEmail: 'service@prestairsystem.com',
    gstNo: '06AABCP4819K1Z5',
    complaintNoFormat: 'PS-YYMM-####',
    slaThresholdDays: 7,
    notificationTemplates: {
      complaintRegistered:
        'Dear {{customer}}, your complaint {{complaintNo}} for {{device}} is registered with Prestair System LLP.',
      technicianAssigned:
        'Technician {{technician}} (Phone: {{technicianPhone}}) has been assigned to complaint {{complaintNo}}.',
      visitScheduled:
        'Service visit for {{complaintNo}} is scheduled on {{visitDate}} with {{technician}} (Call: {{technicianPhone}}).',
      complaintResolved:
        'Complaint {{complaintNo}} has been marked Resolved. Please confirm resolution in your customer portal.',
      slaBreachManager:
        'SLA Escalation: Complaint {{complaintNo}} ({{party}}) has been pending for {{ageDays}} days.',
    },
  };

  return {
    staffUsers,
    customers: [],
    outlets: [],
    devices: [],
    complaints: [],
    visits: [],
    quotations: [],
    resolutions: [],
    payments: [],
    attachments: [],
    serviceBookEntries: [],
    notifications: [],
    auditLogs: [],
    feedbacks: [],
    settings,
  };
}

let cachedDb: CmsDatabase | null = null;

export function getDb(): CmsDatabase {
  if (cachedDb) return cachedDb;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (fs.existsSync(STORE_PATH)) {
    try {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      cachedDb = JSON.parse(raw) as CmsDatabase;
      return cachedDb;
    } catch (err) {
      console.error('Failed to read existing store, initializing empty database:', err);
    }
  }
  cachedDb = buildEmptyDatabase();
  saveDb();
  return cachedDb;
}

export function saveDb(): void {
  if (!cachedDb) return;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(cachedDb, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

export function enrichComplaint(db: CmsDatabase, complaint: Complaint): EnrichedComplaint {
  const customer = db.customers.find((c) => c.id === complaint.customerId);
  const outlet = db.outlets.find((o) => o.id === complaint.outletId);
  const device = db.devices.find((d) => d.id === complaint.deviceId);
  const quotation = db.quotations.find((q) => q.complaintId === complaint.id);
  const assignedStaff = complaint.assignedTechnicianId
    ? db.staffUsers.find((s) => s.id === complaint.assignedTechnicianId)
    : undefined;

  const visits = db.visits
    .filter((v) => v.complaintId === complaint.id)
    .map((v) => {
      if (v.technicianPhone) return v;
      const tech = db.staffUsers.find((s) => s.id === v.technicianId);
      return tech?.phone ? { ...v, technicianPhone: tech.phone } : v;
    })
    .sort((a, b) => a.visitNo - b.visitNo);

  const resolution = db.resolutions.find((r) => r.complaintId === complaint.id);
  const serviceBookEntry = db.serviceBookEntries.find((s) => s.complaintId === complaint.id);
  const payments = db.payments.filter((p) => p.complaintId === complaint.id);
  const attachments = db.attachments.filter((a) => a.complaintId === complaint.id);
  const feedback = db.feedbacks.find((f) => f.complaintId === complaint.id);

  const safeCustomer = customer
    ? (({ passwordHash: _pw, ...rest }) => rest)(customer)
    : undefined;

  const ageDays = computeAgeDays(complaint.createdAt);
  const slaBreached = isSlaBreached(complaint, db.settings.slaThresholdDays);
  const resolutionUpdateLabel = getResolutionUpdateLabel(complaint.status, visits.length);

  return {
    ...complaint,
    assignedTechnicianPhone: complaint.assignedTechnicianPhone || assignedStaff?.phone || '',
    customer: safeCustomer,
    outlet,
    device,
    quotation,
    visits,
    resolution,
    serviceBookEntry,
    payments,
    attachments,
    feedback,
    ageDays,
    slaBreached,
    resolutionUpdateLabel,
  };
}

export function sanitizeStaffUser(user: StoredStaffUser): StaffUser {
  const { passwordHash: _pw, ...rest } = user;
  return rest;
}

export function sanitizeCustomer(customer: StoredCustomer): Customer {
  const { passwordHash: _pw, ...rest } = customer;
  return rest;
}
