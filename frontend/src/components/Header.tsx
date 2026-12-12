import React, { useState } from 'react';
import {
  Activity,
  ExternalLink,
  Hash,
  LogOut,
  Mail,
  Send,
  Unplug,
} from 'lucide-react';
import { BULL_BOARD_URL, slackApi } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { Badge, Button } from './ui';

interface HeaderProps {
  onNotify: (toast: {
    type: 'success' | 'error' | 'info';
    title: string;
    description?: string;
  }) => void;
}

export const Header: React.FC<HeaderProps> = ({ onNotify }) => {
  const { user, logout, refreshUser } = useAuth();
  const [slackLoading, setSlackLoading] = useState(false);
  const [avatarError, setAvatarError] = useState(false);

  if (!user) return null;

  const initials = user.name
    .split(' ')
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const handleConnectSlack = async () => {
    setSlackLoading(true);
    try {
      const { authUrl } = await slackApi.getConnectUrl();
      window.location.href = authUrl;
    } catch (err) {
      onNotify({
        type: 'error',
        title: 'Slack OAuth Unavailable',
        description: err instanceof Error ? err.message : 'Unable to start Slack OAuth flow.',
      });
      setSlackLoading(false);
    }
  };

  const handleDisconnectSlack = async () => {
    setSlackLoading(true);
    try {
      await slackApi.disconnect();
      await refreshUser();
      onNotify({
        type: 'info',
        title: 'Slack Disconnected',
        description: 'Rate-limit alerts to Slack have been disabled.',
      });
    } catch (err) {
      onNotify({
        type: 'error',
        title: 'Failed to Disconnect Slack',
        description: err instanceof Error ? err.message : 'Unexpected error.',
      });
    } finally {
      setSlackLoading(false);
    }
  };

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6 lg:px-8">
        {/* Brand */}
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
            <Send className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-base font-bold tracking-tight text-slate-900">
                ReachInbox
              </span>
              <Badge variant="indigo">Distributed Scheduler</Badge>
            </div>
            <p className="text-xs text-slate-500">
              BullMQ · Redis Atomic Rate Limiter · Elasticsearch 8
            </p>
          </div>
        </div>

        {/* Right controls */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Bull Board link */}
          <a
            href={BULL_BOARD_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
          >
            <Activity className="h-3.5 w-3.5 text-indigo-600" />
            Bull Board
            <ExternalLink className="h-3 w-3 text-slate-400" />
          </a>

          {/* Slack OAuth Status / Action */}
          {user.slack.connected ? (
            <div className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5">
              <Hash className="h-3.5 w-3.5 text-emerald-600" />
              <span className="text-xs font-medium text-emerald-800">
                {user.slack.teamName} ({user.slack.channel})
              </span>
              <button
                type="button"
                onClick={handleDisconnectSlack}
                disabled={slackLoading}
                title="Disconnect Slack"
                className="ml-1 rounded p-0.5 text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
              >
                <Unplug className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <Button
              variant="outline"
              size="sm"
              isLoading={slackLoading}
              onClick={handleConnectSlack}
              leftIcon={<Hash className="h-3.5 w-3.5 text-fuchsia-600" />}
              title={
                user.slack.configuredOnServer
                  ? 'Connect Slack workspace for hourly rate-limit alerts'
                  : 'Configure SLACK_CLIENT_ID & SLACK_CLIENT_SECRET in backend .env to enable'
              }
            >
              Connect Slack
            </Button>
          )}

          <div className="h-6 w-px bg-slate-200 hidden sm:block" />

          {/* User Profile */}
          <div className="flex items-center gap-2.5">
            {user.picture && !avatarError ? (
              <img
                src={user.picture}
                alt={user.name}
                onError={() => setAvatarError(true)}
                className="h-8 w-8 rounded-full border border-slate-200 object-cover"
              />
            ) : (
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-indigo-100 text-xs font-semibold text-indigo-700">
                {initials || <Mail className="h-4 w-4" />}
              </div>
            )}
            <div className="hidden md:block leading-tight">
              <p className="text-xs font-semibold text-slate-900">{user.name}</p>
              <p className="text-[11px] text-slate-500">{user.email}</p>
            </div>
          </div>

          <Button
            variant="ghost"
            size="sm"
            onClick={logout}
            leftIcon={<LogOut className="h-3.5 w-3.5" />}
          >
            Logout
          </Button>
        </div>
      </div>
    </header>
  );
};
