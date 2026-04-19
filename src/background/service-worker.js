// Voyager for Claude — background service worker (MV3)

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') {
    console.log('[Voyager] Extension installed');
    // Seed default settings so content scripts always have something to read
    chrome.storage.local.set({
      voyager_settings: {
        chatWidth:       800,
        timelineEnabled: true,
        foldersEnabled:  true,
        theme:           'auto',
      },
    });
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'OPEN_OPTIONS') {
    chrome.tabs.create({ url: chrome.runtime.getURL('src/options/options.html') });
  }
  // Return true to keep the message channel open for async responders in later phases
  return true;
});
