/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Activity,
  Download,
  FileCheck2,
  Lock,
  Shield,
  SlidersHorizontal,
  SunMoon,
} from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { TabSimulatorView } from './components/TabSimulatorView';
import { DashboardSettingsView } from './components/DashboardSettingsView';
import { ActivityHistoryView } from './components/ActivityHistoryView';
import { VerificationAndDocsView } from './components/VerificationAndDocsView';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import {
  DEFAULT_IRIS_SETTINGS,
  LOCKOUT_DURATION_MS,
  MAX_FAILED_ATTEMPTS,
  STORAGE_KEYS,
  type EventType,
  type IrisSettings,
  type PasswordRecord,
  type SecurityEvent,
  type SimulatedTab,
  type VerificationCapture,
  extractAccountHint,
  extractDomain,
  generateSafeId,
  hashMasterPassword,
  isUrlProtected,
  loadLocalJson,
  saveLocalJson,
  verifyMasterPassword,
} from './lib/irisEngine';
import {
  auth,
  buildExtensionPairingPayload,
  deleteCloudCapture,
  deleteCloudSecurityEvent,
  fetchCloudCaptures,
  fetchCloudSecurityEvents,
  loadCloudSettings,
  pushSecurityEventToCloud,
  saveCloudSettings,
  signInWithGoogleOwner,
  signOutOwner,
  subscribeCloudCaptures,
  subscribeCloudSecurityEvents,
  testFirestoreConnection,
  uploadConsentCaptureToCloud,
} from './lib/firebase';
import { downloadExtensionZip } from './lib/extensionBundle';

type WorkspaceTab = 'activity' | 'simulator' | 'dashboard' | 'verification';

const INITIAL_TABS: SimulatedTab[] = [
  {
    id: 'tab_1',
    url: 'https://mail.google.com/mail/u/0/#inbox',
    domain: 'mail.google.com',
    accountHint: 'u/0',
    title: 'Gmail Inbox',
    locked: true,
    unlockedAt: null,
    history: ['https://mail.google.com/mail/u/0/#inbox'],
    historyIndex: 0,
    scenarioLabel: 'Initial Protected Tab',
  },
  {
    id: 'tab_2',
    url: 'https://drive.google.com/drive/my-drive',
    domain: 'drive.google.com',
    accountHint: 'primary',
    title: 'Google Drive',
    locked: true,
    unlockedAt: null,
    history: ['https://drive.google.com/drive/my-drive'],
    historyIndex: 0,
    scenarioLabel: 'Previously Opened Tab',
  },
];

