const statusTitle = document.getElementById('statusTitle');
const cloudText = document.getElementById('cloudText');
const tabCount = document.getElementById('tabCount');
const lockAllBtn = document.getElementById('lockAllBtn');
const openAppDashBtn = document.getElementById('openAppDashBtn');
const openSetupBtn = document.getElementById('openSetupBtn');

let appDashboardUrl = 'https://ais-dev-37lo2zoqvmxg44wdvoaj4b-708070355427.asia-east1.run.app';

function refreshPopup() {
  chrome.runtime.sendMessage({ type: 'IRIS_GET_DASHBOARD_DATA' }, (res) => {
    if (!res) return;
    statusTitle.textContent = res.settings?.protectionEnabled ? 'Protection Active' : 'Protection Paused';
    cloudText.textContent = res.firebaseSession?.connected ? 'Firebase Synced' : 'Pair Needed';
    tabCount.textContent = String((res.activeProtectedTabs || []).length);
    if (res.appDashboardUrl) appDashboardUrl = res.appDashboardUrl;
  });
}

lockAllBtn.addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'IRIS_LOCK_ALL' }, () => {
    refreshPopup();
    window.close();
  });
});

openAppDashBtn.addEventListener('click', () => {
  chrome.tabs.create({ url: appDashboardUrl });
  window.close();
});

openSetupBtn.addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
});

refreshPopup();
