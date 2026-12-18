import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  deleteObject,
  getDownloadURL,
  getStorage,
  ref,
  uploadBytes,
} from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  DEFAULT_IRIS_SETTINGS,
  type IrisSettings,
  type SecurityEvent,
  type VerificationCapture,
  generateSafeId,
} from './irisEngine';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const storage = getStorage(app);

const storageUrlCache = new Map<string, string>();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(): Promise<{
  reachable: boolean;
  errorMessage?: string;
}> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return { reachable: true };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('the client is offline')) {
      return { reachable: false, errorMessage: 'Client offline or Firebase unreachable.' };
    }
    return { reachable: true };
  }
}

export async function signInWithGoogleOwner(): Promise<User> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const result = await signInWithPopup(auth, provider);
  await ensureOwnerProfile(result.user);
  return result.user;
}

export async function signOutOwner(): Promise<void> {
  await signOut(auth);
}

export async function buildExtensionPairingPayload(user: User): Promise<{
  session: {
    uid: string;
    email: string;
    idToken: string;
    refreshToken: string;
    expiresAt: number;
  };
  pairingCode: string;
}> {
  const idToken = await user.getIdToken(true);
  const refreshToken = user.refreshToken || '';
  const session = {
    uid: user.uid,
    email: user.email || 'owner@example.com',
    idToken,
    refreshToken,
    expiresAt: Date.now() + 55 * 60 * 1000,
  };
  const pairingCode = btoa(
    JSON.stringify({
      ...session,
      appUrl: typeof window !== 'undefined' ? window.location.origin : '',
    })
  );
  return { session, pairingCode };
}

