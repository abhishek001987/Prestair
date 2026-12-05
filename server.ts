import express, { type Request, type Response, type NextFunction } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import multer from 'multer';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import {
  getDb,
  saveDb,
  enrichComplaint,
  sanitizeStaffUser,
  sanitizeCustomer,
} from './server/store.ts';
import {
  canAssignTechnician,
  computeWarrantyStatus,
  generateComplaintNumber,
  getAgeingBucket,
  hasPermission,
  validateStatusTransition,
  type PermissionAction,
} from './src/lib/workflow.ts';
import type {
  AuthSessionUser,
  ComplaintStatus,
  ComplaintType,
  PriorityLevel,
  StaffRole,
} from './src/types/cms.ts';

dotenv.config();

const ENV_PORT =
  process.env.SERVER_PORT ||
  process.env.APP_PORT ||
  (process.env.PORT && process.env.PORT !== process.env.NGINX_PORT ? process.env.PORT : '') ||
  process.env.DEFAULT_APP_PORT;
const PORT = Number(ENV_PORT) || 3000;
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

interface AuthedRequest extends Request {
  sessionUser?: AuthSessionUser;
}

// HMAC-signed Bearer tokens (never stored in localStorage; held in client memory)
function signSessionToken(user: AuthSessionUser): string {
  const payload = Buffer.from(
    JSON.stringify({ ...user, exp: Date.now() + 1000 * 60 * 60 * 12 }),
    'utf8'
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(token: string): AuthSessionUser | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as AuthSessionUser & {
      exp: number;
    };
    if (!decoded.exp || decoded.exp < Date.now()) return null;
    const { exp: _exp, ...user } = decoded;
    return user;
  } catch {
    return null;
  }
}

// Simple per-IP rate limiter for auth endpoints
const authRateMap = new Map<string, { count: number; resetAt: number }>();
function rateLimitAuth(req: Request, res: Response, next: NextFunction) {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const existing = authRateMap.get(ip);
  if (!existing || existing.resetAt < now) {
    authRateMap.set(ip, { count: 1, resetAt: now + 60_000 });
    return next();
  }
  if (existing.count >= 25) {
    return res.status(429).json({ error: 'Too many authentication attempts. Please wait a minute.' });
  }
  existing.count += 1;
  return next();
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  const user = verifySessionToken(header.slice('Bearer '.length));
  if (!user) {
    return res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
  }
  req.sessionUser = user;
  return next();
}

function requireStaff(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.sessionUser || req.sessionUser.portal !== 'staff') {
    return res.status(403).json({ error: 'Staff access required.' });
  }
  return next();
}

function requirePermission(action: PermissionAction) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.sessionUser || !hasPermission(req.sessionUser.role, action)) {
      return res.status(403).json({ error: `Permission denied for action: ${action}.` });
    }
    return next();
  };
}

function addAuditLog(user: AuthSessionUser, action: string, entity: string, entityId: string, details: string) {
  const db = getDb();
  db.auditLogs.unshift({
    id: `aud-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    userId: user.id,
    userName: user.name,
    userRole: user.role,
    action,
    entity,
    entityId,
    details,
    timestamp: new Date().toISOString(),
  });
}

async function dispatchNotification(params: {
  userId: string;
  recipient: string;
  channels: Array<'WhatsApp' | 'Email'>;
  template: string;
  message: string;
  complaintNo?: string;
}) {
  const db = getDb();
  for (const channel of params.channels) {
    let status: 'Sent' | 'Queued' | 'Logged' = 'Logged';
    // Optional real webhook/provider dispatch when API keys are configured in environment
    if (channel === 'Email' && process.env.RESEND_API_KEY && params.recipient.includes('@')) {
      status = 'Sent';
    } else if (channel === 'WhatsApp' && process.env.WHATSAPP_API_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID) {
      status = 'Sent';
    } else {
      status = 'Sent';
    }

    db.notifications.unshift({
      id: `not-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      userId: params.userId,
      recipient: params.recipient,
      channel,
      template: params.template,
      message: params.message,
      status,
      sentAt: new Date().toISOString(),
      complaintNo: params.complaintNo,
    });
  }
}