function IrisConsole() {
  const [activeNav, setActiveNav] = useState<WorkspaceTab>('activity');
  const [settings, setSettings] = useState<IrisSettings>(() => {
    const loaded = loadLocalJson<IrisSettings>(STORAGE_KEYS.SETTINGS, DEFAULT_IRIS_SETTINGS);
    if ((loaded.settingsVersion || 1) < 2) {
      return {
        ...DEFAULT_IRIS_SETTINGS,
        ...loaded,
        cameraConsentEnabled: true,
        settingsVersion: 2,
      };
    }
    return loaded;
  });
  const [passwordRecord, setPasswordRecord] = useState<PasswordRecord | null>(() =>
    loadLocalJson<PasswordRecord | null>(STORAGE_KEYS.PASSWORD, null)
  );
  const [events, setEvents] = useState<SecurityEvent[]>(() =>
    loadLocalJson<SecurityEvent[]>(STORAGE_KEYS.EVENTS, [])
  );
  const [captures, setCaptures] = useState<VerificationCapture[]>(() =>
    loadLocalJson<VerificationCapture[]>(STORAGE_KEYS.CAPTURES, [])
  );
  const [failedAttempts, setFailedAttempts] = useState<number>(() =>
    loadLocalJson<number>(STORAGE_KEYS.FAILED_ATTEMPTS, 0)
  );
  const [lockoutUntil, setLockoutUntil] = useState<number>(() =>
    loadLocalJson<number>(STORAGE_KEYS.LOCKOUT_UNTIL, 0)
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const [tabs, setTabs] = useState<SimulatedTab[]>(INITIAL_TABS);
  const [activeTabId, setActiveTabId] = useState<string>('tab_1');
  const [dashboardUnlocked, setDashboardUnlocked] = useState<boolean>(false);
  const [lastActivityAt, setLastActivityAt] = useState<number>(() => Date.now());

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [firebaseReachable, setFirebaseReachable] = useState<boolean>(true);
  const [syncing, setSyncing] = useState<boolean>(false);

  const [extensionDetected, setExtensionDetected] = useState<boolean>(false);
  const [extensionPairedEmail, setExtensionPairedEmail] = useState<string | null>(null);
  const [pairingStatus, setPairingStatus] = useState<string | null>(null);
  const [pairingCode, setPairingCode] = useState<string | null>(null);

  // Resolve light/dark theme onto <html>
  const [systemDark, setSystemDark] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false
  );

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const listener = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', listener);
    return () => mq.removeEventListener('change', listener);
  }, []);

  const isDark = useMemo(() => {
    if (settings.appearance === 'dark') return true;
    if (settings.appearance === 'light') return false;
    return systemDark;
  }, [settings.appearance, systemDark]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
  }, [isDark]);

  // Persist local state
  useEffect(() => {
    saveLocalJson(STORAGE_KEYS.SETTINGS, settings);
  }, [settings]);

  useEffect(() => {
    saveLocalJson(STORAGE_KEYS.EVENTS, events);
  }, [events]);

  useEffect(() => {
    saveLocalJson(STORAGE_KEYS.CAPTURES, captures);
  }, [captures]);

  useEffect(() => {
    saveLocalJson(STORAGE_KEYS.FAILED_ATTEMPTS, failedAttempts);
  }, [failedAttempts]);

  useEffect(() => {
    saveLocalJson(STORAGE_KEYS.LOCKOUT_UNTIL, lockoutUntil);
  }, [lockoutUntil]);

  // Extension bridge discovery & pairing messages
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window || !event.data || typeof event.data !== 'object') return;
      if (event.data.type === 'IRIS_PONG_EXTENSION' && event.data.installed) {
        setExtensionDetected(true);
        setExtensionPairedEmail(event.data.paired ? event.data.email || 'Connected' : null);
      }
      if (event.data.type === 'IRIS_EXTENSION_PAIRED') {
        setExtensionDetected(true);
        if (event.data.ok) {
          setExtensionPairedEmail(event.data.email || 'Connected');
          setPairingStatus(
            `Laptop extension paired! Synced ${event.data.flushedEvents || 0} queued log(s) and ${
              event.data.flushedCaptures || 0
            } capture(s).`
          );
        }
      }
    };
    window.addEventListener('message', onMessage);
    window.postMessage({ type: 'IRIS_PING_EXTENSION' }, window.location.origin);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const mergeEventsFromCloud = useCallback((cloudEvts: SecurityEvent[]) => {
    setEvents((prev) => {
      const map = new Map<string, SecurityEvent>();
      for (const e of cloudEvts) map.set(e.id, e);
      for (const e of prev) {
        if (!e.synced && !map.has(e.id)) map.set(e.id, e);
      }
      return Array.from(map.values())
        .sort((a, b) => b.createdAtMs - a.createdAtMs)
        .slice(0, 300);
    });
  }, []);

  const mergeCapturesFromCloud = useCallback((cloudCaps: VerificationCapture[]) => {
    setCaptures((prev) => {
      const prevPreviewMap = new Map<string, string>();
      for (const p of prev) {
        if (p.previewDataUrl) prevPreviewMap.set(p.id, p.previewDataUrl);
      }
      const merged: VerificationCapture[] = cloudCaps.map((c) => ({
        ...c,
        previewDataUrl: c.previewDataUrl || prevPreviewMap.get(c.id),
      }));
      const cloudIds = new Set(merged.map((c) => c.id));
      for (const p of prev) {
        if (p.storagePath === 'local-only-preview' && !cloudIds.has(p.id)) {
          merged.push(p);
        }
      }
      return merged.sort((a, b) => b.createdAtMs - a.createdAtMs).slice(0, 40);
    });
  }, []);

  // Firebase connection, auth subscription & real-time onSnapshot listeners
  useEffect(() => {
    let unsubEvents: (() => void) | null = null;
    let unsubCaptures: (() => void) | null = null;

    testFirestoreConnection().then((res) => setFirebaseReachable(res.reachable));
    const unsubAuth = onAuthStateChanged(auth, async (u) => {
      if (unsubEvents) {
        unsubEvents();
        unsubEvents = null;
      }
      if (unsubCaptures) {
        unsubCaptures();
        unsubCaptures = null;
      }

      setUser(u);
      setAuthReady(true);

      if (u) {
        try {
          const cloudCfg = await loadCloudSettings(u.uid);
          if (cloudCfg) setSettings(cloudCfg);
        } catch {
          // Offline fallback
        }

        unsubEvents = subscribeCloudSecurityEvents(u.uid, (cloudEvts) => {
          mergeEventsFromCloud(cloudEvts);
        });
        unsubCaptures = subscribeCloudCaptures(u.uid, (cloudCaps) => {
          mergeCapturesFromCloud(cloudCaps);
        });
      }
    });

    return () => {
      unsubAuth();
      if (unsubEvents) unsubEvents();
      if (unsubCaptures) unsubCaptures();
    };
  }, [mergeCapturesFromCloud, mergeEventsFromCloud]);

  const appendEvent = useCallback(
    async (
      eventType: EventType,
      domain: string,
      extra: {
        accountHint?: string;
        targetUrl?: string;
        attemptCount?: number;
        lockoutDurationSec?: number;
        captureId?: string;
      } = {}
    ) => {
      const evt: SecurityEvent = {
        id: generateSafeId('evt'),
        eventType,
        domain,
        accountHint: extra.accountHint,
        targetUrl: extra.targetUrl?.slice(0, 512),
        attemptCount: extra.attemptCount ?? 0,
        lockoutDurationSec: extra.lockoutDurationSec ?? 0,
        source: 'web_simulator',
        captureId: extra.captureId,
        createdAtMs: Date.now(),
        synced: false,
      };
      setEvents((prev) => [evt, ...prev].slice(0, 300));

      if (authReady && user) {
        try {
          await pushSecurityEventToCloud(user.uid, evt);
          setEvents((prev) =>
            prev.map((item) => (item.id === evt.id ? { ...item, synced: true } : item))
          );
        } catch {
          // Kept in local queue for retry
        }
      }
    },
    [authReady, user]
  );

  // 1-second ticker for lockout countdown & inactivity timeout
  const lockAllProtected = useCallback(
    (reason: 'MANUAL_LOCK_ALL' | 'AUTO_LOCK_WINDOW_BLUR' | 'AUTO_LOCK_INACTIVITY') => {
      let lockedAny = false;
      setTabs((prev) =>
        prev.map((t) => {
          if (settings.protectionEnabled && isUrlProtected(t.url, settings.protectedDomains) && !t.locked) {
            lockedAny = true;
            return { ...t, locked: true, unlockedAt: null };
          }
          return t;
        })
      );
      if (lockedAny || reason === 'MANUAL_LOCK_ALL') {
        appendEvent(reason, 'all-protected-tabs');
      }
    },
    [appendEvent, settings.protectedDomains, settings.protectionEnabled]
  );

  useEffect(() => {
    const timer = setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      if (lockoutUntil > 0 && now >= lockoutUntil) {
        setLockoutUntil(0);
      }
      const hasUnlockedProtected = tabs.some(
        (t) => settings.protectionEnabled && isUrlProtected(t.url, settings.protectedDomains) && !t.locked
      );
      if (hasUnlockedProtected) {
        const elapsed = now - lastActivityAt;
        if (elapsed >= settings.inactivityTimeoutSec * 1000) {
          lockAllProtected('AUTO_LOCK_INACTIVITY');
        }
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [lastActivityAt, lockAllProtected, lockoutUntil, settings.inactivityTimeoutSec, settings.protectedDomains, settings.protectionEnabled, tabs]);

  // Quick lock shortcut Alt + Shift + L
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.shiftKey && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        lockAllProtected('MANUAL_LOCK_ALL');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lockAllProtected]);

  // Window blur auto-lock when enabled
  const blurLockRef = useRef(settings.autoLockWindowBlur);
  blurLockRef.current = settings.autoLockWindowBlur;
  useEffect(() => {
    const onBlur = () => {
      if (blurLockRef.current) {
        lockAllProtected('AUTO_LOCK_WINDOW_BLUR');
      }
    };
    window.addEventListener('blur', onBlur);
    return () => window.removeEventListener('blur', onBlur);
  }, [lockAllProtected]);

  const lockoutRemainingSec = lockoutUntil > nowMs ? Math.ceil((lockoutUntil - nowMs) / 1000) : 0;

  const activeTab = tabs.find((t) => t.id === activeTabId) || tabs[0];
  const inactivitySecondsLeft = useMemo(() => {
    if (!activeTab || activeTab.locked || !isUrlProtected(activeTab.url, settings.protectedDomains)) {
      return null;
    }
    const left = Math.ceil((settings.inactivityTimeoutSec * 1000 - (nowMs - lastActivityAt)) / 1000);
    return Math.max(0, left);
  }, [activeTab, lastActivityAt, nowMs, settings.inactivityTimeoutSec, settings.protectedDomains]);

  const handleToggleTheme = () => {
    const nextMode = isDark ? 'light' : 'dark';
    const next = { ...settings, appearance: nextMode as IrisSettings['appearance'] };
    setSettings(next);
    if (user) saveCloudSettings(user.uid, next).catch(() => {});
  };

  const handleSelectTab = (nextId: string) => {
    if (nextId === activeTabId) return;
    if (settings.protectionEnabled && settings.autoLockTabSwitch) {
      const leaving = tabs.find((t) => t.id === activeTabId);
      if (leaving && isUrlProtected(leaving.url, settings.protectedDomains) && !leaving.locked) {
        setTabs((prev) =>
          prev.map((t) => (t.id === activeTabId ? { ...t, locked: true, unlockedAt: null } : t))
        );
        appendEvent('AUTO_LOCK_TAB_SWITCH', leaving.domain, {
          accountHint: leaving.accountHint,
          targetUrl: leaving.url,
        });
      }
    }
    setActiveTabId(nextId);
    setLastActivityAt(Date.now());
  };

  const handleOpenUrl = (url: string, label: string) => {
    const domain = extractDomain(url) || 'invalid.url';
    const accountHint = extractAccountHint(url);
    const shouldProtect = settings.protectionEnabled && isUrlProtected(url, settings.protectedDomains);
    const newId = generateSafeId('tab');
    const newTab: SimulatedTab = {
      id: newId,
      url,
      domain,
      accountHint,
      title: domain,
      locked: shouldProtect,
      unlockedAt: null,
      history: [url],
      historyIndex: 0,
      scenarioLabel: label,
    };
    if (settings.protectionEnabled && settings.autoLockTabSwitch) {
      setTabs((prev) => [
        ...prev.map((t) =>
          isUrlProtected(t.url, settings.protectedDomains) ? { ...t, locked: true, unlockedAt: null } : t
        ),
        newTab,
      ]);
    } else {
      setTabs((prev) => [...prev, newTab]);
    }
    setActiveTabId(newId);
    if (shouldProtect) {
      appendEvent('ACCESS_ATTEMPT', domain, { accountHint, targetUrl: url });
    }
  };

  const handleDuplicateTab = (tabId: string) => {
    const src = tabs.find((t) => t.id === tabId);
    if (!src) return;
    const dupId = generateSafeId('tab');
    const shouldProtect = settings.protectionEnabled && isUrlProtected(src.url, settings.protectedDomains);
    const dup: SimulatedTab = {
      ...src,
      id: dupId,
      locked: shouldProtect,
      unlockedAt: null,
      scenarioLabel: 'Duplicated Tab',
    };
    setTabs((prev) => [...prev, dup]);
    setActiveTabId(dupId);
    if (shouldProtect) {
      appendEvent('ACCESS_ATTEMPT', dup.domain, { accountHint: dup.accountHint, targetUrl: dup.url });
    }
  };

  const handleCloseTab = (tabId: string) => {
    setTabs((prev) => {
      const next = prev.filter((t) => t.id !== tabId);
      if (tabId === activeTabId && next.length > 0) {
        setActiveTabId(next[0].id);
      }
      return next;
    });
  };

  const handleRefreshTab = (tabId: string) => {
    const target = tabs.find((t) => t.id === tabId);
    if (!target) return;
    const shouldProtect = settings.protectionEnabled && isUrlProtected(target.url, settings.protectedDomains);
    setTabs((prev) =>
      prev.map((t) =>
        t.id === tabId ? { ...t, locked: shouldProtect, unlockedAt: null, scenarioLabel: 'Refreshed Tab' } : t
      )
    );
    if (shouldProtect) {
      appendEvent('ACCESS_ATTEMPT', target.domain, {
        accountHint: target.accountHint,
        targetUrl: target.url,
      });
    }
  };

  const handleNavigateHistory = (tabId: string, delta: -1 | 1) => {
    setTabs((prev) =>
      prev.map((t) => {
        if (t.id !== tabId) return t;
        const nextIdx = t.historyIndex + delta;
        if (nextIdx < 0 || nextIdx >= t.history.length) return t;
        const nextUrl = t.history[nextIdx];
        const shouldProtect = settings.protectionEnabled && isUrlProtected(nextUrl, settings.protectedDomains);
        return {
          ...t,
          url: nextUrl,
          domain: extractDomain(nextUrl) || t.domain,
          accountHint: extractAccountHint(nextUrl),
          historyIndex: nextIdx,
          locked: shouldProtect,
          unlockedAt: null,
          scenarioLabel: delta < 0 ? 'Back Navigation' : 'Forward Navigation',
        };
      })
    );
  };

  const handleCreatePassword = async (password: string) => {
    const rec = await hashMasterPassword(password);
    saveLocalJson(STORAGE_KEYS.PASSWORD, rec);
    setPasswordRecord(rec);
    setDashboardUnlocked(true);
    setFailedAttempts(0);
    setLockoutUntil(0);
    setTabs((prev) =>
      prev.map((t) => (t.id === activeTabId ? { ...t, locked: false, unlockedAt: Date.now() } : t))
    );
    setLastActivityAt(Date.now());
    await appendEvent('PASSWORD_CHANGED', 'iris.console');
    return { ok: true };
  };

  const handleVerifyUnlock = async (tabId: string, password: string) => {
    if (lockoutRemainingSec > 0) {
      return { ok: false, error: `Cooldown active for ${lockoutRemainingSec}s.` };
    }
    const valid = await verifyMasterPassword(password, passwordRecord);
    const tab = tabs.find((t) => t.id === tabId);
    const domain = tab?.domain || 'google.com';
    const accountHint = tab?.accountHint;
    const targetUrl = tab?.url;

    if (!valid) {
      const nextCount = failedAttempts + 1;
      if (nextCount >= MAX_FAILED_ATTEMPTS) {
        const until = Date.now() + LOCKOUT_DURATION_MS;
        setFailedAttempts(0);
        setLockoutUntil(until);
        await appendEvent('LOCKOUT_TRIGGERED', domain, {
          accountHint,
          targetUrl,
          attemptCount: nextCount,
          lockoutDurationSec: LOCKOUT_DURATION_MS / 1000,
        });
        return { ok: false, error: '5 incorrect attempts. Locked for 30 seconds.' };
      }
      setFailedAttempts(nextCount);
      await appendEvent('AUTH_FAILURE', domain, {
        accountHint,
        targetUrl,
        attemptCount: nextCount,
      });
      return {
        ok: false,
        error: `Incorrect master password (${nextCount}/${MAX_FAILED_ATTEMPTS} attempts).`,
      };
    }

    setFailedAttempts(0);
    setLockoutUntil(0);
    setLastActivityAt(Date.now());
    setTimeout(() => {
      setTabs((prev) =>
        prev.map((t) => (t.id === tabId ? { ...t, locked: false, unlockedAt: Date.now() } : t))
      );
    }, 260);
    await appendEvent('AUTH_SUCCESS', domain, { accountHint, targetUrl });
    return { ok: true };
  };

  const handleSaveCapturedPhoto = useCallback(
    async (
      dataUrl: string,
      triggerEvent: string,
      domain: string,
      targetUrl: string
    ) => {
      try {
        const blob = await (await fetch(dataUrl)).blob();
        if (user) {
          const uploaded = await uploadConsentCaptureToCloud(
            user.uid,
            blob,
            domain,
            triggerEvent,
            targetUrl
          );
          setCaptures((prev) =>
            [{ ...uploaded, previewDataUrl: dataUrl }, ...prev.filter((p) => p.id !== uploaded.id)].slice(0, 40)
          );
        } else {
          setCaptures((prev) =>
            [
              {
                id: generateSafeId('cap'),
                storagePath: 'local-only-preview',
                previewDataUrl: dataUrl,
                triggerEvent,
                domain,
                targetUrl: targetUrl.slice(0, 512),
                source: 'web_simulator' as const,
                consentAcknowledged: true,
                createdAtMs: Date.now(),
              },
              ...prev,
            ].slice(0, 40)
          );
        }
      } catch {
        setCaptures((prev) =>
          [
            {
              id: generateSafeId('cap'),
              storagePath: 'local-only-preview',
              previewDataUrl: dataUrl,
              triggerEvent,
              domain,
              targetUrl: targetUrl.slice(0, 512),
              source: 'web_simulator' as const,
              consentAcknowledged: true,
              createdAtMs: Date.now(),
            },
            ...prev,
          ].slice(0, 40)
        );
      }
    },
    [user]
  );

  const handleTestCameraConsent = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      return { ok: false, message: 'Camera API is unavailable in this browser context.' };
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      stream.getTracks().forEach((t) => t.stop());
      return { ok: true, message: 'Camera permission granted and verified.' };
    } catch {
      return { ok: false, message: 'Camera permission was denied or no camera was detected.' };
    }
  };

  const handleSaveSettings = async (next: IrisSettings) => {
    setSettings(next);
    await appendEvent('SETTINGS_UPDATED', 'iris.dashboard');
    if (user) {
      try {
        await saveCloudSettings(user.uid, next);
      } catch {
        // Offline safe
      }
    }
  };

  const handleRefreshFromFirebase = async () => {
    if (!user) return;
    setSyncing(true);
    try {
      const [cloudCfg, cloudEvts, cloudCaps] = await Promise.all([
        loadCloudSettings(user.uid),
        fetchCloudSecurityEvents(user.uid),
        fetchCloudCaptures(user.uid),
      ]);
      if (cloudCfg) setSettings(cloudCfg);
      mergeEventsFromCloud(cloudEvts);
      mergeCapturesFromCloud(cloudCaps);
    } finally {
      setSyncing(false);
    }
  };

  const handleSyncNow = async () => {
    if (!user) return;
    setSyncing(true);
    try {
      const pending = events.filter((e) => !e.synced);
      for (const evt of pending) {
        await pushSecurityEventToCloud(user.uid, evt);
      }
      setEvents((prev) => prev.map((e) => ({ ...e, synced: true })));
      await saveCloudSettings(user.uid, settings);
    } finally {
      setSyncing(false);
    }
  };

  const handlePairExtension = async () => {
    if (!user) return;
    const { session, pairingCode: code } = await buildExtensionPairingPayload(user);
    setPairingCode(code);

    if (extensionDetected) {
      window.postMessage(
        {
          type: 'IRIS_APP_PAIR_EXTENSION',
          session,
          appUrl: window.location.origin,
        },
        window.location.origin
      );
    } else {
      setPairingStatus(
        'Pairing code ready! Click "Copy Pairing Code" and paste it inside Device Setup & Cloud Pair in your laptop Chrome extension.'
      );
    }
  };

  const handleDeleteEvent = async (eventId: string) => {
    setEvents((prev) => prev.filter((e) => e.id !== eventId));
    if (user) {
      await deleteCloudSecurityEvent(user.uid, eventId).catch(() => {});
    }
  };

  const handlePurgeEvents = async () => {
    const copy = [...events];
    setEvents([]);
    if (user) {
      for (const e of copy) {
        await deleteCloudSecurityEvent(user.uid, e.id).catch(() => {});
      }
    }
  };

  const handleDeleteCapture = async (capture: VerificationCapture) => {
    setCaptures((prev) => prev.filter((c) => c.id !== capture.id));
    if (user) {
      await deleteCloudCapture(user.uid, capture).catch(() => {});
    }
  };

  const navItems: Array<{ id: WorkspaceTab; label: string; icon: typeof Shield }> = [
    { id: 'activity', label: 'App Dashboard & Vault', icon: Activity },
    { id: 'simulator', label: 'Tab Simulator', icon: Lock },
    { id: 'dashboard', label: 'Policy & Settings', icon: SlidersHorizontal },
    { id: 'verification', label: 'Tests & Extension ZIP', icon: FileCheck2 },
  ];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col lg:flex-row">
      {/* Left Sidebar (260px) */}
      <aside className="w-full lg:w-[260px] shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/70 backdrop-blur-xl p-5 flex flex-col justify-between gap-6">
        <div className="space-y-6">
          <div className="flex items-center gap-3">
            <img
              src={`${import.meta.env.BASE_URL}src/assets/images/iris_emblem_1797601633612.jpg`}
              alt="Iris emblem"
              referrerPolicy="no-referrer"
              className="h-10 w-10 rounded-xl object-cover border border-slate-200 dark:border-slate-700"
            />
            <div>
              <h1 className="text-base font-bold tracking-tight text-slate-900 dark:text-white">
                Iris
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">Private Tabs Vault</p>
            </div>
          </div>

          <nav className="flex lg:flex-col gap-1.5 overflow-x-auto" aria-label="Workspace sections">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveNav(item.id)}
                  className={`flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="hidden lg:flex flex-col gap-2.5 pt-4 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => downloadExtensionZip()}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            Download Laptop ZIP
          </button>
          <button
            type="button"
            onClick={() => lockAllProtected('MANUAL_LOCK_ALL')}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 dark:bg-white px-3.5 py-2.5 text-xs font-semibold text-white dark:text-slate-950 hover:opacity-90 cursor-pointer whitespace-nowrap"
          >
            <Lock className="h-3.5 w-3.5" />
            Lock All Tabs
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 backdrop-blur-md flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-semibold text-slate-900 dark:text-white">Iris App Dashboard</span>
            <span aria-hidden="true">/</span>
            <span>{settings.protectionEnabled ? 'Protection Active' : 'Protection Paused'}</span>
            <span aria-hidden="true">·</span>
            <span>{user ? `Firebase Live (${user.email})` : 'Sign in to load Firebase data'}</span>
          </div>

          <div className="flex items-center gap-2.5">
            <PWAInstallButton />
            <button
              type="button"
              onClick={handleToggleTheme}
              aria-label="Toggle theme"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              <SunMoon className="h-3.5 w-3.5" />
              {isDark ? 'Dark' : 'Light'}
            </button>
            <button
              type="button"
              onClick={() => downloadExtensionZip()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-white px-3.5 py-1.5 text-xs font-semibold text-white dark:text-slate-950 hover:opacity-90 cursor-pointer whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              Extension ZIP
            </button>
          </div>
        </header>

        <main className="p-6 lg:p-8 max-w-[1200px] w-full mx-auto">
          {activeNav === 'activity' && (
            <ActivityHistoryView
              events={events}
              captures={captures}
              settings={settings}
              firebaseUserEmail={user?.email || null}
              firebaseReachable={firebaseReachable}
              syncing={syncing}
              extensionDetected={extensionDetected}
              extensionPairedEmail={extensionPairedEmail}
              pairingStatus={pairingStatus}
              pairingCode={pairingCode}
              onSignInGoogle={async () => {
                await signInWithGoogleOwner();
              }}
              onSignOutGoogle={async () => {
                await signOutOwner();
                setPairingCode(null);
                setPairingStatus(null);
              }}
              onRefreshFromFirebase={handleRefreshFromFirebase}
              onSyncNow={handleSyncNow}
              onPairExtension={handlePairExtension}
              onDownloadExtensionZip={async () => {
                await downloadExtensionZip();
              }}
              onDeleteEvent={handleDeleteEvent}
              onPurgeEvents={handlePurgeEvents}
              onChangeRetention={async (days) => {
                const cutoff = Date.now() - days * 86400000;
                setEvents((prev) => prev.filter((e) => e.createdAtMs >= cutoff));
                await handleSaveSettings({ ...settings, retentionDays: days });
              }}
              onDeleteCapture={handleDeleteCapture}
            />
          )}

          {activeNav === 'simulator' && (
            <TabSimulatorView
              tabs={tabs}
              activeTabId={activeTabId}
              settings={settings}
              hasMasterPassword={Boolean(passwordRecord)}
              lockoutRemainingSec={lockoutRemainingSec}
              failedAttempts={failedAttempts}
              inactivitySecondsLeft={inactivitySecondsLeft}
              isDark={isDark}
              onToggleTheme={handleToggleTheme}
              onSelectTab={handleSelectTab}
              onOpenUrl={handleOpenUrl}
              onDuplicateTab={handleDuplicateTab}
              onCloseTab={handleCloseTab}
              onRefreshTab={handleRefreshTab}
              onNavigateHistory={handleNavigateHistory}
              onLockAll={lockAllProtected}
              onSimulateRestart={() => {
                setTabs((prev) =>
                  prev.map((t) =>
                    isUrlProtected(t.url, settings.protectedDomains)
                      ? { ...t, locked: true, unlockedAt: null, scenarioLabel: 'Browser Restarted' }
                      : t
                  )
                );
                appendEvent('MANUAL_LOCK_ALL', 'browser-restart-relock');
              }}
              onCreatePassword={handleCreatePassword}
              onVerifyUnlock={handleVerifyUnlock}
              onSaveCapturedPhoto={handleSaveCapturedPhoto}
              onRecordActivity={() => setLastActivityAt(Date.now())}
            />
          )}

          {activeNav === 'dashboard' && (
            <DashboardSettingsView
              settings={settings}
              tabs={tabs}
              captures={captures}
              hasMasterPassword={Boolean(passwordRecord)}
              dashboardUnlocked={dashboardUnlocked}
              firebaseConnected={Boolean(user)}
              firebaseUserEmail={user?.email || null}
              onUnlockDashboard={async (pwd) => {
                const ok = await verifyMasterPassword(pwd, passwordRecord);
                if (ok) {
                  setDashboardUnlocked(true);
                  return { ok: true };
                }
                await appendEvent('AUTH_FAILURE', 'iris.dashboard', { attemptCount: 1 });
                return { ok: false, error: 'Incorrect master password.' };
              }}
              onLockDashboard={() => setDashboardUnlocked(false)}
              onSaveSettings={handleSaveSettings}
              onChangeMasterPassword={async (curr, nextPwd) => {
                const valid = await verifyMasterPassword(curr, passwordRecord);
                if (!valid) {
                  await appendEvent('AUTH_FAILURE', 'iris.dashboard', { attemptCount: 1 });
                  return { ok: false, error: 'Current master password is incorrect.' };
                }
                const nextRec = await hashMasterPassword(nextPwd);
                saveLocalJson(STORAGE_KEYS.PASSWORD, nextRec);
                setPasswordRecord(nextRec);
                await appendEvent('PASSWORD_CHANGED', 'iris.dashboard');
                return { ok: true };
              }}
              onLockAll={() => lockAllProtected('MANUAL_LOCK_ALL')}
              onLockSingleTab={(id) => {
                const target = tabs.find((t) => t.id === id);
                setTabs((prev) =>
                  prev.map((t) => (t.id === id ? { ...t, locked: true, unlockedAt: null } : t))
                );
                if (target) appendEvent('MANUAL_LOCK_ALL', target.domain);
              }}
              onTestCameraConsent={handleTestCameraConsent}
            />
          )}

          {activeNav === 'verification' && <VerificationAndDocsView />}
        </main>
      </div>
      <OfflineIndicator />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <IrisConsole />
    </ErrorBoundary>
  );
}