export async function ensureOwnerProfile(user: User): Promise<void> {
  const userPath = `users/${user.uid}`;
  const refDoc = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(refDoc);
    if (!snap.exists()) {
      await setDoc(refDoc, {
        uid: user.uid,
        email: (user.email || 'owner@example.com').slice(0, 254),
        displayName: (user.displayName || 'Iris Owner').slice(0, 120),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(
        refDoc,
        {
          email: (user.email || 'owner@example.com').slice(0, 254),
          displayName: (user.displayName || 'Iris Owner').slice(0, 120),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export async function saveCloudSettings(uid: string, settings: IrisSettings): Promise<void> {
  const path = `users/${uid}/settings/default`;
  try {
    await setDoc(doc(db, 'users', uid, 'settings', 'default'), {
      ownerId: uid,
      protectionEnabled: Boolean(settings.protectionEnabled),
      autoLockTabSwitch: Boolean(settings.autoLockTabSwitch),
      autoLockWindowBlur: Boolean(settings.autoLockWindowBlur),
      inactivityTimeoutSec: [30, 60, 300, 900].includes(settings.inactivityTimeoutSec)
        ? settings.inactivityTimeoutSec
        : 300,
      cameraConsentEnabled: Boolean(settings.cameraConsentEnabled),
      retentionDays: [7, 30, 90].includes(settings.retentionDays)
        ? settings.retentionDays
        : 30,
      appearance: ['light', 'dark', 'system'].includes(settings.appearance)
        ? settings.appearance
        : 'system',
      protectedDomains: (settings.protectedDomains.length > 0
        ? settings.protectedDomains
        : DEFAULT_IRIS_SETTINGS.protectedDomains
      ).slice(0, 16),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadCloudSettings(uid: string): Promise<IrisSettings | null> {
  const path = `users/${uid}/settings/default`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'settings', 'default'));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      settingsVersion: 2,
      protectionEnabled: Boolean(d.protectionEnabled),
      autoLockTabSwitch: Boolean(d.autoLockTabSwitch),
      autoLockWindowBlur: Boolean(d.autoLockWindowBlur),
      inactivityTimeoutSec: ([30, 60, 300, 900].includes(d.inactivityTimeoutSec)
        ? d.inactivityTimeoutSec
        : 300) as IrisSettings['inactivityTimeoutSec'],
      cameraConsentEnabled: Boolean(d.cameraConsentEnabled),
      retentionDays: ([7, 30, 90].includes(d.retentionDays)
        ? d.retentionDays
        : 30) as IrisSettings['retentionDays'],
      appearance: (['light', 'dark', 'system'].includes(d.appearance)
        ? d.appearance
        : 'system') as IrisSettings['appearance'],
      protectedDomains: Array.isArray(d.protectedDomains)
        ? d.protectedDomains
        : DEFAULT_IRIS_SETTINGS.protectedDomains,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function pushSecurityEventToCloud(
  uid: string,
  evt: SecurityEvent
): Promise<void> {
  const path = `users/${uid}/securityEvents/${evt.id}`;
  const payload: Record<string, unknown> = {
    ownerId: uid,
    eventType: evt.eventType,
    domain: (evt.domain || 'iris.simulator').slice(0, 120),
    attemptCount: Math.max(0, Math.min(100, Number(evt.attemptCount || 0))),
    lockoutDurationSec: Math.max(0, Math.min(3600, Number(evt.lockoutDurationSec || 0))),
    source: evt.source === 'extension' ? 'extension' : 'web_simulator',
    createdAt: serverTimestamp(),
  };
  if (evt.accountHint) {
    payload.accountHint = evt.accountHint.slice(0, 40);
  }
  if (evt.captureId && /^[a-zA-Z0-9_-]+$/.test(evt.captureId)) {
    payload.captureId = evt.captureId.slice(0, 128);
  }
  if (evt.targetUrl) {
    payload.targetUrl = evt.targetUrl.slice(0, 512);
  }

  try {
    await setDoc(doc(db, 'users', uid, 'securityEvents', evt.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

function mapSecurityEventDoc(docSnap: { id: string; data: () => Record<string, any> }): SecurityEvent {
  const d = docSnap.data();
  const ts = d.createdAt?.toMillis ? d.createdAt.toMillis() : Date.now();
  return {
    id: docSnap.id,
    eventType: d.eventType,
    domain: d.domain,
    accountHint: d.accountHint,
    targetUrl: d.targetUrl,
    attemptCount: Number(d.attemptCount || 0),
    lockoutDurationSec: Number(d.lockoutDurationSec || 0),
    source: d.source === 'extension' ? 'extension' : 'web_simulator',
    captureId: d.captureId,
    createdAtMs: ts,
    synced: true,
  };
}

export async function fetchCloudSecurityEvents(uid: string): Promise<SecurityEvent[]> {
  const path = `users/${uid}/securityEvents`;
  try {
    const q = query(
      collection(db, 'users', uid, 'securityEvents'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map(mapSecurityEventDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeCloudSecurityEvents(
  uid: string,
  onEvents: (events: SecurityEvent[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const q = query(
    collection(db, 'users', uid, 'securityEvents'),
    where('ownerId', '==', uid),
    orderBy('createdAt', 'desc'),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      onEvents(snap.docs.map(mapSecurityEventDoc));
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export async function deleteCloudSecurityEvent(uid: string, eventId: string): Promise<void> {
  const path = `users/${uid}/securityEvents/${eventId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'securityEvents', eventId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

async function createCompactThumbnailDataUrl(blob: Blob): Promise<string | undefined> {
  try {
    const bmp = await createImageBitmap(blob);
    const scale = Math.min(1, 280 / bmp.width);
    const w = Math.max(1, Math.round(bmp.width * scale));
    const h = Math.max(1, Math.round(bmp.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bmp.close();
      return undefined;
    }
    ctx.drawImage(bmp, 0, 0, w, h);
    bmp.close();
    const compact = canvas.toDataURL('image/jpeg', 0.52);
    return compact.length <= 64500 ? compact : undefined;
  } catch {
    return undefined;
  }
}

export async function uploadConsentCaptureToCloud(
  uid: string,
  blob: Blob,
  domain: string,
  triggerEvent: string,
  targetUrl?: string
): Promise<VerificationCapture> {
  const captureId = generateSafeId('cap');
  const storagePath = `users/${uid}/captures/${captureId}.jpg`;
  const storageRef = ref(storage, storagePath);
  let downloadUrl: string | undefined;

  try {
    await uploadBytes(storageRef, blob, { contentType: 'image/jpeg' });
    downloadUrl = await getDownloadURL(storageRef);
    storageUrlCache.set(storagePath, downloadUrl);
  } catch {
    // Storage rules may not yet be published; fallback stores bounded thumbnailDataUrl in Firestore
  }

  let thumbnailDataUrl: string | undefined;
  if (!downloadUrl) {
    thumbnailDataUrl = await createCompactThumbnailDataUrl(blob);
  }

  const metaPath = `users/${uid}/captures/${captureId}`;
  const metaPayload: Record<string, unknown> = {
    ownerId: uid,
    storagePath,
    triggerEvent: triggerEvent.slice(0, 40),
    domain: domain.slice(0, 120),
    source: 'web_simulator',
    consentAcknowledged: true,
    createdAt: serverTimestamp(),
  };
  if (targetUrl) {
    metaPayload.targetUrl = targetUrl.slice(0, 512);
  }
  if (thumbnailDataUrl) {
    metaPayload.thumbnailDataUrl = thumbnailDataUrl;
  }

  try {
    await setDoc(doc(db, 'users', uid, 'captures', captureId), metaPayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, metaPath);
  }

  return {
    id: captureId,
    storagePath,
    downloadUrl,
    thumbnailDataUrl,
    triggerEvent,
    domain,
    targetUrl: targetUrl?.slice(0, 512),
    source: 'web_simulator',
    consentAcknowledged: true,
    createdAtMs: Date.now(),
  };
}

async function resolveCaptureDocs(
  docs: Array<{ id: string; data: () => Record<string, any> }>
): Promise<VerificationCapture[]> {
  const list: VerificationCapture[] = [];
  for (const docSnap of docs) {
    const d = docSnap.data();
    let downloadUrl = d.storagePath ? storageUrlCache.get(d.storagePath) : undefined;
    if (!downloadUrl && d.storagePath && !d.thumbnailDataUrl) {
      try {
        downloadUrl = await getDownloadURL(ref(storage, d.storagePath));
        storageUrlCache.set(d.storagePath, downloadUrl);
      } catch {
        downloadUrl = undefined;
      }
    }
    list.push({
      id: docSnap.id,
      storagePath: d.storagePath,
      downloadUrl,
      thumbnailDataUrl: d.thumbnailDataUrl,
      triggerEvent: d.triggerEvent,
      domain: d.domain,
      targetUrl: d.targetUrl,
      source: d.source === 'extension' ? 'extension' : 'web_simulator',
      consentAcknowledged: Boolean(d.consentAcknowledged),
      createdAtMs: d.createdAt?.toMillis ? d.createdAt.toMillis() : Date.now(),
    });
  }
  return list;
}

export async function fetchCloudCaptures(uid: string): Promise<VerificationCapture[]> {
  const path = `users/${uid}/captures`;
  try {
    const q = query(
      collection(db, 'users', uid, 'captures'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(40)
    );
    const snap = await getDocs(q);
    return resolveCaptureDocs(snap.docs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeCloudCaptures(
  uid: string,
  onCaptures: (captures: VerificationCapture[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const q = query(
    collection(db, 'users', uid, 'captures'),
    where('ownerId', '==', uid),
    orderBy('createdAt', 'desc'),
    limit(40)
  );
  return onSnapshot(
    q,
    async (snap) => {
      try {
        const list = await resolveCaptureDocs(snap.docs);
        onCaptures(list);
      } catch (err) {
        if (onError) onError(err);
      }
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export async function deleteCloudCapture(
  uid: string,
  capture: VerificationCapture
): Promise<void> {
  const path = `users/${uid}/captures/${capture.id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'captures', capture.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
  try {
    await deleteObject(ref(storage, capture.storagePath));
  } catch {
    // Ignore if already removed or storage offline
  }
}
