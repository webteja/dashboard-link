// Lightweight origin-scoped bridge allowing the Iris Web App Dashboard to pair
// Firebase Auth session & read pairing presence from this laptop extension.
(function initIrisAppBridge() {
  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data || typeof event.data !== 'object') return;

    if (event.data.type === 'IRIS_PING_EXTENSION') {
      chrome.runtime.sendMessage({ type: 'IRIS_GET_PAIR_STATUS' }, (res) => {
        if (chrome.runtime.lastError) return;
        window.postMessage(
          {
            type: 'IRIS_PONG_EXTENSION',
            installed: true,
            paired: Boolean(res?.connected),
            email: res?.email || null,
            pendingSyncCount: Number(res?.pendingSyncCount || 0),
          },
          window.location.origin
        );
      });
      return;
    }

    if (event.data.type === 'IRIS_APP_PAIR_EXTENSION' && event.data.session) {
      chrome.runtime.sendMessage(
        {
          type: 'IRIS_SET_FIREBASE_SESSION',
          session: event.data.session,
          appDashboardUrl: event.data.appUrl || window.location.origin,
        },
        (res) => {
          if (chrome.runtime.lastError) return;
          window.postMessage(
            {
              type: 'IRIS_EXTENSION_PAIRED',
              ok: Boolean(res?.ok),
              email: event.data.session.email || null,
              flushedEvents: Number(res?.flushedEvents || 0),
              flushedCaptures: Number(res?.flushedCaptures || 0),
            },
            window.location.origin
          );
        }
      );
    }
  });
})();
