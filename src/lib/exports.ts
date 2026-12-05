import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import type { EnrichedComplaint } from '../types/cms';
import { formatExcelDate, formatIndianCurrency, formatShortDate } from './workflow';

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function buildComplaintTrackerRow(c: EnrichedComplaint) {
  return {
    'Date / Day': formatExcelDate(c.createdAt),
    'Complaint No': c.complaintNo,
    'PARTY NAME': c.outlet?.name || c.customer?.name || '',
    'MOBILE NO': c.customer?.phone || '',
    'ISSUE': c.issueSummary || c.description,
    'TECHNICIAN NAME': c.assignedTechnicianName || '',
    'WARRANTY STATUS': c.warrantyStatus.toUpperCase(),
    'ITEM CODE / NAME': c.device ? `${c.device.itemCode || ''} ${c.device.productName}`.trim() : '',
    'INVOICE NO. & DATE': c.device?.invoiceNo
      ? `${c.device.invoiceNo} / ${c.device.invoiceDate}`
      : c.warrantyStatus.toUpperCase(),
    'RESOLUTION UPDATE': c.resolutionUpdateLabel,
    'WORKFLOW STATUS': c.status,
    'SERVICE CHARGES':
      c.quotation?.serviceChargesNote ||
      (c.quotation?.amount
        ? `INR ${c.quotation.amount} (${c.quotation.customerApproval})`
        : c.device?.warrantyNote || ''),
    'PROBLEM IDENTIFIED': c.resolution?.problemIdentified || '',
    'RESOLUTION/WORKING UPDATE': c.resolution?.resolutionDone || '',
    'S.NO': c.serviceBookEntry?.sNo || '',
    'Service Book No': c.serviceBookEntry?.bookNo || c.device?.serviceBookNo || '',
    'Quotation No': c.quotation?.quotationNo || '',
    'Quotation Amount (INR)': c.quotation?.amount ?? '',
    'Approval Status': c.quotation?.customerApproval || '',
  };
}

function autoFitSheetColumns(ws: XLSX.WorkSheet, rows: Array<Record<string, unknown>>) {
  if (rows.length === 0) return;
  const keys = Object.keys(rows[0]);
  ws['!cols'] = keys.map((key) => {
    const maxLen = Math.max(
      key.length,
      ...rows.map((r) => String(r[key] ?? '').length)
    );
    return { wch: Math.min(Math.max(maxLen + 3, 12), 42) };
  });
}

export function exportComplaintsExcelXlsx(
  complaints: EnrichedComplaint[],
  filename = 'Prestair-Complaints-Tracker.xlsx'
) {
  const rows = complaints.map(buildComplaintTrackerRow);
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  autoFitSheetColumns(ws, rows);
  XLSX.utils.book_append_sheet(wb, ws, 'Complaints Tracker');
  XLSX.writeFile(wb, filename);
}

export function exportComplaintsExcelCsv(
  complaints: EnrichedComplaint[],
  filename = 'prestair-complaints-tracker.csv'
) {
  const rows = complaints.map(buildComplaintTrackerRow);
  if (rows.length === 0) return;
  const headers = Object.keys(rows[0]);
  downloadCsv(
    filename,
    headers,
    rows.map((r) => headers.map((h) => String((r as Record<string, unknown>)[h] ?? '')))
  );
}

export interface FullReportExportData {
  slaThresholdDays: number;
  byDay: Array<{ date: string; total: number; resolved: number; pending: number }>;
  summary: {
    total: number;
    resolvedCount: number;
    pendingCount: number;
    inWarrantyCount: number;
    outOfWarrantyCount: number;
    quotationsTotal: number;
    quotationsSubmitted: number;
    quotationsApproved: number;
    quotationsRejected: number;
    quotationsValueApproved: number;
    avgResolutionHours: number;
  };
  technicianWise: Array<{
    name: string;
    assigned: number;
    resolved: number;
    pending: number;
    visitsDone: number;
    resolutionRate: number;
  }>;
  customerWise: Array<{
    name: string;
    phone: string;
    total: number;
    resolved: number;
    pending: number;
    oowCount: number;
  }>;
  pendingOverSla: EnrichedComplaint[];
  repeatComplaints: EnrichedComplaint[];
}

