// MV3-Compliant Firebase REST Client (No remotely hosted JS)
// Supports Firestore REST API, Firebase Storage Upload, Settings Sync, and Offline Queueing.
import { FIREBASE_CONFIG } from '../firebase-config.js';
import { DEFAULT_SETTINGS, generateId } from '../shared.js';

const STORAGE_AUTH_KEY = 'irisFirebaseSession';
const STORAGE_QUEUE_KEY = 'irisPendingSyncEvents';
const STORAGE_CAPTURE_QUEUE_KEY = 'irisPendingSyncCaptures';

function isConfigured() {
  return (
    FIREBASE_CONFIG &&
    FIREBASE_CONFIG.projectId &&
    FIREBASE_CONFIG.apiKey &&
    !FIREBASE_CONFIG.projectId.includes('YOUR_')
  );
}

function getDbId() {
  return FIREBASE_CONFIG.firestoreDatabaseId || '(default)';
}

export async function getFirebaseSession() {
  const data = await chrome.storage.local.get(STORAGE_AUTH_KEY);
  return data[STORAGE_AUTH_KEY] || null;
}

export async function saveFirebaseSession(session) {
  await chrome.storage.local.set({ [STORAGE_AUTH_KEY]: session });
}

export async function clearFirebaseSession() {
  await chrome.storage.local.remove(STORAGE_AUTH_KEY);
}

export async function refreshIdTokenIfNeeded() {
  if (!isConfigured()) return null;
  const session = await getFirebaseSession();
  if (!session || !session.refreshToken) return null;
  if (session.idToken && session.expiresAt && Date.now() < session.expiresAt - 60000) {
    return session;
  }
  try {
    const res = await fetch(
      `https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(FIREBASE_CONFIG.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: session.refreshToken,
        }),
      }
    );
    if (!res.ok) return null;
    const payload = await res.json();
    const updated = {
      ...session,
      idToken: payload.id_token,
      refreshToken: payload.refresh_token || session.refreshToken,
      uid: payload.user_id || session.uid,
      expiresAt: Date.now() + Number(payload.expires_in || 3600) * 1000,
    };
    await saveFirebaseSession(updated);
    return updated;
  } catch {
    return null;
  }
}

function toFirestoreValue(val) {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map(toFirestoreValue) } };
  }
  return { stringValue: String(val) };
}

function fromFirestoreValue(v) {
  if (!v) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromFirestoreValue);
  return null;
}

export async function writeSecurityEventToFirestore(event) {
  if (!isConfigured()) return { synced: false, reason: 'unconfigured' };
  const session = await refreshIdTokenIfNeeded();
  if (!session || !session.idToken || !session.uid) {
    return { synced: false, reason: 'unauthenticated' };
  }

  const eventId = event.id || generateId('evt');
  const dbId = encodeURIComponent(getDbId());

  const fields = {
    ownerId: toFirestoreValue(session.uid),
    eventType: toFirestoreValue(event.eventType),
    domain: toFirestoreValue(String(event.domain || 'iris.extension').slice(0, 120)),
    attemptCount: toFirestoreValue(Math.max(0, Math.min(100, Number(event.attemptCount || 0)))),
    lockoutDurationSec: toFirestoreValue(
      Math.max(0, Math.min(3600, Number(event.lockoutDurationSec || 0)))
    ),
    source: toFirestoreValue('extension'),
    createdAt: { timestampValue: new Date().toISOString() },
  };
  if (event.accountHint) fields.accountHint = toFirestoreValue(String(event.accountHint).slice(0, 40));
  if (event.captureId && /^[a-zA-Z0-9_-]+$/.test(event.captureId)) {
    fields.captureId = toFirestoreValue(String(event.captureId).slice(0, 128));
  }
  if (event.targetUrl) fields.targetUrl = toFirestoreValue(String(event.targetUrl).slice(0, 512));

  try {
    const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      FIREBASE_CONFIG.projectId
    )}/databases/${dbId}/documents:commit`;
    const docName = `projects/${FIREBASE_CONFIG.projectId}/databases/${getDbId()}/documents/users/${session.uid}/securityEvents/${eventId}`;

    const res = await fetch(commitUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        writes: [
          {
            update: {
              name: docName,
              fields,
            },
            currentDocument: { exists: false },
            updateTransforms: [
              {
                fieldPath: 'createdAt',
                setToServerValue: 'REQUEST_TIME',
              },
            ],
          },
        ],
      }),
    });
    if (!res.ok) {
      return { synced: false, reason: `http_${res.status}` };
    }
    return { synced: true };
  } catch {
    return { synced: false, reason: 'network_error' };
  }
}

