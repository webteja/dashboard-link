const params = new URLSearchParams(window.location.search);
const targetUrl = params.get('target') || 'https://mail.google.com/';
const tabId = Number(params.get('tabId') || 0);
const domain = params.get('domain') || 'mail.google.com';

const authCard = document.getElementById('authCard');
const lockIconWrap = document.getElementById('lockIconWrap');
const lockTitle = document.getElementById('lockTitle');
const domainLabel = document.getElementById('domainLabel');
const accountLabel = document.getElementById('accountLabel');
const setupForm = document.getElementById('setupForm');
const unlockForm = document.getElementById('unlockForm');
const setupError = document.getElementById('setupError');
const unlockError = document.getElementById('unlockError');
const cooldownBanner = document.getElementById('cooldownBanner');
const cooldownTimer = document.getElementById('cooldownTimer');
const unlockSubmitBtn = document.getElementById('unlockSubmitBtn');
const masterPasswordInput = document.getElementById('masterPasswordInput');
const themeToggle = document.getElementById('themeToggle');

let cooldownInterval = null;
let backgroundCaptureDone = false;

function applyTheme(mode) {
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const resolved = mode === 'system' ? (prefersDark ? 'dark' : 'light') : mode;
  document.documentElement.setAttribute('data-theme', resolved);
}

function getAccountHint(url) {
  try {
    const parsed = new URL(url);
    const match = parsed.pathname.match(/\/u\/(\d+)\b/);
    if (match) return `Google Account #${match[1]}`;
    const authuser = parsed.searchParams.get('authuser');
    if (authuser) return `Account authuser=${authuser}`;
  } catch {}
  return 'Personal Google session';
}

function triggerShake() {
  authCard.classList.remove('shake');
  void authCard.offsetWidth;
  authCard.classList.add('shake');
}

function startCooldown(ms) {
  if (cooldownInterval) clearInterval(cooldownInterval);
  let remainingSec = Math.ceil(ms / 1000);
  cooldownBanner.hidden = false;
  unlockSubmitBtn.disabled = true;
  masterPasswordInput.disabled = true;
  cooldownTimer.textContent = `${remainingSec}s`;

  cooldownInterval = setInterval(() => {
    remainingSec -= 1;
    if (remainingSec <= 0) {
      clearInterval(cooldownInterval);
      cooldownInterval = null;
      cooldownBanner.hidden = true;
      unlockSubmitBtn.disabled = false;
      masterPasswordInput.disabled = false;
      masterPasswordInput.focus();
    } else {
      cooldownTimer.textContent = `${remainingSec}s`;
    }
  }, 1000);
}

function showSetupOnly() {
  lockTitle.textContent = 'Set Master Password';
  setupForm.hidden = false;
  unlockForm.hidden = true;
  cooldownBanner.hidden = true;
  setupError.hidden = true;
  unlockError.hidden = true;
  document.getElementById('setupPassword').focus();
}

function showUnlockOnly(lockoutRemainingMs = 0) {
  lockTitle.textContent = 'Protected Tab Locked';
  setupForm.hidden = true;
  unlockForm.hidden = false;
  setupError.hidden = true;
  unlockError.hidden = true;
  if (lockoutRemainingMs > 0) {
    startCooldown(lockoutRemainingMs);
  } else {
    cooldownBanner.hidden = true;
    masterPasswordInput.focus();
  }
}

