# Iris – Private Tabs (Chrome Extension MV3)

## Chrome Installation (Developer Mode)
1. Open Google Chrome and navigate to `chrome://extensions`.
2. Toggle **Developer mode** ON in the top-right corner.
3. Click **Load unpacked** and select this `extension/` folder.
4. Pin **Iris – Private Tabs** to your toolbar and open a protected Google service (such as `mail.google.com`) to create your Master Password.

## Protected Services
- `mail.google.com`
- `photos.google.com`
- `drive.google.com`
- `docs.google.com`
- `sheets.google.com`
- `slides.google.com`
- `accounts.google.com`
- `myaccount.google.com`

## Keyboard Shortcut
- **Quick Lock All Protected Tabs**: `Alt + Shift + L`

## Firebase Setup
1. Review `firebase-config.js` (or copy `firebase-config.example.js` to `firebase-config.js` with your Firebase Web App credentials).
2. Deploy `firestore.rules` and `storage.rules` to your Firebase project.
3. Enable Google Sign-In in Firebase Authentication.

## Known Chrome Platform Limitations
- **Extension Removal / DevTools**: Standard Chrome extensions cannot block a user from visiting `chrome://extensions` to disable/remove the extension or opening Chrome Guest/Incognito profiles unless managed via Chrome Enterprise policies.
- **Pre-Navigation Paint Frame**: In rare high-speed local restores, Chrome may begin dispatching navigation before `webNavigation.onBeforeNavigate` completes redirect; `content_shield.js` runs at `document_start` to conceal the DOM before first paint as defense-in-depth.
- **MV3 Remote Code Policy**: Manifest V3 prohibits external `<script>` tags (such as the Firebase Web SDK CDN). Iris uses MV3-compliant direct REST calls in `lib/firebase-rest.js` for Firestore & Storage synchronization.
- **Offline Auth**: Master password verification uses local Web Crypto API PBKDF2-SHA256 (210,000 iterations) and always works offline. Cloud sync queues events locally until connectivity resumes.
