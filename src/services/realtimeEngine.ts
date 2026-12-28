
/**
 * PerlEvents Realtime Database Engine & Firebase Bridge
 * Supports both Live Firebase Realtime Database & Auth,
 * and Persistent Local Storage Engine with Atomic Transactions & Cross-Tab Reactivity.
 */

import {
  Banquet,
  BookingSlot,
  BookingStatus,
  ChecklistItem,
  ChecklistTemplate,
  Client,
  EventRecord,
  Invoice,
  InvoiceItem,
  Lead,
  LeadFollowUp,
  OrganizationSettings,
  Payment,
  Sale,
  UserProfile,
  Vendor,
  VendorAssignment,
  ActivityLog,
  ReminderStatus,
  WorkStatus,
  Attachment,
  SalesTarget,
  TargetPeriodType,
} from '../types';
import {
  initialActivityLogs,
  initialBanquets,
  initialBookingSlots,
  initialChecklistItems,
  initialChecklistTemplates,
  initialClients,
  initialEvents,
  initialInvoices,
  initialLeadFollowUps,
  initialLeads,
  initialPayments,
  initialSales,
  initialSettings,
  initialUsers,
  initialVendors,
  initialTargets,
  initialChartOfAccounts,
  initialBankAccounts,
  initialDefaultWorkbook,
  DEFAULT_USER_CREDENTIALS,
} from './seedData';
import {
  ChartOfAccount,
  BankAccount,
  SpreadsheetWorkbook,
  IncomeRecord,
  ExpenseRecord,
  VendorBill,
  VendorPaymentRecord,
  AccountingPartner,
  BanquetPartnerMapping,
  PartnerSettlement,
  CustomerLedgerEntry,
  VendorLedgerEntry,
  JournalEntry,
  BankReconciliationRecord,
  FinancialAuditLog,
  ApprovalThresholdConfig,
} from '../types/accounting';

export const DEFAULT_VENDOR_CATEGORIES: string[] = [
  'Decoration',
  'Lighting',
  'Sound and DJ',
  'Catering',
  'Photography',
  'Videography',
  'Floral arrangements',
  'Stage setup',
  'Furniture and seating',
  'Entertainment',
];

import {
  isFirebaseConfigured,
  writeRealtimeNode,
  listenToRealtimeNode,
  fetchRealtimeState,
  writeBackupSnapshot,
} from './firebase';

const STORAGE_KEY_PREFIX = 'pearlexperiences_clean_v1_';
const BACKUP_STORAGE_KEY = 'pearlexperiences_backup_v1_state';

export interface FirebaseConfigOptions {
  apiKey: string;
  authDomain: string;
  databaseURL: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
}

export interface DatabaseState {
  deletedRecordIds?: Record<string, number>;
  settings: OrganizationSettings;
  users: Record<string, UserProfile>;
  banquets: Record<string, Banquet>;
  clients: Record<string, Client>;
  leads: Record<string, Lead>;
  leadFollowUps: Record<string, LeadFollowUp[]>;
  events: Record<string, EventRecord>;
  bookingSlots: Record<string, BookingSlot>;
  vendors: Record<string, Vendor>;
  vendorCategories: string[];
  checklistTemplates: Record<string, ChecklistTemplate>;
  checklistItems: Record<string, ChecklistItem[]>;
  sales: Record<string, Sale>;
  invoices: Record<string, Invoice>;
  payments: Record<string, Payment>;
  activityLogs: ActivityLog[];
  targets: Record<string, SalesTarget>;

  // Accounting Module State
  accountants?: Record<string, UserProfile>;
  chartOfAccounts?: Record<string, ChartOfAccount>;
  bankAccounts?: Record<string, BankAccount>;
  spreadsheets?: Record<string, SpreadsheetWorkbook>;
  incomeRecords?: Record<string, IncomeRecord>;
  expenseRecords?: Record<string, ExpenseRecord>;
  vendorBills?: Record<string, VendorBill>;
  vendorPaymentRecords?: Record<string, VendorPaymentRecord>;
  accountingPartners?: Record<string, AccountingPartner>;
  banquetPartnerMappings?: Record<string, BanquetPartnerMapping>;
  partnerSettlements?: Record<string, PartnerSettlement>;
  customerLedgerEntries?: Record<string, CustomerLedgerEntry>;
  vendorLedgerEntries?: Record<string, VendorLedgerEntry>;
  journalEntries?: Record<string, JournalEntry>;
  bankReconciliations?: Record<string, BankReconciliationRecord>;
  financialAuditLogs?: FinancialAuditLog[];
  approvalThresholds?: ApprovalThresholdConfig;
}

type Listener = () => void;

class RealtimeDatabaseEngine {
  private state: DatabaseState;
  private listeners: Set<Listener> = new Set();
  private broadcastChannel: BroadcastChannel | null = null;
  public isLiveFirebase: boolean = false;
  public firebaseConfig: FirebaseConfigOptions | null = null;
  private hasSyncedFromFirebase: boolean = false;
  private isSyncedWithCloud: boolean = true;
  private pendingCloudPush: boolean = false;
  private lastCloudSyncAt: string | null = null;

  private hasBusinessData(s: Partial<DatabaseState> | null | undefined): boolean {
    if (!s || typeof s !== 'object') return false;
    return (
      Object.keys(s.events || {}).length > 0 ||
      Object.keys(s.banquets || {}).length > 0 ||
      Object.keys(s.clients || {}).length > 0 ||
      Object.keys(s.sales || {}).length > 0 ||
      Object.keys(s.invoices || {}).length > 0 ||
      Object.keys(s.payments || {}).length > 0 ||
      Object.keys(s.leads || {}).length > 0
    );
  }

  private saveBackupLocalStorage(state: DatabaseState) {
    if (typeof window === 'undefined') return;
    try {
      const existingRaw = localStorage.getItem(BACKUP_STORAGE_KEY);
      if (existingRaw && !this.hasBusinessData(state)) {
        const existingParsed = JSON.parse(existingRaw);
        if (this.hasBusinessData(existingParsed)) {
          // Never overwrite a populated backup with an empty state
          return;
        }
      }
      localStorage.setItem(BACKUP_STORAGE_KEY, JSON.stringify(state));
    } catch (_) {}
  }

  public getCloudSyncStatus() {
    return {
      isSyncedWithCloud: this.isSyncedWithCloud,
      pendingCloudPush: this.pendingCloudPush,
      lastCloudSyncAt: this.lastCloudSyncAt,
      hasSyncedFromFirebase: this.hasSyncedFromFirebase,
    };
  }