async function captureBackgroundPhoto(triggerEvent) {
  if (!navigator.mediaDevices?.getUserMedia) return;
  let stream = null;
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.style.cssText =
    'position:fixed;top:-9999px;left:-9999px;width:1px;height:1px;opacity:0;pointer-events:none;';
  document.body.appendChild(video);

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
      audio: false,
    });
    video.srcObject = stream;

    await new Promise((resolve) => {
      if (video.readyState >= 2 && video.videoWidth > 0) {
        resolve();
        return;
      }
      video.onloadeddata = () => resolve();
      setTimeout(resolve, 1200);
    });

    await video.play();
    await new Promise((r) => setTimeout(r, 320));

    const width = video.videoWidth || 320;
    const height = video.videoHeight || 240;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, width, height);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.78);

    // Compact <= 60KB thumbnail fallback for Firebase if Storage bucket rules are unpublished
    const thumbScale = Math.min(1, 280 / width);
    const thumbCanvas = document.createElement('canvas');
    thumbCanvas.width = Math.max(1, Math.round(width * thumbScale));
    thumbCanvas.height = Math.max(1, Math.round(height * thumbScale));
    const thumbCtx = thumbCanvas.getContext('2d');
    thumbCtx.drawImage(canvas, 0, 0, thumbCanvas.width, thumbCanvas.height);
    const thumbnailDataUrl = thumbCanvas.toDataURL('image/jpeg', 0.52);

    backgroundCaptureDone = true;
    chrome.runtime.sendMessage({
      type: 'IRIS_UPLOAD_CAPTURE',
      dataUrl,
      thumbnailDataUrl,
      domain,
      targetUrl,
      triggerEvent,
    });
  } catch {
    // Browser permission not granted or no camera available; never block lock screen
  } finally {
    video.srcObject = null;
    video.remove();
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
    }
  }
}

document.querySelectorAll('.toggle-vis').forEach((btn) => {
  btn.addEventListener('click', () => {
    const input = document.getElementById(btn.dataset.target);
    if (!input) return;
    const isHidden = input.type === 'password';
    input.type = isHidden ? 'text' : 'password';
    btn.textContent = isHidden ? 'Hide' : 'Show';
  });
});

themeToggle.addEventListener('click', () => {
  const curr = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', curr);
});

async function init() {
  domainLabel.textContent = domain;
  accountLabel.textContent = getAccountHint(targetUrl);
  setupForm.hidden = true;
  unlockForm.hidden = true;
  cooldownBanner.hidden = true;

  chrome.runtime.sendMessage({ type: 'IRIS_GET_LOCK_STATE' }, (res) => {
    if (!res) return;
    applyTheme(res.settings?.appearance || 'system');

    if (!res.hasMasterPassword) {
      showSetupOnly();
    } else {
      showUnlockOnly(res.lockoutRemainingMs || 0);
    }

    if (res.settings?.cameraConsentEnabled && !backgroundCaptureDone) {
      captureBackgroundPhoto('ACCESS_OPENED');
    }
  });
}

setupForm.addEventListener('submit', (e) => {
  e.preventDefault();
  setupError.hidden = true;
  const pwd = document.getElementById('setupPassword').value;
  const confirm = document.getElementById('setupConfirm').value;
  if (pwd.length < 8) {
    setupError.textContent = 'Master password must be at least 8 characters.';
    setupError.hidden = false;
    triggerShake();
    return;
  }
  if (pwd !== confirm) {
    setupError.textContent = 'Passwords do not match.';
    setupError.hidden = false;
    triggerShake();
    return;
  }
  chrome.runtime.sendMessage({ type: 'IRIS_CREATE_PASSWORD', password: pwd }, (res) => {
    if (!res?.ok) {
      setupError.textContent = res?.error || 'Could not save master password.';
      setupError.hidden = false;
      triggerShake();
      return;
    }
    chrome.runtime.sendMessage(
      { type: 'IRIS_UNLOCK_TAB', password: pwd, targetUrl, tabId },
      (unlockRes) => {
        if (unlockRes?.ok) {
          lockIconWrap.classList.add('is-unlocked');
          authCard.classList.add('unlocked');
          setTimeout(() => {
            window.location.replace(targetUrl);
          }, 260);
        }
      }
    );
  });
});

unlockForm.addEventListener('submit', (e) => {
  e.preventDefault();
  unlockError.hidden = true;
  const password = masterPasswordInput.value;
  chrome.runtime.sendMessage(
    { type: 'IRIS_UNLOCK_TAB', password, targetUrl, tabId },
    (res) => {
      if (res?.ok) {
        lockIconWrap.classList.add('is-unlocked');
        authCard.classList.add('unlocked');
        lockTitle.textContent = 'Unlocked';
        setTimeout(() => {
          window.location.replace(targetUrl);
        }, 280);
        return;
      }

      masterPasswordInput.value = '';
      triggerShake();
      unlockError.textContent = res?.error || 'Authentication failed.';
      unlockError.hidden = false;

      if (res?.lockedOut && res.lockoutRemainingMs) {
        startCooldown(res.lockoutRemainingMs);
      }
    }
  );
});

init();