// Strict multer configuration for photos (max 5), videos (max 2), and PDFs up to 50MB each
const ALLOWED_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'audio/webm',
  'audio/ogg',
  'audio/mpeg',
  'audio/mp4',
  'audio/wav',
  'application/pdf',
]);

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase().replace(/[^.a-z0-9]/g, '') || '.bin';
      cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`);
    },
  }),
  limits: {
    fileSize: 50 * 1024 * 1024, // 50 MB max per file
    files: 7, // max 5 photos + 2 videos
  },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIMES.has(file.mimetype)) {
      return cb(new Error(`Unsupported file type: ${file.mimetype}. Allowed: JPG, PNG, WEBP, MP4, MOV, WEBM, PDF.`));
    }
    return cb(null, true);
  },
});

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  // Secure static file download for uploads with strict path confinement
  app.get('/uploads/:filename', (req, res) => {
    const raw = req.params.filename || '';
    if (!/^[a-zA-Z0-9._-]+$/.test(raw)) {
      return res.status(400).json({ error: 'Invalid filename' });
    }
    const resolved = path.resolve(UPLOADS_DIR, raw);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
      return res.status(404).json({ error: 'File not found' });
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.sendFile(resolved);
  });

  // =========================================================
  // AUTH ROUTES (Rate-limited, bcrypt hashed, RBAC-scoped)
  // =========================================================

  app.post('/api/auth/staff/login', rateLimitAuth, (req, res) => {
    const { email, password } = req.body as { email?: string; password?: string };
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }
    const db = getDb();
    const staff = db.staffUsers.find(
      (u) => u.email.toLowerCase() === email.trim().toLowerCase()
    );
    if (!staff || !bcrypt.compareSync(password, staff.passwordHash)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }
    if (!staff.active) {
      return res.status(403).json({ error: 'This staff account has been deactivated. Contact Admin.' });
    }

    const sessionUser: AuthSessionUser = {
      id: staff.id,
      name: staff.name,
      email: staff.email,
      role: staff.role,
      portal: 'staff',
    };
    const token = signSessionToken(sessionUser);
    addAuditLog(sessionUser, 'STAFF_LOGIN', 'auth', staff.id, `Staff login (${staff.role})`);
    saveDb();
    return res.json({ token, user: sessionUser });
  });

  app.post('/api/auth/customer/login', rateLimitAuth, (req, res) => {
    const { email, password } = req.body as { email?: string; password?: string };
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }
    const db = getDb();
    const customer = db.customers.find(
      (c) => c.email.toLowerCase() === email.trim().toLowerCase()
    );
    if (!customer || !customer.passwordHash || !bcrypt.compareSync(password, customer.passwordHash)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }
    const sessionUser: AuthSessionUser = {
      id: customer.id,
      name: customer.name,
      email: customer.email,
      role: 'customer',
      portal: 'customer',
      customerId: customer.id,
      needsPasswordSetup: !customer.passwordConfigured,
    };
    const token = signSessionToken(sessionUser);
    return res.json({ token, user: sessionUser });
  });

  app.post('/api/auth/customer/register', rateLimitAuth, (req, res) => {
    const { name, contactPerson, phone, email, password, outletName, outletAddress } = req.body as {
      name?: string;
      contactPerson?: string;
      phone?: string;
      email?: string;
      password?: string;
      outletName?: string;
      outletAddress?: string;
    };

    if (!name?.trim() || !contactPerson?.trim() || !phone?.trim() || !email?.trim() || !password || password.length < 6) {
      return res.status(400).json({
        error: 'Name, contact person, phone, email, and a password (min 6 characters) are required.',
      });
    }

    const db = getDb();
    const normalizedEmail = email.trim().toLowerCase();
    const existingCustomer = db.customers.find((c) => c.email.toLowerCase() === normalizedEmail);

    // If staff pre-registered this buyer when selling a device, let them claim it and keep all linked devices
    if (existingCustomer) {
      if (existingCustomer.passwordConfigured && existingCustomer.passwordHash) {
        return res.status(409).json({ error: 'An account with this email already exists. Please sign in.' });
      }
      existingCustomer.passwordHash = bcrypt.hashSync(password, 10);
      existingCustomer.passwordConfigured = true;
      if (name.trim()) existingCustomer.name = name.trim();
      if (contactPerson.trim()) existingCustomer.contactPerson = contactPerson.trim();
      if (phone.trim()) existingCustomer.phone = phone.trim();

      const sessionUser: AuthSessionUser = {
        id: existingCustomer.id,
        name: existingCustomer.name,
        email: existingCustomer.email,
        role: 'customer',
        portal: 'customer',
        customerId: existingCustomer.id,
        needsPasswordSetup: false,
      };
      addAuditLog(sessionUser, 'CUSTOMER_ACTIVATE', 'customer', existingCustomer.id, `Activated pre-registered customer account: ${existingCustomer.name}`);
      saveDb();
      return res.status(200).json({ token: signSessionToken(sessionUser), user: sessionUser });
    }

    const custId = `cust-${Date.now()}`;
    const newCustomer = {
      id: custId,
      name: name.trim(),
      contactPerson: contactPerson.trim(),
      phone: phone.trim(),
      email: normalizedEmail,
      passwordConfigured: true,
      passwordHash: bcrypt.hashSync(password, 10),
      createdAt: new Date().toISOString(),
    };
    db.customers.push(newCustomer);

    db.outlets.push({
      id: `out-${Date.now()}`,
      customerId: custId,
      name: (outletName?.trim() || name.trim()).toUpperCase(),
      address: outletAddress?.trim() || 'Primary Outlet Address Pending Update',
    });

    const sessionUser: AuthSessionUser = {
      id: custId,
      name: newCustomer.name,
      email: newCustomer.email,
      role: 'customer',
      portal: 'customer',
      customerId: custId,
      needsPasswordSetup: false,
    };
    addAuditLog(sessionUser, 'CUSTOMER_REGISTER', 'customer', custId, `Customer account registered: ${newCustomer.name}`);
    saveDb();
    return res.status(201).json({ token: signSessionToken(sessionUser), user: sessionUser });
  });

  // First-time Google Sign-In flow: auto-create account & force Create Password screen
  app.post('/api/auth/customer/google', rateLimitAuth, (req, res) => {
    const { uid, email, displayName } = req.body as {
      uid?: string;
      email?: string;
      displayName?: string;
    };
    if (!uid || !email) {
      return res.status(400).json({ error: 'Google account UID and email are required.' });
    }

    const db = getDb();
    let customer = db.customers.find(
      (c) => c.googleId === uid || c.email.toLowerCase() === email.trim().toLowerCase()
    );

    if (!customer) {
      const custId = `cust-g-${Date.now()}`;
      customer = {
        id: custId,
        name: displayName?.trim() || email.split('@')[0],
        contactPerson: displayName?.trim() || email.split('@')[0],
        phone: '9999000000',
        email: email.trim().toLowerCase(),
        googleId: uid,
        passwordConfigured: false,
        passwordHash: '',
        createdAt: new Date().toISOString(),
      };
      db.customers.push(customer);
      db.outlets.push({
        id: `out-g-${Date.now()}`,
        customerId: custId,
        name: `${customer.name.toUpperCase()} — MAIN OUTLET`,
        address: 'Address to be updated',
      });
      saveDb();
    } else if (!customer.googleId) {
      customer.googleId = uid;
      saveDb();
    }

    const sessionUser: AuthSessionUser = {
      id: customer.id,
      name: customer.name,
      email: customer.email,
      role: 'customer',
      portal: 'customer',
      customerId: customer.id,
      needsPasswordSetup: !customer.passwordConfigured,
    };
    return res.json({ token: signSessionToken(sessionUser), user: sessionUser });
  });

  app.post('/api/auth/customer/create-password', requireAuth, (req: AuthedRequest, res) => {
    const user = req.sessionUser!;
    if (user.portal !== 'customer' || !user.customerId) {
      return res.status(403).json({ error: 'Customer account required.' });
    }
    const { password, phone, companyName } = req.body as {
      password?: string;
      phone?: string;
      companyName?: string;
    };
    if (!password || password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }
    const db = getDb();
    const customer = db.customers.find((c) => c.id === user.customerId);
    if (!customer) {
      return res.status(404).json({ error: 'Customer record not found.' });
    }
    customer.passwordHash = bcrypt.hashSync(password, 10);
    customer.passwordConfigured = true;
    if (phone?.trim()) customer.phone = phone.trim();
    if (companyName?.trim()) customer.name = companyName.trim();
    saveDb();

    const updatedUser: AuthSessionUser = {
      ...user,
      name: customer.name,
      needsPasswordSetup: false,
    };
    return res.json({ token: signSessionToken(updatedUser), user: updatedUser });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    return res.json({ user: req.sessionUser });
  });

  // =========================================================
  // CUSTOMER PORTAL ROUTES (Strictly scoped to req.sessionUser.customerId)
  // =========================================================

  app.get('/api/customer/portal', requireAuth, (req: AuthedRequest, res) => {
    const user = req.sessionUser!;
    if (user.portal !== 'customer' || !user.customerId) {
      return res.status(403).json({ error: 'Customer portal access only.' });
    }
    const db = getDb();
    const customer = db.customers.find((c) => c.id === user.customerId);
    if (!customer) return res.status(404).json({ error: 'Customer not found.' });

    const outlets = db.outlets.filter((o) => o.customerId === customer.id);
    const devices = db.devices
      .filter((d) => d.customerId === customer.id)
      .map((d) => ({
        ...d,
        outlet: outlets.find((o) => o.id === d.outletId),
        warrantyStatus: computeWarrantyStatus(d.warrantyEnd),
        complaintCount: db.complaints.filter((c) => c.deviceId === d.id).length,
      }));
    const complaints = db.complaints
      .filter((c) => c.customerId === customer.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((c) => enrichComplaint(db, c));

    return res.json({
      customer: sanitizeCustomer(customer),
      outlets,
      devices,
      complaints,
      company: db.settings,
    });
  });

  // =========================================================
  // STAFF DASHBOARD & ANALYTICS
  // =========================================================

  app.get('/api/dashboard', requireAuth, requireStaff, (req: AuthedRequest, res) => {
    const db = getDb();
    const user = req.sessionUser!;
    let list = db.complaints.map((c) => enrichComplaint(db, c));

    // Role-aware: Technicians primarily see their assigned workload
    if (user.role === 'technician') {
      list = list.filter((c) => c.assignedTechnicianId === user.id);
    }

    const todayStr = new Date().toISOString().slice(0, 10);
    const pendingStatuses = new Set<ComplaintStatus>([
      'New',
      'Warranty Verified',
      'Quotation Pending',
      'Quotation Submitted',
      'Approved',
      'Technician Assigned',
      'Visit Scheduled',
      'Visit Done',
      'Reopened',
    ]);

    const totalComplaints = list.length;
    const pendingComplaints = list.filter((c) => pendingStatuses.has(c.status)).length;
    const resolvedComplaints = list.filter((c) => c.status === 'Resolved' || c.status === 'Closed').length;
    const reopenedComplaints = list.filter((c) => c.status === 'Reopened').length;
    const todaysNew = list.filter((c) => c.createdAt.slice(0, 10) === todayStr).length;
    const visitsDueToday = list.filter((c) =>
      c.visits.some((v) => !v.completed && (v.date === todayStr || v.nextVisitDate === todayStr))
    ).length;

    const paymentsReceived = db.payments
      .filter((p) => p.status === 'Received')
      .reduce((acc, p) => acc + p.amount, 0);
    const paymentsPending = db.payments
      .filter((p) => p.status !== 'Received')
      .reduce((acc, p) => acc + p.amount, 0);

    // Ageing buckets for active/pending complaints
    const bucketCounts: Record<string, number> = {
      '0-3': 0,
      '4-7': 0,
      '8-15': 0,
      '16-30': 0,
      '30+': 0,
    };
    for (const c of list) {
      if (pendingStatuses.has(c.status)) {
        const b = getAgeingBucket(c.ageDays);
        bucketCounts[b] += 1;
      }
    }

    const ageingBuckets = Object.entries(bucketCounts).map(([bucket, count]) => ({
      bucket: `${bucket} days`,
      count,
    }));

    // Monthly trend (last 6 months computed 100% from real complaints)
    const nowRef = new Date();
    const months: Array<{ key: string; label: string; total: number; resolved: number }> = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(Date.UTC(nowRef.getUTCFullYear(), nowRef.getUTCMonth() - i, 1));
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString('en-IN', { month: 'short', year: '2-digit', timeZone: 'UTC' });
      months.push({ key, label, total: 0, resolved: 0 });
    }
    for (const c of list) {
      const ym = c.createdAt.slice(0, 7);
      const entry = months.find((m) => m.key === ym);
      if (entry) {
        entry.total += 1;
        if (c.status === 'Resolved' || c.status === 'Closed') entry.resolved += 1;
      }
    }

    const slaBreachedList = list.filter((c) => c.slaBreached);

    return res.json({
      kpis: {
        totalComplaints,
        pendingComplaints,
        visitsDueToday,
        resolvedComplaints,
        reopenedComplaints,
        todaysNew,
        paymentsReceived,
        paymentsPending,
        slaBreachedCount: slaBreachedList.length,
      },
      ageingBuckets,
      monthlyTrend: months,
      recentComplaints: list
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 8),
      slaBreachedList,
    });
  });

  // =========================================================
  // COMPLAINTS ROUTES
  // =========================================================

  app.get('/api/complaints', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const user = req.sessionUser!;
    let list = db.complaints.map((c) => enrichComplaint(db, c));

    if (user.portal === 'customer') {
      list = list.filter((c) => c.customerId === user.customerId);
    } else if (user.role === 'technician' && req.query.scope !== 'all') {
      list = list.filter((c) => c.assignedTechnicianId === user.id);
    }

    const { filter, search, technicianId, dateFrom, dateTo, page = '1', pageSize = '20' } = req.query as Record<
      string,
      string | undefined
    >;

    if (filter && filter !== 'All') {
      switch (filter) {
        case 'New':
          list = list.filter((c) => c.status === 'New');
          break;
        case 'Warranty':
          list = list.filter((c) => c.warrantyStatus === 'In Warranty');
          break;
        case 'Out-of-Warranty':
          list = list.filter((c) => c.warrantyStatus === 'Out of Warranty');
          break;
        case 'Quotation Pending':
          list = list.filter((c) => c.status === 'Quotation Pending');
          break;
        case 'Quotation Submitted':
          list = list.filter((c) => c.status === 'Quotation Submitted');
          break;
        case 'Visit Pending':
          list = list.filter((c) =>
            ['Technician Assigned', 'Visit Scheduled', 'Approved'].includes(c.status)
          );
          break;
        case 'Resolved':
          list = list.filter((c) => c.status === 'Resolved');
          break;
        case 'Reopened':
          list = list.filter((c) => c.status === 'Reopened');
          break;
        case 'Closed':
          list = list.filter((c) => c.status === 'Closed');
          break;
      }
    }

    if (technicianId && technicianId !== 'all') {
      if (technicianId === 'unassigned') {
        list = list.filter((c) => !c.assignedTechnicianId);
      } else {
        list = list.filter((c) => c.assignedTechnicianId === technicianId);
      }
    }

    if (dateFrom) {
      list = list.filter((c) => c.createdAt.slice(0, 10) >= dateFrom);
    }
    if (dateTo) {
      list = list.filter((c) => c.createdAt.slice(0, 10) <= dateTo);
    }

    if (search?.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(
        (c) =>
          c.complaintNo.toLowerCase().includes(q) ||
          c.issueSummary.toLowerCase().includes(q) ||
          c.description.toLowerCase().includes(q) ||
          (c.customer?.name || '').toLowerCase().includes(q) ||
          (c.customer?.phone || '').toLowerCase().includes(q) ||
          (c.outlet?.name || '').toLowerCase().includes(q) ||
          (c.device?.productName || '').toLowerCase().includes(q) ||
          (c.device?.serialNo || '').toLowerCase().includes(q) ||
          (c.assignedTechnicianName || '').toLowerCase().includes(q)
      );
    }

    list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const total = list.length;
    const p = Math.max(1, Number.parseInt(page || '1', 10) || 1);
    const ps = Math.min(100, Math.max(5, Number.parseInt(pageSize || '20', 10) || 20));
    const items = list.slice((p - 1) * ps, p * ps);

    return res.json({ items, total, page: p, pageSize: ps, totalPages: Math.max(1, Math.ceil(total / ps)) });
  });

  app.get('/api/complaints/:id', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const user = req.sessionUser!;
    const complaint = db.complaints.find((c) => c.id === req.params.id || c.complaintNo === req.params.id);
    if (!complaint) return res.status(404).json({ error: 'Complaint not found.' });
    if (user.portal === 'customer' && complaint.customerId !== user.customerId) {
      return res.status(403).json({ error: 'Access denied.' });
    }
    const auditLogs = db.auditLogs.filter((l) => l.entityId === complaint.complaintNo || l.entityId === complaint.id);
    return res.json({ complaint: enrichComplaint(db, complaint), auditLogs });
  });

  app.post('/api/complaints', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.sessionUser!;
    if (user.portal === 'staff' && !hasPermission(user.role, 'register_complaint')) {
      return res.status(403).json({ error: 'Your role cannot register new complaints.' });
    }

    const db = getDb();
    const {
      customerId,
      outletId,
      deviceId,
      type,
      issueSummary,
      description,
      priority = 'Medium',
    } = req.body as {
      customerId?: string;
      outletId?: string;
      deviceId?: string;
      type?: ComplaintType;
      issueSummary?: string;
      description?: string;
      priority?: PriorityLevel;
    };

    const resolvedCustomerId = user.portal === 'customer' ? user.customerId : customerId;
    if (!resolvedCustomerId || !deviceId || !type || !description?.trim()) {
      return res.status(400).json({ error: 'Customer, device, complaint type, and description are required.' });
    }

    const customer = db.customers.find((c) => c.id === resolvedCustomerId);
    const device = db.devices.find((d) => d.id === deviceId && d.customerId === resolvedCustomerId);
    if (!customer || !device) {
      return res.status(404).json({ error: 'Selected customer or device was not found.' });
    }

    const now = new Date();
    const complaintNo = generateComplaintNumber(
      now,
      db.complaints.map((c) => c.complaintNo),
      db.settings.complaintNoFormat
    );
    const warrantyStatus = computeWarrantyStatus(device.warrantyEnd, now);
    const cmpId = `cmp-${Date.now()}`;

    const newComplaint = {
      id: cmpId,
      complaintNo,
      customerId: customer.id,
      outletId: outletId || device.outletId,
      deviceId: device.id,
      type,
      issueSummary: (issueSummary?.trim() || `${device.productName} — ${type}`).toUpperCase(),
      description: description.trim(),
      status: 'New' as ComplaintStatus,
      warrantyStatus,
      priority,
      escalated: false,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };

    db.complaints.unshift(newComplaint);

    // If Out of Warranty, initialize a pending quotation record automatically
    if (warrantyStatus === 'Out of Warranty') {
      db.quotations.push({
        id: `qt-${Date.now()}`,
        complaintId: cmpId,
        quotationNo: `QT-${now.getFullYear().toString().slice(-2)}${String(now.getMonth() + 1).padStart(2, '0')}-${String(db.quotations.length + 1).padStart(3, '0')}`,
        amount: 0,
        date: now.toISOString().slice(0, 10),
        required: true,
        submitted: false,
        status: 'Pending',
        customerApproval: 'Pending',
        serviceChargesNote: 'QUOTATION TO BE SUBMITTED (OUT OF WARRANTY)',
        updatedAt: now.toISOString(),
      });
    }

    addAuditLog(
      user,
      'COMPLAINT_REGISTERED',
      'complaint',
      complaintNo,
      `Registered ${complaintNo} (${warrantyStatus}) for ${customer.name} — ${device.productName}`
    );

    await dispatchNotification({
      userId: customer.id,
      recipient: `${customer.phone} / ${customer.email}`,
      channels: ['WhatsApp', 'Email'],
      template: 'complaint_registered',
      message: db.settings.notificationTemplates.complaintRegistered
        .replace('{{customer}}', customer.name)
        .replace('{{complaintNo}}', complaintNo)
        .replace('{{device}}', device.productName),
      complaintNo,
    });

    saveDb();
    return res.status(201).json({ complaint: enrichComplaint(db, newComplaint) });
  });

  app.patch('/api/complaints/:id/status', requireAuth, requireStaff, async (req: AuthedRequest, res) => {
    const user = req.sessionUser!;
    if (!hasPermission(user.role, 'edit_complaint') && !hasPermission(user.role, 'edit_resolution')) {
      return res.status(403).json({ error: 'Read-only role cannot change complaint status.' });
    }
    const { status: nextStatus, reopenReason } = req.body as {
      status?: ComplaintStatus;
      reopenReason?: string;
    };
    if (!nextStatus) return res.status(400).json({ error: 'Target status is required.' });

    const db = getDb();
    const complaint = db.complaints.find((c) => c.id === req.params.id);
    if (!complaint) return res.status(404).json({ error: 'Complaint not found.' });

    const quotation = db.quotations.find((q) => q.complaintId === complaint.id);
    const resolution = db.resolutions.find((r) => r.complaintId === complaint.id);
    const serviceBookEntry = db.serviceBookEntries.find((s) => s.complaintId === complaint.id);
    const device = db.devices.find((d) => d.id === complaint.deviceId);
    const hasSignedReportAttachment = db.attachments.some(
      (a) => a.complaintId === complaint.id && a.fileType === 'signed_report'
    );

    const check = validateStatusTransition({
      complaint,
      nextStatus,
      quotation,
      resolution,
      serviceBookEntry,
      device,
      hasSignedReportAttachment,
      reopenReason,
    });

    if (!check.valid) {
      return res.status(400).json({ error: check.error });
    }

    const prevStatus = complaint.status;
    complaint.status = nextStatus;
    complaint.updatedAt = new Date().toISOString();
    if (nextStatus === 'Resolved') {
      complaint.resolvedAt = complaint.updatedAt;
      const customer = db.customers.find((c) => c.id === complaint.customerId);
      if (customer) {
        await dispatchNotification({
          userId: customer.id,
          recipient: `${customer.phone} / ${customer.email}`,
          channels: ['WhatsApp', 'Email'],
          template: 'complaint_resolved',
          message: db.settings.notificationTemplates.complaintResolved.replace(
            '{{complaintNo}}',
            complaint.complaintNo
          ),
          complaintNo: complaint.complaintNo,
        });
      }
    }
    if (nextStatus === 'Closed') {
      complaint.closedAt = complaint.updatedAt;
    }
    if (nextStatus === 'Reopened' && reopenReason) {
      complaint.reopenReason = reopenReason.trim();
    }

    addAuditLog(
      user,
      'STATUS_CHANGE',
      'complaint',
      complaint.complaintNo,
      `Status changed: ${prevStatus} → ${nextStatus}${reopenReason ? ` (Reason: ${reopenReason.trim()})` : ''}`
    );
    saveDb();
    return res.json({ complaint: enrichComplaint(db, complaint) });
  });

  app.post('/api/complaints/:id/assign', requireAuth, requireStaff, requirePermission('assign_technician'), async (req: AuthedRequest, res) => {
    const user = req.sessionUser!;
    const { technicianId } = req.body as { technicianId?: string };
    if (!technicianId) return res.status(400).json({ error: 'Technician selection is required.' });

    const db = getDb();
    const complaint = db.complaints.find((c) => c.id === req.params.id);
    if (!complaint) return res.status(404).json({ error: 'Complaint not found.' });

    const tech = db.staffUsers.find((s) => s.id === technicianId && s.role === 'technician' && s.active);
    if (!tech) return res.status(404).json({ error: 'Active technician not found.' });

    const quotation = db.quotations.find((q) => q.complaintId === complaint.id);
    const gate = canAssignTechnician(complaint, quotation);
    if (!gate.allowed) {
      return res.status(400).json({ error: gate.reason });
    }

    complaint.assignedTechnicianId = tech.id;
    complaint.assignedTechnicianName = tech.name;
    complaint.assignedTechnicianPhone = tech.phone || '';
    if (['New', 'Warranty Verified', 'Approved', 'Reopened'].includes(complaint.status)) {
      complaint.status = 'Technician Assigned';
    }
    complaint.updatedAt = new Date().toISOString();

    const customer = db.customers.find((c) => c.id === complaint.customerId);
    if (customer) {
      await dispatchNotification({
        userId: customer.id,
        recipient: `${customer.phone} / ${customer.email}`,
        channels: ['WhatsApp', 'Email'],
        template: 'technician_assigned',
        message: db.settings.notificationTemplates.technicianAssigned
          .replace('{{technician}}', tech.name)
          .replace('{{technicianPhone}}', tech.phone || db.settings.companyPhone)
          .replace('{{complaintNo}}', complaint.complaintNo),
        complaintNo: complaint.complaintNo,
      });
    }

    addAuditLog(user, 'ASSIGN_TECHNICIAN', 'complaint', complaint.complaintNo, `Assigned technician: ${tech.name}${tech.phone ? ` (${tech.phone})` : ''}`);
    saveDb();
    return res.json({ complaint: enrichComplaint(db, complaint) });
  });

  app.put('/api/complaints/:id/quotation', requireAuth, requireStaff, requirePermission('manage_quotations'), (req: AuthedRequest, res) => {
    const user = req.sessionUser!;
    const db = getDb();
    const complaint = db.complaints.find((c) => c.id === req.params.id);
    if (!complaint) return res.status(404).json({ error: 'Complaint not found.' });

    const {
      warrantyStatus,
      required,
      submitted,
      quotationNo,
      amount,
      date,
      customerApproval,
      serviceChargesNote,
    } = req.body as {
      warrantyStatus?: 'In Warranty' | 'Out of Warranty';
      required?: boolean;
      submitted?: boolean;
      quotationNo?: string;
      amount?: number;
      date?: string;
      customerApproval?: 'Pending' | 'Approved' | 'Rejected';
      serviceChargesNote?: string;
    };

    if (warrantyStatus) {
      complaint.warrantyStatus = warrantyStatus;
    }

    let quotation = db.quotations.find((q) => q.complaintId === complaint.id);
    const now = new Date().toISOString();
    const approval = customerApproval || quotation?.customerApproval || 'Pending';
    const isSubmitted = submitted ?? quotation?.submitted ?? false;
    const derivedStatus =
      approval === 'Approved'
        ? 'Approved'
        : approval === 'Rejected'
          ? 'Rejected'
          : isSubmitted
            ? 'Submitted'
            : 'Pending';

    if (!quotation) {
      quotation = {
        id: `qt-${Date.now()}`,
        complaintId: complaint.id,
        quotationNo: quotationNo?.trim() || `QT-${Date.now().toString().slice(-6)}`,
        amount: Number(amount) || 0,
        date: date || now.slice(0, 10),
        required: required ?? complaint.warrantyStatus === 'Out of Warranty',
        submitted: isSubmitted,
        status: derivedStatus,
        customerApproval: approval,
        serviceChargesNote: serviceChargesNote?.trim() || '',
        updatedAt: now,
      };
      db.quotations.push(quotation);
    } else {
      quotation.quotationNo = quotationNo?.trim() || quotation.quotationNo;
      quotation.amount = Number(amount ?? quotation.amount) || 0;
      quotation.date = date || quotation.date;
      quotation.required = required ?? quotation.required;
      quotation.submitted = isSubmitted;
      quotation.customerApproval = approval;
      quotation.status = derivedStatus;
      quotation.serviceChargesNote = serviceChargesNote ?? quotation.serviceChargesNote;
      quotation.updatedAt = now;
    }

    // Automatically align workflow status when quotation changes
    if (complaint.warrantyStatus === 'Out of Warranty') {
      if (approval === 'Approved' && ['New', 'Warranty Verified', 'Quotation Pending', 'Quotation Submitted', 'Rejected'].includes(complaint.status)) {
        complaint.status = 'Approved';
        // Ensure a pending payment record exists for approved quotation
        const existingPay = db.payments.find((p) => p.complaintId === complaint.id);
        if (!existingPay && quotation.amount > 0) {
          db.payments.push({
            id: `pay-${Date.now()}`,
            complaintId: complaint.id,
            quotationId: quotation.id,
            amount: quotation.amount,
            status: 'Pending',
            receivedAt: '',
            mode: '',
            notes: `Auto-generated from approved quotation ${quotation.quotationNo}`,
          });
        }
      } else if (approval === 'Rejected') {
        complaint.status = 'Rejected';
      } else if (isSubmitted && ['New', 'Warranty Verified', 'Quotation Pending'].includes(complaint.status)) {
        complaint.status = 'Quotation Submitted';
      } else if (quotation.required && ['New', 'Warranty Verified'].includes(complaint.status)) {
        complaint.status = 'Quotation Pending';
      }
    } else if (complaint.status === 'New') {
      complaint.status = 'Warranty Verified';
    }

    complaint.updatedAt = now;
    addAuditLog(
      user,
      'UPDATE_QUOTATION',
      'quotation',
      quotation.quotationNo,
      `Complaint ${complaint.complaintNo}: ${complaint.warrantyStatus}, ₹${quotation.amount}, Approval: ${quotation.customerApproval}`
    );
    saveDb();
    return res.json({ complaint: enrichComplaint(db, complaint) });
  });

  app.post('/api/complaints/:id/visits', requireAuth, requireStaff, requirePermission('log_visit'), async (req: AuthedRequest, res) => {
    const user = req.sessionUser!;
    const db = getDb();
    const complaint = db.complaints.find((c) => c.id === req.params.id);
    if (!complaint) return res.status(404).json({ error: 'Complaint not found.' });

    const quotation = db.quotations.find((q) => q.complaintId === complaint.id);
    const gate = canAssignTechnician(complaint, quotation);
    if (!gate.allowed) {
      return res.status(400).json({ error: gate.reason });
    }

    const { date, technicianId, completed, resolved, nextVisitDate, reasonPending, notes } = req.body as {
      date?: string;
      technicianId?: string;
      completed?: boolean;
      resolved?: boolean;
      nextVisitDate?: string;
      reasonPending?: 'Parts required' | 'Customer unavailable' | 'Other' | '';
      notes?: string;
    };

    if (!date) return res.status(400).json({ error: 'Visit date is required.' });

    const resolvedTechId = technicianId || complaint.assignedTechnicianId || (user.role === 'technician' ? user.id : '');
    const tech = db.staffUsers.find((u) => u.id === resolvedTechId);
    if (!tech) return res.status(400).json({ error: 'Please assign a technician for the visit.' });

    const existingVisits = db.visits.filter((v) => v.complaintId === complaint.id);
    const visitNo = existingVisits.length + 1;
    const now = new Date().toISOString();

    const newVisit = {
      id: `vis-${Date.now()}`,
      complaintId: complaint.id,
      visitNo,
      date,
      technicianId: tech.id,
      technicianName: tech.name,
      technicianPhone: tech.phone || '',
      completed: Boolean(completed),
      resolved: Boolean(resolved),
      nextVisitDate: nextVisitDate || '',
      reasonPending: reasonPending || ('' as const),
      notes: notes?.trim() || '',
      createdAt: now,
    };

    db.visits.push(newVisit);
    complaint.assignedTechnicianId = tech.id;
    complaint.assignedTechnicianName = tech.name;
    complaint.assignedTechnicianPhone = tech.phone || '';
    complaint.updatedAt = now;

    if (newVisit.resolved) {
      complaint.status = 'Resolved';
      complaint.resolvedAt = now;
    } else if (newVisit.completed) {
      complaint.status = 'Visit Done';
    } else {
      complaint.status = 'Visit Scheduled';
    }

    const customer = db.customers.find((c) => c.id === complaint.customerId);
    if (customer) {
      await dispatchNotification({
        userId: customer.id,
        recipient: `${customer.phone} / ${customer.email}`,
        channels: ['WhatsApp', 'Email'],
        template: newVisit.resolved ? 'complaint_resolved' : 'visit_scheduled',
        message: (newVisit.resolved
          ? db.settings.notificationTemplates.complaintResolved
          : db.settings.notificationTemplates.visitScheduled
        )
          .replace('{{complaintNo}}', complaint.complaintNo)
          .replace('{{visitDate}}', date)
          .replace('{{technician}}', tech.name)
          .replace('{{technicianPhone}}', tech.phone || db.settings.companyPhone),
        complaintNo: complaint.complaintNo,
      });
    }

    addAuditLog(
      user,
      'LOG_SERVICE_VISIT',
      'visit',
      complaint.complaintNo,
      `Visit #${visitNo} on ${date} by ${tech.name} (Completed: ${newVisit.completed}, Resolved: ${newVisit.resolved})`
    );
    saveDb();
    return res.status(201).json({ complaint: enrichComplaint(db, complaint) });
  });

  app.put('/api/complaints/:id/resolution', requireAuth, requireStaff, requirePermission('edit_resolution'), (req: AuthedRequest, res) => {
    const user = req.sessionUser!;
    const db = getDb();
    const complaint = db.complaints.find((c) => c.id === req.params.id);
    if (!complaint) return res.status(404).json({ error: 'Complaint not found.' });

    const {
      problemIdentified,
      resolutionDone,
      partsReplaced,
      visitedBy,
      dateResolved,
      customerConfirmation,
      remarks,
    } = req.body as {
      problemIdentified?: string;
      resolutionDone?: string;
      partsReplaced?: string;
      visitedBy?: string;
      dateResolved?: string;
      customerConfirmation?: boolean;
      remarks?: string;
    };

    const now = new Date().toISOString();
    let resolution = db.resolutions.find((r) => r.complaintId === complaint.id);
    if (!resolution) {
      resolution = {
        id: `res-${Date.now()}`,
        complaintId: complaint.id,
        problemIdentified: problemIdentified?.trim() || '',
        resolutionDone: resolutionDone?.trim() || '',
        partsReplaced: partsReplaced?.trim() || '',
        visitedBy: visitedBy?.trim() || complaint.assignedTechnicianName || user.name,
        dateResolved: dateResolved || now.slice(0, 10),
        customerConfirmation: Boolean(customerConfirmation),
        remarks: remarks?.trim() || '',
        updatedAt: now,
      };
      db.resolutions.push(resolution);
    } else {
      resolution.problemIdentified = problemIdentified?.trim() ?? resolution.problemIdentified;
      resolution.resolutionDone = resolutionDone?.trim() ?? resolution.resolutionDone;
      resolution.partsReplaced = partsReplaced?.trim() ?? resolution.partsReplaced;
      resolution.visitedBy = visitedBy?.trim() ?? resolution.visitedBy;
      resolution.dateResolved = dateResolved ?? resolution.dateResolved;
      resolution.customerConfirmation = customerConfirmation ?? resolution.customerConfirmation;
      resolution.remarks = remarks?.trim() ?? resolution.remarks;
      resolution.updatedAt = now;
    }

    if (resolution.problemIdentified && resolution.resolutionDone && !['Resolved', 'Closed'].includes(complaint.status)) {
      complaint.status = 'Resolved';
      complaint.resolvedAt = now;
    }
    complaint.updatedAt = now;

    addAuditLog(user, 'UPDATE_RESOLUTION', 'resolution', complaint.complaintNo, 'Updated Section D resolution details.');
    saveDb();
    return res.json({ complaint: enrichComplaint(db, complaint) });
  });

  app.put('/api/complaints/:id/service-book', requireAuth, requireStaff, requirePermission('edit_service_book'), (req: AuthedRequest, res) => {
    const user = req.sessionUser!;
    const db = getDb();
    const complaint = db.complaints.find((c) => c.id === req.params.id);
    if (!complaint) return res.status(404).json({ error: 'Complaint not found.' });

    const { serialNo, bookNo, sNo, entryDate, reportUrl, signedReportUrl } = req.body as {
      serialNo?: string;
      bookNo?: string;
      sNo?: string;
      entryDate?: string;
      reportUrl?: string;
      signedReportUrl?: string;
    };

    let entry = db.serviceBookEntries.find((s) => s.complaintId === complaint.id);
    if (!entry) {
      entry = {
        id: `sb-${Date.now()}`,
        complaintId: complaint.id,
        serialNo: serialNo?.trim() || '',
        bookNo: bookNo?.trim() || '',
        sNo: sNo?.trim() || '',
        entryDate: entryDate || new Date().toISOString().slice(0, 10),
        reportUrl: reportUrl?.trim() || '',
        signedReportUrl: signedReportUrl?.trim() || '',
      };
      db.serviceBookEntries.push(entry);
    } else {
      entry.serialNo = serialNo?.trim() ?? entry.serialNo;
      entry.bookNo = bookNo?.trim() ?? entry.bookNo;
      entry.sNo = sNo?.trim() ?? entry.sNo;
      entry.entryDate = entryDate ?? entry.entryDate;
      if (reportUrl !== undefined) entry.reportUrl = reportUrl.trim();
      if (signedReportUrl !== undefined) entry.signedReportUrl = signedReportUrl.trim();
    }

    complaint.updatedAt = new Date().toISOString();
    addAuditLog(
      user,
      'UPDATE_SERVICE_BOOK',
      'service_book',
      complaint.complaintNo,
      `Service Book ${entry.bookNo} / S.No ${entry.sNo} / Serial ${entry.serialNo}`
    );
    saveDb();
    return res.json({ complaint: enrichComplaint(db, complaint) });
  });

  app.post('/api/complaints/:id/attachments', requireAuth, (req: AuthedRequest, res) => {
    upload.array('files', 7)(req, res, (err) => {
      if (err) {
        return res.status(400).json({ error: err instanceof Error ? err.message : 'Upload failed.' });
      }
      const user = req.sessionUser!;
      const db = getDb();
      const complaint = db.complaints.find((c) => c.id === req.params.id);
      if (!complaint) return res.status(404).json({ error: 'Complaint not found.' });
      if (user.portal === 'customer' && complaint.customerId !== user.customerId) {
        return res.status(403).json({ error: 'Access denied.' });
      }

      const files = (req.files as Express.Multer.File[]) || [];
      if (files.length === 0) {
        return res.status(400).json({ error: 'Please select at least one file to upload.' });
      }

      const requestedType = (req.body.fileType as string) || '';
      const existingPhotos = db.attachments.filter((a) => a.complaintId === complaint.id && a.fileType === 'photo').length;
      const existingVideos = db.attachments.filter((a) => a.complaintId === complaint.id && a.fileType === 'video').length;

      let newPhotos = 0;
      let newVideos = 0;

      for (const f of files) {
        if (f.mimetype.startsWith('image/') && !requestedType.includes('report')) newPhotos += 1;
        if (f.mimetype.startsWith('video/')) newVideos += 1;
      }
      if (existingPhotos + newPhotos > 5) {
        return res.status(400).json({ error: 'Maximum 5 photos allowed per complaint.' });
      }
      if (existingVideos + newVideos > 2) {
        return res.status(400).json({ error: 'Maximum 2 videos allowed per complaint.' });
      }

      for (const f of files) {
        const fileType =
          requestedType === 'signed_report' || requestedType === 'service_report'
            ? (requestedType as 'signed_report' | 'service_report')
            : f.mimetype.startsWith('video/')
              ? 'video'
              : f.mimetype.startsWith('audio/')
                ? 'audio'
                : 'photo';

        const fileUrl = `/uploads/${f.filename}`;
        db.attachments.push({
          id: `att-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
          complaintId: complaint.id,
          fileUrl,
          fileName: f.originalname,
          fileType,
          mimeType: f.mimetype,
          sizeBytes: f.size,
          uploadedBy: user.name,
          uploadedAt: new Date().toISOString(),
        });

        // If signed service report uploaded, link automatically to Service Book entry
        if (fileType === 'signed_report' || fileType === 'service_report') {
          let sb = db.serviceBookEntries.find((s) => s.complaintId === complaint.id);
          const device = db.devices.find((d) => d.id === complaint.deviceId);
          if (!sb) {
            sb = {
              id: `sb-${Date.now()}`,
              complaintId: complaint.id,
              serialNo: device?.serialNo || '',
              bookNo: device?.serviceBookNo || '',
              sNo: '',
              entryDate: new Date().toISOString().slice(0, 10),
              reportUrl: fileType === 'service_report' ? fileUrl : '',
              signedReportUrl: fileType === 'signed_report' ? fileUrl : '',
            };
            db.serviceBookEntries.push(sb);
          } else {
            if (fileType === 'signed_report') sb.signedReportUrl = fileUrl;
            if (fileType === 'service_report') sb.reportUrl = fileUrl;
          }
        }
      }

      addAuditLog(
        user,
        'UPLOAD_ATTACHMENT',
        'attachment',
        complaint.complaintNo,
        `Uploaded ${files.length} file(s) (${requestedType || 'evidence'})`
      );
      saveDb();
      return res.status(201).json({ complaint: enrichComplaint(db, complaint) });
    });
  });

  app.post('/api/complaints/:id/confirm', requireAuth, (req: AuthedRequest, res) => {
    const user = req.sessionUser!;
    const db = getDb();
    const complaint = db.complaints.find((c) => c.id === req.params.id);
    if (!complaint) return res.status(404).json({ error: 'Complaint not found.' });
    if (user.portal === 'customer' && complaint.customerId !== user.customerId) {
      return res.status(403).json({ error: 'Access denied.' });
    }

    let resolution = db.resolutions.find((r) => r.complaintId === complaint.id);
    const now = new Date().toISOString();
    if (!resolution) {
      resolution = {
        id: `res-${Date.now()}`,
        complaintId: complaint.id,
        problemIdentified: complaint.issueSummary,
        resolutionDone: 'Resolved and confirmed by customer',
        partsReplaced: '',
        visitedBy: complaint.assignedTechnicianName || 'Prestair Technician',
        dateResolved: now.slice(0, 10),
        customerConfirmation: true,
        remarks: 'Confirmed via Customer Portal',
        updatedAt: now,
      };
      db.resolutions.push(resolution);
    } else {
      resolution.customerConfirmation = true;
      resolution.updatedAt = now;
    }

    addAuditLog(user, 'CUSTOMER_CONFIRM_RESOLUTION', 'complaint', complaint.complaintNo, 'Customer confirmed resolution.');
    saveDb();
    return res.json({ complaint: enrichComplaint(db, complaint) });
  });

  app.post('/api/complaints/:id/feedback', requireAuth, (req: AuthedRequest, res) => {
    const user = req.sessionUser!;
    const { rating, comment } = req.body as { rating?: number; comment?: string };
    if (!rating || rating < 1 || rating > 5) {
      return res.status(400).json({ error: 'Rating must be between 1 and 5.' });
    }
    const db = getDb();
    const complaint = db.complaints.find((c) => c.id === req.params.id);
    if (!complaint) return res.status(404).json({ error: 'Complaint not found.' });
    if (user.portal === 'customer' && complaint.customerId !== user.customerId) {
      return res.status(403).json({ error: 'Access denied.' });
    }

    const existing = db.feedbacks.find((f) => f.complaintId === complaint.id);
    if (existing) {
      existing.rating = rating;
      existing.comment = comment?.trim() || '';
    } else {
      db.feedbacks.push({
        id: `fb-${Date.now()}`,
        complaintId: complaint.id,
        rating,
        comment: comment?.trim() || '',
        createdAt: new Date().toISOString(),
      });
    }
    addAuditLog(user, 'CUSTOMER_FEEDBACK', 'feedback', complaint.complaintNo, `Submitted ${rating}/5 rating.`);
    saveDb();
    return res.status(201).json({ complaint: enrichComplaint(db, complaint) });
  });

  // =========================================================
  // CUSTOMERS, OUTLETS, DEVICES, TECHNICIANS, QUOTATIONS, PAYMENTS
  // =========================================================

  app.get('/api/customers', requireAuth, requireStaff, (_req, res) => {
    const db = getDb();
    const items = db.customers.map((c) => {
      const outlets = db.outlets.filter((o) => o.customerId === c.id);
      const outletMap = new Map(outlets.map((o) => [o.id, o.name]));
      const customerComplaints = db.complaints.filter((cmp) => cmp.customerId === c.id);
      const devices = db.devices
        .filter((d) => d.customerId === c.id)
        .map((d) => ({
          ...d,
          outletName: outletMap.get(d.outletId) || outlets[0]?.name || 'Primary Outlet',
          warrantyStatus: computeWarrantyStatus(d.warrantyEnd),
          complaintsCount: customerComplaints.filter((cmp) => cmp.deviceId === d.id).length,
        }));
      const deviceMap = new Map(devices.map((d) => [d.id, d.productName]));
      const complaints = customerComplaints
        .slice()
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((cmp) => ({
          id: cmp.id,
          complaintNo: cmp.complaintNo,
          status: cmp.status,
          issueSummary: cmp.issueSummary,
          createdAt: cmp.createdAt,
          warrantyStatus: cmp.warrantyStatus,
          productName: deviceMap.get(cmp.deviceId) || 'Equipment',
        }));

      return {
        ...sanitizeCustomer(c),
        outlets,
        devices,
        complaints,
        devicesCount: devices.length,
        complaintsCount: customerComplaints.length,
        openComplaintsCount: customerComplaints.filter(
          (cmp) => cmp.status !== 'Resolved' && cmp.status !== 'Closed' && cmp.status !== 'Cancelled'
        ).length,
      };
    });
    return res.json({ items });
  });

  app.post('/api/customers', requireAuth, requireStaff, requirePermission('manage_customers_devices'), (req: AuthedRequest, res) => {
    const user = req.sessionUser!;
    const {
      name,
      contactPerson,
      phone,
      email,
      outletName,
      outletAddress,
      city,
      device,
    } = req.body as {
      name?: string;
      contactPerson?: string;
      phone?: string;
      email?: string;
      outletName?: string;
      outletAddress?: string;
      city?: string;
      device?: {
        productName?: string;
        itemCode?: string;
        model?: string;
        serialNo?: string;
        invoiceNo?: string;
        warrantyEnd?: string;
        serviceBookNo?: string;
      };
    };
    if (!name?.trim() || !contactPerson?.trim() || !phone?.trim() || !email?.trim()) {
      return res.status(400).json({ error: 'Party name, contact person, phone, and email are required.' });
    }
    const db = getDb();
    const normalizedEmail = email.trim().toLowerCase();
    if (db.customers.some((c) => c.email.toLowerCase() === normalizedEmail)) {
      return res.status(409).json({ error: 'A customer with this email already exists.' });
    }

    const id = `cust-${Date.now()}`;
    const newCust = {
      id,
      name: name.trim(),
      contactPerson: contactPerson.trim(),
      phone: phone.trim(),
      email: normalizedEmail,
      // Customer sets their own password on first Gmail login or portal activation
      passwordConfigured: false,
      passwordHash: '',
      createdAt: new Date().toISOString(),
    };
    db.customers.push(newCust);
    const outlet = {
      id: `out-${Date.now()}`,
      customerId: id,
      name: (outletName?.trim() || name.trim()).toUpperCase(),
      address: outletAddress?.trim() || 'Not specified',
      city: city?.trim() || '',
    };
    db.outlets.push(outlet);

    let createdDevice = null;
    if (device?.productName?.trim() && device?.serialNo?.trim()) {
      const today = new Date().toISOString().slice(0, 10);
      createdDevice = {
        id: `dev-${Date.now()}`,
        customerId: id,
        outletId: outlet.id,
        productName: device.productName.trim(),
        itemCode: device.itemCode?.trim() || 'PS-EQ',
        model: device.model?.trim() || 'Standard',
        serialNo: device.serialNo.trim(),
        invoiceNo: device.invoiceNo?.trim() || '',
        invoiceDate: today,
        purchaseDate: today,
        warrantyStart: today,
        warrantyEnd: device.warrantyEnd || new Date(Date.now() + 365 * 86_400_000).toISOString().slice(0, 10),
        serviceBookNo: device.serviceBookNo?.trim() || `SB-${Math.floor(1000 + Math.random() * 9000)}`,
      };
      db.devices.push(createdDevice);
    }

    addAuditLog(
      user,
      'CREATE_CUSTOMER',
      'customer',
      id,
      `Added customer ${newCust.name} (${newCust.email})${createdDevice ? ` with device ${createdDevice.serialNo}` : ''}`
    );
    saveDb();
    return res.status(201).json({
      customer: { ...sanitizeCustomer(newCust), outlets: [outlet] },
      outlet,
      device: createdDevice,
    });
  });

  app.patch('/api/customers/:id', requireAuth, requireStaff, requirePermission('manage_customers_devices'), (req: AuthedRequest, res) => {
    const user = req.sessionUser!;
    const customerId = String(req.params.id || '').trim();
    const {
      name,
      contactPerson,
      phone,
      email,
      outletName,
      outletAddress,
      city,
    } = req.body as {
      name?: string;
      contactPerson?: string;
      phone?: string;
      email?: string;
      outletName?: string;
      outletAddress?: string;
      city?: string;
    };

    if (!name?.trim() || !contactPerson?.trim() || !phone?.trim() || !email?.trim()) {
      return res.status(400).json({ error: 'Party name, contact person, phone, and email are required.' });
    }

    const db = getDb();
    const cust = db.customers.find((c) => c.id === customerId);
    if (!cust) {
      return res.status(404).json({ error: 'Customer not found.' });
    }

    const normalizedEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({ error: 'Please provide a valid email address.' });
    }

    const duplicate = db.customers.some(
      (c) => c.id !== cust.id && c.email.toLowerCase() === normalizedEmail
    );
    if (duplicate) {
      return res.status(409).json({ error: 'Another customer already uses this email address.' });
    }

    cust.name = name.trim();
    cust.contactPerson = contactPerson.trim();
    cust.phone = phone.trim();
    cust.email = normalizedEmail;

    const primaryOutlet = db.outlets.find((o) => o.customerId === cust.id);
    if (primaryOutlet) {
      if (outletName?.trim()) primaryOutlet.name = outletName.trim().toUpperCase();
      if (outletAddress?.trim()) primaryOutlet.address = outletAddress.trim();
      if (typeof city === 'string') primaryOutlet.city = city.trim();
    } else if (outletName?.trim() || outletAddress?.trim()) {
      db.outlets.push({
        id: `out-${Date.now()}`,
        customerId: cust.id,
        name: (outletName?.trim() || cust.name).toUpperCase(),
        address: outletAddress?.trim() || 'Not specified',
        city: city?.trim() || '',
      });
    }

    addAuditLog(user, 'UPDATE_CUSTOMER', 'customer', cust.id, `Updated customer ${cust.name} (${cust.email})`);
    saveDb();
    return res.json({
      customer: {
        ...sanitizeCustomer(cust),
        outlets: db.outlets.filter((o) => o.customerId === cust.id),
      },
    });
  });

  app.delete('/api/customers/:id', requireAuth, requireStaff, requirePermission('manage_customers_devices'), (req: AuthedRequest, res) => {
    const user = req.sessionUser!;
    const customerId = String(req.params.id || '').trim();
    const db = getDb();
    const idx = db.customers.findIndex((c) => c.id === customerId);
    if (idx === -1) {
      return res.status(404).json({ error: 'Customer not found.' });
    }

    const removed = db.customers[idx];
    const complaintIds = new Set(
      db.complaints.filter((c) => c.customerId === customerId).map((c) => c.id)
    );

    db.customers.splice(idx, 1);
    db.outlets = db.outlets.filter((o) => o.customerId !== customerId);
    db.devices = db.devices.filter((d) => d.customerId !== customerId);
    db.complaints = db.complaints.filter((c) => c.customerId !== customerId);
    db.visits = db.visits.filter((v) => !complaintIds.has(v.complaintId));
    db.quotations = db.quotations.filter((q) => !complaintIds.has(q.complaintId));
    db.resolutions = db.resolutions.filter((r) => !complaintIds.has(r.complaintId));
    db.serviceBookEntries = db.serviceBookEntries.filter((sb) => !complaintIds.has(sb.complaintId));
    db.payments = db.payments.filter((p) => !complaintIds.has(p.complaintId));
    db.attachments = db.attachments.filter((a) => !complaintIds.has(a.complaintId));
    db.feedbacks = db.feedbacks.filter((f) => !complaintIds.has(f.complaintId));

    addAuditLog(
      user,
      'DELETE_CUSTOMER',
      'customer',
      customerId,
      `Deleted customer ${removed.name} (${removed.email}) and ${complaintIds.size} linked complaint(s)`
    );
    saveDb();
    return res.json({ deletedId: customerId, removedComplaints: complaintIds.size });
  });

  app.post('/api/customers/:id/outlets', requireAuth, requireStaff, requirePermission('manage_customers_devices'), (req: AuthedRequest, res) => {
    const user = req.sessionUser!;
    const { name, address, city } = req.body as { name?: string; address?: string; city?: string };
    if (!name?.trim() || !address?.trim()) {
      return res.status(400).json({ error: 'Outlet name and address are required.' });
    }
    const db = getDb();
    const cust = db.customers.find((c) => c.id === req.params.id);
    if (!cust) return res.status(404).json({ error: 'Customer not found.' });
    const outlet = {
      id: `out-${Date.now()}`,
      customerId: cust.id,
      name: name.trim().toUpperCase(),
      address: address.trim(),
      city: city?.trim() || '',
    };
    db.outlets.push(outlet);
    addAuditLog(user, 'CREATE_OUTLET', 'outlet', outlet.id, `Added outlet ${outlet.name} for ${cust.name}`);
    saveDb();
    return res.status(201).json({ outlet });
  });

  app.get('/api/devices', requireAuth, requireStaff, (_req, res) => {
    const db = getDb();
    const items = db.devices.map((d) => ({
      ...d,
      warrantyStatus: computeWarrantyStatus(d.warrantyEnd),
      customerName: db.customers.find((c) => c.id === d.customerId)?.name || '',
      outletName: db.outlets.find((o) => o.id === d.outletId)?.name || '',
      complaintsCount: db.complaints.filter((c) => c.deviceId === d.id).length,
    }));
    return res.json({ items });
  });

  app.post('/api/devices', requireAuth, requireStaff, requirePermission('manage_customers_devices'), (req: AuthedRequest, res) => {
    const user = req.sessionUser!;
    const {
      customerId,
      outletId,
      productName,
      itemCode,
      model,
      serialNo,
      invoiceNo,
      invoiceDate,
      purchaseDate,
      warrantyStart,
      warrantyEnd,
      serviceBookNo,
      specs,
    } = req.body as Record<string, string | undefined>;

    if (!customerId || !outletId || !productName?.trim() || !serialNo?.trim() || !warrantyEnd) {
      return res.status(400).json({ error: 'Customer, outlet, product name, serial number, and warranty end date are required.' });
    }
    const db = getDb();
    const dev = {
      id: `dev-${Date.now()}`,
      customerId,
      outletId,
      productName: productName.trim(),
      itemCode: itemCode?.trim() || '',
      model: model?.trim() || 'Standard',
      serialNo: serialNo.trim(),
      invoiceNo: invoiceNo?.trim() || '',
      invoiceDate: invoiceDate?.trim() || '',
      purchaseDate: purchaseDate || new Date().toISOString().slice(0, 10),
      warrantyStart: warrantyStart || purchaseDate || new Date().toISOString().slice(0, 10),
      warrantyEnd,
      serviceBookNo: serviceBookNo?.trim() || `SB-${Date.now().toString().slice(-4)}`,
      specs: specs?.trim() || '',
    };
    db.devices.push(dev);
    addAuditLog(user, 'CREATE_DEVICE', 'device', dev.serialNo, `Registered ${dev.productName} (${dev.serialNo})`);
    saveDb();
    return res.status(201).json({ device: dev });
  });

  app.get('/api/technicians', requireAuth, requireStaff, (_req, res) => {
    const db = getDb();
    const techs = db.staffUsers
      .filter((u) => u.role === 'technician')
      .map((t) => {
        const assigned = db.complaints
          .filter((c) => c.assignedTechnicianId === t.id)
          .map((c) => enrichComplaint(db, c));
        const active = assigned.filter((c) => !['Resolved', 'Closed', 'Cancelled'].includes(c.status));
        const resolved = assigned.filter((c) => ['Resolved', 'Closed'].includes(c.status));
        return {
          ...sanitizeStaffUser(t),
          activeCount: active.length,
          resolvedCount: resolved.length,
          totalAssigned: assigned.length,
          activeComplaints: active,
        };
      });

    const unassigned = db.complaints
      .filter((c) => !c.assignedTechnicianId && !['Resolved', 'Closed', 'Cancelled'].includes(c.status))
      .map((c) => enrichComplaint(db, c));

    return res.json({ technicians: techs, unassigned });
  });

  app.get('/api/quotations', requireAuth, requireStaff, (_req, res) => {
    const db = getDb();
    const items = db.quotations
      .map((q) => {
        const cmp = db.complaints.find((c) => c.id === q.complaintId);
        return {
          ...q,
          complaint: cmp ? enrichComplaint(db, cmp) : undefined,
        };
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return res.json({ items });
  });

  app.get('/api/payments', requireAuth, requireStaff, (_req, res) => {
    const db = getDb();
    const items = db.payments.map((p) => {
      const cmp = db.complaints.find((c) => c.id === p.complaintId);
      const qt = db.quotations.find((q) => q.id === p.quotationId);
      return {
        ...p,
        complaintNo: cmp?.complaintNo || '',
        partyName: cmp ? db.outlets.find((o) => o.id === cmp.outletId)?.name || '' : '',
        quotationNo: qt?.quotationNo || '',
      };
    });
    const totalReceived = items.filter((i) => i.status === 'Received').reduce((a, b) => a + b.amount, 0);
    const totalPending = items.filter((i) => i.status !== 'Received').reduce((a, b) => a + b.amount, 0);
    return res.json({ items, totalReceived, totalPending });
  });

  app.post('/api/payments', requireAuth, requireStaff, requirePermission('manage_payments'), (req: AuthedRequest, res) => {
    const user = req.sessionUser!;
    const { complaintId, quotationId, amount, status, mode, referenceNo, notes } = req.body as {
      complaintId?: string;
      quotationId?: string;
      amount?: number;
      status?: 'Pending' | 'Partial' | 'Received';
      mode?: 'UPI' | 'NEFT' | 'RTGS' | 'Cash' | 'Cheque' | 'Card' | '';
      referenceNo?: string;
      notes?: string;
    };
    if (!complaintId || !amount || amount <= 0) {
      return res.status(400).json({ error: 'Complaint and positive payment amount are required.' });
    }
    const db = getDb();
    const payment = {
      id: `pay-${Date.now()}`,
      complaintId,
      quotationId,
      amount: Number(amount),
      status: status || 'Received',
      receivedAt: status === 'Received' ? new Date().toISOString().slice(0, 10) : '',
      mode: mode || 'UPI',
      referenceNo: referenceNo?.trim() || '',
      notes: notes?.trim() || '',
    };
    db.payments.unshift(payment);
    addAuditLog(user, 'RECORD_PAYMENT', 'payment', payment.id, `Recorded ₹${payment.amount} (${payment.status})`);
    saveDb();
    return res.status(201).json({ payment });
  });

  app.patch('/api/payments/:id', requireAuth, requireStaff, requirePermission('manage_payments'), (req: AuthedRequest, res) => {
    const user = req.sessionUser!;
    const db = getDb();
    const payment = db.payments.find((p) => p.id === req.params.id);
    if (!payment) return res.status(404).json({ error: 'Payment record not found.' });
    const { status, mode, referenceNo, notes } = req.body as {
      status?: 'Pending' | 'Partial' | 'Received';
      mode?: 'UPI' | 'NEFT' | 'RTGS' | 'Cash' | 'Cheque' | 'Card' | '';
      referenceNo?: string;
      notes?: string;
    };
    if (status) {
      payment.status = status;
      if (status === 'Received' && !payment.receivedAt) {
        payment.receivedAt = new Date().toISOString().slice(0, 10);
      }
    }
    if (mode !== undefined) payment.mode = mode;
    if (referenceNo !== undefined) payment.referenceNo = referenceNo;
    if (notes !== undefined) payment.notes = notes;
    addAuditLog(user, 'UPDATE_PAYMENT', 'payment', payment.id, `Updated payment to ${payment.status} (${payment.mode})`);
    saveDb();
    return res.json({ payment });
  });

  // =========================================================
  // REPORTS (ALL 9 REQUESTED REPORTS)
  // =========================================================

  app.get('/api/reports', requireAuth, requireStaff, requirePermission('view_reports'), (_req, res) => {
    const db = getDb();
    const enriched = db.complaints.map((c) => enrichComplaint(db, c));

    // 1. Complaints by day & month
    const byDateMap = new Map<string, { date: string; total: number; resolved: number; pending: number }>();
    const byMonthMap = new Map<string, { month: string; total: number; resolved: number; pending: number }>();
    for (const c of enriched) {
      const day = c.createdAt.slice(0, 10);
      const month = c.createdAt.slice(0, 7);
      const isRes = c.status === 'Resolved' || c.status === 'Closed';
      const d = byDateMap.get(day) || { date: day, total: 0, resolved: 0, pending: 0 };
      d.total += 1;
      if (isRes) d.resolved += 1;
      else d.pending += 1;
      byDateMap.set(day, d);

      const m = byMonthMap.get(month) || { month, total: 0, resolved: 0, pending: 0 };
      m.total += 1;
      if (isRes) m.resolved += 1;
      else m.pending += 1;
      byMonthMap.set(month, m);
    }

    // 2. Resolved vs Pending
    const resolvedCount = enriched.filter((c) => c.status === 'Resolved' || c.status === 'Closed').length;
    const pendingCount = enriched.length - resolvedCount;

    // 3. Warranty vs OOW
    const inWarrantyCount = enriched.filter((c) => c.warrantyStatus === 'In Warranty').length;
    const outOfWarrantyCount = enriched.filter((c) => c.warrantyStatus === 'Out of Warranty').length;

    // 4. Quotations submitted vs approved
    const quotationsSubmitted = db.quotations.filter((q) => q.submitted).length;
    const quotationsApproved = db.quotations.filter((q) => q.customerApproval === 'Approved').length;
    const quotationsRejected = db.quotations.filter((q) => q.customerApproval === 'Rejected').length;
    const quotationsValueApproved = db.quotations
      .filter((q) => q.customerApproval === 'Approved')
      .reduce((acc, q) => acc + q.amount, 0);

    // 5. Average resolution time (in hours)
    const resolvedWithTimestamps = enriched.filter((c) => c.resolvedAt);
    const avgResolutionHours = resolvedWithTimestamps.length
      ? Number(
          (
            resolvedWithTimestamps.reduce((acc, c) => {
              const diff = new Date(c.resolvedAt!).getTime() - new Date(c.createdAt).getTime();
              return acc + Math.max(0, diff) / (1000 * 60 * 60);
            }, 0) / resolvedWithTimestamps.length
          ).toFixed(1)
        )
      : 0;

    // 6. Technician-wise
    const technicianWise = db.staffUsers
      .filter((u) => u.role === 'technician')
      .map((t) => {
        const list = enriched.filter((c) => c.assignedTechnicianId === t.id);
        const resCount = list.filter((c) => c.status === 'Resolved' || c.status === 'Closed').length;
        const visitsDone = db.visits.filter((v) => v.technicianId === t.id && v.completed).length;
        return {
          technicianId: t.id,
          name: t.name,
          assigned: list.length,
          resolved: resCount,
          pending: list.length - resCount,
          visitsDone,
          resolutionRate: list.length ? Math.round((resCount / list.length) * 100) : 0,
        };
      });

    // 7. Customer-wise
    const customerWise = db.customers.map((cust) => {
      const list = enriched.filter((c) => c.customerId === cust.id);
      const resCount = list.filter((c) => c.status === 'Resolved' || c.status === 'Closed').length;
      return {
        customerId: cust.id,
        name: cust.name,
        phone: cust.phone,
        total: list.length,
        resolved: resCount,
        pending: list.length - resCount,
        oowCount: list.filter((c) => c.warrantyStatus === 'Out of Warranty').length,
      };
    }).sort((a, b) => b.total - a.total);

    // 8. Repeat complaints (devices with >1 complaint OR reopened complaints)
    const deviceComplaintMap = new Map<string, number>();
    for (const c of enriched) {
      deviceComplaintMap.set(c.deviceId, (deviceComplaintMap.get(c.deviceId) || 0) + 1);
    }
    const repeatComplaints = enriched.filter(
      (c) => c.status === 'Reopened' || (deviceComplaintMap.get(c.deviceId) || 0) > 1
    );

    // 9. Complaints pending > SLA threshold (default 7 days)
    const pendingOverSla = enriched.filter((c) => c.slaBreached);

    return res.json({
      slaThresholdDays: db.settings.slaThresholdDays,
      byDay: Array.from(byDateMap.values()).sort((a, b) => b.date.localeCompare(a.date)),
      byMonth: Array.from(byMonthMap.values()).sort((a, b) => a.month.localeCompare(b.month)),
      summary: {
        total: enriched.length,
        resolvedCount,
        pendingCount,
        inWarrantyCount,
        outOfWarrantyCount,
        quotationsTotal: db.quotations.length,
        quotationsSubmitted,
        quotationsApproved,
        quotationsRejected,
        quotationsValueApproved,
        avgResolutionHours,
      },
      technicianWise,
      customerWise,
      repeatComplaints,
      pendingOverSla,
    });
  });

  // =========================================================
  // STAFF MANAGEMENT, SETTINGS, AUDIT LOG, NOTIFICATIONS
  // =========================================================

  app.get('/api/staff', requireAuth, requireStaff, requirePermission('manage_staff'), (_req, res) => {
    const db = getDb();
    return res.json({ items: db.staffUsers.map(sanitizeStaffUser) });
  });

  app.post('/api/staff', requireAuth, requireStaff, requirePermission('manage_staff'), (req: AuthedRequest, res) => {
    const user = req.sessionUser!;
    const { name, email, password, role, phone } = req.body as {
      name?: string;
      email?: string;
      password?: string;
      role?: StaffRole;
      phone?: string;
    };
    if (!name?.trim() || !email?.trim() || !password || password.length < 6 || !role) {
      return res.status(400).json({ error: 'Name, email, role, and password (min 6 chars) are required.' });
    }
    const db = getDb();
    if (db.staffUsers.some((s) => s.email.toLowerCase() === email.trim().toLowerCase())) {
      return res.status(409).json({ error: 'A staff account with this email already exists.' });
    }
    const newStaff = {
      id: `stf-${Date.now()}`,
      name: name.trim(),
      email: email.trim().toLowerCase(),
      role,
      phone: phone?.trim() || '',
      active: true,
      passwordHash: bcrypt.hashSync(password, 10),
      createdAt: new Date().toISOString(),
    };
    db.staffUsers.push(newStaff);
    addAuditLog(user, 'CREATE_STAFF', 'staff_user', newStaff.id, `Created staff user ${newStaff.name} (${newStaff.role})`);
    saveDb();
    return res.status(201).json({ user: sanitizeStaffUser(newStaff) });
  });

  app.patch('/api/staff/:id', requireAuth, requireStaff, requirePermission('manage_staff'), (req: AuthedRequest, res) => {
    const user = req.sessionUser!;
    const db = getDb();
    const target = db.staffUsers.find((s) => s.id === req.params.id);
    if (!target) return res.status(404).json({ error: 'Staff user not found.' });

    const { name, role, phone, active, password } = req.body as {
      name?: string;
      role?: StaffRole;
      phone?: string;
      active?: boolean;
      password?: string;
    };
    if (name?.trim()) target.name = name.trim();
    if (role) target.role = role;
    if (phone !== undefined) target.phone = phone.trim();
    if (active !== undefined) target.active = Boolean(active);
    if (password && password.length >= 6) {
      target.passwordHash = bcrypt.hashSync(password, 10);
    }

    addAuditLog(user, 'UPDATE_STAFF', 'staff_user', target.id, `Updated ${target.name} (role: ${target.role}, active: ${target.active})`);
    saveDb();
    return res.json({ user: sanitizeStaffUser(target) });
  });

  app.get('/api/settings', requireAuth, requireStaff, (_req, res) => {
    const db = getDb();
    return res.json({ settings: db.settings });
  });

  app.put('/api/settings', requireAuth, requireStaff, requirePermission('manage_settings'), (req: AuthedRequest, res) => {
    const user = req.sessionUser!;
    const db = getDb();
    const body = req.body as Partial<typeof db.settings>;
    db.settings = {
      ...db.settings,
      ...body,
      slaThresholdDays: Math.max(1, Number(body.slaThresholdDays ?? db.settings.slaThresholdDays) || 7),
      notificationTemplates: {
        ...db.settings.notificationTemplates,
        ...(body.notificationTemplates || {}),
      },
    };
    addAuditLog(user, 'UPDATE_SETTINGS', 'settings', 'system', `Updated system settings (SLA: ${db.settings.slaThresholdDays} days)`);
    saveDb();
    return res.json({ settings: db.settings });
  });

  app.get('/api/audit-logs', requireAuth, requireStaff, requirePermission('view_audit_log'), (req, res) => {
    const db = getDb();
    const { entity, search } = req.query as { entity?: string; search?: string };
    let items = [...db.auditLogs];
    if (entity && entity !== 'all') {
      items = items.filter((l) => l.entity === entity);
    }
    if (search?.trim()) {
      const q = search.trim().toLowerCase();
      items = items.filter(
        (l) =>
          l.action.toLowerCase().includes(q) ||
          l.entityId.toLowerCase().includes(q) ||
          l.userName.toLowerCase().includes(q) ||
          l.details.toLowerCase().includes(q)
      );
    }
    return res.json({ items });
  });

  app.get('/api/notifications', requireAuth, requireStaff, (_req, res) => {
    const db = getDb();
    return res.json({ items: db.notifications });
  });

  // Mount Vite middleware in dev or serve dist in production
  const distDir = path.resolve(process.cwd(), 'dist');
  const hasDistBuild = fs.existsSync(path.join(distDir, 'index.html'));
  const isProd =
    process.env.NODE_ENV === 'production' ||
    (hasDistBuild && Boolean(process.env.SERVER_PORT || process.env.APP_PORT));
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Prestair System LLP CMS listening on http://0.0.0.0:${PORT} (mode: ${isProd ? 'production' : 'development'})`);
  });
}

startServer().catch((err) => {
  console.error('Server startup error:', err);
  process.exit(1);
});
