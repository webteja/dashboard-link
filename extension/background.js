import { hashPassword, verifyPassword } from './crypto.js';
import {
  DEFAULT_APP_DASHBOARD_URL,
  DEFAULT_SETTINGS,
  PROTECTED_DOMAINS,
  buildLockScreenUrl,
  extractAccountHint,
  extractHostname,
  generateId,
  isProtectedUrl,
} from './shared.js';
import {
  enqueueAndSyncEvent,
  enqueueCaptureSync,
  fetchCloudSettingsFromFirestore,
  flushPendingCaptures,
  flushPendingEvents,
  getFirebaseSession,
  saveFirebaseSession,
  clearFirebaseSession,
  syncSettingsToCloud,
  uploadConsentCaptureToStorage,
} from './lib/firebase-rest.js';

const LOCKOUT_MAX_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 30 * 1000;
const INACTIVITY_ALARM = 'iris_inactivity_check';

// Storage keys
const KEY_PASSWORD_RECORD = 'irisMasterPassword';
const KEY_SETTINGS = 'irisSettings';
const KEY_EVENTS = 'irisLocalEvents';
const KEY_FAILED_ATTEMPTS = 'irisFailedAttempts';
const KEY_LOCKOUT_UNTIL = 'irisLockoutUntil';
const KEY_UNLOCKED_TABS = 'irisUnlockedTabs';
const KEY_LAST_ACTIVITY = 'irisLastActivityAt';
const KEY_APP_URL = 'irisAppDashboardUrl';

async function getSettings() {
  const data = await chrome.storage.local.get(KEY_SETTINGS);
  const stored = data[KEY_SETTINGS];
  if (!stored) return { ...DEFAULT_SETTINGS };
  if ((stored.settingsVersion || 1) < 2) {
    const upgraded = {
      ...DEFAULT_SETTINGS,
      ...stored,
      cameraConsentEnabled: true,
      settingsVersion: 2,
    };
    await chrome.storage.local.set({ [KEY_SETTINGS]: upgraded });
    return upgraded;
  }
  return { ...DEFAULT_SETTINGS, ...stored };
}

async function getPasswordRecord() {
  const data = await chrome.storage.local.get(KEY_PASSWORD_RECORD);
  return data[KEY_PASSWORD_RECORD] || null;
}

async function getUnlockedTabs() {
  const data = await chrome.storage.session.get(KEY_UNLOCKED_TABS);
  return data[KEY_UNLOCKED_TABS] || {};
}

async function setUnlockedTabs(map) {
  await chrome.storage.session.set({ [KEY_UNLOCKED_TABS]: map });
}

async function recordSecurityEvent(eventType, domain = 'iris.extension', extra = {}) {
  const event = {
    id: generateId('evt'),
    eventType,
    domain,
    accountHint: extra.accountHint || null,
    attemptCount: Number(extra.attemptCount || 0),
    lockoutDurationSec: Number(extra.lockoutDurationSec || 0),
    captureId: extra.captureId || null,
    targetUrl: extra.targetUrl ? String(extra.targetUrl).slice(0, 512) : null,
    source: 'extension',
    timestamp: Date.now(),
    synced: false,
  };

  const data = await chrome.storage.local.get(KEY_EVENTS);
  const existing = Array.isArray(data[KEY_EVENTS]) ? data[KEY_EVENTS] : [];
  const next = [event, ...existing].slice(0, 500);
  await chrome.storage.local.set({ [KEY_EVENTS]: next });

  // Attempt background Firebase sync (gracefully queues if offline or unauthenticated)
  enqueueAndSyncEvent(event).then(async (res) => {
    if (res && res.synced) {
      const curr = await chrome.storage.local.get(KEY_EVENTS);
      const list = Array.isArray(curr[KEY_EVENTS]) ? curr[KEY_EVENTS] : [];
      const updated = list.map((item) => (item.id === event.id ? { ...item, synced: true } : item));
      await chrome.storage.local.set({ [KEY_EVENTS]: updated });
    }
  });

  return event;
}

async function isTabUnlocked(tabId, targetUrl) {
  const settings = await getSettings();
  if (!settings.protectionEnabled) return true;

  const unlocked = await getUnlockedTabs();
  const entry = unlocked[String(tabId)];
  if (!entry) return false;

  // Enforce inactivity expiration even if alarm hasn't ticked yet
  const timeoutMs = (settings.inactivityTimeoutSec || 300) * 1000;
  const activityData = await chrome.storage.session.get(KEY_LAST_ACTIVITY);
  const lastActive = Number(activityData[KEY_LAST_ACTIVITY] || entry.unlockedAt || 0);
  if (Date.now() - lastActive >= timeoutMs) {
    await lockSingleTab(tabId, 'AUTO_LOCK_INACTIVITY', extractHostname(targetUrl) || entry.domain);
    return false;
  }

  return true;
}