export function exportFullReportsExcelXlsx(
  report: FullReportExportData,
  allComplaints: EnrichedComplaint[],
  filename = 'Prestair-CMS-Full-Report.xlsx'
) {
  const wb = XLSX.utils.book_new();

  // Sheet 1: Executive Summary
  const summaryRows = [
    { Metric: 'Total Complaints', Value: report.summary.total },
    { Metric: 'Resolved / Closed', Value: report.summary.resolvedCount },
    { Metric: 'Pending Open', Value: report.summary.pendingCount },
    { Metric: 'In Warranty Complaints', Value: report.summary.inWarrantyCount },
    { Metric: 'Out of Warranty Complaints', Value: report.summary.outOfWarrantyCount },
    { Metric: 'Quotations Submitted', Value: report.summary.quotationsSubmitted },
    { Metric: 'Quotations Approved', Value: report.summary.quotationsApproved },
    { Metric: 'Approved Quotation Value (INR)', Value: report.summary.quotationsValueApproved },
    { Metric: 'Average Resolution Time (Hours)', Value: report.summary.avgResolutionHours },
    { Metric: `Pending > ${report.slaThresholdDays} Days (SLA Breach)`, Value: report.pendingOverSla.length },
    { Metric: 'Repeat / Reopened Complaints', Value: report.repeatComplaints.length },
  ];
  const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
  autoFitSheetColumns(wsSummary, summaryRows);
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Summary');

  // Sheet 2: Full Complaints Excel Tracker
  const trackerRows = allComplaints.map(buildComplaintTrackerRow);
  const wsTracker = XLSX.utils.json_to_sheet(trackerRows);
  autoFitSheetColumns(wsTracker, trackerRows);
  XLSX.utils.book_append_sheet(wb, wsTracker, 'Complaints Tracker');

  // Sheet 3: Technician Performance
  const techRows = report.technicianWise.map((t) => ({
    Technician: t.name,
    Assigned: t.assigned,
    Resolved: t.resolved,
    Pending: t.pending,
    'Visits Done': t.visitsDone,
    'Resolution Rate (%)': `${t.resolutionRate}%`,
  }));
  const wsTech = XLSX.utils.json_to_sheet(techRows);
  autoFitSheetColumns(wsTech, techRows);
  XLSX.utils.book_append_sheet(wb, wsTech, 'Technician Wise');

  // Sheet 4: Customer Summary
  const custRows = report.customerWise.map((c) => ({
    'Party / Customer': c.name,
    'Mobile No': c.phone,
    Total: c.total,
    Resolved: c.resolved,
    Pending: c.pending,
    'Out of Warranty': c.oowCount,
  }));
  const wsCust = XLSX.utils.json_to_sheet(custRows);
  autoFitSheetColumns(wsCust, custRows);
  XLSX.utils.book_append_sheet(wb, wsCust, 'Customer Wise');

  // Sheet 5: SLA Escalations (> Threshold Days)
  const slaRows = report.pendingOverSla.map((c) => ({
    'Complaint No': c.complaintNo,
    'Age (Days)': c.ageDays,
    'Party / Outlet': c.outlet?.name || c.customer?.name || '',
    Mobile: c.customer?.phone || '',
    Issue: c.issueSummary,
    Warranty: c.warrantyStatus,
    Status: c.status,
    Technician: c.assignedTechnicianName || 'Unassigned',
  }));
  const wsSla = XLSX.utils.json_to_sheet(
    slaRows.length > 0 ? slaRows : [{ Status: 'No complaints currently exceed SLA threshold.' }]
  );
  autoFitSheetColumns(wsSla, slaRows);
  XLSX.utils.book_append_sheet(wb, wsSla, 'SLA Escalations');

  // Sheet 6: Daily Volume
  const dayRows = report.byDay.map((d) => ({
    Date: formatShortDate(d.date),
    Logged: d.total,
    'Resolved / Closed': d.resolved,
    Pending: d.pending,
  }));
  const wsDay = XLSX.utils.json_to_sheet(dayRows);
  autoFitSheetColumns(wsDay, dayRows);
  XLSX.utils.book_append_sheet(wb, wsDay, 'Daily Volume');

  XLSX.writeFile(wb, filename);
}