export async function enqueueAndSyncEvent(event) {
  const existing = await chrome.storage.local.get(STORAGE_QUEUE_KEY);
  const queue = Array.isArray(existing[STORAGE_QUEUE_KEY]) ? existing[STORAGE_QUEUE_KEY] : [];
  const res = await writeSecurityEventToFirestore(event);
  if (!res.synced) {
    queue.push(event);
    await chrome.storage.local.set({ [STORAGE_QUEUE_KEY]: queue.slice(-200) });
  } else if (queue.length > 0) {
    await flushPendingEvents();
  }
  return res;
}

export async function flushPendingEvents() {
  const data = await chrome.storage.local.get(STORAGE_QUEUE_KEY);
  const queue = Array.isArray(data[STORAGE_QUEUE_KEY]) ? data[STORAGE_QUEUE_KEY] : [];
  if (queue.length === 0) return { flushed: 0, remaining: 0 };

  const remaining = [];
  let flushed = 0;
  for (const evt of queue) {
    const res = await writeSecurityEventToFirestore(evt);
    if (res.synced) {
      flushed += 1;
    } else {
      remaining.push(evt);
    }
  }
  await chrome.storage.local.set({ [STORAGE_QUEUE_KEY]: remaining });
  return { flushed, remaining: remaining.length };
}

export async function uploadConsentCaptureToStorage(
  blob,
  domain,
  triggerEvent,
  targetUrl = '',
  thumbnailDataUrl = '',
  existingCaptureId = ''
) {
  if (!isConfigured()) return null;
  const session = await refreshIdTokenIfNeeded();
  if (!session || !session.idToken || !session.uid) return null;

  const captureId = existingCaptureId || generateId('cap');
  const storagePath = `users/${session.uid}/captures/${captureId}.jpg`;
  const uploadUrl = `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(
    FIREBASE_CONFIG.storageBucket
  )}/o?uploadType=media&name=${encodeURIComponent(storagePath)}`;

  let storageOk = false;
  try {
    const upRes = await fetch(uploadUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.idToken}`,
        'Content-Type': 'image/jpeg',
      },
      body: blob,
    });
    storageOk = upRes.ok;
  } catch {
    storageOk = false;
  }

  // Always commit capture metadata (plus bounded thumbnail fallback if Storage failed/unpublished)
  const dbId = encodeURIComponent(getDbId());
  const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    FIREBASE_CONFIG.projectId
  )}/databases/${dbId}/documents:commit`;
  const docName = `projects/${FIREBASE_CONFIG.projectId}/databases/${getDbId()}/documents/users/${session.uid}/captures/${captureId}`;

  const fields = {
    ownerId: toFirestoreValue(session.uid),
    storagePath: toFirestoreValue(storagePath),
    triggerEvent: toFirestoreValue(String(triggerEvent || 'ACCESS_OPENED').slice(0, 40)),
    domain: toFirestoreValue(String(domain || 'google.com').slice(0, 120)),
    source: toFirestoreValue('extension'),
    consentAcknowledged: toFirestoreValue(true),
    createdAt: { timestampValue: new Date().toISOString() },
  };
  if (targetUrl) fields.targetUrl = toFirestoreValue(String(targetUrl).slice(0, 512));

  if (
    !storageOk &&
    typeof thumbnailDataUrl === 'string' &&
    thumbnailDataUrl.length <= 64500 &&
    /^data:image\/(jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(thumbnailDataUrl)
  ) {
    fields.thumbnailDataUrl = toFirestoreValue(thumbnailDataUrl);
  }

  try {
    const commitRes = await fetch(commitUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        writes: [
          {
            update: {
              name: docName,
              fields,
            },
            currentDocument: { exists: false },
            updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
          },
        ],
      }),
    });
    if (!commitRes.ok) return null;
    return { captureId, storagePath, storageUploaded: storageOk };
  } catch {
    return null;
  }
}

export async function enqueueCaptureSync(captureItem) {
  const existing = await chrome.storage.local.get(STORAGE_CAPTURE_QUEUE_KEY);
  const queue = Array.isArray(existing[STORAGE_CAPTURE_QUEUE_KEY])
    ? existing[STORAGE_CAPTURE_QUEUE_KEY]
    : [];
  queue.push(captureItem);
  await chrome.storage.local.set({ [STORAGE_CAPTURE_QUEUE_KEY]: queue.slice(-15) });
}

