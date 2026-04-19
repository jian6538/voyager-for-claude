// Voyager for Claude — options page script

const VOYAGER_KEYS = [
  'voyager_settings',
  'voyager_folders',
  'voyager_prompts',
  'voyager_starred',
];

// ── Helpers ──────────────────────────────────────────────────────────────────

async function getSettings() {
  const result = await chrome.storage.local.get('voyager_settings');
  return result.voyager_settings || { chatWidth: 800, timelineEnabled: true, foldersEnabled: true, theme: 'auto' };
}

async function saveSettings(patch) {
  const current = await getSettings();
  await chrome.storage.local.set({ voyager_settings: { ...current, ...patch } });
}

function setStatus(msg, isError = false) {
  const el = document.getElementById('data-status');
  el.textContent = msg;
  el.className = 'opts__status ' + (isError ? 'opts__status--error' : 'opts__status--ok');
  setTimeout(() => { el.textContent = ''; el.className = 'opts__status'; }, 3000);
}

// ── Load stored values into form ──────────────────────────────────────────────

async function loadSettings() {
  const s = await getSettings();

  document.getElementById('toggle-timeline').checked = s.timelineEnabled !== false;
  document.getElementById('toggle-folders').checked  = s.foldersEnabled  !== false;

  const widthSlider = document.getElementById('width-slider');
  widthSlider.value = s.chatWidth || 800;
  document.getElementById('width-label').textContent = `${widthSlider.value}px`;

  document.getElementById('theme-select').value = s.theme || 'auto';
}

// ── Wire form controls to save-on-change ─────────────────────────────────────

function wireControls() {
  document.getElementById('toggle-timeline').addEventListener('change', (e) => {
    saveSettings({ timelineEnabled: e.target.checked });
  });

  document.getElementById('toggle-folders').addEventListener('change', (e) => {
    saveSettings({ foldersEnabled: e.target.checked });
  });

  const widthSlider = document.getElementById('width-slider');
  widthSlider.addEventListener('input', (e) => {
    document.getElementById('width-label').textContent = `${e.target.value}px`;
  });
  widthSlider.addEventListener('change', (e) => {
    saveSettings({ chatWidth: parseInt(e.target.value, 10) });
  });

  document.getElementById('theme-select').addEventListener('change', (e) => {
    saveSettings({ theme: e.target.value });
  });
}

// ── Export all Voyager data ───────────────────────────────────────────────────

async function exportAllData() {
  const result = await chrome.storage.local.get(VOYAGER_KEYS);
  const json = JSON.stringify(result, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href     = url;
  a.download = `voyager-backup-${Date.now()}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  setStatus('✅ Backup exported');
}

// ── Import Voyager data ───────────────────────────────────────────────────────

function importData() {
  const fileInput = document.createElement('input');
  fileInput.type   = 'file';
  fileInput.accept = '.json';
  fileInput.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const text     = await file.text();
      const parsed   = JSON.parse(text);
      const toImport = {};
      // Only restore recognised voyager_* keys to avoid polluting storage
      for (const key of VOYAGER_KEYS) {
        if (parsed[key] !== undefined) toImport[key] = parsed[key];
      }
      if (Object.keys(toImport).length === 0) throw new Error('No Voyager data found');
      await chrome.storage.local.set(toImport);
      setStatus(`✅ Imported ${Object.keys(toImport).length} data keys`);
    } catch (err) {
      setStatus('❌ Import failed: ' + err.message, true);
      console.error('[Voyager] Import error:', err);
    }
  });
  fileInput.click();
}

// ── Reset all Voyager data ────────────────────────────────────────────────────

async function resetAllData() {
  const first = confirm('This will permanently delete ALL Voyager data (folders, prompts, starred messages, settings). Continue?');
  if (!first) return;
  const second = confirm('Are you absolutely sure? This cannot be undone.');
  if (!second) return;

  await chrome.storage.local.remove(VOYAGER_KEYS);
  setStatus('✅ All Voyager data cleared');
  // Reload to reflect fresh state
  setTimeout(() => window.location.reload(), 1200);
}

// ── Boot ──────────────────────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', async () => {
  await loadSettings();
  wireControls();

  document.getElementById('btn-export').addEventListener('click', exportAllData);
  document.getElementById('btn-import').addEventListener('click', importData);
  document.getElementById('btn-reset').addEventListener('click', resetAllData);

  console.log('[Voyager] Options page loaded');
});
