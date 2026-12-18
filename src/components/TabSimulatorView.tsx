import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Copy,
  ExternalLink,
  Lock,
  MonitorOff,
  Plus,
  RotateCcw,
  RotateCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  type IrisSettings,
  type SimulatedTab,
  isUrlProtected,
} from '../lib/irisEngine';
import { LiquidLockScreen } from './LiquidLockScreen';

interface TabSimulatorViewProps {
  tabs: SimulatedTab[];
  activeTabId: string;
  settings: IrisSettings;
  hasMasterPassword: boolean;
  lockoutRemainingSec: number;
  failedAttempts: number;
  inactivitySecondsLeft: number | null;
  isDark: boolean;
  onToggleTheme: () => void;
  onSelectTab: (tabId: string) => void;
  onOpenUrl: (url: string, label: string) => void;
  onDuplicateTab: (tabId: string) => void;
  onCloseTab: (tabId: string) => void;
  onRefreshTab: (tabId: string) => void;
  onNavigateHistory: (tabId: string, delta: -1 | 1) => void;
  onLockAll: (reason: 'MANUAL_LOCK_ALL' | 'AUTO_LOCK_WINDOW_BLUR') => void;
  onSimulateRestart: () => void;
  onCreatePassword: (password: string) => Promise<{ ok: boolean; error?: string }>;
  onVerifyUnlock: (tabId: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  onSaveCapturedPhoto: (
    dataUrl: string,
    triggerEvent: string,
    domain: string,
    targetUrl: string
  ) => Promise<void> | void;
  onRecordActivity: () => void;
}

const SCENARIO_PRESETS = [
  {
    label: 'Gmail Message (Account #1)',
    url: 'https://mail.google.com/mail/u/1/#inbox/FMfcgzQXKWhqLZpV',
  },
  {
    label: 'Shared Google Photos',
    url: 'https://photos.google.com/share/AF1QipN9x8PrivateAlbum?key=r49x',
  },
  {
    label: 'Shared Drive File',
    url: 'https://drive.google.com/file/d/1A2B3C4D5E/view?usp=sharing',
  },
  {
    label: 'Google Docs Draft',
    url: 'https://docs.google.com/document/d/1X2Y3Z_Confidential/edit?authuser=2',
  },
  {
    label: 'Google Sheets Ledger',
    url: 'https://sheets.google.com/spreadsheets/d/9P8Q7R_Finance/edit',
  },
  {
    label: 'Google Slides Deck',
    url: 'https://slides.google.com/presentation/d/4M5N6O_Board/edit',
  },
  {
    label: 'Account Switcher',
    url: 'https://accounts.google.com/AccountChooser?continue=https://mail.google.com',
  },
  {
    label: 'My Account Security',
    url: 'https://myaccount.google.com/security',
  },
  {
    label: 'Unrelated Search (Unblocked)',
    url: 'https://www.google.com/search?q=weather+forecast',
  },
];

export const TabSimulatorView: React.FC<TabSimulatorViewProps> = ({
  tabs,
  activeTabId,
  settings,
  hasMasterPassword,
  lockoutRemainingSec,
  failedAttempts,
  inactivitySecondsLeft,
  isDark,
  onToggleTheme,
  onSelectTab,
  onOpenUrl,
  onDuplicateTab,
  onCloseTab,
  onRefreshTab,
  onNavigateHistory,
  onLockAll,
  onSimulateRestart,
  onCreatePassword,
  onVerifyUnlock,
  onSaveCapturedPhoto,
  onRecordActivity,
}) => {
  const activeTab = tabs.find((t) => t.id === activeTabId) || tabs[0];
  const [addressInput, setAddressInput] = useState(activeTab?.url || '');

  React.useEffect(() => {
    if (activeTab) setAddressInput(activeTab.url);
  }, [activeTab?.id, activeTab?.url]);

  const handleAddressSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = addressInput.trim();
    if (!trimmed) return;
    const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    onOpenUrl(normalized, 'Direct URL');
  };

  const activeProtected = activeTab
    ? settings.protectionEnabled && isUrlProtected(activeTab.url, settings.protectedDomains)
    : false;

