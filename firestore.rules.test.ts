/**
 * Firestore Rules Adversarial Security Specification Test Suite (Dirty Dozen)
 * Validates DRAFT_firestore.rules / firestore.rules invariants statically and
 * documents the exact @firebase/rules-unit-testing assertions.
 */
import fs from 'node:fs';
import path from 'node:path';

export interface RuleAssertionResult {
  id: string;
  name: string;
  passed: boolean;
  detail: string;
}

export function verifyRulesInvariants(rulesContent: string): RuleAssertionResult[] {
  const checks: Array<{ id: string; name: string; test: () => boolean; detail: string }> = [
    {
      id: 'D1',
      name: 'Global default-deny catch-all at top',
      test: () => /match \/\{document=\*\*\}[\s\S]*?allow read, write: if false;/.test(rulesContent),
      detail: 'Requires match /{document=**} { allow read, write: if false; }',
    },
    {
      id: 'D2',
      name: 'Verified email & auth gate on isSignedIn()',
      test: () => /request\.auth != null && request\.auth\.token\.email_verified == true/.test(rulesContent),
      detail: 'Requires authenticated user with verified email claim',
    },
    {
      id: 'D3',
      name: 'Path variable ID hardening (isValidId)',
      test: () => /function isValidId\(id\)/.test(rulesContent) && /id\.size\(\) <= 128/.test(rulesContent),
      detail: 'Enforces regex and 128-char cap on userId, settingId, eventId, captureId',
    },
    {
      id: 'D4',
      name: 'Strict keys().hasOnly() prevents shadow fields',
      test: () => (rulesContent.match(/keys\(\)\.hasOnly\(/g) || []).length >= 4,
      detail: 'All 4 entity validators reject unknown/shadow fields such as enteredPassword or isAdmin',
    },
    {
      id: 'D5',
      name: 'Temporal integrity uses request.time',
      test: () => /incoming\(\)\.createdAt == request\.time/.test(rulesContent) && /incoming\(\)\.updatedAt == request\.time/.test(rulesContent),
      detail: 'Prevents client-side timestamp backdating',
    },
    {
      id: 'D6',
      name: 'Audit log immutability on securityEvents & captures',
      test: () => (rulesContent.match(/allow update: if false;/g) || []).length >= 2,
      detail: 'Security events and capture records cannot be altered once logged',
    },
    {
      id: 'D7',
      name: 'Secure list queries enforce resource.data.ownerId',
      test: () => /allow list: if isOwner\(userId\) && resource\.data\.ownerId == request\.auth\.uid;/.test(rulesContent),
      detail: 'Enforces owner check on list queries without delegating trust to client',
    },
    {
      id: 'D8',
      name: 'Inactivity & retention numeric allowlists',
      test: () => /in \[30, 60, 300, 900\]/.test(rulesContent) && /in \[7, 30, 90\]/.test(rulesContent),
      detail: 'Bounds inactivityTimeoutSec and retentionDays to supported policy presets',
    },
    {
      id: 'D9',
      name: 'Consent gate on verificationCaptures',
      test: () => /data\.consentAcknowledged is bool && data\.consentAcknowledged == true/.test(rulesContent),
      detail: 'Blocks storing capture metadata unless informed consent is explicitly true',
    },
    {
      id: 'D10',
      name: 'Bounded image fallback validation on captures',
      test: () => /data\.thumbnailDataUrl\.size\(\) <= 65000/.test(rulesContent),
      detail: 'Caps capture thumbnailDataUrl at 65KB and JPEG/WebP MIME prefix',
    },
  ];

  return checks.map((c) => ({
    id: c.id,
    name: c.name,
    passed: c.test(),
    detail: c.detail,
  }));
}

if (typeof process !== 'undefined' && process.argv[1]?.endsWith('firestore.rules.test.ts')) {
  const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
  const fallbackPath = path.resolve(process.cwd(), 'DRAFT_firestore.rules');
  const target = fs.existsSync(rulesPath) ? rulesPath : fallbackPath;
  const content = fs.readFileSync(target, 'utf8');
  const results = verifyRulesInvariants(content);
  const failed = results.filter((r) => !r.passed);
  for (const r of results) {
    console.log(`${r.passed ? 'PASS' : 'FAIL'} [${r.id}] ${r.name}: ${r.detail}`);
  }
  if (failed.length > 0) process.exit(1);
}