async function lockSingleTab(tabId, reason = 'MANUAL_LOCK_ALL', domain = null) {
  const unlocked = await getUnlockedTabs();
  const key = String(tabId);
  const prev = unlocked[key];
  if (prev) {
    delete unlocked[key];
    await setUnlockedTabs(unlocked);
  }

  try {
    const tab = await chrome.tabs.get(tabId);
    if (tab && tab.url && isProtectedUrl(tab.url)) {
      const host = domain || extractHostname(tab.url) || 'protected.google.com';
      await recordSecurityEvent(reason, host, {
        accountHint: extractAccountHint(tab.url),
        targetUrl: tab.url,
      });
      await chrome.tabs.update(tabId, { url: buildLockScreenUrl(tab.url, tabId) });
    }
  } catch {
    // Tab may already be closed
  }
}

async function lockAllProtectedTabs(reason = 'MANUAL_LOCK_ALL') {
  await setUnlockedTabs({});
  const tabs = await chrome.tabs.query({});
  const settings = await getSettings();
  let lockedCount = 0;

  for (const tab of tabs) {
    if (tab.id && tab.url && isProtectedUrl(tab.url, settings.protectedDomains)) {
      lockedCount += 1;
      await chrome.tabs.update(tab.id, { url: buildLockScreenUrl(tab.url, tab.id) });
    }
  }

  await recordSecurityEvent(reason, lockedCount > 0 ? 'all-protected-tabs' : 'iris.extension');
  return { lockedCount };
}

async function enforceTabProtection(tabId, rawUrl) {
  if (!rawUrl) return;
  const settings = await getSettings();
  if (!settings.protectionEnabled) return;
  if (!isProtectedUrl(rawUrl, settings.protectedDomains)) return;

  const unlocked = await isTabUnlocked(tabId, rawUrl);
  if (!unlocked) {
    await recordSecurityEvent('ACCESS_ATTEMPT', extractHostname(rawUrl) || 'google.com', {
      accountHint: extractAccountHint(rawUrl),
      targetUrl: rawUrl,
    });
    try {
      await chrome.tabs.update(tabId, { url: buildLockScreenUrl(rawUrl, tabId) });
    } catch {
      // Ignore transient tab close errors
    }
  }
}

// Configure idle & alarms
async function syncAlarmsAndIdle() {
  const settings = await getSettings();
  const sec = Math.max(15, Number(settings.inactivityTimeoutSec || 300));
  chrome.idle.setDetectionInterval(sec);
  chrome.alarms.create(INACTIVITY_ALARM, { periodInMinutes: 0.5 });
}

chrome.runtime.onInstalled.addListener(async () => {
  const curr = await chrome.storage.local.get(KEY_SETTINGS);
  if (!curr[KEY_SETTINGS]) {
    await chrome.storage.local.set({ [KEY_SETTINGS]: DEFAULT_SETTINGS });
  }
  await syncAlarmsAndIdle();
  await lockAllProtectedTabs('MANUAL_LOCK_ALL');
});

chrome.runtime.onStartup.addListener(async () => {
  await setUnlockedTabs({});
  await syncAlarmsAndIdle();
  // Lock any restored session tabs pointing at protected services
  const tabs = await chrome.tabs.query({});
  const settings = await getSettings();
  if (!settings.protectionEnabled) return;
  for (const tab of tabs) {
    if (tab.id && tab.url && isProtectedUrl(tab.url, settings.protectedDomains)) {
      await chrome.tabs.update(tab.id, { url: buildLockScreenUrl(tab.url, tab.id) });
    }
  }
  await flushPendingEvents();
  await flushPendingCaptures();
});

// Intercept direct navigations, bookmarks, history, links from external apps, search clicks
chrome.webNavigation.onBeforeNavigate.addListener(async (details) => {
  if (details.frameId !== 0) return;
  await enforceTabProtection(details.tabId, details.url);
});

chrome.webNavigation.onCommitted.addListener(async (details) => {
  if (details.frameId !== 0) return;
  await enforceTabProtection(details.tabId, details.url);
});

