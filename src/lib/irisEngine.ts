// Iris Core Security Engine: Web Crypto PBKDF2, URL Protection Matcher, Offline Queue

export const PROTECTED_DOMAINS = [
  'mail.google.com',
  'photos.google.com',
  'drive.google.com',
  'docs.google.com',
  'sheets.google.com',
  'slides.google.com',
  'accounts.google.com',
  'myaccount.google.com',
] as const;

export type EventType =
  | 'ACCESS_ATTEMPT'
  | 'AUTH_SUCCESS'
  | 'AUTH_FAILURE'
  | 'LOCKOUT_TRIGGERED'
  | 'AUTO_LOCK_TAB_SWITCH'
  | 'AUTO_LOCK_WINDOW_BLUR'
  | 'AUTO_LOCK_INACTIVITY'
  | 'MANUAL_LOCK_ALL'
  | 'PASSWORD_CHANGED'
  | 'SETTINGS_UPDATED';

export type AppearanceMode = 'light' | 'dark' | 'system';

export interface IrisSettings {
  settingsVersion?: number;
  protectionEnabled: boolean;
  autoLockTabSwitch: boolean;
  autoLockWindowBlur: boolean;
  inactivityTimeoutSec: 30 | 60 | 300 | 900;
  cameraConsentEnabled: boolean;
  retentionDays: 7 | 30 | 90;
  appearance: AppearanceMode;
  protectedDomains: string[];
}

export interface PasswordRecord {
  algorithm: 'PBKDF2-SHA256';
  iterations: number;
  salt: string;
  hash: string;
  updatedAt: number;
}

export interface SecurityEvent {
  id: string;
  eventType: EventType;
  domain: string;
  accountHint?: string;
  targetUrl?: string;
  attemptCount: number;
  lockoutDurationSec: number;
  source: 'extension' | 'web_simulator';
  captureId?: string;
  createdAtMs: number;
  synced: boolean;
}

export interface VerificationCapture {
  id: string;
  storagePath: string;
  previewDataUrl?: string;
  downloadUrl?: string;
  thumbnailDataUrl?: string;
  triggerEvent: string;
  domain: string;
  targetUrl?: string;
  source?: 'extension' | 'web_simulator';
  consentAcknowledged: boolean;
  createdAtMs: number;
}

export interface SimulatedTab {
  id: string;
  url: string;
  domain: string;
  accountHint: string;
  title: string;
  locked: boolean;
  unlockedAt: number | null;
  history: string[];
  historyIndex: number;
  scenarioLabel: string;
}

export const DEFAULT_IRIS_SETTINGS: IrisSettings = {
  settingsVersion: 2,
  protectionEnabled: true,
  autoLockTabSwitch: true,
  autoLockWindowBlur: true,
  inactivityTimeoutSec: 300,
  cameraConsentEnabled: true,
  retentionDays: 30,
  appearance: 'system',
  protectedDomains: [...PROTECTED_DOMAINS],
};

export const PBKDF2_ITERATIONS = 210000;
export const MAX_FAILED_ATTEMPTS = 5;
export const LOCKOUT_DURATION_MS = 30000;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export async function hashMasterPassword(password: string): Promise<PasswordRecord> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return {
    algorithm: 'PBKDF2-SHA256',
    iterations: PBKDF2_ITERATIONS,
    salt: bytesToBase64(salt),
    hash: bytesToBase64(new Uint8Array(derived)),
    updatedAt: Date.now(),
  };
}

export async function verifyMasterPassword(password: string, record: PasswordRecord | null): Promise<boolean> {
  if (!record || !record.salt || !record.hash) return false;
  const salt = base64ToBytes(record.salt);
  const expected = base64ToBytes(record.hash);
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations: record.iterations || PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    expected.length * 8
  );
  return constantTimeEqual(new Uint8Array(derived), expected);
}

export function extractDomain(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function isUrlProtected(rawUrl: string, domains: readonly string[] = PROTECTED_DOMAINS): boolean {
  const host = extractDomain(rawUrl);
  if (!host) return false;
  return domains.includes(host);
}

export function extractAccountHint(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const uMatch = parsed.pathname.match(/\/u\/(\d+)\b/);
    if (uMatch) return `u/${uMatch[1]}`;
    const authuser = parsed.searchParams.get('authuser');
    if (authuser && /^\d+$/.test(authuser)) return `authuser=${authuser}`;
    return 'primary';
  } catch {
    return 'primary';
  }
}

export function generateSafeId(prefix = 'evt'): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${Date.now()}_${hex}`;
}

export const STORAGE_KEYS = {
  PASSWORD: 'iris_web_master_password',
  SETTINGS: 'iris_web_settings',
  EVENTS: 'iris_web_events',
  CAPTURES: 'iris_web_captures',
  FAILED_ATTEMPTS: 'iris_web_failed_attempts',
  LOCKOUT_UNTIL: 'iris_web_lockout_until',
} as const;

export function loadLocalJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function saveLocalJson<T>(key: string, val: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // Storage full or disabled
  }
}
