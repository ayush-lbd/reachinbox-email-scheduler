import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Loader2,
  Mail,
  Send,
} from 'lucide-react';
import type { EmailJob, EmailJobStatus } from '../types';
import { Badge, Button, EmptyState, TableSkeleton } from './ui';

interface EmailTableProps {
  items: EmailJob[];
  isLoading: boolean;
  mode: 'scheduled' | 'sent' | 'search';
  page: number;
  totalPages: number;
  total: number;
  onPageChange: (page: number) => void;
  onComposeClick?: () => void;
}

function formatDateTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function StatusBadge({
  status,
  rateLimitedCount,
}: {
  status: EmailJobStatus;
  rateLimitedCount: number;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {status === 'scheduled' && (
        <Badge variant="amber">
          <Clock className="h-3 w-3" />
          Scheduled
        </Badge>
      )}
      {status === 'processing' && (
        <Badge variant="sky">
          <Loader2 className="h-3 w-3 animate-spin" />
          Processing
        </Badge>
      )}
      {status === 'sent' && (
        <Badge variant="emerald">
          <CheckCircle2 className="h-3 w-3" />
          Sent
        </Badge>
      )}
      {status === 'failed' && (
        <Badge variant="rose">
          <AlertTriangle className="h-3 w-3" />
          Failed
        </Badge>
      )}
      {rateLimitedCount > 0 && status === 'scheduled' && (
        <Badge variant="neutral" className="text-[11px]">
          Deferred ×{rateLimitedCount}
        </Badge>
      )}
    </div>
  );
}

export const EmailTable: React.FC<EmailTableProps> = ({
  items,
  isLoading,
  mode,
  page,
  totalPages,
  total,
  onPageChange,
  onComposeClick,
}) => {
  if (isLoading) {
    return <TableSkeleton rows={6} />;
  }

  if (items.length === 0) {
    if (mode === 'search') {
      return (
        <EmptyState
          icon={<Mail className="h-6 w-6" />}
          title="No matching emails found"
          description="Try searching by another recipient email, subject keyword, or status filter."
        />
      );
    }

    if (mode === 'scheduled') {
      return (
        <EmptyState
          icon={<Clock className="h-6 w-6" />}
          title="No scheduled emails in queue"
          description="Upload a CSV or TXT lead list and schedule your first campaign using BullMQ delayed jobs."
          action={
            onComposeClick && (
              <Button onClick={onComposeClick} leftIcon={<Send className="h-4 w-4" />}>
                Compose Campaign
              </Button>
            )
          }
        />
      );
    }

    return (
      <EmptyState
        icon={<CheckCircle2 className="h-6 w-6" />}
        title="No sent emails yet"
        description="Once scheduled jobs finish dispatching through Ethereal SMTP, delivery records and preview links appear here."
      />
    );
  }

  return (
    <div>
      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-slate-200 text-left">
          <thead className="bg-slate-50/80">
            <tr>
              <th className="px-6 py-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
                Recipient
              </th>
              <th className="px-6 py-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
                Subject & Snippet
              </th>
              <th className="px-6 py-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
                Sender
              </th>
              <th className="px-6 py-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
                Status
              </th>
              <th className="px-6 py-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
                {mode === 'sent' ? 'Sent At' : 'Scheduled For'}
              </th>
              <th className="px-6 py-3 text-right text-xs font-semibold uppercase tracking-wider text-slate-500">
                Delivery / Preview
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 bg-white">
            {items.map((job) => (
              <tr key={job.id} className="hover:bg-slate-50/70 transition-colors">
                <td className="px-6 py-4 whitespace-nowrap">
                  <div className="text-sm font-medium text-slate-900">
                    {job.recipientEmail}
                  </div>
                  <div className="text-[11px] font-mono text-slate-400">
                    Batch {job.batchId.slice(0, 8)}
                  </div>
                </td>
                <td className="px-6 py-4 max-w-xs">
                  <div className="truncate text-sm font-medium text-slate-900">
                    {job.subject}
                  </div>
                  <div className="truncate text-xs text-slate-500">{job.body}</div>
                </td>
                <td className="px-6 py-4 whitespace-nowrap">
                  <div className="text-xs font-medium text-slate-800">{job.senderName}</div>
                  <div className="text-xs text-slate-500">{job.senderEmail}</div>
                </td>
                <td className="px-6 py-4 whitespace-nowrap">
                  <StatusBadge
                    status={job.status}
                    rateLimitedCount={job.rateLimitedCount}
                  />
                </td>
                <td className="px-6 py-4 whitespace-nowrap text-xs font-mono text-slate-600">
                  {mode === 'sent'
                    ? formatDateTime(job.sentAt || job.updatedAt)
                    : formatDateTime(job.scheduledAt)}
                </td>
                <td className="px-6 py-4 whitespace-nowrap text-right">
                  {job.previewUrl ? (
                    <a
                      href={job.previewUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-100 transition-colors"
                    >
                      Ethereal Preview
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : job.status === 'failed' ? (
                    <span
                      title={job.errorMessage}
                      className="inline-block max-w-[200px] truncate text-xs text-rose-600"
                    >
                      {job.errorMessage || 'Delivery failed'}
                    </span>
                  ) : (
                    <span className="text-xs text-slate-400">
                      Delay {Math.round(job.delayMs / 1000)}s
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/50 px-6 py-3">
        <p className="text-xs text-slate-500">
          Page <span className="font-semibold text-slate-700">{page}</span> of{' '}
          <span className="font-semibold text-slate-700">{totalPages}</span> ·{' '}
          <span className="font-semibold text-slate-700">{total}</span> total record(s)
        </p>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
            leftIcon={<ChevronLeft className="h-3.5 w-3.5" />}
          >
            Previous
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={page >= totalPages}
            onClick={() => onPageChange(page + 1)}
          >
            Next
            <ChevronRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    </div>
  );
};