export async function flushPendingCaptures() {
  const data = await chrome.storage.local.get(STORAGE_CAPTURE_QUEUE_KEY);
  const queue = Array.isArray(data[STORAGE_CAPTURE_QUEUE_KEY])
    ? data[STORAGE_CAPTURE_QUEUE_KEY]
    : [];
  if (queue.length === 0) return { flushed: 0, remaining: 0 };

  const remaining = [];
  let flushed = 0;
  for (const item of queue) {
    try {
      const resp = await fetch(item.dataUrl);
      const blob = await resp.blob();
      const uploaded = await uploadConsentCaptureToStorage(
        blob,
        item.domain,
        item.triggerEvent,
        item.targetUrl,
        item.thumbnailDataUrl || '',
        item.id
      );
      if (uploaded) {
        flushed += 1;
      } else {
        remaining.push(item);
      }
    } catch {
      remaining.push(item);
    }
  }
  await chrome.storage.local.set({ [STORAGE_CAPTURE_QUEUE_KEY]: remaining });
  return { flushed, remaining: remaining.length };
}

export async function syncSettingsToCloud(settings) {
  if (!isConfigured()) return false;
  const session = await refreshIdTokenIfNeeded();
  if (!session || !session.idToken || !session.uid) return false;

  const dbId = encodeURIComponent(getDbId());
  const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    FIREBASE_CONFIG.projectId
  )}/databases/${dbId}/documents:commit`;
  const docName = `projects/${FIREBASE_CONFIG.projectId}/databases/${getDbId()}/documents/users/${session.uid}/settings/default`;

  const fields = {
    ownerId: toFirestoreValue(session.uid),
    protectionEnabled: toFirestoreValue(Boolean(settings.protectionEnabled)),
    autoLockTabSwitch: toFirestoreValue(Boolean(settings.autoLockTabSwitch)),
    autoLockWindowBlur: toFirestoreValue(Boolean(settings.autoLockWindowBlur)),
    inactivityTimeoutSec: toFirestoreValue(
      [30, 60, 300, 900].includes(settings.inactivityTimeoutSec)
        ? settings.inactivityTimeoutSec
        : 300
    ),
    cameraConsentEnabled: toFirestoreValue(Boolean(settings.cameraConsentEnabled)),
    retentionDays: toFirestoreValue(
      [7, 30, 90].includes(settings.retentionDays) ? settings.retentionDays : 30
    ),
    appearance: toFirestoreValue(
      ['light', 'dark', 'system'].includes(settings.appearance) ? settings.appearance : 'system'
    ),
    protectedDomains: toFirestoreValue(
      (Array.isArray(settings.protectedDomains) && settings.protectedDomains.length > 0
        ? settings.protectedDomains
        : DEFAULT_SETTINGS.protectedDomains
      ).slice(0, 16)
    ),
    updatedAt: { timestampValue: new Date().toISOString() },
  };

  try {
    const res = await fetch(commitUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        writes: [
          {
            update: { name: docName, fields },
            updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
          },
        ],
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function fetchCloudSettingsFromFirestore() {
  if (!isConfigured()) return null;
  const session = await refreshIdTokenIfNeeded();
  if (!session || !session.idToken || !session.uid) return null;

  const dbId = encodeURIComponent(getDbId());
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    FIREBASE_CONFIG.projectId
  )}/databases/${dbId}/documents/users/${encodeURIComponent(session.uid)}/settings/default`;
  try {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${session.idToken}` },
    });
    if (!res.ok) return null;
    const doc = await res.json();
    const f = doc.fields;
    if (!f) return null;
    return {
      settingsVersion: 2,
      protectionEnabled: Boolean(fromFirestoreValue(f.protectionEnabled)),
      autoLockTabSwitch: Boolean(fromFirestoreValue(f.autoLockTabSwitch)),
      autoLockWindowBlur: Boolean(fromFirestoreValue(f.autoLockWindowBlur)),
      inactivityTimeoutSec: Number(fromFirestoreValue(f.inactivityTimeoutSec) || 300),
      cameraConsentEnabled: Boolean(fromFirestoreValue(f.cameraConsentEnabled)),
      retentionDays: Number(fromFirestoreValue(f.retentionDays) || 30),
      appearance: String(fromFirestoreValue(f.appearance) || 'system'),
      protectedDomains: fromFirestoreValue(f.protectedDomains) || DEFAULT_SETTINGS.protectedDomains,
    };
  } catch {
    return null;
  }
}