  public async forcePushToCloud(): Promise<{ success: boolean; error?: string }> {
    if (!isFirebaseConfigured()) {
      return { success: false, error: 'Firebase is not configured.' };
    }
    try {
      const ok = await writeRealtimeNode('pearlexperiences/state', this.state);
      if (this.hasBusinessData(this.state)) {
        writeBackupSnapshot(this.state, true).catch(() => {});
      }
      if (ok) {
        this.hasSyncedFromFirebase = true;
        this.isSyncedWithCloud = true;
        this.pendingCloudPush = false;
        this.lastCloudSyncAt = new Date().toISOString();
        this.saveBackupLocalStorage(this.state);
        this.notify();
        return { success: true };
      }
      return { success: false, error: 'Failed to push state to Firebase.' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Cloud push failed.' };
    }
  }

  constructor() {
    this.state = this.loadInitialState();
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      try {
        this.broadcastChannel = new BroadcastChannel('pearlexperiences_realtime_sync');
        this.broadcastChannel.onmessage = (event) => {
          if (event.data?.type === 'SYNC_STATE') {
            this.state = this.loadInitialState();
            this.notify();
          }
        };
      } catch (err) {
        console.warn('BroadcastChannel not supported or blocked:', err);
      }
    }

    // Connect Realtime Database live sync if configured
    if (typeof window !== 'undefined' && isFirebaseConfigured()) {
      this.isLiveFirebase = true;
      // 1. Proactively fetch the latest state from Firebase Realtime Database
      this.syncFromFirebase();

      // 2. Keep continuous live WebSocket listener active
      listenToRealtimeNode('pearlexperiences/state', (remoteState) => {
        if (remoteState && typeof remoteState === 'object') {
          this.applyRemoteState(remoteState);
        }
      });

      // 3. Proactively sync on window focus & tab visibility change
      window.addEventListener('focus', () => {
        this.syncFromFirebase();
      });
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          this.syncFromFirebase();
        }
      });

      // 4. Periodic background sync every 10 seconds to catch any missed updates
      setInterval(() => {
        this.syncFromFirebase();
      }, 10000);
    }
  }

  /**
   * Proactively synchronizes the full state from Firebase Realtime Database
   * via both WebSocket SDK get() and HTTPS REST fallback.
   */
  public async syncFromFirebase(): Promise<void> {
    if (!isFirebaseConfigured()) return;
    try {
      const remoteState = await fetchRealtimeState();
      this.hasSyncedFromFirebase = true;
      if (remoteState && typeof remoteState === 'object') {
        this.applyRemoteState(remoteState);
      } else if (this.hasBusinessData(this.state)) {
        this.isSyncedWithCloud = false;
        this.pendingCloudPush = true;
        this.notify();
      }
    } catch (e) {
      this.isSyncedWithCloud = false;
      this.pendingCloudPush = this.hasBusinessData(this.state);
      console.warn('Realtime Database initial sync notice:', e);
      this.notify();
    }
  }

  /**
   * Merges remote Firebase state into the local engine, updating localStorage
   * and notifying all subscribed React components across all tabs.
   */
  public applyRemoteState(remoteState: any): void {
    if (!remoteState || typeof remoteState !== 'object') return;
    this.hasSyncedFromFirebase = true;

    // Guard: If remote Firebase state has no business data (e.g. wiped/empty),
    // never wipe local cached/backup business data. Mark pendingCloudPush so Admin can push it back.
    if (!this.hasBusinessData(remoteState) && this.hasBusinessData(this.state)) {
      this.isSyncedWithCloud = false;
      this.pendingCloudPush = true;
      this.saveBackupLocalStorage(this.state);
      this.notify();
      return;
    }

    // Merge deleted IDs from remote and local
    const mergedDeletedIds: Record<string, number> = {
      ...(this.state.deletedRecordIds || {}),
      ...(remoteState.deletedRecordIds && typeof remoteState.deletedRecordIds === 'object'
        ? remoteState.deletedRecordIds
        : {}),
    };

    const remoteEvents = remoteState.events && typeof remoteState.events === 'object'
      ? remoteState.events
      : null;
    const remoteSales = remoteState.sales && typeof remoteState.sales === 'object'
      ? remoteState.sales
      : null;
    const remoteBanquets = remoteState.banquets && typeof remoteState.banquets === 'object'
      ? remoteState.banquets
      : null;
    const remoteClients = remoteState.clients && typeof remoteState.clients === 'object'
      ? remoteState.clients
      : null;
    const remoteSlots = remoteState.bookingSlots && typeof remoteState.bookingSlots === 'object'
      ? remoteState.bookingSlots
      : null;
    const remoteChecklist = remoteState.checklistItems && typeof remoteState.checklistItems === 'object'
      ? remoteState.checklistItems
      : null;
    const remoteInvoices = remoteState.invoices && typeof remoteState.invoices === 'object'
      ? remoteState.invoices
      : null;
    const remotePayments = remoteState.payments && typeof remoteState.payments === 'object'
      ? remoteState.payments
      : null;
    const remoteLeads = remoteState.leads && typeof remoteState.leads === 'object'
      ? remoteState.leads
      : null;
    const remoteTargets = remoteState.targets && typeof remoteState.targets === 'object'
      ? remoteState.targets
      : null;

    // 1. Events: Adopt remote events from Firebase as source of truth; never resurrect deleted events
    let mergedEvents: Record<string, EventRecord> = {};
    if (remoteEvents) {
      Object.entries(remoteEvents).forEach(([id, evt]) => {
        if (evt && typeof evt === 'object' && !mergedDeletedIds[id]) {
          mergedEvents[id] = evt as EventRecord;
        }
      });
    } else if (!remoteState.banquets && !remoteState.users) {
      // Only keep local if remoteState was completely empty (fresh initialization)
      Object.entries(this.state.events || {}).forEach(([id, evt]) => {
        if (evt && !mergedDeletedIds[id]) {
          mergedEvents[id] = evt;
        }
      });
    }

    // 2. Sales: Adopt remote sales; purge any deleted sales or sales for deleted events
    let mergedSales: Record<string, Sale> = {};
    if (remoteSales) {
      Object.entries(remoteSales).forEach(([id, rawS]) => {
        const s = rawS as Sale;
        if (s && typeof s === 'object' && !mergedDeletedIds[id] && (!s.eventId || (!mergedDeletedIds[s.eventId] && mergedEvents[s.eventId]))) {
          mergedSales[id] = s;
        }
      });
    } else if (!remoteState.banquets && !remoteState.users) {
      Object.entries(this.state.sales || {}).forEach(([id, s]) => {
        if (s && !mergedDeletedIds[id] && (!s.eventId || (!mergedDeletedIds[s.eventId] && mergedEvents[s.eventId]))) {
          mergedSales[id] = s;
        }
      });
    }

    // 3. Payments: Adopt remote payments; purge any deleted payments or payments for deleted events
    let mergedPayments: Record<string, Payment> = {};
    if (remotePayments) {
      Object.entries(remotePayments).forEach(([id, rawP]) => {
        const p = rawP as Payment;
        if (p && typeof p === 'object' && !mergedDeletedIds[id] && (!p.eventId || (!mergedDeletedIds[p.eventId] && mergedEvents[p.eventId]))) {
          mergedPayments[id] = p;
        }
      });
    } else if (!remoteState.banquets && !remoteState.users) {
      Object.entries(this.state.payments || {}).forEach(([id, p]) => {
        if (p && !mergedDeletedIds[id] && (!p.eventId || (!mergedDeletedIds[p.eventId] && mergedEvents[p.eventId]))) {
          mergedPayments[id] = p;
        }
      });
    }

    // 4. Invoices: Adopt remote invoices; purge any deleted invoices or invoices for deleted events
    let mergedInvoices: Record<string, Invoice> = {};
    if (remoteInvoices) {
      Object.entries(remoteInvoices).forEach(([id, rawInv]) => {
        const inv = rawInv as Invoice;
        if (inv && typeof inv === 'object' && !mergedDeletedIds[id] && (!inv.eventId || (!mergedDeletedIds[inv.eventId] && mergedEvents[inv.eventId]))) {
          mergedInvoices[id] = inv;
        }
      });
    } else if (!remoteState.banquets && !remoteState.users) {
      Object.entries(this.state.invoices || {}).forEach(([id, inv]) => {
        if (inv && !mergedDeletedIds[id] && (!inv.eventId || (!mergedDeletedIds[inv.eventId] && mergedEvents[inv.eventId]))) {
          mergedInvoices[id] = inv;
        }
      });
    }

    // 5. BookingSlots: Adopt remote slots; purge any deleted slots or slots for deleted events
    let mergedSlots: Record<string, BookingSlot> = {};
    if (remoteSlots) {
      Object.entries(remoteSlots).forEach(([id, rawSlot]) => {
        const slot = rawSlot as BookingSlot;
        if (slot && typeof slot === 'object' && !mergedDeletedIds[id] && (!slot.eventId || (!mergedDeletedIds[slot.eventId] && mergedEvents[slot.eventId]))) {
          mergedSlots[id] = slot;
        }
      });
    } else if (!remoteState.banquets && !remoteState.users) {
      Object.entries(this.state.bookingSlots || {}).forEach(([id, slot]) => {
        if (slot && !mergedDeletedIds[id] && (!slot.eventId || (!mergedDeletedIds[slot.eventId] && mergedEvents[slot.eventId]))) {
          mergedSlots[id] = slot;
        }
      });
    }

    // 6. Checklist: Strip any checklist for deleted events
    let mergedChecklist: Record<string, ChecklistItem[]> = {};
    if (remoteChecklist) {
      Object.entries(remoteChecklist).forEach(([eventId, items]) => {
        if (!mergedDeletedIds[eventId] && mergedEvents[eventId]) {
          mergedChecklist[eventId] = items as ChecklistItem[];
        }
      });
    } else if (!remoteState.banquets && !remoteState.users) {
      Object.entries(this.state.checklistItems || {}).forEach(([eventId, items]) => {
        if (!mergedDeletedIds[eventId] && mergedEvents[eventId]) {
          mergedChecklist[eventId] = items;
        }
      });
    }

    // 7. Banquets, Clients, Leads, Targets
    const mergedBanquets: Record<string, Banquet> = remoteBanquets
      ? { ...this.state.banquets, ...remoteBanquets }
      : { ...this.state.banquets };
    const mergedClients: Record<string, Client> = remoteClients
      ? { ...this.state.clients, ...remoteClients }
      : { ...this.state.clients };
    const mergedLeads: Record<string, Lead> = remoteLeads
      ? { ...this.state.leads, ...remoteLeads }
      : { ...this.state.leads };
    const mergedTargets: Record<string, SalesTarget> = remoteTargets
      ? { ...this.state.targets, ...remoteTargets }
      : { ...this.state.targets };

    // Auto-generate booking slots ONLY for active events that are NOT deleted
    Object.values(mergedEvents).forEach((evt) => {
      if (!evt || !evt.id || !evt.date || !evt.banquetId) return;
      if (evt.status === 'cancelled') return;
      if (mergedDeletedIds[evt.id]) return;
      const existingSlot = Object.values(mergedSlots).find((s) => s && s.eventId === evt.id);
      if (!existingSlot) {
        const slotId = `slot_${evt.id}`;
        mergedSlots[slotId] = {
          id: slotId,
          banquetId: evt.banquetId,
          date: evt.date,
          startTime: evt.startTime || '18:00',
          endTime: evt.endTime || '23:30',
          bufferStartTime: evt.startTime || '17:00',
          bufferEndTime: evt.endTime || '23:59',
          eventId: evt.id,
          eventName: evt.name,
          status: evt.status === 'confirmed' ? 'confirmed' : 'tentative',
          organizationId: 'org_pearlexperiences',
          createdAt: evt.createdAt || new Date().toISOString(),
        };
      }
    });

    // Auto-generate invoice for EVERY booking that is NOT deleted
    Object.values(mergedEvents).forEach((evt) => {
      if (!evt || !evt.id || !evt.date) return;
      if (evt.status === 'cancelled') return;
      if (mergedDeletedIds[evt.id]) return;
      const existingInv = Object.values(mergedInvoices).find((i) => i && i.eventId === evt.id);
      if (!existingInv) {
        const invId = `inv_${evt.id}`;
        const finalTot = evt.finalAmount || evt.quotedAmount || 0;
        const advRec = evt.advanceReceived || 0;
        const remBal = Math.max(0, finalTot - advRec);
        mergedInvoices[invId] = {
          id: invId,
          invoiceNumber: `PX-INV-2026-${evt.id.slice(-4).toUpperCase()}`,
          invoiceDate: evt.date || evt.createdAt?.split('T')[0] || new Date().toISOString().split('T')[0],
          clientId: evt.clientId,
          clientName: evt.clientName,
          clientPhone: evt.clientPhone || evt.clientWhatsApp || '',
          clientEmail: '',
          clientAddress: '',
          eventId: evt.id,
          eventName: evt.name,
          eventType: evt.eventType,
          banquetName: evt.banquetName,
          eventDate: evt.date,
          eventTime: `${evt.startTime} - ${evt.endTime}`,
          items: [
            {
              id: `it_${evt.id}_1`,
              description: `${evt.banquetName || 'Venue'} Booking & Facilities (${evt.guestCount || 100} Pax)`,
              quantity: 1,
              unitPrice: finalTot,
              total: finalTot,
            },
          ],
          subtotal: finalTot,
          discount: evt.discount || 0,
          taxAmount: 0,
          finalTotal: finalTot,
          advancePaymentRequired: (evt.advanceRequested || 0) > 0,
          advanceRequested: evt.advanceRequested || advRec,
          actualAdvanceReceived: advRec,
          remainingBalance: remBal,
          paymentTerms: evt.paymentTerms || 'Standard payment terms apply.',
          status: remBal <= 0 && finalTot > 0 ? 'paid' : advRec > 0 ? 'partially_paid' : 'issued',
          attachments: evt.referencePhotos || [],
          includePhotosInPdf: Boolean(evt.referencePhotos && evt.referencePhotos.length > 0),
          createdBy: evt.createdBy || 'system',
          createdByName: evt.salespersonName || 'Sales Executive',
          createdAt: evt.createdAt || new Date().toISOString(),
          updatedAt: evt.updatedAt || new Date().toISOString(),
        };
      } else if ((!existingInv.attachments || existingInv.attachments.length === 0) && evt.referencePhotos && evt.referencePhotos.length > 0) {
        existingInv.attachments = evt.referencePhotos;
        existingInv.includePhotosInPdf = true;
      }
    });

    this.state = {
      ...this.state,
      deletedRecordIds: mergedDeletedIds,
      settings: { ...this.state.settings, ...(remoteState.settings || {}) },
      users: { ...this.state.users, ...(remoteState.users || {}) },
      banquets: mergedBanquets,
      clients: mergedClients,
      leads: mergedLeads,
      leadFollowUps: remoteState.leadFollowUps && typeof remoteState.leadFollowUps === 'object'
        ? { ...this.state.leadFollowUps, ...remoteState.leadFollowUps }
        : this.state.leadFollowUps,
      events: mergedEvents,
      bookingSlots: mergedSlots,
      vendors: remoteState.vendors && typeof remoteState.vendors === 'object'
        ? { ...this.state.vendors, ...remoteState.vendors }
        : this.state.vendors,
      vendorCategories: Array.isArray(remoteState.vendorCategories) && remoteState.vendorCategories.length > 0
        ? remoteState.vendorCategories
        : this.state.vendorCategories,
      checklistTemplates: { ...this.state.checklistTemplates, ...(remoteState.checklistTemplates || {}) },
      checklistItems: mergedChecklist,
      sales: mergedSales,
      invoices: mergedInvoices,
      payments: mergedPayments,
      activityLogs: Array.isArray(remoteState.activityLogs) && remoteState.activityLogs.length > 0
        ? remoteState.activityLogs
        : this.state.activityLogs,
      targets: mergedTargets,
      chartOfAccounts: remoteState.chartOfAccounts && typeof remoteState.chartOfAccounts === 'object'
        ? { ...this.state.chartOfAccounts, ...remoteState.chartOfAccounts }
        : this.state.chartOfAccounts,
      bankAccounts: remoteState.bankAccounts && typeof remoteState.bankAccounts === 'object'
        ? { ...this.state.bankAccounts, ...remoteState.bankAccounts }
        : this.state.bankAccounts,
      spreadsheets: (() => {
        const merged =
          remoteState.spreadsheets && typeof remoteState.spreadsheets === 'object'
            ? { ...this.state.spreadsheets, ...remoteState.spreadsheets }
            : { ...this.state.spreadsheets };
        Object.keys(merged).forEach((id) => {
          if (mergedDeletedIds[id]) delete merged[id];
        });
        return merged;
      })(),
      incomeRecords: remoteState.incomeRecords && typeof remoteState.incomeRecords === 'object'
        ? { ...this.state.incomeRecords, ...remoteState.incomeRecords }
        : this.state.incomeRecords,
      expenseRecords: remoteState.expenseRecords && typeof remoteState.expenseRecords === 'object'
        ? { ...this.state.expenseRecords, ...remoteState.expenseRecords }
        : this.state.expenseRecords,
      vendorBills: remoteState.vendorBills && typeof remoteState.vendorBills === 'object'
        ? { ...this.state.vendorBills, ...remoteState.vendorBills }
        : this.state.vendorBills,
      vendorPaymentRecords: remoteState.vendorPaymentRecords && typeof remoteState.vendorPaymentRecords === 'object'
        ? { ...this.state.vendorPaymentRecords, ...remoteState.vendorPaymentRecords }
        : this.state.vendorPaymentRecords,
      accountingPartners: remoteState.accountingPartners && typeof remoteState.accountingPartners === 'object'
        ? { ...this.state.accountingPartners, ...remoteState.accountingPartners }
        : this.state.accountingPartners,
      banquetPartnerMappings: remoteState.banquetPartnerMappings && typeof remoteState.banquetPartnerMappings === 'object'
        ? { ...this.state.banquetPartnerMappings, ...remoteState.banquetPartnerMappings }
        : this.state.banquetPartnerMappings,
      partnerSettlements: remoteState.partnerSettlements && typeof remoteState.partnerSettlements === 'object'
        ? { ...this.state.partnerSettlements, ...remoteState.partnerSettlements }
        : this.state.partnerSettlements,
      customerLedgerEntries: remoteState.customerLedgerEntries && typeof remoteState.customerLedgerEntries === 'object'
        ? { ...this.state.customerLedgerEntries, ...remoteState.customerLedgerEntries }
        : this.state.customerLedgerEntries,
      vendorLedgerEntries: remoteState.vendorLedgerEntries && typeof remoteState.vendorLedgerEntries === 'object'
        ? { ...this.state.vendorLedgerEntries, ...remoteState.vendorLedgerEntries }
        : this.state.vendorLedgerEntries,
      journalEntries: remoteState.journalEntries && typeof remoteState.journalEntries === 'object'
        ? { ...this.state.journalEntries, ...remoteState.journalEntries }
        : this.state.journalEntries,
      financialAuditLogs: Array.isArray(remoteState.financialAuditLogs) && remoteState.financialAuditLogs.length > 0
        ? remoteState.financialAuditLogs
        : this.state.financialAuditLogs,
      approvalThresholds: remoteState.approvalThresholds && typeof remoteState.approvalThresholds === 'object'
        ? { ...this.state.approvalThresholds, ...remoteState.approvalThresholds }
        : this.state.approvalThresholds,
    };

    if (this.state.events) {
      Object.values(this.state.events).forEach((e) => {
        if (e && !Array.isArray(e.vendorAssignments)) {
          e.vendorAssignments = [];
        }
        if (e && !Array.isArray(e.referencePhotos)) {
          e.referencePhotos = [];
        }
      });
    }

    if (this.state.users) {
      // Remove legacy dummy accounts with old domain
      Object.values(this.state.users).forEach((u) => {
        if (!u || typeof u !== 'object') return;
        const email = (u.email || '').toLowerCase();
        if (
          email === 'rahul.sales@perlevents.com' ||
          email === 'priya.manager@perlevents.com'
        ) {
          delete this.state.users[u.uid];
        }
        if (u.fullName && u.fullName.toLowerCase().includes('lakshya')) {
          u.fullName = 'Executive Management';
        }
      });

      // Guarantee standard active role accounts exist unless explicitly deleted
      initialUsers.forEach((u) => {
        if (!this.state.users[u.uid] && !mergedDeletedIds[u.uid]) {
          this.state.users[u.uid] = { ...u };
        }
      });
    }
    if (this.state.settings?.authorizedSignatoryName && this.state.settings.authorizedSignatoryName.toLowerCase().includes('lakshya')) {
      this.state.settings.authorizedSignatoryName = 'Authorized Signatory';
    }

    try {
      localStorage.setItem(`${STORAGE_KEY_PREFIX}state`, JSON.stringify(this.state));
      this.saveBackupLocalStorage(this.state);
    } catch (_) {}

    this.isSyncedWithCloud = true;
    this.pendingCloudPush = false;
    this.lastCloudSyncAt = new Date().toISOString();
    this.notify();
  }

  private loadInitialState(): DatabaseState {
    if (typeof window === 'undefined') {
      return this.getEmptyState();
    }

    try {
      const stored = localStorage.getItem(`${STORAGE_KEY_PREFIX}state`) || localStorage.getItem(BACKUP_STORAGE_KEY);
      if (stored) {
        const parsed: DatabaseState = JSON.parse(stored);
        if (!parsed.settings || typeof parsed.settings !== 'object') {
          parsed.settings = { ...initialSettings };
        }
        if (!parsed.users || typeof parsed.users !== 'object') {
          parsed.users = initialUsers.reduce((acc, u) => ({ ...acc, [u.uid]: u }), {});
        }
        if (!parsed.vendorCategories || !Array.isArray(parsed.vendorCategories) || parsed.vendorCategories.length === 0) {
          parsed.vendorCategories = [...DEFAULT_VENDOR_CATEGORIES];
        }
        if (!parsed.targets || typeof parsed.targets !== 'object') {
          parsed.targets = initialTargets.reduce((acc, t) => ({ ...acc, [t.id]: t }), {});
        }
        if (!parsed.banquets || typeof parsed.banquets !== 'object') {
          parsed.banquets = initialBanquets.reduce((acc, b) => ({ ...acc, [b.id]: b }), {});
        }
        if (!parsed.bookingSlots || typeof parsed.bookingSlots !== 'object') {
          parsed.bookingSlots = initialBookingSlots.reduce((acc, s) => ({ ...acc, [s.id]: s }), {});
        }
        if (!parsed.events || typeof parsed.events !== 'object') {
          parsed.events = initialEvents.reduce((acc, e) => ({ ...acc, [e.id]: e }), {});
        }
        if (!parsed.checklistItems || typeof parsed.checklistItems !== 'object') {
          parsed.checklistItems = {};
        }
        if (!parsed.deletedRecordIds || typeof parsed.deletedRecordIds !== 'object') {
          parsed.deletedRecordIds = {};
        }

        // Sync Pearlexperiences organization details
        parsed.settings.name = 'Pearl Experience';
        parsed.settings.brandTagline = 'Every Celebration is crafted like a Pearl – Rare, Valuable, Timeless, & Unforgettable.';
        parsed.settings.logoUrl = '/logo.png';
        parsed.settings.email = 'Pearlexperiencespvt.ltd@gmail.com';
        parsed.settings.invoiceFooter = 'Thank you for choosing Pearlexperiences. For queries, contact Pearlexperiencespvt.ltd@gmail.com.';
        if (!parsed.settings.authorizedSignatoryName) {
          parsed.settings.authorizedSignatoryName = 'Authorized Signatory';
        }
        if (!parsed.settings.authorizedSignatoryTitle) {
          parsed.settings.authorizedSignatoryTitle = 'Pearlexperiences Pvt. Ltd.';
        }
        if (!parsed.settings.taxNumber) {
          parsed.settings.taxNumber = '07AAAAA0000A1Z5';
        }

        // Ensure default users exist
        initialUsers.forEach((u) => {
          if (!parsed.users[u.uid]) {
            parsed.users[u.uid] = u;
          }
        });

        // Ensure event arrays are valid
        if (parsed.events) {
          Object.values(parsed.events).forEach((e) => {
            if (!e || typeof e !== 'object') return;
            if (!Array.isArray(e.vendorAssignments)) {
              e.vendorAssignments = [];
            }
            if (!Array.isArray(e.referencePhotos)) {
              e.referencePhotos = [];
            }
          });
        }

        // Guarantee standard active role accounts exist
        if (parsed.users) {
          Object.values(parsed.users).forEach((u) => {
            if (!u || typeof u !== 'object') return;
            const email = (u.email || '').toLowerCase();
            if (
              email === 'rahul.sales@perlevents.com' ||
              email === 'priya.manager@perlevents.com'
            ) {
              delete parsed.users[u.uid];
            }
            if (u.fullName && u.fullName.toLowerCase().includes('lakshya')) {
              u.fullName = 'Executive Management';
            }
          });

          initialUsers.forEach((u) => {
            if (!parsed.users[u.uid]) {
              parsed.users[u.uid] = { ...u };
            }
          });
        }
        if (parsed.settings.authorizedSignatoryName && parsed.settings.authorizedSignatoryName.toLowerCase().includes('lakshya')) {
          parsed.settings.authorizedSignatoryName = 'Authorized Signatory';
        }

        // Initialize accounting collections if not present
        if (!parsed.chartOfAccounts || Object.keys(parsed.chartOfAccounts).length === 0) {
          parsed.chartOfAccounts = initialChartOfAccounts.reduce((acc, c) => ({ ...acc, [c.id]: c }), {});
        }
        if (parsed.bankAccounts) {
          const legacyDummyIds = ['bank_cash_01', 'bank_hdfc_01', 'bank_icici_01', 'bank_upi_01'];
          legacyDummyIds.forEach((id) => {
            delete (parsed.bankAccounts as Record<string, BankAccount>)[id];
          });
        } else {
          parsed.bankAccounts = {};
        }
        if (!parsed.spreadsheets || Object.keys(parsed.spreadsheets).length === 0) {
          parsed.spreadsheets = { [initialDefaultWorkbook.id]: initialDefaultWorkbook };
        }
        if (!parsed.incomeRecords) parsed.incomeRecords = {};
        if (!parsed.expenseRecords) parsed.expenseRecords = {};
        if (!parsed.vendorBills) parsed.vendorBills = {};
        if (!parsed.vendorPaymentRecords) parsed.vendorPaymentRecords = {};
        if (!parsed.accountingPartners) parsed.accountingPartners = {};
        if (!parsed.banquetPartnerMappings) parsed.banquetPartnerMappings = {};
        if (!parsed.partnerSettlements) parsed.partnerSettlements = {};
        if (!parsed.customerLedgerEntries) parsed.customerLedgerEntries = {};
        if (!parsed.vendorLedgerEntries) parsed.vendorLedgerEntries = {};
        if (!parsed.journalEntries) parsed.journalEntries = {};
        if (!parsed.bankReconciliations) parsed.bankReconciliations = {};
        if (!parsed.financialAuditLogs) parsed.financialAuditLogs = [];
        if (!parsed.approvalThresholds) {
          parsed.approvalThresholds = {
            autoApproveExpenseBelow: 25000,
            requireAdminForVendorPaymentsAbove: 50000,
            requireAdminForPartnerSettlements: true,
            requireAdminForJournalEntries: true,
          };
        }

        return parsed;
      }
    } catch (e) {
      console.warn('Could not read from localStorage, using seed data:', e);
    }

    // Default Seed State
    const defaultState: DatabaseState = {
      deletedRecordIds: {},
      settings: initialSettings,
      users: initialUsers.reduce((acc, u) => ({ ...acc, [u.uid]: u }), {}),
      banquets: initialBanquets.reduce((acc, b) => ({ ...acc, [b.id]: b }), {}),
      clients: initialClients.reduce((acc, c) => ({ ...acc, [c.id]: c }), {}),
      leads: initialLeads.reduce((acc, l) => ({ ...acc, [l.id]: l }), {}),
      leadFollowUps: initialLeadFollowUps,
      events: initialEvents.reduce((acc, e) => ({ ...acc, [e.id]: e }), {}),
      bookingSlots: initialBookingSlots.reduce((acc, s) => ({ ...acc, [s.id]: s }), {}),
      vendors: initialVendors.reduce((acc, v) => ({ ...acc, [v.id]: v }), {}),
      vendorCategories: [...DEFAULT_VENDOR_CATEGORIES],
      checklistTemplates: initialChecklistTemplates.reduce((acc, t) => ({ ...acc, [t.id]: t }), {}),
      checklistItems: initialChecklistItems,
      sales: initialSales.reduce((acc, s) => ({ ...acc, [s.id]: s }), {}),
      invoices: initialInvoices.reduce((acc, i) => ({ ...acc, [i.id]: i }), {}),
      payments: initialPayments.reduce((acc, p) => ({ ...acc, [p.id]: p }), {}),
      activityLogs: initialActivityLogs,
      targets: initialTargets.reduce((acc, t) => ({ ...acc, [t.id]: t }), {}),

      // Accounting defaults
      chartOfAccounts: initialChartOfAccounts.reduce((acc, c) => ({ ...acc, [c.id]: c }), {}),
      bankAccounts: initialBankAccounts.reduce((acc, b) => ({ ...acc, [b.id]: b }), {}),
      spreadsheets: { [initialDefaultWorkbook.id]: initialDefaultWorkbook },
      incomeRecords: {},
      expenseRecords: {},
      vendorBills: {},
      vendorPaymentRecords: {},
      accountingPartners: {},
      banquetPartnerMappings: {},
      partnerSettlements: {},
      customerLedgerEntries: {},
      vendorLedgerEntries: {},
      journalEntries: {},
      bankReconciliations: {},
      financialAuditLogs: [],
      approvalThresholds: {
        autoApproveExpenseBelow: 25000,
        requireAdminForVendorPaymentsAbove: 50000,
        requireAdminForPartnerSettlements: true,
        requireAdminForJournalEntries: true,
      },
    };

    try {
      localStorage.setItem(`${STORAGE_KEY_PREFIX}state`, JSON.stringify(defaultState));
    } catch (_) {}
    return defaultState;
  }

  private getEmptyState(): DatabaseState {
    return {
      deletedRecordIds: {},
      settings: initialSettings,
      users: {},
      banquets: {},
      clients: {},
      leads: {},
      leadFollowUps: {},
      events: {},
      bookingSlots: {},
      vendors: {},
      vendorCategories: [...DEFAULT_VENDOR_CATEGORIES],
      checklistTemplates: {},
      checklistItems: {},
      sales: {},
      invoices: {},
      payments: {},
      activityLogs: [],
      targets: {},

      chartOfAccounts: {},
      bankAccounts: {},
      spreadsheets: {},
      incomeRecords: {},
      expenseRecords: {},
      vendorBills: {},
      vendorPaymentRecords: {},
      accountingPartners: {},
      banquetPartnerMappings: {},
      partnerSettlements: {},
      customerLedgerEntries: {},
      vendorLedgerEntries: {},
      journalEntries: {},
      bankReconciliations: {},
      financialAuditLogs: [],
      approvalThresholds: {
        autoApproveExpenseBelow: 25000,
        requireAdminForVendorPaymentsAbove: 50000,
        requireAdminForPartnerSettlements: true,
        requireAdminForJournalEntries: true,
      },
    };
  }

  public saveState(state: DatabaseState) {
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(`${STORAGE_KEY_PREFIX}state`, JSON.stringify(state));
        this.saveBackupLocalStorage(state);
        this.broadcastChannel?.postMessage({ type: 'SYNC_STATE' });
      } catch (e) {
        console.error('Failed to write to localStorage:', e);
      }
    }

    if (isFirebaseConfigured()) {
      if (this.hasBusinessData(state)) {
        writeBackupSnapshot(state).catch(() => {});
      }
      if (!this.hasSyncedFromFirebase) {
        this.isSyncedWithCloud = false;
        this.pendingCloudPush = true;
        return;
      }
      writeRealtimeNode('pearlexperiences/state', state)
        .then((ok) => {
          if (ok) {
            this.isSyncedWithCloud = true;
            this.pendingCloudPush = false;
            this.lastCloudSyncAt = new Date().toISOString();
          } else {
            this.isSyncedWithCloud = false;
            this.pendingCloudPush = true;
          }
          this.notify();
        })
        .catch(() => {
          this.isSyncedWithCloud = false;
          this.pendingCloudPush = true;
          this.notify();
        });
    }
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  public notify() {
    this.listeners.forEach((l) => l());
  }

  // State Getters
  public getState(): DatabaseState {
    return {
      ...this.state,
      checklistItems: { ...this.state.checklistItems },
      events: { ...this.state.events },
      banquets: { ...this.state.banquets },
      clients: { ...this.state.clients },
      leads: { ...this.state.leads },
      sales: { ...this.state.sales },
      invoices: { ...this.state.invoices },
      payments: { ...this.state.payments },
      users: { ...this.state.users },
      bookingSlots: { ...this.state.bookingSlots },
      vendors: { ...this.state.vendors },
      vendorCategories: [...(this.state.vendorCategories || DEFAULT_VENDOR_CATEGORIES)],
      activityLogs: [...this.state.activityLogs],
    };
  }

  public resetToSeedData() {
    localStorage.removeItem(`${STORAGE_KEY_PREFIX}state`);
    this.state = this.loadInitialState();
    this.notify();
  }

  // --- ATOMIC AUDIT LOGGING ---
  public logActivity(log: Omit<ActivityLog, 'id' | 'timestamp'>) {
    const newLog: ActivityLog = {
      ...log,
      id: `act_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      timestamp: new Date().toISOString(),
    };
    this.state.activityLogs = [newLog, ...this.state.activityLogs];
    this.saveState(this.state);
    this.notify();
  }

  // --- USER & EMPLOYEE ACCOUNT MANAGEMENT (Admin Only) ---
  public createEmployeeAccount(
    adminUser: UserProfile,
    data: {
      fullName: string;
      email: string;
      phone?: string;
      role: 'salesperson' | 'manager' | 'partner' | 'accountant';
      initialPassword?: string;
      customUid?: string;
      assignedBanquetIds?: string[];
      employeeId?: string;
      designation?: string;
      joiningDate?: string;
      assignedPermissions?: string[];
      notes?: string;
    }
  ): { success: boolean; user?: UserProfile; error?: string } {
    if (adminUser.role !== 'admin') {
      return { success: false, error: 'Unauthorized: Only an Administrator can provision employee accounts.' };
    }

    const emailNormalized = data.email.trim().toLowerCase();
    const existing = Object.values(this.state.users).find(
      (u) => u.email.toLowerCase() === emailNormalized
    );
    if (existing) {
      return { success: false, error: `Account with email ${emailNormalized} already exists.` };
    }

    const newUid = data.customUid || `usr_${data.role}_${Date.now()}`;
    const newUser: UserProfile = {
      uid: newUid,
      fullName: data.fullName.trim(),
      email: emailNormalized,
      phone: data.phone?.trim() || '',
      role: data.role,
      organizationId: adminUser.organizationId,
      isActive: true,
      createdAt: new Date().toISOString(),
      createdBy: adminUser.uid,
      updatedAt: new Date().toISOString(),
      assignedBanquetIds: data.assignedBanquetIds || [],
      employeeId: data.employeeId || (data.role === 'accountant' ? `PE-ACC-${String(Date.now()).slice(-4)}` : undefined),
      designation: data.designation || (data.role === 'accountant' ? 'Financial Accountant' : undefined),
      joiningDate: data.joiningDate || new Date().toISOString().split('T')[0],
      assignedPermissions: data.assignedPermissions || (data.role === 'accountant' ? [
        'dashboard',
        'sales',
        'banquets',
        'income',
        'expenses',
        'vendor_payments',
        'partner_financials',
        'ledgers',
        'reports',
        'spreadsheet',
        'calculator',
        'double_entry',
        'cash_bank',
      ] : undefined),
      notes: data.notes || '',
      initialPassword: data.initialPassword || (data.role === 'accountant' ? 'account123' : undefined),
      password: data.initialPassword || (data.role === 'accountant' ? 'account123' : undefined),
    };

    this.state.users[newUid] = newUser;
    if (data.role === 'accountant') {
      if (!this.state.accountants) this.state.accountants = {};
      this.state.accountants[newUid] = newUser;
      if (isFirebaseConfigured()) {
        writeRealtimeNode(`accountants/${newUid}`, newUser).catch(() => {});
      }
    }

    // Sync banquets assignedSalespersonId
    if (data.role === 'salesperson' && Array.isArray(data.assignedBanquetIds)) {
      data.assignedBanquetIds.forEach((bId) => {
        if (this.state.banquets[bId]) {
          this.state.banquets[bId].assignedSalespersonId = newUid;
          if (isFirebaseConfigured()) {
            writeRealtimeNode(`pearlexperiences/state/banquets/${bId}`, this.state.banquets[bId]).catch(() => {});
          }
        }
      });
    }
    this.logActivity({
      actorId: adminUser.uid,
      actorName: adminUser.fullName,
      actorRole: adminUser.role,
      action: `Created ${data.role === 'salesperson' ? 'Salesperson' : 'Manager'} Account`,
      module: 'users',
      recordId: newUid,
      details: `Provisioned ${newUser.fullName} (${newUser.email}) with role ${newUser.role}.`,
    });

    this.saveState(this.state);
    this.notify();
    return { success: true, user: newUser };
  }

  public updateEmployeeAccount(
    adminUser: UserProfile,
    uid: string,
    data: {
      fullName?: string;
      email?: string;
      phone?: string;
      role?: 'salesperson' | 'manager' | 'partner' | 'accountant';
      assignedBanquetIds?: string[];
      password?: string;
      employeeId?: string;
      designation?: string;
      joiningDate?: string;
      assignedPermissions?: string[];
      notes?: string;
    }
  ): { success: boolean; user?: UserProfile; error?: string } {
    if (adminUser.role !== 'admin') {
      return { success: false, error: 'Unauthorized: Only an Administrator can update employee accounts.' };
    }

    const user = this.state.users[uid];
    if (!user) {
      return { success: false, error: 'User account not found.' };
    }

    if (data.email) {
      const emailNormalized = data.email.trim().toLowerCase();
      const existing = Object.values(this.state.users).find(
        (u) => u.uid !== uid && u.email.toLowerCase() === emailNormalized
      );
      if (existing) {
        return { success: false, error: `Account with email ${emailNormalized} already exists.` };
      }
      user.email = emailNormalized;
    }

    if (data.password && data.password.trim()) {
      const cleanPwd = data.password.trim();
      user.password = cleanPwd;
      user.initialPassword = cleanPwd;
      const cleanEmail = user.email.toLowerCase();
      if (DEFAULT_USER_CREDENTIALS[cleanEmail]) {
        DEFAULT_USER_CREDENTIALS[cleanEmail].password = cleanPwd;
      }
    }

    if (data.fullName) user.fullName = data.fullName.trim();
    if (data.phone !== undefined) user.phone = data.phone.trim();
    if (data.role) user.role = data.role;
    if (data.employeeId !== undefined) user.employeeId = data.employeeId;
    if (data.designation !== undefined) user.designation = data.designation;
    if (data.joiningDate !== undefined) user.joiningDate = data.joiningDate;
    if (data.assignedPermissions !== undefined) user.assignedPermissions = data.assignedPermissions;
    if (data.notes !== undefined) user.notes = data.notes;
    if (data.assignedBanquetIds !== undefined) {
      user.assignedBanquetIds = [...data.assignedBanquetIds];
      const newBIds = new Set(data.assignedBanquetIds);
      Object.values(this.state.banquets).forEach((b) => {
        if (newBIds.has(b.id)) {
          b.assignedSalespersonId = user.uid;
          if (isFirebaseConfigured()) {
            writeRealtimeNode(`pearlexperiences/state/banquets/${b.id}`, b).catch(() => {});
          }
        } else if (b.assignedSalespersonId === user.uid) {
          delete b.assignedSalespersonId;
          if (isFirebaseConfigured()) {
            writeRealtimeNode(`pearlexperiences/state/banquets/${b.id}`, b).catch(() => {});
          }
        }
      });
    }
    user.updatedAt = new Date().toISOString();

    if (isFirebaseConfigured()) {
      writeRealtimeNode(`pearlexperiences/state/users/${user.uid}`, user).catch(() => {});
    }

    this.logActivity({
      actorId: adminUser.uid,
      actorName: adminUser.fullName,
      actorRole: adminUser.role,
      action: `Updated ${user.role === 'salesperson' ? 'Salesperson' : 'Employee'} Profile`,
      module: 'users',
      recordId: uid,
      details: `Updated ${user.fullName} (${user.email}). Assigned to ${user.assignedBanquetIds?.length || 0} venues.`,
    });

    this.saveState(this.state);
    this.notify();
    return { success: true, user };
  }

  public toggleUserStatus(adminUser: UserProfile, uid: string): { success: boolean; error?: string } {
    if (adminUser.role !== 'admin') {
      return { success: false, error: 'Unauthorized: Only Admin can modify account status.' };
    }
    const user = this.state.users[uid];
    if (!user) return { success: false, error: 'User not found.' };
    if (user.uid === adminUser.uid) {
      return { success: false, error: 'Cannot deactivate your own Administrator account.' };
    }

    user.isActive = !user.isActive;
    user.updatedAt = new Date().toISOString();

    if (isFirebaseConfigured()) {
      writeRealtimeNode(`pearlexperiences/state/users/${user.uid}`, user).catch(() => {});
    }

    this.logActivity({
      actorId: adminUser.uid,
      actorName: adminUser.fullName,
      actorRole: adminUser.role,
      action: user.isActive ? 'Activated User' : 'Deactivated User',
      module: 'users',
      recordId: uid,
      details: `${user.fullName} (${user.email}) status changed to ${user.isActive ? 'Active' : 'Inactive'}.`,
    });

    this.saveState(this.state);
    this.notify();
    return { success: true };
  }

  public deleteEmployeeAccount(adminUser: UserProfile, uid: string): { success: boolean; error?: string } {
    if (adminUser.role !== 'admin') {
      return { success: false, error: 'Unauthorized: Only Admin can delete accounts.' };
    }
    const user = this.state.users[uid];
    if (!user) return { success: false, error: 'User not found.' };
    if (user.uid === adminUser.uid) {
      return { success: false, error: 'Cannot delete your own Administrator account.' };
    }

    const roleName = user.role === 'salesperson' ? 'Salesperson' : user.role === 'manager' ? 'Operations Manager' : 'Employee';
    const userName = user.fullName;
    const userEmail = user.email;

    // Delete user from state and record in deletedRecordIds so it never resurrects
    if (!this.state.deletedRecordIds) this.state.deletedRecordIds = {};
    this.state.deletedRecordIds[uid] = Date.now();
    delete this.state.users[uid];

    // Clean up any assigned references in banquets
    Object.values(this.state.banquets).forEach((banquet) => {
      if (banquet.assignedSalespersonId === uid) {
        delete banquet.assignedSalespersonId;
      }
      if (banquet.assignedManagerId === uid) {
        delete banquet.assignedManagerId;
      }
    });

    this.logActivity({
      actorId: adminUser.uid,
      actorName: adminUser.fullName,
      actorRole: adminUser.role,
      action: `Deleted ${roleName} Account`,
      module: 'users',
      recordId: uid,
      details: `Permanently deleted ${userName} (${userEmail}) from the organization.`,
    });

    if (isFirebaseConfigured()) {
      writeRealtimeNode(`pearlexperiences/state/users/${uid}`, null).catch(() => {});
    }

    this.saveState(this.state);
    this.notify();
    return { success: true };
  }

  // --- BANQUET MANAGEMENT ---
  public transferBanquetSales(
    adminUser: UserProfile,
    fromBanquetId: string,
    toBanquetId: string
  ): { success: boolean; transferredCount?: number; error?: string } {
    if (adminUser.role !== 'admin') {
      return { success: false, error: 'Unauthorized: Only Admin can transfer banquet sales.' };
    }
    if (fromBanquetId === toBanquetId) {
      return { success: false, error: 'Source and target banquets must be different.' };
    }
    const sourceBanquet = this.state.banquets[fromBanquetId];
    const targetBanquet = this.state.banquets[toBanquetId];
    if (!sourceBanquet || !targetBanquet) {
      return { success: false, error: 'Invalid source or target banquet.' };
    }

    let transferredCount = 0;
    const transferredEventIds = new Set<string>();
    const sourceNameNorm = sourceBanquet.name.trim().toLowerCase();

    Object.values(this.state.sales || {}).forEach((sale) => {
      if (sale && sale.banquetId === fromBanquetId) {
        sale.banquetId = toBanquetId;
        sale.banquetName = targetBanquet.name;
        sale.updatedAt = new Date().toISOString();
        transferredCount++;
      }
    });

    Object.values(this.state.events || {}).forEach((evt) => {
      if (evt && evt.banquetId === fromBanquetId) {
        evt.banquetId = toBanquetId;
        evt.banquetName = targetBanquet.name;
        evt.updatedAt = new Date().toISOString();
        transferredEventIds.add(evt.id);
        transferredCount++;
      }
    });

    Object.values(this.state.invoices || {}).forEach((inv) => {
      if (
        inv &&
        (transferredEventIds.has(inv.eventId) ||
          (inv.banquetName && inv.banquetName.trim().toLowerCase() === sourceNameNorm))
      ) {
        inv.banquetName = targetBanquet.name;
        inv.updatedAt = new Date().toISOString();
        transferredCount++;
      }
    });

    this.saveBackupLocalStorage(this.state);
    this.notify();
    return { success: true, transferredCount };
  }

  public deleteBanquet(adminUser: UserProfile, banquetId: string): { success: boolean; error?: string } {
    if (adminUser.role !== 'admin') {
      return { success: false, error: 'Unauthorized: Only Admin can delete banquets.' };
    }
    const banquet = this.state.banquets[banquetId];
    if (!banquet) {
      return { success: false, error: 'Banquet not found.' };
    }

    const hasSales = Object.values(this.state.sales || {}).some((s) => s && s.banquetId === banquetId);
    const hasEvents = Object.values(this.state.events || {}).some((e) => e && e.banquetId === banquetId);
    const hasInvoices = Object.values(this.state.invoices || {}).some(
      (i) => i && i.banquetName === banquet.name
    );

    if (hasSales || hasEvents || hasInvoices) {
      return {
        success: false,
        error: 'Cannot delete banquet because it has existing sales, events, or invoices. Please transfer them first.',
      };
    }

    delete this.state.banquets[banquetId];
    this.saveBackupLocalStorage(this.state);
    this.notify();
    return { success: true };
  }

  public saveBanquet(adminUser: UserProfile, banquet: Banquet): { success: boolean; error?: string } {
    if (adminUser.role !== 'admin') {
      return { success: false, error: 'Unauthorized: Only Admin can manage banquets.' };
    }
    const isNew = !this.state.banquets[banquet.id];
    const prevSalespersonId = this.state.banquets[banquet.id]?.assignedSalespersonId;
    banquet.updatedAt = new Date().toISOString();
    if (isNew) banquet.createdAt = new Date().toISOString();

    this.state.banquets[banquet.id] = banquet;

    // Two-way synchronization with UserProfile.assignedBanquetIds
    if (prevSalespersonId && prevSalespersonId !== banquet.assignedSalespersonId) {
      const prevUser = this.state.users[prevSalespersonId];
      if (prevUser && Array.isArray(prevUser.assignedBanquetIds)) {
        prevUser.assignedBanquetIds = prevUser.assignedBanquetIds.filter((bId) => bId !== banquet.id);
        if (isFirebaseConfigured()) {
          writeRealtimeNode(`pearlexperiences/state/users/${prevUser.uid}`, prevUser).catch(() => {});
        }
      }
    }

    if (banquet.assignedSalespersonId) {
      const assignedUser = this.state.users[banquet.assignedSalespersonId];
      if (assignedUser) {
        const curIds = Array.isArray(assignedUser.assignedBanquetIds) ? assignedUser.assignedBanquetIds : [];
        if (!curIds.includes(banquet.id)) {
          assignedUser.assignedBanquetIds = [...curIds, banquet.id];
          if (isFirebaseConfigured()) {
            writeRealtimeNode(`pearlexperiences/state/users/${assignedUser.uid}`, assignedUser).catch(() => {});
          }
        }
      }
    }
    this.logActivity({
      actorId: adminUser.uid,
      actorName: adminUser.fullName,
      actorRole: adminUser.role,
      action: isNew ? 'Created Banquet' : 'Updated Banquet',
      module: 'banquets',
      recordId: banquet.id,
      details: `${banquet.name} (${banquet.capacity} pax, base tariff ₹${(Number(banquet.basePrice) || 0).toLocaleString('en-IN')}).`,
    });

    if (isFirebaseConfigured()) {
      writeRealtimeNode(`pearlexperiences/state/banquets/${banquet.id}`, banquet).catch(() => {});
    }

    this.saveState(this.state);
    this.notify();
    return { success: true };
  }

  // --- CONCURRENCY-SAFE AVAILABILITY VALIDATION ---
  /**
   * Helper: converts "HH:mm" to minutes from midnight
   */
  private timeToMinutes(timeStr: string): number {
    const [h, m] = timeStr.split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  }

  private minutesToTime(totalMins: number): string {
    const normalized = (totalMins + 24 * 60) % (24 * 60);
    const h = Math.floor(normalized / 60);
    const m = normalized % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  /**
   * Checks whether two time intervals [startA, endA) and [startB, endB) overlap.
   */
  public checkOverlap(
    startA: string,
    endA: string,
    startB: string,
    endB: string
  ): boolean {
    const sA = this.timeToMinutes(startA);
    let eA = this.timeToMinutes(endA);
    if (eA <= sA) eA += 24 * 60; // Crosses midnight

    const sB = this.timeToMinutes(startB);
    let eB = this.timeToMinutes(endB);
    if (eB <= sB) eB += 24 * 60;

    return Math.max(sA, sB) < Math.min(eA, eB);
  }

  /**
   * Validates if a banquet hall has overlapping bookings on date with buffers.
   */
  public validateAvailability(params: {
    banquetId: string;
    date: string;
    startTime: string;
    endTime: string;
    excludeEventId?: string;
  }): {
    isAvailable: boolean;
    conflictReason?: string;
    conflictingBooking?: BookingSlot;
    remainingSlotsToday?: number;
    maxBookingsPerDay?: number;
  } {
    const banquet = this.state.banquets[params.banquetId];
    const maxDailyLimit = banquet?.maxBookingsPerDay || 2;

    const existingSlots = Object.values(this.state.bookingSlots).filter(
      (slot) =>
        slot.banquetId === params.banquetId &&
        slot.date === params.date &&
        slot.status !== 'cancelled' &&
        (!params.excludeEventId || slot.eventId !== params.excludeEventId)
    );

    // 1. Check max daily bookings count rule
    if (existingSlots.length >= maxDailyLimit) {
      return {
        isAvailable: false,
        conflictReason: `Daily booking limit reached: ${banquet?.name || 'This venue'} can only be booked ${maxDailyLimit} time${maxDailyLimit === 1 ? '' : 's'} per day (already has ${existingSlots.length} booking${existingSlots.length === 1 ? '' : 's'} on ${params.date}).`,
        remainingSlotsToday: 0,
        maxBookingsPerDay: maxDailyLimit,
      };
    }

    const setupBuffer = this.state.settings.defaultSetupBufferMinutes || 60;
    const cleanupBuffer = this.state.settings.defaultCleanupBufferMinutes || 60;

    const requestedStartMins = this.timeToMinutes(params.startTime);
    let requestedEndMins = this.timeToMinutes(params.endTime);
    if (requestedEndMins <= requestedStartMins) requestedEndMins += 24 * 60;

    // Expand with buffers
    const effectiveStart = this.minutesToTime(requestedStartMins - setupBuffer);
    const effectiveEnd = this.minutesToTime(requestedEndMins + cleanupBuffer);

    for (const slot of existingSlots) {
      // Overlap with existing booked slot including buffer
      const slotStart = slot.bufferStartTime || slot.startTime;
      const slotEnd = slot.bufferEndTime || slot.endTime;

      if (this.checkOverlap(effectiveStart, effectiveEnd, slotStart, slotEnd)) {
        return {
          isAvailable: false,
          conflictReason: `Time conflict with existing booking "${slot.eventName}" (${slot.startTime} - ${slot.endTime}, status: ${slot.status}). A buffer of ${setupBuffer} min setup & ${cleanupBuffer} min cleanup is required between events.`,
          conflictingBooking: slot,
          remainingSlotsToday: Math.max(0, maxDailyLimit - existingSlots.length),
          maxBookingsPerDay: maxDailyLimit,
        };
      }
    }

    return {
      isAvailable: true,
      remainingSlotsToday: Math.max(0, maxDailyLimit - existingSlots.length),
      maxBookingsPerDay: maxDailyLimit,
    };
  }

  // --- DIRECT SALE & ATOMIC BOOKING ENGINE ---
  public createDirectSale(
    currentUser: UserProfile,
    data: {
      client: {
        id?: string;
        fullName: string;
        primaryPhone: string;
        whatsApp: string;
        email?: string;
        address?: string;
      };
      event: {
        name: string;
        eventType: string;
        banquetId: string;
        date: string;
        startTime: string;
        endTime: string;
        guestCount: number;
        requirements: string;
        specialInstructions?: string;
        managerId?: string;
        salespersonId?: string;
        referencePhotos?: Attachment[];
      };
      financials: {
        quotedAmount?: number;
        discount?: number;
        advanceRequested?: number;
        advanceReceived?: number;
        paymentTerms?: string;
        notes?: string;
      };
      vendorAssignments?: Array<{
        vendorId?: string;
        vendorName?: string;
        vendorPhone?: string;
        vendorWhatsApp?: string;
        category: string;
        requirements?: string;
        quotedAmount?: number;
      }>;
      customChecklists?: Array<{ title: string; category?: string; description?: string }>;
      items?: InvoiceItem[];
      createInvoice?: boolean;
      convertedFromLeadId?: string;
    }
  ): { success: boolean; event?: EventRecord; invoice?: Invoice; error?: string } {
    // 1. Availability validation (Atomic lock check)
    const availability = this.validateAvailability({
      banquetId: data.event.banquetId,
      date: data.event.date,
      startTime: data.event.startTime,
      endTime: data.event.endTime,
    });

    if (!availability.isAvailable) {
      return { success: false, error: availability.conflictReason };
    }

    const banquet = this.state.banquets[data.event.banquetId];
    if (!banquet) return { success: false, error: 'Selected banquet hall not found.' };

    // 2. Create or find Client
    let clientId = data.client.id;
    if (!clientId) {
      // Check phone match
      const existingClient = Object.values(this.state.clients).find(
        (c) => c.primaryPhone === data.client.primaryPhone
      );
      if (existingClient) {
        clientId = existingClient.id;
      } else {
        clientId = `cli_${Date.now()}`;
        const newClient: Client = {
          id: clientId,
          fullName: data.client.fullName.trim(),
          primaryPhone: data.client.primaryPhone.trim(),
          whatsApp: data.client.whatsApp?.trim() || data.client.primaryPhone.trim(),
          email: data.client.email?.trim() || '',
          address: data.client.address?.trim() || '',
          createdAt: new Date().toISOString(),
          createdBy: currentUser.uid,
          referencePhotos: [],
        };
        this.state.clients[clientId] = newClient;
      }
    }

    const client = this.state.clients[clientId]!;
    const eventId = `evt_${Date.now()}`;
    const setupBuffer = this.state.settings.defaultSetupBufferMinutes || 60;
    const cleanupBuffer = this.state.settings.defaultCleanupBufferMinutes || 60;
    const startMins = this.timeToMinutes(data.event.startTime);
    let endMins = this.timeToMinutes(data.event.endTime);
    if (endMins <= startMins) endMins += 24 * 60;

    const bufferStartTime = this.minutesToTime(startMins - setupBuffer);
    const bufferEndTime = this.minutesToTime(endMins + cleanupBuffer);

    // 3. Create Booking Slot
    const slotId = `bs_${eventId}`;
    const newSlot: BookingSlot = {
      id: slotId,
      banquetId: banquet.id,
      date: data.event.date,
      startTime: data.event.startTime,
      endTime: data.event.endTime,
      bufferStartTime,
      bufferEndTime,
      eventId,
      eventName: data.event.name,
      status: 'confirmed',
      organizationId: currentUser.organizationId,
      createdAt: new Date().toISOString(),
    };
    this.state.bookingSlots[slotId] = newSlot;

    // 4. Vendor Assignments with flexible custom vendor creation
    const assignments = (data.vendorAssignments || []).map((va, idx) => {
      let vendor = va.vendorId ? this.state.vendors[va.vendorId] : undefined;
      let vId = va.vendorId;
      const vName = va.vendorName?.trim() || (vendor ? vendor.businessName : `Vendor ${idx + 1}`);
      const vPhone = va.vendorPhone?.trim() || (vendor ? vendor.phone : '');
      const vWhatsApp = va.vendorWhatsApp?.trim() || (vendor ? vendor.whatsApp : vPhone);

      // Register new custom vendor into directory if not present
      if (!vId || !vendor) {
        vId = `vnd_${Date.now()}_${idx}`;
        const newVendorRecord: Vendor = {
          id: vId,
          businessName: vName,
          contactPerson: vName,
          phone: vPhone,
          whatsApp: vWhatsApp,
          categories: [va.category || 'General'],
          serviceArea: 'All Banquets',
          pricingNotes: '',
          internalNotes: 'Registered during direct sale',
          isActive: true,
          createdAt: new Date().toISOString(),
        };
        this.state.vendors[vId] = newVendorRecord;
      }

      return {
        id: `va_${eventId}_${idx + 1}`,
        eventId,
        vendorId: vId,
        vendorName: vName,
        vendorPhone: vPhone,
        vendorWhatsApp: vWhatsApp,
        category: va.category || 'General',
        requirements: va.requirements || '',
        quotedAmount: Number(va.quotedAmount) || 0,
        contactStatus: 'not_contacted' as ReminderStatus,
        workStatus: 'pending' as WorkStatus,
        assignedBy: currentUser.fullName,
        assignedAt: new Date().toISOString(),
      };
    });

    const quoted = Number(data.financials?.quotedAmount) || 0;
    const disc = Number(data.financials?.discount) || 0;
    const finalAmount = Math.max(0, quoted - disc);
    const advanceRec = Number(data.financials?.advanceReceived) || 0;
    const advanceReq = Number(data.financials?.advanceRequested) || advanceRec;
    const remainingBal = Math.max(0, finalAmount - advanceRec);

    const manager = data.event.managerId ? this.state.users[data.event.managerId] : undefined;

    const assignedSalesperson = data.event.salespersonId && this.state.users[data.event.salespersonId]
      ? this.state.users[data.event.salespersonId]
      : currentUser;

    // 5. Create Event Record
    const newEvent: EventRecord = {
      id: eventId,
      name: data.event.name,
      eventType: data.event.eventType,
      clientId,
      clientName: client.fullName,
      clientPhone: client.primaryPhone,
      clientWhatsApp: client.whatsApp,
      banquetId: banquet.id,
      banquetName: banquet.name,
      date: data.event.date,
      startTime: data.event.startTime,
      endTime: data.event.endTime,
      guestCount: data.event.guestCount,
      requirements: data.event.requirements,
      specialInstructions: data.event.specialInstructions || '',
      status: 'confirmed',
      salespersonId: assignedSalesperson.uid,
      salespersonName: assignedSalesperson.fullName,
      managerId: manager?.uid,
      managerName: manager?.fullName,
      quotedAmount: quoted,
      discount: disc,
      finalAmount,
      advanceRequested: advanceReq,
      advanceReceived: advanceRec,
      remainingBalance: remainingBal,
      paymentTerms: data.financials?.paymentTerms || 'Standard terms apply.',
      referencePhotos: data.event.referencePhotos || [],
      vendorAssignments: assignments,
      items: data.items && data.items.length > 0 ? data.items : undefined,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      createdBy: currentUser.uid,
    };
    this.state.events[eventId] = newEvent;

    // 6. Generate Manager Checklist strictly from Assigned Vendors & Custom Checkboxes (NO dummy checkboxes)
    const checklistItems: ChecklistItem[] = [];

    // A) Assigned Vendor Checkboxes (e.g. 'Decoration by "Vendor Name"')
    assignments.forEach((va, idx) => {
      checklistItems.push({
        id: `cli_${eventId}_vnd_${idx + 1}`,
        eventId,
        title: `${va.category} by "${va.vendorName}"`,
        description: va.requirements
          ? `Deliverables: ${va.requirements}`
          : `Vendor: ${va.vendorName} (${va.vendorPhone || 'Phone unassigned'})`,
        category: va.category,
        relatedVendorId: va.vendorId,
        relatedVendorName: va.vendorName,
        assignedManagerId: manager?.uid,
        status: 'pending',
      });
    });

    // B) Custom Checkboxes added by Sales or Admin in the form
    if (Array.isArray(data.customChecklists)) {
      data.customChecklists.forEach((cb: any, idx: number) => {
        const rawTitle = typeof cb === 'string' ? cb : cb?.title;
        const trimmedTitle = typeof rawTitle === 'string' ? rawTitle.trim() : '';
        if (trimmedTitle) {
          checklistItems.push({
            id: `cli_${eventId}_cst_${idx + 1}`,
            eventId,
            title: trimmedTitle,
            description: typeof cb === 'object' && cb?.description ? String(cb.description).trim() : '',
            category: typeof cb === 'object' && cb?.category ? String(cb.category) : 'Operations',
            assignedManagerId: manager?.uid,
            status: 'pending',
          });
        }
      });
    }

    this.state.checklistItems[eventId] = checklistItems;

    // 7. Create Sale Entity
    const saleId = `sale_${eventId}`;
    const newSale: Sale = {
      id: saleId,
      clientId,
      clientName: client.fullName,
      eventId,
      eventName: newEvent.name,
      banquetId: banquet.id,
      banquetName: banquet.name,
      salespersonId: assignedSalesperson.uid,
      salespersonName: assignedSalesperson.fullName,
      saleDate: new Date().toISOString().split('T')[0],
      grossAmount: quoted,
      discount: disc,
      finalSaleAmount: finalAmount,
      advanceRequested: advanceReq,
      paymentsReceived: advanceRec,
      outstandingBalance: remainingBal,
      status: 'confirmed',
      notes: `Direct Sale booked by ${currentUser.fullName}`,
      createdBy: currentUser.uid,
      createdAt: new Date().toISOString(),
    };
    this.state.sales[saleId] = newSale;

    // 8. Record Advance Payment if received > 0
    if (advanceRec > 0) {
      const paymentId = `pay_${Date.now()}`;
      const newPayment: Payment = {
        id: paymentId,
        clientId,
        clientName: client.fullName,
        saleId,
        eventId,
        amount: advanceRec,
        paymentDate: new Date().toISOString().split('T')[0],
        paymentMethod: 'bank_transfer',
        referenceNumber: `ADV-RCPT-${Date.now().toString().slice(-6)}`,
        notes: 'Initial advance booking deposit',
        recordedBy: currentUser.uid,
        recordedByName: currentUser.fullName,
        createdAt: new Date().toISOString(),
      };
      this.state.payments[paymentId] = newPayment;
    }

    // 9. Create Invoice for booking (Every booking should show in invoices as an invoice)
    let createdInvoice: Invoice | undefined;
    if (data.createInvoice !== false) {
      const invSeq = this.state.settings.nextInvoiceSequence || 105;
      const invoiceNumber = `${this.state.settings.invoiceNumberPrefix || 'PX-INV-2026-'}${invSeq}`;
      this.state.settings.nextInvoiceSequence = invSeq + 1;

      const invId = `inv_${Date.now()}`;
      createdInvoice = {
        id: invId,
        invoiceNumber,
        invoiceDate: new Date().toISOString().split('T')[0],
        clientId,
        clientName: client.fullName,
        clientPhone: client.primaryPhone,
        clientEmail: client.email,
        clientAddress: client.address,
        eventId,
        eventName: newEvent.name,
        eventType: newEvent.eventType,
        banquetName: banquet.name,
        eventDate: newEvent.date,
        eventTime: `${newEvent.startTime} - ${newEvent.endTime}`,
        items: (data.items && data.items.length > 0)
          ? data.items
          : [
              {
                id: `it_${Date.now()}_1`,
                description: `${banquet.name} Venue Booking & Facilities (${newEvent.guestCount} Pax)`,
                quantity: 1,
                unitPrice: quoted || finalAmount || 1,
                total: quoted || finalAmount || 1,
              },
            ],
        subtotal: quoted || finalAmount || 1,
        discount: disc,
        taxAmount: 0,
        finalTotal: finalAmount,
        advancePaymentRequired: advanceReq > 0,
        advanceRequested: advanceReq,
        actualAdvanceReceived: advanceRec,
        remainingBalance: remainingBal,
        paymentTerms: data.financials?.paymentTerms || 'Standard terms apply.',
        status: advanceRec >= finalAmount && finalAmount > 0 ? 'paid' : advanceRec > 0 ? 'partially_paid' : 'issued',
        attachments: data.event.referencePhotos || [],
        includePhotosInPdf: Boolean(data.event.referencePhotos && data.event.referencePhotos.length > 0),
        createdBy: currentUser.uid,
        createdByName: currentUser.fullName,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      this.state.invoices[invId] = createdInvoice;
    }

    // 10. Update Lead if converted
    if (data.convertedFromLeadId && this.state.leads[data.convertedFromLeadId]) {
      const lead = this.state.leads[data.convertedFromLeadId];
      lead.status = 'converted';
      lead.convertedToEventId = eventId;
      this.logActivity({
        actorId: currentUser.uid,
        actorName: currentUser.fullName,
        actorRole: currentUser.role,
        action: 'Converted Lead to Sale',
        module: 'leads',
        recordId: lead.id,
        details: `Lead ${lead.clientName} successfully converted to event "${newEvent.name}".`,
      });
    }

    this.logActivity({
      actorId: currentUser.uid,
      actorName: currentUser.fullName,
      actorRole: currentUser.role,
      action: 'Created Direct Sale & Confirmed Booking',
      module: 'events',
      recordId: eventId,
      details: `Booked ${banquet.name} for ${client.fullName} on ${newEvent.date} (${newEvent.startTime}-${newEvent.endTime}) for ₹${(Number(finalAmount) || 0).toLocaleString('en-IN')}.`,
    });

    if (isFirebaseConfigured()) {
      writeRealtimeNode(`pearlexperiences/state/events/${eventId}`, newEvent).catch(() => {});
      writeRealtimeNode(`pearlexperiences/state/sales/${saleId}`, newSale).catch(() => {});
      writeRealtimeNode(`pearlexperiences/state/bookingSlots/${slotId}`, newSlot).catch(() => {});
      writeRealtimeNode(`pearlexperiences/state/checklistItems/${eventId}`, checklistItems).catch(() => {});
      writeRealtimeNode(`pearlexperiences/state/clients/${clientId}`, client).catch(() => {});
      if (advanceRec > 0) {
        const paymentObj = Object.values(this.state.payments).find((p) => p.eventId === eventId);
        if (paymentObj) {
          writeRealtimeNode(`pearlexperiences/state/payments/${paymentObj.id}`, paymentObj).catch(() => {});
        }
      }
      if (createdInvoice) {
        writeRealtimeNode(`pearlexperiences/state/invoices/${createdInvoice.id}`, createdInvoice).catch(() => {});
      }
    }

    this.saveState(this.state);
    this.notify();
    return { success: true, event: newEvent, invoice: createdInvoice };
  }

  // --- DELETE SALE ---
  public deleteSale(
    currentUser: UserProfile,
    saleId: string
  ): { success: boolean; error?: string } {
    const sale = this.state.sales[saleId];
    if (!sale) {
      return { success: false, error: 'Sale record not found.' };
    }

    if (
      currentUser.role !== 'admin' &&
      currentUser.role !== 'manager' &&
      sale.salespersonId !== currentUser.uid &&
      sale.createdBy !== currentUser.uid
    ) {
      return {
        success: false,
        error: 'Unauthorized: Only Admins, Managers, or the assigned Salesperson can delete this sale.',
      };
    }

    if (!this.state.deletedRecordIds) {
      this.state.deletedRecordIds = {};
    }
    this.state.deletedRecordIds[saleId] = Date.now();

    delete this.state.sales[saleId];
    if (isFirebaseConfigured()) {
      writeRealtimeNode('pearlexperiences/state/deletedRecordIds', this.state.deletedRecordIds).catch(() => {});
      writeRealtimeNode(`pearlexperiences/state/sales/${saleId}`, null).catch(() => {});
    }

    this.logActivity({
      actorId: currentUser.uid,
      actorName: currentUser.fullName,
      actorRole: currentUser.role,
      action: 'Deleted Sale Record',
      module: 'sales',
      recordId: saleId,
      details: `Deleted sale for ${sale.eventName} (Client: ${sale.clientName}, Amount: ₹${(Number(sale.finalSaleAmount) || 0).toLocaleString('en-IN')}).`,
    });

    this.saveState(this.state);
    this.notify();
    return { success: true };
  }

  // --- DELETE EVENT (Removes Event, Linked Sales, Invoices, Booking Slots, and Payments from Dashboard) ---
  public deleteEvent(
    currentUser: UserProfile,
    eventId: string
  ): { success: boolean; error?: string } {
    const event = this.state.events[eventId];
    if (!event) {
      return { success: false, error: 'Event not found.' };
    }

    if (currentUser.role === 'salesperson') {
      return {
        success: false,
        error: 'Unauthorized: Salespersons are not permitted to delete events.',
      };
    }

    if (currentUser.role !== 'admin' && currentUser.role !== 'manager') {
      return {
        success: false,
        error: 'Unauthorized: Only Administrators and Managers can delete events.',
      };
    }

    if (!this.state.deletedRecordIds) {
      this.state.deletedRecordIds = {};
    }
    this.state.deletedRecordIds[eventId] = Date.now();

    // 1. Remove Event
    delete this.state.events[eventId];

    // 2. Remove associated Payments so amounts are deducted from payments dashboard
    const paymentsToDelete = Object.values(this.state.payments).filter((p) => p && p.eventId === eventId);
    paymentsToDelete.forEach((p) => {
      this.state.deletedRecordIds![p.id] = Date.now();
      delete this.state.payments[p.id];
    });

    // 3. Remove associated Sales records
    const salesToDelete = Object.values(this.state.sales).filter((s) => s && s.eventId === eventId);
    salesToDelete.forEach((s) => {
      this.state.deletedRecordIds![s.id] = Date.now();
      delete this.state.sales[s.id];
    });

    // 4. Remove associated Invoices
    const invoicesToDelete = Object.values(this.state.invoices).filter((i) => i && i.eventId === eventId);
    invoicesToDelete.forEach((i) => {
      this.state.deletedRecordIds![i.id] = Date.now();
      delete this.state.invoices[i.id];
    });

    // 5. Remove associated BookingSlots
    const slotsToDelete = Object.values(this.state.bookingSlots).filter((slot) => slot && slot.eventId === eventId);
    slotsToDelete.forEach((slot) => {
      this.state.deletedRecordIds![slot.id] = Date.now();
      delete this.state.bookingSlots[slot.id];
    });

    // 6. Remove Checklist Items
    if (this.state.checklistItems && this.state.checklistItems[eventId]) {
      delete this.state.checklistItems[eventId];
    }

    if (isFirebaseConfigured()) {
      writeRealtimeNode('pearlexperiences/state/deletedRecordIds', this.state.deletedRecordIds).catch(() => {});
      writeRealtimeNode(`pearlexperiences/state/events/${eventId}`, null).catch(() => {});
      paymentsToDelete.forEach((p) => {
        writeRealtimeNode(`pearlexperiences/state/payments/${p.id}`, null).catch(() => {});
      });
      salesToDelete.forEach((s) => {
        writeRealtimeNode(`pearlexperiences/state/sales/${s.id}`, null).catch(() => {});
      });
      invoicesToDelete.forEach((i) => {
        writeRealtimeNode(`pearlexperiences/state/invoices/${i.id}`, null).catch(() => {});
      });
      slotsToDelete.forEach((slot) => {
        writeRealtimeNode(`pearlexperiences/state/bookingSlots/${slot.id}`, null).catch(() => {});
      });
      writeRealtimeNode(`pearlexperiences/state/checklistItems/${eventId}`, null).catch(() => {});
    }

    // 7. Audit Log
    this.logActivity({
      actorId: currentUser.uid,
      actorName: currentUser.fullName,
      actorRole: currentUser.role,
      action: 'Deleted Event & Payments',
      module: 'events',
      recordId: eventId,
      details: `Permanently deleted event "${event.name}" (Date: ${event.date}, Final Amount: ₹${(Number(event.finalAmount) || 0).toLocaleString('en-IN')}) and removed ${paymentsToDelete.length} payment record(s) from payments dashboard.`,
    });

    // 8. Save updated state and notify
    this.saveState(this.state);
    this.notify();
    return { success: true };
  }

  // --- UPDATE EVENT DETAILS (Change Banquet Venue & Salesperson) ---
  public updateEventDetails(
    currentUser: UserProfile,
    eventId: string,
    data: {
      banquetId?: string;
      salespersonId?: string;
      managerId?: string;
      name?: string;
      eventType?: string;
      guestCount?: number;
      date?: string;
      startTime?: string;
      endTime?: string;
      clientName?: string;
      clientPhone?: string;
      clientWhatsApp?: string;
      requirements?: string;
      specialInstructions?: string;
      status?: BookingStatus;
      quotedAmount?: number;
      discount?: number;
      finalAmount?: number;
      advanceRequested?: number;
      advanceReceived?: number;
      remainingBalance?: number;
      paymentTerms?: string;
      referencePhotos?: Attachment[];
      items?: InvoiceItem[];
    }
  ): { success: boolean; event?: EventRecord; error?: string } {
    const event = this.state.events[eventId];
    if (!event) return { success: false, error: 'Event not found.' };

    if (
      currentUser.role !== 'admin' &&
      currentUser.role !== 'manager' &&
      currentUser.role !== 'salesperson' &&
      event.salespersonId !== currentUser.uid &&
      event.createdBy !== currentUser.uid
    ) {
      return { success: false, error: 'Unauthorized to modify this event.' };
    }

    let banquetChanged = false;
    const oldBanquetName = event.banquetName;

    if (data.banquetId && data.banquetId !== event.banquetId) {
      const newBanquet = this.state.banquets[data.banquetId];
      if (!newBanquet) return { success: false, error: 'Selected banquet does not exist.' };
      event.banquetId = newBanquet.id;
      event.banquetName = newBanquet.name;
      banquetChanged = true;

      // Update linked booking slot
      const linkedSlot = Object.values(this.state.bookingSlots).find((s) => s.eventId === eventId);
      if (linkedSlot) {
        linkedSlot.banquetId = newBanquet.id;
      }

      // Update linked sale
      const linkedSale = Object.values(this.state.sales).find((s) => s.eventId === eventId);
      if (linkedSale) {
        linkedSale.banquetId = newBanquet.id;
        linkedSale.banquetName = newBanquet.name;
      }

      // Update linked invoice
      const linkedInvoice = Object.values(this.state.invoices).find((i) => i.eventId === eventId);
      if (linkedInvoice) {
        linkedInvoice.banquetName = newBanquet.name;
      }
    }

    if (data.salespersonId && data.salespersonId !== event.salespersonId) {
      const newSalesperson = this.state.users[data.salespersonId];
      if (newSalesperson) {
        event.salespersonId = newSalesperson.uid;
        event.salespersonName = newSalesperson.fullName;

        // Update linked sale
        const linkedSale = Object.values(this.state.sales).find((s) => s.eventId === eventId);
        if (linkedSale) {
          linkedSale.salespersonId = newSalesperson.uid;
          linkedSale.salespersonName = newSalesperson.fullName;
        }
      }
    }

    if (data.managerId !== undefined) {
      const newManager = data.managerId ? this.state.users[data.managerId] : undefined;
      event.managerId = newManager?.uid;
      event.managerName = newManager?.fullName;
    }

    if (data.name) {
      event.name = data.name.trim();
      const linkedSlot = Object.values(this.state.bookingSlots).find((s) => s.eventId === eventId);
      if (linkedSlot) linkedSlot.eventName = event.name;
      const linkedSale = Object.values(this.state.sales).find((s) => s.eventId === eventId);
      if (linkedSale) linkedSale.eventName = event.name;
      const linkedInvoice = Object.values(this.state.invoices).find((i) => i.eventId === eventId);
      if (linkedInvoice) linkedInvoice.eventName = event.name;
    }

    if (data.eventType) {
      event.eventType = data.eventType;
      const linkedInvoice = Object.values(this.state.invoices).find((i) => i.eventId === eventId);
      if (linkedInvoice) linkedInvoice.eventType = data.eventType;
    }

    if (data.date) {
      event.date = data.date;
      const linkedSlot = Object.values(this.state.bookingSlots).find((s) => s.eventId === eventId);
      if (linkedSlot) linkedSlot.date = data.date;
      const linkedInvoice = Object.values(this.state.invoices).find((i) => i.eventId === eventId);
      if (linkedInvoice) linkedInvoice.eventDate = data.date;
    }

    if (data.startTime || data.endTime) {
      if (data.startTime) event.startTime = data.startTime;
      if (data.endTime) event.endTime = data.endTime;
      const linkedSlot = Object.values(this.state.bookingSlots).find((s) => s.eventId === eventId);
      if (linkedSlot) {
        if (data.startTime) linkedSlot.startTime = data.startTime;
        if (data.endTime) linkedSlot.endTime = data.endTime;
      }
      const linkedInvoice = Object.values(this.state.invoices).find((i) => i.eventId === eventId);
      if (linkedInvoice) {
        linkedInvoice.eventTime = `${event.startTime} - ${event.endTime}`;
      }
    }

    if (data.clientName) {
      event.clientName = data.clientName.trim();
      if (event.clientId && this.state.clients[event.clientId]) {
        this.state.clients[event.clientId].fullName = event.clientName;
      }
      const linkedSale = Object.values(this.state.sales).find((s) => s.eventId === eventId);
      if (linkedSale) linkedSale.clientName = event.clientName;
      const linkedInvoice = Object.values(this.state.invoices).find((i) => i.eventId === eventId);
      if (linkedInvoice) linkedInvoice.clientName = event.clientName;
    }

    if (data.clientPhone) {
      event.clientPhone = data.clientPhone.trim();
      if (event.clientId && this.state.clients[event.clientId]) {
        this.state.clients[event.clientId].primaryPhone = event.clientPhone;
      }
      const linkedInvoice = Object.values(this.state.invoices).find((i) => i.eventId === eventId);
      if (linkedInvoice) linkedInvoice.clientPhone = event.clientPhone;
    }

    if (data.clientWhatsApp) {
      event.clientWhatsApp = data.clientWhatsApp.trim();
      if (event.clientId && this.state.clients[event.clientId]) {
        this.state.clients[event.clientId].whatsApp = event.clientWhatsApp;
      }
    }

    if (data.guestCount !== undefined) event.guestCount = data.guestCount;
    if (data.requirements !== undefined) event.requirements = data.requirements;
    if (data.specialInstructions !== undefined) event.specialInstructions = data.specialInstructions;

    if (data.status) {
      event.status = data.status;
      const linkedSlot = Object.values(this.state.bookingSlots).find((s) => s.eventId === eventId);
      if (linkedSlot) linkedSlot.status = data.status === 'confirmed' ? 'confirmed' : 'tentative';
      const linkedSale = Object.values(this.state.sales).find((s) => s.eventId === eventId);
      if (linkedSale) linkedSale.status = data.status === 'confirmed' ? 'confirmed' : 'cancelled';
    }

    // Financial updates
    if (data.quotedAmount !== undefined) event.quotedAmount = data.quotedAmount;
    if (data.discount !== undefined) event.discount = data.discount;
    if (data.finalAmount !== undefined) {
      event.finalAmount = data.finalAmount;
    } else if (data.quotedAmount !== undefined || data.discount !== undefined) {
      event.finalAmount = Math.max(0, (event.quotedAmount || 0) - (event.discount || 0));
    }
    if (data.advanceRequested !== undefined) event.advanceRequested = data.advanceRequested;
    if (data.advanceReceived !== undefined) event.advanceReceived = data.advanceReceived;
    if (data.remainingBalance !== undefined) {
      event.remainingBalance = data.remainingBalance;
    } else {
      event.remainingBalance = Math.max(0, (event.finalAmount || 0) - (event.advanceReceived || 0));
    }
    if (data.paymentTerms !== undefined) event.paymentTerms = data.paymentTerms;

    // Update linked sale financials
    const linkedSaleObj = Object.values(this.state.sales).find((s) => s.eventId === eventId);
    if (linkedSaleObj) {
      linkedSaleObj.grossAmount = event.quotedAmount || 0;
      linkedSaleObj.discount = event.discount || 0;
      linkedSaleObj.finalSaleAmount = event.finalAmount || 0;
      linkedSaleObj.advanceRequested = event.advanceRequested || 0;
      linkedSaleObj.paymentsReceived = event.advanceReceived || 0;
      linkedSaleObj.outstandingBalance = event.remainingBalance || 0;
    }

    // Update linked invoice financials & attachments
    const linkedInvoiceObj = Object.values(this.state.invoices).find((i) => i.eventId === eventId);
    if (linkedInvoiceObj) {
      linkedInvoiceObj.subtotal = event.quotedAmount || event.finalAmount || 0;
      linkedInvoiceObj.discount = event.discount || 0;
      linkedInvoiceObj.finalTotal = event.finalAmount || 0;
      linkedInvoiceObj.advanceRequested = event.advanceRequested || 0;
      linkedInvoiceObj.actualAdvanceReceived = event.advanceReceived || 0;
      linkedInvoiceObj.remainingBalance = event.remainingBalance || 0;
      linkedInvoiceObj.paymentTerms = event.paymentTerms || linkedInvoiceObj.paymentTerms;
      linkedInvoiceObj.status = event.remainingBalance <= 0 && event.finalAmount > 0
        ? 'paid'
        : event.advanceReceived > 0
          ? 'partially_paid'
          : 'issued';
      if (data.referencePhotos) {
        linkedInvoiceObj.attachments = data.referencePhotos;
        linkedInvoiceObj.includePhotosInPdf = data.referencePhotos.length > 0;
      }
    }

    if (data.referencePhotos !== undefined) {
      event.referencePhotos = data.referencePhotos;
    }

    if (data.items !== undefined) {
      event.items = data.items;
      const linkedInvoiceObj = Object.values(this.state.invoices).find((i) => i.eventId === eventId);
      if (linkedInvoiceObj && data.items.length > 0) {
        linkedInvoiceObj.items = data.items;
      }
    }

    event.updatedAt = new Date().toISOString();

    if (isFirebaseConfigured()) {
      writeRealtimeNode(`pearlexperiences/state/events/${eventId}`, event).catch(() => {});
      const linkedSlot = Object.values(this.state.bookingSlots).find((s) => s.eventId === eventId);
      if (linkedSlot) {
        writeRealtimeNode(`pearlexperiences/state/bookingSlots/${linkedSlot.id}`, linkedSlot).catch(() => {});
      }
      const linkedSale = Object.values(this.state.sales).find((s) => s.eventId === eventId);
      if (linkedSale) {
        writeRealtimeNode(`pearlexperiences/state/sales/${linkedSale.id}`, linkedSale).catch(() => {});
      }
      const linkedInvoice = Object.values(this.state.invoices).find((i) => i.eventId === eventId);
      if (linkedInvoice) {
        writeRealtimeNode(`pearlexperiences/state/invoices/${linkedInvoice.id}`, linkedInvoice).catch(() => {});
      }
      if (event.clientId && this.state.clients[event.clientId]) {
        writeRealtimeNode(`pearlexperiences/state/clients/${event.clientId}`, this.state.clients[event.clientId]).catch(() => {});
      }
    }

    this.logActivity({
      actorId: currentUser.uid,
      actorName: currentUser.fullName,
      actorRole: currentUser.role,
      action: 'Updated Event Details',
      module: 'events',
      recordId: eventId,
      details: banquetChanged
        ? `Reassigned venue from ${oldBanquetName} to ${event.banquetName} for ${event.name}.`
        : `Updated details for ${event.name}.`,
    });

    this.saveState(this.state);
    this.notify();
    return { success: true, event };
  }

  // --- LEAD MANAGEMENT ---
  public saveLead(
    currentUser: UserProfile,
    leadData: Omit<Lead, 'id' | 'createdAt' | 'createdBy' | 'salespersonId' | 'salespersonName' | 'status'> & { id?: string }
  ): { success: boolean; lead: Lead; error?: string } {
    const isNew = !leadData.id || !this.state.leads[leadData.id];
    const id = leadData.id || `lead_${Date.now()}`;

    const lead: Lead = {
      ...leadData,
      id,
      salespersonId: currentUser.role === 'salesperson' ? currentUser.uid : leadData.preferredBanquetId || currentUser.uid,
      salespersonName: currentUser.fullName,
      status: 'active',
      createdAt: isNew ? new Date().toISOString() : this.state.leads[id]?.createdAt || new Date().toISOString(),
      createdBy: currentUser.uid,
    };

    this.state.leads[id] = lead;

    // Record initial follow-up note if provided
    if (leadData.followUpNotes && isNew) {
      const followUp: LeadFollowUp = {
        id: `lfu_${Date.now()}`,
        leadId: id,
        note: leadData.followUpNotes,
        scheduledDate: leadData.followUpDate,
        createdAt: new Date().toISOString(),
        createdBy: currentUser.uid,
        createdByName: currentUser.fullName,
      };
      if (!this.state.leadFollowUps[id]) this.state.leadFollowUps[id] = [];
      this.state.leadFollowUps[id].push(followUp);
    }

    this.logActivity({
      actorId: currentUser.uid,
      actorName: currentUser.fullName,
      actorRole: currentUser.role,
      action: isNew ? 'Created Lead' : 'Updated Lead',
      module: 'leads',
      recordId: id,
      details: `Lead for ${lead.clientName} (${lead.eventType}, ${lead.expectedGuestCount} pax, expected date: ${lead.expectedEventDate}).`,
    });

    this.saveState(this.state);
    this.notify();
    return { success: true, lead };
  }

  public addLeadFollowUp(
    currentUser: UserProfile,
    leadId: string,
    note: string,
    nextFollowUpDate: string
  ): { success: boolean; error?: string } {
    const lead = this.state.leads[leadId];
    if (!lead) return { success: false, error: 'Lead not found.' };

    const followUp: LeadFollowUp = {
      id: `lfu_${Date.now()}`,
      leadId,
      note,
      scheduledDate: nextFollowUpDate,
      createdAt: new Date().toISOString(),
      createdBy: currentUser.uid,
      createdByName: currentUser.fullName,
    };

    if (!this.state.leadFollowUps[leadId]) this.state.leadFollowUps[leadId] = [];
    this.state.leadFollowUps[leadId].unshift(followUp);

    lead.followUpDate = nextFollowUpDate;
    lead.followUpNotes = note;

    this.logActivity({
      actorId: currentUser.uid,
      actorName: currentUser.fullName,
      actorRole: currentUser.role,
      action: 'Recorded Lead Follow-up',
      module: 'leads',
      recordId: leadId,
      details: `Follow-up for ${lead.clientName}. Scheduled next: ${nextFollowUpDate}.`,
    });

    this.saveState(this.state);
    this.notify();
    return { success: true };
  }

  public deleteLead(currentUser: UserProfile, leadId: string): { success: boolean; error?: string } {
    const lead = this.state.leads[leadId];
    if (!lead) return { success: false, error: 'Lead not found.' };

    if (!this.state.deletedRecordIds) {
      this.state.deletedRecordIds = {};
    }
    this.state.deletedRecordIds[leadId] = Date.now();

    delete this.state.leads[leadId];
    delete this.state.leadFollowUps[leadId];

    if (isFirebaseConfigured()) {
      writeRealtimeNode('pearlexperiences/state/deletedRecordIds', this.state.deletedRecordIds).catch(() => {});
      writeRealtimeNode(`pearlexperiences/state/leads/${leadId}`, null).catch(() => {});
      writeRealtimeNode(`pearlexperiences/state/leadFollowUps/${leadId}`, null).catch(() => {});
    }

    this.logActivity({
      actorId: currentUser.uid,
      actorName: currentUser.fullName,
      actorRole: currentUser.role,
      action: 'Deleted Lead',
      module: 'leads',
      recordId: leadId,
      details: `Lead for ${lead.clientName} removed from records.`,
    });

    this.saveState(this.state);
    this.notify();
    return { success: true };
  }

  // --- CLIENT MANAGEMENT ---
  public saveClient(
    currentUser: UserProfile,
    clientData: Omit<Client, 'id' | 'createdAt' | 'createdBy'> & { id?: string }
  ): { success: boolean; client: Client; error?: string } {
    const isNew = !clientData.id || !this.state.clients[clientData.id];
    const id = clientData.id || `cli_${Date.now()}`;

    const client: Client = {
      ...clientData,
      id,
      createdAt: isNew ? new Date().toISOString() : this.state.clients[id]?.createdAt || new Date().toISOString(),
      createdBy: isNew ? currentUser.uid : this.state.clients[id]?.createdBy || currentUser.uid,
    };

    this.state.clients[id] = client;
    this.logActivity({
      actorId: currentUser.uid,
      actorName: currentUser.fullName,
      actorRole: currentUser.role,
      action: isNew ? 'Created Client' : 'Updated Client',
      module: 'clients',
      recordId: id,
      details: `${client.fullName} (${client.primaryPhone}).`,
    });

    this.saveState(this.state);
    this.notify();
    return { success: true, client };
  }

  // --- EVENT STATUS & CANCEL BOOKING ---
  public updateEventStatus(
    currentUser: UserProfile,
    eventId: string,
    newStatus: 'tentative' | 'confirmed' | 'in_progress' | 'completed' | 'cancelled'
  ): { success: boolean; error?: string } {
    const event = this.state.events[eventId];
    if (!event) return { success: false, error: 'Event not found.' };

    const oldStatus = event.status;
    event.status = newStatus;
    event.updatedAt = new Date().toISOString();

    // Sync booking slot
    const slot = Object.values(this.state.bookingSlots).find((s) => s.eventId === eventId);
    if (slot) {
      slot.status = newStatus;
    }

    this.logActivity({
      actorId: currentUser.uid,
      actorName: currentUser.fullName,
      actorRole: currentUser.role,
      action: `Changed Event Status to ${newStatus}`,
      module: 'events',
      recordId: eventId,
      details: `Event "${event.name}" changed from ${oldStatus} to ${newStatus}. ${
        newStatus === 'cancelled' ? 'Time slot released.' : ''
      }`,
    });

    this.saveState(this.state);
    this.notify();
    return { success: true };
  }

  // --- VENDOR & REMINDER COORDINATION ---
  public updateVendorAssignmentStatus(
    currentUser: UserProfile,
    eventId: string,
    assignmentId: string,
    status: ReminderStatus
  ): { success: boolean; error?: string } {
    const event = this.state.events[eventId];
    if (!event) return { success: false, error: 'Event not found.' };

    if (!Array.isArray(event.vendorAssignments)) event.vendorAssignments = [];
    const assignment = event.vendorAssignments.find((a) => a.id === assignmentId);
    if (!assignment) return { success: false, error: 'Vendor assignment not found.' };

    assignment.contactStatus = status;
    assignment.lastContactedAt = new Date().toISOString();

    this.logActivity({
      actorId: currentUser.uid,
      actorName: currentUser.fullName,
      actorRole: currentUser.role,
      action: `Updated Vendor Reminder (${status})`,
      module: 'vendors',
      recordId: assignmentId,
      details: `Vendor ${assignment.vendorName} (${assignment.category}) status set to ${status}.`,
    });

    if (isFirebaseConfigured()) {
      writeRealtimeNode(`pearlexperiences/state/events/${eventId}`, event).catch(() => {});
    }

    this.saveState(this.state);
    this.notify();
    return { success: true };
  }

  public addVendorToEvent(
    currentUser: UserProfile,
    eventId: string,
    vendorData: {
      vendorId?: string;
      vendorName: string;
      vendorPhone: string;
      vendorWhatsApp?: string;
      category: string;
      requirements?: string;
      quotedAmount?: number;
    }
  ): { success: boolean; assignment?: VendorAssignment; error?: string } {
    const event = this.state.events[eventId];
    if (!event) return { success: false, error: 'Event not found.' };

    let vId = vendorData.vendorId;
    if (!vId) {
      vId = `vnd_${Date.now()}`;
      const newV: Vendor = {
        id: vId,
        businessName: vendorData.vendorName.trim(),
        contactPerson: vendorData.vendorName.trim(),
        phone: vendorData.vendorPhone.trim(),
        whatsApp: vendorData.vendorWhatsApp?.trim() || vendorData.vendorPhone.trim(),
        categories: [vendorData.category || 'General'],
        serviceArea: 'All Areas',
        pricingNotes: '',
        internalNotes: 'Added to event',
        isActive: true,
        createdAt: new Date().toISOString(),
      };
      this.state.vendors[vId] = newV;
      if (isFirebaseConfigured()) {
        writeRealtimeNode(`pearlexperiences/state/vendors/${vId}`, newV).catch(() => {});
      }
    }

    const assignmentId = `va_${eventId}_${Date.now()}`;
    const newAssignment: VendorAssignment = {
      id: assignmentId,
      eventId,
      vendorId: vId,
      vendorName: vendorData.vendorName.trim(),
      vendorPhone: vendorData.vendorPhone.trim(),
      vendorWhatsApp: vendorData.vendorWhatsApp?.trim() || vendorData.vendorPhone.trim(),
      category: vendorData.category || 'General',
      requirements: vendorData.requirements?.trim() || '',
      quotedAmount: Number(vendorData.quotedAmount) || 0,
      contactStatus: 'not_contacted',
      workStatus: 'pending',
      assignedBy: currentUser.fullName,
      assignedAt: new Date().toISOString(),
    };

    event.vendorAssignments = [...(event.vendorAssignments || []), newAssignment];

    // Directly add as a checklist checkbox for manager: e.g. Decoration by "Vendor Name" (No dummy checkboxes)
    const vendorChecklistTitle = `${newAssignment.category} by "${newAssignment.vendorName}"`;
    const existingChecklist = this.state.checklistItems[eventId] || [];
    if (!existingChecklist.some((item) => item.title.toLowerCase() === vendorChecklistTitle.toLowerCase())) {
      const newChecklistItem: ChecklistItem = {
        id: `cli_${eventId}_${Date.now()}`,
        eventId,
        title: vendorChecklistTitle,
        description: newAssignment.requirements
          ? `Scope: ${newAssignment.requirements}`
          : `Coordinate ${newAssignment.category} with ${newAssignment.vendorName} (${newAssignment.vendorPhone || 'Phone unassigned'})`,
        category: newAssignment.category,
        relatedVendorId: newAssignment.vendorId,
        relatedVendorName: newAssignment.vendorName,
        assignedManagerId: event.managerId,
        status: 'pending',
      };
      this.state.checklistItems[eventId] = [...existingChecklist, newChecklistItem];
      if (isFirebaseConfigured()) {
        writeRealtimeNode(`pearlexperiences/state/checklistItems/${eventId}`, this.state.checklistItems[eventId]).catch(() => {});
      }
    }

    this.logActivity({
      actorId: currentUser.uid,
      actorName: currentUser.fullName,
      actorRole: currentUser.role,
      action: 'Added Vendor Assignment',
      module: 'vendors',
      recordId: assignmentId,
      details: `Assigned vendor ${newAssignment.vendorName} (${newAssignment.category}) to event "${event.name}".`,
    });

    if (isFirebaseConfigured()) {
      writeRealtimeNode(`pearlexperiences/state/events/${eventId}`, event).catch(() => {});
    }

    this.saveState(this.state);
    this.notify();
    return { success: true, assignment: newAssignment };
  }

  public addChecklistItem(
    currentUser: UserProfile,
    eventId: string,
    data: { title: string; category?: string; description?: string }
  ): { success: boolean; item?: ChecklistItem; error?: string } {
    const title = data.title.trim();
    if (!title) return { success: false, error: 'Checkbox title is required.' };

    const event = this.state.events[eventId];
    const currentList = this.state.checklistItems[eventId] || [];

    const newItem: ChecklistItem = {
      id: `cli_${eventId}_${Date.now()}`,
      eventId,
      title,
      description: data.description?.trim() || '',
      category: data.category || 'Operations',
      assignedManagerId: event?.managerId,
      status: 'pending',
    };

    const updatedList = [...currentList, newItem];
    this.state.checklistItems[eventId] = updatedList;

    this.logActivity({
      actorId: currentUser.uid,
      actorName: currentUser.fullName,
      actorRole: currentUser.role,
      action: 'Added Checklist Checkbox',
      module: 'checklists',
      recordId: newItem.id,
      details: `Added checkbox "${title}" (${newItem.category}) to event ${event?.name || eventId}.`,
    });

    if (isFirebaseConfigured()) {
      writeRealtimeNode(`pearlexperiences/state/checklistItems/${eventId}`, updatedList).catch(() => {});
    }

    this.saveState(this.state);
    this.notify();
    return { success: true, item: newItem };
  }

  public deleteChecklistItem(
    currentUser: UserProfile,
    eventId: string,
    itemId: string
  ): { success: boolean; error?: string } {
    const currentList = this.state.checklistItems[eventId] || [];
    const itemToDelete = currentList.find((i) => i.id === itemId);
    if (!itemToDelete) return { success: false, error: 'Checklist item not found.' };

    const updatedList = currentList.filter((i) => i.id !== itemId);
    this.state.checklistItems[eventId] = updatedList;

    this.logActivity({
      actorId: currentUser.uid,
      actorName: currentUser.fullName,
      actorRole: currentUser.role,
      action: 'Deleted Checklist Checkbox',
      module: 'checklists',
      recordId: itemId,
      details: `Removed checkbox "${itemToDelete.title}" from event ${eventId}.`,
    });

    if (isFirebaseConfigured()) {
      writeRealtimeNode(`pearlexperiences/state/checklistItems/${eventId}`, updatedList).catch(() => {});
    }

    this.saveState(this.state);
    this.notify();
    return { success: true };
  }

  public removeVendorFromEvent(
    currentUser: UserProfile,
    eventId: string,
    assignmentId: string
  ): { success: boolean; error?: string } {
    const event = this.state.events[eventId];
    if (!event) return { success: false, error: 'Event not found.' };

    event.vendorAssignments = (event.vendorAssignments || []).filter((a) => a.id !== assignmentId);
    if (isFirebaseConfigured()) {
      writeRealtimeNode(`pearlexperiences/state/events/${eventId}`, event).catch(() => {});
    }
    this.saveState(this.state);
    this.notify();
    return { success: true };
  }

  // --- VENDOR DIRECTORY & CATEGORY MANAGEMENT ---
  public saveVendor(
    currentUser: UserProfile,
    vendorData: Omit<Vendor, 'id' | 'createdAt'> & { id?: string }
  ): { success: boolean; vendor?: Vendor; error?: string } {
    if (!vendorData.businessName?.trim()) {
      return { success: false, error: 'Business name is required.' };
    }
    if (!vendorData.contactPerson?.trim()) {
      return { success: false, error: 'Contact person is required.' };
    }
    if (!vendorData.phone?.trim()) {
      return { success: false, error: 'Phone number is required.' };
    }

    const isNew = !vendorData.id || !this.state.vendors[vendorData.id];
    const id = vendorData.id || `vnd_${Date.now()}`;

    const vendor: Vendor = {
      id,
      businessName: vendorData.businessName.trim(),
      contactPerson: vendorData.contactPerson.trim(),
      phone: vendorData.phone.trim(),
      whatsApp: vendorData.whatsApp?.trim() || vendorData.phone.trim(),
      email: vendorData.email?.trim() || '',
      categories: vendorData.categories && vendorData.categories.length > 0 ? vendorData.categories : ['General'],
      serviceArea: vendorData.serviceArea?.trim() || 'All Areas',
      pricingNotes: vendorData.pricingNotes?.trim() || '',
      internalNotes: vendorData.internalNotes?.trim() || '',
      isActive: vendorData.isActive !== undefined ? vendorData.isActive : true,
      createdAt: isNew ? new Date().toISOString() : this.state.vendors[id]?.createdAt || new Date().toISOString(),
    };

    this.state.vendors = {
      ...this.state.vendors,
      [id]: vendor,
    };

    // Ensure vendor categories are synced to category dictionary if new categories were typed
    const currentCats = this.state.vendorCategories || [...DEFAULT_VENDOR_CATEGORIES];
    let catAdded = false;
    vendor.categories.forEach((c) => {
      if (c && !currentCats.some((x) => x.toLowerCase() === c.toLowerCase())) {
        currentCats.push(c);
        catAdded = true;
      }
    });
    if (catAdded) {
      this.state.vendorCategories = [...currentCats];
    }

    this.logActivity({
      actorId: currentUser.uid,
      actorName: currentUser.fullName,
      actorRole: currentUser.role,
      action: isNew ? 'Added Vendor Partner' : 'Updated Vendor Partner',
      module: 'vendors',
      recordId: id,
      details: `${vendor.businessName} (${vendor.categories.join(', ')}). Contact: ${vendor.contactPerson} (${vendor.phone}).`,
    });

    this.saveState(this.state);
    this.notify();
    return { success: true, vendor };
  }

  public deleteVendor(
    currentUser: UserProfile,
    vendorId: string
  ): { success: boolean; error?: string } {
    if (currentUser.role !== 'admin') {
      return { success: false, error: 'Unauthorized: Only an Administrator can delete vendor partners.' };
    }

    const vendor = this.state.vendors[vendorId];
    if (!vendor) return { success: false, error: 'Vendor not found.' };

    const updatedVendors = { ...this.state.vendors };
    delete updatedVendors[vendorId];
    this.state.vendors = updatedVendors;

    this.logActivity({
      actorId: currentUser.uid,
      actorName: currentUser.fullName,
      actorRole: currentUser.role,
      action: 'Deleted Vendor Partner',
      module: 'vendors',
      recordId: vendorId,
      details: `Removed vendor "${vendor.businessName}" (${vendor.contactPerson}) from central directory.`,
    });

    this.saveState(this.state);
    this.notify();
    return { success: true };
  }

  public addVendorCategory(
    currentUser: UserProfile,
    categoryName: string
  ): { success: boolean; error?: string } {
    if (currentUser.role !== 'admin') {
      return { success: false, error: 'Unauthorized: Only an Administrator can add categories.' };
    }

    const trimmed = categoryName.trim();
    if (!trimmed) {
      return { success: false, error: 'Category name cannot be empty.' };
    }

    const currentCats = this.state.vendorCategories || [...DEFAULT_VENDOR_CATEGORIES];
    if (currentCats.some((c) => c.toLowerCase() === trimmed.toLowerCase())) {
      return { success: false, error: `Category "${trimmed}" already exists.` };
    }

    this.state.vendorCategories = [...currentCats, trimmed];

    this.logActivity({
      actorId: currentUser.uid,
      actorName: currentUser.fullName,
      actorRole: currentUser.role,
      action: 'Created Vendor Category',
      module: 'vendors',
      recordId: `cat_${Date.now()}`,
      details: `Added new vendor service category: "${trimmed}".`,
    });

    this.saveState(this.state);
    this.notify();
    return { success: true };
  }

  public deleteVendorCategory(
    currentUser: UserProfile,
    categoryName: string
  ): { success: boolean; error?: string } {
    if (currentUser.role !== 'admin') {
      return { success: false, error: 'Unauthorized: Only an Administrator can delete categories.' };
    }

    const currentCats = this.state.vendorCategories || [...DEFAULT_VENDOR_CATEGORIES];
    const updated = currentCats.filter((c) => c.toLowerCase() !== categoryName.toLowerCase());

    this.state.vendorCategories = updated;

    this.logActivity({
      actorId: currentUser.uid,
      actorName: currentUser.fullName,
      actorRole: currentUser.role,
      action: 'Deleted Vendor Category',
      module: 'vendors',
      recordId: `cat_del_${Date.now()}`,
      details: `Deleted vendor service category: "${categoryName}".`,
    });

    this.saveState(this.state);
    this.notify();
    return { success: true };
  }

  // --- MANAGER CHECKLIST ---
  public toggleChecklistItem(
    currentUser: UserProfile,
    eventId: string,
    itemId: string,
    notes?: string,
    toggleStatus: boolean = true
  ): { success: boolean; error?: string } {
    let items = this.state.checklistItems[eventId];
    // If checklist items not initialized for this event, create them from templates
    if (!items || items.length === 0) {
      items = Object.values(this.state.checklistTemplates).map((tpl, i) => ({
        id: `cli_${eventId}_${i + 1}`,
        eventId,
        title: tpl.title,
        description: tpl.description,
        category: tpl.category,
        assignedManagerId: currentUser.role === 'manager' ? currentUser.uid : undefined,
        status: 'pending' as const,
      }));
      this.state.checklistItems[eventId] = items;
    }

    const itemIndex = items.findIndex((i) => i.id === itemId);
    if (itemIndex === -1) return { success: false, error: 'Checklist item not found.' };

    const item = { ...items[itemIndex] };
    const isNowComplete = toggleStatus ? item.status === 'pending' : item.status === 'completed';

    if (toggleStatus) {
      item.status = isNowComplete ? 'completed' : 'pending';
      item.completedAt = isNowComplete ? new Date().toISOString() : undefined;
      item.completedBy = isNowComplete ? currentUser.uid : undefined;
      item.completedByName = isNowComplete ? currentUser.fullName : undefined;
    }
    if (notes !== undefined) {
      item.notes = notes;
    }

    const updatedItems = [...items];
    updatedItems[itemIndex] = item;
    this.state.checklistItems = {
      ...this.state.checklistItems,
      [eventId]: updatedItems,
    };

    if (toggleStatus) {
      this.logActivity({
        actorId: currentUser.uid,
        actorName: currentUser.fullName,
        actorRole: currentUser.role,
        action: isNowComplete ? 'Completed Checklist Task' : 'Reopened Checklist Task',
        module: 'checklists',
        recordId: itemId,
        details: `Task "${item.title}" for event ${this.state.events[eventId]?.name || eventId}.`,
      });
    }

    if (isFirebaseConfigured()) {
      writeRealtimeNode(`pearlexperiences/state/checklistItems/${eventId}`, updatedItems).catch(() => {});
    }

    this.saveState(this.state);
    this.notify();
    return { success: true };
  }

  public addEventPhoto(
    currentUser: UserProfile,
    eventId: string,
    photo: Attachment
  ): { success: boolean; error?: string } {
    const event = this.state.events[eventId];
    if (!event) return { success: false, error: 'Event not found.' };

    const photos = event.referencePhotos ? [...event.referencePhotos] : [];
    photos.unshift(photo);

    const updatedEvent: EventRecord = {
      ...event,
      referencePhotos: photos,
      updatedAt: new Date().toISOString(),
    };

    this.state.events = {
      ...this.state.events,
      [eventId]: updatedEvent,
    };

    this.logActivity({
      actorId: currentUser.uid,
      actorName: currentUser.fullName,
      actorRole: currentUser.role,
      action: 'Uploaded Event Photo',
      module: 'events',
      recordId: eventId,
      details: `Photo "${photo.name}" (${photo.category || 'general'}) added to event ${event.name}.`,
    });

    this.saveState(this.state);
    this.notify();
    return { success: true };
  }

  // --- INVOICE & PAYMENT OPERATIONS ---
  public saveInvoice(
    currentUser: UserProfile,
    invoice: Invoice
  ): { success: boolean; invoice: Invoice; error?: string } {
    invoice.updatedAt = new Date().toISOString();
    this.state.invoices[invoice.id] = invoice;

    this.logActivity({
      actorId: currentUser.uid,
      actorName: currentUser.fullName,
      actorRole: currentUser.role,
      action: 'Saved Invoice',
      module: 'invoices',
      recordId: invoice.id,
      details: `Invoice ${invoice.invoiceNumber} for ${invoice.clientName} (Total: ₹${(Number(invoice.finalTotal) || 0).toLocaleString('en-IN')}, Balance: ₹${(Number(invoice.remainingBalance) || 0).toLocaleString('en-IN')}).`,
    });

    if (isFirebaseConfigured()) {
      writeRealtimeNode(`pearlexperiences/state/invoices/${invoice.id}`, invoice).catch(() => {});
    }

    this.saveState(this.state);
    this.notify();
    return { success: true, invoice };
  }

  public recordPayment(
    currentUser: UserProfile,
    paymentData: Omit<Payment, 'id' | 'createdAt' | 'recordedBy' | 'recordedByName'> & { type?: 'payment' | 'refund' }
  ): { success: boolean; payment?: Payment; error?: string } {
    if (paymentData.amount <= 0) {
      return { success: false, error: 'Payment amount must be greater than zero.' };
    }

    const isSubtract = paymentData.type === 'refund';
    const paymentId = `pay_${Date.now()}`;
    const payment: Payment = {
      ...paymentData,
      type: paymentData.type || 'payment',
      id: paymentId,
      recordedBy: currentUser.uid,
      recordedByName: currentUser.fullName,
      createdAt: new Date().toISOString(),
    };

    this.state.payments[paymentId] = payment;

    // Update Invoice balance if linked
    if (payment.invoiceId && this.state.invoices[payment.invoiceId]) {
      const inv = this.state.invoices[payment.invoiceId];
      if (isSubtract) {
        inv.actualAdvanceReceived = Math.max(0, inv.actualAdvanceReceived - payment.amount);
      } else {
        inv.actualAdvanceReceived += payment.amount;
      }
      inv.remainingBalance = Math.max(0, inv.finalTotal - inv.actualAdvanceReceived);
      if (inv.remainingBalance <= 0) {
        inv.status = 'paid';
      } else if (inv.actualAdvanceReceived > 0) {
        inv.status = 'partially_paid';
      } else {
        inv.status = 'issued';
      }
      inv.updatedAt = new Date().toISOString();
    }

    // Update Sale balance if linked directly or via eventId
    const targetSale = payment.saleId && this.state.sales[payment.saleId]
      ? this.state.sales[payment.saleId]
      : payment.eventId
      ? Object.values(this.state.sales).find((s) => s.eventId === payment.eventId)
      : undefined;

    if (targetSale) {
      if (isSubtract) {
        targetSale.paymentsReceived = Math.max(0, targetSale.paymentsReceived - payment.amount);
      } else {
        targetSale.paymentsReceived += payment.amount;
      }
      targetSale.outstandingBalance = Math.max(0, targetSale.finalSaleAmount - targetSale.paymentsReceived);
    }

    // Update Event balance if linked
    if (payment.eventId && this.state.events[payment.eventId]) {
      const evt = this.state.events[payment.eventId];
      if (isSubtract) {
        evt.advanceReceived = Math.max(0, evt.advanceReceived - payment.amount);
      } else {
        evt.advanceReceived += payment.amount;
      }
      evt.remainingBalance = Math.max(0, evt.finalAmount - evt.advanceReceived);
      evt.updatedAt = new Date().toISOString();
    }

    this.logActivity({
      actorId: currentUser.uid,
      actorName: currentUser.fullName,
      actorRole: currentUser.role,
      action: isSubtract ? 'Subtracted / Refunded Payment' : 'Recorded Payment',
      module: 'payments',
      recordId: paymentId,
      details: isSubtract
        ? `Subtracted / Refunded ₹${(Number(payment.amount) || 0).toLocaleString('en-IN')} via ${payment.paymentMethod.toUpperCase()} for ${payment.clientName}.`
        : `Received ₹${(Number(payment.amount) || 0).toLocaleString('en-IN')} via ${payment.paymentMethod.toUpperCase()} from ${payment.clientName}.`,
    });

    if (isFirebaseConfigured()) {
      writeRealtimeNode(`pearlexperiences/state/payments/${paymentId}`, payment).catch(() => {});
      if (targetSale) {
        writeRealtimeNode(`pearlexperiences/state/sales/${targetSale.id}`, targetSale).catch(() => {});
      }
      if (payment.eventId && this.state.events[payment.eventId]) {
        writeRealtimeNode(`pearlexperiences/state/events/${payment.eventId}`, this.state.events[payment.eventId]).catch(() => {});
      }
      if (payment.invoiceId && this.state.invoices[payment.invoiceId]) {
        writeRealtimeNode(`pearlexperiences/state/invoices/${payment.invoiceId}`, this.state.invoices[payment.invoiceId]).catch(() => {});
      }
    }

    this.saveState(this.state);
    this.notify();
    return { success: true, payment };
  }

  // --- DELETE PAYMENT (Remove Payment Added by Mistake & Recalculate Balances) ---
  public deletePayment(
    currentUser: UserProfile,
    paymentId: string
  ): { success: boolean; error?: string } {
    const payment = this.state.payments[paymentId];
    if (!payment) {
      return { success: false, error: 'Payment record not found.' };
    }

    const eventId = payment.eventId;
    const invoiceId = payment.invoiceId;
    const saleId = payment.saleId;

    // 1. Mark as deleted in tombstone map to prevent ghost resurrects
    if (!this.state.deletedRecordIds) {
      this.state.deletedRecordIds = {};
    }
    this.state.deletedRecordIds[paymentId] = Date.now();

    // 2. Remove payment from state
    delete this.state.payments[paymentId];

    // 3. Recalculate and update Event balance if linked
    let updatedEvent: EventRecord | undefined;
    if (eventId && this.state.events[eventId]) {
      const evt = this.state.events[eventId];
      const remainingEvtPayments = Object.values(this.state.payments).filter((p) => p && p.eventId === eventId);
      const calculatedAdvanceReceived = remainingEvtPayments.reduce((acc, p) => {
        const amt = Number(p.amount) || 0;
        return p.type === 'refund' ? acc - amt : acc + amt;
      }, 0);

      evt.advanceReceived = Math.max(0, calculatedAdvanceReceived);
      evt.remainingBalance = Math.max(0, (Number(evt.finalAmount) || 0) - evt.advanceReceived);
      evt.updatedAt = new Date().toISOString();
      updatedEvent = evt;
    }

    // 4. Recalculate and update Invoice balance if linked
    let updatedInvoice: Invoice | undefined;
    const targetInvoice = invoiceId && this.state.invoices[invoiceId]
      ? this.state.invoices[invoiceId]
      : eventId
      ? Object.values(this.state.invoices).find((i) => i && i.eventId === eventId)
      : undefined;

    if (targetInvoice) {
      const remainingInvPayments = Object.values(this.state.payments).filter(
        (p) => p && (p.invoiceId === targetInvoice.id || (eventId && p.eventId === eventId))
      );
      const calculatedInvAdvance = remainingInvPayments.reduce((acc, p) => {
        const amt = Number(p.amount) || 0;
        return p.type === 'refund' ? acc - amt : acc + amt;
      }, 0);

      targetInvoice.actualAdvanceReceived = Math.max(0, calculatedInvAdvance);
      targetInvoice.remainingBalance = Math.max(0, (Number(targetInvoice.finalTotal) || 0) - targetInvoice.actualAdvanceReceived);
      if (targetInvoice.remainingBalance <= 0) {
        targetInvoice.status = 'paid';
      } else if (targetInvoice.actualAdvanceReceived > 0) {
        targetInvoice.status = 'partially_paid';
      } else {
        targetInvoice.status = 'issued';
      }
      targetInvoice.updatedAt = new Date().toISOString();
      updatedInvoice = targetInvoice;
    }

    // 5. Recalculate and update Sale balance if linked
    let updatedSale: Sale | undefined;
    const targetSale = saleId && this.state.sales[saleId]
      ? this.state.sales[saleId]
      : eventId
      ? Object.values(this.state.sales).find((s) => s && s.eventId === eventId)
      : undefined;

    if (targetSale) {
      const remainingSalePayments = Object.values(this.state.payments).filter(
        (p) => p && (p.saleId === targetSale.id || (eventId && p.eventId === eventId))
      );
      const calculatedSalePaid = remainingSalePayments.reduce((acc, p) => {
        const amt = Number(p.amount) || 0;
        return p.type === 'refund' ? acc - amt : acc + amt;
      }, 0);

      targetSale.paymentsReceived = Math.max(0, calculatedSalePaid);
      targetSale.outstandingBalance = Math.max(0, (Number(targetSale.finalSaleAmount) || 0) - targetSale.paymentsReceived);
      updatedSale = targetSale;
    }

    // 6. Audit Log
    this.logActivity({
      actorId: currentUser.uid,
      actorName: currentUser.fullName,
      actorRole: currentUser.role,
      action: 'Deleted Payment',
      module: 'payments',
      recordId: paymentId,
      details: `Deleted payment receipt "${payment.referenceNumber || paymentId}" of ₹${(Number(payment.amount) || 0).toLocaleString('en-IN')} for ${payment.clientName || 'event'}. Balances recalculated.`,
    });

    // 7. Sync with Firebase Realtime Database
    if (isFirebaseConfigured()) {
      writeRealtimeNode('pearlexperiences/state/deletedRecordIds', this.state.deletedRecordIds).catch(() => {});
      writeRealtimeNode(`pearlexperiences/state/payments/${paymentId}`, null).catch(() => {});
      if (updatedEvent) {
        writeRealtimeNode(`pearlexperiences/state/events/${updatedEvent.id}`, updatedEvent).catch(() => {});
      }
      if (updatedInvoice) {
        writeRealtimeNode(`pearlexperiences/state/invoices/${updatedInvoice.id}`, updatedInvoice).catch(() => {});
      }
      if (updatedSale) {
        writeRealtimeNode(`pearlexperiences/state/sales/${updatedSale.id}`, updatedSale).catch(() => {});
      }
    }

    this.saveState(this.state);
    this.notify();
    return { success: true };
  }

  // --- SETTINGS UPDATE ---
  public updateSettings(currentUser: UserProfile, settings: OrganizationSettings): { success: boolean; error?: string } {
    if (currentUser.role !== 'admin') {
      return { success: false, error: 'Unauthorized: Only Admin can update business settings.' };
    }
    this.state.settings = settings;
    this.logActivity({
      actorId: currentUser.uid,
      actorName: currentUser.fullName,
      actorRole: currentUser.role,
      action: 'Updated Business Profile & Settings',
      module: 'settings',
      recordId: settings.id,
      details: 'Updated organization profile, default buffers, and invoice numbering.',
    });
    this.saveState(this.state);
    this.notify();
    return { success: true };
  }

  // --- SALES TARGETS MANAGEMENT ---
  public saveTarget(
    currentUser: UserProfile,
    targetData: {
      id?: string;
      salespersonId: string;
      salespersonName: string;
      salespersonEmail: string;
      periodType: TargetPeriodType;
      targetBookings: number;
      periodValue: string;
      year?: number;
      notes?: string;
    }
  ): { success: boolean; target?: SalesTarget; error?: string } {
    if (currentUser.role !== 'admin') {
      return { success: false, error: 'Unauthorized: Only Administrator can assign sales targets.' };
    }

    const now = new Date().toISOString();
    const id = targetData.id || `tgt_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;

    const target: SalesTarget = {
      id,
      salespersonId: targetData.salespersonId,
      salespersonName: targetData.salespersonName,
      salespersonEmail: targetData.salespersonEmail,
      periodType: targetData.periodType || 'monthly',
      targetBookings: Number(targetData.targetBookings) || 1,
      periodValue: targetData.periodValue || 'November 2026',
      year: targetData.year || new Date().getFullYear(),
      notes: targetData.notes || '',
      assignedBy: currentUser.uid,
      createdAt: this.state.targets?.[id]?.createdAt || now,
      updatedAt: now,
    };

    if (!this.state.targets) {
      this.state.targets = {};
    }
    this.state.targets[id] = target;

    const periodLabel = target.periodType === 'daily' ? `Day (${target.periodValue})` : `Month (${target.periodValue})`;
    this.logActivity({
      actorId: currentUser.uid,
      actorName: currentUser.fullName,
      actorRole: currentUser.role,
      action: targetData.id ? 'Updated Sales Target' : 'Assigned Sales Target',
      module: 'targets',
      recordId: id,
      details: `Assigned target of ${target.targetBookings} booking${target.targetBookings === 1 ? '' : 's'} for ${periodLabel} to ${target.salespersonName}.`,
    });

    this.saveState(this.state);
    this.notify();
    return { success: true, target };
  }

  public deleteTarget(currentUser: UserProfile, targetId: string): { success: boolean; error?: string } {
    if (currentUser.role !== 'admin') {
      return { success: false, error: 'Unauthorized: Only Administrator can delete sales targets.' };
    }

    if (this.state.targets && this.state.targets[targetId]) {
      const target = this.state.targets[targetId];
      if (!this.state.deletedRecordIds) {
        this.state.deletedRecordIds = {};
      }
      this.state.deletedRecordIds[targetId] = Date.now();
      delete this.state.targets[targetId];

      if (isFirebaseConfigured()) {
        writeRealtimeNode('pearlexperiences/state/deletedRecordIds', this.state.deletedRecordIds).catch(() => {});
        writeRealtimeNode(`pearlexperiences/state/targets/${targetId}`, null).catch(() => {});
      }

      this.logActivity({
        actorId: currentUser.uid,
        actorName: currentUser.fullName,
        actorRole: currentUser.role,
        action: 'Deleted Sales Target',
        module: 'targets',
        recordId: targetId,
        details: `Deleted sales target for ${target.salespersonName} (${target.periodValue}).`,
      });

      this.saveState(this.state);
      this.notify();
    }

    return { success: true };
  }
}

export const realtimeEngine = new RealtimeDatabaseEngine();
