import React, { useState, useMemo } from 'react';
import {
  TrendingUp,
  Users,
  FileSpreadsheet,
  Clock,
  ChevronRight,
  ArrowLeft,
  PanelLeftClose,
  X,
  Scale,
  Receipt,
  Truck,
  BadgeDollarSign,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useData } from '../context/DataContext';
import { Invoice } from '../types';

// Active Views
import { AccountingDashboardView } from './accounting/AccountingDashboardView';
import { PartnerFinancialsView } from './accounting/PartnerFinancialsView';
import { SpreadsheetWorkspaceView } from './accounting/SpreadsheetWorkspaceView';
import { PendingPaymentsView } from './accounting/PendingPaymentsView';
import { InvoicesModule } from './InvoicesModule';
import { VendorsModule } from './VendorsModule';
import { SalesModule } from './SalesModule';
import { InvoiceModal } from '../components/modals/InvoiceModal';
import { DirectSaleModal } from '../components/modals/DirectSaleModal';
import { EventFinanceModal } from '../components/modals/EventFinanceModal';

export type AccountingTab =
  | 'sales_dashboard'
  | 'direct_sales'
  | 'partners'
  | 'vendors'
  | 'sheets'
  | 'pending_payments'
  | 'invoices';

export interface AccountingModuleProps {
  onBack?: () => void;
  isMobileNavOpen?: boolean;
  setIsMobileNavOpen?: (open: boolean) => void;
}

