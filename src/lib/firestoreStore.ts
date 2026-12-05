import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Query,
  type Unsubscribe,
} from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  signInWithGooglePopup,
} from './firebase';
import {
  canAssignTechnician,
  computeAgeDays,
  computeWarrantyStatus,
  generateComplaintNumber,
  getAgeingBucket,
  getResolutionUpdateLabel,
  hasPermission,
  isSlaBreached,
  validateStatusTransition,
} from './workflow';
import type {
  Attachment,
  AuditLog,
  AuthSessionUser,
  Complaint,
  ComplaintStatus,
  ComplaintType,
  Customer,
  Device,
  EnrichedComplaint,
  Feedback,
  NotificationRecord,
  Outlet,
  Payment,
  PaymentMode,
  PaymentStatus,
  PriorityLevel,
  Quotation,
  Resolution,
  ServiceBookEntry,
  StaffRole,
  StaffUser,
  SystemSettings,
  Visit,
} from '../types/cms';

export const BOOTSTRAP_ADMIN_EMAIL = 'abhishek699924.3@gmail.com';

export function emailToDocId(email: string): string {
  return email.trim().toLowerCase().replace(/[^a-z0-9]/g, '_');
}

export const DEFAULT_SETTINGS: SystemSettings = {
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

interface RealtimeSnapshotState {
  staffUsers: StaffUser[];
  customers: Customer[];
  outlets: Outlet[];
  devices: Device[];
  complaints: Complaint[];
  visits: Visit[];
  quotations: Quotation[];
  resolutions: Resolution[];
  serviceBookEntries: ServiceBookEntry[];
  payments: Payment[];
  attachments: Attachment[];
  feedbacks: Feedback[];
  notifications: NotificationRecord[];
  auditLogs: AuditLog[];
  settings: SystemSettings;
}

const emptyState = (): RealtimeSnapshotState => ({
  staffUsers: [],
  customers: [],
  outlets: [],
  devices: [],
  complaints: [],
  visits: [],
  quotations: [],
  resolutions: [],
  serviceBookEntries: [],
  payments: [],
  attachments: [],
  feedbacks: [],
  notifications: [],
  auditLogs: [],
  settings: { ...DEFAULT_SETTINGS },
});

let state: RealtimeSnapshotState = emptyState();
let activeUser: AuthSessionUser | null = null;
let unsubscribers: Unsubscribe[] = [];
const realtimeListeners = new Set<() => void>();
const mediaBlobUrlCache = new Map<string, string>();

let notifyTimer: ReturnType<typeof setTimeout> | null = null;
function emitRealtimeUpdate() {
  if (notifyTimer) clearTimeout(notifyTimer);
  notifyTimer = setTimeout(() => {
    notifyTimer = null;
    for (const fn of realtimeListeners) {
      try {
        fn();
      } catch {
        // Ignore subscriber error
      }
    }
  }, 40);
}

export function subscribeRealtimeDb(listener: () => void): () => void {
  realtimeListeners.add(listener);
  return () => {
    realtimeListeners.delete(listener);
  };
}

export function isFirestoreCloudActive(): boolean {
  return Boolean(activeUser && auth.currentUser);
}

export function getActiveCloudUser(): AuthSessionUser | null {
  return activeUser;
}

export function stopRealtimeSync(): void {
  for (const unsub of unsubscribers) {
    try {
      unsub();
    } catch {
      // ignore
    }
  }
  unsubscribers = [];
  activeUser = null;
  state = emptyState();
}

function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now()}-${rand}`;
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

async function sha256Hex(input: string): Promise<string> {
  const enc = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', enc);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

// =========================================================
// REAL-TIME ONSNAPSHOT ENGINE (Staff & Customer Scoped)
// =========================================================

async function startRealtimeSync(user: AuthSessionUser): Promise<void> {
  stopRealtimeSync();
  activeUser = user;
  const email = user.email.trim().toLowerCase();
  const isStaff = user.portal === 'staff';

  const watchQuery = <T>(
    collectionName: string,
    q: Query,
    onData: (rows: T[]) => void
  ): Promise<void> =>
    new Promise((resolve) => {
      let settled = false;
      const unsub = onSnapshot(
        q,
        (snap) => {
          const rows = snap.docs.map((d) => {
            const raw = d.data();
            const { serverUpdatedAt: _ts, passwordHash: _pw, ...rest } = raw;
            return { id: d.id, ...rest } as T;
          });
          onData(rows);
          emitRealtimeUpdate();
          if (!settled) {
            settled = true;
            resolve();
          }
        },
        (error) => {
          console.error(`Realtime listener error on ${collectionName}:`, error);
          if (!settled) {
            settled = true;
            resolve();
          }
        }
      );
      unsubscribers.push(unsub);
    });

  const pendingPromises: Promise<void>[] = [];

  if (isStaff) {
    pendingPromises.push(
      watchQuery<StaffUser>('staff_users', query(collection(db, 'staff_users'), limit(200)), (rows) => {
        state.staffUsers = rows;
      }),
      watchQuery<Customer>('customers', query(collection(db, 'customers'), limit(500)), (rows) => {
        state.customers = rows;
      }),
      watchQuery<Outlet>('outlets', query(collection(db, 'outlets'), limit(500)), (rows) => {
        state.outlets = rows;
      }),
      watchQuery<Device>('devices', query(collection(db, 'devices'), limit(500)), (rows) => {
        state.devices = rows;
      }),
      watchQuery<Complaint>('complaints', query(collection(db, 'complaints'), limit(500)), (rows) => {
        state.complaints = rows;
      }),
      watchQuery<Visit>('visits', query(collection(db, 'visits'), limit(500)), (rows) => {
        state.visits = rows;
      }),
      watchQuery<Quotation>('quotations', query(collection(db, 'quotations'), limit(500)), (rows) => {
        state.quotations = rows;
      }),
      watchQuery<Resolution>('resolutions', query(collection(db, 'resolutions'), limit(500)), (rows) => {
        state.resolutions = rows;
      }),
      watchQuery<ServiceBookEntry>(
        'service_book_entries',
        query(collection(db, 'service_book_entries'), limit(500)),
        (rows) => {
          state.serviceBookEntries = rows;
        }
      ),
      watchQuery<Payment>('payments', query(collection(db, 'payments'), limit(500)), (rows) => {
        state.payments = rows;
      }),
      watchQuery<Attachment>('attachments', query(collection(db, 'attachments'), limit(500)), (rows) => {
        state.attachments = rows;
      }),
      watchQuery<Feedback>('feedback', query(collection(db, 'feedback'), limit(500)), (rows) => {
        state.feedbacks = rows;
      }),
      watchQuery<NotificationRecord>(
        'notifications',
        query(collection(db, 'notifications'), limit(250)),
        (rows) => {
          state.notifications = rows;
        }
      ),
      watchQuery<AuditLog>('audit_logs', query(collection(db, 'audit_logs'), limit(300)), (rows) => {
        state.auditLogs = rows;
      })
    );
  } else {
    // Customer-scoped real-time listeners (strictly filtered by ownerEmail matching Firestore rules!)
    const scoped = (colName: string) =>
      query(collection(db, colName), where('ownerEmail', '==', email), limit(250));

    pendingPromises.push(
      watchQuery<Customer>('customers', scoped('customers'), (rows) => {
        state.customers = rows;
      }),
      watchQuery<Outlet>('outlets', scoped('outlets'), (rows) => {
        state.outlets = rows;
      }),
      watchQuery<Device>('devices', scoped('devices'), (rows) => {
        state.devices = rows;
      }),
      watchQuery<Complaint>('complaints', scoped('complaints'), (rows) => {
        state.complaints = rows;
      }),
      watchQuery<Visit>('visits', scoped('visits'), (rows) => {
        state.visits = rows;
      }),
      watchQuery<Quotation>('quotations', scoped('quotations'), (rows) => {
        state.quotations = rows;
      }),
      watchQuery<Resolution>('resolutions', scoped('resolutions'), (rows) => {
        state.resolutions = rows;
      }),
      watchQuery<ServiceBookEntry>('service_book_entries', scoped('service_book_entries'), (rows) => {
        state.serviceBookEntries = rows;
      }),
      watchQuery<Payment>('payments', scoped('payments'), (rows) => {
        state.payments = rows;
      }),
      watchQuery<Attachment>('attachments', scoped('attachments'), (rows) => {
        state.attachments = rows;
      }),
      watchQuery<Feedback>('feedback', scoped('feedback'), (rows) => {
        state.feedbacks = rows;
      })
    );
  }

  // Live settings doc listener (single document)
  pendingPromises.push(
    new Promise((resolve) => {
      let settled = false;
      const unsub = onSnapshot(
        doc(db, 'settings', 'default'),
        (snap) => {
          if (snap.exists()) {
            const raw = snap.data();
            const { serverUpdatedAt: _ts, ...rest } = raw;
            state.settings = { ...DEFAULT_SETTINGS, ...(rest as Partial<SystemSettings>) };
          } else {
            state.settings = { ...DEFAULT_SETTINGS };
          }
          emitRealtimeUpdate();
          if (!settled) {
            settled = true;
            resolve();
          }
        },
        () => {
          if (!settled) {
            settled = true;
            resolve();
          }
        }
      );
      unsubscribers.push(unsub);
    })
  );

  await Promise.all(pendingPromises);
}

// =========================================================
// AUTHENTICATION FLOWS (Google Auth + Firestore Bootstrap)
// =========================================================

async function resolveStaffSessionFromFirebaseUser(fbUser: {
  uid: string;
  email: string;
  displayName: string;
}): Promise<AuthSessionUser> {
  const email = fbUser.email.trim().toLowerCase();
  const key = emailToDocId(email);
  const now = new Date().toISOString();

  // Check staff_users by emailKey or uid
  let staffDoc: StaffUser | null = null;
  const byEmailSnap = await getDoc(doc(db, 'staff_users', key)).catch(() => null);
  if (byEmailSnap && byEmailSnap.exists()) {
    const raw = byEmailSnap.data();
    staffDoc = {
      id: byEmailSnap.id,
      name: String(raw.name || fbUser.displayName || 'Staff'),
      email: String(raw.email || email),
      role: raw.role as StaffRole,
      phone: raw.phone ? String(raw.phone) : '',
      active: Boolean(raw.active),
      createdAt: String(raw.createdAt || now),
    };
  } else {
    const byUidSnap = await getDoc(doc(db, 'staff_users', fbUser.uid)).catch(() => null);
    if (byUidSnap && byUidSnap.exists()) {
      const raw = byUidSnap.data();
      staffDoc = {
        id: byUidSnap.id,
        name: String(raw.name || fbUser.displayName || 'Staff'),
        email: String(raw.email || email),
        role: raw.role as StaffRole,
        phone: raw.phone ? String(raw.phone) : '',
        active: Boolean(raw.active),
        createdAt: String(raw.createdAt || now),
      };
    }
  }

  // Bootstrap owner admin automatically if first time signing in
  if (!staffDoc && email === BOOTSTRAP_ADMIN_EMAIL) {
    const adminPayload = {
      id: key,
      uid: fbUser.uid,
      name: fbUser.displayName || 'Prestair Admin',
      email,
      role: 'admin' as StaffRole,
      phone: DEFAULT_SETTINGS.companyPhone,
      active: true,
      createdAt: now,
      serverUpdatedAt: serverTimestamp(),
    };
    try {
      await setDoc(doc(db, 'staff_users', key), adminPayload);
      // Ensure default settings doc exists in Firestore
      const settingsSnap = await getDoc(doc(db, 'settings', 'default')).catch(() => null);
      if (!settingsSnap || !settingsSnap.exists()) {
        await setDoc(doc(db, 'settings', 'default'), {
          ...DEFAULT_SETTINGS,
          serverUpdatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `staff_users/${key}`);
    }
    staffDoc = {
      id: key,
      name: adminPayload.name,
      email,
      role: 'admin',
      phone: adminPayload.phone,
      active: true,
      createdAt: now,
    };
  }

  if (!staffDoc) {
    throw new Error(
      `Account "${email}" is not registered in Prestair Staff Management. Ask Admin to add this Gmail first.`
    );
  }
  if (!staffDoc.active) {
    throw new Error('This staff account is deactivated. Contact Admin.');
  }

  const sessionUser: AuthSessionUser = {
    id: staffDoc.id,
    name: staffDoc.name,
    email: staffDoc.email,
    role: staffDoc.role,
    portal: 'staff',
  };

  await startRealtimeSync(sessionUser);
  await writeAuditLog(sessionUser, 'STAFF_LOGIN', 'auth', staffDoc.id, `Google staff sign-in (${staffDoc.role})`);
  return sessionUser;
}

async function resolveCustomerSessionFromFirebaseUser(fbUser: {
  uid: string;
  email: string;
  displayName: string;
}): Promise<AuthSessionUser> {
  const email = fbUser.email.trim().toLowerCase();
  const now = new Date().toISOString();

  // Query customer docs matching ownerEmail (could have been pre-created by Admin on device sale!)
  const q = query(collection(db, 'customers'), where('ownerEmail', '==', email), limit(5));
  const snap = await getDocs(q).catch((err) => {
    handleFirestoreError(err, OperationType.LIST, 'customers');
  });

  let customer: Customer | null = null;
  if (!snap.empty) {
    const first = snap.docs[0];
    const raw = first.data();
    customer = {
      id: first.id,
      ownerUid: fbUser.uid,
      ownerEmail: email,
      name: String(raw.name || fbUser.displayName || 'Customer'),
      contactPerson: String(raw.contactPerson || fbUser.displayName || 'Owner'),
      phone: String(raw.phone || '0000000000'),
      email,
      googleId: fbUser.uid,
      passwordConfigured: Boolean(raw.passwordConfigured),
      createdAt: String(raw.createdAt || now),
    };
    // Link Firebase UID if not already linked
    if (raw.ownerUid !== fbUser.uid) {
      await updateDoc(doc(db, 'customers', first.id), {
        ownerUid: fbUser.uid,
        googleId: fbUser.uid,
        serverUpdatedAt: serverTimestamp(),
      }).catch(() => {});
    }
  } else {
    // Auto-create fresh customer profile on first Google Sign-In
    const newId = fbUser.uid;
    const customerPayload = {
      id: newId,
      ownerUid: fbUser.uid,
      ownerEmail: email,
      name: (fbUser.displayName || email.split('@')[0]).slice(0, 160),
      contactPerson: (fbUser.displayName || 'Customer').slice(0, 120),
      phone: '0000000000',
      email,
      googleId: fbUser.uid,
      passwordConfigured: false,
      createdAt: now,
      serverUpdatedAt: serverTimestamp(),
    };
    try {
      await setDoc(doc(db, 'customers', newId), customerPayload);
      const outletId = makeId('out');
      await setDoc(doc(db, 'outlets', outletId), {
        id: outletId,
        customerId: newId,
        ownerUid: fbUser.uid,
        ownerEmail: email,
        name: `${customerPayload.name} — Main Outlet`.slice(0, 160),
        address: 'Primary Location',
        serverUpdatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `customers/${newId}`);
    }
    customer = {
      id: newId,
      ownerUid: fbUser.uid,
      ownerEmail: email,
      name: customerPayload.name,
      contactPerson: customerPayload.contactPerson,
      phone: customerPayload.phone,
      email,
      googleId: fbUser.uid,
      passwordConfigured: false,
      createdAt: now,
    };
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

  await startRealtimeSync(sessionUser);
  return sessionUser;
}

export async function signInStaffWithGoogle(): Promise<AuthSessionUser> {
  const fbUser = await signInWithGooglePopup();
  return resolveStaffSessionFromFirebaseUser(fbUser);
}

export async function signInCustomerWithGoogle(): Promise<AuthSessionUser> {
  const fbUser = await signInWithGooglePopup();
  return resolveCustomerSessionFromFirebaseUser(fbUser);
}

export async function completeCustomerPasswordSetup(params: {
  password: string;
  phone: string;
  companyName: string;
}): Promise<AuthSessionUser> {
  if (!activeUser || activeUser.portal !== 'customer' || !auth.currentUser) {
    throw new Error('Customer session required.');
  }
  const customerId = activeUser.customerId || activeUser.id;
  const cleanName = params.companyName.trim().slice(0, 160) || activeUser.name;
  const cleanPhone = params.phone.trim().slice(0, 25);
  const hash = await sha256Hex(`${activeUser.email.toLowerCase()}:${params.password}`);

  try {
    await updateDoc(doc(db, 'customers', customerId), {
      ownerUid: auth.currentUser.uid,
      name: cleanName,
      phone: cleanPhone.length >= 5 ? cleanPhone : '0000000000',
      passwordConfigured: true,
      passwordHash: hash,
      serverUpdatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `customers/${customerId}`);
  }

  activeUser = {
    ...activeUser,
    name: cleanName,
    needsPasswordSetup: false,
  };
  await writeAuditLog(activeUser, 'CUSTOMER_PASSWORD_CREATED', 'customer', customerId, 'Completed first-time password setup');
  return activeUser;
}

export function listenInitialFirebaseAuth(
  onReady: (fbUser: { uid: string; email: string; displayName: string } | null) => void
): Unsubscribe {
  return onAuthStateChanged(auth, (u) => {
    if (u && u.email && u.emailVerified) {
      onReady({ uid: u.uid, email: u.email, displayName: u.displayName || '' });
    } else {
      onReady(null);
    }
  });
}

// =========================================================
// CHUNKED FIRESTORE MEDIA UPLOAD & PLAYBACK
// (Photos, Videos, Voice Notes & PDFs identical before & after deploy!)
// =========================================================

const CHUNK_CHAR_SIZE = 500_000; // ~500 KB base64 per chunk (< 1 MiB Firestore limit)
const MAX_CLOUD_FILE_BYTES = 15 * 1024 * 1024; // 15 MB cap per media file in Firestore chunks

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function compressImageIfNeeded(file: File): Promise<File> {
  if (!file.type.startsWith('image/') || file.size <= 450_000) return file;
  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const maxDim = 1600;
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        const scale = Math.min(maxDim / width, maxDim / height);
        width = Math.round(width * scale);
        height = Math.round(height * scale);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(file);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            resolve(file);
            return;
          }
          const cleanName = file.name.replace(/\.[^.]+$/, '') + '.jpg';
          resolve(new File([blob], cleanName, { type: 'image/jpeg' }));
        },
        'image/jpeg',
        0.82
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };
    img.src = objectUrl;
  });
}

export async function resolveAttachmentMediaUrl(att: Attachment): Promise<string> {
  if (!att.fileUrl.startsWith('firestore://chunked/')) {
    return att.fileUrl;
  }
  const cached = mediaBlobUrlCache.get(att.id);
  if (cached) return cached;

  const chunkCount = Math.max(1, att.chunkCount || 1);
  const parts: string[] = [];
  for (let idx = 0; idx < chunkCount; idx++) {
    const chunkId = `${att.id}_${idx}`;
    const snap = await getDoc(doc(db, 'attachment_chunks', chunkId));
    if (!snap.exists()) {
      throw new Error(`Missing media chunk ${idx + 1} for ${att.fileName}`);
    }
    const raw = snap.data();
    parts.push(String(raw.data || ''));
  }

  const fullBase64 = parts.join('');
  const bytes = base64ToUint8Array(fullBase64);
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: att.mimeType || 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  mediaBlobUrlCache.set(att.id, url);
  return url;
}

// =========================================================
// INTERNAL HELPERS (Enrichment, Audit Logs, Notifications)
// =========================================================

function enrichComplaintFromState(complaint: Complaint): EnrichedComplaint {
  const customer = state.customers.find((c) => c.id === complaint.customerId);
  const outlet = state.outlets.find((o) => o.id === complaint.outletId);
  const device = state.devices.find((d) => d.id === complaint.deviceId);
  const quotation = state.quotations.find((q) => q.complaintId === complaint.id);
  const assignedStaff = complaint.assignedTechnicianId
    ? state.staffUsers.find((s) => s.id === complaint.assignedTechnicianId)
    : undefined;

  const visits = state.visits
    .filter((v) => v.complaintId === complaint.id)
    .map((v) => {
      if (v.technicianPhone) return v;
      const tech = state.staffUsers.find((s) => s.id === v.technicianId);
      return tech?.phone ? { ...v, technicianPhone: tech.phone } : v;
    })
    .sort((a, b) => a.visitNo - b.visitNo);

  const resolution = state.resolutions.find((r) => r.complaintId === complaint.id);
  const serviceBookEntry = state.serviceBookEntries.find((s) => s.complaintId === complaint.id);
  const payments = state.payments.filter((p) => p.complaintId === complaint.id);
  const attachments = state.attachments.filter((a) => a.complaintId === complaint.id);
  const feedback = state.feedbacks.find((f) => f.complaintId === complaint.id);

  const ageDays = computeAgeDays(complaint.createdAt);
  const slaBreached = isSlaBreached(complaint, state.settings.slaThresholdDays);
  const resolutionUpdateLabel = getResolutionUpdateLabel(complaint.status, visits.length);

  return {
    ...complaint,
    assignedTechnicianPhone: complaint.assignedTechnicianPhone || assignedStaff?.phone || '',
    customer,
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

async function writeAuditLog(
  user: AuthSessionUser,
  action: string,
  entity: string,
  entityId: string,
  details: string
): Promise<void> {
  if (!auth.currentUser) return;
  const id = makeId('aud');
  try {
    await setDoc(doc(db, 'audit_logs', id), {
      id,
      actorUid: auth.currentUser.uid,
      userId: user.id,
      userName: user.name.slice(0, 120),
      userRole: user.role,
      action: action.slice(0, 120),
      entity: entity.slice(0, 60),
      entityId: entityId.slice(0, 128),
      details: details.slice(0, 1000),
      timestamp: new Date().toISOString(),
      serverUpdatedAt: serverTimestamp(),
    });
  } catch (err) {
    console.error('Audit log write skipped:', err);
  }
}

async function writeNotification(params: {
  userId: string;
  recipient: string;
  channels: Array<'WhatsApp' | 'Email'>;
  template: string;
  message: string;
  complaintNo?: string;
}): Promise<void> {
  if (!auth.currentUser) return;
  const now = new Date().toISOString();
  for (const channel of params.channels) {
    const id = makeId('not');
    try {
      await setDoc(
        doc(db, 'notifications', id),
        stripUndefined({
          id,
          userId: params.userId,
          recipient: params.recipient.slice(0, 200),
          channel,
          template: params.template.slice(0, 80),
          message: params.message.slice(0, 1500),
          status: 'Sent',
          sentAt: now,
          complaintNo: params.complaintNo,
          serverUpdatedAt: serverTimestamp(),
        })
      );
    } catch (err) {
      console.error('Notification log skipped:', err);
    }
  }
}

function getLast6MonthKeys(): Array<{ key: string; label: string; total: number; resolved: number }> {
  const now = new Date();
  const res: Array<{ key: string; label: string; total: number; resolved: number }> = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    const label = d.toLocaleDateString('en-IN', { month: 'short', year: '2-digit', timeZone: 'UTC' });
    res.push({ key, label, total: 0, resolved: 0 });
  }
  return res;
}

function requireStaffRole(user: AuthSessionUser) {
  if (user.portal !== 'staff') throw new Error('Staff access required.');
}

// =========================================================
// FULL REAL-TIME FIRESTORE API DISPATCHER
// =========================================================

export async function handleFirestoreFileUpload<T>(
  rawPath: string,
  files: File[],
  extraFields: Record<string, string> = {}
): Promise<T> {
  const user = activeUser;
  if (!user || !auth.currentUser) throw new Error('Please sign in first.');

  const match = rawPath.match(/^\/api\/complaints\/([^/]+)\/attachments$/);
  if (!match) throw new Error(`Unsupported upload route: ${rawPath}`);

  const complaintId = decodeURIComponent(match[1]);
  const complaint = state.complaints.find((c) => c.id === complaintId);
  if (!complaint) throw new Error('Complaint not found.');

  const ownerEmail = (complaint.ownerEmail || user.email).toLowerCase();
  const ownerUid = complaint.ownerUid || (user.portal === 'customer' ? auth.currentUser.uid : '');

  const existing = state.attachments.filter((a) => a.complaintId === complaint.id);
  let photoCount = existing.filter((a) => a.fileType === 'photo').length;
  let videoCount = existing.filter((a) => a.fileType === 'video').length;

  const isSignedReport = extraFields.fileType === 'signed_report';
  const createdAttachments: Attachment[] = [];

  for (const rawFile of files) {
    const file = await compressImageIfNeeded(rawFile);
    if (file.size > MAX_CLOUD_FILE_BYTES) {
      throw new Error(`"${file.name}" is larger than 15 MB. Please record a shorter clip or smaller file.`);
    }

    let fileType: Attachment['fileType'] = 'service_report';
    if (isSignedReport) {
      fileType = 'signed_report';
    } else if (file.type.startsWith('image/')) {
      photoCount += 1;
      if (photoCount > 5) throw new Error('Maximum 5 photos allowed per complaint.');
      fileType = 'photo';
    } else if (file.type.startsWith('video/')) {
      videoCount += 1;
      if (videoCount > 2) throw new Error('Maximum 2 videos allowed per complaint.');
      fileType = 'video';
    } else if (file.type.startsWith('audio/')) {
      fileType = 'audio';
    }

    const buffer = await file.arrayBuffer();
    const base64 = arrayBufferToBase64(buffer);
    const chunks: string[] = [];
    for (let i = 0; i < base64.length; i += CHUNK_CHAR_SIZE) {
      chunks.push(base64.slice(i, i + CHUNK_CHAR_SIZE));
    }
    if (chunks.length === 0) chunks.push('');
    if (chunks.length >= 40) {
      throw new Error(`"${file.name}" exceeds cloud storage chunk limit.`);
    }

    const attId = makeId('att');
    const now = new Date().toISOString();
    const attachmentDoc = stripUndefined({
      id: attId,
      complaintId: complaint.id,
      ownerUid: ownerUid || undefined,
      ownerEmail,
      fileUrl: `firestore://chunked/${attId}`,
      fileName: file.name.slice(0, 200),
      fileType,
      mimeType: (file.type || 'application/octet-stream').slice(0, 100),
      sizeBytes: file.size,
      chunkCount: chunks.length,
      uploadedBy: user.id,
      uploadedAt: now,
      serverUpdatedAt: serverTimestamp(),
    });

    try {
      // 1. Write metadata doc first (required by attachment_chunks security rule exists check)
      await setDoc(doc(db, 'attachments', attId), attachmentDoc);

      // 2. Write immutable chunks
      for (let idx = 0; idx < chunks.length; idx++) {
        const chunkId = `${attId}_${idx}`;
        await setDoc(
          doc(db, 'attachment_chunks', chunkId),
          stripUndefined({
            attachmentId: attId,
            ownerUid: ownerUid || undefined,
            ownerEmail,
            index: idx,
            data: chunks[idx],
            serverUpdatedAt: serverTimestamp(),
          })
        );
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `attachments/${attId}`);
    }

    const created: Attachment = {
      id: attId,
      complaintId: complaint.id,
      ownerUid: ownerUid || undefined,
      ownerEmail,
      fileUrl: `firestore://chunked/${attId}`,
      fileName: file.name.slice(0, 200),
      fileType,
      mimeType: file.type || 'application/octet-stream',
      sizeBytes: file.size,
      chunkCount: chunks.length,
      uploadedBy: user.id,
      uploadedAt: now,
    };
    createdAttachments.push(created);

    // If signed report, update or create service_book_entries
    if (isSignedReport) {
      const existingSb = state.serviceBookEntries.find((s) => s.complaintId === complaint.id);
      const sbId = existingSb?.id || makeId('sb');
      const dev = state.devices.find((d) => d.id === complaint.deviceId);
      await setDoc(
        doc(db, 'service_book_entries', sbId),
        stripUndefined({
          id: sbId,
          complaintId: complaint.id,
          ownerUid: ownerUid || undefined,
          ownerEmail,
          serialNo: existingSb?.serialNo || dev?.serialNo || '',
          bookNo: existingSb?.bookNo || dev?.serviceBookNo || '',
          sNo: existingSb?.sNo || '',
          entryDate: existingSb?.entryDate || now.slice(0, 10),
          reportUrl: existingSb?.reportUrl || '',
          signedReportUrl: `firestore://chunked/${attId}`,
          serverUpdatedAt: serverTimestamp(),
        })
      ).catch((err) => handleFirestoreError(err, OperationType.WRITE, `service_book_entries/${sbId}`));
    }
  }

  // Optimistically include created attachments for immediate return
  const mergedAttachments = [
    ...state.attachments.filter((a) => !createdAttachments.some((c) => c.id === a.id)),
    ...createdAttachments,
  ];
  state.attachments = mergedAttachments;

  await writeAuditLog(
    user,
    'UPLOAD_ATTACHMENTS',
    'attachment',
    complaint.complaintNo,
    `Uploaded ${createdAttachments.length} file(s) to Firestore cloud storage`
  );

  return {
    attachments: createdAttachments,
    complaint: enrichComplaintFromState(complaint),
  } as T;
}

