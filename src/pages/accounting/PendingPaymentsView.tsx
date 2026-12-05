import React, { useState, useMemo } from 'react';
import {
  Search,
  DollarSign,
  CheckCircle2,
  Calendar,
  Building2,
  User,
  Phone,
  Receipt,
  Clock,
} from 'lucide-react';
import { useData } from '../../context/DataContext';
import { formatCurrency, formatDate } from '../../utils/formatters';
import { EventFinanceModal } from '../../components/modals/EventFinanceModal';

export const PendingPaymentsView: React.FC = () => {
  const { events, banquets } = useData();

  const [receivableSearch, setReceivableSearch] = useState('');
  const [selectedBanquet, setSelectedBanquet] = useState('all');
  const [balanceFilter, setBalanceFilter] = useState<'pending' | 'all' | 'paid'>('pending');

  // Event Finance & Payment Modal State (Events Tab Popup)
  const [selectedFinanceEventId, setSelectedFinanceEventId] = useState<string | null>(null);

  // Event Receivables calculations & filtering
  const eventReceivables = useMemo(() => {
    return events
      .filter((ev) => ev.status !== 'cancelled')
      .map((ev) => {
        const remaining = Math.max(0, Number(ev.remainingBalance) || 0);
        const total = Number(ev.finalAmount) || 0;
        const received = Number(ev.advanceReceived) || 0;
        return {
          ...ev,
          remaining,
          total,
          received,
        };
      })
      .filter((ev) => {
        const matchesSearch =
          ev.name.toLowerCase().includes(receivableSearch.toLowerCase()) ||
          ev.clientName.toLowerCase().includes(receivableSearch.toLowerCase()) ||
          (ev.clientPhone && ev.clientPhone.includes(receivableSearch));
        const matchesBanquet = selectedBanquet === 'all' || ev.banquetId === selectedBanquet;
        const matchesStatus =
          balanceFilter === 'all'
            ? true
            : balanceFilter === 'pending'
            ? ev.remaining > 0
            : ev.remaining <= 0;
        return matchesSearch && matchesBanquet && matchesStatus;
      })
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  }, [events, receivableSearch, selectedBanquet, balanceFilter]);

  const totalPendingAmount = useMemo(() => {
    return events
      .filter((ev) => ev.status !== 'cancelled')
      .reduce((sum, ev) => sum + Math.max(0, Number(ev.remainingBalance) || 0), 0);
  }, [events]);

  const totalBookedValue = useMemo(() => {
    return events
      .filter((ev) => ev.status !== 'cancelled')
      .reduce((sum, ev) => sum + (Number(ev.finalAmount) || 0), 0);
  }, [events]);

  const totalCollected = useMemo(() => {
    return events
      .filter((ev) => ev.status !== 'cancelled')
      .reduce((sum, ev) => sum + (Number(ev.advanceReceived) || 0), 0);
  }, [events]);

  const pendingEventsCount = useMemo(() => {
    return events.filter((ev) => ev.status !== 'cancelled' && (Number(ev.remainingBalance) || 0) > 0).length;
  }, [events]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-stone-200 dark:border-stone-800 gap-3">
        <div>
          <h2 className="text-xl font-bold text-stone-900 dark:text-stone-100 tracking-tight flex items-center gap-2">
            <Clock className="h-5 w-5 text-amber-600" />
            <span>Pending Payments & Receivables</span>
          </h2>
          <p className="text-xs text-stone-600 dark:text-stone-400 mt-0.5">
            Track pending event balances, collected advances, and record customer payments directly.
          </p>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-amber-50/60 dark:bg-amber-950/30 p-4 rounded-2xl border border-amber-200/80 dark:border-amber-900/60 shadow-xs">
          <span className="text-[11px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-400 block">
            Total Pending Payments
          </span>
          <p className="text-2xl font-extrabold text-amber-800 dark:text-amber-300 mt-1 font-mono">
            {formatCurrency(totalPendingAmount)}
          </p>
          <span className="text-[11px] text-amber-700 dark:text-amber-400/80 mt-0.5 block">
            Across {pendingEventsCount} pending event{pendingEventsCount === 1 ? '' : 's'}
          </span>
        </div>

        <div className="bg-white dark:bg-stone-900 p-4 rounded-2xl border border-stone-200 dark:border-stone-800 shadow-xs">
          <span className="text-[11px] font-bold uppercase tracking-wider text-stone-500 block">
            Total Booked Value
          </span>
          <p className="text-2xl font-extrabold text-stone-900 dark:text-stone-100 mt-1 font-mono">
            {formatCurrency(totalBookedValue)}
          </p>
          <span className="text-[11px] text-stone-500 mt-0.5 block">All active event bookings</span>
        </div>

        <div className="bg-emerald-50/60 dark:bg-emerald-950/30 p-4 rounded-2xl border border-emerald-200/80 dark:border-emerald-900/60 shadow-xs">
          <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-400 block">
            Total Payments Collected
          </span>
          <p className="text-2xl font-extrabold text-emerald-800 dark:text-emerald-300 mt-1 font-mono">
            {formatCurrency(totalCollected)}
          </p>
          <span className="text-[11px] text-emerald-700 dark:text-emerald-400/80 mt-0.5 block">
            Advances & settlements received
          </span>
        </div>

        <div className="bg-white dark:bg-stone-900 p-4 rounded-2xl border border-stone-200 dark:border-stone-800 shadow-xs">
          <span className="text-[11px] font-bold uppercase tracking-wider text-stone-500 block">
            Collection Efficiency
          </span>
          <p className="text-2xl font-extrabold text-stone-900 dark:text-stone-100 mt-1 font-mono">
            {totalBookedValue > 0
              ? `${((totalCollected / totalBookedValue) * 100).toFixed(1)}%`
              : '100%'}
          </p>
          <span className="text-[11px] text-stone-500 mt-0.5 block">Realized payment ratio</span>
        </div>
      </div>

      {/* Filters & Event Pending Payments Table */}
      <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 shadow-xs overflow-hidden">
        <div className="p-4 border-b border-stone-200 dark:border-stone-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setBalanceFilter('pending')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                balanceFilter === 'pending'
                  ? 'bg-amber-100 text-amber-900 border border-amber-300 dark:bg-amber-900/50 dark:text-amber-200 dark:border-amber-700'
                  : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
              }`}
            >
              Pending Only ({pendingEventsCount})
            </button>
            <button
              onClick={() => setBalanceFilter('all')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                balanceFilter === 'all'
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                  : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
              }`}
            >
              All Events
            </button>
            <button
              onClick={() => setBalanceFilter('paid')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                balanceFilter === 'paid'
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                  : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
              }`}
            >
              Fully Paid
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <select
              value={selectedBanquet}
              onChange={(e) => setSelectedBanquet(e.target.value)}
              className="text-xs bg-stone-50 dark:bg-stone-950 border border-stone-300 dark:border-stone-700 rounded-xl px-3 py-1.5 text-stone-700 dark:text-stone-300 focus:outline-none focus:ring-1 focus:ring-emerald-500"
            >
              <option value="all">All Banquets</option>
              {banquets.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>

            <div className="relative min-w-[220px]">
              <Search className="h-4 w-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search event, client, phone..."
                value={receivableSearch}
                onChange={(e) => setReceivableSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 text-xs bg-stone-50 dark:bg-stone-950 border border-stone-300 dark:border-stone-700 rounded-xl text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-1 focus:ring-emerald-500"
              />
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-stone-600 dark:text-stone-400">
            <thead className="bg-stone-50/80 dark:bg-stone-950/60 text-[10px] font-bold uppercase tracking-wider text-stone-600 dark:text-stone-400 border-b border-stone-200 dark:border-stone-800">
              <tr>
                <th className="px-4 py-3">Event & Client</th>
                <th className="px-4 py-3">Banquet Venue & Date</th>
                <th className="px-4 py-3 text-right">Booking Total</th>
                <th className="px-4 py-3 text-right">Amount Received</th>
                <th className="px-4 py-3 text-right">Pending Due</th>
                <th className="px-4 py-3 text-center">Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {eventReceivables.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-stone-500">
                    <CheckCircle2 className="h-8 w-8 text-emerald-500 mx-auto mb-2 opacity-60" />
                    <p className="font-semibold text-stone-700 dark:text-stone-300 text-sm">
                      No pending payments found
                    </p>
                    <p className="text-xs text-stone-500 mt-1">
                      {balanceFilter === 'pending'
                        ? 'All active event bookings are fully collected, or no events match your filter.'
                        : 'No events match your search criteria.'}
                    </p>
                  </td>
                </tr>
              ) : (
                eventReceivables.map((ev) => (
                  <tr
                    key={ev.id}
                    className="hover:bg-stone-50/70 dark:hover:bg-stone-800/40 transition-colors"
                  >
                    <td className="px-4 py-3.5">
                      <div className="font-semibold text-stone-900 dark:text-stone-100">{ev.name}</div>
                      <div className="text-[11px] text-stone-500 flex items-center gap-2 mt-0.5">
                        <span className="inline-flex items-center gap-1">
                          <User className="h-3 w-3 text-stone-400" />
                          {ev.clientName}
                        </span>
                        {ev.clientPhone && (
                          <span className="inline-flex items-center gap-1 font-mono text-[10px]">
                            <Phone className="h-2.5 w-2.5 text-stone-400" />
                            {ev.clientPhone}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="font-medium text-stone-800 dark:text-stone-200 flex items-center gap-1.5">
                        <Building2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                        {ev.banquetName || 'Unassigned Venue'}
                      </div>
                      <div className="text-[11px] text-stone-500 flex items-center gap-1 mt-0.5">
                        <Calendar className="h-3 w-3 text-stone-400" />
                        {formatDate(ev.date)}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <span className="font-mono font-medium text-stone-700 dark:text-stone-300">
                        {formatCurrency(ev.total)}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <span className="font-mono font-medium text-emerald-700 dark:text-emerald-400">
                        {formatCurrency(ev.received)}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <span
                        className={`font-mono font-bold ${
                          ev.remaining > 0
                            ? 'text-amber-800 bg-amber-50 dark:bg-amber-950/60 dark:text-amber-300 px-2 py-0.5 rounded border border-amber-200 dark:border-amber-800'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {formatCurrency(ev.remaining)}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-center">
                      <span
                        className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                          ev.remaining > 0
                            ? 'bg-amber-100 text-amber-800 border border-amber-200 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-800'
                            : 'bg-emerald-100 text-emerald-800 border border-emerald-200 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-800'
                        }`}
                      >
                        {ev.remaining > 0 ? 'Pending' : 'Paid'}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <button
                        onClick={() => setSelectedFinanceEventId(ev.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-semibold text-xs shadow-xs transition-all"
                      >
                        <DollarSign className="h-3.5 w-3.5" />
                        <span>Record Payment</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Event Finance & Payments Modal (Events Tab Popup) */}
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
