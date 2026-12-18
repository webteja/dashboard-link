import React, { useState } from 'react';
import { Camera, KeyRound, Lock, Shield, ShieldCheck } from 'lucide-react';
import {
  type AppearanceMode,
  type IrisSettings,
  type SimulatedTab,
  type VerificationCapture,
  PROTECTED_DOMAINS,
} from '../lib/irisEngine';

interface DashboardSettingsViewProps {
  settings: IrisSettings;
  tabs: SimulatedTab[];
  captures: VerificationCapture[];
  hasMasterPassword: boolean;
  dashboardUnlocked: boolean;
  firebaseConnected: boolean;
  firebaseUserEmail: string | null;
  onUnlockDashboard: (password: string) => Promise<{ ok: boolean; error?: string }>;
  onLockDashboard: () => void;
  onSaveSettings: (next: IrisSettings) => Promise<void>;
  onChangeMasterPassword: (current: string, nextPwd: string) => Promise<{ ok: boolean; error?: string }>;
  onLockAll: () => void;
  onLockSingleTab: (tabId: string) => void;
  onTestCameraConsent: () => Promise<{ ok: boolean; message: string }>;
}

const TIMEOUT_OPTIONS: Array<{ value: IrisSettings['inactivityTimeoutSec']; label: string }> = [
  { value: 30, label: '30 seconds' },
  { value: 60, label: '1 minute' },
  { value: 300, label: '5 minutes' },
  { value: 900, label: '15 minutes' },
];