export function exportFullReportsPdf(
  report: FullReportExportData,
  filename = 'Prestair-CMS-Executive-Report.pdf'
) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  // Branded Top Banner
  doc.setFillColor(29, 78, 216);
  doc.rect(0, 0, pageWidth, 74, 'F');
  doc.setFontSize(18);
  doc.setTextColor(255, 255, 255);
  doc.text('PRESTAIR SYSTEM LLP', 36, 34);
  doc.setFontSize(10);
  doc.setTextColor(219, 234, 254);
  doc.text('Complaint Management System — Comprehensive Service Analytics Report', 36, 52);
  doc.setFontSize(8.5);
  doc.text(`Generated: ${new Date().toLocaleString('en-IN')}`, pageWidth - 180, 52);

  // Section 1: KPI Summary
  autoTable(doc, {
    startY: 92,
    head: [['Operational KPI', 'Count / Value', 'Operational KPI', 'Count / Value']],
    body: [
      ['Total Complaints', String(report.summary.total), 'Resolved / Closed', String(report.summary.resolvedCount)],
      ['Pending Complaints', String(report.summary.pendingCount), 'In Warranty / OOW', `${report.summary.inWarrantyCount} / ${report.summary.outOfWarrantyCount}`],
      ['Quotations Sub. / Appr.', `${report.summary.quotationsSubmitted} / ${report.summary.quotationsApproved}`, 'Approved Value', formatIndianCurrency(report.summary.quotationsValueApproved)],
      ['Avg Resolution Time', `${report.summary.avgResolutionHours} hrs`, `Pending > ${report.slaThresholdDays} Days`, String(report.pendingOverSla.length)],
    ],
    theme: 'grid',
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 9 },
    styles: { fontSize: 8.5, cellPadding: 6 },
    columnStyles: { 0: { fontStyle: 'bold' }, 2: { fontStyle: 'bold' } },
  });

  const getY = () => ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || 220) + 18;

  // Section 2: Technician-Wise Performance
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('1. Technician-Wise Performance', 36, getY());
  autoTable(doc, {
    startY: getY() + 6,
    head: [['Technician', 'Assigned', 'Resolved', 'Pending', 'Visits Done', 'Resolution Rate']],
    body: report.technicianWise.map((t) => [
      t.name,
      String(t.assigned),
      String(t.resolved),
      String(t.pending),
      String(t.visitsDone),
      `${t.resolutionRate}%`,
    ]),
    headStyles: { fillColor: [29, 78, 216], textColor: 255, fontSize: 8.5 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    styles: { fontSize: 8.5, cellPadding: 5 },
  });

  // Section 3: Customer-Wise Summary
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('2. Customer-Wise Complaint Summary', 36, getY());
  autoTable(doc, {
    startY: getY() + 6,
    head: [['Party / Customer', 'Mobile', 'Total', 'Resolved', 'Pending', 'OOW']],
    body: report.customerWise.slice(0, 12).map((c) => [
      c.name,
      c.phone,
      String(c.total),
      String(c.resolved),
      String(c.pending),
      String(c.oowCount),
    ]),
    headStyles: { fillColor: [22, 163, 74], textColor: 255, fontSize: 8.5 },
    alternateRowStyles: { fillColor: [240, 253, 244] },
    styles: { fontSize: 8.5, cellPadding: 5 },
  });

  // Section 4: SLA Breaches
  doc.setFontSize(11);
  doc.setTextColor(185, 28, 28);
  doc.text(`3. Complaints Pending > ${report.slaThresholdDays} Days (${report.pendingOverSla.length})`, 36, getY());
  autoTable(doc, {
    startY: getY() + 6,
    head: [['Complaint No', 'Party / Outlet', 'Issue', 'Status', 'Age']],
    body:
      report.pendingOverSla.length > 0
        ? report.pendingOverSla.map((c) => [
            c.complaintNo,
            c.outlet?.name || c.customer?.name || '',
            c.issueSummary,
            c.status,
            `${c.ageDays}d`,
          ])
        : [['—', 'No complaints exceed SLA threshold', '—', '—', '—']],
    headStyles: { fillColor: [220, 38, 38], textColor: 255, fontSize: 8.5 },
    alternateRowStyles: { fillColor: [254, 242, 242] },
    styles: { fontSize: 8, cellPadding: 5 },
  });

  // Section 5: Daily Volume
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('4. Daily Complaint Volume', 36, getY());
  autoTable(doc, {
    startY: getY() + 6,
    head: [['Date', 'Logged', 'Resolved / Closed', 'Pending']],
    body: report.byDay.slice(0, 14).map((d) => [
      formatShortDate(d.date),
      String(d.total),
      String(d.resolved),
      String(d.pending),
    ]),
    headStyles: { fillColor: [71, 85, 105], textColor: 255, fontSize: 8.5 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    styles: { fontSize: 8.5, cellPadding: 5 },
  });

  doc.save(filename);
}

export function exportServiceReportPdf(complaint: EnrichedComplaint, companyName = 'Prestair System LLP') {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  doc.setFillColor(29, 78, 216);
  doc.rect(0, 0, pageWidth, 68, 'F');
  doc.setFontSize(17);
  doc.setTextColor(255, 255, 255);
  doc.text(companyName.toUpperCase(), 40, 32);
  doc.setFontSize(9.5);
  doc.setTextColor(219, 234, 254);
  doc.text('Commercial Kitchen Equipment — Field Service & Complaint Report', 40, 50);

  doc.setFontSize(12);
  doc.setTextColor(29, 78, 216);
  doc.text(`Complaint No: ${complaint.complaintNo}`, 40, 94);
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(`Status: ${complaint.status}  |  Warranty: ${complaint.warrantyStatus}`, 290, 94);

  autoTable(doc, {
    startY: 108,
    head: [['Section A — Complaint & Equipment Details', 'Value']],
    body: [
      ['Party / Outlet', `${complaint.customer?.name || ''} — ${complaint.outlet?.name || ''}`],
      ['Contact & Mobile', `${complaint.customer?.contactPerson || ''} (${complaint.customer?.phone || ''})`],
      ['Outlet Address', complaint.outlet?.address || '—'],
      ['Equipment / Model', `${complaint.device?.productName || ''} (${complaint.device?.model || ''})`],
      ['Item Code / Serial No', `${complaint.device?.itemCode || '—'} / ${complaint.device?.serialNo || '—'}`],
      ['Invoice No & Date', `${complaint.device?.invoiceNo || '—'} / ${complaint.device?.invoiceDate || '—'}`],
      ['Complaint Type & Date', `${complaint.type} (${formatShortDate(complaint.createdAt)})`],
      ['Reported Issue', complaint.description],
    ],
    theme: 'grid',
    headStyles: { fillColor: [15, 23, 42], textColor: 255 },
    styles: { fontSize: 9, cellPadding: 6 },
    columnStyles: { 0: { fontStyle: 'bold', cellWidth: 165 } },
  });

  const yAfterA = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || 300;

  autoTable(doc, {
    startY: yAfterA + 16,
    head: [['Section B–E — Quotation, Resolution & Service Book', 'Details']],
    body: [
      [
        'Quotation',
        complaint.quotation
          ? `${complaint.quotation.quotationNo || 'Pending'} — ${formatIndianCurrency(complaint.quotation.amount)} (${complaint.quotation.customerApproval})`
          : 'Not Required (In Warranty)',
      ],
      ['Assigned Technician', complaint.assignedTechnicianName || 'Unassigned'],
      ['Total Service Visits', String(complaint.visits.length)],
      ['Problem Identified', complaint.resolution?.problemIdentified || 'Pending inspection'],
      ['Resolution / Work Done', complaint.resolution?.resolutionDone || 'In progress'],
      ['Parts Replaced', complaint.resolution?.partsReplaced || 'None'],
      ['Date Resolved', complaint.resolution?.dateResolved ? formatShortDate(complaint.resolution.dateResolved) : '—'],
      ['Customer Confirmation', complaint.resolution?.customerConfirmation ? 'Confirmed by Customer' : 'Awaiting Confirmation'],
      ['Service Book / S.No', `${complaint.serviceBookEntry?.bookNo || complaint.device?.serviceBookNo || '—'} / S.No ${complaint.serviceBookEntry?.sNo || '—'}`],
    ],
    theme: 'grid',
    headStyles: { fillColor: [29, 78, 216], textColor: 255 },
    styles: { fontSize: 9, cellPadding: 6 },
    columnStyles: { 0: { fontStyle: 'bold', cellWidth: 165 } },
  });

  doc.save(`${complaint.complaintNo}-service-report.pdf`);
}
