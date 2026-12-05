import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canAssignTechnician,
  computeAgeDays,
  computeWarrantyStatus,
  evaluateClosureReadiness,
  generateComplaintNumber,
  getAgeingBucket,
  hasPermission,
  isSlaBreached,
  validateStatusTransition,
} from './workflow';
import type { Complaint, Device, Quotation, Resolution, ServiceBookEntry } from '../types/cms';

test('generateComplaintNumber creates sequential PS-YYMM-#### IDs', () => {
  const date = new Date('2026-12-04T10:00:00Z');
  assert.equal(generateComplaintNumber(date, []), 'PS-2612-0001');
  assert.equal(
    generateComplaintNumber(date, ['PS-2612-0001', 'PS-2612-0014', 'PS-2611-0099']),
    'PS-2612-0015'
  );
});

test('computeWarrantyStatus accurately distinguishes In Warranty vs Out of Warranty', () => {
  const ref = new Date('2026-12-04T00:00:00Z');
  assert.equal(computeWarrantyStatus('2027-01-15', ref), 'In Warranty');
  assert.equal(computeWarrantyStatus('2026-12-04', ref), 'In Warranty');
  assert.equal(computeWarrantyStatus('2026-11-30', ref), 'Out of Warranty');
});

test('Out of Warranty forces quotation submission & approval before technician assignment', () => {
  const oowComplaint = { warrantyStatus: 'Out of Warranty' as const, status: 'Warranty Verified' as const };
  assert.equal(canAssignTechnician(oowComplaint).allowed, false);
  assert.equal(
    canAssignTechnician(oowComplaint, { submitted: true, customerApproval: 'Pending', amount: 4500 }).allowed,
    false
  );
  assert.equal(
    canAssignTechnician(oowComplaint, { submitted: true, customerApproval: 'Rejected', amount: 4500 }).allowed,
    false
  );
  assert.equal(
    canAssignTechnician(oowComplaint, { submitted: true, customerApproval: 'Approved', amount: 4500 }).allowed,
    true
  );

  const inWarrantyComplaint = { warrantyStatus: 'In Warranty' as const, status: 'Warranty Verified' as const };
  assert.equal(canAssignTechnician(inWarrantyComplaint).allowed, true);
});

test('Complaint closure requires resolution, customer confirmation, serial no, service book entry, and signed report', () => {
  const baseDevice: Device = {
    id: 'dev-1',
    customerId: 'cust-1',
    outletId: 'out-1',
    productName: 'Display Counter',
    itemCode: 'DC-01',
    model: 'PR-DC4',
    serialNo: 'PS-SER-9981',
    invoiceNo: '0251',
    invoiceDate: '12.05.26',
    purchaseDate: '2026-05-12',
    warrantyStart: '2026-05-12',
    warrantyEnd: '2027-05-12',
    serviceBookNo: 'SB-519',
  };

  const incomplete = evaluateClosureReadiness({ device: baseDevice });
  assert.equal(incomplete.canClose, false);
  assert.equal(incomplete.missing.length, 4);

  const resolution: Resolution = {
    id: 'res-1',
    complaintId: 'cmp-1',
    problemIdentified: 'Compressor ampere high',
    resolutionDone: 'New compressor changed and gas charged',
    partsReplaced: 'Compressor, Dryer, Pin Valve',
    visitedBy: 'Girendar',
    dateResolved: '2026-12-03',
    customerConfirmation: true,
    remarks: 'Cooling OK',
    updatedAt: '2026-12-03T12:00:00Z',
  };

  const serviceBookEntry: ServiceBookEntry = {
    id: 'sb-1',
    complaintId: 'cmp-1',
    serialNo: 'PS-SER-9981',
    bookNo: 'SB-519',
    sNo: '519',
    entryDate: '2026-12-03',
    reportUrl: '/uploads/report.pdf',
    signedReportUrl: '/uploads/signed-519.pdf',
  };

  const complete = evaluateClosureReadiness({
    resolution,
    serviceBookEntry,
    device: baseDevice,
  });
  assert.equal(complete.canClose, true);
  assert.equal(complete.missing.length, 0);
});

test('Reopen enforces mandatory reason and SLA ageing buckets classify properly', () => {
  const resolvedComplaint: Complaint = {
    id: 'cmp-1',
    complaintNo: 'PS-2612-0001',
    customerId: 'c1',
    outletId: 'o1',
    deviceId: 'd1',
    type: 'Cooling issue',
    issueSummary: 'Display not cooling',
    description: 'Temp rising above 10C',
    status: 'Resolved',
    warrantyStatus: 'In Warranty',
    priority: 'High',
    escalated: false,
    createdAt: '2026-11-20T09:00:00Z',
    updatedAt: '2026-12-01T09:00:00Z',
  };

  assert.equal(
    validateStatusTransition({ complaint: resolvedComplaint, nextStatus: 'Reopened', reopenReason: '' }).valid,
    false
  );
  assert.equal(
    validateStatusTransition({
      complaint: resolvedComplaint,
      nextStatus: 'Reopened',
      reopenReason: 'Cooling dropped again within 24 hours',
    }).valid,
    true
  );

  const now = new Date('2026-12-04T09:00:00Z');
  assert.equal(computeAgeDays('2026-12-01T09:00:00Z', now), 3);
  assert.equal(getAgeingBucket(3), '0-3');
  assert.equal(getAgeingBucket(5), '4-7');
  assert.equal(getAgeingBucket(10), '8-15');
  assert.equal(getAgeingBucket(22), '16-30');
  assert.equal(getAgeingBucket(35), '30+');

  assert.equal(
    isSlaBreached({ status: 'Visit Pending' as Complaint['status'], createdAt: '2026-11-20T09:00:00Z' }, 7, now),
    true
  );
  assert.equal(
    isSlaBreached({ status: 'Resolved', createdAt: '2026-11-20T09:00:00Z' }, 7, now),
    false
  );
});

test('RBAC enforces Management read-only and Technician scoped permissions', () => {
  assert.equal(hasPermission('management', 'view_reports'), true);
  assert.equal(hasPermission('management', 'view_audit_log'), true);
  assert.equal(hasPermission('management', 'edit_complaint'), false);
  assert.equal(hasPermission('management', 'manage_staff'), false);

  assert.equal(hasPermission('technician', 'log_visit'), true);
  assert.equal(hasPermission('technician', 'edit_resolution'), true);
  assert.equal(hasPermission('technician', 'manage_quotations'), false);
  assert.equal(hasPermission('technician', 'assign_technician'), false);

  assert.equal(hasPermission('admin', 'manage_staff'), true);
  assert.equal(hasPermission('admin', 'manage_settings'), true);
});
