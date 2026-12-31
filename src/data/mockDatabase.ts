import {
  CYLINDER_TYPES,
  type AppSettings,
  type AppUser,
  type Customer,
  type Cylinder,
  type CylinderMovement,
  type DatabaseState,
  type Invoice,
  type PaymentRecord,
} from '../types';
import { makePriceKey } from '../utils/formatters';

/**
 * Development-only SHA-256 digest for the single STAR ENTERPRISES mock admin login.
 * Plaintext passwords are never stored in frontend source code or localStorage.
 * Replace with Supabase Auth / server-side verification in production.
 */
const DEV_ADMIN_SHA256 =
  '97cac28c6ce1812b60a3864cc7bfe61f646ec6ff78f768bc60e7d7501c998585';

export const initialSettings: AppSettings = {
  companyName: 'STAR ENTERPRISES',
  companyLogoUrl: '/star-enterprises-logo.jpg',
  companyTagline: 'Industrial & Medical Gas Cylinder Distribution',
  companyAddress: '',
  contactNumber: '',
  email: '',
  gstin: '',
  stateName: 'Tamil Nadu',
  invoicePrefix: 'SE-2026',
  invoiceFormat: 'Standard A4',
  gstDefaultEnabled: false,
  defaultGstRate: 18,
  defaultGstMode: 'Intra-State (CGST + SGST)',
  defaultTransportFee: 0,
  lowStockThreshold: 5,
  cylinderTypes: [...CYLINDER_TYPES],
  defaultPrices: {
    [makePriceKey('Oxygen', 'A')]: 350,
    [makePriceKey('Oxygen', 'B')]: 650,
    [makePriceKey('Oxygen', 'D')]: 1100,
    [makePriceKey('Carbon Dioxide', 'A')]: 450,
    [makePriceKey('Carbon Dioxide', 'B')]: 850,
    [makePriceKey('Carbon Dioxide', 'D')]: 1400,
    [makePriceKey('Nitrogen', 'A')]: 400,
    [makePriceKey('Nitrogen', 'B')]: 750,
    [makePriceKey('Nitrogen', 'D')]: 1250,
    [makePriceKey('Argon', 'A')]: 550,
    [makePriceKey('Argon', 'B')]: 950,
    [makePriceKey('Argon', 'D')]: 1600,
    [makePriceKey('DA', 'A')]: 700,
    [makePriceKey('DA', 'B')]: 1200,
    [makePriceKey('DA', 'D')]: 1950,
  },
  adminProfile: {
    name: 'STAR ENTERPRISES',
    email: '',
    phone: '',
  },
};

export const initialUsers: AppUser[] = [
  {
    id: 'USR-ADMIN',
    name: 'STAR ENTERPRISES',
    username: 'STAR ENTERPRISES',
    email: '',
    phone: '',
    role: 'Admin',
    active: true,
    permissions: [
      'dashboard',
      'billing',
      'customers',
      'cylinders',
      'stock',
      'empty_returns',
      'payments',
      'transport',
      'reports',
      'settings',
      'users',
      'backups',
      'delete_records',
      'reverse_invoice',
      'reverse_payments',
      'admin_stock_correction',
    ],
    lastLogin: '',
    devPasswordHash: DEV_ADMIN_SHA256,
  },
];

export const initialCustomers: Customer[] = [];
export const initialCylinders: Cylinder[] = [];
export const initialInvoices: Invoice[] = [];
export const initialPayments: PaymentRecord[] = [];
export const initialMovements: CylinderMovement[] = [];

export function createInitialDatabaseState(): DatabaseState {
  return {
    customers: [],
    cylinders: [],
    movements: [],
    invoices: [],
    payments: [],
    settings: structuredClone(initialSettings),
    users: structuredClone(initialUsers),
    currentUserId: 'USR-ADMIN',
    backupHistory: [],
  };
}
