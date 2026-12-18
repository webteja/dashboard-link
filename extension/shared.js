// Shared domain matching & sanitization helpers for Iris – Private Tabs
export const PROTECTED_DOMAINS = [
  'mail.google.com',
  'photos.google.com',
  'drive.google.com',
  'docs.google.com',
  'sheets.google.com',
  'slides.google.com',
  'accounts.google.com',
  'myaccount.google.com',
];

export const DEFAULT_APP_DASHBOARD_URL =
  'https://ais-dev-37lo2zoqvmxg44wdvoaj4b-708070355427.asia-east1.run.app';

export const DEFAULT_SETTINGS = {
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

export function extractHostname(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function isProtectedUrl(rawUrl, allowedDomains = PROTECTED_DOMAINS) {
  const host = extractHostname(rawUrl);
  if (!host) return false;
  return allowedDomains.includes(host);
}

export function extractAccountHint(rawUrl) {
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

export function buildLockScreenUrl(targetUrl, tabId) {
  const lockBase = chrome.runtime.getURL('lock.html');
  const params = new URLSearchParams();
  params.set('target', targetUrl);
  if (typeof tabId === 'number') params.set('tabId', String(tabId));
  const host = extractHostname(targetUrl);
  if (host) params.set('domain', host);
  return `${lockBase}?${params.toString()}`;
}

export function generateId(prefix = 'evt') {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${Date.now()}_${hex}`;
}