  return (
    <div className="space-y-6" onMouseMove={onRecordActivity} onKeyDown={onRecordActivity}>
      {/* Scenario Launcher Strip */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/70 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Access Scenario Launcher
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Open bookmarks, shared links, multi-account URLs, or normal search tabs to verify protection live.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onLockAll('AUTO_LOCK_WINDOW_BLUR')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              <MonitorOff className="h-3.5 w-3.5" />
              Simulate Focus Loss
            </button>
            <button
              type="button"
              onClick={onSimulateRestart}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Simulate Restart
            </button>
            <button
              type="button"
              onClick={() => onLockAll('MANUAL_LOCK_ALL')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-white px-3 py-1.5 text-xs font-semibold text-white dark:text-slate-950 hover:opacity-90 cursor-pointer whitespace-nowrap"
            >
              <Lock className="h-3.5 w-3.5" />
              Lock All (Alt+Shift+L)
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {SCENARIO_PRESETS.map((preset) => (
            <button
              key={preset.url}
              type="button"
              onClick={() => onOpenUrl(preset.url, preset.label)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:border-slate-400 dark:hover:border-slate-600 transition-colors cursor-pointer whitespace-nowrap"
            >
              <ExternalLink className="h-3 w-3 text-slate-400" />
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      {/* Simulated Chrome Window Frame */}
      <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-slate-100/90 dark:bg-slate-900/90 overflow-hidden">
        {/* Browser Tab Strip */}
        <div className="flex items-center gap-1.5 px-3 pt-2.5 border-b border-slate-200 dark:border-slate-800 overflow-x-auto">
          {tabs.map((tab) => {
            const isActive = tab.id === activeTab?.id;
            const tabProtected = settings.protectionEnabled && isUrlProtected(tab.url, settings.protectedDomains);
            return (
              <div
                key={tab.id}
                onClick={() => onSelectTab(tab.id)}
                role="tab"
                aria-selected={isActive}
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') onSelectTab(tab.id);
                }}
                className={`group flex items-center gap-2 rounded-t-xl px-3 py-2 text-xs font-medium min-w-[160px] max-w-[220px] cursor-pointer transition-colors ${
                  isActive
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white border-t border-x border-slate-200 dark:border-slate-800'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-white/60 dark:hover:bg-slate-800/60'
                }`}
              >
                {tabProtected ? (
                  <Lock className={`h-3.5 w-3.5 shrink-0 ${tab.locked ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}`} />
                ) : (
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                )}
                <span className="truncate flex-1">{tab.domain}</span>
                {tabs.length > 1 && (
                  <button
                    type="button"
                    aria-label={`Close ${tab.domain}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onCloseTab(tab.id);
                    }}
                    className="opacity-60 hover:opacity-100 p-0.5 rounded cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            );
          })}
          <button
            type="button"
            onClick={() => onOpenUrl('https://mail.google.com/mail/u/0/#inbox', 'New Protected Tab')}
            aria-label="Open new tab"
            className="p-2 rounded-lg text-slate-600 dark:text-slate-400 hover:bg-white/70 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>

        {/* Browser Navigation Bar */}
        {activeTab && (
          <div className="flex flex-wrap items-center gap-2 px-3 py-2.5 bg-white dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Back"
                disabled={activeTab.historyIndex <= 0}
                onClick={() => onNavigateHistory(activeTab.id, -1)}
                className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-900 disabled:opacity-35 cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Forward"
                disabled={activeTab.historyIndex >= activeTab.history.length - 1}
                onClick={() => onNavigateHistory(activeTab.id, 1)}
                className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-900 disabled:opacity-35 cursor-pointer"
              >
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Refresh tab"
                onClick={() => onRefreshTab(activeTab.id)}
                className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-900 cursor-pointer"
              >
                <RotateCw className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleAddressSubmit} className="flex-1 min-w-[240px]">
              <input
                type="text"
                value={addressInput}
                onChange={(e) => setAddressInput(e.target.value)}
                aria-label="Simulated browser address bar"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3.5 py-1.5 text-xs font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-600"
              />
            </form>

            <button
              type="button"
              onClick={() => onDuplicateTab(activeTab.id)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900 cursor-pointer whitespace-nowrap"
            >
              <Copy className="h-3.5 w-3.5" />
              Duplicate Tab
            </button>
          </div>
        )}

        {/* Viewport Content */}
        {activeTab && (
          <div className="p-4 bg-slate-50 dark:bg-slate-950">
            {activeProtected && activeTab.locked ? (
              <LiquidLockScreen
                domain={activeTab.domain}
                accountHint={activeTab.accountHint}
                targetUrl={activeTab.url}
                hasMasterPassword={hasMasterPassword}
                lockoutRemainingSec={lockoutRemainingSec}
                failedAttempts={failedAttempts}
                cameraConsentEnabled={settings.cameraConsentEnabled}
                isDark={isDark}
                onToggleTheme={onToggleTheme}
                onCreatePassword={onCreatePassword}
                onVerifyUnlock={(pwd) => onVerifyUnlock(activeTab.id, pwd)}
                onSaveCapturedPhoto={onSaveCapturedPhoto}
              />
            ) : (
              <div className="min-h-[420px] rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 flex flex-col justify-between gap-6">
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
                    <div>
                      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        {activeProtected ? 'Unlocked Google Service Session' : 'Unprotected Standard Website'}
                      </p>
                      <h3 className="text-xl font-bold text-slate-900 dark:text-white mt-0.5">
                        {activeTab.domain}
                      </h3>
                    </div>
                    <div className="flex items-center gap-3 text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                      <span>Account: {activeTab.accountHint}</span>
                      {activeProtected && inactivitySecondsLeft !== null && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">
                            Auto-lock in {inactivitySecondsLeft}s
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
                    {activeProtected
                      ? 'Authentication succeeded. In the live Chrome extension, the originally requested Google page renders here while Iris monitors tab switches, window focus changes, inactivity timeouts, and Alt+Shift+L.'
                      : 'This domain is not in the protected Google list, so Iris leaves normal Chrome browsing completely uninterrupted.'}
                  </p>

                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4 text-xs font-mono text-slate-700 dark:text-slate-300 break-all">
                    Target URL: {activeTab.url}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  <span>
                    Scenario: {activeTab.scenarioLabel}
                  </span>
                  {activeProtected && (
                    <button
                      type="button"
                      onClick={() => onRefreshTab(activeTab.id)}
                      className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Test Refresh Re-Lock
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
