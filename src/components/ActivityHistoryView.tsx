import React, { useMemo, useState } from 'react';
import {
  Camera,
  Check,
  Cloud,
  CloudOff,
  Copy,
  Download,
  ExternalLink,
  Laptop,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import type {
  IrisSettings,
  SecurityEvent,
  VerificationCapture,
} from '../lib/irisEngine';

interface ActivityHistoryViewProps {
  events: SecurityEvent[];
  captures: VerificationCapture[];
  settings: IrisSettings;
  firebaseUserEmail: string | null;
  firebaseReachable: boolean;
  syncing: boolean;
  extensionDetected: boolean;
  extensionPairedEmail: string | null;
  pairingStatus: string | null;
  pairingCode: string | null;
  onSignInGoogle: () => Promise<void>;
  onSignOutGoogle: () => Promise<void>;
  onRefreshFromFirebase: () => Promise<void>;
  onSyncNow: () => Promise<void>;
  onPairExtension: () => Promise<void>;
  onDownloadExtensionZip: () => Promise<void>;
  onDeleteEvent: (eventId: string) => Promise<void>;
  onPurgeEvents: () => Promise<void>;
  onChangeRetention: (days: 7 | 30 | 90) => Promise<void>;
  onDeleteCapture: (capture: VerificationCapture) => Promise<void>;
}

export const ActivityHistoryView: React.FC<ActivityHistoryViewProps> = ({
  events,
  captures,
  settings,
  firebaseUserEmail,
  firebaseReachable,
  syncing,
  extensionDetected,
  extensionPairedEmail,
  pairingStatus,
  pairingCode,
  onSignInGoogle,
  onSignOutGoogle,
  onRefreshFromFirebase,
  onSyncNow,
  onPairExtension,
  onDownloadExtensionZip,
  onDeleteEvent,
  onPurgeEvents,
  onChangeRetention,
  onDeleteCapture,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('ALL');
  const [sourceFilter, setSourceFilter] = useState<string>('ALL');
  const [copiedCode, setCopiedCode] = useState(false);
  const [inspectedCapture, setInspectedCapture] = useState<VerificationCapture | null>(null);

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return events.filter((evt) => {
      if (typeFilter !== 'ALL' && evt.eventType !== typeFilter) return false;
      if (sourceFilter !== 'ALL' && evt.source !== sourceFilter) return false;
      if (!q) return true;
      return (
        evt.domain.toLowerCase().includes(q) ||
        evt.eventType.toLowerCase().includes(q) ||
        (evt.targetUrl || '').toLowerCase().includes(q) ||
        (evt.accountHint || '').toLowerCase().includes(q)
      );
    });
  }, [events, searchQuery, typeFilter, sourceFilter]);

  const pendingCount = events.filter((e) => !e.synced).length;
  const alertCount = events.filter(
    (e) => e.eventType === 'AUTH_FAILURE' || e.eventType === 'LOCKOUT_TRIGGERED'
  ).length;
  const extensionEventsCount = events.filter((e) => e.source === 'extension').length;

  const getCaptureSrc = (cap: VerificationCapture) =>
    cap.downloadUrl || cap.thumbnailDataUrl || cap.previewDataUrl || '';

  const handleCopyPairingCode = async () => {
    if (!pairingCode) return;
    try {
      await navigator.clipboard.writeText(pairingCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2200);
    } catch {
      // Clipboard fallback ignored
    }
  };

  return (
    <div className="space-y-6">
      {/* Firebase Auth, Live Retrieval & Laptop Extension Pairing Card */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="h-11 w-11 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-center shrink-0">
              {firebaseUserEmail ? (
                <Cloud className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <CloudOff className="h-5 w-5 text-slate-400" />
              )}
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {firebaseUserEmail
                  ? `Iris Remote App Dashboard · ${firebaseUserEmail}`
                  : 'Connect Google Account to Retrieve Firebase Data'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                {firebaseReachable ? 'Firestore & Firebase Storage live' : 'Offline mode active'} ·{' '}
                {pendingCount} local event(s) queued · Local laptop dashboard disabled for security
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {firebaseUserEmail ? (
              <>
                <button
                  type="button"
                  onClick={onRefreshFromFirebase}
                  disabled={syncing}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-white px-3.5 py-2 text-xs font-semibold text-white dark:text-slate-950 hover:opacity-90 cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
                  Retrieve from Firebase
                </button>
                {pendingCount > 0 && (
                  <button
                    type="button"
                    onClick={onSyncNow}
                    disabled={syncing}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                  >
                    Push {pendingCount} Queued
                  </button>
                )}
                <button
                  type="button"
                  onClick={onSignOutGoogle}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                >
                  Sign Out
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={onSignInGoogle}
                className="rounded-xl bg-slate-900 dark:bg-white px-4 py-2.5 text-xs font-semibold text-white dark:text-slate-950 hover:opacity-90 cursor-pointer whitespace-nowrap"
              >
                Sign In with Google &amp; Load Vault
              </button>
            )}
          </div>
        </div>

        {/* Laptop Extension Pairing Bar */}
        {firebaseUserEmail && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <Laptop className="h-4 w-4 text-slate-600 dark:text-slate-300 mt-0.5 shrink-0" />
              <div className="min-w-0 text-xs">
                <p className="font-semibold text-slate-900 dark:text-white">
                  Laptop Chrome Extension Sync{' '}
                  {extensionDetected
                    ? extensionPairedEmail
                      ? `(Detected & Paired as ${extensionPairedEmail})`
                      : '(Extension Detected in This Browser)'
                    : '(Copy Pairing Code for Laptop Extension)'}
                </p>
                <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                  Pair your laptop extension so every lock log, accessed URL, and silent camera capture uploads directly here—even if the laptop dashboard is uninstalled.
                </p>
                {pairingStatus && (
                  <p className="text-emerald-600 dark:text-emerald-400 font-medium mt-1">
                    {pairingStatus}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onPairExtension}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-white px-3.5 py-2 text-xs font-semibold text-white dark:text-slate-950 hover:opacity-90 cursor-pointer whitespace-nowrap"
              >
                <Laptop className="h-3.5 w-3.5" />
                {extensionDetected ? 'Pair Laptop Extension Now' : 'Generate Pairing Code'}
              </button>
              {pairingCode && (
                <button
                  type="button"
                  onClick={handleCopyPairingCode}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                >
                  {copiedCode ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedCode ? 'Copied Code' : 'Copy Pairing Code'}
                </button>
              )}
              <button
                type="button"
                onClick={onDownloadExtensionZip}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                Extension ZIP
              </button>
            </div>
          </div>
        )}
      </section>

      {/* KPI Metrics Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 tabular-nums">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Stored Security Logs</p>
          <p className="text-2xl font-bold text-slate-900 dark:text-white mt-1">{events.length}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Captured Photos</p>
          <p className="text-2xl font-bold text-slate-900 dark:text-white mt-1">{captures.length}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Failed Attempts &amp; Lockouts</p>
          <p className="text-2xl font-bold text-slate-900 dark:text-white mt-1">{alertCount}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Laptop Extension Events</p>
          <p className="text-2xl font-bold text-slate-900 dark:text-white mt-1">
            {extensionEventsCount}
          </p>
        </div>
      </div>

      {/* Captured Photos Retrieved from Firebase */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Camera className="h-4 w-4 text-slate-500" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Captured Access Photos ({captures.length})
            </h3>
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Photo · Login Time · Exact Accessed Link
          </span>
        </div>

        {captures.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {firebaseUserEmail
              ? 'No captured photos stored in Firebase yet. Open a protected link in the paired laptop extension or Tab Simulator.'
              : 'Sign in with Google above to retrieve captured access photos stored in Firebase.'}
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {captures.map((cap) => {
              const imgSrc = getCaptureSrc(cap);
              return (
                <div
                  key={cap.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-slate-50 dark:bg-slate-950 flex flex-col"
                >
                  {imgSrc ? (
                    <button
                      type="button"
                      onClick={() => setInspectedCapture(cap)}
                      className="block w-full text-left cursor-pointer focus:outline-none"
                    >
                      <img
                        src={imgSrc}
                        alt={`Access capture for ${cap.domain}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-44 object-cover hover:opacity-95 transition-opacity"
                      />
                    </button>
                  ) : (
                    <div className="w-full h-44 flex items-center justify-center text-xs text-slate-400">
                      Stored in {cap.storagePath}
                    </div>
                  )}
                  <div className="p-3.5 flex-1 flex flex-col justify-between gap-3 text-xs">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-semibold text-slate-900 dark:text-white truncate">
                          {cap.domain} · {cap.triggerEvent}
                        </p>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                          {cap.source === 'extension' ? 'Laptop' : 'App'}
                        </span>
                      </div>
                      <p className="text-slate-500 dark:text-slate-400 tabular-nums">
                        Login Time: {new Date(cap.createdAtMs).toLocaleString()}
                      </p>
                      <p
                        className="font-mono text-[11px] text-slate-600 dark:text-slate-300 break-all line-clamp-2"
                        title={cap.targetUrl || cap.domain}
                      >
                        {cap.targetUrl || 'Protected Google session'}
                      </p>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800">
                      {imgSrc ? (
                        <a
                          href={imgSrc}
                          download={`iris-${cap.domain}-${cap.createdAtMs}.jpg`}
                          className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300 hover:underline font-medium"
                        >
                          <Download className="h-3 w-3" />
                          Save Photo
                        </a>
                      ) : (
                        <span />
                      )}
                      <button
                        type="button"
                        onClick={() => onDeleteCapture(cap)}
                        className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Retrieved Security & Access Logs Table */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-slate-500" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Security &amp; Access Logs ({filteredEvents.length})
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-1.5 bg-slate-50 dark:bg-slate-950">
              <Search className="h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search link, domain, event..."
                className="bg-transparent text-xs text-slate-900 dark:text-white focus:outline-none w-44"
              />
            </div>

            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              aria-label="Filter by source"
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-800 dark:text-slate-200"
            >
              <option value="ALL">All Sources</option>
              <option value="extension">Laptop Extension</option>
              <option value="web_simulator">Web App</option>
            </select>

            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              aria-label="Filter by event type"
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-800 dark:text-slate-200"
            >
              <option value="ALL">All Events</option>
              <option value="ACCESS_ATTEMPT">Access Attempt</option>
              <option value="AUTH_SUCCESS">Auth Success</option>
              <option value="AUTH_FAILURE">Auth Failure</option>
              <option value="LOCKOUT_TRIGGERED">Lockout Triggered</option>
              <option value="AUTO_LOCK_TAB_SWITCH">Auto-Lock Tab Switch</option>
              <option value="AUTO_LOCK_WINDOW_BLUR">Auto-Lock Window Blur</option>
              <option value="AUTO_LOCK_INACTIVITY">Auto-Lock Inactivity</option>
              <option value="MANUAL_LOCK_ALL">Manual Lock</option>
              <option value="PASSWORD_CHANGED">Password Changed</option>
              <option value="SETTINGS_UPDATED">Settings Updated</option>
            </select>

            <select
              value={settings.retentionDays}
              onChange={(e) => onChangeRetention(Number(e.target.value) as 7 | 30 | 90)}
              aria-label="Retention policy"
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-800 dark:text-slate-200"
            >
              <option value={7}>Retain 7 days</option>
              <option value={30}>Retain 30 days</option>
              <option value={90}>Retain 90 days</option>
            </select>

            <button
              type="button"
              onClick={onPurgeEvents}
              className="inline-flex items-center gap-1 rounded-xl border border-red-200 dark:border-red-900/50 px-3 py-1.5 text-xs font-semibold text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Purge All
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 pr-4 font-semibold">Login / Access Time</th>
                <th className="py-2.5 pr-4 font-semibold">Event</th>
                <th className="py-2.5 pr-4 font-semibold">Domain</th>
                <th className="py-2.5 pr-4 font-semibold">Accessed Link</th>
                <th className="py-2.5 pr-4 font-semibold">Source</th>
                <th className="py-2.5 pr-4 font-semibold text-right">Attempts</th>
                <th className="py-2.5 pr-4 font-semibold">Sync</th>
                <th className="py-2.5 text-right font-semibold">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 tabular-nums">
              {filteredEvents.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-500 dark:text-slate-400">
                    No matching security events recorded yet. Pair your Chrome extension or test via the Tab Simulator.
                  </td>
                </tr>
              ) : (
                filteredEvents.map((evt) => (
                  <tr key={evt.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 pr-4 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {new Date(evt.createdAtMs).toLocaleString()}
                    </td>
                    <td className="py-2.5 pr-4 font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                      {evt.eventType}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-slate-700 dark:text-slate-300">
                      {evt.domain}
                    </td>
                    <td
                      className="py-2.5 pr-4 font-mono text-[11px] text-slate-600 dark:text-slate-400 max-w-[260px] truncate"
                      title={evt.targetUrl || evt.accountHint || ''}
                    >
                      {evt.targetUrl ? (
                        <a
                          href={evt.targetUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 hover:underline"
                        >
                          <span className="truncate max-w-[230px]">{evt.targetUrl}</span>
                          <ExternalLink className="h-3 w-3 shrink-0" />
                        </a>
                      ) : (
                        evt.accountHint || '—'
                      )}
                    </td>
                    <td className="py-2.5 pr-4 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {evt.source === 'extension' ? 'Laptop Extension' : 'Web App'}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono text-slate-700 dark:text-slate-300">
                      {evt.attemptCount}
                    </td>
                    <td className="py-2.5 pr-4 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {evt.synced ? 'Firebase Synced' : 'Local Queue'}
                    </td>
                    <td className="py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => onDeleteEvent(evt.id)}
                        className="text-slate-500 hover:text-red-600 dark:hover:text-red-400 font-medium cursor-pointer"
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Lightbox Inspector Modal */}
      {inspectedCapture && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setInspectedCapture(null)}
        >
          <div
            className="max-w-xl w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
              <div className="text-xs">
                <p className="font-bold text-slate-900 dark:text-white">
                  {inspectedCapture.domain} · {inspectedCapture.triggerEvent}
                </p>
                <p className="text-slate-500 dark:text-slate-400 tabular-nums">
                  {new Date(inspectedCapture.createdAtMs).toLocaleString()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectedCapture(null)}
                aria-label="Close photo preview"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {getCaptureSrc(inspectedCapture) && (
              <img
                src={getCaptureSrc(inspectedCapture)}
                alt={`Full capture for ${inspectedCapture.domain}`}
                referrerPolicy="no-referrer"
                className="w-full max-h-[65vh] object-contain bg-slate-950"
              />
            )}
            <div className="p-4 text-xs space-y-2">
              <p className="font-mono text-slate-600 dark:text-slate-300 break-all">
                Accessed Link: {inspectedCapture.targetUrl || 'Protected Google session'}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
