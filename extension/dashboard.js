let adminPasswordVerified = null;
let currentSettings = null;
let appDashboardUrl = 'https://ais-dev-37lo2zoqvmxg44wdvoaj4b-708070355427.asia-east1.run.app';

const gateOverlay = document.getElementById('gateOverlay');
const gateForm = document.getElementById('gateForm');
const gatePassword = document.getElementById('gatePassword');
const gateError = document.getElementById('gateError');
const summaryMeta = document.getElementById('summaryMeta');
const protectionEnabled = document.getElementById('protectionEnabled');
const autoLockTabSwitch = document.getElementById('autoLockTabSwitch');
const autoLockWindowBlur = document.getElementById('autoLockWindowBlur');
const cameraConsentEnabled = document.getElementById('cameraConsentEnabled');
const domainsList = document.getElementById('domainsList');
const activeTabsList = document.getElementById('activeTabsList');
const firebaseBadge = document.getElementById('firebaseBadge');
const policyFeedback = document.getElementById('policyFeedback');
const pwdFeedback = document.getElementById('pwdFeedback');
const pairingFeedback = document.getElementById('pairingFeedback');
const pairingTokenInput = document.getElementById('pairingTokenInput');

function applyTheme(mode) {
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const resolved = mode === 'system' ? (prefersDark ? 'dark' : 'light') : mode;
  document.documentElement.setAttribute('data-theme', resolved);
  document.querySelectorAll('[data-theme-btn]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.themeBtn === mode);
  });
}

function renderDashboard(data) {
  currentSettings = data.settings;
  if (data.appDashboardUrl) appDashboardUrl = data.appDashboardUrl;
  applyTheme(currentSettings.appearance || 'system');

  if (data.hasMasterPassword && !adminPasswordVerified) {
    gateOverlay.hidden = false;
    gatePassword.focus();
  } else {
    gateOverlay.hidden = true;
  }

  summaryMeta.textContent = `${currentSettings.protectionEnabled ? 'Protection Active' : 'Protection Paused'} · ${
    (data.activeProtectedTabs || []).length
  } protected tab(s) · Logs & captures stored remotely in App Dashboard`;

  protectionEnabled.checked = Boolean(currentSettings.protectionEnabled);
  autoLockTabSwitch.checked = Boolean(currentSettings.autoLockTabSwitch);
  autoLockWindowBlur.checked = Boolean(currentSettings.autoLockWindowBlur);
  cameraConsentEnabled.checked = Boolean(currentSettings.cameraConsentEnabled);

  document.querySelectorAll('[data-timeout]').forEach((btn) => {
    btn.classList.toggle(
      'active',
      Number(btn.dataset.timeout) === Number(currentSettings.inactivityTimeoutSec)
    );
  });

  domainsList.innerHTML = '';
  (currentSettings.protectedDomains || []).forEach((d) => {
    const li = document.createElement('li');
    li.textContent = d;
    domainsList.appendChild(li);
  });

  activeTabsList.innerHTML = '';
  const tabs = data.activeProtectedTabs || [];
  if (tabs.length === 0) {
    const p = document.createElement('p');
    p.className = 'muted';
    p.textContent = 'No protected Google tabs are currently open.';
    activeTabsList.appendChild(p);
  } else {
    tabs.forEach((t) => {
      const row = document.createElement('div');
      row.className = 'tab-row';
      const info = document.createElement('span');
      info.textContent = `${t.domain} · ${t.locked ? 'Locked' : 'Unlocked'}`;
      row.appendChild(info);

      if (!t.locked) {
        const btn = document.createElement('button');
        btn.className = 'secondary-btn';
        btn.textContent = 'Lock';
        btn.addEventListener('click', () => {
          chrome.runtime.sendMessage({ type: 'IRIS_LOCK_TAB', tabId: t.id }, loadData);
        });
        row.appendChild(btn);
      }
      activeTabsList.appendChild(row);
    });
  }

  firebaseBadge.textContent = data.firebaseSession?.connected
    ? `Paired (${data.firebaseSession.email || 'Owner'}) · ${data.pendingSyncCount || 0} queued`
    : `Not Paired (${data.pendingEventsCount || 0} events, ${data.pendingCapturesCount || 0} photos queued)`;
}

function loadData() {
  chrome.runtime.sendMessage({ type: 'IRIS_GET_DASHBOARD_DATA' }, (res) => {
    if (res) renderDashboard(res);
  });
}

gateForm.addEventListener('submit', (e) => {
  e.preventDefault();
  gateError.hidden = true;
  const pwd = gatePassword.value;
  chrome.runtime.sendMessage({ type: 'IRIS_VERIFY_ADMIN', password: pwd }, (res) => {
    if (res?.ok) {
      adminPasswordVerified = pwd;
      gateOverlay.hidden = true;
      gatePassword.value = '';
    } else {
      gateError.textContent = res?.error || 'Verification failed.';
      gateError.hidden = false;
    }
  });
});

