// Voyager for Claude — popup script

document.addEventListener('DOMContentLoaded', async () => {
  // Read counts directly from storage
  const folders = (await chrome.storage.local.get('voyager_folders')).voyager_folders || [];
  const prompts = (await chrome.storage.local.get('voyager_prompts')).voyager_prompts || [];
  const starred = (await chrome.storage.local.get('voyager_starred')).voyager_starred || {};

  document.getElementById('stat-folders').textContent = folders.length;
  document.getElementById('stat-prompts').textContent = prompts.length;
  document.getElementById('stat-starred').textContent = Object.keys(starred).length;

  document.getElementById('btn-open-claude').addEventListener('click', () => {
    chrome.tabs.create({ url: 'https://claude.ai' });
  });

  document.getElementById('btn-settings').addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('src/options/options.html') });
  });

  console.log('[Voyager] Popup loaded');
});
