import assert from 'node:assert/strict';
import fs from 'node:fs';
import { hashPassword, verifyPassword } from '../extension/crypto.js';
import {
  PROTECTED_DOMAINS,
  extractAccountHint,
  isProtectedUrl,
} from '../extension/shared.js';

async function run() {
  // 1. Manifest V3 structural check
  const manifest = JSON.parse(fs.readFileSync('extension/manifest.json', 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.commands['lock-all-tabs'].suggested_key.default, 'Alt+Shift+L');
  for (const iconSize of ['16', '32', '48', '128']) {
    assert.ok(fs.existsSync(`extension/${manifest.icons[iconSize]}`), `Missing icon ${iconSize}`);
  }

  // 2. Web Crypto PBKDF2 hashing & modification
  const rec1 = await hashPassword('AlphaVault!2026');
  assert.equal(await verifyPassword('AlphaVault!2026', rec1), true);
  assert.equal(await verifyPassword('WrongPass!2026', rec1), false);
  const rec2 = await hashPassword('BetaVault#2026');
  assert.equal(await verifyPassword('AlphaVault!2026', rec2), false);
  assert.equal(await verifyPassword('BetaVault#2026', rec2), true);

  // 3. All 8 protected domains + deep links + multi-account + search isolation
  assert.equal(PROTECTED_DOMAINS.length, 8);
  assert.equal(isProtectedUrl('https://mail.google.com/mail/u/1/#inbox/FMfcgzQX'), true);
  assert.equal(isProtectedUrl('https://photos.google.com/share/AF1QipN?key=1'), true);
  assert.equal(isProtectedUrl('https://drive.google.com/file/d/1A2B/view?usp=sharing'), true);
  assert.equal(isProtectedUrl('https://docs.google.com/document/d/123/edit'), true);
  assert.equal(isProtectedUrl('https://sheets.google.com/spreadsheets/d/456/edit'), true);
  assert.equal(isProtectedUrl('https://slides.google.com/presentation/d/789/edit'), true);
  assert.equal(isProtectedUrl('https://accounts.google.com/AccountChooser'), true);
  assert.equal(isProtectedUrl('https://myaccount.google.com/security'), true);
  assert.equal(isProtectedUrl('https://www.google.com/search?q=gmail'), false);
  assert.equal(isProtectedUrl('https://example.com/'), false);

  assert.equal(extractAccountHint('https://mail.google.com/mail/u/2/#inbox'), 'u/2');
  assert.equal(extractAccountHint('https://drive.google.com/drive?authuser=3'), 'authuser=3');

  console.log('ALL EXTENSION CORE TESTS PASSED (Manifest V3, Web Crypto PBKDF2, 8 Domains, Multi-Account)');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
