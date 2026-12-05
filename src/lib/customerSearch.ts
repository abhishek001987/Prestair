import type { Customer, Device, Outlet, WarrantyStatus } from '../types/cms';

export interface CustomerDeviceSummary extends Device {
  outletName: string;
  warrantyStatus: WarrantyStatus;
  complaintsCount: number;
}

export interface CustomerComplaintSummary {
  id: string;
  complaintNo: string;
  status: string;
  issueSummary: string;
  createdAt: string;
  warrantyStatus: WarrantyStatus;
  productName: string;
}

export interface CustomerWithPurchases extends Customer {
  outlets: Outlet[];
  devices: CustomerDeviceSummary[];
  complaints: CustomerComplaintSummary[];
  devicesCount: number;
  complaintsCount: number;
  openComplaintsCount: number;
}

export type CustomerFilterMode =
  | 'all'
  | 'has_devices'
  | 'in_warranty'
  | 'out_of_warranty'
  | 'open_tickets'
  | 'awaiting_login';

export interface RankedCustomerMatch {
  customer: CustomerWithPurchases;
  matchHint: string | null;
  score: number;
}

/**
 * Pure smart-search & filter engine for Customers.
 * Matches across party name, contact person, phone, email, outlets,
 * AND purchased equipment (product name, model, serial no, item code, invoice no, service book).
 */
export function filterAndRankCustomers(
  customers: CustomerWithPurchases[],
  rawQuery: string,
  filterMode: CustomerFilterMode = 'all'
): RankedCustomerMatch[] {
  const modeFiltered = customers.filter((c) => {
    switch (filterMode) {
      case 'has_devices':
        return c.devices.length > 0;
      case 'in_warranty':
        return c.devices.some((d) => d.warrantyStatus === 'In Warranty');
      case 'out_of_warranty':
        return c.devices.some((d) => d.warrantyStatus === 'Out of Warranty');
      case 'open_tickets':
        return c.openComplaintsCount > 0;
      case 'awaiting_login':
        return !c.passwordConfigured;
      default:
        return true;
    }
  });

  const query = rawQuery.trim().toLowerCase();
  if (!query) {
    return modeFiltered.map((customer) => ({ customer, matchHint: null, score: 0 }));
  }

  const tokens = query.split(/\s+/).filter(Boolean);
  const results: RankedCustomerMatch[] = [];

  for (const customer of modeFiltered) {
    const nameL = customer.name.toLowerCase();
    const contactL = customer.contactPerson.toLowerCase();
    const phoneL = customer.phone.toLowerCase();
    const emailL = customer.email.toLowerCase();

    const outletStrings = customer.outlets.map(
      (o) => `${o.name} ${o.address} ${o.city || ''}`.toLowerCase()
    );
    const deviceEntries = customer.devices.map((d) => ({
      device: d,
      haystack: `${d.productName} ${d.model} ${d.serialNo} ${d.itemCode} ${d.invoiceNo || ''} ${d.serviceBookNo}`.toLowerCase(),
    }));

    const fullHaystack = [
      nameL,
      contactL,
      phoneL,
      emailL,
      ...outletStrings,
      ...deviceEntries.map((de) => de.haystack),
    ].join(' ');

    // Multi-word AND matching: every space-separated keyword must match somewhere on the customer or their purchases
    const allTokensMatch = tokens.every((tok) => fullHaystack.includes(tok));
    if (!allTokensMatch) continue;

    let score = 10;
    let matchHint: string | null = null;

    if (nameL.startsWith(query)) {
      score = 100;
    } else if (nameL.includes(query)) {
      score = 85;
    } else if (phoneL.includes(query)) {
      score = 80;
      matchHint = `Mobile: ${customer.phone}`;
    } else if (emailL.includes(query)) {
      score = 75;
      matchHint = `Email: ${customer.email}`;
    } else if (contactL.includes(query)) {
      score = 70;
      matchHint = `Contact: ${customer.contactPerson}`;
    } else {
      const matchedDevice = deviceEntries.find((de) =>
        tokens.some((tok) => de.haystack.includes(tok))
      );
      if (matchedDevice) {
        score = 65;
        matchHint = `Purchased: ${matchedDevice.device.productName} (${matchedDevice.device.serialNo})`;
      } else {
        const matchedOutlet = customer.outlets.find((o) =>
          tokens.some((tok) => `${o.name} ${o.address}`.toLowerCase().includes(tok))
        );
        if (matchedOutlet) {
          score = 60;
          matchHint = `Outlet: ${matchedOutlet.name}`;
        }
      }
    }

    results.push({ customer, matchHint, score });
  }

  results.sort((a, b) => b.score - a.score || a.customer.name.localeCompare(b.customer.name));
  return results;
}