export const DashboardSettingsView: React.FC<DashboardSettingsViewProps> = ({
  settings,
  tabs,
  captures,
  hasMasterPassword,
  dashboardUnlocked,
  firebaseConnected,
  firebaseUserEmail,
  onUnlockDashboard,
  onLockDashboard,
  onSaveSettings,
  onChangeMasterPassword,
  onLockAll,
  onLockSingleTab,
  onTestCameraConsent,
}) => {
  const [gatePwd, setGatePwd] = useState('');
  const [gateError, setGateError] = useState<string | null>(null);
  const [currPwd, setCurrPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [pwdStatus, setPwdStatus] = useState<string | null>(null);
  const [cameraStatus, setCameraStatus] = useState<string | null>(null);
  const [savingNote, setSavingNote] = useState<string | null>(null);

  const isAuthorized = !hasMasterPassword || dashboardUnlocked;

  const handleGateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setGateError(null);
    const res = await onUnlockDashboard(gatePwd);
    if (!res.ok) {
      setGateError(res.error || 'Incorrect master password.');
      return;
    }
    setGatePwd('');
  };

  const updatePolicy = async (patch: Partial<IrisSettings>) => {
    const next = { ...settings, ...patch };
    await onSaveSettings(next);
    setSavingNote('Policy saved');
    setTimeout(() => setSavingNote(null), 1800);
  };

  const handlePwdChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdStatus(null);
    if (newPwd.length < 8) {
      setPwdStatus('New master password must be at least 8 characters.');
      return;
    }
    if (newPwd !== confirmPwd) {
      setPwdStatus('New password and confirmation do not match.');
      return;
    }
    const res = await onChangeMasterPassword(currPwd, newPwd);
    if (res.ok) {
      setCurrPwd('');
      setNewPwd('');
      setConfirmPwd('');
      setPwdStatus('Master password updated with fresh PBKDF2-SHA256 salt.');
    } else {
      setPwdStatus(res.error || 'Password update failed.');
    }
  };

  if (!isAuthorized) {
    return (
      <div className="max-w-md mx-auto my-8 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/80 liquid-glass p-8 space-y-5">
        <div className="flex items-center gap-3">
          <div className="h-11 w-11 rounded-2xl border border-slate-200 dark:border-slate-700 flex items-center justify-center">
            <KeyRound className="h-5 w-5 text-slate-900 dark:text-white" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Verify Master Password
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Security-sensitive controls require owner verification.
            </p>
          </div>
        </div>
        <form onSubmit={handleGateSubmit} className="space-y-4">
          <input
            type="password"
            value={gatePwd}
            onChange={(e) => setGatePwd(e.target.value)}
            placeholder="Enter master password"
            required
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
          />
          {gateError && <p className="text-xs font-medium text-red-600 dark:text-red-400">{gateError}</p>}
          <button
            type="submit"
            className="w-full min-h-[42px] rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-sm font-semibold cursor-pointer"
          >
            Unlock Security Settings
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Status & Quick Lock Bar */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Protection Status</p>
            <p className="text-base font-bold text-slate-900 dark:text-white mt-0.5">
              {settings.protectionEnabled ? 'Active' : 'Paused'}
            </p>
          </div>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.protectionEnabled}
              onChange={(e) => updatePolicy({ protectionEnabled: e.target.checked })}
              className="h-4 w-4 accent-slate-900 dark:accent-white"
            />
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Enabled</span>
          </label>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Firebase Sync</p>
            <p className="text-base font-bold text-slate-900 dark:text-white mt-0.5">
              {firebaseConnected ? 'Connected' : 'Local Offline Mode'}
            </p>
            {firebaseUserEmail && (
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-[180px]">
                {firebaseUserEmail}
              </p>
            )}
          </div>
          <ShieldCheck className={`h-5 w-5 ${firebaseConnected ? 'text-emerald-600' : 'text-slate-400'}`} />
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex items-center justify-between gap-3">
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Active Tabs</p>
            <p className="text-base font-bold text-slate-900 dark:text-white mt-0.5 tabular-nums">
              {tabs.filter((t) => settings.protectedDomains.includes(t.domain)).length} Protected
            </p>
          </div>
          <div className="flex items-center gap-2">
            {hasMasterPassword && (
              <button
                type="button"
                onClick={onLockDashboard}
                className="rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
              >
                Re-Lock Settings
              </button>
            )}
            <button
              type="button"
              onClick={onLockAll}
              className="rounded-xl bg-slate-900 dark:bg-white px-3.5 py-2 text-xs font-semibold text-white dark:text-slate-950 cursor-pointer whitespace-nowrap"
            >
              Lock All
            </button>
          </div>
        </div>
      </div>

      {/* Protected Websites & Active Tabs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Protected Google Websites (8)
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400">All subpages &amp; accounts</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {PROTECTED_DOMAINS.map((domain) => (
              <div
                key={domain}
                className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2 text-xs font-mono text-slate-700 dark:text-slate-300"
              >
                <Shield className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                <span>{domain}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Active Protected Tabs
            </h3>
            {savingNote && <span className="text-xs text-emerald-600 dark:text-emerald-400">{savingNote}</span>}
          </div>
          <div className="space-y-2">
            {tabs.filter((t) => settings.protectedDomains.includes(t.domain)).length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No protected tabs open in the simulator.
              </p>
            ) : (
              tabs
                .filter((t) => settings.protectedDomains.includes(t.domain))
                .map((tab) => (
                  <div
                    key={tab.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 dark:text-white truncate">
                        {tab.domain} · {tab.accountHint}
                      </p>
                      <p className="text-slate-500 dark:text-slate-400">
                        Status: {tab.locked ? 'Locked' : 'Unlocked'}
                      </p>
                    </div>
                    {!tab.locked && (
                      <button
                        type="button"
                        onClick={() => onLockSingleTab(tab.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                      >
                        <Lock className="h-3 w-3" />
                        Lock Tab
                      </button>
                    )}
                  </div>
                ))
            )}
          </div>
        </section>
      </div>

      {/* Locking Behavior, Timers & Appearance */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-6">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
          Automatic Locking, Inactivity Timer &amp; Appearance
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="flex items-start gap-3 rounded-xl border border-slate-200 dark:border-slate-800 p-4 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.autoLockTabSwitch}
              onChange={(e) => updatePolicy({ autoLockTabSwitch: e.target.checked })}
              className="mt-0.5 h-4 w-4 accent-slate-900 dark:accent-white"
            />
            <div>
              <span className="block text-sm font-semibold text-slate-900 dark:text-white">
                Auto-Lock When Leaving Tab
              </span>
              <span className="block text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Requires password authentication again whenever returning to a protected tab.
              </span>
            </div>
          </label>

          <label className="flex items-start gap-3 rounded-xl border border-slate-200 dark:border-slate-800 p-4 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.autoLockWindowBlur}
              onChange={(e) => updatePolicy({ autoLockWindowBlur: e.target.checked })}
              className="mt-0.5 h-4 w-4 accent-slate-900 dark:accent-white"
            />
            <div>
              <span className="block text-sm font-semibold text-slate-900 dark:text-white">
                Auto-Lock When Chrome Loses Focus
              </span>
              <span className="block text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Immediately locks all unlocked Google tabs when switching applications.
              </span>
            </div>
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-6 pt-2">
          <div className="space-y-2">
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Inactivity Timeout
            </span>
            <div className="inline-flex flex-wrap gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              {TIMEOUT_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => updatePolicy({ inactivityTimeoutSec: opt.value })}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    settings.inactivityTimeoutSec === opt.value
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Appearance Mode
            </span>
            <div className="inline-flex gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              {(['light', 'dark', 'system'] as AppearanceMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => updatePolicy({ appearance: mode })}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize transition-colors cursor-pointer whitespace-nowrap ${
                    settings.appearance === mode
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Optional Consent-Based Camera Verification */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Camera className="h-5 w-5 text-slate-700 dark:text-slate-300 mt-0.5 shrink-0" />
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Optional Consent-Based Camera Verification
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-2xl">
                When explicitly enabled, Iris requests browser camera permission and captures a verification photo whenever a protected tab is opened, logging the login time and exact link accessed into Firebase Storage &amp; Firestore.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.cameraConsentEnabled}
                onChange={(e) => updatePolicy({ cameraConsentEnabled: e.target.checked })}
                className="h-4 w-4 accent-slate-900 dark:accent-white"
              />
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                I Consent &amp; Enable
              </span>
            </label>
            <button
              type="button"
              onClick={async () => {
                const res = await onTestCameraConsent();
                setCameraStatus(res.message);
              }}
              className="rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              Test Camera Permission
            </button>
          </div>
        </div>
        {cameraStatus && (
          <p className="text-xs text-slate-600 dark:text-slate-300">{cameraStatus}</p>
        )}
      </section>

      {/* Change Master Password */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
          Change Master Password
        </h3>
        {!hasMasterPassword ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Open any protected tab in the Tab Simulator to create your initial Master Password first.
          </p>
        ) : (
          <form onSubmit={handlePwdChange} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input
              type="password"
              value={currPwd}
              onChange={(e) => setCurrPwd(e.target.value)}
              placeholder="Current master password"
              required
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2 text-sm text-slate-900 dark:text-white"
            />
            <input
              type="password"
              value={newPwd}
              onChange={(e) => setNewPwd(e.target.value)}
              placeholder="New password (min 8 chars)"
              minLength={8}
              required
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2 text-sm text-slate-900 dark:text-white"
            />
            <input
              type="password"
              value={confirmPwd}
              onChange={(e) => setConfirmPwd(e.target.value)}
              placeholder="Confirm new password"
              minLength={8}
              required
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2 text-sm text-slate-900 dark:text-white"
            />
            <button
              type="submit"
              className="rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              Update Password
            </button>
          </form>
        )}
        {pwdStatus && <p className="text-xs text-slate-600 dark:text-slate-300">{pwdStatus}</p>}
      </section>

      {/* Recent Access Captures on Dashboard */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Recent Access Captures (Photo · Login Time · Accessed Link)
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {captures.length} recorded
          </span>
        </div>
        {captures.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            No camera captures yet. Enable consent above and open any protected tab in the Tab Simulator.
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {captures.slice(0, 6).map((cap) => (
              <div
                key={cap.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-slate-50 dark:bg-slate-950"
              >
                {cap.downloadUrl || cap.previewDataUrl ? (
                  <img
                    src={cap.downloadUrl || cap.previewDataUrl}
                    alt={`Capture for ${cap.domain}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-36 object-cover"
                  />
                ) : (
                  <div className="w-full h-36 flex items-center justify-center text-xs text-slate-400">
                    Stored in Firebase Storage
                  </div>
                )}
                <div className="p-3 space-y-1 text-xs">
                  <p className="font-semibold text-slate-900 dark:text-white">
                    {cap.domain} · {cap.triggerEvent}
                  </p>
                  <p className="text-slate-500 dark:text-slate-400 tabular-nums">
                    Login Time: {new Date(cap.createdAtMs).toLocaleString()}
                  </p>
                  <p className="font-mono text-[11px] text-slate-600 dark:text-slate-300 break-all line-clamp-2">
                    Link: {cap.targetUrl || cap.domain}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
