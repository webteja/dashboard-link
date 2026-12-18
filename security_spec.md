# Iris – Private Tabs Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Strict Owner Isolation**: Every document in `/users/{userId}`, `/users/{userId}/settings/{settingId}`, `/users/{userId}/securityEvents/{eventId}`, and `/users/{userId}/captures/{captureId}` can ONLY be read, created, updated, or deleted by the authenticated owner (`request.auth.uid == userId` and `request.auth.token.email_verified == true`).
2. **Zero Sensitive Credential Storage**: No Firestore document or Storage object may ever accept or store master passwords, PBKDF2 hashes, Google account passwords, cookies, session tokens, or Google Workspace file/email contents. Shadow fields are rejected via strict `keys().hasOnly(...)` validation blueprints.
3. **Immutable Audit Log & Temporal Integrity**: `securityEvents` and `captures` enforce `createdAt == request.time` on creation and forbid client updates (`allow update: if false`), ensuring audit logs cannot be backdated or tampered with (only owner deletion for retention/privacy control is allowed).
4. **Path Variable & Payload Hardening**: All path variables (`userId`, `settingId`, `eventId`, `captureId`) must pass `isValidId()` (`<= 128` chars, `^[a-zA-Z0-9_\-]+$`), and all strings enforce bounded `.size()`.
5. **Bounded Configuration Values**: `inactivityTimeoutSec` is restricted to `[30, 60, 300, 900]`, `retentionDays` to `[7, 30, 90]`, and `protectedDomains` array is bounded to `<= 16` items with first-element type validation.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Read/List**: Anonymous request to `GET /users/alice/securityEvents/evt1` -> `PERMISSION_DENIED`.
2. **Cross-Tenant Read**: User `bob` (`uid: "bob"`) attempts `LIST /users/alice/securityEvents` -> `PERMISSION_DENIED`.
3. **Identity Spoofing on Create**: User `bob` creates `/users/bob/securityEvents/evt1` with `ownerId: "alice"` -> `PERMISSION_DENIED`.
4. **Unverified Email Bypass**: Authenticated user with `email_verified: false` writes to `/users/bob/settings/default` -> `PERMISSION_DENIED`.
5. **Shadow / Ghost Field Injection**: User `alice` sends `isAdmin: true` or `enteredPassword: "secret"` in `securityEvents` -> `PERMISSION_DENIED`.
6. **Temporal Backdating**: User `alice` sends `createdAt` equal to yesterday instead of `request.time` -> `PERMISSION_DENIED`.
7. **Audit Log Tampering**: User `alice` attempts `UPDATE` on an existing `/users/alice/securityEvents/evt1` to alter `attemptCount` -> `PERMISSION_DENIED`.
8. **ID Poisoning**: User `alice` writes to `/users/alice/securityEvents/<1500-char-string>` or `/users/alice/securityEvents/bad$id` -> `PERMISSION_DENIED`.
9. **Resource Exhaustion (1MB String)**: User `alice` writes a 50,000-char `domain` string -> `PERMISSION_DENIED`.
10. **Invalid Inactivity Timer**: User `alice` updates `settings/default` with `inactivityTimeoutSec: 999999` -> `PERMISSION_DENIED`.
11. **Unbounded Array Bomb**: User `alice` writes 50 items into `protectedDomains` -> `PERMISSION_DENIED`.
12. **Unconsented Capture Record**: User `alice` writes `/users/alice/captures/cap1` with `consentAcknowledged: false` -> `PERMISSION_DENIED`.
