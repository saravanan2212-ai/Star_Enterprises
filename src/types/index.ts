export type CustomerType = 'Domestic' | 'Commercial';

export const CYLINDER_TYPES = [
  'Oxygen',
  'Carbon Dioxide',
  'Nitrogen',
  'Argon',
  'DA',
] as const;

export type CylinderType = string;

export type CylinderSizeCode = 'A' | 'B' | 'D';

export const CYLINDER_SIZES: ReadonlyArray<{
  code: CylinderSizeCode;
  name: string;
  label: string;
}> = [
  { code: 'A', name: 'Small', label: 'A - Small' },
  { code: 'B', name: 'Medium', label: 'B - Medium' },
  { code: 'D', name: 'Large', label: 'D - Large' },
];

export type CylinderStatus =
  | 'Full – Available'
  | 'Full – Issued to Customer'
  | 'Empty – Returned'
  | 'Empty – Waiting for Refill'
  | 'Under Maintenance';

export type MovementType =
  | 'Initial Stock'
  | 'Invoice Issue (Full OUT)'
  | 'Invoice Return (Empty IN)'
  | 'Supplier Full Stock IN'
  | 'Empty Stock IN'
  | 'Empty Sent for Refill'
  | 'Refilled Full Stock IN'
  | 'Damaged Cylinder'
  | 'Maintenance'
  | 'Admin Stock Adjustment'
  | 'Invoice Reversal';

export type PaymentMode = 'Cash' | 'UPI' | 'Credit' | 'Partial Payment';

export type PaymentRecordMode = 'Cash' | 'UPI' | 'Bank Transfer' | 'Reversal Adjustment';

export type PaymentStatus = 'Paid' | 'Partially Paid' | 'Unpaid / Credit';

export type GstMode = 'Intra-State (CGST + SGST)' | 'Inter-State (IGST)';

export type InvoiceStatus = 'Posted' | 'Cancelled / Reversed';

export type UserRole = 'Admin' | 'Staff';

export type StaffPermissionKey =
  | 'dashboard'
  | 'billing'
  | 'customers'
  | 'cylinders'
  | 'stock'
  | 'empty_returns'
  | 'payments'
  | 'transport'
  | 'reports'
  | 'settings'
  | 'users'
  | 'backups'
  | 'delete_records'
  | 'reverse_invoice'
  | 'reverse_payments'
  | 'admin_stock_correction';

export interface Customer {
  id: string;
  name: string;
  mobile: string;
  address: string;
  type: CustomerType;
  registrationDate: string;
  notes: string;
  gstNumber?: string;
  state?: string;
  archived?: boolean;
}

export interface Cylinder {
  id: string;
  cylinderNumber: string; // Manual engraved/printed number - never auto-generated
  type: CylinderType;
  cylinderSize: CylinderSizeCode;
  status: CylinderStatus;
  currentCustomerId: string | null;
  currentCustomerName: string | null;
  dateAdded: string;
  lastMovementDate: string;
  notes?: string;
}

export type EntrySource = 'LIVE' | 'HISTORICAL_MANUAL';

export interface CylinderMovement {
  id: string;
  date: string; // YYYY-MM-DDTHH:mm:ss
  cylinderNumber: string;
  cylinderType: CylinderType;
  cylinderSize: CylinderSizeCode;
  previousStatus: CylinderStatus | 'New Entry';
  newStatus: CylinderStatus;
  movementType: MovementType;
  referenceNumber: string;
  customerId: string | null;
  customerName: string | null;
  remarks: string;
  createdBy: string;
  isHistorical?: boolean;
  entrySource?: EntrySource;
}

export interface InvoiceLineOut {
  id: string;
  cylinderType: CylinderType;
  cylinderSize: CylinderSizeCode;
  quantity: number;
  pricePerCylinder: number;
  cylinderNumbers: string[];
  lineTotal: number;
}

