import React, { useState } from 'react';
import { CredentialResponse, GoogleLogin } from '@react-oauth/google';
import {
  Activity,
  Database,
  Lock,
  Search,
  Send,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export const LoginPage: React.FC = () => {
  const { loginWithGoogleCredential } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);

  const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
  const isGoogleConfigured =
    Boolean(googleClientId) &&
    googleClientId !== 'your-google-client-id.apps.googleusercontent.com';

  const handleSuccess = async (response: CredentialResponse) => {
    if (!response.credential) {
      setError('Google did not return an ID token credential.');
      return;
    }

    setError(null);
    setIsSigningIn(true);
    try {
      await loginWithGoogleCredential(response.credential);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Google authentication failed on server.'
      );
    } finally {
      setIsSigningIn(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8">
      <div className="mx-auto w-full max-w-4xl grid grid-cols-1 lg:grid-cols-2 gap-8 items-center">
        {/* Left: Architecture Highlights */}
        <div className="space-y-6">
          <div className="inline-flex items-center gap-2 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
            <Zap className="h-3.5 w-3.5" />
            ReachInbox Distributed Email Scheduler
          </div>

          <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
            Reliable Email Delivery at Scale, Zero Cron Jobs.
          </h1>

          <p className="text-sm leading-relaxed text-slate-600">
            Schedule thousands of personalized outbound emails with exact BullMQ delayed
            jobs, atomic Redis Lua rate limits, strict MongoDB idempotency guarantees,
            and instant Elasticsearch 8 search.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-2">
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs">
              <Activity className="h-4 w-4 text-indigo-600 mb-2" />
              <p className="text-xs font-semibold text-slate-900">BullMQ + Redis 7</p>
              <p className="mt-0.5 text-xs text-slate-500">
                Delayed jobs &amp; live Bull Board telemetry survive process restarts.
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs">
              <ShieldCheck className="h-4 w-4 text-emerald-600 mb-2" />
              <p className="text-xs font-semibold text-slate-900">Strict Idempotency</p>
              <p className="mt-0.5 text-xs text-slate-500">
                Atomic MongoDB claims guarantee zero duplicate sends under retries.
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs">
              <Search className="h-4 w-4 text-sky-600 mb-2" />
              <p className="text-xs font-semibold text-slate-900">Elasticsearch 8</p>
              <p className="mt-0.5 text-xs text-slate-500">
                Full-text search across scheduled, sent, and failed campaigns.
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs">
              <Database className="h-4 w-4 text-amber-600 mb-2" />
              <p className="text-xs font-semibold text-slate-900">Slack Rate Alerts</p>
              <p className="mt-0.5 text-xs text-slate-500">
                Real Slack OAuth webhook alerts when senders hit hourly limits.
              </p>
            </div>
          </div>
        </div>

        {/* Right: Sign In Card */}
        <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-xl">
          <div className="flex items-center gap-3 mb-6">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
              <Send className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">Sign in to ReachInbox</h2>
              <p className="text-xs text-slate-500">
                Verified via Google OAuth 2.0 &amp; JWT session
              </p>
            </div>
          </div>

          {!isGoogleConfigured && (
            <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
              <p className="font-semibold">Google Client ID not configured</p>
              <p className="mt-1">
                Set <code className="font-mono font-semibold">VITE_GOOGLE_CLIENT_ID</code> in{' '}
                <code className="font-mono">frontend/.env</code> and{' '}
                <code className="font-mono font-semibold">GOOGLE_CLIENT_ID</code> in{' '}
                <code className="font-mono">backend/.env</code>.
              </p>
            </div>
          )}

          {error && (
            <div className="mb-5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-700">
              {error}
            </div>
          )}

          <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-50/70 p-6">
            {isSigningIn ? (
              <p className="text-sm font-medium text-slate-600">
                Verifying Google session...
              </p>
            ) : (
              <GoogleLogin
                onSuccess={handleSuccess}
                onError={() => setError('Google Sign-In popup failed or was cancelled.')}
                theme="outline"
                size="large"
                shape="rectangular"
                width="300"
              />
            )}
          </div>

          <div className="mt-6 flex items-center justify-center gap-1.5 text-xs text-slate-400">
            <Lock className="h-3.5 w-3.5" />
            <span>Tokens verified server-side with google-auth-library</span>
          </div>
        </div>
      </div>
    </div>
  );
};
