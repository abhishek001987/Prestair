import test from 'node:test';
import assert from 'node:assert/strict';
import { filterAndRankCustomers, type CustomerWithPurchases } from './customerSearch';

const sampleCustomers: CustomerWithPurchases[] = [
  {
    id: 'cust-1',
    name: 'Blue Tokai Coffee Roasters',
    contactPerson: 'Rohan Nair',
    phone: '9871102201',
    email: 'operations@bluetokai.in',
    passwordConfigured: true,
    createdAt: '2026-01-10T00:00:00.000Z',
    outlets: [
      { id: 'out-1', customerId: 'cust-1', name: 'BLUE TOKAI BENGALURU WTC', address: 'Malleshwaram, Bengaluru' },
    ],
    devices: [
      {
        id: 'dev-1',
        customerId: 'cust-1',
        outletId: 'out-1',
        outletName: 'BLUE TOKAI BENGALURU WTC',
        productName: 'Refrigerated Makeline Counter',
        itemCode: 'PS-MK-180',
        model: 'Prestair ML-1800 SS304',
        serialNo: 'PS-2512-1695',
        invoiceNo: '1695',
        invoiceDate: '2025-12-20',
        purchaseDate: '2025-12-20',
        warrantyStart: '2025-12-20',
        warrantyEnd: '2027-12-20',
        serviceBookNo: 'SB-1695',
        warrantyStatus: 'In Warranty',
        complaintsCount: 2,
      },
    ],
    complaints: [],
    devicesCount: 1,
    complaintsCount: 2,
    openComplaintsCount: 1,
  },
  {
    id: 'cust-2',
    name: 'Yashoda Hospital Kitchen',
    contactPerson: 'Dr. Meera Joshi',
    phone: '9811345670',
    email: 'kitchen@yashodahospital.org',
    passwordConfigured: false,
    createdAt: '2025-02-15T00:00:00.000Z',
    outlets: [
      { id: 'out-2', customerId: 'cust-2', name: 'YASHODA HOSPITAL', address: 'Kaushambi, Ghaziabad' },
    ],
    devices: [
      {
        id: 'dev-2',
        customerId: 'cust-2',
        outletId: 'out-2',
        outletName: 'YASHODA HOSPITAL',
        productName: 'Industrial Rice Boiler 80L',
        itemCode: 'PS-RB-80L',
        model: 'SteamPro 80',
        serialNo: 'PS-2409-0418',
        invoiceNo: '0418',
        invoiceDate: '2024-09-11',
        purchaseDate: '2024-09-11',
        warrantyStart: '2024-09-11',
        warrantyEnd: '2025-09-11',
        serviceBookNo: 'SB-0418',
        warrantyStatus: 'Out of Warranty',
        complaintsCount: 1,
      },
    ],
    complaints: [],
    devicesCount: 1,
    complaintsCount: 1,
    openComplaintsCount: 0,
  },
];

test('Smart customer search matches purchased product name, serial no, and invoice no', () => {
  const byProduct = filterAndRankCustomers(sampleCustomers, 'Makeline');
  assert.equal(byProduct.length, 1);
  assert.equal(byProduct[0].customer.id, 'cust-1');
  assert.match(byProduct[0].matchHint || '', /Purchased: Refrigerated Makeline Counter/);

  const bySerial = filterAndRankCustomers(sampleCustomers, 'PS-2409-0418');
  assert.equal(bySerial.length, 1);
  assert.equal(bySerial[0].customer.id, 'cust-2');

  const byMultiToken = filterAndRankCustomers(sampleCustomers, 'blue 1695');
  assert.equal(byMultiToken.length, 1);
  assert.equal(byMultiToken[0].customer.id, 'cust-1');
});

test('Smart customer filters segment In Warranty, Out of Warranty, Open Tickets, and Awaiting Login', () => {
  assert.equal(filterAndRankCustomers(sampleCustomers, '', 'in_warranty').length, 1);
  assert.equal(filterAndRankCustomers(sampleCustomers, '', 'out_of_warranty').length, 1);
  assert.equal(filterAndRankCustomers(sampleCustomers, '', 'open_tickets')[0].customer.id, 'cust-1');
  assert.equal(filterAndRankCustomers(sampleCustomers, '', 'awaiting_login')[0].customer.id, 'cust-2');
});