export const AccountingModule: React.FC<AccountingModuleProps> = ({
  onBack,
  isMobileNavOpen = false,
  setIsMobileNavOpen,
}) => {
  const { currentUser } = useAuth();
  const { events } = useData();

  const [activeTab, setActiveTab] = useState<AccountingTab>('sales_dashboard');
  const [isDirectSaleOpen, setIsDirectSaleOpen] = useState(false);
  const [isInvoiceModalOpen, setIsInvoiceModalOpen] = useState(false);
  const [selectedInvoiceToView, setSelectedInvoiceToView] = useState<Invoice | null>(null);
  const [selectedFinanceEventId, setSelectedFinanceEventId] = useState<string | null>(null);

  const handleOpenRecordPayment = (eventId: string) => {
    if (eventId) {
      setSelectedFinanceEventId(eventId);
    }
  };

  // Desktop collapse state matching AdminSidebar
  const [isCollapsed, setIsCollapsed] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('perlevents_accounting_sidebar_collapsed') === 'true';
    }
    return false;
  });

  const [internalMobileOpen, setInternalMobileOpen] = useState(false);
  const mobileNavOpen = setIsMobileNavOpen !== undefined ? isMobileNavOpen : internalMobileOpen;
  const setMobileNavOpen = setIsMobileNavOpen || setInternalMobileOpen;

  const toggleCollapse = () => {
    const nextState = !isCollapsed;
    setIsCollapsed(nextState);
    if (typeof window !== 'undefined') {
      localStorage.setItem('perlevents_accounting_sidebar_collapsed', String(nextState));
    }
  };

  // Count events with pending payments
  const pendingPaymentsCount = useMemo(() => {
    return events.filter((ev) => ev.status !== 'cancelled' && (Number(ev.remainingBalance) || 0) > 0).length;
  }, [events]);

  const isAccountantUser = currentUser?.role === 'accountant';

  const navItems: Array<{
    id: AccountingTab;
    label: string;
    icon: React.ElementType;
    badge?: number;
  }> = [
      { id: 'sales_dashboard', label: 'Sales Dashboard', icon: TrendingUp },
      { id: 'direct_sales', label: 'Direct Sale', icon: BadgeDollarSign },
      { id: 'partners', label: 'Partners', icon: Users },
      { id: 'vendors', label: 'Vendors', icon: Truck },
      { id: 'sheets', label: 'Sheets', icon: FileSpreadsheet },
      {
        id: 'pending_payments',
        label: 'Pending Payments',
        icon: Clock,
        badge: pendingPaymentsCount > 0 ? pendingPaymentsCount : undefined,
      },
      { id: 'invoices', label: 'Invoices', icon: Receipt },
    ];

  const activeItemDetails = navItems.find((item) => item.id === activeTab);

  return (
    <div className="flex-1 min-h-0 flex overflow-hidden relative w-full h-full">
      {/* Mobile Backdrop */}
      {mobileNavOpen && (
        <div
          onClick={() => setMobileNavOpen(false)}
          className="fixed inset-0 bg-stone-900/40 backdrop-blur-sm z-40 lg:hidden"
          aria-hidden="true"
        />
      )}

      {/* Accounting Sidebar: Intact style matching AdminSidebar */}
      <aside
        className={`
          fixed top-0 bottom-0 left-0 z-50 bg-stone-50 dark:bg-stone-900 border-r border-stone-200 dark:border-stone-800 flex flex-col
          transition-all duration-300 ease-in-out
          lg:static lg:h-full lg:flex-shrink-0 lg:translate-x-0
          ${mobileNavOpen ? 'translate-x-0 shadow-2xl w-72' : '-translate-x-full lg:translate-x-0'}
          ${isCollapsed ? 'lg:w-[72px]' : 'lg:w-64'}
        `}
      >
        {/* If Admin: Back Option at the top of the sidebar */}
        {(onBack || currentUser?.role === 'admin') && onBack && (
          <div
            className={`border-b border-stone-200/80 dark:border-stone-800 ${isCollapsed ? 'p-2 flex justify-center' : 'p-3'
              }`}
          >
            <button
              onClick={onBack}
              className={`w-full flex items-center gap-2 rounded-xl bg-stone-200/80 hover:bg-stone-300 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-800 dark:text-stone-200 text-xs font-bold transition-all shadow-2xs ${isCollapsed ? 'justify-center p-2' : 'px-3 py-2'
                }`}
              title="Back to Admin Dashboard"
            >
              <ArrowLeft className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
              {!isCollapsed && <span>Back to Admin</span>}
            </button>
          </div>
        )}

        {/* Brand / Logo & Collapse Toggle Bar */}
        <div
          className={`border-b border-stone-200/80 dark:border-stone-800 flex items-center transition-all ${isCollapsed ? 'p-3 flex-col gap-2 justify-center' : 'p-4 justify-between'
            }`}
        >
          {isCollapsed ? (
            <>
              <img
                src="/icon-192.png"
                alt="Pearl Accounting"
                onClick={toggleCollapse}
                className="w-10 h-10 rounded-xl object-contain shadow-sm cursor-pointer hover:opacity-90 transition-opacity bg-white p-1 border border-stone-200 dark:border-stone-700"
                title="Pearl Accounting - Click to expand"
              />
              <button
                onClick={toggleCollapse}
                className="hidden lg:flex p-1.5 rounded-lg text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100 hover:bg-stone-200/60 dark:hover:bg-stone-800 transition-colors"
                title="Expand sidebar"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2.5 overflow-hidden min-w-0">
                <img
                  src="/icon-192.png"
                  alt="Pearl Accounting"
                  className="w-8 h-8 rounded-lg object-contain shadow-xs flex-shrink-0 bg-white p-0.5 border border-stone-200 dark:border-stone-700"
                />
                <div className="overflow-hidden min-w-0">
                  <div className="font-bold text-sm tracking-tight text-stone-900 dark:text-stone-100 truncate">
                    Pearl Accounting
                  </div>
                  <div className="text-[11px] text-stone-500 dark:text-stone-400 font-medium truncate">
                    Financial Workspace
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1">
                <button
                  onClick={() => setMobileNavOpen(false)}
                  className="lg:hidden p-1.5 rounded-lg text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100 hover:bg-stone-200/60 dark:hover:bg-stone-800 transition-colors"
                  aria-label="Close sidebar"
                >
                  <X className="w-5 h-5" />
                </button>
                <button
                  onClick={toggleCollapse}
                  className="hidden lg:flex p-1.5 rounded-lg text-stone-400 hover:text-stone-800 dark:text-stone-500 dark:hover:text-stone-200 hover:bg-stone-200/60 dark:hover:bg-stone-800 transition-colors"
                  title="Collapse sidebar"
                  aria-label="Collapse sidebar"
                >
                  <PanelLeftClose className="w-4 h-4" />
                </button>
              </div>
            </>
          )}
        </div>

        {/* Navigation Links: 4 clean tabs */}
        <nav
          className={`flex-1 overflow-y-auto space-y-1 transition-all ${isCollapsed ? 'px-2 py-3' : 'px-3 py-3'
            }`}
        >
          {!isCollapsed && (
            <div className="pt-1 pb-1.5 px-3 text-[10px] font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400 truncate">
              Accounting Modules
            </div>
          )}

          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileNavOpen(false);
                }}
                title={item.label}
                aria-label={item.label}
                className={`
                  transition-all duration-150 group relative
                  ${isCollapsed
                    ? 'w-10 h-10 mx-auto rounded-xl flex items-center justify-center my-1'
                    : 'w-full flex items-center gap-3 px-3 py-2.5 text-xs font-semibold rounded-lg min-h-[40px]'
                  }
                  ${isActive
                    ? 'bg-emerald-800 text-white dark:bg-emerald-700 shadow-sm'
                    : 'text-stone-600 dark:text-stone-400 hover:bg-stone-200/60 dark:hover:bg-stone-800 hover:text-stone-900 dark:hover:text-stone-100'
                  }
                `}
              >
                <span
                  className={`flex-shrink-0 transition-transform ${isActive
                    ? 'text-white'
                    : 'text-stone-600 dark:text-stone-400 group-hover:scale-110'
                    }`}
                >
                  <Icon className="w-4 h-4" />
                </span>

                {!isCollapsed && <span className="truncate">{item.label}</span>}

                {!isCollapsed && item.badge !== undefined && (
                  <span
                    className={`ml-auto px-1.5 py-0.5 rounded-full text-[10px] font-bold ${isActive
                      ? 'bg-white text-emerald-900'
                      : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                      }`}
                  >
                    {item.badge}
                  </span>
                )}

                {/* Floating tooltip on hover when sidebar is collapsed */}
                {isCollapsed && (
                  <span className="pointer-events-none absolute left-full ml-3 hidden group-hover:block whitespace-nowrap rounded-md bg-stone-900 px-2.5 py-1 text-xs font-medium text-white shadow-lg dark:bg-stone-800 z-50">
                    {item.label}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Footer info: Matches AdminSidebar */}
        <div
          className={`border-t border-stone-200 dark:border-stone-800 transition-all ${isCollapsed ? 'p-3 flex justify-center' : 'p-3'
            }`}
        >
          {isCollapsed ? (
            <div
              className="text-[10px] font-mono text-stone-500 dark:text-stone-400 px-2 py-0.5 rounded bg-stone-200/50 dark:bg-stone-800 text-center"
              title="Pearlexperiences Accounting Suite"
            >
              ACC
            </div>
          ) : (
            <div className="text-[11px] text-stone-500 dark:text-stone-400">
              <div className="font-medium text-stone-700 dark:text-stone-300">
                Pearlexperiences Pvt. Ltd.
              </div>
              <div className="text-[10px] text-stone-400 dark:text-stone-500">
                Accounting & Financial ERP
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Main Content Area: Independently scrolling with top Back option */}
      <main className="flex-1 min-w-0 min-h-0 overflow-y-auto px-4 lg:px-8 py-6">
        {/* Top Back bar for Admin */}
        {(onBack || currentUser?.role === 'admin') && onBack && (
          <div className="flex items-center justify-between pb-3 mb-6 border-b border-stone-200/80 dark:border-stone-800">
            <button
              onClick={onBack}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-300 text-xs font-bold shadow-2xs transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Back to Admin Dashboard</span>
            </button>

            <div className="flex items-center gap-2 text-xs text-stone-500">
              <span>Admin ERP</span>
              <ChevronRight className="w-3.5 h-3.5 text-stone-400" />
              <span className="font-semibold text-stone-900 dark:text-stone-100">
                Accounting ({activeItemDetails?.label})
              </span>
            </div>
          </div>
        )}

        {/* Accountant context notice */}
        {isAccountantUser && (
          <div className="mb-6 bg-gradient-to-r from-emerald-900 to-teal-900 text-white px-5 py-3 rounded-2xl shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-3 border border-emerald-700/50">
            <div className="flex items-center gap-3">
              <div className="h-9 w-9 rounded-xl bg-emerald-500/20 text-emerald-300 flex items-center justify-center border border-emerald-500/30 shrink-0">
                <Scale className="h-5 w-5" />
              </div>
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                  Pearl Experiences · Accounting Workspace
                </span>
                <p className="text-xs text-stone-200">
                  Logged in as <strong>{currentUser.fullName}</strong> ({currentUser.designation || 'Accountant'}).
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Active Views */}
        {activeTab === 'sales_dashboard' && (
          <AccountingDashboardView onNavigateTab={(tab) => setActiveTab(tab)} />
        )}
        {activeTab === 'direct_sales' && (
          <SalesModule
            onOpenDirectSale={() => setIsDirectSaleOpen(true)}
            onOpenCreateInvoice={() => {
              setSelectedInvoiceToView(null);
              setIsInvoiceModalOpen(true);
            }}
            onSelectEvent={(eventId) => setSelectedFinanceEventId(eventId)}
            onOpenRecordPayment={handleOpenRecordPayment}
          />
        )}
        {activeTab === 'partners' && <PartnerFinancialsView />}
        {activeTab === 'vendors' && <VendorsModule />}
        {activeTab === 'sheets' && <SpreadsheetWorkspaceView />}
        {activeTab === 'pending_payments' && <PendingPaymentsView />}
        {activeTab === 'invoices' && (
          <InvoicesModule
            onOpenCreateInvoice={() => {
              setSelectedInvoiceToView(null);
              setIsInvoiceModalOpen(true);
            }}
            onViewInvoice={(inv) => {
              setSelectedInvoiceToView(inv);
              setIsInvoiceModalOpen(true);
            }}
            onOpenRecordPayment={handleOpenRecordPayment}
          />
        )}
      </main>

      {isDirectSaleOpen && (
        <DirectSaleModal
          isOpen={isDirectSaleOpen}
          onClose={() => setIsDirectSaleOpen(false)}
          onSelectEvent={(eventId) => {
            setIsDirectSaleOpen(false);
            setSelectedFinanceEventId(eventId);
          }}
        />
      )}

      {isInvoiceModalOpen && (
        <InvoiceModal
          isOpen={isInvoiceModalOpen}
          onClose={() => {
            setIsInvoiceModalOpen(false);
            setSelectedInvoiceToView(null);
          }}
          invoiceToView={selectedInvoiceToView}
          onOpenRecordPayment={handleOpenRecordPayment}
        />
      )}

      {selectedFinanceEventId && (
        <EventFinanceModal
          isOpen={Boolean(selectedFinanceEventId)}
          onClose={() => setSelectedFinanceEventId(null)}
          eventId={selectedFinanceEventId}
        />
      )}
    </div>
  );
};