export interface InvoiceLineIn {
  id: string;
  cylinderType: CylinderType;
  cylinderSize: CylinderSizeCode;
  quantity: number;
  cylinderNumbers: string[];
}

export interface EmptyBalanceLine {
  cylinderType: CylinderType;
  cylinderSize: CylinderSizeCode;
  previousPending: number;
  fullOutQty: number;
  emptyInQty: number;
  currentPending: number;
}

export interface Invoice {
  id: string;
  billNumber: string;
  billDate: string; // YYYY-MM-DD
  createdAt: string; // ISO datetime
  customerId: string;
  customerName: string;
  customerMobile: string;
  customerAddress: string;
  customerType: CustomerType;
  outLines: InvoiceLineOut[];
  inLines: InvoiceLineIn[];
  allOutCylinderNumbers: string[];
  allInCylinderNumbers: string[];
  emptyBalances: EmptyBalanceLine[];
  totalPreviousPendingEmpty: number;
  totalCurrentPendingEmpty: number;
  subtotal: number;
  transportFee: number;
  otherCharges: number;
  discount: number;
  gstEnabled: boolean;
  gstRate: number;
  gstMode: GstMode;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalGstAmount: number;
  grandTotal: number;
  amountPaid: number;
  balanceDue: number;
  paymentMode: PaymentMode;
  paymentStatus: PaymentStatus;
  status: InvoiceStatus;
  reversalOfBillNumber?: string;
  reversedByBillNumber?: string;
  reversalReason?: string;
  notes?: string;
  showAuthorizedSignature?: boolean;
  signatureUrl?: string;
  signatureText?: string;
  createdBy: string;
  isHistorical?: boolean;
  entrySource?: EntrySource;
}

export interface PaymentRecord {
  id: string;
  receiptNumber: string;
  invoiceId: string;
  billNumber: string;
  customerId: string;
  customerName: string;
  paymentDate: string; // YYYY-MM-DD
  amount: number;
  paymentMode: PaymentRecordMode;
  reference: string;
  notes: string;
  recordedBy: string;
  reversed?: boolean;
  reversalReason?: string;
  reversedAt?: string;
  reversedBy?: string;
  isHistorical?: boolean;
  entrySource?: EntrySource;
}

export type InvoiceFormat = 'Standard A4' | 'Compact Receipt';

export interface BackupRecord {
  id: string;
  date: string;
  type: 'Export' | 'Import';
  note: string;
  recordCount: number;
}

export interface AppSettings {
  companyName: string;
  companyLogoUrl: string;
  companyTagline: string;
  companyAddress: string;
  contactNumber: string;
  email: string;
  gstin: string;
  stateName: string;
  invoicePrefix: string;
  invoiceFormat: InvoiceFormat;
  gstDefaultEnabled: boolean;
  defaultGstRate: number;
  defaultGstMode: GstMode;
  defaultTransportFee: number;
  lowStockThreshold: number;
  cylinderTypes: CylinderType[];
  defaultPrices: Record<string, number>;
  adminProfile: {
    name: string;
    email: string;
    phone: string;
  };
}

export interface AppUser {
  id: string;
  name: string;
  username: string;
  email: string;
  phone: string;
  role: UserRole;
  active: boolean;
  permissions: StaffPermissionKey[];
  lastLogin: string;
  /** Development-only SHA-256 hash; never store plaintext passwords. */
  devPasswordHash?: string;
}

export interface CustomerLedgerSummary {
  customer: Customer;
  totalFullReceived: number;
  totalEmptyReturned: number;
  currentPendingEmpty: number;
  pendingBySize: Record<string, number>;
  totalPurchases: number;
  totalPayments: number;
  outstandingCredit: number;
  totalTransportFees: number;
}

export interface DatabaseState {
  customers: Customer[];
  cylinders: Cylinder[];
  movements: CylinderMovement[];
  invoices: Invoice[];
  payments: PaymentRecord[];
  settings: AppSettings;
  users: AppUser[];
  currentUserId: string;
  backupHistory: BackupRecord[];
}