document.querySelectorAll('[data-timeout]').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (!currentSettings) return;
    currentSettings.inactivityTimeoutSec = Number(btn.dataset.timeout);
    document.querySelectorAll('[data-timeout]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
  });
});

document.querySelectorAll('[data-theme-btn]').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (!currentSettings) return;
    currentSettings.appearance = btn.dataset.themeBtn;
    applyTheme(currentSettings.appearance);
  });
});

document.getElementById('savePolicyBtn').addEventListener('click', () => {
  if (!currentSettings) return;
  const nextSettings = {
    ...currentSettings,
    protectionEnabled: protectionEnabled.checked,
    autoLockTabSwitch: autoLockTabSwitch.checked,
    autoLockWindowBlur: autoLockWindowBlur.checked,
    cameraConsentEnabled: cameraConsentEnabled.checked,
  };
  chrome.runtime.sendMessage(
    {
      type: 'IRIS_UPDATE_SETTINGS',
      adminPassword: adminPasswordVerified || '',
      settings: nextSettings,
    },
    (res) => {
      if (res?.ok) {
        policyFeedback.textContent = 'Settings saved & synced.';
        loadData();
      } else {
        policyFeedback.textContent = res?.error || 'Verification required.';
      }
    }
  );
});

document.getElementById('applyPairingBtn').addEventListener('click', () => {
  const raw = pairingTokenInput.value.trim();
  if (!raw) {
    pairingFeedback.textContent = 'Paste a Pairing Code from your Iris App Dashboard.';
    return;
  }
  try {
    const parsed = JSON.parse(atob(raw));
    if (!parsed.uid || !parsed.refreshToken) {
      pairingFeedback.textContent = 'Invalid pairing code format.';
      return;
    }
    chrome.runtime.sendMessage(
      {
        type: 'IRIS_SET_FIREBASE_SESSION',
        session: {
          uid: parsed.uid,
          email: parsed.email || 'Owner',
          idToken: parsed.idToken || '',
          refreshToken: parsed.refreshToken,
          expiresAt: parsed.expiresAt || 0,
        },
        appDashboardUrl: parsed.appUrl || appDashboardUrl,
      },
      (res) => {
        if (res?.ok) {
          pairingTokenInput.value = '';
          pairingFeedback.textContent = `Paired! Synced ${res.flushedEvents || 0} log(s) and ${
            res.flushedCaptures || 0
          } photo(s) to Firebase.`;
          loadData();
        } else {
          pairingFeedback.textContent = 'Could not store Firebase session.';
        }
      }
    );
  } catch {
    pairingFeedback.textContent = 'Invalid pairing code. Copy a fresh code from your App Dashboard.';
  }
});

document.getElementById('flushSyncBtn').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'IRIS_FLUSH_NOW' }, (res) => {
    if (res?.ok) {
      pairingFeedback.textContent = `Synced ${res.flushedEvents} log(s) & ${res.flushedCaptures} photo(s). Remaining queued: ${
        (res.remainingEvents || 0) + (res.remainingCaptures || 0)
      }.`;
      loadData();
    }
  });
});

document.getElementById('openAppDashBtn').addEventListener('click', () => {
  chrome.tabs.create({ url: appDashboardUrl });
});

document.getElementById('changePasswordForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const currentPassword = document.getElementById('currPwd').value;
  const newPassword = document.getElementById('newPwd').value;
  const confirm = document.getElementById('confirmNewPwd').value;
  if (newPassword !== confirm) {
    pwdFeedback.textContent = 'New passwords do not match.';
    return;
  }
  chrome.runtime.sendMessage(
    { type: 'IRIS_CHANGE_PASSWORD', currentPassword, newPassword },
    (res) => {
      if (res?.ok) {
        adminPasswordVerified = newPassword;
        pwdFeedback.textContent = 'Master password updated securely.';
        e.target.reset();
        loadData();
      } else {
        pwdFeedback.textContent = res?.error || 'Failed to update password.';
      }
    }
  );
});

document.getElementById('lockAllBtn').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'IRIS_LOCK_ALL' }, loadData);
});

const grantCamPermBtn = document.getElementById('grantCamPermBtn');
const camPermStatus = document.getElementById('camPermStatus');
if (grantCamPermBtn) {
  grantCamPermBtn.addEventListener('click', async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      stream.getTracks().forEach((t) => t.stop());
      camPermStatus.textContent = 'Camera permission granted for Iris extension.';
    } catch {
      camPermStatus.textContent = 'Camera permission denied or no camera available.';
    }
  });
}

loadData();
