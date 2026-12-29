/**
 * service-worker.js
 * Minimal MV3 background worker. The heavy lifting happens in the injected
 * content script and in popup.js; this worker just handles lifecycle events
 * and can be extended later (e.g. context menus) without touching the popup.
 */
chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === "install") {
    chrome.storage.local.set({ wcf_leads: [] }).catch(() => {});
  }
});
