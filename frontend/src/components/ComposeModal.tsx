import React, { useEffect, useState } from 'react';
import {
  Clock,
  FileSpreadsheet,
  Gauge,
  Plus,
  Send,
  Upload,
  Users,
} from 'lucide-react';
import { emailApi, senderApi } from '../api/client';
import type { Sender } from '../types';
import { ParsedLeadsResult, parseLeadsFile, parseLeadsText } from '../utils/parseLeadsFile';
import { Badge, Button, Input, Modal } from './ui';

interface ComposeModalProps {
  isOpen: boolean;
  onClose: () => void;
  senders: Sender[];
  onSenderCreated: (sender: Sender) => void;
  onScheduled: (scheduledCount: number) => void;
  onNotify: (toast: {
    type: 'success' | 'error' | 'info';
    title: string;
    description?: string;
  }) => void;
}

export const ComposeModal: React.FC<ComposeModalProps> = ({
  isOpen,
  onClose,
  senders,
  onSenderCreated,
  onScheduled,
  onNotify,
}) => {
  const [selectedSenderId, setSelectedSenderId] = useState<string>('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [manualLeadsInput, setManualLeadsInput] = useState('');
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [parsedLeads, setParsedLeads] = useState<ParsedLeadsResult>({
    validEmails: [],
    totalTokensScanned: 0,
    duplicateCount: 0,
    invalidCount: 0,
  });

  const [startTime, setStartTime] = useState('');
  const [delaySeconds, setDelaySeconds] = useState('2');
  const [hourlyLimit, setHourlyLimit] = useState('200');
  const [batchId, setBatchId] = useState(() => crypto.randomUUID());

  const [isSubmitting, setIsSubmitting] = useState(false);

  // Inline new Ethereal sender creation
  const [showNewSenderForm, setShowNewSenderForm] = useState(false);
  const [newSenderName, setNewSenderName] = useState('');
  const [newSenderLimit, setNewSenderLimit] = useState('50');
  const [creatingSender, setCreatingSender] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setBatchId(crypto.randomUUID());
  }, [isOpen]);

  useEffect(() => {
    if (senders.length > 0 && !selectedSenderId) {
      const def = senders.find((s) => s.isDefault) || senders[0];
      setSelectedSenderId(def.id);
      setHourlyLimit(String(def.hourlyLimit));
    }
  }, [senders, selectedSenderId]);

  const handleSenderChange = (senderId: string) => {
    setSelectedSenderId(senderId);
    const match = senders.find((s) => s.id === senderId);
    if (match) {
      setHourlyLimit(String(match.hourlyLimit));
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const result = await parseLeadsFile(file);
      setUploadedFileName(file.name);
      setParsedLeads(result);
      setManualLeadsInput(result.validEmails.join('\n'));
    } catch {
      onNotify({
        type: 'error',
        title: 'File Parse Error',
        description: 'Could not read the uploaded CSV/TXT file.',
      });
    }
  };

  const handleManualLeadsChange = (value: string) => {
    setManualLeadsInput(value);
    setUploadedFileName(null);
    setParsedLeads(parseLeadsText(value));
  };

  const handleCreateSender = async () => {
    if (!newSenderName.trim()) {
      onNotify({
        type: 'error',
        title: 'Sender Name Required',
        description: 'Enter a display name for the new Ethereal sender.',
      });
      return;
    }

    setCreatingSender(true);
    try {
      const { sender } = await senderApi.create({
        name: newSenderName.trim(),
        hourlyLimit: Math.max(1, parseInt(newSenderLimit, 10) || 200),
      });
      onSenderCreated(sender);
      setSelectedSenderId(sender.id);
      setHourlyLimit(String(sender.hourlyLimit));
      setNewSenderName('');
      setShowNewSenderForm(false);
      onNotify({
        type: 'success',
        title: 'Ethereal Sender Provisioned',
        description: `${sender.name} <${sender.email}> is ready to send.`,
      });
    } catch (err) {
      onNotify({
        type: 'error',
        title: 'Failed to Create Sender',
        description: err instanceof Error ? err.message : 'Unable to create Ethereal account.',
      });
    } finally {
      setCreatingSender(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (parsedLeads.validEmails.length === 0) {
      onNotify({
        type: 'error',
        title: 'No Valid Recipients',
        description: 'Upload a CSV/TXT file or paste at least one valid email address.',
      });
      return;
    }

    if (!subject.trim() || !body.trim()) {
      onNotify({
        type: 'error',
        title: 'Subject and Body Required',
        description: 'Please enter both an email subject and message body.',
      });
      return;
    }

    const delayMs = Math.max(0, Math.round((parseFloat(delaySeconds) || 0) * 1000));
    const parsedLimit = parseInt(hourlyLimit, 10);

    setIsSubmitting(true);
    try {
      const res = await emailApi.schedule({
        senderId: selectedSenderId || undefined,
        subject: subject.trim(),
        body: body.trim(),
        recipients: parsedLeads.validEmails,
        startTime: startTime ? new Date(startTime).toISOString() : undefined,
        delayBetweenEmailsMs: delayMs,
        hourlyLimit: !Number.isNaN(parsedLimit) && parsedLimit > 0 ? parsedLimit : undefined,
        batchId,
      });

      onNotify({
        type: 'success',
        title: `Scheduled ${res.scheduledCount} Email(s)`,
        description:
          res.skippedDuplicates > 0
            ? `${res.skippedDuplicates} duplicate recipient(s) skipped idempotently.`
            : 'Jobs have been persisted to MongoDB and queued in BullMQ.',
      });

      setSubject('');
      setBody('');
      setManualLeadsInput('');
      setUploadedFileName(null);
      setParsedLeads({
        validEmails: [],
        totalTokensScanned: 0,
        duplicateCount: 0,
        invalidCount: 0,
      });
      setStartTime('');
      onScheduled(res.scheduledCount);
      onClose();
    } catch (err) {
      onNotify({
        type: 'error',
        title: 'Failed to Schedule Campaign',
        description: err instanceof Error ? err.message : 'Unexpected server error.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Schedule New Email Campaign"
      subtitle="Queued reliably with BullMQ delayed jobs and per-sender Redis rate limits"
      maxWidthClass="max-w-3xl"
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Sender Selector */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="block text-sm font-medium text-slate-700">
              SMTP Sender Account
            </label>
            <button
              type="button"
              onClick={() => setShowNewSenderForm((prev) => !prev)}
              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-700"
            >
              <Plus className="h-3.5 w-3.5" />
              {showNewSenderForm ? 'Cancel' : 'Provision New Ethereal Sender'}
            </button>
          </div>

          <select
            value={selectedSenderId}
            onChange={(e) => handleSenderChange(e.target.value)}
            className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          >
            {senders.map((sender) => (
              <option key={sender.id} value={sender.id}>
                {sender.name} ({sender.email}) — {sender.hourlyUsed}/{sender.hourlyLimit}/hr
                {sender.isDefault ? ' [Default]' : ''}
              </option>
            ))}
          </select>

          {showNewSenderForm && (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5 space-y-3">
              <p className="text-xs font-medium text-indigo-900">
                Auto-provision a fresh Ethereal SMTP test account
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="sm:col-span-2">
                  <Input
                    placeholder="Sender Display Name (e.g. Sales Outreach #2)"
                    value={newSenderName}
                    onChange={(e) => setNewSenderName(e.target.value)}
                  />
                </div>
                <Input
                  type="number"
                  min={1}
                  placeholder="Hourly Limit"
                  value={newSenderLimit}
                  onChange={(e) => setNewSenderLimit(e.target.value)}
                />
              </div>
              <div className="flex justify-end">
                <Button
                  type="button"
                  size="sm"
                  isLoading={creatingSender}
                  onClick={handleCreateSender}
                >
                  Create Ethereal Sender
                </Button>
              </div>
            </div>
          )}
        </div>

        {/* Subject */}
        <Input
          label="Subject Line"
          placeholder="Quick question about scaling outbound at {{company}}"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          required
        />

        {/* Body */}
        <div className="space-y-1.5">
          <label className="block text-sm font-medium text-slate-700">Email Body</label>
          <textarea
            rows={5}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Hi there,&#10;&#10;Writing to share how our automated scheduling pipeline handles thousands of leads without hitting rate limits..."
            className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            required
          />
        </div>

        {/* Leads Upload & Manual Input */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="block text-sm font-medium text-slate-700">
              Recipient Leads (CSV / TXT Upload or Paste)
            </label>
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant={parsedLeads.validEmails.length > 0 ? 'emerald' : 'neutral'}>
                <Users className="h-3 w-3" />
                {parsedLeads.validEmails.length} valid lead(s)
              </Badge>
              {parsedLeads.duplicateCount > 0 && (
                <Badge variant="amber">{parsedLeads.duplicateCount} duplicates removed</Badge>
              )}
              {parsedLeads.invalidCount > 0 && (
                <Badge variant="rose">{parsedLeads.invalidCount} invalid skipped</Badge>
              )}
            </div>
          </div>

          <label className="flex cursor-pointer items-center justify-between rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-3 hover:border-indigo-400 hover:bg-indigo-50/30 transition-colors">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-white border border-slate-200 text-indigo-600">
                {uploadedFileName ? (
                  <FileSpreadsheet className="h-4 w-4" />
                ) : (
                  <Upload className="h-4 w-4" />
                )}
              </div>
              <div>
                <p className="text-sm font-medium text-slate-800">
                  {uploadedFileName
                    ? `Loaded: ${uploadedFileName}`
                    : 'Upload .csv or .txt leads file'}
                </p>
                <p className="text-xs text-slate-500">
                  Automatically extracts, validates, and deduplicates email addresses
                </p>
              </div>
            </div>
            <span className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700">
              Browse
            </span>
            <input
              type="file"
              accept=".csv,.txt,text/csv,text/plain"
              onChange={handleFileUpload}
              className="hidden"
            />
          </label>

          <textarea
            rows={3}
            value={manualLeadsInput}
            onChange={(e) => handleManualLeadsChange(e.target.value)}
            placeholder="alice@example.com, bob@example.com&#10;charlie@company.io"
            className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
        </div>

        {/* Scheduling & Rate Limit Controls */}
        <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-3">
          <Input
            label="Start Time (Optional)"
            type="datetime-local"
            value={startTime}
            onChange={(e) => setStartTime(e.target.value)}
            hint="Leave blank to start immediately"
          />
          <Input
            label="Delay Between Emails (sec)"
            type="number"
            min={2}
            step="0.5"
            value={delaySeconds}
            onChange={(e) => setDelaySeconds(e.target.value)}
            leftElement={<Clock className="h-4 w-4" />}
            hint="Per-sender min spacing"
          />
          <Input
            label="Hourly Rate Limit"
            type="number"
            min={1}
            value={hourlyLimit}
            onChange={(e) => setHourlyLimit(e.target.value)}
            leftElement={<Gauge className="h-4 w-4" />}
            hint="Triggers Slack alert if hit"
          />
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            isLoading={isSubmitting}
            leftIcon={<Send className="h-4 w-4" />}
          >
            Schedule {parsedLeads.validEmails.length || ''} Email
            {parsedLeads.validEmails.length === 1 ? '' : 's'}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
