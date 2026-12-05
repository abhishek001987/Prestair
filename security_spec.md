# Prestair System LLP CMS — Firestore Security Specification

## 1. Data Invariants
1. **Default Deny**: Unmatched paths are always rejected (`allow read, write: if false`).
2. **PII Isolation**: `customers/{customerId}` contains phone, email, and contact person PII. Only the document owner (`request.auth.uid == customerId`) or a verified Admin/Staff account may read or update it.
3. **Device Ownership**: `devices/{deviceId}` may only be listed or read by the device owner (`resource.data.ownerUid == request.auth.uid`) or verified Staff/Admin. Only Admin/Staff can create or mutate equipment warranty records.
4. **Complaint Lifecycle Integrity**:
   - Customers can only create complaints for their own `ownerUid` and existing device ID (`exists(/databases/$(database)/documents/devices/$(incoming().deviceId))`) with initial status `'New'`.
   - Customers can only update `customerConfirmed` and `updatedAt` on their own complaints (no role escalation, no direct status shortcutting to `'Closed'`).
   - Terminal states (`Closed`, `Cancelled`) cannot be mutated by non-admin users.
5. **Feedback Ownership**: Customers can submit feedback (`rating` 1..5) only for an existing complaint they own.
6. **Immutable Audit Logs**: `audit_logs/{logId}` can only be created with `actorUid == request.auth.uid` and `timestamp == request.time`; updates and deletes are permanently forbidden.
7. **Self-Role Escalation Prevention**: Users cannot write to `staff_users/{userId}` unless they are a verified Admin.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated read on `/customers/cust-1`**: `auth = null` -> DENIED.
2. **Unverified email spoofing admin email**: `auth.token.email = 'abhishek699924.3@gmail.com'`, `email_verified = false` -> DENIED.
3. **Cross-customer PII read**: `uid = 'cust-2'` attempting `get(/customers/cust-1)` -> DENIED.
4. **Blanket list query without owner filter**: `uid = 'cust-1'` listing `/complaints` where `resource.data.ownerUid != 'cust-1'` -> DENIED.
5. **Shadow field injection on customer create**: Extra ghost key `isAdmin: true` -> DENIED (`hasOnly`).
6. **Identity spoofing on complaint create**: `uid = 'cust-1'` setting `ownerUid: 'cust-2'` -> DENIED.
7. **Orphaned device reference on complaint create**: `deviceId: 'nonexistent-device'` -> DENIED (`exists()`).
8. **Status shortcutting on complaint create**: Customer creating complaint with `status: 'Closed'` -> DENIED.
9. **Value poisoning on feedback rating**: `rating: 99` or string `'five'` -> DENIED.
10. **ID poisoning attack**: Document ID exceeding 128 chars or containing invalid symbols `../hack` -> DENIED (`isValidId`).
11. **Terminal state overwrite**: Non-admin attempting to edit a complaint whose `status == 'Closed'` -> DENIED.
12. **Audit log tampering**: Any user attempting `update` or `delete` on `/audit_logs/{logId}` -> DENIED.