chrome.webNavigation.onHistoryStateUpdated.addListener(async (details) => {
  if (details.frameId !== 0) return;
  await enforceTabProtection(details.tabId, details.url);
});

chrome.tabs.onCreated.addListener(async (tab) => {
  // New or duplicated tab always starts locked (new tabId is never in unlockedTabs)
  const pendingUrl = tab.pendingUrl || tab.url;
  if (tab.id && pendingUrl) {
    await enforceTabProtection(tab.id, pendingUrl);
  }
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  const url = changeInfo.url || tab.url;
  if (url) {
    await enforceTabProtection(tabId, url);
  }
});

// Auto-lock when leaving a protected tab
let lastActiveTabId = null;
chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  const settings = await getSettings();
  await chrome.storage.session.set({ [KEY_LAST_ACTIVITY]: Date.now() });

  if (settings.protectionEnabled && settings.autoLockTabSwitch && lastActiveTabId !== null && lastActiveTabId !== tabId) {
    const unlocked = await getUnlockedTabs();
    if (unlocked[String(lastActiveTabId)]) {
      await lockSingleTab(lastActiveTabId, 'AUTO_LOCK_TAB_SWITCH');
    }
  }
  lastActiveTabId = tabId;

  try {
    const activeTab = await chrome.tabs.get(tabId);
    if (activeTab && activeTab.url) {
      await enforceTabProtection(tabId, activeTab.url);
    }
  } catch {
    // Ignore
  }
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const unlocked = await getUnlockedTabs();
  if (unlocked[String(tabId)]) {
    delete unlocked[String(tabId)];
    await setUnlockedTabs(unlocked);
  }
});

// Auto-lock when Chrome loses focus
chrome.windows.onFocusChanged.addListener(async (windowId) => {
  const settings = await getSettings();
  if (!settings.protectionEnabled || !settings.autoLockWindowBlur) return;
  if (windowId === chrome.windows.WINDOW_ID_NONE) {
    const unlocked = await getUnlockedTabs();
    if (Object.keys(unlocked).length > 0) {
      await lockAllProtectedTabs('AUTO_LOCK_WINDOW_BLUR');
    }
  }
});

// Inactivity detection via idle API and periodic alarm
chrome.idle.onStateChanged.addListener(async (newState) => {
  if (newState === 'idle' || newState === 'locked') {
    const unlocked = await getUnlockedTabs();
    if (Object.keys(unlocked).length > 0) {
      await lockAllProtectedTabs('AUTO_LOCK_INACTIVITY');
    }
  }
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== INACTIVITY_ALARM) return;
  const settings = await getSettings();
  if (!settings.protectionEnabled) return;
  const unlocked = await getUnlockedTabs();
  if (Object.keys(unlocked).length === 0) return;

  const activityData = await chrome.storage.session.get(KEY_LAST_ACTIVITY);
  const lastActive = Number(activityData[KEY_LAST_ACTIVITY] || 0);
  const timeoutMs = (settings.inactivityTimeoutSec || 300) * 1000;
  if (lastActive > 0 && Date.now() - lastActive >= timeoutMs) {
    await lockAllProtectedTabs('AUTO_LOCK_INACTIVITY');
  }
  await flushPendingEvents();
  await flushPendingCaptures();
});

// Quick Lock Shortcut: Alt + Shift + L
chrome.commands.onCommand.addListener(async (command) => {
  if (command === 'lock-all-tabs') {
    await lockAllProtectedTabs('MANUAL_LOCK_ALL');
  }
});