export async function handleFirestoreApiRequest<T>(
  rawPath: string,
  options: RequestInit = {}
): Promise<T> {
  const user = activeUser;
  if (!user || !auth.currentUser) {
    throw new Error('Authentication required. Please sign in with Google.');
  }

  const method = (options.method || 'GET').toUpperCase();
  const url = new URL(rawPath, 'https://prestair.local');
  const pathname = url.pathname;
  const body =
    typeof options.body === 'string' && options.body.trim().length > 0
      ? (JSON.parse(options.body) as Record<string, unknown>)
      : {};

  // ---------------------------------------------------------
  // CUSTOMER PORTAL
  // ---------------------------------------------------------
  if (method === 'GET' && pathname === '/api/customer/portal') {
    const customer =
      state.customers.find((c) => c.id === (user.customerId || user.id)) ||
      state.customers.find((c) => c.email.toLowerCase() === user.email.toLowerCase());
    if (!customer) throw new Error('Customer profile not found.');

    const outlets = state.outlets.filter((o) => o.customerId === customer.id);
    const devices = state.devices
      .filter((d) => d.customerId === customer.id)
      .map((d) => ({
        ...d,
        outlet: outlets.find((o) => o.id === d.outletId),
        warrantyStatus: computeWarrantyStatus(d.warrantyEnd),
        complaintCount: state.complaints.filter((c) => c.deviceId === d.id).length,
      }));
    const complaints = state.complaints
      .filter((c) => c.customerId === customer.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((c) => enrichComplaintFromState(c));

    return {
      customer,
      outlets,
      devices,
      complaints,
      company: state.settings,
    } as T;
  }

  // ---------------------------------------------------------
  // DASHBOARD (100% Real Data — Zero Hardcoded Mock Months)
  // ---------------------------------------------------------
  if (method === 'GET' && pathname === '/api/dashboard') {
    requireStaffRole(user);
    let list = state.complaints.map((c) => enrichComplaintFromState(c));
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

    const paymentsReceived = state.payments
      .filter((p) => p.status === 'Received')
      .reduce((acc, p) => acc + p.amount, 0);
    const paymentsPending = state.payments
      .filter((p) => p.status !== 'Received')
      .reduce((acc, p) => acc + p.amount, 0);

    const bucketCounts: Record<string, number> = {
      '0-3': 0,
      '4-7': 0,
      '8-15': 0,
      '16-30': 0,
      '30+': 0,
    };
    for (const c of list) {
      if (pendingStatuses.has(c.status)) {
        bucketCounts[getAgeingBucket(c.ageDays)] += 1;
      }
    }

    const ageingBuckets = Object.entries(bucketCounts).map(([bucket, count]) => ({
      bucket: `${bucket} days`,
      count,
    }));

    const months = getLast6MonthKeys();
    for (const c of list) {
      const ym = c.createdAt.slice(0, 7);
      const entry = months.find((m) => m.key === ym);
      if (entry) {
        entry.total += 1;
        if (c.status === 'Resolved' || c.status === 'Closed') entry.resolved += 1;
      }
    }

    const slaBreachedList = list.filter((c) => c.slaBreached);

    return {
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
      recentComplaints: [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 8),
      slaBreachedList,
    } as T;
  }

  // ---------------------------------------------------------
  // COMPLAINTS LIST & CREATE
  // ---------------------------------------------------------
  if (method === 'GET' && pathname === '/api/complaints') {
    let list = state.complaints.map((c) => enrichComplaintFromState(c));

    if (user.portal === 'customer') {
      list = list.filter((c) => c.customerId === (user.customerId || user.id));
    } else if (user.role === 'technician' && url.searchParams.get('scope') !== 'all') {
      list = list.filter((c) => c.assignedTechnicianId === user.id || !c.assignedTechnicianId);
    }

    const search = (url.searchParams.get('search') || '').trim().toLowerCase();
    const status = url.searchParams.get('status') || '';
    const warranty = url.searchParams.get('warranty') || '';
    const technicianId = url.searchParams.get('technicianId') || '';
    const dateFrom = url.searchParams.get('dateFrom') || '';
    const dateTo = url.searchParams.get('dateTo') || '';
    const priority = url.searchParams.get('priority') || '';

    if (search) {
      list = list.filter((c) =>
        [
          c.complaintNo,
          c.customer?.name,
          c.outlet?.name,
          c.customer?.phone,
          c.device?.productName,
          c.device?.serialNo,
          c.issueSummary,
          c.assignedTechnicianName,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(search)
      );
    }
    if (status && status !== 'All') list = list.filter((c) => c.status === status);
    if (warranty && warranty !== 'All') list = list.filter((c) => c.warrantyStatus === warranty);
    if (technicianId && technicianId !== 'All') list = list.filter((c) => c.assignedTechnicianId === technicianId);
    if (priority && priority !== 'All') list = list.filter((c) => c.priority === priority);
    if (dateFrom) list = list.filter((c) => c.createdAt.slice(0, 10) >= dateFrom);
    if (dateTo) list = list.filter((c) => c.createdAt.slice(0, 10) <= dateTo);

    list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
    const pageSize = Math.min(500, Math.max(1, Number(url.searchParams.get('pageSize')) || 25));
    const start = (page - 1) * pageSize;

    return {
      total: list.length,
      page,
      pageSize,
      items: list.slice(start, start + pageSize),
    } as T;
  }

  if (method === 'POST' && pathname === '/api/complaints') {
    const deviceId = String(body.deviceId || '');
    const outletId = String(body.outletId || '');
    const customerIdInput = String(body.customerId || '');
    const type = (String(body.type || 'Other') as ComplaintType);
    const issueSummary = String(body.issueSummary || '').trim();
    const description = String(body.description || '').trim();
    const priority = (String(body.priority || 'Medium') as PriorityLevel);
    const warrantyOverride = body.warrantyStatus as 'In Warranty' | 'Out of Warranty' | undefined;

    if (!deviceId || !description) {
      throw new Error('Device and complaint description are required.');
    }

    const device = state.devices.find((d) => d.id === deviceId);
    if (!device) throw new Error('Selected device was not found.');

    const resolvedCustomerId =
      user.portal === 'customer' ? user.customerId || user.id : customerIdInput || device.customerId;
    if (user.portal === 'customer' && device.customerId !== resolvedCustomerId) {
      throw new Error('You can only raise complaints for your own devices.');
    }

    const customer = state.customers.find((c) => c.id === resolvedCustomerId);
    const ownerEmail = (customer?.email || device.ownerEmail || user.email).toLowerCase();
    const ownerUid = customer?.ownerUid || device.ownerUid || (user.portal === 'customer' ? auth.currentUser.uid : '');

    const now = new Date();
    const complaintNo = generateComplaintNumber(
      now,
      state.complaints.map((c) => c.complaintNo),
      state.settings.complaintNoFormat
    );
    const computedWarranty = warrantyOverride || computeWarrantyStatus(device.warrantyEnd, now);
    const id = makeId('cmp');
    const nowIso = now.toISOString();

    const newComplaint: Complaint = {
      id,
      complaintNo,
      customerId: resolvedCustomerId,
      ownerUid: ownerUid || undefined,
      ownerEmail,
      outletId: outletId || device.outletId,
      deviceId: device.id,
      type,
      issueSummary: (issueSummary || `${device.productName} — ${type}`).slice(0, 240),
      description: description.slice(0, 2500),
      status: 'New',
      warrantyStatus: computedWarranty,
      priority,
      escalated: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    try {
      await setDoc(
        doc(db, 'complaints', id),
        stripUndefined({ ...newComplaint, serverUpdatedAt: serverTimestamp() })
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `complaints/${id}`);
    }

    state.complaints = [newComplaint, ...state.complaints];

    if (customer) {
      await writeNotification({
        userId: user.portal === 'customer' ? auth.currentUser.uid : customer.id,
        recipient: `${customer.phone} / ${customer.email}`,
        channels: ['WhatsApp', 'Email'],
        template: 'complaint_registered',
        message: state.settings.notificationTemplates.complaintRegistered
          .replace('{{customer}}', customer.name)
          .replace('{{complaintNo}}', complaintNo)
          .replace('{{device}}', device.productName),
        complaintNo,
      });
    }

    await writeAuditLog(
      user,
      'CREATE_COMPLAINT',
      'complaint',
      complaintNo,
      `Registered ${complaintNo} (${computedWarranty}) for ${device.productName}`
    );

    return { complaint: enrichComplaintFromState(newComplaint) } as T;
  }

  // ---------------------------------------------------------
  // SINGLE COMPLAINT ROUTES
  // ---------------------------------------------------------
  const cmpDetailMatch = pathname.match(/^\/api\/complaints\/([^/]+)$/);
  if (method === 'GET' && cmpDetailMatch) {
    const id = decodeURIComponent(cmpDetailMatch[1]);
    const cmp = state.complaints.find((c) => c.id === id);
    if (!cmp) throw new Error('Complaint not found.');
    if (user.portal === 'customer' && cmp.customerId !== (user.customerId || user.id)) {
      throw new Error('Forbidden.');
    }
    const auditLogs = state.auditLogs
      .filter((a) => a.entityId === cmp.complaintNo || a.entityId === cmp.id)
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    return { complaint: enrichComplaintFromState(cmp), auditLogs } as T;
  }

  const cmpStatusMatch = pathname.match(/^\/api\/complaints\/([^/]+)\/status$/);
  if ((method === 'PATCH' || method === 'POST') && cmpStatusMatch) {
    requireStaffRole(user);
    const id = decodeURIComponent(cmpStatusMatch[1]);
    const cmp = state.complaints.find((c) => c.id === id);
    if (!cmp) throw new Error('Complaint not found.');

    const nextStatus = String(body.status || '') as ComplaintStatus;
    const reopenReason = body.reopenReason ? String(body.reopenReason) : undefined;
    const priority = body.priority ? (String(body.priority) as PriorityLevel) : undefined;
    const warrantyStatus = body.warrantyStatus as 'In Warranty' | 'Out of Warranty' | undefined;

    const quotation = state.quotations.find((q) => q.complaintId === cmp.id);
    const resolution = state.resolutions.find((r) => r.complaintId === cmp.id);
    const serviceBook = state.serviceBookEntries.find((s) => s.complaintId === cmp.id);

    if (nextStatus && nextStatus !== cmp.status) {
      if (nextStatus === 'Closed' && user.role !== 'admin' && user.role !== 'manager') {
        throw new Error('Only Admin or Service Manager can close complaints.');
      }
      if (nextStatus === 'Reopened' && !hasPermission(user.role, 'edit_complaint')) {
        throw new Error('Permission denied for reopening complaints.');
      }
      const device = state.devices.find((d) => d.id === cmp.deviceId);
      const hasSignedReportAttachment = state.attachments.some(
        (a) => a.complaintId === cmp.id && a.fileType === 'signed_report'
      );
      const check = validateStatusTransition({
        complaint: { ...cmp, warrantyStatus: warrantyStatus || cmp.warrantyStatus },
        nextStatus,
        quotation,
        resolution,
        serviceBookEntry: serviceBook,
        device,
        hasSignedReportAttachment,
        reopenReason,
      });
      if (!check.valid) throw new Error(check.error || 'Invalid status transition.');
    }

    const now = new Date().toISOString();
    const updates: Record<string, unknown> = {
      updatedAt: now,
      serverUpdatedAt: serverTimestamp(),
    };
    if (warrantyStatus) updates.warrantyStatus = warrantyStatus;
    if (priority) updates.priority = priority;
    if (nextStatus) {
      updates.status = nextStatus;
      if (nextStatus === 'Resolved') updates.resolvedAt = now;
      if (nextStatus === 'Closed') updates.closedAt = now;
      if (nextStatus === 'Reopened' && reopenReason) updates.reopenReason = reopenReason.trim().slice(0, 500);
    }

    try {
      await updateDoc(doc(db, 'complaints', cmp.id), updates);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `complaints/${cmp.id}`);
    }

    const updatedCmp: Complaint = {
      ...cmp,
      warrantyStatus: warrantyStatus || cmp.warrantyStatus,
      priority: priority || cmp.priority,
      status: nextStatus || cmp.status,
      reopenReason: nextStatus === 'Reopened' && reopenReason ? reopenReason.trim() : cmp.reopenReason,
      resolvedAt: nextStatus === 'Resolved' ? now : cmp.resolvedAt,
      closedAt: nextStatus === 'Closed' ? now : cmp.closedAt,
      updatedAt: now,
    };
    state.complaints = state.complaints.map((c) => (c.id === cmp.id ? updatedCmp : c));

    await writeAuditLog(
      user,
      'UPDATE_COMPLAINT_STATUS',
      'complaint',
      cmp.complaintNo,
      `Status changed from ${cmp.status} to ${updatedCmp.status}`
    );

    return { complaint: enrichComplaintFromState(updatedCmp) } as T;
  }

  const cmpAssignMatch = pathname.match(/^\/api\/complaints\/([^/]+)\/assign$/);
  if (method === 'POST' && cmpAssignMatch) {
    requireStaffRole(user);
    if (!hasPermission(user.role, 'assign_technician')) {
      throw new Error('Permission denied to assign technicians.');
    }
    const id = decodeURIComponent(cmpAssignMatch[1]);
    const cmp = state.complaints.find((c) => c.id === id);
    if (!cmp) throw new Error('Complaint not found.');

    const quotation = state.quotations.find((q) => q.complaintId === cmp.id);
    const gate = canAssignTechnician(cmp, quotation);
    if (!gate.allowed) throw new Error(gate.reason || 'Cannot assign technician yet.');

    const technicianId = String(body.technicianId || '');
    const tech = state.staffUsers.find((u) => u.id === technicianId && u.role === 'technician');
    if (!tech) throw new Error('Selected technician not found.');

    const now = new Date().toISOString();
    const nextStatus: ComplaintStatus =
      ['New', 'Warranty Verified', 'Approved', 'Reopened'].includes(cmp.status)
        ? 'Technician Assigned'
        : cmp.status;

    const techPhone = (tech.phone || '').trim();

    try {
      await updateDoc(doc(db, 'complaints', cmp.id), {
        assignedTechnicianId: tech.id,
        assignedTechnicianName: tech.name,
        assignedTechnicianPhone: techPhone,
        status: nextStatus,
        updatedAt: now,
        serverUpdatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `complaints/${cmp.id}`);
    }

    const updatedCmp: Complaint = {
      ...cmp,
      assignedTechnicianId: tech.id,
      assignedTechnicianName: tech.name,
      assignedTechnicianPhone: techPhone,
      status: nextStatus,
      updatedAt: now,
    };
    state.complaints = state.complaints.map((c) => (c.id === cmp.id ? updatedCmp : c));

    const customer = state.customers.find((c) => c.id === cmp.customerId);
    if (customer) {
      await writeNotification({
        userId: customer.id,
        recipient: `${customer.phone} / ${customer.email}`,
        channels: ['WhatsApp', 'Email'],
        template: 'technician_assigned',
        message: state.settings.notificationTemplates.technicianAssigned
          .replace('{{technician}}', tech.name)
          .replace('{{technicianPhone}}', techPhone || state.settings.companyPhone)
          .replace('{{complaintNo}}', cmp.complaintNo),
        complaintNo: cmp.complaintNo,
      });
    }

    await writeAuditLog(
      user,
      'ASSIGN_TECHNICIAN',
      'complaint',
      cmp.complaintNo,
      `Assigned technician ${tech.name}${techPhone ? ` (${techPhone})` : ''}`
    );

    return { complaint: enrichComplaintFromState(updatedCmp) } as T;
  }

  const cmpQuoteMatch = pathname.match(/^\/api\/complaints\/([^/]+)\/quotation$/);
  if ((method === 'PUT' || method === 'POST') && cmpQuoteMatch) {
    requireStaffRole(user);
    if (!hasPermission(user.role, 'manage_quotations')) {
      throw new Error('Permission denied for quotations.');
    }
    const id = decodeURIComponent(cmpQuoteMatch[1]);
    const cmp = state.complaints.find((c) => c.id === id);
    if (!cmp) throw new Error('Complaint not found.');

    const warrantyStatus = body.warrantyStatus as 'In Warranty' | 'Out of Warranty' | undefined;
    const effectiveWarranty = warrantyStatus || cmp.warrantyStatus;
    const now = new Date().toISOString();
    const existingQ = state.quotations.find((q) => q.complaintId === cmp.id);

    const approval =
      (body.customerApproval as Quotation['customerApproval']) || existingQ?.customerApproval || 'Pending';
    const isSubmitted =
      body.submitted !== undefined ? Boolean(body.submitted) : existingQ?.submitted ?? false;
    const derivedStatus: Quotation['status'] =
      approval === 'Approved'
        ? 'Approved'
        : approval === 'Rejected'
          ? 'Rejected'
          : isSubmitted
            ? 'Submitted'
            : 'Pending';

    const ownerEmail = (cmp.ownerEmail || user.email).toLowerCase();
    const ownerUid = cmp.ownerUid;

    const qtId = existingQ?.id || makeId('qt');
    const quotation: Quotation = {
      id: qtId,
      complaintId: cmp.id,
      quotationNo: String(body.quotationNo || existingQ?.quotationNo || `QT-${Date.now().toString().slice(-6)}`).trim(),
      amount: Number(body.amount ?? existingQ?.amount ?? 0) || 0,
      date: String(body.date || existingQ?.date || now.slice(0, 10)),
      required: body.required !== undefined ? Boolean(body.required) : effectiveWarranty === 'Out of Warranty',
      submitted: isSubmitted,
      status: derivedStatus,
      customerApproval: approval,
      serviceChargesNote: String(body.serviceChargesNote ?? existingQ?.serviceChargesNote ?? '').trim(),
      updatedAt: now,
    };

    try {
      await setDoc(
        doc(db, 'quotations', qtId),
        stripUndefined({ ...quotation, ownerUid, ownerEmail, serverUpdatedAt: serverTimestamp() })
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `quotations/${qtId}`);
    }

    let nextStatus = cmp.status;
    if (effectiveWarranty === 'Out of Warranty') {
      if (approval === 'Approved' && ['New', 'Warranty Verified', 'Quotation Pending', 'Quotation Submitted', 'Rejected'].includes(cmp.status)) {
        nextStatus = 'Approved';
        const existingPay = state.payments.find((p) => p.complaintId === cmp.id);
        if (!existingPay && quotation.amount > 0) {
          const payId = makeId('pay');
          const payDoc: Payment = {
            id: payId,
            complaintId: cmp.id,
            quotationId: quotation.id,
            amount: quotation.amount,
            status: 'Pending',
            receivedAt: '',
            mode: '',
            notes: `Auto-generated from approved quotation ${quotation.quotationNo}`,
          };
          await setDoc(
            doc(db, 'payments', payId),
            stripUndefined({ ...payDoc, ownerUid, ownerEmail, serverUpdatedAt: serverTimestamp() })
          ).catch(() => {});
          state.payments = [...state.payments, payDoc];
        }
      } else if (approval === 'Rejected') {
        nextStatus = 'Rejected';
      } else if (isSubmitted && ['New', 'Warranty Verified', 'Quotation Pending'].includes(cmp.status)) {
        nextStatus = 'Quotation Submitted';
      } else if (quotation.required && ['New', 'Warranty Verified'].includes(cmp.status)) {
        nextStatus = 'Quotation Pending';
      }
    } else if (cmp.status === 'New') {
      nextStatus = 'Warranty Verified';
    }

    await updateDoc(doc(db, 'complaints', cmp.id), {
      warrantyStatus: effectiveWarranty,
      status: nextStatus,
      updatedAt: now,
      serverUpdatedAt: serverTimestamp(),
    });

    state.quotations = existingQ
      ? state.quotations.map((q) => (q.id === qtId ? quotation : q))
      : [...state.quotations, quotation];
    const updatedCmp: Complaint = { ...cmp, warrantyStatus: effectiveWarranty, status: nextStatus, updatedAt: now };
    state.complaints = state.complaints.map((c) => (c.id === cmp.id ? updatedCmp : c));

    await writeAuditLog(
      user,
      'UPDATE_QUOTATION',
      'quotation',
      quotation.quotationNo,
      `Complaint ${cmp.complaintNo}: ${effectiveWarranty}, ₹${quotation.amount}, Approval: ${quotation.customerApproval}`
    );

    return { complaint: enrichComplaintFromState(updatedCmp) } as T;
  }

  const cmpVisitMatch = pathname.match(/^\/api\/complaints\/([^/]+)\/visits$/);
  if (method === 'POST' && cmpVisitMatch) {
    requireStaffRole(user);
    if (!hasPermission(user.role, 'log_visit')) throw new Error('Permission denied to log visits.');
    const id = decodeURIComponent(cmpVisitMatch[1]);
    const cmp = state.complaints.find((c) => c.id === id);
    if (!cmp) throw new Error('Complaint not found.');

    const quotation = state.quotations.find((q) => q.complaintId === cmp.id);
    const gate = canAssignTechnician(cmp, quotation);
    if (!gate.allowed) throw new Error(gate.reason || 'Quotation approval required first.');

    const date = String(body.date || '');
    if (!date) throw new Error('Visit date is required.');

    const resolvedTechId =
      String(body.technicianId || '') || cmp.assignedTechnicianId || (user.role === 'technician' ? user.id : '');
    const tech = state.staffUsers.find((u) => u.id === resolvedTechId);
    if (!tech) throw new Error('Please assign a technician for the visit.');

    const existingVisits = state.visits.filter((v) => v.complaintId === cmp.id);
    const visitNo = existingVisits.length + 1;
    const now = new Date().toISOString();
    const visitId = makeId('vis');
    const techPhone = (tech.phone || '').trim();
    const ownerEmail = (cmp.ownerEmail || user.email).toLowerCase();

    const newVisit: Visit = {
      id: visitId,
      complaintId: cmp.id,
      ownerUid: cmp.ownerUid,
      ownerEmail,
      visitNo,
      date,
      technicianId: tech.id,
      technicianName: tech.name,
      technicianPhone: techPhone,
      completed: Boolean(body.completed),
      resolved: Boolean(body.resolved),
      nextVisitDate: String(body.nextVisitDate || ''),
      reasonPending: (String(body.reasonPending || '') as Visit['reasonPending']),
      notes: String(body.notes || '').trim().slice(0, 1500),
      createdAt: now,
    };

    try {
      await setDoc(
        doc(db, 'visits', visitId),
        stripUndefined({ ...newVisit, serverUpdatedAt: serverTimestamp() })
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `visits/${visitId}`);
    }

    const nextStatus: ComplaintStatus = newVisit.resolved
      ? 'Resolved'
      : newVisit.completed
        ? 'Visit Done'
        : 'Visit Scheduled';

    await updateDoc(
      doc(db, 'complaints', cmp.id),
      stripUndefined({
        assignedTechnicianId: tech.id,
        assignedTechnicianName: tech.name,
        assignedTechnicianPhone: techPhone,
        status: nextStatus,
        resolvedAt: newVisit.resolved ? now : undefined,
        updatedAt: now,
        serverUpdatedAt: serverTimestamp(),
      })
    );

    state.visits = [...state.visits, newVisit];
    const updatedCmp: Complaint = {
      ...cmp,
      assignedTechnicianId: tech.id,
      assignedTechnicianName: tech.name,
      assignedTechnicianPhone: techPhone,
      status: nextStatus,
      resolvedAt: newVisit.resolved ? now : cmp.resolvedAt,
      updatedAt: now,
    };
    state.complaints = state.complaints.map((c) => (c.id === cmp.id ? updatedCmp : c));

    const customer = state.customers.find((c) => c.id === cmp.customerId);
    if (customer) {
      await writeNotification({
        userId: customer.id,
        recipient: `${customer.phone} / ${customer.email}`,
        channels: ['WhatsApp', 'Email'],
        template: newVisit.resolved ? 'complaint_resolved' : 'visit_scheduled',
        message: (newVisit.resolved
          ? state.settings.notificationTemplates.complaintResolved
          : state.settings.notificationTemplates.visitScheduled
        )
          .replace('{{complaintNo}}', cmp.complaintNo)
          .replace('{{visitDate}}', date)
          .replace('{{technician}}', tech.name)
          .replace('{{technicianPhone}}', techPhone || state.settings.companyPhone),
        complaintNo: cmp.complaintNo,
      });
    }

    await writeAuditLog(
      user,
      'LOG_SERVICE_VISIT',
      'visit',
      cmp.complaintNo,
      `Visit #${visitNo} on ${date} by ${tech.name}${techPhone ? ` (${techPhone})` : ''}`
    );

    return { complaint: enrichComplaintFromState(updatedCmp) } as T;
  }

  const cmpResMatch = pathname.match(/^\/api\/complaints\/([^/]+)\/resolution$/);
  if ((method === 'PUT' || method === 'POST') && cmpResMatch) {
    requireStaffRole(user);
    if (!hasPermission(user.role, 'edit_resolution')) throw new Error('Permission denied.');
    const id = decodeURIComponent(cmpResMatch[1]);
    const cmp = state.complaints.find((c) => c.id === id);
    if (!cmp) throw new Error('Complaint not found.');

    const now = new Date().toISOString();
    const existingRes = state.resolutions.find((r) => r.complaintId === cmp.id);
    const resId = existingRes?.id || makeId('res');
    const ownerEmail = (cmp.ownerEmail || user.email).toLowerCase();

    const resolution: Resolution = {
      id: resId,
      complaintId: cmp.id,
      problemIdentified: String(body.problemIdentified ?? existingRes?.problemIdentified ?? '').trim(),
      resolutionDone: String(body.resolutionDone ?? existingRes?.resolutionDone ?? '').trim(),
      partsReplaced: String(body.partsReplaced ?? existingRes?.partsReplaced ?? '').trim(),
      visitedBy: String(body.visitedBy ?? existingRes?.visitedBy ?? cmp.assignedTechnicianName ?? user.name).trim(),
      dateResolved: String(body.dateResolved ?? existingRes?.dateResolved ?? now.slice(0, 10)),
      customerConfirmation:
        body.customerConfirmation !== undefined
          ? Boolean(body.customerConfirmation)
          : existingRes?.customerConfirmation ?? false,
      remarks: String(body.remarks ?? existingRes?.remarks ?? '').trim(),
      updatedAt: now,
    };

    try {
      await setDoc(
        doc(db, 'resolutions', resId),
        stripUndefined({ ...resolution, ownerUid: cmp.ownerUid, ownerEmail, serverUpdatedAt: serverTimestamp() })
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `resolutions/${resId}`);
    }

    const shouldResolve =
      Boolean(resolution.problemIdentified && resolution.resolutionDone) &&
      !['Resolved', 'Closed'].includes(cmp.status);
    if (shouldResolve) {
      await updateDoc(doc(db, 'complaints', cmp.id), {
        status: 'Resolved',
        resolvedAt: now,
        updatedAt: now,
        serverUpdatedAt: serverTimestamp(),
      });
    }

    state.resolutions = existingRes
      ? state.resolutions.map((r) => (r.id === resId ? resolution : r))
      : [...state.resolutions, resolution];
    const updatedCmp: Complaint = shouldResolve
      ? { ...cmp, status: 'Resolved', resolvedAt: now, updatedAt: now }
      : { ...cmp, updatedAt: now };
    state.complaints = state.complaints.map((c) => (c.id === cmp.id ? updatedCmp : c));

    await writeAuditLog(user, 'UPDATE_RESOLUTION', 'resolution', cmp.complaintNo, 'Updated resolution details');
    return { complaint: enrichComplaintFromState(updatedCmp) } as T;
  }

  const cmpSbMatch = pathname.match(/^\/api\/complaints\/([^/]+)\/service-book$/);
  if ((method === 'PUT' || method === 'POST') && cmpSbMatch) {
    requireStaffRole(user);
    if (!hasPermission(user.role, 'edit_service_book')) throw new Error('Permission denied.');
    const id = decodeURIComponent(cmpSbMatch[1]);
    const cmp = state.complaints.find((c) => c.id === id);
    if (!cmp) throw new Error('Complaint not found.');

    const now = new Date().toISOString();
    const existingSb = state.serviceBookEntries.find((s) => s.complaintId === cmp.id);
    const sbId = existingSb?.id || makeId('sb');
    const ownerEmail = (cmp.ownerEmail || user.email).toLowerCase();

    const entry: ServiceBookEntry = {
      id: sbId,
      complaintId: cmp.id,
      serialNo: String(body.serialNo ?? existingSb?.serialNo ?? '').trim(),
      bookNo: String(body.bookNo ?? existingSb?.bookNo ?? '').trim(),
      sNo: String(body.sNo ?? existingSb?.sNo ?? '').trim(),
      entryDate: String(body.entryDate ?? existingSb?.entryDate ?? now.slice(0, 10)),
      reportUrl: String(body.reportUrl ?? existingSb?.reportUrl ?? '').trim(),
      signedReportUrl: String(body.signedReportUrl ?? existingSb?.signedReportUrl ?? '').trim(),
    };

    try {
      await setDoc(
        doc(db, 'service_book_entries', sbId),
        stripUndefined({ ...entry, ownerUid: cmp.ownerUid, ownerEmail, serverUpdatedAt: serverTimestamp() })
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `service_book_entries/${sbId}`);
    }

    state.serviceBookEntries = existingSb
      ? state.serviceBookEntries.map((s) => (s.id === sbId ? entry : s))
      : [...state.serviceBookEntries, entry];

    await writeAuditLog(user, 'UPDATE_SERVICE_BOOK', 'service_book', cmp.complaintNo, `Book ${entry.bookNo} / S.No ${entry.sNo}`);
    return { complaint: enrichComplaintFromState(cmp) } as T;
  }

  const cmpConfirmMatch = pathname.match(/^\/api\/complaints\/([^/]+)\/confirm$/);
  if (method === 'POST' && cmpConfirmMatch) {
    const id = decodeURIComponent(cmpConfirmMatch[1]);
    const cmp = state.complaints.find((c) => c.id === id);
    if (!cmp) throw new Error('Complaint not found.');
    const now = new Date().toISOString();
    const existingRes = state.resolutions.find((r) => r.complaintId === cmp.id);
    const ownerEmail = (cmp.ownerEmail || user.email).toLowerCase();

    if (existingRes) {
      await updateDoc(doc(db, 'resolutions', existingRes.id), {
        customerConfirmation: true,
        updatedAt: now,
        serverUpdatedAt: serverTimestamp(),
      });
      state.resolutions = state.resolutions.map((r) =>
        r.id === existingRes.id ? { ...r, customerConfirmation: true, updatedAt: now } : r
      );
    } else {
      const resId = makeId('res');
      const newRes: Resolution = {
        id: resId,
        complaintId: cmp.id,
        problemIdentified: 'Confirmed resolved by customer',
        resolutionDone: 'Service confirmed',
        partsReplaced: '',
        visitedBy: cmp.assignedTechnicianName || 'Prestair Service',
        dateResolved: now.slice(0, 10),
        customerConfirmation: true,
        remarks: '',
        updatedAt: now,
      };
      await setDoc(
        doc(db, 'resolutions', resId),
        stripUndefined({ ...newRes, ownerUid: auth.currentUser.uid, ownerEmail, serverUpdatedAt: serverTimestamp() })
      );
      state.resolutions = [...state.resolutions, newRes];
    }

    await updateDoc(doc(db, 'complaints', cmp.id), {
      customerConfirmed: true,
      updatedAt: now,
      serverUpdatedAt: serverTimestamp(),
    });
    await writeAuditLog(user, 'CUSTOMER_CONFIRM_RESOLUTION', 'complaint', cmp.complaintNo, 'Customer confirmed resolution');
    return { complaint: enrichComplaintFromState(cmp) } as T;
  }

  const cmpFeedbackMatch = pathname.match(/^\/api\/complaints\/([^/]+)\/feedback$/);
  if (method === 'POST' && cmpFeedbackMatch) {
    const id = decodeURIComponent(cmpFeedbackMatch[1]);
    const cmp = state.complaints.find((c) => c.id === id);
    if (!cmp) throw new Error('Complaint not found.');
    const rating = Math.min(5, Math.max(1, Number(body.rating) || 5));
    const comment = String(body.comment || '').trim().slice(0, 1000);
    const fbId = makeId('fb');
    const now = new Date().toISOString();
    const ownerEmail = (cmp.ownerEmail || user.email).toLowerCase();

    const fb: Feedback = { id: fbId, complaintId: cmp.id, rating, comment, createdAt: now };
    try {
      await setDoc(
        doc(db, 'feedback', fbId),
        stripUndefined({ ...fb, ownerUid: auth.currentUser.uid, ownerEmail, serverUpdatedAt: serverTimestamp() })
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `feedback/${fbId}`);
    }
    state.feedbacks = [...state.feedbacks.filter((f) => f.complaintId !== cmp.id), fb];
    await writeAuditLog(user, 'SUBMIT_FEEDBACK', 'feedback', cmp.complaintNo, `Rating: ${rating}/5`);
    return { feedback: fb } as T;
  }

  // ---------------------------------------------------------
  // CUSTOMERS CRUD (Smart Purchases + Edit + Cascade Delete)
  // ---------------------------------------------------------
  if (method === 'GET' && pathname === '/api/customers') {
    requireStaffRole(user);
    const items = state.customers.map((c) => {
      const outlets = state.outlets.filter((o) => o.customerId === c.id);
      const devices = state.devices
        .filter((d) => d.customerId === c.id)
        .map((d) => ({
          ...d,
          outletName: outlets.find((o) => o.id === d.outletId)?.name || 'Primary Outlet',
          warrantyStatus: computeWarrantyStatus(d.warrantyEnd),
          complaintsCount: state.complaints.filter((cmp) => cmp.deviceId === d.id).length,
        }));
      const complaints = state.complaints
        .filter((cmp) => cmp.customerId === c.id)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((cmp) => ({
          id: cmp.id,
          complaintNo: cmp.complaintNo,
          productName: state.devices.find((d) => d.id === cmp.deviceId)?.productName || 'Equipment',
          issueSummary: cmp.issueSummary,
          status: cmp.status,
          warrantyStatus: cmp.warrantyStatus,
          createdAt: cmp.createdAt,
        }));

      return {
        ...c,
        outlets,
        devices,
        complaints,
        devicesCount: devices.length,
        complaintsCount: complaints.length,
        openComplaintsCount: complaints.filter((cmp) => cmp.status !== 'Closed' && cmp.status !== 'Cancelled').length,
      };
    });
    return { items } as T;
  }

  if (method === 'POST' && pathname === '/api/customers') {
    requireStaffRole(user);
    if (!hasPermission(user.role, 'manage_customers_devices')) throw new Error('Permission denied.');

    const name = String(body.name || '').trim();
    const contactPerson = String(body.contactPerson || '').trim();
    const phone = String(body.phone || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const outletName = String(body.outletName || '').trim();
    const outletAddress = String(body.outletAddress || '').trim();
    const deviceInput = body.device as Record<string, unknown> | undefined;

    if (!name || !contactPerson || !phone || !email) {
      throw new Error('Party name, contact person, phone, and email are required.');
    }
    if (state.customers.some((c) => c.email.toLowerCase() === email)) {
      throw new Error('A customer with this email already exists.');
    }

    const now = new Date().toISOString();
    const custId = makeId('cust');
    const newCustomer: Customer = {
      id: custId,
      ownerEmail: email,
      name: name.slice(0, 160),
      contactPerson: contactPerson.slice(0, 120),
      phone: phone.slice(0, 25),
      email: email.slice(0, 160),
      passwordConfigured: false,
      createdAt: now,
    };

    const outletId = makeId('out');
    const newOutlet: Outlet = {
      id: outletId,
      customerId: custId,
      ownerEmail: email,
      name: (outletName || `${name} — Main Outlet`).slice(0, 160),
      address: (outletAddress || 'India').slice(0, 300),
    };

    try {
      await setDoc(doc(db, 'customers', custId), { ...newCustomer, serverUpdatedAt: serverTimestamp() });
      await setDoc(doc(db, 'outlets', outletId), { ...newOutlet, serverUpdatedAt: serverTimestamp() });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `customers/${custId}`);
    }

    let createdDevice: Device | undefined;
    if (deviceInput && String(deviceInput.productName || '').trim() && String(deviceInput.serialNo || '').trim()) {
      const devId = makeId('dev');
      const purchaseDate = String(deviceInput.purchaseDate || now.slice(0, 10));
      const warrantyEnd =
        String(deviceInput.warrantyEnd || '') ||
        new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      createdDevice = {
        id: devId,
        customerId: custId,
        ownerEmail: email,
        outletId,
        productName: String(deviceInput.productName).trim().slice(0, 160),
        itemCode: String(deviceInput.itemCode || 'PS-EQ').trim().slice(0, 80),
        model: String(deviceInput.model || 'Standard').trim().slice(0, 120),
        serialNo: String(deviceInput.serialNo).trim().slice(0, 80),
        invoiceNo: String(deviceInput.invoiceNo || '').trim().slice(0, 80),
        invoiceDate: purchaseDate,
        purchaseDate,
        warrantyStart: purchaseDate,
        warrantyEnd,
        serviceBookNo: String(deviceInput.serviceBookNo || `SB-${Date.now().toString().slice(-4)}`).trim().slice(0, 60),
      };
      await setDoc(doc(db, 'devices', devId), { ...createdDevice, serverUpdatedAt: serverTimestamp() });
    }

    await writeAuditLog(
      user,
      'CREATE_CUSTOMER',
      'customer',
      custId,
      `Onboarded ${name} (${email})${createdDevice ? ` with ${createdDevice.productName}` : ''}`
    );

    return { customer: newCustomer, outlet: newOutlet, device: createdDevice } as T;
  }

  const custIdMatch = pathname.match(/^\/api\/customers\/([^/]+)$/);
  if (method === 'PATCH' && custIdMatch) {
    requireStaffRole(user);
    if (!hasPermission(user.role, 'manage_customers_devices')) throw new Error('Permission denied.');
    const custId = decodeURIComponent(custIdMatch[1]);
    const customer = state.customers.find((c) => c.id === custId);
    if (!customer) throw new Error('Customer not found.');

    const name = String(body.name || '').trim();
    const contactPerson = String(body.contactPerson || '').trim();
    const phone = String(body.phone || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const outletName = String(body.outletName || '').trim();
    const outletAddress = String(body.outletAddress || '').trim();

    if (!name || !contactPerson || !phone || !email) {
      throw new Error('Party name, contact person, mobile, and email are required.');
    }
    if (state.customers.some((c) => c.id !== custId && c.email.toLowerCase() === email)) {
      throw new Error('Another customer already uses this email.');
    }

    try {
      await updateDoc(doc(db, 'customers', custId), {
        name: name.slice(0, 160),
        contactPerson: contactPerson.slice(0, 120),
        phone: phone.slice(0, 25),
        email: email.slice(0, 160),
        ownerEmail: email.slice(0, 160),
        serverUpdatedAt: serverTimestamp(),
      });

      const primaryOutlet = state.outlets.find((o) => o.customerId === custId);
      if (primaryOutlet && (outletName || outletAddress)) {
        await updateDoc(doc(db, 'outlets', primaryOutlet.id), {
          name: (outletName || primaryOutlet.name).slice(0, 160),
          address: (outletAddress || primaryOutlet.address).slice(0, 300),
          ownerEmail: email.slice(0, 160),
          serverUpdatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `customers/${custId}`);
    }

    await writeAuditLog(user, 'UPDATE_CUSTOMER', 'customer', custId, `Updated customer ${name} (${email})`);
    return { customer: { ...customer, name, contactPerson, phone, email } } as T;
  }

  if (method === 'DELETE' && custIdMatch) {
    requireStaffRole(user);
    if (!hasPermission(user.role, 'manage_customers_devices')) throw new Error('Permission denied.');
    const custId = decodeURIComponent(custIdMatch[1]);
    const customer = state.customers.find((c) => c.id === custId);
    if (!customer) throw new Error('Customer not found.');

    const complaintIds = new Set(state.complaints.filter((c) => c.customerId === custId).map((c) => c.id));
    const attachmentIds = state.attachments.filter((a) => complaintIds.has(a.complaintId));

    try {
      // Delete attachment chunks & attachments
      for (const att of attachmentIds) {
        const chunks = Math.max(0, att.chunkCount || 0);
        for (let i = 0; i < chunks; i++) {
          await deleteDoc(doc(db, 'attachment_chunks', `${att.id}_${i}`)).catch(() => {});
        }
        await deleteDoc(doc(db, 'attachments', att.id)).catch(() => {});
      }
      for (const v of state.visits.filter((x) => complaintIds.has(x.complaintId))) {
        await deleteDoc(doc(db, 'visits', v.id)).catch(() => {});
      }
      for (const q of state.quotations.filter((x) => complaintIds.has(x.complaintId))) {
        await deleteDoc(doc(db, 'quotations', q.id)).catch(() => {});
      }
      for (const r of state.resolutions.filter((x) => complaintIds.has(x.complaintId))) {
        await deleteDoc(doc(db, 'resolutions', r.id)).catch(() => {});
      }
      for (const s of state.serviceBookEntries.filter((x) => complaintIds.has(x.complaintId))) {
        await deleteDoc(doc(db, 'service_book_entries', s.id)).catch(() => {});
      }
      for (const p of state.payments.filter((x) => complaintIds.has(x.complaintId))) {
        await deleteDoc(doc(db, 'payments', p.id)).catch(() => {});
      }
      for (const f of state.feedbacks.filter((x) => complaintIds.has(x.complaintId))) {
        await deleteDoc(doc(db, 'feedback', f.id)).catch(() => {});
      }
      for (const cmpId of complaintIds) {
        await deleteDoc(doc(db, 'complaints', cmpId)).catch(() => {});
      }
      for (const d of state.devices.filter((x) => x.customerId === custId)) {
        await deleteDoc(doc(db, 'devices', d.id)).catch(() => {});
      }
      for (const o of state.outlets.filter((x) => x.customerId === custId)) {
        await deleteDoc(doc(db, 'outlets', o.id)).catch(() => {});
      }
      await deleteDoc(doc(db, 'customers', custId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `customers/${custId}`);
    }

    await writeAuditLog(user, 'DELETE_CUSTOMER', 'customer', custId, `Deleted customer ${customer.name} and linked records`);
    return { deletedId: custId } as T;
  }

  // ---------------------------------------------------------
  // DEVICES
  // ---------------------------------------------------------
  if (method === 'GET' && pathname === '/api/devices') {
    requireStaffRole(user);
    const items = state.devices.map((d) => ({
      ...d,
      warrantyStatus: computeWarrantyStatus(d.warrantyEnd),
      customerName: state.customers.find((c) => c.id === d.customerId)?.name || 'Unknown',
      outletName: state.outlets.find((o) => o.id === d.outletId)?.name || 'Unknown',
      complaintsCount: state.complaints.filter((c) => c.deviceId === d.id).length,
    }));
    return { items } as T;
  }

  if (method === 'POST' && pathname === '/api/devices') {
    requireStaffRole(user);
    if (!hasPermission(user.role, 'manage_customers_devices')) throw new Error('Permission denied.');

    const customerId = String(body.customerId || '');
    const productName = String(body.productName || '').trim();
    const serialNo = String(body.serialNo || '').trim();
    if (!customerId || !productName || !serialNo) {
      throw new Error('Customer, product name, and serial number are required.');
    }

    const customer = state.customers.find((c) => c.id === customerId);
    if (!customer) throw new Error('Customer not found.');

    const outletId =
      String(body.outletId || '') ||
      state.outlets.find((o) => o.customerId === customerId)?.id ||
      '';
    const nowDate = new Date().toISOString().slice(0, 10);
    const devId = makeId('dev');
    const purchaseDate = String(body.purchaseDate || nowDate);

    const newDevice: Device = {
      id: devId,
      customerId,
      ownerUid: customer.ownerUid,
      ownerEmail: customer.email.toLowerCase(),
      outletId,
      productName: productName.slice(0, 160),
      itemCode: String(body.itemCode || 'PS-EQ').trim().slice(0, 80),
      model: String(body.model || 'Standard').trim().slice(0, 120),
      serialNo: serialNo.slice(0, 80),
      invoiceNo: String(body.invoiceNo || '').trim().slice(0, 80),
      invoiceDate: String(body.invoiceDate || purchaseDate),
      purchaseDate,
      warrantyStart: String(body.warrantyStart || purchaseDate),
      warrantyEnd:
        String(body.warrantyEnd || '') ||
        new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
      serviceBookNo: String(body.serviceBookNo || `SB-${Date.now().toString().slice(-4)}`).trim().slice(0, 60),
      specs: body.specs ? String(body.specs).trim().slice(0, 500) : undefined,
    };

    try {
      await setDoc(
        doc(db, 'devices', devId),
        stripUndefined({ ...newDevice, serverUpdatedAt: serverTimestamp() })
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `devices/${devId}`);
    }

    state.devices = [...state.devices, newDevice];
    await writeAuditLog(user, 'ADD_DEVICE', 'device', serialNo, `Added ${productName} (${serialNo}) for ${customer.name}`);
    return { device: newDevice } as T;
  }

  // ---------------------------------------------------------
  // TECHNICIANS
  // ---------------------------------------------------------
  if (method === 'GET' && pathname === '/api/technicians') {
    requireStaffRole(user);
    const enriched = state.complaints.map((c) => enrichComplaintFromState(c));
    const technicians = state.staffUsers
      .filter((u) => u.role === 'technician')
      .map((t) => {
        const assigned = enriched.filter((c) => c.assignedTechnicianId === t.id);
        const active = assigned.filter((c) => c.status !== 'Resolved' && c.status !== 'Closed' && c.status !== 'Cancelled');
        const resolved = assigned.filter((c) => c.status === 'Resolved' || c.status === 'Closed');
        return {
          ...t,
          activeCount: active.length,
          resolvedCount: resolved.length,
          totalAssigned: assigned.length,
          activeComplaints: active,
        };
      });

    const unassigned = enriched.filter(
      (c) => !c.assignedTechnicianId && c.status !== 'Closed' && c.status !== 'Cancelled'
    );
    return { technicians, unassigned } as T;
  }

  // ---------------------------------------------------------
  // QUOTATIONS & PAYMENTS
  // ---------------------------------------------------------
  if (method === 'GET' && pathname === '/api/quotations') {
    requireStaffRole(user);
    const items = state.quotations
      .map((q) => {
        const cmp = state.complaints.find((c) => c.id === q.complaintId);
        return { ...q, complaint: cmp ? enrichComplaintFromState(cmp) : undefined };
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return { items } as T;
  }

  if (method === 'GET' && pathname === '/api/payments') {
    requireStaffRole(user);
    const items = state.payments.map((p) => {
      const cmp = state.complaints.find((c) => c.id === p.complaintId);
      return { ...p, complaint: cmp ? enrichComplaintFromState(cmp) : undefined };
    });
    const totals = {
      received: state.payments.filter((p) => p.status === 'Received').reduce((s, p) => s + p.amount, 0),
      pending: state.payments.filter((p) => p.status !== 'Received').reduce((s, p) => s + p.amount, 0),
    };
    return { items, totals } as T;
  }

  const payMatch = pathname.match(/^\/api\/payments\/([^/]+)$/);
  if (method === 'PATCH' && payMatch) {
    requireStaffRole(user);
    if (!hasPermission(user.role, 'manage_payments')) throw new Error('Permission denied.');
    const payId = decodeURIComponent(payMatch[1]);
    const pay = state.payments.find((p) => p.id === payId);
    if (!pay) throw new Error('Payment not found.');

    const status = (String(body.status || pay.status) as PaymentStatus);
    const mode = (String(body.mode ?? pay.mode) as PaymentMode | '');
    const receivedAt =
      body.receivedAt !== undefined
        ? String(body.receivedAt)
        : status === 'Received' && !pay.receivedAt
          ? new Date().toISOString().slice(0, 10)
          : pay.receivedAt;

    try {
      await updateDoc(
        doc(db, 'payments', payId),
        stripUndefined({
          status,
          mode,
          receivedAt,
          referenceNo: body.referenceNo !== undefined ? String(body.referenceNo) : pay.referenceNo,
          notes: body.notes !== undefined ? String(body.notes) : pay.notes,
          serverUpdatedAt: serverTimestamp(),
        })
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `payments/${payId}`);
    }

    await writeAuditLog(user, 'UPDATE_PAYMENT', 'payment', payId, `Payment updated to ${status}`);
    return { payment: { ...pay, status, mode, receivedAt } } as T;
  }

  // ---------------------------------------------------------
  // REPORTS (100% Real Data)
  // ---------------------------------------------------------
  if (method === 'GET' && pathname === '/api/reports') {
    requireStaffRole(user);
    if (!hasPermission(user.role, 'view_reports')) throw new Error('Permission denied.');
    const enriched = state.complaints.map((c) => enrichComplaintFromState(c));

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

    const resolvedCount = enriched.filter((c) => c.status === 'Resolved' || c.status === 'Closed').length;
    const pendingCount = enriched.length - resolvedCount;
    const inWarrantyCount = enriched.filter((c) => c.warrantyStatus === 'In Warranty').length;
    const outOfWarrantyCount = enriched.filter((c) => c.warrantyStatus === 'Out of Warranty').length;
    const quotationsSubmitted = state.quotations.filter((q) => q.submitted).length;
    const quotationsApproved = state.quotations.filter((q) => q.customerApproval === 'Approved').length;
    const quotationsRejected = state.quotations.filter((q) => q.customerApproval === 'Rejected').length;
    const quotationsValueApproved = state.quotations
      .filter((q) => q.customerApproval === 'Approved')
      .reduce((acc, q) => acc + q.amount, 0);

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

    const technicianWise = state.staffUsers
      .filter((u) => u.role === 'technician')
      .map((t) => {
        const list = enriched.filter((c) => c.assignedTechnicianId === t.id);
        const resCount = list.filter((c) => c.status === 'Resolved' || c.status === 'Closed').length;
        const visitsDone = state.visits.filter((v) => v.technicianId === t.id && v.completed).length;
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

    const customerWise = state.customers
      .map((cust) => {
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
      })
      .sort((a, b) => b.total - a.total);

    const deviceComplaintMap = new Map<string, number>();
    for (const c of enriched) {
      deviceComplaintMap.set(c.deviceId, (deviceComplaintMap.get(c.deviceId) || 0) + 1);
    }
    const repeatComplaints = enriched.filter(
      (c) => c.status === 'Reopened' || (deviceComplaintMap.get(c.deviceId) || 0) > 1
    );
    const pendingOverSla = enriched.filter((c) => c.slaBreached);

    return {
      slaThresholdDays: state.settings.slaThresholdDays,
      byDay: Array.from(byDateMap.values()).sort((a, b) => b.date.localeCompare(a.date)),
      byMonth: Array.from(byMonthMap.values()).sort((a, b) => a.month.localeCompare(b.month)),
      summary: {
        total: enriched.length,
        resolvedCount,
        pendingCount,
        inWarrantyCount,
        outOfWarrantyCount,
        quotationsTotal: state.quotations.length,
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
    } as T;
  }

  // ---------------------------------------------------------
  // STAFF MANAGEMENT (Uses emailToDocId so invited staff sign in with Google!)
  // ---------------------------------------------------------
  if (method === 'GET' && pathname === '/api/staff') {
    requireStaffRole(user);
    if (!hasPermission(user.role, 'manage_staff')) throw new Error('Permission denied.');
    return { items: state.staffUsers } as T;
  }

  if (method === 'POST' && pathname === '/api/staff') {
    requireStaffRole(user);
    if (!hasPermission(user.role, 'manage_staff')) throw new Error('Admin access required.');

    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const role = String(body.role || 'technician') as StaffRole;
    const phone = String(body.phone || '').trim();

    if (!name || !email) throw new Error('Staff name and Gmail/email are required.');
    const docId = emailToDocId(email);
    if (state.staffUsers.some((u) => u.id === docId || u.email.toLowerCase() === email)) {
      throw new Error('A staff account with this email already exists.');
    }

    const now = new Date().toISOString();
    const newStaff: StaffUser = {
      id: docId,
      name: name.slice(0, 120),
      email: email.slice(0, 160),
      role,
      phone: phone.slice(0, 30),
      active: true,
      createdAt: now,
    };

    try {
      await setDoc(doc(db, 'staff_users', docId), {
        ...newStaff,
        serverUpdatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `staff_users/${docId}`);
    }

    await writeAuditLog(user, 'CREATE_STAFF', 'staff', docId, `Added ${name} (${role}) — ${phone || email}`);
    return { staff: newStaff } as T;
  }

  const staffMatch = pathname.match(/^\/api\/staff\/([^/]+)$/);
  if (method === 'PATCH' && staffMatch) {
    requireStaffRole(user);
    if (!hasPermission(user.role, 'manage_staff')) throw new Error('Admin access required.');
    const staffId = decodeURIComponent(staffMatch[1]);
    const existingStaff = state.staffUsers.find((s) => s.id === staffId);
    if (!existingStaff) throw new Error('Staff member not found.');

    const updates: Record<string, unknown> = { serverUpdatedAt: serverTimestamp() };
    if (body.name !== undefined) updates.name = String(body.name).trim().slice(0, 120);
    if (body.role !== undefined) updates.role = String(body.role);
    if (body.phone !== undefined) updates.phone = String(body.phone).trim().slice(0, 30);
    if (body.active !== undefined) updates.active = Boolean(body.active);

    try {
      await updateDoc(doc(db, 'staff_users', staffId), updates);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `staff_users/${staffId}`);
    }

    await writeAuditLog(user, 'UPDATE_STAFF', 'staff', staffId, `Updated staff member ${existingStaff.name}`);
    return { staff: { ...existingStaff, ...updates } } as T;
  }

  // ---------------------------------------------------------
  // SETTINGS, NOTIFICATIONS, AUDIT LOGS
  // ---------------------------------------------------------
  if (method === 'GET' && pathname === '/api/settings') {
    requireStaffRole(user);
    return { settings: state.settings } as T;
  }

  if ((method === 'PUT' || method === 'PATCH') && pathname === '/api/settings') {
    requireStaffRole(user);
    if (!hasPermission(user.role, 'manage_settings')) throw new Error('Admin access required.');

    const merged: SystemSettings = {
      ...state.settings,
      ...(body as Partial<SystemSettings>),
      slaThresholdDays: Math.min(90, Math.max(1, Number(body.slaThresholdDays ?? state.settings.slaThresholdDays) || 7)),
      notificationTemplates: {
        ...state.settings.notificationTemplates,
        ...((body.notificationTemplates as Partial<SystemSettings['notificationTemplates']>) || {}),
      },
    };

    try {
      await setDoc(doc(db, 'settings', 'default'), {
        ...merged,
        serverUpdatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'settings/default');
    }

    state.settings = merged;
    await writeAuditLog(user, 'UPDATE_SETTINGS', 'settings', 'default', 'Updated Prestair system settings');
    return { settings: merged } as T;
  }

  if (method === 'GET' && pathname === '/api/notifications') {
    requireStaffRole(user);
    const items = [...state.notifications].sort((a, b) => b.sentAt.localeCompare(a.sentAt));
    return { items } as T;
  }

  if (method === 'GET' && pathname === '/api/audit-logs') {
    requireStaffRole(user);
    if (!hasPermission(user.role, 'view_audit_log')) throw new Error('Permission denied.');
    let items = [...state.auditLogs].sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    const search = (url.searchParams.get('search') || '').trim().toLowerCase();
    if (search) {
      items = items.filter((a) =>
        [a.userName, a.action, a.entity, a.entityId, a.details].join(' ').toLowerCase().includes(search)
      );
    }
    return { items } as T;
  }

  throw new Error(`Unsupported cloud API route: ${method} ${pathname}`);
}
