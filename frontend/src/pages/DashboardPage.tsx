import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Database,
  Loader2,
  Mail,
  Plus,
  RefreshCw,
  Search,
  Server,
  X,
} from 'lucide-react';
import { emailApi, senderApi } from '../api/client';
import { ComposeModal } from '../components/ComposeModal';
import { EmailTable } from '../components/EmailTable';
import { Header } from '../components/Header';
import { Badge, Button, ToastContainer, ToastMessage } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import type { EmailJob, EmailJobStatus, EmailStats, Sender } from '../types';

type DashboardTab = 'scheduled' | 'sent';

const INITIAL_STATS: EmailStats = {
  scheduled: 0,
  processing: 0,
  sent: 0,
  failed: 0,
  total: 0,
};

export const DashboardPage: React.FC = () => {
  const { refreshUser } = useAuth();

  const [activeTab, setActiveTab] = useState<DashboardTab>('scheduled');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<EmailJob[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [stats, setStats] = useState<EmailStats>(INITIAL_STATS);
  const [isLoading, setIsLoading] = useState(true);

  const [senders, setSenders] = useState<Sender[]>([]);
  const [isComposeOpen, setIsComposeOpen] = useState(false);

  // Elasticsearch search state
  const [searchInput, setSearchInput] = useState('');
  const [activeSearchQuery, setActiveSearchQuery] = useState('');
  const [searchStatusFilter, setSearchStatusFilter] = useState<EmailJobStatus | 'all'>('all');
  const [searchEngine, setSearchEngine] = useState<'elasticsearch' | 'mongodb-fallback' | null>(
    null
  );

  // Toast notifications
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const pushToast = useCallback(
    (toast: Omit<ToastMessage, 'id'>) => {
      const id = crypto.randomUUID();
      setToasts((prev) => [...prev, { ...toast, id }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 5500);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Handle Slack OAuth redirect feedback
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const slackState = params.get('slack');
    if (!slackState) return;

    if (slackState === 'connected') {
      void refreshUser();
      pushToast({
        type: 'success',
        title: 'Slack Workspace Connected',
        description: 'Live hourly rate-limit alerts will be delivered to your Slack channel.',
      });
    } else if (slackState === 'error') {
      const reason = params.get('reason') || 'Unknown error';
      pushToast({
        type: 'error',
        title: 'Slack OAuth Failed',
        description: reason,
      });
    }

    const cleanUrl = window.location.pathname;
    window.history.replaceState({}, document.title, cleanUrl);
  }, [pushToast, refreshUser]);

  const loadSenders = useCallback(async () => {
    try {
      const { senders: loaded } = await senderApi.list();
      setSenders(loaded);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Failed to Load Senders',
        description: err instanceof Error ? err.message : 'Could not fetch SMTP senders.',
      });
    }
  }, [pushToast]);

  const loadEmails = useCallback(async () => {
    setIsLoading(true);
    try {
      if (activeSearchQuery) {
        const res = await emailApi.search({
          q: activeSearchQuery,
          status: searchStatusFilter,
          page,
          limit: 20,
        });
        setItems(res.items);
        setTotal(res.total);
        setTotalPages(res.totalPages);
        setStats(res.stats);
        setSearchEngine(res.engine ?? 'elasticsearch');
      } else if (activeTab === 'scheduled') {
        const res = await emailApi.getScheduled(page, 20);
        setItems(res.items);
        setTotal(res.total);
        setTotalPages(res.totalPages);
        setStats(res.stats);
        setSearchEngine(null);
      } else {
        const res = await emailApi.getSent(page, 20);
        setItems(res.items);
        setTotal(res.total);
        setTotalPages(res.totalPages);
        setStats(res.stats);
        setSearchEngine(null);
      }
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Failed to Load Emails',
        description: err instanceof Error ? err.message : 'Unable to reach backend API.',
      });
    } finally {
      setIsLoading(false);
    }
  }, [activeSearchQuery, activeTab, page, pushToast, searchStatusFilter]);

  useEffect(() => {
    void loadSenders();
  }, [loadSenders]);

  useEffect(() => {
    void loadEmails();
  }, [loadEmails]);

  const handleTabSwitch = (tab: DashboardTab) => {
    setActiveSearchQuery('');
    setSearchInput('');
    setActiveTab(tab);
    setPage(1);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchInput.trim();
    if (!trimmed) {
      setActiveSearchQuery('');
      setPage(1);
      return;
    }
    setActiveSearchQuery(trimmed);
    setPage(1);
  };

  const handleClearSearch = () => {
    setSearchInput('');
    setActiveSearchQuery('');
    setSearchStatusFilter('all');
    setSearchEngine(null);
    setPage(1);
  };

  const handleRefreshAll = () => {
    void loadEmails();
    void loadSenders();
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <Header onNotify={pushToast} />

      <main className="mx-auto max-w-7xl px-4 py-7 sm:px-6 lg:px-8 space-y-6">
        {/* Top Action & Stats Row */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Email Campaigns &amp; Queue Dashboard
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              Monitor scheduled BullMQ jobs, SMTP delivery previews, and per-sender hourly quotas.
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <Button
              variant="outline"
              onClick={handleRefreshAll}
              leftIcon={<RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />}
            >
              Refresh
            </Button>
            <Button
              onClick={() => setIsComposeOpen(true)}
              leftIcon={<Plus className="h-4 w-4" />}
            >
              Compose New Email
            </Button>
          </div>
        </div>

        {/* Stats Cards */}
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Total Jobs</span>
              <Mail className="h-4 w-4 text-slate-400" />
            </div>
            <p className="mt-2 text-2xl font-bold text-slate-900">{stats.total}</p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-medium text-amber-700">
              <span>Scheduled</span>
              <Clock className="h-4 w-4 text-amber-500" />
            </div>
            <p className="mt-2 text-2xl font-bold text-slate-900">{stats.scheduled}</p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-medium text-sky-700">
              <span>Processing</span>
              <Loader2 className="h-4 w-4 text-sky-500" />
            </div>
            <p className="mt-2 text-2xl font-bold text-slate-900">{stats.processing}</p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-medium text-emerald-700">
              <span>Sent</span>
              <CheckCircle2 className="h-4 w-4 text-emerald-500" />
            </div>
            <p className="mt-2 text-2xl font-bold text-slate-900">{stats.sent}</p>
          </div>

          <div className="col-span-2 lg:col-span-1 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs font-medium text-rose-700">
              <span>Failed</span>
              <AlertTriangle className="h-4 w-4 text-rose-500" />
            </div>
            <p className="mt-2 text-2xl font-bold text-slate-900">{stats.failed}</p>
          </div>
        </div>

        {/* Active SMTP Senders Strip */}
        {senders.length > 0 && (
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <Server className="h-3.5 w-3.5 text-indigo-600" />
                Active Ethereal SMTP Senders ({senders.length})
              </div>
              <span className="text-xs text-slate-400">
                Live Redis hourly counters reset at top of each UTC hour
              </span>
            </div>
            <div className="flex flex-wrap gap-2.5">
              {senders.map((sender) => {
                const pct = Math.min(
                  100,
                  Math.round((sender.hourlyUsed / sender.hourlyLimit) * 100)
                );
                const isLimitReached = sender.hourlyUsed >= sender.hourlyLimit;
                return (
                  <div
                    key={sender.id}
                    className={`flex items-center gap-3 rounded-lg border px-3 py-2 text-xs ${
                      isLimitReached
                        ? 'border-amber-300 bg-amber-50'
                        : 'border-slate-200 bg-slate-50'
                    }`}
                  >
                    <div>
                      <p className="font-semibold text-slate-800">{sender.name}</p>
                      <p className="text-[11px] text-slate-500">{sender.email}</p>
                    </div>
                    <Badge variant={isLimitReached ? 'amber' : 'indigo'}>
                      {sender.hourlyUsed}/{sender.hourlyLimit}/hr ({pct}%)
                    </Badge>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Main Table Container */}
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          {/* Tabs & Elasticsearch Search Toolbar */}
          <div className="flex flex-col gap-4 border-b border-slate-200 px-6 py-4 lg:flex-row lg:items-center lg:justify-between">
            {/* Tabs */}
            <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 w-fit">
              <button
                type="button"
                onClick={() => handleTabSwitch('scheduled')}
                className={`rounded-lg px-4 py-1.5 text-sm font-medium transition-colors ${
                  !activeSearchQuery && activeTab === 'scheduled'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Scheduled ({stats.scheduled + stats.processing})
              </button>
              <button
                type="button"
                onClick={() => handleTabSwitch('sent')}
                className={`rounded-lg px-4 py-1.5 text-sm font-medium transition-colors ${
                  !activeSearchQuery && activeTab === 'sent'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Sent &amp; Failed ({stats.sent + stats.failed})
              </button>
              {activeSearchQuery && (
                <span className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white">
                  Search Results ({total})
                </span>
              )}
            </div>

            {/* Elasticsearch Search Form */}
            <form
              onSubmit={handleSearchSubmit}
              className="flex flex-wrap items-center gap-2"
            >
              <div className="relative flex-1 min-w-[230px] sm:w-72">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search recipient, subject, body..."
                  className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-8 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
                {(searchInput || activeSearchQuery) && (
                  <button
                    type="button"
                    onClick={handleClearSearch}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    aria-label="Clear search"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              <select
                value={searchStatusFilter}
                onChange={(e) => {
                  setSearchStatusFilter(e.target.value as EmailJobStatus | 'all');
                  setPage(1);
                }}
                className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
              >
                <option value="all">All Statuses</option>
                <option value="scheduled">Scheduled</option>
                <option value="processing">Processing</option>
                <option value="sent">Sent</option>
                <option value="failed">Failed</option>
              </select>

              <Button type="submit" size="sm" variant="secondary">
                Search
              </Button>

              {searchEngine && (
                <Badge
                  variant={searchEngine === 'elasticsearch' ? 'sky' : 'amber'}
                  className="h-7"
                >
                  <Database className="h-3 w-3" />
                  {searchEngine === 'elasticsearch' ? 'Elasticsearch 8' : 'MongoDB Fallback'}
                </Badge>
              )}
            </form>
          </div>

          <EmailTable
            items={items}
            isLoading={isLoading}
            mode={activeSearchQuery ? 'search' : activeTab}
            page={page}
            totalPages={totalPages}
            total={total}
            onPageChange={setPage}
            onComposeClick={() => setIsComposeOpen(true)}
          />
        </div>
      </main>

      <ComposeModal
        isOpen={isComposeOpen}
        onClose={() => setIsComposeOpen(false)}
        senders={senders}
        onSenderCreated={(sender) => setSenders((prev) => [...prev, sender])}
        onScheduled={() => {
          setActiveSearchQuery('');
          setSearchInput('');
          setActiveTab('scheduled');
          setPage(1);
          void loadEmails();
          void loadSenders();
        }}
        onNotify={pushToast}
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
};