// Message Handler for content_shield.js, lock.js, popup.js, dashboard.js
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    try {
      switch (msg.type) {
        case 'IRIS_CHECK_TAB': {
          const tabId = sender.tab?.id;
          const url = sender.tab?.url || msg.url;
          if (!tabId || !url) {
            sendResponse({ allowed: true });
            return;
          }
          const settings = await getSettings();
          if (!settings.protectionEnabled || !isProtectedUrl(url, settings.protectedDomains)) {
            sendResponse({ allowed: true });
            return;
          }
          const unlocked = await isTabUnlocked(tabId, url);
          if (!unlocked) {
            await chrome.tabs.update(tabId, { url: buildLockScreenUrl(url, tabId) });
          }
          sendResponse({ allowed: unlocked });
          return;
        }

        case 'IRIS_USER_ACTIVE': {
          await chrome.storage.session.set({ [KEY_LAST_ACTIVITY]: Date.now() });
          sendResponse({ ok: true });
          return;
        }

        case 'IRIS_GET_LOCK_STATE': {
          const record = await getPasswordRecord();
          const settings = await getSettings();
          const local = await chrome.storage.local.get([KEY_FAILED_ATTEMPTS, KEY_LOCKOUT_UNTIL]);
          const lockoutUntil = Number(local[KEY_LOCKOUT_UNTIL] || 0);
          const now = Date.now();
          sendResponse({
            hasMasterPassword: Boolean(record),
            failedAttempts: Number(local[KEY_FAILED_ATTEMPTS] || 0),
            lockoutRemainingMs: lockoutUntil > now ? lockoutUntil - now : 0,
            settings,
          });
          return;
        }

        case 'IRIS_CREATE_PASSWORD': {
          const existing = await getPasswordRecord();
          if (existing) {
            sendResponse({ ok: false, error: 'Master password already configured.' });
            return;
          }
          if (!msg.password || msg.password.length < 8) {
            sendResponse({ ok: false, error: 'Master password must be at least 8 characters.' });
            return;
          }
          const hashRec = await hashPassword(msg.password);
          await chrome.storage.local.set({
            [KEY_PASSWORD_RECORD]: hashRec,
            [KEY_FAILED_ATTEMPTS]: 0,
            [KEY_LOCKOUT_UNTIL]: 0,
          });
          await recordSecurityEvent('PASSWORD_CHANGED', 'iris.extension');
          sendResponse({ ok: true });
          return;
        }

        case 'IRIS_UNLOCK_TAB': {
          const local = await chrome.storage.local.get([KEY_FAILED_ATTEMPTS, KEY_LOCKOUT_UNTIL]);
          const lockoutUntil = Number(local[KEY_LOCKOUT_UNTIL] || 0);
          if (lockoutUntil > Date.now()) {
            sendResponse({
              ok: false,
              lockedOut: true,
              lockoutRemainingMs: lockoutUntil - Date.now(),
              error: 'Too many failed attempts. Please wait for cooldown.',
            });
            return;
          }

          const record = await getPasswordRecord();
          if (!record) {
            sendResponse({ ok: false, error: 'Master password is not set.' });
            return;
          }

          const valid = await verifyPassword(msg.password || '', record);
          const domain = extractHostname(msg.targetUrl || '') || 'google.com';
          const accountHint = extractAccountHint(msg.targetUrl || '');

          if (!valid) {
            const nextAttempts = Number(local[KEY_FAILED_ATTEMPTS] || 0) + 1;
            let nextLockout = 0;
            if (nextAttempts >= LOCKOUT_MAX_ATTEMPTS) {
              nextLockout = Date.now() + LOCKOUT_DURATION_MS;
              await chrome.storage.local.set({
                [KEY_FAILED_ATTEMPTS]: 0,
                [KEY_LOCKOUT_UNTIL]: nextLockout,
              });
              await recordSecurityEvent('LOCKOUT_TRIGGERED', domain, {
                accountHint,
                targetUrl: msg.targetUrl || '',
                attemptCount: nextAttempts,
                lockoutDurationSec: LOCKOUT_DURATION_MS / 1000,
              });
              sendResponse({
                ok: false,
                lockedOut: true,
                attemptCount: nextAttempts,
                lockoutRemainingMs: LOCKOUT_DURATION_MS,
                error: '5 incorrect attempts. Locked for 30 seconds.',
              });
              return;
            }
            await chrome.storage.local.set({ [KEY_FAILED_ATTEMPTS]: nextAttempts });
            await recordSecurityEvent('AUTH_FAILURE', domain, {
              accountHint,
              targetUrl: msg.targetUrl || '',
              attemptCount: nextAttempts,
            });
            sendResponse({
              ok: false,
              lockedOut: false,
              attemptCount: nextAttempts,
              remainingAttempts: LOCKOUT_MAX_ATTEMPTS - nextAttempts,
              error: `Incorrect password (${nextAttempts}/${LOCKOUT_MAX_ATTEMPTS} attempts).`,
            });
            return;
          }

          // Success!
          await chrome.storage.local.set({
            [KEY_FAILED_ATTEMPTS]: 0,
            [KEY_LOCKOUT_UNTIL]: 0,
          });

          const tabId = Number(msg.tabId || sender.tab?.id);
          if (tabId) {
            const unlocked = await getUnlockedTabs();
            unlocked[String(tabId)] = {
              unlockedAt: Date.now(),
              domain,
              url: msg.targetUrl,
            };
            await setUnlockedTabs(unlocked);
            await chrome.storage.session.set({ [KEY_LAST_ACTIVITY]: Date.now() });
          }

          await recordSecurityEvent('AUTH_SUCCESS', domain, {
            accountHint,
            targetUrl: msg.targetUrl || '',
          });
          sendResponse({ ok: true });
          return;
        }

        case 'IRIS_VERIFY_ADMIN': {
          const record = await getPasswordRecord();
          if (!record) {
            sendResponse({ ok: false, error: 'No master password configured.' });
            return;
          }
          const valid = await verifyPassword(msg.password || '', record);
          sendResponse({ ok: valid, error: valid ? null : 'Incorrect master password.' });
          return;
        }

        case 'IRIS_CHANGE_PASSWORD': {
          const record = await getPasswordRecord();
          if (!record) {
            sendResponse({ ok: false, error: 'No master password configured.' });
            return;
          }
          const valid = await verifyPassword(msg.currentPassword || '', record);
          if (!valid) {
            await recordSecurityEvent('AUTH_FAILURE', 'iris.dashboard', { attemptCount: 1 });
            sendResponse({ ok: false, error: 'Current password is incorrect.' });
            return;
          }
          if (!msg.newPassword || msg.newPassword.length < 8) {
            sendResponse({ ok: false, error: 'New password must be at least 8 characters.' });
            return;
          }
          const nextRec = await hashPassword(msg.newPassword);
          await chrome.storage.local.set({ [KEY_PASSWORD_RECORD]: nextRec });
          await recordSecurityEvent('PASSWORD_CHANGED', 'iris.dashboard');
          sendResponse({ ok: true });
          return;
        }

        case 'IRIS_UPDATE_SETTINGS': {
          const record = await getPasswordRecord();
          if (record) {
            const valid = await verifyPassword(msg.adminPassword || '', record);
            if (!valid) {
              sendResponse({ ok: false, error: 'Master password verification required.' });
              return;
            }
          }
          const current = await getSettings();
          const merged = {
            ...current,
            ...msg.settings,
            protectedDomains: PROTECTED_DOMAINS,
          };
          await chrome.storage.local.set({ [KEY_SETTINGS]: merged });
          await syncAlarmsAndIdle();
          await syncSettingsToCloud(merged);
          await recordSecurityEvent('SETTINGS_UPDATED', 'iris.dashboard');
          sendResponse({ ok: true, settings: merged });
          return;
        }

        case 'IRIS_LOCK_ALL': {
          const res = await lockAllProtectedTabs('MANUAL_LOCK_ALL');
          sendResponse({ ok: true, ...res });
          return;
        }

        case 'IRIS_LOCK_TAB': {
          if (msg.tabId) {
            await lockSingleTab(Number(msg.tabId), 'MANUAL_LOCK_ALL');
          }
          sendResponse({ ok: true });
          return;
        }

        case 'IRIS_GET_PAIR_STATUS': {
          const fbSession = await getFirebaseSession();
          const localData = await chrome.storage.local.get([
            'irisPendingSyncEvents',
            'irisPendingSyncCaptures',
            KEY_APP_URL,
          ]);
          const pendingEventsCount = Array.isArray(localData.irisPendingSyncEvents)
            ? localData.irisPendingSyncEvents.length
            : 0;
          const pendingCapturesCount = Array.isArray(localData.irisPendingSyncCaptures)
            ? localData.irisPendingSyncCaptures.length
            : 0;
          sendResponse({
            connected: Boolean(fbSession?.uid && fbSession?.refreshToken),
            email: fbSession?.email || null,
            uid: fbSession?.uid || null,
            pendingSyncCount: pendingEventsCount + pendingCapturesCount,
            pendingEventsCount,
            pendingCapturesCount,
            appDashboardUrl: localData[KEY_APP_URL] || DEFAULT_APP_DASHBOARD_URL,
          });
          return;
        }

        case 'IRIS_GET_DASHBOARD_DATA': {
          const settings = await getSettings();
          const unlocked = await getUnlockedTabs();
          const tabs = await chrome.tabs.query({});
          const activeProtectedTabs = tabs
            .filter((t) => {
              if (!t.url) return false;
              if (isProtectedUrl(t.url, settings.protectedDomains)) return true;
              if (t.url.startsWith(chrome.runtime.getURL('lock.html'))) return true;
              return false;
            })
            .map((t) => {
              const isLockPage = t.url.startsWith(chrome.runtime.getURL('lock.html'));
              let domain = extractHostname(t.url) || 'google.com';
              if (isLockPage) {
                try {
                  domain = new URL(t.url).searchParams.get('domain') || 'protected.google.com';
                } catch {}
              }
              return {
                id: t.id,
                title: t.title || domain,
                domain,
                locked: isLockPage || !unlocked[String(t.id)],
                active: Boolean(t.active),
              };
            });

          const localData = await chrome.storage.local.get([
            KEY_PASSWORD_RECORD,
            KEY_APP_URL,
            'irisPendingSyncEvents',
            'irisPendingSyncCaptures',
          ]);
          const fbSession = await getFirebaseSession();
          const pendingEventsCount = Array.isArray(localData.irisPendingSyncEvents)
            ? localData.irisPendingSyncEvents.length
            : 0;
          const pendingCapturesCount = Array.isArray(localData.irisPendingSyncCaptures)
            ? localData.irisPendingSyncCaptures.length
            : 0;

          sendResponse({
            hasMasterPassword: Boolean(localData[KEY_PASSWORD_RECORD]),
            settings,
            activeProtectedTabs,
            appDashboardUrl: localData[KEY_APP_URL] || DEFAULT_APP_DASHBOARD_URL,
            pendingSyncCount: pendingEventsCount + pendingCapturesCount,
            pendingEventsCount,
            pendingCapturesCount,
            firebaseSession: fbSession
              ? { uid: fbSession.uid, email: fbSession.email, connected: true }
              : { connected: false },
          });
          return;
        }

        case 'IRIS_SET_APP_URL': {
          if (msg.appDashboardUrl && /^https?:\/\//i.test(msg.appDashboardUrl)) {
            await chrome.storage.local.set({ [KEY_APP_URL]: msg.appDashboardUrl.trim() });
          }
          sendResponse({ ok: true });
          return;
        }

        case 'IRIS_SET_FIREBASE_SESSION': {
          if (msg.appDashboardUrl && /^https?:\/\//i.test(msg.appDashboardUrl)) {
            await chrome.storage.local.set({ [KEY_APP_URL]: msg.appDashboardUrl.trim() });
          }
          if (msg.session) {
            await saveFirebaseSession(msg.session);
            const evRes = await flushPendingEvents();
            const capRes = await flushPendingCaptures();
            const cloudCfg = await fetchCloudSettingsFromFirestore();
            if (cloudCfg) {
              await chrome.storage.local.set({ [KEY_SETTINGS]: cloudCfg });
              await syncAlarmsAndIdle();
            }
            sendResponse({
              ok: true,
              flushedEvents: evRes.flushed,
              flushedCaptures: capRes.flushed,
            });
          } else {
            await clearFirebaseSession();
            sendResponse({ ok: true, flushedEvents: 0, flushedCaptures: 0 });
          }
          return;
        }

        case 'IRIS_FLUSH_NOW': {
          const evRes = await flushPendingEvents();
          const capRes = await flushPendingCaptures();
          sendResponse({
            ok: true,
            flushedEvents: evRes.flushed,
            flushedCaptures: capRes.flushed,
            remainingEvents: evRes.remaining,
            remainingCaptures: capRes.remaining,
          });
          return;
        }

        case 'IRIS_UPLOAD_CAPTURE': {
          if (!msg.dataUrl) {
            sendResponse({ ok: false });
            return;
          }
          const captureId = generateId('cap');
          const resp = await fetch(msg.dataUrl);
          const blob = await resp.blob();
          const uploaded = await uploadConsentCaptureToStorage(
            blob,
            msg.domain || 'google.com',
            msg.triggerEvent || 'ACCESS_OPENED',
            msg.targetUrl || '',
            msg.thumbnailDataUrl || '',
            captureId
          );
          if (!uploaded) {
            await enqueueCaptureSync({
              id: captureId,
              dataUrl: msg.dataUrl,
              thumbnailDataUrl: msg.thumbnailDataUrl || '',
              domain: msg.domain || 'google.com',
              targetUrl: msg.targetUrl ? String(msg.targetUrl).slice(0, 512) : '',
              triggerEvent: msg.triggerEvent || 'ACCESS_OPENED',
              createdAtMs: Date.now(),
            });
          }
          sendResponse({ ok: true, synced: Boolean(uploaded), captureId });
          return;
        }

        default:
          sendResponse({ ok: false, error: 'Unknown message type' });
      }
    } catch (err) {
      sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  })();
  return true;
});
