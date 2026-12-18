// Document-start shield to conceal protected Google services prior to first paint
(function initIrisShield() {
  const STYLE_ID = 'iris-conceal-style';
  let concealed = true;

  function concealImmediately() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent =
      'html, body { visibility: hidden !important; opacity: 0 !important; pointer-events: none !important; }';
    (document.head || document.documentElement).appendChild(style);
    concealed = true;
  }

  function revealPage() {
    const style = document.getElementById(STYLE_ID);
    if (style) style.remove();
    concealed = false;
  }

  concealImmediately();

  function verifyLockState() {
    chrome.runtime.sendMessage(
      { type: 'IRIS_CHECK_TAB', url: window.location.href },
      (response) => {
        if (chrome.runtime.lastError) return;
        if (response && response.allowed) {
          revealPage();
        } else {
          concealImmediately();
        }
      }
    );
  }

  verifyLockState();

  // Re-verify on bfcache Back/Forward navigation
  window.addEventListener('pageshow', (event) => {
    if (event.persisted || concealed) {
      concealImmediately();
      verifyLockState();
    }
  });

  // Re-verify when tab becomes visible again
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      verifyLockState();
    }
  });

  // Throttled user activity ping for accurate inactivity timeout
  let lastPing = 0;
  const pingActivity = () => {
    const now = Date.now();
    if (now - lastPing < 4000) return;
    lastPing = now;
    chrome.runtime.sendMessage({ type: 'IRIS_USER_ACTIVE' });
  };

  window.addEventListener('mousemove', pingActivity, { passive: true });
  window.addEventListener('keydown', pingActivity, { passive: true });
  window.addEventListener('scroll', pingActivity, { passive: true });
  window.addEventListener('pointerdown', pingActivity, { passive: true });
})();
